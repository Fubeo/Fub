//! I comandi dell'importatore parlano la lingua di Fub, e quelli che lavorano
//! su un'importazione già preparata la fanno scegliere per nome (UX-510).

use fub_abi::command::{CommandSpec, ParamKind};
use fub_abi::locale::Locale;
use fub_abi::text::{Strings, Text};
use fub_abi::traits::{CommandProvider, DataWrite, Plugin};
use fub_abi::transfer::{ImportRequest, ImportSource};
use fub_importers::transfer_commands::job_choices;
use fub_importers::{ImportCommands, ImportPlugin, JsonImport};
use fub_sdk::testing::MemoryHost;

const BEAR: &str = include_str!("../../../tests/fixtures/imports/bear.json");
const KEEP: &str = include_str!("../../../tests/fixtures/imports/keep.json");

fn locale(language: &str) -> Locale {
    Locale {
        language: language.to_string(),
        ..Locale::default()
    }
}

/// Ogni testo di una spec: titolo, descrizione, campi e scelte.
fn texts(spec: &CommandSpec) -> Vec<&Text> {
    let mut out = vec![&spec.title, &spec.description];
    for param in &spec.params {
        out.push(&param.title);
        if let ParamKind::Choice(choices) = &param.kind {
            out.extend(choices.iter().map(|choice| &choice.title));
        }
    }
    out
}

#[test]
fn titoli_descrizioni_e_campi_si_leggono_in_italiano() {
    let manifest = ImportPlugin.manifest();
    assert_eq!(manifest.default_locale, "it");
    let it = locale("it-IT");
    let strings = Strings::new(&manifest.strings, &manifest.default_locale, &it);
    let english = locale("en");
    let in_english = Strings::new(&manifest.strings, &manifest.default_locale, &english);
    let specs = ImportCommands.commands();
    assert!(specs.iter().any(|spec| spec.id == "import.commit"));
    for spec in &specs {
        for text in texts(spec) {
            if text.is_empty() {
                continue;
            }
            let message = text
                .as_message()
                .unwrap_or_else(|| panic!("`{}` ha una frase fissa: {text:?}", spec.id));
            let italian = strings.render(text);
            assert_ne!(italian, message.key, "`{}`: chiave senza frase", spec.id);
            assert_ne!(
                italian,
                in_english.render(text),
                "`{}`: la frase italiana è quella inglese",
                spec.id
            );
        }
    }
    let commit = specs
        .iter()
        .find(|spec| spec.id == "import.commit")
        .unwrap();
    assert_eq!(
        strings.render(&commit.title),
        "Completa un'importazione in anteprima"
    );
    assert_eq!(strings.render(&commit.params[0].title), "Importazione");
}

fn stage(host: &mut MemoryHost, job: &str, name: &str, body: &str) {
    let payload = serde_json::json!({
        "op": "prepare", "job": job,
        "source": ImportSource::text_source(name, body),
        "request": ImportRequest::apply(),
    });
    ImportPlugin
        .run_job("import.transfer", payload, host)
        .unwrap();
}

/// Le scelte di un comando, coi nomi resi in italiano.
fn offered(command: &str, host: &MemoryHost) -> Vec<(String, String)> {
    let manifest = ImportPlugin.manifest();
    let it = locale("it");
    let strings = Strings::new(&manifest.strings, &manifest.default_locale, &it);
    job_choices(command, host)
        .unwrap()
        .unwrap_or_else(|| panic!("`{command}` non sceglie un'importazione"))
        .into_iter()
        .map(|choice| (choice.value, strings.render(&choice.title)))
        .collect()
}

#[test]
fn l_importazione_si_sceglie_per_nome_e_ogni_comando_vede_le_sue() {
    let mut host = MemoryHost::new().with_import_provider(Box::new(JsonImport));
    // 2023-11-14 22:13 UTC, l'orologio di MemoryHost.
    stage(&mut host, "shell-1111", "bear.json", BEAR);
    host.advance(60_000);
    stage(&mut host, "shell-2222", "keep.json", KEEP);
    ImportPlugin
        .run_job(
            "import.transfer",
            serde_json::json!({"op":"commit", "job":"shell-1111"}),
            &mut host,
        )
        .unwrap();
    // Un file estraneo nello spazio dati non diventa una scelta.
    host.data_write("imports/staging/non un id.json", b"{}")
        .unwrap();

    let staged = (
        "shell-2222".to_string(),
        "keep.json — in anteprima, 2023-11-14 22:14".to_string(),
    );
    let committed = (
        "shell-1111".to_string(),
        "bear.json — importata, 2023-11-14 22:13".to_string(),
    );
    assert_eq!(offered("import.commit", &host), vec![staged.clone()]);
    assert_eq!(offered("import.cancel", &host), vec![staged.clone()]);
    assert_eq!(offered("import.rollback", &host), vec![committed.clone()]);
    // Le più recenti per prime.
    assert_eq!(
        offered("import.status", &host),
        vec![staged.clone(), committed.clone()]
    );
    assert_eq!(offered("import.sample", &host), vec![staged, committed]);
    assert!(offered("import.abandon", &host).is_empty());
    // Chi non lavora su un'importazione che c'è già non ha elenco.
    assert!(job_choices("import.prepare", &host).unwrap().is_none());
    assert!(job_choices("export.run", &host).unwrap().is_none());
    assert!(job_choices("import.normalize", &host).unwrap().is_none());
}
