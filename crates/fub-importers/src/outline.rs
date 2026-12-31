//! Roam and Logseq JSON exports: outlines of blocks, one note per page.
//!
//! Shapes, as the two apps write them:
//! - Roam (also Logseq's «Roam JSON»): `[{title, uid, create-time, edit-time,
//!   children: [{string, uid, heading, children-view-type, children}]}]`;
//! - Logseq: `{version, blocks: [{id, page-name, properties, children:
//!   [{id, content, properties, format, children}]}]}`;
//! - a single Logseq page: `{title | page, properties, blocks: [{string}]}`.
//!
//! A block becomes a list item that holds all its lines; the two dialects
//! (tasks, highlights, dates, code, embeds) become the vault's Markdown. A
//! reference to a block that is in the same export becomes a link to it, and
//! that block takes its `^id`. What has no equivalent stays as written, and
//! the report says so.

use std::collections::{BTreeSet, HashMap, HashSet};

use fub_abi::text::{Arg, Message};
use serde_json::Value;

use crate::common::{tags_property, title_file_stem, yaml_key, yaml_scalar};
use crate::json_import::Note;
use crate::notes;
use crate::notion::{guard_lines, wikilink};

const REFS: &str = "transfer.outline.refs";
const MACROS: &str = "transfer.outline.macros";
const ASSETS: &str = "transfer.outline.assets";
const LOGBOOK: &str = "transfer.outline.logbook";
const ORG: &str = "transfer.outline.org";

pub(crate) const PHRASES: &[notes::Phrase] = &[
    (
        REFS,
        "I riferimenti ((…)) a blocchi che non sono in questo file restano come sono scritti",
        "references ((…)) to blocks that are not in this file stay as written",
    ),
    (
        MACROS,
        "Queste funzioni non hanno un equivalente e restano scritte come codice: {names}",
        "these functions have no equivalent and stay written as code: {names}",
    ),
    (
        ASSETS,
        "Questo file non contiene gli allegati: copia la cartella «assets» accanto alle note perché immagini e documenti si vedano",
        "this file does not hold the attachments: copy the `assets` folder beside the notes for pictures and documents to show",
    ),
    (
        LOGBOOK,
        "I tempi registrati sui compiti non entrano nel testo: restano nelle proprietà della nota",
        "the time tracked on tasks does not enter the text: it stays in the note's properties",
    ),
    (
        ORG,
        "Una parte del testo è in formato Org: resta come è scritta",
        "part of the text is in Org format: it stays as written",
    ),
];

/// Oltre questa profondità le voci restano allineate: il modello di un
/// documento ha un limite, e una voce fuori dal limite non si leggerebbe.
const MAX_DEPTH: usize = 24;
/// Quanto si guarda avanti per chiudere un `[[` o un `{{`.
const MAX_LINK: usize = 1024;
const MAX_MACRO: usize = 8 * 1024;
/// Quanto testo si può guardare a vuoto in un blocco: un file costruito
/// apposta, fatto di sole aperture, non deve costare il quadrato.
const MAX_WASTE: usize = 1 << 20;
/// Quante parole del blocco citato mostra il link che lo cita.
const LABEL_CHARS: usize = 60;

#[derive(Clone, Copy, PartialEq, Eq)]
enum App {
    Roam,
    Logseq,
}

/// Le pagine di un export di Roam, o `None` se il JSON non lo è.
pub(crate) fn roam(value: &Value, source_name: &str) -> Option<Vec<Note>> {
    let pages = value.as_array().filter(|pages| !pages.is_empty())?;
    pages
        .iter()
        .all(|p| p.get("title").is_some_and(Value::is_string))
        .then(|| Export::new(App::Roam, pages.iter().collect()).notes(source_name))
}

/// Le pagine di un export di Logseq, o `None` se il JSON non lo è.
pub(crate) fn logseq(value: &Value, source_name: &str) -> Option<Vec<Note>> {
    let blocks = value.get("blocks")?;
    let pages = match blocks.as_array() {
        Some(pages)
            if !pages.is_empty()
                && pages
                    .iter()
                    .all(|p| p.get("page-name").is_some_and(Value::is_string)) =>
        {
            pages.iter().collect()
        }
        _ => vec![value],
    };
    Some(Export::new(App::Logseq, pages).notes(source_name))
}

fn text_of<'a>(value: &'a Value, keys: &[&str]) -> Option<&'a str> {
    keys.iter()
        .find_map(|key| value.get(key).and_then(Value::as_str))
}

fn title_of(page: &Value) -> &str {
    text_of(page, &["title", "page-name", "page"])
        .filter(|title| !title.trim().is_empty())
        .unwrap_or("Untitled")
}

fn block_text(block: &Value) -> &str {
    text_of(block, &["string", "content", "text"]).unwrap_or("")
}

fn block_id(block: &Value) -> Option<&str> {
    text_of(block, &["uid", "id"])
}

fn children(value: &Value) -> &[Value] {
    ["children", "blocks"]
        .iter()
        .find_map(|key| value.get(key).and_then(Value::as_array))
        .map_or(&[], Vec::as_slice)
}

fn is_uid(uid: &str) -> bool {
    !uid.is_empty() && uid.len() <= 64 && uid.bytes().all(is_uid_byte)
}

fn is_uid_byte(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'-' || b == b'_'
}

