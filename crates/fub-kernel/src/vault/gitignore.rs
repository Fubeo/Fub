//! Le regole del `.gitignore` alla radice del vault.

use camino::Utf8Path;
use fub_abi::rules::text_policy;

use crate::error::{KernelError, Result};
use crate::ignore::{parse_gitignore, GitignoreRules, GITIGNORE_FILE};
use crate::poison::SharedShelter;
use crate::storage::VaultStorage;

/// Le regole che valgono adesso, condivise fra le copie di un vault.
#[derive(Debug)]
pub(super) struct LiveGitignore(SharedShelter<GitignoreRules>);

impl LiveGitignore {
    /// Le regole lette dal disco, all'apertura del vault.
    pub(super) fn read(storage: &dyn VaultStorage, root: &Utf8Path) -> Result<Self> {
        Ok(Self(SharedShelter::new(read_gitignore(storage, root)?)))
    }

    /// Le regole di adesso, senza toccare il disco.
    pub(super) fn rules(&self) -> GitignoreRules {
        self.0.read().clone()
    }

    /// Rilegge il file: le regole, e se sono cambiate. Un file che non si
    /// legge lascia le regole di prima.
    pub(super) fn refresh(
        &self,
        storage: &dyn VaultStorage,
        root: &Utf8Path,
    ) -> Result<(GitignoreRules, bool)> {
        let fresh = read_gitignore(storage, root)?;
        let changed = *self.0.read() != fresh;
        if changed {
            *self.0.write() = fresh.clone();
        }
        Ok((fresh, changed))
    }
}

/// La rilettura del `.gitignore`, da fare fuori dal prestito del workspace.
#[must_use = "le regole si rileggono con invoke"]
pub struct PreparedGitignore(super::Vault);

impl PreparedGitignore {
    /// Rilegge il file; `true` se le regole sono cambiate.
    pub fn invoke(self) -> Result<bool> {
        let Self(vault) = self;
        Ok(vault
            .gitignore
            .refresh(vault.storage.as_ref(), &vault.root)?
            .1)
    }
}

impl super::Vault {
    /// La rilettura delle regole, se `abs` è il `.gitignore` della radice.
    pub(crate) fn prepare_gitignore(&self, abs: &Utf8Path) -> Option<PreparedGitignore> {
        (abs == self.root.join(GITIGNORE_FILE)).then(|| PreparedGitignore(self.clone()))
    }
}

/// Le regole di adesso; nessun file, nessuna regola.
fn read_gitignore(storage: &dyn VaultStorage, root: &Utf8Path) -> Result<GitignoreRules> {
    let path = root.join(GITIGNORE_FILE);
    let bytes = match storage.read(&path) {
        Ok(bytes) => bytes,
        Err(source)
            if source.kind() == std::io::ErrorKind::NotFound
                || matches!(source.raw_os_error(), Some(2 | 3)) =>
        {
            return Ok(GitignoreRules::default());
        }
        Err(source) => return Err(KernelError::Io { path, source }),
    };
    let bytes = bytes.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(&bytes);
    Ok(match text_policy::decode(bytes) {
        Ok(text) => parse_gitignore(text),
        // Il file è di Git, non di Fub, e spesso porta un commento scritto in
        // un'altra codifica: un vault che non si apre per questo è un prezzo
        // sproporzionato. Le righe che non si leggono non valgono, le altre sì.
        Err(at) => {
            tracing::warn!(
                target: "fub.kernel",
                "{path} non è tutto UTF-8 (primo byte non valido a {at}): \
                 le righe che non si leggono sono saltate"
            );
            let readable: Vec<&str> = bytes
                .split(|byte| *byte == b'\n')
                .filter_map(|line| text_policy::decode(line).ok())
                .collect();
            parse_gitignore(&readable.join("\n"))
        }
    })
}
