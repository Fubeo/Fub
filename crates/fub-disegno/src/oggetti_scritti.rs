//! Gli oggetti del file da copiare com'è scritto: quelli che hanno, o hanno
//! dentro, qualcosa di cui il motore tiene solo una traduzione, o niente. La
//! copia di uno di loro riparte da qui (`differenza_com_e_scritta.rs`).
//!
//! - Un filtro: i colori lineari, la zona, le sfocature storte non sempre
//!   tornano uguali.
//! - Un'immagine: la ricetta non la porta, e di una del vault il motore non ha
//!   i byte.
//! - Gli attributi [`PERSI`]: il motore ne disegna l'effetto, come le punte di
//!   una linea, ma non li tiene.
//! - Un collegamento: nel motore è un gruppo qualunque, la destinazione sta
//!   solo nel file.

use std::collections::{HashMap, HashSet};
use std::ops::Range;
use std::sync::Arc;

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

/// Gli attributi che mettono le punte a una linea.
const PUNTE: [&str; 4] = ["marker", "marker-start", "marker-mid", "marker-end"];

/// Gli attributi che il motore non tiene, oltre alle punte.
const PERSI: [&str; 2] = ["vector-effect", "shape-rendering"];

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

/// Un oggetto da copiare com'è scritto, per ciò che ha o che ha dentro.
#[derive(Clone, Debug, Default)]
struct Oggetto {
    /// Dove sta in [`ComeScritti::testo`].
    tratto: Range<usize>,
    /// Quanti filtri ha, lui compreso.
    filtri: usize,
    /// Vero se ha un'immagine o un attributo che il motore non tiene.
    altro: bool,
    /// Vero se è un collegamento o ne ha uno dentro.
    collegamento: bool,
}

/// Ciò che un contenitore passa ai figli oltre alla pittura.
#[derive(Clone, Debug)]
pub(crate) struct Stile {
    id: Option<String>,
    attributi: String,
}

impl Stile {
    /// Vero se i figli di `self` e quelli di `altro` prendono lo stesso: due
    /// contenitori diversi no, perché un foglio li può distinguere dall'id.
    pub(crate) fn uguale(&self, altro: &Stile) -> bool {
        let stesso_id = self.id == altro.id || self.id.is_none() || altro.id.is_none();
        stesso_id && self.attributi == altro.attributi
    }
}

/// Gli oggetti di un disegno da copiare com'è scritto, senza i livelli, le
/// risorse e i corpi espansi, che si rifanno dalla ricetta.
#[derive(Clone, Debug, Default)]
pub(crate) struct ComeScritti {
    /// Gli oggetti più in alto, uno dopo l'altro. Con le immagini può essere
    /// grande: i cloni lo dividono.
    testo: Arc<str>,
    /// Per percorso, anche quelli dentro un altro.
    oggetti: HashMap<Vec<usize>, Oggetto>,
    /// I contenitori che passano ai figli più della pittura: il carattere,
    /// una classe, uno `style`.
    stili: HashMap<Vec<usize>, Stile>,
}

