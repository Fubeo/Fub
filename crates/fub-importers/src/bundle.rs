//! Le note in un **TextBundle**: una cartella con `info.json`, `text.*` e
//! `assets/`. Un `.textpack` ne porta una, o più; la copia di sicurezza di Bear
//! ne porta una per nota. Qui stanno il riconoscimento, i nomi, gli allegati e
//! ciò che Bear scrive a modo suo; chi apre lo ZIP è [`crate::textpack`] o
//! [`crate::archive`].
//!
//! La nota prende il nome della sua cartella, e i nomi si decidono tutti prima
//! di scrivere: un collegamento a un'altra nota ne ha bisogno.

use crate::archive::{entry_label, is_noise, is_traversal, EntryError};
use crate::common::{
    content_hash_hex, entry_stem, resolve_binary_destination, resolve_destination,
    sanitize_component, title_file_stem, write_asset, write_doc, yaml_scalar, MAX_DOCS_PER_IMPORT,
};
use crate::notes;
use crate::prose::{self, LineKind};
use crate::source_errors::{self as errors, bad, bad_file};
use crate::textpack::{bare_end, relink};
use crate::zip::{self, EntryFailure, ZipArchive, ZipEntry};
use fub_abi::rules::tag::tag_from_name;
use fub_abi::text::Arg;
use fub_abi::traits::HostApi;
use fub_abi::transfer::{ImportOutcome, ImportReport, ImportRequest, ImportedDocument};
use fub_abi::{DocId, PluginError};
use serde_json::Value;
use std::collections::{HashMap, HashSet};

/// Il textbundle è in versione 1: lo si importa in modo transitorio.
const VERSION_1: &str = "transfer.textpack.version_1";
/// Una chiave di `info.json` senza corrispondente: `{key}` è la chiave.
const INFO_KEY_UNMAPPED: &str = "transfer.textpack.info_key_unmapped";
/// Un allegato entrato identico, byte per byte: `{name}` è il nome, `{sha}` l'impronta.
const ASSET_PRESERVED: &str = "transfer.textpack.asset_preserved";
/// Un file che non fa parte di nessuna nota: `{name}` è il nome.
const LEFT_OUT: &str = "transfer.textpack.left_out";
/// Collegamenti a note di Bear che non sono in questo file.
const BEAR_ELSEWHERE: &str = "transfer.textpack.bear_elsewhere";

/// Le frasi del rapporto di questo importatore (chiave, italiano, inglese).
pub(crate) const PHRASES: &[notes::Phrase] = &[
    (
        VERSION_1,
        "TextBundle versione 1: importato in modo transitorio",
        "textbundle version 1: imported transitionally",
    ),
    (
        INFO_KEY_UNMAPPED,
        "La chiave «{key}» di info.json non ha un corrispondente: resta nella proprietà source_payload_json",
        "info.json key `{key}` has no mapping: kept in the source_payload_json property",
    ),
    (
        ASSET_PRESERVED,
        "Allegato «{name}» entrato identico, byte per byte (sha256:{sha})",
        "asset `{name}` preserved byte-for-byte (sha256:{sha})",
    ),
    (
        LEFT_OUT,
        "«{name}» non fa parte di una nota ed è rimasto fuori",
        "`{name}` is not part of a note and was left out",
    ),
    (
        BEAR_ELSEWHERE,
        "La nota ha link a note di Bear che non sono in questo file: aprono ancora Bear",
        "the note links to Bear notes that are not in this file: they still open Bear",
    ),
];

/// Quanto si cerca la fine di un segno: oltre, il segno è testo.
const REACH: usize = 1024;
/// La parte di `info.json` che scrive Bear.
const BEAR: &str = "net.shinyfrog.bear";

/// Una cartella che ha la forma di un TextBundle.
struct Folder {
    /// Il percorso nello ZIP, vuoto per la radice.
    path: String,
    info: usize,
    texts: Vec<usize>,
    assets: Vec<(usize, String)>,
    others: Vec<usize>,
}

/// Il nome di una voce senza il `./` che mette `zip -r x .`.
fn entry_path(name: &str) -> &str {
    name.trim_start_matches("./")
}

fn split_path(path: &str) -> (&str, &str) {
    path.rsplit_once('/').unwrap_or(("", path))
}

