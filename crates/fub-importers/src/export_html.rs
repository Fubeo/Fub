//! L'export **HTML**: una nota diventa un file `.html` che si apre da solo, in
//! qualunque browser, senza il vault accanto.
//!
//! Il corpo è la resa di stampa del documento (`IndexQuery::RenderPrint`):
//! quella del formato e dei renderer registrati, la stessa che la shell manda
//! alla stampa, non una seconda resa scritta qui. Ciò che quella resa lascia
//! alla shell lo risolve questo exporter, perché un file fuori dal vault non
//! ha una shell che lo idrati:
//!
//! - un'immagine del vault (`![](foto.png)`, `![[foto.png]]`) entra nel file
//!   come `data:` URI, entro un tetto per immagine e per file;
//! - una nota incorporata (`![[Altra nota]]`, anche una sua sezione o un suo
//!   blocco) entra con la sua resa, fino a [`MAX_DEPTH`] livelli e senza
//!   giri;
//! - i messaggi dei commenti (`{==passo==}{>>messaggio<<}`), che la resa di
//!   stampa porta in `<template class="comment-note">` inerti, escono dal
//!   file; con l'opzione [`OPTION_COMMENTS`] diventano note a piè di pagina,
//!   un rimando dopo il passo e i messaggi in fondo (vedi [`comment_notes`]).
//! - i collegamenti, i richiami e gli `id` di ogni nota incorporata: vedi
//!   [`addresses`].
//!
//! # Nessuna perdita silenziosa
//!
//! Ciò che non entra lo dice il rapporto, con la nota a cui si riferisce: una
//! parte interattiva (un diagramma, una query, una vista) che solo la shell
//! sa disegnare, un'immagine remota che resta un collegamento, un riferimento
//! che non si risolve, un'immagine oltre il tetto.
//!
//! # Un file inerte
//!
//! L'HTML di un renderer di terze parti non è fidato. Il file porta una
//! Content-Security-Policy che non lascia eseguire script né caricare niente
//! da fuori: immagini soltanto da `data:`, stili soltanto quelli scritti qui.

use std::collections::{BTreeMap, BTreeSet};
use std::fmt::Write as _;

use fub_abi::model::{DocId, LinkTarget};
use fub_abi::render::RenderedDocument;
use fub_abi::rules::path::strip_ext;
use fub_abi::text::Arg;
use fub_abi::traits::{IndexQuery, IndexResult, ReadApi};
use fub_abi::transfer::{
    artifact_key, ArtifactSink, ExportProvider, ExportReport, ExportRequest, ExportTarget,
    TransferNote,
};
use fub_abi::PluginError;

use self::addresses::Files;
use crate::common::bad_args;
use crate::notes;
use crate::source_errors as errors;

mod addresses;

/// Una nota che non si rende in HTML: `{reason}` è il perché.
const NOT_RENDERED: &str = "transfer.export_html.not_rendered";
/// Le parti interattive di una nota, che solo Fub disegna: `{kinds}` elenca specie e conti.
const INTERACTIVE_PARTS: &str = "transfer.export_html.interactive_parts";
/// Le immagini remote di una nota, che restano un collegamento: `{count}` è il loro numero.
const REMOTE_IMAGES: &str = "transfer.export_html.remote_images";
/// Un riferimento che non si trova nel vault: `{name}` è il suo nome.
const NOT_IN_VAULT: &str = "transfer.export_html.not_in_vault";
/// Un'immagine oltre il tetto delle immagini del file: `{name}` è il suo nome.
const IMAGE_TOO_BIG: &str = "transfer.export_html.image_too_big";
/// Una nota incorporata oltre il quarto livello: `{name}` è il suo nome.
const EMBED_TOO_DEEP: &str = "transfer.export_html.embed_too_deep";
/// Un brano di una nota incorporata, in un file con i commenti: `{name}` è la
/// nota, e i suoi commenti non entrano.
const EMBED_COMMENTS: &str = "transfer.export_html.embed_comments";
/// Le formule di una nota, che nel file restano scritte: `{count}` è il loro numero.
const FORMULAS: &str = "transfer.export_html.formulas";
/// Una nota che si incorpora in un giro: `{name}` è il suo nome.
const EMBED_CYCLE: &str = "transfer.export_html.embed_cycle";

