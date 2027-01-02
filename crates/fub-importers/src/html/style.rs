//! Ciò che la pagina dice con attributi e classi, e non col nome del tag:
//! enfasi per stile, linguaggio del codice, formule (gemella delle funzioni
//! omonime in `apps/clipper/src/convert.js`).

use std::collections::HashMap;

use super::tokens::{attr, parse_attrs, tag_name, Token};
use super::{decode_entities, MAX_SPAN};

/// I segni di enfasi, nell'ordine dei bit di [`emphasis`].
pub(super) const MARKERS: [&str; 4] = ["**", "_", "~~", "=="];

/// I tag che possono portare enfasi.
const STYLED: [&str; 10] = [
    "b", "strong", "i", "em", "s", "strike", "del", "mark", "span", "font",
];

pub(super) fn styled_index(name: &str) -> Option<usize> {
    STYLED.iter().position(|&tag| tag == name)
}

type Attrs = [(String, String)];

/// I segni che un elemento apre: quelli del suo tag e quelli del suo stile. Un
/// `<b>` che lo stile riporta al peso normale, come l'involucro di Google
/// Documenti, non è grassetto.
pub(super) fn emphasis(slot: usize, attrs: &Attrs) -> [bool; 4] {
    let mut on = [
        slot < 2,
        (2..4).contains(&slot),
        (4..7).contains(&slot),
        slot == 7,
    ];
    for rule in attr(attrs, "style").unwrap_or("").split(';') {
        let Some((name, value)) = rule.split_once(':') else {
            continue;
        };
        let value = value.trim();
        match name.trim() {
            "font-weight" => match (value, value.parse::<u32>()) {
                ("bold" | "bolder", _) => on[0] = true,
                ("normal" | "lighter", _) => on[0] = false,
                (_, Ok(weight)) => on[0] = weight >= 600,
                _ => {}
            },
            "font-style" => match value {
                "italic" | "oblique" => on[1] = true,
                "normal" => on[1] = false,
                _ => {}
            },
            "text-decoration" | "text-decoration-line" if value.contains("line-through") => {
                on[2] = true;
            }
            _ => {}
        }
    }
    on
}

pub(super) fn has_class(attrs: &Attrs, wanted: &str) -> bool {
    attr(attrs, "class")
        .unwrap_or("")
        .split_ascii_whitespace()
        .any(|class| class == wanted)
}

/// Il linguaggio di un blocco di codice, dalla classe `language-…` o `lang-…`.
pub(super) fn code_language(attrs: &Attrs) -> Option<String> {
    attr(attrs, "class")?
        .split_ascii_whitespace()
        .filter_map(|class| {
            class
                .strip_prefix("language-")
                .or_else(|| class.strip_prefix("lang-"))
        })
        .find(|name| {
            (1..=32).contains(&name.len())
                && *name != "none"
                && name
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"+#_.-".contains(&b))
        })
        .map(str::to_string)
}

/// Quante colonne o righe occupa una cella: almeno una.
pub(super) fn span(attrs: &Attrs, name: &str) -> usize {
    attr(attrs, name)
        .and_then(|value| value.trim().parse::<usize>().ok())
        .map_or(1, |span| span.clamp(1, MAX_SPAN))
}

/// Dove finiscono le formule e i loro disegni di KaTeX, dal posto del tag che
/// li apre: in un solo passaggio, qualunque sia l'annidamento.
pub(super) fn formula_ends(tokens: &[Token]) -> HashMap<usize, usize> {
    let mut ends = HashMap::new();
    let mut open: [Vec<usize>; 2] = Default::default();
    for (at, token) in tokens.iter().enumerate() {
        let Token::Tag(tag) = *token else { continue };
        let slot = match tag_name(tag).as_str() {
            "math" => 0,
            "span" => 1,
            _ => continue,
        };
        if !tag.starts_with("</") {
            open[slot].push(at);
        } else if let Some(start) = open[slot].pop() {
            let drawn = matches!(tokens[start], Token::Tag(tag) if tag.contains("katex-html"));
            if slot == 0 || drawn {
                ends.insert(start, at);
            }
        }
    }
    ends
}

/// Una formula come la scrive Fub, dal TeX che la pagina tiene accanto al
/// disegno: l'annotazione di KaTeX o l'`alttext` di Wikipedia e arXiv.
pub(super) fn formula(math: &[Token], attrs: &Attrs) -> Option<String> {
    let noted = math.windows(2).find_map(|pair| match *pair {
        [Token::Tag(tag), Token::Text(tex)] if tag_name(tag) == "annotation" => {
            attr(&parse_attrs(tag), "encoding")
                .is_some_and(|encoding| encoding.contains("tex"))
                .then_some(tex)
        }
        _ => None,
    });
    let tex = decode_entities(noted.or_else(|| attr(attrs, "alttext"))?);
    let tex = tex.split_whitespace().collect::<Vec<_>>().join(" ");
    if tex.is_empty() || tex.contains('$') {
        return None;
    }
    let fence = if attr(attrs, "display") == Some("block") {
        "$$"
    } else {
        "$"
    };
    Some(format!("{fence}{tex}{fence}"))
}

/// Un apice o un pedice di un pezzo solo, come `m²`: `^2^` e `~2~`. Uno più
/// ricco, come il rimando di un'enciclopedia, resta il suo contenuto.
pub(super) fn raised(tokens: &[Token], at: usize, name: &str) -> Option<String> {
    let [Token::Text(text), Token::Tag(end)] = *tokens.get(at + 1..at + 3)? else {
        return None;
    };
    let text = decode_entities(text);
    let plain = (1..=16).contains(&text.len())
        && text
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"+-".contains(&b));
    let mark = if name == "sup" { '^' } else { '~' };
    (plain && end.starts_with("</") && tag_name(end) == name).then(|| format!("{mark}{text}{mark}"))
}

/// Dentro una parola `_` non apre né chiude un corsivo: resterebbe scritto
/// nella nota. Lì diventa `*`. Un `_` del testo ha già la sua barra, quindi un
/// pezzo `_` è sempre un segno. Gemella di `italicMarks` in
/// `apps/clipper/src/emphasis.js`.
pub(super) fn italic_marks(out: &mut [String]) {
    let mut open = [false; 4];
    let mut start = 0usize;
    let mut closed = None;
    let mut in_word = false;
    let mut after_word = false;
    for i in 0..out.len() {
        let Some(slot) = MARKERS.iter().position(|m| out[i] == *m) else {
            let (Some(first), Some(last)) = (out[i].chars().next(), out[i].chars().next_back())
            else {
                continue;
            };
            if let Some(end) = closed.take().filter(|_| first.is_alphanumeric()) {
                out[start] = "*".to_string();
                out[end] = "*".to_string();
            }
            after_word = last.is_alphanumeric();
            continue;
        };
        open[slot] = !open[slot];
        if open[slot] {
            closed = None;
            if slot == 1 {
                start = i;
                in_word = after_word;
            }
        } else {
            if slot == 1 && in_word {
                out[start] = "*".to_string();
                out[i] = "*".to_string();
            } else if slot == 1 {
                closed = Some(i);
            }
            after_word = false;
        }
    }
}
