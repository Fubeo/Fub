//! La famiglia `nucleo` della mappa: il suo stato, vuoto finché il task della
//! famiglia non lo riempie (`docs/architecture/disegno-completo.md`).

use std::sync::Arc;

use fub_abi::{DrawingDisabledReason, DrawingRefusal, PluginError};
use fub_motori::{ErroreMotore, Servizi};
use fub_scene::Role;
use serde_json::Value;
use vectorcraft_doc::{NodeId, NodeKind};
use vectorcraft_engine::Session;
use vectorcraft_geom::Affine;

use super::{nodi_scelti, StatoFamiglia};
use crate::apertura::Copia;

/// Sposta sul livello corrente (K6 T11): il livello corrente sta nel client,
/// nella sessione del documento, e arriva nel valore del comando.
pub(crate) const SUL_LIVELLO_CORRENTE: &str = "object.arrange.sendToCurrentLayer";

/// Il campo del valore di Sposta sul livello corrente con l'id di Fub del
/// livello corrente. Il ponte lo toglie prima del motore.
const CAMPO_LIVELLO: &str = "layer";

/// Lo stato della famiglia: non tiene niente.
pub(crate) struct Stato;

impl StatoFamiglia for Stato {
    fn nasce(_servizi: &Arc<Servizi>) -> Result<Self, ErroreMotore> {
        Ok(Stato)
    }

    fn byte(&self) -> u64 {
        0
    }

    fn libera(&self) -> u64 {
        0
    }

    /// I comandi del nucleo spenti, col perché, prima di chiedere al motore:
    /// Seleziona tutto e Inversa valgono sempre; le incolle, le letture del
    /// documento e la selezione per id non vogliono una selezione; Deseleziona,
    /// Pulisci, Duplica e gli oggetti vogliono qualcosa di scelto; l'oggetto
    /// sopra o sotto e l'ordine vogliono oggetti che il motore conosce (chi
    /// cambia il file non va in sola lettura, né su un oggetto bloccato); Separa
    /// vuole un gruppo.
    fn spento(id: &str, copia: &Copia, selezione: &[String]) -> Option<DrawingDisabledReason> {
        let cambia = cambia_il_file(id);
        match id {
            "select.all" | "select.inverse" => return None,
            _ if selezione.is_empty() && vuole_selezione(id) => {
                return Some(DrawingDisabledReason::NoSelection)
            }
            "select.none" => return None,
            _ if cambia && !copia.modificabile => return Some(DrawingDisabledReason::ReadOnly),
            _ => {}
        }
        match nodi_scelti(copia, selezione) {
            Err(DrawingRefusal::Locked) if cambia => return Some(DrawingDisabledReason::ReadOnly),
            Err(DrawingRefusal::Locked) => {}
            Err(_) => return Some(DrawingDisabledReason::Unmapped),
            Ok(_) => {}
        }
        if id == "object.ungroup" {
            let gruppo = |nome: &String| {
                copia
                    .mappa
                    .dell_id(nome)
                    .and_then(|i| copia.mappa.elemento(i))
                    .is_some_and(|e| e.ruolo == Role::Group)
            };
            if !selezione.iter().any(gruppo) {
                return Some(DrawingDisabledReason::NeedsGroup);
            }
        }
        None
    }

    /// `object.setProps` non scrive il tratto a penna di Fub (`fub:ink`): il
    /// motore lo tiene come elemento grezzo, e lo riscriverebbe come un altro
    /// oggetto. Lo si dice come `unmapped`.
    fn rifiuto(id: &str, copia: &Copia, selezione: &[String]) -> Option<DrawingRefusal> {
        let tratto = |nome: &String| {
            copia
                .mappa
                .dell_id(nome)
                .and_then(|i| copia.mappa.elemento(i))
                .is_some_and(|e| e.ruolo == Role::Stroke)
        };
        (id == "object.setProps" && selezione.iter().any(tratto))
            .then_some(DrawingRefusal::Unmapped)
    }

    /// Il livello corrente di Sposta sul livello corrente (`livello_corrente`).
    fn livello(id: &str, copia: &Copia, valore: &Value) -> Result<Option<NodeId>, DrawingRefusal> {
        if id != SUL_LIVELLO_CORRENTE {
            return Ok(None);
        }
        let scelto = valore.get(CAMPO_LIVELLO).and_then(Value::as_str);
        livello_corrente(copia, scelto).map(Some)
    }

