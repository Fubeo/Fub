//! Un file che non si importa lo dice nella lingua di chi guarda, col suo nome e
//! con che cosa fare: l'errore di un comando, le righe del rapporto, l'esito di
//! una voce. Nessuna voce resta fuori senza una riga che lo dica.

use crate::import_senza_perdite::stored_zip;
use fub_abi::locale::Locale;
use fub_abi::net::HttpResponse;
use fub_abi::text::{StringCatalog, Strings, Text};
use fub_abi::traits::{Plugin, VaultRead};
use fub_abi::transfer::{
    ImportOutcome, ImportProvider, ImportReport, ImportRequest, ImportSource, NoteLevel,
};
use fub_abi::PluginError;
use fub_importers::template::preflight;
use fub_importers::{
    AppleImport, ArchiveImport, CsvImport, EnexImport, GenericXmlImport, ImportPlugin, JsonImport,
    NotionApiImport, TextImport, TextpackImport,
};
use fub_sdk::testing::MemoryHost;

/// La frase come la compone l'host col catalogo del plugin.
fn read(text: &Text, language: &str) -> String {
    let manifest = ImportPlugin.manifest();
    compose(&manifest.strings, &manifest.default_locale, text, language)
}

fn compose(catalogs: &[StringCatalog], default: &str, text: &Text, language: &str) -> String {
    let locale = Locale {
        language: language.to_string(),
        ..Locale::default()
    };
    Strings::new(catalogs, default, &locale).render(text)
}

fn refused(
    provider: &mut dyn ImportProvider,
    name: &str,
    bytes: impl Into<Vec<u8>>,
    request: &ImportRequest,
) -> PluginError {
    let source = ImportSource::from_bytes(name, bytes.into());
    provider
        .import(&source, request, &mut MemoryHost::new())
        .expect_err(name)
}

/// Chi importa, il nome del file, il suo contenuto, e che cosa si legge nella
/// frase italiana e in quella inglese.
type Case = (
    Box<dyn ImportProvider>,
    &'static str,
    Vec<u8>,
    &'static str,
    &'static str,
);

#[test]
fn un_file_che_non_entra_lo_dice_nelle_due_lingue() {
    let wide = "x".repeat(300);
    let deep = "<a>".repeat(2_000);
    let cases: Vec<Case> = vec![
        (
            Box::new(ArchiveImport),
            "note.zip",
            b"non sono uno zip".to_vec(),
            "note.zip",
            "ZIP",
        ),
        (
            Box::new(ArchiveImport),
            "note.tar",
            vec![b'x'; 1024],
            "«note.tar» è rovinato",
            "`note.tar` is damaged",
        ),
        (
            Box::new(CsvImport),
            "spese.csv",
            b"a,b\n1,2,3\n".to_vec(),
            "In «spese.csv» la riga 2 ha 3 celle, ma l'intestazione ne ha 2",
            "in `spese.csv` the row at line 2 has 3 cells",
        ),
        (
            Box::new(CsvImport),
            "spese.csv",
            b"a,b\n\"1,2\n".to_vec(),
            "virgolette",
            "quoted text never closes",
        ),
        (
            Box::new(JsonImport),
            "dati.json",
            b"{\n\"a\": }".to_vec(),
            "«dati.json» non è un JSON valido (riga 2)",
            "`dati.json` is not valid JSON (line 2)",
        ),
        (
            Box::new(GenericXmlImport),
            "dati.xml",
            b"<a>\n<b></a>".to_vec(),
            "«dati.xml» è rovinato o scritto male alla riga 2",
            "at line 2",
        ),
        (
            Box::new(GenericXmlImport),
            "dati.xml",
            deep.into_bytes(),
            "uno dentro l'altro",
            "one inside the other",
        ),
        (
            Box::new(EnexImport),
            "note.enex",
            format!("<en-export><note>{wide}").into_bytes(),
            "«note.enex» è rovinato",
            "`note.enex` is damaged",
        ),
        (
            Box::new(TextpackImport),
            "nota.textpack",
            stored_zip(&[("altro.bin", b"x")]),
            "«nota.textpack»",
            "`nota.textpack`",
        ),
        (
            Box::new(TextImport),
            "foto.txt",
            b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR".to_vec(),
            "«foto.txt» non è un file di testo leggibile",
            "`foto.txt` is not a readable text file",
        ),
        (
            Box::new(AppleImport),
            "NoteStore.sqlite",
            b"SQLite format 3\0".to_vec(),
            "esporta le note",
            "export the notes",
        ),
    ];
    for (mut provider, name, bytes, italian, english) in cases {
        let error = refused(provider.as_mut(), name, bytes, &ImportRequest::apply());
        // Le Note di Apple non sono un file scritto male: manca chi le apre.
        let kind = match name {
            "NoteStore.sqlite" => matches!(error, PluginError::Unserved(_)),
            _ => matches!(error, PluginError::BadArgs(_)),
        };
        assert!(kind, "{name}: {error:?}");
        let it = read(error.message(), "it");
        let en = read(error.message(), "en");
        assert!(it.contains(italian), "{name}: {it}");
        assert!(en.contains(english), "{name}: {en}");
        assert!(it.contains(name), "{name}: {it}");
    }
}

