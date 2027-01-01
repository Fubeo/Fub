//! I pezzi di un gruppo ritagliato che Fub ha riscritto si cambiano come quelli di un gruppo
//! ritagliato semplice. Il file tiene il gruppo espanso, e il ritaglio in una sua `<defs>`: la
//! scena non legge i pezzi, la ricetta sì.
#![cfg(feature = "completo")]

use crate::common::applica::applica;
use crate::common::{disegni_con_inter, esegui, nodo, ops_di};
use fub_abi::{DrawingCommandRequest, DrawingOutcome, DrawingRefusal};
use fub_disegno::famiglie::Filtro;
use fub_disegno::motore::Disegno;
use serde_json::{json, Value};

pub const GRUPPO: &str = "g1a2b3c4d";

/// Un gruppo ritagliato con un rettangolo rosso, uno verde contornato e due parole.
pub const SEMPLICE: &str = r##"<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" viewBox="0 0 400 300" width="400" height="300"><rect id="fub-paper" fub:role="paper" x="0" y="0" width="400" height="300" fill="#ffffff"/><defs id="fub-defs"><clipPath id="r1c1c1c1c" fub:role="private" clipPathUnits="userSpaceOnUse"><path id="r2c2c2c2c" d="M20 20 L320 20 L320 120 L20 120 Z"/></clipPath></defs><g id="g1a2b3c4d" clip-path="url(#r1c1c1c1c)"><rect id="oa1a1a1a1" x="20" y="20" width="40" height="30" fill="#ff0000"/><rect id="ob2b2b2b2" x="200" y="20" width="40" height="30" fill="#00ff00" stroke="#000000" stroke-width="2"/><text id="od4d4d4d4" x="30" y="100" font-family="Inter" font-size="20" fill="#000000"><tspan x="30" dy="0">Ciao &amp; mondo</tspan></text></g></svg>"##;

pub fn apri(svg: &str) -> Disegno {
    let disegni = disegni_con_inter();
    disegni.filtra(Filtro::Tutte);
    Disegno::apri_con(&disegni, svg).expect("si apre").0
}

pub fn esito(svg: &str, id: &str, scelto: &str, valore: Value) -> DrawingOutcome {
    let mut d = apri(svg);
    d.comando(DrawingCommandRequest {
        revision: d.revisione(),
        id: format!("disegno.{id}"),
        selection: vec![scelto.to_string()],
        value: valore,
        preview: false,
    })
    .unwrap_or_else(|e| panic!("{id}: {e:?}"))
}

/// Il file dopo un comando, che deve riuscire.
pub fn fa(svg: &str, id: &str, scelto: &str, valore: Value) -> String {
    let e = esito(svg, id, scelto, valore);
    assert_eq!(e.refused, None, "{id} {scelto}");
    assert!(e.ops.is_some(), "{id} {scelto}: {e:?}");
    applica(svg, &ops_di(&e)).unwrap_or_else(|e| panic!("{id} {scelto}: {e}"))
}

/// Lo stesso gruppo, con la ricetta: l'opacità lo fa riscrivere.
pub fn riscritto() -> String {
    let svg = fa(
        SEMPLICE,
        "object.setProps",
        GRUPPO,
        json!({ "opacity": 50 }),
    );
    assert!(svg.contains("<vectorcraft:recipe"), "{svg}");
    svg
}

/// I comandi più comuni su un pezzo.
fn comandi() -> Vec<(&'static str, Value)> {
    vec![
        ("object.move", json!({ "dx": 5, "dy": 5 })),
        ("object.nudge", json!({ "dx": 5, "dy": 5 })),
        ("object.scale", json!({ "sx": 150, "sy": 150 })),
        ("object.rotate", json!({ "angle": 30 })),
        ("paint.setFill", json!({ "color": "#123456" })),
        ("paint.setStroke", json!({ "color": "#123456" })),
        ("object.setProps", json!({ "opacity": 30 })),
        ("edit.duplicate", Value::Null),
        ("edit.clear", Value::Null),
    ]
}

/// Il gruppo di `svg`, con lo stesso nome per ogni id che non è di un suo pezzo.
fn gruppo(svg: &str) -> String {
    let noti = ["oa1a1a1a1", "ob2b2b2b2", "od4d4d4d4", GRUPPO];
    let da = svg.find("<g id=\"g1a2b3c4d\"").expect("il gruppo");
    let mut fuori = svg[da..].to_string();
    for (segno, fine) in [("id=\"", "\""), ("url(#", ")")] {
        let mut parti = fuori.split(segno);
        let mut s = parti.next().unwrap_or_default().to_string();
        for p in parti {
            let (id, resto) = p.split_once(fine).expect("chiuso");
            s = s + segno + if noti.contains(&id) { id } else { "x" } + fine + resto;
        }
        fuori = s;
    }
    fuori
}

