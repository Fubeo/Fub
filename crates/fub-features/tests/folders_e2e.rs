// Il banco di questa feature vive con lei: senza la cargo feature `commands`
// il modulo non è compilato, e un test che lo nomina non avrebbe un soggetto.
#![cfg(feature = "commands")]
//! **Una cartella intera**, spostata e cestinata attraverso il kernel vero.
//!
//! Ciò che conta qui è che una cartella non è un file: è le sue voci, ognuna
//! con i suoi link e la sua storia, più le cartelle che nessuna voce porta con
//! sé. Il banco prova che arrivano tutte, che chi le linka le segue, che ciò
//! che il vault non mostra non si cancella, e che l'annullamento rimette le
//! cose come stavano.

use camino::Utf8PathBuf;
use fub_abi::command::{CommandEffect, InvokeMode};
use fub_abi::event::Actor;
use fub_abi::model::DocId;
use fub_abi::traits::{FolderScope, IndexQuery, IndexResult};
use fub_abi::PluginError;
use fub_features::{
    CoreCommands, COMMANDS_ID, FOLDER_RENAME, FOLDER_TRASH, NOTES_FOLDER_PAGE, NOTES_SUBPAGE,
    VAULT_UNDO,
};
use fub_format_markdown::MarkdownProvider;
use fub_kernel::{FormatRegistry, Workspace};

pub(crate) struct Vault {
    _dir: tempfile::TempDir,
    pub(crate) root: Utf8PathBuf,
}

impl Vault {
    pub(crate) fn with(files: &[(&str, &str)]) -> Self {
        let dir = tempfile::tempdir().expect("tempdir");
        let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("utf8");
        for (rel, body) in files {
            let path = root.join(rel);
            if rel.ends_with('/') {
                std::fs::create_dir_all(path).unwrap();
            } else {
                std::fs::create_dir_all(path.parent().unwrap()).unwrap();
                std::fs::write(path, body).unwrap();
            }
        }
        Vault { _dir: dir, root }
    }