fn folders(entries: &[ZipEntry]) -> Vec<Folder> {
    let files = || {
        entries.iter().enumerate().filter_map(|(index, entry)| {
            let file = !entry.is_dir && !entry.name.ends_with('/');
            (file && !is_noise(&entry.name) && !is_traversal(&entry.name))
                .then(|| (index, entry_path(&entry.name)))
        })
    };
    let mut found: Vec<Folder> = Vec::new();
    let mut at: HashMap<&str, usize> = HashMap::new();
    for (index, path) in files() {
        let (folder, "info.json") = split_path(path) else {
            continue;
        };
        at.entry(folder).or_insert_with(|| {
            found.push(Folder {
                path: folder.to_string(),
                info: index,
                texts: Vec::new(),
                assets: Vec::new(),
                others: Vec::new(),
            });
            found.len() - 1
        });
    }
    let is_text = |base: &str| base == "text" || base.starts_with("text.");
    for (index, path) in files() {
        let (folder, base) = split_path(path);
        if let Some(&owner) = at.get(folder).filter(|_| is_text(base)) {
            found[owner].texts.push(index);
        }
    }
    // Una cartella con `info.json` ma senza testo non è una nota, e una dentro
    // un'altra ne è un allegato.
    let above = |path: &str| {
        let mut path = path;
        let mut outer = None;
        while !path.is_empty() {
            path = split_path(path).0;
            if at.get(path).is_some_and(|&i| !found[i].texts.is_empty()) {
                outer = Some(path);
            }
        }
        outer.map(str::to_string)
    };
    let kept: HashSet<String> = found
        .iter()
        .filter(|folder| !folder.texts.is_empty() && above(&folder.path).is_none())
        .map(|folder| folder.path.clone())
        .collect();
    found.retain(|folder| kept.contains(&folder.path));
    let at: HashMap<String, usize> = found
        .iter()
        .enumerate()
        .map(|(index, folder)| (folder.path.clone(), index))
        .collect();
    for (index, path) in files() {
        let mut folder = split_path(path).0;
        let owner = loop {
            match at.get(folder) {
                Some(&owner) => break Some(owner),
                None if folder.is_empty() => break None,
                None => folder = split_path(folder).0,
            }
        };
        let Some(owner) = owner else { continue };
        let bundle = &mut found[owner];
        if index == bundle.info || bundle.texts.contains(&index) {
            continue;
        }
        let inside = path[folder.len()..].trim_start_matches('/');
        match inside.strip_prefix("assets/") {
            Some(asset) => bundle.assets.push((index, asset.to_string())),
            None => bundle.others.push(index),
        }
    }
    found
}

/// Lo ZIP ha la forma di un TextBundle?
pub(crate) fn has_bundle(entries: &[ZipEntry]) -> bool {
    !folders(entries).is_empty()
}

/// Una nota da scrivere, col suo nome già deciso.
struct Planned {
    folder: Folder,
    info: Value,
    text: usize,
    markdown: String,
    raw_sha: String,
    /// Il titolo che la nota ha in Bear.
    title: Option<String>,
    doc: DocId,
    outcome: ImportOutcome,
    label: String,
    bytes_log: Vec<fub_abi::transfer::TransferNote>,
}

impl Planned {
    fn bear(&self) -> Option<&Value> {
        self.info.get(BEAR)
    }

    fn stem(&self) -> &str {
        let name = split_path(self.doc.as_str()).1;
        name.strip_suffix(".md").unwrap_or(name)
    }
}

/// Lo ZIP aperto e ciò che se n'è già letto.
pub(crate) struct Source<'s, 'a> {
    pub archive: &'s ZipArchive<'a>,
    pub name: &'s str,
    pub prefix: Option<&'s str>,
    pub total: &'s mut u64,
    /// Voci già estratte: chi le ha chieste le lascia qui per chi viene dopo.
    pub early: &'s mut HashMap<usize, Result<Vec<u8>, EntryFailure>>,
    /// Il file è un `.textpack`: una nota sola prende il nome del file, e ciò
    /// che non è una nota non ha un'altra strada.
    pub pack: bool,
}

/// Un guasto: della voce, o di tutto l'archivio.
enum Stop {
    Entry(PluginError),
    Import(PluginError),
}

impl From<EntryError> for Stop {
    fn from(error: EntryError) -> Self {
        match error.skippable() {
            Ok(error) => Stop::Entry(error),
            Err(error) => Stop::Import(error),
        }
    }
}

impl From<PluginError> for Stop {
    fn from(error: PluginError) -> Self {
        EntryError::from(error).into()
    }
}

impl Source<'_, '_> {
    fn take(&mut self, index: usize) -> Result<Vec<u8>, Stop> {
        let extracted = match self.early.remove(&index) {
            Some(extracted) => extracted,
            None => {
                let entry = &self.archive.entries[index];
                zip::extract_entry(self.archive, entry, self.total)
            }
        };
        extracted.map_err(|failure| match failure {
            EntryFailure::Entry(error) => error.into(),
            EntryFailure::Archive(error) => Stop::Import(error),
        })
    }

    fn entry_name(&self, index: usize) -> &str {
        &self.archive.entries[index].name
    }

    fn label(&self, index: usize) -> String {
        entry_label(self.name, self.entry_name(index), self.prefix)
    }
}

