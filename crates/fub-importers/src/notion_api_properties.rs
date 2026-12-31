//! Le proprietà di una riga di database che arriva dall'API di Notion.
//!
//! Ogni proprietà diventa una riga `chiave: valore` del front matter, nella
//! forma più vicina fra i tipi che la Base legge già:
//!
//! - le date seguono la regola dell'export ZIP ([`crate::notion_dates`]):
//!   diventano date ISO, e un intervallo dà due proprietà, l'inizio nella
//!   proprietà e la fine in `«proprietà» fine`. Sono date le proprietà Date,
//!   le formule e i rollup che danno una data, `created_time` e
//!   `last_edited_time`. Una data che non si legge resta testo, intera, e il
//!   rapporto lo dice col conto;
//! - numeri e caselle si scrivono nudi, come lo ZIP (`3`, `true`); i testi
//!   con la regola dello ZIP ([`crate::common::yaml_text`]);
//! - Stato e Selezione sono il nome dell'opzione;
//! - Persone è la lista dei nomi (l'email solo se il nome manca), «Creato da»
//!   e «Modificato da» il nome solo;
//! - File è la lista dei link: un file caricato su Notion entra fra gli
//!   allegati (`[[percorso]]`), uno esterno resta `[nome](url)`;
//! - Selezione multipla è la lista delle opzioni;
//! - una Relazione è la lista dei link alle note importate insieme; la pagina
//!   che non è fra queste resta il suo indirizzo su Notion;
//! - una proprietà che si chiama come una chiave dell'import (`title`,
//!   `source_id`…) prende un numero: due chiavi uguali renderebbero illeggibile
//!   tutto il front matter;
//! - un rollup numero è un numero, un rollup lista è la lista dei suoi valori,
//!   ognuno reso come la proprietà singola.
//!
//! Una forma che Fub non sa leggere resta il JSON di Notion, come testo, e il
//! rapporto la conta per proprietà, senza riportarne il valore: può portare
//! nomi ed email delle persone.

use std::collections::{BTreeMap, HashMap, HashSet};

use fub_abi::rules::path::resolution_key;
use fub_abi::text::{Arg, Message};
use fub_abi::PluginError;
use serde_json::{Map, Value};

use crate::common::{yaml_key, yaml_text};
use crate::notes;
use crate::notion::{plain_id, PageRef};
use crate::notion_dates::{api_value, claim_end_key, NotionDate};

/// Le chiavi che l'import scrive da sé nel front matter di una nota.
const OWN_KEYS: &[&str] = &[
    "title",
    "source_id",
    "source_file",
    "source_payload_json",
    "source_blocks_json",
];

/// La chiave di una proprietà, che non ripete quelle dell'import né, col
/// numero che prende, un'altra proprietà.
pub(crate) fn own_key(name: &str, names: &[String], own: &[&str]) -> String {
    let taken = |key: &str| own.contains(&key) || names.iter().any(|n| n == key);
    if !own.contains(&name) {
        return name.to_owned();
    }
    let mut n = 2;
    while taken(&format!("{name} {n}")) {
        n += 1;
    }
    format!("{name} {n}")
}

/// Scarica il file di un indirizzo, col suo nome, e dà il link da scrivere;
/// `None` se non si scarica.
pub(crate) type PlaceFile<'a> = dyn FnMut(&str, &str) -> Result<Option<String>, PluginError> + 'a;

/// Mette al loro posto i valori che nominano altro: un file caricato su Notion
/// diventa ciò che `place` ne dice, una relazione i link alle note dell'import.
/// Le voci sostituite diventano testi, che [`front_matter_lines`] scrive.
pub(crate) fn link_values(
    props: &mut Map<String, Value>,
    pages: &HashMap<String, PageRef>,
    place: &mut PlaceFile<'_>,
) -> Result<(), PluginError> {
    for prop in props.values_mut() {
        if let Some(files) = prop.get_mut("files").and_then(Value::as_array_mut) {
            for file in files {
                let Some(url) = file.pointer("/file/url").and_then(Value::as_str) else {
                    continue;
                };
                let name = file.get("name").and_then(Value::as_str).unwrap_or("");
                if let Some(text) = place(url, name)? {
                    *file = Value::String(text);
                }
            }
        }
        link_relation(prop, pages);
        if let Some(items) = prop
            .pointer_mut("/rollup/array")
            .and_then(Value::as_array_mut)
        {
            items.iter_mut().for_each(|item| link_relation(item, pages));
        }
    }
    Ok(())
}

