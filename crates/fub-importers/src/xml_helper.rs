//! Minimal streaming XML layer over `quick-xml` 0.41 (default features).
//!
//! One tiny DOM-less pull API for ENEX / Tomboy / generic XML so the three
//! importers share the same entity decoding, depth guard and tag-text
//! collection instead of each growing its own ad-hoc scanner.
//!
//! Hostile input (deep nesting, megabyte attributes, entity expansion) is
//! rejected with `BadArgs`, never truncated silently: `quick-xml` 0.41 does
//! not expand custom entities by default and this layer caps depth, text
//! length and total collected text.

use fub_abi::PluginError;
use quick_xml::events::{BytesStart, Event};
use quick_xml::reader::Reader;

use crate::common::MAX_SOURCE_BYTES;
use crate::source_errors::{self as errors, bad, file, limit, limit_mib};

/// Depth above which nesting is treated as hostile.
pub const MAX_DEPTH: usize = 256;
/// Longest single text run collected.
pub const MAX_TEXT_RUN: usize = 4 * 1024 * 1024;
/// Total text collected across one document.
pub const MAX_TOTAL_TEXT: usize = 32 * 1024 * 1024;

/// One open element.
#[derive(Debug, Clone, Default)]
pub struct OpenTag {
    pub name: String,
    pub attrs: Vec<(String, String)>,
}

/// Callback interface: implementors receive start/end/text events; the driver
/// owns depth accounting and the text caps.
pub trait XmlSink {
    fn start(&mut self, tag: &OpenTag) -> Result<(), PluginError>;
    fn text(&mut self, text: &str) -> Result<(), PluginError>;
    fn end(&mut self, name: &str) -> Result<(), PluginError>;
    /// The document holds more than [`MAX_TOTAL_TEXT`]. A sink that can keep
    /// what it has, and say so, returns `true` and the parse stops there; the
    /// others refuse the document.
    fn full(&mut self) -> bool {
        false
    }
}

/// Perché la lettura si è fermata: il nome del file e la riga li aggiunge
/// [`parse_str`], in un posto solo.
enum Fault {
    /// Scritto male, o non decodificabile.
    Damaged,
    /// Più testo del tetto, in byte.
    TooBig(u64),
    /// Più livelli di [`MAX_DEPTH`].
    Deep,
    /// Un'entità definita dal documento.
    Entity,
    /// L'ha fermata chi riceve gli elementi.
    Sink(PluginError),
}

impl From<PluginError> for Fault {
    fn from(error: PluginError) -> Self {
        Fault::Sink(error)
    }
}

/// Parse `xml` (already decoded UTF-8) into `sink`. Errors name the file as
/// `name`.
pub fn parse_str(xml: &str, name: &str, sink: &mut dyn XmlSink) -> Result<(), PluginError> {
    if xml.len() as u64 > MAX_SOURCE_BYTES * 2 {
        return Err(bad(
            errors::XML_TOO_BIG,
            vec![file(name), limit_mib(MAX_SOURCE_BYTES * 2)],
        ));
    }
    let mut reader = Reader::from_str(xml);
    drive(&mut reader, sink).map_err(|fault| {
        let read = usize::try_from(reader.buffer_position()).unwrap_or(usize::MAX);
        let read = &xml.as_bytes()[..read.min(xml.len())];
        let line = crate::notes::count("line", 1 + read.iter().filter(|b| **b == b'\n').count());
        match fault {
            Fault::Damaged => bad(errors::XML_MALFORMED, vec![file(name), line]),
            Fault::TooBig(bytes) => bad(errors::XML_TOO_BIG, vec![file(name), limit_mib(bytes)]),
            Fault::Deep => bad(errors::XML_TOO_DEEP, vec![file(name), limit(MAX_DEPTH)]),
            Fault::Entity => bad(errors::XML_ENTITY, vec![file(name), line]),
            Fault::Sink(error) => error,
        }
    })
}

