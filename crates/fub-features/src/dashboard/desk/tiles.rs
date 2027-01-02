//! I contenuti dei riquadri della Scrivania (`dashboard/desk.rs`), con un
//! calcolo solo per il payload `fub:desk` e per il ripiego (`T8`).

use super::strings::{MONTH_KEYS, WEEKDAY_KEYS};
use super::tile_tasks::TasksCollected;
use super::*;
use crate::counted::counted;
use fub_abi::error::PluginError;
use fub_abi::locale::{civil_from_days, days_from_civil, days_in_month};
use fub_abi::model::Block;
use fub_abi::rules::tasks::{iso_day, plain_text};
use fub_abi::settings::SettingValue;
use fub_abi::text::{Arg, Text};
use fub_abi::traits::{EntryKind, IndexQuery, IndexResult, ReadApi, VaultEntry};
use fub_abi::ui::{ActionRef, Align, Intent, TableColumn, UiKind, UiNode, UiOption};
use fub_abi::DocId;
use serde_json::{json, Value};
use std::collections::HashMap;

pub(super) struct TileData {
    pub(super) n: Option<Value>,
    pub(super) data: Value,
    pub(super) fallback: Vec<UiNode>,
}

pub(super) fn tile_data(
    tile: Tile,
    host: &dyn ReadApi,
    entries: &VaultEntries<'_>,
    today: i64,
    tasks_collected: &mut Option<TasksCollected>,
) -> Result<TileData, PluginError> {
    match tile {
        Tile::Pinned => pinned(host, entries),
        Tile::Recent => recent(host, entries.get()?),
        Tile::Tasks => Ok(tasks_collected
            .take()
            .unwrap_or_else(|| super::tile_tasks::collect(host, today))
            .tile),
        Tile::Base => base(host, entries.get()?),
        Tile::Month => month(host, today),
    }
}

/// Le voci del vault, lette **una volta** per ridisegno e solo se un riquadro
/// le guarda.
pub(super) struct VaultEntries<'h> {
    host: &'h dyn ReadApi,
    read: std::cell::OnceCell<Result<Vec<VaultEntry>, PluginError>>,
}

impl<'h> VaultEntries<'h> {
    pub(super) fn new(host: &'h dyn ReadApi) -> Self {
        VaultEntries {
            host,
            read: std::cell::OnceCell::new(),
        }
    }

    fn get(&self) -> Result<&[VaultEntry], PluginError> {
        self.read
            .get_or_init(|| {
                match self.host.query_index(IndexQuery::Entries {
                    of_kind: None,
                    within: None,
                    page: None,
                })? {
                    IndexResult::Entries(entries) => Ok(entries.items),
                    other => crate::dashboard::unexpected_result("entries", other),
                }
            })
            .as_deref()
            .map_err(Clone::clone)
    }
}

/// Il giorno di chi guarda, in giorni dall'epoca.
pub(super) fn today(host: &dyn ReadApi) -> i64 {
    host.user_locale()
        .to_civil_millis(host.now_unix_millis())
        .div_euclid(DAY_MS)
}

pub(super) fn open(doc: &DocId) -> Option<ActionRef> {
    Some(ActionRef::with(A_OPEN, json!({ P_DOC: doc.as_str() })))
}

fn folder_str(doc: &DocId) -> &str {
    let path = doc.as_str();
    path.rfind('/').map_or("", |slash| &path[..slash])
}

/// La cartella di una nota, come sottotitolo; niente alla radice.
fn folder(doc: &DocId) -> Option<Text> {
    let dir = folder_str(doc);
    (!dir.is_empty()).then(|| Text::from(dir.to_string()))
}

fn note_row(doc: &DocId, subtitle: Option<Text>, key: String) -> UiNode {
    UiNode::list_item(Text::from(doc.page_name().to_string()), subtitle, open(doc))
        .with_key(key)
        .dragging_document(doc.clone())
}

/// Le righe, al più [`DESK_ROWS`], e la riga che conta le altre (`one`, `many`).
pub(super) fn rows(items: Vec<UiNode>, total: usize, one: &str, many: &str) -> Vec<UiNode> {
    let shown = items.len();
    let mut out = vec![UiNode::list(items)];
    if total > shown {
        out.push(UiNode::text(counted(one, many, total - shown)));
    }
    out
}