/// Importa i TextBundle dell'archivio e dice quali voci ha usato: le altre
/// restano a chi chiama. Un guasto di una nota sta nel rapporto, e ferma tutto
/// solo se il file ne porta una sola. `taken` sono i nomi già presi in questa
/// importazione.
pub(crate) fn import(
    source: &mut Source<'_, '_>,
    request: &ImportRequest,
    host: &mut dyn HostApi,
    report: &mut ImportReport,
    taken: &mut HashSet<String>,
) -> Result<HashSet<usize>, PluginError> {
    let mut used: HashSet<usize> = HashSet::new();
    let found = folders(&source.archive.entries);
    let single = source.pack && found.len() == 1;
    let mut planned: Vec<Planned> = Vec::new();
    for folder in found {
        if report.documents.len() + planned.len() >= MAX_DOCS_PER_IMPORT {
            break;
        }
        let entries: Vec<usize> = [folder.info]
            .into_iter()
            .chain(folder.texts.iter().copied())
            .chain(folder.assets.iter().map(|(index, _)| *index))
            .collect();
        let info = match read_info(source, folder.info) {
            Ok(info) => info,
            Err(Stop::Import(error)) => return Err(error),
            Err(Stop::Entry(error)) if source.pack => {
                if single {
                    return Err(error);
                }
                failed(source, folder.info, request, report, &error);
                continue;
            }
            // Una cartella che ha solo i nomi giusti: la importa chi importa
            // le altre voci.
            Err(Stop::Entry(_)) => continue,
        };
        used.extend(entries);
        let at = folder.info;
        match plan(source, folder, info, single, request, host, report, taken) {
            Ok(note) => planned.push(note),
            Err(Stop::Import(error)) => return Err(error),
            Err(Stop::Entry(error)) if single => return Err(error),
            Err(Stop::Entry(error)) => failed(source, at, request, report, &error),
        }
    }

    let links = Links::of(&planned);
    if !source.pack {
        used.extend(bear_settings(source, &planned, report));
    }
    for note in &planned {
        for &other in &note.folder.others {
            // Alla radice di un archivio le altre voci sono altre note.
            if source.pack || !note.folder.path.is_empty() {
                used.insert(other);
                left_out(source, other, report);
            }
        }
        match write(source, note, &links, single, request, host, report, taken) {
            Ok(()) => {}
            Err(Stop::Import(error)) => return Err(error),
            Err(Stop::Entry(error)) if single => return Err(error),
            Err(Stop::Entry(error)) => failed(source, note.text, request, report, &error),
        }
    }
    if source.pack {
        // Qui nessun altro guarda ciò che resta.
        for (index, entry) in source.archive.entries.iter().enumerate() {
            let file = !entry.is_dir && !entry.name.ends_with('/') && !is_noise(&entry.name);
            if file && !used.contains(&index) {
                left_out(source, index, report);
            }
        }
    }
    Ok(used)
}

fn failed(
    source: &Source<'_, '_>,
    index: usize,
    request: &ImportRequest,
    report: &mut ImportReport,
    error: &PluginError,
) {
    let label = source.label(index);
    report.documents.push(ImportedDocument {
        doc: request.destination("unreadable-entry.md"),
        outcome: notes::outcome(error),
        entry: Some(label.clone()),
    });
    report.log.push(notes::failed(error).about(label));
}

fn left_out(source: &Source<'_, '_>, index: usize, report: &mut ImportReport) {
    let name = Arg::text("name", source.entry_name(index));
    report
        .log
        .push(notes::warning(LEFT_OUT, vec![name]).about(source.name.to_string()));
}

/// `tags.json` e `backup.json` accanto alle note di Bear: le icone delle
/// etichette e i dati della copia, non note.
fn bear_settings(
    source: &Source<'_, '_>,
    planned: &[Planned],
    report: &mut ImportReport,
) -> Vec<usize> {
    let beside: HashSet<&str> = planned
        .iter()
        .filter(|note| note.bear().is_some())
        .map(|note| split_path(&note.folder.path).0)
        .collect();
    let mut settings = Vec::new();
    for (index, entry) in source.archive.entries.iter().enumerate() {
        let (folder, base) = split_path(entry_path(&entry.name));
        if matches!(base, "tags.json" | "backup.json") && beside.contains(folder) {
            settings.push(index);
            left_out(source, index, report);
        }
    }
    settings
}

fn read_info(source: &mut Source<'_, '_>, index: usize) -> Result<Value, Stop> {
    let bytes = source.take(index)?;
    // Chi non è un TextBundle lascia la voce a chi viene dopo.
    source.early.insert(index, Ok(bytes.clone()));
    let info: Value = serde_json::from_slice(&bytes).map_err(|e| {
        // Il file di cui parla è quello dentro l'archivio: è lui da correggere.
        Stop::Entry(errors::json(source.entry_name(index), &e))
    })?;
    let version = info.get("version").and_then(Value::as_u64).unwrap_or(0);
    if version != 2 && version != 1 {
        return Err(Stop::Entry(bad(
            errors::BUNDLE_VERSION,
            vec![
                errors::file(source.entry_name(index)),
                Arg::text("version", version.to_string()),
            ],
        )));
    }
    source.early.remove(&index);
    Ok(info)
}

