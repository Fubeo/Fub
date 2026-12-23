//! Trova nel documento (T27): dove sta un testo, senza spostare la selezione.
//!
//! Il comando `edit.find` del motore cerca in una storia sola e sceglie il
//! primo risultato: qui serve l'elenco di tutto il documento, per dire «n di
//! m» e segnare i risultati sulla carta mentre la persona scrive ancora nel
//! campo. La ricerca è la stessa del motore, quindi ciò che si conta è ciò
//! che `edit.replaceAll` sostituisce: nel testo, nelle note, nelle caselle,
//! nelle intestazioni e nei piè di pagina che si vedono, con lo stesso modo
//! di trattare maiuscole, accenti e testo tolto in revisione.

use serde::Deserialize;
use serde_json::{json, Value};
use wordcraft_doc::{Path, Pos, StoryRef};
use wordcraft_engine::layout::DocLayout;
use wordcraft_engine::{Selection, Session};

use crate::api::Failure;

/// Quanti risultati arrivano al più, coi loro rettangoli; `total` li conta tutti.
pub const MAX_HITS: usize = 1000;
/// Il testo da cercare, in byte al più.
pub const MAX_QUERY_BYTES: usize = 4096;

/// La domanda: il testo e, se c'è, la posizione da cui si comincia.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct FindRequest {
    pub text: String,
    #[serde(default)]
    pub from: Option<Pos>,
}

/// Dove sta `text`: `{"hits": [{"start", "end", "rects"}], "total", "next"}`.
///
/// - `hits`: in ordine di lettura, prima il testo con le sue note e caselle,
///   poi intestazioni e piè di pagina; `rects` è `[[pagina, x, y, w, h], …]`
///   in punti. Ciò che si ripete su più pagine (un'intestazione) ha i
///   rettangoli della pagina dove il motore lo trova per primo;
/// - `next`: il primo risultato da `from` in poi, nella sua storia e nelle
///   seguenti; il primo di tutti se dopo non ce n'è, nullo senza risultati.
///
/// La selezione e la ricerca della sessione restano quelle di prima. Il
/// comando si chiama dal registro e non con `run`, che chiuderebbe la
/// battitura in corso e i formati in attesa al cursore.
pub fn hits(
    session: &mut Session,
    layout: &DocLayout,
    req: &FindRequest,
) -> Result<Value, Failure> {
    if req.text.is_empty() {
        return Ok(json!({ "hits": [], "total": 0, "next": null }));
    }
    let registry = session.registry.clone();
    let spec = registry
        .get("edit.find")
        .ok_or_else(|| Failure::new("command", "`edit.find` is missing"))?;
    let params = json!({
        "text": req.text, "special": false, "matchCase": false, "wholeWord": false,
        "regex": false, "wildcards": false, "matchPrefix": false, "matchSuffix": false,
        "ignorePunct": false, "ignoreSpace": false,
    });
    let before = (session.sel.clone(), session.find.clone());
    let mut found: Vec<(Pos, Pos)> = Vec::new();
    let mut outcome = Ok(());
    let stories = session.doc.shown_stories();
    for story in &stories {
        session.sel = Selection::caret(Pos {
            story: *story,
            path: Path::default(),
            off: 0,
        });
        if let Err(error) = (spec.run)(session, &params) {
            outcome = Err(error);
            break;
        }
        found.append(&mut session.find.results);
    }
    (session.sel, session.find) = before;
    outcome?;

    let rank = |story: StoryRef| stories.iter().position(|s| *s == story);
    let next = req
        .from
        .as_ref()
        .and_then(|from| {
            let here = rank(from.story)?;
            found.iter().position(|(a, _)| match rank(a.story) {
                Some(at) if at == here => a >= from,
                Some(at) => at > here,
                None => false,
            })
        })
        .filter(|at| *at < MAX_HITS)
        .or(if found.is_empty() { None } else { Some(0) });
    let mut page = 0;
    let list: Vec<Value> = found
        .iter()
        .take(MAX_HITS)
        .map(|(a, b)| {
            let rects = layout.selection_rects(&session.doc, a, b, page);
            // Il testo va avanti con le pagine: la prossima ricerca parte da qui.
            if let (StoryRef::Body, Some((at, _))) = (a.story, rects.first()) {
                page = *at;
            }
            let rects: Vec<Value> = rects
                .into_iter()
                .map(|(page, r)| {
                    let r = crate::clicks::turned(layout, page, r, a.story);
                    json!([page, r.x, r.y, r.w, r.h])
                })
                .collect();
            json!({ "start": a, "end": b, "rects": rects })
        })
        .collect();
    Ok(json!({ "hits": list, "total": found.len(), "next": next }))
}
