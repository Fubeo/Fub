//! Dove stanno, nel testo di una nota, i link scritti nelle sue proprietà.
//!
//! Il modello dice quali link ha il frontmatter, non dove sono scritti: chi li
//! riscrive (la rinomina di una nota, [`crate::commands`], e quella di un
//! titolo, [`crate::outline`]) li ritrova qui, byte per byte.

use fub_abi::edit::TextEdit;
use fub_abi::model::Span;

/// Un link di proprietà com'è scritto: una stringa YAML che è soltanto un
/// `[[…]]`.
pub(crate) struct WrittenLink {
    inner: String,
    /// Per ogni byte di `inner`, e per la sua fine, dov'è scritto nel sorgente.
    at: Vec<usize>,
    quote: Option<char>,
}

impl WrittenLink {
    /// L'interno di `[[…]]`, come lo legge lo YAML.
    pub(crate) fn inner(&self) -> &str {
        &self.inner
    }

    /// L'edit che al posto di `range` dell'interno scrive `text`, come lo
    /// vogliono le virgolette attorno.
    pub(crate) fn replace(&self, range: std::ops::Range<usize>, text: &str) -> TextEdit {
        TextEdit::replace(
            Span::new(self.at[range.start], self.at[range.end]),
            yaml_page(text, self.quote),
        )
    }
}

/// I link delle proprietà di `source`, nell'ordine in cui sono scritti: ciò
/// che conta [`fub_abi::rules::properties::links`], tranne un interno su più
/// righe, che piegato dallo YAML non è più il testo e non si riscrive.
pub(crate) fn lone_links(source: &str) -> Vec<WrittenLink> {
    let Some(block) = frontmatter_block(source) else {
        return Vec::new();
    };
    let text = &source[block.clone()];
    let mut links = Vec::new();
    for (value, quote) in yaml_string_values(text) {
        let Some((read, at)) = yaml_read(&text[value.clone()], quote) else {
            continue;
        };
        let first = read.len() - read.trim_start().len() + 2;
        let Some(inner) = read
            .trim()
            .strip_prefix("[[")
            .and_then(|rest| rest.strip_suffix("]]"))
        else {
            continue;
        };
        // La stessa regola di `lone_wikilink`.
        if inner.contains("[[") || inner.contains("]]") || inner.contains('\n') {
            continue;
        }
        let base = block.start + value.start;
        links.push(WrittenLink {
            at: at[first..=first + inner.len()]
                .iter()
                .map(|at| base + at)
                .collect(),
            inner: inner.to_string(),
            quote,
        });
    }
    links
}

/// Le righe fra i due delimitatori `---` in testa al file (un BOM a parte),
/// come intervallo di byte. `None` senza un frontmatter chiuso: un `---` solo
/// in cima non apre niente da riscrivere.
pub(crate) fn frontmatter_block(source: &str) -> Option<std::ops::Range<usize>> {
    let start = if source.starts_with('\u{FEFF}') {
        '\u{FEFF}'.len_utf8()
    } else {
        0
    };
    let mut at = start;
    let mut first = true;
    let mut body = start;
    while at < source.len() {
        let end = source[at..].find('\n').map_or(source.len(), |i| at + i);
        let line = source[at..end].trim_end();
        if first {
            if line != "---" {
                return None;
            }
            first = false;
            body = (end + 1).min(source.len());
        } else if line == "---" || line == "..." {
            return Some(body..at);
        }
        at = end + 1;
    }
    None
}

/// Il testo di una stringa YAML scritta `raw` fra le virgolette `quote`
/// (nessuna in un blocco), e per ogni suo byte dov'è scritto in `raw`, fine
/// compresa. `None` per un `\` che non è un carattere solo.
fn yaml_read(raw: &str, quote: Option<char>) -> Option<(String, Vec<usize>)> {
    let mut read = String::with_capacity(raw.len());
    let mut at = Vec::with_capacity(raw.len() + 1);
    let mut chars = raw.char_indices();
    while let Some((start, c)) = chars.next() {
        let c = match (quote, c) {
            (Some('\''), '\'') => {
                chars.next();
                c
            }
            (Some('"'), '\\') => match chars.next()?.1 {
                c @ ('"' | '\\' | '/' | ' ') => c,
                't' => '\t',
                'n' => '\n',
                '_' => '\u{a0}',
                hex @ ('x' | 'u' | 'U') => {
                    let digits = match hex {
                        'x' => 2,
                        'u' => 4,
                        _ => 8,
                    };
                    let mut code = 0;
                    for _ in 0..digits {
                        code = code * 16 + chars.next()?.1.to_digit(16)?;
                    }
                    char::from_u32(code)?
                }
                _ => return None,
            },
            _ => c,
        };
        read.push(c);
        at.resize(read.len(), start);
    }
    at.push(raw.len());
    Some((read, at))
}

