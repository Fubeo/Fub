//! L'XML come lo vuole un lettore severo.
//!
//! [`super::xml`] legge i nomi coi prefissi così come sono scritti e i byte
//! come UTF-8, qualunque cosa il file dichiari: gli altri programmi no. Un
//! file che un lettore severo rifiuterebbe non si salva, e uno scritto qui
//! dichiara ogni prefisso che usa.

use std::collections::HashMap;
use std::ops::Range;

use super::xml::{Kind, NodeId, Tree};
use crate::RichError;

/// I prefissi che lo scrittore mette, col loro spazio di nomi.
const PREFISSI: [(&str, &str); 10] = [
    ("office", "urn:oasis:names:tc:opendocument:xmlns:office:1.0"),
    ("style", "urn:oasis:names:tc:opendocument:xmlns:style:1.0"),
    ("text", "urn:oasis:names:tc:opendocument:xmlns:text:1.0"),
    ("table", "urn:oasis:names:tc:opendocument:xmlns:table:1.0"),
    ("draw", "urn:oasis:names:tc:opendocument:xmlns:drawing:1.0"),
    (
        "fo",
        "urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0",
    ),
    (
        "svg",
        "urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0",
    ),
    (
        "number",
        "urn:oasis:names:tc:opendocument:xmlns:datastyle:1.0",
    ),
    ("xlink", "http://www.w3.org/1999/xlink"),
    (
        "loext",
        "urn:org:documentfoundation:names:experimental:office:xmlns:loext:1.0",
    ),
];

fn errore(perche: String) -> RichError {
    RichError::Codec(format!("xml: {perche}"))
}

/// Le dichiarazioni che mancano alla radice per i prefissi di ciò che si
/// scrive: aggiungerle non cambia il senso di niente, perché la radice non le
/// aveva. Un prefisso che il file usa per altro è un errore.
pub(crate) fn dichiarazioni(
    tree: &Tree,
    scritti: &[(Range<usize>, String)],
) -> Result<Option<(Range<usize>, String)>, RichError> {
    let radice = tree.element(tree.root).expect("an element");
    let mut mancano = String::new();
    for (prefisso, uri) in PREFISSI {
        let forme = [
            format!("<{prefisso}:"),
            format!(" {prefisso}:"),
            format!("</{prefisso}:"),
        ];
        let usato = (scritti.iter()).any(|(_, xml)| forme.iter().any(|f| xml.contains(f)));
        if !usato {
            continue;
        }
        match radice.attr(&format!("xmlns:{prefisso}")) {
            Some(suo) if suo == uri => {}
            Some(_) => {
                return Err(errore(format!(
                    "the prefix {prefisso} means something else"
                )))
            }
            None => mancano.push_str(&format!(" xmlns:{prefisso}=\"{uri}\"")),
        }
    }
    let at = radice.open.start + 1 + radice.name.len();
    Ok((!mancano.is_empty()).then_some((at..at, mancano)))
}

/// Ciò che un lettore severo rifiuta e [`Tree::parse`] no: un prefisso senza
/// dichiarazione, un carattere che l'XML non ha, un `<` in un attributo, altro
/// fuori dalla radice.
pub(crate) fn controlla(tree: &Tree) -> Result<(), RichError> {
    let mut ambiti: Vec<HashMap<&str, &str>> = vec![HashMap::new()];
    // L'ambito di ogni nodo: chi non dichiara niente ha quello del genitore.
    let mut di: Vec<usize> = Vec::with_capacity(tree.nodes.len());
    for (id, nodo) in tree.nodes.iter().enumerate() {
        let sopra = nodo.parent.map_or(0, |p: NodeId| di[p]);
        di.push(sopra);
        let e = match &nodo.kind {
            Kind::Text(testo) => {
                if nodo.parent.is_none() && !testo.trim_matches('\u{feff}').trim().is_empty() {
                    return Err(errore("text outside the root".into()));
                }
                ammessi(testo)?;
                continue;
            }
            Kind::Element(e) => e,
        };
        if nodo.parent.is_none() && id != tree.root {
            return Err(errore("two roots".into()));
        }
        if tree.source[e.open.start + 1..e.open.end].contains(&b'<') {
            return Err(errore(format!("a bare < in {}", e.name)));
        }
        let suoi: Vec<_> = (e.attrs.iter())
            .filter_map(|(k, v)| Some((k.strip_prefix("xmlns:")?, v.as_str())))
            .collect();
        if !suoi.is_empty() {
            let mut ambito = ambiti[sopra].clone();
            ambito.extend(suoi);
            ambiti.push(ambito);
            di[id] = ambiti.len() - 1;
        }
        let ambito = &ambiti[di[id]];
        for nome in std::iter::once(&e.name).chain(e.attrs.iter().map(|(k, _)| k)) {
            if let Some((prefisso, _)) = nome.split_once(':') {
                if !matches!(prefisso, "xml" | "xmlns") && !ambito.contains_key(prefisso) {
                    return Err(errore(format!("unbound prefix in {nome}")));
                }
            }
        }
        for (_, valore) in &e.attrs {
            ammessi(valore)?;
        }
    }
    Ok(())
}

