//! Le celle scelte sono del riquadro: un altro riquadro sullo stesso documento
//! scrive, annulla, aggiunge righe, e il primo cancella solo le sue; quando
//! non si ritrovano più, il comando non fa niente e lo dice.

use std::path::PathBuf;

use fub_docx_wasm::api::Docs;
use serde_json::{json, Value};

fn parse(text: &str) -> Value {
    serde_json::from_str(text).expect("JSON")
}

/// Un documento con in cima una tabella 3 per 3, «r c» in ogni cella.
struct Bench {
    docs: Docs,
    h: u32,
    path: Vec<Value>,
}

impl Bench {
    fn new() -> Self {
        wordcraft_fonts::FontDb::init_test_fonts();
        let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../fub-format-rich/tests/corpus/docx/stili-elenchi-tabelle.docx");
        let bytes = std::fs::read(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
        let mut docs = Docs::new();
        let h = docs
            .open(&bytes, br#"{"now_ms": 1765800000000}"#)
            .expect("si apre")
            .0;
        let mut bench = Bench {
            docs,
            h,
            path: Vec::new(),
        };
        bench.cmd(None, "caret.docStart", json!({}));
        let made = bench.cmd(None, "insert.table", json!({"rows": 3, "cols": 3}));
        bench.path = made["sel"]["focus"]["path"].as_array().unwrap().clone();
        for row in 0..3 {
            for col in 0..3 {
                let to = bench.caret(row, col);
                bench.cmd(
                    Some(&to),
                    "text.insert",
                    json!({"text": format!("{row}{col}")}),
                );
            }
        }
        bench
    }

    fn try_cmd(&mut self, sel: Option<&Value>, id: &str, params: Value) -> Result<Value, String> {
        let request = json!({"id": id, "params": params, "sel": sel}).to_string();
        self.docs
            .command(self.h, request.as_bytes())
            .map(|answer| parse(&answer))
            .map_err(|failure| failure.code.to_owned())
    }

    fn cmd(&mut self, sel: Option<&Value>, id: &str, params: Value) -> Value {
        self.try_cmd(sel, id, params)
            .unwrap_or_else(|code| panic!("{id}: {code}"))
    }

    fn at(&self, row: u32, col: u32, off: u32) -> Value {
        let mut to = self.path.clone();
        let end = to.len();
        to[end - 3] = json!(row);
        to[end - 2] = json!(col);
        json!({"story": "body", "path": to, "off": off})
    }

    fn caret(&self, row: u32, col: u32) -> Value {
        json!({"anchor": self.at(row, col, 0), "focus": self.at(row, col, 0)})
    }

    /// Il riquadro A sceglie le prime due celle della prima colonna, col
    /// Maiusc e il clic: la selezione che si tiene.
    fn choose(&mut self) -> Value {
        let from = self.caret(0, 0);
        let to = self.at(1, 0, 0);
        self.cmd(Some(&from), "caret.set", json!({"pos": to, "extend": true}))["sel"].clone()
    }

    fn state(&mut self, sel: &Value) -> Value {
        let request = json!({"sel": sel, "ids": []}).to_string();
        parse(&self.docs.state(self.h, request.as_bytes()).unwrap())
    }

    fn caret_of(&mut self, sel: &Value) -> Value {
        let request = json!({ "sel": sel }).to_string();
        parse(&self.docs.caret(self.h, request.as_bytes()).unwrap())
    }

    /// I testi della tabella, riga per riga.
    fn texts(&mut self, rows: u32) -> String {
        let mut out = Vec::new();
        for row in 0..rows {
            let mut line = Vec::new();
            for col in 0..3 {
                let sel = json!({"anchor": self.at(row, col, 0), "focus": self.at(row, col, 9)});
                let selected = self.state(&sel)["selected"].clone();
                line.push(selected.as_str().unwrap_or("-").to_owned());
            }
            out.push(line.join(" "));
        }
        out.join("/")
    }
}

const START: &str = "00 01 02/10 11 12/20 21 22";

#[test]
fn only_the_chosen_cells_are_emptied_after_another_pane_typed() {
    let mut b = Bench::new();
    let chosen = b.choose();
    assert!(chosen["cells"].is_string(), "{chosen}");
    let other = b.caret(2, 2);
    b.cmd(Some(&other), "text.insert", json!({"text": "x"}));
    b.cmd(Some(&chosen), "text.delete", json!({}));
    assert_eq!(b.texts(3), "- 01 02/- 11 12/20 21 x22");
}

#[test]
fn only_the_chosen_cells_are_emptied_after_another_pane_undid() {
    let mut b = Bench::new();
    let other = b.caret(2, 2);
    b.cmd(Some(&other), "text.insert", json!({"text": "x"}));
    let chosen = b.choose();
    b.cmd(Some(&other), "edit.undo", json!({}));
    b.cmd(Some(&chosen), "text.delete", json!({}));
    assert_eq!(b.texts(3), "- 01 02/- 11 12/20 21 22");
}

#[test]
fn a_chosen_cell_another_pane_wrote_in_is_emptied_with_the_others_in_one_step() {
    let mut b = Bench::new();
    let chosen = b.choose();
    let other = b.caret(0, 0);
    b.cmd(Some(&other), "text.insert", json!({"text": "x"}));
    b.cmd(Some(&chosen), "text.delete", json!({}));
    assert_eq!(b.texts(3), "- 01 02/- 11 12/20 21 22");
    b.cmd(None, "edit.undo", json!({}));
    assert_eq!(b.texts(3), "x00 01 02/10 11 12/20 21 22");
}

#[test]
fn a_row_added_above_by_another_pane_moves_them() {
    let mut b = Bench::new();
    let chosen = b.choose();
    let other = b.caret(0, 2);
    b.cmd(Some(&other), "table.insertRowAbove", json!({}));
    let answer = b.caret_of(&chosen);
    assert_eq!(answer["sel"]["anchor"], b.at(1, 0, 0));
    assert_eq!(answer["sel"]["cells"], chosen["cells"]);
    b.cmd(Some(&chosen), "text.delete", json!({}));
    assert_eq!(b.texts(4), "- - -/- 01 02/- 11 12/20 21 22");
}

/// Le celle non si ritrovano: nessun comando che cambia il documento fa
/// qualcosa, nemmeno al cursore; chi legge soltanto risponde col cursore.
#[test]
fn lost_cells_refuse_every_change_and_become_a_caret() {
    let changes = [
        ("text.insert", json!({"text": "y"})),
        ("text.delete", json!({})),
        ("text.backspace", json!({})),
        ("format.bold", json!({})),
        ("edit.cut", json!({})),
        ("table.deleteRow", json!({})),
        ("table.moveRow", json!({"by": 1})),
        ("table.merge", json!({})),
    ];
    let mut b = Bench::new();
    let chosen = b.choose();
    let other = b.caret(0, 1);
    b.cmd(Some(&other), "table.insertRowBelow", json!({}));
    let texts = b.texts(4);
    let before = b.state(&other)["revision"].clone();
    for (id, params) in changes {
        let refused = b.try_cmd(Some(&chosen), id, params);
        assert_eq!(refused.unwrap_err(), "cells", "{id}");
        assert_eq!(b.state(&other)["revision"], before, "{id}");
    }
    assert_eq!(b.texts(4), texts);
    let answer = b.caret_of(&chosen);
    assert!(answer["sel"]["cells"].is_null(), "{answer}");
    assert_eq!(answer["sel"]["anchor"], answer["sel"]["focus"]);
    assert_eq!(answer["rects"], json!([]));
    // Un solo Annulla toglie la riga: i rifiuti non hanno lasciato passi.
    b.cmd(None, "edit.undo", json!({}));
    assert_eq!(b.texts(3), START);
}

#[test]
fn a_deleted_table_and_an_unknown_id_are_lost_cells() {
    let mut b = Bench::new();
    let chosen = b.choose();
    let other = b.caret(2, 2);
    let mut unknown = chosen.clone();
    for id in ["", "0", "99999999999999999999999", "x"] {
        unknown["cells"] = json!(id);
        let refused = b.try_cmd(Some(&unknown), "text.delete", json!({}));
        assert_eq!(refused.unwrap_err(), "cells", "{id:?}");
    }
    assert_eq!(b.texts(3), START);
    b.cmd(Some(&other), "table.deleteTable", json!({}));
    let refused = b.try_cmd(Some(&chosen), "text.delete", json!({}));
    assert_eq!(refused.unwrap_err(), "cells");
}

/// Annulla e Ripeti non guardano la scelta: vanno anche con le celle perse.
#[test]
fn undo_goes_on_with_lost_cells() {
    let mut b = Bench::new();
    let chosen = b.choose();
    let other = b.caret(0, 1);
    b.cmd(Some(&other), "table.insertRowBelow", json!({}));
    b.cmd(Some(&chosen), "edit.undo", json!({}));
    assert_eq!(b.texts(3), START);
}

/// Un testo scelto fra gli stessi due punti non è le celle di un altro
/// riquadro: colora e prende tutto ciò che sta in mezzo, come sempre.
#[test]
fn the_same_ends_without_cells_are_a_text_selection() {
    let mut b = Bench::new();
    let mut text = b.choose();
    let cells = b.caret_of(&text)["rects"].clone();
    text.as_object_mut().unwrap().remove("cells");
    let answer = b.caret_of(&text);
    assert!(answer["sel"]["cells"].is_null(), "{answer}");
    assert_ne!(answer["rects"], cells);
}

/// Due celle una sopra l'altra colorano due celle, larghe come la colonna.
#[test]
fn the_highlight_covers_only_the_chosen_cells() {
    let mut b = Bench::new();
    let chosen = b.choose();
    let rects = b.caret_of(&chosen)["rects"].as_array().unwrap().clone();
    assert_eq!(rects.len(), 2, "{rects:?}");
    assert_eq!((&rects[0][1], &rects[0][3]), (&rects[1][1], &rects[1][3]));
    let row = json!({"anchor": b.at(0, 0, 0), "focus": b.at(0, 0, 0)});
    let to = b.at(0, 2, 0);
    let row = b.cmd(Some(&row), "caret.set", json!({"pos": to, "extend": true}));
    let wide: f64 = row["rects"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| r[3].as_f64().unwrap())
        .sum();
    assert!(
        rects[0][3].as_f64().unwrap() < wide / 2.0,
        "{rects:?} {wide}"
    );
}

/// «Sposta» dal riquadro che ha scelto: le celle restano scelte, anche se un
/// altro riquadro scrive subito dopo.
#[test]
fn moving_them_from_the_same_pane_keeps_them_chosen() {
    let mut b = Bench::new();
    let chosen = b.choose();
    let moved = b.cmd(Some(&chosen), "table.moveRow", json!({"by": 1}))["sel"].clone();
    assert_eq!(moved["anchor"], b.at(1, 0, 0));
    assert!(moved["cells"].is_string(), "{moved}");
    let other = b.caret(0, 0);
    b.cmd(Some(&other), "text.insert", json!({"text": "x"}));
    b.cmd(Some(&moved), "text.delete", json!({}));
    assert_eq!(b.texts(3), "x20 21 22/- 01 02/- 11 12");
}

/// Leggere (lo stato, le parole, il testo scelto) vede le stesse celle.
#[test]
fn reading_sees_the_same_cells() {
    let mut b = Bench::new();
    let chosen = b.choose();
    let other = b.caret(2, 2);
    b.cmd(Some(&other), "text.insert", json!({"text": "x"}));
    assert_eq!(b.state(&chosen)["cells"]["merge"], true);
    b.state(&other);
    let request = json!({ "sel": chosen }).to_string();
    let words = parse(&b.docs.count_words(b.h, request.as_bytes()).unwrap());
    assert_eq!(words["words"], 2);
    b.state(&other);
    let text = parse(&b.docs.selected_text(b.h, request.as_bytes()).unwrap());
    assert_eq!(text["text"], "00\n10");
}
