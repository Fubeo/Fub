//! Gli indirizzi dei titoli come escono da Fub.
//!
//! L'ancora interna viene dal testo intero del titolo, ed è l'indirizzo dei
//! link già scritti: dentro Fub resta quella. Fuori direbbe il commento a chi
//! guarda l'indirizzo, quindi una pagina pubblicata o esportata scrive l'ancora
//! senza il testo del commento, nel titolo e nei link che ci portano.

use super::{push_text, strip, visible, visible_text};
use fub_abi::model::{heading_slug, Block, HeadingSlugs, Inline, LinkTarget};
use std::collections::{BTreeMap, BTreeSet};

/// Gli indirizzi pubblici dei titoli di una nota.
#[derive(Debug, Default)]
pub struct Addresses {
    /// Ancora interna, o testo intero del titolo in forma d'ancora → ancora
    /// pubblica. Vuota per un titolo di solo commento, che non ne ha.
    public: BTreeMap<String, String>,
    /// Un titolo porta un commento?
    hiding: bool,
}

/// Un titolo con un'ancora.
struct Heading<'a> {
    anchor: &'a str,
    /// Il testo intero, commenti compresi.
    whole: String,
    /// Il testo che si legge, se l'ancora ne dice di più.
    shown: Option<String>,
}

impl Addresses {
    pub fn of(blocks: &[Block]) -> Self {
        let mut headings = Vec::new();
        collect(blocks, &mut headings);
        let hiding = headings
            .iter()
            .any(|heading| heading.shown.is_some() || heading.whole.contains(super::MARK));
        // Le ancore che restano sono già prese: chi cambia non ruba l'indirizzo
        // a un altro titolo.
        let mut slugs = HeadingSlugs::new();
        let mut kept = BTreeSet::new();
        for heading in &headings {
            if heading.shown.is_none() && kept.insert(heading.anchor) {
                slugs.next_slug(heading.anchor);
            }
        }
        let mut public = BTreeMap::new();
        let mut by_text = Vec::new();
        for heading in &headings {
            let address = match &heading.shown {
                None => heading.anchor.to_owned(),
                Some(text) if heading_slug(text.trim()).is_empty() => String::new(),
                Some(text) => slugs.next_slug(text.trim()),
            };
            by_text.push((heading_slug(&heading.whole), address.clone()));
            public.entry(heading.anchor.to_owned()).or_insert(address);
        }
        // Le ancore vere vincono sul testo di un altro titolo.
        for (text, address) in by_text.into_iter().filter(|(text, _)| !text.is_empty()) {
            public.entry(text).or_insert(address);
        }
        Self { public, hiding }
    }

    /// L'indirizzo pubblico del titolo a cui porta `written`, il frammento di
    /// un link: l'ancora o il testo del titolo. `None` se non porta a niente.
    pub fn find(&self, written: &str) -> Option<&str> {
        self.public
            .get(written)
            .or_else(|| self.public.get(&heading_slug(written)))
            .map(String::as_str)
    }

    /// Un titolo di questa nota porta un commento?
    pub(crate) fn hiding(&self) -> bool {
        self.hiding
    }

    /// Il frammento di un link a questa stessa nota. Ciò che non porta a un
    /// titolo può dire le parole di un commento, e non esce; restano i
    /// riferimenti a un blocco e a una nota a piè di pagina.
    fn fragment<'a>(&'a self, written: &'a str) -> &'a str {
        let note = written
            .strip_prefix("fn-")
            .is_some_and(|n| n.bytes().all(|b| b.is_ascii_digit()));
        match self.find(written) {
            Some(address) => address,
            None if note || written.starts_with('^') => written,
            None => "",
        }
    }
}

fn collect<'a>(blocks: &'a [Block], out: &mut Vec<Heading<'a>>) {
    for block in blocks {
        match block {
            Block::Heading {
                inlines,
                anchor: Some(anchor),
                explicit_anchor,
                ..
            } => {
                let mut whole = String::new();
                push_text(inlines, &mut whole);
                let hides = explicit_anchor.is_none() && visible(inlines) != *inlines;
                out.push(Heading {
                    anchor,
                    whole,
                    shown: hides.then(|| visible_text(inlines)),
                });
            }
            Block::Quote { blocks, .. } | Block::Custom { blocks, .. } => collect(blocks, out),
            Block::List { items, .. } => {
                for item in items {
                    collect(&item.blocks, out);
                }
            }
            _ => {}
        }
    }
}

/// Porta gli indirizzi dei titoli a quelli pubblici: nei titoli e nei link alla
/// stessa nota. Un link a un titolo di solo commento porta alla nota. Di
/// un'altra nota qui non si conoscono i titoli: dal link si toglie il commento
/// scritto coi suoi segni.
pub(crate) fn use_public_anchors(blocks: &mut [Block], public: &Addresses) {
    for block in blocks {
        match block {
            Block::Heading {
                inlines, anchor, ..
            } => {
                if let Some(shown) = anchor.as_ref().and_then(|a| public.public.get(a)) {
                    *anchor = (!shown.is_empty()).then(|| shown.clone());
                }
                relink(inlines, public);
            }
            Block::Paragraph { inlines, .. } => relink(inlines, public),
            Block::Table { head, rows, .. } => {
                for cell in head.iter_mut().chain(rows).flat_map(|row| &mut row.cells) {
                    relink(&mut cell.inlines, public);
                }
            }
            Block::Quote { blocks, .. } | Block::Custom { blocks, .. } => {
                use_public_anchors(blocks, public);
            }
            Block::List { items, .. } => {
                for item in items {
                    use_public_anchors(&mut item.blocks, public);
                }
            }
            _ => {}
        }
    }
}

fn relink(inlines: &mut [Inline], public: &Addresses) {
    for inline in inlines {
        match inline {
            Inline::Emph(inner)
            | Inline::Strong(inner)
            | Inline::Strikethrough(inner)
            | Inline::Superscript(inner)
            | Inline::Subscript(inner) => relink(inner, public),
            Inline::Link { target, label, .. } => {
                let here = target.names_host();
                match target {
                    LinkTarget::Path(path) => match path.strip_prefix('#') {
                        Some(written) if public.hiding() => {
                            *path = format!("#{}", public.fragment(written));
                        }
                        _ => *path = strip(path).into_owned(),
                    },
                    LinkTarget::Wiki { heading, .. } if here && public.hiding() => {
                        if let Some(written) = heading.take() {
                            let shown = public.fragment(&written);
                            *heading = (!shown.is_empty()).then(|| shown.to_owned());
                        }
                    }
                    LinkTarget::Wiki { heading, .. } => {
                        if let Some(written) = heading {
                            let shown = strip(written).trim().to_owned();
                            *heading = (!shown.is_empty()).then_some(shown);
                        }
                    }
                    LinkTarget::Url(_) => {}
                }
                relink(label.as_deref_mut().unwrap_or_default(), public);
            }
            _ => {}
        }
    }
}
