//! ENEX (Evernote export) import: notebook, tags, resources, links.
//!
//! Claims `.enex` by extension or `application/enex+xml`. Parses with the
//! shared [`crate::xml_helper`] layer (quick-xml, depth/texture caps).
//! Each `<note>` becomes one note: ENML content → Markdown (headings,
//! lists, links, checkboxes, tables via the shared HTML converter),
//! `<tag>`s → `tags`, notebook/stack → destination folder + frontmatter,
//! `<task>`s → check boxes where the note shows their group.
//!
//! Resources: `<data encoding="base64">` decoded (own minimal decoder —
//! invalid input is an error, never a silent truncation), hashed, staged in
//! private data space (`assets/<sha>.<ext>` from `mime`/`file-name`);
//! `<en-media hash>` names one by its MD5 and becomes the link at that place;
//! only a resource the text never shows is listed at the end. `evernote://` links are preserved verbatim and
//! reported (no vault equivalent). Encrypted/ink content: reported, never
//! decrypted or dropped silently.

mod enml;

use std::collections::HashMap;

use fub_abi::text::{Arg, Message};
use fub_abi::traits::HostApi;
use fub_abi::transfer::{ImportProvider, ImportReport, ImportRequest, ImportSource, NoteLevel};
use fub_abi::PluginError;
use md5::Digest;

use crate::common::{
    base64_decode, content_hash_hex, resolve_destination, sanitize_component, write_asset,
    write_doc, MAX_ENTRY_BYTES,
};
use crate::notes;
use crate::source_errors::{self as errors, bad_file};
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
/// Un allegato citato nel testo che il file non porta.
const MEDIA_MISSING: &str = "transfer.enex.media_missing";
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
        MEDIA_MISSING,
        "Il testo cita allegati che il file non contiene: al loro posto non c'è niente",
        "the text shows attachments the file does not carry: their place is empty",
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
    pub image: bool,
    pub bytes: Vec<u8>,
}

impl EnexAsset {
    /// L'allegato al suo posto nel testo: un'immagine si vede, il resto è un
    /// link col nome del file.
    fn link(&self) -> String {
        let label: String = self
            .name
            .chars()
            .map(|c| if "[]|<>\\`\n".contains(c) { '_' } else { c })
            .collect();
        let bang = if self.image { "!" } else { "" };
        format!("{bang}[{label}]({})", self.path)
    }
}

struct Collector {
    notes: Vec<RawNote>,
    current: Option<RawNote>,
    field: Option<String>,
    buf: String,
    /// Gli elementi aperti, dal più esterno.
    path: Vec<String>,
    task: Option<RawTask>,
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
    /// Proprietà senza un posto loro: chiave e valore.
    properties: Vec<(&'static str, String)>,
    tasks: Vec<RawTask>,
    has_ink: bool,
    has_encrypted: bool,
}

/// Un'attività (`<task>`): sta accanto al testo, che ne dice solo il gruppo.
#[derive(Default)]
struct RawTask {
    title: String,
    group: String,
    weight: String,
    done: bool,
    due: String,
    zone: String,
}

impl RawTask {
    fn markdown(&self) -> String {
        let title = self.title.split_whitespace().collect::<Vec<_>>().join(" ");
        let due = task_day(&self.due, &self.zone)
            .map(|day| format!(" 📅 {day}"))
            .unwrap_or_default();
        format!("- [{}] {title}{due}", if self.done { "x" } else { " " })
    }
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
            path: Vec::new(),
            task: None,
            resource: None,
            in_data: false,
            data_buf: String::new(),
        }
    }
}

