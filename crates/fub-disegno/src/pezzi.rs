//! Di quale pezzo è ogni elemento di un corpo espanso.
//!
//! Un gruppo riscritto ha la sua ricetta, e nel file i suoi pezzi sono gli elementi del corpo: un
//! tracciato può stare in un `<g>` con un filtro, un testo è il `<g>` dei suoi contorni. Il file
//! non scrive quale è quale. Lo dice lo stesso gruppo espanso di nuovo: ha gli elementi agli
//! stessi posti, e lì ogni pezzo porta un segno ([`di_chi_sono`]).
//!
//! La mappa lega così i pezzi ai loro elementi ([`Mappa::lega_i_pezzi`]), e una modifica a un
//! pezzo trova l'oggetto del motore. Il gruppo si riscrive poi intero, con la sua ricetta
//! ([`crate::differenza`]).

use std::collections::HashMap;

use fub_scene::Role;
use vectorcraft_doc::{Document, Node, NodeId, NodeKind};
use vectorcraft_geom::Affine;

use crate::espansa::{tratti, Pezzo, Riscritti, Stampo, Tratto};
use crate::mappa::{Elemento, Mappa};

/// Gli elementi di `corpo` che sono pezzi di `n`, ognuno col suo; `corpo` è l'elemento di `n` com'è
/// nel file e `locale` porta dal documento del motore allo spazio del suo genitore. Vuoto se il
/// corpo non si riconosce.
///
/// Prima si cerca un corpo uguale in tutto, scritto come ora o come lo scriveva Fub prima. Se non
/// c'è, si riconoscono i figli dei soli contenitori che ne hanno tanti quanti il corpo di ora.
pub(crate) fn di_chi_sono(
    n: &Node,
    locale: Affine,
    corpo: &str,
    stampo: &mut Stampo,
) -> Vec<(NodeId, Tratto)> {
    let Some(del_file) = tratti(corpo) else {
        return Vec::new();
    };
    let mut numerati = Vec::new();
    numera(n, &mut numerati);
    let mut con_i_segni = |di_prima: bool| {
        stampo.come_prima(di_prima);
        let corpo = segnato(n, locale, stampo);
        stampo.come_prima(false);
        tratti(&corpo?)
    };
    let uguale = |a: &[Tratto]| {
        a.len() == del_file.len()
            && a.iter()
                .zip(&del_file)
                .all(|(a, b)| a.percorso == b.percorso && stesso_oggetto(a, b))
    };
    let Some(ora) = con_i_segni(false) else {
        return Vec::new();
    };
    let coppie: Vec<(usize, usize)> = if uguale(&ora) {
        (0..ora.len()).map(|i| (i, i)).collect()
    } else if let Some(prima) = con_i_segni(true).filter(|p| uguale(p)) {
        return raccolti(
            &numerati,
            &prima,
            &del_file,
            (0..prima.len()).map(|i| (i, i)),
        );
    } else {
        a_livelli(&ora, &del_file)
    };
    raccolti(&numerati, &ora, &del_file, coppie)
}

/// Gli oggetti dentro `n`, dal primo all'ultimo.
pub(crate) fn numera(n: &Node, fuori: &mut Vec<NodeId>) {
    for c in n.children().into_iter().flatten() {
        fuori.push(c.id);
        numera(c, fuori);
    }
}

/// Il segno `k0`, `k1`… di ogni oggetto di `numerati`.
fn segni(numerati: &[NodeId]) -> Riscritti {
    let segno = |(k, n): (usize, &NodeId)| {
        let pezzo = Pezzo {
            id: Some(format!("k{k}")),
            ..Pezzo::default()
        };
        (*n, pezzo)
    };
    numerati.iter().enumerate().map(segno).collect()
}

/// Il corpo di `n` coi segni di [`numera`] al posto degli id, scritto come se si vedesse: di un
/// oggetto nascosto il motore non scrive niente.
pub(crate) fn segnato(n: &Node, locale: Affine, stampo: &mut Stampo) -> Option<String> {
    let mut numerati = Vec::new();
    numera(n, &mut numerati);
    let segni = segni(&numerati);
    let mut conta = 0;
    let visto = Node {
        visible: true,
        ..n.clone()
    };
    stampo
        .corpo_da_leggere(&visto, locale, "corpo", &segni, &mut |specie| {
            conta += 1;
            Ok(format!("{}{conta:08}", specie.prefisso()))
        })
        .ok()?
}

fn raccolti(
    numerati: &[NodeId],
    segnati: &[Tratto],
    del_file: &[Tratto],
    coppie: impl IntoIterator<Item = (usize, usize)>,
) -> Vec<(NodeId, Tratto)> {
    let coppie = coppie.into_iter().filter_map(|(a, b)| {
        let k: usize = segnati[a].id.as_deref()?.strip_prefix('k')?.parse().ok()?;
        Some((*numerati.get(k)?, del_file[b].clone()))
    });
    coppie.collect()
}

