//! CSV import/export: rows in as notes (+ a faithful CSV back out), with
//! controlled type inference and a `convertible_to_base` manifest flag.
//!
//! Import claims `.csv`/`.tsv` (extension or `text/csv` / `text/tab-separated-
//! values`). Delimiter is sniffed from `,`/`;`/`\t`/`|` by header + first
//! rows, outside the quotes; Excel's `sep=;` first line names it, and a
//! declared `delimiter` option overrides both. Encoding: see
//! `crate::text` (UTF-8, else what the file declares, else a guess it reports). Oversized rows
//! fail explicitly instead of silently dropping the overflow cells.
//!
//! Each row becomes one note: every column is a frontmatter key under its
//! own name (quoted only when YAML needs it), long or multiline cells move to
//! the body. A column whose every non-empty cell is a plain number
//! (`common::plain_number`) is written as numbers; any other value, `007`
//! included, keeps the whole column text. The manifest
//! sets `convertible_to_base: true` when every header is identifier-like and
//! every row parsed cleanly — a hint for DataViewsOwner, never a `*.base`
//! write (this crate never writes `*.base`/`*.canvas` paths).
//!
//! Export (`csv.rows`, target `importers.csv`) renders one row per document
//! from the scalar frontmatter of the document model (the format provider's
//! YAML parse, never a second reading of `---`) plus the body after it:
//! lossy by construction, so the report logs every dropped key and every
//! non-scalar value, and `source_json` keeps the whole source.

use std::collections::{BTreeMap, BTreeSet};

use fub_abi::model::DocId;
use fub_abi::rules::path::resolution_key;
use fub_abi::text::Arg;
use fub_abi::traits::{HostApi, ReadApi};
use fub_abi::transfer::{
    ArtifactSink, ExportProvider, ExportReport, ExportRequest, ExportTarget, ImportProvider,
    ImportReport, ImportRequest, ImportSource,
};
use fub_abi::PluginError;

use crate::common::{
    bad_args, content_hash_hex, is_ident, plain_number, resolve_destination, title_file_stem,
    write_doc, yaml_key, MAX_CSV_ROWS, MAX_DOCS_PER_IMPORT,
};
use crate::notes;

/// Riassunto di un import con separatore forzato a tabulazione, convertibile in Base.
const SUMMARY_FORCED_TAB_CONVERTIBLE: &str = "transfer.csv.summary_forced_tab_convertible";
/// Riassunto di un import con separatore forzato a tabulazione, non convertibile in Base.
const SUMMARY_FORCED_TAB_NOT_CONVERTIBLE: &str = "transfer.csv.summary_forced_tab_not_convertible";
/// Riassunto di un import con separatore forzato a carattere (`{delimiter}`), convertibile in Base.
const SUMMARY_FORCED_CHAR_CONVERTIBLE: &str = "transfer.csv.summary_forced_char_convertible";
/// Riassunto di un import con separatore forzato a carattere (`{delimiter}`), non convertibile in Base.
const SUMMARY_FORCED_CHAR_NOT_CONVERTIBLE: &str =
    "transfer.csv.summary_forced_char_not_convertible";
/// Riassunto di un import con separatore rilevato a tabulazione, convertibile in Base.
const SUMMARY_SNIFFED_TAB_CONVERTIBLE: &str = "transfer.csv.summary_sniffed_tab_convertible";
/// Riassunto di un import con separatore rilevato a tabulazione, non convertibile in Base.
const SUMMARY_SNIFFED_TAB_NOT_CONVERTIBLE: &str =
    "transfer.csv.summary_sniffed_tab_not_convertible";
/// Riassunto di un import con separatore rilevato a carattere (`{delimiter}`), convertibile in Base.
const SUMMARY_SNIFFED_CHAR_CONVERTIBLE: &str = "transfer.csv.summary_sniffed_char_convertible";
/// Riassunto di un import con separatore rilevato a carattere (`{delimiter}`), non convertibile in Base.
const SUMMARY_SNIFFED_CHAR_NOT_CONVERTIBLE: &str =
    "transfer.csv.summary_sniffed_char_not_convertible";
/// Una proprietà che non diventa una cella scalare e resta nella colonna `source_json`.
const KEY_DROPPED_KEPT: &str = "transfer.csv.key_dropped_kept";
/// Una proprietà che non diventa una cella scalare e si omette (`with_meta=false`).
const KEY_DROPPED_OMITTED: &str = "transfer.csv.key_dropped_omitted";
/// L'opzione `with_meta=false` toglie la colonna reversibile `source_json`.
const WITH_META_OFF: &str = "transfer.csv.with_meta_off";
/// Una cella che sembra una formula di foglio di calcolo: le si mette un apostrofo davanti.
const FORMULA_CELL: &str = "transfer.csv.formula_cell";

