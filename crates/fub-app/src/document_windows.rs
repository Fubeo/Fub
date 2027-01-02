//! Native boundary for secondary document surfaces. The main window alone owns
//! the host and the authoritative document session; children have no IPC grants.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;

use fub_abi::PluginError;
use fub_host::session::{document_windows_open, vault_busy_closing, ReopenGuard, ReopenPermit};
use fub_host::{doc_id, Host};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use tauri::webview::NewWindowResponse;
use tauri::{
    AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Window,
    WindowEvent,
};
use uuid::Uuid;

const ENTRY: &str = "document.html";
const CLOSE_REQUESTED: &str = "fub://document-window-close-requested";
const CLOSED: &str = "fub://document-window-closed";

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DocumentWindowRequest {
    pub surface: String,
    pub channel: String,
    pub document: String,
    pub vault: String,
    pub session: String,
    pub surface_id: String,
    /// The text profile the shell's surface registry resolved for the
    /// document. The host does not interpret it: it only keeps the entry
    /// query a plain token.
    pub profile: String,
}

#[derive(Serialize)]
pub struct DocumentWindowOpened {
    pub label: String,
}

/// Una finestra viva, come la legge la pagina principale appena caricata.
#[derive(Serialize)]
pub struct DocumentWindowListed {
    pub label: String,
    pub request: DocumentWindowRequest,
}

#[derive(Clone, Serialize)]
struct DocumentWindowEvent {
    label: String,
    surface: String,
}

#[derive(Clone, Copy, Eq, PartialEq)]
enum CloseState {
    Open,
    Requested,
    Closing,
}

struct RegisteredWindow {
    request: DocumentWindowRequest,
    close: CloseState,
}

#[derive(Default)]
struct WindowRegistry {
    windows: HashMap<String, RegisteredWindow>,
    main_closing: bool,
    vault_closing: bool,
}

/// Il registro delle finestre: una copia è la stessa, così l'app lo gestisce e
/// l'host lo interroga come [`ReopenGuard`].
#[derive(Clone, Default)]
pub struct DocumentWindows(Arc<Mutex<WindowRegistry>>);

impl DocumentWindows {
    pub fn has_children(&self) -> bool {
        !self.0.lock().windows.is_empty()
    }

    /// Le finestre vive. Dopo una ricarica la pagina principale non ricorda
    /// niente: quali esistono lo sa soltanto questo registro.
    pub fn listed(&self) -> Vec<DocumentWindowListed> {
        let windows = self.0.lock();
        let mut listed: Vec<_> = windows
            .windows
            .iter()
            .filter(|(_, entry)| entry.close != CloseState::Closing)
            .map(|(label, entry)| DocumentWindowListed {
                label: label.clone(),
                request: entry.request.clone(),
            })
            .collect();
        listed.sort_by(|a, b| a.label.cmp(&b.label));
        listed
    }

    /// Prenota il nome di una finestra nuova: da qui in poi il registro la conta.
    fn reserve(&self, request: DocumentWindowRequest) -> Result<String, PluginError> {
        let mut windows = self.0.lock();
        if windows.main_closing || windows.vault_closing {
            return Err(vault_busy_closing());
        }
        if windows.windows.values().any(|entry| {
            entry.request.channel == request.channel
                || entry.request.surface_id == request.surface_id
        }) {
            return Err(invalid(
                "document window channel or surfaceId is already in use",
            ));
        }
        let label = loop {
            let candidate = format!("document-{}", Uuid::new_v4());
            if !windows.windows.contains_key(&candidate) {
                break candidate;
            }
        };
        windows.windows.insert(
            label.clone(),
            RegisteredWindow {
                request,
                close: CloseState::Open,
            },
        );
        Ok(label)
    }

