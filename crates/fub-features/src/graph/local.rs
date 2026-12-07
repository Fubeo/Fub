//! La vista `graph.local` nella barra destra (`fub:graph-local`, T13).

use std::collections::BTreeSet;

use fub_abi::query::{QueryExpr, QueryPredicate};
use fub_abi::text::Text;
use fub_abi::traits::{HostApi, LinkDirection, ReadApi};
use fub_abi::ui::{UiAction, UiKind, UiNode, ViewUpdate};
use fub_abi::PluginError;
use serde_json::json;

use super::{
    groups_for, neighbors, save_depth, save_direction, LocalSelection, DEPTH, DEPTH_ACTION,
    DIRECTION, DIRECTION_ACTION, DOC, GRAPH_LOCAL_NS, GROUPS, GROUP_FOLDER, LOCAL_FALLBACK,
    LOCAL_NO_DOC, NODES, OPEN, SEED,
};

const TOTAL: &str = "total";
const VIA: &str = "via";
const FW: &str = "fw";
const BW: &str = "bw";
const LOCAL_LIMIT: usize = 150;

pub(super) fn local_tree(host: &dyn ReadApi) -> Result<UiNode, PluginError> {
    let Some(seed) = host.active_context().and_then(|c| c.doc) else {
        return Ok(UiNode::empty_state(Text::key(LOCAL_NO_DOC)));
    };
    let selection = LocalSelection::of(host)?;
    let raw = neighbors(
        host,
        QueryExpr::of(QueryPredicate::Docs {
            docs: vec![seed.clone()],
        }),
        selection.direction,
        selection.depth,
    )?;

    // Solo documenti: gli allegati sono foglie nella visita del kernel e qui non entrano.
    let docs_only: Vec<_> = raw
        .into_iter()
        .filter(|n| host.format_of(&n.doc).is_some())
        .collect();
    let total = docs_only.len();

    // Taglio a LOCAL_LIMIT e filtro difensivo in ordine: ogni `via` è il seme o un nodo precedente.
    let mut allowed: BTreeSet<String> = BTreeSet::new();
    allowed.insert(seed.to_string());
    let mut kept = Vec::new();
    for n in docs_only.into_iter().take(LOCAL_LIMIT) {
        if allowed.contains(n.via.as_str()) {
            allowed.insert(n.doc.to_string());
            kept.push(n);
        }
    }

    let mut all_docs = Vec::with_capacity(kept.len() + 1);
    all_docs.push(seed.clone());
    for n in &kept {
        all_docs.push(n.doc.clone());
    }

    let mut pairs: BTreeSet<(String, String)> = BTreeSet::new();
    if !kept.is_empty() {
        let out = neighbors(
            host,
            QueryExpr::of(QueryPredicate::Docs {
                docs: all_docs.clone(),
            }),
            LinkDirection::Outbound,
            1,
        )?;
        for edge in out {
            pairs.insert((edge.via.to_string(), edge.doc.to_string()));
        }
    }

    let nodes: Vec<_> = kept
        .iter()
        .map(|n| {
            let via = n.via.to_string();
            let doc = n.doc.to_string();
            let fw = pairs.contains(&(via.clone(), doc.clone()));
            let bw = pairs.contains(&(doc.clone(), via.clone()));
            json!({
                DOC: doc,
                DEPTH: n.depth,
                VIA: via,
                FW: fw,
                BW: bw,
            })
        })
        .collect();

    let all_doc_names: Vec<String> = all_docs.iter().map(ToString::to_string).collect();
    let groups = groups_for(host, &all_doc_names, GROUP_FOLDER)?;

    let direction = match selection.direction {
        LinkDirection::Outbound => "outbound",
        LinkDirection::Inbound => "inbound",
        LinkDirection::Both => "both",
    };

    let payload = json!({
        SEED: seed.as_str(),
        DEPTH: selection.depth,
        DIRECTION: direction,
        TOTAL: total,
        NODES: nodes,
        GROUPS: groups,
    });

    Ok(UiNode::new(UiKind::Custom {
        ns: GRAPH_LOCAL_NS.to_string(),
        payload,
        fallback: vec![UiNode::empty_state(Text::key(LOCAL_FALLBACK))],
    }))
}

pub(super) fn local_action(
    action: UiAction,
    host: &mut dyn HostApi,
) -> Result<ViewUpdate, PluginError> {
    match action.action.0.as_str() {
        OPEN => match action.payload.get(DOC).and_then(|v| v.as_str()) {
            Some(doc) => Ok(ViewUpdate::Navigate {
                doc_id: doc.to_string(),
            }),
            None => Ok(ViewUpdate::None),
        },
        DEPTH_ACTION => {
            if save_depth(host, &action.payload)? {
                Ok(ViewUpdate::Replace {
                    root: local_tree(host)?,
                })
            } else {
                Ok(ViewUpdate::None)
            }
        }
        DIRECTION_ACTION => {
            if save_direction(host, &action.payload)? {
                Ok(ViewUpdate::Replace {
                    root: local_tree(host)?,
                })
            } else {
                Ok(ViewUpdate::None)
            }
        }
        _ => Ok(ViewUpdate::None),
    }
}
