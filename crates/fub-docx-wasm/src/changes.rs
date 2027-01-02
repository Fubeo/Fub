//! Le revisioni fuori dal corpo: note, caselle, intestazioni e piè di pagina.
//! L'elenco e i passi del motore guardano soltanto il corpo, ma «Accetta tutte»
//! le risolve ovunque: qui si aggiungono quelle che si vedono.

use std::sync::Arc;

use serde::Deserialize;
use serde_json::Value;
use wordcraft_doc::{Pos, StoryRef};
use wordcraft_engine::{Selection, Session};

/// Dove comincia e dove finisce una revisione.
pub(crate) type Span = (Pos, Pos);

/// Le revisioni delle altre storie che si vedono, nell'ordine di lettura e nella
/// stessa forma: il motore legge ogni storia al posto del corpo, in una copia
/// senza le revisioni degli stili e della sezione, che sono del documento.
pub(crate) fn outside(s: &mut Session) -> Vec<Value> {
    // Un documento senza revisioni non si percorre.
    if s.doc.revisions.is_empty() {
        return Vec::new();
    }
    let stories = s.doc.shown_stories();
    let parts: Vec<u32> = stories
        .into_iter()
        .filter_map(|story| match story {
            StoryRef::Part(id) => Some(id),
            StoryRef::Body => None,
        })
        .collect();
    if parts.is_empty() {
        return Vec::new();
    }
    // La funzione del comando, non `Session::run`: vedi [`crate::state::changes`].
    let Some(run) = s.registry.get("review.changes").map(|spec| spec.run) else {
        return Vec::new();
    };
    let mut copy = s.doc.clone();
    copy.last_section.fmt_change = None;
    if (copy.styles.styles.iter()).any(|st| st.para_change.is_some() || st.chr_change.is_some()) {
        for style in &mut Arc::make_mut(&mut copy.styles).styles {
            style.para_change = None;
            style.chr_change = None;
        }
    }
    let real = std::mem::replace(&mut s.doc, copy);
    let mut out = Vec::new();
    for id in parts {
        let Some(part) = real.parts.get(&id) else {
            continue;
        };
        s.doc.body.clone_from(&part.blocks);
        let Ok(Value::Array(list)) = run(s, &Value::Null) else {
            continue;
        };
        for mut change in list {
            let story = serde_json::json!(StoryRef::Part(id));
            change["start"]["story"] = story.clone();
            change["end"]["story"] = story;
            out.push(change);
        }
    }
    s.doc = real;
    out
}

fn spans(list: &[Value]) -> Vec<Span> {
    let end = |change: &Value, key: &str| Pos::deserialize(&change[key]).ok();
    list.iter()
        .filter_map(|c| Some((end(c, "start")?, end(c, "end")?)))
        .collect()
}

/// Dove sta ogni revisione del documento: il corpo, poi il resto.
pub(crate) fn all(s: &mut Session) -> Vec<Span> {
    let mut list = crate::state::changes(s);
    list.extend(spans(&outside(s)));
    list
}

/// La revisione fuori dal corpo dove porta il passo avanti o indietro dalla
/// selezione; `None` se il passo è del motore, che fra quelle del corpo sceglie
/// da sé e da un'altra storia va alla prima o all'ultima.
pub(crate) fn step(s: &mut Session, forward: bool) -> Option<Selection> {
    let outside = spans(&outside(s));
    if outside.is_empty() {
        return None;
    }
    let (from, to) = s.sel.ordered();
    let after = |(a, b): &Span| *a >= to && (*a > from || *b > to);
    let before = |(a, b): &Span| *b <= from && (*b < to || *a < from);
    let body = crate::state::changes(s);
    let found = if from.story == StoryRef::Body {
        let stays = if forward {
            body.iter().any(after)
        } else {
            body.iter().any(before)
        };
        if stays {
            return None;
        }
        None
    } else {
        // Le storie vanno nell'ordine di lettura, non in quello dei loro numeri.
        let order = s.doc.shown_stories();
        let rank = |story: StoryRef| order.iter().position(|x| *x == story);
        let here = rank(from.story);
        if forward {
            (outside.iter()).find(|c| rank(c.0.story) > here || c.0.story == from.story && after(c))
        } else {
            (outside.iter().rev())
                .find(|c| rank(c.0.story) < here || c.0.story == from.story && before(c))
        }
    };
    let found = match found {
        Some(found) => found,
        None if from.story != StoryRef::Body && !body.is_empty() => return None,
        None if forward => outside.first()?,
        None => outside.last()?,
    };
    Some(Selection {
        anchor: found.0.clone(),
        focus: found.1.clone(),
    })
}
