use std::sync::Arc;

use super::*;
use jiff::tz::TimeZone;

/// Le 08:59:30 UTC del 2026-06-15: a Roma, con l'ora legale, le 10:59.
const INSTANT: u64 = 1_781_513_970_000;

fn host_in_new_york(root: &Utf8Path) -> Host {
    let host = Host::without_watcher().with_clock(Arc::new(fub_testkit::ManualClock::at(INSTANT)));
    // Ciò che la shell ha pubblicato all'ultimo ritorno in primo piano.
    host.publish_locale(fub_abi::Locale {
        timezone: "America/New_York".into(),
        utc_offset_minutes: -240,
        ..fub_abi::Locale::default()
    });
    host.open(root).unwrap();
    host
}

fn minute(text: &str) -> i64 {
    fub_abi::rules::tasks::reminder_minute(text).unwrap()
}

#[test]
fn the_reminder_minute_asks_the_machine_its_zone_now() {
    let vault = tempfile::tempdir().unwrap();
    let root = Utf8PathBuf::from_path_buf(vault.path().to_path_buf()).unwrap();
    let host = host_in_new_york(&root);

    let rome = TimeZone::get("Europe/Rome").unwrap();
    let (now, _) = host.wall_minute_in(None, &rome).unwrap();
    assert_eq!(now, minute("2026-06-15 10:59"), "not the published offset");
}

#[test]
fn an_unknown_machine_zone_keeps_the_published_offset() {
    let vault = tempfile::tempdir().unwrap();
    let root = Utf8PathBuf::from_path_buf(vault.path().to_path_buf()).unwrap();
    let host = host_in_new_york(&root);

    let (now, _) = host.wall_minute_in(None, &TimeZone::unknown()).unwrap();
    assert_eq!(now, minute("2026-06-15 04:59"));
}

/// Un fuso scelto per il vault non sposta i promemoria: suonano con
/// l'orologio che chi guarda ha davanti, e non in UTC.
#[test]
fn a_zone_chosen_in_the_settings_does_not_move_the_reminders() {
    let vault = tempfile::tempdir().unwrap();
    let root = Utf8PathBuf::from_path_buf(vault.path().to_path_buf()).unwrap();
    let host = host_in_new_york(&root);
    host.set_setting_for_user(
        None,
        fub_kernel::locale::TIMEZONE,
        fub_abi::settings::SettingValue::Text("Asia/Tokyo".into()),
    )
    .unwrap();

    let (now, _) = host.wall_minute_in(None, &TimeZone::unknown()).unwrap();
    assert_eq!(now, minute("2026-06-15 04:59"));
}

/// Un fuso scelto nelle impostazioni ha la sua ora, non quella di Greenwich:
/// da lì vengono «oggi», la nota del giorno e le date dei modelli.
#[test]
fn a_chosen_zone_reads_its_own_clock() {
    let vault = tempfile::tempdir().unwrap();
    let root = Utf8PathBuf::from_path_buf(vault.path().to_path_buf()).unwrap();
    let host = host_in_new_york(&root);
    host.set_setting_for_user(
        None,
        fub_kernel::locale::TIMEZONE,
        fub_abi::settings::SettingValue::Text("Asia/Tokyo".into()),
    )
    .unwrap();

    let (_, locale) = host.vault_clock(None).unwrap();
    assert_eq!(locale.timezone, "Asia/Tokyo");
    assert_eq!(locale.utc_offset_minutes, 540);
}

/// L'offset che la shell ha pubblicato prima del cambio dell'ora non resta.
#[test]
fn the_system_zone_follows_daylight_saving_without_the_shell() {
    let vault = tempfile::tempdir().unwrap();
    let root = Utf8PathBuf::from_path_buf(vault.path().to_path_buf()).unwrap();
    let host = host_in_new_york(&root);
    host.publish_locale(fub_abi::Locale {
        timezone: "America/New_York".into(),
        utc_offset_minutes: -300,
        ..fub_abi::Locale::default()
    });

    let (_, locale) = host.vault_clock(None).unwrap();
    assert_eq!(locale.utc_offset_minutes, -240);
}

#[test]
fn a_host_without_a_shell_takes_the_zone_of_the_machine() {
    let host = Host::without_watcher();
    host.publish_zone(&TimeZone::get("Asia/Tokyo").unwrap());
    let locale = host.system_locale().get();
    assert_eq!(locale.timezone, "Asia/Tokyo");
    assert_eq!(locale.utc_offset_minutes, 540);
    assert!(!host.publish_zone(&TimeZone::unknown()));
}
