#![cfg(feature = "commands")]
//! **`note.move`**: molte note nella stessa cartella con un comando solo,
//! attraverso il kernel vero (IMP-3804).
//!
//! Il banco prova che sessanta note arrivano tutte, in un lotto solo; che una
//! nota il cui nome è già preso resta dov'era, col suo contenuto, mentre le
//! altre si spostano e l'esito la nomina; che la prova a vuoto non scrive; che
//! l'annullamento le rimette dov'erano; e che la radice del vault è una
//! cartella come le altre.

use camino::Utf8PathBuf;
use fub_abi::command::{CommandEffect, InvokeMode};
use fub_abi::event::{Actor, EventKind, Notice};
use fub_abi::PluginError;
use fub_features::{CoreCommands, COMMANDS_ID, NOTES_MOVE, VAULT_UNDO};
use fub_format_markdown::MarkdownProvider;
use fub_kernel::{FormatRegistry, Workspace};

struct Vault {
    _dir: tempfile::TempDir,
    root: Utf8PathBuf,
}

impl Vault {
    fn with(files: &[(String, String)]) -> Self {
        let dir = tempfile::tempdir().expect("tempdir");
        let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("utf8");
        for (rel, body) in files {
            let path = root.join(rel);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, body).unwrap();
        }
        Vault { _dir: dir, root }
    }

    fn open(&self) -> Workspace {
        let mut registry = FormatRegistry::new();
        registry
            .register(MarkdownProvider::boxed())
            .expect("nessun conflitto di estensioni");
        let mut ws = Workspace::new(&self.root, registry).expect("l'apertura del vault riesce");
        ws.register_plugin(
            fub_abi::traits::PluginManifest::core(COMMANDS_ID, COMMANDS_ID)
                .speaking("it", fub_features::commands::catalog()),
            fub_kernel::Trust::Core,
        )
        .expect("dichiarato");
        ws.register_command_provider(COMMANDS_ID, Box::new(CoreCommands))
            .expect("registrato");
        ws.reindex().expect("reindex");
        ws
    }

    fn read(&self, rel: &str) -> Option<String> {
        std::fs::read_to_string(self.root.join(rel)).ok()
    }
}

fn run(
    ws: &mut Workspace,
    command: &str,
    args: serde_json::Value,
    mode: InvokeMode,
) -> Result<fub_abi::command::CommandOutcome, PluginError> {
    ws.invoke_command(command, args, mode, Actor::User)
}

fn name(i: usize) -> String {
    format!("Cliente {i:02}.md")
}

fn body(i: usize) -> String {
    format!(
        "# Cliente {i:02}\n\nVedi [[Cliente {:02}]].\n",
        (i % 60) + 1
    )
}

/// Sessanta note nella radice, più una cartella `Clienti` che ne ha già una.
fn clients(occupied: Option<usize>) -> Vault {
    let mut files: Vec<(String, String)> = (1..=60).map(|i| (name(i), body(i))).collect();
    files.push(("Clienti/Elenco.md".into(), "# Elenco\n".into()));
    if let Some(i) = occupied {
        files.push((format!("Clienti/{}", name(i)), "già qui\n".into()));
    }
    Vault::with(&files)
}

fn all() -> serde_json::Value {
    serde_json::Value::from((1..=60).map(name).collect::<Vec<_>>())
}

#[test]
fn sixty_notes_all_arrive_in_one_batch() {
    let vault = clients(None);
    let mut ws = vault.open();
    let rx = ws.bus().subscribe();

    let done = run(
        &mut ws,
        NOTES_MOVE,
        serde_json::json!({ "docs": all(), "folder": "Clienti" }),
        InvokeMode::Apply,
    )
    .expect("si sposta");

    assert!(done.partial.is_none(), "{:?}", done.partial);
    for i in 1..=60 {
        assert_eq!(
            vault.read(&name(i)),
            None,
            "{} è uscita dalla radice",
            name(i)
        );
        assert_eq!(
            vault.read(&format!("Clienti/{}", name(i))).as_deref(),
            Some(body(i).as_str()),
            "{} è arrivata col suo contenuto",
            name(i)
        );
    }
    assert_eq!(
        done.notify.expect("si racconta").to_string(),
        "Note spostate in «Clienti»: 60"
    );
    let notices: Vec<Notice> = rx.try_iter().collect();
    assert_eq!(
        notices
            .iter()
            .filter(|n| n.kind() == EventKind::BatchEnded)
            .count(),
        1,
        "sessanta note sono una cosa chiesta una volta: la shell ridisegna una volta"
    );
}

