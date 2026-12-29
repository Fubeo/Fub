//! Comandi IPC del pacchetto dei documenti (ADR 0255): i byte `.docx` che il
//! worker del motore dei documenti legge e scrive, con i controlli dell'host.

use super::*;
use fub_abi::text::{Arg, Text};

use fub_host::document_package::{
    is_wire_revision, DocumentPackageError, DocumentWriteHeader, PackageFailure,
    DOCUMENT_WRITE_HEADER, DRAFT_PACKAGE_MAX_BYTES, PACKAGE_MAX_BYTES, RENDITION_INPUT_MAX_BYTES,
};

/// Quanti byte di intestazione si accettano: un id, un vault, una revisione e
/// una chiave stanno larghi in 16 KiB, come i metadati di `resource_write`.
const DOCUMENT_WRITE_HEADER_MAX_BYTES: usize = 16 * 1024;

/// **I byte del pacchetto** di un documento di videoscrittura, come corpo
/// binario: un `.docx` così com'è, un `.odt`, un `.rtf` o un `.doc` convertiti
/// in memoria. `base` è la revisione che `read_document` con `prefer:
/// "package"` ha dato insieme ai metadati: se il file è cambiato nel
/// frattempo la risposta è `conflict` con la revisione nuova, mai i byte di
/// un altro file sotto i metadati di prima.
#[tauri::command]
pub(crate) async fn read_document_package(
    app: AppHandle,
    id: String,
    vault: Option<String>,
    base: String,
) -> Result<tauri::ipc::Response, PackageFailure> {
    let (id, base) = asked(&app, vault.as_deref(), || {
        Ok((doc_id(&id)?, revision_of(&base)?))
    })?;
    off_main(app, move |host| {
        host.read_document_package(vault.as_deref(), &id, &base)
            .map(tauri::ipc::Response::new)
            .map_err(|failure| localized(host, vault.as_deref(), failure))
    })
    .await
}

/// **Scrive il pacchetto** di un documento: il corpo sono i byte `.docx`
/// (`InvokeBody::Raw`), i parametri stanno nell'intestazione
/// `x-fub-document-write` (JSON con percent-encoding, come `resource_write`).
/// Il tetto si controlla prima della copia del corpo, l'intestazione prima di
/// ogni I/O. Dà la revisione dei byte sul disco.
#[tauri::command]
pub(crate) async fn write_document_package(
    app: AppHandle,
    request: tauri::ipc::Request<'_>,
) -> Result<String, PackageFailure> {
    let (header, id, bytes) = asked(&app, None, || {
        let header = document_write_header(request.headers())?;
        let id = doc_id(&header.id)?;
        let bytes = crate::resources::resource_write_body(&request)?;
        if bytes.len() > PACKAGE_MAX_BYTES as usize {
            return Err(DocumentPackageError::TooLarge {
                limit: PACKAGE_MAX_BYTES,
            }
            .into());
        }
        Ok((header, id, bytes.to_vec()))
    })?;
    off_main(app, move |host| {
        let vault = header.vault.as_deref();
        host.write_document_package(vault, &id, &header, &bytes)
            .map(|revision| revision.0)
            .map_err(|failure| localized(host, vault, failure))
    })
    .await
}

