//! I link scritti come campo.
//!
//! Un collegamento di Word si scrive in due modi: `w:hyperlink`, o un campo
//! `HYPERLINK` (così arrivano da Outlook, dal web e dai file vecchi). Il codec
//! legge il secondo come il primo e scrive sempre `w:hyperlink`: stesso testo,
//! stessa destinazione, stesso suggerimento, stessa finestra. Per i confronti
//! i due modi sono lo stesso link: [`as_links`] riscrive il campo come il
//! `w:hyperlink` che diventerà, prima che l'inventario e il flusso leggano la
//! parte.
//!
//! Riscrive soltanto ciò che il codec porta per intero: un campo che sta in un
//! paragrafo, con i segni in corse proprie, senza dati, blocchi o opzioni che
//! un `w:hyperlink` non sa dire. Ogni altro campo resta com'è, e se il codec
//! lo cambia il confronto lo vede.

use std::ops::Range;

use quick_xml::escape::escape;
use quick_xml::events::{BytesStart, Event};
use quick_xml::name::ResolveResult;
use quick_xml::NsReader;
use wordcraft_doc::link::{hyperlink_field, HyperlinkField};

use super::rewrite::{Edits, Rewritten};
use super::{NS_RELATIONSHIPS, NS_W};

/// Il tipo della relazione di un link, come la chiave di un riferimento lo
/// scrive.
const KIND: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink";

/// Una parte con i campi riscritti come link.
pub(crate) struct Links {
    pub(crate) part: Rewritten,
    /// Le relazioni che i link nuovi nominano: id e descrizione, come le
    /// scrive [`super::described`].
    pub(crate) rels: Vec<(String, String)>,
}

/// Un campo aperto nel paragrafo.
struct Field {
    id: usize,
    instr: String,
    /// L'istruzione è finita: ciò che segue è il risultato.
    result: bool,
    /// Non è un link che il codec porta per intero.
    other: bool,
    /// Dal suo primo segno alla fine della corsa che chiude l'istruzione.
    head: Range<usize>,
}

impl Field {
    /// Un campo il cui risultato il codec lascia nel testo (un sommario, le
    /// citazioni di un altro programma): i link che contiene restano link.
    fn open_range(&self) -> bool {
        let name = self.instr.split_whitespace().next().unwrap_or_default();
        self.result && (name.eq_ignore_ascii_case("TOC") || name.eq_ignore_ascii_case("ADDIN"))
    }
}

/// Una corsa figlia del paragrafo.
#[derive(Default)]
struct Run {
    start: usize,
    /// I campi di cui contiene un segno o l'istruzione.
    fields: Vec<usize>,
    /// Contiene altro.
    content: bool,
    /// Il campo che finisce qui.
    closed: Option<Field>,
}

impl Run {
    fn touches(&mut self, id: usize) {
        if !self.fields.contains(&id) {
            self.fields.push(id);
        }
    }
}

#[derive(Default)]
struct Paragraph {
    /// La profondità del suo `w:p`.
    level: usize,
    fields: Vec<Field>,
    run: Option<Run>,
    /// Il campo semplice aperto: il suo tag, il link, e se è altro.
    simple: Option<(Range<usize>, HyperlinkField)>,
}

struct Found {
    prefix: String,
    edits: Edits,
    rels: Vec<(String, String)>,
}

impl Found {
    fn link(&mut self, head: Range<usize>, tail: Range<usize>, link: &HyperlinkField) {
        let p = &self.prefix;
        let mut open = format!("<{p}hyperlink {p}history=\"1\"");
        match link.target.strip_prefix('#') {
            Some(anchor) => open += &format!(" {p}anchor=\"{}\"", escape(anchor)),
            None => {
                let id = format!("fub-campo-{}", self.rels.len());
                open += &format!(" xmlns:fubr=\"{NS_RELATIONSHIPS}\" fubr:id=\"{id}\"");
                self.rels
                    .push((id, format!("{KIND} → url:{}", link.target)));
            }
        }
        for (name, value) in [("tooltip", &link.tooltip), ("tgtFrame", &link.frame)] {
            if let Some(value) = value {
                open += &format!(" {p}{name}=\"{}\"", escape(value.as_str()));
            }
        }
        open.push('>');
        self.edits.push(head, open);
        self.edits.push(tail, format!("</{p}hyperlink>"));
    }
}

