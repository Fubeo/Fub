//! Quali righe della nota vanno sulla lavagna, e in quante schede: la scelta
//! della nota attiva e i tratti dei suoi blocchi.

use fub_abi::error::PluginError;
use fub_abi::model::{Block, DocId, Heading};
use fub_abi::session::AnchoredSelection;
use fub_abi::text::Text;

use super::{Note, E_FROM_DIRTY, E_FROM_NOTHING};
use crate::source_lines::{content_start, line_range};

/// La scelta della nota attiva, senza `at`: per ogni selezione i blocchi che
/// tocca, interi, o il blocco del cursore. Ciò che sta fra due selezioni non è
/// scelto. Una selezione che finisce all'inizio di una riga (Maiusc+Giù, triplo
/// clic) di quella riga non prende niente. Le coordinate valgono per il file
/// soltanto a buffer pulito (decisione 0007).
pub(super) fn context_ranges(
    context: Option<&fub_abi::session::ViewContext>,
    doc: &DocId,
    note: &Note,
) -> Result<Vec<(usize, usize)>, PluginError> {
    let nothing = || PluginError::BadArgs(Text::key(E_FROM_NOTHING));
    let context = context
        .filter(|context| context.doc.as_ref() == Some(doc))
        .ok_or_else(nothing)?;
    let selections = context.selections.as_ref().ok_or_else(nothing)?;
    let ranges: Vec<(usize, usize)> = selections
        .placed()
        .ok_or_else(|| PluginError::BadArgs(Text::key(E_FROM_DIRTY)))?
        .all()
        .into_iter()
        .filter_map(|selection| selected_range(selection, note))
        .collect();
    if ranges.is_empty() {
        return Err(nothing());
    }
    Ok(ranges)
}

/// I blocchi di una selezione, interi: quelli di cui ha scelto almeno un
/// carattere, dal primo all'ultimo; senza niente di scelto, quello del cursore.
/// `None` se non nomina niente, o se le coordinate non sono di questo testo.
fn selected_range(selection: &AnchoredSelection, note: &Note) -> Option<(usize, usize)> {
    let source = &note.source;
    let (start, end) = (selection.span.start, selection.span.end);
    source.get(start..end)?;
    if start < end {
        let mut touched = block_spans(note)
            .into_iter()
            .filter(|&(from, until)| from < end && until > start);
        let first = touched.next()?;
        let last = touched.next_back().unwrap_or(first);
        return Some((first.0, last.1));
    }
    // In testa al file, prima del segno d'ordine dei byte, il cursore è del
    // primo blocco.
    let caret = start.max(content_start(source));
    let block = note
        .model
        .body
        .iter()
        .map(Block::span)
        .find(|span| span.start <= caret && caret <= span.end)?;
    let line_start = source
        .get(..block.start)?
        .rfind('\n')
        .map_or(content_start(source), |i| i + 1);
    let line_end = source
        .get(block.end..)?
        .find('\n')
        .map_or(source.len(), |i| block.end + i);
    line_range(source, line_start, line_end)
}

/// I tratti di tutte le scelte, uno per scheda, in ordine. Una scelta che
/// comincia dentro la sezione già presa da quella prima ne dà solo il resto.
pub(super) fn chosen_spans(note: &Note, chosen: &[(usize, usize)]) -> Vec<(usize, usize)> {
    let mut spans: Vec<(usize, usize)> = Vec::new();
    for &(start, end) in chosen {
        let taken = spans.last().map_or(0, |&(_, until)| until);
        spans.extend(card_spans(note, start.max(taken), end));
    }
    spans
}

/// I tratti che si toccano (fra loro solo righe vuote) insieme: ciò che la
/// nota perde, un pezzo per volta, col rientro della sua prima
/// riga.
pub(super) fn groups(source: &str, spans: &[(usize, usize)]) -> Vec<(usize, usize)> {
    let mut out: Vec<(usize, usize)> = Vec::new();
    for &(start, end) in spans {
        match out.last_mut() {
            Some(last) if source[last.1..start].trim().is_empty() => last.1 = end,
            _ => {
                let line = line_indent(source, start);
                let whole = line == 0 || source[..line].ends_with('\n');
                out.push((if whole { line } else { start }, end));
            }
        }
    }
    out
}

