//! Il rapporto dell'export verso Excalidraw e draw.io: ciò che cambia.

use std::collections::BTreeSet;

use super::Target;

/// Ciò che cambia passando all'altro programma, contato per il rapporto.
#[derive(Default)]
pub(super) struct Losses {
    pub(super) pictures: usize,
    pub(super) hidden: usize,
    pub(super) no_id: usize,
    pub(super) empty: usize,
    pub(super) foreign: usize,
    pub(super) text_styles: usize,
    pub(super) fonts: usize,
    pub(super) dashes: usize,
    pub(super) tips: usize,
    pub(super) layers: usize,
    pub(super) groups: BTreeSet<String>,
    pub(super) boards: usize,
}

impl Losses {
    pub(super) fn notes(&self, target: Target) -> Vec<String> {
        let name = target.name();
        let count = |n: usize, one: &str, many: &str| {
            (n > 0).then(|| match n {
                1 => one.to_string(),
                n => many.replace("{n}", &n.to_string()),
            })
        };
        [
            count(
                self.pictures,
                "1 object (a freehand stroke, a curved path, an effect or a symbol) became a \
                 picture: it looks the same, but is no longer an editable shape",
                "{n} objects (freehand strokes, curved paths, effects or symbols) became \
                 pictures: they look the same, but are no longer editable shapes",
            ),
            count(
                self.hidden,
                "1 hidden object or layer was left out",
                "{n} hidden objects or layers were left out",
            ),
            count(
                self.no_id,
                "1 object without an id was left out",
                "{n} objects without an id were left out",
            ),
            count(
                self.empty,
                "1 object draws nothing and was left out",
                "{n} objects draw nothing and were left out",
            ),
            count(
                self.foreign,
                "1 piece of SVG that Fub does not edit was left out",
                "{n} pieces of SVG that Fub does not edit were left out",
            ),
            count(
                self.text_styles,
                &format!(
                    "1 text with mixed sizes, colours or weights took the style of its first \
                     part, as {name} has one style per text"
                ),
                &format!(
                    "{{n}} texts with mixed sizes, colours or weights took the style of their \
                     first part, as {name} has one style per text"
                ),
            ),
            count(
                self.fonts,
                "1 text uses Excalidraw's Helvetica or Cascadia instead of its own font",
                "{n} texts use Excalidraw's Helvetica or Cascadia instead of their own fonts",
            ),
            count(
                self.dashes,
                "1 dash pattern became Excalidraw's dashed or dotted line",
                "{n} dash patterns became Excalidraw's dashed or dotted line",
            ),
            count(
                self.tips,
                &format!("1 line tip became the nearest one {name} has"),
                &format!("{{n}} line tips became the nearest one {name} has"),
            ),
            count(
                self.layers,
                "",
                "the {n} layers were merged into one, as Excalidraw has no layers",
            ),
            count(
                self.groups.len(),
                "1 group was dissolved: its objects are exported one by one",
                "{n} groups were dissolved: their objects are exported one by one",
            ),
            count(
                self.boards,
                "the board is not a page of its own: export the boards to get one page each",
                "the {n} boards are on one page: export the boards to get one page each",
            ),
        ]
        .into_iter()
        .flatten()
        .filter(|note| !note.is_empty())
        .collect()
    }
}
