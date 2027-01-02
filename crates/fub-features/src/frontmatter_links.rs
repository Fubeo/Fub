//! Dove stanno, nel testo di una nota, i link scritti nelle sue proprietà.
//!
//! Il modello dice quali link ha il frontmatter, non dove sono scritti: chi li
//! riscrive (la rinomina di una nota, [`crate::commands`], e quella di un
//! titolo, [`crate::outline`]) li ritrova qui, byte per byte.

use fub_abi::edit::TextEdit;
use fub_abi::model::Span;

use crate::frontmatter::{bounds, lex, yaml_page, yaml_read};

/// Un link di proprietà com'è scritto: una stringa YAML che è soltanto un
/// `[[…]]`.
pub(crate) struct WrittenLink {
    inner: String,
    /// Per ogni byte di `inner`, e per la sua fine, dov'è scritto nel sorgente.
    at: Vec<usize>,
    quote: Option<char>,
}

impl WrittenLink {
    /// L'interno di `[[…]]`, come lo legge lo YAML.
    pub(crate) fn inner(&self) -> &str {
        &self.inner
    }

    /// L'edit che al posto di `range` dell'interno scrive `text`, come lo
    /// vogliono le virgolette attorno.
    pub(crate) fn replace(&self, range: std::ops::Range<usize>, text: &str) -> TextEdit {
        TextEdit::replace(
            Span::new(self.at[range.start], self.at[range.end]),
            yaml_page(text, self.quote),
        )
    }
}

/// I link delle proprietà di `source`, nell'ordine in cui sono scritti: ciò
/// che conta [`fub_abi::rules::properties::links`], tranne un interno su più
/// righe, che piegato dallo YAML non è più il testo e non si riscrive.
pub(crate) fn lone_links(source: &str) -> Vec<WrittenLink> {
    let Some((block, _)) = bounds(source) else {
        return Vec::new();
    };
    let text = &source[block.clone()];
    let mut links = Vec::new();
    for (value, quote) in lex(text).strings {
        let Some((read, at)) = yaml_read(&text[value.clone()], quote) else {
            continue;
        };
        let first = read.len() - read.trim_start().len() + 2;
        let Some(inner) = read
            .trim()
            .strip_prefix("[[")
            .and_then(|rest| rest.strip_suffix("]]"))
        else {
            continue;
        };
        // La stessa regola di `lone_wikilink`.
        if inner.contains("[[") || inner.contains("]]") || inner.contains('\n') {
            continue;
        }
        let base = block.start + value.start;
        links.push(WrittenLink {
            at: at[first..=first + inner.len()]
                .iter()
                .map(|at| base + at)
                .collect(),
            inner: inner.to_string(),
            quote,
        });
    }
    links
}
