//! Dove porta un collegamento in un file che si apre da solo.
//!
//! La resa di stampa lascia i link interni alla shell (`href="#"` e gli
//! attributi che dicono la nota, il titolo o il blocco) e i richiami delle note
//! a piè di pagina senza un indirizzo. Qui, un livello per volta (la nota, poi
//! ognuna di quelle incorporate):
//!
//! - gli `id` di una nota incorporata prendono un prefisso, o due note con un
//!   titolo uguale avrebbero lo stesso indirizzo;
//! - un link alla nota stessa va al suo titolo o blocco, uno a una nota
//!   esportata insieme va al file di quella;
//! - ogni altro link interno resta testo: nel file non ha dove portare;
//! - un richiamo e la sua nota a piè di pagina portano l'uno all'altra.

use std::collections::{BTreeMap, BTreeSet};
use std::fmt::Write as _;
use std::ops::Range;

use fub_abi::html::attr;
use fub_abi::model::{DocId, LinkTarget};
use fub_abi::rules::path::{percent_encode_path, relative_ref, resolution_key};
use fub_abi::traits::{IndexQuery, IndexResult, ReadApi, ResolvedRef};

use super::attributes;

/// Un tag d'apertura con almeno un attributo.
struct Tag {
    /// Dal `<` al `>` compresi.
    at: Range<usize>,
    /// Dove finisce il nome.
    name_end: usize,
    attrs: Vec<(String, String)>,
}

impl Tag {
    fn attr(&self, name: &str) -> Option<&str> {
        self.attrs
            .iter()
            .find(|(key, _)| key == name)
            .map(|(_, value)| value.as_str())
    }

    fn is(&self, html: &str, name: &str, class: &str) -> bool {
        &html[self.at.start + 1..self.name_end] == name && self.attr("class") == Some(class)
    }

    /// Il tratto della sorgente da cui viene l'elemento.
    fn source(&self) -> Option<Range<usize>> {
        let of = |name| self.attr(name)?.parse().ok();
        Some(of("data-fub-source-start")?..of("data-fub-source-end")?)
    }
}

/// I tag d'apertura di `html`. Quello i cui attributi non hanno la forma di
/// [`fub_abi::html::attr`] non è di una resa di Fub, e resta com'è.
fn tags(html: &str) -> Vec<Tag> {
    let mut found = Vec::new();
    let mut from = 0;
    while let Some(open) = html[from..].find('<').map(|at| at + from) {
        from = open + 1;
        if !html[from..].starts_with(|c: char| c.is_ascii_alphabetic()) {
            continue;
        }
        let Some(end) = html[open..].find('>').map(|at| at + open) else {
            break;
        };
        from = end + 1;
        let name_end = html[open..end]
            .find(char::is_whitespace)
            .map_or(end, |at| at + open);
        let written = html[name_end..end].trim_end();
        // `<details … open>`: un attributo senza valore sta in fondo.
        let written = written.strip_suffix(" open").unwrap_or(written);
        if let Some(attrs) = attributes(written).filter(|attrs| !attrs.is_empty()) {
            found.push(Tag {
                at: open..end + 1,
                name_end,
                attrs,
            });
        }
    }
    found
}

/// Come una pagina chiama le altre: la nota e il file di ognuna.
pub(super) struct Files<'a> {
    pub host: &'a dyn ReadApi,
    /// La nota di questo file.
    pub page: &'a DocId,
    /// Il file di ogni nota esportata insieme.
    pub names: &'a BTreeMap<DocId, String>,
}

