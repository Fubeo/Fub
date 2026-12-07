//! L'ordine a due colonne e la persistenza dei riquadri della Scrivania (`dashboard/desk.rs`).

use super::*;
use fub_abi::error::PluginError;
use fub_abi::settings::SettingValue;
use fub_abi::traits::{HostApi, ReadApi};

/// Le due colonne predefinite: a sinistra Appuntate, Compiti e Base; a destra
/// Recenti e Il mese.
pub(super) fn default_columns() -> [Vec<Tile>; 2] {
    [
        vec![Tile::Pinned, Tile::Tasks, Tile::Base],
        vec![Tile::Recent, Tile::Month],
    ]
}

/// La lista predefinita scritta in `desk.tiles`, col separatore `"|"`.
pub(super) fn default_setting_list() -> Vec<String> {
    let [left, right] = default_columns();
    let mut out: Vec<String> = left.into_iter().map(|t| t.id().to_string()).collect();
    out.push(COLUMN_MARK.to_string());
    out.extend(right.into_iter().map(|t| t.id().to_string()));
    out
}

/// Legge le due colonne dall'impostazione `desk.tiles`.
pub(super) fn columns(host: &dyn ReadApi) -> Result<[Vec<Tile>; 2], PluginError> {
    let ids = match host.setting(DESK_TILES_KEY) {
        Ok(SettingValue::List(ids)) => ids,
        // Chiave non dichiarata (un host senza le impostazioni della
        // Scrivania) o di un altro tipo: valgono le colonne predefinite.
        _ => return Ok(default_columns()),
    };
    Ok(columns_of(&ids))
}

/// Decodifica una lista di id in due colonne.
/// - Con `"|"`: il primo separatore divide sinistra e destra; altri `"|"` si
///   ignorano.
/// - Senza `"|"` (valori di prima di T5): ogni riquadro va nella sua colonna
///   di serie, mantenendo l'ordine scritto.
/// - Id sconosciuti fuori; doppioni: vale il primo.
pub(super) fn columns_of(ids: &[String]) -> [Vec<Tile>; 2] {
    let has_mark = ids.iter().any(|s| s == COLUMN_MARK);
    let mut cols: [Vec<Tile>; 2] = [Vec::new(), Vec::new()];
    let mut seen: Vec<Tile> = Vec::new();
    let mut side = 0usize;
    for raw in ids {
        if raw == COLUMN_MARK {
            side = 1;
            continue;
        }
        let Some(tile) = Tile::from_id(raw) else {
            continue;
        };
        if seen.contains(&tile) {
            continue;
        }
        seen.push(tile);
        let col = if has_mark { side } else { tile.default_col() };
        cols[col].push(tile);
    }
    cols
}

/// I riquadri mostrati, in fila (colonna di sinistra, poi colonna di destra).
pub fn shown_tiles(host: &dyn ReadApi) -> Result<Vec<Tile>, PluginError> {
    let [mut left, right] = columns(host)?;
    left.extend(right);
    Ok(left)
}

#[cfg(test)]
pub(super) fn tiles_of(ids: &[String]) -> Vec<Tile> {
    let [mut left, right] = columns_of(ids);
    left.extend(right);
    left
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

/// Sposta `tile` nella colonna `col` (o resta nella sua se `None`) al posto
/// `to` (contato nella colonna d'arrivo dopo averlo tolto da quella di
/// partenza; oltre la fine va in fondo). Un riquadro tolto non si sposta.
pub(super) fn move_tile(
    cols: &[Vec<Tile>; 2],
    tile: Tile,
    col: Option<usize>,
    to: usize,
) -> [Vec<Tile>; 2] {
    let mut out = cols.clone();
    let found = (0..2).find_map(|c| out[c].iter().position(|t| *t == tile).map(|i| (c, i)));
    let Some((from_col, from_idx)) = found else {
        return out;
    };
    let item = out[from_col].remove(from_idx);
    let target_col = col.unwrap_or(from_col).min(1);
    let idx = to.min(out[target_col].len());
    out[target_col].insert(idx, item);
    out
}

/// Scrive sempre le due colonne col separatore `"|"`, anche quando la destra è
/// vuota (`["pinned", "|"]`).
pub(super) fn write_columns(
    host: &mut dyn HostApi,
    cols: &[Vec<Tile>; 2],
) -> Result<(), PluginError> {
    let mut out: Vec<String> = cols[0].iter().map(|t| t.id().to_string()).collect();
    out.push(COLUMN_MARK.to_string());
    out.extend(cols[1].iter().map(|t| t.id().to_string()));
    host.set_setting(DESK_TILES_KEY, SettingValue::List(out))
}
