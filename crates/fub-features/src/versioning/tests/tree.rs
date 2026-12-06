//! Test dell'albero delle versioni: `parent`, `head`, rami, `keep` che non
//! sposta la testa, migrazione dallo schema 1 e ricostruzione.

use super::*;

#[test]
fn linear_chain_sets_parent_and_moves_head() {
    let mut host = MemoryHost::new();
    let store = VersionStore::open(&mut host).unwrap();
    let doc = id("a.md");

    let v1 = store.snapshot(&doc, b"prima", &mut host).unwrap().unwrap();
    host.advance(1_000);
    let v2 = store
        .snapshot(&doc, b"seconda", &mut host)
        .unwrap()
        .unwrap();
    host.advance(1_000);
    let v3 = store.snapshot(&doc, b"terza", &mut host).unwrap().unwrap();

    assert_eq!(v1.parent, None);
    assert_eq!(v2.parent, Some(v1.ts));
    assert_eq!(v3.parent, Some(v2.ts));
    assert_eq!(store.head(&doc), Some(v3.ts));
}

#[test]
fn matching_an_earlier_version_moves_head_without_duplicating() {
    let mut host = MemoryHost::new();
    let store = VersionStore::open(&mut host).unwrap();
    let doc = id("a.md");

    let v1 = store.snapshot(&doc, b"uno", &mut host).unwrap().unwrap();
    host.advance(1_000);
    let v2 = store.snapshot(&doc, b"due", &mut host).unwrap().unwrap();
    host.advance(1_000);
    let v3 = store.snapshot(&doc, b"tre", &mut host).unwrap().unwrap();
    assert_eq!(store.head(&doc), Some(v3.ts));

    // Tornare esattamente ai byte di v1 non crea una quarta versione: sposta `head`.
    host.advance(1_000);
    let back = store.snapshot(&doc, b"uno", &mut host).unwrap();
    assert!(back.is_none());
    assert_eq!(store.list(&doc).len(), 3);
    assert_eq!(store.head(&doc), Some(v1.ts));

    // Una nuova modifica ora si innesta su v1, formando un ramo accanto a v2→v3.
    host.advance(1_000);
    let v4 = store.snapshot(&doc, b"ramo", &mut host).unwrap().unwrap();
    assert_eq!(v4.parent, Some(v1.ts));
    assert_eq!(store.head(&doc), Some(v4.ts));
    assert_eq!(store.list(&doc).len(), 4);
    assert_eq!(v2.parent, Some(v1.ts));
}

#[test]
fn keep_attaches_to_head_without_moving_it() {
    let mut host = MemoryHost::new();
    let store = VersionStore::open(&mut host).unwrap();
    let doc = id("a.md");

    let v1 = store.snapshot(&doc, b"uno", &mut host).unwrap().unwrap();
    host.advance(1_000);
    let kept = store
        .keep(&doc, b"scartato", "bozza", &mut host)
        .unwrap();
    assert_eq!(kept.parent, Some(v1.ts));
    assert_eq!(kept.note.as_deref(), Some("bozza"));
    assert_eq!(store.head(&doc), Some(v1.ts));

    host.advance(1_000);
    let v2 = store.snapshot(&doc, b"due", &mut host).unwrap().unwrap();
    assert_eq!(v2.parent, Some(v1.ts));
    assert_eq!(store.head(&doc), Some(v2.ts));
}

#[test]
fn move_head_updates_pointer_and_persists_across_reopen() {
    let mut host = MemoryHost::new();
    let doc = id("a.md");
    let (v1_ts, v2_ts) = {
        let store = VersionStore::open(&mut host).unwrap();
        let v1 = store.snapshot(&doc, b"uno", &mut host).unwrap().unwrap();
        host.advance(1_000);
        let v2 = store.snapshot(&doc, b"due", &mut host).unwrap().unwrap();
        assert_eq!(store.head(&doc), Some(v2.ts));
        store.move_head(&doc, v1.ts, &mut host).unwrap();
        assert_eq!(store.head(&doc), Some(v1.ts));
        // Un ts inesistente dà errore e non cambia la testa.
        assert!(store.move_head(&doc, 999_999, &mut host).is_err());
        assert_eq!(store.head(&doc), Some(v1.ts));
        (v1.ts, v2.ts)
    };

    let reopened = VersionStore::open(&mut host).unwrap();
    assert_eq!(reopened.head(&doc), Some(v1_ts));
    assert_eq!(reopened.list(&doc).len(), 2);
    assert_eq!(reopened.list(&doc)[0].ts, v2_ts);
}

