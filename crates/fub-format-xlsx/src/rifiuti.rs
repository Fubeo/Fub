//! Perché «Vai a», Trova, «Vai a formato speciale» e il nome di un foglio non
//! sono andati: un codice chiuso del provider al posto della prosa inglese di
//! GridCraft.
//!
//! La facciata dice i suoi rifiuti con frasi per chi usa GridCraft
//! («Reference isn't valid.», «We couldn't find what you were looking
//! for: …»), e il vendor non si cambia. Qui, al confine, il rifiuto di questi
//! comandi diventa un codice stabile, in [`PluginError::BadArgs`]: la shell
//! traduce quelli che conosce (come gli avvisi della sorgente,
//! [`fub_abi::GridNotice`]) e non deve mai leggere la prosa di nessuno.
//!
//! Per `edit.goTo` la facciata ha una frase sola per tutto: il perché lo
//! trova il provider rileggendo il riferimento sulla cartella, con le regole
//! della facciata (il foglio davanti al `!`, l'intervallo in A1, poi un nome
//! definito o una tabella). Per Trova e «Vai a formato speciale» conta la
//! specie dell'errore: «niente trovato» è l'unico [`EngineError::Other`] che
//! quei due comandi danno. Sostituisci non rifiuta perché non trova (dice
//! quante celle ha cambiato, anche zero). I test (`tests/rifiuti.rs`) danno
//! i comandi veri della facciata, così un vendor che cambia strada si vede
//! subito.

use fub_abi::{GridCommand, PluginError, MAX_GRID_SHAPE_TEXT_CHARS};
use gridcraft_core::{split_sheet, CellRef, RangeRef};
use gridcraft_engine::EngineError;
use gridcraft_model::Workbook;
use serde_json::Value as Json;

use crate::commands::Facade;

/// Un perché, nel codice che attraversa il confine.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Refusal {
    /// Il testo non si legge come un riferimento: né una cella, né un
    /// intervallo, né un nome.
    Unreadable,
    /// Il foglio davanti al `!` non c'è nella cartella.
    UnknownSheet,
    /// Si legge come un nome, ma la cartella non ha né un nome definito né
    /// una tabella che si chiami così.
    UnknownName,
    /// Ha la forma di una cella, ma esce dal foglio (oltre `XFD1048576`, o
    /// la riga 0).
    OutOfBounds,
    /// Il nome c'è, ma non indica celle (una costante, una formula, un foglio
    /// che non c'è più).
    NotCells,
    /// La cella c'è, ma il foglio è protetto e non lascia selezionarla.
    Protected,
    /// Trova: nessuna cella ha quel testo.
    NothingFound,
    /// «Vai a formato speciale»: nessuna cella di quella specie.
    NoCells,
    /// Il testo della casella nel file è più lungo di quanto se ne legge.
    LongShape,
    /// Il nome dato al foglio è vuoto.
    BlankName,
    /// Il nome dato al foglio supera i 31 caratteri.
    LongName,
    /// Il nome dato al foglio ha un carattere che il formato vieta.
    NameCharacters,
    /// Il nome dato al foglio comincia o finisce con un apostrofo.
    NameApostrophe,
    /// Il nome dato al foglio è riservato (`History`).
    ReservedName,
    /// Un altro foglio si chiama già così.
    TakenName,
}

impl Refusal {
    /// Il codice, nel messaggio di [`PluginError::BadArgs`].
    pub(crate) fn code(self) -> &'static str {
        match self {
            Refusal::Unreadable => "grid.reference.unreadable",
            Refusal::UnknownSheet => "grid.reference.unknown_sheet",
            Refusal::UnknownName => "grid.reference.unknown_name",
            Refusal::OutOfBounds => "grid.reference.out_of_bounds",
            Refusal::NotCells => "grid.reference.not_cells",
            Refusal::Protected => "grid.reference.protected",
            Refusal::NothingFound => "grid.find.nothing_found",
            Refusal::NoCells => "grid.special.no_cells",
            Refusal::LongShape => "grid.shape.too_long",
            Refusal::BlankName => "grid.sheet.name_blank",
            Refusal::LongName => "grid.sheet.name_too_long",
            Refusal::NameCharacters => "grid.sheet.name_characters",
            Refusal::NameApostrophe => "grid.sheet.name_apostrophe",
            Refusal::ReservedName => "grid.sheet.name_reserved",
            Refusal::TakenName => "grid.sheet.name_taken",
        }
    }

    pub(crate) fn error(self) -> PluginError {
        PluginError::BadArgs(self.code().into())
    }
}

