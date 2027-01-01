//! Il valore di una condizione letto nella specie della proprietà che
//! confronta: una data, un numero o un testo.

use fub_abi::model::{DateFormats, PropertyValue};
use fub_format_base::formula::BaseValue;
use serde_json::Value;

use super::date_ms;

/// Il valore di una condizione letto nella specie della proprietà che
/// confronta. Il file `.base` scritto a mano, o da un'altra app, dice spesso
/// `value: "2026-03-01"` o `value: "3000"` fra virgolette: una data ISO si
/// confronta con una data e un numero scritto come testo con un numero,
/// invece di non trovare niente. Solo la forma canonica: la data ISO-8601 e il
/// numero col punto (`3000.5`); la lingua dell'interfaccia la traduce la
/// barra prima di scrivere. Un testo che non si legge resta testo.
pub(super) fn aligned(left: &BaseValue, right: BaseValue) -> BaseValue {
    let BaseValue::Text(text) = &right else {
        return right;
    };
    let text = text.trim();
    let read = match left {
        BaseValue::Date(_) => {
            match PropertyValue::normalize(&Value::String(text.into()), &DateFormats::ISO) {
                PropertyValue::Date(date) => date_ms(date).map(BaseValue::Date),
                _ => None,
            }
        }
        BaseValue::Number(_) => text
            .parse::<f64>()
            .ok()
            .filter(|number| number.is_finite())
            .map(BaseValue::Number),
        _ => None,
    };
    read.unwrap_or(right)
}

/// Uguali, letto il valore della condizione nella specie della proprietà. Un
/// numero o un booleano senza virgolette nel `.base` vale anche per un testo
/// scritto così: «è 3» trova il capitolo `"3"`, non solo il numero.
pub(super) fn same(left: &BaseValue, right: &BaseValue) -> bool {
    match (left, right) {
        (BaseValue::Text(text), BaseValue::Number(_) | BaseValue::Bool(_)) => {
            *text == right.display()
        }
        _ => *left == aligned(left, right.clone()),
    }
}

/// L'elenco ha la voce? Ogni voce si confronta come un valore da solo.
pub(super) fn listed(items: &[BaseValue], wanted: &BaseValue) -> bool {
    items.iter().any(|item| same(item, wanted))
}

/// `contains` come quello della ricerca (`fub_abi::rules::properties`):
/// elenco → appartenenza, testo → sottostringa senza distinguere le
/// maiuscole, anche per un numero («contiene 3» trova «Capitolo 3»), il resto
/// → uguaglianza. Le stesse parole nella barra di ricerca e nel filtro della
/// Base dicono la stessa cosa.
pub(super) fn contains(left: &BaseValue, right: &BaseValue) -> bool {
    match (left, right) {
        (BaseValue::Text(text), BaseValue::Text(_) | BaseValue::Number(_) | BaseValue::Bool(_)) => {
            text.to_lowercase()
                .contains(right.display().to_lowercase().as_str())
        }
        (BaseValue::List(items), wanted) => listed(items, wanted),
        _ => same(left, right),
    }
}
