//! Le date che l'export di Notion scrive nel CSV di un database.
//!
//! Il testo dell'utente non si legge mai come data per indovinare (una data è
//! solo l'ISO a larghezza fissa, vedi il modello delle proprietà). Qui il
//! formato non è dell'utente: è quello fisso con cui Notion scrive una
//! proprietà Date, Created time o Last edited time, sempre in inglese, qualunque
//! sia la lingua dell'account. Si accetta un valore solo se combacia **per
//! intero** con una di queste forme:
//!
//! - `October 2, 2026` → `2026-10-02`;
//! - `October 2, 2026 3:30 PM` (o `15:30`) → `2026-10-02T15:30`;
//! - con il fuso che Notion scrive in fondo, `(GMT+2)`, `(GMT-5:30)`, `(GMT)`
//!   o `(UTC+2)` → `2026-10-02T15:30+02:00`: l'ora resta quella scritta, il
//!   fuso diventa l'offset ISO. Un fuso con un nome (`(CET)`,
//!   `(Europe/Rome)`) non ha un offset certo: il valore non combacia;
//! - un intervallo `October 2, 2026 → October 5, 2026`, anche con l'ora e con
//!   la fine scritta solo come ora (`October 2, 2026 3:30 PM → 5:00 PM`, lo
//!   stesso giorno): inizio e fine, ognuno con la regola di sopra;
//! - una data già ISO (`2026-10-02`) resta com'è.
//!
//! L'API di Notion dà invece le date già ISO, in un oggetto
//! `{start, end, time_zone}` ([`api_value`]): qui si controllano, si toglie il
//! `:00.000` dei secondi che Notion aggiunge sempre e, se l'ora non ha offset
//! ma l'API nomina un fuso, il fuso diventa l'offset di quel giorno.
//!
//! Un intervallo, da qualunque parte arrivi, dà due proprietà con la stessa
//! regola del nome ([`end_key`], [`claim_end_key`]).

use std::collections::HashSet;

use fub_abi::model::valid_civil_date;
use fub_abi::rules::path::resolution_key;

/// Una data di Notion letta: un giorno (con l'ora, se c'era) o un intervallo.
#[derive(Clone, Debug, PartialEq)]
pub(crate) enum NotionDate {
    Single(String),
    Range(String, String),
}

