//! Application connectors with documented, authorized network calls:
//! Notion and Airtable. No faked responses: every byte comes from
//! [`HostNetwork::fetch`](fub_abi::traits::HostNetwork::fetch) against the
//! documented endpoints, with explicit credential options, rate-limit
//! handling (429 → bounded retries honoring `Retry-After`), and a loss
//! report for everything without a vault equivalent.
//!
//! Sources are synthetic (`notion://…` / `airtable://…` names): the host
//! dialog cannot pick a remote API, so selection builds the source from the
//! connector options (ids). The token comes, in order, from `options.token`
//! (direct callers only: `import.prepare` refuses it), from `options.token_env`
//! naming an already-injected secret, or from the token the user saved on this
//! machine ([`ConnectorSecrets`], read when the job runs). It is never logged,
//! never persisted by the import: the manifest carries no secret, the report
//! redacts it. Without credentials the provider fails closed (`BadArgs`
//! naming what is missing), never with invented notes.
//!
//! - Notion (`api.notion.com`, `Notion-Version: 2022-06-28`):
//!   pages/blocks/children/databases/query, recursive block fetch with
//!   pagination cursors, database rows → one note each (dates and ranges as
//!   ISO properties, see `notion_api_properties`), formulas/rollups
//!   and views preserved as values + reported;
//! - Airtable (`api.airtable.com/v0`): table list + per-table records with
//!   `offset` pagination, linked records kept as `[[…]]` by resolved name,
//!   formulas/rollups kept as computed values + reported.
//!
//! Preview never writes; apply writes one note per page/row through the same
//! conflict policy as every local importer. Cancellation aborts at the next
//! page boundary with `Err(Cancelled)`.

use fub_abi::net::{HttpMethod, HttpRequest};
use fub_abi::text::Arg;
use fub_abi::traits::{HostApi, HostNetwork};
use fub_abi::transfer::{
    ImportProvider, ImportReport, ImportRequest, ImportSource, NoteLevel, TransferNote,
};
use fub_abi::PluginError;

use fub_abi::model::DocId;
use fub_abi::rules::path::resolution_key;

use crate::common::{
    bad_args, is_cancelled, resolve_destination, title_file_stem, write_asset, write_doc,
};
use crate::notes;
use crate::notion;
use crate::notion_api_properties::{front_matter_lines, link_values, PropertyReport};

/// Un 429 del connettore: il giro aspetta `{wait}` secondi e riprova (`{attempt}` di `{retries}`).
const RATE_LIMITED: &str = "transfer.connector.rate_limited";
/// Un albero di blocchi più profondo del tetto: oltre `{limit}` livelli non si scarica nulla.
const NESTED_TOO_DEEP: &str = "transfer.connector.nested_too_deep";
/// Un allegato che il vault non riceve: `{name}` è il nome, `{reason}` il perché.
const ATTACHMENT_NOT_PLACED: &str = "transfer.connector.attachment_not_placed";
/// Un download fallito per un guasto della rete: `{reason}` è il dettaglio.
const DOWNLOAD_ERROR: &str = "transfer.connector.download_error";
/// Un download rifiutato con uno stato HTTP: `{status}` è il codice.
const DOWNLOAD_STATUS: &str = "transfer.connector.download_status";
/// Un download rifiutato con 400 o 403: il link firmato è probabilmente scaduto.
const DOWNLOAD_EXPIRED: &str = "transfer.connector.download_expired";
/// Una risposta interrotta: `{received}` byte arrivati su `{expected}` attesi.
const DOWNLOAD_INTERRUPTED: &str = "transfer.connector.download_interrupted";
/// Un allegato più grande del tetto: `{limit}` è il tetto in MiB.
const DOWNLOAD_TOO_LARGE: &str = "transfer.connector.download_too_large";
/// Un database Notion con il suo titolo: formule e rollup restano come valori.
const DATABASE_FORMULAS: &str = "transfer.connector.database_formulas";
/// Lo stesso avviso per un database senza titolo.
const DATABASE_FORMULAS_UNTITLED: &str = "transfer.connector.database_formulas_untitled";
/// Una formula di una riga Notion, tenuta come valore.
const ROW_FORMULA_KEPT: &str = "transfer.connector.row_formula_kept";
/// Un rollup di una riga Notion, tenuto come valore.
const ROW_ROLLUP_KEPT: &str = "transfer.connector.row_rollup_kept";
/// Una riga Notion di cui non si è letto il contenuto: `{title}`, `{reason}`.
const ROW_CONTENT_FAILED: &str = "transfer.connector.row_content_failed";
/// Una relazione di cui Notion ha dato solo le prime voci: `{title}`, `{property}`, `{reason}`.
const RELATION_CUT: &str = "transfer.connector.relation_cut";
/// Il tetto dei blocchi di un database: `{count}` righe senza il contenuto.
const ROWS_WITHOUT_CONTENT: &str = "transfer.connector.rows_without_content";

