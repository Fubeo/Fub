#![cfg(feature = "backup")]
//! Backup locale end-to-end: snapshot nello spazio plugin, ripristino note mancanti.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

use camino::Utf8PathBuf;
use fub_abi::command::InvokeMode;
use fub_abi::edit::WriteBase;
use fub_abi::event::Actor;
use fub_abi::model::DocId;
use fub_abi::settings::SettingValue;
use fub_abi::traits::{PluginManifest, ViewInstance};
use fub_abi::ui::{ActionId, UiAction, UiKind, UiNode, ViewUpdate};
use fub_features::{
    BackupCommands, BackupView, BACKUP_ATTACHMENTS_KEY, BACKUP_ID, BACKUP_KEEP_KEY, BACKUP_VIEW,
    VAULT_BACKUP, VAULT_BACKUP_RESTORE,
};
use fub_format_markdown::MarkdownProvider;
use fub_kernel::{FormatRegistry, Workspace};

struct Vault {
    _dir: tempfile::TempDir,
    root: Utf8PathBuf,
}

impl Vault {
    fn new() -> Self {
        let dir = tempfile::tempdir().expect("tempdir");
        let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("utf8");
        Vault { _dir: dir, root }
    }

    fn put(&self, rel: &str, body: &str) {
        let path = self.root.join(rel);
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).unwrap();
        }
        std::fs::write(path, body).unwrap();
    }

    fn open(&self) -> Workspace {
        self.open_at(Arc::new(fub_kernel::time::SystemClock))
    }

    /// Il vault con un orologio scelto: i backup prendono il nome dal giorno.
    fn open_at(&self, clock: Arc<dyn fub_kernel::time::Clock>) -> Workspace {
        let mut registry = FormatRegistry::new();
        registry
            .register(MarkdownProvider::boxed())
            .expect("nessun conflitto di estensioni");
        // Un formato che legge byte, come quello dei `.docx` nell'app: i suoi
        // file stanno nel vault accanto alle note, e non sono testo.
        registry
            .register(fub_testkit::SampleExtractor::by_extension("docx").boxed())
            .expect("nessun conflitto di estensioni");
        let mut ws = Workspace::new(&self.root, registry)
            .expect("l'apertura del vault riesce")
            .with_clock(clock);
        ws.register_plugin(
            PluginManifest::core(BACKUP_ID, BACKUP_ID)
                .speaking("it", fub_features::backup::catalog())
                .configuring(fub_features::backup::settings()),
            fub_kernel::Trust::Core,
        )
        .expect("dichiarato");
        ws.register_view_provider(BACKUP_ID, Box::new(BackupView))
            .expect("view");
        ws.register_command_provider(BACKUP_ID, Box::new(BackupCommands))
            .expect("comandi");
        ws.reindex().expect("reindex");
        ws
    }
}

fn titles(tree: &UiNode) -> Vec<String> {
    fn walk(node: &UiNode, out: &mut Vec<String>) {
        match &node.kind {
            UiKind::ListItem { title, .. } => out.push(format!("{title}")),
            UiKind::Stack { children, .. } => children.iter().for_each(|c| walk(c, out)),
            UiKind::List { items } => items.iter().for_each(|c| walk(c, out)),
            _ => {}
        }
    }
    let mut out = Vec::new();
    walk(tree, &mut out);
    out
}

#[test]
fn backup_and_restore_deleted_notes() {
    let vault = Vault::new();
    vault.put("Inbox/a.md", "# A\n");
    vault.put("b.md", "# B\n");
    let mut ws = vault.open();

    ws.invoke_command(
        VAULT_BACKUP,
        serde_json::json!({}),
        InvokeMode::Apply,
        Actor::User,
    )
    .expect("backup");

    let tree = ws.render_view(&ViewInstance::only(BACKUP_VIEW)).unwrap();
    let titles = titles(&tree);
    assert!(titles.iter().any(|t| t.contains("2 file")), "{titles:?}");

    ws.delete_document(&DocId::new("Inbox/a.md"))
        .expect("cestina");
    assert!(
        ws.read_source(&DocId::new("Inbox/a.md")).is_err(),
        "cestinata"
    );

    let id = titles
        .iter()
        .find_map(|t| t.split_whitespace().next().map(str::to_string))
        .expect("id snapshot");
    ws.invoke_command(
        VAULT_BACKUP_RESTORE,
        serde_json::json!({ "id": id }),
        InvokeMode::Apply,
        Actor::User,
    )
    .expect("restore");

    let src = ws
        .read_source(&DocId::new("Inbox/a.md"))
        .expect("ripristinata");
    assert!(src.contains("# A"), "{src}");
}

/// **Un file dello snapshot che non si legge ferma il ripristino, prima che
/// crei qualcosa.** Veniva saltato: il ripristino riportava meno note dicendo
/// di esserci riuscito, e chi l'aveva chiesto non sapeva quale mancava.
#[cfg(unix)]
#[test]
fn an_unreadable_snapshot_file_stops_the_restore() {
    use std::os::unix::fs::PermissionsExt;

    let vault = Vault::new();
    vault.put("a.md", "# A\n");
    vault.put("b.md", "# B\n");
    let mut ws = vault.open();
    ws.invoke_command(
        VAULT_BACKUP,
        serde_json::json!({}),
        InvokeMode::Apply,
        Actor::User,
    )
    .expect("backup");
    let tree = ws.render_view(&ViewInstance::only(BACKUP_VIEW)).unwrap();
    let id = titles(&tree)
        .iter()
        .find_map(|t| t.split_whitespace().next().map(str::to_string))
        .expect("id snapshot");
    ws.delete_document(&DocId::new("a.md")).expect("cestina");
    ws.delete_document(&DocId::new("b.md")).expect("cestina");

    let copy = vault
        .root
        .join(".fub/plugins")
        .join(BACKUP_ID)
        .join(&id)
        .join("a.md");
    let set = |mode| {
        std::fs::set_permissions(&copy, std::fs::Permissions::from_mode(mode))
            .expect("permessi della copia")
    };
    set(0o000);
    if std::fs::read(&copy).is_ok() {
        // Chi gira da root legge lo stesso: il guasto non si riproduce.
        set(0o644);
        return;
    }
    let restored = ws.invoke_command(
        VAULT_BACKUP_RESTORE,
        serde_json::json!({ "id": id }),
        InvokeMode::Apply,
        Actor::User,
    );
    set(0o644);

    assert!(restored.is_err(), "{restored:?}");
    assert!(
        ws.read_source(&DocId::new("b.md")).is_err(),
        "un ripristino fermato non crea niente a metà"
    );
}

