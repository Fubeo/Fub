//! Un vault ha uno scrittore alla volta, fra processi.
//!
//! Il lock lo prende l'apertura dell'host e lo lascia la chiusura: le shell non
//! ne tengono uno loro. Due `Host` nello stesso processo sono due scrittori come
//! due processi, perché il lock è un `flock` per descrizione di file aperto e
//! ciascun host apre la sua: è ciò che permette di provarlo qui senza lanciare
//! un binario.
//!
//! Prima il lock stava in `.fub/` e lo prendevano le shell: la demo si apriva
//! senza, e uno snapshot applicato o un azzeramento della demo cambiavano
//! l'inode del file, così un secondo scrittore otteneva un lock «nuovo» mentre
//! il primo credeva di tenere ancora il vecchio. Dentro il vault ci sta soltanto
//! quando accanto non si può scrivere.

use std::collections::BTreeMap;
use std::fs;

use camino::{Utf8Path, Utf8PathBuf};
use fub_abi::PluginError;
use fub_host::automation::{is_writer_busy, writer_lock_path};
use fub_host::{Host, SnapshotHostError};
use fub_kernel::snapshot::{SnapshotBundle, INNER_WRITER_LOCK};

fn vault() -> (tempfile::TempDir, Utf8PathBuf) {
    let dir = tempfile::tempdir().expect("tempdir");
    let root = Utf8PathBuf::from_path_buf(dir.path().join("vault")).expect("utf8 root");
    fs::create_dir(&root).expect("vault root");
    fs::write(root.join("nota.md"), b"prima").expect("nota");
    let root = root.canonicalize_utf8().expect("canonical root");
    (dir, root)
}

fn busy(error: &PluginError) {
    assert!(
        is_writer_busy(error),
        "atteso «scrittore occupato», non {error:?}"
    );
}

/// L'apertura rifiutata, con il perché che il test si aspetta.
fn refused(result: Result<fub_host::VaultInfo, PluginError>, why: &str) -> PluginError {
    match result {
        Err(error) => error,
        Ok(_) => panic!("{why}: l'apertura è riuscita"),
    }
}

#[test]
fn a_second_writer_is_refused_until_the_first_closes() {
    let (_dir, root) = vault();
    let first = Host::without_watcher();
    first.open(&root).expect("il primo apre");

    let second = Host::without_watcher();
    busy(&refused(
        second.open(&root),
        "il vault ha già uno scrittore",
    ));
    // Riaprirlo nello stesso host non è un secondo scrittore.
    first.open(&root).expect("lo stesso host lo riapre");

    assert!(first.close().is_empty());
    second
        .open(&root)
        .expect("chiuso il primo, il vault è libero");
    assert!(second.close().is_empty());
}

/// Per chi lo porta alla shell il rifiuto è una frase, non una chiave: sul
/// filo JSON un `Text` non risolto sarebbe un oggetto, e la shell mostrerebbe
/// `[object Object]` invece del perché.
#[test]
fn the_refusal_reaches_the_shell_as_a_sentence() {
    let (_dir, root) = vault();
    let first = Host::without_watcher();
    first.open(&root).expect("il primo apre");

    let second = Host::without_watcher();
    let error = refused(second.open(&root), "il vault ha già uno scrittore");
    busy(&error);
    let shown = second.localized_error(None, error);
    let PluginError::Conflict(text) = &shown else {
        panic!("atteso un conflitto, non {shown:?}");
    };
    let sentence = text.as_literal().expect("una frase, non una chiave");
    assert!(sentence.contains(root.as_str()), "{sentence}");
    let wire = serde_json::to_value(&shown).expect("serializza");
    assert!(wire["message"].is_string(), "sul filo: {wire}");
    assert!(first.close().is_empty());
}

