//! La cartella dell'indice che per un momento non prende scritture: disco
//! pieno, permessi. Le note sul disco non c'entrano; conta che la ricerca
//! torni a funzionare quando il disco torna sano, senza riaprire il vault.

use super::*;
use std::os::unix::fs::PermissionsExt;

/// Toglie o ridà il permesso di creare file nella cartella dell'indice.
/// Chi è root scrive comunque: lì la prova non dice niente, e risponde `false`.
fn lock(path: &Utf8Path, locked: bool) -> bool {
    let mode = if locked { 0o500 } else { 0o700 };
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(mode)).expect("permessi");
    if !locked {
        return true;
    }
    let probe = path.join("sonda");
    if std::fs::write(&probe, b"").is_ok() {
        std::fs::remove_file(&probe).expect("sonda tolta");
        return false;
    }
    true
}

fn found(idx: &SearchIndex, q: &str) -> Vec<String> {
    let mut ids: Vec<String> = search(idx, q)
        .into_iter()
        .map(|hit| hit.doc.as_str().to_string())
        .collect();
    ids.sort();
    ids
}

#[test]
fn a_refused_commit_does_not_silence_the_ones_after() {
    let (_guard, path) = tmp();
    let (mut idx, mut host) = fresh(&path);
    idx.on_documents_indexed(&[doc("uno.md", "la volpe")]);
    idx.flush(&mut host).expect("primo giro");

    if !lock(&path, true) {
        return;
    }
    idx.on_documents_indexed(&[doc("due.md", "la volpe")]);
    let refused = idx.flush(&mut host);
    lock(&path, false);
    assert!(refused.is_err(), "il rifiuto si dice");

    // Il disco è tornato: ciò che si scrive adesso si trova.
    assert!(idx
        .on_documents_indexed(&[doc("tre.md", "la volpe")])
        .is_empty());
    idx.flush(&mut host).expect("giro dopo");
    assert_eq!(found(&idx, "volpe"), ["tre.md", "uno.md"]);
    // La nota rifiutata non risulta indicizzata: alla riapertura, o appena
    // cambia, si rilegge.
    let docs = manifest_of(&host).docs;
    assert!(!docs.contains_key("due.md"), "{docs:?}");
    idx.on_documents_indexed(&[doc("due.md", "la volpe")]);
    assert_eq!(found(&idx, "volpe"), ["due.md", "tre.md", "uno.md"]);
}

#[test]
fn a_deletion_in_a_refused_commit_is_tried_again() {
    let (_guard, path) = tmp();
    let (mut idx, mut host) = fresh(&path);
    idx.on_documents_indexed(&[doc("uno.md", "la volpe"), doc("due.md", "la volpe")]);
    idx.flush(&mut host).expect("primo giro");

    if !lock(&path, true) {
        return;
    }
    idx.on_documents_removed(&[DocId::new("uno.md")]);
    idx.on_documents_indexed(&[doc("tre.md", "il gatto")]);
    let refused = idx.flush(&mut host);
    lock(&path, false);
    assert!(refused.is_err(), "il rifiuto si dice");

    idx.flush(&mut host).expect("giro dopo");
    assert_eq!(found(&idx, "volpe"), ["due.md"]);
}

/// Toglie o ridà ogni permesso alla cartella dell'indice: così neanche il
/// writer riparte. Da root risponde `false`, come [`lock`].
fn shut(path: &Utf8Path, shut: bool) -> bool {
    let mode = if shut { 0o000 } else { 0o700 };
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(mode)).expect("permessi");
    !shut || std::fs::read_dir(path).is_err()
}

/// Un indice con `uno.md` («la volpe») e `due.md`, a cui la cartella si è
/// chiusa mentre `uno.md` si cancellava, e il writer non è ripartito.
fn broken_while_deleting(path: &Utf8Path) -> Option<(SearchIndex, MemoryHost)> {
    let (mut idx, mut host) = fresh(path);
    idx.on_documents_indexed(&[doc("uno.md", "la volpe"), doc("due.md", "il cane")]);
    idx.reconcile(&[DocId::new("uno.md"), DocId::new("due.md")]);
    idx.flush(&mut host).expect("primo giro");
    if !shut(path, true) {
        return None;
    }
    idx.on_documents_removed(&[DocId::new("uno.md")]);
    assert!(idx.flush(&mut host).is_err(), "il rifiuto si dice");
    assert!(idx.writer.lock().unwrap().is_none(), "il writer è rotto");
    Some((idx, host))
}

#[test]
fn a_broken_writer_reopens_when_the_folder_comes_back() {
    let (_guard, path) = tmp();
    let Some((mut idx, mut host)) = broken_while_deleting(&path) else {
        return;
    };
    assert!(idx.flush(&mut host).is_err(), "finché è rotto lo si ridice");
    shut(&path, false);

    assert!(idx
        .on_documents_indexed(&[doc("tre.md", "il gatto")])
        .is_empty());
    idx.flush(&mut host).expect("giro dopo");
    assert!(found(&idx, "volpe").is_empty());
    assert_eq!(found(&idx, "gatto"), ["tre.md"]);
}

#[test]
fn what_a_broken_writer_could_not_take_waits_for_the_next_one() {
    let (_guard, path) = tmp();
    let Some((mut idx, mut host)) = broken_while_deleting(&path) else {
        return;
    };
    // Una modifica e due cancellazioni mentre il writer è rotto: si dicono.
    assert_eq!(
        idx.on_documents_indexed(&[doc("due.md", "il lupo")]).len(),
        1
    );
    assert_eq!(idx.on_documents_removed(&[DocId::new("due.md")]).len(), 1);
    assert_eq!(idx.on_documents_removed(&[DocId::new("mai.md")]).len(), 0);
    shut(&path, false);

    idx.flush(&mut host).expect("giro dopo");
    assert!(found(&idx, "volpe").is_empty());
    assert!(found(&idx, "cane").is_empty());
}

#[test]
fn closing_with_a_broken_writer_leaves_no_ghost_after_reopening() {
    let (_guard, path) = tmp();
    let Some((mut idx, mut host)) = broken_while_deleting(&path) else {
        return;
    };
    assert!(idx.close(&mut host).is_err(), "la chiusura non finge");
    shut(&path, false);
    drop(idx);

    let mut idx = SearchIndex::open_dir(&path).expect("riapertura");
    idx.activate(&mut host).expect("manifest");
    idx.reconcile(&[DocId::new("due.md")]);
    idx.flush(&mut host).expect("primo giro dopo");
    assert!(found(&idx, "volpe").is_empty());
    assert_eq!(found(&idx, "cane"), ["due.md"]);
}