pub(super) fn empty(title: &str, detail: Option<Text>) -> UiNode {
    UiNode::new(UiKind::EmptyState {
        title: Text::key(title),
        detail,
        action: None,
    })
}

/// Il primo paragrafo della nota, spazi collassati, tagliato a [`EXCERPT_MAX_CHARS`]
/// caratteri UTF-8; `None` per file non-nota, oltre 1 MiB o senza paragrafi.
pub(super) fn excerpt_of(host: &dyn ReadApi, doc: &DocId, size: Option<u64>) -> Option<String> {
    let bytes = size?;
    if bytes > EXCERPT_MAX_BYTES {
        return None;
    }
    let is_note = host
        .format_of(doc)
        .is_some_and(|f| matches!(f.descriptor.id.as_str(), "markdown" | "text"));
    if !is_note {
        return None;
    }
    let model = host.read_model(doc).ok()?;
    let para = model.body.iter().find_map(|block| match block {
        Block::Paragraph { inlines, .. } => Some(inlines.as_slice()),
        _ => None,
    })?;
    let raw = plain_text(para);
    let collapsed = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    if collapsed.is_empty() {
        return None;
    }
    let truncated: String = collapsed.chars().take(EXCERPT_MAX_CHARS).collect();
    Some(truncated)
}

// --- Appuntate ----------------------------------------------------------------

fn pinned(host: &dyn ReadApi, entries: &VaultEntries<'_>) -> Result<TileData, PluginError> {
    let organization = match host.query_index(IndexQuery::Organization)? {
        IndexResult::Organization(organization) => organization,
        other => return crate::dashboard::unexpected_result("organization", other),
    };
    let sizes: HashMap<&str, u64> = entries
        .get()
        .ok()
        .map(|list| list.iter().map(|e| (e.id.as_str(), e.size)).collect())
        .unwrap_or_default();
    let total = organization.pinned.len();
    let more = total.saturating_sub(DESK_ROWS);
    let mut items_json = Vec::new();
    let mut ui_items = Vec::new();
    for path in organization.pinned.iter().take(DESK_ROWS) {
        let doc = DocId::new(path.clone());
        let excerpt = excerpt_of(host, &doc, sizes.get(doc.as_str()).copied());
        items_json.push(json!({
            "doc": doc.as_str(),
            "title": doc.page_name(),
            "excerpt": excerpt,
            "folder": folder_str(&doc),
            "open": open(&doc),
        }));
        ui_items.push(note_row(&doc, folder(&doc), format!("pinned:{path}")));
    }
    let fallback = if total == 0 {
        vec![empty(S_PINNED_NONE, Some(Text::key(S_PINNED_NONE_DETAIL)))]
    } else {
        rows(ui_items, total, S_MORE_ONE, S_MORE)
    };
    Ok(TileData {
        n: Some(json!(total)),
        data: json!({ "items": items_json, "more": more }),
        fallback,
    })
}

// --- Recenti ------------------------------------------------------------------

fn recent(host: &dyn ReadApi, entries: &[VaultEntry]) -> Result<TileData, PluginError> {
    let documents: Vec<&VaultEntry> = entries
        .iter()
        .filter(|entry| entry.kind == EntryKind::Document)
        .collect();
    if documents.is_empty() {
        return Ok(TileData {
            n: Some(json!(0)),
            data: json!({ "items": [] }),
            fallback: vec![empty(S_RECENT_NONE, None)],
        });
    }
    let locale = host.user_locale();
    let chosen = most_recent(documents, DESK_ROWS);
    let items_json: Vec<Value> = chosen
        .iter()
        .map(|entry| {
            json!({
                "doc": entry.id.as_str(),
                "title": entry.id.page_name(),
                "mtime": entry.mtime.to_string(),
                "folder": folder_str(&entry.id),
                "open": open(&entry.id),
            })
        })
        .collect();
    let rows_shown = chosen
        .into_iter()
        .map(|entry| {
            note_row(
                &entry.id,
                Some(Text::from(locale.format_timestamp(entry.mtime))),
                format!("recent:{}", entry.id.as_str()),
            )
        })
        .collect();
    Ok(TileData {
        n: Some(json!(items_json.len())),
        data: json!({ "items": items_json }),
        fallback: vec![UiNode::list(rows_shown)],
    })
}

