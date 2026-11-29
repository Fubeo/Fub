//! Le frasi dei comandi di questo bundle, nelle due lingue del progetto.
//!
//! I comandi dichiarano chiavi (`Text::key`), il kernel le risolve col catalogo
//! del manifest ([`crate::manifest`]) nella lingua di chi guarda, come fa per
//! la manutenzione e per le feature ufficiali. Prima i titoli e le descrizioni
//! erano letterali inglesi, e arrivavano così anche nella palette italiana.
//!
//! Ogni riga tiene la chiave e le due lingue insieme: una frase nuova non
//! entra in una lingua sola. Il presidio è
//! `crates/fub-host/tests/commands_in_two_languages.rs`, che guarda l'elenco
//! della palette in italiano e in inglese.

use fub_abi::text::StringCatalog;

/// La lingua di ripiego per una lingua che il catalogo non ha: la stessa del
/// bundle di core (`fub_host::settings::CORE_DEFAULT_LOCALE`).
pub const DEFAULT_LOCALE: &str = "it";

pub(crate) const NORMALIZE_TITLE: &str = "cmd.import.normalize.title";
pub(crate) const NORMALIZE_DESC: &str = "cmd.import.normalize.desc";
pub(crate) const CONVERT_LEGACY_TITLE: &str = "cmd.import.convert-legacy.title";
pub(crate) const CONVERT_LEGACY_DESC: &str = "cmd.import.convert-legacy.desc";
pub(crate) const DEDUPE_TITLE: &str = "cmd.import.dedupe.title";
pub(crate) const DEDUPE_DESC: &str = "cmd.import.dedupe.desc";
pub(crate) const PREPARE_TITLE: &str = "cmd.import.prepare.title";
pub(crate) const PREPARE_DESC: &str = "cmd.import.prepare.desc";
pub(crate) const SAMPLE_TITLE: &str = "cmd.import.sample.title";
pub(crate) const SAMPLE_DESC: &str = "cmd.import.sample.desc";
pub(crate) const STATUS_TITLE: &str = "cmd.import.status.title";
pub(crate) const STATUS_DESC: &str = "cmd.import.status.desc";
pub(crate) const COMMIT_TITLE: &str = "cmd.import.commit.title";
pub(crate) const COMMIT_DESC: &str = "cmd.import.commit.desc";
pub(crate) const CANCEL_TITLE: &str = "cmd.import.cancel.title";
pub(crate) const CANCEL_DESC: &str = "cmd.import.cancel.desc";
pub(crate) const ROLLBACK_TITLE: &str = "cmd.import.rollback.title";
pub(crate) const ROLLBACK_DESC: &str = "cmd.import.rollback.desc";
pub(crate) const ABANDON_TITLE: &str = "cmd.import.abandon.title";
pub(crate) const ABANDON_DESC: &str = "cmd.import.abandon.desc";
pub(crate) const EXPORT_TITLE: &str = "cmd.export.run.title";
pub(crate) const EXPORT_DESC: &str = "cmd.export.run.desc";

pub(crate) const PARAM_DOCS: &str = "cmd.import.param.docs";
pub(crate) const PARAM_JOB: &str = "cmd.import.param.job";
pub(crate) const PARAM_SOURCE_JSON: &str = "cmd.import.param.source-json";
pub(crate) const PARAM_REQUEST_JSON: &str = "cmd.import.param.request-json";
pub(crate) const PARAM_COUNT: &str = "cmd.import.param.count";
pub(crate) const PARAM_EXPORT_REQUEST_JSON: &str = "cmd.export.param.request-json";

