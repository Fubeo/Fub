//! Le proprietà che WordCraft 0.21 legge in più (i posti del tema nei
//! caratteri, il suggerimento e la cronologia di un link) non devono fermare il
//! salvataggio quando il tratto le perde: cambiando carattere, o togliendo il
//! link, il `.docx` non le scrive più e la rilettura deve dare lo stesso.

use std::io::Write;

use fub_format_rich::{open, save, Codec, Saved};
use serde_json::Value;

const W: &str = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

fn docx() -> Vec<u8> {
    let body = format!(
        r#"<w:p><w:r><w:rPr><w:rFonts w:ascii="Calibri" w:asciiTheme="minorHAnsi" w:hAnsi="Calibri" w:hAnsiTheme="minorHAnsi"/></w:rPr><w:t>Testo a tema</w:t></w:r></w:p><w:p><w:r><w:t>Prima </w:t></w:r><w:hyperlink r:id="rId9" w:tooltip="Vai al sito"><w:r><w:t>il link</w:t></w:r></w:hyperlink></w:p><w:p><w:hyperlink r:id="rId9"><w:r><w:t>senza cronologia</w:t></w:r></w:hyperlink></w:p><w:sectPr/>"#
    );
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

#[test]
fn cambiare_carattere_a_un_tratto_a_tema_si_salva() {
    let start = docx();
    let opened = open(Codec::Docx, &start).unwrap();
    assert_eq!(opened.readonly, None);
    for font in [Some("Georgia"), None] {
        let mut p: Value = serde_json::from_str(&opened.projection).unwrap();
        let run = texts(&mut p)
            .into_iter()
            .find(|t| t["x"] == "Testo a tema")
            .unwrap();
        match font {
            Some(f) => run["f"]["font"] = Value::from(f),
            // Il carattere del paragrafo: il tratto non ne nomina uno.
            None => run["f"] = serde_json::json!({ "size": 30 }),
        }
        let out = saved(&start, &p);
        let again = open(Codec::Docx, &out).unwrap().projection;
        assert!(again.contains("Testo a tema"), "{again}");
    }
}

#[test]
fn togliere_un_link_col_suggerimento_o_senza_cronologia_si_salva() {
    let start = docx();
    let opened = open(Codec::Docx, &start).unwrap();
    let mut p: Value = serde_json::from_str(&opened.projection).unwrap();
    let mut tolti = 0;
    for run in texts(&mut p) {
        if run.get("href").is_some() {
            run.as_object_mut().unwrap().remove("href");
            tolti += 1;
        }
    }
    assert_eq!(tolti, 2, "i due link del file");
    let out = saved(&start, &p);
    let again = open(Codec::Docx, &out).unwrap().projection;
    assert!(!again.contains("\"href\""), "{again}");
}

#[test]
fn cambiare_l_indirizzo_di_un_link_toglie_il_suggerimento_di_prima() {
    let start = docx();
    let opened = open(Codec::Docx, &start).unwrap();
    let mut p: Value = serde_json::from_str(&opened.projection).unwrap();
    let run = texts(&mut p)
        .into_iter()
        .find(|t| t["x"] == "il link")
        .unwrap();
    run["href"] = Value::from("https://altro.invalid/");
    let out = saved(&start, &p);
    let mut xml = String::new();
    std::io::Read::read_to_string(
        &mut zip::ZipArchive::new(std::io::Cursor::new(&out))
            .unwrap()
            .by_name("word/document.xml")
            .unwrap(),
        &mut xml,
    )
    .unwrap();
    assert!(!xml.contains("Vai al sito"), "{xml}");
}
