//! Gli oggetti del file che hanno un filtro, o lo hanno dentro, com'è scritto.
//! Il motore ne tiene una traduzione che non sempre è uguale (colori lineari,
//! zona del filtro, sfocature storte) o non ce l'ha: la copia di uno di loro
//! riparte da qui (`differenza_com_e_scritta.rs`).

use std::collections::{HashMap, HashSet};
use std::ops::Range;

use fub_scene::{Item, Role};
use vectorcraft_doc::{Document, Node};

use crate::apertura::{attributi, valore, Attributo};
use crate::espansa::fine_del_tag;
use crate::mappa::{Mappa, Pittura};

/// Le proprietà di uno `style` che non passano ai figli.
const NON_EREDITATE: [&str; 9] = [
    "clip-path",
    "display",
    "enable-background",
    "filter",
    "isolation",
    "mask",
    "mix-blend-mode",
    "opacity",
    "overflow",
];

/// Un elemento dentro un testo SVG: gli indici fra i figli elemento dalla
/// radice del testo, e dove sta.
#[derive(Debug, PartialEq)]
pub(crate) struct Scritto {
    pub percorso: Vec<usize>,
    pub tratto: Range<usize>,
}

/// Gli elementi di `testo`, ognuno prima dei suoi figli; `None` se non si
/// chiude.
pub(crate) fn elementi(testo: &str) -> Option<Vec<Scritto>> {
    let mut fuori: Vec<Scritto> = Vec::new();
    // Gli elementi aperti, con quanti figli hanno già.
    let mut aperti: Vec<(usize, usize)> = Vec::new();
    let mut i = 0;
    while let Some(salto) = testo[i..].find('<') {
        i += salto;
        let resto = &testo[i..];
        if resto.starts_with("<!--") {
            i += resto.find("-->")? + 3;
        } else if resto.starts_with("<![CDATA[") {
            i += resto.find("]]>")? + 3;
        } else if resto.starts_with("<?") {
            i += resto.find("?>")? + 2;
        } else if resto.starts_with("<!") {
            let fine = resto.find('>')?;
            i += match resto.find('[').filter(|q| *q < fine) {
                Some(_) => resto.find("]>")? + 2,
                None => fine + 1,
            };
        } else if resto.starts_with("</") {
            i = fine_del_tag(testo, i)?;
            fuori[aperti.pop()?.0].tratto.end = i;
        } else {
            let fine = fine_del_tag(testo, i)?;
            let percorso = match aperti.last_mut() {
                Some((sopra, figli)) => {
                    let mut percorso = fuori[*sopra].percorso.clone();
                    percorso.push(*figli);
                    *figli += 1;
                    percorso
                }
                None => Vec::new(),
            };
            if !testo[..fine].ends_with("/>") {
                aperti.push((fuori.len(), 0));
            }
            fuori.push(Scritto {
                percorso,
                tratto: i..fine,
            });
            i = fine;
        }
    }
    aperti.is_empty().then_some(fuori)
}

/// Un oggetto con un filtro, suo o di ciò che ha dentro.
#[derive(Clone, Debug)]
struct ColFiltro {
    /// Dove sta in [`Filtrati::testo`].
    tratto: Range<usize>,
    /// Quanti filtri ha, lui compreso.
    filtri: usize,
}

/// Gli oggetti col filtro di un disegno, senza i livelli, le risorse e i corpi
/// espansi, che si rifanno dalla ricetta.
#[derive(Clone, Debug, Default)]
pub(crate) struct Filtrati {
    /// Gli oggetti più in alto, uno dopo l'altro, com'erano scritti.
    testo: String,
    /// Per percorso, anche quelli dentro un altro.
    oggetti: HashMap<Vec<usize>, ColFiltro>,
    /// I contenitori che passano ai figli più della pittura: il carattere,
    /// una classe, uno `style`.
    stili: HashSet<Vec<usize>>,
}

