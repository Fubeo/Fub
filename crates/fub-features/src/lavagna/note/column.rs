//! Le schede scelte di una lavagna scritte come blocchi di una nota, in colonna
//! (le regole sono in testa a [`note`](super)).

use std::collections::{BTreeMap, HashMap, HashSet};

use fub_abi::edit::Fnv1a;
use fub_abi::error::PluginError;
use fub_abi::format::LinkInsert;
use fub_abi::model::{DocId, LinkTarget};
use fub_abi::traits::{HostApi, IndexQuery, IndexResult};
use fub_canvas_core::model::{Canvas, CanvasNode, CanvasNodeType};

use super::{contains, PROSE};

/// Un pezzo della nota che nasce: il suo testo e la scheda da cui viene.
struct Piece {
    id: String,
    text: String,
}

/// Ciò che le schede danno alla nota.
pub(super) struct Column {
    /// I blocchi, senza l'a capo in fondo.
    pub(super) text: String,
    /// I fili delle schede portate che non sono diventati un link.
    pub(super) lost: usize,
}

/// Il testo dei blocchi che le schede `chosen` danno nella nota `target`, in
/// colonna (le regole sono in testa al modulo), senza l'a capo in fondo.
pub(super) fn note_text(
    host: &dyn HostApi,
    target: &DocId,
    canvas: &Canvas,
    chosen: &HashSet<String>,
    existing: &str,
) -> Result<Column, PluginError> {
    let nodes: Vec<&CanvasNode> = canvas
        .nodes
        .iter()
        .filter(|node| chosen.contains(&node.id))
        .collect();
    // Il genitore di ogni scheda: il gruppo più piccolo che la contiene.
    let mut parent: HashMap<&str, &str> = HashMap::new();
    for node in &nodes {
        let holder = nodes
            .iter()
            .filter(|group| {
                group.node_type == CanvasNodeType::Group
                    && group.id != node.id
                    && contains(group, node)
            })
            .min_by_key(|group| i128::from(group.width) * i128::from(group.height));
        if let Some(group) = holder {
            parent.insert(node.id.as_str(), group.id.as_str());
        }
    }
    let mut children: BTreeMap<Option<&str>, Vec<&CanvasNode>> = BTreeMap::new();
    for node in &nodes {
        children
            .entry(parent.get(node.id.as_str()).copied())
            .or_default()
            .push(node);
    }
    for list in children.values_mut() {
        list.sort_by_key(|node| (node.y, node.x));
    }

    // I fili che partono dalle schede scelte: chi li riceve ha bisogno di un
    // nome (un id di blocco) prima di scrivere i testi.
    let by_id: HashMap<&str, &CanvasNode> = canvas
        .nodes
        .iter()
        .map(|node| (node.id.as_str(), node))
        .collect();
    let (mut block_ids, mut taken) = own_ids(&nodes, existing);
    let mut arrows: HashMap<&str, Vec<String>> = HashMap::new();
    let mut lost = 0;
    for edge in &canvas.edges {
        let from = chosen.contains(&edge.from_node);
        if !from && !chosen.contains(&edge.to_node) {
            continue;
        }
        let written = match by_id.get(edge.to_node.as_str()) {
            Some(&to) if from => {
                let label = edge
                    .label
                    .as_deref()
                    .map(|label| label.split_whitespace().collect::<Vec<_>>().join(" "))
                    .filter(|label| !label.is_empty());
                match wire_target(host, to, chosen, existing, &mut block_ids, &mut taken)? {
                    Some(WireTarget::Url(url)) => Some(beside(url, label)),
                    Some(WireTarget::Wiki(link)) => wire_link(host, target, link, label)?,
                    None => None,
                }
            }
            _ => None,
        };
        match written {
            Some(written) => arrows
                .entry(edge.from_node.as_str())
                .or_default()
                .push(written),
            None => lost += 1,
        }
    }

    // I nodi da scrivere, l'ultimo per primo, con la profondità dei gruppi: il
    // titolo di un gruppo di primo livello è un `##`, uno dentro un altro un
    // `###`, e così via fino a sei.
    let mut pieces: Vec<Piece> = Vec::new();
    let mut left: Vec<(&CanvasNode, usize)> = Vec::new();
    let push = |left: &mut Vec<(_, usize)>, parent: Option<&str>, depth: usize| {
        let inside = children.get(&parent).into_iter().flatten();
        left.extend(inside.rev().map(|&node| (node, depth)));
    };
    push(&mut left, None, 0);
    while let Some((node, depth)) = left.pop() {
        let text = match node.node_type {
            CanvasNodeType::Text => card_text(node, &block_ids),
            CanvasNodeType::File => match node.file.as_deref() {
                Some(file) if !file.is_empty() => {
                    let link = file_link(host, file, node.subpath.as_deref(), true)?;
                    crate::formats::link_text(host, target, &link)?
                }
                _ => String::new(),
            },
            CanvasNodeType::Link => node.url.clone().unwrap_or_default(),
            CanvasNodeType::Group => match group_title(node) {
                Some(label) => format!("{} {label}", "#".repeat((depth + 2).min(6))),
                None => String::new(),
            },
        };
        if !text.trim().is_empty() {
            pieces.push(Piece {
                id: node.id.clone(),
                text,
            });
        }
        if let Some(arrows) = arrows.get(node.id.as_str()) {
            pieces.push(Piece {
                id: String::new(),
                text: format!("→ {}", arrows.join(" · ")),
            });
        }
        if node.node_type == CanvasNodeType::Group {
            push(&mut left, Some(node.id.as_str()), depth + 1);
        }
    }
    Ok(Column {
        text: join(&pieces),
        lost,
    })
}

