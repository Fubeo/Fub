//! `settings.import_obsidian`: le scelte di `.obsidian/` diventano impostazioni
//! di Fub sull'host vero, e ciò che non si importa torna per nome.

use camino::Utf8PathBuf;
use fub_abi::command::{CommandEffect, CommandOutcome, InvokeMode};
use fub_abi::settings::SettingValue;
use fub_abi::traits::{IndexQuery, IndexResult};
use fub_abi::PluginError;
use fub_host::obsidian_import::OBSIDIAN_IMPORT;
use fub_host::Host;
use serde_json::json;

fn vault(files: &[(&str, &str)]) -> (tempfile::TempDir, Utf8PathBuf, Host) {
    let dir = tempfile::tempdir().unwrap();
    let root = Utf8PathBuf::from_path_buf(dir.path().join("vault")).unwrap();
    std::fs::create_dir(&root).unwrap();
    for (name, text) in files {
        let path = root.join(name);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }
    let host = Host::without_watcher();
    host.open(&root).expect("il vault si apre");
    host.wait_indexed(None).expect("indicizzato");
    (dir, root, host)
}

fn import(host: &Host, mode: InvokeMode) -> Result<CommandOutcome, PluginError> {
    host.invoke_user_command(None, OBSIDIAN_IMPORT, json!({}), mode)
}

fn value(host: &Host, key: &str) -> SettingValue {
    match host
        .query_index(None, IndexQuery::Settings { plugin: None })
        .unwrap()
    {
        IndexResult::Settings(entries) => {
            entries
                .into_iter()
                .find(|entry| entry.spec.key == key)
                .unwrap_or_else(|| panic!("{key} è dichiarata"))
                .value
        }
        other => panic!("{other:?}"),
    }
}

fn payload(outcome: &CommandOutcome) -> serde_json::Value {
    match &outcome.effect {
        CommandEffect::Custom { ns, payload } if ns == "fub.settings.imported" => payload.clone(),
        other => panic!("l'esito dice cosa è stato importato: {other:?}"),
    }
}

const APP: &str = r#"{
  "attachmentFolderPath": "./allegati",
  "newFileLocation": "current",
  "useMarkdownLinks": true,
  "newLinkFormat": "relative",
  "promptDelete": false,
  "readableLineLength": false
}"#;

#[test]
fn the_choices_of_obsidian_become_settings_and_its_files_stay() {
    let (_dir, root, host) = vault(&[("Nota.md", "# Nota\n"), (".obsidian/app.json", APP)]);
    let outcome = import(&host, InvokeMode::Apply).expect("importa");
    assert_eq!(
        value(&host, "files.attachment-folder"),
        SettingValue::Text("./allegati".into())
    );
    assert_eq!(
        value(&host, "files.new-note-folder"),
        SettingValue::Text("./".into())
    );
    assert_eq!(
        value(&host, "files.link-style"),
        SettingValue::Text("markdown".into())
    );
    assert_eq!(
        value(&host, "files.link-format"),
        SettingValue::Text("relative".into())
    );
    assert_eq!(
        value(&host, "files.confirm-trash"),
        SettingValue::Toggle(false)
    );
    let report = payload(&outcome);
    // `newFileLocation: current` è già il `./` di serie (UX-1803): nessuna
    // scrittura, e il valore resta quello giusto.
    assert_eq!(report["written"].as_array().unwrap().len(), 4);
    assert_eq!(
        report["lost"],
        json!([{ "from": "app.json:readableLineLength", "why": "no_equivalent" }])
    );
    // I file di Obsidian si leggono soltanto.
    assert_eq!(
        std::fs::read_to_string(root.join(".obsidian/app.json")).unwrap(),
        APP
    );

    // Una seconda volta non c'è niente da cambiare.
    let again = payload(&import(&host, InvokeMode::Apply).unwrap());
    assert_eq!(again["written"], json!([]));
    assert_eq!(again["same"].as_array().unwrap().len(), 5);
}

