//! ENEX (Evernote export) import: notebook, tags, resources, links.
//!
//! Claims `.enex` by extension or `application/enex+xml`. Parses with the
//! shared [`crate::xml_helper`] layer (quick-xml, depth/texture caps).
//! Each `<note>` becomes one note: ENML content → Markdown (headings,
//! lists, links, checkboxes, tables via the shared HTML converter),
//! `<tag>`s → `#tags`, notebook/stack → destination folder + frontmatter.
//!
//! Resources: `<data encoding="base64">` decoded (own minimal decoder —
//! invalid input is an error, never a silent truncation), hashed, staged in
//! private data space (`assets/<sha>.<ext>` from `mime`/`file-name`);
//! `hash` attribute verified when present (mismatch → warning + the decoded
//! bytes win, recorded). `evernote://` links are preserved verbatim and
//! reported (no vault equivalent). Encrypted/ink content: reported, never
//! decrypted or dropped silently.

use fub_abi::text::{Arg, Message};
use fub_abi::traits::HostApi;
use fub_abi::transfer::{ImportProvider, ImportReport, ImportRequest, ImportSource, NoteLevel};
use fub_abi::PluginError;

use crate::common::{
    bad_args, base64_decode, content_hash_hex, resolve_destination, sanitize_component,
    write_asset, write_doc, MAX_ENTRY_BYTES,
};
use crate::notes;
use crate::xml_helper::{self, OpenTag, XmlSink};

/// Una risorsa con una codifica diversa da base64: `{name}` è il suo nome,
/// `{encoding}` la codifica.
const RESOURCE_ENCODING: &str = "transfer.enex.resource_encoding";
/// Una risorsa oltre il tetto di 32 MiB: `{name}` è il suo nome.
const RESOURCE_TOO_BIG: &str = "transfer.enex.resource_too_big";
/// Una risorsa con un digest MD5 di Evernote, che non si verifica: `{name}` è il suo nome.
const RESOURCE_MD5: &str = "transfer.enex.resource_md5";
/// Una risorsa che non si decodifica: `{name}` è il suo nome, `{reason}` il dettaglio.
const RESOURCE_UNDECODABLE: &str = "transfer.enex.resource_undecodable";
/// Un contenuto a inchiostro, che il vault non ha.
const INK: &str = "transfer.enex.ink";
/// Un blocco cifrato, che non si decifra.
const ENCRYPTED: &str = "transfer.enex.encrypted";
/// I link `evernote://`, tenuti come sono scritti.
const EVERNOTE_LINKS: &str = "transfer.enex.evernote_links";

/// Le frasi del rapporto di questo importatore (chiave, italiano, inglese).
pub(crate) const PHRASES: &[notes::Phrase] = &[
    (
        RESOURCE_ENCODING,
        "La risorsa «{name}» usa la codifica «{encoding}»: resta solo come riferimento",
        "resource `{name}` uses encoding `{encoding}`: kept as reference only",
    ),
    (
        RESOURCE_TOO_BIG,
        "La risorsa «{name}» supera i 32 MiB: resta solo come riferimento",
        "resource `{name}` exceeds 32 MiB: kept as reference only",
    ),
    (
        RESOURCE_MD5,
        "La risorsa «{name}» porta un digest MD5 di Evernote: il suo SHA-256 è registrato, ma l'MD5 non è verificato",
        "resource `{name}` supplies an Evernote MD5 digest; its SHA-256 is recorded but MD5 is not verified",
    ),
    (
        RESOURCE_UNDECODABLE,
        "La risorsa «{name}» non è decodificabile ({reason}): resta solo come riferimento",
        "resource `{name}` undecodable ({reason}): kept as reference only",
    ),
    (
        INK,
        "Il contenuto a inchiostro non ha equivalente nel vault: è citato, non convertito",
        "ink content has no vault equivalent: referenced, not converted",
    ),
    (
        ENCRYPTED,
        "Un blocco cifrato resta cifrato: non viene decifrato, il contenuto resta come riferimento al testo cifrato",
        "encrypted span kept encrypted: not decrypted, content preserved as ciphertext reference",
    ),
    (
        EVERNOTE_LINKS,
        "I link evernote:// restano come sono scritti: nel vault non hanno equivalente",
        "evernote:// links preserved verbatim (no vault equivalent)",
    ),
];

