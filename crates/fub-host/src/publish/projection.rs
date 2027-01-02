//! Static projection from the document AST. Never runs a dynamic block or
//! follows a link to an unapproved vault document.
use fub_abi::html::{attr, escape};
use fub_abi::model::{custom_kind, Block, DocId, DocumentModel, Inline, LinkTarget, ListItem};
use fub_abi::rules::loads::text_payload;
use fub_abi::rules::path::{percent_decode, resolution_key, resolve_against, split_fragment};
use fub_abi::text::{Arg, Text};
use fub_abi::traits::ReadApi;
use fub_abi::PluginError;
use fub_format_canvas::{parse_canvas, CanvasNodeType};
use fub_format_markdown::{callouts, hidden};
use std::borrow::Cow;
use std::cell::Cell;
use std::collections::{BTreeMap, BTreeSet};
use std::fmt;

/// Perché una pagina non si proietta.
#[derive(Debug)]
pub enum Refused {
    /// Un `%%` è rimasto nel testo: forse un commento che non si chiude, e
    /// ciò che segue l'autore potrebbe averlo scritto per sé.
    OpenComment,
    /// Un link a qualcosa che nel sito non c'è, com'è scritto nella nota.
    Link(String),
    /// Un'immagine che `publish_assets` non nomina, com'è scritta nella nota.
    Image(String),
    /// Un costrutto senza resa statica. Quasi sempre una frase fissa; il kind
    /// di un `Custom` sconosciuto invece si legge nel modello.
    Construct(Cow<'static, str>),
}

impl From<&'static str> for Refused {
    fn from(reason: &'static str) -> Self {
        Refused::Construct(reason.into())
    }
}

impl From<String> for Refused {
    fn from(reason: String) -> Self {
        Refused::Construct(reason.into())
    }
}

impl fmt::Display for Refused {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Refused::OpenComment => f.write_str("a `%%` is left in the text"),
            Refused::Link(target) => write!(f, "the link to `{target}` leads to no page"),
            Refused::Image(target) => write!(f, "the image `{target}` is not approved"),
            Refused::Construct(reason) => f.write_str(reason),
        }
    }
}

/// Una pagina che non si proietta: la nota e il costrutto che la fermano.
///
/// Una sola nota rifiutata ferma l'export dell'intero sito, quindi l'errore
/// deve dire quale nota aprire e che cosa cercarci dentro.
#[derive(Debug)]
pub struct Refusal {
    pub doc: String,
    pub reason: Refused,
}

impl fmt::Display for Refusal {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "`{}` cannot be published: {}", self.doc, self.reason)
    }
}

impl From<Refusal> for PluginError {
    fn from(refusal: Refusal) -> Self {
        let doc = Arg::text("doc", refusal.doc);
        let (key, args) = match refusal.reason {
            Refused::OpenComment => ("host.publish.open_comment", vec![doc]),
            Refused::Link(target) => (
                "host.publish.link_outside",
                vec![doc, Arg::text("target", target)],
            ),
            Refused::Image(target) => (
                "host.publish.image_outside",
                vec![doc, Arg::text("target", target)],
            ),
            Refused::Construct(what) => (
                "host.publish.construct",
                vec![doc, Arg::text("what", what.into_owned())],
            ),
        };
        PluginError::BadArgs(Text::message(key, args))
    }
}

/// Gli indirizzi pubblici dei titoli delle pagine scelte, per documento.
pub type Anchors = BTreeMap<String, hidden::Addresses>;

pub fn anchors(selected: &[DocumentModel]) -> Anchors {
    selected
        .iter()
        .map(|model| (model.id.0.clone(), hidden::Addresses::of(&model.body)))
        .collect()
}

/// The local references of one page, already resolved by the vault index
/// (`IndexQuery::Resolve`): the rule the app follows when it navigates, so a
/// short `[[Note]]` reaches `dir/Note.md` and a link needs no `.md` guess.
/// Keys are written forms: a wikilink's page, a local link's path without its
/// fragment. A reference missing here resolved to nothing.
#[derive(Debug, Default)]
pub struct Resolved {
    pub wiki: BTreeMap<String, DocId>,
    pub paths: BTreeMap<String, DocId>,
}

/// What projecting one page knows besides its model.
#[derive(Clone, Copy)]
struct Projection<'a> {
    /// The projected document: relative asset paths start here.
    source: &'a str,
    site: &'a str,
    /// Approved pages: document id -> route inside the site.
    pages: &'a BTreeMap<String, String>,
    /// Approved assets, by exact vault path.
    assets: &'a BTreeSet<String>,
    links: &'a Resolved,
    anchors: &'a Anchors,
    notes: &'a Notes,
}

