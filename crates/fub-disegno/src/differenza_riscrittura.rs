//! Un oggetto riscritto intero (tolto e rimesso, di solito col disegno
//! espanso e la ricetta) resta lo stesso oggetto per il resto del file.
//!
//! - **Lui e i suoi pezzi tengono id, `<title>` e `<desc>`**: chi li nomina,
//!   da fuori o da dentro (i capi di un connettore, un `<use>`), punta
//!   ancora all'oggetto giusto. Non ha dove tenerli un pezzo che
//!   l'esportazione non scrive: la forma che ritaglia, uno cotto in un
//!   altro.
//! - **Tengono anche ciò che il motore non sa** ([`crate::resto`]): la
//!   classe, i commenti, i nomi che un altro programma dà loro. Un pezzo che
//!   la scena non legge (con un `data-*`, una classe, un commento; un
//!   simbolo) si riconosce dal nome che il motore gli lascia o, se quello è
//!   un altro o manca, dal posto fra i fratelli. Un testo nel corpo è fatto
//!   di contorni: i suoi `<tspan>` stanno solo nella ricetta.
//! - **Un gruppo con dentro ciò che il motore non porta** (una forma senza
//!   riempimento né traccia, un gruppo vuoto) non si riscrive: il gesto si
//!   rifiuta ([`crate::perdite`]).
//! - **Restano fuori** i pezzi di una ricetta che non vale più: prendono id
//!   nuovi.
//! - **Il posto resta quello**, anche di un pezzo nascosto o di una guida;
//!   di un pezzo con un effetto l'id sta sulla forma dentro il filtro.
//! - **Le misure di una forma coi parametri** (`fub:geom`) vanno dove va la
//!   forma ([`crate::forma_mossa`]); se non la dicono più, resta un tracciato.
//! - **Un id che non è della forma di Fub** (`g1a2b3c4d`, `Cerchio-1`) un
//!   `add` non lo può dare: la scena lo vuole nuovo. Il gruppo nasce allora
//!   in fondo alla radice con id provvisori, dove il suo percorso si conosce;
//!   `ident` gli rende i suoi; un `move` lo porta al suo posto.

use super::*;
use crate::espansa::{attributo_fub, tratti, Forma, Pezzo, Riscritti, Stampo};
use crate::mappa::Titolo;
use fub_scene::{Item, Role};

