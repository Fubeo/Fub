//! L'import di una base Airtable: una nota per record, con i campi nel front
//! matter.
//!
//! I record di tutte le tabelle si leggono prima di scrivere la prima nota,
//! così un campo che collega altri record diventa il link alla loro nota. La
//! forma di ogni campo viene dal suo valore, e dallo schema della base (se il
//! token lo può leggere) il campo principale, che dà il titolo, e i tipi che
//! il valore da solo non dice.

use std::collections::{HashMap, HashSet};

use fub_abi::model::DocId;
use fub_abi::net::{HttpHeader, HttpMethod, HttpRequest};
use fub_abi::text::Arg;
use fub_abi::traits::HostApi;
use fub_abi::transfer::{
    ImportOutcome, ImportProvider, ImportReport, ImportRequest, ImportSource, TransferNote,
};
use fub_abi::PluginError;
use serde_json::{Map, Value};

use crate::common::{
    is_cancelled, resolve_destination, title_file_stem, write_doc, yaml_key, yaml_scalar,
    yaml_text, MAX_DOCS_PER_IMPORT,
};
use crate::connectors::{
    auth_token, fetch_json, import_links, own_name, percent_encode_segment, rows_left_out,
    ConnectorSecrets, Downloads, NoSecrets, AIRTABLE,
};
use crate::notes;
use crate::notion;
use crate::notion_api_properties::own_key;
use crate::notion_dates::{api_value, NotionDate};
use crate::source_errors::{self as errors, bad};

/// Le formule e i rollup di Airtable restano valori calcolati, le relazioni restano link.
const FORMULAS_KEPT: &str = "transfer.connector.airtable_formulas_kept";
/// Una tabella Airtable che non si legge: `{table}` è il nome, `{reason}` il perché.
const TABLE_FAILED: &str = "transfer.connector.airtable_table_failed";
/// Lo schema della base non si legge; il perché è la riga dopo.
const NO_SCHEMA: &str = "transfer.connector.airtable_no_schema";
/// `{count}` collegamenti a record che questo import non ha portato.
const RECORDS_ELSEWHERE: &str = "transfer.connector.airtable_records_elsewhere";

/// Le frasi del rapporto di questo importatore (chiave, italiano, inglese).
pub(crate) const PHRASES: &[crate::notes::Phrase] = &[
    (
        FORMULAS_KEPT,
        "Formule e rollup restano come valori calcolati; le relazioni restano come link [[nome]]",
        "formulas/rollups kept as computed values; relations kept as [[name]] links",
    ),
    (
        TABLE_FAILED,
        "La tabella «{table}» non è stata letta",
        "table `{table}` could not be read",
    ),
    (
        NO_SCHEMA,
        "Non si è letto com'è fatta la base: il titolo di ogni nota viene dal campo «Name» o «Title», se c'è. Con il permesso schema.bases:read sul token viene dal campo principale",
        "the base structure could not be read: each note takes its title from the `Name` or `Title` field, if there is one. With the schema.bases:read permission on the token it comes from the primary field",
    ),
    (
        RECORDS_ELSEWHERE,
        "{count} collegamenti portano a record che non sono in questo import: resta il loro id",
        "{count} links point to records that are not in this import: their id stays",
    ),
];

const AIRTABLE_HOST: &str = "api.airtable.com";

/// Le chiavi che l'import scrive da sé nel front matter di un record.
const OWN_KEYS: &[&str] = &[
    "title",
    "source_id",
    "table",
    "source_file",
    "source_payload_json",
];

pub struct AirtableApiImport {
    pub(crate) secrets: std::sync::Arc<dyn ConnectorSecrets>,
}

impl Default for AirtableApiImport {
    fn default() -> Self {
        Self {
            secrets: std::sync::Arc::new(NoSecrets),
        }
    }
}

impl AirtableApiImport {
    pub fn boxed() -> Box<dyn ImportProvider> {
        Box::new(AirtableApiImport::default())
    }

