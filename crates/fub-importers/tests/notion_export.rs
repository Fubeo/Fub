//! Un export di Notion («Markdown & CSV») importato come ZIP: la forma è
//! quella degli export che i tester hanno costruito sugli export veri
//! (pagine annidate con l'id, un database `.csv` con la sua cartella di
//! pagine, date in inglese, numeri, una selezione, un callout, link fra le
//! pagine). Dopo l'import: nessun doppione, nomi senza id, link che portano a
//! un file che c'è, proprietà con il loro tipo.

use std::collections::BTreeSet;

use fub_abi::format::{DocumentSource, FormatProvider, ParseContext};
use fub_abi::locale::Locale;
use fub_abi::model::{DateFormats, DocId, PropertyValue};
use fub_abi::text::{ArgValue, Strings, Text};
use fub_abi::traits::{HostQuery, IndexQuery, IndexResult, VaultRead};
use fub_abi::transfer::{ImportOutcome, ImportProvider, ImportRequest, ImportSource};
use fub_format_markdown::MarkdownProvider;
use fub_importers::ArchiveImport;
use fub_sdk::testing::MemoryHost;

const ROOT: &str = "Export-3e9d1f0a-7b2c-4d6e-8f10-a5b6c7d8e9f0";
const WELCOME: &str = "000000019c2e4a7f1b3d6e05a8c1f20d";
const SPECS: &str = "000000029c2e4a7f1b3d6e05a8c1f20d";
const CHECKOUT: &str = "000000039c2e4a7f1b3d6e05a8c1f20d";
const NOTES_A: &str = "000000049c2e4a7f1b3d6e05a8c1f20d";
const NOTES_B: &str = "000000059c2e4a7f1b3d6e05a8c1f20d";
const INVOICES: &str = "37ea6b3adaeaf63547c64825258a4400";
const INVOICE_31: &str = "93a3ea1d8a3f87fb579a09ebc9999825";
const INVOICE_32: &str = "5151d9ac79dcfbd6041e4db417d7b202";
const SCHEMA: &str = "0000000b9c2e4a7f1b3d6e05a8c1f20d";

fn export() -> Vec<(String, Vec<u8>)> {
    let text = |path: String, body: String| (format!("{ROOT}/{path}"), body.into_bytes());
    vec![
        text(
            format!("Benvenuto nel team {WELCOME}.md"),
            format!(
                "# Benvenuto nel team\n\n<aside>\n💡 Qui stanno le specifiche e le fatture.\n</aside>\n\n\
                 - Ogni fattura ha una riga nel database [Fatture](Fatture%20{INVOICES}.csv).\n\
                 - Le specifiche stanno in [Specifiche](Specifiche%20{SPECS}/Checkout%20v0%20{CHECKOUT}.md).\n\
                 - La prima fattura: [2026/031](Fatture%20{INVOICES}/Fattura%202026-031%20{INVOICE_31}.md).\n\n\
                 ![Schema del flusso](Schema%20del%20flusso%20{SCHEMA}.png)\n"
            ),
        ),
        text(
            format!("Specifiche {SPECS}.md"),
            format!(
                "# Specifiche\n\n- [Checkout v0](Specifiche%20{SPECS}/Checkout%20v0%20{CHECKOUT}.md)\n\
                 - [Note](Specifiche%20{SPECS}/Note%20{NOTES_A}.md)\n\
                 - [Note](Specifiche%20{SPECS}/Note%20{NOTES_B}.md)\n"
            ),
        ),
        text(
            format!("Specifiche {SPECS}/Checkout v0 {CHECKOUT}.md"),
            format!("# Checkout v0\n\nTorna a [Benvenuto](../Benvenuto%20nel%20team%20{WELCOME}.md).\n"),
        ),
        text(
            format!("Specifiche {SPECS}/Note {NOTES_A}.md"),
            "# Note\n\nLe prime.\n".into(),
        ),
        text(
            format!("Specifiche {SPECS}/Note {NOTES_B}.md"),
            "# Note\n\nLe seconde.\n".into(),
        ),
        text(
            format!("Fatture {INVOICES}.csv"),
            "Numero,Cliente,Importo,Stato pagamento,Emessa il,Scadenza,Pagata,Acconto,Lavori,Sollecito\n\
             Fattura 2026/031,Panificio Del Ponte,2000,Pagata,\"September 2, 2026\",\"October 2, 2026\",Yes,450,\"September 1, 2026 → September 30, 2026\",\"October 20, 2026\"\n\
             Fattura 2026/032,Cantina Rocca Alta,1500.5,Da pagare,\"October 5, 2026\",\"November 4, 2026\",No,da definire,\"October 6, 2026 9:00 AM → 1:00 PM (GMT+2)\",dopo le feste\n\
             Fattura 2026/033,Ristorante Il Fico,1800,Da pagare,\"October 8, 2026\",\"December 8, 2026\",No,,\"October 9, 2026\",\n"
                .into(),
        ),
        text(
            format!("Fatture {INVOICES}/Fattura 2026-031 {INVOICE_31}.md"),
            "# Fattura 2026/031\n\nCliente: Panificio Del Ponte\nImporto: 2000\nStato pagamento: Pagata\n\
             Emessa il: September 2, 2026\nScadenza: October 2, 2026\n\
             Lavori: September 1, 2026 → September 30, 2026\n\n\
             Imponibile, IVA esclusa. Pagamento a 30 giorni.\n"
                .into(),
        ),
        text(
            format!("Fatture {INVOICES}/Fattura 2026-032 {INVOICE_32}.md"),
            "# Fattura 2026/032\n\nCliente: Cantina Rocca Alta\nStato pagamento: Da pagare\n\n\
             Sollecitata il 10 novembre.\n"
                .into(),
        ),
        (
            format!("{ROOT}/Schema del flusso {SCHEMA}.png"),
            b"\x89PNG\r\n\x1a\nfinto".to_vec(),
        ),
    ]
}

