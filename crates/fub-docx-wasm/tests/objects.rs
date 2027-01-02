//! Gli oggetti e i disegni del ponte, in nativo: dove stanno, spostarli,
//! toglierli insieme, cambiare un disegno e ritrovarlo nel pacchetto.

use std::collections::BTreeMap;
use std::io::{Cursor, Read};
use std::path::PathBuf;

use fub_docx_wasm::api::{Docs, Failure};
use serde_json::{json, Value};
use wordcraft_engine::cmd::insert::base64_encode;

const SVG: &str = r#"<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><path d="M0 0L80 40"/></svg>"#;
const SVG_2: &str = r#"<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><path d="M0 40L80 0"/></svg>"#;

fn corpus(name: &str) -> Vec<u8> {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../fub-format-rich/tests/corpus/docx")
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
            .expect("il comando riesce"),
    )
}

fn ask(docs: &mut Docs, h: u32, request: Value) -> Result<Vec<Value>, Failure> {
    docs.objects(h, request.to_string().as_bytes())
        .map(|t| parse(&t)["objects"].as_array().unwrap().clone())
}

fn page(docs: &mut Docs, h: u32) -> Vec<Value> {
    ask(docs, h, json!({"page": 0})).unwrap()
}

fn draw(docs: &mut Docs, h: u32, request: Value) -> Result<Value, Failure> {
    docs.set_drawing(h, request.to_string().as_bytes())
        .map(|t| parse(&t))
}

fn parts(bytes: &[u8]) -> BTreeMap<String, Vec<u8>> {
    let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).unwrap();
    (0..zip.len())
        .map(|i| {
            let mut file = zip.by_index(i).unwrap();
            let mut out = Vec::new();
            file.read_to_end(&mut out).unwrap();
            (file.name().unwrap().to_string(), out)
        })
        .collect()
}

/// Il PNG del corpus, in base64.
fn png() -> String {
    base64_encode(&parts(&corpus("oggetti.docx"))["word/media/image1.png"])
}

/// La selezione che sceglie l'oggetto a `pos`.
fn chosen(pos: &Value) -> Value {
    let mut focus = pos.clone();
    focus["off"] = json!(pos["off"].as_u64().unwrap() + 3);
    json!({"anchor": pos, "focus": focus})
}

fn floating(list: &[Value]) -> Value {
    list.iter()
        .find(|o| o["kind"] == "image" && o["wrap"] != "inline")
        .expect("l'immagine ancorata")
        .clone()
}

fn near(a: &Value, b: f64) -> bool {
    (a.as_f64().unwrap() - b).abs() < 0.5
}

#[test]
fn a_page_lists_its_objects_and_its_equation() {
    let mut docs = Docs::new();
    let h = open(&mut docs, &corpus("oggetti.docx"));
    let list = page(&mut docs, h);
    let mut kinds: Vec<&str> = list.iter().map(|o| o["kind"].as_str().unwrap()).collect();
    kinds.sort_unstable();
    assert_eq!(kinds, ["equation", "image", "image", "text"]);
    // Anche la formula lo dice: il client legge ogni campo, e uno che manca è un errore.
    assert!(
        list.iter().all(|o| o.get("ink") == Some(&Value::Null)),
        "nessuno è un tratto a mano"
    );
    assert!(
        list.iter().all(|o| o["hf"] == false),
        "sono tutti nel testo"
    );
    for o in &list {
        assert!(
            o["w"].as_f64().unwrap() > 0.0 && o["h"].as_f64().unwrap() > 0.0,
            "{o}"
        );
        // A ogni posizione si ritrova lo stesso oggetto, e anche sul suo bordo.
        assert_eq!(
            ask(&mut docs, h, json!({"pos": [o["pos"]]})).unwrap()[0],
            *o
        );
        let (x, y) = (
            o["x"].as_f64().unwrap() + 1.0,
            o["y"].as_f64().unwrap() + 1.0,
        );
        let at = json!({"at": {"page": 0, "x": x, "y": y, "edge": 2.0}});
        assert_eq!(ask(&mut docs, h, at).unwrap()[0]["pos"], o["pos"]);
    }
    let text = list.iter().find(|o| o["kind"] == "text").unwrap();
    assert_eq!(
        (&text["textBox"], &text["min"]),
        (&json!(true), &json!(18.0))
    );
    // Dentro la casella c'è il suo testo, non la casella.
    let mid = |k: &str, s: &str| text[k].as_f64().unwrap() + text[s].as_f64().unwrap() / 2.0;
    let inside = json!({"at": {"page": 0, "x": mid("x", "w"), "y": mid("y", "h"), "edge": 5.0}});
    assert_eq!(ask(&mut docs, h, inside).unwrap(), [Value::Null]);
    let alt: Vec<&Value> = list.iter().map(|o| &o["alt"]).collect();
    assert!(alt.contains(&&json!("Un pixel")));
}