/// I byte di un `.docx` dentro lo snapshot, sul disco: «Backup ora» con un
/// documento binario nel vault crea lo snapshot (prima falliva con «il file
/// non è UTF-8» e non ne creava nessuno, IMP-111), e il ripristino lo riporta
/// byte per byte insieme alla nota di testo.
#[test]
fn a_docx_in_the_vault_is_backed_up_and_restored_byte_for_byte() {
    let vault = Vault::new();
    let docx: &[u8] = b"PK\x03\x04\x14\x00\x06\x00\xb4\xff\x00\x80word/document.xml";
    let note = "# Indice\r\nvedi il documento\r\n";
    vault.put("Note/index.md", note);
    std::fs::create_dir_all(vault.root.join("Documenti")).unwrap();
    std::fs::write(vault.root.join("Documenti/Protetto.docx"), docx).unwrap();
    let mut ws = vault.open();

    let tree = run_from_the_panel(&mut ws);
    let json = serde_json::to_string(&tree).unwrap();
    assert!(!json.contains("failed"), "{json}");
    let id = titles(&tree)
        .iter()
        .find_map(|t| t.split_whitespace().next().map(str::to_string))
        .expect("uno snapshot");
    let copy = vault.root.join(".fub/plugins").join(BACKUP_ID).join(&id);
    assert_eq!(
        std::fs::read(copy.join("Documenti/Protetto.docx")).unwrap(),
        docx
    );
    assert_eq!(
        std::fs::read(copy.join("Note/index.md")).unwrap(),
        note.as_bytes()
    );

    ws.delete_document(&DocId::new("Documenti/Protetto.docx"))
        .expect("cestina");
    ws.delete_document(&DocId::new("Note/index.md"))
        .expect("cestina");
    ws.invoke_command(
        VAULT_BACKUP_RESTORE,
        serde_json::json!({ "id": id }),
        InvokeMode::Apply,
        Actor::User,
    )
    .expect("restore");
    assert_eq!(
        std::fs::read(vault.root.join("Documenti/Protetto.docx")).unwrap(),
        docx
    );
    assert_eq!(
        std::fs::read(vault.root.join("Note/index.md")).unwrap(),
        note.as_bytes()
    );
}

/// **Un file che non si legge non ferma il backup degli altri.** Il backup va
/// avanti, lo snapshot nasce con ciò che si è potuto copiare, e il pannello
/// nomina il file saltato con una frase, non col messaggio del sistema.
#[cfg(unix)]
#[test]
fn an_unreadable_file_is_skipped_and_named_not_the_whole_backup() {
    use std::os::unix::fs::PermissionsExt;

    let vault = Vault::new();
    vault.put("a.md", "# A\n");
    vault.put("b.md", "# B\n");
    vault.put("c.md", "# C\n");
    let mut ws = vault.open();
    let locked = vault.root.join("b.md");
    let set = |mode| {
        std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(mode)).expect("permessi")
    };
    set(0o000);
    if std::fs::read(&locked).is_ok() {
        // Chi gira da root legge lo stesso: il guasto non si riproduce.
        set(0o644);
        return;
    }
    let outcome = ws.invoke_command(
        VAULT_BACKUP,
        serde_json::json!({}),
        InvokeMode::Apply,
        Actor::User,
    );
    let tree = run_from_the_panel(&mut ws);
    set(0o644);

    let outcome = outcome.expect("il backup va avanti");
    let partial = outcome.partial.expect("dice che non ha copiato tutto");
    assert_eq!((partial.attempted, partial.done), (3, 2));
    assert_eq!(
        partial.failures[0].subject.as_ref().map(DocId::as_str),
        Some("b.md")
    );
    let json = serde_json::to_string(&tree).unwrap();
    assert!(json.contains("b.md"), "il file saltato si nomina: {json}");
    assert!(!json.contains("I/O"), "niente messaggio da log: {json}");
    assert!(
        !json.contains("os error"),
        "niente messaggio da log: {json}"
    );
    assert!(
        titles(&tree).iter().any(|t| t.contains("2 file")),
        "lo snapshot c'è, con ciò che si è copiato: {:?}",
        titles(&tree)
    );
}

/// Toglie e ridà il permesso di leggere ai file del vault: il guasto di un file
/// bloccato. `None` quando chi gira legge lo stesso (root): il caso non si
/// riproduce.
#[cfg(unix)]
fn lock(vault: &Vault, rels: &[&str], locked: bool) -> Option<()> {
    use std::os::unix::fs::PermissionsExt;
    for rel in rels {
        let path = vault.root.join(rel);
        let mode = if locked { 0o000 } else { 0o644 };
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(mode)).expect("permessi");
        if locked && std::fs::read(&path).is_ok() {
            lock(vault, rels, false);
            return None;
        }
    }
    Some(())
}

/// Le note cestinate e poi ripristinate dallo snapshot `id`, col testo che
/// tornano ad avere.
#[cfg(unix)]
fn restored(ws: &mut Workspace, id: &str, docs: &[&str]) -> Vec<String> {
    for doc in docs {
        ws.delete_document(&DocId::new(*doc)).expect("cestina");
    }
    ws.invoke_command(
        VAULT_BACKUP_RESTORE,
        serde_json::json!({ "id": id }),
        InvokeMode::Apply,
        Actor::User,
    )
    .expect("restore");
    docs.iter()
        .map(|doc| ws.read_source(&DocId::new(*doc)).expect("ripristinata"))
        .collect()
}