/// Le frasi del rapporto di questo importatore (chiave, italiano, inglese).
pub(crate) const PHRASES: &[crate::notes::Phrase] = &[
    (
        RATE_LIMITED,
        "{owner}: troppe richieste (429), nuovo tentativo {attempt}/{retries} tra {wait} s",
        "{owner}: rate limited (429), retry {attempt}/{retries} after {wait}s",
    ),
    (
        NESTED_TOO_DEEP,
        "I blocchi annidati oltre {limit} livelli non sono stati scaricati",
        "blocks nested deeper than {limit} levels were not fetched",
    ),
    (
        ATTACHMENT_NOT_PLACED,
        "L'allegato «{name}» non è stato messo nel vault ({reason}): la nota tiene il suo URL",
        "attachment `{name}` not placed ({reason}): the note keeps its URL",
    ),
    (
        DOWNLOAD_ERROR,
        "Allegato «{url}» non scaricato: {reason}; la nota tiene il suo URL",
        "attachment `{url}` not downloaded: {reason}; the note keeps its URL",
    ),
    (
        DOWNLOAD_STATUS,
        "Allegato «{url}» non scaricato: HTTP {status}; la nota tiene il suo URL",
        "attachment `{url}` not downloaded: HTTP {status}; the note keeps its URL",
    ),
    (
        DOWNLOAD_EXPIRED,
        "Allegato «{url}» non scaricato: HTTP {status} (il link firmato è probabilmente scaduto: importa di nuovo); la nota tiene il suo URL",
        "attachment `{url}` not downloaded: HTTP {status} (the signed link has probably expired: import again); the note keeps its URL",
    ),
    (
        DOWNLOAD_INTERRUPTED,
        "Allegato «{url}» non scaricato: la risposta si è interrotta ({received} di {expected} byte); la nota tiene il suo URL",
        "attachment `{url}` not downloaded: the response was interrupted ({received} of {expected} bytes); the note keeps its URL",
    ),
    (
        DOWNLOAD_TOO_LARGE,
        "Allegato «{url}» non scaricato: più grande di {limit} MiB; la nota tiene il suo URL",
        "attachment `{url}` not downloaded: larger than {limit} MiB; the note keeps its URL",
    ),
    (
        DATABASE_FORMULAS,
        "Database «{title}»: formule e rollup restano come valori, le viste non sono tradotte (segnalate riga per riga)",
        "database `{title}`: formulas/rollups kept as values, views not translated (reported per row)",
    ),
    (
        DATABASE_FORMULAS_UNTITLED,
        "Database senza titolo: formule e rollup restano come valori, le viste non sono tradotte (segnalate riga per riga)",
        "database `Database`: formulas/rollups kept as values, views not translated (reported per row)",
    ),
    (
        ROW_FORMULA_KEPT,
        "Riga «{title}»: la formula «{property}» resta come valore (non tradotta)",
        "row `{title}`: formula `{property}` kept as value (not translated)",
    ),
    (
        ROW_ROLLUP_KEPT,
        "Riga «{title}»: il rollup «{property}» resta come valore (non tradotto)",
        "row `{title}`: rollup `{property}` kept as value (not translated)",
    ),
    (
        ROW_CONTENT_FAILED,
        "Riga «{title}»: il contenuto della pagina non è stato letto ({reason}); la nota ha solo le proprietà",
        "row `{title}`: the page content could not be read ({reason}); the note only has the properties",
    ),
    (
        RELATION_CUT,
        "Riga «{title}»: della relazione «{property}» sono entrate solo le prime voci ({reason})",
        "row `{title}`: only the first entries of the relation `{property}` came in ({reason})",
    ),
    (
        ROWS_WITHOUT_CONTENT,
        "Il database supera {limit} blocchi: {count} righe entrano con le sole proprietà, senza il contenuto della pagina",
        "the database exceeds {limit} blocks: {count} rows come in with their properties only, without the page content",
    ),
];

pub const NOTION_VERSION: &str = "2022-06-28";
pub const NOTION_HOST: &str = "api.notion.com";
/// Bounded 429 retries; then the import reports instead of spinning.
const MAX_RATE_RETRIES: usize = 5;

/// The connector ids, which are also the names under which a token is saved.
pub const NOTION: &str = "notion";
pub const AIRTABLE: &str = "airtable";
pub const CONNECTORS: [&str; 2] = [NOTION, AIRTABLE];

/// Il token che l'utente ha salvato per un connettore su questa macchina. Lo
/// fornisce l'host, che sa dov'è la configurazione; il connettore lo chiede
/// soltanto quando il job parte, così il segreto non passa mai per il payload
/// del job, per gli argomenti di un comando o per il manifesto dell'import.
pub trait ConnectorSecrets: Send + Sync {
    /// Il token salvato per `connector` ([`CONNECTORS`]), se c'è.
    fn token(&self, connector: &str) -> Option<String>;
}

/// Nessun token salvato: un host senza configurazione di macchina.
pub struct NoSecrets;

impl ConnectorSecrets for NoSecrets {
    fn token(&self, _connector: &str) -> Option<String> {
        None
    }
}

pub(crate) fn auth_token(
    request: &ImportRequest,
    owner: &str,
    secrets: &dyn ConnectorSecrets,
) -> Result<String, PluginError> {
    if let Some(t) = request
        .options
        .get("token")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
    {
        return Ok(t.to_string());
    }
    // `token_env` names an already-injected secret; the value itself never
    // appears in options/logs/manifests. Resolution happens through the
    // process environment of the host — no new capability.
    if let Some(name) = request.options.get("token_env").and_then(|v| v.as_str()) {
        if let Ok(v) = std::env::var(name) {
            if !v.is_empty() {
                return Ok(v);
            }
        }
        return Err(bad_args(format!(
            "{owner}: `options.token_env={name}` is set but empty in this environment"
        )));
    }
    if let Some(saved) = secrets.token(owner) {
        return Ok(saved);
    }
    Err(bad_args(format!(
        "{owner}: missing credential: save a token for `{owner}` on this machine, or set `options.token_env` naming an injected secret"
    )))
}

pub(crate) fn fetch_json(
    net: &dyn HostNetwork,
    req: HttpRequest,
    owner: &str,
    entry: &str,
    log: &mut Vec<TransferNote>,
) -> Result<(u16, serde_json::Value), PluginError> {
    try_fetch_json(net, req, owner, entry, log).map_err(FetchError::into_error)
}

/// A failed fetch, with the refusing status kept apart from the message: a
/// fallback is chosen on the status, never on the error text, which quotes
/// the response body (I73).
enum FetchError {
    /// The server answered with a non-2xx status.
    Status(u16, PluginError),
    /// Transport, cancellation or a body that is not JSON.
    Other(PluginError),
}

impl FetchError {
    fn into_error(self) -> PluginError {
        match self {
            FetchError::Status(_, error) | FetchError::Other(error) => error,
        }
    }
}

