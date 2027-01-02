//! `note.merge`: più note unite in una, con i link che le seguono.

use super::*;

mod entering;
mod links;

use fub_abi::model::Span;

use crate::carried::{read, rebased, Read};
use crate::footnotes::Taken;
use entering::{after, changed, left_open, Entering};
use links::retarget;

/// Unisce note dentro una destinazione (P05.5): per ogni sorgente si legge il
/// corpo, si accoda/prepone alla destinazione via edit CAS, e **solo dopo**
/// che la destinazione è sicura la sorgente va nel cestino. Se l'edit
/// fallisce, la sorgente resta dov'è e il guasto si conta e si dice
/// (`Partial`): mai perdita silenziosa, mai merge distruttivo diretto.
/// Undo: inverso degli edit + ripristino delle sorgenti cestinate.
///
/// Di ogni sorgente entrano il corpo, le proprietà che alla destinazione
/// mancano e le voci nuove dei suoi elenchi; le note a piè di pagina con
/// un'etichetta già presa ne ricevono una libera ([`Entering`]).
pub(super) fn merge(
    args: Args<'_>,
    mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    let mut sources = args
        .documents(FROM)
        .expect("l'host ha convalidato un parametro obbligatorio");
    // La stessa nota nominata due volte entra una volta sola.
    let mut seen = std::collections::BTreeSet::new();
    sources.retain(|source| seen.insert(source.clone()));
    if sources.is_empty() {
        return Err(PluginError::BadArgs(Text::key(E_NO_SOURCES)));
    }
    let into = crate::formats::document_with(&args, INTO, &*host, fub_abi::options::source::PROSE)?
        .or_else(|| host.active_context().and_then(|c| c.doc))
        .ok_or_else(|| PluginError::BadArgs(Text::key(E_NO_DOC)))?;
    if sources.iter().any(|s| s == &into) {
        return Err(PluginError::BadArgs(Text::message(
            E_MERGE_SELF,
            vec![Arg::text(A_DOC, into.as_str())],
        )));
    }
    // Unire è incollare un sorgente in un altro: ha senso solo fra documenti
    // in prosa. Un canvas incollato in una nota è JSON grezzo, e una nota
    // accodata a un `.base` ne cancella le viste. Si controlla prima di
    // leggere o cestinare qualunque cosa.
    for doc in std::iter::once(&into).chain(&sources) {
        crate::formats::require(host, doc, fub_abi::options::source::PROSE)?;
    }
    let prepend = matches!(args.text(MODE).unwrap_or("append").trim(), "prepend");
    let separator = args.text(SEPARATOR).unwrap_or("\n\n").to_string();
    let trash_sources = args.flag(TRASH_PARAM, true);
    // Preflight references and assets before editing *any* destination:
    // otherwise a failure discovered halfway through would leave a merge
    // duplicated in one note while the rest were silently skipped.
    let mut bodies: Vec<(DocId, Read)> = Vec::new();
    let mut relinks: Vec<PlannedEdit> = Vec::new();
    for source in &sources {
        let body = read(host, source)?;
        if text_policy::strip_bom(&body.source).trim().is_empty() {
            continue;
        }
        let whole = Span::new(0, body.source.len());
        check_relative_links(host, source, &body, &into, whole)?;
        // Una sorgente che altri citano si può cestinare solo se i loro link
        // passano alla destinazione, quelli del testo e quelli delle
        // proprietà. Si sa già qui: la simulazione li mostra, e uno che non
        // può passare ferma l'unione prima di toccare niente.
        if trash_sources {
            relinks.extend(retarget(host, source, &into)?);
        }
        bodies.push((source.clone(), body));
    }
    if bodies.is_empty() {
        return Err(PluginError::BadArgs(Text::key(E_NO_SOURCES)));
    }
    let summary = Text::message(
        P_MERGE,
        vec![
            Arg::int(A_COUNT, bodies.len() as i64),
            Arg::text(A_DOC, into.as_str()),
        ],
    );
    if mode.is_dry_run() {
        let target = read(host, &into)?;
        let mut taken = Taken::of(&target);
        let mut text = target.source.clone();
        let mut open = left_open(&target);
        let mut order: Vec<&(DocId, Read)> = bodies.iter().collect();
        if prepend {
            order.reverse();
        }
        for (source, body) in order {
            // I link che l'unione porterà sulla destinazione, anche quelli di
            // una sorgente verso sé stessa o verso un'altra che entra.
            let mut moving: Vec<TextEdit> = relinks
                .iter()
                .filter(|edit| &edit.doc == source)
                .flat_map(|edit| edit.edit.edits.iter().cloned())
                .collect();
            // Quelli relativi si scrivono dalla cartella della destinazione.
            let joins = |doc: &DocId| trash_sources && bodies.iter().any(|(one, _)| one == doc);
            let moved = rebased(host, source, body, &into, &joins)?;
            moving.retain(|edit| {
                !moved.iter().any(|other| {
                    edit.span.start < other.span.end && other.span.start < edit.span.end
                })
            });
            moving.extend(moved);
            let entering = Entering::of(
                host,
                (source, body),
                (&into, &text),
                &mut taken,
                &moving,
                (prepend, &separator, open.as_deref()),
            )?;
            open = entering.open;
            text = after(&text, &entering.edits);
        }
        let mut edits = vec![PlannedEdit::new(
            into,
            EditRequest::new(target.revision.clone(), changed(&target, &text)),
        )];
        let own = |edit: &PlannedEdit| {
            let same = |(source, _): &(DocId, Read)| *source == edit.doc;
            bodies.iter().any(same)
        };
        edits.extend(relinks.into_iter().filter(|edit| !own(edit)));
        // Una sorgente che va nel cestino è una nota toccata.
        let trashed = bodies.iter().filter(|_| trash_sources);
        let plan = trashed.fold(
            CommandPlan::of_edits(summary, edits),
            |plan, (source, _)| plan.with_doc(source.clone()),
        );
        return Ok(CommandOutcome::done().with_effect(CommandEffect::Plan(plan)));
    }
    let mut failed: Vec<Failure> = Vec::new();
    let mut back_edits: Vec<PlannedEdit> = Vec::new();
    let mut trashed: Vec<(DocId, DocId)> = Vec::new();
    let mut made = 0usize;
    // Un edit per sorgente, perché una che fallisce non trascini le altre. In
    // testa però ognuno entra nello stesso punto, sopra quelli già entrati: si
    // parte dall'ultima sorgente, e il risultato è il loro ordine, quello del
    // piano.
    let mut queue: Vec<DocId> = bodies.iter().map(|(source, _)| source.clone()).collect();
    if prepend {
        queue.reverse();
    }
    // Il testo che ogni sorgente deve avere ancora: quello letto prima, o
    // quello che le ha dato questa stessa unione portando sulla destinazione
    // un suo link verso una sorgente già entrata.
    let count = bodies.len();
    let mut expected: BTreeMap<DocId, String> = bodies
        .into_iter()
        .map(|(source, body)| (source, body.source))
        .collect();
    let mut already: BTreeSet<String> = BTreeSet::new();
    for source in &queue {
        let body = expected[source].clone();
        let latest = match read(host, source) {
            Ok(latest) if latest.source == body => latest,
            Ok(_) => {
                failed.push(Failure::of(
                    source.clone(),
                    PluginError::Conflict(Text::message(
                        E_SOURCE_CHANGED,
                        vec![Arg::text(A_DOC, source.as_str())],
                    )),
                ));
                continue;
            }
            Err(and) => {
                failed.push(Failure::of(source.clone(), and));
                continue;
            }
        };
        let entering = read(host, &into).and_then(|target| {
            let mut taken = Taken::of(&target);
            let moved = rebased(host, source, &latest, &into, &|_| false)?;
            let entering = Entering::of(
                host,
                (source, &latest),
                (&into, &target.source),
                &mut taken,
                &moved,
                (prepend, &separator, left_open(&target).as_deref()),
            )?;
            Ok((
                EditRequest::new(target.revision, entering.edits),
                entering.already,
            ))
        });
        let (request, differing) = match entering {
            Ok(entering) => entering,
            Err(and) => {
                failed.push(Failure::of(source.clone(), and));
                continue;
            }
        };
        match host.apply_edit(&into, request) {
            Ok(report) => {
                made += 1;
                already.extend(differing);
                back_edits.push(PlannedEdit::new(into.clone(), report.inverse()));
                if trash_sources {
                    // I link verso la sorgente passano alla destinazione, che
                    // adesso ha il suo testo; se uno non passa, la sorgente
                    // resta dov'è e nessun link resta rotto.
                    if let Err(and) =
                        move_links(host, source, &into, &mut back_edits, &mut expected)
                    {
                        failed.push(Failure::of(source.clone(), and));
                        continue;
                    }
                    // Another writer may have changed the source while we
                    // patched the destination. Keep both copies and surface a
                    // partial merge instead of trashing their newer version.
                    match host.read_document(source) {
                        Ok(latest) if latest == body => match host.trash_document(source) {
                            Ok(entry) => trashed.push((source.clone(), entry)),
                            Err(and) => failed.push(Failure::of(source.clone(), and)),
                        },
                        Ok(_) => failed.push(Failure::of(
                            source.clone(),
                            PluginError::Conflict(Text::message(
                                E_SOURCE_COPIED,
                                vec![Arg::text(A_DOC, source.as_str())],
                            )),
                        )),
                        Err(and) => failed.push(Failure::of(source.clone(), and)),
                    }
                }
            }
            Err(and) => failed.push(Failure::of(source.clone(), and)),
        }
    }
    let notify = if failed.is_empty() && !already.is_empty() {
        let keys: Vec<String> = already.into_iter().collect();
        Text::message(
            D_MERGE_ALREADY,
            vec![
                Arg::int(A_COUNT, made as i64),
                Arg::text(A_DOC, into.as_str()),
                Arg::text(A_KEYS, keys.join(", ")),
            ],
        )
    } else if failed.is_empty() {
        Text::message(
            D_MERGE,
            vec![
                Arg::int(A_COUNT, made as i64),
                Arg::text(A_DOC, into.as_str()),
            ],
        )
    } else {
        Text::message(
            D_MERGE_PARTIAL,
            vec![
                Arg::int(A_COUNT, made as i64),
                Arg::text(A_DOC, into.as_str()),
                Arg::text(A_FAILED, crate::refusal::why(&failed, &catalog(), &*host)),
            ],
        )
    };
    // In testa restano gli edit dei documenti rimasti nel vault, così il kernel
    // ne controlla le revisioni prima di toccare niente; poi si ripristinano le
    // sorgenti dal cestino; in coda gli edit delle sorgenti ripristinate, che a
    // quel punto esistono di nuovo col testo che avevano quando sono finite nel
    // cestino.
    let (on_trashed, kept): (Vec<PlannedEdit>, Vec<PlannedEdit>) = {
        let trashed_sources: BTreeSet<&DocId> = trashed.iter().map(|(source, _)| source).collect();
        back_edits
            .into_iter()
            .rev()
            .partition(|edit| trashed_sources.contains(&edit.doc))
    };
    let mut steps: Vec<UndoStep> = kept.into_iter().map(UndoStep::Edit).collect();
    for (source, entry) in trashed.into_iter().rev() {
        steps.push(UndoStep::Command {
            command: "trash.restore".into(),
            args: serde_json::json!({ "entry": entry.as_str(), "to": source.as_str() }),
        });
    }
    steps.extend(on_trashed.into_iter().map(UndoStep::Edit));
    let undo = Undo {
        label: Text::message(
            U_MERGE,
            vec![
                Arg::int(A_COUNT, made as i64),
                Arg::text(A_DOC, into.as_str()),
            ],
        ),
        steps,
    };
    let count = Partial::of(count, made, failed);
    Ok(CommandOutcome::notify(notify)
        .undoable(undo)
        .partially(count))
}