/// Il perché del rifiuto `error` del comando `id`, se è uno che il provider
/// sa spiegare. `workbook` è la cartella su cui il comando è stato dato.
pub(crate) fn refusal(
    id: &str,
    params: &Json,
    workbook: &Workbook,
    error: &EngineError,
) -> Option<Refusal> {
    if matches!(
        error,
        EngineError::Internal(..)
            | EngineError::NoDocument
            | EngineError::UnknownCommand(_)
            | EngineError::Disabled(..)
    ) {
        return None;
    }
    let text = |key: &str| params.get(key).and_then(Json::as_str);
    match id {
        "edit.goTo" => {
            let reference = text("reference").or_else(|| text("range"))?;
            Some(go_to(workbook, reference))
        }
        // `what` vuoto è un parametro mancante, e la shell non lo manda.
        "edit.find" if matches!(error, EngineError::Other(_)) => Some(Refusal::NothingFound),
        // L'ultima cella e la zona corrente non cercano: selezionano.
        "edit.goToSpecial"
            if matches!(error, EngineError::Other(_))
                && !matches!(text("kind"), Some("lastCell" | "currentRegion")) =>
        {
            Some(Refusal::NoCells)
        }
        "sheet.rename" => sheet_name(workbook, text("name")?),
        _ => None,
    }
}

/// Che cosa non va nel nome dato a un foglio, con le regole della facciata
/// (`Workbook::check_sheet_name`) e nel loro ordine. `None` se il nome va
/// bene: il rifiuto ha un altro perché.
fn sheet_name(workbook: &Workbook, name: &str) -> Option<Refusal> {
    if name.is_empty() {
        Some(Refusal::BlankName)
    } else if name.chars().count() > 31 {
        Some(Refusal::LongName)
    } else if name.contains([':', '\\', '/', '?', '*', '[', ']']) {
        Some(Refusal::NameCharacters)
    } else if name.starts_with('\'') || name.ends_with('\'') {
        Some(Refusal::NameApostrophe)
    } else if name.eq_ignore_ascii_case("History") {
        Some(Refusal::ReservedName)
    } else {
        workbook.sheet_index(name).map(|_| Refusal::TakenName)
    }
}

/// La facciata, se `command` non riscrive una casella di cui la lettura non dà
/// tutto il testo: se ne perderebbe la fine. Vale per chi scrive adesso: un
/// giornale già dato si rifà com'è.
pub(crate) fn whole_shape<'a>(
    facade: &'a Facade,
    command: &GridCommand,
) -> Result<&'a Facade, PluginError> {
    if command.id != "shape.setText" {
        return Ok(facade);
    }
    let id = serde_json::from_str::<Json>(&command.params)
        .ok()
        .and_then(|params| params.get("id").and_then(Json::as_u64));
    let long = facade
        .sheet_index(&command.sheet)
        .and_then(|index| facade.workbook().sheet(index))
        .into_iter()
        .flat_map(|sheet| &sheet.shapes)
        .any(|shape| {
            Some(u64::from(shape.id)) == id
                && shape.text.chars().nth(MAX_GRID_SHAPE_TEXT_CHARS).is_some()
        });
    if long {
        return Err(Refusal::LongShape.error());
    }
    Ok(facade)
}

/// Perché la facciata non è andata a `reference`, rileggendolo come lei:
/// il foglio davanti all'ultimo `!`, poi un intervallo in A1, poi un nome
/// definito o una tabella col testo intero.
pub(crate) fn go_to(workbook: &Workbook, reference: &str) -> Refusal {
    let reference = reference.trim();
    let (sheet, body) = split_sheet(reference);
    let body = body.trim();
    let target = match &sheet {
        Some(name) if name.trim().is_empty() => return Refusal::Unreadable,
        Some(name) => match workbook.sheet_index(name) {
            Some(index) => index,
            None => return Refusal::UnknownSheet,
        },
        None => workbook.active_sheet,
    };
    if body.is_empty() {
        return Refusal::Unreadable;
    }
    if RangeRef::parse(body).is_some() {
        // Il riferimento è giusto e il foglio c'è: la facciata rifiuta
        // soltanto una cella che il foglio protetto non lascia scegliere.
        return protected_or(workbook, target, Refusal::Unreadable);
    }
    if a1_shaped(body) {
        return Refusal::OutOfBounds;
    }
    if sheet.is_none() {
        if let Some(name) = workbook.name(body, target) {
            return name_target(workbook, &name.formula).map_or(Refusal::NotCells, |index| {
                protected_or(workbook, index, Refusal::NotCells)
            });
        }
        if let Some((index, _)) = workbook.table(body) {
            return protected_or(workbook, index, Refusal::NotCells);
        }
    }
    if name_shaped(body) {
        Refusal::UnknownName
    } else {
        Refusal::Unreadable
    }
}

