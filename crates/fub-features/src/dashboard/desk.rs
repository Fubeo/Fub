//! La Scrivania (E17): una vista dell'area principale fatta di riquadri —
//! appuntate, recenti, compiti di oggi, una Base scelta, il mese — che si
//! tolgono, si rimettono e si ordinano.
//!
//! # Chi possiede che cosa
//!
//! - **L'ordine e i riquadri tolti** sono un'impostazione del vault
//!   ([`DESK_TILES_KEY`]): l'elenco dei riquadri mostrati, nell'ordine. Un
//!   riquadro che non c'è è tolto; un id che questa versione non conosce si
//!   ignora, e un doppione conta una volta sola. La Base scelta è
//!   [`DESK_BASE_KEY`], il path del suo file.
//! - **Il disegno di un riquadro** è un `UiNode` di oggi: il titolo, la riga
//!   di comandi, il contenuto. La riga di comandi è un `Custom` del ns
//!   [`DESK_TILE_NS`]: una shell che lo conosce ci disegna la maniglia da
//!   trascinare, i tasti Ctrl Maiusc ↑↓ e «Togli»; una che non lo conosce
//!   disegna il ripiego, tre bottoni con le stesse azioni. Il payload porta
//!   **un'azione già pronta per ogni posto** in cui il riquadro può andare
//!   (`moves`), così la shell non scrive niente in un payload: sceglie quale
//!   azione premere.
//! - **I dati** passano dal canale di tutti: l'organizzazione (le appuntate),
//!   l'anagrafe (le recenti, le Basi), l'indice (i compiti che scadono oggi),
//!   il modello di quelle note. Una Base si disegna col `Custom` che la shell
//!   sa già disegnare in una nota (`fub:base`).
//!
//! La vista non scrive niente fuori dalle sue due impostazioni. Si ridisegna
//! all'apertura, a ogni evento dell'indice e quando cambia un'impostazione:
//! mai per battuta.

use fub_abi::error::PluginError;
use fub_abi::settings::{SettingKind, SettingSpec, SettingValue};
use fub_abi::text::Text;
use fub_abi::traits::{HostApi, ReadApi, ViewInstance, ViewSpec, ViewSurface};
use fub_abi::ui::{ActionRef, Intent, UiAction, UiKind, UiNode, UiValue, ViewUpdate};
use serde_json::json;

/// Id della `ViewSpec` della Scrivania.
pub const DESK_VIEW: &str = "desk";
/// Il ns del nodo `Custom` della Scrivania intera (`piano/cornice-margine`, T5).
pub const DESK_NS: &str = "fub:desk";
/// Il ns della riga di comandi di un riquadro: la maniglia, i tasti, «Togli».
pub const DESK_TILE_NS: &str = "fub:desk-tile";
/// Il separatore fra colonna sinistra e colonna destra in `desk.tiles`.
pub(super) const COLUMN_MARK: &str = "|";
/// I riquadri mostrati, nell'ordine (vault).
pub const DESK_TILES_KEY: &str = "desk.tiles";
/// Il path della Base del riquadro «Base» (vault); vuoto = nessuna.
pub const DESK_BASE_KEY: &str = "desk.base";
/// Il ns con cui la shell disegna una Base incorporata.
const BASE_NS: &str = "fub:base";
/// Il comando che apre (o crea) la giornaliera di un giorno: di `template`.
const NOTE_DAILY: &str = "note.daily";

/// Quante righe mostra un elenco: le altre si contano.
pub const DESK_ROWS: usize = 8;
/// Quante note con un compito di oggi si leggono: leggere un modello costa, e
/// la vista si ridisegna a ogni salvataggio.
pub const DESK_TASK_NOTES: u32 = 20;
/// Quante Basi offre la scelta.
pub const DESK_BASE_CHOICES: usize = 200;

const DAY_MS: i64 = 86_400_000;

// --- i gesti ----------------------------------------------------------------