    /// Sposta sul livello corrente: l'id del livello corrente esce dal valore
    /// (il motore non lo conosce); un id che non è una stringa è `BadArgs`.
    /// Ispeziona oggetto con `summary`: alle opzioni del contorno (`strokeOptions`) si aggiungono
    /// ciò che il pannello Contorno di VectorCraft legge dal tratto e il riassunto del motore non
    /// porta: la scala delle frecce (`arrowScale`, inizio e fine in %) e se l'allineamento dentro o
    /// fuori vale per l'oggetto (`canAlign`: niente tracciati aperti fra le forme che dipinge).
    fn lettura(&self, id: &str, copia: &Copia, mut risultato: Value) -> Value {
        if id != "document.node" {
            return risultato;
        }
        let Some(nodo) = risultato
            .get("id")
            .and_then(Value::as_u64)
            .and_then(|n| copia.documento.node(NodeId(n)))
        else {
            return risultato;
        };
        let tratto = vectorcraft_engine::inspect::node_stroke(nodo);
        if let (Some(opzioni), Some(tratto)) = (
            risultato
                .get_mut("strokeOptions")
                .and_then(Value::as_object_mut),
            tratto,
        ) {
            opzioni.insert(
                "arrowScale".into(),
                serde_json::json!([tratto.arrow_scale.0, tratto.arrow_scale.1]),
            );
            opzioni.insert("canAlign".into(), Value::Bool(si_allinea(nodo)));
        }
        risultato
    }

    fn argomenti_della_copia(
        id: &str,
        copia: &Copia,
        _selezione: &[String],
        mut valore: Value,
    ) -> Result<Value, PluginError> {
        // Ispeziona oggetto prende anche l'id del file (le sezioni dell'ispettore
        // leggono così, per esempio, le opzioni di un gruppo di oggetti sul
        // tracciato): diventa il nodo del motore, anche bloccato o nascosto.
        if id == "document.node" {
            if let Some(file) = valore.get("id").and_then(Value::as_str).map(str::to_string) {
                let nodo = copia
                    .mappa
                    .dell_id(&file)
                    .and_then(|i| copia.mappa.elemento(i))
                    .and_then(|e| e.nodo)
                    .ok_or_else(|| {
                        PluginError::BadArgs(format!("«{file}» non è nel disegno.").into())
                    })?;
                valore["id"] = Value::from(nodo.0);
            }
            return Ok(valore);
        }
        if id != SUL_LIVELLO_CORRENTE {
            return Ok(valore);
        }
        if let Some(campi) = valore.as_object_mut() {
            match campi.remove(CAMPO_LIVELLO) {
                None | Some(Value::String(_)) => {}
                Some(_) => {
                    return Err(PluginError::BadArgs(
                        "il livello corrente è l'id di un livello, scritto come testo".into(),
                    ))
                }
            }
        }
        Ok(valore)
    }
}

/// Ispeziona documento, la lettura a cui [`riquadro_della_selezione`] aggiunge `transformBox` e
/// [`forma_della_selezione`] `liveShape`.
pub(super) const ISPEZIONA_DOCUMENTO: &str = "document.inspect";

/// Il riquadro della selezione `scelti` come lo mostra il pannello Trasforma di VectorCraft
/// (`Session::transform_box`: ruota con gli oggetti, e con «Usa i contorni di anteprima» comprende
/// i tratti), nelle coordinate della scena: `angle` in gradi in senso antiorario, come lo prende
/// `object.rotate`; `width` e `height` lungo i suoi lati; `points` i nove punti di riferimento,
/// riga per riga dall'angolo in alto a sinistra del riquadro (lo 0 di `reference`). `None` senza
/// selezione o senza un riquadro. La radice di un file è solo una scala e uno spostamento (il
/// `viewBox`): le misure tornano alla scena con la sua scala.
pub(super) fn riquadro_della_selezione(
    sessione: &Session,
    scelti: &[NodeId],
    radice: Affine,
) -> Option<Value> {
    if scelti.is_empty() {
        return None;
    }
    let riquadro = sessione.transform_box(scelti)?;
    let alla_scena = radice.inverse();
    let scala = radice.determinant().abs().sqrt();
    if !(scala.is_finite() && scala > 0.0) {
        return None;
    }
    let numero = |x: f64| serde_json::Number::from_f64(x).map_or(Value::Null, Value::Number);
    let punti: Vec<Value> = (0..9)
        .map(|i| {
            let p = alla_scena * riquadro.reference_point(i);
            Value::Array(vec![numero(p.x), numero(p.y)])
        })
        .collect();
    Some(serde_json::json!({
        "angle": numero(riquadro.angle),
        "width": numero(riquadro.rect.width() / scala),
        "height": numero(riquadro.rect.height() / scala),
        "points": punti,
    }))
}