const MONTHS: [&str; 12] = [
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

/// La freccia con cui Notion separa inizio e fine di un intervallo.
const RANGE_ARROW: &str = " → ";

/// Un valore del CSV come data di Notion, o `None` se non combacia per intero.
pub(crate) fn notion_value(value: &str) -> Option<NotionDate> {
    let (body, offset) = split_zone(value)?;
    match body.split_once(RANGE_ARROW) {
        None => single(body, offset.as_deref()).map(NotionDate::Single),
        Some((start, end)) => {
            if end.contains(RANGE_ARROW) {
                return None;
            }
            let (start_day, start_time) = long_or_iso(start)?;
            let (end_day, end_time) = match long_or_iso(end) {
                Some(found) => found,
                // La fine scritta solo come ora è nello stesso giorno.
                None => (start_day.clone(), Some(clock(end)?)),
            };
            // Inizio e fine sono dello stesso tipo: o due giorni o due ore.
            if start_time.is_some() != end_time.is_some() {
                return None;
            }
            let start = compose(&start_day, start_time.as_deref(), offset.as_deref())?;
            let end = compose(&end_day, end_time.as_deref(), offset.as_deref())?;
            Some(NotionDate::Range(start, end))
        }
    }
}

/// Un valore nella forma lunga di Notion (`October 2, 2026…`), non già ISO:
/// è ciò che dice che la colonna, per Notion, era una data.
pub(crate) fn is_long_form(value: &str) -> bool {
    notion_value(value).is_some() && iso_day(value.trim()).is_none()
}

/// Il fuso in fondo, `(GMT+2)`, staccato dal resto e reso offset ISO. Senza
/// parentesi non c'è fuso; con parentesi che non si leggono, il valore non
/// combacia.
fn split_zone(value: &str) -> Option<(&str, Option<String>)> {
    let Some(inner) = value.strip_suffix(')') else {
        return Some((value, None));
    };
    let (body, zone) = inner.rsplit_once(" (")?;
    Some((body, Some(zone_offset(zone)?)))
}

fn zone_offset(zone: &str) -> Option<String> {
    let rest = zone
        .strip_prefix("GMT")
        .or_else(|| zone.strip_prefix("UTC"))?;
    if rest.is_empty() {
        return Some("+00:00".into());
    }
    let sign = match rest.as_bytes()[0] {
        b'+' => '+',
        b'-' => '-',
        _ => return None,
    };
    let (hour, minute) = rest[1..].split_once(':').unwrap_or((&rest[1..], "00"));
    if !digits(hour, 1, 2) || !digits(minute, 2, 2) {
        return None;
    }
    let hour: u8 = hour.parse().ok()?;
    let minute: u8 = minute.parse().ok()?;
    (hour <= 14 && minute <= 59).then(|| format!("{sign}{hour:02}:{minute:02}"))
}

fn digits(text: &str, min: usize, max: usize) -> bool {
    (min..=max).contains(&text.len()) && text.bytes().all(|b| b.is_ascii_digit())
}

/// Una data sola, con l'ora se c'è e col fuso se Notion l'ha scritto.
fn single(value: &str, offset: Option<&str>) -> Option<String> {
    let (day, time) = long_or_iso(value)?;
    compose(&day, time.as_deref(), offset)
}

/// Giorno ISO, ora `HH:MM` e offset messi insieme. Un fuso senza l'ora non è
/// una forma di Notion.
fn compose(day: &str, time: Option<&str>, offset: Option<&str>) -> Option<String> {
    match (time, offset) {
        (None, None) => Some(day.to_string()),
        (None, Some(_)) => None,
        (Some(time), None) => Some(format!("{day}T{time}")),
        (Some(time), Some(offset)) => Some(format!("{day}T{time}{offset}")),
    }
}

/// `October 2, 2026` o `October 2, 2026 3:30 PM`, oppure `2026-10-02`: il
/// giorno ISO e l'ora `HH:MM`, se c'è.
fn long_or_iso(value: &str) -> Option<(String, Option<String>)> {
    if let Some(day) = iso_day(value) {
        return Some((day, None));
    }
    let (month_name, rest) = value.split_once(' ')?;
    let month = MONTHS.iter().position(|m| *m == month_name)? as u8 + 1;
    let (day, rest) = rest.split_once(", ")?;
    if !digits(day, 1, 2) {
        return None;
    }
    let day: u8 = day.parse().ok()?;
    let (year, time) = match rest.split_once(' ') {
        Some((year, time)) => (year, Some(time)),
        None => (rest, None),
    };
    if !digits(year, 4, 4) {
        return None;
    }
    let year: i32 = year.parse().ok()?;
    if !valid_civil_date(year, month, day) {
        return None;
    }
    let time = match time {
        Some(time) => Some(clock(time)?),
        None => None,
    };
    Some((format!("{year:04}-{month:02}-{day:02}"), time))
}

fn iso_day(value: &str) -> Option<String> {
    let bytes = value.as_bytes();
    if value.len() != 10 || bytes[4] != b'-' || bytes[7] != b'-' {
        return None;
    }
    if !digits(&value[..4], 4, 4) || !digits(&value[5..7], 2, 2) || !digits(&value[8..], 2, 2) {
        return None;
    }
    let year = value[..4].parse().ok()?;
    let month = value[5..7].parse().ok()?;
    let day = value[8..10].parse().ok()?;
    valid_civil_date(year, month, day).then(|| value.to_string())
}

/// `3:30 PM` o `15:30` → `15:30`.
fn clock(time: &str) -> Option<String> {
    let (clock, half) = match time.rsplit_once(' ') {
        Some((clock, half @ ("AM" | "PM"))) => (clock, Some(half)),
        Some(_) => return None,
        None => (time, None),
    };
    let (hour, minute) = clock.split_once(':')?;
    if !digits(hour, 1, 2) || !digits(minute, 2, 2) {
        return None;
    }
    let mut hour: u8 = hour.parse().ok()?;
    let minute: u8 = minute.parse().ok()?;
    match half {
        Some(half) => {
            if !(1..=12).contains(&hour) {
                return None;
            }
            hour %= 12;
            if half == "PM" {
                hour += 12;
            }
        }
        None if hour > 23 => return None,
        None => {}
    }
    (minute <= 59).then(|| format!("{hour:02}:{minute:02}"))
}

/// Una data dell'API di Notion: `start` e, per un intervallo, `end`, con il
/// fuso `time_zone` (un nome IANA) che l'API manda quando l'ora non porta
/// l'offset. `None` se un estremo non si legge: il valore resta testo.
pub(crate) fn api_value(
    start: &str,
    end: Option<&str>,
    time_zone: Option<&str>,
) -> Option<NotionDate> {
    let start = api_instant(start, time_zone)?;
    match end {
        None => Some(NotionDate::Single(start)),
        Some(end) => Some(NotionDate::Range(start, api_instant(end, time_zone)?)),
    }
}

/// `2026-10-02`, `2026-10-02T15:30:00.000+02:00`, `…Z` o `2026-10-02T15:30`
/// (con il fuso a parte). Il giorno resta un giorno; i secondi restano solo se
/// non sono zero; l'offset dell'API si tiene com'è.
fn api_instant(value: &str, time_zone: Option<&str>) -> Option<String> {
    if let Some(day) = iso_day(value) {
        return Some(day);
    }
    let (day, rest) = value.split_at_checked(10)?;
    let day = iso_day(day)?;
    let rest = rest.strip_prefix('T')?;
    let (time, offset) = match rest.find(['Z', '+', '-']) {
        Some(at) => (&rest[..at], Some(api_offset(&rest[at..])?)),
        None => (rest, None),
    };
    let clock = api_clock(time)?;
    let offset = match (offset, time_zone) {
        (Some(offset), _) => Some(offset),
        (None, Some(zone)) => Some(named_offset(zone, &day, &clock)?),
        (None, None) => None,
    };
    let mut out = format!("{day}T{:02}:{:02}", clock.hour, clock.minute);
    if let Some(written) = clock.written_seconds {
        out.push(':');
        out.push_str(written);
    }
    out.push_str(offset.as_deref().unwrap_or(""));
    Some(out)
}

/// Un'ora dell'API letta.
struct ApiClock<'a> {
    hour: u8,
    minute: u8,
    second: u8,
    /// I secondi come li scrive l'API (`07.250`), solo se non sono zero.
    written_seconds: Option<&'a str>,
}

