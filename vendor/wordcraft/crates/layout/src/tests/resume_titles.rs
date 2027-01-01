//! Lo stile citato in testa o al piede (`STYLEREF`) in un'impaginazione che riprende
//! ([`crate::resume`]): si posano solo i blocchi cambiati, e ogni pagina mostra il titolo che
//! mostrerebbe fatta da capo.

use super::resume::{Dice, band, change, check, footer, list, para, props, put, section, text, typed};
use super::styleref::field;
use super::*;
use crate::styleref::{At, StyleIndex, margin_instructions};
use wordcraft_doc::PartKind;
use wordcraft_doc::props::NumRef;
use wordcraft_doc::section::{SectionProps, SectionStart};

const TITLE: &str = "STYLEREF \"Heading 1\"";

fn header(d: &mut Document, codes: &[&str]) -> u32 {
    let id = band(d, PartKind::Header, codes.iter().map(|c| field(c)).collect());
    d.last_section.headers.default = Some(id);
    id
}

/// Un titolo ogni `every` paragrafi; uno su due comincia una pagina.
fn chapters(n: usize, every: usize) -> Document {
    let mut d = text(n);
    for i in (3..n).step_by(every) {
        props(&mut d, i, |p| (p.style, p.page_break_before) = (Some("Heading1".into()), Some(i / every % 2 == 1)));
    }
    d
}

/// Dà o toglie uno stile di carattere alle prime due lettere, se ci sono.
fn strong(d: &mut Document, i: usize) {
    drop(d.format_range(&Pos::body(i, 0), &Pos::body(i, 2), &|c| c.style = if c.style.is_some() { None } else { Some("Strong".into()) }));
}