#[test]
fn the_dry_run_names_the_changes_and_writes_nothing() {
    let (_dir, _root, host) = vault(&[("Nota.md", "# Nota\n"), (".obsidian/app.json", APP)]);
    let before = value(&host, "files.link-style");
    let outcome = import(&host, InvokeMode::DryRun).expect("prova");
    assert!(
        matches!(outcome.effect, CommandEffect::Plan(_)),
        "{:?}",
        outcome.effect
    );
    assert_eq!(value(&host, "files.link-style"), before);
}

#[test]
fn the_templates_folder_of_obsidian_becomes_the_templates_folder() {
    const TEMPLATES: &str = r#"{ "folder": "Modelli", "dateFormat": "DD/MM/YYYY" }"#;
    let (_dir, root, host) = vault(&[
        ("Modelli/Scheda.md", "# {{title}}\n"),
        (".obsidian/templates.json", TEMPLATES),
    ]);
    assert_eq!(
        value(&host, "template.folder"),
        SettingValue::Text("Templates".into()),
        "di serie"
    );
    let report = payload(&import(&host, InvokeMode::Apply).expect("importa"));
    assert_eq!(
        value(&host, "template.folder"),
        SettingValue::Text("Modelli".into())
    );
    assert_eq!(report["written"].as_array().unwrap().len(), 1);
    assert_eq!(
        report["lost"],
        json!([{ "from": "templates.json:dateFormat", "why": "no_equivalent" }])
    );
    assert_eq!(
        std::fs::read_to_string(root.join(".obsidian/templates.json")).unwrap(),
        TEMPLATES
    );
}

#[test]
fn the_bookmarks_come_back_as_obsidian_wrote_them() {
    let items = json!([
        { "type": "file", "path": "Nota.md", "subpath": "#Titolo", "title": "Qui" },
        { "type": "group", "title": "Lavoro", "items": [{ "type": "folder", "path": "Diario" }] },
    ]);
    let file = json!({ "items": items }).to_string();
    let (_dir, _root, host) =
        vault(&[("Nota.md", "# Nota\n"), (".obsidian/bookmarks.json", &file)]);
    // Bastano i segnalibri perché ci sia qualcosa da importare.
    let report = payload(&import(&host, InvokeMode::Apply).expect("importa"));
    assert_eq!(report["bookmarks"], items);
    assert_eq!(report["written"], json!([]));
}

#[test]
fn the_workspaces_come_back_by_name() {
    let named = json!({ "Scrivere": { "main": { "type": "split", "children": [] } } });
    let file = json!({ "workspaces": named, "active": "Scrivere" }).to_string();
    let (_dir, _root, host) = vault(&[
        ("Nota.md", "# Nota\n"),
        (".obsidian/workspaces.json", &file),
    ]);
    let report = payload(&import(&host, InvokeMode::Apply).expect("importa"));
    assert_eq!(report["workspaces"], named);
}

#[test]
fn the_hotkeys_become_the_keys_of_the_twin_commands() {
    let file = json!({
        "command-palette:open": [{ "modifiers": ["Mod", "Shift"], "key": "K" }],
        "editor:toggle-bold": [{ "modifiers": ["Mod", "Alt"], "key": "B" }],
    })
    .to_string();
    let (_dir, _root, host) = vault(&[("Nota.md", "# Nota\n"), (".obsidian/hotkeys.json", &file)]);
    let report = payload(&import(&host, InvokeMode::Apply).expect("importa"));
    assert_eq!(
        value(&host, "keys.shell.palette"),
        SettingValue::Text("Mod-Shift-k".into())
    );
    assert_eq!(
        value(&host, "keys.markdown.bold"),
        SettingValue::Text("Mod-Alt-b".into())
    );
    assert_eq!(report["lost"], json!([]));
}

