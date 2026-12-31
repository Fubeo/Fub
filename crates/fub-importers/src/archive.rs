//! Archive import: ZIP (stored/deflated) and Textbundle/Textpack folders
//! packed inside a ZIP, fanned out to one provider per entry.
//!
//! Claims `.zip` by extension/`application/zip` (prologue `PK\x03\x04` only
//! breaks ties against other ZIP-based formats) and delegates every entry to
//! the matching inner provider (Markdown stays first: `.md` entries import
//! through `fub.markdown`'s own semantics only when this bundle runs inside
//! the real workspace dispatch — here they convert losslessly to the same
//! bytes with provenance frontmatter). `.base`/`.canvas` entries
//! retain their extension and exact UTF-8 contents for format owners; binary
//! or invalid UTF-8 entries fail explicitly rather than being replaced.
//!
//! An export of Notion (pages and databases named with their Notion id) is
//! the one archive read as a whole first: names lose the id, a database's
//! CSV and its row pages join into one note per row (`notion_export`).
//!
//! Security: traversal (`..`, absolute, drive-letter, backslash escapes,
//! symlink names are just names here), bombs (entry/total caps + ratio
//! check in [`crate::zip`]), and interruption (cancel → `Err(Cancelled)`;
//! dropping the source mid-entry → `Io`, never a silent truncation).

use std::collections::{HashMap, HashSet};

use fub_abi::text::Arg;
use fub_abi::traits::HostApi;
use fub_abi::transfer::{
    ConflictPolicy, ImportOutcome, ImportProvider, ImportReport, ImportRequest, ImportSource,
    NoteLevel,
};
use fub_abi::PluginError;

use crate::common::{
    bad_args, content_hash_hex, entry_stem, is_cancelled, join_doc_path, sanitize_component,
    unserved, MAX_DOCS_PER_IMPORT, MAX_ENTRIES, MAX_SOURCE_BYTES, MAX_TOTAL_UNCOMPRESSED,
};
use crate::notes;
use crate::zip;

fn media_base(media: Option<&str>) -> Option<&str> {
    media.map(|m| m.split(';').next().unwrap_or(m).trim())
}

/// Route one entry's bytes to text: returns `(stem_extension, body)` for a
/// convertible entry, or `None` when the entry must be kept verbatim (format-
/// owned extensions) — the caller then writes the raw bytes as-is.
fn route_entry(
    name: &str,
    bytes: &[u8],
    label: &str,
    report: &mut ImportReport,
) -> Result<Route, PluginError> {
    let lower = name.to_ascii_lowercase();
    let ends = |extensions: &[&str]| extensions.iter().any(|e| lower.ends_with(e));
    let mut text = |markup: bool| -> Result<String, PluginError> {
        let (text, encoding) = crate::text::decode(bytes.to_vec(), markup)
            .ok_or_else(|| bad_args(format!("entry `{name}` is not a text file")))?;
        report
            .log
            .extend(encoding.map(|note| note.about(label.to_string())));
        Ok(text)
    };
    if ends(&[".html", ".htm", ".xhtml"]) {
        return Ok(Route::Text(text(true)?));
    }
    if ends(&[
        ".md",
        ".markdown",
        ".mdown",
        ".mkd",
        ".txt",
        ".text",
        ".log",
    ]) {
        return Ok(Route::Text(text(false)?));
    }
    if ends(&[".csv", ".tsv"]) {
        return Ok(Route::Csv(text(false)?));
    }
    if ends(&[".json"]) {
        return Ok(Route::Json(text(false)?));
    }
    if ends(&[".enex"]) {
        return Ok(Route::Enex(text(true)?));
    }
    if ends(&[".note", ".xml", ".opml"]) {
        return Ok(Route::Xml(text(true)?));
    }
    // Format-owned or binary: keep verbatim if the host serves the format,
    // else still keep verbatim (an asset-like note is worse than the bytes).
    Ok(Route::Verbatim)
}

enum Route {
    Text(String),
    Csv(String),
    Json(String),
    Enex(String),
    Xml(String),
    Verbatim,
}

/// Come finisce male una voce.
pub(crate) enum EntryError {
    /// La voce non si converte: si segna nel rapporto e si passa alla prossima.
    Entry(PluginError),
    /// La scrittura è riuscita e non la si può provare (la ricevuta non si
    /// salva), o l'import è stato annullato: si ferma tutto l'archivio. Un
    /// avviso nel rapporto farebbe passare la nota per mai toccata.
    Import(PluginError),
}

impl From<PluginError> for EntryError {
    fn from(error: PluginError) -> Self {
        if is_cancelled(&error) {
            EntryError::Import(error)
        } else {
            EntryError::Entry(error)
        }
    }
}

impl EntryError {
    /// L'errore da segnare sulla voce, o `Err` se l'archivio deve fermarsi.
    pub(crate) fn skippable(self) -> Result<PluginError, PluginError> {
        match self {
            EntryError::Entry(error) => Ok(error),
            EntryError::Import(error) => Err(error),
        }
    }
}

#[derive(Default)]
pub struct ArchiveImport;

impl ArchiveImport {
    pub fn boxed() -> Box<dyn ImportProvider> {
        Box::new(ArchiveImport)
    }