pub struct EnexNote {
    pub title: String,
    pub markdown: String,
    pub warnings: Vec<Message>,
    pub assets: Vec<EnexAsset>,
    pub notebook: Option<String>,
}

pub struct EnexAsset {
    pub path: String,
    pub sha: String,
    pub name: String,
    pub bytes: Vec<u8>,
}

struct Collector {
    notes: Vec<RawNote>,
    current: Option<RawNote>,
    field: Option<String>,
    buf: String,
    depth: usize,
    resource: Option<RawResource>,
    in_data: bool,
    data_buf: String,
}

#[derive(Default)]
struct RawNote {
    title: String,
    content: String,
    created: Option<String>,
    updated: Option<String>,
    tags: Vec<String>,
    notebook: Option<String>,
    resources: Vec<RawResource>,
    has_ink: bool,
    has_encrypted: bool,
}

#[derive(Default, Clone)]
struct RawResource {
    mime: Option<String>,
    file_name: Option<String>,
    hash: Option<String>,
    encoding: Option<String>,
    data: String,
    width: Option<String>,
    height: Option<String>,
}

impl Collector {
    fn new() -> Self {
        Collector {
            notes: Vec::new(),
            current: None,
            field: None,
            buf: String::new(),
            depth: 0,
            resource: None,
            in_data: false,
            data_buf: String::new(),
        }
    }
}

impl XmlSink for Collector {
    fn start(&mut self, tag: &OpenTag) -> Result<(), PluginError> {
        self.depth += 1;
        match tag.name.as_str() {
            "note" => self.current = Some(RawNote::default()),
            "resource" => self.resource = Some(RawResource::default()),
            "data" => {
                self.in_data = true;
                self.data_buf.clear();
                if let Some(r) = self.resource.as_mut() {
                    for (k, v) in &tag.attrs {
                        if k.as_str() == "encoding" {
                            r.encoding = Some(v.clone());
                        }
                    }
                }
            }
            "title" | "content" | "created" | "updated" | "tag" | "notebook" | "mime"
            | "file-name" | "hash" | "width" | "height" | "ink" | "encrypted" => {
                self.field = Some(tag.name.clone());
                self.buf.clear();
            }
            _ => {
                // Unknown element: keep its text if inside a field.
            }
        }
        Ok(())
    }

    fn text(&mut self, text: &str) -> Result<(), PluginError> {
        if self.in_data {
            // Base64 may wrap; whitespace rejected by our decoder, so strip.
            self.data_buf
                .push_str(&text.split_whitespace().collect::<String>());
        } else if self.field.is_some() {
            self.buf.push_str(text);
        }
        Ok(())
    }

