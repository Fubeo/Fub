//! Aprire un file di stato della macchina che deve essere un file regolare:
//! un lock, un elenco di abbinamenti.
//!
//! Guardare il path con `symlink_metadata` e poi aprirlo lascia una finestra:
//! fra le due cose un collegamento può prendere il posto del file, e si apre
//! (o si blocca, o si scrive) quello a cui porta. Qui la regola vale
//! **all'apertura**: l'ultimo componente non si segue (`O_NOFOLLOW` su Unix,
//! `FILE_FLAG_OPEN_REPARSE_POINT` su Windows), una FIFO non blocca
//! (`O_NONBLOCK`, tolto di nuovo dal descrittore che si restituisce), e sul
//! file aperto si controlla che sia regolare e, su Unix, che sia ancora quello
//! che il path nomina.
//!
//! Il rifiuto è lo stesso su ogni sistema: quando l'apertura fallisce perché
//! al path c'è altro (Unix dice `ELOOP` o `EISDIR`, Windows dice soltanto
//! «accesso negato» per una cartella), si guarda che cosa c'è, e una cartella
//! o un collegamento sono [`NotRegular`], non un guasto di I/O.

use std::fs::{File, OpenOptions};
use std::io;
use std::path::Path;

use cap_std::fs::Dir;

/// Il rifiuto: al path non c'è un file regolare (un collegamento, una
/// cartella, una FIFO, un dispositivo), o il file ha continuato a cambiare
/// mentre si apriva.
#[derive(Debug)]
pub struct NotRegular;

impl std::fmt::Display for NotRegular {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("not a regular file")
    }
}

impl std::error::Error for NotRegular {}

/// L'errore è il rifiuto di [`open_regular`], non un guasto di I/O?
pub fn is_not_regular(error: &io::Error) -> bool {
    error
        .get_ref()
        .is_some_and(|inner| inner.is::<NotRegular>())
}

fn refused() -> io::Error {
    io::Error::new(io::ErrorKind::PermissionDenied, NotRegular)
}

/// Come si apre il file. Le opzioni le possiede [`open_regular`]: i flag che
/// rendono vera la regola non si mescolano con quelli di un chiamante.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Access {
    /// Soltanto lettura; un file assente è `NotFound`.
    Read,
    /// Lettura e scrittura, creato se manca e mai troncato: un file di lock.
    Lock,
}

/// Apre la cartella `path` soltanto se al suo posto c'è una cartella vera: un
/// collegamento non si segue (`O_NOFOLLOW` su Unix,
/// `FILE_FLAG_OPEN_REPARSE_POINT` su Windows) e il tipo si guarda
/// sull'handle aperto.
pub(crate) fn open_dir_nofollow(path: &Path) -> io::Result<Dir> {
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        let flags = (rustix::fs::OFlags::NOFOLLOW | rustix::fs::OFlags::DIRECTORY).bits();
        options.custom_flags(flags as i32);
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        const FILE_FLAG_BACKUP_SEMANTICS: u32 = 0x0200_0000;
        const FILE_FLAG_OPEN_REPARSE_POINT: u32 = 0x0020_0000;
        options.custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT);
    }
    let file = options.open(path)?;
    let metadata = file.metadata()?;
    if !metadata.is_dir() || metadata.file_type().is_symlink() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "not a real directory",
        ));
    }
    Ok(Dir::from_std_file(file))
}

/// Quante volte si riapre un file che cambia o sparisce fra l'apertura e il
/// controllo, prima di rifiutarlo.
const ATTEMPTS: usize = 3;

/// Apre `path` soltanto se è un file regolare, senza seguire un collegamento
/// al suo posto. Il rifiuto è un `PermissionDenied` che [`is_not_regular`]
/// riconosce; un file assente resta `NotFound` (o si crea, con
/// [`Access::Lock`]).
pub fn open_regular(path: &Path, access: Access) -> io::Result<File> {
    open_checked(&Place::Path(path), access, &|| {})
}

/// [`open_regular`] per il file `name` dentro la cartella già aperta `dir`:
/// conta quella cartella, non il path da cui la si è aperta.
pub(crate) fn open_regular_in(dir: &Dir, name: &str, access: Access) -> io::Result<File> {
    open_checked(&Place::In(dir, name), access, &|| {})
}

/// Dove sta il file: a un path, o dentro una cartella aperta.
enum Place<'a> {
    Path(&'a Path),
    In(&'a Dir, &'a str),
}

/// Che cosa c'è a un nome, senza seguirlo.
struct Named {
    regular: bool,
    /// Dispositivo e inode, dove il sistema li dà.
    #[cfg(unix)]
    id: (u64, u64),
}

