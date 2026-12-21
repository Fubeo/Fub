//! Specchio serde → TypeScript per il contratto del pacchetto dei documenti
//! (`fub_host::document_package`, Piano 7 T3).
//!
//! Rigenerazione: `UPDATE_MIRROR=1 cargo test -p fub-host --test ts_document_package`.

use std::path::PathBuf;

use fub_host::{
    DocumentPackageError, DocumentText, DocumentWriteHeader, PackageFormat, PackageMeta,
    ReadOnlyReason, DOCUMENT_WRITE_HEADER, DRAFT_HEADER, DRAFT_PACKAGE_MAX_BYTES, DRAFT_VERSION,
    MISSING_MAX, PACKAGE_MAX_BYTES,
};
use serde_json::{json, Value};

fn fixture_path() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../apps/client/src/__fixtures__/document-package.json")
}

fn samples() -> Value {
    json!({
        "constants": {
            "package_max_bytes": PACKAGE_MAX_BYTES,
            "draft_package_max_bytes": DRAFT_PACKAGE_MAX_BYTES,
            "draft_header": DRAFT_HEADER,
            "draft_version": DRAFT_VERSION,
            "missing_max": MISSING_MAX,
            "write_header_name": DOCUMENT_WRITE_HEADER,
        },
        "document_text": [
            DocumentText::Source,
            DocumentText::GridJournal,
            DocumentText::Package,
        ],
        "meta": [
            PackageMeta {
                v: 1,
                format: PackageFormat::Docx,
                readonly: None,
                missing: vec![],
                lang: Some("it-IT".into()),
                body_only: false,
                size: 4096,
            },
            PackageMeta {
                v: 1,
                format: PackageFormat::Odt,
                readonly: Some(ReadOnlyReason::Lossy),
                missing: vec!["SmartArt".into(), "Formule OLE".into()],
                lang: Some("en-US".into()),
                body_only: true,
                size: 12_288,
            },
            PackageMeta {
                v: 1,
                format: PackageFormat::Rtf,
                readonly: Some(ReadOnlyReason::Import),
                missing: vec![],
                lang: None,
                body_only: false,
                size: 2048,
            },
            PackageMeta {
                v: 1,
                format: PackageFormat::Doc,
                readonly: Some(ReadOnlyReason::Protected),
                missing: vec!["Macro".into()],
                lang: None,
                body_only: false,
                size: PACKAGE_MAX_BYTES,
            },
        ],
        "write_headers": [
            DocumentWriteHeader {
                id: "note/relazione.docx".into(),
                base: "sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef".into(),
                vault: Some("vault-1".into()),
                open: Some("open-9".into()),
                create: false,
            },
            DocumentWriteHeader {
                id: "note/nuovo.docx".into(),
                base: "0".into(),
                vault: None,
                open: None,
                create: true,
            },
        ],
        "errors": [
            DocumentPackageError::Conflict { current: "43".into() },
            DocumentPackageError::Locked { reason: ReadOnlyReason::Import },
            DocumentPackageError::Locked { reason: ReadOnlyReason::Protected },
            DocumentPackageError::Locked { reason: ReadOnlyReason::Lossy },
            DocumentPackageError::TooLarge { limit: PACKAGE_MAX_BYTES },
            DocumentPackageError::UnreadablePackage,
            DocumentPackageError::Lossy { parts: vec!["SmartArt".into()] },
            DocumentPackageError::Exists,
        ],
    })
}

#[test]
fn document_package_fixture_matches_rust() {
    let generated = format!(
        "{}\n",
        serde_json::to_string_pretty(&samples()).expect("serializza campioni")
    );
    let path = fixture_path();
    if std::env::var_os("UPDATE_MIRROR").is_some() {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).expect("crea cartella fixture");
        }
        std::fs::write(&path, &generated).expect("scrive fixture");
        return;
    }
    let committed = std::fs::read_to_string(&path).unwrap_or_else(|e| {
        panic!(
            "manca {}: {e}. Genera con UPDATE_MIRROR=1 cargo test -p fub-host --test ts_document_package",
            path.display()
        )
    });
    assert_eq!(
        committed, generated,
        "document-package.json non corrisponde ai tipi Rust; rigenera con UPDATE_MIRROR=1 cargo test -p fub-host --test ts_document_package"
    );
}