/// **Un backup con file saltati non cancella la copia completa di oggi.** Il
/// secondo backup del giorno sostituiva lo snapshot del mattino anche quando
/// un file non si leggeva: la sua sola copia se ne andava con la cartella
/// vecchia, mentre l'avviso diceva che gli snapshot di prima restavano tutti.
/// Ora la copia di prima del file saltato passa nello snapshot nuovo, e
/// l'avviso dice proprio questo.
#[cfg(unix)]
#[test]
fn a_partial_backup_keeps_the_morning_copy_of_the_skipped_file() {
    let vault = Vault::new();
    vault.put("a.md", "# A\n");
    vault.put("b.md", "# B\n");
    vault.put("c.md", "# C\n");
    let clock = Arc::new(Days(AtomicU64::new(1_789_905_600_000)));
    let mut ws = vault.open_at(clock);
    ws.invoke_command(
        VAULT_BACKUP,
        serde_json::json!({}),
        InvokeMode::Apply,
        Actor::User,
    )
    .expect("il backup del mattino");
    ws.write_document(&DocId::new("a.md"), "# A della sera\n", WriteBase::Dictated)
        .expect("la sera");
    if lock(&vault, &["b.md"], true).is_none() {
        return;
    }
    let tree = run_from_the_panel(&mut ws);
    lock(&vault, &["b.md"], false);

    let json = serde_json::to_string(&tree).unwrap();
    assert!(json.contains("b.md"), "il file saltato si nomina: {json}");
    assert!(
        json.contains("copia di prima"),
        "l'avviso dice dove sta la copia del file saltato: {json}"
    );
    assert!(
        !json.contains("restano tutti"),
        "lo snapshot del mattino non resta com'era, e l'avviso non lo dice: {json}"
    );
    assert!(
        titles(&tree).iter().any(|t| t.contains("3 file")),
        "lo snapshot ha ancora tutte le note: {:?}",
        titles(&tree)
    );
    assert_eq!(
        restored(&mut ws, "2026-09-20", &["a.md", "b.md", "c.md"]),
        ["# A della sera\n", "# B\n", "# C\n"],
        "la sera per ciò che si è letto, il mattino per il file saltato"
    );
}

/// **Un backup che non legge niente non svuota lo snapshot di oggi.** Con
/// zero file copiati, lo snapshot pieno del mattino diventava vuoto.
#[cfg(unix)]
#[test]
fn a_backup_that_reads_nothing_keeps_todays_full_snapshot() {
    let vault = Vault::new();
    vault.put("a.md", "# A\n");
    vault.put("b.md", "# B\n");
    let clock = Arc::new(Days(AtomicU64::new(1_789_905_600_000)));
    let mut ws = vault.open_at(clock);
    ws.invoke_command(
        VAULT_BACKUP,
        serde_json::json!({}),
        InvokeMode::Apply,
        Actor::User,
    )
    .expect("il backup del mattino");
    if lock(&vault, &["a.md", "b.md"], true).is_none() {
        return;
    }
    let tree = run_from_the_panel(&mut ws);
    lock(&vault, &["a.md", "b.md"], false);

    assert!(
        titles(&tree).iter().any(|t| t.contains("2 file")),
        "lo snapshot non si svuota: {:?}",
        titles(&tree)
    );
    assert_eq!(
        restored(&mut ws, "2026-09-20", &["a.md", "b.md"]),
        ["# A\n", "# B\n"]
    );
}

/// **Se la copia di prima del file saltato non si rilegge, lo snapshot di
/// oggi resta com'era.** Il backup si ferma con un errore che nomina il file
/// e dice che lo snapshot di prima c'è ancora: meglio niente di nuovo che uno
/// snapshot nuovo che ha perso l'unica copia.
#[cfg(unix)]
#[test]
fn a_partial_backup_whose_earlier_copy_is_damaged_leaves_today_as_it_was() {
    let vault = Vault::new();
    vault.put("a.md", "# A\n");
    vault.put("b.md", "# B\n");
    let clock = Arc::new(Days(AtomicU64::new(1_789_905_600_000)));
    let mut ws = vault.open_at(clock);
    ws.invoke_command(
        VAULT_BACKUP,
        serde_json::json!({}),
        InvokeMode::Apply,
        Actor::User,
    )
    .expect("il backup del mattino");
    let morning = vault
        .root
        .join(".fub/plugins")
        .join(BACKUP_ID)
        .join("2026-09-20");
    std::fs::write(morning.join("b.md"), "# B alterata\n").unwrap();
    ws.write_document(&DocId::new("a.md"), "# A della sera\n", WriteBase::Dictated)
        .expect("la sera");
    if lock(&vault, &["b.md"], true).is_none() {
        return;
    }
    let tree = run_from_the_panel(&mut ws);
    lock(&vault, &["b.md"], false);

    let json = serde_json::to_string(&tree).unwrap();
    assert!(json.contains("b.md"), "l'errore nomina il file: {json}");
    assert!(
        json.contains("resta com'era"),
        "l'errore dice che lo snapshot di prima c'è ancora: {json}"
    );
    assert_eq!(snapshot_dirs(&vault), ["2026-09-20"], "niente di nuovo");
    assert_eq!(
        std::fs::read_to_string(morning.join("a.md")).unwrap(),
        "# A\n",
        "lo snapshot del mattino resta com'era"
    );
}

/// «Backup ora» dal pannello, come lo preme chi usa Fub: l'albero che torna.
fn run_from_the_panel(ws: &mut Workspace) -> UiNode {
    let update = ws
        .view_action(
            &ViewInstance::only(BACKUP_VIEW),
            UiAction {
                action: ActionId("run".into()),
                payload: serde_json::Value::Null,
                fields: Vec::new(),
            },
        )
        .expect("view_action");
    match update {
        ViewUpdate::Replace { root } => root,
        other => panic!("il pannello si ridisegna: {other:?}"),
    }
}

#[test]
fn dry_run_not_writes() {
    let vault = Vault::new();
    vault.put("a.md", "# A\n");
    let mut ws = vault.open();
    ws.invoke_command(
        VAULT_BACKUP,
        serde_json::json!({}),
        InvokeMode::DryRun,
        Actor::User,
    )
    .expect("dry_run");
    let tree = ws.render_view(&ViewInstance::only(BACKUP_VIEW)).unwrap();
    let titles = titles(&tree);
    assert!(
        titles.is_empty(),
        "dry-run non deve lasciare snapshot: {titles:?}"
    );
}

#[test]
fn the_commands_are_in_the_record() {
    let vault = Vault::new();
    let ws = vault.open();
    let ids: Vec<String> = ws.commands().into_iter().map(|c| c.id).collect();
    assert!(ids.contains(&VAULT_BACKUP.to_string()), "{ids:?}");
    assert!(ids.contains(&VAULT_BACKUP_RESTORE.to_string()), "{ids:?}");
}

