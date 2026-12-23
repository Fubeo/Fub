//! L'`.odt` di prima contro l'`.odt` di dopo, senza passare dal pacchetto.
//!
//! La rilettura confronta il file nuovo col pacchetto, e il pacchetto nasce
//! dallo stesso importatore: ciò che lui legge male passerebbe. Qui i due file
//! si guardano l'uno contro l'altro, paragrafo per paragrafo:
//!
//! - ogni voce mostra il numero del pacchetto; una che nel pacchetto non ha
//!   cambiato numero mostra quello che aveva nel file;
//! - ogni paragrafo sta nella sezione di prima, e uno aggiunto fra due sezioni
//!   non sta in nessuna delle due;
//! - il tag di un elenco, di una voce o di una sezione di cui non è cambiato
//!   niente è lo stesso, byte per byte;
//! - nessun `text:continue-list` nomina un elenco che non c'è.

use std::collections::{HashMap, HashSet};

use super::super::numeri::{self, Conti, Mostrata};
use super::super::write::struttura::{Contenitore, Uscita};
use super::super::xml::{NodeId, Tree};
use super::super::Doc;
use super::{celle_di, Aperto, Guasto, Posto, Rifiuto, Riscritto};
use crate::RichError;

/// Un paragrafo del file nuovo, e quello di prima da cui viene.
struct Passo {
    prima: Option<NodeId>,
    dopo: NodeId,
    /// Aggiunto fra due che ci sono ancora.
    libero: bool,
    docx: Posto,
}

/// I paragrafi di un documento nell'ordine, come li vuole chi salva.
type Fila = Vec<(Option<NodeId>, bool, Posto)>;

fn fila(
    tree: &Tree,
    contenitore: &Contenitore,
    cambi: &HashMap<NodeId, &Riscritto>,
    out: &mut Fila,
) {
    let blocco = |nodo: Option<NodeId>, libero: bool, docx: &Posto, out: &mut Fila| {
        let Some(tabella) = nodo.filter(|&id| tree.name(id) == "table:table") else {
            out.push((nodo, libero, docx.clone()));
            return;
        };
        for cella in celle_di(tree, tabella).into_iter().flatten() {
            fila(tree, &Contenitore::cella(tree, cella), cambi, out);
        }
    };
    let Some(cambio) = cambi.get(&contenitore.nodo) else {
        for pezzo in contenitore.pezzi.iter().filter(|p| p.nodo.is_some()) {
            blocco(pezzo.nodo, false, &Posto::new(), out);
        }
        return;
    };
    let nodo = |p: usize| cambio.contenitore.pezzi[p].nodo;
    for (uscita, docx) in cambio.uscite.iter().zip(&cambio.posti) {
        match uscita {
            Uscita::Resta(p) => blocco(nodo(*p), false, docx, out),
            Uscita::Scritta(s) => {
                let suo = (s.posto.and_then(nodo)).or(s.forma.da.filter(|_| s.forma.propria));
                out.push((suo, s.libera, docx.clone()));
            }
        }
    }
}

/// Dove sta un paragrafo.
#[derive(Clone, Default)]
struct Luogo {
    /// Le sezioni che lo contengono, col numero d'ordine nel documento.
    sezioni: Vec<usize>,
    /// Gli elenchi e le voci.
    catena: Vec<(NodeId, NodeId)>,
}

/// Il luogo di ogni paragrafo, le sezioni e gli elenchi nell'ordine.
struct Pianta {
    luoghi: HashMap<NodeId, Luogo>,
    sezioni: Vec<NodeId>,
    elenchi: Vec<NodeId>,
}

