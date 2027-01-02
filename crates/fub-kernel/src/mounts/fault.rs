//! Perché una cartella esterna non si collega, o non si raggiunge più.
//!
//! Il motivo è un tipo e non una frase: la frase la scrive l'host nella lingua
//! dell'app, e ha bisogno di sapere quale rifiuto è. Il `Display` è quello dei
//! log.

use std::io;

use camino::{Utf8Path, Utf8PathBuf};

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum MountFault {
    #[error("nome della cartella esterna non valido: {0:?}")]
    BadName(String),
    #[error("namespace non valido: {0:?}")]
    BadNamespace(String),
    #[error("il percorso non è assoluto e normalizzato: {0}")]
    NotAbsolute(Utf8PathBuf),
    #[error("nome già usato: {0}")]
    NameTaken(String),
    #[error("namespace già usato: {0}")]
    NamespaceTaken(String),
    /// Contiene la radice del vault, o ci sta dentro.
    #[error("{0} si sovrappone al vault")]
    OverlapsVault(Utf8PathBuf),
    /// Contiene un'altra cartella collegata, ci sta dentro, o è la stessa con
    /// un altro percorso.
    #[error("{target} si sovrappone alla cartella collegata {other}")]
    OverlapsMount { target: Utf8PathBuf, other: String },
    #[error("symlink o reparse point: {0}")]
    Link(Utf8PathBuf),
    #[error("non c'è: {0}")]
    Missing(Utf8PathBuf),
    #[error("non è una cartella: {0}")]
    NotAFolder(Utf8PathBuf),
    /// Il percorso porta a una cartella diversa da quella collegata.
    #[error("{0} non è più la stessa cartella")]
    Changed(Utf8PathBuf),
    /// Il filesystem non dà un'identità con cui riconoscere la cartella.
    #[error("il filesystem di {0} non dà un'identità ai file")]
    NoIdentity(Utf8PathBuf),
    #[error("{path} non si legge: {reason}")]
    Unreadable { path: Utf8PathBuf, reason: String },
    #[error("nessuna cartella esterna si chiama {0}")]
    Absent(String),
    /// Il registro del vault non si capisce: non viene mai sovrascritto.
    #[error("registro delle cartelle esterne {path} non valido, non sovrascritto: {reason}")]
    BadRegistry { path: Utf8PathBuf, reason: String },
}

impl MountFault {
    /// Il guasto del disco su `path`, con il suo nome quando ne ha uno.
    pub(super) fn of_io(path: &Utf8Path, error: &io::Error) -> Self {
        if let Some(fault) = Self::inside(error) {
            return fault.clone();
        }
        match error.kind() {
            io::ErrorKind::NotFound => Self::Missing(path.to_owned()),
            io::ErrorKind::NotADirectory => Self::NotAFolder(path.to_owned()),
            _ => Self::Unreadable {
                path: path.to_owned(),
                reason: error.to_string(),
            },
        }
    }

    /// Il motivo che un errore di I/O di questo modulo porta dentro.
    pub fn inside(error: &io::Error) -> Option<&Self> {
        error.get_ref()?.downcast_ref()
    }

    /// La specie del rifiuto: decide la faccia che l'errore ha sul contratto.
    pub fn kind(&self) -> io::ErrorKind {
        use io::ErrorKind as Kind;
        match self {
            Self::BadName(_) | Self::BadNamespace(_) | Self::NotAbsolute(_) => Kind::InvalidInput,
            Self::NameTaken(_) | Self::NamespaceTaken(_) => Kind::AlreadyExists,
            Self::OverlapsVault(_) | Self::OverlapsMount { .. } | Self::Link(_) => {
                Kind::PermissionDenied
            }
            Self::Missing(_) | Self::Absent(_) => Kind::NotFound,
            Self::NotAFolder(_) => Kind::NotADirectory,
            Self::NoIdentity(_) => Kind::Unsupported,
            Self::BadRegistry { .. } => Kind::InvalidData,
            Self::Changed(_) | Self::Unreadable { .. } => Kind::Other,
        }
    }
}

impl From<MountFault> for io::Error {
    fn from(fault: MountFault) -> Self {
        io::Error::new(fault.kind(), fault)
    }
}