/// Le proprietà della forma del primo oggetto scelto, come le mostra il pannello Trasforma di
/// VectorCraft (`live_shape_rows`) e la finestra Angoli: `shape` (`rectangle`, `polygon`,
/// `ellipse`, `line`, `path` per un tracciato con gli angoli tagliati, `null` per un tracciato
/// qualunque); `corners` se il tracciato ha angoli (`radius` e `kind` comuni a tutti, `null` se
/// diversi; `radii` e `kinds` uno per angolo, nell'ordine di `object.setLiveShape`; `relative` se i
/// raggi sono frazioni); per il poligono `sides`, `angle` (antiorario), `radius`, `sideLength` e
/// `sidesEqual`; per l'ellisse `pie` (inizio e fine in gradi). Le lunghezze tornano alla scena con
/// la scala della radice, come il riquadro. `None` senza un tracciato scelto.
pub(super) fn forma_della_selezione(
    sessione: &Session,
    scelti: &[NodeId],
    radice: Affine,
) -> Option<Value> {
    use vectorcraft_doc::{LiveCorners, LiveShape};
    let primo = *scelti.first()?;
    let nodo = sessione.doc().ok()?.doc.node(primo)?;
    let NodeKind::Path { live, .. } = &nodo.kind else {
        return None;
    };
    let scala = radice.determinant().abs().sqrt();
    if !(scala.is_finite() && scala > 0.0) {
        return None;
    }
    let numero = |x: f64| serde_json::Number::from_f64(x).map_or(Value::Null, Value::Number);
    let tipo =
        |k: vectorcraft_geom::shapes::CornerKind| serde_json::to_value(k).unwrap_or(Value::Null);
    let mut forma = serde_json::Map::new();
    let nome = match live.as_deref() {
        None => Value::Null,
        Some(LiveShape::Rectangle { .. }) => "rectangle".into(),
        Some(LiveShape::Polygon { .. }) => "polygon".into(),
        Some(LiveShape::Ellipse { .. }) => "ellipse".into(),
        Some(LiveShape::Line { .. }) => "line".into(),
        Some(LiveShape::Path { .. }) => "path".into(),
    };
    forma.insert("shape".into(), nome);
    if let Some(angoli) = LiveCorners::of(nodo) {
        let relativi = angoli.radii_relative();
        // Un raggio relativo è una frazione: resta com'è.
        let lunghezza = |r: f64| numero(if relativi { r } else { r / scala });
        let tutti = angoli.all();
        let (raggio, specie) = angoli.style(&tutti);
        forma.insert(
            "corners".into(),
            serde_json::json!({
                "radius": raggio.map_or(Value::Null, lunghezza),
                "kind": specie.map_or(Value::Null, tipo),
                "radii": tutti.iter().map(|k| lunghezza(angoli.radius(*k))).collect::<Vec<_>>(),
                "kinds": tutti.iter().map(|k| tipo(angoli.kind(*k))).collect::<Vec<_>>(),
                "relative": relativi,
            }),
        );
    }
    match live.as_deref() {
        Some(l @ LiveShape::Polygon { sides, .. }) => {
            let raggio = l.polygon_radius();
            let lato =
                raggio.map(|r| 2.0 * r * (std::f64::consts::PI / f64::from((*sides).max(3))).sin());
            forma.insert("sides".into(), Value::from(*sides));
            forma.insert(
                "angle".into(),
                l.polygon_angle().map_or(Value::Null, numero),
            );
            forma.insert(
                "radius".into(),
                raggio.map_or(Value::Null, |r| numero(r / scala)),
            );
            forma.insert(
                "sideLength".into(),
                lato.map_or(Value::Null, |r| numero(r / scala)),
            );
            forma.insert("sidesEqual".into(), Value::Bool(l.polygon_sides_equal()));
        }
        Some(LiveShape::Ellipse { pie, .. }) => {
            forma.insert(
                "pie".into(),
                Value::Array(vec![numero(pie.0), numero(pie.1)]),
            );
        }
        _ => {}
    }
    Some(Value::Object(forma))
}

