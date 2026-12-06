//! `TemplateView`: l'elenco dei template, il calendario delle note del giorno
//! e la pagina del giorno in fondo alla giornaliera ([`day`]).

use super::*;
use crate::calendar_grid::{iso_week, iso_weekday, month_grid, GridActions, CALENDAR_NS};
use crate::due_tasks::{toggle_task, TaskRef};

pub(super) mod day;

use day::{day_action, day_page, day_spec, DAY_PAGE_VIEW};

pub struct TemplateView;

impl ViewProvider for TemplateView {
    fn interests(&self, _instance: &ViewInstance) -> ViewInterests {
        ViewInterests {
            // Anche un'impostazione: la cartella dei modelli e quella delle
            // giornaliere cambiano ciò che le viste mostrano.
            refresh: EventMask::of([
                EventKind::IndexUpdated,
                EventKind::BatchEnded,
                EventKind::SettingChanged,
            ]),
            follows: ContextMask::default(),
        }
    }

    fn views(&self) -> Vec<ViewSpec> {
        vec![
            ViewSpec::new(
                TEMPLATE_VIEW,
                Text::key(VIEW_TITLE),
                ViewSurface::LeftSidebar,
            )
            .with_icon("template")
            .ordered(4),
            ViewSpec::new(
                CALENDAR_VIEW,
                Text::key(CALENDAR_TITLE),
                ViewSurface::RightSidebar,
            )
            .with_icon("calendar")
            .ordered(7),
            day_spec(),
        ]
    }

    fn render_view(
        &self,
        instance: &ViewInstance,
        host: &dyn ReadApi,
    ) -> Result<UiNode, PluginError> {
        if instance.view == CALENDAR_VIEW {
            return calendar(host);
        }
        if instance.view == DAY_PAGE_VIEW {
            return day_page(instance, host);
        }
        tree(host)
    }

    fn on_action(
        &mut self,
        instance: &ViewInstance,
        action: UiAction,
        host: &mut dyn HostApi,
    ) -> Result<ViewUpdate, PluginError> {
        if instance.view == CALENDAR_VIEW {
            return calendar_action(action, host);
        }
        if instance.view == DAY_PAGE_VIEW {
            return Ok(day_action(&action));
        }
        if action.action.0 != USE {
            return Ok(ViewUpdate::None);
        }
        let Some(template) = action.payload.get(TEMPLATE).and_then(|v| v.as_str()) else {
            return Ok(ViewUpdate::None);
        };
        match host.run_command(
            NOTES_FROM_TEMPLATE,
            serde_json::json!({ TEMPLATE: template }),
        ) {
            Ok(outcome) => match outcome.effect {
                CommandEffect::Navigate { doc } => Ok(ViewUpdate::Navigate {
                    doc_id: doc.as_str().to_string(),
                }),
                _ => Ok(ViewUpdate::Replace { root: tree(host)? }),
            },
            Err(and) => Ok(ViewUpdate::Replace {
                root: UiNode::failed(Text::from(and.to_string()), None),
            }),
        }
    }
}

/// Il mese che il calendario mostra: quello salvato nello stato di vista, o
/// quello di oggi.
fn shown_month(host: &dyn ReadApi) -> Result<i64, PluginError> {
    if let Some(index) = host.view_state(SHOWN)?.and_then(|v| v.as_i64()) {
        return Ok(index);
    }
    let today = today(host)?;
    let year: i64 = today[..4].parse().unwrap_or(1970);
    let month: i64 = today[5..7].parse().unwrap_or(1);
    Ok(year * 12 + month - 1)
}

fn today_days(host: &dyn ReadApi) -> Result<i64, PluginError> {
    let iso = today(host)?;
    let y: i64 = iso[..4].parse().unwrap_or(1970);
    let m: u64 = iso[5..7].parse().unwrap_or(1);
    let d: u64 = iso[8..10].parse().unwrap_or(1);
    Ok(days_from_civil(y, m, d))
}

/// Un mese di giornaliere: restituisce `Custom { ns: "fub:calendar", payload, fallback }`
/// con i dati strutturati per il calendario della cornice (`T3`) e il fallback
/// tabellare per le shell che non conoscono il ns.
pub(super) fn calendar(host: &dyn ReadApi) -> Result<UiNode, PluginError> {
    calendar_with_notice(host, None)
}