    /// The connector reading the tokens saved on this machine.
    pub fn with_secrets(secrets: std::sync::Arc<dyn ConnectorSecrets>) -> Box<dyn ImportProvider> {
        Box::new(AirtableApiImport { secrets })
    }

    fn base_and_table(request: &ImportRequest) -> Result<(String, Vec<String>), PluginError> {
        let base = request
            .options
            .get("base_id")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .ok_or_else(|| bad(errors::AIRTABLE_NO_BASE, Vec::new()))?;
        let tables = request
            .options
            .get("tables")
            .and_then(|v| v.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|t| t.as_str())
                    .map(str::to_string)
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default();
        Ok((base, tables))
    }
}

/// Una tabella da leggere, con ciò che lo schema ne dice.
struct Table {
    name: String,
    /// Il campo principale, che dà il nome al record.
    primary: Option<String>,
    /// Il tipo di ogni campo, per nome.
    types: HashMap<String, String>,
}

/// Un record letto, prima di avere un posto nel vault.
struct Record {
    id: String,
    title: String,
    table: usize,
    payload: Value,
}

fn get(token: &str, url: &str) -> HttpRequest {
    HttpRequest {
        url: url.to_string(),
        method: HttpMethod::Get,
        headers: vec![HttpHeader::new("Authorization", format!("Bearer {token}"))],
        body: None,
    }
}

/// Le tabelle dello schema, con l'id di ciascuna.
fn schema_tables(schema: &Value) -> Vec<(String, Table)> {
    let text = |v: &Value, key: &str| v.get(key).and_then(Value::as_str).map(str::to_string);
    let list = |v: &Value, key: &str| {
        v.get(key)
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default()
    };
    list(schema, "tables")
        .iter()
        .filter_map(|table| {
            let fields = list(table, "fields");
            let primary = text(table, "primaryFieldId");
            Some((
                text(table, "id").unwrap_or_default(),
                Table {
                    name: text(table, "name")?,
                    primary: fields
                        .iter()
                        .find(|f| primary.is_some() && text(f, "id") == primary)
                        .and_then(|f| text(f, "name")),
                    types: fields
                        .iter()
                        .filter_map(|f| Some((text(f, "name")?, text(f, "type")?)))
                        .collect(),
                },
            ))
        })
        .collect()
}

impl ImportProvider for AirtableApiImport {
    fn can_handle(&self, source: &ImportSource) -> bool {
        source.name.starts_with("airtable://")
    }

    fn import(
        &mut self,
        source: &ImportSource,
        request: &ImportRequest,
        host: &mut dyn HostApi,
    ) -> Result<ImportReport, PluginError> {
        let token = auth_token(request, AIRTABLE, self.secrets.as_ref())?;
        let (base, wanted) = Self::base_and_table(request)?;
        let mut report = ImportReport::new(request.mode);
        let tables = tables(&token, &base, wanted, source, host, &mut report.log)?;
        if tables.is_empty() {
            return Err(bad(errors::AIRTABLE_NO_TABLES, Vec::new()));
        }
        report
            .log
            .push(notes::info(FORMULAS_KEPT, Vec::new()).about(source.name.clone()));
        let records = read_records(&token, &base, &tables, source, host, &mut report.log)?;
        write_records(records, &tables, source, request, host, &mut report)?;
        Ok(report)
    }
}

