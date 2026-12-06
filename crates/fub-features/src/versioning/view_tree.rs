//! Payload strutturato per l'albero della cronologia (`fub:history-tree`, T5).
//!
//! La shell che conosce [`HISTORY_TREE_NS`] disegna l'albero grafico e la banda
//! di anteprima/confronto direttamente da questo payload, senza interpretare
//! testo o costruire payload di `ActionRef`; ogni gesto è un [`ActionRef`] già
//! pronto. Una shell che non conosce il namespace disegna il `fallback`, che è
//! la vista dichiarativa classica di `view.rs`.

use super::*;

/// Namespace del nodo [`UiKind::Custom`] che porta i dati dell'albero cronologia.
pub const HISTORY_TREE_NS: &str = "fub:history-tree";

/// Soglia oltre la quale l'anteprima / confronto non carica il testo (4 MiB).
pub(super) const PREVIEW_MAX_BYTES: usize = 4 * 1024 * 1024;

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
struct HistoryPreviewPayload {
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

fn build_preview(
    doc: &DocId,
    entry: &DocVersions,
    version: &VersionRef,
    compare: bool,
    host: &dyn ReadApi,
) -> Result<HistoryPreviewPayload, PluginError> {
    let close = ActionRef::with(A_CLOSE_PREVIEW, serde_json::json!({ DOC: doc.as_str() }));
    let restore = ActionRef::with(A_RESTORE_NOW, doc_ts(doc, version.ts));

    let too_large_version = version.size as usize > PREVIEW_MAX_BYTES;
    if too_large_version {
        return Ok(HistoryPreviewPayload {
            ts: version.ts,
            note: version.note.clone(),
            kind: "too_large",
            text: None,
            current: None,
            words: None,
            compare,
            added: None,
            removed: None,
            close,
            toggle: None,
            restore,
            copy: None,
        });
    }

    let bytes = version_source_doc(entry, doc, version.ts, host)?;
    if bytes.len() > PREVIEW_MAX_BYTES {
        return Ok(HistoryPreviewPayload {
            ts: version.ts,
            note: version.note.clone(),
            kind: "too_large",
            text: None,
            current: None,
            words: None,
            compare,
            added: None,
            removed: None,
            close,
            toggle: None,
            restore,
            copy: None,
        });
    }

    let Ok(text) = String::from_utf8(bytes) else {
        return Ok(HistoryPreviewPayload {
            ts: version.ts,
            note: version.note.clone(),
            kind: "binary",
            text: None,
            current: None,
            words: None,
            compare,
            added: None,
            removed: None,
            close,
            toggle: None,
            restore,
            copy: None,
        });
    };

    let (current, added, removed) = if compare {
        let cur_bytes = host.read_document_bytes(doc)?;
        if cur_bytes.len() > PREVIEW_MAX_BYTES {
            return Ok(HistoryPreviewPayload {
                ts: version.ts,
                note: version.note.clone(),
                kind: "too_large",
                text: None,
                current: None,
                words: None,
                compare,
                added: None,
                removed: None,
                close,
                toggle: None,
                restore,
                copy: None,
            });
        }
        let Ok(cur_text) = String::from_utf8(cur_bytes) else {
            return Ok(HistoryPreviewPayload {
                ts: version.ts,
                note: version.note.clone(),
                kind: "binary",
                text: None,
                current: None,
                words: None,
                compare,
                added: None,
                removed: None,
                close,
                toggle: None,
                restore,
                copy: None,
            });
        };
        let (add, del) = crate::words::word_delta(&text, &cur_text);
        (Some(cur_text), Some(add), Some(del))
    } else {
        (None, None, None)
    };

    let words = crate::words::count_words(&text).min(u32::MAX as usize) as u32;
    let toggle_action = if compare { A_SHOW_TEXT } else { A_COMPARE };
    Ok(HistoryPreviewPayload {
        ts: version.ts,
        note: version.note.clone(),
        kind: "text",
        text: Some(text),
        current,
        words: Some(words),
        compare,
        added,
        removed,
        close,
        toggle: Some(ActionRef::with(toggle_action, doc_ts(doc, version.ts))),
        restore,
        copy: Some(ActionRef::with(A_COPY, doc_ts(doc, version.ts))),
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
    let rows: Vec<HistoryRowPayload> = versions
        .iter()
        .map(|v| HistoryRowPayload {
            ts: v.ts,
            parent: v.parent,
            note: v.note.clone(),
            add: v.delta.map(|d| d.add),
            del: v.delta.map(|d| d.del),
            open: ActionRef::with(A_PREVIEW, doc_ts(doc, v.ts)),
            restore: (Some(v.ts) != head)
                .then(|| ActionRef::with(A_RESTORE_NOW, doc_ts(doc, v.ts))),
        })
        .collect();

    // `preview` c'è solo quando l'anteprima aperta esiste e non è la testa.
    let preview = if let Some(ts) = previewed.filter(|&ts| Some(ts) != head) {
        if let Some(version) = versions.iter().find(|v| v.ts == ts) {
            let compare = host
                .view_state(COMPARE_STATE)?
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            Some(build_preview(doc, entry, version, compare, host)?)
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