/// `((uid))` all'inizio di `text`.
fn uid_reference(text: &str) -> Option<&str> {
    let rest = text.strip_prefix("((")?;
    let len = rest
        .bytes()
        .take(65)
        .take_while(|b| is_uid_byte(*b))
        .count();
    (is_uid(&rest[..len]) && rest[len..].starts_with("))")).then(|| &rest[..len])
}

/// Un titolo scritto come bersaglio di un wikilink: senza i segni che il link
/// leggerebbe come sezione, blocco o testo mostrato.
fn link_name(title: &str) -> String {
    title
        .replace(['[', ']', '|', '#', '^'], " ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

/// Un istante in millisecondi.
fn instant(value: Option<&Value>) -> Option<String> {
    let millis = value?.as_i64().filter(|ms| *ms > 0)?;
    let at = jiff::Timestamp::from_second(millis.div_euclid(1000)).ok()?;
    Some(at.to_string())
}

struct Target<'a> {
    title: &'a str,
    text: &'a str,
}

struct Export<'a> {
    app: App,
    pages: Vec<&'a Value>,
    /// I blocchi dell'export, per id.
    targets: HashMap<&'a str, Target<'a>>,
    /// Gli id che qualcuno cita: solo quelli si scrivono.
    cited: HashSet<&'a str>,
    /// Il nome con cui si scrive un link a ogni pagina dell'export.
    names: HashMap<&'a str, String>,
}

impl<'a> Export<'a> {
    fn new(app: App, pages: Vec<&'a Value>) -> Self {
        let mut export = Export {
            app,
            targets: HashMap::new(),
            cited: HashSet::new(),
            names: HashMap::new(),
            pages: Vec::new(),
        };
        for page in &pages {
            let title = title_of(page);
            let name = title_file_stem(title).map(|stem| link_name(&stem));
            if let Some(name) = name.filter(|name| !name.is_empty()) {
                export.names.insert(title, name);
            }
            export.index(title, children(page));
        }
        export.pages = pages;
        export
    }

    fn index(&mut self, title: &'a str, blocks: &'a [Value]) {
        for block in blocks {
            let text = block_text(block);
            if let Some(uid) = block_id(block).filter(|uid| is_uid(uid)) {
                self.targets.entry(uid).or_insert(Target { title, text });
            }
            for (at, _) in text.match_indices("((") {
                if let Some(uid) = uid_reference(&text[at..]) {
                    self.cited.insert(uid);
                }
            }
            self.index(title, children(block));
        }
    }

    fn notes(&self, source_name: &str) -> Vec<Note> {
        self.pages
            .iter()
            .map(|page| self.note(page, source_name))
            .collect()
    }

    fn note(&self, page: &Value, source_name: &str) -> Note {
        let title = title_of(page);
        let mut writer = Writer {
            export: self,
            title,
            out: String::new(),
            refs: false,
            assets: false,
            logbook: false,
            org: false,
            macros: BTreeSet::new(),
        };
        writer.items(page, page.get("properties"), 0, "", &mut 0);
        let mut warnings = Vec::new();
        if writer.refs {
            warnings.push(notes::message(REFS, Vec::new()));
        }
        if !writer.macros.is_empty() {
            let names = writer.macros.iter().cloned().collect::<Vec<_>>().join(", ");
            warnings.push(notes::message(MACROS, vec![Arg::text("names", names)]));
        }
        for (seen, key) in [
            (writer.assets, ASSETS),
            (writer.logbook, LOGBOOK),
            (writer.org, ORG),
        ] {
            if seen {
                warnings.push(notes::message(key, Vec::new()));
            }
        }
        let body = std::mem::take(&mut writer.out);
        let front = self.front(page, title, source_name, &mut warnings);
        Note {
            title: title.to_string(),
            markdown: format!("---\n{front}---\n\n{}", body.trim_end()),
            warnings,
        }
    }

    fn front(
        &self,
        page: &Value,
        title: &str,
        source_name: &str,
        warnings: &mut Vec<Message>,
    ) -> String {
        let mut fm = format!(
            "title: {}\nsource_file: {}\n",
            yaml_scalar(title),
            yaml_scalar(source_name)
        );
        let properties = page.get("properties").and_then(Value::as_object);
        let property = |key: &str| properties.and_then(|p| p.get(key));

        let mut aliases: Vec<String> = Vec::new();
        // Il nome del file non può avere tutti i segni del titolo: con gli alias
        // la nota si raggiunge anche come la chiamano i link.
        let stem = title_file_stem(title);
        for name in self
            .names
            .get(title)
            .cloned()
            .into_iter()
            .chain([link_name(title)])
        {
            if !name.is_empty() && stem.as_ref() != Some(&name) && !aliases.contains(&name) {
                aliases.push(name);
            }
        }
        for key in ["alias", "aliases"] {
            aliases.extend(property(key).map(words).unwrap_or_default());
        }
        if !aliases.is_empty() {
            fm.push_str("aliases:\n");
            for alias in &aliases {
                fm.push_str(&format!("  - {}\n", yaml_scalar(alias)));
            }
        }
        let tags = property("tags").map(words).unwrap_or_default();
        fm.push_str(&tags_property(tags.iter().map(String::as_str), warnings));

        if let Some(id) = block_id(page) {
            fm.push_str(&format!("source_id: {}\n", yaml_scalar(id)));
        }
        for (key, name) in [("create-time", "created"), ("edit-time", "updated")] {
            if let Some(at) = instant(page.get(key)) {
                fm.push_str(&format!("{name}: {at}\n"));
            }
        }
        if let Some(properties) = properties {
            const WRITTEN: [&str; 9] = [
                "title",
                "alias",
                "aliases",
                "tags",
                "id",
                "created",
                "updated",
                "collapsed",
                "type",
            ];
            for (key, value) in properties {
                if WRITTEN.contains(&key.as_str()) || key.starts_with("source_") {
                    continue;
                }
                fm.push_str(&property_line(key, value));
            }
            fm.push_str(&format!(
                "source_properties_json: {}\n",
                yaml_scalar(&Value::Object(properties.clone()).to_string())
            ));
        }
        fm.push_str(&format!(
            "source_payload_json: {}\n",
            yaml_scalar(&page.to_string())
        ));
        fm
    }