/// Le frasi del rapporto di questo importatore (chiave, italiano, inglese).
pub(crate) const PHRASES: &[crate::notes::Phrase] = &[
    (
        SUMMARY_FORCED_TAB_CONVERTIBLE,
        "Righe: {rows}, separatore tabulazione (forzato), convertibile in Base: sì",
        "{rows} rows, delimiter `tab` (forced), convertible_to_base: true",
    ),
    (
        SUMMARY_FORCED_TAB_NOT_CONVERTIBLE,
        "Righe: {rows}, separatore tabulazione (forzato), convertibile in Base: no",
        "{rows} rows, delimiter `tab` (forced), convertible_to_base: false",
    ),
    (
        SUMMARY_FORCED_CHAR_CONVERTIBLE,
        "Righe: {rows}, separatore «{delimiter}» (forzato), convertibile in Base: sì",
        "{rows} rows, delimiter `{delimiter}` (forced), convertible_to_base: true",
    ),
    (
        SUMMARY_FORCED_CHAR_NOT_CONVERTIBLE,
        "Righe: {rows}, separatore «{delimiter}» (forzato), convertibile in Base: no",
        "{rows} rows, delimiter `{delimiter}` (forced), convertible_to_base: false",
    ),
    (
        SUMMARY_SNIFFED_TAB_CONVERTIBLE,
        "Righe: {rows}, separatore tabulazione (rilevato), convertibile in Base: sì",
        "{rows} rows, delimiter `tab` (sniffed), convertible_to_base: true",
    ),
    (
        SUMMARY_SNIFFED_TAB_NOT_CONVERTIBLE,
        "Righe: {rows}, separatore tabulazione (rilevato), convertibile in Base: no",
        "{rows} rows, delimiter `tab` (sniffed), convertible_to_base: false",
    ),
    (
        SUMMARY_SNIFFED_CHAR_CONVERTIBLE,
        "Righe: {rows}, separatore «{delimiter}» (rilevato), convertibile in Base: sì",
        "{rows} rows, delimiter `{delimiter}` (sniffed), convertible_to_base: true",
    ),
    (
        SUMMARY_SNIFFED_CHAR_NOT_CONVERTIBLE,
        "Righe: {rows}, separatore «{delimiter}» (rilevato), convertibile in Base: no",
        "{rows} rows, delimiter `{delimiter}` (sniffed), convertible_to_base: false",
    ),
    (
        KEY_DROPPED_KEPT,
        "La proprietà «{property}» non entra in una cella CSV semplice in {count} note: resta nella colonna source_json",
        "key `{property}` cannot be represented as a scalar CSV cell in {count} note(s); preserved in source_json column",
    ),
    (
        KEY_DROPPED_OMITTED,
        "La proprietà «{property}» non entra in una cella CSV semplice in {count} note: è omessa",
        "key `{property}` cannot be represented as a scalar CSV cell in {count} note(s); omitted",
    ),
    (
        WITH_META_OFF,
        "«with_meta=false» omette la colonna reversibile «source_json»: si esportano solo il corpo e le proprietà scalari",
        "with_meta=false omits the reversible source_json column; only body and scalar properties are exported",
    ),
    (
        FORMULA_CELL,
        "Cella con una formula di foglio di calcolo, preceduta da un apostrofo: il Markdown esatto resta recuperabile da source_json, quando la colonna è attiva",
        "spreadsheet-formula cell prefixed with apostrophe; exact Markdown remains recoverable from source_json when enabled",
    ),
];

/// The delimiters a CSV may use, the likeliest first.
const DELIMITERS: [u8; 4] = [b',', b';', b'\t', b'|'];
/// How many records the delimiter is guessed from.
const SNIFFED_RECORDS: usize = 6;

pub const IMPORT_CSV_NOTE: &str = "csv import";
pub const TARGET_CSV_FILES: &str = "importers.csv";

fn media_base(media: Option<&str>) -> Option<&str> {
    media.map(|m| m.split(';').next().unwrap_or(m).trim())
}

/// The delimiter that cuts the first records into columns. The records are read
/// with the quotes each candidate gives them, so a comma, a semicolon or a line
/// break inside a quoted cell never counts. Best is the widest header whose
/// rows are all as wide; then the widest one no row overflows (a row may leave
/// out its last cells); a comma when nothing cuts.
fn sniff_delimiter(text: &str) -> u8 {
    let mut best = (0u8, 1usize, b',');
    for delim in DELIMITERS {
        let Ok(records) = parse_records(text, delim, SNIFFED_RECORDS) else {
            continue;
        };
        let mut widths = records
            .iter()
            .filter(|(_, cells)| cells.iter().any(|cell| !cell.trim().is_empty()))
            .map(|(_, cells)| cells.len());
        let Some(header) = widths.next().filter(|&width| width > 1) else {
            continue;
        };
        let (mut even, mut overflow) = (true, false);
        for width in widths {
            even &= width == header;
            overflow |= width > header;
        }
        let rank = if even { 2 } else { u8::from(!overflow) };
        if rank > 0 && (rank, header) > (best.0, best.1) {
            best = (rank, header, delim);
        }
    }
    best.2
}

