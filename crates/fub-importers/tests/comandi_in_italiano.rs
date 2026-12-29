//! I comandi dell'importatore parlano la lingua di Fub, e quelli che lavorano
//! su un'importazione già preparata la fanno scegliere per nome (UX-510).

use fub_abi::command::{CommandEffect, CommandOutcome, CommandSpec, InvokeMode, ParamKind};
use fub_abi::format::{FormatProvider, ParseContext};
use fub_abi::locale::Locale;
use fub_abi::model::DocId;
use fub_abi::text::{Strings, Text};
use fub_abi::traits::{CommandProvider, DataRead, DataWrite, HostApi, Plugin, VaultStructure};
use fub_abi::transfer::{
    ImportMode, ImportProvider, ImportReport, ImportRequest, ImportSource, TransferNote,
};
use fub_abi::PluginError;
use fub_format_markdown::MarkdownProvider;
use fub_importers::pipeline::StagingManifest;
use fub_importers::transfer_commands::job_choices;
use fub_importers::{ImportCommands, ImportPlugin, JsonImport};
use fub_sdk::testing::MemoryHost;

const BEAR: &str = include_str!("../../../tests/fixtures/imports/bear.json");
const KEEP: &str = include_str!("../../../tests/fixtures/imports/keep.json");

fn locale(language: &str) -> Locale {
    Locale {
        language: language.to_string(),
        ..Locale::default()
    }
}

/// Ogni testo di una spec: titolo, descrizione, campi e scelte.
fn texts(spec: &CommandSpec) -> Vec<&Text> {
    let mut out = vec![&spec.title, &spec.description];
    for param in &spec.params {
        out.push(&param.title);
        if let ParamKind::Choice(choices) = &param.kind {
            out.extend(choices.iter().map(|choice| &choice.title));
        }
    }
    out
}

#[test]
fn titoli_descrizioni_e_campi_si_leggono_in_italiano() {
    let manifest = ImportPlugin.manifest();
    assert_eq!(manifest.default_locale, "it");
    let it = locale("it-IT");
    let strings = Strings::new(&manifest.strings, &manifest.default_locale, &it);
    let english = locale("en");
    let in_english = Strings::new(&manifest.strings, &manifest.default_locale, &english);
    let specs = ImportCommands.commands();
    assert!(specs.iter().any(|spec| spec.id == "import.commit"));
    for spec in &specs {
        for text in texts(spec) {
            if text.is_empty() {
                continue;
            }
            let message = text
                .as_message()
                .unwrap_or_else(|| panic!("`{}` ha una frase fissa: {text:?}", spec.id));
            let italian = strings.render(text);
            assert_ne!(italian, message.key, "`{}`: chiave senza frase", spec.id);
            assert_ne!(
                italian,
                in_english.render(text),
                "`{}`: la frase italiana è quella inglese",
                spec.id
            );
        }
    }
    let commit = specs
        .iter()
        .find(|spec| spec.id == "import.commit")
        .unwrap();
    assert_eq!(
        strings.render(&commit.title),
        "Completa un'importazione in anteprima"
    );
    assert_eq!(strings.render(&commit.params[0].title), "Importazione");
}

fn stage(host: &mut MemoryHost, job: &str, name: &str, body: &str) {
    let payload = serde_json::json!({
        "op": "prepare", "job": job,
        "source": ImportSource::text_source(name, body),
        "request": ImportRequest::apply(),
    });
    ImportPlugin
        .run_job("import.transfer", payload, host)
        .unwrap();
}

/// Le scelte di un comando, coi nomi resi in italiano.
fn offered(command: &str, host: &MemoryHost) -> Vec<(String, String)> {
    let manifest = ImportPlugin.manifest();
    let it = locale("it");
    let strings = Strings::new(&manifest.strings, &manifest.default_locale, &it);
    job_choices(command, host)
        .unwrap()
        .unwrap_or_else(|| panic!("`{command}` non sceglie un'importazione"))
        .into_iter()
        .map(|choice| (choice.value, strings.render(&choice.title)))
        .collect()
}

