//! Gli stili per la galleria e il modulo: l'aspetto di ognuno, risolto, e
//! i comandi che li creano e li cambiano.

use std::path::PathBuf;

use fub_docx_wasm::api::Docs;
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

fn styles(docs: &mut Docs, h: u32) -> Vec<Value> {
    let answer = cmd(docs, h, json!({"id": "styles.list"}));
    answer["result"].as_array().expect("un elenco").clone()
}

fn find<'a>(list: &'a [Value], id: &str) -> &'a Value {
    list.iter()
        .find(|s| s["id"] == id)
        .unwrap_or_else(|| panic!("manca {id}"))
}

#[test]
fn every_paragraph_style_says_how_it_looks_through_its_chain() {
    let mut docs = Docs::default();
    let h = open(&mut docs, "lettera.docx");
    let list = styles(&mut docs, h);

    let normal = &find(&list, "Normal")["look"];
    let size = normal["size"].as_f64().expect("una misura");
    assert!(size > 6.0 && size < 30.0, "{normal}");
    assert!(
        normal["font"].as_str().is_some_and(|f| !f.is_empty()),
        "{normal}"
    );
    assert_eq!(normal["bold"], false, "{normal}");
    assert!(normal["spaceAfter"].is_number(), "{normal}");

    // Un titolo è basato su Normale ma più grande, e lo dice risolto.
    let heading = &find(&list, "Heading1")["look"];
    assert!(heading["size"].as_f64().unwrap() > size, "{heading}");
    assert_eq!(find(&list, "Heading1")["next"], "Normal");

    // Gli stili di tabella non hanno un aspetto da galleria.
    for s in &list {
        if s["kind"] == "table" {
            assert!(s.get("look").is_none(), "{s}");
        }
    }
}

#[test]
fn a_style_is_created_from_the_text_and_changed_in_one_step_each() {
    let mut docs = Docs::default();
    let h = open(&mut docs, "lettera.docx");

    let created = cmd(
        &mut docs,
        h,
        json!({"id": "styles.create", "params": {"name": "Nota a margine"}}),
    );
    let id = created["result"]["id"].as_str().expect("un id").to_string();
    cmd(
        &mut docs,
        h,
        json!({"id": "styles.modify", "join": true, "params": {
            "style": id,
            "chr": {"size": 15.0, "bold": true, "color": "1F4E79"},
            "para": {"spaceBefore": 6.0, "spaceAfter": 3.0, "lineSpacing": {"rule": "multiple", "value": 1.5}},
        }}),
    );
    let list = styles(&mut docs, h);
    let made = find(&list, &id);
    assert_eq!(made["name"], "Nota a margine");
    assert_eq!(made["look"]["size"], 15.0);
    assert_eq!(made["look"]["bold"], true);
    assert_eq!(made["look"]["color"], "1F4E79");
    assert_eq!(made["look"]["spaceBefore"], 6.0);
    assert_eq!(made["look"]["lineSpacing"], 1.5);

    // Creato e cambiato col passo unito: un solo Annulla li toglie tutti e due.
    cmd(&mut docs, h, json!({"id": "edit.undo"}));
    let list = styles(&mut docs, h);
    assert!(
        list.iter().all(|s| s["id"] != id.as_str()),
        "lo stile resta"
    );

    // Lo stesso nome due volte è un rifiuto, non un secondo stile.
    cmd(
        &mut docs,
        h,
        json!({"id": "styles.create", "params": {"name": "Doppio"}}),
    );
    let again = docs.command(
        h,
        json!({"id": "styles.create", "params": {"name": "Doppio"}})
            .to_string()
            .as_bytes(),
    );
    assert!(again.is_err());
}
