//! I punti che uno strumento del motore aveva scelti al commit di prima, tenuti
//! fra un gesto e il successivo (e per i comandi che li leggono).
//!
//! La sessione del motore riparte dalla copia a ogni gesto (`Banco::ripristina`),
//! che rimette lo strumento a capo: questi punti si scelgono di nuovo con dei
//! clic fermi, ma solo se ciò che avevano scelto è ancora nel disegno.

use serde_json::Value;
use vectorcraft_doc::{NodeId, NodeKind, Selection};
use vectorcraft_engine::tools::{Mods, PointerEvent, PointerKind};
use vectorcraft_engine::{EngineError, Session, ViewInfo};
use vectorcraft_geom::Point;

use super::strumento::Ponte;

/// Lo strumento Maglia del motore (`tools/src/meshedit.rs`).
pub(super) const MAGLIA: &str = "mesh";

/// Lo strumento Fusione del motore (`tools/src/meshblend.rs`).
pub(super) const FUSIONE: &str = "blend";

/// Quanto lontano, nel documento del motore, un punto della maglia si
/// riconosce ancora dopo un reimport.
const TOLLERANZA_MAGLIA: f64 = 1e-3;

/// La tolleranza di un clic sullo schermo, in punti di schermo, usata dal
/// motore (`tools/src/meshblend.rs`, `cx.tol(5.0)`).
const TOLLERANZA_CLIC_SCHERMO: f64 = 5.0;

/// I comandi che leggono i punti scelti della Maglia (l'opzione `meshPoints`
/// dello strumento attivo, `engine/src/cmd/paint.rs` `picked_mesh_points`): un
/// colore pieno di riempimento li colora, la Trasparenza li sfuma e li legge.
const LEGGONO_I_PUNTI_DELLA_MAGLIA: [&str; 3] =
    ["paint.setFill", "transparency.set", "transparency.info"];

/// I punti che lo strumento del motore ha scelti, con l'id e la vista del
/// commit in cui li ha lasciati (vedi [`super::Banco::scelti_dello_strumento`]).
#[derive(Clone, Debug)]
pub(crate) struct Scelti {
    pub(super) strumento: String,
    pub(super) punti: Vec<Point>,
    pub(super) vista: ViewInfo,
}

/// Vero se nella sessione è scelta esattamente una fusione (`NodeKind::Blend`).
pub(super) fn una_fusione_scelta(sessione: &Session) -> bool {
    let Ok(stato) = sessione.doc() else {
        return false;
    };
    let [f] = stato.selection.objects.as_slice() else {
        return false;
    };
    stato
        .doc
        .node(*f)
        .is_some_and(|n| matches!(n.kind, NodeKind::Blend { .. }))
}

/// La Fusione di VectorCraft continua la fusione appena fatta: il clic dopo
/// la fonde con un altro oggetto (`BlendTool::chained`). Fub prepara lo
/// strumento di nuovo a ogni gesto, e lo stato dello strumento si perde: il
/// punto dell'ultimo clic, che ora cade sulla fusione (l'ultimo oggetto è una
/// sua chiave), la sceglie di nuovo come primo oggetto. Solo se il gesto ha
/// lasciato scelta una fusione sola, e lo strumento non ha niente in corso.
pub(super) fn fusione_da_continuare(
    sessione: &Session,
    ponte: &Ponte,
    id: &str,
) -> Option<Vec<Point>> {
    if id != FUSIONE || sessione.tool_busy() || !una_fusione_scelta(sessione) {
        return None;
    }
    Some(vec![ponte.punto?])
}

