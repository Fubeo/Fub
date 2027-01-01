//! Riprendere l'impaginazione ([`crate::resume`]): una lettera non fa rifare il documento, e le
//! pagine e l'indice sono sempre quelli di un'impaginazione fatta da capo.

use super::budget::{disc_png, truncated_png};
use super::styleref::field;
use super::*;
use wordcraft_doc::para::{Anchor, Float, FloatAlign, NoteKind, RelSize, SizeFrom, Wrap};
use wordcraft_doc::props::{NumRef, TableFloat, TextFrame};
use wordcraft_doc::section::{LineNumberRestart, LineNumbering, NotePos, NoteProps, NoteRestart, SectionProps, SectionStart};
use wordcraft_doc::{ListKind, Paragraph, PartKind, para_block};

/// Numeri a caso, gli stessi a ogni prova.
pub(super) struct Dice(pub(super) u64);

impl Dice {
    pub(super) fn roll(&mut self, n: usize) -> usize {
        self.0 = self.0.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1_442_695_040_888_963_407);
        (self.0 >> 33) as usize % n.max(1)
    }
}

fn shown(l: &DocLayout) -> String {
    format!("{:?} {:?}", l.pages, l.index)
}

/// Impagina `d` con quello che resta delle impaginazioni di prima e da capo; dice se ha posato
/// meno blocchi di quanti ce ne sono.
pub(super) fn check(d: &Document, cache: &mut LayoutCache, opts: &LayoutOptions, what: &str) -> bool {
    let placed = cache.placed;
    let kept = layout(d, cache, opts);
    let short = cache.placed - placed < d.body.len() as u64;
    let whole = layout(d, &mut LayoutCache::new(), opts);
    assert_eq!(kept.pages.len(), whole.pages.len(), "{what}: pagine");
    for (i, (a, b)) in kept.pages.iter().zip(&whole.pages).enumerate() {
        assert!(format!("{a:?}") == format!("{b:?}"), "{what}: pagina {i} diversa da quella fatta da capo");
    }
    assert!(kept.index == whole.index, "{what}: indice diverso");
    short
}

/// `n` paragrafi lunghi da una a cinque righe, in un carattere grande: poche righe per pagina.
pub(super) fn text(n: usize) -> Document {
    let words = "Una riga di testo che va a capo quando la pagina finisce. ";
    let mut d = Document::from_text(&(0..n).map(|i| format!("{i} {}", words.repeat(i * 7 % 5))).collect::<Vec<_>>().join("\n"));
    in_wrap_test_font(&mut d);
    Arc::make_mut(&mut d.styles).default_chr.size = Some(16.0);
    d
}

pub(super) fn props(d: &mut Document, i: usize, f: impl Fn(&mut ParaProps)) {
    d.format_paragraphs(&Pos::body(i, 0), &Pos::body(i, 0), &f).unwrap();
}

pub(super) fn para(d: &mut Document, i: usize) -> &mut Paragraph {
    d.para_mut(StoryRef::Body, &Path::top(i)).unwrap()
}

pub(super) fn typed(d: &mut Document, i: usize, s: &str) {
    d.insert_text(&Pos::body(i, 0), s, &CharProps::default()).unwrap();
}

pub(super) fn put(d: &mut Document, i: usize, o: InlineObject) {
    d.insert_object(&Pos::body(i, 0), o, &CharProps::default()).unwrap();
}

fn tight(media: &str) -> InlineObject {
    InlineObject::Image {
        media: media.into(),
        w: 90.0,
        h: 90.0,
        crop: [0.0; 4],
        float: Float { wrap: Wrap::Tight, x: 60.0, y: 0.0, ..Default::default() },
        alt: String::new(),
        ole: None,
        fx: Default::default(),
    }
}

pub(super) fn list(d: &mut Document) -> u32 {
    Arc::make_mut(&mut d.numbering).add_list(ListKind::Numbered)
}

fn table(rows: usize) -> Block {
    Block::Table(Table::new(rows, 3, 420.0))
}

fn note(d: &mut Document, kind: NoteKind, i: usize, text: &str) {
    let part = if kind == NoteKind::Footnote { PartKind::Footnote } else { PartKind::Endnote };
    let id = d.add_part(part, vec![para_block(Paragraph::with_text(text, CharProps::default()))]);
    put(d, i, InlineObject::NoteRef { kind, id, custom: String::new() });
}

pub(super) fn section(start: SectionStart, columns: u32) -> SectionProps {
    let mut s = SectionProps { start, ..Default::default() };
    s.columns.count = columns;
    s
}

/// La riga di testa o di piè di pagina con questi pezzi di testo e di campo.
pub(super) fn band(d: &mut Document, kind: PartKind, objects: Vec<InlineObject>) -> u32 {
    let mut p = Paragraph::with_text("Pagina ", CharProps::default());
    for o in objects {
        p.insert_object(p.len(), o, &CharProps::default()).unwrap();
    }
    d.add_part(kind, vec![para_block(p)])
}

pub(super) fn footer(d: &mut Document, codes: &[&str]) {
    let id = band(d, PartKind::Footer, codes.iter().map(|c| field(c)).collect());
    d.last_section.footers.default = Some(id);
}

fn beside(y: f32) -> Float {
    Float { wrap: Wrap::Square, x: 30.0, y, ..Default::default() }
}

