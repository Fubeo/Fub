//! Ciò che `review.comments` del motore non dice e la finestra disegna: dove
//! sta l'inizio di ogni commento sulla carta (la bolla nel margine) e il
//! testo commentato (la citazione del pannello e del filo).

use std::collections::HashMap;

use serde_json::{json, Value};
use wordcraft_doc::para::{InlineObject, OBJ};
use wordcraft_doc::{Document, Pos};
use wordcraft_engine::layout::DocLayout;

use serde::Deserialize;

/// Quanti caratteri di citazione arrivano al più: la finestra ne mostra 80.
pub const MAX_QUOTE_CHARS: usize = 120;

/// Aggiunge a ogni commento di `list` (la risposta di `review.comments`)
/// `"at"`, il cursore al suo inizio in punti (`{"page", "x", "top",
/// "height"}` e il margine destro della pagina in `"margin"`, o `null` se non è impaginato), `"end"`, la posizione dove
/// finisce, e `"quote"`, il testo che copre.
pub(crate) fn place(doc: &Document, layout: &DocLayout, list: &mut Value) {
    let Value::Array(list) = list else { return };
    if list.is_empty() {
        return;
    }
    let covered = covered(doc);
    for comment in list {
        let at = Pos::deserialize(&comment["anchor"])
            .ok()
            .and_then(|pos| layout.caret(&pos))
            .map(|c| {
                // Il margine destro della sua pagina: la bolla ci sta in mezzo.
                let margin = layout
                    .pages
                    .get(c.page)
                    .map_or(0.0, |p| (p.w - p.markup - p.body.x - p.body.w).max(0.0));
                json!({"page": c.page, "x": c.x, "top": c.top, "height": c.height, "margin": margin})
            });
        let found = comment["id"]
            .as_u64()
            .and_then(|id| u32::try_from(id).ok())
            .and_then(|id| covered.get(&id));
        comment["quote"] = json!(found.map_or("", |(quote, _)| quote.trim()));
        comment["end"] = json!(found.map(|(_, end)| end));
        comment["at"] = json!(at);
    }
}

/// Il testo che ogni commento copre e dove finisce, in un giro solo delle storie che si
/// vedono: fra due paragrafi uno spazio, al più [`MAX_QUOTE_CHARS`]. Un
/// commento che non si chiude nella sua storia non ha citazione.
fn covered(doc: &Document) -> HashMap<u32, (String, Pos)> {
    let mut done: HashMap<u32, (String, Pos)> = HashMap::new();
    for story in doc.shown_stories() {
        let mut open: Vec<(u32, String, usize)> = Vec::new();
        for path in doc.para_paths(story) {
            let Some(p) = doc.para(story, &path) else {
                continue;
            };
            if open.is_empty() && !p.text.contains(OBJ) {
                continue;
            }
            push(&mut open, " ");
            for (off, c) in p.text.char_indices() {
                if c != OBJ {
                    push(&mut open, c.encode_utf8(&mut [0; 4]));
                    continue;
                }
                match p.object_at(off) {
                    Some(InlineObject::CommentStart { id }) => {
                        open.push((*id, String::new(), 0));
                    }
                    Some(InlineObject::CommentEnd { id }) => {
                        if let Some(i) = open.iter().position(|(x, ..)| x == id) {
                            let (id, quote, _) = open.remove(i);
                            let end = Pos {
                                story,
                                path: path.clone(),
                                off,
                            };
                            done.entry(id).or_insert((quote, end));
                        }
                    }
                    Some(object) => push(&mut open, object.plain_text()),
                    None => {}
                }
            }
        }
    }
    done
}

/// Allunga le citazioni aperte, fino al loro massimo.
fn push(open: &mut [(u32, String, usize)], text: &str) {
    for (_, quote, n) in open {
        for c in text.chars().take(MAX_QUOTE_CHARS - *n) {
            quote.push(c);
            *n += 1;
        }
    }
}