/// Le frasi del rapporto di questo esportatore (chiave, italiano, inglese).
pub(crate) const PHRASES: &[notes::Phrase] = &[
    (NOT_RENDERED, "Non si rende: {reason}", "could not render: {reason}"),
    (
        INTERACTIVE_PARTS,
        "Le parti interattive ({kinds}) le disegna soltanto Fub: nel file resta un riquadro col loro nome",
        "interactive parts ({kinds}) are drawn only by Fub: the file keeps a box with their name",
    ),
    (
        REMOTE_IMAGES,
        "{count} immagini remote restano un collegamento: il file non carica niente da fuori",
        "{count} remote images stay a link: the file loads nothing from outside",
    ),
    (
        FORMULAS,
        "Formule che restano scritte in LaTeX, perché le disegna soltanto Fub: {count}",
        "formulas that stay written in LaTeX, because only Fub draws them: {count}",
    ),
    (
        NOT_IN_VAULT,
        "«{name}» non si trova nel vault",
        "`{name}` is not in the vault",
    ),
    (
        IMAGE_TOO_BIG,
        "«{name}» è oltre il tetto delle immagini del file",
        "`{name}` is over the image limit of the file",
    ),
    (
        EMBED_TOO_DEEP,
        "«{name}» è incorporata oltre il quarto livello: resta il suo nome",
        "`{name}` is embedded beyond the fourth level: its name stays",
    ),
    (
        EMBED_CYCLE,
        "«{name}» si incorpora in un giro: la seconda volta resta il suo nome",
        "`{name}` embeds itself in a loop: the second time its name stays",
    ),
    (
        EMBED_COMMENTS,
        "«{name}» è incorporata in parte: gli eventuali commenti di quel brano non entrano nel file",
        "`{name}` is embedded in part: any comments of that passage are not in the file",
    ),
];

pub const TARGET_HTML: &str = "importers.html";
/// L'opzione `{"comments": true}` della richiesta: i messaggi dei commenti
/// diventano note in fondo alla pagina. Senza, non entrano nel file.
pub const OPTION_COMMENTS: &str = "comments";

/// Quante note esporta una richiesta: ogni file sta in memoria finché la
/// shell non lo posa.
const MAX_DOCUMENTS: usize = 256;
/// Quanti livelli di note incorporate dentro note incorporate.
pub const MAX_DEPTH: usize = 4;
/// Il tetto di un'immagine incorporata, e quello di tutte le immagini di un
/// file: oltre, l'immagine resta il suo nome e il rapporto lo dice.
const MAX_IMAGE: usize = 16 * 1024 * 1024;
const MAX_IMAGES: usize = 64 * 1024 * 1024;

/// Il foglio di stile del file: leggibile, chiaro e scuro, e stampabile.
const STYLE: &str = include_str!("export_html/style.css");

#[derive(Default)]
pub struct HtmlExport;

impl HtmlExport {
    pub fn boxed() -> Box<dyn ExportProvider> {
        Box::new(HtmlExport)
    }
}

impl ExportProvider for HtmlExport {
    fn targets(&self) -> Vec<ExportTarget> {
        vec![ExportTarget {
            id: TARGET_HTML.to_string(),
            name: "HTML (un file per nota, con le immagini dentro)".to_string(),
            extension: None,
        }]
    }

