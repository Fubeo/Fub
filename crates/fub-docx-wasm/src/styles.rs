//! Ciò che `styles.list` del motore non dice e la galleria degli stili
//! disegna: l'aspetto di ogni stile, risolto lungo la sua catena
//! («basato su») fino ai valori del documento, e lo stile che segue.
//!
//! Il motore dà per ogni stile solo il suo id, il nome e il tipo; la
//! galleria mostra ogni nome nel suo carattere, e il modulo «Modifica lo
//! stile» parte dai valori che lo stile ha davvero. Risolverli qui, nel
//! worker, evita di ripetere nel client le regole di ECMA-376 §17.7.2.

use serde_json::{json, Value};
use wordcraft_doc::props::LineSpacing;
use wordcraft_doc::{CharProps, ParaProps, StyleKind, StyleSheet, TextColor};

/// Aggiunge a ogni stile di `list` (la risposta di `styles.list`) `"next"`,
/// l'id dello stile del paragrafo dopo (o `null`), e, per uno stile di
/// paragrafo o di carattere, `"look"`: `{"font", "size", "bold", "italic",
/// "caps", "color"}` (il colore `"RRGGBB"` o `null` per automatico) e, solo
/// per il paragrafo, `"spaceBefore"`, `"spaceAfter"` in punti e
/// `"lineSpacing"` (il multiplo, o `null` per un'interlinea in punti).
pub(crate) fn describe(sheet: &StyleSheet, list: &mut Value) {
    let Value::Array(list) = list else { return };
    for entry in list {
        let Some(id) = entry["id"].as_str().map(str::to_string) else {
            continue;
        };
        let Some(style) = sheet.get(&id) else {
            continue;
        };
        let look = match style.kind {
            StyleKind::Paragraph => Some(paragraph_look(sheet, &id)),
            StyleKind::Character => Some(character_look(sheet, &id)),
            StyleKind::Table | StyleKind::Numbering => None,
        };
        let next = style.next.clone();
        if let Value::Object(map) = entry {
            map.insert("next".into(), json!(next));
            if let Some(look) = look {
                map.insert("look".into(), look);
            }
        }
    }
}

fn char_look(
    sheet: &StyleSheet,
    para_style: Option<&str>,
    chr: &CharProps,
) -> serde_json::Map<String, Value> {
    let c = sheet.resolve_char(para_style, chr);
    let color = match c.color {
        TextColor::Rgb(rgb) => json!(rgb.hex()),
        TextColor::Auto => Value::Null,
    };
    let mut look = serde_json::Map::new();
    look.insert("font".into(), json!(c.font));
    look.insert("size".into(), json!(c.size));
    look.insert("bold".into(), json!(c.bold));
    look.insert("italic".into(), json!(c.italic));
    look.insert("caps".into(), json!(c.caps));
    look.insert("color".into(), color);
    look
}

fn paragraph_look(sheet: &StyleSheet, id: &str) -> Value {
    let mut look = char_look(sheet, Some(id), &CharProps::default());
    let p = sheet.resolve_para(&ParaProps {
        style: Some(id.to_string()),
        ..ParaProps::default()
    });
    let spacing = match p.line_spacing {
        LineSpacing::Multiple(v) => json!(v),
        LineSpacing::AtLeast(_) | LineSpacing::Exactly(_) => Value::Null,
    };
    look.insert("spaceBefore".into(), json!(p.space_before));
    look.insert("spaceAfter".into(), json!(p.space_after));
    look.insert("lineSpacing".into(), spacing);
    Value::Object(look)
}

fn character_look(sheet: &StyleSheet, id: &str) -> Value {
    let chr = CharProps {
        style: Some(id.to_string()),
        ..CharProps::default()
    };
    Value::Object(char_look(sheet, None, &chr))
}