    /// Il wikilink a una pagina; `label` è ciò che si vede.
    fn page_link(&self, page: &str, fragment: &str, label: Option<&str>) -> String {
        let name = self.names.get(page).cloned().unwrap_or_else(|| {
            match page.contains(['[', ']', '|', '#', '^']) {
                true => link_name(page),
                false => page.to_string(),
            }
        });
        let target = format!("{name}{fragment}");
        let label = label.unwrap_or(if fragment.is_empty() { page } else { "" });
        wikilink(&target, label)
    }
}

/// Le parole di una proprietà a elenco, scritta come elenco o come testo.
fn words(value: &Value) -> Vec<String> {
    let clean = |s: &str| s.replace("[[", "").replace("]]", "").trim().to_string();
    let words: Vec<String> = match value {
        Value::String(text) => text.split(',').map(clean).collect(),
        Value::Array(items) => items.iter().filter_map(Value::as_str).map(clean).collect(),
        _ => Vec::new(),
    };
    words.into_iter().filter(|word| !word.is_empty()).collect()
}

fn property_line(key: &str, value: &Value) -> String {
    let key = yaml_key(key);
    match value {
        Value::String(text) => format!("{key}: {}\n", yaml_scalar(text)),
        Value::Bool(_) | Value::Number(_) => format!("{key}: {value}\n"),
        Value::Array(items) if items.iter().all(Value::is_string) && !items.is_empty() => {
            let items = items.iter().filter_map(Value::as_str);
            let lines: String = items
                .map(|item| format!("  - {}\n", yaml_scalar(item)))
                .collect();
            format!("{key}:\n{lines}")
        }
        // Le altre forme restano in `source_properties_json`.
        _ => String::new(),
    }
}

/// Una riga del testo di un blocco; di una riga di codice non si tocca niente.
struct Row {
    text: String,
    code: bool,
}

impl Row {
    fn text(text: impl Into<String>) -> Row {
        Row {
            text: text.into(),
            code: false,
        }
    }

    fn code(text: impl Into<String>) -> Row {
        Row {
            text: text.into(),
            code: true,
        }
    }

    /// Una riga di prosa, di quelle che un a capo semplice unirebbe.
    fn is_prose(&self) -> bool {
        !self.code && !self.text.trim().is_empty() && !self.text.starts_with(['|', '>'])
    }
}

struct Writer<'e, 'a> {
    export: &'e Export<'a>,
    title: &'e str,
    out: String,
    refs: bool,
    assets: bool,
    logbook: bool,
    org: bool,
    macros: BTreeSet<String>,
}

impl Writer<'_, '_> {
    fn items(
        &mut self,
        parent: &Value,
        page: Option<&Value>,
        depth: usize,
        indent: &str,
        number: &mut usize,
    ) {
        let numbered = text_of(parent, &["children-view-type"]) == Some("numbered");
        for block in children(parent) {
            let property = |key: &str| block.get("properties").and_then(|p| p.get(key));
            let numbered = numbered
                || property("logseq.order-list-type").and_then(Value::as_str) == Some("number");
            let rows = self.rows(block, page);
            if rows.is_empty() {
                // Un blocco vuoto non si scrive, e i suoi figli ne prendono il
                // posto: rientrati sotto niente diventerebbero codice.
                self.items(block, page, depth, indent, number);
                continue;
            }
            let marker = if numbered {
                *number += 1;
                format!("{number}. ")
            } else {
                *number = 0;
                "- ".to_string()
            };
            let inner = format!("{indent}{}", " ".repeat(marker.len()));
            for (i, row) in rows.iter().enumerate() {
                let start = match i {
                    0 => format!("{indent}{marker}"),
                    _ => inner.clone(),
                };
                let heading =
                    row.text.starts_with('#') && row.text.trim_start_matches('#').starts_with(' ');
                let hard = row.is_prose() && !heading && rows.get(i + 1).is_some_and(Row::is_prose);
                let line = format!("{start}{}{}", row.text, if hard { "  " } else { "" });
                match hard {
                    true => self.out.push_str(&line),
                    false => self.out.push_str(line.trim_end()),
                }
                self.out.push('\n');
            }
            if depth + 1 < MAX_DEPTH {
                self.items(block, page, depth + 1, &inner, &mut 0);
            } else {
                self.items(block, page, depth, indent, number);
            }
        }
    }

