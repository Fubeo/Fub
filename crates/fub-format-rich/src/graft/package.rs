//! Le voci del pacchetto attorno al documento: relazioni, tipi di
//! contenuto, parti che nessuno nomina più.

use std::collections::{BTreeSet, HashMap};

use quick_xml::events::{BytesStart, Event};
use quick_xml::{NsReader, Reader, Writer};

use crate::flow::Main;
use crate::inventory::{read_rels, resolve, Limits, NS_RELATIONSHIPS};

use super::ids::namespace;
use super::remap::{Additions, NewRel};
use super::{shape, xml, GraftError};

/// Il riferimento relativo da `from` a `to`, come lo scrive una relazione.
pub(super) fn relative(from: &str, to: &str) -> String {
    let from_dir: Vec<&str> = from.split('/').filter(|s| !s.is_empty()).collect();
    let from_dir = &from_dir[..from_dir.len().saturating_sub(1)];
    let to_parts: Vec<&str> = to.split('/').filter(|s| !s.is_empty()).collect();
    let to_dir = &to_parts[..to_parts.len().saturating_sub(1)];
    let common = from_dir
        .iter()
        .zip(to_dir)
        .take_while(|(a, b)| a.eq_ignore_ascii_case(b))
        .count();
    let mut out: Vec<&str> = vec![".."; from_dir.len() - common];
    out.extend(&to_parts[common..]);
    out.join("/")
}

pub(super) fn escape(value: &str) -> String {
    quick_xml::escape::escape(value).into_owned()
}

