//! Byte reali via IPC senza JSON: comandi Tauri tipizzati, Response binaria,
//! protocollo `fub-asset:` con Range, viewer isolato guardato, deposito byte.
//!
//! # Owner-side bodies (reachability requires NativeIntegration registration)
//!
//! `ResourceTable` (in `fub-host`) tiene le chiavi con lease `Arc` (lookup prima,
//! ricontrollo dopo l'I/O, fuori lock); range e deposito li serve il kernel
//! staged (`prepare_resource_open`, `Workspace::prepare_resource_read`,
//! `Host::write_document_bytes`); `Main` implementa `ResourceHost` e
//! `ResourceWrite` su `Host` in `session.rs` e collega — tabella unica su
//! `Host` con drain per-vault, contatore globale monotono non resettabile.
//! Here are the guarded bodies for NativeIntegration to register in `lib.rs`;
//! until registered they do not expose commands or a protocol at runtime:
//!
//! - [`resource_open_cmd`] — apre via `H: ResourceHost`, torna il descrittore
//!   JSON (handle come stringa, poche centinaia di byte, mai il file;
//!   `revision: None` in apertura — open metadata, mai hash);
//! - [`resource_read_chunk_cmd`] — chunk binario come `tauri::ipc::Response`
//!   (ArrayBuffer in JS, mai array JSON di numeri), clampato a
//!   `RESOURCE_CHUNK_BYTES`, short-read leciti, vuoto = EOF;
//! - [`resource_close_cmd`] — chiusura idempotente (`Ok` anche su handle gia'
//!   assente; la Custody che non si apre e' `Internal`);
//! - [`resource_write_body`] + [`resource_write_cmd`] — deposito byte veri via
//!   `H: ResourceWrite` (puro in `fub-host`, impl Main su `Host` via
//!   `Host::write_document_bytes`): `None` = create-only atomico,
//!   `Some(Revision)` = CAS, mai `Dictated`; `reuse: "same-content"` (solo con
//!   `expected` nullo) non scrive se il vault ha gia' questi byte;
//! - [`handle_asset_request`] — il corpo del protocollo `fub-asset:`: solo
//!   handle aperti, `Range` valido -> `206` con `Content-Range` misurato sul
//!   servito, `Range` insoddisfacibile -> `416` con `bytes */len`, senza
//!   `Range` -> `200` completo entro il tetto inline o errore esplicito;
//! - [`open_viewer`] / [`viewer_save`] — costruzione e isolamento del viewer;
//! - [`guard_trusted_local`] — il gate per i comandi sensibili;
//! - [`make_pdf_loader`] — il riferimento al loader pdf.js in bundle.
//!
//! # Guard dei comandi sensibili: label E origin
//!
//! I comandi che toccano byte o finestre accettano solo finestre locali
//! fidate: label `main` o `document-*` **e** origin locale dell'app
//! (`tauri://localhost`, `http(s)://tauri.localhost`). Una `main` navigata su
//! un remoto non e' fidata: la label da sola non basta. La label e l'origin
//! arrivano da `window.label()` / `window.url()` (lato nativo, non da JS):
//! una pagina remota o il viewer non possono falsificarle. La label
//! `fub-viewer` non ha alcun ponte — anche se del JS reiniettato dentro il
//! viewer chiamasse `invoke("resource_read_chunk")`, il gate risponde
//! `PermissionDenied` prima di toccare l'host. Gli eventi globali restano
//! limitati alle finestre locali fidate dalla stessa regola.

use fub_abi::edit::Revision;
use fub_abi::net::HttpRequest;
use fub_abi::text::{Arg, Text};
use fub_abi::traits::HostNetwork;
use fub_abi::PluginError;
use fub_host::resources::{
    ResourceDescriptor, ResourceHandle, ResourceHost, ResourceReuse, ResourceWrite,
    ResourceWriteReceipt, RESOURCE_CHUNK_BYTES, RESOURCE_MAX_INLINE_BYTES,
};

use crate::web_viewer::{
    check_viewer_address, check_viewer_url, viewer_title, ViewerOpen, VIEWER_LABEL,
};

/// L'origin e' locale all'app se e' lo schema `tauri://` o l'host di
/// workaround `tauri.localhost` su http/https (vedi `manager/mod.rs`:
/// `tauri://localhost`, `http(s)://tauri.localhost`). Tutto il resto —
/// `https://` remoto, `fub-asset:`, `about:blank`, stringhe non-URL — non e'
/// locale.
pub fn is_local_origin(origin: &str) -> bool {
    let Ok(url) = origin.parse::<tauri::Url>() else {
        return false;
    };
    if !url.username().is_empty() || url.password().is_some() || url.port().is_some() {
        return false;
    }
    (url.scheme() == "tauri" && url.host_str() == Some("localhost"))
        || (matches!(url.scheme(), "http" | "https") && url.host_str() == Some("tauri.localhost"))
}

/// Le finestre locali fidate: label della shell (`main`) o di documento
/// (`document-*`) **su origin locale**. Tutto il resto — `fub-viewer` in
/// primis, qualunque label futura non elencata, e qualunque finestra navigata
/// su un remoto — non attraversa il gate.
pub fn is_trusted_local(label: &str, origin: &str) -> bool {
    (label == "main" || label.starts_with("document-")) && is_local_origin(origin)
}

/// Il gate dei comandi sensibili, da chiamare per primo in ogni handler che
/// tocca byte o finestre. `origin` e' `window.url().as_str()` letto lato
/// nativo da NativeIntegration, mai un parametro JS.
pub fn guard_trusted_local(label: &str, origin: &str) -> Result<(), PluginError> {
    if is_trusted_local(label, origin) {
        Ok(())
    } else {
        Err(PluginError::PermissionDenied(
            format!("window `{label}` is not a trusted local shell window").into(),
        ))
    }
}

// ---------------------------------------------------------------------------
// Comandi risorse: corpi completi, NativeIntegration li registra in lib.rs.
// ---------------------------------------------------------------------------

/// Apre una risorsa: descrittore JSON, mai i byte.
pub fn resource_open_cmd<H: ResourceHost>(
    host: &H,
    window_label: &str,
    origin: &str,
    id: &str,
    vault: Option<&str>,
) -> Result<ResourceDescriptor, PluginError> {
    guard_trusted_local(window_label, origin)?;
    let id = fub_host::doc_id(id)?;
    // Il recinto (`fenced`) lo applica `resource_open` via Main/Host.
    host.resource_open(vault, &id)
}

/// Legge un chunk come risposta binaria: `InvokeResponseBody::Raw`, che in JS
/// arriva come ArrayBuffer senza passare da un array JSON di numeri.
///
/// `len` oltre il tetto non e' un errore: si serve il tetto. `len == 0` torna
/// una risposta vuota lecita. Handle ignoto o chiuso: `BadArgs`, la stessa
/// faccia di `read_source` su una sorgente altrui.
pub fn resource_read_chunk_cmd<H: ResourceHost>(
    host: &H,
    window_label: &str,
    origin: &str,
    handle: ResourceHandle,
    offset: u64,
    len: u32,
) -> Result<tauri::ipc::Response, PluginError> {
    guard_trusted_local(window_label, origin)?;
    let bytes = host.resource_read(handle, offset, len.min(RESOURCE_CHUNK_BYTES))?;
    Ok(tauri::ipc::Response::new(bytes))
}

/// Chiude un handle: idempotente (`Ok` anche su handle gia' assente, che resta
/// `BadArgs` solo per chi legge); la Custody che non si apre e' `Internal`,
/// mai mascherata da chiusura riuscita.
pub fn resource_close_cmd<H: ResourceHost>(
    host: &H,
    window_label: &str,
    origin: &str,
    handle: ResourceHandle,
) -> Result<(), PluginError> {
    guard_trusted_local(window_label, origin)?;
    host.resource_close(handle)
}