    /// Ferma le finestre nuove finché il vault cambia. Rifiuta se una finestra
    /// aperta soddisfa `held`: può avere testo che l'host non ha.
    fn transition(
        &self,
        held: impl Fn(&DocumentWindowRequest) -> bool,
    ) -> Result<VaultTransition, PluginError> {
        let mut windows = self.0.lock();
        if windows.main_closing || windows.vault_closing {
            return Err(vault_busy_closing());
        }
        if windows.windows.values().any(|entry| held(&entry.request)) {
            return Err(document_windows_open());
        }
        windows.vault_closing = true;
        Ok(VaultTransition(self.clone()))
    }
}

impl ReopenGuard for DocumentWindows {
    fn permit(&self, root: &camino::Utf8Path) -> Result<ReopenPermit, PluginError> {
        let transition = self.transition(|request| request.vault == root.as_str())?;
        Ok(Box::new(transition))
    }
}

struct VaultTransition(DocumentWindows);

impl Drop for VaultTransition {
    fn drop(&mut self) {
        self.0 .0.lock().vault_closing = false;
    }
}

pub(crate) fn with_vault_transition<T>(
    host: &Host,
    registry: &DocumentWindows,
    path: &str,
    action: impl FnOnce() -> Result<T, PluginError>,
) -> Result<T, PluginError> {
    // Resolving host keys may touch the filesystem; never do it under the
    // registry mutex. An alias could name a leased vault, so fail closed.
    let canonical = host.vaults().iter().any(|vault| vault.as_str() == path);
    let _transition = registry
        .transition(|request| !canonical || request.vault == path)
        .map_err(|error| host.localized_error(None, error))?;
    action()
}

fn invalid(message: &'static str) -> PluginError {
    PluginError::BadArgs(message.into())
}

fn permitted(message: &'static str) -> PluginError {
    PluginError::PermissionDenied(message.into())
}

fn valid_uuid(value: &str) -> bool {
    Uuid::parse_str(value).is_ok_and(|uuid| uuid.to_string() == value && !uuid.is_nil())
}

fn valid_profile(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 64
        && value
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-')
}

fn validate(request: &DocumentWindowRequest, host: &Host) -> Result<(), PluginError> {
    if request.surface != "document" {
        return Err(invalid(
            "only the document surface can open a document window",
        ));
    }
    if !request
        .channel
        .strip_prefix("docwin-")
        .is_some_and(valid_uuid)
        || !valid_uuid(&request.session)
        || !request
            .surface_id
            .strip_prefix("remote:")
            .is_some_and(valid_uuid)
    {
        return Err(invalid(
            "invalid document window channel, session or surfaceId",
        ));
    }
    if !valid_profile(&request.profile) {
        return Err(invalid("invalid document window profile"));
    }
    doc_id(&request.document)?;
    if !host
        .vaults()
        .iter()
        .any(|vault| vault.as_str() == request.vault)
    {
        return Err(invalid("document window vault is not open"));
    }
    Ok(())
}

// Do not trust a label or URL supplied by JS. Tauri's ACL grants app commands
// only to `main`; this second native check pins its actual loaded origin too.
fn trusted_main<R: tauri::Runtime>(
    window: &WebviewWindow<R>,
    app: &AppHandle<R>,
) -> Result<tauri::Url, PluginError> {
    if window.label() != "main" {
        return Err(permitted("only the main window controls document windows"));
    }
    let url = window.url().map_err(|error| {
        PluginError::Internal(format!("could not inspect main window URL: {error}").into())
    })?;
    if !at_app_entry(&url) {
        return Err(permitted("main window is not at its app entry"));
    }
    let bundled = url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none()
        && ((url.scheme() == "tauri" && url.host_str() == Some("localhost"))
            || (matches!(url.scheme(), "http" | "https")
                && url.host_str() == Some("tauri.localhost")));
    #[cfg(dev)]
    let dev = app
        .config()
        .build
        .dev_url
        .as_ref()
        .is_some_and(|base| url.origin() == base.origin());
    #[cfg(not(dev))]
    let dev = {
        let _ = app;
        false
    };
    if bundled || dev {
        Ok(url)
    } else {
        Err(permitted("main window is not on the local app origin"))
    }
}