    fn export(
        &self,
        request: &ExportRequest,
        host: &dyn ReadApi,
        out: &mut dyn ArtifactSink,
    ) -> Result<ExportReport, PluginError> {
        if request.target != TARGET_HTML {
            return Err(bad_args(format!(
                "`{}` non è una destinazione di questo provider",
                request.target
            )));
        }
        let docs = request.selection.resolve(host)?;
        if docs.is_empty() {
            return Err(errors::bad(errors::EXPORT_NOTHING_CHOSEN, Vec::new()));
        }
        if docs.len() > MAX_DOCUMENTS {
            return Err(errors::bad(
                errors::EXPORT_TOO_MANY,
                vec![errors::limit(MAX_DOCUMENTS)],
            ));
        }
        let with_comments = request.flag(OPTION_COMMENTS, false);
        let mut report = ExportReport::default();
        let mut first_refused: Option<String> = None;
        let names: BTreeMap<DocId, String> = docs.iter().cloned().zip(html_names(&docs)).collect();
        for doc in &docs {
            let rendered = match host.query_index(IndexQuery::RenderPrint { doc: doc.clone() }) {
                Ok(IndexResult::RenderPrint(rendered)) => rendered,
                Ok(other) => {
                    return Err(PluginError::Internal(
                        format!("la resa di stampa ha risposto `{}`", other.kind_name()).into(),
                    ))
                }
                Err(error) => {
                    report.log.push(
                        notes::warning(NOT_RENDERED, vec![notes::reason(&error)])
                            .about(doc.to_string()),
                    );
                    first_refused.get_or_insert_with(|| error.message().to_string());
                    continue;
                }
            };
            let files = Files {
                host,
                page: doc,
                names: &names,
            };
            let page = page(&files, rendered, with_comments, out.room(), &mut report);
            let h = out.open_artifact(&names[doc], "text/html")?;
            out.write_artifact(h, page.as_bytes())?;
            report.artifacts.push(out.close_artifact(h)?);
        }
        if report.artifacts.is_empty() {
            // La ragione della prima che non si è resa: con una nota sola è
            // l'unica, e un «non si rende» senza perché non aiuta nessuno.
            return Err(match first_refused {
                Some(why) => errors::bad(
                    errors::EXPORT_NOTHING_RENDERED_WHY,
                    vec![Arg::text("detail", why)],
                ),
                None => errors::bad(errors::EXPORT_NOTHING_RENDERED, Vec::new()),
            });
        }
        Ok(report)
    }
}

/// La pagina intera di `doc`, e nel rapporto ciò che non vi è entrato. Con un
/// tetto (`room`), se la pagina non vi sta le immagini si ricontano con meno
/// spazio: il testo della nota esce lo stesso.
fn page(
    files: &Files,
    rendered: RenderedDocument,
    with_comments: bool,
    room: Option<usize>,
    report: &mut ExportReport,
) -> String {
    let mut budget = room.unwrap_or(usize::MAX);
    loop {
        let (page, embedded, lost) = page_within(files, &rendered, with_comments, budget);
        let excess = page.len().saturating_sub(room.unwrap_or(usize::MAX));
        if excess == 0 || embedded == 0 {
            lost.into_notes(files.page, report);
            return page;
        }
        // Meno di quanto è entrato stavolta: il giro finisce.
        budget = embedded.saturating_sub(excess);
    }
}

/// La pagina con al più `budget` byte di immagini, quanti ne ha usati e ciò
/// che non vi è entrato.
fn page_within(
    files: &Files,
    rendered: &RenderedDocument,
    with_comments: bool,
    budget: usize,
) -> (String, usize, Lost) {
    let doc = files.page;
    let mut inliner = Inliner {
        files,
        notes: 0,
        with_comments,
        budget,
        embedded: 0,
        images: 0,
        lost: Lost::default(),
        visited: BTreeSet::from([doc.clone()]),
    };
    inliner.count(rendered);
    let body = inliner.inline(&files.place(&rendered.html, doc, 0), doc, 0);
    let body = comment_notes(&body, with_comments);
    let title = fub_abi::html::escape(file_stem(doc));
    let page = format!(
        "<!doctype html>\n<html><head><meta charset=\"utf-8\">\
<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\
<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data:; style-src 'unsafe-inline'\">\
<meta name=\"generator\" content=\"Fub\">\
<title>{title}</title><style>{STYLE}</style></head>\n<body><article>\n{body}\n</article></body></html>\n"
    );
    (page, inliner.embedded, inliner.lost)
}

/// Ciò che non è entrato in un file, contato per specie.
#[derive(Default)]
struct Lost {
    /// Le parti interattive, per `custom_kind`.
    parts: BTreeMap<String, usize>,
    remote: usize,
    formulas: usize,
    unresolved: BTreeSet<String>,
    too_big: BTreeSet<String>,
    too_deep: BTreeSet<String>,
    cycles: BTreeSet<String>,
    /// Le note incorporate a brani, in un file con i commenti.
    comments: BTreeSet<String>,
}

