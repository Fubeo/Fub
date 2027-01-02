//! Generic registry entry points for staged imports and portable exports.
//! Command invocation only validates and queues; the plugin runner owns I/O.
//! The importer and the exporter are the ones the host has registered
//! (`HostServices::run_import` / `run_export`), not a list carried here: a
//! third-party provider takes part in the same dispatch as the bundled ones.

use fub_abi::command::{
    Choice, CommandEffect, CommandOutcome, CommandPlan, CommandReach, CommandScope, CommandSpec,
    InvokeMode, ParamKind, ParamSpec,
};
use fub_abi::text::{Arg, Text};
use fub_abi::traits::{DataRead, HostApi, JobProgress, JobSpec};
use fub_abi::transfer::{
    ExportRequest, ImportMode, ImportOutcome, ImportReport, ImportRequest, ImportSource, NoteLevel,
    SourceContent,
};
use fub_abi::PluginError;

use crate::command_strings as strings;
use crate::common::bad_args;
use crate::template::{source_label, StagingManifest};

pub const IMPORT_PREPARE: &str = "import.prepare";
pub const IMPORT_SAMPLE: &str = "import.sample";
pub const IMPORT_STATUS: &str = "import.status";
pub const IMPORT_COMMIT: &str = "import.commit";
pub const IMPORT_CANCEL: &str = "import.cancel";
pub const IMPORT_ROLLBACK: &str = "import.rollback";
pub const IMPORT_ABANDON: &str = "import.abandon";
pub const EXPORT_RUN: &str = "export.run";
pub const TRANSFER_JOB: &str = "import.transfer";
/// Il namespace dell'effetto di un comando che ha accodato il job.
pub const TRANSFER_QUEUED: &str = "fub.transfer.queued";
/// Il namespace dei dati di `import.status`: `{manifest, status}`, lo stesso
/// JSON che il comando scriveva prima nella notifica.
pub const IMPORT_STATUS_DATA: &str = "fub.import.status";
/// Il namespace dei dati di `import.sample`: l'`ImportReport` del campione.
pub const IMPORT_SAMPLE_DATA: &str = "fub.import.sample";

/// Titoli e descrizioni sono chiavi del catalogo del plugin
/// ([`crate::command_strings`]): il registro le risolve nella lingua di chi
/// guarda.
fn param(name: &str, label: &str) -> ParamSpec {
    ParamSpec::new(name, Text::key(label), ParamKind::Text).required()
}
/// Il campo dell'importazione su cui lavora un comando. Qui è testo, perché
/// il plugin non sa quali importazioni ci sono quando dichiara i comandi:
/// l'host, che le legge, ne fa una scelta con [`job_choices`].
fn job_param() -> ParamSpec {
    param("job", strings::PARAM_JOB)
}
fn spec(
    id: &str,
    title: &str,
    description: &str,
    writes: bool,
    params: Vec<ParamSpec>,
) -> CommandSpec {
    let mut spec = CommandSpec::new(id, Text::key(title)).describing(Text::key(description));
    if writes {
        spec = spec.with_scope(CommandScope::writing(CommandReach::Vault));
    }
    for param in params {
        spec = spec.with_param(param);
    }
    spec
}
pub fn specs() -> Vec<CommandSpec> {
    use strings::*;
    vec![
        spec(
            IMPORT_PREPARE,
            PREPARE_TITLE,
            PREPARE_DESC,
            true,
            vec![
                param("job", PARAM_NEW_JOB),
                param("source_json", PARAM_SOURCE),
                ParamSpec::new("request_json", Text::key(PARAM_REQUEST), ParamKind::Text),
            ],
        ),
        spec(
            IMPORT_SAMPLE,
            SAMPLE_TITLE,
            SAMPLE_DESC,
            false,
            vec![
                job_param(),
                ParamSpec::new("count", Text::key(PARAM_COUNT), ParamKind::Number),
            ],
        ),
        spec(
            IMPORT_STATUS,
            STATUS_TITLE,
            STATUS_DESC,
            false,
            vec![job_param()],
        ),
        spec(
            IMPORT_COMMIT,
            COMMIT_TITLE,
            COMMIT_DESC,
            true,
            vec![job_param()],
        ),
        spec(
            IMPORT_CANCEL,
            CANCEL_TITLE,
            CANCEL_DESC,
            true,
            vec![job_param()],
        ),
        spec(
            IMPORT_ROLLBACK,
            ROLLBACK_TITLE,
            ROLLBACK_DESC,
            true,
            vec![job_param()],
        ),
        spec(
            IMPORT_ABANDON,
            ABANDON_TITLE,
            ABANDON_DESC,
            true,
            vec![job_param()],
        ),
        // Un export non scrive nel vault, ma accodarlo è un effetto: dichiarato
        // di sola lettura, il comando gira su un host in simulazione e il
        // guardiano gli nega il job.
        spec(
            EXPORT_RUN,
            EXPORT_TITLE,
            EXPORT_DESC,
            false,
            vec![param("request_json", PARAM_EXPORT_REQUEST)],
        )
        .with_scope(CommandScope::writing(CommandReach::Session)),
    ]
}

