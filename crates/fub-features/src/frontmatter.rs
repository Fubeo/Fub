//! Il frontmatter di una nota letto nella sorgente: dove comincia e finisce,
//! quali righe sono di quale proprietà, dove sono stringhe e commenti.
//!
//! È il solo posto che lo sa: lo usano le proprietà, la rinomina dei tag, i
//! link nelle proprietà e i modelli. Chi scrive una proprietà cambia soltanto i
//! suoi byte, e per farlo deve dire dove sono; il valore invece lo dà il parser
//! YAML vero, e [`reread`] lo richiede prima di ogni scrittura.

use std::ops::Range;

use fub_abi::rules::text_policy;

/// Le proprietà com'è un frontmatter letto.
pub(crate) type Map = serde_json::Map<String, serde_json::Value>;

/// Una chiave in colonna 0.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Key {
    /// L'inizio della sua riga.
    pub line: usize,
    /// La chiave com'è scritta, virgolette comprese; dopo c'è il `:`.
    pub token: Range<usize>,
    /// La chiave come la legge lo YAML; `None` se è una forma che qui non si
    /// sa leggere (`? chiave`, `[a]: …`).
    pub name: Option<String>,
}

/// Ciò che [`lex`] trova.
#[derive(Default)]
pub(crate) struct Lexed {
    pub strings: Vec<(Range<usize>, Option<char>)>,
    /// Dal `#` alla fine della riga, senza l'a capo.
    pub comments: Vec<Range<usize>>,
    pub keys: Vec<Key>,
    /// Una stringa fra virgolette non si chiude: dopo di lei non si sa più
    /// niente.
    pub unclosed: bool,
}

impl Lexed {
    /// Annota la chiave `text[start..colon]` se è la prima della riga `line` e
    /// la riga comincia in colonna 0 senza essere la voce di un elenco.
    fn key(&mut self, text: &str, line: usize, start: usize, colon: usize) {
        let row = &text[line..];
        let item = row.starts_with('-') && row[1..].starts_with([' ', '\t']);
        if row.starts_with([' ', '\t']) || item || self.keys.last().is_some_and(|k| k.line == line)
        {
            return;
        }
        let end = start + text[start..colon].trim_end().len();
        self.keys.push(Key {
            line,
            token: start..end,
            name: decoded(&text[start..end]),
        });
    }
}

/// Una chiave come la legge lo YAML.
fn decoded(token: &str) -> Option<String> {
    match token.chars().next()? {
        quote @ ('"' | '\'') => {
            let inner = token[1..].strip_suffix(quote)?;
            yaml_read(inner, Some(quote)).map(|(read, _)| read)
        }
        '[' | '{' | '*' => None,
        _ => Some(token.to_string()),
    }
}

/// Una proprietà nella sorgente, in byte della sorgente intera.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Entry {
    pub key: Key,
    /// Dove comincia il valore: subito dopo il `:`.
    pub value: usize,
    /// La fine dell'ultima riga che è sua, senza l'a capo. I commenti e le
    /// righe vuote prima della proprietà dopo non sono di nessuno.
    pub end: usize,
    /// Il commento in coda alla prima riga; se lì non c'è e il valore comincia
    /// in quella riga, quello in coda all'ultima (`[a,` e poi `b] # nota`).
    pub comment: Option<Range<usize>>,
}