/// Il titolo di un gruppo, se ne ha uno.
fn group_title(group: &CanvasNode) -> Option<&str> {
    group
        .label
        .as_deref()
        .map(str::trim)
        .filter(|label| !label.is_empty())
}

/// Gli id di blocco che le schede portano già, e tutti quelli presi. Un id che
/// la nota d'arrivo ha, o che una scheda prima ha, ne prende uno nuovo: due
/// blocchi con lo stesso id farebbero arrivare un link nel posto sbagliato.
fn own_ids<'a>(
    nodes: &[&'a CanvasNode],
    existing: &str,
) -> (HashMap<&'a str, String>, HashSet<String>) {
    let written: Vec<(&CanvasNode, &str)> = nodes
        .iter()
        .filter(|node| node.node_type == CanvasNodeType::Text)
        .filter_map(|&node| Some((node, written_block_id(node.text.as_deref()?)?)))
        .collect();
    let in_note: HashSet<&str> = existing.lines().filter_map(written_block_id).collect();
    let mut taken: HashSet<String> = written.iter().map(|(_, id)| id.to_string()).collect();
    let mut ids = HashMap::new();
    let mut seen = in_note;
    for (node, id) in written {
        let id = if seen.insert(id) {
            id.to_string()
        } else {
            fresh_block_id(&node.id, existing, &mut taken)
        };
        ids.insert(node.id.as_str(), id);
    }
    (ids, taken)
}

/// Dove porta un filo.
enum WireTarget {
    Url(String),
    Wiki(LinkTarget),
}