/// The read loop of [`parse_str`].
fn drive(reader: &mut Reader<&[u8]>, sink: &mut dyn XmlSink) -> Result<(), Fault> {
    reader.config_mut().trim_text(false);
    reader.config_mut().expand_empty_elements = true;
    reader.config_mut().check_end_names = true;
    let mut depth = 0usize;
    let mut total_text = 0usize;
    loop {
        let ev = reader.read_event().map_err(|_| Fault::Damaged)?;
        match ev {
            Event::Start(e) => {
                depth += 1;
                if depth > MAX_DEPTH {
                    return Err(Fault::Deep);
                }
                sink.start(&open_tag(&e)?)?;
            }
            Event::Empty(e) => {
                // `expand_empty_elements` already turns `<a/>` into
                // start+end, but keep the arm so a config change cannot
                // silently drop elements.
                let tag = open_tag(&e)?;
                depth += 1;
                if depth > MAX_DEPTH {
                    return Err(Fault::Deep);
                }
                sink.start(&tag)?;
                sink.end(&tag.name)?;
                depth -= 1;
            }
            Event::End(e) => {
                let name = tag_name(e.name().into_inner());
                sink.end(&name)?;
                depth = depth.saturating_sub(1);
            }
            Event::Text(e) => {
                let decoded = e
                    .xml_content(quick_xml::XmlVersion::Explicit1_0)
                    .map_err(|_| Fault::Damaged)?;
                let unescaped =
                    quick_xml::escape::unescape(&decoded).map_err(|_| Fault::Damaged)?;
                if unescaped.len() > MAX_TEXT_RUN {
                    return Err(Fault::TooBig(MAX_TEXT_RUN as u64));
                }
                total_text += unescaped.len();
                if total_text > MAX_TOTAL_TEXT {
                    return if sink.full() {
                        Ok(())
                    } else {
                        Err(Fault::TooBig(MAX_TOTAL_TEXT as u64))
                    };
                }
                if !unescaped.is_empty() {
                    sink.text(&unescaped)?;
                }
            }
            Event::CData(e) => {
                let raw = std::str::from_utf8(&e[..]).map_err(|_| Fault::Damaged)?;
                if raw.len() > MAX_TEXT_RUN {
                    return Err(Fault::TooBig(MAX_TEXT_RUN as u64));
                }
                total_text += raw.len();
                if total_text > MAX_TOTAL_TEXT {
                    return if sink.full() {
                        Ok(())
                    } else {
                        Err(Fault::TooBig(MAX_TOTAL_TEXT as u64))
                    };
                }
                if !raw.is_empty() {
                    sink.text(raw)?;
                }
            }
            Event::GeneralRef(reference) => {
                let character = reference.resolve_char_ref().map_err(|_| Fault::Damaged)?;
                let mut buffer = [0; 4];
                let text = match character {
                    Some(character) => character.encode_utf8(&mut buffer),
                    None => {
                        let name = reference.decode().map_err(|_| Fault::Damaged)?;
                        quick_xml::escape::resolve_xml_entity(&name).ok_or(Fault::Entity)?
                    }
                };
                total_text += text.len();
                if total_text > MAX_TOTAL_TEXT {
                    return if sink.full() {
                        Ok(())
                    } else {
                        Err(Fault::TooBig(MAX_TOTAL_TEXT as u64))
                    };
                }
                sink.text(text)?;
            }
            Event::Comment(_) | Event::Decl(_) | Event::PI(_) | Event::DocType(_) => {}
            Event::Eof => break,
        }
    }
    if depth != 0 {
        return Err(Fault::Damaged);
    }
    Ok(())
}

fn tag_name(raw: &[u8]) -> String {
    // Qualified names are compared verbatim (`evernote:note` is not `note`);
    // case is significant in XML. Non-UTF-8 tag names are hostile input.
    String::from_utf8_lossy(raw).into_owned()
}

