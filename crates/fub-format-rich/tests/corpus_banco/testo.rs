//! I pezzi del corpo in WordprocessingML: paragrafi, corse, revisioni, note,
//! commenti, campi, sezioni. Ogni funzione dà l'XML, così ogni documento si
//! legge come il testo che contiene.

use super::pacchetto::escape;

/// Una corsa di testo con le sue proprietà (`rpr`, già XML).
pub fn run(rpr: &str, text: &str) -> String {
    let props = if rpr.is_empty() {
        String::new()
    } else {
        format!("<w:rPr>{rpr}</w:rPr>")
    };
    // Un a capo nel testo è un `<w:br/>` e una tabulazione un `<w:tab/>`,
    // come li scrive Word; un pezzo vuoto non ha `<w:t>`.
    let lines: Vec<String> = text
        .split('\n')
        .map(|line| {
            line.split('\t')
                .map(|piece| {
                    if piece.is_empty() {
                        String::new()
                    } else {
                        format!(r#"<w:t xml:space="preserve">{}</w:t>"#, escape(piece))
                    }
                })
                .collect::<Vec<_>>()
                .join("<w:tab/>")
        })
        .collect();
    format!("<w:r>{props}{}</w:r>", lines.join("<w:br/>"))
}

/// Testo semplice.
pub fn t(text: &str) -> String {
    run("", text)
}

/// Grassetto.
pub fn b(text: &str) -> String {
    run("<w:b/><w:bCs/>", text)
}

/// Corsivo.
pub fn i(text: &str) -> String {
    run("<w:i/><w:iCs/>", text)
}

/// Evidenziato in giallo.
pub fn hl(text: &str) -> String {
    run(r#"<w:highlight w:val="yellow"/>"#, text)
}

/// Un paragrafo: lo stile (vuoto, Normal), le altre proprietà (`ppr`, XML) e
/// il contenuto.
pub fn p(style: &str, ppr: &str, content: &str) -> String {
    let style = if style.is_empty() {
        String::new()
    } else {
        format!(r#"<w:pStyle w:val="{style}"/>"#)
    };
    let props = if style.is_empty() && ppr.is_empty() {
        String::new()
    } else {
        format!("<w:pPr>{style}{ppr}</w:pPr>")
    };
    format!("<w:p>{props}{content}</w:p>")
}

/// Un paragrafo semplice.
pub fn para(text: &str) -> String {
    p("", "", &t(text))
}

/// Un titolo di livello `level` (1–3).
pub fn h(level: u8, text: &str) -> String {
    p(&format!("Heading{level}"), "", &t(text))
}

/// Una voce d'elenco: `num` 1 a punti, 2 e 3 numerati.
pub fn li(num: u32, level: u32, content: &str) -> String {
    p(
        "ListParagraph",
        &format!(r#"<w:numPr><w:ilvl w:val="{level}"/><w:numId w:val="{num}"/></w:numPr>"#),
        content,
    )
}

/// L'allineamento e la spaziatura in punti (prima, dopo).
pub fn jc(value: &str) -> String {
    format!(r#"<w:jc w:val="{value}"/>"#)
}

pub fn spacing(before_pt: u32, after_pt: u32) -> String {
    format!(
        r#"<w:spacing w:before="{}" w:after="{}"/>"#,
        before_pt * 20,
        after_pt * 20
    )
}

/// Un'interruzione di pagina prima del paragrafo.
pub const PAGE_BREAK_BEFORE: &str = "<w:pageBreakBefore/>";

/// Un inserimento registrato.
pub fn ins(id: u32, author: &str, date: &str, content: &str) -> String {
    format!(
        r#"<w:ins w:id="{id}" w:author="{}" w:date="{date}">{content}</w:ins>"#,
        escape(author)
    )
}

/// Una cancellazione registrata di `text`.
pub fn del(id: u32, author: &str, date: &str, text: &str) -> String {
    format!(
        r#"<w:del w:id="{id}" w:author="{}" w:date="{date}"><w:r><w:delText xml:space="preserve">{}</w:delText></w:r></w:del>"#,
        escape(author),
        escape(text)
    )
}

/// Una corsa con il formato cambiato e registrato: `rpr` ora, `old` prima.
pub fn format_change(
    id: u32,
    author: &str,
    date: &str,
    rpr: &str,
    old: &str,
    text: &str,
) -> String {
    run(
        &format!(
            r#"{rpr}<w:rPrChange w:id="{id}" w:author="{}" w:date="{date}"><w:rPr>{old}</w:rPr></w:rPrChange>"#,
            escape(author)
        ),
        text,
    )
}

/// Il richiamo della nota a piè di pagina `id`.
pub fn footnote(id: u32) -> String {
    format!(
        r#"<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteReference w:id="{id}"/></w:r>"#
    )
}

/// Il richiamo della nota di chiusura `id`.
pub fn endnote(id: u32) -> String {
    format!(
        r#"<w:r><w:rPr><w:rStyle w:val="EndnoteReference"/></w:rPr><w:endnoteReference w:id="{id}"/></w:r>"#
    )
}

/// Il testo `content` coperto dai commenti `ids` (il primo e le sue
/// risposte), con i loro richiami in fondo.
pub fn commented(ids: &[u32], content: &str) -> String {
    let mut xml = String::new();
    for id in ids {
        xml.push_str(&format!(r#"<w:commentRangeStart w:id="{id}"/>"#));
    }
    xml.push_str(content);
    for id in ids {
        xml.push_str(&format!(
            r#"<w:commentRangeEnd w:id="{id}"/><w:r><w:rPr><w:rStyle w:val="CommentReference"/></w:rPr><w:commentReference w:id="{id}"/></w:r>"#
        ));
    }
    xml
}

/// Il numero di pagina (campo `PAGE`), con il risultato già scritto.
pub fn page_field() -> String {
    r#"<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>"#.to_owned()
}

/// Il numero delle pagine (campo `NUMPAGES`).
pub fn pages_field() -> String {
    r#"<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> NUMPAGES </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>"#.to_owned()
}

/// Una sezione A4 con i margini di Word in italiano: `refs` sono i
/// riferimenti di intestazioni e piè, `start` il modo in cui comincia
/// (`nextPage`, vuoto per il solito), `extra` la numerazione e le colonne.
/// L'ordine è quello dello schema.
pub fn section(refs: &str, start: &str, extra: &str) -> String {
    let start = if start.is_empty() {
        String::new()
    } else {
        format!(r#"<w:type w:val="{start}"/>"#)
    };
    format!(
        r#"<w:sectPr>{refs}{start}<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/>{extra}<w:docGrid w:linePitch="360"/></w:sectPr>"#
    )
}

/// L'intestazione `n` (`rIdHn`) e il piè `m` (`rIdFm`) di una sezione.
pub fn running(header: Option<u32>, footer: Option<u32>) -> String {
    let mut refs = String::new();
    if let Some(n) = header {
        refs.push_str(&format!(
            r#"<w:headerReference w:type="default" r:id="rIdH{n}"/>"#
        ));
    }
    if let Some(n) = footer {
        refs.push_str(&format!(
            r#"<w:footerReference w:type="default" r:id="rIdF{n}"/>"#
        ));
    }
    refs
}

/// Una tabella con le larghezze delle colonne in twip, i bordi a griglia e
/// la prima riga di intestazione; `shade` è il colore della prima riga.
pub fn table(
    widths: &[u32],
    rows: &[Vec<String>],
    header: bool,
    shade: Option<&str>,
    borders: &str,
) -> String {
    let total: u32 = widths.iter().sum();
    let mut xml = format!(
        r#"<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="{total}" w:type="dxa"/>{borders}<w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="1" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr><w:tblGrid>"#
    );
    for w in widths {
        xml.push_str(&format!(r#"<w:gridCol w:w="{w}"/>"#));
    }
    xml.push_str("</w:tblGrid>");
    for (r, row) in rows.iter().enumerate() {
        let head = if header && r == 0 {
            "<w:trPr><w:tblHeader/></w:trPr>"
        } else {
            ""
        };
        xml.push_str(&format!("<w:tr>{head}"));
        for (c, cell) in row.iter().enumerate() {
            let fill = match (r, shade) {
                (0, Some(color)) if header => {
                    format!(r#"<w:shd w:val="clear" w:color="auto" w:fill="{color}"/>"#)
                }
                _ => String::new(),
            };
            xml.push_str(&format!(
                r#"<w:tc><w:tcPr><w:tcW w:w="{}" w:type="dxa"/>{fill}</w:tcPr>{cell}</w:tc>"#,
                widths[c]
            ));
        }
        xml.push_str("</w:tr>");
    }
    xml.push_str("</w:tbl>");
    xml
}

/// I bordi solo orizzontali di una tabella.
pub const HORIZONTAL_BORDERS: &str = r#"<w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:left w:val="nil"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:right w:val="nil"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:insideV w:val="nil"/></w:tblBorders>"#;
