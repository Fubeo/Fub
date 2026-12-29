//! La riga dell'anagrafe che segue una rinomina si scrive **fuori** dal
//! prestito esclusivo del vault, una per nota e prima che la nota dopo sposti i
//! suoi dati.
//!
//! Il disco finto, a ogni append ad `entries.json`, prova a leggere il vault: se
//! non può, l'append è caduto dentro il prestito. Il conto dice se le righe sono
//! partite una alla volta. Niente orologio: una macchina lenta non cambia
//! l'esito. Un processo che muore subito dopo il gesto si imita rimettendo
//! l'anagrafe com'era in quel momento.

use std::io;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use camino::{Utf8Path, Utf8PathBuf};
use fub_abi::command::InvokeMode;
use fub_abi::rules::doc_data;
use fub_kernel::storage::{
    ConditionalWrite, DirEntry, FileIdentity, Merge, RootedFsStorage, Stat, VaultStorage,
};

use crate::mount::VaultStorageSource;
use crate::watcher::{ExternalChange, ExternalSync};
use crate::{Custody, Host, NoWatcher};

const ENTRIES: &str = ".fub/data/entries.json";

/// Gli append all'anagrafe, e quanti sono caduti nel prestito esclusivo.
#[derive(Default)]
struct Appends {
    made: AtomicUsize,
    in_the_hold: AtomicUsize,
    /// Il vault da guardare, solo mentre si misura un gesto.
    vault: Mutex<Option<Custody<fub_kernel::Workspace>>>,
}

impl Appends {
    /// In questi gesti chi appende tiene il turno di scrittura, quindi nessun
    /// altro può avere il prestito: se il vault non si legge, a tenerlo è lui.
    fn one_more(&self) {
        let vault = self.vault.lock().expect("il vault da guardare");
        if vault.as_ref().is_some_and(|v| v.try_read().is_none()) {
            self.in_the_hold.fetch_add(1, Ordering::SeqCst);
        }
        self.made.fetch_add(1, Ordering::SeqCst);
    }
}

struct WatchedEntries {
    inner: RootedFsStorage,
    appends: Arc<Appends>,
}

struct WatchedDisk(Arc<Appends>);

impl VaultStorageSource for WatchedDisk {
    fn open(&self, root: &Utf8Path) -> io::Result<Arc<dyn VaultStorage>> {
        Ok(Arc::new(WatchedEntries {
            inner: RootedFsStorage::open(root)?,
            appends: Arc::clone(&self.0),
        }))
    }
}