#[test]
fn a_taken_name_halfway_stops_only_that_note_and_the_outcome_names_it() {
    let vault = clients(Some(30));
    let mut ws = vault.open();

    let done = run(
        &mut ws,
        NOTES_MOVE,
        serde_json::json!({ "docs": all(), "folder": "Clienti" }),
        InvokeMode::Apply,
    )
    .expect("le altre si spostano lo stesso");

    let partial = done.partial.as_ref().expect("a metà, e lo dice");
    assert_eq!((partial.attempted, partial.done), (60, 59));
    assert_eq!(partial.failures.len(), 1);
    assert_eq!(
        partial.failures[0].subject.as_ref().map(|d| d.as_str()),
        Some("Cliente 30.md")
    );
    assert!(
        matches!(partial.failures[0].error, PluginError::AlreadyExists(_)),
        "{:?}",
        partial.failures[0].error
    );
    // Nessuna perdita: la nota rifiutata è dov'era, e quella che occupava il
    // nome non è stata toccata.
    assert_eq!(vault.read(&name(30)).as_deref(), Some(body(30).as_str()));
    assert_eq!(
        vault.read(&format!("Clienti/{}", name(30))).as_deref(),
        Some("già qui\n")
    );
    for i in (1..=60).filter(|i| *i != 30) {
        assert_eq!(vault.read(&name(i)), None, "{}", name(i));
        assert!(vault.read(&format!("Clienti/{}", name(i))).is_some());
    }
    let said = done.notify.expect("si racconta").to_string();
    assert!(
        said.starts_with("Note spostate in «Clienti»: 59 · Non spostate: «Cliente 30.md»"),
        "{said}"
    );
}

#[test]
fn a_dry_run_writes_nothing_and_undo_puts_every_note_back() {
    let vault = clients(Some(30));
    let mut ws = vault.open();
    let args = serde_json::json!({ "docs": all(), "folder": "Clienti" });

    let planned = run(&mut ws, NOTES_MOVE, args.clone(), InvokeMode::DryRun).unwrap();
    let CommandEffect::Plan(plan) = planned.effect else {
        panic!("un'anteprima")
    };
    assert!(plan
        .docs
        .iter()
        .any(|d| d.as_str() == "Clienti/Cliente 01.md"));
    assert_eq!(vault.read(&name(1)).as_deref(), Some(body(1).as_str()));

    run(&mut ws, NOTES_MOVE, args, InvokeMode::Apply).unwrap();
    run(
        &mut ws,
        VAULT_UNDO,
        serde_json::Value::Null,
        InvokeMode::Apply,
    )
    .expect("si annulla");
    for i in 1..=60 {
        assert_eq!(
            vault.read(&name(i)).as_deref(),
            Some(body(i).as_str()),
            "{} è tornata nella radice",
            name(i)
        );
    }
    assert_eq!(
        vault.read(&format!("Clienti/{}", name(30))).as_deref(),
        Some("già qui\n")
    );
}

