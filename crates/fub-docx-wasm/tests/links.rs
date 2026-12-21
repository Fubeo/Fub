//! Il link sotto il cursore nello stato dei comandi: ciò che il vassoio
//! mostra premuto e il tratto che «Cambia» e «Togli il link» scelgono.

use std::path::PathBuf;

use fub_docx_wasm::api::Docs;
use serde_json::{json, Value};

fn parse(bytes: &[u8]) -> Value {
    serde_json::from_slice(bytes).expect("una risposta JSON")
}

fn open(docs: &mut Docs) -> u32 {
    wordcraft_fonts::FontDb::init_test_fonts();
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../fub-format-rich/tests/corpus/docx/stili-elenchi-tabelle.docx");
    let bytes = std::fs::read(path).expect("il documento di prova");
    let (handle, _) = docs
        .open(&bytes, br#"{"now_ms": 1765800000000, "offset_secs": 3600}"#)
        .expect("si apre");
    handle
}

fn at(off: usize) -> Value {
    json!({"story": "body", "path": [0], "off": off})
}

fn cmd(docs: &mut Docs, h: u32, id: &str, params: Value, from: usize, to: usize) {
    let request = json!({
        "id": id, "params": params, "sel": {"anchor": at(from), "focus": at(to)}
    });
    docs.command(h, request.to_string().as_bytes())
        .unwrap_or_else(|_| panic!("{id} non parte"));
}

fn link(docs: &mut Docs, h: u32, off: usize) -> Value {
    let request = json!({"sel": {"anchor": at(off), "focus": at(off)}, "ids": []});
    let state = docs
        .state(h, request.to_string().as_bytes())
        .unwrap_or_else(|_| panic!("lo stato a {off}"));
    parse(state.as_bytes())["link"].clone()
}

#[test]
fn the_state_says_the_whole_link_under_the_caret() {
    let mut docs = Docs::new();
    let h = open(&mut docs);
    cmd(
        &mut docs,
        h,
        "text.insert",
        json!({"text": "abcdefghij "}),
        0,
        0,
    );
    assert_eq!(link(&mut docs, h, 3), Value::Null);

    cmd(
        &mut docs,
        h,
        "insert.link",
        json!({"url": "https://uno.it"}),
        2,
        6,
    );
    // Il grassetto a metà divide il testo, non il link.
    cmd(&mut docs, h, "format.bold", Value::Null, 3, 5);
    let whole = json!({"url": "https://uno.it", "start": at(2), "end": at(6)});
    for off in [2, 3, 4, 6] {
        assert_eq!(link(&mut docs, h, off), whole, "a {off}");
    }
    for off in [1, 7] {
        assert_eq!(link(&mut docs, h, off), Value::Null, "a {off}");
    }

    // Due link attaccati: sul confine quello che comincia lì.
    cmd(&mut docs, h, "insert.link", json!({"url": "Nota"}), 6, 8);
    assert_eq!(link(&mut docs, h, 5)["url"], "https://uno.it");
    assert_eq!(link(&mut docs, h, 6)["url"], "Nota");

    // Cambiato sul suo tratto intero, il testo resta lo stesso.
    cmd(
        &mut docs,
        h,
        "insert.link",
        json!({"url": "https://due.it"}),
        2,
        6,
    );
    assert_eq!(link(&mut docs, h, 4)["url"], "https://due.it");
    cmd(&mut docs, h, "insert.removeLink", Value::Null, 2, 6);
    assert_eq!(link(&mut docs, h, 4), Value::Null);
}
