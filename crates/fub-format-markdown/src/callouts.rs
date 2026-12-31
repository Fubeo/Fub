//! I riquadri che il modello non porta come tali.
//!
//! Il parser riconosce i cinque tipi di GitHub e ne fa un `custom_kind`
//! `callout`. Gli altri (`[!info]`, `[!example]`, le colonne) restano una
//! citazione che comincia con `[!tipo]`: così la nota si riscrive com'era, col
//! titolo e i suoi link. Chi la mostra li legge qui, con la regola della
//! Lettura (`callout-head.ts`): il segno del ripiegabile vale solo attaccato
//! alla quadra.

use fub_abi::model::{Block, Inline};

/// Un riquadro ripiegabile: `[!tipo]+` è aperto, `[!tipo]-` è chiuso.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Fold {
    Open,
    Closed,
}

impl Fold {
    /// Il segno in testa a ciò che segue la quadra.
    fn of(after: &str) -> Option<Self> {
        match after.as_bytes().first() {
            Some(b'+') => Some(Self::Open),
            Some(b'-') => Some(Self::Closed),
            _ => None,
        }
    }

    pub(crate) fn sign(self) -> &'static str {
        match self {
            Self::Open => "+",
            Self::Closed => "-",
        }
    }
}

/// La testa di un riquadro scritto come citazione.
#[derive(Debug, Clone, PartialEq)]
pub struct Callout {
    /// Il tipo, minuscolo.
    pub kind: String,
    pub fold: Option<Fold>,
    /// Il titolo, vuoto se non c'è.
    pub title: Vec<Inline>,
    /// Ciò che sta sotto il titolo.
    pub body: Vec<Block>,
}

/// Il riquadro che la citazione `blocks` scrive, se ne scrive uno.
pub fn quoted(blocks: &[Block]) -> Option<Callout> {
    let (first, others) = blocks.split_first()?;
    let Block::Paragraph {
        inlines,
        anchor,
        span,
    } = first
    else {
        return None;
    };
    // Il testo può essere spezzato in più nodi: la testa è quella di tutti.
    let texts = inlines
        .iter()
        .take_while(|inline| matches!(inline, Inline::Text(_)))
        .count();
    let lead: String = inlines[..texts]
        .iter()
        .filter_map(|inline| match inline {
            Inline::Text(text) => Some(text.as_str()),
            _ => None,
        })
        .collect();
    let (kind, after) = lead.trim_start().strip_prefix("[!")?.split_once(']')?;
    if kind.trim().is_empty() {
        return None;
    }
    let fold = Fold::of(after);
    let after = if fold.is_some() { &after[1..] } else { after };
    let after = after.trim_start();

    let mut rest = &inlines[texts..];
    let mut title = Vec::new();
    if !after.is_empty() {
        title.push(Inline::Text(after.to_owned()));
    }
    let line = rest
        .iter()
        .position(|inline| matches!(inline, Inline::SoftBreak | Inline::HardBreak));
    title.extend_from_slice(&rest[..line.unwrap_or(rest.len())]);
    rest = line.map_or(&[], |line| &rest[line + 1..]);

    let mut body = Vec::with_capacity(blocks.len());
    if !rest.is_empty() {
        body.push(Block::Paragraph {
            inlines: rest.to_vec(),
            anchor: anchor.clone(),
            span: *span,
        });
    }
    body.extend_from_slice(others);
    Some(Callout {
        kind: kind.trim().to_lowercase(),
        fold,
        title,
        body,
    })
}

/// Le colonne: un `[!columns]` con soltanto da due a quattro `[!column]`
/// dentro. Di ognuna, ciò che contiene.
pub fn columns(blocks: &[Block]) -> Option<Vec<Vec<Block>>> {
    // Prima il conto, che non copia niente.
    if !(3..=5).contains(&blocks.len()) {
        return None;
    }
    let head = quoted(&blocks[..1])?;
    if head.kind != "columns" || !head.body.is_empty() {
        return None;
    }
    blocks[1..]
        .iter()
        .map(|block| match block {
            Block::Quote { blocks, .. } => quoted(blocks)
                .filter(|column| column.kind == "column")
                .map(|column| column.body),
            _ => None,
        })
        .collect()
}