/// Uguali, coi numeri vicini: le due strade arrotondano in momenti diversi.
fn uguali(a: &str, b: &str) -> bool {
    let parti = |s: &str| -> Vec<String> {
        s.split(|c: char| c.is_ascii_whitespace() || matches!(c, '"' | '(' | ')' | ','))
            .map(str::to_string)
            .collect()
    };
    let (a, b) = (parti(a), parti(b));
    let numero = |s: &str| {
        s.trim_start_matches(|c: char| c.is_ascii_alphabetic())
            .parse::<f64>()
    };
    a.len() == b.len()
        && a.iter().zip(&b).all(|(a, b)| {
            a == b || matches!((numero(a), numero(b)), (Ok(a), Ok(b)) if (a - b).abs() < 0.02)
        })
}

#[test]
fn un_comando_su_un_pezzo_fa_come_sul_gruppo_semplice() {
    let riscritto = riscritto();
    for (id, valore) in comandi() {
        for pezzo in ["oa1a1a1a1", "ob2b2b2b2", "od4d4d4d4"] {
            let ora = fa(&riscritto, id, pezzo, valore.clone());
            // Prima il comando sul gruppo semplice, poi l'opacità che lo fa riscrivere.
            let prima = fa(SEMPLICE, id, pezzo, valore.clone());
            let prima = fa(&prima, "object.setProps", GRUPPO, json!({ "opacity": 50 }));
            let (ora, prima) = (gruppo(&ora), gruppo(&prima));
            assert!(
                uguali(&ora, &prima),
                "{id} {pezzo}\n{}\n{}",
                &ora[..900.min(ora.len())],
                &prima[..900.min(prima.len())]
            );
        }
    }
}

#[test]
fn l_ordine_dei_pezzi_si_cambia() {
    let svg = fa(
        &riscritto(),
        "object.arrange.bringToFront",
        "oa1a1a1a1",
        Value::Null,
    );
    let posto = |id: &str| svg.find(&format!("id=\"{id}\"")).expect("c'è");
    assert!(posto("ob2b2b2b2") < posto("od4d4d4d4"), "{svg}");
    assert!(posto("od4d4d4d4") < posto("oa1a1a1a1"), "{svg}");
}

#[test]
fn piu_modifiche_di_fila_si_sommano() {
    let mut svg = riscritto();
    for (id, v) in [
        ("object.move", json!({ "dx": 5, "dy": 0 })),
        ("paint.setFill", json!({ "color": "#123456" })),
        ("object.move", json!({ "dx": 0, "dy": 7 })),
    ] {
        svg = fa(&svg, id, "oa1a1a1a1", v);
    }
    let k = svg.find("<rect id=\"oa1a1a1a1\"").expect("il pezzo");
    assert!(
        svg[k..].starts_with(
            r##"<rect id="oa1a1a1a1" x="25" y="27" width="40" height="30" fill="#123456"/>"##
        ),
        "{}",
        &svg[k..k + 120]
    );
}

