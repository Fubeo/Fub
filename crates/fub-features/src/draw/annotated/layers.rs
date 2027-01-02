//! I livelli del PDF che l'editor mostra.
//!
//! Un livello (un gruppo di contenuto facoltativo, OCG) si vede o no secondo
//! la configurazione di serie del documento, `/OCProperties /D`, e un
//! dizionario di appartenenza (OCMD) combina più livelli con una regola o con
//! un'espressione. L'editor mostra le pagine con pdf.js, e la pagina redatta
//! deve mostrare ciò che chi ha messo le coperture ha visto: né di meno, né
//! di più, perché un livello nascosto che riapparisse nell'immagine
//! porterebbe con sé ciò che nessuno ha guardato. `hayro` di queste regole
//! conosce una parte, e qui si rifanno quelle di pdf.js 6.3 per la
//! visualizzazione, casi limite compresi: un livello che `/OCGs` non elenca
//! si vede, uno stato `/ViewState /OFF` dell'uso lo nasconde.

use std::collections::{BTreeMap, HashMap};

use lopdf::{dictionary, Dictionary, Document, Object, ObjectId};

/// Quanto può essere annidata un'espressione di visibilità: un livello più a
/// fondo, per pdf.js, è un'espressione vuota.
const NESTING: usize = 10;

/// Quante voci dell'elenco `/Order` si leggono: oltre, il lettore mostra i
/// livelli senza un elenco suo. Che cosa si vede sulle pagine non cambia.
const ORDER_MAX: usize = 100_000;

/// I livelli della configurazione di serie, e quali si vedono.
#[derive(Debug, Default)]
pub(super) struct Layers {
    groups: BTreeMap<ObjectId, bool>,
}

/// Le espressioni `/VE` già decise: l'array, per il suo posto in memoria, e a
/// che profondità.
type Decided = HashMap<(*const Object, usize), Option<bool>>;

impl Layers {
    /// I livelli di `doc`. Senza `/OCProperties`, senza `/D` o senza un
    /// elenco `/OCGs` non ce ne sono, e tutto si vede.
    pub(super) fn of(doc: &Document) -> Layers {
        let groups = (|| {
            let catalog = doc.catalog().ok()?;
            let properties = dict(doc, catalog.get(b"OCProperties").ok()?)?;
            let default = dict(doc, properties.get(b"D").ok()?)?;
            let listed = array(doc, properties.get(b"OCGs").ok()?)?;
            let mut groups = BTreeMap::new();
            for item in listed {
                if let Object::Reference(id) = item {
                    if doc.get_dictionary(*id).is_ok() {
                        groups.insert(*id, true);
                    }
                }
            }
            let base = default.get(b"BaseState").and_then(Object::as_name).ok();
            if base == Some(b"OFF".as_slice()) {
                groups.values_mut().for_each(|visible| *visible = false);
            }
            for (key, state) in [(b"ON".as_slice(), true), (b"OFF".as_slice(), false)] {
                let Some(list) = default.get(key).ok().and_then(|value| array(doc, value)) else {
                    continue;
                };
                for item in list {
                    if let Some(visible) =
                        item.as_reference().ok().and_then(|id| groups.get_mut(&id))
                    {
                        *visible = state;
                    }
                }
            }
            for (id, visible) in groups.iter_mut() {
                if *visible && view_off(doc, *id) {
                    *visible = false;
                }
            }
            Some(groups)
        })()
        .unwrap_or_default();
        Layers { groups }
    }

    /// Vero se il contenuto con `/OC` uguale a `oc` si vede. Ciò che non è
    /// un livello né un dizionario di appartenenza si vede.
    pub(super) fn visible(&self, doc: &Document, oc: &Object) -> bool {
        if self.groups.is_empty() {
            return true;
        }
        let id = oc.as_reference().ok();
        let Some(dict) = dict(doc, oc) else {
            return true;
        };
        match dict.get(b"Type").and_then(Object::as_name).ok() {
            Some(b"OCG") => id.is_none_or(|id| self.group(id).unwrap_or(true)),
            Some(b"OCMD") => self.membership(doc, dict),
            _ => true,
        }
    }

    /// Se un livello elencato si vede; `None` se l'elenco non lo ha.
    fn group(&self, id: ObjectId) -> Option<bool> {
        self.groups.get(&id).copied()
    }