/// Excel's own first line, `sep=;`: the delimiter it names and the text after it.
fn declared_delimiter(text: &str) -> Option<(u8, &str)> {
    let (first, rest) = text.split_once('\n').unwrap_or((text, ""));
    let first = first.strip_suffix('\r').unwrap_or(first);
    let first = first
        .strip_prefix('"')
        .and_then(|f| f.strip_suffix('"'))
        .unwrap_or(first);
    let [delim] = first.strip_prefix("sep=")?.as_bytes() else {
        return None;
    };
    DELIMITERS.contains(delim).then_some((*delim, rest))
}

/// Minimal RFC-4180 reader: quotes, doubled quotes, embedded newlines.
/// Returns the first `limit` logical records with their 1-based starting line
/// numbers.
fn parse_records(
    text: &str,
    delim: u8,
    limit: usize,
) -> Result<Vec<(usize, Vec<String>)>, PluginError> {
    let mut out: Vec<(usize, Vec<String>)> = Vec::new();
    let mut field = String::new();
    let mut row: Vec<String> = Vec::new();
    let mut in_quotes = false;
    let mut start_line = 1usize;
    let mut line = 1usize;
    let mut chars = text.chars().peekable();
    let d = delim as char;
    while out.len() < limit {
        let Some(c) = chars.next() else { break };
        if c == '\n' {
            line += 1;
        }
        if in_quotes {
            if c == '"' {
                if chars.peek() == Some(&'"') {
                    chars.next();
                    field.push('"');
                } else {
                    in_quotes = false;
                }
            } else {
                field.push(c);
            }
            continue;
        }
        if c == '"' && field.is_empty() {
            in_quotes = true;
            continue;
        }
        if c == '\r' {
            if chars.peek() == Some(&'\n') {
                continue;
            }
            // Lone CR: end of record.
            row.push(std::mem::take(&mut field));
            out.push((start_line, std::mem::take(&mut row)));
            start_line = line + 1;
        } else if c == '\n' {
            row.push(std::mem::take(&mut field));
            out.push((start_line, std::mem::take(&mut row)));
            start_line = line;
        } else if c == d {
            row.push(std::mem::take(&mut field));
        } else {
            field.push(c);
        }
    }
    if in_quotes {
        return Err(bad_args("CSV ends inside a quoted field"));
    }
    if !field.is_empty() || !row.is_empty() {
        row.push(field);
        out.push((start_line, row));
    }
    Ok(out)
}

fn infer_scalar(raw: &str) -> (String, bool) {
    // Preserve the complete cell, including surrounding whitespace.
    if raw.len() > 500 || raw.contains('\n') || raw.contains('\r') {
        return (String::new(), false);
    }
    (crate::common::yaml_text(raw), true)
}

/// Parsed table shared by the importer and the template preview.
#[derive(Debug, Clone)]
pub struct CsvTable {
    pub headers: Vec<String>,
    pub rows: Vec<Vec<String>>,
    pub delimiter: u8,
    /// 1-based source line of each row (header excluded).
    pub lines: Vec<usize>,
}

pub fn parse_table(text: &str, forced_delim: Option<u8>) -> Result<CsvTable, PluginError> {
    // Excel's «CSV UTF-8» opens with a byte order mark: it is not part of the
    // first column's name, and it would hide the quotes around it.
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let (declared, text, skipped) = match declared_delimiter(text) {
        Some((delim, rest)) => (Some(delim), rest, 1),
        None => (None, text, 0),
    };
    let delim = forced_delim
        .or(declared)
        .unwrap_or_else(|| sniff_delimiter(text));
    let mut records = parse_records(text, delim, usize::MAX)?;
    for (line, _) in &mut records {
        *line += skipped;
    }
    if records.is_empty() {
        return Err(bad_args("CSV source has no rows"));
    }
    let headers: Vec<String> = records[0].1.iter().map(|h| h.trim().to_string()).collect();
    if headers.iter().all(|h| h.is_empty()) {
        return Err(bad_args("CSV header row is empty"));
    }
    let width = headers.len().max(1);
    let mut rows = Vec::new();
    let mut lines = Vec::new();
    for (ln, mut rec) in records.into_iter().skip(1) {
        if rec.len() > width {
            return Err(bad_args(format!(
                "CSV row at line {ln} has {} cells but header has {width}",
                rec.len()
            )));
        }
        if rec.iter().all(|c| c.trim().is_empty()) {
            continue;
        }
        rec.resize(width, String::new());
        rows.push(rec);
        lines.push(ln);
        if rows.len() > MAX_CSV_ROWS {
            return Err(bad_args(format!("CSV exceeds {MAX_CSV_ROWS} rows")));
        }
    }
    Ok(CsvTable {
        headers,
        rows,
        delimiter: delim,
        lines,
    })
}

/// The same CSV row representation is used by direct and archived imports.
/// `source_file` is the full provenance (including the archive name, if any).
pub(crate) struct CsvRowNote {
    pub title: String,
    pub markdown: String,
    pub convertible: bool,
}