/// Lancia `vault.backup` e torna l'id dell'unico snapshot.
fn backed_up(ws: &mut Workspace) -> String {
    ws.invoke_command(
        VAULT_BACKUP,
        serde_json::json!({}),
        InvokeMode::Apply,
        Actor::User,
    )
    .expect("backup");
    titles(&ws.render_view(&ViewInstance::only(BACKUP_VIEW)).unwrap())
        .iter()
        .find_map(|t| t.split_whitespace().next().map(str::to_string))
        .expect("id snapshot")
}

fn restore_from(ws: &mut Workspace, id: &str) {
    ws.invoke_command(
        VAULT_BACKUP_RESTORE,
        serde_json::json!({ "id": id }),
        InvokeMode::Apply,
        Actor::User,
    )
    .expect("restore");
}

/// **Nello snapshot c'è ogni file del vault, non solo ciò che si legge come
/// nota.** Un PDF, un file che nessuno riconosce e una nota in Latin-1 non
/// stanno nell'indice dei documenti: il backup li lasciava fuori senza dirlo, e
/// cancellati non tornavano più.
#[test]
fn attachments_and_notes_that_are_not_utf8_come_back_too() {
    let files: [(&str, &[u8]); 3] = [
        ("Allegati/doc.pdf", b"%PDF-1.7\n\xe2\xe3\xcf\xd3"),
        ("Allegati/dati.sconosciuto", b"\x00\x01\xff"),
        ("latin1.md", b"# Caff\xe8\n"),
    ];
    let vault = Vault::new();
    vault.put("a.md", "# A\n");
    std::fs::create_dir_all(vault.root.join("Allegati")).unwrap();
    for (path, bytes) in files {
        std::fs::write(vault.root.join(path), bytes).unwrap();
    }
    let mut ws = vault.open();
    let id = backed_up(&mut ws);

    for (path, _) in files {
        std::fs::remove_file(vault.root.join(path)).unwrap();
    }
    ws.reindex().expect("reindex");
    restore_from(&mut ws, &id);

    for (path, bytes) in files {
        assert_eq!(
            std::fs::read(vault.root.join(path)).ok().as_deref(),
            Some(bytes),
            "{path}"
        );
    }
}

/// Una nota copiata quando era UTF-8 e che adesso non lo è più **c'è**: il suo
/// nome non è libero. Creduto libero, il ripristino creava le note prima di lei
/// e si fermava a metà.
#[test]
fn a_note_that_stopped_being_utf8_does_not_stop_the_restore() {
    let vault = Vault::new();
    vault.put("a.md", "# A\n");
    vault.put("b.md", "# B\n");
    vault.put("c.md", "# C\n");
    let mut ws = vault.open();
    let id = backed_up(&mut ws);

    std::fs::write(vault.root.join("b.md"), b"# Caff\xe8\n").unwrap();
    std::fs::remove_file(vault.root.join("a.md")).unwrap();
    std::fs::remove_file(vault.root.join("c.md")).unwrap();
    ws.reindex().expect("reindex");
    restore_from(&mut ws, &id);

    assert_eq!(std::fs::read(vault.root.join("a.md")).unwrap(), b"# A\n");
    assert_eq!(
        std::fs::read(vault.root.join("b.md")).unwrap(),
        b"# Caff\xe8\n"
    );
    assert_eq!(std::fs::read(vault.root.join("c.md")).unwrap(), b"# C\n");
}

/// **Un file che c'è ma che il vault non guarda non ferma il ripristino.** Una
/// cartella entrata nel `.gitignore` dopo il backup non sta più nell'anagrafe:
/// i suoi nomi sembravano liberi, il primo fermava tutto a metà, e le note
/// dopo di lui non tornavano più, a ogni tentativo.
#[test]
fn a_file_the_vault_does_not_look_at_does_not_stop_the_restore() {
    let vault = Vault::new();
    vault.put("a.md", "# A\n");
    vault.put("bozze/b.md", "# B\n");
    vault.put("c.md", "# C\n");
    let mut ws = vault.open();
    let id = backed_up(&mut ws);

    vault.put("bozze/b.md", "# B più nuova\n");
    vault.put(".gitignore", "bozze/\n");
    std::fs::remove_file(vault.root.join("a.md")).unwrap();
    std::fs::remove_file(vault.root.join("c.md")).unwrap();
    drop(ws);
    let mut ws = vault.open();
    let outcome = ws
        .invoke_command(
            VAULT_BACKUP_RESTORE,
            serde_json::json!({ "id": id }),
            InvokeMode::Apply,
            Actor::User,
        )
        .expect("restore");

    let read = |path: &str| std::fs::read_to_string(vault.root.join(path)).unwrap();
    assert_eq!(read("a.md"), "# A\n");
    assert_eq!(read("c.md"), "# C\n");
    assert_eq!(read("bozze/b.md"), "# B più nuova\n", "non si sovrascrive");
    let said = outcome.notify.expect("un esito").to_string();
    assert!(said.contains("Ripristinati 2 file"), "{said}");
}

/// «Ripristina» dal pannello dice che cosa ha fatto: con tutti i file al loro
/// posto il clic finiva nel silenzio, e non si distingueva da un clic perso.
#[test]
fn the_panel_says_what_a_restore_did() {
    let vault = Vault::new();
    vault.put("a.md", "# A\n");
    vault.put("b.md", "# B\n");
    let mut ws = vault.open();
    let id = backed_up(&mut ws);
    let press = |ws: &mut Workspace| {
        let update = ws
            .view_action(
                &ViewInstance::only(BACKUP_VIEW),
                UiAction {
                    action: ActionId("restore".into()),
                    payload: serde_json::json!({ "id": id }),
                    fields: Vec::new(),
                },
            )
            .expect("view_action");
        serde_json::to_string(&update).unwrap()
    };
    std::fs::remove_file(vault.root.join("b.md")).unwrap();
    ws.reindex().expect("reindex");
    let one = press(&mut ws);
    assert!(one.contains("Ripristinati 1 file"), "{one}");
    let none = press(&mut ws);
    assert!(none.contains("Ripristinati 0 file"), "{none}");
}

