//! `fub-clipper-host`: solo protocollo native, niente CLI interattiva.
//!
//! Loop sequenziale su stdin framed (4 byte LE + JSON, max 2MiB):
//! valida specie+busta+payload, verifica il pairing, scrive con la stessa
//! autorità della CLI (il comando dell'host `capture.apply`), risponde framed.
//! Nessuna porta TCP, nessun secondo writer oltre quello host.

use std::time::{Duration, Instant};

use base64::Engine;
use fub_abi::command::InvokeMode;
use fub_abi::rules::{folders, path_policy};
use fub_abi::DocId;
use fub_host::automation::{
    nm_frame_to_str, nm_pairing_gate, read_nm_frame, validate_nm_request, write_nm_frame,
    AutomationError, AutomationKind, NmRequest, NmResponse, PairScope,
};
use fub_host::automation::{
    CaptureEnvelope, CaptureTarget, NmAttachmentBegin, NmAttachmentChunk, NmAttachmentCommit,
};

/// Quanto si aspetta un vault occupato, in tutto, e ogni quanto si riprova.
const VAULT_WAIT: Duration = Duration::from_secs(5);
const VAULT_RETRY: Duration = Duration::from_millis(50);

struct Transfer {
    id: String,
    envelope: CaptureEnvelope,
    vault: String,
    /// Il documento che il commit scriverà: lo stesso che l'ambito giudica a
    /// ogni messaggio.
    doc: DocId,
    sha256: String,
    expected_bytes: u64,
    next_index: u32,
    bytes: Vec<u8>,
}

// L'host dell'app che tiene aperto il vault, quando c'è: lo stesso della CLI.
#[allow(dead_code)]
#[path = "port.rs"]
mod port;

struct NativeState {
    host: port::HostPort,
    transfer: Option<Transfer>,
}

fn main() {
    let code = run();
    std::process::exit(code);
}

fn run() -> i32 {
    // Config dir: FUB_CONFIG_DIR o profilo; il pairing vive lì.
    let mut host = fub_host::Host::without_watcher();
    if let Ok(dir) = std::env::var("FUB_CONFIG_DIR") {
        if !dir.trim().is_empty() {
            host = host.with_config_dir(camino::Utf8Path::new(&dir));
        } else if let Some(dir) = fub_host::config_dir() {
            host = host.with_config_dir(dir.as_path());
        }
    } else if let Some(dir) = fub_host::config_dir() {
        host = host.with_config_dir(dir.as_path());
    }
    let mut state = NativeState {
        host: port::HostPort::new(host),
        transfer: None,
    };
    let stdin = std::io::stdin();
    let mut input = stdin.lock();
    let stdout = std::io::stdout();
    let mut output = stdout.lock();
    loop {
        let frame = match read_nm_frame(&mut input) {
            Ok(frame) => frame,
            Err(e) if e.kind() == AutomationKind::Unavailable => break,
            Err(e) => {
                // Frame illeggibile: risposta best-effort, poi si continua.
                let response = NmResponse::err(AutomationKind::BadArgs, e.message());
                let _ = write_nm_frame(
                    &mut output,
                    serde_json::to_string(&response)
                        .unwrap_or_default()
                        .as_bytes(),
                );
                continue;
            }
        };
        let response = handle_frame(&mut state, &frame);
        let bytes = serde_json::to_string(&response).unwrap_or_default();
        if write_nm_frame(&mut output, bytes.as_bytes()).is_err() {
            break;
        }
    }
    0
}