fn link_relation(prop: &mut Value, pages: &HashMap<String, PageRef>) {
    let targets = prop.get_mut("relation").and_then(Value::as_array_mut);
    for target in targets.into_iter().flatten() {
        let id = target.get("id").and_then(Value::as_str).map(plain_id);
        if let Some(page) = id.and_then(|id| pages.get(&id)) {
            *target = Value::String(page.link.clone());
        }
    }
}

/// Ciò che le proprietà di un database hanno da dire nel rapporto, raccolto
/// riga per riga e detto una volta sola alla fine.
#[derive(Default)]
pub(crate) struct PropertyReport {
    /// La proprietà con almeno un intervallo → la proprietà della fine.
    ranges: BTreeMap<String, String>,
    /// La proprietà con date che non si leggono → quante, su quante date, e
    /// la prima.
    unread: BTreeMap<String, (usize, String)>,
    totals: BTreeMap<String, usize>,
    /// La proprietà con valori di una forma sconosciuta → quanti, e la forma.
    unknown: BTreeMap<String, (usize, String)>,
}

impl PropertyReport {
    /// Le righe informative: dove va la fine degli intervalli.
    pub(crate) fn info(&self, database: &str) -> Vec<Message> {
        self.ranges
            .iter()
            .map(|(key, end)| {
                notes::message(
                    notes::NOTION_PROPERTY_DATE_RANGES,
                    vec![
                        Arg::text("database", database),
                        Arg::text("key", key.as_str()),
                        Arg::text("end", end.as_str()),
                    ],
                )
            })
            .collect()
    }

    /// Gli avvisi: le date che sono rimaste testo, col conto e la prima, e i
    /// valori rimasti JSON, col conto e la forma (mai il valore).
    pub(crate) fn warnings(&self, database: &str) -> Vec<Message> {
        let dates = self.unread.iter().map(|(key, (count, example))| {
            let total = self.totals.get(key).copied().unwrap_or(*count);
            notes::message(
                notes::NOTION_PROPERTY_DATES_UNREAD,
                vec![
                    Arg::text("database", database),
                    Arg::text("key", key.as_str()),
                    notes::count("count", *count),
                    notes::count("total", total),
                    Arg::text("example", example.as_str()),
                ],
            )
        });
        let unknown = self.unknown.iter().map(|(key, (count, shape))| {
            notes::message(
                notes::NOTION_PROPERTY_UNKNOWN_SHAPE,
                vec![
                    Arg::text("database", database),
                    Arg::text("key", key.as_str()),
                    Arg::text("shape", shape.as_str()),
                    notes::count("count", *count),
                ],
            )
        });
        dates.chain(unknown).collect()
    }

    fn count_date(&mut self, key: &str) {
        *self.totals.entry(key.to_owned()).or_default() += 1;
    }

    fn count_unread(&mut self, key: &str, text: &str) {
        let unread = self
            .unread
            .entry(key.to_owned())
            .or_insert_with(|| (0, text.chars().take(60).collect()));
        unread.0 += 1;
    }
}