/// Il riferimento alla scheda a cui un filo arriva: `None` se nella nota non
/// c'è niente da nominare. Una scheda di testo prende qui il suo id.
fn wire_target<'a>(
    host: &dyn HostApi,
    to: &'a CanvasNode,
    chosen: &HashSet<String>,
    existing: &str,
    block_ids: &mut HashMap<&'a str, String>,
    taken: &mut HashSet<String>,
) -> Result<Option<WireTarget>, PluginError> {
    let here = |heading, block| {
        WireTarget::Wiki(LinkTarget::Wiki {
            page: String::new(),
            heading,
            block,
        })
    };
    Ok(match to.node_type {
        CanvasNodeType::Text if chosen.contains(&to.id) => {
            // Una scheda vuota non lascia un blocco a cui arrivare.
            if to.text.as_deref().unwrap_or("").trim().is_empty() {
                return Ok(None);
            }
            let id = block_ids
                .entry(to.id.as_str())
                .or_insert_with(|| fresh_block_id(&to.id, existing, taken));
            Some(here(None, Some(id.clone())))
        }
        CanvasNodeType::File => match to.file.as_deref() {
            Some(file) if !file.is_empty() => {
                let link = file_link(host, file, to.subpath.as_deref(), false)?;
                Some(WireTarget::Wiki(link.target))
            }
            _ => None,
        },
        CanvasNodeType::Group if chosen.contains(&to.id) => {
            group_title(to).map(|title| here(Some(title.to_string()), None))
        }
        CanvasNodeType::Link => to
            .url
            .as_deref()
            .filter(|url| !url.is_empty())
            .map(|url| WireTarget::Url(url.to_string())),
        _ => None,
    })
}

/// Il link di un filo, con la sua etichetta come testo. Un'etichetta che dentro
/// un link non ci sta (`[da fare]`) gli va accanto; `None` se il formato non sa
/// scrivere quella destinazione.
fn wire_link(
    host: &dyn HostApi,
    doc: &DocId,
    target: LinkTarget,
    label: Option<String>,
) -> Result<Option<String>, PluginError> {
    let mut link = LinkInsert {
        target,
        label,
        embed: false,
    };
    // Un errore qui è di questo link; un formato senza link è di tutta la nota.
    let write = |link: &LinkInsert| match host.format_link(doc, link) {
        Ok(None) => Err(crate::formats::unsupported(doc)),
        Ok(written) => Ok(written),
        Err(_) => Ok(None),
    };
    if let Some(written) = write(&link)? {
        return Ok(Some(written));
    }
    let label = link.label.take();
    Ok(match label {
        Some(_) => write(&link)?.map(|written| beside(written, label)),
        None => None,
    })
}

/// Un riferimento con l'etichetta del filo accanto, fra parentesi.
fn beside(written: String, label: Option<String>) -> String {
    match label {
        Some(label) => format!("{written} ({label})"),
        None => written,
    }
}

/// Il testo di una scheda come blocco della nota: col suo id, se ne ha uno, e
/// coi recinti chiusi.
fn card_text(node: &CanvasNode, block_ids: &HashMap<&str, String>) -> String {
    let text = closed(node.text.as_deref().unwrap_or("").trim_end());
    let Some(id) = block_ids.get(node.id.as_str()) else {
        return text;
    };
    match written_block_id(&text) {
        Some(own) if own == id => text,
        Some(own) => format!("{}{id}", &text[..text.len() - own.len()]),
        None => with_block_id(&text, id),
    }
}

/// Il testo col recinto di codice in fondo chiuso, se la scheda lo lasciava
/// aperto: in una nota prenderebbe tutti i blocchi dopo.
fn closed(text: &str) -> String {
    // Il segno e la lunghezza di un recinto a inizio riga, e ciò che lo segue.
    fn fence(line: &str) -> Option<(char, usize, &str)> {
        let body = line.trim_start_matches(' ');
        let mark = body.chars().next().filter(|c| matches!(c, '`' | '~'))?;
        let rest = body.trim_start_matches(mark);
        let run = body.len() - rest.len();
        (line.len() - body.len() <= 3 && run >= 3).then_some((mark, run, rest))
    }
    let mut open: Option<(char, usize)> = None;
    for line in text.lines() {
        match (open, fence(line)) {
            (None, Some((mark, run, rest))) if mark == '~' || !rest.contains('`') => {
                open = Some((mark, run));
            }
            (Some((mark, run)), Some((other, length, rest)))
                if other == mark && length >= run && rest.trim().is_empty() =>
            {
                open = None;
            }
            _ => {}
        }
    }
    match open {
        Some((mark, run)) => format!("{text}\n{}", mark.to_string().repeat(run)),
        None => text.to_string(),
    }
}

