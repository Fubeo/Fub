//! I numeri che devono restare unici nel documento innestato.

use std::collections::HashMap;

use quick_xml::events::Event;
use quick_xml::name::ResolveResult;
use quick_xml::NsReader;

use crate::inventory::{Limits, NS_W, NS_W14};

use super::identity::{declarations_of, each_element, lookup, split_name, w_id};
use super::root::Declarations;
use super::{shape, xml, GraftError};

/// I numeri del documento principale del file che l'innesto deve conoscere.
#[derive(Default)]
pub(super) struct Ids {
    /// Il primo segnalibro con ogni nome, e il suo numero.
    pub(super) bookmarks: HashMap<String, String>,
    /// Il nome di ogni segnalibro per numero.
    pub(super) names: HashMap<String, String>,
    /// Il numero più alto fra i `w:id` e fra i `wp:docPr/@id`.
    pub(super) max_id: u64,
    pub(super) max_drawing: u64,
}

/// Gli elementi di una revisione tracciata, il cui `w:id` è unico nel
/// documento.
pub(super) const REVISIONS: &[&str] = &[
    "ins",
    "del",
    "moveFrom",
    "moveTo",
    "rPrChange",
    "pPrChange",
    "sectPrChange",
    "tblPrChange",
    "tblGridChange",
    "trPrChange",
    "tcPrChange",
    "numberingChange",
    "cellIns",
    "cellDel",
    "cellMerge",
    "customXmlInsRangeStart",
    "customXmlInsRangeEnd",
    "customXmlDelRangeStart",
    "customXmlDelRangeEnd",
    "customXmlMoveFromRangeStart",
    "customXmlMoveFromRangeEnd",
    "customXmlMoveToRangeStart",
    "customXmlMoveToRangeEnd",
];

pub(super) const NS_WP: &str =
    "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing";

pub(super) fn ids_of(xml_bytes: &[u8], limits: &Limits) -> Result<Ids, GraftError> {
    let mut reader = NsReader::from_reader(xml_bytes);
    let mut ids = Ids::default();
    let mut buf = Vec::new();
    let mut elements = 0u64;
    loop {
        let event = reader.read_event_into(&mut buf).map_err(xml)?;
        let start = match &event {
            Event::Start(start) | Event::Empty(start) => start.clone().into_owned(),
            Event::Eof => break,
            _ => {
                buf.clear();
                continue;
            }
        };
        elements += 1;
        if elements > limits.elements {
            return Err(shape("too many elements"));
        }
        let (ns, local) = reader.resolver().resolve_element(start.name());
        let ns = namespace(&ns);
        let local = String::from_utf8_lossy(local.as_ref()).into_owned();
        let (mut id, mut name) = (None, None);
        for attr in start.attributes() {
            let attr = attr.map_err(xml)?;
            let (attr_ns, attr_local) = reader.resolver().resolve_attribute(attr.key);
            let value = attr
                .normalized_value(quick_xml::XmlVersion::Implicit1_0)
                .map_err(xml)?
                .into_owned();
            match (namespace(&attr_ns).as_str(), attr_local.as_ref()) {
                (NS_W, b"id") => id = Some(value),
                (NS_W, b"name") => name = Some(value),
                ("", b"id") if ns == NS_WP && local == "docPr" => {
                    if let Ok(n) = value.parse::<u64>() {
                        ids.max_drawing = ids.max_drawing.max(n);
                    }
                }
                _ => {}
            }
        }
        if let Some(id) = &id {
            if let Ok(n) = id.trim().parse::<i64>() {
                ids.max_id = ids.max_id.max(n.max(0) as u64);
            }
        }
        if ns == NS_W && local == "bookmarkStart" {
            if let (Some(id), Some(name)) = (id, name) {
                ids.bookmarks.entry(name.clone()).or_insert(id.clone());
                ids.names.insert(id, name);
            }
        }
        buf.clear();
    }
    Ok(ids)
}

pub(super) fn namespace(result: &ResolveResult<'_>) -> String {
    match result {
        ResolveResult::Bound(ns) => String::from_utf8_lossy(ns.as_ref()).into_owned(),
        _ => String::new(),
    }
}

/// I `w14:paraId` di un frammento.
pub(super) fn para_ids_of(bytes: &[u8], scope: &Declarations) -> Result<Vec<String>, GraftError> {
    let mut out = Vec::new();
    let scopes = [scope.clone()];
    each_element(bytes, scope, &mut |_, _, start| {
        let local = declarations_of(start)?;
        for attr in start.attributes() {
            let attr = attr.map_err(xml)?;
            let (prefix, name) = split_name(attr.key.as_ref());
            if name == "paraId"
                && !prefix.is_empty()
                && lookup(&prefix, &local, &scopes).as_deref() == Some(NS_W14)
            {
                out.push(String::from_utf8_lossy(&attr.value).to_ascii_uppercase());
            }
        }
        Ok(())
    })?;
    Ok(out)
}

/// Gli intervalli di uno spostamento nelle unità scritte devono chiudersi lì:
/// i loro numeri sono nuovi, e un capo rimasto nel file non li avrebbe.
pub(super) fn closed_moves(fragments: &[&[u8]], scope: &Declarations) -> Result<(), GraftError> {
    let mut open: HashMap<(String, String), i64> = HashMap::new();
    let scopes = [scope.clone()];
    for fragment in fragments {
        each_element(fragment, scope, &mut |ns, local, start| {
            if ns != NS_W {
                return Ok(());
            }
            let (family, step) = match local {
                "moveFromRangeStart" => ("moveFrom", 1),
                "moveFromRangeEnd" => ("moveFrom", -1),
                "moveToRangeStart" => ("moveTo", 1),
                "moveToRangeEnd" => ("moveTo", -1),
                _ => return Ok(()),
            };
            let id = w_id(start, &scopes)?.unwrap_or_default();
            *open.entry((family.to_string(), id)).or_default() += step;
            Ok(())
        })?;
    }
    match open.iter().find(|(_, count)| **count != 0) {
        Some(((family, id), _)) => Err(shape(format!(
            "{family} range {id} crosses an untouched unit"
        ))),
        None => Ok(()),
    }
}