/// Le righe `chiave: valore` del front matter per le proprietà di una riga.
pub(crate) fn front_matter_lines(
    props: &Map<String, Value>,
    report: &mut PropertyReport,
) -> String {
    let names: Vec<String> = props.keys().cloned().collect();
    let mut seen: HashSet<String> = names.iter().map(|name| resolution_key(name)).collect();
    seen.extend(OWN_KEYS.iter().map(|key| resolution_key(key)));
    let mut out = String::new();
    for (name, prop) in props {
        // Il titolo che si chiama `title` è già scritto.
        if name == "title" && prop.get("type").and_then(Value::as_str) == Some("title") {
            continue;
        }
        let key = &own_key(name, &names, OWN_KEYS);
        match shape(prop) {
            Shaped::Date(date) => {
                report.count_date(key);
                match api_value(date.start, date.end, date.time_zone) {
                    Some(NotionDate::Single(value)) => push_line(&mut out, key, &value),
                    Some(NotionDate::Range(start, end)) => {
                        // Come lo ZIP: l'inizio nella proprietà, la fine
                        // accanto, come le legge la linea del tempo della Base.
                        let end_name = claim_end_key(&names, key, &mut seen);
                        push_line(&mut out, key, &start);
                        push_line(&mut out, &end_name, &end);
                        report.ranges.entry(key.clone()).or_insert(end_name);
                    }
                    None => {
                        let text = date.text();
                        report.count_unread(key, &text);
                        push_line(&mut out, key, &yaml_text(&text));
                    }
                }
            }
            Shaped::List(items) => {
                if items.is_empty() {
                    push_line(&mut out, key, "[]");
                    continue;
                }
                out.push_str(&format!("{}:\n", yaml_key(key)));
                for item in items {
                    let value = item_value(item, key, report);
                    out.push_str(&format!("  - {value}\n"));
                }
            }
            Shaped::Unknown(label) => {
                let unknown = report
                    .unknown
                    .entry(key.clone())
                    .or_insert_with(|| (0, label));
                unknown.0 += 1;
                let raw = prop_value(prop).map(Value::to_string).unwrap_or_default();
                push_line(&mut out, key, &yaml_text(&raw));
            }
            scalar => {
                let value = item_value(scalar, key, report);
                push_line(&mut out, key, &value);
            }
        }
    }
    out
}

/// Il valore YAML di una forma che sta su una riga: una proprietà sola o una
/// voce di una lista. Una data di una lista non ha dove mettere la fine: un
/// intervallo resta su una riga nella forma ISO `inizio/fine`.
fn item_value(shaped: Shaped<'_>, key: &str, report: &mut PropertyReport) -> String {
    match shaped {
        Shaped::Empty => yaml_text(""),
        Shaped::Text(text) => yaml_text(&text),
        Shaped::Number(number) => number,
        Shaped::Bool(flag) => flag.to_string(),
        Shaped::Date(date) => {
            report.count_date(key);
            match api_value(date.start, date.end, date.time_zone) {
                Some(NotionDate::Single(value)) => value,
                Some(NotionDate::Range(start, end)) => format!("{start}/{end}"),
                None => {
                    let text = date.text();
                    report.count_unread(key, &text);
                    yaml_text(&text)
                }
            }
        }
        // Le liste si appiattiscono in `shape`, e una forma sconosciuta rende
        // sconosciuta tutta la proprietà: qui non arrivano.
        Shaped::List(_) | Shaped::Unknown(_) => yaml_text(""),
    }
}

fn push_line(out: &mut String, key: &str, value: &str) {
    out.push_str(&format!("{}: {value}\n", yaml_key(key)));
}

/// Il valore di una proprietà nella forma che Fub legge.
enum Shaped<'a> {
    /// Un valore che Notion ha vuoto (`null`).
    Empty,
    Text(String),
    /// Il numero come lo scrive il JSON: `3`, `2.5`.
    Number(String),
    Bool(bool),
    Date(ApiDate<'a>),
    /// Voci su una riga ciascuna, mai liste o forme sconosciute.
    List(Vec<Shaped<'a>>),
    /// Una forma che Fub non sa leggere, col nome che il rapporto le dà.
    Unknown(String),
}

/// Una data come la dà l'API: l'oggetto `{start, end, time_zone}`, o il solo
/// istante di `created_time` e `last_edited_time`.
struct ApiDate<'a> {
    start: &'a str,
    end: Option<&'a str>,
    time_zone: Option<&'a str>,
}