/// Il link di un'istruzione, se un `w:hyperlink` la dice per intero.
fn whole(instr: &str) -> Option<HyperlinkField> {
    hyperlink_field(instr).filter(|link| link.whole)
}

/// Gli attributi di `w:fldChar` o `w:fldSimple`: quello cercato, e se ce ne
/// sono altri.
fn attribute(element: &BytesStart<'_>, name: &str) -> Option<(String, bool)> {
    let (mut found, mut others) = (String::new(), false);
    for attr in element.attributes() {
        let attr = attr.ok()?;
        if attr.key.local_name().as_ref() == name.as_bytes() {
            found = attr
                .normalized_value(quick_xml::XmlVersion::Implicit1_0)
                .ok()?
                .into_owned();
        } else {
            others = true;
        }
    }
    Some((found, others))
}

/// La parte con i campi `HYPERLINK` riscritti come `w:hyperlink`; `None` se
/// non ce n'è nessuno. Un XML malformato resta a chi lo legge dopo.
pub(crate) fn as_links(xml: &[u8]) -> Option<Links> {
    // Quasi nessuna parte ne ha: chi non ne ha non paga una lettura.
    let mut after_h = xml.split(|byte| *byte == b'H').skip(1);
    after_h.find(|rest| rest.starts_with(b"YPERLINK"))?;
    let mut reader = NsReader::from_reader(xml);
    let mut out = Found {
        prefix: String::new(),
        edits: Edits::default(),
        rels: Vec::new(),
    };
    // I nomi degli elementi aperti; vuoto fuori dallo spazio di Word.
    let mut stack: Vec<String> = Vec::new();
    let mut paragraphs: Vec<Paragraph> = Vec::new();
    let mut ids = 0usize;
    loop {
        let start = usize::try_from(reader.buffer_position()).ok()?;
        let event = reader.read_event().ok()?;
        let end = usize::try_from(reader.buffer_position()).ok()?;
        match &event {
            Event::Start(element) | Event::Empty(element) => {
                let empty = matches!(event, Event::Empty(_));
                let (ns, local) = reader.resolver().resolve_element(element.name());
                let w = matches!(ns, ResolveResult::Bound(ns) if ns.as_ref() == NS_W.as_bytes());
                let name = match std::str::from_utf8(local.as_ref()) {
                    Ok(name) if w => name.to_string(),
                    _ => String::new(),
                };
                let level = stack.len();
                if name == "p" {
                    if !empty {
                        paragraphs.push(Paragraph {
                            level,
                            ..Paragraph::default()
                        });
                        stack.push(name);
                    }
                    continue;
                }
                if let Some(paragraph) = paragraphs.last_mut() {
                    let depth = level - paragraph.level;
                    let in_run = paragraph.run.is_some() && depth >= 2;
                    match name.as_str() {
                        "r" if depth == 1 => {
                            if !empty {
                                paragraph.run = Some(Run {
                                    start,
                                    ..Run::default()
                                });
                            }
                        }
                        "proofErr" | "lastRenderedPageBreak" => {}
                        // Le proprietà di una corsa: quelle di un segno non si
                        // vedono, quelle di un testo vanno con lui.
                        "rPr" if in_run && depth == 2 => {}
                        _ if in_run && depth > 2 && stack[paragraph.level + 2] == "rPr" => {}
                        "fldChar" => {
                            let (kind, others) = attribute(element, "fldCharType")?;
                            let direct = in_run && depth == 2;
                            let other = others || !direct;
                            let at = paragraph.run.as_ref().map_or(start, |run| run.start);
                            let mut touched = None;
                            match kind.as_str() {
                                "begin" => {
                                    // Un campo nell'istruzione di un altro.
                                    let nested = paragraph.fields.last_mut().is_some_and(|f| {
                                        f.other |= !f.result;
                                        !f.result
                                    });
                                    ids += 1;
                                    touched = Some(ids);
                                    paragraph.fields.push(Field {
                                        id: ids,
                                        instr: String::new(),
                                        result: false,
                                        other: other || nested,
                                        head: at..at,
                                    });
                                }
                                "separate" => {
                                    if let Some(field) = paragraph.fields.last_mut() {
                                        field.other |= other || field.result;
                                        field.result = true;
                                        touched = Some(field.id);
                                    }
                                }
                                "end" => {
                                    if let Some(mut field) = paragraph.fields.pop() {
                                        field.other |= other || !field.result;
                                        touched = Some(field.id);
                                        if let Some(run) = &mut paragraph.run {
                                            // Due fini nella stessa corsa.
                                            field.other |= run.closed.is_some();
                                            run.closed = Some(field);
                                        }
                                    }
                                }
                                _ => {}
                            }
                            if let (Some(run), Some(id)) = (&mut paragraph.run, touched) {
                                run.touches(id);
                            }
                        }
                        "instrText" if in_run && depth == 2 => {
                            if let (Some(run), Some(field)) =
                                (&mut paragraph.run, paragraph.fields.last_mut())
                            {
                                field.other |= field.result;
                                run.touches(field.id);
                            }
                        }
                        // I dati di un campo semplice.
                        "fldData" if depth == 2 && stack[level - 1] == "fldSimple" => {
                            paragraph.simple = None;
                        }
                        _ if in_run => {
                            if let Some(run) = &mut paragraph.run {
                                run.content = true;
                            }
                        }
                        _ if depth == 1 => {
                            // Altro fra i segni di un'istruzione.
                            let free = paragraph.fields.iter().all(Field::open_range);
                            if let Some(field) = paragraph.fields.last_mut() {
                                field.other |= !field.result;
                            }
                            if name == "fldSimple" && !empty && free {
                                let (instr, others) = attribute(element, "instr")?;
                                paragraph.simple = whole(&instr)
                                    .filter(|_| !others)
                                    .map(|link| (start..end, link));
                            }
                        }
                        _ => {}
                    }
                }
                if !empty {
                    stack.push(name);
                }
            }
            Event::End(element) => {
                let name = stack.pop()?;
                let level = stack.len();
                let Some(paragraph) = paragraphs.last_mut() else {
                    continue;
                };
                if level == paragraph.level {
                    paragraphs.pop();
                    continue;
                }
                if level != paragraph.level + 1 {
                    continue;
                }
                let qname = std::str::from_utf8(element.name().into_inner()).ok()?;
                out.prefix = qname
                    .split_once(':')
                    .map(|(prefix, _)| format!("{prefix}:"))
                    .unwrap_or_default();
                if name == "fldSimple" {
                    if let Some((head, link)) = paragraph.simple.take() {
                        out.link(head, start..end, &link);
                    }
                }
                let Some(run) = paragraph.run.take_if(|_| name == "r") else {
                    continue;
                };
                // Una corsa con altro, o con i segni di due campi, non si può
                // togliere.
                let mixed = run.content || run.fields.len() > 1;
                for field in &mut paragraph.fields {
                    let touched = run.fields.contains(&field.id);
                    field.other |= mixed && (touched || !field.result);
                    if touched && field.result && field.head.is_empty() {
                        field.head.end = end;
                    }
                }
                if let Some(field) = run.closed {
                    // Vuoto se il risultato finisce nella corsa che lo apre.
                    let free = paragraph.fields.iter().all(Field::open_range);
                    if !mixed && !field.other && free && !field.head.is_empty() {
                        if let Some(link) = whole(&field.instr) {
                            out.link(field.head, run.start..end, &link);
                        }
                    }
                }
            }
            Event::Text(text) => {
                let text = text
                    .xml_content(quick_xml::XmlVersion::Implicit1_0)
                    .ok()?
                    .into_owned();
                instruction(&stack, &mut paragraphs, &text);
            }
            Event::CData(text) => {
                let text = text.decode().ok()?.into_owned();
                instruction(&stack, &mut paragraphs, &text);
            }
            Event::GeneralRef(reference) => {
                let text = match reference.resolve_char_ref().ok()? {
                    Some(ch) => ch.to_string(),
                    None => {
                        let name = reference.decode().ok()?;
                        quick_xml::escape::resolve_xml_entity(&name)?.to_string()
                    }
                };
                instruction(&stack, &mut paragraphs, &text);
            }
            Event::Eof => break,
            _ => {}
        }
    }
    Some(Links {
        part: out.edits.apply(xml)?,
        rels: out.rels,
    })
}