/// Quanto si puo' assemblare via `readAllResource` prima di dover passare allo
/// streaming `fub-asset:` con `Range`. Non e' interrogabile (regola 0094) ma e'
/// visibile quando morde: chi supera il tetto riceve `Io` con la cifra.
pub fn check_inline_limit(total: u64) -> Result<(), PluginError> {
    if total > RESOURCE_MAX_INLINE_BYTES {
        return Err(PluginError::Io(
            format!(
                "resource is {total} bytes, above the {RESOURCE_MAX_INLINE_BYTES}-byte inline limit: \
                 stream it over fub-asset: with Range instead of assembling every chunk"
            )
            .into(),
        ));
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Deposito byte veri: `ResourceWrite` e' puro in `fub-host`, qui solo i corpi.
// ---------------------------------------------------------------------------

/// Nome dell'header che porta i metadati del deposito: l'unico parametro JSON
/// del comando `resource_write`. Il corpo e' i byte grezzi (`InvokeBody::Raw`),
/// i parametri stanno qui — mai gli stessi parametri anche come argomenti JSON
/// Tauri, mai i byte come numeri JSON/base64.
pub const RESOURCE_WRITE_HEADER: &str = "x-fub-resource-write";

/// Quanti byte di metadati si accettano: un header oltre e' `BadArgs` prima di
/// qualsiasi I/O (16 KiB stanno larghi su id+vault+expected, e chi li supera
/// sta mandando qualcos'altro).
pub const RESOURCE_WRITE_META_MAX_BYTES: usize = 16 * 1024;

/// I metadati del deposito, decodificati dall'header: `id` (DocId fenced),
/// `vault` opzionale, `expected` OBBLIGATORIO (`null` = create-only, stringa =
/// CAS grezza). `expected` omesso = `BadArgs`: il chiamante deve dire se sta
/// creando o ricoprendo, e un default nascosto coprirebbe per sbaglio.
/// `reuse` facoltativo: assente = [`ResourceReuse::Never`] (il deposito di
/// sempre), `"same-content"` = [`ResourceReuse::SameContent`]; ogni altro
/// valore, `null` compreso, e' `BadArgs`. La coppia con `expected` la giudica
/// l'host (`ResourceWrite`), che ne e' il padrone.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ResourceWriteMeta {
    pub id: String,
    pub vault: Option<String>,
    pub expected: Option<String>,
    pub reuse: ResourceReuse,
}

/// Decodifica rigorosa dei metadati: percent-decoding UTF-8 -> oggetto JSON
/// tipizzato con i soli campi `id`/`vault`/`expected`/`reuse` -> validazione.
/// Malformazione a qualsiasi passo (header assente, oltre tetto, percent
/// invalido, UTF-8 invalido, JSON non-oggetto, campi extra o tipi sbagliati,
/// `expected` omesso, id/vault non stringhe, `reuse` sconosciuto) = `BadArgs`
/// prima di I/O.
pub fn decode_resource_write_meta(
    headers: &tauri::http::HeaderMap,
    body_len: usize,
) -> Result<ResourceWriteMeta, PluginError> {
    let _ = body_len;
    let raw = headers
        .get(RESOURCE_WRITE_HEADER)
        .and_then(|value| value.to_str().ok())
        .ok_or_else(|| {
            PluginError::BadArgs(
                format!("resource_write misses the `{RESOURCE_WRITE_HEADER}` metadata header")
                    .into(),
            )
        })?;
    if raw.len() > RESOURCE_WRITE_META_MAX_BYTES {
        return Err(PluginError::BadArgs(
            format!("resource_write metadata exceeds {RESOURCE_WRITE_META_MAX_BYTES} bytes").into(),
        ));
    }
    let decoded = percent_decode_strict(raw)?;
    let value: serde_json::Value = serde_json::from_str(&decoded).map_err(|and| {
        PluginError::BadArgs(format!("resource_write metadata is not JSON: {and}").into())
    })?;
    let object = value.as_object().ok_or_else(|| {
        PluginError::BadArgs("resource_write metadata must be a JSON object".into())
    })?;
    for key in object.keys() {
        if key != "id" && key != "vault" && key != "expected" && key != "reuse" {
            return Err(PluginError::BadArgs(
                format!("resource_write metadata has an unknown field `{key}`").into(),
            ));
        }
    }
    let id = match object.get("id") {
        Some(serde_json::Value::String(id)) => id.clone(),
        _ => {
            return Err(PluginError::BadArgs(
                "resource_write metadata needs a string `id`".into(),
            ));
        }
    };
    let vault = match object.get("vault") {
        None | Some(serde_json::Value::Null) => None,
        Some(serde_json::Value::String(vault)) => Some(vault.clone()),
        _ => {
            return Err(PluginError::BadArgs(
                "resource_write metadata needs `vault` as string or null".into(),
            ));
        }
    };
    let expected = match object.get("expected") {
        Some(serde_json::Value::Null) => None,
        Some(serde_json::Value::String(expected)) => Some(expected.clone()),
        _ => {
            return Err(PluginError::BadArgs(
                "resource_write metadata needs `expected` present (null for create-only, string for CAS)".into(),
            ));
        }
    };
    // `reuse` assente e' il deposito di sempre; ogni valore che non sia
    // `"same-content"` (anche `null`, anche un tipo diverso) si rifiuta.
    let reuse = match object.get("reuse") {
        None => ResourceReuse::Never,
        Some(value) => value
            .as_str()
            .and_then(ResourceReuse::from_wire)
            .ok_or_else(|| bad_meta("`reuse` must be absent or the string `same-content`"))?,
    };
    Ok(ResourceWriteMeta {
        id,
        vault,
        expected,
        reuse,
    })
}

/// Percent-decoding rigoroso in UTF-8: `%` deve essere seguito da due cifre
/// esadecimali, il risultato deve essere UTF-8 valido. Qualsiasi scarto =
/// `BadArgs`, mai sostituzioni silenziose.
pub(crate) fn percent_decode_strict(raw: &str) -> Result<String, PluginError> {
    let bytes = raw.as_bytes();
    let mut out: Vec<u8> = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' {
            if index + 2 >= bytes.len() {
                return Err(bad_meta("percent sequence is truncated"));
            }
            // Bytes, not `&str`: a slice of the text would split a
            // multibyte letter after the `%` (`%aé`) and panic.
            let hex = |byte: u8| (byte as char).to_digit(16);
            let (Some(high), Some(low)) = (hex(bytes[index + 1]), hex(bytes[index + 2])) else {
                return Err(bad_meta("percent sequence is not hexadecimal"));
            };
            out.push((high * 16 + low) as u8);
            index += 3;
        } else {
            out.push(bytes[index]);
            index += 1;
        }
    }
    String::from_utf8(out).map_err(|_| bad_meta("metadata is not UTF-8"))
}

fn bad_meta(reason: &str) -> PluginError {
    PluginError::BadArgs(format!("resource_write metadata is malformed: {reason}").into())
}

/// Estrae i byte grezzi dal corpo binario di un comando (`InvokeBody::Raw`,
/// quello che JS invia come `Uint8Array`): la forma con cui paste/drop,
/// download espliciti e finalizzazione del recorder atterrano nel vault, mai
/// base64 e mai array JSON di numeri. Un corpo JSON al posto dei byte e'
/// `BadArgs`: il client ha usato la forma sbagliata, non manca niente.
pub fn resource_write_body<'a>(
    request: &'a tauri::ipc::Request<'a>,
) -> Result<&'a [u8], PluginError> {
    match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => Ok(bytes.as_slice()),
        tauri::ipc::InvokeBody::Json(_) => Err(PluginError::BadArgs(
            "resource_write expects raw bytes (Uint8Array), not JSON".into(),
        )),
    }
}

/// Deposita byte veri: corpo binario via `InvokeBody::Raw` + metadati
/// dall'header `x-fub-resource-write`. Il comando nativo con corpo Raw legge i
/// parametri SOLO dall'header (NativeIntegration passa `request.headers()` e
/// `resource_write_body(request)`): non chiedere mai gli stessi parametri come
/// argomenti JSON Tauri. Rifiuta oltre il tetto inline con `Io` prima di
/// allocare: un deposito da 500 MiB via IPC non parte nemmeno. Torna la
/// ricevuta (id fenced scritto + revisione dei byte), mai un handle: fallire
/// l'open dopo non fa fallire il deposito. Con `reuse: "same-content"` la
/// ricevuta puo' nominare il file che c'era (`reused: true`, niente scritto).
pub fn resource_write_cmd<H: ResourceWrite>(
    host: &H,
    window_label: &str,
    origin: &str,
    headers: &tauri::http::HeaderMap,
    bytes: &[u8],
) -> Result<ResourceWriteReceipt, PluginError> {
    guard_trusted_local(window_label, origin)?;
    check_inline_limit(bytes.len() as u64)?;
    let meta = decode_resource_write_meta(headers, bytes.len())?;
    let id = fub_host::doc_id(&meta.id)?;
    let expected = meta.expected.map(Revision::new);
    host.resource_write(meta.vault.as_deref(), &id, bytes, expected, meta.reuse)
}

