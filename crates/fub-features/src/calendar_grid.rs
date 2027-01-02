//! I dati del mese del calendario coi compiti (`piano/cornice-margine`, T3),
//! condivisi fra il calendario di `template` e il riquadro Mese della Scrivania
//! (`dashboard`, T8).

use crate::daily_note::{daily_folder, daily_format, daily_path};
use crate::due_tasks::{due_between, DueTask, TaskRef};
use fub_abi::error::PluginError;
use fub_abi::locale::{civil_from_days, days_from_civil, days_in_month};
use fub_abi::query::{DueBound, QueryExpr, QueryPredicate};
use fub_abi::rules::tasks::iso_day;
use fub_abi::traits::{
    Excerpts, FolderScope, IndexQuery, IndexResult, Page, PropertySelect, ReadApi, VaultEntry,
};
use fub_abi::ui::ActionRef;
use fub_abi::DocId;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

/// Il namespace del nodo `Custom` del calendario della cornice.
pub(crate) const CALENDAR_NS: &str = "fub:calendar";
/// Tetto di note con scadenze lette per la griglia del mese.
pub(crate) const CALENDAR_TASK_NOTES: u32 = 200;
/// Tetto di note lette per i compiti «In arrivo» dopo la griglia.
pub(crate) const CALENDAR_UPCOMING_NOTES: u32 = 20;
/// Quanti compiti aperti mostra «In arrivo».
const UPCOMING_TASKS: usize = 3;

/// Gli id delle azioni che il payload porta già pronte per chi disegna il mese.
pub(crate) struct GridActions<'a> {
    pub(crate) day: &'a str,
    pub(crate) toggle: &'a str,
    pub(crate) prev: &'a str,
    pub(crate) next: &'a str,
    pub(crate) today: &'a str,
}

/// Di quanti mesi un gesto gira il calendario: uno, o quanti ne dice il
/// payload (`months`) quando PagSu e PagGiù partono da un giorno di un altro
/// mese. Il tetto c'è perché il numero arriva dall'interfaccia.
pub(crate) fn month_step(payload: &Value) -> i64 {
    payload
        .get("months")
        .and_then(Value::as_i64)
        .map_or(1, |months| months.clamp(1, 12))
}

#[derive(Debug, Clone)]
pub(crate) struct DayNote {
    pub(crate) doc: String,
    pub(crate) title: String,
}

#[derive(Debug, Clone)]
pub(crate) struct GridDay {
    pub(crate) date: String,
    pub(crate) day: u64,
    pub(crate) out: bool,
    pub(crate) note: Option<DayNote>,
    pub(crate) lines: u8,
    pub(crate) tasks: usize,
    pub(crate) open: usize,
    pub(crate) late: bool,
    pub(crate) open_action: ActionRef,
}

#[derive(Debug, Clone)]
pub(crate) struct GridWeek {
    pub(crate) week: i64,
    pub(crate) days: Vec<GridDay>,
}

#[derive(Debug, Clone)]
pub(crate) struct GridTask {
    pub(crate) day: String,
    pub(crate) text: String,
    pub(crate) doc: String,
    pub(crate) title: String,
    pub(crate) done: bool,
    pub(crate) toggle: ActionRef,
}

#[derive(Debug, Clone)]
pub(crate) struct MonthGrid {
    pub(crate) year: i64,
    pub(crate) month: u64,
    pub(crate) first_dow: u8,
    pub(crate) today: String,
    pub(crate) weeks: Vec<GridWeek>,
    pub(crate) tasks: Vec<GridTask>,
    pub(crate) upcoming: Vec<GridTask>,
    pub(crate) unread: usize,
    pub(crate) tasks_unserved: bool,
    pub(crate) prev: ActionRef,
    pub(crate) next: ActionRef,
    pub(crate) today_action: ActionRef,
    pub(crate) notice: Option<&'static str>,
}

/// Il giorno della settimana ISO (lunedì = 1) di un giorno dall'epoca (giovedì).
pub(crate) fn iso_weekday(day: i64) -> i64 {
    (day + 3).rem_euclid(7) + 1
}