fn calendar_with_notice(
    host: &dyn ReadApi,
    notice: Option<&'static str>,
) -> Result<UiNode, PluginError> {
    let index = shown_month(host)?;
    let (year, month) = (index.div_euclid(12), index.rem_euclid(12) as u64 + 1);
    let today_d = today_days(host)?;
    let actions = GridActions {
        day: CALENDAR_OPEN,
        toggle: CALENDAR_TOGGLE,
        prev: CALENDAR_PREV,
        next: CALENDAR_NEXT,
        today: CALENDAR_TODAY,
    };
    let mut grid = month_grid(host, year, month, today_d, &actions)?;
    grid.notice = notice;
    let fallback = calendar_tree(host, index, year, month)?;
    Ok(UiNode::new(UiKind::Custom {
        ns: CALENDAR_NS.into(),
        payload: grid.to_payload(),
        fallback: vec![fallback],
    }))
}

fn calendar_tree(
    host: &dyn ReadApi,
    index: i64,
    year: i64,
    month: u64,
) -> Result<UiNode, PluginError> {
    let locale = host.user_locale();
    let language = locale.language_base().to_string();
    let first = days_from_civil(year, month, 1);
    let length = days_in_month(year, month) as i64;
    let start = i64::from(locale.first_day_of_week.iso());
    let offset = (iso_weekday(first) - start).rem_euclid(7);
    let weeks = (offset + length + 6) / 7;
    let existing: std::collections::HashSet<DocId> =
        host.list_documents(None)?.items.into_iter().collect();
    let folder = daily_folder(host);
    let format = daily_format(host);
    let extension = crate::formats::new_note_extension(host)?;
    let today = today(host)?;
    let weekdays = if language == "it" {
        WEEKDAYS_IT
    } else {
        WEEKDAYS_EN
    };
    let months = if language == "it" {
        MONTHS_IT
    } else {
        MONTHS_EN
    };
    let mut columns = vec![TableColumn::new(Text::key(CALENDAR_WEEK))];
    for d in 0..7 {
        let name = weekdays[((start - 1 + d) % 7) as usize];
        let short: String = name.chars().take(3).collect();
        let mut column = TableColumn::new(Text::from(short));
        column.align = Align::Center;
        columns.push(column);
    }
    let rows = (0..weeks)
        .map(|week| {
            let from = first - offset + 7 * week;
            // Il numero è quello del giovedì della riga, che con la settimana
            // da lunedì è la regola ISO e con quella da domenica (o da sabato)
            // dà alla riga la settimana ISO della maggior parte dei suoi giorni.
            let thursday = (from..from + 7)
                .find(|day| iso_weekday(*day) == 4)
                .unwrap_or(from);
            let mut cells = vec![UiNode::text(Text::from(iso_week(thursday).to_string()))];
            for d in 0..7 {
                let (y, m, day) = civil_from_days(from + d);
                if m != month {
                    cells.push(UiNode::text(Text::from(String::new())));
                    continue;
                }
                let date = format!("{y:04}-{m:02}-{day:02}");
                let id = DocId::new(daily_path(&folder, &format, &date, &language, &extension));
                let intent = if existing.contains(&id) {
                    Intent::Primary
                } else {
                    Intent::Neutral
                };
                // Oggi si riconosce dal punto: il contratto non ha uno stato
                // «corrente» per un bottone, e il colore lo dice già la nota.
                let label = if date == today {
                    format!("{day}•")
                } else {
                    day.to_string()
                };
                cells.push(
                    UiNode::button(
                        Text::from(label),
                        intent,
                        ActionRef::with(CALENDAR_OPEN, serde_json::json!({ DATE: date })),
                    )
                    .with_key(date),
                );
            }
            UiNode::keyed(
                format!("week-{}", from),
                UiKind::Row {
                    cells,
                    action: None,
                },
            )
        })
        .collect();
    let title = format!("{} {year}", months[(month - 1) as usize]);
    Ok(UiNode::column(
        8,
        vec![
            UiNode::row(
                4,
                vec![
                    UiNode::button(
                        Text::key(CALENDAR_PREV),
                        Intent::Neutral,
                        ActionRef::with(CALENDAR_PREV, serde_json::Value::Null),
                    ),
                    UiNode::heading(3, Text::from(title)),
                    UiNode::button(
                        Text::key(CALENDAR_NEXT),
                        Intent::Neutral,
                        ActionRef::with(CALENDAR_NEXT, serde_json::Value::Null),
                    ),
                    UiNode::button(
                        Text::key(CALENDAR_TODAY),
                        Intent::Neutral,
                        ActionRef::with(CALENDAR_TODAY, serde_json::Value::Null),
                    ),
                ],
            )
            .with_key("calendar-bar"),
            UiNode::keyed(format!("month-{index}"), UiKind::Table { columns, rows }),
        ],
    ))
}