fn try_fetch_json(
    net: &dyn HostNetwork,
    req: HttpRequest,
    owner: &str,
    entry: &str,
    log: &mut Vec<TransferNote>,
) -> Result<(u16, serde_json::Value), FetchError> {
    let mut attempt = 0;
    loop {
        attempt += 1;
        let resp = net.fetch(req.clone()).map_err(|e| {
            FetchError::Other(if is_cancelled(&e) {
                e
            } else {
                PluginError::Io(format!("{owner}: network failure for `{entry}`: {e}").into())
            })
        })?;
        if resp.status == 429 && attempt <= MAX_RATE_RETRIES {
            let wait = resp
                .header("retry-after")
                .and_then(|v| v.parse::<u64>().ok())
                .unwrap_or(1)
                .min(60);
            log.push(
                notes::warning(
                    RATE_LIMITED,
                    vec![
                        Arg::text("owner", owner),
                        notes::count("attempt", attempt),
                        notes::count("retries", MAX_RATE_RETRIES),
                        Arg::int("wait", i64::try_from(wait).unwrap_or(i64::MAX)),
                    ],
                )
                .about(entry.to_string()),
            );
            std::thread::sleep(std::time::Duration::from_secs(wait));
            continue;
        }
        if !(200..300).contains(&resp.status) {
            let hint = match resp.status {
                401 | 403 => " (credential rejected; supply a fresh authorized token)",
                404 => " (check the source id)",
                _ => "",
            };
            // Authentication failures may echo secrets. No response body from
            // those calls enters a report or persisted staging manifest.
            let detail = if matches!(resp.status, 401 | 403) {
                String::new()
            } else {
                let body = String::from_utf8_lossy(&resp.body);
                format!(": {}", body.chars().take(500).collect::<String>())
            };
            return Err(FetchError::Status(
                resp.status,
                bad_args(format!(
                    "{owner}: HTTP {} for `{entry}`{hint}{detail}",
                    resp.status
                )),
            ));
        }
        let value: serde_json::Value = serde_json::from_slice(&resp.body).map_err(|e| {
            FetchError::Other(bad_args(format!(
                "{owner}: response for `{entry}` is not JSON: {e}"
            )))
        })?;
        return Ok((resp.status, value));
    }
}

fn notion_headers(token: &str) -> Vec<fub_abi::net::HttpHeader> {
    vec![
        fub_abi::net::HttpHeader::new("Authorization", format!("Bearer {token}")),
        fub_abi::net::HttpHeader::new("Notion-Version", NOTION_VERSION),
        fub_abi::net::HttpHeader::new("Content-Type", "application/json"),
    ]
}

// --- Notion ---------------------------------------------------------------

pub struct NotionApiImport {
    secrets: std::sync::Arc<dyn ConnectorSecrets>,
}

impl Default for NotionApiImport {
    fn default() -> Self {
        Self {
            secrets: std::sync::Arc::new(NoSecrets),
        }
    }
}

impl NotionApiImport {
    pub fn boxed() -> Box<dyn ImportProvider> {
        Box::new(NotionApiImport::default())
    }

    /// The connector reading the tokens saved on this machine.
    pub fn with_secrets(secrets: std::sync::Arc<dyn ConnectorSecrets>) -> Box<dyn ImportProvider> {
        Box::new(NotionApiImport { secrets })
    }

    fn page_id(request: &ImportRequest) -> Result<String, PluginError> {
        request
            .options
            .get("page_id")
            .or_else(|| request.options.get("database_id"))
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .ok_or_else(|| {
                bad_args("notion: set `options.page_id` (or `options.database_id` for a database)")
            })
    }
}

impl ImportProvider for NotionApiImport {
    fn can_handle(&self, source: &ImportSource) -> bool {
        // Synthetic source only: never a file extension.
        source.name.starts_with("notion://")
    }

    fn import(
        &mut self,
        source: &ImportSource,
        request: &ImportRequest,
        host: &mut dyn HostApi,
    ) -> Result<ImportReport, PluginError> {
        let token = auth_token(request, NOTION, self.secrets.as_ref())?;
        let root_id = Self::page_id(request)?;
        let mut report = ImportReport::new(request.mode);
        let net: &dyn HostNetwork = host;
        // 1. The root object: page or database?
        let url = format!("https://{NOTION_HOST}/v1/pages/{root_id}");
        let req = HttpRequest {
            url: url.clone(),
            method: HttpMethod::Get,
            headers: notion_headers(&token),
            body: None,
        };
        let (page_status, mut page_val) =
            match try_fetch_json(net, req, "notion", &url, &mut report.log) {
                Ok(v) => v,
                Err(FetchError::Status(404, _)) => {
                    // Only an absent page might be a database. A revoked token or
                    // cancellation must never trigger an unrelated second call.
                    let url = format!("https://{NOTION_HOST}/v1/databases/{root_id}");
                    let req = HttpRequest {
                        url: url.clone(),
                        method: HttpMethod::Get,
                        headers: notion_headers(&token),
                        body: None,
                    };
                    let (_, v) = fetch_json(net, req, "notion", &url, &mut report.log)?;
                    return self.import_database(
                        &token,
                        &root_id,
                        &v,
                        source,
                        request,
                        host,
                        &mut report,
                    );
                }
                Err(error) => return Err(error.into_error()),
            };
        let _ = page_status;
        // 2. L'albero dei blocchi, sottopagine comprese (L5): ogni blocco con
        // dei figli li porta sotto `source_children`.
        let title = page_val
            .get("properties")
            .and_then(|p| {
                p.as_object()?
                    .values()
                    .find_map(|prop| prop.get("title").map(notion_plain))
            })
            .filter(|t| !t.trim().is_empty())
            .unwrap_or_else(|| "Untitled".to_string());
        let mut budget = 0usize;
        let blocks = fetch_tree(net, &token, &root_id, 0, &mut budget, &mut report.log)?;
        // L'id come lo scrive l'API, che è quello con cui le menzioni la
        // chiamano; quello scritto da chi importa può avere un'altra forma.
        let id = page_val
            .get("id")
            .and_then(|v| v.as_str())
            .unwrap_or(&root_id)
            .to_string();
        whole_relations(net, &token, &mut page_val, &title, &mut report.log)?;
        let root = NotionPage::new(id, title, page_val, blocks);
        let mut properties = PropertyReport::default();
        let shown = root.title.clone();
        write_pages(
            vec![root],
            source,
            request,
            host,
            &mut properties,
            &mut report,
        )?;
        say_properties(&properties, &shown, source, &mut report);
        Ok(report)
    }
}