impl Lost {
    fn into_notes(self, doc: &DocId, report: &mut ExportReport) {
        let about = |note: TransferNote| note.about(doc.to_string());
        if !self.parts.is_empty() {
            let kinds = self
                .parts
                .iter()
                .map(|(kind, n)| format!("{kind} ×{n}"))
                .collect::<Vec<_>>()
                .join(", ");
            report.log.push(about(notes::warning(
                INTERACTIVE_PARTS,
                vec![Arg::text("kinds", kinds)],
            )));
        }
        if self.remote > 0 {
            report.log.push(about(notes::warning(
                REMOTE_IMAGES,
                vec![notes::count("count", self.remote)],
            )));
        }
        if self.formulas > 0 {
            report.log.push(about(notes::warning(
                FORMULAS,
                vec![notes::count("count", self.formulas)],
            )));
        }
        for (set, key) in [
            (&self.unresolved, NOT_IN_VAULT),
            (&self.too_big, IMAGE_TOO_BIG),
            (&self.too_deep, EMBED_TOO_DEEP),
            (&self.cycles, EMBED_CYCLE),
            (&self.comments, EMBED_COMMENTS),
        ] {
            for name in set {
                report.log.push(about(notes::warning(
                    key,
                    vec![Arg::text("name", name.as_str())],
                )));
            }
        }
    }
}

struct Inliner<'a> {
    files: &'a Files<'a>,
    /// Quante note incorporate ha già aperto la pagina: il numero dell'ultima.
    notes: usize,
    with_comments: bool,
    /// Quanti byte di immagini può ancora portare la pagina, nella forma in cui
    /// vi stanno (base64), e quanti ne porta già.
    budget: usize,
    embedded: usize,
    images: usize,
    lost: Lost,
    /// Le note già aperte sulla strada fino a qui: incorporarne una di nuovo
    /// è un giro.
    visited: BTreeSet<DocId>,
}