/// The main window shows the app entry: the root or `index.html`, with no
/// query or fragment. WebKit (Linux and macOS) reports the bundled root as
/// `tauri://localhost`, whose path is empty for a non-special scheme, not
/// `/`: both spell the same root.
fn at_app_entry(url: &tauri::Url) -> bool {
    matches!(url.path(), "" | "/" | "/index.html")
        && url.query().is_none()
        && url.fragment().is_none()
}

fn entry_path(request: &DocumentWindowRequest) -> String {
    // URL owns percent encoding, including '&', '=', '#', non-ASCII and paths.
    // Only this fixed app entry can be opened; never accept a URL from JS.
    let mut url = tauri::Url::parse("tauri://localhost/document.html").expect("fixed app URL");
    url.query_pairs_mut()
        .append_pair("surface", &request.surface)
        .append_pair("channel", &request.channel)
        .append_pair("document", &request.document)
        .append_pair("vault", &request.vault)
        .append_pair("session", &request.session)
        .append_pair("surfaceId", &request.surface_id)
        .append_pair("profile", &request.profile);
    format!("{ENTRY}?{}", url.query().expect("document entry has query"))
}

pub async fn open_document_window(
    app: AppHandle,
    window: WebviewWindow,
    host: State<'_, Host>,
    registry: State<'_, DocumentWindows>,
    request: DocumentWindowRequest,
) -> Result<DocumentWindowOpened, PluginError> {
    // Mobile ha una finestra sola: la shell non offre la voce
    // (`multipleWindows`), e il backend non si fida che non arrivi.
    if cfg!(mobile) {
        return Err(PluginError::Unserved(
            "document windows are not available on mobile".into(),
        ));
    }
    let main_url = trusted_main(&window, &app)?;
    let path = entry_path(&request);
    let expected = main_url.join(&path).map_err(|error| {
        PluginError::Internal(format!("invalid local document entry: {error}").into())
    })?;
    validate(&request, &host)?;
    let vault = request.vault.clone();
    let label = registry
        .reserve(request)
        .map_err(|error| host.localized_error(None, error))?;
    // A close may have completed between validation and reservation. Once
    // reserved, any new close must reject this child, so recheck outside the
    // mutex before creating a native window for a vanished session.
    if !host.vaults().iter().any(|opened| opened.as_str() == vault) {
        registry.0.lock().windows.remove(&label);
        return Err(invalid("document window vault is not open"));
    }

    // The registry exists before build: a native close immediately after create
    // is still intercepted. Navigation cannot turn a granted label into a
    // remote page. Neither window.open nor downloads may escape the entry.
    let result = WebviewWindowBuilder::new(&app, &label, WebviewUrl::App(PathBuf::from(path)))
        .title("Documento · Fub")
        .inner_size(1024.0, 760.0)
        .min_inner_size(480.0, 320.0)
        // Lo stesso fondo della `main` prima del primo disegno (`avvio.rs`).
        .background_color(crate::avvio::fondo_di_macchina(
            &host.machine_settings(),
            &window,
        ))
        .on_navigation(move |url| url == &expected)
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .on_download(|_, _| false)
        .build();
    if let Err(error) = result {
        registry.0.lock().windows.remove(&label);
        return Err(PluginError::Internal(
            format!("document window not opened: {error}").into(),
        ));
    }
    Ok(DocumentWindowOpened { label })
}

pub fn list_document_windows(
    app: AppHandle,
    window: WebviewWindow,
    registry: State<'_, DocumentWindows>,
) -> Result<Vec<DocumentWindowListed>, PluginError> {
    trusted_main(&window, &app)?;
    Ok(registry.listed())
}

