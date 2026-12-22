//! Fub: `table.moveRow` and `table.moveColumn`.

use super::{run, table_from, table_texts};
use crate::cmd::table::can_move;
use crate::{Selection, Session};
use serde_json::json;
use wordcraft_doc::props::VMerge;
use wordcraft_doc::{Path, Pos, StoryRef, Table};

fn at(s: &mut Session, from: (u32, u32), to: (u32, u32)) {
    let pos = |(r, c): (u32, u32)| Pos { story: StoryRef::Body, path: Path(vec![0, r, c, 0]), off: 0 };
    s.sel = Selection { anchor: pos(from), focus: pos(to) };
}

fn table(s: &mut Session) -> &mut Table {
    s.doc.table_mut(StoryRef::Body, &Path(vec![0])).unwrap()
}

fn texts(s: &Session) -> String {
    table_texts(s).iter().map(|row| row.join(" ")).collect::<Vec<_>>().join("/")
}

#[test]
fn rows_move_one_place_with_the_caret_and_undo_puts_them_back() {
    let mut s = table_from("a\tb\nc\td\ne\tf");
    at(&mut s, (0, 1), (0, 1));
    run(&mut s, "table.moveRow", json!({"by": 1}));
    assert_eq!(texts(&s), "c d/a b/e f");
    assert_eq!(s.sel.focus.path, Path(vec![0, 1, 1, 0]));
    run(&mut s, "edit.undo", json!({}));
    assert_eq!(texts(&s), "a b/c d/e f");
    // Two selected rows pass the one above them.
    at(&mut s, (1, 0), (2, 1));
    run(&mut s, "table.moveRow", json!({"by": -1}));
    assert_eq!(texts(&s), "c d/e f/a b");
    assert_eq!((s.sel.anchor.path.clone(), s.sel.focus.path.clone()), (Path(vec![0, 0, 0, 0]), Path(vec![0, 1, 1, 0])));
}

#[test]
fn columns_move_with_their_width() {
    let mut s = table_from("a\tb\tc\nd\te\tf");
    table(&mut s).grid = vec![50.0, 100.0, 150.0];
    at(&mut s, (1, 0), (1, 0));
    run(&mut s, "table.moveColumn", json!({"by": 1}));
    assert_eq!(texts(&s), "b a c/e d f");
    assert_eq!(table(&mut s).grid, vec![100.0, 50.0, 150.0]);
    assert_eq!(s.sel.focus.path, Path(vec![0, 1, 1, 0]));
    at(&mut s, (0, 1), (1, 2));
    run(&mut s, "table.moveColumn", json!({"by": -1}));
    assert_eq!(texts(&s), "a c b/d f e");
}

/// The first column of a right-to-left table is the rightmost: left and right are as seen.
#[test]
fn left_and_right_are_as_seen_in_a_right_to_left_table() {
    let mut s = table_from("a\tb\tc\nd\te\tf");
    table(&mut s).props.bidi_visual = true;
    at(&mut s, (0, 0), (0, 0));
    assert_eq!(can_move(&s), [false, true, true, false]);
    assert!(s.run("table.moveColumn", &json!({"by": 1})).is_err());
    run(&mut s, "table.moveColumn", json!({"by": -1}));
    assert_eq!(texts(&s), "b a c/e d f");
    assert_eq!(s.sel.focus.path, Path(vec![0, 0, 1, 0]));
    run(&mut s, "table.insertColumnRight", json!({}));
    assert_eq!(texts(&s), "b  a c/e  d f");
    assert_eq!(s.sel.focus.path, Path(vec![0, 0, 1, 0]));
    run(&mut s, "edit.undo", json!({}));
    at(&mut s, (0, 1), (0, 1));
    run(&mut s, "table.insertColumnLeft", json!({}));
    assert_eq!(texts(&s), "b a  c/e d  f");
}

/// A column goes from the rows that skip it too, without taking their first cell.
#[test]
fn deleting_a_column_a_row_skips_keeps_its_cells() {
    let mut s = table_from("a\tb\tc\nd\te\tf");
    let t = table(&mut s);
    t.rows[1].cells.remove(0);
    t.rows[1].props.grid_before = 1;
    at(&mut s, (0, 0), (0, 0));
    run(&mut s, "table.deleteColumn", json!({}));
    assert_eq!(texts(&s), "b c/e f");
    assert_eq!(table(&mut s).rows[1].props.grid_before, 0);
}

#[test]
fn the_edges_and_a_bad_step_are_refused_without_an_undo_step() {
    let mut s = table_from("a\tb\nc\td");
    let depth = s.undo_depth();
    let before = s.doc.clone();
    at(&mut s, (0, 0), (0, 0));
    assert_eq!(can_move(&s), [false, true, false, true]);
    for (id, by) in [("table.moveRow", json!(-1)), ("table.moveColumn", json!(-1)), ("table.moveRow", json!(2)), ("table.moveColumn", json!(null))] {
        assert!(s.run(id, &json!({"by": by})).is_err(), "{id} {by}");
    }
    at(&mut s, (1, 1), (1, 1));
    assert_eq!(can_move(&s), [true, false, true, false]);
    for id in ["table.moveRow", "table.moveColumn"] {
        assert!(s.run(id, &json!({"by": 1})).is_err(), "{id}");
    }
    assert_eq!((s.doc.clone(), s.undo_depth()), (before, depth));
}

