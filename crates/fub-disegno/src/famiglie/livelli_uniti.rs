//! Unire e appiattire i livelli senza cambiare il disegno. Il motore sposta i figli dei livelli uniti
//! nella destinazione e cancella i livelli svuotati, col loro aspetto; gli arrivati prendono quello
//! della destinazione. Qui un livello unito con un aspetto suo (l'opacità, la fusione, l'isolamento,
//! il filtro, la maschera, il ritaglio, la `transform`, l'occhio chiuso) resta come gruppo dei suoi
//! oggetti: nel file è lo stesso `<g>` senza `fub:layer` ([`crate::differenza`]). Se l'aspetto è
//! della destinazione, anche lei diventa un gruppo, dentro un livello nuovo col suo nome. Senza un
//! aspetto gli oggetti passano da soli.

use std::collections::HashSet;
use std::sync::Arc;

use fub_abi::PluginError;
use fub_scene::Role;
use serde_json::{json, Value};
use vectorcraft_doc::{Document, Node, NodeId, NodeKind};
use vectorcraft_geom::Affine;

use super::Tradotto;
use crate::apertura::Copia;

/// I comandi che portano gli oggetti di un livello in un altro e cancellano il primo.
pub(super) const UNISCONO: [&str; 2] = ["layer.merge", "layer.flatten"];

/// Appiattisci quando i livelli del file stanno nel livello del motore che sta per la radice (uno di
/// loro ha un aspetto, o qualcosa è fuori da ogni livello): il motore appiattirebbe in quello, cioè
/// non farebbe niente. I passi che fanno lo stesso coi livelli del file: via i nascosti, poi gli
/// altri e ciò che sta alla radice, meno la carta, uniti in quello della riga. `None` se il motore
/// fa da sé.
pub(super) fn appiattisci(
    id: &str,
    copia: &Copia,
    argomenti: &Value,
) -> Option<Vec<(&'static str, Value)>> {
    let mappa = &copia.mappa;
    let riga = argomenti.get("id").filter(|_| id == "layer.flatten")?;
    let riga = mappa.del_nodo(NodeId(riga.as_u64()?))?;
    let dove = mappa.risali(riga).last()?.nodo?;
    let radice = copia.documento.parent_of(dove)?;
    let (mut nascosti, mut uniti) = (Vec::new(), Vec::new());
    for n in copia.documento.node(radice)?.children()? {
        let e = mappa.del_nodo(n.id).and_then(|i| mappa.elemento(i));
        if n.id == dove || e.is_some_and(|e| e.ruolo == Role::Paper) {
            continue;
        }
        if n.is_layer() && !n.visible {
            nascosti.push(n.id.0);
        } else {
            uniti.push(n.id.0);
        }
    }
    let mut passi = Vec::new();
    if !nascosti.is_empty() {
        passi.push(("layer.delete", json!({ "ids": nascosti })));
    }
    if !uniti.is_empty() {
        uniti.push(dove.0);
        passi.push(("layer.merge", json!({ "ids": uniti })));
    }
    (!passi.is_empty()).then_some(passi)
}

