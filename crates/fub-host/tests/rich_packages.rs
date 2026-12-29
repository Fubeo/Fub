//! **Il pacchetto dei documenti attraverso l'host vero** (ADR 0255).
//!
//! L'editor dei documenti legge un documento di videoscrittura come pacchetto
//! `.docx` e lo riscrive intero; l'host conserva il file per innesto. Qui si
//! prova con il codec vero e file veri sul disco: che i byte siano quelli
//! della revisione letta, che una base vecchia sia un conflitto e non tocchi
//! il file, che le parti non toccate restino byte per byte, che un formato
//! importato non si riscriva e si salvi con nome come `.docx`, e che un errore
//! di scrittura lasci il file com'era. Accanto, i caratteri del sistema per
//! lo stesso editor: si chiedono per nome, e un nome strano si rifiuta.

#![cfg(feature = "rich")]

use camino::Utf8PathBuf;
use fub_abi::edit::Revision;
use fub_abi::model::DocId;
use fub_abi::PluginError;
use fub_format_rich::projection::{Block, Inline, Layout, Look, Projection, Role};
use fub_format_rich::Codec;
use fub_host::document_package::{
    DocumentPackageError, DocumentWriteHeader, PackageFailure, PackageFormat, ReadOnlyReason,
};
use fub_host::{Host, PackageRead};

mod bozze;

struct Vault {
    _config: tempfile::TempDir,
    _dir: tempfile::TempDir,
    root: Utf8PathBuf,
    host: Host,
}

impl Vault {
    /// Un vault con `Lettera.docx` e una nota accanto, più questi file.
    fn with(others: &[(&str, Vec<u8>)]) -> Self {
        let dir = tempfile::tempdir().expect("tempdir");
        let root = Utf8PathBuf::from_path_buf(dir.path().canonicalize().unwrap()).expect("utf8");
        std::fs::write(
            root.join("Lettera.docx"),
            docx(&["Cara Anna,", "ti scrivo."]),
        )
        .unwrap();
        for (name, bytes) in others {
            std::fs::write(root.join(name), bytes).unwrap();
        }
        std::fs::write(root.join("Nota.md"), "# Nota\n").unwrap();
        let config = tempfile::tempdir().expect("config");
        let host = Host::without_watcher()
            .with_config_dir(&Utf8PathBuf::from_path_buf(config.path().to_path_buf()).unwrap());
        host.open(&root).expect("opens the vault");
        host.wait_indexed(None).expect("indexed");
        Vault {
            _config: config,
            _dir: dir,
            root,
            host,
        }
    }

    fn on_disk(&self, name: &str) -> Vec<u8> {
        std::fs::read(self.root.join(name)).unwrap()
    }

    /// I metadati e la revisione del pacchetto di `name`.
    fn meta(&self, name: &str) -> (Revision, fub_host::document_package::PackageMeta) {
        match self
            .host
            .read_document_preferring_package(None, &DocId::new(name), None)
            .unwrap()
        {
            PackageRead::Package { revision, meta, .. } => (revision, meta),
            PackageRead::Source { .. } => panic!("{name} si legge come sorgente"),
        }
    }

    fn write(
        &self,
        name: &str,
        base: &Revision,
        package: &[u8],
    ) -> Result<Revision, PackageFailure> {
        let header = DocumentWriteHeader {
            id: name.into(),
            base: base.0.clone(),
            vault: None,
            open: None,
            create: false,
        };
        self.host
            .write_document_package(None, &DocId::new(name), &header, package)
    }

    fn create(&self, name: &str, package: &[u8]) -> Result<Revision, PackageFailure> {
        let header = DocumentWriteHeader {
            id: name.into(),
            base: "0".into(),
            vault: None,
            open: None,
            create: true,
        };
        self.host
            .write_document_package(None, &DocId::new(name), &header, package)
    }
}

/// Un `.docx` con questi paragrafi, scritto dal codec stesso.
fn docx(paragraphs: &[&str]) -> Vec<u8> {
    let blank = fub_format_rich::blank(Codec::Docx).unwrap();
    with_paragraphs(&blank, paragraphs)
}

