//! Le note a piè di pagina delle schede che diventano una nota.
//!
//! Su una lavagna ogni scheda è un testo a sé, con le sue definizioni in fondo:
//! `[^1]` in due schede può dire due cose. Nella nota le etichette sono di tutti:
//! due uguali restano una sola, e una che là, o in una scheda prima, dice altro
//! ne prende una libera, come fa «Sposta in…» ([`Taken`]).
//!
//! Il modello di una lavagna non dice le note a piè di pagina delle schede: qui
//! si leggono dalle righe, fuori dal codice.

use std::collections::{HashMap, HashSet};

use fub_abi::rules::path::resolution_key;
use fub_canvas_core::model::{Canvas, CanvasNode, CanvasNodeType};

use super::column::fenced_lines;
use crate::footnotes::Taken;

/// Una definizione scritta in una scheda, in byte del suo testo.
struct Definition {
    label: String,
    start: usize,
    end: usize,
}

/// Toglie dalle schede di testo `chosen` le definizioni che hanno in fondo e le
/// rende, da mettere in fondo alla nota d'arrivo; le etichette già prese
/// (`taken`) cambiano, nel testo e nella definizione. Una scheda fatta solo di
/// definizioni resta com'è: chi le richiama sono le altre.
pub(super) fn lifted(canvas: &mut Canvas, chosen: &HashSet<String>, taken: &Taken) -> Vec<String> {
    let mut cards: Vec<&mut CanvasNode> = canvas
        .nodes
        .iter_mut()
        .filter(|node| node.node_type == CanvasNodeType::Text && chosen.contains(&node.id))
        .collect();
    cards.sort_by_key(|node| (node.y, node.x));
    let mut read: Vec<(&mut String, Vec<Definition>)> = cards
        .into_iter()
        .filter_map(|node| node.text.as_mut())
        .map(|text| {
            let found = definitions(text);
            (text, found)
        })
        .collect();

    // Le etichette delle schede sono prese anche loro: un nome nuovo non deve
    // cadere su una di quelle.
    let mut pool = taken.clone();
    for (text, _) in &read {
        let labels = labels(text).into_iter();
        pool.labels
            .extend(labels.map(|(from, to)| resolution_key(&text[from..to])));
    }
    let mut busy = taken.labels.clone();
    let mut said = taken.meanings.clone();
    for (text, found) in &read {
        if only_definitions(text, found) {
            for definition in found {
                let key = resolution_key(&definition.label);
                if busy.insert(key.clone()) {
                    said.insert(key, meaning(text, definition));
                }
            }
        }
    }

    let mut out = Vec::new();
    let mut names: HashMap<(String, String), String> = HashMap::new();
    for (text, found) in &mut read {
        if only_definitions(text, found) {
            continue;
        }
        let tail = tail(text, found);
        let mut renamed: HashMap<String, String> = HashMap::new();
        let mut own: HashSet<String> = HashSet::new();
        let mut same: HashSet<usize> = HashSet::new();
        for definition in found.iter() {
            let key = resolution_key(&definition.label);
            if !own.insert(key.clone()) {
                continue; // di due uguali conta la prima
            }
            let says = meaning(text, definition);
            // Se ne richiama altre, le parole uguali non bastano.
            let alone = labels(&says).is_empty();
            let lifts = definition.start >= tail;
            if alone && lifts && said.get(&key) == Some(&says) {
                same.insert(definition.start);
                continue;
            }
            let meant = (key.clone(), says.clone());
            if let Some(name) = names.get(&meant).filter(|_| alone && lifts) {
                same.insert(definition.start);
                renamed.insert(key, name.clone());
                continue;
            }
            if busy.insert(key.clone()) {
                said.insert(key, says);
                continue;
            }
            let name = pool.free(&definition.label);
            busy.insert(resolution_key(&name));
            said.insert(resolution_key(&name), says);
            names.insert(meant, name.clone());
            renamed.insert(key, name);
        }
        for definition in found.iter().filter(|found| found.start >= tail) {
            if !same.contains(&definition.start) {
                let written = text[definition.start..definition.end].trim();
                out.push(relabeled(written, &renamed));
            }
        }
        if tail < text.len() {
            text.truncate(tail);
            text.truncate(text.trim_end().len());
        }
        **text = relabeled(text, &renamed);
    }
    out
}

/// La scheda è fatta solo di definizioni?
fn only_definitions(text: &str, found: &[Definition]) -> bool {
    !found.is_empty() && text[..tail(text, found)].trim().is_empty()
}

/// Da dove in poi la scheda ha solo definizioni.
fn tail(text: &str, found: &[Definition]) -> usize {
    let mut from = text.len();
    for definition in found.iter().rev() {
        if !text[definition.end..from].trim().is_empty() {
            break;
        }
        from = definition.start;
    }
    from
}

/// Il testo di una definizione dopo l'etichetta, con gli a capo LF.
fn meaning(text: &str, definition: &Definition) -> String {
    let written = &text[definition.start..definition.end];
    let (_, says) = written.split_once("]:").unwrap_or_default();
    says.trim().replace("\r\n", "\n")
}

