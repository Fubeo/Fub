//! Il blocco e la visibilità valgono anche quando stanno su un antenato: un oggetto, o un livello
//! annidato, dentro un gruppo o un livello bloccato o nascosto è bloccato o nascosto anche lui, per
//! ogni comando e per ogni gesto (`Mappa::bloccato`, `Mappa::nascosto`,
//! `Mappa::livello_dove_disegnare`).
#![cfg(feature = "completo")]

use crate::common;

use common::{apri, esegui, nodo};
use fub_abi::{DrawingGesture, DrawingOutcome, DrawingRefusal};
use fub_disegno::motore::Disegno;
use serde_json::{json, Value};

/// Un disegno con `corpo` dentro la radice, dopo la carta.
fn disegno(corpo: &str) -> String {
    format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" viewBox="0 0 400 300" width="400" height="300">
  <rect id="fub-paper" fub:role="paper" x="0" y="0" width="400" height="300" fill="#ffffff"/>
  {corpo}
</svg>
"##
    )
}

const TESTO: &str = r##"<text id="oa1a1a1a1" x="40" y="60" fill="#000000" font-family="Inter, sans-serif" font-size="20"><tspan x="40" dy="0">parole</tspan></text>"##;

/// Il testo `oa1a1a1a1` in un gruppo con gli attributi `attributi`.
fn testo_in_un_gruppo(attributi: &str) -> String {
    disegno(&format!(
        r##"<g id="l1a2b3c4d" fub:layer="Livello 1"><g id="og1g1g1g1" {attributi}>{TESTO}</g></g>"##
    ))
}

/// Due livelli: quello in basso libero, quello in alto con gli attributi `attributi` e un livello
/// dentro.
fn livello_dentro_un_livello(attributi: &str) -> String {
    disegno(&format!(
        r##"<g id="l1a2b3c4d" fub:layer="Livello 1"><rect id="oa1a1a1a1" x="10" y="10" width="20" height="20" fill="#ff0000"/></g>
  <g id="l5e6f7a8b" fub:layer="Livello 2" {attributi}><g id="l9c0d1e2f" fub:layer="Livello 3"><rect id="ob2b2b2b2" x="50" y="10" width="20" height="20" fill="#00ff00"/></g></g>"##
    ))
}

fn rifiuto(testo: &str, id: &str, scelti: &[&str], valore: Value) -> Option<DrawingRefusal> {
    let (mut d, _) = apri(testo);
    esegui(&mut d, id, scelti, valore)
        .expect("il comando risponde")
        .refused
}

/// Un trascinamento con lo strumento `strumento` sul livello `livello`.
fn trascina(
    d: &mut Disegno,
    strumento: Value,
    livello: Option<&str>,
    fase: &str,
) -> DrawingOutcome {
    let evento = |kind: &str, x: f64, y: f64| json!({"kind": kind, "x": x, "y": y, "pressure": 0.5, "shift": false, "alt": false, "cmd": false});
    let gesto: DrawingGesture = serde_json::from_value(json!({
        "revision": d.revisione(),
        "phase": fase,
        "tool": strumento,
        "layer": livello,
        "selection": [],
        "zoom": 1,
        "snap": {"grid": null, "free": true},
        "style": {"stroke": "#000000", "width": 2, "fill": null},
        "events": [evento("down", 100.0, 100.0), evento("drag", 140.0, 130.0), evento("up", 160.0, 150.0)],
        "inputs": [],
    }))
    .expect("il gesto si legge");
    d.gesto(gesto).expect("il gesto risponde")
}

fn padre_del_nuovo(esito: &DrawingOutcome) -> String {
    let ops = common::ops_di(esito);
    common::applica::piatte(&ops)
        .iter()
        .find(|o| o["op"] == "add" && o["parent"] != "#root")
        .and_then(|o| o["parent"].as_str())
        .unwrap_or_else(|| panic!("nessun oggetto nuovo: {ops}"))
        .to_string()
}

