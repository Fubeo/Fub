//! La maschera e il filtro di un livello nuovo che è la copia di un livello
//! del file (Duplica livello). Il motore ne tiene una traduzione, che non si
//! riscrive: la copia riprende gli attributi dell'originale, con una
//! definizione sua se quella è privata, con la stessa se è condivisa o di un
//! altro programma (formato delle risorse, §7).

use std::collections::HashMap;
use std::sync::Arc;

use serde_json::{json, Map, Value};
use vectorcraft_doc::{Node, NodeId};
use vectorcraft_geom::Affine;

use super::com_era::{ComErano, Uso};
use super::{no, scrivi_matrice, Lavoro, Rifiuto};
use crate::effetti_dei_livelli::rivolto;
use crate::id::Specie;

impl Lavoro<'_> {
    /// Mette in `attrs`, gli attributi del livello nuovo `l` dentro
    /// `genitore`, la maschera e il filtro dell'originale.
    ///
    /// Valgono nello spazio del livello e, nelle unità del riquadro, su ciò
    /// che contiene: la copia tiene la `transform` dell'originale, che senza
    /// di loro passa ai suoi oggetti ([`Lavoro::spazi_dei_nuovi`]).
    /// Una maschera o un effetto che l'originale non spiega si rifiuta, per
    /// non perderlo in silenzio.
    pub(super) fn effetti_del_livello_nuovo(
        &mut self,
        l: &Node,
        genitore: Option<NodeId>,
        attrs: &mut Map<String, Value>,
    ) -> Result<(), Rifiuto> {
        let del_motore = |n: &Node| (n.extras().mask.is_some(), !n.appearance.effects.is_empty());
        let copia = self.copia;
        let suo = self
            .originale(l)
            .and_then(|e| Some((e, copia.documento.node(e.nodo?)?)))
            .filter(|(_, prima)| del_motore(prima) == del_motore(l))
            .and_then(|(e, _)| {
                let effetti = copia.mappa.effetti_dei_livelli.del_livello(&e.percorso)?;
                Some((effetti, e.ctm_genitore, e.propria, e.ctm()))
            });
        let Some((effetti, sopra, propria, ctm)) = suo else {
            if del_motore(l) != (false, false) {
                return Err(no(
                    "la maschera o l'effetto del livello nuovo non viene da un livello del file",
                ));
            }
            return Ok(());
        };
        let spazio = self.matrice_del_genitore(genitore)?;
        let (Some(ctm), true) = (ctm, spazio.inverse().is_finite()) else {
            return Err(no("una transform del livello non si legge"));
        };
        if sopra == Some(spazio) {
            if let Some(t) = &effetti.transform {
                attrs.insert("transform".into(), json!(t));
            }
        } else {
            let t = spazio.inverse() * ctm;
            if t != Affine::IDENTITY {
                attrs.insert("transform".into(), json!(scrivi_matrice(t)));
            }
        }
        if propria != Some(Affine::IDENTITY) || sopra != Some(spazio) {
            self.spazi_dei_nuovi.insert(l.id, ctm);
        }
        let mut copiate = HashMap::new();
        for (nome, valore) in &effetti.scritti {
            if *nome == "filter" && l.clips() && self.busta_del_filtro(l).is_none() {
                // Nel motore non c'è un effetto da riscrivere, o sta in un
                // gruppo fra i figli, che se lo porta: qui sarebbe doppio.
                continue;
            }
            let valore = self.con_le_sue_risorse(nome, valore, &mut copiate, None)?;
            attrs.insert((*nome).into(), json!(valore));
        }
        Ok(())
    }

    /// Gli oggetti del livello nuovo `l` da scrivere: senza la forma che
    /// ritaglia, quelli nella busta del filtro al posto suo, e senza le punte
    /// delle linee copiate.
    pub(super) fn figli_del_livello_nuovo<'n>(
        &self,
        l: &'n Node,
    ) -> Result<Vec<&'n Arc<Node>>, Rifiuto> {
        let (da, forma) = match self.busta_del_filtro(l) {
            Some(busta) => (busta, false),
            None => (l, l.clips()),
        };
        let figli = da.children().into_iter().flatten();
        self.senza_le_punte(figli.skip(usize::from(forma)).collect())
    }

    /// Il gruppo che il motore mette dentro la copia `l` di un livello col
    /// ritaglio e col filtro: SVG filtra prima di ritagliare, e l'effetto va
    /// su ciò che è ritagliato. Nel file non c'è: il filtro è del livello.
    fn busta_del_filtro<'n>(&self, l: &'n Node) -> Option<&'n Node> {
        let e = self.originale(l).filter(|_| l.clips())?;
        let effetti = self
            .copia
            .mappa
            .effetti_dei_livelli
            .del_livello(&e.percorso)?;
        effetti.scritti.iter().find(|(nome, _)| *nome == "filter")?;
        let prima = busta(self.copia.documento.node(e.nodo?)?)?;
        busta(l).filter(|_| self.elemento(prima.id).is_none())
    }

    /// `valore` dell'attributo `nome` rivolto alle copie delle risorse private
    /// che usa, fatte qui; `copiate` dice quelle che la copia ha già. Ciò che
    /// viene dagli `appunti` rimette nel file anche le condivise che non ci
    /// sono più.
    pub(super) fn con_le_sue_risorse(
        &mut self,
        nome: &str,
        valore: &str,
        copiate: &mut HashMap<String, String>,
        appunti: Option<&ComErano>,
    ) -> Result<String, Rifiuto> {
        let usate = std::cell::RefCell::new(Vec::new());
        rivolto(nome, valore, &|id| {
            usate.borrow_mut().push(id.to_string());
            None
        });
        for id in usate.into_inner() {
            if copiate.contains_key(&id) {
                continue;
            }
            let (elem, torna) = match self.uso_della_risorsa(&id, appunti) {
                Uso::Resta => continue,
                Uso::Nuova(elem) => (elem, false),
                Uso::Torna(elem) => (elem, true),
                Uso::Persa => {
                    return Err(no("una risorsa dell'originale nel file non c'è più"));
                }
            };
            let Some(mut elem) = elem else {
                return Err(no(
                    "una maschera o un filtro dell'originale non si sa copiare",
                ));
            };
            // Gli id dentro prima dei rimandi: una risorsa può usare un suo pezzo.
            self.id_dentro(&mut elem, copiate, torna)?;
            self.rivolgi(&mut elem, copiate, appunti)?;
            // Dopo quelle che usa: la scena vuole la risorsa prima di chi la usa.
            self.sfumature.push(elem);
        }
        Ok(rivolto(nome, valore, &|id| copiate.get(id).cloned()))
    }

    /// Un id nuovo a `elem`, se ne ha uno, e ai suoi figli; lo stesso di prima
    /// se `torna` nel file.
    fn id_dentro(
        &mut self,
        elem: &mut Value,
        copiate: &mut HashMap<String, String>,
        torna: bool,
    ) -> Result<(), Rifiuto> {
        if let Some(id) = elem["attrs"]["id"].as_str().map(str::to_string) {
            let nuovo = match torna {
                false => self.id_nuovo(Specie::Risorsa)?,
                true if self.copia.mappa.id_preso(&id) || !self.dati.insert(id.clone()) => {
                    return Err(no("l'id di una risorsa da rimettere è di un'altra"));
                }
                true => id.clone(),
            };
            elem["attrs"]["id"] = json!(nuovo);
            copiate.insert(id, nuovo);
        }
        for figlio in figli(elem) {
            self.id_dentro(figlio, copiate, torna)?;
        }
        Ok(())
    }

    /// Rivolge alle copie i rimandi di `elem` e dei suoi figli.
    fn rivolgi(
        &mut self,
        elem: &mut Value,
        copiate: &mut HashMap<String, String>,
        appunti: Option<&ComErano>,
    ) -> Result<(), Rifiuto> {
        for (nome, v) in attributi_di(elem) {
            if let Some(valore) = v.as_str() {
                *v = json!(self.con_le_sue_risorse(nome, valore, copiate, appunti)?);
            }
        }
        for figlio in figli(elem) {
            self.rivolgi(figlio, copiate, appunti)?;
        }
        Ok(())
    }
}

/// Il gruppo con un effetto che è tutto ciò che `n` ritaglia.
fn busta(n: &Node) -> Option<&Node> {
    let [_, dentro] = n.children()?.as_slice() else {
        return None;
    };
    (!dentro.clips() && !dentro.appearance.effects.is_empty() && dentro.children().is_some())
        .then_some(&**dentro)
}

/// I figli di `elem`. Con `elem["children"]` un testo, che non ne ha, ne
/// prenderebbe un `null`.
fn figli(elem: &mut Value) -> impl Iterator<Item = &mut Value> {
    let figli = elem.get_mut("children").and_then(Value::as_array_mut);
    figli.into_iter().flatten()
}

fn attributi_di(elem: &mut Value) -> impl Iterator<Item = (&String, &mut Value)> {
    let attrs = elem.get_mut("attrs").and_then(Value::as_object_mut);
    attrs.into_iter().flatten()
}
