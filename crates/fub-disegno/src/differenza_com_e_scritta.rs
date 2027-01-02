//! La copia di un oggetto che ha, o ha dentro, qualcosa che il motore non
//! tiene com'è: un filtro, un'immagine, le punte di una linea, un collegamento
//! (`oggetti_scritti.rs`). È un pezzo del file, non una traduzione di ciò che
//! il motore ne ha letto.
//!
//! - Tutto resta com'era scritto; il posto nuovo sta nella `transform`, che
//!   muove anche la zona di un filtro.
//! - Ogni id è nuovo. Le risorse private si copiano con lui, le altre si
//!   condividono (formato delle risorse, §7).
//! - Gli oggetti dentro che hanno la ricetta ne prendono una uguale.
//! - Ciò che non si sa copiare così si rifiuta, per non perdere niente in
//!   silenzio. Ma un oggetto che il comando ha anche cambiato, come il pezzo di
//!   un taglio, non è una copia: si scrive come ogni altro nuovo.
//! - Ciò che si incolla è com'era quando si è copiato, non com'è adesso
//!   l'originale, che può non esserci più (`differenza_com_era.rs`).

use super::com_era::ComEra;
use super::copie::{capo_della_copia, copia_mossa, in_un_attributo, Copiato};
use super::copie::{CAPI, DELL_ORIGINALE};
use super::*;
use crate::apertura::attributi;
use crate::mappa::PITTURE;
use crate::oggetti_scritti::elementi;

/// Un `add` scritto qui che ha dentro i capi di un connettore o di
/// un'etichetta.
pub(super) struct ConICapi {
    posto: usize,
    nodo: NodeId,
    originale: Option<String>,
    /// Dagli id di prima ai nuovi.
    suoi: HashMap<String, String>,
}

impl ConICapi {
    /// Rivolge i capi agli oggetti copiati insieme, o a quelli che `altri` dà
    /// dall'id di prima; gli altri capi si tolgono.
    pub(super) fn aggancia<'a>(
        &'a self,
        add: &mut [Value],
        altri: impl Fn(NodeId, &str, &str) -> Option<&'a str>,
    ) {
        let Some(Value::String(raw)) = add.get_mut(self.posto).and_then(|op| op.get_mut("raw"))
        else {
            return;
        };
        let mut cambi = Cambi::new();
        for e in elementi(raw).into_iter().flatten() {
            for a in attributi(raw, e.tratto.start).into_iter().flat_map(|x| x.1) {
                if !CAPI.contains(&a.nome.as_str()) {
                    continue;
                }
                let nuovo = capo_della_copia(&a.nome[4..], &a.valore, |id| {
                    let suo = self.suoi.get(id).map(String::as_str);
                    suo.or_else(|| altri(self.nodo, self.originale.as_deref()?, id))
                });
                let scritto = nuovo.map(|v| un_attributo(&a.nome, &v));
                cambi.push((a.da..a.a, scritto.unwrap_or_default()));
            }
        }
        *raw = cambiato(raw, cambi);
    }
}

/// I tratti di un testo da cambiare, senza sovrapposizioni.
type Cambi = Vec<(std::ops::Range<usize>, String)>;

fn cambiato(testo: &str, mut cambi: Cambi) -> String {
    cambi.sort_by_key(|(t, _)| t.start);
    let mut fuori = testo.to_string();
    for (tratto, nuovo) in cambi.into_iter().rev() {
        fuori.replace_range(tratto, &nuovo);
    }
    fuori
}

/// Dà agli oggetti dentro `copia` l'identità di quelli dentro `prima`.
fn identici(prima: &Node, copia: &mut Node) {
    let (Some(a), Some(b)) = (prima.children(), copia.children_mut()) else {
        return;
    };
    if a.len() == b.len() {
        for (a, b) in a.iter().zip(b) {
            let b = Arc::make_mut(b);
            b.id = a.id;
            identici(a, b);
        }
    }
}

fn un_attributo(nome: &str, valore: &str) -> String {
    format!(" {nome}=\"{}\"", in_un_attributo(valore))
}