#[test]
fn a_merged_cell_moves_whole_or_not_at_all() {
    let mut s = table_from("a\tb\n\tc\nd\te");
    table(&mut s).rows[0].cells[0].props.vmerge = VMerge::Restart;
    table(&mut s).rows[1].cells[0].props.vmerge = VMerge::Continue;
    let before = s.doc.clone();
    for row in [0, 1, 2] {
        at(&mut s, (row, 1), (row, 1));
        assert!(s.run("table.moveRow", &json!({"by": if row == 0 { 1 } else { -1 }})).is_err(), "row {row}");
    }
    assert_eq!(s.doc, before);
    // Both its rows together pass the row below, and its column moves with it.
    at(&mut s, (0, 1), (1, 1));
    run(&mut s, "table.moveRow", json!({"by": 1}));
    assert_eq!(texts(&s), "d e/a b/ c");
    at(&mut s, (1, 0), (1, 0));
    run(&mut s, "table.moveColumn", json!({"by": 1}));
    assert_eq!(texts(&s), "e d/b a/c ");
    assert_eq!(table(&mut s).rows[2].cells[1].props.vmerge, VMerge::Continue);
}

#[test]
fn a_cell_merged_across_moves_only_with_all_its_columns() {
    let mut s = table_from("a\tb\tc\nd\te\tf");
    let t = table(&mut s);
    t.rows[0].cells.remove(1);
    t.rows[0].cells[0].props.span = 2;
    at(&mut s, (1, 0), (1, 0));
    assert!(s.run("table.moveColumn", &json!({"by": 1})).is_err());
    // From the merged cell the whole block passes the last column.
    at(&mut s, (0, 0), (0, 0));
    run(&mut s, "table.moveColumn", json!({"by": 1}));
    assert_eq!(texts(&s), "c a/f d e");
    assert_eq!(s.sel.focus.path, Path(vec![0, 0, 1, 0]));
}

/// The moved cells stay a cell selection: Delete after the move empties those and no others,
/// where a plain selection between their corners would take the cells between them too.
#[test]
fn moved_cells_stay_selected_as_cells() {
    let mut s = table_from("a\tb\tc\nd\te\tf\ng\th\ti");
    let corner = |r: u32, c: u32| json!({"story": "body", "path": [0, r, c, 0], "off": 0});
    let pick = |s: &mut Session, from: (u32, u32), to: (u32, u32)| {
        run(s, "caret.set", json!({"pos": corner(from.0, from.1)}));
        run(s, "caret.set", json!({"pos": corner(to.0, to.1), "extend": true}));
    };
    pick(&mut s, (0, 0), (1, 0));
    run(&mut s, "table.moveColumn", json!({"by": 1}));
    assert_eq!(texts(&s), "b a c/e d f/h g i");
    assert_eq!(s.cell_range().map(|r| (r.rows, r.cols)), Some(((0, 1), (1, 1))));
    run(&mut s, "text.delete", json!({}));
    assert_eq!(texts(&s), "b  c/e  f/h g i");
    run(&mut s, "edit.undo", json!({}));
    run(&mut s, "edit.undo", json!({}));
    assert_eq!(texts(&s), "a b c/d e f/g h i", "one undo step each");
    pick(&mut s, (1, 1), (2, 1));
    run(&mut s, "table.moveRow", json!({"by": -1}));
    assert_eq!(texts(&s), "d e f/g h i/a b c");
    run(&mut s, "text.delete", json!({}));
    assert_eq!(texts(&s), "d  f/g  i/a b c");
}

/// Rows and cells are counted in the caret's table: a selection that starts in another one, or in
/// the text above, moves nothing.
#[test]
fn a_selection_out_of_the_table_moves_nothing() {
    let mut s = table_from("a\tb\tc\nd\te\tf\ng\th\ti");
    let other = s.doc.body[0].clone();
    s.doc.body.push(wordcraft_doc::para_block(wordcraft_doc::Paragraph::with_text("between", Default::default())));
    s.doc.body.push(other);
    let second = s.doc.body.len() as u32 - 1;
    let pos = |path: Vec<u32>| Pos { story: StoryRef::Body, path: Path(path), off: 0 };
    for from in [vec![0, 2, 2, 0], vec![second - 1]] {
        s.sel = Selection { anchor: pos(from.clone()), focus: pos(vec![second, 1, 1, 0]) };
        assert_eq!(can_move(&s), [false; 4], "{from:?}");
        let (before, depth) = (s.doc.clone(), s.undo_depth());
        for id in ["table.moveRow", "table.moveColumn"] {
            assert!(s.run(id, &json!({"by": 1})).is_err(), "{id} {from:?}");
        }
        assert_eq!((&s.doc, s.undo_depth()), (&before, depth));
    }
}

