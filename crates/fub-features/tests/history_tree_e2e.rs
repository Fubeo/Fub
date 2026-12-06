#![cfg(feature = "versioning")]
//! Contratto end-to-end del nodo Custom `fub:history-tree` (T5) e fixture
//! condivisa con `apps/client/src/host/contract-history.test.ts`.

use std::path::PathBuf;

use fub_abi::command::InvokeMode;
use fub_abi::model::DocId;
use fub_abi::session::ViewContext;
use fub_abi::traits::{CommandProvider, VaultRead, ViewInstance, ViewProvider, ViewStateWrite};
use fub_abi::ui::{UiAction, UiKind};
use fub_features::versioning::{
    HistoryView, VersioningCommands, HISTORY_TREE_NS, HISTORY_VIEW, VERSION_RESTORE,
};
use fub_features::VersionStore;
use fub_sdk::testing::MemoryHost;
use serde_json::Value;

fn fixture_path() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../apps/client/src/__fixtures__/history-tree.json")
}

fn instance() -> ViewInstance {
    ViewInstance {
        view: HISTORY_VIEW.into(),
        instance: "history:test".into(),
        params: Value::Null,
    }
}

fn extract_payload(node: &fub_abi::ui::UiNode) -> Value {
    let UiKind::Custom {
        ns,
        payload,
        fallback,
    } = &node.kind
    else {
        panic!(
            "atteso nodo Custom {HISTORY_TREE_NS}, ottenuto {:?}",
            node.kind
        );
    };
    assert_eq!(ns, HISTORY_TREE_NS);
    assert!(
        !fallback.is_empty(),
        "il nodo Custom deve portare la vista classica come fallback"
    );
    payload.clone()
}

fn build_samples() -> Vec<Value> {
    let doc = DocId::new("Ricette/Pane.md");
    let mut host = MemoryHost::new()
        .with_instance("history:test")
        .with_document(doc.as_str(), "farina acqua sale lievito madre");
    host.set_context(Some(ViewContext::new("main").with_doc(Some(doc.clone()))));
    let store = VersionStore::open(&mut host).unwrap();

    let v1 = store
        .snapshot(&doc, b"farina acqua sale", &mut host)
        .unwrap()
        .unwrap();
    host.advance(60_000);
    let _v2 = store
        .snapshot(&doc, b"farina acqua sale olio", &mut host)
        .unwrap()
        .unwrap();
    host.advance(60_000);
    // Ramo alternativo da v1.
    store.move_head(&doc, v1.ts, &mut host).unwrap();
    let v3 = store
        .snapshot(&doc, b"farina acqua sale lievito madre", &mut host)
        .unwrap()
        .unwrap();
    host.advance(60_000);
    let _kept = store
        .keep(&doc, b"farina integrale acqua", "Testo scartato", &mut host)
        .unwrap();

    let mut view = HistoryView::default();
    let inst = instance();

    // Campione 1: albero con ramo, testo conservato, anteprima in confronto.
    view.on_action(
        &inst,
        UiAction::new("compare")
            .with_payload(serde_json::json!({ "doc": doc.as_str(), "ts": v1.ts })),
        &mut host,
    )
    .unwrap();
    let sample_compare = extract_payload(&view.render_view(&inst, &host).unwrap());
    assert_eq!(sample_compare["head"], v3.ts);
    assert_eq!(sample_compare["preview"]["kind"], "text");
    assert_eq!(sample_compare["preview"]["compare"], true);
    assert!(sample_compare["preview"]["current"].is_string());
    assert!(sample_compare["preview"]["added"].is_u64());

    // Campione 2: dopo ripristino -> `undo` presente, nessuna anteprima.
    let cmds = VersioningCommands::over(store.clone());
    let outcome = cmds
        .invoke(
            VERSION_RESTORE,
            serde_json::json!({ "doc": doc.as_str(), "ts": v1.ts }),
            InvokeMode::Apply,
            &mut host,
        )
        .unwrap();
    host.set_view_state("preview", None).unwrap();
    host.set_view_state("compare", None).unwrap();
    let revision = host.document_revision(&doc).unwrap().0;
    host.set_view_state(
        "restore_undo",
        Some(serde_json::json!({
            "doc": doc.as_str(),
            "ts": v1.ts,
            "revision": revision,
            "undo": outcome.undo.expect("ripristino annullabile"),
        })),
    )
    .unwrap();
    let sample_undo = extract_payload(&view.render_view(&inst, &host).unwrap());
    assert_eq!(sample_undo["head"], v1.ts);
    assert!(sample_undo.get("preview").is_none());
    assert_eq!(sample_undo["undo"]["ts"], v1.ts);

    // Campione 3: file binario in anteprima -> `kind: "binary"`, niente `text`/`toggle`/`copy`.
    let bin = DocId::new("Allegati/logo.bin");
    let mut bin_host = MemoryHost::new()
        .with_instance("history:test")
        .with_document(bin.as_str(), "placeholder");
    bin_host.set_context(Some(ViewContext::new("main").with_doc(Some(bin.clone()))));
    let bin_store = VersionStore::open(&mut bin_host).unwrap();
    let b1 = bin_store
        .snapshot(&bin, &[0xff, 0xfe, 0x00, 0x01], &mut bin_host)
        .unwrap()
        .unwrap();
    bin_host.advance(1_000);
    let _b2 = bin_store
        .snapshot(&bin, &[0xff, 0xfe, 0x00, 0x02], &mut bin_host)
        .unwrap()
        .unwrap();
    let mut bin_view = HistoryView::default();
    bin_view
        .on_action(
            &inst,
            UiAction::new("preview")
                .with_payload(serde_json::json!({ "doc": bin.as_str(), "ts": b1.ts })),
            &mut bin_host,
        )
        .unwrap();
    let sample_binary = extract_payload(&bin_view.render_view(&inst, &bin_host).unwrap());
    assert_eq!(sample_binary["preview"]["kind"], "binary");
    assert!(sample_binary["preview"].get("text").is_none());
    assert!(sample_binary["preview"].get("toggle").is_none());
    assert!(sample_binary["preview"].get("copy").is_none());

    vec![sample_compare, sample_undo, sample_binary]
}

