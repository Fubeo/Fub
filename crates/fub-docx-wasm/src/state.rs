//! Lo stato dei comandi in un punto del documento: ciò che il vassoio
//! del documento (T27) mostra premuto, spento o col suo valore, letto in
//! una chiamata sola dopo ogni comando o cambio di selezione.
//!
//! Il formato dei caratteri è quello di `format.state` del motore; il
//! paragrafo, la cronologia, «Registra» e la cella si leggono qui dalla
//! sessione; le voci spente sono gli id che il motore non lascerebbe
//! partire adesso ([`Session::why_disabled`]). Il perché del motore (in
//! inglese, non stabile) non esce: il vassoio dice il suo, voce per voce.

use serde_json::{json, Value};
use wordcraft_doc::props::LineSpacing;
use wordcraft_doc::section::NumFormat;
use wordcraft_doc::Align;
use wordcraft_engine::Session;

use crate::commands;

/// Quanti id si possono chiedere in una volta.
pub const MAX_STATE_IDS: usize = 256;

/// Il paragrafo del cursore: allineamento, elenco, rientro e interlinea.
fn paragraph(s: &Session) -> Value {
    let Some(p) = s.doc.para_at(&s.sel.focus) else {
        return Value::Null;
    };
    let r = s.doc.styles.resolve_para(&p.props);
    let align = match r.align {
        Align::Left => "left",
        Align::Center => "center",
        Align::Right => "right",
        Align::Justify | Align::Distribute => "justify",
    };
    // Un elenco puntato o numerato; `num` 0 toglie quello dello stile.
    let list = r.numbering.as_ref().filter(|n| n.num != 0).map(|n| {
        let bullet = s
            .doc
            .numbering
            .level(n.num, n.level)
            .is_some_and(|l| l.format == NumFormat::Bullet);
        if bullet {
            "bullet"
        } else {
            "number"
        }
    });
    let spacing = match r.line_spacing {
        LineSpacing::Multiple(v) => json!(v),
        LineSpacing::AtLeast(_) | LineSpacing::Exactly(_) => Value::Null,
    };
    json!({
        "align": align,
        "list": list,
        "level": r.numbering.as_ref().map_or(0, |n| n.level),
        "indent": r.indent_left,
        "lineSpacing": spacing,
    })
}

/// Annulla e Ripeti non hanno una regola `enabled` nel motore: si spengono
/// qui quando la cronologia non ha un passo da fare.
fn history_off(s: &Session, id: &str) -> bool {
    match id {
        "edit.undo" => !s.can_undo(),
        "edit.redo" => !s.can_redo(),
        _ => false,
    }
}

/// Lo stato per il vassoio: `{"format", "para", "undo", "redo", "track",
/// "table", "selection", "disabled"}`. `ids` sono le voci da provare: un
/// id fuori dall'elenco del ponte risulta spento.
pub fn of(s: &Session, ids: &[String]) -> Value {
    let disabled: Vec<&str> = ids
        .iter()
        .filter(|id| !commands::allowed(id) || s.why_disabled(id).is_some() || history_off(s, id))
        .map(String::as_str)
        .collect();
    json!({
        "format": wordcraft_engine::cmd::format::state(s),
        "para": paragraph(s),
        "undo": s.can_undo(),
        "redo": s.can_redo(),
        "track": s.doc.settings.track_changes,
        "table": s.sel.focus.path.cell().is_some(),
        "selection": s.sel.anchor != s.sel.focus,
        "disabled": disabled,
    })
}