/// Quanto scende l'albero dei blocchi: oltre, il blocco resta senza figli e
/// il rapporto lo dice.
const MAX_DEPTH: usize = 32;

/// I figli di `id`, tutte le pagine dei cursori, e sotto ciascuno i suoi.
fn fetch_tree(
    net: &dyn HostNetwork,
    token: &str,
    id: &str,
    depth: usize,
    budget: &mut usize,
    log: &mut Vec<TransferNote>,
) -> Result<Vec<serde_json::Value>, PluginError> {
    let mut out = Vec::new();
    let mut cursor: Option<String> = None;
    loop {
        let mut url = format!("https://{NOTION_HOST}/v1/blocks/{id}/children?page_size=100");
        if let Some(c) = &cursor {
            url.push_str(&format!("&start_cursor={c}"));
        }
        let req = HttpRequest {
            url: url.clone(),
            method: HttpMethod::Get,
            headers: notion_headers(token),
            body: None,
        };
        let (_, v) = fetch_json(net, req, "notion", &url, log)?;
        for mut block in v
            .get("results")
            .and_then(|r| r.as_array())
            .cloned()
            .unwrap_or_default()
        {
            *budget += 1;
            if *budget > crate::common::MAX_ENTRIES {
                return Err(bad_args("Notion page exceeds 10000 blocks"));
            }
            if block.get("has_children").and_then(|v| v.as_bool()) == Some(true) {
                let child = block.get("id").and_then(|v| v.as_str()).map(str::to_string);
                match child {
                    Some(child) if depth + 1 < MAX_DEPTH => {
                        let children = fetch_tree(net, token, &child, depth + 1, budget, log)?;
                        block[notion::CHILDREN] = serde_json::Value::Array(children);
                    }
                    Some(child) => log.push(
                        notes::warning(NESTED_TOO_DEEP, vec![notes::count("limit", MAX_DEPTH)])
                            .about(child),
                    ),
                    None => {}
                }
            }
            out.push(block);
        }
        cursor = v
            .get("next_cursor")
            .and_then(|c| c.as_str())
            .filter(|c| !c.is_empty())
            .map(str::to_string);
        if cursor.is_none() {
            break;
        }
    }
    Ok(out)
}

/// Una pagina dell'albero: la radice o una `child_page`, con i suoi blocchi
/// e, staccate da questi, le sue sottopagine.
struct NotionPage {
    id: String,
    title: String,
    payload: serde_json::Value,
    blocks: Vec<serde_json::Value>,
    children: Vec<NotionPage>,
}

impl NotionPage {
    fn new(
        id: String,
        title: String,
        payload: serde_json::Value,
        mut blocks: Vec<serde_json::Value>,
    ) -> Self {
        let mut children = Vec::new();
        split_pages(&mut blocks, &mut children);
        NotionPage {
            id,
            title,
            payload,
            blocks,
            children,
        }
    }

    /// Le proprietà di una riga di database. Una pagina qualunque ha il solo
    /// titolo, che la nota porta già in `title`.
    fn own_properties(&self) -> Option<&serde_json::Map<String, serde_json::Value>> {
        let props = self.payload.get("properties")?.as_object()?;
        let row = props
            .values()
            .any(|p| p.get("type").and_then(|t| t.as_str()) != Some("title"))
            || self
                .payload
                .pointer("/parent/type")
                .and_then(|t| t.as_str())
                == Some("database_id");
        row.then_some(props)
    }

    fn count(&self) -> usize {
        1 + self.children.iter().map(NotionPage::count).sum::<usize>()
    }
}

/// Stacca ogni `child_page` (anche dentro un ripiegabile o una colonna) in
/// una pagina sua: nel genitore resta il blocco, che diventa il link.
fn split_pages(blocks: &mut [serde_json::Value], pages: &mut Vec<NotionPage>) {
    for block in blocks.iter_mut() {
        let children = block
            .as_object_mut()
            .and_then(|o| o.remove(notion::CHILDREN));
        let mut children = match children {
            Some(serde_json::Value::Array(children)) => children,
            _ => Vec::new(),
        };
        if block.get("type").and_then(|t| t.as_str()) == Some("child_page") {
            let id = block
                .get("id")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let title = block
                .get("child_page")
                .and_then(|c| c.get("title"))
                .and_then(|t| t.as_str())
                .filter(|t| !t.trim().is_empty())
                .unwrap_or("Untitled")
                .to_string();
            pages.push(NotionPage::new(id, title, block.clone(), children));
        } else {
            split_pages(&mut children, pages);
            if !children.is_empty() {
                block[notion::CHILDREN] = serde_json::Value::Array(children);
            }
        }
    }
}

/// Una pagina col suo posto nel vault.
struct Placed {
    page: NotionPage,
    doc: DocId,
    outcome: fub_abi::transfer::ImportOutcome,
}

/// Il posto di ogni pagina (K7): una pagina con sottopagine è la pagina della
/// sua cartella, `Titolo/_index.md`, e le sottopagine stanno dentro; le altre
/// sono `Titolo.md`. Due sorelle con lo stesso nome prendono `-2`, `-3`.
#[allow(clippy::too_many_arguments)]
fn place_pages(
    page: NotionPage,
    folder: &str,
    siblings: &mut std::collections::HashSet<String>,
    host: &dyn HostApi,
    request: &ImportRequest,
    entry: &str,
    log: &mut Vec<TransferNote>,
    out: &mut Vec<Placed>,
) {
    let base = title_file_stem(&page.title).unwrap_or_else(|| "Untitled".to_string());
    let stem = own_name(base, siblings);
    let join = |name: &str| {
        if folder.is_empty() {
            name.to_string()
        } else {
            format!("{folder}/{name}")
        }
    };
    let own = join(&stem);
    let wanted = if page.children.is_empty() {
        format!("{own}.md")
    } else {
        format!("{own}/{FOLDER_PAGE}.md")
    };
    let (doc, outcome) =
        resolve_destination(host, request, request.destination(&wanted), entry, log);
    let mut page = page;
    let children = std::mem::take(&mut page.children);
    out.push(Placed { page, doc, outcome });
    let mut names = std::collections::HashSet::from([resolution_key(FOLDER_PAGE)]);
    for child in children {
        place_pages(child, &own, &mut names, host, request, entry, log, out);
    }
}