/// `HH:MM`, `HH:MM:SS` o `HH:MM:SS.fff`.
fn api_clock(time: &str) -> Option<ApiClock<'_>> {
    let mut parts = time.splitn(3, ':');
    let hour = parts.next()?;
    let minute = parts.next()?;
    if !digits(hour, 2, 2) || !digits(minute, 2, 2) {
        return None;
    }
    let (hour, minute): (u8, u8) = (hour.parse().ok()?, minute.parse().ok()?);
    if hour > 23 || minute > 59 {
        return None;
    }
    let (second, written_seconds) = match parts.next() {
        None => (0, None),
        Some(written) => {
            let (whole, fraction) = match written.split_once('.') {
                Some((whole, fraction)) if !fraction.is_empty() => (whole, fraction),
                Some(_) => return None,
                None => (written, ""),
            };
            if !digits(whole, 2, 2) || !fraction.bytes().all(|b| b.is_ascii_digit()) {
                return None;
            }
            let second: u8 = whole.parse().ok()?;
            if second > 59 {
                return None;
            }
            let zero = second == 0 && fraction.bytes().all(|b| b == b'0');
            (second, (!zero).then_some(written))
        }
    };
    Some(ApiClock {
        hour,
        minute,
        second,
        written_seconds,
    })
}

