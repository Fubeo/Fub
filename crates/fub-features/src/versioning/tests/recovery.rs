//! Test del recupero dopo un overflow di eventi, della prima apertura, dei
//! file binari e del tetto di dimensione.

use super::*;

#[test]
fn the_handler_is_subscribed_to_overflow() {
    // Se non lo fosse, tutto ciò che segue non verrebbe mai chiamato: la
    // riconciliazione esisterebbe e non servirebbe a niente.
    let handler = VersioningHandler::new(VersionStore {
        inner: Arc::new(Mutex::new(Inner {
            docs: BTreeMap::new(),
            batch: false,
            registered: true,
        })),
    });
    assert!(handler.subscribed().contains(EventKind::Overflow));
}

#[test]
fn an_overflow_turns_a_lost_removal_into_a_tombstone() {
    let mut host = MemoryHost::new().with_document("a.md", "contenuto");
    let store = VersionStore::open(&mut host).unwrap();
    store
        .snapshot(&id("a.md"), ("contenuto").as_bytes(), &mut host)
        .unwrap();
    let mut handler = VersioningHandler::new(store.clone());

    // La nota sparisce e il `DocumentRemoved` va perso nel troncamento.
    host.forgets_document("a.md");
    assert!(
        !store.is_deleted(&id("a.md")),
        "senza riconciliazione lo store crede ancora che sia viva"
    );

    host.advance(5_000);
    handler
        .handle(&Notice::of(Event::Overflow { dropped: 7 }), &mut host)
        .unwrap();

    // Senza tombstone la vista "vault al tempo T" mentirebbe: direbbe che
    // quella nota c'era, e non c'era.
    assert!(store.is_deleted(&id("a.md")));
    assert_eq!(
        store.list(&id("a.md")).len(),
        1,
        "cancellare non cancella la storia"
    );
}

#[test]
fn an_overflow_never_moves_the_moment_of_death() {
    let mut host = MemoryHost::new().with_document("a.md", "contenuto");
    let store = VersionStore::open(&mut host).unwrap();
    store
        .snapshot(&id("a.md"), ("contenuto").as_bytes(), &mut host)
        .unwrap();
    host.forgets_document("a.md");
    store.tombstone(&id("a.md"), &mut host).unwrap();
    let dead_to_the = store.inner.lock().unwrap().docs["a.md"].deleted_at;

    host.advance(10 * MS_DAY);
    let mut handler = VersioningHandler::new(store.clone());
    handler
        .handle(&Notice::of(Event::Overflow { dropped: 1 }), &mut host)
        .unwrap();

    // L'istante della morte è un fatto: una riconciliazione che ripassa
    // sulle stesse chiavi non deve riscriverlo, o "vault al tempo T"
    // risponderebbe diversamente a ogni overflow.
    assert_eq!(
        store.inner.lock().unwrap().docs["a.md"].deleted_at,
        dead_to_the
    );
}

#[test]
fn an_overflow_turns_a_lost_rename_into_a_new_history_plus_a_tombstone() {
    let mut host = MemoryHost::new().with_document("vecchia.md", "il corpo");
    let store = VersionStore::open(&mut host).unwrap();
    store
        .snapshot(&id("vecchia.md"), ("il corpo").as_bytes(), &mut host)
        .unwrap();
    let previous_ts = store.list(&id("vecchia.md"))[0].ts;
    let mut handler = VersioningHandler::new(store.clone());

    // Il rename avviene e il `DocumentRenamed` va perso: `rename` non viene
    // mai chiamato, quindi la storia NON migra.
    host.rename_of_hidden("vecchia.md", "nuova.md");
    host.advance(1_000);
    handler
        .handle(&Notice::of(Event::Overflow { dropped: 3 }), &mut host)
        .unwrap();

    // La cronologia si spezza — è il costo dell'evento perso, e non si prova
    // a indovinare i rename dal contenuto — ma niente mente sul presente:
    // il nuovo path ha una storia, il vecchio ha un tombstone, e il
    // contenuto di prima resta leggibile.
    assert!(store.is_deleted(&id("vecchia.md")));
    assert_eq!(
        store.read(&id("vecchia.md"), previous_ts, &host).unwrap(),
        "il corpo"
    );
    let new = store.list(&id("nuova.md"));
    assert_eq!(new.len(), 1, "sul nuovo path nasce una storia");
    assert_eq!(
        store.read(&id("nuova.md"), new[0].ts, &host).unwrap(),
        "il corpo"
    );
}

