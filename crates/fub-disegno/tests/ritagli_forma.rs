//! La forma che ritaglia, scelta con Modifica maschera: nel file è la parte
//! di un `clipPath` e tiene solo la geometria. Un comando che le dà altro
//! (colore, opacità, visibilità, blocco) riscrive il gruppo con la sua
//! ricetta, che lo tiene, e su un livello, che non ha una ricetta, è
//! rifiutato: niente sparisce in silenzio e nessuna operazione nomina un id
//! che la scena non trova.

#![cfg(feature = "completo")]

use crate::common::applica::applica;
use crate::ritagli::{
    apri, comando, forma_del_ritaglio, gruppo_ritagliato, motore, un_passo, RITAGLIO,
};
use fub_abi::DrawingRefusal;
use fub_disegno::motore::Disegno;
use serde_json::{json, Value};
use vectorcraft_doc::{Document, Node, NodeId};

/// Il disegno con una maschera appena creata, il suo gruppo e la sua forma.
fn con_la_maschera() -> (String, String, String) {
    let mut d = apri(&motore(), RITAGLIO);
    let scelti = ["oa1a1a1a1", "oe5e5e5e5", "ob2b2b2b2"];
    let esito = comando(&mut d, "object.clippingMask.make", &scelti, json!(null));
    let salvato = applica(RITAGLIO, &un_passo(&esito)).expect("si applica");
    let (gruppo, forma) = (gruppo_ritagliato(&salvato), forma_del_ritaglio(&salvato));
    (salvato, gruppo, forma)
}

/// La forma che ritaglia nel motore.
fn forma_nel_motore(doc: &Document) -> NodeId {
    let mut forma = None;
    doc.walk(&mut |n: &Node| {
        if n.clips() {
            forma = n.children().and_then(|f| f.first()).map(|f| f.id);
        }
    });
    forma.expect("una forma che ritaglia")
}

/// La forma del file riaperto: visibile, bloccata, opacità, aspetto.
fn riaperta(testo: &str) -> (bool, bool, f32, Value) {
    let mut fuori = None;
    let mut d: Disegno = apri(&motore(), testo);
    d.a_mano(|doc, _| {
        let n = doc.node(forma_nel_motore(doc)).unwrap();
        let aspetto = serde_json::to_value(&n.appearance).unwrap();
        fuori = Some((n.visible, n.locked, n.opacity, aspetto));
    })
    .expect("si legge");
    fuori.unwrap()
}

#[test]
fn cio_che_il_clippath_non_tiene_lo_tiene_la_ricetta_del_gruppo() {
    let (salvato, gruppo, forma) = con_la_maschera();
    let ds = motore();
    let prima = riaperta(&salvato);
    let casi: [(&str, Value); 4] = [
        ("object.hide", json!(null)),
        ("object.lock", json!(null)),
        ("paint.setFill", json!({"color": "#ff0000"})),
        (
            "addon.arrange.randomizeOpacity",
            json!({"min": 20, "max": 40}),
        ),
    ];
    for (id, valore) in casi {
        let mut d = apri(&ds, &salvato);
        let ops = un_passo(&comando(&mut d, id, &[&forma], valore.clone()));
        let testo = applica(&salvato, &ops).expect("si applica");
        let dopo = riaperta(&testo);
        assert_ne!(prima, dopo, "{id}: il cambio resta nel file: {testo}");
        match id {
            "object.hide" => assert!(!dopo.0, "{testo}"),
            "object.lock" => assert!(dopo.1, "{testo}"),
            "paint.setFill" => assert_ne!(prima.3, dopo.3, "{testo}"),
            _ => assert!(dopo.2 < 0.5, "{testo}"),
        }
        // Sul gruppo bastano i suoi attributi.
        if id.starts_with("object.") {
            let mut d = apri(&ds, &salvato);
            let ops = un_passo(&comando(&mut d, id, &[&gruppo], valore));
            assert_eq!(ops[0]["op"], "set", "{ops}");
            applica(&salvato, &ops).expect("sul gruppo si applica");
        }
    }
}

#[test]
fn l_opacita_della_forma_non_sparisce_con_lo_spostamento() {
    let (salvato, ..) = con_la_maschera();
    for con_uno_spostamento in [false, true] {
        let mut d = apri(&motore(), &salvato);
        let esito = d
            .a_mano(|doc, _| {
                let id = forma_nel_motore(doc);
                let n = doc.node_mut(id).unwrap();
                n.opacity = 0.5;
                if con_uno_spostamento {
                    let m = vectorcraft_geom::Affine::translate((5.0, 0.0));
                    n.transform(m, vectorcraft_doc::Scaling::from(true));
                }
            })
            .expect("esito");
        let testo = applica(&salvato, &un_passo(&esito)).expect("si applica");
        assert_eq!(riaperta(&testo).2, 0.5, "{testo}");
    }
}

#[test]
fn la_forma_di_un_livello_che_ritaglia_dice_di_no() {
    let testo = r##"<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" viewBox="0 0 400 300" width="400" height="300"><rect id="fub-paper" fub:role="paper" x="0" y="0" width="400" height="300" fill="#ffffff"/><defs id="fub-defs"><clipPath id="r1a2b3c4d" fub:role="private" clipPathUnits="userSpaceOnUse"><rect id="r5e6f7a8b" x="10" y="10" width="60" height="60" fill="#000000"/></clipPath></defs><g id="l1a2b3c4d" fub:layer="Livello 1" clip-path="url(#r1a2b3c4d)"><rect id="oa1a1a1a1" x="0" y="0" width="100" height="100" fill="#ff0000"/></g></svg>"##;
    let mut d = apri(&motore(), testo);
    let esito = d
        .a_mano(|doc, _| {
            let id = forma_nel_motore(doc);
            doc.node_mut(id).unwrap().visible = false;
        })
        .expect("esito");
    assert_eq!(
        esito.refused,
        Some(DrawingRefusal::Unsupported),
        "{esito:?}"
    );
}
