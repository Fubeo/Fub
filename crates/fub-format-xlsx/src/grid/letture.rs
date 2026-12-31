//! Comandi composti di sola lettura sulla sessione grid (`fub.part`,
//! `fub.sheetTabs`, `fub.filterState` e `fub.comments`, Piano 7 T40/T46/T48;
//! i riquadri del foglio stanno in `riquadri.rs`): rispondono senza
//! aprire la facciata né portare la sessione nella modalità a comandi.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::Arc;

use fub_abi::{
    GridCommand, GridCommandOutcome, GridCommit, GridInvalidation, GridJournalMatch, PluginError,
};
use gridcraft_core::{col_to_letters, letters_to_col, CellRef, RangeRef, Value};
use gridcraft_engine::{
    cf::CfCache, cmd::data::filter_values, display::cell_text, DocState, Session,
};
use gridcraft_model::{AutoFilter, Cell, FilterCriterion, Sheet, Workbook};
use serde_json::{json, Value as Json};

use crate::commands;

use super::{bad, text_diff, Instance};

const MAX_FILTER_SCAN_ROWS: u32 = 1_000_000;

/// Ciò che di una colonna passa un criterio. Le vuote stanno a parte: un testo
/// «(Blanks)» scritto in una cella è un valore come gli altri.
#[derive(Default)]
struct Passing {
    texts: BTreeSet<String>,
    blanks: bool,
}

/// I valori della colonna `col` che passano `criterion`. Le righe visibili del
/// foglio non bastano a dirlo, perché le nascondono anche i filtri delle altre
/// colonne: il motore applica il solo criterio a una copia della sola colonna,
/// prima di ricalcolare. Le formule ci vanno soltanto quando il foglio le
/// mostra: il criterio allora guarda il loro testo.
fn passing_values(
    workbook: &Workbook,
    sheet: &Sheet,
    range: RangeRef,
    col: u32,
    criterion: &FilterCriterion,
) -> Result<Passing, PluginError> {
    let column = RangeRef::new(
        CellRef::new(range.start.row, col),
        CellRef::new(range.end.row, col),
    );
    let rows = range.start.row.saturating_add(1)..=range.end.row;

    let mut alone = Sheet::new("Sheet1");
    alone.rows = sheet.rows.clone();
    alone.cols = sheet.cols.clone();
    alone.show_zeros = sheet.show_zeros;
    alone.show_formulas = sheet.show_formulas;
    alone.protection = sheet.protection.clone();
    for row in rows.clone() {
        let at = CellRef::new(row, col);
        let value = sheet.value(at);
        if value.is_empty() && sheet.cell(at).is_none() {
            continue;
        }
        let mut cell = Cell::value(value);
        cell.style = sheet.style_id(at);
        if sheet.show_formulas {
            cell.formula = sheet.cell(at).and_then(|cell| cell.formula.clone());
        }
        alone.set_cell(at, cell);
    }
    alone.autofilter = Some(AutoFilter {
        range: column,
        criteria: vec![(0, criterion.clone())],
        hidden_buttons: Vec::new(),
    });
    let mut copy = Workbook::new();
    copy.styles = workbook.styles.clone();
    copy.theme = workbook.theme.clone();
    copy.date_system = workbook.date_system;
    copy.sheets = vec![Arc::new(alone)];

    let mut session = Session::new();
    session.add_document(DocState::from_saved(copy, None, String::new()));
    let filtered = session
        .execute("data.reapply", json!({}))
        .and_then(|_| session.doc())
        .map_err(|error| bad(format!("{}: {error}", commands::FILTER_STATE)))?;
    let mut passing = Passing::default();
    if let Some(alone) = filtered.wb.sheet(0) {
        for row in rows.filter(|&row| !alone.is_row_hidden(row)) {
            let at = CellRef::new(row, col);
            let value = sheet.value(at);
            if value.is_empty() || matches!(&value, Value::Text(text) if text.is_empty()) {
                passing.blanks = true;
            } else {
                passing.texts.insert(cell_text(workbook, sheet, at));
            }
        }
    }
    Ok(passing)
}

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

    /// [`commands::FILTER_STATE`]: stato del filtro automatico del foglio del comando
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

        let sheet_idx = self.command_sheet(command)?;
        let workbook = self.shown();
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
            let written = self.written_column(sheet_idx, af.range, col);
            let workbook = written.as_ref().unwrap_or(workbook);
            let sheet = workbook.sheet(sheet_idx).unwrap_or(sheet);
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
            let mut engine_vals = filter_values(workbook, sheet_idx, col);
            let off = col.saturating_sub(af.range.start.col);
            let criterion = af.criteria.iter().find(|(o, _)| *o == off).map(|(_, c)| c);
            // Un criterio che non è un elenco di valori (maggiore di, primi
            // dieci, un colore) il motore non lo dice valore per valore.
            let passing = match criterion {
                None | Some(FilterCriterion::Values { .. }) => None,
                Some(criterion) => Some(passing_values(workbook, sheet, af.range, col, criterion)?),
            };
            let mut values_json: Vec<Json> = Vec::with_capacity(engine_vals.len());
            // Il motore mette le vuote in fondo all'elenco, con un nome che anche
            // un testo può avere: le riconosce il posto, non il nome.
            let blanks_json = if blank_count > 0 {
                engine_vals.pop().map(|(_, engine_shown)| {
                    let is_shown = passing.as_ref().map_or(engine_shown, |it| it.blanks);
                    json!({ "shown": is_shown, "count": blank_count })
                })
            } else {
                None
            };

            for (text, engine_shown) in engine_vals {
                let is_shown = passing
                    .as_ref()
                    .map_or(engine_shown, |passing| passing.texts.contains(&text));
                let count = counts.get(&text).copied().unwrap_or(0);
                values_json.push(json!({
                    "text": text,
                    "shown": is_shown,
                    "count": count,
                }));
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

    /// La cartella mostrata con ciò che la modalità a celle ha scritto o
    /// ricalcolato nella colonna `col` del filtro `range`: lì la cartella tiene
    /// ancora i valori del file. `None` se in quella colonna non è cambiato
    /// niente.
    fn written_column(&self, sheet: usize, range: RangeRef, col: u32) -> Option<Workbook> {
        if self.commanding {
            return None;
        }
        let written = self
            .entries
            .iter()
            .filter(|(_, entry)| entry.state != GridJournalMatch::Applied)
            .filter_map(|(key, _)| self.place(key));
        let cells: BTreeSet<CellRef> = written
            .chain(self.fresh.keys().copied())
            .filter(|(index, at)| *index == sheet && at.col == col && range.contains(*at))
            .map(|(_, at)| at)
            .collect();
        if cells.is_empty() {
            return None;
        }
        let mut workbook = self.shown().clone();
        let model = workbook.sheet_mut(sheet)?;
        for at in cells {
            let mut cell = model.cell(at).cloned().unwrap_or_else(|| Cell {
                style: model.style_id(at),
                ..Cell::value(Value::Empty)
            });
            cell.value = self.shown_value(sheet, at);
            model.set_cell(at, cell);
        }
        Some(workbook)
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
