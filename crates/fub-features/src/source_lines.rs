//! Le righe di una nota che un comando prende e toglie: la usano «Sposta in…» e
//! «Sincronizza» (`commands`) e «Porta su una lavagna» (`lavagna`), che non si
//! nominano fra loro; [`closer_of`] serve anche a «Unisci note» ed «Estrai in
//! una nota» (`template`). Non nomina nessuna feature.

use fub_abi::model::{custom_kind, Anchor, Block, Span};
use fub_abi::session::AnchoredSelection;

/// Dove comincia il testo della nota: dopo il segno d'ordine dei byte, se il
/// file ne ha uno. Il segno è del file, non del primo blocco.
pub(crate) fn content_start(source: &str) -> usize {
    if source.starts_with('\u{feff}') {
        '\u{feff}'.len_utf8()
    } else {
        0
    }
}

/// L'intervallo `start..end` portato su righe intere: comincia all'inizio di
/// una riga, finisce alla fine di una (le righe vuote in coda, anche di soli
/// spazi, restano fuori), sta su confini di carattere e non è vuoto. `None` se non è così. In testa al
/// file il segno d'ordine dei byte resta fuori.
pub(crate) fn line_range(source: &str, start: usize, end: usize) -> Option<(usize, usize)> {
    if start >= end || end > source.len() {
        return None;
    }
    if !source.is_char_boundary(start) || !source.is_char_boundary(end) {
        return None;
    }
    let start = start.max(content_start(source));
    let bytes = source.as_bytes();
    if start > content_start(source) && bytes[start - 1] != b'\n' {
        return None;
    }
    let mut end = end;
    while end > start && matches!(bytes[end - 1], b'\n' | b'\r') {
        end -= 1;
    }
    if end < source.len() && !matches!(bytes[end], b'\n' | b'\r') {
        return None;
    }
    // Gli spazi in coda all'ultima riga scritta sono suoi.
    let text = &source[start..end];
    let written = text.trim_end_matches([' ', '\t', '\r', '\n']).len();
    let own = text[written..].find(['\r', '\n']);
    let end = own.map_or(end, |blank| start + written + blank);
    (end > start && !source[start..end].trim().is_empty()).then_some((start, end))
}

/// Le righe intere dello span di un blocco o di una voce: lo span comincia
/// dopo il rientro, che è suo, e può finire con l'a capo.
pub(crate) fn block_lines(source: &str, span: Span) -> Option<(usize, usize)> {
    let before = source.get(..span.start)?;
    let start = before.rfind('\n').map_or(0, |i| i + 1);
    let text = source.get(span.start..span.end)?;
    let last = span.start + text.trim_end_matches(['\r', '\n']).len();
    let end = source[last..]
        .find(['\r', '\n'])
        .map_or(source.len(), |i| last + i);
    line_range(source, start, end)
}

/// Dove comincia il rientro che fa di `block` un codice; `None` se non è un
/// codice rientrato (uno recintato ha al più tre spazi davanti).
pub(crate) fn code_indent(source: &str, block: &Block) -> Option<usize> {
    let Block::CodeBlock { span, .. } = block else {
        return None;
    };
    let line = source[..span.start].trim_end_matches([' ', '\t']).len();
    let indent = &source[line..span.start];
    (indent.len() > 3 || indent.contains('\t')).then_some(line)
}

/// La riga che chiude l'ultimo blocco di primo livello fra `start` ed `end`, se
/// chi scrive non l'ha chiuso: un codice senza la recinzione in fondo, un
/// commento senza `-->`, un `<pre>` senza il suo `</pre>`. Finché è l'ultimo
/// finisce con la nota, ma ciò che un comando gli mette dopo sarebbe suo. `None`
/// se non serve; in una voce o in una citazione lo chiudono loro. È la regola di
/// `closerOf` (`blocks/pieces.ts`) nel client.
pub(crate) fn closer_of(source: &str, body: &[Block], start: usize, end: usize) -> Option<String> {
    let block = body.iter().max_by_key(|block| block.span().start)?;
    let span = block.span();
    if span.start < start || span.start >= end || !source.get(end..)?.trim().is_empty() {
        return None;
    }
    let text = source.get(span.start..end)?;
    match block {
        // Un codice rientrato può cominciare col segno di una recinzione.
        Block::CodeBlock { .. } if code_indent(source, block).is_none() => open_fence(text),
        Block::Custom {
            custom_kind: kind, ..
        } if kind == custom_kind::HTML => open_html(text),
        // Un recinto che il modello legge come altro (un disegno) resta un
        // recinto.
        Block::Custom { .. } => open_fence(text),
        _ => None,
    }
}

