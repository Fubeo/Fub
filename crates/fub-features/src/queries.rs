//! Query salvate: persistere, elencare, eseguire.
//!
//! Il motore (`QueryExpr` / `query_index`) c'è già. Questa feature è il
//! **cassetto**: `queries.json` nello spazio dati del plugin, un pannello che le
//! elenca, tre comandi che le scrivono e le lanciano.

use fub_abi::command::{
    Args, CommandEffect, CommandOutcome, CommandReach, CommandScope, CommandSpec, InvokeMode,
    ParamKind, ParamSpec,
};
use fub_abi::error::PluginError;
use fub_abi::event::{EventKind, EventMask};
use fub_abi::query::{QueryExpr, QueryPredicate, TextQuery};
use fub_abi::session::ContextMask;
use fub_abi::text::{Arg, StringCatalog, Text};
use fub_abi::traits::{
    CommandProvider, HostApi, IndexQuery, ReadApi, ViewInstance, ViewInterests, ViewProvider,
    ViewSpec, ViewSurface,
};
use fub_abi::ui::{ActionRef, Intent, UiAction, UiKind, UiNode, ViewUpdate};
use serde::{Deserialize, Serialize};

/// Id del componente (spazio dati/registrazione).
pub const QUERIES_ID: &str = "fub.queries";
/// Id della `ViewSpec`.
pub const QUERIES_VIEW: &str = "queries";
/// Id della view collezioni: le stesse query, da sfogliare.
pub const COLLECTIONS_VIEW: &str = "collections";
/// Salva (o sovrascrive) una query.
pub const QUERIES_SAVE: &str = "queries.save";
/// Esegue una query salvata.
pub const QUERIES_RUN: &str = "queries.run";
/// Cancella una query salvata.
pub const QUERIES_DELETE: &str = "queries.delete";

const STORE: &str = "queries.json";
const LAST: &str = "last";
const SCHEMA: u32 = 1;
/// Il nome della query incorporata in un blocco di codice (`query` per
/// default): è la convenzione con cui una nota incorpora una ricerca salvata
/// senza duplicarne l'espressione. La forma resta JSON di [`QueryExpr`] o
/// testo libero — la stessa di `queries.save`, risolta da [`embed_expr`] — e
/// la porta esistente è `query_index` con `Documents`: nessun nuovo canale,
/// nessun nuovo comando.
#[allow(dead_code)]
pub const EMBED_DEFAULT_NAME: &str = "query";

const RUN: &str = "run";
const DELETE: &str = "delete";
const SAVE: &str = "save";
const OPEN: &str = "open";
const ID: &str = "id";
const NAME: &str = "name";
const EXPR: &str = "expr";
const TEXT: &str = "text";
const NEW_NAME: &str = "new_name";
const NEW_TEXT: &str = "new_text";

const VIEW_TITLE: &str = "view_title";
const COLLECTIONS_TITLE: &str = "collections_title";
const COLLECTIONS_EMPTY: &str = "collections_empty";
const EMPTY: &str = "empty";
const RESULTS: &str = "results";
const NO_MATCH: &str = "no_match";
const SAVE_NAME: &str = "save_name";
const SAVE_TEXT: &str = "save_text";
const SAVE_SUBMIT: &str = "save_submit";
const NEW_SECTION: &str = "new_section";
const DELETE_LABEL: &str = "delete_label";
const E_EMPTY_NAME: &str = "e_empty_name";
const E_NO_EXPR: &str = "e_no_expr";
const E_BAD_EXPR: &str = "e_bad_expr";
const E_MISSING: &str = "e_missing";
const E_STORE: &str = "e_store";
const E_SCHEMA: &str = "e_schema";
const P_SAVE: &str = "p_save";
const P_DELETE: &str = "p_delete";
const P_RUN: &str = "p_run";
const FAILED: &str = "failed";