/// Uno ZIP con le voci memorizzate (senza compressione), nomi in UTF-8.
pub(crate) fn stored_zip(entries: &[(String, Vec<u8>)]) -> Vec<u8> {
    fn crc32(data: &[u8]) -> u32 {
        let mut crc = !0u32;
        for &byte in data {
            crc ^= u32::from(byte);
            for _ in 0..8 {
                crc = if crc & 1 == 0 {
                    crc >> 1
                } else {
                    (crc >> 1) ^ 0xedb8_8320
                };
            }
        }
        !crc
    }
    let mut zip = Vec::new();
    let mut directory = Vec::new();
    for (name, data) in entries {
        let offset = zip.len() as u32;
        let crc = crc32(data);
        let size = data.len() as u32;
        let header = |out: &mut Vec<u8>, central: bool| {
            out.extend_from_slice(
                &if central { 0x0201_4b50u32 } else { 0x0403_4b50 }.to_le_bytes(),
            );
            if central {
                out.extend_from_slice(&20u16.to_le_bytes());
            }
            out.extend_from_slice(&20u16.to_le_bytes());
            out.extend_from_slice(&0x0800u16.to_le_bytes()); // nomi UTF-8
            out.extend_from_slice(&[0; 6]); // metodo, ora, data
            for value in [crc, size, size] {
                out.extend_from_slice(&value.to_le_bytes());
            }
            out.extend_from_slice(&(name.len() as u16).to_le_bytes());
            out.extend_from_slice(&0u16.to_le_bytes());
            if central {
                out.extend_from_slice(&[0; 6]); // commento, disco, attributi interni
                out.extend_from_slice(&0u32.to_le_bytes());
                out.extend_from_slice(&offset.to_le_bytes());
            }
            out.extend_from_slice(name.as_bytes());
        };
        header(&mut zip, false);
        zip.extend_from_slice(data);
        header(&mut directory, true);
    }
    let start = zip.len() as u32;
    zip.extend_from_slice(&directory);
    zip.extend_from_slice(&0x0605_4b50u32.to_le_bytes());
    zip.extend_from_slice(&[0; 4]);
    let count = entries.len() as u16;
    zip.extend_from_slice(&count.to_le_bytes());
    zip.extend_from_slice(&count.to_le_bytes());
    zip.extend_from_slice(&(directory.len() as u32).to_le_bytes());
    zip.extend_from_slice(&start.to_le_bytes());
    zip.extend_from_slice(&0u16.to_le_bytes());
    zip
}

