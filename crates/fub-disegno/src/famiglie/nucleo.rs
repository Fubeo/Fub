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
use crate::ricetta::{self, Costrutto};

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
    /// oggetto. Lo si dice come `unmapped`. Lo stesso per Copia e Taglia di un
    /// oggetto col ritaglio o la maschera scritti su di lui: il motore li tiene
    /// in un gruppo attorno, e negli appunti andrebbe l'oggetto nudo. Duplica,
    /// per lo stesso motivo, è rifiutata dalla differenza. E per un oggetto con
    /// dentro un filtro che il motore non legge: incollato dove l'originale non
    /// c'è, lo perderebbe; Duplica lo tiene.
    fn rifiuto(id: &str, copia: &Copia, selezione: &[String]) -> Option<DrawingRefusal> {
        let tratto = |nome: &String| {
            copia
                .mappa
                .dell_id(nome)
                .and_then(|i| copia.mappa.elemento(i))
                .is_some_and(|e| e.ruolo == Role::Stroke)
        };
        let nudo = |nome: &String| senza_il_suo_involucro(copia, nome);
        let perde = |nome: &String| {
            crate::oggetti_scritti::perde_un_filtro(&copia.mappa, &copia.documento, nome)
        };
        let rifiutato = match id {
            "object.setProps" => selezione.iter().any(tratto),
            "edit.copy" | "edit.cut" => selezione.iter().any(|n| nudo(n) || perde(n)),
            _ => false,
        };
        rifiutato.then_some(DrawingRefusal::Unmapped)
    }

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

/// Vero se l'oggetto `nome` sta in un gruppo che nel file non c'è, fatto
/// all'apertura per il ritaglio, la maschera o un altro costrutto scritti
/// sull'oggetto: chi prende il suo nodo solo li lascia indietro.
fn senza_il_suo_involucro(copia: &Copia, nome: &str) -> bool {
    let mappa = &copia.mappa;
    let nodo = mappa
        .dell_id(nome)
        .and_then(|i| mappa.elemento(i))
        .and_then(|e| e.nodo);
    let Some(antenati) = nodo.and_then(|n| copia.documento.ancestry(n)) else {
        return false;
    };
    antenati
        .iter()
        .rev()
        .skip(1)
        .take_while(|a| mappa.del_nodo(**a).is_none() && !mappa.e_radice(**a))
        .filter_map(|a| copia.documento.node(*a))
        .flat_map(ricetta::costrutti)
        .any(|c| c != Costrutto::Gruppo)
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
