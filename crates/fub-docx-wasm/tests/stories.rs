//! La casella, la nota o l'intestazione dove sta il cursore di un riquadro sparisce
//! perché un altro la toglie: il cursore va dov'era, e ciò che si scriveva lì non
//! finisce altrove.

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

fn parse(text: &str) -> Value {
    serde_json::from_str(text).expect("JSON")
}

fn cmd(docs: &mut Docs, h: u32, request: Value) -> Value {
    parse(
        &docs
            .command(h, request.to_string().as_bytes())
            .unwrap_or_else(|e| panic!("{request}: {e:?}")),
    )
}

/// Il comando non parte, e perché.
fn refused(docs: &mut Docs, h: u32, request: Value) -> &'static str {
    let answer = docs.command(h, request.to_string().as_bytes());
    answer.expect_err("il comando non doveva partire").code
}

fn at(pos: &Value) -> Value {
    json!({"anchor": pos, "focus": pos})
}

/// La selezione dell'oggetto o del richiamo a `pos`.
fn whole(pos: &Value) -> Value {
    let mut focus = pos.clone();
    focus["off"] = json!(pos["off"].as_u64().unwrap() + 3);
    json!({"anchor": pos, "focus": focus})
}

fn body(path: u32, off: usize) -> Value {
    json!({"story": "body", "path": [path], "off": off})
}

/// Dove finisce un cursore, e se si vede.
fn caret(docs: &mut Docs, h: u32, pos: &Value) -> (Value, bool) {
    let mut out = parse(
        &docs
            .caret(h, json!({"sel": at(pos)}).to_string().as_bytes())
            .unwrap(),
    );
    (out["sel"]["focus"].take(), out["caret"].is_object())
}

fn typing(pos: &Value) -> Value {
    json!({"id": "text.insert", "params": {"text": "x"}, "sel": at(pos), "pane": "a"})
}

#[test]
fn a_box_or_note_removed_by_another_pane_leaves_the_caret_where_it_was() {
    for (id, params) in [
        ("insert.textBox", json!({"text": "Orario"})),
        ("references.footnote", json!({})),
        ("references.endnote", json!({})),
    ] {
        let mut docs = Docs::new();
        let h = open(&mut docs);
        let place = body(2, 4);
        let made = cmd(
            &mut docs,
            h,
            json!({"id": id, "params": params, "sel": at(&place), "pane": "b"}),
        );
        let inside = made["sel"]["focus"].clone();
        assert_ne!(inside["story"], "body", "{id}");
        cmd(&mut docs, h, typing(&inside));
        // L'altro riquadro scrive prima, poi la toglie.
        cmd(
            &mut docs,
            h,
            json!({"id": "text.insert", "params": {"text": "abc"}, "sel": at(&body(2, 0)), "pane": "b"}),
        );
        assert_eq!(caret(&mut docs, h, &inside), (inside.clone(), true), "{id}");
        cmd(
            &mut docs,
            h,
            json!({"id": "text.delete", "sel": whole(&body(2, 7)), "pane": "b"}),
        );
        let bytes = docs.package(h).unwrap();
        assert_eq!(refused(&mut docs, h, typing(&inside)), "story", "{id}");
        assert_eq!(docs.package(h).unwrap(), bytes, "{id}: niente è cambiato");
        assert_eq!(caret(&mut docs, h, &inside), (body(2, 7), true), "{id}");
        // Annulla la riporta, e il cursore ci sta di nuovo.
        cmd(
            &mut docs,
            h,
            json!({"id": "edit.undo", "sel": at(&inside), "pane": "a"}),
        );
        assert_eq!(caret(&mut docs, h, &inside), (inside.clone(), true), "{id}");
        cmd(&mut docs, h, typing(&inside));
    }
}

#[test]
fn what_is_taken_away_by_undo_is_gone_too() {
    let mut docs = Docs::new();
    let h = open(&mut docs);
    let made = cmd(
        &mut docs,
        h,
        json!({"id": "insert.editHeader", "params": {"page": 0}, "sel": at(&body(3, 0)), "pane": "b"}),
    );
    let header = made["sel"]["focus"].clone();
    let made = cmd(
        &mut docs,
        h,
        json!({"id": "insert.textBox", "params": {"text": "Timbro"}, "sel": at(&header), "pane": "b", "page": 0}),
    );
    let stamp = made["sel"]["focus"].clone();
    assert_eq!(caret(&mut docs, h, &stamp), (stamp.clone(), true));
    cmd(&mut docs, h, json!({"id": "edit.undo", "pane": "b"}));
    assert_eq!(refused(&mut docs, h, typing(&stamp)), "story");
    // La casella stava nell'intestazione, che c'è ancora.
    assert_eq!(caret(&mut docs, h, &stamp).0["story"], header["story"]);
}