#[test]
fn l_importazione_si_sceglie_per_nome_e_ogni_comando_vede_le_sue() {
    let mut host = MemoryHost::new().with_import_provider(Box::new(JsonImport));
    // 2023-11-14 22:13 UTC, l'orologio di MemoryHost.
    stage(&mut host, "shell-1111", "bear.json", BEAR);
    host.advance(60_000);
    stage(&mut host, "shell-2222", "keep.json", KEEP);
    ImportPlugin
        .run_job(
            "import.transfer",
            serde_json::json!({"op":"commit", "job":"shell-1111"}),
            &mut host,
        )
        .unwrap();
    // Un file estraneo nello spazio dati non diventa una scelta.
    host.data_write("imports/staging/non un id.json", b"{}")
        .unwrap();

    let staged = (
        "shell-2222".to_string(),
        "keep.json — in anteprima, 14/11/2023 22:14".to_string(),
    );
    let committed = (
        "shell-1111".to_string(),
        "bear.json — importata, 14/11/2023 22:13".to_string(),
    );
    assert_eq!(offered("import.commit", &host), vec![staged.clone()]);
    assert_eq!(offered("import.cancel", &host), vec![staged.clone()]);
    assert_eq!(offered("import.rollback", &host), vec![committed.clone()]);
    // Le più recenti per prime.
    assert_eq!(
        offered("import.status", &host),
        vec![staged.clone(), committed.clone()]
    );
    assert_eq!(offered("import.sample", &host), vec![staged, committed]);
    assert!(offered("import.abandon", &host).is_empty());
    // Chi non lavora su un'importazione che c'è già non ha elenco.
    assert!(job_choices("import.prepare", &host).unwrap().is_none());
    assert!(job_choices("export.run", &host).unwrap().is_none());
    assert!(job_choices("import.normalize", &host).unwrap().is_none());
}

/// Un testo che chi usa Fub legge: una frase del catalogo, con la sua resa
/// italiana diversa dalla chiave e da quella inglese. Torna la resa italiana.
fn in_italiano(text: &Text, what: &str) -> String {
    let manifest = ImportPlugin.manifest();
    let it = locale("it");
    let en = locale("en");
    let italian = Strings::new(&manifest.strings, &manifest.default_locale, &it);
    let english = Strings::new(&manifest.strings, &manifest.default_locale, &en);
    let message = text
        .as_message()
        .unwrap_or_else(|| panic!("{what}: frase fissa, non del catalogo: {text:?}"));
    let rendered = italian.render(text);
    assert_ne!(rendered, message.key, "{what}: chiave senza frase");
    assert!(
        !rendered.contains('{'),
        "{what}: segnaposto senza valore: {rendered}"
    );
    assert_ne!(
        rendered,
        english.render(text),
        "{what}: la frase italiana è quella inglese"
    );
    rendered
}

fn plan_summary(outcome: &CommandOutcome) -> &Text {
    match &outcome.effect {
        CommandEffect::Plan(plan) => &plan.summary,
        other => panic!("la prova a vuoto non è un piano: {other:?}"),
    }
}

#[test]
fn sistemare_le_note_importate_si_legge_in_italiano() {
    let windows = "riga  \r\naltra\r\n";
    let bear = "vedi bear://x-callback-url/open-note?id=1\n";
    let model = |text: &str| {
        MarkdownProvider::new()
            .parse(&text.into(), &ParseContext::obsidian("a.md"))
            .unwrap()
    };
    let mut host = MemoryHost::new()
        .with_model("Windows.md", model(windows))
        .with_model("Bear.md", model(bear));
    host.create_document(&DocId::new("Windows.md"), windows)
        .unwrap();
    host.create_document(&DocId::new("Pulita.md"), "già a posto\n")
        .unwrap();
    let args = serde_json::json!({});

    let dry = ImportCommands
        .invoke(
            "import.normalize",
            args.clone(),
            InvokeMode::DryRun,
            &mut host,
        )
        .unwrap();
    assert_eq!(
        in_italiano(plan_summary(&dry), "piano di normalize"),
        "Note da sistemare: 1 su 2"
    );

    let done = ImportCommands
        .invoke(
            "import.normalize",
            args.clone(),
            InvokeMode::Apply,
            &mut host,
        )
        .unwrap();
    assert_eq!(
        in_italiano(done.notify.as_ref().unwrap(), "esito di normalize"),
        "Note sistemate: 1"
    );
    assert!(done.partial.is_none());
    let undo = done.undo.as_ref().expect("si annulla");
    in_italiano(&undo.label, "Annulla di normalize");

    let dedupe = ImportCommands
        .invoke("import.dedupe", args.clone(), InvokeMode::DryRun, &mut host)
        .unwrap();
    in_italiano(plan_summary(&dedupe), "piano di dedupe");
    let dedupe = ImportCommands
        .invoke("import.dedupe", args.clone(), InvokeMode::Apply, &mut host)
        .unwrap();
    in_italiano(dedupe.notify.as_ref().unwrap(), "esito di dedupe");

    // Una nota che non si legge non è un doppione escluso in silenzio.
    let missing = serde_json::json!({"docs": ["Pulita.md", "Manca.md"]});
    for mode in [InvokeMode::DryRun, InvokeMode::Apply] {
        let outcome = ImportCommands
            .invoke("import.dedupe", missing.clone(), mode, &mut host)
            .unwrap();
        let partial = outcome.partial.expect("dice quale nota non ha letto");
        assert!(format!("{partial:?}").contains("Manca.md"), "{partial:?}");
    }

    host.create_document(&DocId::new("Bear.md"), bear).unwrap();
    let convert = ImportCommands
        .invoke(
            "import.convert_legacy",
            args.clone(),
            InvokeMode::DryRun,
            &mut host,
        )
        .unwrap();
    in_italiano(plan_summary(&convert), "piano di convert_legacy");
    let convert = ImportCommands
        .invoke("import.convert_legacy", args, InvokeMode::Apply, &mut host)
        .unwrap();
    in_italiano(convert.notify.as_ref().unwrap(), "esito di convert_legacy");
    in_italiano(
        &convert.undo.as_ref().unwrap().label,
        "Annulla di convert_legacy",
    );
}

