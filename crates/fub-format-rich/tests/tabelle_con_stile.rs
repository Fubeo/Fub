//! I segni che Word mette su righe, celle e paragrafi di una tabella con uno
//! stile (`w:cnfStyle`): la tabella si cambia come le altre, il salvataggio li
//! tiene dove sono veri e li corregge dove una riga si è spostata.

use std::io::Write;

use crate::common::storie::{blocks, worker};
use fub_format_rich::{open, save, save_package, Codec, Saved};
use serde_json::Value;
use std::sync::Arc;
use wordcraft_doc::Block;

const W: &str = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const TESTA: &str = "100000000000";
const DISPARI: &str = "000000100000";
const PARI: &str = "000000010000";
const PRIMA_COLONNA: &str = "001000000000";

/// Il segno come lo scrive Word: le cifre e i dodici attributi.
fn segno(val: &str) -> String {
    let nomi = [
        "firstRow",
        "lastRow",
        "firstColumn",
        "lastColumn",
        "oddVBand",
        "evenVBand",
        "oddHBand",
        "evenHBand",
        "firstRowLastColumn",
        "firstRowFirstColumn",
        "lastRowLastColumn",
        "lastRowFirstColumn",
    ];
    let attributi: String = nomi
        .iter()
        .zip(val.chars())
        .map(|(nome, cifra)| format!(r#" w:{nome}="{cifra}""#))
        .collect();
    format!(r#"<w:cnfStyle w:val="{val}"{attributi}/>"#)
}

fn riga(di: &str, testo: &str) -> String {
    let (di, prima) = (segno(di), segno(PRIMA_COLONNA));
    format!(
        r#"<w:tr><w:trPr>{di}</w:trPr><w:tc><w:tcPr>{prima}<w:tcW w:w="2000" w:type="dxa"/></w:tcPr><w:p><w:r><w:t>{testo}1</w:t></w:r></w:p></w:tc><w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr><w:p><w:pPr>{di}</w:pPr><w:r><w:t>{testo}2</w:t></w:r></w:p></w:tc></w:tr>"#
    )
}

fn docx() -> Vec<u8> {
    con_righe(
        &[
            riga(TESTA, "Testa"),
            riga(DISPARI, "Uno"),
            riga(PARI, "Due"),
            riga(DISPARI, "Tre"),
        ]
        .concat(),
    )
}

/// Un file che ha già i segni sbagliati: una riga spostata da un programma
/// che non li corregge, e cifre che contraddicono gli attributi.
fn sbagliato() -> Vec<u8> {
    con_righe(
        &[
            riga(DISPARI, "Testa"),
            riga(DISPARI, "Uno"),
            riga(TESTA, "Due"),
            riga(DISPARI, "Tre").replacen(r#"w:oddHBand="1""#, r#"w:oddHBand="0""#, 1),
        ]
        .concat(),
    )
}

fn con_righe(righe: &str) -> Vec<u8> {
    let body = format!(
        r#"<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="1" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid>{righe}</w:tbl><w:p><w:r><w:t>Fine</w:t></w:r></w:p><w:sectPr/>"#
    );
    let entries = [
        ("[Content_Types].xml", r#"<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>"#.to_string()),
        ("_rels/.rels", r#"<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>"#.to_string()),
        ("word/document.xml", format!(r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="{W}"><w:body>{body}</w:body></w:document>"#)),
    ];
    let mut zip = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    for (name, xml) in entries {
        zip.start_file(name, zip::write::SimpleFileOptions::default())
            .unwrap();
        zip.write_all(xml.as_bytes()).unwrap();
    }
    zip.finish().unwrap().into_inner()
}

/// Il documento salvato dopo `change` sulla proiezione.
fn after(change: impl FnOnce(&mut Value)) -> String {
    after_in(&docx(), change)
}

fn after_in(start: &[u8], change: impl FnOnce(&mut Value)) -> String {
    let opened = open(Codec::Docx, start).unwrap();
    let mut p: Value = serde_json::from_str(&opened.projection).unwrap();
    change(&mut p);
    let out = match save(Codec::Docx, start, &p.to_string()).expect("il salvataggio riesce") {
        Saved::Bytes(out) => out,
        Saved::Unchanged => panic!("la modifica non ha scritto niente"),
    };
    let reopened = open(Codec::Docx, &out).unwrap();
    assert_eq!(reopened.readonly, None);
    assert!(!reopened.projection.contains(r#""locked":true"#));
    documento(&out)
}

fn documento(file: &[u8]) -> String {
    let mut xml = String::new();
    std::io::Read::read_to_string(
        &mut zip::ZipArchive::new(std::io::Cursor::new(file))
            .unwrap()
            .by_name("word/document.xml")
            .unwrap(),
        &mut xml,
    )
    .unwrap();
    xml
}

fn righe(p: &mut Value) -> &mut Vec<Value> {
    p["blocks"][0]["rows"].as_array_mut().expect("una tabella")
}

/// Quante volte compaiono i segni di testa, fascia dispari, fascia pari e
/// prima colonna.
fn conta(xml: &str) -> [usize; 4] {
    [TESTA, DISPARI, PARI, PRIMA_COLONNA].map(|val| xml.matches(&segno(val)).count())
}

#[test]
fn niente_resta_chiuso() {
    let opened = open(Codec::Docx, &docx()).unwrap();
    assert_eq!(opened.readonly, None);
    assert!(
        !opened.projection.contains(r#""locked":true"#),
        "{}",
        opened.projection
    );
}

#[test]
fn scrivere_in_una_cella_tiene_i_segni_dello_stile() {
    let xml = after(|p| {
        let testo = p.to_string().replace("Uno2", "Cambiata");
        *p = serde_json::from_str(&testo).unwrap();
    });
    assert!(xml.contains("Cambiata"), "{xml}");
    assert_eq!(conta(&xml), [2, 4, 2, 4], "{xml}");
}

#[test]
fn togliere_una_riga_corregge_le_fasce_delle_altre() {
    let xml = after(|p| {
        righe(p).remove(1);
    });
    assert!(!xml.contains("Uno1"), "{xml}");
    // «Due» diventa la prima fascia, «Tre» la seconda.
    assert_eq!(conta(&xml), [2, 2, 2, 3], "{xml}");
    let due = xml.find("Due2").unwrap();
    assert!(xml[..due].rfind(&segno(DISPARI)) > xml[..due].rfind(&segno(TESTA)));
}

#[test]
fn una_riga_in_piu_ha_la_fascia_del_suo_posto() {
    let xml = after(|p| {
        let copia = righe(p)[1].clone();
        righe(p).insert(2, copia);
    });
    assert_eq!(xml.matches("Uno1").count(), 2, "{xml}");
    assert_eq!(conta(&xml), [2, 4, 4, 5], "{xml}");
}

#[test]
fn un_paragrafo_portato_fuori_dalla_tabella_non_ha_segni() {
    let xml = after(|p| {
        let fuori = righe(p)[1]["cells"][1]["blocks"][0].clone();
        p["blocks"].as_array_mut().unwrap().insert(1, fuori);
    });
    let (_, dopo) = xml.split_once("</w:tbl>").unwrap();
    assert!(
        dopo.contains("Uno2") && !dopo.contains("cnfStyle"),
        "{dopo}"
    );
}

/// La tabella di un documento, coi byte che ha nel file.
fn tabella(xml: &str) -> &str {
    let da = xml.find("<w:tbl>").unwrap();
    &xml[da..xml.find("</w:tbl>").unwrap()]
}

#[test]
fn i_segni_già_sbagliati_nel_file_non_chiudono_niente() {
    let start = sbagliato();
    let opened = open(Codec::Docx, &start).unwrap();
    assert_eq!(opened.readonly, None);
    assert!(
        !opened.projection.contains(r#""locked":true"#),
        "{}",
        opened.projection
    );
    assert_eq!(
        save(Codec::Docx, &start, &opened.projection).unwrap(),
        Saved::Unchanged
    );
    let package = worker(&start, |_| {});
    assert_eq!(
        save_package(Codec::Docx, &start, &package).unwrap(),
        Saved::Unchanged
    );
}

#[test]
fn una_tabella_coi_segni_sbagliati_resta_com_era_se_si_cambia_altro() {
    let start = sbagliato();
    let prima = documento(&start);
    let xml = after_in(&start, |p| {
        let testo = p.to_string().replace("Fine", "Altra fine");
        *p = serde_json::from_str(&testo).unwrap();
    });
    assert!(xml.contains("Altra fine"), "{xml}");
    assert_eq!(tabella(&xml), tabella(&prima));

    let package = worker(&start, |d| {
        let last = d.body.len() - 1;
        d.body[last] = Arc::clone(&blocks("Altra fine")[0]);
    });
    let Saved::Bytes(out) = save_package(Codec::Docx, &start, &package).unwrap() else {
        panic!("il pacchetto non ha scritto");
    };
    let xml = documento(&out);
    assert!(xml.contains("Altra fine"), "{xml}");
    assert_eq!(tabella(&xml), tabella(&prima));
}

#[test]
fn cambiare_una_tabella_coi_segni_sbagliati_li_corregge() {
    let start = sbagliato();
    let package = worker(&start, |d| {
        let Block::Table(table) = Arc::make_mut(&mut d.body[0]) else {
            panic!("una tabella");
        };
        table.rows.remove(1);
    });
    let Saved::Bytes(out) = save_package(Codec::Docx, &start, &package).unwrap() else {
        panic!("il pacchetto non ha scritto");
    };
    let xml = documento(&out);
    assert!(!xml.contains("Uno1"), "{xml}");
    assert_eq!(open(Codec::Docx, &out).unwrap().readonly, None);
    // «Due» non è più segnata come riga di testa.
    let due = xml.find("Due1").unwrap();
    let riga = &xml[xml[..due].rfind("<w:tr").unwrap()..due];
    assert!(!riga.contains(&segno(TESTA)), "{riga}");
}
