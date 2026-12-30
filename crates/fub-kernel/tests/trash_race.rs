//! Il cestino mentre un altro processo lo cambia.

use std::sync::Arc;

use camino::{Utf8Path, Utf8PathBuf};
use fub_abi::DocId;
use fub_kernel::settings::MachineSettings;
use fub_kernel::storage::{DirEntry, FsStorage, Stat, VaultStorage};
use fub_kernel::{FormatRegistry, Workspace};

/// Un altro processo toglie `.trash/Via` fra l'elenco del cestino e il suo.
struct FolderVanishes(FsStorage);

impl VaultStorage for FolderVanishes {
    fn read(&self, path: &Utf8Path) -> std::io::Result<Vec<u8>> {
        self.0.read(path)
    }
    fn write(&self, path: &Utf8Path, bytes: &[u8]) -> std::io::Result<Stat> {
        self.0.write(path, bytes)
    }
    fn update(
        &self,
        path: &Utf8Path,
        merge: fub_kernel::storage::Merge<'_>,
    ) -> std::io::Result<()> {
        self.0.update(path, merge)
    }
    fn append(&self, path: &Utf8Path, bytes: &[u8]) -> std::io::Result<()> {
        self.0.append(path, bytes)
    }
    fn rename(&self, from: &Utf8Path, to: &Utf8Path) -> std::io::Result<()> {
        self.0.rename(from, to)
    }
    fn rename_no_replace(&self, from: &Utf8Path, to: &Utf8Path) -> std::io::Result<()> {
        self.0.rename_no_replace(from, to)
    }
    fn remove(&self, path: &Utf8Path) -> std::io::Result<()> {
        self.0.remove(path)
    }
    fn list(&self, dir: &Utf8Path) -> std::io::Result<Vec<DirEntry>> {
        if dir.file_name() == Some("Via") && dir.exists() {
            std::fs::remove_dir_all(dir)?;
        }
        self.0.list(dir)
    }
    fn stat(&self, path: &Utf8Path) -> std::io::Result<Stat> {
        self.0.stat(path)
    }
    fn file_identity(
        &self,
        path: &Utf8Path,
    ) -> std::io::Result<Option<fub_kernel::storage::FileIdentity>> {
        self.0.file_identity(path)
    }
    fn change_stamp(&self, path: &Utf8Path) -> std::io::Result<Option<u64>> {
        self.0.change_stamp(path)
    }
    fn remove_empty_dir(&self, dir: &Utf8Path) -> std::io::Result<()> {
        self.0.remove_empty_dir(dir)
    }
}

/// La cartella che sparisce durante l'elenco è vuota: le altre voci si
/// mostrano, e si svuotano.
#[test]
fn a_folder_that_vanishes_does_not_hide_the_trash() {
    let dir = tempfile::tempdir().expect("tempdir");
    let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("utf8");
    std::fs::write(root.join("One.txt"), "first").unwrap();
    let mut ws = Workspace::on(
        &root,
        FormatRegistry::new(),
        Arc::new(FolderVanishes(FsStorage)),
        MachineSettings::in_memory(),
    )
    .expect("the vault opens");
    ws.reindex().expect("reindex");
    ws.delete_document(&DocId::new("One.txt")).expect("trashed");

    let gone = root.join(".trash/Via");
    let put_back = || {
        std::fs::create_dir_all(&gone).unwrap();
        std::fs::write(gone.join("altra.txt"), "x").unwrap();
    };
    put_back();
    assert_eq!(ws.list_trash().expect("the list").len(), 1);
    assert!(!gone.exists(), "the race did not happen");

    put_back();
    assert_eq!(ws.empty_trash().expect("emptied"), 1);
    assert!(ws.list_trash().unwrap().is_empty());
}
