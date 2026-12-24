//! Generic XML/OPML import plus the shared `flatten` helper.
//!
//! Claims `.xml`/`.opml` by extension or `text/xml`/`application/xml`
//! without an extension. Element text and attributes flatten to
//! `- \`path\`: value` bullets (attributes as `path@name`), hierarchy kept
//! in frontmatter `source_path`. OPML outlines (`<outline text="…">`)
//! additionally render as Markdown headings by depth. Nothing disappears:
//! unmapped constructs stay as source text or are reported per entry.

use fub_abi::traits::HostApi;
use fub_abi::transfer::{ImportProvider, ImportReport, ImportRequest, ImportSource};
use fub_abi::PluginError;

use crate::common::{bad_args, resolve_destination, write_doc};
use crate::notes;
use crate::xml_helper::{self, TreeSink};

/// Un OPML senza elementi `outline`: il file è stato appiattito in modo generico.
const OPML_FLATTENED: &str = "transfer.opml.flattened";
/// Un OPML con più di 10 000 elementi `outline`: il resto non entra.
const OPML_TRUNCATED: &str = "transfer.opml.truncated";
/// Un XML coi testi e i loro percorsi oltre 32 MiB: il resto non entra.
const XML_TRUNCATED: &str = "transfer.xml.truncated";

/// Le frasi del rapporto di questo importatore (chiave, italiano, inglese).
pub(crate) const PHRASES: &[crate::notes::Phrase] = &[
    (
        OPML_FLATTENED,
        "Nessun elemento «outline» in OPML: il file è stato appiattito in modo generico",
        "no OPML outlines: flattened generically",
    ),
    (
        OPML_TRUNCATED,
        "OPML troncato a 10 000 elementi «outline»",
        "OPML truncated at 10 000 outlines",
    ),
    (
        XML_TRUNCATED,
        "XML troncato a 32 MiB di testi e percorsi: il resto non è entrato",
        "XML truncated at 32 MiB of texts and paths: the rest was left out",
    ),
];

fn media_base(media: Option<&str>) -> Option<&str> {
    media.map(|m| m.split(';').next().unwrap_or(m).trim())
}

/// Un XML coi suoi testi, uno per riga: «`percorso`: valore». Oltre il limite di
/// [`TreeSink`] il resto non entra, e il rapporto lo dice parlando di `about`.
/// Lo usano anche gli archivi.
pub(crate) fn flatten(
    text: &str,
    source_name: &str,
    about: &str,
    report: &mut ImportReport,
) -> Result<String, PluginError> {
    let mut sink = TreeSink::default();
    xml_helper::parse_str(text, &mut sink)
        .map_err(|e| bad_args(format!("`{source_name}`: {e}")))?;
    if sink.lines.is_empty() && !sink.truncated {
        return Err(bad_args(format!("`{source_name}`: no text content found")));
    }
    if sink.truncated {
        report
            .log
            .push(notes::warning(XML_TRUNCATED, Vec::new()).about(about.to_string()));
    }
    Ok(sink.lines)
}

#[derive(Default)]
pub struct GenericXmlImport;

impl GenericXmlImport {
    pub fn boxed() -> Box<dyn ImportProvider> {
        Box::new(GenericXmlImport)
    }
}

impl ImportProvider for GenericXmlImport {
    fn can_handle(&self, source: &ImportSource) -> bool {
        match source.extension().as_deref() {
            Some("xml" | "opml") => true,
            Some(_) => false,
            None => media_base(source.media_type.as_deref())
                .is_some_and(|m| matches!(m, "text/xml" | "application/xml")),
        }
    }

    fn import(
        &mut self,
        source: &ImportSource,
        request: &ImportRequest,
        host: &mut dyn HostApi,
    ) -> Result<ImportReport, PluginError> {
        let text = source.text(host)?;
        // OPML outlines get headings; everything else gets bullets.
        let is_opml = source.extension().as_deref() == Some("opml") || text.contains("<outline");
        let mut report = ImportReport::new(request.mode);
        let stem = source.stem().unwrap_or("imported");
        let wanted = request.destination(&format!("{stem}.md"));
        let (doc, outcome) =
            resolve_destination(host, request, wanted, &source.name, &mut report.log);
        let markdown = if is_opml {
            opml_to_markdown(&text, &source.name, &mut report)?
        } else {
            let body = flatten(&text, &source.name, &source.name, &mut report)?;
            format!(
                "---\ntitle: {}\nsource_file: {}\n---\n\n{body}\n",
                crate::common::yaml_scalar(stem),
                crate::common::yaml_scalar(&source.name),
            )
        };
        write_doc(
            host,
            request,
            &doc,
            &markdown,
            outcome,
            &source.name,
            &mut report,
        )?;
        Ok(report)
    }
}

struct OutlineCollector {
    depth: usize,
    lines: Vec<String>,
    truncated: bool,
}

impl xml_helper::XmlSink for OutlineCollector {
    fn start(&mut self, tag: &xml_helper::OpenTag) -> Result<(), PluginError> {
        if tag.name == "outline" {
            let text = tag
                .attrs
                .iter()
                .find(|(k, _)| k == "text")
                .map(|(_, v)| v.clone())
                .unwrap_or_default();
            let url = tag
                .attrs
                .iter()
                .find(|(k, _)| k == "url" || k == "xmlUrl")
                .map(|(_, v)| v.clone());
            if self.lines.len() > 10_000 {
                self.truncated = true;
                return Ok(());
            }
            if !text.is_empty() {
                let hashes = "#".repeat((self.depth + 1).min(6));
                match url {
                    Some(u) if !u.is_empty() => self.lines.push(format!("{hashes} [{text}]({u})")),
                    _ => self.lines.push(format!("{hashes} {text}")),
                }
            }
            self.depth += 1;
        }
        Ok(())
    }
    fn text(&mut self, _t: &str) -> Result<(), PluginError> {
        Ok(())
    }
    fn end(&mut self, name: &str) -> Result<(), PluginError> {
        if name == "outline" {
            self.depth = self.depth.saturating_sub(1);
        }
        Ok(())
    }
}

fn opml_to_markdown(
    text: &str,
    source_name: &str,
    report: &mut ImportReport,
) -> Result<String, PluginError> {
    let mut c = OutlineCollector {
        depth: 0,
        lines: Vec::new(),
        truncated: false,
    };
    xml_helper::parse_str(text, &mut c).map_err(|e| bad_args(format!("`{source_name}`: {e}")))?;
    if c.lines.is_empty() {
        // No outlines: fall back to the generic flattening, reported.
        let body = flatten(text, source_name, source_name, report)?;
        report
            .log
            .push(notes::info(OPML_FLATTENED, Vec::new()).about(source_name.to_string()));
        return Ok(format!(
            "---\ntitle: {}\nsource_file: {}\n---\n\n{body}\n",
            crate::common::yaml_scalar(source_name),
            crate::common::yaml_scalar(source_name),
        ));
    }
    if c.truncated {
        report
            .log
            .push(notes::warning(OPML_TRUNCATED, Vec::new()).about(source_name.to_string()));
    }
    Ok(format!(
        "---\ntitle: {}\nsource_file: {}\n---\n\n{}\n",
        crate::common::yaml_scalar(source_name),
        crate::common::yaml_scalar(source_name),
        c.lines.join("\n")
    ))
}
