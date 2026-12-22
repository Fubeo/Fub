//! Fub: cells a pane chose, kept while another pane works on the document (`Session::keep_cells`).

use super::{run, table_from, table_texts};
use crate::{KeptCells, Selection, Session};
use serde_json::{Value, json};
use wordcraft_doc::{Path, Pos, StoryRef};

fn pos(path: &[u32], off: usize) -> Pos {
    Pos { story: StoryRef::Body, path: Path(path.to_vec()), off }
}

/// Another pane's command at `path`, with its own selection.
fn other(s: &mut Session, path: &[u32], id: &str, v: Value) {
    s.choose_text(Selection::caret(pos(path, 0)));
    run(s, id, v);
}

/// The cells between two (row, cell) of the table at block `block`, chosen with Shift+click.
fn choose(s: &mut Session, block: u32, from: (u32, u32), to: (u32, u32)) -> KeptCells {
    s.choose_text(Selection::caret(pos(&[block, from.0, from.1, 0], 0)));
    run(s, "caret.set", json!({"pos": pos(&[block, to.0, to.1, 0], 0), "extend": true}));
    s.keep_cells().expect("whole cells")
}

/// 3 × 3, the first column's upper two cells chosen.
fn chosen() -> (Session, KeptCells) {
    let mut s = table_from("a\tb\tc\nd\te\tf\ng\th\ti");
    let kept = choose(&mut s, 0, (0, 0), (1, 0));
    (s, kept)
}

fn texts(s: &Session) -> String {
    table_texts(s).iter().map(|row| row.join(" ")).collect::<Vec<_>>().join("/")
}

#[test]
fn another_panes_typing_leaves_the_chosen_cells_alone() {
    let (mut s, kept) = chosen();
    other(&mut s, &[0, 2, 2, 0], "text.insert", json!({"text": "x"}));
    assert!(s.cell_range().is_none());
    assert!(s.choose_kept(&kept));
    run(&mut s, "text.delete", json!({}));
    assert_eq!(texts(&s), " b c/ e f/g h xi");
}

#[test]
fn undo_in_another_pane_leaves_them_too() {
    let (mut s, kept) = chosen();
    other(&mut s, &[0, 0, 0, 0], "text.insert", json!({"text": "x"}));
    run(&mut s, "edit.undo", json!({}));
    s.choose_text(Selection::caret(pos(&[0, 2, 2, 0], 0)));
    assert!(s.choose_kept(&kept));
    run(&mut s, "text.delete", json!({}));
    assert_eq!(texts(&s), " b c/ e f/g h i");
}

#[test]
fn a_chosen_cell_typed_into_is_still_chosen() {
    let (mut s, kept) = chosen();
    other(&mut s, &[0, 0, 0, 0], "text.insert", json!({"text": "x"}));
    assert!(s.choose_kept(&kept));
    run(&mut s, "text.delete", json!({}));
    assert_eq!(texts(&s), " b c/ e f/g h i");
    run(&mut s, "edit.undo", json!({}));
    assert_eq!(texts(&s), "xa b c/d e f/g h i");
}

#[test]
fn rows_columns_and_paragraphs_added_before_them_move_them() {
    let (mut s, kept) = chosen();
    other(&mut s, &[0, 0, 1, 0], "table.insertRowAbove", json!({}));
    assert!(s.choose_kept(&kept));
    assert_eq!(s.cell_range().map(|r| (r.rows, r.cols)), Some(((1, 2), (0, 0))));
    let kept = s.keep_cells().unwrap();
    other(&mut s, &[0, 0, 0, 0], "table.insertColumnLeft", json!({}));
    assert!(s.choose_kept(&kept));
    assert_eq!(s.cell_range().map(|r| (r.rows, r.cols)), Some(((1, 2), (1, 1))));
    let kept = s.keep_cells().unwrap();
    s.doc.insert_block(StoryRef::Body, &Path(vec![0]), wordcraft_doc::Block::Para(wordcraft_doc::Paragraph::new())).unwrap();
    s.touch();
    assert!(s.choose_kept(&kept));
    assert_eq!(s.cell_range().map(|r| r.table.clone()), Some(Path(vec![1])));
    run(&mut s, "text.delete", json!({}));
    assert_eq!(texts(&s), "   /  b c/  e f/ g h i");
}

