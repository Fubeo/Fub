//! La maschera e il filtro dei livelli del file, com'è scritto: il motore li
//! tiene solo tradotti in una sua maschera o in un suo effetto, e la copia di
//! un livello li vuole come sono (`differenza_effetti.rs`). Con loro le
//! risorse private che usano, da copiare con un id nuovo (formato delle
//! risorse, §7).

use std::collections::HashMap;

use fub_scene::{Item, Role};
use serde_json::{json, Map, Value};

use crate::apertura::{attributi, sciogli, valore};
use crate::espansa::fine_del_tag;
use crate::oggetti_scritti::{elementi as scritti_in, ComeScritti};

/// Gli attributi che applicano una risorsa al livello intero. Il `clip-path`
/// non c'è: il ritaglio è nel motore, e si riscrive con la sua forma.
pub(crate) const EFFETTI: [&str; 2] = ["mask", "filter"];

/// Gli elementi che hanno solo testo.
const DI_TESTO: [&str; 4] = ["title", "desc", "tspan", "textPath"];

/// Quanti elementi uno dentro l'altro ha al più una risorsa che si copia.
const PROFONDITA: usize = 32;

/// La maschera e il filtro di un livello, e la sua `transform`.
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct Effetti {
    /// Il nome e il valore di ogni attributo di [`EFFETTI`] scritto.
    pub scritti: Vec<(&'static str, String)>,
    pub transform: Option<String>,
}

/// Una risorsa del file che se ne va con chi la usa per ultimo.
#[derive(Clone, Debug)]
pub(crate) struct Risorsa {
    /// Vero se è di un oggetto solo, falso se è condivisa.
    pub privata: bool,
    /// Come `elem` di un'operazione; `None` se non si sa dire così.
    pub elem: Option<Value>,
}

/// Gli effetti dei livelli del file.
#[derive(Clone, Debug, Default)]
pub(crate) struct EffettiDeiLivelli {
    /// Per il percorso del livello.
    livelli: HashMap<Vec<usize>, Effetti>,
    /// Le risorse private e condivise che usano, anche attraverso altre.
    risorse: HashMap<String, Risorsa>,
    /// Gli oggetti da copiare com'è scritto: usano le stesse risorse.
    pub(crate) come_scritti: ComeScritti,
}

impl EffettiDeiLivelli {
    /// Quelli di `testo`; `coperti` sono gli oggetti con la ricetta.
    pub(crate) fn leggi(testo: &str, items: &[Item], coperti: &[&[usize]]) -> EffettiDeiLivelli {
        let mut fuori = EffettiDeiLivelli {
            come_scritti: ComeScritti::leggi(testo, items, coperti),
            ..EffettiDeiLivelli::default()
        };
        let elementi = || {
            items.iter().filter_map(|i| match i {
                Item::Element(e) => Some(e),
                _ => None,
            })
        };
        for e in elementi().filter(|e| e.role == Role::Layer) {
            let Some((_, attr)) = attributi(testo, e.span.bytes[0]) else {
                continue;
            };
            let scritti: Vec<_> = EFFETTI
                .into_iter()
                .filter_map(|nome| Some((nome, valore(&attr, nome)?.trim().to_string())))
                .filter(|(_, v)| !v.is_empty() && v != "none")
                .collect();
            if !scritti.is_empty() {
                let transform = valore(&attr, "transform").map(str::to_string);
                fuori
                    .livelli
                    .insert(e.path.clone(), Effetti { scritti, transform });
            }
        }
        if fuori.livelli.is_empty() && fuori.come_scritti.nessuno() {
            return fuori;
        }
        let risorse: HashMap<&str, [usize; 2]> = elementi()
            .filter(|e| e.role == Role::Resource)
            .filter_map(|e| Some((e.id.as_deref()?, e.span.bytes)))
            .collect();
        let mut da_leggere: Vec<String> = fuori
            .livelli
            .values()
            .flat_map(|e| e.scritti.iter().flat_map(|(_, v)| rimandi(v)))
            .collect();
        usate_in(fuori.come_scritti.testo(), &mut da_leggere);
        while let Some(id) = da_leggere.pop() {
            let Some(&[da, a]) = risorse.get(id.as_str()) else {
                continue;
            };
            let attr = attributi(testo, da).map(|x| x.1);
            let privata = match attr.as_deref().and_then(|a| valore(a, "fub:role")) {
                Some("private") => true,
                Some("shared") => false,
                _ => continue,
            };
            if fuori.risorse.contains_key(&id) {
                continue;
            }
            let elem = testo.get(da..a).and_then(in_elem);
            if let Some(elem) = &elem {
                usate(elem, &mut da_leggere);
            }
            fuori.risorse.insert(id, Risorsa { privata, elem });
        }
        fuori
    }

    /// Quelli del livello `percorso`, se ne ha.
    pub(crate) fn del_livello(&self, percorso: &[usize]) -> Option<&Effetti> {
        self.livelli.get(percorso)
    }

    /// La risorsa `id`, se è privata o condivisa.
    pub(crate) fn risorsa(&self, id: &str) -> Option<&Risorsa> {
        self.risorse.get(id)
    }
}

/// I tratti `url(#id)` di un valore, anche fra virgolette: dove comincia e
/// finisce ogni id.
fn tratti(valore: &str) -> Vec<(usize, usize)> {
    let mut fuori = Vec::new();
    for (i, aperta) in valore.match_indices("url(") {
        let da = i + aperta.len();
        let Some(dentro) = valore[da..].split(')').next() else {
            continue;
        };
        let id = dentro.trim().trim_matches(['"', '\'']).trim();
        if let Some(nome) = id.strip_prefix('#').filter(|n| !n.is_empty()) {
            // Il primo cancelletto è quello del rimando: prima ci sono solo
            // spazi e virgolette.
            let inizio = da + dentro.find('#').unwrap_or_default() + 1;
            fuori.push((inizio, inizio + nome.len()));
        }
    }
    fuori
}

fn rimandi(valore: &str) -> Vec<String> {
    tratti(valore)
        .into_iter()
        .map(|(da, a)| valore[da..a].to_string())
        .collect()
}

/// Gli id delle risorse che gli elementi di `testo` usano.
pub(crate) fn usate_in(testo: &str, fuori: &mut Vec<String>) {
    for e in scritti_in(testo).into_iter().flatten() {
        for a in attributi(testo, e.tratto.start)
            .into_iter()
            .flat_map(|x| x.1)
        {
            fuori.extend(rimandi(&a.valore));
            if matches!(a.nome.as_str(), "href" | "xlink:href") {
                fuori.extend(a.valore.strip_prefix('#').map(str::to_string));
            }
        }
    }
}

/// Gli id delle risorse che gli attributi di `elem` e dei suoi figli usano.
pub(crate) fn usate(elem: &Value, fuori: &mut Vec<String>) {
    for (nome, v) in elem["attrs"].as_object().into_iter().flatten() {
        let v = v.as_str().unwrap_or_default();
        fuori.extend(rimandi(v));
        if nome == "href" {
            fuori.extend(v.strip_prefix('#').map(str::to_string));
        }
    }
    for figlio in elem["children"].as_array().into_iter().flatten() {
        usate(figlio, fuori);
    }
}

/// `valore` dell'attributo `nome` coi rimandi cambiati da `nuovo`, che non
/// dice niente per un id che resta.
pub(crate) fn rivolto(nome: &str, valore: &str, nuovo: &dyn Fn(&str) -> Option<String>) -> String {
    if let Some(id) = valore.strip_prefix('#').filter(|_| nome == "href") {
        return nuovo(id).map_or_else(|| valore.to_string(), |id| format!("#{id}"));
    }
    let mut fuori = valore.to_string();
    for (da, a) in tratti(valore).into_iter().rev() {
        if let Some(id) = nuovo(&valore[da..a]) {
            fuori.replace_range(da..a, &id);
        }
    }
    fuori
}

/// La risorsa scritta `scritto` come `elem` di un'operazione. I commenti e
/// gli attributi degli altri programmi non si vedono, e non ci vanno: un
/// prefisso può essere legato solo lì. `None` per ciò che un `elem` non dice.
fn in_elem(scritto: &str) -> Option<Value> {
    let (elem, fine) = elemento(scritto, 0, 0)?;
    scritto[fine..].trim().is_empty().then_some(elem)
}

/// L'elemento che comincia in `da`, e dove finisce.
fn elemento(testo: &str, da: usize, livello: usize) -> Option<(Value, usize)> {
    let mut i = fine_del_tag(testo, da)?;
    let (dopo_il_nome, attr) = attributi(testo, da)?;
    let tag = testo.get(da + 1..dopo_il_nome)?;
    if tag.contains(':') || livello > PROFONDITA {
        return None;
    }
    let mut attrs = Map::new();
    for a in attr {
        let nome = match a.nome.as_str() {
            "xlink:href" => "href",
            n if !n.contains(':') && n != "xmlns" => n,
            n if n.starts_with("fub:") || n.starts_with("xml:") => n,
            _ => continue,
        };
        if nome != a.nome && attrs.contains_key(nome) {
            continue;
        }
        attrs.insert(nome.into(), json!(a.valore));
    }
    let chiuso = testo[..i].ends_with("/>");
    if DI_TESTO.contains(&tag) {
        let mut parole = "";
        if !chiuso {
            parole = testo[i..].split('<').next()?;
            i += parole.len();
            i = chiude(testo, i, tag)?;
        }
        let elem = json!({ "tag": tag, "attrs": attrs, "text": sciogli(parole) });
        return Some((elem, i));
    }
    let mut figli = Vec::new();
    if chiuso {
        let elem = json!({ "tag": tag, "attrs": attrs, "children": figli });
        return Some((elem, i));
    }
    loop {
        i += testo[i..].find('<')?;
        let resto = &testo[i..];
        if resto.starts_with("<!--") {
            i += resto.find("-->")? + 3;
        } else if resto.starts_with("</") {
            i = chiude(testo, i, tag)?;
            break;
        } else if resto.starts_with("<!") || resto.starts_with("<?") {
            return None;
        } else {
            let (figlio, fine) = elemento(testo, i, livello + 1)?;
            figli.push(figlio);
            i = fine;
        }
    }
    Some((json!({ "tag": tag, "attrs": attrs, "children": figli }), i))
}

/// Dove finisce il tag di chiusura di `tag`, che comincia in `i`.
fn chiude(testo: &str, i: usize, tag: &str) -> Option<usize> {
    let resto = testo[i..].strip_prefix("</")?.strip_prefix(tag)?;
    resto
        .trim_start()
        .starts_with('>')
        .then(|| fine_del_tag(testo, i))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn un_rimando_si_cambia_con_o_senza_virgolette() {
        let nuovo = |id: &str| (id == "a").then(|| "b".to_string());
        for (prima, dopo) in [
            ("url(#a)", "url(#b)"),
            ("url( '#a' ) red", "url( '#b' ) red"),
            ("url(\"#a\") url(#c)", "url(\"#b\") url(#c)"),
            ("url(a.svg#a)", "url(a.svg#a)"),
            ("#a", "#a"),
        ] {
            assert_eq!(rivolto("fill", prima, &nuovo), dopo);
        }
        assert_eq!(rivolto("href", "#a", &nuovo), "#b");
    }

    #[test]
    fn una_risorsa_diventa_un_elem() {
        let elem = in_elem(
            "<mask xmlns:x='u' id=\"m\" x:y='1'><!-- <g> --><title>A &amp; b</title><g><use xlink:href='#a'/></g ></mask>",
        );
        assert_eq!(
            elem,
            Some(json!({ "tag": "mask", "attrs": { "id": "m" }, "children": [
                { "tag": "title", "attrs": {}, "text": "A & b" },
                { "tag": "g", "attrs": {}, "children": [
                    { "tag": "use", "attrs": { "href": "#a" }, "children": [] } ] } ] }))
        );
        // Le parti di una riga e un CDATA non si dicono.
        for rotto in [
            "<mask><text><tspan>a<tspan>b</tspan></tspan></text></mask>",
            "<mask><![CDATA[a]]></mask>",
            "<mask><g></mask>",
        ] {
            assert_eq!(in_elem(rotto), None, "{rotto}");
        }
    }
}