impl Lavoro<'_> {
    /// `nodo`, che si riscrive, e gli oggetti dentro che il file aveva già.
    pub(super) fn riscritti_dentro(&self, nodo: &Node) -> Riscritti {
        let mut fuori = Riscritti::new();
        let Some(e) = self.copia.mappa.del_nodo(nodo.id) else {
            return fuori;
        };
        if let Some(prima) = self.copia.documento.node(nodo.id) {
            self.pezzo(prima, e, &mut fuori);
        }
        self.pezzi_entrati(nodo, &mut fuori);
        fuori
    }

    /// I pezzi di `n` che prima del gesto stavano fuori: anche loro restano gli
    /// stessi oggetti (`entrati` toglie i loro elementi di prima).
    fn pezzi_entrati(&self, n: &Node, fuori: &mut Riscritti) {
        let mappa = &self.copia.mappa;
        for c in n.children().into_iter().flatten() {
            let suo = mappa.del_nodo(c.id).filter(|i| {
                !fuori.contains_key(&c.id) && mappa.elemento(*i).is_some_and(|e| !e.ritaglia)
            });
            if let (Some(i), Some(prima)) = (suo, self.copia.documento.node(c.id)) {
                self.pezzo(prima, i, fuori);
                // I commenti prima di lui restano dov'era.
                if let Some(pezzo) = fuori.get_mut(&c.id) {
                    pezzo.resto.prima.clear();
                }
            }
            self.pezzi_entrati(c, fuori);
        }
    }

    /// Il pezzo `n`, che nel file è l'elemento `i`, e quelli dentro.
    fn pezzo(&self, n: &Node, i: usize, fuori: &mut Riscritti) {
        let mappa = &self.copia.mappa;
        let Some(e) = mappa.elemento(i) else { return };
        fuori.insert(
            n.id,
            Pezzo {
                id: e.id.clone(),
                titoli: scritti(mappa.titoli(&e.percorso)),
                resto: mappa.resto(&e.percorso),
                forma: e
                    .ctm()
                    .and_then(|ctm| Forma::di(n, &attributo_fub(n, "geom")?, ctm)),
            },
        );
        match e.id.as_deref().and_then(|id| mappa.corpo(id)) {
            Some(corpo) => self.pezzi_del_corpo(n, e, corpo, fuori),
            None => self.pezzi(n, i, &e.percorso, fuori),
        }
    }

    /// I figli di `n`, che nel file stanno dentro l'elemento `sopra`, o
    /// dentro l'estraneo `percorso` che sta in lui. Un oggetto del motore
    /// senza un suo elemento (il gruppo che l'importazione aggiunge) si
    /// attraversa.
    fn pezzi(&self, n: &Node, sopra: usize, percorso: &[usize], fuori: &mut Riscritti) {
        let mappa = &self.copia.mappa;
        let dal_posto = self.dal_posto(n, percorso);
        for c in n.children().into_iter().flatten() {
            let suo = mappa.del_nodo(c.id).or_else(|| {
                let i = mappa.dell_id(c.name.as_deref()?)?;
                (mappa.elemento(i)?.genitore == Some(sopra)).then_some(i)
            });
            match suo.and_then(|i| Some((i, mappa.elemento(i)?))) {
                Some((_, e)) if e.ritaglia => {}
                Some((i, _)) => self.pezzo(c, i, fuori),
                None => {
                    let suo = mappa
                        .dall_estraneo(c.id)
                        .or_else(|| dal_posto.get(&c.id).copied());
                    if let Some(t) = suo.and_then(|p| mappa.estraneo(p)) {
                        let pezzo = Pezzo {
                            id: t.id.clone(),
                            titoli: t.titoli.clone(),
                            resto: t.resto.clone(),
                            forma: None,
                        };
                        fuori.insert(c.id, pezzo);
                    }
                    self.pezzi(c, sopra, suo.unwrap_or(percorso), fuori)
                }
            }
        }
    }

    /// Gli estranei dentro `percorso` che il motore non chiama col loro id
    /// (non ne hanno, o un altro programma ha dato loro un nome): fra due
    /// fratelli riconosciuti, se gli oggetti sono tanti quanti gli elementi,
    /// sono quelli, nell'ordine.
    fn dal_posto<'a>(&'a self, n: &Node, percorso: &'a [usize]) -> HashMap<NodeId, &'a [usize]> {
        let mappa = &self.copia.mappa;
        let mut fuori = HashMap::new();
        let figli: Vec<&Node> = n
            .children()
            .into_iter()
            .flatten()
            .skip(usize::from(n.clips()))
            .map(|c| &**c)
            .collect();
        let noti: HashSet<&[usize]> = figli
            .iter()
            .filter_map(|c| mappa.dall_estraneo(c.id))
            .collect();
        let liberi: Vec<&[usize]> = mappa
            .estranei_in(percorso)
            .filter(|p| !noti.contains(p))
            .collect();
        if liberi.is_empty() {
            return fuori;
        }
        let posto = |c: &Node| {
            let suo = mappa.dall_estraneo(c.id).or_else(|| {
                let i = mappa.del_nodo(c.id)?;
                Some(mappa.elemento(i)?.percorso.as_slice())
            })?;
            (suo.len() == percorso.len() + 1 && suo.starts_with(percorso))
                .then(|| suo[percorso.len()])
        };
        // Da dove comincia il tratto aperto; `None` se non si sa.
        let mut da = Some(0);
        let mut tratto: Vec<&Node> = Vec::new();
        let mut chiudi = |tratto: &mut Vec<&Node>, da: Option<usize>, a: Option<usize>| {
            let nodi = std::mem::take(tratto);
            let (Some(da), Some(a)) = (da, a) else { return };
            let suoi = liberi
                .iter()
                .filter(|p| (da..a).contains(&p[percorso.len()]));
            let suoi: Vec<&[usize]> = suoi.copied().collect();
            let stesso_tipo = |(c, p): (&&Node, &&[usize])| {
                let testo = mappa.estraneo(p).is_some_and(|t| t.tag == "text");
                testo == matches!(c.kind, NodeKind::Text(_))
            };
            if suoi.len() == nodi.len() && nodi.iter().zip(&suoi).all(stesso_tipo) {
                fuori.extend(nodi.iter().map(|c| c.id).zip(suoi));
            }
        };
        for c in figli {
            match posto(c) {
                Some(k) => {
                    chiudi(&mut tratto, da, Some(k));
                    da = Some(k + 1);
                }
                None if self.ha_un_elemento(c) => {
                    chiudi(&mut tratto, da, None);
                    da = None;
                }
                None => tratto.push(c),
            }
        }
        chiudi(&mut tratto, da, Some(usize::MAX));
        fuori
    }

    /// Vero se `n`, o un oggetto dentro, si riconosce nel file.
    fn ha_un_elemento(&self, n: &Node) -> bool {
        let mappa = &self.copia.mappa;
        mappa.del_nodo(n.id).is_some()
            || mappa.dall_estraneo(n.id).is_some()
            || n.children()
                .into_iter()
                .flatten()
                .any(|c| self.ha_un_elemento(c))
    }

    /// I pezzi di un oggetto con la ricetta: nel file sono gli elementi del
    /// suo corpo espanso. Lo stesso oggetto espanso di nuovo, com'era, ha gli
    /// elementi agli stessi posti, e dice di quale pezzo è ciascuno; se non
    /// li ha, i pezzi prendono id nuovi.
    fn pezzi_del_corpo(&self, n: &Node, e: &Elemento, corpo: &str, fuori: &mut Riscritti) {
        let mut numerati = Vec::new();
        numera(n, &mut numerati);
        let segni: Riscritti = numerati
            .iter()
            .enumerate()
            .map(|(k, n)| {
                let pezzo = Pezzo {
                    id: Some(format!("k{k}")),
                    ..Pezzo::default()
                };
                (*n, pezzo)
            })
            .collect();
        let Some(locale) = e.ctm_genitore.map(|m| m.inverse()) else {
            return;
        };
        let Some(del_file) = tratti(corpo) else {
            return;
        };
        let come_ora = |mut stampo: Stampo| {
            let mut conta = 0;
            let raw = stampo.corpo(n, locale, "corpo", &segni, &mut |specie| {
                conta += 1;
                Ok(format!("{}{conta:08}", specie.prefisso()))
            });
            let di_nuovo = tratti(&raw.ok()??)?;
            let uguali = di_nuovo.len() == del_file.len()
                && di_nuovo
                    .iter()
                    .zip(&del_file)
                    .all(|(a, b)| a.percorso == b.percorso && stesso_disegno(&a.tag, &b.tag));
            uguali.then_some(di_nuovo)
        };
        let stampo = || Stampo::di(&self.copia.documento, self.copia.radice);
        let Some(di_nuovo) = come_ora(stampo()).or_else(|| come_ora(stampo().di_prima())) else {
            return;
        };
        if let (Some(pezzo), Some(intero)) = (fuori.get_mut(&n.id), del_file.first()) {
            pezzo.resto.coda.clone_from(&intero.resto.coda);
        }
        for (segnato, nel_file) in di_nuovo.iter().zip(del_file) {
            let numero = segnato.id.as_deref().and_then(|id| id.strip_prefix('k'));
            let nodo = numero
                .and_then(|k| k.parse::<usize>().ok())
                .and_then(|k| numerati.get(k));
            if let Some(nodo) = nodo {
                // Il motore tiene le misure di prima della ricetta: quelle di
                // ora le dice il corpo, nello spazio del genitore.
                let forma = nel_file.geom.as_deref().and_then(|geom| {
                    Forma::di(self.copia.documento.node(*nodo)?, geom, e.ctm_genitore?)
                });
                fuori.insert(
                    *nodo,
                    Pezzo {
                        id: nel_file.id,
                        titoli: nel_file.titoli,
                        resto: self.copia.mappa.resto_sicuro(&nel_file.resto),
                        forma,
                    },
                );
            }
        }
    }

    /// I titoli di `e`, come figli di un `elem`.
    pub(super) fn titoli_dell_elemento(&self, e: &Elemento) -> Vec<Value> {
        in_elem(self.copia.mappa.titoli(&e.percorso))
    }
}