    /// Le righe di un blocco, già nel Markdown del vault.
    fn rows(&mut self, block: &Value, page: Option<&Value>) -> Vec<Row> {
        let source = block_text(block).replace("\r\n", "\n");
        let own = block.get("properties").and_then(Value::as_object);
        let mut head = Head::default();
        let mut text = source.trim_matches('\n').trim_end();
        let org = text_of(block, &["format"]) == Some("org");
        self.org |= org && !text.is_empty();

        let kept;
        if self.export.app == App::Logseq {
            kept = self.planning(&fenced(text), &mut head);
            text = kept.trim_matches('\n').trim_end();
            self.assets |= text.contains("](../assets/");
        }
        text = head.task(self.export.app, text);

        let mut rows = Vec::new();
        self.split(text, org, &mut rows);
        if self.export.app == App::Logseq {
            rows = containers(rows);
        }
        // Le proprietà della pagina stanno anche nel suo primo blocco, vuoto.
        let repeated = rows.is_empty() && page == block.get("properties");
        for (key, value) in own.into_iter().flatten().filter(|_| !repeated) {
            if INTERNAL.contains(&key.as_str()) || key.starts_with("logseq.") {
                continue;
            }
            let value = match value {
                Value::String(text) => text.clone(),
                Value::Array(_) => words(value).join(", "),
                Value::Bool(_) | Value::Number(_) => value.to_string(),
                _ => continue,
            };
            rows.push(Row::text(format!("{key}:: {}", value.replace('\n', " "))));
        }
        if rows.is_empty() && !head.is_task() {
            return rows;
        }
        if rows.first().is_none_or(|row| row.code) && !head.is_empty() {
            rows.insert(0, Row::text(""));
        }
        let level = block
            .get("heading")
            .or_else(|| own.and_then(|own| own.get("heading")));
        head.write(level, &mut rows);
        let cited = block_id(block).filter(|uid| self.export.cited.contains(uid));
        if let Some(uid) = cited {
            // L'id chiude il primo paragrafo, che è quello della voce.
            let prose = rows.iter().take_while(|row| row.is_prose()).count();
            match prose {
                // Codice, citazioni e tabelle: l'id sta sotto, da solo.
                0 => rows.extend([Row::text(""), Row::text(format!("^{uid}"))]),
                n => {
                    let text = &mut rows[n - 1].text;
                    *text = format!("{} ^{uid}", text.trim_end());
                }
            }
        }
        rows
    }

    /// Toglie dal testo di Logseq le righe di servizio e ne tiene le date.
    fn planning(&mut self, text: &str, head: &mut Head) -> String {
        let mut out = Vec::new();
        let mut logbook = false;
        let mut fence = false;
        for line in text.split('\n') {
            let trimmed = line.trim();
            if logbook {
                logbook = trimmed != ":END:";
                continue;
            }
            if trimmed.starts_with("```") {
                fence = !fence;
            }
            if !fence {
                if trimmed == ":LOGBOOK:" && text.contains(":END:") {
                    logbook = true;
                    self.logbook = true;
                    continue;
                }
                if trimmed.starts_with("id:: ") || trimmed.starts_with("collapsed:: ") {
                    continue;
                }
                if head.date(trimmed) {
                    continue;
                }
            }
            out.push(line);
        }
        out.join("\n")
    }

    /// Divide il testo in righe, col codice fra recinti lasciato com'è.
    fn split(&mut self, text: &str, org: bool, rows: &mut Vec<Row>) {
        let mut start = 0;
        let mut at = 0;
        while let Some(found) = text[at..].find("```") {
            let open = at + found;
            let ticks = run(&text[open..], b'`');
            let inside = open + ticks;
            let mark = &text[open..inside];
            let Some(len) = text[inside..].find(mark) else {
                break;
            };
            let code = &text[inside..inside + len];
            let end = inside + len + run(&text[inside + len..], b'`');
            at = end;
            // Sulla stessa riga è un tratto di codice, non un recinto.
            let Some((info, code)) = code.split_once('\n') else {
                continue;
            };
            self.prose(text[start..open].trim_end_matches([' ', '\n']), org, rows);
            rows.push(Row::code(format!("{mark}{}", info.trim())));
            // Roam chiude il recinto in coda all'ultima riga di codice.
            let code = code.strip_suffix('\n').unwrap_or(code);
            rows.extend(code.split('\n').map(Row::code));
            rows.push(Row::code(mark));
            let rest = &text[end..];
            start = end + (rest.len() - rest.trim_start_matches([' ', '\n']).len());
            at = at.max(start);
        }
        self.prose(&text[start..], org, rows);
    }

    fn prose(&mut self, text: &str, org: bool, rows: &mut Vec<Row>) {
        if text.trim().is_empty() {
            return;
        }
        let text = match org {
            true => text.to_string(),
            false => self.inline(text, &mut 0),
        };
        for line in text.split('\n') {
            rows.push(Row::text(self.guard(line)));
        }
    }

    /// Una riga che, scritta dentro una voce, diventerebbe un'altra cosa.
    fn guard(&self, line: &str) -> String {
        let bare = line.trim();
        if bare.len() >= 3 && bare.bytes().all(|b| b == b'-') {
            // Con i trattini sarebbe la sottolineatura di un titolo.
            return "***".to_string();
        }
        if !bare.is_empty() && bare.bytes().all(|b| b == b'=') {
            return format!("\\{bare}");
        }
        if self.export.app == App::Logseq {
            return line.to_string();
        }
        // In Roam un elenco o un titolo non si scrivono con questi segni.
        let hashes = run(bare, b'#');
        let tag = hashes > 0 && bare[hashes..].starts_with(|c: char| c != ' ');
        if bare.starts_with('>') || tag {
            return bare.to_string();
        }
        guard_lines(bare)
    }

