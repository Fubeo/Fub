//! I rifiuti dei comandi, com'è la frase che la persona legge: mai la forma
//! tecnica dell'errore («already exists: …»), mai una chiave di catalogo, e
//! nella lingua di chi usa Fub.

use super::*;

use fub_abi::settings::SettingSpec;
use fub_sdk::testing::MemoryHost;
use serde_json::json;

use crate::refusal::tests::{plain, speaking};

/// La frase com'è a schermo, col presidio comune: nessun pezzo tecnico.
fn said(host: &MemoryHost, text: &Text) -> String {
    plain(host, &catalog(), text)
}

fn run(host: &mut MemoryHost, command: &str, args: serde_json::Value, dry: bool) -> CommandOutcome {
    let mode = if dry {
        InvokeMode::DryRun
    } else {
        InvokeMode::Apply
    };
    CoreCommands
        .invoke(command, args, mode, host)
        .expect("l'esito è parziale, non un rifiuto")
}

/// Un lotto col solo `a.md`, lasciato da una richiesta di prima.
fn earlier(host: &mut MemoryHost, status: ArchiveStatus) {
    let batch = ArchiveBatch {
        schema_version: ARCHIVE_SCHEMA,
        items: vec![ArchiveItem {
            from: DocId::new("a.md"),
            to: DocId::new("Archivio/a.md"),
            preimage: Revision::of("com'era"),
            status,
            unproved: false,
        }],
    };
    archive_store(host, &batch).unwrap();
}

#[test]
fn an_archive_over_an_existing_note_says_it_in_words() {
    for (language, expected) in [
        ("it", "«a.md» (c'è già un elemento con quel nome"),
        ("en", "«a.md» (there is already an item with that name"),
    ] {
        let mut host = speaking(language)
            .with_document("a.md", "uno")
            .with_document("Archivio/a.md", "due");
        let args = json!({ "docs": ["a.md"] });
        let outcome = run(&mut host, VAULT_ARCHIVE, args, false);
        let text = said(&host, &outcome.notify.expect("lo dice"));
        assert!(text.contains(expected), "{text}");
    }
}

/// I due rifiuti dell'archiviazione erano italiano scritto nel codice.
#[test]
fn two_notes_with_one_name_are_refused_in_the_language_of_the_person() {
    for (language, expected) in [
        ("it", "più note finirebbero in «Archivio/a.md»"),
        ("en", "more than one note would end up in “Archivio/a.md”"),
    ] {
        let mut host = speaking(language)
            .with_document("x/a.md", "uno")
            .with_document("y/a.md", "due");
        let args = json!({ "docs": ["x/a.md", "y/a.md"] });
        let outcome = run(&mut host, VAULT_ARCHIVE, args, false);
        let text = said(&host, &outcome.notify.expect("lo dice"));
        assert!(text.contains(expected), "{text}");
    }
}

#[test]
fn a_note_changed_before_its_archive_is_told_in_the_language_of_the_person() {
    for (language, expected) in [
        ("it", "è cambiata dopo la richiesta"),
        ("en", "changed after the request"),
    ] {
        let mut host = speaking(language)
            .with_document("a.md", "scritta da altri")
            .with_document("c.md", "nuova");
        earlier(&mut host, ArchiveStatus::Pending);
        let args = json!({ "docs": ["c.md"] });
        let outcome = run(&mut host, VAULT_ARCHIVE, args, false);
        let failure = &outcome.partial.as_ref().expect("parziale").failures[0];
        assert!(matches!(failure.error, PluginError::Conflict(_)));
        let text = said(&host, failure.error.message());
        assert!(text.contains(expected), "{text}");
        let text = said(&host, &outcome.notify.expect("lo dice"));
        assert!(text.contains(expected), "{text}");
    }
}

/// Un conflitto scritto nel registro da una versione di prima, com'era: si
/// legge ancora, e non mostra né la forma tecnica né l'italiano di allora.
#[test]
fn an_archive_conflict_recorded_before_still_reads() {
    let mut host = speaking("en").with_document("c.md", "nuova");
    let old = "archiviazione di a.md in Archivio/a.md: origine o destinazione cambiata";
    earlier(
        &mut host,
        ArchiveStatus::Failed(PluginError::Conflict(old.into())),
    );
    let args = json!({ "docs": ["c.md"] });
    let outcome = run(&mut host, VAULT_ARCHIVE, args, false);
    let text = said(&host, &outcome.notify.expect("lo dice"));
    assert!(!text.contains("archiviazione"), "{text}");
    assert!(text.contains("it changed in the meantime"), "{text}");
}

/// Le chiavi saltate di un file di impostazioni: ognuna col suo motivo, nella
/// lingua della persona.
#[test]
fn skipped_settings_say_why_in_words() {
    let number = SettingSpec::new(
        "editor.size",
        "Misura",
        SettingKind::Number {
            default: 12.0,
            min: Some(8.0),
            max: Some(40.0),
        },
    );
    for (language, expected) in [
        (
            "it",
            [
                "`editor.size` (il valore deve stare fra 8 e 40)",
                "`chi.sa` (qui questa impostazione non c'è",
            ],
        ),
        (
            "en",
            [
                "`editor.size` (the value must be between 8 and 40)",
                "`chi.sa` (this setting does not exist here",
            ],
        ),
    ] {
        let mut host = speaking(language).with_setting(number.clone());
        let file = json!({
            "editor.size": 100.0,
            "chi.sa": true,
        });
        let args = json!({ "json": file.to_string() });
        let outcome = run(&mut host, SETTINGS_IMPORT, args, true);
        let text = said(&host, &outcome.notify.expect("lo dice"));
        for reason in expected {
            assert!(text.contains(reason), "manca «{reason}» in «{text}»");
        }
    }
}

/// Lo stesso rifiuto, dal comando che imposta una chiave sola.
#[test]
fn a_refused_setting_value_says_why_in_words() {
    let choice = SettingSpec::new(
        "editor.look",
        "Aspetto",
        SettingKind::Choice {
            default: "chiaro".into(),
            options: ["chiaro", "scuro"]
                .map(|value| fub_abi::ui::UiOption::new(value, value))
                .into(),
        },
    )
    .program_writable();
    for (language, expected) in [
        ("it", "il valore deve essere uno fra: chiaro, scuro"),
        ("en", "the value must be one of: chiaro, scuro"),
    ] {
        let mut host = speaking(language).with_setting(choice.clone());
        let args = json!({ "key": "editor.look", "value": "blu" });
        let error = CoreCommands
            .invoke(SETTINGS_SET, args, InvokeMode::Apply, &mut host)
            .expect_err("non è fra le scelte");
        let text = said(&host, error.message());
        assert!(text.contains(expected), "{text}");
    }
}

/// Un file che non è JSON dice dove guardare, e non la prosa del parser.
#[test]
fn a_settings_file_that_is_not_json_says_where() {
    for (language, expected) in [("it", "riga 2, colonna 3"), ("en", "line 2, column 3")] {
        let mut host = speaking(language);
        let args = json!({ "json": "{\n  x\n}" });
        let error = CoreCommands
            .invoke(SETTINGS_IMPORT, args, InvokeMode::DryRun, &mut host)
            .expect_err("non è JSON");
        let text = said(&host, error.message());
        assert!(text.contains(expected), "{text}");
        assert!(!text.contains("key must be"), "{text}");
    }
}
