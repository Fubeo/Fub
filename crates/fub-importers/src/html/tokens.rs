//! Tag e testo di una pagina HTML: tokenizer lineare, lettura di nome e
//! attributi, e riconoscimento dei tag vuoti o con contenuto grezzo.

pub(super) fn parse_attrs(tag: &str) -> Vec<(String, String)> {
    let mut attrs = Vec::new();
    let b = tag.as_bytes();
    let mut i = 0;
    // Skip `<` or `</` + tag name.
    if i < b.len() && b[i] == b'<' {
        i += 1;
    }
    if i < b.len() && b[i] == b'/' {
        i += 1;
    }
    while i < b.len() && !b[i].is_ascii_whitespace() && b[i] != b'>' && b[i] != b'/' {
        i += 1;
    }
    while i < b.len() {
        while i < b.len() && (b[i].is_ascii_whitespace() || b[i] == b'/') {
            if b[i] == b'>' {
                break;
            }
            i += 1;
        }
        if i >= b.len() || b[i] == b'>' {
            break;
        }
        let ns = i;
        while i < b.len()
            && (b[i].is_ascii_alphanumeric() || matches!(b[i], b':' | b'_' | b'-' | b'.'))
        {
            i += 1;
        }
        if ns == i {
            i += 1;
            continue;
        }
        let name: String = tag[ns..i].to_ascii_lowercase();
        while i < b.len() && b[i].is_ascii_whitespace() {
            i += 1;
        }
        if i >= b.len() || b[i] != b'=' {
            attrs.push((name, String::new()));
            continue;
        }
        i += 1;
        while i < b.len() && b[i].is_ascii_whitespace() {
            i += 1;
        }
        if i >= b.len() {
            break;
        }
        let (val, next) = if b[i] == b'"' || b[i] == b'\'' {
            let q = b[i];
            let vs = i + 1;
            let mut ve = vs;
            while ve < b.len() && b[ve] != q {
                ve += 1;
            }
            (tag[vs..ve.min(b.len())].to_string(), ve.min(b.len()) + 1)
        } else {
            let vs = i;
            let mut ve = vs;
            while ve < b.len() && !b[ve].is_ascii_whitespace() && b[ve] != b'>' {
                ve += 1;
            }
            (tag[vs..ve].to_string(), ve)
        };
        attrs.push((name, val));
        i = next.min(b.len() + 1);
        if i > b.len() {
            break;
        }
    }
    attrs
}

pub(super) fn attr<'a>(attrs: &'a [(String, String)], name: &str) -> Option<&'a str> {
    attrs
        .iter()
        .find(|(k, _)| k == name)
        .map(|(_, v)| v.as_str())
}

pub(super) fn tag_name(tag: &str) -> String {
    let t = tag
        .strip_prefix('<')
        .map_or("", |s| s.strip_prefix('/').unwrap_or(s));
    let end = t
        .bytes()
        .position(|b| b.is_ascii_whitespace() || b == b'/' || b == b'>')
        .unwrap_or(t.len());
    t[..end].to_ascii_lowercase()
}

#[derive(Clone, Copy)]
pub(super) enum Token<'a> {
    Tag(&'a str),
    Text(&'a str),
}

pub(super) const DROPPED_TAGS: [&str; 8] = [
    "script", "style", "noscript", "template", "iframe", "object", "embed", "title",
];

pub(super) fn dropped_index(name: &str) -> Option<usize> {
    DROPPED_TAGS.iter().position(|&tag| tag == name)
}

fn opens_tag_or_comment(b: &[u8], pos: usize) -> bool {
    b.get(pos + 1)
        .is_some_and(|&c| c.is_ascii_alphabetic() || matches!(c, b'!' | b'?' | b'/'))
}

/// Un tag si chiude su sé stesso se finisce con `/>` preceduto da uno spazio
/// ASCII, da una virgoletta o dal solo nome del tag senza attributi. Uno `/`
/// in fondo a un valore senza virgolette (`<iframe src=http://a.it/>`) fa
/// parte del valore, non chiude il tag.
pub(super) fn is_self_closing(tag: &str) -> bool {
    let b = tag.as_bytes();
    if b.len() < 4
        || b[0] != b'<'
        || b[1] == b'/'
        || b[b.len() - 2] != b'/'
        || b[b.len() - 1] != b'>'
    {
        return false;
    }
    let before = b[b.len() - 3];
    if before.is_ascii_whitespace() || before == b'"' || before == b'\'' {
        return true;
    }
    b[1].is_ascii_alphabetic()
        && b[2..b.len() - 2]
            .iter()
            .all(|&c| !c.is_ascii_whitespace() && !matches!(c, b'"' | b'\'' | b'=' | b'/' | b'>'))
}

/// Posizione subito dopo il `>` che chiude il tag iniziato a `i`.
/// Una virgoletta apre un valore solo quando l'ultimo carattere non bianco
/// prima di lei è `=`; se la pagina ha virgolette rotte fino in fondo,
/// imposta `quotes_broken` e ripiega sul primo `>` dopo `i`.
fn tag_end(html: &str, i: usize, quotes_broken: &mut bool) -> Option<usize> {
    if *quotes_broken {
        return html[i + 1..].find('>').map(|off| i + 1 + off + 1);
    }
    let b = html.as_bytes();
    let mut quote = 0u8;
    let mut last_non_ws = 0u8;
    let mut first_gt: Option<usize> = None;
    let mut j = i + 1;
    while j < b.len() {
        let c = b[j];
        if quote != 0 {
            if c == quote {
                quote = 0;
                last_non_ws = c;
            } else if c == b'>' && first_gt.is_none() {
                first_gt = Some(j);
            }
        } else if c == b'>' {
            return Some(j + 1);
        } else if (c == b'"' || c == b'\'') && last_non_ws == b'=' {
            quote = c;
        } else if !c.is_ascii_whitespace() {
            last_non_ws = c;
        }
        j += 1;
    }
    if quote != 0 {
        *quotes_broken = true;
        return first_gt.map(|pos| pos + 1);
    }
    None
}

fn raw_text_tag(tok: &str) -> Option<&'static str> {
    let b = tok.as_bytes();
    if b.len() < 7 || b[0] != b'<' || b[1] == b'/' || is_self_closing(tok) {
        return None;
    }
    let mut end = 1;
    while end < b.len() && !b[end].is_ascii_whitespace() && b[end] != b'/' && b[end] != b'>' {
        end += 1;
    }
    let name = &b[1..end];
    if name.eq_ignore_ascii_case(b"script") {
        Some("script")
    } else if name.eq_ignore_ascii_case(b"style") {
        Some("style")
    } else {
        None
    }
}

