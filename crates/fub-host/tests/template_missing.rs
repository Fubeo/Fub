//! **Il modello che non c'è, come lo legge chi usa la palette** (UX-6204).
//!
//! «Nota da un modello…» con un modello che non esiste mostrava solo una riga
//! rossa. Qui si passa dall'host, come la finestra: la simulazione (l'anteprima)
//! e l'applicazione rifiutano con un `NotFound` già in italiano, che nomina il
//! modello col suo nome nel vault e mai col percorso sul disco; creato il
//! modello, la stessa chiamata riesce.

use camino::Utf8PathBuf;
use fub_abi::command::InvokeMode;
use fub_abi::PluginError;
use fub_host::{Host, NoWatcher};

const MISSING: &str = "Modelli/Riunione.md";

#[test]
fn a_missing_template_is_named_in_italian_and_the_retry_works() {
    let dir = tempfile::tempdir().unwrap();
    let root = Utf8PathBuf::from_path_buf(dir.path().to_owned()).unwrap();
    std::fs::create_dir_all(root.join("Modelli")).unwrap();
    let host = Host::new().with_watcher(Box::new(NoWatcher));
    host.open(&root).unwrap();
    host.wait_indexed(None).unwrap();
    let invoke = |mode| {
        host.invoke_user_command(
            None,
            "note.from_template",
            serde_json::json!({ "template": MISSING, "name": "Nota" }),
            mode,
        )
    };

    for mode in [InvokeMode::DryRun, InvokeMode::Apply] {
        let Err(PluginError::NotFound(text)) = invoke(mode) else {
            panic!("{mode:?}: un modello che non c'è è un NotFound");
        };
        let said = format!("{text:?}");
        assert!(
            said.contains(&format!("Il modello «{MISSING}» non c'è nel vault")),
            "{mode:?}: {said}"
        );
        assert!(
            !said.contains(root.as_str()),
            "{mode:?}: il percorso sul disco non si legge: {said}"
        );
        assert!(
            !said.contains("e_missing_template"),
            "{mode:?}: la chiave non si legge: {said}"
        );
    }
    assert!(
        !root.join("Nota.md").exists(),
        "il rifiuto non scrive niente"
    );

    std::fs::write(root.join(MISSING), "# {{title}}\n").unwrap();
    host.wait_indexed(None).unwrap();
    invoke(InvokeMode::DryRun).expect("creato il modello, l'anteprima riesce");
    invoke(InvokeMode::Apply).expect("e l'applicazione anche");
    assert!(root.join("Nota.md").exists());
}
