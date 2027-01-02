//! La copia di una forma tiene gli attributi che il motore non legge o traduce
//! a metà: la punta di una linea, `vector-effect`, `shape-rendering`. Quella
//! che non li saprebbe tenere si rifiuta, e il file resta com'è
//! (`src/oggetti_scritti.rs`, `src/differenza_com_e_scritta.rs`).

#![cfg(feature = "completo")]

use crate::common::{self, applica::applica, ops_di};
use crate::copia_aspetto::{copia, copiato, esegui, MODI, SCELTO};
use crate::copia_immagine::{copia_bene, copia_bene_con, foglio};
use fub_abi::{DrawingGesture, DrawingRefusal};
use serde_json::json;

/// I modi di copiare senza gli appunti.
const SENZA_APPUNTI: [&str; 3] = ["duplica", "sposta", "livello"];

const LINEE: [&str; 2] = [
    r#"path id="ID" d="M20 10 L60 40 L90 20""#,
    r#"line id="ID" x1="20" y1="10" x2="60" y2="40""#,
];

fn linea(com_e: &str, a: &str) -> String {
    let com_e = com_e.replace("ID", SCELTO);
    format!(r##"<{com_e} fill="none" stroke="#ff0000" stroke-width="2" {a}/>"##)
}

#[test]
fn la_copia_di_una_linea_tiene_la_punta() {
    for capo in ["marker-start", "marker-mid", "marker-end"] {
        for com_e in LINEE {
            let a = format!(r#"{capo}="url(#punta)""#);
            copia_bene(&linea(com_e, &a), &[&a]);
        }
    }
}

/// Un oggetto con questi attributi è estraneo al motore: da solo non si copia,
/// col suo livello sì.
#[test]
fn la_copia_del_livello_tiene_gli_attributi_che_il_motore_non_legge() {
    for a in [
        r#"vector-effect="non-scaling-stroke""#,
        r#"shape-rendering="crispEdges""#,
    ] {
        for com_e in LINEE {
            let dopo = copiato(&foglio(&linea(com_e, a)), "livello");
            assert_eq!(dopo.matches(a).count(), 2, "{a}: {dopo}");
        }
    }
}

/// Attorno a una linea con le punte e l'opacità il motore mette un gruppo che
/// nel file non c'è. Negli appunti andrebbe la linea senza: non ci va niente.
/// La matrice è esatta coi quattro decimali del file: i pixel sono gli stessi.
#[test]
fn girata_o_trasparente_tiene_la_punta() {
    let punta = r#"marker-end="url(#punta)""#;
    for (a, appunti) in [
        (r#"transform="matrix(0.8 0.6 -0.6 0.8 0 0)""#, true),
        (r#"opacity="0.5""#, false),
        (
            r#"opacity="0.5" transform="matrix(0.8 0.6 -0.6 0.8 0 0)""#,
            false,
        ),
        (r#"style="mix-blend-mode:multiply""#, false),
    ] {
        let modi: &[&str] = if appunti { &MODI } else { &SENZA_APPUNTI };
        for com_e in LINEE {
            let dentro = linea(com_e, &format!("{punta} {a}"));
            copia_bene_con(modi, &dentro, &[punta]);
            if !appunti {
                let esito = copia(&foglio(&dentro), "incolla");
                assert_eq!(
                    (esito.refused, esito.ops),
                    (Some(DrawingRefusal::Empty), None),
                    "{dentro}"
                );
            }
        }
    }
}

/// La punta di tutti e quella della raccolta restano una sola; quella privata
/// si copia con la linea.
#[test]
fn la_punta_privata_si_copia_e_le_altre_si_condividono() {
    let quante = foglio("").matches("<marker ").count();
    for (id, in_piu) in [("punta", 0), ("rlink1001", 0), ("rp1p1p1p1", 1)] {
        let dentro = linea(LINEE[0], &format!(r#"marker-end="url(#{id})""#));
        copia_bene(&dentro, &[]);
        for modo in MODI {
            let dopo = copiato(&foglio(&dentro), modo);
            assert_eq!(dopo.matches("<marker ").count(), quante + in_piu, "{dopo}");
            let usi = dopo.matches(&format!("url(#{id})")).count();
            assert_eq!(usi, 2 - in_piu, "{modo}: {dopo}");
        }
    }
}

/// Le punte che il motore disegna accanto alle linee non diventano oggetti
/// della copia, e chi viene dopo resta.
#[test]
fn nella_copia_del_livello_le_punte_restano_delle_linee() {
    let punta = r#"marker-end="url(#punta)""#;
    let altra = |id: &str| linea(LINEE[1], punta).replace(SCELTO, id);
    let dentro = format!(
        r##"{}{}<rect x="50" y="30" width="30" height="30" fill="#e69f00"/><g id="oc8c8c8c8" fub:layer="Due">{}</g>"##,
        linea(LINEE[0], punta),
        altra("oc1c1c1c1"),
        altra("oc2c2c2c2").replace("20", "120"),
    );
    copia_bene_con(&["livello"], &dentro, &[]);
    let dopo = copiato(&foglio(&dentro), "livello");
    assert_eq!(dopo.matches(punta).count(), 6, "{dopo}");
    // Uno sta nella punta di tutti.
    assert_eq!(dopo.matches("<circle").count(), 1, "{dopo}");
    assert!(!dopo.contains("clipPath"), "{dopo}");
}

#[test]
fn un_gruppo_o_un_livello_tiene_gli_attributi_scritti_in_ogni_modo() {
    for a in [
        r#"vector-effect="non-scaling-stroke""#,
        r#"shape-rendering="crispEdges""#,
        r#"marker-start="url(#punta)""#,
        r#"style="marker-end:url(#punta)""#,
        r#"marker-end="url(#punta)" vector-effect="non-scaling-stroke""#,
    ] {
        let sola = linea(LINEE[0], a);
        copia_bene_con(&["livello"], &sola, &[a]);
        let gruppo = format!(
            r#"<g id="{SCELTO}">{}</g>"#,
            sola.replace(SCELTO, "oc1c1c1c1")
        );
        copia_bene(&gruppo, &[a]);
    }
    let rettangolo = format!(
        r#"<rect id="{SCELTO}" x="20" y="10" width="40" height="40" shape-rendering="crispEdges"/>"#
    );
    copia_bene_con(
        &["livello"],
        &rettangolo,
        &[r#"x="20" y="10" width="40" height="40" shape-rendering="crispEdges""#],
    );
}

#[test]
fn un_connettore_copiato_coi_suoi_oggetti_tiene_punta_e_capi() {
    let dentro = format!(
        r##"<g id="{SCELTO}"><rect id="oc1c1c1c1" x="20" y="10" width="40" height="40"/><rect id="oc2c2c2c2" x="120" y="10" width="40" height="40"/><path id="oc3c3c3c3" fub:shape="connector" fub:geom="straight 60 30 120 30" fub:from="oc1c1c1c1 right" fub:to="oc2c2c2c2 left" d="M60 30 L120 30" fill="none" stroke="#000000" stroke-width="2" marker-end="url(#rlink1001)"/></g>"##
    );
    for (modo, dentro) in MODI
        .map(|m| (m, dentro.clone()))
        .into_iter()
        // Senza il gruppo: i capi seguono gli oggetti copiati col livello.
        .chain([("livello", {
            let nudo = dentro.replacen(&format!("<g id=\"{SCELTO}\">"), "", 1);
            nudo.trim_end_matches("</g>").to_string()
        })])
    {
        copia_bene_con(&[modo], &dentro, &[r#"marker-end="url(#rlink1001)""#]);
        let dopo = copiato(&foglio(&dentro), modo);
        for (capo, prima) in [("fub:from", "oc1c1c1c1"), ("fub:to", "oc2c2c2c2")] {
            let capi: Vec<&str> = dopo
                .split(&format!("{capo}=\""))
                .skip(1)
                .map(|r| r.split(' ').next().unwrap())
                .collect();
            assert_eq!(capi.len(), 2, "{modo}: {dopo}");
            assert_eq!(capi.iter().filter(|c| **c == prima).count(), 1, "{dopo}");
            for id in capi {
                assert!(dopo.contains(&format!(" id=\"{id}\"")), "{modo}: {dopo}");
            }
        }
    }
}

/// Ciò che la copia del livello non saprebbe riprendere non si perde in
/// silenzio.
#[test]
fn la_copia_del_livello_che_perderebbe_qualcosa_si_rifiuta() {
    let senza_id = linea(LINEE[0], r#"vector-effect="non-scaling-stroke""#)
        .replace(&format!(" id=\"{SCELTO}\""), "");
    for dentro in [
        format!(r#"<g id="oc8c8c8c8" fub:layer="Due">{senza_id}</g>"#),
        senza_id,
        linea(
            LINEE[0],
            r#"marker-end="url(#punta)" paint-order="markers stroke""#,
        ),
        linea(
            LINEE[0],
            r#"marker-end="url(#punta)" paint-order="fill markers""#,
        ),
    ] {
        let esito = copia(&foglio(&dentro), "livello");
        assert_eq!(
            (esito.refused, esito.ops),
            (Some(DrawingRefusal::Unsupported), None),
            "{dentro}"
        );
    }
}

/// Metà di una linea non è una sua copia più corta: le Forbici la tagliano
/// come prima.
#[test]
fn le_forbici_tagliano_una_linea_con_la_punta() {
    for a in ["", r#" opacity="0.5""#] {
        let svg = foglio(&linea(
            r#"path id="ID" d="M20 100 L220 100""#,
            &format!(r#"marker-end="url(#punta)"{a}"#),
        ));
        let (mut d, _) = common::apri(&svg);
        let clic = |kind: &str| json!({ "kind": kind, "x": 120, "y": 100, "pressure": 0.5, "shift": false, "alt": false, "cmd": false });
        let gesto: DrawingGesture = serde_json::from_value(json!({
            "phase": "commit", "tool": { "engine": { "id": "scissors" } }, "layer": null,
            "selection": [SCELTO], "zoom": 1, "snap": { "grid": null, "free": false },
            "style": { "stroke": "#000000", "width": 2, "fill": null },
            "events": [clic("down"), clic("up")], "inputs": [],
        }))
        .unwrap();
        let esito = d.gesto(gesto).expect("il gesto vale");
        // Con l'opacità la metà nuova starebbe nel gruppo del motore.
        let rifiuto = (!a.is_empty()).then_some(DrawingRefusal::Unmapped);
        assert_eq!(esito.refused, rifiuto);
        if rifiuto.is_none() {
            let dopo = applica(&svg, &ops_di(&esito)).expect("si applica");
            assert!(dopo.contains(r#"d="M20 100 L120 100""#), "{dopo}");
            assert!(dopo.contains(r#"x1="120" y1="100" x2="220""#), "{dopo}");
        }
    }
}

/// Allargare una copia tenendo gli spessori cambia i punti della linea, che nel
/// testo copiato sono gli altri: prima la punta si perdeva.
#[test]
fn una_copia_allargata_non_perde_la_punta_in_silenzio() {
    let svg = foglio(&linea(LINEE[0], r#"marker-end="url(#punta)""#));
    let misure = json!({"width": 140, "height": 60, "reference": 0, "copy": true});
    let esito = esegui(&svg, &[("object.setBounds", &[SCELTO], misure)]);
    assert_eq!(
        (esito.refused, esito.ops),
        (Some(DrawingRefusal::Unsupported), None)
    );
}
