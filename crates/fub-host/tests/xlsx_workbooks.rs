//! **Le cartelle di Excel alle porte dei documenti della shell.**
//!
//! Leggere un `.xlsx` dà il giornale vuoto con la revisione dei byte; la
//! griglia si apre sui byte, e scrivere il giornale lo innesta, mentre ciò che
//! non si innesta si rifiuta con la sua specie e il file resta. Qui si prova
//! attraverso l'host vero, con il codec vero e un file vero sul disco: che il
//! kernel indicizzi la cartella con il provider a byte, che una cartella
//! cifrata o un file che non è una cartella lo dicano, e che il Markdown
//! accanto non cambi.

#![cfg(feature = "xlsx")]

use std::io::{Cursor, Write};

use camino::Utf8PathBuf;
use fub_abi::edit::{Revision, WriteBase};
use fub_abi::grid::{GridApplyRequest, GridCellKey, GridCellPatch, GridWindowRequest};
use fub_abi::model::DocId;
use fub_abi::{GridBytesCell, GridCommand, GridJournal, GridValue, PluginError};
use fub_format_xlsx::grid::XLSX_GRID_SURFACE;
use fub_host::resources::{ResourceReuse, ResourceWrite};
use fub_host::Host;

struct Vault {
    _config: tempfile::TempDir,
    _dir: tempfile::TempDir,
    root: Utf8PathBuf,
    host: Host,
}