#[test]
fn the_root_is_a_folder_like_the_others_and_a_note_already_there_is_left_alone() {
    let vault = Vault::with(&[
        ("Clienti/Uno.md".into(), "# Uno\n".into()),
        ("Clienti/Due.md".into(), "# Due\n".into()),
        ("Tre.md".into(), "# Tre\n".into()),
    ]);
    let mut ws = vault.open();

    let done = run(
        &mut ws,
        NOTES_MOVE,
        serde_json::json!({ "docs": ["Clienti/Uno.md", "Clienti/Due.md", "Tre.md", "Clienti/Uno.md"], "folder": "" }),
        InvokeMode::Apply,
    )
    .unwrap();

    assert!(done.partial.is_none(), "{:?}", done.partial);
    assert_eq!(vault.read("Uno.md").as_deref(), Some("# Uno\n"));
    assert_eq!(vault.read("Due.md").as_deref(), Some("# Due\n"));
    assert_eq!(vault.read("Tre.md").as_deref(), Some("# Tre\n"));
    assert_eq!(
        done.notify.expect("si racconta").to_string(),
        "Note spostate nella radice del vault: 2"
    );
}

#[test]
fn a_note_gone_before_the_move_is_not_counted_and_undo_leaves_the_other_note_alone() {
    // La scelta è vecchia: «Cliente 05.md» non c'è più, e in «Clienti» c'è
    // un'altra nota con lo stesso nome. Quello spostamento non è avvenuto: non
    // si conta, e l'annullamento non porta via la nota dell'altro. L'altra
    // nota scelta è la 07, che nessuna nota sparita nomina: la 06 la nomina
    // la 05, e riscriverle il link fallirebbe per un'altra ragione.
    let vault = clients(Some(5));
    let mut ws = vault.open();
    std::fs::remove_file(vault.root.join(name(5))).unwrap();

    let done = run(
        &mut ws,
        NOTES_MOVE,
        serde_json::json!({ "docs": [name(5), name(7)], "folder": "Clienti" }),
        InvokeMode::Apply,
    )
    .expect("l'altra si sposta lo stesso");

    let partial = done.partial.as_ref().expect("a metà, e lo dice");
    assert_eq!((partial.attempted, partial.done), (2, 1));
    assert_eq!(partial.failures.len(), 1);
    assert_eq!(
        partial.failures[0].subject.as_ref().map(|d| d.as_str()),
        Some(name(5).as_str())
    );

    run(
        &mut ws,
        VAULT_UNDO,
        serde_json::Value::Null,
        InvokeMode::Apply,
    )
    .expect("si annulla");
    assert_eq!(vault.read(&name(7)).as_deref(), Some(body(7).as_str()));
    assert_eq!(
        vault.read(&format!("Clienti/{}", name(5))).as_deref(),
        Some("già qui\n"),
        "la nota che c'era già resta al suo posto"
    );
    assert_eq!(vault.read(&name(5)), None);
}

/// Con una nota rimasta e un collegamento non riscritto, chi racconta l'esito
/// con parole sue trova la nota da guardare nell'effetto: `partial` parla solo
/// di chi non si è spostato.
#[test]
fn links_left_behind_are_named_in_the_effect() {
    let file = |path: &str, body: &str| (path.to_string(), body.to_string());
    let vault = Vault::with(&[
        file("Da/Nota lunga.md", "# Nota\n"),
        file("Presa.md", "da fuori\n"),
        file("Lavori/Presa.md", "già qui\n"),
        file(
            "Indice.md",
            "---\nspezzato: \"[[Da/Nota\n  lunga]]\"\n---\n",
        ),
    ]);
    let mut ws = vault.open();
    let done = run(
        &mut ws,
        NOTES_MOVE,
        serde_json::json!({ "docs": ["Da/Nota lunga.md", "Presa.md"], "folder": "Lavori" }),
        InvokeMode::Apply,
    )
    .expect("una si sposta");
    assert_eq!(done.partial.as_ref().map(|p| p.failures.len()), Some(1));
    let said = done.notify.as_ref().expect("si racconta").to_string();
    assert!(
        said.contains("Collegamenti da guardare: «Indice.md»"),
        "{said}"
    );
    let CommandEffect::Custom { ns, payload } = done.effect else {
        panic!("l'effetto nomina le note: {:?}", done.effect);
    };
    assert_eq!(ns, "fub.notes.moved");
    assert_eq!(payload, serde_json::json!({ "links": ["Indice.md"] }));
}