impl<'a> Projection<'a> {
    /// L'indirizzo pubblicato di un titolo di `doc`: `written` è la sua ancora
    /// o il suo testo. Ciò che non porta a un titolo può dire le parole di un
    /// commento: il link porta alla pagina.
    fn anchor(self, doc: &str, written: &str) -> &'a str {
        if written.is_empty() {
            return "";
        }
        self.anchors
            .get(doc)
            .and_then(|public| public.find(written))
            .filter(|address| {
                address
                    .chars()
                    .all(|c| c.is_alphanumeric() || matches!(c, '-' | '_'))
            })
            .unwrap_or("")
    }

    /// L'indirizzo di una pagina del sito, sul titolo `fragment` se c'è.
    fn address(self, doc: &DocId, fragment: &str) -> Option<String> {
        let route = self.pages.get(doc.as_str())?;
        let fragment = self.anchor(doc.as_str(), fragment);
        let hash = if fragment.is_empty() { "" } else { "#" };
        Some(format!("/s/{}/{route}{hash}{fragment}", self.site))
    }
}

/// Il modello non tiene i titoli dei link: un `%%` solo lì dentro, che sposta
/// gli altri, si vede soltanto nella sorgente.
pub fn link_titles(host: &dyn ReadApi, doc: &DocId) -> Result<(), PluginError> {
    let markdown = host
        .format_of(doc)
        .is_some_and(|format| format.descriptor.id == "markdown");
    if markdown && hidden::lone_mark_in_a_title(&host.read_document(doc)?) {
        return Err(Refusal {
            doc: doc.0.clone(),
            reason: Refused::OpenComment,
        }
        .into());
    }
    Ok(())
}

pub fn page(
    model: &DocumentModel,
    site_id: &str,
    pages: &BTreeMap<String, String>,
    assets: &BTreeSet<String>,
    links: &Resolved,
    anchors: &Anchors,
) -> Result<String, Refusal> {
    let refused = |reason| Refusal {
        doc: model.id.0.clone(),
        reason,
    };
    let body = hidden::published(&model.body).ok_or_else(|| refused(Refused::OpenComment))?;
    let mut html = String::new();
    let notes = Notes::of(&body);
    let projection = Projection {
        source: &model.id.0,
        site: site_id,
        pages,
        assets,
        links,
        anchors,
        notes: &notes,
    };
    blocks(&body, projection, &mut html, 0).map_err(refused)?;
    Ok(html)
}

/// Le note a piè di pagina della pagina.
///
/// Richiami e definizioni li ha già abbinati il provider: un richiamo senza
/// definizione arriva `unresolved`, una definizione senza richiami
/// `unreferenced`. Qui resta soltanto da legarli con un'ancora. L'ancora è
/// `fn-N`, con N l'ordine della definizione nella pagina, quindi è sicura
/// qualunque cosa contenga l'etichetta. Le etichette si confrontano con
/// [`resolution_key`], perché comrak abbina richiamo e definizione senza
/// badare al caso. Se due definizioni portano la stessa etichetta, il
/// richiamo porta alla prima.
#[derive(Default)]
struct Notes {
    /// Chiave dell'etichetta -> numero della prima definizione che la porta.
    targets: BTreeMap<String, usize>,
    /// Le definizioni già scritte. Le due visite vanno nello stesso ordine,
    /// quindi la prossima definizione scritta ha il numero seguente.
    written: Cell<usize>,
}

impl Notes {
    fn of(body: &[Block]) -> Self {
        let mut notes = Notes::default();
        let mut shown = 0;
        notes.collect(body, &mut shown, 0);
        notes
    }

    /// Numera le definizioni visibili nell'ordine in cui [`blocks`] le scrive.
    fn collect(&mut self, source: &[Block], shown: &mut usize, depth: usize) {
        if depth >= 64 {
            return;
        }
        for block in source {
            match block {
                Block::List { items, .. } => {
                    for item in items {
                        self.collect(&item.blocks, shown, depth + 1);
                    }
                }
                Block::Quote { blocks, .. } => self.collect(blocks, shown, depth + 1),
                Block::Custom {
                    custom_kind: kind,
                    attrs,
                    blocks,
                    ..
                } => {
                    if kind == custom_kind::FOOTNOTE_DEFINITION && !flag(attrs, "unreferenced") {
                        *shown += 1;
                        if let Some(label) = label(attrs) {
                            self.targets.entry(resolution_key(label)).or_insert(*shown);
                        }
                    }
                    self.collect(blocks, shown, depth + 1);
                }
                _ => {}
            }
        }
    }