impl XmlSink for Collector {
    fn start(&mut self, tag: &OpenTag) -> Result<(), PluginError> {
        self.path.push(tag.name.clone());
        match tag.name.as_str() {
            "task" => self.task = Some(RawTask::default()),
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
            "title"
            | "content"
            | "created"
            | "updated"
            | "tag"
            | "notebook"
            | "mime"
            | "file-name"
            | "hash"
            | "width"
            | "height"
            | "ink"
            | "encrypted"
            | "source-url"
            | "author"
            | "reminder-time"
            | "taskStatus"
            | "taskGroupNoteLevelID"
            | "sortWeight"
            | "dueDate"
            | "timeZone" => {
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
        self.path.pop();
        // Un'attività ha titolo e date sue, che non sono quelli della nota.
        if let (Some(task), false) = (self.task.as_mut(), name == "task") {
            let value = std::mem::take(&mut self.buf);
            self.field = None;
            if self.path.last().is_some_and(|parent| parent == "task") {
                let value = value.trim().to_string();
                match name {
                    "title" => task.title = value,
                    "taskStatus" => task.done = value == "completed",
                    "taskGroupNoteLevelID" => task.group = value,
                    "sortWeight" => task.weight = value,
                    "dueDate" => task.due = value,
                    "timeZone" => task.zone = value,
                    _ => {}
                }
            }
            return Ok(());
        }
        match name {
            "task" => {
                if let (Some(task), Some(note)) = (self.task.take(), self.current.as_mut()) {
                    if !task.title.is_empty() {
                        note.tasks.push(task);
                    }
                }
            }
            "source-url" | "author" | "reminder-time" => {
                let value = std::mem::take(&mut self.buf).trim().to_string();
                self.field = None;
                // Anche una risorsa ha il suo `source-url`.
                let of_note = self.path.last().is_some_and(|p| p == "note-attributes");
                if let Some(note) = self.current.as_mut().filter(|_| of_note) {
                    if !value.is_empty() {
                        note.properties.push(match name {
                            "source-url" => ("source_url", value),
                            "author" => ("author", value),
                            _ => ("source_reminder", moment(&value)),
                        });
                    }
                }
            }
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
    xml_helper::parse_str(text, source_name, &mut col)?;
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
    let mut staged: Vec<EnexAsset> = Vec::new();
    let mut by_md5: HashMap<String, usize> = HashMap::new();
    let mut undecoded = false;
    let mut has_ink = raw.has_ink;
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
            undecoded = true;
            continue;
        }
        match base64_decode(&r.data) {
            Ok(bytes) => {
                if bytes.len() as u64 > MAX_ENTRY_BYTES {
                    warnings.push(notes::message(
                        RESOURCE_TOO_BIG,
                        vec![Arg::text("name", r.file_name.as_deref().unwrap_or("?"))],
                    ));
                    undecoded = true;
                    continue;
                }
                let sha = content_hash_hex(&bytes);
                if r.hash.is_some() {
                    warnings.push(notes::message(
                        RESOURCE_MD5,
                        vec![Arg::text("name", r.file_name.as_deref().unwrap_or("?"))],
                    ));
                }
                let ext = extension(r.mime.as_deref(), r.file_name.as_deref());
                if r.mime.as_deref() == Some("application/vnd.evernote.ink") {
                    has_ink = true;
                }
                let md5 = md5::Md5::digest(&bytes);
                let md5: String = md5.iter().map(|byte| format!("{byte:02x}")).collect();
                if by_md5.contains_key(&md5) {
                    continue;
                }
                by_md5.insert(md5, staged.len());
                staged.push(EnexAsset {
                    path: format!("assets/{sha}.{ext}"),
                    sha,
                    image: r.mime.as_deref().is_some_and(|m| m.starts_with("image/")),
                    name: r
                        .file_name
                        .clone()
                        .unwrap_or_else(|| "resource".to_string()),
                    bytes,
                });
            }
            Err(e) => {
                undecoded = true;
                warnings.push(notes::message(
                    RESOURCE_UNDECODABLE,
                    vec![
                        Arg::text("name", r.file_name.as_deref().unwrap_or("?")),
                        Arg::text("reason", e),
                    ],
                ));
            }
        }
    }
    let content = enml::prepare(&html, |hash| {
        by_md5.get(&hash.to_ascii_lowercase()).copied()
    });
    let html = &content.html;
    if content.missing && !undecoded {
        warnings.push(notes::message(MEDIA_MISSING, Vec::new()));
    }
    let (body, _, clip_notes) =
        crate::html::html_to_markdown(html, &crate::html::ClipOptions::default());
    let mut md_body = body;
    for n in clip_notes {
        if n.level == "warn" {
            warnings.push(n.text);
        }
    }
    if has_ink {
        warnings.push(notes::message(INK, Vec::new()));
    }
    if raw.has_encrypted || content.encrypted {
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
        fm.push_str(&format!(
            "created: {}\n",
            crate::common::yaml_scalar(&moment(c))
        ));
    }
    if let Some(u) = raw.updated.as_deref().filter(|s| !s.is_empty()) {
        fm.push_str(&format!(
            "updated: {}\n",
            crate::common::yaml_scalar(&moment(u))
        ));
    }
    for (key, value) in &raw.properties {
        fm.push_str(&format!("{key}: {}\n", crate::common::yaml_scalar(value)));
    }
    fm.push_str(&crate::common::tags_property(
        raw.tags.iter().map(String::as_str),
        &mut warnings,
    ));
    fm.push_str("---\n\n");
    for &index in &content.placed {
        md_body = md_body.replace(&enml::marker('m', index), &staged[index].link());
    }
    let mut tasks = raw.tasks;
    tasks.sort_by(|a, b| a.weight.cmp(&b.weight));
    for (index, group) in content.task_groups.iter().enumerate() {
        let (mine, others): (Vec<_>, Vec<_>) = tasks.into_iter().partition(|t| t.group == *group);
        tasks = others;
        md_body = md_body.replace(&enml::marker('t', index), &task_list(&mine));
    }
    // Le attività di un gruppo che il testo non mostra vanno in fondo.
    let mut markdown = format!("{fm}{}", md_body.trim());
    if !tasks.is_empty() {
        markdown.push_str(&format!("\n\n{}", task_list(&tasks)));
    }
    let unplaced: Vec<_> = staged
        .iter()
        .enumerate()
        .filter(|(index, _)| !content.placed.contains(index))
        .map(|(_, asset)| asset)
        .collect();
    if !unplaced.is_empty() {
        markdown.push_str("\n\n## Source attachments\n\n");
        for asset in unplaced {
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

/// L'estensione con cui un allegato si salva: dal tipo dichiarato, poi dal suo
/// nome. Senza, il file resterebbe un `.bin` che niente apre.
fn extension(mime: Option<&str>, name: Option<&str>) -> String {
    let known = match mime.unwrap_or("") {
        "image/png" => "png",
        "image/jpeg" | "image/jpg" => "jpg",
        "image/gif" => "gif",
        "image/webp" => "webp",
        "image/svg+xml" => "svg",
        "application/pdf" => "pdf",
        "text/plain" => "txt",
        "audio/mpeg" | "audio/mp3" => "mp3",
        "audio/wav" | "audio/x-wav" => "wav",
        "audio/mp4" | "audio/x-m4a" => "m4a",
        "video/mp4" => "mp4",
        _ => "",
    };
    if !known.is_empty() {
        return known.to_string();
    }
    name.and_then(|name| name.rsplit_once('.'))
        .map(|(_, ext)| ext.to_ascii_lowercase())
        .filter(|ext| {
            (1..=8).contains(&ext.len()) && ext.bytes().all(|b| b.is_ascii_alphanumeric())
        })
        .unwrap_or_else(|| "bin".to_string())
}

fn task_list(tasks: &[RawTask]) -> String {
    let lines: Vec<_> = tasks.iter().map(RawTask::markdown).collect();
    lines.join("\n")
}

/// Un istante di Evernote (`20240115T103000Z`), se esiste.
fn instant(raw: &str) -> Option<jiff::Timestamp> {
    let civil = jiff::civil::DateTime::strptime("%Y%m%dT%H%M%SZ", raw).ok()?;
    Some(civil.to_zoned(jiff::tz::TimeZone::UTC).ok()?.timestamp())
}

/// Un istante come lo legge una proprietà data e ora; ciò che non è un
/// istante resta com'è.
fn moment(raw: &str) -> String {
    instant(raw).map_or_else(|| raw.to_string(), |at| at.to_string())
}

/// Il giorno di una scadenza nel suo fuso: la mezzanotte di Roma in UTC è
/// ancora il giorno prima.
fn task_day(due: &str, zone: &str) -> Option<String> {
    let zone = jiff::tz::TimeZone::get(zone).unwrap_or(jiff::tz::TimeZone::UTC);
    Some(instant(due)?.to_zoned(zone).date().to_string())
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
            return Err(bad_file(errors::NOTHING_TO_IMPORT, &source.name));
        }
        let mut report = ImportReport::new(request.mode);
        report.log.extend(encoding);
        let mut seen = std::collections::HashSet::new();
        for (index, n) in notes.into_iter().enumerate() {
            let stem =
                crate::common::title_file_stem(&n.title).unwrap_or_else(|| "note".to_string());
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

    fn one(inner: &str, around: &str) -> super::EnexNote {
        let enex = format!(
            "<en-export><note><title>Nota</title><content><![CDATA[<en-note>{inner}</en-note>]]>\
             </content>{around}</note></en-export>"
        );
        parse_enex(&enex, "n.enex").expect("ENEX valido").remove(0)
    }

    fn body(note: &super::EnexNote) -> &str {
        note.markdown.split_once("---\n\n").expect("proprietà").1
    }

    /// Un'attività ha titolo e date sue: quelli della nota non cambiano, e la
    /// casella va dov'è il suo gruppo, col giorno del suo fuso.
    #[test]
    fn tasks_stay_boxes_and_leave_the_title_alone() {
        let note = one(
            "<div>prima</div><div style=\"--en-task-group:true; --en-id:g1;\"/><div>dopo</div>",
            "<created>20240115T103000Z</created>\
             <task><title>Seconda</title><created>20250101T000000Z</created>\
             <taskStatus>completed</taskStatus><taskGroupNoteLevelID>g1</taskGroupNoteLevelID>\
             <sortWeight>C</sortWeight></task>\
             <task><title>Prima</title><taskStatus>open</taskStatus>\
             <taskGroupNoteLevelID>g1</taskGroupNoteLevelID><sortWeight>B</sortWeight>\
             <dueDate>20240119T230000Z</dueDate><timeZone>Europe/Rome</timeZone></task>\
             <task><title>Altrove</title><taskGroupNoteLevelID>g2</taskGroupNoteLevelID></task>",
        );
        assert_eq!(note.title, "Nota");
        assert!(
            note.markdown
                .contains("created: \"2024-01-15T10:30:00Z\"\n"),
            "{}",
            note.markdown
        );
        assert_eq!(
            body(&note),
            "prima\n\n- [ ] Prima 📅 2024-01-20\n- [x] Seconda\n\ndopo\n\n- [ ] Altrove"
        );
    }

    /// Un allegato va dove il testo lo mostra, con la sua estensione; in fondo
    /// resta solo quello che il testo non cita.
    #[test]
    fn attachments_go_where_the_text_shows_them() {
        let note = one(
            "<div>a <en-media type=\"image/png\" hash=\"55505ba281b015ec31f03ccb151b2a34\"/> b</div>\
             <div><en-media type=\"x\" hash=\"00000000000000000000000000000000\"/></div>",
            "<resource><data encoding=\"base64\">UE5H</data><mime>image/png</mime></resource>\
             <resource><data encoding=\"base64\">UE5I</data><mime>application/x</mime>\
             <resource-attributes><source-url>http://no</source-url>\
             <file-name>Conti.XLSX</file-name></resource-attributes></resource>",
        );
        let [image, sheet] = &note.assets[..] else {
            panic!("due allegati")
        };
        assert!(sheet.path.ends_with(".xlsx"), "{}", sheet.path);
        let text = body(&note);
        assert!(
            text.starts_with(&format!("a ![resource]({}) b\n", image.path)),
            "{text}"
        );
        assert_eq!(text.matches(&image.path).count(), 1, "{text}");
        assert!(
            text.contains(&format!("[Conti.XLSX]({})", sheet.path)),
            "{text}"
        );
        assert!(!note.markdown.contains("http://no"), "{}", note.markdown);
        assert!(note.warnings.iter().any(|w| w.key == super::MEDIA_MISSING));
    }

    #[test]
    fn code_blocks_and_ciphertext_stay_what_they_are() {
        let note = one(
            "<div style=\"--en-codeblock: true;\"><div>if a &lt; b:</div><div><br/></div>\
             <div>    <span>*x*</span></div></div>\
             <div><en-crypt cipher=\"AES\" hint=\"a>b\">RU5D</en-crypt></div>",
            "",
        );
        assert_eq!(body(&note), "```\nif a < b:\n\n    *x*\n```\n\n`RU5D`");
        assert!(note.warnings.iter().any(|w| w.key == super::ENCRYPTED));
    }

    #[test]
    fn tags_with_spaces_stay_one_tag_and_the_page_address_is_kept() {
        let note = one(
            "<div>x</div>",
            "<tag>Lista spesa</tag><tag>casa</tag><note-attributes>\
             <source-url>https://e.it/a</source-url><author>Ada</author></note-attributes>",
        );
        assert!(
            note.markdown.contains(
                "source_url: \"https://e.it/a\"\nauthor: Ada\ntags:\n  - Lista-spesa\n  - casa\n---\n\nx"
            ),
            "{}",
            note.markdown
        );
        assert_eq!(note.warnings.len(), 1);
    }
}