/// Le posizioni dei punti che la Maglia ha scelti, nel documento del motore:
/// li sceglie di nuovo un clic su ciascuno. `None` se non ne ha.
pub(super) fn punti_della_maglia(sessione: &Session) -> Option<Vec<Point>> {
    let opzioni = sessione.tool_options();
    let scelti = opzioni.get("meshPoints").and_then(Value::as_array)?;
    let stato = sessione.doc().ok()?;
    let punti: Vec<Point> = scelti
        .iter()
        .filter_map(|p| {
            let id = NodeId(p.get("id").and_then(Value::as_u64)?);
            let indice = usize::try_from(p.get("index").and_then(Value::as_u64)?).ok()?;
            let griglia = vectorcraft_tools::meshedit::grid_of(stato.doc.node(id)?)?;
            griglia.points.get(indice).map(|q| q.p)
        })
        .collect();
    (!punti.is_empty()).then_some(punti)
}

/// I punti ricordati che nel documento della sessione esistono ancora e, per la
/// Maglia, le maglie modificabili a cui appartengono (senza doppioni).
#[derive(Default)]
pub(super) struct Rimasti {
    pub(super) punti: Vec<Point>,
    pub(super) maglie: Vec<NodeId>,
}

/// Fra i punti ricordati in `scelti`, solo quelli che nel documento della
/// sessione appartengono ancora a un oggetto modificabile (`doc.editable()`),
/// misurati con la `vista` dei clic che seguiranno: dopo un Annulla, un blocco
/// o un nascondi la linea, la maglia o la fusione di prima possono non essere
/// più toccabili, e un clic fermo cambierebbe ciò che sta sotto.
///
/// Per la Maglia rende ogni punto con la maglia a cui appartiene (senza
/// doppioni), entro il minore fra [`TOLLERANZA_MAGLIA`] e metà della
/// tolleranza di clic della `vista`, così un punto passato lo prende sempre il
/// clic. Se più maglie modificabili hanno un punto lì, tiene solo quelle in
/// `preferite`; se non ne resta esattamente una, il punto si dimentica senza
/// cliccare.
pub(super) fn ancora_li(
    sessione: &Session,
    scelti: &Scelti,
    preferite: &[NodeId],
    vista: ViewInfo,
) -> Rimasti {
    match scelti.strumento.as_str() {
        MAGLIA => {
            let Ok(stato) = sessione.doc() else {
                return Rimasti::default();
            };
            let modificabile = stato.doc.editable();
            let tol = TOLLERANZA_MAGLIA.min(TOLLERANZA_CLIC_SCHERMO / vista.zoom.max(1e-9) * 0.5);
            let mut esistenti: Vec<(NodeId, Vec<Point>)> = Vec::new();
            stato.doc.walk(|n| {
                if !modificabile(n.id) {
                    return;
                }
                if let Some(griglia) = vectorcraft_tools::meshedit::grid_of(n) {
                    esistenti.push((n.id, griglia.points.iter().map(|q| q.p).collect()));
                }
            });
            let mut rimasti = Rimasti::default();
            for p in &scelti.punti {
                let mut candidate: Vec<NodeId> = esistenti
                    .iter()
                    .filter(|(_, punti)| punti.iter().any(|q| p.distance(*q) <= tol))
                    .map(|(id, _)| *id)
                    .collect();
                if candidate.len() > 1 {
                    candidate.retain(|id| preferite.contains(id));
                }
                if let [maglia] = candidate.as_slice() {
                    rimasti.punti.push(*p);
                    if !rimasti.maglie.contains(maglia) {
                        rimasti.maglie.push(*maglia);
                    }
                }
            }
            rimasti
        }
        FUSIONE => {
            let Ok(stato) = sessione.doc() else {
                return Rimasti::default();
            };
            let modificabile = stato.doc.editable();
            let tol = TOLLERANZA_CLIC_SCHERMO / vista.zoom.max(1e-9);
            let mut riquadri = Vec::new();
            stato.doc.walk(|n| {
                if modificabile(n.id) && matches!(n.kind, NodeKind::Blend { .. }) {
                    riquadri.extend(n.geometric_bounds().map(|b| b.inflate(tol, tol)));
                }
            });
            let punti = scelti
                .punti
                .iter()
                .copied()
                .filter(|p| riquadri.iter().any(|r| r.contains(*p)))
                .collect();
            Rimasti {
                punti,
                maglie: Vec::new(),
            }
        }
        _ => Rimasti {
            punti: scelti.punti.clone(),
            maglie: Vec::new(),
        },
    }
}

