//! Scrivere e cambiare un documento a lungo dà le stesse pagine di chi lo impagina da
//! capo: quello che il motore e il ponte tengono da un tasto all'altro (i paragrafi
//! già composti, le liste di pagina, i richiami) non si vede.

use serde_json::{json, Value};
use wordcraft_doc::{Path, Pos, StoryRef};
use wordcraft_engine::{Selection, Session};
use wordcraft_layout::display::{page_layers, Band, DisplayOptions};
use wordcraft_layout::ViewMode;

use crate::api::{Docs, Handle};
use crate::display::page_json;

/// Numeri a caso, gli stessi a ogni prova.
struct Dice(u64);

impl Dice {
    fn roll(&mut self, n: usize) -> usize {
        self.0 = self
            .0
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);
        (self.0 >> 33) as usize % n.max(1)
    }
}

fn run(docs: &mut Docs, h: Handle, id: &str, params: &Value) -> bool {
    let request = json!({"id": id, "params": params, "pane": "a"});
    docs.command(h, request.to_string().as_bytes()).is_ok()
}

fn go(docs: &mut Docs, h: Handle, pos: Pos) {
    let session = &mut docs.doc(h).unwrap().session;
    session.choose_text(Selection::caret(pos));
}

/// Un documento con titoli, indice, elenchi, bordi, una tabella, note, una casella e i
/// numeri di pagina.
fn rich(docs: &mut Docs) -> Handle {
    wordcraft_fonts::FontDb::init_test_fonts();
    let words = "Una riga di testo che va a capo quando la pagina finisce, con altre parole. ";
    let text: Vec<String> = (0..90)
        .map(|i| format!("{i} {}", words.repeat(i % 4)))
        .collect();
    let doc = wordcraft_doc::Document::from_text(&text.join("\n"));
    let bytes = wordcraft_engine::io::save_bytes("x.docx", &doc).unwrap();
    let h = docs.open(&bytes, b"").unwrap().0;
    let steps = [
        (4, "para.style", json!({"style": "Heading1"})),
        (30, "para.style", json!({"style": "Heading2"})),
        (61, "para.style", json!({"style": "Heading1"})),
        (8, "para.borders", json!({"kind": "outside"})),
        (9, "para.borders", json!({"kind": "outside"})),
        (12, "para.numbering", json!({})),
        (13, "para.numbering", json!({})),
        (40, "para.bullets", json!({})),
        (50, "insert.table", json!({"rows": 3, "cols": 3})),
        (20, "references.footnote", json!({})),
        (35, "insert.textBox", json!({"text": "Casella"})),
        (0, "insert.pageNumber", json!({"align": "center"})),
        (0, "references.toc", json!({})),
    ];
    for (block, id, params) in steps {
        go(docs, h, Pos::body(block, 0));
        assert!(run(docs, h, id, &params), "{id}");
    }
    h
}

/// Le pagine che il ponte dà sono quelle di una sessione nuova sullo stesso documento.
fn check(docs: &mut Docs, h: Handle, step: &str) {
    let session = &mut docs.doc(h).unwrap().session;
    let mut fresh = Session::new(session.doc.clone());
    fresh.prefs.check_spelling = false;
    fresh.view = session.view.clone();
    let (kept, whole) = (session.layout(), fresh.layout());
    assert_eq!(kept.pages.len(), whole.pages.len(), "{step}: pagine");
    assert!(kept.index == whole.index, "{step}: indice");
    let options = DisplayOptions {
        markup: fresh.view.show_markup,
        ..DisplayOptions::default()
    };
    for (i, pg) in whole.pages.iter().enumerate() {
        let [(_, header), (_, body)] = page_layers(&fresh.doc, pg, &options);
        let list = page_json(pg.w, pg.h, None, &header, &body);
        assert!(
            docs.display(h, i).unwrap() == list,
            "{step}: pagina {i} diversa"
        );
        bands(docs, h, i, &list, step);
    }
}

/// Da dove a dove si vede una voce di una lista, come la finestra (`paint/bounds.ts`): chi
/// dipinge salta le voci fuori dal suo tassello.
fn extent(item: &Value) -> (f64, f64) {
    let n = |v: &Value| v.as_f64().unwrap();
    let all = |points: Vec<(f64, f64)>| {
        points
            .into_iter()
            .fold((f64::MAX, f64::MIN), |(a, b), (c, d)| (a.min(c), b.max(d)))
    };
    let each = |list: &Value| list.as_array().unwrap().clone();
    match item["k"].as_str().unwrap() {
        "g" => {
            let z = n(&item["z"]) * item["xs"].as_f64().unwrap_or(1.0).max(1.0);
            let letters = each(&item["cl"]);
            all(letters
                .iter()
                .map(|c| (n(&c[1]) - z * 1.25, n(&c[1]) + z * 0.6))
                .collect())
        }
        "f" | "m" => (n(&item["r"][1]), n(&item["r"][1]) + n(&item["r"][3])),
        "l" => {
            let (a, b, w) = (
                n(&item["p"][1]),
                n(&item["p"][3]),
                n(&item["w"]) / 2.0 + 1.0,
            );
            (a.min(b) - w, a.max(b) + w)
        }
        "x" => all(each(&item["d"]).iter().map(extent).collect()),
        _ => (f64::MIN, f64::MAX),
    }
}

