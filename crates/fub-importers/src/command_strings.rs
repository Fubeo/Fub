//! Le frasi dei comandi dell'importatore — titoli, descrizioni, nomi dei
//! campi e delle importazioni da scegliere — nelle due lingue del progetto.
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

use fub_abi::text::StringCatalog;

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
/// Un'importazione completata.
pub(crate) const JOB_COMMITTED: &str = "importers.job.committed";
/// Un'importazione interrotta, da recuperare.
pub(crate) const JOB_INTERRUPTED: &str = "importers.job.interrupted";
/// Le stesse tre senza la data, quando l'anteprima non c'è più.
pub(crate) const JOB_COMMITTED_UNDATED: &str = "importers.job.committed.undated";
pub(crate) const JOB_INTERRUPTED_UNDATED: &str = "importers.job.interrupted.undated";

const PHRASES: &[Phrase] = &[
    (
        PREPARE_TITLE,
        "Prepara un'importazione",
        "Prepare import",
    ),
    (
        PREPARE_DESC,
        "Deposita una sorgente e ne prepara l'anteprima completa, senza scrivere niente nel vault.",
        "Stage a source and receive its complete preview. source_json is a serialized ImportSource with in-hand bytes; request_json is an optional serialized ImportRequest. Stream handles expire before jobs run.",
    ),
    (
        SAMPLE_TITLE,
        "Mostra un esempio di un'importazione in anteprima",
        "Sample import preview",
    ),
    (
        SAMPLE_DESC,
        "Elenca al più 20 note che l'importazione creerebbe, con ciò che non passa.",
        "Read at most 20 planned documents and the loss report from a staged import.",
    ),
    (
        STATUS_TITLE,
        "Stato di un'importazione",
        "Import status",
    ),
    (
        STATUS_DESC,
        "Dice a che punto è un'importazione: in anteprima, completata, o interrotta e da recuperare dopo un riavvio.",
        "Inspect a staged import and its commit/recovery state after restart.",
    ),
    (
        COMMIT_TITLE,
        "Completa un'importazione in anteprima",
        "Commit staged import",
    ),
    (
        COMMIT_DESC,
        "Ricontrolla l'anteprima e le note di partenza, poi importa. Ripeterla restituisce la ricevuta di prima.",
        "Recheck preview and preimages, then apply; repeat returns its prior receipt.",
    ),
    (
        CANCEL_TITLE,
        "Scarta un'importazione in anteprima",
        "Cancel staged import",
    ),
    (
        CANCEL_DESC,
        "Toglie la sorgente depositata e mai importata. Un'importazione interrotta va prima annullata.",
        "Remove uncommitted staged input. An active journal must be rolled back first.",
    ),
    (
        ROLLBACK_TITLE,
        "Annulla un'importazione",
        "Roll back import",
    ),
    (
        ROLLBACK_DESC,
        "Rimette le note com'erano prima dell'importazione, se nessuno le ha cambiate dopo.",
        "Restore preimages if no later user edit conflicts.",
    ),
    (
        ABANDON_TITLE,
        "Lascia com'è un'importazione interrotta",
        "Abandon interrupted import",
    ),
    (
        ABANDON_DESC,
        "Tiene il vault com'è: dimentica il registro e le copie di un'importazione interrotta senza toccare le note. Serve quando l'annullamento non sa dire quali note sono dell'importazione; un'importazione completata si annulla.",
        "Keep the vault as it is: discard the journal and preimages of an interrupted import without touching any target. Use it when rollback cannot prove which targets are the import's. A committed import is rolled back instead.",
    ),
    (
        EXPORT_TITLE,
        "Esporta documenti",
        "Export documents",
    ),
    (
        EXPORT_DESC,
        "Esporta con un formato registrato: le copie arrivano nel centro attività. request_json è una ExportRequest serializzata.",
        "Run a registered export target; job result contains portable artifact bytes. request_json is a serialized ExportRequest.",
    ),
    (
        NORMALIZE_TITLE,
        "Normalizza le note importate",
        "Normalize imported notes",
    ),
    (
        NORMALIZE_DESC,
        "Sistema fine riga, spazi in coda e vecchie forme di attività ed evidenziazioni, con anteprima.",
        "Line endings, trailing space, legacy task/highlight forms, with preview.",
    ),
    (
        CONVERT_TITLE,
        "Converti la sintassi di altre app",
        "Convert legacy syntax",
    ),
    (
        CONVERT_DESC,
        "Porta i resti di Bear, Craft e Roam nelle forme del vault, con anteprima.",
        "Bear/Craft/Roam remnants to vault equivalents, with preview.",
    ),
    (
        DEDUPE_TITLE,
        "Salta le importazioni ripetute",
        "Dedupe repeated imports",
    ),
    (
        DEDUPE_DESC,
        "Prepara il salto delle note che hanno lo stesso id o la stessa impronta della sorgente.",
        "Plan skips for notes with identical source ids/hashes.",
    ),
    (PARAM_JOB, "Importazione", "Import"),
    (PARAM_NEW_JOB, "Id della nuova importazione", "New import ID"),
    (PARAM_SOURCE, "Sorgente (ImportSource in JSON)", "ImportSource JSON"),
    (PARAM_REQUEST, "Richiesta (ImportRequest in JSON)", "ImportRequest JSON"),
    (
        PARAM_EXPORT_REQUEST,
        "Richiesta (ExportRequest in JSON)",
        "ExportRequest JSON",
    ),
    (PARAM_COUNT, "Quante note mostrare", "Sample size"),
    (PARAM_DOCS, "Note", "Documents"),
    (
        JOB_STAGED,
        "{name} — in anteprima, {when}",
        "{name} — staged, {when}",
    ),
    (
        JOB_COMMITTED,
        "{name} — importata, {when}",
        "{name} — committed, {when}",
    ),
    (
        JOB_INTERRUPTED,
        "{name} — interrotta, {when}",
        "{name} — interrupted, {when}",
    ),
    (
        JOB_COMMITTED_UNDATED,
        "{name} — importata",
        "{name} — committed",
    ),
    (
        JOB_INTERRUPTED_UNDATED,
        "{name} — interrotta",
        "{name} — interrupted",
    ),
];

/// Il catalogo dei comandi, una voce per lingua.
pub fn catalog() -> Vec<StringCatalog> {
    let mut it = StringCatalog::new("it");
    let mut en = StringCatalog::new("en");
    for (key, italian, english) in PHRASES {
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
}
