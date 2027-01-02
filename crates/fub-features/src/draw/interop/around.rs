//! Ciò che un oggetto prende da sé e da ciò che lo contiene: l'opacità e gli
//! effetti. Si legge dall'albero di `usvg`, dove ogni `opacity`, `filter`,
//! `mask` e `clip-path` è un gruppo sopra l'oggetto, da qualunque elemento o
//! foglio di stile venga e anche se l'elemento che lo porta non ha un id.

use std::collections::HashMap;

use resvg::tiny_skia::{Rect, Transform};
use resvg::usvg::{Group, Node};

/// Ciò che sta attorno a un oggetto.
#[derive(Clone, Copy, Debug)]
pub(super) struct Around {
    /// L'opacità dell'oggetto e di ciò che lo contiene, insieme.
    pub(super) opacity: f64,
    /// Vero se un filtro, una maschera o un ritaglio lo tocca da sopra.
    pub(super) effects: bool,
    /// Dove disegna il filtro più esterno: l'ombra esce dall'oggetto.
    pub(super) filtered: Option<Rect>,
    /// Dal sistema dell'oggetto (per un gruppo, da dentro) al foglio, moltiplicando
    /// i gruppi uno per uno: sotto un `<use>` la matrice assoluta di `usvg` conta
    /// la trasformazione due volte, o nessuna se il simbolo ritaglia.
    pub(super) at: Transform,
}

impl Default for Around {
    fn default() -> Self {
        Around {
            opacity: 1.0,
            effects: false,
            filtered: None,
            at: Transform::identity(),
        }
    }
}

/// Ciò che sta attorno a ogni nodo con un id. Gli id degli oggetti sono già
/// unici ([`super::ids`]); di un nodo che `<use>` ripete vale il primo, come
/// in `Tree::node_by_id`.
pub(super) fn read(root: &Group) -> HashMap<&str, Around> {
    let mut found = HashMap::new();
    walk(root, Around::default(), &mut found);
    found
}

fn walk<'t>(group: &'t Group, around: Around, found: &mut HashMap<&'t str, Around>) {
    for node in group.children() {
        let Node::Group(inner) = node else {
            if !node.id().is_empty() {
                found.entry(node.id()).or_insert(around);
            }
            continue;
        };
        let mut below = around;
        below.opacity *= inner.opacity().get() as f64;
        below.at = around.at.pre_concat(inner.transform());
        if !inner.id().is_empty() {
            // L'opacità di un gruppo con l'id è dell'oggetto; i suoi effetti
            // li guarda chi ne legge la forma.
            found.entry(inner.id()).or_insert(Around {
                opacity: below.opacity,
                at: below.at,
                ..around
            });
        }
        let filtered = !inner.filters().is_empty();
        below.effects |= filtered || inner.mask().is_some() || inner.clip_path().is_some();
        if filtered && below.filtered.is_none() {
            below.filtered = Some(inner.abs_layer_bounding_box().to_rect());
        }
        walk(inner, below, found);
    }
}