/// Chiave, italiano, inglese.
const PHRASES: &[(&str, &str, &str)] = &[
    (
        NORMALIZE_TITLE,
        "Normalizza le note importate",
        "Normalize imported notes",
    ),
    (
        NORMALIZE_DESC,
        "Sistema i fine riga, gli spazi in fondo alle righe e le vecchie forme \
         delle attività e delle evidenziazioni, con un'anteprima prima di cambiare.",
        "Fixes line endings, trailing spaces and legacy task and highlight forms, \
         with a preview before changing anything.",
    ),
    (
        CONVERT_LEGACY_TITLE,
        "Converti la sintassi di altre app",
        "Convert legacy syntax",
    ),
    (
        CONVERT_LEGACY_DESC,
        "Trasforma ciò che resta di Bear, Craft e Roam nelle forme del vault, con \
         un'anteprima.",
        "Turns Bear, Craft and Roam remnants into their vault equivalents, with a \
         preview.",
    ),
    (
        DEDUPE_TITLE,
        "Salta le importazioni ripetute",
        "Dedupe repeated imports",
    ),
    (
        DEDUPE_DESC,
        "Trova le note importate due volte dalla stessa origine e prepara di \
         saltarle, invece di farne una copia.",
        "Finds notes imported twice from the same source and plans to skip them \
         instead of making a copy.",
    ),
    (PREPARE_TITLE, "Prepara un'importazione", "Prepare import"),
    (
        PREPARE_DESC,
        "Mette da parte una sorgente e ne restituisce l'anteprima completa. \
         source_json è un ImportSource con i byte già letti; request_json, \
         facoltativo, è un ImportRequest. Un flusso aperto scade prima che il \
         lavoro parta.",
        "Stages a source and returns its complete preview. source_json is a \
         serialized ImportSource with in-hand bytes; request_json is an optional \
         serialized ImportRequest. Stream handles expire before jobs run.",
    ),
    (
        SAMPLE_TITLE,
        "Anteprima di un'importazione preparata",
        "Sample import preview",
    ),
    (
        SAMPLE_DESC,
        "Mostra al massimo 20 dei documenti previsti e ciò che l'importazione \
         preparata non può portare.",
        "Shows at most 20 planned documents and the loss report of a staged \
         import.",
    ),
    (STATUS_TITLE, "Stato dell'importazione", "Import status"),
    (
        STATUS_DESC,
        "Dice a che punto è un'importazione preparata, anche dopo un riavvio: se è \
         stata applicata o se va ripresa.",
        "Inspects a staged import and its commit and recovery state, also after a \
         restart.",
    ),
    (
        COMMIT_TITLE,
        "Applica l'importazione preparata",
        "Commit staged import",
    ),
    (
        COMMIT_DESC,
        "Ricontrolla l'anteprima e le copie di prima, poi applica. Ripetuto, \
         restituisce la ricevuta già data.",
        "Rechecks the preview and the preimages, then applies. Repeated, it \
         returns its prior receipt.",
    ),
    (
        CANCEL_TITLE,
        "Annulla l'importazione preparata",
        "Cancel staged import",
    ),
    (
        CANCEL_DESC,
        "Toglie ciò che era stato messo da parte e non è ancora applicato. Se \
         l'importazione è già in corso, va prima riportata indietro.",
        "Removes uncommitted staged input. An active journal must be rolled back \
         first.",
    ),
    (
        ROLLBACK_TITLE,
        "Riporta indietro l'importazione",
        "Roll back import",
    ),
    (
        ROLLBACK_DESC,
        "Rimette le note com'erano prima, se nessuna modifica fatta dopo si \
         scontra con il ripristino.",
        "Restores the preimages if no later user edit conflicts.",
    ),
    (
        ABANDON_TITLE,
        "Abbandona un'importazione interrotta",
        "Abandon interrupted import",
    ),
    (
        ABANDON_DESC,
        "Lascia il vault com'è: butta il registro e le copie di prima di \
         un'importazione interrotta senza toccare nessuna nota. Serve quando non \
         si può provare quali note siano dell'importazione. Un'importazione \
         applicata si riporta indietro, invece.",
        "Keeps the vault as it is: discards the journal and preimages of an \
         interrupted import without touching any target. Use it when rollback \
         cannot prove which targets are the import's. A committed import is \
         rolled back instead.",
    ),
    (EXPORT_TITLE, "Esporta i documenti", "Export documents"),
    (
        EXPORT_DESC,
        "Esporta con uno dei formati registrati; il risultato del lavoro contiene \
         i byte del file. request_json è un ExportRequest.",
        "Runs a registered export target; the job result contains the portable \
         artifact bytes. request_json is a serialized ExportRequest.",
    ),
    (PARAM_DOCS, "Note", "Documents"),
    (PARAM_JOB, "Codice dell'importazione", "Stable import ID"),
    (
        PARAM_SOURCE_JSON,
        "Sorgente (ImportSource in JSON)",
        "Source (ImportSource as JSON)",
    ),
    (
        PARAM_REQUEST_JSON,
        "Richiesta (ImportRequest in JSON)",
        "Request (ImportRequest as JSON)",
    ),
    (PARAM_COUNT, "Quanti documenti mostrare", "Sample size"),
    (
        PARAM_EXPORT_REQUEST_JSON,
        "Richiesta (ExportRequest in JSON)",
        "Request (ExportRequest as JSON)",
    ),
];

/// I due cataloghi del bundle, quelli che il manifest porta al kernel.
pub fn catalog() -> Vec<StringCatalog> {
    let (mut it, mut en) = (StringCatalog::new("it"), StringCatalog::new("en"));
    for (key, italiano, english) in PHRASES {
        it = it.with(*key, *italiano);
        en = en.with(*key, *english);
    }
    vec![it, en]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_key_is_written_once() {
        let mut keys: Vec<&str> = PHRASES.iter().map(|(key, _, _)| *key).collect();
        let total = keys.len();
        keys.sort_unstable();
        keys.dedup();
        assert_eq!(keys.len(), total, "una chiave scritta due volte");
    }
}
