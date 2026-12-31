//! I link delle proprietà seguono la nota che si rinomina (IMP-2805).
//!
//! La rinomina del kernel riscrive i link del **corpo**: sono archi del grafo,
//! e il provider li ha misurati. Un link scritto in una proprietà
//! (`progetto: "[[Progetto Gestione Scorte]]"`) non è un arco: lo legge questa
//! feature delle proprietà, come fa per «Collegata da». Lo riscrivono quindi
//! i comandi che spostano note, accanto alla rinomina che chiamano
//! (`note.rename`, `folder.rename`) raccolgono **prima** i link che arrivano
//! alla nota, quando il nome vecchio porta ancora da lei, e li riscrivono
//! **dopo**, col nome nuovo.
//!
//! Le regole sono quelle della rinomina del kernel: si riscrive un link che
//! arrivava per nome o per percorso, mai per alias; il nome resta un nome e il
//! percorso un percorso; e se il nome nuovo è ambiguo si scrive il percorso.
//! Si tocca soltanto la pagina dentro `[[…]]`: titolo, blocco, alias, le
//! virgolette e il resto dello YAML restano come sono. Ogni nota si scrive col
//! suo CAS: una cambiata nel frattempo è un fallimento dichiarato. Un link che
//! non si può scrivere si dichiara, una volta per nota, e non trattiene gli
//! altri della stessa nota.

use std::collections::{BTreeMap, BTreeSet};

use fub_abi::model::LinkTarget;
use fub_abi::query::QueryExpr;
use fub_abi::rules::properties::links as property_links;
use fub_abi::traits::{Excerpts, PropertySelect};

use super::*;
pub(crate) use crate::property_links::property_links_to;
use crate::property_links::{
    frontmatter_link_edits, reaches_by_name_or_path, replacement, resolve, written_pages,
    PropertyLink,
};

/// I link di proprietà che arrivavano a `from`, cercati **dopo** che la nota è
/// già diventata `to`: la ripresa di un'archiviazione interrotta fra la
/// rinomina e la riscrittura, quando il nome vecchio non porta più da nessuna
/// parte e la via inversa del grafo non lo conosce.
///
/// Si guardano quindi le proprietà di tutte le note (succede solo dopo un
/// crollo): conta un link che arriva a `from` per nome o per percorso, come in
/// [`property_links_to`], e che oggi non porta da nessuna parte o porta già a
/// `to`. Uno che porta a un'altra nota resta suo. La riscrittura poi è la
/// stessa della rinomina, e un link già scritto col nome nuovo non cambia:
/// riprendere due volte non riscrive due volte.
///
/// Le chiavi della risposta sono `from`, come quelle di
/// [`property_links_to`], così [`rewrite_property_links`] la prende uguale.
pub(crate) fn property_links_left_behind(
    host: &dyn HostApi,
    from: &DocId,
    to: &DocId,
) -> Result<BTreeMap<DocId, Vec<PropertyLink>>, PluginError> {
    let mut found: BTreeMap<DocId, Vec<PropertyLink>> = BTreeMap::new();
    let answer = match host.query_index(IndexQuery::Documents {
        matching: QueryExpr::all(),
        sort: None,
        select: PropertySelect::All,
        page: None,
        excerpts: Excerpts::Omit,
    }) {
        Err(PluginError::Unserved(_)) => return Ok(found),
        answer => answer?,
    };
    for row in answer.documents()?.items {
        let mut pages = BTreeSet::new();
        for property in &row.properties {
            pages.extend(written_pages(&property.value));
        }
        for page in pages {
            if !reaches_by_name_or_path(&page, from) {
                continue;
            }
            match resolve(host, &page, &row.doc)? {
                None => {}
                Some(target) if target == *to => {}
                Some(_) => continue,
            }
            found.entry(from.clone()).or_default().push(PropertyLink {
                source: row.doc.clone(),
                page,
            });
        }
    }
    Ok(found)
}

/// Com'è andata la riscrittura dei link di proprietà.
#[derive(Default)]
pub(crate) struct Relinked {
    /// Quanti link sono stati riscritti davvero: uno per ogni valore cambiato.
    pub(crate) links: usize,
    /// Le note scritte, col posto che hanno adesso; anche quelle in cui
    /// qualche link è rimasto indietro.
    pub(crate) written: BTreeSet<DocId>,
    /// Le note con almeno un link rimasto col nome vecchio, ognuna una volta
    /// sola e col suo motivo.
    pub(crate) failures: Vec<Failure>,
}

