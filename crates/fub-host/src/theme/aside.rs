//! I temi messi da parte da una sostituzione che non è finita, e il loro
//! ritorno.
//!
//! [`swap_theme`](super::install::swap_theme) sposta il tema vecchio sotto un
//! nome `.tmp-old-` e solo dopo dà il suo nome al nuovo: se Fub si ferma fra i
//! due spostamenti (o se il disco rifiuta anche il ritorno), sotto l'id non
//! c'è più niente e l'unica copia del tema sta in una voce che la scansione
//! salta. Qui torna al suo posto, all'avvio.

use super::*;

/// Il prefisso del tema vecchio messo da parte da una sostituzione: l'unica
/// copia, se la sostituzione non è finita.
pub(super) const ASIDE_PREFIX: &str = ".tmp-old-";

/// Rimette al suo posto ogni tema rimasto da parte il cui id non è più
/// installato. Se sotto l'id c'è già qualcosa la copia da parte resta dov'è;
/// se le copie dello stesso tema sono più d'una torna la più recente.
///
/// Un guasto si scrive nel log e non ferma l'avvio. Il lucchetto del tema
/// tiene fuori una sostituzione di questo processo; un altro processo di Fub
/// colto fra i suoi due spostamenti troverebbe il vecchio già tornato e la sua
/// sostituzione fallirebbe, senza perdere niente.
pub(crate) fn restore_set_aside(config_dir: &Utf8Path) {
    let themes = crate::config::themes_dir(config_dir);
    let root = match open_themes_root(config_dir, themes.file_name().unwrap_or("themes")) {
        Ok(Some(root)) => root,
        Ok(None) => return,
        Err(error) => {
            tracing::warn!(target: "fub.host", "themes set aside not looked for: {error}");
            return;
        }
    };
    for (name, id) in set_aside(&root) {
        let _guard = lock_theme(config_dir, &id);
        match root.dir.symlink_metadata(&id) {
            Err(error) if error.kind() == io::ErrorKind::NotFound => {}
            _ => continue,
        }
        match root.dir.rename(&name, &root.dir, &id) {
            Ok(()) => tracing::info!(
                target: "fub.host",
                "theme `{id}` put back from {}: its replacement was not finished",
                root.path.join(&name)
            ),
            Err(error) => tracing::warn!(
                target: "fub.host",
                "{}: the theme `{id}` set aside could not go back: {error}",
                root.path.join(&name)
            ),
        }
    }
}

/// Toglie le copie da parte del tema `id`, appena disinstallato: altrimenti
/// [`restore_set_aside`] lo farebbe tornare al prossimo avvio. Va chiamata
/// sotto il lucchetto del tema. Un guasto si scrive nel log.
pub(super) fn discard_set_aside(root: &files::ThemesRoot, id: &str) {
    for (name, _) in set_aside(root).into_iter().filter(|(_, of)| of == id) {
        if let Err(error) = remove_entry(root, &name) {
            tracing::warn!(
                target: "fub.host",
                "{}: the copy of an uninstalled theme could not be removed: {error}",
                root.path.join(&name)
            );
        }
    }
}

/// Le cartelle da parte col tema che contengono, dalla più recente. Una voce
/// di cui non si legge l'id non si sa di chi sia: resta dov'è.
fn set_aside(root: &files::ThemesRoot) -> Vec<(String, String)> {
    let Ok(entries) = root.dir.entries() else {
        return Vec::new();
    };
    let mut found: Vec<(u128, String, String)> = entries
        .flatten()
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
        .filter_map(|entry| {
            let name = entry.file_name().into_string().ok()?;
            let stamp = name.strip_prefix(ASIDE_PREFIX)?.rsplit('-').next()?;
            let stamp = stamp.parse().ok()?;
            let id = id_inside(&root.path.join(&name))?;
            Some((stamp, name, id))
        })
        .collect();
    found.sort_by(|left, right| right.cmp(left));
    found.into_iter().map(|(_, name, id)| (name, id)).collect()
}

/// L'id scritto nel manifest di una cartella da parte. Basta l'id, non un
/// manifest valido: un tema rotto torna rotto com'era, e la scansione lo dice.
fn id_inside(dir: &Utf8Path) -> Option<String> {
    let path = dir.join("manifest.json");
    let text = read_theme_text(&path, dir, "(aside)", MAX_THEME_MANIFEST_BYTES, true).ok()??;
    let manifest: serde_json::Value = serde_json::from_str(&text).ok()?;
    let id = manifest.get("id")?.as_str()?;
    (check_id(id).is_ok() && id != SERIES_ID).then(|| id.to_owned())
}