/// I pezzi uno sotto l'altro, separati da una riga vuota; due voci di elenco
/// una dopo l'altra restano un elenco solo.
fn join(pieces: &[Piece]) -> String {
    let mut out = String::new();
    let mut previous: Option<&Piece> = None;
    for piece in pieces {
        if let Some(previous) = previous {
            let tight = !previous.id.is_empty()
                && !piece.id.is_empty()
                && previous.text.lines().last().is_some_and(is_list_item)
                && piece.text.lines().next().is_some_and(is_list_item);
            out.push_str(if tight { "\n" } else { "\n\n" });
        }
        out.push_str(&piece.text);
        previous = Some(piece);
    }
    out
}

/// Una riga che comincia una voce di elenco (`- `, `* `, `+ `, `1. `, `1) `),
/// anche rientrata.
fn is_list_item(line: &str) -> bool {
    let line = line.trim_start();
    if let Some(rest) = line.strip_prefix(['-', '*', '+']) {
        return rest.is_empty() || rest.starts_with(' ');
    }
    let digits = line.chars().take_while(char::is_ascii_digit).count();
    digits > 0
        && digits <= 9
        && line[digits..]
            .strip_prefix(['.', ')'])
            .is_some_and(|rest| rest.is_empty() || rest.starts_with(' '))
}

/// L'id di blocco scritto in coda all'ultima riga (`… ^abc`, o `^abc` da solo
/// su una riga), se c'è.
fn written_block_id(text: &str) -> Option<&str> {
    let last = text.trim_end().lines().last()?;
    let (before, id) = last.rsplit_once('^')?;
    let valid = !id.is_empty() && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
    (valid && (before.is_empty() || before.ends_with(char::is_whitespace))).then_some(id)
}

/// Un id di blocco nuovo per la scheda `card`: i primi sei caratteri del suo id
/// che vanno bene in un `^id`, o, se non bastano o sono presi, uno che nasce
/// dall'id. Sempre lo stesso per la stessa scheda. Preso vuol dire scritto
/// così fra le schede o nella nota d'arrivo (`existing`), come per l'id di
/// «Sposta in…» (`commands/move_block.rs`): il confronto è esatto.
fn fresh_block_id(card: &str, existing: &str, taken: &mut HashSet<String>) -> String {
    let clean: String = card
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .take(6)
        .collect();
    let mut candidate = clean;
    let mut round: u64 = 0;
    while candidate.len() < 4
        || taken.contains(&candidate)
        || existing.contains(&format!("^{candidate}"))
    {
        let hash = Fnv1a::hash(format!("{card}\u{0}{round}").as_bytes());
        candidate = format!("{:06x}", hash & 0xff_ffff);
        round += 1;
    }
    taken.insert(candidate.clone());
    candidate
}

/// Il testo con l'id di blocco in coda: sull'ultima riga, o su una riga sua
/// dopo una riga vuota quando l'ultima riga è di un recinto, di una tabella o
/// di una formula, dove un `^id` cambierebbe il blocco.
fn with_block_id(text: &str, id: &str) -> String {
    let last = text.lines().last().unwrap_or("").trim_start();
    let own_line = ["```", "~~~", "|", "$$", ">"]
        .iter()
        .any(|lead| last.starts_with(lead));
    if own_line {
        format!("{text}\n\n^{id}")
    } else {
        format!("{text} ^{id}")
    }
}

/// Il riferimento a un file del vault con la sua parte: un titolo
/// (`#Titolo`), un blocco (`#^id`) o un'altra parte (`#page=3`), che il link
/// porta come titolo.
fn file_link(
    host: &dyn HostApi,
    file: &str,
    subpath: Option<&str>,
    embed: bool,
) -> Result<LinkInsert, PluginError> {
    let doc = DocId::new(file);
    let page = file_reference(host, &doc)?;
    let part = subpath
        .map(|sub| sub.trim_start_matches('#'))
        .filter(|sub| !sub.is_empty());
    let (heading, block) = match part {
        Some(part) => match part.strip_prefix('^') {
            Some(block) => (None, Some(block.to_string())),
            None => (Some(part.to_string()), None),
        },
        None => (None, None),
    };
    Ok(LinkInsert {
        target: LinkTarget::Wiki {
            page,
            heading,
            block,
        },
        label: None,
        embed,
    })
}