impl ComeScritti {
    /// Quelli di `testo`; `coperti` sono gli oggetti con la ricetta.
    pub(crate) fn leggi(testo: &str, items: &[Item], coperti: &[&[usize]]) -> ComeScritti {
        let mut fuori = ComeScritti::default();
        // La lettura intera costa: si fa solo se serve.
        let Some(scritti) = ne_ha(testo).then(|| elementi(testo)).flatten() else {
            return fuori;
        };
        let livelli: HashSet<&[usize]> = items
            .iter()
            .filter_map(|i| match i {
                Item::Element(e) if e.role == Role::Layer => Some(e.path.as_slice()),
                _ => None,
            })
            .collect();
        let collegamenti: HashSet<&[usize]> = items
            .iter()
            .filter_map(|i| match i {
                Item::Element(e) if e.tag == "a" => Some(e.path.as_slice()),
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
                let id = valore(&attr, "id").map(str::to_string);
                let passano = attr.iter().filter(|a| passa_uno_stile(vec![(*a).clone()]));
                let attributi = passano.map(|a| &testo[a.da..a.a]).collect();
                fuori.stili.insert(p.to_vec(), Stile { id, attributi });
            }
            let filtro = ha_un_filtro(&attr);
            let altro = tag == "image" || ha(&attr, &PUNTE) || ha(&attr, &PERSI);
            let collegamento = collegamenti.contains(p);
            if p.is_empty()
                || livelli.contains(p)
                || !(filtro || altro || collegamento)
                || via.iter().any(|v| p.starts_with(v))
            {
                continue;
            }
            // Lui e i gruppi attorno, fino al livello.
            for n in (1..=p.len()).rev() {
                if livelli.contains(&p[..n]) {
                    break;
                }
                let o = fuori.oggetti.entry(p[..n].to_vec()).or_default();
                o.filtri += usize::from(filtro);
                o.altro |= altro;
                o.collegamento |= collegamento;
            }
        }
        // I più in alto si tengono interi, gli altri sono un loro pezzo.
        let mut percorsi: Vec<Vec<usize>> = fuori.oggetti.keys().cloned().collect();
        percorsi.sort();
        let mut alto: Option<(Vec<usize>, usize, usize)> = None;
        let mut interi = String::new();
        for p in percorsi {
            let Some(t) = tratti.get(p.as_slice()).cloned() else {
                continue;
            };
            let (da, qui) = match &alto {
                Some((sopra, da, qui)) if p.starts_with(sopra) => (*da, *qui),
                _ => {
                    let qui = interi.len();
                    interi.push_str(&testo[t.clone()]);
                    alto = Some((p.clone(), t.start, qui));
                    (t.start, qui)
                }
            };
            if let Some(o) = fuori.oggetti.get_mut(&p) {
                o.tratto = t.start - da + qui..t.end - da + qui;
            }
        }
        fuori.testo = interi.into();
        fuori
    }

    pub(crate) fn nessuno(&self) -> bool {
        self.oggetti.is_empty()
    }

    /// Gli oggetti più in alto, come sono scritti, uno dopo l'altro.
    pub(crate) fn testo(&self) -> &str {
        &self.testo
    }

    /// L'oggetto `percorso` com'è scritto, se si copia così.
    pub(crate) fn com_e_scritto(&self, percorso: &[usize]) -> Option<&str> {
        self.testo.get(self.oggetti.get(percorso)?.tratto.clone())
    }

    /// Gli stili che i contenitori attorno, da fuori fino a `percorso`, passano
    /// ai figli.
    pub(crate) fn stili_da(&self, percorso: &[usize]) -> Vec<Stile> {
        (1..=percorso.len())
            .filter_map(|n| self.stili.get(&percorso[..n]).cloned())
            .collect()
    }

    /// Vero se l'oggetto `percorso` ha un filtro, o lo ha dentro.
    pub(crate) fn ha_un_filtro(&self, percorso: &[usize]) -> bool {
        self.oggetti.get(percorso).is_some_and(|o| o.filtri > 0)
    }

    /// Vero se l'oggetto `percorso` è qui solo perché è un collegamento o ne ha
    /// dentro uno: il resto il motore lo tiene.
    pub(crate) fn solo_un_collegamento(&self, percorso: &[usize]) -> bool {
        let o = self.oggetti.get(percorso);
        o.is_some_and(|o| o.collegamento && !o.altro && o.filtri == 0)
    }

    /// Vero se l'oggetto `percorso` è un collegamento o ne ha dentro uno.
    pub(crate) fn ha_un_collegamento(&self, percorso: &[usize]) -> bool {
        self.oggetti.get(percorso).is_some_and(|o| o.collegamento)
    }

    /// Vero se la linea `percorso` ha le punte, che il motore tiene come
    /// oggetti accanto a lei.
    pub(crate) fn ha_le_punte(&self, percorso: &[usize]) -> bool {
        let attr = self.com_e_scritto(percorso).and_then(|t| attributi(t, 0));
        attr.is_some_and(|(_, attr)| ha(&attr, &PUNTE))
    }

