//! Tomboy/Gnote (`.note` XML) import.
//!
//! Claims `.note` by extension or `application/x-tomboy-note`: title, notebook
//! (→ destination folder + frontmatter), tags, dates and inline formatting
//! (bold/italic/strike/highlight/code/lists/links) convert to Markdown; the styling
//! Markdown has no form for degrades to text, and the report names it.

use fub_abi::text::Arg;
use fub_abi::traits::HostApi;
use fub_abi::transfer::{ImportProvider, ImportReport, ImportRequest, ImportSource};
use fub_abi::PluginError;

use crate::common::{resolve_destination, write_doc};
use crate::notes;
use crate::notion::{code_span, escape, guard_lines, longest_run, wikilink};
use crate::source_errors::{self as errors, bad_file};
use crate::xml_helper::{self, OpenTag, XmlSink};

/// Gli stili di una nota di Tomboy che il Markdown non ha: resta il testo.
const TOMBOY_STYLES: &str = "transfer.tomboy.styles";

/// Le frasi del rapporto di questo importatore (chiave, italiano, inglese).
pub(crate) const PHRASES: &[crate::notes::Phrase] = &[(
    TOMBOY_STYLES,
    "Stili di Tomboy tenuti come solo testo: {names}",
    "Tomboy styling kept as plain text: {names}",
)];

fn media_base(media: Option<&str>) -> Option<&str> {
    media.map(|m| m.split(';').next().unwrap_or(m).trim())
}

#[derive(Default)]
pub(crate) struct TomboyNote {
    title: String,
    notebook: Option<String>,
    tags: Vec<String>,
    created: Option<String>,
    updated: Option<String>,
    body: String,
    /// Gli stili senza forma in Markdown, nell'ordine in cui compaiono.
    styles: Vec<String>,
}

/// Il campo di cui si sta raccogliendo il testo.
#[derive(Clone, Copy, PartialEq)]
enum Field {
    Title,
    Tag,
    Created,
    Updated,
    Body,
}

#[derive(Default)]
struct TomboyCollector {
    note: TomboyNote,
    field: Option<Field>,
    buf: String,
    list_depth: usize,
    /// Un blocco appena chiuso ha già scritto l'a capo che la nota ha dopo.
    block_closed: bool,
    /// Il testo del corpo non ancora scritto: un'entità (`&amp;`) arriva a
    /// parte, e per sapere che cosa è sintassi serve la corsa intera.
    run: String,
    /// Una voce appena aperta: il suo testo comincia una riga.
    item_open: bool,
    /// Gli elementi aperti che danno un segno; `None` per uno stile dentro lo
    /// stesso stile.
    wanted: Vec<Option<Mark>>,
    /// I segni scritti e non ancora chiusi, dal più esterno.
    written: Vec<Written>,
    /// Gli spazi dopo l'ultima parola: stanno fuori dai segni, perché
    /// `**parola **` non è grassetto.
    space: String,
    /// Il testo di un `monospace` aperto, com'è.
    code: Option<String>,
    /// Quanti `link:internal` sono aperti.
    internal: usize,
    links: usize,
    /// La prima riga del corpo com'è nella nota, finché non finisce: Tomboy ci
    /// ripete il titolo.
    first_line: Option<String>,
}

/// Uno stile o un `link:url`, che col suo numero resta distinto dal vicino.
#[derive(Clone, PartialEq)]
enum Mark {
    Style(&'static str),
    Link(usize, Option<String>),
}

struct Written {
    mark: Mark,
    /// Dove comincia nel corpo.
    start: usize,
    /// Il testo com'è nella nota, che è anche l'indirizzo quando manca.
    raw: String,
    /// Vero se dentro c'è uno stile: `<indirizzo>` non lo terrebbe.
    styled: bool,
}

impl TomboyCollector {
    fn begin(&mut self, field: Field) {
        self.field = Some(field);
        self.buf.clear();
    }

    fn taken(&mut self) -> String {
        self.field = None;
        std::mem::take(&mut self.buf).trim().to_string()
    }