    /// Import entries from already-open bytes (shared with Textpack, which
    /// unpacks the same ZIP layout plus `info.json`).
    pub(crate) fn import_bytes(
        &mut self,
        archive_name: &str,
        bytes: &[u8],
        request: &ImportRequest,
        host: &mut dyn HostApi,
        report: &mut ImportReport,
        entry_prefix: Option<&str>,
    ) -> Result<(), PluginError> {
        if bytes.len() as u64 > MAX_SOURCE_BYTES {
            return Err(bad_args(format!(
                "`{archive_name}` is {} bytes (max 64 MiB)",
                bytes.len()
            )));
        }
        let archive = zip::parse(bytes)?;
        if archive.entries.len() > MAX_ENTRIES {
            return Err(bad_args(format!(
                "`{archive_name}` lists {} entries (max {MAX_ENTRIES})",
                archive.entries.len()
            )));
        }
        let mut total: u64 = 0;
        let mut seen_names: HashSet<String> = HashSet::new();
        // An export of Notion is read as a whole before its entries are
        // written: names lose their id, a database's CSV and its row pages
        // join (see `notion_export`).
        let names: Vec<&str> = archive
            .entries
            .iter()
            .filter(|e| !e.is_dir && !e.name.ends_with('/') && !is_noise(&e.name))
            .filter(|e| !is_traversal(&e.name))
            .map(|e| e.name.as_str())
            .collect();
        let mut notion = crate::notion_export::Layout::detect(&names);
        let mut early: HashMap<usize, Result<Vec<u8>, zip::EntryFailure>> = HashMap::new();
        if let Some(layout) = &mut notion {
            for (index, entry) in archive.entries.iter().enumerate() {
                if !names.contains(&entry.name.as_str()) || !layout.needs_content(&entry.name) {
                    continue;
                }
                // A failure is kept too: the main pass reports it without
                // inflating the entry, and counting it, a second time.
                let extracted = zip::extract_entry(archive.data(), entry, &mut total);
                let over = matches!(extracted, Err(zip::EntryFailure::Archive(_)));
                early.insert(index, extracted);
                if over {
                    break;
                }
            }
            let texts: HashMap<&str, &str> = archive
                .entries
                .iter()
                .enumerate()
                .filter_map(|(index, entry)| {
                    let bytes = early.get(&index)?.as_ref().ok()?;
                    Some((entry.name.as_str(), std::str::from_utf8(bytes).ok()?))
                })
                .collect();
            layout.read(|name| texts.get(name).copied());
            if layout.renamed() > 0 {
                report.log.push(
                    notes::info(
                        notes::NOTION_RENAMED,
                        vec![notes::count("count", layout.renamed())],
                    )
                    .about(archive_name.to_string()),
                );
            }
        }
        let bundled = if notion.is_none() {
            let mut bundles = crate::bundle::Source {
                archive: &archive,
                name: archive_name,
                prefix: entry_prefix,
                total: &mut total,
                early: &mut early,
                pack: false,
            };
            crate::bundle::import(&mut bundles, request, host, report, &mut seen_names)?
        } else {
            HashSet::new()
        };
        let mut over = false;
        let twins = crate::keep::html_twins(&names, |name| {
            // Oltre il tetto non si gonfia più niente: lo dice il giro
            // principale.
            if over {
                return None;
            }
            let (index, entry) = archive
                .entries
                .iter()
                .enumerate()
                .find(|(_, entry)| entry.name == name)?;
            // Una sola volta per voce: il giro principale riusa questi byte.
            let extracted = early
                .entry(index)
                .or_insert_with(|| zip::extract_entry(archive.data(), entry, &mut total));
            over = matches!(extracted, Err(zip::EntryFailure::Archive(_)));
            Some(String::from_utf8_lossy(extracted.as_ref().ok()?).into_owned())
        });
        report_twins(twins.len(), archive_name, report);
        for (index, entry) in archive.entries.iter().enumerate() {
            if report.documents.len() >= MAX_DOCS_PER_IMPORT {
                report.log.push(
                    notes::warning(
                        notes::LIMIT_ENTRIES,
                        vec![notes::count("limit", MAX_DOCS_PER_IMPORT)],
                    )
                    .about(archive_name.to_string()),
                );
                break;
            }
            // Directories and resource-fork noise never become documents.
            if entry.is_dir || entry.name.ends_with('/') {
                continue;
            }
            if is_noise(&entry.name) || twins.contains(&entry.name) || bundled.contains(&index) {
                continue;
            }
            // Traversal: any `..` / absolute / drive / empty component, or a
            // name that sanitizes to nothing, is a per-entry failure — the
            // archive stays valid.
            if is_traversal(&entry.name) {
                report.documents.push(fub_abi::transfer::ImportedDocument {
                    doc: request.destination("unsafe-entry.md"),
                    outcome: ImportOutcome::Failed(format!(
                        "entry `{}` escapes the archive root: skipped",
                        entry.name
                    )),
                    entry: Some(entry_label(archive_name, &entry.name, entry_prefix)),
                });
                report.log.push(
                    notes::warning(
                        notes::ARCHIVE_ENTRY_ESCAPES,
                        vec![Arg::text("entry", entry.name.as_str())],
                    )
                    .about(entry_label(
                        archive_name,
                        &entry.name,
                        entry_prefix,
                    )),
                );
                continue;
            }
            let extracted = match early.remove(&index) {
                Some(extracted) => extracted,
                None => zip::extract_entry(archive.data(), entry, &mut total),
            };
            let bytes = match extracted {
                Ok(b) => b,
                Err(failure) => {
                    // Truncation / CRC: per-entry failure keeps the rest; a
                    // bomb or the budget aborts the whole import instead.
                    let (e, abort) = match failure {
                        zip::EntryFailure::Entry(e) => (e, false),
                        zip::EntryFailure::Archive(e) => (e, true),
                    };
                    if is_cancelled(&e) {
                        return Err(e);
                    }
                    let msg = e.to_string();
                    report.documents.push(fub_abi::transfer::ImportedDocument {
                        doc: request.destination("unreadable-entry.md"),
                        outcome: ImportOutcome::Failed(msg.clone()),
                        entry: Some(entry_label(archive_name, &entry.name, entry_prefix)),
                    });
                    report.log.push(notes::failed(&e).about(entry_label(
                        archive_name,
                        &entry.name,
                        entry_prefix,
                    )));
                    if abort {
                        return Err(bad_args(format!(
                            "`{archive_name}` aborted: archive exceeds safety budget"
                        )));
                    }
                    continue;
                }
            };
            if total > MAX_TOTAL_UNCOMPRESSED {
                return Err(bad_args(format!(
                    "`{archive_name}` exceeds the 256 MiB total budget"
                )));
            }
            let label = entry_label(archive_name, &entry.name, entry_prefix);
            let done = match &notion {
                Some(layout) => self.import_notion_entry(
                    layout,
                    archive_name,
                    &entry.name,
                    &bytes,
                    request,
                    host,
                    report,
                    &label,
                    &mut seen_names,
                    &names,
                ),
                None => self.import_entry(
                    archive_name,
                    &entry.name,
                    &bytes,
                    request,
                    host,
                    report,
                    &label,
                    &mut seen_names,
                    &names,
                ),
            };
            if let Err(failure) = done {
                let e = failure.skippable()?;
                let msg = e.to_string();
                report.documents.push(fub_abi::transfer::ImportedDocument {
                    doc: request.destination("unreadable-entry.md"),
                    outcome: ImportOutcome::Failed(msg.clone()),
                    entry: Some(label.clone()),
                });
                report.log.push(notes::failed(&e).about(label));
            }
        }
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    fn import_entry(
        &mut self,
        archive_name: &str,
        name: &str,
        bytes: &[u8],
        request: &ImportRequest,
        host: &mut dyn HostApi,
        report: &mut ImportReport,
        label: &str,
        seen: &mut HashSet<String>,
        names: &[&str],
    ) -> Result<(), EntryError> {
        // Folder structure: sanitized components, files at root when nothing
        // namable remains above them. Collisions across folders with the same
        // tail are disambiguated by suffixing, never by overwriting.
        let parts: Vec<&str> = name.split('/').collect();
        let (dirs, file) = match parts.as_slice() {
            [] => return Ok(()),
            [f] => (&[][..], *f),
            [dirs @ .., f] => (dirs, *f),
        };
        let mut folder: Vec<String> = Vec::new();
        for d in dirs {
            if d.is_empty() || *d == "." || *d == ".." {
                continue;
            }
            if let Some(c) = sanitize_component(d) {
                folder.push(c);
            }
        }
        let stem = entry_stem(file).unwrap_or_else(|| "entry".to_string());
        let ext = file
            .rsplit_once('.')
            .map(|(_, e)| e.to_ascii_lowercase())
            .unwrap_or_default();
        let route = route_entry(name, bytes, label, report)?;
        match route {
            Route::Text(text) => {
                let doc_name = join_doc_path(&folder, &format!("{stem}.md"))
                    .unwrap_or_else(|| "entry.md".to_string());
                if matches!(ext.as_str(), "md" | "markdown" | "mdown" | "mkd") {
                    // An existing Markdown header is authoritative. A second
                    // frontmatter block would turn its properties into body.
                    self.write_raw(doc_name, &text, label, request, host, report, seen)
                } else if matches!(ext.as_str(), "html" | "htm" | "xhtml") {
                    let converted = crate::html::convert_fragment(&text)?;
                    for note in converted.notes {
                        report
                            .log
                            .push(notes::note(NoteLevel::Warning, note.text).about(label));
                    }
                    self.write_raw(
                        doc_name,
                        &converted.markdown,
                        label,
                        request,
                        host,
                        report,
                        seen,
                    )
                } else {
                    self.write_text_entry(
                        archive_name,
                        label,
                        &text,
                        bytes,
                        doc_name,
                        request,
                        host,
                        report,
                        seen,
                        None,
                    )
                }
            }
            Route::Csv(text) => {
                // Keep archive naming and collision policy, but use the same
                // value/provenance representation as a direct CSV import.
                let forced = (ext == "tsv").then_some(b'\t');
                let table = crate::csv::parse_table(&text, forced)
                    .map_err(|e| bad_args(format!("entry `{name}`: {e}")))?;
                let source_file = format!("{archive_name}:{name}");
                let mut f = folder.clone();
                f.push(sanitize_component(&stem).unwrap_or_else(|| "csv".to_string()));
                let numeric = crate::csv::numeric_columns(&table);
                for (idx, row) in table.rows.iter().enumerate() {
                    if report.documents.len() >= MAX_DOCS_PER_IMPORT {
                        report.log.push(limit_reached(notes::LIMIT_ROWS, label));
                        break;
                    }
                    let note =
                        crate::csv::row_note(&table.headers, &numeric, row, &source_file, idx);
                    let archive_title: String = note.title.chars().take(60).collect();
                    let fstem = crate::common::title_file_stem(&archive_title)
                        .unwrap_or_else(|| format!("row_{}", idx + 1));
                    let doc_name = join_doc_path(&[], &format!("{}-{fstem}.md", f.join("-")))
                        .unwrap_or_else(|| format!("{stem}-row-{}.md", idx + 1));
                    let line = table.lines[idx];
                    self.write_raw(
                        doc_name,
                        &note.markdown,
                        &format!("{label}:{line}"),
                        request,
                        host,
                        report,
                        seen,
                    )?;
                }
                Ok(())
            }
            Route::Json(text) => {
                let value: serde_json::Value = serde_json::from_str(&text)
                    .map_err(|e| bad_args(format!("entry `{name}` is not JSON: {e}")))?;
                let source_file = format!("{archive_name}:{name}");
                let notes = crate::json_import::convert(&value, &source_file, &|file| {
                    beside(names, name, file)
                })?;
                let destination = folder.clone();
                let sha = content_hash_hex(text.as_bytes());
                for (index, note) in notes.into_iter().enumerate() {
                    if report.documents.len() >= MAX_DOCS_PER_IMPORT {
                        report.log.push(limit_reached(notes::LIMIT_ENTRIES, label));
                        break;
                    }
                    let title = crate::common::title_file_stem(&note.title)
                        .unwrap_or_else(|| format!("note-{}", index + 1));
                    let doc_name = join_doc_path(&destination, &format!("{title}.md"))
                        .unwrap_or_else(|| format!("{stem}-{}.md", index + 1));
                    let markdown = if let Some(rest) = note.markdown.strip_prefix("---\n") {
                        format!(
                            "---\nsource_sha: {sha}\nsource_entry: {}\n{rest}",
                            index + 1
                        )
                    } else {
                        note.markdown
                    };
                    let note_label = format!("{label}:{}", index + 1);
                    self.write_raw(
                        doc_name,
                        &markdown,
                        &note_label,
                        request,
                        host,
                        report,
                        seen,
                    )?;
                    for warning in note.warnings {
                        report.log.push(
                            notes::note(NoteLevel::Warning, warning).about(note_label.clone()),
                        );
                    }
                }
                Ok(())
            }
            Route::Enex(text) => {
                let notes = crate::enex::parse_enex(&text, name)?;
                for n in notes {
                    if report.documents.len() >= MAX_DOCS_PER_IMPORT {
                        report.log.push(limit_reached(notes::LIMIT_ENTRIES, label));
                        break;
                    }
                    let fstem = crate::common::title_file_stem(&n.title)
                        .unwrap_or_else(|| "note".to_string());
                    let mut f = folder.clone();
                    f.push(sanitize_component(&stem).unwrap_or_else(|| "enex".to_string()));
                    let doc_name = join_doc_path(&[], &format!("{}-{fstem}.md", f.join("-")))
                        .unwrap_or_else(|| "note.md".to_string());
                    self.write_raw(doc_name, &n.markdown, label, request, host, report, seen)?;
                    for w in n.warnings {
                        report
                            .log
                            .push(notes::note(NoteLevel::Warning, w).about(label.to_string()));
                    }
                    for asset in n.assets {
                        // Il nome è l'impronta: due note con lo stesso
                        // allegato ne hanno uno solo.
                        if seen.contains(&asset.path) {
                            continue;
                        }
                        let asset_label = format!("{label}:{}", asset.name);
                        self.write_binary(
                            asset.path,
                            &asset.bytes,
                            &asset_label,
                            request,
                            host,
                            report,
                            seen,
                        )?;
                    }
                }
                Ok(())
            }
            Route::Xml(text) => {
                // The same three readings the single file gets.
                let source_file = format!("{archive_name}:{name}");
                let root = crate::xml_helper::root_name(&text);
                let mut folder = folder.clone();
                let mut file = format!("{stem}.md");
                let text = if ext == "note" && root.as_deref() == Some("note") {
                    let note = crate::tomboy::parse_tomboy(&text)
                        .map_err(|e| bad_args(format!("entry `{name}`: {e}")))?;
                    folder.extend(note.folder());
                    file = note.file();
                    crate::tomboy::to_markdown(&note, &source_file, label, report)
                } else if ext == "opml" || root.as_deref() == Some("opml") {
                    crate::xml_generic::opml_to_markdown(&text, &source_file, &stem, label, report)?
                } else {
                    let body = crate::xml_generic::flatten(&text, name, label, report)?;
                    format!(
                        "---\ntitle: {}\nsource_file: {}\n---\n\n{body}\n",
                        crate::common::yaml_scalar(&stem),
                        crate::common::yaml_scalar(&source_file),
                    )
                };
                let doc_name =
                    join_doc_path(&folder, &file).unwrap_or_else(|| "entry.md".to_string());
                self.write_raw(doc_name, &text, label, request, host, report, seen)
            }
            Route::Verbatim => {
                let doc_name = join_doc_path(&folder, &format!("{stem}.{ext}"))
                    .unwrap_or_else(|| format!("{stem}.bin"));
                if is_text_ext(&ext) {
                    let text = std::str::from_utf8(bytes).map_err(|e| {
                        bad_args(format!(
                            "entry `{name}` is not UTF-8 text (invalid byte at offset {})",
                            e.valid_up_to()
                        ))
                    })?;
                    self.write_raw(doc_name, text, label, request, host, report, seen)
                } else {
                    self.write_binary(doc_name, bytes, label, request, host, report, seen)
                }
            }
        }
    }

    /// One entry of a Notion export: pages with clean names, rewritten links
    /// and callouts, a database kept as its CSV plus one note per row.
    #[allow(clippy::too_many_arguments)]
    fn import_notion_entry(
        &mut self,
        layout: &crate::notion_export::Layout,
        archive_name: &str,
        name: &str,
        bytes: &[u8],
        request: &ImportRequest,
        host: &mut dyn HostApi,
        report: &mut ImportReport,
        label: &str,
        seen: &mut HashSet<String>,
        names: &[&str],
    ) -> Result<(), EntryError> {
        let target = layout.target(name);
        let doc_name = |path: &str| {
            let parts: Vec<String> = path.split('/').map(str::to_string).collect();
            let (file, folder) = parts.split_last().expect("split gives one part");
            join_doc_path(folder, file)
                .ok_or_else(|| bad_args(format!("entry `{name}` has no usable name")))
        };
        if layout.is_database(name) {
            // The CSV stays a file of the vault, byte for byte: the links
            // that call it open it in the sheet editor. It is not a note, so
            // it goes in like an attachment.
            self.write_binary(
                doc_name(&target)?,
                bytes,
                label,
                request,
                host,
                report,
                seen,
            )?;
            let Some(database) = layout.database(name) else {
                return Ok(());
            };
            for said in database.info {
                report
                    .log
                    .push(notes::note(NoteLevel::Info, said).about(label));
            }
            for said in database.warnings {
                report
                    .log
                    .push(notes::note(NoteLevel::Warning, said).about(label));
            }
            let rows = database.notes.len();
            for (written, note) in database.notes.into_iter().enumerate() {
                if report.documents.len() >= MAX_DOCS_PER_IMPORT {
                    // Il CSV è già entrato intero: le righe che restano fuori
                    // si dicono, non spariscono in silenzio.
                    report.log.push(
                        notes::warning(
                            notes::ARCHIVE_DATABASE_ROWS_LEFT_OUT,
                            vec![
                                notes::count("limit", MAX_DOCS_PER_IMPORT),
                                notes::count("rows", rows - written),
                            ],
                        )
                        .about(label),
                    );
                    break;
                }
                self.write_raw(
                    doc_name(&note.path)?,
                    &note.markdown,
                    &format!("{label}:{}", note.line),
                    request,
                    host,
                    report,
                    seen,
                )?;
            }
            return Ok(());
        }
        if crate::notion_export::has_extension(name, "md")
            || crate::notion_export::has_extension(name, "markdown")
        {
            let text = std::str::from_utf8(bytes)
                .map_err(|_| bad_args(format!("entry `{name}` is not UTF-8 text")))?;
            let converted = layout.page(name, text);
            for warning in converted.warnings {
                report
                    .log
                    .push(notes::note(NoteLevel::Warning, warning).about(label));
            }
            return self.write_raw(
                doc_name(&target)?,
                &converted.markdown,
                label,
                request,
                host,
                report,
                seen,
            );
        }
        // Everything else (images, files) enters as it would from any
        // archive, under its clean name.
        self.import_entry(
            archive_name,
            &target,
            bytes,
            request,
            host,
            report,
            label,
            seen,
            names,
        )
    }

    #[allow(clippy::too_many_arguments)]
    fn write_text_entry(
        &mut self,
        archive_name: &str,
        label: &str,
        text: &str,
        raw: &[u8],
        doc_name: String,
        request: &ImportRequest,
        host: &mut dyn HostApi,
        report: &mut ImportReport,
        seen: &mut HashSet<String>,
        title: Option<&str>,
    ) -> Result<(), EntryError> {
        let sha = content_hash_hex(raw);
        let title = title.unwrap_or_else(|| {
            doc_name
                .rsplit('/')
                .next()
                .unwrap_or(&doc_name)
                .trim_end_matches(".md")
        });
        let body = format!(
            "---\ntitle: {}\nsource_file: {}\nsource_sha: {sha}\n---\n\n{}",
            crate::common::yaml_scalar(title),
            crate::common::yaml_scalar(archive_name),
            text.trim_end()
        );
        self.write_raw(doc_name, &body, label, request, host, report, seen)
    }

    #[allow(clippy::too_many_arguments)]
    fn write_binary(
        &mut self,
        doc_name: String,
        bytes: &[u8],
        label: &str,
        request: &ImportRequest,
        host: &mut dyn HostApi,
        report: &mut ImportReport,
        seen: &mut HashSet<String>,
    ) -> Result<(), EntryError> {
        let mut name = doc_name.clone();
        let mut suffix = 1;
        while !seen.insert(name.clone()) {
            suffix += 1;
            name = match doc_name.rsplit_once('.') {
                Some((stem, ext)) => format!("{stem}-{suffix}.{ext}"),
                None => format!("{doc_name}-{suffix}"),
            };
        }
        let wanted = request.destination(&name);
        let (doc, outcome) = crate::common::resolve_binary_destination(
            host,
            request,
            wanted,
            label,
            &mut report.log,
        )?;
        report.log.push(
            notes::info(
                notes::ASSET_KEPT,
                vec![Arg::text("sha", content_hash_hex(bytes))],
            )
            .about(label),
        );
        crate::common::write_asset(host, request, &doc, bytes, outcome, label, report)
            .map_err(EntryError::Import)
    }
    #[allow(clippy::too_many_arguments)]
    fn write_raw(
        &mut self,
        doc_name: String,
        text: &str,
        label: &str,
        request: &ImportRequest,
        host: &mut dyn HostApi,
        report: &mut ImportReport,
        seen: &mut HashSet<String>,
    ) -> Result<(), EntryError> {
        // In-archive collision disambiguation: `a/b.md` + `a-b.md` tails.
        let mut candidate = request.destination(&doc_name);
        if seen.contains(candidate.as_str()) {
            let mut n = 1u32;
            loop {
                let alt = match doc_name.rsplit_once('.') {
                    Some((s, e)) => format!("{s} {n}.{e}"),
                    None => format!("{doc_name} {n}"),
                };
                candidate = request.destination(&alt);
                if !seen.contains(candidate.as_str()) {
                    break;
                }
                n += 1;
                if n > 10_000 {
                    return Err(bad_args("too many same-named entries in archive").into());
                }
            }
        }
        seen.insert(candidate.as_str().to_string());
        // Vault-level conflicts still follow the requested policy.
        let (doc, outcome) = match (
            host.list_documents(None)
                .map(|p| p.items.contains(&candidate))
                .unwrap_or(false),
            request.on_conflict,
        ) {
            (false, _) => (candidate, ImportOutcome::Created),
            (true, ConflictPolicy::Skip) => (candidate, ImportOutcome::Skipped),
            (true, ConflictPolicy::Replace) => (candidate, ImportOutcome::Replaced),
            (true, ConflictPolicy::Rename) => {
                let free = host.free_name(&candidate);
                report.log.push(
                    notes::warning(
                        notes::NAME_TAKEN,
                        vec![
                            Arg::text("wanted", candidate.as_str()),
                            Arg::text("free", free.as_str()),
                        ],
                    )
                    .about(label.to_string()),
                );
                (free, ImportOutcome::Created)
            }
        };
        crate::common::write_doc(host, request, &doc, text, outcome, label, report)
            .map_err(EntryError::Import)
    }
}

fn report_twins(count: usize, archive_name: &str, report: &mut ImportReport) {
    if count > 0 {
        let args = vec![notes::count("count", count)];
        report
            .log
            .push(notes::info(crate::keep::HTML_TWINS, args).about(archive_name.to_string()));
    }
}

/// Con che nome entra il file `file` citato dalla voce `name`: sta nella sua
/// cartella. Takeout a volte scrive `.jpeg` di un file che si chiama `.jpg`.
fn beside(names: &[&str], name: &str, file: &str) -> Option<String> {
    let folder = name.rsplit_once('/').map_or("", |(folder, _)| folder);
    let mut near = names.iter().filter_map(|other| {
        let (dir, base) = other.rsplit_once('/').unwrap_or(("", other));
        (dir == folder).then_some(base)
    });
    let stem = |file: &str| file.rsplit_once('.').map(|(stem, _)| stem.to_string());
    let found = near.clone().find(|base| *base == file).or_else(|| {
        near.find(|base| {
            stem(base) == stem(file) && !base.ends_with(".json") && !base.ends_with(".html")
        })
    })?;
    let ext = found.rsplit_once('.')?.1.to_ascii_lowercase();
    Some(format!("{}.{ext}", entry_stem(found)?))
}

/// The import stopped at its ceiling inside `label`: what is left stays out.
fn limit_reached(key: &str, label: &str) -> fub_abi::transfer::TransferNote {
    notes::warning(key, vec![notes::count("limit", MAX_DOCS_PER_IMPORT)]).about(label.to_string())
}

impl ArchiveImport {
    fn import_tar_bytes(
        &mut self,
        archive_name: &str,
        bytes: &[u8],
        request: &ImportRequest,
        host: &mut dyn HostApi,
        report: &mut ImportReport,
    ) -> Result<(), PluginError> {
        let entries = crate::tar::entries(bytes)?;
        let mut seen = HashSet::new();
        let names: Vec<&str> = entries.iter().map(|(name, _)| name.as_str()).collect();
        let twins = crate::keep::html_twins(&names, |name| {
            let (_, bytes) = entries.iter().find(|(entry, _)| entry == name)?;
            Some(String::from_utf8_lossy(bytes).into_owned())
        });
        report_twins(twins.len(), archive_name, report);
        for (name, payload) in &entries {
            if twins.contains(name) {
                continue;
            }
            if report.documents.len() >= MAX_DOCS_PER_IMPORT {
                report.log.push(
                    notes::warning(
                        notes::LIMIT_ENTRIES,
                        vec![notes::count("limit", MAX_DOCS_PER_IMPORT)],
                    )
                    .about(archive_name),
                );
                break;
            }
            let label = entry_label(archive_name, name, None);
            if is_traversal(name) {
                report.documents.push(fub_abi::transfer::ImportedDocument {
                    doc: request.destination("unsafe-entry.md"),
                    outcome: ImportOutcome::Failed(format!(
                        "entry `{name}` escapes the archive root"
                    )),
                    entry: Some(label),
                });
                continue;
            }
            if let Err(failure) = self.import_entry(
                archive_name,
                name,
                payload,
                request,
                host,
                report,
                &label,
                &mut seen,
                &names,
            ) {
                let e = failure.skippable()?;
                report.documents.push(fub_abi::transfer::ImportedDocument {
                    doc: request.destination("unreadable-entry.md"),
                    outcome: ImportOutcome::Failed(e.to_string()),
                    entry: Some(label),
                });
            }
        }
        Ok(())
    }
}

/// Resource forks and folder caches never become documents.
pub(crate) fn is_noise(name: &str) -> bool {
    let base = name.rsplit('/').next().unwrap_or(name);
    base.starts_with("._") || base == ".DS_Store" || base == "Thumbs.db"
}

pub(crate) fn is_traversal(name: &str) -> bool {
    if name.is_empty() {
        return true;
    }
    // Absolute (posix / windows drive / UNC) or backslash escapes.
    if name.starts_with('/') || name.starts_with('\\') {
        return true;
    }
    if name.len() >= 3 && name.as_bytes()[1] == b':' {
        return true;
    }
    if name.contains('\\') {
        return true;
    }
    for comp in name.split('/') {
        if comp == ".." {
            return true;
        }
    }
    false
}

pub(crate) fn entry_label(archive: &str, entry: &str, prefix: Option<&str>) -> String {
    match prefix {
        Some(p) => format!("{p}:{archive}:{entry}"),
        None => format!("{archive}:{entry}"),
    }
}

fn is_text_ext(ext: &str) -> bool {
    matches!(
        ext,
        "md" | "markdown"
            | "mdown"
            | "mkd"
            | "txt"
            | "text"
            | "log"
            | "html"
            | "htm"
            | "xhtml"
            | "json"
            | "xml"
            | "opml"
            | "csv"
            | "tsv"
            | "yaml"
            | "yml"
            | "toml"
            | "base"
            | "canvas"
    )
}

impl ImportProvider for ArchiveImport {
    fn can_handle(&self, source: &ImportSource) -> bool {
        if matches!(source.extension().as_deref(), Some("jex" | "tar")) {
            return true;
        }
        if matches!(source.extension().as_deref(), Some("zip" | "bear2bk")) {
            return true;
        }
        if media_base(source.media_type.as_deref()) == Some("application/zip") {
            return true;
        }
        // Prologue tie-break for extension-less ZIPs: other ZIP-based
        // formats (`.docx`/`.epub`/`.odt`, owned elsewhere) share the
        // signature, so only claim when the name gives no better owner.
        if source.extension().is_none() && zip::looks_like_zip(source.prologue()) {
            return true;
        }
        false
    }

