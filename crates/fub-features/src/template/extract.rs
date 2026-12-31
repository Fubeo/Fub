//! `note.extract`: la selezione portata in una nota nuova.

use super::*;

/// Estrae la selezione in una nota nuova (P05.5): prima si crea e si verifica
/// la destinazione, poi si sostituisce la selezione con un link/embed via
/// edit CAS. **Mai il contrario**: la sorgente non si tocca prima che la
/// destinazione sia sicura. Se la sostituzione fallisce, la nota creata va
/// nel cestino (compensazione) e l'errore torna a chi chiama — nessuna mezza
/// estrazione silenziosa. Undo: inverso dell'edit + cestino della nota.
pub(super) fn extract(
    args: Args<'_>,
    mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    let view_context = host
        .active_context()
        .ok_or_else(|| PluginError::BadArgs(Text::key(E_NO_DOC)))?;
    let from = view_context
        .doc
        .clone()
        .ok_or_else(|| PluginError::BadArgs(Text::key(E_NO_DOC)))?;
    // La selezione diventa il corpo di una nota e al suo posto va un link:
    // tutte e due le cose hanno senso solo in un sorgente in prosa, e il link
    // lo scrive il suo formato. Si chiede prima delle coordinate: le carte
    // scelte in una tela arrivano senza, e il motivo vero è il formato.
    crate::formats::require(host, &from, fub_abi::options::source::PROSE)?;
    let selections = view_context
        .selections
        .as_ref()
        .ok_or_else(|| PluginError::BadArgs(Text::key(E_DIRTY)))?;
    let placed = selections
        .placed()
        .ok_or_else(|| PluginError::BadArgs(Text::key(E_DIRTY)))?;
    if !placed.secondary.is_empty() {
        return Err(PluginError::BadArgs(Text::key(E_MULTI_SELECTION)));
    }
    let primary = &placed.primary;
    if primary.text.trim().is_empty() {
        return Err(PluginError::BadArgs(Text::key(E_EMPTY_SELECTION)));
    }
    let selected = primary.text.clone();
    let span = primary.span;
    let name = args
        .text(NAME)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .or_else(|| slug_from_text(&selected))
        .unwrap_or_else(|| names::untitled(host));
    let id = super::create::new_note(host, &name)?;
    // The session supplied the span and text. A stale context must not replace
    // some other bytes even if the file itself has a valid current revision.
    let revision = host.document_revision(&from)?;
    let original = host.read_document(&from)?;
    if original.get(span.start..span.end) != Some(selected.as_str()) {
        return Err(PluginError::Conflict(Text::message(
            E_STALE_SELECTION,
            vec![Arg::text(A_DOC, from.as_str())],
        )));
    }
    check_relative_assets(host, &from, &id, Some(span))?;
    // Un nome che non sta in un link (`Nota [bozza]`) si rifiuta prima di
    // creare la nota: l'anteprima non promette ciò che «Applica» disferebbe.
    // Il link vero si scrive dopo, quando il vault conosce la nota.
    if !leaves_nothing(&args) {
        link_to(&args, host, &from, id.page_name())?;
    }
    let summary = Text::message(
        P_EXTRACT,
        vec![
            Arg::text(A_DOC, id.as_str()),
            Arg::text(FROM, from.as_str()),
        ],
    );
    // Il modello si legge anche per l'anteprima: uno che manca si dice prima
    // di «Applica».
    let template = args.text(TEMPLATE).map(str::trim).filter(|s| !s.is_empty());
    let grezzo = match template {
        Some(tpl) => Some(read_template(
            host,
            &DocId::new(with_extension(host, tpl)?),
        )?),
        None => None,
    };
    if mode.is_dry_run() {
        return Ok(CommandOutcome::done().with_effect(CommandEffect::Plan(
            CommandPlan::of_edits(summary, Vec::new())
                .with_doc(from)
                .with_doc(id),
        )));
    }
    // 1. La destinazione: corpo = selezione, avvolta dal template se detto.
    let body = match grezzo {
        Some(grezzo) => {
            let ctx = context(host)?;
            // Il segno si cerca nel modello, non in ciò che ne esce: il titolo
            // può contenere `{{selection}}` come testo.
            let mark = mark_for(&grezzo);
            let marked = grezzo.replace(SELECTION, &mark);
            wrap_selection(
                expand_full(&marked, &file_name(&id), &ctx, host)?,
                &mark,
                &selected,
            )
        }
        None => selected.clone(),
    };
    host.create_document(&id, &body)?;
    // 2. La sorgente, solo a destinazione sicura: la selezione diventa link.
    // Il link si scrive adesso che la nota c'è: solo così il vault sa dire se
    // il suo nome porta a lei o a un'omonima di un'altra cartella.
    let replaced = match replacement(&args, host, &from, &id) {
        Ok(link) => {
            let request = EditRequest::new(revision, vec![TextEdit::replace(span, link)]);
            host.apply_edit(&from, request)
        }
        Err(and) => Err(and),
    };
    let report = match replaced {
        Ok(report) => report,
        Err(and) => return Err(compensate_extract(host, &id, and)),
    };
    // 3. Il segno di modello si toglie a sorgente sistemata: se questa
    // rifiutava, la nota nuova se ne andava e non c'era niente da pulire.
    let failed = if template.is_some() {
        strip_marks(host, &id)
    } else {
        Vec::new()
    };
    let undo = Undo {
        label: Text::message(
            U_EXTRACT,
            vec![
                Arg::text(A_DOC, id.as_str()),
                Arg::text(FROM, from.as_str()),
            ],
        ),
        steps: vec![
            UndoStep::Edit(PlannedEdit::new(from.clone(), report.inverse())),
            UndoStep::Command {
                command: TRASH.into(),
                args: serde_json::json!({ "doc": id.as_str() }),
            },
        ],
    };
    let from_label = Arg::text(FROM, from.as_str());
    let effect = match report.applied.first() {
        Some(applied) => CommandEffect::Reveal {
            doc: from,
            span: applied.span,
        },
        None => CommandEffect::Done,
    };
    Ok(CommandOutcome::notify(Text::message(
        D_EXTRACT,
        vec![Arg::text(A_DOC, id.as_str()), from_label],
    ))
    .undoable(undo)
    .partially(super::create::unmark_partial(failed))
    .with_effect(effect))
}

