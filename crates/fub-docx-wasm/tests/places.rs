//! Due riquadri sullo stesso documento: mentre uno scrive, il posto dell'altro
//! segue il testo, e ciò che scrive dopo finisce dove il suo cursore si vedeva.

use std::path::PathBuf;

use fub_docx_wasm::api::Docs;
use serde_json::{json, Value};

struct Bench {
    docs: Docs,
    h: u32,
}

impl Bench {
    /// Un documento con «Uno», «Due», «Tre» nei primi tre paragrafi.
    fn new() -> Self {
        wordcraft_fonts::FontDb::init_test_fonts();
        let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../fub-format-rich/tests/corpus/banco/lettera.docx");
        let bytes = std::fs::read(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
        let mut docs = Docs::new();
        let h = docs.open(&bytes, b"").expect("si apre").0;
        let mut bench = Bench { docs, h };
        let mut sel = bench.cmd("X", &at(0, 0), "caret.docStart", json!({}));
        for word in ["Uno", "Due", "Tre"] {
            sel = bench.cmd("X", &sel, "text.insert", json!({ "text": word }));
            sel = bench.cmd("X", &sel, "text.newParagraph", json!({}));
        }
        assert_eq!(bench.text(3), "Uno|Due|Tre");
        bench
    }

    /// Un comando di un riquadro; la selezione che lascia.
    fn cmd(&mut self, pane: &str, sel: &Value, id: &str, params: Value) -> Value {
        let request = json!({"id": id, "params": params, "sel": sel, "pane": pane}).to_string();
        let answer = self.docs.command(self.h, request.as_bytes());
        let answer = answer.unwrap_or_else(|e| panic!("{pane}, {id}: {e:?}"));
        parse(&answer)["sel"].clone()
    }

    /// Da dove è partito un tasto, se non da dove il riquadro credeva.
    fn started(&mut self, pane: &str, sel: &Value) -> Value {
        let request =
            json!({"id": "text.insert", "params": {"text": "z"}, "sel": sel, "pane": pane});
        let answer = self.docs.command(self.h, request.to_string().as_bytes());
        parse(&answer.unwrap())["from"].clone()
    }

    fn put(&mut self, pane: &str, sel: &Value, text: &str) -> Value {
        self.cmd(pane, sel, "text.insert", json!({ "text": text }))
    }

    /// Il riquadro mette il cursore in un punto.
    fn click(&mut self, pane: &str, para: u32, off: usize) -> Value {
        let to = at(para, off);
        self.cmd(pane, &to, "caret.set", json!({"pos": to["focus"]}))
    }

    fn caret(&mut self, request: Value) -> Value {
        let answer = self.docs.caret(self.h, request.to_string().as_bytes());
        parse(&answer.unwrap())["sel"].clone()
    }

    fn text(&mut self, paras: u32) -> String {
        let read = |i| {
            let sel = json!({"anchor": at(i, 0)["focus"], "focus": at(i, 99)["focus"]});
            let request = json!({"sel": sel, "ids": []}).to_string();
            let state = parse(&self.docs.state(self.h, request.as_bytes()).unwrap());
            state["selected"].as_str().unwrap_or("").to_owned()
        };
        (0..paras).map(read).collect::<Vec<_>>().join("|")
    }
}

fn parse(text: &str) -> Value {
    serde_json::from_str(text).expect("JSON")
}

fn at(para: u32, off: usize) -> Value {
    let pos = json!({"story": "body", "path": [para], "off": off});
    json!({"anchor": pos, "focus": pos})
}

#[test]
fn what_a_pane_writes_stays_where_its_caret_was() {
    let mut b = Bench::new();
    let one = b.click("A", 2, 1);
    let two = b.click("B", 0, 0);
    let two = b.cmd("B", &two, "text.newParagraph", json!({}));
    b.put("B", &two, "Così ");
    let one = b.put("A", &one, "X");
    assert_eq!(b.text(4), "|Così Uno|Due|TXre");
    // Va avanti da lì, e Annulla toglie il suo.
    b.put("A", &one, "Y");
    assert_eq!(b.text(4), "|Così Uno|Due|TXYre");
}

#[test]
fn the_answer_says_where_a_moved_command_started() {
    let mut b = Bench::new();
    let one = b.click("A", 2, 1);
    assert_eq!(b.started("A", &one), Value::Null);
    let one = b.click("A", 2, 1);
    let two = b.click("B", 0, 0);
    b.cmd("B", &two, "text.newParagraph", json!({}));
    assert_eq!(b.started("A", &one), at(3, 1));
}

#[test]
fn a_chosen_text_is_still_the_chosen_text() {
    let mut b = Bench::new();
    let one = b.click("A", 1, 0);
    let to = at(1, 3)["focus"].clone();
    let one = b.cmd("A", &one, "caret.set", json!({"pos": to, "extend": true}));
    let two = b.click("B", 0, 3);
    b.cmd("B", &two, "text.newParagraph", json!({}));
    b.cmd("A", &one, "text.delete", json!({}));
    assert_eq!(b.text(4), "Uno|||Tre");
}

#[test]
fn undo_in_another_pane_moves_it_too() {
    let mut b = Bench::new();
    let two = b.click("B", 0, 0);
    let two = b.cmd("B", &two, "text.newParagraph", json!({}));
    let one = b.click("A", 3, 1);
    b.cmd("B", &two, "edit.undo", json!({}));
    b.put("A", &one, "X");
    assert_eq!(b.text(3), "Uno|Due|TXre");
}

#[test]
fn asking_for_the_caret_shows_where_it_is_now() {
    let mut b = Bench::new();
    // Una scelta fatta dalla finestra: il nome lo prende chiedendo il cursore.
    let mut one = at(2, 1);
    one = b.caret(json!({"sel": one, "pane": "A"}));
    let two = b.click("B", 0, 0);
    let two = b.cmd("B", &two, "text.newParagraph", json!({}));
    let now = b.caret(json!({"sel": one, "pane": "A"}));
    assert_eq!(now["focus"], at(3, 1)["focus"]);
    assert_ne!(now["place"], one["place"]);
    // Sia la risposta vecchia sia la nuova valgono lo stesso posto.
    b.cmd("B", &two, "text.newParagraph", json!({}));
    assert_eq!(b.caret(json!({"sel": one}))["focus"], at(4, 1)["focus"]);
    assert_eq!(b.caret(json!({"sel": now}))["focus"], at(4, 1)["focus"]);
}

#[test]
fn other_ends_with_an_old_name_are_what_they_say() {
    let mut b = Bench::new();
    let mut one = b.click("A", 2, 1);
    let two = b.click("B", 0, 0);
    b.cmd("B", &two, "text.newParagraph", json!({}));
    one["anchor"] = at(1, 0)["anchor"].clone();
    one["focus"] = at(1, 0)["focus"].clone();
    b.put("A", &one, "X");
    assert_eq!(b.text(4), "|XUno|Due|Tre");
}

#[test]
fn a_pane_alone_and_unknown_names_change_nothing() {
    let mut b = Bench::new();
    let one = b.click("A", 1, 1);
    // Il suo stesso comando non sposta la selezione che aveva prima.
    b.cmd("A", &at(0, 0), "text.newParagraph", json!({}));
    b.put("A", &one, "X");
    assert_eq!(b.text(4), "|UXno|Due|Tre");
    let mut lost = at(2, 0);
    lost["place"] = json!("999999999");
    b.put("A", &lost, "Y");
    assert_eq!(b.text(4), "|UXno|YDue|Tre");
}

/// La lettera del banco appena aperta, senza nessun comando.
fn untouched() -> Bench {
    wordcraft_fonts::FontDb::init_test_fonts();
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../fub-format-rich/tests/corpus/banco/lettera.docx");
    let bytes = std::fs::read(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    let mut docs = Docs::new();
    let h = docs.open(&bytes, b"").expect("si apre").0;
    Bench { docs, h }
}

#[test]
fn a_place_given_before_any_command_is_kept_by_the_first_one() {
    let mut b = untouched();
    let one = b.caret(json!({"sel": at(2, 1), "pane": "A"}));
    b.cmd("B", &at(0, 0), "text.newParagraph", json!({}));
    assert_eq!(
        b.caret(json!({"sel": one, "pane": "A"}))["focus"],
        at(3, 1)["focus"]
    );
}

#[test]
fn a_place_in_a_box_with_a_reused_number_is_a_new_one() {
    let mut b = untouched();
    let place = at(2, 4);
    let first = b.cmd("B", &place, "insert.textBox", json!({"text": "Orario"}));
    let ends = json!({"anchor": first["anchor"], "focus": first["focus"]});
    let old = b.caret(json!({"sel": ends, "pane": "A"}));
    let mut whole = place.clone();
    whole["focus"]["off"] = json!(7);
    b.cmd("B", &whole, "text.delete", json!({}));
    let second = b.cmd("B", &place, "insert.textBox", json!({"text": "Orario"}));
    assert_eq!(second["focus"], first["focus"], "il motore riusa il numero");
    // A sceglie lo stesso punto nella casella nuova.
    let ends = json!({"anchor": second["anchor"], "focus": second["focus"]});
    let new = b.caret(json!({"sel": ends, "pane": "A"}));
    assert_ne!(new["place"], old["place"]);
    // B scrive prima, nella stessa casella: il posto di A segue.
    let mut start = ends["focus"].clone();
    start["off"] = json!(0);
    b.put("B", &json!({"anchor": start, "focus": start}), "abc");
    let off = |sel: &Value| sel["focus"]["off"].as_u64().unwrap();
    let now = b.caret(json!({"sel": new, "pane": "A"}));
    assert_eq!(off(&now), off(&new) + 3);
}