/// Il documento `dopo` un'unione con l'aspetto dei livelli uniti al suo posto; `None` se nessun
/// aspetto è da tenere. Un errore se l'aspetto è di un livello attorno a uno solo dei due: lì
/// dentro restano altri oggetti, e non si può portare con sé.
pub(super) fn traduci(copia: &Copia, dopo: &Document) -> Result<Option<Tradotto>, PluginError> {
    let prima = &copia.documento;
    let Some((dove, figli)) = destinazione(prima, dopo) else {
        return Ok(None);
    };
    let Some(livello) = dopo.node(dove) else {
        return Ok(None);
    };
    let nascosto = (copia.mappa.del_nodo(dove)).is_some_and(|i| copia.mappa.nascosto(i));
    let fin_li = attorno(prima, dove);
    let mut pezzi: Vec<Pezzo> = Vec::new();
    for figlio in figli {
        let da = prima.parent_of(figlio.id).filter(|da| *da != dove);
        let Some(da) = da else {
            pezzi.push(Pezzo::solo(figlio, true));
            continue;
        };
        let fin_la = attorno(prima, da);
        let dentro = fin_la.contains(&dove);
        // Quelli che stanno attorno a uno solo dei due.
        let da_una_parte = (fin_la.iter().filter(|n| **n != dove && !fin_li.contains(n)))
            .chain(fin_li.iter().filter(|n| !fin_la.contains(n)));
        for n in da_una_parte {
            if ha_un_aspetto(copia, *n, nascosto) {
                return Err(PluginError::BadArgs(
                    "Uno di questi livelli sta in un livello con un aspetto suo, come l'opacità o un ritaglio: unendoli il disegno cambierebbe."
                        .into(),
                ));
            }
        }
        if !ha_un_aspetto(copia, da, nascosto) {
            pezzi.push(Pezzo::solo(figlio, dentro));
        } else if let Some(p) = pezzi.last_mut().filter(|p| p.da == Some(da)) {
            p.nodi.push(figlio.clone());
        } else {
            pezzi.push(Pezzo {
                da: Some(da),
                dentro,
                nodi: vec![figlio.clone()],
            });
        }
    }
    let da_fuori = pezzi.iter().any(|p| !p.dentro);
    let si_avvolge = da_fuori && ha_un_aspetto(copia, dove, true);
    if !si_avvolge && pezzi.iter().all(|p| p.da.is_none()) {
        return Ok(None);
    }
    let gruppo = |di: NodeId, figli: Vec<Arc<Node>>| {
        prima.node(di).map(|n| {
            let mut g = in_gruppo(n, figli);
            // In un livello nascosto basta l'occhio di quello.
            g.visible |= nascosto;
            Arc::new(g)
        })
    };
    let (mut nuovi, mut suoi, mut posto) = (Vec::new(), Vec::new(), None);
    for p in pezzi {
        let nodi = match p.da {
            Some(da) => gruppo(da, p.nodi).into_iter().collect(),
            None => p.nodi,
        };
        if si_avvolge && p.dentro {
            posto.get_or_insert(nuovi.len());
            suoi.extend(nodi);
        } else {
            nuovi.extend(nodi);
        }
    }
    let mut documento = dopo.clone();
    if !si_avvolge {
        if let Some(c) = documento.node_mut(dove).and_then(Node::children_mut) {
            *c = nuovi;
        }
        return Ok(Some(tradotto(documento)));
    }
    if let Some(posto) = posto {
        nuovi.splice(posto..posto, gruppo(dove, suoi));
    }
    let id = documento.alloc_id();
    let nome = (copia.mappa.del_nodo(dove))
        .and_then(|i| copia.mappa.elemento(i)?.livello.clone())
        .unwrap_or_else(|| copia.mappa.nome_libero());
    let NodeKind::Layer { color, .. } = &livello.kind else {
        return Ok(None);
    };
    let mut nuovo = Node::layer(id, &nome, *color);
    nuovo.visible = livello.visible;
    nuovo.locked = livello.locked;
    if let Some(c) = nuovo.children_mut() {
        *c = nuovi;
    }
    if let Some(al_suo_posto) = documento.node_mut(dove) {
        *al_suo_posto = nuovo;
    }
    for g in &mut documento.guides {
        if g.layer == Some(dove) {
            g.layer = Some(id);
        }
    }
    Ok(Some(tradotto(documento)))
}