/// Il nome di una nota fra quelle dello stesso import: chi ha già un omonimo
/// prende un numero. Si decide prima di guardare il vault, così l'anteprima e
/// l'import dicono lo stesso nome.
pub(crate) fn own_name(base: String, taken: &mut std::collections::HashSet<String>) -> String {
    let mut name = base.clone();
    let mut n = 1;
    while !taken.insert(resolution_key(&name)) {
        n += 1;
        name = format!("{base}-{n}");
    }
    name
}

/// L'import si è fermato al tetto delle note: le righe che restano non entrano.
pub(crate) fn rows_left_out(source: &ImportSource) -> TransferNote {
    notes::warning(
        notes::LIMIT_ROWS,
        vec![notes::count("limit", crate::common::MAX_DOCS_PER_IMPORT)],
    )
    .about(source.name.clone())
}

/// Il nome fisso della pagina di una cartella.
const FOLDER_PAGE: &str = "_index";

/// Il link con cui le note dell'import si chiamano: `[[Titolo]]` quando il
/// nome basta a trovarla, il path intero quando nel vault c'è un omonimo.
pub(crate) fn import_links(placed: &[(&DocId, &str)], host: &dyn HostApi) -> Vec<String> {
    let mut docs: std::collections::HashSet<DocId> = host
        .list_documents(None)
        .map(|p| p.items.into_iter().collect())
        .unwrap_or_default();
    docs.extend(placed.iter().map(|(doc, _)| (*doc).clone()));
    let mut names: std::collections::HashMap<String, usize> = std::collections::HashMap::new();
    for doc in &docs {
        *names.entry(resolution_key(doc.page_name())).or_default() += 1;
    }
    placed
        .iter()
        .map(|(doc, title)| {
            let name = doc.page_name();
            if name == *title && names.get(&resolution_key(name)) == Some(&1) {
                notion::wikilink(name, name)
            } else {
                let path = doc.as_str();
                notion::wikilink(path.strip_suffix(".md").unwrap_or(path), title)
            }
        })
        .collect()
}

fn page_links(
    placed: &[Placed],
    host: &dyn HostApi,
) -> std::collections::HashMap<String, notion::PageRef> {
    let named: Vec<(&DocId, &str)> = placed
        .iter()
        .map(|p| (&p.doc, p.page.title.as_str()))
        .collect();
    placed
        .iter()
        .zip(import_links(&named, host))
        .map(|(p, link)| {
            (
                notion::plain_id(&p.page.id),
                notion::PageRef {
                    doc: p.doc.clone(),
                    link,
                },
            )
        })
        .collect()
}

/// Scrive le pagine dell'albero, ciascuna dopo i suoi allegati; nel rapporto
/// la nota viene prima dei suoi file.
fn write_pages(
    roots: Vec<NotionPage>,
    source: &ImportSource,
    request: &ImportRequest,
    host: &mut dyn HostApi,
    properties: &mut PropertyReport,
    report: &mut ImportReport,
) -> Result<(), PluginError> {
    if roots.iter().map(NotionPage::count).sum::<usize>() > crate::common::MAX_DOCS_PER_IMPORT {
        return Err(bad_args(format!(
            "Notion page tree exceeds {} pages",
            crate::common::MAX_DOCS_PER_IMPORT
        )));
    }
    let mut placed = Vec::new();
    let mut names = std::collections::HashSet::from([resolution_key(FOLDER_PAGE)]);
    for root in roots {
        place_pages(
            root,
            "",
            &mut names,
            host,
            request,
            &source.name,
            &mut report.log,
            &mut placed,
        );
    }
    let pages = page_links(&placed, host);
    let conventions = notion::Conventions::of(host);
    let mut taken = std::collections::HashSet::new();
    for Placed { page, doc, outcome } in placed {
        let entry = format!("{}#{}", source.name, notion::plain_id(&page.id));
        let first = report.documents.len();
        let mut downloads = Downloads {
            host: &mut *host,
            request,
            note: doc.clone(),
            folder: fub_abi::rules::folders::for_note(&conventions.attachments, doc.as_str()),
            entry: entry.clone(),
            taken: &mut taken,
            report: ImportReport::new(request.mode),
        };
        let mut log = Vec::new();
        let mut front = String::new();
        if let Some(props) = page.own_properties() {
            let mut props = props.clone();
            link_values(&mut props, &pages, &mut |url, name| {
                downloads.place_property(url, name, &mut log)
            })?;
            front = front_matter_lines(&props, properties);
        }
        let mut render = notion::Render {
            conventions: &conventions,
            pages: &pages,
            attachments: &mut downloads,
            log,
            entry: entry.clone(),
        };
        let body = render.blocks(&page.blocks)?;
        let log = std::mem::take(&mut render.log);
        let written = std::mem::replace(&mut downloads.report, ImportReport::new(request.mode));
        report.documents.extend(written.documents);
        report.log.extend(written.log);
        report.log.extend(log);
        let text = format!(
            "---\ntitle: {}\nsource_id: {}\nsource_file: {}\nsource_payload_json: {}\nsource_blocks_json: {}\n{front}---\n\n{}",
            crate::common::yaml_scalar(&page.title),
            crate::common::yaml_scalar(&page.id),
            crate::common::yaml_scalar(&source.name),
            crate::common::yaml_scalar(&page.payload.to_string()),
            crate::common::yaml_scalar(&serde_json::Value::Array(page.blocks).to_string()),
            match body.trim_end() {
                "" => String::new(),
                body => format!("{body}\n"),
            }
        );
        write_doc(host, request, &doc, &text, outcome, &entry, report)?;
        report.documents[first..].rotate_right(1);
    }
    Ok(())
}