impl ApiDate<'_> {
    /// Il valore come testo, quando non si legge: niente si perde.
    fn text(&self) -> String {
        let mut text = self.start.to_string();
        if let Some(end) = self.end {
            text.push_str(&format!(" → {end}"));
        }
        if let Some(zone) = self.time_zone {
            text.push_str(&format!(" ({zone})"));
        }
        text
    }
}

/// Il valore di una proprietà: il campo che porta il nome del suo tipo.
fn prop_value(prop: &Value) -> Option<&Value> {
    prop.get(prop.get("type")?.as_str()?)
}

/// La forma di una proprietà, o di una voce di un rollup lista: un oggetto
/// `{type, <type>: valore}`.
fn shape(prop: &Value) -> Shaped<'_> {
    let Some(typ) = prop.get("type").and_then(Value::as_str) else {
        return Shaped::Unknown("?".into());
    };
    let Some(inner) = prop.get(typ) else {
        return Shaped::Unknown(typ.into());
    };
    if inner.is_null() {
        return Shaped::Empty;
    }
    let unknown = || Shaped::Unknown(typ.into());
    match typ {
        "title" | "rich_text" => inner
            .as_array()
            .map_or_else(unknown, |items| Shaped::Text(plain_text(items))),
        "number" => number(inner).unwrap_or_else(unknown),
        "checkbox" => inner.as_bool().map_or_else(unknown, Shaped::Bool),
        "select" | "status" => inner
            .get("name")
            .and_then(Value::as_str)
            .map_or_else(unknown, |name| Shaped::Text(name.to_owned())),
        "multi_select" => inner.as_array().map_or_else(unknown, |options| {
            Shaped::List(
                options
                    .iter()
                    .filter_map(|o| o.get("name").and_then(Value::as_str))
                    .map(|name| Shaped::Text(name.to_owned()))
                    .collect(),
            )
        }),
        "url" | "email" | "phone_number" => inner
            .as_str()
            .map_or_else(unknown, |text| Shaped::Text(text.to_owned())),
        "date" => date(inner).unwrap_or_else(unknown),
        "created_time" | "last_edited_time" => inner.as_str().map_or_else(unknown, |start| {
            Shaped::Date(ApiDate {
                start,
                end: None,
                time_zone: None,
            })
        }),
        "people" => inner
            .as_array()
            .and_then(|users| users.iter().map(person).collect::<Option<Vec<_>>>())
            .map_or_else(unknown, Shaped::List),
        "created_by" | "last_edited_by" => person(inner).unwrap_or_else(unknown),
        "files" => inner
            .as_array()
            .and_then(|files| files.iter().map(file_link).collect::<Option<Vec<_>>>())
            .map_or_else(unknown, Shaped::List),
        "unique_id" => unique_id(inner).unwrap_or_else(unknown),
        "formula" | "rollup" => computed(typ, inner),
        "relation" => inner
            .as_array()
            .and_then(|pages| pages.iter().map(related).collect::<Option<Vec<_>>>())
            .map_or_else(unknown, Shaped::List),
        _ => unknown(),
    }
}

/// Il valore di una formula o di un rollup: `{type, <type>: valore}`.
fn computed<'a>(typ: &str, inner: &'a Value) -> Shaped<'a> {
    let Some(kind) = inner.get("type").and_then(Value::as_str) else {
        return Shaped::Unknown(typ.into());
    };
    let unknown = || Shaped::Unknown(format!("{typ} {kind}"));
    let Some(value) = inner.get(kind) else {
        return unknown();
    };
    if value.is_null() {
        return Shaped::Empty;
    }
    match (typ, kind) {
        ("formula", "string") => value
            .as_str()
            .map_or_else(unknown, |text| Shaped::Text(text.to_owned())),
        ("formula", "boolean") => value.as_bool().map_or_else(unknown, Shaped::Bool),
        (_, "number") => number(value).unwrap_or_else(unknown),
        (_, "date") => date(value).unwrap_or_else(unknown),
        ("rollup", "array") => value
            .as_array()
            .map(Vec::as_slice)
            .map_or_else(unknown, rollup_list),
        _ => unknown(),
    }
}

