//! Le parole dei comandi del bundle dei trasferimenti: titoli, descrizioni e
//! campi di `import.*`, `export.run` e delle conversioni (UX-104).
//!
//! I comandi le portano come [`Text::key`](fub_abi::text::Text::key) e il
//! manifest ([`crate::manifest`]) porta questo catalogo: il kernel le risolve
//! nella lingua della persona sulla via d'uscita, come per ogni bundle
//! ufficiale. Prima erano letterali inglesi, e la scheda «Scorciatoie» e la
//! palette mostravano «Cancel staged import» in mezzo all'italiano.
//!
//! L'inglese resta quello di prima, parola per parola: è anche ciò che legge
//! un chiamante programmatico per scegliere fra due comandi.

use fub_abi::text::StringCatalog;

/// La lingua di ripiego del bundle, come quella del core.
pub const DEFAULT_LOCALE: &str = "it";

/// Chiave, italiano, inglese.
const STRINGS: &[(&str, &str, &str)] = &[
    (
        "importers.cmd.prepare.title",
        "Prepara un'importazione",
        "Prepare import",
    ),
    (
        "importers.cmd.prepare.desc",
        "Prepara una sorgente da importare e ne restituisce l'anteprima completa, senza scrivere nel vault. La sorgente e la richiesta arrivano in JSON, come le scrive un'automazione; un flusso aperto scade prima che il lavoro parta.",
        "Stage a source and receive its complete preview. source_json is a serialized ImportSource with in-hand bytes; request_json is an optional serialized ImportRequest. Stream handles expire before jobs run.",
    ),
    (
        "importers.cmd.sample.title",
        "Anteprima di un'importazione",
        "Sample import preview",
    ),
    (
        "importers.cmd.sample.desc",
        "Legge al massimo 20 note previste e l'elenco di ciò che andrebbe perso da un'importazione preparata.",
        "Read at most 20 planned documents and the loss report from a staged import.",
    ),
    (
        "importers.cmd.status.title",
        "Stato dell'importazione",
        "Import status",
    ),
    (
        "importers.cmd.status.desc",
        "Dice a che punto è un'importazione preparata, anche dopo un riavvio: da applicare, applicata o da recuperare.",
        "Inspect a staged import and its commit/recovery state after restart.",
    ),
    (
        "importers.cmd.commit.title",
        "Applica l'importazione preparata",
        "Commit staged import",
    ),
    (
        "importers.cmd.commit.desc",
        "Ricontrolla l'anteprima e le note com'erano, poi scrive nel vault; ripetuto, restituisce la ricevuta della prima volta.",
        "Recheck preview and preimages, then apply; repeat returns its prior receipt.",
    ),
    (
        "importers.cmd.cancel.title",
        "Annulla l'importazione preparata",
        "Cancel staged import",
    ),
    (
        "importers.cmd.cancel.desc",
        "Toglie ciò che era stato preparato e non ancora applicato. Un'importazione che ha già cominciato a scrivere va prima riportata indietro.",
        "Remove uncommitted staged input. An active journal must be rolled back first.",
    ),
    (
        "importers.cmd.rollback.title",
        "Riporta indietro un'importazione",
        "Roll back import",
    ),
    (
        "importers.cmd.rollback.desc",
        "Rimette le note com'erano prima dell'importazione, se nessuna modifica fatta dopo lo impedisce.",
        "Restore preimages if no later user edit conflicts.",
    ),
    (
        "importers.cmd.abandon.title",
        "Lascia un'importazione interrotta",
        "Abandon interrupted import",
    ),
    (
        "importers.cmd.abandon.desc",
        "Lascia il vault com'è: scarta il registro e le copie di un'importazione interrotta senza toccare nessuna nota. Serve quando non si può dimostrare quali note siano dell'importazione; un'importazione applicata, invece, si riporta indietro.",
        "Keep the vault as it is: discard the journal and preimages of an interrupted import without touching any target. Use it when rollback cannot prove which targets are the import's. A committed import is rolled back instead.",
    ),
    (
        "importers.cmd.export.title",
        "Esporta documenti",
        "Export documents",
    ),
    (
        "importers.cmd.export.desc",
        "Esporta con uno dei formati registrati; il risultato del lavoro contiene i file da salvare. La richiesta arriva in JSON.",
        "Run a registered export target; job result contains portable artifact bytes. request_json is a serialized ExportRequest.",
    ),
    (
        "importers.cmd.normalize.title",
        "Sistema le note importate",
        "Normalize imported notes",
    ),
    (
        "importers.cmd.normalize.desc",
        "Fine riga, spazi in coda, vecchie forme di compiti ed evidenziazioni, con anteprima.",
        "Line endings, trailing space, legacy task/highlight forms, with preview.",
    ),
    (
        "importers.cmd.convert_legacy.title",
        "Converti la vecchia sintassi",
        "Convert legacy syntax",
    ),
    (
        "importers.cmd.convert_legacy.desc",
        "I resti di Bear, Craft e Roam diventano le forme del vault, con anteprima.",
        "Bear/Craft/Roam remnants to vault equivalents, with preview.",
    ),
    (
        "importers.cmd.dedupe.title",
        "Salta le importazioni ripetute",
        "Dedupe repeated imports",
    ),
    (
        "importers.cmd.dedupe.desc",
        "Prevede di saltare le note già importate con la stessa origine o lo stesso contenuto.",
        "Plan skips for notes with identical source ids/hashes.",
    ),
    (
        "importers.param.job",
        "Identificativo dell'importazione",
        "Stable import ID",
    ),
    (
        "importers.param.source",
        "Sorgente (JSON)",
        "ImportSource JSON",
    ),
    (
        "importers.param.import_request",
        "Richiesta di importazione (JSON)",
        "ImportRequest JSON",
    ),
    ("importers.param.count", "Quante note", "Sample size"),
    (
        "importers.param.export_request",
        "Richiesta di esportazione (JSON)",
        "ExportRequest JSON",
    ),
    ("importers.param.docs", "Note", "Documents"),
];