/// Le proprietà del frontmatter `block` di `source`, nell'ordine in cui sono
/// scritte. `None` se una stringa non si chiude.
pub(crate) fn entries(source: &str, block: &Range<usize>) -> Option<Vec<Entry>> {
    let text = &source[block.clone()];
    let lexed = lex(text);
    if lexed.unclosed {
        return None;
    }
    let shift = |range: &Range<usize>| block.start + range.start..block.start + range.end;
    let mut out = Vec::with_capacity(lexed.keys.len());
    for (index, key) in lexed.keys.iter().enumerate() {
        let next = lexed.keys.get(index + 1).map_or(text.len(), |k| k.line);
        let mut end = key.line;
        let mut at = key.line;
        let mut last_row = key.line;
        for row in text[key.line..next].split_inclusive('\n') {
            let content = row.trim_end_matches(['\n', '\r']);
            let first = at + (content.len() - content.trim_start().len());
            let comment = lexed
                .comments
                .binary_search_by_key(&first, |c| c.start)
                .is_ok();
            if !content.trim().is_empty() && !comment {
                end = at + content.len();
                last_row = at;
            }
            at += row.len();
        }
        let first_row = text[key.line..]
            .find('\n')
            .map_or(text.len(), |n| key.line + n);
        // Dopo la chiave ci sono solo spazi, poi il `:`.
        let value = text[key.token.end..]
            .find(':')
            .map_or(key.token.end, |n| key.token.end + n + 1);
        let comment_in = |from: usize, to: usize| {
            let first = lexed.comments.partition_point(|c| c.start < from);
            lexed.comments.get(first).filter(|c| c.start < to)
        };
        let starts_here = !text[value..first_row.max(value)].trim().is_empty();
        out.push(Entry {
            key: Key {
                line: block.start + key.line,
                token: shift(&key.token),
                name: key.name.clone(),
            },
            value: block.start + value,
            end: block.start + end,
            comment: comment_in(value, first_row)
                .or_else(|| comment_in(last_row, end).filter(|_| starts_here))
                .map(shift),
        });
    }
    Some(out)
}

/// Le proprietà del frontmatter scritto `text`, dalla prima riga a quella che
/// lo chiude ([`closing`]): l'ultimo a capo è del valore, se è un blocco `|`. Un
/// blocco senza niente dentro, o con soli commenti, è una mappa vuota.
///
/// `None` se lo YAML si legge ma non sono proprietà: una frase o un elenco fra
/// due `---` è testo della nota, non un frontmatter. L'errore dice perché non
/// si legge.
#[cfg(any(
    feature = "commands",
    feature = "properties",
    feature = "tags",
    feature = "template"
))]
pub(crate) fn read(text: &str) -> Result<Option<Map>, String> {
    if text.trim().is_empty() {
        return Ok(Some(Map::new()));
    }
    if !fub_abi::rules::yaml::within_budget(text) {
        return Err(fub_abi::rules::yaml::OVER_BUDGET.to_string());
    }
    // Il provider legge senza gli spazi ai bordi: una riga di soli tab in fondo,
    // che al parser non va, non rende illeggibile il resto.
    let parsed = serde_yaml_ng::from_str::<serde_json::Value>(text)
        .or_else(|_| serde_yaml_ng::from_str(text.trim()));
    match parsed {
        Ok(serde_json::Value::Object(map)) => Ok(Some(map)),
        Ok(serde_json::Value::Null) => Ok(Some(Map::new())),
        Ok(_) => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

/// L'ultima prova prima di scrivere: le proprietà di `source` com'è e con gli
/// `edits`, rilette col parser vero. Chi scrive le confronta, e se ne trova
/// diversa una che non ha chiesto di cambiare rinuncia.
///
/// L'errore dice perché le proprietà di adesso non si leggono; la seconda mappa
/// è `None` se non si leggerebbero dopo. Un testo che non è un frontmatter non
/// ha proprietà, ma quelle che c'erano non possono diventarlo.
#[cfg(any(
    feature = "commands",
    feature = "properties",
    feature = "tags",
    feature = "template"
))]
pub(crate) fn reread(
    source: &str,
    edits: &[fub_abi::edit::TextEdit],
) -> Result<(Map, Option<Map>), String> {
    let read_of = |source: &str| match bounds(source) {
        Some((block, _)) => read(&source[block.start..closing(source, &block)]),
        None => Ok(None),
    };
    let before = read_of(source)?;
    let mut edits: Vec<&fub_abi::edit::TextEdit> = edits.iter().collect();
    edits.sort_by_key(|edit| std::cmp::Reverse(edit.span.start));
    let mut after = source.to_string();
    for edit in edits {
        after.replace_range(edit.span.start..edit.span.end, &edit.text);
    }
    let after = match read_of(&after) {
        Ok(None) if before.is_none() => Some(Map::new()),
        after => after.ok().flatten(),
    };
    Ok((before.unwrap_or_default(), after))
}