fn every_file(host: &MemoryHost) -> BTreeSet<String> {
    match host
        .query_index(IndexQuery::Entries {
            of_kind: None,
            within: None,
            page: None,
        })
        .unwrap()
    {
        IndexResult::Entries(page) => page
            .items
            .into_iter()
            .map(|entry| entry.id.as_str().to_string())
            .collect(),
        other => panic!("off-topic answer: {}", other.kind_name()),
    }
}

fn properties(text: &str, id: &str) -> serde_json::Map<String, serde_json::Value> {
    let model = MarkdownProvider
        .parse(
            &DocumentSource::Text(text.to_string()),
            &ParseContext::obsidian(id),
        )
        .unwrap();
    model.frontmatter.0
}

fn typed(props: &serde_json::Map<String, serde_json::Value>, key: &str) -> PropertyValue {
    PropertyValue::normalize(
        props
            .get(key)
            .unwrap_or_else(|| panic!("no `{key}` in {props:?}")),
        &DateFormats::ISO,
    )
}

fn percent_decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::new();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            // `get`, not a slice: a letter of several bytes after the `%`
            // must not panic.
            if let Some(Ok(byte)) = text
                .get(i + 1..i + 3)
                .map(|pair| u8::from_str_radix(pair, 16))
            {
                out.push(byte);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8(out).unwrap()
}

/// Le destinazioni relative dei link Markdown di una nota.
fn relative_links(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut rest = text;
    while let Some(at) = rest.find("](") {
        rest = &rest[at + 2..];
        let end = rest.find(')').unwrap();
        let dest = &rest[..end];
        if !dest.contains("://") {
            out.push(dest.split('#').next().unwrap().to_string());
        }
        rest = &rest[end..];
    }
    out
}

fn resolve(from: &str, dest: &str) -> String {
    let mut parts: Vec<&str> = from.split('/').collect();
    parts.pop();
    let decoded = percent_decode(dest);
    for component in decoded.split('/') {
        match component {
            ".." => {
                parts.pop();
            }
            "." | "" => {}
            other => parts.push(other),
        }
    }
    parts.join("/")
}