    /// La sintassi di riga dei due programmi in quella del vault.
    fn inline(&mut self, text: &str, waste: &mut usize) -> String {
        let roam = self.export.app == App::Roam;
        let bytes = text.as_bytes();
        let mut out = String::with_capacity(text.len());
        let mut dead: HashSet<(u8, usize)> = HashSet::new();
        // Dove finisce il testo alternativo dell'ultima immagine.
        let mut image: Option<usize> = None;
        let mut opens_image = false;
        let mut at = 0;
        while at < text.len() {
            let rest = &text[at..];
            let b = bytes[at];
            // Il primo segno di una coppia che non si chiude resta testo.
            let mut paired = |mark: &str, waste: &mut usize| -> Option<usize> {
                let key = (mark.as_bytes()[0], mark.len());
                if dead.contains(&key) || *waste > MAX_WASTE {
                    return None;
                }
                let found = rest[mark.len()..].find(mark).filter(|len| *len > 0);
                if found.is_none() {
                    *waste += rest.len();
                    dead.insert(key);
                }
                found
            };
            match b {
                b'\\' if rest.len() > 1 => {
                    let len = 1 + rest[1..].chars().next().map_or(0, char::len_utf8);
                    out.push_str(&rest[..len]);
                    at += len;
                    continue;
                }
                b'`' => {
                    let ticks = run(rest, b'`');
                    let len = paired(&rest[..ticks], waste).map_or(ticks, |len| len + 2 * ticks);
                    out.push_str(&rest[..len]);
                    at += len;
                    continue;
                }
                b'$' if rest.starts_with("$$") => {
                    let len = paired("$$", waste).map_or(2, |len| len + 4);
                    out.push_str(&rest[..len]);
                    at += len;
                    continue;
                }
                b'h' if rest.starts_with("http://") || rest.starts_with("https://") => {
                    let ends = |c: char| c.is_whitespace() || ")]}>\"<".contains(c);
                    let len = rest.find(ends).unwrap_or(rest.len());
                    out.push_str(&rest[..len]);
                    at += len;
                    continue;
                }
                b'_' if roam && rest.starts_with("__") => {
                    if let Some(len) = paired("__", waste).filter(|len| hugs(&rest[2..2 + len])) {
                        let inner = self.inline(&rest[2..2 + len], waste);
                        out.push_str(&format!("*{inner}*"));
                        at += len + 4;
                        continue;
                    }
                    out.push_str("__");
                    at += 2;
                    continue;
                }
                b'^' if rest.starts_with("^^") => {
                    if let Some(len) = paired("^^", waste).filter(|len| hugs(&rest[2..2 + len])) {
                        let inner = self.inline(&rest[2..2 + len], waste);
                        out.push_str(&format!("=={inner}=="));
                        at += len + 4;
                        continue;
                    }
                    out.push_str("^^");
                    at += 2;
                    continue;
                }
                b'{' if rest.starts_with("{{") && *waste <= MAX_WASTE => {
                    match balanced(rest, "{{", "}}", MAX_MACRO) {
                        Some(len) => {
                            let written = self.function(&rest[..len]);
                            out.push_str(&written);
                            at += len;
                            continue;
                        }
                        None => *waste += rest.len().min(MAX_MACRO),
                    }
                }
                // `{:height 300, :width 400}` in coda a un'immagine di Logseq.
                b'{' if !roam && rest.starts_with("{:") && out.ends_with(')') => {
                    if let (Some(alt), Some(len)) = (image, rest.find('}').filter(|n| *n < 200)) {
                        if let Some(width) = width(&rest[2..len]) {
                            out.insert_str(alt, &format!("|{width}"));
                        }
                        image = None;
                        at += len + 1;
                        continue;
                    }
                }
                b'(' => {
                    if let Some(uid) = uid_reference(rest) {
                        let written = self.reference(uid, None);
                        out.push_str(&written);
                        at += uid.len() + 4;
                        continue;
                    }
                }
                // Per i due programmi `#[[più parole]]` è un link alla pagina.
                b'#' if rest.starts_with("#[[") => {
                    at += 1;
                    continue;
                }
                b'[' if rest.starts_with("[[") && *waste <= MAX_WASTE => {
                    match balanced(rest, "[[", "]]", MAX_LINK) {
                        Some(len) => {
                            let page = &rest[2..len - 2];
                            out.push_str(&match page.trim().is_empty() {
                                true => rest[..len].to_string(),
                                false => self.export.page_link(page, "", None),
                            });
                            at += len;
                            continue;
                        }
                        None => *waste += rest.len().min(MAX_LINK),
                    }
                }
                // La priorità di un compito, `[#A]`: non è un tag.
                b'[' if !roam && matches!(bytes[at..], [_, b'#', b'A'..=b'C', b']', ..]) => {
                    out.push_str("[\\");
                    out.push_str(&rest[1..4]);
                    at += 4;
                    continue;
                }
                b'[' => {
                    if let Some((len, written)) = self.named(rest, waste) {
                        out.push_str(&written);
                        at += len;
                        continue;
                    }
                    opens_image = out.ends_with('!');
                }
                b']' if rest.starts_with("](") => {
                    image = opens_image.then_some(out.len());
                    opens_image = false;
                    // Una destinazione non è testo: resta com'è.
                    let limit = match *waste > MAX_WASTE {
                        true => 2,
                        false => 8 * MAX_LINK,
                    };
                    let len = match in_line(rest, b')', limit) {
                        Ok(end) => end + 1,
                        Err(seen) => {
                            *waste += seen;
                            2
                        }
                    };
                    out.push_str(&rest[..len]);
                    at += len;
                    continue;
                }
                _ => {}
            }
            let len = rest.chars().next().map_or(1, char::len_utf8);
            out.push_str(&rest[..len]);
            at += len;
        }
        out
    }

