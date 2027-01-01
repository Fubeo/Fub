//! I posti dei componenti: chi è spento non ne occupa, e quando sono finiti lo
//! si legge in parole.
//!
//! Il conto è del processo, quindi questo file è un eseguibile a sé con un test
//! solo.

mod common;

use std::sync::Arc;

use camino::Utf8PathBuf;
use fub_host::Host;
use fub_kernel::Trust;
use fub_wasm_host::budgets;
use fub_wasm_host::installed::Consent;
use fub_wasm_host::managed::InstalledPluginManager;
use fub_wasm_host::WasmBundle;

fn live() -> u64 {
    budgets::snapshot().live_instances
}

#[test]
fn a_component_turned_off_frees_its_place_and_a_full_house_is_said_in_words() {
    let vault_dir = tempfile::tempdir().expect("vault tempdir");
    let vault = Utf8PathBuf::from_path_buf(vault_dir.path().to_path_buf()).expect("vault utf8");
    std::fs::write(vault.join("Nota.md"), "# Una nota\n").expect("nota fixture");
    let config = tempfile::tempdir().expect("config tempdir");
    let config_path = Utf8PathBuf::from_path_buf(config.path().to_path_buf()).expect("config utf8");
    let manager = Arc::new(InstalledPluginManager::open(&config_path).expect("manager opens"));
    let host = Host::without_watcher()
        .with_job_threads(1)
        .with_startup_source(Arc::clone(&manager) as Arc<_>);

    let format = common::component("format-wasm", "format_wasm", "");
    let mut installations = Vec::new();
    for source in [common::ping(""), format.clone()] {
        let installation = manager.install(&source).expect("installs").installation;
        assert!(manager
            .set_enabled(&host, installation, true)
            .expect("enabled persists")
            .is_empty());
        assert!(manager
            .set_consent(&host, installation, Consent::Granted)
            .expect("consent persists")
            .is_empty());
        installations.push(installation);
    }
    assert_eq!(live(), 0, "l'installazione non lascia istanze");

    // Montati all'apertura, spenti a vault aperto: il posto torna libero
    // subito, anche per chi dà un formato.
    host.open(&vault).expect("vault opens");
    host.wait_indexed(None).expect("opening finishes");
    assert_eq!(live(), 2, "un'istanza per componente acceso");
    for (index, installation) in installations.iter().enumerate() {
        manager
            .set_enabled(&host, *installation, false)
            .expect("disabling persists");
        assert_eq!(live(), 1 - index as u64, "chi è spento non occupa un posto");
    }
    // Riacceso e rispento più volte, il conto non cresce.
    for _ in 0..3 {
        assert!(manager
            .set_enabled(&host, installations[0], true)
            .expect("enabling persists")
            .is_empty());
        assert_eq!(live(), 1);
        manager
            .set_enabled(&host, installations[0], false)
            .expect("disabling persists");
        assert_eq!(live(), 0);
    }
    for installation in &installations {
        manager
            .set_enabled(&host, *installation, true)
            .expect("enabling persists");
    }
    host.close_vault(&vault).expect("vault closes");
    assert_eq!(live(), 0, "un vault chiuso non tiene istanze");

    // Tutti i posti presi: l'apertura dice perché, senza la chiave del testo.
    let bundle = WasmBundle::from_file(&format, Trust::Community).expect("bundle loads");
    let mut held = Vec::new();
    while let Ok(provider) = bundle.format_provider() {
        held.push(provider);
        assert!(held.len() < 1000, "i posti hanno un tetto");
    }
    host.open(&vault).expect("vault opens without components");
    host.wait_indexed(None).expect("opening finishes");
    let diagnostics = host.startup_diagnostics(None).expect("diagnostics");
    assert!(
        !diagnostics.is_empty(),
        "l'apertura racconta i componenti mancanti"
    );
    for error in &diagnostics {
        let message = error.message().to_string();
        assert!(!message.contains("host.wasm."), "{message}");
        assert!(message.contains("componenti attivi insieme"), "{message}");
    }
    // Gli stessi guasti, quando la persona passa all'inglese.
    host.publish_locale(fub_abi::Locale {
        language: "en".into(),
        ..Default::default()
    });
    for error in &host.startup_diagnostics(None).expect("diagnostics") {
        let message = error.message().to_string();
        assert!(message.starts_with("Component “"), "{message}");
        assert!(message.contains("already active at once"), "{message}");
    }
    host.publish_locale(fub_abi::Locale::default());
    // Accendere a posti finiti porta un errore che la shell sa tradurre.
    let refused = manager
        .set_enabled(&host, installations[0], false)
        .and_then(|_| manager.set_enabled(&host, installations[0], true));
    let refused = match refused {
        Ok(diagnostics) => diagnostics.into_iter().next().expect("un rifiuto"),
        Err(error) => error,
    };
    let shown = host.localized_error(None, refused).message().to_string();
    assert!(
        !shown.contains("host.wasm.") && !shown.contains("non si istanzia"),
        "{shown}"
    );
    drop(held);
    assert!(host.close().is_empty());
    manager.shutdown().expect("manager drains");
}