impl Inliner<'_> {
    /// Le parti e le formule di una resa, che il file porta non disegnate.
    fn count(&mut self, rendered: &RenderedDocument) {
        self.lost.formulas += ["<span class=\"math-inline\"", " class=\"math-block\""]
            .iter()
            .map(|written| rendered.html.matches(written).count())
            .sum::<usize>();
        for part in &rendered.parts {
            *self.lost.parts.entry(part.kind.clone()).or_default() += 1;
        }
    }

    /// `html` con i segnaposti di incorporamento sostituiti da ciò che
    /// incorporano. `from` è la nota in cui sono scritti: i path relativi
    /// partono dalla sua cartella.
    fn inline(&mut self, html: &str, from: &DocId, depth: usize) -> String {
        let mut out = String::with_capacity(html.len());
        let mut rest = html;
        while let Some(at) = rest.find(EMBED_OPEN) {
            out.push_str(&rest[..at]);
            let Some(slot) = Slot::parse(&rest[at..]) else {
                out.push_str(EMBED_OPEN);
                rest = &rest[at + EMBED_OPEN.len()..];
                continue;
            };
            out.push_str(&self.replace(&slot, from, depth));
            rest = &rest[at + slot.len..];
        }
        out.push_str(rest);
        out
    }

    fn replace(&mut self, slot: &Slot, from: &DocId, depth: usize) -> String {
        if let Some(url) = slot.attr("data-embed-url") {
            self.lost.remote += 1;
            let (label, _) = label_and_size(&slot.label, &url);
            return format!("<a{}>{label}</a>", fub_abi::html::attr("href", &url));
        }
        let (target, name) = if let Some(path) = slot.attr("data-embed-path") {
            (LinkTarget::Path(path.clone()), path)
        } else if let Some(page) = slot.attr("data-embed-page") {
            let target = LinkTarget::Wiki {
                page: page.clone(),
                heading: slot.attr("data-embed-heading"),
                block: slot.attr("data-embed-block"),
            };
            (target, page)
        } else {
            return format!("<div class=\"embed\">{}</div>", slot.label);
        };
        let (label, size) = label_and_size(&slot.label, file_stem(&DocId::new(name.as_str())));
        let keep = || format!("<div class=\"embed\">{label}</div>");
        let resolved = match self.files.host.query_index(IndexQuery::Resolve {
            target: target.clone(),
            from: Some(from.clone()),
        }) {
            Ok(IndexResult::Resolved(Some(resolved))) => resolved.doc,
            _ => {
                self.lost.unresolved.insert(name);
                return keep();
            }
        };
        if let Some(mime) =
            fub_abi::rules::media::mime_of(&resolved).filter(|mime| mime.starts_with("image/"))
        {
            return self
                .image(&resolved, mime, &label, &size)
                .unwrap_or_else(keep);
        }
        self.note(&target, &resolved, depth).unwrap_or_else(keep)
    }

    fn image(&mut self, id: &DocId, mime: &str, label: &str, size: &str) -> Option<String> {
        let bytes = match self.files.host.read_document_bytes(id) {
            Ok(bytes) => bytes,
            Err(_) => {
                self.lost.unresolved.insert(id.to_string());
                return None;
            }
        };
        let written = bytes.len().div_ceil(3) * 4;
        if bytes.len() > MAX_IMAGE
            || self.images + bytes.len() > MAX_IMAGES
            || written > self.budget - self.embedded
        {
            self.lost.too_big.insert(id.to_string());
            return None;
        }
        self.images += bytes.len();
        self.embedded += written;
        Some(format!(
            "<img alt=\"{}\"{size} src=\"data:{mime};base64,{}\">",
            text_of(label),
            base64(&bytes)
        ))
    }

    fn note(&mut self, target: &LinkTarget, id: &DocId, depth: usize) -> Option<String> {
        if depth >= MAX_DEPTH {
            self.lost.too_deep.insert(id.to_string());
            return None;
        }
        if self.visited.contains(id) {
            self.lost.cycles.insert(id.to_string());
            return None;
        }
        let (heading, block) = match target {
            LinkTarget::Wiki { heading, block, .. } => (heading.clone(), block.clone()),
            _ => (None, None),
        };
        let part = heading.is_some() || block.is_some();
        // La pagina si nomina col suo id risolto: il ritaglio è di quella nota,
        // non di un'omonima che il nome scritto potrebbe trovare da un'altra
        // cartella.
        // I messaggi dei commenti li porta solo la resa di stampa, che è di una
        // nota intera: un brano si rende per lo schermo, e i suoi mancano.
        let query = if self.with_comments && !part {
            IndexQuery::RenderPrint { doc: id.clone() }
        } else {
            IndexQuery::RenderEmbed {
                page: strip_ext(id.as_str()),
                heading,
                block,
            }
        };
        let content = match self.files.host.query_index(query) {
            Ok(IndexResult::RenderEmbed(embed)) => embed.content,
            Ok(IndexResult::RenderPrint(rendered)) => rendered,
            _ => {
                self.lost.unresolved.insert(id.to_string());
                return None;
            }
        };
        if self.with_comments && part && self.has_comments(id) {
            self.lost.comments.insert(id.to_string());
        }
        self.count(&content);
        self.visited.insert(id.clone());
        self.notes += 1;
        let placed = self.files.place(&content.html, id, self.notes);
        let inner = self.inline(&placed, id, depth + 1);
        self.visited.remove(id);
        Some(format!("<div class=\"embed\">{inner}</div>"))
    }

    /// La nota ha dei commenti: lo dice la sua resa di stampa.
    fn has_comments(&self, id: &DocId) -> bool {
        matches!(
            self.files.host.query_index(IndexQuery::RenderPrint { doc: id.clone() }),
            Ok(IndexResult::RenderPrint(rendered)) if rendered.html.contains(COMMENT_OPEN)
        )
    }
}

/// L'inizio del portatore di un messaggio di commento nella resa di stampa.
const COMMENT_OPEN: &str = "<template class=\"comment-note\"";
const COMMENT_CLOSE: &str = "</template>";
/// Un messaggio letto dal portatore: autore, data e testo.
type CommentMessage = (Option<String>, Option<String>, String);

