//! Fail-closed proprietary source gates. The import ports expose no process
//! execution and no macOS Notes-store grant, so claiming to convert these
//! formats would fabricate data. A caller must supply a real platform
//! converter/store adapter before either source can be imported.
//!
//! OneNote `.one`/`.onepkg` needs an authorized Graph export or a verified
//! local converter. Apple Notes needs macOS Full Disk Access and the private
//! Notes store. Journal HTML remains separately consent-gated.

use fub_abi::traits::HostApi;
use fub_abi::transfer::{ImportProvider, ImportReport, ImportRequest, ImportSource};
use fub_abi::PluginError;

use crate::source_errors::{self as errors, bad_file};

/// Un formato che qui nessuno apre.
fn refused(key: &str, name: &str) -> PluginError {
    PluginError::Unserved(errors::said(key, vec![errors::file(name)]))
}

fn media_base(media: Option<&str>) -> Option<&str> {
    media.map(|m| m.split(';').next().unwrap_or(m).trim())
}

#[derive(Default)]
pub struct OneNoteImport;

impl OneNoteImport {
    pub fn boxed() -> Box<dyn ImportProvider> {
        Box::new(OneNoteImport)
    }
}

impl ImportProvider for OneNoteImport {
    fn can_handle(&self, source: &ImportSource) -> bool {
        match source.extension().as_deref() {
            Some("one" | "onepkg") => true,
            Some(_) => false,
            None => media_base(source.media_type.as_deref())
                .is_some_and(|m| matches!(m, "application/x-onenote" | "application/one")),
        }
    }

    fn import(
        &mut self,
        source: &ImportSource,
        _request: &ImportRequest,
        _host: &mut dyn HostApi,
    ) -> Result<ImportReport, PluginError> {
        Err(refused(errors::ONENOTE, &source.name))
    }
}

#[derive(Default)]
pub struct AppleImport;

impl AppleImport {
    pub fn boxed() -> Box<dyn ImportProvider> {
        Box::new(AppleImport)
    }
}

impl ImportProvider for AppleImport {
    fn can_handle(&self, source: &ImportSource) -> bool {
        match source.extension().as_deref() {
            Some("applenotes" | "applenotesindex") => return true,
            Some(_) => {}
            None => {}
        }
        if source.name.starts_with("apple-journal://") {
            return true;
        }
        media_base(source.media_type.as_deref())
            .is_some_and(|m| matches!(m, "application/x-apple-notes" | "text/apple-journal-html"))
    }

    fn import(
        &mut self,
        source: &ImportSource,
        request: &ImportRequest,
        _host: &mut dyn HostApi,
    ) -> Result<ImportReport, PluginError> {
        // Never synthesize a Notes/Journal document from a private store.
        // Journal HTML export: the HTML side IS convertible — but only with
        // an explicit grant, because journal data is personal by default.
        if source.name.starts_with("apple-journal://") {
            let granted = request
                .options
                .get("journal_grant")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            if !granted {
                return Err(refused(errors::JOURNAL_CONSENT, &source.name));
            }
            // Granted: the bytes still arrive through the normal source; the
            // HTML importer owns the conversion. Hand off explicitly.
            return Err(bad_file(errors::JOURNAL_HTML, &source.name));
        }
        // The local Notes store needs Full Disk Access and a macOS reader that
        // this crate does not have: nothing is read and nothing is written.
        Err(refused(errors::APPLE_NOTES, &source.name))
    }
}
