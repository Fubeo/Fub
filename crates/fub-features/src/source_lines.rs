//! Le righe di una nota che un comando prende e toglie: la usano «Sposta in…» e
//! «Sincronizza» (`commands`) e «Porta su una lavagna» (`lavagna`), che non si
//! nominano fra loro. Non nomina nessuna feature.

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
/// una riga, finisce alla fine di una (gli a capo in coda restano fuori), sta
/// su confini di carattere e non è vuoto. `None` se non è così. In testa al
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
    (end > start && !source[start..end].trim().is_empty()).then_some((start, end))
}

/// Che cosa si toglie dalla nota quando le righe `start..end` la lasciano e al
/// loro posto non resta niente: le righe con l'a capo, e una delle due righe
/// vuote che resterebbero attaccate. In fondo alla nota anche le righe vuote
/// prima.
pub(crate) fn removal(source: &str, start: usize, end: usize) -> (usize, usize) {
    let mut to = end;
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
        assert_eq!(removal(source, 3, 7), (3, 9));
        assert_eq!(removal("\u{feff}Uno.", 3, 7), (3, 7));
    }
}