/// Il pacchetto `bytes` con questi paragrafi al posto dei suoi: ciò che il
/// worker manda dopo una modifica del testo, scritto dal codec.
fn with_paragraphs(bytes: &[u8], paragraphs: &[&str]) -> Vec<u8> {
    let mut projection = Projection::from_json(
        &fub_format_rich::open(Codec::Docx, bytes)
            .unwrap()
            .projection,
    )
    .unwrap();
    projection.blocks = paragraphs.iter().map(|text| paragraph(text)).collect();
    match fub_format_rich::save(Codec::Docx, bytes, &projection.to_json().unwrap()).unwrap() {
        fub_format_rich::Saved::Bytes(bytes) => bytes,
        fub_format_rich::Saved::Unchanged => bytes.to_vec(),
    }
}

fn paragraph(text: &str) -> Block {
    Block::Para(fub_format_rich::projection::Para {
        role: Role::Body,
        locked: false,
        align: None,
        k: None,
        sect: None,
        page: None,
        header: None,
        footer: None,
        p: Layout::default(),
        s: None,
        f: Box::default(),
        ins: None,
        del: None,
        c: vec![Inline::Text {
            x: text.to_string(),
            k: None,
            m: Vec::new(),
            href: None,
            f: Look::default(),
            ins: None,
            del: None,
        }],
    })
}

/// Il testo dei paragrafi del corpo di un `.docx`.
fn texts(bytes: &[u8]) -> Vec<String> {
    let projection = Projection::from_json(
        &fub_format_rich::open(Codec::Docx, bytes)
            .unwrap()
            .projection,
    )
    .unwrap();
    projection
        .blocks
        .iter()
        .filter_map(|block| match block {
            Block::Para(para) => Some(
                para.c
                    .iter()
                    .filter_map(|inline| match inline {
                        Inline::Text { x, .. } => Some(x.as_str()),
                        Inline::Atom { .. } => None,
                    })
                    .collect::<String>(),
            ),
            Block::Table(_) => None,
        })
        .collect()
}

fn part(bytes: &[u8], name: &str) -> Vec<u8> {
    use std::io::Read;
    let mut archive = zip::ZipArchive::new(std::io::Cursor::new(bytes)).unwrap();
    let mut out = Vec::new();
    archive
        .by_name(name)
        .unwrap()
        .read_to_end(&mut out)
        .unwrap();
    out
}

fn rtf() -> Vec<u8> {
    br"{\rtf1\ansi\pard Verbale\par\pard Presenti tutti.\par}".to_vec()
}

fn odt() -> Vec<u8> {
    let document = wordcraft_formats::rtf::import(&rtf()).unwrap();
    wordcraft_formats::odt::export(&document).unwrap()
}

fn package_error(result: Result<impl std::fmt::Debug, PackageFailure>) -> DocumentPackageError {
    match result {
        Err(PackageFailure::Package(error)) => error,
        other => panic!("{other:?}"),
    }
}

#[test]
fn un_docx_si_legge_come_pacchetto_alla_revisione_dei_byte() {
    let vault = Vault::with(&[]);
    let bytes = vault.on_disk("Lettera.docx");
    let (revision, meta) = vault.meta("Lettera.docx");
    assert_eq!(revision, Revision::of_bytes(&bytes));
    assert_eq!(meta.format, PackageFormat::Docx);
    assert_eq!(meta.readonly, None);
    assert!(!meta.body_only);
    assert_eq!(meta.size as usize, bytes.len());
    let package = vault
        .host
        .read_document_package(None, &DocId::new("Lettera.docx"), &revision)
        .unwrap();
    assert_eq!(package, bytes, "un .docx è il suo pacchetto");
}

#[test]
fn un_documento_che_non_è_di_videoscrittura_si_legge_come_sempre() {
    let vault = Vault::with(&[]);
    let read = vault
        .host
        .read_document_preferring_package(None, &DocId::new("Nota.md"), None)
        .unwrap();
    let PackageRead::Source { text, .. } = read else {
        panic!("una nota non ha pacchetto")
    };
    assert_eq!(text, "# Nota\n");
    let error = vault
        .host
        .read_document_package(
            None,
            &DocId::new("Nota.md"),
            &Revision::of_bytes(b"# Nota\n"),
        )
        .unwrap_err();
    assert!(
        matches!(error, PackageFailure::Host(PluginError::BadArgs(_))),
        "{error:?}"
    );
}

