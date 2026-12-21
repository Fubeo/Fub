//! The web view fits a table wider than its column into it, as the reading view does (Fub's
//! vendored copy, patch `0007`): the column follows the window, and past its edge the table
//! would be cut off.

use crate::{LayoutCache, LayoutOptions, Placed, StoryRef, ViewMode, layout};
use wordcraft_doc::props::Align;
use wordcraft_doc::{Block, Document, Path, Table};

/// The left and right edges of the table's cells, and the column's.
fn edges(fixed: bool, indent: f32, align: Option<Align>, view: ViewMode) -> ((f32, f32), (f32, f32)) {
    let mut d = Document::from_text("Before.");
    let mut t = Table::new(2, 4, 468.0);
    t.props.fixed = fixed;
    t.props.indent = Some(indent);
    t.props.align = align;
    d.insert_block(StoryRef::Body, &Path::top(1), Block::Table(t)).unwrap();
    let l = layout(&d, &mut LayoutCache::new(), &LayoutOptions { view, web_width: 360.0, ..Default::default() });
    let p = &l.pages[0];
    let cells = p.items.iter().filter_map(|i| if let Placed::Cell { rect, .. } = i { Some(*rect) } else { None });
    let cells = cells.fold((f32::MAX, 0.0f32), |(l, r), c| (l.min(c.x), r.max(c.x + c.w)));
    (cells, (p.body.x, p.body.x + p.body.w))
}

#[test]
fn the_web_view_fits_a_wide_table_to_its_column() {
    crate::test_fonts();
    for fixed in [false, true] {
        for (indent, align) in [(0.0, None), (36.0, None), (-20.0, None), (0.0, Some(Align::Center)), (0.0, Some(Align::Right))] {
            let ((left, right), (x0, x1)) = edges(fixed, indent, align, ViewMode::Web);
            assert!(right > left, "cells placed");
            let case = format!("fixed {fixed}, indent {indent}, {align:?}");
            assert!(left >= x0 - 0.5 && right <= x1 + 0.5, "{case}: cells {left}..{right}, column {x0}..{x1}");
        }
    }
}

#[test]
fn a_printed_page_keeps_the_table_width() {
    crate::test_fonts();
    let ((left, right), _) = edges(true, 0.0, None, ViewMode::Print);
    assert!((right - left - 468.0).abs() < 1.0, "{left}..{right}");
}