const A_MOVE: &str = "desk.move";
const A_HIDE: &str = "desk.hide";
const A_SHOW: &str = "desk.show";
const A_OPEN: &str = "desk.open";
const A_DAY: &str = "desk.day";
const A_BASE: &str = "desk.base";
const A_TOGGLE: &str = "desk.toggle";
const A_MONTH_PREV: &str = "desk.month.prev";
const A_MONTH_NEXT: &str = "desk.month.next";
const A_MONTH_TODAY: &str = "desk.month.today";
const DESK_MONTH_KEY: &str = "desk.month";
const EXCERPT_MAX_BYTES: u64 = 1_048_576;
const EXCERPT_MAX_CHARS: usize = 96;
const F_BASE: &str = "base";
const P_TILE: &str = "tile";
const P_COL: &str = "col";
const P_TO: &str = "to";
const P_DOC: &str = "doc";
const P_DATE: &str = "date";

// --- le stringhe --------------------------------------------------------------

pub(super) const S_TITLE: &str = "desk.title";
const S_EMPTY: &str = "desk.empty";
const S_EMPTY_DETAIL: &str = "desk.empty.detail";
const S_HIDDEN: &str = "desk.hidden";
const S_UP: &str = "desk.up";
const S_DOWN: &str = "desk.down";
const S_HIDE: &str = "desk.hide";
const S_MORE: &str = "desk.more";
const S_MORE_ONE: &str = "desk.more.one";
const S_TASKS_MORE: &str = "desk.tasks.more";
const S_TASKS_MORE_ONE: &str = "desk.tasks.more.one";
const S_PINNED_NONE: &str = "desk.pinned.none";
const S_PINNED_NONE_DETAIL: &str = "desk.pinned.none.detail";
const S_RECENT_NONE: &str = "desk.recent.none";
const S_TASKS_NONE: &str = "desk.tasks.none";
const S_TASKS_UNSERVED: &str = "desk.tasks.unserved";
const S_TASKS_FAILED: &str = "desk.tasks.failed";
const S_BAD_COLUMN: &str = "desk.error.bad_column";
const S_TILE_FAILED: &str = "desk.tile.failed";
const S_TASKS_UNREAD: &str = "desk.tasks.unread";
const S_TASKS_UNREAD_ONE: &str = "desk.tasks.unread.one";
const S_BASE_CHOOSE: &str = "desk.base.choose";
const S_BASE_UNSET: &str = "desk.base.unset";
const S_BASE_NONE: &str = "desk.base.none";
const S_BASE_NONE_DETAIL: &str = "desk.base.none.detail";
const S_BASE_MISSING: &str = "desk.base.missing";
const S_BASE_MISSING_DETAIL: &str = "desk.base.missing.detail";
const S_BASE_NO_FILES: &str = "desk.base.no_files";
const S_BASE_NO_FILES_DETAIL: &str = "desk.base.no_files.detail";
const S_BASE_OPEN: &str = "desk.base.open";
const S_SETTINGS_GROUP: &str = "desk.settings.group";
const S_TILES_SETTING: &str = "desk.settings.tiles";
const S_TILES_SETTING_DESC: &str = "desk.settings.tiles.desc";
const S_BASE_SETTING: &str = "desk.settings.base";
const S_BASE_SETTING_DESC: &str = "desk.settings.base.desc";

/// Un riquadro della Scrivania. L'ordine di dichiarazione è quello di chi non
/// ha mai toccato niente.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Tile {
    Pinned,
    Recent,
    Tasks,
    Base,
    Month,
}

impl Tile {
    pub const ALL: [Tile; 5] = [
        Tile::Pinned,
        Tile::Recent,
        Tile::Tasks,
        Tile::Base,
        Tile::Month,
    ];

    /// L'id scritto nell'impostazione: non cambia mai.
    pub fn id(self) -> &'static str {
        match self {
            Tile::Pinned => "pinned",
            Tile::Recent => "recent",
            Tile::Tasks => "tasks",
            Tile::Base => "base",
            Tile::Month => "month",
        }
    }

    pub fn from_id(id: &str) -> Option<Tile> {
        Tile::ALL.into_iter().find(|tile| tile.id() == id)
    }

    fn title(self) -> Text {
        Text::key(format!("desk.tile.{}", self.id()))
    }

    /// La colonna di serie del riquadro: sinistra (0) Appuntate, Compiti, Base;
    /// destra (1) Recenti, Il mese.
    pub(super) fn default_col(self) -> usize {
        match self {
            Tile::Pinned | Tile::Tasks | Tile::Base => 0,
            Tile::Recent | Tile::Month => 1,
        }
    }
}

