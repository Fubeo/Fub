//! Dividi (`object.pathfinder.divide`) su forme che si toccano in un punto solo dentro un'altra
//! (issue #943, patch `0011-fori-che-si-toccano` del motore): la figura grande tiene entrambi i
//! fori, e nel file non resta un pezzo in più del suo colore sopra una delle altre.

#![cfg(feature = "completo")]

use crate::common;

use fub_abi::DrawingCommandRequest;
use fub_disegno::motore::Disegno;
use serde_json::{json, Value};

/// Un quadrato rosso; dentro, un quadrato verde e un cerchio blu che lo tocca in (65, 70).
const PRIMA: &str = "<svg xmlns=\"http://www.w3.org/2000/svg\" xmlns:fub=\"https://fubeo.github.io/ns/scene/1\" fub:version=\"1\" viewBox=\"0 0 400 300\" width=\"400\" height=\"300\">\n  <rect id=\"fub-paper\" fub:role=\"paper\" x=\"0\" y=\"0\" width=\"400\" height=\"300\" fill=\"#ffffff\"/>\n  <g id=\"l1a2b3c4d\" fub:layer=\"Livello 1\">\n    <rect id=\"oa1a1a1a1\" x=\"40\" y=\"50\" width=\"40\" height=\"40\" fill=\"#ff0000\"/>\n    <rect id=\"ob2b2b2b2\" x=\"60\" y=\"60\" width=\"10\" height=\"10\" fill=\"#00ff00\"/>\n    <ellipse id=\"oc3c3c3c3\" cx=\"65\" cy=\"75\" rx=\"5\" ry=\"5\" fill=\"#0000ff\"/>\n  </g>\n</svg>\n";

#[test]
fn dividi_lascia_un_pezzo_per_colore_e_due_fori_nel_grande() {
    let disegni = common::disegni();
    disegni.filtra(fub_disegno::famiglie::Filtro::Tutte);
    let (mut d, aperto) = Disegno::apri_con(&disegni, PRIMA).expect("si apre");
    let esito = d
        .comando(DrawingCommandRequest {
            revision: aperto.revision,
            id: "disegno.object.pathfinder.divide".into(),
            selection: ["oa1a1a1a1", "ob2b2b2b2", "oc3c3c3c3"]
                .map(String::from)
                .to_vec(),
            value: json!({}),
            preview: false,
        })
        .expect("il comando risponde");
    assert_eq!(esito.refused, None, "{esito:?}");
    let ops: Value = serde_json::from_str(esito.ops.as_deref().expect("scrive")).expect("json");
    let dopo = common::applica::applica(PRIMA, &ops).expect("le operazioni si applicano");

    let pezzi = |colore: &str| -> Vec<&str> {
        dopo.split('<')
            .filter(|t| t.contains(&format!("fill=\"{colore}\"")))
            .collect()
    };
    for colore in ["#ff0000", "#00ff00", "#0000ff"] {
        assert_eq!(pezzi(colore).len(), 1, "un pezzo {colore}:\n{dopo}");
    }
    let d_del_grande = pezzi("#ff0000")[0]
        .split(" d=\"")
        .nth(1)
        .and_then(|resto| resto.split('"').next())
        .expect("il grande è un tracciato");
    assert_eq!(
        d_del_grande.matches(['M', 'm']).count(),
        3,
        "il contorno e due fori: {d_del_grande}"
    );
}
