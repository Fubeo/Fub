//! Il contenuto di una nota di Evernote (ENML) prima della conversione in
//! Markdown: ciò che l'HTML non ha (allegati, blocchi cifrati, gruppi di
//! attività, blocchi di codice fatti di `div`) diventa un segnaposto o l'HTML
//! che dice la stessa cosa.

/// I segnaposto passano la conversione come testo: caratteri privati, che
/// nessuna nota scrive.
const OPEN: char = '\u{F8F0}';
const CLOSE: char = '\u{F8F1}';

/// Il segnaposto dell'allegato (`m`) o del gruppo di attività (`t`) `index`.
pub(super) fn marker(kind: char, index: usize) -> String {
    format!("{OPEN}{kind}{index}{CLOSE}")
}

/// Il contenuto pronto per la conversione, e che cosa vi si è trovato.
#[derive(Default)]
pub(super) struct Prepared {
    pub html: String,
    /// Gli allegati già messi al loro posto, per indice.
    pub placed: std::collections::BTreeSet<usize>,
    /// I gruppi di attività citati, nell'ordine: `marker('t', n)`.
    pub task_groups: Vec<String>,
    pub encrypted: bool,
    /// Un allegato citato che il file non porta (o che non si legge).
    pub missing: bool,
}

#[derive(PartialEq)]
enum Div {
    Plain,
    Code,
    Line,
}

/// Prepara l'interno di `<en-note>`. `media` dà l'indice dell'allegato con
/// quel digest MD5.
pub(super) fn prepare(enml: &str, media: impl Fn(&str) -> Option<usize>) -> Prepared {
    let mut out = Prepared::default();
    let mut divs: Vec<Div> = Vec::new();
    let mut code = false;
    let mut rest = enml;
    while let Some(at) = rest.find('<') {
        push_text(&mut out.html, &rest[..at]);
        rest = &rest[at..];
        let Some(end) = tag_end(rest) else { break };
        let (tag, after) = rest.split_at(end);
        rest = after;
        let closing = tag.starts_with("</");
        let empty = tag.ends_with("/>");
        let name = tag[if closing { 2 } else { 1 }..tag.len() - 1]
            .split(|c: char| c.is_whitespace() || c == '/')
            .next()
            .unwrap_or("");
        match name {
            "en-media" => {
                if closing {
                    continue;
                }
                let hash = attribute(tag, "hash").unwrap_or_default();
                match media(hash.trim()) {
                    Some(index) => {
                        out.placed.insert(index);
                        out.html.push_str(&marker('m', index));
                    }
                    None => out.missing = true,
                }
            }
            "en-crypt" => {
                out.encrypted = true;
                out.html
                    .push_str(if closing { "</code>" } else { "<code>" });
                if empty {
                    out.html.push_str("</code>");
                }
            }
            "div" if closing => match divs.pop() {
                Some(Div::Code) => {
                    code = false;
                    out.html.push_str("</pre>");
                }
                Some(Div::Line) => out.html.push('\n'),
                _ => out.html.push_str(tag),
            },
            "div" => {
                let style: String = attribute(tag, "style")
                    .unwrap_or_default()
                    .split_whitespace()
                    .collect();
                if style.contains("--en-task-group:true") {
                    let id = style
                        .split(';')
                        .find_map(|rule| rule.strip_prefix("--en-id:"))
                        .unwrap_or_default();
                    let mark = marker('t', out.task_groups.len());
                    out.html.push_str(&format!("<div>{mark}</div>"));
                    out.task_groups.push(id.to_string());
                }
                if empty {
                    continue;
                }
                if code {
                    divs.push(Div::Line);
                } else if style.contains("--en-codeblock:true") {
                    code = true;
                    divs.push(Div::Code);
                    out.html.push_str("<pre>");
                } else {
                    divs.push(Div::Plain);
                    out.html.push_str(tag);
                }
            }
            // Una riga vuota è `<div><br/></div>`: l'a capo lo mette il `div`.
            "br" if code => {
                if !closing && !rest.starts_with("</div") {
                    out.html.push('\n');
                }
            }
            _ if code => {}
            _ => out.html.push_str(tag),
        }
    }
    push_text(&mut out.html, rest);
    out
}

/// I caratteri dei segnaposto non arrivano mai dal testo della nota.
fn push_text(out: &mut String, text: &str) {
    out.extend(text.chars().filter(|c| *c != OPEN && *c != CLOSE));
}

/// Dove finisce il tag che apre `rest`: un `>` dentro un valore non conta.
fn tag_end(rest: &str) -> Option<usize> {
    let mut quote = None;
    for (at, c) in rest.char_indices() {
        match quote {
            Some(open) if c == open => quote = None,
            Some(_) => {}
            None if c == '"' || c == '\'' => quote = Some(c),
            None if c == '>' => return Some(at + 1),
            None => {}
        }
    }
    None
}

/// Il valore dell'attributo `name`, se il tag lo scrive fra virgolette.
fn attribute<'a>(tag: &'a str, name: &str) -> Option<&'a str> {
    let mut rest = tag;
    while let Some(at) = rest.find('=') {
        let key = rest[..at].trim_end().rsplit(char::is_whitespace).next()?;
        let value = rest[at + 1..].trim_start();
        let quote = value.chars().next().filter(|c| matches!(c, '"' | '\''))?;
        let value = &value[1..];
        let end = value.find(quote)?;
        if key == name {
            return Some(&value[..end]);
        }
        rest = &value[end + 1..];
    }
    None
}
