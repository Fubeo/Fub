//! Il contratto del pacchetto dei documenti (`.docx`, `.odt`, `.rtf`, `.doc`)
//! scambiato fra l'host e il worker del motore documenti (Piano 7, T3).
//!
//! L'host resta padrone del file sul disco e scambia con il worker i byte del
//! pacchetto `.docx` insieme ai metadati ([`PackageMeta`]), all'intestazione di
//! scrittura ([`DocumentWriteHeader`]) e agli errori tipati
//! ([`DocumentPackageError`]).

use serde::{Deserialize, Serialize};

/// Dimensione massima del pacchetto `.docx` in memoria (256 MiB).
pub const PACKAGE_MAX_BYTES: u32 = 256 * 1024 * 1024;

/// Dimensione massima di una bozza di recupero del pacchetto (64 MiB).
pub const DRAFT_PACKAGE_MAX_BYTES: u32 = 64 * 1024 * 1024;

/// Intestazione del formato bozza sul disco.
pub const DRAFT_HEADER: &str = "fub-docx-pacchetto";

/// Versione corrente del formato bozza del pacchetto.
pub const DRAFT_VERSION: u32 = 1;

/// Numero massimo di voci nell'elenco `missing` (oltre, l'ultima voce è «…»).
pub const MISSING_MAX: usize = 64;

/// Nome dell'intestazione HTTP che porta [`DocumentWriteHeader`].
pub const DOCUMENT_WRITE_HEADER: &str = "x-fub-document-write";

/// I byte più grandi di un'immagine da rendere in PNG (64 MiB): il tetto delle
/// immagini che la pagina dell'editor legge (`MAX_IMAGE_BYTES` di
/// `paint/images.ts`), lo stesso di `fub_format_rich::assets::rendition`.
pub const RENDITION_INPUT_MAX_BYTES: usize = 64 * 1024 * 1024;

/// Formato originario del documento sul disco.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PackageFormat {
    Docx,
    Odt,
    Rtf,
    Doc,
}

/// Motivo per cui un documento aperto come pacchetto è in sola lettura.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ReadOnlyReason {
    Import,
    Protected,
    Lossy,
}

/// Metadati del pacchetto restituiti dall'host insieme ai byte `.docx`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub struct PackageMeta {
    pub v: u32,
    pub format: PackageFormat,
    pub readonly: Option<ReadOnlyReason>,
    pub missing: Vec<String>,
    pub lang: Option<String>,
    pub body_only: bool,
    pub size: u32,
}

impl PackageMeta {
    /// Normalizza `lang` (stringa vuota → `None`) e taglia `missing` entro [`MISSING_MAX`].
    pub fn normalized(mut self) -> Self {
        self.missing = cap_missing(self.missing);
        if self.lang.as_deref().is_some_and(|s| s.trim().is_empty()) {
            self.lang = None;
        }
        self
    }
}

/// Taglia l'elenco delle parti non modificate oltre [`MISSING_MAX`], chiudendo con `…`.
pub fn cap_missing(mut items: Vec<String>) -> Vec<String> {
    if items.len() > MISSING_MAX {
        items.truncate(MISSING_MAX - 1);
        items.push("…".to_owned());
    }
    items
}

/// Il tetto di una revisione sul filo: `sha256:` e 64 cifre ci stanno larghe.
const REVISION_MAX_BYTES: usize = 128;

/// Una revisione che il client rimanda all'host com'è: una stringa opaca,
/// non vuota, corta e di soli caratteri ASCII visibili. La forma
/// (`Revision::of_bytes` dà `sha256:…`) non è contratto: se è quella del file
/// lo dice il confronto, non chi legge i parametri.
pub fn is_wire_revision(raw: &str) -> bool {
    !raw.is_empty()
        && raw.len() <= REVISION_MAX_BYTES
        && raw.bytes().all(|byte| byte.is_ascii_graphic())
}

/// Parametri della scrittura del pacchetto, inviati nell'intestazione HTTP
/// [`DOCUMENT_WRITE_HEADER`].
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case", deny_unknown_fields)]
pub struct DocumentWriteHeader {
    pub id: String,
    /// La revisione da cui la scrittura parte, com'è uscita dall'host
    /// ([`is_wire_revision`]); con `create` non si guarda.
    pub base: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub vault: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub open: Option<String>,
    #[serde(default)]
    pub create: bool,
}