/// Le stringhe del pannello e dei comandi.
pub fn catalog() -> Vec<StringCatalog> {
    vec![
        StringCatalog::new("it")
            .with(VIEW_TITLE, "Ricerche salvate")
            .with(COLLECTIONS_TITLE, "Collezioni")
            .with(COLLECTIONS_EMPTY, "Nessuna collezione. Salva una query.")
            .with(EMPTY, "Nessuna ricerca salvata.")
            .with(RESULTS, "Risultati di «{name}»")
            .with(NO_MATCH, "Nessuna nota combacia.")
            .with(SAVE_NAME, "Nome")
            .with(SAVE_TEXT, "Testo")
            .with(SAVE_SUBMIT, "Salva")
            .with(NEW_SECTION, "Nuova ricerca")
            .with(DELETE_LABEL, "Elimina")
            .with(E_EMPTY_NAME, "Dai un nome alla query.")
            .with(E_NO_EXPR, "Manca l'espressione (o il testo da cui farla).")
            .with(E_BAD_EXPR, "Espressione illeggibile: {reason}")
            .with(E_MISSING, "Nessuna query «{id}».")
            .with(E_STORE, "Non ho potuto leggere le query salvate: {reason}")
            .with(
                E_SCHEMA,
                "Le query salvate sono di una versione più recente di Fub (schema \
                 {found}, questa arriva al {supported}): aggiorna Fub per usarle.",
            )
            .with(P_SAVE, "Salvata «{name}»")
            .with(P_DELETE, "Tolta «{name}»")
            .with(P_RUN, "{n} note per «{name}»")
            .with(FAILED, "Query: {reason}")
            .with("queries.save.title", "Salva query")
            .with(
                "queries.save.desc",
                "Memorizza un'espressione da rilanciare.",
            )
            .with("queries.save.id.title", "Id")
            .with("queries.save.id.desc", "Se c'è, sovrascrive quella query.")
            .with("queries.save.name.title", "Nome")
            .with("queries.save.name.desc", "Come compare nell'elenco.")
            .with("queries.save.expr.title", "Espressione")
            .with("queries.save.expr.desc", "JSON di QueryExpr, o oggetto.")
            .with("queries.save.text.title", "Testo")
            .with(
                "queries.save.text.desc",
                "Scorciatoia: una ricerca per termini, se manca expr.",
            )
            .with("queries.run.title", "Esegui query")
            .with("queries.run.desc", "Lancia una query salvata.")
            .with("queries.run.id.title", "Id")
            .with("queries.run.id.desc", "Quale query eseguire.")
            .with("queries.delete.title", "Elimina query")
            .with("queries.delete.desc", "Toglie una query salvata.")
            .with("queries.delete.id.title", "Id")
            .with("queries.delete.id.desc", "Quale query togliere."),
        StringCatalog::new("en")
            .with(VIEW_TITLE, "Saved searches")
            .with(COLLECTIONS_TITLE, "Collections")
            .with(COLLECTIONS_EMPTY, "No collections. Save a query.")
            .with(EMPTY, "No saved searches.")
            .with(RESULTS, "Results of «{name}»")
            .with(NO_MATCH, "No matching notes.")
            .with(SAVE_NAME, "Name")
            .with(SAVE_TEXT, "Text")
            .with(SAVE_SUBMIT, "Save")
            .with(NEW_SECTION, "New search")
            .with(DELETE_LABEL, "Delete")
            .with(E_EMPTY_NAME, "Give the query a name.")
            .with(E_NO_EXPR, "Missing expression (or text to build one from).")
            .with(E_BAD_EXPR, "Unreadable expression: {reason}")
            .with(E_MISSING, "No query «{id}».")
            .with(E_STORE, "Could not read saved queries: {reason}")
            .with(
                E_SCHEMA,
                "The saved queries come from a newer Fub (schema {found}, this one \
                 reads up to {supported}): update Fub to use them.",
            )
            .with(P_SAVE, "Saved «{name}»")
            .with(P_DELETE, "Removed «{name}»")
            .with(P_RUN, "{n} notes for «{name}»")
            .with(FAILED, "Query: {reason}")
            .with("queries.save.title", "Save query")
            .with("queries.save.desc", "Stores an expression to run again.")
            .with("queries.save.id.title", "Id")
            .with("queries.save.id.desc", "If set, overwrites that query.")
            .with("queries.save.name.title", "Name")
            .with("queries.save.name.desc", "How it appears in the list.")
            .with("queries.save.expr.title", "Expression")
            .with("queries.save.expr.desc", "QueryExpr JSON, or object.")
            .with("queries.save.text.title", "Text")
            .with(
                "queries.save.text.desc",
                "Shortcut: a terms search, if expr is absent.",
            )
            .with("queries.run.title", "Run query")
            .with("queries.run.desc", "Runs a saved query.")
            .with("queries.run.id.title", "Id")
            .with("queries.run.id.desc", "Which query to run.")
            .with("queries.delete.title", "Delete query")
            .with("queries.delete.desc", "Removes a saved query.")
            .with("queries.delete.id.title", "Id")
            .with("queries.delete.id.desc", "Which query to remove."),
    ]
}

/// Il pannello delle query salvate.
pub struct QueriesView;

