// Il banco vive con le sue feature: senza `properties` e `commands` i comandi
// che prova non sono compilati.
#![cfg(all(feature = "properties", feature = "commands"))]
//! **Il tipo Persone** attraverso il kernel vero: si dichiara dal menu Tipo
//! (`property.type.set`), il valore è una lista di link alle note delle
//! persone, il bersaglio non si scrive nel registro (lo dà la cartella delle
//! persone), e rinominare una persona riscrive i link della proprietà come
//! per una Relazione.

use camino::Utf8PathBuf;
use fub_abi::command::InvokeMode;
use fub_abi::error::PluginError;
use fub_abi::event::Actor;
use fub_abi::model::{PropertyType, PropertyTypes};
use fub_abi::settings::SettingValue;
use fub_abi::traits::PluginManifest;
use fub_features::{
    CoreCommands, PropertiesCommands, COMMANDS_ID, NOTES_PROPERTY_SET, NOTES_RENAME, PROPERTIES_ID,
    PROPERTY_TARGET_SET, PROPERTY_TYPE_SET,
};
use fub_format_markdown::MarkdownProvider;
use fub_kernel::{FormatRegistry, Workspace};

struct Vault {
    _dir: tempfile::TempDir,
    root: Utf8PathBuf,
}

impl Vault {
    fn with(files: &[(&str, &str)]) -> Self {
        let dir = tempfile::tempdir().expect("tempdir");
        let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("utf8");
        for (rel, body) in files {
            let path = root.join(rel);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, body).unwrap();
        }
        Vault { _dir: dir, root }
    }

    fn open(&self) -> Workspace {
        let mut registry = FormatRegistry::new();
        registry
            .register(MarkdownProvider::boxed())
            .expect("nessun conflitto di estensioni");
        let mut ws = Workspace::new(&self.root, registry).expect("l'apertura del vault riesce");
        ws.register_plugin(
            PluginManifest::core("fub.core-test", "Core test")
                .configuring(fub_kernel::properties::properties_settings())
                .speaking("it", fub_kernel::properties::catalog()),
            fub_kernel::Trust::Core,
        )
        .expect("impostazioni core dichiarate");
        ws.register_plugin(
            PluginManifest::core(PROPERTIES_ID, PROPERTIES_ID)
                .speaking("it", fub_features::properties::catalog()),
            fub_kernel::Trust::Core,
        )
        .expect("proprietà dichiarate");
        ws.register_command_provider(PROPERTIES_ID, Box::new(PropertiesCommands))
            .expect("comandi delle proprietà");
        ws.register_plugin(
            PluginManifest::core(COMMANDS_ID, COMMANDS_ID)
                .speaking("it", fub_features::commands::catalog()),
            fub_kernel::Trust::Core,
        )
        .expect("comandi dichiarati");
        ws.register_command_provider(COMMANDS_ID, Box::new(CoreCommands))
            .expect("comandi del vault");
        ws.reindex().expect("reindex");
        ws
    }

    fn read(&self, rel: &str) -> String {
        std::fs::read_to_string(self.root.join(rel)).unwrap()
    }
}

fn run(
    ws: &mut Workspace,
    command: &str,
    args: serde_json::Value,
) -> Result<fub_abi::command::CommandOutcome, PluginError> {
    ws.invoke_command(command, args, InvokeMode::Apply, Actor::User)
}

fn registry(ws: &Workspace) -> String {
    let SettingValue::Text(raw) = ws.setting("properties.types").unwrap() else {
        panic!("un'impostazione di testo")
    };
    raw
}

const MOSTRA: &str =
    "---\npersone:\n  - \"[[Persone/Anna Bianchi]]\"\n  - \"[[Luca Ferri]]\"\n---\n\nLa mostra.\n";

fn vault() -> Vault {
    Vault::with(&[
        ("Persone/Anna Bianchi.md", "Testi e didascalie.\n"),
        ("Persone/Luca Ferri.md", "Prestiti.\n"),
        ("Progetti/Mostra.md", MOSTRA),
        ("Riunione.md", "# Riunione\n"),
    ])
}