/// [`Refusal::Protected`] se il foglio `index` è protetto, se no `otherwise`.
fn protected_or(workbook: &Workbook, index: usize, otherwise: Refusal) -> Refusal {
    match workbook.sheet(index) {
        Some(sheet) if sheet.protection.is_some() => Refusal::Protected,
        _ => otherwise,
    }
}

/// Il foglio che la formula di un nome indica, se indica un intervallo di
/// un foglio che c'è.
fn name_target(workbook: &Workbook, formula: &str) -> Option<usize> {
    let formula = formula.trim().trim_start_matches('=').replace('$', "");
    let (sheet, body) = split_sheet(&formula);
    RangeRef::parse(body)?;
    match sheet {
        Some(name) => workbook.sheet_index(&name),
        None => Some(workbook.active_sheet),
    }
}

/// Ha la forma di un riferimento in A1 (`B7`, `B2:C5`, `A:C`, `3:5`, con i
/// `$`), anche se esce dal foglio: chi lo scrive voleva una cella.
fn a1_shaped(text: &str) -> bool {
    #[derive(PartialEq)]
    enum Shape {
        Cell,
        Column,
        Row,
    }
    fn shape(part: &str) -> Option<Shape> {
        let part = part.strip_prefix('$').unwrap_or(part);
        let letters = part.bytes().take_while(u8::is_ascii_alphabetic).count();
        let rest = &part[letters..];
        let rest = rest.strip_prefix('$').unwrap_or(rest);
        let digits = !rest.is_empty() && rest.bytes().all(|b| b.is_ascii_digit());
        match (letters, digits) {
            (1..=3, true) => Some(Shape::Cell),
            (1..=3, false) if rest.is_empty() && !part.ends_with('$') => Some(Shape::Column),
            (0, true) if !part.starts_with('$') => Some(Shape::Row),
            _ => None,
        }
    }
    match text.split_once(':') {
        Some((start, end)) => match (shape(start), shape(end)) {
            (Some(a), Some(b)) => a == b,
            _ => false,
        },
        // Una colonna sola («AB») è un nome, come in Excel.
        None => shape(text) == Some(Shape::Cell),
    }
}

/// Si legge come un nome definito: comincia con una lettera, `_` o `\`, e
/// ha soltanto lettere, cifre, `_`, `.` e `\`.
fn name_shaped(text: &str) -> bool {
    let mut chars = text.chars();
    let Some(first) = chars.next() else {
        return false;
    };
    (first.is_alphabetic() || first == '_' || first == '\\')
        && chars.all(|c| c.is_alphanumeric() || matches!(c, '_' | '.' | '\\'))
        && CellRef::parse(text).is_none()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn la_forma_di_una_cella_si_riconosce_anche_fuori_dal_foglio() {
        for text in [
            "XFE1",
            "A0",
            "A1048577",
            "$ZZZ$9",
            "A1:XFE3",
            "1:1048577",
            "A:XFE",
        ] {
            assert!(a1_shaped(text), "{text}");
        }
        for text in ["Totale", "ABCD1", "AB", "A1:3", "B2:", "1A", "A$"] {
            assert!(!a1_shaped(text), "{text}");
        }
    }

    #[test]
    fn la_forma_di_un_nome_segue_excel() {
        assert!(name_shaped("Totale_2025"));
        assert!(name_shaped("_privato"));
        assert!(name_shaped("Città.nord"));
        assert!(!name_shaped("Due parole"));
        assert!(!name_shaped("2025"));
        assert!(!name_shaped("B7"));
        assert!(!name_shaped("A1:B2"));
    }
}