#[test]
fn le_parole_di_un_testo_seguono_il_gruppo_che_lo_tiene() {
    for (attributi, atteso) in [
        (r#"fub:locked="true""#, DrawingRefusal::Locked),
        (r#"display="none""#, DrawingRefusal::Hidden),
    ] {
        let testo = testo_in_un_gruppo(attributi);
        let id = "text.editRange";
        let valore = json!({"element": "oa1a1a1a1", "text": "altre"});
        assert_eq!(
            rifiuto(&testo, id, &[], valore),
            Some(atteso),
            "{id} con {attributi}"
        );
    }
}

#[test]
fn una_forma_nuova_non_va_in_un_livello_dentro_uno_bloccato_o_nascosto() {
    for attributi in [r#"fub:locked="true""#, r#"display="none""#] {
        let testo = livello_dentro_un_livello(attributi);
        let (mut d, _) = apri(&testo);
        let esito = esegui(
            &mut d,
            "shape.rectangle",
            &[],
            json!({"x": 100, "y": 100, "width": 40, "height": 30}),
        )
        .expect("il comando risponde");
        assert_eq!(padre_del_nuovo(&esito), "l1a2b3c4d", "comando, {attributi}");
        for strumento in [json!("rect"), json!({"engine": {"id": "ellipse"}})] {
            let (mut d, _) = apri(&testo);
            let esito = trascina(&mut d, strumento.clone(), None, "commit");
            assert_eq!(esito.refused, None, "{strumento}, {attributi}");
            assert_eq!(
                padre_del_nuovo(&esito),
                "l1a2b3c4d",
                "{strumento}, {attributi}"
            );
        }
    }
}

#[test]
fn il_livello_scelto_dentro_uno_bloccato_o_nascosto_si_rifiuta_col_suo_perche() {
    for (attributi, atteso) in [
        (r#"fub:locked="true""#, DrawingRefusal::Locked),
        (r#"display="none""#, DrawingRefusal::Hidden),
    ] {
        let testo = livello_dentro_un_livello(attributi);
        for strumento in [json!("rect"), json!({"engine": {"id": "blobBrush"}})] {
            let (mut d, _) = apri(&testo);
            let esito = trascina(&mut d, strumento.clone(), Some("l9c0d1e2f"), "commit");
            assert_eq!(esito.refused, Some(atteso), "{strumento}, {attributi}");
        }
        assert_eq!(
            rifiuto(
                &testo,
                "object.arrange.sendToCurrentLayer",
                &["oa1a1a1a1"],
                json!({"layer": "l9c0d1e2f"})
            ),
            Some(atteso),
            "{attributi}"
        );
    }
}

#[test]
fn una_riga_non_entra_in_un_livello_bloccato() {
    let testo = livello_dentro_un_livello(r#"fub:locked="true""#);
    let (mut d, _) = apri(&testo);
    let (chi, dove) = (nodo(&mut d, "oa1a1a1a1"), nodo(&mut d, "l9c0d1e2f"));
    let esito = esegui(
        &mut d,
        "node.move",
        &[],
        json!({"id": chi, "parent": dove, "index": 0}),
    )
    .expect("il comando risponde");
    assert_eq!(esito.refused, Some(DrawingRefusal::Locked));
}

#[test]
fn una_riga_dentro_una_bloccata_non_si_duplica() {
    for (attributi, atteso) in [
        (r#"fub:locked="true""#, Some(DrawingRefusal::Locked)),
        ("", None),
    ] {
        let testo = livello_dentro_un_livello(attributi);
        let (mut d, _) = apri(&testo);
        let riga = nodo(&mut d, "l9c0d1e2f");
        let esito = esegui(&mut d, "layer.duplicate", &[], json!({"ids": [riga]}))
            .expect("il comando risponde");
        assert_eq!(esito.refused, atteso, "{attributi}");
    }
    // Il livello bloccato stesso si duplica: la copia gli sta accanto, non dentro.
    let (mut d, _) = apri(&livello_dentro_un_livello(r#"fub:locked="true""#));
    let riga = nodo(&mut d, "l5e6f7a8b");
    let esito = esegui(&mut d, "layer.duplicate", &[], json!({"ids": [riga]})).expect("risponde");
    assert_eq!(esito.refused, None);
}

#[test]
fn appiattire_non_perde_un_oggetto_bloccato_di_un_livello_nascosto() {
    let testo = disegno(
        r##"<g id="l1a2b3c4d" fub:layer="Livello 1"><rect id="oa1a1a1a1" x="10" y="10" width="20" height="20" fill="#ff0000"/></g>
  <g id="l5e6f7a8b" fub:layer="Livello 2" display="none"><rect id="ob2b2b2b2" fub:locked="true" x="50" y="10" width="20" height="20" fill="#00ff00"/></g>"##,
    );
    let (mut d, _) = apri(&testo);
    let riga = nodo(&mut d, "l1a2b3c4d");
    let esito = esegui(&mut d, "layer.flatten", &[], json!({"id": riga})).expect("risponde");
    assert_eq!(esito.refused, Some(DrawingRefusal::Locked), "{esito:?}");
}

#[test]
fn il_generatore_forme_non_prende_un_tratto_di_penna() {
    let tratto = r##"<path id="oi8b8b8b8" fub:tool="pen" fub:brush="pf1 size=4 thinning=0.5 smoothing=0.5 streamline=0.5 taperStart=0 taperEnd=0 capStart=1 capEnd=1 sim=0" d="M120 220 L160 220 L160 240 L120 240 Z" fill="#d55e00" fub:ink="1 s100 cxypt 12050,23020,128,0 25,-3,2,8 31,-5,0,8"/>"##;
    let forma = r##"<rect id="oa1a1a1a1" x="140" y="210" width="60" height="60" fill="#ff0000"/>"##;
    let sciolto = disegno(&format!(
        r##"<g id="l1a2b3c4d" fub:layer="Livello 1">{forma}{tratto}</g>"##
    ));
    let in_gruppo = disegno(&format!(
        r##"<g id="l1a2b3c4d" fub:layer="Livello 1">{forma}<g id="og1g1g1g1">{tratto}</g></g>"##
    ));
    let punti = json!({"points": [[150, 230], [180, 230]]});
    for (testo, scelti) in [
        (&sciolto, ["oa1a1a1a1", "oi8b8b8b8"]),
        (&in_gruppo, ["oa1a1a1a1", "og1g1g1g1"]),
    ] {
        assert_eq!(
            rifiuto(testo, "shapeBuilder.merge", &scelti, punti.clone()),
            Some(DrawingRefusal::Unmapped),
            "{scelti:?}"
        );
        let (d, _) = apri(testo);
        let scelti: Vec<String> = scelti.iter().map(|s| s.to_string()).collect();
        let info = d
            .comandi(&scelti)
            .into_iter()
            .find(|c| c.id == "disegno.shapeBuilder.merge")
            .expect("il comando c'è");
        assert_eq!(
            info.disabled_reason,
            Some(fub_abi::DrawingDisabledReason::FubInk)
        );
    }
    // Lo scarabocchio di Shaper passa sul tratto senza che sia scelto.
    let zig: Vec<[f64; 2]> = (0..12)
        .map(|i| {
            [
                118.0 + f64::from(i) * 4.0,
                if i % 2 == 0 { 215.0 } else { 245.0 },
            ]
        })
        .collect();
    let r = rifiuto(&sciolto, "shaper.scribble", &[], json!({"points": zig}));
    assert!(
        matches!(r, Some(DrawingRefusal::Unmapped | DrawingRefusal::Empty)),
        "{r:?}"
    );
}

#[test]
fn le_preferenze_restano_quelle_del_disegno_dopo_ogni_fine_di_un_gesto() {
    let testo = livello_dentro_un_livello("");
    let (mut d, _) = apri(&testo);
    let prima = d.preferenze();
    let cambiate = |d: &fub_disegno::motore::Disegno| -> Vec<(String, serde_json::Value)> {
        let ora = d.preferenze();
        ora.into_iter()
            // Le opzioni tenute degli strumenti sono del motore, non del gesto.
            .filter(|(k, v)| k != "toolSettings" && prima.get(k) != Some(v))
            .collect()
    };
    for strumento in ["rect", "ellipse", "line", "arrow", "select", "text"] {
        for fase in ["commit", "cancel"] {
            let _ = trascina(&mut d, json!(strumento), None, "preview");
            let _ = trascina(&mut d, json!(strumento), None, fase);
            assert_eq!(cambiate(&d), [], "{strumento}, {fase}");
        }
        // Un gesto che non parte.
        let _ = trascina(&mut d, json!(strumento), Some("non-c-e"), "commit");
        assert_eq!(cambiate(&d), [], "{strumento}, rifiutato");
        // Un comando che interrompe il gesto.
        let _ = trascina(&mut d, json!(strumento), None, "preview");
        let _ = esegui(&mut d, "document.inspect", &[], json!({"depth": 0}));
        assert_eq!(cambiate(&d), [], "{strumento}, interrotto");
    }
}

/// Un rettangolo o un'ellisse in un livello ruotato nasce dritto sullo schermo: la sua `transform`
/// disfa quella del livello, e l'anteprima fa vedere la stessa forma.
#[test]
fn una_forma_in_un_livello_ruotato_nasce_dritta() {
    let testo = disegno(
        r##"<g id="l1a2b3c4d" fub:layer="Livello 1" transform="rotate(30) scale(2)"><rect id="oa1a1a1a1" x="10" y="10" width="20" height="20" fill="#ff0000"/></g>"##,
    );
    for (strumento, misure) in [
        ("rect", [("width", 20.0), ("height", 15.0)]),
        ("ellipse", [("rx", 10.0), ("ry", 7.5)]),
    ] {
        let (mut d, _) = apri(&testo);
        let anteprima = trascina(&mut d, json!(strumento), None, "preview");
        let vista = anteprima
            .preview
            .and_then(|p| p.shape)
            .expect("la forma si vede");
        let (mut d, _) = apri(&testo);
        let esito = trascina(&mut d, json!(strumento), None, "commit");
        assert_eq!(esito.refused, None, "{strumento}");
        let ops = common::ops_di(&esito);
        let nuovo = common::applica::piatte(&ops)
            .iter()
            .find(|o| o["op"] == "add")
            .map(|o| o["elem"].clone())
            .expect("un oggetto nuovo");
        assert_eq!(nuovo["tag"], strumento, "{ops}");
        for (campo, atteso) in misure {
            assert_eq!(nuovo["attrs"][campo], json!(atteso.to_string()), "{ops}");
        }
        assert_eq!(
            nuovo["attrs"]["transform"],
            "matrix(0.866 -0.5 0.5 0.866 0 0)"
        );
        assert_eq!(vista["tag"], nuovo["tag"]);
        assert_eq!(vista["attrs"]["transform"], nuovo["attrs"]["transform"]);
    }
}

/// Un simbolo e la sua istanza `ou1u1u1u1` libera, più `corpo`.
fn con_istanze(corpo: &str) -> String {
    disegno(&format!(
        r##"<defs id="fub-defs"><symbol id="r1uno1uno" overflow="visible"><title>Uno</title><rect id="osimbolo1" x="-20" y="-20" width="40" height="40" fill="#ff0000"/></symbol></defs>
  <g id="l1a2b3c4d" fub:layer="Livello 1">{}</g>
  {corpo}"##,
        istanza("ou1u1u1u1", "")
    ))
}

fn istanza(id: &str, attributi: &str) -> String {
    format!(r##"<use id="{id}" {attributi} transform="matrix(1 0 0 1 60 60)" href="#r1uno1uno"/>"##)
}

/// Con Alt lo Spruzzo toglie le istanze sotto il pennello: solo quelle che si possono cambiare, col
/// comando e col gesto. (`symbol.delete` invece scioglie anche le istanze bloccate: è un comando sul
/// documento, e un'istanza senza la sua definizione romperebbe il file.)
#[test]
fn lo_spruzzo_con_alt_toglie_solo_le_istanze_che_si_possono_cambiare() {
    let livello = |attributi: &str, dentro: &str| {
        format!(r##"<g id="l5e6f7a8b" fub:layer="Livello 2" {attributi}>{dentro}</g>"##)
    };
    let altra = |attributi: &str| istanza("ou2u2u2u2", attributi);
    let evento = |kind: &str| json!({"kind": kind, "x": 60, "y": 60, "pressure": 0.5, "shift": false, "alt": true, "cmd": false});
    for (corpo, resta) in [
        (livello("", &altra("")), false),
        (livello("", &altra(r#"fub:locked="true""#)), true),
        (livello("", &altra(r#"display="none""#)), true),
        (livello(r#"fub:locked="true""#, &altra("")), true),
        (livello(r#"display="none""#, &altra("")), true),
        (
            livello(
                "",
                &format!(r#"<g id="gc3c3c3c3" fub:locked="true">{}</g>"#, altra("")),
            ),
            true,
        ),
    ] {
        let testo = con_istanze(&corpo);
        let (mut d, _) = apri(&testo);
        let comando = esegui(
            &mut d,
            "symbol.spray",
            &[],
            json!({"name": "Uno", "points": [[60, 60]], "alt": true}),
        )
        .expect("il comando risponde");
        let (mut d, _) = apri(&testo);
        let gesto: DrawingGesture = serde_json::from_value(json!({
            "revision": d.revisione(),
            "phase": "commit",
            "tool": {"engine": {"id": "symbolSprayer"}},
            "layer": null,
            "selection": [],
            "zoom": 1,
            "snap": {"grid": null, "free": false},
            "style": {"stroke": "#0000ff", "width": 3, "fill": "#00ff00"},
            "events": [evento("down"), evento("drag"), evento("up")],
            "inputs": [],
        }))
        .expect("il gesto si legge");
        let gesto = d.gesto(gesto).expect("il gesto");
        for esito in [comando, gesto] {
            let ops = common::ops_di(&esito);
            let tolti: Vec<_> = common::applica::piatte(&ops)
                .iter()
                .filter(|o| o["op"] == "remove")
                .map(|o| o["target"].clone())
                .collect();
            assert!(tolti.contains(&json!("ou1u1u1u1")), "{corpo}\n{ops}");
            assert_eq!(
                !tolti.contains(&json!("ou2u2u2u2")),
                resta,
                "{corpo}\n{ops}"
            );
        }
    }
}

/// Un oggetto bloccato e nascosto si mostra per nome senza sbloccarlo; ogni altro cambio insieme
/// resta fermo.
#[test]
fn un_oggetto_bloccato_e_nascosto_si_mostra() {
    let testo = disegno(
        r##"<g id="l1a2b3c4d" fub:layer="Livello 1"><rect id="oa1a1a1a1" fub:locked="true" display="none" x="10" y="10" width="20" height="20" fill="#ff0000"/></g>"##,
    );
    let prova = |valore: Value| {
        let (mut d, _) = apri(&testo);
        let mut valore = valore;
        valore["id"] = json!(nodo(&mut d, "oa1a1a1a1"));
        esegui(&mut d, "object.setProps", &[], valore).expect("il comando risponde")
    };
    for valore in [
        json!({"visible": true}),
        json!({"visible": true, "locked": false}),
        json!({"locked": false}),
        json!({"locked": false, "opacity": 0.5}),
    ] {
        let esito = prova(valore.clone());
        assert_eq!(esito.refused, None, "{valore}");
        assert_ne!(common::ops_di(&esito), Value::Null, "{valore}");
    }
    for valore in [
        json!({"visible": false}),
        json!({"visible": true, "opacity": 0.5}),
        json!({"opacity": 0.5}),
        json!({"locked": true, "visible": true}),
    ] {
        assert_eq!(
            prova(valore.clone()).refused,
            Some(DrawingRefusal::Locked),
            "{valore}"
        );
    }
    // Sbloccare l'oggetto non basta se lo blocca anche il suo livello.
    let nel_livello = testo.replace(
        r#"fub:layer="Livello 1""#,
        r#"fub:layer="Livello 1" fub:locked="true""#,
    );
    for (valore, atteso) in [
        (json!({"visible": true}), None),
        (json!({"locked": false}), None),
        (
            json!({"locked": false, "opacity": 0.5}),
            Some(DrawingRefusal::Locked),
        ),
    ] {
        let (mut d, _) = apri(&nel_livello);
        let mut con_id = valore.clone();
        con_id["id"] = json!(nodo(&mut d, "oa1a1a1a1"));
        let esito = esegui(&mut d, "object.setProps", &[], con_id).expect("il comando risponde");
        assert_eq!(esito.refused, atteso, "{valore}");
    }
}
