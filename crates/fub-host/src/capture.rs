//! La cattura rapida: un testo che arriva da fuori (il clipper del browser, la
//! condivisione mobile, la CLI, un URI `fub://capture`) e diventa una nota del
//! vault.
//!
//! È **un** comando dell'host, [`CAPTURE_APPLY`], e i trasporti lo chiamano
//! invece di ricomporlo. Erano quattro copie, e divergevano nel nome della
//! nota, nel separatore fra i blocchi, nella riga della fonte e nel controllo
//! del vault. La validazione è quella di [`validate_capture_v1`]; le scritture
//! passano dai comandi del registro (`note.create`, `note.from_template`,
//! `note.daily`, `note.property.set`), con le loro regole di nome e di formato.
//!
//! **L'ordine delle scritture è la garanzia.** Ogni controllo viene prima di
//! ogni scrittura: il formato della destinazione deve dichiarare
//! [`source::PROSE`], perché il testo catturato è Markdown scritto dentro un
//! sorgente. Poi le proprietà, che ripetute non cambiano niente, e per ultimo
//! il testo, in una scrittura sola: è l'unico passo che ripetuto duplicherebbe
//! qualcosa, quindi un nuovo tentativo dopo un errore non trova mai metà
//! cattura. Una nota nata da questa cattura e rimasta senza testo torna nel
//! cestino; una che c'era già riprende le proprietà che aveva.
//!
//! **Una destinazione sola.** Il documento si risolve una volta, sotto il turno
//! di scrittura, col nome che avrà sul disco; un ambito ristretto
//! ([`PairScope`]) giudica quello, e quello si scrive. Chi chiede con un ambito
//! passa le sue cartelle al comando ([`apply_within`]) invece di chiedere prima
//! dove andrebbe la cattura: fra le due domande la risposta può cambiare.
//!
//! [`new_note`] è `fub://new` con le stesse regole: il nome dal titolo quando
//! manca, il titolo `# …` dove comincia il corpo, e le stesse garanzie.

use fub_abi::command::{
    Args, CommandEffect, CommandOutcome, CommandPlan, CommandReach, CommandScope, CommandSpec,
    InvokeMode, ParamKind, ParamSpec,
};
use fub_abi::edit::{Revision, WriteBase};
use fub_abi::event::Actor;
use fub_abi::model::DocId;
use fub_abi::options::{source, syntax};
use fub_abi::rules::folders;
use fub_abi::rules::path_policy::{self, Naming};
use fub_abi::rules::text_policy;
use fub_abi::text::{Arg, Text};
use fub_abi::PluginError;
use fub_kernel::JournalOp;

use crate::automation::{
    validate_capture_v1, validate_target_path, validate_title, AutomationError, CaptureMode,
    CapturePayloadV1, PairScope,
};
use crate::Host;

/// L'id del comando.
pub const CAPTURE_APPLY: &str = "capture.apply";

const PAYLOAD: &str = "payload_json";
const TEMPLATE: &str = "template";
/// Le sole cartelle in cui la cattura può scrivere, come elenco JSON.
const FOLDERS: &str = "folders";

// I comandi del registro che la cattura compone. Si nominano per id: ognuno è
// di una feature che si può spegnere, e allora la risposta giusta è il suo
// `UnknownCommand`, prima di qualunque scrittura.
const NOTE_CREATE: &str = "note.create";
const NOTE_FROM_TEMPLATE: &str = "note.from_template";
const NOTE_DAILY: &str = "note.daily";
const NOTE_PROPERTY_SET: &str = "note.property.set";
const NOTE_TRASH: &str = "note.trash";

/// Quanto del titolo diventa nome: abbastanza per riconoscerlo, e sotto il
/// limite di un segmento anche con l'estensione e con caratteri da 4 byte.
const STEM_MAX_CHARS: usize = 80;
const STEM_MAX_BYTES: usize = 200;

/// Quante volte si prova a scrivere il testo in una nota che continua a
/// cambiare, prima di rispondere con il conflitto.
const TEXT_ATTEMPTS: usize = 3;

/// La spec del comando: una sola, per l'elenco e per il dispatcher.
pub(crate) fn spec() -> CommandSpec {
    CommandSpec::new(CAPTURE_APPLY, Text::key("host.capture.title"))
        .describing(Text::key("host.capture.desc"))
        .with_param(
            ParamSpec::new(
                PAYLOAD,
                Text::key("host.param.capture_payload"),
                ParamKind::Text,
            )
            .required(),
        )
        .with_param(ParamSpec::new(
            TEMPLATE,
            Text::key("host.param.template"),
            ParamKind::Text,
        ))
        .with_param(ParamSpec::new(
            FOLDERS,
            Text::key("host.param.folder"),
            ParamKind::Text,
        ))
        .with_scope(CommandScope::writing(CommandReach::Vault))
}

/// `capture.apply` dal registro: il payload arriva come testo JSON, come ogni
/// forma strutturata che attraversa `invoke_command`.
pub(crate) fn invoke(
    host: &Host,
    vault: Option<&str>,
    args: serde_json::Value,
    mode: InvokeMode,
) -> Result<CommandOutcome, PluginError> {
    spec().validate_args(&args)?;
    // La validazione legge `null` come un argomento non dato. Qui non dato vuol
    // dire tutto il vault, quindi un limite scritto male è un errore.
    let folders = match args.get(FOLDERS) {
        None => None,
        Some(serde_json::Value::String(raw)) => Some(raw.as_str()),
        Some(_) => {
            return Err(invalid(AutomationError::bad_args(format!(
                "`{FOLDERS}` non è un elenco di cartelle"
            ))))
        }
    };
    let args = Args::new(&args);
    let raw = args.text(PAYLOAD).expect("spec validata");
    let payload: CapturePayloadV1 = serde_json::from_str(raw).map_err(|why| {
        PluginError::BadArgs(Text::message(
            "host.capture.payload",
            vec![Arg::text("why", why.to_string())],
        ))
    })?;
    let template = args.text(TEMPLATE);
    let scope = match folders {
        None => PairScope::WholeVault,
        Some(raw) => {
            let folders: Vec<String> = serde_json::from_str(raw).map_err(|why| {
                invalid(AutomationError::bad_args(format!(
                    "`{FOLDERS}` non è un elenco di cartelle: {why}"
                )))
            })?;
            PairScope::of_folders(&folders).map_err(invalid)?
        }
    };
    if mode.is_dry_run() {
        let doc = Capture::clip(host, vault, &payload, template)?
            .within(&scope)
            .resolved()?;
        let summary = Text::message(
            "host.capture.plan",
            vec![
                Arg::text("title", payload.title.trim()),
                Arg::text("doc", doc.as_str()),
            ],
        );
        return Ok(CommandOutcome::done().with_effect(CommandEffect::Plan(
            CommandPlan::of_edits(summary, Vec::new()).with_doc(doc),
        )));
    }
    let doc = apply_within(host, vault, &payload, template, &scope)?;
    Ok(CommandOutcome::notify(Text::message(
        "host.capture.done",
        vec![Arg::text("doc", doc.as_str())],
    ))
    .with_effect(CommandEffect::Navigate { doc }))
}

