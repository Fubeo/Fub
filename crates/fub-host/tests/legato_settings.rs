//! Le preferenze di «Riquadri e lettura» (`piano/cornice-margine`, T9):
//! `files.resume` (`spot` | `top`, predefinito `spot`) e `files.resume-note`
//! (predefinito `true`). Sono della macchina: si scrivono nel file della
//! macchina e sopravvivono al riavvio.

use std::sync::Arc;

use camino::{Utf8Path, Utf8PathBuf};
use fub_abi::settings::SettingValue;
use fub_kernel::{MachineSettings, SystemLocale, ViewStates};

const RESUME: &str = "files.resume";
const RESUME_NOTE: &str = "files.resume-note";
const PANES_LINK: &str = "panes.link";
const READ_PROGRESS: &str = "files.read-progress";

fn mounted(root: &Utf8Path, machine: &Utf8Path) -> fub_host::mount::Mounted {
    let (machine, _warning) = MachineSettings::open(machine);
    fub_host::mount::mount(
        root,
        machine,
        ViewStates::in_memory(),
        Arc::new(SystemLocale::default()),
        &fub_kernel::log::Levels::default(),
    )
    .expect("il vault si monta")
}

fn places(dir: &tempfile::TempDir) -> (Utf8PathBuf, Utf8PathBuf) {
    let base = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).unwrap();
    let root = base.join("vault");
    std::fs::create_dir_all(&root).unwrap();
    std::fs::write(root.join("nota.md"), "# Nota\n\nTesto.\n").unwrap();
    (root, base.join("machine.json"))
}

#[test]
fn resume_settings_defaults_machine_persistence_and_validation() {
    let dir = tempfile::tempdir().unwrap();
    let (root, machine) = places(&dir);
    {
        let mut m = mounted(&root, &machine);
        let ws = &mut m.workspace;
        assert_eq!(
            ws.setting(RESUME).unwrap(),
            SettingValue::Text("spot".into())
        );
        assert_eq!(ws.setting(RESUME_NOTE).unwrap(), SettingValue::Toggle(true));

        ws.set_setting(RESUME, SettingValue::Text("top".into()))
            .unwrap();
        ws.set_setting(RESUME_NOTE, SettingValue::Toggle(false))
            .unwrap();

        // Valori invalidi rifiutati senza cambiare lo stato.
        assert!(ws
            .set_setting(RESUME, SettingValue::Text("middle".into()))
            .is_err());
        assert!(ws.set_setting(RESUME, SettingValue::Toggle(true)).is_err());
        assert_eq!(
            ws.setting(RESUME).unwrap(),
            SettingValue::Text("top".into())
        );
    }

    // Scritte nel file della macchina, non in quello del vault.
    let machine_text = std::fs::read_to_string(&machine).expect("file macchina");
    assert!(
        machine_text.contains(&format!("\"{RESUME}\"")),
        "{machine_text}"
    );
    assert!(
        machine_text.contains(&format!("\"{RESUME_NOTE}\"")),
        "{machine_text}"
    );
    let vault_file = root.join(".fub").join("settings.json");
    if let Ok(vault_text) = std::fs::read_to_string(&vault_file) {
        assert!(!vault_text.contains(RESUME), "{vault_text}");
    }

    // Sopravvivono al riavvio.
    let reopened = mounted(&root, &machine);
    assert_eq!(
        reopened.workspace.setting(RESUME).unwrap(),
        SettingValue::Text("top".into())
    );
    assert_eq!(
        reopened.workspace.setting(RESUME_NOTE).unwrap(),
        SettingValue::Toggle(false)
    );
}

#[test]
fn invalid_hand_edited_resume_value_falls_back_to_spot() {
    let dir = tempfile::tempdir().unwrap();
    let (root, machine) = places(&dir);
    std::fs::write(&machine, r#"{"files.resume": "ovunque"}"#).unwrap();
    let m = mounted(&root, &machine);
    assert_eq!(
        m.workspace.setting(RESUME).unwrap(),
        SettingValue::Text("spot".into())
    );
}

#[test]
fn panes_link_defaults_machine_persistence_and_validation() {
    let dir = tempfile::tempdir().unwrap();
    let (root, machine) = places(&dir);
    {
        let mut m = mounted(&root, &machine);
        let ws = &mut m.workspace;
        assert_eq!(
            ws.setting(PANES_LINK).unwrap(),
            SettingValue::Text("chain".into())
        );
        ws.set_setting(PANES_LINK, SettingValue::Text("auto".into()))
            .unwrap();
        assert!(ws
            .set_setting(PANES_LINK, SettingValue::Text("maybe".into()))
            .is_err());
        assert_eq!(
            ws.setting(PANES_LINK).unwrap(),
            SettingValue::Text("auto".into())
        );
    }
    let machine_text = std::fs::read_to_string(&machine).expect("file macchina");
    assert!(
        machine_text.contains(&format!("\"{PANES_LINK}\"")),
        "{machine_text}"
    );
    let reopened = mounted(&root, &machine);
    assert_eq!(
        reopened.workspace.setting(PANES_LINK).unwrap(),
        SettingValue::Text("auto".into())
    );
}

#[test]
fn read_progress_defaults_and_persists_in_machine_settings() {
    let dir = tempfile::tempdir().unwrap();
    let (root, machine) = places(&dir);
    {
        let mut m = mounted(&root, &machine);
        let ws = &mut m.workspace;
        assert_eq!(
            ws.setting(READ_PROGRESS).unwrap(),
            SettingValue::Toggle(true)
        );
        ws.set_setting(READ_PROGRESS, SettingValue::Toggle(false))
            .unwrap();
        assert_eq!(
            ws.setting(READ_PROGRESS).unwrap(),
            SettingValue::Toggle(false)
        );
    }
    let machine_text = std::fs::read_to_string(&machine).expect("file macchina");
    assert!(
        machine_text.contains(&format!("\"{READ_PROGRESS}\"")),
        "{machine_text}"
    );
    let reopened = mounted(&root, &machine);
    assert_eq!(
        reopened.workspace.setting(READ_PROGRESS).unwrap(),
        SettingValue::Toggle(false)
    );
}