/// Gli elementi di `a` e di `b` che si riconoscono scendendo dai due corpi interi: i figli di due
/// contenitori sono gli stessi se sono tanti quanti e di tipi che vanno insieme.
fn a_livelli(a: &[Tratto], b: &[Tratto]) -> Vec<(usize, usize)> {
    fn figli(tutti: &[Tratto]) -> HashMap<&[usize], Vec<usize>> {
        let mut fuori: HashMap<&[usize], Vec<usize>> = HashMap::new();
        for (i, t) in tutti.iter().enumerate() {
            if let Some((_, sopra)) = t.percorso.split_last() {
                fuori.entry(sopra).or_default().push(i);
            }
        }
        fuori
    }
    let (di_a, di_b) = (figli(a), figli(b));
    let mut fuori = Vec::new();
    let mut coda: Vec<(&[usize], &[usize])> = vec![(&[], &[])];
    while let Some((pa, pb)) = coda.pop() {
        let (Some(fa), Some(fb)) = (di_a.get(pa), di_b.get(pb)) else {
            continue;
        };
        let insieme = |(i, j): (&usize, &usize)| stesso_oggetto(&a[*i], &b[*j]);
        if fa.len() != fb.len() || !fa.iter().zip(fb).all(insieme) {
            continue;
        }
        for (&i, &j) in fa.iter().zip(fb) {
            fuori.push((i, j));
            coda.push((&a[i].percorso, &b[j].percorso));
        }
    }
    fuori
}

/// Vero se due elementi di un corpo possono essere lo stesso oggetto: una forma si scrive col suo
/// tag o come `<path>`, e i corpi non sono tutti dello stesso Fub. Un `<text>` lo ha messo un altro
/// programma ([`crate::ritocco`]): Fub ne scrive il `<g>` dei contorni.
fn stesso_oggetto(a: &Tratto, b: &Tratto) -> bool {
    let forma = |t: &str| {
        matches!(
            t,
            "path" | "line" | "polyline" | "polygon" | "rect" | "circle" | "ellipse"
        )
    };
    let testo = a.tag == "g" && b.tag == "text";
    // Il primo elemento è il gruppo: se è nascosto lo sa lui.
    let stato = a.nascosto == b.nascosto || a.percorso.len() == 1;
    stato && (a.tag == b.tag || testo || (forma(&a.tag) && forma(&b.tag)))
}

/// Il motivo di un pezzo del corpo di una ricetta che la scena non legge, come
/// [`crate::ricetta::COPERTO`] per quelli che legge.
const NEL_CORPO: &str = "fa parte del disegno espanso di un oggetto con la ricetta";

impl Elemento {
    /// Vero per un pezzo che la scena non legge.
    pub(crate) fn solo_nel_corpo(&self) -> bool {
        self.motivo == Some(NEL_CORPO)
    }
}

impl Mappa {
    /// L'elemento che la scena del client può tenere scelto per `i`: lui, o il gruppo di un pezzo
    /// che lei non legge.
    pub(crate) fn da_scegliere(&self, i: usize) -> usize {
        let mut i = i;
        while let Some(e) = self.elemento(i).filter(|e| e.solo_nel_corpo()) {
            let Some(sopra) = e.genitore else { break };
            i = sopra;
        }
        i
    }

    /// [`Mappa::da_scegliere`] di ognuno, nel loro ordine e una volta sola.
    pub(crate) fn da_scegliere_fra(&self, indici: &[usize]) -> Vec<usize> {
        let mut visti = std::collections::HashSet::new();
        indici
            .iter()
            .map(|i| self.da_scegliere(*i))
            .filter(|i| visti.insert(*i))
            .collect()
    }

    /// Lega i pezzi di ogni gruppo con la ricetta ai loro elementi del corpo espanso, come
    /// [`Mappa::lega_le_facce`] per la Pittura dinamica: gli elementi restano
    /// [`crate::ricetta::COPERTO`], e chi li cambia fa riscrivere il gruppo.
    ///
    /// Un corpo con una sua `<defs>` (il ritaglio, un filtro) la scena non lo legge, e i suoi
    /// pezzi non sono elementi della mappa: nascono qui, dal corpo.
    ///
    /// Un pezzo si lega se è di un gruppo semplice, a ogni livello: quelli di una forma composta o
    /// di una fusione li tiene il loro oggetto. La forma che ritaglia sta nel `clipPath`, senza un
    /// elemento suo.
    pub(crate) fn lega_i_pezzi(&mut self, doc: &Document, radice: Affine) {
        let mut stampo = None;
        // Il gruppo, e di ogni pezzo l'oggetto, il blocco e l'elemento del corpo.
        let mut legami: Vec<(usize, Vec<Legame>)> = Vec::new();
        for i in 0..self.elementi.len() {
            let Some((n, locale, corpo)) = self.del_gruppo(i, doc) else {
                continue;
            };
            let mut ammessi = HashMap::new();
            pezzi_di_un_gruppo(n, n.id, &mut ammessi);
            let stampo = stampo.get_or_insert_with(|| Stampo::di(doc, radice));
            let suoi = di_chi_sono(n, locale, corpo, stampo).into_iter();
            let suoi = suoi.filter_map(|(nodo, tratto)| {
                let (pezzo, sopra) = *ammessi.get(&nodo)?;
                Some(Legame {
                    nodo,
                    sopra,
                    bloccato: pezzo.locked,
                    ruolo: ruolo(pezzo),
                    tratto,
                })
            });
            legami.push((i, suoi.collect()));
        }
        for (i, suoi) in legami {
            for legame in suoi {
                self.lega(i, legame);
            }
        }
    }