/// Dove andrebbe la cattura, senza scrivere niente: ogni controllo di
/// [`apply`] che si può fare prima di una scrittura.
pub fn plan(
    host: &Host,
    vault: Option<&str>,
    payload: &CapturePayloadV1,
    template: Option<&str>,
) -> Result<DocId, PluginError> {
    Capture::clip(host, vault, payload, template)?.resolved()
}

/// Scrive la cattura e dice in quale documento.
///
/// Il vault è quello che il payload nomina, altrimenti `vault`, e deve essere
/// già aperto: aprirlo, e decidere se chi chiede può scriverci, è del
/// trasporto. `template` vale soltanto per `create`.
pub fn apply(
    host: &Host,
    vault: Option<&str>,
    payload: &CapturePayloadV1,
    template: Option<&str>,
) -> Result<DocId, PluginError> {
    apply_within(host, vault, payload, template, &PairScope::WholeVault)
}

/// [`apply`] per chi può scrivere soltanto in `scope`. Fuori risponde
/// `PermissionDenied` prima di scrivere, con le cartelle permesse nel messaggio
/// e mai la nota, che ci sia o no.
pub fn apply_within(
    host: &Host,
    vault: Option<&str>,
    payload: &CapturePayloadV1,
    template: Option<&str>,
    scope: &PairScope,
) -> Result<DocId, PluginError> {
    Capture::clip(host, vault, payload, template)?
        .within(scope)
        .write()
}

/// Gli argomenti di [`CAPTURE_APPLY`] per una cattura limitata a `folders`.
pub fn limited_args(
    payload: &CapturePayloadV1,
    folders: &[String],
) -> Result<serde_json::Value, PluginError> {
    let json = |text: Result<String, serde_json::Error>| {
        text.map_err(|why| PluginError::Internal(why.to_string().into()))
    };
    Ok(serde_json::json!({
        PAYLOAD: json(serde_json::to_string(payload))?,
        FOLDERS: json(serde_json::to_string(folders))?,
    }))
}

/// La nota che `append` e `prepend` nominano, col nome che ha: si giudica e si
/// apre quello, anche se un nome nuovo si scriverebbe in un altro modo.
fn existing_note(payload: &CapturePayloadV1) -> Result<DocId, PluginError> {
    let note = payload.target.note.as_deref().unwrap_or_default();
    crate::doc_id(&path_policy::from_outside(note))
}

/// La nota che `fub://new` chiede.
#[derive(Clone, Copy, Debug, Default)]
pub struct NewNote<'a> {
    /// La cartella, se il nome non ne nomina già una.
    pub folder: Option<&'a str>,
    /// Il nome voluto. Senza, quello del titolo; senza titolo, quello che
    /// sceglie il comando.
    pub name: Option<&'a str>,
    /// Il titolo, che la nota riceve in testa al corpo come `# {title}`.
    pub title: Option<&'a str>,
    /// Il template da cui nasce, invece di una nota vuota.
    pub template: Option<&'a str>,
}

/// Crea la nota di `fub://new` e dice quale; in [`InvokeMode::DryRun`] dice
/// soltanto quale nascerebbe, dopo gli stessi controlli. Nome, posto del
/// titolo e ordine delle scritture sono quelli della cattura.
pub fn new_note(
    host: &Host,
    vault: Option<&str>,
    note: &NewNote<'_>,
    mode: InvokeMode,
) -> Result<DocId, PluginError> {
    let capture = Capture::new_note(host, vault, note)?;
    if mode.is_dry_run() {
        return capture.resolved();
    }
    capture.write()
}

/// Una cattura validata, con la destinazione già decisa.
struct Capture<'a> {
    host: &'a Host,
    vault: Option<&'a str>,
    target: Target,
    content: Content<'a>,
    /// Dove chi chiede può scrivere.
    scope: PairScope,
}

