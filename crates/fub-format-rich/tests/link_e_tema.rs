//! I posti del tema nei caratteri, il suggerimento e la cronologia di un link:
//! un paragrafo che li ha si cambia come gli altri, e il salvataggio li tiene.
//! Se ne vanno solo con ciò a cui appartengono: i posti del tema quando si
//! sceglie un altro carattere, il suggerimento quando si toglie il link.

use std::io::Write;

use fub_format_rich::{open, save, Codec, Saved};
use serde_json::Value;

const W: &str = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

fn docx() -> Vec<u8> {
    let body = r#"<w:p><w:r><w:rPr><w:rFonts w:ascii="Calibri" w:asciiTheme="minorHAnsi" w:hAnsi="Calibri" w:hAnsiTheme="minorHAnsi"/></w:rPr><w:t>Testo a tema</w:t></w:r></w:p><w:p><w:r><w:t>Prima </w:t></w:r><w:hyperlink r:id="rId9" w:tooltip="Vai al sito"><w:r><w:t>il link</w:t></w:r></w:hyperlink></w:p><w:p><w:hyperlink r:id="rId9"><w:r><w:t>senza cronologia</w:t></w:r></w:hyperlink></w:p><w:sectPr/>"#;
    let theme = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Office"><a:themeElements><a:clrScheme name="Office"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2><a:accent1><a:srgbClr val="4472C4"/></a:accent1><a:accent2><a:srgbClr val="ED7D31"/></a:accent2><a:accent3><a:srgbClr val="A5A5A5"/></a:accent3><a:accent4><a:srgbClr val="FFC000"/></a:accent4><a:accent5><a:srgbClr val="5B9BD5"/></a:accent5><a:accent6><a:srgbClr val="70AD47"/></a:accent6><a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink></a:clrScheme><a:fontScheme name="Office"><a:majorFont><a:latin typeface="Calibri Light"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="Office"><a:fillStyleLst/><a:lnStyleLst/><a:effectStyleLst/><a:bgFillStyleLst/></a:fmtScheme></a:themeElements></a:theme>"#;
    let entries = [
        ("[Content_Types].xml", r#"<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/></Types>"#.to_string()),
        ("_rels/.rels", r#"<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>"#.to_string()),
        ("word/_rels/document.xml.rels", r#"<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.invalid/" TargetMode="External"/><Relationship Id="rId8" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/></Relationships>"#.to_string()),
        ("word/theme/theme1.xml", theme.to_string()),
        ("word/document.xml", format!(r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="{W}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>{body}</w:body></w:document>"#)),
    ];
    let mut zip = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    for (name, xml) in entries {
        zip.start_file(name, zip::write::SimpleFileOptions::default())
            .unwrap();
        zip.write_all(xml.as_bytes()).unwrap();
    }
    zip.finish().unwrap().into_inner()
}

/// Ogni tratto di testo della proiezione, con la sua posizione.
fn texts(p: &mut Value) -> Vec<&mut Value> {
    let mut out = Vec::new();
    for block in p["blocks"].as_array_mut().unwrap() {
        if let Some(c) = block["c"].as_array_mut() {
            out.extend(c.iter_mut().filter(|i| i["t"] == "text"));
        }
    }
    out
}

fn saved(start: &[u8], projection: &Value) -> Vec<u8> {
    match save(Codec::Docx, start, &projection.to_string()).expect("il salvataggio riesce") {
        Saved::Bytes(out) => out,
        Saved::Unchanged => panic!("la modifica non ha scritto niente"),
    }
}

fn locked(p: &Value) -> Vec<bool> {
    p["blocks"]
        .as_array()
        .unwrap()
        .iter()
        .map(|b| b["locked"] == true)
        .collect()
}

fn document_xml(bytes: &[u8]) -> String {
    let mut xml = String::new();
    std::io::Read::read_to_string(
        &mut zip::ZipArchive::new(std::io::Cursor::new(bytes))
            .unwrap()
            .by_name("word/document.xml")
            .unwrap(),
        &mut xml,
    )
    .unwrap();
    xml
}

/// La proiezione di partenza e quella salvata dopo `change` sul tratto `text`.
fn after(text: &str, change: impl FnOnce(&mut Value)) -> String {
    let start = docx();
    let opened = open(Codec::Docx, &start).unwrap();
    let mut p: Value = serde_json::from_str(&opened.projection).unwrap();
    let run = texts(&mut p)
        .into_iter()
        .find(|t| t["x"] == text)
        .unwrap_or_else(|| panic!("manca il tratto {text}"));
    change(run);
    let out = saved(&start, &p);
    assert_eq!(open(Codec::Docx, &out).unwrap().readonly, None);
    document_xml(&out)
}

#[test]
fn nessun_paragrafo_resta_chiuso() {
    let opened = open(Codec::Docx, &docx()).unwrap();
    assert_eq!(opened.readonly, None);
    let p: Value = serde_json::from_str(&opened.projection).unwrap();
    assert_eq!(locked(&p), [false; 3], "{}", opened.projection);
}

#[test]
fn scrivere_nel_testo_a_tema_ne_tiene_i_posti() {
    let xml = after("Testo a tema", |run| run["x"] = "Testo cambiato".into());
    assert!(xml.contains("Testo cambiato"), "{xml}");
    assert!(xml.contains(r#"w:asciiTheme="minorHAnsi""#), "{xml}");
    assert!(xml.contains(r#"w:hAnsiTheme="minorHAnsi""#), "{xml}");
    assert!(xml.contains(r#"w:tooltip="Vai al sito""#), "{xml}");
}

#[test]
fn un_altro_carattere_toglie_i_posti_del_tema() {
    let xml = after("Testo a tema", |run| {
        run["f"] = serde_json::json!({"font": "Georgia"})
    });
    assert!(xml.contains(r#"w:ascii="Georgia""#), "{xml}");
    assert!(!xml.contains("asciiTheme"), "{xml}");
    assert!(!xml.contains("hAnsiTheme"), "{xml}");
}

#[test]
fn scrivere_nel_link_ne_tiene_il_suggerimento() {
    let xml = after("il link", |run| run["x"] = "il sito".into());
    assert!(xml.contains("il sito"), "{xml}");
    assert_eq!(
        xml.matches(r#"w:tooltip="Vai al sito""#).count(),
        1,
        "{xml}"
    );
    // Nel file la cronologia non c'era: non nasce salvando.
    assert!(!xml.contains("w:history"), "{xml}");
}

#[test]
fn un_altro_indirizzo_tiene_il_suggerimento_come_in_word() {
    let xml = after("il link", |run| {
        run["href"] = "https://altro.invalid/".into()
    });
    assert_eq!(
        xml.matches(r#"w:tooltip="Vai al sito""#).count(),
        1,
        "{xml}"
    );
}

#[test]
fn togliere_il_link_toglie_il_suggerimento() {
    let xml = after("il link", |run| {
        run.as_object_mut().unwrap().remove("href");
    });
    assert!(xml.contains("il link"), "{xml}");
    assert!(!xml.contains("w:tooltip"), "{xml}");
    assert_eq!(xml.matches("<w:hyperlink").count(), 1, "{xml}");
}
