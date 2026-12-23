//! I testi della Scrivania (`dashboard/desk.rs`).

use super::*;

pub(in crate::dashboard) fn strings(language: &str) -> Vec<(&'static str, &'static str)> {
    let it = language == "it";
    let pick = |it_text: &'static str, en_text: &'static str| if it { it_text } else { en_text };
    let mut out = vec![
        (S_TITLE, pick("Scrivania", "Desk")),
        ("desk.tile.pinned", pick("Appuntate", "Pinned")),
        ("desk.tile.recent", pick("Recenti", "Recent")),
        ("desk.tile.tasks", pick("Compiti di oggi", "Today's tasks")),
        ("desk.tile.base", pick("Base", "Base")),
        ("desk.tile.month", pick("Il mese", "This month")),
        (S_EMPTY, pick("La Scrivania è vuota", "The desk is empty")),
        (
            S_EMPTY_DETAIL,
            pick(
                "Rimetti un riquadro con i bottoni qui sotto.",
                "Bring a tile back with the buttons below.",
            ),
        ),
        (S_HIDDEN, pick("Rimetti:", "Bring back:")),
        (S_UP, pick("Sposta su", "Move up")),
        (S_DOWN, pick("Sposta giù", "Move down")),
        (S_HIDE, pick("Togli", "Remove")),
        (S_MORE, pick("e altre {count}", "and {count} more")),
        (S_MORE_ONE, pick("e un'altra", "and one more")),
        (S_TASKS_MORE, pick("e altri {count}", "and {count} more")),
        (S_TASKS_MORE_ONE, pick("e un altro", "and one more")),
        (S_PINNED_NONE, pick("Nessuna nota appuntata", "No pinned notes")),
        (
            S_PINNED_NONE_DETAIL,
            pick(
                "Le note che appunti compaiono qui.",
                "The notes you pin show up here.",
            ),
        ),
        (S_RECENT_NONE, pick("Nessuna nota nel vault", "No notes in the vault")),
        (S_TASKS_NONE, pick("Nessun compito per oggi", "No tasks for today")),
        (
            S_TASKS_UNSERVED,
            pick(
                "I compiti si leggono con la ricerca, che in questo vault è spenta.",
                "Tasks are read through search, which is off in this vault.",
            ),
        ),
        (
            S_TILE_FAILED,
            pick(
                "Questo riquadro non si legge adesso. Si riprova al prossimo cambiamento del vault.",
                "This tile can't be read right now. It is read again at the next change in the vault.",
            ),
        ),
        (
            S_TASKS_FAILED,
            pick(
                "I compiti di oggi non si leggono adesso. Si riprova al prossimo cambiamento del vault.",
                "Today's tasks can't be read right now. They are read again at the next change in the vault.",
            ),
        ),
        (
            S_TASKS_UNREAD,
            pick(
                "Altre {count} note hanno compiti per oggi.",
                "{count} more notes have tasks for today.",
            ),
        ),
        (
            S_TASKS_UNREAD_ONE,
            pick(
                "Un'altra nota ha compiti per oggi.",
                "One more note has tasks for today.",
            ),
        ),
        (S_BASE_CHOOSE, pick("Base da mostrare", "Base to show")),
        (S_BASE_UNSET, pick("Nessuna", "None")),
        (S_BASE_NONE, pick("Nessuna Base scelta", "No Base chosen")),
        (
            S_BASE_NONE_DETAIL,
            pick(
                "Scegli qui sotto quale Base mostrare.",
                "Choose below which Base to show.",
            ),
        ),
        (S_BASE_MISSING, pick("La Base scelta non c'è più", "The chosen Base is gone")),
        (
            S_BASE_MISSING_DETAIL,
            pick(
                "«{name}» è stata spostata o cancellata. Scegline un'altra qui sotto.",
                "“{name}” was moved or deleted. Choose another one below.",
            ),
        ),
        (S_BASE_NO_FILES, pick("Nel vault non c'è nessuna Base", "There is no Base in the vault")),
        (
            S_BASE_NO_FILES_DETAIL,
            pick(
                "Crea una Base: comparirà qui da scegliere.",
                "Create a Base: it will show up here to choose.",
            ),
        ),
        (S_BASE_OPEN, pick("Apri la Base", "Open the Base")),
        (S_SETTINGS_GROUP, pick("Scrivania", "Desk")),
        (S_TILES_SETTING, pick("Riquadri della Scrivania", "Desk tiles")),
        (
            S_TILES_SETTING_DESC,
            pick(
                "I riquadri mostrati, nell'ordine, ognuno col suo nome: `pinned` (Appuntate), `recent` (Recenti), `tasks` (Compiti di oggi), `base` (Base), `month` (Il mese).",
                "The tiles shown, in order, each by its name: `pinned` (Pinned), `recent` (Recent), `tasks` (Today's tasks), `base` (Base), `month` (This month).",
            ),
        ),
        (S_BASE_SETTING, pick("Base della Scrivania", "Desk Base")),
        (
            S_BASE_SETTING_DESC,
            pick(
                "La Base mostrata nel riquadro «Base»: il percorso del suo file (`.base`) nel vault.",
                "The Base shown in the “Base” tile: the path of its file (`.base`) in the vault.",
            ),
        ),
        (S_BAD_COLUMN, pick("Colonna non valida", "Invalid column")),
    ];
    // Il mese col suo anno: la frase intera per lingua, perché l'ordine delle
    // due parti non è lo stesso dappertutto.
    let months_it = [
        "Gennaio {year}",
        "Febbraio {year}",
        "Marzo {year}",
        "Aprile {year}",
        "Maggio {year}",
        "Giugno {year}",
        "Luglio {year}",
        "Agosto {year}",
        "Settembre {year}",
        "Ottobre {year}",
        "Novembre {year}",
        "Dicembre {year}",
    ];
    let months_en = [
        "January {year}",
        "February {year}",
        "March {year}",
        "April {year}",
        "May {year}",
        "June {year}",
        "July {year}",
        "August {year}",
        "September {year}",
        "October {year}",
        "November {year}",
        "December {year}",
    ];
    let weekdays_it = ["lun", "mar", "mer", "gio", "ven", "sab", "dom"];
    let weekdays_en = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    for (i, key) in MONTH_KEYS.iter().enumerate() {
        out.push((key, if it { months_it[i] } else { months_en[i] }));
    }
    for (i, key) in WEEKDAY_KEYS.iter().enumerate() {
        out.push((key, if it { weekdays_it[i] } else { weekdays_en[i] }));
    }
    out
}

pub(super) const MONTH_KEYS: [&str; 12] = [
    "desk.month.1",
    "desk.month.2",
    "desk.month.3",
    "desk.month.4",
    "desk.month.5",
    "desk.month.6",
    "desk.month.7",
    "desk.month.8",
    "desk.month.9",
    "desk.month.10",
    "desk.month.11",
    "desk.month.12",
];
/// Lunedì = 1, come la settimana ISO.
pub(super) const WEEKDAY_KEYS: [&str; 7] = [
    "desk.weekday.1",
    "desk.weekday.2",
    "desk.weekday.3",
    "desk.weekday.4",
    "desk.weekday.5",
    "desk.weekday.6",
    "desk.weekday.7",
];

// ---------------------------------------------------------------------------
// L'ordine
// ---------------------------------------------------------------------------