/// Che cosa si scrive nel documento.
enum Content<'a> {
    /// Il blocco di una cattura: il titolo, il testo e la fonte.
    Clip(&'a CapturePayloadV1),
    /// Soltanto il titolo, in testa al corpo: `fub://new?title=`.
    Title(&'a str),
    /// Niente: la nota nasce com'è.
    Nothing,
}

/// Dove va il testo.
enum Target {
    /// Un documento che c'è già: `append` e `prepend`.
    Existing { doc: DocId, prepend: bool },
    /// Un documento che un comando del registro crea, o apre se c'è già
    /// (`note.daily`).
    Made {
        command: &'static str,
        args: serde_json::Value,
    },
}

impl<'a> Capture<'a> {
    fn clip(
        host: &'a Host,
        vault: Option<&'a str>,
        payload: &'a CapturePayloadV1,
        template: Option<&str>,
    ) -> Result<Self, PluginError> {
        validate_capture_v1(payload).map_err(|why| refused(host, vault, &why))?;
        let template = template.map(str::trim).filter(|t| !t.is_empty());
        if let Some(template) = template {
            if payload.target.mode != CaptureMode::Create {
                return Err(PluginError::BadArgs(Text::key(
                    "host.capture.template_mode",
                )));
            }
            validate_target_path("template", template, false)
                .map_err(|why| refused(host, vault, &why))?;
        }
        let target = match payload.target.mode {
            CaptureMode::Append | CaptureMode::Prepend => Target::Existing {
                doc: existing_note(payload)?,
                prepend: payload.target.mode == CaptureMode::Prepend,
            },
            CaptureMode::Daily => Target::Made {
                command: NOTE_DAILY,
                args: serde_json::json!({}),
            },
            CaptureMode::Create => {
                let mut args = new_note_args(
                    payload.target.folder.as_deref(),
                    payload.target.note.as_deref(),
                    Some(&payload.title),
                );
                match template {
                    Some(template) => {
                        args.insert(TEMPLATE.into(), template.into());
                        Target::Made {
                            command: NOTE_FROM_TEMPLATE,
                            args: args.into(),
                        }
                    }
                    None => {
                        // Le proprietà nascono con la nota, nella stessa
                        // creazione: non c'è un momento in cui manchino.
                        if let Some(properties) = &payload.properties {
                            let json = serde_json::Value::Object(properties.clone()).to_string();
                            args.insert("properties".into(), json.into());
                        }
                        Target::Made {
                            command: NOTE_CREATE,
                            args: args.into(),
                        }
                    }
                }
            }
        };
        Ok(Capture {
            host,
            vault: payload.target.vault.as_deref().or(vault),
            target,
            content: Content::Clip(payload),
            scope: PairScope::WholeVault,
        })
    }

    fn new_note(
        host: &'a Host,
        vault: Option<&'a str>,
        note: &NewNote<'a>,
    ) -> Result<Self, PluginError> {
        for (field, value, is_new) in [
            ("folder", note.folder, true),
            ("name", note.name, true),
            ("template", note.template, false),
        ] {
            if let Some(value) = value {
                validate_target_path(field, value, is_new)
                    .map_err(|why| refused(host, vault, &why))?;
            }
        }
        if let Some(title) = note.title {
            validate_title(title).map_err(|why| refused(host, vault, &why))?;
        }
        let title = note.title.map(str::trim);
        let mut args = new_note_args(note.folder, note.name, title);
        let command = match note.template.map(str::trim).filter(|t| !t.is_empty()) {
            Some(template) => {
                args.insert(TEMPLATE.into(), template.into());
                NOTE_FROM_TEMPLATE
            }
            None => NOTE_CREATE,
        };
        Ok(Capture {
            host,
            vault,
            target: Target::Made {
                command,
                args: args.into(),
            },
            content: title.map_or(Content::Nothing, Content::Title),
            scope: PairScope::WholeVault,
        })
    }

    /// La stessa cattura, di chi può scrivere soltanto in `scope`.
    fn within(mut self, scope: &PairScope) -> Self {
        self.scope = scope.clone();
        self
    }

    /// Il documento che la cattura scriverebbe, senza scrivere: risolto,
    /// giudicato e controllato come in [`write`](Self::write).
    fn resolved(&self) -> Result<DocId, PluginError> {
        self.checked(&self.day()?)
    }

    /// La data civile di adesso, chiesta una volta: la giornaliera risolta e
    /// quella scritta sono dello stesso giorno anche a cavallo della
    /// mezzanotte. `None` per ogni altra destinazione.
    fn day(&self) -> Result<Option<String>, PluginError> {
        #[cfg(feature = "template")]
        if let Target::Made {
            command: NOTE_DAILY,
            ..
        } = &self.target
        {
            let (now, locale) = self.host.vault_clock(self.vault)?;
            return fub_features::template::civil_date(now, &locale).map(Some);
        }
        Ok(None)
    }

    /// Il documento risolto, dopo il giudizio dell'ambito e i controlli.
    ///
    /// Con un ambito ristretto il giudizio viene prima di ogni controllo che
    /// legge il documento o lo nomina: per una nota nominata, prima di leggerla;
    /// per una che un comando sceglie, su un piano senza proprietà, che del
    /// documento non guarda il formato.
    fn checked(&self, day: &Option<String>) -> Result<DocId, PluginError> {
        if self.scope != PairScope::WholeVault {
            let doc = match &self.target {
                Target::Existing { doc, .. } => doc.clone(),
                Target::Made { command, args } => {
                    // Il template prima di tutto: il piano lo legge, e direbbe
                    // se c'è anche fuori dall'ambito.
                    if let Some(name) = args.get(TEMPLATE).and_then(|name| name.as_str()) {
                        self.admits(&self.template(name)?)?;
                    }
                    let mut args = args.clone();
                    if let Some(args) = args.as_object_mut() {
                        args.remove("properties");
                    }
                    self.destination(command, &args, day)
                        .map_err(without_a_name)?
                }
            };
            self.admits(&doc)?;
        }
        let doc = self.planned(day)?;
        // Il piano intero è lo stesso documento: il secondo giudizio non si
        // fida che resti così.
        self.admits(&doc)?;
        Ok(doc)
    }

    /// Il documento del template `name`, con la regola del comando che lo legge.
    #[cfg(feature = "template")]
    fn template(&self, name: &str) -> Result<DocId, PluginError> {
        let workspace = self
            .host
            .with_session(self.vault, |session| session.workspace().clone())?;
        let workspace = workspace.read()?;
        workspace.with_read_host(fub_features::template::TEMPLATE_ID, |host| {
            fub_features::template::template_document(host, name)
        })
    }

    /// Senza i template il comando non c'è, e il piano lo dirà.
    #[cfg(not(feature = "template"))]
    fn template(&self, name: &str) -> Result<DocId, PluginError> {
        Ok(DocId::new(name))
    }

    /// `doc` è dove chi chiede può scrivere?
    fn admits(&self, doc: &DocId) -> Result<(), PluginError> {
        if self.scope == PairScope::WholeVault {
            return Ok(());
        }
        let root = self.host.root(self.vault)?;
        self.scope.admits(root.as_std_path(), doc).map_err(invalid)
    }

    /// Il documento che `command` creerebbe, o aprirebbe, detto dal suo piano.
    fn destination(
        &self,
        command: &str,
        args: &serde_json::Value,
        day: &Option<String>,
    ) -> Result<DocId, PluginError> {
        let outcome = self.host.invoke_user_command(
            self.vault,
            command,
            dated(args, day),
            InvokeMode::DryRun,
        )?;
        match outcome.effect {
            CommandEffect::Plan(plan) => {
                plan.docs.into_iter().next().ok_or_else(|| unnamed(command))
            }
            _ => Err(unnamed(command)),
        }
    }

    /// Il documento che la cattura scriverebbe, dopo i controlli che non
    /// scrivono: che il documento ci sia se deve esserci, e che il suo
    /// formato accetti il testo, se ce n'è, e le proprietà, se ce ne sono.
    fn planned(&self, day: &Option<String>) -> Result<DocId, PluginError> {
        let doc = match &self.target {
            Target::Existing { doc, .. } => {
                self.host.read_document(self.vault, doc)?;
                doc.clone()
            }
            Target::Made { command, args } => self.destination(command, args, day)?,
        };
        if let Content::Nothing = self.content {
            return Ok(doc);
        }
        let format = self.host.format_of(self.vault, &doc)?;
        let understands = |name: &str| {
            format
                .as_ref()
                .is_some_and(|format| format.capabilities.supports(name))
        };
        if !understands(source::PROSE) {
            return Err(PluginError::BadArgs(Text::message(
                "host.capture.not_prose",
                vec![Arg::text("doc", doc.as_str())],
            )));
        }
        let properties = self.properties_asked();
        if properties.is_some_and(|p| !p.is_empty()) && !understands(syntax::FRONTMATTER) {
            return Err(PluginError::BadArgs(Text::message(
                "host.capture.no_properties",
                vec![Arg::text("doc", doc.as_str())],
            )));
        }
        Ok(doc)
    }

    /// Risolve la destinazione e la scrive, nell'ordine che rende sicuro un
    /// nuovo tentativo.
    ///
    /// Il turno di scrittura del vault si tiene per tutto: fra la risoluzione e
    /// la nascita della nota, fra questa e il testo, o fra il controllo e il cestino, un'altra
    /// scrittura di questo host aspetta. Chi scrive senza passare dall'host (un
    /// altro programma) si vede dalla revisione.
    fn write(&self) -> Result<DocId, PluginError> {
        let workspace = self
            .host
            .with_session(self.vault, |session| session.workspace().clone())?;
        let _turn = workspace.write_turn();
        let day = self.day()?;
        let resolved = self.checked(&day)?;
        let (doc, fresh) = match &self.target {
            Target::Existing { doc, .. } => (doc.clone(), false),
            Target::Made { command, args } => {
                #[cfg(test)]
                tests::meanwhile(tests::Moment::BeforeTheNote);
                let outcome = self.host.invoke_user_command(
                    self.vault,
                    command,
                    pinned(command, args, &day, &resolved),
                    InvokeMode::Apply,
                )?;
                // `note.daily` apre la nota del giorno se c'è già, e dà un
                // annullamento soltanto se l'ha creata lui: lo dice chi l'ha
                // fatto, non una domanda di prima. Gli altri due creano sempre.
                let fresh = *command != NOTE_DAILY || outcome.undo.is_some();
                #[cfg(test)]
                tests::meanwhile(tests::Moment::AfterACommand);
                match outcome.effect {
                    CommandEffect::Navigate { doc } => (doc, fresh),
                    _ => return Err(unnamed(command)),
                }
            }
        };
        // La nota com'era: se la cattura fallisce dopo una proprietà, torna così.
        let before = if fresh {
            None
        } else {
            self.host.read_document(self.vault, &doc).ok()
        };
        // Che cosa questa cattura ha lasciato nella nota, finché ci riesce.
        let mut left = match &before {
            Some((_, revision)) => Some(revision.clone()),
            None => self.revision(&doc),
        };
        let done = if doc == resolved {
            self.properties(&doc, &mut left)
                .and_then(|()| self.text(&doc))
        } else {
            // Il comando è finito altrove: un altro programma ha preso il nome
            // in mezzo. Quella nota nessuno l'ha giudicata.
            Err(moved(&resolved))
        };
        if let Err(error) = done {
            // Una nota che nel frattempo è cambiata contiene il lavoro di
            // qualcun altro: resta dov'è.
            let start = before.as_ref().map(|(_, revision)| revision);
            if start.is_some() && start == left.as_ref() {
                // Nessuna proprietà scritta: non c'è niente da disfare.
            } else if let (Some((source, start)), Some(last)) = (&before, &left) {
                if self.only_ours(&doc, Some(start), Some(last)) {
                    // Discende da `last`: chi scrive in mezzo vince lui.
                    let _ = self.host.write_document(
                        self.vault,
                        &doc,
                        source,
                        WriteBase::DescendsFrom(last.clone()),
                    );
                }
            } else if fresh && self.only_ours(&doc, None, left.as_ref()) {
                // La nota è nata qui e non ha ricevuto il testo: torna nel
                // cestino, così un nuovo tentativo ritrova il vault di prima.
                // Se anche questo fallisce, l'errore da dire resta il primo.
                let _ = self.host.invoke_user_command(
                    self.vault,
                    NOTE_TRASH,
                    serde_json::json!({ "doc": doc.as_str() }),
                    InvokeMode::Apply,
                );
            }
            return Err(error);
        }
        Ok(doc)
    }

    /// Nella nota c'è soltanto ciò che questa cattura ha lasciato in `left`?
    ///
    /// `left` è una rilettura, e fra la scrittura e la rilettura un altro
    /// programma può aver scritto: da sola non prova niente. Lo prova il
    /// registro del vault, che di ogni scrittura di Fub dice da quale revisione
    /// a quale: da `start`, o dalla nascita della nota, fino a `left` la catena
    /// dev'essere intera. Nel dubbio la risposta è no.
    fn only_ours(&self, doc: &DocId, start: Option<&Revision>, left: Option<&Revision>) -> bool {
        let Some(left) = left else { return false };
        if self.revision(doc).as_ref() != Some(left) {
            return false;
        }
        let Ok(journal) = self.host.journal(self.vault) else {
            return false;
        };
        // Il punto della catena raggiunto: da `start` riparte ogni volta che
        // una scrittura ne discende.
        let reached = |last: Option<Revision>, from: &Revision| {
            last.as_ref() == Some(from) || start == Some(from)
        };
        let mut last: Option<Revision> = None;
        for record in journal.records {
            let outside = record.origin.actor == Actor::Watcher;
            match record.op {
                JournalOp::Created { doc: made, to } if &made == doc => {
                    last = (!outside).then_some(to);
                }
                JournalOp::Edited {
                    doc: edited,
                    from,
                    to,
                    ..
                } if &edited == doc => {
                    last = (!outside && reached(last, &from)).then_some(to);
                }
                JournalOp::Written {
                    doc: written,
                    from,
                    to,
                } if &written == doc => {
                    last = from
                        .filter(|from| !outside && reached(last.take(), from))
                        .map(|_| to);
                }
                _ => {}
            }
        }
        last.as_ref() == Some(left)
    }

    /// La revisione di adesso, o `None` se la nota non si legge.
    fn revision(&self, doc: &DocId) -> Option<Revision> {
        let (_, revision) = self.host.read_document(self.vault, doc).ok()?;
        Some(revision)
    }

    /// Le proprietà che il payload chiede, nessuna fuori da una cattura.
    fn properties_asked(&self) -> Option<&'a serde_json::Map<String, serde_json::Value>> {
        match self.content {
            Content::Clip(payload) => payload.properties.as_ref(),
            Content::Title(_) | Content::Nothing => None,
        }
    }

    /// Le proprietà del payload, una per una. Ripeterle non cambia niente, ed
    /// è per questo che vengono prima del testo. Una nota di `note.create` le
    /// ha già, dalla nascita. `left` segue ciò che ognuna lascia nella nota.
    fn properties(&self, doc: &DocId, left: &mut Option<Revision>) -> Result<(), PluginError> {
        if matches!(
            self.target,
            Target::Made {
                command: NOTE_CREATE,
                ..
            }
        ) {
            return Ok(());
        }
        for (key, value) in self.properties_asked().into_iter().flatten() {
            // Il valore viaggia come JSON, che il comando legge come YAML: una
            // stringa resta una stringa anche quando si legge come un numero.
            self.host.invoke_user_command(
                self.vault,
                NOTE_PROPERTY_SET,
                serde_json::json!({ "doc": doc.as_str(), "key": key, "value": value.to_string() }),
                InvokeMode::Apply,
            )?;
            #[cfg(test)]
            tests::meanwhile(tests::Moment::AfterACommand);
            *left = self.revision(doc);
        }
        Ok(())
    }

    /// Il testo catturato. Se la nota cambia fra la lettura e la scrittura si
    /// rilegge e si riprova, al più [`TEXT_ATTEMPTS`] volte: un conflitto non ha
    /// scritto niente, quindi riprovare non duplica.
    fn text(&self, doc: &DocId) -> Result<(), PluginError> {
        for _ in 1..TEXT_ATTEMPTS {
            match self.text_once(doc) {
                Err(PluginError::Conflict(_)) => {}
                outcome => return outcome,
            }
        }
        self.text_once(doc)
    }

    /// Un tentativo: una scrittura sola che discende dalla lettura.
    fn text_once(&self, doc: &DocId) -> Result<(), PluginError> {
        if let Content::Nothing = self.content {
            return Ok(());
        }
        let (source, revision) = self.host.read_document(self.vault, doc)?;
        let eol = if source.contains("\r\n") {
            "\r\n"
        } else {
            "\n"
        };
        let (chunk, in_front) = match self.content {
            Content::Clip(payload) => (
                self.chunk(payload, eol)?,
                matches!(self.target, Target::Existing { prepend: true, .. }),
            ),
            Content::Title(title) => (format!("# {title}{eol}"), true),
            Content::Nothing => return Ok(()),
        };
        let text = if in_front {
            let (before, after) = source.split_at(self.body_start(doc, &source, &revision)?);
            let mut text = joined(before, &chunk, eol);
            if !after.is_empty() && !after.starts_with(['\n', '\r']) {
                text.push_str(eol);
            }
            text.push_str(after);
            text
        } else {
            joined(&source, &chunk, eol)
        };
        #[cfg(test)]
        tests::meanwhile(tests::Moment::BeforeTheText);
        self.host
            .write_document(self.vault, doc, &text, WriteBase::DescendsFrom(revision))?;
        Ok(())
    }

    /// Il blocco che la cattura scrive: il titolo, il testo e la fonte se c'è,
    /// con una riga vuota fra le parti e i terminatori di riga del documento.
    /// La riga della fonte è nella lingua del vault.
    fn chunk(&self, payload: &CapturePayloadV1, eol: &str) -> Result<String, PluginError> {
        let markdown = payload.markdown.replace("\r\n", "\n");
        let mut parts = vec![
            format!("# {}", payload.title.trim()),
            markdown.trim_matches('\n').to_string(),
        ];
        let url = payload.source_url.as_deref().map(str::trim);
        if let Some(url) = url.filter(|url| !url.is_empty()) {
            let line = Text::message("host.capture.source", vec![Arg::text("url", url)]);
            parts.push(self.host.core_phrase(self.vault, line)?);
        }
        let mut chunk = parts.join("\n\n");
        chunk.push('\n');
        Ok(match eol {
            "\n" => chunk,
            eol => chunk.replace('\n', eol),
        })
    }

    /// Dove comincia il corpo, che è dove `prepend` scrive: dopo il
    /// frontmatter, che deve restare la prima cosa del file, anche quando il
    /// provider non l'ha saputo leggere. Lo dice il modello
    /// ([`fub_abi::model::DocumentModel::body_start`]), qualunque sia la
    /// sintassi del frontmatter; letto fra due letture con la stessa revisione,
    /// parla dello stesso testo.
    fn body_start(
        &self,
        doc: &DocId,
        source: &str,
        revision: &Revision,
    ) -> Result<usize, PluginError> {
        let model = self.host.read_model(self.vault, doc)?;
        let (_, again) = self.host.read_document(self.vault, doc)?;
        if &again != revision {
            return Err(moved(doc));
        }
        let start = model.body_start(source).map_err(|span| {
            PluginError::Internal(
                format!(
                    "`{doc}`: il blocco in {}..{} è fuori dal sorgente",
                    span.start, span.end
                )
                .into(),
            )
        })?;
        Ok(start.unwrap_or(text_policy::bom_len(source)))
    }
}