fn find_raw_text_end(html: &str, from: usize, name: &str) -> Option<usize> {
    let b = html.as_bytes();
    let needle = name.as_bytes();
    let need = 2 + needle.len() + 1;
    let mut pos = from;
    while let Some(rel) = html[pos..].find('<') {
        let at = pos + rel;
        if at + need <= b.len()
            && b[at + 1] == b'/'
            && b[at + 2..at + 2 + needle.len()].eq_ignore_ascii_case(needle)
        {
            let after = b[at + 2 + needle.len()];
            if after.is_ascii_whitespace() || after == b'/' || after == b'>' {
                return Some(at);
            }
        }
        pos = at + 1;
    }
    None
}

pub(super) fn tokenize(html: &str) -> Vec<Token<'_>> {
    // Tokenizer lineare (gemello di `tokenize` in convert.js): divide in tag e
    // testo, scarta i commenti e salta il contenuto grezzo di script e style.
    let mut out = Vec::new();
    let b = html.as_bytes();
    let mut i = 0;
    let mut no_comment_end = false;
    let mut quotes_broken = false;
    while i < b.len() {
        if b[i] == b'<' {
            if !no_comment_end && html[i..].starts_with("<!--") {
                if let Some(rel) = html[i + 4..].find("-->") {
                    i += 4 + rel + 3;
                    continue;
                }
                no_comment_end = true;
            }
            let next = b.get(i + 1);
            let is_named_tag = next.is_some_and(u8::is_ascii_alphabetic)
                || (next == Some(&b'/') && b.get(i + 2).is_some_and(u8::is_ascii_alphabetic));
            if is_named_tag {
                if let Some(end) = tag_end(html, i, &mut quotes_broken) {
                    let tok = &html[i..end];
                    out.push(Token::Tag(tok));
                    i = end;
                    if let Some(raw) = raw_text_tag(tok) {
                        match find_raw_text_end(html, i, raw) {
                            Some(close_at) => i = close_at,
                            None => break,
                        }
                    }
                    continue;
                }
                out.push(Token::Text(&html[i..]));
                break;
            }
            if next.is_some_and(|c| matches!(c, b'!' | b'?' | b'/')) {
                if let Some(rel) = html[i + 1..].find('>') {
                    let end = i + 1 + rel + 1;
                    out.push(Token::Tag(&html[i..end]));
                    i = end;
                    continue;
                }
                out.push(Token::Text(&html[i..]));
                break;
            }
        }
        let start = i;
        let mut scan = if b[i] == b'<' { i + 1 } else { i };
        loop {
            match html[scan..].find('<') {
                Some(rel) => {
                    let pos = scan + rel;
                    if opens_tag_or_comment(b, pos) {
                        out.push(Token::Text(&html[start..pos]));
                        i = pos;
                        break;
                    }
                    scan = pos + 1;
                }
                None => {
                    out.push(Token::Text(&html[start..]));
                    i = b.len();
                    break;
                }
            }
        }
    }
    out
}

/// Il titolo che la pagina dichiara in `<title>`: nel testo non si vede, quindi
/// sta nelle proprietà. Quello dentro un `<svg>` è di un'icona.
pub(super) fn page_title(html: &str) -> Option<String> {
    let mut title: Option<String> = None;
    for token in tokenize(html) {
        match token {
            Token::Tag(tag) => match (tag_name(tag).as_str(), &title) {
                ("title", None) if !tag.starts_with("</") => title = Some(String::new()),
                ("title", Some(title)) => {
                    let title = title.split_whitespace().collect::<Vec<_>>().join(" ");
                    return (!title.is_empty()).then_some(title);
                }
                ("body" | "svg", _) => return None,
                _ => {}
            },
            Token::Text(text) => {
                if let Some(title) = &mut title {
                    title.push_str(&super::entities::decode_entities(text));
                }
            }
        }
    }
    // Un `<title>` mai chiuso non è un titolo: è il resto della pagina.
    None
}