#[test]
fn closing_the_header_from_one_of_its_boxes_goes_back_to_the_text() {
    let mut docs = Docs::new();
    let h = open(&mut docs);
    let was = body(3, 1);
    let made = cmd(
        &mut docs,
        h,
        json!({"id": "insert.editHeader", "params": {"page": 0}, "sel": at(&was)}),
    );
    let header = made["sel"]["focus"].clone();
    let made = cmd(
        &mut docs,
        h,
        json!({"id": "insert.textBox", "params": {"text": "Timbro"}, "sel": at(&header), "page": 0}),
    );
    let stamp = made["sel"]["focus"].clone();
    assert_ne!(stamp["story"], header["story"]);
    let left = cmd(
        &mut docs,
        h,
        json!({"id": "insert.closeHeader", "sel": at(&stamp)}),
    );
    assert_eq!(left["sel"]["focus"], was);
}

/// Mette una casella o una nota a `place`, e dà la selezione dentro di lei.
fn insert(docs: &mut Docs, h: u32, id: &str, place: &Value) -> Value {
    let made = cmd(docs, h, json!({"id": id, "sel": at(place), "pane": "b"}));
    made["sel"].clone()
}

fn sel_typing(sel: &Value) -> Value {
    json!({"id": "text.insert", "params": {"text": "x"}, "sel": sel, "pane": "a"})
}

fn remove(docs: &mut Docs, h: u32, place: &Value) {
    cmd(
        docs,
        h,
        json!({"id": "text.delete", "sel": whole(place), "pane": "b"}),
    );
}

#[test]
fn a_new_box_or_note_with_the_same_number_is_not_the_old_one() {
    for id in ["insert.textBox", "references.footnote"] {
        let mut docs = Docs::new();
        let h = open(&mut docs);
        let place = body(2, 4);
        let made = insert(&mut docs, h, "insert.textBox", &place);
        let mine = cmd(&mut docs, h, sel_typing(&made))["sel"].clone();
        remove(&mut docs, h, &place);
        let other = insert(&mut docs, h, id, &body(5, 0));
        assert_eq!(
            other["focus"]["story"], mine["focus"]["story"],
            "{id}: il motore riusa il numero"
        );
        let bytes = docs.package(h).unwrap();
        assert_eq!(refused(&mut docs, h, sel_typing(&mine)), "story", "{id}");
        assert_eq!(docs.package(h).unwrap(), bytes, "{id}: niente è cambiato");
        let seen = json!({"sel": mine}).to_string();
        let seen = parse(&docs.caret(h, seen.as_bytes()).unwrap());
        assert_eq!(seen["sel"], at(&place), "{id}");
        // Chi scrive in quella nuova continua.
        cmd(&mut docs, h, sel_typing(&other));
        // Annulla riporta quella vera: è ancora lei, e quella nuova no.
        for _ in 0..3 {
            cmd(&mut docs, h, json!({"id": "edit.undo", "pane": "b"}));
        }
        assert_eq!(refused(&mut docs, h, sel_typing(&other)), "story", "{id}");
        cmd(&mut docs, h, sel_typing(&mine));
    }
}

#[test]
fn redo_brings_back_the_names_too() {
    let mut docs = Docs::new();
    let h = open(&mut docs);
    let made = insert(&mut docs, h, "insert.textBox", &body(2, 4));
    cmd(&mut docs, h, json!({"id": "edit.undo", "pane": "b"}));
    assert_eq!(refused(&mut docs, h, sel_typing(&made)), "story");
    cmd(&mut docs, h, json!({"id": "edit.redo", "pane": "b"}));
    cmd(&mut docs, h, sel_typing(&made));
}

#[test]
fn the_place_of_a_removed_box_follows_the_text() {
    let mut docs = Docs::new();
    let h = open(&mut docs);
    let place = body(2, 4);
    let made = insert(&mut docs, h, "insert.textBox", &place);
    let mine = cmd(&mut docs, h, sel_typing(&made))["sel"].clone();
    remove(&mut docs, h, &place);
    for _ in 0..3 {
        cmd(
            &mut docs,
            h,
            json!({"id": "text.newParagraph", "sel": at(&body(0, 0)), "pane": "b"}),
        );
    }
    cmd(
        &mut docs,
        h,
        json!({"id": "text.insert", "params": {"text": "abc"}, "sel": at(&body(5, 0)), "pane": "b"}),
    );
    assert_eq!(caret(&mut docs, h, &mine["focus"]), (body(5, 7), true));
    assert_eq!(refused(&mut docs, h, sel_typing(&mine)), "story");
}