/// Gli argomenti di `note.create` e `note.from_template` per il nome chiesto:
/// `name` se c'è, altrimenti il titolo ([`title_stem`]), e dentro `folder`.
/// Senza un nome, il nome lo sceglie il comando e la cartella gli si passa
/// com'è.
fn new_note_args(
    folder: Option<&str>,
    name: Option<&str>,
    title: Option<&str>,
) -> serde_json::Map<String, serde_json::Value> {
    let mut args = serde_json::Map::new();
    let folder = folder
        .map(|folder| folders::normalized(&path_policy::from_outside(folder)).to_string())
        .filter(|folder| !folder.is_empty());
    let name = name
        .map(path_policy::from_outside)
        .filter(|name| !name.is_empty())
        .or_else(|| title.and_then(title_stem));
    match (name, folder) {
        (Some(name), Some(folder)) => {
            args.insert("name".into(), format!("{folder}/{name}").into());
        }
        (Some(name), None) => {
            args.insert("name".into(), name.into());
        }
        (None, Some(folder)) => {
            args.insert("folder".into(), folder.into());
        }
        (None, None) => {}
    }
    args
}

/// Il titolo come nome di file: un segmento solo, senza i caratteri che un
/// filesystem si riserva, senza punti ai bordi (in testa nasconde il file, in
/// coda Windows lo tronca) e abbastanza corto. `None` se non ne esce un nome
/// nuovo valido, e allora il nome lo sceglie il comando.
fn title_stem(title: &str) -> Option<String> {
    let plain: String = title
        .chars()
        .map(|c| {
            if path_policy::RESERVED_CHARS.contains(&c) || c.is_control() {
                ' '
            } else {
                c
            }
        })
        .collect();
    let words = plain.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut stem = String::new();
    for c in words.trim_start_matches('.').chars().take(STEM_MAX_CHARS) {
        if stem.len() + c.len_utf8() > STEM_MAX_BYTES {
            break;
        }
        stem.push(c);
    }
    let stem = stem
        .trim_end_matches(|c: char| c == '.' || c.is_whitespace())
        .trim_start();
    (!stem.is_empty() && path_policy::check(stem, Naming::New).is_ok()).then(|| stem.to_string())
}