impl ViewProvider for QueriesView {
    fn interests(&self, _instance: &ViewInstance) -> ViewInterests {
        ViewInterests {
            refresh: EventMask::of([EventKind::IndexUpdated, EventKind::BatchEnded]),
            follows: ContextMask::default(),
        }
    }

    fn views(&self) -> Vec<ViewSpec> {
        vec![
            ViewSpec::new(
                QUERIES_VIEW,
                Text::key(VIEW_TITLE),
                ViewSurface::RightSidebar,
            )
            .with_icon("query")
            .ordered(5),
            ViewSpec::new(
                COLLECTIONS_VIEW,
                Text::key(COLLECTIONS_TITLE),
                ViewSurface::LeftSidebar,
            )
            .with_icon("collection")
            .ordered(5),
        ]
    }

    fn render_view(
        &self,
        instance: &ViewInstance,
        host: &dyn ReadApi,
    ) -> Result<UiNode, PluginError> {
        tree_helper(instance.view.as_str(), host, None)
    }

    fn on_action(
        &mut self,
        instance: &ViewInstance,
        action: UiAction,
        host: &mut dyn HostApi,
    ) -> Result<ViewUpdate, PluginError> {
        let view = instance.view.as_str();
        match action.action.0.as_str() {
            SAVE => {
                let name = action.text_field(NEW_NAME).unwrap_or_default();
                let text = action.text_field(NEW_TEXT).unwrap_or_default();
                command_then_tree(
                    host,
                    view,
                    QUERIES_SAVE,
                    serde_json::json!({ NAME: name, TEXT: text }),
                )
            }
            RUN => {
                let Some(id) = action.payload.get(ID).and_then(|v| v.as_str()) else {
                    return Ok(ViewUpdate::None);
                };
                host.set_view_state(LAST, Some(serde_json::Value::String(id.to_string())))?;
                command_then_tree(host, view, QUERIES_RUN, serde_json::json!({ ID: id }))
            }
            DELETE => {
                let Some(id) = action.payload.get(ID).and_then(|v| v.as_str()) else {
                    return Ok(ViewUpdate::None);
                };
                if host
                    .view_state(LAST)?
                    .and_then(|v| v.as_str().map(str::to_string))
                    .as_deref()
                    == Some(id)
                {
                    host.set_view_state(LAST, None)?;
                }
                command_then_tree(host, view, QUERIES_DELETE, serde_json::json!({ ID: id }))
            }
            OPEN => {
                let Some(doc) = action.payload.get("doc").and_then(|v| v.as_str()) else {
                    return Ok(ViewUpdate::None);
                };
                Ok(ViewUpdate::Navigate {
                    doc_id: doc.to_string(),
                })
            }
            _ => Ok(ViewUpdate::None),
        }
    }
}

fn command_then_tree(
    host: &mut dyn HostApi,
    view: &str,
    id: &str,
    args: serde_json::Value,
) -> Result<ViewUpdate, PluginError> {
    match host.run_command(id, args) {
        Ok(_) => Ok(ViewUpdate::Replace {
            root: tree_helper(view, host, None)?,
        }),
        Err(and) => Ok(ViewUpdate::Replace {
            root: tree_helper(
                view,
                host,
                // Il motivo e basta: `to_string` dell'errore ci metteva
                // davanti la sua variante («invalid arguments: …»), che è
                // lessico del contratto e non una frase per chi usa Fub.
                Some(Text::message(
                    FAILED,
                    vec![Arg::text("reason", and.message().to_string())],
                )),
            )?,
        }),
    }
}

fn tree_helper(
    view: &str,
    host: &dyn ReadApi,
    warning: Option<Text>,
) -> Result<UiNode, PluginError> {
    if view == COLLECTIONS_VIEW {
        collections_tree(host, warning)
    } else {
        tree(host, warning)
    }
}

