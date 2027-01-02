//! `note.move`: più note nella stessa cartella con **un comando solo**.
//!
//! È ciò che fanno «Sposta in…» sulla scelta dell'albero, il trascinamento di
//! più voci e «In una cartella nuova». Prima erano N `note.rename` invocate
//! dalla shell una dopo l'altra: N giri di IPC, N domande sui link delle
//! proprietà, N lotti e N ridisegni dell'albero (IMP-3804). Qui sono un lotto
//! solo: i link delle proprietà si cercano una volta per tutte le note, ogni
//! nota passa dalla stessa rinomina dell'host (link del corpo riscritti,
//! organizzazione e stato che la seguono), e la shell ridisegna una volta.
//!
//! # Nessuna nota resta indietro in silenzio
//!
//! Una nota che non si sposta non ferma le altre: finisce in [`Partial`] col
//! suo motivo, e l'avviso la nomina. Una destinazione occupata è un rifiuto e
//! mai una sovrascrittura, la stessa regola di `note.rename` (la rinomina
//! dell'host risponde `AlreadyExists`): la nota resta dov'era, col suo nome.
//!
//! Non è un job: come `folder.rename` tiene il turno di scrittura per tutta la
//! chiamata, non il prestito esclusivo, e le letture intanto vanno avanti.

use super::*;

const P_MOVE: &str = "plan.move_notes";
const P_MOVE_ROOT: &str = "plan.move_notes_root";
const D_MOVE: &str = "done.move_notes";
const D_MOVE_ROOT: &str = "done.move_notes_root";
const D_MOVE_PARTIAL: &str = "done.move_notes_partial";
const D_MOVE_PARTIAL_ROOT: &str = "done.move_notes_partial_root";
const D_MOVE_RELINK: &str = "done.move_notes_relink";
const D_MOVE_RELINK_ROOT: &str = "done.move_notes_relink_root";
const D_MOVE_PARTIAL_RELINK: &str = "done.move_notes_partial_relink";
const D_MOVE_PARTIAL_RELINK_ROOT: &str = "done.move_notes_partial_relink_root";
const U_MOVE: &str = "undo.move_notes";
const U_MOVE_ROOT: &str = "undo.move_notes_root";

/// Il messaggio giusto per la cartella: la radice del vault ha le sue frasi,
/// perché «in «»» non si legge.
fn said(key: &str, folder: &str, mut args: Vec<Arg>) -> Text {
    if folder.is_empty() {
        return Text::message(format!("{key}_root"), args);
    }
    args.push(Arg::text(A_FOLDER, folder));
    Text::message(key, args)
}

/// Dove arriva `doc` dentro `folder` (vuota: la radice), col suo nome.
fn destination(doc: &DocId, folder: &str) -> DocId {
    let name = doc.as_str().rsplit('/').next().unwrap_or(doc.as_str());
    if folder.is_empty() {
        DocId::new(name)
    } else {
        DocId::new(format!("{folder}/{name}"))
    }
}

/// Le coppie da → a, una per nota e nell'ordine dato. Una nota detta due
/// volte conta una; una che è già nella cartella non ha niente da fare e non
/// è né spostata né rifiutata (la quarta parte di [`Partial`]).
fn moves(docs: &[DocId], folder: &str) -> Vec<(DocId, DocId)> {
    let mut seen = HashSet::new();
    docs.iter()
        .filter(|doc| seen.insert((*doc).clone()))
        .map(|doc| (doc.clone(), destination(doc, folder)))
        .filter(|(from, to)| from != to)
        .collect()
}

