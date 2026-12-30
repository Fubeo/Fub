//! Un ripristino che il programma non finisce: il file è uscito dal cestino, i
//! dati no.

use fub_kernel::Vault;

use super::*;

/// La nota cestinata, coi suoi dati, e il programma che muore appena il file è
/// uscito dal cestino. Torna la voce.
fn dies_after_the_move(root: &Utf8PathBuf, ws: &mut Workspace, note: &str, to: &str) -> DocId {
    let id = notes(ws, note, "testo");
    write_data_item(root, OFF, &doc_data::path(&id, "x"), b"suoi");
    ws.set_icon(note, Some("📌".into())).expect("icona");
    let trash = ws.delete_document(&id).expect("cestina");
    let entry = ws
        .list_trash()
        .expect("cestino")
        .into_iter()
        .find(|entry| entry.id == trash)
        .expect("la voce");
    let revision = Vault::open(root)
        .expect("cartella")
        .fingerprint(&trash)
        .expect("impronta");
    let moved = Vault::open(root)
        .expect("cartella")
        .prepare_restore(entry, DocId::new(to), revision)
        .expect("prepara")
        .invoke()
        .expect("sposta");
    drop(moved);
    trash
}

#[test]
fn a_restore_interrupted_after_the_move_is_finished_at_the_next_opening() {
    let (_g, root, mut ws) = vault();
    let trash = dies_after_the_move(&root, &mut ws, "Nota.md", "Tornata.md");

    ws.reindex().expect("riapertura");

    let back = DocId::new("Tornata.md");
    assert_eq!(
        read_data_item(&root, OFF, &doc_data::path(&back, "x")).as_deref(),
        Some(&b"suoi"[..]),
        "i dati della nota ripristinata sono andati persi"
    );
    assert_eq!(read_data_item(&root, OFF, &parked_rel(&trash, "x")), None);
    assert_eq!(
        ws.organization()
            .icons
            .get("Tornata.md")
            .map(String::as_str),
        Some("📌")
    );
    let left = std::fs::read_dir(root.join(".fub/data/trash"))
        .map(|dir| {
            dir.flatten()
                .filter(|file| file.path().extension().is_some_and(|ext| ext == "json"))
                .count()
        })
        .unwrap_or(0);
    assert_eq!(left, 0, "il sidecar di un ripristino finito è rimasto");
}

/// Ciò che un componente ha scritto intanto sotto la nota è più nuovo: resta, e
/// quello di prima le sta accanto.
#[test]
fn data_written_before_the_recovery_stays_and_the_older_is_kept_beside() {
    let (_g, root, mut ws) = vault();
    dies_after_the_move(&root, &mut ws, "Nota.md", "Nota.md");
    let back = DocId::new("Nota.md");
    write_data_item(&root, OFF, &doc_data::path(&back, "x"), b"nuovi");

    ws.reindex().expect("riapertura");

    assert_eq!(
        read_data_item(&root, OFF, &doc_data::path(&back, "x")).as_deref(),
        Some(&b"nuovi"[..])
    );
    let base = root.join(".fub/data/plugins").join(OFF).join("doc");
    let beside = std::fs::read_dir(base)
        .expect("spazi")
        .flatten()
        .any(|dir| std::fs::read(dir.path().join("x")).is_ok_and(|bytes| bytes == b"suoi"));
    assert!(beside, "i dati di prima sono andati persi");
}

/// Un ripristino rifiutato rimette la voce com'era, e i suoi dati con lei.
#[test]
fn a_refused_restore_leaves_the_entry_as_it_was() {
    let (_g, root, mut ws) = vault();
    let id = notes(&mut ws, "Nota.md", "testo");
    write_data_item(&root, OFF, &doc_data::path(&id, "x"), b"suoi");
    let trash = ws.delete_document(&id).expect("cestina");
    let sidecar = root.join(".fub/data/trash").join(format!(
        "{}.json",
        trash.as_str().rsplit('/').next().unwrap()
    ));
    let before = std::fs::read(&sidecar).expect("sidecar");
    let entry = ws.list_trash().expect("cestino").remove(0);
    let revision = Vault::open(&root)
        .expect("cartella")
        .fingerprint(&trash)
        .expect("impronta");
    let prepared = Vault::open(&root)
        .expect("cartella")
        .prepare_restore(entry, DocId::new("Presa.md"), revision)
        .expect("prepara");
    std::fs::write(root.join("Presa.md"), "un'altra").expect("occupa");
    assert!(prepared.invoke().is_err());

    assert_eq!(std::fs::read(&sidecar).expect("sidecar"), before);
    ws.reindex().expect("riapertura");
    assert_eq!(
        read_data_item(&root, OFF, &parked_rel(&trash, "x")).as_deref(),
        Some(&b"suoi"[..])
    );
}
