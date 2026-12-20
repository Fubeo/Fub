//! La lista di disegno di una pagina, in JSON per la finestra.
//!
//! La finestra dipinge le pagine a tasselli con Canvas2D (ADR 0255): le serve
//! sapere che cosa disegnare, non i pixel. Ogni voce ha la chiave `k`:
//!
//! - `g`, lettere: `fi` il numero della faccia (i suoi byte con
//!   [`crate::faces::face_bytes`]), `f` famiglia, `w` peso, `i` corsivo, `z` misura in punti,
//!   `c` colore `#rrggbb`, `a` opacità, `cl` le lettere come
//!   `[x, y, testo del gruppo]`, con la `y` sulla linea di base e il testo
//!   alla prima lettera del gruppo (vuoto alle altre); `sb`/`si` grassetto e
//!   corsivo finti e `xs` la scala orizzontale solo quando servono. Le
//!   lettere che il motore dà senza testo (numeri degli elenchi, trattino a
//!   fine riga, riempitivi delle tabulazioni) prendono il carattere dalla
//!   faccia; quelle che restano senza diventano voci `o`;
//! - `o`, una lettera di cui il motore dà solo il numero nella faccia (il
//!   segno di sommatoria, una parentesi alta): il suo contorno `p` (SVG) nelle unità
//!   della faccia, il rettangolo `r` `[x, y, w, h]` che lo contiene nelle
//!   stesse unità, la matrice `m` che lo porta sulla pagina, `z`, `c`, `a`, e
//!   `sb` come sopra; senza contorno si conta in `skip`;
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
use wordcraft_fonts::FontFace;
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
            // Le lettere vere senza il loro carattere, da dare come contorno.
            let mut drawn = Vec::new();
            let texts: Vec<String> = if ranges.is_empty() {
                let gids: Vec<u32> = glyphs.iter().map(|g| g.0).collect();
                guessed_texts(text, &gids, |c| face.glyph_for(c))
            } else {
                cluster_texts(text, ranges, glyphs.len())
                    .into_iter()
                    .map(str::to_owned)
                    .collect()
            };
            if ranges.is_empty() {
                let pen = Pen {
                    size: *size,
                    x_scale: *x_scale,
                    bold: *synth_bold,
                    italic: *synth_italic,
                };
                let mut lost = false;
                for (g, _) in glyphs
                    .iter()
                    .zip(&texts)
                    .filter(|(g, t)| g.0 != 0 && t.is_empty())
                {
                    match outline(face, g.0, (g.1, g.2), &pen) {
                        Some(mut v) => {
                            v["c"] = json!(hex(color));
                            v["a"] = json!(alpha);
                            drawn.push(v);
                        }
                        // La pagina non la mostra, e lo dice.
                        None => lost = true,
                    }
                }
                *skipped += usize::from(lost);
            }
            // Solo contorni: la finestra non ha lettere da scrivere, e non le
            // serve la faccia.
            if !drawn.is_empty() && texts.iter().all(String::is_empty) {
                out.append(&mut drawn);
                return;
            }
            let cl: Vec<Value> = glyphs
                .iter()
                .zip(texts)
                .map(|(g, s)| json!([g.1, g.2, s]))
                .collect();
            crate::faces::seen(*face);
            let mut v = json!({"k": "g", "fi": face.id(), "f": family, "w": weight, "i": italic, "z": size, "c": hex(color), "a": alpha, "cl": cl});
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
            out.append(&mut drawn);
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

/// L'inclinazione del corsivo finto, quella del motore (`wordart.rs`) e di
/// `paint/glyphs.ts`.
const SYNTH_ITALIC_SKEW: f32 = -0.21;

/// Come si scrive una lettera data come contorno.
struct Pen {
    size: f32,
    x_scale: f32,
    bold: bool,
    italic: bool,
}

