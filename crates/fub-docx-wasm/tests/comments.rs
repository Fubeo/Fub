//! I commenti per la finestra: dove comincia ognuno sulla carta, per la
//! bolla nel margine, e il testo che copre, per la citazione.

use std::path::PathBuf;

use fub_docx_wasm::api::Docs;
use fub_docx_wasm::comments::MAX_QUOTE_CHARS;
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

fn comments(docs: &mut Docs, h: u32) -> Vec<Value> {
    let answer = cmd(docs, h, json!({"id": "review.comments"}));
    answer["result"].as_array().expect("un elenco").clone()
}

#[test]
fn every_comment_says_where_it_is_and_what_it_covers() {
    let mut docs = Docs::default();
    let h = open(&mut docs, "commenti.docx");
    let list = comments(&mut docs, h);
    let quote = |id: u64| {
        let c = list.iter().find(|c| c["id"] == id).expect("c'è");
        c["quote"].as_str().expect("una citazione").to_string()
    };
    assert_eq!(quote(0), "La mostra apre il 21 marzo 2027");
    assert_eq!(quote(3), "il sabato alle 16");
    assert_eq!(quote(5), "le schede delle tre opere");

    // Il posto è quello del cursore all'ancora.
    for c in &list {
        let sel = json!({"anchor": c["anchor"], "focus": c["anchor"]});
        let caret: Value = serde_json::from_str(
            &docs
                .caret(h, json!({"sel": sel}).to_string().as_bytes())
                .unwrap(),
        )
        .unwrap();
        assert!(
            c["end"]["off"].as_u64() >= c["anchor"]["off"].as_u64(),
            "{c}"
        );
        let margin = c["at"]["margin"].as_f64().unwrap();
        assert!(margin > 20.0 && margin < 200.0, "{c}");
        for key in ["page", "x", "top", "height"] {
            assert_eq!(c["at"][key], caret["caret"][key], "{key}: {c}");
        }
    }
    let top = |id: u64| {
        let c = list.iter().find(|c| c["id"] == id).expect("c'è");
        c["at"]["top"].as_f64().expect("impaginato")
    };
    assert!(top(0) < top(3) && top(3) < top(5));
}

#[test]
fn a_comment_over_two_paragraphs_quotes_both_and_stops_at_the_limit() {
    let mut docs = Docs::default();
    let h = open(&mut docs, "revisioni.docx");
    let before = comments(&mut docs, h).len();
    cmd(&mut docs, h, json!({"id": "caret.docStart"}));
    let typed = format!("Uno{}", "a".repeat(MAX_QUOTE_CHARS));
    cmd(
        &mut docs,
        h,
        json!({"id": "text.insert", "params": {"text": "Zero"}}),
    );
    cmd(&mut docs, h, json!({"id": "text.newParagraph"}));
    cmd(
        &mut docs,
        h,
        json!({"id": "text.insert", "params": {"text": typed}}),
    );
    let at = |p: u32, off: u32| json!({"story": "body", "path": [p], "off": off});
    cmd(
        &mut docs,
        h,
        json!({
            "id": "review.newComment",
            "params": {"text": "Nota"},
            "sel": {"anchor": at(0, 2), "focus": at(1, 100)},
        }),
    );
    let list = comments(&mut docs, h);
    assert_eq!(list.len(), before + 1);
    let quote = list[0]["quote"].as_str().unwrap();
    assert!(quote.starts_with("ro Unoaaa"), "{quote}");
    assert!(quote.chars().count() <= MAX_QUOTE_CHARS);
}
