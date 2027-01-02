//! Che cosa entra di una sorgente nella nota che la riceve: il corpo, le
//! proprietà che mancano e le voci nuove degli elenchi, in un colpo solo.

use super::*;

use fub_abi::model::Span;
use fub_abi::options::syntax;

use crate::footnotes::Carried;
use crate::frontmatter::{bounds, closing, entries, reread, written_key, written_value, Entry};
use crate::source_lines::{closed_with, closer_of};

/// La proprietà che dice come si chiama una nota: resta quella di chi riceve.
const TITLE: &str = "title";

pub(super) struct Entering {
    /// Le modifiche alla destinazione, nei suoi byte.
    pub(super) edits: Vec<TextEdit>,
    /// Le proprietà della sorgente che non entrano perché la destinazione ne ha
    /// già una sua, diversa.
    pub(super) already: Vec<String>,
    /// La riga che chiude l'ultimo blocco della destinazione com'è dopo, se è
    /// rimasto aperto.
    pub(super) open: Option<String>,
}

/// La riga che chiude l'ultimo blocco della nota, se è rimasto aperto.
pub(super) fn left_open(read: &Read) -> Option<String> {
    closer_of(&read.source, &read.model.body, 0, read.source.len())
}

impl Entering {
    /// `moving` sono gli edit ai link della sorgente da fare nel testo che
    /// entra; `taken` si porta le etichette da una sorgente alla successiva;
    /// `open` chiude il blocco rimasto aperto in fondo alla destinazione.
    pub(super) fn of(
        host: &dyn HostApi,
        (source, read): (&DocId, &Read),
        (into, target): (&DocId, &str),
        taken: &mut Taken,
        moving: &[TextEdit],
        (prepend, separator, open): (bool, &str, Option<&str>),
    ) -> Result<Self, PluginError> {
        let written = &read.source;
        let whole = text_policy::bom_len(written);
        let has_properties = |doc| crate::formats::understands(host, doc, syntax::FRONTMATTER);
        let read_as = if has_properties(source) && has_properties(into) {
            // I link delle proprietà cambiano prima di entrare; il corpo si
            // conta sul testo com'è scritto.
            let end = bounds(written).map_or(whole, |(_, body)| body);
            let links: Vec<TextEdit> = moving
                .iter()
                .filter(|edit| edit.span.end <= end)
                .cloned()
                .collect();
            Properties::of(&after(written, &links), target).map(|properties| (properties, end))
        } else {
            None
        };
        // Proprietà che non si leggono, o che la destinazione non saprebbe
        // tenere, restano testo: non si perde niente.
        let (properties, from) = match read_as {
            Some((properties, body)) => {
                let text = &written[body..];
                (properties, body + blank_lines(text))
            }
            None => (Properties::default(), whole),
        };
        let notes = Carried::of(read, (from, written.len()), taken);
        taken.arrived(read, &notes, from);
        let renames = notes
            .renames()
            .iter()
            .map(|(span, name)| TextEdit::replace(*span, name.clone()));
        let inside: Vec<TextEdit> = renames
            .chain(moving.iter().cloned())
            .filter(|edit| edit.span.start >= from)
            .map(|edit| {
                let span = Span::new(edit.span.start - from, edit.span.end - from);
                TextEdit::replace(span, edit.text)
            })
            .collect();
        let body = after(&written[from..], &inside);

        let mut edits = properties.edits;
        let mut still_open = open.map(str::to_string);
        if !body.is_empty() {
            // Le righe vuote sotto le proprietà restano lì: il testo entra
            // dove comincia il corpo.
            let place = bounds(target)
                .filter(|_| has_properties(into))
                .map(|(_, at)| at + blank_lines(&target[at..]));
            let (at, text) = if prepend {
                let (at, lead) = match place {
                    None => (text_policy::bom_len(target), ""),
                    Some(at) if at == target.len() && !target.ends_with(['\n', '\r']) => {
                        (at, text_policy::line_break(target))
                    }
                    Some(at) => (at, ""),
                };
                // Il testo che c'era gli andrà dietro.
                let body = match left_open(read) {
                    Some(closer) if !target[at..].trim().is_empty() => {
                        closing_line(&body, &closer, separator)
                    }
                    other => {
                        still_open = other;
                        body
                    }
                };
                (at, format!("{lead}{body}{separator}"))
            } else {
                let close = open.map_or_else(String::new, |closer| {
                    closing_line(target, closer, separator)[target.len()..].to_string()
                });
                still_open = left_open(read);
                (target.len(), format!("{close}{separator}{body}"))
            };
            match edits.iter_mut().find(|edit| edit.span.start == at) {
                // Le proprietà nuove aprono il file, il testo le segue.
                Some(head) => head.text.push_str(&text),
                None => edits.push(TextEdit::insert(at, text)),
            }
        }
        Ok(Entering {
            edits,
            already: properties.already,
            open: still_open,
        })
    }
}

