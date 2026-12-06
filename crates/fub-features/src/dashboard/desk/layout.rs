//! L'ordine e la persistenza dei riquadri della Scrivania (`dashboard/desk.rs`).

use super::*;
use fub_abi::error::PluginError;
use fub_abi::settings::SettingValue;
use fub_abi::traits::{HostApi, ReadApi};

/// I riquadri mostrati, nell'ordine dell'impostazione: gli id sconosciuti
/// fuori, i doppioni una volta sola.
pub fn shown_tiles(host: &dyn ReadApi) -> Result<Vec<Tile>, PluginError> {
    let ids = match host.setting(DESK_TILES_KEY) {
        Ok(SettingValue::List(ids)) => ids,
        // Chiave non dichiarata (un host senza le impostazioni della
        // Scrivania) o di un altro tipo: valgono tutti i riquadri, in ordine.
        _ => return Ok(Tile::ALL.to_vec()),
    };
    Ok(tiles_of(&ids))
}

pub(super) fn tiles_of(ids: &[String]) -> Vec<Tile> {
    let mut out: Vec<Tile> = Vec::new();
    for tile in ids.iter().filter_map(|id| Tile::from_id(id)) {
        if !out.contains(&tile) {
            out.push(tile);
        }
    }
    out
}

/// L'ordine dopo aver portato `tile` al posto `to` (contato nell'ordine di
/// prima, tagliato agli estremi). Un riquadro tolto non si sposta.
pub fn moved(tiles: &[Tile], tile: Tile, to: usize) -> Vec<Tile> {
    let mut out = tiles.to_vec();
    let Some(from) = out.iter().position(|t| *t == tile) else {
        return out;
    };
    let item = out.remove(from);
    out.insert(to.min(out.len()), item);
    out
}

pub(super) fn write_tiles(host: &mut dyn HostApi, tiles: &[Tile]) -> Result<(), PluginError> {
    host.set_setting(
        DESK_TILES_KEY,
        SettingValue::List(tiles.iter().map(|tile| tile.id().to_string()).collect()),
    )
}

// ---------------------------------------------------------------------------
// Il disegno
// ---------------------------------------------------------------------------

