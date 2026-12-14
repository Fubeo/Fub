//! Gli stili che il salvataggio aggiunge al documento: quelli predefiniti di
//! WordCraft che il documento non ha ancora. Il foglio di stile è condiviso
//! fra le copie del documento, e si copia soltanto quando ne manca uno.

use std::sync::Arc;

use wordcraft_doc::{StyleKind, StyleSheet};

/// Lo stile di titolo del livello: quello del documento se c'è, altrimenti
/// quello predefinito di WordCraft, aggiunto al documento.
pub(crate) fn heading_style(styles: &mut Arc<StyleSheet>, level: u8) -> Option<String> {
    let id = format!("Heading{level}");
    if styles.get(&id).is_some() {
        return Some(id);
    }
    if let Some(found) = styles
        .styles
        .iter()
        .find(|s| s.kind == StyleKind::Paragraph && s.para.outline_level == Some(level - 1))
    {
        return Some(found.id.clone());
    }
    builtin_style(styles, &id)
}

/// `id` nel documento, copiato dagli stili predefiniti di WordCraft (con la
/// catena da cui deriva) se il documento non lo ha; `None` se non c'è nemmeno
/// fra quelli.
pub(crate) fn builtin_style(styles: &mut Arc<StyleSheet>, id: &str) -> Option<String> {
    if styles.get(id).is_some() {
        return Some(id.to_string());
    }
    let builtin = StyleSheet::builtin();
    builtin.get(id)?;
    let mut missing: Vec<&str> = vec![id];
    while let Some(next) = missing.pop() {
        if styles.get(next).is_some() {
            continue;
        }
        let Some(style) = builtin.get(next) else {
            continue;
        };
        missing.extend(style.based_on.as_deref());
        missing.extend(style.linked.as_deref());
        missing.extend(style.next.as_deref());
        Arc::make_mut(styles).upsert(style.clone());
    }
    Some(id.to_string())
}
