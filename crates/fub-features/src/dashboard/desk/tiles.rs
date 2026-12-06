//! I contenuti dei riquadri della Scrivania (`dashboard/desk.rs`).

use super::strings::{MONTH_KEYS, WEEKDAY_KEYS};
use super::*;
use crate::due_tasks::due_on;
use fub_abi::error::PluginError;
use fub_abi::locale::{civil_from_days, days_from_civil, days_in_month};
use fub_abi::query::{DueBound, QueryExpr, QueryPredicate};
use fub_abi::rules::tasks::iso_day;
use fub_abi::settings::SettingValue;
use fub_abi::text::{Arg, Text};
use fub_abi::traits::{EntryKind, Excerpts, IndexQuery, IndexResult, Page, PropertySelect, ReadApi, VaultEntry};
use fub_abi::ui::{ActionRef, Align, Intent, TableColumn, UiNode, UiOption};
use fub_abi::DocId;
use serde_json::json;

pub(super) fn tile_body(
    tile: Tile,
    host: &dyn ReadApi,
    entries: &VaultEntries<'_>,
    today: i64,
) -> Result<Vec<UiNode>, PluginError> {
    match tile {
        Tile::Pinned => pinned(host),
        Tile::Recent => recent(host, entries.get()?),
        Tile::Tasks => Ok(tasks(host, today)),
        Tile::Base => base(host, entries.get()?),
        Tile::Month => Ok(month(host, today)),
    }
}

/// Le voci del vault, lette **una volta** per ridisegno e solo se un riquadro
/// le guarda: i Recenti e la Base partono dalla stessa anagrafe, e la
/// Scrivania si ridisegna a ogni salvataggio. Una lettura fallita la vedono
/// tutti e due, come prima la vedeva ognuno con la sua.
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

fn open(doc: &DocId) -> Option<ActionRef> {
    Some(ActionRef::with(A_OPEN, json!({ P_DOC: doc.as_str() })))
}

/// La cartella di una nota, come sottotitolo; niente alla radice.
fn folder(doc: &DocId) -> Option<Text> {
    let path = doc.as_str();
    path.rfind('/')
        .map(|slash| Text::from(path[..slash].to_string()))
}

fn note_row(doc: &DocId, subtitle: Option<Text>, key: String) -> UiNode {
    UiNode::list_item(Text::from(doc.page_name().to_string()), subtitle, open(doc))
        .with_key(key)
        .dragging_document(doc.clone())
}

/// Le righe, al più [`DESK_ROWS`], e la riga che conta le altre.
fn rows(items: Vec<UiNode>, total: usize) -> Vec<UiNode> {
    let shown = items.len();
    let mut out = vec![UiNode::list(items)];
    if total > shown {
        out.push(UiNode::text(Text::message(
            S_MORE,
            vec![count(total - shown)],
        )));
    }
    out
}

fn count(n: usize) -> Arg {
    Arg::int("count", i64::try_from(n).unwrap_or(i64::MAX))
}

pub(super) fn empty(title: &str, detail: Option<Text>) -> UiNode {
    UiNode::new(UiKind::EmptyState {
        title: Text::key(title),
        detail,
        action: None,
    })
}

// --- Appuntate ----------------------------------------------------------------

fn pinned(host: &dyn ReadApi) -> Result<Vec<UiNode>, PluginError> {
    let organization = match host.query_index(IndexQuery::Organization)? {
        IndexResult::Organization(organization) => organization,
        other => return crate::dashboard::unexpected_result("organization", other),
    };
    if organization.pinned.is_empty() {
        return Ok(vec![empty(
            S_PINNED_NONE,
            Some(Text::key(S_PINNED_NONE_DETAIL)),
        )]);
    }
    let total = organization.pinned.len();
    let items = organization
        .pinned
        .iter()
        .take(DESK_ROWS)
        .map(|path| {
            let doc = DocId::new(path.clone());
            note_row(&doc, folder(&doc), format!("pinned:{path}"))
        })
        .collect();
    Ok(rows(items, total))
}

// --- Recenti ------------------------------------------------------------------