/// For each column, whether it holds numbers: every non-empty cell is a plain
/// number (`plain_number`) and at least one cell is non-empty. One cell that
/// is not (`n/d`, `007`, `1,500`) keeps the whole column text, so no value
/// changes type behind the person's back and a column of codes stays text.
pub(crate) fn numeric_columns(table: &CsvTable) -> Vec<bool> {
    (0..table.headers.len())
        .map(|column| {
            let mut any = false;
            for row in &table.rows {
                let cell = row.get(column).map(String::as_str).unwrap_or("");
                let value = cell.trim();
                if value.is_empty() {
                    continue;
                }
                if !infer_scalar(cell).1 || plain_number(value).is_none() {
                    return false;
                }
                any = true;
            }
            any
        })
        .collect()
}

pub(crate) fn row_note(
    headers: &[String],
    numeric: &[bool],
    row: &[String],
    source_file: &str,
    index: usize,
) -> CsvRowNote {
    let title = row
        .iter()
        .find(|c| !c.trim().is_empty())
        .map(|c| c.trim().chars().take(80).collect::<String>())
        .filter(|t| !t.is_empty())
        .unwrap_or_else(|| format!("row_{}", index + 1));
    let mut seen: BTreeMap<String, usize> = BTreeMap::new();
    let mut used: BTreeSet<String> = ["title", "source_file", "source_row", "source_sha"]
        .into_iter()
        .map(str::to_string)
        .collect();
    let mut fm_pairs: Vec<(String, String)> = Vec::new();
    let mut body_parts: Vec<String> = Vec::new();
    let mut convertible = true;
    for (hi, h) in headers.iter().enumerate() {
        let base = if h.trim().is_empty() {
            convertible = false;
            format!("col_{hi}")
        } else {
            h.trim().to_string()
        };
        let n = seen.entry(base.clone()).or_insert(0);
        *n += 1;
        let mut key = if *n == 1 {
            base.clone()
        } else {
            format!("{base}_{n}")
        };
        if *n > 1 {
            convertible = false;
        }
        while used.contains(&key) {
            *n += 1;
            key = format!("{base}_{n}");
            convertible = false;
        }
        used.insert(key.clone());
        if !is_ident(&key) {
            convertible = false;
        }
        let cell = row.get(hi).map(String::as_str).unwrap_or("");
        let (mut scalar, is_scalar) = infer_scalar(cell);
        // A numeric column writes its numbers bare (`Anno: 2021`), so the
        // Base compares them as numbers; empty cells keep their text form.
        if numeric.get(hi).copied().unwrap_or(false) {
            if let Some(number) = plain_number(cell.trim()) {
                scalar = number.to_string();
            }
        }
        // Any column name is a property name (`Stato di lettura`, `Città`):
        // the key is quoted when YAML needs it. Only long or multiline cells
        // go to the body.
        if is_scalar {
            fm_pairs.push((yaml_key(&key), scalar));
        } else {
            convertible = false;
            if !cell.is_empty() {
                body_parts.push(format!("## {key}\n\n{cell}\n"));
            }
        }
    }
    let sha = content_hash_hex(format!("{}:{}", headers.join("|"), row.join("|")).as_bytes());
    let mut fm = format!(
        "---\ntitle: {}\nsource_file: {}\nsource_row: {}\nsource_sha: {sha}\n",
        crate::common::yaml_scalar(&title),
        crate::common::yaml_scalar(source_file),
        index + 1
    );
    for (key, value) in fm_pairs {
        fm.push_str(&format!("{key}: {value}\n"));
    }
    fm.push_str("---\n\n");
    let markdown = if body_parts.is_empty() {
        format!("{fm}Row {} of `{source_file}`.\n", index + 1)
    } else {
        format!("{fm}{}\n", body_parts.join("\n"))
    };
    CsvRowNote {
        title,
        markdown,
        convertible,
    }
}

fn option_delim(request: &ImportRequest) -> Result<Option<u8>, PluginError> {
    let Some(v) = request.options.get("delimiter").and_then(|v| v.as_str()) else {
        return Ok(None);
    };
    match v {
        "," => Ok(Some(b',')),
        ";" => Ok(Some(b';')),
        "\t" | "tab" => Ok(Some(b'\t')),
        "|" => Ok(Some(b'|')),
        _ => Err(bad_args("option `delimiter` must be one of , ; tab |")),
    }
}

fn option_flag(request: &fub_abi::transfer::ExportRequest, key: &str, default: bool) -> bool {
    request
        .options
        .get(key)
        .and_then(|v| v.as_bool())
        .unwrap_or(default)
}

#[derive(Default)]
pub struct CsvImport;

impl CsvImport {
    pub fn boxed() -> Box<dyn ImportProvider> {
        Box::new(CsvImport)
    }
}

impl ImportProvider for CsvImport {
    fn can_handle(&self, source: &ImportSource) -> bool {
        match source.extension().as_deref() {
            Some("csv" | "tsv") => true,
            Some(_) => false,
            None => media_base(source.media_type.as_deref()).is_some_and(|m| {
                matches!(
                    m,
                    "text/csv" | "text/tab-separated-values" | "application/csv"
                )
            }),
        }
    }