/// **Il backup riuscito resta riuscito anche se la copia vecchia non se ne
/// va.** Il manifest nomina già quella nuova: dire «non riuscito» faceva
/// credere di non avere una copia che c'è.
#[cfg(unix)]
#[test]
fn an_old_copy_that_cannot_be_removed_does_not_fail_the_backup() {
    use std::os::unix::fs::PermissionsExt;

    let vault = Vault::new();
    vault.put("a.md", "# A\n");
    let mut ws = vault.open();
    let id = backed_up(&mut ws);
    let old = vault.root.join(".fub/plugins").join(BACKUP_ID).join(&id);
    let mode = |bits| {
        std::fs::set_permissions(&old, std::fs::Permissions::from_mode(bits)).unwrap();
    };
    mode(0o555);
    if std::fs::write(old.join("prova"), b"").is_ok() {
        return; // chi gira come root scrive comunque: non c'è guasto da provare
    }
    vault.put("b.md", "# B\n");
    ws.reindex().expect("reindex");
    let outcome = ws.invoke_command(
        VAULT_BACKUP,
        serde_json::json!({}),
        InvokeMode::Apply,
        Actor::User,
    );
    mode(0o755);

    let said = outcome.expect("il backup c'è").notify.unwrap().to_string();
    assert!(said.contains("Salvati 2 file"), "{said}");
    std::fs::remove_file(vault.root.join("b.md")).unwrap();
    ws.reindex().expect("reindex");
    restore_from(&mut ws, &id);
    assert!(vault.root.join("b.md").exists());
}

/// Chi ha un vault pieno di video può lasciarli fuori: le note restano dentro
/// tutte, anche quella che non si legge come testo.
#[test]
fn attachments_can_be_left_out_and_the_notes_cannot() {
    let vault = Vault::new();
    vault.put("a.md", "# A\n");
    std::fs::write(vault.root.join("latin1.md"), b"# Caff\xe8\n").unwrap();
    std::fs::write(vault.root.join("video.mp4"), b"\x00\x00").unwrap();
    let mut ws = vault.open();
    ws.set_setting(BACKUP_ATTACHMENTS_KEY, SettingValue::Toggle(false))
        .expect("impostata");
    let id = backed_up(&mut ws);

    let copy = vault.root.join(".fub/plugins/fub.backup").join(id);
    assert!(copy.join("a.md").is_file());
    assert!(copy.join("latin1.md").is_file());
    assert!(!copy.join("video.mp4").exists());
}

/// Un orologio che avanza a mano, un giorno alla volta.
struct Days(AtomicU64);

impl fub_kernel::time::Clock for Days {
    fn now_unix_millis(&self) -> u64 {
        self.0.load(Ordering::SeqCst)
    }
}

const DAY_MS: u64 = 86_400_000;

/// Gli snapshot che hanno ancora file sul disco, per nome di cartella.
fn snapshot_dirs(vault: &Vault) -> Vec<String> {
    let dir = vault.root.join(".fub/plugins").join(BACKUP_ID);
    let mut names: Vec<String> = std::fs::read_dir(dir)
        .unwrap()
        .filter_map(|entry| entry.ok())
        .filter(|entry| {
            entry.path().is_dir() && std::fs::read_dir(entry.path()).unwrap().next().is_some()
        })
        .map(|entry| entry.file_name().to_string_lossy().into_owned())
        .collect();
    names.sort();
    names
}

/// Gli snapshot ruotano: dopo un backup restano i più recenti che
/// l'impostazione dice, e i file degli altri se ne vanno dal vault.
#[test]
fn old_snapshots_rotate_out_of_the_vault() {
    let vault = Vault::new();
    vault.put("a.md", "# A\n");
    // 2026-09-20 a mezzogiorno UTC.
    let clock = Arc::new(Days(AtomicU64::new(1_789_905_600_000)));
    let mut ws = vault.open_at(clock.clone());
    ws.set_setting(BACKUP_KEEP_KEY, SettingValue::Number(2.0))
        .expect("the setting is declared");
    for _ in 0..3 {
        ws.invoke_command(
            VAULT_BACKUP,
            serde_json::json!({}),
            InvokeMode::Apply,
            Actor::User,
        )
        .expect("backup");
        clock.0.fetch_add(DAY_MS, Ordering::SeqCst);
    }
    assert_eq!(snapshot_dirs(&vault), ["2026-09-21", "2026-09-22"]);
    let tree = ws.render_view(&ViewInstance::only(BACKUP_VIEW)).unwrap();
    let titles = titles(&tree);
    assert_eq!(titles.len(), 2, "{titles:?}");
    assert!(
        titles.iter().all(|t| !t.contains("2026-09-20")),
        "{titles:?}"
    );

    // Zero li tiene tutti.
    ws.set_setting(BACKUP_KEEP_KEY, SettingValue::Number(0.0))
        .unwrap();
    for _ in 0..2 {
        ws.invoke_command(
            VAULT_BACKUP,
            serde_json::json!({}),
            InvokeMode::Apply,
            Actor::User,
        )
        .expect("backup");
        clock.0.fetch_add(DAY_MS, Ordering::SeqCst);
    }
    assert_eq!(snapshot_dirs(&vault).len(), 4);
}

/// Rifare il backup nello stesso giorno sostituisce lo snapshot di oggi, e
/// ciò che non c'è più nel vault non ci resta. La copia nuova sta nell'altra
/// cartella del giorno, e quella vecchia se ne va.
#[test]
fn a_second_backup_on_the_same_day_replaces_todays_snapshot() {
    let vault = Vault::new();
    vault.put("a.md", "# A\n");
    vault.put("b.md", "# B\n");
    let clock = Arc::new(Days(AtomicU64::new(1_789_905_600_000)));
    let mut ws = vault.open_at(clock);
    let backup = |ws: &mut Workspace| {
        ws.invoke_command(
            VAULT_BACKUP,
            serde_json::json!({}),
            InvokeMode::Apply,
            Actor::User,
        )
        .expect("backup")
    };
    backup(&mut ws);
    ws.delete_document(&DocId::new("b.md")).expect("cestina");
    backup(&mut ws);
    assert_eq!(snapshot_dirs(&vault), ["2026-09-20.1"]);
    let today = vault
        .root
        .join(".fub/plugins")
        .join(BACKUP_ID)
        .join("2026-09-20.1");
    assert!(today.join("a.md").exists());
    assert!(
        !today.join("b.md").exists(),
        "the snapshot follows the vault"
    );
}

// ── Banco in memoria: guasti a metà backup e manifest di altre versioni ──────

mod in_memory {
    use fub_abi::command::InvokeMode;
    use fub_abi::error::PluginError;
    use fub_abi::model::DocId;
    use fub_abi::text::{Arg, Text};
    use fub_abi::traits::{CommandProvider, DataRead, DataWrite, VaultRead, VaultStructure};
    use fub_features::{BackupCommands, VAULT_BACKUP, VAULT_BACKUP_RESTORE};
    use fub_sdk::testing::MemoryHost;
    use serde_json::{json, Value};

