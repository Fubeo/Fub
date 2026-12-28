//! Quanto può tenere in memoria una Base mentre calcola le sue righe.

use super::bad;
use fub_abi::PluginError;
use fub_format_base::formula::{BaseValue, MAX_TEXT_BYTES, MAX_TEXT_LIST_ITEMS};

/// Un valore letto o calcolato sta nei tetti dei testi, delle liste e degli
/// oggetti, a ogni livello.
pub(super) fn check_intermediate(value: &BaseValue) -> Result<(), PluginError> {
    match value {
        BaseValue::Text(text) if text.len() > MAX_TEXT_BYTES => {
            Err(bad("base: testo oltre il budget"))
        }
        BaseValue::List(items) if items.len() > MAX_TEXT_LIST_ITEMS => {
            Err(bad("base: lista oltre il budget"))
        }
        BaseValue::List(items) => items.iter().try_for_each(check_intermediate),
        BaseValue::Object(fields) if fields.len() > MAX_TEXT_LIST_ITEMS => {
            Err(bad("base: oggetto oltre il budget"))
        }
        BaseValue::Object(fields) => fields.values().try_for_each(check_intermediate),
        _ => Ok(()),
    }
}

/// Quanto tengono insieme i risultati delle formule di una derivazione. La
/// risposta ha già il suo tetto, ma si misura alla fine, e una formula può non
/// essere fra le colonne.
pub(super) const MAX_FORMULA_RESULTS_BYTES: usize = 256 * 1024 * 1024;

/// Ciò che resta di un tetto sui risultati tenuti da parte.
pub(super) struct Held(pub(super) usize);

impl Held {
    pub(super) fn keep<'v>(
        &mut self,
        values: impl IntoIterator<Item = &'v BaseValue>,
    ) -> Result<(), PluginError> {
        for value in values {
            value
                .take_from(&mut self.0)
                .ok_or_else(|| bad("base: risultati delle formule oltre il budget"))?;
        }
        Ok(())
    }
}