#[test]
fn a_notion_export_becomes_a_clean_linked_vault() {
    let source = ImportSource::from_bytes("Esportazione Notion.zip", stored_zip(&export()));
    let request = ImportRequest::apply().into_folder("Da Notion");
    let mut host = MemoryHost::new();
    let preview = ArchiveImport
        .import(
            &source,
            &ImportRequest::preview().into_folder("Da Notion"),
            &mut host,
        )
        .unwrap();
    assert!(every_file(&host).is_empty(), "a preview writes nothing");
    let report = ArchiveImport.import(&source, &request, &mut host).unwrap();
    assert_eq!(preview.documents, report.documents);
    assert!(
        report
            .documents
            .iter()
            .all(|d| d.outcome == ImportOutcome::Created),
        "{:#?}",
        report.documents
    );

    // Nomi puliti: niente id, niente cartella `Export-…`, titoli uguali
    // distinti, la barra del titolo tolta dal solo nome del file.
    let files = every_file(&host);
    let expected: BTreeSet<String> = [
        "Benvenuto nel team.md",
        "Specifiche.md",
        "Specifiche/Checkout v0.md",
        "Specifiche/Note.md",
        "Specifiche/Note 2.md",
        "Fatture.csv",
        "Fatture/Fattura 2026-031.md",
        "Fatture/Fattura 2026-032.md",
        "Fatture/Fattura 2026-033.md",
        "Schema del flusso.png",
    ]
    .into_iter()
    .map(|name| format!("Da Notion/{name}"))
    .collect();
    assert_eq!(files, expected);

    // Nessun doppione: una nota per riga del database, e il CSV resta file.
    let rows: Vec<&String> = files
        .iter()
        .filter(|f| f.starts_with("Da Notion/Fatture/"))
        .collect();
    assert_eq!(rows.len(), 3, "{rows:?}");

    // Ogni link relativo porta a un file che c'è.
    for file in files.iter().filter(|f| f.ends_with(".md")) {
        let text = host.read_document(&DocId::new(file.as_str())).unwrap();
        assert!(
            !text.contains("9c2e4a7f1b3d6e05a8c1f20d") && !text.contains(INVOICES),
            "an id is left in {file}:\n{text}"
        );
        for link in relative_links(&text) {
            let target = resolve(file, &link);
            assert!(
                files.contains(&target),
                "{file}: `{link}` → `{target}` is missing"
            );
        }
    }

    // Il callout di Notion è il richiamo di Fub.
    let welcome = host
        .read_document(&DocId::new("Da Notion/Benvenuto nel team.md"))
        .unwrap();
    assert!(
        welcome.contains("> [!note]\n> 💡 Qui stanno le specifiche e le fatture.\n"),
        "{welcome}"
    );
    assert!(!welcome.contains("<aside>"), "{welcome}");
    assert!(welcome.contains("[Fatture](Fatture.csv)"), "{welcome}");

    // La pagina della riga tiene il suo testo e prende le colonne del CSV
    // con il loro tipo; le righe che le ripetevano lasciano il corpo.
    let first = host
        .read_document(&DocId::new("Da Notion/Fatture/Fattura 2026-031.md"))
        .unwrap();
    assert!(first.contains("Imponibile, IVA esclusa."), "{first}");
    let body = first.rsplit("---\n").next().unwrap();
    assert!(!body.contains("Cliente: "), "{first}");
    let props = properties(&first, "Fatture/Fattura 2026-031.md");
    assert_eq!(typed(&props, "Importo"), PropertyValue::Number(2000.0));
    assert_eq!(typed(&props, "Pagata"), PropertyValue::Bool(true));
    assert_eq!(
        typed(&props, "Cliente"),
        PropertyValue::Text("Panificio Del Ponte".into())
    );
    assert_eq!(
        typed(&props, "Stato pagamento"),
        PropertyValue::Text("Pagata".into())
    );
    match typed(&props, "Scadenza") {
        PropertyValue::Date(date) => {
            assert_eq!((date.year, date.month, date.day), (2026, 10, 2))
        }
        other => panic!("Scadenza is {other:?}"),
    }
    // Un intervallo di Notion dà l'inizio nella colonna e la fine accanto,
    // due date che la linea del tempo della Base legge.
    let day = |key: &str| match typed(&props, key) {
        PropertyValue::Date(date) => (date.year, date.month, date.day),
        other => panic!("{key} is {other:?}"),
    };
    assert_eq!(day("Lavori"), (2026, 9, 1));
    assert_eq!(day("Lavori fine"), (2026, 9, 30));
    assert!(!body.contains("Lavori: "), "{first}");
    // Una colonna con un valore che non si legge resta testo, intera.
    assert_eq!(typed(&props, "Acconto"), PropertyValue::Text("450".into()));
    assert_eq!(
        typed(&props, "Sollecito"),
        PropertyValue::Text("October 20, 2026".into())
    );
    assert!(
        !props.contains_key("Numero"),
        "the title is the name: {props:?}"
    );

    let second = host
        .read_document(&DocId::new("Da Notion/Fatture/Fattura 2026-032.md"))
        .unwrap();
    assert!(second.contains("Sollecitata il 10 novembre."), "{second}");
    let props = properties(&second, "Fatture/Fattura 2026-032.md");
    assert_eq!(typed(&props, "Importo"), PropertyValue::Number(1500.5));
    assert_eq!(
        typed(&props, "Acconto"),
        PropertyValue::Text("da definire".into())
    );
    // L'ora e il fuso che Notion scrive restano: l'ora com'è, il fuso come
    // offset.
    assert!(
        second.contains("Lavori: 2026-10-06T09:00+02:00\nLavori fine: 2026-10-06T13:00+02:00\n"),
        "{second}"
    );
    match typed(&props, "Lavori fine") {
        PropertyValue::Date(date) => {
            let time = date.time.expect("the end keeps its hour");
            assert_eq!((time.hour, time.offset_minutes), (13, Some(120)));
        }
        other => panic!("Lavori fine is {other:?}"),
    }

    // La riga senza pagina nasce dal CSV, col titolo intero nell'H1.
    let third = host
        .read_document(&DocId::new("Da Notion/Fatture/Fattura 2026-033.md"))
        .unwrap();
    assert!(third.contains("# Fattura 2026/033\n"), "{third}");
    let props = properties(&third, "Fatture/Fattura 2026-033.md");
    match typed(&props, "Scadenza") {
        PropertyValue::Date(date) => {
            assert_eq!((date.year, date.month, date.day), (2026, 12, 8))
        }
        other => panic!("Scadenza is {other:?}"),
    }
    assert!(
        !props.contains_key("Acconto"),
        "an empty cell is no property"
    );

    // Il CSV entra identico, e il rapporto dice che cosa è successo.
    let csv = host
        .read_document(&DocId::new("Da Notion/Fatture.csv"))
        .unwrap();
    assert!(csv.starts_with("Numero,Cliente,Importo"));
    let log: Vec<&str> = report.log.iter().map(|n| n.message.as_str()).collect();
    assert!(
        log.iter()
            .any(|m| m.contains("3 rows, 2 joined with their page, 1 from the CSV alone")),
        "{log:#?}"
    );
    assert!(
        log.iter()
            .any(|m| m.contains("dates: `Emessa il`, `Scadenza`, `Lavori`")),
        "{log:#?}"
    );
    assert!(
        log.iter().any(|m| m.contains(
            "column `Lavori` has date ranges: the start stays in `Lavori`, the end goes in `Lavori fine`"
        )),
        "{log:#?}"
    );
    assert!(
        log.iter().any(|m| m.contains(
            "column `Sollecito` stays text: 1 of 2 values are not a Notion date (such as `dopo le feste`)"
        )),
        "{log:#?}"
    );
}

