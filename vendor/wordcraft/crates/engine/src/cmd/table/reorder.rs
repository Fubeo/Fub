//! Fub: moving the selected rows or columns one place, past their neighbour.

use super::cells::{cell, grid_cols, in_one_table, selected_cells};
use super::layout::touch_cells;
use super::select::select_range;
use super::{CmdError, CmdResult, Path, Session, Table, Value, mirrored, sel_result};
use wordcraft_doc::props::VMerge;

/// Which way `by` asks to go: `true` is forward (down, right).
fn forward(v: &Value) -> Result<bool, CmdError> {
    match v.get("by").and_then(Value::as_i64) {
        Some(1) => Ok(true),
        Some(-1) => Ok(false),
        _ => Err(CmdError::Params("`by` must be -1 or 1".into())),
    }
}

/// The lines `lo..end` that change places and `mid`, where the block and its neighbour meet:
/// `lines[lo..end]` rotated by `mid - lo` is the table after the move.
fn window(first: usize, last: usize, count: usize, forward: bool) -> Option<(usize, usize, usize)> {
    if last >= count || first > last {
        return None;
    }
    if forward { (last + 1 < count).then_some((first, last + 1, last + 2)) } else { first.checked_sub(1).map(|lo| (lo, first, last + 1)) }
}

/// Where the caret's table is: rows and columns are counted in it, so both ends of the selection
/// must be there too.
fn the_table(s: &Session) -> Result<(Path, usize, usize), CmdError> {
    let at = cell(s)?;
    if in_one_table(s) { Ok(at) } else { Err(CmdError::Disabled("the selection isn't inside one table".into())) }
}

/// Where the selected rows go, or why they can't.
fn rows_window(s: &Session, forward: bool) -> Result<(Path, usize, usize, usize), CmdError> {
    let (tp, r, _) = the_table(s)?;
    let rows: Vec<usize> = selected_cells(s).into_iter().map(|x| x.0).collect();
    let (first, last) = (rows.iter().copied().min().unwrap_or(r), rows.iter().copied().max().unwrap_or(r));
    let t = s.doc.table(s.sel.focus.story, &tp).ok_or_else(|| CmdError::Failed("no table".into()))?;
    let Some((lo, mid, end)) = window(first, last, t.rows.len(), forward) else {
        return Err(CmdError::Disabled("the rows are already at the edge of the table".into()));
    };
    // A cell merged down across a cut would lose its start or its continuation.
    let cut = |at: usize| t.rows.get(at).is_some_and(|row| row.cells.iter().any(|c| c.props.vmerge == VMerge::Continue));
    if [lo, mid, end].into_iter().any(cut) {
        return Err(CmdError::Disabled("cells merged down cross these rows".into()));
    }
    // A content control around several rows opens before one and closes after another.
    if t.rows.iter().take(end).skip(lo).any(|row| !row.controls.is_empty()) {
        return Err(CmdError::Disabled("a content control holds these rows".into()));
    }
    Ok((tp, lo, mid, end))
}

/// The grid columns the selected ones change places in, and in every row the cells that start
/// at those three cuts.
struct Columns {
    table: Path,
    lo: usize,
    mid: usize,
    end: usize,
    cells: Vec<(usize, usize, usize)>,
}

/// Where the selected columns go, or why they can't.
fn columns_window(s: &Session, forward: bool) -> Result<Columns, CmdError> {
    let (table, r, c) = the_table(s)?;
    let t = s.doc.table(s.sel.focus.story, &table).ok_or_else(|| CmdError::Failed("no table".into()))?;
    let (mut first, mut last) = grid_cols(t, r, c);
    for (rr, cc) in selected_cells(s) {
        let (a, b) = grid_cols(t, rr, cc);
        (first, last) = (first.min(a), last.max(b));
    }
    let Some((lo, mid, end)) = window(first, last, t.grid.len(), forward) else {
        return Err(CmdError::Disabled("the columns are already at the edge of the table".into()));
    };
    // Every row must have a cell that starts at each cut: none merged across it, no row that
    // starts or ends inside the table.
    let mut cells = Vec::with_capacity(t.rows.len());
    for row in 0..t.rows.len() {
        let (Some(a), Some(b), Some(z)) = (cell_from(t, row, lo), cell_from(t, row, mid), cell_from(t, row, end)) else {
            return Err(CmdError::Disabled("cells merged across, or uneven rows, cross these columns".into()));
        };
        // A content control around several cells opens before one and closes after another.
        let cut = |c: &wordcraft_doc::Cell| c.controls.open.len() != c.controls.close as usize;
        if t.rows.get(row).and_then(|x| x.cells.get(a..z)).is_some_and(|moving| moving.iter().any(cut)) {
            return Err(CmdError::Disabled("a content control holds cells of these columns".into()));
        }
        cells.push((a, b, z));
    }
    Ok(Columns { table, lo, mid, end, cells })
}

