//! Il **locale**: chi è l'utente che legge, e in che fuso vive (§12.3).
//!
//! # Perché è una capacità e non una costante
//!
//! Il versioning ha trovato l'argomento giusto per l'orologio
//! ([`HostEnv::now_unix_millis`](crate::traits::HostEnv::now_unix_millis)):
//! sotto sandbox un componente non ha accesso al tempo di sistema, e uno che
//! chiamasse `SystemTime::now` per conto proprio sarebbe non testabile e, sotto
//! WASI, non funzionante. Lo stesso argomento, non applicato, lasciava fuori il
//! resto di ciò che serve per **mostrare** quel tempo a qualcuno: in che fuso è,
//! con che calendario, in che lingua.
//!
//! Un `now_unix_millis` senza queste tre cose sa dire *quando* è successo e non
//! sa dirlo a nessuno. Il calendario (10.4: «first day of week», «regional
//! holidays», «workweek localization»), le note periodiche (8.3), i promemoria
//! ricorrenti (10.5, 10.1) e la ricerca per date relative (9.1) hanno tutti
//! bisogno del fuso e del calendario **dell'utente**, che un componente non può
//! dedurre e che un plugin non deve indovinare.
//!
//! # Chi lo sa davvero
//!
//! Lo sa la **shell**, e non il kernel. La webview porta un ICU intero: la
//! lingua preferita, il nome IANA del fuso, l'offset di adesso e il primo giorno
//! della settimana sono quattro righe di `Intl`. Il lato Rust, per rispondere
//! alla stessa domanda, avrebbe bisogno di un database dei fusi orari — cioè di
//! una dipendenza che il kernel non porta — e risponderebbe *peggio*.
//!
//! Quindi il locale segue la strada del contesto di sessione
//! ([decisione 0007](../../../docs/decisions/README.md)): lo
//! **pubblica la shell**, il kernel lo custodisce senza derivarlo, e chi sta
//! dentro il confine lo **chiede** con
//! [`HostEnv::user_locale`](crate::traits::HostEnv::user_locale).
//! Come `active_context`, non ha un gemello che scrive nell'`HostApi`: in che
//! lingua leggo non è una capacità da concedere a un plugin.
//!
//! # E chi lo decide
//!
//! Sopra ciò che la shell riporta stanno le **impostazioni** (§11.1): `locale.*`
//! è un pugno di chiavi di livello macchina, e una chiave vuota vuol dire
//! *«come il sistema»*. È la precedenza della
//! [decisione 0036](../../../docs/decisions/0192-impostazioni-locale-e-temi.md)
//! applicata a un fatto invece che a una preferenza: vault → macchina → ciò che
//! la shell riporta → [`Locale::default`]. Un utente italiano su un sistema
//! inglese non deve cambiare il sistema per cambiare Fub.
//!
//! # Cosa questo record NON promette
//!
//! **Non è un database dei fusi orari.** [`Locale::utc_offset_minutes`] è
//! l'offset di *adesso*, e vale per *adesso*: applicarlo a una data di sei mesi
//! fa dà l'ora sbagliata di un'ora in mezzo mondo, perché fra allora e adesso
//! c'è passata l'ora legale. Chi formatta l'istante corrente — che è il caso di
//! quasi tutto — usa l'offset ed è a posto; chi deve fare aritmetica su date
//! passate o future usa [`Locale::timezone`], che è il nome IANA, e si porta
//! dietro le regole. La distinzione è scritta qui perché un offset presentato
//! come «il fuso» è la promessa vera a metà del quinto giro: funziona per sei
//! mesi l'anno.

use serde::{Deserialize, Serialize};

/// Il primo giorno della settimana, per chi disegna un calendario.
///
/// Non si deriva dalla lingua: `en-US` comincia di domenica e `en-GB` di lunedì,
/// e in mezzo ci sono paesi che cominciano di sabato. È un dato suo.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Weekday {
    /// Il default, ed è quello di ISO 8601.
    #[default]
    Monday,
    Tuesday,
    Wednesday,
    Thursday,
    Friday,
    Saturday,
    Sunday,
}

impl Weekday {
    /// L'ordinale ISO 8601: lunedì = 1, domenica = 7.
    pub fn iso(self) -> u8 {
        match self {
            Weekday::Monday => 1,
            Weekday::Tuesday => 2,
            Weekday::Wednesday => 3,
            Weekday::Thursday => 4,
            Weekday::Friday => 5,
            Weekday::Saturday => 6,
            Weekday::Sunday => 7,
        }
    }

