//! Enfasi e aspetto di un tratto nel ritorno: un valore uguale a quello che la
//! shell ha mostrato lascia le proprietà come sono, uno diverso diventa
//! formattazione diretta.

use std::collections::BTreeSet;
use std::sync::Arc;

use wordcraft_doc::props::{Highlight, Underline, VertAlign};
use wordcraft_doc::{CharProps, StyleSheet};

use super::builtin_style;
use crate::projection::{self, Look, Mark};

/// Le proprietà di un tratto con l'enfasi voluta. `shown_style` è lo stile di
/// paragrafo con cui la shell ha visto il tratto: un'enfasi uguale a quella
/// vista lascia le proprietà come sono, una diversa diventa formattazione
/// diretta — tolta, se toglierla basta, altrimenti scritta.
pub(super) fn with_marks(
    mut props: CharProps,
    marks: &[Mark],
    href: Option<&str>,
    shown_style: Option<&str>,
    styles: &mut Arc<StyleSheet>,
) -> CharProps {
    // Un link tolto si toglie prima di confrontare l'enfasi: con lui se ne va
    // lo stile «Hyperlink», e la sottolineatura che chi legge vedeva da quello
    // stile, se la vuole ancora, diventa diretta. Il testo resta come la
    // pagina lo mostra.
    if href.is_none() && props.link.is_some() {
        unlink(&mut props);
    }
    let want: BTreeSet<Mark> = marks.iter().copied().collect();
    let shown: BTreeSet<Mark> = projection::marks(styles, shown_style, &props)
        .into_iter()
        .collect();
    for mark in [
        Mark::B,
        Mark::I,
        Mark::U,
        Mark::S,
        Mark::H,
        Mark::Sup,
        Mark::Sub,
        Mark::Caps,
        Mark::SmallCaps,
    ] {
        let on = want.contains(&mark);
        if on == shown.contains(&mark) {
            continue;
        }
        let mut cleared = props.clone();
        set(&mut cleared, mark, None);
        let after: BTreeSet<Mark> = projection::marks(styles, shown_style, &cleared)
            .into_iter()
            .collect();
        // Apice e pedice sono la stessa proprietà: toglierne uno può far
        // tornare l'altro dallo stile.
        let basta = |m: Mark| after.contains(&m) == want.contains(&m);
        let basta = match mark {
            Mark::Sup | Mark::Sub => basta(Mark::Sup) && basta(Mark::Sub),
            _ => basta(mark),
        };
        props = if basta {
            cleared
        } else {
            set(&mut props, mark, Some(on));
            props
        };
    }
    // Un link nuovo o cambiato prende lo stile «Hyperlink», come in Word, dopo
    // l'enfasi: il suo aspetto è quello che il link aggiunge.
    if let Some(href) = href.filter(|href| props.link.as_deref() != Some(href)) {
        props.set_link(Some(href.to_string()));
        if props.style.is_none() {
            props.style = builtin_style(styles, "Hyperlink");
        }
    }
    props
}

/// Toglie il link da un tratto, e con lui lo stile «Hyperlink».
fn unlink(props: &mut CharProps) {
    props.set_link(None);
    if props.style.as_deref() == Some("Hyperlink") {
        props.style = None;
    }
}

/// Riporta sul tratto l'aspetto voluto con la stessa regola delle enfasi: un
/// valore che differisce da quello mostrato si toglie se basta toglierlo, se
/// no si scrive diretto. Quello che il tratto non nomina è quello del
/// paragrafo.
pub(super) fn with_look(
    mut props: CharProps,
    marks: &[Mark],
    look: &Look,
    shown_style: Option<&str>,
    styles: &StyleSheet,
) -> CharProps {
    let plain = styles.resolve_char(shown_style, &CharProps::default());
    let shown = |props: &CharProps| styles.resolve_char(shown_style, props);

    let font = look.font.clone().unwrap_or_else(|| plain.font.clone());
    if shown(&props).font != font {
        // Con il carattere se ne vanno i suoi posti nel tema: Word li legge
        // prima del nome, e nasconderebbero quello appena scelto.
        props.set_font(None);
        if shown(&props).font != font {
            props.set_font(Some(font));
        }
    }
    let size = look.size.unwrap_or(plain.size);
    if !projection::same_size(shown(&props).size, size) {
        props.size = None;
        if !projection::same_size(shown(&props).size, size) {
            props.size = Some(size);
        }
    }
    let color = look
        .color
        .as_deref()
        .and_then(projection::color_of)
        .unwrap_or(plain.color);
    if shown(&props).color != color {
        // Con il colore se ne va il suo posto nel tema, che Word legge prima.
        (props.color, props.color_theme) = (None, None);
        if shown(&props).color != color {
            props.color = Some(color);
        }
    }
    if marks.contains(&Mark::H) {
        let highlight = look
            .hl
            .as_deref()
            .and_then(projection::highlight_of)
            .unwrap_or(Highlight::Yellow);
        if shown(&props).highlight != highlight.rgb() {
            props.highlight = None;
            if shown(&props).highlight != highlight.rgb() {
                props.highlight = Some(highlight);
            }
        }
    }
    props
}

/// Scrive o toglie (`None`) la formattazione diretta di un'enfasi.
fn set(props: &mut CharProps, mark: Mark, on: Option<bool>) {
    match mark {
        Mark::B => props.bold = on,
        Mark::I => props.italic = on,
        Mark::U => {
            props.underline = on.map(|on| {
                if on {
                    Underline::Single
                } else {
                    Underline::None
                }
            })
        }
        Mark::S => {
            props.strike = on;
            if on.is_some() {
                props.double_strike = None;
            }
        }
        Mark::H => {
            props.highlight = on.map(|on| {
                if on {
                    Highlight::Yellow
                } else {
                    Highlight::None
                }
            })
        }
        Mark::Sup | Mark::Sub => {
            let (mine, other) = if mark == Mark::Sup {
                (VertAlign::Superscript, VertAlign::Subscript)
            } else {
                (VertAlign::Subscript, VertAlign::Superscript)
            };
            props.vert_align = match on {
                None => props.vert_align.filter(|now| *now == other), // l'altro resta
                Some(true) => Some(mine),
                Some(false) => Some(VertAlign::Baseline),
            };
        }
        Mark::Caps => props.caps = on,
        Mark::SmallCaps => props.small_caps = on,
    }
}
