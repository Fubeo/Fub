//! La copia di un collegamento, solo o in un gruppo, è uguale all'originale:
//! la destinazione, il titolo, le figure e il testo dentro restano com'erano
//! scritti, con id nuovi; un collegamento non ne contiene un altro
//! (`src/oggetti_scritti.rs`, `src/differenza_com_e_scritta.rs`).

use crate::common::applica::applica;
use crate::copia_aspetto::{esegui, SCELTO};
use crate::copia_immagine::{copia_bene, foglio};
use fub_abi::{DrawingOutcome, DrawingRefusal};
use serde_json::{json, Value};

const HREF: &str = r#"href="note/una.md""#;
const DENTRO: &str = "oc1c1c1c1";

fn rettangolo(id: &str, x: i32, a: &str) -> String {
    format!(r##"<rect id="{id}" x="{x}" y="10" width="30" height="40"{a}/>"##)
}

fn collegamento(a: &str, dentro: &str) -> String {
    format!(r#"<a id="{SCELTO}" {HREF}{a}>{dentro}</a>"#)
}

/// Ciò che può stare in un collegamento.
fn contenuti() -> Vec<String> {
    let rosso = rettangolo(DENTRO, 20, r##" fill="#d55e00""##);
    let blu = rettangolo("oe1e1e1e1", 35, r##" fill="#0072b2" opacity="0.5""##);
    vec![
        rosso.clone(),
        format!("<title>Vai alla nota</title>{rosso}{blu}"),
        format!(r#"<g id="gf1f1f1f1" transform="rotate(5)">{rosso}{blu}</g>"#),
        format!(
            r##"{rosso}<text id="od1d1d1d1" x="20" y="80" font-family="Inter" font-size="14" fill="#000000">Una nota</text>"##
        ),
        format!(
            r##"<path id="{DENTRO}" d="M20 10 L60 40 L90 20" fill="none" stroke="#ff0000" stroke-width="2"/>"##
        ),
    ]
}

#[test]
fn un_collegamento_si_copia_uguale() {
    for dentro in contenuti() {
        for a in ["", r#" opacity="0.5""#, r#" transform="translate(8 4)""#] {
            copia_bene(&collegamento(a, &dentro), &["note/una.md", "<a "]);
        }
    }
}

#[test]
fn un_gruppo_con_un_collegamento_si_copia_uguale() {
    for dentro in contenuti() {
        let link = collegamento("", &dentro).replace(SCELTO, "ob9b9b9b9");
        let accanto = rettangolo("oe9e9e9e9", 100, r##" fill="#e69f00""##);
        let gruppo = format!(r#"<g id="{SCELTO}">{link}{accanto}</g>"#);
        copia_bene(&gruppo, &["note/una.md", "<a "]);
    }
}

/// La pittura del collegamento, e quella del gruppo in cui sta.
#[test]
fn la_copia_di_un_collegamento_tiene_il_colore_che_prende() {
    let senza_colore = rettangolo(DENTRO, 20, "");
    let suo = collegamento(r##" fill="#009e73""##, &senza_colore);
    copia_bene(&suo, &[HREF, r##"fill="#009e73""##]);
    let del_gruppo = format!(
        r##"<g id="ga1a1a1a1" fill="#009e73">{}</g>"##,
        collegamento("", &senza_colore)
    );
    copia_bene(&del_gruppo, &["note/una.md"]);
}

fn testo_dopo(svg: &str, esito: &DrawingOutcome) -> String {
    assert_eq!(esito.refused, None);
    let ops: Value = serde_json::from_str(esito.ops.as_ref().expect("le operazioni")).unwrap();
    applica(svg, &ops).expect("le operazioni si applicano")
}

/// La copia di un oggetto dentro un collegamento resta nel collegamento, che
/// non si copia con lei.
#[test]
fn un_oggetto_dentro_un_collegamento_si_copia_li_dentro() {
    let dentro = rettangolo(SCELTO, 20, r##" fill="#d55e00""##);
    let svg = foglio(&format!(r#"<a id="ob9b9b9b9" {HREF}>{dentro}</a>"#));
    for (id, valore) in [
        ("edit.duplicate", json!({"dx": 50, "dy": 0})),
        ("object.nudge", json!({"dx": 50, "dy": 0, "copy": true})),
    ] {
        let dopo = testo_dopo(&svg, &esegui(&svg, &[(id, &[SCELTO], valore)]));
        assert_eq!(dopo.matches("<a ").count(), 1, "{dopo}");
        let (_, nel_link) = dopo.split_once("<a ").unwrap();
        let (nel_link, _) = nel_link.split_once("</a>").unwrap();
        assert_eq!(nel_link.matches("<rect ").count(), 2, "{id}: {dopo}");
    }
}

/// Un collegamento verso un sito è una parte che Fub non legge: da solo non si
/// copia, in un gruppo con quello verso una nota resta com'è scritto.
#[test]
fn un_collegamento_verso_un_sito_non_si_perde() {
    let figura = |id: &str| rettangolo(id, 20, r##" fill="#d55e00""##);
    let sito = format!(
        r#"<a id="ob8b8b8b8" href="https://example.org/">{}</a>"#,
        figura("oe8e8e8e8")
    );
    let solo = foglio(&format!(r#"<g id="{SCELTO}">{sito}</g>"#));
    let esito = esegui(&solo, &[("edit.duplicate", &[SCELTO], json!({}))]);
    assert_eq!(esito.refused, Some(DrawingRefusal::Unsupported));
    let nota = collegamento("", &figura(DENTRO)).replace(SCELTO, "ob9b9b9b9");
    let insieme = format!(r#"<g id="{SCELTO}">{nota}{sito}</g>"#);
    copia_bene(&insieme, &["note/una.md", "https://example.org/"]);
}

/// Due collegamenti uno nell'altro non sono SVG valido.
#[test]
fn un_collegamento_non_si_incolla_in_un_altro() {
    let dentro = rettangolo("oe9e9e9e9", 100, r##" fill="#e69f00""##);
    let altro = format!(r#"<a id="ob9b9b9b9" href="altra.md">{dentro}</a>"#);
    let uno = collegamento("", &contenuti()[0]);
    let nel_gruppo = format!(r#"<g id="ga1a1a1a1">{uno}</g>"#);
    for (scelto, corpo) in [(SCELTO, &uno), ("ga1a1a1a1", &nel_gruppo)] {
        let svg = foglio(&format!("{corpo}{altro}"));
        let esito = esegui(
            &svg,
            &[
                ("edit.copy", &[scelto], json!({})),
                ("edit.pasteInFront", &["oe9e9e9e9"], json!({})),
            ],
        );
        assert_eq!(esito.refused, Some(DrawingRefusal::Unsupported), "{svg}");
    }
}