/// Un testo dentro `w:instrText`: l'istruzione del campo aperto, che può
/// essere divisa in più corse.
fn instruction(stack: &[String], paragraphs: &mut [Paragraph], text: &str) {
    if stack.last().is_some_and(|name| name == "instrText") {
        if let Some(field) = paragraphs.last_mut().and_then(|p| p.fields.last_mut()) {
            if !field.result {
                field.instr.push_str(text);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const W: &str = r#"xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main""#;
    const BEGIN: &str = r#"<w:r><w:fldChar w:fldCharType="begin"/></w:r>"#;
    const SEPARATE: &str = r#"<w:r><w:fldChar w:fldCharType="separate"/></w:r>"#;
    const END: &str = r#"<w:r><w:fldChar w:fldCharType="end"/></w:r>"#;
    const TEXT: &str = "<w:r><w:t>sito</w:t></w:r>";

    fn instr(code: &str) -> String {
        format!("<w:r><w:instrText>{code}</w:instrText></w:r>")
    }

    /// Il paragrafo riscritto, e le relazioni.
    fn read(paragraph: &str) -> Option<(String, Vec<String>)> {
        let head = format!("<w:document {W}><w:body><w:p>");
        let tail = "</w:p></w:body></w:document>";
        let xml = format!("{head}{paragraph}{tail}");
        let links = as_links(xml.as_bytes())?;
        // Prima e dopo il paragrafo le posizioni tornano a quelle di prima.
        assert_eq!(links.part.before(head.len()), head.len());
        assert_eq!(links.part.before(links.part.xml.len()), xml.len());
        let new = String::from_utf8(links.part.xml).unwrap();
        let new = new
            .strip_prefix(&head)
            .and_then(|new| new.strip_suffix(tail))
            .unwrap();
        let rels = links.rels.into_iter().map(|(_, target)| target).collect();
        Some((new.to_string(), rels))
    }

    #[test]
    fn un_campo_diventa_il_link_che_il_codec_scrive() {
        let (split, rest) = (
            instr(r#" HYPER"#).replace("HYPER", "HYPERLINK &quot;https://e.org/"),
            instr("a?b=1&amp;c=2&quot; "),
        );
        let (xml, rels) = read(&format!("{BEGIN}{split}{rest}{SEPARATE}{TEXT}{END}")).unwrap();
        assert_eq!(
            xml,
            format!(
                "<w:hyperlink w:history=\"1\" xmlns:fubr=\"{NS_RELATIONSHIPS}\" \
                 fubr:id=\"fub-campo-0\">{TEXT}</w:hyperlink>"
            )
        );
        assert_eq!(rels, [format!("{KIND} → url:https://e.org/a?b=1&c=2")]);

        let code = r#"HYPERLINK \l "qui" \o "Vai &lt;su&gt;" \t "_top""#;
        let want = format!(
            "<w:hyperlink w:history=\"1\" w:anchor=\"qui\" w:tooltip=\"Vai &lt;su&gt;\" \
             w:tgtFrame=\"_top\">{TEXT}</w:hyperlink>"
        );
        let complex = format!("{BEGIN}{}{SEPARATE}{TEXT}{END}", instr(code));
        assert_eq!(read(&complex), Some((want.clone(), Vec::new())));
        let simple = format!(
            r#"<w:fldSimple w:instr="{}">{TEXT}</w:fldSimple>"#,
            code.replace('"', "&quot;")
        );
        assert_eq!(read(&simple), Some((want, Vec::new())));
    }

    #[test]
    fn i_link_di_un_sommario_restano_link() {
        let link = instr(r#"HYPERLINK \l "_Toc1""#);
        let entry = format!("{BEGIN}{link}{SEPARATE}{TEXT}{END}");
        let toc = format!("{BEGIN}{}{SEPARATE}", instr(r#"TOC \o "1-3""#));
        let (xml, _) = read(&format!("{toc}{entry}")).unwrap();
        assert!(xml.starts_with(&format!("{toc}<w:hyperlink ")), "{xml}");
        // Nel risultato di un altro campo il codec tiene solo il testo.
        let other = format!("{BEGIN}{}{SEPARATE}", instr("QUOTE x"));
        assert_eq!(read(&format!("{other}{entry}{END}")), None);
    }

    #[test]
    fn cio_che_un_link_non_dice_resta_un_campo() {
        let link = instr(r#"HYPERLINK "https://e.org/""#);
        for (what, paragraph) in [
            ("senza risultato", format!("{BEGIN}{link}{END}")),
            ("aperto", format!("{BEGIN}{link}{SEPARATE}{TEXT}")),
            (
                "bloccato",
                format!(
                    "{}{link}{SEPARATE}{TEXT}{END}",
                    BEGIN.replace("/>", r#" w:fldLock="1"/>"#)
                ),
            ),
            (
                "con dati",
                format!(
                    "{}{link}{SEPARATE}{TEXT}{END}",
                    BEGIN.replace("/>", "><w:fldData>AA</w:fldData></w:fldChar>")
                ),
            ),
            (
                "opzione",
                format!(
                    "{BEGIN}{}{SEPARATE}{TEXT}{END}",
                    instr(r#"HYPERLINK "u" \n"#)
                ),
            ),
            (
                "testo nella corsa del segno",
                format!(
                    "{BEGIN}{link}{SEPARATE}{}",
                    END.replace("<w:r>", "<w:r><w:t>x</w:t>")
                ),
            ),
            (
                "testo dopo il segno",
                format!(
                    "{BEGIN}{link}{SEPARATE}{TEXT}{}",
                    END.replace("</w:r>", "<w:t>x</w:t></w:r>")
                ),
            ),
            (
                "un segnalibro nell'istruzione",
                format!(
                    r#"{BEGIN}<w:bookmarkStart w:id="1" w:name="a"/>{link}{SEPARATE}{TEXT}{END}"#
                ),
            ),
            (
                "una revisione",
                format!(
                    r#"{BEGIN}<w:ins w:id="1" w:author="a">{link}</w:ins>{SEPARATE}{TEXT}{END}"#
                ),
            ),
            (
                "un campo nell'istruzione",
                format!("{BEGIN}{link}{BEGIN}{END}{SEPARATE}{TEXT}{END}"),
            ),
            (
                "semplice con dati",
                format!(
                    r#"<w:fldSimple w:instr="HYPERLINK u"><w:fldData>AA</w:fldData>{TEXT}</w:fldSimple>"#
                ),
            ),
        ] {
            assert_eq!(read(&paragraph), None, "{what}");
        }
    }
}
