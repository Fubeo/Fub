//! Fub: Split Cells beside rows that skip grid columns, in a table with no room for more, and what
//! the new cells look like.

use super::{run, table_from};
use crate::{Selection, Session};
use serde_json::json;
use wordcraft_doc::props::{Align, Border, Borders, CharProps, NumRef, Rgb, TextDirection, VAlign, VMerge};
use wordcraft_doc::{Block, Cell, Path, Pos, StoryRef, Table};

fn table(s: &mut Session) -> &mut Table {
    s.doc.table_mut(StoryRef::Body, &Path(vec![0])).unwrap()
}

fn pos(r: u32, c: u32) -> Pos {
    Pos { story: StoryRef::Body, path: Path(vec![0, r, c, 0]), off: 0 }
}

/// Every cell with text, with where it starts and ends in tenths of a point.
fn edges(t: &Table) -> Vec<(String, i32, i32)> {
    let x = |g: usize| (t.grid[..g].iter().sum::<f32>() * 10.0).round() as i32;
    let mut out = Vec::new();
    for (r, row) in t.rows.iter().enumerate() {
        for (c, cell) in row.cells.iter().enumerate() {
            let text = cell.blocks.iter().filter_map(|b| b.as_para()).map(|p| p.text.clone()).collect::<String>();
            let g = t.grid_col(r, c);
            if !text.is_empty() {
                out.push((text, x(g), x(g + cell.span())));
            }
        }
    }
    out
}

/// The second row starts one column in, the third ends one before the last, the fourth has a cell
/// across two columns: a border added in another row leaves their cells where they were.
#[test]
fn rows_that_skip_columns_stay_where_they_are() {
    for (cell, columns) in [(0, 2), (2, 2), (0, 3), (2, 3), (1, 2)] {
        let mut s = table_from("a\tb\tc\nd\te\tf\ng\th\ti\nj\tk\tl");
        let t = table(&mut s);
        t.grid = vec![90.0, 120.0, 60.0];
        t.rows[1].cells.remove(0);
        t.rows[1].props.grid_before = 1;
        t.rows[2].cells.remove(2);
        t.rows[2].props.grid_after = 1;
        t.rows[3].cells.remove(1);
        t.rows[3].cells[0].props.span = 2;
        let split = ["a", "b", "c"][cell as usize];
        let others = |t: &Table| edges(t).into_iter().filter(|(text, ..)| text != split).collect::<Vec<_>>();
        let before = others(t);
        s.sel = Selection::caret(pos(0, cell));
        run(&mut s, "table.split", json!({"columns": columns, "mergeFirst": false}));
        let t = table(&mut s);
        assert_eq!(others(t), before, "{split} in {columns}");
        for (r, row) in t.rows.iter().enumerate() {
            let covered = row.first_grid() + row.cells.iter().map(wordcraft_doc::Cell::span).sum::<usize>() + row.grid_after();
            assert_eq!(covered, t.grid.len(), "{split} in {columns}, row {r}");
        }
        let depth = s.undo_depth();
        run(&mut s, "edit.undo", json!({}));
        assert_eq!((others(table(&mut s)), s.undo_depth()), (before, depth - 1));
    }
}

/// A table of two rows with `cols` columns, and the cells `from`..`to` selected.
fn wide(cols: usize, from: (u32, u32), to: (u32, u32)) -> Session {
    let mut s = table_from("a\tb\nc\td");
    *table(&mut s) = Table::new(2, cols, cols as f32 * 10.0);
    s.sel = Selection { anchor: pos(from.0, from.1), focus: pos(to.0, to.1) };
    s
}

/// The split refuses as a whole: not a cell of it is cut and there is nothing to undo.
fn refuses(s: &mut Session, params: serde_json::Value) {
    let (before, depth) = (s.doc.clone(), s.undo_depth());
    assert!(s.run("table.split", &params).is_err(), "{params}");
    assert_eq!((&s.doc, s.undo_depth()), (&before, depth), "{params}");
}