/// `text` chiuso da `closer`, che resta solo sulla sua riga anche se il
/// separatore non va a capo.
fn closing_line(text: &str, closer: &str, separator: &str) -> String {
    let eol = text_policy::line_break(text);
    let mut out = closed_with(text, closer, eol);
    if !separator.starts_with(['\n', '\r']) {
        out.push_str(eol);
    }
    out
}

#[derive(Default)]
struct Properties {
    edits: Vec<TextEdit>,
    already: Vec<String>,
}

impl Properties {
    /// Le proprietà che `source` porta a `target`. `None` se non ne ha, o se
    /// unirle cambierebbe altro.
    fn of(source: &str, target: &str) -> Option<Self> {
        let (block, _) = bounds(source)?;
        let theirs = crate::frontmatter::read(&source[block.start..closing(source, &block)])
            .ok()
            .flatten()?;
        let (ours, _) = reread(target, &[]).ok()?;
        let place = bounds(target);
        let written = entries(source, &block)?;
        let owned = match &place {
            Some((block, _)) => entries(target, block)?,
            None => Vec::new(),
        };
        let named = |list: &[Entry], name: &str| {
            list.iter()
                .find(|entry| entry.key.name.as_deref() == Some(name))
                .cloned()
        };
        let mut expected = ours.clone();
        let mut already = Vec::new();
        // Le righe nuove, com'erano scritte e riscritte: le prime dipendono da
        // un'ancora che sta altrove, o da rientri che qui valgono altro?
        let (mut as_written, mut rewritten) = (Vec::new(), Vec::new());
        let mut lists = Vec::new();
        for (key, value) in &theirs {
            let line = || format!("{}: {}", written_key(key), written_value(value));
            match ours.get(key) {
                None if key == TITLE => already.push(key.clone()),
                None => {
                    let raw = named(&written, key)
                        .map(|entry| source[entry.key.line..entry.end].replace("\r\n", "\n"));
                    as_written.push(raw.unwrap_or_else(line));
                    rewritten.push(line());
                    expected.insert(key.clone(), value.clone());
                }
                Some(own) if own == value => {}
                Some(serde_json::Value::Array(own)) if value.is_array() => {
                    let new: Vec<&serde_json::Value> = value
                        .as_array()
                        .into_iter()
                        .flatten()
                        .filter(|item| !own.contains(item))
                        .collect();
                    if new.is_empty() {
                        continue;
                    }
                    let all: Vec<_> = own.iter().chain(new.iter().copied()).cloned().collect();
                    let entry = named(&owned, key)?;
                    lists.push((
                        entry,
                        new.into_iter().cloned().collect::<Vec<_>>(),
                        all.clone(),
                    ));
                    expected.insert(key.clone(), all.into());
                }
                Some(_) => already.push(key.clone()),
            }
        }
        let eol = text_policy::line_break(target);
        for (lines, appended) in [
            (&as_written, true),
            (&as_written, false),
            (&rewritten, true),
            (&rewritten, false),
        ] {
            let mut edits: Vec<TextEdit> = lists
                .iter()
                .map(|(entry, new, all)| longer(target, entry, new, all, appended))
                .collect();
            let lines: String = lines
                .iter()
                .map(|line| line.replace('\n', eol) + eol)
                .collect();
            if !lines.is_empty() {
                edits.push(match &place {
                    Some((block, _)) => TextEdit::insert(closing(target, block), lines),
                    None => TextEdit::insert(
                        text_policy::bom_len(target),
                        format!("---{eol}{lines}---{eol}"),
                    ),
                });
            }
            if let Ok((_, Some(found))) = reread(target, &edits) {
                if found == expected {
                    return Some(Properties { edits, already });
                }
            }
        }
        None
    }
}

