//! Il testo scelto (T32): intero, su più paragrafi, e senza toccare gli
//! appunti del motore.

use std::path::PathBuf;

use fub_docx_wasm::api::Docs;
use fub_docx_wasm::state::MAX_SELECTION_BYTES;
use serde_json::{json, Value};

fn parse(text: &str) -> Value {
    serde_json::from_str(text).expect("JSON")
}

fn open(docs: &mut Docs) -> u32 {
    wordcraft_fonts::FontDb::init_test_fonts();
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../fub-format-rich/tests/corpus/docx/senza-perdite.docx");
    let bytes = std::fs::read(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    docs.open(&bytes, br#"{"now_ms": 1765800000000}"#)
        .expect("si apre")
        .0
}

fn cmd(docs: &mut Docs, h: u32, id: &str, params: Value) -> Value {
    let request = json!({"id": id, "params": params}).to_string();
    parse(
        &docs
            .command(h, request.as_bytes())
            .expect("il comando riesce"),
    )
}

fn selected(docs: &mut Docs, h: u32, sel: &Value) -> Value {
    let request = json!({ "sel": sel }).to_string();
    parse(&docs.selected_text(h, request.as_bytes()).unwrap())["text"].clone()
}

#[test]
fn the_whole_selection_is_read_in_either_direction() {
    let mut docs = Docs::new();
    let h = open(&mut docs);
    cmd(&mut docs, h, "caret.docStart", json!({}));
    cmd(&mut docs, h, "text.insert", json!({"text": "Prima riga"}));
    cmd(&mut docs, h, "text.newParagraph", json!({}));
    let end = cmd(&mut docs, h, "text.insert", json!({"text": "seconda"}))["sel"]["focus"].clone();
    let start = cmd(&mut docs, h, "caret.docStart", json!({}))["sel"]["focus"].clone();

    let caret = json!({"anchor": start, "focus": start});
    assert_eq!(selected(&mut docs, h, &caret), Value::Null);

    let both = json!({"anchor": end, "focus": start});
    assert_eq!(selected(&mut docs, h, &both), "Prima riga\nseconda");
}

#[test]
fn a_selection_over_the_limit_is_not_cut() {
    let mut docs = Docs::new();
    let h = open(&mut docs);
    let start = cmd(&mut docs, h, "caret.docStart", json!({}))["sel"]["focus"].clone();
    let long = "a".repeat(MAX_SELECTION_BYTES + 1);
    let end = cmd(&mut docs, h, "text.insert", json!({"text": long}))["sel"]["focus"].clone();
    let all = json!({"anchor": start, "focus": end});
    assert_eq!(selected(&mut docs, h, &all), Value::Null);
}
