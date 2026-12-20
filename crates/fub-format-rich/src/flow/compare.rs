//! Il confronto fra due flussi: ciò che la prova a vuoto deve portare
//! ([`carries`]) e ciò che un salvataggio deve tenere ([`keeps`]).

use super::shown::under;
use super::{Key, ObjKind, Token};

/// Le voci di `before` che `after` non ha; le due liste sono ordinate.
fn missing<'a>(before: &'a [String], after: &[String]) -> Vec<&'a str> {
    let mut out = Vec::new();
    let mut j = 0;
    for item in before {
        while j < after.len() && after[j] < *item {
            j += 1;
        }
        if j < after.len() && after[j] == *item {
            j += 1;
        } else {
            out.push(item.as_str());
        }
    }
    out
}

/// Gli indici allineati di due flussi, per chiave.
fn aligned(before: &[Token], after: &[Token]) -> Vec<(usize, usize)> {
    let a: Vec<Key> = before.iter().map(Token::key).collect();
    let b: Vec<Key> = after.iter().map(Token::key).collect();
    crate::diff::common(&a, &b)
}

fn describe_at(tokens: &[Token], at: usize) -> String {
    let start = at.saturating_sub(8);
    let around: String = tokens[start..(at + 8).min(tokens.len())]
        .iter()
        .map(|token| match token {
            Token::Char(c, _) => c.to_string(),
            _ => "·".into(),
        })
        .collect();
    format!("{} at {at} ({around:?})", tokens[at].describe())
}

/// La regola all'apertura, per un blocco: la prova a vuoto `after` porta ogni
/// token di `before` nello stesso ordine e, per ciascuno, ogni sua voce. Il
/// codec può aggiungere, non togliere né spostare.
pub(crate) fn carries(before: &[Token], after: &[Token]) -> Result<(), String> {
    let pairs = aligned(before, after);
    let mut next = 0;
    for (i, j) in pairs {
        if i > next {
            return Err(format!("lost {}", describe_at(before, next)));
        }
        next = i + 1;
        if let (Token::Obj(b, _), Token::Obj(a, _)) = (&before[i], &after[j]) {
            if let Some(item) = missing(&b.items, &a.items).first() {
                return Err(format!("{}: lost {item}", describe_at(before, i)));
            }
        }
        if let (Some(b), Some(a)) = (before[i].sig(), after[j].sig()) {
            if let Some(item) = missing(&b.full, &a.full).first() {
                return Err(format!("{}: lost {item}", describe_at(before, i)));
            }
        }
    }
    if next < before.len() {
        return Err(format!("lost {}", describe_at(before, next)));
    }
    Ok(())
}

/// La regola al salvataggio, sul tratto che l'utente ha toccato: ogni token
/// che resta tiene le voci che la proiezione non porta, e un segno o un campo
/// che restano tengono le loro. Ciò che la proiezione porta (il testo, i
/// segni che restano o spariscono, l'enfasi) lo verifica la rilettura del
/// modello; qui resta soltanto ciò che il modello potrebbe non dire.
pub(crate) fn keeps(before: &[Token], after: &[Token]) -> Result<(), String> {
    for (i, j) in aligned(before, after) {
        // Un segno o un campo non si modifica dalla superficie: resta intero.
        if let (Token::Obj(b, _), Token::Obj(a, _)) = (&before[i], &after[j]) {
            if b.kind != ObjKind::Other {
                if let Some(item) = missing(&b.items, &a.items).first() {
                    return Err(format!("{}: lost {item}", describe_at(before, i)));
                }
            }
        }
        if let (Some(b), Some(a)) = (before[i].sig(), after[j].sig()) {
            if let Some(item) = missing(&b.opaque, &a.opaque)
                .into_iter()
                .find(|item| !under(item, SECTION) && !gone_with_wrapper(item, &a.full))
            {
                return Err(format!("{}: lost {item}", describe_at(before, i)));
            }
        }
    }
    keeps_sections(&sections(before), &sections(after))
}

/// Le proprietà della sezione che un paragrafo chiude.
const SECTION: &str = "w:pPr/w:sectPr";

/// Le voci opache delle sezioni che i paragrafi del tratto chiudono,
/// nell'ordine.
fn sections(tokens: &[Token]) -> Vec<Vec<String>> {
    tokens
        .iter()
        .filter_map(|token| match token {
            Token::Para(sig) if sig.full.iter().any(|item| under(item, SECTION)) => Some(
                sig.opaque
                    .iter()
                    .filter(|item| under(item, SECTION))
                    .cloned()
                    .collect(),
            ),
            _ => None,
        })
        .collect()
}

/// Le sezioni si confrontano fra loro, non fra i paragrafi che le chiudono:
/// un Invio divide il paragrafo e la sezione passa alla seconda metà, mentre
/// l'allineamento può legare il vecchio segno di fine alla prima. Ognuna
/// tiene le sue voci, nell'ordine; quando l'utente ne ha tolte, ogni sezione
/// rimasta è una di quelle di prima. Quante sono, e quali, lo verifica la
/// rilettura del modello.
fn keeps_sections(before: &[Vec<String>], after: &[Vec<String>]) -> Result<(), String> {
    let fewer = after.len() < before.len();
    let (each, among) = if fewer {
        (after, before)
    } else {
        (before, after)
    };
    let mut rest = among.iter();
    for (at, section) in each.iter().enumerate() {
        let kept = |other: &Vec<String>| {
            if fewer {
                missing(other, section).is_empty()
            } else {
                missing(section, other).is_empty()
            }
        };
        if !rest.any(kept) {
            let item = match (before.get(at), after.get(at)) {
                (Some(b), Some(a)) => missing(b, a).first().copied().unwrap_or(SECTION),
                _ => SECTION,
            };
            return Err(format!("section {at}: lost {item}"));
        }
    }
    Ok(())
}

/// Gli involucri che la superficie toglie interi: togliere un link dal testo
/// toglie il suo `w:hyperlink`, e con lui gli attributi che la proiezione non
/// mostra (`w:history`, `w:tooltip`, `w:tgtFrame`, `w:docLocation`). I link
/// non si annidano, così un carattere ne ha al più uno.
const REMOVABLE_WRAPPERS: &[&str] = &["ctx/w:hyperlink"];

/// Se la voce `item` è di un involucro che il carattere, dopo, non ha più:
/// se n'è andata con lui, non persa.
fn gone_with_wrapper(item: &str, after: &[String]) -> bool {
    REMOVABLE_WRAPPERS
        .iter()
        .any(|wrapper| under(item, wrapper) && !after.iter().any(|other| under(other, wrapper)))
}
