//! Di un gruppo ritagliato che Fub ha riscritto si sceglie un pezzo solo, e la forma che ritaglia:
//! una modifica li lascia scelti, e riscritto il gruppo hanno ancora lo stesso id.
#![cfg(feature = "completo")]

use crate::common::applica::applica;
use crate::common::ops_di;
use crate::pezzi_riscritti::{esito, fa, riscritto, GRUPPO, SEMPLICE};
use fub_abi::DrawingRefusal;
use serde_json::{json, Value};

const PEZZO: &str = "oa1a1a1a1";
const DENTRO: &str = "g5e5e5e5e";

/// Il gruppo riscritto, con un altro gruppo ritagliato dentro che ha un pezzo nascosto e uno
/// bloccato.
fn annidato() -> String {
    let pezzo = |id: &str, stato: &str| {
        format!(
            r##"<rect id="{id}" {stato} x="30" y="30" width="5" height="5" fill="url(#r5c5c5c5c)"/>"##
        )
    };
    let risorse = r##"<clipPath id="r3c3c3c3c" fub:role="private" clipPathUnits="userSpaceOnUse"><path id="r4c4c4c4c" d="M20 20 L50 20 L50 50 L20 50 Z"/></clipPath><linearGradient id="r5c5c5c5c" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="10" y2="0"><stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#00ff00"/></linearGradient></defs>"##;
    let suoi =
        pezzo("oc3c3c3c3", r#"display="none""#) + &pezzo("oe5e5e5e5", r#"fub:locked="true""#);
    let svg = SEMPLICE
        .replace("</defs>", risorse)
        .replace(
            r#"<rect id="oa1a1a1a1""#,
            r##"<g id="g5e5e5e5e" clip-path="url(#r3c3c3c3c)"><rect id="oa1a1a1a1""##,
        )
        .replace(
            r#"<rect id="ob2b2b2b2""#,
            &format!(r#"{suoi}</g><rect id="ob2b2b2b2""#),
        );
    fa(&svg, "object.setProps", GRUPPO, json!({ "opacity": 50 }))
}

/// Il gruppo riscritto, che nel file ha una `transform`.
fn spostato() -> String {
    let svg = SEMPLICE.replace(
        r#"<g id="g1a2b3c4d""#,
        r#"<g id="g1a2b3c4d" transform="translate(10 5)""#,
    );
    fa(&svg, "object.setProps", GRUPPO, json!({ "opacity": 50 }))
}

/// La forma che «Modifica maschera» sceglie per `chi`.
fn forma(svg: &str, chi: &str) -> String {
    let e = esito(svg, "object.clippingMask.editMask", chi, Value::Null);
    assert_eq!(e.refused, None, "{chi}: {e:?}");
    let [forma] = &e.selection[..] else {
        panic!("{chi}: {:?}", e.selection)
    };
    forma.clone()
}

/// Il `d` del `clipPath` con l'id `id`, che nel file c'è una volta sola.
fn d_del_ritaglio<'a>(svg: &'a str, id: &str) -> &'a str {
    assert_eq!(svg.matches(&format!("id=\"{id}\"")).count(), 1, "{svg}");
    let (_, dopo) = svg
        .split_once(&format!("<clipPath id=\"{id}\""))
        .expect("il clipPath");
    let (suo, _) = dopo.split_once("</clipPath>").expect("chiuso");
    let (_, d) = suo.split_once(" d=\"").expect("un tracciato");
    d.split_once('"').expect("chiuso").0
}

/// Il file senza il gruppo e senza la sua ricetta.
fn il_resto(svg: &str) -> String {
    let (prima, dopo) = svg.split_once("<g id=\"g1a2b3c4d\"").expect("il gruppo");
    let (_, dopo) = dopo.split_once("</g></g>").expect("chiuso");
    let tutto = format!("{prima}{dopo}");
    let (prima, ricetta) = tutto.split_once("<metadata").expect("la ricetta");
    let (_, dopo) = ricetta.split_once("</metadata>").expect("chiusa");
    format!("{prima}{dopo}")
}