    /// Vero se il motore non ha letto tutti i filtri dell'oggetto `percorso`,
    /// che tiene come `nodo`: senza il file la sua copia li perderebbe.
    pub(crate) fn ne_perde(&self, percorso: &[usize], nodo: &Node, mappa: &Mappa) -> bool {
        self.oggetti
            .get(percorso)
            .is_some_and(|o| effetti_in(nodo, mappa) < o.filtri)
    }

    /// Vero se nel livello `percorso` un oggetto ha qualcosa che il motore non
    /// ha letto e che la copia del livello non saprebbe dove riprendere.
    pub(crate) fn ne_perde_il_livello(
        &self,
        percorso: &[usize],
        livello: &Node,
        mappa: &Mappa,
    ) -> bool {
        self.ne_ha_di_slegati(percorso, mappa) || self.ne_perde_senza_id(percorso, livello, mappa)
    }

    /// Vero se nel livello `percorso` un oggetto con un'immagine o con un
    /// attributo che il motore non tiene non si sa quale oggetto del motore
    /// sia, o quali siano le sue punte.
    fn ne_ha_di_slegati(&self, percorso: &[usize], mappa: &Mappa) -> bool {
        // Quelli dentro un altro vanno con lui.
        let mut suoi = self
            .oggetti
            .iter()
            .filter(|(p, o)| {
                o.altro && p.starts_with(percorso) && !self.oggetti.contains_key(&p[..p.len() - 1])
            })
            .map(|(p, _)| p.as_slice())
            .peekable();
        if suoi.peek().is_none() {
            return false;
        }
        let legati: HashSet<&[usize]> = mappa.percorsi_legati().collect();
        suoi.any(|p| {
            let attr = || self.com_e_scritto(p).and_then(|t| attributi(t, 0));
            // Con le punte sotto la linea il motore mette altro in mezzo.
            !legati.contains(p)
                || attr().is_some_and(|(_, attr)| {
                    let ordine = ["paint-order", "style"].map(|n| valore(&attr, n));
                    ha(&attr, &PUNTE)
                        && ha(&attr, &["paint-order"])
                        && ordine.iter().flatten().any(|v| v.contains("markers"))
                })
        })
    }

    /// Vero se nel livello `percorso` un oggetto senza id ha un filtro che il
    /// motore non ha letto.
    fn ne_perde_senza_id(&self, percorso: &[usize], livello: &Node, mappa: &Mappa) -> bool {
        let senza_id = |p: &[usize]| {
            let attr = self.com_e_scritto(p).and_then(|t| attributi(t, 0));
            attr.is_some_and(|(_, attr)| valore(&attr, "id").is_none())
        };
        let scritti: usize = self
            .oggetti
            .iter()
            .filter(|(p, o)| {
                o.filtri > 0 && p.len() == percorso.len() + 1 && p.starts_with(percorso)
            })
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
                .come_scritti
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

/// Vero se `testo` può avere un oggetto da copiare com'è scritto.
fn ne_ha(testo: &str) -> bool {
    testo.contains("<image")
        || testo.match_indices("<a").any(|(i, _)| {
            let dopo = testo[i + 2..].chars().next();
            dopo.is_some_and(|c| c.is_ascii_whitespace() || c == '>')
        })
        || ["filter", PUNTE[0], PERSI[0], PERSI[1]].iter().any(|nome| {
            testo.match_indices(nome).any(|(i, nome)| {
                let dopo = testo[i + nome.len()..]
                    .trim_start_matches(|c: char| c == '-' || c.is_ascii_lowercase());
                dopo.trim_start().starts_with(['=', ':'])
            })
        })
}

fn ha_un_filtro(attr: &[Attributo]) -> bool {
    ha(attr, &["filter"])
}

/// Vero se uno di `nomi` è fra gli attributi `attr`, o nel loro `style`, con un
/// valore che non è `none`.
fn ha(attr: &[Attributo], nomi: &[&str]) -> bool {
    let stile = valore(attr, "style");
    nomi.iter().any(|nome| {
        let scritto = valore(attr, nome).map(str::trim);
        scritto.is_some_and(|v| !v.is_empty() && v != "none")
            || stile.is_some_and(|s| crate::perdite::dichiara(s, nome))
    })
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
