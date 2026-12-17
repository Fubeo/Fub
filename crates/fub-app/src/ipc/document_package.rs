//! Comandi IPC del pacchetto dei documenti (ADR 0255): i byte `.docx` che il
//! worker del motore dei documenti legge e scrive, con i controlli dell'host.

use super::*;

use fub_host::document_package::{
    DocumentPackageError, DocumentWriteHeader, PackageFailure, DOCUMENT_WRITE_HEADER,
    PACKAGE_MAX_BYTES,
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
    let id = doc_id(&id)?;
    let base = revision_of(&base)?;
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
    let header = document_write_header(request.headers())?;
    let id = doc_id(&header.id)?;
    let bytes = crate::resources::resource_write_body(&request)?;
    if bytes.len() > PACKAGE_MAX_BYTES as usize {
        return Err(DocumentPackageError::TooLarge {
            limit: PACKAGE_MAX_BYTES,
        }
        .into());
    }
    let bytes = bytes.to_vec();
    off_main(app, move |host| {
        let vault = header.vault.as_deref();
        host.write_document_package(vault, &id, &header, &bytes)
            .map(|revision| revision.0)
            .map_err(|failure| localized(host, vault, failure))
    })
    .await
}

/// L'intestazione della scrittura: presente, entro il tetto, percent-encoding
/// UTF-8 valido, e la forma di [`DocumentWriteHeader`] (campi sconosciuti,
/// `id` vuoto o `base` non numerica rifiutati). Ogni scarto è `BadArgs`.
fn document_write_header(
    headers: &tauri::http::HeaderMap,
) -> Result<DocumentWriteHeader, PluginError> {
    let bad = |why: &str| {
        PluginError::BadArgs(
            format!("write_document_package: the `{DOCUMENT_WRITE_HEADER}` header {why}").into(),
        )
    };
    let raw = headers
        .get(DOCUMENT_WRITE_HEADER)
        .and_then(|value| value.to_str().ok())
        .ok_or_else(|| bad("is missing"))?;
    if raw.len() > DOCUMENT_WRITE_HEADER_MAX_BYTES {
        return Err(bad(&format!(
            "exceeds {DOCUMENT_WRITE_HEADER_MAX_BYTES} bytes"
        )));
    }
    let json = crate::resources::percent_decode_strict(raw)
        .map_err(|_| bad("is not percent-encoded UTF-8"))?;
    DocumentWriteHeader::parse_json(&json).map_err(|_| bad("is not a valid write header"))
}

/// Una revisione dal filo: le cifre decimali di un `u64`.
fn revision_of(raw: &str) -> Result<Revision, PluginError> {
    raw.parse::<u64>()
        .map(|_| Revision::new(raw.to_owned()))
        .map_err(|_| PluginError::BadArgs(format!("`{raw}` is not a revision").into()))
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
        assert!(refused(&tauri::http::HeaderMap::new()).contains("is missing"));
        let long = format!(
            r#"{{"id":"{}","base":"1","create":false}}"#,
            "a".repeat(20_000)
        );
        assert!(refused(&headers(&long)).contains("exceeds"));
        assert!(refused(&verbatim("%7")).contains("percent"));
        assert!(refused(&verbatim("%FF%FE")).contains("percent"));
        for misshapen in [
            "not json",
            r#"{"id":"a.docx","base":"uno","create":false}"#,
            r#"{"id":" ","base":"1","create":false}"#,
            r#"{"id":"a.docx","base":"1","create":false,"force":true}"#,
        ] {
            assert!(
                refused(&headers(misshapen)).contains("not a valid write header"),
                "{misshapen}"
            );
        }
    }

    #[test]
    fn a_revision_is_the_digits_of_a_u64() {
        assert_eq!(
            revision_of("18446744073709551615").unwrap().0,
            "18446744073709551615"
        );
        for wrong in ["", "-1", "1.5", "18446744073709551616", "abc"] {
            assert!(
                matches!(revision_of(wrong), Err(PluginError::BadArgs(_))),
                "{wrong}"
            );
        }
    }
}
