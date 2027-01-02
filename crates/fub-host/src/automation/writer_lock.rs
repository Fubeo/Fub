//! Il lock di scrittura di un vault: uno scrittore alla volta, fra i processi.

use fub_kernel::snapshot::INNER_WRITER_LOCK;

use crate::regular_file::{
    is_not_regular, open_dir_nofollow, open_regular, open_regular_in, Access,
};

/// Il suffisso del **lock di scrittura** di un vault: il file è fratello della
/// radice, `<cartella madre>/.<nome>.writer.lock`, come il lock degli snapshot.
///
/// Sta fuori dal vault apposta. Uno snapshot applicato sostituisce la radice
/// intera con una rename, e l'azzeramento della demo la cancella: un lock
/// dentro `.fub/` cambiava inode in tutti e due i casi, e un secondo processo
/// otteneva un lock «nuovo» mentre il primo credeva di tenere ancora il vecchio.
/// Il file non si rimuove mai: l'inode deve restare lo stesso fra i processi.
/// Dove accanto non si può scrivere vale [`INNER_WRITER_LOCK`].
pub const WRITER_LOCK_SUFFIX: &str = ".writer.lock";

/// La chiave di catalogo dell'errore «un altro processo sta già scrivendo in
/// questo vault». Viaggia in un [`PluginError::Conflict`](fub_abi::PluginError):
/// chi deve distinguerlo da un altro conflitto usa [`is_writer_busy`].
pub const E_WRITER_BUSY: &str = "host.vault.writer_busy";

/// Il possesso esclusivo, fra processi, del diritto di scrivere in un vault.
///
/// Lo prende [`Host`](crate::Host) quando apre un vault e lo tiene la sessione
/// finché non è chiusa: le shell (app, CLI, host nativo) non lo prendono da
/// sé. L'handle aperto è il lease; chiuderlo lo rilascia, anche se il processo
/// muore.
pub struct VaultWriterLock {
    _file: std::fs::File,
    /// Il lock dentro il vault, quando mentre lo si prendeva è comparso anche
    /// quello accanto.
    _inner: Option<std::fs::File>,
}

/// Il path del lock di scrittura di `root`, che deve essere già canonica.
pub fn writer_lock_path(root: &std::path::Path) -> std::io::Result<std::path::PathBuf> {
    let invalid = || {
        std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "vault root has no parent for its writer lock",
        )
    };
    let parent = root.parent().ok_or_else(invalid)?;
    let name = root.file_name().ok_or_else(invalid)?;
    let mut file = std::ffi::OsString::from(".");
    file.push(name);
    file.push(WRITER_LOCK_SUFFIX);
    Ok(parent.join(file))
}

/// Prende il lock di scrittura di `root` (canonica) senza aspettare:
/// `WouldBlock` se un altro lo tiene.
///
/// Di norma è il file accanto alla radice. Dove quello non si può creare (la
/// cartella madre non si scrive, o la radice è quella di un disco) il lock è
/// [`INNER_WRITER_LOCK`], dentro il vault: lì una rename della radice non può
/// avvenire, e l'inode resta lo stesso.
///
/// I due file valgono insieme: chi tiene l'uno guarda anche l'altro **dopo**
/// aver preso il suo, così di due processi che partono insieme con permessi
/// diversi almeno uno vede l'altro.
///
/// Il lock interno si cerca e si crea soltanto in una cartella `.fub` vera.
pub(crate) fn lock_vault_writer(root: &std::path::Path) -> std::io::Result<VaultWriterLock> {
    let (folder, name) = INNER_WRITER_LOCK
        .rsplit_once('/')
        .expect("il lock interno sta in una cartella");
    let folder = root.join(folder);
    if let Some(beside) = lock_beside(root)? {
        // Si guarda e si lascia: tenerlo aperto fermerebbe, su Windows, la
        // rename della radice di uno snapshot.
        if let Some(folder) = real_folder(&folder)? {
            match open_regular_in(&folder, name, Access::Read) {
                Ok(file) => try_lock(&file)?,
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
                Err(error) => return Err(error),
            }
        }
        return Ok(VaultWriterLock {
            _file: beside,
            _inner: None,
        });
    }
    match std::fs::create_dir(&folder) {
        Err(error) if error.kind() != std::io::ErrorKind::AlreadyExists => return Err(error),
        _ => {}
    }
    let folder = real_folder(&folder)?.ok_or_else(|| {
        std::io::Error::new(
            std::io::ErrorKind::NotADirectory,
            "the machine folder is not a real folder",
        )
    })?;
    let inner = open_regular_in(&folder, name, Access::Lock)?;
    try_lock(&inner)?;
    Ok(match lock_beside(root)? {
        Some(beside) => VaultWriterLock {
            _file: beside,
            _inner: Some(inner),
        },
        None => VaultWriterLock {
            _file: inner,
            _inner: None,
        },
    })
}