/// La voce `o` di una lettera con la penna in `at`, senza colore; `None` se la
/// faccia non ha il suo contorno.
fn outline(face: &FontFace, gid: u32, at: (f32, f32), pen: &Pen) -> Option<Value> {
    let path = face.glyph_outline(gid);
    if path.elements().is_empty() {
        return None;
    }
    let k = pen.size / face.upem.max(1.0) as f32;
    let skew = if pen.italic {
        SYNTH_ITALIC_SKEW * k
    } else {
        0.0
    };
    let b = path.control_box();
    let mut v = json!({"k": "o", "p": path.to_svg(), "r": [b.x0, b.y0, b.width(), b.height()], "m": [k * pen.x_scale, 0.0, skew, k, at.0, at.1], "z": pen.size});
    if pen.bold {
        v["sb"] = Value::Bool(true);
    }
    Some(v)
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

/// I caratteri riempitivi delle tabulazioni (`TabLeader::char`) e il `#` che
/// sostituisce le lettere di un numero cancellato.
const FILLER_CHARS: [char; 5] = ['.', '-', '_', '\u{b7}', '#'];

/// Il testo delle lettere che il motore dà senza intervalli: il numero o il
/// punto di un elenco, il trattino a fine riga, i riempitivi delle
/// tabulazioni. Il carattere di ogni lettera si cerca nella faccia, prima fra
/// quelli del testo del gruppo nell'ordine, poi fra i riempitivi; una lettera
/// che non si trova resta senza testo (un segno di una formula, una forma
/// alternativa, il «.notdef») e si dà come contorno.
fn guessed_texts(text: &str, gids: &[u32], glyph_for: impl Fn(char) -> u32) -> Vec<String> {
    let chars: Vec<char> = text.chars().collect();
    let mut next = 0;
    gids.iter()
        .map(|&gid| {
            if gid == 0 {
                return String::new();
            }
            if let Some(k) = (next..chars.len()).find(|&k| glyph_for(chars[k]) == gid) {
                next = k + 1;
                return chars[k].to_string();
            }
            FILLER_CHARS
                .iter()
                .find(|&&c| glyph_for(c) == gid)
                .map(|c| c.to_string())
                .unwrap_or_default()
        })
        .collect()
}

fn group(m: [f32; 6], items: &[Draw], out: &mut Vec<Value>, skipped: &mut usize) {
    let mut inner = Vec::new();
    push_draws(items, &mut inner, skipped);
    out.push(json!({"k": "t", "m": m, "d": inner}));
}

/// La pagina intera: `{"w", "h", "d", "hf", "skip"}`. Le prime `hf` voci di
/// `d` sono l'intestazione e il piè di pagina, a piena forza: quanto
/// sbiadirle, o sbiadire il corpo mentre si scrive lì, lo sa il riquadro.
pub fn page_json(w: f32, h: f32, header: &[Draw], body: &[Draw]) -> String {
    let (mut d, mut skipped) = (Vec::new(), 0usize);
    push_draws(header, &mut d, &mut skipped);
    let hf = d.len();
    push_draws(body, &mut d, &mut skipped);
    json!({"w": w, "h": h, "d": d, "hf": hf, "skip": skipped}).to_string()
}

#[cfg(test)]
mod tests {
    use super::{cluster_texts, guessed_texts};

    /// Una faccia finta: «1» 20, «.» 21, spazio 3, «#» 30, «·» 40, «-» 13.
    fn gid(c: char) -> u32 {
        match c {
            '1' => 20,
            '.' => 21,
            ' ' => 3,
            '#' => 30,
            '\u{b7}' => 40,
            '-' => 13,
            _ => 0,
        }
    }

    #[test]
    fn a_list_number_gets_its_characters_from_the_face() {
        // «1.» e la tabulazione che la faccia non ha.
        assert_eq!(guessed_texts("1.\t", &[20, 21], gid), ["1", "."]);
        // Il numero cancellato mostra «#» al posto delle cifre.
        assert_eq!(guessed_texts("1.", &[30, 30], gid), ["#", "#"]);
    }

    #[test]
    fn tab_leaders_and_the_end_of_line_hyphen_are_found_among_the_fillers() {
        assert_eq!(guessed_texts("", &[40, 40, 40], gid), ["\u{b7}"; 3]);
        assert_eq!(guessed_texts("-", &[13], gid), ["-"]);
    }

    #[test]
    fn a_glyph_the_face_does_not_reach_stays_without_text() {
        assert_eq!(guessed_texts("1", &[99, 0, 20], gid), ["", "", "1"]);
    }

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
    // Un intervallo solo, di proposito: la lettera dopo non ne ha.
    #[allow(clippy::single_range_in_vec_init)]
    fn without_ranges_or_past_them_there_is_no_text() {
        assert_eq!(cluster_texts("ab", &[], 2), ["", ""]);
        assert_eq!(cluster_texts("ab", &[0..1], 2), ["a", ""]);
        assert_eq!(cluster_texts("ab", &[0..9], 1), [""]);
    }
}