    /// Il numero della definizione che [`blocks`] sta per scrivere.
    fn next(&self) -> usize {
        let number = self.written.get() + 1;
        self.written.set(number);
        number
    }

    /// Il numero della definizione a cui porta un richiamo, se è nella pagina.
    fn target(&self, label: &str) -> Option<usize> {
        self.targets.get(&resolution_key(label)).copied()
    }
}

fn flag(attrs: &serde_json::Value, key: &str) -> bool {
    attrs.get(key).and_then(|value| value.as_bool()) == Some(true)
}

fn label(attrs: &serde_json::Value) -> Option<&str> {
    attrs.get("label").and_then(|value| value.as_str())
}

/// Una voce di elenco. La casella di un'attività apre il suo primo paragrafo,
/// come testo: il servizio non accetta `<input>`.
fn item_into(
    item: &ListItem,
    p: Projection<'_>,
    out: &mut String,
    depth: usize,
) -> Result<(), Refused> {
    let Some(task) = &item.task else {
        return blocks(&item.blocks, p, out, depth);
    };
    out.push_str("<p>");
    out.push(if task.checked() { '☑' } else { '☐' });
    let rest = match item.blocks.split_first() {
        Some((Block::Paragraph { inlines, .. }, rest)) => {
            out.push(' ');
            inlines_into(inlines, p, out, depth)?;
            rest
        }
        _ => item.blocks.as_slice(),
    };
    out.push_str("</p>\n");
    blocks(rest, p, out, depth)
}

/// L'inizio di un riquadro col suo titolo, HTML già scritto; senza titolo si
/// legge il tipo.
fn open_callout(kind: &str, title: &str, out: &mut String) {
    out.push_str("<blockquote class=\"callout\"");
    out.push_str(&attr("data-callout", kind));
    out.push_str("><p class=\"callout-title\"><strong>");
    if title.trim().is_empty() {
        out.push_str(&escape(&callouts::default_title(kind)));
    } else {
        out.push_str(title);
    }
    out.push_str("</strong></p>");
}

