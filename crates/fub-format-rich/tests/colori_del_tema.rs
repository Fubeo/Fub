//! I colori presi dal tema nel testo, nella sottolineatura, negli sfondi e nei bordi: un
//! paragrafo o una cella che li ha si cambia come gli altri, e il salvataggio
//! tiene il legame con il tema. Se ne va solo scegliendo un altro colore.

use std::io::Write;

use fub_format_rich::{open, save, Codec, Saved};
use serde_json::Value;

const W: &str = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

// I colori fissi accanto a quelli del tema sono quelli che scrive Word, anche
// quando il suo arrotondamento differisce dal nostro di un'unità.
const TESTO: &str = r#"<w:color w:val="2F5496" w:themeColor="accent1" w:themeShade="BF"/>"#;
const SOTTO: &str = r#"<w:u w:val="single" w:color="ED7D31" w:themeColor="accent2"/>"#;
const SFONDO_TESTO: &str = r#"<w:shd w:val="clear" w:color="auto" w:fill="FFF2CC" w:themeFill="accent4" w:themeFillTint="33"/>"#;
const SFONDO_PARAGRAFO: &str = r#"<w:shd w:val="clear" w:color="auto" w:fill="D9E2F3" w:themeFill="accent1" w:themeFillTint="33"/>"#;
const SFONDO_CELLA: &str =
    r#"<w:shd w:val="clear" w:color="auto" w:fill="E7E6E6" w:themeFill="background2"/>"#;
const BORDO_TESTO: &str =
    r#"<w:bdr w:val="single" w:sz="4" w:space="0" w:color="4472C4" w:themeColor="accent1"/>"#;
const BORDO_PARAGRAFO: &str = r#"<w:pBdr><w:bottom w:val="single" w:sz="8" w:space="4" w:color="4472C4" w:themeColor="accent1"/></w:pBdr>"#;
const BORDO_TABELLA: &str = r#"w:val="single" w:sz="4" w:space="0" w:color="8EAADB" w:themeColor="accent1" w:themeTint="99""#;
const BORDO_CELLA: &str =
    r#"<w:bottom w:val="single" w:sz="12" w:space="0" w:color="ED7D31" w:themeColor="accent2"/>"#;