#[test]
fn scrivere_il_pacchetto_salva_e_lascia_le_altre_parti_come_erano() {
    let vault = Vault::with(&[]);
    let before = vault.on_disk("Lettera.docx");
    let (revision, _) = vault.meta("Lettera.docx");
    let package = with_paragraphs(&before, &["Cara Anna,", "ti scrivo da Roma."]);
    let written = vault.write("Lettera.docx", &revision, &package).unwrap();
    let after = vault.on_disk("Lettera.docx");
    assert_eq!(written, Revision::of_bytes(&after));
    assert_ne!(written, revision);
    assert_eq!(texts(&after), ["Cara Anna,", "ti scrivo da Roma."]);
    // Gli stili non sono stati toccati: restano i byte del file.
    assert_eq!(
        part(&after, "word/styles.xml"),
        part(&before, "word/styles.xml")
    );
    // La rilettura dà la revisione nuova, e la stessa riscrittura non scrive.
    let (again, _) = vault.meta("Lettera.docx");
    assert_eq!(again, written);
    let unchanged = vault.write("Lettera.docx", &written, &package).unwrap();
    assert_eq!(unchanged, written);
    assert_eq!(vault.on_disk("Lettera.docx"), after);
}

#[test]
fn una_base_vecchia_è_un_conflitto_e_il_file_resta() {
    let vault = Vault::with(&[]);
    let (old, _) = vault.meta("Lettera.docx");
    let changed = docx(&["Cambiato da fuori."]);
    std::fs::write(vault.root.join("Lettera.docx"), &changed).unwrap();
    let current = Revision::of_bytes(&changed);
    assert_eq!(
        package_error(
            vault
                .host
                .read_document_package(None, &DocId::new("Lettera.docx"), &old)
        ),
        DocumentPackageError::Conflict {
            current: current.0.clone()
        }
    );
    let package = with_paragraphs(&changed, &["Mia versione."]);
    assert_eq!(
        package_error(vault.write("Lettera.docx", &old, &package)),
        DocumentPackageError::Conflict { current: current.0 }
    );
    assert_eq!(vault.on_disk("Lettera.docx"), changed);
}

#[test]
fn un_pacchetto_che_non_si_legge_non_tocca_il_file() {
    let vault = Vault::with(&[]);
    let before = vault.on_disk("Lettera.docx");
    let (revision, _) = vault.meta("Lettera.docx");
    assert_eq!(
        package_error(vault.write("Lettera.docx", &revision, b"non sono un docx")),
        DocumentPackageError::UnreadablePackage
    );
    assert_eq!(vault.on_disk("Lettera.docx"), before);
}

#[test]
fn un_odt_si_legge_convertito_e_non_si_riscrive() {
    let vault = Vault::with(&[("Verbale.odt", odt())]);
    let before = vault.on_disk("Verbale.odt");
    let (revision, meta) = vault.meta("Verbale.odt");
    assert_eq!(revision, Revision::of_bytes(&before));
    assert_eq!(meta.format, PackageFormat::Odt);
    assert_eq!(meta.readonly, Some(ReadOnlyReason::Import));
    let package = vault
        .host
        .read_document_package(None, &DocId::new("Verbale.odt"), &revision)
        .unwrap();
    assert_eq!(meta.size as usize, package.len());
    assert_eq!(texts(&package), ["Verbale", "Presenti tutti."]);
    let edited = with_paragraphs(&package, &["Verbale", "Assente Bruno."]);
    assert_eq!(
        package_error(vault.write("Verbale.odt", &revision, &edited)),
        DocumentPackageError::Locked {
            reason: ReadOnlyReason::Import
        }
    );
    assert_eq!(vault.on_disk("Verbale.odt"), before);
}

