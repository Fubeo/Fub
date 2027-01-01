//! L'opacità che torna piena, la fusione e l'isolamento che si tolgono: si scrivono come attributi
//! dell'elemento, che resta com'era con tutto ciò che contiene.
#![cfg(feature = "completo")]

use crate::common::applica::applica;
use crate::common::ops_di;
use crate::pezzi_riscritti::{esito, fa, riscritto, GRUPPO};
use fub_abi::DrawingRefusal;
use serde_json::{json, Value};

pub const RETTANGOLO: &str =
    r##"<rect id="oa1a1a1a1" x="20" y="20" width="40" height="30" fill="#ff0000"/>"##;
pub const TESTO: &str = r##"<text id="od4d4d4d4" x="30" y="100" font-family="Inter" font-size="20" fill="#000000"><tspan x="30" dy="0">Ciao</tspan></text>"##;
pub const IMMAGINE: &str = r##"<image id="oe5e5e5e5" x="200" y="20" width="10" height="10" href="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="/>"##;

pub fn disegno(dentro: &str) -> String {
    format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" viewBox="0 0 400 300" width="400" height="300"><rect id="fub-paper" fub:role="paper" x="0" y="0" width="400" height="300" fill="#ffffff"/>{dentro}</svg>"##
    )
}

/// Il comando `valore` su `scelto` cambia `da` in `a` nel file, e nient'altro; rifarlo non ha più
/// niente da cambiare, quindi il file riletto ha il valore nuovo.
fn cambia_solo(svg: &str, scelto: &str, valore: &Value, da: &str, a: &str) {
    assert_eq!(svg.matches(da).count(), 1, "{da}");
    for comando in ["object.setProps", "transparency.set"] {
        if comando == "object.setProps" && valore.get("isolate").is_some() {
            continue;
        }
        let e = esito(svg, comando, scelto, valore.clone());
        assert_eq!(e.refused, None, "{comando} {valore} su {svg}");
        let dopo = applica(svg, &ops_di(&e)).expect("le operazioni si applicano");
        assert_eq!(dopo, svg.replace(da, a), "{comando} {valore}");
        let ancora = esito(&dopo, comando, scelto, valore.clone());
        assert_eq!(ancora.refused, Some(DrawingRefusal::Empty), "{dopo}");
    }
}

/// Lo stato di un elemento, il gesto che lo toglie e ciò che ne resta.
fn stati() -> Vec<(&'static str, Value, &'static str)> {
    vec![
        (r#" opacity="0.5""#, json!({ "opacity": 100 }), ""),
        (
            r#" style="mix-blend-mode: multiply""#,
            json!({ "blend": "normal" }),
            "",
        ),
        (
            r#" style="mix-blend-mode: multiply" opacity="0.5""#,
            json!({ "opacity": 100, "blend": "normal" }),
            "",
        ),
    ]
}

#[test]
fn un_gruppo_torna_pieno_qualunque_cosa_contenga() {
    let simbolo = r##"<use id="oc7c7c7c7" href="#y1b1b1b1b"/>"##.to_string();
    let dentro = [
        RETTANGOLO.to_string(),
        TESTO.to_string(),
        format!("{RETTANGOLO}{TESTO}{IMMAGINE}"),
        format!(r#"<a id="oa9a9a9a9" href="https://example.org">{RETTANGOLO}</a>{TESTO}"#),
        format!(r#"<g id="gf5f5f5f5" opacity="0.25">{RETTANGOLO}</g>{TESTO}"#),
        format!(r#"{RETTANGOLO}<foreignObject width="5" height="5"/>"#),
        simbolo,
    ];
    let risorse = r#"<defs id="fub-defs"><symbol id="y1b1b1b1b" fub:name="Casa" overflow="visible"><rect width="5" height="5"/></symbol></defs>"#;
    for figli in &dentro {
        for altri in [
            "",
            r#" transform="translate(5,5) rotate(10)""#,
            r#" display="none""#,
        ] {
            for (stato, valore, resta) in stati() {
                let svg = disegno(&format!(
                    "{risorse}<g id=\"{GRUPPO}\"{altri}{stato}>{figli}</g>"
                ));
                cambia_solo(&svg, GRUPPO, &valore, stato, resta);
            }
            let svg = disegno(&format!(
                "{risorse}<g id=\"{GRUPPO}\"{altri} style=\"isolation: isolate\">{figli}</g>"
            ));
            let isolato = r#" style="isolation: isolate""#;
            cambia_solo(&svg, GRUPPO, &json!({ "isolate": false }), isolato, "");
        }
    }
}

#[test]
fn un_oggetto_e_un_livello_tornano_pieni() {
    let altro =
        r#"<g id="l2b2b2b2b" fub:layer="Due"><rect id="ob2b2b2b2" width="5" height="5"/></g>"#;
    for (stato, valore, resta) in stati() {
        for (id, oggetto) in [
            ("oa1a1a1a1", RETTANGOLO),
            ("od4d4d4d4", TESTO),
            ("oe5e5e5e5", IMMAGINE),
        ] {
            let nome = format!("id=\"{id}\"");
            let velato = oggetto.replace(&nome, &format!("{nome}{stato}"));
            cambia_solo(&disegno(&velato), id, &valore, stato, resta);
        }
        let livello =
            format!("<g id=\"{GRUPPO}\" fub:layer=\"Uno\"{stato}>{RETTANGOLO}{TESTO}</g>{altro}");
        cambia_solo(&disegno(&livello), GRUPPO, &valore, stato, resta);
    }
}

/// Un gruppo con la ricetta si riscrive intero anche quando torna pieno.
#[test]
fn un_gruppo_con_la_ricetta_torna_pieno() {
    let piena = json!({ "opacity": 100 });
    let dopo = fa(&riscritto(), "transparency.set", GRUPPO, piena.clone());
    let ancora = esito(&dopo, "transparency.set", GRUPPO, piena);
    assert_eq!(ancora.refused, Some(DrawingRefusal::Empty), "{dopo}");
}

/// Un'opacità che viene da un foglio di stile non si toglie dall'elemento, e un gruppo bloccato
/// resta bloccato.
#[test]
fn cio_che_non_sta_sull_elemento_resta_rifiutato() {
    let piena = || json!({ "opacity": 100 });
    let regola = disegno(&format!(
        "<style>g{{opacity:.5}}</style><g id=\"{GRUPPO}\">{RETTANGOLO}</g>"
    ));
    let e = esito(&regola, "transparency.set", GRUPPO, piena());
    assert_eq!(e.refused, Some(DrawingRefusal::Unsupported));
    let bloccato = disegno(&format!(
        "<g id=\"{GRUPPO}\" fub:locked=\"true\" opacity=\"0.5\">{TESTO}</g>"
    ));
    let e = esito(&bloccato, "transparency.set", GRUPPO, piena());
    assert_eq!(e.refused, Some(DrawingRefusal::Locked));
}