    fn import(
        &mut self,
        source: &ImportSource,
        request: &ImportRequest,
        host: &mut dyn HostApi,
    ) -> Result<ImportReport, PluginError> {
        let (text, encoding) = crate::text::read(source, host, false)?;
        let forced = option_delim(request)?;
        // TSV extension without an explicit option still wins over sniffing.
        let forced = forced.or_else(|| {
            if source.extension().as_deref() == Some("tsv") {
                Some(b'\t')
            } else {
                None
            }
        });
        let table = parse_table(&text, forced)?;
        let mut report = ImportReport::new(request.mode);
        report.log.extend(encoding);
        let stem_base = source
            .stem()
            .filter(|s| !s.is_empty())
            .unwrap_or("imported");
        let mut clean = true;
        // Rows sharing a title would share a file: each gets its own name
        // before the conflict policy meets the vault, in preview and apply
        // alike.
        let mut taken: BTreeSet<String> = BTreeSet::new();
        let numeric = numeric_columns(&table);
        for (idx, row) in table.rows.iter().enumerate() {
            if report.documents.len() >= MAX_DOCS_PER_IMPORT {
                report.log.push(
                    notes::warning(
                        notes::LIMIT_ROWS,
                        vec![notes::count("limit", MAX_DOCS_PER_IMPORT)],
                    )
                    .about(source.name.clone()),
                );
                break;
            }
            let line = table.lines.get(idx).copied().unwrap_or(idx + 2);
            let entry = format!("{}:{}", source.name, line);
            let note = row_note(&table.headers, &numeric, row, &source.name, idx);
            let file_stem =
                title_file_stem(&note.title).unwrap_or_else(|| format!("row_{}", idx + 1));
            let mut name = format!("{stem_base}-{file_stem}.md");
            let mut suffix = 1;
            while !taken.insert(resolution_key(&name)) {
                suffix += 1;
                name = format!("{stem_base}-{file_stem}-{suffix}.md");
            }
            let wanted = request.destination(&name);
            let (doc, outcome) =
                resolve_destination(host, request, wanted, &entry, &mut report.log);
            clean &= note.convertible;
            write_doc(
                host,
                request,
                &doc,
                &note.markdown,
                outcome,
                &entry,
                &mut report,
            )?;
        }
        let convertible =
            clean && !table.headers.is_empty() && table.headers.iter().all(|h| is_ident(h.trim()));
        let tab = table.delimiter == b'\t';
        let key = match (forced.is_some(), tab, convertible) {
            (true, true, true) => SUMMARY_FORCED_TAB_CONVERTIBLE,
            (true, true, false) => SUMMARY_FORCED_TAB_NOT_CONVERTIBLE,
            (true, false, true) => SUMMARY_FORCED_CHAR_CONVERTIBLE,
            (true, false, false) => SUMMARY_FORCED_CHAR_NOT_CONVERTIBLE,
            (false, true, true) => SUMMARY_SNIFFED_TAB_CONVERTIBLE,
            (false, true, false) => SUMMARY_SNIFFED_TAB_NOT_CONVERTIBLE,
            (false, false, true) => SUMMARY_SNIFFED_CHAR_CONVERTIBLE,
            (false, false, false) => SUMMARY_SNIFFED_CHAR_NOT_CONVERTIBLE,
        };
        let mut args = vec![notes::count("rows", table.rows.len())];
        if !tab {
            args.push(Arg::text(
                "delimiter",
                (table.delimiter as char).to_string(),
            ));
        }
        report
            .log
            .push(notes::info(key, args).about(source.name.clone()));
        let _ = IMPORT_CSV_NOTE;
        Ok(report)
    }
}

/// Faithful CSV export: one row per document from scalar frontmatter.
#[derive(Default)]
pub struct CsvExport;

impl CsvExport {
    pub fn boxed() -> Box<dyn fub_abi::transfer::ExportProvider> {
        Box::new(CsvExport)
    }
}

impl ExportProvider for CsvExport {
    fn targets(&self) -> Vec<ExportTarget> {
        vec![ExportTarget {
            id: TARGET_CSV_FILES.to_string(),
            name: "CSV (one row per note)".to_string(),
            extension: Some("csv".to_string()),
        }]
    }

