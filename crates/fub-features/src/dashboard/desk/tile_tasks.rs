//! Il riquadro «Compiti di oggi» e i conteggi di testata della Scrivania
//! (`piano/cornice-margine`, T8).

use super::tiles::{empty, open, rows, TileData};
use super::*;
use crate::counted::counted;
use crate::due_tasks::{due_between, DueTask, TaskRef};
use fub_abi::error::PluginError;
use fub_abi::query::{DueBound, QueryExpr, QueryPredicate};
use fub_abi::rules::tasks::iso_day;
use fub_abi::text::Text;
use fub_abi::traits::{Excerpts, IndexQuery, IndexResult, Page, PropertySelect, ReadApi};
use fub_abi::ui::{ActionRef, UiNode};
use fub_abi::DocId;
use serde_json::{json, Value};
use std::collections::BTreeSet;

pub(super) struct TasksCollected {
    pub(super) late_count: usize,
    pub(super) today_open: usize,
    pub(super) tile: TileData,
}

fn query_due(
    host: &dyn ReadApi,
    min: Option<i64>,
    max: Option<i64>,
) -> Result<(Vec<DocId>, usize), PluginError> {
    let answer = host.query_index(IndexQuery::Documents {
        matching: QueryExpr::of(QueryPredicate::TaskDue {
            min: min.map(|d| DueBound {
                date: iso_day(d),
                inclusive: true,
            }),
            max: max.map(|d| DueBound {
                date: iso_day(d),
                inclusive: true,
            }),
        }),
        sort: None,
        select: PropertySelect::None,
        page: Some(Page {
            offset: 0,
            limit: DESK_TASK_NOTES,
        }),
        excerpts: Excerpts::Omit,
    });
    let notes = answer.and_then(IndexResult::documents)?;
    let unread = (notes.total as usize).saturating_sub(notes.items.len());
    let ids = notes.items.into_iter().map(|hit| hit.doc).collect();
    Ok((ids, unread))
}

fn task_json(task: &DueTask, rev: &Option<String>, today: i64) -> Value {
    let tref = TaskRef {
        doc: task.doc.clone(),
        at: task.at,
        symbol: task.symbol,
        text: task.text.clone(),
        revision: rev.clone(),
    };
    json!({
        "text": task.text,
        "doc": task.doc.as_str(),
        "title": task.doc.page_name(),
        "at": task.at,
        "day": iso_day(task.day),
        "late": task.day < today,
        "done": task.done,
        "toggle": ActionRef::with(A_TOGGLE, tref.to_payload()),
        "open": open(&task.doc),
    })
}

pub(super) fn collect(host: &dyn ReadApi, today: i64) -> TasksCollected {
    let today_q = query_due(host, Some(today), Some(today));
    let late_q = match &today_q {
        Ok(_) => query_due(host, None, Some(today - 1)),
        Err(e) => Err(e.clone()),
    };

    let (today_docs, unread_today, late_docs, unread_late) = match (today_q, late_q) {
        (Ok((td, ut)), Ok((ld, ul))) => (td, ut, ld, ul),
        (Err(PluginError::Unserved(_)), _) | (_, Err(PluginError::Unserved(_))) => {
            return TasksCollected {
                late_count: 0,
                today_open: 0,
                tile: TileData {
                    n: None,
                    data: json!({
                        "late": [],
                        "today": [],
                        "more": 0,
                        "unread": 0,
                        "unserved": true,
                        "failed": false,
                    }),
                    fallback: vec![UiNode::text(Text::key(S_TASKS_UNSERVED))],
                },
            };
        }
        _ => {
            return TasksCollected {
                late_count: 0,
                today_open: 0,
                tile: TileData {
                    n: None,
                    data: json!({
                        "late": [],
                        "today": [],
                        "more": 0,
                        "unread": 0,
                        "unserved": false,
                        "failed": true,
                    }),
                    fallback: vec![UiNode::text(Text::key(S_TASKS_FAILED))],
                },
            };
        }
    };

    let unread = unread_today + unread_late;
    let mut docs: BTreeSet<DocId> = BTreeSet::new();
    for doc in today_docs.into_iter().chain(late_docs) {
        docs.insert(doc);
    }

    let mut late: Vec<(DueTask, Option<String>)> = Vec::new();
    let mut today_list: Vec<(DueTask, Option<String>)> = Vec::new();
    for doc in docs {
        // La revisione prima del modello: è lei a dire alla spunta se la nota è
        // ancora quella da cui viene la posizione.
        let rev = host.document_revision(&doc).ok().map(|r| r.0);
        let Ok(model) = host.read_model(&doc) else {
            continue;
        };
        for task in due_between(&model, &doc, i64::MIN, today) {
            if task.day < today {
                if !task.done {
                    late.push((task, rev.clone()));
                }
            } else if task.day == today {
                today_list.push((task, rev.clone()));
            }
        }
    }

    late.sort_by(|a, b| {
        a.0.day
            .cmp(&b.0.day)
            .then_with(|| a.0.doc.cmp(&b.0.doc))
            .then_with(|| a.0.at.cmp(&b.0.at))
    });
    today_list.sort_by(|a, b| a.0.doc.cmp(&b.0.doc).then_with(|| a.0.at.cmp(&b.0.at)));

    let late_count = late.len();
    let today_open = today_list.iter().filter(|(t, _)| !t.done).count();
    let total_rows = late.len() + today_list.len();

    let take_late = late.len().min(DESK_ROWS);
    let take_today = today_list.len().min(DESK_ROWS.saturating_sub(take_late));
    let more = total_rows.saturating_sub(take_late + take_today);

    let late_json: Vec<Value> = late
        .iter()
        .take(take_late)
        .map(|(t, rev)| task_json(t, rev, today))
        .collect();
    let today_json: Vec<Value> = today_list
        .iter()
        .take(take_today)
        .map(|(t, rev)| task_json(t, rev, today))
        .collect();

    // Il ripiego tiene la forma di oggi: solo i compiti aperti di oggi.
    let fallback_open: Vec<&DueTask> = today_list
        .iter()
        .filter(|(t, _)| !t.done)
        .map(|(t, _)| t)
        .collect();
    let fallback_total = fallback_open.len();
    let mut fallback = if fallback_total == 0 {
        vec![empty(S_TASKS_NONE, None)]
    } else {
        let items = fallback_open
            .iter()
            .take(DESK_ROWS)
            .map(|task| {
                UiNode::list_item(
                    Text::from(task.text.clone()),
                    Some(Text::from(task.doc.page_name().to_string())),
                    open(&task.doc),
                )
                .with_key(format!("task:{}#{}", task.doc.as_str(), task.at))
            })
            .collect();
        rows(items, fallback_total, S_TASKS_MORE_ONE, S_TASKS_MORE)
    };
    if unread_today > 0 {
        fallback.push(UiNode::text(counted(
            S_TASKS_UNREAD_ONE,
            S_TASKS_UNREAD,
            unread_today,
        )));
    }

    TasksCollected {
        late_count,
        today_open,
        tile: TileData {
            n: Some(json!(late_count + today_open)),
            data: json!({
                "late": late_json,
                "today": today_json,
                "more": more,
                "unread": unread,
                "unserved": false,
                "failed": false,
            }),
            fallback,
        },
    }
}
