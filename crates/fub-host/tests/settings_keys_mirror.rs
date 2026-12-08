//! **Lo specchio delle chiavi delle impostazioni** (`piano/cornice-impostazioni`, T1).
//!
//! Raccoglie le chiavi di tutte le impostazioni dichiarate dal core e dalle
//! feature ufficiali di serie (escluse quelle dei plugin `:` e delle scorciatoie
//! `keys.*`) e genera `apps/client/src/panels/settings-keys.generated.ts`, così
//! la guardia della mappa nel client (`settings-layout.test.ts`) può controllare
//! che nessuna voce sparisca o cambi tipo in silenzio.
//!
//! Rigenera con: `UPDATE_MIRROR=1 cargo test -p fub-host --test settings_keys_mirror`
//!
//! Lo specchio è quello della build di serie: gira solo con le feature del
//! `default` che dichiarano impostazioni (`draw`, `engine-drawing`,
//! `drawing-complete`, `craft`, `xlsx`). In una variante ridotta (il job
//! «varianti di feature» della CI) quelle chiavi mancano per costruzione, e il
//! confronto con il file di serie fallirebbe senza che nulla sia rotto.
#![cfg(all(
    feature = "draw",
    feature = "engine-drawing",
    feature = "drawing-complete",
    feature = "craft",
    feature = "xlsx"
))]

use std::collections::BTreeMap;
use std::path::PathBuf;

use camino::Utf8PathBuf;
use fub_abi::settings::{command_of_keybinding_key, SettingKind, SettingScope};
use fub_abi::traits::{IndexQuery, IndexResult};
use fub_host::Host;

const HEADER: &str = "\
// FILE GENERATO — non modificare a mano. Rigenera con: UPDATE_MIRROR=1 cargo test -p fub-host --test settings_keys_mirror
";

fn path() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../apps/client/src/panels/settings-keys.generated.ts")
}

fn kind_name(kind: &SettingKind) -> &'static str {
    match kind {
        SettingKind::Toggle { .. } => "toggle",
        SettingKind::Number { .. } => "number",
        SettingKind::Text { .. } => "text",
        SettingKind::Choice { .. } => "choice",
        SettingKind::List { .. } => "list",
    }
}

fn scope_name(scope: SettingScope) -> &'static str {
    match scope {
        SettingScope::Vault => "vault",
        SettingScope::Machine => "machine",
    }
}

fn render() -> String {
    let config_dir = tempfile::tempdir().expect("tempdir config");
    let config = Utf8PathBuf::from_path_buf(config_dir.path().to_path_buf()).expect("utf8");
    let vault_dir = tempfile::tempdir().expect("tempdir vault");
    let root = Utf8PathBuf::from_path_buf(vault_dir.path().to_path_buf()).expect("utf8");
    std::fs::write(root.join("Nota.md"), "# Nota\n").expect("nota");

    let host = Host::without_watcher().with_config_dir(&config);
    host.open(&root).expect("il vault si apre");

    let mut collected: BTreeMap<String, (&'static str, &'static str, String)> = BTreeMap::new();

    let Ok(IndexResult::Settings(vault_entries)) =
        host.query_index(Some(root.as_str()), IndexQuery::Settings { plugin: None })
    else {
        panic!("le impostazioni del vault rispondono");
    };

    for entry in vault_entries.into_iter().chain(host.machine_settings()) {
        let key = &entry.spec.key;
        if key.contains(':') || command_of_keybinding_key(key).is_some() {
            continue;
        }
        let group = entry
            .spec
            .group
            .as_message()
            .map(|m| m.key.as_str())
            .unwrap_or("")
            .to_owned();
        collected.insert(
            key.clone(),
            (
                kind_name(&entry.spec.kind),
                scope_name(entry.spec.scope),
                group,
            ),
        );
    }

    // Lo specchio è uno per tutte le piattaforme, quello di Linux: la resa
    // della webview (`specs.rs`) si dichiara solo dove c'è WebKitGTK. Altrove
    // la riga si aggiunge qui, uguale a come la dichiara Linux, così il test
    // dice la stessa cosa su Windows e non solo sulla macchina di chi rigenera.
    if !cfg!(target_os = "linux") {
        collected
            .entry(fub_host::settings::APPEARANCE_RENDERING.to_owned())
            .or_insert(("choice", "machine", String::new()));
    }

    let mut out = String::from(HEADER);
    out.push_str("\nexport const SETTINGS_KEYS = {\n");
    for (key, (kind, scope, group)) in collected {
        out.push_str(&format!(
            "  {key:?}: {{ kind: {kind:?}, scope: {scope:?}, group: {group:?} }},\n"
        ));
    }
    out.push_str("} as const;\n");
    out
}

#[test]
fn emitted_settings_keys_match() {
    let emitted = render();
    let target = path();
    if std::env::var_os("UPDATE_MIRROR").is_some() {
        std::fs::write(&target, &emitted).expect("scrive settings-keys.generated.ts");
        return;
    }
    let committed = std::fs::read_to_string(&target).unwrap_or_else(|e| {
        panic!(
            "manca {}: {e}\nRigenera con: UPDATE_MIRROR=1 cargo test -p fub-host --test settings_keys_mirror",
            target.display()
        )
    });
    assert_eq!(
        committed, emitted,
        "settings-keys.generated.ts non è allineato con l'host.\n\
         Rigenera con: UPDATE_MIRROR=1 cargo test -p fub-host --test settings_keys_mirror"
    );
}