/// Un documento per ogni cosa che lega le pagine fra loro.
pub(super) fn documents() -> Vec<(&'static str, Document, LayoutOptions)> {
    let mut all: Vec<(&'static str, Document, LayoutOptions)> = Vec::new();
    let mut add = |name, d| all.push((name, d, LayoutOptions::default()));

    add("testo", text(70));

    let mut d = text(90);
    for i in (10..90).step_by(9) {
        props(&mut d, i, |p| p.page_break_before = Some(true));
    }
    footer(&mut d, &["PAGE"]);
    add("capitoli", d.clone());
    footer(&mut d, &["PAGE", "NUMPAGES"]);
    add("capitoli col numero delle pagine", d);

    let mut d = text(90);
    for i in (10..80).step_by(9) {
        let mut s = section(SectionStart::NextPage, 1);
        s.title_page = i % 2 == 0;
        para(&mut d, i).section = Some(Box::new(s));
    }
    para(&mut d, 46).section.as_mut().unwrap().page_num_start = Some(1);
    footer(&mut d, &["PAGE", "SECTION"]);
    put(&mut d, 60, InlineObject::BookmarkStart { name: "qui".into() });
    put(&mut d, 3, field("PAGEREF qui"));
    add("capitoli in sezioni", d);

    let mut d = text(70);
    let num = list(&mut d);
    let line = Border { style: BorderStyle::Single, width: 1.0, color: None, space: 4.0 };
    let line = Some(line);
    for i in 0..70 {
        props(&mut d, i, |p| match i % 9 {
            1 => p.style = Some("Heading1".into()),
            2 | 3 => p.numbering = Some(NumRef { num, level: (i % 2) as u8 }),
            4 | 5 => {
                p.borders = Some(Borders { top: line.clone(), left: line.clone(), bottom: line.clone(), right: line.clone(), ..Default::default() })
            }
            6 => p.space_after = Some(i as f32 % 11.0),
            7 => p.page_break_before = Some(i % 2 == 0),
            _ => {}
        });
    }
    footer(&mut d, &["PAGE", "NUMPAGES"]);
    add("elenchi, bordi e titoli", d);

    let mut d = text(80);
    for i in 0..80 {
        props(&mut d, i, |p| {
            p.keep_next = Some(i % 11 > 5);
            p.keep_lines = Some(i % 4 == 0);
            p.contextual_spacing = Some(i % 3 == 0);
        });
    }
    add("tenuti insieme", d);

    let mut d = text(60);
    for i in (3..60).step_by(8) {
        let kind = if i % 3 == 0 { NoteKind::Endnote } else { NoteKind::Footnote };
        note(&mut d, kind, i, &"Una nota che dura qualche riga in fondo alla pagina. ".repeat(i % 7 * 2));
    }
    add("note", d.clone());
    d.settings.endnote_pr = NoteProps { pos: Some(NotePos::SectEnd), ..Default::default() };
    para(&mut d, 30).section = Some(Box::new(section(SectionStart::NextPage, 1)));
    d.last_section.footnote_pr = NoteProps { num_restart: Some(NoteRestart::EachSect), ..Default::default() };
    add("note per sezione", d.clone());
    d.settings.footnote_pr = NoteProps { num_restart: Some(NoteRestart::EachPage), ..Default::default() };
    d.last_section.footnote_pr = NoteProps::default();
    add("note per pagina", d);

    let mut d = text(80);
    para(&mut d, 15).section = Some(Box::new(section(SectionStart::NextPage, 2)));
    para(&mut d, 30).section = Some(Box::new(section(SectionStart::Continuous, 1)));
    let mut odd = section(SectionStart::OddPage, 1);
    odd.title_page = true;
    odd.line_numbers = Some(LineNumbering { restart: LineNumberRestart::Continuous, ..Default::default() });
    para(&mut d, 45).section = Some(Box::new(odd));
    para(&mut d, 60).section = Some(Box::new(section(SectionStart::Continuous, 3)));
    d.last_section.start = SectionStart::Continuous;
    let first = band(&mut d, PartKind::Header, vec![field("SECTION")]);
    d.last_section.headers.first = Some(first);
    footer(&mut d, &["PAGE", "SECTIONPAGES"]);
    d.settings.even_odd_headers = true;
    d.settings.mirror_margins = true;
    d.last_section.margin_left = 130.0;
    add("sezioni e colonne", d);

    let mut d = text(60);
    d.last_section.line_numbers = Some(LineNumbering { restart: LineNumberRestart::Continuous, count_by: 3, ..Default::default() });
    for i in (5..60).step_by(9) {
        put(&mut d, i, picture(90.0, 70.0, beside(i as f32 % 13.0 - 6.0)));
    }
    text_box_at(&mut d, &Pos::body(27, 0), "Una casella con il suo testo", 120.0, 60.0, beside(40.0));
    add("righe numerate e figure", d);

    let mut d = text(60);
    for i in [40, 22, 9] {
        d.insert_block(StoryRef::Body, &Path::top(i), table(i / 2)).unwrap();
        d.insert_text(&Pos { story: StoryRef::Body, path: Path(vec![i as u32, 1, 1, 0]), off: 0 }, "Cella", &CharProps::default()).unwrap();
    }
    let Block::Table(t) = Arc::make_mut(&mut d.body[23]) else { panic!("nessuna tabella") };
    t.rows[0].props.header = true;
    add("tabelle", d);

    let mut d = text(50);
    put(&mut d, 20, field("NUMPAGES"));
    put(&mut d, 21, field("PAGE"));
    add("il numero delle pagine nel testo", d);

    let mut d = text(50);
    props(&mut d, 25, |p| p.style = Some("Heading1".into()));
    footer(&mut d, &["STYLEREF \"Heading 1\""]);
    add("lo stile in fondo alla pagina", d);

    let mut d = text(50);
    put(&mut d, 35, InlineObject::BookmarkStart { name: "qui".into() });
    footer(&mut d, &["PAGEREF qui"]);
    add("un rimando in fondo alla pagina", d.clone());
    d.last_section.footers.default = None;
    put(&mut d, 3, field("PAGEREF qui"));
    all.push(("un rimando nel testo stampato", d, LayoutOptions { output_page_refs: true, ..Default::default() }));

    let mut d = text(50);
    let num = list(&mut d);
    let mut item = Paragraph::with_text("Voce", CharProps::default());
    item.props.numbering = Some(NumRef { num, level: 0 });
    let id = d.add_part(PartKind::Header, vec![para_block(item)]);
    d.last_section.headers.default = Some(id);
    all.push(("un elenco in testa alla pagina", d, LayoutOptions::default()));

    let mut d = text(40);
    let a = text_box_at(&mut d, &Pos::body(4, 0), &"Un testo che passa da una casella all'altra. ".repeat(9), 160.0, 50.0, beside(20.0));
    let b = text_box_at(&mut d, &Pos::body(30, 0), "", 160.0, 200.0, beside(20.0));
    d.parts.get_mut(&a).unwrap().body.next = Some(b);
    all.push(("caselle collegate", d, LayoutOptions::default()));

    let mut d = text(40);
    comment_on(&mut d, 20, 0, 1, "Ana", "Un commento", None);
    all.push(("commenti a lato", d, LayoutOptions { comment_balloons: true, ..Default::default() }));
    all.push(("struttura", text(40), LayoutOptions { view: ViewMode::Outline, ..Default::default() }));
    all.push(("web", text(40), LayoutOptions { view: ViewMode::Web, web_width: 500.0, ..Default::default() }));
    all.push(("bozza", text(40), LayoutOptions { view: ViewMode::Draft, web_width: 500.0, ..Default::default() }));
    all
}

/// Una modifica scelta dai dadi in un blocco all'inizio, in mezzo o alla fine; torna che cosa ha
/// fatto. Le modifiche che non si possono fare lì non fanno niente.
pub(super) fn change(d: &mut Document, dice: &mut Dice, undo: &mut Vec<Document>) -> String {
    let n = d.body.len();
    let part = [0, n / 2, n.saturating_sub(8)][dice.roll(3)];
    let at = (part + dice.roll(8)).min(n - 1);
    let op = dice.roll(32);
    if op == 23 {
        if let Some(before) = undo.pop() {
            *d = before;
        }
        return "annulla".into();
    }
    undo.push(d.clone());
    let is_para = matches!(&*d.body[at], Block::Para(_));
    let pos = Pos::body(at, 0);
    let next = Pos::body((at + 1).min(n - 1), 0);
    match op {
        0..=4 => drop(d.insert_text(&pos, "x", &CharProps::default())),
        5 => drop(d.insert_text(&pos, &"parole nuove che allungano la riga ".repeat(3), &CharProps::default())),
        6 | 7 => drop(d.split_paragraph(&pos)),
        8 | 9 => drop(d.delete_range(&pos, &next)),
        10 if n > 30 => drop(d.delete_range(&pos, &Pos::body((at + 3).min(n - 1), 0))),
        11 if is_para => d.format_range(&pos, &next, &|c| c.size = Some(23.0)).unwrap_or_default(),
        12 if is_para => props(d, at, |p| p.page_break_before = Some(p.page_break_before != Some(true))),
        13 if is_para => props(d, at, |p| p.keep_next = Some(p.keep_next != Some(true))),
        14 if is_para => props(d, at, |p| p.space_before = Some(p.space_before.unwrap_or(0.0) + 7.0)),
        15 if is_para => props(d, at, |p| p.numbering = p.numbering.take().xor(Some(NumRef { num: 1, level: 0 }))),
        16 => drop(d.insert_block(StoryRef::Body, &Path::top(at), table(1 + at % 5))),
        17 if n > 30 && at + 1 < n => drop(d.remove_block(StoryRef::Body, &Path::top(at))),
        18 if is_para => note(d, NoteKind::Footnote, at, &"Una nota nuova. ".repeat(1 + at % 9)),
        // Una figura più in alto della sua riga fa sempre rifare tutto: poche.
        19 if is_para => put(d, at, picture(80.0, 60.0, beside(if at % 9 == 0 { -4.0 } else { (at % 9) as f32 }))),
        20 if is_para && at + 1 < n => {
            let columns = 1 + at as u32 % 2;
            let p = para(d, at);
            p.section = if p.section.is_some() { None } else { Some(Box::new(section(SectionStart::Continuous, columns))) };
        }
        21 => {
            if let Block::Table(t) = Arc::make_mut(&mut d.body[at]) {
                t.insert_row(0, 0);
            } else {
                drop(d.insert_text(&pos, "\u{000C}", &CharProps::default()));
            }
        }
        24..=26 => drop(d.split_paragraph(&pos)),
        27 => drop(d.split_paragraph(&Pos::body(at, 20))),
        28 if n > 30 && at + 1 < n => drop(d.remove_block(StoryRef::Body, &Path::top(at))),
        29 | 30 => {
            let same = Arc::clone(&d.body[at]);
            d.body.insert(at, same);
        }
        31 => drop(d.insert_text(&pos, &"Tante parole nuove che vanno a capo. ".repeat(40), &CharProps::default())),
        22 => drop(d.insert_text(&pos, "y", &CharProps::default()).and_then(|p| d.delete_range(&pos, &p))),
        _ => {}
    }
    format!("{op} al blocco {at} di {n}")
}

/// Quaranta modifiche a caso su ogni documento, tutte confrontate con l'impaginazione da capo.
fn changes_match(seed: u64) {
    crate::test_fonts();
    for (name, doc, opts) in documents() {
        let (mut d, mut dice, mut undo, mut cache) = (doc.clone(), Dice(seed), Vec::new(), LayoutCache::new());
        check(&d, &mut cache, &opts, name);
        let mut short = 0;
        for step in 0..40 {
            let what = change(&mut d, &mut dice, &mut undo);
            short += usize::from(check(&d, &mut cache, &opts, &format!("{name}, {seed}, passo {step}: {what}")));
        }
        // Questi documenti non hanno niente che costringe a rifare tutto.
        assert!(short >= 10 || !["testo", "tenuti insieme", "capitoli"].contains(&name), "{name}: riprese {short} volte su 40");
    }
}

#[test]
fn ogni_modifica_da_le_pagine_fatte_da_capo() {
    changes_match(1);
}

#[test]
fn ogni_modifica_da_le_pagine_fatte_da_capo_altri_dadi() {
    changes_match(2);
}

/// Una lettera su documenti senza legami lontani posa solo i blocchi vicini.
#[test]
fn una_lettera_posa_solo_i_blocchi_vicini() {
    let n = 3000;
    let mut d = Document::from_text(&(0..n).map(|i| format!("Paragrafo {i}")).collect::<Vec<_>>().join("\n"));
    footer(&mut d, &["PAGE", "NUMPAGES"]);
    let mut cache = LayoutCache::new();
    let opts = LayoutOptions::default();
    assert!(layout(&d, &mut cache, &opts).pages.len() > 60);
    for at in [n - 5, n / 2, 0, n - 5] {
        typed(&mut d, at, "x");
        let placed = cache.placed;
        let l = layout(&d, &mut cache, &opts);
        let placed = cache.placed - placed;
        assert!(placed < 300, "al blocco {at}: posati {placed} blocchi su {n}");
        assert!(shown(&l) == shown(&layout(&d, &mut LayoutCache::new(), &opts)), "al blocco {at}: pagine diverse");
    }
}

/// La memoria di una lunga scrittura resta quella di una passata intera più un margine fisso.
#[test]
fn la_memoria_non_cresce_a_ogni_lettera() {
    let mut d = Document::from_text(&(0..2000).map(|i| format!("Paragrafo {i}")).collect::<Vec<_>>().join("\n"));
    let mut cache = LayoutCache::new();
    let opts = LayoutOptions::default();
    for i in 0..2500 {
        typed(&mut d, 1990, if i % 60 == 0 { " " } else { "x" });
        layout(&d, &mut cache, &opts);
        let points = cache.kept.as_ref().map_or(0, |k| k.points());
        assert!(points <= 256 && cache.paras.len() < 4000, "{i} lettere: {points} punti, {} paragrafi", cache.paras.len());
    }
    let mut long = text(1400);
    for i in 0..1400 {
        props(&mut long, i, |p| p.page_break_before = Some(i % 2 == 0));
    }
    layout(&long, &mut cache, &opts);
    let points = cache.kept.as_ref().map_or(0, |k| k.points());
    assert!((100..=256).contains(&points), "{points} punti");
    typed(&mut long, 0, "x");
    check(&long, &mut cache, &opts, "un punto ogni tante pagine");
}

type Change = Box<dyn Fn(&mut Document, &mut LayoutOptions)>;

fn change_of(f: impl Fn(&mut Document, &mut LayoutOptions) + 'static) -> Change {
    Box::new(f)
}

/// Per ogni cosa lontana da cui una pagina dipende, un documento e la modifica che la cambia.
fn far_changes() -> Vec<(&'static str, Document, LayoutOptions, Change)> {
    let mut all: Vec<(&'static str, Document, LayoutOptions, Change)> = Vec::new();
    let print = LayoutOptions::default;
    let letter = |at: usize| change_of(move |d, _| typed(d, at, "x"));
    let words = |at: usize| change_of(move |d, _| typed(d, at, &"Tante parole nuove che vanno a capo. ".repeat(60)));

    // Impostazioni, stili, opzioni.
    all.push(("vista", text(40), print(), change_of(|_, o| (o.view, o.web_width) = (ViewMode::Web, 500.0))));
    all.push(("larghezza web", text(40), LayoutOptions { view: ViewMode::Web, web_width: 500.0, ..print() }, change_of(|_, o| o.web_width = 300.0)));
    all.push(("stili", text(40), print(), change_of(|d, _| Arc::make_mut(&mut d.styles).default_chr.size = Some(18.0))));
    all.push((
        "tabulazione",
        {
            let mut d = text(40);
            typed(&mut d, 30, "\t");
            d
        },
        print(),
        change_of(|d, _| d.settings.default_tab = 90.0),
    ));
    all.push((
        "margini a specchio",
        {
            let mut d = text(40);
            d.last_section.margin_left = 130.0;
            d
        },
        print(),
        change_of(|d, _| d.settings.mirror_margins = true),
    ));
    all.push(("sezione", text(40), print(), change_of(|d, _| d.last_section.margin_left = 130.0)));

    // Le parti: note, intestazioni, caselle, separatori.
    let mut d = text(40);
    note(&mut d, NoteKind::Footnote, 30, "Una nota");
    let id = *d.parts.keys().next_back().unwrap();
    let long = change_of(move |d, _| {
        d.insert_text(&Pos { story: StoryRef::Part(id), path: Path::top(0), off: 0 }, "Molto più lunga ", &CharProps::default()).unwrap();
    });
    all.push(("testo di una nota", d.clone(), print(), long));
    let rule = || {
        let p = Paragraph::with_text("Separatore", CharProps::default());
        wordcraft_doc::NoteSeparators { separator: Some(vec![para_block(p)]), continuation_separator: None, continuation_notice: None }
    };
    all.push(("separatore delle note", d, print(), change_of(move |d, _| d.footnote_separators = rule())));
    let mut d = text(40);
    note(&mut d, NoteKind::Endnote, 30, "Una nota");
    all.push(("separatore delle note di chiusura", d, print(), change_of(move |d, _| d.endnote_separators = rule())));
    let mut d = text(40);
    let a = text_box_at(&mut d, &Pos::body(4, 0), &"Un testo che passa da una casella all'altra. ".repeat(9), 160.0, 50.0, beside(20.0));
    let b = text_box_at(&mut d, &Pos::body(30, 0), "", 160.0, 200.0, beside(20.0));
    all.push(("caselle collegate", d, print(), change_of(move |d, _| d.parts.get_mut(&a).unwrap().body.next = Some(b))));

    // La parola che si sta scrivendo, nel corpo e in una nota.
    let mut d = text(60);
    typed(&mut d, 5, "helo ");
    typed(&mut d, 50, "wrld ");
    note(&mut d, NoteKind::Footnote, 30, "helo");
    let proof = LayoutOptions { proofing: true, ..print() };
    let word = |rev: u64, end: usize| Some(TypingWord { rev, start: 0, end });
    let rev = |d: &Document, i: usize| d.para(StoryRef::Body, &Path::top(i)).unwrap().rev;
    let (first, last) = (rev(&d, 5), rev(&d, 50));
    let noted = d.para(StoryRef::Part(*d.parts.keys().next_back().unwrap()), &Path::top(0)).unwrap().rev;
    let at = |w| LayoutOptions { typing_word: w, ..proof.clone() };
    all.push(("parola lasciata", d.clone(), at(word(first, 4)), change_of(move |_, o| o.typing_word = word(last, 4))));
    all.push(("parola finita", d.clone(), at(word(last, 4)), change_of(|_, o| o.typing_word = None)));
    all.push((
        "parola lontana dalla modifica",
        d.clone(),
        at(word(first, 4)),
        change_of(move |d, o| {
            typed(d, 40, "x");
            o.typing_word = word(d.para(StoryRef::Body, &Path::top(40)).unwrap().rev, 1);
        }),
    ));
    all.push((
        "parola dopo la modifica",
        d.clone(),
        at(word(last, 4)),
        change_of(move |d, o| {
            typed(d, 20, "x");
            o.typing_word = None;
        }),
    ));
    all.push((
        "parola in una nota",
        d,
        at(word(noted, 4)),
        change_of(|d, o| {
            typed(d, 5, "x");
            o.typing_word = None;
        }),
    ));

    // Una casella collegata larga quanto il margine interno, che passa alla pagina pari.
    let mut d = Document::from_text(&(0..60).map(|i| format!("Paragrafo {i}")).collect::<Vec<_>>().join("\n"));
    (d.last_section.margin_left, d.last_section.margin_right) = (90.0, 54.0);
    props(&mut d, 10, |p| p.page_break_before = Some(true));
    props(&mut d, 12, |p| p.page_break_before = Some(true));
    let inside = Some(RelSize { from: SizeFrom::InsideMargin, pct: 100_000 });
    let a = text_box_at(&mut d, &Pos::body(5, 0), &"Parole di fila. ".repeat(40), 20.0, 200.0, Float { rel_w: inside, ..page_float(0.0, 72.0) });
    let b = text_box_at(&mut d, &Pos::body(14, 0), "", 144.0, 400.0, page_float(200.0, 300.0));
    d.parts.get_mut(&a).unwrap().body.next = Some(b);
    all.push((
        "casella collegata sulla pagina pari",
        d,
        print(),
        change_of(|d, _| {
            props(d, 10, |p| p.page_break_before = None);
            props(d, 5, |p| p.page_break_before = Some(true));
        }),
    ));

    // Pagine e stili cercati in tutto il documento.
    let marked = |at: usize| {
        let mut d = text(60);
        put(&mut d, at, InlineObject::BookmarkStart { name: "qui".into() });
        d
    };
    let moved = || {
        change_of(|d, _| {
            d.delete_range(&Pos::body(40, 0), &Pos::body(40, 3)).unwrap();
            put(d, 55, InlineObject::BookmarkStart { name: "qui".into() });
        })
    };
    let mut d = marked(40);
    put(&mut d, 3, field("PAGEREF qui"));
    all.push(("rimando nel testo stampato", d, LayoutOptions { output_page_refs: true, ..print() }, moved()));
    let mut d = marked(40);
    footer(&mut d, &["PAGEREF qui"]);
    all.push(("rimando in testata", d, print(), moved()));
    let mut d = text(60);
    props(&mut d, 45, |p| p.style = Some("Heading1".into()));
    footer(&mut d, &["STYLEREF \"Heading 1\""]);
    all.push(("stile in testata", d, print(), letter(45)));
    let mut d = text(60);
    d.settings.footnote_pr = NoteProps { num_restart: Some(NoteRestart::EachPage), ..Default::default() };
    note(&mut d, NoteKind::Footnote, 0, "Prima");
    note(&mut d, NoteKind::Footnote, 2, "Seconda");
    props(&mut d, 3, |p| p.page_break_before = Some(true));
    all.push((
        "nota passata alla pagina dopo",
        d,
        print(),
        change_of(|d, _| {
            props(d, 3, |p| p.page_break_before = None);
            props(d, 2, |p| p.page_break_before = Some(true));
        }),
    ));

    // Numeri che le pagine tenute mostrano.
    let mut d = text(60);
    note(&mut d, NoteKind::Footnote, 5, "Prima");
    note(&mut d, NoteKind::Footnote, 50, "Seconda");
    props(&mut d, 23, |p| p.page_break_before = Some(true));
    all.push((
        "nota tolta",
        d,
        print(),
        change_of(|d, _| {
            d.delete_range(&Pos::body(5, 0), &Pos::body(5, 3)).unwrap();
        }),
    ));
    let mut d = text(60);
    note(&mut d, NoteKind::Footnote, 50, "Seconda");
    props(&mut d, 23, |p| p.page_break_before = Some(true));
    all.push((
        "nota messa prima",
        d,
        print(),
        change_of(|d, _| {
            let id = *d.parts.keys().next().unwrap();
            put(d, 5, InlineObject::NoteRef { kind: NoteKind::Footnote, id, custom: String::new() });
        }),
    ));
    let mut d = text(60);
    footer(&mut d, &["NUMPAGES"]);
    all.push(("una pagina in più", d, print(), words(50)));
    let mut d = text(60);
    footer(&mut d, &["SECTIONPAGES"]);
    para(&mut d, 30).section = Some(Box::new(section(SectionStart::NextPage, 1)));
    all.push((
        "pagine passate da una sezione all'altra",
        d,
        print(),
        change_of(|d, _| {
            let moved = para(d, 30).section.take();
            para(d, 12).section = moved;
        }),
    ));
    let mut d = text(60);
    put(&mut d, 3, field("NUMPAGES"));
    all.push(("pagine contate nel testo", d.clone(), print(), words(50)));
    all.push(("lettera accanto al numero delle pagine", d, print(), letter(3)));
    // Con una pagina sola il totale supposto è quello giusto, e si riprende.
    let mut d = text(6);
    put(&mut d, 0, field("NUMPAGES"));
    all.push(("una seconda pagina, contata nel testo", d, print(), words(4)));
    let mut d = text(60);
    let num = list(&mut d);
    for i in [5, 50] {
        props(&mut d, i, |p| p.numbering = Some(NumRef { num, level: 0 }));
    }
    all.push(("numero d'elenco tolto", d, print(), change_of(|d, _| props(d, 5, |p| p.numbering = None))));
    let eq = |s: &str| InlineObject::Equation {
        linear: s.into(),
        display: true,
        math: wordcraft_doc::math::Math { nodes: wordcraft_doc::math::parse_linear(s), ..Default::default() },
    };
    let mut d = text(60);
    for i in [5, 50] {
        d.insert_block(StoryRef::Body, &Path::top(i), Block::Para(Paragraph::new())).unwrap();
        put(&mut d, i, eq("a=b#"));
    }
    all.push((
        "equazione numerata in meno",
        d.clone(),
        print(),
        change_of(move |d, _| {
            d.delete_range(&Pos::body(5, 0), &Pos::body(5, 3)).unwrap();
            put(d, 5, eq("a=b"));
        }),
    ));
    // Un'intestazione che conta va avanti dall'ultima pagina fatta.
    let mut d = text(60);
    let num = list(&mut d);
    let mut item = Paragraph::with_text("Voce", CharProps::default());
    item.props.numbering = Some(NumRef { num, level: 0 });
    let id = d.add_part(PartKind::Header, vec![para_block(item)]);
    d.last_section.headers.default = Some(id);
    all.push(("elenco in testa alla pagina", d, print(), letter(50)));
    let mut d = text(60);
    d.last_section.line_numbers = Some(LineNumbering { restart: LineNumberRestart::Continuous, ..Default::default() });
    all.push(("righe numerate", d.clone(), print(), words(5)));
    d.insert_text(&Pos::body(12, 0), "\u{000C}", &CharProps::default()).unwrap();
    all.push(("righe numerate oltre un salto", d, print(), words(5)));

    // Il blocco dopo decide dove finisce la pagina di quello prima.
    let mut d = text(60);
    for i in 10..40 {
        props(&mut d, i, |p| p.keep_next = Some(true));
    }
    all.push(("catena di tenuti insieme", d, print(), change_of(|d, _| props(d, 39, |p| p.page_break_before = Some(true)))));

    // Quanto di una nota passa alla pagina dopo lo decide il testo prima di un salto.
    let mut d = text(60);
    note(&mut d, NoteKind::Footnote, 3, &"Una nota molto lunga. ".repeat(260));
    for i in [4, 9] {
        props(&mut d, i, |p| p.page_break_before = Some(true));
    }
    all.push(("resto di una nota", d, print(), change_of(|d, _| typed(d, 1, &"Tante parole nuove. ".repeat(30)))));

    // Due paragrafi per pagina, nella stessa cornice finché il secondo la tiene.
    let mut d = text(60);
    let side = Some(Border { style: BorderStyle::Single, width: 1.0, color: None, space: 4.0 });
    for i in 0..12 {
        props(&mut d, i, |p| p.page_break_before = Some(i % 2 == 0));
    }
    for i in [30, 31] {
        props(&mut d, i, |p| p.borders = Some(Borders { top: side.clone(), bottom: side.clone(), ..Default::default() }));
    }
    all.push(("cornice divisa", d, print(), change_of(|d, _| props(d, 31, |p| p.borders = None))));
    // Una riga in più fra tante uguali: solo la fine lo dice.
    let mut d = text(1);
    d.body = vec![Arc::clone(&d.body[0]); 70].into_iter().collect();
    all.push((
        "una riga in più fra tante uguali",
        d,
        print(),
        change_of(|d, _| {
            let line = Arc::clone(&text(3).body[1]);
            d.body.insert(5, line);
            *para(d, 5) = Paragraph::with_text("Riga", CharProps::default());
        }),
    ));

    // Le sezioni: quale pagina è la prima lo dicono i blocchi.
    let mut d = text(60);
    let first = band(&mut d, PartKind::Header, vec![]);
    d.last_section.headers.first = Some(first);
    d.last_section.title_page = true;
    para(&mut d, 14).section = Some(Box::new(section(SectionStart::NextPage, 1)));
    for i in [15, 16, 18, 19, 20] {
        props(&mut d, i, |p| p.page_break_before = Some(true));
    }
    all.push((
        "fine di sezione spostata",
        d,
        print(),
        change_of(|d, _| {
            let moved = para(d, 14).section.take();
            para(d, 15).section = moved;
        }),
    ));

    // Le figure decodificate per il testo intorno si dividono un tetto.
    let mut d = text(60);
    d.media.insert("disco.png".into(), Arc::new(disc_png(512)));
    for i in 0..5 {
        d.media.insert(format!("grande{i}.png"), Arc::new(truncated_png(8190)));
    }
    props(&mut d, 23, |p| p.page_break_before = Some(true));
    put(&mut d, 50, tight("disco.png"));
    all.push((
        "figure decodificate",
        d,
        print(),
        change_of(move |d, _| {
            for i in 0..5 {
                put(d, 5 + i, tight(&format!("grande{i}.png")));
            }
        }),
    ));
    all
}

#[test]
fn quello_che_cambia_lontano_rifa_le_pagine() {
    crate::test_fonts();
    for (name, before, opts, change) in far_changes() {
        // La modifica, e poi il ritorno indietro.
        let (mut after, mut then) = (before.clone(), opts.clone());
        change(&mut after, &mut then);
        assert!(
            shown(&layout(&before, &mut LayoutCache::new(), &opts)) != shown(&layout(&after, &mut LayoutCache::new(), &then)),
            "{name}: la modifica non si vede"
        );
        let mut cache = LayoutCache::new();
        check(&before, &mut cache, &opts, name);
        check(&after, &mut cache, &then, name);
        check(&before, &mut cache, &opts, &format!("{name}, tornando indietro"));
    }
}

/// Una modifica che si riprende può portare una figura da decodificare: quella dopo non riprende.
#[test]
fn una_figura_arrivata_riprendendo_conta_nel_tetto() {
    crate::test_fonts();
    let (mut d, mut cache) = (text(60), LayoutCache::new());
    d.media.insert("disco.png".into(), Arc::new(disc_png(512)));
    for i in 0..5 {
        d.media.insert(format!("grande{i}.png"), Arc::new(truncated_png(8190)));
    }
    props(&mut d, 23, |p| p.page_break_before = Some(true));
    check(&d, &mut cache, &LayoutOptions::default(), "senza figure");
    put(&mut d, 50, tight("disco.png"));
    check(&d, &mut cache, &LayoutOptions::default(), "una figura");
    for i in 0..5 {
        put(&mut d, 5 + i, tight(&format!("grande{i}.png")));
    }
    check(&d, &mut cache, &LayoutOptions::default(), "tante figure prima");
}

/// Un Invio, una riga e una pagina in più o in meno posano solo i blocchi fino a dove le pagine si
/// ritrovano, qui al capitolo dopo.
#[test]
fn una_riga_in_piu_posa_solo_fino_al_capitolo_dopo() {
    let n = 3000;
    for codes in [&[][..], &["PAGE"], &["PAGE", "NUMPAGES"]] {
        let mut d = Document::from_text(&(0..n).map(|i| format!("Paragrafo {i}")).collect::<Vec<_>>().join("\n"));
        for i in (60..n).step_by(60) {
            props(&mut d, i, |p| p.page_break_before = Some(true));
        }
        footer(&mut d, codes);
        let (mut cache, opts) = (LayoutCache::new(), LayoutOptions::default());
        let mut pages = layout(&d, &mut cache, &opts).pages.len();
        let mut turned = 0;
        for at in [n - 200, n / 2, 130, 5] {
            let line = Pos::body(at, 4);
            let steps: [(&str, Change); 7] = [
                ("Invio", change_of(move |d, _| drop(d.split_paragraph(&line).unwrap()))),
                ("Invio tolto", change_of(move |d, _| drop(d.delete_range(&Pos::body(at, 4), &Pos::body(at + 1, 0)).unwrap()))),
                ("riga quasi piena", change_of(move |d, _| typed(d, at, &"w".repeat(40)))),
                ("riga in più", change_of(move |d, _| typed(d, at, &"parola ".repeat(12)))),
                ("riga in meno", change_of(move |d, _| drop(d.delete_range(&Pos::body(at, 0), &Pos::body(at, 84)).unwrap()))),
                ("pagina in più", change_of(move |d, _| typed(d, at, &"parola ".repeat(900)))),
                ("pagina in meno", change_of(move |d, _| drop(d.delete_range(&Pos::body(at, 0), &Pos::body(at, 6300)).unwrap()))),
            ];
            for (what, step) in steps {
                step(&mut d, &mut LayoutOptions::default());
                let placed = cache.placed;
                let l = layout(&d, &mut cache, &opts);
                let placed = cache.placed - placed;
                assert!(placed < 400, "{codes:?}, {what} al blocco {at}: posati {placed} blocchi su {n}");
                assert!(shown(&l) == shown(&layout(&d, &mut LayoutCache::new(), &opts)), "{codes:?}, {what} al blocco {at}: pagine diverse");
                turned += usize::from(std::mem::replace(&mut pages, l.pages.len()) != l.pages.len());
            }
        }
        assert!(turned >= 8, "{codes:?}: il numero delle pagine è cambiato {turned} volte");
    }
}

/// Di una riga vuota in mezzo alla selezione cambia solo il segno di paragrafo: prende lo stesso
/// l'altezza nuova.
#[test]
fn una_riga_vuota_nella_selezione_prende_la_misura_nuova() {
    let mut d = Document::from_text("prima\n\ndopo");
    let (mut cache, opts) = (LayoutCache::new(), LayoutOptions::default());
    layout(&d, &mut cache, &opts);
    d.format_range(&Pos::body(0, 0), &Pos::body(2, 4), &|c| c.size = Some(40.0)).unwrap();
    check(&d, &mut cache, &opts, "riga vuota a 40 punti");
}

/// Le figure dentro un'area di disegno stanno in un ritaglio, e anche loro sanno il loro blocco.
#[test]
fn una_riga_in_piu_prima_di_un_area_di_disegno() {
    use wordcraft_doc::para::{CanvasStyle, GroupChild, ShapeKind};
    crate::test_fonts();
    let member = InlineObject::Shape {
        kind: ShapeKind::Rectangle,
        w: 60.0,
        h: 40.0,
        fill: None,
        stroke: None,
        stroke_width: 0.0,
        float: Float::default(),
        story: None,
        effects: Default::default(),
        freeform: None,
        extra: Default::default(),
    };
    for float in [Float::default(), Float { wrap: wordcraft_doc::para::Wrap::Square, ..Default::default() }] {
        let canvas = InlineObject::Group {
            w: 100.0,
            h: 60.0,
            float,
            ch_w: 100.0,
            ch_h: 60.0,
            children: vec![GroupChild { x: 20.0, y: 10.0, obj: member.clone() }],
            canvas: Some(CanvasStyle { fill: None, stroke: None, stroke_width: 0.0 }),
        };
        let mut d = text(60);
        d.insert_object(&Pos::body(40, 0), canvas, &CharProps::default()).unwrap();
        props(&mut d, 20, |p| p.page_break_before = Some(true));
        let (mut cache, opts) = (LayoutCache::new(), LayoutOptions::default());
        check(&d, &mut cache, &opts, "prima");
        d.split_paragraph(&Pos::body(6, 1)).unwrap();
        assert!(check(&d, &mut cache, &opts, "Invio prima del disegno"), "rifatto tutto");
    }
}

/// Anche le colonne, con la linea in mezzo e un'interruzione, si ritrovano un po' più avanti.
#[test]
fn una_riga_in_piu_in_un_testo_a_colonne() {
    crate::test_fonts();
    let mut d = text(300);
    d.last_section.columns.count = 2;
    d.last_section.columns.separator = true;
    for i in (20..300).step_by(20) {
        props(&mut d, i, |p| p.page_break_before = Some(true));
        typed(&mut d, i + 1, &wordcraft_doc::para::COLUMN_BREAK.to_string());
    }
    typed(&mut d, 10, &wordcraft_doc::para::COLUMN_BREAK.to_string());
    let (mut cache, opts) = (LayoutCache::new(), LayoutOptions::default());
    check(&d, &mut cache, &opts, "prima");
    let pages = layout(&d, &mut cache, &opts).pages.len();
    let mut more = 0;
    for i in 0..12 {
        d.split_paragraph(&Pos::body(5, 1)).unwrap();
        let placed = cache.placed;
        check(&d, &mut cache, &opts, &format!("Invio {i}"));
        assert!(cache.placed - placed < 150, "Invio {i}: posati {} blocchi", cache.placed - placed);
        more = layout(&d, &mut cache, &opts).pages.len() - pages;
    }
    assert!(more > 0, "nessuna pagina in più");
}

/// Una pagina messa all'inizio di una sezione: quella che la cominciava è la stessa, ma non è più
/// la prima, e cambia intestazione.
#[test]
fn la_prima_pagina_di_una_sezione_che_diventa_la_seconda() {
    crate::test_fonts();
    for lines_before in [0, 1, 3] {
        let mut d = text(60);
        let first = band(&mut d, PartKind::Header, vec![]);
        d.last_section.headers.first = Some(first);
        d.last_section.title_page = true;
        para(&mut d, 14).section = Some(Box::new(section(SectionStart::NextPage, 1)));
        for i in [5, 10, 15, 20, 40] {
            props(&mut d, i, |p| p.page_break_before = Some(true));
        }
        let (mut cache, opts) = (LayoutCache::new(), LayoutOptions::default());
        check(&d, &mut cache, &opts, "prima");
        for i in 0..lines_before {
            d.split_paragraph(&Pos::body(6, 1)).unwrap();
            assert!(check(&d, &mut cache, &opts, "Invio nella sezione prima"), "{i}: rifatto tutto");
        }
        let line = Block::Para(Paragraph::with_text("Riga", CharProps::default()));
        d.insert_block(StoryRef::Body, &Path::top(15 + lines_before), line).unwrap();
        check(&d, &mut cache, &opts, &format!("una pagina prima, dopo {lines_before} Invii"));
    }
}

/// Il piè di pagina col totale si rifà su ogni pagina: le copie col totale vecchio non restano.
#[test]
fn il_totale_che_cambia_non_riempie_la_memoria() {
    let mut d = Document::from_text(&(0..3000).map(|i| format!("Paragrafo {i}")).collect::<Vec<_>>().join("\n"));
    for i in (20..3000).step_by(20) {
        props(&mut d, i, |p| p.page_break_before = Some(true));
    }
    footer(&mut d, &["PAGE", "NUMPAGES"]);
    let (mut cache, opts) = (LayoutCache::new(), LayoutOptions::default());
    layout(&d, &mut cache, &opts);
    for i in 0..30 {
        props(&mut d, 1510, |p| p.page_break_before = Some(i % 2 == 0));
        typed(&mut d, 1510, "x");
        typed(&mut d, 2000, "\u{000C}");
        let placed = cache.placed;
        layout(&d, &mut cache, &opts);
        assert!(cache.placed - placed < 1200, "modifica {i}: posati {} blocchi", cache.placed - placed);
    }
}

/// Una pagina in più prima di un salto: quelle dopo sono le stesse, con un altro numero. Ogni
/// documento ha là qualcosa che dal numero dipende.
#[test]
fn una_pagina_in_piu_rifa_quello_che_ne_mostra_il_numero() {
    crate::test_fonts();
    let plain = || {
        let mut d = text(90);
        for i in [15, 30, 45, 60, 75] {
            props(&mut d, i, |p| p.page_break_before = Some(true));
        }
        d.last_section.margin_left = 110.0;
        d
    };
    let mut all: Vec<(&str, Document)> = Vec::new();
    let mut with = |name, f: &dyn Fn(&mut Document)| {
        let mut d = plain();
        f(&mut d);
        all.push((name, d));
    };
    let numbered = || {
        let mut p = Paragraph::with_text("Pagina ", CharProps::default());
        p.insert_object(p.len(), field("PAGE"), &CharProps::default()).unwrap();
        p
    };
    with("niente", &|_| {});
    with("margini a specchio", &|d| d.settings.mirror_margins = true);
    with("margini a specchio e totale", &|d| {
        d.settings.mirror_margins = true;
        footer(d, &["NUMPAGES"]);
    });
    with("testate pari e dispari", &|d| {
        d.settings.even_odd_headers = true;
        let even = band(d, PartKind::Header, vec![]);
        d.last_section.headers.even = Some(even);
    });
    with("numero nel testo", &|d| put(d, 50, field("PAGE")));
    with("numero in una tabella", &|d| {
        let mut t = Table::new(1, 1, 300.0);
        t.rows[0].cells[0].blocks = vec![para_block(numbered())];
        d.body.insert(50, Arc::new(Block::Table(t)));
    });
    with("numero in una casella", &|d| {
        let id = text_box_at(d, &Pos::body(50, 0), "Casella", 120.0, 60.0, beside(0.0));
        d.parts.get_mut(&id).unwrap().blocks = vec![para_block(numbered())];
    });
    with("numero nel separatore delle note", &|d| {
        note(d, NoteKind::Footnote, 50, "Una nota");
        d.footnote_separators.separator = Some(vec![para_block(numbered())]);
        // Il separatore si compone una volta per sezione.
        para(d, 44).section = Some(Box::new(section(SectionStart::NextPage, 1)));
    });
    with("totale nel testo", &|d| put(d, 50, field("NUMPAGES")));
    with("numero al piede", &|d| footer(d, &["PAGE"]));
    with("totale al piede", &|d| footer(d, &["NUMPAGES"]));
    with("rimando", &|d| {
        put(d, 50, InlineObject::BookmarkStart { name: "qui".into() });
        put(d, 3, field("PAGEREF qui"));
    });
    for (name, float) in [
        ("figura dalla parte interna", Float { h_align: Some(FloatAlign::Inside), ..page_float(0.0, 200.0) }),
        ("figura dal margine interno", Float { h_rel: Anchor::InsideMargin, ..page_float(10.0, 200.0) }),
        ("figura dal margine esterno in alto", Float { v_rel: Anchor::OutsideMargin, ..page_float(200.0, 10.0) }),
        ("figura in verticale", Float { v_align: Some(FloatAlign::Outside), ..page_float(200.0, 0.0) }),
    ] {
        with(name, &|d| put(d, 50, picture(90.0, 70.0, float.clone())));
    }
    let inside = Some(RelSize { from: SizeFrom::InsideMargin, pct: 100_000 });
    with("larga quanto il margine", &|d| {
        text_box_at(d, &Pos::body(50, 0), "Casella", 120.0, 60.0, Float { rel_w: inside, ..page_float(200.0, 200.0) });
    });
    with("alta quanto il margine", &|d| {
        (d.last_section.margin_top, d.last_section.margin_bottom) = (60.0, 110.0);
        text_box_at(d, &Pos::body(50, 0), "Casella", 120.0, 60.0, Float { rel_h: inside, ..page_float(200.0, 200.0) });
    });
    with("rientri a specchio", &|d| {
        props(d, 50, |p| (p.mirror_indents, p.indent_left) = (Some(true), Some(60.0)));
    });
    with("rientri a specchio nello stile", &|d| {
        props(d, 50, |p| p.style = Some("Heading1".into()));
        let style = Arc::make_mut(&mut d.styles).styles.iter_mut().find(|s| s.id == "Heading1").unwrap();
        (style.para.mirror_indents, style.para.indent_left) = (Some(true), Some(60.0));
    });
    with("rientri a specchio dappertutto", &|d| {
        Arc::make_mut(&mut d.styles).default_para.mirror_indents = Some(true);
        props(d, 50, |p| p.indent_left = Some(60.0));
    });
    with("cornice dalla parte interna", &|d| {
        props(d, 50, |p| {
            p.frame = Some(TextFrame {
                w: Some(100.0),
                x_align: Some("inside".into()),
                h_anchor: "page".into(),
                v_anchor: "page".into(),
                y: 300.0,
                wrap: "around".into(),
                ..Default::default()
            });
        });
    });
    let free = |h_align| TableFloat { h_rel: Anchor::Page, v_rel: Anchor::Page, y: 300.0, h_align, ..Default::default() };
    let boxed = move |w: f32, float| {
        let mut t = Table::new(1, 1, w);
        t.props.float = float;
        Arc::new(Block::Table(t))
    };
    with("tabella dalla parte interna", &|d| d.body.insert(50, boxed(100.0, Some(free(Some(FloatAlign::Inside))))));
    // Il testo gira intorno alla tabella del piè di pagina, che da «9» a «10» prende più righe.
    with("tabella libera al piede col numero", &|d| {
        let mut p = Paragraph::default();
        for _ in 0..24 {
            p.insert_object(p.len(), field("PAGE"), &CharProps::default()).unwrap();
        }
        let mut t = Table::new(1, 1, 120.0);
        t.rows[0].cells[0].blocks = vec![para_block(p)];
        t.props.float = Some(free(None));
        let id = d.add_part(PartKind::Footer, vec![Arc::new(Block::Table(t)), para_block(Paragraph::new())]);
        d.last_section.footers.default = Some(id);
        d.last_section.page_num_start = Some(5);
    });
    with("sezione che ricomincia da uno", &|d| {
        para(d, 44).section = Some(Box::new(section(SectionStart::NextPage, 1)));
        d.last_section.page_num_start = Some(1);
        footer(d, &["PAGE"]);
    });
    with("sezione su pagina dispari", &|d| {
        para(d, 44).section = Some(Box::new(section(SectionStart::NextPage, 1)));
        d.last_section.start = SectionStart::OddPage;
    });
    with("sezioni con la prima pagina diversa", &|d| {
        for i in [44, 59] {
            let mut s = section(SectionStart::NextPage, 1);
            s.title_page = true;
            para(d, i).section = Some(Box::new(s));
        }
        let first = band(d, PartKind::Header, vec![]);
        d.last_section.headers.first = Some(first);
    });
    // Nell'intestazione il numero decide le righe: dove una sezione passa da «9» a «10» il testo
    // scende.
    for first in 1..9 {
        with("testata che cresce col numero", &|d| {
            let mut s = section(SectionStart::NextPage, 1);
            (s.page_num_start, s.margin_top) = (Some(first), 40.0);
            para(d, 44).section = Some(Box::new(s));
            d.last_section.start = SectionStart::NextPage;
            d.last_section.margin_top = 40.0;
            let id = band(d, PartKind::Header, (0..40).map(|_| field("PAGE")).collect());
            d.last_section.headers.default = Some(id);
        });
    }
    for (name, doc) in all {
        for at in [1, 5, 20] {
            for words in [30, 60, 90] {
                let (mut d, mut cache, opts) = (doc.clone(), LayoutCache::new(), LayoutOptions::default());
                let before = layout(&d, &mut cache, &opts).pages.len();
                typed(&mut d, at, &"Tante parole nuove che vanno a capo. ".repeat(words));
                let short = check(&d, &mut cache, &opts, &format!("{name}, {words} al blocco {at}"));
                if words == 60 {
                    assert!(layout(&d, &mut cache, &opts).pages.len() > before, "{name}: nessuna pagina in più");
                }
                let free = [
                    "niente",
                    "margini a specchio",
                    "margini a specchio e totale",
                    "testate pari e dispari",
                    "numero al piede",
                    "totale al piede",
                    "rimando",
                    "sezioni con la prima pagina diversa",
                ];
                assert!(short || !free.contains(&name), "{name}: rifatto tutto");
                // Ancora pagine: si conta da quelle di adesso.
                typed(&mut d, at, &"Tante parole nuove che vanno a capo. ".repeat(words));
                check(&d, &mut cache, &opts, &format!("{name}, altre {words} al blocco {at}"));
                d.delete_range(&Pos::body(at, 0), &Pos::body(at, 37 * words)).unwrap();
                check(&d, &mut cache, &opts, &format!("{name}, {words} tolte al blocco {at}"));
                d.split_paragraph(&Pos::body(at, 1)).unwrap();
                check(&d, &mut cache, &opts, &format!("{name}, Invio al blocco {at}"));
            }
        }
    }
}