/// La dichiarazione: nell'area principale, senza parametri, quindi si apre
/// dalla palette, dal menu Vista e dalla barra.
pub(super) fn spec() -> ViewSpec {
    ViewSpec::new(DESK_VIEW, Text::key(S_TITLE), ViewSurface::Main).with_icon("dashboard")
}

/// Le due impostazioni della Scrivania, del vault e scrivibili dalla vista.
pub fn settings() -> Vec<SettingSpec> {
    vec![
        SettingSpec::new(
            DESK_TILES_KEY,
            Text::key(S_TILES_SETTING),
            SettingKind::List {
                default: layout::default_setting_list(),
            },
        )
        .describing(Text::key(S_TILES_SETTING_DESC))
        .grouped(Text::key(S_SETTINGS_GROUP))
        .program_writable(),
        SettingSpec::new(
            DESK_BASE_KEY,
            Text::key(S_BASE_SETTING),
            SettingKind::Text {
                default: String::new(),
            },
        )
        .describing(Text::key(S_BASE_SETTING_DESC))
        .grouped(Text::key(S_SETTINGS_GROUP))
        .program_writable(),
    ]
}

mod layout;
mod strings;
#[cfg(test)]
mod tests;
mod tile_tasks;
mod tiles;

use layout::{columns, move_tile, write_columns};
pub use layout::{moved, shown_tiles};
pub(super) use strings::strings;
use tiles::{shown_month, tile_data, today, TileData, VaultEntries};

/// La Scrivania intera: nodo `Custom` `fub:desk` con il proprio albero di
/// ripiego per le shell che non lo conoscono.
pub(super) fn render(instance: &ViewInstance, host: &dyn ReadApi) -> Result<UiNode, PluginError> {
    render_with_notice(instance, host, None)
}

fn render_with_notice(
    instance: &ViewInstance,
    host: &dyn ReadApi,
    notice: Option<&str>,
) -> Result<UiNode, PluginError> {
    let cols = columns(host)?;
    let mut flat: Vec<(Tile, usize, usize)> = Vec::with_capacity(cols[0].len() + cols[1].len());
    for (col_idx, col) in cols.iter().enumerate() {
        for (row_idx, tile) in col.iter().enumerate() {
            flat.push((*tile, col_idx, row_idx));
        }
    }
    let today = today(host);
    let entries = VaultEntries::new(host);
    // I conteggi di testata (`late`, `today_open`) si calcolano una volta per
    // render anche se l'utente ha tolto il riquadro «Compiti di oggi».
    let tasks_all = tile_tasks::collect(host, today);
    let head_late = tasks_all.late_count;
    let head_today_open = tasks_all.today_open;
    let mut tasks_slot = Some(tasks_all);

    let mut per_tile: std::collections::HashMap<Tile, TileData> = std::collections::HashMap::new();
    for &(tile, _, _) in &flat {
        let built =
            tile_data(tile, host, &entries, today, &mut tasks_slot).unwrap_or_else(|_| TileData {
                n: None,
                data: json!({ "failed": true }),
                fallback: vec![UiNode::text(Text::key(S_TILE_FAILED))],
            });
        per_tile.insert(tile, built);
    }

    let mut children = Vec::new();
    if flat.is_empty() {
        children.push(UiNode::keyed(
            "desk-empty",
            UiKind::EmptyState {
                title: Text::key(S_EMPTY),
                detail: Some(Text::key(S_EMPTY_DETAIL)),
                action: None,
            },
        ));
    } else {
        let targets: Vec<(usize, usize)> = flat.iter().map(|&(_, c, i)| (c, i)).collect();
        let frames = flat
            .iter()
            .enumerate()
            .map(|(at, &(tile, _, _))| {
                let body = per_tile
                    .get_mut(&tile)
                    .map(|d| std::mem::take(&mut d.fallback))
                    .unwrap_or_default();
                frame(instance, tile, at, &targets, body)
            })
            .collect::<Vec<_>>();
        children.push(UiNode::keyed(
            "desk-board",
            UiKind::Stack {
                dir: fub_abi::ui::Axis::Row,
                gap: 12,
                children: frames,
            },
        ));
    }
    let shown_set: Vec<Tile> = flat.iter().map(|&(t, _, _)| t).collect();
    let hidden: Vec<Tile> = Tile::ALL
        .into_iter()
        .filter(|tile| !shown_set.contains(tile))
        .collect();
    if !hidden.is_empty() {
        let mut row = vec![UiNode::text(Text::key(S_HIDDEN))];
        row.extend(hidden.iter().map(|tile| {
            UiNode::button(
                tile.title(),
                Intent::Neutral,
                ActionRef::with(A_SHOW, json!({ P_TILE: tile.id() })),
            )
            .with_key(format!("desk-show:{}", tile.id()))
        }));
        children.push(UiNode::keyed(
            "desk-hidden",
            UiKind::Stack {
                dir: fub_abi::ui::Axis::Row,
                gap: 6,
                children: row,
            },
        ));
    }
    let fallback = UiNode::column(12, children);
    let payload = desk_payload(
        instance,
        host,
        &cols,
        &hidden,
        &per_tile,
        today,
        head_late,
        head_today_open,
        notice,
    )?;
    Ok(UiNode::new(UiKind::Custom {
        ns: DESK_NS.into(),
        payload,
        fallback: vec![fallback],
    }))
}

