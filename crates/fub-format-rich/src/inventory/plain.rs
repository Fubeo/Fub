//! Le forme che non dicono niente, e quelle che dicono lo stesso in un altro
//! modo.
//!
//! I programmi diversi da Word (Google Documenti prima di tutti, e le librerie
//! che scrivono `.docx`) scrivono per esteso ciò che Word sottintende: uno
//! sfondo «nessuno» su ogni corsa, una riga di tabella che «non» si ripete, una
//! corsa senza testo in ogni paragrafo vuoto, misure con la virgola. Il codec
//! non le riscrive, e contate com'erano chiudevano ogni blocco del file.
//! [`plain`] le toglie, o le riscrive come le scrive il codec, prima che
//! l'inventario e il flusso leggano la parte, nel file e nel salvataggio.
//!
//! Una negazione toglie qualcosa soltanto se c'è uno stile che lo mette: se gli
//! stili del file colorano uno sfondo o ripetono una riga ([`Styles`]), la
//! negazione conta. Ciò che toglie e perché lo dicono le [normalizzazioni
//! dichiarate](super::NORMALIZATIONS) con [`Skip::Plain`](super::Skip).

use std::collections::BTreeMap;

use quick_xml::events::{BytesStart, Event};
use quick_xml::name::ResolveResult;
use quick_xml::NsReader;

use super::rewrite::{Edits, Rewritten};
use super::{class_of, ContentTypes, Zip, NS_W};

pub(crate) const NO_SHADING: &str = "sfondo nessuno";
pub(crate) const EMPTY_RUN: &str = "corsa vuota";
pub(crate) const NO_BORDER: &str = "bordo none";
pub(crate) const NO_LEADER: &str = "tabulazione senza riempimento";
pub(crate) const ROW_OFF: &str = "riga senza opzioni";
pub(crate) const GRID_CHANGE: &str = "w:tblGridChange";
pub(crate) const MEASURE: &str = "misure con la virgola o in percento";

/// Ciò che gli stili del file mettono, e che una negazione nel documento
/// toglierebbe davvero.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) struct Styles {
    /// Uno sfondo ai paragrafi, al testo, alle celle.
    paragraph: bool,
    run: bool,
    cell: bool,
    /// Righe che si ripetono o non si dividono.
    row: bool,
}

impl Styles {
    /// Dagli stili del pacchetto. Quelli che non si leggono contano come se
    /// mettessero tutto.
    pub(crate) fn of(zip: &Zip, types: &ContentTypes) -> Styles {
        let mut out = Styles::default();
        for (name, bytes) in &zip.parts {
            if class_of(&types.of(name)).as_deref() == Some("styles") && out.read(bytes).is_none() {
                return Styles {
                    paragraph: true,
                    run: true,
                    cell: true,
                    row: true,
                };
            }
        }
        out
    }

    fn read(&mut self, xml: &[u8]) -> Option<()> {
        let mut reader = NsReader::from_reader(xml);
        let mut stack: Vec<String> = Vec::new();
        loop {
            let event = reader.read_event().ok()?;
            match &event {
                Event::Start(element) | Event::Empty(element) => {
                    let name = word_name(&reader, element);
                    match name.as_str() {
                        "shd" if !no_shading(&attributes(element)?) => {
                            match stack.last().map(String::as_str) {
                                Some("pPr") => self.paragraph = true,
                                Some("rPr") => self.run = true,
                                _ => self.cell = true,
                            }
                        }
                        "cantSplit" | "tblHeader" => self.row = true,
                        _ => {}
                    }
                    if matches!(event, Event::Start(_)) {
                        stack.push(name);
                    }
                }
                Event::End(_) => {
                    stack.pop()?;
                }
                Event::Eof => return Some(()),
                _ => {}
            }
        }
    }
}

/// Il nome di un elemento di Word; vuoto per gli altri.
fn word_name(reader: &NsReader<&[u8]>, element: &BytesStart<'_>) -> String {
    let (ns, local) = reader.resolver().resolve_element(element.name());
    match std::str::from_utf8(local.as_ref()) {
        Ok(name) if matches!(ns, ResolveResult::Bound(ns) if ns.as_ref() == NS_W.as_bytes()) => {
            name.to_string()
        }
        _ => String::new(),
    }
}

