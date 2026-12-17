//! La lista di disegno di una pagina, in JSON per la finestra.
//!
//! La finestra dipinge le pagine a tasselli con Canvas2D (ADR 0255): le serve
//! sapere che cosa disegnare, non i pixel. Ogni voce ha la chiave `k`:
//!
//! - `g`, lettere: `f` famiglia, `w` peso, `i` corsivo, `z` misura in punti,
//!   `c` colore `#rrggbb`, `a` opacità, `cl` le lettere come
//!   `[x, y, testo del gruppo]`; `sb`/`si` grassetto e corsivo finti e `xs`
//!   la scala orizzontale solo quando servono;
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
            let cl: Vec<Value> = glyphs
                .iter()
                .enumerate()
                .map(|(i, g)| {
                    let s = ranges
                        .get(i)
                        .and_then(|r| text.get(r.clone()))
                        .unwrap_or("");
                    json!([g.1, g.2, s])
                })
                .collect();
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
