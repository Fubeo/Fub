use std::io::{self, Write as _};
use std::path::Path;

use camino::{Utf8Path, Utf8PathBuf};
#[cfg(windows)]
use cap_std::fs::OpenOptionsExt;
use cap_std::fs::{Dir, Metadata, OpenOptions};
use cap_std::{ambient_authority, AmbientAuthority};

use super::{
    folder_refuses, refuse_read_only, same_parent_resolution_name, temp_name, ConditionalWrite,
    DirEntry, EntryKind, FileIdentity, FileWitness, Merge, Stat, VaultStorage, WriteBits,
};

/// Filesystem di produzione ancorato alla directory aperta al mount.
///
/// `root` resta soltanto il namespace logico usato dal kernel. Le operazioni
/// reali non lo riaprono mai: lo trasformano in un path relativo e passano da
/// `Dir`, quindi sostituire il nome ambientale della root dopo il mount non può
/// reindirizzare letture o scritture fuori dal capability originario.
pub struct RootedFsStorage {
    root: Utf8PathBuf,
    dir: Dir,
    /// Guasto iniettato nel sync delle cartelle: un `fsync` che fallisce non
    /// si provoca su un filesystem di prova.
    #[cfg(all(test, unix))]
    dir_sync_fault: std::sync::Mutex<Option<i32>>,
    /// Le cartelle di cui si è chiesto il sync, nell'ordine.
    #[cfg(all(test, unix))]
    dir_sync_log: std::sync::Mutex<Vec<Utf8PathBuf>>,
}

impl std::fmt::Debug for RootedFsStorage {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("RootedFsStorage")
            .field("root", &self.root)
            .finish_non_exhaustive()
    }
}
#[cfg(windows)]
fn rename_no_replace_windows(
    source_dir: &Dir,
    from: &Path,
    destination_dir: &Dir,
    destination_name: &Path,
) -> io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Wdk::Storage::FileSystem::{
        FileRenameInformation, NtSetInformationFile, FILE_RENAME_INFORMATION,
    };
    use windows_sys::Win32::Foundation::RtlNtStatusToDosError;
    use windows_sys::Win32::Storage::FileSystem::{
        FILE_FLAG_BACKUP_SEMANTICS, FILE_GENERIC_READ, FILE_SHARE_DELETE, FILE_SHARE_READ,
        FILE_SHARE_WRITE,
    };
    use windows_sys::Win32::System::IO::IO_STATUS_BLOCK;

    let mut options = OpenOptions::new();
    options
        .read(true)
        .access_mode(FILE_GENERIC_READ | windows_sys::Win32::Storage::FileSystem::DELETE)
        .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE)
        // Anche le cartelle si spostano (lo spazio per-documento di una nota):
        // senza questo flag CreateFileAtW apre con FILE_NON_DIRECTORY_FILE e
        // una cartella risponde «accesso negato».
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS);
    let source = source_dir.open_with(from, &options)?;
    let name: Vec<u16> = destination_name.as_os_str().encode_wide().collect();
    let name_bytes = std::mem::size_of_val(name.as_slice());
    // Il contratto NT richiede sizeof(struct) più i byte del nome, inclusa
    // quindi la coda della struttura e non soltanto l'offset di FileName.
    let total = std::mem::size_of::<FILE_RENAME_INFORMATION>()
        .checked_add(name_bytes)
        .and_then(|total| u32::try_from(total).ok())
        .ok_or_else(|| {
            io::Error::new(
                io::ErrorKind::InvalidInput,
                "nome di destinazione troppo lungo",
            )
        })?;
    let words = (total as usize).div_ceil(std::mem::size_of::<u64>());
    let mut buffer = vec![0_u64; words];
    let info = buffer.as_mut_ptr().cast::<FILE_RENAME_INFORMATION>();
    let mut status_block = IO_STATUS_BLOCK::default();
    // Il buffer azzerato e allineato a u64 contiene l'intero record e il nome.
    // NtSetInformationFile risolve il nome relativamente al directory handle:
    // non riconverte la destinazione in un path Win32 ambientale.
    // L'handle sorgente è sincrono e rimane vivo fino al completamento.
    unsafe {
        (*info).Anonymous.Flags = 0;
        (*info).RootDirectory = destination_dir.as_raw_handle() as _;
        (*info).FileNameLength = name_bytes as u32;
        std::ptr::copy_nonoverlapping(
            name.as_ptr(),
            std::ptr::addr_of_mut!((*info).FileName).cast::<u16>(),
            name.len(),
        );
        let status = NtSetInformationFile(
            source.as_raw_handle() as _,
            &mut status_block,
            info.cast(),
            total,
            FileRenameInformation,
        );
        if status < 0 {
            return Err(io::Error::from_raw_os_error(
                RtlNtStatusToDosError(status) as i32
            ));
        }
    }
    Ok(())
}

/// L'esito del sync di una cartella, al netto di ciò che il supporto non sa
/// fare.
///
/// `EINVAL`, `ENOTSUP`/`EOPNOTSUPP` e `ENOSYS` dicono che quel sync il
/// filesystem non lo offre (condivisioni di rete, alcuni FUSE): non esiste una
/// durabilità migliore da ottenere lì, e rifiutare ogni scrittura renderebbe il
/// vault inutilizzabile. Ogni altro guasto risale.
#[cfg(unix)]
fn dir_sync_outcome(result: io::Result<()>) -> io::Result<()> {
    match result {
        Err(error)
            if error.kind() == io::ErrorKind::Unsupported
                // Una lista e non un pattern: su Linux `ENOTSUP` ed
                // `EOPNOTSUPP` sono lo stesso numero, su macOS no.
                || error.raw_os_error().is_some_and(|code| {
                    [libc::EINVAL, libc::ENOTSUP, libc::EOPNOTSUPP, libc::ENOSYS].contains(&code)
                }) =>
        {
            Ok(())
        }
        other => other,
    }
}

impl RootedFsStorage {
    pub fn open(root: &Utf8Path) -> io::Result<Self> {
        Self::open_with_authority(root, ambient_authority())
    }

    fn open_with_authority(root: &Utf8Path, authority: AmbientAuthority) -> io::Result<Self> {
        let dir = Dir::open_ambient_dir(root.as_std_path(), authority)?;
        let storage = Self {
            root: root.to_owned(),
            dir,
            #[cfg(all(test, unix))]
            dir_sync_fault: std::sync::Mutex::new(None),
            #[cfg(all(test, unix))]
            dir_sync_log: std::sync::Mutex::new(Vec::new()),
        };
        Ok(storage)
    }

    /// Verifica il capability *dopo* averlo aperto: directory e scrivibilità
    /// appartengono all'handle, non al nome ambientale che potrebbe cambiare.
    fn verify_mount_handle(&self) -> io::Result<()> {
        let metadata = self.dir.dir_metadata()?;
        if !metadata.is_dir() {
            return Err(io::Error::new(
                io::ErrorKind::NotADirectory,
                format!("la radice {} non è una cartella", self.root),
            ));
        }
        let mut options = OpenOptions::new();
        options.write(true).create_new(true);
        for _ in 0..32 {
            let probe = format!(
                ".fub-mount-probe-{}-{}",
                std::process::id(),
                super::TMP_SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
            );
            match self.dir.open_with(&probe, &options) {
                Ok(file) => {
                    drop(file);
                    return self.dir.remove_file(&probe);
                }
                Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
                Err(error) if error.kind() == io::ErrorKind::PermissionDenied => {
                    return Err(io::Error::new(
                        io::ErrorKind::PermissionDenied,
                        format!("non si ha permesso di scrivere su {}", self.root),
                    ));
                }
                Err(error) => return Err(error),
            }
        }
        Err(io::Error::new(
            io::ErrorKind::AlreadyExists,
            "non si trova un nome libero per la sonda di mount",
        ))
    }