/// **Scrive la bozza del pacchetto** di un documento (il buffer di crash
/// dell'editor dei documenti): il corpo sono i byte `.docx`, i parametri
/// (`id`, `base`, `vault`) nella stessa intestazione della scrittura, con
/// `create: false`; `open` non serve. Senza il turno di scrittura, come
/// `save_draft`: la bozza copre proprio il tempo di un salvataggio lento.
/// Oltre il tetto delle bozze è `too_large`, e la bozza di prima resta.
#[tauri::command]
pub(crate) async fn save_document_draft(
    app: AppHandle,
    request: tauri::ipc::Request<'_>,
) -> Result<(), PackageFailure> {
    let (header, id, base, bytes) = asked(&app, None, || {
        let header = document_write_header(request.headers())?;
        if header.create {
            return Err(PluginError::BadArgs(Text::message(
                "host.document.write_header_shape",
                vec![Arg::text("header", DOCUMENT_WRITE_HEADER)],
            ))
            .into());
        }
        let id = doc_id(&header.id)?;
        let base = revision_of(&header.base)?;
        let bytes = crate::resources::resource_write_body(&request)?;
        if bytes.len() > DRAFT_PACKAGE_MAX_BYTES as usize {
            return Err(DocumentPackageError::TooLarge {
                limit: DRAFT_PACKAGE_MAX_BYTES,
            }
            .into());
        }
        Ok((header, id, base, bytes.to_vec()))
    })?;
    off_main(app, move |host| {
        let vault = header.vault.as_deref();
        host.save_document_draft(vault, &id, &base, &bytes)
            .map_err(|failure| localized(host, vault, failure))
    })
    .await
}

/// **L'ultima bozza del pacchetto** di un documento, come corpo binario: una
/// riga JSON `{"base":"…","at":"…"}` (la revisione da cui il lavoro è
/// partito e i millisecondi della bozza, `u64` come stringhe), un `\n`, e i
/// byte `.docx`. Nessuna bozza è un corpo vuoto. Una bozza dell'editor di
/// prima arriva convertita; una che non si legge si sposta a parte, mai
/// cancellata (`unreadable_package`).
#[tauri::command]
pub(crate) async fn read_document_draft_package(
    app: AppHandle,
    id: String,
    vault: Option<String>,
) -> Result<tauri::ipc::Response, PackageFailure> {
    let id = asked(&app, vault.as_deref(), || Ok(doc_id(&id)?))?;
    off_main(app, move |host| {
        host.read_document_draft_package(vault.as_deref(), &id)
            .map(|draft| tauri::ipc::Response::new(draft.map(draft_frame).unwrap_or_default()))
            .map_err(|failure| localized(host, vault.as_deref(), failure))
    })
    .await
}

/// Il corpo di [`read_document_draft_package`]: la riga dei metadati, poi i
/// byte. Il JSON compatto non ha a capo, quindi il primo `\n` divide.
fn draft_frame(draft: fub_host::DraftPackage) -> Vec<u8> {
    let head = serde_json::json!({ "base": draft.base.0, "at": draft.at.to_string() }).to_string();
    let mut frame = Vec::with_capacity(head.len() + 1 + draft.bytes.len());
    frame.extend_from_slice(head.as_bytes());
    frame.push(b'\n');
    frame.extend_from_slice(&draft.bytes);
    frame
}

/// L'intestazione della scrittura: presente, entro il tetto, percent-encoding
/// UTF-8 valido, e la forma di [`DocumentWriteHeader`] (campi sconosciuti,
/// `id` vuoto o `base` che non è una revisione rifiutati). Ogni scarto è `BadArgs`.
fn document_write_header(
    headers: &tauri::http::HeaderMap,
) -> Result<DocumentWriteHeader, PluginError> {
    let bad = |key: &str, mut args: Vec<Arg>| {
        args.insert(0, Arg::text("header", DOCUMENT_WRITE_HEADER));
        PluginError::BadArgs(Text::message(key, args))
    };
    let raw = headers
        .get(DOCUMENT_WRITE_HEADER)
        .and_then(|value| value.to_str().ok())
        .ok_or_else(|| bad("host.document.write_header_missing", vec![]))?;
    if raw.len() > DOCUMENT_WRITE_HEADER_MAX_BYTES {
        let max = i64::try_from(DOCUMENT_WRITE_HEADER_MAX_BYTES).unwrap_or(i64::MAX);
        return Err(bad(
            "host.document.write_header_too_long",
            vec![Arg::int("max", max)],
        ));
    }
    let json = crate::resources::percent_decode_strict(raw)
        .map_err(|_| bad("host.document.write_header_encoding", vec![]))?;
    DocumentWriteHeader::parse_json(&json)
        .map_err(|_| bad("host.document.write_header_shape", vec![]))
}

