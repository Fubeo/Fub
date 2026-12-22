//! Synthetic regressions for the Mac paragraph-formatting matrix in #5964.
//! `select.text` selects within one paragraph. `mark=true` below approximates a
//! paragraph-mark selection by ending at offset zero of the next paragraph;
//! it exercises the cross-paragraph branch, not UI paragraph-mark selection.
//! A dash in the native reference matrix means unmeasured, not preservation.

use super::*;

/// Copy Formatting and the brush distinguish partial and whole paragraph sources and targets.
#[test]
fn format_painter_paragraph_selection_matrix() {
    use wordcraft_doc::props::Align;
    for brush in [false, true] {
        for (source, mark) in [("Source", false), ("Source alpha beta.", false), ("Source alpha beta.", true)] {
            for target in ["Target", "middle", "Target first middle last."] {
                let mut s = s();
                run(&mut s, "document.setText", json!({"text": "Source alpha beta.\nTarget first middle last."}));
                run(&mut s, "select.text", json!({"text": "Source alpha beta."}));
                run(&mut s, "para.alignCenter", json!({}));
                run(&mut s, "select.text", json!({"text": source}));
                if mark {
                    s.sel.focus = Pos { story: StoryRef::Body, path: s.doc.para_paths(StoryRef::Body)[1].clone(), off: 0 };
                }
                run(&mut s, if brush { "edit.formatPainter" } else { "edit.copyFormat" }, json!({}));
                run(&mut s, "select.text", json!({"text": target}));
                run(&mut s, "edit.pasteFormat", json!({}));
                let expected = source == "Source alpha beta." && (brush || target == "Target first middle last.");
                assert_eq!(
                    s.doc.para_at(&s.sel.focus).unwrap().props.align == Some(Align::Center),
                    expected,
                    "brush={brush}, source={source:?}, mark={mark}, target={target:?}"
                );
            }
        }
    }
}

/// Paste Formatting applies captured paragraph properties at carets and across touched paragraphs.
#[test]
fn paste_format_paragraph_carets_and_cross_paragraph_targets() {
    use wordcraft_doc::props::Align;
    for source_kind in ["partial", "whole", "caret"] {
        for target_kind in ["caret", "cross", "whole_mark"] {
            let mut s = s();
            run(&mut s, "document.setText", json!({"text": "Source alpha beta.\nTarget first middle last.\nSecond target paragraph."}));
            run(&mut s, "select.text", json!({"text": "Source alpha beta."}));
            run(&mut s, "para.alignCenter", json!({}));
            if source_kind == "partial" {
                run(&mut s, "select.text", json!({"text": "Source"}));
            } else if source_kind == "caret" {
                s.sel = crate::Selection::caret(Pos { off: 3, ..s.sel.anchor.clone() });
            }
            run(&mut s, "edit.copyFormat", json!({}));
            if target_kind == "cross" {
                // select.text searches inside a paragraph; construct the cross-paragraph
                // range explicitly, matching the native first-word to second-word selection.
                let paths = s.doc.para_paths(StoryRef::Body);
                s.sel = crate::Selection {
                    anchor: Pos { story: StoryRef::Body, path: paths[1].clone(), off: 7 },
                    focus: Pos { story: StoryRef::Body, path: paths[2].clone(), off: 13 },
                };
            } else if target_kind == "whole_mark" {
                run(&mut s, "select.text", json!({"text": "Target first middle last."}));
                s.sel.focus = Pos { story: StoryRef::Body, path: s.doc.para_paths(StoryRef::Body)[2].clone(), off: 0 };
            } else {
                run(&mut s, "select.text", json!({"text": "middle"}));
                s.sel = crate::Selection::caret(s.sel.anchor.clone());
            }
            let (a, b) = s.sel.ordered();
            run(&mut s, "edit.pasteFormat", json!({}));
            // An offset-zero end is outside the formatted target paragraphs.
            let targets = if target_kind == "whole_mark" { vec![&a] } else { vec![&a, &b] };
            for p in targets {
                assert_eq!(
                    s.doc.para_at(p).unwrap().props.align == Some(Align::Center),
                    source_kind != "partial",
                    "source_kind={source_kind}, target_kind={target_kind}"
                );
            }
            if target_kind == "whole_mark" {
                assert_ne!(s.doc.para_at(&b).unwrap().props.align, Some(Align::Center), "offset-zero endpoint paragraph is outside the target");
            }
            if source_kind != "partial" {
                run(&mut s, "edit.undo", json!({}));
                assert_ne!(s.doc.para_at(&a).unwrap().props.align, Some(Align::Center), "paragraph changes are undoable");
            }
        }
    }
}