#[test]
fn wrong_questions_are_refused() {
    let mut docs = Docs::new();
    let h = open(&mut docs, &corpus("oggetti.docx"));
    let code = |docs: &mut Docs, q: Value| ask(docs, h, q).unwrap_err().code;
    assert_eq!(code(&mut docs, json!({})), "request");
    assert_eq!(code(&mut docs, json!({"page": 0, "pos": []})), "request");
    assert_eq!(code(&mut docs, json!({"page": 99})), "page");
    assert_eq!(
        code(
            &mut docs,
            json!({"at": {"page": 99, "x": 0, "y": 0, "edge": 5}})
        ),
        "page"
    );
    let lost = json!({"pos": [{"story": "body", "path": [99], "off": 7}]});
    assert_eq!(ask(&mut docs, h, lost).unwrap(), [Value::Null]);
    assert_eq!(
        docs.objects(77, b"{\"page\":0}").unwrap_err().code,
        "handle"
    );
}

#[test]
fn a_moved_object_is_at_its_new_place_after_saving() {
    let mut docs = Docs::new();
    let h = open(&mut docs, &corpus("oggetti.docx"));
    let o = floating(&page(&mut docs, h));
    let (x, y) = (
        o["x"].as_f64().unwrap() + 120.0,
        o["y"].as_f64().unwrap() + 60.0,
    );
    let params = json!({"x": x, "y": y, "page": 0, "width": 100.0, "height": 50.0});
    let moved = cmd(
        &mut docs,
        h,
        json!({"id": "arrange.bounds", "params": params, "sel": chosen(&o["pos"])}),
    );
    assert_eq!(
        moved["sel"],
        chosen(&moved["result"]["pos"]),
        "resta scelto"
    );
    let bytes = docs.package(h).unwrap();
    let h = open(&mut docs, &bytes);
    let o = floating(&page(&mut docs, h));
    assert!(near(&o["x"], x) && near(&o["y"], y), "{o}");
    assert!(near(&o["w"], 100.0) && near(&o["h"], 50.0), "{o}");
}

#[test]
fn the_other_chosen_objects_belong_to_the_pane_that_sends_them() {
    let mut docs = Docs::new();
    let h = open(&mut docs, &corpus("oggetti.docx"));
    let images: Vec<Value> = page(&mut docs, h)
        .into_iter()
        .filter(|o| o["kind"] == "image")
        .collect();
    let (a, b) = (&images[0]["pos"], &images[1]["pos"]);
    let turn = |sel: &Value, also: Value| json!({"id": "arrange.rotation", "params": {"degrees": 30}, "sel": chosen(sel), "also": also});
    let both = cmd(&mut docs, h, turn(a, json!([b])));
    assert_eq!(both["also"], json!([b]), "restano scelti tutt'e due");
    let degs = |docs: &mut Docs| -> Vec<f64> {
        let list = ask(docs, h, json!({"pos": [a, b]})).unwrap();
        list.iter().map(|o| o["deg"].as_f64().unwrap()).collect()
    };
    assert_eq!(degs(&mut docs), [30.0, 30.0]);
    // Un altro riquadro gira solo il suo.
    let mut other = turn(a, json!([]));
    other["params"]["degrees"] = json!(60);
    let one = cmd(&mut docs, h, other);
    assert!(one.get("also").is_none());
    assert_eq!(degs(&mut docs), [60.0, 30.0]);
    // Una posizione senza oggetto non entra nella scelta.
    let odd = cmd(
        &mut docs,
        h,
        turn(a, json!([{"story": "body", "path": [0], "off": 0}])),
    );
    assert!(odd.get("also").is_none());
}

