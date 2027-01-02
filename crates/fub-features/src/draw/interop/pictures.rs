//! Gli oggetti che escono come immagine: di ognuno la derivazione della
//! selezione di lui solo, ripulita, con le immagini del vault dentro finché
//! ci stanno.
//!
//! Derivare un oggetto legge il disegno intero. Il disegno si divide quindi
//! a metà, gli oggetti di ogni metà si ricavano da un testo che ha solo
//! loro, e così via: il lavoro cresce quasi quanto gli oggetti, non col
//! loro quadrato.

use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine as _;
use fub_scene::export::{clean, embed_images, Background, Scope, Source};

use super::Drawing;

/// Fino a quanti oggetti si derivano dallo stesso testo.
const TOGETHER: usize = 4;

/// Un oggetto da disegnare.
pub(super) struct Wanted {
    /// Il suo posto fra le forme della pagina.
    pub(super) shape: usize,
    pub(super) id: String,
    /// Il riquadro che l'immagine mostra.
    pub(super) rect: [f64; 4],
}

/// Le immagini di `wanted` come `data:`, nell'ordine; `None` per un oggetto
/// che non si deriva. `room` sono i byte che le immagini possono ancora
/// occupare.
pub(super) fn draw(
    text: &str,
    wanted: &[Wanted],
    drawing: &mut Drawing<'_>,
    room: &mut usize,
) -> Vec<Option<String>> {
    let mut drawn = Vec::with_capacity(wanted.len());
    each(text, wanted, &mut |source, one| {
        drawn.push(source.and_then(|source| {
            let scope = Scope::Selection {
                ids: vec![one.id.clone()],
                rect: one.rect,
            };
            let derived = source.derive(&scope, Background::None).ok()?;
            let cleaned = clean(&derived, &scope).ok()?;
            let embedded = embed_images(&cleaned, |href| drawing.embed(href, room)).ok()?;
            let uri = format!(
                "data:image/svg+xml;base64,{}",
                BASE64.encode(embedded.as_bytes())
            );
            *room = room.saturating_sub(uri.len());
            Some(uri)
        }));
    });
    drawn
}

/// Chiama `leaf` per ogni oggetto, nell'ordine, con un testo che contiene lui
/// e pochi altri. Dice quanti byte ha letto.
fn each(
    text: &str,
    wanted: &[Wanted],
    leaf: &mut dyn FnMut(Option<&Source<'_>>, &Wanted),
) -> usize {
    if wanted.is_empty() {
        return 0;
    }
    let source = Source::read(text).ok();
    let mut read = text.len();
    if wanted.len() <= TOGETHER {
        for one in wanted {
            leaf(source.as_ref(), one);
        }
        return read;
    }
    for half in wanted.chunks(wanted.len().div_ceil(2)) {
        let scope = Scope::Selection {
            ids: half.iter().map(|one| one.id.clone()).collect(),
            rect: [0.0, 0.0, 1.0, 1.0],
        };
        let derived = source
            .as_ref()
            .and_then(|source| source.derive(&scope, Background::None).ok());
        match derived {
            Some(derived) => read += each(&derived, half, leaf),
            // Uno di loro non si deriva: ognuno per sé, da qui.
            None => half.iter().for_each(|one| leaf(source.as_ref(), one)),
        }
    }
    read
}

#[cfg(test)]
mod tests {
    use super::*;

    fn drawing(count: usize) -> (String, Vec<Wanted>) {
        let shapes: String = (0..count)
            .map(|i| {
                format!("\n    <rect id=\"r{i}\" x=\"{i}\" y=\"0\" width=\"8\" height=\"3\"/>")
            })
            .collect();
        let text = format!(
            "<svg xmlns=\"http://www.w3.org/2000/svg\" xmlns:fub=\"https://fubeo.github.io/ns/scene/1\" fub:version=\"1\" viewBox=\"0 0 400 200\">\n  <defs><filter id=\"f1\"><feGaussianBlur stdDeviation=\"4\"/></filter></defs>\n  <rect id=\"fub-paper\" fub:role=\"paper\" width=\"400\" height=\"200\"/>\n  <g id=\"l1\" fub:layer=\"A\" filter=\"url(#f1)\">{shapes}\n  </g>\n</svg>\n"
        );
        let wanted = (0..count)
            .map(|i| Wanted {
                shape: i,
                id: format!("r{i}"),
                rect: [i as f64, 0.0, 8.0, 3.0],
            })
            .collect();
        (text, wanted)
    }

    fn scope(one: &Wanted) -> Scope {
        Scope::Selection {
            ids: vec![one.id.clone()],
            rect: one.rect,
        }
    }

    #[test]
    fn dividing_the_drawing_gives_the_same_derivation() {
        let (text, wanted) = drawing(37);
        let whole = Source::read(&text).unwrap();
        let mut seen = Vec::new();
        each(&text, &wanted, &mut |source, one| {
            let from_part = source.unwrap().derive(&scope(one), Background::None);
            let from_whole = whole.derive(&scope(one), Background::None);
            assert_eq!(from_part.unwrap(), from_whole.unwrap());
            seen.push(one.shape);
        });
        assert_eq!(seen, (0..37).collect::<Vec<_>>());
    }

    #[test]
    fn an_object_that_is_not_there_does_not_take_the_others_away() {
        let (text, mut wanted) = drawing(9);
        wanted[3].id = "none".to_string();
        let mut drawn = Vec::new();
        each(&text, &wanted, &mut |source, one| {
            drawn.push(
                source
                    .unwrap()
                    .derive(&scope(one), Background::None)
                    .is_ok(),
            );
        });
        assert_eq!(drawn.iter().filter(|ok| !**ok).count(), 1);
        assert!(!drawn[3]);
    }

    #[test]
    fn the_work_does_not_grow_with_the_square_of_the_shapes() {
        let read = |count| {
            let (text, wanted) = drawing(count);
            let mut handed = 0;
            let read = each(&text, &wanted, &mut |source, one| {
                let derived = source.unwrap().derive(&scope(one), Background::None);
                handed += derived.unwrap().len();
            });
            read + handed
        };
        let (small, large) = (read(256), read(1024));
        // Quattro volte le forme: col quadrato sarebbero sedici.
        assert!(large < small * 6, "{small} → {large}");
    }
}