#[test]
fn un_pezzo_di_un_gruppo_dentro_il_gruppo_si_cambia() {
    let dentro = r#"<g id="g5e5e5e5e"><rect id="oa1a1a1a1""#;
    let svg = SEMPLICE
        .replace(r#"<rect id="oa1a1a1a1""#, dentro)
        .replace(r#"<text id="od"#, r#"</g><text id="od"#);
    let svg = fa(&svg, "object.setProps", GRUPPO, json!({ "opacity": 50 }));
    for pezzo in ["oa1a1a1a1", "g5e5e5e5e"] {
        let svg = fa(&svg, "object.move", pezzo, json!({ "dx": 5, "dy": 5 }));
        assert!(
            svg.contains(r#"<rect id="oa1a1a1a1" x="25" y="25""#),
            "{svg}"
        );
        assert_eq!(
            svg.contains(r#"<rect id="ob2b2b2b2" x="205" y="25""#),
            pezzo == "g5e5e5e5e",
            "{svg}"
        );
    }
}

#[test]
fn un_pezzo_bloccato_lo_dice() {
    let svg = SEMPLICE.replace(
        r#"<rect id="oa1a1a1a1""#,
        r#"<rect id="oa1a1a1a1" fub:locked="true""#,
    );
    let svg = fa(&svg, "object.setProps", GRUPPO, json!({ "opacity": 50 }));
    let e = esito(
        &svg,
        "object.move",
        "oa1a1a1a1",
        json!({ "dx": 5, "dy": 5 }),
    );
    assert_eq!(e.refused, Some(DrawingRefusal::Locked));
}

/// La scena del client non vede il pezzo: per lei resta scelto il gruppo.
#[test]
fn dopo_la_modifica_e_scelto_il_gruppo() {
    let e = esito(
        &riscritto(),
        "object.move",
        "oa1a1a1a1",
        json!({ "dx": 5, "dy": 5 }),
    );
    assert_eq!(e.selection, [GRUPPO]);
}

/// Ctrl e il trascinamento prendono il pezzo sotto il puntatore, senza il gruppo.
#[test]
fn ctrl_e_il_trascinamento_spostano_il_pezzo() {
    let svg = riscritto();
    let mut d = apri(&svg);
    let ev = |kind: &str, x: f64, y: f64| {
        json!({ "kind": kind, "x": x, "y": y, "pressure": 0.5, "shift": false, "alt": false,
                "cmd": true })
    };
    let gesto = json!({
        "revision": d.revisione(), "phase": "commit", "tool": "select", "layer": null,
        "selection": [], "zoom": 1, "snap": { "grid": null, "free": true },
        "style": { "stroke": "#0000ff", "width": 3, "fill": "#ff0000" },
        "events": [ev("down", 30.0, 30.0), ev("move", 45.0, 37.0), ev("up", 50.0, 40.0)],
        "inputs": [],
    });
    let e = d
        .gesto(serde_json::from_value(gesto).expect("il gesto si legge"))
        .expect("il gesto");
    assert_eq!(e.refused, None, "{e:?}");
    let svg = applica(&svg, &ops_di(&e)).expect("si applica");
    assert!(
        svg.contains(r#"<rect id="oa1a1a1a1" x="40" y="30""#),
        "{svg}"
    );
    assert!(
        svg.contains(r#"<rect id="ob2b2b2b2" x="200" y="20""#),
        "{svg}"
    );
    assert_eq!(e.selection, [GRUPPO]);
}

/// La scheda Livelli porta un pezzo in un altro livello: c'è una volta sola, con lo stesso id.
#[test]
fn un_pezzo_esce_dal_gruppo() {
    let livello = r#"<g id="l1a2b3c4d" fub:layer="Altro"/></svg>"#;
    let titolo = r#"<title>Parole</title><tspan"#;
    let semplice = SEMPLICE.replace("<tspan", titolo);
    let svg = fa(
        &semplice,
        "object.setProps",
        GRUPPO,
        json!({ "opacity": 50 }),
    )
    .replace("</svg>", livello);
    // Nel motore i pezzi non hanno nome: si trovano da ciò che hanno di loro.
    for (pezzo, suo) in [("oa1a1a1a1", "#ff0000"), ("od4d4d4d4", "Ciao & mondo")] {
        let mut d = apri(&svg);
        let chi = nodo(&mut d, suo);
        let altro = nodo(&mut d, "l1a2b3c4d");
        let dove = json!({ "id": chi, "parent": altro, "index": 0 });
        let e = esegui(&mut d, "node.move", &[], dove).expect("il comando gira");
        assert_eq!(e.refused, None, "{pezzo}: {e:?}");
        let svg = applica(&svg, &ops_di(&e)).expect("si applica");
        let posti: Vec<usize> = svg
            .match_indices(&format!("id=\"{pezzo}\""))
            .map(|(k, _)| k)
            .collect();
        let gruppo = svg.find(&format!("<g id=\"{GRUPPO}\"")).expect("il gruppo");
        let fine = gruppo + svg[gruppo..].find("</g></g>").expect("chiuso");
        assert_eq!(posti.len(), 1, "{pezzo}");
        assert!(
            !(gruppo..fine).contains(&posti[0]),
            "{pezzo} è ancora dentro"
        );
        let mut d = apri(&svg);
        nodo(&mut d, "Ciao & mondo");
        assert_eq!(svg.matches("<title>Parole</title>").count(), 1, "{pezzo}");
    }
}

/// Separato il gruppo, ogni pezzo c'è una volta sola, con il suo id.
#[test]
fn il_gruppo_si_separa_nei_suoi_pezzi() {
    let svg = fa(&riscritto(), "object.ungroup", GRUPPO, json!({}));
    assert!(!svg.contains(&format!("id=\"{GRUPPO}\"")), "{svg}");
    for pezzo in ["oa1a1a1a1", "ob2b2b2b2", "od4d4d4d4"] {
        assert_eq!(svg.matches(&format!("id=\"{pezzo}\"")).count(), 1, "{svg}");
        fa(&svg, "object.move", pezzo, json!({ "dx": 5, "dy": 5 }));
    }
}