fn tree(host: &dyn ReadApi, warning: Option<Text>) -> Result<UiNode, PluginError> {
    let store = load(host)?;
    let mut children = Vec::new();
    if let Some(warning) = warning {
        children.push(UiNode::failed(warning, None));
    }
    if store.queries.is_empty() {
        children.push(UiNode::empty_state(Text::key(EMPTY)));
    } else {
        children.push(UiNode::list(
            store
                .queries
                .iter()
                .map(|q| {
                    let payload = serde_json::json!({ ID: q.id });
                    UiNode::keyed(
                        &q.id,
                        UiKind::Stack {
                            dir: fub_abi::ui::Axis::Row,
                            gap: 1,
                            // Come nel prototipo, la riga stessa esegue la
                            // ricerca: un bottone «Esegui» accanto a ogni nome
                            // ripeteva il gesto e stringeva il nome a metà
                            // barra. Elimina resta, e la pelle lo mostra solo
                            // al passaggio.
                            children: vec![
                                UiNode::new(UiKind::Icon {
                                    name: "search".to_string(),
                                }),
                                UiNode::list_item(
                                    Text::from(q.name.clone()),
                                    None,
                                    Some(ActionRef::with(RUN, payload.clone())),
                                ),
                                UiNode::button(
                                    Text::key(DELETE_LABEL),
                                    Intent::Danger,
                                    ActionRef::with(DELETE, payload),
                                ),
                            ],
                        },
                    )
                })
                .collect(),
        ));
    }
    if let Some(id) = host
        .view_state(LAST)?
        .and_then(|v| v.as_str().map(str::to_string))
    {
        if let Some(q) = store.queries.iter().find(|q| q.id == id) {
            children.push(results(host, q)?);
        }
    }
    // Il modulo per una ricerca nuova sta in una sezione chiusa: aperto di
    // serie, due campi e un bottone occupavano più spazio delle ricerche.
    children.push(
        UiNode::new(UiKind::Section {
            title: Text::key(NEW_SECTION),
            collapsed: true,
            children: vec![form_save()],
        })
        .with_key(NEW_SECTION),
    );
    Ok(UiNode::column(1, children))
}

fn collections_tree(host: &dyn ReadApi, warning: Option<Text>) -> Result<UiNode, PluginError> {
    let store = load(host)?;
    let mut children = Vec::new();
    if let Some(warning) = warning {
        children.push(UiNode::failed(warning, None));
    }
    if store.queries.is_empty() {
        children.push(UiNode::empty_state(Text::key(COLLECTIONS_EMPTY)));
    } else {
        children.push(UiNode::list(
            store
                .queries
                .iter()
                .map(|q| {
                    UiNode::list_item(
                        Text::from(q.name.clone()),
                        None,
                        Some(ActionRef::with(RUN, serde_json::json!({ ID: q.id }))),
                    )
                    .with_key(&q.id)
                })
                .collect(),
        ));
    }
    if let Some(id) = host
        .view_state(LAST)?
        .and_then(|v| v.as_str().map(str::to_string))
    {
        if let Some(q) = store.queries.iter().find(|q| q.id == id) {
            children.push(results(host, q)?);
        }
    }
    Ok(UiNode::column(1, children))
}

fn results(host: &dyn ReadApi, q: &SavedQuery) -> Result<UiNode, PluginError> {
    let paged = host
        .query_index(IndexQuery::Documents {
            matching: q.expr.clone(),
            sort: None,
            select: Default::default(),
            page: None,
            excerpts: Default::default(),
        })?
        .documents()?;
    let mut children = vec![UiNode::new(UiKind::Text {
        content: Text::message(RESULTS, vec![Arg::text(NAME, q.name.clone())]),
    })];
    if paged.items.is_empty() {
        children.push(UiNode::empty_state(Text::key(NO_MATCH)));
    } else {
        children.push(UiNode::list(
            paged
                .items
                .into_iter()
                .map(|m| {
                    let id = m.doc.as_str().to_string();
                    UiNode::list_item(
                        Text::from(id.clone()),
                        m.snippet.map(Text::from),
                        Some(ActionRef::with(OPEN, serde_json::json!({ "doc": id }))),
                    )
                    .with_key(m.doc.0)
                })
                .collect(),
        ));
    }
    Ok(UiNode::column(1, children))
}

fn form_save() -> UiNode {
    UiNode::new(UiKind::Form {
        children: vec![
            UiNode::new(UiKind::TextInput {
                field: NEW_NAME.to_string(),
                label: Some(Text::key(SAVE_NAME)),
                value: String::new(),
                placeholder: None,
                action: None,
            })
            .with_key(NEW_NAME),
            UiNode::new(UiKind::TextInput {
                field: NEW_TEXT.to_string(),
                label: Some(Text::key(SAVE_TEXT)),
                value: String::new(),
                placeholder: None,
                action: None,
            })
            .with_key(NEW_TEXT),
        ],
        submit_label: Text::key(SAVE_SUBMIT),
        submit: ActionRef::new(SAVE),
    })
}

/// I comandi `queries.save` / `queries.run` / `queries.delete`.
pub struct QueriesCommands;