    fn membership(&self, doc: &Document, dict: &Dictionary) -> bool {
        if let Some(visible) = dict
            .get(b"VE")
            .ok()
            .and_then(|value| array(doc, value))
            .and_then(|items| self.expression(doc, items, 1, &mut Decided::new()))
        {
            return visible;
        }
        // I livelli dell'elenco: uno solo, o un array. Un elemento che non è
        // un riferimento a un livello elencato decide per «si vede».
        let ids: Vec<Option<ObjectId>> = match dict.get(b"OCGs") {
            Ok(Object::Array(items)) => items.iter().map(|item| item.as_reference().ok()).collect(),
            Ok(Object::Reference(id)) => match doc.get_object(*id) {
                Ok(Object::Array(items)) => {
                    items.iter().map(|item| item.as_reference().ok()).collect()
                }
                Ok(Object::Dictionary(_)) => vec![Some(*id)],
                _ => return true,
            },
            Ok(Object::Dictionary(_)) => vec![None],
            _ => return true,
        };
        let policy = dict
            .get(b"P")
            .and_then(Object::as_name)
            .ok()
            .unwrap_or(b"AnyOn");
        let states = ids.into_iter().map(|id| id.and_then(|id| self.group(id)));
        match policy {
            b"AnyOn" => {
                for state in states {
                    match state {
                        None | Some(true) => return true,
                        Some(false) => {}
                    }
                }
                false
            }
            b"AllOn" => {
                for state in states {
                    match state {
                        None => return true,
                        Some(false) => return false,
                        Some(true) => {}
                    }
                }
                true
            }
            b"AnyOff" => {
                for state in states {
                    match state {
                        None | Some(false) => return true,
                        Some(true) => {}
                    }
                }
                false
            }
            b"AllOff" => {
                for state in states {
                    match state {
                        None => return true,
                        Some(true) => return false,
                        Some(false) => {}
                    }
                }
                true
            }
            _ => true,
        }
    }

    /// Se ciò che ha l'espressione `items` si vede, come la legge pdf.js: un
    /// operatore valido e almeno un termine, altrimenti niente. Una regola che
    /// torna in più termini si decide una volta sola.
    fn expression(
        &self,
        doc: &Document,
        items: &[Object],
        depth: usize,
        decided: &mut Decided,
    ) -> Option<bool> {
        if depth > NESTING || items.len() < 2 {
            return None;
        }
        let key = (items.as_ptr(), depth);
        if let Some(known) = decided.get(&key) {
            return *known;
        }
        let result = self.decide(doc, items, depth, decided);
        decided.insert(key, result);
        result
    }

    fn decide(
        &self,
        doc: &Document,
        items: &[Object],
        depth: usize,
        decided: &mut Decided,
    ) -> Option<bool> {
        let operator = doc.dereference(&items[0]).ok()?.1.as_name().ok()?;
        if !matches!(operator, b"And" | b"Or" | b"Not") {
            return None;
        }
        let mut empty = true;
        for item in &items[1..] {
            let state = match doc.dereference(item) {
                // Un'espressione annidata che non si legge vale vera.
                Ok((_, Object::Array(nested))) => self
                    .expression(doc, nested, depth + 1, decided)
                    .unwrap_or(true),
                Ok(_) => match item.as_reference() {
                    // Un livello non elencato decide per «si vede».
                    Ok(id) => match self.group(id) {
                        Some(state) => state,
                        None => return Some(true),
                    },
                    Err(_) => continue,
                },
                Err(_) => continue,
            };
            empty = false;
            match operator {
                b"And" if !state => return Some(false),
                b"Or" if state => return Some(true),
                b"Not" => return Some(!state),
                _ => {}
            }
        }
        Some(empty || operator == b"And")
    }

    /// Gli stessi livelli in un documento dove il livello `old` è
    /// `copied[old]`.
    pub(super) fn translated(&self, copied: &BTreeMap<ObjectId, ObjectId>) -> Layers {
        Layers {
            groups: self
                .groups
                .iter()
                .filter_map(|(old, visible)| Some((*copied.get(old)?, *visible)))
                .collect(),
        }
    }
}

