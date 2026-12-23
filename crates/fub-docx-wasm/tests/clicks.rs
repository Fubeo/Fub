//! Il clic nel testo: in quale storia cade un punto della pagina (il corpo, una
//! casella, una nota, l'intestazione) e su quale lettera; ciò che si scrive lì
//! resta lì anche dopo la riapertura.

use std::path::PathBuf;

use fub_docx_wasm::api::Docs;
use serde_json::{json, Value};
use wordcraft_doc::StoryRef;

fn corpus(name: &str) -> Vec<u8> {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../fub-format-rich/tests/corpus")
        .join(name);
    std::fs::read(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()))
}

fn parse(text: &str) -> Value {
    serde_json::from_str(text).expect("JSON")
}

fn open(docs: &mut Docs, bytes: &[u8]) -> u32 {
    wordcraft_fonts::FontDb::init_test_fonts();
    docs.open(bytes, br#"{"now_ms": 1765800000000, "offset_secs": 3600}"#)
        .expect("si apre")
        .0
}

fn cmd(docs: &mut Docs, h: u32, request: Value) -> Value {
    parse(
        &docs
            .command(h, request.to_string().as_bytes())
            .unwrap_or_else(|e| panic!("{request}: {e:?}")),
    )
}

fn at(pos: &Value) -> Value {
    json!({"anchor": pos, "focus": pos})
}

/// Dove sta il cursore a `pos`: la pagina e il suo punto di mezzo.
fn caret(docs: &mut Docs, h: u32, pos: &Value) -> (usize, f32, f32) {
    let out = parse(
        &docs
            .caret(h, json!({"sel": at(pos)}).to_string().as_bytes())
            .unwrap(),
    );
    let c = &out["caret"];
    let n = |k: &str| c[k].as_f64().unwrap_or_else(|| panic!("{pos}: {out}")) as f32;
    (
        c["page"].as_u64().unwrap() as usize,
        n("x") + n("width") / 2.0,
        n("top") + n("height") / 2.0,
    )
}

fn hit(docs: &mut Docs, h: u32, (page, x, y): (usize, f32, f32)) -> Value {
    parse(&docs.hit(h, page, x, y, false).unwrap())["pos"].take()
}

/// Un clic su ogni lettera di `text`, nella storia di `start`, prende quella lettera.
fn every_letter(docs: &mut Docs, h: u32, start: &Value, text: &str) {
    for (off, _) in text.char_indices() {
        let mut pos = start.clone();
        pos["off"] = json!(off);
        let point = caret(docs, h, &pos);
        assert_eq!(hit(docs, h, point), pos, "la lettera {off} a {point:?}");
    }
}

/// Il testo di tutte le storie di un pacchetto: il corpo, e le altre.
fn stories(bytes: &[u8]) -> (String, Vec<String>) {
    let doc = wordcraft_engine::io::open_bytes("x.docx", bytes).expect("si riapre");
    let parts = doc
        .parts
        .keys()
        .map(|id| doc.plain_text(StoryRef::Part(*id)))
        .collect();
    (doc.plain_text(StoryRef::Body), parts)
}

fn boxes(docs: &mut Docs, h: u32) -> Vec<Value> {
    let out = parse(&docs.objects(h, br#"{"page": 0}"#).unwrap());
    let all = out["objects"].as_array().unwrap().clone();
    all.into_iter().filter(|o| o["textBox"] == true).collect()
}

fn group_of(docs: &mut Docs, h: u32) -> Value {
    let out = parse(&docs.objects(h, br#"{"page": 0}"#).unwrap());
    let all = out["objects"].as_array().unwrap();
    let group = all.iter().find(|o| o["kind"] == "group");
    group.expect("il gruppo c'è").clone()
}

fn chosen(pos: &Value) -> Value {
    let mut focus = pos.clone();
    focus["off"] = json!(pos["off"].as_u64().unwrap() + 3);
    json!({"anchor": pos, "focus": focus})
}

/// Una casella larga `w` e alta 60 col testo `text`, sopra il testo della prima
/// pagina: dove comincia il suo testo, e il suo posto nel documento.
fn text_box(docs: &mut Docs, h: u32, text: &str, w: f64, x: f32, y: f32) -> (Value, Value) {
    cmd(docs, h, json!({"id": "caret.docStart"}));
    let made = cmd(
        docs,
        h,
        json!({"id": "insert.textBox", "params": {"text": text, "width": w, "height": 60}}),
    );
    let mut start = made["sel"]["focus"].clone();
    assert_ne!(start["story"], "body");
    start["off"] = json!(0);
    let find = |docs: &mut Docs| {
        let all = boxes(docs, h);
        let own = all
            .iter()
            .find(|o| (o["w"].as_f64().unwrap() - w).abs() < 0.5);
        own.unwrap_or_else(|| panic!("la casella non c'è: {all:?}"))["pos"].clone()
    };
    for (id, params) in [
        ("arrange.wrap", json!({"wrap": "inFrontOfText"})),
        ("arrange.bounds", json!({"page": 0, "x": x, "y": y})),
    ] {
        let sel = chosen(&find(docs));
        cmd(docs, h, json!({"id": id, "params": params, "sel": sel}));
    }
    (start, find(docs))
}

#[test]
fn a_click_in_a_text_box_takes_its_letter_and_what_is_typed_stays_there() {
    let mut docs = Docs::new();
    let h = open(&mut docs, &corpus("banco/lettera.docx"));
    let (body, _) = stories(&docs.package(h).unwrap());
    let (start, _) = text_box(&mut docs, h, "Orario del molo", 200.0, 150.0, 200.0);
    every_letter(&mut docs, h, &start, "Orario del molo");
    // Sotto l'ultima riga, ma dentro la casella: ancora il suo testo.
    let (page, x, y) = caret(&mut docs, h, &start);
    let below = hit(&mut docs, h, (page, x, y + 35.0));
    assert_eq!(below["story"], start["story"]);

    let mut six = start.clone();
    six["off"] = json!(6);
    let point = caret(&mut docs, h, &six);
    let pos = hit(&mut docs, h, point);
    cmd(
        &mut docs,
        h,
        json!({"id": "text.insert", "params": {"text": " estivo"}, "sel": at(&pos)}),
    );
    let (after, parts) = stories(&docs.package(h).unwrap());
    assert!(
        parts.iter().any(|t| t.contains("Orario estivo del molo")),
        "{parts:?}"
    );
    assert_eq!(after.replace('\u{fffc}', ""), body.replace('\u{fffc}', ""));
}

#[test]
fn a_click_in_a_note_takes_the_note_also_beside_its_short_line() {
    let mut docs = Docs::new();
    for id in ["references.footnote", "references.endnote"] {
        let h = open(&mut docs, &corpus("docx/senza-perdite.docx"));
        cmd(&mut docs, h, json!({"id": "caret.docStart"}));
        let made = cmd(&mut docs, h, json!({"id": id}));
        let typed = cmd(
            &mut docs,
            h,
            json!({"id": "text.insert", "params": {"text": "Breve"}}),
        );
        let start = made["sel"]["focus"].clone();
        let end = typed["sel"]["focus"].clone();
        assert_ne!(start["story"], "body");
        let point = caret(&mut docs, h, &start);
        assert_eq!(hit(&mut docs, h, point), start, "{id}");
        // A destra della riga corta, alla sua altezza, si va alla sua fine.
        let (page, x, y) = caret(&mut docs, h, &end);
        assert_eq!(hit(&mut docs, h, (page, x + 200.0, y)), end, "{id}");
        // Nel testo si resta nel testo.
        let body = json!({"story": "body", "path": [0], "off": 0});
        let point = caret(&mut docs, h, &body);
        assert_eq!(hit(&mut docs, h, point)["story"], "body", "{id}");
        cmd(
            &mut docs,
            h,
            json!({"id": "text.insert", "params": {"text": " e chiara"}, "sel": at(&end)}),
        );
        let (_, parts) = stories(&docs.package(h).unwrap());
        assert!(
            parts.iter().any(|t| t.contains("Breve e chiara")),
            "{parts:?}"
        );
    }
}

#[test]
fn a_click_in_a_group_takes_the_box_and_beside_it_the_text() {
    let mut docs = Docs::new();
    let h = open(&mut docs, &corpus("banco/lettera.docx"));
    let (one, _) = text_box(&mut docs, h, "Prima", 200.0, 90.0, 200.0);
    let (two, _) = text_box(&mut docs, h, "Seconda", 210.0, 90.0, 300.0);
    let ours: Vec<Value> = boxes(&mut docs, h)
        .iter()
        .filter(|o| [200, 210].contains(&(o["w"].as_f64().unwrap().round() as i64)))
        .map(|o| o["pos"].clone())
        .collect();
    assert_eq!(ours.len(), 2, "{ours:?}");
    cmd(
        &mut docs,
        h,
        json!({"id": "arrange.group", "sel": chosen(&ours[0]), "also": [ours[1]]}),
    );
    every_letter(&mut docs, h, &one, "Prima");
    every_letter(&mut docs, h, &two, "Seconda");
    // Le caselle del gruppo sono date sulla pagina, dove si vede il loro testo;
    // anche in un gruppo ruotato, che le lascia diritte. (A 90° queste due si
    // coprirebbero, e un clic prenderebbe quella sopra.)
    for deg in [0.0, 30.0, 180.0] {
        let group = group_of(&mut docs, h);
        cmd(
            &mut docs,
            h,
            json!({"id": "arrange.rotation", "params": {"degrees": deg}, "sel": chosen(&group["pos"])}),
        );
        let group = group_of(&mut docs, h);
        assert_eq!(group["deg"], json!(deg));
        for start in [&one, &two] {
            let part = &start["story"]["part"];
            let own = group["parts"].as_array().unwrap();
            let at = own.iter().position(|p| p == part).expect("la sua storia");
            let area: Vec<f32> = serde_json::from_value(group["boxes"][at].clone()).unwrap();
            let (_, x, y) = caret(&mut docs, h, start);
            assert!(
                (area[0]..area[0] + area[2]).contains(&x)
                    && (area[1]..area[1] + area[3]).contains(&y),
                "{deg}°: {x},{y} fuori da {area:?}"
            );
        }
        every_letter(&mut docs, h, &one, "Prima");
        every_letter(&mut docs, h, &two, "Seconda");
    }
    let group = group_of(&mut docs, h);
    cmd(
        &mut docs,
        h,
        json!({"id": "arrange.rotation", "params": {"degrees": 0}, "sel": chosen(&group["pos"])}),
    );
    // Fuori dal gruppo, a un passo dalle sue righe, c'è il testo.
    let (page, _, y) = caret(&mut docs, h, &one);
    assert_eq!(hit(&mut docs, h, (page, 80.0, y))["story"], "body");
}

#[test]
fn a_turned_box_is_clicked_where_its_text_is_seen() {
    let mut docs = Docs::new();
    for deg in [30.0_f64, 90.0, 180.0, 270.0] {
        let h = open(&mut docs, &corpus("banco/lettera.docx"));
        let (start, pos) = text_box(&mut docs, h, "Orario del molo", 200.0, 150.0, 300.0);
        let (_, x0, y0) = caret(&mut docs, h, &start);
        cmd(
            &mut docs,
            h,
            json!({"id": "arrange.rotation", "params": {"degrees": deg}, "sel": chosen(&pos)}),
        );
        let (_, x, y) = caret(&mut docs, h, &start);
        // Il cursore gira col testo intorno al centro della casella.
        let (cx, cy) = (150.0 + 200.0 / 2.0, 300.0 + 60.0 / 2.0);
        let (s, c) = deg.to_radians().sin_cos();
        let (dx, dy) = (f64::from(x0) - cx, f64::from(y0) - cy);
        let want = (cx + dx * c - dy * s, cy + dx * s + dy * c);
        assert!(
            (f64::from(x) - want.0).abs() < 1.5 && (f64::from(y) - want.1).abs() < 1.5,
            "{deg}°: {x},{y} invece di {want:?}"
        );
        every_letter(&mut docs, h, &start, "Orario del molo");
    }
}

#[test]
fn a_click_from_the_text_never_enters_the_header() {
    let mut docs = Docs::new();
    let h = open(&mut docs, &corpus("banco/lettera.docx"));
    cmd(&mut docs, h, json!({"id": "caret.docStart"}));
    let entered = cmd(
        &mut docs,
        h,
        json!({"id": "insert.editHeader", "params": {"page": 0}}),
    );
    let header = entered["sel"]["focus"].clone();
    assert_ne!(header["story"], "body");
    let (page, x, y) = caret(&mut docs, h, &header);
    assert_eq!(hit(&mut docs, h, (page, x, y))["story"], "body");
    let inside = parse(&docs.hit(h, page, x, y, true).unwrap());
    assert_eq!(inside["pos"]["story"], header["story"]);

    // Una casella dell'intestazione si scrive mentre si scrive l'intestazione.
    let made = cmd(
        &mut docs,
        h,
        json!({"id": "insert.textBox", "params": {"text": "Timbro"}, "sel": at(&header), "page": 0}),
    );
    let mut start = made["sel"]["focus"].clone();
    start["off"] = json!(0);
    let (page, x, y) = caret(&mut docs, h, &start);
    let inside = parse(&docs.hit(h, page, x, y, true).unwrap());
    assert_eq!(inside["pos"], start);
    assert_eq!(hit(&mut docs, h, (page, x, y))["story"], "body");
}

#[test]
fn a_drag_stays_in_the_text_it_started_from() {
    let mut docs = Docs::new();
    let h = open(&mut docs, &corpus("banco/lettera.docx"));
    let (start, _) = text_box(&mut docs, h, "Orario del molo", 200.0, 150.0, 200.0);
    let (page, x, y) = caret(&mut docs, h, &start);
    let story: StoryRef = serde_json::from_value(start["story"].clone()).unwrap();
    // Dal corpo, sopra la casella: il corpo che le sta sotto.
    let body = parse(&docs.hit_in(h, page, x, y, StoryRef::Body).unwrap());
    assert_eq!(body["pos"]["story"], "body");
    // Dalla casella, fuori: la sua lettera più vicina.
    let out = parse(&docs.hit_in(h, page, x - 60.0, y - 80.0, story).unwrap());
    assert_eq!(out["pos"], start);
}

#[test]
fn only_what_is_seen_there_keeps_a_double_click_from_the_header() {
    let mut docs = Docs::new();
    let h = open(&mut docs, &corpus("banco/lettera.docx"));
    let seen = |docs: &mut Docs, h: u32, (page, x, y): (usize, f32, f32)| {
        parse(&docs.hit_seen(h, page, x, y).unwrap())["pos"].take()
    };
    let (start, pos) = text_box(&mut docs, h, "Mittente", 200.0, 150.0, 8.0);
    let point = caret(&mut docs, h, &start);
    assert!(point.2 < 40.0, "la casella sta nel margine: {point:?}");
    assert_eq!(seen(&mut docs, h, point), start);
    // Accanto a lei, nel margine, non c'è testo della pagina; nel corpo sì.
    assert_eq!(seen(&mut docs, h, (0, 450.0, point.2)), Value::Null);
    let body = caret(
        &mut docs,
        h,
        &json!({"story": "body", "path": [0], "off": 0}),
    );
    assert_eq!(seen(&mut docs, h, body)["story"], "body");

    // Un'intestazione scritta sotto la casella: davanti vince la casella, dietro al
    // testo vince ciò che si legge.
    cmd(&mut docs, h, json!({"id": "caret.docStart"}));
    cmd(
        &mut docs,
        h,
        json!({"id": "insert.editHeader", "params": {"page": 0}}),
    );
    let long = "Intestazione lunga ".repeat(6);
    let typed = cmd(
        &mut docs,
        h,
        json!({"id": "text.insert", "params": {"text": long}}),
    );
    let mut header = typed["sel"]["focus"].clone();
    header["off"] = json!(30);
    let (_, x, y) = caret(&mut docs, h, &header);
    let find = |docs: &mut Docs| {
        let all = boxes(docs, h);
        all.iter()
            .find(|o| o["parts"][0] == start["story"]["part"])
            .expect("la casella c'è")["pos"]
            .clone()
    };
    assert_eq!(find(&mut docs), pos);
    let place = json!({"page": 0, "x": x - 50.0, "y": y - 30.0});
    cmd(
        &mut docs,
        h,
        json!({"id": "arrange.bounds", "params": place, "sel": chosen(&pos)}),
    );
    let over = seen(&mut docs, h, (0, x, y));
    assert_eq!(over["story"], start["story"]);
    let pos = find(&mut docs);
    cmd(
        &mut docs,
        h,
        json!({"id": "arrange.wrap", "params": {"wrap": "behindText"}, "sel": chosen(&pos)}),
    );
    assert_eq!(seen(&mut docs, h, (0, x, y)), Value::Null);
}
