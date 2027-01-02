//! Le letture dei riquadri del foglio nella barra destra (`fub.cellSide` e
//! `fub.bookFacts`): che cosa c'è nella cella scelta, da dove legge la sua
//! formula e chi la usa, le misure di un intervallo e i conti della cartella.
//! Leggono la cartella com'è mostrata, voci del giornale comprese, senza
//! aprire la facciata né portare la sessione nella modalità a comandi: una
//! sola chiamata per ogni aggiornamento del riquadro.

use std::collections::{BTreeSet, HashSet};

use fub_abi::{GridCommand, GridCommandOutcome, GridJournalMatch, PluginError};
use gridcraft_calc::eval::precedents;
use gridcraft_core::{quote_sheet, CellRef, RangeRef, Value as GcValue};
use gridcraft_engine::cf::CfCache;
use gridcraft_model::cell::Formula;
use gridcraft_numfmt::{format_value, FormatKind, NumberFormat};
use serde_json::{json, Value as Json};

use crate::commands;
use crate::display;

use super::{bad, new_value, Instance};

/// Le righe «Legge da» e «Usata da» che il riquadro mostra; il totale va a
/// parte.
const MAX_TRACE: usize = 12;
/// Le formule che la ricerca di «Usata da» guarda al massimo: oltre, il
/// riquadro dice che l'elenco è parziale invece di fermare la finestra.
const MAX_DEPENDENT_SCAN: usize = 200_000;
/// Le celle che le misure di un intervallo leggono al massimo.
const MAX_STATS_CELLS: usize = 1_000_000;

impl Instance {
    /// Il valore che la finestra mostra nella cella: quello scritto nel
    /// giornale, il ricalcolato della modalità a celle o quello della
    /// cartella mostrata. È la regola di [`Instance::cell`].
    pub(super) fn shown_value(&self, sheet: usize, at: CellRef) -> GcValue {
        let key = self.key(sheet, at);
        if let Some(entry) = self
            .entries
            .get(&key)
            .filter(|entry| entry.state != GridJournalMatch::Applied)
        {
            return new_value(&entry.value);
        }
        let fresh = (!self.commanding)
            .then(|| self.fresh.get(&(sheet, at)).cloned())
            .flatten();
        fresh.unwrap_or_else(|| {
            let model = &self.shown().sheets[sheet];
            let value = model.value_ref(at).cloned().unwrap_or(GcValue::Empty);
            super::circular_value(&self.circular, model, sheet, at).unwrap_or(value)
        })
    }

    /// L'input che la cella ha: quello del giornale, o quello della cartella
    /// mostrata.
    pub(super) fn cell_input(&self, sheet: usize, at: CellRef) -> String {
        let key = self.key(sheet, at);
        let pending = self
            .entries
            .get(&key)
            .is_some_and(|entry| entry.state != GridJournalMatch::Applied);
        if pending {
            return self
                .journal
                .get(&key)
                .map(|(_, after)| after.to_owned())
                .unwrap_or_default();
        }
        self.disk_input(sheet, at)
    }

    /// Il testo che la cella mostra, col suo formato e quello condizionale.
    pub(super) fn shown_text(&self, sheet: usize, at: CellRef, cache: &mut CfCache) -> String {
        let value = self.shown_value(sheet, at);
        let workbook = self.shown();
        let look = display::look(workbook, sheet, &workbook.sheets[sheet], at, cache);
        if look.cf.as_ref().is_some_and(|cf| cf.hide_value) {
            return String::new();
        }
        format_value(
            &value,
            &NumberFormat::parse_cached(look.style.num_fmt.as_str()),
            workbook.date_system,
        )
        .text
    }

    fn number_format(&self, sheet: usize, at: CellRef, cache: &mut CfCache) -> NumberFormat {
        let workbook = self.shown();
        let look = display::look(workbook, sheet, &workbook.sheets[sheet], at, cache);
        NumberFormat::parse_cached(look.style.num_fmt.as_str())
    }

    /// Il foglio del comando, nella cartella mostrata.
    pub(super) fn command_sheet(&self, command: &GridCommand) -> Result<usize, PluginError> {
        self.ids
            .get(&command.sheet)
            .copied()
            .filter(|&index| index < self.shown().sheets.len())
            .ok_or_else(|| PluginError::NotFound(format!("grid sheet `{}`", command.sheet).into()))
    }