/// Il nome `page` come si scrive dentro una stringa YAML fra `quote`: il
/// contrario di [`yaml_read`].
fn yaml_page(page: &str, quote: Option<char>) -> String {
    match quote {
        Some('\'') => page.replace('\'', "''"),
        Some('"') => page.replace('\\', "\\\\").replace('"', "\\\""),
        _ => page.to_string(),
    }
}

/// Gli intervalli di byte, nel frontmatter `text`, del contenuto grezzo di
/// ogni **valore** stringa che può essere un link solo: le stringhe fra
/// virgolette (`"…"`, `'…'`, anche su più righe) e i blocchi `|`/`>`, con le
/// virgolette che le chiudono.
/// Restano fuori i commenti, le chiavi e gli scalari senza virgolette: uno
/// scalare nudo non comincia con `[` in YAML (`a: [[X]]` è un elenco di
/// elenchi, non una stringa), quindi non è mai un link solo.
///
/// Non è un parser YAML: è il lessico che basta a dire dove sta una stringa.
/// Uno YAML che non si legge non ha link per l'indice, e un link che qui
/// sfuggisse fa fallire la nota in modo dichiarato (`E_RELINK_CHANGED`), mai
/// una riscrittura al posto sbagliato.
fn yaml_string_values(text: &str) -> Vec<(std::ops::Range<usize>, Option<char>)> {
    let b = text.as_bytes();
    let blank = |c: u8| matches!(c, b' ' | b'\t' | b'\r' | b'\n');
    let ends_token = |i: usize| i >= b.len() || blank(b[i]);
    let line_end = |from: usize| {
        b[from..]
            .iter()
            .position(|&c| c == b'\n')
            .map_or(b.len(), |n| from + n)
    };
    let mut out = Vec::new();
    let mut i = 0;
    // I `[`/`{` aperti: dentro, `,` `]` `}` sono segni e non testo.
    let mut open: Vec<u8> = Vec::new();
    // La colonna del `?` che apre una chiave, finché la chiave dura.
    let mut key = None;
    // Il prossimo segno apre un nodo (a inizio riga, dopo `: `, `- `, `[`…).
    let mut node = true;
    // Dentro uno scalare nudo, fino a `: `, a un commento o a una riga che non
    // lo continua.
    let mut plain = false;
    // Dove comincia l'ultimo scalare.
    let mut start = 0;
    // La colonna della chiave o del trattino che apre il valore in corso: le
    // righe del valore sono rientrate più di lei.
    let mut parent = None;
    let line_of = |at: usize| {
        b[..at]
            .iter()
            .rposition(|&c| c == b'\n')
            .map_or(0, |n| n + 1)
    };
    let column = |at: usize| at - line_of(at);
    while i < b.len() {
        let c = b[i];
        if c == b'\n' {
            i += 1;
            node = true;
            // Uno scalare nudo continua sulle righe più rientrate, qualunque
            // segno ci sia in testa; fra `[…]` fino al segno che lo chiude.
            plain = plain
                && b[i..]
                    .iter()
                    .position(|&c| !blank(c))
                    .is_some_and(|next| !open.is_empty() || Some(column(i + next)) > parent);
            continue;
        }
        if matches!(c, b' ' | b'\t' | b'\r') {
            i += 1;
            continue;
        }
        // Un commento comincia con `#` dopo uno spazio, o a inizio riga.
        if c == b'#' && (i == 0 || blank(b[i - 1])) {
            i = line_end(i);
            continue;
        }
        // Una riga non più rientrata del `?` finisce la sua chiave.
        if key.is_some() && b[line_of(i)..i].iter().all(|&c| blank(c)) && Some(column(i)) <= key {
            key = None;
        }
        if plain {
            let flow_end = !open.is_empty() && matches!(b.get(i + 1), Some(b',' | b']' | b'}'));
            match c {
                b':' if ends_token(i + 1) || flow_end => {
                    plain = false;
                    node = true;
                    if open.is_empty() {
                        parent = Some(column(start));
                    }
                }
                b',' if !open.is_empty() => {
                    plain = false;
                    node = true;
                }
                b']' | b'}' if !open.is_empty() => {
                    plain = false;
                    open.pop();
                }
                _ => {}
            }
            i += 1;
            continue;
        }
        match c {
            // Un'ancora o un'etichetta (`&x`, `!!str`): il valore viene dopo.
            b'&' | b'!' if node => {
                let ends =
                    |c: u8| blank(c) || (!open.is_empty() && matches!(c, b',' | b']' | b'}'));
                i = b[i..]
                    .iter()
                    .position(|&c| ends(c))
                    .map_or(b.len(), |n| i + n);
            }
            b'"' | b'\'' if node => {
                let Some(close) = quoted_end(b, i) else {
                    break;
                };
                // Una stringa seguita da `:` è una chiave.
                let after = b[close + 1..]
                    .iter()
                    .find(|&&c| c != b' ' && c != b'\t')
                    .copied();
                // Anche dopo un `?`, e fra `{…}` dove comincia una coppia.
                let pair = open.last() == Some(&b'{')
                    && b[..i]
                        .iter()
                        .rfind(|&&c| !blank(c))
                        .is_some_and(|c| matches!(c, b'{' | b','));
                if after != Some(b':') && key.is_none() && !pair {
                    out.push((i + 1..close, Some(c as char)));
                }
                start = i;
                i = close + 1;
                node = false;
            }
            b'|' | b'>' if node && open.is_empty() => {
                // L'intestazione (`|-`, `>+2`, un commento) finisce la riga;
                // il contenuto sono le righe più rientrate della chiave.
                let mut at = line_end(i);
                let first = (at + 1).min(b.len());
                let mut last = first;
                while at < b.len() {
                    let line = at + 1;
                    let end = line_end(line);
                    let row = &b[line..end];
                    let empty = row.iter().all(|&c| blank(c));
                    let indent = row.iter().take_while(|&&c| c == b' ').count();
                    if !empty && Some(indent) <= parent {
                        break;
                    }
                    if !empty {
                        last = end;
                    }
                    at = end;
                }
                if last > first && key.is_none() {
                    out.push((first..last, None));
                }
                // Riparte dal `\n` che chiude il blocco.
                i = at;
                node = false;
            }
            b'[' | b'{' if node || !open.is_empty() => {
                open.push(c);
                node = true;
                i += 1;
            }
            b']' | b'}' if !open.is_empty() => {
                open.pop();
                node = false;
                i += 1;
            }
            b',' if !open.is_empty() => {
                node = true;
                i += 1;
            }
            b':' if ends_token(i + 1) || !open.is_empty() => {
                node = true;
                if open.is_empty() {
                    // La chiave fra virgolette sulla stessa riga; dopo un `?`
                    // il segno è da solo.
                    parent = Some(column(if start < line_of(i) { i } else { start }));
                }
                i += 1;
            }
            b'-' | b'?' if node && open.is_empty() && ends_token(i + 1) => {
                node = true;
                if c == b'?' && key.is_none() {
                    key = Some(column(i));
                }
                parent = Some(column(i));
                i += 1;
            }
            _ => {
                plain = true;
                start = i;
                node = false;
                i += 1;
            }
        }
    }
    out
}

/// L'indice della virgoletta che chiude la stringa aperta in `open`: fra le
/// doppie `\` salta il carattere dopo, fra le singole `''` è un apostrofo.
/// `None` se non si chiude.
fn quoted_end(b: &[u8], open: usize) -> Option<usize> {
    let quote = b[open];
    let mut i = open + 1;
    while i < b.len() {
        match b[i] {
            b'\\' if quote == b'"' => i += 2,
            c if c == quote => {
                if quote == b'\'' && b.get(i + 1) == Some(&b'\'') {
                    i += 2;
                } else {
                    return Some(i);
                }
            }
            _ => i += 1,
        }
    }
    None
}