impl Place<'_> {
    fn open(&self, access: Access) -> io::Result<File> {
        match self {
            Place::Path(path) => options(access).open(path),
            Place::In(dir, name) => open_in(dir, name, access),
        }
    }

    fn named(&self) -> io::Result<Named> {
        match self {
            Place::Path(path) => {
                #[cfg(unix)]
                use std::os::unix::fs::MetadataExt;
                let meta = std::fs::symlink_metadata(path)?;
                Ok(Named {
                    regular: meta.is_file() && !meta.file_type().is_symlink(),
                    #[cfg(unix)]
                    id: (meta.dev(), meta.ino()),
                })
            }
            Place::In(dir, name) => {
                #[cfg(unix)]
                use cap_std::fs::MetadataExt;
                let meta = dir.symlink_metadata(name)?;
                Ok(Named {
                    regular: meta.is_file() && !meta.file_type().is_symlink(),
                    #[cfg(unix)]
                    id: (meta.dev(), meta.ino()),
                })
            }
        }
    }
}

/// [`open_regular`] con `between` chiamato fra l'apertura e il controllo del
/// nome: i test vi mettono la corsa.
fn open_checked(place: &Place<'_>, access: Access, between: &dyn Fn()) -> io::Result<File> {
    for _ in 0..ATTEMPTS {
        let file = match place.open(access) {
            Ok(file) => file,
            Err(error) => return Err(open_error(place, error)),
        };
        let opened = file.metadata()?;
        if !opened.is_file() || opened.file_type().is_symlink() {
            return Err(refused());
        }
        between();
        // Il nome porta ancora al file aperto? Se nel frattempo è sparito o
        // porta altrove, si riapre: un `NotFound` qui direbbe «assente» di un
        // file appena aperto (o creato).
        if still_named(place, &opened)? {
            restore_blocking(&file)?;
            return Ok(file);
        }
    }
    Err(refused())
}

fn options(access: Access) -> OpenOptions {
    let mut options = OpenOptions::new();
    match access {
        Access::Read => {
            options.read(true);
        }
        Access::Lock => {
            options.read(true).write(true).create(true).truncate(false);
        }
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(NOT_FOLLOWING);
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        options.custom_flags(NOT_FOLLOWING);
    }
    options
}

/// Apre `name` dentro `dir` con le stesse opzioni di [`options`]. L'apertura la
/// fa il sistema (`openat`), non `cap-std`: dove manca `openat2` (macOS)
/// quella legge da sé i collegamenti, `O_NOFOLLOW` o no, e creando creerebbe
/// il file a cui portano. Per questo `name` è un nome solo, mai un path.
#[cfg(unix)]
fn open_in(dir: &Dir, name: &str, access: Access) -> io::Result<File> {
    use rustix::fs::{Mode, OFlags};
    if name.is_empty() || name == "." || name == ".." || name.contains('/') {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    let flags = OFlags::NOFOLLOW | OFlags::NONBLOCK | OFlags::CLOEXEC;
    let flags = flags
        | match access {
            Access::Read => OFlags::RDONLY,
            Access::Lock => OFlags::RDWR | OFlags::CREATE,
        };
    rustix::fs::openat(dir, name, flags, Mode::from_raw_mode(0o666))
        .map(File::from)
        .map_err(|errno| io::Error::from_raw_os_error(errno.raw_os_error()))
}

/// Apre `name` dentro `dir` con le stesse opzioni di [`options`].
#[cfg(not(unix))]
fn open_in(dir: &Dir, name: &str, access: Access) -> io::Result<File> {
    let mut options = cap_std::fs::OpenOptions::new();
    options.read(true);
    if access == Access::Lock {
        options.write(true).create(true).truncate(false);
    }
    #[cfg(windows)]
    {
        use cap_std::fs::OpenOptionsExt;
        options.custom_flags(NOT_FOLLOWING);
    }
    dir.open_with(name, &options)
        .map(cap_std::fs::File::into_std)
}

/// L'ultimo componente non si segue, e una FIFO non blocca.
#[cfg(unix)]
const NOT_FOLLOWING: i32 =
    (rustix::fs::OFlags::NOFOLLOW.bits() | rustix::fs::OFlags::NONBLOCK.bits()) as i32;
/// `FILE_FLAG_OPEN_REPARSE_POINT`: l'ultimo componente non si segue.
#[cfg(windows)]
const NOT_FOLLOWING: u32 = 0x0020_0000;

/// Il path nomina ancora il file aperto? Su Unix dispositivo e inode; un nome
/// sparito è «no». Su Windows l'ultimo componente non si è seguito e il tipo
/// si è guardato sull'handle: non c'è un'identità più forte da confrontare
/// senza riaprire il path.
fn still_named(place: &Place<'_>, opened: &std::fs::Metadata) -> io::Result<bool> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        match place.named() {
            Ok(named) => Ok(named.regular && named.id == (opened.dev(), opened.ino())),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(false),
            Err(error) => Err(error),
        }
    }
    #[cfg(not(unix))]
    {
        let _ = (place, opened);
        Ok(true)
    }
}