/// La cartella `path` aperta, o `None` se lì non c'è una cartella vera.
fn real_folder(path: &std::path::Path) -> std::io::Result<Option<cap_std::fs::Dir>> {
    match open_dir_nofollow(path) {
        Ok(folder) => Ok(Some(folder)),
        Err(error) => match std::fs::symlink_metadata(path) {
            Ok(found) if found.is_dir() => Err(error),
            Ok(_) => Ok(None),
            Err(missing) if missing.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(_) => Err(error),
        },
    }
}

/// Il lock accanto alla radice, preso. `None` se lì non c'è e non si può
/// creare; se c'è ma non si apre è un errore, perché un altro può tenerlo.
fn lock_beside(root: &std::path::Path) -> std::io::Result<Option<std::fs::File>> {
    let Ok(path) = writer_lock_path(root) else {
        return Ok(None);
    };
    // Un collegamento o una cartella al posto del lock farebbe bloccare a due
    // processi due file diversi: la regola vale all'apertura, non prima.
    let file = match open_regular(&path, Access::Lock) {
        Ok(file) => file,
        Err(error) if is_unwritable(&error) => match open_regular(&path, Access::Read) {
            Ok(file) => file,
            Err(read) if read.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(_) => return Err(error),
        },
        Err(error) => return Err(error),
    };
    try_lock(&file)?;
    Ok(Some(file))
}

// Il lock di std è `flock` su Unix e `LockFileEx` su Windows, e muore col
// processo; l'handle aperto possiede il lease. La contesa è `WouldBlock`
// su ogni piattaforma: `fs2` su Windows dava l'errore grezzo 33, e un
// secondo scrittore diventava un guasto di I/O invece che «occupato».
fn try_lock(file: &std::fs::File) -> std::io::Result<()> {
    file.try_lock().map_err(|error| match error {
        std::fs::TryLockError::WouldBlock => std::io::Error::from(std::io::ErrorKind::WouldBlock),
        std::fs::TryLockError::Error(error) => error,
    })
}

fn is_unwritable(error: &std::io::Error) -> bool {
    use std::io::ErrorKind::{PermissionDenied, ReadOnlyFilesystem};
    matches!(error.kind(), PermissionDenied | ReadOnlyFilesystem) && !is_not_regular(error)
}

/// L'errore è «un altro processo scrive già in questo vault»?
pub fn is_writer_busy(error: &fub_abi::PluginError) -> bool {
    matches!(
        error,
        fub_abi::PluginError::Conflict(fub_abi::text::Text::Message(message))
            if message.key == E_WRITER_BUSY
    )
}

#[cfg(test)]
mod tests {
    /// Il lock dello scrittore è un file regolare accanto al vault: una
    /// cartella o un collegamento al suo posto si rifiutano all'apertura, e
    /// il file a cui il collegamento porta resta com'era.
    #[test]
    fn a_writer_lock_that_is_not_a_regular_file_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("vault");
        std::fs::create_dir(&root).unwrap();
        let path = super::writer_lock_path(&root).unwrap();
        std::fs::create_dir(&path).unwrap();
        let error = super::lock_vault_writer(&root).err().expect("una cartella");
        assert!(crate::regular_file::is_not_regular(&error), "{error:?}");
        std::fs::remove_dir(&path).unwrap();
        #[cfg(unix)]
        {
            let target = dir.path().join("altrove");
            std::fs::write(&target, b"intatto").unwrap();
            std::os::unix::fs::symlink(&target, &path).unwrap();
            let error = super::lock_vault_writer(&root)
                .err()
                .expect("un collegamento");
            assert!(crate::regular_file::is_not_regular(&error), "{error:?}");
            assert_eq!(std::fs::read(&target).unwrap(), b"intatto");
            std::fs::remove_file(&path).unwrap();
        }
        let held = super::lock_vault_writer(&root).expect("un file regolare si prende");
        assert_eq!(
            super::lock_vault_writer(&root)
                .err()
                .map(|error| error.kind()),
            Some(std::io::ErrorKind::WouldBlock)
        );
        drop(held);
    }
}