/// Il file del testo: quello che `info.json` nomina, poi Markdown, poi gli altri.
fn text_entry(source: &Source<'_, '_>, folder: &Folder, info: &Value) -> usize {
    let named = info.get("textContent").and_then(Value::as_str);
    let rank = |index: usize| {
        let base = split_path(source.entry_name(index)).1;
        match base {
            base if Some(base) == named => 0,
            "text.md" => 1,
            "text.markdown" => 2,
            _ => 3,
        }
    };
    folder
        .texts
        .iter()
        .copied()
        .min_by_key(|index| rank(*index))
        .unwrap_or(folder.info)
}

#[allow(clippy::too_many_arguments)]
fn plan(
    source: &mut Source<'_, '_>,
    folder: Folder,
    info: Value,
    single: bool,
    request: &ImportRequest,
    host: &mut dyn HostApi,
    report: &mut ImportReport,
    taken: &mut HashSet<String>,
) -> Result<Planned, Stop> {
    let text = text_entry(source, &folder, &info);
    let bytes = source.take(text)?;
    let raw_sha = content_hash_hex(&bytes);
    let file = split_path(source.entry_name(text)).1.to_string();
    let html = matches!(file.as_str(), "text.html" | "text.htm" | "text.xhtml");
    let (mut markdown, encoding) = crate::text::decode(bytes, html)
        .filter(|(text, _)| !text.contains('\0') && !text.starts_with("{\\rtf"))
        .ok_or_else(|| bad_file(errors::NOT_TEXT, source.entry_name(text)))?;
    let label = if single {
        source.name.to_string()
    } else {
        source.label(text)
    };
    let mut bytes_log = Vec::new();
    bytes_log.extend(encoding.map(|note| note.about(label.clone())));
    if html {
        let converted = crate::html::convert_fragment(&markdown)?;
        markdown = converted.markdown;
        bytes_log.extend(converted.notes.into_iter().map(|note| {
            notes::note(fub_abi::transfer::NoteLevel::Warning, note.text).about(label.clone())
        }));
    }

    let (parent, base) = split_path(&folder.path);
    let stem = if single || folder.path.is_empty() {
        entry_stem(source.name)
    } else {
        title_file_stem(base.strip_suffix(".textbundle").unwrap_or(base))
    }
    .unwrap_or_else(|| "textbundle".to_string());
    let parents: Vec<String> = parent
        .split('/')
        .filter(|_| !single)
        .filter_map(sanitize_component)
        .collect();
    let named = |tail: &str| {
        let mut path = parents.join("/");
        if !path.is_empty() {
            path.push('/');
        }
        request.destination(&format!("{path}{stem}{tail}.md"))
    };
    // Due note con lo stesso nome nello stesso file: la seconda prende un
    // numero, e quel nome può essere già di una nota del vault.
    let mut n = 1;
    let (doc, outcome) = loop {
        let wanted = if n == 1 {
            named("")
        } else {
            named(&format!(" {n}"))
        };
        n += 1;
        if taken.contains(wanted.as_str()) {
            continue;
        }
        let mut log = Vec::new();
        let (doc, outcome) = resolve_destination(host, request, wanted, &label, &mut log);
        if taken.insert(doc.as_str().to_string()) {
            report.log.extend(log);
            break (doc, outcome);
        }
    };
    let title = info
        .get(BEAR)
        .and_then(|_| markdown.trim_start().lines().next()?.strip_prefix("# "))
        .map(|title| title.trim().to_string())
        .filter(|title| !title.is_empty() && !title.contains(['*', '`', '[', ']', '#', '|']));
    Ok(Planned {
        folder,
        info,
        text,
        markdown,
        raw_sha,
        title,
        doc,
        outcome,
        label,
        bytes_log,
    })
}