fn ammessi(testo: &str) -> Result<(), RichError> {
    let fuori = |c: char| {
        (c < ' ' && !matches!(c, '\t' | '\n' | '\r')) || matches!(c, '\u{fffe}' | '\u{ffff}')
    };
    match testo.chars().find(|c| fuori(*c)) {
        Some(c) => Err(errore(format!("character U+{:04X}", c as u32))),
        None => Ok(()),
    }
}

/// Le sezioni collegate a un altro file: LibreOffice ne rifà il contenuto da
/// lì, e ciò che ci si scrive va perso.
pub(crate) fn collegate(tree: &Tree) -> Vec<Range<usize>> {
    tree.nodes
        .iter()
        .enumerate()
        .filter(|(id, _)| {
            tree.name(*id) == "text:section"
                && (tree.child(*id, "text:section-source").is_some()
                    || tree.child(*id, "office:dde-source").is_some())
        })
        .map(|(_, nodo)| nodo.span.clone())
        .collect()
}

/// Quanti controlli contenuto ha il documento: di più dopo una scrittura vuol
/// dire che uno è diventato due, con lo stesso identificatore.
pub(crate) fn controlli(tree: &Tree) -> usize {
    (0..tree.nodes.len())
        .filter(|&id| tree.name(id) == "loext:content-control")
        .count()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tree(xml: &str) -> Tree {
        Tree::parse(xml.as_bytes().to_vec()).unwrap()
    }

    #[test]
    fn un_lettore_severo_vuole_prefissi_caratteri_e_una_radice() {
        for buono in [
            "<a/>",
            "<?xml version=\"1.0\"?>\n<a xmlns:x=\"u\" x:b=\"1\"><x:c xml:id=\"i\"/></a>\n",
            "<a><b xmlns:x=\"u\"><x:c/></b></a>",
        ] {
            assert_eq!(controlla(&tree(buono)), Ok(()), "{buono}");
        }
        for cattivo in [
            "<x:a/>",
            "<a x:b=\"1\"/>",
            "<a><b xmlns:x=\"u\"/><x:c/></a>",
            "<a>&#1;</a>",
            "<a b=\"&#2;\"/>",
            "<a b=\"<\"/>",
            "<a/><b/>",
            "<a/>testo",
        ] {
            // Alcuni li rifiuta già il lettore.
            if let Ok(letto) = Tree::parse(cattivo.as_bytes().to_vec()) {
                assert!(controlla(&letto).is_err(), "{cattivo}");
            }
        }
    }

    #[test]
    fn si_dichiara_soltanto_ciò_che_manca() {
        let scritti = [(9..9, "<style:style fo:color=\"#000000\"/>".to_string())];
        let vuoto = tree("<office:x/>");
        let (dove, testo) = dichiarazioni(&vuoto, &scritti).unwrap().unwrap();
        assert_eq!(dove, 9..9);
        assert!(testo.contains("xmlns:style=") && testo.contains("xmlns:fo="));
        assert!(!testo.contains("xlink"));
        let altro = tree("<office:x xmlns:fo=\"altro\"/>");
        assert!(dichiarazioni(&altro, &scritti).is_err());
    }
}