/// A che punto è un'importazione, per l'elenco da cui sceglierla.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum JobState {
    /// Chiesta, ma l'anteprima non c'è: è in coda, o Fub si è chiuso prima.
    Waiting,
    /// In anteprima, mai importata.
    Staged,
    /// Importata: il registro dice che il commit è finito.
    Committed,
    /// Il registro c'è ma il commit non è finito: da recuperare.
    Interrupted,
}

/// Se `command` può prendere un'importazione in `state`; `previewed` dice se
/// ha ancora il manifest dell'anteprima, che esempio e stato rileggono.
/// `None`: il comando non lavora su un'importazione che c'è già.
fn accepts(command: &str, state: JobState, previewed: bool) -> Option<bool> {
    Some(match command {
        IMPORT_SAMPLE | IMPORT_STATUS => previewed,
        IMPORT_COMMIT => previewed && state == JobState::Staged,
        IMPORT_CANCEL => state == JobState::Waiting || (previewed && state == JobState::Staged),
        IMPORT_ROLLBACK => matches!(state, JobState::Committed | JobState::Interrupted),
        IMPORT_ABANDON => state == JobState::Interrupted,
        _ => return None,
    })
}

/// Le importazioni fra cui un comando `import.*` sceglie, ciascuna con un
/// nome che si legge (la sorgente, lo stato, quando è stata preparata) e il
/// suo id come valore. Le più recenti per prime. `None` per un comando che
/// non lavora su un'importazione che c'è già (`import.prepare`, `export.run`).
///
/// Le legge dallo spazio dati del plugin: i manifest delle anteprime e i
/// registri dei commit. Un'importazione che non si rilegge resta fuori
/// dall'elenco; dalla riga di comando la si raggiunge ancora col suo id.
pub fn job_choices(command: &str, data: &dyn DataRead) -> Result<Option<Vec<Choice>>, PluginError> {
    if accepts(command, JobState::Staged, true).is_none() {
        return Ok(None);
    }
    let mut jobs: Vec<(u64, Choice)> = Vec::new();
    for (job, previewed) in known_jobs(data)? {
        let state = match crate::migration::status(&job, data) {
            Ok("committed") => JobState::Committed,
            Ok("recovery_required") => JobState::Interrupted,
            Ok(_) if previewed => JobState::Staged,
            Ok(_) => JobState::Waiting,
            Err(_) => continue,
        };
        let manifest = if previewed {
            StagingManifest::load(&job, data).ok()
        } else {
            None
        };
        if accepts(command, state, manifest.is_some()) != Some(true) {
            continue;
        }
        let when = manifest.as_ref().map(|manifest| manifest.staged_at);
        let name = manifest
            .map(|manifest| manifest.source_name)
            .filter(|name| !name.trim().is_empty())
            .unwrap_or_else(|| job.clone());
        let title = job_title(state, name, when);
        jobs.push((when.unwrap_or(0), Choice::new(job, title)));
    }
    jobs.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.value.cmp(&b.1.value)));
    Ok(Some(jobs.into_iter().map(|(_, choice)| choice).collect()))
}