/// Riscrive un XML di elenco (relazioni, tipi di contenuto): toglie gli
/// elementi `element` per cui `drop` dice sì e aggiunge `entries` prima della
/// chiusura della radice. Il resto resta com'è, evento per evento.
pub(super) fn listing(
    bytes: &[u8],
    element: &[u8],
    drop: &dyn Fn(&BytesStart<'_>) -> bool,
    entries: &str,
) -> Result<Vec<u8>, GraftError> {
    let mut reader = Reader::from_reader(bytes);
    let mut writer = Writer::new(Vec::with_capacity(bytes.len() + entries.len()));
    let mut depth = 0usize;
    let mut skipping = 0usize;
    let mut closed = false;
    loop {
        let event = reader.read_event().map_err(xml)?;
        match &event {
            Event::Start(start)
                if skipping > 0
                    || (depth == 1 && start.local_name().as_ref() == element && drop(start)) =>
            {
                skipping += 1;
                depth += 1;
                continue;
            }
            Event::Empty(start)
                if skipping > 0
                    || (depth == 1 && start.local_name().as_ref() == element && drop(start)) =>
            {
                continue;
            }
            Event::End(_) if skipping > 0 => {
                skipping -= 1;
                depth -= 1;
                continue;
            }
            _ if skipping > 0 => continue,
            Event::Empty(start) if depth == 0 => {
                // Una radice vuota: si apre per le voci nuove.
                writer
                    .write_event(Event::Start(start.clone()))
                    .map_err(xml)?;
                writer.get_mut().extend_from_slice(entries.as_bytes());
                writer
                    .write_event(Event::End(start.to_end()))
                    .map_err(xml)?;
                closed = true;
                continue;
            }
            Event::Start(_) => depth += 1,
            Event::End(_) => {
                depth -= 1;
                if depth == 0 {
                    writer.get_mut().extend_from_slice(entries.as_bytes());
                    closed = true;
                }
            }
            Event::Eof => break,
            _ => {}
        }
        writer.write_event(event).map_err(xml)?;
    }
    if !closed {
        return Err(shape("listing without a root"));
    }
    Ok(writer.into_inner())
}

pub(super) fn attribute_of(start: &BytesStart<'_>, name: &[u8]) -> Option<String> {
    start
        .attributes()
        .flatten()
        .find(|attr| attr.key.as_ref() == name)
        .map(|attr| String::from_utf8_lossy(&attr.value).into_owned())
}

/// Le relazioni del documento principale, senza quelle tolte e con quelle
/// nuove.
pub(super) fn rels_xml(
    existing: Option<&[u8]>,
    removed: &BTreeSet<String>,
    added: &[NewRel],
) -> Result<Vec<u8>, GraftError> {
    let mut entries = String::new();
    for rel in added {
        entries.push_str(&format!(
            r#"<Relationship Id="{}" Type="{}" Target="{}"{}/>"#,
            escape(&rel.id),
            escape(&rel.kind),
            escape(&rel.target),
            if rel.external {
                r#" TargetMode="External""#
            } else {
                ""
            }
        ));
    }
    match existing {
        Some(bytes) => listing(
            bytes,
            b"Relationship",
            &|start| attribute_of(start, b"Id").is_some_and(|id| removed.contains(&id)),
            &entries,
        ),
        None => Ok(format!(
            r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">{entries}</Relationships>"#
        )
        .into_bytes()),
    }
}

/// I tipi di contenuto, senza le parti tolte e con le voci nuove.
pub(super) fn types_xml(
    bytes: &[u8],
    additions: &Additions,
    rels: bool,
    removed: &BTreeSet<String>,
) -> Result<Vec<u8>, GraftError> {
    let mut entries = String::new();
    let mut defaults = additions.defaults.clone();
    if rels {
        defaults.push((
            "rels".into(),
            "application/vnd.openxmlformats-package.relationships+xml".into(),
        ));
    }
    for (ext, ct) in &defaults {
        entries.push_str(&format!(
            r#"<Default Extension="{}" ContentType="{}"/>"#,
            escape(ext),
            escape(ct)
        ));
    }
    for (part, ct) in &additions.overrides {
        entries.push_str(&format!(
            r#"<Override PartName="{}" ContentType="{}"/>"#,
            escape(part),
            escape(ct)
        ));
    }
    listing(
        bytes,
        b"Override",
        &|start| {
            attribute_of(start, b"PartName").is_some_and(|name| {
                removed.contains(&name.trim_start_matches('/').to_ascii_lowercase())
            })
        },
        &entries,
    )
}

/// Gli id delle relazioni che un XML nomina, in ogni suo attributo dello
/// spazio dei nomi delle relazioni.
pub(super) fn rel_refs(xml_bytes: &[u8]) -> Result<BTreeSet<String>, GraftError> {
    let mut reader = NsReader::from_reader(xml_bytes);
    let mut out = BTreeSet::new();
    let mut buf = Vec::new();
    loop {
        match reader.read_event_into(&mut buf).map_err(xml)? {
            Event::Start(start) | Event::Empty(start) => {
                for attr in start.attributes() {
                    let attr = attr.map_err(xml)?;
                    let (ns, _) = reader.resolver().resolve_attribute(attr.key);
                    if namespace(&ns) == NS_RELATIONSHIPS {
                        out.insert(String::from_utf8_lossy(&attr.value).into_owned());
                    }
                }
            }
            Event::Eof => break,
            _ => {}
        }
        buf.clear();
    }
    Ok(out)
}

/// La sorgente di una parte di relazioni (`word/_rels/document.xml.rels` →
/// `word/document.xml`).
pub(super) fn source_of_rels(name: &str) -> Option<String> {
    let (dir, file) = name.rsplit_once("_rels/")?;
    let file = file.strip_suffix(".rels")?;
    Some(format!("{dir}{file}"))
}

/// Ciò che il corpo innestato non nomina più: le relazioni del documento
/// principale che il file nominava dal contenuto, e le parti che soltanto
/// loro raggiungevano, con le loro relazioni e ciò che soltanto quelle
/// raggiungevano. Un'immagine cancellata non resta nel file. Con le storie
/// ([`super::stories`]): le relazioni verso una storia che il codec non
/// scrive più, e le vecchie relazioni di una storia sostituita, al posto
/// delle quali contano quelle nuove.
pub(super) fn unreferenced(
    o: &Main,
    o_xml: &[u8],
    body: &[u8],
    additions: &Additions,
    limits: &Limits,
) -> Result<(BTreeSet<String>, BTreeSet<String>), GraftError> {
    let before = rel_refs(o_xml)?;
    let after = rel_refs(body)?;
    let mut gone: BTreeSet<String> = before.difference(&after).cloned().collect();
    gone.extend(additions.gone.iter().cloned());
    // Quante relazioni raggiungono ogni parte, nel pacchetto com'è.
    let mut incoming: HashMap<String, usize> = HashMap::new();
    let mut outgoing: HashMap<String, Vec<String>> = HashMap::new();
    for name in o.zip.parts.keys().filter(|name| name.ends_with(".rels")) {
        let Some(source) = source_of_rels(name) else {
            continue;
        };
        for rel in read_rels(&o.zip, &source, limits).map_err(|e| shape(e.to_string()))? {
            if rel.external {
                continue;
            }
            let target = resolve(&source, &rel.target);
            *incoming.entry(target.clone()).or_default() += 1;
            outgoing.entry(source.clone()).or_default().push(target);
        }
    }
    for target in &additions.reached {
        *incoming.entry(target.clone()).or_default() += 1;
    }
    let mut todo: Vec<String> = o
        .rels
        .iter()
        .filter(|rel| gone.contains(&rel.id) && !rel.external)
        .map(|rel| resolve(&o.part, &rel.target))
        .collect();
    for story in &additions.rewired {
        todo.extend(outgoing.remove(story).unwrap_or_default());
    }
    let mut parts = BTreeSet::new();
    while let Some(path) = todo.pop() {
        let Some(count) = incoming.get_mut(&path) else {
            continue;
        };
        *count -= 1;
        if *count > 0 || path == o.part || !o.zip.parts.contains_key(&path) {
            continue;
        }
        parts.insert(path.clone());
        parts.insert(crate::inventory::rels_of(&path));
        todo.extend(outgoing.get(&path).cloned().unwrap_or_default());
    }
    parts.retain(|name| o.zip.parts.contains_key(name));
    Ok((gone, parts))
}