impl CommandProvider for QueriesCommands {
    fn commands(&self) -> Vec<CommandSpec> {
        vec![
            command(QUERIES_SAVE)
                .with_param(parameter(QUERIES_SAVE, ID, ParamKind::Text))
                .with_param(parameter(QUERIES_SAVE, NAME, ParamKind::Text).required())
                .with_param(parameter(QUERIES_SAVE, EXPR, ParamKind::Text))
                .with_param(parameter(QUERIES_SAVE, TEXT, ParamKind::Text))
                .with_scope(CommandScope::writing(CommandReach::Vault)),
            command(QUERIES_RUN)
                .with_param(parameter(QUERIES_RUN, ID, ParamKind::Text).required())
                .with_scope(CommandScope::read_only()),
            command(QUERIES_DELETE)
                .with_param(parameter(QUERIES_DELETE, ID, ParamKind::Text).required())
                .with_scope(CommandScope::writing(CommandReach::Vault)),
        ]
    }

    fn invoke(
        &self,
        command: &str,
        args: serde_json::Value,
        mode: InvokeMode,
        host: &mut dyn HostApi,
    ) -> Result<CommandOutcome, PluginError> {
        match command {
            QUERIES_SAVE => save(Args::new(&args), &args, mode, host),
            QUERIES_RUN => run(Args::new(&args), mode, host),
            QUERIES_DELETE => delete(Args::new(&args), mode, host),
            other => Err(PluginError::UnknownCommand(other.to_string().into())),
        }
    }
}

fn command(id: &str) -> CommandSpec {
    CommandSpec::new(id, Text::key(format!("{id}.title")))
        .describing(Text::key(format!("{id}.desc")))
}

fn parameter(command: &str, name: &str, kind: ParamKind) -> ParamSpec {
    ParamSpec::new(name, Text::key(format!("{command}.{name}.title")), kind)
        .describing(Text::key(format!("{command}.{name}.desc")))
}

fn save(
    args: Args<'_>,
    raw: &serde_json::Value,
    mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    let name = args
        .text(NAME)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| PluginError::BadArgs(Text::key(E_EMPTY_NAME)))?
        .to_string();
    let expr = expr_from(args, raw)?;
    let mut store = load(host)?;
    let id = args
        .text(ID)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| free_id(&store, &name));
    if mode.is_dry_run() {
        return Ok(CommandOutcome::notify(Text::message(
            P_SAVE,
            vec![Arg::text(NAME, &name)],
        )));
    }
    if let Some(existing) = store.queries.iter_mut().find(|q| q.id == id) {
        existing.name = name.clone();
        existing.expr = expr;
    } else {
        store.queries.push(SavedQuery {
            id,
            name: name.clone(),
            expr,
            rest: serde_json::Map::new(),
        });
    }
    persist(host, &store)?;
    Ok(CommandOutcome::notify(Text::message(
        P_SAVE,
        vec![Arg::text(NAME, name)],
    )))
}

fn run(
    args: Args<'_>,
    mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    let id = id_from(args)?;
    let store = load(host)?;
    let q =
        store.queries.iter().find(|q| q.id == id).ok_or_else(|| {
            PluginError::BadArgs(Text::message(E_MISSING, vec![Arg::text(ID, &id)]))
        })?;
    if mode.is_dry_run() {
        return Ok(CommandOutcome::notify(Text::message(
            P_RUN,
            vec![Arg::text(NAME, &q.name), Arg::int("n", 0)],
        )));
    }
    let paged = host
        .query_index(IndexQuery::Documents {
            matching: q.expr.clone(),
            sort: None,
            select: Default::default(),
            page: None,
            excerpts: Default::default(),
        })?
        .documents()?;
    let n = paged.total as i64;
    let notify = Text::message(P_RUN, vec![Arg::text(NAME, &q.name), Arg::int("n", n)]);
    if paged.items.len() == 1 {
        return Ok(
            CommandOutcome::notify(notify).with_effect(CommandEffect::Navigate {
                doc: paged.items[0].doc.clone(),
            }),
        );
    }
    Ok(CommandOutcome::notify(notify))
}

fn delete(
    args: Args<'_>,
    mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    let id = id_from(args)?;
    let mut store = load(host)?;
    let Some(pos) = store.queries.iter().position(|q| q.id == id) else {
        return Err(PluginError::BadArgs(Text::message(
            E_MISSING,
            vec![Arg::text(ID, &id)],
        )));
    };
    let name = store.queries[pos].name.clone();
    if mode.is_dry_run() {
        return Ok(CommandOutcome::notify(Text::message(
            P_DELETE,
            vec![Arg::text(NAME, name)],
        )));
    }
    store.queries.remove(pos);
    persist(host, &store)?;
    Ok(CommandOutcome::notify(Text::message(
        P_DELETE,
        vec![Arg::text(NAME, name)],
    )))
}

