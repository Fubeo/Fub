//! L'identità dei commenti, delle note e dei permessi fra file, modello e
//! byte del codec.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use quick_xml::events::{BytesStart, Event};
use quick_xml::Reader;

use wordcraft_doc::para::NoteKind;
use wordcraft_doc::{Block, Document, InlineObject};

use crate::fidelity::each_paragraph;
use crate::flow::Main;
use crate::inventory::NS_W;

use super::root::{root_of, Declarations, NS_MC};
use super::{shape, xml, GraftError};

/// Un riferimento che il modello tiene come oggetto del paragrafo.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub(super) enum Ref {
    CommentStart,
    CommentEnd,
    Footnote,
    Endnote,
    PermStart,
    PermEnd,
}

impl Ref {
    pub(super) fn of_element(local: &str) -> Option<Ref> {
        Some(match local {
            "commentRangeStart" => Ref::CommentStart,
            "commentRangeEnd" => Ref::CommentEnd,
            "footnoteReference" => Ref::Footnote,
            "endnoteReference" => Ref::Endnote,
            "permStart" => Ref::PermStart,
            "permEnd" => Ref::PermEnd,
            _ => return None,
        })
    }

    /// La famiglia di numeri: inizio e fine di un intervallo ne condividono
    /// uno, e un `w:commentReference` è quello del suo commento.
    pub(super) fn family(self) -> &'static str {
        match self {
            Ref::CommentStart | Ref::CommentEnd => "comment",
            Ref::Footnote => "footnote",
            Ref::Endnote => "endnote",
            Ref::PermStart | Ref::PermEnd => "perm",
        }
    }

    fn of_object(object: &InlineObject) -> Option<(Ref, u32)> {
        Some(match object {
            InlineObject::CommentStart { id } => (Ref::CommentStart, *id),
            InlineObject::CommentEnd { id } => (Ref::CommentEnd, *id),
            InlineObject::NoteRef { kind, id, .. } => match kind {
                NoteKind::Footnote => (Ref::Footnote, *id),
                NoteKind::Endnote => (Ref::Endnote, *id),
            },
            InlineObject::PermStart { id, .. } => (Ref::PermStart, *id),
            InlineObject::PermEnd { id } => (Ref::PermEnd, *id),
            _ => return None,
        })
    }
}

