//! Il livello sicuro del ponte, in nativo: aprire, comandare, disegnare,
//! serializzare e i casi che non devono mai andare in panico.

use std::path::PathBuf;

use fub_docx_wasm::api::{Docs, Failure, MAX_KNOWN_PAGES};
use fub_docx_wasm::commands::{allowed, ALLOWED};
use serde_json::{json, Value};
use wordcraft_engine::Session;

fn setup() {
    wordcraft_fonts::FontDb::init_test_fonts();
}

fn corpus(name: &str) -> Vec<u8> {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../fub-format-rich/tests/corpus/docx")
        .join(name);
    std::fs::read(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()))
}

fn parse(text: &str) -> Value {
    serde_json::from_str(text).expect("JSON")
}

fn open(docs: &mut Docs, name: &str) -> u32 {
    let (handle, answer) = docs
        .open(
            &corpus(name),
            br#"{"now_ms": 1765800000000, "offset_secs": 3600}"#,
        )
        .expect("si apre");
    assert!(parse(&answer)["pages"].as_u64().unwrap() >= 1);
    handle
}

fn cmd(docs: &mut Docs, handle: u32, request: Value) -> Result<Value, Failure> {
    docs.command(handle, request.to_string().as_bytes())
        .map(|t| parse(&t))
}

fn body_text(bytes: &[u8]) -> String {
    let doc = wordcraft_engine::io::open_bytes("x.docx", bytes).expect("si riapre");
    doc.plain_text(wordcraft_doc::StoryRef::Body)
}

/// Un contenitore OLE con i soli flussi che lo dicono cifrato, come in
/// `fub-format-rich/tests/importers.rs`.
fn encrypted_container() -> Vec<u8> {
    use std::io::Write;
    let mut comp = cfb::CompoundFile::create(std::io::Cursor::new(Vec::new())).unwrap();
    for name in ["/EncryptionInfo", "/EncryptedPackage"] {
        comp.create_stream(name)
            .unwrap()
            .write_all(&[0; 16])
            .unwrap();
    }
    comp.flush().unwrap();
    comp.into_inner().into_inner()
}

#[test]
fn the_list_is_sorted_and_every_command_is_in_the_engine() {
    assert!(
        ALLOWED.windows(2).all(|w| w[0] < w[1]),
        "l'elenco è in ordine e senza doppioni"
    );
    let session = Session::new(wordcraft_doc::Document::default());
    let missing: Vec<&str> = ALLOWED
        .iter()
        .copied()
        .filter(|id| session.registry.get(id).is_none())
        .collect();
    assert!(
        missing.is_empty(),
        "comandi che il motore non ha: {missing:?}"
    );
    assert!(!allowed("file.save") && !allowed("review.readAloud") && !allowed(""));
}

#[test]
fn typing_changes_the_document_and_the_page_it_is_on() {
    setup();
    let mut docs = Docs::new();
    let h = open(&mut docs, "senza-perdite.docx");
    let before = parse(&docs.display(h, 0).unwrap());
    assert!(
        before["d"]
            .as_array()
            .unwrap()
            .iter()
            .any(|d| d["k"] == "g"),
        "la prima pagina ha lettere"
    );
    cmd(&mut docs, h, json!({"id": "caret.docStart"})).unwrap();
    let typed = cmd(
        &mut docs,
        h,
        json!({"id": "text.insert", "params": {"text": "Ciao Fub "}}),
    )
    .unwrap();
    assert_eq!(typed["revision"], "1");
    assert_eq!(typed["dirty"], json!([0]), "la pagina mostrata è cambiata");
    assert!(typed["caret"]["height"].as_f64().unwrap() > 0.0);
    let bytes = docs.package(h).unwrap();
    assert!(
        body_text(&bytes).starts_with("Ciao Fub "),
        "il cambio c'è dopo la riapertura"
    );
    let undone = cmd(&mut docs, h, json!({"id": "edit.undo"})).unwrap();
    assert_eq!(undone["revision"], "2");
    assert!(
        !body_text(&docs.package(h).unwrap()).contains("Ciao Fub"),
        "l'annulla lo toglie"
    );
}