#[allow(clippy::too_many_arguments)]
fn desk_payload(
    instance: &ViewInstance,
    host: &dyn ReadApi,
    cols: &[Vec<Tile>; 2],
    hidden: &[Tile],
    per_tile: &std::collections::HashMap<Tile, TileData>,
    today_days: i64,
    head_late: usize,
    head_today_open: usize,
    notice: Option<&str>,
) -> Result<serde_json::Value, PluginError> {
    let today_iso = fub_abi::rules::tasks::iso_day(today_days);
    let week = crate::calendar_grid::iso_week(today_days);
    let locale = host.user_locale();
    let folder = crate::daily_note::daily_folder(host);
    let format = crate::daily_note::daily_format(host);
    let ext = crate::formats::new_note_extension(host)?;
    let path =
        crate::daily_note::daily_path(&folder, &format, &today_iso, locale.language_base(), &ext);
    let daily_doc = fub_abi::DocId::new(&path);
    let daily = if host.document_revision(&daily_doc).is_ok() {
        let title = path
            .rsplit('/')
            .next()
            .unwrap_or(&path)
            .strip_suffix(&format!(".{ext}"))
            .unwrap_or(&path)
            .to_string();
        Some(json!({ "doc": path, "title": title }))
    } else {
        None
    };

    let cols_json: Vec<Vec<serde_json::Value>> = (0..2)
        .map(|col_idx| {
            cols[col_idx]
                .iter()
                .map(|tile| {
                    let drop: Vec<Vec<ActionRef>> = (0..2)
                        .map(|target_col| {
                            let slots = if target_col == col_idx {
                                cols[target_col].len()
                            } else {
                                cols[target_col].len() + 1
                            };
                            (0..slots)
                                .map(|to| {
                                    ActionRef::with(
                                        A_MOVE,
                                        json!({ P_TILE: tile.id(), P_COL: target_col, P_TO: to }),
                                    )
                                })
                                .collect()
                        })
                        .collect();
                    let td = per_tile.get(tile);
                    json!({
                        "tile": tile.id(),
                        "hide": ActionRef::with(A_HIDE, json!({ P_TILE: tile.id() })),
                        "drop": drop,
                        "n": td.and_then(|d| d.n.clone()),
                        "data": td.map(|d| d.data.clone()).unwrap_or_else(|| json!(null)),
                    })
                })
                .collect()
        })
        .collect();

    let hidden_json: Vec<serde_json::Value> = hidden
        .iter()
        .map(|tile| {
            json!({
                "tile": tile.id(),
                "show": [
                    ActionRef::with(A_SHOW, json!({ P_TILE: tile.id(), P_COL: 0 })),
                    ActionRef::with(A_SHOW, json!({ P_TILE: tile.id(), P_COL: 1 })),
                ],
            })
        })
        .collect();

    let mut out = json!({
        "v": 1,
        "desk": instance.instance,
        "head": {
            "today": today_iso,
            "week": week,
            "daily": daily,
            "daily_action": ActionRef::with(A_DAY, json!({ P_DATE: today_iso })),
            "late": head_late,
            "today_open": head_today_open,
        },
        "cols": cols_json,
        "hidden": hidden_json,
    });
    if let Some(code) = notice {
        out["notice"] = json!(code);
    }
    Ok(out)
}

