//! Comandi composti di sola lettura sulla sessione grid (`fub.part` e
//! `fub.sheetTabs`, Piano 7 T40): rispondono senza aprire la facciata né
//! portare la sessione nella modalità a comandi.

use fub_abi::{
    GridCommand, GridCommandOutcome, GridCommit, GridInvalidation, PluginError,
};
use serde_json::{json, Value as Json};

use crate::commands;

use super::{bad, text_diff, Instance};

impl Instance {
    /// Smista i comandi composti di sola lettura serviti senza transazione.
    pub(super) fn read_composed(
        &mut self,
        command: &GridCommand,
    ) -> Result<GridCommandOutcome, PluginError> {
        match command.id.as_str() {
            commands::PART => self.part(command),
            commands::SHEET_TABS => self.sheet_tabs(),
            other => Err(bad(format!("unknown read-only composed command: {other}"))),
        }
    }

    /// [`commands::PART`]: dove sta la parte `part` della cartella mostrata
    /// ([`crate::parts`]), o le parti che ci sono. Legge soltanto: niente
    /// facciata nuova, niente modalità a comandi, il giornale com'è.
    fn part(&mut self, command: &GridCommand) -> Result<GridCommandOutcome, PluginError> {
        let params: Json = serde_json::from_str(&command.params)
            .map_err(|_| bad("grid command parameters are not JSON"))?;
        let text = match params.get("part") {
            None | Some(Json::Null) => "",
            Some(Json::String(text)) => text.as_str(),
            Some(_) => return Err(bad(format!("{}: `part` is not text", commands::PART))),
        };
        let result = crate::parts::answer(self.shown(), text, |index| {
            self.sheets.get(index).map(|info| info.id.clone())
        });
        Ok(self.readonly_outcome(result))
    }

    /// [`commands::SHEET_TABS`]: i colori delle linguette dei fogli mostrati
    /// (`{ sheets: [{ id, color: "#RRGGBB" | null }] }`). Legge soltanto.
    fn sheet_tabs(&mut self) -> Result<GridCommandOutcome, PluginError> {
        let workbook = self.shown();
        let theme = &workbook.theme;
        let tabs: Vec<Json> = self
            .sheets
            .iter()
            .enumerate()
            .filter_map(|(index, info)| {
                let sheet = workbook.sheets.get(index)?;
                let color = sheet.tab_color.as_ref().and_then(|c| c.hex(theme));
                Some(json!({ "id": info.id, "color": color }))
            })
            .collect();
        Ok(self.readonly_outcome(json!({ "sheets": tabs })))
    }

    fn readonly_outcome(&mut self, result: Json) -> GridCommandOutcome {
        let journal = self.journal.to_text();
        let selection = self.selection();
        let (sheets, hidden) = self.sheet_list();
        let commands = self.catalog(&selection);
        GridCommandOutcome {
            commit: GridCommit {
                revision: self.revision.clone(),
                edit: text_diff(&journal, &journal),
                invalidation: GridInvalidation::Cells(Vec::new()),
            },
            sheets,
            hidden,
            selection,
            result: Some(result.to_string()),
            dialog: None,
            commands,
            book: self.book(),
        }
    }
}
