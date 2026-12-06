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
use fub_abi::traits::{HostApi, ReadApi, ViewInstance, ViewSpec, ViewSurface};
use fub_abi::text::Text;
use fub_abi::ui::{ActionRef, Intent, UiAction, UiKind, UiNode, UiValue, ViewUpdate};
use serde_json::json;

/// Id della `ViewSpec` della Scrivania.
pub const DESK_VIEW: &str = "desk";
/// Il ns della riga di comandi di un riquadro: la maniglia, i tasti, «Togli».
pub const DESK_TILE_NS: &str = "fub:desk-tile";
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
const F_BASE: &str = "base";
const P_TILE: &str = "tile";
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
const S_PINNED_NONE: &str = "desk.pinned.none";
const S_PINNED_NONE_DETAIL: &str = "desk.pinned.none.detail";
const S_RECENT_NONE: &str = "desk.recent.none";
const S_TASKS_NONE: &str = "desk.tasks.none";
const S_TASKS_UNSERVED: &str = "desk.tasks.unserved";
const S_TASKS_FAILED: &str = "desk.tasks.failed";
const S_TILE_FAILED: &str = "desk.tile.failed";
const S_TASKS_UNREAD: &str = "desk.tasks.unread";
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
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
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
                default: Tile::ALL.iter().map(|tile| tile.id().to_string()).collect(),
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

/// Le stringhe della Scrivania, da unire al catalogo del componente.

mod layout;
mod strings;
mod tiles;
#[cfg(test)]
mod tests;

pub use layout::{moved, shown_tiles};
pub(super) use strings::strings;
use layout::write_tiles;
use tiles::{tile_body, today, VaultEntries};

/// La Scrivania intera.
pub(super) fn render(instance: &ViewInstance, host: &dyn ReadApi) -> Result<UiNode, PluginError> {
    let tiles = shown_tiles(host)?;
    let today = today(host);
    let entries = VaultEntries::new(host);
    let mut children = Vec::new();
    if tiles.is_empty() {
        children.push(UiNode::keyed(
            "desk-empty",
            UiKind::EmptyState {
                title: Text::key(S_EMPTY),
                detail: Some(Text::key(S_EMPTY_DETAIL)),
                action: None,
            },
        ));
    } else {
        let count = tiles.len();
        let frames = tiles
            .iter()
            .enumerate()
            .map(|(at, tile)| {
                // Un riquadro che non si legge lo dice dentro di sé: gli altri
                // si vedono lo stesso, e lui si può spostare o togliere.
                let body = tile_body(*tile, host, &entries, today)
                    .unwrap_or_else(|_| vec![UiNode::text(Text::key(S_TILE_FAILED))]);
                frame(instance, *tile, at, count, body)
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
    let hidden: Vec<Tile> = Tile::ALL
        .into_iter()
        .filter(|tile| !tiles.contains(tile))
        .collect();
    if !hidden.is_empty() {
        let mut row = vec![UiNode::text(Text::key(S_HIDDEN))];
        row.extend(hidden.into_iter().map(|tile| {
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
    Ok(UiNode::column(12, children))
}

/// Un riquadro: la testata (titolo e comandi) e il contenuto. La chiave
/// `desk:<id>` è la stessa che il payload dei comandi nomina (`frame`): è
/// l'elemento che la shell tratta come riquadro.
fn frame(
    instance: &ViewInstance,
    tile: Tile,
    at: usize,
    count: usize,
    body: Vec<UiNode>,
) -> UiNode {
    let key = format!("desk:{}", tile.id());
    let moves: Vec<ActionRef> = (0..count)
        .map(|to| ActionRef::with(A_MOVE, json!({ P_TILE: tile.id(), P_TO: to })))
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
            let (Some(tile), Some(to)) = (tile, action.payload.get(P_TO).and_then(|v| v.as_u64()))
            else {
                return Ok(ViewUpdate::None);
            };
            let tiles = shown_tiles(host)?;
            let next = moved(&tiles, tile, usize::try_from(to).unwrap_or(usize::MAX));
            if next != tiles {
                write_tiles(host, &next)?;
            }
        }
        A_HIDE => {
            let Some(tile) = tile else {
                return Ok(ViewUpdate::None);
            };
            let mut tiles = shown_tiles(host)?;
            tiles.retain(|t| *t != tile);
            write_tiles(host, &tiles)?;
        }
        A_SHOW => {
            let Some(tile) = tile else {
                return Ok(ViewUpdate::None);
            };
            let mut tiles = shown_tiles(host)?;
            if !tiles.contains(&tile) {
                tiles.push(tile);
                write_tiles(host, &tiles)?;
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
        _ => return Ok(ViewUpdate::None),
    }
    Ok(ViewUpdate::Replace {
        root: render(instance, host)?,
    })
}