/// Un attributo: il nome com'è scritto, quello senza prefisso e il valore
/// ancora con le sue entità.
struct Attribute {
    qname: String,
    name: String,
    value: String,
}

fn attributes(element: &BytesStart<'_>) -> Option<Vec<Attribute>> {
    let mut out = Vec::new();
    for attr in element.attributes() {
        let attr = attr.ok()?;
        out.push(Attribute {
            qname: std::str::from_utf8(attr.key.into_inner()).ok()?.into(),
            name: std::str::from_utf8(attr.key.local_name().as_ref())
                .ok()?
                .into(),
            value: std::str::from_utf8(&attr.value).ok()?.into(),
        });
    }
    Some(out)
}

fn value<'a>(attributes: &'a [Attribute], name: &str) -> Option<&'a str> {
    let found = attributes.iter().find(|attr| attr.name == name)?;
    Some(found.value.trim())
}

/// `w:shd` che non colora: nessun motivo e nessun riempimento.
fn no_shading(shd: &[Attribute]) -> bool {
    match value(shd, "val") {
        Some("nil") => true,
        Some("clear") => {
            value(shd, "fill").is_none_or(|fill| fill.eq_ignore_ascii_case("auto"))
                && !shd.iter().any(|attr| attr.name.starts_with("theme"))
        }
        _ => false,
    }
}

/// Le misure in ventesimi di punto che si leggono intere.
fn in_twips(element: &str, name: &str) -> bool {
    match element {
        "spacing" => matches!(name, "line" | "before" | "after"),
        "ind" => matches!(
            name,
            "left" | "right" | "start" | "end" | "hanging" | "firstLine"
        ),
        "tab" => name == "pos",
        "trHeight" => name == "val",
        "gridCol" | "tblW" | "tcW" | "tblInd" => name == "w",
        _ => false,
    }
}

/// Un numero con la virgola, arrotondato; `None` se è già intero o non è un
/// numero.
fn rounded(value: &str) -> Option<String> {
    let digits = value.strip_prefix('-').unwrap_or(value);
    let (int, frac) = digits.split_once('.')?;
    let number = |part: &str| !part.is_empty() && part.bytes().all(|b| b.is_ascii_digit());
    if !number(int) || !number(frac) || int.len() > 9 {
        return None;
    }
    let round = value.parse::<f64>().ok()?.round();
    Some(format!("{}", round as i64))
}

/// Riscrive gli attributi di un elemento come li scrive il codec, e dice con
/// quale normalizzazione; `None` se vanno già bene.
fn rewritten(name: &str, parent: &str, attributes: &mut Vec<Attribute>) -> Option<&'static str> {
    let border = matches!(parent, "pBdr" | "pgBorders") || name == "bdr";
    if border {
        let val = attributes.iter_mut().find(|attr| attr.name == "val")?;
        if val.value != "none" {
            return None;
        }
        val.value = "nil".into();
        return Some(NO_BORDER);
    }
    if name == "tab" && value(attributes, "leader") == Some("none") {
        attributes.retain(|attr| attr.name != "leader");
        rewritten(name, parent, attributes);
        return Some(NO_LEADER);
    }
    let mut changed = false;
    if matches!(name, "tblW" | "tcW") {
        let kind = value(attributes, "type").map(str::to_string);
        for attr in attributes.iter_mut() {
            let new = match (attr.name.as_str(), kind.as_deref()) {
                // Una larghezza «nessuna» è quella automatica.
                ("type", Some("nil")) => Some("auto".to_string()),
                ("w", Some("nil")) if attr.value != "0" => Some("0".to_string()),
                // In cinquantesimi di punto percentuale, come la scrive Word.
                ("w", Some("pct")) => attr
                    .value
                    .trim()
                    .strip_suffix('%')
                    .and_then(|percent| percent.parse::<f64>().ok())
                    .filter(|percent| (0.0..=1000.0).contains(percent))
                    .map(|percent| format!("{}", (percent * 50.0).round() as i64)),
                _ => None,
            };
            if let Some(new) = new {
                attr.value = new;
                changed = true;
            }
        }
    }
    for attr in attributes {
        if in_twips(name, &attr.name) {
            if let Some(new) = rounded(attr.value.trim()) {
                attr.value = new;
                changed = true;
            }
        }
    }
    changed.then_some(MEASURE)
}