    /// Scrive il testo raccolto, una riga alla volta.
    fn flush_run(&mut self) {
        let run = std::mem::take(&mut self.run);
        if let Some(code) = &mut self.code {
            code.push_str(&run);
            return;
        }
        for (i, line) in run.split('\n').enumerate() {
            if i > 0 {
                self.newline();
            }
            if self.internal > 0 {
                self.piece(line, internal_link);
            } else {
                // In una nota di Tomboy `*`, `[` o `# ` sono lettere: si
                // proteggono, o Markdown ne farebbe formato.
                self.piece(line, escape);
            }
        }
    }

    /// Un segno di Markdown non passa da un paragrafo all'altro: si chiude a
    /// fine riga e si riapre con la parola che segue.
    fn newline(&mut self) {
        self.close_marks(0, None);
        self.space.clear();
        self.item_open = false;
        if self.drop_title() || std::mem::take(&mut self.block_closed) {
            return;
        }
        self.note.body.push('\n');
    }

    /// Toglie la prima riga quando ripete il titolo, che la nota ha già nelle
    /// proprietà e nel nome del file.
    fn drop_title(&mut self) -> bool {
        let repeated = self
            .first_line
            .take()
            .is_some_and(|line| !line.trim().is_empty() && line.trim() == self.note.title);
        if repeated {
            self.note.body.clear();
        }
        repeated
    }

    fn at_line_start(&self) -> bool {
        self.item_open || self.note.body.is_empty() || self.note.body.ends_with('\n')
    }

    /// Scrive un pezzo di riga fra i segni voluti, con gli spazi fuori.
    fn piece(&mut self, text: &str, render: impl Fn(&str) -> String) {
        let core = text.trim();
        if let Some(line) = &mut self.first_line {
            line.push_str(text);
        }
        if core.is_empty() {
            self.space.push_str(text);
            return;
        }
        let before = text.len() - text.trim_start().len();
        self.space.push_str(&text[..before]);
        let line_start = self.at_line_start();
        self.block_closed = false;
        if line_start {
            self.space.clear();
            if !std::mem::take(&mut self.item_open) && !self.note.body.is_empty() {
                // Una riga in più di una voce resta nella voce.
                self.note.body.push_str(&"  ".repeat(self.list_depth));
            }
        }
        let wanted: Vec<Mark> = self.wanted.iter().flatten().cloned().collect();
        let kept = self
            .written
            .iter()
            .zip(&wanted)
            .take_while(|(written, mark)| written.mark == **mark)
            .count();
        let next = core.chars().next().filter(|_| self.space.is_empty());
        self.close_marks(kept, next);
        let space = std::mem::take(&mut self.space);
        self.note.body.push_str(&space);
        for open in &mut self.written {
            open.raw.push_str(&space);
        }
        for mark in &wanted[kept..] {
            for open in &mut self.written {
                open.styled = true;
            }
            self.written.push(Written {
                mark: mark.clone(),
                start: self.note.body.len(),
                raw: String::new(),
                styled: false,
            });
            if let Mark::Style(sign) = mark {
                self.note.body.push_str(sign);
            }
        }
        for open in &mut self.written {
            open.raw.push_str(core);
        }
        let shown = render(core);
        if line_start && self.written.is_empty() {
            self.note.body.push_str(&guard_lines(&shown));
        } else {
            self.note.body.push_str(&shown);
        }
        self.space.push_str(&text[before + core.len()..]);
    }

    /// Chiude i segni scritti oltre i primi `kept`. `next` è la lettera che
    /// segue attaccata.
    fn close_marks(&mut self, kept: usize, next: Option<char>) {
        while self.written.len() > kept {
            let Some(open) = self.written.pop() else {
                return;
            };
            match open.mark {
                Mark::Style(sign) => {
                    let body = &mut self.note.body;
                    let joined = |c: Option<char>| c.is_some_and(char::is_alphanumeric);
                    let inside_word =
                        joined(next) || joined(body[..open.start].chars().next_back());
                    if sign == "_" && inside_word {
                        // `a_b_c` è una parola sola: dentro una parola serve `*`.
                        body.replace_range(open.start..open.start + 1, "*");
                        body.push('*');
                    } else {
                        body.push_str(sign);
                    }
                }
                Mark::Link(_, url) => {
                    let text = self.note.body.split_off(open.start);
                    let link = web_link(&text, url.as_deref(), &open.raw, open.styled);
                    self.note.body.push_str(&link);
                }
            }
        }
    }

