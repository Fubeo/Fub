//! L'innesto delle storie ([`fub_format_rich::save_package`]): le
//! intestazioni, i piè di pagina, le note, i commenti e gli stili che
//! l'editor dei documenti ha cambiato entrano nel file come parti intere,
//! con i numeri del file; tutto il resto resta i byte del file.

#[path = "common/storie.rs"]
mod storie;

use std::collections::BTreeSet;
use std::sync::Arc;

use fub_format_rich::{open, save_package, Codec, RichError, Saved};
use storie::{blocks, body, changed, entries, file, original, story, text, worker, HEADER};
use wordcraft_doc::{PartKind, Style, StyleKind};

fn grafted(file: &[u8], package: &[u8]) -> Vec<u8> {
    match save_package(Codec::Docx, file, package).unwrap() {
        Saved::Bytes(out) => out,
        Saved::Unchanged => panic!("il pacchetto non ha scritto"),
    }
}

fn set(names: &[&str]) -> BTreeSet<String> {
    names.iter().map(|name| name.to_string()).collect()
}

/// I `w:id` delle note di una parte, con il loro tipo.
fn note_ids(xml: &str) -> Vec<(String, String)> {
    let mut reader = quick_xml::Reader::from_str(xml);
    let mut out = Vec::new();
    loop {
        match reader.read_event().unwrap() {
            quick_xml::events::Event::Start(start) | quick_xml::events::Event::Empty(start)
                if start.name().as_ref() == b"w:footnote" =>
            {
                let get = |key: &[u8]| {
                    start
                        .attributes()
                        .flatten()
                        .find(|attr| attr.key.as_ref() == key)
                        .map(|attr| String::from_utf8_lossy(&attr.value).into_owned())
                };
                out.push((
                    get(b"w:type").unwrap_or_else(|| "normal".into()),
                    get(b"w:id").unwrap_or_default(),
                ));
            }
            quick_xml::events::Event::Eof => break,
            _ => {}
        }
    }
    out
}

#[test]
fn il_file_di_prova_si_apre_modificabile() {
    let opened = open(Codec::Docx, &original()).unwrap();
    assert_eq!(opened.readonly, None);
}

#[test]
fn senza_modifiche_il_pacchetto_non_cambia_niente() {
    let file = original();
    let package = worker(&file, |_| {});
    assert_eq!(
        save_package(Codec::Docx, &file, &package).unwrap(),
        Saved::Unchanged
    );
}

#[test]
fn un_intestazione_cambiata_è_la_sola_parte_che_cambia() {
    let file = original();
    let package = worker(&file, |d| {
        *story(d, PartKind::Header) = blocks("Intestazione nuova");
    });
    let out = grafted(&file, &package);
    assert_eq!(changed(&file, &out), set(&["word/header1.xml"]));
    let header = text(&out, "word/header1.xml");
    assert!(header.contains("Intestazione nuova"), "{header}");
}

#[test]
fn un_piè_di_pagina_cambiato_è_la_sola_parte_che_cambia() {
    let file = original();
    let package = worker(&file, |d| {
        *story(d, PartKind::Footer) = blocks("Piè nuovo");
    });
    let out = grafted(&file, &package);
    assert_eq!(changed(&file, &out), set(&["word/footer1.xml"]));
    assert!(text(&out, "word/footer1.xml").contains("Piè nuovo"));
}

/// I separatori tengono i numeri del file, che le impostazioni nominano, e la
/// nota il suo, che il corpo nomina.
#[test]
fn una_nota_cambiata_tiene_i_numeri_del_file() {
    let file = original();
    let package = worker(&file, |d| {
        *story(d, PartKind::Footnote) = blocks("Nota nuova");
    });
    let out = grafted(&file, &package);
    assert_eq!(changed(&file, &out), set(&["word/footnotes.xml"]));
    let notes = text(&out, "word/footnotes.xml");
    assert!(notes.contains("Nota nuova"), "{notes}");
    assert_eq!(
        note_ids(&notes),
        [
            ("separator".to_string(), "-1".to_string()),
            ("continuationSeparator".into(), "0".into()),
            ("normal".into(), "1".into()),
        ],
        "{notes}"
    );
}

/// Il commento cambiato riscrive i commenti e le parti accanto; il corpo, che
/// li nomina coi numeri del file, resta com'era, e la risposta resta nel suo
/// filo.
#[test]
fn una_risposta_cambiata_resta_nel_suo_filo() {
    let file = original();
    let package = worker(&file, |d| {
        let reply = d
            .comments
            .values()
            .find(|c| c.parent.is_some())
            .unwrap()
            .part;
        d.parts.get_mut(&reply).unwrap().blocks = blocks("Risposta nuova");
    });
    let out = grafted(&file, &package);
    let touched = changed(&file, &out);
    for name in [
        "word/document.xml",
        "word/header1.xml",
        "word/footer1.xml",
        "word/footnotes.xml",
        "word/styles.xml",
        "word/settings.xml",
    ] {
        assert!(!touched.contains(name), "{name} è cambiata: {touched:?}");
    }
    assert!(touched.contains("word/comments.xml"), "{touched:?}");
    let reread = wordcraft_docx::read(&out).unwrap();
    let reply = reread
        .comments
        .values()
        .find(|c| c.parent.is_some())
        .unwrap();
    let parent = &reread.comments[&reply.parent.unwrap()];
    assert_eq!(parent.author, "Ada");
    assert_eq!(reply.author, "Bea");
    assert!(text(&out, "word/comments.xml").contains("Risposta nuova"));
}

