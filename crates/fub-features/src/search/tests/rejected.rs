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
