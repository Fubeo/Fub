//! Dove stanno nelle pagine i paragrafi del corpo.

use std::collections::BTreeSet;

use super::placed::Placed;
use super::{Arc, DocLayout, Page, Path, SectionProps, StoryRef};

/// I pezzi dei paragrafi del corpo, pagina per pagina: una pagina tenuta dall'impaginazione di
/// prima porta con sé anche la sua parte.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct LineIndex {
    pub(crate) pages: Vec<Arc<PageIndex>>,
    /// Il blocco più alto fino a ogni pagina e il più basso da lì in poi: le pagine che possono
    /// avere un blocco si trovano senza guardare le altre.
    highest: Vec<u32>,
    lowest: Vec<u32>,
}

/// La parte di una pagina.
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct PageIndex {
    /// Blocco e posto nella pagina di ogni pezzo di testo del corpo, per blocco e poi in ordine.
    lines: Vec<(u32, usize)>,
    /// Le sezioni che hanno qualcosa del corpo sulla pagina.
    pub(crate) sections: Vec<usize>,
}

impl PageIndex {
    pub(crate) fn of(page: &Page, sections: &[(usize, &SectionProps)]) -> PageIndex {
        let mut present = vec![page.section];
        let mut lines = Vec::new();
        let mut last = None;
        for (ii, item) in page.items.iter().enumerate() {
            let path = match item {
                Placed::Lines { story: StoryRef::Body, path, .. }
                | Placed::Image { story: StoryRef::Body, path, .. }
                | Placed::Graphic { story: StoryRef::Body, path, .. }
                | Placed::Object { story: StoryRef::Body, path, .. }
                | Placed::Cell { story: StoryRef::Body, table: path, .. } => path,
                _ => continue,
            };
            let Some(&block) = path.0.first() else { continue };
            if matches!(item, Placed::Lines { .. }) {
                lines.push((block, ii));
            }
            if last != Some(block) {
                last = Some(block);
                let section = sections.partition_point(|(end, _)| *end < block as usize);
                if !present.contains(&section) {
                    present.push(section);
                }
            }
        }
        lines.sort_unstable();
        PageIndex { lines, sections: present }
    }

    /// Cambia i numeri dei blocchi con `to`, che ne lascia l'ordine.
    pub(crate) fn move_blocks(&mut self, to: impl Fn(&mut u32)) {
        self.lines.iter_mut().for_each(|(block, _)| to(block));
    }
}

impl LineIndex {
    pub(crate) fn new(pages: Vec<Arc<PageIndex>>) -> LineIndex {
        let mut top = 0;
        let highest = pages.iter().map(|p| {
            top = p.lines.last().map_or(top, |l| top.max(l.0));
            top
        });
        let highest = highest.collect();
        let mut low = u32::MAX;
        let mut lowest: Vec<u32> = Vec::with_capacity(pages.len());
        for p in pages.iter().rev() {
            low = p.lines.first().map_or(low, |l| low.min(l.0));
            lowest.push(low);
        }
        lowest.reverse();
        LineIndex { pages, highest, lowest }
    }
}

impl DocLayout {
    /// I pezzi del paragrafo del corpo a `path`, in ordine: pagina e posto nella pagina.
    pub fn body_lines(&self, path: &Path) -> Vec<(usize, usize)> {
        let Some(&block) = path.0.first() else { return Vec::new() };
        let from = self.index.highest.partition_point(|&b| b < block);
        let to = self.index.lowest.partition_point(|&b| b <= block);
        let mut found = Vec::new();
        for pi in from..to {
            let (Some(ix), Some(page)) = (self.index.pages.get(pi), self.pages.get(pi)) else { break };
            let at = ix.lines.partition_point(|l| l.0 < block);
            for &(_, ii) in ix.lines.iter().skip(at).take_while(|l| l.0 == block) {
                if matches!(page.items.get(ii), Some(Placed::Lines { path: p, .. }) if p == path) {
                    found.push((pi, ii));
                }
            }
        }
        found
    }

    /// I percorsi dei paragrafi del corpo impaginati.
    pub fn body_paths(&self) -> BTreeSet<&Path> {
        self.index
            .pages
            .iter()
            .zip(&self.pages)
            .flat_map(|(ix, page)| ix.lines.iter().filter_map(|l| page.items.get(l.1)))
            .filter_map(|it| if let Placed::Lines { path, .. } = it { Some(path) } else { None })
            .collect()
    }
}