/// Sulla pagina la cornice di più oggetti si sposta intera: con lei vanno tutti, non solo il primo.
#[test]
fn several_objects_move_and_wrap_together_in_one_undo_step() {
    let mut docs = Docs::new();
    let h = open(&mut docs, &corpus("oggetti.docx"));
    let images: Vec<Value> = page(&mut docs, h)
        .into_iter()
        .filter(|o| o["kind"] == "image")
        .map(|o| o["pos"].clone())
        .collect();
    let (floating, inline) = (&images[0], &images[1]);
    let run = |docs: &mut Docs, id: &str, params: Value, sel: &Value, also: &Value| {
        cmd(
            docs,
            h,
            json!({"id": id, "params": params, "sel": chosen(sel), "also": [also]}),
        )
    };
    let now = |docs: &mut Docs| ask(docs, h, json!({"pos": [floating, inline]})).unwrap();
    let wraps =
        |docs: &mut Docs| -> Vec<Value> { now(docs).iter().map(|o| o["wrap"].clone()).collect() };
    let by = json!({"dx": 10, "dy": 5});
    let start = now(&mut docs);
    assert_eq!(wraps(&mut docs), ["square", "inline"]);

    // Quello nella riga sta nella riga, da qualunque dei due si cominci; l'altro si sposta.
    run(&mut docs, "arrange.nudge", by.clone(), inline, floating);
    let moved = now(&mut docs);
    assert_ne!(moved[0]["x"], start[0]["x"]);
    assert_eq!(moved[1], start[1]);
    cmd(&mut docs, h, json!({"id": "edit.undo"}));
    assert_eq!(now(&mut docs), start);

    let both = run(
        &mut docs,
        "arrange.wrap",
        json!({"wrap": "inFrontOfText"}),
        floating,
        inline,
    );
    assert_eq!(both["also"], json!([inline]), "restano scelti tutt'e due");
    assert_eq!(both["sel"]["anchor"]["path"], floating["path"]);
    assert_eq!(wraps(&mut docs), ["inFrontOfText", "inFrontOfText"]);
    let before = now(&mut docs);
    run(&mut docs, "arrange.nudge", by, floating, inline);
    let x = |list: &[Value], i: usize| list[i]["x"].as_f64().unwrap();
    let after = now(&mut docs);
    for i in [0, 1] {
        assert!((x(&after, i) - x(&before, i) - 10.0).abs() < 0.01, "{i}");
    }
    run(
        &mut docs,
        "arrange.sendBackward",
        json!({}),
        floating,
        inline,
    );
    assert_eq!(wraps(&mut docs), ["behindText", "behindText"]);
    // Ogni comando si annulla in un passo.
    for _ in 0..3 {
        cmd(&mut docs, h, json!({"id": "edit.undo"}));
    }
    assert_eq!(now(&mut docs), start);
}

#[test]
fn several_objects_are_deleted_in_one_undo_step() {
    let mut docs = Docs::new();
    let h = open(&mut docs, &corpus("oggetti.docx"));
    let start = page(&mut docs, h);
    let mut at: Vec<Value> = start
        .iter()
        .filter(|o| o["kind"] == "image")
        .map(|o| o["pos"].clone())
        .collect();
    at.sort_by_key(|p| std::cmp::Reverse(p["path"][0].as_u64()));
    for (i, pos) in at.iter().enumerate() {
        cmd(
            &mut docs,
            h,
            json!({"id": "text.delete", "sel": chosen(pos), "join": i > 0}),
        );
    }
    assert!(page(&mut docs, h).iter().all(|o| o["kind"] != "image"));
    cmd(&mut docs, h, json!({"id": "edit.undo"}));
    assert_eq!(page(&mut docs, h), start);
}