/// `before` e poi `after`, con esattamente una riga vuota in mezzo. Le righe
/// vuote che `before` ha già contano, e niente di suo si toglie; un `before`
/// vuoto (al più il BOM) non vuole separatore.
fn joined(before: &str, after: &str, eol: &str) -> String {
    let mut text = before.to_string();
    if !before.trim_start_matches('\u{FEFF}').is_empty() {
        for _ in trailing_breaks(before).min(2)..2 {
            text.push_str(eol);
        }
    }
    text.push_str(after);
    text
}

/// Quanti a-capo chiudono `text`; `\r\n` ne conta uno.
fn trailing_breaks(text: &str) -> usize {
    let mut rest = text;
    let mut count = 0;
    while let Some(shorter) = rest
        .strip_suffix("\r\n")
        .or_else(|| rest.strip_suffix('\n'))
    {
        rest = shorter;
        count += 1;
    }
    count
}

/// Un campo rifiutato, detto nella lingua di chi guarda: qui si arriva anche
/// dalla cattura rapida e da «Nuova nota», e chi chiama non passa sempre dalla
/// risoluzione dei comandi.
fn refused(host: &Host, vault: Option<&str>, why: &AutomationError) -> PluginError {
    host.localized_error(vault, why.shown())
}

/// Un argomento rifiutato dalle regole dell'automazione.
fn invalid(error: AutomationError) -> PluginError {
    error.to_plugin_error()
}