    /// `[parole](((uid)))` e `[parole]([[Pagina]])`.
    fn named(&mut self, rest: &str, waste: &mut usize) -> Option<(usize, String)> {
        if *waste > MAX_WASTE {
            return None;
        }
        let close = match in_line(rest, b']', MAX_LINK) {
            Ok(close) => close,
            Err(seen) => {
                *waste += seen;
                return None;
            }
        };
        *waste += close / 16;
        let label = &rest[1..close];
        let target = rest[close + 1..].strip_prefix('(')?;
        if let Some(uid) = uid_reference(target) {
            let len = uid.len() + 4;
            return target[len..]
                .starts_with(')')
                .then(|| (close + 2 + len + 1, self.reference(uid, Some(label))));
        }
        if !target.starts_with("[[") {
            return None;
        }
        let len = balanced(target, "[[", "]]", MAX_LINK)?;
        target[len..].starts_with(')').then(|| {
            let link = self
                .export
                .page_link(&target[2..len - 2], "", Some(&plain(label)));
            (close + 2 + len + 1, link)
        })
    }

    /// Il riferimento a un blocco: un link a dove sta, con le sue parole.
    fn reference(&mut self, uid: &str, label: Option<&str>) -> String {
        let Some((link, words)) = self.place(uid) else {
            self.refs = true;
            return match label {
                Some(label) => format!("{} (({uid}))", plain(label)),
                None => format!("(({uid}))"),
            };
        };
        let label = label.map_or(words, plain);
        wikilink(&link, &label)
    }

    /// Dove sta un blocco dell'export (`Pagina#^id`) e le sue prime parole.
    fn place(&self, uid: &str) -> Option<(String, String)> {
        let target = self.export.targets.get(uid)?;
        let page = match self.export.names.get(target.title) {
            _ if target.title == self.title => "",
            Some(name) => name.as_str(),
            None => return None,
        };
        let text = Head::default().task(self.export.app, target.text);
        Some((format!("{page}#^{uid}"), plain(text)))
    }

    /// Una funzione fra doppie graffe.
    fn function(&mut self, whole: &str) -> String {
        let body = whole[2..whole.len() - 2].trim();
        let (name, rest) = match body.strip_prefix("[[").and_then(|b| b.split_once("]]")) {
            Some((name, rest)) => (name, rest),
            None => body.split_at(body.find([':', ' ', '\n']).unwrap_or(body.len())),
        };
        let argument = rest.trim_start_matches(':').trim();
        let name = name.trim().to_ascii_lowercase();
        match name.as_str() {
            "todo" => return "TODO".to_string(),
            "done" => return "DONE".to_string(),
            "embed" | "embed-path" | "embed-children" => {
                if let Some(uid) = uid_reference(argument) {
                    return match self.place(uid) {
                        Some((link, _)) => format!("![[{link}]]"),
                        None => self.reference(uid, None),
                    };
                }
                if argument.starts_with("[[")
                    && balanced(argument, "[[", "]]", MAX_LINK) == Some(argument.len())
                {
                    let page = &argument[2..argument.len() - 2];
                    let name = self.export.names.get(page).cloned();
                    return format!("![[{}]]", name.unwrap_or_else(|| link_name(page)));
                }
            }
            "video" | "youtube" | "vimeo" | "bilibili" | "tweet" | "twitter" | "pdf" | "audio"
            | "iframe" | "figma" | "loom"
                if argument.starts_with("http") && !argument.contains(char::is_whitespace) =>
            {
                return argument.to_string();
            }
            _ => {}
        }
        if !name.is_empty() {
            self.macros.insert(name.chars().take(40).collect());
        }
        // Come codice: i link dentro una ricerca non sono link della nota.
        let ticks = "`".repeat(1 + longest(whole, b'`'));
        format!("{ticks}{}{ticks}", whole.replace('\n', " "))
    }
}

/// Ciò che sta davanti e in coda alla prima riga di un blocco.
#[derive(Default)]
struct Head {
    /// `[ ] ` o `[x] `.
    task: Option<&'static str>,
    cancelled: bool,
    recurs: Option<String>,
    scheduled: Option<String>,
    deadline: Option<String>,
}

/// Le proprietà di servizio dei blocchi di Logseq: non sono testo.
const INTERNAL: [&str; 11] = [
    "id",
    "collapsed",
    "heading",
    "created-at",
    "updated-at",
    "background-color",
    "ls-type",
    "hl-type",
    "hl-page",
    "hl-color",
    "hl-stamp",
];

impl Head {
    fn is_task(&self) -> bool {
        self.task.is_some()
    }

    fn is_empty(&self) -> bool {
        self.task.is_none() && self.scheduled.is_none() && self.deadline.is_none()
    }