/// Il nome di un'importazione nell'elenco.
fn job_title(state: JobState, name: String, when: Option<u64>) -> Text {
    let key = match (state, when) {
        (JobState::Waiting, _) => strings::JOB_WAITING,
        (JobState::Staged, _) => strings::JOB_STAGED,
        (JobState::Committed, Some(_)) => strings::JOB_COMMITTED,
        (JobState::Interrupted, Some(_)) => strings::JOB_INTERRUPTED,
        (JobState::Committed, None) => strings::JOB_COMMITTED_UNDATED,
        (JobState::Interrupted, None) => strings::JOB_INTERRUPTED_UNDATED,
    };
    let mut args = vec![Arg::text("name", name)];
    if let Some(when) = when {
        args.push(Arg::timestamp("when", when));
    }
    Text::message(key, args)
}

/// Gli id delle importazioni che lo spazio dati conosce, ciascuno con `true`
/// se ha ancora il manifest dell'anteprima. Un nome che non è un id valido
/// (un file estraneo) resta fuori.
fn known_jobs(data: &dyn DataRead) -> Result<Vec<(String, bool)>, PluginError> {
    let mut jobs = std::collections::BTreeMap::<String, bool>::new();
    for (prefix, previewed) in [
        (crate::template::MANIFEST_PREFIX, true),
        (crate::migration::JOURNAL_PREFIX, false),
    ] {
        // L'elenco vuole il nome della cartella, senza la barra in fondo.
        for path in data.data_list(prefix.trim_end_matches('/'))? {
            let name = path.strip_prefix(prefix).unwrap_or(&path);
            let Some(job) = name.strip_suffix(".json") else {
                continue;
            };
            if StagingManifest::validate_job(job).is_err() {
                continue;
            }
            *jobs.entry(job.to_string()).or_default() |= previewed;
        }
    }
    // Un'importazione mai arrivata all'anteprima ha solo i byte depositati: il
    // suo nome resta occupato finché non la si scarta.
    for path in data.data_list(crate::template::STAGING_PREFIX.trim_end_matches('/'))? {
        let job = path
            .strip_prefix(crate::template::STAGING_PREFIX)
            .and_then(|rest| rest.strip_suffix("/incoming"));
        if let Some(job) = job.filter(|job| StagingManifest::validate_job(job).is_ok()) {
            jobs.entry(job.to_string()).or_default();
        }
    }
    Ok(jobs.into_iter().collect())
}
fn required<'a>(args: &'a serde_json::Value, key: &str) -> Result<&'a str, PluginError> {
    args.get(key)
        .and_then(serde_json::Value::as_str)
        .ok_or_else(|| bad_args(format!("`{key}` must be text")))
}
fn result(value: impl serde::Serialize) -> Result<serde_json::Value, PluginError> {
    serde_json::to_value(value)
        .map_err(|e| bad_args(format!("transfer result cannot be encoded: {e}")))
}