#[test]
fn a_split_past_the_last_column_does_nothing_and_says_so() {
    use crate::cmd::table::can_split;
    let one_by_one = |n: u32| json!({"columns": n, "rows": 1, "mergeFirst": false});
    // No room at all: a cell still splits into rows.
    let mut s = wide(63, (0, 0), (0, 0));
    refuses(&mut s, one_by_one(2));
    assert!(can_split(&s));
    run(&mut s, "table.split", json!({"columns": 1, "rows": 2, "mergeFirst": false}));
    assert_eq!(table(&mut s).rows.len(), 3);
    // Room for one border: two columns fit, three don't.
    let mut s = wide(62, (0, 5), (0, 5));
    refuses(&mut s, one_by_one(3));
    run(&mut s, "table.split", one_by_one(2));
    assert_eq!((table(&mut s).grid.len(), table(&mut s).rows[0].cells.len()), (63, 63));
    // Two cells side by side need two borders, two stacked cells share one.
    let mut s = wide(62, (0, 0), (0, 1));
    assert!(!can_split(&s));
    refuses(&mut s, one_by_one(2));
    let mut s = wide(62, (0, 0), (1, 0));
    assert!(can_split(&s));
    run(&mut s, "table.split", one_by_one(2));
    assert!(table(&mut s).rows.iter().all(|r| r.cells.len() == 63));
    // Merged first, the two halves meet on the grid line that is already there.
    let mut s = wide(63, (0, 0), (0, 1));
    refuses(&mut s, json!({"columns": 3}));
    run(&mut s, "table.split", json!({"columns": 2}));
    assert_eq!(table(&mut s).rows[0].cells.len(), 63);
}

/// Everything of a cell that is seen, apart from its content and its place in the table.
fn look(cell: &Cell) -> (Option<Rgb>, Option<Borders>, Option<VAlign>, Option<[f32; 4]>, TextDirection, Option<Align>, CharProps) {
    let p = cell.blocks[0].as_para().unwrap();
    let c = &cell.props;
    (c.shading, c.borders, c.valign, c.margins, c.text_direction, p.props.align, p.mark.clone())
}

/// The parts of a cell look like it, whether it is cut in columns, in rows or was merged. What is
/// the cell's own (text, list number, content control, tracked change) stays in the first part.
#[test]
fn the_parts_of_a_split_cell_look_like_it() {
    for (merged, columns, rows) in [(false, 2, 1), (false, 1, 2), (false, 2, 2), (true, 2, 1), (true, 1, 2), (true, 2, 2)] {
        let what = format!("{columns} x {rows}, merged {merged}");
        let mut s = table_from("a\tb\n\tc\nd\te");
        run(&mut s, "review.trackChanges", json!({"value": true}));
        s.sel = Selection::caret(pos(0, 0));
        run(&mut s, "table.shading", json!({"color": "FFCC00"}));
        let revisions = s.doc.revisions.clone();
        let t = table(&mut s);
        let cell = &mut t.rows[0].cells[0];
        assert!(cell.props.fmt_change.is_some());
        cell.props.valign = Some(VAlign::Center);
        cell.props.margins = Some([1.0, 2.0, 3.0, 4.0]);
        cell.props.borders = Some(Borders { left: Some(Border::default()), ..Default::default() });
        cell.controls.open.push(wordcraft_doc::ContentControl::new(wordcraft_doc::ControlKind::default()));
        cell.controls.close = 1;
        if let Block::Para(p) = std::sync::Arc::make_mut(&mut cell.blocks[0]) {
            p.props.align = Some(Align::Center);
            p.props.numbering = Some(NumRef { num: 1, level: 0 });
            p.mark.bold = Some(true);
        }
        if merged {
            t.rows[0].cells[0].props.vmerge = VMerge::Restart;
            t.rows[1].cells[0].props.vmerge = VMerge::Continue;
        }
        let whole = t.rows[0].cells[0].clone();
        run(&mut s, "table.split", json!({"columns": columns, "rows": rows, "mergeFirst": false}));
        assert_eq!(s.doc.revisions, revisions, "{what}");
        let t = table(&mut s);
        assert_eq!(
            (t.rows[0].cells[0].blocks.clone(), t.rows[0].cells[0].controls.clone()),
            (whole.blocks.clone(), whole.controls.clone()),
            "{what}"
        );
        for r in 0..rows {
            for c in 0..columns {
                let part = &t.rows[r].cells[c];
                assert_eq!(look(part), look(&whole), "{what}: {r} {c}");
                if (r, c) != (0, 0) {
                    let p = part.blocks[0].as_para().unwrap();
                    assert_eq!((part.blocks.len(), p.text.as_str(), p.props.numbering), (1, "", None), "{what}: {r} {c}");
                    assert!(part.controls.open.is_empty() && part.props.fmt_change.is_none(), "{what}: {r} {c}");
                }
            }
        }
    }
}

/// A width in percent is shared between the parts: the first one doesn't keep it whole.
#[test]
fn the_parts_share_a_width_in_percent() {
    let mut s = table_from("a\tb\nc\td");
    table(&mut s).rows[0].cells[0].props.width_pct = Some(50.0);
    s.sel = Selection::caret(pos(0, 0));
    run(&mut s, "table.split", json!({"columns": 2, "mergeFirst": false}));
    let shares: Vec<_> = table(&mut s).rows[0].cells.iter().map(|c| c.props.width_pct.map(f32::round)).collect();
    assert_eq!(shares, [Some(25.0), Some(25.0), None]);
}