/// Il catalogo dei comandi, in italiano e in inglese.
pub fn catalog() -> Vec<StringCatalog> {
    let mut it = StringCatalog::new("it");
    let mut en = StringCatalog::new("en");
    for (key, italian, english) in STRINGS {
        it = it.with(*key, *italian);
        en = en.with(*key, *english);
    }
    vec![it, en]
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::normalize::ImportCommands;
    use fub_abi::command::CommandSpec;
    use fub_abi::locale::Locale;
    use fub_abi::text::{Strings, Text};
    use fub_abi::traits::CommandProvider;

    /// Ogni testo che un comando del bundle mostra: titolo, descrizione e
    /// campi.
    fn texts(spec: &CommandSpec) -> Vec<&Text> {
        let mut out = vec![&spec.title, &spec.description];
        out.extend(spec.params.iter().map(|param| &param.title));
        out
    }

    fn render(language: &str) -> Vec<(String, String)> {
        let catalogs = catalog();
        let locale = Locale {
            language: language.to_string(),
            ..Locale::default()
        };
        let strings = Strings::new(&catalogs, DEFAULT_LOCALE, &locale);
        ImportCommands
            .commands()
            .iter()
            .flat_map(|spec| {
                texts(spec)
                    .into_iter()
                    .map(|text| (spec.id.clone(), strings.render(text)))
                    .collect::<Vec<_>>()
            })
            .collect()
    }

    /// **Nessun comando del bundle parla inglese a chi usa Fub in italiano**:
    /// ogni testo è una chiave del catalogo, non un letterale, e si risolve in
    /// tutte e due le lingue (UX-104).
    #[test]
    fn every_command_text_is_a_key_that_both_languages_resolve() {
        let catalogs = catalog();
        for spec in ImportCommands.commands() {
            for text in texts(&spec) {
                let message = text
                    .as_message()
                    .unwrap_or_else(|| panic!("{}: «{text:?}» is a literal", spec.id));
                for catalog in &catalogs {
                    assert!(
                        catalog.entries.contains_key(&message.key),
                        "{}: {} missing in {}",
                        spec.id,
                        message.key,
                        catalog.locale
                    );
                }
            }
        }
    }

    #[test]
    fn the_shortcuts_tab_reads_italian() {
        let italian = render("it");
        let title = |id: &str| {
            italian
                .iter()
                .find(|(owner, _)| owner == id)
                .map(|(_, text)| text.as_str())
        };
        assert_eq!(
            title(crate::transfer_commands::IMPORT_CANCEL),
            Some("Annulla l'importazione preparata")
        );
        assert_eq!(
            title(crate::normalize::IMPORT_DEDUPE),
            Some("Salta le importazioni ripetute")
        );
        // L'inglese resta quello che leggeva un chiamante programmatico.
        let english = render("en");
        assert!(english.contains(&(
            crate::transfer_commands::IMPORT_CANCEL.to_string(),
            "Cancel staged import".to_string()
        )));
    }

    /// Il catalogo arriva al kernel col manifest, nella lingua di ripiego del
    /// core: una chiave che il manifest non porta scenderebbe nuda.
    #[test]
    fn the_manifest_carries_the_catalog() {
        let manifest = crate::manifest();
        assert_eq!(manifest.default_locale, DEFAULT_LOCALE);
        assert_eq!(manifest.strings, catalog());
    }
}