/// Le definizioni di primo livello del testo, in ordine: la riga `[^nome]: …`,
/// quelle che la continuano, e i paragrafi rientrati sotto.
fn definitions(text: &str) -> Vec<Definition> {
    let (lines, _) = fenced_lines(text);
    let mut found: Vec<Definition> = Vec::new();
    let mut open = false;
    let mut blank = true;
    let mut at = 0;
    for (line, code) in lines {
        let (start, end) = (at, at + line.len());
        at = end;
        let written = line.trim_end().len();
        let indented = line.starts_with("    ") || line.starts_with('\t');
        if written == 0 {
            blank = true;
            continue;
        }
        let label = label_of(line).filter(|_| !code && (blank || open));
        if let Some(label) = label {
            found.push(Definition {
                label: label.to_string(),
                start,
                end: start + written,
            });
            open = true;
        } else if open && (indented || (!blank && !code)) {
            if let Some(last) = found.last_mut() {
                last.end = start + written;
            }
        } else {
            open = false;
        }
        blank = false;
    }
    found
}

/// L'etichetta di una riga che comincia una definizione.
fn label_of(line: &str) -> Option<&str> {
    let body = line.trim_start_matches(' ');
    if line.len() - body.len() > 3 {
        return None;
    }
    let (label, _) = body.strip_prefix("[^")?.split_once("]:")?;
    is_label(label).then_some(label)
}

fn is_label(label: &str) -> bool {
    !label.is_empty() && !label.contains(|c: char| c.is_whitespace() || matches!(c, '[' | ']'))
}

/// Le etichette dei `[^nome]` del testo, richiami e definizioni, in byte.
fn labels(text: &str) -> Vec<(usize, usize)> {
    let mut found = Vec::new();
    for (start, end) in prose_spans(text) {
        let prose = &text[start..end];
        for (at, _) in prose.match_indices("[^") {
            let from = at + 2;
            let Some(length) = prose[from..].find(']') else {
                continue;
            };
            if is_label(&prose[from..from + length]) {
                found.push((start + from, start + from + length));
            }
        }
    }
    found
}

/// Il testo con le etichette di `renamed` al posto di quelle di prima.
fn relabeled(text: &str, renamed: &HashMap<String, String>) -> String {
    let mut out = text.to_string();
    if renamed.is_empty() {
        return out;
    }
    for (from, to) in labels(text).into_iter().rev() {
        if let Some(name) = renamed.get(&resolution_key(&text[from..to])) {
            out.replace_range(from..to, name);
        }
    }
    out
}

/// I tratti del testo fuori dai recinti di codice, dal codice in linea e dai
/// segni sotto escape, in ordine.
pub(super) fn prose_spans(text: &str) -> Vec<(usize, usize)> {
    let (lines, _) = fenced_lines(text);
    // I paragrafi: un codice in linea non passa una riga vuota né un recinto.
    let mut paragraphs: Vec<(usize, usize)> = Vec::new();
    let (mut at, mut open) = (0, false);
    for (line, code) in lines {
        let (start, end) = (at, at + line.len());
        at = end;
        if code || line.trim().is_empty() {
            open = false;
            continue;
        }
        match paragraphs.last_mut() {
            Some(last) if open => last.1 = end,
            _ => paragraphs.push((start, end)),
        }
        open = true;
    }
    let mut out = Vec::new();
    for (start, end) in paragraphs {
        let bytes = text.as_bytes();
        let (mut from, mut at) = (start, start);
        while at < end {
            match bytes[at] {
                b'\\' if at + 1 < end && bytes[at + 1].is_ascii_punctuation() => {
                    out.push((from, at));
                    at += 2;
                    from = at;
                }
                b'`' => {
                    let run = |from: usize| {
                        let ticks = bytes[from..end].iter().take_while(|&&byte| byte == b'`');
                        ticks.count()
                    };
                    let length = run(at);
                    let mut close = at + length;
                    while close < end {
                        let found = run(close);
                        if found == length {
                            break;
                        }
                        close += found.max(1);
                    }
                    if close < end {
                        out.push((from, at));
                        from = close + length;
                        at = from;
                    } else {
                        at += length;
                    }
                }
                _ => at += 1,
            }
        }
        out.push((from, end));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn written(text: &str) -> Vec<&str> {
        let found = definitions(text);
        found.iter().map(|at| &text[at.start..at.end]).collect()
    }

    #[test]
    fn una_definizione_prende_le_righe_che_la_continuano() {
        let text = "Testo[^a]\n[^no]: qui no.\n\n[^a]: Una\nriga.\n\n    Un paragrafo.\n[^b]: Due.\n\nFuori.\n\n```\n[^c]: codice\n```";
        assert_eq!(
            written(text),
            ["[^a]: Una\nriga.\n\n    Un paragrafo.", "[^b]: Due."]
        );
        assert_eq!(tail(text, &definitions(text)), text.len());
    }

    #[test]
    fn le_etichette_nel_codice_e_sotto_escape_non_contano() {
        let text = "a[^1] `[^2]` \\[^3] ``x ` [^4]`` ` [^5]\n\n~~~\n[^6]\n~~~\n";
        let found: Vec<&str> = labels(text).iter().map(|&(a, b)| &text[a..b]).collect();
        assert_eq!(found, ["1", "5"]);
    }
}