fn handle_frame(state: &mut NativeState, frame: &[u8]) -> serde_json::Value {
    let response = (|| -> Result<serde_json::Value, NmResponse> {
        let text = nm_frame_to_str(frame).map_err(|e| NmResponse::err(e.kind(), e.message()))?;
        let value: serde_json::Value = serde_json::from_str(text)
            .map_err(|_| NmResponse::err(AutomationKind::BadArgs, "NM: JSON non valido"))?;
        match value.get("kind").and_then(|kind| kind.as_str()) {
            Some(fub_host::automation::NM_ATTACHMENT_BEGIN_KIND) => {
                let request: NmAttachmentBegin = serde_json::from_value(value).map_err(|_| {
                    NmResponse::err(AutomationKind::BadArgs, "NM: begin non valido")
                })?;
                attachment_begin(state, request)
            }
            Some(fub_host::automation::NM_ATTACHMENT_CHUNK_KIND) => {
                let request: NmAttachmentChunk = serde_json::from_value(value).map_err(|_| {
                    NmResponse::err(AutomationKind::BadArgs, "NM: chunk non valido")
                })?;
                attachment_chunk(state, request)
            }
            Some(fub_host::automation::NM_ATTACHMENT_COMMIT_KIND) => {
                let request: NmAttachmentCommit = serde_json::from_value(value).map_err(|_| {
                    NmResponse::err(AutomationKind::BadArgs, "NM: commit non valido")
                })?;
                attachment_commit(state, request)
            }
            Some(fub_host::automation::NM_REQUEST_KIND) => {
                let request: NmRequest = serde_json::from_value(value).map_err(|_| {
                    NmResponse::err(AutomationKind::BadArgs, "NM: capture non valido")
                })?;
                validate_nm_request(&request)
                    .map_err(|e| NmResponse::err(e.kind(), e.message()))?;
                let vault = effective_vault(&state.host, request.payload.target.vault.as_deref())
                    .ok_or_else(|| NmResponse::err(AutomationKind::NotFound, NO_VAULT))?;
                let mut authorized = request.clone();
                authorized.payload.target.vault = Some(vault.clone());
                let scope = pairing_scope(&state.host, &request.envelope, &vault)?;
                state.open_vault(&vault)?;
                apply_capture(&state.host, &authorized, &scope)?;
                Ok(
                    serde_json::to_value(NmResponse::ok(&request.envelope.nonce))
                        .unwrap_or_default(),
                )
            }
            _ => Err(NmResponse::err(
                AutomationKind::BadArgs,
                "NM: kind sconosciuto",
            )),
        }
    })();
    response.unwrap_or_else(|error| serde_json::to_value(error).unwrap_or_default())
}

const NO_VAULT: &str =
    "nessun vault in cui scrivere: apri un vault in Fub o scrivine il percorso nel popup";

fn effective_vault(host: &fub_host::Host, target: Option<&str>) -> Option<String> {
    target
        .map(str::to_string)
        .or_else(|| {
            std::env::var("FUB_VAULT")
                .ok()
                .filter(|s| !s.trim().is_empty())
        })
        .or_else(|| host.last_vault())
}

impl NativeState {
    fn open_vault(&mut self, root: &str) -> Result<(), NmResponse> {
        std::path::Path::new(root)
            .canonicalize()
            .map_err(|_| NmResponse::err(AutomationKind::NotFound, "il vault non si trova: controlla il percorso scritto nel popup, o apri il vault in Fub"))?;
        if let Some(open) = self.host.app_root() {
            // Già attraverso l'app: un altro vault non si apre accanto a lei.
            let same = std::path::Path::new(root).canonicalize().ok()
                == open.as_std_path().canonicalize().ok();
            return if same {
                Ok(())
            } else {
                Err(NmResponse::err(
                    AutomationKind::Conflict,
                    "Fub ha aperto un altro vault: riapri il popup e riprova",
                ))
            };
        }
        // Il lock di scrittura lo prende l'host aprendo, e lo tiene la sessione.
        // Se il vault è dell'app aperta, la cattura la scrive lei. Se è di
        // un'altra cattura, che dura un attimo, si aspetta: l'estensione non
        // riprova da sé.
        let deadline = Instant::now() + VAULT_WAIT;
        loop {
            match self.host.open(camino::Utf8Path::new(root)) {
                Ok(_) => return Ok(()),
                Err(error) if !fub_host::automation::is_writer_busy(&error) => {
                    return Err(NmResponse::err(map_kind(&error), error.to_string()))
                }
                Err(_) if self.host.through_app(root) => return Ok(()),
                Err(_) if Instant::now() < deadline => std::thread::sleep(VAULT_RETRY),
                Err(_) => {
                    return Err(NmResponse::err(
                        AutomationKind::Conflict,
                        "il vault è occupato da un'altra operazione: riprova fra poco",
                    ))
                }
            }
        }
    }
}

