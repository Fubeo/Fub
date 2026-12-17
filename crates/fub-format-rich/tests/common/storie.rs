//! Un `.docx` scritto a mano con un'intestazione, un piè di pagina, una nota,
//! un commento con una risposta e gli stili, e il pacchetto che l'editor dei
//! documenti ne scriverebbe dopo una modifica. I byte del file non sono
//! quelli che WordCraft scrive: un innesto, che li tiene, si distingue da una
//! scrittura intera.

#![allow(dead_code)]

use std::collections::{BTreeMap, BTreeSet};
use std::io::{Cursor, Read, Write};

use wordcraft_doc::{para_block, Blocks, CharProps, Document, Paragraph, PartKind};

const NS: &str = r#"xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" xmlns:w15="http://schemas.microsoft.com/office/word/2012/wordml""#;

const REL: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const TYPE: &str = "application/vnd.openxmlformats-officedocument.wordprocessingml";

/// Le parti di storia del file: nome, tipo di contenuto, tipo della relazione.
const STORIES: &[(&str, &str, &str)] = &[
    ("header1.xml", "header+xml", "header"),
    ("footer1.xml", "footer+xml", "footer"),
    ("footnotes.xml", "footnotes+xml", "footnotes"),
    ("comments.xml", "comments+xml", "comments"),
    (
        "commentsExtended.xml",
        "commentsExtended+xml",
        "commentsExtended",
    ),
    ("styles.xml", "styles+xml", "styles"),
    ("settings.xml", "settings+xml", "settings"),
];

/// Il paragrafo con il commento e la sua risposta.
pub const COMMENTED: &str = r#"<w:p w14:paraId="00000011"><w:commentRangeStart w:id="0"/><w:commentRangeStart w:id="1"/><w:r><w:t>Commentato</w:t></w:r><w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r><w:commentRangeEnd w:id="1"/><w:r><w:commentReference w:id="1"/></w:r></w:p>"#;

/// Il paragrafo con la nota.
pub const NOTED: &str = r#"<w:p w14:paraId="00000012"><w:r><w:t>Con nota</w:t></w:r><w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference w:id="1"/></w:r></w:p>"#;

/// L'ultima sezione, con l'intestazione e il piè di pagina.
pub const SECTION: &str = r#"<w:sectPr><w:headerReference w:type="default" r:id="rIdH1"/><w:footerReference w:type="default" r:id="rIdF1"/><w:pgSz w:w="11906" w:h="16838"/></w:sectPr>"#;

/// Il corpo di partenza.
pub fn body() -> String {
    format!(
        r#"<w:p w14:paraId="00000010"><w:r><w:t>Primo paragrafo</w:t></w:r></w:p>{COMMENTED}{NOTED}"#
    )
}

/// L'intestazione di partenza.
pub const HEADER: &str = r#"<w:p w14:paraId="00000020"><w:r><w:t>Intestazione</w:t></w:r></w:p>"#;

