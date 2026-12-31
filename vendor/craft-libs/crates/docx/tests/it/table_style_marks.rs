//! The table style parts Word marks rows, cells and paragraphs with (`w:cnfStyle`, ECMA-376 Part 1
//! §17.3.1.8, §17.4.7-8) and the font hint of a run (`w:rFonts w:hint`, §17.3.2.26): written back
//! as read while they hold, corrected where an edit moved the text, dropped outside tables.
//! Fixtures are hand-written from the spec.

use std::io::{Read, Write};

use craft_wordmodel::Block;

const LOOK: &str = r#"<w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="1" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/>"#;

fn docx(body: &str) -> Vec<u8> {
    let root = r#"<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>"#;
    let doc = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>{body}</w:body></w:document>"#
    );
    let mut zw = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    for (name, bytes) in [("_rels/.rels", root.as_bytes()), ("word/document.xml", doc.as_bytes())] {
        zw.start_file(name, zip::write::SimpleFileOptions::default()).unwrap();
        zw.write_all(bytes).unwrap();
    }
    zw.finish().unwrap().into_inner()
}

fn document_xml(bytes: &[u8]) -> String {
    let mut z = zip::ZipArchive::new(std::io::Cursor::new(bytes)).unwrap();
    let mut s = String::new();
    z.by_name("word/document.xml").unwrap().read_to_string(&mut s).unwrap();
    s
}

/// The mark as Word writes it: the digits and the twelve attributes.
fn mark(val: &str) -> String {
    let names = [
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
    let attrs: String = names.iter().zip(val.chars()).map(|(n, d)| format!(r#" w:{n}="{d}""#)).collect();
    format!(r#"<w:cnfStyle w:val="{val}"{attrs}/>"#)
}

/// A row of two cells, marked as Word marks it.
fn row(tr: &str, first: &str, text: &str) -> String {
    let (tr, first) = (mark(tr), mark(first));
    format!(
        r#"<w:tr><w:trPr>{tr}</w:trPr><w:tc><w:tcPr>{first}<w:tcW w:w="2000" w:type="dxa"/></w:tcPr><w:p><w:r><w:t>{text}1</w:t></w:r></w:p></w:tc><w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr><w:p><w:pPr>{tr}</w:pPr><w:r><w:t>{text}2</w:t></w:r></w:p></w:tc></w:tr>"#
    )
}

const HEAD: &str = "100000000000";
const ODD: &str = "000000100000";
const EVEN: &str = "000000010000";

fn table() -> String {
    format!(
        r#"<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/>{LOOK}</w:tblPr><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid>{}{}{}</w:tbl><w:p/>"#,
        row(HEAD, "001000000100", "H"),
        row(ODD, "001000000000", "A"),
        row(EVEN, "001000000000", "B"),
    )
}

fn count(xml: &str, val: &str) -> usize {
    xml.matches(&mark(val)).count()
}

#[test]
fn marks_are_written_back_as_read() {
    let d = craft_docx::read(&docx(&table())).unwrap();
    let xml = document_xml(&craft_docx::write(&d).unwrap());
    for (val, times) in [(HEAD, 2), (ODD, 2), (EVEN, 2), ("001000000100", 1), ("001000000000", 2)] {
        assert_eq!(count(&xml, val), times, "{val}: {xml}");
    }
    assert_eq!(xml.matches("<w:cnfStyle").count(), 9, "{xml}");
    assert!(xml.contains(&format!("<w:trPr>{}</w:trPr>", mark(HEAD))), "{xml}");
    assert!(xml.contains(&format!("<w:tcPr>{}<w:tcW", mark("001000000100"))), "{xml}");
}

#[test]
fn a_row_moved_to_another_band_is_marked_for_it() {
    let mut d = craft_docx::read(&docx(&table())).unwrap();
    let Some(Block::Table(t)) = d.body.first_mut().map(std::sync::Arc::make_mut) else { panic!("a table first") };
    t.rows.remove(1);
    let xml = document_xml(&craft_docx::write(&d).unwrap());
    assert_eq!((count(&xml, HEAD), count(&xml, ODD), count(&xml, EVEN)), (2, 2, 0), "{xml}");
    assert_eq!(count(&xml, "001000000000"), 1, "a mark that still holds stays: {xml}");

    let mut d = craft_docx::read(&docx(&table())).unwrap();
    let Some(Block::Table(t)) = d.body.first_mut().map(std::sync::Arc::make_mut) else { panic!("a table first") };
    t.rows.remove(0);
    let xml = document_xml(&craft_docx::write(&d).unwrap());
    assert_eq!((count(&xml, HEAD), count(&xml, ODD), count(&xml, EVEN)), (2, 2, 0), "the new first row is the header: {xml}");
}

#[test]
fn a_paragraph_out_of_the_table_has_no_mark() {
    let mut d = craft_docx::read(&docx(&table())).unwrap();
    let p = match d.body.first().map(|b| &**b) {
        Some(Block::Table(t)) => t.rows[1].cells[1].blocks[0].clone(),
        _ => panic!("a table first"),
    };
    d.body.insert(1, p);
    let xml = document_xml(&craft_docx::write(&d).unwrap());
    let (_, after) = xml.split_once("</w:tbl>").unwrap();
    assert!(after.contains("A2") && !after.contains("cnfStyle"), "{after}");
}

#[test]
fn each_form_is_kept_and_a_contradictory_one_is_not() {
    let cell = |cnf: &str| {
        format!(
            r#"<w:tbl><w:tblPr>{LOOK}</w:tblPr><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr><w:p><w:pPr>{cnf}</w:pPr></w:p></w:tc></w:tr></w:tbl><w:p/>"#
        )
    };
    let only_attrs = mark(HEAD).replace(&format!(r#" w:val="{HEAD}""#), "");
    for kept in [format!(r#"<w:cnfStyle w:val="{HEAD}"/>"#), only_attrs, mark("000000000000")] {
        let d = craft_docx::read(&docx(&cell(&kept))).unwrap();
        let xml = document_xml(&craft_docx::write(&d).unwrap());
        assert!(xml.contains(&kept), "{kept}: {xml}");
    }
    let wrong = mark(HEAD).replace(r#"w:firstRow="1""#, r#"w:firstRow="0""#);
    for dropped in [wrong.as_str(), r#"<w:cnfStyle w:firstRow="1"/>"#, r#"<w:cnfStyle w:val="0012"/>"#, "<w:cnfStyle/>"] {
        let d = craft_docx::read(&docx(&cell(dropped))).unwrap();
        let xml = document_xml(&craft_docx::write(&d).unwrap());
        assert!(!xml.contains("cnfStyle"), "{dropped}: {xml}");
    }
}

#[test]
fn a_font_hint_is_written_back_as_read() {
    let run = |hint: &str| format!(r#"<w:p><w:r><w:rPr><w:rFonts w:hint="{hint}"/></w:rPr><w:t>x</w:t></w:r></w:p>"#);
    let body = [run("eastAsia"), run("cs"), run("default"), run("sideways")].concat();
    let d = craft_docx::read(&docx(&body)).unwrap();
    let xml = document_xml(&craft_docx::write(&d).unwrap());
    for hint in ["eastAsia", "cs", "default"] {
        assert_eq!(xml.matches(&format!(r#"<w:rFonts w:hint="{hint}"/>"#)).count(), 1, "{hint}: {xml}");
    }
    assert_eq!(xml.matches("w:hint").count(), 3, "{xml}");
}
