#![cfg(feature = "completo")]
//! «Rendi perfetto al pixel» su un testo (K6 T13) lo sposta soltanto, che il motore ne abbia
//! caricato i caratteri o no: la misura del testo cambia, la forma delle lettere no.

use crate::casi;

use casi::cartella_famiglie;
use fub_abi::DrawingCommandRequest;
use fub_disegno::motore::Disegno;

#[test]
fn rendi_perfetto_un_testo_lo_sposta_senza_scalarlo() {
    let disegni = casi::disegni_di_prova();
    let testo = std::fs::read_to_string(cartella_famiglie().join("trasforma/pixel.svg")).unwrap();
    let (mut d, _) = Disegno::apri_con(&disegni, &testo).unwrap();
    let esito = d
        .comando(DrawingCommandRequest {
            revision: d.revisione(),
            id: "disegno.object.makePixelPerfect".into(),
            selection: vec!["oh8h8h8h8".into()],
            value: serde_json::json!({}),
            preview: false,
        })
        .unwrap();
    let ops = esito.ops.expect("il testo si sposta");
    assert!(
        ops.contains(r#""transform":"matrix(1 0 0 1 "#),
        "solo una traslazione: {ops}"
    );
    assert!(
        ops.contains(r#""id":"oh8h8h8h8""#),
        "il testo scelto: {ops}"
    );
}