pub fn close_document_window(
    app: AppHandle,
    window: WebviewWindow,
    registry: State<'_, DocumentWindows>,
    label: String,
) -> Result<(), PluginError> {
    trusted_main(&window, &app)?;
    {
        let mut windows = registry.0.lock();
        let entry = windows
            .windows
            .get_mut(&label)
            .ok_or_else(|| invalid("unknown document window"))?;
        if entry.close == CloseState::Closing {
            return Err(invalid("document window is already closing"));
        }
        entry.close = CloseState::Closing;
    }
    // `close()` would reenter CloseRequested, causing a second freeze/write.
    // `destroy()` skips CloseRequested; the actual Destroyed event removes the
    // registry entry and is the *only* source of `closed` notification.
    let result = app
        .get_webview_window(&label)
        .ok_or_else(|| PluginError::Internal("registered document window is missing".into()))
        .and_then(|target| {
            target.destroy().map_err(|error| {
                PluginError::Internal(format!("document window not closed: {error}").into())
            })
        });
    if result.is_err() {
        if let Some(entry) = registry.0.lock().windows.get_mut(&label) {
            entry.close = CloseState::Requested;
        }
    }
    result
}

pub(crate) fn close_vault(
    host: &Host,
    registry: &DocumentWindows,
    path: &str,
) -> Result<Vec<PluginError>, PluginError> {
    with_vault_transition(host, registry, path, || {
        host.close_vault(&camino::Utf8PathBuf::from(path))
    })
}

pub fn finish_main_close(
    app: AppHandle,
    window: WebviewWindow,
    registry: State<'_, DocumentWindows>,
) -> Result<(), PluginError> {
    trusted_main(&window, &app)?;
    {
        let mut windows = registry.0.lock();
        if !windows.windows.is_empty() || windows.vault_closing {
            return Err(permitted(
                "document windows or a vault close have not finished",
            ));
        }
        if windows.main_closing {
            return Err(invalid("main window is already closing"));
        }
        // Prevent a concurrent open from registering between this check and
        // the asynchronous native destruction of the main window.
        windows.main_closing = true;
    }
    if let Err(error) = window.destroy() {
        registry.0.lock().main_closing = false;
        return Err(PluginError::Internal(
            format!("main window not closed: {error}").into(),
        ));
    }
    Ok(())
}