#[test]
fn un_rtf_si_salva_con_nome_come_docx() {
    let vault = Vault::with(&[("Appunto.rtf", rtf())]);
    let (revision, meta) = vault.meta("Appunto.rtf");
    assert_eq!(meta.format, PackageFormat::Rtf);
    assert_eq!(meta.readonly, Some(ReadOnlyReason::Import));
    let package = vault
        .host
        .read_document_package(None, &DocId::new("Appunto.rtf"), &revision)
        .unwrap();
    assert_eq!(
        package_error(vault.write("Appunto.rtf", &revision, &package)),
        DocumentPackageError::Locked {
            reason: ReadOnlyReason::Import
        }
    );
    let edited = with_paragraphs(&package, &["Verbale", "Presenti tutti.", "Firmato."]);
    let created = vault.create("Appunto.docx", &edited).unwrap();
    let on_disk = vault.on_disk("Appunto.docx");
    assert_eq!(created, Revision::of_bytes(&on_disk));
    assert_eq!(texts(&on_disk), ["Verbale", "Presenti tutti.", "Firmato."]);
    assert_eq!(vault.on_disk("Appunto.rtf"), rtf(), "l'originale resta");
    // Il nome ora c'è: una seconda creazione non lo sovrascrive.
    assert_eq!(
        package_error(vault.create("Appunto.docx", &package)),
        DocumentPackageError::Exists
    );
    assert_eq!(vault.on_disk("Appunto.docx"), on_disk);
}

#[test]
fn si_crea_soltanto_un_docx_leggibile() {
    let vault = Vault::with(&[]);
    let package = vault.on_disk("Lettera.docx");
    assert_eq!(
        package_error(vault.create("Copia.odt", &package)),
        DocumentPackageError::Locked {
            reason: ReadOnlyReason::Import
        }
    );
    assert_eq!(
        package_error(vault.create("Copia.docx", b"non sono un docx")),
        DocumentPackageError::UnreadablePackage
    );
    assert!(!vault.root.join("Copia.odt").exists());
    assert!(!vault.root.join("Copia.docx").exists());
}

#[test]
fn con_la_chiave_si_legge_e_si_scrive_come_senza() {
    let vault = Vault::with(&[]);
    let key = "sessione-1";
    let open = fub_host::OpenKey::parse(key).unwrap();
    let PackageRead::Package { revision, .. } = vault
        .host
        .read_document_preferring_package(None, &DocId::new("Lettera.docx"), Some(&open))
        .unwrap()
    else {
        panic!("un .docx è un pacchetto")
    };
    let package = with_paragraphs(&vault.on_disk("Lettera.docx"), &["Con la chiave."]);
    let header = DocumentWriteHeader {
        id: "Lettera.docx".into(),
        base: revision.0.clone(),
        vault: None,
        open: Some(key.into()),
        create: false,
    };
    let written = vault
        .host
        .write_document_package(None, &DocId::new("Lettera.docx"), &header, &package)
        .unwrap();
    assert_eq!(written, Revision::of_bytes(&vault.on_disk("Lettera.docx")));
    assert_eq!(texts(&vault.on_disk("Lettera.docx")), ["Con la chiave."]);
}

#[cfg(unix)]
#[test]
fn una_cartella_in_sola_lettura_lascia_il_file_com_era() {
    use std::os::unix::fs::PermissionsExt;
    let vault = Vault::with(&[]);
    let before = vault.on_disk("Lettera.docx");
    let (revision, _) = vault.meta("Lettera.docx");
    let package = with_paragraphs(&before, &["Non arriverò sul disco."]);
    let root = vault.root.as_std_path();
    let writable = std::fs::metadata(root).unwrap().permissions();
    std::fs::set_permissions(root, std::fs::Permissions::from_mode(0o555)).unwrap();
    let result = vault.write("Lettera.docx", &revision, &package);
    std::fs::set_permissions(root, writable).unwrap();
    assert!(matches!(result, Err(PackageFailure::Host(_))), "{result:?}");
    assert_eq!(vault.on_disk("Lettera.docx"), before);
}

#[test]
fn i_caratteri_del_sistema_si_chiedono_per_nome() {
    let vault = Vault::with(&[]);
    // Una famiglia che nessun sistema ha: niente, e non è un errore.
    assert_eq!(
        vault
            .host
            .read_document_font("Fub Nessuna Famiglia 7f3a", false, false)
            .unwrap(),
        None
    );
    // Un nome vuoto, con un a capo o troppo lungo: `BadArgs`, con la chiave
    // del testo e il tetto, prima di guardare le cartelle.
    let long = "a".repeat(129);
    for family in ["", "Times\nNew Roman", long.as_str()] {
        match vault.host.read_document_font(family, true, true) {
            Err(PluginError::BadArgs(text)) => {
                assert!(
                    format!("{text:?}").contains("host.document.bad_font_family"),
                    "{text:?}"
                );
            }
            other => panic!("{family:?}: {other:?}"),
        }
    }
}