fn pianta(tree: &Tree) -> Pianta {
    fn scendi(tree: &Tree, id: NodeId, qui: &mut Luogo, out: &mut Pianta) {
        for (figlio, e) in tree.elements(id) {
            match e.name.as_str() {
                "text:p" | "text:h" => {
                    out.luoghi.insert(figlio, qui.clone());
                }
                "text:section" => {
                    qui.sezioni.push(out.sezioni.len());
                    out.sezioni.push(figlio);
                    scendi(tree, figlio, qui, out);
                    qui.sezioni.pop();
                }
                "text:list" => {
                    out.elenchi.push(figlio);
                    for (voce, _) in tree.elements(figlio) {
                        qui.catena.push((figlio, voce));
                        scendi(tree, voce, qui, out);
                        qui.catena.pop();
                    }
                }
                "table:table-cell" => {
                    let catena = std::mem::take(&mut qui.catena);
                    scendi(tree, figlio, qui, out);
                    qui.catena = catena;
                }
                _ => scendi(tree, figlio, qui, out),
            }
        }
    }
    let mut out = Pianta {
        luoghi: HashMap::new(),
        sezioni: Vec::new(),
        elenchi: Vec::new(),
    };
    let testo =
        (tree.child(tree.root, "office:body")).and_then(|corpo| tree.child(corpo, "office:text"));
    if let Some(testo) = testo {
        scendi(tree, testo, &mut Luogo::default(), &mut out);
    }
    out
}

/// Gli attributi che dicono come un elenco conta: seguono chi conta con lui.
fn di_conto(nome: &str) -> bool {
    matches!(
        nome,
        "xml:id" | "text:continue-list" | "text:continue-numbering" | "text:start-value"
    )
}

/// Se il tag è lo stesso: tutto, o tranne ciò che dice come si conta.
fn stesso_tag((a, x): (&Tree, NodeId), (b, y): (&Tree, NodeId), tutto: bool) -> bool {
    if a.open_tag(x) == b.open_tag(y) {
        return true;
    }
    let attrs = |tree: &Tree, id| -> Vec<(String, String)> {
        (tree.element(id).into_iter().flat_map(|e| &e.attrs))
            // Detto o taciuto, un elenco comincia da capo.
            .filter(|(k, v)| !(*k == *"text:continue-numbering" && *v == *"false"))
            .filter(|(k, _)| tutto || !di_conto(k))
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect()
    };
    a.name(x) == b.name(y) && attrs(a, x) == attrs(b, y)
}

/// Quali paragrafi contiene ogni elenco e ogni voce, nell'ordine.
type Contenuti = HashMap<NodeId, Vec<Option<NodeId>>>;

fn metti(out: &mut Contenuti, luogo: &Luogo, paragrafo: Option<NodeId>) {
    for (lista, voce) in &luogo.catena {
        out.entry(*lista).or_default().push(paragrafo);
        out.entry(*voce).or_default().push(paragrafo);
    }
}

