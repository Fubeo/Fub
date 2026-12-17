//! Il pacchetto `.docx` dei documenti del banco, scritto a mano come lo
//! scriverebbe Word: le parti, i tipi di contenuto, le relazioni, gli stili,
//! le numerazioni, le proprietà. Lo zip non comprime (`Stored`) e ha la data
//! fissa dello zip, così i byte dipendono solo da ciò che si scrive qui, e non
//! dal compressore della versione di turno.

use std::io::Write;

/// I namespace del corpo, delle storie e delle parti di commenti.
pub const NS: &str = concat!(
    r#"xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" "#,
    r#"xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" "#,
    r#"xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" "#,
    r#"xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" "#,
    r#"xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" "#,
    r#"xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" "#,
    r#"xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" "#,
    r#"xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" "#,
    r#"xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" "#,
    r#"xmlns:w15="http://schemas.microsoft.com/office/word/2012/wordml" "#,
    r#"mc:Ignorable="w14 w15""#
);

const DECL: &str = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>"#;
const REL: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const WML: &str = "application/vnd.openxmlformats-officedocument.wordprocessingml";

/// Un commento: chi, quando, il testo; `parent` è l'id del commento a cui
/// risponde. Il paragrafo di ciascuno ha `paraId` `0C0000{id+1:02}`.
pub struct Comment {
    pub id: u32,
    pub author: &'static str,
    pub initials: &'static str,
    pub date: &'static str,
    pub text: &'static str,
    pub parent: Option<u32>,
    pub done: bool,
}

/// Le proprietà del documento (`docProps/core.xml` e `app.xml`).
pub struct Props {
    pub title: &'static str,
    pub subject: &'static str,
    pub creator: &'static str,
    pub keywords: &'static str,
    pub description: &'static str,
    pub last_modified_by: &'static str,
    pub revision: u32,
    pub created: &'static str,
    pub modified: &'static str,
    pub company: &'static str,
    pub category: &'static str,
}

impl Default for Props {
    fn default() -> Self {
        Props {
            title: "",
            subject: "",
            creator: "Biblioteca civica",
            keywords: "",
            description: "",
            last_modified_by: "Biblioteca civica",
            revision: 1,
            created: "2026-11-20T09:00:00Z",
            modified: "2026-11-20T09:00:00Z",
            company: "",
            category: "",
        }
    }
}