/// La recinzione che manca a un codice che comincia in testa a `text`.
fn open_fence(text: &str) -> Option<String> {
    let text = text.trim_start_matches([' ', '\t']);
    let mark = text.chars().next().filter(|c| matches!(c, '`' | '~'))?;
    let run = |line: &str| line.chars().take_while(|c| *c == mark).count();
    let long = run(text);
    if long < 3 {
        return None;
    }
    let closed = text.lines().skip(1).any(|line| {
        let fence = line.trim_start_matches(' ');
        line.len() - fence.len() < 4
            && run(fence) >= long
            && fence[run(fence)..].trim_matches([' ', '\t']).is_empty()
    });
    (!closed).then(|| mark.to_string().repeat(long))
}

/// Dove finisce un HTML che le righe vuote non chiudono.
pub(crate) enum HtmlEnd {
    /// Il primo byte dopo la sua chiusura.
    At(usize),
    /// Non è chiuso: la riga che manca.
    Open(String),
}

/// La fine del commento, o del `<pre>` e simili, che comincia in testa a
/// `text`; `None` se non comincia così.
pub(crate) fn html_end(text: &str) -> Option<HtmlEnd> {
    let low = text.trim_start().to_ascii_lowercase();
    let skipped = text.len() - low.len();
    let found = |end: &str| low.find(end).map(|at| skipped + at + end.len());
    if low.starts_with("<!--") {
        return Some(found("-->").map_or_else(|| HtmlEnd::Open("-->".to_string()), HtmlEnd::At));
    }
    let tags = ["pre", "script", "style", "textarea"];
    let tag = tags.into_iter().find(|tag| {
        low.strip_prefix('<')
            .and_then(|rest| rest.strip_prefix(tag))
            .is_some_and(|rest| rest.is_empty() || rest.starts_with(['>', ' ', '\t', '\r', '\n']))
    })?;
    // Per CommonMark lo chiude uno qualunque dei quattro.
    let end = tags
        .iter()
        .filter_map(|tag| found(&format!("</{tag}>")))
        .min();
    Some(end.map_or_else(|| HtmlEnd::Open(format!("</{tag}>")), HtmlEnd::At))
}

/// Ciò che manca a un HTML che le righe vuote non chiudono.
fn open_html(text: &str) -> Option<String> {
    match html_end(text)? {
        HtmlEnd::Open(closer) => Some(closer),
        HtmlEnd::At(_) => None,
    }
}

/// `text` con la riga `closer` in fondo.
pub(crate) fn closed_with(text: &str, closer: &str, eol: &str) -> String {
    let apart = if text.ends_with('\n') { "" } else { eol };
    format!("{text}{apart}{closer}")
}

/// Il cursore in `at` sta su questo blocco (o voce): in un punto qualunque
/// delle sue righe, il rientro compreso.
pub(crate) fn holds_caret(source: &str, span: Span, at: usize) -> bool {
    let (start, end) = block_lines(source, span).unwrap_or((span.start, span.end));
    start <= at && at <= end.max(span.end)
}

/// Il blocco di primo livello del cursore. Un `^id` da solo sulla sua riga non
/// è un blocco: è di quello di sopra ([`id_owner`]).
pub(crate) fn block_at<'a>(source: &str, body: &'a [Block], at: usize) -> Option<&'a Block> {
    // Fra due che si toccano vale quello che comincia lì.
    body.iter()
        .rfind(|block| !is_lone_id(block) && holds_caret(source, block.span(), at))
}

/// La selezione è ancora di questo testo: fra i suoi byte c'è ciò che dice di
/// aver scelto. Il contesto pubblicato può essere più vecchio della nota, e
/// allora i suoi byte sono di un altro blocco. Gli a capo contano uguali (una
/// finestra può dire `\n` per `\r\n`) e il segno d'ordine dei byte non conta;
/// un cursore dice solo di stare nel testo.
pub(crate) fn still_there(source: &str, selection: &AnchoredSelection) -> bool {
    let plain = |text: &str| text.replace("\r\n", "\n").replace(['\r', '\u{feff}'], "");
    source
        .get(selection.span.start..selection.span.end)
        .is_some_and(|there| there == selection.text || plain(there) == plain(&selection.text))
}

/// Un `^id` da solo sulla sua riga che nel modello è un paragrafo a sé: il
/// blocco di sopra un id ce l'ha già.
pub(crate) fn is_lone_id(block: &Block) -> bool {
    matches!(
        block,
        Block::Paragraph { inlines, anchor: Some(_), .. } if inlines.is_empty()
    )
}

