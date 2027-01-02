//! Ciò che il file dice di una forma e il motore non tiene: le misure di un
//! rettangolo, un cerchio o un'ellisse, e la forma di un `clipPath` privato.

use fub_scene::Role;

use crate::apertura::{attributi, valore, Attributo};

/// La geometria di una forma semplice, nel suo spazio: il motore ne ha
/// soltanto i punti, e la sua copia la ridice con queste.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Misure {
    /// `x`, `y`, `width`, `height`, `rx` e `ry`.
    Rettangolo([f64; 6]),
    /// `cx`, `cy` e i due raggi.
    Ellisse([f64; 4]),
}

/// [`crate::mappa::Elemento::misure`]: `None` anche quando una misura non è un numero solo.
pub(crate) fn misure(ruolo: Role, attr: &[Attributo]) -> Option<Box<Misure>> {
    if valore(attr, "style").is_some() {
        return None;
    }
    let una = |nome: &str| match valore(attr, nome) {
        Some(v) => v
            .trim()
            .parse::<f64>()
            .ok()
            .filter(|v| v.is_finite())
            .map(Some),
        None => Some(None),
    };
    let o_zero = |nome: &str| una(nome).map(Option::unwrap_or_default);
    let positiva = |nome: &str| una(nome)?.filter(|v| *v > 0.0);
    let misure = match ruolo {
        Role::Rect => {
            let (w, h) = (positiva("width")?, positiva("height")?);
            // Un raggio solo vale per tutti e due, e nessuno passa la metà del lato.
            let (rx, ry) = (una("rx")?, una("ry")?);
            let (rx, ry) = (rx.or(ry).unwrap_or(0.0), ry.or(rx).unwrap_or(0.0));
            if rx < 0.0 || ry < 0.0 {
                return None;
            }
            Misure::Rettangolo([
                o_zero("x")?,
                o_zero("y")?,
                w,
                h,
                rx.min(w / 2.0),
                ry.min(h / 2.0),
            ])
        }
        Role::Circle => {
            let r = positiva("r")?;
            Misure::Ellisse([o_zero("cx")?, o_zero("cy")?, r, r])
        }
        Role::Ellipse => Misure::Ellisse([
            o_zero("cx")?,
            o_zero("cy")?,
            positiva("rx")?,
            positiva("ry")?,
        ]),
        _ => return None,
    };
    Some(Box::new(misure))
}

/// La prima forma dentro il `clipPath` che occupa `span` nel testo: il tag,
/// il ruolo e dove comincia. `None` se il primo figlio non è una forma (un
/// commento, un testo, un `use`) o se il `clipPath` è vuoto.
pub(crate) fn forma_del_ritaglio(
    testo: &str,
    span: [usize; 2],
) -> Option<(&'static str, Role, usize)> {
    let b = testo.as_bytes();
    let (dopo_il_nome, attr) = attributi(testo, span[0])?;
    let da = attr.last().map_or(dopo_il_nome, |a| a.a);
    let fine = da + testo.get(da..span[1])?.find('>')?;
    if b.get(fine.checked_sub(1)?) == Some(&b'/') {
        return None;
    }
    let inizio = fine + 1 + testo.get(fine + 1..span[1])?.find('<')?;
    let (nome, _) = attributi(testo, inizio)?;
    let (tag, ruolo) = match testo.get(inizio + 1..nome)? {
        "path" => ("path", Role::Path),
        "rect" => ("rect", Role::Rect),
        "ellipse" => ("ellipse", Role::Ellipse),
        "circle" => ("circle", Role::Circle),
        "polygon" => ("polygon", Role::Polygon),
        "polyline" => ("polyline", Role::Polyline),
        _ => return None,
    };
    Some((tag, ruolo, inizio))
}
