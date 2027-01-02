//! Ciò che un vault ha oltre ai file e che il manifest non nomina: le cartelle
//! senza file e le date di modifica.
//!
//! Sta accanto al manifest, non dentro: il digest del manifest è la revisione
//! di base e il confronto della recovery, e deve restare quello del contenuto.

use std::collections::{BTreeMap, BTreeSet};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use camino::Utf8Path;
use serde::{Deserialize, Serialize};

use super::disk::{create_private_directory_all, io_error};
use super::{validate_relative_path, SnapshotError};

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub(super) struct SnapshotExtras {
    /// Cartelle in cui la raccolta non ha trovato niente da portare.
    #[serde(default, skip_serializing_if = "BTreeSet::is_empty")]
    pub(super) folders: BTreeSet<String>,
    /// Data di ultima modifica dei file, per path.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub(super) modified: BTreeMap<String, FileDate>,
}

/// Una data come secondi interi dal 1970 (anche negativi) e nanosecondi in più.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub(super) struct FileDate {
    seconds: i64,
    nanos: u32,
}

impl FileDate {
    pub(super) fn of(time: SystemTime) -> Option<Self> {
        match time.duration_since(UNIX_EPOCH) {
            Ok(after) => Some(Self {
                seconds: i64::try_from(after.as_secs()).ok()?,
                nanos: after.subsec_nanos(),
            }),
            Err(before) => {
                let before = before.duration();
                let seconds = -i64::try_from(before.as_secs()).ok()?;
                Some(match before.subsec_nanos() {
                    0 => Self { seconds, nanos: 0 },
                    nanos => Self {
                        seconds: seconds - 1,
                        nanos: 1_000_000_000 - nanos,
                    },
                })
            }
        }
    }

    fn time(self) -> Option<SystemTime> {
        let whole = Duration::from_secs(self.seconds.unsigned_abs());
        let time = if self.seconds < 0 {
            UNIX_EPOCH.checked_sub(whole)?
        } else {
            UNIX_EPOCH.checked_add(whole)?
        };
        time.checked_add(Duration::from_nanos(self.nanos.into()))
    }
}

impl SnapshotExtras {
    pub(super) fn modified_at(&self, path: &str) -> Option<SystemTime> {
        self.modified.get(path).and_then(|date| date.time())
    }

    /// Le cartelle sono path canonici e nessuna passa per un file; una data
    /// appartiene a un file del manifest.
    pub(super) fn validate(&self, files: &BTreeMap<String, Vec<u8>>) -> Result<(), SnapshotError> {
        for folder in &self.folders {
            validate_relative_path(folder)?;
            let through_a_file = Utf8Path::new(folder)
                .ancestors()
                .any(|part| files.contains_key(part.as_str()));
            if through_a_file {
                return Err(SnapshotError::UnexpectedEntry(folder.clone()));
            }
        }
        match self.modified.keys().find(|path| !files.contains_key(*path)) {
            Some(path) => Err(SnapshotError::UnexpectedEntry(path.clone())),
            None => Ok(()),
        }
    }

    pub(super) fn create_folders(&self, base: &Utf8Path) -> Result<(), SnapshotError> {
        for folder in &self.folders {
            let folder = base.join(folder);
            create_private_directory_all(&folder)
                .map_err(|source| io_error("create snapshot folder", &folder, source))?;
        }
        Ok(())
    }
}