fn id_from(args: Args<'_>) -> Result<String, PluginError> {
    args.text(ID)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .ok_or_else(|| PluginError::BadArgs(Text::message(E_MISSING, vec![Arg::text(ID, "")])))
}

fn expr_from(args: Args<'_>, raw: &serde_json::Value) -> Result<QueryExpr, PluginError> {
    if let Some(v) = raw.get(EXPR) {
        if !(v.is_null() || v.as_str().is_some_and(str::is_empty)) {
            return parse_expr(v);
        }
    }
    if let Some(text) = args.text(TEXT).map(str::trim).filter(|s| !s.is_empty()) {
        return Ok(QueryExpr::of(QueryPredicate::Text(TextQuery::terms(text))));
    }
    Err(PluginError::BadArgs(Text::key(E_NO_EXPR)))
}

fn parse_expr(v: &serde_json::Value) -> Result<QueryExpr, PluginError> {
    if let Some(s) = v.as_str() {
        return serde_json::from_str(s).map_err(|and| {
            PluginError::BadArgs(Text::message(
                E_BAD_EXPR,
                vec![Arg::text("reason", and.to_string())],
            ))
        });
    }
    serde_json::from_value(v.clone()).map_err(|and| {
        PluginError::BadArgs(Text::message(
            E_BAD_EXPR,
            vec![Arg::text("reason", and.to_string())],
        ))
    })
}

fn free_id(store: &Store, name: &str) -> String {
    let mut base: String = name
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() {
                c.to_ascii_lowercase()
            } else {
                '-'
            }
        })
        .collect();
    while base.contains("--") {
        base = base.replace("--", "-");
    }
    let base = base.trim_matches('-');
    let base = if base.is_empty() { "q" } else { base };
    if store.queries.iter().all(|q| q.id != base) {
        return base.to_string();
    }
    for n in 2.. {
        let candidate = format!("{base}-{n}");
        if store.queries.iter().all(|q| q.id != candidate) {
            return candidate;
        }
    }
    base.to_string()
}