/// None of these may fall back on the text between the two corners.
#[test]
fn cells_that_cant_be_told_any_more_become_a_caret() {
    let gone: [(&[u32], &str, Value); 6] = [
        // A row in the middle of them.
        (&[0, 0, 1, 0], "table.insertRowBelow", json!({})),
        // The rows change places: every paragraph is new.
        (&[0, 1, 1, 0], "table.moveRow", json!({"by": 1})),
        (&[0, 1, 1, 0], "table.deleteRow", json!({})),
        (&[0, 0, 0, 0], "table.deleteColumn", json!({})),
        (&[0, 0, 0, 0], "table.deleteTable", json!({})),
        (&[0, 0, 0, 0], "document.setText", json!({"text": "new"})),
    ];
    for (path, id, v) in gone {
        let (mut s, kept) = chosen();
        other(&mut s, path, id, v);
        assert!(!s.choose_kept(&kept), "{id}");
        assert!(s.sel.is_collapsed() && s.cell_range().is_none() && s.column_segments().is_none(), "{id}");
    }
}

#[test]
fn cells_joined_with_one_nobody_chose_become_a_caret() {
    let (mut s, kept) = chosen();
    choose(&mut s, 0, (0, 0), (0, 1));
    run(&mut s, "table.merge", json!({}));
    assert!(!s.choose_kept(&kept));
    assert!(s.sel.is_collapsed());
}

/// The same text selection, in a pane that chose no cells: Delete must not empty them.
#[test]
fn a_text_selection_with_the_same_ends_isnt_the_cells() {
    let (mut s, _) = chosen();
    let sel = s.sel.clone();
    s.choose_text(sel.clone());
    assert_eq!(s.sel, sel);
    assert!(s.cell_range().is_none() && s.column_segments().is_none());
}

#[test]
fn shift_and_an_arrow_go_on_from_where_the_selection_was() {
    let (mut s, kept) = chosen();
    let ends = s.sel_ends().clone();
    other(&mut s, &[0, 2, 2, 0], "text.insert", json!({"text": "x"}));
    assert!(s.choose_kept(&kept));
    assert_eq!(s.sel_ends(), &ends);
    run(&mut s, "caret.down", json!({"extend": true}));
    assert_eq!(s.cell_range().map(|r| (r.rows, r.cols)), Some(((0, 2), (0, 0))));
}

/// A copy of the table has the same paragraphs: it is never taken for the table.
#[test]
fn a_copy_of_the_table_isnt_the_table() {
    let mut s = table_from("a\tb\nc\td");
    let copy = s.doc.body[0].clone();
    s.doc.body.push(copy);
    s.touch();
    let kept = choose(&mut s, 0, (0, 0), (1, 0));
    s.doc.body.remove(0);
    s.touch();
    assert!(!s.choose_kept(&kept));
}

#[test]
fn cells_of_a_nested_table_are_followed_in_it() {
    let mut s = table_from("a\tb\nc\td");
    let inner = s.doc.body[0].clone();
    let mut inner = std::sync::Arc::unwrap_or_clone(inner);
    if let wordcraft_doc::Block::Table(t) = &mut inner {
        for cell in t.rows.iter_mut().flat_map(|r| &mut r.cells) {
            cell.blocks = vec![std::sync::Arc::new(wordcraft_doc::Block::Para(wordcraft_doc::Paragraph::with_text("n", Default::default())))];
        }
    }
    s.doc.table_mut(StoryRef::Body, &Path(vec![0])).unwrap().rows[0].cells[0].blocks.insert(0, std::sync::Arc::new(inner));
    s.touch();
    s.choose_text(Selection::caret(pos(&[0, 0, 0, 0, 0, 0, 0], 0)));
    run(&mut s, "caret.set", json!({"pos": pos(&[0, 0, 0, 0, 1, 0, 0], 0), "extend": true}));
    let kept = s.keep_cells().unwrap();
    other(&mut s, &[0, 0, 1, 0], "table.insertRowAbove", json!({}));
    assert!(s.choose_kept(&kept));
    assert_eq!(s.cell_range().map(|r| r.table.clone()), Some(Path(vec![0, 1, 0, 0])));
}
