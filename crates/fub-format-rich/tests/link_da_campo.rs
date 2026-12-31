//! I link scritti come campo (`HYPERLINK`), come arrivano da Outlook, dal web e
//! dai file vecchi: non chiudono il blocco, e il salvataggio li scrive come
//! `w:hyperlink` con la stessa destinazione, lo stesso suggerimento e la stessa
//! finestra.

use crate::common::storie::{text, zip};
use fub_format_rich::{open, save, Codec, Saved};

const TIPI: &str = r#"<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>"#;
const RADICE: &str = r#"<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>"#;

/// Il file con questo corpo, che finisce con un paragrafo «Coda».
fn docx(corpo: &str) -> Vec<u8> {
    let documento = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>{corpo}<w:p><w:r><w:t>Coda</w:t></w:r></w:p><w:sectPr/></w:body></w:document>"#
    );
    let parti = [
        ("[Content_Types].xml", TIPI),
        ("_rels/.rels", RADICE),
        ("word/document.xml", &documento),
    ];
    zip(&parti.map(|(nome, xml)| (nome.to_string(), xml.as_bytes().to_vec())))
}

fn segno(tipo: &str) -> String {
    format!(r#"<w:r><w:fldChar w:fldCharType="{tipo}"/></w:r>"#)
}

/// Un paragrafo con questo campo dopo «Vedi ».
fn campo(istruzione: &str, risultato: &str) -> String {
    format!(
        r#"<w:p><w:r><w:t xml:space="preserve">Vedi </w:t></w:r>{}<w:r><w:instrText xml:space="preserve"> {istruzione} </w:instrText></w:r>{}{risultato}{}</w:p>"#,
        segno("begin"),
        segno("separate"),
        segno("end")
    )
}

const SITO: &str = "<w:r><w:t>il sito</w:t></w:r>";

/// Cambia `da` in `a` nella proiezione, che non deve avere blocchi chiusi, e
/// rende il file salvato.
fn cambia(start: &[u8], da: &str, a: &str) -> Vec<u8> {
    let opened = open(Codec::Docx, start).unwrap();
    assert_eq!(opened.readonly, None);
    assert!(
        !opened.projection.contains(r#""locked":true"#),
        "{}",
        opened.projection
    );
    let wanted = opened.projection.replace(da, a);
    assert_ne!(wanted, opened.projection);
    match save(Codec::Docx, start, &wanted).expect("il salvataggio riesce") {
        Saved::Bytes(out) => out,
        Saved::Unchanged => panic!("la modifica non ha scritto niente"),
    }
}

#[test]
fn un_link_scritto_come_campo_resta_quando_cambia_il_suo_paragrafo() {
    let start = docx(&campo(
        r#"HYPERLINK "https://example.org/a?b=1&amp;c=2" \o "Un aiuto" \t "_blank""#,
        SITO,
    ));
    let out = cambia(&start, "Vedi ", "Guarda ");
    let xml = text(&out, "word/document.xml");
    assert!(xml.contains("Guarda "), "{xml}");
    let link = xml.split("<w:hyperlink ").nth(1).expect("il link c'è");
    let (attributi, resto) = link.split_once('>').unwrap();
    assert!(attributi.contains(r#"w:tooltip="Un aiuto""#), "{xml}");
    assert!(attributi.contains(r#"w:tgtFrame="_blank""#), "{xml}");
    assert!(resto
        .split("</w:hyperlink>")
        .next()
        .unwrap()
        .contains("il sito"));
    assert!(
        !xml.contains("fldChar") && !xml.contains("fub-campo"),
        "{xml}"
    );
    let rels = text(&out, "word/_rels/document.xml.rels");
    assert!(rels.contains("https://example.org/a?b=1&amp;c=2"), "{rels}");
}

#[test]
fn un_link_semplice_a_un_segnalibro_resta() {
    let start = docx(&format!(
        r#"<w:p><w:r><w:t xml:space="preserve">Vedi </w:t></w:r><w:fldSimple w:instr=" HYPERLINK \l &quot;qui&quot; ">{SITO}</w:fldSimple></w:p>"#
    ));
    let xml = text(&cambia(&start, "Vedi ", "Guarda "), "word/document.xml");
    assert!(xml.contains(r#"w:anchor="qui""#), "{xml}");
    assert!(!xml.contains("fldSimple"), "{xml}");
}

#[test]
fn le_parti_non_toccate_restano_com_erano() {
    // Le posizioni dei blocchi vengono dal testo di prima, non da quello con i
    // link riscritti: il blocco dopo un campo si cambia senza toccare il campo.
    let link = campo(r#"HYPERLINK "https://example.org/""#, SITO);
    let start = docx(&[link.as_str(), &link].concat());
    let xml = text(&cambia(&start, "Coda", "Finale"), "word/document.xml");
    assert_eq!(xml.matches(&link).count(), 2, "{xml}");
    assert!(xml.contains("Finale</w:t></w:r></w:p><w:sectPr"), "{xml}");
}

#[test]
fn il_riferimento_a_una_figura_non_chiude_il_paragrafo() {
    // Word segna «da non controllare» soltanto il numero.
    let numero = r#"<w:r><w:t xml:space="preserve">Figura </w:t></w:r><w:r><w:rPr><w:noProof/></w:rPr><w:t>1</w:t></w:r>"#;
    let start = docx(&campo(r"REF _Ref1 \h", numero));
    let xml = text(&cambia(&start, "Vedi ", "Guarda "), "word/document.xml");
    assert!(xml.contains("REF _Ref1"), "{xml}");
    assert!(xml.contains("Figura 1"), "{xml}");
}
