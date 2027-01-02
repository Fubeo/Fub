//! Shared limits, naming, hashing and write helpers for every provider.
//!
//! All user-visible failures go through [`PluginError`]; anything about one
//! piece of a half-successful transfer is an outcome/note, never a top-level
//! error. `Cancelled` always propagates as `Err` so a cancelled job never
//! reports a partial success as complete.

use fub_abi::edit::Revision;
use fub_abi::model::DocId;
use fub_abi::rules::path_policy::is_dos_device;
use fub_abi::text::Arg;
use fub_abi::traits::HostApi;
use fub_abi::transfer::{
    ConflictPolicy, ImportMode, ImportOutcome, ImportReport, ImportRequest, TransferNote,
};
use fub_abi::PluginError;

use crate::notes;
use crate::receipts;
use crate::source_errors::{self as errors, bad_file};

/// Largest single source accepted without an explicit chunked path.
pub const MAX_SOURCE_BYTES: u64 = 64 * 1024 * 1024;
/// Largest single archive entry after inflation.
pub const MAX_ENTRY_BYTES: u64 = 32 * 1024 * 1024;
/// Largest total inflation of one archive (zip-bomb ceiling).
pub const MAX_TOTAL_UNCOMPRESSED: u64 = 256 * 1024 * 1024;
/// Most entries accepted from one archive.
pub const MAX_ENTRIES: usize = 10_000;
/// Compression ratio above which an entry is treated as hostile when it is
/// also large (small highly-compressible files are legitimate).
pub const BOMB_RATIO: u64 = 200;
/// Size above which the ratio check applies.
pub const BOMB_MIN_BYTES: u64 = 10 * 1024 * 1024;
/// Most rows converted from one CSV.
pub const MAX_CSV_ROWS: usize = 100_000;
/// Most notes written by one import call (archive fan-out guard).
pub const MAX_DOCS_PER_IMPORT: usize = 10_000;
/// Private staging/manifest payload ceiling (data space).
pub const MAX_MANIFEST_BYTES: usize = 1024 * 1024;

pub fn bad_args(msg: impl Into<String>) -> PluginError {
    PluginError::BadArgs(msg.into().into())
}

pub fn permission_denied(msg: impl Into<String>) -> PluginError {
    PluginError::PermissionDenied(msg.into().into())
}

pub fn unserved(msg: impl Into<String>) -> PluginError {
    PluginError::Unserved(msg.into().into())
}

pub fn io_error(msg: impl Into<String>) -> PluginError {
    PluginError::Io(msg.into().into())
}

pub fn is_cancelled(err: &PluginError) -> bool {
    matches!(err, PluginError::Cancelled(_))
}

/// La cartella del vault contiene almeno una nota, a qualunque profondità?
/// La stessa domanda di `note.daily` (l'anagrafe del vault, una voce sola);
/// un errore vale «no».
pub fn folder_has_notes(host: &dyn HostApi, folder: &str) -> bool {
    use fub_abi::traits::{EntryKind, FolderScope, IndexQuery, IndexResult, Page};
    matches!(
        host.query_index(IndexQuery::Entries {
            of_kind: Some(EntryKind::Document),
            within: Some(FolderScope {
                path: folder.to_string(),
                descendants: true,
            }),
            page: Some(Page::new(0, 1)),
        }),
        Ok(IndexResult::Entries(found)) if !found.items.is_empty()
    )
}

/// Content hash as lowercase hex (no `sha256:` prefix).
pub fn content_hash_hex(bytes: &[u8]) -> String {
    Revision::of_bytes(bytes)
        .as_str()
        .trim_start_matches("sha256:")
        .to_owned()
}

/// A key that can be written bare as a frontmatter key: ASCII letters,
/// digits, `_` and `-`, starting with a letter or `_`, at most 64 bytes.
/// Anything else (a `:`, a newline, a `#`) would change the YAML structure.
pub fn is_ident(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 64
        && s.chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
        && s.chars()
            .next()
            .is_some_and(|c| c.is_ascii_alphabetic() || c == '_')
}