#[allow(clippy::too_many_arguments)]
fn write(
    source: &mut Source<'_, '_>,
    note: &Planned,
    links: &Links,
    single: bool,
    request: &ImportRequest,
    host: &mut dyn HostApi,
    report: &mut ImportReport,
    taken: &mut HashSet<String>,
) -> Result<(), Stop> {
    report.log.extend(note.bytes_log.iter().cloned());
    if note.info.get("version").and_then(Value::as_u64) == Some(1) {
        report
            .log
            .push(notes::warning(VERSION_1, Vec::new()).about(note.label.clone()));
    }
    // Una chiave sconosciuta si dice, non si interpreta: l'anteprima mostra ciò
    // che l'importatore non capisce.
    for key in note.info.as_object().into_iter().flat_map(|o| o.keys()) {
        if !matches!(
            key.as_str(),
            "version"
                | "type"
                | "textContent"
                | "creatorIdentifier"
                | "creatorURL"
                | "sourceURL"
                | "transient"
                | BEAR
        ) {
            report.log.push(
                notes::info(INFO_KEY_UNMAPPED, vec![Arg::text("key", key.as_str())])
                    .about(note.label.clone()),
            );
        }
    }
    if note.outcome == ImportOutcome::Skipped {
        return write_doc(
            host,
            request,
            &note.doc,
            "",
            note.outcome.clone(),
            &note.label,
            report,
        )
        .map_err(Stop::Import);
    }
    let renamed = assets(source, note, single, request, host, report, taken)?;
    let mut tags = Vec::new();
    let (front, body) = split_front(&note.markdown);
    let folder = split_path(note.doc.as_str()).0;
    let mut body = outside_code(body, |piece, before, after| {
        let piece = relink(piece, |target| {
            renamed
                .get(target)
                .cloned()
                .or_else(|| note.bear().and_then(|_| links.bear(target, folder)))
        });
        if note.bear().is_some() {
            bear_marks(&piece, before, after, links, &mut tags)
        } else {
            piece
        }
    });
    if note.bear().is_some() && body.contains("](bear://") {
        report
            .log
            .push(notes::warning(BEAR_ELSEWHERE, Vec::new()).about(note.label.clone()));
    }
    if !tags.is_empty() {
        let names = Arg::text("names", tags.join(", "));
        report
            .log
            .push(notes::warning(notes::TAGS_RENAMED, vec![names]).about(note.label.clone()));
    }
    body.insert_str(0, &front_matter(source.name, note, front));
    write_doc(
        host,
        request,
        &note.doc,
        &body,
        note.outcome.clone(),
        &note.label,
        report,
    )
    .map_err(Stop::Import)
}

/// Scrive gli allegati e dà le destinazioni che nel testo cambiano. Se le note
/// sono più d'una, quelli di ognuna stanno in una cartella sua.
fn assets(
    source: &mut Source<'_, '_>,
    note: &Planned,
    single: bool,
    request: &ImportRequest,
    host: &mut dyn HostApi,
    report: &mut ImportReport,
    taken: &mut HashSet<String>,
) -> Result<HashMap<String, String>, Stop> {
    let mut wanted = Vec::new();
    for (index, relative) in &note.folder.assets {
        let parts: Option<Vec<String>> = relative.split('/').map(asset_component).collect();
        let Some(parts) = parts else {
            left_out(source, *index, report);
            continue;
        };
        wanted.push((*index, relative, parts.join("/")));
    }
    let folder = match split_path(note.doc.as_str()).0 {
        "" => String::new(),
        folder => format!("{folder}/"),
    };
    let home = if single {
        format!("{folder}assets")
    } else {
        format!("{folder}assets/{}", note.stem())
    };
    let mut renamed = HashMap::new();
    for (index, relative, clean) in wanted {
        let bytes = match source.take(index) {
            Ok(bytes) => bytes,
            Err(Stop::Entry(error)) if !single => {
                failed(source, index, request, report, &error);
                continue;
            }
            Err(stop) => return Err(stop),
        };
        let name = source.entry_name(index).to_string();
        let label = if single {
            name.clone()
        } else {
            source.label(index)
        };
        let mut n = 1;
        let (asset, outcome) = loop {
            let wanted = match clean.rsplit_once('.') {
                _ if n == 1 => format!("{home}/{clean}"),
                Some((stem, ext)) if !ext.contains('/') => format!("{home}/{stem}-{n}.{ext}"),
                _ => format!("{home}/{clean}-{n}"),
            };
            n += 1;
            if taken.contains(&wanted) {
                continue;
            }
            let mut log = Vec::new();
            let wanted = DocId::new(wanted);
            let found = resolve_binary_destination(host, request, wanted, &label, &mut log)?;
            if taken.insert(found.0.as_str().to_string()) {
                report.log.extend(log);
                break found;
            }
        };
        let sha = Arg::text("sha", content_hash_hex(&bytes));
        report.log.push(
            notes::info(ASSET_PRESERVED, vec![Arg::text("name", name), sha])
                .about(note.label.clone()),
        );
        write_asset(host, request, &asset, &bytes, outcome, &label, report)
            .map_err(Stop::Import)?;
        let (written, path) = (format!("assets/{relative}"), asset.as_str());
        let path = destination(path.strip_prefix(&folder).unwrap_or(path));
        if written != path {
            renamed.entry(written).or_insert(path);
        }
    }
    Ok(renamed)
}

/// Un pezzo del percorso di un allegato; se è troppo lungo si accorcia il nome e
/// resta l'estensione.
fn asset_component(raw: &str) -> Option<String> {
    sanitize_component(raw).or_else(|| {
        let (stem, ext) = raw.rsplit_once('.').filter(|(_, ext)| ext.len() <= 16)?;
        let mut stem = title_file_stem(stem)?;
        while !stem.is_empty() {
            stem.pop();
            let name = sanitize_component(&format!("{}.{ext}", stem.trim_end()));
            if name.is_some() {
                return name;
            }
        }
        None
    })
}

/// Un percorso come destinazione di un collegamento: `#` e `?` ne sarebbero la
/// fine, `%` l'inizio di un codice.
fn destination(path: &str) -> String {
    path.replace('%', "%25")
        .replace('#', "%23")
        .replace('?', "%3F")
}