/// Una chiave come si scrive nello YAML: nuda se lo YAML la rilegge uguale e
/// come testo, altrimenti fra virgolette (`2024`, `.nan`, `-1`, `null`). Anche
/// `yes`, `off` e simili: per altri lettori YAML sono un sì o un no.
pub(crate) fn written_key(key: &str) -> String {
    let bare = key.starts_with(|c: char| c == '_' || c.is_alphabetic())
        && key
            .chars()
            .all(|c| matches!(c, '_' | '-' | '.') || c.is_alphanumeric())
        && !matches!(
            key.to_ascii_lowercase().as_str(),
            "null" | "true" | "false" | "yes" | "no" | "on" | "off" | "y" | "n"
        );
    if bare {
        key.to_string()
    } else {
        written_value(&serde_json::Value::String(key.to_string()))
    }
}

/// Un valore come si scrive nello YAML, su una riga: JSON, con i caratteri che
/// lo YAML non accetta o legge come un a capo scritti `\uXXXX`.
pub(crate) fn written_value(value: &serde_json::Value) -> String {
    let json = value.to_string();
    let special = |c: char| {
        matches!(
            c,
            '\u{7f}'..='\u{9f}' | '\u{2028}' | '\u{2029}' | '\u{feff}' | '\u{fffe}' | '\u{ffff}'
        )
    };
    if !json.contains(special) {
        return json;
    }
    let mut out = String::with_capacity(json.len() + 8);
    for c in json.chars() {
        if special(c) {
            out.push_str(&format!("\\u{:04x}", u32::from(c)));
        } else {
            out.push(c);
        }
    }
    out
}

/// Il frontmatter `---\n…\n---\n` in testa a `src`, dopo un eventuale BOM:
/// l'intervallo del YAML e l'offset dove comincia il corpo, dopo la riga che lo
/// chiude. `None` se la testa non apre un frontmatter o non lo chiude.
///
/// La regola è quella con cui il provider Markdown lo legge (il delimitatore
/// `---` di comrak): chiude soltanto una riga che è esattamente `---`, non
/// indentata, e la cerca prima seguita da CRLF, poi da LF, poi dalla fine del
/// file. Una regola più larga chiuderebbe su un `---` dentro un blocco YAML, e
/// le proprietà si spezzerebbero; una diversa farebbe di un testo un
/// frontmatter.
///
/// Una riga `---` subito dopo l'apertura chiude un blocco vuoto, e qui la regola
/// è più stretta di comrak, che cercherebbe il `---` dopo: ciò che sta in mezzo
/// è testo della nota, e nessuno lo deve togliere come se fosse un frontmatter.
pub(crate) fn bounds(src: &str) -> Option<(Range<usize>, usize)> {
    let bom = text_policy::bom_len(src);
    let after_open = src[bom..].strip_prefix("---")?;
    let eol = if after_open.starts_with('\n') {
        1
    } else if after_open.starts_with("\r\n") {
        2
    } else {
        return None;
    };
    let open = bom + "---".len() + eol;
    let rest = &src[open..];
    for empty in ["---\r\n", "---\n"] {
        if rest.starts_with(empty) {
            return Some((open..open, open + empty.len()));
        }
    }
    if rest == "---" {
        return Some((open..open, src.len()));
    }
    let close = ["\n---\r\n", "\n---\n", "\n---"]
        .iter()
        .find_map(|delimiter| rest.find(delimiter))?;
    let after = open + close + "\n---".len();
    let tail = &src[after..];
    let body = if tail.is_empty() {
        after
    } else if tail.starts_with('\n') {
        after + 1
    } else if tail.starts_with("\r\n") {
        after + 2
    } else {
        return None;
    };
    Some((open..open + close, body))
}