/// La sorgente ha riferimenti entranti?
fn has_backlinks(host: &dyn HostApi, source: &DocId) -> Result<bool, PluginError> {
    match host.query_index(IndexQuery::Backlinks {
        target: source.clone(),
        page: None,
    })? {
        IndexResult::Backlinks(backlinks) => Ok(!backlinks.items.is_empty()),
        _ => Err(PluginError::Internal(
            "backlink query returned another result".into(),
        )),
    }
}

fn referenced(source: &DocId) -> PluginError {
    PluginError::Conflict(Text::message(
        E_REFERENCED_SOURCE,
        vec![Arg::text(A_DOC, source.as_str())],
    ))
}

/// Porta su `into` i link che raggiungono `source`, appena il suo testo è
/// entrato in `into`: il piano si chiede adesso e non al preflight, perché la
/// destinazione è cambiata e porta con sé anche i link a sé stessa che la
/// sorgente conteneva. Gli edit dentro la sorgente non servono: va nel
/// cestino. Ogni inverso finisce nell'annulla, dopo quello dell'inserimento.
fn move_links(
    host: &mut dyn HostApi,
    source: &DocId,
    into: &DocId,
    back_edits: &mut Vec<PlannedEdit>,
    expected: &mut BTreeMap<DocId, String>,
) -> Result<(), PluginError> {
    for edit in retarget(host, source, into)? {
        if &edit.doc == source {
            continue;
        }
        let report = host.apply_edit(&edit.doc, edit.edit)?;
        back_edits.push(PlannedEdit::new(edit.doc.clone(), report.inverse()));
        if let Some(body) = expected.get_mut(&edit.doc) {
            *body = host.read_document(&edit.doc)?;
        }
    }
    Ok(())
}
