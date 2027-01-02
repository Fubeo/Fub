//! Le forme che i programmi diversi da Word scrivono per esteso, prima di tutti
//! Google Documenti: non chiudono i blocchi, e il resto del file resta com'era.

use crate::common::storie::{text, zip};
use fub_format_rich::{open, save, Codec, Saved};

const TIPI: &str = r#"<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>"#;
const RADICE: &str = r#"<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>"#;
const DEL_CORPO: &str = r#"<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>"#;
const W: &str = r#"xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main""#;

/// Il file con questi stili e questo corpo.
fn docx(stili: &str, corpo: &str) -> Vec<u8> {
    let documento = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document {W}><w:body>{corpo}<w:sectPr/></w:body></w:document>"#
    );
    let stili = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles {W}><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="normal"/></w:style>{stili}</w:styles>"#
    );
    let parti = [
        ("[Content_Types].xml", TIPI),
        ("_rels/.rels", RADICE),
        ("word/_rels/document.xml.rels", DEL_CORPO),
        ("word/document.xml", &documento),
        ("word/styles.xml", &stili),
    ];
    zip(&parti.map(|(nome, xml)| (nome.to_string(), xml.as_bytes().to_vec())))
}

const SFONDO: &str = r#"<w:shd w:fill="auto" w:val="clear"/>"#;

/// Un paragrafo come lo scrive Google Documenti.
fn paragrafo(testo: &str) -> String {
    format!(
        r#"<w:p><w:pPr><w:pBdr><w:top w:space="0" w:sz="0" w:val="none"/><w:bottom w:space="0" w:sz="0" w:val="none"/></w:pBdr>{SFONDO}<w:spacing w:line="331.2" w:lineRule="auto"/></w:pPr><w:r><w:rPr><w:b w:val="1"/>{SFONDO}<w:rtl w:val="0"/></w:rPr><w:t xml:space="preserve">{testo}</w:t></w:r><w:r><w:rPr><w:rtl w:val="0"/></w:rPr></w:r></w:p>"#
    )
}

fn tabella(testo: &str) -> String {
    let testo = paragrafo(testo);
    format!(
        r#"<w:tbl><w:tblPr><w:tblW w:w="9025.5" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid><w:gridCol w:w="9025.5"/><w:tblGridChange w:id="0"><w:tblGrid><w:gridCol w:w="9025.5"/></w:tblGrid></w:tblGridChange></w:tblGrid><w:tr><w:trPr><w:cantSplit w:val="0"/><w:tblHeader w:val="0"/></w:trPr><w:tc><w:tcPr>{SFONDO}</w:tcPr>{testo}</w:tc></w:tr></w:tbl>"#
    )
}

fn cambia(start: &[u8], da: &str, a: &str) -> String {
    let opened = open(Codec::Docx, start).unwrap();
    assert_eq!(opened.readonly, None);
    let wanted = opened.projection.replace(da, a);
    assert_ne!(wanted, opened.projection);
    match save(Codec::Docx, start, &wanted).expect("il salvataggio riesce") {
        Saved::Bytes(out) => text(&out, "word/document.xml"),
        Saved::Unchanged => panic!("la modifica non ha scritto niente"),
    }
}

#[test]
fn un_file_di_google_documenti_si_modifica() {
    let vuoto = "<w:p><w:r><w:rPr><w:b/></w:rPr></w:r></w:p>";
    let corpo = [
        &paragrafo("Primo"),
        vuoto,
        &tabella("Cella"),
        &paragrafo("Coda"),
    ]
    .map(String::from)
    .concat();
    let start = docx("", &corpo);
    let opened = open(Codec::Docx, &start).unwrap();
    assert!(!opened.projection.contains(r#""locked":true"#));

    let xml = cambia(&start, "Primo", "Nuovo");
    assert!(xml.contains("Nuovo") && xml.contains("<w:b/>"), "{xml}");
    // Il resto è scritto com'era, byte per byte.
    let resto = &corpo[paragrafo("Primo").len()..];
    assert!(xml.contains(resto), "{xml}");

    let xml = cambia(&start, "Cella", "Altra");
    assert!(xml.contains("Altra"), "{xml}");
    assert!(xml.contains(&paragrafo("Primo")), "{xml}");
}

#[test]
fn uno_sfondo_nessuno_che_ne_toglie_uno_chiude_ancora() {
    // Lo stile colora i paragrafi: riscrivere questo senza la sua negazione lo
    // colorerebbe.
    let stile = r#"<w:style w:type="paragraph" w:styleId="Giallo"><w:name w:val="Giallo"/><w:pPr><w:shd w:val="clear" w:fill="FFEE00"/></w:pPr></w:style>"#;
    let nota = format!(
        r#"<w:p><w:pPr><w:pStyle w:val="Giallo"/>{SFONDO}</w:pPr><w:r><w:t>Nota</w:t></w:r></w:p>"#
    );
    let start = docx(stile, &nota);
    let opened = open(Codec::Docx, &start).unwrap();
    let wanted = opened.projection.replace("Nota", "Altra");
    assert_ne!(wanted, opened.projection);
    assert!(save(Codec::Docx, &start, &wanted).is_err());
}

/// Google Documenti scrive le larghezze a mezzi twip. Quale mezzo twip superi
/// la tolleranza dipende da come lo arrotonda un `f32`: se ne provano tanti,
/// fino alla larghezza più grande che il lettore accetta.
#[test]
fn una_tabella_larga_un_mezzo_twip_si_modifica() {
    for twip in (500..288_000).step_by(4_999) {
        let tabella = tabella("Cella").replace("9025.5", &format!("{twip}.5"));
        let start = docx(
            "",
            &[paragrafo("Primo"), tabella, paragrafo("Coda")].concat(),
        );
        assert_eq!(
            open(Codec::Docx, &start).unwrap().readonly,
            None,
            "{twip}.5"
        );
    }
}
