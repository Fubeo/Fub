//! Le pagine che passano dal lato pari al dispari del foglio in un'impaginazione che riprende
//! ([`crate::resume`]): un Invio che aggiunge una pagina non fa rifare quelle dopo, e ognuna esce
//! come fatta da capo.

use super::resume::{Dice, band, change, check, documents, footer, para, props, put, text, typed};
use super::styleref::field;
use super::*;
use wordcraft_doc::PartKind;
use wordcraft_doc::para::{Anchor, Float, Wrap};
use wordcraft_doc::props::{TableFloat, TextFrame};
use wordcraft_doc::section::SectionProps;

/// Margini che, sommati e poi sottratti a un'ascissa, non la ridanno uguale.
fn uneven(s: &mut SectionProps) {
    (s.margin_left, s.margin_right, s.gutter) = (85.04, 56.69, 7.1);
}

fn mirrored(d: &mut Document) {
    d.settings.mirror_margins = true;
    uneven(&mut d.last_section);
    for i in 0..d.body.len() {
        if matches!(&*d.body[i], Block::Para(p) if p.section.is_some()) {
            para(d, i).section.as_mut().into_iter().for_each(|s| uneven(s));
        }
    }
}

/// Le pagine pari con un'altra testata, e senza piede.
fn even_odd(d: &mut Document) {
    d.settings.even_odd_headers = true;
    let even = band(d, PartKind::Header, vec![field("PAGE"), field("STYLEREF 1")]);
    let odd = band(d, PartKind::Header, vec![]);
    let first = (0..d.body.len()).find(|&i| matches!(&*d.body[i], Block::Para(p) if p.section.is_some()));
    let heads = match first {
        Some(i) => &mut para(d, i).section.as_mut().unwrap().headers,
        None => &mut d.last_section.headers,
    };
    (heads.even, heads.default) = (Some(even), Some(odd));
}

fn bordered(d: &mut Document) {
    let line = Some(Border { style: BorderStyle::Single, width: 1.0, color: None, space: 4.0 });
    d.last_section.page_borders = Some(Borders { top: line.clone(), left: line.clone(), bottom: line.clone(), right: line, ..Default::default() });
}

