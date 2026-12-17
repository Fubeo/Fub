//! La lista di disegno di una pagina, in JSON per la finestra.
//!
//! La finestra dipinge le pagine a tasselli con Canvas2D (ADR 0255): le serve
//! sapere che cosa disegnare, non i pixel. Ogni voce ha la chiave `k`:
//!
//! - `g`, lettere: `f` famiglia, `w` peso, `i` corsivo, `z` misura in punti,
//!   `c` colore `#rrggbb`, `a` opacità, `cl` le lettere come
//!   `[x, y, testo del gruppo]`, con la `y` sulla linea di base e il testo
//!   alla prima lettera del gruppo (vuoto alle altre); `sb`/`si` grassetto e
//!   corsivo finti e `xs` la scala orizzontale solo quando servono. Lettere
//!   senza il loro testo, che la finestra non sa scrivere, si contano in
//!   `skip`;
//! - `f`, un riempimento: `r` rettangolo `[x, y, w, h]`, `c`, `a`;
//! - `l`, una linea: `p` `[x0, y0, x1, y1]`, `w` larghezza, `c`, `a`;
//! - `i`, un tratto d'inchiostro: `p` i punti `[[x, y], …]`, `w`, `c`, `a`;
//! - `m`, un'immagine: `r` e `m` il nome della parte nel pacchetto;
//! - `t`, un gruppo trasformato: `m` la matrice `[a, b, c, d, e, f]` (come
//!   `setTransform` di Canvas2D) e `d` le voci dentro;
//! - `x`, un gruppo ritagliato: `r` e `d`.
//!
//! Tutto in punti, coordinate della pagina, y in giù. Quello che la lista
//! non sa ancora dire (forme, tracciati, segni di formattazione, WordArt) si
//! conta in `skip`, così un test vede quanto manca e la finestra non finge.

#![forbid(unsafe_code)]

use std::ops::Range;

use serde_json::{json, Value};
use wordcraft_doc::Rgb;
use wordcraft_layout::display::Draw;

/// Il colore `#rrggbb`.
fn hex(c: &Rgb) -> String {
    format!("#{:02x}{:02x}{:02x}", c.0, c.1, c.2)
}

/// Le voci di `draws` in `out`; quelle che non sa dire le conta in `skipped`.
pub fn push_draws(draws: &[Draw], out: &mut Vec<Value>, skipped: &mut usize) {
    for d in draws {
        push_draw(d, out, skipped);
    }
}

fn push_draw(d: &Draw, out: &mut Vec<Value>, skipped: &mut usize) {
    match d {
        Draw::Glyphs {
            face,
            size,
            glyphs,
            color,
            alpha,
            text,
            ranges,
            synth_bold,
            synth_italic,
            x_scale,
            ..
        } => {
            // `FaceRef` dà la faccia per `Deref`.
            let (family, weight, italic) = (&face.family, face.weight, face.italic);
            let texts = cluster_texts(text, ranges, glyphs.len());
            let cl: Vec<Value> = glyphs
                .iter()
                .zip(texts)
                .map(|(g, s)| json!([g.1, g.2, s]))
                .collect();
            // Senza gli intervalli la finestra non sa che cosa scrivere: le
            // lettere ci sono, ma la pagina non le mostra, e lo dice.
            if ranges.is_empty() && !glyphs.is_empty() {
                *skipped += 1;
            }
            let mut v = json!({"k": "g", "f": family, "w": weight, "i": italic, "z": size, "c": hex(color), "a": alpha, "cl": cl});
            if *synth_bold {
                v["sb"] = Value::Bool(true);
            }
            if *synth_italic {
                v["si"] = Value::Bool(true);
            }
            if (*x_scale - 1.0).abs() > f32::EPSILON {
                v["xs"] = json!(x_scale);
            }
            out.push(v);
        }
        Draw::Fill {
            rect, color, alpha, ..
        } => out.push(
            json!({"k": "f", "r": [rect.x, rect.y, rect.w, rect.h], "c": hex(color), "a": alpha}),
        ),
        Draw::Line {
            x0,
            y0,
            x1,
            y1,
            width,
            color,
            alpha,
            ..
        } => out.push(
            json!({"k": "l", "p": [x0, y0, x1, y1], "w": width, "c": hex(color), "a": alpha}),
        ),
        Draw::Ink {
            pts,
            color,
            width,
            alpha,
        } => {
            let p: Vec<[f32; 2]> = pts.iter().map(|&(x, y)| [x, y]).collect();
            out.push(json!({"k": "i", "p": p, "w": width, "c": hex(color), "a": alpha}))
        }
        Draw::Image { rect, media, .. } => {
            out.push(json!({"k": "m", "r": [rect.x, rect.y, rect.w, rect.h], "m": media}))
        }
        Draw::Figure { draws, .. } => push_draws(draws, out, skipped),
        Draw::Turned { x, y, turn, items } => {
            group(Draw::turn_matrix(*turn, *x, *y), items, out, skipped)
        }
        Draw::Rotated {
            cx,
            cy,
            spin,
            items,
        } => group(spin.matrix(*cx, *cy), items, out, skipped),
        Draw::Clip { rect, items } => {
            let mut inner = Vec::new();
            push_draws(items, &mut inner, skipped);
            out.push(json!({"k": "x", "r": [rect.x, rect.y, rect.w, rect.h], "d": inner}));
        }
        _ => *skipped += 1,
    }
}