    /// Un `monospace` chiuso: più righe intere sono un blocco di codice, il
    /// resto è codice in riga.
    fn close_code(&mut self) {
        let Some(code) = self.code.take() else {
            return;
        };
        let text = code.trim_start_matches('\n');
        for _ in text.len()..code.len() {
            self.newline();
        }
        let inner = text.trim_end_matches('\n');
        let after = text.len() - inner.len();
        if inner.contains('\n') && self.list_depth == 0 && self.at_line_start() {
            self.close_marks(0, None);
            self.space.clear();
            self.first_line = None;
            let fence = "`".repeat(longest_run(inner, '`').max(2) + 1);
            let block = format!("{fence}\n{inner}\n{fence}\n");
            self.note.body.push_str(&block);
            self.block_closed = true;
        } else {
            for (i, line) in inner.split('\n').enumerate() {
                if i > 0 {
                    self.newline();
                }
                self.piece(line, code_span);
            }
        }
        for _ in 0..after {
            self.newline();
        }
    }

    /// Le righe vuote in fondo al corpo si tolgono: ne decide chi scrive dopo.
    fn trim_lines(&mut self) {
        let kept = self.note.body.trim_end_matches('\n').len();
        self.note.body.truncate(kept);
    }

    /// Un elenco o una voce comincia: ciò che c'era prima finisce la sua riga.
    fn end_line(&mut self) {
        if self.code.is_some() {
            self.close_code();
            self.code = Some(String::new());
        }
        self.close_marks(0, None);
        self.space.clear();
        self.drop_title();
        self.block_closed = false;
    }

    fn lost(&mut self, name: &str) {
        if !self.note.styles.iter().any(|seen| seen == name) {
            self.note.styles.push(name.to_string());
        }
    }
}

/// Un `link:url`: Tomboy mette l'indirizzo nel testo dell'elemento.
fn web_link(text: &str, url: Option<&str>, raw: &str, styled: bool) -> String {
    let target = url.unwrap_or(raw);
    let plain = !target.contains(char::is_whitespace) && !target.contains(['<', '>']);
    if url.is_none() && !plain {
        // Un percorso con spazi: resta il testo.
        return text.to_string();
    }
    if plain && !styled && target == raw && target.contains("://") {
        return format!("<{target}>");
    }
    let target = target.replace('<', "%3C").replace('>', "%3E");
    format!("[{text}](<{target}>)")
}

/// Un `link:internal` dice il titolo di una nota, e il suo file ne prende il
/// nome ([`TomboyNote::file`]).
fn internal_link(title: &str) -> String {
    let stem = crate::common::title_file_stem(title).unwrap_or_else(|| title.to_string());
    if !stem.contains(['#', '^', '[', ']', '|']) {
        return wikilink(&stem, title);
    }
    // `[[C#]]` porterebbe a un titolo dentro la nota «C».
    let mut path = String::new();
    for c in stem.chars() {
        match c {
            '#' | '^' | '[' | ']' | '|' | '%' | '<' | '>' => {
                path.push_str(&format!("%{:02X}", u32::from(c)));
            }
            c => path.push(c),
        }
    }
    format!("[{}](<{path}.md>)", escape(title))
}

/// Il segno Markdown che apre e chiude uno stile.
fn mark(name: &str) -> Option<&'static str> {
    Some(match name {
        "bold" => "**",
        "italic" => "_",
        "strikethrough" => "~~",
        "highlight" => "==",
        _ => return None,
    })
}