/// L'offset scritto dall'API: `Z` o `±HH:MM`, tenuto com'è.
fn api_offset(zone: &str) -> Option<String> {
    if zone == "Z" {
        return Some(zone.into());
    }
    let (hour, minute) = zone.strip_prefix(['+', '-'])?.split_once(':')?;
    if !digits(hour, 2, 2) || !digits(minute, 2, 2) {
        return None;
    }
    let readable = hour.parse::<u8>().ok()? <= 23 && minute.parse::<u8>().ok()? <= 59;
    readable.then(|| zone.to_string())
}

/// L'offset che il fuso `zone` ha in quel giorno a quell'ora, ora legale
/// compresa. Un fuso che non si conosce, o un'ora che quel giorno non esiste
/// (il salto dell'ora legale), non danno un offset certo.
fn named_offset(zone: &str, day: &str, clock: &ApiClock<'_>) -> Option<String> {
    use jiff::tz::AmbiguousOffset;
    let tz = jiff::tz::TimeZone::get(zone).ok()?;
    let date = jiff::civil::Date::new(
        day[..4].parse().ok()?,
        day[5..7].parse().ok()?,
        day[8..].parse().ok()?,
    )
    .ok()?;
    let civil = date.at(clock.hour as i8, clock.minute as i8, clock.second as i8, 0);
    let offset = match tz.to_ambiguous_timestamp(civil).offset() {
        AmbiguousOffset::Unambiguous { offset } => offset,
        // L'ora che si ripete quando l'ora legale finisce: la prima delle due.
        AmbiguousOffset::Fold { before, .. } => before,
        AmbiguousOffset::Gap { .. } => return None,
    };
    let seconds = offset.seconds();
    if seconds % 60 != 0 {
        return None;
    }
    let sign = if seconds < 0 { '-' } else { '+' };
    let minutes = seconds.unsigned_abs() / 60;
    Some(format!("{sign}{:02}:{:02}", minutes / 60, minutes % 60))
}

/// La proprietà che tiene la fine di un intervallo della proprietà `key`:
/// `«key» fine`, o `«key» fine 2`… se una delle proprietà `names` (le colonne
/// del CSV, le proprietà del database) ha già quel nome.
pub(crate) fn end_key(names: &[String], key: &str) -> String {
    let taken: HashSet<String> = names.iter().map(|name| resolution_key(name)).collect();
    let mut candidate = format!("{key} fine");
    let mut n = 2;
    while taken.contains(&resolution_key(&candidate)) {
        candidate = format!("{key} fine {n}");
        n += 1;
    }
    candidate
}

/// [`end_key`] dentro una nota: `seen` tiene le chiavi già scritte, e la fine
/// prende un numero in più se un'altra proprietà della nota ha già quel nome.
pub(crate) fn claim_end_key(names: &[String], key: &str, seen: &mut HashSet<String>) -> String {
    let base = end_key(names, key);
    let mut end_name = base.clone();
    let mut n = 2;
    while !seen.insert(resolution_key(&end_name)) {
        end_name = format!("{base} {n}");
        n += 1;
    }
    end_name
}

#[cfg(test)]
mod tests {
    use super::*;

    fn one(value: &str) -> Option<String> {
        match notion_value(value)? {
            NotionDate::Single(day) => Some(day),
            NotionDate::Range(..) => panic!("{value} is a range"),
        }
    }

    fn range(value: &str) -> Option<(String, String)> {
        match notion_value(value)? {
            NotionDate::Range(start, end) => Some((start, end)),
            NotionDate::Single(_) => panic!("{value} is not a range"),
        }
    }

    #[test]
    fn notion_dates_become_iso() {
        assert_eq!(one("December 8, 2026").as_deref(), Some("2026-12-08"));
        assert_eq!(
            one("October 2, 2026 3:05 PM").as_deref(),
            Some("2026-10-02T15:05")
        );
        assert_eq!(
            one("October 2, 2026 12:00 AM").as_deref(),
            Some("2026-10-02T00:00")
        );
        assert_eq!(
            one("October 2, 2026 12:30 PM").as_deref(),
            Some("2026-10-02T12:30")
        );
        assert_eq!(
            one("October 2, 2026 15:30").as_deref(),
            Some("2026-10-02T15:30")
        );
        assert_eq!(one("2026-11-28").as_deref(), Some("2026-11-28"));
    }

