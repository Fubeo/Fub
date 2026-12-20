//! Comandi composti di sola lettura sulla sessione grid (`fub.part`,
//! `fub.sheetTabs`, `fub.filterState` e `fub.comments`, Piano 7 T40/T46/T48;
//! i riquadri del foglio stanno in `riquadri.rs`): rispondono senza
//! aprire la facciata né portare la sessione nella modalità a comandi.

use std::collections::{BTreeMap, BTreeSet};

use fub_abi::{GridCommand, GridCommandOutcome, GridCommit, GridInvalidation, PluginError};
use gridcraft_core::{col_to_letters, letters_to_col, CellRef, Value};
use gridcraft_engine::{cf::CfCache, cmd::data::filter_values, display::cell_text};
use serde_json::{json, Value as Json};

use crate::commands;

use super::{bad, text_diff, Instance};

const MAX_FILTER_SCAN_ROWS: u32 = 1_000_000;

impl Instance {
    /// Smista i comandi composti di sola lettura serviti senza transazione.
    pub(super) fn read_composed(
        &mut self,
        command: &GridCommand,
    ) -> Result<GridCommandOutcome, PluginError> {
        match command.id.as_str() {
            commands::PART => self.part(command),
            commands::SHEET_TABS => self.sheet_tabs(),
            commands::FILTER_STATE => self.filter_state(command),
            commands::COMMENTS => self.comments(),
            commands::CELL_SIDE => self.cell_side(command),
            commands::BOOK_FACTS => self.book_facts(command),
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

    /// [`commands::FILTER_STATE`]: stato del filtro automatico del foglio attivo
    /// (`{ range, active, rows, column? }`). Legge soltanto, senza aprire la facciata.
    fn filter_state(&mut self, command: &GridCommand) -> Result<GridCommandOutcome, PluginError> {
        let params: Json = serde_json::from_str(&command.params)
            .map_err(|_| bad("grid command parameters are not JSON"))?;
        let column_param = match params.get("column") {
            None | Some(Json::Null) => None,
            Some(Json::String(s)) => Some(s.as_str()),
            Some(_) => {
                return Err(bad(format!(
                    "{}: `column` is not text",
                    commands::FILTER_STATE
                )))
            }
        };

        let workbook = self.shown();
        let sheet_idx = workbook.active_sheet;
        let Some(sheet) = workbook.sheet(sheet_idx) else {
            return Ok(self.readonly_outcome(json!({
                "range": Json::Null,
                "active": [],
                "rows": Json::Null,
            })));
        };
        let Some(af) = &sheet.autofilter else {
            return Ok(self.readonly_outcome(json!({
                "range": Json::Null,
                "active": [],
                "rows": Json::Null,
            })));
        };

        let active_cols: BTreeSet<u32> = af
            .criteria
            .iter()
            .map(|(off, _)| af.range.start.col.saturating_add(*off))
            .collect();
        let active: Vec<String> = active_cols.into_iter().map(col_to_letters).collect();

        let data_start = af.range.start.row.saturating_add(1);
        let data_end = af
            .range
            .end
            .row
            .min(af.range.start.row.saturating_add(MAX_FILTER_SCAN_ROWS));
        let total = af.range.end.row.saturating_sub(af.range.start.row);
        let shown = if data_start <= data_end {
            (data_start..=data_end)
                .filter(|&row| !sheet.is_row_hidden(row))
                .count() as u32
        } else {
            0
        };

        let mut payload = json!({
            "range": af.range.to_string(),
            "active": active,
            "rows": { "shown": shown, "total": total },
        });

        if let Some(col_str) = column_param {
            let col = letters_to_col(col_str.trim()).ok_or_else(|| {
                bad(format!(
                    "{}: invalid column `{col_str}`",
                    commands::FILTER_STATE
                ))
            })?;
            if col < af.range.start.col || col > af.range.end.col {
                return Err(bad(format!(
                    "{}: column `{col_str}` is outside filter range {}",
                    commands::FILTER_STATE,
                    af.range
                )));
            }
            let header = cell_text(workbook, sheet, CellRef::new(af.range.start.row, col));
            let mut counts: BTreeMap<String, u32> = BTreeMap::new();
            let mut blank_count: u32 = 0;
            let mut non_blank_total: u32 = 0;
            let mut all_numeric = true;

            if data_start <= data_end {
                for row in data_start..=data_end {
                    let c = CellRef::new(row, col);
                    let v = sheet.value(c);
                    let is_blank = v.is_empty() || matches!(v, Value::Text(ref t) if t.is_empty());
                    if is_blank {
                        blank_count += 1;
                    } else {
                        non_blank_total += 1;
                        if !matches!(v, Value::Number(_)) {
                            all_numeric = false;
                        }
                        let text = cell_text(workbook, sheet, c);
                        *counts.entry(text).or_insert(0) += 1;
                    }
                }
            }

            let numeric = non_blank_total > 0 && all_numeric;
            let engine_vals = filter_values(workbook, sheet_idx, col);
            let mut values_json: Vec<Json> = Vec::with_capacity(engine_vals.len());
            let mut blanks_json: Option<Json> = None;

            for (text, is_shown) in engine_vals {
                if text == "(Blanks)" && blank_count > 0 && !counts.contains_key("(Blanks)") {
                    blanks_json = Some(json!({ "shown": is_shown, "count": blank_count }));
                } else {
                    let count = counts.get(&text).copied().unwrap_or(0);
                    values_json.push(json!({
                        "text": text,
                        "shown": is_shown,
                        "count": count,
                    }));
                }
            }

            if blank_count > 0 && blanks_json.is_none() {
                let off = col.saturating_sub(af.range.start.col);
                let blanks_shown = match af.criteria.iter().find(|(o, _)| *o == off).map(|(_, c)| c)
                {
                    Some(gridcraft_model::FilterCriterion::Values { blanks, .. }) => *blanks,
                    _ => true,
                };
                blanks_json = Some(json!({ "shown": blanks_shown, "count": blank_count }));
            }

            let mut col_obj = json!({
                "header": header,
                "numeric": numeric,
                "values": values_json,
            });
            if let Some(blanks) = blanks_json {
                col_obj["blanks"] = blanks;
            }
            payload["column"] = col_obj;
        }

        Ok(self.readonly_outcome(payload))
    }

    /// [`commands::COMMENTS`]: tutti i commenti della cartella ordinati per
    /// foglio, riga e colonna (`{ comments: [{ sheet, cell, display, author, text, replies, resolved, when }] }`;
    /// `display` è il testo che la cella mostra, `when` la data ISO del file o
    /// `null`).
    fn comments(&mut self) -> Result<GridCommandOutcome, PluginError> {
        let workbook = self.shown();
        let mut cache = CfCache::new();
        let mut items: Vec<Json> = Vec::new();
        for (index, info) in self.sheets.iter().enumerate() {
            let Some(sheet) = workbook.sheets.get(index) else {
                continue;
            };
            let mut entries: Vec<(&CellRef, &gridcraft_model::Comment)> =
                sheet.comments.iter().collect();
            entries.sort_by_key(|(cell, _)| (cell.row, cell.col));
            for (cell, comment) in entries {
                // Le date di un commento a thread: la prima è del commento,
                // le altre delle risposte; mancano per le note semplici.
                let when = |index: usize| comment.dates.get(index).filter(|d| !d.is_empty());
                let replies: Vec<Json> = comment
                    .replies
                    .iter()
                    .enumerate()
                    .map(|(i, (author, text))| {
                        json!({ "author": author, "text": text, "when": when(i + 1) })
                    })
                    .collect();
                items.push(json!({
                    "sheet": info.id,
                    "cell": cell.to_string(),
                    "display": self.shown_text(index, *cell, &mut cache),
                    "author": comment.author,
                    "text": comment.text,
                    "replies": replies,
                    "resolved": comment.resolved,
                    "when": when(0),
                }));
            }
        }
        Ok(self.readonly_outcome(json!({ "comments": items })))
    }

    pub(super) fn readonly_outcome(&mut self, result: Json) -> GridCommandOutcome {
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