    /// [`commands::CELL_SIDE`]: la cella attiva, se la selezione è una cella
    /// sola, o le misure dell'intervallo scelto.
    pub(super) fn cell_side(
        &mut self,
        command: &GridCommand,
    ) -> Result<GridCommandOutcome, PluginError> {
        let sheet = self.command_sheet(command)?;
        let ranges: Vec<RangeRef> = command
            .selection
            .split(',')
            .filter(|part| !part.trim().is_empty())
            .map(|part| {
                RangeRef::parse(part).ok_or_else(|| {
                    bad(format!(
                        "{}: invalid selection `{part}`",
                        commands::CELL_SIDE
                    ))
                })
            })
            .collect::<Result<_, _>>()?;
        let active = CellRef::parse(command.active.trim()).ok_or_else(|| {
            bad(format!(
                "{}: invalid active cell `{}`",
                commands::CELL_SIDE,
                command.active
            ))
        })?;
        let single = match ranges.as_slice() {
            [] => true,
            [only] => only.start == only.end,
            _ => false,
        };
        let result = if single {
            self.single_side(sheet, active)
        } else {
            self.range_side(sheet, active, &ranges)
        };
        Ok(self.readonly_outcome(result))
    }

    fn single_side(&self, sheet: usize, at: CellRef) -> Json {
        let mut cache = CfCache::new();
        let workbook = self.shown();
        let model = &workbook.sheets[sheet];
        let value = self.shown_value(sheet, at);
        let input = self.cell_input(sheet, at);
        let format = self.number_format(sheet, at, &mut cache);
        let pending = self
            .entries
            .get(&self.key(sheet, at))
            .is_some_and(|entry| entry.state != GridJournalMatch::Applied);
        let kind = match &value {
            GcValue::Empty => "empty",
            GcValue::Text(text) if text.is_empty() => "empty",
            GcValue::Text(_) => "text",
            GcValue::Number(_) if format.is_date() => "date",
            GcValue::Number(_) => "number",
            GcValue::Bool(_) => "bool",
            GcValue::Error(_) => "error",
            #[allow(unreachable_patterns)]
            _ => "text",
        };
        let formula = input.starts_with('=').then(|| input.clone());
        let reads = formula
            .as_deref()
            .and_then(|text| Formula::new(text).expr())
            .map(|expr| {
                let mut seen = HashSet::new();
                precedents(workbook, sheet, &expr)
                    .0
                    .into_iter()
                    .filter(|area| area.sheet < workbook.sheets.len())
                    .filter(|area| seen.insert((area.sheet, area.range)))
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default();
        let precedents_json: Vec<Json> = reads
            .iter()
            .take(MAX_TRACE)
            .map(|area| self.trace(sheet, area.sheet, area.range, &mut cache))
            .collect();
        let (users, partial) = self.dependents(sheet, at);
        let dependents_json: Vec<Json> = users
            .iter()
            .take(MAX_TRACE)
            .map(|&(other, cell)| self.trace(sheet, other, RangeRef::new(cell, cell), &mut cache))
            .collect();
        let comment = model
            .comments
            .get(&at)
            .map(|comment| json!({ "author": comment.author, "replies": comment.replies.len() }));
        json!({
            "kind": "single",
            "sheetName": model.name,
            "cell": at.a1(),
            "display": self.shown_text(sheet, at, &mut cache),
            "value": kind,
            "format": format_key(&format),
            "formula": formula,
            "stale": !pending && self.stale.has(sheet, at),
            "comment": comment,
            "precedents": precedents_json,
            "precedentsTotal": reads.len(),
            "dependents": dependents_json,
            "dependentsTotal": users.len(),
            "dependentsPartial": partial,
        })
    }

    /// Una riga di «Legge da» o «Usata da»: il nome, col foglio quando non è
    /// quello aperto, e un'anteprima.
    fn trace(&self, from: usize, sheet: usize, range: RangeRef, cache: &mut CfCache) -> Json {
        let name = &self.shown().sheets[sheet].name;
        let label = if sheet == from {
            range.a1()
        } else {
            format!("{}!{}", quote_sheet(name), range.a1())
        };
        let cells = u64::from(range.end.row - range.start.row + 1)
            * u64::from(range.end.col - range.start.col + 1);
        let text = (cells == 1).then(|| self.shown_text(sheet, range.start, cache));
        json!({
            "sheet": self.sheets.get(sheet).map(|info| info.id.clone()),
            "label": label,
            "range": range.a1(),
            "cells": cells,
            "text": text,
        })
    }

    /// Le celle con una formula che legge `at`, in ordine di foglio, riga e
    /// colonna; vero se la ricerca si è fermata prima della fine.
    fn dependents(&self, sheet: usize, at: CellRef) -> (Vec<(usize, CellRef)>, bool) {
        let workbook = self.shown();
        let mut found: BTreeSet<(usize, u32, u32)> = BTreeSet::new();
        let listed = |found: BTreeSet<(usize, u32, u32)>| -> Vec<(usize, CellRef)> {
            found
                .into_iter()
                .map(|(index, row, col)| (index, CellRef::new(row, col)))
                .collect()
        };
        let mut scanned = 0usize;
        let reads_here = |index: usize, formula: &Formula| -> bool {
            formula.expr_arc().is_some_and(|expr| {
                precedents(workbook, index, &expr)
                    .0
                    .iter()
                    .any(|area| area.sheet == sheet && area.range.contains(at))
            })
        };
        let pending = |index: usize, cell: CellRef| {
            self.entries
                .get(&self.key(index, cell))
                .is_some_and(|entry| entry.state != GridJournalMatch::Applied)
        };
        for (index, model) in workbook.sheets.iter().enumerate() {
            for (cell, stored) in model.cells.iter() {
                let Some(formula) = stored.formula.as_ref() else {
                    continue;
                };
                if pending(index, cell) {
                    continue;
                }
                scanned += 1;
                if scanned > MAX_DEPENDENT_SCAN {
                    return (listed(found), true);
                }
                if reads_here(index, formula) {
                    found.insert((index, cell.row, cell.col));
                }
            }
        }
        // Le formule scritte nella modalità a celle, che la cartella non ha.
        for entry in self.entries.values() {
            let Some((index, cell)) = entry.place else {
                continue;
            };
            if entry.state == GridJournalMatch::Applied {
                continue;
            }
            let input = self.cell_input(index, cell);
            if input.starts_with('=') && reads_here(index, &Formula::new(&input)) {
                found.insert((index, cell.row, cell.col));
            }
        }
        (listed(found), false)
    }

    /// Le misure dell'intervallo: celle piene, e somma, media, minimo e
    /// massimo dei numeri. Le righe nascoste non contano, come nel simulatore.
    fn range_side(&self, sheet: usize, active: CellRef, ranges: &[RangeRef]) -> Json {
        let workbook = self.shown();
        let model = &workbook.sheets[sheet];
        let mut positions: BTreeSet<(u32, u32)> = BTreeSet::new();
        for range in ranges {
            positions.extend(
                model
                    .cells
                    .iter_range(*range)
                    .map(|(at, _)| (at.row, at.col)),
            );
            positions.extend(
                model
                    .spill
                    .range(range.start..=range.end)
                    .map(|(at, _)| *at)
                    .filter(|at| range.contains(*at))
                    .map(|at| (at.row, at.col)),
            );
            positions.extend(
                self.entries
                    .values()
                    .filter_map(|entry| entry.place)
                    .filter(|(index, cell)| *index == sheet && range.contains(*cell))
                    .map(|(_, cell)| (cell.row, cell.col)),
            );
        }
        let (mut filled, mut numeric, mut sum) = (0u64, 0u64, 0.0f64);
        let (mut min, mut max) = (f64::INFINITY, f64::NEG_INFINITY);
        let mut partial = false;
        for (seen, &(row, col)) in positions.iter().enumerate() {
            if seen >= MAX_STATS_CELLS {
                partial = true;
                break;
            }
            if model.is_row_hidden(row) {
                continue;
            }
            match self.shown_value(sheet, CellRef::new(row, col)) {
                GcValue::Empty => {}
                GcValue::Text(text) if text.is_empty() => {}
                GcValue::Number(number) => {
                    filled += 1;
                    numeric += 1;
                    sum += number;
                    min = min.min(number);
                    max = max.max(number);
                }
                _ => filled += 1,
            }
        }
        let label = match ranges {
            [one] => {
                // Una colonna presa dalla sua intestazione arriva con le
                // righe che la griglia mostra, non con tutte quelle di Excel.
                let info = &self.sheets[sheet];
                let columns =
                    one.is_full_cols() || (one.start.row == 0 && one.end.row + 1 >= info.rows);
                let rows =
                    one.is_full_rows() || (one.start.col == 0 && one.end.col + 1 >= info.columns);
                let whole = if rows && columns {
                    "all"
                } else if columns {
                    "columns"
                } else if rows {
                    "rows"
                } else {
                    "range"
                };
                json!({
                    "kind": whole,
                    "range": one.a1(),
                    "from": [one.start.row, one.start.col],
                    "to": [one.end.row, one.end.col],
                })
            }
            many => json!({
                "kind": "range",
                "range": many.iter().map(RangeRef::a1).collect::<Vec<_>>().join(","),
            }),
        };
        let stats = (numeric > 0).then(|| {
            let average = sum / numeric as f64;
            // Con una valuta o una percentuale nella cella attiva le misure
            // la seguono; altrimenti il client le scrive nella sua lingua.
            let format = self.number_format(sheet, active, &mut CfCache::new());
            let follows = matches!(
                format.kind(),
                FormatKind::Currency | FormatKind::Accounting | FormatKind::Percentage
            );
            let say = |n: f64| {
                follows
                    .then(|| format_value(&GcValue::Number(n), &format, workbook.date_system).text)
            };
            json!({
                "sum": sum, "average": average, "min": min, "max": max, "numbers": numeric,
                "formatted": follows.then(|| json!({
                    "sum": say(sum), "average": say(average), "min": say(min), "max": say(max),
                })),
            })
        });
        json!({
            "kind": "range",
            "label": label,
            "filled": filled,
            "stats": stats,
            "partial": partial,
        })
    }

    /// [`commands::BOOK_FACTS`]: i fogli, l'area usata del foglio aperto e i
    /// conti di celle piene, formule, commenti e tabelle della cartella.
    pub(super) fn book_facts(
        &mut self,
        command: &GridCommand,
    ) -> Result<GridCommandOutcome, PluginError> {
        let active = self.command_sheet(command)?;
        let workbook = self.shown();
        let (mut filled, mut formulas, mut comments, mut tables) = (0u64, 0u64, 0u64, 0u64);
        for (index, model) in workbook.sheets.iter().enumerate() {
            comments += model.comments.len() as u64;
            tables += model.tables.len() as u64;
            for (cell, stored) in model.cells.iter() {
                if self
                    .entries
                    .get(&self.key(index, cell))
                    .is_some_and(|entry| entry.state != GridJournalMatch::Applied)
                {
                    continue;
                }
                if stored.formula.is_some() {
                    formulas += 1;
                    filled += 1;
                } else if !matches!(&stored.value, GcValue::Empty)
                    && !matches!(&stored.value, GcValue::Text(text) if text.is_empty())
                {
                    filled += 1;
                }
            }
        }
        for entry in self.entries.values() {
            let Some((index, cell)) = entry.place else {
                continue;
            };
            if entry.state == GridJournalMatch::Applied {
                continue;
            }
            let input = self.cell_input(index, cell);
            if input.starts_with('=') {
                formulas += 1;
                filled += 1;
            } else if !input.is_empty() {
                filled += 1;
            }
        }
        let used = workbook.sheets[active].used_range().map(|range| range.a1());
        let result = json!({
            "sheets": workbook.sheets.iter().map(|sheet| sheet.name.clone()).collect::<Vec<_>>(),
            "activeSheet": workbook.sheets[active].name,
            "usedArea": used,
            "filled": filled,
            "formulas": formulas,
            "comments": comments,
            "tables": tables,
        });
        Ok(self.readonly_outcome(result))
    }
}

/// La famiglia del formato numerico, come la nomina il riquadro.
fn format_key(format: &NumberFormat) -> &'static str {
    match format.kind() {
        FormatKind::General => "general",
        FormatKind::Number | FormatKind::Fraction | FormatKind::Scientific => "number",
        FormatKind::Currency | FormatKind::Accounting => "currency",
        FormatKind::Percentage => "percent",
        FormatKind::Date => "date",
        FormatKind::Time => "time",
        FormatKind::Text => "text",
        FormatKind::Special | FormatKind::Custom => "custom",
    }
}