/// Dove stanno le note di Bear di questo file.
struct Links {
    ids: HashMap<String, String>,
    /// `None` se due note hanno lo stesso titolo.
    titles: HashMap<String, Option<String>>,
}

impl Links {
    fn of(planned: &[Planned]) -> Self {
        let mut links = Links {
            ids: HashMap::new(),
            titles: HashMap::new(),
        };
        for note in planned {
            let Some(bear) = note.bear() else { continue };
            let path = note.doc.as_str().to_string();
            if let Some(id) = bear.get("uniqueIdentifier").and_then(Value::as_str) {
                links.ids.insert(id.to_string(), path.clone());
            }
            let title = note.title.clone().unwrap_or_else(|| note.stem().into());
            links
                .titles
                .entry(title)
                .and_modify(|twin| *twin = None)
                .or_insert(Some(path));
        }
        links
    }

    fn titled(&self, title: &str) -> Option<&str> {
        self.titles.get(title)?.as_deref()
    }

    /// La destinazione di `bear://x-callback-url/open-note?id=…` vista da
    /// `folder`.
    fn bear(&self, target: &str, folder: &str) -> Option<String> {
        let query = target.strip_prefix("bear://x-callback-url/open-note?")?;
        let value = |key: &str| {
            let of = |pair: &str| Some(pair.strip_prefix(key)?.strip_prefix('=')?.to_string());
            query
                .split('&')
                .find_map(of)
                .map(|value| crate::notion::percent_decode(&value))
        };
        let path = match value("id") {
            Some(id) => self.ids.get(&id)?,
            None => self.titled(&value("title")?)?,
        };
        let mut from: Vec<&str> = folder.split('/').filter(|part| !part.is_empty()).collect();
        let mut to: Vec<&str> = path.split('/').collect();
        while to.len() > 1 && from.first() == to.first() {
            from.remove(0);
            to.remove(0);
        }
        let mut link = "../".repeat(from.len()) + &destination(&to.join("/"));
        if let Some(header) = value("header") {
            link.push('#');
            link.push_str(&destination(&header));
        }
        Some(link)
    }

    /// `[[Titolo]]` e `[[Titolo/Capitolo]]` di Bear, se così come sono non
    /// arriverebbero alla nota.
    fn wiki(&self, inner: &str) -> Option<String> {
        let (target, label) = match inner.split_once('|') {
            Some((target, label)) => (target, Some(label)),
            None => (inner, None),
        };
        let plain = target.replace("\\/", "/");
        let (path, heading) = match self.titled(&plain) {
            Some(path) => (path, None),
            None => target
                .match_indices('/')
                .filter(|(at, _)| !target[..*at].ends_with('\\'))
                .find_map(|(at, _)| {
                    let path = self.titled(&target[..at].replace("\\/", "/"))?;
                    Some((path, Some(&target[at + 1..])))
                })?,
        };
        let name = split_path(path).1;
        let name = name.strip_suffix(".md").unwrap_or(name);
        if heading.is_none() && name == plain && plain == target {
            return None;
        }
        let heading = heading.map(|h| format!("#{h}")).unwrap_or_default();
        let shown = label.map_or(plain.as_str(), |label| label);
        Some(format!("[[{name}{heading}|{shown}]]"))
    }
}

/// Il frontmatter che il testo ha già, senza i trattini, e il resto. Una riga
/// `---` in cima può essere un separatore: conta solo se sotto ci sono proprietà.
fn split_front(text: &str) -> (Option<&str>, &str) {
    let inner = ["---\n", "---\r\n"]
        .iter()
        .find_map(|open| text.strip_prefix(open));
    let Some(inner) = inner else {
        return (None, text);
    };
    let mut at = 0;
    let mut keys = 0;
    for line in inner.split_inclusive('\n') {
        let words = line.trim_end();
        if words == "---" {
            if keys == 0 {
                break;
            }
            return (Some(&inner[..at]), &inner[at + line.len()..]);
        }
        if key_of(line).is_some() {
            keys += 1;
        } else if !(words.is_empty() || line.starts_with([' ', '\t', '-', '#'])) {
            break;
        }
        at += line.len();
    }
    (None, text)
}

/// La chiave di una riga `chiave: valore` del frontmatter.
fn key_of(line: &str) -> Option<&str> {
    let (key, rest) = line.split_once(':')?;
    let plain = |c: char| c.is_alphanumeric() || matches!(c, '_' | '-' | ' ');
    let starts = key.starts_with(char::is_alphanumeric) && key.chars().all(plain);
    (starts && rest.starts_with(char::is_whitespace)).then_some(key)
}