    fn rel<'a>(&self, path: &'a Utf8Path) -> io::Result<&'a Path> {
        let relative = path.strip_prefix(&self.root).map_err(|_| {
            io::Error::new(
                io::ErrorKind::PermissionDenied,
                format!("{path} è fuori dalla root montata {}", self.root),
            )
        })?;
        if relative.as_str().is_empty() {
            Ok(Path::new("."))
        } else {
            Ok(relative.as_std_path())
        }
    }

    fn rel_buf(&self, path: &Utf8Path) -> io::Result<std::path::PathBuf> {
        Ok(self.rel(path)?.to_owned())
    }
    fn parent_dir_and_name(&self, path: &Utf8Path) -> io::Result<(Dir, std::path::PathBuf)> {
        let relative = self.rel(path)?;
        let name = relative.file_name().ok_or_else(|| {
            io::Error::new(
                io::ErrorKind::InvalidInput,
                format!("{path} non è un file rinominabile"),
            )
        })?;
        let parent = relative.parent().unwrap_or_else(|| Path::new("."));
        let dir = if parent == Path::new(".") || parent.as_os_str().is_empty() {
            self.dir.try_clone()?
        } else {
            self.dir.open_dir(parent)?
        };
        Ok((dir, std::path::PathBuf::from(name)))
    }

    fn identity(&self, path: &Utf8Path) -> io::Result<FileIdentity> {
        #[cfg(unix)]
        {
            use cap_std::fs::MetadataExt;
            let metadata = self.dir.metadata(self.rel(path)?)?;
            Ok(FileIdentity {
                volume: metadata.dev(),
                file: metadata.ino(),
            })
        }
        #[cfg(windows)]
        {
            use std::mem::MaybeUninit;
            use std::os::windows::io::AsRawHandle;
            use windows_sys::Win32::Storage::FileSystem::{
                GetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION, FILE_FLAG_BACKUP_SEMANTICS,
            };
            // Anche una cartella ha un'identità (lo spazio per-documento che
            // cambia solo le maiuscole): senza il flag si apre solo un file.
            let mut options = OpenOptions::new();
            options.read(true).custom_flags(FILE_FLAG_BACKUP_SEMANTICS);
            let file = self.dir.open_with(self.rel(path)?, &options)?;
            let mut info = MaybeUninit::<BY_HANDLE_FILE_INFORMATION>::zeroed();
            // SAFETY: l'handle resta vivo e il puntatore indica storage valido.
            let ok =
                unsafe { GetFileInformationByHandle(file.as_raw_handle() as _, info.as_mut_ptr()) };
            if ok == 0 {
                return Err(io::Error::last_os_error());
            }
            // SAFETY: un ritorno non-zero inizializza la struttura.
            let info = unsafe { info.assume_init() };
            Ok(FileIdentity {
                volume: info.dwVolumeSerialNumber as u64,
                file: ((info.nFileIndexHigh as u64) << 32) | info.nFileIndexLow as u64,
            })
        }
    }

    fn create_parent(&self, path: &Utf8Path) -> io::Result<()> {
        let Some(parent) = path.parent() else {
            return Ok(());
        };
        if parent == self.root || parent.as_str().is_empty() {
            return Ok(());
        }
        let rel = self.rel(parent)?;
        self.dir.create_dir_all(rel)
    }

    /// [`create_parent`](Self::create_parent) per chi promette durabilità.
    ///
    /// Una cartella appena creata è soltanto un nome nel suo genitore: finché
    /// quel genitore non è sincronizzato, un crash può toglierla insieme al file
    /// che ci si è appena posato dentro. Il sync del genitore diretto, che fa chi
    /// pubblica, copre l'ultimo nome e non le cartelle nate qui.
    fn create_parent_synced(&self, path: &Utf8Path) -> io::Result<()> {
        let mut missing = Vec::new();
        let mut cursor = path.parent();
        while let Some(dir) = cursor {
            if dir == self.root || dir.as_str().is_empty() {
                break;
            }
            match self.dir.symlink_metadata(self.rel(dir)?) {
                Ok(_) => break,
                Err(error) if error.kind() == io::ErrorKind::NotFound => missing.push(dir),
                Err(error) => return Err(error),
            }
            cursor = dir.parent();
        }
        self.create_parent(path)?;
        // Dall'alto verso il basso: ogni nome nuovo diventa durevole prima di
        // quello che contiene. Una cartella creata nel frattempo da un altro
        // writer costa soltanto un sync in più.
        for dir in missing.into_iter().rev() {
            self.sync_dir(dir.parent().unwrap_or(&self.root))?;
        }
        Ok(())
    }

    fn stat_metadata(metadata: &Metadata, kind: EntryKind) -> Stat {
        let mtime = metadata
            .modified()
            .ok()
            .and_then(|time| time.into_std().duration_since(std::time::UNIX_EPOCH).ok())
            .map(|duration| duration.as_millis().min(u64::MAX as u128) as u64)
            .unwrap_or(0);
        Stat {
            kind,
            size: if kind == EntryKind::File {
                metadata.len()
            } else {
                0
            },
            mtime,
        }
    }

    fn stat_following(&self, path: &Utf8Path) -> io::Result<Stat> {
        if path == self.root {
            let metadata = self.dir.dir_metadata()?;
            return Ok(Self::stat_metadata(&metadata, EntryKind::Dir));
        }
        let metadata = self.dir.metadata(self.rel(path)?)?;
        let kind = if metadata.is_dir() {
            EntryKind::Dir
        } else if metadata.is_file() {
            EntryKind::File
        } else {
            EntryKind::Other
        };
        Ok(Self::stat_metadata(&metadata, kind))
    }

    fn unsafe_write_target(&self, path: &Utf8Path) -> io::Result<bool> {
        let rel = self.rel(path)?;
        let metadata = match self.dir.symlink_metadata(rel) {
            Ok(metadata) => metadata,
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(false),
            Err(error) => return Err(error),
        };
        if metadata.file_type().is_symlink() {
            return Ok(true);
        }
        if metadata.is_file() && self.link_count(path, &metadata)? != 1 {
            return Ok(true);
        }
        Ok(!metadata.is_file())
    }

    /// I nomi del file a `path`. Su Unix bastano i metadati già letti; su
    /// Windows il numero sta soltanto sull'handle, e il file si apre per
    /// chiederlo a [`Self::handle_link_count`].
    fn link_count(&self, path: &Utf8Path, metadata: &Metadata) -> io::Result<u64> {
        #[cfg(unix)]
        {
            use cap_std::fs::MetadataExt;
            let _ = path;
            Ok(metadata.nlink())
        }
        #[cfg(windows)]
        {
            let file = self.dir.open(self.rel(path)?)?;
            Self::handle_link_count(&file, metadata)
        }
    }

    /// I nomi del file **già aperto**: su Unix dai suoi metadati, su Windows
    /// dal suo handle. [`Self::link_count`] su Windows riapre il path, e fra
    /// la prima apertura e la seconda il nome può portare a un altro file:
    /// chi ha già un handle conta su quello.
    fn handle_link_count(file: &cap_std::fs::File, metadata: &Metadata) -> io::Result<u64> {
        #[cfg(unix)]
        {
            use cap_std::fs::MetadataExt;
            let _ = file;
            Ok(metadata.nlink())
        }
        #[cfg(windows)]
        {
            use std::mem::MaybeUninit;
            use std::os::windows::io::AsRawHandle;
            use windows_sys::Win32::Storage::FileSystem::{
                GetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION,
            };
            let _ = metadata;
            let mut info = MaybeUninit::<BY_HANDLE_FILE_INFORMATION>::zeroed();
            // SAFETY: `info` è storage valido per la syscall e l'handle resta
            // vivo per l'intera chiamata (lo tiene `file`, preso in prestito).
            let ok =
                unsafe { GetFileInformationByHandle(file.as_raw_handle() as _, info.as_mut_ptr()) };
            if ok == 0 {
                return Err(io::Error::last_os_error());
            }
            // SAFETY: un ritorno non-zero inizializza la struttura.
            Ok(unsafe { info.assume_init() }.nNumberOfLinks as u64)
        }
    }

    /// Rende durevoli i nomi dentro `dir`: la rinomina che pubblica una
    /// scrittura, uno spostamento, una rimozione.
    ///
    /// Su Unix l'esito risale. Una scrittura il cui nome non è diventato
    /// durevole non può rispondere `Ok`: chi la riceve la tratta come
    /// definitiva e butta la copia di sicurezza (la bozza), che dopo un crash
    /// sarebbe l'unica rimasta. Si tollera soltanto il supporto che il sync
    /// di una cartella non lo sa fare affatto ([`dir_sync_outcome`]).
    ///
    /// Su Windows una cartella non si sincronizza: `FlushFileBuffers` vuole un
    /// handle scrivibile, che una cartella aperta qui non ha, e NTFS rende
    /// durevole il nome col suo journal. Il tentativo resta senza esito, come
    /// è sempre stato.
    fn sync_dir(&self, dir: &Utf8Path) -> io::Result<()> {
        #[cfg(unix)]
        {
            // Non l'handle di `Dir` né `open_dir`: su Linux cap-std apre le
            // cartelle con `O_PATH`, e `fsync` su quel descrittore risponde
            // sempre `EBADF`. Serve un'apertura in lettura vera.
            use cap_std::fs::OpenOptionsExt as _;
            let rel = if dir == self.root {
                Path::new(".")
            } else {
                self.rel(dir)?
            };
            let mut options = OpenOptions::new();
            options.read(true).custom_flags(libc::O_DIRECTORY);
            let opened = self.dir.open_with(rel, &options)?;
            #[cfg(all(test, unix))]
            self.dir_sync_log.lock().unwrap().push(dir.to_owned());
            #[cfg(all(test, unix))]
            if let Some(code) = *self.dir_sync_fault.lock().unwrap() {
                return dir_sync_outcome(Err(io::Error::from_raw_os_error(code)));
            }
            dir_sync_outcome(opened.into_std().sync_all())
        }
        #[cfg(not(unix))]
        {
            let opened = if dir == self.root {
                self.dir.try_clone()
            } else {
                self.rel(dir).and_then(|rel| self.dir.open_dir(rel))
            };
            if let Ok(dir) = opened {
                let _ = dir.into_std_file().sync_all();
            }
            Ok(())
        }
    }

    fn sync_parents(&self, from: &Utf8Path, to: Option<&Utf8Path>) -> io::Result<()> {
        let mut seen = Vec::with_capacity(2);
        for path in std::iter::once(from).chain(to) {
            if let Some(parent) = path.parent() {
                if !seen.iter().any(|known: &Utf8PathBuf| known == parent) {
                    seen.push(parent.to_owned());
                    self.sync_dir(parent)?;
                }
            }
        }
        Ok(())
    }

    fn write_inner(&self, path: &Utf8Path, bytes: &[u8], durable: bool) -> io::Result<Stat> {
        if durable {
            self.create_parent_synced(path)?;
        } else {
            self.create_parent(path)?;
        }
        if self.unsafe_write_target(path)? {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                format!("scrittura rifiutata su symlink, hardlink o target non regolare: {path}"),
            ));
        }
        let rel = self.rel_buf(path)?;
        let name = path.file_name().unwrap_or("senza-nome");
        let parent = path.parent().unwrap_or(&self.root);
        // Ciò che c'è già al nome: un'assenza vuol dire file nuovo, ogni altro
        // guasto risale, perché senza guardarlo non si sa se lo si può
        // sovrascrivere. Un file in sola lettura si rifiuta qui, prima del
        // temporaneo, così la cartella resta com'era (PA T59).
        let existing = crate::error::optional(self.dir.metadata(&rel))?;
        if let Some(metadata) = &existing {
            refuse_read_only(path, WriteBits::of_cap(metadata))?;
        }
        let permissions = existing.map(|m| m.permissions());

        let mut options = OpenOptions::new();
        options.write(true).create_new(true);
        let (tmp, mut file) = {
            let mut opened = None;
            for _ in 0..64 {
                let tmp_abs = parent.join(temp_name(name));
                let tmp = self.rel_buf(&tmp_abs)?;
                match self.dir.open_with(&tmp, &options) {
                    Ok(file) => {
                        opened = Some((tmp, file));
                        break;
                    }
                    Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
                    Err(error) => return Err(folder_refuses(parent, error)),
                }
            }
            opened.ok_or_else(|| {
                io::Error::new(
                    io::ErrorKind::AlreadyExists,
                    format!("non si trova un temporaneo libero accanto a {path}"),
                )
            })?
        };
        let result = (|| {
            file.write_all(bytes)?;
            if let Some(permissions) = permissions {
                file.set_permissions(permissions)?;
            }
            if durable {
                file.sync_all()?;
            }
            let metadata = file.metadata()?;
            let stat = Self::stat_metadata(&metadata, EntryKind::File);
            drop(file);
            // Ricontrolla subito prima della pubblicazione: un target diventato
            // nel frattempo symlink/hardlink/non-regolare non viene staccato.
            if self.unsafe_write_target(path)? {
                return Err(io::Error::new(
                    io::ErrorKind::InvalidInput,
                    format!("target cambiato durante la scrittura: {path}"),
                ));
            }
            self.dir.rename(&tmp, &self.dir, &rel)?;
            if durable {
                // Il nome è già pubblicato: un guasto qui non lo ritira, ma
                // dice a chi chiama che la scrittura non è ancora definitiva.
                self.sync_parents(path, None)?;
            }
            Ok(stat)
        })();
        if result.is_err() {
            let _ = self.dir.remove_file(&tmp);
        }
        result
    }

    /// Apre il compagno di lock di `path`, creandolo se manca, senza
    /// acquisirlo. `create_parent` è falso per chi il genitore non deve
    /// crearlo: la sorgente di uno spostamento, che se manca non si sposta.
    fn open_lock(
        &self,
        path: &Utf8Path,
        create_parent: bool,
    ) -> io::Result<(Utf8PathBuf, std::fs::File)> {
        if create_parent {
            self.create_parent(path).inspect_err(|error| {
                tracing::error!(target: "fub.storage", %path, %error,
                    operation = "create_parent", "preparazione del lock fallita");
            })?;
        }
        let parent = path.parent().unwrap_or(&self.root);
        let name = path.file_name().unwrap_or("senza-nome");
        let lock_abs = parent.join(format!(".{name}.lock"));
        let lock_rel = self.rel_buf(&lock_abs)?;
        let mut options = OpenOptions::new();
        options.write(true).create_new(true);
        // La creazione concorrente non esclusiva del lock nuovo può restituire
        // ENOENT su macOS. Si elegge invece un creatore con create_new: soltanto
        // AlreadyExists autorizza ad aprire il lock pubblicato dall'altro writer.
        // Il file non si tronca e non si sostituisce; lo toglie chi lo tiene, al
        // rilascio ([`HeldLock`]). Per questo il lock visto con AlreadyExists può
        // sparire prima dell'apertura: NotFound in quel punto è un rilascio
        // avvenuto nel frattempo, e si torna a creare. Su Windows un lock appena
        // tolto ma ancora aperto da qualcuno («delete pending») risponde
        // «accesso negato» finché l'ultimo handle non si chiude: si riprova, per
        // un tempo limitato, perché un vero divieto non passa da sé.
        let patience = std::time::Instant::now() + super::LOCK_RETRY_INTERVAL;
        let lock = loop {
            let attempt = match self.dir.open_with(&lock_rel, &options) {
                Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {
                    match self
                        .dir
                        .open_with(&lock_rel, OpenOptions::new().write(true))
                    {
                        Err(error) if error.kind() == io::ErrorKind::NotFound => continue,
                        other => other,
                    }
                }
                other => other,
            };
            match attempt {
                Err(error)
                    if cfg!(windows)
                        && error.kind() == io::ErrorKind::PermissionDenied
                        && std::time::Instant::now() < patience =>
                {
                    std::thread::sleep(super::RETRY_LOCK);
                }
                other => break other,
            }
        }
        .inspect_err(|error| {
            tracing::error!(target: "fub.storage", %path, %error,
                operation = "open_lock", "apertura del lock fallita");
        })?
        .into_std();
        Ok((lock_abs, lock))
    }

    fn acquire_lock(path: &Utf8Path, lock: &std::fs::File) -> io::Result<()> {
        // `File::lock` è disponibile dal MSRV 1.89. Per il backend di
        // produzione il lock è parte della promessa CAS: se non si può
        // acquisire, l'operazione fallisce invece di degradare in best-effort.
        lock.lock().inspect_err(|error| {
            tracing::error!(target: "fub.storage", %path, %error,
                operation = "acquire_lock", "acquisizione del lock fallita");
        })
    }

    /// L'identità del file dietro un handle già aperto: su Unix dai suoi
    /// metadati, su Windows dal suo handle, come [`Self::handle_link_count`].
    fn handle_identity(file: &std::fs::File) -> io::Result<FileIdentity> {
        #[cfg(unix)]
        {
            use std::os::unix::fs::MetadataExt;
            let metadata = file.metadata()?;
            Ok(FileIdentity {
                volume: metadata.dev(),
                file: metadata.ino(),
            })
        }
        #[cfg(windows)]
        {
            use std::mem::MaybeUninit;
            use std::os::windows::io::AsRawHandle;
            use windows_sys::Win32::Storage::FileSystem::{
                GetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION,
            };
            let mut info = MaybeUninit::<BY_HANDLE_FILE_INFORMATION>::zeroed();
            // SAFETY: l'handle resta vivo per l'intera chiamata (lo tiene
            // `file`, preso in prestito) e il puntatore indica storage valido.
            let ok =
                unsafe { GetFileInformationByHandle(file.as_raw_handle() as _, info.as_mut_ptr()) };
            if ok == 0 {
                return Err(io::Error::last_os_error());
            }
            // SAFETY: un ritorno non-zero inizializza la struttura.
            let info = unsafe { info.assume_init() };
            Ok(FileIdentity {
                volume: info.dwVolumeSerialNumber as u64,
                file: ((info.nFileIndexHigh as u64) << 32) | info.nFileIndexLow as u64,
            })
        }
    }

    /// Il nome `lock` porta ancora al file `held` appena acquisito?
    ///
    /// È la metà del protocollo che rende sicuro togliere il lock al rilascio.
    /// Chi aspettava sull'handle di un lock che il detentore ha poi tolto
    /// ottiene il lock di un file **senza nome**: un terzo writer ne crea uno
    /// nuovo e lo prende subito, e i due starebbero insieme nella sezione
    /// protetta. Chi si accorge che il nome non porta più al suo file lascia
    /// l'handle e riparte da capo. Un nome sparito (o, su Windows, in
    /// cancellazione) è la stessa risposta: il lock non è più quello.
    fn still_names(&self, lock: &Utf8Path, held: &std::fs::File) -> io::Result<bool> {
        let held = Self::handle_identity(held)?;
        match self.identity(lock) {
            Ok(named) => Ok(named == held),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(false),
            Err(error) if cfg!(windows) && error.kind() == io::ErrorKind::PermissionDenied => {
                Ok(false)
            }
            Err(error) => Err(error),
        }
    }

    fn locked_operation<T>(path: &Utf8Path, f: impl FnOnce() -> io::Result<T>) -> io::Result<T> {
        // Il log distingue il guasto del lock da quello della transazione,
        // senza sostituire l'errore I/O né perdere kind e raw_os_error.
        f().inspect_err(|error| {
            tracing::error!(target: "fub.storage", %path, %error,
                operation = "locked_operation", "operazione sotto lock fallita");
        })
    }

    /// Prende il lock di `path` e lo rende come [`HeldLock`], che al rilascio
    /// toglie il proprio file.
    fn hold_lock(&self, path: &Utf8Path, create_parent: bool) -> io::Result<HeldLock<'_>> {
        loop {
            let (lock_path, lock) = self.open_lock(path, create_parent)?;
            Self::acquire_lock(path, &lock)?;
            if self.still_names(&lock_path, &lock)? {
                return Ok(HeldLock {
                    storage: self,
                    names: vec![lock_path],
                    file: lock,
                });
            }
        }
    }

    fn with_lock<T>(&self, path: &Utf8Path, f: impl FnOnce() -> io::Result<T>) -> io::Result<T> {
        let _held = self.hold_lock(path, true)?;
        Self::locked_operation(path, f)
    }

    /// Lo stesso protocollo di [`with_lock`](Self::with_lock) su due path,
    /// per lo spostamento che li tocca entrambi.
    ///
    /// Una CAS che crea la destinazione la pubblica con una rinomina che
    /// sostituisce: se nel frattempo uno spostamento vi avesse portato un altro
    /// file, la pubblicazione lo cancellerebbe senza errori. Una CAS sulla
    /// sorgente, all'inverso, la ricreerebbe accanto al file appena spostato.
    /// Tenere entrambi i lock rende le due operazioni una prima dell'altra.
    ///
    /// L'ordine di acquisizione è l'identità del file di lock, non il nome: due
    /// spostamenti incrociati si aspettano altrimenti a vicenda, e due nomi
    /// diversi possono indicare lo stesso lock dove il caso non conta. In quel
    /// caso (`nota` → `Nota`) il lock si prende una volta sola: un secondo
    /// lock dello stesso processo sullo stesso file aspetterebbe sé stesso.
    ///
    /// Al rilascio si tolgono tutti e due i compagni: quello della sorgente
    /// resterebbe altrimenti accanto a un file che non c'è più, ed è il lock
    /// che il cestino lasciava nella cartella della nota.
    fn with_move_locks<T>(
        &self,
        from: &Utf8Path,
        to: &Utf8Path,
        f: impl FnOnce() -> io::Result<T>,
    ) -> io::Result<T> {
        let _held = loop {
            let (from_lock_path, from_lock) = self.open_lock(from, false)?;
            let (to_lock_path, to_lock) = self.open_lock(to, true)?;
            let from_identity = Self::handle_identity(&from_lock)?;
            let to_identity = Self::handle_identity(&to_lock)?;
            if from_identity == to_identity {
                Self::acquire_lock(from, &from_lock)?;
                if self.still_names(&from_lock_path, &from_lock)?
                    && self.still_names(&to_lock_path, &from_lock)?
                {
                    drop(to_lock);
                    break vec![HeldLock {
                        storage: self,
                        names: vec![from_lock_path, to_lock_path],
                        file: from_lock,
                    }];
                }
                continue;
            }
            let (first, second) = if from_identity < to_identity {
                (
                    (from, from_lock_path, from_lock),
                    (to, to_lock_path, to_lock),
                )
            } else {
                (
                    (to, to_lock_path, to_lock),
                    (from, from_lock_path, from_lock),
                )
            };
            Self::acquire_lock(first.0, &first.2)?;
            Self::acquire_lock(second.0, &second.2)?;
            let first_named = self.still_names(&first.1, &first.2)?;
            let second_named = self.still_names(&second.1, &second.2)?;
            if first_named && second_named {
                // Il vettore si lascia cadere in ordine: il primo preso si
                // rilascia per primo, e l'ordine non conta per chi aspetta.
                break vec![
                    HeldLock {
                        storage: self,
                        names: vec![first.1],
                        file: first.2,
                    },
                    HeldLock {
                        storage: self,
                        names: vec![second.1],
                        file: second.2,
                    },
                ];
            }
            // Un lock il cui nome porta ancora a lui torna libero senza
            // toglierlo: chi lo aspetta lo troverà valido al prossimo giro.
        };
        Self::locked_operation(to, f)
    }

    /// Toglie un compagno di lock **tenuto**: è l'ultima mossa del detentore,
    /// prima di chiudere l'handle che lo tiene. Un lock che non è vuoto non è
    /// nato qui — Fub non ci scrive mai — e non si toglie: è un file di
    /// qualcun altro che porta lo stesso nome. Un errore resta nel log e non
    /// cambia l'esito dell'operazione protetta, che è già avvenuta: il file
    /// rimasto lo toglie la prossima apertura del vault
    /// ([`VaultStorage::remove_abandoned_lock`]).
    fn remove_held_lock(&self, lock: &Utf8Path, held: &std::fs::File) {
        match held.metadata() {
            Ok(metadata) if metadata.len() == 0 => {}
            Ok(_) => return,
            Err(error) => {
                tracing::warn!(target: "fub.storage", %lock, %error,
                    "lock non tolto: metadati illeggibili");
                return;
            }
        }
        let removed = self
            .rel_buf(lock)
            .and_then(|relative| self.dir.remove_file(relative));
        match removed {
            Ok(()) => {}
            Err(error) if error.kind() == io::ErrorKind::NotFound => {}
            Err(error) => tracing::warn!(target: "fub.storage", %lock, %error,
                "lock non tolto al rilascio"),
        }
    }

    fn current_bytes(&self, path: &Utf8Path) -> io::Result<Option<Vec<u8>>> {
        match self.read(path) {
            Ok(bytes) => Ok(Some(bytes)),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(error) => Err(error),
        }
    }
    /// Spostamento senza sostituzione per chi non ha la primitiva atomica del
    /// sistema. I lock di [`with_move_locks`](Self::with_move_locks) sono già
    /// presi: tengono fuori gli altri writer cooperativi fra la verifica e la
    /// rinomina.
    #[cfg(not(windows))]
    fn rename_no_replace_checked(&self, from: &Utf8Path, to: &Utf8Path) -> io::Result<()> {
        match self.dir.symlink_metadata(self.rel(to)?) {
            Ok(_) => {
                if same_parent_resolution_name(from, to) && self.same_file(from, to) {
                    return self.rename(from, to);
                }
                return Err(io::Error::new(
                    io::ErrorKind::AlreadyExists,
                    format!("{to}: esiste già"),
                ));
            }
            Err(error) if error.kind() == io::ErrorKind::NotFound => {}
            Err(error) => return Err(error),
        }
        self.rename(from, to)
    }

    fn rename_no_replace_locked(&self, from: &Utf8Path, to: &Utf8Path) -> io::Result<()> {
        #[cfg(unix)]
        {
            use std::os::unix::io::AsRawFd;

            // Aprire i due genitori tramite `Dir` prima della syscall mantiene
            // la risoluzione dentro la capability anche se un processo cambia
            // nel frattempo il nome ambientale di una cartella.
            let (from_parent, from_name) = self.parent_dir_and_name(from)?;
            let (to_parent, to_name) = self.parent_dir_and_name(to)?;
            match super::rename_no_replace_at(
                from_parent.as_raw_fd(),
                &from_name,
                to_parent.as_raw_fd(),
                &to_name,
            ) {
                Ok(true) => self.sync_parents(from, Some(to)),
                Ok(false) => self.rename_no_replace_checked(from, to),
                Err(error)
                    if error.kind() == io::ErrorKind::AlreadyExists
                        && same_parent_resolution_name(from, to)
                        && self.same_file(from, to) =>
                {
                    self.rename(from, to)
                }
                Err(error) => Err(error),
            }
        }

        #[cfg(windows)]
        {
            let from_rel = self.rel(from)?;
            let (to_parent, to_name) = self.parent_dir_and_name(to)?;
            match rename_no_replace_windows(&self.dir, from_rel, &to_parent, &to_name) {
                Ok(()) => self.sync_parents(from, Some(to)),
                Err(error)
                    if error.kind() == io::ErrorKind::AlreadyExists
                        && same_parent_resolution_name(from, to)
                        && self.same_file(from, to) =>
                {
                    self.rename(from, to)
                }
                Err(error) => Err(error),
            }
        }

        #[cfg(not(any(unix, windows)))]
        self.rename_no_replace_checked(from, to)
    }
}