/// Un elemento aperto.
struct Open {
    name: String,
    start: usize,
    /// Le riscritture fatte prima del suo inizio.
    edits: usize,
    /// Contiene altro dalle proprietà e da una modifica alla griglia.
    content: bool,
}

/// La parte senza le forme che non dicono niente, e quante volte ne ha tolta
/// ciascuna normalizzazione; `None` se non ne ha. Un XML malformato resta a chi
/// lo legge dopo.
pub(crate) fn plain(
    xml: &[u8],
    styles: Styles,
) -> Option<(Rewritten, BTreeMap<&'static str, u64>)> {
    let mut reader = NsReader::from_reader(xml);
    let mut out = Edits::default();
    let mut counts: BTreeMap<&'static str, u64> = BTreeMap::new();
    let mut stack: Vec<Open> = Vec::new();
    // Le tabelle aperte: se la tabella stessa ha uno sfondo, quello «nessuno»
    // di una cella lo toglie.
    let mut tables: Vec<bool> = Vec::new();
    loop {
        let start = usize::try_from(reader.buffer_position()).ok()?;
        let event = reader.read_event().ok()?;
        let end = usize::try_from(reader.buffer_position()).ok()?;
        match &event {
            Event::Start(element) | Event::Empty(element) => {
                let empty = matches!(event, Event::Empty(_));
                let name = word_name(&reader, element);
                if stack.is_empty()
                    && !matches!(
                        name.as_str(),
                        "document" | "hdr" | "ftr" | "footnotes" | "endnotes" | "comments"
                    )
                {
                    return None;
                }
                let parent = stack.last().map_or("", |open| open.name.as_str());
                let mut done = None;
                match (name.as_str(), parent) {
                    ("tbl", _) if !empty => tables.push(false),
                    ("shd", "pPr" | "rPr" | "tcPr") if empty => {
                        let styled = match parent {
                            "pPr" => styles.paragraph,
                            "rPr" => styles.run,
                            _ => styles.cell || tables.last() == Some(&true),
                        };
                        if !styled && no_shading(&attributes(element)?) {
                            done = Some((NO_SHADING, String::new()));
                        }
                    }
                    ("shd", "tblPr" | "tblPrEx") => {
                        if let Some(table) = tables.last_mut() {
                            *table |= !no_shading(&attributes(element)?);
                        }
                    }
                    ("cantSplit" | "tblHeader", "trPr") if empty && !styles.row => {
                        let attributes = attributes(element)?;
                        if matches!(value(&attributes, "val"), Some("0" | "false" | "off")) {
                            done = Some((ROW_OFF, String::new()));
                        }
                    }
                    ("tblGridChange", "tblGrid") if empty => {
                        done = Some((GRID_CHANGE, String::new()));
                    }
                    ("r", "p") if empty => done = Some((EMPTY_RUN, String::new())),
                    ("", _) => {}
                    _ if element.attributes_raw().is_empty() => {}
                    _ => {
                        let mut attributes = attributes(element)?;
                        if let Some(what) = rewritten(&name, parent, &mut attributes) {
                            let qname = element.name();
                            let mut tag =
                                format!("<{}", std::str::from_utf8(qname.into_inner()).ok()?);
                            for attr in &attributes {
                                let value = attr.value.replace('"', "&quot;");
                                tag += &format!(" {}=\"{value}\"", attr.qname);
                            }
                            tag += if empty { "/>" } else { ">" };
                            done = Some((what, tag));
                        }
                    }
                }
                if let Some(open) = stack.last_mut() {
                    open.content |= name != "rPr";
                }
                if !empty {
                    stack.push(Open {
                        name,
                        start,
                        edits: out.len(),
                        content: false,
                    });
                }
                if let Some((what, text)) = done {
                    out.push(start..end, text);
                    *counts.entry(what).or_default() += 1;
                }
            }
            Event::End(_) => {
                let open = stack.pop()?;
                let parent = stack.last().map_or("", |open| open.name.as_str());
                let what = match (open.name.as_str(), parent) {
                    ("tbl", _) => {
                        tables.pop();
                        continue;
                    }
                    ("r", "p") if !open.content => EMPTY_RUN,
                    ("tblGridChange", "tblGrid") => GRID_CHANGE,
                    _ => continue,
                };
                out.truncate(open.edits);
                out.push(open.start..end, String::new());
                *counts.entry(what).or_default() += 1;
            }
            Event::Eof => break,
            // Una corsa con un commento o uno spazio fra i tag resta vuota.
            Event::Text(text) if text.iter().all(u8::is_ascii_whitespace) => {}
            Event::Comment(_) => {}
            _ => {
                if let Some(open) = stack.last_mut() {
                    open.content = true;
                }
            }
        }
    }
    Some((out.apply(xml)?, counts))
}

