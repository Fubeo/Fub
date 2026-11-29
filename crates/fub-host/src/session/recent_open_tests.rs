//! UX-1800: aprire un vault non aspetta la scrittura durevole dei recenti.

use super::*;

/// Il disco del registro dei vault è fermo (il suo turno è tenuto qui, come lo
/// terrebbe un `fsync` lungo o il lock di un'altra installazione). Prima
/// l'apertura lo aspettava tutto; adesso torna, il registro in memoria elenca
/// già il vault e il disco lo riceve quando si libera. Chiudere l'host aspetta
/// quella scrittura.
#[test]
fn opening_a_vault_does_not_wait_for_the_recent_list_on_disk() {
    let vault = tempfile::tempdir().expect("tempdir");
    let root = Utf8PathBuf::from_path_buf(vault.path().to_path_buf())
        .expect("utf8")
        .canonicalize_utf8()
        .expect("the vault root exists");
    std::fs::write(root.join("Nota.md"), "# Nota\n").expect("writes a note");
    let config_dir = tempfile::tempdir().expect("tempdir");
    let config = Utf8PathBuf::from_path_buf(config_dir.path().to_path_buf()).expect("utf8");
    let host = Arc::new(Host::without_watcher().with_config_dir(&config));
    let registry = host.vault_registry();

    let turn = registry.hold_disk_turn();
    let (done, opened) = std::sync::mpsc::channel();
    let opening = {
        let host = Arc::clone(&host);
        let root = root.clone();
        std::thread::spawn(move || {
            let outcome = host.open(&root).map(|_| ());
            let _ = done.send(());
            outcome
        })
    };
    // Senza tempi stretti: dieci secondi sono un'eternità per un'apertura di
    // una nota, e senza la correzione l'apertura non torna finché il turno
    // non si libera.
    let returned = opened
        .recv_timeout(std::time::Duration::from_secs(10))
        .is_ok();
    let listed: Vec<String> = registry.list().into_iter().map(|e| e.root).collect();
    drop(turn);
    opening
        .join()
        .expect("the opening thread")
        .expect("il vault si apre");
    assert!(
        returned,
        "l'apertura ha aspettato il disco del registro dei vault"
    );
    assert_eq!(
        listed,
        [root.to_string()],
        "i recenti in memoria hanno il vault prima del disco"
    );

    assert!(host.close().is_empty(), "il vault si chiude");
    // Il disco si rilegge col registro e non cercando il testo nel file: in
    // JSON le barre di un percorso di Windows si scrivono doppie.
    let (on_disk, warning) = crate::vaults::VaultRegistry::open(&config.join("vaults.json"));
    assert_eq!(warning, None, "vaults.json si rilegge");
    assert!(
        on_disk.handle().knows(&root),
        "chiudere ha scritto i recenti"
    );
}
