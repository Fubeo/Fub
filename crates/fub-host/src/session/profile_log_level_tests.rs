use super::*;

/// Il livello del log segue il profilo di macchina: scelto o azzerato, vale
/// subito, come quando si scrive la chiave.
#[test]
fn the_log_level_follows_the_machine_profile() {
    use fub_abi::settings::{SettingScope, SettingValue};
    use fub_kernel::log::{Level, Levels};
    let dir = tempfile::tempdir().unwrap();
    let config = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).unwrap();
    let levels = Arc::new(Levels::default());
    let host = Host::without_watcher()
        .with_config_dir(&config)
        .with_levels(Arc::clone(&levels));
    let machine = SettingScope::Machine;
    host.duplicate_settings_profile(None, machine, "Default", "Diagnosi")
        .unwrap();
    host.switch_settings_profile(None, machine, "Diagnosi")
        .unwrap();
    host.set_setting_for_user(None, "log.level", SettingValue::Text("debug".into()))
        .unwrap();
    assert_eq!(levels.global(), Level::Debug);

    host.switch_settings_profile(None, machine, "Default")
        .unwrap();
    assert_eq!(levels.global(), Level::default(), "back to the default");
    host.switch_settings_profile(None, machine, "Diagnosi")
        .unwrap();
    assert_eq!(levels.global(), Level::Debug, "the profile carries debug");
    host.reset_settings_profile(None, machine, "Diagnosi")
        .unwrap();
    assert_eq!(levels.global(), Level::default(), "a reset profile");
}