    /// Dall'ordinale ISO 8601. Fuori da `1..=7` è `None`: un giorno della
    /// settimana numero 9 non è un giorno da correggere in silenzio.
    pub fn from_iso(n: u8) -> Option<Weekday> {
        Some(match n {
            1 => Weekday::Monday,
            2 => Weekday::Tuesday,
            3 => Weekday::Wednesday,
            4 => Weekday::Thursday,
            5 => Weekday::Friday,
            6 => Weekday::Saturday,
            7 => Weekday::Sunday,
            _ => return None,
        })
    }
}

/// Orologio a 12 o a 24 ore.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HourCycle {
    /// `14:30`. Il default, ed è quello di ISO 8601.
    #[default]
    H23,
    /// `2:30 PM`.
    H12,
}

/// Chi legge, e da dove: la lingua, il fuso, il calendario.
///
/// Un record solo e non quattro capacità separate, perché è **una** risposta:
/// chi la chiede la chiede tutta — formattare una data vuole il fuso *e* la
/// lingua *e* l'orologio — e quattro chiamate darebbero quattro istantanee che
/// possono venire da momenti diversi. È lo stesso argomento di
/// [`SettingEntry`](crate::settings::SettingEntry), che tiene insieme schema,
/// valore e provenienza per non farli riconciliare a chi disegna.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Locale {
    /// Il tag BCP-47 della lingua: `it-IT`, `en-US`, `de`.
    ///
    /// È l'unico campo con cui si sceglie una traduzione, e la scelta scende di
    /// specificità: `it-IT` → `it` → la lingua di default del catalogo → la
    /// chiave. Vedi [`Locale::language_base`].
    pub language: String,
    /// Il nome IANA del fuso: `Europe/Rome`. Vuoto = nessuno l'ha detto.
    ///
    /// È il campo per chi fa **aritmetica** su date che non sono adesso: porta
    /// con sé le regole dell'ora legale, che l'offset non ha. Chi lo usa si
    /// porta il database; chi non ce l'ha usa
    /// [`utc_offset_minutes`](Locale::utc_offset_minutes) e sa cosa sta
    /// approssimando.
    pub timezone: String,
    /// Minuti da aggiungere a UTC per ottenere l'ora locale **adesso**:
    /// `Europe/Rome` d'inverno è `60`, d'estate `120`; `America/New_York`
    /// d'inverno è `-300`.
    ///
    /// Minuti e non ore perché ci sono fusi a mezz'ora (`Asia/Kolkata`, `+330`)
    /// e a quarantacinque minuti (`Asia/Kathmandu`, `+345`): un campo in ore
    /// avrebbe reso inesprimibile il fuso di un miliardo e mezzo di persone.
    pub utc_offset_minutes: i16,
    pub first_day_of_week: Weekday,
    pub hour_cycle: HourCycle,
}

/// Il tag BCP-47 di *lingua non determinata*. È il default di
/// [`Locale::language`], e non è una scelta di comodo: `und` è ciò che lo
/// standard dice quando nessuno ha detto niente, mentre un default `it-IT`
/// avrebbe cablato un paese dentro il contratto — e chi lo riceve non saprebbe
/// distinguere «l'utente ha scelto l'italiano» da «nessuno ha ancora parlato».
pub const UNDETERMINED: &str = "und";

impl Default for Locale {
    /// Il locale di chi non ha ancora sentito nessuno: lingua indeterminata,
    /// UTC, e il resto come lo dice ISO 8601.
    ///
    /// È ciò che riceve un host senza shell — la CLI (27.1), un test, un job che
    /// gira prima che la finestra si sia aperta — ed è **deterministico** di
    /// proposito: è la stessa ragione per cui l'orologio è una capacità e non
    /// una chiamata di sistema.
    fn default() -> Self {
        Locale {
            language: UNDETERMINED.to_string(),
            timezone: String::new(),
            utc_offset_minutes: 0,
            first_day_of_week: Weekday::default(),
            hour_cycle: HourCycle::default(),
        }
    }
}