/// Il nome con cui un link wiki porta al file: per una nota il più corto che
/// il vault risolve a lei ([`crate::formats::link_reference`]); per un altro
/// file il nome con l'estensione, come lo scrive Obsidian, poi il percorso.
fn file_reference(host: &dyn HostApi, doc: &DocId) -> Result<String, PluginError> {
    if crate::formats::understands(host, doc, PROSE) {
        return crate::formats::link_reference(host, doc);
    }
    let path = doc.as_str();
    let file_name = path.rsplit('/').next().unwrap_or(path);
    for candidate in [file_name, path] {
        match host.query_index(IndexQuery::Resolve {
            target: LinkTarget::wiki(candidate),
            from: None,
        }) {
            Ok(IndexResult::Resolved(Some(found))) if found.doc == *doc => {
                return Ok(candidate.to_string())
            }
            Ok(_) => {}
            Err(PluginError::Unserved(_)) => break,
            Err(error) => return Err(error),
        }
    }
    Ok(path.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn l_id_di_blocco_scritto_si_riconosce() {
        assert_eq!(written_block_id("Testo ^abc-1"), Some("abc-1"));
        assert_eq!(written_block_id("- a\n- b\n\n^xyz"), Some("xyz"));
        assert_eq!(written_block_id("2^3"), None);
        assert_eq!(written_block_id("Testo"), None);
    }

    #[test]
    fn un_id_nuovo_nasce_dalla_scheda_e_non_ripete() {
        let mut taken = HashSet::new();
        assert_eq!(fresh_block_id("6f1d2a9c0b7e", "", &mut taken), "6f1d2a");
        let again = fresh_block_id("6f1d2a00", "", &mut taken);
        assert_ne!(again, "6f1d2a");
        assert_eq!(again.len(), 6);
        assert_eq!(fresh_block_id("a", "", &mut HashSet::new()).len(), 6);
        let taken_in_note = fresh_block_id("abcdef12", "Testo ^abcdef\n", &mut HashSet::new());
        assert_ne!(taken_in_note, "abcdef", "un id della nota d'arrivo è preso");
    }

    #[test]
    fn l_id_va_su_una_riga_sua_dopo_un_recinto_o_una_tabella() {
        assert_eq!(with_block_id("Ciao", "abc"), "Ciao ^abc");
        assert_eq!(with_block_id("```\nx\n```", "abc"), "```\nx\n```\n\n^abc");
        assert_eq!(with_block_id("| a |\n| - |", "abc"), "| a |\n| - |\n\n^abc");
    }

    #[test]
    fn le_voci_di_elenco_restano_un_elenco() {
        let piece = |id: &str, text: &str| Piece {
            id: id.to_string(),
            text: text.to_string(),
        };
        let pieces = [piece("a", "- uno"), piece("b", "- due"), piece("c", "Fine")];
        assert_eq!(join(&pieces), "- uno\n- due\n\nFine");
        assert!(is_list_item("1. primo"));
        assert!(is_list_item("  * dentro"));
        assert!(!is_list_item("-nota"));
        assert!(!is_list_item("2026 anno"));
    }

    #[test]
    fn un_recinto_lasciato_aperto_si_chiude() {
        assert_eq!(closed("```rust\nlet x;"), "```rust\nlet x;\n```");
        assert_eq!(closed("~~~~\n~~~\nx"), "~~~~\n~~~\nx\n~~~~");
        for whole in [
            "```\nx\n```",
            "Testo",
            "```a``` b",
            "    ```\nx",
            "~~~\n```\n~~~",
        ] {
            assert_eq!(closed(whole), whole);
        }
    }
}
