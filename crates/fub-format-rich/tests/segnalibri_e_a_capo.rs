//! Segnalibri e commenti che prendono righe o celle intere di una tabella, e gli
//! a capo scritti in un altro modo, e i link incollati dal web: non chiudono il blocco, e il salvataggio li
//! tiene.

use crate::common::storie::{text, zip};
use fub_format_rich::{open, save, Codec, Saved};

const TIPI: &str = r#"<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/></Types>"#;
const RADICE: &str = r#"<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>"#;
const PARTI: &str = r#"<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/></Relationships>"#;
const COMMENTI: &str = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:comment w:id="0" w:author="Ada" w:date="2026-01-01T00:00:00Z" w:initials="A"><w:p><w:r><w:t>Un commento</w:t></w:r></w:p></w:comment></w:comments>"#;

/// Il file con questo corpo e un commento da richiamare.
fn docx(corpo: &str) -> Vec<u8> {
    let documento = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>{corpo}<w:sectPr/></w:body></w:document>"#
    );
    let parti = [
        ("[Content_Types].xml", TIPI),
        ("_rels/.rels", RADICE),
        ("word/document.xml", &documento),
        ("word/_rels/document.xml.rels", PARTI),
        ("word/comments.xml", COMMENTI),
    ];
    zip(&parti.map(|(nome, xml)| (nome.to_string(), xml.as_bytes().to_vec())))
}

const INIZIO: &str = r#"<w:bookmarkStart w:id="3" w:name="_Hlk1"/>"#;
const COLONNE: &str = r#"<w:bookmarkStart w:id="3" w:name="_Hlk1" w:colFirst="0" w:colLast="1"/>"#;
const FINE: &str = r#"<w:bookmarkEnd w:id="3"/>"#;

fn cella(testo: &str) -> String {
    cella_con("", testo)
}

fn cella_con(segno: &str, testo: &str) -> String {
    format!(
        r#"<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr><w:p>{segno}<w:r><w:t>{testo}</w:t></w:r></w:p></w:tc>"#
    )
}

fn riga(dentro: &[&str]) -> String {
    format!("<w:tr>{}</w:tr>", dentro.concat())
}

fn tabella(righe: &[&str]) -> Vec<u8> {
    let righe = righe.concat();
    docx(&format!(
        r#"<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/></w:tblPr><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid>{righe}</w:tbl><w:p><w:r><w:t>Dopo</w:t></w:r></w:p>"#
    ))
}

/// Cambia `da` in `a` nella proiezione, che non deve avere blocchi chiusi, e
/// rende il documento salvato.
fn cambia(start: &[u8], da: &str, a: &str) -> String {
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
        Saved::Bytes(out) => text(&out, "word/document.xml"),
        Saved::Unchanged => panic!("la modifica non ha scritto niente"),
    }
}

/// Le posizioni dei pezzi, che devono esserci una volta sola e in quest'ordine.
fn in_ordine(xml: &str, pezzi: &[&str]) {
    let mut prima = 0;
    for pezzo in pezzi {
        assert_eq!(xml.matches(pezzo).count(), 1, "{pezzo}: {xml}");
        let qui = xml.find(pezzo).unwrap();
        assert!(qui >= prima, "{pezzo}: {xml}");
        prima = qui;
    }
}

#[test]
fn un_segnalibro_fra_due_righe_resta_intorno_alle_sue() {
    let (ab, cd, ef) = (
        riga(&[&cella("Alfa"), &cella("Beta")]),
        riga(&[&cella("Gamma"), &cella("Delta")]),
        riga(&[&cella("Epsilon"), &cella("Zeta")]),
    );
    let start = tabella(&[&ab, INIZIO, &cd, FINE, &ef]);
    let xml = cambia(&start, "Gamma", "Cambiata");
    in_ordine(
        &xml,
        &[
            "Beta",
            "w:bookmarkStart",
            "Cambiata",
            "Delta",
            "w:bookmarkEnd",
            "Epsilon",
        ],
    );
}

#[test]
fn un_segnalibro_fra_due_celle_o_in_fondo_alla_tabella_resta_nella_tabella() {
    let prima = riga(&[&cella("Alfa"), INIZIO, &cella("Beta")]);
    let seconda = riga(&[&cella("Gamma"), &cella("Delta")]);
    let xml = cambia(&tabella(&[&prima, &seconda, FINE]), "Beta", "Cambiata");
    in_ordine(
        &xml,
        &[
            "Alfa",
            "w:bookmarkStart",
            "Cambiata",
            "Delta",
            "w:bookmarkEnd",
            "</w:tbl>",
        ],
    );
}

#[test]
fn un_segnalibro_vuoto_fra_due_righe_resta_vuoto() {
    let prima = riga(&[&cella("Alfa"), &cella("Beta")]);
    let seconda = riga(&[&cella("Gamma"), &cella("Delta")]);
    let xml = cambia(
        &tabella(&[&prima, INIZIO, FINE, &seconda]),
        "Delta",
        "Cambiata",
    );
    in_ordine(&xml, &["Beta", "w:bookmarkStart", "w:bookmarkEnd", "Gamma"]);
}

