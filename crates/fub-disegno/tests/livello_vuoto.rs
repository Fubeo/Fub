//! Un livello senza oggetti si apre come uno pieno: l'opacità, la fusione,
//! l'isolamento, il blocco e la visibilità sono quelli del file, e le
//! modifiche li cambiano o li lasciano, senza riaprire.

#![cfg(feature = "completo")]

use crate::common::{self, applica::applica};
use crate::livello_isolato::{apri, comando, dopo, trasparenza};
use fub_abi::DrawingOutcome;
use serde_json::{json, Value};

const VUOTO: &str = "l2b2b2b2b";
const PIENO: &str =
    "<rect id=\"ob2b2b2b2\" x=\"20\" y=\"10\" width=\"40\" height=\"40\" fill=\"#56b4e9\"/>";

/// Ogni aspetto che un livello può avere scritto: gli stessi attributi
/// prendono un livello vuoto e uno pieno.
const ASPETTI: [&str; 8] = [
    "",
    " style=\"isolation: isolate\"",
    " opacity=\"0.5\"",
    " style=\"opacity: 0.25\"",
    " style=\"mix-blend-mode: multiply\"",
    " opacity=\"0.25\" style=\"mix-blend-mode: color-dodge; isolation: isolate\"",
    " display=\"none\" style=\"isolation: isolate\"",
    " fub:locked=\"true\" opacity=\"0.5\"",
];

/// Il livello «Due», con gli attributi `piu` e dentro `figli`, sopra «Uno».
fn disegno(piu: &str, figli: &str) -> String {
    format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" xmlns:fub=\"https://fubeo.github.io/ns/scene/1\" fub:version=\"1\" viewBox=\"0 0 400 300\" width=\"400\" height=\"300\">\n<rect id=\"fub-paper\" fub:role=\"paper\" x=\"0\" y=\"0\" width=\"400\" height=\"300\" fill=\"#ffffff\"/>\n<g id=\"l1a1a1a1a\" fub:layer=\"Uno\">\n<rect id=\"oa1a1a1a1\" x=\"10\" y=\"10\" width=\"40\" height=\"40\" fill=\"#d55e00\"/>\n</g>\n<g id=\"{VUOTO}\" fub:layer=\"Due\"{piu}>{figli}</g>\n</svg>\n"
    )
}

/// Il livello nell'albero del motore, a qualunque profondità.
fn cerca(livelli: &Value) -> Option<&Value> {
    livelli.as_array()?.iter().find_map(|l| {
        if l["name"] == VUOTO {
            Some(l)
        } else {
            cerca(&l["children"])
        }
    })
}

/// Ciò che il motore sa del livello: il pannello Trasparenza, e se si vede e
/// se è bloccato per il pannello Livelli.
fn stato(svg: &str) -> Value {
    let mut t = trasparenza(svg, VUOTO);
    t.as_object_mut().unwrap().remove("ids");
    let letto = comando(&mut apri(svg), "document.inspect", &[], json!({}));
    let letto = serde_json::to_value(letto.reading.expect("la lettura")).unwrap();
    let livello = cerca(&letto["layers"]).unwrap_or_else(|| panic!("il livello non c'è: {letto}"));
    json!([t, livello["visible"], livello["locked"]])
}

/// Il tag d'apertura del livello, dopo il suo id.
fn tag(svg: &str) -> &str {
    let coda = svg.split(&format!("id=\"{VUOTO}\"")).nth(1).unwrap();
    coda.split('>').next().unwrap()
}

/// `layer.setProps` sul livello, con `valore`.
fn cambia(svg: &str, mut valore: Value) -> DrawingOutcome {
    let mut d = apri(svg);
    valore["id"] = json!(common::nodo(&mut d, VUOTO));
    comando(&mut d, "layer.setProps", &[], valore)
}

#[test]
fn un_livello_vuoto_si_apre_come_uno_pieno() {
    for aspetto in ASPETTI {
        assert_eq!(
            stato(&disegno(aspetto, "")),
            stato(&disegno(aspetto, PIENO)),
            "{aspetto}"
        );
    }
}

#[test]
fn nome_visibilita_e_blocco_lasciano_l_aspetto_del_livello_vuoto() {
    let aspetto = " opacity=\"0.25\" style=\"mix-blend-mode: color-dodge; isolation: isolate\"";
    let svg = disegno(aspetto, "");
    for valore in [
        json!({"name": "Tre"}),
        json!({"visible": false}),
        json!({"locked": true}),
    ] {
        let nuovo = dopo(&svg, &cambia(&svg, valore.clone()));
        assert!(tag(&nuovo).contains(aspetto.trim()), "{valore}: {nuovo}");
    }
}

#[test]
fn opacita_e_fusione_di_un_livello_vuoto_si_cambiano() {
    let svg = disegno(" opacity=\"0.5\" style=\"isolation: isolate\"", "");
    for (valore, atteso) in [
        (
            json!({"opacity": 80}),
            " opacity=\"0.8\" style=\"isolation: isolate\"",
        ),
        (json!({"opacity": 100}), " style=\"isolation: isolate\""),
        (
            json!({"blend": "Multiply"}),
            " opacity=\"0.5\" style=\"isolation: isolate; mix-blend-mode: multiply\"",
        ),
    ] {
        let esito = comando(
            &mut apri(&svg),
            "transparency.set",
            &[VUOTO],
            valore.clone(),
        );
        let nuovo = dopo(&svg, &esito);
        assert_eq!(
            tag(&nuovo),
            format!(" fub:layer=\"Due\"{atteso}"),
            "{valore}"
        );
        // Il resto del file è quello di prima.
        assert_eq!(nuovo.replace(tag(&nuovo), tag(&svg)), svg);
    }
}

#[test]
fn la_copia_di_un_livello_vuoto_ne_ha_l_aspetto() {
    for aspetto in &ASPETTI[..6] {
        let svg = disegno(aspetto, "");
        let mut d = apri(&svg);
        let nodo = common::nodo(&mut d, VUOTO);
        let esito = comando(&mut d, "layer.duplicate", &[], json!({"ids": [nodo]}));
        let nuovo = dopo(&svg, &esito);
        let id = (nuovo.split("\" fub:layer=\"Due copia\"").next().unwrap())
            .rsplit("id=\"")
            .next()
            .unwrap();
        let leggi = |id: &str| {
            let mut t = trasparenza(&nuovo, id);
            t.as_object_mut().unwrap().remove("ids");
            t
        };
        assert_eq!(leggi(id), leggi(VUOTO), "{nuovo}");
        // Il resto del file, tolta la copia, è quello di prima.
        assert_eq!(tag(&nuovo), tag(&svg));
    }
}

/// Un oggetto che entra nel livello vuoto: nel file si aggiunge lui, e
/// l'aspetto del livello resta com'è scritto.
#[test]
fn disegnare_in_un_livello_vuoto_aggiunge_solo_l_oggetto() {
    for aspetto in &ASPETTI[..6] {
        let svg = disegno(aspetto, "");
        let esito = comando(
            &mut apri(&svg),
            "shape.rectangle",
            &[],
            json!({"x": 60, "y": 60, "width": 30, "height": 20}),
        );
        assert!(esito.refused.is_none(), "{:?}", esito.refused);
        let ops = serde_json::from_str(esito.ops.as_ref().unwrap()).unwrap();
        let nuovo = applica(&svg, &ops).unwrap();
        assert_eq!(tag(&nuovo), tag(&svg), "{nuovo}");
        let dentro = nuovo.split(tag(&svg)).nth(1).unwrap();
        assert!(dentro.contains("<rect "), "{nuovo}");
    }
}