impl XmlSink for TomboyCollector {
    fn start(&mut self, tag: &OpenTag) -> Result<(), PluginError> {
        if self.field == Some(Field::Body) {
            self.flush_run();
            match tag.name.as_str() {
                "list" => {
                    self.end_line();
                    self.trim_lines();
                    if self.list_depth == 0 && !self.note.body.is_empty() {
                        self.note.body.push('\n');
                    }
                    self.list_depth += 1;
                }
                "list-item" => {
                    self.end_line();
                    // La prima voce tiene la riga vuota che stacca l'elenco.
                    if !self.note.body.ends_with('\n') || self.list_depth > 1 {
                        self.trim_lines();
                    }
                    if !self.note.body.is_empty() {
                        self.note.body.push('\n');
                    }
                    let indent = self.list_depth.saturating_sub(1);
                    self.note.body.push_str(&"  ".repeat(indent));
                    self.note.body.push_str("- ");
                    self.item_open = true;
                }
                "monospace" if self.code.is_none() => self.code = Some(String::new()),
                // Nel codice un segno resterebbe scritto com'è.
                name if self.code.is_some() => self.lost(name),
                "link:internal" => self.internal += 1,
                "link:url" => {
                    let url = tag.attrs.iter().find(|(k, _)| k == "url");
                    let url = url
                        .map(|(_, v)| v.trim().to_string())
                        .filter(|v| !v.is_empty());
                    self.links += 1;
                    self.wanted.push(Some(Mark::Link(self.links, url)));
                }
                name => match mark(name) {
                    Some(sign) => {
                        let style = Some(Mark::Style(sign));
                        let again = self.wanted.contains(&style);
                        self.wanted.push(style.filter(|_| !again));
                    }
                    None => self.lost(name),
                },
            }
            return Ok(());
        }
        match tag.name.as_str() {
            "title" => self.begin(Field::Title),
            "tag" => {
                self.begin(Field::Tag);
                if let Some((_, name)) = tag.attrs.iter().find(|(k, _)| k == "notebook") {
                    self.note.notebook = Some(name.clone());
                }
            }
            "create-date" => self.begin(Field::Created),
            "last-change-date" => self.begin(Field::Updated),
            "note-content" => {
                self.begin(Field::Body);
                self.first_line = Some(String::new());
            }
            _ => {}
        }
        Ok(())
    }

    fn text(&mut self, text: &str) -> Result<(), PluginError> {
        match self.field {
            Some(Field::Body) => self.run.push_str(text),
            Some(_) => self.buf.push_str(text),
            None => {}
        }
        Ok(())
    }

    fn end(&mut self, name: &str) -> Result<(), PluginError> {
        if self.field == Some(Field::Body) {
            self.flush_run();
        }
        match (name, self.field) {
            ("note-content", Some(Field::Body)) => {
                self.close_code();
                self.close_marks(0, None);
                self.drop_title();
                self.field = None;
            }
            ("list", Some(Field::Body)) => {
                self.end_line();
                self.list_depth = self.list_depth.saturating_sub(1);
                if self.list_depth == 0 {
                    // Senza una riga vuota il testo dopo entra nell'ultima voce.
                    self.trim_lines();
                    self.note.body.push_str("\n\n");
                    self.item_open = false;
                    self.block_closed = true;
                }
            }
            ("list-item", Some(Field::Body)) => {}
            ("monospace", Some(Field::Body)) => self.close_code(),
            (_, Some(Field::Body)) if self.code.is_some() => {}
            ("link:internal", Some(Field::Body)) => {
                self.internal = self.internal.saturating_sub(1);
            }
            (name, Some(Field::Body)) if name == "link:url" || mark(name).is_some() => {
                self.wanted.pop();
            }
            ("title", Some(Field::Title)) => self.note.title = self.taken(),
            ("tag", Some(Field::Tag)) => {
                let tag = self.taken();
                if let Some(notebook) = tag.strip_prefix("system:notebook:") {
                    self.note.notebook = Some(notebook.to_string());
                } else if !tag.is_empty() {
                    self.note.tags.push(tag);
                }
            }
            ("create-date", Some(Field::Created)) => {
                self.note.created = Some(self.taken()).filter(|date| !date.is_empty());
            }
            ("last-change-date", Some(Field::Updated)) => {
                self.note.updated = Some(self.taken()).filter(|date| !date.is_empty());
            }
            _ => {}
        }
        Ok(())
    }
}

