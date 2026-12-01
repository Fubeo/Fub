//! Le date importate da Notion diventano link alla giornaliera di quel giorno:
//! la cartella è quella che `note.daily` apre, regola di serie compresa
//! (`fub_abi::rules::folders::daily`, UX-1806). Un link che puntasse a
//! un'altra cartella sarebbe rotto dal primo clic sul calendario.

use fub_abi::locale::Locale;
use fub_importers::notion::Conventions;
use fub_sdk::testing::MemoryHost;

fn italian() -> Locale {
    Locale {
        language: "it-IT".into(),
        ..Locale::default()
    }
}

#[test]
fn in_un_vault_nuovo_in_italiano_le_date_vanno_in_giornaliere() {
    let host = MemoryHost::new().with_locale(italian());
    assert_eq!(Conventions::of(&host).daily_folder, "Giornaliere");
    let host = MemoryHost::new();
    assert_eq!(Conventions::of(&host).daily_folder, "Daily");
}

#[test]
fn un_diario_in_daily_resta_daily_anche_in_italiano() {
    let host = MemoryHost::new()
        .with_locale(italian())
        .with_document("Daily/2026-11-03.md", "# 3 novembre\n");
    assert_eq!(Conventions::of(&host).daily_folder, "Daily");
}