#[cfg(test)]
mod tests {
    use super::*;

    const HEAD: &str = r#"<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>"#;
    const TAIL: &str = "</w:body></w:document>";
    const CLEAR: &str = r#"<w:shd w:fill="auto" w:val="clear"/>"#;

    fn with(styles: Styles, body: &str) -> Option<(String, Vec<&'static str>)> {
        let xml = format!("{HEAD}{body}{TAIL}");
        let (part, counts) = plain(xml.as_bytes(), styles)?;
        // Prima e dopo il corpo le posizioni tornano a quelle di prima.
        assert_eq!(part.before(HEAD.len()), HEAD.len());
        assert_eq!(part.before(part.xml.len()), xml.len());
        let new = String::from_utf8(part.xml).unwrap();
        let new = new.strip_prefix(HEAD).unwrap().strip_suffix(TAIL).unwrap();
        Some((new.into(), counts.into_keys().collect()))
    }

    /// Il corpo riscritto, senza stili, e con quale normalizzazione.
    fn becomes(body: &str, new: &str, what: &'static str) {
        let read = with(Styles::default(), body);
        assert_eq!(read, Some((new.to_string(), vec![what])), "{body}");
    }

    fn stays(styles: Styles, body: &str) {
        assert_eq!(with(styles, body), None, "{body}");
    }

    fn cell(table: &str, cell: &str) -> String {
        format!("<w:tbl><w:tblPr>{table}</w:tblPr><w:tr><w:tc><w:tcPr>{cell}</w:tcPr><w:p/></w:tc></w:tr></w:tbl>")
    }

    fn row(options: &str) -> String {
        format!("<w:tbl><w:tr><w:trPr>{options}</w:trPr></w:tr></w:tbl>")
    }