impl Files<'_> {
    fn resolve(&self, target: LinkTarget, from: &DocId) -> Option<ResolvedRef> {
        match self.host.query_index(IndexQuery::Resolve {
            target,
            from: Some(from.clone()),
        }) {
            Ok(IndexResult::Resolved(found)) => found,
            _ => None,
        }
    }

    /// Il collegamento al file di `found`, se esce insieme a questo.
    fn other(&self, found: &ResolvedRef) -> Option<String> {
        let to = DocId::new(self.names.get(&found.doc)?.as_str());
        let here = DocId::new(self.names.get(self.page)?.as_str());
        let mut href = relative_ref(&here, &to);
        if let Some(anchor) = found.at.as_ref().and_then(|at| at.anchor.as_deref()) {
            let _ = write!(href, "#{}", percent_encode_path(anchor));
        }
        Some(href)
    }

    /// `html`, la resa di `from`, con ogni collegamento al suo posto. `level`
    /// è il numero della nota incorporata, 0 per quella del file.
    pub fn place(&self, html: &str, from: &DocId, level: usize) -> String {
        let prefix = match level {
            0 => String::new(),
            n => format!("fub-e{n}-"),
        };
        let tags = tags(html);
        let ids: BTreeSet<&str> = tags.iter().filter_map(|tag| tag.attr("id")).collect();

        // Le note a piè di pagina, col numero della loro definizione.
        let mut notes: BTreeMap<String, usize> = BTreeMap::new();
        for (n, tag) in tags
            .iter()
            .filter(|tag| tag.is(html, "div", "block-footnote-definition"))
            .enumerate()
        {
            if let Some(label) = tag.attr("data-label") {
                notes.entry(resolution_key(label)).or_insert(n + 1);
            }
        }

        // Gli elementi che un link cerca e che non hanno un `id` loro.
        let mut named: BTreeMap<usize, String> = BTreeMap::new();
        let mut links: BTreeMap<usize, Option<String>> = BTreeMap::new();
        for (n, tag) in tags.iter().enumerate() {
            let Some(target) = internal(html, tag) else {
                continue;
            };
            let part = matches!(
                &target,
                LinkTarget::Wiki { heading, block, .. } if heading.is_some() || block.is_some()
            );
            let href = self.resolve(target, from).and_then(|found| {
                if found.doc != *from {
                    if found.doc == *self.page && level > 0 {
                        // La nota del file, da dentro una che incorpora.
                        let anchor = found.at.and_then(|at| at.anchor).unwrap_or_default();
                        return Some(format!("#{}", percent_encode_path(&anchor)));
                    }
                    return self.other(&found);
                }
                let Some(at) = found.at else {
                    // Un titolo che non c'è non porta da nessuna parte; la nota
                    // intera è la cima della sua resa.
                    return (!part && level == 0).then(|| "#".to_owned());
                };
                let id = match at.anchor.filter(|anchor| ids.contains(anchor.as_str())) {
                    Some(anchor) => anchor,
                    None => {
                        let holder = holder(&tags, at.span.start)?;
                        match tags[holder].attr("id") {
                            Some(id) => id.to_owned(),
                            None => named
                                .entry(holder)
                                .or_insert_with(|| format!("fub-p{}", at.span.start))
                                .clone(),
                        }
                    }
                };
                Some(format!(
                    "#{}",
                    percent_encode_path(&format!("{prefix}{id}"))
                ))
            });
            links.insert(n, href);
        }

        let mut out = String::with_capacity(html.len());
        let mut done = 0;
        let mut notes_seen = 0;
        let mut called: BTreeSet<usize> = BTreeSet::new();
        for (n, tag) in tags.iter().enumerate() {
            out.push_str(&html[done..tag.at.start]);
            done = tag.at.end;
            let whole = &html[tag.at.clone()];
            if let Some(href) = links.get(&n) {
                out.push_str("<a");
                for (name, value) in tag.attrs.iter().filter(|(name, _)| name != "href") {
                    out.push_str(&attr(name, value));
                }
                if let Some(href) = href {
                    out.push_str(&attr("href", href));
                }
                out.push('>');
            } else if tag.is(html, "sup", "footnote-ref") {
                let note = tag
                    .attr("data-label")
                    .and_then(|label| notes.get(&resolution_key(label)));
                let end = html[done..].find("</sup>").map(|at| at + done);
                let (Some(&note), Some(end)) = (note, end) else {
                    out.push_str(whole);
                    continue;
                };
                // Il ritorno porta al primo richiamo.
                if called.insert(note) {
                    let id = attr("id", &format!("{prefix}fub-fnref-{note}"));
                    out.push_str(&format!("<sup{id}{}", &html[tag.name_end..tag.at.end]));
                } else {
                    out.push_str(whole);
                }
                let href = attr("href", &format!("#{prefix}fub-fn-{note}"));
                let _ = write!(out, "<a{href}>{}</a>", &html[done..end]);
                done = end;
            } else if tag.is(html, "div", "block-footnote-definition") {
                notes_seen += 1;
                let id = attr("id", &format!("{prefix}fub-fn-{notes_seen}"));
                let href = attr("href", &format!("#{prefix}fub-fnref-{notes_seen}"));
                let label = fub_abi::html::escape(tag.attr("data-label").unwrap_or_default());
                // L'`id` che la resa le dà, se c'è, cede il posto.
                out.push_str("<div");
                out.push_str(&id);
                for (name, value) in tag.attrs.iter().filter(|(name, _)| name != "id") {
                    out.push_str(&attr(name, value));
                }
                let _ = write!(out, "><a class=\"footnote-label\"{href}>{label}</a>");
            } else if let Some(id) = named.get(&n) {
                // In fondo al tag: chi rilegge un segnaposto ne guarda l'inizio.
                out.push_str(&html[tag.at.start..tag.at.end - 1]);
                out.push_str(&attr("id", &format!("{prefix}{id}")));
                out.push('>');
            } else if level > 0 {
                out.push_str(&prefixed(whole, tag, &prefix));
            } else {
                out.push_str(whole);
            }
        }
        out.push_str(&html[done..]);
        out
    }
}

