//! Un oggetto da copiare com'è scritto, con tutto ciò che serve per
//! riscriverlo in un altro posto (`differenza_com_e_scritta.rs`).
//!
//! Duplica lo legge dal file aperto. Copia e Taglia lo mettono da parte negli
//! appunti, perché quando si incolla l'originale può essere cambiato o non
//! esserci più, e con lui le risorse che usava solo lui.
//!
//! Gli appunti tengono solo il testo degli oggetti presi e le loro risorse, mai
//! il resto del file: al più quanto un disegno, che ha un limite suo
//! ([`fub_abi::MAX_DRAWING_TEXT_BYTES`]). Se ne vanno con la copia seguente, o
//! quando il disegno si chiude.

use std::borrow::Cow;

use super::*;
use crate::apertura::{attributi, valore};
use crate::effetti_dei_livelli::{usate, usate_in, Risorsa};
use crate::mappa::{Titolo, PITTURE};
use crate::oggetti_scritti::{elementi, Stile};

/// L'oggetto, e ciò che il posto in cui stava gli dava.
#[derive(Clone)]
pub(super) struct ComEra<'a> {
    pub scritto: Cow<'a, str>,
    /// Dallo spazio del suo genitore al documento del motore, e la sua
    /// `transform`; `None` se non si leggono, anche per via di un foglio.
    pub ctm_genitore: Option<Affine>,
    pub propria: Option<Affine>,
    /// La pittura che ereditava, per voce di [`PITTURE`].
    pub pittura: Vec<Option<String>>,
    /// Gli stili dei contenitori attorno, dal più esterno.
    pub stili: Vec<Stile>,
    /// Gli id degli oggetti, lui compreso: gli altri sono di risorse o di
    /// parti che Fub non legge.
    pub oggetti: HashSet<String>,
    /// La ricetta di ogni oggetto dentro che ne ha una; `None` per quella che
    /// non si sa copiare.
    pub ricette: HashMap<String, Option<String>>,
    /// Vero se è un collegamento o ne ha uno dentro.
    pub collegamento: bool,
}

impl<'a> ComEra<'a> {
    /// L'elemento `percorso` di `copia`, se si copia com'è scritto.
    pub(super) fn di(copia: &'a Copia, percorso: &[usize]) -> Option<ComEra<'a>> {
        let mappa = &copia.mappa;
        let scritti_nel_file = &mappa.effetti_dei_livelli.come_scritti;
        let scritto = scritti_nel_file.com_e_scritto(percorso)?;
        let sopra = &percorso[..percorso.len().saturating_sub(1)];
        let genitore = mappa.elementi().iter().position(|e| e.percorso == sopra);
        let ctm_genitore = match sopra.is_empty() {
            true => Some(copia.radice),
            false => genitore.and_then(|i| mappa.elemento(i)?.ctm()),
        };
        let propria = attributi(scritto, 0)
            .and_then(|(dopo_il_nome, attr)| mappa.propria(&scritto[1..dopo_il_nome], &attr));
        let pittura = (0..PITTURE.len())
            .map(|i| mappa.pittura_dentro(genitore, i).map(str::to_string))
            .collect();
        let mut era = ComEra {
            scritto: scritto.into(),
            ctm_genitore,
            propria,
            pittura,
            stili: scritti_nel_file.stili_da(sopra),
            oggetti: HashSet::new(),
            ricette: HashMap::new(),
            collegamento: scritti_nel_file.ha_un_collegamento(percorso),
        };
        for e in elementi(scritto).into_iter().flatten() {
            let attr = attributi(scritto, e.tratto.start).map(|x| x.1);
            let Some(id) = attr.as_deref().and_then(|a| valore(a, "id")) else {
                continue;
            };
            let Some(i) = mappa.dell_id(id) else {
                continue;
            };
            era.oggetti.insert(id.to_string());
            if mappa.ricette.applicata(id) {
                let nodo = mappa.elemento(i).and_then(|e| e.nodo);
                let coi_capi = nodo
                    .and_then(|n| copia.documento.node(n))
                    .is_none_or(copie::ha_capi);
                let ricetta = mappa.ricette.valida(id).filter(|_| !coi_capi);
                era.ricette
                    .insert(id.to_string(), ricetta.map(str::to_string));
            }
        }
        Some(era)
    }

    /// Lo stesso, senza il file da cui viene.
    fn suo(self) -> ComEra<'static> {
        ComEra {
            scritto: Cow::Owned(self.scritto.into_owned()),
            ctm_genitore: self.ctm_genitore,
            propria: self.propria,
            pittura: self.pittura,
            stili: self.stili,
            oggetti: self.oggetti,
            ricette: self.ricette,
            collegamento: self.collegamento,
        }
    }
}

/// Gli oggetti degli appunti da incollare com'erano scritti.
#[derive(Default)]
pub(super) struct ComErano {
    /// Uno per oggetto preso, nello stesso ordine.
    pub oggetti: Vec<Option<ComEra<'static>>>,
    /// Le risorse che usano, anche attraverso altre. `None` per una che non se
    /// ne va con loro: un campione, un simbolo, una di un altro programma.
    risorse: HashMap<String, Option<Risorsa>>,
}

