//! La copia di un rettangolo, di un cerchio o di un'ellisse ha lo stesso
//! aspetto dell'originale, opacità e tratteggio compresi, e resta quella forma;
//! ciò che la copia non saprebbe portare si rifiuta o passa dalla ricetta, mai
//! perso in silenzio (`src/differenza_copie.rs`, `src/famiglie/nucleo.rs`).
//! L'aspetto si confronta sui pixel: la copia da sola contro l'originale.

#![cfg(feature = "completo")]

use crate::common::{self, applica::applica};
use fub_abi::{DrawingCommandRequest, DrawingOutcome, DrawingRefusal};
use fub_disegno::famiglie::Filtro;
use fub_disegno::motore::Disegno;
use fub_testkit::pixel::{confronta, disegna, Opzioni};
use serde_json::{json, Value};

const DEFS: &str = r##"<defs id="fub-defs">
<filter id="sfoca" filterUnits="userSpaceOnUse" x="0" y="0" width="300" height="300" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="3"/></filter>
<filter id="r8k2m4p1q" fub:role="private" x="0" y="0" width="100" height="100" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB"><feGaussianBlur in="SourceAlpha" result="b1" stdDeviation="4"/><feOffset dx="0" dy="4" in="b1" result="o1"/><feFlood flood-color="#000000" flood-opacity="0.25"/><feComposite in2="o1" result="e1" operator="in"/><feMerge><feMergeNode in="e1"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
<mask id="rm1m1m1m1" maskUnits="userSpaceOnUse" x="0" y="0" width="200" height="200"><rect x="0" y="0" width="45" height="100" fill="#ffffff"/></mask>
<clipPath id="tondo"><circle cx="40" cy="30" r="15"/></clipPath>
</defs>"##;

/// L'oggetto scelto e il livello che lo contiene.
pub(crate) const SCELTO: &str = "ob2b2b2b2";
pub(crate) const LIVELLO: &str = "l1a1a1a1a";

const TRATTEGGIO: &str =
    r##" stroke="#000000" stroke-width="3" stroke-dasharray="6 4" stroke-dashoffset="3""##;
pub(crate) const MODI: [&str; 4] = ["duplica", "incolla", "sposta", "livello"];