pub fn invoke(
    command: &str,
    args: serde_json::Value,
    mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    let spec = specs()
        .into_iter()
        .find(|spec| spec.id == command)
        .ok_or_else(|| PluginError::UnknownCommand(command.to_string().into()))?;
    spec.validate_args(&args)?;
    if command == IMPORT_SAMPLE || command == IMPORT_STATUS {
        let job = required(&args, "job")?;
        let manifest = StagingManifest::load(job, host)?;
        // La frase è per chi guarda; i dati di prima, interi, viaggiano in un
        // effetto che una shell vecchia ignora e uno script legge.
        return if command == IMPORT_SAMPLE {
            let count = match args.get("count") {
                Some(value) => value
                    .as_u64()
                    .filter(|count| (1..=20).contains(count))
                    .ok_or_else(|| PluginError::BadArgs(Text::key(strings::ERR_SAMPLE_COUNT)))?
                    as usize,
                None => 10,
            };
            let sample = manifest.sample(count);
            let notify = sample_text(&manifest, &sample);
            Ok(
                CommandOutcome::notify(notify).with_effect(CommandEffect::Custom {
                    ns: IMPORT_SAMPLE_DATA.into(),
                    payload: result(sample)?,
                }),
            )
        } else {
            let status = crate::migration::status(job, host)?;
            let notify = status_text(&manifest, status);
            Ok(
                CommandOutcome::notify(notify).with_effect(CommandEffect::Custom {
                    ns: IMPORT_STATUS_DATA.into(),
                    payload: result(serde_json::json!({
                        "manifest": manifest,
                        "status": status,
                    }))?,
                }),
            )
        };
    }
    let payload = if command == IMPORT_PREPARE {
        let source: ImportSource = serde_json::from_str(required(&args, "source_json")?)
            .map_err(|e| bad_args(format!("source_json is not an ImportSource: {e}")))?;
        if !matches!(&source.content, SourceContent::Bytes(_)) {
            return Err(bad_args("a streamed source handle expires before the background job; provide selected source bytes"));
        }
        let request: ImportRequest =
            match args.get("request_json").and_then(serde_json::Value::as_str) {
                Some(raw) => serde_json::from_str(raw)
                    .map_err(|e| bad_args(format!("request_json is not an ImportRequest: {e}")))?,
                None => ImportRequest::apply(),
            };
        if request.mode != ImportMode::Apply {
            return Err(bad_args(
                "prepare needs an apply request; it runs its own read-only preview",
            ));
        }
        if request
            .options
            .get("token")
            .and_then(serde_json::Value::as_str)
            .is_some()
        {
            return Err(bad_args(
                "raw API tokens cannot be queued or persisted: save the token with `connector.token`, or use token_env",
            ));
        }
        let job = required(&args, "job")?;
        StagingManifest::validate_job(job)?;
        // Un nome è di un'importazione sola, dal comando alla fine: i byte di
        // una seconda finirebbero sotto la prima ancora in coda.
        if host
            .data_read(&StagingManifest::incoming_path(job))?
            .is_some()
            || host
                .data_read(&StagingManifest::manifest_path(job))?
                .is_some()
        {
            return Err(PluginError::Conflict(strings::named(
                strings::ERR_ALREADY_STAGED,
                source_label(job, host),
            )));
        }
        // I byte non viaggiano nel payload del job: un JSON di numeri costa
        // decine di volte la sorgente, e la coda lo terrebbe in memoria fino
        // alla partenza. Si depositano subito nello spazio privato, e il job li
        // rilegge da lì.
        let SourceContent::Bytes(bytes) = &source.content else {
            unreachable!("controllato sopra")
        };
        let mut payload = serde_json::json!({
            "op": "prepare",
            "job": job,
            "source": ImportSource { content: SourceContent::Bytes(Vec::new()), ..source.clone() },
            "request": request,
        });
        if !mode.is_dry_run() {
            host.data_write(&StagingManifest::incoming_path(job), bytes)?;
            payload["incoming"] = serde_json::Value::Bool(true);
        }
        payload
    } else if command == EXPORT_RUN {
        let request: ExportRequest = serde_json::from_str(required(&args, "request_json")?)
            .map_err(|e| bad_args(format!("request_json is not an ExportRequest: {e}")))?;
        // I due id del vecchio PDF di solo testo restano sinonimi del comando
        // nuovo: chi li chiama ancora non si rompe (`export_pdf`).
        if crate::export_pdf::is_legacy_target(&request.target) {
            return crate::export_pdf::forward(&request, host);
        }
        if !host
            .export_targets()?
            .iter()
            .any(|t| t.id == request.target)
        {
            return Err(PluginError::BadArgs(Text::message(
                strings::ERR_UNKNOWN_TARGET,
                vec![Arg::text("target", request.target.clone())],
            )));
        }
        serde_json::json!({"op":"export", "request":request})
    } else {
        serde_json::json!({"op":command.strip_prefix("import.").unwrap_or(""), "job":required(&args,"job")?})
    };
    let op = payload["op"].as_str().unwrap_or("").to_owned();
    let phrases = Queued::of(&op);
    if mode.is_dry_run() {
        // Un piano, non una notifica: la palette prova prima a vuoto ogni
        // comando che scrive nel vault, e applica solo dopo «Applica» su un
        // piano. Con una notifica il lavoro non partiva mai.
        let summary = queued_text(phrases.plan, command, &payload, host);
        return Ok(
            CommandOutcome::done().with_effect(CommandEffect::Plan(CommandPlan {
                summary,
                ..CommandPlan::default()
            })),
        );
    }
    let notify = queued_text(phrases.queued, command, &payload, host);
    let left = (op == "prepare").then(|| payload["job"].as_str().unwrap_or("").to_owned());
    let id = match host.spawn_job(JobSpec {
        job: TRANSFER_JOB.to_string(),
        payload,
    }) {
        Ok(id) => id,
        Err(refused) => {
            // Senza il job nessuno leggerebbe i byte depositati per lui.
            if let Some(job) = left {
                host.data_remove(&StagingManifest::incoming_path(&job))?;
            }
            return Err(refused);
        }
    };
    // L'id del job nell'esito, tipizzato: chi aspetta il `job_done` lo
    // riconosce da questo, non dalla frase.
    Ok(
        CommandOutcome::notify(notify).with_effect(CommandEffect::Custom {
            ns: TRANSFER_QUEUED.into(),
            payload: serde_json::json!({ "job_id": id.0.to_string(), "op": op }),
        }),
    )
}