/// Which ways the selected rows (up, down) and columns (left, right, as one sees them) can move now.
pub fn can_move(s: &Session) -> [bool; 4] {
    [rows_window(s, false).is_ok(), rows_window(s, true).is_ok(), columns_window(s, mirrored(s)).is_ok(), columns_window(s, !mirrored(s)).is_ok()]
}

pub(super) fn move_rows(s: &mut Session, v: &Value) -> CmdResult {
    let forward = forward(v)?;
    let (tp, lo, mid, end) = rows_window(s, forward)?;
    let t = s.doc.table_mut(s.sel.focus.story, &tp)?;
    if let Some(moving) = t.rows.get_mut(lo..end) {
        moving.rotate_left(mid - lo);
    }
    touch_cells(s, &tp)?;
    if let Some(moved) = moved_cells(s, &tp, if forward { (1, 0) } else { (-1, 0) }) {
        return moved;
    }
    follow(s, &tp, 0, |_| if forward { 1 } else { -1 });
    sel_result(s)
}

pub(super) fn move_columns(s: &mut Session, v: &Value) -> CmdResult {
    // Right is what one sees: in a right-to-left table it's towards the first column.
    let forward = forward(v)? != mirrored(s);
    let Columns { table: tp, lo, mid, end, cells } = columns_window(s, forward)?;
    let t = s.doc.table_mut(s.sel.focus.story, &tp)?;
    if let Some(widths) = t.grid.get_mut(lo..end) {
        widths.rotate_left(mid - lo);
    }
    for (row, &(a, b, z)) in t.rows.iter_mut().zip(&cells) {
        if let Some(moving) = row.cells.get_mut(a..z) {
            moving.rotate_left(b - a);
        }
    }
    touch_cells(s, &tp)?;
    // The block passes as many grid columns as its neighbour has.
    let by = if forward { (end - mid) as i64 } else { -((mid - lo) as i64) };
    if let Some(moved) = moved_cells(s, &tp, (0, by)) {
        return moved;
    }
    follow(s, &tp, 1, |row| {
        let Some(&(a, b, z)) = cells.get(row) else { return 0 };
        // The block passes as many cells as its neighbour has in this row.
        if forward { (z - b) as i64 } else { -((b - a) as i64) }
    });
    sel_result(s)
}

/// The cell of `row` that starts at grid column `g`, or one past its last if the row ends there.
fn cell_from(t: &Table, row: usize, g: usize) -> Option<usize> {
    let cells = &t.rows.get(row)?.cells;
    let mut at = t.rows.get(row)?.first_grid();
    for (i, c) in cells.iter().enumerate() {
        if at == g {
            return Some(i);
        }
        at = at.saturating_add(c.span());
    }
    (at == g).then_some(cells.len())
}

/// Whole cells selected stay selected where they went, `by` rows and grid columns on: the corners
/// alone would take everything between them. `None` if the selection isn't whole cells of `tp`.
fn moved_cells(s: &mut Session, tp: &Path, by: (i64, i64)) -> Option<CmdResult> {
    let range = s.cell_range().filter(|r| r.table == *tp)?.clone();
    let on = |(a, b): (usize, usize), by: i64| {
        let one = |x: usize| usize::try_from(x as i64 + by).unwrap_or(0);
        (one(a), one(b))
    };
    Some(select_range(s, range.story, tp, on(range.rows, by.0), on(range.cols, by.1)))
}

/// Keep both ends of the selection in the cells they were in: step `level` (0 the row, 1 the
/// cell) of their path inside the table moves by what `by` says for that row.
fn follow(s: &mut Session, tp: &Path, level: usize, by: impl Fn(usize) -> i64) {
    let mut sel = s.sel.clone();
    for end in [&mut sel.anchor, &mut sel.focus] {
        let depth = tp.0.len();
        if !end.path.0.starts_with(&tp.0) {
            continue;
        }
        let Some(&row) = end.path.0.get(depth) else { continue };
        let step = by(row as usize);
        if let Some(x) = end.path.0.get_mut(depth + level) {
            *x = u32::try_from(i64::from(*x) + step).unwrap_or(*x);
        }
    }
    s.sel = sel;
}