/// Toglie `O_NONBLOCK` dal descrittore: serviva soltanto a non restare fermi
/// sull'apertura di una FIFO, e chi riceve il file si aspetta un descrittore
/// normale.
fn restore_blocking(file: &File) -> io::Result<()> {
    #[cfg(unix)]
    {
        let to_io = |errno: rustix::io::Errno| io::Error::from_raw_os_error(errno.raw_os_error());
        let flags = rustix::fs::fcntl_getfl(file).map_err(to_io)?;
        if flags.contains(rustix::fs::OFlags::NONBLOCK) {
            rustix::fs::fcntl_setfl(file, flags - rustix::fs::OFlags::NONBLOCK).map_err(to_io)?;
        }
    }
    #[cfg(not(unix))]
    let _ = file;
    Ok(())
}

/// L'errore dell'apertura. Un collegamento non seguito (`ELOOP`) o una FIFO
/// senza lettori aperta per scrivere (`ENXIO`) sono il rifiuto; per ogni altro
/// errore, se al path c'è una cartella o un collegamento (`EISDIR` su Unix,
/// «accesso negato» su Windows, «non c'è» su macOS per un collegamento che non
/// porta a niente) è il rifiuto lo stesso, uguale ovunque.
fn open_error(place: &Place<'_>, error: io::Error) -> io::Error {
    #[cfg(unix)]
    {
        let raw = error.raw_os_error();
        if raw == Some(rustix::io::Errno::LOOP.raw_os_error())
            || raw == Some(rustix::io::Errno::NXIO.raw_os_error())
        {
            return refused();
        }
    }
    match place.named() {
        Ok(named) if !named.regular => refused(),
        _ => error,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Un file regolare si apre, e uno assente si crea se si chiede; senza
    /// creare resta `NotFound`, non un rifiuto.
    #[test]
    fn a_regular_file_opens() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("stato");
        let missing = open_regular(&path, Access::Read).unwrap_err();
        assert_eq!(missing.kind(), io::ErrorKind::NotFound);
        assert!(!is_not_regular(&missing));
        open_regular(&path, Access::Lock).expect("si crea");
        open_regular(&path, Access::Read).expect("si apre");
    }

    /// Una cartella al posto del file si rifiuta, per leggere e per scrivere,
    /// con lo stesso errore su ogni sistema.
    #[test]
    fn a_directory_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        for access in [Access::Read, Access::Lock] {
            let error = open_regular(dir.path(), access).unwrap_err();
            assert!(is_not_regular(&error), "{access:?}: {error:?}");
        }
    }

    /// Il rifiuto dopo un errore dell'apertura guarda che cosa c'è al path: è
    /// la strada di Windows, dove una cartella è soltanto «accesso negato».
    #[test]
    fn an_open_error_over_a_directory_is_the_refusal() {
        let dir = tempfile::tempdir().unwrap();
        let denied = io::Error::from(io::ErrorKind::PermissionDenied);
        assert!(is_not_regular(&open_error(
            &Place::Path(dir.path()),
            denied
        )));
        let file = dir.path().join("file");
        std::fs::write(&file, b"").unwrap();
        let denied = io::Error::from(io::ErrorKind::PermissionDenied);
        assert!(!is_not_regular(&open_error(&Place::Path(&file), denied)));
        let missing = io::Error::from(io::ErrorKind::NotFound);
        let kept = open_error(&Place::Path(&dir.path().join("nessuno")), missing);
        assert_eq!(kept.kind(), io::ErrorKind::NotFound);
        // Un collegamento che non porta a niente c'è, anche se il sistema lo
        // chiama assente.
        #[cfg(unix)]
        {
            let link = dir.path().join("collegamento");
            std::os::unix::fs::symlink("nessuno", &link).unwrap();
            let missing = io::Error::from(io::ErrorKind::NotFound);
            assert!(is_not_regular(&open_error(&Place::Path(&link), missing)));
        }
    }

    /// Un collegamento al posto del file non si segue, nemmeno verso un file
    /// regolare, e il file a cui porta resta com'era.
    #[cfg(unix)]
    #[test]
    fn a_symlink_is_refused_even_towards_a_regular_file() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("altro");
        std::fs::write(&target, b"intatto").unwrap();
        let link = dir.path().join("stato");
        std::os::unix::fs::symlink(&target, &link).unwrap();
        for access in [Access::Read, Access::Lock] {
            let error = open_regular(&link, access).unwrap_err();
            assert!(is_not_regular(&error), "{error:?}");
        }
        let dangling = dir.path().join("pendente");
        std::os::unix::fs::symlink(dir.path().join("nessuno"), &dangling).unwrap();
        let error = open_regular(&dangling, Access::Lock).unwrap_err();
        assert!(is_not_regular(&error), "{error:?}");
        assert!(
            !dir.path().join("nessuno").exists(),
            "si è creato il bersaglio"
        );
        assert_eq!(std::fs::read(&target).unwrap(), b"intatto");
    }

    /// Una FIFO al posto del file non blocca l'apertura: si rifiuta subito.
    /// La FIFO la crea `mkfifo`, che c'è su Linux e su macOS: rustix non
    /// espone `mkfifoat` né `mknodat` per i sistemi Apple.
    #[cfg(unix)]
    #[test]
    fn a_fifo_is_refused_without_blocking() {
        let dir = tempfile::tempdir().unwrap();
        let fifo = dir.path().join("stato");
        let made = std::process::Command::new("mkfifo")
            .arg(&fifo)
            .status()
            .expect("mkfifo c'è su Linux e su macOS");
        assert!(made.success());
        for access in [Access::Read, Access::Lock] {
            let error = open_regular(&fifo, access).unwrap_err();
            assert!(is_not_regular(&error), "{error:?}");
        }
    }

    /// Dentro una cartella aperta vale la stessa regola: un file si apre o si
    /// crea, un collegamento o una cartella si rifiutano, e il bersaglio non si
    /// tocca.
    #[test]
    fn the_same_rule_holds_inside_an_open_folder() {
        let dir = tempfile::tempdir().unwrap();
        let here = open_dir_nofollow(dir.path()).unwrap();
        let missing = open_regular_in(&here, "stato", Access::Read).unwrap_err();
        assert_eq!(missing.kind(), io::ErrorKind::NotFound);
        open_regular_in(&here, "stato", Access::Lock).expect("si crea");
        open_regular_in(&here, "stato", Access::Read).expect("si apre");
        std::fs::create_dir(dir.path().join("cartella")).unwrap();
        let error = open_regular_in(&here, "cartella", Access::Lock).unwrap_err();
        assert!(is_not_regular(&error), "{error:?}");
        #[cfg(unix)]
        for target in ["stato", "nessuno"] {
            let link = dir.path().join("collegamento");
            std::os::unix::fs::symlink(target, &link).unwrap();
            for access in [Access::Read, Access::Lock] {
                let error = open_regular_in(&here, "collegamento", access).unwrap_err();
                assert!(is_not_regular(&error), "{error:?}");
            }
            std::fs::remove_file(&link).unwrap();
        }
        assert!(!dir.path().join("nessuno").exists());
        // Un nome solo: un path farebbe seguire i collegamenti di mezzo.
        #[cfg(unix)]
        for name in ["cartella/dentro", ".."] {
            let error = open_regular_in(&here, name, Access::Lock).unwrap_err();
            assert_eq!(error.kind(), io::ErrorKind::InvalidInput, "{name}");
        }
    }

    /// Il descrittore restituito è normale: `O_NONBLOCK` serviva soltanto
    /// all'apertura.
    #[cfg(unix)]
    #[test]
    fn the_returned_descriptor_blocks() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("stato");
        for access in [Access::Lock, Access::Read] {
            let file = open_regular(&path, access).unwrap();
            let flags = rustix::fs::fcntl_getfl(&file).unwrap();
            assert!(!flags.contains(rustix::fs::OFlags::NONBLOCK), "{access:?}");
        }
    }

    /// Un file tolto fra l'apertura e il controllo del nome non è «assente»:
    /// si riapre (e un lock si ricrea). Un nome che continua a cambiare, dopo
    /// pochi tentativi, è il rifiuto.
    #[cfg(unix)]
    #[test]
    fn a_file_removed_while_opening_is_opened_again() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("stato");
        let removals = std::cell::Cell::new(0);
        let once = || {
            if removals.get() == 0 {
                std::fs::remove_file(&path).unwrap();
            }
            removals.set(removals.get() + 1);
        };
        let file = open_checked(&Place::Path(&path), Access::Lock, &once).expect("si riapre");
        assert_eq!(removals.get(), 2);
        assert!(path.is_file());
        drop(file);

        let always = || {
            let _ = std::fs::remove_file(&path);
        };
        let error = open_checked(&Place::Path(&path), Access::Lock, &always).unwrap_err();
        assert!(is_not_regular(&error), "{error:?}");

        std::fs::write(&path, br#"{"pairs":[]}"#).unwrap();
        let gone = || {
            let _ = std::fs::remove_file(&path);
        };
        let error = open_checked(&Place::Path(&path), Access::Read, &gone).unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::NotFound, "{error:?}");
    }
}