/// Riscrive, dopo le rinomine `moved` (da → a), i link raccolti prima da
/// [`property_links_to`]. Una nota con un link che non si può scrivere scrive
/// comunque gli altri.
pub(crate) fn rewrite_property_links(
    host: &mut dyn HostApi,
    found: &BTreeMap<DocId, Vec<PropertyLink>>,
    moved: &[(DocId, DocId)],
) -> Relinked {
    // Una sorgente spostata anche lei (la nota stessa, una cartella intera)
    // si scrive al suo posto nuovo.
    let now: BTreeMap<&DocId, &DocId> = moved.iter().map(|(from, to)| (from, to)).collect();
    let mut per_source: BTreeMap<DocId, BTreeMap<String, String>> = BTreeMap::new();
    let mut unwritable: BTreeMap<DocId, PluginError> = BTreeMap::new();
    let mut done = Relinked::default();
    for (from, to) in moved {
        let Some(links) = found.get(from) else {
            continue;
        };
        for link in links {
            let source = now.get(&link.source).map_or(&link.source, |to| *to).clone();
            match replacement(&*host, &link.page, from, to, &source) {
                Ok(Some(next)) => {
                    per_source
                        .entry(source)
                        .or_default()
                        .insert(link.page.clone(), next);
                }
                Ok(None) => {}
                Err(error) => {
                    unwritable.entry(source).or_insert(error);
                }
            }
        }
    }
    // Una nota col suo motivo, uno solo: i link che si possono scrivere si
    // scrivono comunque, e chi resta indietro non trattiene gli altri.
    for (source, pages) in per_source {
        match rewrite_note(host, &source, &pages) {
            Ok((count, left)) => {
                done.links += count;
                if count > 0 {
                    done.written.insert(source.clone());
                }
                if let Some(error) = left {
                    unwritable.entry(source).or_insert(error);
                }
            }
            Err(error) => {
                unwritable.insert(source, error);
            }
        }
    }
    done.failures = unwritable
        .into_iter()
        .map(|(source, error)| Failure::of(source, error))
        .collect();
    done
}

/// Riscrive in `source` i link di proprietà di `pages` (pagina vecchia →
/// nuova). Torna quanti ne ha scritti e, se qualcuno è rimasto col nome
/// vecchio, perché: è cambiato, o sta lì in una forma che non si riscrive.
/// Un errore: non si è scritto niente.
fn rewrite_note(
    host: &mut dyn HostApi,
    source: &DocId,
    pages: &BTreeMap<String, String>,
) -> Result<(usize, Option<PluginError>), PluginError> {
    // Le pagine dei link delle proprietà come li conta l'indice, in ordine: una
    // riscrittura cambia le pagine e non quanti sono, quindi quelle di prima e
    // quelle di dopo si confrontano una per una.
    let written = |host: &dyn HostApi| -> Option<Vec<Option<String>>> {
        let model = host.read_model(source).ok()?;
        let links = property_links(&model.frontmatter).into_iter();
        Some(
            links
                .map(|(_, target)| match target {
                    LinkTarget::Wiki { page, .. } => Some(page),
                    _ => None,
                })
                .collect(),
        )
    };
    let revision = host.document_revision(source)?;
    let text = host.read_document(source)?;
    let before = written(&*host).unwrap_or_default();
    let edits = frontmatter_link_edits(&text, pages);
    let missing = pages
        .keys()
        .any(|wanted| edits.iter().all(|(page, _)| page != wanted));
    let count = edits.len();
    let mut after = None;
    if count > 0 {
        let edits = edits.into_iter().map(|(_, edit)| edit).collect();
        host.apply_edit(source, EditRequest::new(revision, edits))?;
        after = written(&*host);
    }
    let after = after.as_ref().unwrap_or(&before);
    let behind = before.len() != after.len()
        || before.iter().zip(after).any(|(old, now)| {
            let next = old.as_ref().and_then(|page| pages.get(page));
            next.is_some() && next != now.as_ref()
        });
    let reason = |key: &str| {
        PluginError::Conflict(Text::message(key, vec![Arg::text("doc", source.as_str())]))
    };
    let left = if behind {
        Some(reason(E_RELINK_FORM))
    } else if missing {
        Some(reason(E_RELINK_CHANGED))
    } else {
        None
    };
    Ok((count, left))
}

/// Le note che i link raccolti toccherebbero, per il piano di una prova a
/// vuoto.
pub(crate) fn property_link_sources(found: &BTreeMap<DocId, Vec<PropertyLink>>) -> Vec<DocId> {
    let sources: BTreeSet<&DocId> = found.values().flatten().map(|link| &link.source).collect();
    sources.into_iter().cloned().collect()
}
