//! Un file che nasce da un comando: il nome con cui nasce, i rifiuti di un nome
//! che non può nascere e l'esito, che si apre e si annulla.
//!
//! Lo usano «Nuovo disegno» e le annotazioni di un PDF (`draw`), «Nuova
//! lavagna», «Porta su una lavagna» e «Porta in una nota» (`lavagna`) e «Nuova
//! Base» (`base`). Ogni comando porta le **sue** frasi, perché un disegno, una
//! lavagna e una nota si chiamano per nome; la regola è una. Non nomina
//! nessuna feature.

use fub_abi::command::{CommandEffect, CommandOutcome, CommandPlan, InvokeMode, Undo};
use fub_abi::error::PluginError;
use fub_abi::model::DocId;
use fub_abi::rules::folders;
use fub_abi::rules::path_policy::{self, NameFault, Naming, MAX_SEGMENT_BYTES};
use fub_abi::text::{Arg, StringCatalog, Strings, Text};
use fub_abi::traits::HostApi;

/// L'inverso di «crea» è «cestina», come per una nota: un inverso reversibile
/// per un gesto reversibile. Id letterale e non import: i moduli di feature
/// non si nominano fra loro.
pub(crate) const TRASH: &str = "note.trash";

/// La lingua del nome libero quando chi crea non ne ha detta una: quella con
/// cui l'host monta i cataloghi dei bundle ufficiali.
pub(crate) const FALLBACK_LANGUAGE: &str = "it";

/// Le chiavi con cui un comando rifiuta un nome: una per guasto della regola
/// dei nomi nuovi, e quella di un nome già preso.
pub(crate) struct Refusals {
    pub(crate) taken: &'static str,
    pub(crate) empty: &'static str,
    pub(crate) traversal: &'static str,
    pub(crate) machine: &'static str,
    pub(crate) control: &'static str,
    pub(crate) reserved: &'static str,
    pub(crate) device: &'static str,
    pub(crate) trailing_dot: &'static str,
    pub(crate) hidden: &'static str,
    pub(crate) too_long: &'static str,
}

impl Refusals {
    /// Il guasto di un nome, nella frase del catalogo. Il `match` è esaustivo
    /// di proposito: un guasto nuovo nel contratto non compila finché non ha
    /// la sua frase.
    fn bad_name(&self, written: &str, fault: &NameFault) -> PluginError {
        let key = match fault {
            NameFault::Empty => self.empty,
            NameFault::Traversal { .. } => self.traversal,
            NameFault::Machine { .. } => self.machine,
            NameFault::Control { .. } => self.control,
            NameFault::Reserved { .. } => self.reserved,
            NameFault::Device { .. } => self.device,
            NameFault::TrailingDot { .. } => self.trailing_dot,
            NameFault::Hidden { .. } => self.hidden,
            NameFault::TooLong { .. } => self.too_long,
        };
        let mut args = vec![Arg::text("doc", written)];
        if let Some(segment) = fault.segment() {
            args.push(Arg::text("segment", segment));
        }
        match fault {
            NameFault::Reserved { ch, .. } | NameFault::Control { ch, .. } => {
                args.push(Arg::text("ch", ch.to_string()));
            }
            NameFault::TooLong { .. } => args.push(Arg::int("max", MAX_SEGMENT_BYTES as i64)),
            _ => {}
        }
        PluginError::BadArgs(Text::message(key, args))
    }

    /// Il nome nella forma con cui nasce sul disco, se la regola dei nomi
    /// nuovi lo ammette. È la forma che `create_document` scriverà, quindi il
    /// piano e `Navigate` nominano il file che c'è davvero.
    fn new_name(&self, written: &str) -> Result<DocId, PluginError> {
        path_policy::check(written, Naming::New).map_err(|fault| self.bad_name(written, &fault))?;
        Ok(DocId::new(path_policy::normalized(written)))
    }
}

/// La cartella che un argomento scrive, nella forma dei nomi del vault; senza
/// argomento è la radice.
pub(crate) fn chosen_folder(folder: Option<&str>) -> String {
    let folder = folder.map(path_policy::from_outside).unwrap_or_default();
    folders::normalized(&folder).to_string()
}

