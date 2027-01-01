//! I testi delle schede di una lavagna letti ciascuno come una nota, perché la
//! regola dei link che seguono un testo ([`carried`](crate::carried)) valga
//! anche per loro.
//!
//! Il modello di una lavagna dice i link e i titoli in byte del file, dove il
//! testo di una scheda è una stringa JSON (`\n`, `\u00e8`): qui ogni link torna
//! ai byte del testo della sua scheda.

use std::collections::HashSet;

use fub_abi::edit::TextEdit;
use fub_abi::error::PluginError;
use fub_abi::model::{DocId, DocumentModel, Link, Span};
use fub_abi::traits::HostApi;
use fub_canvas_core::model::{Canvas, CanvasError, CanvasNodeType};
use fub_canvas_core::ops::CanvasOp;
use serde::Deserialize;
use serde_json::value::RawValue;

use super::opening;
use crate::carried::{dangles, retarget, Arrival, Names, Read};

/// I testi di una lavagna, scheda per scheda.
pub(super) struct Cards {
    model: DocumentModel,
    texts: Vec<CardText>,
}

/// Il testo di una scheda, o il nome di un gruppo.
struct CardText {
    id: String,
    /// I byte del file fra le virgolette.
    span: Span,
    /// La scheda come una nota a sé; un nome di gruppo non porta link.
    read: Option<Read>,
}

/// I valori di `nodes` come sono scritti nel file.
#[derive(Deserialize)]
struct RawBoard<'a> {
    #[serde(borrow, default)]
    nodes: Option<Vec<RawNode<'a>>>,
}

#[derive(Deserialize)]
struct RawNode<'a> {
    #[serde(borrow, default)]
    text: Option<&'a RawValue>,
    #[serde(borrow, default)]
    label: Option<&'a RawValue>,
}

impl Cards {
    /// Le schede della lavagna `doc` letta in `board`, che `canvas` descrive.
    pub(super) fn of(doc: &DocId, board: &Read, canvas: &Canvas) -> Result<Self, PluginError> {
        let broken = |error| opening(doc, &CanvasError::Json(error));
        let source = board.source.as_str();
        let json = source.strip_prefix('\u{feff}').unwrap_or(source);
        let raw: RawBoard<'_> = serde_json::from_str(json).map_err(broken)?;
        let mut links: Vec<&Link> = board.model.links.iter().collect();
        links.sort_by_key(|link| link.span.start);
        let mut texts = Vec::new();
        for (node, raw) in canvas.nodes.iter().zip(raw.nodes.unwrap_or_default()) {
            let written = match node.node_type {
                CanvasNodeType::Text => raw.text,
                CanvasNodeType::Group => raw.label,
                _ => None,
            };
            let Some(written) = written.map(RawValue::get) else {
                continue;
            };
            // Un valore preso in prestito sta dentro `source`, virgolette
            // comprese.
            let start = written.as_ptr() as usize - source.as_ptr() as usize + 1;
            let span = Span::new(start, start + written.len() - 2);
            let read = match &node.text {
                Some(text) if node.node_type == CanvasNodeType::Text => Some(Read {
                    revision: board.revision.clone(),
                    source: text.clone(),
                    model: DocumentModel {
                        links: links_of(source, span, &links, &board.model).map_err(broken)?,
                        ..DocumentModel::empty(doc.clone())
                    },
                }),
                _ => None,
            };
            texts.push(CardText {
                id: node.id.clone(),
                span,
                read,
            });
        }
        Ok(Self {
            model: board.model.clone(),
            texts,
        })
    }

    /// I titoli che le schede `chosen` portano, nomi dei gruppi compresi. Un
    /// `^id` non c'è: in una lavagna non è un punto a cui un link arriva.
    pub(super) fn names(&self, chosen: &HashSet<String>) -> Names {
        let mut names = Names::none(&self.model);
        for card in self.texts.iter().filter(|card| chosen.contains(&card.id)) {
            names.add(&self.model, card.span.start, card.span.end);
        }
        names.split().1
    }

    /// Le schede di testo che `wanted` tiene.
    pub(super) fn reads<'a>(
        &'a self,
        wanted: impl Fn(&str) -> bool + 'a,
    ) -> impl Iterator<Item = (&'a str, &'a Read)> + 'a {
        self.texts
            .iter()
            .filter(move |card| wanted(&card.id))
            .filter_map(|card| Some((card.id.as_str(), card.read.as_ref()?)))
    }

    /// Le operazioni che portano verso `arrival` i link delle schede `wanted`
    /// della lavagna `doc` che nominano ciò che si sposta da `from`.
    pub(super) fn retargeted(
        &self,
        host: &dyn HostApi,
        doc: &DocId,
        wanted: impl Fn(&str) -> bool,
        from: &DocId,
        names: &Names,
        arrival: &Arrival<'_>,
    ) -> Result<Vec<CanvasOp>, PluginError> {
        let mut ops = Vec::new();
        for (id, read) in self.reads(wanted) {
            let edits = retarget(host, doc, read, from, names, arrival, &[])?;
            if edits.is_empty() {
                continue;
            }
            let mut fields = serde_json::Map::new();
            fields.insert("text".into(), edited(&read.source, edits).into());
            ops.push(CanvasOp::Set {
                id: id.to_string(),
                fields,
            });
        }
        Ok(ops)
    }
}

/// I link del testo in `card` (byte del file), in byte del testo, fra quelli
/// della lavagna in ordine (`links`). Uno verso un
/// punto che sulla lavagna non c'è (`[[#^id]]`) non porta a niente già qui, e
/// resta com'è scritto: in una nota può tornare a valere.
fn links_of(
    source: &str,
    card: Span,
    links: &[&Link],
    model: &DocumentModel,
) -> Result<Vec<Link>, serde_json::Error> {
    let first = links.partition_point(|link| link.span.start < card.start);
    let links = links[first..]
        .iter()
        .take_while(|link| link.span.end <= card.end)
        .filter(|link| !dangles(model, &link.target));
    // Quanto è lungo il testo scritto fra due byte del file.
    let length = |from: usize, to: usize| {
        serde_json::from_str::<String>(&format!("\"{}\"", &source[from..to])).map(|text| text.len())
    };
    let (mut raw, mut decoded) = (card.start, 0);
    links
        .map(|&link| {
            decoded += length(raw, link.span.start)?;
            raw = link.span.start;
            let end = decoded + length(raw, link.span.end)?;
            Ok(Link {
                span: Span::new(decoded, end),
                ..link.clone()
            })
        })
        .collect()
}

/// Il testo con le modifiche, che non si sovrappongono.
fn edited(source: &str, mut edits: Vec<TextEdit>) -> String {
    edits.sort_by_key(|edit| std::cmp::Reverse(edit.span.start));
    let mut text = source.to_string();
    for edit in edits {
        text.replace_range(edit.span.start..edit.span.end, &edit.text);
    }
    text
}