/// L'ambito dell'estensione in `vault`, riletto a ogni messaggio: un
/// abbinamento tolto vale da subito.
///
/// Si chiede prima di aprire il vault: aprirlo ci scrive la cartella `.fub`, e
/// lo farebbe conoscere a Fub.
fn pairing_scope(
    host: &fub_host::Host,
    envelope: &CaptureEnvelope,
    vault: &str,
) -> Result<PairScope, NmResponse> {
    // `FUB_VAULT` l'ha scelto chi avvia l'host, non la richiesta.
    let known = std::env::var("FUB_VAULT").is_ok_and(|own| own == vault)
        || host.is_known_vault(camino::Utf8Path::new(vault));
    nm_pairing_gate(&load_pairs_best_effort(), envelope, Some(vault), known)
        .map_err(|error| NmResponse::needs_pairing(Some(&envelope.nonce), error.message()))
}

/// `doc` è nell'ambito? Senza `needs_pairing`: l'abbinamento c'è, ed è lui a
/// dire di no.
fn within_scope(
    host: &port::HostPort,
    scope: &PairScope,
    vault: &str,
    doc: &DocId,
) -> Result<(), NmResponse> {
    let root = host.root(Some(vault)).map_err(|error| refused(&error))?;
    scope
        .admits(root.as_std_path(), doc)
        .map_err(|error: AutomationError| NmResponse::err(error.kind(), error.message()))
}

fn refused(error: &fub_abi::PluginError) -> NmResponse {
    let message = match error {
        // Il rifiuto dell'ambito è già una frase intera, per chi la legge nel
        // popup.
        fub_abi::PluginError::PermissionDenied(text) => text.to_string(),
        error => error.to_string(),
    };
    NmResponse::err(map_kind(error), message)
}

/// Dove va un allegato: la cartella chiesta e il suo nome, nella forma che avrà
/// sul disco. È il documento che si giudica a ogni messaggio e che si scrive.
fn attachment_doc(target: &CaptureTarget, name: &str) -> Result<DocId, NmResponse> {
    let folder = path_policy::from_outside(target.folder.as_deref().unwrap_or(""));
    let path = match folders::normalized(&folder) {
        "" => name.to_string(),
        folder => format!("{folder}/{name}"),
    };
    fub_host::session::new_doc_id(&path).map_err(|error| refused(&error))
}

fn attachment_begin(
    state: &mut NativeState,
    request: NmAttachmentBegin,
) -> Result<serde_json::Value, NmResponse> {
    fub_host::automation::validate_nm_attachment_begin(&request)
        .map_err(|error| NmResponse::err(error.kind(), error.message()))?;
    let vault = effective_vault(&state.host, request.target.vault.as_deref())
        .ok_or_else(|| NmResponse::err(AutomationKind::NotFound, NO_VAULT))?;
    let scope = pairing_scope(&state.host, &request.envelope, &vault)?;
    if state.transfer.is_some() {
        return Err(NmResponse::err(
            AutomationKind::Conflict,
            "NM: trasferimento già in corso",
        ));
    }
    state.open_vault(&vault)?;
    let doc = attachment_doc(&request.target, &request.attachment.name)?;
    within_scope(&state.host, &scope, &vault, &doc)?;
    use ring::rand::SecureRandom;
    let mut random = [0u8; 24];
    ring::rand::SystemRandom::new()
        .fill(&mut random)
        .map_err(|_| NmResponse::err(AutomationKind::Unavailable, "NM: random non disponibile"))?;
    let id = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(random);
    state.transfer = Some(Transfer {
        id: id.clone(),
        envelope: request.envelope.clone(),
        vault,
        doc,
        sha256: request.attachment.sha256,
        expected_bytes: request.attachment.bytes,
        next_index: 0,
        bytes: Vec::new(),
    });
    Ok(serde_json::json!({ "ok": true, "nonce": request.envelope.nonce, "transfer_id": id }))
}

