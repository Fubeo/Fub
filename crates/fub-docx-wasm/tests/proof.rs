//! Il ponte per il correttore di Fub (T31): il correttore del motore spento,
//! i paragrafi di una pagina e i rettangoli dei pezzi da sottolineare.

use std::path::PathBuf;

use fub_docx_wasm::api::{Docs, Failure};
use fub_docx_wasm::proof::MAX_PROOF_RANGES;
use serde_json::{json, Value};

fn setup() {
    wordcraft_fonts::FontDb::init_test_fonts();
}

fn parse(text: &str) -> Value {
    serde_json::from_str(text).expect("JSON")
}

fn open_named(docs: &mut Docs, name: &str) -> u32 {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../fub-format-rich/tests/corpus/docx")
        .join(name);
    let bytes = std::fs::read(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    docs.open(&bytes, br#"{"now_ms": 1765800000000}"#)
        .expect("si apre")
        .0
}

/// Un documento in italiano.
fn open(docs: &mut Docs) -> u32 {
    open_named(docs, "senza-perdite.docx")
}

fn cmd(docs: &mut Docs, handle: u32, request: Value) -> Value {
    parse(
        &docs
            .command(handle, request.to_string().as_bytes())
            .expect("il comando riesce"),
    )
}

fn rects(docs: &mut Docs, handle: u32, request: Value) -> Result<Value, Failure> {
    docs.proof_rects(handle, request.to_string().as_bytes())
        .map(|t| parse(&t))
}

/// Scrive `text` all'inizio del documento e dà il percorso del paragrafo.
fn type_at_start(docs: &mut Docs, h: u32, text: &str) -> Value {
    cmd(docs, h, json!({"id": "caret.docStart"}));
    let typed = cmd(
        docs,
        h,
        json!({"id": "text.insert", "params": {"text": text}}),
    );
    typed["sel"]["focus"]["path"].clone()
}

fn pos(path: &Value, off: usize) -> Value {
    json!({"story": "body", "path": path, "off": off})
}

/// Le linee rosse e blu dell'ondina del motore in una lista di pagina.
fn engine_marks(items: &Value, out: &mut Vec<Value>) {
    for item in items.as_array().into_iter().flatten() {
        if item["k"] == "l" && (item["c"] == "#e02424" || item["c"] == "#2b57c0") {
            out.push(item.clone());
        }
        engine_marks(&item["d"], out);
    }
}

#[test]
fn the_engine_does_not_mark_words_by_itself() {
    setup();
    let mut docs = Docs::new();
    // Un documento in inglese, la lingua che il motore controlla senza
    // dizionari aggiunti: acceso, segnerebbe «helo» e «wrld».
    let h = open_named(&mut docs, "libreoffice.docx");
    type_at_start(&mut docs, h, "helo wrld is here. ");
    let list = parse(&docs.display(h, 0).unwrap());
    let mut marks = Vec::new();
    engine_marks(&list["d"], &mut marks);
    assert!(
        marks.is_empty(),
        "le parole le segna il correttore di Fub, non il motore: {:?}",
        &marks[..marks.len().min(4)]
    );
}

#[test]
fn the_checker_gets_the_paragraphs_of_a_page_and_where_to_mark() {
    setup();
    let mut docs = Docs::new();
    let h = open(&mut docs);
    let path = type_at_start(&mut docs, h, "Perché Fubb ");
    let text = parse(&docs.proof_text(h, 0).unwrap());
    assert_eq!(text["revision"], "1");
    let paras = text["paras"].as_array().unwrap();
    let first = paras
        .iter()
        .find(|p| p["path"] == path)
        .expect("il paragrafo scritto è sulla prima pagina");
    assert!(first["text"].as_str().unwrap().starts_with("Perché Fubb "));
    assert_eq!(
        first["lang"], "it-IT",
        "la lingua del documento, dagli stili"
    );
    assert_eq!(first["list"], false);
    assert_eq!(first["skip"], json!([]));
    assert!(
        paras
            .iter()
            .all(|p| !p["text"].as_str().unwrap().trim().is_empty()),
        "i paragrafi vuoti non ci sono"
    );

    // «Fubb» sono i byte 8..12: «é» ne prende due.
    let answer = rects(
        &mut docs,
        h,
        json!({"page": 0, "ranges": [
            {"path": path, "start": 8, "end": 12},
            {"path": path, "start": 0, "end": 6},
            {"path": path, "start": 8, "end": 99999},
            {"path": [9999], "start": 0, "end": 1},
            {"path": path, "start": 4, "end": 4},
        ]}),
    )
    .unwrap();
    assert_eq!(answer["revision"], "1");
    let all = answer["rects"].as_array().unwrap();
    assert_eq!(all.len(), 5, "un elenco per pezzo, nell'ordine");
    let word = all[0].as_array().unwrap();
    assert_eq!(word.len(), 1, "una parola su una riga: un rettangolo");
    let [x, y, w, h] = [0, 1, 2, 3].map(|i| word[0][i].as_f64().unwrap());
    assert!(x > 0.0 && y > 0.0 && w > 5.0 && h > 5.0, "{word:?}");
    for (i, why) in [
        (1, "a metà di «é»"),
        (2, "oltre il testo"),
        (3, "un paragrafo che non c'è"),
        (4, "un pezzo vuoto"),
    ] {
        assert_eq!(all[i], json!([]), "{why}: nessun rettangolo");
    }
}

#[test]
fn the_mark_stays_under_the_letters_whatever_the_line_spacing() {
    setup();
    let mut docs = Docs::new();
    let h = open(&mut docs);
    let path = type_at_start(&mut docs, h, "Ciao Fubb ");
    let word = |docs: &mut Docs| {
        let ask = json!({"page": 0, "ranges": [{"path": path, "start": 5, "end": 9}]});
        let answer = rects(docs, h, ask).unwrap();
        let rect = answer["rects"][0][0].clone();
        [1, 3].map(|i| rect[i].as_f64().unwrap())
    };
    let [_, before] = word(&mut docs);
    let sel = json!({"anchor": pos(&path, 5), "focus": pos(&path, 9)});
    let spacing = json!({"id": "para.lineSpacing", "sel": sel, "params": {"value": 3}});
    cmd(&mut docs, h, spacing);
    let [y, after] = word(&mut docs);
    assert!(
        (after - before).abs() < 0.1,
        "alto quanto le lettere, non quanto la riga: {before} e poi {after}"
    );
    // Il cursore sulla parola dice dove stanno le lettere.
    let caret = parse(&docs.caret(h, b"").unwrap());
    let top = caret["caret"]["top"].as_f64().unwrap();
    assert!((y - top).abs() < 0.1, "in alto: {y}, il cursore {top}");
}

#[test]
fn hidden_text_is_left_unchecked() {
    setup();
    let mut docs = Docs::new();
    let h = open(&mut docs);
    let path = type_at_start(&mut docs, h, "Ciao Fubb ");
    let sel = json!({"anchor": pos(&path, 5), "focus": pos(&path, 9)});
    cmd(&mut docs, h, json!({"id": "format.hidden", "sel": sel}));
    let text = parse(&docs.proof_text(h, 0).unwrap());
    let first = text["paras"]
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["path"] == path)
        .unwrap()
        .clone();
    assert_eq!(first["skip"], json!([[5, 9]]));
}

#[test]
fn wrong_requests_are_typed_errors() {
    setup();
    let mut docs = Docs::new();
    let h = open(&mut docs);
    assert_eq!(docs.proof_text(h, 9999).unwrap_err().code, "page");
    let far = rects(&mut docs, h, json!({"page": 9999, "ranges": []}));
    assert_eq!(far.unwrap_err().code, "page");
    let many: Vec<Value> = (0..=MAX_PROOF_RANGES)
        .map(|_| json!({"path": [0], "start": 0, "end": 1}))
        .collect();
    let limit = rects(&mut docs, h, json!({"page": 0, "ranges": many}));
    assert_eq!(limit.unwrap_err().code, "limit");
    let unknown = rects(&mut docs, h, json!({"page": 0, "ranges": [], "extra": 1}));
    assert_eq!(unknown.unwrap_err().code, "request");
    docs.close(h).unwrap();
    assert_eq!(docs.proof_text(h, 0).unwrap_err().code, "handle");
}