impl<'a> Lavoro<'a> {
    /// Lega ogni oggetto del livello nuovo `l`, copia di un livello, a quello
    /// di cui è la copia: senza un id nel file il nome non lo dice.
    pub(super) fn gemelli_del_livello(&mut self, l: &Node) -> Result<(), Rifiuto> {
        fn lega(prima: &Node, nuovo: &Node, gemelli: &mut HashMap<NodeId, NodeId>) {
            gemelli.insert(nuovo.id, prima.id);
            if let (Some(a), Some(b)) = (prima.children(), nuovo.children()) {
                if a.len() == b.len() {
                    a.iter().zip(b).for_each(|(a, b)| lega(a, b, gemelli));
                }
            }
        }
        let copia = self.copia;
        let scritti_nel_file = &copia.mappa.effetti_dei_livelli.come_scritti;
        if scritti_nel_file.nessuno() {
            return Ok(());
        }
        let suo = self.originale(l).and_then(|e| {
            let prima = copia.documento.node(e.nodo?)?;
            Some((prima, e.percorso.clone()))
        });
        let Some((prima, percorso)) = suo else {
            return Ok(());
        };
        if scritti_nel_file.ne_perde_il_livello(&percorso, prima, &copia.mappa) {
            return Err(no(
                "nel livello un oggetto ha qualcosa che Fub non legge e non sa copiare",
            ));
        }
        lega(prima, l, &mut self.gemelli);
        Ok(())
    }

