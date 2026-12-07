//! Le regole del nome e della cartella della nota del giorno (`piano/cornice-margine`, T3).
//!
//! Modulo condiviso fra `template` (crea la nota con `note.daily` e disegna il
//! calendario) e `dashboard` (la Scrivania disegna lo stesso mese): una sola
//! regola, senza accoppiare le due feature fra loro.

use fub_abi::rules::path_policy::{check as check_name, Naming};
use fub_abi::traits::{EntryKind, FolderScope, IndexQuery, IndexResult, Page, ReadApi};

/// Vuota: la cartella di serie la sceglie [`fub_abi::rules::folders::daily`]
/// (il diario che c'è, se no il nome nella lingua), perché un default fisso
/// non può seguire né la lingua né il vault.
pub(crate) const FOLDER_DAILY: &str = "";

/// Cartella delle giornaliere decisa nelle impostazioni (vault: viaggia con le
/// note, come il formato delle date delle proprietà).
pub const DAILY_FOLDER_KEY: &str = "daily.folder";

/// Il nome della giornaliera dentro la sua cartella: token `YYYY`, `YY`,
/// `MMMM`, `MMM`, `MM`, `M`, `DD`, `D`, `dddd`, `ddd`, testo fra `[…]`
/// letterale; una `/` fa una sottocartella.
pub const DAILY_FORMAT_KEY: &str = "daily.format";

/// Il nome di sempre: ordinabile, e quello che `note.daily` accetta come data.
pub const DAILY_FORMAT_DEFAULT: &str = "YYYY-MM-DD";

pub(crate) const MONTHS_IT: [&str; 12] = [
    "gennaio",
    "febbraio",
    "marzo",
    "aprile",
    "maggio",
    "giugno",
    "luglio",
    "agosto",
    "settembre",
    "ottobre",
    "novembre",
    "dicembre",
];

pub(crate) const MONTHS_EN: [&str; 12] = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
];

pub(crate) const WEEKDAYS_IT: [&str; 7] = [
    "lunedì",
    "martedì",
    "mercoledì",
    "giovedì",
    "venerdì",
    "sabato",
    "domenica",
];

pub(crate) const WEEKDAYS_EN: [&str; 7] = [
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday",
];

/// Ripulisce e valida una cartella di destinazione: mai risalite, mai spazio
/// macchina, mai vuota. Restituisce `None` se non valida.
pub(crate) fn clean_folder(raw: &str) -> Option<String> {
    let folder = fub_abi::rules::folders::normalized(raw.trim()).to_string();
    let probe = format!("{folder}/_");
    if folder.is_empty() || check_name(&probe, Naming::New).is_err() {
        return None;
    }
    Some(folder)
}

fn has_notes(host: &dyn ReadApi, folder: &str) -> bool {
    matches!(
        host.query_index(IndexQuery::Entries {
            of_kind: Some(EntryKind::Document),
            within: Some(FolderScope {
                path: folder.to_string(),
                descendants: true,
            }),
            page: Some(Page::new(0, 1)),
        }),
        Ok(IndexResult::Entries(found)) if !found.items.is_empty()
    )
}

/// La cartella delle giornaliere decisa nelle impostazioni, o quella di serie.
pub(crate) fn daily_folder(host: &dyn ReadApi) -> String {
    let written = match host.setting(DAILY_FOLDER_KEY) {
        Ok(fub_abi::settings::SettingValue::Text(s)) => clean_folder(&s).unwrap_or_default(),
        _ => String::new(),
    };
    let locale = host.user_locale();
    fub_abi::rules::folders::daily(&written, locale.language_base(), |folder| {
        has_notes(host, folder)
    })
}

/// Il formato del nome delle giornaliere dalle impostazioni, o il predefinito.
pub(crate) fn daily_format(host: &dyn ReadApi) -> String {
    match host.setting(DAILY_FORMAT_KEY) {
        Ok(fub_abi::settings::SettingValue::Text(s)) if !s.trim().is_empty() => {
            s.trim().to_string()
        }
        _ => DAILY_FORMAT_DEFAULT.into(),
    }
}

/// Il nome della giornaliera di `date` (`YYYY-MM-DD`) nel formato dichiarato.
pub(crate) fn daily_name(format: &str, date: &str, language: &str) -> String {
    let year: i32 = date[..4].parse().unwrap_or_default();
    let month: u8 = date[5..7].parse().unwrap_or(1);
    let day: u8 = date[8..10].parse().unwrap_or(1);
    let weekday = fub_abi::traits::CivilTime {
        year,
        month,
        day,
        hour: 0,
        minute: 0,
        second: 0,
    }
    .weekday()
    .iso();
    let (months, weekdays) = if language == "it" {
        (MONTHS_IT, WEEKDAYS_IT)
    } else {
        (MONTHS_EN, WEEKDAYS_EN)
    };
    let month_name = months[usize::from(month.clamp(1, 12)) - 1];
    let weekday_name = weekdays[usize::from(weekday.clamp(1, 7)) - 1];
    let short = |name: &str| name.chars().take(3).collect::<String>();
    let mut out = String::new();
    let mut rest = format;
    while let Some(c) = rest.chars().next() {
        if c == '[' {
            if let Some(end) = rest.find(']') {
                out.push_str(&rest[1..end]);
                rest = &rest[end + 1..];
                continue;
            }
        }
        let value = [
            ("YYYY", format!("{year:04}")),
            ("YY", format!("{:02}", year.rem_euclid(100))),
            ("MMMM", month_name.to_string()),
            ("MMM", short(month_name)),
            ("MM", format!("{month:02}")),
            ("M", month.to_string()),
            ("DD", format!("{day:02}")),
            ("D", day.to_string()),
            ("dddd", weekday_name.to_string()),
            ("ddd", short(weekday_name)),
        ]
        .into_iter()
        .find(|(token, _)| rest.starts_with(token));
        if let Some((token, text)) = value {
            out.push_str(&text);
            rest = &rest[token.len()..];
        } else {
            out.push(c);
            rest = &rest[c.len_utf8()..];
        }
    }
    out
}

/// Il percorso completo di una giornaliera: `{folder}/{name}.{extension}`.
pub(crate) fn daily_path(
    folder: &str,
    format: &str,
    date: &str,
    language: &str,
    extension: &str,
) -> String {
    let name = daily_name(format, date, language);
    format!("{folder}/{name}.{extension}")
}