/// Una revisione dal filo, com'è uscita dall'host ([`is_wire_revision`]).
fn revision_of(raw: &str) -> Result<Revision, PluginError> {
    if !is_wire_revision(raw) {
        return Err(PluginError::BadArgs(Text::message(
            "host.document.bad_revision",
            vec![Arg::text("value", raw)],
        )));
    }
    Ok(Revision::new(raw))
}

/// **Un carattere installato nel sistema**, per una famiglia che un documento
/// usa e che il motore del client non ha: i byte del file della famiglia
/// `family` nello stile chiesto come corpo binario, vuoto quando il sistema
/// non l'ha (o non ha quello stile). Si cerca per nome nelle cartelle dei
/// caratteri del sistema e dell'utente, mai per percorso, e senza vault: un
/// nome vuoto, con caratteri di controllo o di più di 128 caratteri è
/// `BadArgs`. La prima richiesta costruisce il catalogo dei caratteri.
#[tauri::command]
pub(crate) async fn read_document_font(
    app: AppHandle,
    family: String,
    bold: bool,
    italic: bool,
) -> Result<tauri::ipc::Response, PluginError> {
    off_main(app, move |host| {
        host.read_document_font(&family, bold, italic)
            .map(|bytes| tauri::ipc::Response::new(bytes.unwrap_or_default()))
            .map_err(|error| host.localized_error(None, error))
    })
    .await
}

