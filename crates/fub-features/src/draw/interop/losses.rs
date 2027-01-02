//! Il rapporto dell'export verso Excalidraw e draw.io: ciò che cambia.

use std::collections::BTreeSet;

use fub_abi::text::Arg;
use fub_abi::transfer::{NoteLevel, TransferNote};

use super::super::phrases::counted;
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
    /// Gli avvisi del rapporto; `about` è il nome della tavola, se serve.
    pub(super) fn notes(&self, target: Target, about: &str) -> Vec<TransferNote> {
        [
            ("pictures", self.pictures),
            ("hidden", self.hidden),
            ("no_id", self.no_id),
            ("empty", self.empty),
            ("foreign", self.foreign),
            ("text_styles", self.text_styles),
            ("fonts", self.fonts),
            ("dashes", self.dashes),
            ("tips", self.tips),
            // Un livello solo resta uno: non c'è niente da dire.
            ("layers", if self.layers > 1 { self.layers } else { 0 }),
            ("groups", self.groups.len()),
            ("boards", self.boards),
        ]
        .into_iter()
        .filter_map(|(name, n)| {
            let args = vec![
                Arg::text("about", about),
                Arg::text("target", target.name()),
            ];
            counted(NoteLevel::Warning, &format!("loss.{name}"), n, args)
        })
        .collect()
    }
}