/// Le proprietà della nota: quelle che il testo ha già restano come sono, e le
/// nostre si aggiungono dove mancano.
fn front_matter(source_name: &str, note: &Planned, own: Option<&str>) -> String {
    let taken: HashSet<&str> = own.unwrap_or("").lines().filter_map(key_of).collect();
    let mut out = String::from("---\n");
    if let Some(own) = own {
        out.push_str(own);
    }
    let mut put = |key: &str, value: String| {
        if !taken.contains(key) {
            let space = if value.starts_with('\n') { "" } else { " " };
            out.push_str(&format!("{key}:{space}{value}\n"));
        }
    };
    let title = note.title.as_deref().unwrap_or(note.stem());
    put("title", yaml_scalar(title));
    if title != note.stem() {
        // Il nome del file non può avere tutti i segni del titolo.
        put("aliases", format!("\n  - {}", yaml_scalar(title)));
    }
    put("source_file", yaml_scalar(source_name));
    put("source_sha", note.raw_sha.clone());
    if let Some(bear) = note.bear() {
        let text = |key: &str| bear.get(key).and_then(Value::as_str);
        if let Some(id) = text("uniqueIdentifier") {
            put("source_id", yaml_scalar(id));
        }
        for (key, name) in [("creationDate", "created"), ("modificationDate", "updated")] {
            if let Some(at) = text(key) {
                put(name, yaml_scalar(at));
            }
        }
        for name in ["pinned", "archived", "trashed"] {
            let on = bear
                .get(name)
                .is_some_and(|v| v.as_bool().unwrap_or(v.as_i64().is_some_and(|n| n != 0)));
            if on {
                put(name, "true".to_string());
            }
        }
    }
    if let Some(url) = note.info.get("sourceURL").and_then(Value::as_str) {
        put("source_url", yaml_scalar(url));
    }
    put("source_payload_json", yaml_scalar(&note.info.to_string()));
    out.push_str("---\n");
    if own.is_none() {
        out.push('\n');
    }
    out
}

/// Riscrive il testo che non è codice, un tratto alla volta; `each` riceve
/// anche i caratteri che il tratto ha accanto.
fn outside_code(
    text: &str,
    mut each: impl FnMut(&str, Option<char>, Option<char>) -> String,
) -> String {
    let mut out = String::with_capacity(text.len());
    let mut piece = |out: &mut String, from: usize, to: usize| {
        if from < to {
            let before = text[..from].chars().next_back();
            out.push_str(&each(&text[from..to], before, text[to..].chars().next()));
        }
    };
    let lines = prose::read(text);
    let mut index = 0;
    while index < lines.len() {
        let (start, kind) = (lines[index].start, lines[index].kind);
        let prose = kind == LineKind::Text;
        let mut end = start;
        // Un tratto finisce anche alla riga vuota: il codice in una riga non
        // passa da un paragrafo all'altro.
        while let Some(line) = lines.get(index) {
            if (line.kind == LineKind::Text) != prose {
                break;
            }
            end = line.next;
            index += 1;
            if prose && text[line.start..line.next].trim().is_empty() {
                break;
            }
        }
        if !prose {
            out.push_str(&text[start..end]);
            continue;
        }
        let mut from = start;
        for (open, close) in code_spans(&text[start..end]) {
            piece(&mut out, from, start + open);
            out.push_str(&text[start + open..start + close]);
            from = start + close;
        }
        piece(&mut out, from, end);
    }
    out
}

/// Il codice in una riga di un paragrafo: si chiude con lo stesso numero di
/// accenti gravi.
fn code_spans(text: &str) -> Vec<(usize, usize)> {
    let bytes = text.as_bytes();
    let mut runs: Vec<(usize, usize)> = Vec::new();
    let mut at = 0;
    while at < bytes.len() {
        let len = bytes[at..].iter().take_while(|b| **b == b'`').count();
        if len > 0 {
            runs.push((at, len));
        }
        at += len.max(1);
    }
    // Per ogni sequenza, la prossima della stessa lunghezza.
    let mut last: HashMap<usize, usize> = HashMap::new();
    let mut next = vec![None; runs.len()];
    for (index, (_, len)) in runs.iter().enumerate().rev() {
        next[index] = last.insert(*len, index);
    }
    let mut spans = Vec::new();
    let mut index = 0;
    while index < runs.len() {
        let open = runs[index].0;
        let escaped = bytes[..open]
            .iter()
            .rev()
            .take_while(|b| **b == b'\\')
            .count()
            % 2
            == 1;
        match next[index].filter(|_| !escaped) {
            Some(close) => {
                spans.push((open, runs[close].0 + runs[close].1));
                index = close + 1;
            }
            None => index += 1,
        }
    }
    spans
}

/// Dove finisce `mark` in questa riga, senza cercare troppo lontano.
fn near(text: &str, mark: &str) -> Option<usize> {
    let mut end = text.len().min(REACH);
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    let text = &text[..end];
    text.split('\n').next()?.find(mark)
}

