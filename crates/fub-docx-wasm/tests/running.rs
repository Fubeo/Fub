//! L'intestazione, il piè di pagina e il numero di pagina per «Layout» del
//! vassoio: lo stato che li dice e i comandi che li cambiano senza portare
//! il cursore fuori dal testo.

use std::path::PathBuf;

use fub_docx_wasm::api::Docs;
use serde_json::{json, Value};

fn open(docs: &mut Docs, name: &str) -> u32 {
    wordcraft_fonts::FontDb::init_test_fonts();
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../fub-format-rich/tests/corpus/banco")
        .join(name);
    let bytes = std::fs::read(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    docs.open(&bytes, br#"{"now_ms": 1765800000000}"#)
        .expect("si apre")
        .0
}

fn cmd(docs: &mut Docs, h: u32, request: Value) -> Value {
    let answer = docs
        .command(h, request.to_string().as_bytes())
        .expect("riesce");
    serde_json::from_str(&answer).expect("JSON")
}

fn page(docs: &mut Docs, h: u32, sel: &Value) -> Value {
    let request = json!({"ids": [], "sel": sel});
    let answer = docs
        .state(h, request.to_string().as_bytes())
        .expect("lo stato");
    serde_json::from_str::<Value>(&answer).expect("JSON")["page"].clone()
}

/// Un cursore nel corpo, all'inizio del secondo paragrafo.
fn body() -> Value {
    let at = json!({"story": "body", "path": [1], "off": 2});
    json!({"anchor": at, "focus": at})
}

/// Un documento senza intestazione né piè.
fn bare(docs: &mut Docs) -> u32 {
    let h = open(docs, "lettera.docx");
    for id in ["insert.removeHeader", "insert.removeFooter"] {
        cmd(docs, h, json!({"id": id, "sel": body(), "stay": true}));
    }
    h
}

#[test]
fn the_page_says_header_footer_and_number() {
    let mut docs = Docs::default();
    let h = bare(&mut docs);
    let state = page(&mut docs, h, &body());
    assert_eq!(state["header"], Value::Null, "{state}");
    assert_eq!(state["footer"], Value::Null, "{state}");
    assert_eq!(state["number"], "none");
    // La lettera del banco ha due sezioni: tolti da tutte e due, non solo dall'ultima.
    assert_eq!(state["sections"], 2);

    // Il testo dal vassoio: il cursore resta nel corpo, dove scriveva.
    let set = json!({"id": "insert.header", "params": {"text": "Relazione"}, "sel": body(), "stay": true});
    let out = cmd(&mut docs, h, set);
    assert_eq!(out["sel"], body(), "{out}");
    let state = page(&mut docs, h, &body());
    assert_eq!(state["header"], json!({"text": "Relazione"}), "{state}");

    // Una parola in grassetto non è più testo semplice: si modifica sulla pagina.
    let story = out["result"]["story"].clone();
    let at = |offset: u32| json!({"story": {"part": story}, "path": [0], "off": offset});
    let word = json!({"anchor": at(0), "focus": at(4)});
    cmd(&mut docs, h, json!({"id": "format.bold", "sel": word}));
    let state = page(&mut docs, h, &body());
    assert_eq!(state["header"], json!({"text": null}), "{state}");

    let words = json!(["Pagina ", " di "]);
    for (params, number) in [
        (json!({"align": "center", "words": words}), "center"),
        (json!({"align": "right", "words": words}), "right"),
        (json!({"format": "x of y", "words": words}), "of"),
        (json!({"remove": true, "words": words}), "none"),
    ] {
        let run = json!({"id": "insert.pageNumber", "params": params, "sel": body(), "stay": true});
        let out = cmd(&mut docs, h, run);
        assert_eq!(out["sel"], body(), "{out}");
        assert_eq!(page(&mut docs, h, &body())["number"], number, "{params}");
    }
    // Tolto il numero, il piè resta, vuoto: acceso, con il suo testo semplice.
    assert_eq!(page(&mut docs, h, &body())["footer"], json!({"text": ""}));

    let off = json!({"id": "insert.removeHeader", "sel": body(), "stay": true});
    cmd(&mut docs, h, off);
    assert_eq!(page(&mut docs, h, &body())["header"], Value::Null);
    let undo = json!({"id": "edit.undo", "sel": body()});
    cmd(&mut docs, h, undo);
    assert_eq!(page(&mut docs, h, &body())["header"], json!({"text": null}));
}

#[test]
fn without_stay_the_caret_goes_into_the_header() {
    let mut docs = Docs::default();
    let h = bare(&mut docs);
    let set = json!({"id": "insert.header", "params": {"text": "Relazione"}, "sel": body()});
    let out = cmd(&mut docs, h, set);
    assert_ne!(out["sel"]["focus"]["story"], "body", "{out}");
}

#[test]
fn a_note_or_a_text_box_shows_the_header_of_its_own_page() {
    let mut docs = Docs::default();
    let h = bare(&mut docs);
    // Un'intestazione soltanto nell'ultima sezione, e la pagina di prima lì.
    let end = cmd(&mut docs, h, json!({"id": "caret.docEnd"}));
    let last = end["caret"]["page"].clone();
    let set = json!({"id": "insert.header", "params": {"text": "Allegato"}, "sel": end["sel"], "stay": true});
    cmd(&mut docs, h, set);
    assert_eq!(
        page(&mut docs, h, &end["sel"])["header"],
        json!({"text": "Allegato"})
    );
    assert_eq!(page(&mut docs, h, &body())["header"], Value::Null);

    for (id, params) in [
        ("references.footnote", json!({})),
        ("insert.textBox", json!({"text": "Orario"})),
    ] {
        let made = cmd(
            &mut docs,
            h,
            json!({"id": id, "params": params, "sel": body()}),
        );
        let sel = made["sel"].clone();
        assert_ne!(sel["focus"]["story"], "body");
        let hint = json!({"sel": sel, "page": last}).to_string();
        docs.caret(h, hint.as_bytes()).expect("il cursore");
        assert_eq!(page(&mut docs, h, &sel)["header"], Value::Null, "{id}");
    }
}