impl Vault {
    fn with(files: &[(&str, &[u8])]) -> Self {
        let dir = tempfile::tempdir().expect("tempdir");
        let root = Utf8PathBuf::from_path_buf(dir.path().canonicalize().unwrap()).expect("utf8");
        for (name, bytes) in files {
            let path = root.join(name);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, bytes).unwrap();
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
}

const NS: &str = r#"xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships""#;
const R: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

/// Una cartella di un foglio con questi dati, scritta a mano.
fn xlsx(sheet_data: &str) -> Vec<u8> {
    let files = [
        (
            "[Content_Types].xml",
            r#"<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>"#.to_string(),
        ),
        (
            "_rels/.rels",
            format!(r#"<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="{R}/officeDocument" Target="xl/workbook.xml"/></Relationships>"#),
        ),
        (
            "xl/workbook.xml",
            format!(r#"<?xml version="1.0" encoding="UTF-8"?><workbook {NS}><sheets><sheet name="Conti" sheetId="1" r:id="rId1"/></sheets></workbook>"#),
        ),
        (
            "xl/_rels/workbook.xml.rels",
            format!(r#"<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="{R}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>"#),
        ),
        (
            "xl/worksheets/sheet1.xml",
            format!(r#"<?xml version="1.0" encoding="UTF-8"?><worksheet {NS}><sheetData>{sheet_data}</sheetData></worksheet>"#),
        ),
    ];
    let mut writer = zip::ZipWriter::new(Cursor::new(Vec::new()));
    for (name, text) in files {
        writer
            .start_file(name, zip::write::SimpleFileOptions::default())
            .unwrap();
        writer.write_all(text.as_bytes()).unwrap();
    }
    writer.finish().unwrap().into_inner()
}

fn conti() -> Vec<u8> {
    xlsx(
        r#"<row r="1"><c r="A1" t="inlineStr"><is><t>Affitto</t></is></c><c r="B1"><v>800</v></c></row><row r="2"><c r="A2" cm="1"><f t="array" ref="A2:A3">_xlfn.SEQUENCE(2)</f><v>1</v></c></row><row r="3"><c r="A3"><v>2</v></c></row>"#,
    )
}

fn key(row: u32, column: u32) -> GridCellKey {
    GridCellKey {
        sheet: "s1".into(),
        row: format!("r{row}"),
        column: format!("c{column}"),
    }
}

/// Le celle del file com'è sul disco, lette dalla griglia con un giornale
/// vuoto.
fn on_disk_cells(vault: &Vault, id: &DocId) -> Vec<GridBytesCell> {
    let (_, revision) = vault.host.read_document(None, id).unwrap();
    let session = vault
        .host
        .grid_bytes_open(None, XLSX_GRID_SURFACE, id, "", revision)
        .unwrap();
    let window = vault
        .host
        .grid_bytes_window(
            None,
            XLSX_GRID_SURFACE,
            &session.instance,
            GridWindowRequest {
                revision: session.revision.clone(),
                sheet: "s1".into(),
                row_start: 0,
                row_count: 3,
                column_start: 0,
                column_count: 2,
                known_media: Vec::new(),
            },
        )
        .unwrap();
    vault
        .host
        .grid_bytes_close(None, XLSX_GRID_SURFACE, &session.instance)
        .unwrap();
    window.cells
}

fn cell(cells: &[GridBytesCell], row: u32, column: u32) -> &GridBytesCell {
    let key = key(row, column);
    cells.iter().find(|cell| cell.key == key).unwrap()
}

fn message_key(error: &PluginError) -> Option<&str> {
    match error {
        PluginError::PermissionDenied(message) | PluginError::BadArgs(message) => {
            message.as_message().map(|m| m.key.as_str())
        }
        _ => None,
    }
}

#[test]
fn si_legge_come_giornale_vuoto_con_la_revisione_dei_byte() {
    let vault = Vault::with(&[("Conti.xlsx", &conti())]);
    let (text, revision, format) = vault
        .host
        .read_document_with_format(None, &DocId::new("Conti.xlsx"))
        .unwrap();
    assert_eq!(format.unwrap().descriptor.id, "xlsx");
    assert_eq!(text, "", "il testo di una cartella è il suo giornale");
    assert_eq!(revision, Revision::of_bytes(&vault.on_disk("Conti.xlsx")));
    let surface = vault
        .host
        .grid_surfaces(None)
        .unwrap()
        .into_iter()
        .find(|spec| spec.id == XLSX_GRID_SURFACE)
        .expect("la superficie delle cartelle è registrata");
    assert_eq!(
        (surface.format.as_str(), surface.protocol_version),
        ("xlsx", 2)
    );
    // Il kernel indicizza lo stesso file con il provider a byte.
    let model = format!(
        "{:?}",
        vault
            .host
            .read_model(None, &DocId::new("Conti.xlsx"))
            .unwrap()
            .body
    );
    assert!(model.contains("Affitto"), "{model}");
}

#[test]
fn la_griglia_si_apre_sui_byte_e_salvare_innesta_il_giornale() {
    let vault = Vault::with(&[("Conti.xlsx", &conti())]);
    let id = DocId::new("Conti.xlsx");
    let before = vault.on_disk("Conti.xlsx");
    let (journal, revision) = vault.host.read_document(None, &id).unwrap();
    let session = vault
        .host
        .grid_bytes_open(None, XLSX_GRID_SURFACE, &id, &journal, revision.clone())
        .unwrap();
    let cells = on_disk_cells(&vault, &id);
    let b1 = cell(&cells, 0, 1);
    assert_eq!(
        (b1.input.as_str(), &b1.value),
        ("800", &GridValue::Number(800.0))
    );
    assert_eq!(cell(&cells, 2, 0).lock.as_deref(), Some("spill"));

    let commit = vault
        .host
        .grid_bytes_apply(
            None,
            XLSX_GRID_SURFACE,
            &session.instance,
            GridApplyRequest {
                revision: session.revision.clone(),
                patches: vec![GridCellPatch {
                    cell: key(0, 1),
                    before: Some("800".into()),
                    after: "900".into(),
                }],
            },
        )
        .unwrap();
    vault
        .host
        .grid_bytes_close(None, XLSX_GRID_SURFACE, &session.instance)
        .unwrap();
    let journal = commit.edit.inserted;
    // Il disco non è cambiato: il giornale vive nel testo del documento.
    assert_eq!(vault.on_disk("Conti.xlsx"), before);

    let saved = vault
        .host
        .write_document(None, &id, &journal, WriteBase::DescendsFrom(revision))
        .unwrap();
    let after = vault.on_disk("Conti.xlsx");
    assert_eq!(saved, Revision::of_bytes(&after));
    let cells = on_disk_cells(&vault, &id);
    assert_eq!(cell(&cells, 0, 1).value, GridValue::Number(900.0));
    assert_eq!(cell(&cells, 0, 0).value, GridValue::Text("Affitto".into()));
    assert_eq!(cell(&cells, 2, 0).value, GridValue::Number(2.0));
    assert_eq!(
        std::fs::read_to_string(vault.root.join("Nota.md")).unwrap(),
        "# Nota\n"
    );

    // Lo stesso giornale sui byte salvati è già applicato, e un giornale
    // vuoto non scrive.
    for text in [journal.as_str(), ""] {
        assert_eq!(
            vault
                .host
                .write_document(None, &id, text, WriteBase::DescendsFrom(saved.clone()))
                .unwrap(),
            saved
        );
        assert_eq!(vault.on_disk("Conti.xlsx"), after);
    }
    // Su una base vecchia la griglia non si apre e il giornale non si salva.
    let old = Revision::of_bytes(&before);
    assert!(matches!(
        vault
            .host
            .grid_bytes_open(None, XLSX_GRID_SURFACE, &id, "", old.clone()),
        Err(PluginError::Conflict(_))
    ));
    assert!(matches!(
        vault
            .host
            .write_document(None, &id, &journal, WriteBase::DescendsFrom(old)),
        Err(PluginError::Conflict(_))
    ));
    assert_eq!(vault.on_disk("Conti.xlsx"), after);
}

#[test]
fn un_giornale_di_comandi_riscrive_la_cartella() {
    let file = xlsx(r#"<row r="1"><c r="A1"><v>7</v></c><c r="B1"><f>A1*2</f><v>14</v></c></row>"#);
    let vault = Vault::with(&[("Conti.xlsx", &file)]);
    let id = DocId::new("Conti.xlsx");
    let revision = Revision::of_bytes(&vault.on_disk("Conti.xlsx"));
    let command = |id: &str, params: &str| GridCommand {
        id: id.into(),
        params: params.into(),
        sheet: "s1".into(),
        selection: "A1".into(),
        active: "A1".into(),
    };
    let mut journal = GridJournal::new();
    journal
        .push_command(command("home.insertRows", "{}"))
        .unwrap();
    journal
        .push_command(command(
            "range.setValues",
            r#"{"range":"A1","values":[["'testa"]]}"#,
        ))
        .unwrap();
    vault
        .host
        .write_document(
            None,
            &id,
            &journal.to_text(),
            WriteBase::DescendsFrom(revision),
        )
        .unwrap();
    // Il file riscritto si rilegge con la riga inserita e la formula
    // spostata.
    let cells = on_disk_cells(&vault, &id);
    assert_eq!(cell(&cells, 0, 0).input, "testa");
    assert_eq!(cell(&cells, 1, 0).value, GridValue::Number(7.0));
    assert_eq!(cell(&cells, 1, 1).input, "=A2*2");
    assert_eq!(cell(&cells, 1, 1).value, GridValue::Number(14.0));
}

#[test]
fn ciò_che_non_si_innesta_si_rifiuta_e_il_file_resta() {
    let vault = Vault::with(&[("Conti.xlsx", &conti())]);
    let id = DocId::new("Conti.xlsx");
    let before = vault.on_disk("Conti.xlsx");
    let revision = Revision::of_bytes(&before);
    let journal = |key: GridCellKey, before: &str, after: &str| {
        let mut journal = GridJournal::new();
        journal.record(key, before.into(), after.into()).unwrap();
        journal.to_text()
    };
    // Una cella versata da una formula dinamica è bloccata.
    let locked = vault.host.write_document(
        None,
        &id,
        &journal(key(2, 0), "2", "5"),
        WriteBase::DescendsFrom(revision.clone()),
    );
    assert!(
        matches!(locked, Err(PluginError::PermissionDenied(_))),
        "{locked:?}"
    );
    // Un testo che non è un giornale.
    let malformed = vault.host.write_document(
        None,
        &id,
        "# non è un giornale",
        WriteBase::DescendsFrom(revision.clone()),
    );
    assert_eq!(
        malformed.as_ref().err().and_then(message_key),
        Some("host.xlsx.journal"),
        "{malformed:?}"
    );
    assert_eq!(
        vault.on_disk("Conti.xlsx"),
        before,
        "il file resta byte per byte"
    );

    // Una cartella che non c'è non nasce da un giornale.
    let created = vault.host.write_document(
        None,
        &DocId::new("Nuova.xlsx"),
        &journal(key(0, 0), "", "1"),
        WriteBase::Dictated,
    );
    assert_eq!(
        created.as_ref().err().and_then(message_key),
        Some("host.xlsx.missing"),
        "{created:?}"
    );
    assert!(!vault.root.join("Nuova.xlsx").exists());

    // La superficie delle cartelle non apre una nota.
    let nota = DocId::new("Nota.md");
    let (_, nota_revision) = vault.host.read_document(None, &nota).unwrap();
    assert!(matches!(
        vault
            .host
            .grid_bytes_open(None, XLSX_GRID_SURFACE, &nota, "", nota_revision),
        Err(PluginError::BadArgs(_))
    ));
}

#[test]
fn i_byte_della_shell_non_coprono_una_cartella_ma_ne_creano_una() {
    let vault = Vault::with(&[("Conti.xlsx", &conti())]);
    let id = DocId::new("Conti.xlsx");
    let before = vault.on_disk("Conti.xlsx");
    let revision = Revision::of_bytes(&before);
    let written = vault.host.resource_write(
        None,
        &id,
        b"{\"version\":1}",
        Some(revision),
        ResourceReuse::Never,
    );
    let Err(PluginError::PermissionDenied(message)) = &written else {
        panic!("{written:?}");
    };
    assert_eq!(
        message.as_message().map(|m| m.key.as_str()),
        Some("host.xlsx.readonly")
    );
    assert_eq!(vault.on_disk("Conti.xlsx"), before);
    // Una cartella nuova, scaricata o incollata, si deposita come ogni file.
    let created = vault
        .host
        .resource_write(
            None,
            &DocId::new("Copia.xlsx"),
            &before,
            None,
            ResourceReuse::Never,
        )
        .unwrap();
    assert_eq!(created.revision, Revision::of_bytes(&before));
    assert_eq!(vault.on_disk("Copia.xlsx"), before);
}

#[test]
fn una_cartella_cifrata_o_un_file_che_non_lo_è_si_dicono() {
    // Un CSV con il nome di una cartella, e un compound file cifrato.
    let mut encrypted = vec![0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1];
    encrypted.extend("EncryptedPackage".encode_utf16().flat_map(u16::to_le_bytes));
    let vault = Vault::with(&[("Finto.xlsx", b"a,b\n1,2\n"), ("Chiuso.xlsx", &encrypted)]);
    let read = |name: &str| {
        vault
            .host
            .read_document_with_format(None, &DocId::new(name))
    };
    let Err(PluginError::BadArgs(message)) = read("Finto.xlsx") else {
        panic!("{:?}", read("Finto.xlsx"));
    };
    assert_eq!(
        message.as_message().map(|m| m.key.as_str()),
        Some("host.xlsx.not_xlsx")
    );
    let Err(PluginError::PermissionDenied(message)) = read("Chiuso.xlsx") else {
        panic!("{:?}", read("Chiuso.xlsx"));
    };
    assert_eq!(
        message.as_message().map(|m| m.key.as_str()),
        Some("host.xlsx.encrypted")
    );
}

/// L'esito del prossimo job di trasferimento finito.
fn transfer_done(events: &fub_kernel::bus::Subscription) -> Result<serde_json::Value, PluginError> {
    loop {
        let notice = events
            .recv_timeout(std::time::Duration::from_secs(30))
            .expect("the job ends");
        if let fub_abi::Event::JobDone { job, result, .. } = notice.event {
            if job == "import.transfer" {
                return result;
            }
        }
    }
}

#[test]
fn esportare_in_pdf_accoda_l_export_e_la_cartella_resta() {
    let vault = Vault::with(&[("Conti.xlsx", &conti())]);
    let before = vault.on_disk("Conti.xlsx");
    let events = vault.host.subscribe(None).unwrap();
    vault
        .host
        .invoke_user_command(
            None,
            "xlsx.export-pdf",
            serde_json::json!({"doc": "Conti.xlsx", "sheets": "all"}),
            fub_abi::InvokeMode::Apply,
        )
        .expect("the command queues the export");
    let report: fub_abi::transfer::ExportReport =
        serde_json::from_value(transfer_done(&events).expect("the export runs")).unwrap();
    assert_eq!(report.artifacts.len(), 1);
    assert_eq!(report.artifacts[0].path, "Conti.pdf");
    assert_eq!(report.artifacts[0].media_type, "application/pdf");
    assert!(report.artifacts[0]
        .as_bytes()
        .unwrap()
        .starts_with(b"%PDF-"));
    assert!(report
        .log
        .iter()
        .all(|note| note.entry.as_deref() == Some("Conti.xlsx")));
    assert_eq!(vault.on_disk("Conti.xlsx"), before);
}

/// Una formula salvata senza valore si stampa con il valore del motore, e la
/// cartella sul disco resta uguale byte per byte: la stampa legge soltanto.
#[test]
fn il_pdf_calcola_le_formule_senza_valore_e_la_cartella_resta() {
    let senza_valore = xlsx(
        r#"<row r="1"><c r="A1"><v>800</v></c><c r="B1"><f>A1*12</f></c></row><row r="2"><c r="A2"><f>FUNZIONEINVENTATA(1)</f></c></row>"#,
    );
    let vault = Vault::with(&[("Calcoli.xlsx", &senza_valore)]);
    let before = vault.on_disk("Calcoli.xlsx");
    let events = vault.host.subscribe(None).unwrap();
    vault
        .host
        .invoke_user_command(
            None,
            "xlsx.export-pdf",
            serde_json::json!({"doc": "Calcoli.xlsx"}),
            fub_abi::InvokeMode::Apply,
        )
        .expect("the command queues the export");
    let report: fub_abi::transfer::ExportReport =
        serde_json::from_value(transfer_done(&events).expect("the export runs")).unwrap();
    let pdf = report.artifacts[0].as_bytes().unwrap();
    let needle = b"(9600) Tj";
    assert!(pdf.windows(needle.len()).any(|w| w == needle));
    // Il rapporto porta la chiave di ogni frase, che il client compone nella
    // lingua di chi guarda.
    let said = |key: &str| {
        report
            .log
            .iter()
            .any(|note| note.text.as_ref().is_some_and(|text| text.key == key))
    };
    assert!(said("xlsx.export.computed.one"), "{:?}", report.log);
    assert!(said("xlsx.export.blank.function.one"), "{:?}", report.log);
    assert_eq!(vault.on_disk("Calcoli.xlsx"), before);
}

/// «Anteprima…» del modulo mostra ciò che il modulo promette, cioè che cosa
/// la stampa non porta, e non accoda niente: prima diceva soltanto
/// «export.run: would queue import.transfer».
#[test]
fn l_anteprima_del_pdf_dice_che_cosa_la_stampa_non_porta() {
    let vault = Vault::with(&[("Conti.xlsx", &conti())]);
    let before = vault.on_disk("Conti.xlsx");
    let events = vault.host.subscribe(None).unwrap();
    let outcome = vault
        .host
        .invoke_user_command(
            None,
            "xlsx.export-pdf",
            serde_json::json!({"doc": "Conti.xlsx", "sheets": "all"}),
            fub_abi::InvokeMode::DryRun,
        )
        .expect("the preview answers");
    let fub_abi::command::CommandEffect::Plan(plan) = &outcome.effect else {
        panic!("the preview is a plan: {outcome:?}");
    };
    let summary = plan.summary.to_string();
    assert!(summary.contains("«Conti.xlsx»"), "{summary}");
    // La nota su ciò che un PDF non porta mai.
    assert!(summary.contains("formule, convalide"), "{summary}");
    assert!(!summary.contains("would queue"), "{summary}");
    assert!(plan.docs.is_empty() && plan.edits.is_empty(), "{plan:?}");
    assert!(outcome.notify.is_none(), "{outcome:?}");
    // Niente si accoda: nessun job di trasferimento parte.
    assert!(
        events
            .recv_timeout(std::time::Duration::from_millis(300))
            .map_or(true, |notice| !matches!(
                notice.event,
                fub_abi::Event::JobStarted { .. } | fub_abi::Event::JobDone { .. }
            )),
        "the preview queues nothing"
    );
    assert_eq!(vault.on_disk("Conti.xlsx"), before);
}

/// Nel campo «Cartella» si può scrivere il nome invece di sceglierlo
/// dall'elenco; un nome che non c'è, o che hanno due cartelle, si dice con una
/// frase del catalogo.
#[test]
fn la_cartella_scritta_per_nome_si_trova_o_si_dice_perche_no() {
    let vault = Vault::with(&[
        ("Conti.xlsx", &conti()),
        ("Lavoro/Spese.xlsx", &conti()),
        ("Archivio/Spese.xlsx", &conti()),
    ]);
    let preview = |name: &str| {
        vault.host.invoke_user_command(
            None,
            "xlsx.export-pdf",
            serde_json::json!({"doc": name}),
            fub_abi::InvokeMode::DryRun,
        )
    };
    let outcome = preview("conti").expect("the name names the workbook");
    let fub_abi::command::CommandEffect::Plan(plan) = &outcome.effect else {
        panic!("the preview is a plan: {outcome:?}");
    };
    assert!(
        plan.summary.to_string().contains("«Conti.xlsx»"),
        "{plan:?}"
    );
    let missing = preview("Preventivo").expect_err("no workbook is called so");
    assert!(missing.to_string().contains("«Preventivo»"), "{missing}");
    assert!(
        !missing.to_string().contains("is not an .xlsx"),
        "{missing}"
    );
    let both = preview("Spese").expect_err("two workbooks are called so");
    let both = both.to_string();
    assert!(
        both.contains("Archivio/Spese.xlsx") && both.contains("Lavoro/Spese.xlsx"),
        "{both}"
    );
}

#[test]
fn una_nota_non_si_esporta_in_pdf_come_cartella() {
    let vault = Vault::with(&[("Conti.xlsx", &conti())]);
    let refused = vault.host.invoke_user_command(
        None,
        "xlsx.export-pdf",
        serde_json::json!({"doc": "Nota.md"}),
        fub_abi::InvokeMode::Apply,
    );
    assert!(
        matches!(refused, Err(PluginError::BadArgs(_))),
        "{refused:?}"
    );
}

#[test]
fn spento_il_bundle_l_export_in_pdf_sparisce() {
    let vault = Vault::with(&[("Conti.xlsx", &conti())]);
    let listed = |vault: &Vault| {
        vault
            .host
            .commands(None)
            .unwrap()
            .into_iter()
            .any(|spec| spec.id == "xlsx.export-pdf")
    };
    assert!(listed(&vault));
    let errors = vault
        .host
        .set_plugin_enabled(None, "fub.xlsx", false)
        .expect("the bundle unmounts");
    assert!(errors.is_empty(), "{errors:?}");
    assert!(!listed(&vault));
    let request = fub_abi::transfer::ExportRequest::new(
        "xlsx.copy.pdf",
        fub_abi::transfer::ExportSelection::Documents(vec![DocId::new("Conti.xlsx")]),
    );
    let refused = vault.host.invoke_user_command(
        None,
        "export.run",
        serde_json::json!({"request_json": serde_json::to_string(&request).unwrap()}),
        fub_abi::InvokeMode::DryRun,
    );
    assert!(
        matches!(refused, Err(PluginError::BadArgs(_))),
        "{refused:?}"
    );
    // Riacceso, torna.
    let errors = vault
        .host
        .set_plugin_enabled(None, "fub.xlsx", true)
        .expect("the bundle mounts");
    assert!(errors.is_empty(), "{errors:?}");
    assert!(listed(&vault));
}

// --- «Nuovo foglio» (`sheet.create`) ----------------------------------------

fn create_sheet(
    vault: &Vault,
    args: serde_json::Value,
    mode: fub_abi::command::InvokeMode,
) -> Result<fub_abi::command::CommandOutcome, PluginError> {
    vault
        .host
        .invoke_user_command(None, "sheet.create", args, mode)
}

fn navigated(outcome: &fub_abi::command::CommandOutcome) -> DocId {
    match &outcome.effect {
        fub_abi::command::CommandEffect::Navigate { doc } => doc.clone(),
        other => panic!("un foglio creato si apre, non {other:?}"),
    }
}

#[test]
fn un_foglio_nuovo_nasce_vuoto_si_apre_e_si_salva() {
    use fub_abi::command::{CommandEffect, InvokeMode};
    use serde_json::json;

    let vault = Vault::with(&[]);
    let specs = vault.host.commands(None).unwrap();
    let spec = specs
        .iter()
        .find(|spec| spec.id == "sheet.create")
        .expect("il comando c'è con la feature `xlsx`");
    assert_eq!(spec.title.as_literal(), Some("Nuovo foglio"));

    // La prova a secco dice il nome e non scrive.
    let plan = create_sheet(&vault, json!({}), InvokeMode::DryRun).unwrap();
    let CommandEffect::Plan(plan) = &plan.effect else {
        panic!("una prova a secco risponde con un piano: {:?}", plan.effect)
    };
    assert_eq!(plan.docs, [DocId::new("Foglio senza titolo.xlsx")]);
    assert!(!vault.root.join("Foglio senza titolo.xlsx").exists());

    let outcome = create_sheet(&vault, json!({}), InvokeMode::Apply).unwrap();
    let id = navigated(&outcome);
    assert_eq!(id, DocId::new("Foglio senza titolo.xlsx"));
    assert_eq!(
        outcome.notify.as_ref().and_then(|text| text.as_literal()),
        Some("Creato il foglio «Foglio senza titolo.xlsx»")
    );

    // Il motore lo legge senza avvisi: un foglio, «Foglio1», nessuna cella.
    let bytes = vault.on_disk(id.as_str());
    let read = fub_format_xlsx::read(&bytes).unwrap();
    assert!(
        read.report.warnings.is_empty(),
        "{:?}",
        read.report.warnings
    );
    let names: Vec<_> = read
        .workbook
        .sheets
        .iter()
        .map(|sheet| sheet.name.as_str())
        .collect();
    assert_eq!(names, ["Foglio1"]);

    // La griglia lo apre e un giornale si salva sul file nato dal comando.
    let (journal, revision, format) = vault.host.read_document_with_format(None, &id).unwrap();
    assert_eq!(format.unwrap().descriptor.id, "xlsx");
    assert_eq!(
        (journal.as_str(), &revision),
        ("", &Revision::of_bytes(&bytes))
    );
    let session = vault
        .host
        .grid_bytes_open(None, XLSX_GRID_SURFACE, &id, "", revision.clone())
        .unwrap();
    let commit = vault
        .host
        .grid_bytes_apply(
            None,
            XLSX_GRID_SURFACE,
            &session.instance,
            GridApplyRequest {
                revision: session.revision.clone(),
                patches: vec![GridCellPatch {
                    cell: key(0, 0),
                    before: Some(String::new()),
                    after: "42".into(),
                }],
            },
        )
        .unwrap();
    vault
        .host
        .grid_bytes_close(None, XLSX_GRID_SURFACE, &session.instance)
        .unwrap();
    let saved = vault
        .host
        .write_document(
            None,
            &id,
            &commit.edit.inserted,
            WriteBase::DescendsFrom(revision),
        )
        .unwrap();
    assert_eq!(saved, Revision::of_bytes(&vault.on_disk(id.as_str())));
    let cells = on_disk_cells(&vault, &id);
    assert_eq!(cell(&cells, 0, 0).value, GridValue::Number(42.0));

    // Il nome successivo è il primo libero, e un nome dato va nella cartella.
    let next = navigated(&create_sheet(&vault, json!({}), InvokeMode::Apply).unwrap());
    assert_eq!(next, DocId::new("Foglio senza titolo 1.xlsx"));
    let placed = navigated(
        &create_sheet(
            &vault,
            json!({ "name": "Spese", "folder": "Casa" }),
            InvokeMode::Apply,
        )
        .unwrap(),
    );
    assert_eq!(placed, DocId::new("Casa/Spese.xlsx"));
}

#[test]
fn un_foglio_nuovo_non_prende_il_posto_di_un_file() {
    use fub_abi::command::InvokeMode;
    use serde_json::json;

    let vault = Vault::with(&[("Conti.xlsx", &conti())]);
    let before = vault.on_disk("Conti.xlsx");
    for mode in [InvokeMode::DryRun, InvokeMode::Apply] {
        let error = create_sheet(&vault, json!({ "name": "Conti" }), mode).unwrap_err();
        assert!(matches!(error, PluginError::AlreadyExists(_)), "{error:?}");
    }
    assert_eq!(vault.on_disk("Conti.xlsx"), before);
    // Una cartella con le macro non nasce vuota da qui.
    let error =
        create_sheet(&vault, json!({ "name": "Macro.xlsm" }), InvokeMode::Apply).unwrap_err();
    assert!(matches!(error, PluginError::BadArgs(_)), "{error:?}");
    assert!(!vault.root.join("Macro.xlsm").exists());
}

#[cfg(unix)]
#[test]
fn un_foglio_nuovo_in_una_cartella_in_sola_lettura_e_un_errore_tipato() {
    use fub_abi::command::InvokeMode;
    use std::os::unix::fs::PermissionsExt;

    let vault = Vault::with(&[]);
    let closed = vault.root.join("Chiusa");
    std::fs::create_dir(&closed).unwrap();
    std::fs::set_permissions(&closed, std::fs::Permissions::from_mode(0o555)).unwrap();
    // Chi gira come root scrive anche lì: la prova non dice niente.
    if std::fs::write(closed.join("sonda"), b"").is_ok() {
        std::fs::remove_file(closed.join("sonda")).unwrap();
        std::fs::set_permissions(&closed, std::fs::Permissions::from_mode(0o755)).unwrap();
        return;
    }
    let result = create_sheet(
        &vault,
        serde_json::json!({ "name": "Bozza", "folder": "Chiusa" }),
        InvokeMode::Apply,
    );
    std::fs::set_permissions(&closed, std::fs::Permissions::from_mode(0o755)).unwrap();
    // Il kernel porta a `PermissionDenied` soltanto il file in sola lettura
    // (PA T59); una cartella in cui non si crea resta la specie `Io` del
    // contratto, e il comando la passa com'è, senza leggerne la prosa.
    assert!(matches!(result, Err(PluginError::Io(_))), "{result:?}");
    assert!(!closed.join("Bozza.xlsx").exists());
}