/// Gli allegati ospitati da Notion (L3): scaricati durante il job nella
/// cartella degli allegati del vault (`files.attachment-folder`, che con `./`
/// segue la nota), con un link relativo. Gli URL firmati scadono in un'ora:
/// quello che non si scarica resta un link all'URL, col perché nel rapporto.
pub(crate) struct Downloads<'h> {
    pub(crate) host: &'h mut dyn HostApi,
    pub(crate) request: &'h ImportRequest,
    pub(crate) note: DocId,
    pub(crate) folder: String,
    pub(crate) entry: String,
    /// I file già promessi in questo import: l'anteprima non li scrive, e due
    /// allegati omonimi non devono prendersi lo stesso posto.
    pub(crate) taken: &'h mut std::collections::HashSet<DocId>,
    pub(crate) report: ImportReport,
}

impl notion::Attachments for Downloads<'_> {
    fn place(
        &mut self,
        url: &str,
        name: &str,
        log: &mut Vec<TransferNote>,
    ) -> Result<Option<String>, PluginError> {
        let doc = self.place_file(url, name, log)?;
        Ok(doc.map(|doc| relative_url(&self.note, &doc)))
    }
}

impl Downloads<'_> {
    /// Un file di una proprietà: `[[percorso]]`, la forma dei link che
    /// l'indice segue anche nelle proprietà. Un nome che in un wikilink non
    /// sta diventa un link Markdown.
    pub(crate) fn place_property(
        &mut self,
        url: &str,
        name: &str,
        log: &mut Vec<TransferNote>,
    ) -> Result<Option<String>, PluginError> {
        let Some(doc) = self.place_file(url, name, log)? else {
            return Ok(None);
        };
        Ok(Some(if doc.as_str().contains(['[', ']', '|', '#', '^']) {
            format!(
                "[{}]({})",
                notion::escape(name),
                relative_url(&self.note, &doc)
            )
        } else {
            format!("[[{}]]", doc.as_str())
        }))
    }

    fn place_file(
        &mut self,
        url: &str,
        name: &str,
        log: &mut Vec<TransferNote>,
    ) -> Result<Option<DocId>, PluginError> {
        let name = crate::common::sanitize_component(name)
            .or_else(|| short_file_name(name))
            .unwrap_or_else(|| "attachment".to_string());
        let (stem, ext) = match name.rsplit_once('.') {
            Some((stem, ext)) if !stem.is_empty() && !ext.is_empty() => {
                (stem.to_string(), format!(".{ext}"))
            }
            _ => (name.clone(), String::new()),
        };
        let at = |file: &str| {
            if self.folder.is_empty() {
                DocId::new(file)
            } else {
                DocId::new(format!("{}/{file}", self.folder))
            }
        };
        let mut wanted = at(&name);
        let mut n = 0;
        while self.taken.contains(&wanted) {
            n += 1;
            wanted = at(&format!("{stem} {n}{ext}"));
        }
        let asset_entry = format!("{}:{name}", self.entry);
        let (doc, outcome) = match crate::common::resolve_binary_destination(
            &*self.host,
            self.request,
            wanted,
            &asset_entry,
            log,
        ) {
            Ok(found) => found,
            Err(e) if is_cancelled(&e) => return Err(e),
            Err(e) => {
                log.push(
                    notes::warning(
                        ATTACHMENT_NOT_PLACED,
                        vec![Arg::text("name", name.as_str()), notes::reason(&e)],
                    )
                    .about(asset_entry),
                );
                return Ok(None);
            }
        };
        self.taken.insert(doc.clone());
        let writes = matches!(
            outcome,
            fub_abi::transfer::ImportOutcome::Created | fub_abi::transfer::ImportOutcome::Replaced
        );
        let bytes = if writes && self.request.mode == fub_abi::transfer::ImportMode::Apply {
            match download(&*self.host, url, &asset_entry, log)? {
                Some(bytes) => bytes,
                None => return Ok(None),
            }
        } else {
            Vec::new()
        };
        write_asset(
            &mut *self.host,
            self.request,
            &doc,
            &bytes,
            outcome,
            &asset_entry,
            &mut self.report,
        )?;
        if matches!(
            self.report.documents.last().map(|d| &d.outcome),
            Some(fub_abi::transfer::ImportOutcome::Failed(_))
        ) {
            return Ok(None);
        }
        Ok(Some(doc))
    }
}

/// Il nome di un file che com'è non sta in un vault (una barra, troppo
/// lungo), con la sua estensione.
fn short_file_name(name: &str) -> Option<String> {
    match name.rsplit_once('.') {
        Some((stem, ext)) if (1..=10).contains(&ext.len()) && !ext.contains(['/', '\\', ' ']) => {
            let stem: String = title_file_stem(stem)?.chars().take(60).collect();
            crate::common::sanitize_component(&format!("{}.{ext}", stem.trim_end()))
        }
        _ => title_file_stem(name),
    }
}