#[test]
fn an_overflow_recovers_the_snapshot_that_the_lost_event_would_have_taken() {
    let mut host = MemoryHost::new().with_document("a.md", "prima");
    let store = VersionStore::open(&mut host).unwrap();
    store
        .snapshot(&id("a.md"), ("prima").as_bytes(), &mut host)
        .unwrap();
    let mut handler = VersioningHandler::new(store.clone());

    // Il contenuto cambia e il `DocumentChanged` va perso.
    host.write_document(&id("a.md"), "seconda", WriteBase::Dictated)
        .unwrap();
    host.advance(1_000);
    handler
        .handle(&Notice::of(Event::Overflow { dropped: 2 }), &mut host)
        .unwrap();

    let versions = store.list(&id("a.md"));
    assert_eq!(versions.len(), 2, "versioni: {versions:?}");
    assert_eq!(
        store.read(&id("a.md"), versions[0].ts, &host).unwrap(),
        "seconda"
    );
    // E ripassare senza che nulla sia cambiato non gonfia la storia: il
    // dedup per contenuto è ciò che rende sostenibile una riconciliazione
    // che rilegge tutto.
    host.advance(1_000);
    handler
        .handle(&Notice::of(Event::Overflow { dropped: 2 }), &mut host)
        .unwrap();
    assert_eq!(store.list(&id("a.md")).len(), 2);
}

#[test]
fn opening_the_vault_photographs_what_has_no_history_yet() {
    let mut host = MemoryHost::new()
        .with_document("a.md", "com'era")
        .with_document("b.md", "anche questa");
    let store = VersionStore::open(&mut host).unwrap();
    // `b.md` una storia ce l'ha già: non deve guadagnare una versione
    // gemella solo perché il vault è stato riaperto.
    store
        .snapshot(&id("b.md"), ("anche questa").as_bytes(), &mut host)
        .unwrap();

    let handler = VersioningHandler::new(store.clone());
    handler.first_snapshot_of_the_vault(&mut host).unwrap();

    assert_eq!(store.list(&id("a.md")).len(), 1, "mai vista → fotografata");
    assert_eq!(
        store.list(&id("b.md")).len(),
        1,
        "già vista → lasciata stare"
    );
    let ts = store.list(&id("a.md"))[0].ts;
    assert_eq!(store.read(&id("a.md"), ts, &host).unwrap(), "com'era");
}

#[test]
fn the_first_write_photographs_the_original() {
    let mut host = MemoryHost::new().with_document("a.md", "com'era");
    let store = VersionStore::open(&mut host).unwrap();
    let mut handler = VersioningHandler::new(store.clone());

    // Il gancio gira prima della prima scrittura: l'originale entra in
    // storia, e la scrittura che segue aggiunge la sua versione.
    handler
        .photograph_before_write(&mut host, &id("a.md"))
        .unwrap();
    host.write_document(&id("a.md"), "adesso", WriteBase::Dictated)
        .unwrap();
    host.advance(1_000);
    // L'evento della scrittura lo consegna il kernel; qui lo si chiama a
    // mano, come fanno gli altri test di questo modulo.
    handler
        .handle(
            &Notice::of(Event::DocumentChanged {
                id: id("a.md"),
                changes: None,
            }),
            &mut host,
        )
        .unwrap();

    let versions = store.list(&id("a.md"));
    assert_eq!(versions.len(), 2, "versioni: {versions:?}");
    assert_eq!(
        store.read(&id("a.md"), versions[1].ts, &host).unwrap(),
        "com'era",
        "l'originale è in storia"
    );
    assert_eq!(
        store.read(&id("a.md"), versions[0].ts, &host).unwrap(),
        "adesso"
    );

    // Il contenuto già fotografato viene deduplicato, non duplicato.
    handler
        .photograph_before_write(&mut host, &id("a.md"))
        .unwrap();
    host.write_document(&id("a.md"), "poi", WriteBase::Dictated)
        .unwrap();
    host.advance(1_000);
    handler
        .handle(
            &Notice::of(Event::DocumentChanged {
                id: id("a.md"),
                changes: None,
            }),
            &mut host,
        )
        .unwrap();
    assert_eq!(store.list(&id("a.md")).len(), 3);
}