fn open_tag(e: &BytesStart<'_>) -> Result<OpenTag, Fault> {
    let name = tag_name(e.name().into_inner());
    if name.len() > 1024 {
        return Err(Fault::Damaged);
    }
    let mut attrs = Vec::new();
    for attr in e.attributes() {
        let attr = attr.map_err(|_| Fault::Damaged)?;
        let key = String::from_utf8_lossy(attr.key.into_inner()).into_owned();
        if key.len() > 1024 {
            return Err(Fault::Damaged);
        }
        let value = attr
            .normalized_value(quick_xml::XmlVersion::Explicit1_0)
            .map_err(|_| Fault::Damaged)?
            .into_owned();
        if value.len() > MAX_TEXT_RUN {
            return Err(Fault::TooBig(MAX_TEXT_RUN as u64));
        }
        attrs.push((key, value));
    }
    Ok(OpenTag { name, attrs })
}

/// The name of the outermost element, or `None` when the text has none (or is
/// not XML): [`parse_str`] then says why.
pub fn root_name(xml: &str) -> Option<String> {
    let mut reader = Reader::from_str(xml);
    loop {
        match reader.read_event().ok()? {
            Event::Start(e) | Event::Empty(e) => return Some(tag_name(e.name().into_inner())),
            Event::Eof => return None,
            _ => {}
        }
    }
}

/// Convenience collector for the generic importer: one `` - `path`: value ``
/// line per text run or attribute (`path@name`). A run goes from one tag to the
/// next: the driver splits it at every reference (`&amp;`) and CDATA section,
/// which are not separate texts. Every line repeats its whole
/// path, so the lines have their own limit ([`MAX_TOTAL_TEXT`], everything
/// written counted): past it, `truncated` is set.
#[derive(Default)]
pub struct TreeSink {
    stack: Vec<String>,
    run: String,
    pub lines: String,
    pub truncated: bool,
}

impl TreeSink {
    fn keep(&mut self, attribute: Option<&str>, value: &str) {
        if self.truncated {
            return;
        }
        let before = self.lines.len();
        if before > 0 {
            self.lines.push('\n');
        }
        self.lines.push_str("- `");
        for (depth, name) in self.stack.iter().enumerate() {
            if depth > 0 {
                self.lines.push('/');
            }
            self.lines.push_str(name);
        }
        if let Some(name) = attribute {
            self.lines.push('@');
            self.lines.push_str(name);
        }
        self.lines.push_str("`: ");
        self.lines.push_str(value);
        if self.lines.len() > MAX_TOTAL_TEXT {
            self.lines.truncate(before);
            self.truncated = true;
        }
    }

    fn end_run(&mut self) {
        let run = std::mem::take(&mut self.run);
        let text = run.trim();
        if !text.is_empty() {
            self.keep(None, text);
        }
    }
}

impl XmlSink for TreeSink {
    fn start(&mut self, tag: &OpenTag) -> Result<(), PluginError> {
        self.end_run();
        self.stack.push(tag.name.clone());
        for (name, value) in &tag.attrs {
            self.keep(Some(name), value);
        }
        Ok(())
    }
    fn text(&mut self, text: &str) -> Result<(), PluginError> {
        self.run.push_str(text);
        Ok(())
    }
    fn end(&mut self, _name: &str) -> Result<(), PluginError> {
        self.end_run();
        self.stack.pop();
        Ok(())
    }
    fn full(&mut self) -> bool {
        self.end_run();
        self.truncated = true;
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Tante righe corte: ciò che conta è quello che si scrive, non i soli
    /// testi.
    #[test]
    fn il_limite_conta_le_righe_intere() {
        let mut sink = TreeSink::default();
        sink.start(&OpenTag {
            name: "a".into(),
            attrs: vec![("b".into(), "v".into())],
        })
        .unwrap();
        assert_eq!(sink.lines, "- `a@b`: v");
        for _ in 0..MAX_TOTAL_TEXT / 8 {
            sink.text("v").unwrap();
            sink.end_run();
        }
        assert!(sink.truncated);
        assert!(sink.lines.len() <= MAX_TOTAL_TEXT, "{}", sink.lines.len());
        assert!(sink.lines.ends_with("\n- `a`: v"));
    }
}