/// Ogni fascia della pagina `i` ha tutte le voci della pagina intera che ci si vedono, uguali e
/// nello stesso ordine: un tassello dentro la fascia si dipinge allo stesso modo con l'una e
/// con l'altra.
fn bands(docs: &mut Docs, h: Handle, i: usize, list: &str, step: &str) {
    let whole: Value = serde_json::from_str(list).unwrap();
    let height = whole["h"].as_f64().unwrap() as f32;
    for k in 0..4 {
        let top = height * k as f32 / 4.0;
        let band = Band {
            top,
            bottom: top + 90.0,
        };
        let part = docs.display_in(h, i, Some(band), false).unwrap();
        let part: Value = serde_json::from_str(&part).unwrap();
        assert_eq!(part["hf"], whole["hf"], "{step}: intestazione");
        let mut left = part["d"].as_array().unwrap().iter().peekable();
        for item in whole["d"].as_array().unwrap() {
            if left.next_if_eq(&item).is_none() {
                let (a, b) = extent(item);
                assert!(
                    b < f64::from(band.top) || a > f64::from(band.bottom),
                    "{step}: pagina {i}, {band:?} senza {item}"
                );
            }
        }
        assert_eq!(left.next(), None, "{step}: pagina {i}, {band:?}, di troppo");
    }
}

fn edits(seed: u64, steps: usize, web: bool) {
    let (mut docs, mut dice) = (Docs::new(), Dice(seed));
    let h = rich(&mut docs);
    if web {
        assert!(run(
            &mut docs,
            h,
            "view.webLayout",
            &json!({"width": 500.0})
        ));
        assert_eq!(docs.doc(h).unwrap().session.view.mode, ViewMode::Web);
    }
    check(&mut docs, h, "aperto");
    let commands = [
        ("text.insert", json!({"text": "a"})),
        (
            "text.insert",
            json!({"text": "parole nuove che allungano la riga "}),
        ),
        ("text.newParagraph", json!({})),
        ("text.newParagraph", json!({})),
        ("text.backspace", json!({})),
        ("text.pageBreak", json!({})),
        ("para.style", json!({"style": "Heading1"})),
        ("para.style", json!({"style": "Normal"})),
        ("para.borders", json!({"kind": "outside"})),
        ("para.borders", json!({"kind": "none"})),
        ("para.numbering", json!({})),
        ("para.keepNext", json!({})),
        ("para.pageBreakBefore", json!({})),
        ("para.spacing", json!({"before": 9.0, "after": 2.0})),
        (
            "styles.modify",
            json!({"style": "Normal", "para": {"spaceAfter": 5.0}}),
        ),
        (
            "styles.modify",
            json!({"style": "Heading1", "chr": {"size": 21.0}}),
        ),
        ("insert.table", json!({"rows": 2, "cols": 2})),
        ("table.style", json!({"style": "GridTable4AccentBlue"})),
        ("references.footnote", json!({})),
        ("references.updateToc", json!({})),
        ("review.trackChanges", json!({})),
        ("format.bold", json!({})),
        ("layout.columns", json!({"count": 2})),
        (
            "layout.columns",
            json!({"count": 3, "apply": "document", "separator": true}),
        ),
        ("layout.columns", json!({"count": 1})),
        ("text.columnBreak", json!({})),
        ("layout.break", json!({"kind": "nextPage"})),
        ("layout.break", json!({"kind": "continuous"})),
        ("layout.break", json!({"kind": "oddPage"})),
        ("layout.orientation", json!({"value": "landscape"})),
        ("layout.orientation", json!({"value": "portrait"})),
        ("insert.textBox", json!({"text": "Un'altra casella"})),
        ("view.webLayout", json!({"width": 320.0})),
        ("view.webLayout", json!({"width": 500.0})),
        ("view.printLayout", json!({})),
        ("view.printLayout", json!({})),
        ("edit.undo", json!({})),
        ("edit.undo", json!({})),
        ("edit.redo", json!({})),
    ];
    let mut done = std::collections::BTreeSet::new();
    for step in 0..steps {
        let doc = &docs.doc(h).unwrap().session.doc;
        let places: Vec<(StoryRef, Path)> = doc
            .shown_stories()
            .into_iter()
            .flat_map(|st| doc.para_paths(st).into_iter().map(move |p| (st, p)))
            .collect();
        let (story, path) = places[dice.roll(places.len())].clone();
        let text = &doc.para(story, &path).unwrap().text;
        let ends: Vec<usize> = text.char_indices().map(|(i, _)| i).collect();
        let off = match dice.roll(3) {
            0 => 0,
            1 => text.len(),
            _ => ends.get(dice.roll(ends.len())).copied().unwrap_or(0),
        };
        go(&mut docs, h, Pos::new(story, path, off));
        let (id, params) = &commands[dice.roll(commands.len())];
        if run(&mut docs, h, id, params) {
            done.insert(*id);
        }
        check(&mut docs, h, &format!("seme {seed}, passo {step}, {id}"));
    }
    assert!(done.len() >= 20, "pochi comandi riusciti: {done:?}");
    for id in [
        "layout.columns",
        "text.columnBreak",
        "layout.break",
        "layout.orientation",
        "insert.textBox",
        "view.webLayout",
        "view.printLayout",
    ] {
        assert!(done.contains(id), "{id} mai riuscito: {done:?}");
    }
}

