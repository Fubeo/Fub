//! L'innesto delle storie ([`fub_format_rich::save_package`]): le
//! intestazioni, i piè di pagina, le note, i commenti e gli stili che
//! l'editor dei documenti ha cambiato entrano nel file come parti intere,
//! con i numeri del file; tutto il resto resta i byte del file.

use crate::common::storie;

use std::collections::BTreeSet;
use std::sync::Arc;

use fub_format_rich::{open, save_package, Codec, RichError, Saved};
use storie::{blocks, body, changed, entries, file, original, story, text, worker, HEADER};
use wordcraft_doc::para::Float;
use wordcraft_doc::{Block, CharProps, Document, InlineObject, PartKind, Style, StyleKind};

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

/// Un tratto d'inchiostro di Word e un'immagine qualunque, come li vuole il
/// motore: i dati non contano, conta che il pacchetto li porti com'erano.
const INKML: &[u8] =
    br#"<ink xmlns="http://www.w3.org/2003/InkML"><trace>0 0, 10 10</trace></ink>"#;
const PNG: &[u8] = b"\x89PNG\r\n\x1a\n0000";
const SVG: &[u8] = br#"<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>"#;

/// Mette un oggetto all'inizio del primo paragrafo del corpo.
fn place(d: &mut Document, object: InlineObject) {
    let Block::Para(para) = Arc::make_mut(&mut d.body[0]) else {
        panic!("il primo blocco non è un paragrafo")
    };
    para.insert_object(0, object, &CharProps::default())
        .unwrap();
}

/// La parte di un pacchetto fra `<mc:AlternateContent` e la sua chiusura.
fn alternate(xml: &str) -> &str {
    let start = xml
        .find("<mc:AlternateContent")
        .expect("nessun mc:AlternateContent");
    let end = xml[start..].find("</mc:AlternateContent>").unwrap() + start;
    &xml[start..end]
}

/// L'inchiostro di Word che l'editor non tocca resta il markup del file, col
/// suo InkML e la sua immagine di ripiego, anche quando cambia il paragrafo
/// accanto o una nota.
#[test]
fn un_inchiostro_non_toccato_resta_com_era_nel_pacchetto() {
    let file = worker(&original(), |d| {
        let ink =
            wordcraft_docx::ink::new_ink(d, INKML, PNG, 40.0, 20.0, "Firma", Float::default())
                .unwrap();
        place(d, ink);
    });
    let ink = alternate(&text(&file, "word/document.xml")).to_string();
    assert!(ink.contains("w14:contentPart"), "{ink}");

    let package = worker(&file, |d| {
        *story(d, PartKind::Footnote) = blocks("Nota nuova");
    });
    let out = grafted(&file, &package);
    assert_eq!(changed(&file, &out), set(&["word/footnotes.xml"]));

    let package = worker(&file, |d| {
        d.body.push(blocks("Un paragrafo nuovo").remove(0));
    });
    let out = grafted(&file, &package);
    assert_eq!(changed(&file, &out), set(&["word/document.xml"]));
    assert_eq!(alternate(&text(&out, "word/document.xml")), ink);
}

/// La stessa immagine nuova nell'intestazione e nel corpo entra per innesto,
/// ognuna con la sua parte: con una parte sola la rilettura darebbe un nome
/// solo dove l'editor ne ha due, e il file si riscriverebbe intero.
#[test]
fn la_stessa_immagine_nuova_in_intestazione_e_nel_corpo_non_riscrive_il_file() {
    let file = original();
    let package = worker(&file, |d| {
        let picture = |d: &mut Document| {
            let float = Float::default();
            wordcraft_docx::ink::new_svg_picture(d, SVG, PNG, 30.0, 30.0, "Logo", float).unwrap()
        };
        let object = picture(d);
        place(d, object);
        let object = picture(d);
        let Block::Para(para) = Arc::make_mut(&mut story(d, PartKind::Header)[0]) else {
            panic!("l'intestazione non comincia con un paragrafo")
        };
        para.insert_object(0, object, &CharProps::default())
            .unwrap();
    });
    let out = grafted(&file, &package);
    let rels = text(&out, "word/_rels/document.xml.rels");
    assert!(rels.contains(r#"Id="rIdH1""#), "{rels}");
    let touched = changed(&file, &out);
    for name in ["word/footer1.xml", "word/comments.xml", "word/styles.xml"] {
        assert!(!touched.contains(name), "{name} è cambiata: {touched:?}");
    }
}

/// Un'immagine SVG nuova entra col suo PNG di ripiego, tutti e due com'erano
/// nel pacchetto: il PNG lo fa chi la inserisce, il salvataggio lo porta.
#[test]
fn un_immagine_svg_nuova_entra_col_suo_png() {
    let file = original();
    let package = worker(&file, |d| {
        let picture = wordcraft_docx::ink::new_svg_picture(
            d,
            SVG,
            PNG,
            30.0,
            30.0,
            "Schema",
            Float::default(),
        )
        .unwrap();
        place(d, picture);
    });
    let out = grafted(&file, &package);
    let touched = changed(&file, &out);
    for name in [
        "word/header1.xml",
        "word/footer1.xml",
        "word/footnotes.xml",
        "word/comments.xml",
        "word/styles.xml",
    ] {
        assert!(!touched.contains(name), "{name} è cambiata: {touched:?}");
    }
    assert!(text(&out, "word/document.xml").contains("svgBlip"));
    let reread = wordcraft_docx::read(&out).unwrap();
    let list = reread
        .passthrough
        .get(wordcraft_docx::ink::SVG_PICTURES)
        .expect("l'immagine ha il suo SVG");
    let line = String::from_utf8_lossy(list).into_owned();
    let (picture, svg) = line.trim().split_once('\t').unwrap();
    assert_eq!(reread.media[picture].as_slice(), PNG);
    assert_eq!(reread.media[svg].as_slice(), SVG);
}