/// I byte di un allegato, o `None` col perché nel rapporto. Nessun header:
/// l'URL firmato è la sua credenziale, e il token di Notion non va altrove.
/// Il rapporto lo nomina senza la query, che porta la firma.
fn download(
    net: &dyn HostNetwork,
    url: &str,
    entry: &str,
    log: &mut Vec<TransferNote>,
) -> Result<Option<Vec<u8>>, PluginError> {
    let shown = url.split('?').next().unwrap_or(url);
    let mut fail = |key: &str, mut args: Vec<Arg>| {
        args.push(Arg::text("url", shown));
        log.push(notes::warning(key, args).about(entry.to_string()));
    };
    let resp = match net.fetch(HttpRequest {
        url: url.to_string(),
        method: HttpMethod::Get,
        headers: Vec::new(),
        body: None,
    }) {
        Ok(resp) => resp,
        Err(e) if is_cancelled(&e) => return Err(e),
        Err(e) => {
            fail(DOWNLOAD_ERROR, vec![notes::reason(&e)]);
            return Ok(None);
        }
    };
    if !(200..300).contains(&resp.status) {
        let key = if matches!(resp.status, 400 | 403) {
            DOWNLOAD_EXPIRED
        } else {
            DOWNLOAD_STATUS
        };
        fail(key, vec![Arg::int("status", i64::from(resp.status))]);
        return Ok(None);
    }
    if let Some(expected) = resp
        .header("content-length")
        .and_then(|v| v.trim().parse::<usize>().ok())
    {
        if expected != resp.body.len() {
            fail(
                DOWNLOAD_INTERRUPTED,
                vec![
                    notes::count("received", resp.body.len()),
                    notes::count("expected", expected),
                ],
            );
            return Ok(None);
        }
    }
    if resp.body.len() as u64 > crate::common::MAX_ENTRY_BYTES {
        fail(
            DOWNLOAD_TOO_LARGE,
            vec![Arg::int(
                "limit",
                i64::try_from(crate::common::MAX_ENTRY_BYTES / (1024 * 1024)).unwrap_or(i64::MAX),
            )],
        );
        return Ok(None);
    }
    Ok(Some(resp.body))
}

/// Il link da `from` a `to`, relativo alla cartella di `from`: il gemello di
/// `relative_url` in `crates/fub-host/src/resources.rs`.
fn relative_url(from: &DocId, to: &DocId) -> String {
    let from_dir: Vec<&str> = match from.as_str().rsplit_once('/') {
        Some((dir, _)) => dir.split('/').collect(),
        None => Vec::new(),
    };
    let to_parts: Vec<&str> = to.as_str().split('/').collect();
    let mut common = 0;
    while common < from_dir.len()
        && common < to_parts.len().saturating_sub(1)
        && from_dir[common] == to_parts[common]
    {
        common += 1;
    }
    let mut out = "../".repeat(from_dir.len() - common);
    let rest = to_parts[common..]
        .iter()
        .map(|part| percent_encode_segment(part))
        .collect::<Vec<_>>()
        .join("/");
    out.push_str(&rest);
    out
}