/// `args` con la data risolta, se la destinazione è la giornaliera.
fn dated(args: &serde_json::Value, day: &Option<String>) -> serde_json::Value {
    let mut args = args.clone();
    if let (Some(args), Some(day)) = (args.as_object_mut(), day) {
        args.insert("date".into(), day.as_str().into());
    }
    args
}

/// Gli argomenti con cui `command` scrive proprio `resolved`: la data già
/// scelta per la giornaliera, il nome intero per una nota nuova. La cartella
/// vuota è la radice, e serve a chi ne avrebbe una di serie.
fn pinned(
    command: &str,
    args: &serde_json::Value,
    day: &Option<String>,
    resolved: &DocId,
) -> serde_json::Value {
    let mut args = dated(args, day);
    if command != NOTE_DAILY {
        if let Some(args) = args.as_object_mut() {
            args.insert("name".into(), resolved.as_str().into());
            args.insert("folder".into(), "".into());
        }
    }
    args
}

/// La nota non è più quella che la cattura aveva guardato.
fn moved(doc: &DocId) -> PluginError {
    PluginError::Conflict(Text::message(
        "host.capture.moved",
        vec![Arg::text("doc", doc.as_str())],
    ))
}

/// Un errore nato prima del giudizio dell'ambito, senza il suo testo: potrebbe
/// nominare una nota che chi chiede non deve conoscere. Il genere resta, e un
/// comando che manca si dice com'è.
fn without_a_name(error: PluginError) -> PluginError {
    const WHY: &str = "non si può dire dove andrebbe la cattura";
    match error {
        error @ (PluginError::UnknownCommand(_)
        | PluginError::Unserved(_)
        | PluginError::Cancelled(_)) => error,
        PluginError::BadArgs(_) => PluginError::BadArgs(WHY.into()),
        PluginError::PermissionDenied(_) => PluginError::PermissionDenied(WHY.into()),
        PluginError::NotFound(_) => PluginError::NotFound(WHY.into()),
        PluginError::Conflict(_) | PluginError::AlreadyExists(_) => {
            PluginError::Conflict(WHY.into())
        }
        _ => PluginError::Internal(WHY.into()),
    }
}

/// Un comando del registro che non ha detto quale documento ha toccato.
fn unnamed(command: &str) -> PluginError {
    PluginError::Internal(format!("`{command}` non ha nominato un documento").into())
}

#[cfg(test)]
mod tests {
    use std::cell::{Cell, RefCell};
    use std::rc::Rc;
    use std::sync::Arc;

    use super::*;
    use crate::automation::CaptureTarget;

    /// Dove, dentro una scrittura, un altro può infilarsi.
    #[derive(Clone, Copy, PartialEq, Eq)]
    pub(super) enum Moment {
        /// Prima del comando che crea la nota, o la apre.
        BeforeTheNote,
        /// Appena un comando ha scritto: la nota è nata, o ha una proprietà
        /// in più.
        AfterACommand,
        /// Fra la lettura del documento e la scrittura che ne discende.
        BeforeTheText,
    }

    type Meanwhile = Box<dyn FnMut(Moment)>;

    thread_local! {
        static MEANWHILE: RefCell<Option<Meanwhile>> = const { RefCell::new(None) };
    }

    /// Fa succedere adesso quello che il test ha preparato: l'incrocio è una
    /// chiamata, non una corsa fra thread. Ciò che succede dentro non si
    /// incrocia a sua volta.
    pub(super) fn meanwhile(moment: Moment) {
        let Some(mut act) = MEANWHILE.with(|slot| slot.borrow_mut().take()) else {
            return;
        };
        act(moment);
        MEANWHILE.with(|slot| *slot.borrow_mut() = Some(act));
    }

    /// Prepara ciò che [`meanwhile`] farà succedere, finché vive ciò che torna:
    /// va tenuto in una variabile dichiarata dopo l'host, così esce prima.
    fn on_meanwhile(act: impl FnMut(Moment) + 'static) -> Prepared {
        MEANWHILE.with(|slot| *slot.borrow_mut() = Some(Box::new(act)));
        Prepared
    }

    /// Svuota lo slot sullo stack del test, anche quando un controllo fallisce.
    #[must_use = "lasciato cadere subito, il test non prepara niente"]
    struct Prepared;

    impl Drop for Prepared {
        fn drop(&mut self) {
            // Fuori dal prestito: con la chiusura può cadere un intero `Host`.
            let act = MEANWHILE.with(|slot| slot.borrow_mut().take());
            drop(act);
        }
    }

    fn open_vault() -> (tempfile::TempDir, Arc<Host>) {
        let dir = tempfile::tempdir().unwrap();
        let host = Host::without_watcher();
        host.open(camino::Utf8Path::from_path(dir.path()).unwrap())
            .unwrap();
        (dir, Arc::new(host))
    }

    fn daily(title: &str) -> CapturePayloadV1 {
        CapturePayloadV1 {
            v: 1,
            title: title.into(),
            markdown: format!("Testo di {title}.\n"),
            source_url: None,
            properties: None,
            target: CaptureTarget {
                vault: None,
                folder: None,
                note: None,
                mode: CaptureMode::Daily,
            },
        }
    }

    /// Ciò che un test prepara se ne va col test, anche se il test fallisce: un
    /// `Host` rimasto nello slot si chiuderebbe alla fine del thread, dove su
    /// Windows aspettare i suoi thread non finisce mai.
    #[test]
    fn what_a_test_prepared_lets_go_of_the_host() {
        for fails in [false, true] {
            let (_dir, host) = open_vault();
            let left = Arc::downgrade(&host);
            let ended = std::panic::catch_unwind(std::panic::AssertUnwindSafe(move || {
                let other = Arc::clone(&host);
                let _act = on_meanwhile(move |_| {
                    let _ = &other;
                });
                assert_eq!(Arc::strong_count(&host), 2);
                assert!(!fails, "il test che fallisce");
            }));
            assert_eq!(ended.is_err(), fails);
            assert!(left.upgrade().is_none(), "fallisce: {fails}");
        }
    }

    #[test]
    fn two_captures_on_a_new_daily_note_are_both_there() {
        let (_dir, host) = open_vault();
        let mut others = 1;
        let other = Arc::clone(&host);
        let _act = on_meanwhile(move |moment| {
            if moment == Moment::BeforeTheText && others > 0 {
                others -= 1;
                apply(&other, None, &daily("Seconda"), None).unwrap();
            }
        });
        let doc = apply(&host, None, &daily("Prima"), None).unwrap();
        let (text, _) = host.read_document(None, &doc).unwrap();
        assert_eq!(text.matches("Testo di Prima.").count(), 1, "{text:?}");
        assert_eq!(text.matches("Testo di Seconda.").count(), 1, "{text:?}");
    }