/// Le etichette di un altro programma come proprietà `tags`: ognuna un tag
/// solo, anche se il suo nome ha spazi. Quelle scritte in altro modo
/// finiscono in `warnings`; una che non può essere un tag resta com'è.
pub(crate) fn tags_property<'a>(
    names: impl IntoIterator<Item = &'a str>,
    warnings: &mut Vec<fub_abi::text::Message>,
) -> String {
    let mut out = String::new();
    let mut changed = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for name in names {
        let name = name.trim();
        if name.is_empty() {
            continue;
        }
        let tag = fub_abi::rules::tag::tag_from_name(name).unwrap_or_else(|| name.to_string());
        if tag != name.trim_start_matches('#') {
            changed.push(format!("{name} → #{tag}"));
        }
        if seen.insert(tag.clone()) {
            out.push_str(&format!("  - {}\n", yaml_scalar(&tag)));
        }
    }
    if !changed.is_empty() {
        warnings.push(crate::notes::message(
            crate::notes::TAGS_RENAMED,
            vec![fub_abi::text::Arg::text("names", changed.join(", "))],
        ));
    }
    if out.is_empty() {
        out
    } else {
        format!("tags:\n{out}")
    }
}

/// Una destinazione dentro `](…)`: con spazi o parentesi regge solo fra `<>`.
pub(crate) fn link_target(target: &str) -> std::borrow::Cow<'_, str> {
    if target.contains([' ', '(', ')']) {
        format!("<{target}>").into()
    } else {
        target.into()
    }
}

/// Un testo come scalare YAML che si rilegge uguale: nudo quando si può, fra
/// virgolette quando YAML lo taglierebbe (` #`, `:`), lo prenderebbe per un
/// elenco (`- `, `? `) o un separatore (`---`), o ne cambierebbe il tipo
/// (`true`, `no`, `~`, un numero). È la stessa regola di `yamlScalar` nel
/// ritaglio delle pagine web (`apps/clipper/src/convert.js`).
pub fn yaml_scalar(raw: &str) -> String {
    let risky_first = raw
        .chars()
        .next()
        .is_none_or(|first| ":#[]{},&*!|>'\"%@`".contains(first));
    let risky_body = raw.contains(':')
        || raw.chars().any(breaks_plain_text)
        || raw.starts_with(char::is_whitespace)
        || raw.ends_with(char::is_whitespace)
        || raw
            .match_indices('#')
            .any(|(at, _)| raw[..at].ends_with(char::is_whitespace));
    let starts_structure = ["-", "?", "---", "..."].iter().any(|mark| {
        raw.strip_prefix(mark)
            .is_some_and(|rest| rest.is_empty() || rest.starts_with([' ', '\t']))
    });
    if risky_first || risky_body || starts_structure || looks_typed(raw) {
        yaml_quoted(raw)
    } else {
        raw.to_string()
    }
}

/// I caratteri che YAML non lascia in uno scalare nudo, o legge come un a capo.
fn breaks_plain_text(c: char) -> bool {
    c.is_control() || matches!(c, '\u{2028}' | '\u{2029}')
}

/// Fra virgolette doppie. JSON lascia com'erano il DEL, i controlli da U+0080
/// e i separatori di riga, che YAML invece rifiuta o piega: qui si scappano.
fn yaml_quoted(raw: &str) -> String {
    let json = serde_json::to_string(raw).expect("UTF-8 string is JSON-serializable");
    let mut out = String::with_capacity(json.len());
    for c in json.chars() {
        if breaks_plain_text(c) {
            out.push_str(&format!("\\u{:04x}", u32::from(c)));
        } else {
            out.push(c);
        }
    }
    out
}