#[test]
fn a_creation_is_not_photographed() {
    let mut host = MemoryHost::new();
    let store = VersionStore::open(&mut host).unwrap();
    let mut handler = VersioningHandler::new(store.clone());

    // La nota non esiste: la scrittura è una creazione, non c'è un
    // originale da salvare, e il gancio risponde `Ok` senza fotografare.
    handler
        .photograph_before_write(&mut host, &id("c.md"))
        .unwrap();
    host.write_document(&id("c.md"), "nuova", WriteBase::Dictated)
        .unwrap();
    host.advance(1_000);
    handler
        .handle(
            &Notice::of(Event::DocumentChanged {
                id: id("c.md"),
                changes: None,
            }),
            &mut host,
        )
        .unwrap();

    let versions = store.list(&id("c.md"));
    assert_eq!(versions.len(), 1, "versioni: {versions:?}");
    assert_eq!(
        store.read(&id("c.md"), versions[0].ts, &host).unwrap(),
        "nuova",
        "la prima versione è il testo nuovo"
    );
}

#[test]
fn binary_history_survives_rebuild_and_restores_exact_bytes() {
    let doc = id("image.png");
    let original = b"\x89PNG\r\n\x1a\n\0\xff";
    let edited = b"\x89PNG\r\n\x1a\n\xff\0";
    let mut host = MemoryHost::new();
    let base = host.write_document_bytes(&doc, original, None).unwrap();
    let store = VersionStore::open(&mut host).unwrap();
    let mut handler = VersioningHandler::new(store.clone());
    handler.photograph_before_write(&mut host, &doc).unwrap();
    host.write_document_bytes(&doc, edited, Some(base)).unwrap();
    host.advance(1_000);
    handler
        .handle(
            &Notice::of(Event::EntryChanged {
                id: doc.clone(),
                kind: EntryKind::Asset,
            }),
            &mut host,
        )
        .unwrap();
    let versions = store.list(&doc);
    assert_eq!(versions.len(), 2);
    let docs = read_index(&host).unwrap();
    let entry = &docs[doc.as_str()];
    assert_eq!(
        version_source_doc(entry, &doc, versions[0].ts, &host).unwrap(),
        edited
    );
    assert_eq!(
        version_source_doc(entry, &doc, versions[1].ts, &host).unwrap(),
        original
    );

    host.data_remove(INDEX_FILE).unwrap();
    host.denies_write(INDEX_FILE);
    let rebuilt = VersionStore::open(&mut host).unwrap();
    assert_eq!(rebuilt.list(&doc), versions);
    VersioningCommands::over(rebuilt)
        .invoke(
            VERSION_RESTORE,
            serde_json::json!({ DOC: doc.as_str(), TS: versions[1].ts }),
            InvokeMode::Apply,
            &mut host,
        )
        .unwrap();
    assert_eq!(
        fub_abi::traits::VaultRead::read_document_bytes(&host, &doc).unwrap(),
        original
    );
}

#[test]
fn a_corrupt_snapshot_cannot_be_read_or_restored() {
    let doc = id("a.md");
    let mut host = MemoryHost::new().with_document(doc.as_str(), "current!");
    let store = VersionStore::open(&mut host).unwrap();
    let version = store
        .snapshot(&doc, b"original", &mut host)
        .unwrap()
        .unwrap();
    let docs = load_index(&host).unwrap().docs;
    let path = blob(
        &docs[doc.as_str()].dir,
        &snapshot_name(version.ts, doc.as_str()),
    );
    host.data_write(&path, b"tampered").unwrap();

    assert!(matches!(
        store.read(&doc, version.ts, &host),
        Err(PluginError::Internal(_))
    ));
    assert!(matches!(
        VersioningCommands::over(store.clone()).invoke(
            VERSION_RESTORE,
            serde_json::json!({ DOC: doc.as_str(), TS: version.ts }),
            InvokeMode::Apply,
            &mut host,
        ),
        Err(PluginError::Internal(_))
    ));
    assert_eq!(
        fub_abi::traits::VaultRead::read_document(&host, &doc).unwrap(),
        "current!"
    );
}