    #[test]
    fn a_capture_that_gives_up_leaves_what_the_others_wrote() {
        let (_dir, host) = open_vault();
        let written = Rc::new(Cell::new(0));
        let (other, count) = (Arc::clone(&host), Rc::clone(&written));
        // Qualcuno scrive ogni volta, prima di lei: la cattura si arrende.
        let _act = on_meanwhile(move |moment| {
            if moment == Moment::BeforeTheText {
                count.set(count.get() + 1);
                apply(&other, None, &daily("Altra"), None).unwrap();
            }
        });
        let doc = plan(&host, None, &daily("Prima"), None).unwrap();
        let refused = apply(&host, None, &daily("Prima"), None);
        assert!(
            matches!(refused, Err(PluginError::Conflict(_))),
            "{refused:?}"
        );
        let (text, _) = host.read_document(None, &doc).unwrap();
        assert_eq!(text.matches("Testo di Altra.").count(), written.get());
        assert!(!text.contains("Testo di Prima."), "{text:?}");
    }

    #[test]
    fn a_failed_capture_does_not_trash_a_daily_note_someone_else_made() {
        let (_dir, host) = open_vault();
        host.invoke_user_command(
            None,
            "property.type.set",
            serde_json::json!({ "key": "voto", "type": "number" }),
            InvokeMode::Apply,
        )
        .unwrap();
        let other = Arc::clone(&host);
        let _act = on_meanwhile(move |moment| {
            if moment == Moment::BeforeTheNote {
                apply(&other, None, &daily("Altra"), None).unwrap();
            }
        });
        let mut wrong = daily("Prima");
        wrong.properties = serde_json::json!({ "voto": "alto" }).as_object().cloned();
        let doc = plan(&host, None, &wrong, None).unwrap();
        apply(&host, None, &wrong, None).unwrap_err();
        let (text, _) = host.read_document(None, &doc).unwrap();
        assert!(text.contains("Testo di Altra."), "{text:?}");
    }

    #[test]
    fn a_daily_note_born_from_a_failed_capture_goes_back_to_the_trash() {
        let (_dir, host) = open_vault();
        host.invoke_user_command(
            None,
            "property.type.set",
            serde_json::json!({ "key": "voto", "type": "number" }),
            InvokeMode::Apply,
        )
        .unwrap();
        let mut wrong = daily("Prima");
        wrong.properties = serde_json::json!({ "autore": "io", "voto": "alto" })
            .as_object()
            .cloned();
        let doc = plan(&host, None, &wrong, None).unwrap();
        apply(&host, None, &wrong, None).unwrap_err();
        assert!(matches!(
            host.read_document(None, &doc),
            Err(PluginError::NotFound(_))
        ));
    }

    /// Una nota che c'era già riprende le proprietà che aveva, a meno che un
    /// altro programma non ci abbia scritto in mezzo.
    #[test]
    fn a_failed_capture_gives_back_the_properties_of_a_note_already_there() {
        for elsewhere in [false, true] {
            let (dir, host) = open_vault();
            host.invoke_user_command(
                None,
                "property.type.set",
                serde_json::json!({ "key": "voto", "type": "number" }),
                InvokeMode::Apply,
            )
            .unwrap();
            let doc = apply(&host, None, &daily("Prima"), None).unwrap();
            let (before, _) = host.read_document(None, &doc).unwrap();
            let mut wrong = daily("Seconda");
            wrong.properties = serde_json::json!({ "autore": "io", "voto": "alto" })
                .as_object()
                .cloned();
            let file = dir.path().join(doc.as_str());
            let seen = Rc::new(Cell::new(false));
            let written = Rc::clone(&seen);
            let _act = on_meanwhile(move |moment| {
                if moment != Moment::AfterACommand {
                    return;
                }
                let text = std::fs::read_to_string(&file).unwrap();
                if text.contains("autore") {
                    written.set(true);
                    if elsewhere {
                        std::fs::write(&file, format!("{text}\nDi un altro.\n")).unwrap();
                    }
                }
            });
            apply(&host, None, &wrong, None).unwrap_err();
            assert!(seen.get(), "la prima proprietà è stata scritta");
            let after = std::fs::read_to_string(dir.path().join(doc.as_str())).unwrap();
            if elsewhere {
                assert!(after.contains("Di un altro."), "{after:?}");
            } else {
                assert_eq!(after, before);
            }
        }
    }

    #[test]
    fn a_failed_capture_does_not_trash_what_another_program_wrote() {
        // Il testo di un altro programma arriva appena dopo la nascita della
        // nota (0) o appena dopo la prima proprietà (1).
        for when in [0, 1] {
            let (dir, host) = open_vault();
            host.invoke_user_command(
                None,
                "property.type.set",
                serde_json::json!({ "key": "voto", "type": "number" }),
                InvokeMode::Apply,
            )
            .unwrap();
            let mut wrong = daily("Prima");
            wrong.properties = serde_json::json!({ "autore": "io", "voto": "alto" })
                .as_object()
                .cloned();
            let doc = plan(&host, None, &wrong, None).unwrap();
            let path = dir.path().join(doc.as_str());
            let (file, mut commands) = (path.clone(), 0);
            let _act = on_meanwhile(move |moment| {
                if moment == Moment::AfterACommand {
                    if commands == when {
                        let text = std::fs::read_to_string(&file).unwrap();
                        std::fs::write(&file, format!("{text}\nDi un altro.\n")).unwrap();
                    }
                    commands += 1;
                }
            });
            apply(&host, None, &wrong, None).unwrap_err();
            let text = std::fs::read_to_string(&path).unwrap_or_default();
            assert!(text.contains("Di un altro."), "momento {when}: {text:?}");
        }
    }

    /// Un orologio che il test sposta a mano.
    struct Hand(std::sync::atomic::AtomicU64);

    impl fub_kernel::time::Clock for Hand {
        fn now_unix_millis(&self) -> u64 {
            self.0.load(std::sync::atomic::Ordering::SeqCst)
        }
    }

    #[test]
    fn the_note_written_is_the_note_resolved_even_across_midnight() {
        const DAY: u64 = 86_400_000;
        let dir = tempfile::tempdir().unwrap();
        let clock = Arc::new(Hand((20_000 * DAY + DAY / 2).into()));
        let host = Host::without_watcher().with_clock(clock.clone());
        host.open(camino::Utf8Path::from_path(dir.path()).unwrap())
            .unwrap();
        let resolved = plan(&host, None, &daily("Prima"), None).unwrap();
        let _act = on_meanwhile(move |moment| {
            if moment == Moment::BeforeTheNote {
                clock.0.fetch_add(DAY, std::sync::atomic::Ordering::SeqCst);
            }
        });
        let written = apply(&host, None, &daily("Prima"), None).unwrap();
        assert_eq!(written, resolved);
    }