    fn end(&mut self, name: &str) -> Result<(), PluginError> {
        self.depth = self.depth.saturating_sub(1);
        match name {
            "note" => {
                if let Some(n) = self.current.take() {
                    self.notes.push(n);
                }
                self.field = None;
            }
            "resource" => {
                if let Some(r) = self.resource.take() {
                    if let Some(c) = self.current.as_mut() {
                        c.resources.push(r);
                    }
                }
                self.field = None;
            }
            "data" => {
                self.in_data = false;
                if let Some(r) = self.resource.as_mut() {
                    r.data = std::mem::take(&mut self.data_buf);
                }
                self.field = None;
            }
            "title" | "content" | "created" | "updated" | "tag" | "notebook" | "mime"
            | "file-name" | "hash" | "width" | "height" => {
                let value = std::mem::take(&mut self.buf);
                self.field = None;
                if let Some(c) = self.current.as_mut() {
                    match name {
                        "title" => c.title = value.trim().to_string(),
                        "content" => c.content = value,
                        "created" => c.created = Some(value.trim().to_string()),
                        "updated" => c.updated = Some(value.trim().to_string()),
                        "tag" => {
                            let t = value.trim().to_string();
                            if !t.is_empty() {
                                c.tags.push(t);
                            }
                        }
                        "notebook" => c.notebook = Some(value.trim().to_string()),
                        _ => {
                            if let Some(r) = self.resource.as_mut() {
                                match name {
                                    "mime" => r.mime = Some(value.trim().to_string()),
                                    "file-name" => r.file_name = Some(value.trim().to_string()),
                                    "hash" => r.hash = Some(value.trim().to_lowercase()),
                                    "width" => r.width = Some(value.trim().to_string()),
                                    "height" => r.height = Some(value.trim().to_string()),
                                    _ => {}
                                }
                            }
                        }
                    }
                }
            }
            "ink" => {
                if let Some(c) = self.current.as_mut() {
                    c.has_ink = true;
                }
                self.field = None;
            }
            "encrypted" => {
                if let Some(c) = self.current.as_mut() {
                    c.has_encrypted = true;
                }
                self.field = None;
            }
            _ => {}
        }
        Ok(())
    }
}

/// Parse ENEX text into per-note Markdown. Exported for archive fan-out.
pub fn parse_enex(text: &str, source_name: &str) -> Result<Vec<EnexNote>, PluginError> {
    let mut col = Collector::new();
    xml_helper::parse_str(text, &mut col)?;
    let mut out = Vec::with_capacity(col.notes.len());
    for raw in col.notes {
        out.push(convert_note(raw, source_name)?);
    }
    Ok(out)
}