/// Un testo che YAML 1.1 o 1.2 leggerebbe come booleano, nullo o numero.
fn looks_typed(raw: &str) -> bool {
    const WORDS: [&str; 9] = ["y", "n", "yes", "no", "on", "off", "true", "false", "null"];
    if WORDS.iter().any(|word| raw.eq_ignore_ascii_case(word)) || matches!(raw, "~" | "=" | "<<") {
        return true;
    }
    let number = raw
        .strip_prefix(['+', '-'])
        .unwrap_or(raw)
        .to_ascii_lowercase();
    if matches!(number.as_str(), ".inf" | ".nan") {
        return true;
    }
    for (prefix, radix) in [("0x", 16), ("0o", 8), ("0b", 2)] {
        if let Some(digits) = number.strip_prefix(prefix) {
            return digits.chars().any(|c| c.is_digit(radix))
                && digits.chars().all(|c| c == '_' || c.is_digit(radix));
        }
    }
    number
        .strip_prefix('.')
        .unwrap_or(&number)
        .starts_with(|c: char| c.is_ascii_digit())
        && number
            .bytes()
            .all(|b| b.is_ascii_digit() || matches!(b, b'_' | b'.' | b'-' | b'+' | b'e'))
}

/// Un numero scritto col punto, senza zeri in testa né separatori delle
/// migliaia, che un `f64` tiene senza perdite. `007`, un CAP come `00184`,
/// `1,500`, `1e5` e `+3` restano testo. È la regola unica dei numeri di un
/// CSV, dall'export di Notion e da ogni altro CSV.
pub(crate) fn plain_number(value: &str) -> Option<&str> {
    let digits = value.strip_prefix('-').unwrap_or(value);
    let (whole, fraction) = match digits.split_once('.') {
        Some((whole, fraction)) => (whole, Some(fraction)),
        None => (digits, None),
    };
    let plain = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
    let ok = plain(whole)
        && (whole == "0" || !whole.starts_with('0'))
        && fraction.is_none_or(plain)
        && whole.len() + fraction.map_or(0, str::len) <= 15;
    ok.then_some(value)
}

/// Un testo come valore YAML che torna identico: le virgolette quando un `#`
/// o un carattere di controllo cambierebbero la lettura. È la regola delle
/// proprietà di testo di Notion, dallo ZIP e dall'API.
pub(crate) fn yaml_text(raw: &str) -> String {
    if raw.contains('#') || raw.chars().any(char::is_control) {
        yaml_quoted(raw)
    } else {
        yaml_scalar(raw)
    }
}

/// A property name as a YAML key that reads back as the same text: bare when
/// it is a plain name (`Stato di lettura`, `Città`), quoted when a `:`,
/// a `#`, a leading special character or a typed look (`2021`, `true`) would
/// change what YAML reads.
pub fn yaml_key(raw: &str) -> String {
    if is_ident(raw) {
        return raw.to_string();
    }
    let scalar = yaml_scalar(raw);
    if scalar == raw && !raw.contains('#') && !raw.chars().any(char::is_control) {
        raw.to_string()
    } else {
        yaml_quoted(raw)
    }
}

/// A row title as a file stem: the characters a path cannot hold (`/`, `\`,
/// controls) become `-` or a space, the rest stays, so «Fattura 2026/031»
/// becomes `Fattura 2026-031` instead of losing its name. `None` when
/// nothing namable remains.
pub fn title_file_stem(title: &str) -> Option<String> {
    let stem: String = title
        .chars()
        .map(|c| match c {
            '/' | '\\' => '-',
            '\0' => ' ',
            c if c.is_control() => ' ',
            c => c,
        })
        .collect();
    let stem = stem.split_whitespace().collect::<Vec<_>>().join(" ");
    // The same bounds as `sanitize_component`: cut instead of refusing.
    let mut cut = String::new();
    for c in stem.chars() {
        if cut.chars().count() >= 120 || cut.len() + c.len_utf8() > 200 {
            break;
        }
        cut.push(c);
    }
    let stem = cut.trim_end().to_string();
    sanitize_component(&stem)
}