#[test]
fn schema_v1_migrates_to_linear_parents_and_latest_non_kept_head() {
    let mut host = MemoryHost::new();
    let doc = id("a.md");
    let dir = fresh_dir(&doc, &mut host).unwrap();

    let b1 = b"uno";
    let b2 = b"scartato";
    let b3 = b"due";
    let h1 = Fnv1a::hash(b1).to_string();
    let h2 = Fnv1a::hash(b2).to_string();
    let h3 = Fnv1a::hash(b3).to_string();
    host.data_write(&format!("{dir}/1000.md"), b1).unwrap();
    host.data_write(&format!("{dir}/2000.md"), b2).unwrap();
    host.data_write(&format!("{dir}/3000.md"), b3).unwrap();

    // Vecchia meta.json schema 1 (senza `schema`, senza `head`, senza `parent`).
    let legacy_meta = serde_json::json!({
        "doc_id": "a.md",
        "deleted_at": null,
        "versions": [
            { "ts": 1000, "hash": h1, "size": b1.len() },
            { "ts": 2000, "hash": h2, "size": b2.len(), "note": "bozza" },
            { "ts": 3000, "hash": h3, "size": b3.len() }
        ]
    });
    host.data_write(
        &format!("{dir}/{METADATA_FILE}"),
        &serde_json::to_vec(&legacy_meta).unwrap(),
    )
    .unwrap();

    let legacy_index = serde_json::json!({
        "schema_version": 1,
        "docs": {
            "a.md": {
                "dir": dir,
                "deleted_at": null,
                "versions": [
                    { "ts": 1000, "hash": h1, "size": b1.len() },
                    { "ts": 2000, "hash": h2, "size": b2.len(), "note": "bozza" },
                    { "ts": 3000, "hash": h3, "size": b3.len() }
                ]
            }
        }
    });
    host.data_write(INDEX_FILE, &serde_json::to_vec(&legacy_index).unwrap())
        .unwrap();

    let store = VersionStore::open(&mut host).unwrap();
    // La testa è l'ultima non-kept (3000), i parent sono sintetizzati in catena
    // (una versione `kept` si aggancia all'ultima fotografia precedente).
    assert_eq!(store.head(&doc), Some(3000));
    let mut versions = store.list(&doc);
    versions.sort_by_key(|v| v.ts);
    assert_eq!(versions[0].parent, None);
    assert_eq!(versions[1].parent, Some(1000));
    assert_eq!(versions[2].parent, Some(1000));

    // L'indice su disco è stato portato a schema 2.
    let raw = host.data_read(INDEX_FILE).unwrap().unwrap();
    let parsed: serde_json::Value = serde_json::from_slice(&raw).unwrap();
    assert_eq!(parsed["schema_version"], serde_json::json!(2));
}

#[test]
fn rebuild_from_store_preserves_parent_and_head() {
    let mut host = MemoryHost::new();
    let doc = id("a.md");
    let (v1_ts, v3_ts) = {
        let store = VersionStore::open(&mut host).unwrap();
        let v1 = store.snapshot(&doc, b"uno", &mut host).unwrap().unwrap();
        host.advance(1_000);
        let _v2 = store.snapshot(&doc, b"due", &mut host).unwrap().unwrap();
        host.advance(1_000);
        store.move_head(&doc, v1.ts, &mut host).unwrap();
        let v3 = store.snapshot(&doc, b"ramo", &mut host).unwrap().unwrap();
        assert_eq!(v3.parent, Some(v1.ts));
        (v1.ts, v3.ts)
    };

    // Elimina l'indice derivato: `open` deve ricostruire l'albero da `meta.json`.
    host.data_remove(INDEX_FILE).unwrap();
    let rebuilt = VersionStore::open(&mut host).unwrap();
    assert_eq!(rebuilt.head(&doc), Some(v3_ts));
    let v3 = rebuilt
        .list(&doc)
        .into_iter()
        .find(|v| v.ts == v3_ts)
        .unwrap();
    assert_eq!(v3.parent, Some(v1_ts));
}