/// Le `n` voci più recenti, la più recente in cima; a parità di data il path
/// decide.
pub(super) fn most_recent(mut items: Vec<&VaultEntry>, n: usize) -> Vec<&VaultEntry> {
    let newest_first =
        |a: &&VaultEntry, b: &&VaultEntry| b.mtime.cmp(&a.mtime).then_with(|| a.id.cmp(&b.id));
    if items.len() > n {
        if n == 0 {
            return Vec::new();
        }
        items.select_nth_unstable_by(n - 1, newest_first);
        items.truncate(n);
    }
    items.sort_by(newest_first);
    items
}

// --- Base -------------------------------------------------------------------------

fn base(host: &dyn ReadApi, entries: &[VaultEntry]) -> Result<TileData, PluginError> {
    let chosen = match host.setting(DESK_BASE_KEY) {
        Ok(SettingValue::Text(path)) => path.trim().to_string(),
        _ => String::new(),
    };
    let bases = bases_among(entries, |id| is_base(host, id));
    let exists = !chosen.is_empty() && bases.iter().any(|id| id.as_str() == chosen);

    let mut choices: Vec<Value> = bases
        .iter()
        .take(DESK_BASE_CHOICES)
        .map(|id| json!({ "doc": id.as_str(), "title": id.page_name() }))
        .collect();
    if exists && !choices.iter().any(|c| c["doc"] == chosen) {
        let doc = DocId::new(chosen.clone());
        choices.push(json!({ "doc": chosen, "title": doc.page_name() }));
    }
    let chosen_doc = exists.then(|| DocId::new(chosen.clone()));
    let data = json!({
        "chosen": chosen_doc.as_ref().map(|d| json!({ "doc": d.as_str(), "title": d.page_name() })),
        "missing": (!chosen.is_empty() && !exists).then(|| {
            let d = DocId::new(chosen.clone());
            json!({ "doc": d.as_str(), "title": d.page_name() })
        }),
        "no_files": bases.is_empty(),
        "choices": choices,
        "set": ActionRef::new(A_BASE),
        "open": chosen_doc.as_ref().and_then(open),
    });

    let mut out = Vec::new();
    if let Some(doc) = &chosen_doc {
        out.push(UiNode::keyed(
            format!("base:{chosen}"),
            UiKind::Custom {
                ns: BASE_NS.into(),
                payload: json!({ "base": chosen }),
                fallback: vec![UiNode::list_item(
                    Text::from(doc.page_name().to_string()),
                    Some(Text::key(S_BASE_OPEN)),
                    open(doc),
                )],
            },
        ));
    } else if bases.is_empty() {
        // La Base scelta può essere stata l'unica: si dice quale manca.
        if !chosen.is_empty() {
            out.push(missing_base(&chosen));
        }
        out.push(empty(
            S_BASE_NO_FILES,
            Some(Text::key(S_BASE_NO_FILES_DETAIL)),
        ));
        return Ok(TileData {
            n: None,
            data,
            fallback: out,
        });
    } else if chosen.is_empty() {
        out.push(empty(S_BASE_NONE, Some(Text::key(S_BASE_NONE_DETAIL))));
    } else {
        out.push(missing_base(&chosen));
    }
    let mut options = vec![UiOption::new("", Text::key(S_BASE_UNSET))];
    options.extend(
        bases
            .iter()
            .take(DESK_BASE_CHOICES)
            .map(|id| UiOption::new(id.as_str(), Text::from(id.as_str().to_string()))),
    );
    if exists && !options.iter().any(|option| option.value == chosen) {
        options.push(UiOption::new(chosen.as_str(), Text::from(chosen.clone())));
    }
    let value = vec![if exists { chosen } else { String::new() }];
    out.push(
        UiNode::new(UiKind::Select {
            field: F_BASE.into(),
            label: Some(Text::key(S_BASE_CHOOSE)),
            value,
            options,
            multiple: false,
            action: Some(ActionRef::new(A_BASE)),
        })
        .with_key("base-choice"),
    );
    Ok(TileData {
        n: None,
        data,
        fallback: out,
    })
}

/// La Base scelta che non c'è più, col suo nome.
fn missing_base(chosen: &str) -> UiNode {
    let name = DocId::new(chosen.to_string()).page_name().to_string();
    empty(
        S_BASE_MISSING,
        Some(Text::message(
            S_BASE_MISSING_DETAIL,
            vec![Arg::text("name", name)],
        )),
    )
}

const BASE_FORMAT: &str = "base";