/// Un TIFF di un pixel grigio, non compresso, scritto a mano: intestazione,
/// una IFD di nove voci, il pixel.
fn tiff_one_gray_pixel(gray: u8) -> Vec<u8> {
    let entries: [(u16, u16, u32); 9] = [
        (256, 3, 1),   // larghezza
        (257, 3, 1),   // altezza
        (258, 3, 8),   // bit per campione
        (259, 3, 1),   // nessuna compressione
        (262, 3, 1),   // nero è zero
        (273, 4, 122), // dove sta il pixel: 8 + 2 + 9 × 12 + 4
        (277, 3, 1),   // un campione per pixel
        (278, 3, 1),   // righe per striscia
        (279, 4, 1),   // byte della striscia
    ];
    let mut out = b"II*\0".to_vec();
    out.extend_from_slice(&8u32.to_le_bytes());
    out.extend_from_slice(&(entries.len() as u16).to_le_bytes());
    for (tag, kind, value) in entries {
        out.extend_from_slice(&tag.to_le_bytes());
        out.extend_from_slice(&kind.to_le_bytes());
        out.extend_from_slice(&1u32.to_le_bytes());
        if kind == 3 {
            out.extend_from_slice(&(value as u16).to_le_bytes());
            out.extend_from_slice(&[0, 0]);
        } else {
            out.extend_from_slice(&value.to_le_bytes());
        }
    }
    out.extend_from_slice(&0u32.to_le_bytes());
    assert_eq!(out.len(), 122);
    out.push(gray);
    out
}

#[test]
fn un_immagine_tiff_ha_la_sua_resa_in_png() {
    let vault = Vault::with(&[]);
    let png = vault
        .host
        .read_document_rendition(&tiff_one_gray_pixel(200))
        .expect("una resa");
    assert_eq!(&png[..8], b"\x89PNG\r\n\x1a\n");
    // La seconda volta la stessa resa, dalla memoria.
    assert_eq!(
        vault
            .host
            .read_document_rendition(&tiff_one_gray_pixel(200)),
        Some(png)
    );
    // Un PNG, testo, un TIFF troncato: niente resa, e non è un errore.
    let mut broken = tiff_one_gray_pixel(9);
    broken.truncate(40);
    for bytes in [&b"\x89PNG\r\n\x1a\n"[..], b"ciao", &broken] {
        assert_eq!(vault.host.read_document_rendition(bytes), None);
    }
}

/// Un documento oltre il sorgente più grande che un salvataggio accetta non si
/// apre affatto: aprirlo lascerebbe scrivere parole che nessuno può salvare.
#[test]
fn un_documento_oltre_il_limite_non_si_apre() {
    let names = [
        "Libro.docx",
        "Libro.odt",
        "Libro.rtf",
        "Libro.doc",
        // Senza la feature, `.xlsx` non ha un formato: resta una lettura.
        #[cfg(feature = "xlsx")]
        "Conti.xlsx",
    ];
    let vault = Vault::with(&names.map(|name| (name, Vec::new())));
    for name in names {
        // Un file sparso: pesa oltre il limite senza occupare il disco.
        std::fs::File::options()
            .write(true)
            .open(vault.root.join(name))
            .and_then(|file| file.set_len(fub_kernel::documents::MAX_DOCUMENT_SOURCE_BYTES + 1))
            .unwrap();
        let id = DocId::new(name);
        let refused = |what: &str, error: PluginError| {
            assert!(
                matches!(&error, PluginError::Unserved(_)) && error.to_string().contains("64 MiB"),
                "{name}, {what}: {error}"
            );
        };
        refused(
            "testo",
            vault.host.read_document(None, &id).map(|_| ()).unwrap_err(),
        );
        refused(
            "pacchetto",
            vault
                .host
                .read_document_preferring_package(None, &id, None)
                .map(|_| ())
                .unwrap_err(),
        );
        assert_eq!(
            std::fs::metadata(vault.root.join(name)).unwrap().len(),
            fub_kernel::documents::MAX_DOCUMENT_SOURCE_BYTES + 1
        );
    }
}