fn attachment_chunk(
    state: &mut NativeState,
    request: NmAttachmentChunk,
) -> Result<serde_json::Value, NmResponse> {
    fub_host::automation::validate_nm_attachment_chunk(&request)
        .map_err(|error| NmResponse::err(error.kind(), error.message()))?;
    let transfer = state
        .transfer
        .as_ref()
        .ok_or_else(|| NmResponse::err(AutomationKind::NotFound, "NM: trasferimento assente"))?;
    if request.transfer_id != transfer.id || request.envelope != transfer.envelope {
        return Err(NmResponse::err(
            AutomationKind::Denied,
            "NM: busta trasferimento non corrisponde",
        ));
    }
    let scope = pairing_scope(&state.host, &request.envelope, &transfer.vault)?;
    within_scope(&state.host, &scope, &transfer.vault, &transfer.doc)?;
    if request.index != transfer.next_index {
        return Err(NmResponse::err(
            AutomationKind::Conflict,
            "NM: chunk fuori sequenza",
        ));
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(&request.data)
        .map_err(|_| NmResponse::err(AutomationKind::BadArgs, "NM: base64 non valido"))?;
    if bytes.len() > fub_host::automation::ATTACHMENT_CHUNK_MAX_BYTES
        || (transfer.bytes.len() as u64).saturating_add(bytes.len() as u64)
            > transfer.expected_bytes
    {
        return Err(NmResponse::err(
            AutomationKind::BadArgs,
            "NM: chunk oltre dimensione dichiarata",
        ));
    }
    let transfer = state.transfer.as_mut().expect("validated transfer above");
    transfer.bytes.extend_from_slice(&bytes);
    transfer.next_index += 1;
    Ok(serde_json::json!({ "ok": true, "nonce": request.envelope.nonce }))
}

fn attachment_commit(
    state: &mut NativeState,
    request: NmAttachmentCommit,
) -> Result<serde_json::Value, NmResponse> {
    fub_host::automation::validate_nm_attachment_commit(&request)
        .map_err(|error| NmResponse::err(error.kind(), error.message()))?;
    let transfer = state
        .transfer
        .as_ref()
        .ok_or_else(|| NmResponse::err(AutomationKind::NotFound, "NM: trasferimento assente"))?;
    if request.transfer_id != transfer.id || request.envelope != transfer.envelope {
        return Err(NmResponse::err(
            AutomationKind::Denied,
            "NM: busta trasferimento non corrisponde",
        ));
    }
    let scope = pairing_scope(&state.host, &request.envelope, &transfer.vault)?;
    within_scope(&state.host, &scope, &transfer.vault, &transfer.doc)?;
    let transfer = state.transfer.take().expect("validated transfer above");
    if transfer.bytes.len() as u64 != transfer.expected_bytes {
        return Err(NmResponse::err(
            AutomationKind::BadArgs,
            "NM: dimensione attachment diversa",
        ));
    }
    let digest = ring::digest::digest(&ring::digest::SHA256, &transfer.bytes);
    let hex = digest
        .as_ref()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect::<String>();
    if hex != transfer.sha256 {
        return Err(NmResponse::err(
            AutomationKind::BadArgs,
            "NM: SHA-256 attachment diverso",
        ));
    }
    let doc = transfer.doc;
    state
        .host
        .write_document_bytes(Some(&transfer.vault), &doc, &transfer.bytes, None)
        .map_err(|error| NmResponse::err(map_kind(&error), error.to_string()))?;
    Ok(serde_json::json!({ "ok": true, "nonce": request.envelope.nonce, "doc": doc.as_str() }))
}

fn load_pairs_best_effort() -> Vec<fub_host::automation::PairEntry> {
    let path = pairing_file();
    // Regolare e non un collegamento all'apertura (`fub_host::regular_file`),
    // e su Unix del solo proprietario sul file aperto: un controllo sul path
    // prima di leggere lascerebbe a un collegamento la finestra in mezzo.
    let Ok(mut file) =
        fub_host::regular_file::open_regular(&path, fub_host::regular_file::Access::Read)
    else {
        return Vec::new();
    };
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let Ok(meta) = file.metadata() else {
            return Vec::new();
        };
        if meta.permissions().mode() & 0o077 != 0 {
            return Vec::new();
        }
    }
    let mut raw = String::new();
    if std::io::Read::read_to_string(&mut file, &mut raw).is_err() {
        raw = "{\"pairs\":[]}".to_string();
    }
    serde_json::from_str::<serde_json::Value>(&raw)
        .ok()
        .and_then(|file| fub_host::automation::pair_lines(&file).ok())
        .unwrap_or_default()
        .into_iter()
        .filter_map(|line| line.entry.ok())
        .collect()
}