/// Un compagno di lock **tenuto**: i nomi che portano al file e l'handle che
/// tiene il lock.
///
/// Il file si toglie al rilascio, e nell'ordine che rende la rimozione sicura:
/// prima il nome, finché il lock è ancora tenuto, poi l'handle. Chi arriva dopo
/// la rimozione non trova il nome e ne crea uno nuovo; chi aspettava
/// sull'handle vecchio lo ottiene e si accorge, con
/// [`still_names`](RootedFsStorage::still_names), che il nome non porta più a
/// lui. Così nessun compagno resta nel vault dopo un'operazione finita — la
/// cartella che si sincronizza con un altro programma non vede file nascosti
/// di Fub — e l'esclusione fra i writer resta quella di prima.
struct HeldLock<'a> {
    storage: &'a RootedFsStorage,
    names: Vec<Utf8PathBuf>,
    file: std::fs::File,
}

impl Drop for HeldLock<'_> {
    fn drop(&mut self) {
        for name in &self.names {
            self.storage.remove_held_lock(name, &self.file);
        }
        // `file` si chiude dopo questo corpo, e con lui si rilascia il lock.
    }
}

impl VaultStorage for RootedFsStorage {
    fn read(&self, path: &Utf8Path) -> io::Result<Vec<u8>> {
        self.dir.read(self.rel(path)?)
    }