    fn backup(host: &mut MemoryHost) -> Result<(), PluginError> {
        BackupCommands
            .invoke(VAULT_BACKUP, json!({}), InvokeMode::Apply, host)
            .map(|_| ())
    }

    fn restore(host: &mut MemoryHost, id: &str) -> Result<(), PluginError> {
        BackupCommands
            .invoke(
                VAULT_BACKUP_RESTORE,
                json!({ "id": id }),
                InvokeMode::Apply,
                host,
            )
            .map(|_| ())
    }

    fn manifest(host: &MemoryHost) -> Value {
        serde_json::from_slice(&host.data_read("snapshots.json").unwrap().unwrap()).unwrap()
    }

    /// Ogni blob dello spazio dati, path e byte.
    fn blobs(host: &MemoryHost) -> Vec<(String, Vec<u8>)> {
        host.data_list("")
            .unwrap()
            .into_iter()
            .map(|path| {
                let bytes = host.data_read(&path).unwrap().unwrap();
                (path, bytes)
            })
            .collect()
    }

    fn read(host: &MemoryHost, doc: &str) -> String {
        host.read_document(&DocId::new(doc)).unwrap()
    }

    fn trash(host: &mut MemoryHost, doc: &str) {
        host.trash_document(&DocId::new(doc)).unwrap();
    }

    /// **Un documento che non è testo entra nello snapshot e torna uguale.**
    /// Il backup leggeva ogni documento come testo: un `.docx` nel vault (byte
    /// che non sono UTF-8) fermava il backup di tutto, senza nessuna copia
    /// (IMP-111). Accanto, una nota con `\r\n` torna con i suoi terminatori.
    #[test]
    fn a_binary_document_is_backed_up_and_restored_byte_for_byte() {
        let docx: &[u8] = b"PK\x03\x04\x14\x00\x06\x00\xb4\xff\x00\x80word/document.xml";
        let note = "# Nota\r\ncon i terminatori di Windows\r\n";
        let mut host = MemoryHost::new()
            .with_format(
                "docx",
                fub_abi::format::DocumentFormat {
                    descriptor: fub_abi::format::FormatDescriptor {
                        source: fub_abi::format::SourceKind::Bytes,
                        ..fub_abi::format::FormatDescriptor::text("docx", "Word", &["docx"])
                    },
                    capabilities: fub_abi::format::FormatCapabilities::of(&[]),
                },
            )
            .with_document("Note/a.md", note)
            .with_binary_document("Documenti/Protetto.docx", docx);
        let outcome = BackupCommands
            .invoke(VAULT_BACKUP, json!({}), InvokeMode::Apply, &mut host)
            .expect("un file binario non ferma il backup");
        assert!(outcome.partial.is_none(), "{:?}", outcome.partial);
        let id = manifest(&host)["snapshots"][0]["id"]
            .as_str()
            .unwrap()
            .to_string();
        assert_eq!(manifest(&host)["snapshots"][0]["n"], 2);

        trash(&mut host, "Note/a.md");
        trash(&mut host, "Documenti/Protetto.docx");
        restore(&mut host, &id).expect("il ripristino riporta tutti e due");
        assert_eq!(
            host.read_document_bytes(&DocId::new("Documenti/Protetto.docx"))
                .unwrap(),
            docx
        );
        assert_eq!(read(&host, "Note/a.md"), note);
    }

    /// **Un secondo backup dello stesso giorno che si ferma a metà lascia
    /// intatto quello del mattino.** Sovrascriveva i file della cartella del
    /// giorno uno alla volta: al guasto il manifest nominava ancora lo
    /// snapshot, ma i suoi file erano per metà della sera.
    #[test]
    fn a_second_backup_that_fails_halfway_keeps_the_morning_copy() {
        let mut host = MemoryHost::new()
            .with_document("a.md", "A del mattino")
            .with_document("b.md", "B del mattino");
        backup(&mut host).expect("il primo backup riesce");
        let id = manifest(&host)["snapshots"][0]["id"]
            .as_str()
            .unwrap()
            .to_string();

        let mut host = host
            .with_document("a.md", "A della sera")
            .with_document("b.md", "B della sera");
        // La seconda nota non si scrive, dovunque il backup la metta.
        host.denies_write(&format!("{id}/b.md"));
        host.denies_write(&format!("{id}.1/b.md"));
        assert!(backup(&mut host).is_err(), "il guasto ferma il backup");

        trash(&mut host, "a.md");
        trash(&mut host, "b.md");
        restore(&mut host, &id).expect("lo snapshot del mattino c'è ancora");
        assert_eq!(read(&host, "a.md"), "A del mattino");
        assert_eq!(read(&host, "b.md"), "B del mattino");
    }

    /// Il backup dopo un guasto ripulisce la copia interrotta, e lo snapshot
    /// del giorno passa da una cartella all'altra senza lasciare la vecchia.
    #[test]
    fn the_next_backup_replaces_the_interrupted_copy() {
        let mut host = MemoryHost::new()
            .with_document("a.md", "A1")
            .with_document("b.md", "B1")
            .with_document("c.md", "C1");
        backup(&mut host).unwrap();
        let id = manifest(&host)["snapshots"][0]["id"]
            .as_str()
            .unwrap()
            .to_string();
        let mut host = host.with_document("a.md", "A2");
        host.denies_write(&format!("{id}/c.md"));
        host.denies_write(&format!("{id}.1/c.md"));
        assert!(backup(&mut host).is_err());

        // Senza c.md il backup non incontra più il guasto; b.md della copia
        // interrotta non deve finire nello snapshot.
        trash(&mut host, "b.md");
        trash(&mut host, "c.md");
        backup(&mut host).expect("il backup dopo il guasto riesce");
        let paths: Vec<String> = blobs(&host).into_iter().map(|(path, _)| path).collect();
        assert_eq!(
            paths,
            [
                format!("{id}.1.files.json"),
                format!("{id}.1/a.md"),
                "snapshots.json".to_string()
            ],
            "l'inventario della cartella vecchia se ne va con lei"
        );
        assert_eq!(manifest(&host)["snapshots"][0]["n"], 1);
        trash(&mut host, "a.md");
        restore(&mut host, &id).expect("si ripristina dall'altra cartella");
        assert_eq!(read(&host, "a.md"), "A2");

        let mut host = host.with_document("a.md", "A3");
        backup(&mut host).expect("il terzo torna nella prima cartella");
        let paths: Vec<String> = blobs(&host).into_iter().map(|(path, _)| path).collect();
        assert_eq!(
            paths,
            [
                format!("{id}.files.json"),
                format!("{id}/a.md"),
                "snapshots.json".to_string()
            ]
        );

        trash(&mut host, "a.md");
        restore(&mut host, &id).unwrap();
        assert_eq!(read(&host, "a.md"), "A3");
    }