    #[test]
    fn the_zone_notion_writes_becomes_an_offset_and_the_hour_stays() {
        assert_eq!(
            one("October 2, 2026 3:30 PM (GMT+2)").as_deref(),
            Some("2026-10-02T15:30+02:00")
        );
        assert_eq!(
            one("October 2, 2026 9:00 AM (GMT-5:30)").as_deref(),
            Some("2026-10-02T09:00-05:30")
        );
        assert_eq!(
            one("October 2, 2026 9:00 AM (UTC)").as_deref(),
            Some("2026-10-02T09:00+00:00")
        );
        // Un fuso con un nome non ha un offset certo; un fuso senza l'ora non
        // è una forma di Notion.
        assert_eq!(notion_value("October 2, 2026 9:00 AM (CET)"), None);
        assert_eq!(notion_value("October 2, 2026 9:00 AM (Europe/Rome)"), None);
        assert_eq!(notion_value("October 2, 2026 (GMT+2)"), None);
        assert_eq!(notion_value("October 2, 2026 9:00 AM (GMT+20)"), None);
    }

    #[test]
    fn a_range_gives_start_and_end() {
        assert_eq!(
            range("October 2, 2026 → October 5, 2026"),
            Some(("2026-10-02".into(), "2026-10-05".into()))
        );
        assert_eq!(
            range("October 2, 2026 3:30 PM → October 3, 2026 9:00 AM"),
            Some(("2026-10-02T15:30".into(), "2026-10-03T09:00".into()))
        );
        assert_eq!(
            range("October 2, 2026 3:30 PM → 5:00 PM"),
            Some(("2026-10-02T15:30".into(), "2026-10-02T17:00".into()))
        );
        assert_eq!(
            range("October 2, 2026 3:30 PM → 5:00 PM (GMT+1)"),
            Some((
                "2026-10-02T15:30+01:00".into(),
                "2026-10-02T17:00+01:00".into()
            ))
        );
        // Un giorno e un'ora insieme, o tre estremi, non sono un intervallo.
        assert_eq!(
            notion_value("October 2, 2026 → October 5, 2026 9:00 AM"),
            None
        );
        assert_eq!(notion_value("October 2, 2026 → 5:00 PM"), None);
        assert_eq!(
            notion_value("October 2, 2026 → October 3, 2026 → October 4, 2026"),
            None
        );
    }

    #[test]
    fn anything_else_stays_text() {
        for value in [
            "February 30, 2026",
            "8 dicembre 2026",
            "14 novembre 2026",
            "december 8, 2026",
            "Dec 8, 2026",
            "December 8 2026",
            "December 8, 26",
            "12/08/2026",
            "2026-7-5",
            "2026-10-02T15:30",
            "October 2, 2026 13:00 PM",
            "October 2, 2026 3:30PM",
            "October 2, 2026 3:3 PM",
            "presto",
            "",
        ] {
            assert_eq!(notion_value(value), None, "{value}");
        }
    }

    fn api(start: &str, end: Option<&str>, zone: Option<&str>) -> Option<NotionDate> {
        api_value(start, end, zone)
    }

    fn api_one(start: &str, zone: Option<&str>) -> Option<String> {
        match api(start, None, zone)? {
            NotionDate::Single(value) => Some(value),
            NotionDate::Range(..) => panic!("{start} is a range"),
        }
    }

    #[test]
    fn the_api_dates_stay_iso_and_lose_only_the_zero_seconds() {
        assert_eq!(api_one("2026-10-02", None).as_deref(), Some("2026-10-02"));
        assert_eq!(
            api_one("2026-10-02T15:30:00.000+02:00", None).as_deref(),
            Some("2026-10-02T15:30+02:00")
        );
        assert_eq!(
            api_one("2026-10-02T15:30:00.000Z", None).as_deref(),
            Some("2026-10-02T15:30Z")
        );
        assert_eq!(
            api_one("2026-10-02T15:30:07.250-05:30", None).as_deref(),
            Some("2026-10-02T15:30:07.250-05:30")
        );
        assert_eq!(
            api_one("2026-10-02T15:30", None).as_deref(),
            Some("2026-10-02T15:30")
        );
    }

