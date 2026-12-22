//! Contare le parole non tocca niente: né le celle scelte, né la formattazione
//! in attesa al cursore, né l'annullamento.

use std::path::PathBuf;

use fub_docx_wasm::api::Docs;
use serde_json::{json, Value};

fn parse(text: &str) -> Value {
    serde_json::from_str(text).expect("JSON")
}

fn open(docs: &mut Docs) -> u32 {
    wordcraft_fonts::FontDb::init_test_fonts();
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../fub-format-rich/tests/corpus/docx/stili-elenchi-tabelle.docx");
    let bytes = std::fs::read(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    docs.open(&bytes, br#"{"now_ms": 1765800000000}"#)
        .expect("si apre")
        .0
}

fn cmd(docs: &mut Docs, h: u32, sel: Option<&Value>, id: &str, params: Value) -> Value {
    let request = json!({"id": id, "params": params, "sel": sel}).to_string();
    parse(
        &docs
            .command(h, request.as_bytes())
            .expect("il comando riesce"),
    )
}

/// Le parole di `sel`, o di tutto il documento.
fn words(docs: &mut Docs, h: u32, sel: Option<&Value>) -> u64 {
    let answer = docs.count_words(h, json!({ "sel": sel }).to_string().as_bytes());
    parse(&answer.expect("si contano"))["words"]
        .as_u64()
        .unwrap()
}

fn caret(at: &Value) -> Value {
    json!({"anchor": at, "focus": at})
}

/// Una tabella 3 per 3 in cima al documento, «r c» in ogni cella; il percorso
/// della cella (0, 0).
fn table(docs: &mut Docs, h: u32) -> Vec<Value> {
    cmd(docs, h, None, "caret.docStart", json!({}));
    let made = cmd(docs, h, None, "insert.table", json!({"rows": 3, "cols": 3}));
    let path = made["sel"]["focus"]["path"].as_array().unwrap().clone();
    for row in 0..3 {
        for col in 0..3 {
            let to = caret(&cell(&path, row, col));
            let text = format!("r{row} c{col}");
            cmd(docs, h, Some(&to), "text.insert", json!({ "text": text }));
        }
    }
    path
}

fn cell(path: &[Value], row: u32, col: u32) -> Value {
    let mut to = path.to_vec();
    let end = to.len();
    to[end - 3] = json!(row);
    to[end - 2] = json!(col);
    json!({"story": "body", "path": to, "off": 0})
}

fn texts(docs: &mut Docs, h: u32, path: &[Value]) -> Vec<Vec<String>> {
    let mut read = |row, col| {
        let start = cell(path, row, col);
        let mut end = start.clone();
        end["off"] = json!(5);
        let sel = json!({"anchor": start, "focus": end});
        let answer = docs.selected_text(h, json!({ "sel": sel }).to_string().as_bytes());
        let text = parse(&answer.unwrap())["text"].clone();
        text.as_str().unwrap_or_default().to_owned()
    };
    (0..3)
        .map(|row| (0..3).map(|col| read(row, col)).collect())
        .collect()
}

/// La colonna trascinata, il grassetto, la banda che riconta (il totale e le
/// scelte), poi Canc: si svuota quella colonna, non tutto fra i due angoli.
#[test]
fn counting_keeps_the_selected_cells() {
    let mut docs = Docs::new();
    let h = open(&mut docs);
    let path = table(&mut docs, h);
    cmd(
        &mut docs,
        h,
        None,
        "caret.set",
        json!({"pos": cell(&path, 0, 0)}),
    );
    let drag = json!({"pos": cell(&path, 2, 0), "extend": true});
    let sel = cmd(&mut docs, h, None, "caret.set", drag)["sel"].clone();
    let sel = cmd(&mut docs, h, Some(&sel), "format.bold", json!({}))["sel"].clone();
    let total = words(&mut docs, h, None);
    assert!(total > 18, "{total}");
    // Un altro riquadro conta la sua scelta: una cella.
    let other = json!({"anchor": cell(&path, 0, 1), "focus": cell(&path, 1, 1)});
    words(&mut docs, h, Some(&other));
    assert_eq!(words(&mut docs, h, Some(&sel)), 6, "solo le tre celle");
    cmd(&mut docs, h, Some(&sel), "text.delete", json!({}));
    assert_eq!(
        texts(&mut docs, h, &path),
        [
            ["", "r0 c1", "r0 c2"],
            ["", "r1 c1", "r1 c2"],
            ["", "r2 c1", "r2 c2"]
        ]
    );
    assert_eq!(words(&mut docs, h, None), total - 6);
    cmd(&mut docs, h, None, "edit.undo", json!({}));
    assert_eq!(words(&mut docs, h, None), total, "un passo solo");
}

/// Il grassetto acceso senza testo scelto aspetta la prossima lettera, anche
/// se intanto la banda conta le parole per un altro riquadro.
#[test]
fn counting_keeps_the_format_waiting_at_the_caret() {
    let mut docs = Docs::new();
    let h = open(&mut docs);
    let path = table(&mut docs, h);
    let mut end = cell(&path, 0, 0);
    end["off"] = json!(5);
    let here = caret(&end);
    let bold = |docs: &mut Docs, sel: &Value| {
        let state = docs.state(h, json!({"sel": sel, "ids": []}).to_string().as_bytes());
        parse(&state.unwrap())["format"]["bold"].clone()
    };
    assert_eq!(bold(&mut docs, &here), json!(false));
    cmd(&mut docs, h, Some(&here), "format.bold", json!({}));
    let other = json!({"anchor": cell(&path, 1, 1), "focus": cell(&path, 1, 2)});
    words(&mut docs, h, Some(&other));
    words(&mut docs, h, Some(&caret(&cell(&path, 2, 2))));
    let typed = cmd(
        &mut docs,
        h,
        Some(&here),
        "text.insert",
        json!({"text": "!"}),
    );
    let after = typed["sel"]["focus"].clone();
    let letter = json!({"anchor": end, "focus": after});
    assert_eq!(bold(&mut docs, &letter), json!(true));
}

/// La banda conta mentre si scrive: contare non chiude il passo di
/// annullamento della parola in corso, né tocca la revisione.
#[test]
fn counting_does_not_split_the_undo_step() {
    let mut docs = Docs::new();
    let h = open(&mut docs);
    cmd(&mut docs, h, None, "caret.docStart", json!({}));
    let before = words(&mut docs, h, None);
    for text in ["Ora ", "due "] {
        cmd(&mut docs, h, None, "text.insert", json!({ "text": text }));
        assert!(words(&mut docs, h, None) > before);
    }
    cmd(&mut docs, h, None, "edit.undo", json!({}));
    assert_eq!(
        words(&mut docs, h, None),
        before,
        "un Annulla toglie tutte e due"
    );
}
