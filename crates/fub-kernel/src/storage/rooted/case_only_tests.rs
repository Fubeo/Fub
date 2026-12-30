//! La rinomina di sole maiuscole (`nota.md` → `Nota.md`) insieme a un
//! salvataggio, dove i due nomi sono lo stesso file.
use super::*;

#[cfg(unix)]
#[test]
fn move_between_aliases_of_one_lock_takes_it_once() {
    let temp = tempfile::tempdir().unwrap();
    let root = Utf8PathBuf::from_path_buf(temp.path().to_owned()).unwrap();
    let storage = RootedFsStorage::open(&root).unwrap();
    let from = root.join("nota.md");
    let to = root.join("Nota.md");
    storage.write(&from, b"testo").unwrap();
    // Dove il caso non conta (APFS di default) i due compagni di lock sono
    // già lo stesso file; dove il caso conta lo diventano con un hardlink.
    std::fs::write(root.join(".nota.md.lock"), b"").unwrap();
    if let Err(error) = std::fs::hard_link(root.join(".nota.md.lock"), root.join(".Nota.md.lock")) {
        assert_eq!(error.kind(), io::ErrorKind::AlreadyExists, "{error}");
    }
    {
        use std::os::unix::fs::MetadataExt;
        let inode = |name: &str| std::fs::metadata(root.join(name)).unwrap().ino();
        assert_eq!(inode(".nota.md.lock"), inode(".Nota.md.lock"));
    }

    let (_, moved) = super::tests::finishes_within(std::time::Duration::from_secs(5), move || {
        storage.rename_no_replace(&from, &to)
    });
    moved
        .expect("un lock preso due volte dallo stesso processo aspetta sé stesso")
        .unwrap();
    assert_eq!(std::fs::read(root.join("Nota.md")).unwrap(), b"testo");
}

/// Lo stato di chi rilascia un lock con due nomi dopo aver tolto il primo: il
/// secondo porta già al lock che un altro writer ha appena creato e preso.
#[test]
fn releasing_a_lock_with_two_names_leaves_the_lock_of_who_came_after() {
    let temp = tempfile::tempdir().unwrap();
    let root = Utf8PathBuf::from_path_buf(temp.path().to_owned()).unwrap();
    let storage = RootedFsStorage::open(&root).unwrap();
    let (mine, file) = storage.open_lock(&root.join("nota.md"), true).unwrap();
    let (theirs, held_by_them) = storage.open_lock(&root.join("altra.md"), true).unwrap();
    drop(HeldLock {
        storage: &storage,
        names: vec![mine.clone(), theirs.clone()],
        file,
    });
    assert!(!mine.as_std_path().exists());
    assert!(
        storage.still_names(&theirs, &held_by_them).unwrap(),
        "il lock di un altro writer è stato tolto"
    );
}

/// Un salvataggio dopo l'altro mentre il nome cambia maiuscole avanti e
/// indietro: nessuna scrittura riuscita va persa e resta un file solo. Dove il
/// caso conta i due nomi sono due file, e la prova non dice niente.
#[test]
fn saves_during_case_only_renames_are_never_lost() {
    const SAVES: u32 = 150;
    let temp = tempfile::tempdir().unwrap();
    let root = Utf8PathBuf::from_path_buf(temp.path().to_owned()).unwrap();
    let (small, big) = (root.join("nota.md"), root.join("Nota.md"));
    let storage = RootedFsStorage::open(&root).unwrap();
    storage.write(&small, b"0").unwrap();
    if !storage.exists(&big) {
        return;
    }
    let done = std::sync::atomic::AtomicBool::new(false);
    std::thread::scope(|scope| {
        let writers: Vec<_> = [&small, &big]
            .into_iter()
            .map(|path| {
                let storage = RootedFsStorage::open(&root).unwrap();
                scope.spawn(move || {
                    let mut saved = 0;
                    while saved < SAVES {
                        // Durante la sostituzione Windows può negare la
                        // lettura per un attimo: si rilegge.
                        let Ok(before) = storage.read(path) else {
                            continue;
                        };
                        let count: u32 = std::str::from_utf8(&before).unwrap().parse().unwrap();
                        let after = (count + 1).to_string();
                        if let ConditionalWrite::Written(_) = storage
                            .write_if_unchanged(path, Some(&before), after.as_bytes())
                            .unwrap()
                        {
                            saved += 1;
                        }
                    }
                })
            })
            .collect();
        let renamer = scope.spawn(|| {
            let (mut from, mut to) = (&small, &big);
            while !done.load(std::sync::atomic::Ordering::Relaxed) {
                storage.rename_no_replace(from, to).unwrap();
                std::mem::swap(&mut from, &mut to);
            }
        });
        let results: Vec<_> = writers.into_iter().map(|writer| writer.join()).collect();
        done.store(true, std::sync::atomic::Ordering::Relaxed);
        renamer.join().unwrap();
        for result in results {
            result.unwrap();
        }
    });
    assert_eq!(
        storage.read(&small).unwrap(),
        (2 * SAVES).to_string().into_bytes()
    );
    let names: Vec<_> = std::fs::read_dir(&root)
        .unwrap()
        .map(|entry| entry.unwrap().file_name())
        .collect();
    assert_eq!(names.len(), 1, "{names:?}");
}