/// Il tipo si dichiara con la sua parola, il registro lo scrive e lo rilegge;
/// il bersaglio di una Relazione non vale per Persone e non si scrive.
#[test]
fn people_is_declared_and_its_target_is_not_in_the_registry() {
    let vault = vault();
    let mut ws = vault.open();
    run(
        &mut ws,
        PROPERTY_TYPE_SET,
        serde_json::json!({"key": "persone", "type": "people"}),
    )
    .expect("dichiarata");
    let written = registry(&ws);
    assert_eq!(written, r#"{"version":1,"types":{"persone":"people"}}"#);
    let types: PropertyTypes = serde_json::from_str(&written).unwrap();
    assert_eq!(types.resolve("persone"), Some(PropertyType::People));

    let refused = run(
        &mut ws,
        PROPERTY_TARGET_SET,
        serde_json::json!({"key": "persone", "target": "Persone"}),
    );
    assert!(
        matches!(refused, Err(PluginError::BadArgs(_))),
        "{refused:?}"
    );
    assert_eq!(registry(&ws), written);
    // Le note non cambiano: il tipo dice come leggere il valore.
    assert_eq!(vault.read("Progetti/Mostra.md"), MOSTRA);
}

/// Dal pannello si scrive una lista di link; un valore che non è un link né
/// una lista (un numero) non torna col tipo e non si scrive.
#[test]
fn a_people_value_is_a_list_of_links() {
    let vault = vault();
    let mut ws = vault.open();
    run(
        &mut ws,
        PROPERTY_TYPE_SET,
        serde_json::json!({"key": "persone", "type": "people"}),
    )
    .unwrap();
    run(
        &mut ws,
        NOTES_PROPERTY_SET,
        serde_json::json!({
            "doc": "Riunione.md",
            "key": "persone",
            "value": "[\"[[Persone/Anna Bianchi]]\", \"[[Persone/Luca Ferri]]\"]",
        }),
    )
    .expect("una lista di link si scrive");
    let note = vault.read("Riunione.md");
    assert!(note.contains("[[Persone/Anna Bianchi]]"), "{note}");
    assert!(note.contains("[[Persone/Luca Ferri]]"), "{note}");

    let refused = run(
        &mut ws,
        NOTES_PROPERTY_SET,
        serde_json::json!({"doc": "Riunione.md", "key": "persone", "value": "3"}),
    );
    assert!(
        matches!(refused, Err(PluginError::BadArgs(_))),
        "{refused:?}"
    );
    assert_eq!(vault.read("Riunione.md"), note);
}

/// Rinominare una persona riscrive i suoi link nella proprietà Persone: per
/// percorso resta un percorso, per nome resta un nome, l'altra persona no.
#[test]
fn renaming_a_person_rewrites_the_people_property() {
    let vault = vault();
    let mut ws = vault.open();
    run(
        &mut ws,
        PROPERTY_TYPE_SET,
        serde_json::json!({"key": "persone", "type": "people"}),
    )
    .unwrap();
    let done = run(
        &mut ws,
        NOTES_RENAME,
        serde_json::json!({"doc": "Persone/Anna Bianchi.md", "to": "Persone/Anna Rossi.md"}),
    )
    .unwrap();
    assert!(done.partial.is_none(), "{:?}", done.partial);
    let done = run(
        &mut ws,
        NOTES_RENAME,
        serde_json::json!({"doc": "Persone/Luca Ferri.md", "to": "Persone/Luca Neri.md"}),
    )
    .unwrap();
    assert!(done.partial.is_none(), "{:?}", done.partial);
    assert_eq!(
        vault.read("Progetti/Mostra.md"),
        "---\npersone:\n  - \"[[Persone/Anna Rossi]]\"\n  - \"[[Luca Neri]]\"\n---\n\nLa mostra.\n"
    );
}
