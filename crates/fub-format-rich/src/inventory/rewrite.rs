//! Una parte riscritta a pezzi, che sa tornare alle posizioni di prima.

use std::ops::Range;

use crate::flow::Scan;

/// I pezzi da riscrivere.
#[derive(Default)]
pub(super) struct Edits(Vec<(Range<usize>, String)>);

impl Edits {
    pub(super) fn push(&mut self, range: Range<usize>, text: String) {
        self.0.push((range, text));
    }

    pub(super) fn len(&self) -> usize {
        self.0.len()
    }

    /// Toglie i pezzi aggiunti dopo i primi `len`.
    pub(super) fn truncate(&mut self, len: usize) {
        self.0.truncate(len);
    }

    /// La parte con i pezzi riscritti; `None` se non ce ne sono.
    pub(super) fn apply(mut self, xml: &[u8]) -> Option<Rewritten> {
        if self.0.is_empty() {
            return None;
        }
        self.0.sort_by_key(|(range, _)| range.start);
        let mut out = Rewritten {
            xml: Vec::with_capacity(xml.len()),
            ends: Vec::with_capacity(self.0.len()),
        };
        let mut at = 0;
        for (range, text) in self.0 {
            out.xml.extend_from_slice(xml.get(at..range.start)?);
            out.xml.extend_from_slice(text.as_bytes());
            out.ends.push((out.xml.len(), range.end));
            at = range.end;
        }
        out.xml.extend_from_slice(xml.get(at..)?);
        Some(out)
    }
}

/// Una parte riscritta.
pub(crate) struct Rewritten {
    pub(crate) xml: Vec<u8>,
    /// La fine di ogni pezzo riscritto, nei byte nuovi e in quelli di prima.
    ends: Vec<(usize, usize)>,
}

impl Rewritten {
    /// La posizione nei byte di prima di una posizione fuori dai pezzi
    /// riscritti.
    pub(super) fn before(&self, at: usize) -> usize {
        match self.ends.partition_point(|(new, _)| *new <= at) {
            0 => at,
            n => {
                let (new, old) = self.ends[n - 1];
                old + (at - new)
            }
        }
    }

    /// Il corpo letto dai byte nuovi, con le posizioni di prima: un pezzo
    /// riscritto sta dentro un blocco, i bordi dei blocchi sempre fuori.
    pub(crate) fn moved(&self, mut scan: Scan) -> Scan {
        let units = scan.units.iter_mut().map(|unit| &mut unit.bytes);
        for range in units.chain([&mut scan.root, &mut scan.sect]) {
            *range = self.before(range.start)..self.before(range.end);
        }
        scan.head = self.before(scan.head);
        scan
    }
}