/// Il percorso che `name` nomina: un nome semplice va in `folder`, un nome con
/// una cartella sua ci resta. `None` se il nome è vuoto. Il percorso non è
/// ancora controllato né ha per forza l'estensione.
pub(crate) fn placed(name: &str, folder: &str) -> Option<String> {
    let name = path_policy::from_outside(name);
    (!name.is_empty()).then(|| inside(name, folder))
}

fn inside(name: String, folder: &str) -> String {
    if folder.is_empty() || name.contains('/') {
        name
    } else {
        format!("{folder}/{name}")
    }
}

/// Il file che nasce in `folder` col nome `name` o, di serie, il primo libero
/// della famiglia di `stem`, dopo ogni controllo che si può fare prima di
/// scrivere. `fits` dice se un nome dato è del formato che nasce. Un nome dato
/// e preso è un conflitto, mai una sovrascrittura.
pub(crate) fn new_file(
    host: &dyn HostApi,
    name: Option<&str>,
    folder: &str,
    (stem, extension): (&str, &str),
    refusals: &Refusals,
    fits: impl Fn(&DocId) -> Result<(), PluginError>,
) -> Result<DocId, PluginError> {
    let Some(written) = name.and_then(|name| placed(name, folder)) else {
        let stem = inside(format!("{stem}.{extension}"), folder);
        return Ok(host.free_name(&refusals.new_name(&stem)?));
    };
    // «Scienze/» non nomina un file: senza questo controllo diventerebbe
    // «Scienze/.svg», e il guasto sarebbe il punto in testa di un nome che
    // nessuno ha scritto.
    let last = written.rsplit('/').next();
    if last.is_some_and(|last| last.trim().is_empty()) {
        return Err(refusals.bad_name(&written, &NameFault::Empty));
    }
    let doc = refusals.new_name(&crate::formats::with_extension(host, &written, extension))?;
    fits(&doc)?;
    // Il controllo che `create_document` rifarà, detto prima: il piano non
    // promette un file che non può nascere.
    if host.free_name(&doc) != doc {
        return Err(PluginError::AlreadyExists(one(refusals.taken, &doc)));
    }
    Ok(doc)
}

/// Le chiavi con cui un comando dice la creazione: il piano, l'esito e la voce
/// dell'annullamento.
pub(crate) struct Said {
    pub(crate) plan: &'static str,
    pub(crate) done: &'static str,
    pub(crate) undo: &'static str,
}

/// Fa nascere `doc` col testo `source` e lo apre; in simulazione risponde col
/// piano e non scrive. L'annullamento lo manda nel cestino.
pub(crate) fn create(
    host: &mut dyn HostApi,
    mode: InvokeMode,
    doc: DocId,
    source: &str,
    said: &Said,
) -> Result<CommandOutcome, PluginError> {
    if mode.is_dry_run() {
        let plan = CommandPlan::of_edits(one(said.plan, &doc), Vec::new()).with_doc(doc);
        return Ok(CommandOutcome::done().with_effect(CommandEffect::Plan(plan)));
    }
    // `create_document` e non `write_document`: se nel frattempo qualcuno ha
    // preso il nome, il file non nasce al posto suo.
    host.create_document(&doc, source)?;
    let undo = Undo::by_command(
        one(said.undo, &doc),
        TRASH,
        serde_json::json!({ "doc": doc.as_str() }),
    );
    Ok(CommandOutcome::notify(one(said.done, &doc))
        .undoable(undo)
        .with_effect(CommandEffect::Navigate { doc }))
}

/// Una frase di `catalogs` nella lingua di chi crea: il nome di un file senza
/// nome è la stessa voce che la descrizione del comando promette.
pub(crate) fn phrase(host: &dyn HostApi, catalogs: &[StringCatalog], key: &str) -> String {
    Strings::new(catalogs, FALLBACK_LANGUAGE, &host.user_locale()).render(&Text::key(key))
}

/// Un messaggio su un documento.
pub(crate) fn one(key: &str, doc: &DocId) -> Text {
    Text::message(key, vec![Arg::text("doc", doc.as_str())])
}
