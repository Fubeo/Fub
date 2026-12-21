//! La vista Web del motore, per il modo Scrittura dell'editor dei documenti:
//! una pagina sola, alta quanto il testo, con la colonna larga quanto il
//! riquadro la lascia, ma mai più del testo della pagina stampata.
//!
//! Il comando `view.webLayout` del ponte porta `{"width"}`: la colonna di
//! testo più larga che il riquadro concede, in punti. Il ponte ne fa la
//! larghezza della pagina Web del motore (`ViewState::web_width`), che ha
//! margini suoi di 18 punti a sinistra e a destra (`reflow_sect` di
//! `wordcraft-layout`). Senza `width` la colonna è quella della pagina.
//! La vista non si salva nel file: è dell'editor, non del documento.

use serde_json::{json, Value};
use wordcraft_engine::{CmdError, Session};
use wordcraft_layout::ViewMode;

/// La colonna più stretta: sotto, una riga non tiene una parola lunga.
pub const MIN_COLUMN: f32 = 160.0;
/// I margini della pagina Web del motore, sinistro più destro.
pub const WEB_MARGINS: f32 = 36.0;

/// La larghezza della pagina Web per una colonna di `width` punti al più.
pub fn web_width(session: &Session, width: Option<f32>) -> f32 {
    let text = session
        .doc
        .sections()
        .first()
        .map(|(_, s)| s.page_w - s.margin_left - s.margin_right - s.gutter)
        .filter(|w| w.is_finite() && *w > 0.0)
        .unwrap_or(f32::INFINITY);
    let column = width.map_or(text, |w| w.min(text));
    // Senza sezioni e senza larghezza: il testo di un foglio Letter.
    let column = if column.is_finite() { column } else { 468.0 };
    column.max(MIN_COLUMN) + WEB_MARGINS
}

/// `view.webLayout` con la sua larghezza. Già nella vista Web cambia solo la
/// larghezza: l'impaginazione si rifà per la colonna nuova, e i paragrafi
/// che il motore tiene da parte restano (il comando del motore li butta).
pub fn web_layout(session: &mut Session, params: &Value) -> Result<Value, CmdError> {
    let width = match params.get("width") {
        None | Some(Value::Null) => None,
        Some(v) => match v.as_f64() {
            Some(w) if w.is_finite() && w > 0.0 => Some(w as f32),
            _ => {
                return Err(CmdError::Params(
                    "width must be a positive number of points".into(),
                ))
            }
        },
    };
    session.view.web_width = web_width(session, width);
    if session.view.mode == ViewMode::Web && !session.view.read_mode {
        return Ok(
            json!({"mode": session.view.mode, "readMode": false, "width": session.view.web_width}),
        );
    }
    let mut result = session.run("view.webLayout", &json!({}))?;
    result["width"] = json!(session.view.web_width);
    Ok(result)
}
