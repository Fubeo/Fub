//! Le regole del `.gitignore` alla radice del vault.

use camino::Utf8Path;
use fub_abi::rules::text_policy;

use crate::error::{KernelError, Result};
use crate::ignore::{parse_gitignore, GitignoreRules, GITIGNORE_FILE};
use crate::storage::VaultStorage;

/// Le regole di adesso; nessun file, nessuna regola.
pub(super) fn read_gitignore(
    storage: &dyn VaultStorage,
    root: &Utf8Path,
) -> Result<GitignoreRules> {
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
