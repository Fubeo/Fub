//! Le parole dei testi che nel corpo espanso sono contorni.
//!
//! Il corpo disegna un testo coi contorni delle lettere, perché si veda uguale dappertutto anche
//! senza il carattere; le parole stanno nella ricetta, che un altro programma non legge. Qui vanno
//! anche nel `<title>` del contorno, che per SVG è il nome di un elemento: lo legge uno screen
//! reader e lo trova una ricerca. Se chi disegna gli ha già dato un titolo, le parole vanno nel
//! `<desc>`; se ci sono tutti e due non si tocca niente.
//!
//! Un titolo uguale alle parole di prima è di Fub, e a ogni riscrittura segue il testo.

use crate::espansa::Pezzo;
use std::borrow::Cow;
use vectorcraft_doc::{Node, NodeKind};

/// Le parole di `n`, su una riga e senza i caratteri che l'XML non ammette. `None` se non è un
/// testo o se non si legge niente.
fn parole(n: &Node) -> Option<String> {
    let NodeKind::Text(testo) = &n.kind else {
        return None;
    };
    let ammesso = |c: &char| !c.is_control() && !matches!(c, '\u{fffe}' | '\u{ffff}');
    let tutte = testo.plain_text();
    let parole: Vec<String> = tutte
        .split_whitespace()
        .map(|p| p.chars().filter(ammesso).collect::<String>())
        .filter(|p| !p.is_empty())
        .collect();
    (!parole.is_empty()).then(|| parole.join(" "))
}

/// Il pezzo di `n` nel corpo, coi titoli completati dalle sue parole; `pezzo` com'è se `n` non è
/// un testo.
pub(crate) fn con_le_parole<'a>(n: &Node, pezzo: Option<&'a Pezzo>) -> Option<Cow<'a, Pezzo>> {
    let Some(parole) = parole(n) else {
        return pezzo.map(Cow::Borrowed);
    };
    let mut suo = pezzo.cloned().unwrap_or_default();
    let ha = |tag: &str| suo.titoli.contains(&format!("</{tag}>"));
    match (ha("title"), ha("desc")) {
        (false, _) => suo.titoli.insert_str(0, &scritto("title", &parole)),
        (true, false) => suo.titoli.push_str(&scritto("desc", &parole)),
        (true, true) => {}
    }
    Some(Cow::Owned(suo))
}

/// `titoli`, com'erano scritti nel file, senza quello con le parole che `prima` aveva.
pub(crate) fn senza_parole(prima: &Node, titoli: &str) -> String {
    let Some(parole) = parole(prima) else {
        return titoli.to_string();
    };
    ["title", "desc"].iter().fold(titoli.to_string(), |t, tag| {
        t.replacen(&scritto(tag, &parole), "", 1)
    })
}

fn scritto(tag: &str, parole: &str) -> String {
    format!("<{tag}>{}</{tag}>", vectorcraft_svg::xml_escape(parole))
}