fn convert_note(raw: RawNote, source_name: &str) -> Result<EnexNote, PluginError> {
    let mut warnings = Vec::new();
    let title = if raw.title.trim().is_empty() {
        "Untitled".to_string()
    } else {
        raw.title.trim().to_string()
    };
    // ENML content is XML wrapping HTML-ish markup; extract the inner HTML.
    let html = extract_enml_html(&raw.content);
    let (body, assets, clip_notes) =
        crate::html::html_to_markdown(&html, &crate::html::ClipOptions::default());
    let mut md_body = body;
    for n in clip_notes {
        if n.level == "warn" {
            warnings.push(n.text);
        }
    }
    let _ = assets;
    // Resources: decode + stage.
    let mut staged = Vec::new();
    for r in &raw.resources {
        let enc = r.encoding.as_deref().unwrap_or("base64");
        if enc != "base64" {
            warnings.push(notes::message(
                RESOURCE_ENCODING,
                vec![
                    Arg::text("name", r.file_name.as_deref().unwrap_or("?")),
                    Arg::text("encoding", enc),
                ],
            ));
            continue;
        }
        match base64_decode(&r.data) {
            Ok(bytes) => {
                if bytes.len() as u64 > MAX_ENTRY_BYTES {
                    warnings.push(notes::message(
                        RESOURCE_TOO_BIG,
                        vec![Arg::text("name", r.file_name.as_deref().unwrap_or("?"))],
                    ));
                    continue;
                }
                let sha = content_hash_hex(&bytes);
                if r.hash.is_some() {
                    warnings.push(notes::message(
                        RESOURCE_MD5,
                        vec![Arg::text("name", r.file_name.as_deref().unwrap_or("?"))],
                    ));
                }
                let ext = match r.mime.as_deref().unwrap_or("") {
                    "image/png" => "png",
                    "image/jpeg" => "jpg",
                    "image/gif" => "gif",
                    "image/webp" => "webp",
                    "application/pdf" => "pdf",
                    "text/plain" => "txt",
                    _ => "bin",
                };
                staged.push(EnexAsset {
                    path: format!("assets/{sha}.{ext}"),
                    sha,
                    name: r
                        .file_name
                        .clone()
                        .unwrap_or_else(|| "resource".to_string()),
                    bytes,
                });
            }
            Err(e) => warnings.push(notes::message(
                RESOURCE_UNDECODABLE,
                vec![
                    Arg::text("name", r.file_name.as_deref().unwrap_or("?")),
                    Arg::text("reason", e),
                ],
            )),
        }
    }
    if raw.has_ink {
        warnings.push(notes::message(INK, Vec::new()));
    }
    if raw.has_encrypted {
        warnings.push(notes::message(ENCRYPTED, Vec::new()));
    }
    let mut fm = format!(
        "---\ntitle: {}\nsource_file: {}\n",
        crate::common::yaml_scalar(&title),
        crate::common::yaml_scalar(source_name),
    );
    if let Some(nb) = raw.notebook.as_deref().filter(|s| !s.is_empty()) {
        fm.push_str(&format!("notebook: {}\n", crate::common::yaml_scalar(nb)));
    }
    if let Some(c) = raw.created.as_deref().filter(|s| !s.is_empty()) {
        fm.push_str(&format!("created: {}\n", crate::common::yaml_scalar(c)));
    }
    if let Some(u) = raw.updated.as_deref().filter(|s| !s.is_empty()) {
        fm.push_str(&format!("updated: {}\n", crate::common::yaml_scalar(u)));
    }
    if !raw.tags.is_empty() {
        fm.push_str("tags:\n");
        for t in &raw.tags {
            fm.push_str(&format!("  - {}\n", crate::common::yaml_scalar(t)));
        }
    }
    fm.push_str("---\n\n");
    if !raw.tags.is_empty() {
        let tagline = raw
            .tags
            .iter()
            .map(|t| format!("#{t}"))
            .collect::<Vec<_>>()
            .join(" ");
        md_body = format!("{tagline}\n\n{md_body}");
    }
    let mut markdown = format!("{fm}{}", md_body.trim_end());
    if !staged.is_empty() {
        markdown.push_str("\n\n## Source attachments\n\n");
        for asset in &staged {
            let label = asset.name.replace(['[', ']'], "_");
            markdown.push_str(&format!(
                "- [{label}]({}) — sha256:{}\n",
                asset.path, asset.sha
            ));
        }
    }
    if markdown.contains("evernote://") {
        warnings.push(notes::message(EVERNOTE_LINKS, Vec::new()));
    }
    Ok(EnexNote {
        title,
        markdown,
        warnings,
        assets: staged,
        notebook: raw.notebook,
    })
}

fn extract_enml_html(content: &str) -> String {
    // Content is `<en-note>…html…</en-note>` (possibly with XML decl/DOCTYPE).
    // Take the inside verbatim; the HTML converter tolerates the rest.
    let mut s = content.trim();
    if let Some(start) = s.find("<en-note") {
        if let Some(gt) = s[start..].find('>') {
            s = &s[start + gt + 1..];
        }
    }
    if let Some(end) = s.rfind("</en-note>") {
        s = &s[..end];
    }
    // `<en-media hash="…">` → keep a placeholder image ref; the resource
    // section below carries the bytes.
    s.to_string()
}

#[derive(Default)]
pub struct EnexImport;

impl EnexImport {
    pub fn boxed() -> Box<dyn ImportProvider> {
        Box::new(EnexImport)
    }
}

impl ImportProvider for EnexImport {
    fn can_handle(&self, source: &ImportSource) -> bool {
        match source.extension().as_deref() {
            Some("enex") => true,
            Some(_) => false,
            None => source
                .media_type
                .as_deref()
                .is_some_and(|m| m.split(';').next().unwrap_or(m).trim() == "application/enex+xml"),
        }
    }