/// One component of a vault path: trimmed, no empty / `.` / `..`, no
/// separators, no controls, bounded length. `None` = not namable.
pub fn sanitize_component(raw: &str) -> Option<String> {
    let t = raw.trim();
    if t.is_empty() || t == "." || t == ".." {
        return None;
    }
    if t.contains('/') || t.contains('\\') || t.contains('\0') {
        return None;
    }
    if t.chars().any(|c| c.is_control()) {
        return None;
    }
    if t.len() > 200 || t.chars().count() > 120 {
        return None;
    }
    // Windows-reserved bare stems travel badly through sync; keep them
    // addressable by suffixing instead of refusing the whole entry.
    // The suffix goes on the part Windows looks at, before the first dot:
    // `con.old_` would still be the console.
    if is_dos_device(t) {
        let bare = t.find('.').unwrap_or(t.len());
        return Some(format!("{}_{}", t[..bare].trim_end(), &t[bare..]));
    }
    Some(t.to_string())
}

/// Stem of an archive entry / source name with the same rule as
/// [`ImportSource::stem`](fub_abi::transfer::ImportSource::stem): single
/// trailing component, no extension, trimmed, never `.`/`..`.
pub fn entry_stem(name: &str) -> Option<String> {
    let base = name.rsplit(['/', '\\']).next().unwrap_or(name);
    let stem = match base.rsplit_once('.') {
        Some((s, _)) if !s.is_empty() => s,
        _ => base,
    };
    sanitize_component(stem)
}

/// Join sanitized folder components + file name into a `DocId` string.
/// Returns `None` when nothing namable remains.
pub fn join_doc_path(folder: &[String], file: &str) -> Option<String> {
    let f = sanitize_component(file)?;
    let mut parts: Vec<String> = Vec::with_capacity(folder.len() + 1);
    for c in folder {
        parts.push(sanitize_component(c)?);
    }
    parts.push(f);
    Some(parts.join("/"))
}

/// Resolve the destination for one document under the requested folder,
/// following the conflict policy. Read-only: safe in `Preview`.
pub fn resolve_destination(
    host: &dyn HostApi,
    request: &ImportRequest,
    wanted: DocId,
    entry: &str,
    log: &mut Vec<TransferNote>,
) -> (DocId, ImportOutcome) {
    let occupied = host
        .list_documents(None)
        .map(|p| p.items.contains(&wanted))
        .unwrap_or(false);
    match (occupied, request.on_conflict) {
        (false, _) => (wanted, ImportOutcome::Created),
        (true, ConflictPolicy::Skip) => (wanted.clone(), ImportOutcome::Skipped),
        (true, ConflictPolicy::Replace) => (wanted, ImportOutcome::Replaced),
        (true, ConflictPolicy::Rename) => {
            let free = host.free_name(&wanted);
            log.push(
                notes::warning(
                    notes::NAME_TAKEN,
                    vec![
                        Arg::text("wanted", wanted.as_str()),
                        Arg::text("free", free.as_str()),
                    ],
                )
                .about(entry.to_string()),
            );
            (free, ImportOutcome::Created)
        }
    }
}

/// Binary assets are not necessarily indexed as documents; existence must be
/// determined by byte read, never by `list_documents`.
pub fn resolve_binary_destination(
    host: &dyn HostApi,
    request: &ImportRequest,
    wanted: DocId,
    entry: &str,
    log: &mut Vec<TransferNote>,
) -> Result<(DocId, ImportOutcome), PluginError> {
    let occupied = match host.read_document_bytes(&wanted) {
        Ok(_) => true,
        Err(PluginError::NotFound(_)) => false,
        Err(error) => return Err(error),
    };
    Ok(match (occupied, request.on_conflict) {
        (false, _) => (wanted, ImportOutcome::Created),
        (true, ConflictPolicy::Skip) => (wanted, ImportOutcome::Skipped),
        (true, ConflictPolicy::Replace) => (wanted, ImportOutcome::Replaced),
        (true, ConflictPolicy::Rename) => {
            let free = host.free_name(&wanted);
            log.push(
                notes::warning(
                    notes::NAME_TAKEN,
                    vec![
                        Arg::text("wanted", wanted.as_str()),
                        Arg::text("free", free.as_str()),
                    ],
                )
                .about(entry),
            );
            (free, ImportOutcome::Created)
        }
    })
}