/// Il numero ISO 8601 della settimana di un giorno.
pub(crate) fn iso_week(day: i64) -> i64 {
    let thursday = day - iso_weekday(day) + 4;
    let (year, _, _) = civil_from_days(thursday);
    (thursday - days_from_civil(year, 1, 1)) / 7 + 1
}

fn title_of(id: &DocId) -> String {
    let name = id.as_str().rsplit('/').next().unwrap_or(id.as_str());
    name.rsplit_once('.')
        .map(|(stem, _)| stem)
        .unwrap_or(name)
        .to_string()
}

fn lines_for_size(size: u64) -> u8 {
    if size > 900 {
        3
    } else if size > 500 {
        2
    } else {
        1
    }
}

fn daily_entries_map(host: &dyn ReadApi, folder: &str) -> HashMap<String, VaultEntry> {
    let mut map = HashMap::new();
    if let Ok(IndexResult::Entries(found)) = host.query_index(IndexQuery::Entries {
        of_kind: None,
        within: Some(FolderScope {
            path: folder.to_string(),
            descendants: true,
        }),
        page: None,
    }) {
        for entry in found.items {
            map.insert(entry.id.as_str().to_string(), entry);
        }
    }
    map
}

/// I compiti letti in un intervallo di giorni.
#[derive(Default)]
struct RangeTasks {
    tasks: Vec<(DueTask, Option<String>)>,
    /// Le note oltre il tetto, che nessuno ha aperto.
    beyond: usize,
    /// Le note che l'indice nomina e che non si sono potute leggere.
    unreadable: Vec<DocId>,
}

/// Le note con un compito aperto che scade fra `min` e `max` compresi: le
/// prime `limit`, e quante sono in tutto.
fn notes_due(
    host: &dyn ReadApi,
    min: i64,
    max: Option<i64>,
    limit: u32,
) -> Result<(Vec<DocId>, usize), PluginError> {
    let bound = |day: i64| DueBound {
        date: iso_day(day),
        inclusive: true,
    };
    let matching = QueryExpr::of(QueryPredicate::TaskDue {
        min: Some(bound(min)),
        max: max.map(bound),
    });
    let page = match host.query_index(IndexQuery::Documents {
        matching,
        sort: None,
        select: PropertySelect::None,
        page: Some(Page::new(0, limit)),
        excerpts: Excerpts::Omit,
    })? {
        IndexResult::Documents(p) => p,
        _ => return Ok((Vec::new(), 0)),
    };
    let total = page.total as usize;
    Ok((page.items.into_iter().map(|hit| hit.doc).collect(), total))
}

/// I compiti di `docs` che scadono fra `min` e `max`. Una nota che non si legge
/// si conta e non ferma le altre.
fn read_tasks(
    host: &dyn ReadApi,
    docs: Vec<DocId>,
    min: i64,
    max: Option<i64>,
    out: &mut RangeTasks,
) {
    let hi = max.unwrap_or(i64::MAX);
    for doc in docs {
        // La revisione prima del modello: è lei a dire alla spunta se la nota è
        // ancora quella da cui viene la posizione.
        let rev = host.document_revision(&doc).ok().map(|r| r.0);
        match host.read_model(&doc) {
            Ok(model) => out.tasks.extend(
                due_between(&model, &doc, min, hi)
                    .into_iter()
                    .map(|task| (task, rev.clone())),
            ),
            Err(PluginError::NotFound(_)) => {}
            Err(_) => out.unreadable.push(doc),
        }
    }
}

fn read_tasks_in_range(
    host: &dyn ReadApi,
    min: i64,
    max: Option<i64>,
    limit: u32,
) -> Result<RangeTasks, PluginError> {
    let (docs, total) = notes_due(host, min, max, limit)?;
    let mut out = RangeTasks {
        beyond: total.saturating_sub(docs.len()),
        ..RangeTasks::default()
    };
    read_tasks(host, docs, min, max, &mut out);
    Ok(out)
}