#[test]
fn a_drawing_enters_changes_and_survives_saving() {
    let mut docs = Docs::new();
    let h = open(&mut docs, &corpus("oggetti.docx"));
    let start = json!({"story": "body", "path": [0], "off": 0});
    let sel = json!({"anchor": start, "focus": start});
    let new = draw(
        &mut docs,
        h,
        json!({"sel": sel, "svg": SVG, "png": png(), "w": 160, "h": 80, "alt": "Schema"}),
    )
    .unwrap();
    assert_eq!(new["result"]["pos"], start);
    assert_eq!(new["revision"], "1");
    let made = ask(&mut docs, h, json!({"pos": [start]})).unwrap()[0].clone();
    // La misura chiesta, in punti, non quella del PNG, che qui è di un punto solo.
    assert!(near(&made["w"], 160.0) && near(&made["h"], 80.0), "{made}");
    assert_eq!(made["alt"], "Schema");
    let key = made["svg"].as_str().unwrap().to_string();
    assert_eq!(docs.media(h, &key).unwrap(), SVG.as_bytes());

    // Salvato e riaperto, spostato fuori dalla riga, poi cambiato.
    let saved = docs.package(h).unwrap();
    let h = open(&mut docs, &saved);
    let out = cmd(
        &mut docs,
        h,
        json!({"id": "arrange.wrap", "params": {"wrap": "square"}, "sel": chosen(&start)}),
    );
    let pos = out["sel"]["anchor"].clone();
    let placed = docs.package(h).unwrap();
    let h = open(&mut docs, &placed);
    let before = ask(&mut docs, h, json!({"pos": [pos]})).unwrap()[0].clone();
    assert_eq!(
        docs.media(h, before["svg"].as_str().unwrap()).unwrap(),
        SVG.as_bytes()
    );

    // Intanto un altro riquadro scrive prima: il disegno si ritrova dal suo SVG.
    let old = json!({"pos": pos, "svg": before["svg"]});
    cmd(
        &mut docs,
        h,
        json!({"id": "text.insert", "params": {"text": "Prima "}, "sel": sel}),
    );
    let changed = draw(&mut docs, h, json!({"of": old, "svg": SVG_2, "png": png()})).unwrap();
    let after = ask(&mut docs, h, json!({"pos": [changed["result"]["pos"]]})).unwrap()[0].clone();
    assert_eq!(
        docs.media(h, after["svg"].as_str().unwrap()).unwrap(),
        SVG_2.as_bytes()
    );
    for k in ["w", "h", "wrap", "alt"] {
        assert_eq!(after[k], before[k], "{k}");
    }
    // Quello di prima non c'è più: si dice, e il documento resta com'è.
    let gone = draw(&mut docs, h, json!({"of": old, "svg": SVG, "png": png()})).unwrap_err();
    assert_eq!(gone.code, "failed");

    cmd(&mut docs, h, json!({"id": "edit.undo"}));
    let back = ask(&mut docs, h, json!({"pos": [changed["result"]["pos"]]})).unwrap()[0].clone();
    assert_eq!(back["svg"], before["svg"], "un solo passo indietro");
    cmd(&mut docs, h, json!({"id": "edit.redo"}));

    let (old, new) = (parts(&placed), parts(&docs.package(h).unwrap()));
    assert!(
        new.values().any(|b| b == SVG_2.as_bytes()),
        "il disegno nuovo è nel file"
    );
    assert!(
        !new.values().any(|b| b == SVG.as_bytes()),
        "quello vecchio non resta nel file"
    );
    for name in ["word/styles.xml", "word/settings.xml"] {
        assert_eq!(old.get(name), new.get(name), "{name}");
    }
}