fn changes_match(seed: u64) {
    crate::test_fonts();
    type Side = (&'static str, fn(&mut Document));
    let sides: [Side; 3] = [
        ("specchio", |d| {
            mirrored(d);
            bordered(d);
        }),
        ("pari e dispari", even_odd),
        ("tutti e due", |d| {
            mirrored(d);
            even_odd(d);
        }),
    ];
    for (name, doc, opts) in documents() {
        for (side, f) in sides {
            let (mut d, mut dice, mut undo, mut cache) = (doc.clone(), Dice(seed), Vec::new(), LayoutCache::new());
            f(&mut d);
            let what = format!("{name}, {side}, {seed}");
            check(&d, &mut cache, &opts, &what);
            for step in 0..25 {
                let did = change(&mut d, &mut dice, &mut undo);
                check(&d, &mut cache, &opts, &format!("{what}, passo {step}: {did}"));
            }
        }
    }
}

#[test]
fn ogni_modifica_lascia_ogni_pagina_dal_suo_lato() {
    changes_match(11);
}

#[test]
fn ogni_modifica_lascia_ogni_pagina_dal_suo_lato_altri_dadi() {
    changes_match(12);
}

/// Capitoli che cominciano una pagina, l'ultima riga di ognuno quasi in fondo alla sua.
fn long(n: usize) -> Document {
    let mut d = Document::from_text(&(0..n).map(|i| format!("Paragrafo {i}")).collect::<Vec<_>>().join("\n"));
    for i in (60..n).step_by(60) {
        props(&mut d, i, |p| p.page_break_before = Some(true));
    }
    d
}

/// Una pagina in più, coi lati che contano, posa solo i blocchi fino al capitolo dopo, e una riga di
/// testa o di piede col numero della pagina non si ricompone sulle pagine che l'avevano già.
#[test]
fn una_pagina_in_piu_non_rifa_quelle_dopo() {
    let n = 3000;
    type Side = (&'static str, fn(&mut Document));
    let sides: [Side; 4] = [
        ("niente", |_| {}),
        ("specchio", mirrored),
        ("pari e dispari", even_odd),
        ("specchio e bordi", |d| {
            mirrored(d);
            bordered(d);
        }),
    ];
    for (name, f) in sides {
        let mut d = long(n);
        footer(&mut d, &["PAGE"]);
        f(&mut d);
        let (mut cache, opts) = (LayoutCache::new(), LayoutOptions::default());
        let mut pages = layout(&d, &mut cache, &opts).pages.len();
        let mut sides_changed = 0;
        for (step, at) in [130, 130, 130, n / 2, 5].into_iter().enumerate() {
            // Il primo salto sta nel vuoto in fondo al capitolo, gli altri aggiungono una pagina.
            let breaks = if [1, 2].contains(&step) { "\u{000C}" } else { "\u{000C}\u{000C}" };
            d.insert_text(&Pos::body(at, 4), breaks, &CharProps::default()).unwrap();
            let (placed, asked) = (cache.placed, cache.hits + cache.misses);
            let l = layout(&d, &mut cache, &opts);
            let (placed, asked) = (cache.placed - placed, cache.hits + cache.misses - asked);
            assert!(l.pages.len() > pages, "{name}, {step}: nessuna pagina in più");
            sides_changed += usize::from((l.pages.len() - pages) % 2 == 1);
            pages = l.pages.len();
            assert!(placed < 400, "{name}, {step}: posati {placed} blocchi su {n}");
            assert!(asked < placed + 60, "{name}, {step}: composti {asked} paragrafi per {placed} blocchi e {pages} pagine");
            check(&d, &mut cache, &opts, &format!("{name}, {step}"));
        }
        assert!(sides_changed >= 3, "{name}: le pagine hanno cambiato lato {sides_changed} volte");
    }
}

/// Quando la memoria si riempie di paragrafi vecchi se ne vanno quelli, e la lettera dopo costa come
/// le altre.
#[test]
fn liberare_la_memoria_non_rifa_il_documento() {
    let mut d = long(3000);
    let (mut cache, opts) = (LayoutCache::new(), LayoutOptions::default());
    layout(&d, &mut cache, &opts);
    let mut freed = 0;
    for i in 0..2300 {
        typed(&mut d, 1990, if i % 60 == 0 { " " } else { "x" });
        let (placed, held) = (cache.placed, cache.paras.len());
        layout(&d, &mut cache, &opts);
        assert!(cache.placed - placed < 400, "lettera {i}: posati {} blocchi", cache.placed - placed);
        assert!(cache.paras.len() < 5000, "lettera {i}: {} paragrafi in memoria", cache.paras.len());
        if cache.paras.len() < held {
            freed += 1;
            check(&d, &mut cache, &opts, &format!("lettera {i}"));
        }
    }
    assert!(freed >= 2, "memoria liberata {freed} volte");
}

/// Coi margini a specchio, dove va una figura, una cornice o una tabella libera lo decide il lato
/// del foglio: le pagine dopo si rifanno.
#[test]
fn quello_che_sta_da_un_lato_del_foglio_cambia_con_la_pagina() {
    crate::test_fonts();
    let float = |h_rel| Float { wrap: Wrap::Square, h_rel, v_rel: Anchor::Page, x: 12.3, y: 210.0, ..Default::default() };
    let mut all: Vec<(String, Document)> = Vec::new();
    let mut with = |name: String, f: &dyn Fn(&mut Document)| {
        let mut d = text(60);
        for i in [15, 30, 45] {
            props(&mut d, i, |p| p.page_break_before = Some(true));
        }
        mirrored(&mut d);
        f(&mut d);
        all.push((name, d));
    };
    for rel in [Anchor::Page, Anchor::Margin, Anchor::Column, Anchor::Character] {
        with(format!("figura {rel:?}"), &|d| put(d, 40, picture(90.0, 70.0, float(rel))));
        with(format!("casella {rel:?}"), &|d| drop(text_box_at(d, &Pos::body(40, 0), "Casella", 120.0, 60.0, float(rel))));
        with(format!("figura in testa {rel:?}"), &|d| {
            let id = band(d, PartKind::Header, vec![picture(40.0, 30.0, float(rel))]);
            d.last_section.headers.default = Some(id);
        });
        with(format!("tabella {rel:?}"), &|d| {
            let mut t = Table::new(1, 1, 100.0);
            t.props.float = Some(TableFloat { h_rel: rel, v_rel: Anchor::Page, x: 12.3, y: 300.0, ..Default::default() });
            d.body.insert(40, Arc::new(Block::Table(t)));
        });
    }
    with("figura nel testo".into(), &|d| put(d, 40, picture(90.0, 70.0, Float::default())));
    for anchor in ["page", "margin", "text"] {
        with(format!("cornice {anchor}"), &|d| {
            props(d, 40, |p| {
                p.frame = Some(TextFrame {
                    w: Some(100.0),
                    x: 12.3,
                    h_anchor: anchor.into(),
                    v_anchor: "page".into(),
                    y: 300.0,
                    wrap: "around".into(),
                    ..Default::default()
                });
            });
        });
    }
    for (name, mut d) in all {
        let (mut cache, opts) = (LayoutCache::new(), LayoutOptions::default());
        layout(&d, &mut cache, &opts);
        for step in 0..4 {
            d.insert_text(&Pos::body(5, 1), "\u{000C}", &CharProps::default()).unwrap();
            check(&d, &mut cache, &opts, &format!("{name}, pagina in più {step}"));
        }
    }
}