    fn read_pieces(&self, path: &Utf8Path, piece: &mut dyn FnMut(&[u8])) -> io::Result<()> {
        super::read_in_pieces(self.dir.open(self.rel(path)?)?, piece)
    }

    /// Seek + lettura limitata dentro la capability: apre via `Dir`, salta a
    /// `offset`, legge al massimo `len` byte. `len == 0` non apre oltre la
    /// stat; oltre la fine torna vuoto. Mai path ambientali.
    fn read_at(&self, path: &Utf8Path, offset: u64, len: usize) -> io::Result<Vec<u8>> {
        if len == 0 {
            self.stat_following(path)?;
            return Ok(Vec::new());
        }
        let file = self.dir.open(self.rel(path)?)?;
        let size = file.metadata()?.len();
        super::read_bounded(file, size, offset, len)
    }

    fn write(&self, path: &Utf8Path, bytes: &[u8]) -> io::Result<Stat> {
        self.write_inner(path, bytes, true)
    }

    fn write_derived(&self, path: &Utf8Path, bytes: &[u8]) -> io::Result<Stat> {
        self.write_inner(path, bytes, false)
    }

    fn write_if_unchanged(
        &self,
        path: &Utf8Path,
        expected: Option<&[u8]>,
        bytes: &[u8],
    ) -> io::Result<ConditionalWrite> {
        // Prima del lock, che crea i genitori senza sincronizzarli: le cartelle
        // nuove diventano durevoli come nella scrittura diretta.
        self.create_parent_synced(path)?;
        self.with_lock(path, || {
            let current = self.current_bytes(path)?;
            if current.as_deref() != expected {
                return Ok(ConditionalWrite::Changed);
            }
            self.write(path, bytes).map(ConditionalWrite::Written)
        })
    }