/// Write one document, honouring `Preview` (no writes). A write that fails
/// becomes [`ImportOutcome::Failed`] so the import stays valid.
///
/// `Err` means the import must stop: it was cancelled, or the write could not
/// be announced or proven (its intention or receipt was not saved). Callers propagate it;
/// turning it into a log note would make rollback take the target for one the
/// import never touched, and drop the copy of what was there before.
pub fn write_doc(
    host: &mut dyn HostApi,
    request: &ImportRequest,
    doc: &DocId,
    text: &str,
    outcome: ImportOutcome,
    entry: &str,
    report: &mut ImportReport,
) -> Result<(), PluginError> {
    debug_assert_eq!(report.mode, request.mode);
    let writes = matches!(outcome, ImportOutcome::Created | ImportOutcome::Replaced)
        && request.mode == ImportMode::Apply;
    let outcome = if writes {
        let done = if outcome == ImportOutcome::Replaced {
            // Condizionata alla revisione che il preflight ha visto, se il
            // commit l'ha detta: una modifica arrivata dopo non si copre.
            let base = receipts::base_for(request, doc);
            receipts::may_replace(request, doc).map_or_else(failed, |()| {
                proven_write(host, request, doc, text.as_bytes(), |host| {
                    host.write_document(doc, text, base).map(Some)
                })
            })
        } else {
            proven_write(host, request, doc, text.as_bytes(), |host| {
                host.create_document(doc, text).map(|()| None)
            })
        };
        done?.map_or_else(|error| notes::outcome(&error), |()| outcome)
    } else {
        outcome
    };
    report.documents.push(fub_abi::transfer::ImportedDocument {
        doc: doc.clone(),
        outcome,
        entry: Some(entry.to_string()),
    });
    Ok(())
}

/// L'esito di una scrittura: `Err` ferma l'import, `Ok(Err)` è una riga
/// [`ImportOutcome::Failed`] del rapporto.
type Written = Result<Result<(), PluginError>, PluginError>;

fn failed(error: PluginError) -> Written {
    if is_cancelled(&error) {
        Err(error)
    } else {
        Ok(Err(error))
    }
}

/// Scrive `doc` fra l'intenzione e la ricevuta: in ogni istante il rollback sa
/// quali note l'import può aver lasciato. Una creazione non rende la revisione: è
/// quella dei byte scritti. Riletta dal disco potrebbe già essere quella di un
/// altro programma, e il rollback butterebbe la sua modifica.
fn proven_write(
    host: &mut dyn HostApi,
    request: &ImportRequest,
    doc: &DocId,
    bytes: &[u8],
    write: impl FnOnce(&mut dyn HostApi) -> Result<Option<Revision>, PluginError>,
) -> Written {
    receipts::intend(host, request, doc, bytes)?;
    match write(host) {
        Ok(revision) => {
            if receipts::armed(request) {
                let written = revision.unwrap_or_else(|| Revision::of_bytes(bytes));
                receipts::record(host, request, doc, &written)?;
            }
            Ok(Ok(()))
        }
        Err(error) => {
            // Rifiutata perché lì c'è la nota di un altro: l'intenzione non la
            // deve rivendicare. Con ogni altro errore non si sa se qualcosa è
            // stato scritto, e l'intenzione resta a dirlo.
            if matches!(
                error,
                PluginError::AlreadyExists(_) | PluginError::Conflict(_)
            ) {
                receipts::withdraw(host, request, doc)?;
            }
            failed(error)
        }
    }
}