/// Le `/OCProperties` di `doc` con i soli livelli di `copied`, che dà il
/// numero nuovo di ciascuno: la configurazione di serie, senza il suo nome né
/// le altre. Nell'elenco che un lettore mostra (`/Order`) un titolo resta
/// solo se sotto ha un livello che c'è. `None` se di livelli non ne resta.
pub(super) fn properties(
    doc: &Document,
    copied: &BTreeMap<ObjectId, ObjectId>,
) -> Option<Dictionary> {
    let own = dict(doc, doc.catalog().ok()?.get(b"OCProperties").ok()?)?;
    let default = dict(doc, own.get(b"D").ok()?)?;
    let groups = |list: &Object| -> Vec<Object> {
        array(doc, list)
            .into_iter()
            .flatten()
            .filter_map(|item| copied.get(&item.as_reference().ok()?))
            .map(|new| Object::Reference(*new))
            .collect()
    };
    let listed = groups(own.get(b"OCGs").ok()?);
    if listed.is_empty() {
        return None;
    }
    let mut kept = Dictionary::new();
    for key in [b"BaseState".as_slice(), b"Intent", b"ListMode"] {
        if let Some((_, Object::Name(name))) =
            default.get(key).ok().and_then(|v| doc.dereference(v).ok())
        {
            kept.set(key.to_vec(), Object::Name(name.clone()));
        }
    }
    for key in [b"ON".as_slice(), b"OFF", b"Locked"] {
        let list = default.get(key).map(groups).unwrap_or_default();
        if !list.is_empty() {
            kept.set(key.to_vec(), list);
        }
    }
    if let Some(items) = default.get(b"Order").ok().and_then(|v| array(doc, v)) {
        if let Some(order) = order(doc, items, copied, 0, &mut 0) {
            kept.set("Order", order);
        }
    }
    if let Some(sets) = default.get(b"RBGroups").ok().and_then(|v| array(doc, v)) {
        let sets: Vec<Object> = sets
            .iter()
            .map(groups)
            .filter(|set| !set.is_empty())
            .map(Object::Array)
            .collect();
        kept.set("RBGroups", sets);
    }
    if let Some(rules) = default.get(b"AS").ok().and_then(|v| array(doc, v)) {
        let rules: Vec<Object> = rules
            .iter()
            .filter_map(|rule| {
                let rule = dict(doc, rule)?;
                let groups = rule.get(b"OCGs").map(groups).unwrap_or_default();
                let event = rule.get(b"Event").and_then(Object::as_name).ok()?;
                let categories: Vec<Object> = array(doc, rule.get(b"Category").ok()?)?
                    .iter()
                    .filter(|item| matches!(item, Object::Name(_)))
                    .cloned()
                    .collect();
                (!groups.is_empty()).then(|| {
                    Object::Dictionary(dictionary! {
                        "Event" => Object::Name(event.to_vec()),
                        "Category" => categories,
                        "OCGs" => groups,
                    })
                })
            })
            .collect();
        kept.set("AS", rules);
    }
    Some(dictionary! { "OCGs" => listed, "D" => kept })
}

/// L'elenco `/Order` con i soli livelli di `copied`. I figli di un livello che
/// non c'è salgono al suo posto. `None` se le voci lette, contate in `read`,
/// sono più di [`ORDER_MAX`].
fn order(
    doc: &Document,
    items: &[Object],
    copied: &BTreeMap<ObjectId, ObjectId>,
    depth: usize,
    read: &mut usize,
) -> Option<Vec<Object>> {
    let mut out = Vec::new();
    if depth > NESTING {
        return Some(out);
    }
    let mut parent = false;
    for item in items {
        *read += 1;
        if *read > ORDER_MAX {
            return None;
        }
        if let Some(nested) = array(doc, item) {
            let titled = matches!(nested.first(), Some(Object::String(..)));
            let inner = order(doc, nested, copied, depth + 1, read)?;
            if inner.is_empty() {
                continue;
            }
            if titled {
                let mut group = vec![nested[0].clone()];
                group.extend(inner);
                out.push(Object::Array(group));
            } else if parent {
                out.push(Object::Array(inner));
            } else {
                out.extend(inner);
            }
        } else if let Some(new) = item.as_reference().ok().and_then(|id| copied.get(&id)) {
            out.push(Object::Reference(*new));
            parent = true;
        } else {
            parent = false;
        }
    }
    Some(out)
}

/// Vero se l'uso del livello dice che a schermo non si vede.
fn view_off(doc: &Document, id: ObjectId) -> bool {
    let state = || -> Option<bool> {
        let usage = dict(doc, doc.get_dictionary(id).ok()?.get(b"Usage").ok()?)?;
        let view = dict(doc, usage.get(b"View").ok()?)?;
        Some(view.get(b"ViewState").and_then(Object::as_name).ok()? == b"OFF")
    };
    state().unwrap_or(false)
}