fn documents() -> Vec<(&'static str, Document)> {
    let mut all: Vec<(&'static str, Document)> = Vec::new();
    let mut with = |name, every, f: &dyn Fn(&mut Document)| {
        let mut d = chapters(60, every);
        f(&mut d);
        all.push((name, d));
    };
    with("in testa", 9, &|d| drop(header(d, &[TITLE])));
    with("pochi titoli", 28, &|d| drop(header(d, &[TITLE])));
    with("il primo e l'ultimo della pagina", 4, &|d| {
        header(d, &[TITLE]);
        footer(d, &["STYLEREF 1 \\l"]);
    });
    with("sopra o sotto", 13, &|d| footer(d, &["STYLEREF 1 \\p", "STYLEREF \"Heading 2\" \\l \\p"]));
    with("margini a specchio e totale", 9, &|d| {
        (d.settings.mirror_margins, d.last_section.margin_left) = (true, 110.0);
        header(d, &[TITLE, "PAGE"]);
        footer(d, &["NUMPAGES", "STYLEREF 1 \\l"]);
    });
    with("margini a specchio", 9, &|d| {
        (d.settings.mirror_margins, d.last_section.margin_left) = (true, 110.0);
        header(d, &[TITLE]);
    });
    with("pari, dispari e prima pagina", 9, &|d| {
        d.settings.even_odd_headers = true;
        header(d, &[TITLE]);
        d.last_section.headers.even = Some(band(d, PartKind::Header, vec![field("STYLEREF 1 \\l")]));
        d.last_section.headers.first = Some(band(d, PartKind::Header, vec![field("STYLEREF 2")]));
        d.last_section.title_page = true;
    });
    with("numeri dei titoli", 7, &|d| {
        let num = list(d);
        let heading = Arc::make_mut(&mut d.styles).styles.iter_mut().find(|s| s.id == "Heading1").unwrap();
        heading.para.numbering = Some(NumRef { num, level: 0 });
        for i in [12, 19, 40] {
            props(d, i, |p| p.numbering = Some(NumRef { num, level: 1 }));
        }
        header(d, &["STYLEREF 1 \\n", "STYLEREF 1 \\w"]);
        footer(d, &["STYLEREF 1 \\s", "STYLEREF Normal \\n"]);
    });
    with("stile di carattere", 20, &|d| {
        header(d, &["STYLEREF Strong", "STYLEREF Strong \\l"]);
        (4..60).step_by(7).for_each(|i| strong(d, i));
    });
    with("titoli nelle tabelle", 24, &|d| {
        header(d, &[TITLE, "STYLEREF 1 \\l"]);
        for at in [10, 33, 50] {
            let mut t = Table::new(6, 2, 420.0);
            for (r, row) in t.rows.iter_mut().enumerate() {
                let mut p = Paragraph::with_text(&format!("Cella {at} {r}"), CharProps::default());
                p.props.style = (r % 3 == 1).then(|| "Heading1".into());
                row.cells[1].blocks = vec![wordcraft_doc::para_block(p)];
            }
            d.body.insert(at, Arc::new(Block::Table(t)));
        }
    });
    with("sezioni", 9, &|d| {
        header(d, &[TITLE]);
        let other = band(d, PartKind::Header, vec![field("STYLEREF 2"), field("PAGE")]);
        let mut s: SectionProps = section(SectionStart::NextPage, 1);
        s.headers.default = Some(other);
        para(d, 25).section = Some(Box::new(s));
        para(d, 41).section = Some(Box::new(section(SectionStart::Continuous, 2)));
    });
    with("indice in cima", 9, &|d| {
        header(d, &[TITLE]);
        for i in 0..6 {
            put(d, 3 + 9 * i, InlineObject::BookmarkStart { name: format!("_Toc{i}") });
            put(d, i, field(&format!("PAGEREF _Toc{i} \\h")));
        }
    });
    with("stile che non c'è", 9, &|d| drop(header(d, &["STYLEREF \"Mai visto\"", "STYLEREF 7"])));
    all
}

/// Una modifica che tocca i titoli; torna che cosa ha fatto.
fn retitle(d: &mut Document, dice: &mut Dice) -> String {
    let n = d.body.len();
    let titles: Vec<usize> = (0..n).filter(|&i| matches!(&*d.body[i], Block::Para(p) if p.props.style.as_deref() == Some("Heading1"))).collect();
    let (op, any) = (dice.roll(8), dice.roll(n));
    let at = titles.get(dice.roll(titles.len())).copied().unwrap_or(any);
    let is_para = |i: usize| matches!(&*d.body[i], Block::Para(_));
    let (at_para, any_para) = (is_para(at), is_para(any));
    let style = |d: &mut Document, i: usize, s: &str| props(d, i, |p| p.style = if p.style.as_deref() == Some(s) { None } else { Some(s.into()) });
    match op {
        0 if at_para => typed(d, at, "x"),
        1 if at_para => drop(d.split_paragraph(&Pos::body(at, 1))),
        2 if at_para => style(d, at, "Heading1"),
        3 | 4 if any_para => style(d, any, "Heading1"),
        5 if any_para => style(d, any, "Heading2"),
        6 if any_para => strong(d, any),
        7 if n > 30 && at + 1 < n => drop(d.remove_block(StoryRef::Body, &Path::top(at))),
        _ => {}
    }
    format!("titoli, {op} ai blocchi {at} e {any} di {n}")
}

/// Ogni pagina cerca fra tutti i paragrafi del corpo e trova quello che mostra l'indice corto.
fn same_as_the_whole_index(d: &Document, l: &DocLayout, what: &str) {
    let (all, short) = (StyleIndex::build(d), StyleIndex::for_margins(d, margin_instructions(d)));
    for (i, page) in l.pages.iter().enumerate() {
        let on = page.items.iter().filter_map(|it| match it {
            Placed::Lines { story: StoryRef::Body, path, .. } => all.index_of(path),
            _ => None,
        });
        let on: Vec<usize> = on.collect();
        let before = || d.para_paths(StoryRef::Body).iter().filter(|p| (p.0[0] as usize) < page.first_block).count();
        let at = At::Page { first: on.iter().min().copied().unwrap_or_else(before), last: on.iter().max().copied() };
        for instr in margin_instructions(d) {
            assert_eq!(short.eval(&instr, short.at_page(page)), all.eval(&instr, at), "{what}: {instr} a pagina {i}");
        }
    }
}

fn changes_match(seed: u64) {
    crate::test_fonts();
    let opts = LayoutOptions::default();
    for (name, doc) in documents() {
        let (mut d, mut dice, mut undo, mut cache) = (doc, Dice(seed), Vec::new(), LayoutCache::new());
        check(&d, &mut cache, &opts, name);
        let mut short = 0;
        for step in 0..60 {
            let what = if dice.roll(2) == 0 {
                undo.push(d.clone());
                retitle(&mut d, &mut dice)
            } else {
                change(&mut d, &mut dice, &mut undo)
            };
            let what = format!("{name}, {seed}, passo {step}: {what}");
            short += usize::from(check(&d, &mut cache, &opts, &what));
            same_as_the_whole_index(&d, &layout(&d, &mut cache, &opts), &what);
        }
        assert!(short >= 12, "{name}: riprese {short} volte su 60");
    }
}

#[test]
fn ogni_modifica_mostra_i_titoli_di_una_fatta_da_capo() {
    changes_match(1);
}

#[test]
fn ogni_modifica_mostra_i_titoli_di_una_fatta_da_capo_altri_dadi() {
    changes_match(2);
}

#[test]
fn ogni_modifica_mostra_i_titoli_di_una_fatta_da_capo_terzi_dadi() {
    changes_match(3);
}

/// Un documento lungo, un titolo e una pagina nuova ogni sessanta paragrafi.
fn long() -> (Document, LayoutCache) {
    let mut d = Document::from_text(&(0..1500).map(|i| format!("Paragrafo {i}")).collect::<Vec<_>>().join("\n"));
    for i in (0..1500).step_by(60) {
        props(&mut d, i, |p| (p.style, p.page_break_before) = (Some("Heading1".into()), Some(i > 0)));
    }
    header(&mut d, &[TITLE, "PAGE"]);
    let mut cache = LayoutCache::new();
    layout(&d, &mut cache, &LayoutOptions::default());
    (d, cache)
}

/// Una lettera o un Invio posano i blocchi vicini, anche dentro un titolo, e le pagine che
/// mostrano altri titoli restano le stesse.
#[test]
fn con_un_titolo_in_testa_si_posano_solo_i_blocchi_vicini() {
    let (mut d, mut cache) = long();
    let opts = LayoutOptions::default();
    let edits: [(&str, usize, bool, usize); 4] =
        [("lettera", 750, false, 2), ("Invio", 755, true, 2), ("lettera nel titolo", 721, false, 3), ("Invio nel titolo", 781, true, 3)];
    for (what, at, enter, most) in edits {
        // Un Invio sposta i titoli dopo di uno.
        let before = layout(&d, &mut cache, &opts);
        if enter {
            d.split_paragraph(&Pos::body(at, 1)).unwrap();
        } else {
            typed(&mut d, at, "x");
        }
        let placed = cache.placed;
        let l = layout(&d, &mut cache, &opts);
        assert!(cache.placed - placed < 130, "{what}: posati {} blocchi", cache.placed - placed);
        let redone = l.pages.iter().zip(&before.pages).filter(|(a, b)| !Arc::ptr_eq(a, b)).count();
        // Con un blocco in più le pagine dopo si spostano, e sono copie.
        assert!(enter || (1..=most).contains(&redone), "{what}: rifatte {redone} pagine");
        check(&d, &mut cache, &opts, what);
    }
}

/// Un titolo nuovo, cambiato o tolto si vede in testa a tutte le pagine fino al titolo dopo, che
/// non hanno altro di cambiato, e in quelle prima del primo titolo.
#[test]
fn un_titolo_cambiato_rifa_la_testata_delle_pagine_che_lo_mostrano() {
    crate::test_fonts();
    let opts = LayoutOptions::default();
    for code in [TITLE, "STYLEREF 1 \\p", "STYLEREF 1 \\n", "STYLEREF Strong"] {
        let mut d = text(90);
        for i in (10..90).step_by(10) {
            props(&mut d, i, |p| p.page_break_before = Some(true));
        }
        header(&mut d, &[code]);
        let mut cache = LayoutCache::new();
        check(&d, &mut cache, &opts, "senza titoli");
        for at in [41, 11, 71] {
            for (what, style) in [("messo", true), ("scritto", false), ("tolto", true)] {
                if style {
                    props(&mut d, at, |p| p.style = p.style.take().xor(Some("Heading1".into())));
                    strong(&mut d, at);
                } else {
                    typed(&mut d, at, "x");
                }
                assert!(
                    check(&d, &mut cache, &opts, &format!("{code}: titolo {what} al blocco {at}")),
                    "{code}, {what} al blocco {at}: rifatto tutto"
                );
            }
            // Ne resta uno, in mezzo, per quelli dopo.
            props(&mut d, at, |p| p.style = Some("Heading1".into()));
            strong(&mut d, at);
            check(&d, &mut cache, &opts, "titolo rimesso");
        }
    }
}

/// Cambia solo il campo in testata: il corpo è quello di prima, i titoli da cercare no.
#[test]
fn un_altro_stile_in_testata_cerca_altri_titoli() {
    let mut d = chapters(40, 9);
    props(&mut d, 6, |p| p.style = Some("Heading2".into()));
    header(&mut d, &[TITLE]);
    let (mut cache, opts) = (LayoutCache::new(), LayoutOptions::default());
    check(&d, &mut cache, &opts, "titolo 1");
    header(&mut d, &["STYLEREF \"Heading 2\""]);
    check(&d, &mut cache, &opts, "titolo 2");
}

/// Le pagine tenute si spostano di una: ognuna si confronta con quella che era, non con quella
/// che aveva il suo posto, che qui mostrava già il titolo nuovo.
#[test]
fn una_pagina_spostata_si_confronta_con_quella_che_era() {
    crate::test_fonts();
    let mut d = text(90);
    for i in (10..90).step_by(10) {
        props(&mut d, i, |p| p.page_break_before = Some(true));
    }
    for (i, t) in [(10, "Uno"), (30, "Due")] {
        *para(&mut d, i) = Paragraph::with_text(t, CharProps::default());
        props(&mut d, i, |p| (p.style, p.page_break_before) = (Some("Heading1".into()), Some(true)));
    }
    header(&mut d, &[TITLE]);
    let (mut cache, opts) = (LayoutCache::new(), LayoutOptions::default());
    check(&d, &mut cache, &opts, "prima");
    d.delete_range(&Pos::body(10, 0), &Pos::body(10, 3)).unwrap();
    typed(&mut d, 10, "Due");
    props(&mut d, 15, |p| p.page_break_before = Some(true));
    assert!(check(&d, &mut cache, &opts, "stesso titolo, una pagina in più"), "rifatto tutto");
}

/// Una pagina senza paragrafi del corpo cerca da dove comincia.
#[test]
fn una_pagina_vuota_mostra_il_titolo_prima() {
    let mut d = text(40);
    for i in [3, 12, 30] {
        props(&mut d, i, |p| p.style = Some("Heading1".into()));
    }
    header(&mut d, &[TITLE]);
    let (all, short) = (StyleIndex::build(&d), StyleIndex::for_margins(&d, margin_instructions(&d)));
    for (first_block, shown) in [(0, 3), (12, 3), (20, 12), (40, 30)] {
        let Block::Para(p) = &*d.body[shown] else { panic!() };
        for ix in [&all, &short] {
            assert_eq!(ix.eval(TITLE, ix.page_at(std::iter::empty(), first_block)), p.plain_text().trim(), "dal blocco {first_block}");
        }
    }
}