/// `titoli` come figli di un `elem`.
pub(super) fn in_elem(titoli: &[Titolo]) -> Vec<Value> {
    titoli
        .iter()
        .map(|t| json!({ "tag": t.tag, "attrs": {}, "text": t.testo }))
        .collect()
}

fn scritti(titoli: &[Titolo]) -> String {
    titoli.iter().map(|t| t.scritto.as_str()).collect()
}

/// Vero se due elementi di un corpo possono essere lo stesso oggetto: una
/// forma si scrive col suo tag o come `<path>`, e i corpi non sono tutti
/// dello stesso Fub.
fn stesso_disegno(a: &str, b: &str) -> bool {
    let forma = |t: &str| {
        matches!(
            t,
            "path" | "line" | "polyline" | "polygon" | "rect" | "circle" | "ellipse"
        )
    };
    a == b || (forma(a) && forma(b))
}

/// Gli oggetti dentro `n`, dal primo all'ultimo.
pub(super) fn numera(n: &Node, fuori: &mut Vec<NodeId>) {
    for c in n.children().into_iter().flatten() {
        fuori.push(c.id);
        numera(c, fuori);
    }
}

/// Un elemento di un corpo: il percorso dal corpo (`[]` è lui), il tag, l'id.
type DelCorpo = (Vec<usize>, String, String);