/// Il ripiegabile e il titolo di un riquadro che il parser ha riconosciuto: il
/// segno sta in `fold`, e il titolo scritto lo porta ancora in testa.
pub fn known(attrs: &serde_json::Value) -> (Option<Fold>, &str) {
    let field = |key: &str| attrs.get(key).and_then(|value| value.as_str());
    let title = field("title").unwrap_or_default().trim();
    match field("fold").and_then(Fold::of) {
        Some(fold) => (
            Some(fold),
            title
                .strip_prefix(fold.sign())
                .unwrap_or(title)
                .trim_start(),
        ),
        None => (None, title),
    }
}

/// Il nome che un riquadro senza titolo mostra: il suo tipo, con la maiuscola.
pub fn default_title(kind: &str) -> String {
    let mut letters = kind.chars();
    match letters.next() {
        Some(first) => first.to_uppercase().chain(letters).collect(),
        None => String::new(),
    }
}

/// Il segno del ripiegabile di un riquadro com'è scritto nella sorgente.
pub(crate) fn written_fold(line: &str) -> Option<Fold> {
    let (_, after) = line.split_once("[!")?;
    Fold::of(after.split_once(']')?.1)
}

#[cfg(test)]
mod tests {
    use super::*;
    use fub_abi::model::Span;

    fn text(text: &str) -> Inline {
        Inline::Text(text.to_owned())
    }

    fn paragraph(inlines: Vec<Inline>) -> Block {
        Block::Paragraph {
            inlines,
            anchor: None,
            span: Span::new(0, 0),
        }
    }

    fn quote(blocks: Vec<Block>) -> Block {
        Block::Quote {
            blocks,
            anchor: None,
            span: Span::new(0, 0),
        }
    }

    #[test]
    fn the_sign_counts_only_beside_the_bracket() {
        let of = |line: &str| {
            let callout = quoted(&[paragraph(vec![text(line)])]).unwrap();
            (callout.kind, callout.fold, callout.title)
        };
        assert_eq!(
            of("[!Info]- Chiuso"),
            ("info".into(), Some(Fold::Closed), vec![text("Chiuso")])
        );
        assert_eq!(of("[!info]+"), ("info".into(), Some(Fold::Open), vec![]));
        assert_eq!(
            of("[!info] - trattino"),
            ("info".into(), None, vec![text("- trattino")])
        );
    }

    #[test]
    fn the_title_keeps_its_inlines_and_the_rest_is_the_body() {
        let strong = Inline::Strong(vec![text("forte")]);
        let callout = quoted(&[
            paragraph(vec![
                text("[!info] Un "),
                strong.clone(),
                Inline::SoftBreak,
                text("corpo"),
            ]),
            paragraph(vec![text("altro")]),
        ])
        .unwrap();
        assert_eq!(callout.title, [text("Un "), strong]);
        assert_eq!(
            callout.body,
            [
                paragraph(vec![text("corpo")]),
                paragraph(vec![text("altro")])
            ]
        );
    }

    #[test]
    fn a_quote_that_only_mentions_a_mark_stays_a_quote() {
        for line in ["parole [!info]", "[!]", "[! ] x", "[info] x", "[!info"] {
            assert_eq!(quoted(&[paragraph(vec![text(line)])]), None, "{line}");
        }
        assert_eq!(quoted(&[]), None);
    }

    #[test]
    fn columns_are_from_two_to_four_and_nothing_else() {
        let head = || paragraph(vec![text("[!columns]")]);
        let column = |body: &str| {
            quote(vec![paragraph(vec![
                text("[!column]"),
                Inline::SoftBreak,
                text(body),
            ])])
        };
        assert_eq!(
            columns(&[head(), column("uno"), column("due")]),
            Some(vec![
                vec![paragraph(vec![text("uno")])],
                vec![paragraph(vec![text("due")])]
            ])
        );
        assert_eq!(columns(&[head(), column("uno")]), None);
        assert_eq!(
            columns(&[head(), column("uno"), paragraph(vec![text("x")])]),
            None
        );
        let five = vec![column("x"); 5];
        assert_eq!(columns(&[vec![head()], five].concat()), None);
    }
}