fn blocks(
    source: &[Block],
    p: Projection<'_>,
    out: &mut String,
    depth: usize,
) -> Result<(), Refused> {
    if depth >= 64 {
        return Err("publish projection depth exceeded".into());
    }
    for block in source {
        match block {
            Block::Heading {
                level,
                inlines,
                anchor,
                ..
            } if (1..=6).contains(level) => {
                out.push_str(&format!("<h{level}"));
                let anchor = anchor.as_deref().map(|anchor| {
                    let public = p.anchors.get(p.source).and_then(|all| all.find(anchor));
                    public.unwrap_or(anchor)
                });
                if let Some(anchor) = anchor.filter(|anchor| !anchor.is_empty()) {
                    out.push_str(&attr("id", anchor));
                }
                out.push('>');
                inlines_into(inlines, p, out, depth + 1)?;
                out.push_str(&format!("</h{level}>\n"));
            }
            Block::Paragraph { inlines, .. } => {
                out.push_str("<p>");
                inlines_into(inlines, p, out, depth + 1)?;
                out.push_str("</p>\n");
            }
            Block::List {
                ordered,
                items,
                start,
                ..
            } => {
                if *ordered {
                    out.push_str("<ol");
                    if let Some(start) = start {
                        out.push_str(&attr("start", &start.to_string()));
                    }
                    out.push('>');
                } else {
                    out.push_str("<ul>");
                }
                for item in items {
                    out.push_str("<li>");
                    item_into(item, p, out, depth + 1)?;
                    out.push_str("</li>");
                }
                out.push_str(if *ordered { "</ol>\n" } else { "</ul>\n" });
            }
            // Un tipo che il parser non conosce (`[!info]`) e le colonne
            // restano citazioni nel modello: si leggono come le legge la nota.
            Block::Quote { blocks: inner, .. } => {
                if let Some(columns) = callouts::columns(inner) {
                    out.push_str(&format!(
                        "<div class=\"fub-columns\" data-columns=\"{}\">",
                        columns.len()
                    ));
                    for column in &columns {
                        out.push_str("<div class=\"fub-column\">");
                        blocks(column, p, out, depth + 1)?;
                        out.push_str("</div>");
                    }
                    out.push_str("</div>\n");
                    continue;
                }
                if let Some(callout) = callouts::quoted(inner) {
                    let mut title = String::new();
                    inlines_into(&callout.title, p, &mut title, depth + 1)?;
                    open_callout(&callout.kind, &title, out);
                    blocks(&callout.body, p, out, depth + 1)?;
                    out.push_str("</blockquote>\n");
                    continue;
                }
                out.push_str("<blockquote>");
                blocks(inner, p, out, depth + 1)?;
                out.push_str("</blockquote>\n");
            }
            Block::CodeBlock { code, .. } => {
                out.push_str("<pre><code>");
                out.push_str(&escape(code));
                out.push_str("</code></pre>\n");
            }
            Block::ThematicBreak { .. } => out.push_str("<hr>\n"),
            Block::Table { head, rows, .. } => {
                out.push_str("<table>");
                if let Some(head) = head {
                    out.push_str("<thead><tr>");
                    for cell in &head.cells {
                        out.push_str("<th>");
                        inlines_into(&cell.inlines, p, out, depth + 1)?;
                        out.push_str("</th>");
                    }
                    out.push_str("</tr></thead>");
                }
                out.push_str("<tbody>");
                for row in rows {
                    out.push_str("<tr>");
                    for cell in &row.cells {
                        out.push_str("<td>");
                        inlines_into(&cell.inlines, p, out, depth + 1)?;
                        out.push_str("</td>");
                    }
                    out.push_str("</tr>");
                }
                out.push_str("</tbody></table>\n");
            }
            // Un callout è una citazione col suo tipo e il suo titolo. Il sito
            // non ha un tema: il tipo resta un attributo per chi porta il
            // proprio CSS, e il titolo si legge in grassetto. Uno ripiegabile
            // esce aperto.
            Block::Custom {
                custom_kind: kind,
                attrs,
                blocks: inner,
                ..
            } if kind == custom_kind::CALLOUT => {
                let callout = attrs
                    .get("type")
                    .and_then(|value| value.as_str())
                    .unwrap_or("note");
                let (_, title) = callouts::known(attrs);
                open_callout(callout, &escape(title), out);
                blocks(inner, p, out, depth + 1)?;
                out.push_str("</blockquote>\n");
            }
            Block::Custom {
                custom_kind: kind,
                attrs,
                blocks: inner,
                ..
            } if kind == custom_kind::FOOTNOTE_DEFINITION => {
                // Una definizione che nessun richiamo usa sta nel file, non
                // nella resa: lo stesso che fa l'anteprima.
                if flag(attrs, "unreferenced") {
                    continue;
                }
                let label = label(attrs).ok_or("footnote without label")?;
                let number = p.notes.next();
                out.push_str(&format!(
                    "<div class=\"block-footnote-definition\" id=\"fn-{number}\"><p>"
                ));
                out.push_str("<sup class=\"footnote-label\">");
                out.push_str(&escape(label));
                out.push_str("</sup>");
                // L'etichetta apre il primo paragrafo invece di stare da sola
                // su una riga.
                let rest = match inner.split_first() {
                    Some((Block::Paragraph { inlines, .. }, rest)) => {
                        out.push(' ');
                        inlines_into(inlines, p, out, depth + 1)?;
                        rest
                    }
                    _ => inner.as_slice(),
                };
                out.push_str("</p>\n");
                blocks(rest, p, out, depth + 1)?;
                out.push_str("</div>\n");
            }
            // Una definizione di riferimento è un indirizzo, non prosa: comrak
            // l'ha già messa nei link che la usano, e la pagina non la mostra.
            // L'anteprima la lascia leggere a chi scrive, che la sta scrivendo.
            Block::ReferenceDefinition { .. } => {}
            // Il recinto `math`: lo stesso TeX fra dollari della formula a
            // display in linea, in un blocco suo e su righe sue, come lo si
            // scrive.
            Block::Custom {
                custom_kind: kind,
                attrs,
                ..
            } if kind == custom_kind::MATH => {
                let tex = text_payload(kind, attrs).ok_or("formula without source")?;
                out.push_str("<div class=\"math-block\">");
                let tex = tex.trim_end_matches(['\r', '\n']);
                out.push_str(&escape(&format!("$$\n{tex}\n$$")));
                out.push_str("</div>\n");
            }
            // Un sito statico non ha un motore di diagrammi: resta il sorgente,
            // il blocco di codice che la nota ha scritto, col suo motore.
            Block::Custom {
                custom_kind: kind,
                attrs,
                ..
            } if kind == custom_kind::DIAGRAM => {
                let source = text_payload(kind, attrs).ok_or("diagram without source")?;
                let engine = attrs
                    .get("engine")
                    .and_then(|value| value.as_str())
                    .ok_or("diagram without engine")?;
                out.push_str("<pre class=\"diagram\"");
                out.push_str(&attr("data-engine", engine));
                out.push_str("><code>");
                out.push_str(&escape(source));
                out.push_str("</code></pre>\n");
            }
            // Blocchi dinamici o di terzi non hanno un significato statico
            // verificato. Meglio rifiutare che perdere contenuto in silenzio,
            // e il rifiuto dice quale.
            other => return Err(unsupported_block(other)),
        }
    }
    Ok(())
}