/// Di quale blocco è il `^id` scritto da solo sulla riga di `at`: quello che
/// lo porta nel modello o, se è un id in più, quello che gli sta sopra. In
/// testa alla nota, sopra a niente, è di sé stesso. `None` se `at` non sta su
/// un id.
pub(crate) fn id_owner(body: &[Block], anchors: &[Anchor], at: usize) -> Option<Span> {
    let anchor = anchors
        .iter()
        .find(|anchor| anchor.marker.start <= at && at <= anchor.marker.end)?;
    if anchor.span.start != anchor.marker.start {
        return Some(anchor.span);
    }
    let above = body
        .iter()
        .filter(|block| !is_lone_id(block))
        .map(Block::span)
        .filter(|span| span.end <= anchor.marker.start)
        .max_by_key(|span| span.start);
    Some(above.unwrap_or(anchor.span))
}

/// L'intervallo `start..end`, che finisce con una riga, con le righe degli
/// `^id` scritti da soli sotto il suo ultimo blocco (una tabella, un codice,
/// una citazione: lì non ci stanno in coda). Senza, un blocco che se ne va
/// lascerebbe il suo id a quello di sopra, e i link delle altre note
/// porterebbero lì. Vale per tutti gli id di fila, anche quelli in più. L'id
/// di un elenco è dell'elenco intero: una voce sola delle sue non lo prende.
pub(crate) fn with_own_id(
    source: &str,
    anchors: &[Anchor],
    (start, mut end): (usize, usize),
) -> (usize, usize) {
    loop {
        let rest = &source[end..];
        let below = end + rest.len() - rest.trim_start_matches([' ', '\t', '\r', '\n']).len();
        // Lo span del blocco può cominciare dopo il rientro, mai prima di
        // `start` se il blocco sta nell'intervallo.
        let own = anchors
            .iter()
            .find(|anchor| anchor.marker.start == below && anchor.span.start >= start);
        let Some(anchor) = own else {
            return (start, end);
        };
        let rest = &source[anchor.marker.end..];
        end = anchor.marker.end + rest.find(['\r', '\n']).unwrap_or(rest.len());
    }
}

/// Che cosa si toglie dalla nota quando le righe `start..end` la lasciano e al
/// loro posto non resta niente: le righe con l'a capo, e una delle due righe
/// vuote che resterebbero attaccate. In fondo alla nota anche le righe vuote
/// prima.
pub(crate) fn removal(source: &str, start: usize, end: usize) -> (usize, usize) {
    // Gli spazi in coda all'ultima riga sono suoi.
    let blank = source[end..].len() - source[end..].trim_start_matches([' ', '\t']).len();
    let mut to = end;
    if matches!(
        source.as_bytes().get(end + blank),
        None | Some(b'\r' | b'\n')
    ) {
        to += blank;
    }
    if source[to..].starts_with("\r\n") {
        to += 2;
    } else if source[to..].starts_with('\n') {
        to += 1;
    }
    let first = content_start(source);
    let blank_before =
        start <= first || source[..start].ends_with("\n\n") || source[..start].ends_with("\n\r\n");
    if to >= source.len() {
        // In fondo: via anche le righe vuote che lo precedevano, tenendo l'a
        // capo che chiude la riga prima.
        let mut from = start;
        while from > first {
            let line_start = source[..from - 1].rfind('\n').map_or(0, |i| i + 1);
            if line_start == 0 || !source[line_start..from].trim().is_empty() {
                break;
            }
            from = line_start;
        }
        return (from, source.len());
    }
    if blank_before {
        // Una riga vuota dopo il blocco si unirebbe a quella prima.
        let next_end = source[to..].find('\n').map_or(source.len(), |i| to + i + 1);
        if source[to..next_end].trim().is_empty() {
            to = next_end;
        }
    }
    (start, to)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn il_segno_d_ordine_dei_byte_resta_fuori_dalle_righe() {
        let source = "\u{feff}Uno.\n\nDue.\n";
        assert_eq!(line_range(source, 0, 8), Some((3, 7)));
        assert_eq!(line_range(source, 3, 7), Some((3, 7)));
        assert_eq!(line_range("\u{feff}\n", 0, 3), None, "solo il segno");
        assert_eq!(
            line_range("- b\n \n\t\n", 0, 6),
            Some((0, 3)),
            "righe vuote"
        );
        assert_eq!(line_range("a  \n \n", 0, 5), Some((0, 3)), "i suoi spazi");
        assert_eq!(removal(source, 3, 7), (3, 9));
        assert_eq!(removal("\u{feff}Uno.", 3, 7), (3, 7));
    }
}