#[test]
fn il_tetto_di_un_file_si_legge_in_mib() {
    let source = ImportSource::from_bytes("film.zip", vec![0; 2 * 1024 * 1024]);
    let error = preflight(&source, 1024 * 1024).unwrap_err();
    assert_eq!(
        read(error.message(), "it"),
        "«film.zip» è troppo grande da importare: il limite è 1 MiB. Dividilo in file più piccoli"
    );
}

fn notion(status: u16, body: &str) -> Text {
    let mut request = ImportRequest::apply();
    request.options = serde_json::json!({ "token": "segreto-1", "page_id": "abc" });
    let answer = || HttpResponse {
        status,
        headers: Vec::new(),
        body: body.as_bytes().to_vec(),
    };
    let mut host = MemoryHost::new()
        .with_response(answer())
        .with_response(answer());
    NotionApiImport::default()
        .import(
            &ImportSource::from_bytes("notion://abc", Vec::new()),
            &request,
            &mut host,
        )
        .unwrap_err()
        .message()
        .clone()
}

#[test]
fn un_servizio_che_rifiuta_dice_che_cosa_controllare() {
    let denied = notion(401, "bad token segreto-1");
    let it = read(&denied, "it");
    assert!(
        it.starts_with("Notion ha rifiutato il token (HTTP 401)"),
        "{it}"
    );
    // Il corpo può ripetere il segreto: non entra in nessun argomento.
    assert!(!format!("{denied:?}").contains("segreto"), "{denied:?}");
    let it = read(&notion(500, "manutenzione"), "it");
    assert!(
        it.contains("HTTP 500") && it.ends_with(": manutenzione"),
        "{it}"
    );
    let it = read(&notion(200, "<html>"), "it");
    assert!(it.contains("dati che Fub non legge"), "{it}");
}

/// Un tar con le voci date, nel formato ustar.
fn tar(entries: &[(&str, &[u8])]) -> Vec<u8> {
    let mut out = Vec::new();
    for (name, body) in entries {
        let mut header = [0u8; 512];
        header[..name.len()].copy_from_slice(name.as_bytes());
        header[100..108].copy_from_slice(b"0000644\0");
        header[124..136].copy_from_slice(format!("{:011o}\0", body.len()).as_bytes());
        header[148..156].copy_from_slice(b"        ");
        header[156] = b'0';
        header[257..265].copy_from_slice(b"ustar\x0000");
        let sum: u32 = header.iter().map(|byte| u32::from(*byte)).sum();
        header[148..156].copy_from_slice(format!("{sum:06o}\0 ").as_bytes());
        out.extend_from_slice(&header);
        out.extend_from_slice(body);
        out.resize(out.len().next_multiple_of(512), 0);
    }
    out.resize(out.len() + 1024, 0);
    out
}

/// Ogni voce fallita ha nel rapporto un avviso con la stessa frase: è da lì che
/// la finestra la legge nella lingua di chi guarda.
fn every_failure_is_said(report: &ImportReport, failures: usize) {
    let failed: Vec<_> = report
        .documents
        .iter()
        .filter_map(|document| match &document.outcome {
            ImportOutcome::Failed(why) => Some((&document.entry, why)),
            _ => None,
        })
        .collect();
    assert_eq!(failed.len(), failures, "{report:?}");
    for (entry, why) in failed {
        let note = report
            .log
            .iter()
            .find(|note| note.entry == *entry && note.message == *why)
            .unwrap_or_else(|| panic!("{entry:?} resta fuori senza un avviso: {report:?}"));
        assert_eq!(note.level, NoteLevel::Warning);
        let said = Text::Message(note.text.clone().expect("una chiave"));
        // Il rapporto lo compone il client, col catalogo delle righe.
        let catalogs = fub_importers::notes::catalog();
        assert_eq!(compose(&catalogs, "en", &said, "en"), *why);
        assert_ne!(compose(&catalogs, "en", &said, "it"), *why);
    }
}

#[test]
fn una_voce_che_resta_fuori_da_un_archivio_si_dice_sempre() {
    let entries: &[(&str, &[u8])] = &[
        ("../fuori.md", b"# Fuori"),
        ("rotta.md", b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR"),
        ("buona.md", b"# Buona"),
    ];
    for (name, bytes) in [
        ("note.zip", stored_zip(entries)),
        ("note.tar", tar(entries)),
    ] {
        let source = ImportSource::from_bytes(name, bytes);
        let report = ArchiveImport
            .import(&source, &ImportRequest::default(), &mut MemoryHost::new())
            .expect(name);
        every_failure_is_said(&report, 2);
    }
}

#[test]
fn un_elenco_di_note_di_un_altra_app_non_perde_il_testo() {
    let source = ImportSource::text_source(
        "altra.json",
        r#"{"notes":[{"title":"Spesa","body":"pane e latte"}]}"#,
    );
    let mut host = MemoryHost::new();
    let report = JsonImport
        .import(&source, &ImportRequest::apply(), &mut host)
        .unwrap();
    assert_eq!(report.documents.len(), 1);
    let text = host.read_document(&report.documents[0].doc).unwrap();
    let (_, body) = text[4..].split_once("\n---\n").unwrap();
    assert!(body.contains("pane e latte"), "{text}");
}