/// Ciò che prende il posto della selezione: un link o un embed a `id`, o
/// niente. «Niente» toglie la selezione e basta: il testo vive nella nota
/// nuova, e l'annullamento lo rimette dov'era come per gli altri due.
fn replacement(
    args: &Args<'_>,
    host: &dyn HostApi,
    from: &DocId,
    id: &DocId,
) -> Result<String, PluginError> {
    if leaves_nothing(args) {
        return Ok(String::new());
    }
    let reference = crate::formats::link_reference(host, id)?;
    link_to(args, host, from, &reference)
}

fn replace_of<'a>(args: &'a Args<'_>) -> &'a str {
    args.text(REPLACE).unwrap_or("link").trim()
}

fn leaves_nothing(args: &Args<'_>) -> bool {
    replace_of(args) == "none"
}

/// Il link, o l'embed, a `reference` nella grammatica di `from`.
fn link_to(
    args: &Args<'_>,
    host: &dyn HostApi,
    from: &DocId,
    reference: &str,
) -> Result<String, PluginError> {
    crate::formats::link_text(
        host,
        from,
        &crate::formats::wikilink(reference, None, replace_of(args) == "embed"),
    )
}

/// Dove un template vuole la selezione.
const SELECTION: &str = "{{selection}}";

/// Ciò che sta al posto di [`SELECTION`] mentre gli altri segnaposto si
/// espandono: caratteri che il nome di una nota non può avere, in una sequenza
/// che il modello non contiene già.
fn mark_for(template: &str) -> String {
    let mut n = 0usize;
    loop {
        let mark = format!("\0{n}\u{1}");
        if !template.contains(&mark) {
            return mark;
        }
        n += 1;
    }
}

