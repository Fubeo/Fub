//! Tomboy/Gnote (`.note` XML) import.
//!
//! Claims `.note` by extension or `application/x-tomboy-note`: title, notebook
//! (→ destination folder + frontmatter), tags, dates and inline formatting
//! (bold/italic/strike/highlight/lists/links) convert to Markdown; the styling
//! Markdown has no form for degrades to text, and the report names it.

use fub_abi::text::Arg;
use fub_abi::traits::HostApi;
use fub_abi::transfer::{ImportProvider, ImportReport, ImportRequest, ImportSource};
use fub_abi::PluginError;

use crate::common::{bad_args, resolve_destination, write_doc};
use crate::notes;
use crate::notion::{escape, guard_lines};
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
    /// Un elenco appena chiuso ha già scritto l'a capo che la nota ha dopo.
    list_closed: bool,
    /// Il testo del corpo non ancora scritto: un'entità (`&amp;`) arriva a
    /// parte, e per sapere che cosa è sintassi serve la corsa intera.
    run: String,
    /// Una voce appena aperta: il suo testo comincia una riga.
    item_open: bool,
    /// Quanti elementi aperti vogliono il testo com'è: `monospace` e
    /// `link:internal`.
    verbatim: usize,
    link: Option<OpenLink>,
}

/// Un `link:url` aperto.
struct OpenLink {
    /// Dove comincia nel corpo.
    start: usize,
    /// L'indirizzo, se l'elemento lo dice a parte.
    url: Option<String>,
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

    /// Scrive il testo raccolto. In una nota di Tomboy `*`, `[` o `# ` sono
    /// lettere: si proteggono, o Markdown ne farebbe formato.
    fn flush_run(&mut self) {
        if self.run.is_empty() {
            return;
        }
        let run = std::mem::take(&mut self.run);
        let closed = std::mem::take(&mut self.list_closed);
        let text = run.strip_prefix('\n').filter(|_| closed).unwrap_or(&run);
        if let Some(link) = &mut self.link {
            link.raw.push_str(text);
        }
        let item_open = std::mem::take(&mut self.item_open);
        if self.verbatim > 0 {
            self.note.body.push_str(text);
            return;
        }
        let body = &mut self.note.body;
        let text = escape(text);
        if item_open || body.is_empty() || body.ends_with('\n') {
            body.push_str(&guard_lines(&text));
        } else if let Some((first, rest)) = text.split_once('\n') {
            body.push_str(first);
            body.push('\n');
            body.push_str(&guard_lines(rest));
        } else {
            body.push_str(&text);
        }
    }

    /// Le righe vuote in fondo al corpo si tolgono: ne decide chi scrive dopo.
    /// Mai quelle prima di un collegamento aperto: `start` resta un suo posto.
    fn trim_lines(&mut self) {
        let floor = self.link.as_ref().map_or(0, |link| link.start);
        let kept = self.note.body[floor..].trim_end_matches('\n').len();
        self.note.body.truncate(floor + kept);
    }

    /// Un `link:url`: Tomboy mette l'indirizzo nel testo dell'elemento.
    fn close_link(&mut self) {
        let Some(OpenLink {
            start,
            url,
            raw,
            styled,
        }) = self.link.take()
        else {
            return;
        };
        let text = self.note.body.split_off(start);
        let shown = text.trim();
        let raw = raw.trim();
        let target = url.as_deref().unwrap_or(raw);
        let plain = !target.contains(char::is_whitespace) && !target.contains(['<', '>']);
        if target.is_empty() || (url.is_none() && !plain) {
            // Un percorso con spazi, o niente: resta il testo.
            self.note.body.push_str(&text);
        } else if plain && !styled && target == raw && target.contains("://") {
            self.note.body.push_str(&format!("<{target}>"));
        } else {
            let shown = if shown.is_empty() {
                escape(target)
            } else {
                shown.to_string()
            };
            let target = target.replace('<', "%3C").replace('>', "%3E");
            self.note.body.push_str(&format!("[{shown}](<{target}>)"));
        }
    }
}

/// Il segno Markdown che apre e chiude uno stile.
fn mark(name: &str) -> Option<&'static str> {
    Some(match name {
        "bold" => "**",
        "italic" => "_",
        "strikethrough" => "~~",
        "highlight" => "==",
        "monospace" => "`",
        _ => return None,
    })
}

impl XmlSink for TomboyCollector {
    fn start(&mut self, tag: &OpenTag) -> Result<(), PluginError> {
        if self.field == Some(Field::Body) {
            self.flush_run();
            match tag.name.as_str() {
                "list" => {
                    self.trim_lines();
                    if self.list_depth == 0 && !self.note.body.is_empty() {
                        self.note.body.push('\n');
                    }
                    self.list_depth += 1;
                }
                "list-item" => {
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
                "link:internal" => {
                    self.note.body.push_str("[[");
                    self.verbatim += 1;
                }
                "link:url" => {
                    let url = tag.attrs.iter().find(|(k, _)| k == "url");
                    self.link = Some(OpenLink {
                        start: self.note.body.len(),
                        url: url
                            .map(|(_, v)| v.trim().to_string())
                            .filter(|v| !v.is_empty()),
                        raw: String::new(),
                        styled: false,
                    });
                }
                name => match mark(name) {
                    Some(mark) => {
                        self.note.body.push_str(mark);
                        if let Some(link) = &mut self.link {
                            link.styled = true;
                        }
                        self.verbatim += usize::from(name == "monospace");
                    }
                    None if !self.note.styles.iter().any(|seen| seen == name) => {
                        self.note.styles.push(name.to_string());
                    }
                    None => {}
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
            "note-content" => self.begin(Field::Body),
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
            if matches!(name, "monospace" | "link:internal") {
                self.verbatim = self.verbatim.saturating_sub(1);
            }
        }
        match (name, self.field) {
            ("note-content", Some(Field::Body)) => self.field = None,
            ("list", Some(Field::Body)) => {
                self.list_depth = self.list_depth.saturating_sub(1);
                if self.list_depth == 0 {
                    // Senza una riga vuota il testo dopo entra nell'ultima voce.
                    self.trim_lines();
                    self.note.body.push_str("\n\n");
                    self.list_closed = true;
                }
            }
            ("link:internal", Some(Field::Body)) => self.note.body.push_str("]]"),
            ("link:url", Some(Field::Body)) => self.close_link(),
            (name, Some(Field::Body)) => {
                if let Some(mark) = mark(name) {
                    self.note.body.push_str(mark);
                }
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

pub(crate) fn parse_tomboy(text: &str) -> Result<TomboyNote, PluginError> {
    let mut collector = TomboyCollector::default();
    xml_helper::parse_str(text, &mut collector)?;
    let mut note = collector.note;
    if note.title.is_empty() && note.body.trim().is_empty() {
        return Err(bad_args("`.note` has neither title nor content"));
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
            crate::common::sanitize_component(name).unwrap_or_else(|| "notebook".to_string())
        })
    }

    /// Il nome del file viene dal titolo: quello di Tomboy è un identificativo,
    /// e i collegamenti fra le note dicono il titolo.
    pub(crate) fn file(&self) -> String {
        let stem =
            crate::common::sanitize_component(&self.title).unwrap_or_else(|| "note".to_string());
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
        let note = parse_tomboy(&text)?;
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