#[test]
fn closing_a_vault_releases_it_while_the_host_lives() {
    let (_dir, root) = vault();
    let first = Host::without_watcher();
    first.open(&root).expect("apre");
    assert!(first.close_vault(&root).expect("chiude").is_empty());

    let second = Host::without_watcher();
    second
        .open(&root)
        .expect("il vault chiuso non è più di nessuno");
    busy(&refused(first.open(&root), "adesso lo tiene il secondo"));
    assert!(second.close().is_empty());
}

#[test]
fn the_lock_lives_beside_the_vault_not_inside_it() {
    let (_dir, root) = vault();
    let host = Host::without_watcher();
    host.open(&root).expect("apre");
    let lock = writer_lock_path(root.as_std_path()).expect("path del lock");
    assert_eq!(lock.parent(), root.as_std_path().parent());
    assert!(lock.is_file(), "il lock c'è: {}", lock.display());
    assert!(!root.join(".fub/automation-writer.lock").exists());
    assert!(host.close().is_empty());
}

fn retarget(base: &SnapshotBundle, desired: &SnapshotBundle) -> SnapshotBundle {
    let files = desired
        .manifest()
        .entries
        .iter()
        .map(|entry| {
            (
                entry.path.clone(),
                desired.bytes(&entry.path).expect("byte").to_vec(),
            )
        })
        .collect::<BTreeMap<_, _>>();
    SnapshotBundle::new(
        desired.manifest().clone(),
        base.base_revision().clone(),
        files,
    )
    .expect("snapshot")
}

/// Lo snapshot che nel frattempo dice «dopo» al posto di «prima».
fn snapshot_to_after(root: &Utf8Path) -> SnapshotBundle {
    let base = SnapshotBundle::capture(root).expect("base");
    fs::write(root.join("nota.md"), b"dopo").expect("nota");
    let desired = SnapshotBundle::capture(root).expect("desiderato");
    fs::write(root.join("nota.md"), b"prima").expect("nota");
    retarget(&base, &desired)
}

#[test]
fn an_applied_snapshot_keeps_the_writer() {
    let (_dir, root) = vault();
    let target = snapshot_to_after(&root);
    let host = Host::without_watcher();
    host.apply_snapshot(&root, &target)
        .expect("applica e riapre");
    host.wait_indexed(None).expect("indicizza");
    assert_eq!(fs::read(root.join("nota.md")).expect("nota"), b"dopo");

    // La radice è stata sostituita con una rename: il lock no.
    let other = Host::without_watcher();
    busy(&refused(
        other.open(&root),
        "il vault riaperto ha ancora lo scrittore",
    ));
    assert!(host.close().is_empty());
}

#[test]
fn a_snapshot_is_not_applied_under_another_writer() {
    let (_dir, root) = vault();
    let target = snapshot_to_after(&root);
    let other = Host::without_watcher();
    other.open(&root).expect("un altro scrittore");

    let host = Host::without_watcher();
    match host.apply_snapshot(&root, &target) {
        Err(SnapshotHostError::Lifecycle(error)) => busy(&error),
        other => panic!("atteso un rifiuto prima di toccare il disco, non {other:?}"),
    }
    assert_eq!(fs::read(root.join("nota.md")).expect("nota"), b"prima");
    assert!(other.close().is_empty());
}

#[test]
fn the_demo_is_a_vault_like_the_others() {
    let config = tempfile::tempdir().expect("config");
    let config = Utf8PathBuf::from_path_buf(config.path().to_path_buf()).expect("utf8");
    let app = Host::without_watcher();
    let opened = fub_host::support::open_demo(&app, Some(&config)).expect("la demo si apre");
    let demo = Utf8PathBuf::from(opened.root);

    // Aperta, ha il suo scrittore come ogni vault.
    let cli = Host::without_watcher();
    busy(&refused(cli.open(&demo), "la demo aperta ha uno scrittore"));
    // E chi non la tiene non la azzera sotto a chi la tiene.
    busy(&fub_host::support::reset_demo(&cli, &config).expect_err("azzerarla è scriverci"));
    assert!(
        demo.join(".fub-demo.json").is_file(),
        "il rifiuto non ha cancellato niente"
    );

    // Chi la tiene la azzera e la riapre: lo scrittore resta uno.
    fub_host::support::reset_demo(&app, &config).expect("azzera");
    fub_host::support::open_demo(&app, Some(&config)).expect("riapre");
    busy(&refused(
        cli.open(&demo),
        "la demo riaperta ha ancora uno scrittore",
    ));
    assert!(app.close().is_empty());
}

