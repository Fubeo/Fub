//! Un oggetto che cambia genitore tiene l'aspetto di pittura che ereditava (separare un gruppo,
//! spostare in un altro gruppo o livello, attributi scritti sulla radice `<svg>`).
#![cfg(feature = "completo")]

use std::sync::Arc;

use crate::common;

use common::applica::{applica, piatte};
use fub_abi::{DrawingCommandRequest, DrawingOutcome};
use fub_disegno::famiglie::Filtro;
use fub_disegno::motore::{Disegni, Disegno};
use serde_json::{json, Value};

const PROLOGO: &str = r##"<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" viewBox="0 0 400 300" width="400" height="300">
  <rect id="fub-paper" fub:role="paper" x="0" y="0" width="400" height="300" fill="#ffffff"/>
"##;

/// Un foglio con `dentro` dopo la carta: il primo elemento ha il percorso `[1]`.
fn foglio(dentro: &str) -> String {
    format!("{PROLOGO}{dentro}\n</svg>\n")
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

/// L'aspetto di riempimento e contorno di ogni foglia di `doc` (la carta esclusa), in ordine.
fn aspetti_del(doc: &vectorcraft_doc::Document) -> Vec<String> {
    let mut fuori = Vec::new();
    doc.walk(&mut |n: &vectorcraft_doc::Node| {
        if n.children().is_none() && n.name.as_deref() != Some("fub-paper") {
            fuori.push(format!(
                "{:?} {:?}",
                n.appearance.fill(),
                n.appearance.stroke()
            ));
        }
    });
    fuori.sort();
    fuori
}

/// L'aspetto di riempimento e contorno di ogni foglia del documento (la carta esclusa), in ordine.
fn aspetti(svg: &str) -> Vec<String> {
    let mut fuori = Vec::new();
    apri(svg)
        .a_mano(|doc, _| {
            fuori = aspetti_del(doc);
        })
        .expect("la prova");
    fuori
}

/// L'id dell'elemento aggiunto dall'`add` con `elem` nell'esito.
fn id_aggiunto(esito: &DrawingOutcome) -> String {
    piatte(&common::ops_di(esito))
        .iter()
        .find_map(|op| {
            (op["op"] == "add")
                .then(|| op["elem"]["attrs"]["id"].as_str())
                .flatten()
        })
        .expect("l'id aggiunto")
        .to_string()
}

/// Il tag di apertura dell'elemento con l'id `id` in `file`.
fn tag_di<'a>(file: &'a str, id: &str) -> &'a str {
    let pos = file
        .find(&format!(r#"id="{id}""#))
        .unwrap_or_else(|| panic!("{id} non c'è: {file}"));
    let da = file[..pos].rfind('<').expect("apre il tag");
    let a = pos + file[pos..].find('>').expect("chiude il tag") + 1;
    &file[da..a]
}

#[test]
fn separare_un_gruppo_colorato_lascia_i_colori() {
    let svg = foglio(
        r##"  <g id="oa1a1a1a1" fill="#ff0000" stroke="#0000ff" stroke-width="5"><rect id="ob1b1b1b1" x="10" y="10" width="40" height="30"/><rect x="70" y="10" width="40" height="30"/></g>"##,
    );
    let prima = aspetti(&svg);
    assert_eq!(prima.len(), 2);
    let mut d = apri(&svg);
    let esito = comando(&mut d, "object.ungroup", &["oa1a1a1a1"], json!({}));
    let file = dopo(&svg, &esito);
    assert!(!file.contains("<g "), "{file}");
    assert_eq!(aspetti(&file), prima, "{file}");
}

#[test]
fn separare_porta_anche_i_dettagli_del_tratto() {
    let svg = foglio(
        r##"  <g id="oa1a1a1a1" fill="none" stroke="#0000ff" stroke-width="5" stroke-linecap="round" stroke-linejoin="bevel" stroke-dasharray="6 3" stroke-dashoffset="2" stroke-miterlimit="7"><path id="ob1b1b1b1" d="M10 10 L60 10 L60 50"/></g>"##,
    );
    let prima = aspetti(&svg);
    let mut d = apri(&svg);
    let esito = comando(&mut d, "object.ungroup", &["oa1a1a1a1"], json!({}));
    let file = dopo(&svg, &esito);
    assert!(!file.contains("<g "), "{file}");
    assert_eq!(aspetti(&file), prima, "{file}");
    for scritto in [
        r#"fill="none""#,
        r##"stroke="#0000ff""##,
        r#"stroke-width="5""#,
        r#"stroke-linecap="round""#,
        r#"stroke-linejoin="bevel""#,
        r#"stroke-dasharray="6 3""#,
        r#"stroke-dashoffset="2""#,
        r#"stroke-miterlimit="7""#,
    ] {
        assert_eq!(file.matches(scritto).count(), 1, "{scritto}: {file}");
    }
}

#[test]
fn un_oggetto_verde_senza_bordo_non_prende_quello_del_gruppo() {
    let svg = foglio(
        r##"  <g id="g1a2b3c4d" stroke="#0000ff" stroke-width="5"><rect id="ob1b1b1b1" x="10" y="10" width="40" height="30" fill="#cccccc"/></g>
  <rect id="oa1a1a1a1" x="80" y="10" width="40" height="30" fill="#00ff00"/>"##,
    );
    let prima = aspetti(&svg);
    let mut d = apri(&svg);
    let esito = d
        .a_mano(|doc, trova| {
            let g = trova(&[1]).expect("il gruppo");
            let n = (*doc
                .remove(trova(&[2]).expect("il rettangolo"))
                .expect("si toglie"))
            .clone();
            doc.insert(Some(g), 1, n).expect("si mette");
        })
        .expect("il cambio");
    let file = dopo(&svg, &esito);
    assert_eq!(aspetti(&file), prima, "{file}");
    let tag = tag_di(&file, "oa1a1a1a1");
    assert!(tag.contains(r#"stroke="none""#), "{tag}");
    assert!(!tag.contains("stroke-width="), "{tag}");
}

#[test]
fn la_pittura_scritta_sulla_radice_conta() {
    let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" viewBox="0 0 400 300" width="400" height="300" fill="none" stroke="#aa0000" stroke-width="2">
  <g id="g1a2b3c4d" fill="#00ff00"><rect id="oa1a1a1a1" x="10" y="10" width="40" height="30"/></g>
  <rect id="ob1b1b1b1" x="80" y="10" width="40" height="30"/>
</svg>
"##;
    let prima = aspetti(svg);
    assert_eq!(prima.len(), 2);

    // (a) separare il gruppo: il rettangolo tiene il verde e non ripete il contorno della radice.
    let mut d = apri(svg);
    let esito = comando(&mut d, "object.ungroup", &["g1a2b3c4d"], json!({}));
    let file_a = dopo(svg, &esito);
    assert_eq!(aspetti(&file_a), prima, "{file_a}");
    let tag_a = tag_di(&file_a, "oa1a1a1a1");
    assert!(tag_a.contains(r##"fill="#00ff00""##), "{tag_a}");
    assert!(!tag_a.contains("stroke"), "{tag_a}");

    // (b) dal file di partenza, portare il secondo rettangolo nel gruppo: resta senza riempimento.
    let mut d = apri(svg);
    let esito = d
        .a_mano(|doc, trova| {
            let g = trova(&[0]).expect("il gruppo");
            let n = (*doc
                .remove(trova(&[1]).expect("il rettangolo"))
                .expect("si toglie"))
            .clone();
            doc.insert(Some(g), 1, n).expect("si mette");
        })
        .expect("il cambio");
    let file_b = dopo(svg, &esito);
    assert_eq!(aspetti(&file_b), prima, "{file_b}");
    let tag_b = tag_di(&file_b, "ob1b1b1b1");
    assert!(tag_b.contains(r#"fill="none""#), "{tag_b}");
}

#[test]
fn separare_un_gruppo_con_una_sfumatura() {
    let svg = foglio(
        r##"  <defs><linearGradient id="r1a2b3c4d"><stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#0000ff"/></linearGradient></defs>
  <g id="oa1a1a1a1" fill="url(#r1a2b3c4d)"><rect id="ob1b1b1b1" x="10" y="10" width="80" height="50"/></g>"##,
    );
    let prima = aspetti(&svg);
    let mut d = apri(&svg);
    let esito = comando(&mut d, "object.ungroup", &["oa1a1a1a1"], json!({}));
    let file = dopo(&svg, &esito);
    assert_eq!(aspetti(&file), prima, "{file}");
    let tag = tag_di(&file, "ob1b1b1b1");
    assert!(tag.contains(r#"fill="url(#r1a2b3c4d)""#), "{tag}");
    assert!(file.contains(r#"<linearGradient id="r1a2b3c4d""#), "{file}");
}

#[test]
fn un_gruppo_dentro_un_gruppo_colorato_porta_giu_i_colori() {
    let svg = foglio(
        r##"  <g id="g1a2b3c4d" stroke="#0000ff" stroke-width="3"><g id="g2a2b3c4d"><rect id="oa1a1a1a1" x="10" y="10" width="40" height="30" fill="#ffffff"/></g></g>"##,
    );
    let prima = aspetti(&svg);
    let mut d = apri(&svg);
    let esito = comando(&mut d, "object.ungroup", &["g1a2b3c4d"], json!({}));
    let file = dopo(&svg, &esito);
    assert_eq!(aspetti(&file), prima, "{file}");
    let gruppo = tag_di(&file, "g2a2b3c4d");
    assert!(gruppo.contains(r##"stroke="#0000ff""##), "{gruppo}");
    assert!(gruppo.contains(r#"stroke-width="3""#), "{gruppo}");
    let rect = tag_di(&file, "oa1a1a1a1");
    assert!(!rect.contains("stroke"), "{rect}");
}

#[test]
fn fra_due_posti_uguali_non_si_scrive_niente() {
    let svg = foglio(
        r##"  <g id="g1a2b3c4d" fill="#ff0000" stroke="#0000ff" stroke-width="2"><rect id="oa1a1a1a1" x="10" y="10" width="40" height="30"/><rect id="ob1b1b1b1" x="60" y="10" width="40" height="30"/></g>
  <g id="g2a2b3c4d" fill="#ff0000" stroke="#0000ff" stroke-width="2.0"><rect id="oc1c1c1c1" x="120" y="10" width="40" height="30"/></g>"##,
    );
    let prima = aspetti(&svg);
    let mut d = apri(&svg);
    let esito = d
        .a_mano(|doc, trova| {
            let secondo = trova(&[2]).expect("il secondo gruppo");
            let n = (*doc
                .remove(trova(&[1, 0]).expect("il rettangolo"))
                .expect("si toglie"))
            .clone();
            doc.insert(Some(secondo), 1, n).expect("si mette");
        })
        .expect("il cambio");
    assert_eq!(esito.refused, None, "{esito:?}");
    let ops = piatte(&common::ops_di(&esito));
    assert!(ops.iter().any(|op| op["op"] == "move"), "{ops:?}");
    assert!(!ops.iter().any(|op| op["op"] == "set"), "{ops:?}");
    let file = dopo(&svg, &esito);
    assert_eq!(aspetti(&file), prima, "{file}");
}

#[test]
fn un_rettangolo_nuovo_senza_bordo_non_prende_quello_del_gruppo() {
    let svg = foglio(
        r##"  <g id="g1a2b3c4d" stroke="#0000ff" stroke-width="5"><rect id="ob1b1b1b1" x="10" y="10" width="40" height="30" fill="#cccccc"/></g>
  <rect id="oa1a1a1a1" x="80" y="10" width="40" height="30" fill="#00ff00"/>"##,
    );
    let mut attesi = Vec::new();
    let mut d = apri(&svg);
    let esito = d
        .a_mano(|doc, trova| {
            let g = trova(&[1]).expect("il gruppo");
            let modello = trova(&[2]).expect("il rettangolo");
            let mut nuovo = doc.node(modello).expect("il nodo").clone();
            nuovo.id = doc.alloc_id();
            nuovo.name = None;
            doc.insert(Some(g), 1, nuovo).expect("si mette");
            attesi = aspetti_del(doc);
        })
        .expect("il cambio");
    let file = dopo(&svg, &esito);
    assert_eq!(aspetti(&file), attesi, "{file}");
    let tag = tag_di(&file, &id_aggiunto(&esito));
    assert!(tag.contains(r#"stroke="none""#), "{tag}");
    assert!(!tag.contains("stroke-width="), "{tag}");
}

#[test]
fn un_tracciato_nuovo_col_bordo_copre_lo_stile_del_gruppo() {
    let svg = foglio(
        r##"  <g id="g1a2b3c4d" stroke="#0000ff" stroke-linecap="round" stroke-linejoin="bevel" stroke-dasharray="6 3" fill="none"><rect id="ob1b1b1b1" x="10" y="10" width="40" height="30"/></g>
  <path id="oa1a1a1a1" d="M10 80 L60 80 L60 120" fill="none" stroke="#ff0000" stroke-width="2"/>"##,
    );
    let mut attesi = Vec::new();
    let mut d = apri(&svg);
    let esito = d
        .a_mano(|doc, trova| {
            let g = trova(&[1]).expect("il gruppo");
            let modello = trova(&[2]).expect("il tracciato");
            let mut nuovo = doc.node(modello).expect("il nodo").clone();
            nuovo.id = doc.alloc_id();
            nuovo.name = None;
            doc.insert(Some(g), 1, nuovo).expect("si mette");
            attesi = aspetti_del(doc);
        })
        .expect("il cambio");
    let file = dopo(&svg, &esito);
    assert_eq!(aspetti(&file), attesi, "{file}");
    let tag = tag_di(&file, &id_aggiunto(&esito));
    assert!(tag.contains(r#"stroke-linecap="butt""#), "{tag}");
    assert!(tag.contains(r#"stroke-linejoin="miter""#), "{tag}");
    assert!(tag.contains(r#"stroke-dasharray="none""#), "{tag}");
}

#[test]
fn lo_stesso_tracciato_in_un_gruppo_senza_pittura_non_scrive_i_predefiniti() {
    let svg = foglio(
        r##"  <g id="g1a2b3c4d"><rect id="ob1b1b1b1" x="10" y="10" width="40" height="30" fill="#cccccc"/></g>
  <path id="oa1a1a1a1" d="M10 80 L60 80 L60 120" fill="none" stroke="#ff0000" stroke-width="2"/>"##,
    );
    let mut attesi = Vec::new();
    let mut d = apri(&svg);
    let esito = d
        .a_mano(|doc, trova| {
            let g = trova(&[1]).expect("il gruppo");
            let modello = trova(&[2]).expect("il tracciato");
            let mut nuovo = doc.node(modello).expect("il nodo").clone();
            nuovo.id = doc.alloc_id();
            nuovo.name = None;
            doc.insert(Some(g), 1, nuovo).expect("si mette");
            attesi = aspetti_del(doc);
        })
        .expect("il cambio");
    let file = dopo(&svg, &esito);
    assert_eq!(aspetti(&file), attesi, "{file}");
    let tag = tag_di(&file, &id_aggiunto(&esito));
    assert!(!tag.contains("stroke-linecap="), "{tag}");
    assert!(!tag.contains("stroke-linejoin="), "{tag}");
    assert!(!tag.contains("stroke-dasharray="), "{tag}");
}

#[test]
fn un_oggetto_ricco_nuovo_nel_gruppo_non_prende_il_suo_bordo() {
    let svg = foglio(
        r##"  <g id="g1a2b3c4d" stroke="#0000ff" stroke-width="5"><rect id="ob1b1b1b1" x="10" y="10" width="40" height="30" fill="#cccccc"/></g>
  <rect id="oa1a1a1a1" x="80" y="10" width="40" height="30" fill="#00ff00"/>"##,
    );
    let mut attesi = Vec::new();
    let mut d = apri(&svg);
    let esito = d
        .a_mano(|doc, trova| {
            let g = trova(&[1]).expect("il gruppo");
            let modello = trova(&[2]).expect("il rettangolo");
            let mut nuovo = doc.node(modello).expect("il nodo").clone();
            nuovo.id = doc.alloc_id();
            nuovo.name = None;
            nuovo.opacity = 0.5;
            nuovo.blend = vectorcraft_doc::color::BlendMode::Multiply;
            doc.insert(Some(g), 1, nuovo).expect("si mette");
            attesi = aspetti_del(doc);
        })
        .expect("il cambio");
    let file = dopo(&svg, &esito);
    assert_eq!(aspetti(&file), attesi, "{file}");
    let raw = piatte(&common::ops_di(&esito))
        .iter()
        .find_map(|op| {
            (op["op"] == "add" && op["parent"] == "g1a2b3c4d")
                .then(|| op["raw"].as_str())
                .flatten()
        })
        .expect("il corpo espanso")
        .to_string();
    assert!(raw.contains(r#"stroke="none""#), "{raw}");
    let da = file.find("<metadata>").expect("la ricetta");
    let a = file.find("</metadata>").expect("chiude") + "</metadata>".len();
    let senza_ricetta = format!("{}{}", &file[..da], &file[a..]);
    assert_eq!(aspetti(&senza_ricetta), attesi, "{file}");
}

#[test]
fn raggruppare_dentro_un_gruppo_colorato_non_mette_stroke_sul_gruppo_nuovo() {
    let svg = foglio(
        r##"  <g id="g1a2b3c4d" stroke="#0000ff">
    <rect id="oa1a1a1a1" x="10" y="10" width="40" height="30" fill="#ff0000"/>
    <rect id="ob1b1b1b1" x="60" y="10" width="40" height="30" fill="#00ff00"/>
  </g>"##,
    );
    let prima = aspetti(&svg);
    let mut d = apri(&svg);
    let esito = comando(
        &mut d,
        "object.group",
        &["oa1a1a1a1", "ob1b1b1b1"],
        json!({}),
    );
    let file = dopo(&svg, &esito);
    let tag = tag_di(&file, &id_aggiunto(&esito));
    assert!(tag.starts_with("<g "), "{tag}");
    assert!(!tag.contains("stroke"), "{tag}");
    assert_eq!(aspetti(&file), prima, "{file}");
}

#[test]
fn portare_stroke_linecap_a_butt_dentro_un_gruppo_round_scrive_butt() {
    let svg = foglio(
        r##"  <g id="g1a2b3c4d" stroke-linecap="round"><path id="oa1a1a1a1" d="M10 10 L80 10" fill="none" stroke="#000000" stroke-width="4" stroke-linecap="square"/></g>"##,
    );
    let prima = aspetti(&svg);
    let mut d = apri(&svg);
    let mut attesi = Vec::new();
    d.a_mano(|doc, trova| {
        let n = trova(&[1, 0]).expect("il tracciato");
        doc.node_mut(n)
            .expect("il nodo")
            .appearance
            .stroke_mut()
            .expect("il contorno")
            .cap = vectorcraft_doc::LineCap::Butt;
        attesi = aspetti_del(doc);
    })
    .expect("la prova");
    assert_ne!(attesi, prima);
    let esito = comando(&mut d, "stroke.set", &["oa1a1a1a1"], json!({"cap": "butt"}));
    let file = dopo(&svg, &esito);
    let tag = tag_di(&file, "oa1a1a1a1");
    assert!(tag.contains(r#"stroke-linecap="butt""#), "{tag}");
    assert_eq!(aspetti(&file), attesi, "{file}");
}

#[test]
fn separare_un_testo_da_un_gruppo_colorato_tiene_tutta_la_pittura() {
    let svg = foglio(
        r##"  <g id="g1a2b3c4d" fill="#ff0000" fill-opacity="0.4" stroke="#0000ff" stroke-width="4" stroke-linejoin="round"><text id="ot1a1a1a1" x="20" y="40" font-family="Inter, sans-serif" font-size="24"><tspan x="20" dy="0">Ciao</tspan></text></g>"##,
    );
    let mut d = apri(&svg);
    let esito = comando(&mut d, "object.ungroup", &["g1a2b3c4d"], json!({}));
    let file = dopo(&svg, &esito);
    let tag = tag_di(&file, "ot1a1a1a1");
    for scritto in [
        r##"fill="#ff0000""##,
        r#"fill-opacity="0.4""#,
        r##"stroke="#0000ff""##,
        r#"stroke-width="4""#,
        r#"stroke-linejoin="round""#,
    ] {
        assert!(tag.contains(scritto), "{scritto}: {tag}");
    }
}

#[test]
fn separare_un_istanza_da_un_gruppo_colorato_non_mette_pittura() {
    let svg = foglio(
        r##"  <defs id="fub-defs"><symbol id="rs1a2b3c4" overflow="visible"><rect id="oa1a1a1a1" x="0" y="0" width="20" height="20" fill="#00aa00"/></symbol></defs>
  <g id="g1a2b3c4d" fill="#ff0000"><use id="ou1a1a1a1" href="#rs1a2b3c4"/></g>"##,
    );
    let mut d = apri(&svg);
    let esito = comando(&mut d, "object.ungroup", &["g1a2b3c4d"], json!({}));
    let file = dopo(&svg, &esito);
    let tag = tag_di(&file, "ou1a1a1a1");
    assert!(tag.starts_with("<use "), "{tag}");
    assert!(tag.contains(r##"href="#rs1a2b3c4""##), "{tag}");
    assert!(!tag.contains("fill="), "{tag}");
    assert!(!tag.contains("stroke="), "{tag}");
}

#[test]
fn separare_un_immagine_da_un_gruppo_colorato_non_mette_pittura() {
    let svg = foglio(
        r##"  <g id="g1a2b3c4d" fill="#ff0000" stroke="#0000ff"><image id="oi1a1a1a1" x="0" y="0" width="40" height="30" href="a.png"/></g>"##,
    );
    let mut d = apri(&svg);
    let esito = comando(&mut d, "object.ungroup", &["g1a2b3c4d"], json!({}));
    let file = dopo(&svg, &esito);
    let tag = tag_di(&file, "oi1a1a1a1");
    assert!(tag.starts_with("<image "), "{tag}");
    assert!(!tag.contains("fill="), "{tag}");
    assert!(!tag.contains("stroke="), "{tag}");
}