/// Ciò che Bear scrive a modo suo, come lo legge Fub: `~sottolineato~`,
/// `#etichetta con spazi#`, la larghezza di un'immagine in un commento, i
/// collegamenti a un capitolo.
fn bear_marks(
    text: &str,
    before: Option<char>,
    after: Option<char>,
    links: &Links,
    tags: &mut Vec<String>,
) -> String {
    let mut out = String::with_capacity(text.len());
    let mut opens: Vec<(usize, bool)> = Vec::new();
    let mut at = 0;
    while let Some(c) = text[at..].chars().next() {
        let rest = &text[at..];
        let prev = text[..at].chars().next_back().or(before);
        let starts = prev.is_none_or(char::is_whitespace);
        let follows = |end: usize| rest[end..].chars().next().or(after);
        // Quanto si copia così com'è.
        let mut copy = c.len_utf8();
        match c {
            '\\' => copy += rest[1..].chars().next().map_or(0, char::len_utf8),
            '<' if rest[1..].starts_with(|c: char| c.is_ascii_alphabetic() || "/!".contains(c)) => {
                copy = near(rest, ">").map_or(copy, |end| end + 1);
            }
            '[' if rest.starts_with("[[") => {
                if let Some(end) = near(rest, "]]") {
                    copy = end + 2;
                    if let Some(link) = links.wiki(&rest[2..end]) {
                        out.push_str(&link);
                        at += copy;
                        continue;
                    }
                }
            }
            '[' => {
                let image = prev == Some('!') && out.ends_with('!');
                opens.push((out.len(), image));
            }
            ']' => {
                let open = opens.pop();
                if rest.starts_with("](") {
                    let label_end = out.len();
                    copy = link_end(rest);
                    out.push_str(&rest[..copy]);
                    at += copy;
                    if let Some((open, image)) = open {
                        at += attributes(&mut out, open, label_end, image, &text[at..]);
                    }
                    continue;
                }
            }
            '~' if prev != Some('~') && follows(1) != Some('~') => {
                let opens_here = starts || prev.is_some_and(|c| "([{*_\"'«“‘—".contains(c));
                let end = near(&rest[1..], "~").filter(|end| {
                    let inner = &rest[1..1 + end];
                    let next = follows(end + 2);
                    !inner.is_empty()
                        && !inner.starts_with(char::is_whitespace)
                        && !inner.ends_with(char::is_whitespace)
                        && !next.is_some_and(|c| c.is_alphanumeric() || "~/".contains(c))
                });
                if let Some(end) = end.filter(|_| opens_here) {
                    let inner = bear_marks(&rest[1..1 + end], Some('~'), Some('~'), links, tags);
                    out.push_str(&format!("<u>{inner}</u>"));
                    at += end + 2;
                    continue;
                }
            }
            '#' if starts => {
                if let Some((end, tag)) = spaced_tag(rest, after) {
                    let whole = &rest[..end];
                    if whole != format!("#{tag}#") {
                        tags.push(format!("{whole} → #{tag}"));
                    }
                    out.push_str(&format!("#{tag}"));
                    at += end;
                    continue;
                }
            }
            _ => {}
        }
        out.push_str(&rest[..copy]);
        at += copy;
    }
    out
}

/// Dove finisce un collegamento che comincia con `](`.
fn link_end(rest: &str) -> usize {
    let target = &rest[2..];
    let end = if target.starts_with('<') {
        near(target, ">").map(|end| end + 1)
    } else {
        bare_end(target)
    };
    let Some(end) = end else { return rest.len() };
    let close = near(&target[end..], ")").map_or(0, |close| close + 1);
    2 + end + close
}

/// Il commento che Bear mette dopo un'immagine o un file: `{"width":300}`,
/// `{"embed":"true"}`. Dà quanto ne è stato letto.
fn attributes(out: &mut String, open: usize, label_end: usize, image: bool, rest: &str) -> usize {
    let Some(end) = rest.strip_prefix("<!--").and_then(|rest| near(rest, "-->")) else {
        return 0;
    };
    let Ok(Value::Object(said)) = serde_json::from_str(rest[4..4 + end].trim()) else {
        return 0;
    };
    if label_end - open > REACH {
        return 0;
    }
    let width = said.get("width").and_then(Value::as_f64);
    if let Some(width) = width.filter(|w| image && (1.0..=10_000.0).contains(w)) {
        if !out[open..label_end].contains('|') {
            out.insert_str(label_end, &format!("|{}", width.round()));
        }
    }
    let embed = said
        .get("embed")
        .is_some_and(|v| v.as_bool() == Some(true) || v.as_str() == Some("true"));
    if embed && !image {
        out.insert(open, '!');
    }
    4 + end + 3
}

/// `#etichetta con spazi#` in cima a `rest`: quanto è lunga e il suo tag.
fn spaced_tag(rest: &str, after: Option<char>) -> Option<(usize, String)> {
    let inner = &rest[1..1 + near(&rest[1..], "#")?];
    let next = rest[inner.len() + 2..].chars().next().or(after);
    let hugs = !inner.starts_with(char::is_whitespace) && !inner.ends_with(char::is_whitespace);
    if inner.is_empty() || !hugs || next.is_some_and(|c| c.is_alphanumeric() || c == '#') {
        return None;
    }
    Some((inner.len() + 2, tag_from_name(inner)?))
}