impl Locale {
    /// La sola lingua, senza regione: `it` da `it-IT`, `it` da `it`.
    ///
    /// È il secondo passo della ricerca di una traduzione: un catalogo che
    /// dichiara `it` deve servire anche chi chiede `it-CH`, o ogni catalogo
    /// dovrebbe elencare tutte le regioni per essere utile a una.
    pub fn language_base(&self) -> &str {
        self.language
            .split(['-', '_'])
            .next()
            .unwrap_or(&self.language)
    }

    /// Qualcuno ha detto in che lingua legge?
    ///
    /// `false` quando il campo è vuoto o vale [`UNDETERMINED`]: chi risolve una
    /// traduzione, in quel caso, va dritto alla lingua di default del catalogo
    /// invece di cercare un catalogo `und` che nessuno scriverà mai.
    pub fn has_language(&self) -> bool {
        !self.language.is_empty() && self.language != UNDETERMINED
    }

    /// Millisecondi UTC → millisecondi **civili**, cioè l'istante come lo legge
    /// un orologio da parete dell'utente.
    ///
    /// Vale per adesso e per le sue vicinanze, con l'avvertenza del doc del
    /// modulo: l'offset è quello di oggi, non quello che c'era alla data che si
    /// sta convertendo.
    pub fn to_civil_millis(&self, utc_millis: u64) -> i64 {
        utc_millis as i64 + self.utc_offset_minutes as i64 * 60_000
    }

    /// L'istante come lo legge un orologio da parete dell'utente:
    /// `2026-07-28 14:30`, o `2026-07-28 2:30 PM` con
    /// [`HourCycle::H12`](crate::locale::HourCycle::H12); `28/07/2026 14:30`
    /// per chi legge in italiano.
    ///
    /// È la sola formattazione **davvero dipendente dal locale** che il
    /// contratto sa fare a M2, ed esiste per rendere concreto l'argomento con
    /// cui gli argomenti di un [`Message`](crate::text::Message) sono tipizzati:
    /// un provider che avesse formattato la data per conto proprio avrebbe
    /// scritto UTC a un utente che vive altrove, e nessuno a valle avrebbe più
    /// potuto correggerlo. Qui l'offset e l'orologio arrivano da chi li conosce.
    ///
    /// **Cosa non promette:** `AM`/`PM` non sono tradotti, e l'ordine dei campi
    /// è ISO 8601 per ogni lingua che `day_first` non nomina. Sono i due
    /// pezzi che vogliono una tabella CLDR, e la tabella intera non c'è: c'è
    /// la sua prima riga, l'italiano (UX-030: «Cestinata il 2026-11-18» in
    /// un'interfaccia italiana), che scrive il giorno prima in ogni regione.
    /// Una lingua il cui ordine cambia con la regione (l'inglese: `11/18` negli
    /// Stati Uniti, `18/11` nel Regno Unito) resta ISO, che è sbagliato al più
    /// in modo dichiarato. La forma del tipo è congelata, il formattatore no.
    pub fn format_timestamp(&self, utc_millis: u64) -> String {
        let civil = self.to_civil_millis(utc_millis);
        // Divisione euclidea: un istante prima del 1970 (o un offset negativo
        // applicato all'epoca) ha millisecondi negativi, e il troncamento verso
        // lo zero darebbe l'ora sbagliata e il giorno dopo.
        let days = civil.div_euclid(86_400_000);
        let in_day = civil.rem_euclid(86_400_000);
        let (y, m, d) = civil_from_days(days);
        let (hh, mm) = ((in_day / 3_600_000) as u64, (in_day % 3_600_000) / 60_000);
        let date = if day_first(self.language_base()) {
            format!("{d:02}/{m:02}/{y:04}")
        } else {
            format!("{y:04}-{m:02}-{d:02}")
        };
        match self.hour_cycle {
            HourCycle::H23 => format!("{date} {hh:02}:{mm:02}"),
            HourCycle::H12 => {
                let suffix = if hh < 12 { "AM" } else { "PM" };
                let h12 = match hh % 12 {
                    0 => 12,
                    h => h,
                };
                format!("{date} {h12}:{mm:02} {suffix}")
            }
        }
    }
}