/// L'inizio della riga che chiude il frontmatter `block` di `source`: dopo l'a
/// capo dell'ultima riga, o subito se i due `---` sono attaccati.
#[cfg(any(
    feature = "commands",
    feature = "properties",
    feature = "tags",
    feature = "template"
))]
pub(crate) fn closing(source: &str, block: &Range<usize>) -> usize {
    block.end + usize::from(source[block.end..].starts_with('\n'))
}

/// Il testo di una stringa YAML scritta `raw` fra le virgolette `quote`
/// (nessuna in un blocco), e per ogni suo byte dov'è scritto in `raw`, fine
/// compresa. `None` per un `\` che non è un carattere solo.
pub(crate) fn yaml_read(raw: &str, quote: Option<char>) -> Option<(String, Vec<usize>)> {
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
pub(crate) fn yaml_page(page: &str, quote: Option<char>) -> String {
    match quote {
        Some('\'') => page.replace('\'', "''"),
        Some('"') => page.replace('\\', "\\\\").replace('"', "\\\""),
        _ => page.to_string(),
    }
}

/// Il lessico del frontmatter `text`: le stringhe, i commenti e le chiavi in
/// colonna 0, tutti come intervalli di byte.
///
/// `strings` sono gli intervalli del contenuto grezzo di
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
/// una riscrittura al posto sbagliato. Chi scrive una proprietà rilegge col
/// parser vero ciò che ha fatto ([`reread`]).
pub(crate) fn lex(text: &str) -> Lexed {
    let b = text.as_bytes();
    let blank = |c: u8| matches!(c, b' ' | b'\t' | b'\r' | b'\n');
    let ends_token = |i: usize| i >= b.len() || blank(b[i]);
    let line_end = |from: usize| {
        b[from..]
            .iter()
            .position(|&c| c == b'\n')
            .map_or(b.len(), |n| from + n)
    };
    let mut out = Lexed::default();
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
    // Dove si è aperta la collezione di flusso più esterna.
    let mut flow = 0;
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
            let end = line_end(i);
            out.comments
                .push(i..end - usize::from(b[..end].ends_with(b"\r")));
            i = end;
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
                        out.key(text, line_of(start), start, i);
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
                    out.unclosed = true;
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
                    out.strings.push((i + 1..close, Some(c as char)));
                }
                start = i;
                i = close + 1;
                node = false;
            }
            b'|' | b'>' if node && open.is_empty() => {
                // L'intestazione (`|-`, `>+2`, un commento) finisce la riga;
                // il contenuto sono le righe più rientrate della chiave.
                let mut at = line_end(i);
                if let Some(note) = (i + 1..at).find(|&n| b[n] == b'#' && blank(b[n - 1])) {
                    out.comments
                        .push(note..at - usize::from(b[..at].ends_with(b"\r")));
                }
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
                    out.strings.push((first..last, None));
                }
                // Riparte dal `\n` che chiude il blocco.
                i = at;
                node = false;
            }
            b'[' | b'{' if node || !open.is_empty() => {
                if open.is_empty() {
                    flow = i;
                }
                open.push(c);
                node = true;
                i += 1;
            }
            b']' | b'}' if !open.is_empty() => {
                open.pop();
                if open.is_empty() {
                    start = flow;
                }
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
                    let line = line_of(i);
                    parent = Some(column(if start < line { i } else { start }));
                    if start >= line {
                        out.key(text, line, start, i);
                    }
                }
                i += 1;
            }
            b'-' | b'?' if node && open.is_empty() && ends_token(i + 1) => {
                node = true;
                if c == b'?' && key.is_none() {
                    key = Some(column(i));
                    if column(i) == 0 {
                        // Una chiave esplicita: c'è, ma qui non la si sa dire.
                        out.keys.push(Key {
                            line: i,
                            token: i..i,
                            name: None,
                        });
                    }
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

#[cfg(test)]
mod tests;