/// Le parti di un pacchetto, per nome, coi loro byte.
fn parts(package: &[u8]) -> std::collections::BTreeMap<String, Vec<u8>> {
    use std::io::Read;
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

/// Andata e ritorno dal ponte: aperto, un comando, serializzato e riaperto dal
/// ponte stesso, il cambio c'è e nessuna parte si perde. Il motore riscrive
/// quasi ogni parte XML (non byte per byte): le parti che il comando non tocca
/// le tiene uguali l'innesto dell'host (ADR 0255, punto 2), che si prova lì.
/// Qui si stampano quelle diverse, per leggerle quando cambia il motore.
#[test]
fn serialized_and_reopened_the_change_is_there() {
    setup();
    let mut docs = Docs::new();
    let h = open(&mut docs, "senza-perdite.docx");
    cmd(&mut docs, h, json!({"id": "caret.docStart"})).unwrap();
    cmd(
        &mut docs,
        h,
        json!({"id": "text.insert", "params": {"text": "Ciao Fub "}}),
    )
    .unwrap();
    let saved = docs.package(h).unwrap();
    let (again, answer) = docs
        .open(&saved, b"{}")
        .expect("il pacchetto serializzato si riapre nel ponte");
    assert!(parse(&answer)["pages"].as_u64().unwrap() >= 1);
    assert!(
        body_text(&docs.package(again).unwrap()).starts_with("Ciao Fub "),
        "il cambio c'è dopo la riapertura"
    );
    let (before, after) = (parts(&corpus("senza-perdite.docx")), parts(&saved));
    let changed: Vec<&str> = after
        .iter()
        .filter(|(name, bytes)| before.get(*name) != Some(*bytes))
        .map(|(name, _)| name.as_str())
        .collect();
    let gone: Vec<&str> = before
        .keys()
        .filter(|name| !after.contains_key(*name))
        .map(String::as_str)
        .collect();
    eprintln!("parti diverse: {changed:?}; parti sparite: {gone:?}");
    assert!(
        changed.contains(&"word/document.xml"),
        "il corpo è cambiato"
    );
    assert!(gone.is_empty(), "nessuna parte si perde: {gone:?}");
}

#[test]
fn a_command_that_moves_only_the_caret_dirties_nothing() {
    setup();
    let mut docs = Docs::new();
    let h = open(&mut docs, "senza-perdite.docx");
    docs.display(h, 0).unwrap();
    let moved = cmd(&mut docs, h, json!({"id": "caret.right"})).unwrap();
    assert_eq!(moved["dirty"], json!([]));
    assert_eq!(moved["revision"], "0");
}

#[test]
fn a_selection_comes_with_its_rectangles_and_a_caret_with_none() {
    setup();
    let mut docs = Docs::new();
    let h = open(&mut docs, "senza-perdite.docx");
    let start = cmd(&mut docs, h, json!({"id": "caret.docStart"})).unwrap();
    assert_eq!(start["rects"], json!([]), "un cursore non colora niente");
    let word = cmd(
        &mut docs,
        h,
        json!({"id": "caret.wordRight", "params": {"extend": true}}),
    )
    .unwrap();
    let rects = word["rects"].as_array().expect("i rettangoli della scelta");
    assert!(
        !rects.is_empty(),
        "una parola scelta ha il suo rettangolo: {word}"
    );
    let r = rects[0].as_array().unwrap();
    assert_eq!(r.len(), 5, "[pagina, x, y, w, h]");
    assert_eq!(r[0], 0, "sulla prima pagina");
    assert!(
        r[3].as_f64().unwrap() > 0.0 && r[4].as_f64().unwrap() > 0.0,
        "largo e alto: {r:?}"
    );
    let again = parse(&docs.caret(h, b"").unwrap());
    assert_eq!(
        again["rects"], word["rects"],
        "il cursore richiesto dice gli stessi rettangoli"
    );
    let other_pane =
        json!({"sel": {"anchor": word["sel"]["anchor"], "focus": word["sel"]["anchor"]}});
    let collapsed = parse(&docs.caret(h, other_pane.to_string().as_bytes()).unwrap());
    assert_eq!(
        collapsed["rects"],
        json!([]),
        "il cursore di un altro riquadro, senza scelta"
    );
    assert_eq!(collapsed["caret"], start["caret"], "e al suo posto");
    let all = cmd(&mut docs, h, json!({"id": "select.all"})).unwrap();
    let n = all["rects"].as_array().unwrap().len();
    assert!(
        n > rects.len() && n <= fub_docx_wasm::api::MAX_RECTS,
        "tutto il documento, entro il limite: {n}"
    );
}

#[test]
fn the_pane_sends_its_selection_and_a_wrong_one_is_clamped() {
    setup();
    let mut docs = Docs::new();
    let h = open(&mut docs, "senza-perdite.docx");
    let far = json!({"story": "body", "path": [9999], "off": 99999});
    let sel = json!({"anchor": far, "focus": far});
    let typed = cmd(
        &mut docs,
        h,
        json!({"id": "text.insert", "params": {"text": "x"}, "sel": sel}),
    );
    assert!(
        typed.is_ok(),
        "una selezione fuori dal documento si stringe, senza panico: {typed:?}"
    );
}

#[test]
fn the_display_list_of_the_first_page_matches_the_fixture() {
    setup();
    let mut docs = Docs::new();
    let h = open(&mut docs, "senza-perdite.docx");
    let list = parse(&docs.display(h, 0).unwrap());
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../apps/client/src/__fixtures__/docx-display.json");
    let text = format!("{}\n", serde_json::to_string_pretty(&list).unwrap());
    if std::env::var_os("UPDATE_MIRROR").is_some() {
        std::fs::write(&path, &text).unwrap();
    }
    let fixture = std::fs::read_to_string(&path)
        .expect("UPDATE_MIRROR=1 cargo test -p fub-docx-wasm la scrive");
    assert_eq!(
        fixture, text,
        "la fixture del client segue la lista: UPDATE_MIRROR=1 cargo test -p fub-docx-wasm"
    );
}

/// Le voci `p` di una lista, anche dentro i gruppi.
fn paths(items: &Value, out: &mut Vec<Value>) {
    for item in items.as_array().into_iter().flatten() {
        if item["k"] == "p" {
            out.push(item.clone());
        }
        paths(&item["d"], out);
    }
}

/// Una casella di testo e una forma inserite si vedono: la casella col fondo
/// bianco e il bordo nero che il motore le dà, la stella col suo contorno.
#[test]
fn an_inserted_text_box_and_shape_are_drawn() {
    setup();
    let mut docs = Docs::new();
    let h = open(&mut docs, "senza-perdite.docx");
    let at = json!({"story": "body", "path": [0], "off": 0});
    let sel = json!({"anchor": at, "focus": at});
    cmd(
        &mut docs,
        h,
        json!({"id": "insert.shape", "params": {"kind": "star"}, "sel": sel}),
    )
    .unwrap();
    cmd(&mut docs, h, json!({"id": "insert.textBox", "sel": sel})).unwrap();
    let list = parse(&docs.display(h, 0).unwrap());
    let mut found = Vec::new();
    paths(&list["d"], &mut found);
    let boxed = found.iter().any(|p| {
        p["fl"] == json!({"c": "#ffffff", "a": 1.0})
            && p["sc"] == "#000000"
            && p["s"].as_array().is_some_and(|s| s.len() == 5)
    });
    assert!(boxed, "la cornice della casella: {found:?}");
    let star = found
        .iter()
        .any(|p| p["s"].as_array().is_some_and(|s| s.len() == 11));
    assert!(star, "la stella, dieci punte e la chiusura: {found:?}");
}

/// Senza i segni di revisione la pagina è quella del testo finale: le stesse
/// lettere, allo stesso posto, che si avrebbero ad accettare tutto, ma le
/// modifiche restano da decidere e il documento non cambia.
#[test]
fn without_markup_a_page_is_drawn_as_if_every_change_were_accepted() {
    setup();
    let mut docs = Docs::new();
    let h = open(&mut docs, "stili-elenchi-tabelle.docx");
    let at = |off: u32| json!({"story": "body", "path": [0], "off": off});
    cmd(&mut docs, h, json!({"id": "review.trackChanges"})).unwrap();
    let add = json!({"id": "text.insert", "params": {"text": "nuovo "}, "sel": {"anchor": at(0), "focus": at(0)}});
    cmd(&mut docs, h, add).unwrap();
    let cut = json!({"id": "text.delete", "sel": {"anchor": at(8), "focus": at(11)}});
    cmd(&mut docs, h, cut).unwrap();
    let marked = docs.display(h, 0).unwrap();

    let hide = json!({"id": "review.markup", "params": {"value": "noMarkup"}});
    let hidden = cmd(&mut docs, h, hide).unwrap();
    assert_eq!(hidden["dirty"], json!([0]), "{hidden}");
    let clean = docs.display(h, 0).unwrap();
    assert!(clean != marked);
    let show = json!({"id": "review.markup", "params": {"value": "allMarkup"}});
    let shown = cmd(&mut docs, h, show).unwrap();
    assert_eq!(shown["revision"], hidden["revision"], "non è una modifica");
    assert!(docs.display(h, 0).unwrap() == marked);

    cmd(&mut docs, h, json!({"id": "review.acceptAll"})).unwrap();
    let accepted = docs.display(h, 0).unwrap();
    // I tratti si spezzano dove stavano le modifiche: contano le lettere,
    // il loro posto e il colore; righe e barre si contano a parte.
    assert!(
        letters(&accepted) == letters(&clean),
        "non è il testo finale"
    );
    assert!(letters(&marked) != letters(&clean));
}

/// Le lettere di una pagina, una per una, e quante altre cose ci sono disegnate.
fn letters(list: &str) -> (Vec<String>, usize) {
    let page = parse(list);
    let mut runs = Vec::new();
    glyph_items(&page["d"], &mut runs);
    let others = page["d"].as_array().unwrap().iter();
    let others = others.filter(|item| item["k"] != "g").count();
    let one = |run: &Value| -> Vec<String> {
        let clusters = run["cl"].as_array().unwrap().iter();
        clusters
            .map(|cluster| format!("{cluster} {} {} {}", run["z"], run["c"], run["w"]))
            .collect()
    };
    (runs.iter().flat_map(one).collect(), others)
}

#[test]
fn errors_are_typed_and_never_panic() {
    setup();
    let mut docs = Docs::new();
    let h = open(&mut docs, "senza-perdite.docx");
    let code = |r: Result<Value, Failure>| r.unwrap_err().code;
    assert_eq!(
        code(cmd(&mut docs, h, json!({"id": "file.save"}))),
        "command"
    );
    assert_eq!(docs.command(h, b"{").unwrap_err().code, "request");
    assert_eq!(
        docs.command(h, br#"{"id": "text.insert", "extra": 1}"#)
            .unwrap_err()
            .code,
        "request"
    );
    assert_eq!(
        code(cmd(
            &mut docs,
            h,
            json!({"id": "text.insert", "params": {"text": 5}})
        )),
        "params"
    );
    assert_eq!(docs.display(h, 9999).unwrap_err().code, "page");
    assert_eq!(
        docs.hit(h, 0, f32::NAN, 1.0, false).unwrap_err().code,
        "page"
    );
    assert_eq!(
        docs.open(&corpus("ostile-troncato.docx"), b"")
            .unwrap_err()
            .code,
        "unreadable"
    );
    assert_eq!(docs.open(&[], b"").unwrap_err().code, "unreadable");
    assert_eq!(
        docs.open(&corpus("senza-perdite.docx"), br#"{"color": 1}"#)
            .unwrap_err()
            .code,
        "request"
    );
    assert_eq!(
        docs.open(&encrypted_container(), b"").unwrap_err().code,
        "locked"
    );
    for name in [
        "ostile-xml-malformato.docx",
        "ostile-profondo.docx",
        "ostile-voci-duplicate.docx",
        "ostile-dimensione-falsa.docx",
    ] {
        if let Ok((other, _)) = docs.open(&corpus(name), b"") {
            docs.display(other, 0).unwrap();
            docs.close(other).unwrap();
        }
    }
    docs.close(h).unwrap();
    assert_eq!(
        docs.close(h).unwrap_err().code,
        "handle",
        "chiuso due volte"
    );
    assert_eq!(docs.display(h, 0).unwrap_err().code, "handle");
    assert_eq!(docs.close(0).unwrap_err().code, "handle");
}

#[test]
fn two_documents_keep_their_own_history() {
    setup();
    let mut docs = Docs::new();
    let a = open(&mut docs, "senza-perdite.docx");
    let b = open(&mut docs, "senza-perdite.docx");
    assert_ne!(a, b);
    cmd(
        &mut docs,
        a,
        json!({"id": "text.insert", "params": {"text": "solo in A "}}),
    )
    .unwrap();
    assert!(!body_text(&docs.package(b).unwrap()).contains("solo in A"));
    let undone = cmd(&mut docs, b, json!({"id": "edit.undo"})).unwrap();
    assert_eq!(undone["revision"], "0", "B non ha niente da annullare");
    assert!(
        body_text(&docs.package(a).unwrap()).contains("solo in A"),
        "l'annulla di B non tocca A"
    );
}

#[test]
fn the_bridge_remembers_only_a_few_pages() {
    setup();
    let mut docs = Docs::new();
    let h = open(&mut docs, "senza-perdite.docx");
    let pages = docs.page_count(h).unwrap();
    for _ in 0..=MAX_KNOWN_PAGES {
        docs.display(h, 0).unwrap();
    }
    assert!(pages >= 1);
    let size = parse(&docs.page_size(h, 0).unwrap());
    assert!(size["w"].as_f64().unwrap() > 0.0 && size["h"].as_f64().unwrap() > 0.0);
    let fonts = parse(&docs.fonts_needed(h).unwrap());
    assert!(fonts["fonts"].is_array());
    let hit = parse(&docs.hit(h, 0, 100.0, 100.0, false).unwrap());
    assert!(hit.get("pos").is_some());
}

/// Le voci `g` di una lista, anche dentro i gruppi.
fn glyph_items(items: &Value, out: &mut Vec<Value>) {
    for item in items.as_array().unwrap() {
        match item["k"].as_str() {
            Some("g") => out.push(item.clone()),
            Some("t" | "x") => glyph_items(&item["d"], out),
            _ => {}
        }
    }
}

#[test]
fn the_faces_a_list_names_come_with_their_bytes() {
    setup();
    let mut docs = Docs::new();
    let h = open(&mut docs, "senza-perdite.docx");
    let list = parse(&docs.display(h, 0).unwrap());
    let mut glyphs = Vec::new();
    glyph_items(&list["d"], &mut glyphs);
    assert!(!glyphs.is_empty());
    let mut ids: Vec<u32> = glyphs
        .iter()
        .map(|g| u32::try_from(g["fi"].as_u64().expect("ogni voce `g` ha `fi`")).unwrap())
        .collect();
    ids.sort_unstable();
    ids.dedup();
    for id in ids {
        let bytes = docs.face(id).unwrap();
        // Un carattere a sé, mai una collezione: `FontFace` lo carica.
        assert!(
            matches!(&bytes[..4], [0, 1, 0, 0] | b"OTTO" | b"true"),
            "la faccia {id} comincia con {:?}",
            &bytes[..4]
        );
        assert!(sfnt_reads(&bytes), "la faccia {id} si legge");
    }
    assert_eq!(docs.face(u32::MAX).unwrap_err().code, "request");
}

/// Il segno di sommatoria il motore lo dà col numero della lettera e senza
/// testo: la lista ne dà il contorno, alto almeno quanto le maiuscole.
#[test]
fn the_sum_sign_comes_as_an_outline() {
    setup();
    let mut docs = Docs::new();
    let h = open(&mut docs, "../banco/lettera.docx");
    let mut outlines = Vec::new();
    for page in 0..2 {
        let list = parse(&docs.display(h, page).unwrap());
        outlines.extend(
            list["d"]
                .as_array()
                .unwrap()
                .iter()
                .filter(|item| item["k"] == "o")
                .cloned(),
        );
    }
    assert_eq!(outlines.len(), 1, "{outlines:?}");
    let sum = &outlines[0];
    assert!(sum["p"].as_str().unwrap().starts_with('M'));
    let n = |v: &Value| v.as_f64().unwrap();
    let height = n(&sum["r"][3]) * n(&sum["m"][3]);
    assert!(height > 0.7 * n(&sum["z"]) && height < 40.0, "{height}");
    assert!(n(&sum["m"][4]) > 0.0 && n(&sum["m"][5]) > 0.0);
}

/// Il carattere ha le tabelle `head`, `cmap` e `maxp` e ognuna sta nei byte.
fn sfnt_reads(bytes: &[u8]) -> bool {
    let be = |at: usize, n: usize| {
        bytes
            .get(at..at + n)
            .map(|b| b.iter().fold(0usize, |v, &x| v << 8 | usize::from(x)))
    };
    let Some(tables) = be(4, 2) else { return false };
    let mut found = 0;
    for t in 0..tables {
        let r = 12 + 16 * t;
        let (Some(tag), Some(from), Some(len)) = (bytes.get(r..r + 4), be(r + 8, 4), be(r + 12, 4))
        else {
            return false;
        };
        if from + len > bytes.len() {
            return false;
        }
        if matches!(tag, b"head" | b"cmap" | b"maxp") {
            found += 1;
        }
    }
    found == 3
}

#[test]
fn a_new_layout_raises_the_revision_and_says_the_pages() {
    setup();
    let mut docs = Docs::new();
    let h = open(&mut docs, "senza-perdite.docx");
    let pages = docs.page_count(h).unwrap();
    docs.display(h, 0).unwrap();
    let first = parse(&docs.relayout(h).unwrap());
    assert_eq!(first["pages"].as_u64(), Some(pages as u64));
    assert_eq!(first["revision"], "1");
    // Gli stessi caratteri danno le stesse pagine: nessuna è cambiata.
    assert_eq!(first["dirty"], json!([]));
    let second = parse(&docs.relayout(h).unwrap());
    assert_eq!(second["revision"], "2");
    docs.close(h).unwrap();
    assert_eq!(docs.relayout(h).unwrap_err().code, "handle");
}

fn image_keys(items: &Value, out: &mut Vec<String>) {
    for item in items.as_array().unwrap() {
        match item["k"].as_str() {
            Some("m") => out.push(item["m"].as_str().expect("`m` è la chiave").to_owned()),
            Some("t" | "x") => image_keys(&item["d"], out),
            _ => {}
        }
    }
}

/// Le immagini che una lista nomina si leggono dal ponte per chiave: sono i
/// byte della parte del pacchetto. La chiave è quella del modello (il nome del
/// file), non il percorso della parte: la finestra non le cerca nello ZIP.
#[test]
fn the_images_a_list_names_come_with_their_bytes() {
    setup();
    let mut docs = Docs::new();
    let h = open(&mut docs, "oggetti.docx");
    let pages = docs.page_count(h).unwrap();
    let mut keys = Vec::new();
    for page in 0..pages {
        image_keys(&parse(&docs.display(h, page).unwrap())["d"], &mut keys);
    }
    assert!(!keys.is_empty(), "il documento mostra un'immagine");
    let package = parts(&corpus("oggetti.docx"));
    for key in &keys {
        let bytes = docs.media(h, key).unwrap();
        let part = package
            .iter()
            .find(|(name, _)| name.rsplit('/').next() == Some(key.as_str()))
            .map(|(_, bytes)| bytes)
            .unwrap_or_else(|| panic!("nessuna parte per {key}"));
        assert_eq!(&bytes, part, "{key}");
    }
    let missing = docs.media(h, "nessuna.png").unwrap_err();
    assert_eq!(missing.code, "request");
    docs.close(h).unwrap();
    assert_eq!(docs.media(h, &keys[0]).unwrap_err().code, "handle");
}

fn state(docs: &mut Docs, handle: u32, request: Value) -> Result<Value, Failure> {
    docs.state(handle, request.to_string().as_bytes())
        .map(|t| parse(&t))
}

/// La carta della sezione del cursore segue «Layout»: il formato, il verso e
/// i margini che corrispondono a un gruppo, o nessuno.
#[test]
fn the_state_for_the_tray_says_the_page() {
    setup();
    let mut docs = Docs::new();
    let h = open(&mut docs, "stili-elenchi-tabelle.docx");
    let none = json!({"ids": []});
    for (id, params) in [
        ("layout.size", json!({"name": "A5"})),
        ("layout.orientation", json!({"value": "landscape"})),
        ("layout.margins", json!({"preset": "narrow"})),
    ] {
        cmd(&mut docs, h, json!({"id": id, "params": params})).unwrap();
    }
    let page = paper(state(&mut docs, h, none.clone()).unwrap());
    assert_eq!(
        page,
        json!({"paper": "A5", "landscape": true, "margins": "narrow"})
    );
    let free = json!({"id": "layout.margins", "params": {"left": 50.0}});
    cmd(&mut docs, h, free).unwrap();
    let odd = json!({"id": "layout.size", "params": {"width": 300.0, "height": 400.0}});
    cmd(&mut docs, h, odd).unwrap();
    let page = paper(state(&mut docs, h, none).unwrap());
    assert_eq!(
        page,
        json!({"paper": null, "landscape": true, "margins": null})
    );
}

/// La carta dallo stato: l'intestazione e il piè li prova `tests/running.rs`.
fn paper(state: Value) -> Value {
    let page = &state["page"];
    json!({"paper": page["paper"], "landscape": page["landscape"], "margins": page["margins"]})
}

/// Quante revisioni ci sono e se il cursore è su una: sui bordi sì, una
/// parola più in là no; accettata, sparisce dal conto, e Annulla la rimette.
#[test]
fn the_state_for_the_tray_says_the_changes() {
    setup();
    let mut docs = Docs::new();
    let h = open(&mut docs, "stili-elenchi-tabelle.docx");
    let at = |off: u32| json!({"story": "body", "path": [0], "off": off});
    let caret = |off: u32| json!({"sel": {"anchor": at(off), "focus": at(off)}, "ids": []});
    let clean = state(&mut docs, h, caret(0)).unwrap();
    assert_eq!(clean["changes"], 0, "{clean}");
    assert_eq!(clean["change"], false);

    cmd(&mut docs, h, json!({"id": "review.trackChanges"})).unwrap();
    let sel = json!({"anchor": at(2), "focus": at(2)});
    let write = json!({"id": "text.insert", "params": {"text": "xyz"}, "sel": sel});
    cmd(&mut docs, h, write).unwrap();
    for (off, on) in [(0, false), (2, true), (3, true), (5, true), (6, false)] {
        let now = state(&mut docs, h, caret(off)).unwrap();
        assert_eq!(now["changes"], 1, "{now}");
        assert_eq!(now["change"], on, "a {off}: {now}");
    }
    // Una scelta che tocca soltanto il bordo non la prende; una che ne copre
    // una lettera sì.
    for (to, on) in [(2, false), (3, true)] {
        let range = json!({"sel": {"anchor": at(0), "focus": at(to)}, "ids": []});
        assert_eq!(state(&mut docs, h, range).unwrap()["change"], on, "a {to}");
    }

    // Sul bordo il comando del motore prende proprio quella revisione.
    let edge = json!({"anchor": at(5), "focus": at(5)});
    cmd(&mut docs, h, json!({"id": "review.accept", "sel": edge})).unwrap();
    assert_eq!(state(&mut docs, h, caret(3)).unwrap()["changes"], 0);
    cmd(&mut docs, h, json!({"id": "edit.undo"})).unwrap();
    assert_eq!(state(&mut docs, h, caret(3)).unwrap()["changes"], 1);
}

/// Il vassoio sa se c'è dell'inchiostro e se è nascosto; «Nascondi
/// inchiostro» non cambia l'impaginazione ma rifà la pagina ricordata, che
/// torna com'era quando l'inchiostro riappare. Annullato il tratto, non c'è
/// più inchiostro.
#[test]
fn the_state_says_the_ink_and_hiding_it_redraws_the_page() {
    setup();
    let mut docs = Docs::new();
    let h = open(&mut docs, "stili-elenchi-tabelle.docx");
    let none = json!({"ids": []});
    let ink = |docs: &mut Docs| state(docs, h, json!({"ids": []})).unwrap()["ink"].clone();
    assert_eq!(
        ink(&mut docs),
        json!({"any": false, "hidden": false, "auto": false})
    );

    let stroke = json!({"id": "draw.stroke", "params": {
        "page": 0, "points": [[100.0, 100.0], [160.0, 130.0], [220.0, 100.0]],
        "tool": "pen", "color": "C0392B", "width": 2.0,
    }});
    docs.display(h, 0).unwrap();
    let drawn = cmd(&mut docs, h, stroke).unwrap();
    assert_eq!(drawn["dirty"], json!([0]), "{drawn}");
    assert_eq!(
        ink(&mut docs),
        json!({"any": true, "hidden": false, "auto": false})
    );
    let with_ink = docs.display(h, 0).unwrap();

    let hide = cmd(
        &mut docs,
        h,
        json!({"id": "review.hideInk", "params": {"value": true}}),
    )
    .unwrap();
    assert_eq!(hide["dirty"], json!([0]), "{hide}");
    assert_eq!(
        ink(&mut docs),
        json!({"any": true, "hidden": true, "auto": false})
    );
    assert_ne!(docs.display(h, 0).unwrap(), with_ink);

    let show = cmd(
        &mut docs,
        h,
        json!({"id": "review.hideInk", "params": {"value": false}}),
    )
    .unwrap();
    assert_eq!(show["dirty"], json!([0]), "{show}");
    assert_eq!(docs.display(h, 0).unwrap(), with_ink);

    // «Forma automatica» è della vista: lo stato la dice, e il documento non cambia.
    cmd(
        &mut docs,
        h,
        json!({"id": "draw.inkToShape", "params": {"value": true}}),
    )
    .unwrap();
    assert_eq!(
        ink(&mut docs),
        json!({"any": true, "hidden": false, "auto": true})
    );
    cmd(
        &mut docs,
        h,
        json!({"id": "draw.inkToShape", "params": {"value": false}}),
    )
    .unwrap();

    cmd(&mut docs, h, json!({"id": "edit.undo"})).unwrap();
    assert_eq!(
        state(&mut docs, h, none).unwrap()["ink"],
        json!({"any": false, "hidden": false, "auto": false})
    );
}

/// La mini-barra chiede se nella scelta c'è del testo: un cursore, soli spazi e
/// paragrafi vuoti no; una lettera basta, anche in mezzo a più paragrafi.
#[test]
fn the_state_for_the_tray_says_a_blank_selection() {
    setup();
    let mut docs = Docs::new();
    let h = open(&mut docs, "stili-elenchi-tabelle.docx");
    cmd(&mut docs, h, json!({"id": "caret.docStart"})).unwrap();
    let write = |text: &str| json!({"id": "text.insert", "params": {"text": text}});
    cmd(&mut docs, h, write("   ")).unwrap();
    cmd(&mut docs, h, json!({"id": "text.newParagraph"})).unwrap();
    cmd(&mut docs, h, write("  a")).unwrap();
    let at = |par: u32, off: u32| json!({"story": "body", "path": [par], "off": off});
    for (from, to, blank) in [
        (at(0, 1), at(0, 1), true),
        (at(0, 0), at(0, 3), true),
        (at(0, 0), at(1, 2), true),
        (at(0, 0), at(1, 3), false),
        (at(1, 3), at(0, 2), false),
    ] {
        let sel = json!({"sel": {"anchor": from, "focus": to}, "ids": []});
        let now = state(&mut docs, h, sel.clone()).unwrap();
        assert_eq!(now["blank"], blank, "{sel}");
    }
}

/// Leggere lo stato fra due battute non spezza il passo di Annulla.
#[test]
fn reading_the_state_does_not_split_the_undo_step() {
    setup();
    let mut docs = Docs::new();
    let h = open(&mut docs, "revisioni-testo.docx");
    cmd(&mut docs, h, json!({"id": "caret.docStart"})).unwrap();
    for text in ["a", "b", "c"] {
        let write = json!({"id": "text.insert", "params": {"text": text}});
        cmd(&mut docs, h, write).unwrap();
        let now = state(&mut docs, h, json!({"ids": []})).unwrap();
        assert!(now["changes"].as_u64().unwrap() > 0, "{now}");
    }
    let undone = cmd(&mut docs, h, json!({"id": "edit.undo"})).unwrap();
    let off = undone["sel"]["focus"]["off"].as_u64();
    assert_eq!(off, Some(0), "{undone}");
}

/// Lo stato per il vassoio segue i comandi: la cronologia, il grassetto
/// della selezione del riquadro, «Registra», il paragrafo; un id fuori
/// dall'elenco del ponte è spento; troppi id e un handle chiuso sono
/// errori tipizzati.
#[test]
fn the_state_for_the_tray_follows_the_commands() {
    setup();
    let mut docs = Docs::new();
    let h = open(&mut docs, "stili-elenchi-tabelle.docx");
    let ids = json!(["edit.undo", "format.bold", "shell.formatDisk"]);
    let first = state(&mut docs, h, json!({"ids": ids})).unwrap();
    assert_eq!(first["undo"], false);
    assert_eq!(first["redo"], false);
    assert_eq!(first["track"], false);
    assert_eq!(first["revision"], "0");
    assert!(first["para"]["align"].is_string(), "{first}");
    let off = first["disabled"].as_array().unwrap();
    assert!(off.contains(&json!("shell.formatDisk")), "{first}");
    assert!(
        off.contains(&json!("edit.undo")),
        "niente da annullare: {first}"
    );
    assert!(!off.contains(&json!("format.bold")), "{first}");

    cmd(&mut docs, h, json!({"id": "caret.docStart"})).unwrap();
    cmd(
        &mut docs,
        h,
        json!({"id": "text.insert", "params": {"text": "Ciao "}}),
    )
    .unwrap();
    let at = |off: u32| json!({"story": "body", "path": [0], "off": off});
    let word = json!({"anchor": at(0), "focus": at(4)});
    // Il primo paragrafo è un titolo: il suo stile può già essere in
    // grassetto, e il comando lo scambia.
    let before = state(&mut docs, h, json!({"sel": word, "ids": []})).unwrap();
    let bold = before["format"]["bold"].as_bool().unwrap();
    cmd(&mut docs, h, json!({"id": "format.bold", "sel": word})).unwrap();
    cmd(&mut docs, h, json!({"id": "review.trackChanges"})).unwrap();
    let after = state(&mut docs, h, json!({"sel": word, "ids": ids})).unwrap();
    assert_eq!(after["format"]["bold"], !bold, "{after}");
    assert_eq!(after["selection"], true);
    assert_eq!(after["selected"], "Ciao");
    let caret = json!({"anchor": at(4), "focus": at(4)});
    let none = state(&mut docs, h, json!({"sel": caret, "ids": []})).unwrap();
    assert!(none["selected"].is_null(), "{none}");
    assert_eq!(after["undo"], true);
    assert_eq!(after["track"], true);
    assert_ne!(after["revision"], "0");
    assert!(!after["disabled"]
        .as_array()
        .unwrap()
        .contains(&json!("edit.undo")));

    let many: Vec<String> = (0..=fub_docx_wasm::state::MAX_STATE_IDS)
        .map(|i| format!("x.{i}"))
        .collect();
    let limit = state(&mut docs, h, json!({"ids": many})).unwrap_err();
    assert_eq!(limit.code, "limit");
    let unknown = state(&mut docs, h, json!({"ids": [], "extra": 1})).unwrap_err();
    assert_eq!(unknown.code, "request");
    docs.close(h).unwrap();
    assert_eq!(
        state(&mut docs, h, json!({"ids": []})).unwrap_err().code,
        "handle"
    );
}

/// Righe e colonne si spostano, e lo stato dice prima dove possono andare e se
/// le celle scelte si uniscono.
#[test]
fn the_state_says_where_rows_and_columns_can_move() {
    setup();
    let mut docs = Docs::new();
    let h = open(&mut docs, "stili-elenchi-tabelle.docx");
    let outside = state(&mut docs, h, json!({"ids": []})).unwrap();
    assert!(outside["cells"].is_null(), "{outside}");
    cmd(&mut docs, h, json!({"id": "caret.docStart"})).unwrap();
    let made = cmd(
        &mut docs,
        h,
        json!({"id": "insert.table", "params": {"rows": 2, "cols": 2}}),
    )
    .unwrap();
    // Il motore mette il cursore nella prima cella della tabella nuova.
    let path = made["sel"]["focus"]["path"].as_array().unwrap().clone();
    let at = |row: u32, cell: u32| {
        let mut to = path.clone();
        let end = to.len();
        to[end - 3] = json!(row);
        to[end - 2] = json!(cell);
        json!({"story": "body", "path": to, "off": 0})
    };
    let one = json!({"anchor": at(0, 0), "focus": at(0, 0)});
    let first = state(&mut docs, h, json!({"sel": one, "ids": ["table.moveRow"]})).unwrap();
    assert_eq!(
        first["cells"],
        json!({"merge": false, "split": true, "up": false, "down": true, "left": false, "right": true, "halve": true})
    );
    assert_eq!(first["disabled"], json!([]));
    let row = json!({"anchor": at(0, 0), "focus": at(0, 1)});
    let both = state(&mut docs, h, json!({"sel": row, "ids": []})).unwrap();
    assert_eq!(
        both["cells"],
        json!({"merge": true, "split": true, "up": false, "down": true, "left": false, "right": false, "halve": false})
    );
    let moved = cmd(
        &mut docs,
        h,
        json!({"id": "table.moveRow", "params": {"by": 1}, "sel": one}),
    )
    .unwrap();
    assert_eq!(moved["sel"]["focus"], at(1, 0), "{moved}");
    let refused = cmd(
        &mut docs,
        h,
        json!({"id": "table.moveRow", "params": {"by": 1}}),
    )
    .unwrap_err();
    assert_eq!(refused.code, "disabled");
}

/// Una cella unita è una sola: con lei scelta tutta non c'è altro da unire, si
/// divide a metà, e le righe che copre non si spostano da sole. Unire e
/// dividere sono un passo di Annulla ciascuno.
#[test]
fn a_merged_cell_counts_once_and_every_table_command_is_one_undo_step() {
    setup();
    let mut docs = Docs::new();
    let h = open(&mut docs, "stili-elenchi-tabelle.docx");
    cmd(&mut docs, h, json!({"id": "caret.docStart"})).unwrap();
    let made = cmd(
        &mut docs,
        h,
        json!({"id": "insert.table", "params": {"rows": 3, "cols": 2}}),
    )
    .unwrap();
    let path = made["sel"]["focus"]["path"].as_array().unwrap().clone();
    let at = |row: u32, cell: u32| {
        let mut to = path.clone();
        let end = to.len();
        to[end - 3] = json!(row);
        to[end - 2] = json!(cell);
        json!({"story": "body", "path": to, "off": 0})
    };
    let cells = |docs: &mut Docs, from: Value, to: Value| {
        let sel = json!({"anchor": from, "focus": to});
        state(docs, h, json!({"sel": sel, "ids": []})).unwrap()["cells"].clone()
    };
    let column = json!({"anchor": at(0, 0), "focus": at(1, 0)});
    let before = cells(&mut docs, at(0, 0), at(1, 0));
    assert_eq!(before["merge"], true, "{before}");
    cmd(&mut docs, h, json!({"id": "table.merge", "sel": column})).unwrap();
    let merged = cells(&mut docs, at(0, 0), at(1, 0));
    assert_eq!(
        (&merged["merge"], &merged["halve"]),
        (&json!(false), &json!(true)),
        "{merged}"
    );
    let alone = cells(&mut docs, at(0, 1), at(0, 1));
    assert_eq!(alone["down"], false, "taglierebbe la cella unita: {alone}");
    let across = cells(&mut docs, at(0, 0), at(1, 1));
    assert_eq!(across["merge"], true, "{across}");
    let one = json!({"anchor": at(0, 0), "focus": at(0, 0)});
    let halves = json!({"columns": 1, "rows": 2, "mergeFirst": false});
    cmd(
        &mut docs,
        h,
        json!({"id": "table.split", "params": halves, "sel": one}),
    )
    .unwrap();
    assert_eq!(cells(&mut docs, at(0, 0), at(1, 0))["merge"], true);
    cmd(&mut docs, h, json!({"id": "edit.undo"})).unwrap();
    assert_eq!(cells(&mut docs, at(0, 0), at(1, 0)), merged);
    cmd(&mut docs, h, json!({"id": "edit.undo"})).unwrap();
    assert_eq!(cells(&mut docs, at(0, 0), at(1, 0)), before);
}

/// Una tabella ha al più 63 colonne: piena, una cella si divide solo in due
/// righe, e dividerla in colonne è un rifiuto detto (`params`, che il client
/// spiega), senza un passo di Annulla. Due celle insieme non si dividono.
#[test]
fn a_full_table_refuses_to_split_into_columns() {
    setup();
    let mut docs = Docs::new();
    let h = open(&mut docs, "stili-elenchi-tabelle.docx");
    cmd(&mut docs, h, json!({"id": "caret.docStart"})).unwrap();
    let made = cmd(
        &mut docs,
        h,
        json!({"id": "insert.table", "params": {"rows": 2, "cols": 63}}),
    )
    .unwrap();
    let path = made["sel"]["focus"]["path"].as_array().unwrap().clone();
    let at = |cell: u32| {
        let mut to = path.clone();
        let end = to.len();
        to[end - 2] = json!(cell);
        json!({"story": "body", "path": to, "off": 0})
    };
    let cells = |docs: &mut Docs, to: u32| {
        let sel = json!({"anchor": at(0), "focus": at(to)});
        let state = state(docs, h, json!({"sel": sel, "ids": []})).unwrap();
        (
            state["cells"]["split"].clone(),
            state["cells"]["halve"].clone(),
        )
    };
    assert_eq!(cells(&mut docs, 0), (json!(true), json!(true)));
    assert_eq!(cells(&mut docs, 1), (json!(false), json!(false)));
    let one = json!({"anchor": at(0), "focus": at(0)});
    let columns = json!({"columns": 2, "rows": 1, "mergeFirst": false});
    let refused = cmd(
        &mut docs,
        h,
        json!({"id": "table.split", "params": columns, "sel": one}),
    )
    .unwrap_err();
    assert_eq!(refused.code, "params");
    let rows = json!({"columns": 1, "rows": 2, "mergeFirst": false});
    let halved = cmd(
        &mut docs,
        h,
        json!({"id": "table.split", "params": rows, "sel": one}),
    );
    assert!(halved.is_ok());
}

#[test]
fn the_header_is_measured_hit_and_drawn_apart() {
    setup();
    let mut docs = Docs::new();
    let h = open(&mut docs, "senza-perdite.docx");
    let size = parse(&docs.page_size(h, 0).unwrap());
    let story = size["header"]["story"]
        .as_u64()
        .expect("ha un'intestazione");
    let y0 = size["header"]["y"][0].as_f64().unwrap();
    let y1 = size["header"]["y"][1].as_f64().unwrap();
    let body = size["body"][0].as_f64().unwrap();
    assert!(0.0 < y0 && y0 < y1 && y1 <= body + 0.5, "{size}");
    assert!(size["margins"]
        .as_array()
        .unwrap()
        .iter()
        .all(|m| m.as_f64().unwrap() > 0.0));

    // Nel corpo, di serie; nella sua storia quando il riquadro è lì.
    let y = ((y0 + y1) / 2.0) as f32;
    let body_hit = parse(&docs.hit(h, 0, 100.0, y, false).unwrap());
    assert_eq!(body_hit["pos"]["story"], "body");
    let hit = parse(&docs.hit(h, 0, 100.0, y, true).unwrap());
    assert_eq!(hit["pos"]["story"], json!({ "part": story }));
    // Un trascinamento che scende nel corpo resta nell'intestazione.
    let drag = parse(&docs.hit(h, 0, 100.0, body as f32 + 10.0, true).unwrap());
    assert_eq!(drag["pos"]["story"], json!({ "part": story }));

    let page = parse(&docs.display(h, 0).unwrap());
    let hf = page["hf"].as_u64().unwrap() as usize;
    let items = page["d"].as_array().unwrap();
    assert!(hf > 0 && hf < items.len());
    let mut glyphs = Vec::new();
    glyph_items(&json!(items[..hf].to_vec()), &mut glyphs);
    assert!(!glyphs.is_empty());
    assert!(
        glyphs.iter().all(|g| g["a"] == 1.0),
        "lo sbiadisce il riquadro"
    );
}

#[test]
fn writing_in_the_header_and_back_to_the_body() {
    setup();
    let mut docs = Docs::new();
    let h = open(&mut docs, "senza-perdite.docx");
    let at = json!({"story": "body", "path": [0], "off": 1});
    let sel = json!({"anchor": at, "focus": at});
    let here = cmd(
        &mut docs,
        h,
        json!({"id": "caret.set", "params": {"pos": at}, "sel": sel}),
    );
    let here = here.unwrap()["sel"].clone();
    let inside = cmd(
        &mut docs,
        h,
        json!({"id": "insert.editHeader", "params": {"page": 0}, "sel": here}),
    )
    .unwrap();
    assert_ne!(inside["sel"]["focus"]["story"], "body");
    assert_eq!(inside["caret"]["page"], 0);
    assert_eq!(inside["revision"], "0", "entrare non cambia il documento");
    let wrote = cmd(
        &mut docs,
        h,
        json!({"id": "text.insert", "params": {"text": "Bozza "}, "sel": inside["sel"], "page": 0}),
    )
    .unwrap();
    assert_eq!(wrote["geometry"], inside["geometry"], "una riga sola");
    let back = cmd(
        &mut docs,
        h,
        json!({"id": "insert.closeHeader", "sel": wrote["sel"], "page": 0}),
    )
    .unwrap();
    assert_eq!(back["sel"], here, "il cursore torna dov'era");
}

#[test]
fn an_empty_header_is_made_only_if_something_is_written() {
    setup();
    let mut docs = Docs::new();
    let h = open(&mut docs, "senza-perdite.docx");
    let size = parse(&docs.page_size(h, 0).unwrap());
    assert!(size["footer"]["story"].is_null(), "{size}");
    let y = size["footer"]["y"][0].as_f64().unwrap() as f32 + 1.0;
    let nothing = parse(&docs.hit(h, 0, 100.0, y, true).unwrap());
    assert!(nothing["pos"].is_null());
    let before = docs.package(h).unwrap();
    let made = cmd(
        &mut docs,
        h,
        json!({"id": "insert.editFooter", "params": {"page": 0}}),
    );
    let made = made.unwrap();
    assert_ne!(made["sel"]["focus"]["story"], "body");
    assert!(made["caret"]["top"].as_f64().unwrap() > 750.0, "{made}");
    assert!(parse(&docs.page_size(h, 0).unwrap())["footer"]["story"].is_u64());
    cmd(
        &mut docs,
        h,
        json!({"id": "insert.closeHeader", "sel": made["sel"]}),
    )
    .unwrap();
    assert!(parse(&docs.page_size(h, 0).unwrap())["footer"]["story"].is_null());
    assert_eq!(body_text(&docs.package(h).unwrap()), body_text(&before));
}

#[test]
fn new_margins_change_the_geometry_even_with_the_same_pages() {
    setup();
    let mut docs = Docs::new();
    let h = open(&mut docs, "senza-perdite.docx");
    let typed = cmd(
        &mut docs,
        h,
        json!({"id": "text.insert", "params": {"text": "a"}}),
    )
    .unwrap();
    let wider = cmd(
        &mut docs,
        h,
        json!({"id": "layout.margins", "params": {"left": 50.0}}),
    )
    .unwrap();
    assert_ne!(typed["geometry"], wider["geometry"]);
    let size = parse(&docs.page_size(h, 0).unwrap());
    assert!(
        (size["margins"][3].as_f64().unwrap() - 50.0).abs() < 0.1,
        "{size}"
    );
}

/// Il modo Scrittura: la vista Web del motore, una pagina sola larga quanto la
/// colonna chiesta più i margini di 18 punti, mai più del testo della pagina;
/// cambiare larghezza o tornare a Pagina non è una modifica del documento.
#[test]
fn the_web_view_follows_the_column_and_is_not_an_edit() {
    setup();
    let mut docs = Docs::new();
    let h = open(&mut docs, "stili-elenchi-tabelle.docx");
    let size = |docs: &mut Docs| parse(&docs.page_size(h, 0).unwrap());
    let print = size(&mut docs);
    let opened = cmd(&mut docs, h, json!({"id": "caret.docStart"})).unwrap();

    let web = |docs: &mut Docs, width: Value| {
        cmd(
            docs,
            h,
            json!({"id": "view.webLayout", "params": {"width": width}}),
        )
        .unwrap()
    };
    let narrow = web(&mut docs, json!(200.0));
    assert_eq!(narrow["pages"], 1, "{narrow}");
    assert_eq!(narrow["revision"], opened["revision"], "non è una modifica");
    assert_eq!(size(&mut docs)["w"].as_f64().unwrap(), 236.0);

    // Più stretta della colonna minima, la colonna resta di 160 punti.
    web(&mut docs, json!(20.0));
    assert_eq!(size(&mut docs)["w"].as_f64().unwrap(), 196.0);

    // Più larga del testo della pagina, la colonna è quella del testo.
    let wide = web(&mut docs, json!(5000.0));
    assert_eq!(wide["revision"], opened["revision"]);
    let w = size(&mut docs)["w"].as_f64().unwrap();
    assert!(w < print["w"].as_f64().unwrap(), "{w} contro {print}");
    assert!(w > 196.0);

    let bad = cmd(
        &mut docs,
        h,
        json!({"id": "view.webLayout", "params": {"width": -3}}),
    );
    assert_eq!(bad.unwrap_err().code, "params");

    let back = cmd(&mut docs, h, json!({"id": "view.printLayout"})).unwrap();
    assert_eq!(back["revision"], opened["revision"]);
    assert_eq!(size(&mut docs), print, "la pagina stampata torna com'era");
    assert!(back["pages"].as_u64().unwrap() >= 1);
}