/// Binary assets use the same preview/conflict semantics as notes, but byte
/// writes are revision-guarded so a race cannot replace a user's attachment.
pub fn write_asset(
    host: &mut dyn HostApi,
    request: &ImportRequest,
    doc: &DocId,
    bytes: &[u8],
    outcome: ImportOutcome,
    entry: &str,
    report: &mut ImportReport,
) -> Result<(), PluginError> {
    let writes = matches!(outcome, ImportOutcome::Created | ImportOutcome::Replaced)
        && request.mode == ImportMode::Apply;
    let outcome = if writes {
        let base = if outcome == ImportOutcome::Replaced {
            // La revisione del preflight, se il commit l'ha detta; senza,
            // quella di adesso (la guardia di sempre).
            receipts::may_replace(request, doc)
                .and_then(|()| match receipts::expected(request, doc) {
                    Some(revision) => Ok(revision),
                    None => host.document_revision(doc),
                })
                .map(Some)
        } else {
            Ok(None)
        };
        let done = base.map_or_else(failed, |base| {
            proven_write(host, request, doc, bytes, |host| {
                host.write_document_bytes(doc, bytes, base).map(Some)
            })
        });
        done?.map_or_else(|error| notes::outcome(&error), |()| outcome)
    } else {
        outcome
    };
    report.documents.push(fub_abi::transfer::ImportedDocument {
        doc: doc.clone(),
        outcome,
        entry: Some(entry.to_string()),
    });
    Ok(())
}

/// Standard frontmatter header for imported notes.
///
/// Keeps the original identifiers verbatim (`source_id`, `source_file`,
/// `source_row`, `source_sha`) so re-imports are repeatable and collisions
/// are explainable. Dates are preserved as the source wrote them.
pub fn frontmatter(
    title: Option<&str>,
    source_file: &str,
    source_id: Option<&str>,
    source_sha: Option<&str>,
    extra: &[(&str, &str)],
) -> String {
    let mut out = String::from("---\n");
    if let Some(t) = title {
        out.push_str(&format!("title: {}\n", yaml_scalar(t)));
    }
    out.push_str(&format!("source_file: {}\n", yaml_scalar(source_file)));
    if let Some(id) = source_id {
        out.push_str(&format!("source_id: {}\n", yaml_scalar(id)));
    }
    if let Some(sha) = source_sha {
        out.push_str(&format!("source_sha: {sha}\n"));
    }
    for (k, v) in extra {
        out.push_str(&format!("{k}: {}\n", yaml_scalar(v)));
    }
    out.push_str("---\n\n");
    out
}

/// Minimal base64 decoder (standard alphabet, mandatory `=` padding,
/// whitespace rejected). Avoids a new dependency for the single ENEX `<data>`
/// case; invalid input is an error, never silent truncation: the length must
/// be a multiple of four and padding may only close the final group.
pub fn base64_decode(input: &str) -> Result<Vec<u8>, String> {
    let bytes = input.as_bytes();
    if !bytes.len().is_multiple_of(4) {
        return Err("base64 length is not a multiple of 4".to_string());
    }
    let pad = bytes.iter().rev().take_while(|&&b| b == b'=').count();
    if pad > 2 {
        return Err("too much base64 padding".to_string());
    }
    let data_len = bytes.len() - pad;
    let mut out: Vec<u8> = Vec::with_capacity(bytes.len() / 4 * 3);
    let mut buf: u32 = 0;
    let mut bits: u8 = 0;
    for (i, &b) in bytes.iter().enumerate() {
        let v = match b {
            b'A'..=b'Z' => b - b'A',
            b'a'..=b'z' => b - b'a' + 26,
            b'0'..=b'9' => b - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            b'=' if i >= data_len => break,
            b'=' => return Err("base64 padding before the end of the data".to_string()),
            _ => return Err(format!("invalid base64 character: {b:#04x}")),
        };
        buf = (buf << 6) | u32::from(v);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((buf >> bits) as u8);
            buf &= (1 << bits) - 1;
        }
    }
    Ok(out)
}

/// Fallback plain-text import: the contract's faithful minimum.
///
/// Claims `.txt`/`.text` (and `text/plain` without an extension), never
/// `.md`/`.markdown` (owned by `fub.markdown`), never `.base`/`.canvas`
/// (owned by their format crates: those fall back to source
/// text only through their own providers, never through a generic import).
#[derive(Default)]
pub struct TextImport;

impl TextImport {
    pub fn boxed() -> Box<dyn fub_abi::transfer::ImportProvider> {
        Box::new(TextImport)
    }
}