/// Le due frasi di un comando che accoda un lavoro: il piano della prova a
/// vuoto e l'avviso che il lavoro è partito.
struct Queued {
    plan: &'static str,
    queued: &'static str,
}

impl Queued {
    fn of(op: &str) -> Queued {
        let (plan, queued) = match op {
            "prepare" => (strings::PLAN_PREPARE, strings::QUEUED_PREPARE),
            "commit" => (strings::PLAN_COMMIT, strings::QUEUED_COMMIT),
            "cancel" => (strings::PLAN_CANCEL, strings::QUEUED_CANCEL),
            "rollback" => (strings::PLAN_ROLLBACK, strings::QUEUED_ROLLBACK),
            "abandon" => (strings::PLAN_ABANDON, strings::QUEUED_ABANDON),
            _ => (strings::PLAN_EXPORT, strings::QUEUED_EXPORT),
        };
        Queued { plan, queued }
    }
}

/// Una frase di [`Queued`] coi suoi argomenti: il nome della sorgente per
/// un'importazione (e le note, per il piano del commit), il nome del formato
/// per un'esportazione.
fn queued_text(key: &str, command: &str, payload: &serde_json::Value, host: &dyn HostApi) -> Text {
    if command == EXPORT_RUN {
        let id = payload["request"]["target"].as_str().unwrap_or_default();
        let target = host
            .export_targets()
            .ok()
            .and_then(|targets| targets.into_iter().find(|t| t.id == id))
            .map_or_else(|| id.to_string(), |t| t.name);
        return Text::message(key, vec![Arg::text("target", target)]);
    }
    let job = payload["job"].as_str().unwrap_or_default();
    if command == IMPORT_PREPARE {
        let name = payload["source"]["name"]
            .as_str()
            .filter(|name| !name.trim().is_empty())
            .unwrap_or(job);
        return strings::named(key, name);
    }
    match StagingManifest::load(job, host) {
        Ok(manifest) => Text::message(
            key,
            vec![
                Arg::text("name", manifest.label()),
                Arg::int("notes", notes_to_import(&manifest) as i64),
            ],
        ),
        Err(_) => Text::message(key, vec![Arg::text("name", job), Arg::int("notes", 0)]),
    }
}

/// Le note che l'anteprima crea o sostituisce: quelle che l'importazione
/// scrive nel vault.
fn notes_to_import(manifest: &StagingManifest) -> usize {
    manifest
        .preview
        .documents
        .iter()
        .filter(|doc| {
            matches!(
                doc.outcome,
                ImportOutcome::Created | ImportOutcome::Replaced
            )
        })
        .count()
}

/// I problemi dell'anteprima: le righe del giornale che non sono semplici
/// informazioni, più le perdite che il giornale non dice. Il manifest ripete
/// le prime, già scritte, in `losses`: si contano una volta sola.
fn problems(manifest: &StagingManifest) -> usize {
    let logged: Vec<String> = manifest
        .preview
        .log
        .iter()
        .filter(|note| note.level != NoteLevel::Info)
        .map(|note| crate::template::loss_line(note, &manifest.source_name))
        .collect();
    let said: std::collections::HashSet<&String> = logged.iter().collect();
    let only_lost = manifest.losses.iter().filter(|line| !said.contains(line));
    logged.len() + only_lost.count()
}

