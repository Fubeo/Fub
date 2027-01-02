//! The formatting kept through a pass ([`crate::resolved`]): a layout made with the cache of the
//! one before is the layout made from nothing, whatever the formatting comes from, and placing a
//! long document walks few style chains. That each value found is the one its paragraph resolves
//! to is asserted where it is found, so by every layout of these tests.

use super::*;
use wordcraft_doc::numbering::ListKind;
use wordcraft_doc::props::{NumRef, TableLook};

fn line(width: f32) -> Borders {
    let b = Border { style: BorderStyle::Single, width, color: None, space: 4.0 };
    Borders { top: Some(b.clone()), left: Some(b.clone()), bottom: Some(b.clone()), right: Some(b), ..Default::default() }
}

/// Styled, bordered and listed paragraphs, two of each next to each other, and a styled table.
fn mixed() -> Document {
    let mut d = Document::from_text(&(0..160).map(|i| format!("Paragraph {i} of the text")).collect::<Vec<_>>().join("\n"));
    let list = Arc::make_mut(&mut d.numbering).add_list(ListKind::Numbered);
    for i in 0..160 {
        let at = Pos::body(i, 0);
        d.format_paragraphs(&at, &at, &|p| match i / 2 % 8 {
            1 => p.style = Some("Heading1".into()),
            2 => p.borders = Some(line(1.0)),
            3 => p.numbering = Some(NumRef { num: list, level: (i % 2) as u8 }),
            4 => p.space_after = Some(i as f32 % 7.0),
            5 => p.style = Some("Quote".into()),
            _ => {}
        })
        .unwrap();
    }
    let mut t = Table::new(6, 3, 420.0);
    t.props.style = Some("GridTable4AccentBlue".into());
    d.insert_block(StoryRef::Body, &Path::top(9), Block::Table(t)).unwrap();
    d
}

fn shown(l: &DocLayout) -> String {
    format!("{:?} {:?}", l.pages, l.index)
}

/// Lays `d` out with the cache of the layouts before it and from nothing.
fn check(d: &Document, cache: &mut LayoutCache, what: &str) -> String {
    let opts = LayoutOptions::default();
    let kept = shown(&layout(d, cache, &opts));
    assert!(kept == shown(&layout(d, &mut LayoutCache::new(), &opts)), "{what}: not the layout made from nothing");
    kept
}

#[test]
fn every_source_of_formatting_changes_a_layout_that_keeps_its_cache() {
    type Edit = fn(&mut Document);
    let edits: [(&str, Edit); 11] = [
        ("the style", |d| {
            let s = Arc::make_mut(&mut d.styles).styles.iter_mut().find(|s| s.id == "Heading1").unwrap();
            s.para.space_before = Some(31.0);
        }),
        ("the style another is based on", |d| {
            let s = Arc::make_mut(&mut d.styles).styles.iter_mut().find(|s| s.id == "Normal").unwrap();
            s.para.space_after = Some(3.0);
        }),
        ("the document's defaults", |d| Arc::make_mut(&mut d.styles).default_para.indent_left = Some(11.0)),
        ("the default characters", |d| Arc::make_mut(&mut d.styles).default_chr.size = Some(13.0)),
        ("a paragraph's style", |d| {
            let at = Pos::body(0, 0);
            d.format_paragraphs(&at, &at, &|p| p.style = Some("Title".into())).unwrap();
        }),
        ("a paragraph's own formatting", |d| {
            let at = Pos::body(1, 0);
            d.format_paragraphs(&at, &at, &|p| p.space_before = Some(17.0)).unwrap();
        }),
        ("borders shared with a neighbour", |d| {
            let at = Pos::body(4, 0);
            d.format_paragraphs(&at, &at, &|p| p.borders = Some(line(3.0))).unwrap();
        }),
        ("the list's levels", |d| {
            for a in &mut Arc::make_mut(&mut d.numbering).abstracts {
                for l in &mut a.levels {
                    l.indent += 9.0;
                }
            }
        }),
        ("the table's style", |d| {
            let Some(Block::Table(t)) = d.body.get_mut(9).map(Arc::make_mut) else { panic!("no table") };
            t.props.style = Some("TableGrid".into());
        }),
        ("which rows and columns the table's style sets apart", |d| {
            let Some(Block::Table(t)) = d.body.get_mut(9).map(Arc::make_mut) else { panic!("no table") };
            t.props.style = Some("GridTable4AccentBlue".into());
            t.props.look = TableLook { header_row: false, first_column: false, banded_rows: false, ..Default::default() };
        }),
        ("a hidden paragraph mark", |d| {
            let Some(Block::Para(p)) = d.body.get_mut(0).map(Arc::make_mut) else { panic!("no paragraph") };
            p.mark.hidden = Some(true);
            p.rev += 1_000_000_000;
        }),
    ];
    let (mut d, mut cache) = (mixed(), LayoutCache::new());
    let mut last = check(&d, &mut cache, "the document as it was");
    for (what, edit) in edits {
        edit(&mut d);
        let now = check(&d, &mut cache, what);
        assert!(now != last, "{what}: nothing changed, so this proves nothing");
        last = now;
    }
}