    #[test]
    fn the_api_zone_becomes_the_offset_of_that_day() {
        // L'ora legale conta: lo stesso fuso dà due offset nell'anno.
        assert_eq!(
            api_one("2026-10-02T15:30:00.000", Some("Europe/Rome")).as_deref(),
            Some("2026-10-02T15:30+02:00")
        );
        assert_eq!(
            api_one("2026-12-08T09:00:00.000", Some("Europe/Rome")).as_deref(),
            Some("2026-12-08T09:00+01:00")
        );
        assert_eq!(
            api_one("2026-12-08T09:00", Some("Asia/Kolkata")).as_deref(),
            Some("2026-12-08T09:00+05:30")
        );
        // L'offset che l'API scrive già vince sul fuso; un giorno resta giorno.
        assert_eq!(
            api_one("2026-10-02T15:30:00.000-04:00", Some("Europe/Rome")).as_deref(),
            Some("2026-10-02T15:30-04:00")
        );
        assert_eq!(
            api_one("2026-10-02", Some("Europe/Rome")).as_deref(),
            Some("2026-10-02")
        );
        // L'ora ripetuta di fine ora legale prende la prima; quella saltata,
        // o un fuso che non esiste, non hanno un offset certo.
        assert_eq!(
            api_one("2026-10-25T02:30:00.000", Some("Europe/Rome")).as_deref(),
            Some("2026-10-25T02:30+02:00")
        );
        assert_eq!(
            api("2026-03-29T02:30:00.000", None, Some("Europe/Rome")),
            None
        );
        assert_eq!(
            api("2026-10-02T15:30:00.000", None, Some("Marte/Base")),
            None
        );
    }

    #[test]
    fn an_api_range_gives_start_and_end_with_the_same_zone() {
        assert_eq!(
            api("2026-10-02", Some("2026-10-05"), None),
            Some(NotionDate::Range("2026-10-02".into(), "2026-10-05".into()))
        );
        assert_eq!(
            api(
                "2026-10-02T15:30:00.000",
                Some("2026-10-02T17:00:00.000"),
                Some("Europe/Rome")
            ),
            Some(NotionDate::Range(
                "2026-10-02T15:30+02:00".into(),
                "2026-10-02T17:00+02:00".into()
            ))
        );
        // Basta un estremo che non si legge e l'intervallo resta testo.
        assert_eq!(api("2026-10-02", Some("presto"), None), None);
    }

    #[test]
    fn an_api_value_that_is_not_iso_stays_text() {
        for value in [
            "",
            "presto",
            "2026-02-30",
            "2026-10-02 15:30",
            "2026-10-02T15:30:00.",
            "2026-10-02T25:00:00.000Z",
            "2026-10-02T15:30:61Z",
            "2026-10-02T15:30:00+2",
            "2026-10-02T15:30:00x02:00",
            "2026-10-02T15:30:00 02:00",
            "2026-10-02T15:30:00+02:00:00",
            "2026-10-02T1:30",
            "October 2, 2026",
        ] {
            assert_eq!(api(value, None, None), None, "{value}");
        }
    }

    #[test]
    fn the_end_takes_a_number_when_its_name_is_taken() {
        let names: Vec<String> = ["Periodo", "Periodo fine"].map(String::from).into();
        assert_eq!(end_key(&names, "Periodo"), "Periodo fine 2");
        assert_eq!(end_key(&names, "Altro"), "Altro fine");
        let mut seen: HashSet<String> = HashSet::new();
        seen.insert(resolution_key("Altro fine"));
        assert_eq!(claim_end_key(&names, "Altro", &mut seen), "Altro fine 2");
    }

    #[test]
    fn only_the_long_form_says_the_column_was_a_notion_date() {
        assert!(is_long_form("October 2, 2026"));
        assert!(is_long_form("October 2, 2026 → October 5, 2026"));
        assert!(!is_long_form("2026-10-02"));
        assert!(!is_long_form("presto"));
    }
}
