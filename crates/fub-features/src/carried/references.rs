//! I link per riferimento, `[testo][rif]` con `[rif]: destinazione` altrove: la
//! destinazione sta nella definizione, e quando un testo cambia nota le due
//! possono separarsi. Allora il link si scrive con la sua destinazione,
//! `[testo](destinazione)`.

use fub_abi::edit::TextEdit;
use fub_abi::error::PluginError;
use fub_abi::model::{Block, DocId, DocumentModel, Link, LinkTarget, Span};
use fub_abi::rules::path::{resolution_key, split_fragment};
use fub_abi::traits::HostApi;

use super::{Arrival, Names, Read, Written};

/// Una definizione del documento.
pub(super) struct Definition<'a> {
    label: String,
    pub(super) url: &'a str,
    title: Option<&'a str>,
    pub(super) span: Span,
}

/// L'etichetta come si confronta: gli spazi di seguito valgono uno.
fn label_key(label: &str) -> String {
    resolution_key(&label.split_whitespace().collect::<Vec<_>>().join(" "))
}

/// Le definizioni del documento, in ordine, anche dentro citazioni ed elenchi.
pub(super) fn definitions(model: &DocumentModel) -> Vec<Definition<'_>> {
    let mut found = Vec::new();
    let mut blocks: Vec<&Block> = model.body.iter().collect();
    while let Some(block) = blocks.pop() {
        match block {
            Block::ReferenceDefinition {
                label,
                url,
                title,
                span,
                ..
            } => found.push(Definition {
                label: label_key(label),
                url,
                title: title.as_deref(),
                span: *span,
            }),
            Block::Quote { blocks: inner, .. } | Block::Custom { blocks: inner, .. } => {
                blocks.extend(inner);
            }
            Block::List { items, .. } => blocks.extend(items.iter().flat_map(|item| &item.blocks)),
            _ => {}
        }
    }
    found.sort_by_key(|definition| definition.span.start);
    found
}

impl<'a> Definition<'a> {
    /// La destinazione nel sorgente: `None` se non è un file del vault, o se non
    /// si ritrova tale e quale (escape).
    pub(super) fn written(&self, source: &str) -> Option<Written<'a>> {
        if !matches!(LinkTarget::classify(self.url), LinkTarget::Path(_)) {
            return None;
        }
        let text = source.get(self.span.start..self.span.end)?;
        let after = text.find("]:")? + 2;
        let rest = text[after..].trim_start();
        let rest = rest.strip_prefix('<').unwrap_or(rest);
        rest.starts_with(self.url)
            .then(|| Written::at(self.span.start + text.len() - rest.len(), self.url))
    }

    /// `(destinazione "titolo")`, con la pagina `page` se ne prende una nuova.
    pub(super) fn inline(&self, page: Option<&str>) -> String {
        let url = match page {
            Some(page) => format!("{page}{}", split_fragment(self.url).1),
            None => self.url.to_string(),
        };
        let plain = !url.is_empty()
            && !url.starts_with('<')
            && !url.contains(|c: char| c.is_whitespace() || matches!(c, '(' | ')' | '\\'));
        let url = if plain {
            url
        } else {
            format!("<{}>", escaped(&url, &['<', '>', '\\']))
        };
        match self.title {
            Some(title) => format!("({url} \"{}\")", escaped(title, &['"', '\\'])),
            None => format!("({url})"),
        }
    }
}

fn escaped(text: &str, marks: &[char]) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        if marks.contains(&c) {
            out.push('\\');
        }
        out.push(c);
    }
    out
}

/// Un link per riferimento e la definizione che gli dà la destinazione.
pub(super) struct Reference<'a> {
    pub(super) definition: &'a Definition<'a>,
    /// Ciò che nel sorgente segue `[testo]`: `[rif]`, `[]` o niente.
    pub(super) tail: Span,
}

impl<'a> Reference<'a> {
    /// `None` se `link` è scritto in un altro modo, o se la sua definizione non
    /// si trova.
    pub(super) fn of(source: &str, link: &Link, definitions: &'a [Definition<'a>]) -> Option<Self> {
        if definitions.is_empty() || matches!(link.target, LinkTarget::Wiki { .. }) {
            return None;
        }
        let text = source.get(link.span.start..link.span.end)?;
        let open = usize::from(text.starts_with('!'));
        let close = closing(text, open)?;
        let tail = &text[close + 1..];
        let label = match tail {
            "" | "[]" => &text[open + 1..close],
            _ => tail.strip_prefix('[')?.strip_suffix(']')?,
        };
        let key = label_key(label);
        let definition = definitions.iter().find(|found| found.label == key)?;
        (LinkTarget::classify(definition.url) == link.target).then(|| Self {
            definition,
            tail: Span::new(link.span.start + close + 1, link.span.end),
        })
    }
}

/// La quadra che chiude quella aperta in `open`.
fn closing(text: &str, open: usize) -> Option<usize> {
    if text.as_bytes().get(open) != Some(&b'[') {
        return None;
    }
    let mut depth = 0usize;
    let mut escape = false;
    for (at, c) in text.char_indices().skip_while(|(at, _)| *at < open) {
        match c {
            _ if escape => escape = false,
            '\\' => escape = true,
            '[' => depth += 1,
            ']' => {
                depth -= 1;
                if depth == 0 {
                    return Some(at);
                }
            }
            _ => {}
        }
    }
    None
}

/// Le modifiche ai link per riferimento di `doc` che restano mentre la loro
/// definizione se ne va con `gone`: diventano link con la loro destinazione, che
/// segue anche lei ciò che si sposta.
pub(crate) fn left_behind(
    host: &dyn HostApi,
    doc: &DocId,
    read: &Read,
    gone: &[Span],
    names: &Names,
    arrival: &Arrival<'_>,
) -> Result<Vec<TextEdit>, PluginError> {
    let goes = |span: Span| {
        let within = |moved: &Span| span.start >= moved.start && span.end <= moved.end;
        gone.iter().any(within)
    };
    let definitions = definitions(&read.model);
    let mut edits = Vec::new();
    for link in &read.model.links {
        if goes(link.span) {
            continue;
        }
        let Some(reference) = Reference::of(&read.source, link, &definitions) else {
            continue;
        };
        if !goes(reference.definition.span) {
            continue;
        }
        let page = match &link.target {
            LinkTarget::Path(raw) => {
                Written::at(0, raw).retargeted(host, doc, doc, names, arrival)?
            }
            _ => None,
        };
        edits.push(TextEdit::replace(
            reference.tail,
            reference.definition.inline(page.as_deref()),
        ));
    }
    Ok(edits)
}