fn recent(host: &dyn ReadApi, entries: &[VaultEntry]) -> Result<Vec<UiNode>, PluginError> {
    let documents: Vec<&VaultEntry> = entries
        .iter()
        .filter(|entry| entry.kind == EntryKind::Document)
        .collect();
    if documents.is_empty() {
        return Ok(vec![empty(S_RECENT_NONE, None)]);
    }
    let locale = host.user_locale();
    let rows_shown = most_recent(documents, DESK_ROWS)
        .into_iter()
        .map(|entry| {
            note_row(
                &entry.id,
                Some(Text::from(locale.format_timestamp(entry.mtime))),
                format!("recent:{}", entry.id.as_str()),
            )
        })
        .collect();
    // Le recenti non si contano: «e altre 3.000» non direbbe niente.
    Ok(vec![UiNode::list(rows_shown)])
}

/// Le `n` voci più recenti, la più recente in cima; a parità di data il path
/// decide, così l'ordine non salta da un ridisegno all'altro. I path sono
/// unici, quindi l'ordine è totale: scegliere le prime `n` e ordinare solo
/// quelle dà le stesse righe dell'ordinamento di tutto il vault, in tempo
/// lineare invece di `N log N`.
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

// --- Compiti di oggi --------------------------------------------------------------

fn tasks(host: &dyn ReadApi, today: i64) -> Vec<UiNode> {
    let bound = DueBound {
        date: iso_day(today),
        inclusive: true,
    };
    let answer = host.query_index(IndexQuery::Documents {
        matching: QueryExpr::of(QueryPredicate::TaskDue {
            min: Some(bound.clone()),
            max: Some(bound),
        }),
        sort: None,
        select: PropertySelect::None,
        page: Some(Page {
            offset: 0,
            limit: DESK_TASK_NOTES,
        }),
        excerpts: Excerpts::Omit,
    });
    let notes = match answer.and_then(IndexResult::documents) {
        Ok(notes) => notes,
        // La scadenza la valuta l'indice di ricerca: spento lui, il riquadro
        // lo dice, e gli altri funzionano.
        Err(PluginError::Unserved(_)) => return vec![UiNode::text(Text::key(S_TASKS_UNSERVED))],
        Err(_) => return vec![UiNode::text(Text::key(S_TASKS_FAILED))],
    };
    let mut found = Vec::new();
    for hit in &notes.items {
        // Una nota cestinata fra la domanda e la lettura non ha compiti.
        if let Ok(model) = host.read_model(&hit.doc) {
            found.extend(due_on(&model, &hit.doc, today));
        }
    }
    found.sort_by(|a, b| a.doc.cmp(&b.doc).then(a.at.cmp(&b.at)));
    if found.is_empty() && notes.total == 0 {
        return vec![empty(S_TASKS_NONE, None)];
    }
    let total = found.len();
    let items = found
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
    let mut out = if total == 0 {
        vec![empty(S_TASKS_NONE, None)]
    } else {
        rows(items, total)
    };
    let unread = (notes.total as usize).saturating_sub(notes.items.len());
    if unread > 0 {
        out.push(UiNode::text(Text::message(
            S_TASKS_UNREAD,
            vec![count(unread)],
        )));
    }
    out
}

// --- Base -------------------------------------------------------------------------

fn base(host: &dyn ReadApi, entries: &[VaultEntry]) -> Result<Vec<UiNode>, PluginError> {
    let chosen = match host.setting(DESK_BASE_KEY) {
        Ok(SettingValue::Text(path)) => path.trim().to_string(),
        // Chiave non dichiarata: nessuna Base scelta.
        _ => String::new(),
    };
    let bases = bases_among(entries, |id| is_base(host, id));
    let exists = !chosen.is_empty() && bases.iter().any(|id| id.as_str() == chosen);
    let mut out = Vec::new();
    if exists {
        let doc = DocId::new(chosen.clone());
        out.push(UiNode::keyed(
            format!("base:{chosen}"),
            UiKind::Custom {
                ns: BASE_NS.into(),
                payload: json!({ "base": chosen }),
                fallback: vec![UiNode::list_item(
                    Text::from(doc.page_name().to_string()),
                    Some(Text::key(S_BASE_OPEN)),
                    open(&doc),
                )],
            },
        ));
    } else if bases.is_empty() {
        out.push(empty(
            S_BASE_NO_FILES,
            Some(Text::key(S_BASE_NO_FILES_DETAIL)),
        ));
        return Ok(out);
    } else if chosen.is_empty() {
        out.push(empty(S_BASE_NONE, Some(Text::key(S_BASE_NONE_DETAIL))));
    } else {
        let name = DocId::new(chosen.clone()).page_name().to_string();
        out.push(empty(
            S_BASE_MISSING,
            Some(Text::message(
                S_BASE_MISSING_DETAIL,
                vec![Arg::text("name", name)],
            )),
        ));
    }
    // In testa «Nessuna»: senza, una tendina senza scelta mostrerebbe la
    // prima Base come se fosse quella scelta, e sceglierla non direbbe niente.
    let mut options = vec![UiOption::new("", Text::key(S_BASE_UNSET))];
    options.extend(
        bases
            .iter()
            .take(DESK_BASE_CHOICES)
            .map(|id| UiOption::new(id.as_str(), Text::from(id.as_str().to_string()))),
    );
    // La Base scelta resta fra le scelte anche oltre il tetto.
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
    Ok(out)
}