impl Filtrati {
    /// Quelli di `testo`; `coperti` sono gli oggetti con la ricetta.
    pub(crate) fn leggi(testo: &str, items: &[Item], coperti: &[&[usize]]) -> Filtrati {
        let mut fuori = Filtrati::default();
        // La lettura intera costa: si fa solo se un filtro è applicato.
        let applicato = testo.match_indices("filter").any(|(i, nome)| {
            let dopo = testo[i + nome.len()..].trim_start();
            dopo.starts_with(['=', ':'])
        });
        let Some(scritti) = applicato.then(|| elementi(testo)).flatten() else {
            return fuori;
        };
        let livelli: HashSet<&[usize]> = items
            .iter()
            .filter_map(|i| match i {
                Item::Element(e) if e.role == Role::Layer => Some(e.path.as_slice()),
                _ => None,
            })
            .collect();
        let mut tratti: HashMap<&[usize], Range<usize>> = HashMap::new();
        let mut via: Vec<&[usize]> = coperti.to_vec();
        for s in &scritti {
            let p = s.percorso.as_slice();
            tratti.insert(p, s.tratto.clone());
            let Some((dopo_il_nome, attr)) = attributi(testo, s.tratto.start) else {
                continue;
            };
            let tag = &testo[s.tratto.start + 1..dopo_il_nome];
            if tag == "defs" {
                via.push(p);
            }
            if matches!(tag, "g" | "a") && passa_uno_stile(attr.clone()) {
                fuori.stili.insert(p.to_vec());
            }
            if p.is_empty()
                || livelli.contains(p)
                || !ha_un_filtro(&attr)
                || via.iter().any(|v| p.starts_with(v))
            {
                continue;
            }
            // Lui e i gruppi attorno, fino al livello.
            for n in (1..=p.len()).rev() {
                if livelli.contains(&p[..n]) {
                    break;
                }
                let o = fuori.oggetti.entry(p[..n].to_vec()).or_insert(ColFiltro {
                    tratto: 0..0,
                    filtri: 0,
                });
                o.filtri += 1;
            }
        }
        // I più in alto si tengono interi, gli altri sono un loro pezzo.
        let mut percorsi: Vec<Vec<usize>> = fuori.oggetti.keys().cloned().collect();
        percorsi.sort();
        let mut alto: Option<(Vec<usize>, usize, usize)> = None;
        for p in percorsi {
            let Some(t) = tratti.get(p.as_slice()).cloned() else {
                continue;
            };
            let (da, qui) = match &alto {
                Some((sopra, da, qui)) if p.starts_with(sopra) => (*da, *qui),
                _ => {
                    let qui = fuori.testo.len();
                    fuori.testo.push_str(&testo[t.clone()]);
                    alto = Some((p.clone(), t.start, qui));
                    (t.start, qui)
                }
            };
            if let Some(o) = fuori.oggetti.get_mut(&p) {
                o.tratto = t.start - da + qui..t.end - da + qui;
            }
        }
        fuori
    }

    pub(crate) fn nessuno(&self) -> bool {
        self.oggetti.is_empty()
    }

    /// Gli oggetti più in alto, come sono scritti, uno dopo l'altro.
    pub(crate) fn testo(&self) -> &str {
        &self.testo
    }

    /// L'oggetto `percorso` com'è scritto, se ha un filtro o lo ha dentro.
    pub(crate) fn com_e_scritto(&self, percorso: &[usize]) -> Option<&str> {
        self.testo.get(self.oggetti.get(percorso)?.tratto.clone())
    }

    /// Il contenitore più vicino, da `percorso` in su, che passa ai figli uno
    /// stile o il carattere.
    pub(crate) fn stile_da(&self, percorso: &[usize]) -> Option<&[usize]> {
        (1..=percorso.len())
            .rev()
            .find_map(|n| self.stili.get(&percorso[..n]))
            .map(Vec::as_slice)
    }

    /// Vero se il motore non ha letto tutti i filtri dell'oggetto `percorso`,
    /// che tiene come `nodo`: senza il file la sua copia li perderebbe.
    pub(crate) fn ne_perde(&self, percorso: &[usize], nodo: &Node, mappa: &Mappa) -> bool {
        self.oggetti
            .get(percorso)
            .is_some_and(|o| effetti_in(nodo, mappa) < o.filtri)
    }