/// Un riquadro: la testata (titolo e comandi) e il contenuto. La chiave
/// `desk:<id>` è la stessa che il payload dei comandi nomina (`frame`): è
/// l'elemento che la shell tratta come riquadro.
fn frame(
    instance: &ViewInstance,
    tile: Tile,
    at: usize,
    targets: &[(usize, usize)],
    body: Vec<UiNode>,
) -> UiNode {
    let key = format!("desk:{}", tile.id());
    let count = targets.len();
    let moves: Vec<ActionRef> = targets
        .iter()
        .map(|&(col, to)| {
            ActionRef::with(A_MOVE, json!({ P_TILE: tile.id(), P_COL: col, P_TO: to }))
        })
        .collect();
    let hide = ActionRef::with(A_HIDE, json!({ P_TILE: tile.id() }));
    let mut fallback = Vec::new();
    if at > 0 {
        fallback.push(UiNode::button(
            Text::key(S_UP),
            Intent::Neutral,
            moves[at - 1].clone(),
        ));
    }
    if at + 1 < count {
        fallback.push(UiNode::button(
            Text::key(S_DOWN),
            Intent::Neutral,
            moves[at + 1].clone(),
        ));
    }
    fallback.push(UiNode::button(
        Text::key(S_HIDE),
        Intent::Neutral,
        hide.clone(),
    ));
    let commands = UiNode::keyed(
        format!("{key}:commands"),
        UiKind::Custom {
            ns: DESK_TILE_NS.into(),
            payload: json!({
                "desk": instance.instance,
                "frame": key,
                "tile": tile.id(),
                "at": at,
                "moves": moves,
                "hide": hide,
            }),
            fallback,
        },
    );
    let head = UiNode::keyed(
        format!("{key}:head"),
        UiKind::Stack {
            dir: fub_abi::ui::Axis::Row,
            gap: 8,
            children: vec![UiNode::heading(3, tile.title()), commands],
        },
    );
    let mut children = vec![head];
    children.extend(body);
    UiNode::keyed(
        key,
        UiKind::Stack {
            dir: fub_abi::ui::Axis::Column,
            gap: 6,
            children,
        },
    )
}

fn parse_col(payload: &serde_json::Value) -> Result<Option<usize>, PluginError> {
    let Some(val) = payload.get(P_COL) else {
        return Ok(None);
    };
    if val.is_null() {
        return Ok(None);
    }
    match val.as_u64() {
        Some(0) => Ok(Some(0)),
        Some(1) => Ok(Some(1)),
        _ => Err(PluginError::BadArgs(Text::key(S_BAD_COLUMN))),
    }
}