/// Le tabelle da leggere: quelle chieste per nome (o per id), o tutte. Quando
/// chi importa le ha nominate lo schema è un di più, e un token che non lo
/// può leggere non ferma l'import.
fn tables(
    token: &str,
    base: &str,
    wanted: Vec<String>,
    source: &ImportSource,
    host: &dyn HostApi,
    log: &mut Vec<TransferNote>,
) -> Result<Vec<Table>, PluginError> {
    let url = format!(
        "https://{AIRTABLE_HOST}/v0/meta/bases/{}/tables",
        percent_encode_segment(base)
    );
    let mut known = match fetch_json(host, get(token, &url), "airtable", &url, log) {
        Ok((_, schema)) => schema_tables(&schema),
        Err(e) if wanted.is_empty() || is_cancelled(&e) => return Err(e),
        Err(e) => {
            log.push(notes::warning(NO_SCHEMA, Vec::new()).about(source.name.clone()));
            log.push(notes::failed(&e).about(source.name.clone()));
            Vec::new()
        }
    };
    if wanted.is_empty() {
        return Ok(known.into_iter().map(|(_, table)| table).collect());
    }
    Ok(wanted
        .into_iter()
        .map(|asked| {
            match known
                .iter()
                .position(|(id, table)| *id == asked || table.name == asked)
            {
                Some(at) => known.swap_remove(at).1,
                None => Table {
                    name: asked,
                    primary: None,
                    types: HashMap::new(),
                },
            }
        })
        .collect())
}

fn read_records(
    token: &str,
    base: &str,
    tables: &[Table],
    source: &ImportSource,
    host: &dyn HostApi,
    log: &mut Vec<TransferNote>,
) -> Result<Vec<Record>, PluginError> {
    let mut out = Vec::new();
    for (index, table) in tables.iter().enumerate() {
        let mut offset: Option<String> = None;
        loop {
            let mut url = format!(
                "https://{AIRTABLE_HOST}/v0/{}/{}?pageSize=100",
                percent_encode_segment(base),
                percent_encode_segment(&table.name),
            );
            if let Some(o) = &offset {
                url.push_str(&format!("&offset={}", percent_encode_segment(o)));
            }
            let mut page = match fetch_json(host, get(token, &url), "airtable", &url, log) {
                Ok((_, page)) => page,
                Err(e) if is_cancelled(&e) => return Err(e),
                Err(e) => {
                    log.push(
                        notes::warning(TABLE_FAILED, vec![Arg::text("table", table.name.as_str())])
                            .about(source.name.clone()),
                    );
                    log.push(notes::failed(&e).about(source.name.clone()));
                    break;
                }
            };
            let records = match page.get_mut("records").map(Value::take) {
                Some(Value::Array(records)) => records,
                _ => Vec::new(),
            };
            for payload in records {
                if out.len() >= MAX_DOCS_PER_IMPORT {
                    log.push(rows_left_out(source));
                    return Ok(out);
                }
                let id = payload
                    .get("id")
                    .and_then(Value::as_str)
                    .unwrap_or("?")
                    .to_string();
                let title =
                    record_title(&payload, table).unwrap_or_else(|| id.chars().take(8).collect());
                out.push(Record {
                    id,
                    title,
                    table: index,
                    payload,
                });
            }
            offset = page
                .get("offset")
                .and_then(Value::as_str)
                .map(str::to_string);
            if offset.is_none() {
                break;
            }
        }
    }
    Ok(out)
}

/// Il titolo di un record: il campo principale, o senza schema `Name`.
fn record_title(payload: &Value, table: &Table) -> Option<String> {
    let fields = payload.get("fields")?;
    let value = match &table.primary {
        Some(primary) => fields.get(primary)?,
        None => ["Name", "name", "Title"]
            .iter()
            .find_map(|key| fields.get(key))?,
    };
    let kind = table
        .primary
        .as_ref()
        .and_then(|primary| table.types.get(primary));
    let text = match shape(value, kind.map(String::as_str)) {
        Shaped::Text(text) | Shaped::Plain(text) => text,
        _ => return None,
    };
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    (!text.is_empty()).then_some(text)
}