    /// Vero se nel livello `percorso` un oggetto senza id ha un filtro che il
    /// motore non ha letto: la copia del livello non saprebbe dove riprenderlo.
    pub(crate) fn ne_perde_senza_id(
        &self,
        percorso: &[usize],
        livello: &Node,
        mappa: &Mappa,
    ) -> bool {
        let senza_id = |p: &[usize]| {
            let attr = self.com_e_scritto(p).and_then(|t| attributi(t, 0));
            attr.is_some_and(|(_, attr)| valore(&attr, "id").is_none())
        };
        let scritti: usize = self
            .oggetti
            .iter()
            .filter(|(p, _)| p.len() == percorso.len() + 1 && p.starts_with(percorso))
            .filter(|(p, _)| senza_id(p))
            .map(|(_, o)| o.filtri)
            .sum();
        let figli = livello.children().into_iter().flatten();
        let letti: usize = figli
            .filter(|n| mappa.del_nodo(n.id).is_none() && mappa.dall_estraneo(n.id).is_none())
            .map(|n| effetti_in(n, mappa))
            .sum();
        letti < scritti
    }
}

/// Vero se l'oggetto `id` del file ha dentro un filtro che il motore non legge.
pub(crate) fn perde_un_filtro(mappa: &Mappa, documento: &Document, id: &str) -> bool {
    let e = mappa.dell_id(id).and_then(|i| mappa.elemento(i));
    e.and_then(|e| Some((&e.percorso, documento.node(e.nodo?)?)))
        .is_some_and(|(percorso, nodo)| {
            mappa
                .effetti_dei_livelli
                .filtrati
                .ne_perde(percorso, nodo, mappa)
        })
}

/// Quanti oggetti del motore da `n` in giù hanno un effetto, senza quelli che
/// vengono da una ricetta.
fn effetti_in(n: &Node, mappa: &Mappa) -> usize {
    let dalla_ricetta = mappa
        .del_nodo(n.id)
        .and_then(|i| mappa.elemento(i)?.id_del_file())
        .is_some_and(|id| mappa.ricette.applicata(id));
    if dalla_ricetta {
        return 0;
    }
    let figli = n.children().into_iter().flatten();
    usize::from(!n.appearance.effects.is_empty())
        + figli.map(|c| effetti_in(c, mappa)).sum::<usize>()
}

fn ha_un_filtro(attr: &[Attributo]) -> bool {
    let scritto = valore(attr, "filter").map(str::trim);
    scritto.is_some_and(|v| !v.is_empty() && v != "none")
        || valore(attr, "style").is_some_and(|s| crate::perdite::dichiara(s, "filter"))
}

/// Vero se un contenitore con gli attributi `attr` passa ai figli più della
/// pittura. Uno `style` di sole proprietà che non passano, come quello che
/// Inkscape mette sui livelli, non conta.
fn passa_uno_stile(mut attr: Vec<Attributo>) -> bool {
    attr.retain(|a| {
        a.nome != "style"
            || a.valore.split(';').any(|d| {
                let nome = d.split(':').next().unwrap_or_default().trim();
                !nome.is_empty() && !nome.starts_with('-') && !NON_EREDITATE.contains(&nome)
            })
    });
    Pittura::di("g", &attr).cambia_i_testi()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gli_elementi_hanno_il_percorso_e_il_tratto() {
        let testo = "<?xml?><!DOCTYPE svg [<!ENTITY a 'b'>]><svg><!-- <g> --><g a='>'><path/></g><![CDATA[<b>]]><use/></svg>";
        let letti: Vec<_> = elementi(testo)
            .unwrap()
            .into_iter()
            .map(|s| (s.percorso, &testo[s.tratto]))
            .skip(1)
            .collect();
        assert_eq!(
            letti,
            [
                (vec![0], "<g a='>'><path/></g>"),
                (vec![0, 0], "<path/>"),
                (vec![1], "<use/>"),
            ]
        );
        assert_eq!(elementi("<svg><g></svg>"), None);
        assert_eq!(elementi("</svg>"), None);
    }

    #[test]
    fn lo_stile_dei_livelli_di_inkscape_non_passa_ai_figli() {
        let passa = |tag: &str| passa_uno_stile(attributi(tag, 0).unwrap().1);
        assert!(!passa("<g style=\"display:inline;opacity:0.5;\">"));
        assert!(!passa("<g fill=\"red\">"));
        assert!(passa("<g style=\"display:inline;fill:red\">"));
        assert!(passa("<g class=\"a\">"));
        assert!(passa("<g font-size=\"3\">"));
    }
}
