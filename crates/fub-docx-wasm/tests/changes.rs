//! Le revisioni scritte fuori dal corpo (note, caselle, intestazioni) si elencano, si
//! contano, si raggiungono e si risolvono come quelle del testo.

use std::path::PathBuf;

use fub_docx_wasm::api::Docs;
use serde_json::{json, Value};

fn open(docs: &mut Docs) -> u32 {
    wordcraft_fonts::FontDb::init_test_fonts();
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../fub-format-rich/tests/corpus/banco/lettera.docx");
    let bytes = std::fs::read(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    docs.open(&bytes, b"").expect("si apre").0
}

fn cmd(docs: &mut Docs, h: u32, request: Value) -> Value {
    let answer = docs
        .command(h, request.to_string().as_bytes())
        .unwrap_or_else(|e| panic!("{request}: {e:?}"));
    serde_json::from_str(&answer).expect("JSON")
}

fn state(docs: &mut Docs, h: u32, sel: &Value) -> Value {
    let request = json!({"sel": sel, "ids": []}).to_string();
    serde_json::from_str(&docs.state(h, request.as_bytes()).unwrap()).expect("JSON")
}

fn caret(pos: &Value) -> Value {
    json!({"anchor": pos, "focus": pos})
}

fn body(path: u32, off: usize) -> Value {
    json!({"story": "body", "path": [path], "off": off})
}

fn texts(docs: &mut Docs, h: u32) -> Vec<(String, Value)> {
    let out = cmd(docs, h, json!({"id": "review.changes"}));
    let list = out["result"].as_array().unwrap().iter();
    list.map(|c| {
        (
            c["text"].as_str().unwrap().to_owned(),
            c["start"]["story"].clone(),
        )
    })
    .collect()
}

/// Accettate le revisioni della lettera, una nota e una casella nuove, poi una parola registrata in ognuna.
/// Risponde coi cursori dentro la nota e la casella.
fn outside(docs: &mut Docs, h: u32) -> [Value; 2] {
    cmd(docs, h, json!({"id": "review.acceptAll"}));
    let places = [
        ("references.footnote", json!({}), body(2, 4)),
        ("insert.textBox", json!({"text": "Orario"}), body(4, 2)),
    ]
    .map(|(id, params, at)| {
        cmd(
            docs,
            h,
            json!({"id": id, "params": params, "sel": caret(&at)}),
        )["sel"]["focus"]
            .clone()
    });
    cmd(
        docs,
        h,
        json!({"id": "review.trackChanges", "params": {"value": true}}),
    );
    for (at, text) in places.iter().zip(["nota", "casella"]) {
        cmd(
            docs,
            h,
            json!({"id": "text.insert", "params": {"text": text}, "sel": caret(at)}),
        );
    }
    places
}

#[test]
fn changes_in_a_note_and_a_box_are_listed_counted_and_resolved() {
    let mut docs = Docs::new();
    let h = open(&mut docs);
    let [note, boxed] = outside(&mut docs, h);
    let listed = texts(&mut docs, h);
    assert_eq!(
        listed,
        [
            ("nota".to_owned(), note["story"].clone()),
            ("casella".to_owned(), boxed["story"].clone())
        ]
    );
    let now = state(&mut docs, h, &caret(&note));
    assert_eq!((&now["changes"], &now["change"]), (&json!(2), &json!(true)));
    let far = state(&mut docs, h, &caret(&body(0, 0)));
    assert_eq!(
        (&far["changes"], &far["change"]),
        (&json!(2), &json!(false))
    );

    // Una alla volta: quella accettata esce dall'elenco, l'altra resta.
    cmd(
        &mut docs,
        h,
        json!({"id": "review.accept", "sel": caret(&note)}),
    );
    assert_eq!(
        texts(&mut docs, h),
        [("casella".to_owned(), boxed["story"].clone())]
    );
    cmd(&mut docs, h, json!({"id": "review.rejectAll"}));
    assert_eq!(texts(&mut docs, h), []);
}

/// Il passo avanti e quello indietro attraversano il corpo e le altre storie e
/// ricominciano da capo, senza saltarne.
#[test]
fn next_and_previous_reach_every_change() {
    let mut docs = Docs::new();
    let h = open(&mut docs);
    let steps = |docs: &mut Docs, id: &str, from: Value, n: usize| -> Vec<String> {
        let mut sel = from;
        (0..n)
            .map(|_| {
                let out = cmd(docs, h, json!({"id": id, "sel": sel}));
                sel = out["sel"].clone();
                let request = json!({"sel": sel}).to_string();
                let text = docs.selected_text(h, request.as_bytes()).unwrap();
                let text: Value = serde_json::from_str(&text).unwrap();
                text["text"].as_str().unwrap_or_default().to_owned()
            })
            .collect()
    };
    outside(&mut docs, h);
    let start = caret(&body(0, 0));
    // Solo fuori dal corpo.
    assert_eq!(
        steps(&mut docs, "review.nextChange", start.clone(), 3),
        ["nota", "casella", "nota"]
    );
    for (at, text) in [(body(0, 1), "uno"), (body(1, 1), "due")] {
        cmd(
            &mut docs,
            h,
            json!({"id": "text.insert", "params": {"text": text}, "sel": caret(&at)}),
        );
    }
    let round = ["uno", "due", "nota", "casella", "uno"];
    assert_eq!(
        steps(&mut docs, "review.nextChange", start.clone(), 5),
        round
    );
    let back = ["casella", "nota", "due", "uno", "casella"];
    assert_eq!(steps(&mut docs, "review.previousChange", start, 5), back);
}