/// Un gesto della Scrivania. Cambiare l'ordine, togliere, rimettere e scegliere
/// la Base scrivono l'impostazione e ridisegnano; aprire porta alla nota; un
/// giorno del mese passa da `note.daily`.
pub(super) fn action(
    instance: &ViewInstance,
    action: UiAction,
    host: &mut dyn HostApi,
) -> Result<ViewUpdate, PluginError> {
    let tile = action
        .payload
        .get(P_TILE)
        .and_then(|v| v.as_str())
        .and_then(Tile::from_id);
    match action.action.0.as_str() {
        A_MOVE => {
            let col = parse_col(&action.payload)?;
            let (Some(tile), Some(to)) = (tile, action.payload.get(P_TO).and_then(|v| v.as_u64()))
            else {
                return Ok(ViewUpdate::None);
            };
            let cols = columns(host)?;
            let next = move_tile(&cols, tile, col, usize::try_from(to).unwrap_or(usize::MAX));
            if next != cols {
                write_columns(host, &next)?;
            }
        }
        A_HIDE => {
            let Some(tile) = tile else {
                return Ok(ViewUpdate::None);
            };
            let mut cols = columns(host)?;
            let before = cols.clone();
            cols[0].retain(|t| *t != tile);
            cols[1].retain(|t| *t != tile);
            if cols != before {
                write_columns(host, &cols)?;
            }
        }
        A_SHOW => {
            let col = parse_col(&action.payload)?;
            let Some(tile) = tile else {
                return Ok(ViewUpdate::None);
            };
            let mut cols = columns(host)?;
            if !cols[0].contains(&tile) && !cols[1].contains(&tile) {
                let target = col.unwrap_or_else(|| tile.default_col());
                cols[target].push(tile);
                write_columns(host, &cols)?;
            }
        }
        A_BASE => {
            let chosen = action
                .fields
                .iter()
                .find(|f| f.field == F_BASE)
                .and_then(|f| match &f.value {
                    UiValue::Text(path) => Some(path.clone()),
                    UiValue::Choices(paths) => paths.first().cloned(),
                    _ => None,
                });
            let Some(chosen) = chosen else {
                return Ok(ViewUpdate::None);
            };
            host.set_setting(DESK_BASE_KEY, SettingValue::Text(chosen))?;
        }
        A_OPEN => {
            return Ok(match action.payload.get(P_DOC).and_then(|v| v.as_str()) {
                Some(doc) => ViewUpdate::Navigate {
                    doc_id: doc.to_string(),
                },
                None => ViewUpdate::None,
            });
        }
        A_DAY => {
            let Some(date) = action.payload.get(P_DATE).and_then(|v| v.as_str()) else {
                return Ok(ViewUpdate::None);
            };
            let outcome = host.run_command(NOTE_DAILY, json!({ P_DATE: date }))?;
            if let fub_abi::command::CommandEffect::Navigate { doc } = outcome.effect {
                return Ok(ViewUpdate::Navigate {
                    doc_id: doc.as_str().to_string(),
                });
            }
        }
        A_TOGGLE => {
            let Some(task) = crate::due_tasks::TaskRef::of(&action.payload) else {
                return Ok(ViewUpdate::None);
            };
            match crate::due_tasks::toggle_task(host, &task) {
                Ok(()) => return Ok(ViewUpdate::None),
                Err(refusal) => {
                    let code = match refusal {
                        crate::due_tasks::Refusal::Changed => "changed",
                        crate::due_tasks::Refusal::ReadOnly => "read_only",
                        crate::due_tasks::Refusal::Failed => "failed",
                    };
                    return Ok(ViewUpdate::Replace {
                        root: render_with_notice(instance, host, Some(code))?,
                    });
                }
            }
        }
        A_MONTH_PREV | A_MONTH_NEXT => {
            let today_days = today(host);
            let (y, m) = shown_month(host, today_days);
            let cur = y * 12 + (m as i64 - 1);
            let step = crate::calendar_grid::month_step(&action.payload);
            let next = if action.action.0 == A_MONTH_PREV {
                cur - step
            } else {
                cur + step
            };
            host.set_view_state(DESK_MONTH_KEY, Some(json!(next)))?;
        }
        A_MONTH_TODAY => {
            host.set_view_state(DESK_MONTH_KEY, None)?;
        }
        _ => return Ok(ViewUpdate::None),
    }
    Ok(ViewUpdate::Replace {
        root: render(instance, host)?,
    })
}
