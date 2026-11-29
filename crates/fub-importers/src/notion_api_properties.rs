//! Le proprietà di una riga di database che arriva dall'API di Notion.
//!
//! Ogni proprietà diventa una riga `chiave: valore` del front matter. Le date
//! seguono la regola dell'export ZIP ([`crate::notion_dates`]): diventano date
//! ISO che la Base legge, e un intervallo dà due proprietà, l'inizio nella
//! proprietà e la fine in `«proprietà» fine`. Sono date le proprietà Date, le
//! formule e i rollup che danno una data, `created_time` e
//! `last_edited_time`. Una data che non si legge resta testo, intera, e il
//! rapporto lo dice col conto.

use std::collections::{BTreeMap, HashSet};

use fub_abi::rules::path::resolution_key;
use serde_json::{Map, Value};

use crate::common::yaml_scalar;
use crate::notion_dates::{api_value, claim_end_key, NotionDate};

/// Ciò che le date di un database hanno da dire nel rapporto, raccolto riga
/// per riga e detto una volta sola alla fine.
#[derive(Default)]
pub(crate) struct DatabaseDates {
    /// La proprietà con almeno un intervallo → la proprietà della fine.
    ranges: BTreeMap<String, String>,
    /// La proprietà con date che non si leggono → quante, su quante date, e
    /// la prima.
    unread: BTreeMap<String, (usize, String)>,
    totals: BTreeMap<String, usize>,
}

impl DatabaseDates {
    /// Le righe informative: dove va la fine degli intervalli.
    pub(crate) fn info(&self, database: &str) -> Vec<String> {
        self.ranges
            .iter()
            .map(|(key, end)| {
                format!(
                    "Notion database `{database}`: property `{key}` has date ranges: the start stays in `{key}`, the end goes in `{end}`"
                )
            })
            .collect()
    }

    /// Gli avvisi: le date che sono rimaste testo, col conto e la prima.
    pub(crate) fn warnings(&self, database: &str) -> Vec<String> {
        self.unread
            .iter()
            .map(|(key, (count, example))| {
                let total = self.totals.get(key).copied().unwrap_or(*count);
                format!(
                    "Notion database `{database}`: property `{key}`: {count} of {total} dates stay text, they are not a date Fub reads (such as `{example}`)"
                )
            })
            .collect()
    }
}

/// Le righe `chiave: valore` del front matter per le proprietà di una riga.
pub(crate) fn front_matter_lines(props: &Map<String, Value>, dates: &mut DatabaseDates) -> String {
    let names: Vec<String> = props.keys().cloned().collect();
    let mut seen: HashSet<String> = names.iter().map(|name| resolution_key(name)).collect();
    let mut out = String::new();
    for (key, prop) in props {
        let Some(date) = api_date(prop) else {
            push_line(&mut out, key, &yaml_scalar(&property_text(prop)));
            continue;
        };
        let Some(date) = date else {
            // Una data vuota resta vuota, come le altre proprietà.
            push_line(&mut out, key, &yaml_scalar(""));
            continue;
        };
        *dates.totals.entry(key.clone()).or_default() += 1;
        match api_value(date.start, date.end, date.time_zone) {
            Some(NotionDate::Single(value)) => push_line(&mut out, key, &value),
            Some(NotionDate::Range(start, end)) => {
                // Come lo ZIP: l'inizio nella proprietà, la fine accanto, come
                // le legge la linea del tempo della Base.
                let end_name = claim_end_key(&names, key, &mut seen);
                push_line(&mut out, key, &start);
                push_line(&mut out, &end_name, &end);
                dates.ranges.entry(key.clone()).or_insert(end_name);
            }
            None => {
                let text = date.text();
                let unread = dates
                    .unread
                    .entry(key.clone())
                    .or_insert_with(|| (0, text.chars().take(60).collect()));
                unread.0 += 1;
                push_line(&mut out, key, &yaml_scalar(&text));
            }
        }
    }
    out
}

fn push_line(out: &mut String, key: &str, value: &str) {
    out.push_str(&format!("{}: {value}\n", yaml_scalar(key)));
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

/// La data di una proprietà: `None` se la proprietà non dà una data,
/// `Some(None)` se ne dà una vuota.
fn api_date(prop: &Value) -> Option<Option<ApiDate<'_>>> {
    let typ = prop.get("type")?.as_str()?;
    let inner = prop.get(typ)?;
    let object = match typ {
        "date" => inner,
        "formula" | "rollup" if inner.get("type")?.as_str()? == "date" => inner.get("date")?,
        "created_time" | "last_edited_time" => {
            return Some(inner.as_str().map(|start| ApiDate {
                start,
                end: None,
                time_zone: None,
            }));
        }
        _ => return None,
    };
    if object.is_null() {
        return Some(None);
    }
    let text = |field: &str| object.get(field).and_then(Value::as_str);
    Some(text("start").map(|start| ApiDate {
        start,
        end: text("end"),
        time_zone: text("time_zone"),
    }))
}

/// Il valore di una proprietà che non è una data, come testo.
fn property_text(prop: &Value) -> String {
    let typ = prop.get("type").and_then(|t| t.as_str()).unwrap_or("?");
    let inner = prop.get(typ);
    match typ {
        "title" | "rich_text" => inner
            .and_then(|v| v.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|t| t.get("plain_text").and_then(|p| p.as_str()))
                    .collect::<String>()
            })
            .unwrap_or_default(),
        "number" => inner
            .and_then(|v| v.as_f64())
            .map(|n| n.to_string())
            .unwrap_or_default(),
        "checkbox" => inner
            .and_then(|v| v.as_bool())
            .map(|b| b.to_string())
            .unwrap_or_default(),
        "select" => inner
            .and_then(|v| v.get("name"))
            .and_then(|n| n.as_str())
            .unwrap_or("")
            .to_string(),
        "multi_select" => inner
            .and_then(|v| v.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|o| o.get("name").and_then(|n| n.as_str()))
                    .collect::<Vec<_>>()
                    .join(", ")
            })
            .unwrap_or_default(),
        "url" | "email" | "phone_number" => {
            inner.and_then(|v| v.as_str()).unwrap_or("").to_string()
        }
        "formula" => inner
            .and_then(|formula| formula.get(formula.get("type")?.as_str()?))
            .map(|value| match value.as_str() {
                Some(text) => text.to_owned(),
                None => value.to_string(),
            })
            .unwrap_or_else(|| inner.map(|value| value.to_string()).unwrap_or_default()),
        "rollup" => inner
            .and_then(|v| v.get("array"))
            .map(|v| v.to_string())
            .unwrap_or_else(|| inner.map(|v| v.to_string()).unwrap_or_default()),
        "relation" => inner
            .and_then(|v| v.as_array())
            .map(|a| format!("{} relation(s)", a.len()))
            .unwrap_or_default(),
        _ => inner.map(|v| v.to_string()).unwrap_or_default(),
    }
}

#[cfg(test)]
#[path = "notion_api_properties_tests.rs"]
mod tests;