#[test]
fn a_write_preserves_an_unobserved_external_preimage() {
    let doc = id("data.bin");
    let original = b"\0\xfforiginal";
    let external = b"\xfe\0external";
    let next = b"\x80\0saved";
    let mut host = MemoryHost::new();
    let base = host.write_document_bytes(&doc, original, None).unwrap();
    let store = VersionStore::open(&mut host).unwrap();
    store.snapshot(&doc, original, &mut host).unwrap();
    let mut handler = VersioningHandler::new(store.clone());
    let base = host
        .write_document_bytes(&doc, external, Some(base))
        .unwrap();
    handler.photograph_before_write(&mut host, &doc).unwrap();
    host.write_document_bytes(&doc, next, Some(base)).unwrap();
    handler
        .handle(
            &Notice::of(Event::EntryChanged {
                id: doc.clone(),
                kind: EntryKind::Unknown,
            }),
            &mut host,
        )
        .unwrap();
    let versions = store.list(&doc);
    assert_eq!(versions.len(), 3);
    let docs = read_index(&host).unwrap();
    assert_eq!(
        version_source_doc(&docs[doc.as_str()], &doc, versions[1].ts, &host).unwrap(),
        external
    );
}

/// Oltre [`MAX_VERSION_BYTES`] non nasce una versione da nessuna delle
/// strade che fotografano: l'evento, il gancio, la passata dopo un
/// `Overflow`. Accanto, un allegato piccolo si fotografa come sempre.
#[test]
fn a_file_over_the_cap_is_neither_read_nor_copied() {
    let big = id("video.mp4");
    let small = id("foto.png");
    let over = vec![0u8; MAX_VERSION_BYTES as usize + 1];
    let mut host = MemoryHost::new();
    host.write_document_bytes(&big, &over, None).unwrap();
    host.write_document_bytes(&small, b"\x89PNG", None).unwrap();
    let store = VersionStore::open(&mut host).unwrap();
    let mut handler = VersioningHandler::new(store.clone());

    for doc in [&big, &small] {
        handler
            .handle(
                &Notice::of(Event::EntryChanged {
                    id: doc.clone(),
                    kind: EntryKind::Asset,
                }),
                &mut host,
            )
            .unwrap();
    }
    handler.photograph_before_write(&mut host, &big).unwrap();
    handler
        .handle(&Notice::of(Event::Overflow { dropped: 1 }), &mut host)
        .unwrap();

    assert_eq!(
        host.reads_on(big.as_str()),
        (0, 0),
        "oltre il tetto non si apre"
    );
    assert!(store.list(&big).is_empty());
    assert_eq!(store.list(&small).len(), 1);
    assert_eq!(store.snapshot(&big, &over, &mut host).unwrap(), None);
    let stored: usize = host
        .data_list("")
        .unwrap()
        .iter()
        .filter_map(|path| host.data_read(path).unwrap())
        .map(|bytes| bytes.len())
        .sum();
    assert!(stored < 1 << 20, "lo store tiene {stored} byte");
}

/// Il ripristino promette la fotografia di ciò che sostituisce: su una nota
/// cresciuta oltre il tetto non potrebbe mantenerla, quindi rifiuta e la
/// lascia com'è.
#[test]
fn a_restore_does_not_replace_what_it_cannot_photograph() {
    let doc = id("dati.csv");
    let mut host = MemoryHost::new();
    let base = host.write_document_bytes(&doc, b"a,b\n", None).unwrap();
    let store = VersionStore::open(&mut host).unwrap();
    let version = store.snapshot(&doc, b"a,b\n", &mut host).unwrap().unwrap();
    let grown = vec![b'x'; MAX_VERSION_BYTES as usize + 1];
    host.write_document_bytes(&doc, &grown, Some(base)).unwrap();

    let refused = VersioningCommands::over(store.clone()).invoke(
        VERSION_RESTORE,
        serde_json::json!({ DOC: doc.as_str(), TS: version.ts }),
        InvokeMode::Apply,
        &mut host,
    );
    assert!(
        matches!(refused, Err(PluginError::Unserved(_))),
        "{refused:?}"
    );
    assert!(
        fub_abi::traits::VaultRead::read_document_bytes(&host, &doc).unwrap() == grown,
        "la nota attuale resta com'era"
    );
}