    /// Legge lo stato del compito, e rende il testo senza.
    fn task<'t>(&mut self, app: App, text: &'t str) -> &'t str {
        if app == App::Roam {
            for (mark, state) in [
                ("{{[[TODO]]}}", "[ ] "),
                ("{{TODO}}", "[ ] "),
                ("{{[[DONE]]}}", "[x] "),
                ("{{DONE}}", "[x] "),
            ] {
                if let Some(rest) = text.trim_start().strip_prefix(mark) {
                    self.task = Some(state);
                    return rest.trim_start();
                }
            }
            return text;
        }
        // Logseq mette lo stato dopo i cancelletti di un titolo.
        let hashes = run(text, b'#');
        let bare = match hashes {
            1..=6 if text[hashes..].starts_with(' ') => text[hashes..].trim_start(),
            _ => text,
        };
        let (word, rest) = bare.split_at(bare.find([' ', '\n']).unwrap_or(bare.len()));
        match word {
            "TODO" | "DOING" | "NOW" | "LATER" | "WAITING" | "WAIT" | "STARTED" | "IN-PROGRESS" => {
                self.task = Some("[ ] ")
            }
            "DONE" => self.task = Some("[x] "),
            // Un compito annullato non è aperto né fatto: resta barrato.
            "CANCELED" | "CANCELLED" => self.cancelled = true,
            _ => return text,
        }
        rest.trim_start()
    }

    /// `DEADLINE: <2024-01-02 Tue 10:00 .+1d>`, o `SCHEDULED:`.
    fn date(&mut self, line: &str) -> bool {
        let (due, rest) = match (
            line.strip_prefix("DEADLINE:"),
            line.strip_prefix("SCHEDULED:"),
        ) {
            (Some(rest), _) => (true, rest),
            (_, Some(rest)) => (false, rest),
            _ => return false,
        };
        let inside = rest
            .trim()
            .strip_prefix('<')
            .and_then(|r| r.strip_suffix('>'));
        let Some(inside) = inside else {
            return false;
        };
        let mut words = inside.split_whitespace();
        let Some(day) = words
            .next()
            .filter(|day| jiff::civil::Date::strptime("%Y-%m-%d", day).is_ok())
        else {
            return false;
        };
        let mut written = day.to_string();
        for word in words {
            if let Some(rule) = recurrence(word) {
                self.recurs = Some(rule);
            } else if word.contains(':') {
                written.push_str(&format!(" {word}"));
            }
        }
        match due {
            true => self.deadline = Some(written),
            false => self.scheduled = Some(written),
        }
        true
    }

    fn write(&self, level: Option<&Value>, rows: &mut Vec<Row>) {
        if rows.is_empty() {
            rows.push(Row::text(""));
        }
        let first = &mut rows[0];
        if first.code {
            return;
        }
        if self.cancelled && !first.text.trim().is_empty() {
            first.text = format!("~~{}~~", first.text.trim());
        }
        for (sign, value) in [
            ("🔁", &self.recurs),
            ("⏳", &self.scheduled),
            ("📅", &self.deadline),
        ] {
            if let Some(value) = value {
                first.text = format!("{} {sign} {value}", first.text.trim_end());
                first.text = first.text.trim_start().to_string();
            }
        }
        if let Some(task) = self.task {
            first.text = format!("{task}{}", first.text.trim_start());
            return;
        }
        // `true` è il titolo «automatico» di Logseq.
        let level = match level {
            Some(Value::Bool(true)) => 2,
            Some(level) => level.as_u64().unwrap_or(0).min(6) as usize,
            None => 0,
        };
        if level > 0 && !first.text.starts_with('#') && first.is_prose() {
            first.text = format!("{} {}", "#".repeat(level), first.text);
        }
    }
}

/// `+1w`, `++1w` e `.+1d` di Org nella forma dei compiti ricorrenti.
fn recurrence(word: &str) -> Option<String> {
    let (rule, done) = match word.strip_prefix(".+") {
        Some(rule) => (rule, " when done"),
        None => (word.strip_prefix("++").or(word.strip_prefix('+'))?, ""),
    };
    let unit = match rule.chars().last()? {
        'd' => "day",
        'w' => "week",
        'm' => "month",
        'y' => "year",
        _ => return None,
    };
    let n: u32 = rule[..rule.len() - 1].parse().ok().filter(|n| *n > 0)?;
    Some(match n {
        1 => format!("every {unit}{done}"),
        n => format!("every {n} {unit}s{done}"),
    })
}

/// `#+BEGIN_<nome> resto` o `#+END_<nome>`, secondo `prefix`.
fn org_mark(line: &str, prefix: &str) -> Option<(String, String)> {
    let line = line.trim();
    let head = line.get(..prefix.len())?;
    let rest = head
        .eq_ignore_ascii_case(prefix)
        .then(|| &line[prefix.len()..])?;
    let (kind, info) = rest.split_once(' ').unwrap_or((rest, ""));
    Some((kind.to_ascii_lowercase(), info.trim().to_string()))
}

/// I blocchi di codice `#+BEGIN_SRC` di Logseq come recinti, prima che il loro
/// testo si legga come prosa. Uno che non si chiude resta scritto.
fn fenced(text: &str) -> String {
    let mut out: Vec<String> = Vec::new();
    // Dove comincia il blocco aperto, col suo nome e il linguaggio.
    let mut open: Option<(usize, String, String)> = None;
    let mut fence = false;
    for line in text.split('\n') {
        match &open {
            Some((from, kind, language)) => {
                if org_mark(line, "#+END_").is_some_and(|(end, _)| end == *kind) {
                    let ticks = out[from + 1..]
                        .iter()
                        .map(|line| longest(line, b'`') + 1)
                        .fold(3, usize::max);
                    let mark = "`".repeat(ticks);
                    out[*from] = format!("{mark}{language}");
                    out.push(mark);
                    open = None;
                    continue;
                }
            }
            None if line.trim_start().starts_with("```") => fence = !fence,
            None if !fence => {
                open = org_mark(line, "#+BEGIN_").and_then(|(kind, info)| {
                    let language = match kind.as_str() {
                        "src" => info,
                        "example" | "query" | "verse" | "export" => String::new(),
                        _ => return None,
                    };
                    Some((out.len(), kind, language))
                });
            }
            None => {}
        }
        out.push(line.to_string());
    }
    out.join("\n")
}