#[test]
fn a_plain_archive_keeps_its_names_and_its_markdown() {
    // Un nome con 32 cifre ma senza pagine né database di Notion non c'è:
    // l'archivio comune resta com'era, `<aside>` compreso.
    let entries = vec![(
        "cartella/nota.md".to_string(),
        b"<aside>\nresta\n</aside>\n[x](altra%20nota.md)\n".to_vec(),
    )];
    let source = ImportSource::from_bytes("a.zip", stored_zip(&entries));
    let mut host = MemoryHost::new();
    ArchiveImport
        .import(&source, &ImportRequest::apply(), &mut host)
        .unwrap();
    let text = host.read_document(&DocId::new("cartella/nota.md")).unwrap();
    assert_eq!(text, "<aside>\nresta\n</aside>\n[x](altra%20nota.md)\n");
}

#[test]
fn rows_past_the_note_limit_are_said_not_dropped() {
    // Un database più grande del tetto delle note di un import: il CSV entra
    // intero, le righe che non diventano note si dicono nel rapporto.
    let limit = fub_importers::common::MAX_DOCS_PER_IMPORT;
    let mut csv = String::from("Nome,Valore\n");
    for n in 0..=limit {
        csv.push_str(&format!("Riga {n},{n}\n"));
    }
    let entries = vec![(format!("{ROOT}/Grande {INVOICES}.csv"), csv.into_bytes())];
    let source = ImportSource::from_bytes("Grande.zip", stored_zip(&entries));
    let mut host = MemoryHost::new();
    let report = ArchiveImport
        .import(&source, &ImportRequest::preview(), &mut host)
        .unwrap();
    assert_eq!(report.documents.len(), limit);
    assert!(report.documents[0].doc.as_str().ends_with("Grande.csv"));
    let warning = report
        .log
        .iter()
        .find(|note| note.message.contains("stay only in its CSV"))
        .expect("the rows left out are reported");
    // Il CSV e 9 999 righe entrano: ne restano fuori 2.
    assert!(warning.message.contains("; 2 rows"), "{}", warning.message);
    // La stessa frase arriva come chiave con i suoi argomenti, e si legge in
    // italiano col catalogo degli importatori.
    let said = warning.text.as_ref().expect("the warning carries its key");
    assert_eq!(said.key, "transfer.archive.database_rows_left_out");
    let arg = |name: &str| {
        said.args
            .iter()
            .find(|arg| arg.name == name)
            .map(|arg| arg.value.clone())
    };
    assert_eq!(arg("rows"), Some(ArgValue::Int(2)));
    assert_eq!(arg("limit"), Some(ArgValue::Int(limit as i64)));
    let catalogs = fub_importers::notes::catalog();
    let locale = Locale {
        language: "it".to_string(),
        ..Locale::default()
    };
    let italian = Strings::new(&catalogs, "en", &locale).render(&Text::Message(said.clone()));
    assert_eq!(
        italian,
        format!(
            "L'importazione si è fermata a {limit} note: 2 righe di questo database restano soltanto nel suo CSV"
        )
    );
}