/// I messaggi dei commenti di `body`: tolti, o (`with`) note a piè di pagina.
///
/// La resa di stampa lascia ogni messaggio dove sta nel testo, in un
/// `<template class="comment-note" data-author data-date>testo</template>`
/// che il browser non mostra. Senza commenti i portatori escono e basta. Con i
/// commenti, i portatori **attaccati** (i messaggi di una stessa discussione,
/// uno dopo l'altro nel file) diventano un rimando numerato `<sup>` lì dove
/// stavano, e una voce sola dell'elenco in fondo, un paragrafo per messaggio.
///
/// Il testo del messaggio si rilegge come testo e si riescapa: un renderer di
/// terzi che imitasse il portatore con dei tag dentro non mette markup nella
/// pagina. Un portatore non chiuso resta com'è: non è nostro.
fn comment_notes(body: &str, with: bool) -> String {
    let mut out = String::with_capacity(body.len());
    let mut notes: Vec<Vec<CommentMessage>> = Vec::new();
    let mut rest = body;
    while let Some(at) = rest.find(COMMENT_OPEN) {
        out.push_str(&rest[..at]);
        rest = &rest[at..];
        let mut thread = Vec::new();
        while let Some((message, len)) = comment_carrier(rest) {
            thread.push(message);
            rest = &rest[len..];
        }
        if thread.is_empty() {
            out.push_str(COMMENT_OPEN);
            rest = &rest[COMMENT_OPEN.len()..];
            continue;
        }
        if with {
            let n = notes.len() + 1;
            let _ = write!(
                out,
                "<sup class=\"comment-ref\" id=\"comment-ref-{n}\"><a href=\"#comment-{n}\">{n}</a></sup>"
            );
            notes.push(thread);
        }
    }
    out.push_str(rest);
    if !notes.is_empty() {
        out.push_str("\n<section class=\"comment-notes\"><ol>\n");
        for (i, thread) in notes.iter().enumerate() {
            let n = i + 1;
            let _ = write!(out, "<li id=\"comment-{n}\">");
            for (author, date, text) in thread {
                out.push_str("<p class=\"comment-message\">");
                let who = author.as_deref().map(fub_abi::html::escape);
                let when = date.as_deref().map(fub_abi::html::escape);
                if let Some(who) = &who {
                    let _ = write!(out, "<span class=\"comment-author\">{who}</span>");
                }
                if let Some(when) = &when {
                    if who.is_some() {
                        out.push(' ');
                    }
                    let _ = write!(out, "<span class=\"comment-date\">{when}</span>");
                }
                if who.is_some() || when.is_some() {
                    out.push_str(": ");
                }
                out.push_str(&fub_abi::html::escape(text));
                out.push_str("</p>");
            }
            let _ = writeln!(
                out,
                " <a class=\"comment-back\" href=\"#comment-ref-{n}\" aria-label=\"Torna al testo\">↩</a></li>"
            );
        }
        out.push_str("</ol></section>");
    }
    out
}

/// Un portatore in testa a `html`: autore, data e testo del messaggio, e
/// quanti byte occupa. `None` se `html` non comincia con un portatore intero.
fn comment_carrier(html: &str) -> Option<(CommentMessage, usize)> {
    let tag_rest = html.strip_prefix(COMMENT_OPEN)?;
    let open_end = tag_rest.find('>')?;
    let attrs = attributes(&tag_rest[..open_end])?;
    let inner_start = COMMENT_OPEN.len() + open_end + 1;
    let close = html[inner_start..].find(COMMENT_CLOSE)? + inner_start;
    let field = |name: &str| {
        attrs
            .iter()
            .find(|(key, _)| key == name)
            .map(|(_, value)| value.clone())
    };
    let text = unescape(&html[inner_start..close]);
    Some((
        (field("data-author"), field("data-date"), text),
        close + COMMENT_CLOSE.len(),
    ))
}

/// L'inizio di un segnaposto di incorporamento, come lo scrivono i provider:
/// è il protocollo di transclusion che la shell idrata.
const EMBED_OPEN: &str = "<div class=\"embed\"";

