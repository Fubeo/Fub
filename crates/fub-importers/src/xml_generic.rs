//! Generic XML/OPML import plus the shared `flatten` helper.
//!
//! Claims `.xml`/`.opml` by extension or `text/xml`/`application/xml`
//! without an extension. Element text and attributes flatten to
//! `- \`path\`: value` bullets (attributes as `path@name`), hierarchy kept
//! in frontmatter `source_path`. An OPML file (`.opml`, or a root `<opml>`)
//! renders its outlines (`<outline text="…">`) as Markdown headings by depth,
//! each followed by its note (`_note`) and by the attributes a heading cannot
//! carry. Nothing disappears: unmapped constructs stay as source text or are
//! reported per entry.

use fub_abi::text::Arg;
use fub_abi::traits::HostApi;
use fub_abi::transfer::{ImportProvider, ImportReport, ImportRequest, ImportSource};
use fub_abi::PluginError;

use crate::common::{bad_args, resolve_destination, write_doc};
use crate::notes;
use crate::xml_helper::{self, OpenTag, TreeSink};

/// Un OPML senza elementi `outline`: il file è stato appiattito in modo generico.
const OPML_FLATTENED: &str = "transfer.opml.flattened";
/// Un OPML con più di 10 000 elementi `outline`: il resto non entra.
const OPML_TRUNCATED: &str = "transfer.opml.truncated";
/// I dati di `<head>` di un OPML che la nota non porta.
const OPML_HEAD: &str = "transfer.opml.head";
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
        OPML_HEAD,
        "Dati dell'intestazione OPML rimasti fuori dalla nota: {names}",
        "OPML head data left out of the note: {names}",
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
        let (text, encoding) = crate::text::read(source, host, true)?;
        // OPML outlines get headings; everything else gets bullets. An `.xml` is
        // OPML by its root: an `<outline>` inside another format is that format's.
        let is_opml = source.extension().as_deref() == Some("opml")
            || xml_helper::root_name(&text).as_deref() == Some("opml");
        let mut report = ImportReport::new(request.mode);
        report.log.extend(encoding);
        let stem = source.stem().unwrap_or("imported");
        let wanted = request.destination(&format!("{stem}.md"));
        let (doc, outcome) =
            resolve_destination(host, request, wanted, &source.name, &mut report.log);
        let markdown = if is_opml {
            opml_to_markdown(&text, &source.name, &source.name, &source.name, &mut report)?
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

const MAX_OUTLINES: usize = 10_000;

#[derive(Default)]
struct OutlineCollector {
    /// Gli elementi aperti, radice compresa.
    path: Vec<String>,
    depth: usize,
    outlines: usize,
    lines: Vec<String>,
    /// Testo fra un tag e l'altro: OPML non ne prevede, ma se c'è si tiene.
    run: String,
    /// Le voci di `<head>`, nell'ordine del file.
    head: Vec<(String, String)>,
    truncated: bool,
}

impl OutlineCollector {
    fn end_run(&mut self) {
        let run = std::mem::take(&mut self.run);
        let text = run.trim();
        if text.is_empty() {
            return;
        }
        if self.path.get(1).is_some_and(|name| name == "head") {
            let name = self.path[2..].join("/");
            self.head.push((name, text.to_string()));
        } else if !self.truncated {
            self.paragraph(text);
        }
    }

    fn paragraph(&mut self, text: &str) {
        self.lines.push(format!("\n{text}\n"));
    }

    fn outline(&mut self, tag: &OpenTag) {
        let attr = |name: &str| {
            tag.attrs
                .iter()
                .find(|(k, _)| k == name)
                .map(|(_, v)| v.trim())
                .filter(|v| !v.is_empty())
        };
        let (label_from, whole) = match (attr("text"), attr("title")) {
            (Some(text), _) => ("text", text),
            (None, Some(title)) => ("title", title),
            (None, None) => ("", ""),
        };
        // Un titolo Markdown sta su una riga: le altre righe vanno sotto.
        let (label, rest) = whole.split_once('\n').unwrap_or((whole, ""));
        let (url_from, url) = match (attr("url"), attr("xmlUrl")) {
            (Some(url), _) => ("url", url),
            (None, Some(url)) => ("xmlUrl", url),
            (None, None) => ("", ""),
        };
        let hashes = "#".repeat((self.depth + 1).min(6));
        match (label.trim(), url) {
            ("", "") => {}
            (label, "") => self.lines.push(format!("{hashes} {label}")),
            (label, url) => {
                let label = if label.is_empty() { url } else { label };
                self.lines.push(format!("{hashes} {}", link(label, url)));
            }
        }
        if !rest.trim().is_empty() {
            self.paragraph(rest.trim());
        }
        if let Some(note) = attr("_note") {
            self.paragraph(note);
        }
        let left: Vec<String> = tag
            .attrs
            .iter()
            .map(|(name, value)| (name.as_str(), value.trim()))
            .filter(|(name, value)| {
                !value.is_empty()
                    && *name != label_from
                    && *name != url_from
                    && *name != "_note"
                    && !(*name == "title" && *value == whole)
                    // Lo dice già il collegamento del titolo.
                    && !(*name == "type" && matches!(*value, "rss" | "link") && !url.is_empty())
            })
            .map(|(name, value)| format!("- `{name}`: {}", value.replace('\n', "\n  ")))
            .collect();
        if !left.is_empty() {
            self.paragraph(&left.join("\n"));
        }
    }
}

/// Un collegamento Markdown che regge parentesi e spazi da tutti e due i lati.
fn link(label: &str, url: &str) -> String {
    let label = label.replace('[', "\\[").replace(']', "\\]");
    if url.contains(['(', ')', ' ']) {
        format!(
            "[{label}](<{}>)",
            url.replace('<', "%3C").replace('>', "%3E")
        )
    } else {
        format!("[{label}]({url})")
    }
}

impl xml_helper::XmlSink for OutlineCollector {
    fn start(&mut self, tag: &OpenTag) -> Result<(), PluginError> {
        self.end_run();
        self.path.push(tag.name.clone());
        if tag.name == "outline" {
            self.outlines += 1;
            if self.outlines > MAX_OUTLINES {
                self.truncated = true;
            } else {
                self.outline(tag);
            }
            self.depth += 1;
        }
        Ok(())
    }
    fn text(&mut self, text: &str) -> Result<(), PluginError> {
        self.run.push_str(text);
        Ok(())
    }
    fn end(&mut self, name: &str) -> Result<(), PluginError> {
        self.end_run();
        self.path.pop();
        if name == "outline" {
            self.depth = self.depth.saturating_sub(1);
        }
        Ok(())
    }
}

/// La nota di un OPML. `untitled` è il titolo di quando l'intestazione non ne ha
/// uno, `about` la voce di cui parla il rapporto. Lo usano anche gli archivi.
pub(crate) fn opml_to_markdown(
    text: &str,
    source_name: &str,
    untitled: &str,
    about: &str,
    report: &mut ImportReport,
) -> Result<String, PluginError> {
    let mut c = OutlineCollector::default();
    xml_helper::parse_str(text, &mut c).map_err(|e| bad_args(format!("`{source_name}`: {e}")))?;
    if c.outlines == 0 {
        // No outlines: fall back to the generic flattening, reported.
        let body = flatten(text, source_name, about, report)?;
        report
            .log
            .push(notes::info(OPML_FLATTENED, Vec::new()).about(about.to_string()));
        return Ok(format!(
            "---\ntitle: {}\nsource_file: {}\n---\n\n{body}\n",
            crate::common::yaml_scalar(untitled),
            crate::common::yaml_scalar(source_name),
        ));
    }
    if c.truncated {
        report
            .log
            .push(notes::warning(OPML_TRUNCATED, Vec::new()).about(about.to_string()));
    }
    let mut title = untitled;
    let mut dates = String::new();
    let mut left: Vec<&str> = Vec::new();
    for (name, value) in &c.head {
        match name.as_str() {
            "title" => title = value,
            "dateCreated" => {
                dates.push_str(&format!("created: {}\n", crate::common::yaml_scalar(value)))
            }
            "dateModified" => {
                dates.push_str(&format!("updated: {}\n", crate::common::yaml_scalar(value)))
            }
            other => left.push(other),
        }
    }
    if !left.is_empty() {
        report.log.push(
            notes::warning(OPML_HEAD, vec![Arg::text("names", left.join(", "))])
                .about(about.to_string()),
        );
    }
    Ok(format!(
        "---\ntitle: {}\nsource_file: {}\n{dates}---\n\n{}\n",
        crate::common::yaml_scalar(title),
        crate::common::yaml_scalar(source_name),
        c.lines.join("\n").trim()
    ))
}