/// **La resa in PNG** di un'immagine di un documento che la WebView non
/// decodifica (un TIFF, un EMF o un WMF): il corpo sono i byte dell'immagine
/// (`InvokeBody::Raw`), che il client ha già letto dal pacchetto; la risposta
/// è il PNG come corpo binario, vuoto quando non c'è resa. Oltre il tetto
/// d'ingresso è `BadArgs`, controllato prima della copia del corpo.
#[tauri::command]
pub(crate) async fn read_document_rendition(
    app: AppHandle,
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, PluginError> {
    let bytes = rendition_body(&request);
    let bytes = for_the_shell(&app.state::<Host>(), None, bytes)?;
    off_main(app, move |host| {
        Ok(tauri::ipc::Response::new(
            host.read_document_rendition(&bytes).unwrap_or_default(),
        ))
    })
    .await
}

/// I byte dell'immagine di [`read_document_rendition`], entro il tetto.
fn rendition_body(request: &tauri::ipc::Request<'_>) -> Result<Vec<u8>, PluginError> {
    let bytes = crate::resources::resource_write_body(request)?;
    if bytes.len() > RENDITION_INPUT_MAX_BYTES {
        return Err(PluginError::BadArgs(Text::message(
            "host.document.rendition_too_large",
            vec![Arg::int("max", RENDITION_INPUT_MAX_BYTES as i64)],
        )));
    }
    Ok(bytes.to_vec())
}

/// Ciò che un comando legge dalla richiesta prima di ogni I/O: anche un rifiuto
/// di qui esce nella lingua di chi guarda. La shell mostra solo una frase, e un
/// messaggio ancora con la sua chiave lo sostituirebbe con uno generico.
fn asked<T>(
    app: &AppHandle,
    vault: Option<&str>,
    read: impl FnOnce() -> Result<T, PackageFailure>,
) -> Result<T, PackageFailure> {
    read().map_err(|failure| localized(&app.state::<Host>(), vault, failure))
}

/// Un errore dell'host nella lingua del vault, come [`for_the_shell`]; gli
/// errori del contratto sono forme, e restano come sono.
fn localized(host: &Host, vault: Option<&str>, failure: PackageFailure) -> PackageFailure {
    match failure {
        PackageFailure::Host(error) => PackageFailure::Host(host.localized_error(vault, error)),
        package => package,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// L'intestazione come la manda la shell: `encodeURIComponent(JSON.stringify(header))`.
    fn headers(raw: &str) -> tauri::http::HeaderMap {
        let mut encoded = String::new();
        for byte in raw.bytes() {
            if byte.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&byte) {
                encoded.push(byte as char);
            } else {
                encoded.push_str(&format!("%{byte:02X}"));
            }
        }
        verbatim(&encoded)
    }

    fn verbatim(value: &str) -> tauri::http::HeaderMap {
        let mut headers = tauri::http::HeaderMap::new();
        headers.insert(DOCUMENT_WRITE_HEADER, value.parse().unwrap());
        headers
    }

    fn refused(headers: &tauri::http::HeaderMap) -> String {
        match document_write_header(headers) {
            Err(PluginError::BadArgs(text)) => text.to_string(),
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn the_header_carries_the_write() {
        let header = document_write_header(&headers(
            r#"{"id":"Cartella/Lettera è.docx","base":"42","vault":"v","open":"sessione-1","create":false}"#,
        ))
        .unwrap();
        assert_eq!(header.id, "Cartella/Lettera è.docx");
        assert_eq!(header.base, "42");
        assert_eq!(header.vault.as_deref(), Some("v"));
        assert_eq!(header.open.as_deref(), Some("sessione-1"));
        assert!(!header.create);
    }

    #[test]
    fn a_header_missing_long_broken_or_misshapen_is_bad_args() {
        assert!(refused(&tauri::http::HeaderMap::new()).contains("write_header_missing"));
        let long = format!(
            r#"{{"id":"{}","base":"1","create":false}}"#,
            "a".repeat(20_000)
        );
        assert!(refused(&headers(&long)).contains("write_header_too_long"));
        assert!(refused(&verbatim("%7")).contains("write_header_encoding"));
        assert!(refused(&verbatim("%FF%FE")).contains("write_header_encoding"));
        for misshapen in [
            "not json",
            r#"{"id":"a.docx","base":"","create":false}"#,
            r#"{"id":"a.docx","base":"sha256 uno","create":false}"#,
            r#"{"id":" ","base":"1","create":false}"#,
            r#"{"id":"a.docx","base":"1","create":false,"force":true}"#,
        ] {
            assert!(
                refused(&headers(misshapen)).contains("write_header_shape"),
                "{misshapen}"
            );
        }
    }

    #[test]
    fn a_draft_frame_is_one_json_line_then_the_bytes() {
        let frame = draft_frame(fub_host::DraftPackage {
            base: Revision::new("42"),
            at: 1_765_800_000_123,
            bytes: b"PK\x03\x04\n\x00".to_vec(),
        });
        let split = frame.iter().position(|byte| *byte == b'\n').unwrap();
        let head: serde_json::Value = serde_json::from_slice(&frame[..split]).unwrap();
        assert_eq!(
            head,
            serde_json::json!({"base": "42", "at": "1765800000123"})
        );
        assert_eq!(&frame[split + 1..], b"PK\x03\x04\n\x00");
    }

    #[test]
    fn the_revision_the_host_gives_comes_back_as_it_is() {
        // Quella vera, non un numero di comodo: con le sole cifre accettate
        // nessun documento si apriva nell'app.
        let real = Revision::of_bytes(b"PK\x03\x04");
        assert_eq!(revision_of(&real.0).unwrap(), real);
        let header = document_write_header(&headers(&format!(
            r#"{{"id":"a.docx","base":"{}","create":false}}"#,
            real.0
        )))
        .unwrap();
        assert_eq!(header.base, real.0);
        let long = "a".repeat(129);
        for wrong in ["", " ", "sha256: 1", "a\nb", "è", long.as_str()] {
            assert!(
                matches!(revision_of(wrong), Err(PluginError::BadArgs(_))),
                "{wrong}"
            );
        }
    }
}