/// `#+BEGIN_…` di Logseq: citazioni e riquadri.
fn containers(rows: Vec<Row>) -> Vec<Row> {
    let mark = |row: &Row, prefix: &str| match row.code {
        true => None,
        false => org_mark(&row.text, prefix),
    };
    let mut out = Vec::with_capacity(rows.len());
    let mut rows = rows.into_iter().peekable();
    let mut pending: Vec<Row> = Vec::new();
    let mut open: Option<(String, String)> = None;
    while let Some(row) = rows.next() {
        let Some((kind, _)) = &open else {
            open = mark(&row, "#+BEGIN_").filter(|(kind, _)| {
                matches!(
                    kind.as_str(),
                    "quote" | "note" | "tip" | "important" | "caution" | "warning" | "pinned"
                )
            });
            match open {
                Some(_) => pending.push(row),
                None => out.push(row),
            }
            continue;
        };
        if mark(&row, "#+END_").is_none_or(|(end, _)| end != *kind) {
            pending.push(row);
            continue;
        }
        let inside = pending.drain(..).skip(1);
        let callout = match kind.as_str() {
            "quote" => None,
            "pinned" => Some("note"),
            kind => Some(kind),
        };
        out.extend(callout.map(|kind| Row::text(format!("> [!{kind}]"))));
        out.extend(inside.map(|row| Row::text(format!("> {}", row.text))));
        // Una riga di prosa attaccata continuerebbe la citazione.
        if rows.peek().is_some() {
            out.push(Row::text(""));
        }
        open = None;
    }
    out.extend(pending);
    out
}

/// Quanti byte uguali a `b` ci sono all'inizio.
fn run(text: &str, b: u8) -> usize {
    text.bytes().take_while(|c| *c == b).count()
}

/// Dove sta `b` in questa riga, entro `limit` byte, o quanti se ne sono letti.
fn in_line(text: &str, b: u8, limit: usize) -> Result<usize, usize> {
    let bytes = &text.as_bytes()[..text.len().min(limit)];
    match bytes.iter().position(|c| *c == b || *c == b'\n') {
        Some(at) if bytes[at] == b => Ok(at),
        Some(at) => Err(at),
        None => Err(bytes.len()),
    }
}

fn longest(text: &str, b: u8) -> usize {
    text.as_bytes()
        .split(|c| *c != b)
        .map(<[u8]>::len)
        .max()
        .unwrap_or(0)
}

/// Il testo tocca i segni che lo abbracciano, e sta in un solo paragrafo.
fn hugs(inner: &str) -> bool {
    !inner.starts_with(char::is_whitespace)
        && !inner.ends_with(char::is_whitespace)
        && !inner.contains("\n\n")
}

/// Quanto è lunga la coppia che comincia qui, con quelle che contiene.
fn balanced(text: &str, open: &str, close: &str, limit: usize) -> Option<usize> {
    let bytes = text.as_bytes();
    let mut depth = 0usize;
    let mut at = 0;
    while at + 1 < bytes.len().min(limit) {
        let pair = &bytes[at..at + 2];
        if pair == open.as_bytes() {
            depth += 1;
            at += 2;
        } else if pair == close.as_bytes() {
            // In `{{x: {y}}}` la prima graffa chiude quella interna.
            if pair == b"}}" && depth == 1 && bytes.get(at + 2) == Some(&b'}') {
                at += 1;
                continue;
            }
            depth -= 1;
            at += 2;
            if depth == 0 {
                return Some(at);
            }
        } else {
            at += 1;
        }
    }
    None
}

/// `:width 400` nelle misure di un'immagine.
fn width(sizes: &str) -> Option<u32> {
    let rest = sizes.split_once("width")?.1.trim_start_matches([':', ' ']);
    let digits = rest.bytes().take_while(u8::is_ascii_digit).count();
    rest[..digits].parse().ok().filter(|n| *n > 0)
}

/// Le prime parole di un blocco senza sintassi, per il testo di un link.
fn plain(text: &str) -> String {
    let line = text
        .lines()
        .find(|line| !line.trim().is_empty() && !line.trim_start().starts_with("```"))
        .unwrap_or("");
    let line: String = line.chars().take(8 * LABEL_CHARS).collect();
    let mut clean = line;
    for mark in [
        "[[", "]]", "**", "__", "^^", "`", "((", "))", "{{", "}}", "$$",
    ] {
        clean = clean.replace(mark, "");
    }
    let clean = clean.trim_start_matches(['#', '>', ' ']);
    let mut out = String::new();
    for word in clean.split_whitespace() {
        if !out.is_empty() && out.chars().count() + word.chars().count() >= LABEL_CHARS {
            out.push('…');
            break;
        }
        if !out.is_empty() {
            out.push(' ');
        }
        out.extend(word.chars().take(LABEL_CHARS));
    }
    out
}
