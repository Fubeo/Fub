//! L'elenco di una cartella del vault.

use std::io;

use camino::Utf8Path;

use super::super::{utf8_entry_path, DirEntry};
use super::RootedFsStorage;

impl RootedFsStorage {
    pub(super) fn list_entries(&self, dir: &Utf8Path) -> io::Result<Vec<DirEntry>> {
        let read = if dir == self.root {
            self.dir.entries()?
        } else {
            self.dir.read_dir(self.rel(dir)?)?
        };
        // Una voce tolta mentre si elenca è una voce in meno, non un elenco
        // fallito: basta che ci sia ancora la cartella.
        let (mut out, mut gone) = (Vec::new(), false);
        for entry in read {
            let entry = entry?;
            let Some(path) = utf8_entry_path(dir, &entry.file_name()) else {
                continue;
            };
            match Self::stat_entry(&entry) {
                Ok(stat) => out.push(DirEntry { path, stat }),
                Err(error) if error.kind() == io::ErrorKind::NotFound => gone = true,
                Err(error) => return Err(error),
            }
        }
        if gone {
            self.stat_following(dir)?;
        }
        if out.is_empty() && dir == self.root {
            self.root_still_there()?;
        }
        out.sort_by(|a, b| a.path.cmp(&b.path));
        Ok(out)
    }

    /// La radice è ancora una cartella che esiste?
    ///
    /// L'handle preso al mount sopravvive alla cartella: cancellata, Linux la
    /// elenca **vuota** invece di rifiutare, e una cartella sparita passerebbe
    /// per un vault svuotato. Chi cammina ne dedurrebbe che ogni nota è stata
    /// tolta. Una cartella cancellata non ha più nomi, e si riconosce da lì;
    /// una spostata altrove ne ha ancora uno, e l'handle la segue. Su Windows
    /// l'handle aperto impedisce la cancellazione.
    fn root_still_there(&self) -> io::Result<()> {
        #[cfg(unix)]
        {
            use cap_std::fs::MetadataExt;
            if self.dir.dir_metadata()?.nlink() == 0 {
                return Err(io::Error::new(
                    io::ErrorKind::NotFound,
                    "la cartella del vault non c'è più",
                ));
            }
        }
        Ok(())
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use crate::storage::VaultStorage;
    use camino::Utf8PathBuf;

    #[test]
    fn a_vanished_root_is_not_an_empty_vault() {
        let temp = tempfile::tempdir().unwrap();
        let base = Utf8PathBuf::from_path_buf(temp.path().to_owned()).unwrap();
        let root = base.join("vault");
        std::fs::create_dir(&root).unwrap();
        let storage = RootedFsStorage::open(&root).unwrap();
        // Vuota ma presente: un elenco vuoto, non un errore.
        assert_eq!(storage.list(&root).unwrap().len(), 0);

        std::fs::write(root.join("Nota.md"), "x").unwrap();
        // Spostata altrove: l'handle la segue, e le note ci sono.
        let moved = base.join("altrove");
        std::fs::rename(&root, &moved).unwrap();
        assert_eq!(storage.list(&root).unwrap().len(), 1);

        std::fs::remove_dir_all(&moved).unwrap();
        // Rifatta con lo stesso nome non è la cartella aperta al mount.
        std::fs::create_dir(&root).unwrap();
        let error = storage.list(&root).unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::NotFound);
    }
}