#[test]
fn dopo_la_modifica_resta_scelto_il_pezzo() {
    for svg in [riscritto(), spostato(), annidato()] {
        for (id, valore) in [
            ("object.move", json!({ "dx": 5, "dy": 5 })),
            ("paint.setFill", json!({ "color": "#123456" })),
            ("object.setProps", json!({ "opacity": 30 })),
        ] {
            let e = esito(&svg, id, PEZZO, valore);
            assert_eq!(e.refused, None, "{id}");
            assert_eq!(e.selection, [PEZZO], "{id}");
            let dopo = applica(&svg, &ops_di(&e)).expect("si applica");
            assert_eq!(il_resto(&svg), il_resto(&dopo), "{id}");
        }
    }
}

#[test]
fn modifica_contenuto_sceglie_i_pezzi() {
    let e = esito(
        &riscritto(),
        "object.clippingMask.editContents",
        GRUPPO,
        Value::Null,
    );
    assert_eq!(e.selection, [PEZZO, "ob2b2b2b2", "od4d4d4d4"]);
}

#[test]
fn un_pezzo_bloccato_o_nascosto_non_cambia() {
    let svg = annidato();
    let sposta = json!({ "dx": 5, "dy": 5 });
    let e = esito(&svg, "object.move", "oe5e5e5e5", sposta.clone());
    assert_eq!(e.refused, Some(DrawingRefusal::Locked));
    // Il gruppo riscritto per un altro pezzo li tiene al loro posto, com'erano.
    let dopo = fa(&svg, "object.move", PEZZO, sposta);
    for (id, stato) in [
        ("oc3c3c3c3", r#"display="none""#),
        ("oe5e5e5e5", r#"fub:locked="true""#),
    ] {
        let (_, suo) = dopo.split_once(&format!("id=\"{id}\"")).expect("c'è");
        assert!(
            suo.split_once('>').expect("chiuso").0.contains(stato),
            "{dopo}"
        );
    }
}

#[test]
fn la_forma_che_ritaglia_si_sceglie_e_si_cambia() {
    for (caso, svg, chi) in [
        ("semplice", riscritto(), GRUPPO),
        ("da un pezzo", riscritto(), PEZZO),
        ("transform", spostato(), GRUPPO),
        ("annidato, fuori", annidato(), GRUPPO),
        ("annidato, dentro", annidato(), DENTRO),
        ("annidato, da un pezzo", annidato(), PEZZO),
    ] {
        let forma = forma(&svg, chi);
        let prima = d_del_ritaglio(&svg, &forma).to_string();
        let sposta = |svg: &str, dx: i32| {
            let e = esito(svg, "object.move", &forma, json!({ "dx": dx, "dy": 0 }));
            assert_eq!(e.refused, None, "{caso}");
            assert_eq!(e.selection, [forma.as_str()], "{caso}");
            applica(svg, &ops_di(&e)).expect("si applica")
        };
        let mossa = sposta(&svg, 7);
        assert_ne!(d_del_ritaglio(&mossa, &forma), prima, "{caso}");
        assert_eq!(il_resto(&svg), il_resto(&mossa), "{caso}");
        // I pezzi non si muovono con lei, e un secondo gesto la trova ancora.
        let pezzo = |svg: &str| {
            let (_, suo) = svg.split_once("<rect id=\"oa1a1a1a1\"").expect("c'è");
            suo.split_once('>').expect("chiuso").0.to_string()
        };
        assert_eq!(pezzo(&svg), pezzo(&mossa), "{caso}");
        let tornata = sposta(&mossa, -7);
        assert_eq!(d_del_ritaglio(&tornata, &forma), prima, "{caso}");
    }
}

/// Un pezzo cambiato riscrive il gruppo: le sue forme che ritagliano tengono l'id.
#[test]
fn le_forme_tengono_l_id_quando_il_gruppo_si_riscrive() {
    let svg = annidato();
    let forme = [forma(&svg, GRUPPO), forma(&svg, DENTRO)];
    assert_ne!(forme[0], forme[1]);
    let dopo = fa(&svg, "object.move", PEZZO, json!({ "dx": 5, "dy": 5 }));
    assert_eq!([forma(&dopo, GRUPPO), forma(&dopo, DENTRO)], forme);
}

#[test]
fn la_forma_non_si_toglie_da_sola() {
    let svg = riscritto();
    let e = esito(&svg, "edit.clear", &forma(&svg, GRUPPO), Value::Null);
    assert_eq!(e.refused, Some(DrawingRefusal::Unsupported), "{e:?}");
}
