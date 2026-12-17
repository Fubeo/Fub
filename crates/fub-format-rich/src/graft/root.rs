//! La radice del documento: le sue dichiarazioni e quella dell'innesto.

use std::collections::BTreeSet;

use quick_xml::events::{BytesStart, Event};
use quick_xml::{Reader, Writer};

use super::identity::split_name;
use super::{shape, xml, GraftError};

/// Uno spazio dei nomi dichiarato su un elemento: prefisso (vuoto per quello
/// predefinito) e URI.
pub(super) type Declarations = Vec<(String, String)>;

/// Le dichiarazioni e gli altri attributi del tag di apertura `tag`.
pub(super) fn root_of(tag: &[u8]) -> Result<(BytesStart<'static>, Declarations), GraftError> {
    let mut reader = Reader::from_reader(tag);
    loop {
        match reader.read_event().map_err(xml)? {
            Event::Start(start) => {
                let start = start.into_owned();
                let mut declarations = Vec::new();
                for attr in start.attributes() {
                    let attr = attr.map_err(xml)?;
                    let key = String::from_utf8_lossy(attr.key.as_ref()).into_owned();
                    let value = attr
                        .normalized_value(quick_xml::XmlVersion::Implicit1_0)
                        .map_err(xml)?
                        .into_owned();
                    if key == "xmlns" {
                        declarations.push((String::new(), value));
                    } else if let Some(prefix) = key.strip_prefix("xmlns:") {
                        declarations.push((prefix.to_string(), value));
                    }
                }
                return Ok((start, declarations));
            }
            Event::Eof => return Err(shape("no root tag")),
            _ => {}
        }
    }
}

pub(super) const NS_MC: &str = crate::inventory::NS_MC;

/// Il prefisso di `uri` fra le dichiarazioni.
pub(super) fn prefix_of<'a>(declarations: &'a Declarations, uri: &str) -> Option<&'a str> {
    declarations
        .iter()
        .find(|(prefix, ns)| ns == uri && !prefix.is_empty())
        .map(|(prefix, _)| prefix.as_str())
}

pub(super) fn ignorable(tag: &BytesStart<'_>, declarations: &Declarations) -> Vec<String> {
    let Some(mc) = prefix_of(declarations, NS_MC) else {
        return Vec::new();
    };
    let name = format!("{mc}:Ignorable");
    tag.attributes()
        .flatten()
        .find(|attr| attr.key.as_ref() == name.as_bytes())
        .map(|attr| {
            String::from_utf8_lossy(&attr.value)
                .split_whitespace()
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default()
}

/// I prefissi che i frammenti usano: nei nomi degli elementi e degli
/// attributi, e nelle condizioni di `mc:Choice`.
pub(super) fn used_prefixes(fragments: &[&[u8]]) -> Result<BTreeSet<String>, GraftError> {
    let mut out = BTreeSet::new();
    for fragment in fragments {
        let mut reader = Reader::from_reader(*fragment);
        loop {
            let start = match reader.read_event().map_err(xml)? {
                Event::Start(start) | Event::Empty(start) => start,
                Event::Eof => break,
                _ => continue,
            };
            let (prefix, local) = split_name(start.name().as_ref());
            out.insert(prefix.clone());
            for attr in start.attributes() {
                let attr = attr.map_err(xml)?;
                let (attr_prefix, attr_local) = split_name(attr.key.as_ref());
                if local == "Choice" && attr_prefix.is_empty() && attr_local == "Requires" {
                    let value = String::from_utf8_lossy(&attr.value).into_owned();
                    out.extend(value.split_whitespace().map(str::to_string));
                }
                if !matches!(attr_prefix.as_str(), "" | "xmlns" | "xml") {
                    out.insert(attr_prefix);
                }
            }
        }
    }
    Ok(out)
}

/// La radice del file con gli spazi dei nomi del codec che le unità scritte
/// usano e il file non dichiara, e i loro prefissi ignorabili. Un prefisso
/// che il file usa per un altro spazio dei nomi non si innesta.
pub(super) fn merged_root(
    o_tag: &[u8],
    n_tag: &[u8],
    used: &BTreeSet<String>,
) -> Result<Option<Vec<u8>>, GraftError> {
    let (o_start, o_decl) = root_of(o_tag)?;
    let (n_start, n_decl) = root_of(n_tag)?;
    let mut added: Declarations = Vec::new();
    for (prefix, uri) in n_decl.iter().filter(|(prefix, _)| used.contains(prefix)) {
        match o_decl.iter().find(|(p, _)| p == prefix) {
            Some((_, ns)) if ns == uri => {}
            Some(_) => return Err(shape(format!("namespace prefix {prefix:?} differs"))),
            None => added.push((prefix.clone(), uri.clone())),
        }
    }
    let o_ignorable = ignorable(&o_start, &o_decl);
    let mut wanted = o_ignorable.clone();
    for prefix in ignorable(&n_start, &n_decl) {
        if used.contains(&prefix) && !wanted.contains(&prefix) {
            wanted.push(prefix);
        }
    }
    if added.is_empty() && wanted == o_ignorable {
        return Ok(None);
    }
    // Un prefisso ignorabile nuovo su un file che non dichiara la
    // compatibilità: la dichiarazione è quella del codec.
    if wanted != o_ignorable
        && prefix_of(&o_decl, NS_MC).is_none()
        && prefix_of(&added, NS_MC).is_none()
    {
        let mc =
            prefix_of(&n_decl, NS_MC).ok_or_else(|| shape("no markup-compatibility prefix"))?;
        if o_decl.iter().any(|(p, _)| p == mc) {
            return Err(shape(format!("namespace prefix {mc:?} differs")));
        }
        added.push((mc.to_string(), NS_MC.to_string()));
    }
    let mut all = o_decl.clone();
    all.extend(added.iter().cloned());
    let ignorable_name = prefix_of(&all, NS_MC).map(|mc| format!("{mc}:Ignorable"));
    let mut tag = BytesStart::new(String::from_utf8_lossy(o_start.name().as_ref()).into_owned());
    for attr in o_start.attributes() {
        let attr = attr.map_err(xml)?;
        if ignorable_name
            .as_ref()
            .is_some_and(|name| attr.key.as_ref() == name.as_bytes())
        {
            continue;
        }
        tag.push_attribute(attr);
    }
    for (prefix, uri) in &added {
        let key = match prefix.is_empty() {
            true => "xmlns".to_string(),
            false => format!("xmlns:{prefix}"),
        };
        tag.push_attribute((key.as_str(), uri.as_str()));
    }
    if !wanted.is_empty() {
        let name = ignorable_name.ok_or_else(|| shape("no markup-compatibility prefix"))?;
        tag.push_attribute((name.as_str(), wanted.join(" ").as_str()));
    }
    let mut writer = Writer::new(Vec::new());
    writer.write_event(Event::Start(tag)).map_err(xml)?;
    Ok(Some(writer.into_inner()))
}
