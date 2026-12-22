//! Fub: Merge Cells joins a rectangle of the grid or nothing; Split Cells stays in one table.

use super::{run, table_from, table_spans, table_texts, table_vmerge};
use crate::{Selection, Session};
use serde_json::json;
use wordcraft_doc::props::VMerge;
use wordcraft_doc::{Path, Pos, StoryRef, Table};

fn pos(r: u32, c: u32) -> Pos {
    Pos { story: StoryRef::Body, path: Path(vec![0, r, c, 0]), off: 0 }
}

fn pick(s: &mut Session, from: (u32, u32), to: (u32, u32)) {
    run(s, "caret.set", json!({"pos": pos(from.0, from.1)}));
    run(s, "caret.set", json!({"pos": pos(to.0, to.1), "extend": true}));
}

fn table(s: &mut Session) -> &mut Table {
    s.doc.table_mut(StoryRef::Body, &Path(vec![0])).unwrap()
}

/// The command refuses and leaves the document and the undo history alone.
fn refuses(s: &mut Session, id: &str) {
    let (before, depth) = (s.doc.clone(), s.undo_depth());
    assert!(s.run(id, &json!({})).is_err(), "{id}");
    assert_eq!((&s.doc, s.undo_depth()), (&before, depth), "{id}");
}

#[test]
fn a_rectangle_merges_in_one_undo_step() {
    let mut s = table_from("a\tb\tc\nd\te\tf");
    pick(&mut s, (1, 1), (0, 0));
    let depth = s.undo_depth();
    run(&mut s, "table.merge", json!({}));
    assert_eq!(table_spans(&s), [[2, 1], [2, 1]]);
    assert_eq!(table_vmerge(&s), [[VMerge::Restart, VMerge::None], [VMerge::Continue, VMerge::None]]);
    assert_eq!(s.undo_depth(), depth + 1);
    run(&mut s, "edit.undo", json!({}));
    assert_eq!(table_texts(&s), [["a", "b", "c"], ["d", "e", "f"]]);
}

/// "a" spans the columns of "d" and "e": the cells from "e" up to "c" take in "a", and one cell of
/// them would run over "d", which nobody chose.
#[test]
fn cells_with_other_edges_in_another_row_do_not_merge() {
    let mut s = table_from("a\tb\tc\nd\te\tf");
    let row = &mut table(&mut s).rows[0];
    row.cells.remove(1);
    row.cells[0].props.span = 2;
    pick(&mut s, (1, 1), (0, 1));
    refuses(&mut s, "table.merge");
    // The whole width has the same edges in both rows.
    pick(&mut s, (0, 0), (1, 2));
    run(&mut s, "table.merge", json!({}));
    assert_eq!(table_spans(&s), [[3], [3]]);
}

/// Joining "b" with the merged cell beside it would leave that cell's second row without its start.
#[test]
fn a_cell_merged_down_is_not_cut() {
    for (from, to) in [((0, 0), (0, 1)), ((1, 0), (1, 1)), ((1, 0), (2, 1))] {
        let mut s = table_from("a\tb\nc\td\ne\tf");
        table(&mut s).rows[0].cells[0].props.vmerge = VMerge::Restart;
        table(&mut s).rows[1].cells[0].props.vmerge = VMerge::Continue;
        s.sel = Selection { anchor: pos(from.0, from.1), focus: pos(to.0, to.1) };
        refuses(&mut s, "table.merge");
    }
}

#[test]
fn a_content_control_around_a_cell_is_not_lost() {
    let controlled = |r: usize, c: usize| {
        let mut s = table_from("a\tb\nc\td");
        let controls = &mut table(&mut s).rows[r].cells[c].controls;
        controls.open.push(wordcraft_doc::ContentControl::new(wordcraft_doc::ControlKind::default()));
        controls.close = 1;
        s
    };
    // The first cell of the second row too: its text goes up into the merged cell.
    for (r, c, to) in [(0, 1, (0, 1)), (1, 0, (1, 0)), (1, 0, (1, 1)), (1, 1, (1, 1))] {
        let mut s = controlled(r, c);
        pick(&mut s, (0, 0), to);
        assert!(!crate::cmd::table::can_merge(&s), "{r} {c}");
        refuses(&mut s, "table.merge");
    }
    // Around the first cell the control stays, with all the text in it.
    let mut s = controlled(0, 0);
    pick(&mut s, (0, 0), (1, 0));
    run(&mut s, "table.merge", json!({}));
    let first = &table(&mut s).rows[0].cells[0];
    assert_eq!((first.controls.open.len(), first.controls.close, first.blocks.len()), (1, 1, 2));
}

#[test]
fn a_selection_out_of_the_table_neither_merges_nor_splits() {
    let mut s = table_from("a\tb\nc\td");
    let other = s.doc.body[0].clone();
    s.doc.body.push(wordcraft_doc::para_block(wordcraft_doc::Paragraph::with_text("between", Default::default())));
    s.doc.body.push(other);
    let second = s.doc.body.len() as u32 - 1;
    let to = Pos { story: StoryRef::Body, path: Path(vec![second, 1, 1, 0]), off: 0 };
    for from in [vec![0, 0, 0, 0], vec![second - 1]] {
        let anchor = Pos { story: StoryRef::Body, path: Path(from), off: 0 };
        s.sel = Selection { anchor, focus: to.clone() };
        refuses(&mut s, "table.merge");
        refuses(&mut s, "table.split");
    }
}