/// Le voci di un rollup lista, appiattite: una voce che è a sua volta una
/// lista (le persone di una riga) dà le sue voci, una vuota non dà niente.
/// Basta una voce sconosciuta e tutto il rollup resta JSON.
fn rollup_list(items: &[Value]) -> Shaped<'_> {
    let mut out = Vec::new();
    for item in items {
        match shape(item) {
            Shaped::Empty => {}
            Shaped::List(inner) => out.extend(inner),
            Shaped::Unknown(label) => return Shaped::Unknown(format!("rollup array of {label}")),
            other => out.push(other),
        }
    }
    Shaped::List(out)
}

fn number(value: &Value) -> Option<Shaped<'_>> {
    value.as_number().map(|n| Shaped::Number(n.to_string()))
}

/// La data di un oggetto `{start, end, time_zone}`.
fn date(object: &Value) -> Option<Shaped<'_>> {
    let text = |field: &str| object.get(field).and_then(Value::as_str);
    Some(Shaped::Date(ApiDate {
        start: text("start")?,
        end: text("end"),
        time_zone: text("time_zone"),
    }))
}

/// Il nome di una persona, o la sua email se il nome manca. Un utente di cui
/// l'API dà solo l'id (l'integrazione non legge le persone) non ha un nome:
/// la proprietà resta JSON.
fn person(user: &Value) -> Option<Shaped<'_>> {
    let filled = |pointer: &str| {
        user.pointer(pointer)
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|text| !text.is_empty())
    };
    filled("/name")
        .or_else(|| filled("/person/email"))
        .map(|name| Shaped::Text(name.to_owned()))
}

/// Una pagina di una relazione: il link che [`link_values`] le ha dato, o
/// l'indirizzo su Notion di una che non è nell'import.
fn related(page: &Value) -> Option<Shaped<'_>> {
    if let Some(link) = page.as_str() {
        return Some(Shaped::Text(link.to_owned()));
    }
    let id = page.get("id")?.as_str()?;
    Some(Shaped::Text(format!(
        "https://www.notion.so/{}",
        plain_id(id)
    )))
}

/// Un file come link `[nome](url)`: caricato su Notion (`file`, il link
/// scade dopo un'ora) o esterno (`external`). Senza nome resta l'URL.
fn file_link(file: &Value) -> Option<Shaped<'_>> {
    // Già fra gli allegati del vault ([`link_values`]).
    if let Some(link) = file.as_str() {
        return Some(Shaped::Text(link.to_owned()));
    }
    let typ = file.get("type")?.as_str()?;
    let url = file.get(typ)?.get("url")?.as_str()?;
    let name = file
        .get("name")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim();
    if name.is_empty() {
        return Some(Shaped::Text(url.to_owned()));
    }
    let mut label = String::new();
    for c in name.chars() {
        if matches!(c, '[' | ']' | '\\') {
            label.push('\\');
        }
        label.push(c);
    }
    let target = if url.contains([' ', '(', ')', '<', '>']) {
        format!("<{}>", url.replace('<', "%3C").replace('>', "%3E"))
    } else {
        url.to_owned()
    };
    Some(Shaped::Text(format!("[{label}]({target})")))
}

/// L'id unico di una riga: `TASK-12` col prefisso, il numero senza.
fn unique_id(inner: &Value) -> Option<Shaped<'_>> {
    let number = inner.get("number")?.as_number()?;
    Some(match inner.get("prefix").and_then(Value::as_str) {
        Some(prefix) if !prefix.is_empty() => Shaped::Text(format!("{prefix}-{number}")),
        _ => Shaped::Number(number.to_string()),
    })
}

fn plain_text(items: &[Value]) -> String {
    items
        .iter()
        .filter_map(|t| t.get("plain_text").and_then(Value::as_str))
        .collect()
}

#[cfg(test)]
#[path = "notion_api_properties_tests.rs"]
mod tests;