/// I compiti da `from` in poi fra cui stanno i primi [`UPCOMING_TASKS`] aperti.
///
/// L'indice dà le note in ordine di nome, non di scadenza: se sono più del
/// tetto, le prime non sono le più vicine. Allora si cerca il primo giorno
/// entro cui stanno abbastanza note (ognuna ha almeno un compito aperto) e si
/// leggono quelle dei giorni prima, che sono meno di [`UPCOMING_TASKS`], e poi
/// quelle del giorno.
fn read_upcoming(host: &dyn ReadApi, from: i64) -> Result<RangeTasks, PluginError> {
    let (docs, total) = notes_due(host, from, None, CALENDAR_UPCOMING_NOTES)?;
    let mut out = RangeTasks::default();
    if total <= docs.len() {
        read_tasks(host, docs, from, None, &mut out);
        return Ok(out);
    }
    let enough =
        |day: i64| Ok::<_, PluginError>(notes_due(host, from, Some(day), 1)?.1 >= UPCOMING_TASKS);
    // L'ultimo giorno che una data ISO di quattro cifre sa scrivere.
    let last = days_from_civil(9999, 12, 31);
    // `below` non basta mai, `day` basta: finestre doppie, poi a metà.
    let (mut below, mut width) = (from - 1, 7);
    let mut day = (from + width).min(last);
    while day < last && !enough(day)? {
        below = day;
        width *= 2;
        day = (from + width).min(last);
    }
    while day - below > 1 {
        let half = below + (day - below) / 2;
        if enough(half)? {
            day = half;
        } else {
            below = half;
        }
    }
    if day > from {
        let (before, _) = notes_due(host, from, Some(day - 1), CALENDAR_UPCOMING_NOTES)?;
        read_tasks(host, before, from, Some(day - 1), &mut out);
    }
    let (same_day, _) = notes_due(host, day, Some(day), CALENDAR_UPCOMING_NOTES)?;
    read_tasks(host, same_day, day, Some(day), &mut out);
    Ok(out)
}

fn to_grid_task(task: DueTask, revision: Option<String>, toggle_action: &str) -> GridTask {
    let title = title_of(&task.doc);
    let tref = TaskRef {
        doc: task.doc.clone(),
        at: task.at,
        symbol: task.symbol,
        text: task.text.clone(),
        revision,
    };
    GridTask {
        day: iso_day(task.day),
        text: task.text,
        doc: task.doc.as_str().to_string(),
        title,
        done: task.done,
        toggle: ActionRef::with(toggle_action, tref.to_payload()),
    }
}