/// Il campo «Documento» scritto a mano (#486): «Bilancio» è la sola nota che
/// si chiama così, e il ripristino la trova.
#[test]
fn a_version_of_a_note_written_by_name_is_restored() {
    let doc = id("Conti/Bilancio.md");
    let mut host = MemoryHost::new().with_document(doc.as_str(), "nuovo");
    let store = VersionStore::open(&mut host).unwrap();
    let version = store
        .snapshot(&doc, b"vecchio", &mut host)
        .unwrap()
        .unwrap();
    VersioningCommands::over(store.clone())
        .invoke(
            VERSION_RESTORE,
            serde_json::json!({ DOC: "bilancio", TS: version.ts }),
            InvokeMode::Apply,
            &mut host,
        )
        .expect("il nome nomina la sola nota");
    assert_eq!(
        fub_abi::traits::VaultRead::read_document_bytes(&host, &doc).unwrap(),
        b"vecchio"
    );
}

#[test]
fn restore_moves_head_and_undo_points_to_previous_head() {
    let doc = id("note.md");
    let mut host = MemoryHost::new().with_document(doc.as_str(), "v3");
    let store = VersionStore::open(&mut host).unwrap();
    let v1 = store.snapshot(&doc, b"v1", &mut host).unwrap().unwrap();
    host.advance(1_000);
    let v2 = store.snapshot(&doc, b"v2", &mut host).unwrap().unwrap();
    host.advance(1_000);
    let v3 = store.snapshot(&doc, b"v3", &mut host).unwrap().unwrap();
    assert_eq!(store.head(&doc), Some(v3.ts));

    let cmds = VersioningCommands::over(store.clone());
    let outcome = cmds
        .invoke(
            VERSION_RESTORE,
            serde_json::json!({ DOC: doc.as_str(), TS: v1.ts }),
            InvokeMode::Apply,
            &mut host,
        )
        .unwrap();
    assert_eq!(store.head(&doc), Some(v1.ts), "la testa atterra su v1");
    let undo = outcome.undo.expect("ripristino annullabile");
    let fub_abi::command::UndoStep::Command { args, .. } = &undo.steps[0] else {
        panic!("l'annullamento è un comando");
    };
    assert_eq!(args[TS], v3.ts, "Annulla nomina la testa di prima (v3)");

    // Una modifica successiva si innesta su v1, lasciando v2→v3 come ramo.
    host.advance(1_000);
    let v4 = store
        .snapshot(&doc, b"ramo-nuovo", &mut host)
        .unwrap()
        .unwrap();
    assert_eq!(v4.parent, Some(v1.ts));
    assert_eq!(v2.parent, Some(v1.ts));
    assert_eq!(store.head(&doc), Some(v4.ts));
}

#[test]
fn restore_on_branch_undo_returns_to_branch_head_not_latest_snapshot() {
    let doc = id("note.md");
    let mut host = MemoryHost::new().with_document(doc.as_str(), "ramo-a");
    let store = VersionStore::open(&mut host).unwrap();
    let v1 = store.snapshot(&doc, b"radice", &mut host).unwrap().unwrap();
    host.advance(1_000);
    let v2 = store.snapshot(&doc, b"ramo-a", &mut host).unwrap().unwrap();
    host.advance(1_000);
    store.move_head(&doc, v1.ts, &mut host).unwrap();
    let _v3 = store.snapshot(&doc, b"ramo-b", &mut host).unwrap().unwrap();
    // Torniamo con la testa su v2 (che non è l'ultima fotografia cronologica).
    store.move_head(&doc, v2.ts, &mut host).unwrap();

    let cmds = VersioningCommands::over(store.clone());
    let outcome = cmds
        .invoke(
            VERSION_RESTORE,
            serde_json::json!({ DOC: doc.as_str(), TS: v1.ts }),
            InvokeMode::Apply,
            &mut host,
        )
        .unwrap();
    assert_eq!(store.head(&doc), Some(v1.ts));
    let undo = outcome.undo.expect("ripristino annullabile");
    let fub_abi::command::UndoStep::Command { args, .. } = &undo.steps[0] else {
        panic!("l'annullamento è un comando");
    };
    assert_eq!(
        args[TS], v2.ts,
        "Annulla torna alla testa di prima (v2), non all'ultima fotografia (v3)"
    );
}

