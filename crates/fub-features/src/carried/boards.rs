//! Le lavagne che nominano ciò che si sposta: la regola dei link è quella di
//! [`carried`](super), qui si legge e si scrive dentro il JSON.
//!
//! Una `.canvas` è JSON, e i link delle sue schede di testo stanno dentro le
//! stringhe: il testo si scioglie, [`retarget_link`] dice che cosa cambia, e i
//! byte cambiati tornano con gli escape. Una scheda di file porta la parte
//! della nota nel `subpath`, che il modello comune non vede: quando quella parte
//! va in un'altra nota, cambia il suo `file`.

use fub_abi::edit::{Revision, TextEdit};
use fub_abi::error::PluginError;
use fub_abi::model::{DocId, Link, Span};
use fub_abi::traits::HostApi;
#[cfg(feature = "lavagna")]
use fub_abi::{model::LinkTarget, rules::path::split_fragment};
#[cfg(feature = "lavagna")]
use fub_canvas_core::{
    commit::{Core, Edit},
    model::{Canvas, CanvasNode},
    parts::{node_parts, PartsKind, PartsState},
    patch::upsert_node_patch,
};

use super::{backlinkers, read, retarget, retarget_link, Arrival, Names, Read};

/// Gli altri documenti che linkano `from`, letti: le note in prosa e le
/// lavagne, senza `from` e quelli di `but`.
pub(crate) fn linking(
    host: &dyn HostApi,
    from: &DocId,
    but: &[&DocId],
) -> Result<Vec<(DocId, Read)>, PluginError> {
    backlinkers(host, from)?
        .into_iter()
        .filter(|other| other != from && !but.contains(&other))
        .filter(|other| {
            is_canvas(host, other)
                || crate::formats::understands(host, other, fub_abi::options::source::PROSE)
        })
        .map(|other| read(host, &other).map(|read| (other, read)))
        .collect()
}

/// Le modifiche agli altri documenti che nominano ciò che si sposta da `from`:
/// quelli senza niente da cambiare non ci sono.
pub(crate) fn relinked(
    host: &dyn HostApi,
    from: &DocId,
    names: &Names,
    arrival: &Arrival<'_>,
    but: &[&DocId],
) -> Result<Vec<(DocId, Revision, Vec<TextEdit>)>, PluginError> {
    let mut out = Vec::new();
    if names.is_empty() {
        return Ok(out);
    }
    for (other, read) in linking(host, from, but)? {
        let mut edits = text_relinks(host, &other, &read, from, names, arrival)?;
        #[cfg(feature = "lavagna")]
        edits.extend(file_relinks(host, &other, &read, from, names, arrival)?);
        if !edits.is_empty() {
            edits.sort_by_key(|edit| edit.span.start);
            out.push((other, read.revision, edits));
        }
    }
    Ok(out)
}

/// [`retarget`] per un documento qualunque: una nota, o le schede di testo di
/// una lavagna.
pub(crate) fn text_relinks(
    host: &dyn HostApi,
    other: &DocId,
    read: &Read,
    from: &DocId,
    names: &Names,
    arrival: &Arrival<'_>,
) -> Result<Vec<TextEdit>, PluginError> {
    if !is_canvas(host, other) {
        return retarget(host, other, read, from, names, arrival, &[]);
    }
    edits_in_json(&read.source, &read.model.links, |text, link| {
        let edit = retarget_link(host, other, text, link, from, names, arrival)?;
        Ok(edit.into_iter().collect())
    })
}

/// Le modifiche alle schede di file di `other` che mostrano ciò che si sposta
/// da `from`. Vuoto se `other` non è una lavagna.
#[cfg(feature = "lavagna")]
pub(crate) fn file_relinks(
    host: &dyn HostApi,
    other: &DocId,
    read: &Read,
    from: &DocId,
    names: &Names,
    arrival: &Arrival<'_>,
) -> Result<Vec<TextEdit>, PluginError> {
    if !is_canvas(host, other) {
        return Ok(Vec::new());
    }
    let core = Core::open(read.source.as_str())
        .map_err(|error| PluginError::Internal(error.to_string().into()))?;
    let mut out = Vec::new();
    for node in moved_files(host, other, read, core.canvas(), from, names)? {
        let after = CanvasNode {
            file: Some(arrival.doc.as_str().to_string()),
            ..node.clone()
        };
        out.extend(card_edit(&read.source, &core, &after)?);
    }
    Ok(out)
}