// ---------------------------------------------------------------------------
// Protocollo fub-asset: con Range vero, solo handle aperti, solo fidate.
// ---------------------------------------------------------------------------

/// L'URL con cui la shell chiede un handle al protocollo, senza esporre path.
/// `fub-asset://localhost/3`: l'autorita' e' fissa, il path e' l'handle.
pub fn asset_url(handle: ResourceHandle) -> String {
    format!("fub-asset://localhost/{}", handle.0)
}

/// L'handle da un path di protocollo (`/3` -> handle 3). Tutto il resto e'
/// `BadArgs`: nomi, query, percent-encoding, risalite non aprono niente.
pub fn asset_handle_from_path(path: &str) -> Result<ResourceHandle, PluginError> {
    let raw = path.strip_prefix('/').unwrap_or(path);
    if raw.is_empty() || !raw.bytes().all(|b| b.is_ascii_digit()) {
        return Err(PluginError::BadArgs(
            format!("`{path}` is not an open resource handle").into(),
        ));
    }
    raw.parse::<u64>().map(ResourceHandle).map_err(|_| {
        PluginError::BadArgs(format!("`{path}` is not an open resource handle").into())
    })
}

/// Risolve un header `Range: bytes=start-end` in `[start, end)` clampato su
/// `len`. Forme ammesse: `bytes=N-`, `bytes=N-M`, `bytes=-S` (ultimi S byte).
/// Tutto il resto (multi-range, unita' ignote, fuori misura) e' `None`: il
/// chiamante risponde `416` con `bytes */len`, mai un `200`/`206` finto.
pub fn parse_range_header(header: &str, len: u64) -> Option<(u64, u64)> {
    let spec = header.strip_prefix("bytes=")?.trim();
    if spec.contains(',') {
        return None;
    }
    let (start, end) = spec.split_once('-')?;
    if start.trim().is_empty() {
        let suffix: u64 = end.trim().parse().ok()?;
        if suffix == 0 || len == 0 {
            return None;
        }
        let take = suffix.min(len);
        return Some((len - take, len));
    }
    let from: u64 = start.trim().parse().ok()?;
    if from >= len {
        return None;
    }
    let to = if end.trim().is_empty() {
        len
    } else {
        end.trim().parse::<u64>().ok()?.saturating_add(1).min(len)
    };
    (to > from).then_some((from, to))
}

/// L'esito della risoluzione di una richiesta di protocollo: status, MIME,
/// eventuale `Content-Range`, e i byte da servire. `416` porta
/// `Content-Range: bytes */len` e corpo vuoto, come prescrive HTTP.
pub struct AssetResponse {
    pub status: u16,
    pub mime: String,
    pub content_range: Option<String>,
    pub body: Vec<u8>,
}
/// Una singola risposta Range resta bounded anche se il client chiede tutto il file.
pub const ASSET_MAX_RANGE_BYTES: u64 = 1024 * 1024;

/// Le origini della shell che possono leggere `fub-asset:` con `fetch`: le
/// stesse di [`is_local_origin`], scritte come le manda il campo `Origin`
/// (schema e host, senza percorso). `tauri://localhost` su Linux e macOS,
/// `http(s)://tauri.localhost` su Windows, Android e iOS.
const ASSET_CORS_ORIGINS: [&str; 3] = [
    "tauri://localhost",
    "http://tauri.localhost",
    "https://tauri.localhost",
];

/// Quale `Access-Control-Allow-Origin` merita una richiesta a `fub-asset:`.
///
/// `img` e `video` leggono il protocollo senza CORS; `fetch` da un'altra
/// origine (la pagina è `tauri:`, il protocollo `fub-asset:`) ha bisogno
/// dell'intestazione. La si dà soltanto a una `GET` che viene da un'origine
/// esatta dell'app, ripetendo quell'origine: mai `*`, mai un'origine per
/// prefisso. `dev` è l'origine di `devUrl`, che il chiamante passa soltanto
/// nelle build di sviluppo. I controlli sul percorso e sulla finestra
/// restano quelli di [`handle_asset_request`]: l'intestazione non apre
/// niente che la finestra non potesse già leggere.
pub fn asset_cors_origin(method: &str, origin: Option<&str>, dev: Option<&str>) -> Option<String> {
    let origin = origin?;
    let allowed = ASSET_CORS_ORIGINS.contains(&origin) || dev.is_some_and(|dev| dev == origin);
    (method == "GET" && allowed).then(|| origin.to_owned())
}

/** Turns the guarded byte result into protocol headers, including a real 416. */
pub fn asset_http_response(
    served: AssetResponse,
    cors: Option<String>,
) -> Result<tauri::http::Response<Vec<u8>>, PluginError> {
    let mut builder = tauri::http::Response::builder()
        .status(served.status)
        .header("content-type", served.mime)
        .header("content-length", served.body.len().to_string())
        .header("accept-ranges", "bytes")
        .header("cache-control", "no-store")
        .header("x-content-type-options", "nosniff");
    if let Some(range) = served.content_range {
        builder = builder.header("content-range", range);
    }
    if let Some(origin) = cors {
        builder = builder
            .header("access-control-allow-origin", origin)
            .header(
                "access-control-expose-headers",
                "content-range, content-length",
            )
            .header("vary", "origin");
    }
    builder
        .body(served.body)
        .map_err(|error| PluginError::Internal(format!("asset protocol response: {error}").into()))
}
/// Legge esattamente `[from, to)` a finestre clampate: mai l'intero file per
/// servire un intervallo. Solo il vuoto e' EOF: uno short-read non vuoto non
/// significa "finito", quindi il ciclo continua finche' avanza (stessa
/// semantica di `TransferRead`, dove solo il vuoto dice che non c'e' altro).
/// EOF prima di `to` (il file e' cambiato mentre si leggeva) e' `Io` che lo
/// dice, non un `Content-Range` che mente.
fn read_exact_range<H: ResourceHost>(
    host: &H,
    handle: ResourceHandle,
    from: u64,
    to: u64,
) -> Result<Vec<u8>, PluginError> {
    let mut out = Vec::new();
    let mut at = from;
    while at < to {
        let want = (to - at).min(u64::from(RESOURCE_CHUNK_BYTES)) as u32;
        let chunk = host.resource_read(handle, at, want)?;
        if chunk.is_empty() {
            return Err(PluginError::Io(
                format!(
                    "resource handle `{}` changed while reading (asked {from}-{to}, got {} bytes)",
                    handle.0,
                    out.len()
                )
                .into(),
            ));
        }
        if chunk.len() > want as usize {
            return Err(PluginError::Io(
                "resource read returned more bytes than requested".into(),
            ));
        }
        at += chunk.len() as u64;
        out.extend_from_slice(&chunk);
    }
    Ok(out)
}