#[test]
fn un_commento_su_righe_intere_resta_sulle_sue() {
    // Word apre l'intervallo fra le righe e lo chiude, col richiamo, nell'ultima
    // cella.
    let fine = r#"</w:t></w:r><w:commentRangeEnd w:id="0"/><w:r><w:rPr><w:rStyle w:val="CommentReference"/></w:rPr><w:commentReference w:id="0"/></w:r><w:r><w:t>"#;
    let prima = riga(&[&cella("Alfa"), &cella("Beta")]);
    let seconda = riga(&[&cella("Gamma"), &cella(&format!("Delta{fine}!"))]);
    let start = tabella(&[&prima, r#"<w:commentRangeStart w:id="0"/>"#, &seconda]);
    let xml = cambia(&start, "Gamma", "Cambiata");
    in_ordine(
        &xml,
        &[
            "Beta",
            "w:commentRangeStart",
            "Cambiata",
            "Delta",
            "w:commentRangeEnd",
            "w:commentReference",
        ],
    );
}

#[test]
fn un_segnalibro_su_un_blocco_di_celle_tiene_le_sue_colonne() {
    let prima = riga(&[&cella_con(COLONNE, "Alfa"), &cella("Beta")]);
    let seconda = riga(&[&cella("Gamma"), &cella("Delta")]);
    let start = tabella(&[&prima, &seconda, FINE]);
    let xml = cambia(&start, "Alfa", "Cambiata");
    in_ordine(
        &xml,
        &[r#" w:colFirst="0" w:colLast="1"/>"#, "Cambiata", "Delta"],
    );
}

#[test]
fn togliere_la_tabella_col_segnalibro_si_salva() {
    let prima = riga(&[&cella_con(COLONNE, "Alfa"), &cella("Beta")]);
    let start = tabella(&[&prima, FINE]);
    let opened = open(Codec::Docx, &start).unwrap();
    let mut p: serde_json::Value = serde_json::from_str(&opened.projection).unwrap();
    p["blocks"].as_array_mut().unwrap().remove(0);
    let Saved::Bytes(out) = save(Codec::Docx, &start, &p.to_string()).unwrap() else {
        panic!("la modifica non ha scritto niente")
    };
    let xml = text(&out, "word/document.xml");
    assert!(xml.contains("Dopo") && !xml.contains("Alfa"), "{xml}");
}

#[test]
fn un_a_capo_scritto_in_un_altro_modo_non_chiude_il_paragrafo() {
    for a_capo in [r#"<w:cr/>"#, r#"<w:br w:type="textWrapping"/>"#] {
        let start = docx(&format!(
            r#"<w:p><w:r><w:t>Alfa</w:t>{a_capo}<w:t>Beta</w:t></w:r></w:p>"#
        ));
        let xml = cambia(&start, "Beta", "Cambiata");
        in_ordine(&xml, &["Alfa", "<w:br/>", "Cambiata"]);
    }
}

#[test]
fn un_link_incollato_dal_web_tiene_la_finestra_in_cui_si_apre() {
    let start = docx(
        r#"<w:p><w:r><w:t>Vedi </w:t></w:r><w:hyperlink w:anchor="qui" w:tgtFrame="_blank" w:tooltip="Il sito" w:history="1"><w:r><w:t>la pagina</w:t></w:r></w:hyperlink><w:r><w:t>.</w:t></w:r></w:p>"#,
    );
    let xml = cambia(&start, "la pagina", "il sito");
    in_ordine(
        &xml,
        &["Vedi", "<w:hyperlink", r#"w:tgtFrame="_blank""#, "il sito"],
    );
    assert!(xml.contains(r#"w:tooltip="Il sito""#), "{xml}");
    // Scrivere altrove nel paragrafo non lo tocca.
    let xml = cambia(&start, "Vedi ", "Leggi ");
    assert_eq!(xml.matches(r#"w:tgtFrame="_blank""#).count(), 1, "{xml}");
}

#[test]
fn un_rimando_con_un_run_vuoto_non_chiude_il_paragrafo() {
    let campo = |tipo: &str| format!(r#"<w:r><w:fldChar w:fldCharType="{tipo}"/></w:r>"#);
    let start = docx(&format!(
        r#"<w:p><w:r><w:t xml:space="preserve">Vedi </w:t></w:r>{}<w:r><w:instrText xml:space="preserve"> REF _Ref1 \h </w:instrText></w:r><w:r><w:rPr><w:b/></w:rPr></w:r>{}<w:r><w:t>Figura 1</w:t></w:r>{}<w:r><w:t>.</w:t></w:r></w:p>"#,
        campo("begin"),
        campo("separate"),
        campo("end"),
    ));
    let xml = cambia(&start, "Vedi ", "Leggi ");
    in_ordine(
        &xml,
        &[
            "Leggi ",
            "begin",
            "REF _Ref1",
            "separate",
            "Figura 1",
            "end",
        ],
    );
}