/// Le schede di file della lavagna `doc` che mostrano una parte di `from` che
/// si sposta. Un estratto di più sezioni sta in una nota sola: conta se se ne
/// vanno tutte.
#[cfg(feature = "lavagna")]
pub(crate) fn moved_files<'a>(
    host: &dyn HostApi,
    doc: &DocId,
    read: &Read,
    canvas: &'a Canvas,
    from: &DocId,
    names: &Names,
) -> Result<Vec<&'a CanvasNode>, PluginError> {
    let moves = |part: &str| match part.trim().strip_prefix('^') {
        Some(id) => names.named(None, Some(id)),
        None => names.named(Some(part.trim()), None),
    };
    let mut out = Vec::new();
    for node in &canvas.nodes {
        let (Some(file), Some(subpath)) = (node.file.as_deref(), node.subpath.as_deref()) else {
            continue;
        };
        let gone = match node_parts(node) {
            Some(PartsState::Ok(parts)) => match &parts.kind {
                PartsKind::Sections { sections } => sections.iter().all(|part| moves(part)),
                _ => false,
            },
            _ => subpath.strip_prefix('#').is_some_and(moves),
        };
        if !gone {
            continue;
        }
        let Some(LinkTarget::Path(raw)) = file_target(&read.source, &read.model.links, file) else {
            continue;
        };
        let page = LinkTarget::Path(split_fragment(raw).0.to_string());
        let reached = match super::reached(host, page, doc) {
            // Un host che non sa risolvere: il percorso è già il file.
            Err(PluginError::Unserved(_)) => Some(DocId::new(file)),
            answer => answer?,
        };
        if reached.as_ref() == Some(from) {
            out.push(node);
        }
    }
    Ok(out)
}

/// Il bersaglio di una scheda sul file `file` come l'ha letto il formato: il
/// link che sta proprio sul suo `file`. Un link in una scheda di testo può avere
/// lo stesso contesto (`[Altra.md](Nota.md)`) e portare altrove.
#[cfg(feature = "lavagna")]
pub(crate) fn file_target<'a>(
    source: &str,
    links: &'a [Link],
    file: &str,
) -> Option<&'a LinkTarget> {
    links.iter().find_map(|link| {
        let on_the_file = matches!(link.target, LinkTarget::Path(_))
            && link.context.as_deref() == Some(file)
            && source
                .get(link.span.start..link.span.end)
                .and_then(|raw| serde_json::from_str::<String>(&format!("\"{raw}\"")).ok())
                .as_deref()
                == Some(file);
        on_the_file.then_some(&link.target)
    })
}

/// La modifica che porta una scheda com'è in `after`: una scheda per volta, così
/// ogni modifica tocca i suoi campi soltanto.
#[cfg(feature = "lavagna")]
pub(crate) fn card_edit(
    source: &str,
    core: &Core,
    after: &CanvasNode,
) -> Result<Option<TextEdit>, PluginError> {
    let Some(patch) = upsert_node_patch(core.canvas(), after) else {
        return Ok(None);
    };
    let written = core
        .preview(&[patch])
        .map_err(|error| PluginError::Internal(error.to_string().into()))?;
    let edit = Edit::between(source, &written);
    Ok(Some(TextEdit::replace(
        Span::new(edit.start, edit.end),
        edit.text,
    )))
}

/// L'id del formato delle lavagne.
const CANVAS_FORMAT: &str = "canvas";

pub(crate) fn is_canvas(host: &dyn HostApi, doc: &DocId) -> bool {
    host.format_of(doc)
        .is_some_and(|format| format.descriptor.id == CANVAS_FORMAT)
}

/// `text` come sta dentro una stringa JSON, senza le virgolette.
pub(crate) fn escaped(text: &str) -> String {
    let quoted = serde_json::Value::from(text).to_string();
    quoted[1..quoted.len() - 1].to_string()
}

/// Gli edit di `edits_of` su un link scritto dentro una stringa JSON, riportati
/// nei byte del sorgente. `edits_of` riceve il testo sciolto del link e il link
/// con lo span su quel testo.
pub(crate) fn edits_in_json(
    source: &str,
    links: &[Link],
    mut edits_of: impl FnMut(&str, &Link) -> Result<Vec<TextEdit>, PluginError>,
) -> Result<Vec<TextEdit>, PluginError> {
    let mut out = Vec::new();
    for link in links {
        let Some(raw) = source.get(link.span.start..link.span.end) else {
            continue;
        };
        let Ok(text) = serde_json::from_str::<String>(&format!("\"{raw}\"")) else {
            continue; // lo span non è l'interno di una stringa: non si indovina
        };
        let local = Link {
            span: Span::new(0, text.len()),
            ..link.clone()
        };
        for edit in edits_of(&text, &local)? {
            let (Some(start), Some(end)) = (
                written_at(raw, edit.span.start),
                written_at(raw, edit.span.end),
            ) else {
                continue;
            };
            out.push(TextEdit::replace(
                Span::new(link.span.start + start, link.span.start + end),
                escaped(&edit.text),
            ));
        }
    }
    Ok(out)
}

/// Il byte di `raw` da cui comincia il byte `at` del testo che `raw`, l'interno
/// di una stringa JSON, scrive.
fn written_at(raw: &str, at: usize) -> Option<usize> {
    let (mut read, mut written) = (0, 0);
    while read < at {
        let rest = raw.get(written..)?;
        let long = if !rest.starts_with('\\') {
            rest.chars().next()?.len_utf8()
        } else if !rest.starts_with("\\u") {
            2
        } else if matches!(
            rest.as_bytes().get(2..4)?,
            [b'd' | b'D', b'8'..=b'9' | b'a'..=b'b' | b'A'..=b'B']
        ) {
            12 // una coppia di surrogati: un carattere solo
        } else {
            6
        };
        let one = rest.get(..long)?;
        read += serde_json::from_str::<String>(&format!("\"{one}\""))
            .ok()?
            .len();
        written += long;
    }
    (read == at).then_some(written)
}
