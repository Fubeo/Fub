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