/// Le parti di un documento. Il corpo è il contenuto di `<w:body>` con
/// l'ultima sezione; le intestazioni e i piè (`rIdH1`…, `rIdF1`…), le note
/// (id da 1) e le immagini (`rIdImg1`…, in `word/media/`) si citano dal corpo
/// con gli id del loro posto in fila.
#[derive(Default)]
pub struct Parts {
    pub body: String,
    pub headers: Vec<String>,
    pub footers: Vec<String>,
    pub footnotes: Vec<String>,
    pub endnotes: Vec<String>,
    pub comments: Vec<Comment>,
    pub media: Vec<(&'static str, Vec<u8>)>,
    pub props: Props,
    /// Il registro delle revisioni acceso (`w:trackRevisions`).
    pub track: bool,
}

/// I byte del `.docx`.
pub fn docx(parts: &Parts) -> Vec<u8> {
    let mut files: Vec<(String, Vec<u8>)> = Vec::new();
    let mut overrides = vec![
        (
            "/word/document.xml".to_owned(),
            format!("{WML}.document.main+xml"),
        ),
        ("/word/styles.xml".to_owned(), format!("{WML}.styles+xml")),
        (
            "/word/settings.xml".to_owned(),
            format!("{WML}.settings+xml"),
        ),
        (
            "/word/numbering.xml".to_owned(),
            format!("{WML}.numbering+xml"),
        ),
        (
            "/docProps/core.xml".to_owned(),
            "application/vnd.openxmlformats-package.core-properties+xml".to_owned(),
        ),
        (
            "/docProps/app.xml".to_owned(),
            "application/vnd.openxmlformats-officedocument.extended-properties+xml".to_owned(),
        ),
    ];
    let mut rels = vec![
        ("rIdStyles", "styles", "styles.xml".to_owned()),
        ("rIdSettings", "settings", "settings.xml".to_owned()),
        ("rIdNumbering", "numbering", "numbering.xml".to_owned()),
    ];
    let mut owned_rels: Vec<(String, &str, String)> = Vec::new();

    for (i, header) in parts.headers.iter().enumerate() {
        let name = format!("header{}.xml", i + 1);
        files.push((format!("word/{name}"), story("hdr", header)));
        overrides.push((format!("/word/{name}"), format!("{WML}.header+xml")));
        owned_rels.push((format!("rIdH{}", i + 1), "header", name));
    }
    for (i, footer) in parts.footers.iter().enumerate() {
        let name = format!("footer{}.xml", i + 1);
        files.push((format!("word/{name}"), story("ftr", footer)));
        overrides.push((format!("/word/{name}"), format!("{WML}.footer+xml")));
        owned_rels.push((format!("rIdF{}", i + 1), "footer", name));
    }
    if !parts.footnotes.is_empty() {
        files.push((
            "word/footnotes.xml".into(),
            notes("footnote", &parts.footnotes),
        ));
        overrides.push(("/word/footnotes.xml".into(), format!("{WML}.footnotes+xml")));
        rels.push(("rIdFootnotes", "footnotes", "footnotes.xml".into()));
    }
    if !parts.endnotes.is_empty() {
        files.push((
            "word/endnotes.xml".into(),
            notes("endnote", &parts.endnotes),
        ));
        overrides.push(("/word/endnotes.xml".into(), format!("{WML}.endnotes+xml")));
        rels.push(("rIdEndnotes", "endnotes", "endnotes.xml".into()));
    }
    if !parts.comments.is_empty() {
        files.push(("word/comments.xml".into(), comments(&parts.comments)));
        files.push((
            "word/commentsExtended.xml".into(),
            comments_extended(&parts.comments),
        ));
        overrides.push(("/word/comments.xml".into(), format!("{WML}.comments+xml")));
        overrides.push((
            "/word/commentsExtended.xml".into(),
            format!("{WML}.commentsExtended+xml"),
        ));
        rels.push(("rIdComments", "comments", "comments.xml".into()));
        owned_rels.push((
            "rIdCommentsEx".into(),
            "http://schemas.microsoft.com/office/2011/relationships/commentsExtended",
            "commentsExtended.xml".into(),
        ));
    }
    for (i, (name, bytes)) in parts.media.iter().enumerate() {
        files.push((format!("word/media/{name}"), bytes.clone()));
        owned_rels.push((format!("rIdImg{}", i + 1), "image", format!("media/{name}")));
    }

    let document = format!(
        r#"{DECL}<w:document {NS}><w:body>{}</w:body></w:document>"#,
        parts.body
    );
    let mut document_rels = format!(r#"{DECL}<Relationships xmlns="{REL_PKG}">"#);
    for (id, kind, target) in &rels {
        document_rels.push_str(&format!(
            r#"<Relationship Id="{id}" Type="{REL}/{kind}" Target="{target}"/>"#
        ));
    }
    for (id, kind, target) in &owned_rels {
        let kind = if kind.starts_with("http") {
            (*kind).to_owned()
        } else {
            format!("{REL}/{kind}")
        };
        document_rels.push_str(&format!(
            r#"<Relationship Id="{id}" Type="{kind}" Target="{target}"/>"#
        ));
    }
    document_rels.push_str("</Relationships>");

    let mut types = format!(
        r#"{DECL}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>"#
    );
    for (part, kind) in &overrides {
        types.push_str(&format!(
            r#"<Override PartName="{part}" ContentType="{kind}"/>"#
        ));
    }
    types.push_str("</Types>");

    let package_rels = format!(
        r#"{DECL}<Relationships xmlns="{REL_PKG}"><Relationship Id="rId1" Type="{REL}/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="{REL}/extended-properties" Target="docProps/app.xml"/></Relationships>"#
    );

    let mut all: Vec<(String, Vec<u8>)> = vec![
        ("[Content_Types].xml".into(), types.into_bytes()),
        ("_rels/.rels".into(), package_rels.into_bytes()),
        ("word/document.xml".into(), document.into_bytes()),
        (
            "word/_rels/document.xml.rels".into(),
            document_rels.into_bytes(),
        ),
        (
            "word/styles.xml".into(),
            STYLES
                .replace("{DECL}", DECL)
                .replace("{NS}", NS)
                .into_bytes(),
        ),
        ("word/settings.xml".into(), settings(parts).into_bytes()),
        (
            "word/numbering.xml".into(),
            NUMBERING
                .replace("{DECL}", DECL)
                .replace("{NS}", NS)
                .into_bytes(),
        ),
        ("docProps/core.xml".into(), core(&parts.props).into_bytes()),
        ("docProps/app.xml".into(), app(&parts.props).into_bytes()),
    ];
    all.extend(files);
    zip(&all)
}

const REL_PKG: &str = "http://schemas.openxmlformats.org/package/2006/relationships";

/// Uno zip senza compressione, con la data fissa: gli stessi file danno gli
/// stessi byte.
pub fn zip(files: &[(String, Vec<u8>)]) -> Vec<u8> {
    let mut out = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    let options = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Stored)
        .last_modified_time(zip::DateTime::default());
    for (name, bytes) in files {
        out.start_file(name.as_str(), options).unwrap();
        out.write_all(bytes).unwrap();
    }
    out.finish().unwrap().into_inner()
}

fn story(tag: &str, content: &str) -> Vec<u8> {
    format!(r#"{DECL}<w:{tag} {NS}>{content}</w:{tag}>"#).into_bytes()
}

fn notes(kind: &str, notes: &[String]) -> Vec<u8> {
    let mut xml = format!(
        r#"{DECL}<w:{kind}s {NS}><w:{kind} w:type="separator" w:id="-1"><w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:separator/></w:r></w:p></w:{kind}><w:{kind} w:type="continuationSeparator" w:id="0"><w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:continuationSeparator/></w:r></w:p></w:{kind}>"#
    );
    let style = if kind == "footnote" {
        "Footnote"
    } else {
        "Endnote"
    };
    for (i, text) in notes.iter().enumerate() {
        xml.push_str(&format!(
            r#"<w:{kind} w:id="{}"><w:p><w:pPr><w:pStyle w:val="{style}Text"/></w:pPr><w:r><w:rPr><w:rStyle w:val="{style}Reference"/></w:rPr><w:{kind}Ref/></w:r><w:r><w:t xml:space="preserve"> {}</w:t></w:r></w:p></w:{kind}>"#,
            i + 1,
            escape(text)
        ));
    }
    xml.push_str(&format!("</w:{kind}s>"));
    xml.into_bytes()
}

/// Il `paraId` del paragrafo del commento `id`.
pub fn comment_para(id: u32) -> String {
    format!("0C0000{:02X}", id + 1)
}

fn comments(list: &[Comment]) -> Vec<u8> {
    let mut xml = format!(r#"{DECL}<w:comments {NS}>"#);
    for comment in list {
        xml.push_str(&format!(
            r#"<w:comment w:id="{}" w:author="{}" w:date="{}" w:initials="{}"><w:p w14:paraId="{}" w14:textId="77777777"><w:pPr><w:pStyle w:val="CommentText"/></w:pPr><w:r><w:rPr><w:rStyle w:val="CommentReference"/></w:rPr><w:annotationRef/></w:r><w:r><w:t xml:space="preserve">{}</w:t></w:r></w:p></w:comment>"#,
            comment.id,
            escape(comment.author),
            comment.date,
            escape(comment.initials),
            comment_para(comment.id),
            escape(comment.text)
        ));
    }
    xml.push_str("</w:comments>");
    xml.into_bytes()
}

fn comments_extended(list: &[Comment]) -> Vec<u8> {
    let mut xml = format!(r#"{DECL}<w15:commentsEx {NS}>"#);
    for comment in list {
        let parent = comment
            .parent
            .map(|parent| format!(r#" w15:paraIdParent="{}""#, comment_para(parent)))
            .unwrap_or_default();
        xml.push_str(&format!(
            r#"<w15:commentEx w15:paraId="{}"{parent} w15:done="{}"/>"#,
            comment_para(comment.id),
            u8::from(comment.done)
        ));
    }
    xml.push_str("</w15:commentsEx>");
    xml.into_bytes()
}

fn settings(parts: &Parts) -> String {
    let track = if parts.track {
        "<w:trackRevisions/>"
    } else {
        ""
    };
    let footnotes = if parts.footnotes.is_empty() {
        ""
    } else {
        r#"<w:footnotePr><w:footnote w:id="-1"/><w:footnote w:id="0"/></w:footnotePr>"#
    };
    let endnotes = if parts.endnotes.is_empty() {
        ""
    } else {
        r#"<w:endnotePr><w:endnote w:id="-1"/><w:endnote w:id="0"/></w:endnotePr>"#
    };
    format!(
        r#"{DECL}<w:settings {NS}><w:zoom w:percent="100"/>{track}<w:defaultTabStop w:val="708"/><w:hyphenationZone w:val="283"/><w:characterSpacingControl w:val="doNotCompress"/>{footnotes}{endnotes}<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat><w:themeFontLang w:val="it-IT"/><w:decimalSymbol w:val=","/><w:listSeparator w:val=";"/></w:settings>"#
    )
}

fn core(props: &Props) -> String {
    format!(
        r#"{DECL}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>{}</dc:title><dc:subject>{}</dc:subject><dc:creator>{}</dc:creator><cp:keywords>{}</cp:keywords><dc:description>{}</dc:description><cp:lastModifiedBy>{}</cp:lastModifiedBy><cp:revision>{}</cp:revision><cp:category>{}</cp:category><dc:language>it-IT</dc:language><dcterms:created xsi:type="dcterms:W3CDTF">{}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">{}</dcterms:modified></cp:coreProperties>"#,
        escape(props.title),
        escape(props.subject),
        escape(props.creator),
        escape(props.keywords),
        escape(props.description),
        escape(props.last_modified_by),
        props.revision,
        escape(props.category),
        props.created,
        props.modified
    )
}

fn app(props: &Props) -> String {
    format!(
        r#"{DECL}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><Template>Normal.dotm</Template><Application>Microsoft Office Word</Application><DocSecurity>0</DocSecurity><Company>{}</Company><AppVersion>16.0000</AppVersion></Properties>"#,
        escape(props.company)
    )
}

/// Il testo per l'XML.
pub fn escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

/// Gli stili: il carattere del corpo è Calibri (gemello Carlito), quello dei
/// titoli Cambria (gemello Caladea), come nei documenti di Word.
const STYLES: &str = r#"{DECL}<w:styles {NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="it-IT" w:eastAsia="en-US" w:bidi="ar-SA"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="259" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="360" w:after="80"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:rFonts w:ascii="Cambria" w:hAnsi="Cambria"/><w:color w:val="1F3864"/><w:sz w:val="36"/><w:szCs w:val="36"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="160" w:after="80"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:rFonts w:ascii="Cambria" w:hAnsi="Cambria"/><w:color w:val="1F3864"/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="160" w:after="40"/><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:b/><w:color w:val="1F3864"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="10"/><w:qFormat/><w:pPr><w:spacing w:after="80" w:line="240" w:lineRule="auto"/><w:contextualSpacing/></w:pPr><w:rPr><w:rFonts w:ascii="Cambria" w:hAnsi="Cambria"/><w:spacing w:val="-10"/><w:kern w:val="28"/><w:sz w:val="56"/><w:szCs w:val="56"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="29"/><w:qFormat/><w:pPr><w:spacing w:before="160"/><w:ind w:left="864" w:right="864"/><w:jc w:val="center"/></w:pPr><w:rPr><w:i/><w:iCs/><w:color w:val="404040"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:uiPriority w:val="34"/><w:qFormat/><w:pPr><w:ind w:left="720"/><w:contextualSpacing/></w:pPr></w:style><w:style w:type="paragraph" w:styleId="Header"><w:name w:val="header"/><w:basedOn w:val="Normal"/><w:pPr><w:tabs><w:tab w:val="center" w:pos="4819"/><w:tab w:val="right" w:pos="9638"/></w:tabs><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:color w:val="595959"/><w:sz w:val="18"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Footer"><w:name w:val="footer"/><w:basedOn w:val="Normal"/><w:pPr><w:tabs><w:tab w:val="center" w:pos="4819"/><w:tab w:val="right" w:pos="9638"/></w:tabs><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:color w:val="595959"/><w:sz w:val="18"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="FootnoteText"><w:name w:val="footnote text"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr></w:style><w:style w:type="character" w:styleId="FootnoteReference"><w:name w:val="footnote reference"/><w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="EndnoteText"><w:name w:val="endnote text"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr></w:style><w:style w:type="character" w:styleId="EndnoteReference"><w:name w:val="endnote reference"/><w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="CommentText"><w:name w:val="annotation text"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:style><w:style w:type="character" w:styleId="CommentReference"><w:name w:val="annotation reference"/><w:rPr><w:sz w:val="16"/><w:szCs w:val="16"/></w:rPr></w:style><w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style><w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:basedOn w:val="TableNormal"/><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:left w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:right w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="auto"/></w:tblBorders></w:tblPr></w:style></w:styles>"#;

/// Gli elenchi: `numId` 1 a punti, 2 e 3 numerati (due elenchi numerati che
/// ricominciano ciascuno da 1).
const NUMBERING: &str = r#"{DECL}<w:numbering {NS}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/></w:rPr></w:lvl><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="–"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="1440" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum><w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="lowerLetter"/><w:lvlText w:val="%2)"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="1440" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num><w:num w:numId="3"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num></w:numbering>"#;

/// Un PNG `w`×`h` a righe orizzontali: il cielo, il lago e le barche di un
/// quadro a strisce. Scritto qui (zlib senza compressione, CRC e Adler
/// calcolati), così i byte non dipendono da un codificatore.
pub fn png(w: u32, h: u32) -> Vec<u8> {
    let mut raw = Vec::with_capacity(((w * 3 + 1) * h) as usize);
    for y in 0..h {
        raw.push(0);
        let t = y * 255 / h.max(1);
        for x in 0..w {
            let boat = y > h * 3 / 5 && y < h * 3 / 4 && (x / 7) % 3 == 0;
            let pixel: [u8; 3] = if boat {
                [0x8a, 0x3b, 0x1e]
            } else if y < h / 2 {
                [0xb8 - (t / 4) as u8, 0xd4 - (t / 6) as u8, 0xea]
            } else {
                [0x2e, 0x5e + (t / 8) as u8, 0x8c]
            };
            raw.extend_from_slice(&pixel);
        }
    }
    let mut zlib = vec![0x78, 0x01];
    for (i, chunk) in raw.chunks(65_535).enumerate() {
        let last = (i + 1) * 65_535 >= raw.len();
        zlib.push(u8::from(last));
        let len = chunk.len() as u16;
        zlib.extend_from_slice(&len.to_le_bytes());
        zlib.extend_from_slice(&(!len).to_le_bytes());
        zlib.extend_from_slice(chunk);
    }
    zlib.extend_from_slice(&adler32(&raw).to_be_bytes());

    let mut out = b"\x89PNG\r\n\x1a\n".to_vec();
    let mut ihdr = Vec::new();
    ihdr.extend_from_slice(&w.to_be_bytes());
    ihdr.extend_from_slice(&h.to_be_bytes());
    ihdr.extend_from_slice(&[8, 2, 0, 0, 0]);
    chunk(&mut out, b"IHDR", &ihdr);
    chunk(&mut out, b"IDAT", &zlib);
    chunk(&mut out, b"IEND", &[]);
    out
}

fn chunk(out: &mut Vec<u8>, kind: &[u8; 4], data: &[u8]) {
    out.extend_from_slice(&(data.len() as u32).to_be_bytes());
    out.extend_from_slice(kind);
    out.extend_from_slice(data);
    let mut crc_input = kind.to_vec();
    crc_input.extend_from_slice(data);
    out.extend_from_slice(&crc32(&crc_input).to_be_bytes());
}

fn crc32(bytes: &[u8]) -> u32 {
    let mut crc = 0xFFFF_FFFFu32;
    for &byte in bytes {
        crc ^= u32::from(byte);
        for _ in 0..8 {
            crc = if crc & 1 == 1 {
                (crc >> 1) ^ 0xEDB8_8320
            } else {
                crc >> 1
            };
        }
    }
    !crc
}

fn adler32(bytes: &[u8]) -> u32 {
    let (mut a, mut b) = (1u32, 0u32);
    for &byte in bytes {
        a = (a + u32::from(byte)) % 65_521;
        b = (b + a) % 65_521;
    }
    (b << 16) | a
}
