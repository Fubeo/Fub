//! Le schede scelte di una lavagna scritte come blocchi di una nota, in colonna
//! (le regole sono in testa a [`note`](super)).

use std::collections::{BTreeMap, HashMap, HashSet};

use fub_abi::edit::Fnv1a;
use fub_abi::error::PluginError;
use fub_abi::format::LinkInsert;
use fub_abi::model::{canonical_anchor, valid_anchor, DocId, LinkTarget};
use fub_abi::traits::{HostApi, IndexQuery, IndexResult};
use fub_canvas_core::model::{Canvas, CanvasNode, CanvasNodeType};

use super::footnotes::prose_spans;
use super::{contains, PROSE};
use crate::source_lines::{closed_with, html_end, HtmlEnd};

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
    let (mut cards, mut taken) = own_ids(&nodes, existing);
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
                match wire_target(host, to, chosen, &mut cards, &mut taken)? {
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
            CanvasNodeType::Text => cards
                .get(node.id.as_str())
                .map(card_text)
                .unwrap_or_default(),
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

/// Una scheda di testo come entra nella nota.
struct Card {
    /// Il suo testo, coi recinti chiusi e gli id ripetuti cambiati.
    text: String,
    /// L'id di blocco a cui arriva un filo.
    id: Option<String>,
    /// L'id è già in fondo al testo.
    written: bool,
}

/// Le schede di testo con gli id di blocco che portano già, e tutti gli id
/// presi, nella forma con cui si confrontano ([`canonical_anchor`]). Un id che
/// la nota d'arrivo ha, o che un blocco prima ha, ne prende uno nuovo, anche in
/// mezzo a una scheda: due blocchi con lo stesso id farebbero arrivare un link
/// nel posto sbagliato. I link delle schede a quel blocco (`[[#^id]]`) prendono
/// l'id nuovo; fra due schede con lo stesso id valgono per la prima. Un `^`
/// dentro un recinto è codice.
fn own_ids<'a>(
    nodes: &[&'a CanvasNode],
    existing: &str,
) -> (HashMap<&'a str, Card>, HashSet<String>) {
    let cards: Vec<(&CanvasNode, &str)> = nodes
        .iter()
        .filter(|node| node.node_type == CanvasNodeType::Text)
        .map(|&node| (node, node.text.as_deref().unwrap_or("").trim_end()))
        .collect();
    let written = |text: &str| -> HashSet<String> {
        let (lines, _) = fenced_lines(text);
        let prose = lines.into_iter().filter(|(_, code)| !code);
        prose
            .filter_map(|(line, _)| written_block_id(line).map(canonical_anchor))
            .collect()
    };
    let mut seen = written(existing);
    let mut taken = seen.clone();
    for (_, text) in &cards {
        taken.extend(written(text));
    }
    let mut out = HashMap::new();
    let mut renamed: HashMap<String, String> = HashMap::new();
    let mut carried: HashSet<String> = HashSet::new();
    for (node, text) in cards {
        let (lines, _) = fenced_lines(text);
        let mut named = String::with_capacity(text.len());
        let mut last = None;
        for (at, &(line, code)) in lines.iter().enumerate() {
            let next = lines.get(at + 1).map(|(next, _)| *next);
            last = None;
            let own = (!code && ends_block(line, next))
                .then(|| written_block_id(line))
                .flatten();
            let Some(own) = own else {
                named.push_str(line);
                continue;
            };
            let first = carried.insert(canonical_anchor(own));
            if seen.insert(canonical_anchor(own)) {
                named.push_str(line);
                last = Some(own.to_string());
            } else {
                let id = fresh_block_id(&node.id, &mut taken);
                seen.insert(canonical_anchor(&id));
                if first {
                    renamed.insert(canonical_anchor(own), id.clone());
                }
                let body = line.trim_end();
                named.push_str(&body[..body.len() - own.len()]);
                named.push_str(&id);
                named.push_str(&line[body.len()..]);
                last = Some(id);
            }
        }
        let card = Card {
            text: closed(&named),
            written: last.is_some(),
            id: last,
        };
        out.insert(node.id.as_str(), card);
    }
    if !renamed.is_empty() {
        for card in out.values_mut() {
            card.text = with_new_ids(&card.text, &renamed);
        }
    }
    (out, taken)
}

/// Il testo coi link ai suoi blocchi (`[[#^id]]`, `[x](#^id)`) che nominano gli
/// id nuovi di `renamed`.
fn with_new_ids(text: &str, renamed: &HashMap<String, String>) -> String {
    let mut edits: Vec<(usize, usize, &str)> = Vec::new();
    for (start, end) in prose_spans(text) {
        let prose = &text[start..end];
        for (open, closers) in [("[[#^", &[']', '|'][..]), ("](#^", &[')', ' '][..])] {
            for (at, _) in prose.match_indices(open) {
                let from = at + open.len();
                let Some(length) = prose[from..].find(closers) else {
                    continue;
                };
                let written = &prose[from..from + length];
                if let Some(id) = renamed.get(&canonical_anchor(written.trim())) {
                    edits.push((start + from, start + from + length, id));
                }
            }
        }
    }
    edits.sort_by_key(|(from, _, _)| std::cmp::Reverse(*from));
    let mut out = text.to_string();
    for (from, to, id) in edits {
        out.replace_range(from..to, id);
    }
    out
}

/// Se `line` chiude il suo blocco: solo lì un `^id` in coda è un id.
fn ends_block(line: &str, next: Option<&str>) -> bool {
    line.trim_start().starts_with('#')
        || next.is_none_or(|next| next.trim().is_empty() || is_list_item(next))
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
    cards: &mut HashMap<&'a str, Card>,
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
            let Some(card) = cards.get_mut(to.id.as_str()) else {
                return Ok(None);
            };
            let id = match &card.id {
                Some(id) => id.clone(),
                None => fresh_block_id(&to.id, taken),
            };
            card.id = Some(id.clone());
            Some(here(None, Some(id)))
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
    let write = |link: &LinkInsert| written_link(doc, host.format_link(doc, link));
    if let Some(written) = write(&link)? {
        return Ok(Some(written));
    }
    let label = link.label.take();
    Ok(match label {
        Some(_) => write(&link)?.map(|written| beside(written, label)),
        None => None,
    })
}

/// La risposta del formato a un link. Un link che non sa scrivere è solo suo;
/// un formato senza link, un permesso che manca o un'operazione fermata sono di
/// tutta la nota.
fn written_link(
    doc: &DocId,
    answer: Result<Option<String>, PluginError>,
) -> Result<Option<String>, PluginError> {
    match answer {
        Ok(None) => Err(crate::formats::unsupported(doc)),
        Err(PluginError::Internal(_)) => Ok(None),
        answer => answer,
    }
}

/// Un riferimento con l'etichetta del filo accanto, fra parentesi.
fn beside(written: String, label: Option<String>) -> String {
    match label {
        Some(label) => format!("{written} ({label})"),
        None => written,
    }
}

/// Il testo di una scheda come blocco della nota: col suo id, se ne ha uno.
fn card_text(card: &Card) -> String {
    match &card.id {
        Some(id) if !card.written => with_block_id(&card.text, id),
        _ => card.text.clone(),
    }
}

/// Il segno di un recinto di codice e la sua lunghezza.
pub(super) type Fence = (char, usize);

/// Le righe del testo, a capo compreso, ciascuna con «è di un recinto di
/// codice», e il recinto che in fondo resta aperto.
pub(super) fn fenced_lines(text: &str) -> (Vec<(&str, bool)>, Option<Fence>) {
    // Il segno e la lunghezza di un recinto a inizio riga, e ciò che lo segue.
    fn fence(line: &str) -> Option<(char, usize, &str)> {
        let body = line.trim_start_matches(' ');
        let mark = body.chars().next().filter(|c| matches!(c, '`' | '~'))?;
        let rest = body.trim_start_matches(mark);
        let run = body.len() - rest.len();
        (line.len() - body.len() <= 3 && run >= 3).then_some((mark, run, rest))
    }
    let mut open: Option<Fence> = None;
    let mut lines = Vec::new();
    for line in text.split_inclusive('\n') {
        let mut code = open.is_some();
        match (open, fence(line)) {
            (None, Some((mark, run, rest))) if mark == '~' || !rest.contains('`') => {
                open = Some((mark, run));
                code = true;
            }
            (Some((mark, run)), Some((other, length, rest)))
                if other == mark && length >= run && rest.trim().is_empty() =>
            {
                open = None;
            }
            _ => {}
        }
        lines.push((line, code));
    }
    (lines, open)
}

/// Il testo col blocco in fondo chiuso, se la scheda lo lasciava aperto (un
/// recinto di codice, un commento, un `<pre>`): in una nota prenderebbe tutti i
/// blocchi dopo.
fn closed(text: &str) -> String {
    let (lines, open) = fenced_lines(text);
    let closer = match open {
        Some((mark, run)) => Some(mark.to_string().repeat(run)),
        None => open_html_at_end(text, &lines),
    };
    closer.map_or_else(
        || text.to_string(),
        |closer| closed_with(text, &closer, "\n"),
    )
}

/// Ciò che manca all'HTML che la scheda lascia aperto in fondo.
fn open_html_at_end(text: &str, lines: &[(&str, bool)]) -> Option<String> {
    let mut at = 0;
    let mut closed_to = 0;
    for (line, code) in lines {
        let start = at;
        at += line.len();
        let indent = line.len() - line.trim_start_matches(' ').len();
        if *code || indent > 3 || start < closed_to {
            continue;
        }
        match html_end(&text[start..]) {
            Some(HtmlEnd::Open(closer)) => return Some(closer),
            Some(HtmlEnd::At(end)) => closed_to = start + end,
            None => {}
        }
    }
    None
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
    (valid_anchor(id) && (before.is_empty() || before.ends_with(char::is_whitespace))).then_some(id)
}

/// Un id di blocco nuovo per la scheda `card`: i primi sei caratteri del suo id
/// che vanno bene in un `^id`, o, se non bastano o sono presi, uno che nasce
/// dall'id. Sempre lo stesso per la stessa scheda. Preso vuol dire uguale,
/// maiuscole a parte, a un id delle schede o della nota d'arrivo.
fn fresh_block_id(card: &str, taken: &mut HashSet<String>) -> String {
    let clean: String = card
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .take(6)
        .collect();
    let mut candidate = clean;
    let mut round: u64 = 0;
    while candidate.len() < 4 || taken.contains(&canonical_anchor(&candidate)) {
        let hash = Fnv1a::hash(format!("{card}\u{0}{round}").as_bytes());
        candidate = format!("{:06x}", hash & 0xff_ffff);
        round += 1;
    }
    taken.insert(canonical_anchor(&candidate));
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
pub(super) fn file_reference(host: &dyn HostApi, doc: &DocId) -> Result<String, PluginError> {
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
    fn solo_un_link_che_non_si_scrive_si_perde_da_solo() {
        let doc = DocId::new("Diario.md");
        let answer = |error: PluginError| written_link(&doc, Err(error));
        assert_eq!(answer(PluginError::Internal("no".into())), Ok(None));
        for whole in [
            PluginError::Cancelled("fermata".into()),
            PluginError::PermissionDenied("no".into()),
        ] {
            assert_eq!(answer(whole.clone()), Err(whole));
        }
        assert!(written_link(&doc, Ok(None)).is_err());
    }

    #[test]
    fn l_id_di_blocco_scritto_si_riconosce() {
        assert_eq!(written_block_id("Testo ^abc-1"), Some("abc-1"));
        assert_eq!(written_block_id("- a\n- b\n\n^xyz"), Some("xyz"));
        assert_eq!(written_block_id("Testo ^mio_1"), Some("mio_1"));
        assert_eq!(written_block_id("Testo ^città"), Some("città"));
        assert_eq!(written_block_id("2^3"), None);
        assert_eq!(written_block_id("Testo"), None);
    }

    #[test]
    fn un_id_nuovo_nasce_dalla_scheda_e_non_ripete() {
        let mut taken = HashSet::new();
        assert_eq!(fresh_block_id("6f1d2a9c0b7e", &mut taken), "6f1d2a");
        let again = fresh_block_id("6f1d2a00", &mut taken);
        assert_ne!(again, "6f1d2a");
        assert_eq!(again.len(), 6);
        assert_eq!(fresh_block_id("a", &mut HashSet::new()).len(), 6);
        let (_, mut taken) = own_ids(&[], "Testo ^ABCdef\n");
        let taken_in_note = fresh_block_id("abcdef12", &mut taken);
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
