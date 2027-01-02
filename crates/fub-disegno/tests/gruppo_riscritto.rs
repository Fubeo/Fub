//! Un gruppo riscritto intero non deve perdere ciò che il motore non conosce
//! (elementi estranei che non disegna, parti non mappate o approssimate dentro).
#![cfg(feature = "completo")]

use std::sync::Arc;

use crate::common;

use common::applica::applica;
use common::nodo;
use fub_abi::{DrawingCommandRequest, DrawingOutcome, DrawingRefusal};
use fub_disegno::famiglie::Filtro;
use fub_disegno::motore::{Disegni, Disegno};
use serde_json::{json, Value};

const PROLOGO: &str = r##"<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" viewBox="0 0 400 300" width="400" height="300">
  <rect id="fub-paper" fub:role="paper" x="0" y="0" width="400" height="300" fill="#ffffff"/>
"##;

const FOREIGN: &str = r#"<foreignObject x="80" y="20" width="60" height="40"><p xmlns="http://www.w3.org/1999/xhtml">ciao</p></foreignObject>"#;

/// Un foglio con `dentro` dopo la carta: il primo elemento ha il percorso `[1]`.
fn foglio(dentro: &str) -> String {
    format!("{PROLOGO}{dentro}\n</svg>\n")
}

/// Il gruppo della prova, con il rettangolo e il `pezzo` sotto verifica.
fn gruppo(pezzo: &str) -> String {
    let riga = if pezzo.is_empty() {
        String::new()
    } else {
        format!("\n    {pezzo}")
    };
    foglio(&format!(
        r##"  <g id="g1a2b3c4d" opacity="0.5">
    <rect id="oa1a1a1a1" x="20" y="20" width="40" height="30" fill="#cc0000"/>{riga}
  </g>"##
    ))
}

fn motore() -> Arc<Disegni> {
    let disegni = common::disegni_con_inter();
    disegni.filtra(Filtro::Tutte);
    disegni
}

fn apri(svg: &str) -> Disegno {
    Disegno::apri_con(&motore(), svg).expect("si apre").0
}

fn comando(d: &mut Disegno, id: &str, scelti: &[&str], valore: Value) -> DrawingOutcome {
    d.comando(DrawingCommandRequest {
        revision: d.revisione(),
        id: format!("disegno.{id}"),
        selection: scelti.iter().map(|s| s.to_string()).collect(),
        value: valore,
        preview: false,
    })
    .unwrap_or_else(|e| panic!("{id}: {e:?}"))
}

/// Il file dopo le operazioni dell'esito.
fn dopo(svg: &str, esito: &DrawingOutcome) -> String {
    assert_eq!(esito.refused, None, "{esito:?}");
    applica(svg, &common::ops_di(esito)).expect("le operazioni si applicano")
}

#[test]
fn riscrivere_un_gruppo_con_foreign_object_e_rifiutato() {
    let svg = gruppo(FOREIGN);
    let mut d = apri(&svg);
    let esito = comando(
        &mut d,
        "transparency.set",
        &["g1a2b3c4d"],
        json!({ "opacity": 50, "blend": "multiply" }),
    );
    assert_eq!(esito.refused, Some(DrawingRefusal::Unmapped), "{esito:?}");
    assert_eq!(esito.ops, None, "{esito:?}");
}