/// Un segnaposto `<div class="embed" …>etichetta</div>`.
struct Slot {
    attrs: Vec<(String, String)>,
    /// L'etichetta, HTML già reso.
    label: String,
    /// Quanti byte occupa, dal `<` al `</div>`.
    len: usize,
}

impl Slot {
    fn parse(html: &str) -> Option<Slot> {
        let open_end = html.find('>')?;
        let tag = &html[EMBED_OPEN.len()..open_end];
        let close = html[open_end..].find("</div>")? + open_end;
        let label = &html[open_end + 1..close];
        // Un'etichetta non contiene blocchi: un `<div` dentro vuol dire che non
        // è un segnaposto, e si lascia com'è.
        if label.contains("<div") {
            return None;
        }
        Some(Slot {
            attrs: attributes(tag)?,
            label: label.to_string(),
            len: close + "</div>".len(),
        })
    }

    fn attr(&self, name: &str) -> Option<String> {
        self.attrs
            .iter()
            .find(|(key, _)| key == name)
            .map(|(_, value)| value.clone())
    }
}

/// Gli attributi ` nome="valore"` come li scrive [`fub_abi::html::attr`],
/// con i valori riportati al testo.
fn attributes(mut tag: &str) -> Option<Vec<(String, String)>> {
    let mut attrs = Vec::new();
    loop {
        tag = tag.trim_start();
        if tag.is_empty() {
            return Some(attrs);
        }
        let eq = tag.find("=\"")?;
        let name = tag[..eq].to_string();
        let value_start = eq + 2;
        let value_end = tag[value_start..].find('"')? + value_start;
        attrs.push((name, unescape(&tag[value_start..value_end])));
        tag = &tag[value_end + 1..];
    }
}

fn unescape(value: &str) -> String {
    fub_abi::html::unescape(value)
}

/// L'etichetta di un'immagine senza la misura che vi si scrive in fondo
/// (`Il lago|200`, `200x100`), e la misura come attributi. Una misura sola non
/// è un'etichetta: al suo posto va `name`.
fn label_and_size(label: &str, name: &str) -> (String, String) {
    let (alt, size) = match label.rsplit_once('|') {
        Some((alt, size)) => (alt.trim(), size),
        None => ("", label),
    };
    let number = |text: &str| {
        (1..=5).contains(&text.len()) && text.bytes().all(|byte| byte.is_ascii_digit())
    };
    let size = size.trim();
    let (width, height) = match size.split_once('x') {
        Some((width, height)) => (width, Some(height)),
        None => (size, None),
    };
    if !number(width) || !height.is_none_or(number) {
        return (label.to_owned(), String::new());
    }
    let alt = match alt {
        "" => fub_abi::html::escape(name),
        alt => alt.to_owned(),
    };
    let mut attrs = fub_abi::html::attr("width", width);
    if let Some(height) = height {
        attrs += &fub_abi::html::attr("height", height);
    }
    (alt, attrs)
}

/// Il testo di un frammento HTML, ancora con le sue entità: va bene così in
/// un attributo, che con le virgolette escapate non si chiude.
fn text_of(html: &str) -> String {
    let mut out = String::with_capacity(html.len());
    let mut inside = false;
    for c in html.chars() {
        match c {
            '<' => inside = true,
            '>' => inside = false,
            '"' if !inside => out.push_str(&fub_abi::html::escape("\"")),
            c if !inside => out.push(c),
            _ => {}
        }
    }
    out
}

fn base64(bytes: &[u8]) -> String {
    const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let n = chunk
            .iter()
            .enumerate()
            .fold(0u32, |n, (i, b)| n | u32::from(*b) << (16 - 8 * i));
        for i in 0..4 {
            if i <= chunk.len() {
                out.push(ALPHABET[(n >> (18 - 6 * i) & 63) as usize] as char);
            } else {
                out.push('=');
            }
        }
    }
    out
}

fn file_stem(doc: &DocId) -> &str {
    let name = doc.as_str().rsplit('/').next().unwrap_or(doc.as_str());
    name.rsplit_once('.').map_or(name, |(stem, _)| stem)
}