// IMP-712: i due CSV dei tester, con colonne accentate («Città») e con spazi
// («Stato di lettura», «Data di lettura»).
const PLACES: &str =
    "Nome,Città,Priorita,Stato\nAlfa,Milano,Alta,Da fare\nBeta,Torino,Bassa,Fatto\n";
const READINGS: &str = "Titolo,Autori,Anno,Stato di lettura,Data di lettura,Argomento\n\
     \"Ferrante 2021, helmet in Daphnia magna\",Ferrante,2021,Letto,2026-10-02,Plasticità\n\
     Rinaldi 2023,Rinaldi,2023,Da leggere,,Norme di reazione\n";

/// Le note scritte da un import, col loro testo.
fn written_notes(
    host: &MemoryHost,
    report: &fub_abi::transfer::ImportReport,
) -> Vec<(String, String)> {
    report
        .documents
        .iter()
        .filter(|entry| entry.doc.as_str().ends_with(".md"))
        .map(|entry| {
            let text = host.read_document(&entry.doc).unwrap();
            (entry.doc.as_str().to_string(), text)
        })
        .collect()
}

/// Ogni colonna è una proprietà riletta col suo nome intero, e il corpo non
/// ha sezioni `## colonna`.
fn assert_columns_are_properties(
    notes: &[(String, String)],
    row_title: &str,
    expected: &[(&str, serde_json::Value)],
) {
    let (id, text) = notes
        .iter()
        .find(|(id, _)| id.contains(row_title))
        .unwrap_or_else(|| panic!("no note for `{row_title}` in {notes:?}"));
    let props = properties(text, id);
    for (key, value) in expected {
        assert_eq!(props.get(*key), Some(value), "`{key}` in {id}:\n{text}");
    }
    let body = text.splitn(3, "---\n").nth(2).unwrap_or(text);
    for (key, _) in expected {
        assert!(
            !body.contains(&format!("## {key}")),
            "`{key}` in the body of {id}:\n{text}"
        );
    }
}

/// Lo stesso CSV da solo, in un archivio comune (come il file di prova del
/// tester 5) e come database di un export di Notion.
fn import_every_way(name: &str, csv: &str) -> Vec<Vec<(String, String)>> {
    let mut out = Vec::new();
    let mut host = MemoryHost::new();
    let report = fub_importers::csv::CsvImport
        .import(
            &ImportSource::text_source(format!("{name}.csv"), csv),
            &ImportRequest::apply(),
            &mut host,
        )
        .unwrap();
    out.push(written_notes(&host, &report));
    for (zip_name, path) in [
        ("Prova.zip", format!("Prova/{name}.csv")),
        (
            "Esportazione Notion.zip",
            format!("{ROOT}/{name} {INVOICES}.csv"),
        ),
    ] {
        let mut host = MemoryHost::new();
        let entries = vec![(path, csv.as_bytes().to_vec())];
        let report = ArchiveImport
            .import(
                &ImportSource::from_bytes(zip_name, stored_zip(&entries)),
                &ImportRequest::apply(),
                &mut host,
            )
            .unwrap();
        out.push(written_notes(&host, &report));
    }
    out
}

#[test]
fn accented_and_spaced_columns_are_properties_in_every_csv_import() {
    use serde_json::json;
    for notes in import_every_way("Luoghi", PLACES) {
        assert_columns_are_properties(
            &notes,
            "Alfa",
            &[
                ("Città", json!("Milano")),
                ("Priorita", json!("Alta")),
                ("Stato", json!("Da fare")),
            ],
        );
        assert_columns_are_properties(&notes, "Beta", &[("Città", json!("Torino"))]);
    }
    for notes in import_every_way("Letture", READINGS) {
        assert_columns_are_properties(
            &notes,
            "Ferrante 2021",
            &[
                ("Autori", json!("Ferrante")),
                ("Anno", json!(2021)),
                ("Stato di lettura", json!("Letto")),
                ("Data di lettura", json!("2026-10-02")),
                ("Argomento", json!("Plasticità")),
            ],
        );
        assert_columns_are_properties(
            &notes,
            "Rinaldi 2023",
            &[
                ("Anno", json!(2023)),
                ("Stato di lettura", json!("Da leggere")),
            ],
        );
    }
}