/// I gesti del calendario: si cambia mese ricordandolo nello stato di vista, e
/// un giorno apre (o crea) la sua giornaliera con `note.daily`, la stessa
/// strada della palette.
pub(super) fn calendar_action(
    action: UiAction,
    host: &mut dyn HostApi,
) -> Result<ViewUpdate, PluginError> {
    let step = match action.action.0.as_str() {
        CALENDAR_PREV => Some(-1),
        CALENDAR_NEXT => Some(1),
        CALENDAR_TODAY => {
            host.set_view_state(SHOWN, None)?;
            None
        }
        CALENDAR_OPEN => {
            let Some(date) = action.payload.get(DATE).and_then(|v| v.as_str()) else {
                return Ok(ViewUpdate::None);
            };
            return match host.run_command(NOTES_DAILY, serde_json::json!({ DATE: date })) {
                Ok(outcome) => match outcome.effect {
                    CommandEffect::Navigate { doc } => Ok(ViewUpdate::Navigate {
                        doc_id: doc.as_str().to_string(),
                    }),
                    _ => Ok(ViewUpdate::Replace {
                        root: calendar(host)?,
                    }),
                },
                Err(and) => Ok(ViewUpdate::Replace {
                    root: UiNode::failed(Text::from(and.to_string()), None),
                }),
            };
        }
        CALENDAR_TOGGLE => {
            let Some(task) = TaskRef::of(&action.payload) else {
                return Ok(ViewUpdate::None);
            };
            return match toggle_task(host, &task) {
                Ok(()) => Ok(ViewUpdate::None),
                Err(refusal) => Ok(ViewUpdate::Replace {
                    root: calendar_with_notice(host, Some(refusal.as_str()))?,
                }),
            };
        }
        _ => return Ok(ViewUpdate::None),
    };
    if let Some(step) = step {
        let index = shown_month(host)? + step;
        host.set_view_state(SHOWN, Some(serde_json::json!(index)))?;
    }
    Ok(ViewUpdate::Replace {
        root: calendar(host)?,
    })
}

fn tree(host: &dyn ReadApi) -> Result<UiNode, PluginError> {
    let folder = templates_folder(host);
    let mut docs: Vec<DocId> = host
        .list_documents(None)?
        .items
        .into_iter()
        // Un template è testo da inserire in una nota: vale ogni formato il
        // cui sorgente è prosa, non la sola estensione `.md`.
        .filter(|d| {
            fub_abi::rules::folders::contains(&folder, d.as_str())
                && crate::formats::understands(host, d, fub_abi::options::source::PROSE)
        })
        .collect();
    docs.sort_by(|a, b| a.as_str().cmp(b.as_str()));
    if docs.is_empty() {
        return Ok(UiNode::empty_state(Text::message(
            EMPTY,
            vec![Arg::text(FOLDER, folder.as_str())],
        )));
    }
    Ok(UiNode::list(
        docs.into_iter()
            .map(|d| {
                let title = file_name(&d);
                UiNode::list_item(
                    Text::from(title),
                    Some(Text::from(d.as_str())),
                    Some(ActionRef::with(
                        USE,
                        serde_json::json!({ TEMPLATE: d.as_str() }),
                    )),
                )
                .with_key(d.0.clone())
            })
            .collect(),
    ))
}
