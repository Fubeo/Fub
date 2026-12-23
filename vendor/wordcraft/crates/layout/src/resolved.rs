//! The formatting a layout pass resolved lately, so placing a paragraph doesn't walk its style
//! chain again for each thing asked of it: its frame, its hidden mark, its list, its spacing and
//! the borders it may share with the paragraphs around it.
//!
//! A memo lives as long as its pass ([`Ctx`]), over which the style sheet doesn't change, and
//! finds an entry by everything else the result depends on, compared whole: the direct formatting
//! (with the paragraph's style in it) and the formatting of the table style of the cell. So there
//! is nothing to invalidate, and an entry can't be taken for another paragraph's.
//!
//! It holds a few entries, latest first: paragraphs next to each other mostly share theirs, and a
//! document with as many formattings as paragraphs still finds the ones of its neighbours.

use std::cell::{Cell, RefCell};

use wordcraft_doc::props::ParaProps;
use wordcraft_doc::resolve::ResolvedPara;
use wordcraft_doc::styles::StyleSheet;

use super::ctx::Ctx;
use super::{Arc, CharProps, Paragraph};

/// How many of the latest formattings are kept: more than a paragraph and its neighbours ask for.
const KEPT: usize = 12;

struct Entry<K, V> {
    key: K,
    table: Option<K>,
    value: V,
}

/// The latest answers to one question.
struct Latest<K, V>(RefCell<Vec<Entry<K, V>>>);

impl<K, V> Default for Latest<K, V> {
    fn default() -> Self {
        Latest(RefCell::new(Vec::with_capacity(KEPT)))
    }
}

impl<K: PartialEq + Clone, V: PartialEq + Clone> Latest<K, V> {
    /// The value kept for `key` in `table`, or `make`'s, kept in its turn; and whether it was made.
    fn get(&self, key: &K, table: Option<&K>, make: impl FnOnce() -> V) -> (V, bool) {
        let mut kept = self.0.borrow_mut();
        if let Some(i) = kept.iter().position(|e| e.key == *key && e.table.as_ref() == table) {
            if let Some(found) = kept.get_mut(..=i) {
                found.rotate_right(1);
            }
            if let Some(e) = kept.first() {
                // Every test that lays a document out checks each value it finds here.
                #[cfg(test)]
                assert!(e.value == make(), "a kept formatting is not the one of its paragraph");
                return (e.value.clone(), false);
            }
        }
        let value = make();
        kept.truncate(KEPT - 1);
        kept.insert(0, Entry { key: key.clone(), table: table.cloned(), value: value.clone() });
        (value, true)
    }
}

/// See the module.
#[derive(Default)]
pub(crate) struct Resolved {
    paras: Latest<ParaProps, Arc<ResolvedPara>>,
    /// Whether a paragraph mark is hidden, by its style and the mark's formatting.
    marks: Latest<(Option<String>, CharProps), bool>,
    /// How many times a style chain was walked.
    pub(crate) made: Cell<u64>,
}

impl Resolved {
    fn count<V>(&self, (value, made): (V, bool)) -> V {
        if made {
            self.made.set(self.made.get().saturating_add(1));
        }
        value
    }

    /// [`StyleSheet::resolve_para_in`].
    fn para(&self, styles: &StyleSheet, p: &ParaProps, table: Option<&ParaProps>) -> Arc<ResolvedPara> {
        self.count(self.paras.get(p, table, || Arc::new(styles.resolve_para_in(p, table))))
    }

    /// Whether the mark of `p` is hidden ([`StyleSheet::resolve_char_in`]).
    fn mark_hidden(&self, styles: &StyleSheet, p: &Paragraph, table: Option<&CharProps>) -> bool {
        let key = (p.props.style.clone(), p.mark.clone());
        let table = table.map(|t| (None, t.clone()));
        self.count(
            self.marks.get(&key, table.as_ref(), || styles.resolve_char_in(p.props.style.as_deref(), table.as_ref().map(|(_, t)| t), &p.mark).hidden),
        )
    }
}

impl Ctx<'_> {
    /// The formatting of a paragraph with direct formatting `p`, in a cell with the paragraph
    /// formatting `table`.
    pub(crate) fn resolve_para_in(&self, p: &ParaProps, table: Option<&ParaProps>) -> Arc<ResolvedPara> {
        self.resolved.para(&self.doc.styles, p, table)
    }

    /// [`Ctx::resolve_para_in`] outside tables.
    pub(crate) fn resolve_para(&self, p: &ParaProps) -> Arc<ResolvedPara> {
        self.resolve_para_in(p, None)
    }

    /// Whether the style chain and direct formatting hide the mark of `p`.
    pub(crate) fn resolve_mark_hidden(&self, p: &Paragraph, table: Option<&CharProps>) -> bool {
        self.resolved.mark_hidden(&self.doc.styles, p, table)
    }
}