fn unsupported_block(block: &Block) -> Refused {
    match block {
        Block::Custom { custom_kind, .. } => {
            format!("the `{custom_kind}` block has no static projection").into()
        }
        Block::ReferenceDefinition { .. } => {
            "a link reference definition has no static projection".into()
        }
        Block::Heading { level, .. } => {
            format!("a level {level} heading has no static projection").into()
        }
        _ => "this block has no static projection".into(),
    }
}

fn inlines_into(
    source: &[Inline],
    p: Projection<'_>,
    out: &mut String,
    depth: usize,
) -> Result<(), Refused> {
    if depth >= 64 {
        return Err("publish inline depth exceeded".into());
    }
    for inline in source {
        match inline {
            Inline::Text(text) | Inline::Code(text) => {
                if matches!(inline, Inline::Code(_)) {
                    out.push_str("<code>");
                }
                out.push_str(&escape(text));
                if matches!(inline, Inline::Code(_)) {
                    out.push_str("</code>");
                }
            }
            Inline::Emph(inner)
            | Inline::Strong(inner)
            | Inline::Superscript(inner)
            | Inline::Subscript(inner)
            | Inline::Strikethrough(inner) => {
                let tag = match inline {
                    Inline::Emph(_) => "em",
                    Inline::Strong(_) => "strong",
                    Inline::Superscript(_) => "sup",
                    Inline::Subscript(_) => "sub",
                    _ => "del",
                };
                out.push_str(&format!("<{tag}>"));
                inlines_into(inner, p, out, depth + 1)?;
                out.push_str(&format!("</{tag}>"));
            }
            Inline::TagRef { name, .. } => {
                out.push('#');
                out.push_str(&escape(name));
            }
            Inline::HardBreak => out.push_str("<br>"),
            Inline::SoftBreak => out.push(' '),
            Inline::Link {
                target,
                label,
                embed,
                ..
            } => {
                let destination = match target {
                    LinkTarget::Url(url) if !*embed && safe_external(url) => url.clone(),
                    LinkTarget::Path(written) if *embed => {
                        let asset = resolve_against(&DocId(p.source.to_string()), written)
                            .filter(|id| is_image(id) && p.assets.contains(id))
                            .ok_or_else(|| Refused::Image(written.clone()))?;
                        format!("/s/{}/{asset}", p.site)
                    }
                    LinkTarget::Path(written) => {
                        let (path, fragment) = split_fragment(written);
                        let fragment = percent_decode(fragment.trim_start_matches('#'));
                        // `[x](#titolo)` porta a questa stessa nota.
                        let own = DocId(p.source.to_string());
                        let target = if path.is_empty() {
                            Some(&own)
                        } else {
                            p.links.paths.get(path)
                        };
                        target
                            .and_then(|doc| p.address(doc, &fragment))
                            .ok_or_else(|| Refused::Link(written.clone()))?
                    }
                    LinkTarget::Wiki {
                        page,
                        heading,
                        block,
                    } if !*embed => {
                        if block.is_some() {
                            return Err("block link needs verified projection".into());
                        }
                        let own = DocId(p.source.to_string());
                        let doc = if target.names_host() {
                            Some(&own)
                        } else {
                            p.links.wiki.get(page)
                        };
                        doc.and_then(|doc| p.address(doc, heading.as_deref().unwrap_or("")))
                            .ok_or_else(|| Refused::Link(page.clone()))?
                    }
                    _ => return Err("remote embed or unsafe link has no static projection".into()),
                };
                if *embed {
                    out.push_str("<img");
                    out.push_str(&attr("src", &destination));
                    out.push_str(&attr(
                        "alt",
                        &hidden::visible_text(label.as_deref().unwrap_or_default()),
                    ));
                    out.push('>');
                } else {
                    out.push_str("<a");
                    out.push_str(&attr("href", &destination));
                    out.push('>');
                    if let Some(label) = label {
                        inlines_into(label, p, out, depth + 1)?;
                    } else {
                        out.push_str(&escape(match target {
                            LinkTarget::Wiki { page, .. } => page,
                            LinkTarget::Url(url) => url,
                            LinkTarget::Path(path) => path,
                        }));
                    }
                    out.push_str("</a>");
                }
            }
            // A static site has no TeX engine: a formula publishes as its TeX
            // source between its dollars, the text the note itself carries.
            Inline::Custom {
                custom_kind, attrs, ..
            } if custom_kind == custom_kind::MATH => {
                let tex = text_payload(custom_kind, attrs).ok_or("formula without source")?;
                let dollars = if attrs.get("display").and_then(|v| v.as_bool()) == Some(true) {
                    "$$"
                } else {
                    "$"
                };
                out.push_str(&escape(&format!("{dollars}{tex}{dollars}")));
            }
            Inline::Custom {
                custom_kind: kind,
                attrs,
                ..
            } if kind == custom_kind::FOOTNOTE_REFERENCE => {
                let label = label(attrs).ok_or("footnote without label")?;
                if flag(attrs, "unresolved") {
                    // Un richiamo che non trova la sua definizione si legge
                    // com'è scritto.
                    out.push_str(&escape(&format!("[^{label}]")));
                } else if flag(attrs, "inline") {
                    out.push_str("<sup class=\"footnote-inline\">");
                    out.push_str(&escape(label));
                    out.push_str("</sup>");
                } else {
                    out.push_str("<sup class=\"footnote-ref\">");
                    match p.notes.target(label) {
                        Some(number) => {
                            out.push_str(&format!("<a href=\"#fn-{number}\">"));
                            out.push_str(&escape(label));
                            out.push_str("</a>");
                        }
                        None => out.push_str(&escape(label)),
                    }
                    out.push_str("</sup>");
                }
            }
            // `<mark>` non è fra i tag che il servizio accetta senza
            // isolamento: l'evidenziato è uno span, e il testo resta.
            Inline::Custom {
                custom_kind: kind,
                attrs,
                ..
            } if kind == custom_kind::HIGHLIGHT => {
                let text = text_payload(kind, attrs).ok_or("highlight without text")?;
                out.push_str("<span class=\"inline-highlight\">");
                out.push_str(&escape(text));
                out.push_str("</span>");
            }
            // Un commento è testo dell'autore per sé, e `without_comments` lo
            // ha già tolto: qui resta la forma che non sa leggere.
            Inline::Custom {
                custom_kind: kind, ..
            } if kind == custom_kind::COMMENT => {}
            // Così i commenti con la discussione: il passo resta testo, i due
            // estremi e i messaggi non arrivano in rete.
            Inline::Custom {
                custom_kind: kind, ..
            } if kind == custom_kind::COMMENT_RANGE || kind == custom_kind::COMMENT_MESSAGE => {}
            Inline::Custom { custom_kind, .. } => {
                return Err(format!("the `{custom_kind}` inline has no static projection").into())
            }
        }
    }
    Ok(())
}