fn write_records(
    records: Vec<Record>,
    tables: &[Table],
    source: &ImportSource,
    request: &ImportRequest,
    host: &mut dyn HostApi,
    report: &mut ImportReport,
) -> Result<(), PluginError> {
    let mut names = HashSet::new();
    let mut placed: Vec<(DocId, ImportOutcome)> = Vec::with_capacity(records.len());
    for record in &records {
        let stem = title_file_stem(&record.title).unwrap_or_else(|| "record".to_string());
        let table =
            title_file_stem(&tables[record.table].name).unwrap_or_else(|| "table".to_string());
        let whole = format!("{table}-{stem}");
        let whole = title_file_stem(&whole).unwrap_or(whole);
        let name = own_name(whole, &mut names);
        let wanted = request.destination(&format!("{name}.md"));
        placed.push(resolve_destination(
            host,
            request,
            wanted,
            &source.name,
            &mut report.log,
        ));
    }
    let named: Vec<(&DocId, &str)> = records
        .iter()
        .zip(&placed)
        .map(|(record, (doc, _))| (doc, record.title.as_str()))
        .collect();
    let links: HashMap<String, String> = records
        .iter()
        .map(|record| record.id.clone())
        .zip(import_links(&named, host))
        .collect();
    let folder = notion::Conventions::of(host).attachments;
    let mut taken = HashSet::new();
    let mut elsewhere = 0usize;
    for (record, (doc, outcome)) in records.into_iter().zip(placed) {
        let table = &tables[record.table];
        let first = report.documents.len();
        let mut front = format!(
            "---\ntitle: {}\nsource_id: {}\ntable: {}\nsource_file: {}\nsource_payload_json: {}\n",
            yaml_scalar(&record.title),
            yaml_scalar(&record.id),
            yaml_scalar(&table.name),
            yaml_scalar(&source.name),
            yaml_scalar(&record.payload.to_string()),
        );
        let mut downloads = Downloads {
            host: &mut *host,
            request,
            note: doc.clone(),
            folder: fub_abi::rules::folders::for_note(&folder, doc.as_str()),
            entry: format!("{}#{}", source.name, record.id),
            taken: &mut taken,
            report: ImportReport::new(request.mode),
        };
        if let Some(fields) = record.payload.get("fields").and_then(Value::as_object) {
            let mut writer = Fields {
                table,
                links: &links,
                downloads: &mut downloads,
                log: &mut report.log,
                elsewhere: &mut elsewhere,
            };
            writer.write(fields, &mut front)?;
        }
        let files = downloads.report;
        report.documents.extend(files.documents);
        report.log.extend(files.log);
        front.push_str("---\n\n");
        write_doc(host, request, &doc, &front, outcome, &source.name, report)?;
        report.documents[first..].rotate_right(1);
    }
    if elsewhere > 0 {
        report.log.push(
            notes::warning(RECORDS_ELSEWHERE, vec![notes::count("count", elsewhere)])
                .about(source.name.clone()),
        );
    }
    Ok(())
}

/// Chi scrive i campi di un record nel front matter.
struct Fields<'a, 'h> {
    table: &'a Table,
    /// La nota di ogni record dell'import, per id, come link.
    links: &'a HashMap<String, String>,
    downloads: &'a mut Downloads<'h>,
    log: &'a mut Vec<TransferNote>,
    elsewhere: &'a mut usize,
}

impl Fields<'_, '_> {
    fn write(&mut self, fields: &Map<String, Value>, out: &mut String) -> Result<(), PluginError> {
        let names: Vec<String> = fields.keys().cloned().collect();
        for (name, value) in fields {
            let kind = self.table.types.get(name).map(String::as_str);
            let key = yaml_key(&own_key(name, &names, OWN_KEYS));
            match shape(value, kind) {
                Shaped::List(items) if items.is_empty() => out.push_str(&format!("{key}: []\n")),
                Shaped::List(items) => {
                    out.push_str(&format!("{key}:\n"));
                    for item in items {
                        out.push_str(&format!("  - {}\n", self.scalar(item)?));
                    }
                }
                one => out.push_str(&format!("{key}: {}\n", self.scalar(one)?)),
            }
        }
        Ok(())
    }