/// Visita gli elementi di un frammento dell'XML del documento, con il loro
/// spazio dei nomi, nell'ordine del file. `scope` sono le dichiarazioni della
/// radice. Il contenuto di `mc:Fallback` ripete quello della scelta e non si
/// visita.
pub(super) fn each_element(
    bytes: &[u8],
    scope: &Declarations,
    f: &mut dyn FnMut(&str, &str, &BytesStart<'_>) -> Result<(), GraftError>,
) -> Result<(), GraftError> {
    let mut reader = Reader::from_reader(bytes);
    let mut scopes: Vec<Declarations> = vec![scope.clone()];
    loop {
        let event = reader.read_event().map_err(xml)?;
        let (start, empty) = match event {
            Event::Start(start) => (start, false),
            Event::Empty(start) => (start, true),
            Event::End(_) => {
                scopes.pop();
                continue;
            }
            Event::Eof => break,
            _ => continue,
        };
        let local_decl = declarations_of(&start)?;
        let (prefix, local) = split_name(start.name().as_ref());
        let ns = lookup(&prefix, &local_decl, &scopes).unwrap_or_default();
        if ns == NS_MC && local == "Fallback" && !empty {
            reader.read_to_end(start.name()).map_err(xml)?;
            continue;
        }
        f(&ns, &local, &start)?;
        if !empty {
            scopes.push(local_decl);
        }
    }
    Ok(())
}

/// Le dichiarazioni di spazi dei nomi di un tag.
pub(super) fn declarations_of(start: &BytesStart<'_>) -> Result<Declarations, GraftError> {
    let mut out = Vec::new();
    for attr in start.attributes() {
        let attr = attr.map_err(xml)?;
        let key = attr.key.as_ref();
        let value = String::from_utf8_lossy(&attr.value).into_owned();
        if key == b"xmlns" {
            out.push((String::new(), value));
        } else if let Some(prefix) = key.strip_prefix(b"xmlns:") {
            out.push((String::from_utf8_lossy(prefix).into_owned(), value));
        }
    }
    Ok(out)
}

pub(super) fn split_name(name: &[u8]) -> (String, String) {
    let name = String::from_utf8_lossy(name).into_owned();
    match name.split_once(':') {
        Some((prefix, local)) => (prefix.to_string(), local.to_string()),
        None => (String::new(), name),
    }
}

/// Lo spazio dei nomi di `prefix`, fra le dichiarazioni del tag e quelle in
/// vigore.
pub(super) fn lookup(
    prefix: &str,
    local: &Declarations,
    scopes: &[Declarations],
) -> Option<String> {
    local
        .iter()
        .rev()
        .chain(scopes.iter().rev().flat_map(|s| s.iter().rev()))
        .find(|(p, _)| p == prefix)
        .map(|(_, uri)| uri.clone())
}

/// Il valore di `w:id` di un tag del documento.
pub(super) fn w_id(
    start: &BytesStart<'_>,
    scope: &[Declarations],
) -> Result<Option<String>, GraftError> {
    let local = declarations_of(start)?;
    for attr in start.attributes() {
        let attr = attr.map_err(xml)?;
        let (prefix, name) = split_name(attr.key.as_ref());
        if name == "id"
            && !prefix.is_empty()
            && lookup(&prefix, &local, scope).as_deref() == Some(NS_W)
        {
            return Ok(Some(String::from_utf8_lossy(&attr.value).into_owned()));
        }
    }
    Ok(None)
}

/// I riferimenti di un frammento, nell'ordine del file.
pub(super) fn file_refs(
    bytes: &[u8],
    scope: &Declarations,
) -> Result<Vec<(Ref, String)>, GraftError> {
    let mut out = Vec::new();
    let scopes = [scope.clone()];
    each_element(bytes, scope, &mut |ns, local, start| {
        if ns == NS_W {
            if let Some(kind) = Ref::of_element(local) {
                let id =
                    w_id(start, &scopes)?.ok_or_else(|| shape(format!("{local} without id")))?;
                out.push((kind, id));
            }
        }
        Ok(())
    })?;
    Ok(out)
}

/// I riferimenti dei blocchi di un documento, nell'ordine in cui il file li
/// scrive: i paragrafi in ordine, gli oggetti di ognuno in ordine, e dentro
/// una casella di testo i paragrafi della sua storia.
pub(super) fn model_refs(document: &Document, blocks: &[Arc<Block>]) -> Vec<(Ref, u32)> {
    fn walk(document: &Document, block: &Block, depth: usize, out: &mut Vec<(Ref, u32)>) {
        each_paragraph(block, &mut |paragraph| {
            for object in &paragraph.objects {
                if let Some(found) = Ref::of_object(object) {
                    out.push(found);
                }
                // Una catena di caselle che torna su sé stessa si ferma.
                if depth < 16 {
                    for id in object.text_boxes() {
                        if let Some(part) = document.parts.get(&id) {
                            for block in &part.blocks {
                                walk(document, block, depth + 1, out);
                            }
                        }
                    }
                }
            }
        });
    }
    let mut out = Vec::new();
    for block in blocks {
        walk(document, block, 0, &mut out);
    }
    out
}

/// Il numero di ogni oggetto del modello nei byte di un pacchetto, per
/// famiglia: il k-esimo riferimento di una specie in un'unità è il k-esimo
/// oggetto di quella specie nei blocchi dell'unità. Una famiglia in cui i
/// conteggi non tornano, o in cui un oggetto avrebbe due numeri, è
/// **ambigua**: chi la incontra non innesta.
#[derive(Debug, Default)]
pub(super) struct Identity {
    /// (famiglia, id del modello) → numero nel file.
    pub(super) file: HashMap<(&'static str, u32), String>,
    /// (famiglia, numero nel file) → id del modello.
    pub(super) model: HashMap<(&'static str, String), u32>,
    pub(super) ambiguous: HashSet<&'static str>,
}

impl Identity {
    pub(super) fn of(
        main: &Main,
        xml_bytes: &[u8],
        document: &Document,
    ) -> Result<Identity, GraftError> {
        let (_, scope) = root_of(&xml_bytes[main.scan.root.clone()])?;
        let mut out = Identity::default();
        for unit in &main.scan.units {
            let found = file_refs(&xml_bytes[unit.bytes.clone()], &scope)?;
            let blocks = document
                .body
                .get(unit.blocks.clone())
                .ok_or_else(|| shape("unit past the model body"))?;
            let wanted = model_refs(document, blocks);
            let kinds: HashSet<Ref> = found
                .iter()
                .map(|(k, _)| *k)
                .chain(wanted.iter().map(|(k, _)| *k))
                .collect();
            for kind in kinds {
                let in_file = found.iter().filter(|(k, _)| *k == kind).map(|(_, id)| id);
                let in_model = wanted.iter().filter(|(k, _)| *k == kind).map(|(_, id)| *id);
                if in_file.clone().count() != in_model.clone().count() {
                    out.ambiguous.insert(kind.family());
                    continue;
                }
                for (number, id) in in_file.zip(in_model) {
                    out.pair(kind.family(), id, number.clone());
                }
            }
        }
        Ok(out)
    }

    fn pair(&mut self, family: &'static str, id: u32, number: String) {
        let one = self
            .file
            .entry((family, id))
            .or_insert_with(|| number.clone());
        let other = self.model.entry((family, number.clone())).or_insert(id);
        if *one != number || *other != id {
            self.ambiguous.insert(family);
        }
    }
}
