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
