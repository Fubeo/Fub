//! `heading.rename` in una sorgente che è una lavagna.
//!
//! Una `.canvas` è JSON, e i link delle sue schede stanno dentro le stringhe:
//! i byte scritti non sono il testo che il Markdown legge. La regola dei link
//! resta quella di [`super::rename`]; qui il testo si scioglie prima e si
//! riscrive con gli escape del JSON dopo, toccando soltanto i byte cambiati.
//!
//! Una scheda di file porta la parte della nota a sé, nel `subpath`: il
//! modello comune non la vede, e si riscrive dal nucleo della lavagna.

use fub_abi::edit::TextEdit;
use fub_abi::error::PluginError;
use fub_abi::model::{DocId, Link, Span};
#[cfg(feature = "lavagna")]
use fub_abi::model::{Heading, LinkTarget};
use fub_abi::traits::HostApi;

/// L'id del formato delle lavagne.
const CANVAS_FORMAT: &str = "canvas";

pub(super) fn is_canvas(host: &dyn HostApi, doc: &DocId) -> bool {
    host.format_of(doc)
        .is_some_and(|format| format.descriptor.id == CANVAS_FORMAT)
}

/// `text` come sta dentro una stringa JSON, senza le virgolette.
pub(super) fn escaped(text: &str) -> String {
    let quoted = serde_json::Value::from(text).to_string();
    quoted[1..quoted.len() - 1].to_string()
}

/// Gli edit di `edits_of` su un link scritto dentro una stringa JSON, riportati
/// nei byte del sorgente. `edits_of` riceve il testo sciolto del link e il link
/// con lo span su quel testo.
pub(super) fn edits_in_json(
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

/// Gli edit dei `subpath` che nominano il titolo rinominato: quelli delle
/// schede di file la cui nota è il documento del titolo.
#[cfg(feature = "lavagna")]
pub(super) fn subpath_edits(
    source: &str,
    links: &[Link],
    next_of: impl Fn(&str) -> Option<String>,
    mut points_here: impl FnMut(&LinkTarget) -> Result<bool, PluginError>,
) -> Result<Vec<TextEdit>, PluginError> {
    use fub_canvas_core::commit::{Core, Edit};
    use fub_canvas_core::patch::upsert_node_patch;

    let unreadable = |error: String| PluginError::Internal(error.into());
    let core = Core::open(source).map_err(|error| unreadable(error.to_string()))?;
    let mut out = Vec::new();
    for node in &core.canvas().nodes {
        let (Some(file), Some(subpath)) = (node.file.as_deref(), node.subpath.as_deref()) else {
            continue;
        };
        let Some(next) = subpath.strip_prefix('#').and_then(&next_of) else {
            continue;
        };
        // Il bersaglio della scheda come l'ha letto il formato.
        let target = links.iter().find_map(|link| {
            (matches!(link.target, LinkTarget::Path(_)) && link.context.as_deref() == Some(file))
                .then_some(&link.target)
        });
        let Some(target) = target else { continue };
        if !points_here(target)? {
            continue;
        }
        let mut after = node.clone();
        after.subpath = Some(format!("#{next}"));
        let Some(patch) = upsert_node_patch(core.canvas(), &after) else {
            continue;
        };
        // Una scheda per volta, così ogni edit tocca il suo `subpath` soltanto.
        let written = core
            .preview(&[patch])
            .map_err(|error| unreadable(error.to_string()))?;
        let edit = Edit::between(source, &written);
        out.push(TextEdit::replace(
            Span::new(edit.start, edit.end),
            edit.text,
        ));
    }
    Ok(out)
}

/// La parte nuova di un `subpath` che oggi nomina il titolo `index`.
#[cfg(feature = "lavagna")]
pub(super) fn next_part(
    written: &str,
    outline: &[Heading],
    index: usize,
    renamed: &Heading,
) -> Option<String> {
    use fub_abi::model::heading_matches;

    let written = written.trim();
    if written.is_empty() || written.starts_with('^') {
        return None; // un blocco, o niente
    }
    let names_it = outline.iter().position(|h| heading_matches(written, h)) == Some(index);
    (names_it && !heading_matches(written, renamed)).then(|| {
        if written == outline[index].slug {
            renamed.slug.clone()
        } else {
            renamed.text.clone()
        }
    })
}
