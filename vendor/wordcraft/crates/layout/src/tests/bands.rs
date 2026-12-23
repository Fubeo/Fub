//! A band of a page ([`crate::display::Band`]) draws all that shows inside it, as the whole page
//! draws it and in its order, and little more than that.

use super::*;
use crate::display::{Band, DisplayOptions, Draw, page_layers, page_layers_in};
use wordcraft_doc::props::LineSpacing;

/// How far down the page a draw reaches, with room for the letters around their baselines.
fn extent(d: &Draw) -> (f32, f32) {
    let all = |e: &mut dyn Iterator<Item = (f32, f32)>| e.fold((f32::MAX, f32::MIN), |(a, b), (c, d)| (a.min(c), b.max(d)));
    match d {
        Draw::Glyphs { size, glyphs, x_scale, .. } => {
            let z = size * x_scale.max(1.0);
            all(&mut glyphs.iter().map(|g| (g.2 - z * 1.25, g.2 + z * 0.6)))
        }
        Draw::Fill { rect, .. } | Draw::Image { rect, .. } | Draw::Shape { rect, .. } => (rect.y, rect.bottom()),
        Draw::Line { y0, y1, width, .. } => (y0.min(*y1) - width / 2.0 - 1.0, y0.max(*y1) + width / 2.0 + 1.0),
        Draw::Figure { draws: items, .. } | Draw::Clip { items, .. } => all(&mut items.iter().map(extent)),
        _ => (f32::MIN, f32::MAX),
    }
}

/// Letters larger than the exact lines they are on, raised and widened ones, highlights,
/// borders, lists and a table.
fn tall() -> Document {
    let mut d = Document::from_text(&(0..300).map(|i| format!("Paragraph {i} {}", "words that wrap ".repeat(i % 9))).collect::<Vec<_>>().join("\n"));
    for i in 0..300 {
        let (a, b) = (Pos::body(i, 0), Pos::body(i, 9));
        d.format_paragraphs(&a, &a, &|p| {
            if i % 10 == 1 {
                p.line_spacing = Some(LineSpacing::Exactly(6.0));
            }
            if i % 10 == 4 {
                p.style = Some("Heading1".into());
            }
        })
        .unwrap();
        d.format_range(&a, &b, &|c| match i % 10 {
            1 => c.size = Some(60.0),
            2 => c.position = Some(40.0),
            3 => c.position = Some(-40.0),
            5 => (c.scale, c.size) = (Some(400.0), Some(30.0)),
            6 => c.shading = Some(Rgb(255, 255, 0)),
            _ => {}
        })
        .unwrap();
    }
    d.insert_block(StoryRef::Body, &Path::top(90), Block::Table(Table::new(40, 3, 420.0))).unwrap();
    d
}

#[test]
fn a_band_draws_what_the_page_draws_there() {
    crate::test_fonts();
    let d = tall();
    let l = layout(&d, &mut LayoutCache::new(), &LayoutOptions { view: ViewMode::Web, web_width: 420.0, ..Default::default() });
    let page = &l.pages[0];
    let opts = DisplayOptions::default();
    let [_, (_, whole)] = page_layers(&d, page, &opts);
    let mut most = 0;
    for k in 0..60 {
        let top = page.h * k as f32 / 60.0 - 30.0;
        let band = Band { top, bottom: top + if k % 2 == 0 { 1.0 } else { 500.0 } };
        let [_, (_, part)] = page_layers_in(&d, page, band, &opts);
        most = most.max(part.len());
        let mut left = part.iter().map(|d| format!("{d:?}")).peekable();
        for draw in &whole {
            if left.next_if_eq(&format!("{draw:?}")).is_some() {
                continue;
            }
            let (a, b) = extent(draw);
            assert!(b < band.top || a > band.bottom, "{band:?} left out what shows at {a}..{b}");
        }
        assert_eq!(left.next(), None, "{band:?}: a draw the page doesn't have, or out of its order");
    }
    assert!(most * 4 < whole.len(), "a band of {most} draws of the page's {}", whole.len());
}