impl VaultStorage for WatchedEntries {
    fn append(&self, path: &Utf8Path, bytes: &[u8]) -> io::Result<()> {
        if path.ends_with(ENTRIES) {
            self.appends.one_more();
        }
        self.inner.append(path, bytes)
    }
    fn read(&self, path: &Utf8Path) -> io::Result<Vec<u8>> {
        self.inner.read(path)
    }
    fn read_pieces(&self, path: &Utf8Path, piece: &mut dyn FnMut(&[u8])) -> io::Result<()> {
        self.inner.read_pieces(path, piece)
    }
    fn read_at(&self, path: &Utf8Path, offset: u64, len: usize) -> io::Result<Vec<u8>> {
        self.inner.read_at(path, offset, len)
    }
    fn write(&self, path: &Utf8Path, bytes: &[u8]) -> io::Result<Stat> {
        self.inner.write(path, bytes)
    }
    fn write_if_unchanged(
        &self,
        path: &Utf8Path,
        expected: Option<&[u8]>,
        bytes: &[u8],
    ) -> io::Result<ConditionalWrite> {
        self.inner.write_if_unchanged(path, expected, bytes)
    }
    fn write_derived(&self, path: &Utf8Path, bytes: &[u8]) -> io::Result<Stat> {
        self.inner.write_derived(path, bytes)
    }
    fn update(&self, path: &Utf8Path, merge: Merge<'_>) -> io::Result<()> {
        self.inner.update(path, merge)
    }
    fn update_derived(&self, path: &Utf8Path, merge: Merge<'_>) -> io::Result<()> {
        self.inner.update_derived(path, merge)
    }
    fn rename(&self, from: &Utf8Path, to: &Utf8Path) -> io::Result<()> {
        self.inner.rename(from, to)
    }
    fn rename_no_replace(&self, from: &Utf8Path, to: &Utf8Path) -> io::Result<()> {
        self.inner.rename_no_replace(from, to)
    }
    fn move_in_no_replace(&self, outside: &Utf8Path, to: &Utf8Path) -> io::Result<()> {
        self.inner.move_in_no_replace(outside, to)
    }
    fn remove(&self, path: &Utf8Path) -> io::Result<()> {
        self.inner.remove(path)
    }
    fn list(&self, dir: &Utf8Path) -> io::Result<Vec<DirEntry>> {
        self.inner.list(dir)
    }
    fn stat(&self, path: &Utf8Path) -> io::Result<Stat> {
        self.inner.stat(path)
    }
    fn stat_no_follow(&self, path: &Utf8Path) -> io::Result<Stat> {
        self.inner.stat_no_follow(path)
    }
    fn real_path(&self, path: &Utf8Path) -> io::Result<Utf8PathBuf> {
        self.inner.real_path(path)
    }
    fn exists(&self, path: &Utf8Path) -> bool {
        self.inner.exists(path)
    }
    fn file_identity(&self, path: &Utf8Path) -> io::Result<Option<FileIdentity>> {
        self.inner.file_identity(path)
    }
    fn change_stamp(&self, path: &Utf8Path) -> io::Result<Option<u64>> {
        self.inner.change_stamp(path)
    }
    fn same_file(&self, a: &Utf8Path, b: &Utf8Path) -> bool {
        self.inner.same_file(a, b)
    }
    fn mount_fence(&self, root: &Utf8Path) -> io::Result<()> {
        self.inner.mount_fence(root)
    }
    fn root_validates(&self, root: &Utf8Path) -> io::Result<()> {
        self.inner.root_validates(root)
    }
    fn is_left_behind(&self, stat: &Stat) -> bool {
        self.inner.is_left_behind(stat)
    }
    fn remove_dir_all(&self, dir: &Utf8Path) -> io::Result<()> {
        self.inner.remove_dir_all(dir)
    }
    fn remove_empty_dir(&self, dir: &Utf8Path) -> io::Result<()> {
        self.inner.remove_empty_dir(dir)
    }
    fn create_dir(&self, dir: &Utf8Path) -> io::Result<()> {
        self.inner.create_dir(dir)
    }
}

struct Bench {
    _dir: tempfile::TempDir,
    root: Utf8PathBuf,
    appends: Arc<Appends>,
}

impl Bench {
    /// `a`, `b` e tre schede in una cartella, ognuna coi suoi dati di un
    /// componente.
    fn new() -> Self {
        let dir = tempfile::tempdir().expect("tempdir");
        // Canonica, come la nomina l'host: i path di un lotto partono da lì, e
        // quelli di un'altra forma (su Windows il nome corto) sono di fuori.
        let root = dir.path().canonicalize().expect("la radice");
        let root = Utf8PathBuf::from_path_buf(root).expect("utf8");
        std::fs::create_dir_all(root.join("Schede")).expect("cartella");
        for doc in ["a", "b", "Schede/1", "Schede/2", "Schede/3"] {
            let doc = format!("{doc}.md");
            std::fs::write(root.join(&doc), format!("# Nota {doc}\n")).expect("nota");
            let space = Self::space(&root, &doc);
            std::fs::create_dir_all(&space).expect("spazio");
            std::fs::write(space.join("appunto"), &doc).expect("dati");
        }
        Bench {
            _dir: dir,
            root,
            appends: Arc::default(),
        }
    }

    fn space(root: &Utf8Path, doc: &str) -> Utf8PathBuf {
        root.join(".fub/data/plugins/test.appiccicoso")
            .join(doc_data::DOC_SPACE)
            .join(doc_data::encode(doc))
    }

    fn data_of(&self, doc: &str) -> Option<String> {
        std::fs::read_to_string(Self::space(&self.root, doc).join("appunto")).ok()
    }

    fn open(&self) -> Host {
        let host = Host::new()
            .with_storage(Arc::new(WatchedDisk(Arc::clone(&self.appends))))
            .with_watcher(Box::new(NoWatcher));
        host.open(&self.root).expect("il vault si apre");
        host.wait_indexed(None).expect("l'apertura finisce");
        host
    }