/// Un vault dentro una cartella che non si può scrivere finché il valore vive:
/// alla fine i permessi tornano, o la cartella temporanea non si toglie.
#[cfg(unix)]
struct ReadOnlyParent {
    dir: tempfile::TempDir,
    root: Utf8PathBuf,
}

#[cfg(unix)]
impl ReadOnlyParent {
    fn new() -> Self {
        let (dir, root) = vault();
        let here = ReadOnlyParent { dir, root };
        here.mode(0o555);
        here
    }

    fn mode(&self, mode: u32) {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(self.dir.path(), fs::Permissions::from_mode(mode)).expect("permessi");
    }
}

#[cfg(unix)]
impl Drop for ReadOnlyParent {
    fn drop(&mut self) {
        self.mode(0o755);
    }
}

#[cfg(unix)]
#[test]
fn a_vault_in_a_folder_that_cannot_be_written_opens_with_one_writer() {
    let here = ReadOnlyParent::new();
    let root = &here.root;
    let first = Host::without_watcher();
    first.open(root).expect("il vault si apre");
    first.wait_indexed(None).expect("indicizza");
    let second = Host::without_watcher();
    busy(&refused(second.open(root), "il vault ha già uno scrittore"));
    assert!(first.close().is_empty());
    second.open(root).expect("chiuso il primo, è libero");

    // La cartella torna scrivibile mentre il vault è aperto: lo scrittore
    // resta uno anche per chi trova di nuovo posto accanto al vault.
    here.mode(0o755);
    busy(&refused(first.open(root), "lo tiene ancora il secondo"));
    assert!(second.close().is_empty());
    first.open(root).expect("chiuso il secondo, è libero");
    assert!(first.close().is_empty());

    // Il file del lock non è contenuto del vault.
    assert!(root.join(INNER_WRITER_LOCK).is_file());
    let snapshot = SnapshotBundle::capture(root).expect("cattura");
    let entries = &snapshot.manifest().entries;
    assert!(entries.iter().all(|entry| entry.path != INNER_WRITER_LOCK));
}

/// Il lock interno non è un file di chi scrive: non sta fra i file del vault e
/// non esce con un'esportazione del vault intero.
#[cfg(unix)]
#[test]
fn the_inner_lock_is_neither_listed_nor_exported() {
    use fub_abi::command::InvokeMode;
    use fub_abi::traits::{IndexQuery, IndexResult};
    let here = ReadOnlyParent::new();
    let outside = tempfile::tempdir().expect("destinazione");
    let target = outside
        .path()
        .canonicalize()
        .expect("canonica")
        .join("fuori");
    let host = Host::without_watcher();
    host.open(&here.root).expect("il vault si apre");
    host.wait_indexed(None).expect("indicizza");
    assert!(here.root.join(INNER_WRITER_LOCK).is_file());

    let entries = IndexQuery::Entries {
        of_kind: None,
        within: None,
        page: None,
    };
    let Ok(IndexResult::Entries(entries)) = host.query_index(None, entries) else {
        panic!("l'anagrafe risponde")
    };
    let listed: Vec<_> = entries
        .items
        .iter()
        .map(|entry| entry.id.as_str())
        .collect();
    assert_eq!(listed, ["nota.md"]);

    host.invoke_user_command(
        None,
        "vault.export",
        serde_json::json!({ "format": fub_format_markdown::TARGET_FILES, "target": target }),
        InvokeMode::Apply,
    )
    .expect("esporta");
    let exported: Vec<_> = fs::read_dir(&target)
        .expect("si legge")
        .map(|entry| entry.expect("voce").file_name())
        .collect();
    assert_eq!(exported, ["nota.md"]);
    assert!(host.close().is_empty());
}