fn docx() -> Vec<u8> {
    let body = format!(
        r#"<w:p><w:pPr>{BORDO_PARAGRAFO}{SFONDO_PARAGRAFO}</w:pPr><w:r><w:rPr>{TESTO}{SOTTO}{BORDO_TESTO}{SFONDO_TESTO}</w:rPr><w:t>Testo a tema</w:t></w:r></w:p><w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblCellSpacing w:w="15" w:type="dxa"/><w:jc w:val="center"/><w:tblBorders><w:top {BORDO_TABELLA}/><w:insideH {BORDO_TABELLA}/></w:tblBorders></w:tblPr><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:trPr><w:tblCellSpacing w:w="15" w:type="dxa"/><w:jc w:val="center"/></w:trPr><w:tc><w:tcPr><w:tcW w:w="4000" w:type="dxa"/><w:tcBorders>{BORDO_CELLA}</w:tcBorders>{SFONDO_CELLA}</w:tcPr><w:p><w:r><w:t>In cella</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p><w:r><w:t>Fine</w:t></w:r></w:p><w:sectPr/>"#
    );
    let theme = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Office"><a:themeElements><a:clrScheme name="Office"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2><a:accent1><a:srgbClr val="4472C4"/></a:accent1><a:accent2><a:srgbClr val="ED7D31"/></a:accent2><a:accent3><a:srgbClr val="A5A5A5"/></a:accent3><a:accent4><a:srgbClr val="FFC000"/></a:accent4><a:accent5><a:srgbClr val="5B9BD5"/></a:accent5><a:accent6><a:srgbClr val="70AD47"/></a:accent6><a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink></a:clrScheme><a:fontScheme name="Office"><a:majorFont><a:latin typeface="Calibri Light"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="Office"><a:fillStyleLst/><a:lnStyleLst/><a:effectStyleLst/><a:bgFillStyleLst/></a:fmtScheme></a:themeElements></a:theme>"#;
    let entries = [
        ("[Content_Types].xml", r#"<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/></Types>"#.to_string()),
        ("_rels/.rels", r#"<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>"#.to_string()),
        ("word/_rels/document.xml.rels", r#"<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId8" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/></Relationships>"#.to_string()),
        ("word/theme/theme1.xml", theme.to_string()),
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

/// Il tratto di testo `text`, ovunque sia nella proiezione.
fn run<'a>(v: &'a mut Value, text: &str) -> Option<&'a mut Value> {
    if v["t"] == "text" && v["x"] == text {
        return Some(v);
    }
    match v {
        Value::Array(a) => a.iter_mut().find_map(|v| run(v, text)),
        Value::Object(o) => o.values_mut().find_map(|v| run(v, text)),
        _ => None,
    }
}

/// Il documento salvato dopo `change` sul tratto `text`.
fn after(text: &str, change: impl FnOnce(&mut Value)) -> String {
    let start = docx();
    let opened = open(Codec::Docx, &start).unwrap();
    let mut p: Value = serde_json::from_str(&opened.projection).unwrap();
    change(run(&mut p, text).unwrap_or_else(|| panic!("manca il tratto {text}")));
    let out = match save(Codec::Docx, &start, &p.to_string()).expect("il salvataggio riesce") {
        Saved::Bytes(out) => out,
        Saved::Unchanged => panic!("la modifica non ha scritto niente"),
    };
    assert_eq!(open(Codec::Docx, &out).unwrap().readonly, None);
    let mut xml = String::new();
    std::io::Read::read_to_string(
        &mut zip::ZipArchive::new(std::io::Cursor::new(out))
            .unwrap()
            .by_name("word/document.xml")
            .unwrap(),
        &mut xml,
    )
    .unwrap();
    xml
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
fn scrivere_nel_testo_ne_tiene_i_colori_del_tema() {
    let xml = after("Testo a tema", |r| r["x"] = "Testo cambiato".into());
    assert!(xml.contains("Testo cambiato"), "{xml}");
    for part in [
        TESTO,
        SOTTO,
        SFONDO_TESTO,
        SFONDO_PARAGRAFO,
        SFONDO_CELLA,
        BORDO_TESTO,
        BORDO_PARAGRAFO,
        BORDO_CELLA,
    ] {
        assert_eq!(xml.matches(part).count(), 1, "manca {part} in {xml}");
    }
}

#[test]
fn scrivere_nella_cella_ne_tiene_lo_sfondo_del_tema() {
    let xml = after("In cella", |r| r["x"] = "Cambiata".into());
    assert!(xml.contains("Cambiata"), "{xml}");
    assert_eq!(xml.matches(SFONDO_CELLA).count(), 1, "{xml}");
}

#[test]
fn un_altro_colore_non_segue_piu_il_tema() {
    let xml = after("Testo a tema", |r| r["f"]["color"] = "#FF0000".into());
    assert!(xml.contains(r#"<w:color w:val="FF0000"/>"#), "{xml}");
    assert!(!xml.contains("w:themeShade"), "{xml}");
    assert_eq!(xml.matches(SFONDO_PARAGRAFO).count(), 1, "{xml}");
}

/// Word scrive l'allineamento e lo spazio fra le celle sulla tabella e su ogni
/// sua riga: scrivendo in una cella restano, con i bordi del tema.
#[test]
fn scrivere_nella_cella_tiene_bordi_allineamento_e_spazi() {
    let xml = after("In cella", |r| r["x"] = "Cambiata".into());
    assert_eq!(xml.matches(BORDO_TABELLA).count(), 2, "{xml}");
    assert_eq!(xml.matches(BORDO_CELLA).count(), 1, "{xml}");
    for part in [
        r#"<w:tblCellSpacing w:w="15" w:type="dxa"/>"#,
        r#"<w:jc w:val="center"/>"#,
    ] {
        assert_eq!(xml.matches(part).count(), 2, "manca {part} in {xml}");
    }
}