/// Il file, con questo corpo (senza l'ultima sezione) e questa intestazione.
pub fn file(body: &str, header: &str) -> Vec<u8> {
    let mut types = String::from(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>"#,
    );
    types.push_str(&format!(
        r#"<Override PartName="/word/document.xml" ContentType="{TYPE}.document.main+xml"/>"#
    ));
    let mut rels = String::from(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">"#,
    );
    let ids = ["rIdH1", "rIdF1", "rIdN", "rIdC", "rIdCx", "rIdS", "rIdSet"];
    for ((name, content_type, rel), id) in STORIES.iter().zip(ids) {
        types.push_str(&format!(
            r#"<Override PartName="/word/{name}" ContentType="{TYPE}.{content_type}"/>"#
        ));
        let rel = match *rel {
            "commentsExtended" => {
                "http://schemas.microsoft.com/office/2011/relationships/commentsExtended"
                    .to_string()
            }
            rel => format!("{REL}/{rel}"),
        };
        rels.push_str(&format!(
            r#"<Relationship Id="{id}" Type="{rel}" Target="{name}"/>"#
        ));
    }
    types.push_str("</Types>");
    rels.push_str("</Relationships>");
    let document = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document {NS}><w:body>{body}{SECTION}</w:body></w:document>"#
    );
    let parts = [
        format!(r#"<w:hdr {NS}>{header}</w:hdr>"#),
        format!(
            r#"<w:ftr {NS}><w:p w14:paraId="00000030"><w:r><w:t>Piè di pagina</w:t></w:r></w:p></w:ftr>"#
        ),
        format!(
            r#"<w:footnotes {NS}><w:footnote w:type="separator" w:id="-1"><w:p w14:paraId="00000040"><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:type="continuationSeparator" w:id="0"><w:p w14:paraId="00000041"><w:r><w:continuationSeparator/></w:r></w:p></w:footnote><w:footnote w:id="1"><w:p w14:paraId="00000042"><w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteRef/></w:r><w:r><w:t xml:space="preserve"> Una nota</w:t></w:r></w:p></w:footnote></w:footnotes>"#
        ),
        format!(
            r#"<w:comments {NS}><w:comment w:id="0" w:author="Ada" w:date="2026-01-01T00:00:00Z" w:initials="A"><w:p w14:paraId="00000050"><w:r><w:t>Un commento</w:t></w:r></w:p></w:comment><w:comment w:id="1" w:author="Bea" w:date="2026-01-02T00:00:00Z" w:initials="B"><w:p w14:paraId="00000051"><w:r><w:t>Una risposta</w:t></w:r></w:p></w:comment></w:comments>"#
        ),
        format!(
            r#"<w15:commentsEx {NS}><w15:commentEx w15:paraId="00000050" w15:done="0"/><w15:commentEx w15:paraId="00000051" w15:paraIdParent="00000050" w15:done="0"/></w15:commentsEx>"#
        ),
        format!(
            r#"<w:styles {NS}><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style></w:styles>"#
        ),
        format!(
            r#"<w:settings {NS}><w:footnotePr><w:footnote w:id="-1"/><w:footnote w:id="0"/></w:footnotePr></w:settings>"#
        ),
    ];
    let mut entries: Vec<(String, Vec<u8>)> = vec![
        ("[Content_Types].xml".into(), types.into_bytes()),
        (
            "_rels/.rels".into(),
            br#"<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>"#.to_vec(),
        ),
        ("word/document.xml".into(), document.into_bytes()),
        ("word/_rels/document.xml.rels".into(), rels.into_bytes()),
    ];
    for ((name, _, _), xml) in STORIES.iter().zip(parts) {
        entries.push((format!("word/{name}"), xml.into_bytes()));
    }
    zip(&entries)
}

/// Il file di partenza.
pub fn original() -> Vec<u8> {
    file(&body(), HEADER)
}

pub fn zip(entries: &[(String, Vec<u8>)]) -> Vec<u8> {
    let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
    for (name, bytes) in entries {
        zip.start_file(name.as_str(), zip::write::SimpleFileOptions::default())
            .unwrap();
        zip.write_all(bytes).unwrap();
    }
    zip.finish().unwrap().into_inner()
}

/// Le voci dello zip, per nome.
pub fn entries(bytes: &[u8]) -> BTreeMap<String, Vec<u8>> {
    let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).unwrap();
    let mut out = BTreeMap::new();
    for i in 0..zip.len() {
        let mut entry = zip.by_index(i).unwrap();
        let mut data = Vec::new();
        entry.read_to_end(&mut data).unwrap();
        out.insert(entry.name().unwrap().into_owned(), data);
    }
    out
}

/// Le voci cambiate, aggiunte o tolte fra due pacchetti.
pub fn changed(before: &[u8], after: &[u8]) -> BTreeSet<String> {
    let (before, after) = (entries(before), entries(after));
    before
        .keys()
        .chain(after.keys())
        .filter(|name| before.get(*name) != after.get(*name))
        .cloned()
        .collect()
}

/// Il testo di una voce.
pub fn text(bytes: &[u8], name: &str) -> String {
    String::from_utf8(entries(bytes).remove(name).unwrap_or_default()).unwrap()
}

/// Il pacchetto che l'editor dei documenti scrive per il file dopo `edit`:
/// lo legge con WordCraft, lo cambia e lo riscrive, come il worker.
pub fn worker(file: &[u8], edit: impl FnOnce(&mut Document)) -> Vec<u8> {
    let mut document = wordcraft_docx::read(file).unwrap();
    edit(&mut document);
    wordcraft_docx::write(&document).unwrap()
}

/// Un paragrafo col testo `text`, come blocchi di una storia.
pub fn blocks(text: &str) -> Blocks {
    vec![para_block(Paragraph::with_text(text, CharProps::default()))]
}

/// La prima storia di un genere.
pub fn story(document: &mut Document, kind: PartKind) -> &mut Blocks {
    &mut document
        .parts
        .values_mut()
        .find(|part| part.kind == kind)
        .unwrap()
        .blocks
}