#[test]
fn stato_e_campione_rispondono_con_una_frase_e_i_dati_restano_nell_effetto() {
    let mut host = MemoryHost::new().with_import_provider(Box::new(JsonImport));
    stage(&mut host, "shell-1111", "bear.json", BEAR);
    let job = serde_json::json!({"job": "shell-1111"});

    let status = ImportCommands
        .invoke("import.status", job, InvokeMode::Apply, &mut host)
        .unwrap();
    let said = in_italiano(status.notify.as_ref().unwrap(), "import.status");
    assert!(
        said.starts_with("L'importazione di «bear.json» è in anteprima dal 14/11/2023"),
        "{said}"
    );
    assert!(said.contains("Note da importare: 2"), "{said}");
    assert!(!said.contains("\"manifest\""), "{said}");
    // I dati di prima, interi, per chi li leggeva: in un effetto che una
    // shell che non lo conosce ignora.
    match &status.effect {
        CommandEffect::Custom { ns, payload } => {
            assert_eq!(ns, "fub.import.status");
            assert_eq!(payload["status"], "staged");
            assert_eq!(payload["manifest"]["source_name"], "bear.json");
        }
        other => panic!("import.status senza dati: {other:?}"),
    }

    let sample = ImportCommands
        .invoke(
            "import.sample",
            serde_json::json!({"job": "shell-1111", "count": 1}),
            InvokeMode::Apply,
            &mut host,
        )
        .unwrap();
    let said = in_italiano(sample.notify.as_ref().unwrap(), "import.sample");
    assert!(
        said.starts_with("«bear.json» · Note: 2 · Le prime: "),
        "{said}"
    );

    let wrong = ImportCommands
        .invoke(
            "import.sample",
            serde_json::json!({"job": "shell-1111", "count": 99}),
            InvokeMode::Apply,
            &mut host,
        )
        .unwrap_err();
    in_italiano(wrong.message(), "campione fuori misura");

    let missing = ImportCommands
        .invoke(
            "import.status",
            serde_json::json!({"job": "shell-9999"}),
            InvokeMode::Apply,
            &mut host,
        )
        .unwrap_err();
    in_italiano(missing.message(), "importazione senza anteprima");
}

#[test]
fn i_comandi_accodati_mostrano_un_piano_e_dicono_dove_seguirli() {
    let mut host = MemoryHost::new().with_import_provider(Box::new(JsonImport));
    stage(&mut host, "shell-1111", "bear.json", BEAR);
    let job = serde_json::json!({"job": "shell-1111"});

    // La palette prova a vuoto e applica solo un piano: prima qui c'era una
    // notifica, e il commit dalla palette non partiva mai.
    let dry = ImportCommands
        .invoke("import.commit", job.clone(), InvokeMode::DryRun, &mut host)
        .unwrap();
    assert!(dry.notify.is_none(), "{dry:?}");
    assert_eq!(
        in_italiano(plan_summary(&dry), "piano di import.commit"),
        "Importa «bear.json» nel vault · Note: 2"
    );
    for command in ["import.cancel", "import.rollback", "import.abandon"] {
        let dry = ImportCommands
            .invoke(command, job.clone(), InvokeMode::DryRun, &mut host)
            .unwrap();
        in_italiano(plan_summary(&dry), command);
    }

    let queued = ImportCommands
        .invoke("import.commit", job, InvokeMode::Apply, &mut host)
        .unwrap();
    assert_eq!(
        in_italiano(queued.notify.as_ref().unwrap(), "import.commit accodato"),
        "Importazione di «bear.json» avviata: la segui nel centro attività."
    );
    assert!(
        matches!(&queued.effect, CommandEffect::Custom { ns, .. } if ns == "fub.transfer.queued"),
        "{queued:?}"
    );
}