    /// I `figli` di un livello nuovo senza le punte delle loro linee. Il motore
    /// le tiene in un gruppo senza nome subito dopo la linea; nella copia le
    /// porta la linea, che è com'era scritta.
    pub(super) fn senza_le_punte<'n>(
        &self,
        figli: Vec<&'n Arc<Node>>,
    ) -> Result<Vec<&'n Arc<Node>>, Rifiuto> {
        let mappa = &self.copia.mappa;
        let scritti_nel_file = &mappa.effetti_dei_livelli.come_scritti;
        if self.gemelli.is_empty() {
            return Ok(figli);
        }
        let percorsi: Vec<Option<&[usize]>> = figli
            .iter()
            .map(|n| {
                self.gemelli
                    .get(&n.id)
                    .and(self.scritto_come(n))
                    .map(|x| x.1)
            })
            .collect();
        let mut fuori = Vec::with_capacity(figli.len());
        let mut i = 0;
        while i < figli.len() {
            fuori.push(figli[i]);
            i += 1;
            let Some(linea) = percorsi[i - 1].filter(|p| scritti_nel_file.ha_le_punte(p)) else {
                continue;
            };
            // Dopo la linea, senza un elemento, vengono le sue punte e gli
            // oggetti estranei che la mappa non conosce.
            let soli = percorsi[i..].iter().take_while(|p| p.is_none()).count();
            let prossimo = percorsi.get(i + soli).copied().flatten();
            let estranei = mappa
                .estranei_in(&linea[..linea.len() - 1])
                .filter(|p| *p > linea && prossimo.is_none_or(|q| *p < q))
                .count();
            if soli > estranei {
                i += 1;
            } else if soli > 0 {
                return Err(no(
                    "nel livello le punte di una linea non si distinguono dagli oggetti vicini",
                ));
            }
        }
        Ok(fuori)
    }

    /// Dove va nel file un oggetto nuovo dentro `genitore`: fuori dal gruppo che
    /// il motore mette attorno a una linea con le punte, per la sua opacità o
    /// la sua `transform`, e che nel file non c'è.
    pub(super) fn fuori_dalla_busta(
        &self,
        genitore: Option<NodeId>,
        prima: &Posti<'_>,
    ) -> Option<NodeId> {
        let mappa = &self.copia.mappa;
        let scritti_nel_file = &mappa.effetti_dei_livelli.come_scritti;
        let mut qui = genitore?;
        while mappa.del_nodo(qui).is_none() && mappa.dall_estraneo(qui).is_none() {
            let (Some(busta), Some(posto)) = (self.copia.documento.node(qui), prima.nodi.get(&qui))
            else {
                return genitore;
            };
            let punte = self
                .percorso_dentro(busta)
                .is_some_and(|p| scritti_nel_file.ha_le_punte(p));
            match posto.genitore.filter(|_| punte) {
                Some(sopra) => qui = sopra,
                None => return genitore,
            }
        }
        Some(qui)
    }

    /// L'oggetto di prima di cui `nodo` è la copia, e il percorso del suo
    /// elemento.
    fn scritto_come(&self, nodo: &Node) -> Option<(&'a Node, &'a [usize])> {
        let copia = self.copia;
        let mappa = &copia.mappa;
        let Some(prima) = self.gemelli.get(&nodo.id) else {
            let e = mappa.elemento(mappa.dell_id(self.nome_di_prima(nodo)?)?)?;
            return Some((copia.documento.node(e.nodo?)?, &e.percorso));
        };
        let prima = copia.documento.node(*prima)?;
        Some((prima, self.percorso_dentro(prima)?))
    }

    /// Il percorso nel file di ciò che `nodo` del motore mostra. Un ritaglio,
    /// una maschera, un collegamento, e l'opacità di una linea con le punte
    /// stanno, nel motore, in un gruppo attorno all'oggetto, che viene per
    /// ultimo o ha dopo solo le sue punte.
    fn percorso_dentro(&self, nodo: &Node) -> Option<&'a [usize]> {
        let copia = self.copia;
        let mappa = &copia.mappa;
        let percorso = |n: &Node| match mappa.del_nodo(n.id) {
            Some(i) => mappa.elemento(i).map(|e| e.percorso.as_slice()),
            None => mappa.dall_estraneo(n.id),
        };
        let scritti_nel_file = &mappa.effetti_dei_livelli.come_scritti;
        let mut dentro = nodo;
        loop {
            if let Some(p) = percorso(dentro) {
                return Some(p);
            }
            let figli = dentro.children()?;
            let ultimo = figli.last()?;
            if percorso(ultimo).is_none() {
                let linea = figli.iter().rev().nth(1).and_then(|n| percorso(n));
                if let Some(p) = linea.filter(|p| scritti_nel_file.ha_le_punte(p)) {
                    return Some(p);
                }
            }
            dentro = ultimo;
        }
    }

    /// L'XML di `nodo`, nuovo, se è la copia di un oggetto che si copia
    /// com'è scritto; va dentro `genitore`, che ha `locale` come inversa della
    /// sua matrice, con l'`add` che si scrive subito dopo.
    pub(super) fn copia_com_e_scritta(
        &mut self,
        nodo: &Node,
        dopo: &Document,
        genitore: Option<NodeId>,
        locale: Affine,
        copie: &mut Vec<Copiato>,
    ) -> Result<Option<String>, Rifiuto> {
        let copia = self.copia;
        let mappa = &copia.mappa;
        let scritti_nel_file = &mappa.effetti_dei_livelli.come_scritti;
        let dal_file;
        let (prima, era, percorso, appunti) = match self.negli_appunti(nodo) {
            Some((_, _, None)) => return Ok(None),
            Some((appunti, prima, Some(era))) => (prima, era, None, Some(&appunti.com_erano)),
            None if scritti_nel_file.nessuno() => return Ok(None),
            None => {
                let Some((prima, percorso)) = self.scritto_come(nodo) else {
                    return Ok(None);
                };
                let Some(era) = ComEra::di(copia, percorso) else {
                    return Ok(None);
                };
                dal_file = era;
                (prima, &dal_file, Some(percorso), None)
            }
        };
        let scritto: &str = &era.scritto;
        // Gli oggetti dentro un gruppo nuovo hanno un'identità loro, che
        // nella copia non conta.
        let mut stessi = nodo.clone();
        identici(prima, &mut stessi);
        let non_si_legge = || no("un oggetto non si sa copiare com'è scritto");
        let Some((m, con_tratti)) = copia_mossa(prima, &stessi) else {
            // Cambiato: il motore ne scrive i filtri, se li ha letti.
            // Un incollato no: qui arriva com'era.
            return match percorso.is_none_or(|p| scritti_nel_file.ne_perde(p, prima, mappa)) {
                true => Err(non_si_legge()),
                false => Ok(None),
            };
        };
        // Ciò che ha solo un collegamento, se non si copia così, passa dalla
        // ricetta o si rifiuta come gli altri oggetti.
        let solo_collegamento = percorso.is_some_and(|p| scritti_nel_file.solo_un_collegamento(p));
        if !con_tratti && solo_collegamento {
            return Ok(None);
        }
        if !con_tratti {
            // Metà di una linea tagliata sembra una copia più corta, ma
            // l'originale non c'è più.
            let resta = dopo.node(prima.id).is_some_and(|ora| ora == prima);
            if percorso.is_some_and(|p| !resta && !scritti_nel_file.ha_un_filtro(p)) {
                return Ok(None);
            }
            return Err(no(
                "la copia di un oggetto com'è scritto non si scala tenendo gli spessori",
            ));
        }
        let scritti = elementi(scritto).ok_or_else(non_si_legge)?;
        let (dopo_il_nome, radice) = attributi(scritto, 0).ok_or_else(non_si_legge)?;

        let (Some(ctm_genitore), Some(propria)) = (era.ctm_genitore, era.propria) else {
            return Err(no("una transform dell'originale non si legge"));
        };
        let t = locale * m * ctm_genitore * propria;
        if !t.is_finite() {
            return Err(non_si_legge());
        }

        let un_collegamento = match percorso {
            Some(p) => scritti_nel_file.ha_un_collegamento(p),
            None => era.collegamento,
        };
        if un_collegamento && self.in_un_collegamento(genitore) {
            return Err(no("un collegamento non ne contiene un altro"));
        }
        let ereditati = match self.ereditati(&scritto[1..dopo_il_nome], era, genitore) {
            Err(_) if solo_collegamento => return Ok(None),
            altro => altro?,
        };

        // Gli id, prima di ciò che li nomina.
        let mut nuovi: HashMap<String, String> = HashMap::new();
        let mut letti = Vec::new();
        for e in &scritti {
            let (fine, attr) = attributi(scritto, e.tratto.start).ok_or_else(non_si_legge)?;
            if scritto[e.tratto.start + 1..fine].contains(':') {
                return Err(no(
                    "un oggetto da copiare com'è scritto ha dentro parti di un altro programma",
                ));
            }
            if let Some(id) = crate::apertura::valore(&attr, "id") {
                let risorsa = id.starts_with('r') && !era.oggetti.contains(id);
                let specie = if risorsa {
                    Specie::Risorsa
                } else {
                    Specie::Oggetto
                };
                let nuovo = self.id_nuovo(specie)?;
                if !e.percorso.is_empty() && era.oggetti.contains(id) {
                    copie.push(Copiato {
                        nodo: nodo.id,
                        originale: id.to_string(),
                        posto: None,
                        id: Some(nuovo.clone()),
                    });
                }
                nuovi.insert(id.to_string(), nuovo);
            }
            letti.push((e.percorso.is_empty(), attr));
        }
        let di_prima_id = crate::apertura::valore(&radice, "id").map(str::to_string);
        let id = match di_prima_id.as_ref().and_then(|id| nuovi.get(id)) {
            Some(id) => id.clone(),
            None => self.id_nuovo(Specie::Oggetto)?,
        };

        let mut in_testa = un_attributo("id", &id);
        for (nome, valore) in ereditati {
            if crate::apertura::valore(&radice, nome).is_none() {
                in_testa.push_str(&un_attributo(nome, &valore));
            }
        }
        if matrici_vicine(t, propria) {
            if let Some(t) = crate::apertura::valore(&radice, "transform") {
                in_testa.push_str(&un_attributo("transform", t));
            }
        } else if !vicina_all_identita(t) {
            let t = scrivi_trasformazione(t, locale.inverse(), nodo, 0.01);
            in_testa.push_str(&un_attributo("transform", &t));
        }
        if e_guida(nodo) {
            in_testa.push_str(&un_attributo("fub:guide", "true"));
        }
        if e_guida(nodo) || !nodo.visible {
            in_testa.push_str(&un_attributo("display", "none"));
        }
        if nodo.locked {
            in_testa.push_str(&un_attributo("fub:locked", "true"));
        }

        let mut cambi: Cambi = vec![(dopo_il_nome..dopo_il_nome, in_testa)];
        let mut copiate = nuovi.clone();
        let mut capi = false;
        for (e_la_radice, attr) in &letti {
            for a in attr {
                let nome = match a.nome.as_str() {
                    n if *e_la_radice && DELL_ORIGINALE.contains(&n) => "",
                    "xlink:href" if crate::apertura::valore(attr, "href").is_none() => "href",
                    n if !n.contains(':') || n.starts_with("fub:") || n.starts_with("xml:") => n,
                    // Un prefisso può essere legato solo lì.
                    _ => "",
                };
                if nome.is_empty() {
                    cambi.push((a.da..a.a, String::new()));
                    continue;
                }
                capi |= CAPI.contains(&nome);
                let valore = if nome == "id" {
                    nuovi.get(&a.valore).cloned().unwrap_or_default()
                } else {
                    self.con_le_sue_risorse(nome, &a.valore, &mut copiate, appunti)?
                };
                if valore != a.valore || nome != a.nome {
                    cambi.push((a.da..a.a, un_attributo(nome, &valore)));
                }
            }
        }
        let raw = cambiato(scritto, cambi);
        self.ricette_dentro(&raw, &nuovi, era)?;
        if capi {
            self.coi_capi.push(ConICapi {
                posto: self.add.len(),
                nodo: nodo.id,
                originale: di_prima_id,
                suoi: nuovi,
            });
        }
        if matches!(nodo.kind, NodeKind::Text(_)) {
            self.locali.insert(nodo.id, locale);
        }
        self.ids.insert(nodo.id, id);
        Ok(Some(raw))
    }

    /// Vero se `genitore` è un collegamento, o sta in uno.
    fn in_un_collegamento(&self, genitore: Option<NodeId>) -> bool {
        let mappa = &self.copia.mappa;
        let mut corrente = genitore;
        while let Some(g) = corrente {
            if let Some(i) = mappa.del_nodo(g) {
                return mappa.risali(i).any(|e| e.tag == "a");
            }
            corrente = self.gruppi_nuovi.get(&g).copied().flatten();
        }
        false
    }

    /// La pittura che l'originale, un `tag`, ereditava e che nel posto nuovo
    /// sarebbe un'altra.
    fn ereditati(
        &self,
        tag: &str,
        era: &ComEra<'_>,
        genitore: Option<NodeId>,
    ) -> Result<Vec<(&'static str, String)>, Rifiuto> {
        let mappa = &self.copia.mappa;
        let genitore = genitore.filter(|g| !mappa.e_radice(*g));
        let scritti_nel_file = &mappa.effetti_dei_livelli.come_scritti;
        let mut corrente = genitore;
        let mut qui = Vec::new();
        while let Some(g) = corrente {
            if let Some(e) = mappa.del_nodo(g).and_then(|i| mappa.elemento(i)) {
                qui = scritti_nel_file.stili_da(&e.percorso);
                break;
            }
            corrente = self.gruppi_nuovi.get(&g).copied().flatten();
        }
        let mut fuori = Vec::new();
        for (i, (voce, ereditava)) in PITTURE.iter().zip(&era.pittura).enumerate() {
            let ereditava = ereditava.as_deref();
            if ereditava != self.pittura_dentro(genitore, i) {
                let valore = ereditava.unwrap_or(voce.predefinito);
                fuori.push((voce.nome, valore.to_string()));
            }
        }
        // Un'istanza non ha una pittura sua.
        let stessi_stili =
            era.stili.len() == qui.len() && era.stili.iter().zip(&qui).all(|(a, b)| a.uguale(b));
        if !stessi_stili || (tag == "use" && !fuori.is_empty()) {
            return Err(no(
                "un oggetto da copiare com'è scritto prende colori o stile dal gruppo in cui sta",
            ));
        }
        if tag == "image" {
            fuori.clear();
        }
        Ok(fuori)
    }

    /// Le ricette degli oggetti dentro `raw`, una copia con gli id `nuovi`.
    /// Ciò che tengono è nello spazio del loro elemento, che non è cambiato.
    fn ricette_dentro(
        &mut self,
        raw: &str,
        nuovi: &HashMap<String, String>,
        era: &ComEra<'_>,
    ) -> Result<(), Rifiuto> {
        let con_ricetta: HashMap<&str, Option<&str>> = nuovi
            .iter()
            .filter_map(|(prima, nuovo)| Some((nuovo.as_str(), era.ricette.get(prima)?.as_deref())))
            .collect();
        if con_ricetta.is_empty() {
            return Ok(());
        }
        for e in elementi(raw).into_iter().flatten() {
            let attr = attributi(raw, e.tratto.start).map(|x| x.1);
            let id = attr.as_ref().and_then(|a| crate::apertura::valore(a, "id"));
            let Some((id, ricetta)) = id.and_then(|id| Some((id, *con_ricetta.get(id)?))) else {
                continue;
            };
            let corpo = &raw[e.tratto.clone()];
            let ricetta = ricetta.and_then(|r| ricetta::Ricette::per_la_copia(r, id, corpo));
            let Some(ricetta) = ricetta else {
                return Err(no(
                    "un gruppo da copiare com'è scritto ha dentro un oggetto che non si sa copiare",
                ));
            };
            self.ricette.nuove.push(ricetta);
        }
        Ok(())
    }
}