#[cfg(unix)]
#[test]
fn the_css_snippets_come_back_with_which_are_on() {
    let (dir, root, host) = vault(&[
        ("Nota.md", "# Nota\n"),
        (
            ".obsidian/appearance.json",
            r#"{ "enabledCssSnippets": ["uno"] }"#,
        ),
        (".obsidian/snippets/uno.css", ".fub-a { color: red; }"),
        (".obsidian/snippets/due.css", ".fub-b { color: blue; }"),
        (".obsidian/snippets/note.txt", "non è un frammento"),
    ]);
    // Un collegamento fra i frammenti non si segue, e si nomina.
    let outside = dir.path().join("fuori.css");
    std::fs::write(&outside, "body { color: red; }").unwrap();
    std::os::unix::fs::symlink(&outside, root.join(".obsidian/snippets/fuori.css")).unwrap();
    let report = payload(&import(&host, InvokeMode::Apply).expect("importa"));
    assert_eq!(
        report["snippets"],
        json!({
            "files": [
                { "name": "due", "css": ".fub-b { color: blue; }" },
                { "name": "uno", "css": ".fub-a { color: red; }" },
            ],
            "enabled": ["uno"],
        })
    );
    assert_eq!(
        report["lost"],
        json!([{ "from": ".obsidian/snippets/fuori.css", "why": "value" }])
    );
}

#[test]
fn a_vault_without_obsidian_says_so() {
    let (_dir, _root, host) = vault(&[("Nota.md", "# Nota\n")]);
    assert!(matches!(
        import(&host, InvokeMode::Apply),
        Err(PluginError::NotFound(_))
    ));
}

/// Un file guasto non ferma gli altri: le loro scelte entrano, e lui torna per
/// nome.
#[test]
fn a_broken_file_is_named_and_the_others_are_imported() {
    let (_dir, _root, host) = vault(&[
        ("Nota.md", "# Nota\n"),
        (".obsidian/app.json", APP),
        (".obsidian/appearance.json", "{ non è json"),
        (".obsidian/bookmarks.json", r#"{"items": "nessuno"}"#),
    ]);
    let outcome = import(&host, InvokeMode::Apply).expect("si importa il resto");
    assert_eq!(
        value(&host, "files.link-style"),
        SettingValue::Text("markdown".into())
    );
    let lost = payload(&outcome)["lost"].clone();
    for named in [
        json!({ "from": ".obsidian/appearance.json", "why": "unreadable" }),
        json!({ "from": "bookmarks.json:items", "why": "value" }),
    ] {
        assert!(lost.as_array().unwrap().contains(&named), "{lost}");
    }
}

/// Quando non si legge nient'altro, la ragione è quel file.
#[test]
fn only_a_broken_file_is_an_error() {
    let (_dir, _root, host) = vault(&[
        ("Nota.md", "# Nota\n"),
        (".obsidian/appearance.json", "{ non è json"),
    ]);
    assert!(matches!(
        import(&host, InvokeMode::Apply),
        Err(PluginError::BadArgs(_))
    ));
}

/// I «File esclusi» di Obsidian non fanno uscire nessuna nota dal vault, e le
/// cartelle escluse di Fub restano quelle.
#[test]
fn the_excluded_files_of_obsidian_hide_no_note() {
    let (_dir, _root, host) = vault(&[
        ("Archivio/Nota.md", "# Nota\n"),
        (
            ".obsidian/app.json",
            r#"{"userIgnoreFilters": ["Archivio/"]}"#,
        ),
    ]);
    let before = value(&host, "files.excluded-folders");
    let outcome = import(&host, InvokeMode::Apply).expect("si importa");
    assert_eq!(value(&host, "files.excluded-folders"), before);
    assert_eq!(
        payload(&outcome)["lost"],
        json!([{ "from": "app.json:userIgnoreFilters", "why": "no_equivalent" }])
    );
}

#[cfg(unix)]
#[test]
fn a_link_that_leaves_the_vault_is_not_followed() {
    let (dir, root, host) = vault(&[("Nota.md", "# Nota\n")]);
    let outside = dir.path().join("fuori");
    std::fs::create_dir(&outside).unwrap();
    std::fs::write(outside.join("app.json"), APP).unwrap();
    std::os::unix::fs::symlink(&outside, root.join(".obsidian")).unwrap();
    let before = value(&host, "files.link-style");
    assert!(import(&host, InvokeMode::Apply).is_err());
    assert_eq!(value(&host, "files.link-style"), before);
}
