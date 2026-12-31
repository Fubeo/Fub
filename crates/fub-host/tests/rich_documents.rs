//! **I documenti di Word alle porte dei documenti della shell.**
//!
//! Leggere un `.docx` dà la sua proiezione con la revisione dei byte; scrivere
//! quella proiezione lo riporta ai byte con il CAS della stessa revisione. Qui
//! si prova attraverso l'host vero, con il codec vero e un file vero sul disco:
//! che il CAS protegga, che un salvataggio senza cambiamenti non scriva, che un
//! contenuto rotto non tocchi il file, e che il Markdown accanto non cambi.

#![cfg(feature = "rich")]

use camino::Utf8PathBuf;
use fub_abi::edit::{Revision, WriteBase};
use fub_abi::model::DocId;
use fub_abi::PluginError;
use fub_format_rich::projection::{Block, Inline, Layout, Look, Projection, Role};
use fub_format_rich::Codec;
use fub_host::Host;

struct Vault {
    _config: tempfile::TempDir,
    _dir: tempfile::TempDir,
    root: Utf8PathBuf,
    host: Host,
}

impl Vault {
    fn with_docx(paragraphs: &[&str]) -> Self {
        Vault::with_docx_and(paragraphs, &[])
    }

    /// Come [`Vault::with_docx`], con altri file scritti prima dell'apertura.
    fn with_docx_and(paragraphs: &[&str], others: &[(&str, Vec<u8>)]) -> Self {
        let dir = tempfile::tempdir().expect("tempdir");
        let root = Utf8PathBuf::from_path_buf(dir.path().canonicalize().unwrap()).expect("utf8");
        std::fs::write(root.join("Lettera.docx"), docx(paragraphs)).unwrap();
        for (name, bytes) in others {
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

    fn on_disk(&self) -> Vec<u8> {
        std::fs::read(self.root.join("Lettera.docx")).unwrap()
    }
}

fn lettera() -> DocId {
    DocId::new("Lettera.docx")
}

/// Un `.docx` con questi paragrafi, scritto dal codec stesso.
fn docx(paragraphs: &[&str]) -> Vec<u8> {
    let blank = fub_format_rich::blank(Codec::Docx).unwrap();
    let mut projection = Projection::from_json(
        &fub_format_rich::open(Codec::Docx, &blank)
            .unwrap()
            .projection,
    )
    .unwrap();
    projection.blocks = paragraphs.iter().map(|text| paragraph(text)).collect();
    match fub_format_rich::save(Codec::Docx, &blank, &projection.to_json().unwrap()).unwrap() {
        fub_format_rich::Saved::Bytes(bytes) => bytes,
        fub_format_rich::Saved::Unchanged => blank,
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

fn texts(projection: &Projection) -> Vec<String> {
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

#[test]
fn si_legge_come_proiezione_con_la_revisione_dei_byte() {
    let vault = Vault::with_docx(&["Cara Ada,", "ti scrivo."]);
    let (text, revision, format) = vault
        .host
        .read_document_with_format(None, &lettera())
        .unwrap();
    assert_eq!(format.unwrap().descriptor.id, "docx");
    assert_eq!(revision, Revision::of_bytes(&vault.on_disk()));
    let projection = Projection::from_json(&text).unwrap();
    assert_eq!(projection.readonly, None);
    assert_eq!(texts(&projection), ["Cara Ada,", "ti scrivo."]);
    // Il kernel indicizza lo stesso file con il provider a byte.
    let model = format!(
        "{:?}",
        vault.host.read_model(None, &lettera()).unwrap().body
    );
    assert!(model.contains("ti scrivo."), "{model}");
}

#[test]
fn scrivere_la_proiezione_salva_i_byte_e_la_rilettura_la_ritrova() {
    let vault = Vault::with_docx(&["Cara Ada,", "ti scrivo."]);
    let (text, revision, _) = vault
        .host
        .read_document_with_format(None, &lettera())
        .unwrap();
    let mut projection = Projection::from_json(&text).unwrap();
    projection.blocks.push(paragraph("A presto."));
    let saved = vault
        .host
        .write_document(
            None,
            &lettera(),
            &projection.to_json().unwrap(),
            WriteBase::DescendsFrom(revision.clone()),
        )
        .unwrap();
    assert_ne!(saved, revision);
    assert_eq!(saved, Revision::of_bytes(&vault.on_disk()));
    let (again, now, _) = vault
        .host
        .read_document_with_format(None, &lettera())
        .unwrap();
    assert_eq!(now, saved);
    assert_eq!(
        texts(&Projection::from_json(&again).unwrap()),
        ["Cara Ada,", "ti scrivo.", "A presto."]
    );
    let model = format!(
        "{:?}",
        vault.host.read_model(None, &lettera()).unwrap().body
    );
    assert!(model.contains("A presto."), "{model}");
}

#[test]
fn una_proiezione_invariata_non_scrive() {
    let vault = Vault::with_docx(&["Invariata."]);
    let before = vault.on_disk();
    let (text, revision, _) = vault
        .host
        .read_document_with_format(None, &lettera())
        .unwrap();
    let saved = vault
        .host
        .write_document(
            None,
            &lettera(),
            &text,
            WriteBase::DescendsFrom(revision.clone()),
        )
        .unwrap();
    assert_eq!(saved, revision);
    assert_eq!(vault.on_disk(), before, "il file resta byte per byte");
}

#[test]
fn un_file_cambiato_sotto_è_un_conflitto_e_non_si_tocca() {
    let vault = Vault::with_docx(&["Prima."]);
    let (text, revision, _) = vault
        .host
        .read_document_with_format(None, &lettera())
        .unwrap();
    let other = docx(&["Scritto da un altro."]);
    std::fs::write(vault.root.join("Lettera.docx"), &other).unwrap();
    let mut projection = Projection::from_json(&text).unwrap();
    projection.blocks.push(paragraph("Dopo."));
    let result = vault.host.write_document(
        None,
        &lettera(),
        &projection.to_json().unwrap(),
        WriteBase::DescendsFrom(revision),
    );
    assert!(
        matches!(result, Err(PluginError::Conflict(_))),
        "{result:?}"
    );
    assert_eq!(vault.on_disk(), other);
}

#[test]
fn un_contenuto_rotto_è_rifiutato_con_la_sua_specie_e_il_file_resta() {
    let vault = Vault::with_docx(&["Intatto."]);
    let before = vault.on_disk();
    let (_, revision, _) = vault
        .host
        .read_document_with_format(None, &lettera())
        .unwrap();
    for broken in [
        "# non è una proiezione",
        r#"{"format":"fub-rich","version":9,"blocks":[]}"#,
    ] {
        let result = vault.host.write_document(
            None,
            &lettera(),
            broken,
            WriteBase::DescendsFrom(revision.clone()),
        );
        assert!(
            matches!(result, Err(PluginError::BadArgs(_))),
            "{broken}: {result:?}"
        );
    }
    assert_eq!(vault.on_disk(), before);
}

/// Un `.docx` vuoto o rotto non si apre, e lo dice in una frase: senza il
/// gergo del codec («Could not find EOCD») e, passato dalla lingua di chi
/// guarda, come testo e non come chiave. È la frase che la superficie
/// d'errore mostra; prima arrivava alla shell come un oggetto e si leggeva
/// «[object Object]».
#[test]
fn un_docx_che_non_si_apre_lo_dice_in_una_frase() {
    let vault = Vault::with_docx(&["Intatto."]);
    let files: [(&str, &[u8]); 2] = [
        ("Vuoto.docx", b""),
        ("Finto.docx", b"solo testo, non un pacchetto"),
    ];
    for (name, bytes) in files {
        std::fs::write(vault.root.join(name), bytes).unwrap();
    }
    for (name, bytes) in files {
        let error = vault
            .host
            .read_document_with_format(None, &DocId::new(name))
            .unwrap_err();
        let error = vault.host.localized_error(None, error);
        let wire = serde_json::to_value(&error).unwrap();
        let message = wire["message"].as_str().unwrap_or_else(|| panic!("{wire}"));
        assert!(message.contains(name), "{message}");
        assert!(
            !message.contains("zip") && !message.contains("EOCD"),
            "{message}"
        );
        assert_eq!(std::fs::read(vault.root.join(name)).unwrap(), bytes);
    }
}

/// Con un `.docx` che non si apre in primo piano, i pannelli accanto si
/// disegnano: le statistiche dicono che non c'è niente da contare, i
/// collegamenti calcolano le menzioni sul nome. Prima le statistiche
/// fallivano a ogni ridisegno (un avviso «did not redraw: parse failed: rich
/// codec…» per documento) e le menzioni dicevano «Could not load this
/// section.».
#[test]
fn un_docx_che_non_si_apre_non_rompe_i_pannelli_accanto() {
    use fub_abi::session::ViewContext;
    use fub_abi::traits::ViewInstance;
    use fub_abi::ui::{UiKind, UiNode};
    fn failed(node: &UiNode) -> bool {
        matches!(node.kind, UiKind::Failed { .. }) || node.children().into_iter().any(failed)
    }
    let vault = Vault::with_docx(&["Intatto."]);
    std::fs::write(vault.root.join("Vuoto.docx"), b"").unwrap();
    let mut context = ViewContext::new("p1");
    context.doc = Some(DocId::new("Vuoto.docx"));
    vault.host.set_active_context(None, Some(context)).unwrap();
    let stats = vault
        .host
        .render_view(None, &ViewInstance::only("stats"))
        .expect("le statistiche si disegnano");
    assert_eq!(stats.key.as_deref(), Some("unreadable"), "{stats:?}");
    let links = vault
        .host
        .render_view(None, &ViewInstance::only("backlinks"))
        .expect("i collegamenti si disegnano");
    assert!(!failed(&links), "{links:?}");
}

#[test]
fn una_bozza_di_uno_schema_futuro_non_si_salva_e_resta() {
    let vault = Vault::with_docx(&["Intatto."]);
    let before = vault.on_disk();
    let (text, revision, _) = vault
        .host
        .read_document_with_format(None, &lettera())
        .unwrap();
    // Una bozza scritta da un Fub più nuovo: dati opachi di uno schema che
    // questo non legge.
    let mut draft: serde_json::Value = serde_json::from_str(&text).unwrap();
    assert_eq!(
        draft["opaque_schema"],
        fub_format_rich::projection::OPAQUE_SCHEMA
    );
    draft["opaque_schema"] = 99.into();
    let draft = draft.to_string();
    vault
        .host
        .save_draft(None, &lettera(), &draft, Some(revision.clone()), None)
        .unwrap();

    let result =
        vault
            .host
            .write_document(None, &lettera(), &draft, WriteBase::DescendsFrom(revision));
    let Err(PluginError::BadArgs(fub_abi::Text::Message(message))) = result else {
        panic!("{result:?}")
    };
    assert_eq!(message.key, "host.rich.opaque_schema");
    assert_eq!(vault.on_disk(), before);
    // La bozza resta dov'è, con i suoi dati.
    let drafts = fub_kernel::drafts::drafts_dir(&vault.root);
    let kept = std::fs::read_dir(&drafts)
        .unwrap()
        .map(|entry| std::fs::read_to_string(entry.unwrap().path()).unwrap_or_default())
        .any(|content| content.contains("opaque_schema") && content.contains("99"));
    assert!(kept, "la bozza in {drafts} c'è ancora");
}

#[test]
fn un_documento_nuovo_nasce_dalla_sua_proiezione() {
    let vault = Vault::with_docx(&["Esiste."]);
    let nuova = DocId::new("Nuova.docx");
    let mut projection = Projection::from_json(
        &vault
            .host
            .read_document_with_format(None, &lettera())
            .unwrap()
            .0,
    )
    .unwrap();
    projection.blocks = vec![paragraph("Appena nata.")];
    let revision = vault
        .host
        .write_document(
            None,
            &nuova,
            &projection.to_json().unwrap(),
            WriteBase::Dictated,
        )
        .unwrap();
    let bytes = std::fs::read(vault.root.join("Nuova.docx")).unwrap();
    assert_eq!(revision, Revision::of_bytes(&bytes));
    let opened = Projection::from_json(
        &fub_format_rich::open(Codec::Docx, &bytes)
            .unwrap()
            .projection,
    )
    .unwrap();
    assert_eq!(texts(&opened), ["Appena nata."]);
}

#[test]
fn il_markdown_accanto_resta_com_era() {
    let vault = Vault::with_docx(&["Word."]);
    let note = DocId::new("Nota.md");
    let (text, revision, format) = vault.host.read_document_with_format(None, &note).unwrap();
    assert_eq!(text, "# Nota\n");
    assert_eq!(format.unwrap().descriptor.id, "markdown");
    vault
        .host
        .write_document(
            None,
            &note,
            "# Nota\naltro\n",
            WriteBase::DescendsFrom(revision),
        )
        .unwrap();
    assert_eq!(
        std::fs::read_to_string(vault.root.join("Nota.md")).unwrap(),
        "# Nota\naltro\n"
    );
}

#[test]
fn una_proiezione_in_sola_lettura_non_si_salva_e_lo_dice() {
    let vault = Vault::with_docx(&["Da leggere."]);
    let before = vault.on_disk();
    let (text, revision, _) = vault
        .host
        .read_document_with_format(None, &lettera())
        .unwrap();
    let mut projection = Projection::from_json(&text).unwrap();
    projection.readonly = Some(fub_format_rich::ReadOnly::Projection);
    projection.blocks.push(paragraph("Aggiunto."));
    let result = vault.host.write_document(
        None,
        &lettera(),
        &projection.to_json().unwrap(),
        WriteBase::DescendsFrom(revision),
    );
    let Err(PluginError::PermissionDenied(message)) = result else {
        panic!("{result:?}")
    };
    let fub_abi::Text::Message(message) = message else {
        panic!("{message:?}")
    };
    assert_eq!(message.key, "host.rich.readonly.projection");
    assert_eq!(vault.on_disk(), before);
}

/// Un `.odt` con due paragrafi, scritto dall'esportatore di WordCraft da un
/// RTF: l'host non conosce il modello di WordCraft, e il test nemmeno.
fn odt() -> Vec<u8> {
    let rtf = br"{\rtf1\ansi\pard Verbale\par\pard Presenti tutti.\par}";
    let document = wordcraft_formats::rtf::import(rtf).unwrap();
    wordcraft_formats::odt::export(&document).unwrap()
}

fn denied(result: Result<Revision, PluginError>) -> String {
    let Err(PluginError::PermissionDenied(fub_abi::Text::Message(message))) = result else {
        panic!("{result:?}")
    };
    message.key
}

#[test]
fn un_odt_si_legge_si_cerca_e_si_scrive() {
    let vault = Vault::with_docx(&["Word."]);
    let verbale = DocId::new("Verbale.odt");
    let bytes = odt();
    std::fs::write(vault.root.join("Verbale.odt"), &bytes).unwrap();
    vault.host.wait_indexed(None).expect("indexed");
    let (text, revision, format) = vault
        .host
        .read_document_with_format(None, &verbale)
        .unwrap();
    assert_eq!(format.unwrap().descriptor.id, "odt");
    assert_eq!(revision, Revision::of_bytes(&bytes));
    let mut projection = Projection::from_json(&text).unwrap();
    assert_eq!(projection.readonly, None);
    assert_eq!(texts(&projection), ["Verbale", "Presenti tutti."]);
    let model = format!("{:?}", vault.host.read_model(None, &verbale).unwrap().body);
    assert!(model.contains("Presenti tutti."), "{model}");

    projection.blocks.push(paragraph("Aggiunto."));
    let written = vault
        .host
        .write_document(
            None,
            &verbale,
            &projection.to_json().unwrap(),
            WriteBase::DescendsFrom(revision),
        )
        .unwrap();
    let on_disk = std::fs::read(vault.root.join("Verbale.odt")).unwrap();
    assert_eq!(written, Revision::of_bytes(&on_disk));
    let (text, _, _) = vault
        .host
        .read_document_with_format(None, &verbale)
        .unwrap();
    assert_eq!(
        texts(&Projection::from_json(&text).unwrap()),
        ["Verbale", "Presenti tutti.", "Aggiunto."]
    );
}

#[test]
fn un_odt_che_il_codec_non_rappresenta_non_si_scrive() {
    let vault = Vault::with_docx(&["Word."]);
    // Una voce d'elenco vuota: il codec di Fub non la rappresenta e il file si
    // apre con l'importatore di WordCraft.
    let verbale = DocId::new("Verbale.odt");
    let content = String::from_utf8(part(&odt(), "content.xml"))
        .unwrap()
        .replacen(
            "<office:text>",
            "<office:text><text:list><text:list-item/></text:list>",
            1,
        );
    let bytes = with_part(&odt(), "content.xml", content.as_bytes());
    std::fs::write(vault.root.join("Verbale.odt"), &bytes).unwrap();
    let (text, revision, _) = vault
        .host
        .read_document_with_format(None, &verbale)
        .unwrap();
    let mut projection = Projection::from_json(&text).unwrap();
    assert_eq!(projection.readonly, Some(fub_format_rich::ReadOnly::Import));

    // Senza il campo `readonly` è il file stesso a rifiutare la scrittura.
    projection.readonly = None;
    projection.blocks.push(paragraph("Aggiunto."));
    let result = vault.host.write_document(
        None,
        &verbale,
        &projection.to_json().unwrap(),
        WriteBase::DescendsFrom(revision),
    );
    assert_eq!(denied(result), "host.rich.readonly.import");
    assert_eq!(
        std::fs::read(vault.root.join("Verbale.odt")).unwrap(),
        bytes
    );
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

/// Il pacchetto `bytes` con questa parte al posto della sua.
fn with_part(bytes: &[u8], name: &str, data: &[u8]) -> Vec<u8> {
    use std::io::{Read, Write};
    let mut archive = zip::ZipArchive::new(std::io::Cursor::new(bytes)).unwrap();
    let mut writer = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    for index in 0..archive.len() {
        let mut file = archive.by_index(index).unwrap();
        let entry = file.name().unwrap().to_string();
        let mut old = Vec::new();
        file.read_to_end(&mut old).unwrap();
        let options =
            zip::write::SimpleFileOptions::default().compression_method(file.compression());
        writer.start_file(entry.as_str(), options).unwrap();
        writer
            .write_all(if entry == name { data } else { &old })
            .unwrap();
    }
    writer.finish().unwrap().into_inner()
}

#[test]
fn un_odt_nuovo_nasce_dalla_sua_proiezione() {
    let vault = Vault::with_docx(&["Word."]);
    let mut projection = Projection::from_json(
        &vault
            .host
            .read_document_with_format(None, &lettera())
            .unwrap()
            .0,
    )
    .unwrap();
    projection.blocks = vec![paragraph("Appena nato.")];
    // La pagina di un `.docx` non si scrive in un `.odt`: il codec la rifiuta.
    projection.page = None;
    vault
        .host
        .write_document(
            None,
            &DocId::new("Nuovo.odt"),
            &projection.to_json().unwrap(),
            WriteBase::Dictated,
        )
        .unwrap();
    let bytes = std::fs::read(vault.root.join("Nuovo.odt")).unwrap();
    let opened = fub_format_rich::open(Codec::Odt, &bytes).unwrap();
    assert_eq!(opened.readonly, None);
    assert_eq!(
        texts(&Projection::from_json(&opened.projection).unwrap()),
        ["Appena nato."]
    );
}

#[test]
fn un_rtf_e_un_doc_si_leggono_in_sola_lettura() {
    let vault = Vault::with_docx(&["Word."]);
    let rtf = br"{\rtf1\ansi\pard Appunto\par}";
    std::fs::write(vault.root.join("Appunto.rtf"), rtf).unwrap();
    // Un `.doc` che è un RTF rinominato, come capita: lo legge chi ne
    // riconosce la firma.
    std::fs::write(vault.root.join("Vecchio.doc"), rtf).unwrap();
    vault.host.wait_indexed(None).expect("indexed");
    for (name, id) in [("Appunto.rtf", "rtf"), ("Vecchio.doc", "doc")] {
        let (text, _, format) = vault
            .host
            .read_document_with_format(None, &DocId::new(name))
            .unwrap();
        assert_eq!(format.unwrap().descriptor.id, id);
        let projection = Projection::from_json(&text).unwrap();
        assert_eq!(projection.readonly, Some(fub_format_rich::ReadOnly::Import));
        assert_eq!(texts(&projection), ["Appunto"]);
    }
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
fn esportare_una_copia_accoda_l_export_e_il_documento_resta() {
    let vault = Vault::with_docx(&["Primo paragrafo.", "Secondo."]);
    let before = vault.on_disk();
    let events = vault.host.subscribe(None).unwrap();
    let outcome = vault
        .host
        .invoke_user_command(
            None,
            "rich.export-copy",
            serde_json::json!({"doc": "Lettera.docx", "format": "txt"}),
            fub_abi::InvokeMode::Apply,
        )
        .expect("the command queues the export");
    // L'avviso è una frase in italiano col nome del formato; l'id del job
    // viaggia nell'effetto.
    assert_eq!(
        outcome.notify.as_ref().map(ToString::to_string).as_deref(),
        Some("Esportazione in «Testo semplice» avviata: la segui nel centro attività."),
        "{outcome:?}"
    );
    assert!(
        matches!(&outcome.effect, fub_abi::command::CommandEffect::Custom { ns, .. }
            if ns == "fub.transfer.queued"),
        "{outcome:?}"
    );
    let report: fub_abi::transfer::ExportReport =
        serde_json::from_value(transfer_done(&events).expect("the export runs")).unwrap();
    assert_eq!(report.artifacts.len(), 1);
    assert_eq!(report.artifacts[0].path, "Lettera.txt");
    assert_eq!(report.artifacts[0].media_type, "text/plain");
    let text = String::from_utf8(report.artifacts[0].as_bytes().unwrap().to_vec()).unwrap();
    assert_eq!(text, "Primo paragrafo.\r\nSecondo.");
    // Il rapporto dice ciò che il confronto non misura; nessuna perdita qui.
    assert!(report
        .log
        .iter()
        .all(|note| note.level == fub_abi::transfer::NoteLevel::Info));
    assert_eq!(vault.on_disk(), before);
}

/// IMP-139: «Anteprima…» del modulo mostra ciò che il modulo promette, cioè
/// che cosa la copia non porta, e non accoda niente.
#[test]
fn l_anteprima_della_copia_dice_che_cosa_il_formato_non_porta() {
    let vault = Vault::with_docx(&["Primo paragrafo.", "Secondo."]);
    let before = vault.on_disk();
    let outcome = vault
        .host
        .invoke_user_command(
            None,
            "rich.export-copy",
            serde_json::json!({"doc": "Lettera.docx", "format": "html"}),
            fub_abi::InvokeMode::DryRun,
        )
        .expect("the preview answers");
    let fub_abi::command::CommandEffect::Plan(plan) = &outcome.effect else {
        panic!("the preview is a plan: {outcome:?}");
    };
    let summary = plan.summary.to_string();
    assert!(summary.contains("Lettera.docx"), "{summary}");
    // Il rapporto che l'export scriverebbe: qui niente manca, e resta ciò
    // che il confronto non misura.
    assert!(summary.contains("HTML"), "{summary}");
    assert!(!summary.contains("would queue"), "{summary}");
    assert!(plan.docs.is_empty() && plan.edits.is_empty(), "{plan:?}");
    assert!(outcome.notify.is_none(), "{outcome:?}");
    assert_eq!(vault.on_disk(), before);
}

/// L'elenco di ciò che la copia non porta parla la lingua di chi guarda.
#[test]
fn l_anteprima_della_copia_parla_la_lingua_di_chi_guarda() {
    let vault = Vault::with_docx(&["Primo paragrafo."]);
    for (language, said, other) in [
        ("it", "impaginazione", "page layout"),
        ("en", "page layout", "impaginazione"),
    ] {
        vault.host.system_locale().publish(fub_abi::locale::Locale {
            language: language.into(),
            ..Default::default()
        });
        let outcome = vault
            .host
            .invoke_user_command(
                None,
                "rich.export-copy",
                serde_json::json!({"doc": "Lettera.docx", "format": "html"}),
                fub_abi::InvokeMode::DryRun,
            )
            .expect("the preview answers");
        let fub_abi::command::CommandEffect::Plan(plan) = &outcome.effect else {
            panic!("the preview is a plan: {outcome:?}");
        };
        let summary = plan.summary.to_string();
        assert!(
            summary.contains(said) && !summary.contains(other),
            "{language}: {summary}"
        );
    }
}

/// Nel campo «Documento» si può scrivere il nome invece di sceglierlo
/// dall'elenco: «lettera» è `Lettera.docx`, e la nota omonima non conta.
#[test]
fn il_documento_scritto_per_nome_e_quello_di_videoscrittura() {
    let vault = Vault::with_docx_and(&["Primo."], &[("Lettera.md", b"# Lettera\n".to_vec())]);
    let outcome = vault
        .host
        .invoke_user_command(
            None,
            "rich.export-copy",
            serde_json::json!({"doc": "lettera", "format": "txt"}),
            fub_abi::InvokeMode::DryRun,
        )
        .expect("the name names the document");
    let fub_abi::command::CommandEffect::Plan(plan) = &outcome.effect else {
        panic!("the preview is a plan: {outcome:?}");
    };
    let summary = plan.summary.to_string();
    assert!(summary.contains("«Lettera.docx»"), "{summary}");
}

/// Un nome che non c'è, o che hanno due documenti, si dice con una frase del
/// catalogo, non con l'errore di un id che non è un documento.
#[test]
fn un_nome_che_non_c_e_o_che_hanno_in_due_si_dice() {
    let vault = Vault::with_docx_and(
        &["Primo."],
        &[("Archivio/Lettera.docx", docx(&["Vecchia."]))],
    );
    let refused = |name: &str| {
        let error = vault
            .host
            .invoke_user_command(
                None,
                "rich.export-copy",
                serde_json::json!({"doc": name, "format": "txt"}),
                fub_abi::InvokeMode::DryRun,
            )
            .expect_err("the name is refused");
        assert!(matches!(error, PluginError::BadArgs(_)), "{error:?}");
        error.to_string()
    };
    let missing = refused("Preventivo");
    assert!(missing.contains("«Preventivo»"), "{missing}");
    assert!(!missing.contains("word-processing"), "{missing}");
    let both = refused("Lettera");
    assert!(both.contains("Archivio/Lettera.docx"), "{both}");
    assert!(both.contains("«Lettera»"), "{both}");
    // Il percorso intero resta la via per sceglierne uno.
    vault
        .host
        .invoke_user_command(
            None,
            "rich.export-copy",
            serde_json::json!({"doc": "Archivio/Lettera.docx", "format": "txt"}),
            fub_abi::InvokeMode::DryRun,
        )
        .expect("the path names one");
}

#[test]
fn una_nota_non_si_esporta_come_copia_di_videoscrittura() {
    let vault = Vault::with_docx(&["Word."]);
    let refused = vault.host.invoke_user_command(
        None,
        "rich.export-copy",
        serde_json::json!({"doc": "Nota.md", "format": "html"}),
        fub_abi::InvokeMode::Apply,
    );
    assert!(
        matches!(refused, Err(PluginError::BadArgs(_))),
        "{refused:?}"
    );
}

#[test]
fn spento_il_bundle_il_comando_e_le_destinazioni_spariscono() {
    let vault = Vault::with_docx(&["Word."]);
    let targets = |vault: &Vault| -> Vec<String> {
        vault
            .host
            .commands(None)
            .unwrap()
            .into_iter()
            .map(|spec| spec.id)
            .filter(|id| id == "rich.export-copy")
            .collect()
    };
    assert_eq!(targets(&vault), ["rich.export-copy"]);
    let errors = vault
        .host
        .set_plugin_enabled(None, "fub.rich", false)
        .expect("the bundle unmounts");
    assert!(errors.is_empty(), "{errors:?}");
    assert!(targets(&vault).is_empty());
    let request = fub_abi::transfer::ExportRequest::new(
        "rich.copy.html",
        fub_abi::transfer::ExportSelection::Documents(vec![lettera()]),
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
    // Il documento si apre come prima: il codec non è del bundle.
    let (text, _, _) = vault
        .host
        .read_document_with_format(None, &lettera())
        .unwrap();
    assert_eq!(texts(&Projection::from_json(&text).unwrap()), ["Word."]);
}

/// Il pacchetto `bytes` con queste voci in più.
fn with_entries(bytes: &[u8], extra: &[(&str, &[u8])]) -> Vec<u8> {
    use std::io::{Read, Write};
    let mut archive = zip::ZipArchive::new(std::io::Cursor::new(bytes)).unwrap();
    let mut writer = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    for index in 0..archive.len() {
        let mut file = archive.by_index(index).unwrap();
        let entry = file.name().unwrap().to_string();
        let mut old = Vec::new();
        file.read_to_end(&mut old).unwrap();
        writer
            .start_file(entry.as_str(), zip::write::SimpleFileOptions::default())
            .unwrap();
        writer.write_all(&old).unwrap();
    }
    for (name, data) in extra {
        writer
            .start_file(*name, zip::write::SimpleFileOptions::default())
            .unwrap();
        writer.write_all(data).unwrap();
    }
    writer.finish().unwrap().into_inner()
}

/// Un contenuto importato da un'altra parte (`w:altChunk`) che il codec
/// salterebbe: il controllo dei byte di Fub apre il documento in sola lettura
/// con il motivo `codec`, e la scrittura è rifiutata anche a chi toglie il
/// motivo dalla proiezione.
#[test]
fn un_docx_che_il_codec_perderebbe_si_legge_e_non_si_scrive() {
    let vault = Vault::with_docx(&["Primo.", "Secondo."]);
    let bytes = vault.on_disk();
    let document = String::from_utf8(part(&bytes, "word/document.xml"))
        .unwrap()
        .replacen("</w:p>", r#"</w:p><w:altChunk r:id="rIdChunk"/>"#, 1);
    // Il prefisso `r:` è dichiarato: il documento è ben formato, e la sola
    // lettura viene dal contenuto che il codec salterebbe.
    assert!(document.contains("altChunk") && document.contains("xmlns:r="));
    let rels = String::from_utf8(part(&bytes, "word/_rels/document.xml.rels"))
        .unwrap()
        .replacen(
            "</Relationships>",
            r#"<Relationship Id="rIdChunk" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/aFChunk" Target="chunk.html"/></Relationships>"#,
            1,
        );
    let bytes = with_part(&bytes, "word/document.xml", document.as_bytes());
    let bytes = with_part(&bytes, "word/_rels/document.xml.rels", rels.as_bytes());
    let bytes = with_entries(
        &bytes,
        &[(
            "word/chunk.html",
            b"<html><body><p>Importato</p></body></html>",
        )],
    );
    std::fs::write(vault.root.join("Lettera.docx"), &bytes).unwrap();
    vault.host.wait_indexed(None).expect("indexed");

    let (text, revision, _) = vault
        .host
        .read_document_with_format(None, &lettera())
        .unwrap();
    let mut projection = Projection::from_json(&text).unwrap();
    assert_eq!(projection.readonly, Some(fub_format_rich::ReadOnly::Codec));

    projection.readonly = None;
    projection.blocks.push(paragraph("Aggiunto."));
    let result = vault.host.write_document(
        None,
        &lettera(),
        &projection.to_json().unwrap(),
        WriteBase::DescendsFrom(revision),
    );
    assert_eq!(denied(result), "host.rich.readonly.codec");
    assert_eq!(vault.on_disk(), bytes);
}

/// Un paragrafo che il codec perderebbe (`w:specVanish`) resta
/// chiuso: cambiarlo si rifiuta con il suo numero e il file resta; cambiare un
/// altro paragrafo si salva, e il chiuso resta i suoi byte.
#[test]
fn un_paragrafo_chiuso_non_si_scrive_e_gli_altri_sì() {
    let vault = Vault::with_docx(&["Primo", "Secondo"]);
    let document = String::from_utf8(part(&vault.on_disk(), "word/document.xml")).unwrap();
    let closed = r#"<w:p><w:r><w:rPr><w:specVanish/></w:rPr><w:t>Chiuso</w:t></w:r></w:p>"#;
    let at = document.find("<w:body>").unwrap() + "<w:body>".len();
    let document = format!("{}{closed}{}", &document[..at], &document[at..]);
    let bytes = with_part(&vault.on_disk(), "word/document.xml", document.as_bytes());
    std::fs::write(vault.root.join("Lettera.docx"), &bytes).unwrap();
    vault.host.wait_indexed(None).expect("indexed");

    let (text, revision, _) = vault
        .host
        .read_document_with_format(None, &lettera())
        .unwrap();
    let projection = Projection::from_json(&text).unwrap();
    assert_eq!(projection.readonly, None);
    assert!(projection.body_only);
    assert!(matches!(&projection.blocks[0], Block::Para(para) if para.locked));

    let mut changed = projection.clone();
    changed.blocks[0] = paragraph("Chiuso e cambiato");
    let result = vault.host.write_document(
        None,
        &lettera(),
        &changed.to_json().unwrap(),
        WriteBase::DescendsFrom(revision.clone()),
    );
    let Err(PluginError::BadArgs(fub_abi::Text::Message(message))) = result else {
        panic!("{result:?}")
    };
    assert_eq!(message.key, "host.rich.locked.block");
    assert!(message
        .args
        .contains(&fub_abi::text::Arg::text("block", "1")));
    assert_eq!(vault.on_disk(), bytes);

    let mut other = projection.clone();
    other.blocks[2] = paragraph("Secondo e cambiato");
    vault
        .host
        .write_document(
            None,
            &lettera(),
            &other.to_json().unwrap(),
            WriteBase::DescendsFrom(revision),
        )
        .expect("si salva per innesto");
    let saved = String::from_utf8(part(&vault.on_disk(), "word/document.xml")).unwrap();
    assert!(saved.contains(closed), "{saved}");
    let (text, _, _) = vault
        .host
        .read_document_with_format(None, &lettera())
        .unwrap();
    let reread = Projection::from_json(&text).unwrap();
    assert_eq!(texts(&reread), ["Chiuso", "Primo", "Secondo e cambiato"]);
}

// --- «Nuovo documento» (`document.create`) ---------------------------------

fn create_document(
    vault: &Vault,
    args: serde_json::Value,
    mode: fub_abi::command::InvokeMode,
) -> Result<fub_abi::command::CommandOutcome, PluginError> {
    vault
        .host
        .invoke_user_command(None, "document.create", args, mode)
}

fn navigated(outcome: &fub_abi::command::CommandOutcome) -> DocId {
    match &outcome.effect {
        fub_abi::command::CommandEffect::Navigate { doc } => doc.clone(),
        other => panic!("un documento creato si apre, non {other:?}"),
    }
}

#[test]
fn un_documento_nuovo_nasce_vuoto_si_apre_e_si_salva() {
    use fub_abi::command::{CommandEffect, InvokeMode};
    use serde_json::json;

    let vault = Vault::with_docx(&["Esiste."]);
    let specs = vault.host.commands(None).unwrap();
    let spec = specs
        .iter()
        .find(|spec| spec.id == "document.create")
        .expect("il comando c'è con la feature `rich`");
    assert_eq!(spec.title.as_literal(), Some("Nuovo documento"));
    assert!(spec.params.iter().all(|param| !param.required));

    // La prova a secco dice il nome e non scrive.
    let plan = create_document(&vault, json!({}), InvokeMode::DryRun).unwrap();
    let CommandEffect::Plan(plan) = &plan.effect else {
        panic!("una prova a secco risponde con un piano: {:?}", plan.effect)
    };
    assert_eq!(plan.docs, [DocId::new("Documento senza titolo.docx")]);
    assert!(!vault.root.join("Documento senza titolo.docx").exists());

    let outcome = create_document(&vault, json!({}), InvokeMode::Apply).unwrap();
    let doc = navigated(&outcome);
    assert_eq!(doc, DocId::new("Documento senza titolo.docx"));
    assert_eq!(
        outcome.notify.as_ref().and_then(|text| text.as_literal()),
        Some("Creato il documento «Documento senza titolo.docx»")
    );

    // Il codec lo apre, e la superficie lo può scrivere.
    let bytes = std::fs::read(vault.root.join(doc.as_str())).unwrap();
    let opened = fub_format_rich::open_unremembered(Codec::Docx, &bytes).unwrap();
    assert_eq!(opened.readonly, None);
    let (text, revision, format) = vault.host.read_document_with_format(None, &doc).unwrap();
    assert_eq!(format.unwrap().descriptor.id, "docx");
    assert_eq!(revision, Revision::of_bytes(&bytes));
    let mut projection = Projection::from_json(&text).unwrap();
    assert!(texts(&projection).iter().all(String::is_empty));
    // Nasce nella lingua di chi lo crea, non in inglese: il correttore
    // controlla ciò che vi si scrive in italiano (IMP-615).
    let lang = projection.lang.clone().unwrap_or_default();
    assert!(lang == "it" || lang.starts_with("it-"), "{lang}");

    // Una modifica si salva sul file nato dal comando, e si rilegge.
    projection.blocks = vec![paragraph("Prima riga.")];
    let saved = vault
        .host
        .write_document(
            None,
            &doc,
            &projection.to_json().unwrap(),
            WriteBase::DescendsFrom(revision),
        )
        .unwrap();
    let after = std::fs::read(vault.root.join(doc.as_str())).unwrap();
    assert_eq!(saved, Revision::of_bytes(&after));
    let reread = Projection::from_json(
        &fub_format_rich::open_unremembered(Codec::Docx, &after)
            .unwrap()
            .projection,
    )
    .unwrap();
    assert_eq!(texts(&reread), ["Prima riga."]);

    // Il nome successivo è il primo libero; un nome dato va nella cartella.
    let next = navigated(&create_document(&vault, json!({}), InvokeMode::Apply).unwrap());
    assert_eq!(next, DocId::new("Documento senza titolo 1.docx"));
    let placed = navigated(
        &create_document(
            &vault,
            json!({ "name": "Relazione", "folder": "Scuola" }),
            InvokeMode::Apply,
        )
        .unwrap(),
    );
    assert_eq!(placed, DocId::new("Scuola/Relazione.docx"));
    assert!(vault.root.join("Scuola/Relazione.docx").is_file());
}

/// La lingua dichiarata dal documento creato con questi argomenti.
fn born_language(vault: &Vault, name: &str) -> String {
    use fub_abi::command::InvokeMode;
    let doc = navigated(
        &create_document(
            vault,
            serde_json::json!({ "name": name }),
            InvokeMode::Apply,
        )
        .unwrap(),
    );
    let (text, _, _) = vault.host.read_document_with_format(None, &doc).unwrap();
    Projection::from_json(&text)
        .unwrap()
        .lang
        .unwrap_or_default()
}

/// UX-4804: un documento nuovo nasce nella lingua di Fub, in italiano come in
/// inglese, e nella lingua del correttore se l'utente ne ha scelta una: le
/// parole che vi scrive non risultano sbagliate solo perché il file dice
/// «inglese americano».
#[test]
fn un_documento_nuovo_nasce_nella_lingua_di_fub_o_del_correttore() {
    use fub_abi::settings::SettingValue;
    use fub_abi::Locale;

    for (fub, other) in [("it-IT", "en"), ("en-GB", "it")] {
        let vault = Vault::with_docx(&[]);
        vault.host.publish_locale(Locale {
            language: fub.to_string(),
            ..Locale::default()
        });
        assert_eq!(born_language(&vault, "Fub"), fub, "la lingua di Fub");

        // La lingua scelta per il correttore viene prima.
        vault
            .host
            .set_setting_for_user(None, "proof.language", SettingValue::Text(other.into()))
            .unwrap();
        assert_eq!(born_language(&vault, "Correttore"), other, "il correttore");

        // «Come l'interfaccia» torna alla lingua di Fub.
        vault
            .host
            .set_setting_for_user(None, "proof.language", SettingValue::Text("auto".into()))
            .unwrap();
        assert_eq!(born_language(&vault, "Di nuovo"), fub, "come l'interfaccia");
    }
}

#[test]
fn un_documento_nuovo_non_prende_il_posto_di_un_file() {
    use fub_abi::command::InvokeMode;
    use serde_json::json;

    let vault = Vault::with_docx(&["Esiste."]);
    let before = vault.on_disk();
    for name in ["Lettera", "Lettera.docx"] {
        for mode in [InvokeMode::DryRun, InvokeMode::Apply] {
            let error = create_document(&vault, json!({ "name": name }), mode).unwrap_err();
            assert!(matches!(error, PluginError::AlreadyExists(_)), "{error:?}");
        }
    }
    assert_eq!(vault.on_disk(), before);
    // Un `.odt` è un altro formato: «Nuovo documento» scrive soltanto Word.
    let error =
        create_document(&vault, json!({ "name": "Lettera.odt" }), InvokeMode::Apply).unwrap_err();
    assert!(matches!(error, PluginError::BadArgs(_)), "{error:?}");
    assert!(!vault.root.join("Lettera.odt").exists());
}

#[cfg(unix)]
#[test]
fn un_documento_nuovo_in_una_cartella_in_sola_lettura_e_un_errore_tipato() {
    use fub_abi::command::InvokeMode;
    use std::os::unix::fs::PermissionsExt;

    let vault = Vault::with_docx(&["Esiste."]);
    let closed = vault.root.join("Chiusa");
    std::fs::create_dir(&closed).unwrap();
    std::fs::set_permissions(&closed, std::fs::Permissions::from_mode(0o555)).unwrap();
    // Chi gira come root scrive anche lì: la prova non dice niente.
    if std::fs::write(closed.join("sonda"), b"").is_ok() {
        std::fs::remove_file(closed.join("sonda")).unwrap();
        std::fs::set_permissions(&closed, std::fs::Permissions::from_mode(0o755)).unwrap();
        return;
    }
    let result = create_document(
        &vault,
        serde_json::json!({ "name": "Bozza", "folder": "Chiusa" }),
        InvokeMode::Apply,
    );
    std::fs::set_permissions(&closed, std::fs::Permissions::from_mode(0o755)).unwrap();
    // Il kernel porta a `PermissionDenied` soltanto il file in sola lettura
    // (PA T59); una cartella in cui non si crea resta la specie `Io` del
    // contratto, e il comando la passa com'è, senza leggerne la prosa.
    assert!(matches!(result, Err(PluginError::Io(_))), "{result:?}");
    assert!(!closed.join("Bozza.docx").exists());
}