    /// Lega un pezzo del gruppo `i`. I pezzi arrivano dal gruppo in giù: chi contiene questo è già
    /// legato.
    fn lega(&mut self, i: usize, legame: Legame) {
        let Legame { nodo, tratto, .. } = legame;
        let Some(id) = tratto.id.filter(|_| !self.per_nodo.contains_key(&nodo)) else {
            return;
        };
        let intero = &self.elementi[i];
        let j = match self.dell_id(&id) {
            Some(j) => {
                let e = &self.elementi[j];
                if j == i || e.nodo.is_some() || !e.percorso.starts_with(&intero.percorso) {
                    return;
                }
                j
            }
            None => {
                let mut percorso = intero.percorso.clone();
                percorso.extend(tratto.percorso.iter().skip(1));
                let nuovo = Elemento {
                    percorso,
                    tag: "g",
                    ruolo: Role::Path,
                    nome: id.clone(),
                    id: Some(id.clone()),
                    livello: None,
                    genitore: Some(self.per_nodo.get(&legame.sopra).copied().unwrap_or(i)),
                    propria: Some(Affine::IDENTITY),
                    ctm_genitore: intero.ctm(),
                    bloccato: false,
                    nascosto: tratto.nascosto,
                    guida: false,
                    nodo: None,
                    motivo: Some(NEL_CORPO),
                    testo: None,
                    clip_path: false,
                    ritaglio: None,
                    privato: false,
                    ritaglia: false,
                    evenodd: false,
                    velati: [false; 2],
                    pittura: Default::default(),
                    scritti: Vec::new(),
                    misure: None,
                };
                self.tieni_del_pezzo(&nuovo.percorso, &tratto.titoli, &tratto.resto);
                self.elementi.push(nuovo);
                let j = self.elementi.len() - 1;
                self.per_id.insert(id, j);
                j
            }
        };
        let e = &mut self.elementi[j];
        e.nodo = Some(nodo);
        e.bloccato |= legame.bloccato;
        // Il `<g>` dei contorni di un testo, o di un tracciato con più pitture, è un oggetto solo.
        if matches!(e.ruolo, Role::Group | Role::Link) || e.tag == "g" {
            e.ruolo = legame.ruolo;
        }
        self.per_nodo.insert(nodo, j);
    }

    /// L'oggetto dell'elemento `i`, se è un gruppo semplice con la ricetta applicata, con la
    /// matrice verso lo spazio del suo genitore e il suo corpo.
    fn del_gruppo<'a>(
        &'a self,
        i: usize,
        doc: &'a Document,
    ) -> Option<(&'a Node, Affine, &'a str)> {
        let e = self.elementi.get(i)?;
        let corpo = self.corpo(e.id.as_deref()?)?;
        let n = doc.node(e.nodo?).filter(|n| gruppo_semplice(n))?;
        Some((n, e.ctm_genitore?.inverse(), corpo))
    }
}

/// Vero per un gruppo che non è di Pittura dinamica, che ha i suoi legami.
pub(crate) fn gruppo_semplice(n: &Node) -> bool {
    matches!(n.kind, NodeKind::Group { .. }) && !vectorcraft_tools::builder::is_live_paint(n)
}

/// Un pezzo da legare: l'oggetto, chi lo contiene, e il suo elemento nel corpo.
struct Legame {
    nodo: NodeId,
    sopra: NodeId,
    bloccato: bool,
    ruolo: Role,
    tratto: Tratto,
}

/// I pezzi di `n`, ognuno col gruppo che lo contiene.
fn pezzi_di_un_gruppo<'a>(
    n: &'a Node,
    sopra: NodeId,
    fuori: &mut HashMap<NodeId, (&'a Node, NodeId)>,
) {
    let figli = n.children().into_iter().flatten();
    for c in figli.skip(usize::from(n.clips())) {
        fuori.insert(c.id, (c, sopra));
        if gruppo_semplice(c) {
            pezzi_di_un_gruppo(c, c.id, fuori);
        }
    }
}

/// Il ruolo di un pezzo che nel corpo è un `<g>` qualunque.
fn ruolo(n: &Node) -> Role {
    match n.kind {
        NodeKind::Text(_) => Role::Text,
        NodeKind::Image { .. } => Role::Image,
        NodeKind::Path { .. } | NodeKind::Compound { .. } => Role::Path,
        _ => Role::Group,
    }
}