    fn export(
        &self,
        request: &ExportRequest,
        host: &dyn ReadApi,
        out: &mut dyn ArtifactSink,
    ) -> Result<ExportReport, PluginError> {
        if request.target != TARGET_CSV_FILES {
            return Err(bad_args(format!(
                "`{}` is not a destination of this provider",
                request.target
            )));
        }
        let with_meta = option_flag(request, "with_meta", true);
        let docs = request.selection.resolve(host)?;
        let mut report = ExportReport::default();
        let mut keys: BTreeSet<String> = BTreeSet::new();
        let mut dropped: BTreeMap<String, usize> = BTreeMap::new();
        let mut readable = 0usize;
        for doc in &docs {
            let source = match host.read_document(doc) {
                Ok(s) => s,
                Err(e) => {
                    report.log.push(notes::failed(&e).about(doc.to_string()));
                    continue;
                }
            };
            if source.len() > 32 * 1024 * 1024 {
                return Err(bad_args(format!(
                    "`{doc}` exceeds the 32 MiB CSV row limit"
                )));
            }
            readable += 1;
            let (fm, _) = match note_parts(host, doc, &source) {
                Ok(parts) => parts,
                Err(e) => {
                    // La riga esce lo stesso, col sorgente intero nel corpo:
                    // l'avviso dice perché le sue proprietà non hanno colonne.
                    report.log.push(notes::failed(&e).about(doc.to_string()));
                    (serde_json::Map::new(), source.as_str())
                }
            };
            for (k, v) in fm {
                if scalar_cell(&v).is_some() {
                    keys.insert(k);
                } else {
                    *dropped.entry(k).or_insert(0) += 1;
                }
            }
        }
        if readable == 0 {
            return Err(bad_args(
                "none of the selected documents could be read as CSV input",
            ));
        }
        let mut header = vec!["doc".to_string(), "body".to_string()];
        header.extend(keys.iter().cloned());
        if with_meta {
            header.push("source_json".to_string());
        } else {
            report
                .log
                .push(notes::warning(WITH_META_OFF, Vec::new()).about("csv.rows"));
        }
        let dropped_key = if with_meta {
            KEY_DROPPED_KEPT
        } else {
            KEY_DROPPED_OMITTED
        };
        for (k, n) in &dropped {
            report.log.push(
                notes::warning(
                    dropped_key,
                    vec![Arg::text("property", k.as_str()), notes::count("count", *n)],
                )
                .about("csv.rows".to_string()),
            );
        }
        let h = out.open_artifact("export.csv", "text/csv")?;
        // The mark Excel needs to read the file as UTF-8, like the CSV of a Base.
        let line = format!("\u{feff}{}", csv_line(&header));
        out.write_artifact(h, line.as_bytes())?;
        for doc in &docs {
            let source = match host.read_document(doc) {
                Ok(s) => s,
                Err(e) => {
                    report.log.push(notes::failed(&e).about(doc.to_string()));
                    continue;
                }
            };
            if source.len() > 32 * 1024 * 1024 {
                return Err(bad_args(format!(
                    "`{doc}` exceeds the 32 MiB CSV row limit"
                )));
            }
            // Un errore qui è già nel resoconto, dal primo giro.
            let (fm, body) = note_parts(host, doc, &source)
                .unwrap_or_else(|_| (serde_json::Map::new(), source.as_str()));
            let map: BTreeMap<String, String> = fm
                .into_iter()
                .filter_map(|(k, v)| scalar_cell(&v).map(|cell| (k, cell)))
                .collect();
            let mut rec = vec![doc.to_string(), body.to_string()];
            for k in &keys {
                rec.push(map.get(k).cloned().unwrap_or_default());
            }
            if with_meta {
                rec.push(
                    serde_json::to_string(&source)
                        .map_err(|e| bad_args(format!("`{doc}` cannot be serialized: {e}")))?,
                );
            }
            if rec
                .iter()
                .any(|cell| cell.trim_start().starts_with(['=', '+', '-', '@']))
            {
                report
                    .log
                    .push(notes::warning(FORMULA_CELL, Vec::new()).about(doc.to_string()));
            }
            let line = csv_line(&rec);
            for chunk in line.as_bytes().chunks(64 * 1024) {
                out.write_artifact(h, chunk)?;
            }
        }
        report.artifacts.push(out.close_artifact(h)?);
        Ok(report)
    }
}

fn csv_line(cells: &[impl AsRef<str>]) -> String {
    let mut line = String::new();
    for (i, c) in cells.iter().enumerate() {
        if i > 0 {
            line.push(',');
        }
        let s = c.as_ref();
        // A CSV opened as a spreadsheet must never execute user-controlled text.
        let escaped;
        let s = if s.trim_start().starts_with(['=', '+', '-', '@']) {
            escaped = format!("'{s}");
            escaped.as_str()
        } else {
            s
        };
        if s.contains([',', '"', '\n', '\r']) {
            line.push('"');
            line.push_str(&s.replace('"', "\"\""));
            line.push('"');
        } else {
            line.push_str(s);
        }
    }
    line.push('\n');
    line
}

/// Le proprietà e il corpo di una nota **come li legge il suo formato**: il
/// frontmatter è quello del modello
/// ([`read_model`](fub_abi::traits::VaultRead::read_model), il parse YAML del
/// provider), il corpo comincia dove il modello dice
/// ([`DocumentModel::body_start`](fub_abi::model::DocumentModel::body_start)),
/// la stessa regola con cui l'export Markdown toglie la testa. Nessuna
/// seconda lettura dei delimitatori `---` qui: una chiave con spazi o accenti
/// («Stato di lettura»), una chiave o un valore tra virgolette arrivano come
/// li vede il resto di Fub. Una testa che il formato non sa leggere non è un
/// frontmatter: resta nel corpo, mai buttata.
fn note_parts<'a>(
    host: &dyn ReadApi,
    doc: &DocId,
    source: &'a str,
) -> Result<(serde_json::Map<String, serde_json::Value>, &'a str), PluginError> {
    let model = host.read_model(doc)?;
    if !model.frontmatter_present {
        return Ok((serde_json::Map::new(), source));
    }
    match model.body_start(source) {
        Ok(Some(start)) => Ok((model.frontmatter.0, &source[start..])),
        Ok(None) => Ok((model.frontmatter.0, source)),
        // Il modello non viene da questo testo: il file è cambiato fra le due
        // letture, e tagliare a quello span taglierebbe a caso.
        Err(_) => Err(PluginError::Internal(
            format!("`{doc}` changed while it was being exported").into(),
        )),
    }
}