/// Two paragraphs one after the other that differ in one thing each time: the formatting kept
/// for the first isn't taken for the second's.
#[test]
fn neighbours_that_differ_in_one_thing_keep_their_own() {
    let alone = |f: &dyn Fn(&mut ParaProps)| {
        let mut d = Document::from_text("One\nTwo\nThree");
        d.format_paragraphs(&Pos::body(1, 0), &Pos::body(1, 0), f).unwrap();
        let mut found = Vec::new();
        for item in &lay(&d).pages[0].items {
            if let Placed::Lines { para, .. } = item {
                found.push(para.rp.clone());
            }
        }
        (d, found)
    };
    let edits: [&dyn Fn(&mut ParaProps); 5] = [
        &|p| p.style = Some("Heading2".into()),
        &|p| p.space_before = Some(9.0),
        &|p| p.borders = Some(line(2.0)),
        &|p| p.keep_next = Some(true),
        &|p| p.contextual_spacing = Some(true),
    ];
    for f in edits {
        let (d, found) = alone(f);
        for (b, rp) in d.body.iter().zip(found) {
            let Block::Para(p) = &**b else { continue };
            assert_eq!(rp, d.styles.resolve_para(&p.props));
        }
    }
}

/// The cost of laying a long document out again after one letter: it places each paragraph once
/// walks a style chain only where the formatting changes, and looks for objects (whose walk over
/// the lines counts its steps) in no paragraph that has none.
#[test]
fn a_letter_places_each_paragraph_once_and_resolves_few_styles() {
    for n in [400, 3200] {
        let mut d = Document::from_text(&(0..n).map(|i| format!("Paragraph {i}")).collect::<Vec<_>>().join("\n"));
        for i in (0..n).step_by(20) {
            let at = Pos::body(i, 0);
            d.format_paragraphs(&at, &at, &|p| p.style = Some("Heading1".into())).unwrap();
        }
        let mut cache = LayoutCache::new();
        layout(&d, &mut cache, &LayoutOptions::default());
        d.insert_text(&Pos::body(n / 2, 0), "x", &CharProps::default()).unwrap();
        // Il costo della passata intera: senza niente da cui riprendere ([`crate::resume`]).
        cache.kept = None;
        let (placed, resolved, misses) = (cache.placed, cache.resolved, cache.misses);
        let steps = crate::work::count(|| drop(layout(&d, &mut cache, &LayoutOptions::default())));
        let (placed, resolved, misses) = (cache.placed - placed, cache.resolved - resolved, cache.misses - misses);
        assert_eq!(placed, n as u64, "{n}");
        assert!(misses <= 2, "{n}: {misses} paragraphs broken into lines");
        assert!(resolved <= 8, "{n}: {resolved} style chains walked");
        assert!(steps < n as u64 / 4, "{n}: {steps} steps of the walks");
    }
}