fn dict<'a>(doc: &'a Document, value: &'a Object) -> Option<&'a Dictionary> {
    doc.dereference(value).ok()?.1.as_dict().ok()
}

fn array<'a>(doc: &'a Document, value: &'a Object) -> Option<&'a Vec<Object>> {
    doc.dereference(value).ok()?.1.as_array().ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Un documento con tre livelli: `a` acceso, `b` spento, `c` acceso ma
    /// spento a schermo dall'uso; `d` non è elencato.
    fn document() -> (Document, [ObjectId; 4]) {
        let mut doc = Document::with_version("1.7");
        let a =
            doc.add_object(dictionary! { "Type" => "OCG", "Name" => Object::string_literal("A") });
        let b =
            doc.add_object(dictionary! { "Type" => "OCG", "Name" => Object::string_literal("B") });
        let c = doc.add_object(dictionary! {
            "Type" => "OCG",
            "Usage" => dictionary! { "View" => dictionary! { "ViewState" => "OFF" } },
        });
        let d = doc.add_object(dictionary! { "Type" => "OCG" });
        let catalog = doc.add_object(dictionary! {
            "Type" => "Catalog",
            "OCProperties" => dictionary! {
                "OCGs" => vec![a.into(), b.into(), c.into()],
                "D" => dictionary! { "OFF" => vec![b.into(), d.into()] },
            },
        });
        doc.trailer.set("Root", catalog);
        (doc, [a, b, c, d])
    }

    fn ocmd(doc: &mut Document, dict: Dictionary) -> Object {
        let mut dict = dict;
        dict.set("Type", "OCMD");
        Object::Reference(doc.add_object(dict))
    }

    #[test]
    fn groups_follow_the_default_configuration_and_the_view_usage() {
        let (doc, [a, b, c, d]) = document();
        let layers = Layers::of(&doc);
        assert!(layers.visible(&doc, &Object::Reference(a)));
        assert!(!layers.visible(&doc, &Object::Reference(b)));
        assert!(!layers.visible(&doc, &Object::Reference(c)));
        // Un livello che l'elenco non ha si vede, anche se `/OFF` lo nomina.
        assert!(layers.visible(&doc, &Object::Reference(d)));
        assert!(layers.visible(&doc, &Object::Null));
        // In un altro documento, con altri numeri, lo stato resta lo stesso.
        let copied = BTreeMap::from([(a, b), (b, a)]);
        let layers = layers.translated(&copied);
        assert!(!layers.visible(&doc, &Object::Reference(a)));
        assert!(layers.visible(&doc, &Object::Reference(b)));
    }

    #[test]
    fn the_configuration_keeps_only_the_layers_that_are_there() {
        let (mut doc, [a, b, c, d]) = document();
        let title = |text: &str| Object::string_literal(text);
        let root = doc.trailer.get(b"Root").unwrap().as_reference().unwrap();
        doc.get_dictionary_mut(root).unwrap().set(
            "OCProperties",
            dictionary! {
                "OCGs" => vec![a.into(), b.into(), c.into(), d.into()],
                "Configs" => vec![dictionary! { "Name" => title("altra") }.into()],
                "D" => dictionary! {
                    "Name" => title("nome"), "Creator" => title("chi"), "BaseState" => "ON",
                    "OFF" => vec![b.into(), d.into()], "Locked" => vec![a.into()],
                    "Order" => vec![
                        a.into(),
                        vec![b.into(), c.into()].into(),
                        vec![title("vuoto"), a.into()].into(),
                        vec![title("pieno"), d.into(), vec![a.into()].into()].into(),
                    ],
                    "RBGroups" => vec![vec![a.into(), b.into()].into(), vec![a.into()].into()],
                    "AS" => vec![dictionary! { "Event" => "View", "Category" => vec!["View".into()], "OCGs" => vec![a.into(), c.into()] }.into()],
                },
            },
        );
        let copied = BTreeMap::from([(b, (71, 0)), (c, (72, 0)), (d, (73, 0))]);
        let new = |n: u32| Object::Reference((n, 0));
        assert_eq!(
            properties(&doc, &copied).unwrap(),
            dictionary! {
                "OCGs" => vec![new(71), new(72), new(73)],
                "D" => dictionary! {
                    "BaseState" => "ON", "OFF" => vec![new(71), new(73)],
                    "Order" => vec![new(71), new(72), vec![title("pieno"), new(73)].into()],
                    "RBGroups" => vec![vec![new(71)].into()],
                    "AS" => vec![dictionary! { "Event" => "View", "Category" => vec!["View".into()], "OCGs" => vec![new(72)] }.into()],
                },
            }
        );
        assert_eq!(properties(&doc, &BTreeMap::new()), None);
    }

    #[test]
    fn the_base_state_off_hides_what_on_does_not_list() {
        let (mut doc, [a, b, ..]) = document();
        let root = doc.trailer.get(b"Root").unwrap().as_reference().unwrap();
        let catalog = doc.get_dictionary_mut(root).unwrap();
        catalog.set(
            "OCProperties",
            dictionary! {
                "OCGs" => vec![a.into(), b.into()],
                "D" => dictionary! { "BaseState" => "OFF", "ON" => vec![b.into()] },
            },
        );
        let layers = Layers::of(&doc);
        assert!(!layers.visible(&doc, &Object::Reference(a)));
        assert!(layers.visible(&doc, &Object::Reference(b)));
    }

    #[test]
    fn membership_policies_and_expressions_are_those_of_pdf_js() {
        let (mut doc, [a, b, c, d]) = document();
        let both = vec![Object::Reference(a), Object::Reference(b)];
        let cases = [
            (dictionary! { "OCGs" => both.clone() }, true),
            (
                dictionary! { "OCGs" => both.clone(), "P" => "AllOn" },
                false,
            ),
            (
                dictionary! { "OCGs" => both.clone(), "P" => "AnyOff" },
                true,
            ),
            (
                dictionary! { "OCGs" => both.clone(), "P" => "AllOff" },
                false,
            ),
            (dictionary! { "OCGs" => vec![b.into(), c.into()] }, false),
            // Un livello non elencato decide per «si vede».
            (
                dictionary! { "OCGs" => vec![b.into(), d.into()], "P" => "AllOn" },
                false,
            ),
            (
                dictionary! { "OCGs" => vec![d.into(), b.into()], "P" => "AllOn" },
                true,
            ),
            // Un elenco vuoto: nessuno acceso.
            (dictionary! { "OCGs" => Vec::<Object>::new() }, false),
            (dictionary! { "OCGs" => b }, false),
            (dictionary! { "P" => "AllOff" }, true),
            (dictionary! { "OCGs" => both.clone(), "P" => "Some" }, true),
            // L'espressione vince sull'elenco.
            (
                dictionary! { "OCGs" => both.clone(), "VE" => vec!["Not".into(), b.into()] },
                true,
            ),
            (
                dictionary! { "VE" => vec!["And".into(), a.into(), b.into()] },
                false,
            ),
            (
                dictionary! { "VE" => vec!["Or".into(), b.into(), vec!["Not".into(), c.into()].into()] },
                true,
            ),
            (
                dictionary! { "VE" => vec!["And".into(), a.into(), vec!["Xor".into(), b.into()].into()] },
                true,
            ),
            // Un operatore che non c'è lascia la parola all'elenco.
            (
                dictionary! { "VE" => vec!["Xor".into(), a.into()], "OCGs" => vec![b.into()] },
                false,
            ),
        ];
        let layers = Layers::of(&doc);
        for (dict, expected) in cases {
            let shown = format!("{dict:?}");
            let oc = ocmd(&mut doc, dict);
            assert_eq!(layers.visible(&doc, &oc), expected, "{shown}");
        }
    }

    #[test]
    fn a_deep_expression_reads_as_empty() {
        let (mut doc, [_, b, ..]) = document();
        let mut nested: Object = vec!["Not".into(), b.into()].into();
        for _ in 0..NESTING {
            nested = vec!["And".into(), nested].into();
        }
        let oc = ocmd(&mut doc, dictionary! { "VE" => nested });
        // Oltre il decimo livello l'espressione più interna è vuota, e vale
        // vera: `Not b` non si legge più.
        assert!(Layers::of(&doc).visible(&doc, &oc));
    }

    #[test]
    fn without_a_configuration_everything_is_visible() {
        let (mut doc, [_, b, ..]) = document();
        let root = doc.trailer.get(b"Root").unwrap().as_reference().unwrap();
        doc.get_dictionary_mut(root)
            .unwrap()
            .remove(b"OCProperties");
        assert!(Layers::of(&doc).visible(&doc, &Object::Reference(b)));
    }
}