/// Lo store. `rest` sono i campi che questa versione non conosce: tornano su
/// disco come erano, perché una versione che li ha scritti senza cambiare
/// schema ci conta.
#[derive(Clone, Debug, Serialize, Deserialize)]
struct Store {
    schema_version: u32,
    queries: Vec<SavedQuery>,
    #[serde(flatten)]
    rest: serde_json::Map<String, serde_json::Value>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
struct SavedQuery {
    id: String,
    name: String,
    expr: QueryExpr,
    #[serde(flatten)]
    rest: serde_json::Map<String, serde_json::Value>,
}

/// L'espressione di una query incorporata, risolta dalla stessa semantica che
/// usano globale, salvate, filtri e viste — senza una seconda grammatica.
///
/// La forma accetta tre scritture, in ordine di prova:
///
/// 1. JSON di [`QueryExpr`] (oggetto con `any`, o stringa che lo contiene);
/// 2. il nome di una query salvata (`id` o `name` nello store);
/// 3. testo libero, come termini da cercare.
///
/// Pura e senza host oltre al `ReadApi` per lo store: non apre file, non
/// interroga l'indice — dice *quale domanda* fare, e la domanda la fa chi
/// incorpora chiamando `query_index` con `Documents`. Così globale, salvata e
/// incorporata restano una sola semantica: chi cambia il ranking lo cambia una
/// volta sola.
pub fn embed_expr(host: &dyn ReadApi, body: &str) -> Result<QueryExpr, PluginError> {
    let trimmed = body.trim();
    if trimmed.is_empty() {
        return Err(PluginError::BadArgs(Text::key(E_NO_EXPR)));
    }
    if let Ok(expr) = serde_json::from_str::<QueryExpr>(trimmed) {
        return Ok(normalize_embed_expr(expr));
    }
    if let Ok(value) = serde_json::from_str::<serde_json::Value>(trimmed) {
        if !value.is_null() {
            if let Ok(expr) = parse_expr(&value) {
                return Ok(normalize_embed_expr(expr));
            }
        }
    }
    let store = load(host)?;
    if let Some(saved) = store
        .queries
        .iter()
        .find(|q| q.id == trimmed || q.name == trimmed)
    {
        return Ok(normalize_embed_expr(saved.expr.clone()));
    }
    // Né JSON né il nome di una query salvata: è la riga che si scriverebbe
    // nella barra di ricerca, con la stessa sintassi e la stessa semantica.
    fub_abi::rules::search_syntax::parse(trimmed, false).map_err(|fault| {
        PluginError::BadArgs(Text::message(
            E_BAD_EXPR,
            vec![Arg::text(
                "reason",
                format!("{} (byte {})", fault.kind.label(), fault.at),
            )],
        ))
    })
}

/// Normalizza un'espressione incorporata prima di eseguirla o salvarla: chi
/// incorpora ha finito di scrivere, quindi `partial_last_term` torna a `false`
/// (è proprietà dell'invocazione mentre-si-digita, non della query). Senza
/// questa riga una query salvata da un embed cercherebbe prefissi per sempre.
pub fn normalize_embed_expr(mut expr: QueryExpr) -> QueryExpr {
    for clause in &mut expr.any {
        for literal in &mut clause.all {
            if let QueryPredicate::Text(text) = &mut literal.predicate {
                text.partial_last_term = false;
            }
        }
    }
    expr
}

/// Legge lo store, o ne dà uno vuoto se non c'è.
///
/// Uno schema più recente si rifiuta per ogni uso, non soltanto per scrivere:
/// le sue query possono dire cose che questa versione non sa leggere, ed
/// eseguirle darebbe risultati sbagliati senza avvisare.
fn load(host: &dyn ReadApi) -> Result<Store, PluginError> {
    let Some(bytes) = host.data_read(STORE)? else {
        return Ok(Store {
            schema_version: SCHEMA,
            queries: Vec::new(),
            rest: serde_json::Map::new(),
        });
    };
    let store: Store = serde_json::from_slice(&bytes).map_err(|and| {
        PluginError::Internal(Text::message(
            E_STORE,
            vec![Arg::text("reason", and.to_string())],
        ))
    })?;
    if store.schema_version > SCHEMA {
        return Err(PluginError::Internal(Text::message(
            E_SCHEMA,
            vec![
                Arg::int("found", i64::from(store.schema_version)),
                Arg::int("supported", i64::from(SCHEMA)),
            ],
        )));
    }
    Ok(store)
}

/// Scrive lo store nello schema di questa versione.
fn persist(host: &mut dyn HostApi, store: &Store) -> Result<(), PluginError> {
    let store = Store {
        schema_version: SCHEMA,
        ..store.clone()
    };
    let bytes = serde_json::to_vec_pretty(&store)
        .map_err(|and| PluginError::Internal(format!("queries.json: {and}").into()))?;
    host.data_write(STORE, &bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use fub_abi::traits::{DataRead, DataWrite};
    use fub_sdk::testing::MemoryHost;
    use serde_json::json;

    fn invoke(
        host: &mut MemoryHost,
        command: &str,
        args: serde_json::Value,
    ) -> Result<CommandOutcome, PluginError> {
        QueriesCommands.invoke(command, args, InvokeMode::Apply, host)
    }

    fn stored(host: &MemoryHost) -> serde_json::Value {
        serde_json::from_slice(&host.data_read(STORE).unwrap().unwrap()).unwrap()
    }

    /// **Uno store di una versione più recente si rifiuta, e resta com'era.**
    /// Si leggeva scartando ciò che non si capiva, e salvare o cancellare una
    /// query lo riscriveva povero: le query e i campi della versione nuova
    /// sparivano.
    #[test]
    fn a_store_from_a_newer_fub_is_refused_and_left_as_it_was() {
        let mut host = MemoryHost::new();
        let future = serde_json::to_vec(&json!({
            "schema_version": 999,
            "queries": [{ "id": "inbox", "name": "Inbox", "expr": { "any": [] }, "futuro": 1 }],
            "cartelle": ["lavoro"],
        }))
        .unwrap();
        host.data_write(STORE, &future).unwrap();

        for result in [
            invoke(
                &mut host,
                QUERIES_SAVE,
                json!({ "name": "Nuova", "text": "rust" }),
            ),
            invoke(&mut host, QUERIES_DELETE, json!({ "id": "inbox" })),
            invoke(&mut host, QUERIES_RUN, json!({ "id": "inbox" })),
            embed_expr(&host, "inbox").map(|_| CommandOutcome::done()),
        ] {
            let error = result.expect_err("una versione più recente si rifiuta");
            assert!(error.to_string().contains("999"), "{error}");
        }
        assert_eq!(host.data_read(STORE).unwrap().unwrap(), future);
    }

    /// I campi che questa versione non conosce, in uno store della sua
    /// versione, tornano su disco con la scrittura successiva.
    #[test]
    fn unknown_fields_of_a_known_store_survive_a_save() {
        let mut host = MemoryHost::new();
        let known = json!({
            "schema_version": 1,
            "queries": [{ "id": "inbox", "name": "Inbox", "expr": { "any": [] }, "colore": "blu" }],
            "cartelle": { "lavoro": ["inbox"] },
        });
        host.data_write(STORE, &serde_json::to_vec(&known).unwrap())
            .unwrap();

        invoke(
            &mut host,
            QUERIES_SAVE,
            json!({ "name": "Nuova", "text": "rust" }),
        )
        .unwrap();
        let written = stored(&host);
        assert_eq!(written["schema_version"], SCHEMA);
        assert_eq!(written["cartelle"], json!({ "lavoro": ["inbox"] }));
        assert_eq!(written["queries"][0]["colore"], "blu");
        assert_eq!(written["queries"].as_array().unwrap().len(), 2);

        invoke(&mut host, QUERIES_DELETE, json!({ "id": "nuova" })).unwrap();
        assert_eq!(stored(&host), known);
    }

    #[test]
    fn id_slug_from_the_phrase() {
        let store = Store {
            schema_version: 1,
            queries: Vec::new(),
            rest: Default::default(),
        };
        assert_eq!(free_id(&store, "Inbox rust"), "inbox-rust");
    }

    #[test]
    fn id_slug_avoids_the_duplicates() {
        let store = Store {
            schema_version: 1,
            queries: vec![SavedQuery {
                id: "inbox".into(),
                name: "Inbox".into(),
                expr: QueryExpr::all(),
                rest: Default::default(),
            }],
            rest: Default::default(),
        };
        assert_eq!(free_id(&store, "Inbox"), "inbox-2");
    }
    #[test]
    fn parse_expr_from_object() {
        let v = serde_json::json!({"any": []});
        assert_eq!(parse_expr(&v).unwrap(), QueryExpr::all());
    }

    #[test]
    fn embed_text_is_terms_not_syntax() {
        let host = fub_sdk::testing::MemoryHost::new();
        let expr = embed_expr(&host, "rust async").unwrap();
        assert_eq!(
            expr,
            QueryExpr::of(QueryPredicate::Text(TextQuery::terms("rust async")))
        );
    }

    #[test]
    fn embed_json_object_is_an_expression() {
        let host = fub_sdk::testing::MemoryHost::new();
        let expr = embed_expr(&host, r#"{"any": []}"#).unwrap();
        assert_eq!(expr, QueryExpr::all());
    }

    #[test]
    fn embed_named_query_resolves_from_the_store() {
        let mut host = fub_sdk::testing::MemoryHost::new();
        persist(
            &mut host,
            &Store {
                schema_version: 1,
                queries: vec![SavedQuery {
                    id: "inbox".into(),
                    name: "Inbox".into(),
                    expr: QueryExpr::of(QueryPredicate::Folder {
                        path: "Inbox".into(),
                        descendants: true,
                    }),
                    rest: Default::default(),
                }],
                rest: Default::default(),
            },
        )
        .unwrap();
        assert_eq!(
            embed_expr(&host, "inbox").unwrap(),
            QueryExpr::of(QueryPredicate::Folder {
                path: "Inbox".into(),
                descendants: true,
            })
        );
        assert_eq!(
            embed_expr(&host, "Inbox").unwrap(),
            QueryExpr::of(QueryPredicate::Folder {
                path: "Inbox".into(),
                descendants: true,
            })
        );
    }

    #[test]
    fn embed_normalizes_partial_last_term() {
        let host = fub_sdk::testing::MemoryHost::new();
        let mut expr = QueryExpr::of(QueryPredicate::Text(
            TextQuery::terms("arch").while_typing(),
        ));
        expr = normalize_embed_expr(expr);
        let QueryPredicate::Text(text) = &expr.any[0].all[0].predicate else {
            panic!("una foglia di testo");
        };
        assert!(!text.partial_last_term);
        let from_body = embed_expr(&host, r#"{"any":[{"all":[{"negated":false,"predicate":{"kind":"text","text":"arch","mode":"terms","fields":[],"tolerance":"exact","partial_last_term":true}}]}]}"#).unwrap();
        let QueryPredicate::Text(text) = &from_body.any[0].all[0].predicate else {
            panic!("una foglia di testo");
        };
        assert!(
            !text.partial_last_term,
            "l'incorporata ha finito di scrivere"
        );
    }

    #[test]
    fn embed_empty_is_bad_args_not_everything() {
        let host = fub_sdk::testing::MemoryHost::new();
        assert!(
            embed_expr(&host, "   ").is_err(),
            "vuoto non è tutto il vault"
        );
    }
}