/// Il lock accanto al vault, se c'è già, vale anche quando non si può
/// scrivere: chi lo tiene esclude gli altri.
#[cfg(unix)]
#[test]
fn a_lock_already_beside_the_vault_is_used_even_read_only() {
    use std::os::unix::fs::PermissionsExt;
    let (dir, root) = vault();
    let lock = writer_lock_path(root.as_std_path()).expect("path del lock");
    fs::write(&lock, b"").expect("lock");
    fs::set_permissions(&lock, fs::Permissions::from_mode(0o444)).expect("sola lettura");
    let here = ReadOnlyParent { dir, root };
    here.mode(0o555);

    let first = Host::without_watcher();
    first.open(&here.root).expect("il vault si apre");
    let beside = fs::File::open(&lock).expect("si legge");
    assert!(beside.try_lock().is_err(), "il lock è quello accanto");
    let second = Host::without_watcher();
    busy(&refused(second.open(&here.root), "ha già uno scrittore"));
    assert!(first.close().is_empty());
}

/// Un vault sparito da una cartella che non si può scrivere: chi lo riapre dai
/// recenti sa che non c'è, non che un lock è fallito.
#[cfg(unix)]
#[test]
fn a_vault_gone_from_a_folder_that_cannot_be_written_is_not_found() {
    let here = ReadOnlyParent::new();
    let gone = here.root.with_file_name("sparito");
    let error = refused(Host::without_watcher().open(&gone), "la cartella non c'è");
    assert!(matches!(error, PluginError::NotFound(_)), "{error:?}");
    assert!(!gone.exists(), "niente si crea");
}

/// `.fub` che è un collegamento: il lock non si crea e non si cerca là dove
/// porta, che la cartella madre si possa scrivere o no.
#[cfg(unix)]
#[test]
fn a_linked_machine_folder_gets_no_lock_file() {
    let elsewhere = tempfile::tempdir().expect("altra cartella");
    let here = ReadOnlyParent::new();
    std::os::unix::fs::symlink(elsewhere.path(), here.root.join(".fub")).expect("collegamento");
    refused(
        Host::without_watcher().open(&here.root),
        "`.fub` non è una cartella vera",
    );
    let left = fs::read_dir(elsewhere.path()).expect("si legge").count();
    assert_eq!(left, 0, "la cartella del collegamento resta com'era");

    // Un lock che sta di là non è di questo vault, e non lo rende occupato.
    let name = INNER_WRITER_LOCK.rsplit('/').next().expect("nome");
    let foreign = fs::File::create(elsewhere.path().join(name)).expect("file di altri");
    foreign.try_lock().expect("lock di altri");
    here.mode(0o755);
    let error = refused(
        Host::without_watcher().open(&here.root),
        "non è una cartella vera",
    );
    assert!(!is_writer_busy(&error), "{error:?}");
}

/// Un lock interno che non si lascia leggere ferma l'apertura: un altro può
/// tenerlo.
#[cfg(unix)]
#[test]
fn an_unreadable_inner_lock_stops_the_opening() {
    use std::os::unix::fs::PermissionsExt;
    let (_dir, root) = vault();
    fs::create_dir(root.join(".fub")).expect(".fub");
    let inner = root.join(INNER_WRITER_LOCK);
    fs::write(&inner, b"").expect("lock");
    fs::set_permissions(&inner, fs::Permissions::from_mode(0o000)).expect("permessi");
    let error = refused(Host::without_watcher().open(&root), "il lock non si legge");
    assert!(matches!(error, PluginError::Io(_)), "{error:?}");
}
