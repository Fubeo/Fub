//! I documenti che uno strumento legge oltre a quello nominato, giudicati con
//! le radici prima che un comando parta.
//!
//! Uno strumento che passa un argomento a un comando non legge per forza ciò
//! che l'agente ha scritto: il comando completa un nome, cerca fra tutti i
//! documenti del vault, misura un file che una lavagna mostra. Qui si trova il
//! documento che il comando leggerà davvero, e lo si giudica con
//! [`Access::check_read`]. Chi legge tutto il vault non paga niente.

use fub_abi::rules::{media, path_policy};
use fub_abi::{
    document_named, DocId, DocumentNamed, EntryKind, IndexQuery, IndexResult, LinkTarget,
    PluginError,
};
use serde_json::{json, Value};

use super::access::Access;
use crate::commands::{doc_id, Connection, Failure};

/// Il modello di `note.from_template`. Il comando non cerca il nome nel vault:
/// aggiunge al più un'estensione, quindi la cartella giudicata qui è quella
/// che legge. Un modello vuoto lo rifiuta lui.
pub fn check_template(access: &Access, template: &str) -> Result<(), Failure> {
    if template.trim().is_empty() {
        return Ok(());
    }
    access.check_read_completed(doc_id(template)?.as_str())
}

/// Il `title` di `fub_create` è il nome della nota di un modello, e basta:
/// accanto a `name` si perderebbe il percorso, senza modello il titolo.
pub fn check_title(args: &Value) -> Result<(), Failure> {
    let given = |key: &str| args.get(key).is_some_and(|value| !value.is_null());
    if !given("title") {
        return Ok(());
    }
    if !given("template") {
        return Err(Failure::bad_args(
            "`title` vale soltanto con `template`: il titolo di una nota si scrive in `text`, il suo nome in `name`",
        ));
    }
    if given("name") {
        return Err(Failure::bad_args(
            "con un modello il nome della nota è anche il suo titolo: `name` o `title`, non tutti e due",
        ));
    }
    Ok(())
}

/// Il nome dato a una nota che nasce, prima che il comando dica se è già
/// preso: dove non si legge non lo si chiede nemmeno. Un nome semplice va dove
/// lo mette il comando, e lo giudica [`Access::check_new`] sulla sua prova. Un
/// nome assente o vuoto lo sceglie il comando; uno che non è un percorso del
/// vault si rifiuta qui, con una frase che parla solo del percorso.
pub fn check_new_name(access: &Access, name: Option<&str>) -> Result<(), Failure> {
    let Some(name) = name.filter(|name| !name.trim().is_empty()) else {
        return Ok(());
    };
    if access.read.is_all() {
        return Ok(());
    }
    // Giudicato nella forma in cui nasce sul disco, senza spazi ai bordi di
    // ogni pezzo.
    let id = doc_id(&path_policy::normalized(name))?;
    if !id.as_str().contains('/') || access.reads(id.as_str()) {
        return Ok(());
    }
    access.check_new(id.as_str())
}

/// Una lavagna per i comandi `canvas.*`, che leggono anche le maiuscole: la
/// regola è quella della specie di un file ([`media::kind_of`]).
pub fn is_canvas(doc: &DocId) -> bool {
    media::kind_of(doc, &["canvas".to_string()]) == EntryKind::Document
}

/// Il documento che un comando che legge troverà per `given`: chi legge tutto
/// lascia cercare il comando, gli altri vedi [`found`].
pub fn named(
    c: &Connection,
    access: &Access,
    given: DocId,
    accepts: impl Fn(&DocId) -> bool,
) -> Result<DocId, Failure> {
    if access.read.is_all() {
        return Ok(given);
    }
    found(c, access, given, accepts)
}