/// La risposta leggibile di `import.status`.
fn status_text(manifest: &StagingManifest, status: &str) -> Text {
    let key = match status {
        "committed" => strings::STATUS_COMMITTED,
        "recovery_required" => strings::STATUS_INTERRUPTED,
        _ => strings::STATUS_STAGED,
    };
    Text::message(
        key,
        vec![
            Arg::text("name", manifest.label()),
            Arg::timestamp("when", manifest.staged_at),
            Arg::int("notes", notes_to_import(manifest) as i64),
            Arg::int("problems", problems(manifest) as i64),
        ],
    )
}

/// La risposta leggibile di `import.sample`: quante note, e i nomi delle prime.
fn sample_text(manifest: &StagingManifest, sample: &ImportReport) -> Text {
    let notes = notes_to_import(manifest);
    let list = sample
        .documents
        .iter()
        .map(|doc| doc.doc.to_string())
        .collect::<Vec<_>>()
        .join(", ");
    let problems = Arg::int("problems", problems(manifest) as i64);
    let name = Arg::text("name", manifest.label());
    if notes == 0 {
        return Text::message(strings::SAMPLE_EMPTY, vec![name, problems]);
    }
    Text::message(
        strings::SAMPLE_RESULT,
        vec![
            name,
            Arg::int("notes", notes as i64),
            Arg::text("list", list),
            problems,
        ],
    )
}

pub fn run_job(
    job: &str,
    payload: serde_json::Value,
    host: &mut dyn HostApi,
) -> Result<serde_json::Value, PluginError> {
    if job != TRANSFER_JOB {
        return Err(PluginError::UnknownJob(job.to_string().into()));
    }
    let op = required(&payload, "op")?;
    // Niente frase d'avanzamento: è prosa per chi guarda, e questo job non sa
    // in che lingua parla (l'etichetta è una `String`, che nessun catalogo
    // risolve). Il nome del lavoro lo dà la shell, che l'ha chiesto e conosce
    // la lingua dell'interfaccia; un `op` scritto qui arrivava al centro
    // attività come «export» o «prepare complete».
    host.report_progress(JobProgress {
        done: 0,
        total: Some(2),
        label: None,
    });
    let value = match op {
        "prepare" => {
            let name = required(&payload, "job")?;
            let mut source: ImportSource = serde_json::from_value(payload["source"].clone())
                .map_err(|e| bad_args(format!("invalid job source: {e}")))?;
            let incoming = payload["incoming"].as_bool() == Some(true);
            if incoming {
                let bytes = host
                    .data_read(&StagingManifest::incoming_path(name))?
                    .ok_or_else(|| {
                        PluginError::BadArgs(strings::named(
                            strings::ERR_SOURCE_GONE,
                            source.name.clone(),
                        ))
                    })?;
                source.content = SourceContent::Bytes(bytes);
            }
            let request: ImportRequest = serde_json::from_value(payload["request"].clone())
                .map_err(|e| bad_args(format!("invalid job request: {e}")))?;
            let now_ms = host.now_unix_millis();
            let prepared =
                StagingManifest::prepare_registered(name, &source, &request, host, now_ms);
            // La copia di passaggio non serve più, riuscito o no: la
            // preparazione ha la sua, verificata, accanto al manifest.
            if incoming {
                host.data_remove(&StagingManifest::incoming_path(name))?;
            }
            result(prepared?)?
        }
        "commit" => {
            let name = required(&payload, "job")?;
            result(crate::migration::commit_registered(name, host)?)?
        }
        "cancel" => {
            StagingManifest::cancel(required(&payload, "job")?, host)?;
            serde_json::json!({"cancelled":true})
        }
        "rollback" => {
            crate::migration::rollback(required(&payload, "job")?, host)?;
            serde_json::json!({"rolled_back":true})
        }
        "abandon" => {
            crate::migration::abandon(required(&payload, "job")?, host)?;
            serde_json::json!({"abandoned":true})
        }
        "export" => {
            let request: ExportRequest = serde_json::from_value(payload["request"].clone())
                .map_err(|e| bad_args(format!("invalid export request: {e}")))?;
            result(host.run_export(&request)?)?
        }
        _ => return Err(bad_args(format!("unknown transfer job operation `{op}`"))),
    };
    host.report_progress(JobProgress {
        done: 2,
        total: Some(2),
        label: None,
    });
    Ok(value)
}