    pub(crate) fn open(&self) -> Workspace {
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

    fn on_disk(&self, rel: &str) -> bool {
        self.root.join(rel).exists()
    }
}

fn run(
    ws: &mut Workspace,
    command: &str,
    args: serde_json::Value,
) -> Result<fub_abi::command::CommandOutcome, PluginError> {
    ws.invoke_command(command, args, InvokeMode::Apply, Actor::User)
}

fn said(outcome: &fub_abi::command::CommandOutcome) -> String {
    outcome
        .notify
        .as_ref()
        .and_then(|t| t.as_literal().map(str::to_owned))
        .expect("l'esito dice qualcosa")
}

pub(crate) fn text(ws: &Workspace, id: &str) -> String {
    ws.read_source(&DocId::new(id)).expect("legge")
}

/// Le cartelle che l'albero mostra, tutte.
fn folders(ws: &Workspace) -> Vec<String> {
    let IndexResult::Folders(page) = ws
        .query_index(IndexQuery::Folders {
            under: None,
            page: None,
        })
        .unwrap()
    else {
        panic!("cartelle")
    };
    page.items.into_iter().map(|f| f.path).collect()
}

/// Chi linka questa voce, in ordine.
fn readers(ws: &Workspace, id: &str) -> Vec<String> {
    let IndexResult::Backlinks(page) = ws
        .query_index(IndexQuery::Backlinks {
            target: DocId::new(id),
            page: None,
        })
        .unwrap()
    else {
        panic!("backlink")
    };
    let mut out: Vec<String> = page
        .items
        .into_iter()
        .map(|b| b.source.to_string())
        .collect();
    out.sort();
    out.dedup();
    out
}

fn entries_in(ws: &Workspace, folder: &str) -> Vec<String> {
    let IndexResult::Entries(page) = ws
        .query_index(IndexQuery::Entries {
            of_kind: None,
            within: Some(FolderScope {
                path: folder.into(),
                descendants: true,
            }),
            page: None,
        })
        .unwrap()
    else {
        panic!("voci")
    };
    page.items.into_iter().map(|e| e.id.to_string()).collect()
}

fn progetti() -> Vault {
    Vault::with(&[
        ("Progetti/Piano.md", "Vedi [[Dettagli]]."),
        ("Progetti/Sotto/Dettagli.md", "Torna a [[Piano]]."),
        ("Progetti/schema.png", "png"),
        ("Progetti/Vuota/", ""),
        ("Indice.md", "[[Progetti/Piano]] e [[Dettagli|i dettagli]]"),
    ])
}

#[test]
fn a_renamed_folder_takes_every_entry_and_the_links_follow() {
    let vault = progetti();
    let mut ws = vault.open();
    let outcome = run(
        &mut ws,
        FOLDER_RENAME,
        serde_json::json!({ "folder": "Progetti", "to": "Lavori" }),
    )
    .unwrap();
    assert!(said(&outcome).contains("Lavori"), "{}", said(&outcome));
    assert_eq!(
        entries_in(&ws, "Lavori"),
        [
            "Lavori/Piano.md",
            "Lavori/Sotto/Dettagli.md",
            "Lavori/schema.png"
        ]
    );
    assert!(entries_in(&ws, "Progetti").is_empty());
    // La cartella vuota viaggia anche lei: nessuna voce l'avrebbe portata.
    assert!(vault.on_disk("Lavori/Vuota"));
    assert!(!vault.on_disk("Progetti"), "il guscio d'origine se ne va");
    let shown = folders(&ws);
    assert!(shown.contains(&"Lavori/Vuota".to_string()), "{shown:?}");
    assert!(
        !shown.iter().any(|f| f.starts_with("Progetti")),
        "{shown:?}"
    );
    assert_eq!(
        readers(&ws, "Lavori/Piano.md"),
        ["Indice.md", "Lavori/Sotto/Dettagli.md"]
    );
    assert_eq!(
        readers(&ws, "Lavori/Sotto/Dettagli.md"),
        ["Indice.md", "Lavori/Piano.md"]
    );
    assert!(!text(&ws, "Indice.md").contains("Progetti"));
    assert!(matches!(
        outcome.effect,
        CommandEffect::Custom { ref ns, .. } if ns == "fub.folder.moved"
    ));
}

#[test]
fn moving_into_another_folder_is_the_same_gesture() {
    let vault = progetti();
    let mut ws = vault.open();
    run(
        &mut ws,
        FOLDER_RENAME,
        serde_json::json!({ "folder": "Progetti", "to": "Archivio/Progetti" }),
    )
    .unwrap();
    assert!(vault.on_disk("Archivio/Progetti/Sotto/Dettagli.md"));
    assert_eq!(
        readers(&ws, "Archivio/Progetti/Piano.md"),
        ["Archivio/Progetti/Sotto/Dettagli.md", "Indice.md"]
    );
}

#[test]
fn undoing_a_move_puts_the_tree_and_the_links_back() {
    let vault = progetti();
    let mut ws = vault.open();
    run(
        &mut ws,
        FOLDER_RENAME,
        serde_json::json!({ "folder": "Progetti", "to": "Lavori" }),
    )
    .unwrap();
    run(&mut ws, VAULT_UNDO, serde_json::Value::Null).unwrap();
    assert_eq!(
        entries_in(&ws, "Progetti"),
        [
            "Progetti/Piano.md",
            "Progetti/Sotto/Dettagli.md",
            "Progetti/schema.png"
        ]
    );
    assert!(vault.on_disk("Progetti/Vuota"));
    assert!(!vault.on_disk("Lavori"));
    assert_eq!(
        readers(&ws, "Progetti/Piano.md"),
        ["Indice.md", "Progetti/Sotto/Dettagli.md"]
    );
    assert!(!text(&ws, "Indice.md").contains("Lavori"));
}

#[test]
fn a_destination_with_entries_is_refused_and_nothing_moves() {
    let vault = Vault::with(&[("A/uno.md", "uno"), ("B/due.md", "due")]);
    let mut ws = vault.open();
    let refused = run(
        &mut ws,
        FOLDER_RENAME,
        serde_json::json!({ "folder": "A", "to": "B" }),
    );
    assert!(
        matches!(refused, Err(PluginError::AlreadyExists(_))),
        "{refused:?}"
    );
    assert!(vault.on_disk("A/uno.md"));
    assert!(vault.on_disk("B/due.md"));
}

#[test]
fn a_folder_does_not_move_inside_itself() {
    let vault = progetti();
    let mut ws = vault.open();
    let refused = run(
        &mut ws,
        FOLDER_RENAME,
        serde_json::json!({ "folder": "Progetti", "to": "Progetti/Sotto/Progetti" }),
    );
    assert!(
        matches!(refused, Err(PluginError::BadArgs(_))),
        "{refused:?}"
    );
    assert!(vault.on_disk("Progetti/Piano.md"));
}

#[test]
fn a_missing_folder_is_named() {
    let vault = progetti();
    let mut ws = vault.open();
    let missing = run(
        &mut ws,
        FOLDER_TRASH,
        serde_json::json!({ "folder": "Assente" }),
    );
    assert!(
        matches!(missing, Err(PluginError::NotFound(_))),
        "{missing:?}"
    );
}

#[test]
fn a_hidden_file_keeps_its_folder_and_the_outcome_says_so() {
    let vault = Vault::with(&[("A/nota.md", "testo"), ("A/.nascosto", "mio")]);
    let mut ws = vault.open();
    let outcome = run(
        &mut ws,
        FOLDER_RENAME,
        serde_json::json!({ "folder": "A", "to": "B" }),
    )
    .unwrap();
    assert!(vault.on_disk("B/nota.md"));
    // Il file che il vault non mostra resta dov'era, intero.
    assert_eq!(
        std::fs::read_to_string(vault.root.join("A/.nascosto")).unwrap(),
        "mio"
    );
    assert!(said(&outcome).contains("«A»"), "{}", said(&outcome));
    // E l'annullamento passa lo stesso: la cartella rimasta non ha voci.
    run(&mut ws, VAULT_UNDO, serde_json::Value::Null).unwrap();
    assert!(vault.on_disk("A/nota.md"));
    assert!(!vault.on_disk("B"));
}

#[test]
fn a_case_only_rename_goes_through() {
    let vault = Vault::with(&[
        ("progetti/nota.md", "testo"),
        ("Altro.md", "[[progetti/nota]]"),
    ]);
    let mut ws = vault.open();
    run(
        &mut ws,
        FOLDER_RENAME,
        serde_json::json!({ "folder": "progetti", "to": "Progetti" }),
    )
    .unwrap();
    assert_eq!(entries_in(&ws, "Progetti"), ["Progetti/nota.md"]);
    assert!(!folders(&ws).iter().any(|f| f.contains(".~")));
    assert_eq!(readers(&ws, "Progetti/nota.md"), ["Altro.md"]);
}

/// Su un disco che distingue le maiuscole «Progetti» può essere un'altra
/// cartella: con delle voci dentro è un nome preso, e niente si muove.
#[cfg(target_os = "linux")]
#[test]
fn a_case_only_rename_never_mixes_two_folders() {
    let vault = Vault::with(&[
        ("progetti/sotto/due.md", "due"),
        ("Progetti/altra.md", "di un'altra cartella"),
        ("Altro.md", "[[progetti/sotto/due]]"),
    ]);
    let mut ws = vault.open();
    let refused = run(
        &mut ws,
        FOLDER_RENAME,
        serde_json::json!({ "folder": "progetti", "to": "Progetti" }),
    );
    assert!(
        matches!(refused, Err(PluginError::AlreadyExists(_))),
        "{refused:?}"
    );
    assert_eq!(entries_in(&ws, "progetti"), ["progetti/sotto/due.md"]);
    assert_eq!(entries_in(&ws, "Progetti"), ["Progetti/altra.md"]);
    assert_eq!(text(&ws, "Altro.md"), "[[progetti/sotto/due]]");
}

/// Un file arrivato dopo l'ultima lettura del vault ferma il secondo passo: la
/// cartella torna al suo nome, non resta sotto quello della tappa.
#[cfg(target_os = "linux")]
#[test]
fn a_case_only_rename_that_cannot_arrive_gives_the_folder_its_name_back() {
    let vault = Vault::with(&[
        ("progetti/nota.md", "testo"),
        ("progetti/sotto/due.md", "due"),
        ("Altro.md", "[[progetti/sotto/due]]"),
    ]);
    let mut ws = vault.open();
    std::fs::create_dir_all(vault.root.join("Progetti/sotto")).unwrap();
    std::fs::write(vault.root.join("Progetti/sotto/due.md"), "di un altro").unwrap();
    let refused = run(
        &mut ws,
        FOLDER_RENAME,
        serde_json::json!({ "folder": "progetti", "to": "Progetti" }),
    );
    assert!(refused.is_err(), "{refused:?}");
    assert!(vault.on_disk("progetti/nota.md"));
    assert!(vault.on_disk("progetti/sotto/due.md"));
    assert!(
        !folders(&ws).iter().any(|f| f.contains(".~")),
        "{:?}",
        folders(&ws)
    );
    assert_eq!(readers(&ws, "progetti/sotto/due.md"), ["Altro.md"]);
    assert_eq!(
        std::fs::read_to_string(vault.root.join("Progetti/sotto/due.md")).unwrap(),
        "di un altro"
    );
}

#[test]
fn a_dry_run_names_the_readers_and_touches_nothing() {
    let vault = progetti();
    let mut ws = vault.open();
    let outcome = ws
        .invoke_command(
            FOLDER_RENAME,
            serde_json::json!({ "folder": "Progetti", "to": "Lavori" }),
            InvokeMode::DryRun,
            Actor::User,
        )
        .unwrap();
    let CommandEffect::Plan(plan) = outcome.effect else {
        panic!("un piano")
    };
    assert!(
        plan.docs.contains(&DocId::new("Indice.md")),
        "{:?}",
        plan.docs
    );
    assert!(vault.on_disk("Progetti/Piano.md"));
    assert!(!vault.on_disk("Lavori"));
}

#[test]
fn a_trashed_folder_leaves_and_comes_back_with_undo() {
    let vault = progetti();
    let mut ws = vault.open();
    let outcome = run(
        &mut ws,
        FOLDER_TRASH,
        serde_json::json!({ "folder": "Progetti" }),
    )
    .unwrap();
    assert!(said(&outcome).contains("Progetti"), "{}", said(&outcome));
    assert!(!vault.on_disk("Progetti"));
    assert!(entries_in(&ws, "Progetti").is_empty());
    assert_eq!(ws.list_trash().unwrap().len(), 3);

    run(&mut ws, VAULT_UNDO, serde_json::Value::Null).unwrap();
    assert_eq!(
        entries_in(&ws, "Progetti"),
        [
            "Progetti/Piano.md",
            "Progetti/Sotto/Dettagli.md",
            "Progetti/schema.png"
        ]
    );
    assert!(ws.list_trash().unwrap().is_empty());
    assert_eq!(
        text(&ws, "Progetti/Sotto/Dettagli.md"),
        "Torna a [[Piano]]."
    );
}

#[test]
fn an_empty_folder_goes_to_nothing_and_leaves_the_tree() {
    let vault = Vault::with(&[("Vuota/Dentro/", ""), ("nota.md", "x")]);
    let mut ws = vault.open();
    run(
        &mut ws,
        FOLDER_TRASH,
        serde_json::json!({ "folder": "Vuota" }),
    )
    .unwrap();
    assert!(!vault.on_disk("Vuota"));
    assert!(folders(&ws).is_empty(), "{:?}", folders(&ws));
}

/// Il raggio dichiarato di un comando del registro.
fn reach_of(id: &str) -> fub_abi::command::CommandReach {
    use fub_abi::traits::CommandProvider;
    CoreCommands
        .commands()
        .into_iter()
        .find(|spec| spec.id == id)
        .expect("dichiarato")
        .scope
        .reach
}

/// IMP-610: la prova a vuoto di una cartella vuota non ha note da elencare, e
/// chi approva approva il sommario. Un raggio di note («Documents») direbbe a
/// chi invoca che un piano senza note è «niente da fare», e «Applica» resterebbe
/// spento: spostare o cestinare una cartella riorganizza il vault.
#[test]
fn an_empty_folder_is_renamed_and_its_plan_is_the_summary() {
    use fub_abi::command::CommandReach;
    assert_eq!(reach_of(FOLDER_RENAME), CommandReach::Vault);
    assert_eq!(reach_of(FOLDER_TRASH), CommandReach::Vault);

    let vault = Vault::with(&[("Ricette/", ""), ("nota.md", "x")]);
    let mut ws = vault.open();
    let outcome = ws
        .invoke_command(
            FOLDER_RENAME,
            serde_json::json!({ "folder": "Ricette", "to": "Ricette2" }),
            InvokeMode::DryRun,
            Actor::User,
        )
        .unwrap();
    let CommandEffect::Plan(plan) = outcome.effect else {
        panic!("un piano")
    };
    assert!(plan.docs.is_empty(), "{:?}", plan.docs);
    assert!(vault.on_disk("Ricette") && !vault.on_disk("Ricette2"));

    run(
        &mut ws,
        FOLDER_RENAME,
        serde_json::json!({ "folder": "Ricette", "to": "Ricette2" }),
    )
    .unwrap();
    assert!(vault.on_disk("Ricette2") && !vault.on_disk("Ricette"));
    assert_eq!(folders(&ws), ["Ricette2"]);

    run(&mut ws, VAULT_UNDO, serde_json::Value::Null).unwrap();
    assert!(vault.on_disk("Ricette") && !vault.on_disk("Ricette2"));
}

/// Una cartella senza voci va via senza un annullamento: non c'è niente da
/// ripristinare, e un «Annulla» offerto lo stesso disfarebbe il gesto di prima
/// (la pila del kernel non ricorda un annullamento vuoto).
#[test]
fn trashing_an_empty_folder_offers_no_undo_and_keeps_the_previous_one() {
    let vault = Vault::with(&[("Vuota/Dentro/", ""), ("nota.md", "x")]);
    let mut ws = vault.open();
    run(
        &mut ws,
        fub_features::NOTES_RENAME,
        serde_json::json!({ "doc": "nota.md", "to": "altra.md" }),
    )
    .unwrap();
    let outcome = run(
        &mut ws,
        FOLDER_TRASH,
        serde_json::json!({ "folder": "Vuota" }),
    )
    .unwrap();
    assert!(outcome.undo.is_none(), "{:?}", outcome.undo);
    assert!(!vault.on_disk("Vuota"));
    // Ctrl+Z dopo il cestino della cartella vuota disfa la rinomina, come
    // l'esito ha detto non offrendo nient'altro.
    run(&mut ws, VAULT_UNDO, serde_json::Value::Null).unwrap();
    assert!(vault.on_disk("nota.md") && !vault.on_disk("altra.md"));
}

#[test]
fn an_attachment_renamed_with_its_extension_keeps_one() {
    let vault = Vault::with(&[("foto.png", "png")]);
    let mut ws = vault.open();
    run(
        &mut ws,
        fub_features::NOTES_RENAME,
        serde_json::json!({ "doc": "foto.png", "to": "mare.png" }),
    )
    .unwrap();
    assert!(vault.on_disk("mare.png"));
    assert!(!vault.on_disk("mare.png.png"));
}

#[test]
fn the_icon_and_the_chosen_order_follow_the_folder() {
    let vault = progetti();
    let mut ws = vault.open();
    ws.set_icon("Progetti", Some("📁".into())).unwrap();
    ws.organization_store()
        .set_order("Progetti", vec!["schema.png".into(), "Piano.md".into()])
        .unwrap();
    run(
        &mut ws,
        FOLDER_RENAME,
        serde_json::json!({ "folder": "Progetti", "to": "Lavori" }),
    )
    .unwrap();
    let org = ws.organization_store().snapshot();
    assert_eq!(org.icons.get("Lavori").map(String::as_str), Some("📁"));
    assert_eq!(
        org.order.get("Lavori").unwrap(),
        &["schema.png", "Piano.md"]
    );
    run(&mut ws, VAULT_UNDO, serde_json::Value::Null).unwrap();
    let org = ws.organization_store().snapshot();
    assert_eq!(org.icons.get("Progetti").map(String::as_str), Some("📁"));
    assert_eq!(
        org.order.get("Progetti").unwrap(),
        &["schema.png", "Piano.md"]
    );
}

/// La pagina della cartella è `X/_index.<ext>`, e il suo nome è quello della
/// cartella (decisione 0229): `[[Viaggio]]` la trova, e quando la cartella
/// cambia nome i link la seguono con il nome nuovo, lasciando intatti titolo
/// e alias.
#[test]
fn the_folder_page_answers_to_the_folders_name_and_follows_it() {
    let vault = Vault::with(&[
        ("Viaggio/_index.md", "# Tappe\n"),
        ("Viaggio/Lisbona.md", "Parte di [[Viaggio]]."),
        ("Diario.md", "[[Viaggio]] e [[Viaggio#Tappe|le tappe]]."),
    ]);
    let mut ws = vault.open();
    assert_eq!(
        readers(&ws, "Viaggio/_index.md"),
        ["Diario.md", "Viaggio/Lisbona.md"]
    );
    run(
        &mut ws,
        FOLDER_RENAME,
        serde_json::json!({ "folder": "Viaggio", "to": "Vacanze" }),
    )
    .unwrap();
    assert_eq!(
        text(&ws, "Diario.md"),
        "[[Vacanze]] e [[Vacanze#Tappe|le tappe]]."
    );
    assert_eq!(text(&ws, "Vacanze/Lisbona.md"), "Parte di [[Vacanze]].");
    assert_eq!(
        readers(&ws, "Vacanze/_index.md"),
        ["Diario.md", "Vacanze/Lisbona.md"]
    );
}

/// Accanto a una nota omonima il nome è conteso come fra due note qualsiasi:
/// la regola degli omonimi resta quella di sempre, e la rinomina della
/// cartella scrive un riferimento che non si confonde.
#[test]
fn a_folder_page_and_a_homonym_note_contend_the_name_like_two_notes() {
    let vault = Vault::with(&[
        ("Viaggio/_index.md", "# Pagina\n"),
        ("Altro/Viaggio.md", "# Nota\n"),
        ("Diario.md", "[[Viaggio/_index]] e [[Altro/Viaggio]]."),
    ]);
    let mut ws = vault.open();
    assert_eq!(readers(&ws, "Viaggio/_index.md"), ["Diario.md"]);
    assert_eq!(readers(&ws, "Altro/Viaggio.md"), ["Diario.md"]);
    run(
        &mut ws,
        FOLDER_RENAME,
        serde_json::json!({ "folder": "Viaggio", "to": "Vacanze" }),
    )
    .unwrap();
    // Chi aveva scritto il percorso lo ritrova.
    assert_eq!(
        text(&ws, "Diario.md"),
        "[[Vacanze/_index]] e [[Altro/Viaggio]]."
    );
    assert_eq!(readers(&ws, "Vacanze/_index.md"), ["Diario.md"]);
    assert_eq!(readers(&ws, "Altro/Viaggio.md"), ["Diario.md"]);
}

/// Alla radice `_index.md` non è la pagina di nessuna cartella: è una nota
/// che si chiama `_index`, e nessun file si rinomina da solo.
#[test]
fn an_index_at_the_root_is_an_ordinary_note() {
    let vault = Vault::with(&[
        ("_index.md", "# Radice\n"),
        ("Viaggio/Viaggio.md", "# Vecchio nome\n"),
        ("Diario.md", "[[_index]] e [[Viaggio]]."),
    ]);
    let ws = vault.open();
    assert_eq!(DocId::new("_index.md").page_name(), "_index");
    assert_eq!(readers(&ws, "_index.md"), ["Diario.md"]);
    // `Viaggio/Viaggio.md` è una nota normale: si chiama ancora «Viaggio».
    assert_eq!(readers(&ws, "Viaggio/Viaggio.md"), ["Diario.md"]);
    assert!(vault.on_disk("Viaggio/Viaggio.md"));
    assert!(!vault.on_disk("Viaggio/_index.md"));
}

/// «Usa come pagina della cartella» rinomina la nota in `_index`, con la
/// rinomina del kernel: i link la seguono col nome della cartella, e
/// l'annullamento la riporta com'era.
#[test]
fn use_as_folder_page_renames_to_index_and_undoes() {
    let vault = Vault::with(&[
        ("Viaggio/Viaggio.md", "# Tappe\n"),
        ("Diario.md", "Vedi [[Viaggio/Viaggio|il viaggio]]."),
    ]);
    let mut ws = vault.open();
    run(
        &mut ws,
        NOTES_FOLDER_PAGE,
        serde_json::json!({ "doc": "Viaggio/Viaggio.md" }),
    )
    .unwrap();
    assert!(vault.on_disk("Viaggio/_index.md"));
    assert!(!vault.on_disk("Viaggio/Viaggio.md"));
    assert_eq!(text(&ws, "Diario.md"), "Vedi [[Viaggio|il viaggio]].");
    assert_eq!(readers(&ws, "Viaggio/_index.md"), ["Diario.md"]);

    run(&mut ws, VAULT_UNDO, serde_json::json!({})).unwrap();
    assert!(vault.on_disk("Viaggio/Viaggio.md"));
    assert!(!vault.on_disk("Viaggio/_index.md"));
    assert_eq!(readers(&ws, "Viaggio/Viaggio.md"), ["Diario.md"]);
}

/// Una pagina che c'è già, con qualunque estensione, non si sostituisce; la
/// radice non ha una pagina; una pagina non diventa pagina due volte. In tutti
/// i casi il disco resta com'era.
#[test]
fn use_as_folder_page_never_overwrites_and_names_why() {
    let vault = Vault::with(&[
        ("Viaggio/_index.md", "# Pagina\n"),
        ("Viaggio/Tappe.md", "# Tappe\n"),
        ("Diario.md", "# Diario\n"),
    ]);
    let mut ws = vault.open();
    let taken = run(
        &mut ws,
        NOTES_FOLDER_PAGE,
        serde_json::json!({ "doc": "Viaggio/Tappe.md" }),
    );
    assert!(
        matches!(taken, Err(PluginError::AlreadyExists(_))),
        "{taken:?}"
    );
    let root = run(
        &mut ws,
        NOTES_FOLDER_PAGE,
        serde_json::json!({ "doc": "Diario.md" }),
    );
    assert!(matches!(root, Err(PluginError::BadArgs(_))), "{root:?}");
    let again = run(
        &mut ws,
        NOTES_FOLDER_PAGE,
        serde_json::json!({ "doc": "Viaggio/_index.md" }),
    );
    assert!(matches!(again, Err(PluginError::BadArgs(_))), "{again:?}");
    assert_eq!(text(&ws, "Viaggio/_index.md"), "# Pagina\n");
    assert!(vault.on_disk("Viaggio/Tappe.md"));
    assert!(vault.on_disk("Diario.md"));
}

/// «Nuova sottopagina» su una nota qualunque: la nota diventa la pagina della
/// sua cartella con la rinomina del kernel, e `[[Viaggio]]` la trova ancora
/// col nome della cartella; nella cartella nasce la sottopagina. Si annulla
/// all'incontrario, e tutto torna com'era.
#[test]
fn a_subpage_turns_the_note_into_its_folder_page_and_undoes() {
    let vault = Vault::with(&[
        ("Viaggio.md", "# Viaggio\n"),
        ("Diario.md", "Vedi [[Viaggio]]."),
    ]);
    let mut ws = vault.open();
    run(
        &mut ws,
        NOTES_SUBPAGE,
        serde_json::json!({ "doc": "Viaggio.md", "name": "Tappe" }),
    )
    .unwrap();
    assert!(vault.on_disk("Viaggio/_index.md"));
    assert!(vault.on_disk("Viaggio/Tappe.md"));
    assert!(!vault.on_disk("Viaggio.md"));
    assert_eq!(text(&ws, "Viaggio/_index.md"), "# Viaggio\n");
    assert_eq!(text(&ws, "Diario.md"), "Vedi [[Viaggio]].");
    assert_eq!(readers(&ws, "Viaggio/_index.md"), ["Diario.md"]);

    run(&mut ws, VAULT_UNDO, serde_json::json!({})).unwrap();
    assert!(vault.on_disk("Viaggio.md"));
    assert!(!vault.on_disk("Viaggio/_index.md"));
    assert!(!vault.on_disk("Viaggio/Tappe.md"));
    assert_eq!(readers(&ws, "Viaggio.md"), ["Diario.md"]);
}

/// Il piano di «Nuova sottopagina» dice che cosa diventa che cosa (UX-711):
/// la nota che va nella pagina della sua cartella, con la freccia, e la nota
/// che nasce; e non tocca il disco.
#[test]
fn a_subpage_plan_says_what_becomes_what() {
    let vault = Vault::with(&[
        ("Viaggio.md", "# Viaggio\n"),
        ("Casa/_index.md", "# Casa\n"),
    ]);
    let mut ws = vault.open();
    let summary = |ws: &mut Workspace, doc: &str| {
        let outcome = ws
            .invoke_command(
                NOTES_SUBPAGE,
                serde_json::json!({ "doc": doc, "name": "Tappe" }),
                InvokeMode::DryRun,
                Actor::User,
            )
            .expect("il piano");
        let CommandEffect::Plan(plan) = outcome.effect else {
            panic!("un piano: {outcome:?}");
        };
        (
            plan.summary.as_literal().expect("tradotto").to_owned(),
            plan.docs,
        )
    };
    let (moved, docs) = summary(&mut ws, "Viaggio.md");
    assert_eq!(
        moved,
        "«Viaggio.md» → «Viaggio/_index.md»: la nota diventa la pagina della sua cartella\nNuova nota: «Viaggio/Tappe.md»"
    );
    assert_eq!(
        docs,
        ["Viaggio.md", "Viaggio/_index.md", "Viaggio/Tappe.md"].map(DocId::new)
    );
    let (created, _) = summary(&mut ws, "Casa/_index.md");
    assert_eq!(created, "Crea «Casa/Tappe.md»");
    assert!(vault.on_disk("Viaggio.md"));
    assert!(!vault.on_disk("Viaggio/_index.md"));
}

/// Su una pagina di cartella la sottopagina nasce accanto e basta; in una
/// cartella che c'è già senza pagina, la nota ci entra e le voci restano.
#[test]
fn a_subpage_of_a_folder_page_only_creates_and_an_existing_folder_is_entered() {
    let vault = Vault::with(&[
        ("Viaggio/_index.md", "# Viaggio\n"),
        ("Casa.md", "# Casa\n"),
        ("Casa/Cucina.md", "# Cucina\n"),
    ]);
    let mut ws = vault.open();
    run(
        &mut ws,
        NOTES_SUBPAGE,
        serde_json::json!({ "doc": "Viaggio/_index.md", "name": "Tappe" }),
    )
    .unwrap();
    assert!(vault.on_disk("Viaggio/_index.md"));
    assert!(vault.on_disk("Viaggio/Tappe.md"));

    run(
        &mut ws,
        NOTES_SUBPAGE,
        serde_json::json!({ "doc": "Casa.md", "name": "Bagno" }),
    )
    .unwrap();
    assert!(vault.on_disk("Casa/_index.md"));
    assert!(vault.on_disk("Casa/Bagno.md"));
    assert_eq!(text(&ws, "Casa/Cucina.md"), "# Cucina\n");
}

/// Niente si sovrascrive, e niente si muove prima di saperlo: una cartella
/// che ha già la sua pagina, una sottopagina col nome già preso, un nome
/// vuoto o con una cartella dentro.
#[test]
fn a_subpage_never_overwrites_and_moves_nothing_first() {
    let vault = Vault::with(&[
        ("Viaggio.md", "# Viaggio\n"),
        ("Viaggio/_index.md", "# Pagina\n"),
        ("Casa.md", "# Casa\n"),
        ("Casa/Cucina.md", "# Cucina\n"),
    ]);
    let mut ws = vault.open();
    let page = run(
        &mut ws,
        NOTES_SUBPAGE,
        serde_json::json!({ "doc": "Viaggio.md", "name": "Tappe" }),
    );
    assert!(
        matches!(page, Err(PluginError::AlreadyExists(_))),
        "{page:?}"
    );
    let taken = run(
        &mut ws,
        NOTES_SUBPAGE,
        serde_json::json!({ "doc": "Casa.md", "name": "Cucina" }),
    );
    assert!(
        matches!(taken, Err(PluginError::AlreadyExists(_))),
        "{taken:?}"
    );
    for name in ["  ", "a/b"] {
        let bad = run(
            &mut ws,
            NOTES_SUBPAGE,
            serde_json::json!({ "doc": "Casa.md", "name": name }),
        );
        assert!(matches!(bad, Err(PluginError::BadArgs(_))), "{bad:?}");
    }
    assert_eq!(text(&ws, "Viaggio.md"), "# Viaggio\n");
    assert_eq!(text(&ws, "Viaggio/_index.md"), "# Pagina\n");
    assert!(vault.on_disk("Casa.md"));
    assert!(!vault.on_disk("Casa/_index.md"));
    assert!(!vault.on_disk("Viaggio/Tappe.md"));
}

/// Se la creazione fallisce dopo lo spostamento — un nome che la regola dei
/// nomi nuovi rifiuta — la pagina torna dov'era, con i link.
#[test]
fn a_subpage_that_cannot_be_created_puts_the_page_back() {
    let vault = Vault::with(&[
        ("Viaggio.md", "# Viaggio\n"),
        ("Diario.md", "Vedi [[Viaggio]]."),
    ]);
    let mut ws = vault.open();
    let failed = run(
        &mut ws,
        NOTES_SUBPAGE,
        serde_json::json!({ "doc": "Viaggio.md", "name": "Tappe." }),
    );
    assert!(failed.is_err(), "{failed:?}");
    assert!(vault.on_disk("Viaggio.md"));
    assert!(!vault.on_disk("Viaggio/_index.md"));
    assert_eq!(text(&ws, "Diario.md"), "Vedi [[Viaggio]].");
    assert_eq!(readers(&ws, "Viaggio.md"), ["Diario.md"]);
}

/// IMP-6200: un nome con le barre crea la nota nelle sue cartelle, e una
/// cartella che c'è già si riusa. Un nome che risale («..») o parte dalla
/// radice del sistema non scrive niente fuori dal vault.
#[test]
fn a_note_named_with_a_path_lands_in_its_folders_and_never_outside() {
    let dir = tempfile::tempdir().expect("tempdir");
    let base = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("utf8");
    let root = base.join("vault");
    std::fs::create_dir_all(root.join("Aree")).unwrap();
    std::fs::write(root.join("Aree/esiste.md"), "x").unwrap();
    let vault = Vault { _dir: dir, root };
    let mut ws = vault.open();
    let create = |ws: &mut Workspace, name: &str| {
        run(
            ws,
            fub_features::NOTES_CREATE,
            serde_json::json!({ "name": name }),
        )
    };

    let outcome = create(&mut ws, "Aree/Eventi/prova caccia").unwrap();
    let CommandEffect::Navigate { doc } = outcome.effect else {
        panic!("creare risponde con la nota nuova")
    };
    assert_eq!(doc.as_str(), "Aree/Eventi/prova caccia.md");
    assert!(vault.on_disk("Aree/Eventi/prova caccia.md"));
    assert!(vault.on_disk("Aree/esiste.md"));

    for outside in [
        "../fuori",
        "Aree/../../fuori",
        "Aree/../../vault-gemello/fuori",
    ] {
        let refused = create(&mut ws, outside);
        assert!(refused.is_err(), "{outside}: {refused:?}");
    }
    let mut written: Vec<String> = std::fs::read_dir(&base)
        .unwrap()
        .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    written.sort();
    assert_eq!(written, ["vault"], "niente accanto al vault");
    assert!(!vault.on_disk("fuori.md"));
}

// --- I link per percorso ai file che non sono documenti ---------------------

fn moved(ws: &mut Workspace, folder: &str, to: &str) -> String {
    let args = serde_json::json!({ "folder": folder, "to": to });
    said(&run(ws, FOLDER_RENAME, args).expect("la cartella si sposta"))
}

#[test]
fn a_moved_note_keeps_its_images_and_moving_back_gives_its_text_back() {
    let body = "![](img/foto.png) ![](./img/foto.png) ![](<img/mia foto.png>) \
                [pdf](IMG/bando.PDF#page=2) ![](/img/foto.png) ![](img/assente.png) \
                [web](https://example.org/img/foto.png) ![[foto.png]] [b](b)";
    let vault = Vault::with(&[
        ("a.md", body),
        ("b.md", "b"),
        ("img/foto.png", "x"),
        ("img/mia foto.png", "y"),
        ("img/Bando.pdf", "z"),
    ]);
    let mut ws = vault.open();
    ws.rename_document(&DocId::new("a.md"), &DocId::new("sub/a.md"))
        .unwrap();
    assert_eq!(
        text(&ws, "sub/a.md"),
        "![](../img/foto.png) ![](../img/foto.png) ![](<../img/mia%20foto.png>) \
         [pdf](../img/Bando.pdf#page=2) ![](/img/foto.png) ![](img/assente.png) \
         [web](https://example.org/img/foto.png) ![[foto.png]] [b](../b.md)"
    );
    ws.rename_document(&DocId::new("sub/a.md"), &DocId::new("a.md"))
        .unwrap();
    assert_eq!(text(&ws, "a.md"), body);
}

/// Le voci si spostano una alla volta in ordine alfabetico: una nota ha
/// un'immagine che la precede e una che la segue, dentro la cartella e fuori.
#[test]
fn a_moved_folder_keeps_the_links_to_its_attachments_in_both_orders() {
    let note = "![](foto/mare.png) ![](./foto/mare.png) ![](zeta/onda.png) \
                ![](<./zeta/mia onda.png>) ![](../fuori.png) [dopo](z.md)";
    let reader = "![](P/foto/mare.png) ![](./P/zeta/onda.png) ![](/P/foto/mare.png)";
    let vault = Vault::with(&[
        ("P/m.md", note),
        ("P/z.md", "![](./foto/mare.png)"),
        ("P/foto/mare.png", "x"),
        ("P/zeta/onda.png", "y"),
        ("P/zeta/mia onda.png", "z"),
        ("fuori.png", "w"),
        ("Lettore.md", reader),
    ]);
    let mut ws = vault.open();
    moved(&mut ws, "P", "Archivio/P");
    assert_eq!(
        text(&ws, "Archivio/P/m.md"),
        note.replace("../fuori.png", "../../fuori.png")
    );
    assert_eq!(text(&ws, "Archivio/P/z.md"), "![](./foto/mare.png)");
    assert_eq!(
        text(&ws, "Lettore.md"),
        "![](Archivio/P/foto/mare.png) ![](Archivio/P/zeta/onda.png) \
         ![](/Archivio/P/foto/mare.png)"
    );

    run(&mut ws, VAULT_UNDO, serde_json::Value::Null).unwrap();
    assert_eq!(text(&ws, "P/m.md"), note);
    assert_eq!(text(&ws, "P/z.md"), "![](./foto/mare.png)");
    assert_eq!(text(&ws, "Lettore.md"), reader);
}

/// Il testo di partenza torna solo se nomina ancora il file: una cartella o
/// un'immagine che cambiano soltanto maiuscole danno il nome nuovo.
#[test]
fn a_case_only_rename_reaches_the_text_of_the_path_links() {
    let vault = Vault::with(&[
        ("foto/Mare.png", "x"),
        ("foto/nota.md", "![](mare.PNG)"),
        ("Lettore.md", "![](./foto/Mare.png)"),
    ]);
    let mut ws = vault.open();
    moved(&mut ws, "foto", "Foto");
    assert_eq!(text(&ws, "Lettore.md"), "![](Foto/Mare.png)");
    assert_eq!(text(&ws, "Foto/nota.md"), "![](mare.PNG)");
    run(&mut ws, VAULT_UNDO, serde_json::Value::Null).unwrap();
    assert_eq!(text(&ws, "Lettore.md"), "![](./foto/Mare.png)");

    for to in ["foto/tappa.png", "foto/mare.png"] {
        let from = entries_in(&ws, "foto")
            .into_iter()
            .find(|id| id.ends_with(".png"))
            .unwrap();
        ws.rename_document(&DocId::new(from), &DocId::new(to))
            .unwrap();
    }
    assert_eq!(text(&ws, "Lettore.md"), "![](foto/mare.png)");
}

/// Un testo impreciso non torna se nel frattempo nomina un altro file.
#[test]
fn an_inexact_text_is_not_restored_over_a_new_file() {
    let vault = Vault::with(&[("a.md", "![](mare.PNG) [n](altra)"), ("altra.md", "n")]);
    std::fs::write(vault.root.join("mare.png"), "x").unwrap();
    let mut ws = vault.open();
    ws.rename_document(&DocId::new("a.md"), &DocId::new("sub/a.md"))
        .unwrap();
    std::fs::write(vault.root.join("mare.PNG"), "altra").unwrap();
    ws.sync_path(&vault.root.join("mare.PNG")).unwrap();
    ws.rename_document(&DocId::new("sub/a.md"), &DocId::new("a.md"))
        .unwrap();
    assert_eq!(text(&ws, "a.md"), "![](mare.png) [n](altra)");
}

/// Un PDF accanto a una nota con lo stesso nome: chi nomina il PDF resta suo,
/// chi nomina la nota resta della nota, qualunque dei due cambi nome.
#[test]
fn a_pdf_beside_a_note_of_the_same_name_keeps_its_links() {
    let body = "[[atti/Bando.pdf]] [[ATTI/bando.PDF]] [p](atti/Bando.pdf) \
                [[atti/Bando]] [[Bando]] [n](atti/Bando.md)";
    let vault = Vault::with(&[
        ("atti/Bando.md", "nota"),
        ("atti/Bando.pdf", "pdf"),
        ("Lettore.md", body),
    ]);
    let mut ws = vault.open();
    ws.rename_document(&DocId::new("atti/Bando.md"), &DocId::new("atti/Sunto.md"))
        .unwrap();
    assert_eq!(
        text(&ws, "Lettore.md"),
        "[[atti/Bando.pdf]] [[ATTI/bando.PDF]] [p](atti/Bando.pdf) \
         [[atti/Sunto]] [[Sunto]] [n](atti/Sunto.md)"
    );

    let vault = Vault::with(&[
        ("atti/Bando.md", "nota"),
        ("atti/Bando.pdf", "pdf"),
        ("Lettore.md", body),
    ]);
    let mut ws = vault.open();
    ws.rename_document(&DocId::new("atti/Bando.pdf"), &DocId::new("atti/Testo.pdf"))
        .unwrap();
    assert_eq!(
        text(&ws, "Lettore.md"),
        "[[atti/Testo.pdf]] [[atti/Testo.pdf]] [p](atti/Testo.pdf) \
         [[atti/Bando]] [[Bando]] [n](atti/Bando.md)"
    );
}

/// Un wikilink col percorso resta col percorso, un nome resta un nome, e
/// annullando torna il testo di prima, per una nota come per un allegato. Una
/// coda contesa si allunga al percorso intero.
#[test]
fn a_wikilink_written_with_its_path_keeps_one_and_undo_gives_it_back() {
    let body = "[[Lavoro/Bandi/Uno]] [[Bandi/Uno|b]] [[Bandi/Uno.md]] [[Uno]] \
                [[Lavoro/foto/mare.png]] [[foto/mare.png]] [[mare.png]]";
    let vault = Vault::with(&[
        ("Lavoro/Bandi/Uno.md", "1"),
        ("Lavoro/Bandi/Tre.md", "3"),
        ("Vecchi/Bandi/Due.md", "2"),
        ("Lavoro/foto/mare.png", "x"),
        ("Diario.md", body),
    ]);
    let mut ws = vault.open();
    moved(&mut ws, "Lavoro", "Ufficio");
    assert_eq!(text(&ws, "Diario.md"), body.replace("Lavoro/", "Ufficio/"));
    run(&mut ws, VAULT_UNDO, serde_json::Value::Null).unwrap();
    assert_eq!(text(&ws, "Diario.md"), body);

    mv(&mut ws, "Lavoro/Bandi/Uno.md", "Lavoro/Bandi/Due.md");
    assert_eq!(
        text(&ws, "Diario.md"),
        "[[Lavoro/Bandi/Due]] [[Lavoro/Bandi/Due|b]] [[Lavoro/Bandi/Due.md]] \
         [[Lavoro/Bandi/Due]] [[Lavoro/foto/mare.png]] [[foto/mare.png]] [[mare.png]]"
    );
    assert_eq!(readers(&ws, "Lavoro/Bandi/Due.md"), ["Diario.md"]);
}

#[cfg(unix)]
fn writable(vault: &Vault, folder: &str, yes: bool) {
    use std::os::unix::fs::PermissionsExt;
    let mode = if yes { 0o755 } else { 0o555 };
    std::fs::set_permissions(
        vault.root.join(folder),
        std::fs::Permissions::from_mode(mode),
    )
    .unwrap();
}

/// Una voce che non si sposta fa tornare indietro le altre, e i link con loro.
#[cfg(unix)]
#[test]
fn a_folder_move_that_fails_half_way_leaves_every_link_as_it_was() {
    let note = "![](./foto/mare.png) ![](zeta/onda.png) ![](../fuori.png)";
    let vault = Vault::with(&[
        ("P/m.md", note),
        ("P/foto/mare.png", "x"),
        ("P/zeta/onda.png", "y"),
        ("fuori.png", "w"),
        ("Lettore.md", "![](./P/foto/mare.png)"),
    ]);
    let mut ws = vault.open();
    writable(&vault, "P/zeta", false);
    let refused = run(
        &mut ws,
        FOLDER_RENAME,
        serde_json::json!({ "folder": "P", "to": "Archivio/P" }),
    );
    writable(&vault, "P/zeta", true);
    assert!(refused.is_err(), "{refused:?}");
    assert_eq!(text(&ws, "P/m.md"), note);
    assert_eq!(text(&ws, "Lettore.md"), "![](./P/foto/mare.png)");
    assert!(!vault.on_disk("Archivio/P"));
}

/// Un lettore che non si può scrivere resta intero e si dice; gli altri si
/// riscrivono, e l'annullamento rimette anche i loro testi.
#[cfg(unix)]
#[test]
fn a_reader_that_cannot_be_written_stays_whole_and_is_named() {
    let link = "uno ![](../P/foto.png) due ![](./../P/foto.png)";
    let vault = Vault::with(&[
        ("P/foto.png", "x"),
        ("P/nota.md", "![](./foto.png)"),
        ("Chiusa/lettore.md", link),
        ("Aperta/lettore.md", link),
    ]);
    let mut ws = vault.open();
    writable(&vault, "Chiusa", false);
    let outcome = moved(&mut ws, "P", "Q");
    writable(&vault, "Chiusa", true);
    assert!(outcome.contains("«Chiusa/lettore.md»"), "{outcome}");
    assert!(outcome.contains("il nome di prima"), "{outcome}");
    assert!(!outcome.contains("I/O error"), "{outcome}");
    assert_eq!(text(&ws, "Chiusa/lettore.md"), link);
    assert_eq!(
        text(&ws, "Aperta/lettore.md"),
        "uno ![](../Q/foto.png) due ![](../Q/foto.png)"
    );
    assert_eq!(text(&ws, "Q/nota.md"), "![](./foto.png)");
    run(&mut ws, VAULT_UNDO, serde_json::Value::Null).unwrap();
    for reader in ["Chiusa/lettore.md", "Aperta/lettore.md"] {
        assert_eq!(text(&ws, reader), link, "{reader}");
    }
    assert_eq!(text(&ws, "P/nota.md"), "![](./foto.png)");
}

// --- Rinomine e ritorno: il testo di chi scrive ----------------------------

pub(crate) fn mv(ws: &mut Workspace, from: &str, to: &str) {
    ws.rename_document(&DocId::new(from), &DocId::new(to))
        .unwrap_or_else(|error| panic!("{from} -> {to}: {error}"));
}

/// `a.md` va in `sub/` e torna: com'è nel posto nuovo, e che torni uguale.
pub(crate) fn there_and_back(body: &str, moved: &str) {
    let vault = Vault::with(&[
        ("a.md", body),
        ("b.md", "b"),
        ("img/foto.png", "x"),
        ("img/foto_1.png", "x"),
        ("img/a(b.png", "x"),
    ]);
    let mut ws = vault.open();
    mv(&mut ws, "a.md", "sub/a.md");
    assert_eq!(text(&ws, "sub/a.md"), moved, "spostata: {body:?}");
    mv(&mut ws, "sub/a.md", "a.md");
    assert_eq!(text(&ws, "a.md"), body, "tornata");
}

/// Un riferimento per nome si riscrive nella sua definizione, una volta sola
/// quanti che siano i riferimenti.
#[test]
fn a_reference_link_is_rewritten_in_its_definition() {
    for (body, moved) in [
        (
            "![foto]\n\n[foto]: img/foto.png\n",
            "![foto]\n\n[foto]: ../img/foto.png\n",
        ),
        (
            "[uno][r] ![due][r] [R][] [r]\n\n  [r]:   <./img/foto.png>  'Il titolo'\n\nUn paragrafo che allunga la nota: comrak risolve pochi riferimenti in una nota corta.",
            "[uno][r] ![due][r] [R][] [r]\n\n  [r]:   <../img/foto.png>  'Il titolo'\n\nUn paragrafo che allunga la nota: comrak risolve pochi riferimenti in una nota corta.",
        ),
        (
            "[b][n] [x](b.md)\n\n[n]: b.md \"t\"\n[n]: img/foto.png\n[mai]: img/foto.png\n",
            "[b][n] [x](../b.md)\n\n[n]: ../b.md \"t\"\n[n]: img/foto.png\n[mai]: img/foto.png\n",
        ),
        (
            "> ![f][q]\n>\n> [q]: img/foto.png\n\n- ![f][l]\n\n  [l]: img/foto_1.png\n",
            "> ![f][q]\n>\n> [q]: ../img/foto.png\n\n- ![f][l]\n\n  [l]: ../img/foto_1.png\n",
        ),
    ] {
        there_and_back(body, moved);
    }
}

#[test]
fn renaming_a_note_reaches_the_reference_links_that_cite_it() {
    let body = "[uno][r], [due][r] e [r]\n\n[r]: ./cap/Vecchia.md#Parte 'titolo'\n\nUn paragrafo che allunga la nota: comrak risolve pochi riferimenti in una nota corta.";
    let vault = Vault::with(&[("a.md", body), ("cap/Vecchia.md", "# Parte\n")]);
    let mut ws = vault.open();
    let report = ws
        .rename_document(&DocId::new("cap/Vecchia.md"), &DocId::new("cap/Nuova.md"))
        .unwrap();
    assert_eq!(report.links_rewritten, Some(3));
    assert_eq!(
        text(&ws, "a.md"),
        "[uno][r], [due][r] e [r]\n\n[r]: cap/Nuova.md#Parte 'titolo'\n\nUn paragrafo che allunga la nota: comrak risolve pochi riferimenti in una nota corta."
    );
    mv(&mut ws, "cap/Nuova.md", "cap/Vecchia.md");
    assert_eq!(text(&ws, "a.md"), body);
}

#[test]
fn a_folder_with_a_reference_link_moves_and_the_undo_gives_the_text_back() {
    let body = "![f][r] ![g][s]\n\n[r]: ../img/foto.png\n[s]: ./dentro.png\n";
    let vault = Vault::with(&[
        ("P/m.md", body),
        ("P/dentro.png", "y"),
        ("img/foto.png", "x"),
    ]);
    let mut ws = vault.open();
    moved(&mut ws, "P", "Q/P");
    assert_eq!(
        text(&ws, "Q/P/m.md"),
        body.replace("../img/foto.png", "../../img/foto.png")
    );
    run(&mut ws, VAULT_UNDO, serde_json::Value::Null).unwrap();
    assert_eq!(text(&ws, "P/m.md"), body);
}

/// Un link che il formato non sa riscrivere (l'etichetta `SS` di una
/// definizione `ß`, e due definizioni dello stesso file) resta com'è e si
/// nomina; il resto della nota si riscrive.
#[test]
fn a_link_that_cannot_be_rewritten_is_named_and_does_not_stop_the_move() {
    let body = "![](foto.png) ![f][SS]\n\n[ß]: foto.png\n[t]: foto.png\n";
    let vault = Vault::with(&[("a.md", body), ("foto.png", "x"), ("b.md", "[a](a.md)")]);
    let mut ws = vault.open();
    let error = ws
        .rename_document(&DocId::new("a.md"), &DocId::new("sub/a.md"))
        .expect_err("il collegamento rimasto si dice");
    assert!(error.to_string().contains("sub/a.md"), "{error}");
    assert_eq!(
        text(&ws, "sub/a.md"),
        body.replace("](foto.png)", "](../foto.png)")
    );
    assert_eq!(text(&ws, "b.md"), "[a](sub/a.md)");
}

/// Il testo ricordato è quello scritto nel file, non quello decodificato.
#[test]
fn the_text_that_comes_back_is_the_one_written_in_the_file() {
    for (body, moved) in [
        ("![](img/foto\\_1.png)", "![](../img/foto_1.png)"),
        ("![](img/a\\(b.png)", "![](../img/a%28b.png)"),
        ("![](img/foto&#46;png)", "![](../img/foto.png)"),
        (
            "[![](img/foto\\.png)](b\\.md)",
            "[![](../img/foto.png)](../b.md)",
        ),
        (
            "![f][r]\n\n[r]: img/foto\\_1.png\n",
            "![f][r]\n\n[r]: ../img/foto_1.png\n",
        ),
    ] {
        there_and_back(body, moved);
    }

    let body = "![](../P/foto\\_1.png) ![](foto&#95;1.png) ![](../img/a\\(b.png)";
    let vault = Vault::with(&[
        ("P/m.md", body),
        ("P/foto_1.png", "x"),
        ("img/a(b.png", "y"),
    ]);
    let mut ws = vault.open();
    moved(&mut ws, "P", "Q/R");
    moved(&mut ws, "Q", "Z/Q");
    run(&mut ws, VAULT_UNDO, serde_json::Value::Null).unwrap();
    run(&mut ws, VAULT_UNDO, serde_json::Value::Null).unwrap();
    assert_eq!(text(&ws, "P/m.md"), body);
}

/// Ogni testo torna al suo link, anche quando a metà strada due link hanno lo
/// stesso: quello che era rotto resta com'era.
#[test]
fn each_link_gets_its_own_text_back() {
    let body = "[x](nuova.png) [y](./vecchia.png)";
    let vault = Vault::with(&[("a.md", body), ("vecchia.png", "x")]);
    let mut ws = vault.open();
    mv(&mut ws, "vecchia.png", "nuova.png");
    assert_eq!(text(&ws, "a.md"), "[x](nuova.png) [y](nuova.png)");
    mv(&mut ws, "nuova.png", "vecchia.png");
    assert_eq!(text(&ws, "a.md"), body);
    // Passando per un terzo nome il link una volta rotto segue il file.
    mv(&mut ws, "vecchia.png", "nuova.png");
    mv(&mut ws, "nuova.png", "terza.png");
    assert_eq!(text(&ws, "a.md"), "[x](terza.png) [y](terza.png)");
    mv(&mut ws, "terza.png", "vecchia.png");
    assert_eq!(text(&ws, "a.md"), "[x](vecchia.png) [y](./vecchia.png)");

    let body = "[x](Nuova.md) [y](./Vecchia)";
    let vault = Vault::with(&[("a.md", body), ("Vecchia.md", "x")]);
    let mut ws = vault.open();
    mv(&mut ws, "Vecchia.md", "Nuova.md");
    assert_eq!(text(&ws, "a.md"), "[x](Nuova.md) [y](Nuova.md)");
    mv(&mut ws, "Nuova.md", "Vecchia.md");
    assert_eq!(text(&ws, "a.md"), body);

    // Un link rotto che dal posto nuovo trova per caso un file.
    let body = "![](foto.png) ![](img/foto.png)";
    let vault = Vault::with(&[("a.md", body), ("img/foto.png", "x"), ("sub/foto.png", "y")]);
    let mut ws = vault.open();
    mv(&mut ws, "a.md", "sub/a.md");
    assert_eq!(text(&ws, "sub/a.md"), "![](foto.png) ![](../img/foto.png)");
    mv(&mut ws, "sub/a.md", "a.md");
    assert_eq!(text(&ws, "a.md"), body);
}

/// Un nome con i due punti non deve leggersi come lo schema di un indirizzo.
#[cfg(unix)]
#[test]
fn a_name_with_a_colon_stays_a_path() {
    for name in ["nota:1.png", "nota:1.md"] {
        let body = format!("[x](img/{name})");
        let file = format!("img/{name}");
        let vault = Vault::with(&[("a.md", &body), (&file, "x")]);
        let mut ws = vault.open();
        mv(&mut ws, "a.md", "img/a.md");
        assert_eq!(text(&ws, "img/a.md"), format!("[x](./{name})"));
        mv(&mut ws, "img/a.md", "a.md");
        assert_eq!(text(&ws, "a.md"), body);
    }
}

/// L'estensione scritta nomina il file che c'è, qualunque sia: la nota accanto
/// non se lo prende, né cambiando nome trascina il link.
#[test]
fn a_file_beside_a_note_keeps_its_links_whatever_its_extension() {
    let body = "[[x/B.doc]] [[x/B.xls]] [[x/B.ods]] [[x/B.txt]] [p](x/B.doc) \
                [[y/x/B.doc]] [[x/v1.2]] [q](x/v1.2) [[x/B]] [[x/B.md]]";
    let vault = Vault::with(&[
        ("a.md", body),
        ("x/B.md", "n"),
        ("x/B.doc", "1"),
        ("x/B.xls", "1"),
        ("x/B.ods", "1"),
        ("x/B.txt", "1"),
        ("x/v1.md", "1"),
        ("x/v1.2.md", "12"),
    ]);
    let mut ws = vault.open();
    mv(&mut ws, "x/v1.md", "x/uno.md");
    assert_eq!(text(&ws, "a.md"), body);
    mv(&mut ws, "x/B.md", "x/Sunto.md");
    assert_eq!(
        text(&ws, "a.md"),
        body.replace("[[x/B]] [[x/B.md]]", "[[x/Sunto]] [[x/Sunto.md]]")
    );
}

/// Un link già giusto non cambia, anche se la cartella è scritta in altro caso,
/// che la nota si sposti prima o dopo l'immagine.
#[test]
fn a_link_that_is_right_but_for_the_case_of_its_folder_is_left_alone() {
    let body = "![](Foto/mare.png) ![](foto/MARE.png)";
    let vault = Vault::with(&[("P/a.md", body), ("P/foto/mare.png", "x"), ("P/z.md", body)]);
    let mut ws = vault.open();
    moved(&mut ws, "P", "Q/P");
    for note in ["Q/P/a.md", "Q/P/z.md"] {
        assert_eq!(text(&ws, note), body, "{note}");
    }
    run(&mut ws, VAULT_UNDO, serde_json::Value::Null).unwrap();
    for note in ["P/a.md", "P/z.md"] {
        assert_eq!(text(&ws, note), body, "{note}");
    }
    // Una cartella che cambia solo il caso si aggiorna, com'è sempre stato.
    moved(&mut ws, "P/foto", "P/FOTO");
    assert_eq!(text(&ws, "P/a.md"), "![](FOTO/mare.png) ![](FOTO/mare.png)");
}