/// Il tratto di `n` si allinea dentro o fuori: come `stroke_mixed` di VectorCraft, guarda le forme
/// che l'oggetto dipinge (dentro gruppi e livelli; un testo si allinea ai contorni dei caratteri,
/// che sono chiusi) e vuole che nessuna sia un tracciato aperto.
fn si_allinea(n: &vectorcraft_doc::Node) -> bool {
    fn chiusa(n: &vectorcraft_doc::Node) -> bool {
        match &n.kind {
            NodeKind::Path { path, .. } => path.is_closed(),
            NodeKind::Compound { children, .. } => children.iter().all(|c| chiusa(c)),
            _ => true,
        }
    }
    fn dipinte(n: &vectorcraft_doc::Node, cima: bool) -> bool {
        let apri = match n.kind {
            NodeKind::Group { .. } | NodeKind::Layer { .. } => true,
            NodeKind::Compound { .. } => false,
            _ => !cima && n.is_container(),
        };
        if apri {
            n.children()
                .into_iter()
                .flatten()
                .all(|c| dipinte(c, false))
        } else {
            matches!(n.kind, NodeKind::Text(_)) || chiusa(n)
        }
    }
    dipinte(n, true)
}

/// Il livello corrente nel documento del motore, dato l'id di Fub che il client
/// ha scelto (`scelto`): quel livello, se c'è; se non c'è più, o il client non
/// ne ha uno, il più alto né nascosto né bloccato, come le forme nuove. Il
/// livello corrente nascosto è `hidden`, bloccato `locked`, e nessun livello
/// dove andare `locked`. Senza livelli di Fub è la radice, il livello che
/// l'import crea: gli oggetti vanno in cima al disegno.
fn livello_corrente(copia: &Copia, scelto: Option<&str>) -> Result<NodeId, DrawingRefusal> {
    // Un livello corrente che non c'è più vale come nessuno.
    let scelto = scelto.filter(|id| {
        let e = copia
            .mappa
            .dell_id(id)
            .and_then(|i| copia.mappa.elemento(i));
        e.is_some_and(|e| e.ruolo == Role::Layer)
    });
    let Some(e) = copia.mappa.livello_dove_disegnare(scelto)? else {
        return copia
            .documento
            .layers
            .iter()
            .map(|l| l.id)
            .find(|id| copia.mappa.e_radice(*id))
            .ok_or(DrawingRefusal::Unmapped);
    };
    e.nodo.ok_or(DrawingRefusal::Unmapped)
}

/// I comandi che cambiano il file: gli oggetti, le incolle, pulisci e duplica,
/// taglia. In sola lettura non si fanno (la copia e le letture sì).
fn cambia_il_file(id: &str) -> bool {
    id.starts_with("object.")
        || id.starts_with("edit.paste")
        || matches!(id, "edit.clear" | "edit.duplicate" | "edit.cut")
}

/// I comandi che lavorano sulla selezione. Le incolle vanno dove sta il punto
/// del disegno, le letture del documento leggono tutto, e la selezione per id
/// prende i suoi id: nessuno di loro vuole una selezione. Nemmeno Sblocca
/// tutto e Mostra tutto, che lavorano su tutto il disegno. Riseleziona, invece,
/// vuole la selezione vuota: dopo Deseleziona riparte da quella di prima.
fn vuole_selezione(id: &str) -> bool {
    !(id.starts_with("edit.paste")
        || id.starts_with("document.")
        || matches!(
            id,
            "select.set"
                | "select.add"
                | "select.toggle"
                | "select.reselect"
                | "edit.dropSelection"
                | "object.unlockAll"
                | "object.showAll"
        ))
}
