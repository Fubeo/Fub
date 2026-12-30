//! Spostare e cestinare una cartella, e crearci una nota, **dall'host vero**:
//! la strada della shell, dove il comando gira fuori dalla guardia del
//! workspace e ogni `mkdir` e `rmdir` passa dal suo turno di scrittura.

use camino::Utf8PathBuf;
use fub_abi::command::InvokeMode;
use fub_host::{Host, NoWatcher};

fn vault(files: &[(&str, &str)]) -> (tempfile::TempDir, Utf8PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let root = Utf8PathBuf::from_path_buf(dir.path().to_owned()).unwrap();
    for (rel, body) in files {
        let path = root.join(rel);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, body).unwrap();
    }
    std::fs::create_dir_all(root.join("Progetti/Vuota")).unwrap();
    (dir, root)
}

fn run(host: &Host, command: &str, args: serde_json::Value) {
    host.invoke_user_command(None, command, args, InvokeMode::Apply)
        .unwrap_or_else(|error| panic!("`{command}`: {error}"));
}

#[test]
fn a_folder_moves_and_comes_back_through_the_host() {
    let (_dir, root) = vault(&[
        ("Progetti/Piano.md", "# Piano\n"),
        ("Progetti/Sotto/Dettagli.md", "[[Piano]]\n"),
        ("Indice.md", "[[Progetti/Piano]]\n"),
    ]);
    let host = Host::new().with_watcher(Box::new(NoWatcher));
    host.open(&root).unwrap();
    host.wait_indexed(None).unwrap();

    run(
        &host,
        "folder.rename",
        serde_json::json!({ "folder": "Progetti", "to": "Archivio/Progetti" }),
    );
    assert!(root.join("Archivio/Progetti/Sotto/Dettagli.md").exists());
    assert!(root.join("Archivio/Progetti/Vuota").is_dir());
    assert!(!root.join("Progetti").exists());
    let index = std::fs::read_to_string(root.join("Indice.md")).unwrap();
    assert_eq!(index, "[[Archivio/Progetti/Piano]]\n");

    run(&host, "vault.undo", serde_json::Value::Null);
    assert!(root.join("Progetti/Sotto/Dettagli.md").exists());
    assert!(!root.join("Archivio/Progetti").exists());
    let index = std::fs::read_to_string(root.join("Indice.md")).unwrap();
    assert_eq!(index, "[[Progetti/Piano]]\n");
}

#[test]
fn a_folder_goes_to_the_trash_through_the_host() {
    let (_dir, root) = vault(&[("Progetti/Piano.md", "# Piano\n")]);
    let host = Host::new().with_watcher(Box::new(NoWatcher));
    host.open(&root).unwrap();
    host.wait_indexed(None).unwrap();

    run(
        &host,
        "folder.trash",
        serde_json::json!({ "folder": "Progetti" }),
    );
    assert!(!root.join("Progetti").exists());
    run(&host, "vault.undo", serde_json::Value::Null);
    assert_eq!(
        std::fs::read_to_string(root.join("Progetti/Piano.md")).unwrap(),
        "# Piano\n"
    );
}

/// «Nuova nota qui» dal menu di una cartella (IMP-144): la shell manda la
/// cartella a `note.create`, e la nota nasce lì sul disco, non alla radice.
#[test]
fn a_new_note_is_born_in_the_chosen_folder_on_disk() {
    let (_dir, root) = vault(&[("Note/Prima.md", "# Prima\n")]);
    let host = Host::new().with_watcher(Box::new(NoWatcher));
    host.open(&root).unwrap();
    host.wait_indexed(None).unwrap();

    run(
        &host,
        "note.create",
        serde_json::json!({ "folder": "Note" }),
    );
    run(
        &host,
        "note.create",
        serde_json::json!({ "folder": "Note" }),
    );
    assert!(root.join("Note/Senza titolo.md").is_file());
    assert!(root.join("Note/Senza titolo 1.md").is_file());
    assert!(!root.join("Senza titolo.md").exists());
}

/// L'«Annulla» di un avviso rimasto sullo schermo vale per la sua operazione:
/// se dopo ce n'è stata un'altra rifiuta, e quella resta com'è.
#[test]
fn undoing_from_a_notice_never_undoes_a_later_operation() {
    let (_dir, root) = vault(&[("Uno/a.md", "a\n"), ("Due/b.md", "b\n")]);
    let host = Host::new().with_watcher(Box::new(NoWatcher));
    host.open(&root).unwrap();
    host.wait_indexed(None).unwrap();
    let trash = |folder: &str| {
        host.invoke_user_command(
            None,
            "folder.trash",
            serde_json::json!({ "folder": folder }),
            InvokeMode::Apply,
        )
        .unwrap()
        .undo
        .expect("il cestino si annulla")
        .steps
    };
    let first = trash("Uno");
    let second = trash("Due");

    let undo = |steps: &[fub_abi::command::UndoStep]| {
        host.invoke_undo_of(
            None,
            steps,
            "vault.undo",
            serde_json::Value::Null,
            InvokeMode::Apply,
        )
    };

    let refused = undo(&first).unwrap_err();
    assert!(
        matches!(&refused, fub_abi::PluginError::Conflict(why) if !why.to_string().contains("vault.undo")),
        "{refused:?}"
    );
    assert!(!root.join("Due/b.md").exists());
    undo(&second).unwrap();
    assert!(root.join("Due/b.md").exists());
    // Disfatta l'altra, la prima è di nuovo l'ultima.
    undo(&first).unwrap();
    assert!(root.join("Uno/a.md").exists());
}