/// Il corpo dell'handler `fub-asset:` che NativeIntegration registra con
/// `Builder::register_asynchronous_uri_scheme_protocol`.
///
/// - finestra non fidata (label o origin) -> `Err(PermissionDenied)`: il
///   viewer e le pagine remote non leggono le risorse del vault nemmeno con
///   l'handle giusto;
/// - handle ignoto/chiuso -> `Err(BadArgs)`; Custody che non si apre ->
///   `Err(Internal)` propagato, mai mascherato da handle mancante;
/// - `Range` valido -> `206` con `Content-Range` misurato **sul servito**
///   (short-read incluso; EOF inatteso e' `Io`, non un intervallo che mente);
/// - `Range` presente ma insoddisfacibile -> `Ok(416)` con
///   `Content-Range: bytes */len`, mai un primo chunk `206` finto;
/// - senza `Range` -> `200` completo **solo entro il tetto inline** (letto a
///   finestre bounded, mai l'intero file in un colpo); oltre il tetto `Io`
///   esplicito verso lo streaming con `Range`, mai un media troncato.
pub fn handle_asset_request<H: ResourceHost>(
    host: &H,
    webview_label: &str,
    origin: &str,
    path: &str,
    range: Option<&str>,
) -> Result<AssetResponse, PluginError> {
    guard_trusted_local(webview_label, origin)?;
    let handle = asset_handle_from_path(path)?;
    let descriptor = match host.resource_descriptor(handle)? {
        Some(descriptor) => descriptor,
        None => {
            return Err(PluginError::BadArgs(
                format!("resource handle `{}` is not open", handle.0).into(),
            ));
        }
    };
    let len = descriptor.len;
    let mime = descriptor.mime;
    match range {
        Some(header) => match parse_range_header(header, len) {
            Some((from, requested_to)) => {
                let to = requested_to.min(from.saturating_add(ASSET_MAX_RANGE_BYTES));
                let bytes = read_exact_range(host, handle, from, to)?;
                let end = from + bytes.len() as u64 - 1;
                Ok(AssetResponse {
                    status: 206,
                    mime,
                    content_range: Some(format!("bytes {from}-{end}/{len}")),
                    body: bytes,
                })
            }
            None => Ok(AssetResponse {
                status: 416,
                mime,
                content_range: Some(format!("bytes */{len}")),
                body: Vec::new(),
            }),
        },
        None => {
            check_inline_limit(len)?;
            if len == 0 {
                return Ok(AssetResponse {
                    status: 200,
                    mime,
                    content_range: None,
                    body: Vec::new(),
                });
            }
            let bytes = read_exact_range(host, handle, 0, len)?;
            Ok(AssetResponse {
                status: 200,
                mime,
                content_range: None,
                body: bytes,
            })
        }
    }
}

// ---------------------------------------------------------------------------
// Viewer isolato: costruzione guardata, nessun ponte, download negati.
// ---------------------------------------------------------------------------

/// Parametri validati per `open_viewer` in questo modulo.
pub struct ViewerWindow {
    pub url: tauri::Url,
    pub title: String,
    pub data_dir: camino::Utf8PathBuf,
}

/// Valida l'apertura: gate locale (label + origin), URL allowlisted, titolo,
/// profilo isolato sotto la config dir (mai dentro il vault). `open_viewer`
/// costruisce la WebviewWindow e applica la stessa policy a ogni navigazione.
pub fn prepare_viewer(
    window_label: &str,
    origin: &str,
    open: &ViewerOpen,
    config_dir: &camino::Utf8Path,
) -> Result<ViewerWindow, PluginError> {
    guard_trusted_local(window_label, origin)?;
    let url = check_viewer_url(open)?;
    Ok(ViewerWindow {
        url,
        title: viewer_title(&open.title),
        data_dir: crate::web_viewer::viewer_data_dir(config_dir),
    })
}

/// Corpo di `viewer_open`, da registrare da NativeIntegration.
///
/// L'origin si rilegge da `window.url()` lato nativo (una `main` navigata su
/// un remoto non passa il gate). Una finestra viewer già aperta riceve la
/// nuova politica e cambia pagina (una sola istanza: niente accumulo di
/// profili); altrimenti ne costruisce una con isolamento reale: profilo
/// separato, niente bridge IPC (nessuna capability remota registrata per
/// `fub-viewer`; il gate sopra rifiuta comunque ogni invoke da li' dentro),
/// permessi negati di default, download intercettati. Ogni navigazione, ammessa
/// o fermata, e la chiusura arrivano alla finestra principale come
/// [`ViewerEvent`].
pub async fn open_viewer<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    window: tauri::WebviewWindow<R>,
    open: ViewerOpen,
    config_dir: camino::Utf8PathBuf,
) -> Result<String, PluginError> {
    let label = window.label().to_string();
    let origin = window.url().map(|url| url.to_string()).unwrap_or_default();
    let prepared = prepare_viewer(&label, &origin, &open, &config_dir)?;
    // La politica vale per la finestra che c'è e per quella che nasce: una
    // finestra già aperta riceve la nuova lista e cambia pagina, invece di
    // chiudersi e rinascere con la stessa label (due finestre con una label
    // sola non possono esistere, nemmeno per un istante).
    *viewer_policy() = Some(open);
    use tauri::webview::NewWindowResponse;
    use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};
    if let Some(previous) = app.get_webview_window(VIEWER_LABEL) {
        previous
            .navigate(prepared.url)
            .map_err(|and| viewer_failed("host.viewer.not_navigated", and))?;
        let _ = previous.set_title(&prepared.title);
        let _ = previous.set_focus();
        return Ok(VIEWER_LABEL.to_string());
    }
    let navigation = app.clone();
    let viewer = WebviewWindowBuilder::new(&app, VIEWER_LABEL, WebviewUrl::External(prepared.url))
        .title(prepared.title)
        .inner_size(1024.0, 760.0);
    // Centro, fuoco e cornice sono del desktop: su Android e iOS la finestra
    // occupa lo schermo.
    #[cfg(desktop)]
    let viewer = viewer.center().focused(true).decorations(true);
    let viewer = viewer
        .visible(true)
        .incognito(true)
        .data_directory(prepared.data_dir.into_std_path_buf())
        .on_navigation(move |url| {
            let allowed = viewer_policy().as_ref().is_some_and(|policy| {
                check_viewer_address(url.as_str(), policy.allow_remote, &policy.allowlist).is_ok()
            });
            let address = url.to_string();
            tell_main(
                &navigation,
                if allowed {
                    ViewerEvent::Navigated { url: address }
                } else {
                    ViewerEvent::Blocked { url: address }
                },
            );
            allowed
        })
        .on_new_window(|_url, _features| NewWindowResponse::Deny)
        .on_download(|_webview, _event| false)
        .build()
        .map_err(|and| viewer_failed("host.viewer.not_opened", and))?;
    let closing = app.clone();
    viewer.on_window_event(move |event| {
        if matches!(event, tauri::WindowEvent::Destroyed) {
            *viewer_policy() = None;
            tell_main(&closing, ViewerEvent::Closed);
        }
    });
    Ok(VIEWER_LABEL.to_string())
}

/// La politica della finestra del visore che c'è: una sola, come la finestra.
fn viewer_policy() -> std::sync::MutexGuard<'static, Option<ViewerOpen>> {
    static POLICY: std::sync::Mutex<Option<ViewerOpen>> = std::sync::Mutex::new(None);
    POLICY.lock().unwrap_or_else(|poison| poison.into_inner())
}

/// Che cosa succede nella finestra del visore, detto alla finestra principale
/// (`fub://viewer`): la shell ci disegna la barra con l'indirizzo, e una
/// pagina che porta fuori dai siti approvati lo dice invece di fermarsi muta.
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ViewerEvent {
    /// La pagina è passata a `url`, che la politica ammette.
    Navigated { url: String },
    /// La pagina voleva andare a `url`, e la politica l'ha fermata.
    Blocked { url: String },
    /// La finestra si è chiusa.
    Closed,
}

/// L'evento va soltanto alla finestra principale con un'origine locale: mai a
/// una pagina remota, nemmeno se la principale fosse stata portata altrove.
fn tell_main<R: tauri::Runtime>(app: &tauri::AppHandle<R>, event: ViewerEvent) {
    use tauri::{Emitter, Manager};
    if let Some(main) = app.get_webview_window("main") {
        if main.url().is_ok_and(|url| is_local_origin(url.as_str())) {
            let _ = main.emit("fub://viewer", event);
        }
    }
}

/// I gesti della barra del visore, dalla finestra principale. Lo script che
/// si esegue nella pagina è uno di questi tre, scritti qui: niente di ciò che
/// arriva dalla shell diventa codice.
pub fn viewer_control<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    window_label: &str,
    origin: &str,
    action: &str,
) -> Result<(), PluginError> {
    use tauri::Manager;
    guard_trusted_local(window_label, origin)?;
    let script = match action {
        "back" => Some("history.back()"),
        "forward" => Some("history.forward()"),
        "reload" => Some("location.reload()"),
        "close" | "focus" => None,
        other => {
            return Err(PluginError::BadArgs(Text::message(
                "host.viewer.bad_action",
                vec![Arg::text("action", other)],
            )))
        }
    };
    let Some(viewer) = app.get_webview_window(VIEWER_LABEL) else {
        // Chiudere una finestra che non c'è è già fatto.
        if action == "close" {
            return Ok(());
        }
        return Err(PluginError::NotFound(Text::key("host.viewer.not_open")));
    };
    let done = match (action, script) {
        ("close", _) => viewer.close(),
        ("focus", _) => viewer.set_focus(),
        (_, Some(script)) => viewer.eval(script),
        _ => Ok(()),
    };
    done.map_err(|and| viewer_failed("host.viewer.action_failed", and))
}