/// Il corpo della nota estratta da un template: la selezione dove il template
/// ha il suo segno (`mark`), altrimenti in coda al suo testo dopo una riga vuota,
/// con i terminatori di riga del template.
///
/// La sorgente toglie la selezione in ogni caso (al suo posto un link, un
/// embed o niente), quindi un template che non la colloca non può lasciarla
/// fuori: il testo non starebbe più da nessuna parte (difetto I21).
fn wrap_selection(expanded: String, mark: &str, selected: &str) -> String {
    if expanded.contains(mark) {
        return expanded.replace(mark, selected);
    }
    if expanded.is_empty() {
        return selected.to_string();
    }
    let eol = if expanded.contains("\r\n") {
        "\r\n"
    } else {
        "\n"
    };
    let gap = if expanded.ends_with(&eol.repeat(2)) {
        String::new()
    } else if expanded.ends_with('\n') {
        eol.to_string()
    } else {
        eol.repeat(2)
    };
    format!("{expanded}{gap}{selected}")
}

fn compensate_extract(
    host: &mut dyn HostApi,
    created: &DocId,
    failure: PluginError,
) -> PluginError {
    match host.trash_document(created) {
        Ok(_) => failure,
        Err(cleanup) => PluginError::Conflict(Text::message(
            E_EXTRACT_CLEANUP,
            vec![
                Arg::text("reason", failure.to_string()),
                Arg::text(A_DOC, created.as_str()),
                Arg::text("cleanup", cleanup.to_string()),
            ],
        )),
    }
}

/// Un titolo dalla selezione: prima riga non vuota, troncata a 60 caratteri,
/// senza caratteri vietati nei path o in un link (`# Titolo`, `[[Nota]]`) né
/// punti ai bordi: in testa nasconderebbero la nota, in coda Windows li toglie.
/// `None` se non ne esce un nome valido.
fn slug_from_text(text: &str) -> Option<String> {
    let first = text
        .lines()
        .map(str::trim)
        .find(|l| !l.is_empty())
        .unwrap_or("");
    let clean: String = first
        .chars()
        .take(60)
        .map(|c| {
            if RESERVED_CHARS.contains(&c) || "#[]^".contains(c) || c.is_control() {
                ' '
            } else {
                c
            }
        })
        .collect();
    let words = clean.split_whitespace().collect::<Vec<_>>().join(" ");
    let edge = |c: char| c == '.' || c.is_whitespace();
    let name = words.trim_matches(edge);
    (!name.is_empty() && check_name(name, Naming::New).is_ok()).then(|| name.to_string())
}

/// Relative paths cannot be transplanted to another directory without rewriting
/// their link syntax. Reject before either note is mutated; absolute vault paths
/// and external URLs retain their meaning. A plain link is rejected only when it
/// reaches something now and would reach something else, or nothing, from
/// `target`: a link that is already broken, or that `target` still follows to
/// the same file, does not stop the gesture.
pub(super) fn check_relative_assets(
    host: &dyn HostApi,
    source: &DocId,
    target: &DocId,
    selected: Option<fub_abi::model::Span>,
) -> Result<(), PluginError> {
    if source.as_str().rsplit_once('/').map(|(dir, _)| dir)
        == target.as_str().rsplit_once('/').map(|(dir, _)| dir)
    {
        return Ok(());
    }
    let model = host.read_model(source)?;
    for link in model.links {
        let inside =
            selected.is_none_or(|span| link.span.start >= span.start && link.span.end <= span.end);
        if !inside
            || !matches!(&link.target, LinkTarget::Path(path) if !path.starts_with('/'))
            || (!link.embed && link.target.names_host())
        {
            continue;
        }
        if link.embed || leads_elsewhere(host, &link.target, source, target)? {
            return Err(PluginError::Conflict(Text::message(
                E_ASSET_MOVE,
                vec![Arg::text(A_DOC, source.as_str())],
            )));
        }
    }
    Ok(())
}

/// Scritto in `target` invece che in `source`, il link porta altrove?
fn leads_elsewhere(
    host: &dyn HostApi,
    link: &LinkTarget,
    source: &DocId,
    target: &DocId,
) -> Result<bool, PluginError> {
    let reached = |from: &DocId| match host.query_index(IndexQuery::Resolve {
        target: link.clone(),
        from: Some(from.clone()),
    }) {
        Ok(IndexResult::Resolved(found)) => Ok(found.map(|found| found.doc)),
        // Un host che non sa risolvere non ferma il gesto.
        Ok(_) | Err(PluginError::Unserved(_)) => Ok(None),
        Err(error) => Err(error),
    };
    let now = reached(source)?;
    Ok(now.is_some() && now != reached(target)?)
}
