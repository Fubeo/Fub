//! Il confronto di un filtro con una data: quando lo è, e come si legge come
//! data il valore della nota (IMP-511).

use fub_abi::model::{DateFormats, PropertyDate, PropertyValue};
use fub_format_base::formula::BaseValue;
use fub_format_base::model::FilterOp;
use serde_json::Value;

use super::date_ms;

/// La condizione confronta con una data? Gli operatori di uguaglianza e
/// d'ordine, col valore del filtro che si legge come data ISO-8601.
pub(super) fn compares_dates(op: &FilterOp, right: &BaseValue) -> bool {
    let BaseValue::Text(text) = right else {
        return false;
    };
    matches!(
        op,
        FilterOp::Is
            | FilterOp::IsNot
            | FilterOp::GreaterThan
            | FilterOp::GreaterThanOrEqual
            | FilterOp::LessThan
            | FilterOp::LessThanOrEqual
    ) && matches!(
        PropertyValue::normalize(&Value::String(text.trim().into()), &DateFormats::ISO),
        PropertyValue::Date(_)
    )
}
/// Un testo della nota che si legge come data ISO-8601, come la data che dice:
/// il giorno quando il filtro dice un giorno (`bare`), l'istante altrimenti.
/// Solo l'ISO, come per il valore del filtro (`aligned`): «October 2, 2026»
/// resta un testo, perché Fub non indovina le date scritte a parole.
pub(super) fn text_date(text: &str, bare: bool) -> Option<BaseValue> {
    match PropertyValue::normalize(&Value::String(text.trim().into()), &DateFormats::ISO) {
        PropertyValue::Date(date) if bare => date_ms(PropertyDate { time: None, ..date }),
        PropertyValue::Date(date) => date_ms(date),
        _ => None,
    }
    .map(BaseValue::Date)
}
/// Il valore di una condizione è una data senza orario (`2026-03-18`)?
pub(super) fn bare_date(value: &BaseValue) -> bool {
    let BaseValue::Text(text) = value else {
        return false;
    };
    matches!(
        PropertyValue::normalize(&Value::String(text.trim().into()), &DateFormats::ISO),
        PropertyValue::Date(PropertyDate { time: None, .. })
    )
}
