//! I link che passano dalla sorgente alla destinazione: quelli del testo li
//! dice l'host, quelli delle proprietà si trovano qui.

use super::*;

use fub_abi::rules::properties::links;

use crate::property_links::{frontmatter_link_edits, property_links_to, replacement};

/// Gli edit che portano su `into` i link che arrivano a `source`, un documento
/// una volta sola. Un link che non si può portare è un errore: la sorgente non
/// si cestina, e nessun link resta rotto.
pub(super) fn retarget(
    host: &dyn HostApi,
    source: &DocId,
    into: &DocId,
) -> Result<Vec<PlannedEdit>, PluginError> {
    let mut edits = match host.link_retarget_edits(source, into) {
        Ok(edits) => edits,
        Err(PluginError::Unserved(_)) if has_backlinks(host, source)? => {
            return Err(referenced(source))
        }
        Err(PluginError::Unserved(_)) => Vec::new(),
        Err(and) => return Err(and),
    };
    for edit in in_properties(host, source, into)? {
        // Lo stesso testo di partenza: un secondo edit sullo stesso documento
        // arriverebbe a una revisione già passata.
        match edits
            .iter_mut()
            .find(|other| other.doc == edit.doc && other.edit.base == edit.edit.base)
        {
            Some(other) => other.edit.edits.extend(edit.edit.edits),
            None => edits.push(edit),
        }
    }
    Ok(edits)
}

fn in_properties(
    host: &dyn HostApi,
    source: &DocId,
    into: &DocId,
) -> Result<Vec<PlannedEdit>, PluginError> {
    let found = property_links_to(host, std::slice::from_ref(source))?;
    let mut pages: BTreeMap<DocId, BTreeMap<String, String>> = BTreeMap::new();
    for link in found.into_values().flatten() {
        if let Some(next) = replacement(host, &link.page, source, into, &link.source)? {
            pages
                .entry(link.source)
                .or_default()
                .insert(link.page, next);
        }
    }
    let mut planned = Vec::new();
    for (doc, pages) in pages {
        let read = read(host, &doc)?;
        let edits = frontmatter_link_edits(&read.source, &pages);
        let counted = links(&host.read_model(&doc)?.frontmatter)
            .into_iter()
            .filter(|(_, target)| {
                matches!(target, LinkTarget::Wiki { page, .. } if pages.contains_key(page))
            })
            .count();
        if edits.len() != counted {
            return Err(PluginError::Conflict(Text::message(
                E_RELINK_FORM,
                vec![Arg::text(A_DOC, doc.as_str())],
            )));
        }
        let edits = edits.into_iter().map(|(_, edit)| edit).collect();
        planned.push(PlannedEdit::new(
            doc,
            EditRequest::new(read.revision, edits),
        ));
    }
    Ok(planned)
}