pub(crate) fn parse_tomboy(text: &str, name: &str) -> Result<TomboyNote, PluginError> {
    let mut collector = TomboyCollector::default();
    xml_helper::parse_str(text, name, &mut collector)?;
    let mut note = collector.note;
    if note.title.is_empty() && note.body.trim().is_empty() {
        return Err(bad_file(errors::NOTHING_TO_IMPORT, name));
    }
    if note.title.is_empty() {
        note.title = "Untitled".to_string();
    }
    Ok(note)
}

#[derive(Default)]
pub struct TomboyImport;

impl TomboyImport {
    pub fn boxed() -> Box<dyn ImportProvider> {
        Box::new(TomboyImport)
    }
}

impl TomboyNote {
    /// La cartella del taccuino, se la nota ne ha uno.
    pub(crate) fn folder(&self) -> Option<String> {
        self.notebook.as_deref().map(|name| {
            crate::common::title_file_stem(name).unwrap_or_else(|| "notebook".to_string())
        })
    }

    /// Il nome del file viene dal titolo: quello di Tomboy è un identificativo,
    /// e i collegamenti fra le note dicono il titolo.
    pub(crate) fn file(&self) -> String {
        let stem =
            crate::common::title_file_stem(&self.title).unwrap_or_else(|| "note".to_string());
        format!("{stem}.md")
    }
}

/// La nota in Markdown con le sue proprietà. Ciò che il Markdown non ha finisce
/// nel rapporto, detto di `about`. Lo usano anche gli archivi.
pub(crate) fn to_markdown(
    note: &TomboyNote,
    source_file: &str,
    about: &str,
    report: &mut ImportReport,
) -> String {
    let mut fm = format!(
        "---\ntitle: {}\nsource_file: {}\n",
        crate::common::yaml_scalar(&note.title),
        crate::common::yaml_scalar(source_file),
    );
    for (key, value) in [
        ("notebook", &note.notebook),
        ("created", &note.created),
        ("updated", &note.updated),
    ] {
        if let Some(value) = value.as_deref() {
            fm.push_str(&format!("{key}: {}\n", crate::common::yaml_scalar(value)));
        }
    }
    let mut renamed = Vec::new();
    fm.push_str(&crate::common::tags_property(
        note.tags.iter().map(String::as_str),
        &mut renamed,
    ));
    for message in renamed {
        let note = notes::note(fub_abi::transfer::NoteLevel::Warning, message);
        report.log.push(note.about(about.to_string()));
    }
    if !note.styles.is_empty() {
        report.log.push(
            notes::warning(
                TOMBOY_STYLES,
                vec![Arg::text("names", note.styles.join(", "))],
            )
            .about(about.to_string()),
        );
    }
    format!("{fm}---\n\n{}\n", note.body.trim())
}

impl ImportProvider for TomboyImport {
    fn can_handle(&self, source: &ImportSource) -> bool {
        match source.extension().as_deref() {
            Some("note") => true,
            Some(_) => false,
            None => media_base(source.media_type.as_deref())
                .is_some_and(|m| m == "application/x-tomboy-note"),
        }
    }

    fn import(
        &mut self,
        source: &ImportSource,
        request: &ImportRequest,
        host: &mut dyn HostApi,
    ) -> Result<ImportReport, PluginError> {
        let (text, encoding) = crate::text::read(source, host, true)?;
        let note = parse_tomboy(&text, &source.name)?;
        let mut report = ImportReport::new(request.mode);
        report.log.extend(encoding);
        let folder = note.folder().unwrap_or_default();
        let req = if folder.is_empty() {
            request.clone()
        } else {
            ImportRequest {
                folder: [request.folder.clone(), folder.clone()]
                    .into_iter()
                    .filter(|s| !s.is_empty())
                    .collect::<Vec<_>>()
                    .join("/"),
                ..request.clone()
            }
        };
        let wanted = req.destination(&note.file());
        let (doc, outcome) = resolve_destination(host, &req, wanted, &source.name, &mut report.log);
        let markdown = to_markdown(&note, &source.name, &source.name, &mut report);
        write_doc(
            host,
            &req,
            &doc,
            &markdown,
            outcome,
            &source.name,
            &mut report,
        )?;
        Ok(report)
    }
}
