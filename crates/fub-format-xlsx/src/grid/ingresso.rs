//! Come ciò che la persona scrive in una cella diventa il suo valore o la sua
//! formula.

use fub_abi::PluginError;
use gridcraft_core::CellRef;
use serde_json::{json, Value as Json};

use crate::commands::Rewrite;
use crate::input::{self, InputError, NewValue};
use crate::nomi_italiani;

use super::{bad, Instance};

/// Da dove arriva l'input di una cella.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Origine {
    /// Lo ha scritto la persona: vale il formato della cella.
    Persona,
    /// Lo riporta la cronologia, già in forma canonica: si rilegge com'è.
    Cronologia,
}

impl Instance {
    /// Se la cella ha il formato Testo (`@`).
    fn is_text_format(&self, sheet: usize, cell: CellRef) -> bool {
        let shown = self.shown();
        let style = shown.sheets[sheet].style_id(cell);
        shown.styles.get(style).num_fmt.as_str() == "@"
    }

    /// Il valore costante di un input della cella: quando lo ha scritto la
    /// persona ([`Origine::Persona`]) con formato Testo (`@`), ogni testo non
    /// vuoto che non cominci con `=` né con `'` resta testo com'è scritto;
    /// dalla cronologia o in ogni altro caso vale [`input::parse`].
    pub(super) fn typed(
        &self,
        sheet: usize,
        cell: CellRef,
        input: &str,
        origine: Origine,
    ) -> Result<NewValue, InputError> {
        if origine == Origine::Persona
            && self.is_text_format(sheet, cell)
            && !input.is_empty()
            && !input.starts_with('=')
            && !input.starts_with('\'')
        {
            return input::text_value(input);
        }
        input::parse(input)
    }

    /// Come `input` entra nella cella: costante secondo `origine`, formula
    /// come nel file.
    pub(super) fn input_value(
        &self,
        sheet: usize,
        cell: CellRef,
        input: &str,
        origine: Origine,
    ) -> Result<Json, PluginError> {
        if input.starts_with('=') {
            let formula = nomi_italiani::formula_del_file(input, self.shown());
            return Ok(Json::String(formula));
        }
        let value = self
            .typed(sheet, cell, input, origine)
            .map_err(|error| match error {
                InputError::Formula => bad("formulas start with `=`"),
                InputError::TooLong => bad("grid cell text is too long"),
            })?;
        Ok(self.input_json(sheet, cell, &value))
    }

    /// Un valore costante come la facciata lo legge senza indovinare: un
    /// testo tiene l'apostrofo, tranne dove la cella è in formato testo e lo
    /// terrebbe come carattere.
    pub(super) fn input_json(&self, sheet: usize, cell: CellRef, value: &NewValue) -> Json {
        match value {
            NewValue::Blank => Json::Null,
            NewValue::Number(number) => json!(number),
            NewValue::Bool(flag) => json!(flag),
            NewValue::Error(error) => json!(error.as_str()),
            NewValue::Text(text) => {
                if self.is_text_format(sheet, cell) {
                    json!(text)
                } else {
                    json!(format!("'{text}"))
                }
            }
        }
    }

    /// L'input di una cella che soltanto l'innesto può salvare, quando la
    /// riscrittura perderebbe qualcosa: niente formule, niente celle che
    /// l'innesto non scrive.
    pub(super) fn check_input(
        &mut self,
        sheet: &str,
        cell: CellRef,
        value: &Json,
    ) -> Result<(), PluginError> {
        let formula = value.as_str().is_some_and(|text| text.starts_with('='));
        let lock = match self.file_index(sheet) {
            Some(file) => self.lock(file, cell),
            None => None,
        };
        if !formula && lock.is_none() {
            return Ok(());
        }
        if let Rewrite::Loses(why) = self.measured().clone() {
            if let Some(lock) = lock {
                return Err(PluginError::PermissionDenied(
                    format!("grid cell is locked ({lock})").into(),
                ));
            }
            return Err(bad(format!(
                "formulas cannot be written to this workbook: {why}"
            )));
        }
        Ok(())
    }
}