#[test]
fn a_wrong_drawing_changes_nothing() {
    let mut docs = Docs::new();
    let h = open(&mut docs, &corpus("oggetti.docx"));
    let before = docs.package(h).unwrap();
    for bad in [
        json!({"svg": "ciao", "png": png()}),
        json!({"svg": SVG, "png": base64_encode(b"non un PNG")}),
        json!({"svg": SVG, "png": "%%"}),
    ] {
        assert_eq!(draw(&mut docs, h, bad).unwrap_err().code, "params");
    }
    assert_eq!(parts(&before), parts(&docs.package(h).unwrap()));
}

/// Un tratto a mano dice al lazo e a «Riproduci» com'è: l'ordine in cui è
/// nato, la penna, il colore, lo spessore e i suoi punti sulla pagina. Il
/// lazo del motore lo prende con un giro intorno, e lo sposta, lo ricolora e
/// lo toglie un passo di Annulla alla volta; un'immagine non ha `ink`.
#[test]
fn a_stroke_tells_its_ink_and_the_lasso_takes_it() {
    let mut docs = Docs::new();
    let h = open(&mut docs, &corpus("oggetti.docx"));
    for (n, color) in [(0.0, "C0392B"), (40.0, "1F8A4C")] {
        cmd(
            &mut docs,
            h,
            json!({"id": "draw.stroke", "params": {
                "page": 0, "points": [[300.0 + n, 600.0], [320.0 + n, 620.0], [340.0 + n, 600.0]],
                "tool": "pen", "color": color, "width": 2.0,
            }}),
        );
    }
    let all = page(&mut docs, h);
    let strokes: Vec<&Value> = all.iter().filter(|o| !o["ink"].is_null()).collect();
    assert_eq!(strokes.len(), 2, "{all:?}");
    assert!(
        all.iter().any(|o| o["ink"].is_null()),
        "le immagini non hanno inchiostro"
    );
    let first = strokes
        .iter()
        .find(|o| o["ink"]["color"] == "c0392b" || o["ink"]["color"] == "C0392B")
        .expect("il primo tratto");
    let ink = &first["ink"];
    assert_eq!(ink["tool"], "pen");
    assert!(near(&ink["width"], 2.0));
    let pts = ink["paths"][0].as_array().expect("i punti");
    assert_eq!(pts.len(), 3);
    assert!(
        near(&pts[0][0], 300.0) && near(&pts[0][1], 600.0),
        "{pts:?}"
    );
    let orders: Vec<u64> = strokes
        .iter()
        .map(|o| o["ink"]["order"].as_u64().expect("l'ordine"))
        .collect();
    assert_ne!(orders[0], orders[1]);

    // Il giro prende soltanto il primo tratto.
    let taken = cmd(
        &mut docs,
        h,
        json!({"id": "draw.lasso", "params": {
            "page": 0, "points": [[290.0, 590.0], [332.0, 590.0], [332.0, 630.0], [290.0, 630.0]],
        }}),
    );
    assert_eq!(taken["result"]["count"], 1, "{taken}");
    assert_eq!(taken["result"]["selected"][0], first["pos"]);
    cmd(
        &mut docs,
        h,
        json!({"id": "draw.lassoMove", "params": {"dx": 10.0, "dy": 5.0}}),
    );
    let moved = ask(&mut docs, h, json!({"pos": [first["pos"]]})).expect("c'è");
    assert!(near(&moved[0]["ink"]["paths"][0][0][0], 310.0), "{moved:?}");
    cmd(
        &mut docs,
        h,
        json!({"id": "draw.lassoColor", "params": {"color": "1F5FBF"}}),
    );
    let gone = cmd(&mut docs, h, json!({"id": "draw.lassoDelete"}));
    assert_eq!(gone["result"]["deleted"], 1, "{gone}");
    let left = page(&mut docs, h)
        .into_iter()
        .filter(|o| !o["ink"].is_null())
        .count();
    assert_eq!(left, 1);
    cmd(&mut docs, h, json!({"id": "edit.undo"}));
    let back = ask(&mut docs, h, json!({"pos": [first["pos"]]})).expect("c'è");
    assert_eq!(
        back[0]["ink"]["color"]
            .as_str()
            .map(str::to_lowercase)
            .as_deref(),
        Some("1f5fbf")
    );
}

