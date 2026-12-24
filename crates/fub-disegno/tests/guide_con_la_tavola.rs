//! Le guide di una tavola che si sposta: ognuna va con la tavola e tiene il
//! suo blocco, anche quando arriva dove prima ce n'era un'altra.

#![cfg(feature = "completo")]

use crate::ritagli::{comando, motore, un_passo};
use fub_disegno::motore::Disegno;
use serde_json::json;

const GUIDE: &str = include_str!("famiglie/tavole/guide.svg");
const DEL_FILE: &str = "x 120; y 50 board=b3c3c3c3c; x 30 layer=l1a2b3c4d locked";

fn spostate(guide: &str, dy: f64) -> String {
    let testo = GUIDE.replace(DEL_FILE, guide);
    assert_ne!(testo, GUIDE);
    let mut d = Disegno::apri_con(&motore(), &testo).expect("si apre").0;
    let esito = comando(
        &mut d,
        "artboard.move",
        &[],
        json!({"index": 1, "dx": 0, "dy": dy, "moveArt": false}),
    );
    let ops = un_passo(&esito);
    let dentro = ops[0]["ops"].as_array().expect("un batch");
    let guide = dentro
        .iter()
        .find_map(|op| op["attrs"]["fub:guides"].as_str())
        .expect("le guide");
    // Il livello che il motore dà a una guida che non ne ha non conta qui.
    guide.replace(" layer=l1a2b3c4d", "")
}

#[test]
fn una_guida_portata_dove_ce_n_era_un_altra_tiene_il_suo_blocco() {
    let b = "board=b3c3c3c3c";
    for (prima, seconda) in [(" locked", ""), ("", " locked"), (" locked", " locked")] {
        assert_eq!(
            spostate(&format!("y 10 {b}{prima}; y 20 {b}{seconda}"), 10.0),
            format!("y 20 {b}{prima}; y 30 {b}{seconda}")
        );
    }
}

#[test]
fn le_guide_libere_e_di_un_altra_tavola_restano_dove_sono() {
    assert_eq!(
        spostate(
            "y 10 board=b3c3c3c3c; y 20; y 20 board=b1a1a1a1a locked",
            10.0
        ),
        "y 20 board=b3c3c3c3c; y 20; y 20 board=b1a1a1a1a locked"
    );
}
