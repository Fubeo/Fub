//! Un elenco fatto mentre qualcuno toglie file da quella cartella riesce: la
//! voce sparita è una voce in meno. Una cartella che non c'è resta un errore.

use camino::Utf8PathBuf;
use fub_kernel::storage::{FsStorage, RootedFsStorage, VaultStorage};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

#[test]
fn a_file_removed_meanwhile_does_not_fail_the_listing() {
    let dir = tempfile::tempdir().unwrap();
    let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).unwrap();
    std::fs::write(root.join("resta.md"), "resta").unwrap();
    let rooted = RootedFsStorage::open(&root).unwrap();
    let stop = AtomicBool::new(false);
    std::thread::scope(|scope| {
        scope.spawn(|| {
            while !stop.load(Ordering::Relaxed) {
                for n in 0..200 {
                    std::fs::write(root.join(format!("{n}.tmp")), "x").unwrap();
                }
                for n in 0..200 {
                    std::fs::remove_file(root.join(format!("{n}.tmp"))).unwrap();
                }
            }
        });
        let until = Instant::now() + Duration::from_millis(600);
        let mut failed = None;
        while failed.is_none() && Instant::now() < until {
            for storage in [&FsStorage as &dyn VaultStorage, &rooted] {
                match storage.list(&root) {
                    Ok(all) if all.iter().any(|e| e.path == root.join("resta.md")) => {}
                    other => failed = Some(format!("{other:?}")),
                }
            }
        }
        stop.store(true, Ordering::Relaxed);
        assert_eq!(failed, None);
    });
    assert!(FsStorage.list(&root.join("assente")).is_err());
    assert!(rooted.list(&root.join("assente")).is_err());
}