/// Le lingue che scrivono la data `giorno/mese/anno` **in ogni regione**: la
/// riga della tabella CLDR che [`Locale::format_timestamp`] conosce. Prende la
/// lingua senza regione, in minuscolo come la scrive la forma canonica di BCP 47
/// (RFC 5646 §2.1.1), che è quella che la shell e il kernel passano: un `IT`
/// maiuscolo resta su ISO 8601, che non si legge mai al contrario.
///
/// Ci sta solo una lingua il cui ordine non dipende dal paese: è ciò che
/// tiene vera la promessa «sbagliato al più in modo dichiarato» del
/// formattatore. Una riga nuova si aggiunge qui, col suo test.
fn day_first(language_base: &str) -> bool {
    language_base == "it"
}

/// Data civile (anno, mese, giorno) dai giorni trascorsi dall'epoca UNIX.
///
/// È l'algoritmo `civil_from_days` di Howard Hinnant: calendario gregoriano
/// proiettato all'indietro, esatto su tutto l'intervallo esprimibile. L'idea è
/// spostare l'inizio dell'anno a marzo, così i giorni bisestili cadono in fondo
/// e l'aritmetica del mese diventa lineare.
///
/// Sta nel contratto e non nel kernel — dov'era, privata, al servizio dei nomi
/// del cestino — perché adesso ha due clienti e uno dei due è dentro il confine:
/// [`Locale::format_timestamp`] è ciò che rende leggibile un
/// [`ArgValue::Timestamp`](crate::text::ArgValue::Timestamp), e nessun host può
/// prestare al contratto un pezzo di sé.
pub fn civil_from_days(days: i64) -> (i64, u64, u64) {
    // Origine spostata al 2000-03-01, primo giorno di un'era di 400 anni.
    let z = days + 719_468;
    let was = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - was * 146_097) as u64; // giorno nell'era, [0, 146096]
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365; // [0, 399]
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100); // giorno nell'anno di marzo
    let mp = (5 * doy + 2) / 153; // mese con marzo = 0
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe as i64 + was * 400;
    (if m <= 2 { y + 1 } else { y }, m, d)
}

/// I giorni di un mese del calendario gregoriano (mese 1–12; un mese fuori
/// misura vale 31).
pub fn days_in_month(year: i64, month: u64) -> u64 {
    match month {
        2 if (year % 4 == 0 && year % 100 != 0) || year % 400 == 0 => 29,
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        _ => 31,
    }
}