/// Il testo di ogni lettera di un `Draw::Glyphs`: il gruppo alla prima
/// lettera del gruppo, vuoto alle altre. Il motore dà a tutte le lettere di
/// un gruppo lo stesso intervallo (una lettera col suo accento staccato, una
/// sillaba di più segni); la finestra scrive il testo, non le lettere una per
/// una, e un gruppo scritto a ogni sua lettera si vedrebbe due volte.
fn cluster_texts<'a>(text: &'a str, ranges: &[Range<usize>], glyphs: usize) -> Vec<&'a str> {
    (0..glyphs)
        .map(|i| match ranges.get(i) {
            Some(r) if i == 0 || ranges.get(i - 1) != Some(r) => text.get(r.clone()).unwrap_or(""),
            _ => "",
        })
        .collect()
}

fn group(m: [f32; 6], items: &[Draw], out: &mut Vec<Value>, skipped: &mut usize) {
    let mut inner = Vec::new();
    push_draws(items, &mut inner, skipped);
    out.push(json!({"k": "t", "m": m, "d": inner}));
}

/// La pagina intera: `{"w", "h", "d", "skip"}`.
pub fn page_json(w: f32, h: f32, draws: &[Draw]) -> String {
    let (mut d, mut skipped) = (Vec::new(), 0usize);
    push_draws(draws, &mut d, &mut skipped);
    json!({"w": w, "h": h, "d": d, "skip": skipped}).to_string()
}

#[cfg(test)]
mod tests {
    use super::cluster_texts;

    #[test]
    fn a_cluster_is_written_once_at_its_first_glyph() {
        // «q̃» sono due lettere (la q e la tilde) di un gruppo solo; «fi»
        // una legatura, una lettera per due caratteri; «a» e «b» lettere
        // sole.
        let text = "q\u{303}fiab";
        let ranges = [0..3, 0..3, 3..5, 5..6, 6..7];
        assert_eq!(
            cluster_texts(text, &ranges, 5),
            ["q\u{303}", "", "fi", "a", "b"]
        );
    }

    #[test]
    fn two_equal_letters_are_two_clusters() {
        assert_eq!(cluster_texts("ll", &[0..1, 1..2], 2), ["l", "l"]);
    }

    #[test]
    fn without_ranges_or_past_them_there_is_no_text() {
        assert_eq!(cluster_texts("ab", &[], 2), ["", ""]);
        assert_eq!(cluster_texts("ab", &[0..1], 2), ["a", ""]);
        assert_eq!(cluster_texts("ab", &[0..9], 1), [""]);
    }
}
