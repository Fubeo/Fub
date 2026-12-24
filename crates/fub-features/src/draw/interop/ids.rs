//! Un id per ogni oggetto che esce. Un SVG può ripetere lo stesso id: ogni
//! oggetto si distingue allora per il suo posto nel documento, e i file dei
//! due programmi non hanno mai due elementi con lo stesso id.
//!
//! Una regola di `<style>` per id vale però per ogni elemento che lo porta.
//! Chi cambia id, o sta accanto o dentro a uno che lo cambia, tiene nel suo
//! `style` ciò che le regole gli danno nel file ([`painted`]).

use std::collections::{HashMap, HashSet};

use resvg::usvg::roxmltree::{Document, Node, NodeId};
use simplecss::{AttributeOperator, Declaration, Element, PseudoClass, StyleSheet};

/// L'id che un elemento ha nel file, dall'id con cui esce; soltanto i
/// diversi.
pub(super) type Names = HashMap<String, String>;

/// Un disegno con un id diverso per ogni elemento.
pub(super) struct Unique {
    /// Il testo da cui si legge la scena.
    pub(super) scene: String,
    /// Lo stesso, con gli stili delle regole per id: ciò che si disegna.
    pub(super) painted: String,
    pub(super) names: Names,
}

/// `text` con un id diverso per ogni elemento: il primo tiene il suo, quindi
/// chi lo nomina trova lui, come in un browser, e gli altri ne prendono uno
/// che nessuno ha e che il testo non nomina. `None` se ogni elemento ha già il suo.
pub(super) fn unique(text: &str, xml: &Document<'_>) -> Option<Unique> {
    let ids = || {
        xml.descendants()
            .filter_map(|node| Some((node, node.attribute_node("id")?)))
            .filter(|(_, id)| !id.value().is_empty())
    };
    let named = text.split('#').skip(1).map(|after| {
        let end = after.find(|c: char| !c.is_alphanumeric() && !matches!(c, '_' | '-' | '.' | ':'));
        &after[..end.unwrap_or(after.len())]
    });
    let taken: HashSet<&str> = ids().map(|(_, id)| id.value()).chain(named).collect();
    let mut seen: HashMap<&str, usize> = HashMap::new();
    let mut names = Names::new();
    let mut renamed = Renamed::new();
    let mut added: Vec<(usize, String)> = Vec::new();
    // Ciò che un'entità ripete sta nel testo una volta sola: ha un id solo.
    let mut written: HashMap<usize, Option<String>> = HashMap::new();
    for (node, id) in ids() {
        let at = id.range_value().end;
        if let Some(name) = written.get(&at) {
            renamed.extend(name.clone().map(|name| (node.id(), name)));
            continue;
        }
        let count = seen.entry(id.value()).or_insert(0);
        *count += 1;
        if *count == 1 {
            written.insert(at, None);
            continue;
        }
        let mut tail = format!("_{count}");
        while taken.contains(format!("{}{tail}", id.value()).as_str()) {
            *count += 1;
            tail = format!("_{count}");
        }
        let name = format!("{}{tail}", id.value());
        names.insert(name.clone(), id.value().to_string());
        written.insert(at, Some(name.clone()));
        renamed.insert(node.id(), name);
        added.push((at, tail));
    }
    if added.is_empty() {
        return None;
    }
    let scene = with(text, added.clone());
    added.extend(painted(text, xml, &renamed));
    let painted = with(text, added);
    Some(Unique {
        scene,
        painted,
        names,
    })
}

/// `text` con le aggiunte, ognuna al suo posto e una sola volta.
fn with(text: &str, mut added: Vec<(usize, String)>) -> String {
    added.sort();
    added.dedup_by_key(|(at, _)| *at);
    let mut out = String::with_capacity(text.len() + added.len() * 8);
    let mut from = 0;
    for (at, more) in added {
        out.push_str(&text[from..at]);
        out.push_str(&more);
        from = at;
    }
    out.push_str(&text[from..]);
    out
}

/// Gli id nuovi.
type Renamed = HashMap<NodeId, String>;

/// Gli stili da aggiungere: di ogni elemento per cui le regole che valgono
/// non sono più le stesse coi nuovi id, tutto ciò che le regole gli danno.
/// Va prima del suo `style`, che vince.
fn painted(text: &str, xml: &Document<'_>, renamed: &Renamed) -> Vec<(usize, String)> {
    // Gli stessi fogli che legge `usvg`.
    let mut sheet = StyleSheet::new();
    for style in xml.descendants().filter(|n| n.has_tag_name("style")) {
        if matches!(style.attribute("type"), None | Some("text/css")) {
            sheet.parse_more(style.text().unwrap_or_default());
        }
    }
    let by_id: Vec<_> = sheet
        .rules
        .iter()
        .map(|rule| &rule.selector)
        .filter(|selector| selector.to_string().contains("[id"))
        .collect();
    if by_id.is_empty() {
        return Vec::new();
    }
    let nobody = Renamed::new();
    let mut added = Vec::new();
    for node in xml.descendants().filter(Node::is_element) {
        let (before, after) = (Styled(node, &nobody), Styled(node, renamed));
        if by_id
            .iter()
            .all(|s| s.matches(&before) == s.matches(&after))
        {
            continue;
        }
        let mut wins: Vec<&Declaration<'_>> = Vec::new();
        let rules = sheet.rules.iter().filter(|r| r.selector.matches(&before));
        for new in rules.flat_map(|rule| &rule.declarations) {
            let same = wins.iter().position(|old| old.name == new.name);
            match same {
                Some(at) if wins[at].important && !new.important => continue,
                Some(at) => drop(wins.remove(at)),
                None => {}
            }
            wins.push(new);
        }
        let mut css = String::new();
        for Declaration {
            name,
            value,
            important,
        } in wins
        {
            let important = if *important { " !important" } else { "" };
            css.push_str(&format!("{name}:{value}{important};"));
        }
        let css = fub_abi::html::escape(&css);
        match node.attribute_node("style") {
            Some(style) => added.push((style.range_value().start, css)),
            None => {
                let name = node.range().start + 1;
                let end = text[name..].find(|c: char| c.is_whitespace() || c == '/' || c == '>');
                if let Some(end) = end {
                    added.push((name + end, format!(" style=\"{css}\"")));
                }
            }
        }
    }
    added
}

/// Un elemento come lo guardano le regole, con gli id nuovi: per il resto
/// come in `usvg`.
struct Styled<'a, 'input>(Node<'a, 'input>, &'a Renamed);

impl Element for Styled<'_, '_> {
    fn parent_element(&self) -> Option<Self> {
        self.0.parent_element().map(|node| Styled(node, self.1))
    }

    fn prev_sibling_element(&self) -> Option<Self> {
        let before = self.0.prev_sibling_element();
        before.map(|node| Styled(node, self.1))
    }

    fn has_local_name(&self, name: &str) -> bool {
        self.0.tag_name().name() == name
    }

    fn attribute_matches(&self, name: &str, operator: AttributeOperator<'_>) -> bool {
        let new = self.1.get(&self.0.id()).filter(|_| name == "id");
        let value = new.map(String::as_str).or_else(|| self.0.attribute(name));
        value.is_some_and(|value| operator.matches(value))
    }

    fn pseudo_class_matches(&self, class: PseudoClass<'_>) -> bool {
        matches!(class, PseudoClass::FirstChild) && self.prev_sibling_element().is_none()
    }
}

/// `id`, o il primo con un `_` in più che `taken` non ha.
pub(super) fn free(mut id: String, taken: impl Fn(&str) -> bool) -> String {
    while taken(&id) {
        id.push('_');
    }
    id
}
