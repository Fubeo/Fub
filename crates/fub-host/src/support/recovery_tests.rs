//! Test del recovery dei file di macchina.

use super::*;

const KIND: ConfigFileKind = ConfigFileKind::MachineSettings;

/// Il recovery tocca soltanto i tre file di macchina della cartella di
/// configurazione: un altro percorso non si legge ne' si scrive (I75).
#[test]
fn recovery_touches_only_the_machine_files() {
    let temp = tempfile::tempdir().unwrap();
    let config = Utf8Path::from_path(temp.path()).unwrap();
    let other = config.join("notes.json");
    std::fs::write(&other, br#"{"version":1,"mine":true}"#).unwrap();
    assert!(matches!(
        recover_config_file(Some(config), &other, RecoverAction::ResetEmpty),
        Err(PluginError::BadArgs(_))
    ));
    assert!(matches!(
        recover_config_file(None, &other, RecoverAction::BackupOnly),
        Err(PluginError::Unserved(_))
    ));
    assert_eq!(
        std::fs::read(&other).unwrap(),
        br#"{"version":1,"mine":true}"#
    );
    assert_eq!(std::fs::read_dir(config).unwrap().count(), 1, "no backup");
    let settings = crate::config::machine_settings_path(config);
    std::fs::write(&settings, br#"{"version":1,"values":{}}"#).unwrap();
    let outcome = recover_config_file(Some(config), &settings, RecoverAction::BackupOnly).unwrap();
    assert!(outcome.backup.is_some());
}

#[test]
fn future_config_is_never_reset() {
    let temp = tempfile::tempdir().unwrap();
    let path = Utf8Path::from_path(temp.path())
        .unwrap()
        .join("settings.json");
    let known = Utf8Path::from_path(temp.path())
        .unwrap()
        .join("settings.json.bak.1.a");
    std::fs::write(&known, br#"{"version":1,"values":{}}"#).unwrap();
    for (version, reported) in [
        ("4294967297", Some("4294967297")),
        ("9007199254740993", Some("9007199254740993")),
        ("18446744073709551616", None),
    ] {
        let raw = format!(r#"{{"version":{version},"values":{{"important":true}}}}"#);
        std::fs::write(&path, &raw).unwrap();
        if let Some(expected) = reported {
            let ConfigStatus::FutureVersion { found, .. } = inspect_config_file(KIND, &path) else {
                panic!("versione futura non riconosciuta: {version}");
            };
            assert_eq!(found, expected);
        }
        assert!(recover_machine_file(KIND, &path, RecoverAction::ResetEmpty).is_err());
        assert!(recover_machine_file(
            KIND,
            &path,
            RecoverAction::RestoreBackup {
                backup: known.to_string()
            }
        )
        .is_err());
        assert_eq!(std::fs::read(&path).unwrap(), raw.as_bytes());
    }
}

#[test]
fn recovery_backup_never_replaces_previous_copy() {
    let temp = tempfile::tempdir().unwrap();
    let path = Utf8Path::from_path(temp.path())
        .unwrap()
        .join("settings.json");
    let first = br#"{"version":1,"values":{"saved":"first"}}"#;
    let second = br#"{"version":1,"values":{"saved":"second"}}"#;
    std::fs::write(&path, first).unwrap();
    let original = recover_machine_file(KIND, &path, RecoverAction::BackupOnly)
        .unwrap()
        .backup
        .unwrap();
    std::fs::write(&path, second).unwrap();
    let later = recover_machine_file(KIND, &path, RecoverAction::BackupOnly)
        .unwrap()
        .backup
        .unwrap();
    assert_ne!(original, later);
    assert_eq!(std::fs::read(original).unwrap(), first);
    assert_eq!(std::fs::read(later).unwrap(), second);
    assert_eq!(std::fs::read(path).unwrap(), second);
}

/// Un file scritto dal suo proprietario in questa versione e` sano per il
/// recovery, per tutti e tre i file: la versione la dice chi possiede il
/// formato, non un numero ripetuto qui.
#[test]
fn files_written_by_their_owners_are_healthy() {
    let temp = tempfile::tempdir().unwrap();
    let config = Utf8Path::from_path(temp.path()).unwrap();
    written_by_the_owners(config);
    for report in config_health(Some(config)) {
        assert!(report.status.is_healthy(), "{report:?}");
    }
}

/// La copia buona di un file sano si ripristina, e il file torna quello di
/// prima.
#[test]
fn a_good_copy_of_the_settings_is_restored() {
    let temp = tempfile::tempdir().unwrap();
    let config = Utf8Path::from_path(temp.path()).unwrap();
    written_by_the_owners(config);
    let settings = crate::config::machine_settings_path(config);
    let healthy = std::fs::read(&settings).unwrap();
    let copy = recover_config_file(Some(config), &settings, RecoverAction::BackupOnly)
        .unwrap()
        .backup
        .unwrap();
    std::fs::write(&settings, "{ rotto").unwrap();
    recover_config_file(
        Some(config),
        &settings,
        RecoverAction::RestoreBackup { backup: copy },
    )
    .expect("the copy of a healthy file is restored");
    assert_eq!(std::fs::read(&settings).unwrap(), healthy);
}

/// Un file ricreato vuoto e` sano e dice la versione del suo proprietario.
#[test]
fn a_reset_file_carries_the_version_of_its_owner() {
    let temp = tempfile::tempdir().unwrap();
    let config = Utf8Path::from_path(temp.path()).unwrap();
    for (kind, path) in machine_files(config) {
        std::fs::write(&path, "{ rotto").unwrap();
        recover_config_file(Some(config), &path, RecoverAction::ResetEmpty).unwrap();
        let value: serde_json::Value =
            serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        let written = match kind {
            ConfigFileKind::MachineSettings => fub_kernel::settings::SCHEMA_VERSION.number(),
            ConfigFileKind::VaultRegistry | ConfigFileKind::ViewState => 1,
        };
        assert_eq!(value["version"], written, "{kind:?}");
    }
    let (_, warning) =
        fub_kernel::settings::MachineSettings::open(&crate::config::machine_settings_path(config));
    assert!(warning.is_none(), "{warning:?}");
}

/// Si ripristina soltanto una copia che il recovery ha fatto di quel file: gli
/// stessi controlli dell'installazione.
#[test]
fn only_a_copy_of_the_same_file_is_restored() {
    let temp = tempfile::tempdir().unwrap();
    let config = Utf8Path::from_path(temp.path()).unwrap();
    let settings = crate::config::machine_settings_path(config);
    let raw = br#"{"version":1,"values":{"mine":true}}"#;
    std::fs::write(&settings, raw).unwrap();
    let elsewhere = config.join("altrove");
    std::fs::create_dir(&elsewhere).unwrap();
    let refused = [
        config.join("copia.json"),
        config.join("vaults.json.bak.1.a"),
        elsewhere.join("settings.json.bak.1.a"),
    ];
    for from in refused {
        std::fs::write(&from, br#"{"version":1,"values":{}}"#).unwrap();
        let outcome = restore(config, &settings, &from);
        assert!(matches!(outcome, Err(PluginError::BadArgs(_))), "{from}");
        assert_eq!(std::fs::read(&settings).unwrap(), raw);
    }
    #[cfg(unix)]
    {
        let link = config.join("settings.json.bak.2.b");
        std::os::unix::fs::symlink(config.join("copia.json"), &link).unwrap();
        assert!(restore(config, &settings, &link).is_err());
        assert_eq!(std::fs::read(&settings).unwrap(), raw);
    }
}

fn restore(
    config: &Utf8Path,
    file: &Utf8Path,
    from: &Utf8Path,
) -> Result<RecoverOutcome, PluginError> {
    recover_config_file(
        Some(config),
        file,
        RecoverAction::RestoreBackup {
            backup: from.to_string(),
        },
    )
}

/// I tre file di macchina come li scrive in questa versione chi li possiede.
fn written_by_the_owners(config: &Utf8Path) {
    fub_kernel::settings::MachineSettings::open(&crate::config::machine_settings_path(config))
        .0
        .duplicate_profile("Default", "Lavoro")
        .expect("the owner writes settings.json");
    crate::vaults::VaultRegistry::open(&crate::config::vault_registry_path(config))
        .0
        .handle()
        .notes_opened(&config.join("Appunti"), 1)
        .expect("the owner writes vaults.json");
    fub_kernel::viewstate::ViewStates::open(&crate::config::view_states_path(config))
        .0
        .set("v", "o", "i", "k", Some(serde_json::json!(1)))
        .expect("the owner writes view-state.json");
    for (_, path) in machine_files(config) {
        assert!(path.is_file(), "{path}");
    }
}