/// Le forme semplici, con il tag e gli attributi aggiunti `a`.
fn forme(id: &str, a: &str) -> [(&'static str, String); 4] {
    [
        (
            "rect",
            format!(
                r##"<rect id="{id}" x="20" y="10" width="40" height="40" fill="#56b4e9"{a}/>"##
            ),
        ),
        (
            "rect",
            format!(
                r##"<rect id="{id}" x="20" y="10" width="40" height="40" rx="8" fill="#56b4e9"{a}/>"##
            ),
        ),
        (
            "circle",
            format!(r##"<circle id="{id}" cx="40" cy="30" r="20" fill="#56b4e9"{a}/>"##),
        ),
        (
            "ellipse",
            format!(r##"<ellipse id="{id}" cx="40" cy="30" rx="20" ry="12" fill="#56b4e9"{a}/>"##),
        ),
    ]
}

pub(crate) fn foglio(dentro: &str) -> String {
    foglio_con(DEFS, dentro)
}

pub(crate) fn foglio_con(defs: &str, dentro: &str) -> String {
    format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" viewBox="0 0 400 300" width="400" height="300">
{defs}
<rect id="fub-paper" fub:role="paper" x="0" y="0" width="400" height="300" fill="#ffffff"/>
<g id="{LIVELLO}" fub:layer="Uno">
{dentro}
</g>
</svg>
"##
    )
}

/// Fa `comandi` uno dopo l'altro sullo stesso disegno: l'esito dell'ultimo.
pub(crate) fn esegui(svg: &str, comandi: &[(&str, &[&str], Value)]) -> DrawingOutcome {
    let ds = common::disegni();
    ds.filtra(Filtro::Tutte);
    let (mut d, aperto) = Disegno::apri_con(&ds, svg).expect("il disegno si apre");
    let strato = common::nodo(&mut d, LIVELLO);
    let mut ultimo = None;
    for (id, scelti, value) in comandi {
        let value = if *id == "layer.duplicate" {
            json!({ "ids": [strato] })
        } else {
            value.clone()
        };
        let richiesta = DrawingCommandRequest {
            revision: aperto.revision,
            id: format!("disegno.{id}"),
            selection: scelti.iter().map(|s| s.to_string()).collect(),
            value,
            preview: false,
        };
        ultimo = Some(d.comando(richiesta).expect("il comando si fa"));
    }
    ultimo.expect("almeno un comando")
}

pub(crate) fn copia(svg: &str, modo: &str) -> DrawingOutcome {
    let scelto: &[&str] = &[SCELTO];
    match modo {
        "duplica" => esegui(
            svg,
            &[("edit.duplicate", scelto, json!({"dx": 0, "dy": 0}))],
        ),
        "incolla" => esegui(
            svg,
            &[
                ("edit.copy", scelto, json!({})),
                ("edit.pasteInPlace", &[], json!({})),
            ],
        ),
        "sposta" => esegui(
            svg,
            &[(
                "object.nudge",
                scelto,
                json!({"dx": 100, "dy": 0, "copy": true}),
            )],
        ),
        "livello" => esegui(svg, &[("layer.duplicate", &[], json!({}))]),
        altro => panic!("modo {altro}"),
    }
}

/// Il file dopo la copia, fatta in un passo solo di Annulla.
pub(crate) fn copiato(svg: &str, modo: &str) -> String {
    let esito = copia(svg, modo);
    assert_eq!(esito.refused, None, "{modo}: {svg}");
    let ops: Value = serde_json::from_str(esito.ops.as_ref().expect("le operazioni")).unwrap();
    assert_eq!(
        ops.as_array().map(Vec::len),
        Some(1),
        "{modo}: un passo solo"
    );
    applica(svg, &ops).expect("si applica")
}

/// `svg` senza l'elemento `id`.
pub(crate) fn senza(svg: &str, id: &str) -> String {
    let da = svg
        .find(&format!(" id=\"{id}\""))
        .and_then(|i| svg[..i].rfind('<'))
        .expect("l'elemento c'è");
    let tag = svg[da + 1..].split(' ').next().unwrap();
    let (mut qui, mut aperti) = (da, 0);
    loop {
        let apre = qui + svg[qui..].find('<').unwrap();
        qui = apre + svg[apre..].find('>').unwrap() + 1;
        let t = &svg[apre + 1..qui - 1];
        if t.trim_start_matches('/').split([' ', '/']).next() == Some(tag) {
            aperti += match (t.starts_with('/'), t.ends_with('/')) {
                (true, _) => -1,
                (_, true) => 0,
                _ => 1,
            };
        }
        if aperti == 0 {
            return format!("{}{}", &svg[..da], &svg[qui..]);
        }
    }
}

pub(crate) fn pixel_diversi(a: &str, b: &str) -> u64 {
    let facce = crate::casi::facce();
    let opzioni = Opzioni {
        larghezza: 800,
        facce: &facce,
    };
    let (a, b) = (disegna(a, &opzioni).unwrap(), disegna(b, &opzioni).unwrap());
    confronta(&a, &b, 8, None).unwrap().diversi
}

/// Quanti pixel su 480.000 può cambiare un arrotondamento: la `transform` di una
/// copia ha quattro decimali. Opacità o tratteggio persi ne cambiano centinaia.
const ARROTONDATI: u64 = 5;

/// La copia di `dentro`, da sola sul foglio, ha i pixel dell'originale. Dà il
/// file senza l'originale.
fn copia_uguale(dentro: &str, modo: &str) -> String {
    copia_uguale_con(DEFS, dentro, modo)
}

pub(crate) fn copia_uguale_con(defs: &str, dentro: &str, modo: &str) -> String {
    let svg = foglio_con(defs, dentro);
    let tolto = if modo == "livello" { LIVELLO } else { SCELTO };
    let sola = senza(&copiato(&svg, modo), tolto);
    let atteso = if modo == "sposta" {
        foglio_con(
            defs,
            &format!(r#"<g transform="translate(100 0)">{dentro}</g>"#),
        )
    } else {
        svg
    };
    let diversi = pixel_diversi(&sola, &atteso);
    assert!(
        diversi <= ARROTONDATI,
        "{modo}: {diversi}, {dentro}
{sola}"
    );
    sola
}

/// Le forme con `a`, sole e in un gruppo, in ogni modo di copiare: stessi
/// pixel, e la copia è ancora un rettangolo, un cerchio o un'ellisse.
fn restano_uguali(a: &str) {
    for modo in MODI {
        for (tag, forma) in forme(SCELTO, a) {
            let sola = copia_uguale(&forma, modo);
            let livello = sola.split("fub-paper").nth(1).unwrap();
            assert!(livello.contains(&format!("<{tag} ")), "{modo}: {livello}");
            assert!(!livello.contains("<path"), "{modo}: {livello}");
        }
        for (tag, forma) in forme("oc1c1c1c1", a) {
            let sola = copia_uguale(&format!(r#"<g id="{SCELTO}">{forma}</g>"#), modo);
            let livello = sola.split("fub-paper").nth(1).unwrap();
            assert!(livello.contains(&format!("<{tag} ")), "{modo}: {livello}");
        }
    }
}

#[test]
fn la_copia_tiene_l_opacita() {
    restano_uguali(r#" opacity="0.5""#);
}

#[test]
fn la_copia_tiene_il_tratteggio_e_il_suo_inizio() {
    restano_uguali(TRATTEGGIO);
}

#[test]
fn girata_o_specchiata_tiene_opacita_e_tratteggio() {
    for t in [
        "rotate(10)",
        "translate(80 0) scale(-1 1)",
        "rotate(180 40 30)",
        "scale(2)",
    ] {
        restano_uguali(&format!(r#"{TRATTEGGIO} opacity="0.5" transform="{t}""#));
    }
}

/// Con un filtro la copia è com'è scritto l'originale (`copia_col_filtro.rs`).
#[test]
fn la_copia_tiene_la_sfocatura_e_l_ombra() {
    for filtro in [r#"url(#sfoca)" opacity="0.5"#, "url(#r8k2m4p1q)"] {
        for modo in MODI {
            for (_, forma) in forme(SCELTO, &format!(r#" filter="{filtro}""#)) {
                copia_uguale(&forma, modo);
            }
        }
    }
}

/// Un collegamento attorno alla forma: il livello si duplica con tutto.
#[test]
fn in_un_collegamento_la_copia_del_livello_tiene_l_aspetto() {
    for (_, forma) in forme("oc1c1c1c1", &format!(r#"{TRATTEGGIO} opacity="0.5""#)) {
        let dentro = format!(r#"<a id="{SCELTO}" href="https://example.com">{forma}</a>"#);
        let sola = copia_uguale(&dentro, "livello");
        assert!(sola.contains("https://example.com"), "{sola}");
    }
}

/// Il ritaglio o la maschera scritti sull'oggetto non vanno negli appunti:
/// Copia e Taglia si rifiutano come Duplica, e il foglio non cambia.
#[test]
fn col_ritaglio_scritto_su_di_lui_non_si_copia_nudo() {
    for a in [r#" clip-path="url(#tondo)""#, r#" mask="url(#rm1m1m1m1)""#] {
        for (_, forma) in forme(SCELTO, a) {
            let svg = foglio(&forma);
            for id in ["edit.duplicate", "edit.copy", "edit.cut"] {
                let esito = esegui(&svg, &[(id, &[SCELTO], json!({"dx": 0, "dy": 0}))]);
                assert_eq!(
                    esito.refused,
                    Some(DrawingRefusal::Unmapped),
                    "{id}: {forma}"
                );
                assert_eq!(esito.ops, None, "{id}: {forma}");
            }
        }
    }
}

/// Il ritaglio di un gruppo del file non è dell'oggetto: un suo pezzo si copia,
/// e il gruppo intero si copia col ritaglio.
#[test]
fn dentro_un_gruppo_ritagliato_si_copia() {
    for gruppo in [
        r#"<g id="og1g1g1g1" clip-path="url(#tondo)">"#,
        r#"<g clip-path="url(#tondo)">"#,
    ] {
        for (_, forma) in forme(SCELTO, "") {
            let svg = foglio(&format!("{gruppo}{forma}</g>"));
            copiato(&svg, "incolla");
        }
    }
    for modo in MODI {
        for (_, forma) in forme("oc1c1c1c1", "") {
            copia_uguale(
                &format!(r#"<g id="{SCELTO}" clip-path="url(#tondo)">{forma}</g>"#),
                modo,
            );
        }
    }
}
