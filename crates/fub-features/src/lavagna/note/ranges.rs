//! Quali righe della nota vanno sulla lavagna, e in quante schede: la scelta
//! della nota attiva e i tratti dei suoi blocchi.

use fub_abi::error::PluginError;
use fub_abi::model::{Block, DocId, Heading};
use fub_abi::session::AnchoredSelection;
use fub_abi::text::Text;

use super::{named, E_FROM_CHANGED, E_FROM_DIRTY, E_FROM_NOTHING};
use crate::carried::Read;
use crate::source_lines::{
    block_at, block_lines, code_indent, content_start, id_owner, is_lone_id, still_there,
    with_own_id,
};

/// La scelta della nota attiva, senza `at`: per ogni selezione i blocchi che
/// tocca, interi, o il blocco del cursore. Ciò che sta fra due selezioni non è
/// scelto. Una selezione che finisce all'inizio di una riga (Maiusc+Giù, triplo
/// clic) di quella riga non prende niente. Le coordinate valgono per il file
/// soltanto a buffer pulito (decisione 0007), e se sono di questo testo: anche
/// una selezione sola più vecchia della nota ferma tutto.
pub(super) fn context_ranges(
    context: Option<&fub_abi::session::ViewContext>,
    doc: &DocId,
    note: &Read,
) -> Result<Vec<(usize, usize)>, PluginError> {
    let nothing = || PluginError::BadArgs(Text::key(E_FROM_NOTHING));
    let context = context
        .filter(|context| context.doc.as_ref() == Some(doc))
        .ok_or_else(nothing)?;
    let selections = context.selections.as_ref().ok_or_else(nothing)?;
    let placed = selections
        .placed()
        .ok_or_else(|| PluginError::BadArgs(Text::key(E_FROM_DIRTY)))?
        .all();
    let old = |selection: &&AnchoredSelection| !still_there(&note.source, selection);
    if placed.iter().any(old) {
        return Err(PluginError::Conflict(named(
            E_FROM_CHANGED,
            &[("doc", doc)],
        )));
    }
    let ranges: Vec<(usize, usize)> = placed
        .into_iter()
        .filter_map(|selection| selected_range(selection, note))
        .collect();
    if ranges.is_empty() {
        return Err(nothing());
    }
    Ok(with_ids_of_whole_lists(note, together(ranges)))
}

/// Le scelte in ordine, e una sola dove si coprono: un elenco intero e una sua
/// voce sono l'elenco.
fn together(mut ranges: Vec<(usize, usize)>) -> Vec<(usize, usize)> {
    ranges.sort_unstable();
    let mut out: Vec<(usize, usize)> = Vec::new();
    for (start, end) in ranges {
        match out.last_mut() {
            Some(last) if start < last.1 => last.1 = last.1.max(end),
            _ => out.push((start, end)),
        }
    }
    out
}

/// L'id di un elenco, che una selezione di poche voci gli lascia, va con
/// l'ultima voce se le scelte insieme le prendono tutte: di quell'elenco non
/// resta niente, e l'id passerebbe al blocco di sopra.
fn with_ids_of_whole_lists(note: &Read, mut ranges: Vec<(usize, usize)>) -> Vec<(usize, usize)> {
    let blocks = block_spans(note);
    let taker = |ranges: &[(usize, usize)], at: usize| {
        ranges
            .iter()
            .position(|&(start, end)| start <= at && at < end)
    };
    for block in &note.model.body {
        let Block::List { items, .. } = block else {
            continue;
        };
        let takers: Option<Vec<usize>> = items
            .iter()
            .map(|item| taker(&ranges, item.span.start))
            .collect();
        let last = takers.as_ref().and_then(|takers| takers.last().copied());
        let whole = items
            .last()
            .and_then(|item| blocks.iter().find(|&&(from, _)| from == item.span.start));
        if let (Some(last), Some(&(_, until))) = (last, whole) {
            ranges[last].1 = ranges[last].1.max(until);
        }
    }
    ranges
}

/// I blocchi di una selezione, interi: quelli di cui ha scelto almeno un
/// carattere, dal primo all'ultimo; senza niente di scelto, quello del cursore.
/// Un `^id` da solo sulla sua riga è del blocco di sopra, e va con lui: quello
/// di un elenco è dell'elenco intero, e una sua voce sola non lo prende (per
/// più selezioni insieme lo dice [`with_ids_of_whole_lists`]). `None` se non nomina niente.
fn selected_range(selection: &AnchoredSelection, note: &Read) -> Option<(usize, usize)> {
    let source = &note.source;
    let (start, end) = (selection.span.start, selection.span.end);
    if start < end {
        let mut touched = block_spans(note)
            .into_iter()
            .filter(|&(from, until)| from < end && until > start);
        let first = touched.next()?;
        let last = touched.next_back().unwrap_or(first);
        // L'id di un elenco che comincia prima della scelta sta in coda alla
        // sua ultima voce: scelto anche lui vuol dire l'elenco, altrimenti
        // resta all'elenco.
        let anchors = &note.model.anchors;
        let of_the_list = anchors.iter().find(|anchor| {
            anchor.span.start < first.0
                && anchor.marker.start >= first.0
                && anchor.marker.end <= last.1
        });
        let whole = match of_the_list {
            Some(id) if id.marker.start < end && id.marker.end > start => (id.span.start, last.1),
            Some(id) => (first.0, trimmed_end(source, last.0, id.marker.start)),
            None => (first.0, last.1),
        };
        return Some(whole);
    }
    // In testa al file, prima del segno d'ordine dei byte, il cursore è del
    // primo blocco.
    let caret = start.max(content_start(source));
    let block = block_at(source, &note.model.body, caret)
        .map(Block::span)
        .or_else(|| id_owner(&note.model.body, &note.model.anchors, caret))?;
    let range = block_lines(source, block)?;
    Some(with_own_id(source, &note.model.anchors, range))
}

/// I tratti di tutte le scelte, uno per scheda, in ordine. Una scelta che
/// comincia dentro la sezione già presa da quella prima ne dà solo il resto.
pub(super) fn chosen_spans(note: &Read, chosen: &[(usize, usize)]) -> Vec<(usize, usize)> {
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
/// rientro, che lo fa codice. Un `^id` in più, da solo sulla sua riga, non è un
/// blocco: è di quello di sopra.
fn block_starts(note: &Read) -> Vec<usize> {
    let mut starts = Vec::new();
    for block in &note.model.body {
        match block {
            id if is_lone_id(id) && !starts.is_empty() => {}
            Block::List { items, .. } if !items.is_empty() => {
                starts.extend(items.iter().map(|item| item.span.start));
            }
            Block::CodeBlock { span, .. } => {
                starts.push(code_indent(&note.source, block).unwrap_or(span.start));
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
fn block_spans(note: &Read) -> Vec<(usize, usize)> {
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
fn own_headings(note: &Read) -> Vec<&Heading> {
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
fn card_spans(note: &Read, start: usize, end: usize) -> Vec<(usize, usize)> {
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