/// Il testo della cella di un valore del frontmatter, o `None` se il valore
/// non sta in una cella (lista, mappa, testo su più righe o oltre 500 byte):
/// resta nella colonna `source_json` e il resoconto lo nomina. Una chiave
/// senza valore è una cella vuota, non una colonna persa.
fn scalar_cell(value: &serde_json::Value) -> Option<String> {
    match value {
        serde_json::Value::Null => Some(String::new()),
        serde_json::Value::Bool(b) => Some(b.to_string()),
        serde_json::Value::Number(n) => Some(n.to_string()),
        serde_json::Value::String(s) if s.len() <= 500 && !s.contains(['\n', '\r']) => {
            Some(s.clone())
        }
        serde_json::Value::String(_)
        | serde_json::Value::Array(_)
        | serde_json::Value::Object(_) => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use fub_abi::traits::VaultRead;
    use fub_sdk::testing::MemoryHost;

    // IMP-712: una colonna con spazi o accenti è una proprietà come le altre;
    // la chiave prende le virgolette solo quando YAML le chiede.
    fn columns(text: &str) -> (u8, Vec<String>, Vec<Vec<String>>) {
        let table = parse_table(text, None).expect("the CSV reads");
        (table.delimiter, table.headers, table.rows)
    }

    #[test]
    fn a_byte_order_mark_is_not_part_of_the_first_column() {
        for text in [
            "\u{feff}Nome;Voto\r\nAda;9\r\n",
            "\u{feff}\"Nome\";\"Voto\"\r\n\"Ada\";9\r\n",
        ] {
            let (_, headers, rows) = columns(text);
            assert_eq!(headers, ["Nome", "Voto"]);
            assert_eq!(rows, [["Ada", "9"]]);
        }
    }

    #[test]
    fn delimiters_and_line_breaks_inside_quotes_do_not_mislead_the_guess() {
        let (delim, headers, rows) =
            columns("Nome;Nota\nAda;\"uno; due, tre\"\nLeo;\"prima\nseconda\"\n");
        assert_eq!(delim, b';');
        assert_eq!(headers, ["Nome", "Nota"]);
        assert_eq!(rows, [["Ada", "uno; due, tre"], ["Leo", "prima\nseconda"]]);
        // The header alone holds commas inside quotes.
        let (delim, headers, _) = columns("\"Cognome, nome\"\tVoto\nAda\t9\n");
        assert_eq!((delim, headers.len()), (b'\t', 2));
        // Rows that leave out their last cells.
        let (delim, _, rows) = columns("a;b;c\n1;2\n3;4;5\n");
        assert_eq!(delim, b';');
        assert_eq!(rows, [["1", "2", ""], ["3", "4", "5"]]);
        // Nothing cuts: one column.
        assert_eq!(columns("Nome\nAda\n").1, ["Nome"]);
    }

    #[test]
    fn the_first_line_of_excel_names_the_delimiter() {
        let table = parse_table("\u{feff}sep=;\r\nNome;Voto\r\nAda;9,5\r\n", None).unwrap();
        assert_eq!(table.delimiter, b';');
        assert_eq!(table.headers, ["Nome", "Voto"]);
        assert_eq!(table.lines, [3]);
    }

    #[test]
    fn every_column_name_is_a_property() {
        let csv = "Nome,Città,Stato di lettura,Note: varie,2021\nAlfa,Milano,In corso,a,b\n";
        let mut host = MemoryHost::new();
        let report = CsvImport
            .import(
                &ImportSource::text_source("prova.csv", csv),
                &ImportRequest::apply(),
                &mut host,
            )
            .unwrap();
        let note = host.read_document(&report.documents[0].doc).unwrap();
        let front = note.split("---\n").nth(1).unwrap();
        assert!(front.contains("Città: Milano\n"), "{note}");
        assert!(front.contains("Stato di lettura: In corso\n"), "{note}");
        assert!(front.contains("\"Note: varie\": a\n"), "{note}");
        assert!(front.contains("\"2021\": b\n"), "{note}");
        assert!(!note.contains("## "), "{note}");
    }

    /// Le righe di un CSV esportato, cella per cella (virgolette CSV tolte).
    fn csv_rows(text: &str) -> Vec<Vec<String>> {
        let table = parse_table(text, Some(b',')).unwrap();
        let mut rows = vec![table.headers];
        rows.extend(table.rows);
        rows
    }

    /// Una nota col suo modello, letto dal provider Markdown come fa il kernel.
    fn host_with_note(id: &str, text: &str) -> MemoryHost {
        use fub_abi::format::{DocumentSource, FormatProvider, ParseContext};
        let model = fub_format_markdown::MarkdownProvider
            .parse(
                &DocumentSource::Text(text.to_string()),
                &ParseContext::obsidian(id),
            )
            .unwrap();
        MemoryHost::new()
            .with_document(id, text)
            .with_model(id, model)
    }

    fn export_csv(host: &MemoryHost, id: &str) -> (String, ExportReport) {
        let mut request = ExportRequest::new(
            TARGET_CSV_FILES,
            fub_abi::transfer::ExportSelection::Documents(vec![DocId::new(id)]),
        );
        request.options = serde_json::json!({ "with_meta": false });
        let mut sink = Sink(Vec::new());
        let report = CsvExport.export(&request, host, &mut sink).unwrap();
        (String::from_utf8(sink.0).unwrap(), report)
    }

    struct Sink(Vec<u8>);
    impl ArtifactSink for Sink {
        fn open_artifact(
            &mut self,
            _: &str,
            _: &str,
        ) -> Result<fub_abi::transfer::ArtifactHandle, PluginError> {
            Ok(fub_abi::transfer::ArtifactHandle(1))
        }
        fn write_artifact(
            &mut self,
            _: fub_abi::transfer::ArtifactHandle,
            bytes: &[u8],
        ) -> Result<(), PluginError> {
            self.0.extend_from_slice(bytes);
            Ok(())
        }
        fn close_artifact(
            &mut self,
            _: fub_abi::transfer::ArtifactHandle,
        ) -> Result<fub_abi::transfer::ExportArtifact, PluginError> {
            Ok(fub_abi::transfer::ExportArtifact::bytes(
                "export.csv",
                "text/csv",
                self.0.clone(),
            ))
        }
    }

    // Seguito di IMP-712 sull'export «una riga per nota»: le chiavi con
    // spazi, accenti o virgolette sono colonne come le altre, i valori escono
    // senza la sintassi YAML e il corpo non si porta dietro la testa.
    #[test]
    fn export_keeps_every_property_name_and_value() {
        let note = "---\nCittà: Milano\nStato di lettura: In corso\n\"Note: varie\": a\n\
                    titolo: \"Alfa: uno\"\nanno: 2021\nvuota:\ntags:\n  - lavoro\n---\n\nCorpo della nota.\n";
        let host = host_with_note("Alfa.md", note);
        let (csv, report) = export_csv(&host, "Alfa.md");
        let rows = csv_rows(&csv);
        assert_eq!(rows.len(), 2, "{csv}");
        let cell = |key: &str| {
            let at = rows[0].iter().position(|h| h == key);
            at.map(|at| rows[1][at].as_str())
        };
        assert_eq!(cell("Città"), Some("Milano"), "{csv}");
        assert_eq!(cell("Stato di lettura"), Some("In corso"), "{csv}");
        assert_eq!(cell("Note: varie"), Some("a"), "{csv}");
        assert_eq!(cell("titolo"), Some("Alfa: uno"), "{csv}");
        assert_eq!(cell("anno"), Some("2021"), "{csv}");
        assert_eq!(cell("vuota"), Some(""), "{csv}");
        assert_eq!(cell("body"), Some("Corpo della nota.\n"), "{csv}");
        assert_eq!(cell("tags"), None, "una lista non sta in una cella");
        assert!(
            report.log.iter().any(|n| n.message.contains("tags")),
            "la lista saltata è nel resoconto"
        );
    }

    // Una testa che il formato non sa leggere non è un frontmatter: resta
    // nel corpo intera, senza colonne inventate.
    #[test]
    fn export_keeps_an_unreadable_header_in_the_body() {
        let note = "---\nCittà: [Milano\n---\nCorpo.\n";
        let host = host_with_note("Rotta.md", note);
        let (csv, _) = export_csv(&host, "Rotta.md");
        let rows = csv_rows(&csv);
        assert_eq!(rows[0], ["doc", "body"], "{csv}");
        // L'apostrofo è la difesa dalle formule di `csv_line`, non una perdita.
        assert_eq!(rows[1][1], format!("'{note}"), "{csv}");
    }

    // IMP-510: una barra nel titolo cambia solo il carattere vietato del nome.
    #[test]
    fn a_slash_in_the_title_keeps_the_name() {
        let csv = "Numero,Cliente\nFattura 2026/031,Panificio\n";
        let mut host = MemoryHost::new();
        let report = CsvImport
            .import(
                &ImportSource::text_source("Fatture.csv", csv),
                &ImportRequest::apply(),
                &mut host,
            )
            .unwrap();
        assert_eq!(
            report.documents[0].doc.as_str(),
            "Fatture-Fattura 2026-031.md"
        );
        let note = host.read_document(&report.documents[0].doc).unwrap();
        assert!(note.contains("title: Fattura 2026/031\n"), "{note}");
    }
}