/// Il documento che un comando troverà per `given`, dentro ciò che si legge.
/// Chi scrive lo vuole anche quando legge tutto: è quello che si giudica.
///
/// `canvas.*` e `craft.preview` prendono anche un nome (senza estensione, con
/// altre maiuscole) e lo cercano in tutto il vault. Con le radici si cerca solo
/// sotto di loro, con la stessa regola ([`document_named`]): il comando riceve
/// un id che c'è, e non cerca più. Ciò che sta fuori non si nomina e non rende
/// ambiguo un nome.
pub fn found(
    c: &Connection,
    access: &Access,
    given: DocId,
    accepts: impl Fn(&DocId) -> bool,
) -> Result<DocId, Failure> {
    access.check_read(given.as_str())?;
    let plugin = |error: PluginError| Failure::from_plugin(&error);
    let root = c.host.root(c.vault_selector()).map_err(plugin)?;
    if fub_host::vault_path::inside(root.as_std_path(), given.as_str())
        .is_ok_and(|path| path.is_file())
    {
        return Ok(given);
    }
    let query = IndexQuery::Entries {
        of_kind: None,
        within: None,
        page: None,
    };
    let entries = match c
        .host
        .query_index(c.vault_selector(), query)
        .map_err(plugin)?
    {
        IndexResult::Entries(entries) => entries.items,
        other => {
            return Err(Failure::local(format!(
                "entries ha risposto {}",
                other.kind_name()
            )))
        }
    };
    let readable = entries
        .into_iter()
        .map(|entry| entry.id)
        .filter(|id| access.read.contains(id.as_str()));
    match document_named(given.as_str(), readable, accepts) {
        DocumentNamed::One(id) => access.check_read(id.as_str()).map(|()| id),
        // Chi legge tutto riceve la risposta del comando, con le sue parole.
        _ if access.read.is_all() => Ok(given),
        DocumentNamed::None => Err(plugin(PluginError::NotFound(
            given.as_str().to_string().into(),
        ))),
        DocumentNamed::Many(ids) => Err(Failure::bad_args(format!(
            "`{given}` è il nome di {} documenti: serve il percorso intero",
            ids.len()
        ))),
    }
}

/// I file che le operazioni di `fub_canvas_apply` misurano sulla lavagna `id`:
/// le immagini e i PDF delle sue schede, e di quelle che la lista aggiunge.
/// Dalle misure si capirebbe se un file c'è e com'è fatto.
///
/// Il comando legge il percorso com'è scritto nella lavagna, e com'è scritto si
/// giudica: uno che non è un percorso del vault è fuori dalle radici.
///
/// `false` se la lavagna non è più quella della revisione `base`: il comando ne
/// misurerebbe un'altra, e chi chiama risponde col conflitto.
pub fn check_canvas_files(
    c: &Connection,
    access: &Access,
    id: &DocId,
    base: &str,
    ops: &str,
) -> Result<bool, Failure> {
    if access.read.is_all() {
        return Ok(true);
    }
    let (source, revision) = c
        .host
        .read_document(c.vault_selector(), id)
        .map_err(|error| Failure::from_plugin(&error))?;
    if revision.as_str() != base {
        return Ok(false);
    }
    for file in fub_host::canvas_files_measured(&source, ops) {
        if !doc_id(&file).is_ok_and(|id| id.as_str() == file) {
            return Err(Access::outside_reading(&file));
        }
        access.check_read(&file)?;
    }
    Ok(true)
}

/// Il bersaglio di un link per chi legge una parte del vault: un documento
/// fuori dalle radici non si nomina e non toglie il nome a uno che si legge.
pub fn resolve(c: &Connection, access: &Access, target: &LinkTarget) -> Result<Value, Failure> {
    let keep = |doc: &DocId| access.read.contains(doc.as_str());
    let resolved = c
        .host
        .resolve_among(c.vault_selector(), target, &keep)
        .map_err(|error| Failure::from_plugin(&error))?;
    Ok(json!({ "resolved": resolved.map(|doc| doc.to_string()) }))
}

/// Toglie il punteggio alle voci di una ricerca: si calcola su tutto l'indice,
/// e lo vede soltanto chi lo legge tutto.
pub fn hide_scores(access: &Access, items: &mut [Value]) {
    if access.read.is_all() {
        return;
    }
    for item in items.iter_mut().filter_map(Value::as_object_mut) {
        item.remove("score");
    }
}