impl DocumentWriteHeader {
    /// Legge e valida l'intestazione JSON della scrittura: rifiuta campi
    /// sconosciuti, `id` vuoto e una `base` che non è una revisione.
    pub fn parse_json(raw: &str) -> Result<Self, DocumentPackageError> {
        let header: Self =
            serde_json::from_str(raw).map_err(|_| DocumentPackageError::UnreadablePackage)?;
        if header.id.trim().is_empty() || !is_wire_revision(&header.base) {
            return Err(DocumentPackageError::UnreadablePackage);
        }
        Ok(header)
    }
}

/// Errori tipati dello scambio del pacchetto dei documenti.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum DocumentPackageError {
    Conflict { current: String },
    Locked { reason: ReadOnlyReason },
    TooLarge { limit: u32 },
    UnreadablePackage,
    Lossy { parts: Vec<String> },
    Exists,
}

/// L'esito sbagliato di un comando del pacchetto: un errore del contratto
/// ([`DocumentPackageError`]) o uno dell'host (un vault chiuso, un file che
/// non c'è più, un nome che non è un documento). Sul filo sono le due forme
/// come sono, senza involucro: chi legge prova prima il contratto
/// (`isDocumentPackageError`), poi l'errore dell'host. Si distinguono anche
/// quando la specie ha lo stesso nome: il `conflict` del contratto porta
/// `current`, quello dell'host `message`.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(untagged)]
pub enum PackageFailure {
    Package(DocumentPackageError),
    Host(fub_abi::PluginError),
}

impl From<DocumentPackageError> for PackageFailure {
    fn from(error: DocumentPackageError) -> Self {
        Self::Package(error)
    }
}

impl From<fub_abi::PluginError> for PackageFailure {
    fn from(error: fub_abi::PluginError) -> Self {
        Self::Host(error)
    }
}

impl std::fmt::Display for PackageFailure {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Package(error) => write!(f, "document package: {error:?}"),
            Self::Host(error) => error.fmt(f),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(feature = "rich")]
    #[test]
    fn the_rendition_cap_is_the_engine_s() {
        assert_eq!(
            RENDITION_INPUT_MAX_BYTES,
            fub_format_rich::assets::rendition::RENDITION_INPUT_MAX_BYTES
        );
    }

    #[test]
    fn cap_missing_truncates_with_ellipsis() {
        let many: Vec<String> = (0..100).map(|i| format!("part-{i}")).collect();
        let capped = cap_missing(many);
        assert_eq!(capped.len(), MISSING_MAX);
        assert_eq!(capped.last().map(String::as_str), Some("…"));
    }

    #[test]
    fn write_header_takes_the_real_revision_and_rejects_the_rest() {
        assert!(DocumentWriteHeader::parse_json(r#"{"id":"a.docx","base":"42"}"#).is_ok());
        let real = fub_abi::edit::Revision::of_bytes(b"PK").0;
        let header = format!(r#"{{"id":"a.docx","base":"{real}"}}"#);
        assert_eq!(DocumentWriteHeader::parse_json(&header).unwrap().base, real);
        assert!(DocumentWriteHeader::parse_json(r#"{"id":"a.docx","base":""}"#).is_err());
        assert!(DocumentWriteHeader::parse_json(r#"{"id":"a.docx","base":"sha256: 1"}"#).is_err());
        assert!(
            DocumentWriteHeader::parse_json(r#"{"id":"a.docx","base":"42","extra":1}"#).is_err()
        );
        assert!(DocumentWriteHeader::parse_json(r#"{"id":"  ","base":"42"}"#).is_err());
    }

    #[test]
    fn a_failure_is_the_shape_it_wraps() {
        let package = PackageFailure::from(DocumentPackageError::Conflict {
            current: "7".into(),
        });
        assert_eq!(
            serde_json::to_value(&package).unwrap(),
            serde_json::json!({"kind": "conflict", "current": "7"})
        );
        let host = PackageFailure::from(fub_abi::PluginError::Conflict("changed".into()));
        let value = serde_json::to_value(&host).unwrap();
        assert_eq!(value["kind"], "conflict");
        assert!(value.get("current").is_none(), "{value}");
    }

    #[test]
    fn meta_normalizes_empty_lang() {
        let meta = PackageMeta {
            v: 1,
            format: PackageFormat::Docx,
            readonly: None,
            missing: vec![],
            lang: Some("   ".into()),
            body_only: false,
            size: 1024,
        }
        .normalized();
        assert_eq!(meta.lang, None);
    }
}