pub fn is_image(path: &str) -> bool {
    [".png", ".jpg", ".jpeg", ".webp", ".ico"]
        .iter()
        .any(|ext| path.ends_with(ext))
}

fn safe_external(url: &str) -> bool {
    (url.starts_with("https://") || url.starts_with("http://") || url.starts_with("mailto:"))
        && !url.contains(['<', '>', '"', '\'', '\\'])
        && !url.chars().any(char::is_control)
}

/// JSON Canvas has a deterministic, inert subset: text/group cards and
/// connections between them. The document is read by the canvas format's own
/// parser; this projector only narrows it. File/web cards, backgrounds and any
/// member the model keeps as unknown (`extra`) fail closed.
///
/// Il testo di una scheda è Markdown: i commenti si tolgono con la stessa
/// regola della pagina, e un `%%` rimasto ferma il sito.
pub fn canvas(bytes: &[u8]) -> Result<String, Refused> {
    if bytes.len() > 1_048_576 {
        return Err("canvas exceeds publish cap".into());
    }
    let source = std::str::from_utf8(bytes).map_err(|_| "bad canvas json")?;
    let canvas = parse_canvas(source).map_err(|_| "bad canvas json")?;
    if !canvas.extra.is_empty() {
        return Err("unknown canvas fields need a verified projector".into());
    }
    if canvas.nodes.len() > 256 || canvas.edges.len() > 1024 {
        return Err("canvas exceeds publish cap".into());
    }
    let mut out = String::from(
        "<h1>Canvas</h1><table><thead><tr><th>Card</th><th>Text</th></tr></thead><tbody>",
    );
    for node in &canvas.nodes {
        if !node.extra.is_empty() || node.background.is_some() || node.background_style.is_some() {
            return Err("unknown canvas node needs a verified projector".into());
        }
        let text = match node.node_type {
            CanvasNodeType::Text => node.text.as_deref(),
            CanvasNodeType::Group => node.label.as_deref(),
            CanvasNodeType::File | CanvasNodeType::Link => {
                return Err("canvas file or remote card cannot publish".into())
            }
        };
        // A text or group card that also names a file or a URL carries a
        // reference this projection would silently drop.
        if node.file.is_some() || node.subpath.is_some() || node.url.is_some() {
            return Err("canvas file or remote card cannot publish".into());
        }
        let text = text.ok_or("canvas card missing text")?;
        let text = hidden::published_text(text).ok_or(Refused::OpenComment)?;
        // L'id di una scheda è un nome, non testo: con un segno non si legge
        // né come commento né come altro, e si ferma.
        if node.id.contains("%%") {
            return Err(Refused::OpenComment);
        }
        out.push_str("<tr><td>");
        out.push_str(&escape(&node.id));
        out.push_str("</td><td>");
        out.push_str(&escape(&text));
        out.push_str("</td></tr>");
    }
    out.push_str("</tbody></table><h2>Connections</h2><ul>");
    // The parser has already refused duplicate cards and dangling edges.
    for edge in &canvas.edges {
        if !edge.extra.is_empty() {
            return Err("unknown canvas edge needs a verified projector".into());
        }
        out.push_str("<li>");
        out.push_str(&escape(&edge.from_node));
        out.push_str(" → ");
        out.push_str(&escape(&edge.to_node));
        out.push_str("</li>");
    }
    out.push_str("</ul>");
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use fub_abi::model::Span;
    use serde_json::json;

    fn inline(kind: &str, attrs: serde_json::Value) -> Inline {
        Inline::Custom {
            custom_kind: kind.into(),
            attrs,
            span: Span::EMPTY,
        }
    }

    fn paragraph(inlines: Vec<Inline>) -> Block {
        Block::Paragraph {
            inlines,
            anchor: None,
            span: Span::EMPTY,
        }
    }

    fn definition(attrs: serde_json::Value, text: &str) -> Block {
        Block::Custom {
            custom_kind: custom_kind::FOOTNOTE_DEFINITION.into(),
            attrs,
            blocks: vec![paragraph(vec![Inline::Text(text.into())])],
            anchor: None,
            span: Span::EMPTY,
        }
    }

    fn project(body: Vec<Block>) -> Result<String, Refusal> {
        let mut model = DocumentModel::empty(DocId::new("dir/nota.md"));
        model.body = body;
        page(
            &model,
            "blog",
            &BTreeMap::new(),
            &BTreeSet::new(),
            &Resolved::default(),
            &Anchors::new(),
        )
    }

    /// L'evidenziato e il commento sul modello; dalle regole reali di
    /// `fub.blocks` li fa passare `tests/publish_notes.rs`.
    #[test]
    fn a_highlight_keeps_its_text_and_a_comment_stays_out() {
        let html = project(vec![paragraph(vec![
            Inline::Text("a ".into()),
            inline(custom_kind::HIGHLIGHT, json!({ "text": "<x>" })),
            inline(custom_kind::COMMENT, json!({ "source": "%%segreto%%" })),
        ])])
        .unwrap();
        assert_eq!(
            html,
            "<p>a <span class=\"inline-highlight\">&lt;x&gt;</span></p>\n"
        );
    }

    #[test]
    fn a_discussion_leaves_its_passage_and_nothing_else() {
        let html = project(vec![paragraph(vec![
            inline(
                custom_kind::COMMENT_RANGE,
                json!({ "source": "{==", "edge": "start" }),
            ),
            Inline::Text("passo".into()),
            inline(
                custom_kind::COMMENT_RANGE,
                json!({ "source": "==}", "edge": "end" }),
            ),
            inline(
                custom_kind::COMMENT_MESSAGE,
                json!({ "source": "{>>@Anna: segreto<<}", "author": "Anna", "text": "segreto", "anchored": true }),
            ),
        ])])
        .unwrap();
        assert_eq!(html, "<p>passo</p>\n");
    }

    /// Le due visite numerano nello stesso ordine: una definizione dentro
    /// una citazione prende il suo numero dove sta, una non richiamata non ne
    /// consuma uno, e un'etichetta ripetuta porta alla prima definizione. Il
    /// caso dell'etichetta non conta, né sul richiamo né sulla definizione.
    #[test]
    fn each_reference_reaches_the_anchor_of_its_definition() {
        let html = project(vec![
            paragraph(vec![
                inline(custom_kind::FOOTNOTE_REFERENCE, json!({ "label": "b" })),
                inline(custom_kind::FOOTNOTE_REFERENCE, json!({ "label": "A" })),
            ]),
            definition(json!({ "label": "mai", "unreferenced": true }), "nascosta"),
            Block::Quote {
                blocks: vec![definition(json!({ "label": "a" }), "prima")],
                anchor: None,
                span: Span::EMPTY,
            },
            definition(json!({ "label": "B" }), "seconda"),
            definition(json!({ "label": "b" }), "doppia"),
        ])
        .unwrap();
        assert!(
            html.starts_with(
                "<p><sup class=\"footnote-ref\"><a href=\"#fn-2\">b</a></sup>\
                 <sup class=\"footnote-ref\"><a href=\"#fn-1\">A</a></sup></p>\n"
            ),
            "{html}"
        );
        assert!(!html.contains("nascosta"), "{html}");
        for (number, text) in [(1, "prima"), (2, "seconda"), (3, "doppia")] {
            assert!(
                html.contains(&format!(
                    "id=\"fn-{number}\"><p><sup class=\"footnote-label\">"
                )) && html.contains(&format!("</sup> {text}</p>")),
                "{html}"
            );
        }
        assert_eq!(html.matches("<blockquote>").count(), 1, "{html}");
    }

    fn block(kind: &str, attrs: serde_json::Value) -> Block {
        Block::Custom {
            custom_kind: kind.into(),
            attrs,
            blocks: vec![],
            anchor: None,
            span: Span::EMPTY,
        }
    }

    /// La formula esce su righe sue qualunque terminatore chiuda il recinto,
    /// il diagramma col suo motore; senza i loro `attrs` la nota si ferma
    /// invece di pubblicare un blocco vuoto.
    #[test]
    fn formulas_and_diagrams_keep_their_source() {
        let html = project(vec![
            Block::ReferenceDefinition {
                label: "x".into(),
                url: "https://example.test".into(),
                title: Some("titolo".into()),
                anchor: None,
                span: Span::EMPTY,
            },
            block(
                custom_kind::MATH,
                json!({ "source": "a<b\r\n", "display": true }),
            ),
            block(custom_kind::MATH, json!({ "source": "c\n\nd" })),
            block(
                custom_kind::DIAGRAM,
                json!({ "engine": "d\"2", "source": "a -> <b>" }),
            ),
        ])
        .unwrap();
        assert_eq!(
            html,
            "<div class=\"math-block\">$$\na&lt;b\n$$</div>\n\
             <div class=\"math-block\">$$\nc\n\nd\n$$</div>\n\
             <pre class=\"diagram\" data-engine=\"d&quot;2\"><code>a -&gt; &lt;b&gt;</code></pre>\n"
        );
        for (body, reason) in [
            (
                block(custom_kind::MATH, json!({ "source": "" })),
                "formula without source",
            ),
            (
                block(custom_kind::DIAGRAM, json!({ "engine": "dot" })),
                "diagram without source",
            ),
            (
                block(custom_kind::DIAGRAM, json!({ "source": "a" })),
                "diagram without engine",
            ),
        ] {
            let refusal = project(vec![body]).unwrap_err();
            assert_eq!(refusal.reason.to_string(), reason);
        }
    }

    #[test]
    fn an_unknown_inline_names_its_kind_and_its_note() {
        let refusal = project(vec![paragraph(vec![inline(
            "terzi.widget",
            json!({ "source": "x" }),
        )])])
        .unwrap_err();
        assert_eq!(
            refusal.to_string(),
            "`dir/nota.md` cannot be published: the `terzi.widget` inline has no static projection"
        );
    }

    #[test]
    fn canvas_refuses_remote_cards_and_projects_text_edges_as_inert_markup() {
        let public = br#"{"nodes":[{"id":"a","type":"text","text":"<secret>","x":0,"y":0,"width":100,"height":100},{"id":"b","type":"group","label":"Public","x":1,"y":1,"width":100,"height":100}],"edges":[{"id":"e","fromNode":"a","toNode":"b"}]}"#;
        let html = canvas(public).unwrap();
        assert!(html.contains("&lt;secret&gt;"));
        assert!(html.contains("a → b"));
        assert!(!html.contains("<secret>"));
        let remote = br#"{"nodes":[{"id":"a","type":"link","url":"https://example.test","x":0,"y":0,"width":100,"height":100}],"edges":[]}"#;
        assert!(canvas(remote).is_err());
    }
}