    fn import(
        &mut self,
        source: &ImportSource,
        request: &ImportRequest,
        host: &mut dyn HostApi,
    ) -> Result<ImportReport, PluginError> {
        if source.len() > MAX_SOURCE_BYTES {
            return Err(bad_args("archive exceeds 64 MiB"));
        }
        let bytes = source.read_all(host)?;
        if source.extension().as_deref() == Some("bear2bk") {
            let archive = zip::parse(&bytes)?;
            let has_readable_notes = archive.entries.iter().any(|entry| {
                let name = entry.name.to_ascii_lowercase();
                name.ends_with(".json") || name.ends_with(".md") || name.ends_with(".markdown")
            });
            if !has_readable_notes {
                return Err(unserved("Bear native SQLite backup has no readable JSON/Markdown notes; export from Bear as Markdown or JSON before importing"));
            }
        }
        let mut report = ImportReport::new(request.mode);
        if matches!(source.extension().as_deref(), Some("jex" | "tar")) {
            self.import_tar_bytes(&source.name, &bytes, request, host, &mut report)?;
        } else {
            self.import_bytes(&source.name, &bytes, request, host, &mut report, None)?;
        }
        Ok(report)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use fub_abi::traits::VaultRead;
    use fub_sdk::testing::MemoryHost;

    // One stored entry, including its central directory and a one-byte ZIP
    // comment (the reader scans from just before a bare trailing EOCD).
    fn stored_zip(name: &str, contents: &[u8]) -> Vec<u8> {
        fn u16(out: &mut Vec<u8>, value: u16) {
            out.extend_from_slice(&value.to_le_bytes());
        }
        fn u32(out: &mut Vec<u8>, value: u32) {
            out.extend_from_slice(&value.to_le_bytes());
        }
        let mut crc = !0u32;
        for &byte in contents {
            crc ^= u32::from(byte);
            for _ in 0..8 {
                crc = if crc & 1 == 0 {
                    crc >> 1
                } else {
                    (crc >> 1) ^ 0xedb8_8320
                };
            }
        }
        let crc = !crc;
        let size = contents.len() as u32;
        let mut zip = Vec::new();
        u32(&mut zip, 0x0403_4b50);
        u16(&mut zip, 20);
        for _ in 0..4 {
            u16(&mut zip, 0);
        }
        for value in [crc, size, size] {
            u32(&mut zip, value);
        }
        u16(&mut zip, name.len() as u16);
        u16(&mut zip, 0);
        zip.extend_from_slice(name.as_bytes());
        zip.extend_from_slice(contents);
        let directory_start = zip.len() as u32;
        u32(&mut zip, 0x0201_4b50);
        u16(&mut zip, 20);
        u16(&mut zip, 20);
        for _ in 0..4 {
            u16(&mut zip, 0);
        }
        for value in [crc, size, size] {
            u32(&mut zip, value);
        }
        u16(&mut zip, name.len() as u16);
        for _ in 0..4 {
            u16(&mut zip, 0);
        }
        u32(&mut zip, 0);
        u32(&mut zip, 0);
        zip.extend_from_slice(name.as_bytes());
        let directory_size = zip.len() as u32 - directory_start;
        u32(&mut zip, 0x0605_4b50);
        for value in [0, 0, 1, 1] {
            u16(&mut zip, value);
        }
        u32(&mut zip, directory_size);
        u32(&mut zip, directory_start);
        u16(&mut zip, 1);
        zip.push(0);
        zip
    }

    #[test]
    fn archived_csv_retains_cells_and_matches_preview() {
        let csv = "name,detail,detail,memo\nAlice,\"first\nsecond\",42,\"  padded #memo  \"\n";
        let source = ImportSource::from_bytes("bundle.zip", stored_zip("rows.csv", csv.as_bytes()));
        let mut host = MemoryHost::new();
        let preview = ArchiveImport
            .import(&source, &ImportRequest::preview(), &mut host)
            .unwrap();
        let apply = ArchiveImport
            .import(&source, &ImportRequest::apply(), &mut host)
            .unwrap();
        assert_eq!(preview.documents, apply.documents);
        assert_eq!(apply.documents.len(), 1);
        assert_eq!(apply.documents[0].outcome, ImportOutcome::Created);
        assert_eq!(
            apply.documents[0].entry.as_deref(),
            Some("bundle.zip:rows.csv:2")
        );
        let markdown = host.read_document(&apply.documents[0].doc).unwrap();
        assert!(markdown.contains("title: Alice\n"));
        assert!(markdown.contains("source_file: \"bundle.zip:rows.csv\"\n"));
        assert!(markdown.contains("source_row: 1\nsource_sha: "));
        assert!(markdown.contains("name: Alice\n"));
        // Una colonna di soli numeri li scrive come numeri (IMP-712).
        assert!(markdown.contains("detail_2: 42\n"));
        assert!(markdown.contains("memo: \"  padded #memo  \"\n"));
        assert!(markdown.contains("## detail\n\nfirst\nsecond\n"));
        let direct = crate::csv::CsvImport
            .import(
                &ImportSource::text_source("rows.csv", csv),
                &ImportRequest::apply(),
                &mut host,
            )
            .unwrap();
        let direct_note = host.read_document(&direct.documents[0].doc).unwrap();
        for value in [
            "name: Alice\n",
            "detail_2: 42\n",
            "memo: \"  padded #memo  \"\n",
            "## detail\n\nfirst\nsecond\n",
        ] {
            assert!(direct_note.contains(value));
            assert!(markdown.contains(value));
        }
    }

    #[test]
    fn overflow_row_fails_direct_and_archived_import_without_a_partial_note() {
        let csv = "name,detail\nAlice,kept,formerly_discarded\n";
        let mut host = MemoryHost::new();
        let direct = crate::csv::CsvImport.import(
            &ImportSource::text_source("rows.csv", csv),
            &ImportRequest::apply(),
            &mut host,
        );
        assert!(direct
            .unwrap_err()
            .to_string()
            .contains("3 cells but header has 2"));
        let source = ImportSource::from_bytes("bundle.zip", stored_zip("rows.csv", csv.as_bytes()));
        let report = ArchiveImport
            .import(&source, &ImportRequest::apply(), &mut host)
            .unwrap();
        assert_eq!(report.documents.len(), 1);
        assert_eq!(
            report.documents[0].entry.as_deref(),
            Some("bundle.zip:rows.csv")
        );
        assert!(
            matches!(&report.documents[0].outcome, ImportOutcome::Failed(msg) if msg.contains("3 cells but header has 2"))
        );
        assert!(host.list_documents(None).unwrap().items.is_empty());
    }

    #[test]
    fn invalid_utf8_format_owned_file_fails_without_replacement() {
        let source = ImportSource::from_bytes("bundle.zip", stored_zip("view.base", b"ab\xffcd"));
        let mut host = MemoryHost::new();
        let preview = ArchiveImport
            .import(&source, &ImportRequest::preview(), &mut host)
            .unwrap();
        let applied = ArchiveImport
            .import(&source, &ImportRequest::apply(), &mut host)
            .unwrap();
        assert_eq!(preview.documents, applied.documents);
        assert!(
            matches!(&applied.documents[0].outcome, ImportOutcome::Failed(msg) if msg.contains("view.base") && msg.contains("invalid byte at offset 2"))
        );
        assert!(host.list_documents(None).unwrap().items.is_empty());
    }
    // A corrupt entry is skipped whatever its name: the importer decides on
    // the failure kind, not on words like "budget" in the message (I73).
    #[test]
    fn a_corrupt_entry_named_budget_is_skipped_not_an_abort() {
        let mut zip = stored_zip("budget.md", b"# Budget\n");
        let body = 30 + "budget.md".len();
        zip[body] ^= 0xff;
        let source = ImportSource::from_bytes("bundle.zip", zip);
        let mut host = MemoryHost::new();
        let report = ArchiveImport
            .import(&source, &ImportRequest::apply(), &mut host)
            .expect("a CRC failure is one bad entry");
        assert_eq!(report.documents.len(), 1);
        assert!(
            matches!(&report.documents[0].outcome, ImportOutcome::Failed(msg) if msg.contains("CRC")),
            "{:?}",
            report.documents[0].outcome
        );
        assert!(host.list_documents(None).unwrap().items.is_empty());
    }

    #[test]
    fn bear_backup_imports_plaintext_notes_but_refuses_sqlite_only() {
        let json = include_str!("../../../tests/fixtures/imports/bear.json");
        let mut host = MemoryHost::new();
        let source = ImportSource::from_bytes(
            "backup.bear2bk",
            stored_zip("Bear/notes.json", json.as_bytes()),
        );
        let preview = ArchiveImport
            .import(&source, &ImportRequest::preview(), &mut host)
            .unwrap();
        assert_eq!(preview.documents.len(), 2);
        assert!(host.list_documents(None).unwrap().items.is_empty());
        let applied = ArchiveImport
            .import(&source, &ImportRequest::apply(), &mut host)
            .unwrap();
        assert_eq!(preview.documents, applied.documents);
        assert!(host
            .read_document(&applied.documents[0].doc)
            .unwrap()
            .contains("source_id: bear-a"));

        let opaque = ImportSource::from_bytes(
            "opaque.bear2bk",
            stored_zip("Bear.sqlite", b"SQLite format 3"),
        );
        let error = ArchiveImport
            .import(&opaque, &ImportRequest::apply(), &mut host)
            .unwrap_err();
        assert!(error.to_string().contains("SQLite"));
        assert_eq!(host.list_documents(None).unwrap().items.len(), 2);
    }
}