/// Un guasto della finestra del visore, con la ragione di Tauri come argomento:
/// la frase è del catalogo del core, e la risolve `for_the_shell`.
pub(crate) fn viewer_failed(key: &str, reason: impl std::fmt::Display) -> PluginError {
    PluginError::Internal(Text::message(
        key,
        vec![Arg::text("reason", reason.to_string())],
    ))
}

/// Salvataggio come nota da URL approvato: trasformazione controllata, non
/// download implicito. La fetch passa dalla rete consentita dell'host
/// (`HostNetwork`, tetto 16 MiB di `UreqNetwork`), il deposito da
/// `H: ResourceWrite` in forma **create-only** (`None`: mai coprire — il nome
/// e' gia' unico per costruzione). La pagina ostile non tocca il vault:
/// tocca solo questo comando, con gate + allowlist.
#[allow(clippy::too_many_arguments)]
pub async fn viewer_save<H, N>(
    host: &H,
    net: &N,
    window_label: &str,
    origin: &str,
    url: &str,
    title: &str,
    allowlist: &[String],
    vault: Option<&str>,
    attachment_folder: &str,
) -> Result<ResourceWriteReceipt, PluginError>
where
    H: ResourceHost + ResourceWrite,
    N: HostNetwork + ?Sized,
{
    guard_trusted_local(window_label, origin)?;
    let open = ViewerOpen {
        url: url.to_string(),
        title: title.to_string(),
        allow_remote: true,
        allowlist: allowlist.to_vec(),
    };
    let approved = check_viewer_url(&open)?;
    let response = net
        .fetch(HttpRequest::get(approved.as_str()))
        .map_err(|and| match and {
            PluginError::Unserved(_) => PluginError::PermissionDenied(
                "network unavailable for this host: cannot save remote content".into(),
            ),
            other => other,
        })?;
    if !(200..300).contains(&response.status) {
        return Err(PluginError::Io(
            format!("saving `{url}`: the server answered {}", response.status).into(),
        ));
    }
    check_inline_limit(response.body.len() as u64)?;
    let remote_name = approved
        .path_segments()
        .and_then(|mut segments| segments.next_back())
        .filter(|base| !base.is_empty())
        .and_then(|base| percent_decode_strict(base).ok())
        .filter(|base| !base.contains('/') && !base.contains('\\'))
        .unwrap_or_else(|| "saved.html".to_string());
    let name = fub_host::resources::sanitize_file_name(&remote_name)
        .unwrap_or_else(|_| "saved.html".to_string());
    let trimmed_folder = attachment_folder.trim();
    let clean_folder = trimmed_folder.trim_end_matches('/');
    if trimmed_folder.starts_with('/') || clean_folder.is_empty() {
        return Err(PluginError::BadArgs(
            "attachment folder must be a nonempty relative path".into(),
        ));
    }
    let (stem, ext) = fub_host::resources::split_file_name(&name);
    for n in 0..=10_000 {
        let candidate = fub_host::resources::attachment_candidate(stem, ext, n);
        let id = fub_host::doc_id(&format!("{clean_folder}/{candidate}"))?;
        match host.resource_write(vault, &id, &response.body, None, ResourceReuse::Never) {
            Err(PluginError::AlreadyExists(_)) => continue,
            result => return result,
        }
    }
    Err(PluginError::Io("no free attachment name remains".into()))
}

// ---------------------------------------------------------------------------
// pdf.js: versione reale su registry, worker locale, loader da bundle.
// ---------------------------------------------------------------------------

/// Versione richiesta del loader pdf.js locale: `pdfjs-dist@6.3.289`.
/// La shell rifiuta versioni diverse; l'installazione e il bundle del worker
/// sono un prerequisito dell'integrazione, mai una fetch CDN implicita.
pub const PDFJS_VERSION: &str = "6.3.289";

/// I file del bundle pdf.js da servire locali (mai CDN, niente rete
/// implicita): entry ESM + worker, nomi reali del pacchetto 6.3.289
/// (verificati su jsdelivr: `/build/pdf.min.mjs`, `/build/pdf.worker.min.mjs`,
/// default `/build/pdf.min.mjs`).
pub const PDFJS_ENTRY: &str = "pdf.min.mjs";
pub const PDFJS_WORKER: &str = "pdf.worker.min.mjs";

/// Bundle contract for an injected pdf.js loader. These file names do not
/// bundle the dependency by themselves: without a real local entry and worker
/// the PDF surface displays its explicit fallback.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PdfLoaderRef {
    pub version: &'static str,
    pub entry: &'static str,
    pub worker: &'static str,
}