/// Il gancio non c'è: è il versioning spento. Il ripristino salva da sé il
/// testo che sostituisce, e l'annulla ci torna.
#[test]
fn a_restore_without_the_hook_keeps_the_text_it_replaces() {
    let doc = id("note.md");
    let mut host = MemoryHost::new().with_document(doc.as_str(), "oggi, mai fotografato");
    let store = VersionStore::open(&mut host).unwrap();
    let old = store.snapshot(&doc, b"ieri", &mut host).unwrap().unwrap();
    host.advance(1_000);

    let cmds = VersioningCommands::over(store.clone());
    let outcome = cmds
        .invoke(
            VERSION_RESTORE,
            serde_json::json!({ DOC: doc.as_str(), TS: old.ts }),
            InvokeMode::Apply,
            &mut host,
        )
        .unwrap();
    let read = |host: &MemoryHost| fub_abi::traits::VaultRead::read_document(host, &doc).unwrap();
    assert_eq!(read(&host), "ieri");
    assert_eq!(store.head(&doc), Some(old.ts));
    assert_eq!(store.list(&doc).len(), 2, "il testo di oggi è una versione");

    let undo = outcome.undo.expect("un annulla");
    let fub_abi::command::UndoStep::Command { command, args } = &undo.steps[0] else {
        panic!("l'annullamento è un comando");
    };
    cmds.invoke(command, args.clone(), InvokeMode::Apply, &mut host)
        .unwrap();
    assert_eq!(read(&host), "oggi, mai fotografato");
}

/// Se il testo di adesso non si riesce a salvare, il ripristino si rifiuta e
/// la nota non cambia.
#[test]
fn a_restore_that_cannot_keep_the_text_writes_nothing() {
    let doc = id("note.md");
    let mut host = MemoryHost::new().with_document(doc.as_str(), "oggi");
    let store = VersionStore::open(&mut host).unwrap();
    let old = store.snapshot(&doc, b"ieri", &mut host).unwrap().unwrap();
    host.denies_write(INDEX_FILE);
    let refused = VersioningCommands::over(store).invoke(
        VERSION_RESTORE,
        serde_json::json!({ DOC: doc.as_str(), TS: old.ts }),
        InvokeMode::Apply,
        &mut host,
    );
    assert!(
        matches!(refused, Err(PluginError::Unserved(_))),
        "{refused:?}"
    );
    assert_eq!(
        fub_abi::traits::VaultRead::read_document(&host, &doc).unwrap(),
        "oggi"
    );
}

/// E il motivo è una frase, nella lingua della persona.
#[test]
fn a_restore_that_cannot_keep_the_text_says_why_in_words() {
    use crate::refusal::tests::{plain, speaking};
    for (language, expected) in [
        ("it", "Motivo: un file non si è potuto leggere o scrivere"),
        ("en", "Reason: a file could not be read or written"),
    ] {
        let doc = id("note.md");
        let mut host = speaking(language).with_document(doc.as_str(), "oggi");
        let store = VersionStore::open(&mut host).unwrap();
        let old = store.snapshot(&doc, b"ieri", &mut host).unwrap().unwrap();
        host.denies_write(INDEX_FILE);
        let refused = VersioningCommands::over(store)
            .invoke(
                VERSION_RESTORE,
                serde_json::json!({ DOC: doc.as_str(), TS: old.ts }),
                InvokeMode::Apply,
                &mut host,
            )
            .expect_err("il testo di adesso non si salva");
        let text = plain(&host, &catalog(), refused.message());
        assert!(text.contains(expected), "{text}");
    }
}