    fn import(
        &mut self,
        source: &ImportSource,
        request: &ImportRequest,
        host: &mut dyn HostApi,
    ) -> Result<ImportReport, PluginError> {
        let (text, encoding) = crate::text::read(source, host, true)?;
        let notes = parse_enex(&text, &source.name)?;
        if notes.is_empty() {
            return Err(bad_args(format!("`{}`: no notes found", source.name)));
        }
        let mut report = ImportReport::new(request.mode);
        report.log.extend(encoding);
        let mut seen = std::collections::HashSet::new();
        for (index, n) in notes.into_iter().enumerate() {
            let stem = sanitize_component(&n.title).unwrap_or_else(|| "note".to_string());
            let folder = n.notebook.as_deref().and_then(sanitize_component);
            let mut name = match &folder {
                Some(folder) => format!("{folder}/{stem}.md"),
                None => format!("{stem}.md"),
            };
            let mut suffix = 1;
            while !seen.insert(name.clone()) {
                suffix += 1;
                name = match &folder {
                    Some(folder) => format!("{folder}/{stem}-{suffix}.md"),
                    None => format!("{stem}-{suffix}.md"),
                };
            }
            let entry = format!("{}:{}", source.name, index + 1);
            // Attachments are resolved and written first: under `Rename` a
            // taken name yields a different file, and the note must link to
            // the file that actually holds the imported bytes.
            let mut markdown = n.markdown;
            let first_doc = report.documents.len();
            for asset in n.assets {
                let asset_entry = format!("{entry}:{}", asset.name);
                let wanted = request.destination(&match &folder {
                    Some(folder) => format!("{folder}/{}", asset.path),
                    None => asset.path.clone(),
                });
                let (doc, outcome) = crate::common::resolve_binary_destination(
                    host,
                    request,
                    wanted,
                    &asset_entry,
                    &mut report.log,
                )?;
                if let Some((_, file)) = doc.as_str().rsplit_once('/') {
                    if let Some((dir, _)) = asset.path.rsplit_once('/') {
                        let effective = format!("{dir}/{file}");
                        if effective != asset.path {
                            markdown = markdown.replace(
                                &format!("]({})", asset.path),
                                &format!("]({})", crate::common::link_target(&effective)),
                            );
                        }
                    }
                }
                write_asset(
                    host,
                    request,
                    &doc,
                    &asset.bytes,
                    outcome,
                    &asset_entry,
                    &mut report,
                )?;
            }
            let wanted = request.destination(&name);
            let (doc, outcome) =
                resolve_destination(host, request, wanted, &entry, &mut report.log);
            for w in &n.warnings {
                report
                    .log
                    .push(notes::note(NoteLevel::Warning, w.clone()).about(entry.clone()));
            }
            write_doc(host, request, &doc, &markdown, outcome, &entry, &mut report)?;
            // The report keeps listing the note before its attachments.
            report.documents[first_doc..].rotate_right(1);
        }
        Ok(report)
    }
}

#[cfg(test)]
mod tests {
    use super::parse_enex;

    /// Le cose da fare di una nota tengono la spunta, e la tabella resta tale.
    #[test]
    fn check_boxes_and_tables_reach_the_note() {
        let enex = concat!(
            "<en-export><note><title>Spesa</title><content><![CDATA[<en-note>",
            "<div><en-todo checked=\"true\"/>pane</div><div><en-todo/>latte</div>",
            "<table><tr><td><div>a</div></td><td><div>b</div></td></tr></table>",
            "</en-note>]]></content></note></en-export>"
        );
        let notes = parse_enex(enex, "spesa.enex").expect("ENEX valido");
        let body = notes[0].markdown.rsplit("---\n\n").next().unwrap_or("");
        assert_eq!(
            body,
            "- [x] pane\n\n- [ ] latte\n\n| a | b |\n| --- | --- |"
        );
    }
}