/// Un errore se il file nuovo ha cambiato qualcosa che nel pacchetto non è
/// cambiato. `mostra` sono i numeri del pacchetto voluto.
pub(super) fn controlla(
    prima: &Aperto,
    dopo: &Aperto,
    cambi: &[Riscritto],
    mostra: &[Mostrata],
) -> Result<(), RichError> {
    let guasto = |docx: &Posto, cosa| -> RichError {
        let docx = docx.clone();
        Rifiuto::Struttura { docx, cosa }.into()
    };
    let nessuno = Posto::new();
    let (a, b) = (&prima.doc.content, &dopo.doc.content);
    let per_nodo: HashMap<NodeId, &Riscritto> =
        cambi.iter().map(|c| (c.contenitore.nodo, c)).collect();
    let di = |doc: &Doc, cambi: &HashMap<NodeId, &Riscritto>| -> Result<Fila, RichError> {
        let corpo = Contenitore::corpo(&doc.base()).ok_or(RichError::Fidelity)?;
        let mut out = Vec::new();
        fila(&doc.content, &corpo, cambi, &mut out);
        Ok(out)
    };
    let voluti = di(&prima.doc, &per_nodo)?;
    let scritti = di(&dopo.doc, &HashMap::new())?;
    if voluti.len() != scritti.len() {
        return Err(guasto(&nessuno, Guasto::Tag));
    }
    let passi: Vec<Passo> = (voluti.into_iter().zip(scritti))
        .filter_map(|((prima, libero, docx), (dopo, ..))| {
            Some(Passo {
                prima,
                dopo: dopo?,
                libero,
                docx,
            })
        })
        .collect();
    let (pa, pb) = (pianta(a), pianta(b));

    // Le sezioni.
    let fuori = Luogo::default();
    let luogo_a = |id: NodeId| pa.luoghi.get(&id).unwrap_or(&fuori);
    let luogo_b = |id: NodeId| pb.luoghi.get(&id).unwrap_or(&fuori);
    let stesse = pa.sezioni.len() == pb.sezioni.len()
        && (pa.sezioni.iter().zip(&pb.sezioni)).all(|(&x, &y)| a.open_tag(x) == b.open_tag(y));
    if !stesse {
        return Err(guasto(&nessuno, Guasto::Sezione));
    }
    let comune = |x: &[usize], y: &[usize]| -> usize {
        (x.iter().zip(y)).take_while(|(x, y)| x == y).count()
    };
    let mut sopra: &[usize] = &[];
    for (n, passo) in passi.iter().enumerate() {
        let qui = &luogo_b(passo.dopo).sezioni[..];
        let giusta = match passo.prima.filter(|_| !passo.libero) {
            Some(id) => qui == luogo_a(id).sezioni,
            None => {
                let sotto = (passi[n + 1..].iter())
                    .find_map(|p| p.prima)
                    .map_or(&[][..], |id| &luogo_a(id).sezioni[..]);
                match passo.libero {
                    true => qui == &sopra[..comune(sopra, sotto)],
                    false => qui == sopra || qui == sotto,
                }
            }
        };
        if !giusta {
            return Err(guasto(&passo.docx, Guasto::Sezione));
        }
        if let Some(id) = passo.prima {
            sopra = &luogo_a(id).sezioni;
        }
    }

    // I numeri.
    let (ca, cb) = (
        Conti::di(a, prima.doc.styles_tree.as_ref()),
        Conti::di(b, dopo.doc.styles_tree.as_ref()),
    );
    let da: HashMap<NodeId, &Passo> = passi.iter().map(|p| (p.dopo, p)).collect();
    let mostrava = numeri::mostrate(&prima.base);
    let di_prima: HashMap<NodeId, usize> = (ca.voci.iter().enumerate())
        .map(|(n, voce)| (voce.paragrafo, n))
        .collect();
    let (note, note_ora) = (
        numeri::stesse(&ca.voci, &mostrava),
        numeri::stesse(&cb.voci, mostra),
    );
    // Gli elenchi in cui un numero del pacchetto è cambiato.
    let mut toccati: HashSet<NodeId> = HashSet::new();
    let mut rimaste: HashMap<NodeId, Vec<usize>> = HashMap::new();
    let mut spostate: HashSet<NodeId> = HashSet::new();
    let mut insieme: HashMap<NodeId, HashSet<Option<NodeId>>> = HashMap::new();
    for (n, voce) in cb.voci.iter().enumerate() {
        let passo = da.get(&voce.paragrafo);
        let vecchia = (passo.and_then(|p| p.prima)).and_then(|id| di_prima.get(&id));
        let ora = mostra.get(n).filter(|_| note_ora);
        let docx = ora.map_or_else(|| passo.map(|p| &p.docx), |m| Some(&m.posto));
        let cambiata = match (vecchia, ora) {
            (Some(&v), Some(ora)) if note => mostrava[v].valori != ora.valori,
            (Some(_), None) => false,
            _ => true,
        };
        // Un altro elenco, o un altro livello: lo ha chiesto l'utente.
        let altrove = match (vecchia, ora) {
            (Some(&v), Some(ora)) if note => {
                (mostrava[v].num, mostrava[v].livello) != (ora.num, ora.livello)
            }
            _ => false,
        };
        if altrove {
            spostate.insert(voce.paragrafo);
        }
        let giusta = match (vecchia, ora) {
            (Some(&v), _) if !cambiata => ca.voci[v].valori == voce.valori,
            (_, Some(ora)) => numeri::stessi_numeri(voce, ora),
            _ => true,
        };
        if !giusta {
            return Err(guasto(docx.unwrap_or(&nessuno), Guasto::Numero));
        }
        let capo = vecchia.map(|&v| ca.voci[v].elenco);
        if let (Some(capo), Some(&v)) = (capo, vecchia) {
            rimaste.entry(capo).or_default().push(v);
            if cambiata || altrove {
                toccati.insert(capo);
            }
        }
        insieme.entry(voce.elenco).or_default().insert(capo);
    }
    // Chi ora conta con una voce nuova, o con un altro elenco.
    for capi in insieme.into_values().filter(|capi| capi.len() > 1) {
        toccati.extend(capi.into_iter().flatten());
    }
    // O chi non ha più le stesse voci nello stesso ordine.
    let mut erano: HashMap<NodeId, Vec<usize>> = HashMap::new();
    for (n, voce) in ca.voci.iter().enumerate() {
        erano.entry(voce.elenco).or_default().push(n);
    }
    toccati.extend(
        (erano.into_iter())
            .filter(|(capo, voci)| rimaste.get(capo) != Some(voci))
            .map(|(capo, _)| capo),
    );

    // I riferimenti.
    let nome = |tree: &Tree, id: &NodeId| {
        tree.element(*id)
            .and_then(|e| e.attr("xml:id"))
            .map(str::to_string)
    };
    let c_erano: HashSet<String> = pa.elenchi.iter().filter_map(|id| nome(a, id)).collect();
    for lista in &cb.appesi {
        let nominato = (b.element(*lista)).and_then(|e| e.attr("text:continue-list"));
        // Uno che già prima non portava a niente resta com'era.
        if nominato.is_some_and(|id| c_erano.contains(id)) {
            let docx = passi
                .iter()
                .find(|p| (luogo_b(p.dopo).catena.first()).is_some_and(|(suo, _)| suo == lista));
            return Err(guasto(
                docx.map_or(&nessuno, |p| &p.docx),
                Guasto::Riferimento,
            ));
        }
    }

    // I tag di ciò che non è cambiato.
    let (mut in_a, mut in_b) = (Contenuti::new(), Contenuti::new());
    let mut ordine: Vec<NodeId> = pa.luoghi.keys().copied().collect();
    ordine.sort_by_key(|&id| a.nodes[id].span.start);
    for &id in &ordine {
        metti(&mut in_a, luogo_a(id), Some(id));
    }
    for passo in &passi {
        let suo = passo.prima.filter(|_| !spostate.contains(&passo.dopo));
        metti(&mut in_b, luogo_b(passo.dopo), suo);
    }
    // L'elenco di primo livello che viene prima di ognuno: chi continua di
    // fila ne dipende.
    let precede = |passi: &mut dyn Iterator<Item = (Option<NodeId>, &Luogo)>| {
        let mut out: HashMap<NodeId, Option<NodeId>> = HashMap::new();
        let mut di_chi = None;
        for (paragrafo, luogo) in passi {
            if let Some((lista, _)) = luogo.catena.first() {
                out.entry(*lista).or_insert(di_chi);
                di_chi = paragrafo;
            }
        }
        out
    };
    let mut in_fila = passi.iter().map(|p| (p.prima, luogo_b(p.dopo)));
    let prec_b = precede(&mut in_fila);
    let prec_a = precede(&mut ordine.iter().map(|&id| (Some(id), luogo_a(id))));
    let mut visti = HashSet::new();
    for passo in &passi {
        let Some(id) = passo.prima else { continue };
        let (la, qui) = (&luogo_a(id).catena, &luogo_b(passo.dopo).catena);
        if la.len() != qui.len() {
            continue;
        }
        let capo = la
            .first()
            .map(|(lista, _)| ca.capo.get(lista).unwrap_or(lista));
        let fermo = capo.is_some_and(|capo| !toccati.contains(capo))
            && (la.first().zip(qui.first()))
                .is_some_and(|((x, _), (y, _))| prec_a.get(x) == prec_b.get(y));
        for (&(lx, vx), &(ly, vy)) in la.iter().zip(qui) {
            for (x, y) in [(lx, ly), (vx, vy)] {
                if visti.insert((x, y))
                    && in_a.get(&x) == in_b.get(&y)
                    && !stesso_tag((a, x), (b, y), fermo && !nominato_ora(b, y))
                {
                    return Err(guasto(&passo.docx, Guasto::Tag));
                }
            }
        }
    }
    Ok(())
}

/// Se il nome di questo elenco è uno di quelli dati da chi salva, perché un
/// altro elenco lo possa continuare.
fn nominato_ora(tree: &Tree, lista: NodeId) -> bool {
    (tree.element(lista).and_then(|e| e.attr("xml:id")))
        .is_some_and(|id| id.starts_with("fub-list"))
}
