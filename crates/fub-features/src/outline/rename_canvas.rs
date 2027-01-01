//! `heading.rename` in una sorgente che è una lavagna.
//!
//! Una `.canvas` è JSON, e i link delle sue schede stanno dentro le stringhe:
//! i byte scritti non sono il testo che il Markdown legge. La regola dei link
//! resta quella di [`super::rename`]; qui il testo si scioglie prima e si
//! riscrive con gli escape del JSON dopo, toccando soltanto i byte cambiati
//! ([`boards`](crate::carried::boards)).
//!
//! Una scheda di file porta la parte della nota a sé, nel `subpath`: il
//! modello comune non la vede, e si riscrive dal nucleo della lavagna.

use fub_abi::edit::TextEdit;
use fub_abi::error::PluginError;
use fub_abi::model::{Heading, Link, LinkTarget};

/// Gli edit delle schede di file che mostrano il titolo rinominato, quelle la
/// cui nota è il documento del titolo: il `subpath` e, in un estratto di più
/// sezioni, ogni voce che lo nomina. I due campi si scrivono insieme: un
/// `subpath` che non è la prima sezione farebbe cadere l'estratto.
pub(super) fn subpath_edits(
    source: &str,
    links: &[Link],
    next_of: impl Fn(&str) -> Option<String>,
    mut points_here: impl FnMut(&LinkTarget) -> Result<bool, PluginError>,
) -> Result<Vec<TextEdit>, PluginError> {
    use fub_canvas_core::commit::Core;
    use fub_canvas_core::parts::{node_parts, write_parts, PartsKind, PartsState, PARTS_KEY};

    use crate::carried::boards::{card_edit, file_target};

    let core =
        Core::open(source).map_err(|error| PluginError::Internal(error.to_string().into()))?;
    let mut out = Vec::new();
    for node in &core.canvas().nodes {
        let (Some(file), Some(subpath)) = (node.file.as_deref(), node.subpath.as_deref()) else {
            continue;
        };
        let mut after = node.clone();
        match node_parts(node) {
            Some(PartsState::Ok(mut parts)) => {
                let PartsKind::Sections { sections } = &mut parts.kind else {
                    continue;
                };
                let mut next: Vec<String> = Vec::with_capacity(sections.len());
                for section in sections.iter() {
                    let named = next_of(section).unwrap_or_else(|| section.clone());
                    // Il titolo e il suo slug possono diventare la stessa voce.
                    if !next.contains(&named) {
                        next.push(named);
                    }
                }
                if next == *sections {
                    continue;
                }
                *sections = next;
                let Ok(write) = write_parts(file, &parts) else {
                    continue; // meglio la parte di prima che un estratto rotto
                };
                after.subpath = write.subpath;
                match write.parts {
                    Some(value) => after.extra.insert(PARTS_KEY.to_owned(), value),
                    None => after.extra.shift_remove(PARTS_KEY),
                };
            }
            _ => {
                let Some(next) = subpath.strip_prefix('#').and_then(&next_of) else {
                    continue;
                };
                after.subpath = Some(format!("#{next}"));
            }
        }
        let Some(target) = file_target(source, links, file) else {
            continue;
        };
        if !points_here(target)? {
            continue;
        }
        out.extend(card_edit(source, &core, &after)?);
    }
    Ok(out)
}

/// La parte nuova di un `subpath` che oggi nomina il titolo `index`.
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