/// Prima di un comando che legge i punti scelti della Maglia, quelli che lo
/// strumento aveva al commit di prima tornano scelti nella sessione, come in
/// VectorCraft, dove lo strumento resta vivo fra un gesto e un comando: il
/// colore pieno va solo a quei punti. Passa `preferite` (gli oggetti del
/// comando) ad [`ancora_li`] perché, se più maglie modificabili hanno un punto
/// nello stesso posto, vinca quella del comando; per gli altri comandi, o se
/// non ne resta alcuno, non fa niente. Chi chiama rimette poi la selezione del
/// comando.
pub(crate) fn scelti_per_il_comando(
    sessione: &mut Session,
    comando: &str,
    scelti: Option<&Scelti>,
    preferite: &[NodeId],
) -> Result<(), EngineError> {
    let Some(scelti) = scelti.filter(|s| s.strumento == MAGLIA) else {
        return Ok(());
    };
    if !LEGGONO_I_PUNTI_DELLA_MAGLIA.contains(&comando) {
        return Ok(());
    }
    let rimasti = ancora_li(sessione, scelti, preferite, scelti.vista);
    if rimasti.punti.is_empty() {
        return Ok(());
    }
    sessione.select_tool(MAGLIA, scelti.vista)?;
    rimetti_i_scelti(sessione, &rimasti, scelti.vista)
}

/// Imposta la selezione della sessione agli oggetti `oggetti` (vuota se
/// `oggetti` è vuoto).
pub(super) fn imposta_selezione(
    sessione: &mut Session,
    oggetti: &[NodeId],
) -> Result<(), EngineError> {
    let stato = sessione.doc_mut()?;
    stato.selection = Selection::default();
    oggetti.iter().for_each(|n| stato.selection.add(*n));
    Ok(())
}

/// Sceglie di nuovo i punti di `rimasti` nello strumento appena preparato: un
/// clic senza spostamento sul primo, e con Maiusc sugli altri, come li sceglie
/// chi usa lo strumento. Prima dei clic mette nella selezione della sessione
/// le maglie di `rimasti.maglie` che sono `NodeKind::Mesh(_)`, se ce n'è
/// almeno una, così la Maglia guarda loro prima delle altre; per gli altri
/// strumenti la selezione resta com'è. Chi chiama rimette poi la selezione
/// della sessione. Un clic fermo non cambia il disegno solo se cade su un
/// punto modificabile e senza ambiguità, e chi chiama lo garantisce prima
/// (vedi [`ancora_li`]).
pub(super) fn rimetti_i_scelti(
    sessione: &mut Session,
    rimasti: &Rimasti,
    vista: ViewInfo,
) -> Result<(), EngineError> {
    if !rimasti.maglie.is_empty() {
        let maglie: Vec<NodeId> = sessione
            .doc()
            .map(|stato| {
                rimasti
                    .maglie
                    .iter()
                    .copied()
                    .filter(|id| {
                        stato
                            .doc
                            .node(*id)
                            .is_some_and(|n| matches!(n.kind, NodeKind::Mesh(_)))
                    })
                    .collect()
            })
            .unwrap_or_default();
        if !maglie.is_empty() {
            imposta_selezione(sessione, &maglie)?;
        }
    }
    for (i, p) in rimasti.punti.iter().enumerate() {
        let mods = Mods {
            shift: i > 0,
            ..Mods::default()
        };
        for kind in [PointerKind::Down, PointerKind::Up] {
            let ev = PointerEvent::new(kind, p.x, p.y).with_mods(mods);
            sessione.pointer(&ev, vista)?;
        }
    }
    Ok(())
}
