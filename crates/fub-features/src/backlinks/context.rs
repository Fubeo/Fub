//! Le parole che il pannello Collegamenti mostra attorno a un link o a una
//! menzione.

/// Il contesto di un link come si legge, non come si scrive: `[[Nota|alias]]`
/// diventa `alias`, `[[Nota#Titolo]]` diventa `Nota › Titolo`, e
/// `[[Nota]]` diventa `Nota`. Il pannello mostra una frase, non la sintassi
/// che l'ha prodotta.
pub(super) fn readable(context: &str) -> String {
    let mut out = String::with_capacity(context.len());
    let mut rest = context;
    while let Some(open) = rest.find("[[") {
        let Some(close) = rest[open + 2..].find("]]") else {
            break;
        };
        out.push_str(&rest[..open]);
        let inner = &rest[open + 2..open + 2 + close];
        match inner.split_once('|') {
            Some((_, alias)) => out.push_str(alias),
            None => {
                let (page, anchor) = inner.split_once('#').unwrap_or((inner, ""));
                let page = page.rsplit('/').next().unwrap_or(page);
                out.push_str(page);
                let anchor = anchor.trim_start_matches('^');
                if !anchor.is_empty() {
                    if !page.is_empty() {
                        out.push_str(" › ");
                    }
                    out.push_str(anchor);
                }
            }
        }
        rest = &rest[open + 2 + close + 2..];
    }
    out.push_str(rest);
    out
}

/// La riga della nota attorno a una menzione, come si legge: niente sintassi
/// dei link né righe vicine (le proprietà, il titolo). Prima della parola ne
/// restano poche, perché il pannello è stretto e taglia in fondo: la parola da
/// collegare deve vedersi.
pub(super) fn mention_context(source: &str, start: usize, end: usize) -> String {
    let line = source[..start].rfind('\n').map_or(0, |at| at + 1);
    let stop = source[end..].find('\n').map_or(source.len(), |at| end + at);
    let before = readable(&source[line..start]);
    let after = readable(source[end..stop].trim_end());
    let (before, cut_before) = last_words(before.trim_start(), 24);
    let (after, cut_after) = first_words(&after, 80);
    format!(
        "{}{before}{}{after}{}",
        if cut_before { "…" } else { "" },
        &source[start..end],
        if cut_after { "…" } else { "" }
    )
}

/// Le ultime parole intere di `text` che stanno in `max` caratteri, e se ne
/// resta fuori qualcosa. Una parola sola più lunga si taglia.
fn last_words(text: &str, max: usize) -> (&str, bool) {
    // Uno in più, per sapere se resta fuori qualcosa; poi si toglie.
    let Some((at, extra)) = text.char_indices().rev().nth(max) else {
        return (text, false);
    };
    let tail = &text[at + extra.len_utf8()..];
    let word = tail
        .find(char::is_whitespace)
        .map(|space| tail[space..].trim_start())
        .filter(|words| !words.is_empty());
    (word.unwrap_or(tail), true)
}

/// Le prime parole intere di `text`, come [`last_words`].
fn first_words(text: &str, max: usize) -> (&str, bool) {
    let Some((at, _)) = text.char_indices().nth(max) else {
        return (text, false);
    };
    let head = &text[..at];
    let word = head
        .rfind(char::is_whitespace)
        .map(|space| head[..space].trim_end());
    (word.filter(|words| !words.is_empty()).unwrap_or(head), true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_context_reads_as_prose_not_as_link_syntax() {
        assert_eq!(readable("vedi [[Nota]] qui"), "vedi Nota qui");
        assert_eq!(readable("con [[a/b/Nota|l'alias]]."), "con l'alias.");
        assert_eq!(
            readable("[[Nota#Titolo]] e [[#Sezione]]"),
            "Nota › Titolo e Sezione"
        );
        assert_eq!(readable("[[Nota#^blocco]]"), "Nota › blocco");
        assert_eq!(readable("aperto [[ma non chiuso"), "aperto [[ma non chiuso");
    }

    /// Le parole attorno a una menzione sono la sua riga, e la parola resta
    /// vicina all'inizio: il pannello taglia in fondo.
    #[test]
    fn a_mention_context_is_its_line_as_prose() {
        let context = |source: &str, name: &str| {
            let start = source.find(name).expect("la menzione");
            mention_context(source, start, start + name.len())
        };
        assert_eq!(
            context(
                "---\nstato: vivo\n---\n# Uno\n\nVedi [[a/Alfa|lei]] e Beta qui.\nDopo\n",
                "Beta"
            ),
            "Vedi lei e Beta qui."
        );
        assert_eq!(context("Beta", "Beta"), "Beta");
        assert_eq!(context("Beta\r\nDopo\r\n", "Beta"), "Beta");
        let long = format!("{}Beta{}", "prima però ".repeat(9), " dopo più".repeat(30));
        let read = context(&long, "Beta");
        assert!(
            read.starts_with("…prima però prima però Beta dopo più"),
            "{read}"
        );
        assert!(read.ends_with('…') && read.chars().count() < 115, "{read}");
        let glued = format!("{}Beta", "è".repeat(60));
        assert_eq!(context(&glued, "Beta"), format!("…{}Beta", "è".repeat(24)));
    }
}