/// Giorni dall'epoca UNIX di una data civile: l'inversa di
/// [`civil_from_days`], con lo stesso algoritmo di Hinnant. Mese e giorno
/// fuori misura si fermano al bordo (1–12, 1–31): chi vuole sapere se un
/// giorno esiste lo chiede prima a [`days_in_month`].
pub fn days_from_civil(year: i64, month: u64, day: u64) -> i64 {
    let m = month.clamp(1, 12) as i64;
    let d = day.clamp(1, 31) as i64;
    let y = year - if m <= 2 { 1 } else { 0 };
    let was = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - was * 400;
    let doy = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    was * 146_097 + doe - 719_468
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn civil_days_go_there_and_back() {
        for day in [-719_468, -1, 0, 59, 10_000, 20_745, 2_932_896] {
            let (y, m, d) = civil_from_days(day);
            assert!(d <= days_in_month(y, m), "{y}-{m}-{d}");
            assert_eq!(days_from_civil(y, m, d), day);
        }
        assert_eq!(days_from_civil(2026, 10, 19), 20_745);
        assert_eq!(days_in_month(2028, 2), 29);
        assert_eq!(days_in_month(2100, 2), 28);
        assert_eq!(days_in_month(2000, 2), 29);
    }

    #[test]
    fn the_default_names_no_country() {
        let d = Locale::default();
        assert_eq!(d.language, "und");
        assert!(!d.has_language());
        assert_eq!(d.utc_offset_minutes, 0);
        assert_eq!(d.first_day_of_week, Weekday::Monday);
        assert_eq!(d.hour_cycle, HourCycle::H23);
    }

    #[test]
    fn a_regional_tag_falls_back_to_its_language() {
        let the = Locale {
            language: "it-CH".into(),
            ..Locale::default()
        };
        assert_eq!(the.language_base(), "it");
        assert!(the.has_language());
        // La forma con l'underscore arriva da chi legge `LANG=it_IT.UTF-8`.
        let the = Locale {
            language: "it_IT".into(),
            ..Locale::default()
        };
        assert_eq!(the.language_base(), "it");
    }

    /// I fusi a mezz'ora e a tre quarti d'ora esistono, e il campo li regge.
    #[test]
    fn half_hour_zones_are_expressible() {
        let kathmandu = Locale {
            utc_offset_minutes: 345,
            ..Locale::default()
        };
        assert_eq!(kathmandu.to_civil_millis(0), 345 * 60_000);
        let honolulu = Locale {
            utc_offset_minutes: -600,
            ..Locale::default()
        };
        assert_eq!(honolulu.to_civil_millis(0), -600 * 60_000);
    }

    /// L'unica formattazione che dipende davvero da chi guarda: lo stesso
    /// istante, tre locali, tre stringhe.
    #[test]
    fn the_same_instant_reads_differently_to_different_people() {
        // 2026-07-28T12:30:00Z
        let instant = 1_785_241_800_000;
        let utc = Locale::default();
        assert_eq!(utc.format_timestamp(instant), "2026-07-28 12:30");

        let roma = Locale {
            utc_offset_minutes: 120,
            ..Locale::default()
        };
        assert_eq!(roma.format_timestamp(instant), "2026-07-28 14:30");

        let new_york = Locale {
            utc_offset_minutes: -240,
            hour_cycle: HourCycle::H12,
            ..Locale::default()
        };
        assert_eq!(new_york.format_timestamp(instant), "2026-07-28 8:30 AM");
    }

    /// UX-030: chi legge in italiano legge il giorno prima del mese, in ogni
    /// regione e con tutti e due gli orologi; chi legge in una lingua che la
    /// tabella non nomina resta su ISO 8601.
    #[test]
    fn italian_reads_the_day_first() {
        // 2026-11-18T13:27:00Z, a Roma 14:27.
        let instant = 1_795_008_420_000;
        let roma = Locale {
            language: "it".into(),
            utc_offset_minutes: 60,
            ..Locale::default()
        };
        assert_eq!(roma.format_timestamp(instant), "18/11/2026 14:27");
        let lugano = Locale {
            language: "it-CH".into(),
            ..roma.clone()
        };
        assert_eq!(lugano.format_timestamp(instant), "18/11/2026 14:27");
        let twelve = Locale {
            hour_cycle: HourCycle::H12,
            ..roma.clone()
        };
        assert_eq!(twelve.format_timestamp(instant), "18/11/2026 2:27 PM");
        let english = Locale {
            language: "en-US".into(),
            ..roma
        };
        assert_eq!(english.format_timestamp(instant), "2026-11-18 14:27");
        assert!(day_first("it"));
        assert!(!day_first("en"));
        assert!(!day_first("und"));
    }

    /// Mezzogiorno e mezzanotte sono i due casi in cui un orologio a 12 ore
    /// sbaglia, se chi lo scrive fa `hh % 12` e non ci ripensa.
    #[test]
    fn twelve_hour_clocks_have_no_hour_zero() {
        let the = Locale {
            hour_cycle: HourCycle::H12,
            ..Locale::default()
        };
        assert_eq!(the.format_timestamp(0), "1970-01-01 12:00 AM");
        assert_eq!(the.format_timestamp(12 * 3_600_000), "1970-01-01 12:00 PM");
        assert_eq!(the.format_timestamp(13 * 3_600_000), "1970-01-01 1:00 PM");
    }

    /// Un offset negativo applicato all'epoca porta i millisecondi civili sotto
    /// zero: col troncamento verso lo zero il giorno sarebbe quello dopo e
    /// l'ora sarebbe negativa.
    #[test]
    fn the_day_before_the_epoch_is_the_day_before() {
        let honolulu = Locale {
            utc_offset_minutes: -600,
            ..Locale::default()
        };
        assert_eq!(honolulu.format_timestamp(0), "1969-12-31 14:00");
    }

    #[test]
    fn iso_weekdays_round_trip() {
        for n in 1..=7u8 {
            assert_eq!(Weekday::from_iso(n).unwrap().iso(), n);
        }
        assert_eq!(Weekday::from_iso(0), None);
        assert_eq!(Weekday::from_iso(8), None);
    }

    /// La resa JSON è quella che attraversa l'IPC e che il mirror TS dichiara.
    #[test]
    fn the_wire_shape_is_the_declared_one() {
        let json = serde_json::to_value(Locale::default()).unwrap();
        assert_eq!(json["language"], "und");
        assert_eq!(json["utc_offset_minutes"], 0);
        assert_eq!(json["first_day_of_week"], "monday");
        assert_eq!(json["hour_cycle"], "h23");
    }
}
