//! Payload strutturato per l'albero della cronologia (`fub:history-tree`, T5).
//!
//! La shell che conosce [`HISTORY_TREE_NS`] disegna l'albero grafico e la banda
//! di anteprima/confronto direttamente da questo payload, senza interpretare
//! testo o costruire payload di `ActionRef`; ogni gesto è un [`ActionRef`] già
//! pronto. Una shell che non conosce il namespace disegna il `fallback`, che è
//! la vista dichiarativa classica di `view.rs`.

use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};

use super::*;

/// Namespace del nodo [`UiKind::Custom`] che porta i dati dell'albero cronologia.
pub const HISTORY_TREE_NS: &str = "fub:history-tree";

/// Soglia oltre la quale l'anteprima / confronto non carica il testo (4 MiB).
pub(super) const PREVIEW_MAX_BYTES: usize = 4 * 1024 * 1024;

/// Budget massimo di delta calcolati al volo per singolo disegno (D4, T11).
const RETROACTIVE_DELTA_BUDGET: usize = 64;

type DeltaCache = Mutex<HashMap<(String, u64), Option<WordDelta>>>;

fn delta_cache() -> &'static DeltaCache {
    static CACHE: OnceLock<DeltaCache> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Calcola al volo in memoria i `WordDelta` mancanti (versioni di schema 1, D4)
/// senza scrivere nulla su disco, fino a `budget_per_render` versioni per disegno.
pub(super) fn compute_retroactive_deltas(
    dir: &str,
    doc: &DocId,
    versions: &[VersionRef],
    cache: &DeltaCache,
    host: &dyn ReadApi,
    budget_per_render: usize,
) -> HashMap<u64, Option<WordDelta>> {
    let mut resolved = HashMap::new();
    let mut computed = 0usize;
    for v in versions {
        if v.delta.is_some() {
            continue;
        }
        let key = (dir.to_string(), v.ts);
        if let Some(&cached) = cache.lock().expect("delta cache").get(&key) {
            resolved.insert(v.ts, cached);
            continue;
        }
        if computed >= budget_per_render {
            break;
        }
        computed += 1;
        let computed_delta = if v.size as usize > store::DELTA_MAX_BYTES {
            None
        } else {
            let v_path = blob(dir, &snapshot_name(v.ts, doc.as_str()));
            host.data_read(&v_path)
                .ok()
                .flatten()
                .and_then(|bytes| compute_delta(dir, doc, v.parent, &bytes, host))
        };
        cache
            .lock()
            .expect("delta cache")
            .insert(key, computed_delta);
        resolved.insert(v.ts, computed_delta);
    }
    resolved
}

#[derive(Serialize)]
struct HistoryTreePayload {
    doc: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    head: Option<u64>,
    versions: Vec<HistoryRowPayload>,
    #[serde(skip_serializing_if = "Option::is_none")]
    preview: Option<HistoryPreviewPayload>,
    #[serde(skip_serializing_if = "Option::is_none")]
    undo: Option<HistoryUndoPayload>,
}

#[derive(Serialize)]
struct HistoryRowPayload {
    ts: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    parent: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    note: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    add: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    del: Option<u32>,
    open: ActionRef,
    #[serde(skip_serializing_if = "Option::is_none")]
    restore: Option<ActionRef>,
}

#[derive(Serialize)]
pub(super) struct HistoryPreviewPayload {
    ts: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    note: Option<String>,
    kind: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    current: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    words: Option<u32>,
    compare: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    added: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    removed: Option<u32>,
    close: ActionRef,
    #[serde(skip_serializing_if = "Option::is_none")]
    toggle: Option<ActionRef>,
    restore: ActionRef,
    #[serde(skip_serializing_if = "Option::is_none")]
    copy: Option<ActionRef>,
}

#[derive(Serialize)]
struct HistoryUndoPayload {
    ts: u64,
    action: ActionRef,
}

fn doc_ts(doc: &DocId, ts: u64) -> serde_json::Value {
    serde_json::json!({ DOC: doc.as_str(), TS: ts })
}

