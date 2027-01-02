//! Il permesso di chiudere e riaprire un vault.
//!
//! Creare o ripristinare uno snapshot, e accendere o spegnere la lavagna,
//! chiudono il vault e lo riaprono. Chi mostra una sua nota altrove (le
//! finestre di documento dell'app) può tenere testo che l'host non ha ancora
//! ricevuto: il vault cambierebbe sotto quel testo. L'host non conosce le
//! finestre; chiede a chi le conosce, **prima** di toccare qualcosa.

use camino::Utf8Path;
use fub_abi::text::Text;
use fub_abi::PluginError;

use super::Host;

/// Il permesso accordato: finché vive, chi lo ha dato non lascia nascere altro
/// testo non consegnato su quel vault. Si restituisce lasciandolo cadere.
pub type ReopenPermit = Box<dyn Send>;

/// Chi sa se un vault si può chiudere e riaprire adesso.
pub trait ReopenGuard: Send + Sync {
    /// Il permesso per il vault di `root` (canonica), o il rifiuto da mostrare
    /// a chi ha chiesto. Un rifiuto lascia tutto com'è.
    fn permit(&self, root: &Utf8Path) -> Result<ReopenPermit, PluginError>;
}

/// Il rifiuto di chi ha finestre di documento aperte sul vault.
pub fn document_windows_open() -> PluginError {
    PluginError::PermissionDenied(Text::key("host.vault.windows_open"))
}

/// Il rifiuto di chi trova una chiusura già in corso.
pub fn vault_busy_closing() -> PluginError {
    PluginError::PermissionDenied(Text::key("host.vault.closing"))
}

impl Host {
    /// Chiede il permesso a [`ReopenGuard`]. Un host senza guardia (la riga di
    /// comando) non ha finestre: il permesso è vuoto.
    pub(crate) fn reopen_permit(&self, root: &Utf8Path) -> Result<ReopenPermit, PluginError> {
        match &self.reopen_guard {
            Some(guard) => guard.permit(root),
            None => Ok(Box::new(())),
        }
    }
}
