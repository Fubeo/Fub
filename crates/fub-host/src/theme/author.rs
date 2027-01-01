//! I nomi che l'autore di un tema ha scritto e che nessuno leggerebbe.
//!
//! Un CSS con un altro nome e un campo del manifest con una lettera sbagliata
//! non rompono niente: il tema passa le porte e non fa ciò che chi lo scrive
//! si aspetta. Nella cartella di chi lo scrive (installata o collegata) si
//! dicono per nome; un tema già installato o del catalogo non passa da qui.

use super::*;

/// I fogli di un tema: gli unici CSS che Fub legge dalla radice.
const SHEETS: [&str; 3] = ["sheet-light.css", "sheet-dark.css", "skin.css"];

/// I campi facoltativi del manifest. Uno obbligatorio scritto male manca, e lo
/// dice già la lettura del manifest.
const OPTIONAL_FIELDS: [&str; 5] = ["motion", "settings", "extends", "fonts", "icons"];

/// Rifiuta la cartella che porta un nome di troppo, dicendo quale e quello
/// giusto. `root` è una radice canonica che ha un manifest.
pub(super) fn reject_unread_names(root: &Utf8Path, id: &str) -> Result<(), ThemeError> {
    let path = root.join("manifest.json");
    let raw = read_theme_text(&path, root, id, MAX_THEME_MANIFEST_BYTES, true)?
        .expect("required manifest was checked by read_theme_text");
    let value: serde_json::Value = serde_json::from_str(&raw)
        .map_err(|error| ThemeError::Malformed(format!("not JSON: {error}")))?;
    for field in value.as_object().into_iter().flat_map(|map| map.keys()) {
        if let Some(right) = misspelled(field) {
            return Err(ThemeError::Malformed(format!(
                "manifest field `{field}` is not read: did you mean `{right}`?"
            )));
        }
    }

    let entries =
        std::fs::read_dir(root).map_err(|error| ThemeError::Io(format!("{root}: {error}")))?;
    let mut strays = Vec::new();
    for entry in entries {
        let entry = entry.map_err(|error| ThemeError::Io(format!("{root}: {error}")))?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.to_ascii_lowercase().ends_with(".css")
            && !name.starts_with('.')
            && !SHEETS.contains(&name.as_str())
        {
            strays.push(name);
        }
    }
    // L'ordine della cartella è quello del disco: il motivo non deve cambiare.
    strays.sort();
    match strays.first() {
        Some(name) => Err(ThemeError::Malformed(format!(
            "`{name}` is not read: the stylesheets of a theme are `sheet-light.css`, \
             `sheet-dark.css` and `skin.css`"
        ))),
        None => Ok(()),
    }
}

/// Il campo facoltativo che `field` voleva essere, se non lo è già.
fn misspelled(field: &str) -> Option<&'static str> {
    if OPTIONAL_FIELDS.contains(&field) {
        return None;
    }
    OPTIONAL_FIELDS
        .into_iter()
        .find(|known| one_slip_apart(field, known))
}

/// Al più un errore fra i due nomi: una lettera in più, in meno o cambiata.
fn one_slip_apart(a: &str, b: &str) -> bool {
    let (a, b): (Vec<char>, Vec<char>) = (a.chars().collect(), b.chars().collect());
    let same = a.iter().zip(&b).take_while(|(x, y)| x == y).count();
    match a.len().cmp(&b.len()) {
        std::cmp::Ordering::Equal => a[(same + 1).min(a.len())..] == b[(same + 1).min(b.len())..],
        std::cmp::Ordering::Greater => a.len() == b.len() + 1 && a[same + 1..] == b[same..],
        std::cmp::Ordering::Less => b.len() == a.len() + 1 && b[same + 1..] == a[same..],
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Un campo facoltativo nuovo del manifest entra in [`OPTIONAL_FIELDS`]:
    /// senza, il suo nome scritto male passerebbe in silenzio, e il suo nome
    /// giusto potrebbe somigliare a un altro.
    #[test]
    fn every_optional_manifest_field_is_known() {
        let raw = serde_json::json!({
            "id": "a.b", "name": "A", "version": "1.0.0", "engine": "theme-2",
            "lights": ["light"], "asset_namespace": "theme://a.b/",
        });
        let fub_abi::theme::ThemeManifest {
            id: _,
            name: _,
            version: _,
            engine: _,
            lights: _,
            asset_namespace: _,
            // I facoltativi: gli stessi nomi di `OPTIONAL_FIELDS`.
            motion: _,
            settings: _,
            extends: _,
            fonts: _,
            icons: _,
        } = serde_json::from_value(raw).expect("the other fields are optional");
        for field in OPTIONAL_FIELDS {
            assert_eq!(misspelled(field), None);
        }
    }

    #[test]
    fn only_near_names_are_misspelled() {
        assert_eq!(misspelled("extend"), Some("extends"));
        assert_eq!(misspelled("Icons"), Some("icons"));
        assert_eq!(misspelled("fonta"), Some("fonts"));
        assert_eq!(misspelled("motions"), Some("motion"));
        for other in ["id", "name", "author", "description", "homepage", "", "é"] {
            assert_eq!(misspelled(other), None, "{other}");
        }
    }
}