/// Costruisce la griglia del mese `year`/`month` con le giornaliere e i compiti.
pub(crate) fn month_grid(
    host: &dyn ReadApi,
    year: i64,
    month: u64,
    today: i64,
    actions: &GridActions<'_>,
) -> Result<MonthGrid, PluginError> {
    let locale = host.user_locale();
    let language = locale.language_base().to_string();
    let first_dow = locale.first_day_of_week.iso();
    let first = days_from_civil(year, month, 1);
    let length = days_in_month(year, month) as i64;
    let start = i64::from(first_dow);
    let offset = (iso_weekday(first) - start).rem_euclid(7);
    let week_count = (offset + length + 6) / 7;
    let grid_start = first - offset;
    let grid_end = grid_start + week_count * 7 - 1;

    let folder = daily_folder(host);
    let format = daily_format(host);
    let extension = crate::formats::new_note_extension(host)?;
    let entries = daily_entries_map(host, &folder);

    let (month_tasks, tasks_unserved) =
        match read_tasks_in_range(host, grid_start, Some(grid_end), CALENDAR_TASK_NOTES) {
            Ok(read) => (read, false),
            Err(PluginError::Unserved(_)) => (RangeTasks::default(), true),
            Err(e) => return Err(e),
        };
    let beyond = month_tasks.beyond;
    let mut unreadable: HashSet<DocId> = month_tasks.unreadable.into_iter().collect();

    let mut per_day: HashMap<i64, (usize, usize)> = HashMap::new();
    let mut tasks: Vec<GridTask> = Vec::with_capacity(month_tasks.tasks.len());
    for (task, rev) in month_tasks.tasks {
        let counts = per_day.entry(task.day).or_insert((0, 0));
        counts.0 += 1;
        if !task.done {
            counts.1 += 1;
        }
        tasks.push(to_grid_task(task, rev, actions.toggle));
    }
    tasks.sort_by(|a, b| a.day.cmp(&b.day).then_with(|| a.doc.cmp(&b.doc)));

    let upcoming = if tasks_unserved {
        Vec::new()
    } else {
        match read_upcoming(host, grid_end + 1) {
            Ok(read) => {
                unreadable.extend(read.unreadable);
                let mut open_next: Vec<GridTask> = read
                    .tasks
                    .into_iter()
                    .filter(|(t, _)| !t.done)
                    .map(|(t, rev)| to_grid_task(t, rev, actions.toggle))
                    .collect();
                open_next.sort_by(|a, b| a.day.cmp(&b.day).then_with(|| a.doc.cmp(&b.doc)));
                open_next.truncate(UPCOMING_TASKS);
                open_next
            }
            Err(PluginError::Unserved(_)) => Vec::new(),
            Err(e) => return Err(e),
        }
    };

    let mut weeks = Vec::with_capacity(week_count as usize);
    for w in 0..week_count {
        let row_start = grid_start + 7 * w;
        let thursday = (row_start..row_start + 7)
            .find(|d| iso_weekday(*d) == 4)
            .unwrap_or(row_start);
        let mut days = Vec::with_capacity(7);
        for d in 0..7 {
            let cur = row_start + d;
            let (y, m, day_num) = civil_from_days(cur);
            let date = format!("{y:04}-{m:02}-{day_num:02}");
            let out = m != month;
            let path = daily_path(&folder, &format, &date, &language, &extension);
            let (note, lines) = if let Some(entry) = entries.get(&path) {
                (
                    Some(DayNote {
                        doc: entry.id.as_str().to_string(),
                        title: title_of(&entry.id),
                    }),
                    lines_for_size(entry.size),
                )
            } else {
                (None, 0)
            };
            let (task_total, open_count) = per_day.get(&cur).copied().unwrap_or((0, 0));
            let late = open_count > 0 && cur < today;
            days.push(GridDay {
                date: date.clone(),
                day: day_num,
                out,
                note,
                lines,
                tasks: task_total,
                open: open_count,
                late,
                open_action: ActionRef::with(actions.day, json!({ "date": date })),
            });
        }
        weeks.push(GridWeek {
            week: iso_week(thursday),
            days,
        });
    }

    Ok(MonthGrid {
        year,
        month,
        first_dow,
        today: iso_day(today),
        weeks,
        tasks,
        upcoming,
        unread: beyond + unreadable.len(),
        tasks_unserved,
        prev: ActionRef::with(actions.prev, Value::Null),
        next: ActionRef::with(actions.next, Value::Null),
        today_action: ActionRef::with(actions.today, Value::Null),
        notice: None,
    })
}

fn action_json(a: &ActionRef) -> Value {
    json!({
        "action": a.action.0,
        "payload": a.payload,
    })
}

fn task_json(t: &GridTask) -> Value {
    json!({
        "day": t.day,
        "text": t.text,
        "doc": t.doc,
        "title": t.title,
        "done": t.done,
        "toggle": action_json(&t.toggle),
    })
}

impl MonthGrid {
    pub(crate) fn to_payload(&self) -> Value {
        let weeks: Vec<Value> = self
            .weeks
            .iter()
            .map(|w| {
                let days: Vec<Value> = w
                    .days
                    .iter()
                    .map(|d| {
                        json!({
                            "date": d.date,
                            "day": d.day,
                            "out": d.out,
                            "note": d.note.as_ref().map(|n| json!({ "doc": n.doc, "title": n.title })),
                            "lines": d.lines,
                            "tasks": d.tasks,
                            "open": d.open,
                            "late": d.late,
                            "open_action": action_json(&d.open_action),
                        })
                    })
                    .collect();
                json!({ "week": w.week, "days": days })
            })
            .collect();
        let mut root = json!({
            "v": 1,
            "year": self.year,
            "month": self.month,
            "first_dow": self.first_dow,
            "today": self.today,
            "weeks": weeks,
            "tasks": self.tasks.iter().map(task_json).collect::<Vec<_>>(),
            "upcoming": self.upcoming.iter().map(task_json).collect::<Vec<_>>(),
            "unread": self.unread,
            "tasks_unserved": self.tasks_unserved,
            "prev": action_json(&self.prev),
            "next": action_json(&self.next),
            "today_action": action_json(&self.today_action),
        });
        if let Some(notice) = self.notice {
            root["notice"] = json!(notice);
        }
        root
    }
}