/// La gomma toglie i tratti che le si danno, tutti in un passo di Annulla, e
/// niente altro: la loro posizione è quella che danno gli oggetti.
#[test]
fn the_eraser_takes_the_strokes_it_is_given_in_one_step() {
    let mut docs = Docs::new();
    let h = open(&mut docs, &corpus("oggetti.docx"));
    for n in [0.0, 60.0, 120.0] {
        stroke(&mut docs, h, n, "pen", "C0392B", 2.0);
    }
    let all = page(&mut docs, h);
    let ink = inks(&all);
    let taken = [&ink[0]["pos"], &ink[2]["pos"]];
    let gone = cmd(
        &mut docs,
        h,
        json!({"id": "draw.erase", "params": {"items": taken}}),
    );
    assert_eq!(gone["result"]["deleted"], 2, "{gone}");
    let left = page(&mut docs, h);
    assert_eq!(left.len(), all.len() - 2);
    assert_eq!(inks(&left)[0]["ink"]["paths"], ink[1]["ink"]["paths"]);
    cmd(&mut docs, h, json!({"id": "edit.undo"}));
    assert_eq!(inks(&page(&mut docs, h)).len(), 3);
}

/// Un tratto resta nel file: salvato e riaperto ha la stessa penna, lo
/// stesso colore, lo stesso spessore e gli stessi punti.
#[test]
fn a_stroke_comes_back_from_the_file_as_it_was() {
    let mut docs = Docs::new();
    let h = open(&mut docs, &corpus("oggetti.docx"));
    stroke(&mut docs, h, 0.0, "pen", "C0392B", 1.25);
    stroke(&mut docs, h, 60.0, "pencil", "1F6FD0", 2.0);
    stroke(&mut docs, h, 120.0, "highlighter", "FFE45C", 12.0);
    let before = page(&mut docs, h);
    let saved = docs.package(h).expect("si salva");
    let again = open(&mut docs, &saved);
    let after = page(&mut docs, again);
    let (before, after) = (inks(&before), inks(&after));
    assert_eq!((before.len(), after.len()), (3, 3));
    for (a, b) in before.iter().zip(&after) {
        let (a, b) = (&a["ink"], &b["ink"]);
        for same in ["order", "tool", "color"] {
            assert_eq!(a[same], b[same], "{same}");
        }
        assert!(near(&b["width"], a["width"].as_f64().unwrap()));
        let (a, b) = (points(a), points(b));
        assert_eq!(a.len(), b.len());
        for (p, q) in a.iter().zip(&b) {
            assert!(
                (p.0 - q.0).abs() < 0.1 && (p.1 - q.1).abs() < 0.1,
                "{p:?} {q:?}"
            );
        }
    }
}

/// Un tratto a tre punti nella prima pagina, `dx` punti più a destra.
fn stroke(docs: &mut Docs, h: u32, dx: f64, tool: &str, color: &str, width: f64) {
    cmd(
        docs,
        h,
        json!({"id": "draw.stroke", "params": {
            "page": 0, "points": [[300.0 + dx, 600.0], [320.0 + dx, 620.0], [340.0 + dx, 600.0]],
            "tool": tool, "color": color, "width": width,
        }}),
    );
}

/// I tratti fra gli oggetti, nell'ordine in cui sono nati.
fn inks(objects: &[Value]) -> Vec<&Value> {
    let mut ink: Vec<&Value> = objects.iter().filter(|o| !o["ink"].is_null()).collect();
    ink.sort_by_key(|o| o["ink"]["order"].as_u64());
    ink
}

fn points(ink: &Value) -> Vec<(f64, f64)> {
    let path = ink["paths"][0].as_array().expect("i punti");
    path.iter()
        .map(|p| (p[0].as_f64().unwrap(), p[1].as_f64().unwrap()))
        .collect()
}
