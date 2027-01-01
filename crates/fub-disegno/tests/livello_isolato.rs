//! Un livello che isola la fusione (`style="isolation: isolate"`, formato
//! della scena, effetti §5): il motore lo sa quando il disegno si apre, le
//! modifiche non gliela tolgono, e la copia di un livello la porta con
//! l'opacità e il modo di fusione dell'originale.

#![cfg(feature = "completo")]

use crate::common::{self, applica::applica};
use fub_abi::{DrawingCommandRequest, DrawingOutcome};
use fub_disegno::famiglie::Filtro;
use fub_disegno::motore::Disegno;
use serde_json::{json, Value};

const SOPRA: &str = "l2b2b2b2b";

fn quadro(id: &str, x: u32, piu: &str) -> String {
    format!(
        "<rect id=\"{id}\" x=\"{x}\" y=\"10\" width=\"40\" height=\"40\" fill=\"#56b4e9\"{piu}/>"
    )
}

/// Due livelli: «Due», con gli attributi `piu`, sta sopra «Uno» o dentro di
/// lui (`sotto`).
fn disegno(piu: &str, sotto: bool) -> String {
    let due = format!(
        "<g id=\"{SOPRA}\" fub:layer=\"Due\"{piu}>\n{}\n{}\n</g>",
        quadro("ob2b2b2b2", 20, ""),
        quadro("oc3c3c3c3", 30, " style=\"mix-blend-mode: multiply\"")
    );
    let (dentro, accanto) = if sotto {
        (due.as_str(), "")
    } else {
        ("", due.as_str())
    };
    format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" xmlns:fub=\"https://fubeo.github.io/ns/scene/1\" fub:version=\"1\" viewBox=\"0 0 400 300\" width=\"400\" height=\"300\">\n<rect id=\"fub-paper\" fub:role=\"paper\" x=\"0\" y=\"0\" width=\"400\" height=\"300\" fill=\"#ffffff\"/>\n<g id=\"l1a1a1a1a\" fub:layer=\"Uno\">\n{}\n{dentro}</g>\n{accanto}\n</svg>\n",
        quadro("oa1a1a1a1", 10, "")
    )
}

pub(crate) fn apri(svg: &str) -> Disegno {
    let ds = common::disegni();
    ds.filtra(Filtro::Tutte);
    let (d, aperto) = Disegno::apri_con(&ds, svg).expect("il disegno si apre");
    assert!(aperto.losses.is_empty(), "{:?}", aperto.losses);
    d
}

pub(crate) fn comando(d: &mut Disegno, id: &str, scelti: &[&str], value: Value) -> DrawingOutcome {
    d.comando(DrawingCommandRequest {
        revision: 0,
        id: format!("disegno.{id}"),
        selection: scelti.iter().map(|s| s.to_string()).collect(),
        value,
        preview: false,
    })
    .expect("il comando risponde")
}

pub(crate) fn dopo(svg: &str, esito: &DrawingOutcome) -> String {
    assert!(esito.refused.is_none(), "{:?}", esito.refused);
    let ops = serde_json::from_str(esito.ops.as_ref().expect("un passo")).unwrap();
    applica(svg, &ops).expect("si applica")
}

/// Ciò che il pannello Trasparenza del motore legge dell'elemento `id`.
pub(crate) fn trasparenza(svg: &str, id: &str) -> Value {
    let esito = comando(&mut apri(svg), "transparency.info", &[id], json!({}));
    serde_json::to_value(esito.reading.expect("la lettura")).unwrap()
}

/// Il file dopo `layer.duplicate` del livello «Due», e l'id della copia.
fn duplicato(svg: &str) -> (String, String) {
    let mut d = apri(svg);
    let nodo = common::nodo(&mut d, SOPRA);
    let esito = comando(&mut d, "layer.duplicate", &[], json!({"ids": [nodo]}));
    let nuovo = dopo(svg, &esito);
    let prima = nuovo.split("\" fub:layer=\"Due copia\"").next().unwrap();
    let id = prima.rsplit("id=\"").next().unwrap().to_string();
    (nuovo, id)
}

#[test]
fn un_livello_isolato_si_apre_isolato() {
    for sotto in [false, true] {
        let svg = disegno(" style=\"isolation: isolate\"", sotto);
        assert_eq!(trasparenza(&svg, SOPRA)["isolate"], true, "sotto={sotto}");
        let svg = disegno("", sotto);
        assert_eq!(trasparenza(&svg, SOPRA)["isolate"], false, "sotto={sotto}");
    }
}

/// In un disegno senza livelli i gruppi in cima sono per l'importazione dei
/// livelli, che l'apertura riporta a gruppi: l'isolamento segue.
#[test]
fn un_gruppo_di_un_disegno_senza_livelli_si_apre_isolato() {
    let svg = disegno(" style=\"isolation: isolate\"", false)
        .replace(" fub:layer=\"Uno\"", "")
        .replace(" fub:layer=\"Due\"", "");
    assert_eq!(trasparenza(&svg, SOPRA)["isolate"], true);
}

#[test]
fn le_modifiche_lasciano_lo_stile_del_livello() {
    for sotto in [false, true] {
        let svg = disegno(" style=\"isolation: isolate\"", sotto);
        let nodo = common::nodo(&mut apri(&svg), SOPRA);
        for (id, scelti, valore) in [
            ("object.move", vec!["oa1a1a1a1"], json!({"dx": 5, "dy": 0})),
            ("object.move", vec!["ob2b2b2b2"], json!({"dx": 5, "dy": 0})),
            ("layer.setProps", vec![], json!({"id": nodo, "name": "Tre"})),
            (
                "layer.setProps",
                vec![],
                json!({"id": nodo, "visible": false}),
            ),
        ] {
            let esito = comando(&mut apri(&svg), id, &scelti, valore);
            let nuovo = dopo(&svg, &esito);
            let coda = nuovo.split(SOPRA).nth(1).unwrap();
            let tag = coda.split('>').next().unwrap();
            assert!(
                tag.contains("style=\"isolation: isolate\""),
                "{id}: {nuovo}"
            );
        }
    }
}

#[test]
fn la_copia_di_un_livello_tiene_isolamento_opacita_e_fusione() {
    for aspetto in [
        "",
        " style=\"isolation: isolate\"",
        " opacity=\"0.5\"",
        " style=\"mix-blend-mode: multiply\"",
        " opacity=\"0.25\" style=\"mix-blend-mode: color-dodge; isolation: isolate\"",
    ] {
        for sotto in [false, true] {
            let svg = disegno(aspetto, sotto);
            let (nuovo, id) = duplicato(&svg);
            let coda = nuovo.split(&format!("id=\"{id}\"")).nth(1).unwrap();
            let tag = coda.split('>').next().unwrap();
            assert_eq!(tag, format!(" fub:layer=\"Due copia\"{aspetto}"), "{nuovo}");
            // Riaperto, il motore legge la copia come l'originale.
            let leggi = |id: &str| {
                let mut t = trasparenza(&nuovo, id);
                t.as_object_mut().unwrap().remove("ids");
                t
            };
            assert_eq!(leggi(&id), leggi(SOPRA), "{nuovo}");
        }
    }
}
