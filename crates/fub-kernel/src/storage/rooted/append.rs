//! L'aggiunta in coda a un file del vault.

use std::io::{self, Write as _};

use camino::Utf8Path;
use cap_std::fs::OpenOptions;

use super::RootedFsStorage;

impl RootedFsStorage {
    /// La stessa regola della scrittura ([`Self::unsafe_write_target`]): un
    /// symlink, un hardlink o un target non regolare dentro il vault non si
    /// appende, perché le righe finirebbero nel file a cui il collegamento
    /// porta (un registro `.fub/journal.jsonl` che punta a una nota la
    /// riempirebbe di JSON). Si guarda prima di aprire e di nuovo sul file
    /// aperto, prima di scrivere un byte: un collegamento messo al posto del
    /// file fra le due cose ha un'altra identità e si rifiuta.
    pub(super) fn append_to(&self, path: &Utf8Path, bytes: &[u8]) -> io::Result<cap_std::fs::File> {
        self.create_parent(path)?;
        let refuse =
            |why: &str| io::Error::new(io::ErrorKind::InvalidInput, format!("{why}: {path}"));
        if self.unsafe_write_target(path)? {
            return Err(refuse(
                "append rifiutato su symlink, hardlink o target non regolare",
            ));
        }
        let mut options = OpenOptions::new();
        options.append(true).create(true);
        let mut file = self.dir.open_with(self.rel(path)?, &options)?;
        let opened = file.metadata()?;
        if !opened.is_file() || Self::handle_link_count(&file, &opened)? != 1 {
            return Err(refuse("append rifiutato su un target non regolare"));
        }
        let named = self.dir.symlink_metadata(self.rel(path)?)?;
        #[cfg(unix)]
        let same = {
            use cap_std::fs::MetadataExt;
            (named.dev(), named.ino()) == (opened.dev(), opened.ino())
        };
        // Su Windows i metadati non hanno l'identità: la dicono gli handle.
        #[cfg(windows)]
        let same = Self::handle_identity(&file.try_clone()?.into_std())? == self.identity(path)?;
        if named.file_type().is_symlink() || !same {
            return Err(refuse("target cambiato durante l'append"));
        }
        file.write_all(bytes)?;
        Ok(file)
    }
}