    fn update(&self, path: &Utf8Path, merge: Merge<'_>) -> io::Result<()> {
        self.create_parent_synced(path)?;
        self.with_lock(path, || {
            let current = self.current_bytes(path)?;
            if let Some(bytes) = merge(current.as_deref())? {
                self.write(path, &bytes)?;
            }
            Ok(())
        })
    }

    fn update_derived(&self, path: &Utf8Path, merge: Merge<'_>) -> io::Result<()> {
        self.with_lock(path, || {
            let current = self.current_bytes(path)?;
            if let Some(bytes) = merge(current.as_deref())? {
                self.write_derived(path, &bytes)?;
            }
            Ok(())
        })
    }

    /// La stessa regola della scrittura ([`Self::unsafe_write_target`]): un
    /// symlink, un hardlink o un target non regolare dentro il vault non si
    /// appende, perché le righe finirebbero nel file a cui il collegamento
    /// porta (un registro `.fub/journal.jsonl` che punta a una nota la
    /// riempirebbe di JSON). Si guarda prima di aprire e di nuovo sul file
    /// aperto, prima di scrivere un byte: un collegamento messo al posto del
    /// file fra le due cose ha un'altra identità e si rifiuta.
    fn append(&self, path: &Utf8Path, bytes: &[u8]) -> io::Result<()> {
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
        #[cfg(unix)]
        {
            use cap_std::fs::MetadataExt;
            let named = self.dir.symlink_metadata(self.rel(path)?)?;
            if named.file_type().is_symlink()
                || (named.dev(), named.ino()) != (opened.dev(), opened.ino())
            {
                return Err(refuse("target cambiato durante l'append"));
            }
        }
        file.write_all(bytes)
    }

    fn rename(&self, from: &Utf8Path, to: &Utf8Path) -> io::Result<()> {
        self.create_parent_synced(to)?;
        self.dir.rename(self.rel(from)?, &self.dir, self.rel(to)?)?;
        self.sync_parents(from, Some(to))
    }

    fn rename_no_replace(&self, from: &Utf8Path, to: &Utf8Path) -> io::Result<()> {
        self.create_parent_synced(to)?;
        // Anche dove la primitiva del sistema è atomica (`renameat2` con
        // `RENAME_NOREPLACE`) i lock servono: l'atomicità vale contro un file
        // già presente, non contro una CAS che sta per pubblicarne uno. Su
        // Windows la sorgente serializzata evita inoltre due successi sullo
        // stesso file verso destinazioni differenti.
        self.with_move_locks(from, to, || self.rename_no_replace_locked(from, to))
    }

