//! What a sheet or table filter does when the columns under it move: each criterion stays with
//! its own column, and goes with it when that column is deleted.

use gridcraft_core::{CellRef, RangeRef};
use gridcraft_formula::adjust::{Axis, Edit};
use gridcraft_model::{AutoFilter, Sheet, Workbook};

/// The offsets of `entries` (a filter over `old`, now over `new`) once `map_col` has moved the
/// columns. An entry whose column is gone, or is outside the filter, goes away.
pub(super) fn follow<T>(entries: &mut Vec<(u32, T)>, old: RangeRef, new: RangeRef, map_col: &dyn Fn(u32) -> Option<u32>) {
    let was = std::mem::take(entries);
    entries.extend(was.into_iter().filter_map(|(off, x)| {
        let col = map_col(old.start.col.checked_add(off)?)?;
        (new.start.col..=new.end.col).contains(&col).then(|| (col - new.start.col, x))
    }));
}

/// Whether `e` moves whole columns of a filter over `r`: inserting or deleting cells over part of
/// its height leaves its columns where they are.
pub(super) fn moves_columns(e: &Edit, r: RangeRef) -> bool {
    match e {
        Edit::InsertCells { axis: Axis::Cols, range } | Edit::DeleteCells { axis: Axis::Cols, range } => {
            range.start.row <= r.start.row && range.end.row >= r.end.row
        }
        Edit::Move { from, .. } => from.start.row <= r.start.row && from.end.row >= r.end.row,
        _ => false,
    }
}

/// The criteria of a sheet and the rows they hide, taken before an edit that can delete columns.
pub(super) struct Filtered {
    criteria: usize,
    rows: Vec<u32>,
}

impl Filtered {
    pub(super) fn of(sh: &Sheet) -> Filtered {
        Filtered { criteria: criteria(sh), rows: sh.rows.keys().copied().filter(|r| sh.is_row_filtered(*r)).collect() }
    }

    /// Shows again the rows hidden by a criterion that went away with its column.
    pub(super) fn settle(self, wb: &mut Workbook, sheet: usize) {
        let Some(sh) = wb.sheet_mut(sheet) else { return };
        if criteria(sh) >= self.criteria {
            return;
        }
        for r in self.rows {
            if !sh.is_row_filtered(r)
                && let Some(info) = sh.rows.get_mut(&r)
            {
                info.hidden = false;
            }
        }
        if sh.autofilter.as_ref().is_some_and(|af| !af.criteria.is_empty()) {
            super::data::apply_filter(wb, sheet);
        }
    }
}

/// The sheet filter `af` once its columns `from..from + count` stand before `before`, when they
/// only change order among themselves: the filter keeps its range, its first and last columns
/// included.
pub(super) fn reordered(af: &AutoFilter, from: u32, count: u32, before: u32) -> Option<AutoFilter> {
    let (start, end) = (af.range.start.col, af.range.end.col + 1);
    if from < start || from + count > end || !(start..=end).contains(&before) {
        return None;
    }
    let place = |col: u32| {
        Some(if (from..from + count).contains(&col) {
            if before > from { before - count + (col - from) } else { before + (col - from) }
        } else {
            let closed = if col > from { col - count } else { col };
            let opening = if before > from { before - count } else { before };
            if closed >= opening { closed + count } else { closed }
        })
    };
    let mut af = af.clone();
    follow(&mut af.criteria, af.range, af.range, &place);
    follow(&mut af.hidden_buttons, af.range, af.range, &place);
    Some(af)
}

fn criteria(sh: &Sheet) -> usize {
    sh.autofilter.as_ref().map_or(0, |af| af.criteria.len()) + sh.tables.iter().map(|t| t.filter.len()).sum::<usize>()
}

/// Where `e` takes the column `col`, seen from the header row of the filter.
pub(super) fn header_column(header: u32, map_cell: &dyn Fn(CellRef) -> Option<CellRef>) -> impl Fn(u32) -> Option<u32> {
    move |col| map_cell(CellRef::new(header, col)).map(|c| c.col)
}
