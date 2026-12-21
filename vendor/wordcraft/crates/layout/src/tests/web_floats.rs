//! The continuous views wrap the text around a floating object as a printed page does (Fub's
//! vendored copy, patch `0006`): the web page is one long page, so the object is placed from its
//! paragraph's top, kept inside the column, and the text and the paragraphs after it go around it.

use super::rect_shape;
use crate::{DocLayout, LayoutCache, LayoutOptions, Placed, Rect, StoryRef, ViewMode, layout};
use wordcraft_doc::para::{Anchor, Float, FloatAlign, Wrap};
use wordcraft_doc::{Document, Paragraph, Pos, para_block};

const TEXT: &str = "Il trasportatore porta la cassa in sala la seconda settimana di marzo, la apre davanti al \
                    restauratore e firma il verbale di consegna con la direzione del museo prima di ripartire.";

/// Three paragraphs of [`TEXT`]; the first holds a 150 by 100 pt rectangle placed by `float`.
fn document(float: Float) -> Document {
    let mut d = Document::new();
    d.body = (0..3).map(|_| para_block(Paragraph::with_text(TEXT, Default::default()))).collect();
    d.insert_object(&Pos::body(0, 0), rect_shape(150.0, 100.0, float), &Default::default()).unwrap();
    d
}

fn web(d: &Document, width: f32) -> DocLayout {
    layout(d, &mut LayoutCache::new(), &LayoutOptions { view: ViewMode::Web, web_width: width, ..Default::default() })
}

/// The rectangle and, for each body paragraph, its lines as (top, left, right) on the page.
fn placed(l: &DocLayout) -> (Rect, Vec<Vec<(f32, f32, f32)>>) {
    assert_eq!(l.pages.len(), 1, "the web view is one page");
    let mut shape = None;
    let mut paras = vec![Vec::new(); 3];
    for item in &l.pages[0].items {
        match item {
            Placed::Shape { rect, .. } => shape = Some(*rect),
            Placed::Lines { story: StoryRef::Body, path, para, l0, l1, x, y, .. } => {
                let first = para.lines[*l0].top;
                for line in &para.lines[*l0..*l1] {
                    paras[path.0[0] as usize].push((y + line.top - first, x + line.left, x + line.right));
                }
            }
            _ => {}
        }
    }
    (shape.expect("the rectangle is drawn"), paras)
}

/// No line whose row the rectangle crosses runs into it.
fn assert_around(shape: Rect, paras: &[Vec<(f32, f32, f32)>]) {
    for (top, left, right) in paras.iter().flatten() {
        let crosses = *top < shape.bottom() - 0.5 && top + 10.0 > shape.y + 0.5;
        assert!(!crosses || *right <= shape.x + 0.5 || *left >= shape.right() - 0.5, "line at {top} ({left}..{right}) under {shape:?}");
    }
}

#[test]
fn the_text_goes_around_a_float_in_the_web_view() {
    let float = Float { wrap: Wrap::Square, h_rel: Anchor::Margin, h_align: Some(FloatAlign::End), v_rel: Anchor::Paragraph, ..Default::default() };
    let (shape, paras) = placed(&web(&document(float), 436.0));
    // The column runs from 18 to 418 pt.
    assert!((shape.right() - 418.0).abs() < 0.5, "on the column's right edge: {shape:?}");
    assert_around(shape, &paras);
    // Beside it the lines are shorter; below it, as wide as the column again.
    let beside = paras[0].iter().filter(|l| l.0 < shape.bottom()).count();
    assert!(beside >= 2, "{beside} lines beside the rectangle");
    assert!(paras.iter().flatten().any(|l| l.0 >= shape.bottom() && l.2 > shape.x + 1.0), "the text takes the whole column below it");
}

#[test]
fn a_float_placed_down_the_page_starts_at_its_paragraph_in_the_web_view() {
    // 600 pt down the page and 500 across: on the web page, at its paragraph and inside the column.
    let float = Float { wrap: Wrap::Square, h_rel: Anchor::Page, x: 500.0, v_rel: Anchor::Page, y: 600.0, ..Default::default() };
    let (shape, paras) = placed(&web(&document(float), 336.0));
    let top = paras[0][0].0;
    assert!((shape.y - top).abs() < 1.0, "at its paragraph's top {top}: {shape:?}");
    assert!(shape.x >= 18.0 - 0.5 && shape.right() <= 318.0 + 0.5, "inside the column 18..318: {shape:?}");
    assert_around(shape, &paras);
}

#[test]
fn a_float_wider_than_the_column_keeps_its_left_edge_and_pushes_the_text_below() {
    let float = Float { wrap: Wrap::TopAndBottom, h_rel: Anchor::Column, v_rel: Anchor::Paragraph, ..Default::default() };
    let (shape, paras) = placed(&web(&document(float), 150.0));
    assert!((shape.x - 18.0).abs() < 0.5, "from the column's left edge: {shape:?}");
    assert!(paras[0][0].0 >= shape.bottom() - 0.5, "the first line below it: {:?}, {shape:?}", paras[0][0]);
}

#[test]
fn the_printed_page_places_the_float_as_before() {
    // The patch is the web view's: on a page, the 600 pt down still counts from the page's top.
    let float = Float { wrap: Wrap::Square, h_rel: Anchor::Page, x: 400.0, v_rel: Anchor::Page, y: 600.0, ..Default::default() };
    let l = layout(&document(float), &mut LayoutCache::new(), &LayoutOptions::default());
    let shape = l.pages[0].items.iter().find_map(|i| if let Placed::Shape { rect, .. } = i { Some(*rect) } else { None }).unwrap();
    assert!((shape.y - 600.0).abs() < 0.5 && (shape.x - 400.0).abs() < 0.5, "{shape:?}");
}