    /// Uno snapshot che nomina la cartella di un altro non si usa: la rotazione
    /// cancellerebbe i file di quell'altro.
    #[test]
    fn a_snapshot_naming_a_folder_not_its_own_is_refused() {
        let mut host = MemoryHost::new().with_document("a.md", "# A\n");
        let stray = json!({
            "schema_version": 2,
            "snapshots": [
                { "id": "2023-01-01", "n": 1, "dir": "2023-01-02" },
                { "id": "2023-01-02", "n": 1 },
            ],
        });
        host.data_write("snapshots.json", &serde_json::to_vec(&stray).unwrap())
            .unwrap();
        host.data_write("2023-01-02/a.md", b"# A\n").unwrap();
        let before = blobs(&host);

        let error = backup(&mut host).expect_err("la cartella non è sua");
        assert!(error.to_string().contains("2023-01-02"), "{error}");
        assert_eq!(blobs(&host), before);
    }

    /// **Un manifest di una versione più recente non si tocca.** Si leggeva
    /// scartando ciò che non si capiva, e il backup lo riscriveva povero e
    /// cancellava i file degli snapshot che la rotazione credeva di troppo.
    #[test]
    fn a_manifest_from_a_newer_fub_is_refused_and_left_as_it_was() {
        let mut host = MemoryHost::new().with_document("a.md", "# A\n");
        let snapshots: Vec<Value> = (1..=12)
            .map(|day| json!({ "id": format!("2023-01-{day:02}"), "n": 1, "futuro": { "k": day } }))
            .collect();
        let future = serde_json::to_vec(&json!({
            "schema_version": 999,
            "snapshots": snapshots,
            "altro": true,
        }))
        .unwrap();
        host.data_write("snapshots.json", &future).unwrap();
        for day in 1..=12 {
            host.data_write(&format!("2023-01-{day:02}/a.md"), b"# A\n")
                .unwrap();
        }
        let before = blobs(&host);

        for result in [
            backup(&mut host),
            BackupCommands
                .invoke(VAULT_BACKUP, json!({}), InvokeMode::DryRun, &mut host)
                .map(|_| ()),
            restore(&mut host, "2023-01-12"),
        ] {
            let error = result.expect_err("una versione più recente si rifiuta");
            assert!(error.to_string().contains("999"), "{error}");
        }
        assert_eq!(blobs(&host), before, "niente scritto e niente cancellato");
    }

    /// I campi che questa versione non conosce, in un manifest della sua
    /// versione, tornano su disco con il backup successivo.
    #[test]
    fn unknown_fields_of_a_known_manifest_survive_a_backup() {
        let mut host = MemoryHost::new().with_document("a.md", "# A\n");
        let manifest_v1 = json!({
            "schema_version": 1,
            "snapshots": [{ "id": "2023-01-01", "n": 1, "etichetta": "prima" }],
            "altro": { "x": [1, 2] },
        });
        host.data_write("snapshots.json", &serde_json::to_vec(&manifest_v1).unwrap())
            .unwrap();
        host.data_write("2023-01-01/a.md", b"# A vecchia\n")
            .unwrap();

        backup(&mut host).expect("un manifest della prima versione si legge");
        let written = manifest(&host);
        assert_eq!(written["schema_version"], 2);
        assert_eq!(written["altro"], json!({ "x": [1, 2] }));
        assert_eq!(written["snapshots"][0]["etichetta"], "prima");
        assert_eq!(written["snapshots"].as_array().unwrap().len(), 2);

        trash(&mut host, "a.md");
        restore(&mut host, "2023-01-01").expect("lo snapshot vecchio sta dov'era");
        assert_eq!(read(&host, "a.md"), "# A vecchia\n");
    }

    /// Un backup di due note, entrambe cestinate dopo: ciò che serve per
    /// provare un ripristino che deve fermarsi.
    fn backed_up_and_trashed() -> (MemoryHost, String) {
        let mut host = MemoryHost::new()
            .with_document("a.md", "Nota A, intera")
            .with_document("b.md", "Nota B, intera");
        backup(&mut host).expect("il backup riesce");
        let id = manifest(&host)["snapshots"][0]["id"]
            .as_str()
            .unwrap()
            .to_string();
        trash(&mut host, "a.md");
        trash(&mut host, "b.md");
        (host, id)
    }

    /// Il ripristino che si ferma non ha creato niente, e lo dice con il nome
    /// della copia che non torna: in prova come in esecuzione.
    fn assert_the_restore_stops(host: &mut MemoryHost, id: &str, culprit: &str) {
        assert_the_restore_says(host, id, |error| {
            assert!(error.to_string().contains(culprit), "{error}")
        });
    }

    /// Il numero che non torna è una frase del catalogo, non un pezzo d'italiano
    /// messo al posto dei nomi: la legge anche chi usa Fub in inglese.
    fn assert_the_restore_counts(host: &mut MemoryHost, id: &str, found: i64, expected: i64) {
        assert_the_restore_says(host, id, |error| {
            let PluginError::Internal(Text::Message(message)) = error else {
                panic!("una frase del catalogo: {error:?}")
            };
            assert_eq!(message.key, "e_count");
            assert_eq!(
                message.args,
                [
                    Arg::text("id", id),
                    Arg::int("found", found),
                    Arg::int("expected", expected),
                ]
            );
        });
    }

    fn assert_the_restore_says(host: &mut MemoryHost, id: &str, check: impl Fn(&PluginError)) {
        for mode in [InvokeMode::DryRun, InvokeMode::Apply] {
            let error = BackupCommands
                .invoke(VAULT_BACKUP_RESTORE, json!({ "id": id }), mode, host)
                .expect_err("lo snapshot non torna");
            check(&error);
        }
        assert!(
            host.read_document(&DocId::new("a.md")).is_err(),
            "un ripristino fermato non crea niente a metà"
        );
        assert!(host.read_document(&DocId::new("b.md")).is_err());
    }