/// A content control around two cells keeps them side by side; one around a single cell goes with it.
#[test]
fn a_content_control_around_cells_is_not_cut() {
    use wordcraft_doc::control::{ContentControl, ControlKind};
    let mut s = table_from("a\tb\tc\nd\te\tf");
    let control = || ContentControl::new(ControlKind::default());
    table(&mut s).rows[0].cells[1].controls.open.push(control());
    table(&mut s).rows[0].cells[2].controls.close = 1;
    at(&mut s, (1, 0), (1, 0));
    assert_eq!(can_move(&s), [true, false, false, false]);
    let before = s.doc.clone();
    assert!(s.run("table.moveColumn", &json!({"by": 1})).is_err());
    assert_eq!(s.doc, before);
    table(&mut s).rows[0].cells[2].controls.close = 0;
    table(&mut s).rows[0].cells[1].controls.close = 1;
    run(&mut s, "table.moveColumn", json!({"by": 1}));
    assert_eq!(texts(&s), "b a c/e d f");
    assert_eq!(table(&mut s).rows[0].cells[0].controls.close, 1);
}

/// With Track Changes on, rows and columns that change places are the same rows and columns: no
/// formatting change is recorded, and rejecting everything leaves the table as the move made it.
#[test]
fn a_move_records_no_formatting_change() {
    use wordcraft_doc::props::Rgb;
    let dressed = || {
        let mut s = table_from("a\tb\tc\n\t\td\ne\tf\tg");
        let t = table(&mut s);
        t.rows[0].props.header = true;
        t.rows[0].props.height = Some(40.0);
        t.rows[0].cells[0].props.shading = Rgb::parse("FFCC00");
        // Two empty cells formatted differently: their paragraphs have the same text.
        for (cell, align) in [(0, wordcraft_doc::props::Align::Center), (1, wordcraft_doc::props::Align::Right)] {
            if let wordcraft_doc::Block::Para(p) = std::sync::Arc::make_mut(&mut t.rows[1].cells[cell].blocks[0]) {
                p.props.align = Some(align);
            }
        }
        s
    };
    for (id, params) in
        [("table.moveRow", json!({"by": 1})), ("table.moveColumn", json!({"by": 1})), ("table.sort", json!({"header": false, "descending": true}))]
    {
        let (mut plain, mut tracked) = (dressed(), dressed());
        let widths = table(&mut plain).grid.clone();
        assert!(widths.windows(2).all(|w| (w[0] - w[1]).abs() < 0.01), "{widths:?}");
        run(&mut tracked, "review.trackChanges", json!({"value": true}));
        for s in [&mut plain, &mut tracked] {
            at(s, (0, 0), (0, 0));
            run(s, id, params.clone());
        }
        assert_ne!(texts(&plain), texts(&dressed()), "{id}");
        assert!(tracked.doc.revisions.is_empty(), "{id}: {:?}", tracked.doc.revisions);
        assert_eq!(table(&mut tracked), table(&mut plain), "{id}");
        run(&mut tracked, "review.rejectAll", json!({}));
        assert_eq!(table(&mut tracked), table(&mut plain), "{id}: reject all");
    }
}

/// A formatting change already tracked on a row goes where the row goes, also through a file, and
/// rejecting it gives that row back its formatting.
#[test]
fn a_tracked_formatting_change_moves_with_its_row() {
    for (id, params) in [("table.moveRow", json!({"by": 1})), ("table.sort", json!({"header": false, "descending": true}))] {
        let mut s = table_from("a\tb\nc\td");
        run(&mut s, "review.trackChanges", json!({"value": true}));
        at(&mut s, (0, 0), (0, 0));
        run(&mut s, "table.shading", json!({"color": "FFCC00"}));
        run(&mut s, "table.rowHeight", json!({"height": 40}));
        let count = s.doc.revisions.len();
        assert!(count > 0 && table(&mut s).rows[0].props.fmt_change.is_some());
        run(&mut s, id, params);
        assert_eq!((texts(&s).as_str(), s.doc.revisions.len()), ("c d/a b", count), "{id}");
        let mut reread = Session::new(wordcraft_docx::read(&wordcraft_docx::write(&s.doc).unwrap()).unwrap());
        for (s, from) in [(&mut s, "session"), (&mut reread, "file")] {
            let t = table(s);
            let carried = |r: usize| (t.rows[r].props.fmt_change.is_some(), t.rows[r].cells[0].props.fmt_change.is_some());
            assert_eq!((carried(0), carried(1)), ((false, false), (true, true)), "{id} {from}");
            assert!(t.rows[1].cells[0].props.shading.is_some() && t.rows[1].props.height == Some(40.0), "{id} {from}");
            run(s, "review.rejectAll", json!({}));
            assert_eq!(texts(s), "c d/a b", "{id} {from}");
            let t = table(s);
            assert!(t.rows.iter().all(|r| r.props.height.is_none() && r.cells.iter().all(|c| c.props.shading.is_none())), "{id} {from}");
        }
    }
}