fn pairing_file() -> std::path::PathBuf {
    if let Ok(dir) = std::env::var("FUB_CONFIG_DIR") {
        if !dir.trim().is_empty() {
            return std::path::PathBuf::from(dir).join("clipper-pairing.json");
        }
    }
    if let Some(dir) = fub_host::config_dir() {
        return std::path::PathBuf::from(dir.as_str()).join("clipper-pairing.json");
    }
    if let Ok(home) = std::env::var("HOME") {
        if !home.trim().is_empty() {
            return std::path::PathBuf::from(home)
                .join(".config")
                .join("fub")
                .join("clipper-pairing.json");
        }
    }
    std::env::temp_dir().join("fub-clipper-pairing.json")
}

/// Scrive la cattura autorizzata nel vault che `open_vault` ha già aperto, con
/// il comando dell'host `capture.apply`: lo stesso della CLI e del mobile.
///
/// Con un ambito ristretto le cartelle vanno al comando, che le giudica sul
/// documento che scrive, sotto lo stesso turno: chiedere prima dove andrebbe e
/// poi scrivere sarebbero due risposte.
fn apply_capture(
    host: &port::HostPort,
    request: &NmRequest,
    scope: &PairScope,
) -> Result<(), NmResponse> {
    let payload = &request.payload;
    let vault = payload.target.vault.as_deref();
    match scope {
        PairScope::WholeVault => host.capture(vault, payload).map(|_| ()),
        PairScope::Folders(folders) => {
            fub_host::capture::limited_args(payload, folders).and_then(|args| {
                host.invoke_user_command(
                    vault,
                    fub_host::capture::CAPTURE_APPLY,
                    args,
                    InvokeMode::Apply,
                )
                .map(|_| ())
            })
        }
    }
    .map_err(|error| refused(&error))
}

fn map_kind(error: &fub_abi::PluginError) -> AutomationKind {
    match error {
        fub_abi::PluginError::BadArgs(_)
        | fub_abi::PluginError::UnknownCommand(_)
        | fub_abi::PluginError::UnknownView(_)
        | fub_abi::PluginError::UnknownJob(_) => AutomationKind::BadArgs,
        fub_abi::PluginError::Unserved(_) | fub_abi::PluginError::Cancelled(_) => {
            AutomationKind::Unavailable
        }
        fub_abi::PluginError::PermissionDenied(_) => AutomationKind::Denied,
        fub_abi::PluginError::NotFound(_) => AutomationKind::NotFound,
        fub_abi::PluginError::Conflict(_) | fub_abi::PluginError::AlreadyExists(_) => {
            AutomationKind::Conflict
        }
        fub_abi::PluginError::Io(_) | fub_abi::PluginError::Internal(_) => {
            AutomationKind::Unavailable
        }
    }
}