pub(super) fn notes_move(
    args: Args<'_>,
    mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    let docs = args
        .documents("docs")
        .expect("l'host ha convalidato un parametro obbligatorio");
    let folder = fub_abi::rules::folders::normalized(args.text("folder").unwrap_or("").trim())
        .trim()
        .to_string();
    let pairs = moves(&docs, &folder);
    let sources: Vec<DocId> = pairs.iter().map(|(from, _)| from.clone()).collect();

    if mode.is_dry_run() {
        // Come per `note.rename`: il piano nomina anche le note che la
        // nominano, nel corpo o in una proprietà, perché è lì che si riscrive.
        let mut touched: Vec<DocId> = Vec::new();
        let mut add = |doc: DocId| {
            if !touched.contains(&doc) {
                touched.push(doc);
            }
        };
        for (from, to) in &pairs {
            add(from.clone());
            add(to.clone());
            if let IndexResult::Backlinks(found) = host.query_index(IndexQuery::Backlinks {
                target: from.clone(),
                page: None,
            })? {
                for BacklinkRef { source, .. } in found.items {
                    add(source);
                }
            }
        }
        let found = relink::property_links_to(&*host, &sources)?;
        for source in relink::property_link_sources(&found) {
            add(source);
        }
        let summary = said(P_MOVE, &folder, vec![Arg::int(A_COUNT, pairs.len() as i64)]);
        return Ok(plan(summary, touched));
    }

    // I link delle proprietà si cercano col nome vecchio, una volta per tutte
    // le note, prima di spostarne una; si riscrivono alla fine (IMP-2805). Una
    // domanda che fallisce ferma il comando prima che sposti qualcosa.
    let found = relink::property_links_to(&*host, &sources)?;
    let mut moved: Vec<(DocId, DocId)> = Vec::new();
    let mut failed: Vec<Failure> = Vec::new();
    let mut links: Vec<Failure> = Vec::new();
    for (from, to) in pairs {
        let free = free_before_rename(host, &to);
        let Err(error) = host.rename_document(&from, &to) else {
            moved.push((from, to));
            continue;
        };
        // La rinomina può riuscire e la riscrittura dei link del corpo no: la
        // nota è al posto nuovo, e si dice quali link guardare.
        if renamed_anyway(host, &from, &to, free) {
            links.push(Failure::of(from.clone(), links_left(host, error)));
            moved.push((from, to));
            continue;
        }
        failed.push(Failure::of(from, error));
    }
    links.extend(relink::rewrite_property_links(host, &found, &moved).failures);

    let made = moved.len();
    let count = Arg::int(A_COUNT, made as i64);
    let notify = match (failed.is_empty(), links.is_empty()) {
        (true, true) => said(D_MOVE, &folder, vec![count]),
        (false, true) => said(
            D_MOVE_PARTIAL,
            &folder,
            vec![count, Arg::text(A_FAILED, why(host, &failed))],
        ),
        (true, false) => said(
            D_MOVE_RELINK,
            &folder,
            vec![count, Arg::text(A_LINKS, why(host, &links))],
        ),
        (false, false) => said(
            D_MOVE_PARTIAL_RELINK,
            &folder,
            vec![
                count,
                Arg::text(A_FAILED, why(host, &failed)),
                Arg::text(A_LINKS, why(host, &links)),
            ],
        ),
    };
    let mut outcome = CommandOutcome::notify(notify);
    if made > 0 {
        // L'inverso è ogni rinomina all'incontrario, dall'ultima: tornano
        // indietro anche i link che ognuna si era portata dietro.
        let steps = moved
            .iter()
            .rev()
            .map(|(from, to)| UndoStep::Command {
                command: NOTES_RENAME.into(),
                args: serde_json::json!({ "doc": to.as_str(), "to": from.as_str() }),
            })
            .collect();
        outcome = outcome.undoable(Undo {
            label: said(U_MOVE, &folder, vec![Arg::int(A_COUNT, made as i64)]),
            steps,
        });
    }
    if !links.is_empty() {
        // Chi racconta l'esito con parole sue (l'albero raggruppa le note
        // rimaste per motivo) deve poter dire anche questi: la frase li ha
        // dentro il testo, `partial` parla solo delle note.
        let mut sources: Vec<&str> = Vec::new();
        for doc in links.iter().filter_map(|each| each.subject.as_ref()) {
            if !sources.contains(&doc.as_str()) {
                sources.push(doc.as_str());
            }
        }
        outcome = outcome.with_effect(CommandEffect::Custom {
            ns: "fub.notes.moved".into(),
            payload: serde_json::json!({ "links": sources }),
        });
    }
    Ok(outcome.partially(Partial::of(docs.len(), made, failed)))
}

