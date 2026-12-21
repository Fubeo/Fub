//! Ogni `.docx` del corpus aperto nel motore e salvato sul file: senza
//! modifiche l'host non riscrive niente, e il pacchetto ha lo stesso testo e
//! le stesse pagine; con una parola in più cambia soltanto il testo, e ogni
//! altra parte resta i byte del file.

use std::collections::{BTreeMap, BTreeSet};
use std::io::Read;
use std::path::PathBuf;

use fub_docx_wasm::api::Docs;
use fub_format_rich::{open_package, save_package, Codec, RichError, Saved};
use serde_json::{json, Value};
use wordcraft_doc::StoryRef;
use wordcraft_engine::cmd::insert::format_date_in;

fn corpus() -> Vec<(String, Vec<u8>)> {
    let dir =
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../fub-format-rich/tests/corpus/docx");
    let mut files: Vec<_> = std::fs::read_dir(&dir)
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .filter(|path| path.extension().is_some_and(|e| e == "docx"))
        .map(|path| {
            let name = path.file_name().unwrap().to_string_lossy().into_owned();
            (name, std::fs::read(&path).unwrap())
        })
        .collect();
    files.sort();
    assert_eq!(files.len(), 22, "il corpus è cambiato: guarda questa prova");
    files
}

fn parts(package: &[u8]) -> BTreeMap<String, Vec<u8>> {
    let mut zip = zip::ZipArchive::new(std::io::Cursor::new(package)).expect("zip");
    (0..zip.len())
        .map(|i| {
            let mut part = zip.by_index(i).unwrap();
            let mut bytes = Vec::new();
            part.read_to_end(&mut bytes).unwrap();
            (part.name().unwrap().into_owned(), bytes)
        })
        .collect()
}

fn text(bytes: &[u8]) -> String {
    Codec::Docx.read(bytes).unwrap().plain_text(StoryRef::Body)
}

/// `DATE` e `TIME` non bloccati si aggiornano all'apertura, come in Word: è la
/// sola modifica che il motore fa da sé. Il file del corpus che ne ha uno e la
/// data che porta, scritta in italiano come il suo testo.
const DATED: (&str, &str) = ("falsi-allarmi.docx", "21 ottobre 2026");

/// Il documento aperto dal ponte, il pacchetto che ne esce e le sue pagine;
/// con `at`, dopo aver scritto «Fub » all'inizio di quel paragrafo del corpo.
fn through_the_engine(bytes: &[u8], at: Option<usize>) -> (Vec<u8>, usize) {
    let mut docs = Docs::new();
    let (h, _) = docs.open(bytes, b"{}").expect("si apre");
    let run = |docs: &mut Docs, request: Value| {
        docs.command(h, request.to_string().as_bytes())
            .expect("il comando riesce");
    };
    if let Some(at) = at {
        let pos = json!({"story": "body", "path": [at], "off": 0});
        run(
            &mut docs,
            json!({"id": "caret.set", "params": {"pos": pos}}),
        );
        run(
            &mut docs,
            json!({"id": "text.insert", "params": {"text": "Fub "}}),
        );
    }
    let pages = docs.page_count(h).unwrap();
    (docs.package(h).unwrap(), pages)
}

/// I file che l'host apre e dice scrivibili.
fn writable() -> Vec<(String, Vec<u8>)> {
    let files: Vec<_> = corpus()
        .into_iter()
        .filter(|(_, bytes)| open_package(Codec::Docx, bytes).is_ok_and(|o| o.readonly.is_none()))
        .collect();
    assert!(files.len() >= 14, "scrivibili: {}", files.len());
    files
}

/// Le parti cambiate, aggiunte o tolte fra i due file.
fn changed(before: &[u8], after: &[u8]) -> Vec<String> {
    let (before, after) = (parts(before), parts(after));
    let names: BTreeSet<&String> = before.keys().chain(after.keys()).collect();
    (names.into_iter())
        .filter(|name| before.get(*name) != after.get(*name))
        .cloned()
        .collect()
}

#[test]
fn an_unchanged_document_is_not_written_and_stays_the_same() {
    wordcraft_fonts::FontDb::init_test_fonts();
    let mut failed = Vec::new();
    for (name, bytes) in &writable() {
        let (package, pages) = through_the_engine(bytes, None);
        let dated = name == DATED.0;
        match save_package(Codec::Docx, bytes, &package) {
            Ok(Saved::Unchanged) if !dated => {}
            Ok(Saved::Bytes(out)) => {
                let changed = changed(bytes, &out);
                if !dated || changed != ["word/document.xml"] {
                    failed.push(format!("{name}: cambia {changed:?}"));
                }
            }
            other => failed.push(format!("{name}: {:?}", other.map(|_| "uguale"))),
        }
        let mut expected = text(bytes);
        if dated {
            assert!(expected.contains(DATED.1), "{expected}");
            let today = format_date_in("d MMMM yyyy", Some("it-IT"));
            expected = expected.replace(DATED.1, &today);
        }
        if expected != text(&package) {
            failed.push(format!("{name}: il testo cambia: {}", text(&package)));
        }
        let (_, again) = through_the_engine(&package, None);
        if pages != again {
            failed.push(format!("{name}: {pages} pagine, poi {again}"));
        }
    }
    assert!(failed.is_empty(), "{failed:#?}");
}

#[test]
fn a_word_leaves_every_other_part_byte_for_byte() {
    wordcraft_fonts::FontDb::init_test_fonts();
    let mut failed = Vec::new();
    for (name, bytes) in &writable() {
        let document = Codec::Docx.read(bytes).unwrap();
        let written = (0..document.body.len())
            .filter(|at| {
                document.body[*at]
                    .as_para()
                    .is_some_and(|p| !p.text.is_empty())
            })
            .find_map(|at| {
                let (package, _) = through_the_engine(bytes, Some(at));
                match save_package(Codec::Docx, bytes, &package) {
                    // Un blocco chiuso resta com'è, e l'editor lo dice: vale il
                    // primo paragrafo che si scrive.
                    Err(RichError::Locked(Some(_))) => None,
                    other => Some((package, other)),
                }
            });
        match written {
            Some((package, Ok(Saved::Bytes(out)))) => {
                let changed = changed(bytes, &out);
                if changed != ["word/document.xml"] {
                    failed.push(format!("{name}: cambia {changed:?}"));
                }
                if text(&out) != text(&package) || !text(&out).contains("Fub ") {
                    failed.push(format!("{name}: il testo salvato non è quello scritto"));
                }
            }
            Some((_, other)) => failed.push(format!("{name}: {:?}", other.map(|_| "uguale"))),
            None => failed.push(format!("{name}: nessun paragrafo si scrive")),
        }
    }
    assert!(failed.is_empty(), "{failed:#?}");
}
