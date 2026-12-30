//! Le porte che toccano il disco o parlano a chi chiama: un disco lento non
//! tiene ferme le sessioni, un rifiuto dell'host arriva come frase, e i pesi
//! della ricerca seguono le impostazioni anche senza impronte.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::time::Duration;

use camino::Utf8PathBuf;
use fub_abi::edit::WriteBase;
use fub_abi::settings::SettingValue;
use fub_abi::traits::{VaultRead, VaultStructure, VaultWrite};
use fub_kernel::storage::{DirEntry, Merge, RootedFsStorage, Stat, VaultStorage};

use super::*;
use crate::mount::VaultStorageSource;
use crate::resources::ResourceHost;

const WATCHDOG: Duration = Duration::from_secs(20);

/// Il disco vero, che si ferma quando si apre `lento.bin`.
#[derive(Default)]
struct SlowDisk {
    armed: AtomicBool,
    arrived: Mutex<Option<mpsc::Sender<()>>>,
    release: Mutex<Option<mpsc::Receiver<()>>>,
}

struct Slow {
    inner: RootedFsStorage,
    disk: Arc<SlowDisk>,
}

struct SlowSource(Arc<SlowDisk>);

impl VaultStorageSource for SlowSource {
    fn open(&self, root: &Utf8Path) -> std::io::Result<Arc<dyn VaultStorage>> {
        Ok(Arc::new(Slow {
            inner: RootedFsStorage::open(root)?,
            disk: Arc::clone(&self.0),
        }))
    }
}

impl VaultStorage for Slow {
    fn read(&self, path: &Utf8Path) -> std::io::Result<Vec<u8>> {
        self.inner.read(path)
    }
    fn write(&self, path: &Utf8Path, bytes: &[u8]) -> std::io::Result<Stat> {
        self.inner.write(path, bytes)
    }
    fn update(&self, path: &Utf8Path, merge: Merge<'_>) -> std::io::Result<()> {
        self.inner.update(path, merge)
    }
    fn append(&self, path: &Utf8Path, bytes: &[u8]) -> std::io::Result<()> {
        self.inner.append(path, bytes)
    }
    fn rename(&self, from: &Utf8Path, to: &Utf8Path) -> std::io::Result<()> {
        self.inner.rename(from, to)
    }
    fn rename_no_replace(&self, from: &Utf8Path, to: &Utf8Path) -> std::io::Result<()> {
        self.inner.rename_no_replace(from, to)
    }
    fn remove(&self, path: &Utf8Path) -> std::io::Result<()> {
        self.inner.remove(path)
    }
    fn list(&self, dir: &Utf8Path) -> std::io::Result<Vec<DirEntry>> {
        self.inner.list(dir)
    }
    fn stat(&self, path: &Utf8Path) -> std::io::Result<Stat> {
        if path.file_name() == Some("lento.bin") && self.disk.armed.swap(false, Ordering::AcqRel) {
            let arrived = self.disk.arrived.lock().unwrap().take().unwrap();
            let release = self.disk.release.lock().unwrap().take().unwrap();
            arrived.send(()).unwrap();
            release.recv_timeout(WATCHDOG).unwrap();
        }
        self.inner.stat(path)
    }
    fn remove_empty_dir(&self, dir: &Utf8Path) -> std::io::Result<()> {
        self.inner.remove_empty_dir(dir)
    }
}

fn vault(files: &[(&str, &str)]) -> (tempfile::TempDir, Utf8PathBuf) {
    let dir = tempfile::tempdir().expect("tempdir");
    let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("utf8");
    let root = root.canonicalize_utf8().expect("canonical root");
    for (name, body) in files {
        std::fs::write(root.join(name), body).expect("seed file");
    }
    (dir, root)
}