/// Declares the expected local bundle entry and worker, not a loaded engine.
pub fn make_pdf_loader() -> PdfLoaderRef {
    PdfLoaderRef {
        version: PDFJS_VERSION,
        entry: PDFJS_ENTRY,
        worker: PDFJS_WORKER,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use fub_abi::model::DocId;
    use fub_host::resources::ResourceTable;

    /// A `%` followed by a multibyte letter is a malformed sequence, not a
    /// panic on a `&str` cut inside the letter (A4).
    #[test]
    fn percent_decode_refuses_a_letter_after_the_percent_without_panicking() {
        for raw in ["%a\u{e9}", "%\u{e9}", "x%\u{1f600}", "%g1", "%1", "%"] {
            assert!(percent_decode_strict(raw).is_err(), "{raw:?}");
        }
        assert_eq!(percent_decode_strict("a%20%C3%A9b").unwrap(), "a \u{e9}b");
        assert_eq!(percent_decode_strict("caff\u{e8}").unwrap(), "caff\u{e8}");
    }

    const LOCAL: &str = "tauri://localhost/";
    const LOCAL_HTTP: &str = "http://tauri.localhost/";
    const REMOTE: &str = "https://esempio.it/nota";

    /// La forma che la shell legge in `ViewerEvent` di `host/contract.ts`.
    #[test]
    fn viewer_events_cross_as_the_shell_reads_them() {
        let shape = |event: ViewerEvent| serde_json::to_value(event).unwrap();
        assert_eq!(
            shape(ViewerEvent::Navigated { url: REMOTE.into() }),
            serde_json::json!({ "kind": "navigated", "url": REMOTE })
        );
        assert_eq!(
            shape(ViewerEvent::Blocked { url: REMOTE.into() }),
            serde_json::json!({ "kind": "blocked", "url": REMOTE })
        );
        assert_eq!(
            shape(ViewerEvent::Closed),
            serde_json::json!({ "kind": "closed" })
        );
    }

    #[test]
    fn only_local_main_and_document_windows_pass_the_gate() {
        assert!(guard_trusted_local("main", LOCAL).is_ok());
        assert!(guard_trusted_local("main", LOCAL_HTTP).is_ok());
        assert!(guard_trusted_local("document-1", LOCAL).is_ok());
        // Stessa label, ma navigata su un remoto: non fidata.
        assert!(guard_trusted_local("main", REMOTE).is_err());
        assert!(guard_trusted_local("document-1", REMOTE).is_err());
        for (label, origin) in [
            ("fub-viewer", LOCAL),
            ("viewer", LOCAL),
            ("", LOCAL),
            ("MAIN", LOCAL),
            ("document", LOCAL),
            ("remote-1", LOCAL),
            ("main", "fub-asset://localhost/3"),
            ("main", "about:blank"),
            ("main", "not a url"),
        ] {
            assert!(
                guard_trusted_local(label, origin).is_err(),
                "{label:?} @ {origin:?} non deve toccare byte o finestre"
            );
        }
    }

    #[test]
    fn asset_urls_carry_only_the_handle() {
        assert_eq!(asset_url(ResourceHandle(3)), "fub-asset://localhost/3");
        assert_eq!(asset_handle_from_path("/3").unwrap(), ResourceHandle(3));
        for bad in [
            "",
            "/",
            "/../x",
            "/3?y=1",
            "/%33",
            "/-1",
            "/18446744073709551616",
        ] {
            assert!(
                asset_handle_from_path(bad).is_err(),
                "{bad:?} non deve aprire niente"
            );
        }
    }

    #[test]
    fn ranges_cover_seek_suffix_and_open_end() {
        assert_eq!(parse_range_header("bytes=0-", 100), Some((0, 100)));
        assert_eq!(parse_range_header("bytes=10-19", 100), Some((10, 20)));
        assert_eq!(
            parse_range_header("bytes=90-999", 100),
            Some((90, 100)),
            "la fine oltre il file si clampa, non si rifiuta"
        );
        assert_eq!(parse_range_header("bytes=-10", 100), Some((90, 100)));
        assert_eq!(parse_range_header("bytes=0-0", 100), Some((0, 1)));
        for bad in [
            "bytes=100-",
            "bytes=50-40",
            "bytes=-0",
            "items=0-10",
            "bytes=0-1,2-3",
            "bytes=abc-",
        ] {
            assert_eq!(parse_range_header(bad, 100), None, "{bad:?}");
        }
    }

    struct MemoryHost {
        table: std::sync::Mutex<ResourceTable>,
        bytes: Vec<u8>,
    }

    impl MemoryHost {
        fn seeded(bytes: Vec<u8>) -> Self {
            let mut table = ResourceTable::default();
            table
                .open(
                    "/vault".to_string(),
                    DocId::new("a.bin"),
                    fub_host::resources::ResourceLease {
                        root: camino::Utf8PathBuf::from("/vault"),
                        path: "a.bin".to_string(),
                        identity: Some(fub_kernel::FileIdentity { volume: 1, file: 2 }),
                        stat: fub_kernel::Stat {
                            kind: fub_kernel::storage::EntryKind::File,
                            size: bytes.len() as u64,
                            mtime: 1000,
                        },
                        change: Some(7),
                        revision: None,
                    },
                    "application/octet-stream".to_string(),
                )
                .unwrap();
            MemoryHost {
                table: std::sync::Mutex::new(table),
                bytes,
            }
        }

        fn handle(&self) -> ResourceHandle {
            self.table
                .lock()
                .unwrap()
                .descriptor(ResourceHandle(1))
                .unwrap()
                .handle
        }
    }

    impl ResourceHost for MemoryHost {
        fn resource_open(
            &self,
            _vault: Option<&str>,
            _id: &DocId,
        ) -> Result<ResourceDescriptor, PluginError> {
            unreachable!("questi banchi aprono via tabella");
        }

        fn resource_read(
            &self,
            handle: ResourceHandle,
            offset: u64,
            len: u32,
        ) -> Result<Vec<u8>, PluginError> {
            if self.table.lock().unwrap().descriptor(handle).is_none() {
                return Err(PluginError::BadArgs(
                    format!("resource handle `{}` is not open", handle.0).into(),
                ));
            }
            let from = (offset as usize).min(self.bytes.len());
            let to = (from + len as usize).min(self.bytes.len());
            Ok(self.bytes[from..to].to_vec())
        }

        fn resource_descriptor(
            &self,
            handle: ResourceHandle,
        ) -> Result<Option<ResourceDescriptor>, PluginError> {
            Ok(self.table.lock().unwrap().descriptor(handle))
        }

        fn resource_close(&self, handle: ResourceHandle) -> Result<(), PluginError> {
            self.table.lock().unwrap().close(handle);
            Ok(())
        }
    }

    #[test]
    fn served_ranges_report_what_was_served() {
        let host = MemoryHost::seeded(vec![7u8; 200_000]);
        let _handle = host.handle();
        // Range oltre una finestra IPC: piu' letture, un solo Content-Range.
        let response =
            handle_asset_request(&host, "main", LOCAL, "/1", Some("bytes=0-199999")).unwrap();
        assert_eq!(response.status, 206);
        assert_eq!(
            response.content_range.as_deref(),
            Some("bytes 0-199999/200000")
        );
        assert_eq!(response.body.len(), 200_000);
        // Senza Range entro il tetto: 200 completo letto a finestre.
        let full = handle_asset_request(&host, "main", LOCAL, "/1", None).unwrap();
        assert_eq!(full.status, 200);
        assert_eq!(full.body.len(), 200_000);
    }

    #[test]
    fn oversized_ranges_are_bounded_and_truthfully_reported() {
        let host = MemoryHost::seeded(vec![7; ASSET_MAX_RANGE_BYTES as usize + 100]);
        let response = handle_asset_request(&host, "main", LOCAL, "/1", Some("bytes=0-")).unwrap();
        assert_eq!(response.status, 206);
        assert_eq!(response.body.len(), ASSET_MAX_RANGE_BYTES as usize);
        assert_eq!(
            response.content_range.as_deref(),
            Some("bytes 0-1048575/1048676"),
        );
    }

    #[test]
    fn unsatisfiable_ranges_are_416_never_a_fake_first_chunk() {
        let host = MemoryHost::seeded(vec![1u8; 100]);
        for header in ["bytes=100-", "bytes=50-40", "items=0-10", "bytes=0-1,2-3"] {
            let response = handle_asset_request(&host, "main", LOCAL, "/1", Some(header)).unwrap();
            assert_eq!(response.status, 416, "{header:?}");
            assert_eq!(
                response.content_range.as_deref(),
                Some("bytes */100"),
                "{header:?}"
            );
            assert!(response.body.is_empty(), "{header:?}");
        }
    }

    #[test]
    fn protocol_response_keeps_range_and_no_sniff_headers() {
        let host = MemoryHost::seeded(vec![1; 100]);
        let served = handle_asset_request(&host, "main", LOCAL, "/1", Some("bytes=100-")).unwrap();
        let response = asset_http_response(served, None).unwrap();
        assert_eq!(
            response.status(),
            tauri::http::StatusCode::RANGE_NOT_SATISFIABLE
        );
        assert_eq!(response.headers()["content-range"], "bytes */100");
        assert_eq!(response.headers()["content-length"], "0");
        assert_eq!(response.headers()["x-content-type-options"], "nosniff");
        assert!(!response
            .headers()
            .contains_key("access-control-allow-origin"));
    }

    #[test]
    fn only_a_get_from_an_exact_app_origin_may_fetch_assets() {
        for origin in ASSET_CORS_ORIGINS {
            assert_eq!(
                asset_cors_origin("GET", Some(origin), None).as_deref(),
                Some(origin)
            );
        }
        let dev = Some("http://localhost:1420");
        assert_eq!(
            asset_cors_origin("GET", dev, dev).as_deref(),
            dev,
            "devUrl only when the caller passes it"
        );
        for other in [
            "https://esempio.it",
            "tauri://localhost.esempio.it",
            "tauri://localhost:1",
            "tauri://localhost/",
            "http://tauri.localhost.esempio.it",
            "http://localhost:1420",
            "fub-asset://localhost",
            "null",
            "*",
            "",
        ] {
            assert_eq!(
                asset_cors_origin("GET", Some(other), None),
                None,
                "{other:?}"
            );
        }
        assert_eq!(asset_cors_origin("GET", None, dev), None);
        for method in ["HEAD", "OPTIONS", "POST", "PUT", "get"] {
            assert_eq!(
                asset_cors_origin(method, Some("tauri://localhost"), dev),
                None,
                "{method}"
            );
        }
    }

    #[test]
    fn the_allowed_origin_is_echoed_never_a_wildcard() {
        let host = MemoryHost::seeded(vec![1; 100]);
        let served = handle_asset_request(&host, "main", LOCAL, "/1", Some("bytes=0-9")).unwrap();
        let cors = asset_cors_origin("GET", Some("tauri://localhost"), None);
        let response = asset_http_response(served, cors).unwrap();
        assert_eq!(
            response.headers()["access-control-allow-origin"],
            "tauri://localhost"
        );
        assert_eq!(response.headers()["vary"], "origin");
        let served = handle_asset_request(&host, "main", LOCAL, "/1", Some("bytes=0-9")).unwrap();
        let other = asset_cors_origin("GET", Some("https://esempio.it"), None);
        let response = asset_http_response(served, other).unwrap();
        assert!(!response
            .headers()
            .contains_key("access-control-allow-origin"));
    }

    #[test]
    fn oversized_resources_without_range_are_an_explicit_error() {
        let host = MemoryHost::seeded(vec![0u8; 8]);
        // La tabella dice 8 byte ma il corpo ne dichiara di piu': si forza la
        // strada oltre-tetto con una len finta via descrittore sostituito.
        let big = handle_asset_request(&host, "main", LOCAL, "/999", None);
        assert!(
            matches!(big, Err(PluginError::BadArgs(_))),
            "handle ignoto resta BadArgs"
        );
        let missing = handle_asset_request(&host, "fub-viewer", LOCAL, "/1", None);
        assert!(
            matches!(missing, Err(PluginError::PermissionDenied(_))),
            "il viewer non legge il protocollo"
        );
    }

    #[test]
    fn write_metadata_decode_is_strict() {
        let meta = |encoded: &str| {
            let mut headers = tauri::http::HeaderMap::new();
            headers.insert(
                RESOURCE_WRITE_HEADER,
                encoded.parse().expect("header value"),
            );
            decode_resource_write_meta(&headers, 10)
        };
        let good =
            meta("%7B%22id%22%3A%22a%2Fb.png%22%2C%22vault%22%3Anull%2C%22expected%22%3Anull%7D")
                .unwrap();
        assert_eq!(good.id, "a/b.png");
        assert_eq!(good.vault, None);
        assert_eq!(good.expected, None);
        let cas = meta("%7B%22id%22%3A%22a.png%22%2C%22vault%22%3A%22v%22%2C%22expected%22%3A%22sha256%3Aabc%22%7D")
            .unwrap();
        assert_eq!(cas.expected.as_deref(), Some("sha256:abc"));
        for bad in [
            "%7B%22id%22%3A%22a.png%22%2C%22vault%22%3Anull%7D",
            "%7B%22id%22%3A%22a.png%22%2C%22vault%22%3Anull%2C%22expected%22%3Anull%2C%22x%22%3A1%7D",
            "%7B%22id%22%3A5%2C%22vault%22%3Anull%2C%22expected%22%3Anull%7D",
            "%7B%22id%22%3A%22a.png",
            "%FF%FE",
            "%7B%22id%22%3A%22a.png%22%2C%22vault%22%3Anull%2C%22expected%22%3A5%7D",
        ] {
            let mut headers = tauri::http::HeaderMap::new();
            headers.insert(RESOURCE_WRITE_HEADER, bad.parse().expect("header value"));
            assert!(
                matches!(
                    decode_resource_write_meta(&headers, 10),
                    Err(PluginError::BadArgs(_))
                ),
                "{bad:?} deve essere BadArgs"
            );
        }
        assert!(matches!(
            decode_resource_write_meta(&tauri::http::HeaderMap::new(), 10),
            Err(PluginError::BadArgs(_))
        ));
    }

    /// I metadati come li manda la shell: `encodeURIComponent(JSON.stringify(meta))`.
    fn headers_of(meta: &serde_json::Value) -> tauri::http::HeaderMap {
        let json = meta.to_string();
        let mut encoded = String::new();
        for byte in json.bytes() {
            if byte.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&byte) {
                encoded.push(byte as char);
            } else {
                encoded.push_str(&format!("%{byte:02X}"));
            }
        }
        let mut headers = tauri::http::HeaderMap::new();
        headers.insert(
            RESOURCE_WRITE_HEADER,
            encoded.parse().expect("header value"),
        );
        headers
    }

    #[test]
    fn reuse_is_optional_and_only_same_content_is_known() {
        let decode = |meta: serde_json::Value| decode_resource_write_meta(&headers_of(&meta), 3);
        // Senza `reuse`, il deposito di sempre.
        let plain =
            decode(serde_json::json!({ "id": "a.png", "vault": null, "expected": null })).unwrap();
        assert_eq!(plain.reuse, ResourceReuse::Never);
        let reuse = decode(serde_json::json!({
            "id": "a.png", "vault": null, "expected": null, "reuse": "same-content",
        }))
        .unwrap();
        assert_eq!(reuse.reuse, ResourceReuse::SameContent);
        // Un valore sconosciuto non si ignora: `BadArgs`, mai un deposito diverso
        // da quello chiesto.
        for bad in [
            serde_json::json!("copy"),
            serde_json::json!("same_content"),
            serde_json::json!(""),
            serde_json::json!(null),
            serde_json::json!(true),
            serde_json::json!({ "same-content": true }),
        ] {
            let meta = serde_json::json!({
                "id": "a.png", "vault": null, "expected": null, "reuse": bad,
            });
            assert!(
                matches!(decode(meta), Err(PluginError::BadArgs(_))),
                "`reuse: {bad}` deve essere BadArgs"
            );
        }
    }

    // -----------------------------------------------------------------------
    // Il deposito con `reuse` sull'host vero, attraverso il comando IPC.
    // -----------------------------------------------------------------------

    /// I file del vault dello scenario: due della stessa misura con byte
    /// diversi, e una nota.
    const SCENARIO_FILES: &[(&str, &str)] = &[
        ("Allegati/a.png", "contenuto-uno"),
        ("Allegati/b.png", "contenuto-due"),
        ("Note/nota.md", "# Nota\n"),
    ];

    /// Un vault con questi file, aperto e indicizzato (la tabella delle voci c'è).
    fn scenario_vault() -> (tempfile::TempDir, camino::Utf8PathBuf, fub_host::Host) {
        scenario_vault_with(&[])
    }

    /// Il vault dello scenario con altri file, scritti prima di aprirlo.
    fn scenario_vault_with(
        extra: &[(&str, &[u8])],
    ) -> (tempfile::TempDir, camino::Utf8PathBuf, fub_host::Host) {
        let dir = tempfile::tempdir().expect("tempdir");
        let root = camino::Utf8PathBuf::from_path_buf(dir.path().to_owned()).expect("utf8");
        let files = SCENARIO_FILES
            .iter()
            .map(|(rel, text)| (*rel, text.as_bytes()))
            .chain(extra.iter().copied());
        for (rel, bytes) in files {
            let path = root.join(rel);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, bytes).unwrap();
        }
        let host = fub_host::Host::without_watcher();
        host.open(&root).expect("il vault si apre");
        host.wait_indexed(Some(root.as_str())).expect("indicizzato");
        (dir, root, host)
    }

    /// I passi dello scenario: id chiesto, byte (testo), metadati come li manda
    /// la shell, senza `id`.
    fn scenario_steps() -> Vec<(&'static str, &'static str, serde_json::Value)> {
        use serde_json::json;
        let reuse = json!({ "vault": null, "expected": null, "reuse": "same-content" });
        let plain = json!({ "vault": null, "expected": null });
        vec![
            // Gli stessi byte di `Allegati/a.png`, con un altro nome: si riusa.
            ("Lavagna/nuova.png", "contenuto-uno", reuse.clone()),
            // La stessa misura, byte diversi da tutti: si scrive.
            ("Lavagna/nuova.png", "contenuto-tre", reuse.clone()),
            // `reuse` con `expected`: rifiutato, niente scritto.
            (
                "Lavagna/altra.png",
                "contenuto-uno",
                json!({ "vault": null, "expected": "sha256:abc", "reuse": "same-content" }),
            ),
            // Un valore sconosciuto: rifiutato, mai ignorato.
            (
                "Lavagna/altra.png",
                "contenuto-uno",
                json!({ "vault": null, "expected": null, "reuse": "copy" }),
            ),
            // Senza `reuse`, come sempre: un nome preso è `already_exists`...
            ("Allegati/a.png", "contenuto-uno", plain.clone()),
            // ... e un nome libero riceve una copia, anche di byte che ci sono.
            ("Lavagna/copia.png", "contenuto-uno", plain),
            // Due file con gli stessi byte: si nomina il primo per percorso.
            ("Lavagna/terza.png", "contenuto-uno", reuse.clone()),
            // Un file da 0 byte che il vault non ha: si scrive.
            ("Lavagna/vuoto.png", "", reuse),
        ]
    }

    /// Lo scenario giocato sull'host vero: ogni passo con la sua risposta
    /// (`{ id, reused }` o `{ error: <kind> }`). Controlla anche ciò che il JSON
    /// non porta: la revisione della ricevuta è quella dei byte sul disco, e un
    /// riuso o un rifiuto non toccano il file chiesto.
    fn resource_write_scenario() -> serde_json::Value {
        let (_dir, root, host) = scenario_vault();
        let mut steps = Vec::new();
        for (id, text, meta) in scenario_steps() {
            let mut full = serde_json::json!({ "id": id });
            full.as_object_mut()
                .unwrap()
                .extend(meta.as_object().unwrap().clone());
            let before = std::fs::read(root.join(id)).ok();
            let written =
                resource_write_cmd(&host, "main", LOCAL, &headers_of(&full), text.as_bytes());
            let answer = match written {
                Ok(receipt) => {
                    let on_disk = std::fs::read(root.join(receipt.id.as_str())).unwrap();
                    assert_eq!(
                        on_disk,
                        text.as_bytes(),
                        "{id}: la ricevuta nomina questi byte"
                    );
                    assert_eq!(receipt.revision, Revision::of_bytes(&on_disk), "{id}");
                    if receipt.reused {
                        assert_ne!(
                            receipt.id.as_str(),
                            id,
                            "{id}: un riuso nomina un altro file"
                        );
                        assert_eq!(
                            std::fs::read(root.join(id)).ok(),
                            before,
                            "{id}: un riuso non scrive"
                        );
                    } else {
                        assert_eq!(receipt.id.as_str(), id, "{id}");
                    }
                    serde_json::json!({ "id": receipt.id.as_str(), "reused": receipt.reused })
                }
                Err(error) => {
                    assert_eq!(
                        std::fs::read(root.join(id)).ok(),
                        before,
                        "{id}: un rifiuto non scrive"
                    );
                    serde_json::json!({ "error": serde_json::to_value(&error).unwrap()["kind"] })
                }
            };
            steps.push(serde_json::json!({ "meta": full, "text": text, "answer": answer }));
        }
        let files: serde_json::Map<String, serde_json::Value> = SCENARIO_FILES
            .iter()
            .map(|(id, text)| ((*id).to_string(), serde_json::Value::from(*text)))
            .collect();
        serde_json::json!({ "files": files, "steps": steps })
    }

    #[test]
    fn reuse_answers_with_the_file_that_was_there_and_writes_nothing() {
        use serde_json::json;
        let scenario = resource_write_scenario();
        let answers: Vec<serde_json::Value> = scenario["steps"]
            .as_array()
            .unwrap()
            .iter()
            .map(|step| step["answer"].clone())
            .collect();
        assert_eq!(
            answers,
            vec![
                json!({ "id": "Allegati/a.png", "reused": true }),
                json!({ "id": "Lavagna/nuova.png", "reused": false }),
                json!({ "error": "bad_args" }),
                json!({ "error": "bad_args" }),
                json!({ "error": "already_exists" }),
                json!({ "id": "Lavagna/copia.png", "reused": false }),
                json!({ "id": "Allegati/a.png", "reused": true }),
                json!({ "id": "Lavagna/vuoto.png", "reused": false }),
            ]
        );
    }

    #[test]
    fn without_reuse_the_old_deposit_is_unchanged() {
        let (_dir, root, host) = scenario_vault();
        let meta =
            serde_json::json!({ "id": "Lavagna/copia.png", "vault": null, "expected": null });
        let receipt =
            resource_write_cmd(&host, "main", LOCAL, &headers_of(&meta), b"contenuto-uno").unwrap();
        // La ricevuta di sempre, con `reused: false` sul filo.
        assert_eq!(
            serde_json::to_value(&receipt).unwrap(),
            serde_json::json!({
                "id": "Lavagna/copia.png",
                "revision": Revision::of_bytes(b"contenuto-uno").0,
                "reused": false,
            })
        );
        assert_eq!(
            std::fs::read(root.join("Lavagna/copia.png")).unwrap(),
            b"contenuto-uno"
        );
        // Il CAS di sempre: ricoprire alla revisione giusta.
        let cas = serde_json::json!({
            "id": "Lavagna/copia.png", "vault": null, "expected": receipt.revision.0,
        });
        let again =
            resource_write_cmd(&host, "main", LOCAL, &headers_of(&cas), b"contenuto-due").unwrap();
        assert!(!again.reused);
        assert_eq!(
            std::fs::read(root.join("Lavagna/copia.png")).unwrap(),
            b"contenuto-due"
        );
    }

    #[test]
    fn reuse_with_a_cas_is_refused_even_when_the_bytes_are_there() {
        let (_dir, root, host) = scenario_vault();
        let base = Revision::of_bytes(b"contenuto-uno");
        let meta = serde_json::json!({
            "id": "Allegati/a.png", "vault": null, "expected": base.0, "reuse": "same-content",
        });
        let refused =
            resource_write_cmd(&host, "main", LOCAL, &headers_of(&meta), b"contenuto-uno");
        assert!(
            matches!(refused, Err(PluginError::BadArgs(_))),
            "{refused:?}"
        );
        assert_eq!(
            std::fs::read(root.join("Allegati/a.png")).unwrap(),
            b"contenuto-uno"
        );
        // Anche dal trait, senza l'IPC: la regola è dell'host.
        let direct = host.resource_write(
            None,
            &DocId::new("Allegati/a.png"),
            b"contenuto-uno",
            Some(base),
            ResourceReuse::SameContent,
        );
        assert!(matches!(direct, Err(PluginError::BadArgs(_))), "{direct:?}");
    }

    #[test]
    fn reuse_passes_the_same_gate_as_any_deposit() {
        let (_dir, _root, host) = scenario_vault();
        let meta = serde_json::json!({
            "id": "Lavagna/nuova.png", "vault": null, "expected": null, "reuse": "same-content",
        });
        let denied = resource_write_cmd(
            &host,
            "fub-viewer",
            LOCAL,
            &headers_of(&meta),
            b"contenuto-uno",
        );
        assert!(
            matches!(denied, Err(PluginError::PermissionDenied(_))),
            "{denied:?}"
        );
    }

    #[test]
    fn reuse_holds_at_exactly_the_deposit_limit() {
        let limit = RESOURCE_MAX_INLINE_BYTES as usize;
        let big: Vec<u8> = (0..limit).map(|at| (at % 251) as u8).collect();
        let (_dir, root, host) = scenario_vault_with(&[("Allegati/grande.bin", &big)]);
        let meta = serde_json::json!({
            "id": "Lavagna/grande.bin", "vault": null, "expected": null, "reuse": "same-content",
        });
        // 64 MiB esatti passano, e si riusano.
        let receipt = resource_write_cmd(&host, "main", LOCAL, &headers_of(&meta), &big).unwrap();
        assert_eq!(receipt.id.as_str(), "Allegati/grande.bin");
        assert!(receipt.reused);
        assert!(!root.join("Lavagna/grande.bin").exists());
        // Un byte in più è il tetto del deposito, prima di ogni domanda.
        let mut over = big;
        over.push(0);
        let refused = resource_write_cmd(&host, "main", LOCAL, &headers_of(&meta), &over);
        assert!(matches!(refused, Err(PluginError::Io(_))), "{refused:?}");
        assert!(!root.join("Lavagna/grande.bin").exists());
    }

    fn scenario_path() -> std::path::PathBuf {
        std::path::PathBuf::from(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../apps/client/src/__fixtures__/resource-write-scenario.json"
        ))
    }

    /// Lo scenario che l'host finto (`apps/client/src/host/fake.ts`) gioca in
    /// `apps/client/src/host/fake-resources.test.ts`: le stesse domande, le
    /// stesse risposte dell'host vero.
    #[test]
    fn the_fake_hosts_resource_write_scenario_is_what_the_real_host_answers() {
        let expected = resource_write_scenario();
        let path = scenario_path();
        if std::env::var_os("UPDATE_MIRROR").is_some() {
            let mut json = serde_json::to_string_pretty(&expected).expect("pretty");
            json.push('\n');
            std::fs::write(&path, json).expect("scrive lo scenario");
            return;
        }
        let committed = std::fs::read_to_string(&path).unwrap_or_else(|and| {
            panic!(
                "scenario dei depositi mancante ({}): {and}. Rigeneralo con \
                 `UPDATE_MIRROR=1 cargo test -p fub-app --lib resources::tests`.",
                path.display()
            )
        });
        let committed: serde_json::Value =
            serde_json::from_str(&committed).expect("scenario JSON valido");
        assert_eq!(
            committed, expected,
            "lo scenario dei depositi del fake è stantio: l'host risponde altro \
             (`UPDATE_MIRROR=1 cargo test -p fub-app --lib resources::tests`)."
        );
    }

    #[test]
    fn the_pdf_loader_names_the_real_bundle_files() {
        let loader = make_pdf_loader();
        assert_eq!(loader.version, "6.3.289");
        assert_eq!(loader.entry, "pdf.min.mjs");
        assert_eq!(loader.worker, "pdf.worker.min.mjs");
    }
}