impl fub_abi::transfer::ImportProvider for TextImport {
    fn can_handle(&self, source: &fub_abi::transfer::ImportSource) -> bool {
        match source.extension().as_deref() {
            Some("txt" | "text" | "log") => true,
            Some(_) => false,
            None => source
                .media_type
                .as_deref()
                .is_some_and(|m| m.split(';').next().unwrap_or(m).trim() == "text/plain"),
        }
    }

    fn import(
        &mut self,
        source: &fub_abi::transfer::ImportSource,
        request: &fub_abi::transfer::ImportRequest,
        host: &mut dyn HostApi,
    ) -> Result<fub_abi::transfer::ImportReport, PluginError> {
        let (text, encoding) = crate::text::read(source, host, false)?;
        let stem = source
            .stem()
            .ok_or_else(|| bad_file(errors::NAME_UNUSABLE, &source.name))?;
        let mut report = ImportReport::new(request.mode);
        report.log.extend(encoding);
        let wanted = request.destination(&format!("{stem}.md"));
        let (doc, outcome) =
            resolve_destination(host, request, wanted, &source.name, &mut report.log);
        let body = format!(
            "{}{}",
            frontmatter(
                None,
                &source.name,
                None,
                Some(&content_hash_hex(text.as_bytes())),
                &[]
            ),
            text.trim_end()
        );
        write_doc(
            host,
            request,
            &doc,
            &body,
            outcome,
            &source.name,
            &mut report,
        )?;
        Ok(report)
    }
}

#[cfg(test)]
mod name_tests {
    use super::*;

    /// The suffix must leave a name Windows can open: `con.old_` is still the
    /// console, and so is `con .old`.
    #[test]
    fn a_reserved_name_is_changed_where_windows_looks() {
        for (raw, safe) in [
            ("con", "con_"),
            ("CON.old", "CON_.old"),
            ("con .old", "con_.old"),
            ("COM¹", "COM¹_"),
            ("Console", "Console"),
        ] {
            assert_eq!(sanitize_component(raw).as_deref(), Some(safe), "{raw}");
            assert!(!is_dos_device(safe));
        }
    }
}

#[cfg(test)]
mod base64_tests {
    use super::base64_decode;

    #[test]
    fn decodes_canonical_groups() {
        assert_eq!(base64_decode("").unwrap(), b"");
        assert_eq!(base64_decode("TQ==").unwrap(), b"M");
        assert_eq!(base64_decode("TWE=").unwrap(), b"Ma");
        assert_eq!(base64_decode("TWFu").unwrap(), b"Man");
    }

    #[test]
    fn rejects_incomplete_or_misplaced_input() {
        for bad in ["T", "TQ", "TWFu=", "TQ=A", "T===", "=TWF", "TW=u", "TWF\n"] {
            assert!(base64_decode(bad).is_err(), "`{bad}` must be rejected");
        }
    }
}

#[cfg(test)]
mod receipt_tests {
    use super::*;
    use fub_abi::edit::WriteBase;
    use fub_sdk::testing::MemoryHost;

    /// Un altro programma salva la nota appena nata, prima della ricevuta: la
    /// prova è dei byte dell'import, e il rollback non prende per sua la
    /// modifica di quello.
    #[test]
    fn la_ricevuta_di_una_nota_nuova_e_dei_byte_scritti() {
        let mut host = MemoryHost::new();
        let mut request = ImportRequest::apply();
        assert!(receipts::arm(&mut request, "job", []));
        let doc = DocId::new("A.md");
        proven_write(&mut host, &request, &doc, b"mia", |host| {
            host.create_document(&doc, "mia")?;
            host.write_document(&doc, "di un altro", WriteBase::Dictated)?;
            Ok(None)
        })
        .unwrap()
        .unwrap();
        match receipts::read(&host, "job", &doc).unwrap() {
            Some(receipts::Proof::Written(revision)) => {
                assert_eq!(revision, Revision::of("mia"));
            }
            _ => panic!("manca la ricevuta"),
        }
    }
}