#[test]
fn gli_errori_di_un_importazione_completata_si_leggono_in_italiano() {
    let mut host = MemoryHost::new().with_import_provider(Box::new(JsonImport));
    stage(&mut host, "shell-1111", "bear.json", BEAR);
    ImportPlugin
        .run_job(
            "import.transfer",
            serde_json::json!({"op":"commit", "job":"shell-1111"}),
            &mut host,
        )
        .unwrap();
    for op in ["abandon", "cancel"] {
        let error = ImportPlugin
            .run_job(
                "import.transfer",
                serde_json::json!({"op": op, "job": "shell-1111"}),
                &mut host,
            )
            .unwrap_err();
        let said = in_italiano(error.message(), op);
        assert!(said.contains("«bear.json»"), "{said}");
    }
    let again = ImportPlugin
        .run_job(
            "import.transfer",
            serde_json::json!({
                "op": "prepare", "job": "shell-1111",
                "source": ImportSource::text_source("bear.json", BEAR),
                "request": ImportRequest::apply(),
            }),
            &mut host,
        )
        .unwrap_err();
    in_italiano(again.message(), "anteprima già presente");
}

/// Un importatore che lascia un avviso solo.
struct UnAvviso;

impl ImportProvider for UnAvviso {
    fn can_handle(&self, _: &ImportSource) -> bool {
        true
    }

    fn import(
        &mut self,
        _: &ImportSource,
        request: &ImportRequest,
        _: &mut dyn HostApi,
    ) -> Result<ImportReport, PluginError> {
        let mut report = ImportReport::new(request.mode);
        report.log.push(TransferNote::info("read"));
        report.log.push(TransferNote::warning("a table stays text"));
        Ok(report)
    }
}

#[test]
fn lo_stato_conta_ogni_avviso_una_volta() {
    let mut host = MemoryHost::new();
    StagingManifest::prepare(
        "shell-1111",
        &ImportSource::text_source("Diario.txt", "x"),
        &ImportRequest::apply(),
        &mut UnAvviso,
        &mut host,
        42,
    )
    .unwrap();
    let status = ImportCommands
        .invoke(
            "import.status",
            serde_json::json!({"job": "shell-1111"}),
            InvokeMode::Apply,
            &mut host,
        )
        .unwrap();
    let said = in_italiano(status.notify.as_ref().unwrap(), "import.status");
    assert!(said.contains("Problemi: 1"), "{said}");

    // Una perdita che il giornale non dice si aggiunge a quelle che dice.
    let mut report = ImportReport::new(ImportMode::Preview);
    report.log.push(TransferNote::warning("a table stays text"));
    StagingManifest::stage(
        "shell-2222",
        &ImportSource::text_source("Altro.txt", "x"),
        report,
        vec![
            "Altro.txt: a table stays text".into(),
            "Altro.txt: a photo is missing".into(),
        ],
        &mut host,
        42,
    )
    .unwrap();
    let status = ImportCommands
        .invoke(
            "import.status",
            serde_json::json!({"job": "shell-2222"}),
            InvokeMode::Apply,
            &mut host,
        )
        .unwrap();
    let said = in_italiano(status.notify.as_ref().unwrap(), "import.status");
    assert!(said.contains("Problemi: 2"), "{said}");
}

/// Due anteprime chieste con lo stesso nome: la seconda si rifiuta finché la
/// prima è in coda o in anteprima, e i byte della prima restano i suoi.
#[test]
fn un_nome_in_uso_non_prende_i_byte_di_un_altra_importazione() {
    let mut host = MemoryHost::new().with_import_provider(Box::new(JsonImport));
    let prepare = |name: &str, body: &str| {
        serde_json::json!({
            "job": "stesso",
            "source_json": serde_json::to_string(&ImportSource::text_source(name, body)).unwrap(),
        })
    };
    let ask = |args, host: &mut MemoryHost| {
        ImportCommands.invoke("import.prepare", args, InvokeMode::Apply, host)
    };
    ask(prepare("bear.json", BEAR), &mut host).unwrap();
    let refused = ask(prepare("keep.json", KEEP), &mut host).unwrap_err();
    assert!(matches!(refused, PluginError::Conflict(_)), "{refused:?}");
    in_italiano(refused.message(), "nome già in uso");
    let waiting = "staging/stesso/incoming";
    assert_eq!(
        host.data_read(waiting).unwrap().as_deref(),
        Some(BEAR.as_bytes())
    );

    // Un'anteprima mai partita (Fub chiuso con la coda piena) si offre solo a
    // chi la scarta, e il nome torna libero.
    assert_eq!(
        offered("import.cancel", &host),
        vec![("stesso".to_string(), "stesso — senza anteprima".to_string())]
    );
    for command in [
        "import.commit",
        "import.rollback",
        "import.abandon",
        "import.status",
    ] {
        assert!(offered(command, &host).is_empty(), "{command}");
    }
    ImportPlugin
        .run_job(
            "import.transfer",
            serde_json::json!({"op": "cancel", "job": "stesso"}),
            &mut host,
        )
        .unwrap();
    assert!(host.data_read(waiting).unwrap().is_none());
    ask(prepare("keep.json", KEEP), &mut host).unwrap();
}