/// Dove porta un link interno della resa di stampa.
fn internal(html: &str, tag: &Tag) -> Option<LinkTarget> {
    if tag.is(html, "a", "wikilink") {
        let part = |name| tag.attr(name).map(str::to_owned);
        return Some(LinkTarget::Wiki {
            page: part("data-wikilink-page").unwrap_or_default(),
            heading: part("data-wikilink-heading"),
            block: part("data-wikilink-block"),
        });
    }
    if tag.is(html, "a", "internal-path") {
        return tag
            .attr("data-path")
            .map(|path| LinkTarget::Path(path.to_owned()));
    }
    None
}

/// L'elemento più interno che viene dal byte `at` della sorgente.
fn holder(tags: &[Tag], at: usize) -> Option<usize> {
    tags.iter()
        .enumerate()
        .filter_map(|(n, tag)| Some((n, tag.source()?)))
        .filter(|(_, source)| source.contains(&at))
        .max_by_key(|(n, source)| (source.start, *n))
        .map(|(n, _)| n)
}

/// Il tag di una nota incorporata, con il suo `id` e i suoi rimandi interni
/// nello spazio di nomi di quella nota.
fn prefixed(whole: &str, tag: &Tag, prefix: &str) -> String {
    let mut out = whole.to_owned();
    if let Some(id) = tag.attr("id") {
        out = out.replacen(&attr("id", id), &attr("id", &format!("{prefix}{id}")), 1);
    }
    if let Some(to) = tag
        .attr("href")
        .and_then(|href| href.strip_prefix('#'))
        .filter(|to| !to.is_empty())
    {
        out = out.replacen(
            &attr("href", &format!("#{to}")),
            &attr("href", &format!("#{prefix}{to}")),
            1,
        );
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_tags_with_well_formed_attributes_are_read() {
        let html = "<p id=\"a\">x < y <b>z</b> <a href='no'>q</a></p><details class=\"c\" open>";
        let found: Vec<_> = tags(html).iter().map(|tag| &html[tag.at.clone()]).collect();
        assert_eq!(found, ["<p id=\"a\">", "<details class=\"c\" open>"]);
    }

    #[test]
    fn an_embedded_tag_moves_into_its_own_names() {
        let html = "<a href=\"#capo\"><h2 id=\"capo\"><a href=\"https://e.it/#x\">";
        let moved: Vec<_> = tags(html)
            .iter()
            .map(|tag| prefixed(&html[tag.at.clone()], tag, "e1-"))
            .collect();
        assert_eq!(
            moved,
            [
                "<a href=\"#e1-capo\">",
                "<h2 id=\"e1-capo\">",
                "<a href=\"https://e.it/#x\">"
            ]
        );
    }
}
