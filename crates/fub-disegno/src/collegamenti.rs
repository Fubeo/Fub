//! I collegamenti (`a` con un `href`) che un comando o uno strumento
//! toglierebbe senza dirlo.
//!
//! Il motore tiene l'indirizzo sul gruppo fatto dall'`a`. Chi consuma gli
//! oggetti scelti e ne mette uno nuovo al loro posto (Elaborazione tracciati,
//! Crea tracciato composto, Crea pittura dinamica…) non sa a chi darlo, e
//! l'indirizzo se ne andrebbe dal file. La regola guarda il documento prima e
//! dopo, non una lista di comandi che fondono: uno nuovo è già coperto.
//!
//! Se il risultato finisce dentro il collegamento, l'indirizzo c'è ancora e il
//! comando va avanti.

use std::collections::BTreeSet;
use std::sync::Arc;

use vectorcraft_doc::{Document, Node, NodeId, NodeKind};
use vectorcraft_tools::builder::is_live_paint;

/// I comandi che tolgono un collegamento di proposito: cancellano gli oggetti
/// scelti, un livello o i livelli nascosti, o sciolgono il collegamento
/// (Separa).
const LO_TOLGONO: [&str; 5] = [
    "edit.clear",
    "edit.cut",
    "layer.delete",
    "layer.flatten",
    "object.ungroup",
];

/// I comandi e gli strumenti che cancellano una zona del foglio: una forma
/// coperta tutta se ne va, e il suo collegamento resta senza oggetti come con
/// Elimina.
const CANCELLANO_UNA_ZONA: [&str; 6] = [
    "eraser",
    "path.eraseRegion",
    "path.eraseSegments",
    "path.rectCut",
    "pathEraser",
    "rectCut",
];

/// Il comando o lo strumento `id`, passando da `prima` a `dopo`, ha consumato
/// un collegamento: qualcosa di nuovo ha preso il posto dei suoi oggetti, e
/// l'indirizzo non c'è più, o è rimasto su un collegamento vuoto. Chi cancella
/// soltanto, o sposta gli oggetti altrove, non ne consuma.
pub(crate) fn perso(id: &str, prima: &Arc<Document>, dopo: &Arc<Document>) -> bool {
    if Arc::ptr_eq(prima, dopo) || LO_TOLGONO.contains(&id) {
        return false;
    }
    // Quasi nessun disegno ha collegamenti: gli altri costano una visita sola.
    let mut ce_ne_sono = false;
    ogni_nodo(prima, &mut |n| ce_ne_sono |= n.url().is_some());
    if !ce_ne_sono {
        return false;
    }
    let mut collegamenti = Vec::new();
    let mut foglie = BTreeSet::new();
    let mut di_prima = BTreeSet::new();
    ogni_nodo(prima, &mut |n| {
        di_prima.insert(n.id);
        if foglia(n) {
            foglie.insert(std::ptr::from_ref(n));
        }
        if n.url().is_some() && !vuoto(n) {
            collegamenti.push(n);
        }
    });
    if collegamenti.is_empty() {
        return false;
    }
    let mut vivi = BTreeSet::new();
    let mut pieni = BTreeSet::new();
    let mut vuoti = BTreeSet::new();
    let mut nuovi = BTreeSet::new();
    // Una tavola fatta da un oggetto è qualcosa di nuovo al suo posto.
    let mut qualcosa_di_nuovo = dopo.artboards.len() > prima.artboards.len();
    ogni_nodo(dopo, &mut |n| {
        vivi.insert(n.id);
        qualcosa_di_nuovo |= foglia(n) && !foglie.contains(&std::ptr::from_ref(n));
        let Some(url) = n.url() else { return };
        if vuoto(n) {
            vuoti.insert((n.id, url));
        } else {
            pieni.insert((n.id, url));
            if !di_prima.contains(&n.id) {
                nuovi.insert(url);
            }
        }
    });
    qualcosa_di_nuovo
        && collegamenti.into_iter().any(|n| {
            let Some(url) = n.url() else { return false };
            if pieni.contains(&(n.id, url)) || nuovi.contains(url) {
                return false;
            }
            !vuoti.contains(&(n.id, url))
                || !(CANCELLANO_UNA_ZONA.contains(&id) || dentro_vive(n, &vivi))
        })
}

fn vuoto(nodo: &Node) -> bool {
    nodo.children().is_some_and(|figli| figli.is_empty())
}

/// Un oggetto che si disegna da sé: non contiene altri oggetti, o li ha fusi.
fn foglia(nodo: &Node) -> bool {
    nodo.children().is_none() || si_scrive_fuso(nodo)
}

/// Almeno un oggetto di `collegamento` c'è ancora, da un'altra parte.
fn dentro_vive(collegamento: &Node, vivi: &BTreeSet<NodeId>) -> bool {
    let mut vive = false;
    visita(collegamento, &mut |n| {
        vive |= n.id != collegamento.id && vivi.contains(&n.id);
    });
    vive
}

/// Ogni oggetto del documento, anche nelle maschere di opacità e nei simboli;
/// non quelli dentro un oggetto che il file scrive con il solo risultato
/// ([`si_scrive_fuso`]): lì un collegamento non è più nel disegno.
fn ogni_nodo<'a>(documento: &'a Document, f: &mut dyn FnMut(&'a Node)) {
    for livello in &documento.layers {
        visita(livello, f);
    }
    for simbolo in &documento.symbols {
        visita(&simbolo.art, f);
    }
}

fn visita<'a>(nodo: &'a Node, f: &mut dyn FnMut(&'a Node)) {
    f(nodo);
    if let Some(maschera) = nodo.extras().mask.as_deref() {
        visita(&maschera.art, f);
    }
    if !si_scrive_fuso(nodo) {
        for figlio in nodo.children().into_iter().flatten() {
            visita(figlio, f);
        }
    }
}

/// Un tracciato composto, una forma composta, una pittura dinamica o un gruppo
/// di Shaper: gli oggetti di partenza restano, al più, nella ricetta.
fn si_scrive_fuso(nodo: &Node) -> bool {
    matches!(nodo.kind, NodeKind::Compound { .. })
        || nodo.is_compound_shape()
        || nodo.extras().shaper.is_some()
        || is_live_paint(nodo)
}