/// Un nome per nota, col path della nota senza estensione; due note che
/// darebbero lo stesso file tengono la loro estensione nel nome.
fn html_names(docs: &[DocId]) -> Vec<String> {
    let stem_key = |doc: &DocId| artifact_key(&strip_ext(doc.as_str()));
    let mut stems: BTreeMap<String, usize> = BTreeMap::new();
    for doc in docs {
        *stems.entry(stem_key(doc)).or_default() += 1;
    }
    let mut taken = BTreeSet::new();
    docs.iter()
        .map(|doc| {
            let base = match stems[&stem_key(doc)] {
                1 => strip_ext(doc.as_str()),
                _ => doc.to_string(),
            };
            (0u32..)
                .map(|n| match n {
                    0 => format!("{base}.html"),
                    n => format!("{base} {n}.html"),
                })
                .find(|name| taken.insert(artifact_key(name)))
                .expect("la sequenza dei candidati è infinita")
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base64_matches_the_standard_alphabet_and_padding() {
        assert_eq!(base64(b""), "");
        assert_eq!(base64(b"f"), "Zg==");
        assert_eq!(base64(b"fo"), "Zm8=");
        assert_eq!(base64(b"foo"), "Zm9v");
        assert_eq!(base64(b"foobar"), "Zm9vYmFy");
        assert_eq!(base64(&[0xff, 0xfe, 0x00]), "//4A");
    }

    const WITH_THREAD: &str = "<p>Il passo<template class=\"comment-note\" data-author=\"Anna\" \
        data-date=\"2026-11-08 17:40\">uno &lt;b&gt; &amp; due</template><template class=\"comment-note\" \
        data-author=\"Bruno\">ok</template> e qui<template class=\"comment-note\">punto</template>.</p>";

    #[test]
    fn without_comments_the_carriers_leave_the_page() {
        assert_eq!(comment_notes(WITH_THREAD, false), "<p>Il passo e qui.</p>");
    }

    #[test]
    fn with_comments_a_thread_is_one_note_at_the_bottom() {
        let page = comment_notes(WITH_THREAD, true);
        assert!(!page.contains("<template"), "{page}");
        assert!(page.starts_with(
            "<p>Il passo<sup class=\"comment-ref\" id=\"comment-ref-1\"><a href=\"#comment-1\">1</a></sup> \
             e qui<sup class=\"comment-ref\" id=\"comment-ref-2\"><a href=\"#comment-2\">2</a></sup>.</p>"
        ), "{page}");
        assert!(page.contains(
            "<li id=\"comment-1\"><p class=\"comment-message\"><span class=\"comment-author\">Anna</span> \
             <span class=\"comment-date\">2026-11-08 17:40</span>: uno &lt;b&gt; &amp; due</p>\
             <p class=\"comment-message\"><span class=\"comment-author\">Bruno</span>: ok</p>"
        ), "{page}");
        assert!(
            page.contains("<li id=\"comment-2\"><p class=\"comment-message\">punto</p>"),
            "{page}"
        );
        assert!(page.contains("href=\"#comment-ref-2\""), "{page}");
    }

    #[test]
    fn a_forged_carrier_puts_no_markup_in_the_page() {
        let page = comment_notes(
            "<template class=\"comment-note\"><img src=x onerror=alert(1)></template>",
            true,
        );
        assert!(!page.contains("<img"), "{page}");
        assert!(page.contains("&lt;img"), "{page}");
        // Un portatore non chiuso non è un portatore.
        let open = "a<template class=\"comment-note\">b";
        assert_eq!(comment_notes(open, true), open);
        assert_eq!(comment_notes("niente", true), "niente");
    }

    #[test]
    fn a_placeholder_is_read_back_with_its_attributes_and_label() {
        let html =
            "<div class=\"embed\" data-embed-path=\"img/a &amp; b.png\">alt <em>x</em></div>coda";
        let slot = Slot::parse(html).unwrap();
        assert_eq!(
            slot.attr("data-embed-path").as_deref(),
            Some("img/a & b.png")
        );
        assert_eq!(slot.label, "alt <em>x</em>");
        assert_eq!(&html[slot.len..], "coda");
        assert_eq!(text_of(&slot.label), "alt x");
        assert!(Slot::parse("<div class=\"embed\"><div>x</div></div>").is_none());
    }
}