#[test]
fn random_edits_give_the_pages_of_a_fresh_layout() {
    edits(7, 240, false);
}

#[test]
fn random_edits_in_the_web_view_give_the_page_of_a_fresh_layout() {
    edits(11, 140, true);
}

/// Un comando dice quali liste ha guardato, e una fascia in cui non cambia niente non è sporca.
#[test]
fn a_command_says_which_bands_it_checked() {
    let mut docs = Docs::new();
    let h = rich(&mut docs);
    assert!(run(
        &mut docs,
        h,
        "view.webLayout",
        &json!({"width": 500.0})
    ));
    let near = Band {
        top: 0.0,
        bottom: 200.0,
    };
    let far = Band {
        top: 1500.0,
        bottom: 1700.0,
    };
    let type_at = |docs: &mut Docs, block: usize| -> Value {
        go(docs, h, Pos::body(block, 0));
        let request = json!({"id": "text.insert", "params": {"text": "x"}});
        serde_json::from_str(&docs.command(h, request.to_string().as_bytes()).unwrap()).unwrap()
    };
    docs.display_in(h, 0, Some(near), true).unwrap();
    docs.display_in(h, 0, None, false).unwrap();
    let last = docs.doc(h).unwrap().session.doc.body.len() - 1;
    let answer = type_at(&mut docs, last);
    assert_eq!(answer["dirty"], json!([]), "la fascia è lontana");
    assert_eq!(answer["checked"], json!([[0, 0.0, 200.0]]));
    docs.display_in(h, 0, Some(far), true).unwrap();
    let answer = type_at(&mut docs, 0);
    assert_eq!(answer["dirty"], json!([0]), "una volta sola");
    assert_eq!(
        answer["checked"],
        json!([[0, 0.0, 200.0], [0, 1500.0, 1700.0]])
    );
    // Un comando che non cambia le pagine non ha guardato niente. Il primo spostamento dopo
    // una lettera chiude la parola, e il motore impagina ancora.
    docs.command(h, br#"{"id": "caret.docEnd"}"#).unwrap();
    let moved: Value =
        serde_json::from_str(&docs.command(h, br#"{"id": "caret.docStart"}"#).unwrap()).unwrap();
    assert!(moved.get("checked").is_none());
}

/// Tasti in fila senza chiedere la pagina: la lista si rifà al primo, e poi solo
/// quando la finestra la vuole.
#[test]
fn a_list_nobody_asks_for_is_not_made_again() {
    let mut docs = Docs::new();
    let h = rich(&mut docs);
    docs.display(h, 0).unwrap();
    go(&mut docs, h, Pos::body(5, 0));
    let made = docs.doc(h).unwrap().drawn_lists;
    let request = br#"{"id": "text.insert", "params": {"text": "x"}}"#;
    let mut said = Vec::new();
    for _ in 0..4 {
        let answer: Value = serde_json::from_str(&docs.command(h, request).unwrap()).unwrap();
        said.push((answer["dirty"].clone(), answer["checked"].clone()));
    }
    assert_eq!(docs.doc(h).unwrap().drawn_lists - made, 1);
    assert_eq!(said[0], (json!([0]), json!([[0]])));
    assert_eq!(said[1], (json!([0]), json!([])));
    assert_eq!(said[3], (json!([]), json!([])));
    check(&mut docs, h, "dopo quattro tasti");
}

/// Dopo un comando la lista che la finestra chiede è quella appena fatta.
#[test]
fn a_changed_page_is_drawn_once() {
    let mut docs = Docs::new();
    let h = rich(&mut docs);
    docs.display(h, 0).unwrap();
    go(&mut docs, h, Pos::body(5, 0));
    let made = docs.doc(h).unwrap().drawn_lists;
    assert!(run(&mut docs, h, "text.insert", &json!({"text": "x"})));
    docs.display(h, 0).unwrap();
    assert_eq!(docs.doc(h).unwrap().drawn_lists - made, 1);
    // Una vista che cambia l'aspetto senza impaginare la rifà.
    docs.doc(h).unwrap().session.view.hide_ink = true;
    docs.display(h, 0).unwrap();
    assert_eq!(docs.doc(h).unwrap().drawn_lists - made, 2);
}