/// Aprire un allegato da un disco che non risponde lascia aprire e chiudere i
/// vault; e se nel frattempo si è chiuso il suo, non resta un manico aperto.
#[test]
fn a_slow_attachment_does_not_hold_the_sessions() {
    let (_one, root) = vault(&[("lento.bin", "byte")]);
    let (_two, other) = vault(&[("Nota.md", "# Nota\n")]);
    let (arrived_tx, arrived_rx) = mpsc::channel();
    let (release_tx, release_rx) = mpsc::channel();
    let disk = Arc::new(SlowDisk {
        armed: AtomicBool::new(false),
        arrived: Mutex::new(Some(arrived_tx)),
        release: Mutex::new(Some(release_rx)),
    });
    let host = Host::without_watcher().with_storage(Arc::new(SlowSource(Arc::clone(&disk))));
    host.open(&root).expect("the vault opens");
    host.wait_indexed(None).expect("indexed");
    disk.armed.store(true, Ordering::Release);

    std::thread::scope(|scope| {
        let opening =
            scope.spawn(|| host.resource_open(Some(root.as_str()), &DocId::new("lento.bin")));
        arrived_rx
            .recv_timeout(WATCHDOG)
            .expect("the disk is reached");

        let (done_tx, done_rx) = mpsc::channel();
        scope.spawn(|| {
            let done_tx = done_tx;
            host.open(&other).expect("another vault opens meanwhile");
            host.close_vault(&root).expect("and this one closes");
            done_tx.send(()).unwrap();
        });
        let free = done_rx.recv_timeout(Duration::from_secs(10));
        release_tx.send(()).expect("the disk answers");
        assert!(free.is_ok(), "il disco lento teneva ferme le sessioni");
        assert!(
            opening.join().unwrap().is_err(),
            "nessun allegato si apre in un vault chiuso"
        );
    });
    assert_eq!(
        host.resources.write().unwrap().drain_vault(root.as_str()),
        0
    );
}

/// La nota cambiata sotto a chi la cestina si dice con una frase, non col nome
/// interno della frase.
#[test]
fn a_moved_revision_is_refused_in_words() {
    let (_dir, root) = vault(&[("Nota.md", "# Prima\n")]);
    let host = Host::without_watcher();
    host.open(&root).expect("the vault opens");
    let workspace = host
        .in_session(None, |session| Ok(session.workspace.clone()))
        .unwrap();
    let mut job = crate::JobHost::new(workspace, fub_features::commands::COMMANDS_ID);
    let id = DocId::new("Nota.md");
    let seen = job.document_revision(&id).unwrap();
    job.write_document(&id, "# Dopo\n", WriteBase::Dictated)
        .unwrap();

    let refused = job.trash_document_if(&id, &seen).unwrap_err().to_string();

    assert!(refused.contains("Nota.md"), "{refused}");
    assert!(!refused.contains("host.vault.moved"), "{refused}");
}

/// Se le impronte dell'indice non si leggono, la ricerca riparte da capo: i
/// suoi pesi devono comunque seguire le impostazioni a vault aperto.
#[cfg(feature = "search")]
#[test]
fn search_weights_follow_the_settings_without_fingerprints() {
    use fub_abi::query::{QueryExpr, QueryPredicate, TextQuery};
    use fub_abi::traits::{Excerpts, IndexQuery, IndexResult, Page, PropertySelect};

    let (_dir, root) = vault(&[
        (
            "Memoria.md",
            "Qui si parla d'altro, a lungo e senza fretta.\n",
        ),
        ("Altra.md", "memoria memoria memoria memoria memoria\n"),
    ]);
    // Una cartella al posto del file: la lettura fallisce davvero, invece di
    // trovarlo assente.
    let manifest = root
        .join(".fub/plugins")
        .join(fub_features::search::SEARCH_ID)
        .join("manifest.json");
    std::fs::create_dir_all(&manifest).expect("unreadable fingerprints");
    let host = Host::without_watcher();
    host.open(&root).expect("the vault opens");
    host.wait_indexed(None).expect("indexed");
    let first = || {
        let answer = host.query_index(
            None,
            IndexQuery::Documents {
                matching: QueryExpr::of(QueryPredicate::Text(TextQuery::terms("memoria"))),
                sort: None,
                select: PropertySelect::None,
                page: Some(Page::first(5)),
                excerpts: Excerpts::Omit,
            },
        );
        match answer {
            Ok(IndexResult::Documents(hits)) => hits.items[0].doc.to_string(),
            other => panic!("attesi documenti, trovato {other:?}"),
        }
    };
    let weight = |key: &str, value: f64| {
        host.set_setting_for_user(Some(root.as_str()), key, SettingValue::Number(value))
            .expect("the weight is saved");
    };
    weight(fub_features::search::BOOST_NAME_KEY, 10.0);
    weight(fub_features::search::BOOST_BODY_KEY, 0.1);
    assert_eq!(first(), "Memoria.md");
    weight(fub_features::search::BOOST_NAME_KEY, 0.1);
    weight(fub_features::search::BOOST_BODY_KEY, 10.0);
    assert_eq!(first(), "Altra.md");
}
