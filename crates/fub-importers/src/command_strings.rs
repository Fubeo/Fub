//! Le frasi dei comandi dell'importatore — titoli, descrizioni, nomi dei
//! campi e delle importazioni da scegliere, esiti, piani ed errori che una
//! persona incontra importando — nelle due lingue del progetto.
//!
//! I comandi `import.*` e `export.run` arrivano a palette e CLI attraverso il
//! registro, che li risolve col catalogo di chi li ha registrati
//! ([`crate::manifest`] lo porta). Prima erano frasi inglesi fisse, e la
//! palette le mostrava così anche in italiano.
//!
//! Ogni riga tiene la chiave e le due lingue insieme, come
//! [`crate::notes`]: una frase nuova non entra in una lingua sola. Le chiavi
//! cominciano con `importers.`, e non toccano quelle del rapporto
//! (`transfer.`).

use fub_abi::text::{Arg, StringCatalog, Text};

/// Una frase: la chiave, l'italiano, l'inglese.
type Phrase = (&'static str, &'static str, &'static str);

pub(crate) const PREPARE_TITLE: &str = "importers.prepare.title";
pub(crate) const PREPARE_DESC: &str = "importers.prepare.desc";
pub(crate) const SAMPLE_TITLE: &str = "importers.sample.title";
pub(crate) const SAMPLE_DESC: &str = "importers.sample.desc";
pub(crate) const STATUS_TITLE: &str = "importers.status.title";
pub(crate) const STATUS_DESC: &str = "importers.status.desc";
pub(crate) const COMMIT_TITLE: &str = "importers.commit.title";
pub(crate) const COMMIT_DESC: &str = "importers.commit.desc";
pub(crate) const CANCEL_TITLE: &str = "importers.cancel.title";
pub(crate) const CANCEL_DESC: &str = "importers.cancel.desc";
pub(crate) const ROLLBACK_TITLE: &str = "importers.rollback.title";
pub(crate) const ROLLBACK_DESC: &str = "importers.rollback.desc";
pub(crate) const ABANDON_TITLE: &str = "importers.abandon.title";
pub(crate) const ABANDON_DESC: &str = "importers.abandon.desc";
pub(crate) const EXPORT_TITLE: &str = "importers.export.title";
pub(crate) const EXPORT_DESC: &str = "importers.export.desc";
pub(crate) const NORMALIZE_TITLE: &str = "importers.normalize.title";
pub(crate) const NORMALIZE_DESC: &str = "importers.normalize.desc";
pub(crate) const CONVERT_TITLE: &str = "importers.convert_legacy.title";
pub(crate) const CONVERT_DESC: &str = "importers.convert_legacy.desc";
pub(crate) const DEDUPE_TITLE: &str = "importers.dedupe.title";
pub(crate) const DEDUPE_DESC: &str = "importers.dedupe.desc";

/// Il campo dell'importazione su cui lavorare: si sceglie dall'elenco.
pub(crate) const PARAM_JOB: &str = "importers.param.job";
/// L'id di un'importazione nuova (`import.prepare`).
pub(crate) const PARAM_NEW_JOB: &str = "importers.param.new_job";
pub(crate) const PARAM_SOURCE: &str = "importers.param.source_json";
pub(crate) const PARAM_REQUEST: &str = "importers.param.request_json";
pub(crate) const PARAM_EXPORT_REQUEST: &str = "importers.param.export_request_json";
pub(crate) const PARAM_COUNT: &str = "importers.param.count";
pub(crate) const PARAM_DOCS: &str = "importers.param.docs";

/// Un'importazione in anteprima, da scegliere: `{name}` è la sorgente, `{when}` quando è stata preparata.
pub(crate) const JOB_STAGED: &str = "importers.job.staged";
/// Un'importazione chiesta e mai arrivata all'anteprima.
pub(crate) const JOB_WAITING: &str = "importers.job.waiting";
/// Un'importazione completata.
pub(crate) const JOB_COMMITTED: &str = "importers.job.committed";
/// Un'importazione interrotta, da recuperare.
pub(crate) const JOB_INTERRUPTED: &str = "importers.job.interrupted";
/// Le stesse tre senza la data, quando l'anteprima non c'è più.
pub(crate) const JOB_COMMITTED_UNDATED: &str = "importers.job.committed.undated";
pub(crate) const JOB_INTERRUPTED_UNDATED: &str = "importers.job.interrupted.undated";

// --- Gli esiti dei comandi di sistemazione (`normalize.rs`) -------------------
// `{count}` e `{total}` sono numeri di note, `{failed}` quante non sono riuscite.

/// Il piano di «Normalizza»: quante note cambierebbe, su quante guardate.
pub(crate) const NORMALIZE_PLAN: &str = "importers.normalize.plan";
pub(crate) const NORMALIZE_DONE: &str = "importers.normalize.done";
pub(crate) const NORMALIZE_DONE_PARTIAL: &str = "importers.normalize.done.partial";
/// Che cosa disfa «Annulla» dopo «Normalizza».
pub(crate) const NORMALIZE_UNDO: &str = "importers.normalize.undo";
pub(crate) const CONVERT_PLAN: &str = "importers.convert_legacy.plan";
pub(crate) const CONVERT_DONE: &str = "importers.convert_legacy.done";
pub(crate) const CONVERT_DONE_PARTIAL: &str = "importers.convert_legacy.done.partial";
pub(crate) const CONVERT_UNDO: &str = "importers.convert_legacy.undo";
pub(crate) const DEDUPE_PLAN: &str = "importers.dedupe.plan";
pub(crate) const DEDUPE_DONE: &str = "importers.dedupe.done";

// --- Le risposte dei comandi d'importazione (`transfer_commands.rs`) ----------
// `{name}` è il nome della sorgente (un dato), `{notes}` quante note,
// `{problems}` quante righe del rapporto chiedono attenzione.

/// «Stato»: in anteprima dal `{when}`.
pub(crate) const STATUS_STAGED: &str = "importers.status.staged";
pub(crate) const STATUS_COMMITTED: &str = "importers.status.committed";
pub(crate) const STATUS_INTERRUPTED: &str = "importers.status.interrupted";
/// «Esempio»: `{list}` sono i nomi delle prime note, separati da virgole.
pub(crate) const SAMPLE_RESULT: &str = "importers.sample.result";
pub(crate) const SAMPLE_EMPTY: &str = "importers.sample.empty";
/// Che cosa farebbe un comando che accoda un lavoro: il piano che la palette
/// mostra prima di «Applica».
pub(crate) const PLAN_PREPARE: &str = "importers.plan.prepare";
pub(crate) const PLAN_COMMIT: &str = "importers.plan.commit";
pub(crate) const PLAN_CANCEL: &str = "importers.plan.cancel";
pub(crate) const PLAN_ROLLBACK: &str = "importers.plan.rollback";
pub(crate) const PLAN_ABANDON: &str = "importers.plan.abandon";
/// `{target}` è il nome leggibile del formato d'esportazione.
pub(crate) const PLAN_EXPORT: &str = "importers.plan.export";
/// Il lavoro è partito: dove seguirlo.
pub(crate) const QUEUED_PREPARE: &str = "importers.queued.prepare";
pub(crate) const QUEUED_COMMIT: &str = "importers.queued.commit";
pub(crate) const QUEUED_CANCEL: &str = "importers.queued.cancel";
pub(crate) const QUEUED_ROLLBACK: &str = "importers.queued.rollback";
pub(crate) const QUEUED_ABANDON: &str = "importers.queued.abandon";
pub(crate) const QUEUED_EXPORT: &str = "importers.queued.export";

// --- Gli errori che una persona incontra importando ---------------------------
// `{name}` è il nome della sorgente (o l'id, se l'anteprima non c'è più),
// `{doc}` una nota del vault, `{reason}` il dettaglio di un altro errore.
// Gli errori di integrità (un registro illeggibile, un tetto superato) restano
// frasi tecniche: dicono un guasto, non un gesto da fare.

pub(crate) const ERR_SAMPLE_COUNT: &str = "importers.error.sample_count";
pub(crate) const ERR_UNKNOWN_TARGET: &str = "importers.error.unknown_target";
pub(crate) const ERR_NO_PREVIEW: &str = "importers.error.no_preview";
pub(crate) const ERR_ALREADY_STAGED: &str = "importers.error.already_staged";
pub(crate) const ERR_CANCEL_COMMITTED: &str = "importers.error.cancel_committed";
pub(crate) const ERR_SOURCE_GONE: &str = "importers.error.source_gone";
pub(crate) const ERR_SOURCE_CHANGED: &str = "importers.error.source_changed";
pub(crate) const ERR_INTERRUPTED: &str = "importers.error.interrupted";
pub(crate) const ERR_PREVIEW_STALE: &str = "importers.error.preview_stale";
pub(crate) const ERR_DOC_CHANGED: &str = "importers.error.doc_changed";
pub(crate) const ERR_NEEDS_RECOVERY: &str = "importers.error.needs_recovery";
/// Lo stesso, quando il ritorno indietro si è fermato su una nota: una frase
/// intera per motivo, perché un messaggio non si annida in un altro e il
/// motivo deve arrivare nella lingua di chi guarda.
pub(crate) const ERR_NEEDS_RECOVERY_VANISHED: &str = "importers.error.needs_recovery.vanished";
pub(crate) const ERR_NEEDS_RECOVERY_CHANGED_AFTER: &str =
    "importers.error.needs_recovery.changed_after";
pub(crate) const ERR_NEEDS_RECOVERY_UNPROVEN: &str = "importers.error.needs_recovery.unproven";
pub(crate) const ERR_DIVERGED: &str = "importers.error.diverged";
pub(crate) const ERR_VANISHED: &str = "importers.error.vanished";
pub(crate) const ERR_CHANGED_AFTER: &str = "importers.error.changed_after";
pub(crate) const ERR_UNPROVEN: &str = "importers.error.unproven";
pub(crate) const ERR_ABANDON_COMMITTED: &str = "importers.error.abandon_committed";

const PHRASES: &[Phrase] = &[
    (
        PREPARE_TITLE,
        "Prepara un'importazione",
        "Prepare an import",
    ),
    (
        PREPARE_DESC,
        "Deposita una sorgente e ne prepara l'anteprima completa, senza scrivere niente nel vault.",
        "Store a source and prepare its complete preview, without writing anything in the vault.",
    ),
    (
        SAMPLE_TITLE,
        "Mostra un esempio di un'importazione in anteprima",
        "Show a sample of an import in preview",
    ),
    (
        SAMPLE_DESC,
        "Elenca al più 20 note che l'importazione creerebbe, con ciò che non passa.",
        "List at most 20 notes the import would create, with what does not carry over.",
    ),
    (
        STATUS_TITLE,
        "Stato di un'importazione",
        "Import status",
    ),
    (
        STATUS_DESC,
        "Dice a che punto è un'importazione: in anteprima, completata, o interrotta e da recuperare dopo un riavvio.",
        "Say how far an import is: in preview, complete, or interrupted and to recover after a restart.",
    ),
    (
        COMMIT_TITLE,
        "Completa un'importazione in anteprima",
        "Complete an import in preview",
    ),
    (
        COMMIT_DESC,
        "Ricontrolla l'anteprima e le note di partenza, poi importa. Ripeterla restituisce la ricevuta di prima.",
        "Check the preview and the starting notes again, then import. Repeating it gives back the earlier receipt.",
    ),
    (
        CANCEL_TITLE,
        "Scarta un'importazione in anteprima",
        "Discard an import in preview",
    ),
    (
        CANCEL_DESC,
        "Toglie la sorgente depositata e mai importata. Un'importazione interrotta va prima annullata.",
        "Remove the stored source that was never imported. An interrupted import must be rolled back first.",
    ),
    (
        ROLLBACK_TITLE,
        "Annulla un'importazione",
        "Roll back an import",
    ),
    (
        ROLLBACK_DESC,
        "Rimette le note com'erano prima dell'importazione, se nessuno le ha cambiate dopo.",
        "Put the notes back as they were before the import, if nobody changed them since.",
    ),
    (
        ABANDON_TITLE,
        "Lascia com'è un'importazione interrotta",
        "Leave an interrupted import as it is",
    ),
    (
        ABANDON_DESC,
        "Tiene il vault com'è: dimentica il registro e le copie di un'importazione interrotta senza toccare le note. Serve quando l'annullamento non sa dire quali note sono dell'importazione; un'importazione completata si annulla.",
        "Keep the vault as it is: forget the record and the copies of an interrupted import without touching the notes. Use it when rolling back cannot tell which notes come from the import; a complete import is rolled back instead.",
    ),
    (
        EXPORT_TITLE,
        "Esporta documenti",
        "Export documents",
    ),
    (
        EXPORT_DESC,
        "Esporta con un formato registrato: le copie arrivano nel centro attività.",
        "Export with a registered format: the copies arrive in the activity center.",
    ),
    (
        NORMALIZE_TITLE,
        "Normalizza le note importate",
        "Normalize imported notes",
    ),
    (
        NORMALIZE_DESC,
        "Rende uguali i fine riga e toglie gli spazi in coda, con anteprima.",
        "Make line endings uniform and remove trailing spaces, with preview.",
    ),
    (
        CONVERT_TITLE,
        "Segna i collegamenti ad altre app",
        "Mark links to other apps",
    ),
    (
        CONVERT_DESC,
        "Mette un segno accanto ai collegamenti di Bear e Craft, che nel vault non portano a niente. I collegamenti restano. Con anteprima.",
        "Put a mark beside Bear and Craft links, which lead nowhere in the vault. The links stay. With preview.",
    ),
    (
        DEDUPE_TITLE,
        "Trova le importazioni ripetute",
        "Find repeated imports",
    ),
    (
        DEDUPE_DESC,
        "Trova le note importate più volte dalla stessa sorgente e dice quali sono. Non ne toglie nessuna.",
        "Find the notes imported more than once from the same source and say which ones. None is removed.",
    ),
    (PARAM_JOB, "Importazione", "Import"),
    (PARAM_NEW_JOB, "Nome interno della nuova importazione", "Internal name of the new import"),
    (PARAM_SOURCE, "Sorgente (ImportSource in JSON)", "Source (ImportSource in JSON)"),
    (PARAM_REQUEST, "Richiesta (ImportRequest in JSON)", "Request (ImportRequest in JSON)"),
    (
        PARAM_EXPORT_REQUEST,
        "Richiesta (ExportRequest in JSON)",
        "Request (ExportRequest in JSON)",
    ),
    (PARAM_COUNT, "Quante note mostrare", "How many notes to show"),
    (PARAM_DOCS, "Note", "Notes"),
    (
        JOB_STAGED,
        "{name} — in anteprima, {when}",
        "{name} — in preview, {when}",
    ),
    (
        JOB_WAITING,
        "{name} — senza anteprima",
        "{name} — no preview yet",
    ),
    (
        JOB_COMMITTED,
        "{name} — importata, {when}",
        "{name} — imported, {when}",
    ),
    (
        JOB_INTERRUPTED,
        "{name} — interrotta, {when}",
        "{name} — interrupted, {when}",
    ),
    (
        JOB_COMMITTED_UNDATED,
        "{name} — importata",
        "{name} — imported",
    ),
    (
        JOB_INTERRUPTED_UNDATED,
        "{name} — interrotta",
        "{name} — interrupted",
    ),
    (
        NORMALIZE_PLAN,
        "Note da sistemare: {count} su {total}",
        "Notes to tidy up: {count} of {total}",
    ),
    (NORMALIZE_DONE, "Note sistemate: {count}", "Notes tidied up: {count}"),
    (
        NORMALIZE_DONE_PARTIAL,
        "Note sistemate: {count} · Non riuscite: {failed}",
        "Notes tidied up: {count} · Failed: {failed}",
    ),
    (
        NORMALIZE_UNDO,
        "la sistemazione delle note importate · Note: {count}",
        "tidying up the imported notes · Notes: {count}",
    ),
    (
        CONVERT_PLAN,
        "Note da segnare: {count} su {total}",
        "Notes to mark: {count} of {total}",
    ),
    (CONVERT_DONE, "Note segnate: {count}", "Notes marked: {count}"),
    (
        CONVERT_DONE_PARTIAL,
        "Note segnate: {count} · Non riuscite: {failed}",
        "Notes marked: {count} · Failed: {failed}",
    ),
    (
        CONVERT_UNDO,
        "i segni accanto ai collegamenti di altre app · Note: {count}",
        "marking links to other apps · Notes: {count}",
    ),
    (
        DEDUPE_PLAN,
        "Copie ripetute: {count} su {total} note",
        "Repeated copies: {count} of {total} notes",
    ),
    (
        DEDUPE_DONE,
        "Copie ripetute trovate: {count} su {total} note",
        "Repeated copies found: {count} of {total} notes",
    ),
    (
        STATUS_STAGED,
        "L'importazione di «{name}» è in anteprima dal {when} · Note da importare: {notes} · Problemi: {problems}",
        "The import of «{name}» is in preview since {when} · Notes to import: {notes} · Problems: {problems}",
    ),
    (
        STATUS_COMMITTED,
        "L'importazione di «{name}» è completata · Note importate: {notes} · Problemi: {problems}",
        "The import of «{name}» is complete · Notes imported: {notes} · Problems: {problems}",
    ),
    (
        STATUS_INTERRUPTED,
        "L'importazione di «{name}» si è interrotta: annullala, o lasciala com'è · Note: {notes} · Problemi: {problems}",
        "The import of «{name}» was interrupted: roll it back, or leave it as it is · Notes: {notes} · Problems: {problems}",
    ),
    (
        SAMPLE_RESULT,
        "«{name}» · Note: {notes} · Le prime: {list} · Problemi: {problems}",
        "«{name}» · Notes: {notes} · First ones: {list} · Problems: {problems}",
    ),
    (
        SAMPLE_EMPTY,
        "«{name}» non crea nessuna nota · Problemi: {problems}",
        "«{name}» creates no notes · Problems: {problems}",
    ),
    (
        PLAN_PREPARE,
        "Prepara l'anteprima di «{name}»: nel vault non si scrive niente.",
        "Prepares the preview of «{name}»: nothing is written to the vault.",
    ),
    (
        PLAN_COMMIT,
        "Importa «{name}» nel vault · Note: {notes}",
        "Imports «{name}» into the vault · Notes: {notes}",
    ),
    (
        PLAN_CANCEL,
        "Scarta l'anteprima di «{name}»: il vault resta com'è.",
        "Discards the preview of «{name}»: the vault stays as it is.",
    ),
    (
        PLAN_ROLLBACK,
        "Rimette le note com'erano prima dell'importazione di «{name}», se nessuno le ha cambiate dopo.",
        "Puts the notes back as they were before importing «{name}», if nobody changed them since.",
    ),
    (
        PLAN_ABANDON,
        "Dimentica l'importazione interrotta di «{name}» e lascia le note come sono adesso.",
        "Forgets the interrupted import of «{name}» and leaves the notes as they are now.",
    ),
    (
        PLAN_EXPORT,
        "Esporta in «{target}»: le copie arrivano nel centro attività.",
        "Exports to «{target}»: the copies arrive in the activity center.",
    ),
    (
        QUEUED_PREPARE,
        "Anteprima di «{name}» in preparazione: la segui nel centro attività.",
        "Preparing the preview of «{name}»: follow it in the activity center.",
    ),
    (
        QUEUED_COMMIT,
        "Importazione di «{name}» avviata: la segui nel centro attività.",
        "Import of «{name}» started: follow it in the activity center.",
    ),
    (
        QUEUED_CANCEL,
        "Scarto dell'anteprima di «{name}» avviato: lo segui nel centro attività.",
        "Discarding the preview of «{name}»: follow it in the activity center.",
    ),
    (
        QUEUED_ROLLBACK,
        "Annullamento dell'importazione di «{name}» avviato: lo segui nel centro attività.",
        "Rolling back the import of «{name}»: follow it in the activity center.",
    ),
    (
        QUEUED_ABANDON,
        "L'importazione interrotta di «{name}» si lascia com'è: lo segui nel centro attività.",
        "Leaving the interrupted import of «{name}» as it is: follow it in the activity center.",
    ),
    (
        QUEUED_EXPORT,
        "Esportazione in «{target}» avviata: la segui nel centro attività.",
        "Export to «{target}» started: follow it in the activity center.",
    ),
    (
        ERR_SAMPLE_COUNT,
        "Quante note mostrare: un numero intero da 1 a 20.",
        "Sample size: a whole number from 1 to 20.",
    ),
    (
        ERR_UNKNOWN_TARGET,
        "Il formato d'esportazione «{target}» non c'è: forse il plugin che lo offriva è stato tolto.",
        "The export format «{target}» is not available: the plugin that offered it may have been removed.",
    ),
    (
        ERR_NO_PREVIEW,
        "L'importazione «{name}» non ha più l'anteprima: preparala di nuovo.",
        "The import «{name}» has no preview any more: prepare it again.",
    ),
    (
        ERR_ALREADY_STAGED,
        "C'è già un'importazione «{name}» in anteprima: completala o scartala prima.",
        "There is already an import «{name}» in preview: complete or discard it first.",
    ),
    (
        ERR_CANCEL_COMMITTED,
        "L'importazione di «{name}» è già entrata nel vault, del tutto o in parte: annullala invece di scartarla.",
        "The import of «{name}» has already reached the vault, fully or in part: roll it back instead of discarding it.",
    ),
    (
        ERR_SOURCE_GONE,
        "La sorgente di «{name}» non c'è più: prepara di nuovo l'importazione.",
        "The source of «{name}» is gone: prepare the import again.",
    ),
    (
        ERR_SOURCE_CHANGED,
        "La sorgente di «{name}» è cambiata dopo l'anteprima: prepara di nuovo l'importazione.",
        "The source of «{name}» changed after the preview: prepare the import again.",
    ),
    (
        ERR_INTERRUPTED,
        "L'importazione di «{name}» si è interrotta: annullala, o lasciala com'è, prima di riprovare.",
        "The import of «{name}» was interrupted: roll it back, or leave it as it is, before trying again.",
    ),
    (
        ERR_PREVIEW_STALE,
        "Il vault è cambiato dopo l'anteprima di «{name}»: nessuna nota è stata toccata. Prepara di nuovo l'importazione.",
        "The vault changed after the preview of «{name}»: no note was touched. Prepare the import again.",
    ),
    (
        ERR_DOC_CHANGED,
        "«{doc}» è cambiata dopo l'anteprima: nessuna nota è stata toccata. Prepara di nuovo l'importazione.",
        "«{doc}» changed after the preview: no note was touched. Prepare the import again.",
    ),
    (
        ERR_NEEDS_RECOVERY,
        "L'importazione di «{name}» si è fermata a metà e non è tornata indietro da sola ({reason}): annullala, o lasciala com'è. Le copie delle note di prima restano da parte.",
        "The import of «{name}» stopped halfway and did not undo itself ({reason}): roll it back, or leave it as it is. The copies of the notes as they were are kept.",
    ),
    (
        ERR_NEEDS_RECOVERY_VANISHED,
        "L'importazione di «{name}» si è fermata a metà e non si è annullata da sola: «{doc}» non c'è più. Annullala, o lasciala com'è; le note di prima restano da parte.",
        "The import of «{name}» stopped halfway and did not undo itself: «{doc}» is gone. Roll it back, or leave it as it is; the notes as they were are kept.",
    ),
    (
        ERR_NEEDS_RECOVERY_CHANGED_AFTER,
        "L'importazione di «{name}» si è fermata a metà e non si è annullata da sola: «{doc}» è stata modificata nel frattempo, e le tue modifiche non si cancellano. Annullala, o lasciala com'è; le note di prima restano da parte.",
        "The import of «{name}» stopped halfway and did not undo itself: «{doc}» was edited in the meantime, and your edits are never erased. Roll it back, or leave it as it is; the notes as they were are kept.",
    ),
    (
        ERR_NEEDS_RECOVERY_UNPROVEN,
        "L'importazione di «{name}» si è fermata a metà e non si è annullata da sola: non risulta che «{doc}» l'abbia scritta l'importazione, e non si tocca. Annullala, o lasciala com'è; le note di prima restano da parte.",
        "The import of «{name}» stopped halfway and did not undo itself: nothing shows the import wrote «{doc}», so it is left alone. Roll it back, or leave it as it is; the notes as they were are kept.",
    ),
    (
        ERR_DIVERGED,
        "L'importazione di «{name}» ha scritto qualcosa di diverso dall'anteprima: le note sono tornate com'erano.",
        "The import of «{name}» wrote something different from the preview: the notes are back as they were.",
    ),
    (
        ERR_VANISHED,
        "«{doc}» non c'è più: l'annullamento non tocca niente, e le copie delle note di prima restano da parte.",
        "«{doc}» is gone: the rollback touches nothing, and the copies of the notes as they were are kept.",
    ),
    (
        ERR_CHANGED_AFTER,
        "«{doc}» è cambiata dopo l'importazione: l'annullamento non cancella le tue modifiche e non tocca niente.",
        "«{doc}» changed after the import: the rollback does not erase your edits and touches nothing.",
    ),
    (
        ERR_UNPROVEN,
        "«{doc}» non è com'era prima dell'importazione, e niente dice che l'abbia scritta l'importazione: resta com'è, e le copie delle note di prima restano da parte.",
        "«{doc}» is not as it was before the import, and nothing shows the import wrote it: it stays as it is, and the copies of the notes as they were are kept.",
    ),
    (
        ERR_ABANDON_COMMITTED,
        "L'importazione di «{name}» è completata: annullala invece di lasciarla com'è.",
        "The import of «{name}» is complete: roll it back instead of leaving it as it is.",
    ),
];

/// Una frase con il solo nome della sorgente, `{name}`: la forma più comune
/// degli esiti e degli errori d'importazione.
pub(crate) fn named(key: &str, name: impl Into<String>) -> Text {
    Text::message(key, vec![Arg::text("name", name)])
}

/// Una frase su una nota del vault, `{doc}`.
pub(crate) fn about_doc(key: &str, doc: impl std::fmt::Display) -> Text {
    Text::message(key, vec![Arg::text("doc", doc.to_string())])
}

/// Il catalogo dei comandi, una voce per lingua. Porta anche gli errori dei
/// trasferimenti ([`crate::source_errors`]): un comando o un lavoro che si
/// ferma ne dà uno, e l'host lo risolve con questo catalogo.
pub fn catalog() -> Vec<StringCatalog> {
    let mut it = StringCatalog::new("it");
    let mut en = StringCatalog::new("en");
    for (key, italian, english) in PHRASES.iter().chain(crate::source_errors::PHRASES) {
        it = it.with(*key, *italian);
        en = en.with(*key, *english);
    }
    vec![it, en]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ogni_chiave_una_volta_e_nel_suo_prefisso() {
        let mut keys: Vec<&str> = PHRASES.iter().map(|(key, _, _)| *key).collect();
        assert!(keys.iter().all(|key| key.starts_with("importers.")));
        let all = keys.len();
        keys.sort_unstable();
        keys.dedup();
        assert_eq!(keys.len(), all, "una chiave ripetuta nel catalogo");
    }

    /// Il catalogo arriva al kernel col manifest, nella lingua di ripiego del
    /// core: una chiave che il manifest non porta scenderebbe nuda.
    #[test]
    fn il_manifest_porta_il_catalogo() {
        let manifest = crate::manifest();
        assert_eq!(manifest.default_locale, crate::notes::DEFAULT_LOCALE);
        assert_eq!(manifest.strings, catalog());
    }

    /// La scheda «Scorciatoie» e la palette leggono i titoli in italiano;
    /// l'inglese resta quello di prima, parola per parola, perché è anche ciò
    /// che legge un chiamante programmatico (UX-104).
    #[test]
    fn la_scheda_scorciatoie_legge_l_italiano_e_l_inglese_resta_quello_di_prima() {
        use crate::normalize::{ImportCommands, IMPORT_DEDUPE};
        use crate::transfer_commands::{EXPORT_RUN, IMPORT_CANCEL};
        use fub_abi::locale::Locale;
        use fub_abi::text::Strings;
        use fub_abi::traits::CommandProvider;

        let catalogs = catalog();
        let title = |language: &str, id: &str| {
            let locale = Locale {
                language: language.to_string(),
                ..Locale::default()
            };
            let strings = Strings::new(&catalogs, crate::notes::DEFAULT_LOCALE, &locale);
            let spec = ImportCommands
                .commands()
                .into_iter()
                .find(|spec| spec.id == id)
                .unwrap_or_else(|| panic!("{id} non è fra i comandi"));
            strings.render(&spec.title)
        };
        assert_eq!(
            title("it", IMPORT_CANCEL),
            "Scarta un'importazione in anteprima"
        );
        assert_eq!(title("it", IMPORT_DEDUPE), "Trova le importazioni ripetute");
        assert_eq!(title("it", EXPORT_RUN), "Esporta documenti");
        assert_eq!(title("en", IMPORT_CANCEL), "Discard an import in preview");
        assert_eq!(title("en", EXPORT_RUN), "Export documents");
    }
}