    #[test]
    fn uno_sfondo_nessuno_non_conta_se_nessuno_ne_mette_uno() {
        let paragraph = |shd: &str| format!("<w:p><w:pPr>{shd}</w:pPr></w:p>");
        let run = |shd: &str| format!("<w:p><w:r><w:rPr>{shd}</w:rPr><w:t>a</w:t></w:r></w:p>");
        becomes(&paragraph(CLEAR), &paragraph(""), NO_SHADING);
        becomes(&run(CLEAR), &run(""), NO_SHADING);
        becomes(&cell("", CLEAR), &cell("", ""), NO_SHADING);
        for shd in [
            r#"<w:shd w:val="clear" w:fill="FFFFFF"/>"#,
            r#"<w:shd w:val="pct10" w:fill="auto"/>"#,
            r#"<w:shd w:val="clear" w:fill="auto" w:themeFill="accent1"/>"#,
        ] {
            stays(Styles::default(), &paragraph(shd));
        }
        // Chi ne ha uno da togliere lo toglie.
        let none = Styles::default();
        stays(
            Styles {
                paragraph: true,
                ..none
            },
            &paragraph(CLEAR),
        );
        stays(Styles { run: true, ..none }, &run(CLEAR));
        stays(Styles { cell: true, ..none }, &cell("", CLEAR));
        stays(
            none,
            &cell(r#"<w:shd w:val="clear" w:fill="FF0000"/>"#, CLEAR),
        );
        let exception = r#"<w:tblPrEx><w:shd w:val="clear" w:fill="FF0000"/></w:tblPrEx><w:tc>"#;
        stays(none, &cell("", CLEAR).replace("<w:tc>", exception));
    }

    #[test]
    fn gli_stili_dicono_che_cosa_mettono() {
        let read = |styles: &str| {
            let mut out = Styles::default();
            let xml = format!(
                r#"<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">{styles}</w:styles>"#
            );
            out.read(xml.as_bytes()).map(|()| out)
        };
        let none = Styles::default();
        let red = r#"<w:shd w:val="clear" w:fill="FF0000"/>"#;
        let empty = format!("<w:style><w:pPr>{CLEAR}</w:pPr></w:style>");
        assert_eq!(read(&empty), Some(none));
        for (parent, wanted) in [
            (
                "pPr",
                Styles {
                    paragraph: true,
                    ..none
                },
            ),
            ("rPr", Styles { run: true, ..none }),
            ("tcPr", Styles { cell: true, ..none }),
            ("tblPr", Styles { cell: true, ..none }),
        ] {
            let style = format!("<w:style><w:{parent}>{red}</w:{parent}></w:style>");
            assert_eq!(read(&style), Some(wanted), "{parent}");
        }
        let header = "<w:style><w:trPr><w:tblHeader/></w:trPr></w:style>";
        assert_eq!(read(header), Some(Styles { row: true, ..none }));
        assert_eq!(read("<w:style></w:pPr>"), None);
    }

    #[test]
    fn una_corsa_senza_testo_non_conta() {
        let bold = "<w:rPr><w:b/></w:rPr>";
        becomes(
            &format!("<w:p><w:r>{bold}</w:r></w:p>"),
            "<w:p></w:p>",
            EMPTY_RUN,
        );
        for content in ["<w:t></w:t>", "<w:br/>", "<w:tab/>"] {
            stays(
                Styles::default(),
                &format!("<w:p><w:r>{bold}{content}</w:r></w:p>"),
            );
        }
    }

    #[test]
    fn le_righe_spente_non_contano_se_nessuno_stile_le_accende() {
        let off = r#"<w:cantSplit w:val="0"/><w:tblHeader w:val="false"/>"#;
        becomes(&row(off), &row(""), ROW_OFF);
        stays(
            Styles {
                row: true,
                ..Styles::default()
            },
            &row(off),
        );
        stays(Styles::default(), &row("<w:cantSplit/><w:tblHeader/>"));
    }

    #[test]
    fn le_colonne_di_prima_non_contano() {
        let grid = |change: &str| {
            format!(r#"<w:tbl><w:tblGrid><w:gridCol w:w="100"/>{change}</w:tblGrid></w:tbl>"#)
        };
        let change = r#"<w:tblGridChange w:id="0"><w:tblGrid><w:gridCol w:w="99.5"/></w:tblGrid></w:tblGridChange>"#;
        let (new, counts) = with(Styles::default(), &grid(change)).unwrap();
        assert_eq!(new, grid(""));
        assert!(counts.contains(&GRID_CHANGE));
    }

    #[test]
    fn bordi_e_tabulazioni_si_leggono_come_li_scrive_il_codec() {
        let border = |val: &str| {
            format!(r#"<w:p><w:pPr><w:pBdr><w:top w:val="{val}" w:sz="0"/></w:pBdr></w:pPr></w:p>"#)
        };
        becomes(&border("none"), &border("nil"), NO_BORDER);
        stays(Styles::default(), &border("single"));
        // Fra le celle `none` e `nil` non sono la stessa cosa.
        let edge = r#"<w:tcBorders><w:top w:val="none"/></w:tcBorders>"#;
        stays(Styles::default(), &cell("", edge));

        let tab = |rest: &str| {
            format!(r#"<w:p><w:pPr><w:tabs><w:tab w:val="left"{rest}/></w:tabs></w:pPr></w:p>"#)
        };
        becomes(
            &tab(r#" w:leader="none" w:pos="9025.6""#),
            &tab(r#" w:pos="9026""#),
            NO_LEADER,
        );
        stays(Styles::default(), &tab(r#" w:leader="dot" w:pos="9025""#));
    }

    #[test]
    fn le_misure_contano_intere() {
        let line = |v: &str| format!(r#"<w:p><w:pPr><w:spacing w:line="{v}"/></w:pPr></w:p>"#);
        becomes(&line("331.2"), &line("331"), MEASURE);
        becomes(&line("-0.6"), &line("-1"), MEASURE);
        for v in ["331", "331.2pt", "1.", ".5", "1e3", "9999999999.5"] {
            stays(Styles::default(), &line(v));
        }
        let width =
            |w: &str, kind: &str| cell("", &format!(r#"<w:tcW w:w="{w}" w:type="{kind}"/>"#));
        becomes(&width("33.3%", "pct"), &width("1665", "pct"), MEASURE);
        becomes(&width("5", "nil"), &width("0", "auto"), MEASURE);
        stays(Styles::default(), &width("50%", "dxa"));
        stays(Styles::default(), &width("5000", "pct"));
    }
}