/// Gli elementi con un id che la scena legge nel corpo `raw`, gli oggetti e
/// non le risorse.
fn elementi_del_corpo(raw: &str) -> Vec<DelCorpo> {
    let intero = format!(
        r#"<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="{}" fub:version="1">{raw}</svg>"#,
        fub_scene::FUB_NS
    );
    let Ok(scena) = fub_scene::read(&intero) else {
        return Vec::new();
    };
    let elementi = scena.items.into_iter().filter_map(|item| match item {
        Item::Element(e) if !matches!(e.role, Role::Defs | Role::Resource) => Some(e),
        _ => None,
    });
    elementi
        .filter_map(|e| Some((e.path.get(1..)?.to_vec(), e.tag.to_string(), e.id?)))
        .collect()
}

/// Rende agli oggetti riscritti gli id che un `add` non può dare: vedi
/// l'inizio del modulo. `ops` sono le operazioni del gesto, tutte.
pub(super) fn con_gli_id_di_prima(mappa: &Mappa, ops: Vec<Value>) -> Result<Vec<Value>, Rifiuto> {
    // Quanti figli elemento ha la radice a questo punto delle operazioni.
    let mut figli = mappa.figli_della_radice;
    let mut dati: HashSet<String> = HashSet::new();
    let mut fuori = Vec::with_capacity(ops.len());
    for mut op in ops {
        let nome = op["op"].as_str().unwrap_or_default().to_string();
        let in_radice = op["parent"] == "#root";
        if matches!(nome.as_str(), "remove" | "move") && della_radice(mappa, &op["target"]) {
            figli = figli.saturating_sub(1);
        }
        if nome == "move" && in_radice {
            figli += 1;
        }
        if nome != "add" {
            fuori.push(op);
            continue;
        }
        let (raw, lista) = match (op["raw"].as_str(), op["elem"]["attrs"]["id"].as_str()) {
            (Some(raw), _) => (true, elementi_del_corpo(raw)),
            (None, Some(id)) => {
                let tag = op["elem"]["tag"].as_str().unwrap_or_default();
                (false, vec![(Vec::new(), tag.to_string(), id.to_string())])
            }
            _ => (false, Vec::new()),
        };
        let attrs = &op["elem"]["attrs"];
        let specie = match attrs["fub:role"].as_str() {
            Some("board") => Specie::Tavola,
            Some("paper") => Specie::Carta,
            _ if attrs.get("fub:layer").is_some() => Specie::Livello,
            _ => Specie::Oggetto,
        };
        let da_rendere: Vec<DelCorpo> = lista
            .into_iter()
            .filter(|(_, _, id)| mappa.id_preso(id) && !id::e_nuovo(id, specie))
            .collect();
        if da_rendere.is_empty() {
            if in_radice {
                figli += match op["raw"].as_str().and_then(tratti) {
                    Some(t) => t.iter().filter(|t| t.percorso.len() == 1).count(),
                    None => 1,
                };
            }
            fuori.push(op);
            continue;
        }
        let mut provvisori: HashMap<String, String> = HashMap::new();
        for (_, _, id) in &da_rendere {
            let nuovo = id::nuovo(Specie::Oggetto, &|n| mappa.id_preso(n) || dati.contains(n))
                .ok_or_else(|| no("nessun id nuovo libero"))?;
            dati.insert(nuovo.clone());
            provvisori.insert(id.clone(), nuovo);
        }
        if raw {
            let testo = op["raw"].as_str().unwrap_or_default();
            op["raw"] = json!(crate::espansa::solo_gli_id(testo, &provvisori));
        } else {
            let id = op["elem"]["attrs"]["id"].as_str().unwrap_or_default();
            op["elem"]["attrs"]["id"] = json!(provvisori[id]);
        }
        let (parent, pos) = (op["parent"].take(), op["pos"].take());
        op["parent"] = json!("#root");
        op["pos"] = json!({ "last": true });
        fuori.push(op);
        let intero = da_rendere
            .iter()
            .find(|(percorso, _, _)| percorso.is_empty())
            .map(|(_, _, id)| id.clone());
        // Con un id già di Fub l'intero si trova con quello.
        let intero = match intero {
            Some(id) => id,
            None => fuori
                .last()
                .and_then(|op| crate::apertura::attributi(op["raw"].as_str()?, 0))
                .and_then(|(_, attr)| Some(attr.into_iter().find(|a| a.nome == "id")?.valore))
                .ok_or_else(|| no("un oggetto riscritto senza id"))?,
        };
        for (percorso, tag, id) in da_rendere {
            let percorso: Vec<usize> = std::iter::once(figli).chain(percorso).collect();
            fuori.push(json!({ "op": "ident", "path": percorso, "tag": tag, "id": null }));
            fuori.push(json!({ "op": "ident", "path": percorso, "tag": tag, "id": id }));
        }
        fuori.push(json!({ "op": "move", "target": intero, "parent": parent, "pos": pos }));
        if in_radice {
            figli += 1;
        }
    }
    Ok(fuori)
}

/// Vero se il bersaglio di un `remove` o di un `move` è un figlio della
/// radice.
fn della_radice(mappa: &Mappa, target: &Value) -> bool {
    match target.as_str() {
        Some(id) => mappa
            .dell_id(id)
            .and_then(|i| mappa.elemento(i))
            .is_some_and(|e| e.percorso.len() == 1),
        None => target["path"].as_array().is_some_and(|p| p.len() == 1),
    }
}