/// Gli stili si sostituiscono interi: quello nuovo c'è, con un id unico anche
/// se il nome è quello di uno che c'è già.
#[test]
fn uno_stile_nuovo_cambia_soltanto_gli_stili() {
    let file = original();
    let package = worker(&file, |d| {
        let styles = Arc::make_mut(&mut d.styles);
        let id = styles.new_id("Normal");
        styles.upsert(Style {
            id,
            name: "Normal".into(),
            kind: StyleKind::Paragraph,
            ..Style::default()
        });
    });
    let out = grafted(&file, &package);
    assert_eq!(changed(&file, &out), set(&["word/styles.xml"]));
    let styles = text(&out, "word/styles.xml");
    let ids: Vec<&str> = styles
        .split("w:styleId=\"")
        .skip(1)
        .map(|rest| rest.split('"').next().unwrap())
        .collect();
    let unique: BTreeSet<&str> = ids.iter().copied().collect();
    assert_eq!(unique.len(), ids.len(), "{styles}");
    assert!(ids.len() >= 2, "{styles}");
}

/// Un'intestazione condivisa da due sezioni è una parte sola: cambiata, la
/// cambia per tutte e due, e il corpo che la nomina resta com'era.
#[test]
fn un_intestazione_condivisa_da_due_sezioni_resta_una() {
    let shared = format!(
        r#"<w:p><w:pPr><w:sectPr><w:headerReference w:type="default" r:id="rIdH1"/><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:pPr><w:r><w:t>Fine della prima sezione</w:t></w:r></w:p>{}"#,
        body()
    );
    let file = file(&shared, HEADER);
    assert_eq!(open(Codec::Docx, &file).unwrap().readonly, None);
    let package = worker(&file, |d| {
        *story(d, PartKind::Header) = blocks("Intestazione nuova");
    });
    let out = grafted(&file, &package);
    assert_eq!(changed(&file, &out), set(&["word/header1.xml"]));
}

/// Una nota tolta se ne va col suo riferimento; i separatori restano.
#[test]
fn una_nota_tolta_se_ne_va_col_suo_riferimento() {
    let file = original();
    let package = worker(&file, |d| {
        let last = d.body.len() - 1;
        d.body[last] = blocks("Senza nota").remove(0);
        d.parts.retain(|_, part| part.kind != PartKind::Footnote);
    });
    let out = grafted(&file, &package);
    let touched = changed(&file, &out);
    assert!(touched.contains("word/document.xml"), "{touched:?}");
    for name in ["word/header1.xml", "word/footer1.xml", "word/comments.xml"] {
        assert!(!touched.contains(name), "{name} è cambiata: {touched:?}");
    }
    let notes = text(&out, "word/footnotes.xml");
    assert!(!notes.contains("Una nota"), "{notes}");
    let ids: Vec<String> = note_ids(&notes).into_iter().map(|(_, id)| id).collect();
    assert!(
        ids.contains(&"-1".to_string()) && ids.contains(&"0".to_string()),
        "{notes}"
    );
    assert!(!text(&out, "word/document.xml").contains("footnoteReference"));
}

/// Un pacchetto senza commenti li toglie dal file: la parte, quelle accanto,
/// le relazioni e i tipi di contenuto.
#[test]
fn un_pacchetto_senza_commenti_li_toglie() {
    let file = file(
        &format!(
            r#"<w:p w14:paraId="00000010"><w:r><w:t>Primo paragrafo</w:t></w:r></w:p><w:p w14:paraId="00000011"><w:r><w:t>Commentato</w:t></w:r></w:p>{}"#,
            storie::NOTED
        ),
        HEADER,
    );
    let package = worker(&file, |d| {
        let parts: Vec<u32> = d.comments.values().map(|c| c.part).collect();
        d.comments.clear();
        d.parts.retain(|id, _| !parts.contains(id));
    });
    let out = grafted(&file, &package);
    let names = entries(&out);
    assert!(
        !names.contains_key("word/comments.xml"),
        "{:?}",
        names.keys()
    );
    assert!(!names.contains_key("word/commentsExtended.xml"));
    let rels = text(&out, "word/_rels/document.xml.rels");
    assert!(!rels.contains("comments"), "{rels}");
    assert!(!text(&out, "[Content_Types].xml").contains("comments"));
}

/// Un pacchetto che non si legge non si scrive: lo dice come pacchetto
/// malformato.
#[test]
fn un_pacchetto_illeggibile_è_malformato() {
    let file = original();
    let error = save_package(Codec::Docx, &file, b"non sono uno zip").unwrap_err();
    assert!(matches!(error, RichError::Malformed(_)), "{error:?}");
}