    /// **Una copia sparita dallo snapshot non si salta in silenzio.** Spariva
    /// anche dall'elenco dei file, e il ripristino riportava una nota in meno
    /// dicendo di esserci riuscito.
    #[test]
    fn a_copy_missing_from_the_snapshot_stops_the_restore() {
        let (mut host, id) = backed_up_and_trashed();
        host.data_remove(&format!("{id}/b.md")).unwrap();
        assert_the_restore_stops(&mut host, &id, "b.md");
    }

    /// Un testo troncato ma ancora UTF-8 passava: veniva ricreato com'era
    /// rimasto.
    #[test]
    fn a_truncated_copy_that_is_still_text_stops_the_restore() {
        let (mut host, id) = backed_up_and_trashed();
        host.data_write(&format!("{id}/b.md"), b"Nota B").unwrap();
        assert_the_restore_stops(&mut host, &id, "b.md");
    }

    /// Stessa lunghezza, altri byte: la dimensione sola non basta.
    #[test]
    fn a_copy_of_the_same_length_but_other_bytes_stops_the_restore() {
        let (mut host, id) = backed_up_and_trashed();
        host.data_write(&format!("{id}/a.md"), b"Nota X, intera")
            .unwrap();
        assert_the_restore_stops(&mut host, &id, "a.md");
    }

    /// Una copia che non è più testo non si ricrea, e non si salta.
    #[test]
    fn a_copy_that_is_no_longer_text_stops_the_restore() {
        let (mut host, id) = backed_up_and_trashed();
        host.data_write(&format!("{id}/b.md"), &[0xff, 0xfe, 0x00])
            .unwrap();
        assert_the_restore_stops(&mut host, &id, "b.md");
    }

    /// Un inventario che il manifest nomina e non c'è più non si scambia per
    /// «snapshot di prima»: lo snapshot non si può verificare, e lo si dice.
    #[test]
    fn a_snapshot_that_lost_its_inventory_is_not_restored_blind() {
        let (mut host, id) = backed_up_and_trashed();
        host.data_remove(&format!("{id}.files.json")).unwrap();
        assert_the_restore_stops(&mut host, &id, &id);
    }

    /// Il manifest di uno snapshot, con il numero di note che ricorda cambiato.
    fn remember_notes(host: &mut MemoryHost, n: u64) {
        let mut manifest = manifest(host);
        manifest["snapshots"][0]["n"] = json!(n);
        host.data_write("snapshots.json", &serde_json::to_vec(&manifest).unwrap())
            .unwrap();
    }

    /// **Un inventario di prima non descrive una cartella rifatta** (FUB-005).
    /// Una versione che non conosce l'inventario rifà lo snapshot — una nota in
    /// più nella cartella, `n` aggiornato — e il manifest che riscrive porta
    /// ancora `inventory: true`: l'inventario che resta è quello vecchio, tutti
    /// i suoi byte tornano, e il ripristino saltava la nota nuova senza dirlo.
    #[test]
    fn a_snapshot_whose_copies_outgrew_its_inventory_stops_the_restore() {
        let (mut host, id) = backed_up_and_trashed();
        host.data_write(&format!("{id}/c.md"), b"Nota C, nuova")
            .unwrap();
        remember_notes(&mut host, 3);
        assert_the_restore_stops(&mut host, &id, "c.md");
    }

    /// Anche il solo numero che non torna basta: l'inventario ha due voci e il
    /// manifest ne ricorda tre.
    #[test]
    fn an_inventory_with_another_number_of_entries_than_the_manifest_stops_the_restore() {
        let (mut host, id) = backed_up_and_trashed();
        remember_notes(&mut host, 3);
        assert_the_restore_counts(&mut host, &id, 2, 3);
    }

    /// Una copia che l'inventario non nomina ferma il ripristino anche quando
    /// il numero torna (una nota tolta e una messa).
    #[test]
    fn a_copy_the_inventory_does_not_name_stops_the_restore_even_if_the_count_matches() {
        let (mut host, id) = backed_up_and_trashed();
        host.data_write(&format!("{id}/c.md"), b"Nota C, nuova")
            .unwrap();
        host.data_remove(&format!("{id}/b.md")).unwrap();
        assert_the_restore_stops(&mut host, &id, "c.md");
    }

    /// Uno snapshot di prima dell'inventario non ha impronte da confrontare, ma
    /// il manifest ricorda quante note aveva: una copia in meno si vede.
    #[test]
    fn a_snapshot_from_before_the_inventory_counts_its_copies() {
        let (mut host, id) = backed_up_and_trashed();
        host.data_remove(&format!("{id}.files.json")).unwrap();
        let mut old = manifest(&host);
        old["snapshots"][0]
            .as_object_mut()
            .unwrap()
            .remove("inventory");
        host.data_write("snapshots.json", &serde_json::to_vec(&old).unwrap())
            .unwrap();

        // Intero: si ripristina come sempre.
        restore(&mut host, &id).expect("uno snapshot di prima si ripristina");
        assert_eq!(read(&host, "a.md"), "Nota A, intera");
        assert_eq!(read(&host, "b.md"), "Nota B, intera");

        // Con una copia in meno: no.
        trash(&mut host, "a.md");
        trash(&mut host, "b.md");
        host.data_remove(&format!("{id}/b.md")).unwrap();
        assert_the_restore_counts(&mut host, &id, 1, 2);
    }

    /// Le note vive non contano: una copia rovinata di una nota che nel vault
    /// c'è ancora non impedisce di ripristinare quelle che mancano davvero.
    #[test]
    fn a_damaged_copy_of_a_note_still_in_the_vault_does_not_matter() {
        let mut host = MemoryHost::new()
            .with_document("a.md", "Nota A, intera")
            .with_document("b.md", "Nota B, intera");
        backup(&mut host).expect("il backup riesce");
        let id = manifest(&host)["snapshots"][0]["id"]
            .as_str()
            .unwrap()
            .to_string();
        host.data_write(&format!("{id}/a.md"), b"Nota A").unwrap();
        trash(&mut host, "b.md");
        restore(&mut host, &id).expect("b.md si ripristina");
        assert_eq!(read(&host, "b.md"), "Nota B, intera");
        assert_eq!(read(&host, "a.md"), "Nota A, intera", "a.md non si tocca");
    }
}