pub fn on_window_event(window: &Window, event: &WindowEvent) {
    let app = window.app_handle();
    let registry = app.state::<DocumentWindows>();
    match event {
        WindowEvent::CloseRequested { api, .. } if window.label() == "main" => {
            // The root may only leave through finish_main_close after the
            // frontend's drain/flush. This also covers a close before its JS
            // listener was installed: an early X must not discard edits.
            api.prevent_close();
            // A page whose process ended cannot drain anything: leave.
            #[cfg(target_os = "linux")]
            crate::segnali::chiusura_chiesta(app);
        }
        WindowEvent::CloseRequested { api, .. } => {
            let payload = {
                let mut windows = registry.0.lock();
                let Some(entry) = windows.windows.get_mut(window.label()) else {
                    return;
                };
                api.prevent_close();
                // A failed parent flush leaves the window open. A later OS X
                // must retry the drain; the parent coalesces requests in flight.
                if entry.close == CloseState::Closing {
                    return;
                }
                entry.close = CloseState::Requested;
                DocumentWindowEvent {
                    label: window.label().to_owned(),
                    surface: entry.request.surface.clone(),
                }
            };
            if let Err(error) = app.emit_to("main", CLOSE_REQUESTED, payload) {
                tracing::error!(target: "fub.app", %error, label = window.label(), "document close request not delivered");
                if let Some(entry) = registry.0.lock().windows.get_mut(window.label()) {
                    entry.close = CloseState::Open;
                }
            }
        }
        WindowEvent::Destroyed => {
            let removed = registry.0.lock().windows.remove(window.label());
            if let Some(entry) = removed {
                let event = DocumentWindowEvent {
                    label: window.label().to_owned(),
                    surface: entry.request.surface,
                };
                if let Err(error) = app.emit_to("main", CLOSED, event) {
                    tracing::error!(target: "fub.app", %error, label = window.label(), "document destruction not delivered");
                }
            }
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(profile: &str) -> DocumentWindowRequest {
        DocumentWindowRequest {
            surface: "document".into(),
            channel: "docwin-6f1c2b3a-4d5e-4f60-8a71-92b3c4d5e6f7".into(),
            document: "note/a & b.md".into(),
            vault: "/vault".into(),
            session: "6f1c2b3a-4d5e-4f60-8a71-92b3c4d5e6f7".into(),
            surface_id: "remote:6f1c2b3a-4d5e-4f60-8a71-92b3c4d5e6f7".into(),
            profile: profile.into(),
        }
    }

    #[test]
    fn the_entry_carries_the_profile_the_shell_resolved() {
        let path = entry_path(&request("plain-text"));
        assert!(path.starts_with("document.html?"), "{path}");
        assert!(path.contains("&profile=plain-text"), "{path}");
        assert!(path.contains("document=note%2Fa+%26+b.md"), "{path}");
    }

    fn url(text: &str) -> tauri::Url {
        tauri::Url::parse(text).expect("test URL")
    }

    #[test]
    fn the_bundled_root_without_a_slash_is_the_app_entry() {
        // What WebKitGTK reports for the release build: without this the main
        // window could never close nor open a document window.
        assert_eq!(url("tauri://localhost").path(), "");
        assert!(at_app_entry(&url("tauri://localhost")));
        assert!(at_app_entry(&url("tauri://localhost/")));
        assert!(at_app_entry(&url("tauri://localhost/index.html")));
        assert!(at_app_entry(&url("http://tauri.localhost/")));
        assert_eq!(
            url("tauri://localhost")
                .join("document.html?a=1")
                .expect("join")
                .as_str(),
            "tauri://localhost/document.html?a=1"
        );
    }

    #[test]
    fn another_page_a_query_or_a_fragment_is_not_the_app_entry() {
        assert!(!at_app_entry(&url("tauri://localhost/document.html")));
        assert!(!at_app_entry(&url("tauri://localhost/?vault=x")));
        assert!(!at_app_entry(&url("tauri://localhost#slide=2")));
        assert!(!at_app_entry(&url("tauri://localhost/index.html#")));
        assert!(!at_app_entry(&url("tauri://localhost/sub/index.html")));
    }

    #[test]
    fn a_profile_is_a_plain_token() {
        assert!(valid_profile("markdown"));
        assert!(valid_profile("plain-text"));
        assert!(!valid_profile(""));
        assert!(!valid_profile("Markdown"));
        assert!(!valid_profile("a/b"));
        assert!(!valid_profile(&"a".repeat(65)));
    }

    fn finestra_su(vault: &str) -> DocumentWindowRequest {
        DocumentWindowRequest {
            channel: format!("docwin-{}", Uuid::new_v4()),
            surface_id: format!("remote:{}", Uuid::new_v4()),
            vault: vault.into(),
            ..request("markdown")
        }
    }

    fn vault_aperto() -> (
        tempfile::TempDir,
        camino::Utf8PathBuf,
        DocumentWindows,
        Host,
    ) {
        let dir = tempfile::tempdir().expect("tempdir");
        let base = camino::Utf8PathBuf::from_path_buf(dir.path().canonicalize().expect("canonica"))
            .expect("utf8");
        let root = base.join("vault");
        std::fs::create_dir(&root).expect("vault");
        std::fs::write(root.join("nota.md"), "uno\n").expect("nota");
        let finestre = DocumentWindows::default();
        let host = Host::without_watcher().with_reopen_guard(Arc::new(finestre.clone()));
        host.open(&root).expect("si apre");
        host.wait_indexed(None).expect("indicizzato");
        (dir, base, finestre, host)
    }

    fn snapshot(host: &Host, target: &camino::Utf8Path) -> Result<(), PluginError> {
        host.invoke_user_command(
            None,
            "vault.snapshot.create",
            serde_json::json!({ "target": target }),
            fub_abi::command::InvokeMode::Apply,
        )
        .map(|_| ())
    }

    /// Una pagina principale nuova non ricorda niente: il registro le dice
    /// quali finestre sono rimaste, con tutto ciò che serve a riprenderle.
    #[test]
    fn dopo_una_ricarica_il_registro_elenca_le_finestre_rimaste() {
        let finestre = DocumentWindows::default();
        let chiesta = finestra_su("/vault");
        let label = finestre.reserve(chiesta.clone()).expect("si prenota");
        let altra = finestre.reserve(finestra_su("/altro")).expect("si prenota");
        finestre.0.lock().windows.get_mut(&altra).unwrap().close = CloseState::Closing;

        let rimaste = finestre.listed();
        assert_eq!(rimaste.len(), 1, "quella che si sta distruggendo non torna");
        assert_eq!(rimaste[0].label, label);
        assert_eq!(rimaste[0].request.channel, chiesta.channel);
        assert_eq!(rimaste[0].request.session, chiesta.session);
        assert_eq!(rimaste[0].request.surface_id, chiesta.surface_id);
    }

    /// Con una finestra aperta sul vault lo snapshot è rifiutato prima di
    /// toccare qualcosa; chiusa la finestra riesce, e il vault si chiude.
    #[test]
    fn uno_snapshot_aspetta_che_le_finestre_del_vault_siano_chiuse() {
        let (_dir, base, finestre, host) = vault_aperto();
        let root = base.join("vault");
        let target = base.join("snap");
        let label = finestre
            .reserve(finestra_su(root.as_str()))
            .expect("si prenota");

        let rifiuto = snapshot(&host, &target).expect_err("rifiutato");
        let PluginError::PermissionDenied(testo) = &rifiuto else {
            panic!("{rifiuto:?}")
        };
        assert!(!testo.to_string().contains("host.vault."), "{testo}");
        assert!(!target.exists());
        assert_eq!(host.vaults(), vec![root.clone()], "mai chiuso");
        assert!(
            close_vault(&host, &finestre, root.as_str()).is_err(),
            "e il vault non si chiude"
        );

        finestre.0.lock().windows.remove(&label);
        snapshot(&host, &target).expect("adesso riesce");
        assert!(target.join("manifest.json").is_file());
        // Il permesso è tornato: si aprono finestre, e il vault si chiude.
        let label = finestre
            .reserve(finestra_su(root.as_str()))
            .expect("il permesso è stato restituito");
        finestre.0.lock().windows.remove(&label);
        close_vault(&host, &finestre, root.as_str()).expect("si chiude");
    }

    /// La finestra di un altro vault non ha testo di questo.
    #[test]
    fn la_finestra_di_un_altro_vault_non_ferma_lo_snapshot() {
        let (_dir, base, finestre, host) = vault_aperto();
        finestre.reserve(finestra_su("/altro")).expect("si prenota");
        snapshot(&host, &base.join("snap")).expect("riesce");
    }

    /// Finché il permesso è in mano non nasce una finestra nuova: il suo testo
    /// finirebbe in un vault che si sta sostituendo.
    #[test]
    fn durante_la_riapertura_non_nascono_finestre() {
        let finestre = DocumentWindows::default();
        let permesso = finestre
            .permit(camino::Utf8Path::new("/vault"))
            .expect("nessuna finestra");
        assert!(finestre.reserve(finestra_su("/vault")).is_err());
        assert!(
            finestre.permit(camino::Utf8Path::new("/vault")).is_err(),
            "un permesso alla volta"
        );
        drop(permesso);
        assert!(finestre.reserve(finestra_su("/vault")).is_ok());
    }
}