/// Vero se l'unione nasconde qualcosa che si vedeva: la destinazione è un livello nascosto.
pub(super) fn nasconde(copia: &Copia, dopo: &Document) -> bool {
    let visti = |d: &Document| {
        fn cerca(n: &Node, out: &mut HashSet<NodeId>) {
            if n.visible {
                out.insert(n.id);
                n.children()
                    .into_iter()
                    .flatten()
                    .for_each(|c| cerca(c, out));
            }
        }
        let mut out = HashSet::new();
        d.layers.iter().for_each(|l| cerca(l, &mut out));
        out
    };
    let ora = visti(dopo);
    visti(&copia.documento)
        .iter()
        .any(|id| !ora.contains(id) && dopo.node(*id).is_some())
}

/// Dei figli della destinazione, uno o più di fila con lo stesso posto.
struct Pezzo {
    /// Il livello unito che li avvolge, se ha un aspetto.
    da: Option<NodeId>,
    /// Stavano già nella destinazione, anche in un suo sottolivello.
    dentro: bool,
    nodi: Vec<Arc<Node>>,
}

impl Pezzo {
    fn solo(nodo: &Arc<Node>, dentro: bool) -> Pezzo {
        Pezzo {
            da: None,
            dentro,
            nodi: vec![nodo.clone()],
        }
    }
}

fn tradotto(documento: Document) -> Tradotto {
    Tradotto {
        documento,
        perdite: Vec::new(),
    }
}

/// Il livello che ha preso gli oggetti degli altri, coi suoi figli di `dopo`.
fn destinazione<'a>(prima: &Document, dopo: &'a Document) -> Option<(NodeId, &'a Vec<Arc<Node>>)> {
    let mut trovata = None;
    dopo.walk(|n| {
        let arrivato = |c: &Arc<Node>| {
            dopo.node(c.id).is_some() && prima.parent_of(c.id).is_some_and(|p| p != n.id)
        };
        if trovata.is_none() && n.is_layer() {
            let figli = n.children().filter(|f| f.iter().any(arrivato));
            trovata = figli.map(|_| n.id);
        }
    });
    let dove = trovata?;
    Some((dove, dopo.node(dove)?.children()?))
}

/// I contenitori attorno a `nodo`.
fn attorno(d: &Document, nodo: NodeId) -> Vec<NodeId> {
    std::iter::successors(d.parent_of(nodo), |n| d.parent_of(*n)).collect()
}

/// Vero se il livello `nodo` cambia i suoi oggetti tutti insieme: fuori di lui non si vedrebbero
/// uguali. L'occhio chiuso non conta in una destinazione nascosta (`nascosto`).
fn ha_un_aspetto(copia: &Copia, nodo: NodeId, nascosto: bool) -> bool {
    let Some(n) = copia.documento.node(nodo) else {
        return false;
    };
    let scritto = (copia.mappa.del_nodo(nodo))
        .and_then(|i| copia.mappa.elemento(i))
        .is_some_and(|e| {
            let effetti = &copia.mappa.effetti_dei_livelli;
            effetti.del_livello(&e.percorso).is_some()
                || e.clip_path
                || e.propria != Some(Affine::IDENTITY)
        });
    let vuoto = Node::group(nodo, Vec::new());
    scritto
        || n.clips()
        || (!n.visible && !nascosto)
        || n.extras().mask.is_some()
        || n.appearance != vuoto.appearance
        || (n.opacity, n.blend, n.isolate) != (vuoto.opacity, vuoto.blend, vuoto.isolate)
        || (n.knockout, n.knockout_shape) != (vuoto.knockout, vuoto.knockout_shape)
}

/// Il livello `n` come gruppo di `figli`: lo stesso id e lo stesso aspetto. I suoi sottolivelli
/// diventano gruppi con lui, perché nel formato un livello non sta in un gruppo.
fn in_gruppo(n: &Node, figli: Vec<Arc<Node>>) -> Node {
    let mut g = n.clone();
    g.kind = NodeKind::Group {
        children: (figli.into_iter())
            .map(|c| match c.children().filter(|_| c.is_layer()) {
                Some(dentro) => Arc::new(in_gruppo(&c, dentro.clone())),
                None => c,
            })
            .collect(),
        clip: n.clips(),
    };
    g
}