pub(super) fn catalog_it(catalog: StringCatalog) -> StringCatalog {
    catalog
        .with("note.move.title", "Sposta le note in una cartella")
        .with(
            "note.move.desc",
            "Sposta più note nella stessa cartella con un'operazione sola, \
             riscrivendo i link che le nominano. Una nota il cui nome è già \
             preso nella cartella resta dov'è e l'esito la nomina; le altre \
             si spostano lo stesso.",
        )
        .with("note.move.docs.title", "Note da spostare")
        .with("note.move.docs.desc", "Le note da spostare, una o più.")
        .with("note.move.folder.title", "Cartella")
        .with(
            "note.move.folder.desc",
            "La cartella d'arrivo. Vuota è la radice del vault.",
        )
        .with(P_MOVE, "Note da spostare in «{folder}»: {count}")
        .with(
            P_MOVE_ROOT,
            "Note da spostare nella radice del vault: {count}",
        )
        .with(D_MOVE, "Note spostate in «{folder}»: {count}")
        .with(D_MOVE_ROOT, "Note spostate nella radice del vault: {count}")
        .with(
            D_MOVE_PARTIAL,
            "Note spostate in «{folder}»: {count} · Non spostate: {failed}",
        )
        .with(
            D_MOVE_PARTIAL_ROOT,
            "Note spostate nella radice del vault: {count} · Non spostate: {failed}",
        )
        .with(
            D_MOVE_RELINK,
            "Note spostate in «{folder}»: {count} · Collegamenti da guardare: {links}",
        )
        .with(
            D_MOVE_RELINK_ROOT,
            "Note spostate nella radice del vault: {count} · Collegamenti da guardare: {links}",
        )
        .with(
            D_MOVE_PARTIAL_RELINK,
            "Note spostate in «{folder}»: {count} · Non spostate: {failed} · \
             Collegamenti da guardare: {links}",
        )
        .with(
            D_MOVE_PARTIAL_RELINK_ROOT,
            "Note spostate nella radice del vault: {count} · Non spostate: {failed} · \
             Collegamenti da guardare: {links}",
        )
        .with(U_MOVE, "lo spostamento in «{folder}» · Note: {count}")
        .with(
            U_MOVE_ROOT,
            "lo spostamento nella radice del vault · Note: {count}",
        )
}

pub(super) fn catalog_en(catalog: StringCatalog) -> StringCatalog {
    catalog
        .with("note.move.title", "Move the notes to a folder")
        .with(
            "note.move.desc",
            "Moves several notes into the same folder in one operation, \
             rewriting the links that name them. A note whose name is already \
             taken in the folder stays where it is and the outcome names it; \
             the others move anyway.",
        )
        .with("note.move.docs.title", "Notes to move")
        .with("note.move.docs.desc", "The notes to move, one or more.")
        .with("note.move.folder.title", "Folder")
        .with(
            "note.move.folder.desc",
            "The destination folder. Empty is the vault root.",
        )
        .with(P_MOVE, "Notes to move into “{folder}”: {count}")
        .with(P_MOVE_ROOT, "Notes to move to the vault root: {count}")
        .with(D_MOVE, "Notes moved into “{folder}”: {count}")
        .with(D_MOVE_ROOT, "Notes moved to the vault root: {count}")
        .with(
            D_MOVE_PARTIAL,
            "Notes moved into “{folder}”: {count} · Not moved: {failed}",
        )
        .with(
            D_MOVE_PARTIAL_ROOT,
            "Notes moved to the vault root: {count} · Not moved: {failed}",
        )
        .with(
            D_MOVE_RELINK,
            "Notes moved into “{folder}”: {count} · Links to check: {links}",
        )
        .with(
            D_MOVE_RELINK_ROOT,
            "Notes moved to the vault root: {count} · Links to check: {links}",
        )
        .with(
            D_MOVE_PARTIAL_RELINK,
            "Notes moved into “{folder}”: {count} · Not moved: {failed} · \
             Links to check: {links}",
        )
        .with(
            D_MOVE_PARTIAL_RELINK_ROOT,
            "Notes moved to the vault root: {count} · Not moved: {failed} · \
             Links to check: {links}",
        )
        .with(U_MOVE, "moving into “{folder}” · Notes: {count}")
        .with(U_MOVE_ROOT, "moving to the vault root · Notes: {count}")
}