pub(crate) fn percent_encode_segment(segment: &str) -> String {
    let mut out = String::new();
    for byte in segment.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => {
                out.push(byte as char)
            }
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

fn notion_plain(value: &serde_json::Value) -> String {
    value
        .as_array()
        .map(|a| {
            a.iter()
                .filter_map(|t| t.get("plain_text").and_then(|p| p.as_str()))
                .collect::<String>()
        })
        .unwrap_or_default()
}

/// Quanti blocchi si leggono in tutto per le righe di un database: oltre, le
/// righe che restano entrano con le sole proprietà e il rapporto lo dice.
const MAX_DATABASE_BLOCKS: usize = 100_000;
/// Righe di fila senza risposta, oltre le quali il guasto è di tutto l'import:
/// non è ancora stato scritto niente, e una fila di note vuote non serve.
const MAX_ROW_FAILURES: usize = 5;

/// Il contenuto delle righe di un database, una richiesta o più per riga.
#[derive(Default)]
struct RowContent {
    blocks: usize,
    failures: usize,
    left_out: usize,
}

impl RowContent {
    /// I blocchi della pagina di una riga; vuoti, col perché nel rapporto, se
    /// non si leggono.
    fn of(
        &mut self,
        net: &dyn HostNetwork,
        token: &str,
        row: &str,
        title: &str,
        log: &mut Vec<TransferNote>,
    ) -> Result<Vec<serde_json::Value>, PluginError> {
        if self.blocks >= MAX_DATABASE_BLOCKS {
            self.left_out += 1;
            return Ok(Vec::new());
        }
        let mut budget = 0usize;
        let read = fetch_tree(net, token, row, 0, &mut budget, log);
        self.blocks += budget;
        match read {
            Ok(blocks) => {
                self.failures = 0;
                Ok(blocks)
            }
            Err(e) if is_cancelled(&e) => Err(e),
            Err(e) => {
                self.failures += 1;
                if self.failures >= MAX_ROW_FAILURES {
                    return Err(e);
                }
                log.push(
                    notes::warning(
                        ROW_CONTENT_FAILED,
                        vec![Arg::text("title", title), notes::reason(&e)],
                    )
                    .about(row.to_string()),
                );
                Ok(Vec::new())
            }
        }
    }
}

/// Notion dà con la riga le prime 25 voci di una relazione: le altre si
/// chiedono una pagina alla volta.
fn whole_relations(
    net: &dyn HostNetwork,
    token: &str,
    row: &mut serde_json::Value,
    title: &str,
    log: &mut Vec<TransferNote>,
) -> Result<(), PluginError> {
    let Some(page) = row.get("id").and_then(|v| v.as_str()).map(str::to_string) else {
        return Ok(());
    };
    let props = row.get_mut("properties").and_then(|p| p.as_object_mut());
    for (name, prop) in props.into_iter().flatten() {
        let cut = prop.get("has_more").and_then(|v| v.as_bool()) == Some(true);
        let id = prop.get("id").and_then(|v| v.as_str()).map(str::to_string);
        let (true, true, Some(id)) = (cut, prop.get("relation").is_some(), id) else {
            continue;
        };
        match relation_items(net, token, &page, &id, log) {
            Ok(items) => prop["relation"] = serde_json::Value::Array(items),
            Err(e) if is_cancelled(&e) => return Err(e),
            Err(e) => log.push(
                notes::warning(
                    RELATION_CUT,
                    vec![
                        Arg::text("title", title),
                        Arg::text("property", name.as_str()),
                        notes::reason(&e),
                    ],
                )
                .about(page.clone()),
            ),
        }
    }
    Ok(())
}

fn relation_items(
    net: &dyn HostNetwork,
    token: &str,
    page: &str,
    property: &str,
    log: &mut Vec<TransferNote>,
) -> Result<Vec<serde_json::Value>, PluginError> {
    let mut items = Vec::new();
    let mut cursor: Option<String> = None;
    loop {
        // L'id di una proprietà arriva già scritto per un indirizzo.
        let mut url =
            format!("https://{NOTION_HOST}/v1/pages/{page}/properties/{property}?page_size=100");
        if let Some(c) = &cursor {
            url.push_str(&format!("&start_cursor={c}"));
        }
        let req = HttpRequest {
            url: url.clone(),
            method: HttpMethod::Get,
            headers: notion_headers(token),
            body: None,
        };
        let (_, v) = fetch_json(net, req, "notion", &url, log)?;
        let results = v.get("results").and_then(|r| r.as_array());
        items.extend(
            results
                .into_iter()
                .flatten()
                .filter_map(|item| item.get("relation").cloned()),
        );
        cursor = v
            .get("next_cursor")
            .and_then(|c| c.as_str())
            .filter(|c| !c.is_empty())
            .map(str::to_string);
        if cursor.is_none() || items.len() >= crate::common::MAX_ENTRIES {
            return Ok(items);
        }
    }
}

/// Le formule e i rollup di una riga, che restano valori.
fn formulas_kept(
    row: &serde_json::Value,
    title: &str,
    source: &ImportSource,
    log: &mut Vec<TransferNote>,
) {
    let props = row.get("properties").and_then(|p| p.as_object());
    for (name, prop) in props.into_iter().flatten() {
        let key = match prop.get("type").and_then(|t| t.as_str()) {
            Some("formula") => ROW_FORMULA_KEPT,
            Some("rollup") => ROW_ROLLUP_KEPT,
            _ => continue,
        };
        log.push(
            notes::info(
                key,
                vec![
                    Arg::text("title", title),
                    Arg::text("property", name.as_str()),
                ],
            )
            .about(source.name.clone()),
        );
    }
}

/// Ciò che le proprietà hanno da dire, una volta sola alla fine.
fn say_properties(
    properties: &PropertyReport,
    shown: &str,
    source: &ImportSource,
    report: &mut ImportReport,
) {
    for info in properties.info(shown) {
        let note = notes::note(NoteLevel::Info, info);
        report.log.push(note.about(source.name.clone()));
    }
    for warning in properties.warnings(shown) {
        let note = notes::note(NoteLevel::Warning, warning);
        report.log.push(note.about(source.name.clone()));
    }
}

impl NotionApiImport {
    #[allow(clippy::too_many_arguments)]
    fn import_database(
        &mut self,
        token: &str,
        db_id: &str,
        db_val: &serde_json::Value,
        source: &ImportSource,
        request: &ImportRequest,
        host: &mut dyn HostApi,
        report: &mut ImportReport,
    ) -> Result<ImportReport, PluginError> {
        let db_title = db_val
            .get("title")
            .map(notion_plain)
            .filter(|title| !title.is_empty());
        let db_title = db_title.as_deref();
        let db_note = match db_title {
            Some(title) => notes::info(DATABASE_FORMULAS, vec![Arg::text("title", title)]),
            None => notes::info(DATABASE_FORMULAS_UNTITLED, Vec::new()),
        };
        report.log.push(db_note.about(source.name.clone()));
        let mut properties = PropertyReport::default();
        let mut rows: Vec<NotionPage> = Vec::new();
        let mut content = RowContent::default();
        let mut count = 0usize;
        let mut cursor: Option<String> = None;
        'pages: loop {
            let url = format!("https://{NOTION_HOST}/v1/databases/{db_id}/query");
            let mut payload = serde_json::json!({"page_size": 100});
            if let Some(c) = &cursor {
                payload["start_cursor"] = serde_json::Value::String(c.clone());
            }
            let req = HttpRequest {
                url: url.clone(),
                method: HttpMethod::Post,
                headers: notion_headers(token),
                body: Some(serde_json::to_vec(&payload).unwrap_or_default()),
            };
            let (_, v) = fetch_json(host, req, "notion", &url, &mut report.log)?;
            let results = v
                .get("results")
                .and_then(|r| r.as_array())
                .cloned()
                .unwrap_or_default();
            for mut row in results {
                if count >= crate::common::MAX_DOCS_PER_IMPORT {
                    report.log.push(rows_left_out(source));
                    break 'pages;
                }
                let row_id = row
                    .get("id")
                    .and_then(|v| v.as_str())
                    .unwrap_or("?")
                    .to_string();
                let title = row
                    .get("properties")
                    .and_then(|p| {
                        p.as_object()?
                            .values()
                            .find_map(|prop| prop.get("title").map(notion_plain))
                    })
                    .filter(|title| !title.trim().is_empty())
                    .unwrap_or_else(|| row_id.chars().take(8).collect());
                formulas_kept(&row, &title, source, &mut report.log);
                whole_relations(host, token, &mut row, &title, &mut report.log)?;
                let blocks = content.of(host, token, &row_id, &title, &mut report.log)?;
                let page = NotionPage::new(row_id, title, row, blocks);
                if count + page.count() > crate::common::MAX_DOCS_PER_IMPORT {
                    report.log.push(rows_left_out(source));
                    break 'pages;
                }
                count += page.count();
                rows.push(page);
            }
            cursor = v
                .get("next_cursor")
                .and_then(|c| c.as_str())
                .map(str::to_string);
            if cursor.as_deref().is_none_or(|c| c.is_empty()) {
                break;
            }
        }
        if content.left_out > 0 {
            report.log.push(
                notes::warning(
                    ROWS_WITHOUT_CONTENT,
                    vec![
                        notes::count("limit", MAX_DATABASE_BLOCKS),
                        notes::count("count", content.left_out),
                    ],
                )
                .about(source.name.clone()),
            );
        }
        write_pages(rows, source, request, host, &mut properties, report)?;
        say_properties(&properties, db_title.unwrap_or("Database"), source, report);
        Ok(std::mem::replace(report, ImportReport::new(request.mode)))
    }
}

#[cfg(test)]
mod tests;
