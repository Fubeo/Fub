//! I livelli senza oggetti: l'import del motore li salta, e qui tornano.

use std::collections::HashSet;
use std::sync::Arc;

use fub_scene::Role;
use vectorcraft_doc::{Document, LayerColor, Node};

use crate::mappa::Elemento;

/// I livelli di Fub che l'import non porta nel motore diventano livelli
/// vuoti del motore con il loro nome, perché ci si possa disegnare: il
/// lettore SVG del motore toglie i gruppi senza figli, e un disegno nuovo
/// comincia proprio con un livello vuoto. Solo i livelli sotto la radice;
/// ognuno va sotto il livello del motore del primo livello di Fub che lo
/// segue, se c'è, altrimenti in cima. Uno nascosto resta nascosto, e
/// l'opacità, la fusione e l'isolamento sono quelli del file, come
/// l'import fa per un livello pieno; quelli bloccati li blocca
/// [`crate::mappa::Mappa::nuova`].
pub(crate) fn aggiungi(elementi: &[Elemento], doc: &mut Document) {
    let mut livelli: Vec<&Elemento> = elementi
        .iter()
        .filter(|e| e.ruolo == Role::Layer && e.genitore.is_none() && e.motivo.is_none())
        .collect();
    livelli.sort_by(|a, b| a.percorso.cmp(&b.percorso));
    let mut nomi: HashSet<String> = HashSet::new();
    doc.walk(|n| {
        if let Some(nome) = &n.name {
            nomi.insert(nome.clone());
        }
    });
    for (i, e) in livelli.iter().enumerate() {
        if nomi.contains(&e.nome) {
            continue;
        }
        let sopra = livelli[i + 1..].iter().find_map(|s| {
            doc.layers
                .iter()
                .position(|l| l.name.as_deref() == Some(s.nome.as_str()))
        });
        let mut livello = Node::layer(doc.alloc_id(), &e.nome, LayerColor::Preset(0));
        livello.visible = !e.nascosto;
        if let Some(scritta) = &e.pittura.trasparenza {
            scritta.sul_nodo(&mut livello);
        }
        let livello = Arc::new(livello);
        match sopra {
            Some(j) => doc.layers.insert(j, livello),
            None => doc.layers.push(livello),
        }
        nomi.insert(e.nome.clone());
    }
}

/// Senza la carta, un disegno di soli livelli vuoti (un disegno nuovo) non
/// ha niente da importare, e l'import fa un livello vuoto suo che starebbe
/// per la radice accanto ai livelli di Fub di [`aggiungi`]: si toglie,
/// così il primo oggetto disegnato va nel livello di Fub e la cima del
/// motore è quella del file. Si toglie solo un livello vuoto che non viene
/// da un elemento di Fub, e solo se resta almeno un livello.
pub(crate) fn cima_via(elementi: &[Elemento], doc: &mut Document) {
    let di_fub: HashSet<&str> = elementi.iter().map(|e| e.nome.as_str()).collect();
    let estraneo = |l: &Arc<Node>| {
        l.children().is_some_and(|c| c.is_empty())
            && !l.name.as_deref().is_some_and(|n| di_fub.contains(n))
    };
    if doc.layers.iter().any(|l| !estraneo(l)) {
        doc.layers.retain(|l| !estraneo(l));
    }
}
