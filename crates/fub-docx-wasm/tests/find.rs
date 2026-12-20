//! Trova nel documento (T27): i risultati di tutte le storie, i loro
//! rettangoli, e la selezione che resta dov'era.

use std::path::PathBuf;

use fub_docx_wasm::api::{Docs, Failure};
use fub_docx_wasm::find::{MAX_HITS, MAX_QUERY_BYTES};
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

fn find(docs: &mut Docs, h: u32, request: Value) -> Result<Value, Failure> {
    docs.find(h, request.to_string().as_bytes())
        .map(|t| parse(&t))
}

fn caret(docs: &mut Docs, h: u32) -> Value {
    parse(&docs.caret(h, b"").unwrap())["sel"].clone()
}

#[test]
fn every_shown_story_is_searched_and_the_selection_stays() {
    let mut docs = Docs::new();
    let h = open(&mut docs);
    cmd(&mut docs, h, "caret.docStart", json!({}));
    cmd(
        &mut docs,
        h,
        "text.insert",
        json!({"text": "Zùcca e zùcca. "}),
    );
    let here = caret(&mut docs, h);
    let note = cmd(&mut docs, h, "references.footnote", json!({}));
    assert_ne!(note["sel"]["focus"]["story"], "body");
    cmd(
        &mut docs,
        h,
        "text.insert",
        json!({"text": "una zùcca in nota"}),
    );
    let before = caret(&mut docs, h);

    let out = find(
        &mut docs,
        h,
        json!({"text": "ZÙCCA", "from": here["focus"]}),
    )
    .unwrap();
    assert_eq!(out["total"], 3, "{out}");
    let hits = out["hits"].as_array().unwrap();
    assert_eq!(hits[0]["start"]["story"], "body");
    assert_eq!(hits[0]["start"]["off"], 0);
    // Gli scarti sono byte: «ù» ne prende due.
    assert_eq!(hits[0]["end"]["off"], 6);
    assert_eq!(hits[2]["start"]["story"], note["sel"]["focus"]["story"]);
    for hit in hits {
        let rect = hit["rects"][0].as_array().expect("un rettangolo");
        assert_eq!(rect.len(), 5);
        assert!(rect[3].as_f64().unwrap() > 1.0, "largo: {hit}");
    }
    // Dopo il cursore, nel testo, non ce n'è più: si va avanti nella nota, e dopo la nota dal primo.
    assert_eq!(out["next"], 2);
    let last = find(
        &mut docs,
        h,
        json!({"text": "zùcca", "from": hits[2]["end"]}),
    )
    .unwrap();
    assert_eq!(last["next"], 0);
    let second = find(
        &mut docs,
        h,
        json!({"text": "zùcca", "from": hits[0]["end"]}),
    )
    .unwrap();
    assert_eq!(second["next"], 1);

    assert_eq!(caret(&mut docs, h), before, "la selezione resta");
    assert_eq!(out["revision"], second["revision"], "non è una modifica");
}

#[test]
fn the_count_is_what_replace_all_replaces() {
    let mut docs = Docs::new();
    let h = open(&mut docs);
    let total = find(&mut docs, h, json!({"text": "e"})).unwrap()["total"].clone();
    assert!(total.as_u64().unwrap() > 1);
    let params = json!({"text": "e", "with": "€", "special": false});
    let done = cmd(&mut docs, h, "edit.replaceAll", params);
    assert_eq!(done["result"]["replaced"], total);
    let after = find(&mut docs, h, json!({"text": "e"})).unwrap();
    assert_eq!((&after["total"], &after["next"]), (&json!(0), &Value::Null));
}

#[test]
fn codes_and_patterns_are_plain_text() {
    let mut docs = Docs::new();
    let h = open(&mut docs);
    cmd(&mut docs, h, "caret.docStart", json!({}));
    cmd(&mut docs, h, "text.insert", json!({"text": "a^pb (c.*) "}));
    for text in ["^p", "(c.*)"] {
        let out = find(&mut docs, h, json!({ "text": text })).unwrap();
        assert_eq!(out["total"], 1, "{text}: {out}");
    }
    // La ricerca di Fub non cambia le scelte di chi usa poi i comandi del motore.
    let empty = find(&mut docs, h, json!({"text": ""})).unwrap();
    assert_eq!(empty["hits"], json!([]));
}

#[test]
fn a_format_waiting_at_the_caret_survives_a_search() {
    let mut docs = Docs::new();
    let h = open(&mut docs);
    cmd(&mut docs, h, "caret.docStart", json!({}));
    cmd(&mut docs, h, "format.bold", json!({}));
    let state = |docs: &mut Docs| {
        parse(&docs.state(h, br#"{"ids": []}"#).unwrap())["format"]["bold"].clone()
    };
    let before = state(&mut docs);
    find(&mut docs, h, json!({"text": "a"})).unwrap();
    assert_eq!(state(&mut docs), before);
}

#[test]
fn limits_and_bad_requests_are_errors() {
    let mut docs = Docs::new();
    let h = open(&mut docs);
    let long = "a".repeat(MAX_QUERY_BYTES + 1);
    assert_eq!(
        find(&mut docs, h, json!({ "text": long }))
            .unwrap_err()
            .code,
        "limit"
    );
    assert_eq!(find(&mut docs, h, json!({})).unwrap_err().code, "request");
    assert_eq!(
        find(&mut docs, 99, json!({"text": "a"})).unwrap_err().code,
        "handle"
    );

    cmd(&mut docs, h, "caret.docStart", json!({}));
    cmd(
        &mut docs,
        h,
        "text.insert",
        json!({"text": "ж ".repeat(MAX_HITS + 5)}),
    );
    let out = find(&mut docs, h, json!({"text": "ж"})).unwrap();
    assert_eq!(out["hits"].as_array().unwrap().len(), MAX_HITS);
    assert_eq!(out["total"], MAX_HITS + 5);
}