/// L'elenco di `entry` con le voci `new` in coda: righe `- voce` se è scritto
/// così (`appended`), altrimenti tutto su una riga.
fn longer(
    target: &str,
    entry: &Entry,
    new: &[serde_json::Value],
    all: &[serde_json::Value],
    appended: bool,
) -> TextEdit {
    let value = &target[entry.value..entry.end];
    let dash = value
        .lines()
        .skip(1)
        .find(|line| line.trim_start().starts_with('-'));
    match dash.filter(|_| appended) {
        Some(line) => {
            let indent = &line[..line.len() - line.trim_start().len()];
            let eol = text_policy::line_break(target);
            let rows: String = new
                .iter()
                .map(|item| format!("{eol}{indent}- {}", written_value(item)))
                .collect();
            TextEdit::insert(entry.end, rows)
        }
        None => {
            // Un commento in coda alla riga resta dov'è.
            let end = match &entry.comment {
                Some(comment) if comment.end >= entry.end && !value.contains('\n') => {
                    entry.value + target[entry.value..comment.start].trim_end().len()
                }
                _ => entry.end,
            };
            let list = serde_json::Value::Array(all.to_vec());
            TextEdit::replace(
                Span::new(entry.value, end),
                format!(" {}", written_value(&list)),
            )
        }
    }
}

/// I byte delle righe vuote in testa a `text`.
fn blank_lines(text: &str) -> usize {
    text.split_inclusive('\n')
        .take_while(|line| line.trim().is_empty())
        .map(str::len)
        .sum()
}

/// `text` con gli `edits`, che non si toccano fra loro.
pub(super) fn after(text: &str, edits: &[TextEdit]) -> String {
    let mut edits: Vec<&TextEdit> = edits.iter().collect();
    edits.sort_by_key(|edit| std::cmp::Reverse(edit.span.start));
    let mut out = text.to_string();
    for edit in edits {
        out.replace_range(edit.span.start..edit.span.end, &edit.text);
    }
    out
}

/// Da `target` a `text` con due modifiche al più, una nelle proprietà e una nel
/// corpo: l'anteprima mostra ciò che cambia, non la nota intera.
pub(super) fn changed(target: &Read, text: &str) -> Vec<TextEdit> {
    let source = &target.source;
    // Senza proprietà da una delle due parti è un cambio solo: due inserimenti
    // nello stesso punto non direbbero quale viene prima.
    let (old, new) = match (bounds(source), bounds(text)) {
        (Some((_, old)), Some((_, new))) => (old, new),
        _ => (0, 0),
    };
    let parts: Vec<TextEdit> = [
        (0, &source[..old], &text[..new]),
        (old, &source[old..], &text[new..]),
    ]
    .into_iter()
    .filter(|(_, old, new)| old != new)
    .map(|(at, old, new)| {
        let head: usize = old
            .chars()
            .zip(new.chars())
            .take_while(|(a, b)| a == b)
            .map(|(a, _)| a.len_utf8())
            .sum();
        let tail: usize = old[head..]
            .chars()
            .rev()
            .zip(new[head..].chars().rev())
            .take_while(|(a, b)| a == b)
            .map(|(a, _)| a.len_utf8())
            .sum();
        TextEdit::replace(
            Span::new(at + head, at + old.len() - tail),
            &new[head..new.len() - tail],
        )
    })
    .collect();
    // Due cambi che si toccano sono uno.
    match parts.as_slice() {
        [head, body] if head.span.end == body.span.start => vec![TextEdit::replace(
            Span::new(head.span.start, body.span.end),
            format!("{}{}", head.text, body.text),
        )],
        _ => parts,
    }
}