// Un numero entra come numero solo se tutta la colonna lo è: gli zeri in
// testa, un CAP di Roma, una cella che non è un numero tengono la colonna
// testo, intera; una cella vuota non cambia il tipo della colonna.
#[test]
fn a_column_becomes_numbers_only_when_every_value_is_one() {
    use serde_json::json;
    let csv = "Nome,Voto,Codice,CAP,Misto,Prezzo,Negativo,Lungo\n\
               Alfa,4,007,00184,12,1500.5,-3,1234567890123456\n\
               Beta,,12,20121,n/d,2,0,1\n\
               Gamma,5,3,10121,7,0.25,-0.5,2\n";
    for notes in import_every_way("Numeri", csv) {
        assert_columns_are_properties(
            &notes,
            "Alfa",
            &[
                ("Voto", json!(4)),
                ("Codice", json!("007")),
                ("CAP", json!("00184")),
                ("Misto", json!("12")),
                ("Prezzo", json!(1500.5)),
                ("Negativo", json!(-3)),
                ("Lungo", json!("1234567890123456")),
            ],
        );
        assert_columns_are_properties(
            &notes,
            "Beta",
            &[
                ("Codice", json!("12")),
                ("CAP", json!("20121")),
                ("Misto", json!("n/d")),
            ],
        );
        assert_columns_are_properties(
            &notes,
            "Gamma",
            &[("Voto", json!(5)), ("Negativo", json!(-0.5))],
        );
    }
}

/// Notion mette accanto al CSV con tutte le voci quello della vista: le righe
/// entrano una volta sola, e la vista resta un file.
#[test]
fn il_csv_della_vista_non_raddoppia_le_righe() {
    let imported = |entries: &[(String, Vec<u8>)]| {
        let mut host = MemoryHost::new();
        let report = ArchiveImport
            .import(
                &ImportSource::from_bytes("export.zip", stored_zip(entries)),
                &ImportRequest::apply(),
                &mut host,
            )
            .unwrap();
        report
            .documents
            .iter()
            .map(|d| d.doc.as_str().to_string())
            .collect::<BTreeSet<String>>()
    };
    let notes = |docs: &BTreeSet<String>| -> Vec<String> {
        docs.iter()
            .filter(|d| d.ends_with(".md"))
            .cloned()
            .collect()
    };
    let single = export();
    let alone = imported(&single);
    let at = single
        .iter()
        .position(|(name, _)| name.ends_with(&format!("Fatture {INVOICES}.csv")))
        .unwrap();
    let view = single[at].clone();
    let all = (view.0.replace(".csv", "_all.csv"), view.1.clone());
    for view_first in [true, false] {
        let mut both = single.clone();
        both.insert(if view_first { at + 1 } else { at }, all.clone());
        let docs = imported(&both);
        assert_eq!(notes(&docs), notes(&alone), "vista prima: {view_first}");
        assert_eq!(
            docs.iter().filter(|d| d.ends_with(".csv")).count(),
            2,
            "{docs:?}"
        );
    }
}

/// La seconda parte di un export diviso può avere soltanto immagini: la
/// cartella `Export-…` basta a riconoscerla, e gli id lasciano i nomi.
#[test]
fn una_parte_di_sole_immagini_e_ancora_un_export() {
    let top = "Export-0f3c1d2e-4a5b-6c7d-8e9f-0a1b2c3d4e5f";
    let page = "Schema del flusso 0123456789abcdef0123456789abcdef";
    let entries = vec![(format!("{top}/{page}/disegno.png"), b"PNG".to_vec())];
    let mut host = MemoryHost::new();
    let report = ArchiveImport
        .import(
            &ImportSource::from_bytes("export.zip", stored_zip(&entries)),
            &ImportRequest::apply(),
            &mut host,
        )
        .unwrap();
    let doc = report.documents[0].doc.as_str();
    assert!(doc.ends_with("Schema del flusso/disegno.png"), "{doc}");
    assert!(!doc.contains("Export-"), "{doc}");
}