#[test]
fn riscrivere_un_gruppo_con_foreign_object_annidato_e_rifiutato() {
    for interno in [
        format!(r#"<g id="g2b3c4d5e">{FOREIGN}</g>"#),
        format!(
            r##"<g id="g2b3c4d5e"><rect id="ob2b2b2b2" x="25" y="25" width="10" height="10" fill="#0000cc"/>{FOREIGN}</g>"##
        ),
    ] {
        let svg = gruppo(&interno);
        let mut d = apri(&svg);
        let esito = comando(
            &mut d,
            "transparency.set",
            &["g1a2b3c4d"],
            json!({ "opacity": 50, "blend": "multiply" }),
        );
        assert_eq!(
            esito.refused,
            Some(DrawingRefusal::Unmapped),
            "{interno}: {esito:?}"
        );
        assert_eq!(esito.ops, None, "{interno}: {esito:?}");
    }
}

#[test]
fn riscrivere_un_gruppo_con_elemento_di_altra_app_e_rifiutato() {
    let svg = gruppo(r#"<altro:nota xmlns:altro="https://esempio.it/altro">x</altro:nota>"#);
    let mut d = apri(&svg);
    let esito = comando(
        &mut d,
        "transparency.set",
        &["g1a2b3c4d"],
        json!({ "opacity": 50, "blend": "multiply" }),
    );
    assert_eq!(esito.refused, Some(DrawingRefusal::Unmapped), "{esito:?}");
    assert_eq!(esito.ops, None, "{esito:?}");
}

#[test]
fn riscrivere_un_gruppo_senza_estranei_passa() {
    let svg = gruppo("");
    let mut d = apri(&svg);
    let esito = comando(
        &mut d,
        "transparency.set",
        &["g1a2b3c4d"],
        json!({ "opacity": 50, "blend": "multiply" }),
    );
    let file = dopo(&svg, &esito);
    assert!(file.contains(r#"id="oa1a1a1a1""#), "{file}");
    assert!(file.contains("mix-blend-mode:multiply"), "{file}");
}

#[test]
fn riscrivere_un_gruppo_con_solo_un_commento_passa() {
    let svg = gruppo("<!-- appunto -->");
    let mut d = apri(&svg);
    let esito = comando(
        &mut d,
        "transparency.set",
        &["g1a2b3c4d"],
        json!({ "opacity": 50, "blend": "multiply" }),
    );
    let file = dopo(&svg, &esito);
    assert!(file.contains("mix-blend-mode:multiply"), "{file}");
}

#[test]
fn eliminare_un_gruppo_con_foreign_object_passa() {
    let svg = gruppo(FOREIGN);
    let mut d = apri(&svg);
    let esito = comando(&mut d, "edit.clear", &["g1a2b3c4d"], json!({}));
    let file = dopo(&svg, &esito);
    assert!(!file.contains("g1a2b3c4d"), "{file}");
    assert!(!file.contains("foreignObject"), "{file}");
}

#[test]
fn cambiare_solo_il_rettangolo_lascia_intatto_il_foreign_object() {
    let svg = gruppo(FOREIGN);
    let mut d = apri(&svg);
    let esito = comando(
        &mut d,
        "transparency.set",
        &["oa1a1a1a1"],
        json!({ "opacity": 50, "blend": "multiply" }),
    );
    let file = dopo(&svg, &esito);
    assert!(file.contains(FOREIGN), "{file}");
}

#[test]
fn riscrivere_un_gruppo_con_parte_approssimata_e_rifiutato() {
    let svg = foglio(
        r##"  <defs><filter id="fsfoca"><feGaussianBlur stdDeviation="2"/></filter></defs>
  <g id="g1a2b3c4d" opacity="0.5">
    <rect id="oa1a1a1a1" x="20" y="20" width="40" height="30" fill="#cc0000" filter="url(#fsfoca)"/>
  </g>"##,
    );
    let mut d = apri(&svg);
    let esito = comando(
        &mut d,
        "transparency.set",
        &["g1a2b3c4d"],
        json!({ "opacity": 50, "blend": "multiply" }),
    );
    assert_eq!(esito.refused, Some(DrawingRefusal::Unmapped), "{esito:?}");
    assert_eq!(esito.ops, None, "{esito:?}");
}

#[test]
fn riscrivere_un_gruppo_con_collegamento_estraneo_e_rifiutato() {
    let svg = gruppo(
        r##"<a href="https://esempio.it"><rect x="80" y="20" width="40" height="30" fill="#cc0000"/></a>"##,
    );
    let mut d = apri(&svg);
    let esito = comando(
        &mut d,
        "transparency.set",
        &["g1a2b3c4d"],
        json!({ "opacity": 50, "blend": "multiply" }),
    );
    assert_eq!(esito.refused, Some(DrawingRefusal::Unmapped), "{esito:?}");
    assert_eq!(esito.ops, None, "{esito:?}");
}

#[test]
fn riscrivere_un_gruppo_con_filtro_estraneo_e_rifiutato() {
    let svg = gruppo(
        r##"<rect x="80" y="20" width="40" height="30" fill="#cc0000" filter="blur(2px)"/>"##,
    );
    let mut d = apri(&svg);
    let esito = comando(
        &mut d,
        "transparency.set",
        &["g1a2b3c4d"],
        json!({ "opacity": 50, "blend": "multiply" }),
    );
    assert_eq!(esito.refused, Some(DrawingRefusal::Unmapped), "{esito:?}");
    assert_eq!(esito.ops, None, "{esito:?}");
}

#[test]
fn riscrivere_un_gruppo_con_filtro_nello_stile_e_rifiutato() {
    let svg = gruppo(
        r##"<rect x="60" y="20" width="20" height="20" style="fill:#ff0000; filter:url(#f)"/>"##,
    );
    let mut d = apri(&svg);
    let esito = comando(
        &mut d,
        "transparency.set",
        &["g1a2b3c4d"],
        json!({ "opacity": 50, "blend": "multiply" }),
    );
    assert_eq!(esito.refused, Some(DrawingRefusal::Unmapped), "{esito:?}");
    assert_eq!(esito.ops, None, "{esito:?}");
}

#[test]
fn riscrivere_un_gruppo_con_filter_in_un_valore_passa() {
    let svg = gruppo(
        r##"<rect x="80" y="20" width="50%" height="30" fill="#cc0000" data-nota="filter=no"/>"##,
    );
    let mut d = apri(&svg);
    let esito = comando(
        &mut d,
        "transparency.set",
        &["g1a2b3c4d"],
        json!({ "opacity": 50, "blend": "multiply" }),
    );
    let file = dopo(&svg, &esito);
    assert!(file.contains("mix-blend-mode:multiply"), "{file}");
}

#[test]
fn riscrivere_un_gruppo_con_collegamento_del_vault_non_perde_href() {
    let svg = gruppo(
        r##"<a id="oc1c1c1c1" href="nota.md"><rect id="ob1b1b1b1" x="80" y="20" width="40" height="30" fill="#cc0000"/></a>"##,
    );
    let mut d = apri(&svg);
    let esito = comando(
        &mut d,
        "transparency.set",
        &["g1a2b3c4d"],
        json!({ "opacity": 50, "blend": "multiply" }),
    );
    if esito.refused.is_none() {
        let file = dopo(&svg, &esito);
        assert!(file.contains(r#"href="nota.md""#), "{file}");
    }
}

/// Il gruppo con `pezzo`, e un rettangolo blu fuori dal gruppo.
fn gruppo_e_altro(pezzo: &str) -> String {
    let riga = if pezzo.is_empty() {
        String::new()
    } else {
        format!("\n    {pezzo}")
    };
    foglio(&format!(
        r##"  <g id="g1a2b3c4d" opacity="0.5">
    <rect id="oa1a1a1a1" x="20" y="20" width="40" height="30" fill="#cc0000"/>{riga}
  </g>
  <rect id="ob1b1b1b1" x="200" y="20" width="40" height="30" fill="#0000cc"/>"##
    ))
}

#[test]
fn fondere_un_gruppo_con_foreign_object_e_rifiutato() {
    let svg = gruppo_e_altro(FOREIGN);
    let mut d = apri(&svg);
    let esito = comando(
        &mut d,
        "object.blend.make",
        &["g1a2b3c4d", "ob1b1b1b1"],
        json!({ "steps": 3 }),
    );
    assert_eq!(esito.refused, Some(DrawingRefusal::Unmapped), "{esito:?}");
    assert_eq!(esito.ops, None, "{esito:?}");
}

#[test]
fn unire_un_gruppo_con_foreign_object_e_rifiutato() {
    let svg = gruppo_e_altro(FOREIGN);
    let mut d = apri(&svg);
    let esito = comando(
        &mut d,
        "object.pathfinder.unite",
        &["g1a2b3c4d", "ob1b1b1b1"],
        json!({}),
    );
    assert_eq!(esito.refused, Some(DrawingRefusal::Unmapped), "{esito:?}");
    assert_eq!(esito.ops, None, "{esito:?}");
}

#[test]
fn fondere_e_unire_un_gruppo_senza_estranei_passano() {
    let svg = gruppo_e_altro("");
    let mut d = apri(&svg);
    let esito = comando(
        &mut d,
        "object.blend.make",
        &["g1a2b3c4d", "ob1b1b1b1"],
        json!({ "steps": 3 }),
    );
    assert_eq!(esito.refused, None, "{esito:?}");

    let mut d = apri(&svg);
    let esito = comando(
        &mut d,
        "object.pathfinder.unite",
        &["g1a2b3c4d", "ob1b1b1b1"],
        json!({}),
    );
    assert_eq!(esito.refused, None, "{esito:?}");
}

#[test]
fn separare_un_gruppo_con_foreign_object_e_rifiutato() {
    let svg = gruppo(FOREIGN);
    let mut d = apri(&svg);
    let esito = comando(&mut d, "object.ungroup", &["g1a2b3c4d"], json!({}));
    assert_eq!(esito.refused, Some(DrawingRefusal::Unmapped), "{esito:?}");
    assert_eq!(esito.ops, None, "{esito:?}");
}

#[test]
fn separare_un_gruppo_di_oggetti_noti_funziona() {
    let svg = gruppo("");
    let mut d = apri(&svg);
    let esito = comando(&mut d, "object.ungroup", &["g1a2b3c4d"], json!({}));
    let file = dopo(&svg, &esito);
    assert!(file.contains(r#"id="oa1a1a1a1""#), "{file}");
    assert!(!file.contains(r#"id="g1a2b3c4d""#), "{file}");
}

#[test]
fn appiattire_i_livelli_con_foreign_object_e_rifiutato() {
    let svg = foglio(&format!(
        r##"  <g id="l1a2b3c4d" fub:layer="Livello 1">
    <rect id="oa1a1a1a1" x="10" y="10" width="20" height="20" fill="#ff0000"/>
  </g>
  <g id="l5e6f7a8b" fub:layer="Livello 2">
    <rect id="ob2b2b2b2" x="50" y="10" width="20" height="20" fill="#00ff00"/>
    {FOREIGN}
  </g>"##
    ));
    let mut d = apri(&svg);
    let riga = common::nodo(&mut d, "l1a2b3c4d");
    let esito = comando(&mut d, "layer.flatten", &[], json!({ "id": riga }));
    assert_eq!(esito.refused, Some(DrawingRefusal::Unmapped), "{esito:?}");
    assert_eq!(esito.ops, None, "{esito:?}");
}

/// Un gruppo che ha già la ricetta (fusione e foratura) e un rettangolo fuori.
fn gruppo_con_la_ricetta() -> String {
    let svg = gruppo_e_altro("");
    let mut d = apri(&svg);
    let esito = comando(
        &mut d,
        "transparency.set",
        &["g1a2b3c4d"],
        json!({ "opacity": 50, "blend": "multiply", "knockout": true }),
    );
    let file = dopo(&svg, &esito);
    assert!(file.contains("<metadata>"), "{file}");
    file
}

#[test]
fn un_oggetto_che_entra_in_un_gruppo_con_la_ricetta_non_resta_doppio() {
    let svg = gruppo_con_la_ricetta();
    let mut d = apri(&svg);
    let (chi, dove) = (nodo(&mut d, "ob1b1b1b1"), nodo(&mut d, "g1a2b3c4d"));
    let dentro = json!({ "id": chi, "parent": dove, "index": 0 });
    let esito = comando(&mut d, "node.move", &[], dentro);
    let file = dopo(&svg, &esito);
    assert_eq!(file.matches("#0000cc").count(), 1, "{file}");
    assert_eq!(file.matches("#cc0000").count(), 1, "{file}");
    // Resta lo stesso oggetto: chi lo nomina lo trova ancora.
    assert_eq!(file.matches(r#"id="ob1b1b1b1""#).count(), 1, "{file}");
    // Riaperto, il gruppo ha tutti e due i pezzi.
    let mut d = apri(&file);
    let letto = common::esegui(&mut d, "document.inspect", &[], json!({}))
        .expect("document.inspect risponde")
        .reading
        .expect("document.inspect legge")
        .to_string();
    for colore in ["#0000cc", "#cc0000"] {
        assert_eq!(letto.matches(colore).count(), 1, "{letto}");
    }
}