/// Dove cominciano gli spazi e le tabulazioni subito prima di `at`.
fn line_indent(source: &str, at: usize) -> usize {
    source[..at].trim_end_matches([' ', '\t']).len()
}

/// Dove comincia ogni blocco di primo livello della nota (e ogni voce di primo
/// livello di un elenco), in ordine. Il codice rientrato comincia dal suo
/// rientro, che lo fa codice.
fn block_starts(note: &Note) -> Vec<usize> {
    let mut starts = Vec::new();
    for block in &note.model.body {
        match block {
            Block::List { items, .. } if !items.is_empty() => {
                starts.extend(items.iter().map(|item| item.span.start));
            }
            Block::CodeBlock { span, .. } => {
                // Un blocco recintato ha al più tre spazi davanti.
                let line = line_indent(&note.source, span.start);
                let indented =
                    span.start - line > 3 || note.source[line..span.start].contains('\t');
                starts.push(if indented { line } else { span.start });
            }
            other => starts.push(other.span().start),
        }
    }
    starts.sort_unstable();
    starts.dedup();
    starts
}

/// I blocchi della nota da un inizio all'altro: ciò che sta fra due (un id
/// sulla sua riga) è del primo, senza gli spazi e gli a capo in coda.
fn block_spans(note: &Note) -> Vec<(usize, usize)> {
    let starts = block_starts(note);
    let ends = starts.iter().skip(1).copied().chain([note.source.len()]);
    starts
        .iter()
        .zip(ends)
        .map(|(&from, to)| (from, trimmed_end(&note.source, from, to)))
        .collect()
}

/// I titoli della nota, senza quelli dentro una citazione o un elenco: la loro
/// sezione non esce dal blocco che li porta, che viaggia già intero.
fn own_headings(note: &Note) -> Vec<&Heading> {
    let own: Vec<usize> = note
        .model
        .body
        .iter()
        .filter(|block| matches!(block, Block::Heading { .. }))
        .map(|block| block.span().start)
        .collect();
    note.model
        .outline
        .iter()
        .filter(|heading| own.contains(&heading.span.start))
        .collect()
}

/// I tratti della scelta `start..end`, uno per scheda (le regole sono in testa
/// al modulo): un titolo porta la sua sezione, e fra due blocchi nessun byte
/// resta fuori.
fn card_spans(note: &Note, start: usize, end: usize) -> Vec<(usize, usize)> {
    let source = &note.source;
    let starts = block_starts(note);
    // Si comincia dal primo blocco della scelta: ciò che c'è prima (righe
    // vuote, il frontmatter) non è un blocco.
    let Some(&start) = starts.iter().find(|&&s| s >= start && s < end) else {
        return Vec::new();
    };
    // Le sezioni dei titoli che cominciano nella scelta, anche oltre.
    let outline = own_headings(note);
    let mut end = end;
    let mut sections: Vec<(usize, usize)> = Vec::new();
    for (index, heading) in outline.iter().enumerate() {
        let at = heading.span.start;
        if at < start || at >= end {
            continue;
        }
        let until = outline[index + 1..]
            .iter()
            .find(|next| next.level <= heading.level)
            .map_or(source.len(), |next| next.span.start);
        let until = trimmed_end(source, at, until);
        sections.push((at, until));
        end = end.max(until);
    }
    let inside_a_section = |cut: usize| sections.iter().any(|&(from, to)| from < cut && cut < to);
    let mut cuts: Vec<usize> = starts
        .iter()
        .copied()
        .filter(|&s| s > start && s < end && !inside_a_section(s))
        .collect();
    cuts.push(end);
    let mut spans = Vec::new();
    let mut from = start;
    for cut in cuts {
        let until = trimmed_end(source, from, cut.min(end));
        if until > from {
            spans.push((from, until));
        }
        from = cut;
    }
    spans
}

/// La fine di `from..to` senza gli spazi e gli a capo in coda.
fn trimmed_end(source: &str, from: usize, to: usize) -> usize {
    let to = to.min(source.len()).max(from);
    from + source[from..to].trim_end().len()
}