#[test]
fn a_used_up_brush_keeps_its_pick_but_partial_paste_keeps_the_target_alignment() {
    use wordcraft_doc::props::Align;
    let mut s = s();
    run(&mut s, "document.setText", json!({"text": "Source paragraph.\nPaint one.\nPaste two."}));
    run(&mut s, "select.text", json!({"text": "Source paragraph."}));
    run(&mut s, "para.alignCenter", json!({}));
    run(&mut s, "format.bold", json!({}));
    run(&mut s, "edit.formatPainter", json!({}));

    run(&mut s, "select.text", json!({"text": "Paint"}));
    run(&mut s, "edit.pasteFormat", json!({}));
    assert_eq!(s.doc.para_at(&s.sel.focus).unwrap().props.align, Some(Align::Center));

    run(&mut s, "select.text", json!({"text": "Paste"}));
    run(&mut s, "edit.pasteFormat", json!({}));
    assert_eq!(s.run("format.state", &json!({})).unwrap()["bold"], json!(true));
    assert_ne!(s.doc.para_at(&s.sel.focus).unwrap().props.align, Some(Align::Center));
}

/// Paste Formatting on whole cells formats all of them, and only them, in one undo step; the cells
/// stay selected (it used to format one word of the first).
#[test]
fn pasting_a_format_on_cells_formats_every_one() {
    use wordcraft_doc::props::Align;
    for brush in [false, true] {
        let mut s = table_from("look\tone two\tc\nd\tthree four\tf\ng\t\ti");
        let corner = |r: u32, c: u32| json!({"story": "body", "path": [0, r, c, 0], "off": 0});
        run(&mut s, "select.text", json!({"text": "look"}));
        run(&mut s, "format.bold", json!({}));
        run(&mut s, "para.alignCenter", json!({}));
        run(&mut s, if brush { "edit.formatPainter" } else { "edit.copyFormat" }, json!({}));
        run(&mut s, "caret.set", json!({"pos": corner(0, 1)}));
        run(&mut s, "caret.set", json!({"pos": corner(2, 1), "extend": true}));
        let (range, depth, before) = (s.cell_range().cloned(), s.undo_depth(), s.doc.clone());
        assert!(range.is_some());
        run(&mut s, "edit.pasteFormat", json!({}));
        let looks = |s: &Session| -> Vec<Vec<bool>> {
            let t = s.doc.body.iter().find_map(|b| b.as_table()).unwrap();
            let painted = |c: &wordcraft_doc::Cell| {
                let p = c.blocks[0].as_para().unwrap();
                let bold = if p.is_empty() { p.mark.bold == Some(true) } else { p.run_ranges().all(|(_, x)| x.bold == Some(true)) };
                assert_eq!(bold, p.props.align == Some(Align::Center), "{:?}", p.text);
                bold
            };
            t.rows.iter().map(|r| r.cells.iter().map(painted).collect()).collect()
        };
        assert_eq!(looks(&s), [[true, true, false], [false, true, false], [false, true, false]], "brush={brush}");
        assert_eq!((s.cell_range().cloned(), s.undo_depth()), (range, depth + 1));
        run(&mut s, "edit.undo", json!({}));
        assert!(s.doc.same_content(&before));
    }
}