/// L'id del formato Base (`fub_format_base::model::BASE_FORMAT_ID`, che qui
/// non si importa: la Scrivania non dipende dalla feature `base`).
const BASE_FORMAT: &str = "base";

/// Una Base è ciò che il formato Base rivendica: lo decide il registro dei
/// formati sul nome, come per i comandi della Base, e non una regola sua.
/// Senza il formato Base nel vault, nessun file è una Base.
fn is_base(host: &dyn ReadApi, id: &DocId) -> bool {
    host.format_of(id)
        .is_some_and(|format| format.descriptor.id == BASE_FORMAT)
}

/// Le Base fra le voci, in ordine di path.
///
/// `format_of` è una domanda sul nome risolta sull'estensione
/// ([`ReadApi::format_of`]): la si fa una volta per estensione e non per ogni
/// file del vault, che a ogni ridisegno clonava descrittore e capacità del
/// formato per migliaia di note. La chiave è quella di [`extension_key`].
pub(super) fn bases_among(entries: &[VaultEntry], mut is_base: impl FnMut(&DocId) -> bool) -> Vec<DocId> {
    let mut answered: std::collections::HashMap<(Option<&str>, bool), bool> =
        std::collections::HashMap::new();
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

/// Ciò che di un nome decide il suo formato: due nomi con la stessa chiave
/// hanno la stessa estensione per ogni lettura ragionevole di «estensione».
/// Il registro del kernel prende ciò che segue l'ultimo punto del path
/// (`rsplit_once('.')`, poi in minuscolo); chi la prendesse solo dal nome del
/// file, e senza i file nascosti (`.base` non ha estensione), la deduce dal
/// secondo campo: il punto sta nel nome, con qualcosa prima e dopo. La chiave
/// non abbassa le maiuscole, così regge anche un registro che le distingua.
fn extension_key(id: &str) -> (Option<&str>, bool) {
    let after_dot = id.rsplit_once('.').map(|(_, ext)| ext);
    let name = id.rsplit('/').next().unwrap_or(id);
    let in_name = name
        .rsplit_once('.')
        .is_some_and(|(stem, ext)| !stem.is_empty() && !ext.is_empty());
    (after_dot, in_name)
}

// --- Il mese --------------------------------------------------------------------

/// Il mese di oggi: le settimane cominciano dal primo giorno del locale, oggi
/// è in evidenza, e un giorno apre (o crea) la sua giornaliera con
/// `note.daily`, la stessa strada del calendario.
fn month(host: &dyn ReadApi, today: i64) -> Vec<UiNode> {
    let (year, month, _) = civil_from_days(today);
    let first = days_from_civil(year, month, 1);
    let length = days_in_month(year, month) as i64;
    let start = i64::from(host.user_locale().first_day_of_week.iso());
    let offset = (iso_weekday(first) - start).rem_euclid(7);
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

/// Il giorno della settimana ISO (lunedì = 1) di un giorno dall'epoca, che era
/// un giovedì.
pub(super) fn iso_weekday(day: i64) -> i64 {
    (day + 3).rem_euclid(7) + 1
}

// ---------------------------------------------------------------------------
// I gesti
// ---------------------------------------------------------------------------