/// L'anteprima di una versione. Un errore è di chi non si è letto, la versione
/// o la nota attuale: una versione che si legge ma non si può mostrare lo dice
/// in `kind`.
pub(super) fn build_preview(
    doc: &DocId,
    entry: &DocVersions,
    version: &VersionRef,
    compare: bool,
    host: &dyn ReadApi,
) -> Result<HistoryPreviewPayload, PluginError> {
    // Ciò che resta quando il testo non si mostra: chiudere e ripristinare.
    let without_text = |kind: &'static str| HistoryPreviewPayload {
        ts: version.ts,
        note: version.note.clone(),
        kind,
        text: None,
        current: None,
        words: None,
        compare,
        added: None,
        removed: None,
        close: ActionRef::with(A_CLOSE_PREVIEW, serde_json::json!({ DOC: doc.as_str() })),
        toggle: None,
        restore: ActionRef::with(A_RESTORE_NOW, doc_ts(doc, version.ts)),
        copy: None,
    };

    if version.size as usize > PREVIEW_MAX_BYTES {
        return Ok(without_text("too_large"));
    }
    // I byte sono lunghi quanto `version.size`, o la lettura li rifiuta.
    let bytes = version_source_doc(entry, doc, version.ts, host)?;
    let Ok(text) = String::from_utf8(bytes) else {
        return Ok(without_text("binary"));
    };
    let gesture = |action: &str| Some(ActionRef::with(action, doc_ts(doc, version.ts)));

    let (current, added, removed) = if compare {
        // Qui il testo della versione c'è, ed è solo il confronto a mancare:
        // restano la strada per tornarci e la copia.
        let without_comparison = |kind| HistoryPreviewPayload {
            toggle: gesture(A_SHOW_TEXT),
            copy: gesture(A_COPY),
            ..without_text(kind)
        };
        // La dimensione si chiede prima: una nota enorme non si legge per
        // scoprire che non si confronta.
        if size_of(doc, None, host)?.is_some_and(|size| size > PREVIEW_MAX_BYTES as u64) {
            return Ok(without_comparison("too_large"));
        }
        let cur_bytes = host.read_document_bytes(doc)?;
        if cur_bytes.len() > PREVIEW_MAX_BYTES {
            return Ok(without_comparison("too_large"));
        }
        let Ok(cur_text) = String::from_utf8(cur_bytes) else {
            return Ok(without_comparison("binary"));
        };
        let (add, del) = crate::words::word_delta(&text, &cur_text);
        (Some(cur_text), Some(add), Some(del))
    } else {
        (None, None, None)
    };

    let words = crate::words::count_words(&text).min(u32::MAX as usize) as u32;
    Ok(HistoryPreviewPayload {
        text: Some(text),
        current,
        words: Some(words),
        added,
        removed,
        toggle: gesture(if compare { A_SHOW_TEXT } else { A_COMPARE }),
        copy: gesture(A_COPY),
        ..without_text("text")
    })
}

/// Costruisce il nodo [`UiKind::Custom`] (`fub:history-tree`) con la vista
/// classica come `fallback`, quando c'è un documento attivo con versioni.
pub(super) fn custom_tree_node(
    doc: &DocId,
    entry: &DocVersions,
    versions: &[VersionRef],
    previewed: Option<u64>,
    undo_ts: Option<u64>,
    fallback: UiNode,
    host: &dyn ReadApi,
) -> Result<UiNode, PluginError> {
    let head = entry.head_ref().map(|v| v.ts);
    let retroactive = compute_retroactive_deltas(
        &entry.dir,
        doc,
        versions,
        delta_cache(),
        host,
        RETROACTIVE_DELTA_BUDGET,
    );
    let rows: Vec<HistoryRowPayload> = versions
        .iter()
        .map(|v| {
            let delta = v
                .delta
                .or_else(|| retroactive.get(&v.ts).copied().flatten());
            HistoryRowPayload {
                ts: v.ts,
                parent: v.parent,
                note: v.note.clone(),
                add: delta.map(|d| d.add),
                del: delta.map(|d| d.del),
                open: ActionRef::with(A_PREVIEW, doc_ts(doc, v.ts)),
                restore: (Some(v.ts) != head)
                    .then(|| ActionRef::with(A_RESTORE_NOW, doc_ts(doc, v.ts))),
            }
        })
        .collect();

    // `preview` c'è solo quando l'anteprima aperta esiste e non è la testa.
    let preview = if let Some(ts) = previewed.filter(|&ts| Some(ts) != head) {
        if let Some(version) = versions.iter().find(|v| v.ts == ts) {
            let compare = host
                .view_state(COMPARE_STATE)?
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            // Una versione che si è rotta mentre era aperta toglie l'anteprima,
            // non il pannello: la lista e le versioni sane restano. Chi sceglie
            // di nuovo la riga legge il perché.
            build_preview(doc, entry, version, compare, host)
                .inspect_err(|error| {
                    tracing::warn!(
                        target: "fub.versioning",
                        "l'anteprima della versione {ts} di {doc} non si legge: {error}"
                    );
                })
                .ok()
        } else {
            None
        }
    } else {
        None
    };

    let undo = undo_ts.map(|ts| HistoryUndoPayload {
        ts,
        action: ActionRef::with(A_UNDO_RESTORE, serde_json::json!({ DOC: doc.as_str() })),
    });

    let payload = serde_json::to_value(HistoryTreePayload {
        doc: doc.to_string(),
        head,
        versions: rows,
        preview,
        undo,
    })
    .map_err(|e| PluginError::Internal(e.to_string().into()))?;

    Ok(UiNode::new(UiKind::Custom {
        ns: HISTORY_TREE_NS.to_string(),
        payload,
        fallback: vec![fallback],
    }))
}