    #[test]
    fn a_new_note_is_born_where_it_was_resolved() {
        let (_dir, host) = open_vault();
        let mut payload = daily("Prima");
        payload.target.mode = CaptureMode::Create;
        let other = Arc::clone(&host);
        let _act = on_meanwhile(move |moment| {
            if moment == Moment::BeforeTheNote {
                other
                    .set_setting_for_user(
                        None,
                        "files.new-note-folder",
                        fub_abi::settings::SettingValue::Text("Altra".into()),
                    )
                    .unwrap();
            }
        });
        let doc = apply(&host, None, &payload, None).unwrap();
        assert_eq!(doc.as_str(), "Prima.md");
    }

    #[test]
    fn the_answer_names_the_note_as_it_is_on_disk() {
        let (dir, host) = open_vault();
        let mut payload = daily("Prima");
        payload.target.mode = CaptureMode::Create;
        for (asked, written) in [
            ("Clips/ sub/x", "Clips/sub/x.md"),
            ("Clips /y", "Clips/y.md"),
            ("Clips\\w", "Clips/w.md"),
            ("Cafe\u{301}/z", "Caf\u{e9}/z.md"),
        ] {
            payload.target.note = Some(asked.into());
            let doc = apply(&host, None, &payload, None).unwrap();
            assert_eq!(doc.as_str(), written);
            let text = std::fs::read_to_string(dir.path().join(written)).unwrap();
            assert!(text.contains("Testo di Prima."), "{asked}: {text:?}");
        }
    }

    fn put(dir: &tempfile::TempDir, note: &str, text: &str) {
        let path = dir.path().join(note);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }

    fn set(host: &Host, key: &str, value: &str) {
        let value = fub_abi::settings::SettingValue::Text(value.into());
        host.set_setting_for_user(None, key, value).unwrap();
    }

    /// Una nota che l'elenco del vault non ha ancora: arrivata sul disco dopo
    /// l'apertura, senza un watcher che lo dica. È com'è ogni nota finché
    /// l'indice si costruisce.
    #[test]
    fn a_daily_note_on_disk_is_found_before_the_list_has_it() {
        let (dir, host) = open_vault();
        set(&host, "daily.folder", "Clips");
        let doc = plan(&host, None, &daily("Prima"), None).unwrap();
        put(&dir, doc.as_str(), "Scritta a mano.\n");
        let mut payload = daily("Prima");
        payload.properties = serde_json::json!({ "autore": "io" }).as_object().cloned();
        assert_eq!(apply(&host, None, &payload, None).unwrap(), doc);
        let text = std::fs::read_to_string(dir.path().join(doc.as_str())).unwrap();
        for part in ["Scritta a mano.", "Testo di Prima.", "autore: io"] {
            assert_eq!(text.matches(part).count(), 1, "{part}: {text:?}");
        }
    }

    #[test]
    fn folders_that_are_not_a_text_are_an_error_and_not_the_whole_vault() {
        let (_dir, host) = open_vault();
        let mut payload = daily("Prima");
        payload.target.mode = CaptureMode::Create;
        let raw = serde_json::to_string(&payload).unwrap();
        for folders in [
            serde_json::json!(null),
            "".into(),
            "null".into(),
            "[]".into(),
            serde_json::json!(["Clips"]),
        ] {
            for mode in [InvokeMode::DryRun, InvokeMode::Apply] {
                let args = serde_json::json!({ PAYLOAD: raw, FOLDERS: folders });
                let refused = host.invoke_user_command(None, CAPTURE_APPLY, args, mode);
                assert!(
                    matches!(refused, Err(PluginError::BadArgs(_))),
                    "{folders} {mode:?}: {refused:?}"
                );
            }
        }
        let args = serde_json::json!({ PAYLOAD: raw });
        host.invoke_user_command(None, CAPTURE_APPLY, args, InvokeMode::Apply)
            .unwrap();
    }

    /// Un modello si legge: fuori dalle cartelle permesse il suo testo
    /// finirebbe nella nota, e la risposta direbbe se c'è.
    #[test]
    fn a_template_outside_the_allowed_folders_is_refused_there_or_not() {
        let (dir, host) = open_vault();
        put(&dir, "Altra/Diario.md", "Segreto.\n");
        put(&dir, "Clips/Modello.md", "Dal modello.\n");
        let scope = PairScope::of_folders(&["Clips".into()]).unwrap();
        let mut payload = daily("Prima");
        payload.target.mode = CaptureMode::Create;
        payload.target.folder = Some("Clips".into());
        let mut answers = Vec::new();
        for template in [
            "Altra/Diario",
            "Altra/Diario.md",
            "Altra/Nessuna",
            "Nessuna.md",
        ] {
            let refused = apply_within(&host, None, &payload, Some(template), &scope).unwrap_err();
            assert!(
                matches!(refused, PluginError::PermissionDenied(_)),
                "{template}: {refused:?}"
            );
            answers.push(refused.to_string());
        }
        answers.dedup();
        assert_eq!(answers.len(), 1, "{answers:?}");
        for template in ["Clips/Modello", "Clips/Modello.md"] {
            let doc = apply_within(&host, None, &payload, Some(template), &scope).unwrap();
            let (text, _) = host.read_document(None, &doc).unwrap();
            assert!(text.contains("Dal modello."), "{template}: {text:?}");
        }
    }

    #[test]
    fn a_title_becomes_one_portable_segment() {
        assert_eq!(
            title_stem("Rust: una guida / parte 2?").as_deref(),
            Some("Rust una guida parte 2")
        );
        assert_eq!(title_stem("...nascosto.").as_deref(), Some("nascosto"));
        assert_eq!(title_stem("Report v1.2").as_deref(), Some("Report v1.2"));
        assert_eq!(title_stem("???"), None);
        assert_eq!(title_stem("CON"), None, "un device DOS non è un nome");
        let long = "è".repeat(STEM_MAX_CHARS * 2);
        let stem = title_stem(&long).unwrap();
        assert_eq!(stem.chars().count(), STEM_MAX_CHARS);
        assert!(stem.len() <= STEM_MAX_BYTES);
    }

    #[test]
    fn one_blank_line_separates_and_nothing_is_removed() {
        assert_eq!(joined("", "B\n", "\n"), "B\n");
        assert_eq!(joined("\u{FEFF}", "B\n", "\n"), "\u{FEFF}B\n");
        assert_eq!(joined("A", "B\n", "\n"), "A\n\nB\n");
        assert_eq!(joined("A\n", "B\n", "\n"), "A\n\nB\n");
        assert_eq!(joined("A\n\n", "B\n", "\n"), "A\n\nB\n");
        assert_eq!(joined("A\n\n\n", "B\n", "\n"), "A\n\n\nB\n");
        assert_eq!(joined("A\r\n", "B\r\n", "\r\n"), "A\r\n\r\nB\r\n");
    }
}