#[test]
fn history_tree_fixture_is_in_sync() {
    let samples = build_samples();
    let rendered = format!(
        "{}\n",
        serde_json::to_string_pretty(&samples).expect("serializzazione fixture")
    );
    let path = fixture_path();
    if std::env::var_os("UPDATE_MIRROR").is_some() {
        std::fs::write(&path, &rendered).expect("scrittura fixture history-tree.json");
        return;
    }
    let committed = std::fs::read_to_string(&path).unwrap_or_else(|e| {
        panic!(
            "fixture mancante ({path:?}): {e}. Rigenerala con UPDATE_MIRROR=1 cargo test -p fub-features --test history_tree_e2e"
        )
    });
    assert_eq!(
        committed, rendered,
        "history-tree.json fuori sincronia: rigenerala con UPDATE_MIRROR=1 cargo test -p fub-features --test history_tree_e2e"
    );
}

#[test]
fn legacy_schema_v1_computes_deltas_in_memory_without_rewriting_meta() {
    use fub_abi::edit::Fnv1a;
    use fub_abi::traits::{DataRead, DataWrite};

    let doc = DocId::new("Vecchia/Nota.md");
    let mut host = MemoryHost::new()
        .with_instance("history:legacy")
        .with_document(doc.as_str(), "pane olio sale");
    host.set_context(Some(ViewContext::new("main").with_doc(Some(doc.clone()))));

    let dir = "legacy-dir-t11";
    let b1 = b"pane burro";
    let b2 = b"pane olio sale";
    host.data_write(&format!("{dir}/1000.md"), b1).unwrap();
    host.data_write(&format!("{dir}/2000.md"), b2).unwrap();

    let meta_path = format!("{dir}/meta.json");
    let legacy_meta = serde_json::to_vec(&serde_json::json!({
        "doc_id": doc.as_str(),
        "deleted_at": null,
        "versions": [
            { "ts": 1000, "hash": Fnv1a::hash(b1).to_string(), "size": b1.len() },
            { "ts": 2000, "hash": Fnv1a::hash(b2).to_string(), "size": b2.len() }
        ]
    }))
    .unwrap();
    host.data_write(&meta_path, &legacy_meta).unwrap();

    // `open` ricostruisce l'indice 2 dai `meta.json` senza riscrivere `meta.json`.
    let _store = VersionStore::open(&mut host).unwrap();
    let view = HistoryView::default();
    let inst = ViewInstance {
        view: HISTORY_VIEW.into(),
        instance: "history:legacy".into(),
        params: Value::Null,
    };
    let payload = extract_payload(&view.render_view(&inst, &host).unwrap());
    let rows = payload["versions"].as_array().unwrap();
    assert_eq!(rows.len(), 2);
    // Ordine più recente prima: 2000 (+2 -1 rispetto a "pane burro"), poi 1000 (+2 -0 radice).
    assert_eq!(rows[0]["ts"], 2000);
    assert_eq!(rows[0]["add"], 2);
    assert_eq!(rows[0]["del"], 1);
    assert_eq!(rows[1]["ts"], 1000);
    assert_eq!(rows[1]["add"], 2);
    assert_eq!(rows[1]["del"], 0);

    // `meta.json` sul disco deve essere rimasto byte-per-byte identico.
    let meta_after = host.data_read(&meta_path).unwrap().unwrap();
    assert_eq!(meta_after, legacy_meta);
}