fn is_base(host: &dyn ReadApi, id: &DocId) -> bool {
    host.format_of(id)
        .is_some_and(|format| format.descriptor.id == BASE_FORMAT)
}

pub(super) fn bases_among(
    entries: &[VaultEntry],
    mut is_base: impl FnMut(&DocId) -> bool,
) -> Vec<DocId> {
    let mut answered: HashMap<(Option<&str>, bool), bool> = HashMap::new();
    let mut bases: Vec<DocId> = entries
        .iter()
        .filter(|entry| {
            *answered
                .entry(extension_key(entry.id.as_str()))
                .or_insert_with(|| is_base(&entry.id))
        })
        .map(|entry| entry.id.clone())
        .collect();
    bases.sort();
    bases
}

fn extension_key(id: &str) -> (Option<&str>, bool) {
    let after_dot = id.rsplit_once('.').map(|(_, ext)| ext);
    let name = id.rsplit('/').next().unwrap_or(id);
    let in_name = name
        .rsplit_once('.')
        .is_some_and(|(stem, ext)| !stem.is_empty() && !ext.is_empty());
    (after_dot, in_name)
}

// --- Il mese --------------------------------------------------------------------

/// Legge `(year, month)` dallo stato di vista `desk.month` (`year * 12 + month - 1`);
/// se assente o fuori intervallo torna al mese di `today`.
pub(super) fn shown_month(host: &dyn ReadApi, today: i64) -> (i64, u64) {
    let (ty, tm, _) = civil_from_days(today);
    let raw = host
        .view_state(DESK_MONTH_KEY)
        .ok()
        .flatten()
        .and_then(|v| v.as_i64());
    if let Some(index) = raw {
        let y = index.div_euclid(12);
        let m = (index.rem_euclid(12) + 1) as u64;
        if (1..=9999).contains(&y) && (1..=12).contains(&m) {
            return (y, m);
        }
    }
    (ty, tm)
}

fn month(host: &dyn ReadApi, today: i64) -> Result<TileData, PluginError> {
    let (year, month) = shown_month(host, today);
    let actions = crate::calendar_grid::GridActions {
        day: A_DAY,
        toggle: A_TOGGLE,
        prev: A_MONTH_PREV,
        next: A_MONTH_NEXT,
        today: A_MONTH_TODAY,
    };
    let grid = crate::calendar_grid::month_grid(host, year, month, today, &actions)?;
    Ok(TileData {
        n: None,
        data: grid.to_payload(),
        fallback: month_fallback(host, year, month, today),
    })
}

fn month_fallback(host: &dyn ReadApi, year: i64, month: u64, today: i64) -> Vec<UiNode> {
    let first = days_from_civil(year, month, 1);
    let length = days_in_month(year, month) as i64;
    let start = i64::from(host.user_locale().first_day_of_week.iso());
    let offset = (crate::calendar_grid::iso_weekday(first) - start).rem_euclid(7);
    let weeks = (offset + length + 6) / 7;
    let columns = (0..7)
        .map(|d| {
            let iso = ((start - 1 + d) % 7) as usize;
            let mut column = TableColumn::new(Text::key(WEEKDAY_KEYS[iso]));
            column.align = Align::Center;
            column
        })
        .collect();
    let rows = (0..weeks)
        .map(|week| {
            let from = first - offset + 7 * week;
            let cells = (0..7)
                .map(|d| {
                    let day = from + d;
                    let (_, m, n) = civil_from_days(day);
                    if m != month {
                        return UiNode::text(Text::from(String::new()));
                    }
                    let intent = if day == today {
                        Intent::Primary
                    } else {
                        Intent::Neutral
                    };
                    let date = iso_day(day);
                    UiNode::button(
                        Text::from(n.to_string()),
                        intent,
                        ActionRef::with(A_DAY, json!({ P_DATE: date })),
                    )
                    .with_key(date)
                })
                .collect();
            UiNode::keyed(
                format!("week-{from}"),
                UiKind::Row {
                    cells,
                    action: None,
                },
            )
        })
        .collect();
    vec![
        UiNode::text(Text::message(
            MONTH_KEYS[(month - 1) as usize],
            vec![Arg::text("year", year.to_string())],
        )),
        UiNode::keyed(
            format!("month-{year}-{month}"),
            UiKind::Table { columns, rows },
        ),
    ]
}