    /// Fa `gesture` e pretende `rows` append, tutti fuori dal prestito.
    #[track_caller]
    fn outside_the_hold(&self, host: &Host, what: &str, rows: usize, gesture: impl FnOnce()) {
        let count = |n: &AtomicUsize| n.load(Ordering::SeqCst);
        let watch = |vault| *self.appends.vault.lock().expect("il vault da guardare") = vault;
        let before = (count(&self.appends.made), count(&self.appends.in_the_hold));
        watch(Some(workspace(host)));
        gesture();
        watch(None);
        let made = count(&self.appends.made) - before.0;
        let inside = count(&self.appends.in_the_hold) - before.1;
        assert_eq!(made, rows, "{what}: una riga per nota, a gesto finito");
        assert_eq!(inside, 0, "{what}: append caduti nel prestito esclusivo");
    }

    /// Il processo muore adesso, e il vault si riapre: `gesture` fa la catena.
    #[track_caller]
    fn assert_chain_survives_a_crash(&self, gesture: impl FnOnce(&Host)) {
        let host = self.open();
        gesture(&host);
        let at_death = std::fs::read(self.root.join(ENTRIES)).expect("anagrafe");
        host.close();
        std::fs::write(self.root.join(ENTRIES), at_death).expect("anagrafe");

        let host = self.open();
        assert_eq!(self.data_of("c.md").as_deref(), Some("b.md"));
        assert_eq!(self.data_of("b.md").as_deref(), Some("a.md"));
        assert_eq!(self.data_of("a.md"), None);
        host.close();
    }
}

fn workspace(host: &Host) -> Custody<fub_kernel::Workspace> {
    host.with_session(None, |s| s.workspace().clone())
        .expect("il vault è aperto")
}

fn run(host: &Host, command: &str, args: serde_json::Value) {
    host.invoke_user_command(None, command, args, InvokeMode::Apply)
        .unwrap_or_else(|error| panic!("`{command}`: {error}"));
}

fn rename(host: &Host, from: &str, to: &str) {
    run(
        host,
        "note.rename",
        serde_json::json!({ "doc": from, "to": to }),
    );
}

/// Le rinomine fatte da un altro programma, viste in un lotto solo.
fn from_outside(bench: &Bench, host: &Host, pairs: &[(&str, &str)]) {
    let at = |doc: &str| bench.root.join(doc);
    let batch: Vec<ExternalChange> = pairs
        .iter()
        .map(|(from, to)| {
            std::fs::rename(at(from), at(to)).expect("rinomina da fuori");
            ExternalChange::Renamed {
                from: at(from),
                to: at(to),
            }
        })
        .collect();
    ExternalSync::new(workspace(host)).batch(&batch);
}

#[test]
fn every_way_to_rename_writes_its_rows_outside_the_hold() {
    let bench = Bench::new();
    let host = bench.open();
    bench.outside_the_hold(&host, "rinominare una nota", 1, || {
        rename(&host, "a.md", "z.md");
    });
    bench.outside_the_hold(&host, "spostare più note", 2, || {
        run(
            &host,
            "note.move",
            serde_json::json!({ "docs": ["z.md", "b.md"], "folder": "Altrove" }),
        );
    });
    bench.outside_the_hold(&host, "spostare una cartella", 3, || {
        run(
            &host,
            "folder.rename",
            serde_json::json!({ "folder": "Schede", "to": "Altrove/Schede" }),
        );
    });
    assert_eq!(
        bench.data_of("Altrove/Schede/2.md").as_deref(),
        Some("Schede/2.md")
    );
    host.close();
}

#[test]
fn renames_seen_from_outside_write_their_rows_outside_the_hold() {
    let bench = Bench::new();
    let host = bench.open();
    bench.outside_the_hold(&host, "due rinomine da fuori", 2, || {
        from_outside(&bench, &host, &[("a.md", "x.md"), ("b.md", "y.md")]);
    });
    host.close();
}

#[test]
fn a_chain_is_not_replayed_when_the_process_dies_after_it() {
    Bench::new().assert_chain_survives_a_crash(|host| {
        rename(host, "b.md", "c.md");
        rename(host, "a.md", "b.md");
    });
}

#[test]
fn a_chain_from_outside_is_not_replayed_when_the_process_dies_after_it() {
    let bench = Bench::new();
    bench.assert_chain_survives_a_crash(|host| {
        from_outside(&bench, host, &[("b.md", "c.md")]);
        from_outside(&bench, host, &[("a.md", "b.md")]);
    });
}