impl ComErano {
    pub(super) fn presi(nodi: &[Node], copia: &Copia) -> ComErano {
        let mappa = &copia.mappa;
        let mut fuori = ComErano::default();
        let mut da_leggere = Vec::new();
        for n in nodi {
            let e = mappa.del_nodo(n.id).and_then(|i| mappa.elemento(i));
            let era = e.and_then(|e| ComEra::di(copia, &e.percorso));
            if let Some(era) = &era {
                usate_in(&era.scritto, &mut da_leggere);
            }
            fuori.oggetti.push(era.map(ComEra::suo));
        }
        while let Some(id) = da_leggere.pop() {
            if fuori.risorse.contains_key(&id) || !mappa.id_preso(&id) {
                continue;
            }
            let risorsa = mappa.effetti_dei_livelli.risorsa(&id).cloned();
            if let Some(elem) = risorsa.as_ref().and_then(|r| r.elem.as_ref()) {
                usate(elem, &mut da_leggere);
            }
            fuori.risorse.insert(id, risorsa);
        }
        fuori
    }

    /// Vero se l'oggetto `id` è qui com'è scritto.
    pub(super) fn tiene(&self, id: &str) -> bool {
        let mut qui = self.oggetti.iter().flatten();
        qui.any(|e| e.oggetti.contains(id))
    }
}

/// Ciò che il file diceva di un oggetto preso, per scriverne la copia quando
/// l'originale non c'è più o è cambiato.
pub(super) struct Letto {
    pub elemento: Elemento,
    pub titoli: Vec<Titolo>,
    /// Vero se il file lo teneva con una ricetta.
    pub con_ricetta: bool,
    /// L'id di ciò che lo conteneva, se ne aveva uno.
    pub genitore: Option<String>,
    /// Vero se il posto in cui stava passava a un testo più della pittura.
    pub carattere: bool,
    /// La pittura che ereditava, per voce di [`PITTURE`].
    pub pittura: Vec<Option<String>>,
}

impl Letto {
    /// Quelli di `nodi`, appena copiati da `copia`, e di ciò che hanno dentro.
    pub(super) fn presi(nodi: &[Node], copia: &Copia) -> HashMap<NodeId, Letto> {
        fn raccogli(n: &Node, copia: &Copia, letti: &mut HashMap<NodeId, Letto>) {
            letti.extend(Letto::di(n.id, copia).map(|l| (n.id, l)));
            for c in n.children().into_iter().flatten() {
                raccogli(c, copia, letti);
            }
        }
        let mut letti = HashMap::new();
        nodi.iter().for_each(|n| raccogli(n, copia, &mut letti));
        letti
    }

    fn di(nodo: NodeId, copia: &Copia) -> Option<Letto> {
        let mappa = &copia.mappa;
        let elemento = mappa.elemento(mappa.del_nodo(nodo)?)?;
        let con_ricetta = elemento.id_del_file();
        let genitore = elemento.genitore.and_then(|g| mappa.elemento(g));
        Some(Letto {
            titoli: mappa.titoli(&elemento.percorso).to_vec(),
            con_ricetta: con_ricetta.is_some_and(|id| mappa.ricette.applicata(id)),
            genitore: genitore.and_then(|g| g.id.clone()),
            carattere: elemento
                .genitore
                .is_some_and(|g| copie::passa_il_carattere(mappa, g)),
            pittura: (0..PITTURE.len())
                .map(|i| {
                    mappa
                        .pittura_dentro(elemento.genitore, i)
                        .map(str::to_string)
                })
                .collect(),
            elemento: elemento.clone(),
        })
    }
}

/// L'oggetto da cui nasce una copia.
pub(super) struct DaCuiNasce<'a> {
    pub elemento: &'a Elemento,
    pub prima: &'a Node,
    /// Se viene dagli appunti, ciò che il file ne diceva allora.
    pub letto: Option<&'a Letto>,
}

/// Cosa fa una copia della risorsa `id` che usa.
pub(super) enum Uso {
    /// La stessa: è di tutti.
    Resta,
    /// Una copia sua, con un id nuovo.
    Nuova(Option<Value>),
    /// Torna nel file com'era, con lo stesso id.
    Torna(Option<Value>),
    /// Non c'è più, e Fub non la sa rimettere.
    Persa,
}

impl Lavoro<'_> {
    /// Cosa fare della risorsa `id` per una copia che viene da `appunti`, o
    /// dal file se è `None`.
    pub(super) fn uso_della_risorsa(&self, id: &str, appunti: Option<&ComErano>) -> Uso {
        let mappa = &self.copia.mappa;
        let risorsa = match appunti {
            None => mappa.effetti_dei_livelli.risorsa(id),
            Some(a) => match a.risorse.get(id) {
                // Già non c'era quando si è copiato.
                None => return Uso::Resta,
                Some(r) => r.as_ref(),
            },
        };
        match risorsa {
            Some(r) if r.privata => Uso::Nuova(r.elem.clone()),
            // Nel file, o già rimessa in questo gesto.
            _ if appunti.is_none() || mappa.id_preso(id) || self.dati.contains(id) => Uso::Resta,
            Some(r) => Uso::Torna(r.elem.clone()),
            None => Uso::Persa,
        }
    }
}