    fn scalar(&mut self, shaped: Shaped<'_>) -> Result<String, PluginError> {
        Ok(match shaped {
            Shaped::Text(text) => yaml_text(&text),
            Shaped::Plain(text) => text,
            Shaped::Record(id) => match self.links.get(id) {
                Some(link) => yaml_text(link),
                None => {
                    *self.elsewhere += 1;
                    yaml_text(id)
                }
            },
            Shaped::File { url, name } => {
                match self.downloads.place_property(url, name, self.log)? {
                    Some(link) => yaml_text(&link),
                    None => yaml_text(&format!("[{}]({url})", notion::escape(name))),
                }
            }
            Shaped::List(items) => {
                // Una lista dentro una lista: Airtable non ne dà, e il testo la tiene.
                let mut inner = Vec::new();
                for item in items {
                    inner.push(self.scalar(item)?);
                }
                yaml_text(&inner.join(", "))
            }
        })
    }
}

/// Il valore di un campo nella forma che Fub legge.
enum Shaped<'a> {
    Text(String),
    /// Un numero, una casella o una data: si scrive senza virgolette.
    Plain(String),
    /// Un record collegato, per id.
    Record(&'a str),
    File {
        url: &'a str,
        name: &'a str,
    },
    List(Vec<Shaped<'a>>),
}

/// La forma di un valore. `kind` è il tipo del campo secondo lo schema: serve
/// per le date, che sono testi come gli altri, e per non prendere per un
/// record l'opzione di una selezione.
fn shape<'a>(value: &'a Value, kind: Option<&str>) -> Shaped<'a> {
    match value {
        Value::Null => Shaped::Text(String::new()),
        Value::Bool(_) | Value::Number(_) => Shaped::Plain(value.to_string()),
        Value::String(text) => {
            if !matches!(kind, Some("multipleSelects" | "singleSelect")) && is_record_id(text) {
                return Shaped::Record(text);
            }
            if matches!(
                kind,
                Some("date" | "dateTime" | "createdTime" | "lastModifiedTime")
            ) {
                if let Some(NotionDate::Single(date)) = api_value(text, None, None) {
                    return Shaped::Plain(date);
                }
            }
            Shaped::Text(text.clone())
        }
        Value::Array(items) => Shaped::List(items.iter().map(|item| shape(item, kind)).collect()),
        Value::Object(object) => object_shape(object, value),
    }
}

/// Gli oggetti che Airtable dà: un allegato, una persona, un pulsante, un
/// codice a barre, un testo dell'AI, il risultato di una formula che non è un
/// numero. Un altro resta il suo JSON.
fn object_shape<'a>(object: &'a Map<String, Value>, value: &'a Value) -> Shaped<'a> {
    let text = |key: &str| {
        object
            .get(key)
            .and_then(Value::as_str)
            .filter(|text| !text.trim().is_empty())
    };
    if let (Some(url), Some(name)) = (text("url"), text("filename")) {
        return Shaped::File { url, name };
    }
    let person = object.contains_key("email") || text("id").is_some_and(|id| id.starts_with("usr"));
    let known = if person {
        text("name").or_else(|| text("email"))
    } else if object.contains_key("label") {
        text("url").or_else(|| text("label"))
    } else if object.contains_key("state") {
        // Un testo dell'AI non ancora fatto è vuoto.
        Some(object.get("value").and_then(Value::as_str).unwrap_or(""))
    } else {
        ["text", "specialValue", "error"]
            .iter()
            .find_map(|key| text(key))
    };
    Shaped::Text(known.map_or_else(|| value.to_string(), str::to_string))
}

/// `rec` e quattordici lettere o cifre: l'id di un record.
fn is_record_id(text: &str) -> bool {
    text.len() == 17
        && text
            .strip_prefix("rec")
            .is_some_and(|rest| rest.bytes().all(|b| b.is_ascii_alphanumeric()))
}