    fn move_in_no_replace(&self, outside: &Utf8Path, to: &Utf8Path) -> io::Result<()> {
        if outside.starts_with(&self.root) {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                format!("{outside} è dentro la root montata: si sposta con rename_no_replace"),
            ));
        }
        let (Some(source_parent), Some(source_name)) = (outside.parent(), outside.file_name())
        else {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                format!("{outside} non è un file rinominabile"),
            ));
        };
        self.create_parent_synced(to)?;
        self.with_lock(to, || {
            // La sorgente è del sistema e si apre per nome; la destinazione
            // passa dalla capability, come ogni scrittura del vault.
            let source_dir =
                Dir::open_ambient_dir(source_parent.as_std_path(), ambient_authority())?;
            let source_name = Path::new(source_name);
            let (to_parent, to_name) = self.parent_dir_and_name(to)?;
            #[cfg(unix)]
            {
                use std::os::unix::io::AsRawFd;
                let moved = super::rename_no_replace_at(
                    source_dir.as_raw_fd(),
                    source_name,
                    to_parent.as_raw_fd(),
                    &to_name,
                )?;
                if !moved {
                    // Senza la primitiva del sistema: il lucchetto di `to`
                    // tiene fuori gli altri writer fra la verifica e la mossa.
                    match to_parent.symlink_metadata(&to_name) {
                        Ok(_) => {
                            return Err(io::Error::new(
                                io::ErrorKind::AlreadyExists,
                                format!("{to}: esiste già"),
                            ))
                        }
                        Err(error) if error.kind() == io::ErrorKind::NotFound => {}
                        Err(error) => return Err(error),
                    }
                    source_dir.rename(source_name, &to_parent, &to_name)?;
                }
            }
            #[cfg(windows)]
            rename_no_replace_windows(&source_dir, source_name, &to_parent, &to_name)?;
            #[cfg(not(any(unix, windows)))]
            {
                if to_parent.symlink_metadata(&to_name).is_ok() {
                    return Err(io::Error::new(
                        io::ErrorKind::AlreadyExists,
                        format!("{to}: esiste già"),
                    ));
                }
                source_dir.rename(source_name, &to_parent, &to_name)?;
            }
            self.sync_parents(to, None)
        })
    }

    fn remove(&self, path: &Utf8Path) -> io::Result<()> {
        self.dir.remove_file(self.rel(path)?)?;
        self.sync_parents(path, None)
    }

    fn list(&self, dir: &Utf8Path) -> io::Result<Vec<DirEntry>> {
        let read = if dir == self.root {
            self.dir.entries()?
        } else {
            self.dir.read_dir(self.rel(dir)?)?
        };
        let mut out = Vec::new();
        for entry in read {
            let entry = entry?;
            let Some(path) = super::utf8_entry_path(dir, &entry.file_name()) else {
                continue;
            };
            let file_type = entry.file_type()?;
            let kind = if file_type.is_dir() {
                EntryKind::Dir
            } else if file_type.is_file() {
                EntryKind::File
            } else {
                EntryKind::Other
            };
            let stat = if kind == EntryKind::Other {
                Stat {
                    kind,
                    size: 0,
                    mtime: 0,
                }
            } else {
                Self::stat_metadata(&entry.metadata()?, kind)
            };
            out.push(DirEntry { path, stat });
        }
        out.sort_by(|a, b| a.path.cmp(&b.path));
        Ok(out)
    }

    fn stat(&self, path: &Utf8Path) -> io::Result<Stat> {
        self.stat_following(path)
    }
    fn stat_no_follow(&self, path: &Utf8Path) -> io::Result<Stat> {
        if path == self.root {
            let metadata = self.dir.dir_metadata()?;
            return Ok(Self::stat_metadata(&metadata, EntryKind::Dir));
        }
        let metadata = self.dir.symlink_metadata(self.rel(path)?)?;
        let kind = if metadata.file_type().is_symlink() {
            EntryKind::Other
        } else if metadata.is_dir() {
            EntryKind::Dir
        } else if metadata.is_file() {
            EntryKind::File
        } else {
            EntryKind::Other
        };
        Ok(Self::stat_metadata(&metadata, kind))
    }

    fn exists(&self, path: &Utf8Path) -> bool {
        if path == self.root {
            self.dir.dir_metadata().is_ok()
        } else {
            self.rel(path).is_ok_and(|rel| self.dir.exists(rel))
        }
    }

    fn file_identity(&self, path: &Utf8Path) -> io::Result<Option<FileIdentity>> {
        self.identity(path).map(Some)
    }

    fn change_stamp(&self, path: &Utf8Path) -> io::Result<Option<u64>> {
        #[cfg(unix)]
        {
            use cap_std::fs::MetadataExt;
            let metadata = self.dir.metadata(self.rel(path)?)?;
            Ok(Some(super::unix_change_stamp(
                metadata.ctime(),
                metadata.ctime_nsec(),
            )))
        }
        #[cfg(windows)]
        {
            use std::os::windows::io::AsRawHandle;
            let file = self.dir.open(self.rel(path)?)?;
            super::windows_change_stamp(file.as_raw_handle()).map(Some)
        }
        #[cfg(not(any(unix, windows)))]
        {
            let _ = path;
            Ok(None)
        }
    }

    /// Timbro e identità con una domanda sola: lo stesso `stat` su unix, lo
    /// stesso handle su Windows (vedi [`VaultStorage::witness`]).
    fn witness(&self, path: &Utf8Path) -> io::Result<FileWitness> {
        #[cfg(unix)]
        {
            use cap_std::fs::MetadataExt;
            let metadata = self.dir.metadata(self.rel(path)?)?;
            Ok(FileWitness {
                change_stamp: Some(super::unix_change_stamp(
                    metadata.ctime(),
                    metadata.ctime_nsec(),
                )),
                identity: Some(FileIdentity {
                    volume: metadata.dev(),
                    file: metadata.ino(),
                }),
            })
        }
        #[cfg(windows)]
        {
            use std::os::windows::io::AsRawHandle;
            use windows_sys::Win32::Storage::FileSystem::FILE_FLAG_BACKUP_SEMANTICS;
            let mut options = OpenOptions::new();
            options.read(true).custom_flags(FILE_FLAG_BACKUP_SEMANTICS);
            let file = self.dir.open_with(self.rel(path)?, &options)?;
            let handle = file.as_raw_handle();
            Ok(FileWitness {
                change_stamp: Some(super::windows_change_stamp(handle)?),
                identity: Some(super::windows_identity(handle)?),
            })
        }
        #[cfg(not(any(unix, windows)))]
        {
            let _ = path;
            Ok(FileWitness::default())
        }
    }

    fn same_file(&self, a: &Utf8Path, b: &Utf8Path) -> bool {
        if a == b {
            return true;
        }
        matches!((self.identity(a), self.identity(b)), (Ok(a), Ok(b)) if a == b)
    }

    fn mount_fence(&self, root: &Utf8Path) -> io::Result<()> {
        if root != self.root {
            return Err(io::Error::new(
                io::ErrorKind::PermissionDenied,
                format!("root inattesa: {root}; montata: {}", self.root),
            ));
        }
        self.verify_mount_handle()
    }

    fn root_validates(&self, root: &Utf8Path) -> io::Result<()> {
        self.mount_fence(root)
    }

    fn remove_dir_all(&self, dir: &Utf8Path) -> io::Result<()> {
        self.dir.remove_dir_all(self.rel(dir)?)?;
        self.sync_parents(dir, None)
    }

    /// Il lock si prende senza aspettare e si toglie solo se il nome porta
    /// ancora al file preso, con lo stesso controllo del detentore
    /// ([`still_names`](Self::still_names)): un writer che l'aveva aperto e non
    /// ancora preso lo trova tolto e riparte da capo. Un collegamento, un file
    /// non vuoto — Fub nel lock non scrive mai — o un supporto che il lock non
    /// lo sa fare restano dove sono.
    fn remove_abandoned_lock(&self, path: &Utf8Path) -> io::Result<bool> {
        if !path.file_name().is_some_and(super::is_write_lock) {
            return Ok(false);
        }
        let relative = self.rel_buf(path)?;
        match self.dir.symlink_metadata(&relative) {
            Ok(metadata) if metadata.is_file() && metadata.len() == 0 => {}
            Ok(_) => return Ok(false),
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(false),
            Err(error) => return Err(error),
        }
        let lock = match self
            .dir
            .open_with(&relative, OpenOptions::new().write(true))
        {
            Ok(lock) => lock.into_std(),
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(false),
            Err(error) => return Err(error),
        };
        match lock.try_lock() {
            Ok(()) => {}
            Err(std::fs::TryLockError::WouldBlock) => return Ok(false),
            Err(std::fs::TryLockError::Error(error)) => return Err(error),
        }
        if lock.metadata()?.len() != 0 || !self.still_names(path, &lock)? {
            return Ok(false);
        }
        match self.dir.remove_file(&relative) {
            Ok(()) => Ok(true),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(false),
            Err(error) => Err(error),
        }
    }

    fn remove_empty_dir(&self, dir: &Utf8Path) -> io::Result<()> {
        self.dir.remove_dir(self.rel(dir)?)?;
        self.sync_parents(dir, None)
    }

    fn create_dir(&self, dir: &Utf8Path) -> io::Result<()> {
        self.create_parent_synced(dir)?;
        self.dir.create_dir(self.rel(dir)?)?;
        self.sync_parents(dir, None)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Barrier};

    #[test]
    fn cooperative_cas_has_exactly_one_winner() {
        let temp = tempfile::tempdir().unwrap();
        let root = Utf8PathBuf::from_path_buf(temp.path().to_owned()).unwrap();
        let a = Arc::new(RootedFsStorage::open(&root).unwrap());
        let b = Arc::new(RootedFsStorage::open(&root).unwrap());
        let path = root.join("cas.txt");
        a.write(&path, b"base").unwrap();
        let barrier = Arc::new(Barrier::new(3));
        let run = |storage: Arc<RootedFsStorage>, value: &'static [u8], barrier: Arc<Barrier>| {
            let path = path.clone();
            std::thread::spawn(move || {
                barrier.wait();
                storage
                    .write_if_unchanged(&path, Some(b"base"), value)
                    .unwrap()
            })
        };
        let left = run(Arc::clone(&a), b"left", Arc::clone(&barrier));
        let right = run(Arc::clone(&b), b"right", Arc::clone(&barrier));
        barrier.wait();
        let outcomes = [left.join().unwrap(), right.join().unwrap()];
        assert_eq!(
            outcomes
                .iter()
                .filter(|o| matches!(o, ConditionalWrite::Written(_)))
                .count(),
            1
        );
        assert_eq!(
            outcomes
                .iter()
                .filter(|o| matches!(o, ConditionalWrite::Changed))
                .count(),
            1
        );
        let final_bytes = a.read(&path).unwrap();
        assert!(final_bytes == b"left" || final_bytes == b"right");
    }

    /// Esegue `operation` su un altro thread e rende il suo esito se è tornata
    /// entro `patience`: serve a provare che un'operazione **aspetta** un lock.
    /// Il ricevitore resta a chi deve raccogliere l'esito più tardi.
    fn finishes_within<T: Send + 'static>(
        patience: std::time::Duration,
        operation: impl FnOnce() -> T + Send + 'static,
    ) -> (std::sync::mpsc::Receiver<T>, Option<T>) {
        let (sender, receiver) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            let _ = sender.send(operation());
        });
        let early = receiver.recv_timeout(patience).ok();
        (receiver, early)
    }

    #[test]
    fn move_waits_for_a_cas_creating_its_destination() {
        let temp = tempfile::tempdir().unwrap();
        let root = Utf8PathBuf::from_path_buf(temp.path().to_owned()).unwrap();
        let cas = Arc::new(RootedFsStorage::open(&root).unwrap());
        let mover = Arc::new(RootedFsStorage::open(&root).unwrap());
        let from = root.join("note.md");
        let to = root.join("renamed.md");
        cas.write(&from, b"old").unwrap();

        // La CAS che crea `renamed.md` ha confrontato «assente» e sta per
        // pubblicare: è la finestra in cui lo spostamento portava lì la nota.
        let (in_window, window) = std::sync::mpsc::channel();
        let (publish, published) = std::sync::mpsc::channel::<()>();
        let creator = {
            let cas = Arc::clone(&cas);
            let to = to.clone();
            std::thread::spawn(move || {
                cas.with_lock(&to, || {
                    assert!(cas.current_bytes(&to)?.is_none());
                    in_window.send(()).unwrap();
                    published.recv().unwrap();
                    cas.write(&to, b"cas").map(drop)
                })
            })
        };
        window.recv().unwrap();

        let (moved, finished) = {
            let mover = Arc::clone(&mover);
            let (from, to) = (from.clone(), to.clone());
            finishes_within(std::time::Duration::from_millis(200), move || {
                mover.rename_no_replace(&from, &to)
            })
        };
        assert!(
            finished.is_none(),
            "lo spostamento non aspetta la CAS sulla destinazione"
        );
        publish.send(()).unwrap();
        creator.join().unwrap().unwrap();

        let error = moved
            .recv()
            .unwrap()
            .expect_err("la destinazione ora è occupata");
        assert_eq!(error.kind(), io::ErrorKind::AlreadyExists);
        assert_eq!(cas.read(&from).unwrap(), b"old");
        assert_eq!(cas.read(&to).unwrap(), b"cas");
    }

    #[test]
    fn move_waits_for_a_cas_rewriting_its_source() {
        let temp = tempfile::tempdir().unwrap();
        let root = Utf8PathBuf::from_path_buf(temp.path().to_owned()).unwrap();
        let cas = Arc::new(RootedFsStorage::open(&root).unwrap());
        let mover = Arc::new(RootedFsStorage::open(&root).unwrap());
        let from = root.join("note.md");
        let to = root.join("renamed.md");
        cas.write(&from, b"old").unwrap();

        let (in_window, window) = std::sync::mpsc::channel();
        let (publish, published) = std::sync::mpsc::channel::<()>();
        let writer = {
            let cas = Arc::clone(&cas);
            let from = from.clone();
            std::thread::spawn(move || {
                cas.write_if_unchanged(&from, Some(b"old"), b"new")
                    .and_then(|_| {
                        // Il protocollo vero è dentro `write_if_unchanged`; qui
                        // basta una seconda CAS trattenuta a metà sullo stesso
                        // lock per tenere aperta la finestra.
                        cas.with_lock(&from, || {
                            in_window.send(()).unwrap();
                            published.recv().unwrap();
                            cas.write(&from, b"newer").map(drop)
                        })
                    })
            })
        };
        window.recv().unwrap();

        let (moved, finished) = {
            let mover = Arc::clone(&mover);
            let (from, to) = (from.clone(), to.clone());
            finishes_within(std::time::Duration::from_millis(200), move || {
                mover.rename_no_replace(&from, &to)
            })
        };
        assert!(
            finished.is_none(),
            "lo spostamento non aspetta la CAS sulla sorgente"
        );
        publish.send(()).unwrap();
        writer.join().unwrap().unwrap();

        moved.recv().unwrap().unwrap();
        assert!(
            !cas.exists(&from),
            "la CAS non deve ricreare la sorgente spostata"
        );
        assert_eq!(cas.read(&to).unwrap(), b"newer");
    }

    #[test]
    fn crossed_moves_take_the_locks_in_one_order() {
        let temp = tempfile::tempdir().unwrap();
        let root = Utf8PathBuf::from_path_buf(temp.path().to_owned()).unwrap();
        let a = Arc::new(RootedFsStorage::open(&root).unwrap());
        let b = Arc::new(RootedFsStorage::open(&root).unwrap());
        let left = root.join("left.md");
        let right = root.join("right.md");
        a.write(&left, b"one").unwrap();

        // Un solo file rimbalza fra due nomi: ogni coppia di spostamenti
        // contende gli stessi due lock in versi opposti.
        let run = |storage: Arc<RootedFsStorage>, from: Utf8PathBuf, to: Utf8PathBuf| {
            std::thread::spawn(move || {
                for _ in 0..300 {
                    let _ = storage.rename_no_replace(&from, &to);
                }
            })
        };
        let forth = run(Arc::clone(&a), left.clone(), right.clone());
        let back = run(Arc::clone(&b), right.clone(), left.clone());
        let (done, joined) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            forth.join().unwrap();
            back.join().unwrap();
            let _ = done.send(());
        });
        joined
            .recv_timeout(std::time::Duration::from_secs(30))
            .expect("due spostamenti incrociati si aspettano a vicenda");
        assert!(a.exists(&left) != a.exists(&right));
    }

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
        if let Err(error) =
            std::fs::hard_link(root.join(".nota.md.lock"), root.join(".Nota.md.lock"))
        {
            assert_eq!(error.kind(), io::ErrorKind::AlreadyExists, "{error}");
        }
        {
            use std::os::unix::fs::MetadataExt;
            let inode = |name: &str| std::fs::metadata(root.join(name)).unwrap().ino();
            assert_eq!(inode(".nota.md.lock"), inode(".Nota.md.lock"));
        }

        let (_, moved) = finishes_within(std::time::Duration::from_secs(5), move || {
            storage.rename_no_replace(&from, &to)
        });
        moved
            .expect("un lock preso due volte dallo stesso processo aspetta sé stesso")
            .unwrap();
        assert_eq!(std::fs::read(root.join("Nota.md")).unwrap(), b"testo");
    }

    #[cfg(unix)]
    #[test]
    fn durable_write_reports_a_directory_that_did_not_sync() {
        let temp = tempfile::tempdir().unwrap();
        let root = Utf8PathBuf::from_path_buf(temp.path().to_owned()).unwrap();
        let storage = RootedFsStorage::open(&root).unwrap();
        let path = root.join("cartella/nota.md");
        storage.write(&path, b"prima").unwrap();

        *storage.dir_sync_fault.lock().unwrap() = Some(libc::EIO);
        let error = storage
            .write(&path, b"dopo")
            .expect_err("una scrittura non durevole non risponde Ok");
        assert_eq!(error.raw_os_error(), Some(libc::EIO));
        // Il guasto arriva quando il nome è già pubblicato: la scrittura non si
        // ritira, ma chi chiama sa che non è definitiva e tiene la bozza.
        assert_eq!(storage.read(&path).unwrap(), b"dopo");

        // Un dato derivato non promette durabilità e non la verifica.
        storage
            .write_derived(&root.join("derivato.bin"), b"x")
            .unwrap();
        let moved = storage.rename_no_replace(&path, &root.join("cartella/spostata.md"));
        assert_eq!(moved.unwrap_err().raw_os_error(), Some(libc::EIO));
    }

    /// La creazione con CAS rende durevoli le cartelle nate per lei, come la
    /// scrittura diretta: radice e antenati, non soltanto il genitore finale.
    #[cfg(unix)]
    #[test]
    fn conditional_creation_syncs_the_ancestors_it_creates() {
        let synced = |conditional: bool| {
            let temp = tempfile::tempdir().unwrap();
            let root = Utf8PathBuf::from_path_buf(temp.path().to_owned()).unwrap();
            let storage = RootedFsStorage::open(&root).unwrap();
            let path = root.join("Nuova/Sotto/Nota.md");
            if conditional {
                let outcome = storage.write_if_unchanged(&path, None, b"x").unwrap();
                assert!(matches!(outcome, ConditionalWrite::Written(_)));
            } else {
                storage.write(&path, b"x").unwrap();
            }
            let log = storage.dir_sync_log.lock().unwrap().clone();
            log.iter()
                .map(|dir| dir.strip_prefix(&root).unwrap().to_owned())
                .collect::<Vec<_>>()
        };
        let direct = synced(false);
        let conditional = synced(true);
        for want in ["", "Nuova", "Nuova/Sotto"] {
            assert!(direct.iter().any(|d| d == want), "{want}");
            assert!(
                conditional.iter().any(|d| d == want),
                "CAS must sync `{want}`: {conditional:?}"
            );
        }
    }

    #[cfg(unix)]
    #[test]
    fn a_medium_without_directory_sync_still_accepts_writes() {
        let temp = tempfile::tempdir().unwrap();
        let root = Utf8PathBuf::from_path_buf(temp.path().to_owned()).unwrap();
        let storage = RootedFsStorage::open(&root).unwrap();
        let path = root.join("nota.md");
        for code in [libc::EINVAL, libc::ENOTSUP, libc::EOPNOTSUPP, libc::ENOSYS] {
            *storage.dir_sync_fault.lock().unwrap() = Some(code);
            storage.write(&path, b"testo").unwrap();
        }
        assert_eq!(storage.read(&path).unwrap(), b"testo");
    }

    #[test]
    fn no_replace_keeps_source_and_destination_when_destination_exists() {
        let temp = tempfile::tempdir().unwrap();
        let root = Utf8PathBuf::from_path_buf(temp.path().to_owned()).unwrap();
        let storage = RootedFsStorage::open(&root).unwrap();
        let from = root.join("source.txt");
        let to = root.join("destination.txt");
        storage.write(&from, b"source").unwrap();
        storage.write(&to, b"destination").unwrap();

        let error = storage
            .rename_no_replace(&from, &to)
            .expect_err("an occupied destination must reject the move");
        assert_eq!(error.kind(), io::ErrorKind::AlreadyExists);
        assert_eq!(storage.read(&from).unwrap(), b"source");
        assert_eq!(storage.read(&to).unwrap(), b"destination");
    }

    #[test]
    fn concurrent_no_replace_moves_have_one_winner() {
        let temp = tempfile::tempdir().unwrap();
        let root = Utf8PathBuf::from_path_buf(temp.path().to_owned()).unwrap();
        let a = Arc::new(RootedFsStorage::open(&root).unwrap());
        let b = Arc::new(RootedFsStorage::open(&root).unwrap());
        let from = root.join("source.txt");
        let to = root.join("destination.txt");
        a.write(&from, b"source").unwrap();
        let barrier = Arc::new(Barrier::new(3));
        let run = |storage: Arc<RootedFsStorage>, barrier: Arc<Barrier>| {
            let from = from.clone();
            let to = to.clone();
            std::thread::spawn(move || {
                barrier.wait();
                storage.rename_no_replace(&from, &to)
            })
        };
        let left = run(Arc::clone(&a), Arc::clone(&barrier));
        let right = run(Arc::clone(&b), Arc::clone(&barrier));
        barrier.wait();
        let outcomes = [left.join().unwrap(), right.join().unwrap()];
        assert_eq!(outcomes.iter().filter(|outcome| outcome.is_ok()).count(), 1);
        assert_eq!(a.read(&to).unwrap(), b"source");
        assert!(!a.exists(&from));
    }

    #[test]
    fn no_replace_moves_unicode_names_between_directories() {
        let temp = tempfile::tempdir().unwrap();
        let root = Utf8Path::from_path(temp.path()).unwrap();
        let storage = RootedFsStorage::open(root).unwrap();
        let from = root.join("origine/source.txt");
        let to = root.join("destinazione/caffè-𐐀.txt");
        storage.write(&from, b"source").unwrap();

        storage.rename_no_replace(&from, &to).unwrap();

        assert_eq!(storage.read(&to).unwrap(), b"source");
        assert!(!storage.exists(&from));
    }

    // Su Windows cap_std nega FILE_SHARE_DELETE alle directory aperte:
    // la sostituzione del namespace è già impedita dall'handle del mount.
    #[cfg(unix)]
    #[test]
    fn no_replace_keeps_the_root_capability_and_unicode_destination() {
        let temp = tempfile::tempdir().unwrap();
        let parent = Utf8Path::from_path(temp.path()).unwrap();
        let root = parent.join("vault");
        let moved = parent.join("vault-originale");
        std::fs::create_dir(&root).unwrap();
        let storage = RootedFsStorage::open(&root).unwrap();
        let from = root.join("source.txt");
        let destination = "cartella/caffè-𐐀.txt";
        let to = root.join(destination);
        storage.write(&from, b"source").unwrap();

        std::fs::rename(&root, &moved).unwrap();
        std::fs::create_dir(&root).unwrap();
        std::fs::write(&from, b"outside").unwrap();

        storage.rename_no_replace(&from, &to).unwrap();

        assert_eq!(std::fs::read(moved.join(destination)).unwrap(), b"source");
        assert!(!moved.join("source.txt").exists());
        assert_eq!(std::fs::read(&from).unwrap(), b"outside");
        assert!(!to.exists());
    }

    /// Un registro del vault che è un collegamento a una nota: appendere
    /// scriverebbe le righe del registro dentro la nota. Come la scrittura,
    /// l'append rifiuta symlink, hardlink e target non regolari, e la nota
    /// resta com'era.
    #[cfg(unix)]
    #[test]
    fn append_refuses_links_inside_the_vault() {
        use std::os::unix::fs::symlink;
        let dir = tempfile::tempdir().unwrap();
        let root = Utf8PathBuf::from_path_buf(dir.path().to_owned()).unwrap();
        let note = root.join("Nota.md");
        std::fs::write(&note, b"# Nota\n").unwrap();
        std::fs::create_dir_all(root.join(".fub")).unwrap();
        symlink("../Nota.md", root.join(".fub/journal.jsonl")).unwrap();
        std::fs::hard_link(&note, root.join(".fub/entries.jsonl")).unwrap();
        std::fs::create_dir_all(root.join(".fub/cartella")).unwrap();
        let storage = RootedFsStorage::open(&root).unwrap();

        for name in ["journal.jsonl", "entries.jsonl", "cartella"] {
            let error = storage
                .append(&root.join(".fub").join(name), b"{\"op\":1}\n")
                .unwrap_err();
            assert_eq!(error.kind(), io::ErrorKind::InvalidInput, "{name}: {error}");
        }
        assert_eq!(std::fs::read(&note).unwrap(), b"# Nota\n");

        // Un file regolare, o uno che non c'è ancora, si appende.
        let log = root.join(".fub/nuovo.jsonl");
        storage.append(&log, b"uno\n").unwrap();
        storage.append(&log, b"due\n").unwrap();
        assert_eq!(std::fs::read(&log).unwrap(), b"uno\ndue\n");
    }

    /// Una voce del cestino del sistema torna nel vault passando dalla
    /// capability: se la sua cartella è diventata un collegamento che porta
    /// fuori, la mossa si rifiuta e il file resta nel cestino (B11 dell'audit).
    #[cfg(unix)]
    #[test]
    fn moving_in_from_outside_stays_inside_the_capability() {
        use std::os::unix::fs::symlink;
        let vault = tempfile::tempdir().unwrap();
        let root = Utf8PathBuf::from_path_buf(vault.path().to_owned()).unwrap();
        let trash = tempfile::tempdir().unwrap();
        let trash = Utf8PathBuf::from_path_buf(trash.path().to_owned()).unwrap();
        let elsewhere = tempfile::tempdir().unwrap();
        let elsewhere = Utf8PathBuf::from_path_buf(elsewhere.path().to_owned()).unwrap();
        let storage = RootedFsStorage::open(&root).unwrap();

        // La cartella è un collegamento verso fuori: la mossa non passa.
        let trashed = trash.join("Nota.md");
        std::fs::write(&trashed, b"# Nota\n").unwrap();
        symlink(&elsewhere, root.join("dir")).unwrap();
        assert!(storage
            .move_in_no_replace(&trashed, &root.join("dir/Nota.md"))
            .is_err());
        assert!(
            !elsewhere.join("Nota.md").exists(),
            "the file left the vault"
        );
        assert_eq!(std::fs::read(&trashed).unwrap(), b"# Nota\n");

        // Una destinazione occupata resta com'era, e la sorgente pure.
        std::fs::write(root.join("Nota.md"), b"nuova").unwrap();
        let error = storage
            .move_in_no_replace(&trashed, &root.join("Nota.md"))
            .unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::AlreadyExists);
        assert_eq!(std::fs::read(root.join("Nota.md")).unwrap(), b"nuova");
        assert!(trashed.exists());

        // Una sorgente dentro il vault non è «da fuori».
        let error = storage
            .move_in_no_replace(&root.join("Nota.md"), &root.join("Altra.md"))
            .unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::InvalidInput);

        // Il caso buono: torna al suo posto, creando la cartella che manca.
        storage
            .move_in_no_replace(&trashed, &root.join("sotto/Nota.md"))
            .unwrap();
        assert_eq!(
            std::fs::read(root.join("sotto/Nota.md")).unwrap(),
            b"# Nota\n"
        );
        assert!(!trashed.exists());
    }

    #[cfg(unix)]
    #[test]
    fn replacing_the_ambient_root_does_not_move_the_capability() {
        use std::os::unix::fs::symlink;
        let parent = tempfile::tempdir().unwrap();
        let parent = Utf8PathBuf::from_path_buf(parent.path().to_owned()).unwrap();
        let root = parent.join("vault");
        let moved = parent.join("vault-originale");
        let outside = parent.join("fuori");
        std::fs::create_dir_all(&root).unwrap();
        std::fs::create_dir_all(&outside).unwrap();
        let storage = RootedFsStorage::open(&root).unwrap();
        std::fs::rename(&root, &moved).unwrap();
        symlink(&outside, &root).unwrap();

        storage.write(&root.join("prova.txt"), b"dentro").unwrap();
        assert_eq!(std::fs::read(moved.join("prova.txt")).unwrap(), b"dentro");
        assert!(!outside.join("prova.txt").exists());
    }
}
