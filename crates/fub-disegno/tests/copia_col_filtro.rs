//! La copia di un oggetto con un filtro, suo o di ciò che ha dentro: ha gli
//! stessi pixel in ogni modo di copiare, ha filtri privati suoi, e Annulla
//! torna al byte; se non si può, si rifiuta e il file resta com'è
//! (`src/differenza_com_e_scritta.rs`, `src/oggetti_scritti.rs`).

#![cfg(feature = "completo")]

use std::collections::HashSet;

use crate::common::{self, applica::applica};
use crate::copia_aspetto::{
    copia, copia_uguale_con, copiato, esegui, foglio_con, LIVELLO, MODI, SCELTO,
};
use crate::livello_corrente::annulla_al_byte;
use fub_abi::DrawingRefusal;
use serde_json::{json, Value};

const DEFS: &str = r##"<defs id="fub-defs">
<filter id="rf1f1f1f1" fub:role="private" filterUnits="userSpaceOnUse" x="0" y="0" width="300" height="300"><feGaussianBlur stdDeviation="3"/></filter>
<filter id="rf2f2f2f2" fub:role="shared" filterUnits="userSpaceOnUse" x="0" y="0" width="300" height="300"><feGaussianBlur stdDeviation="3"/></filter>
<filter id="lineare"><feGaussianBlur stdDeviation="3"/></filter>
<filter id="stretto" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="3"/></filter>
<filter id="storto" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="6 1"/></filter>
<filter id="gettata" color-interpolation-filters="sRGB"><feDropShadow dx="5" dy="5" stdDeviation="2" flood-color="#ff0000"/></filter>
<filter id="nuvole"><feTurbulence baseFrequency="0.05"/></filter>
<filter id="r8k2m4p1q" fub:role="private" x="0" y="0" width="100" height="100" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB"><feGaussianBlur in="SourceAlpha" result="b1" stdDeviation="4"/><feOffset dx="0" dy="4" in="b1" result="o1"/><feFlood flood-color="#000000" flood-opacity="0.25"/><feComposite in2="o1" result="e1" operator="in"/><feMerge><feMergeNode in="e1"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
<mask id="rm1m1m1m1" fub:role="private" maskUnits="userSpaceOnUse" x="0" y="0" width="200" height="200"><rect id="rn1n1n1n1" x="0" y="0" width="45" height="100" fill="#ffffff"/></mask>
<symbol id="rs1s1s1s1" fub:role="shared"><title>Segno</title><rect id="rt1t1t1t1" x="20" y="10" width="40" height="40" fill="#56b4e9"/></symbol>
</defs>"##;

/// I filtri che il motore traduce in altro, o che legge solo in parte.
const LETTI: [&str; 7] = [
    r#" filter="url(#lineare)""#,
    r#" filter="url(#stretto)""#,
    r#" filter="url(#storto)""#,
    r#" filter="url(#gettata)""#,
    r#" filter="url(#r8k2m4p1q)" opacity="0.5""#,
    r#" filter="url(#rf1f1f1f1)" transform="scale(2 0.7)""#,
    r#" filter="url(#rf1f1f1f1)" transform="rotate(10)""#,
];
/// Un filtro che il motore non legge.
const NUVOLE: &str = r#" filter="url(#nuvole)""#;

fn rettangolo(id: &str, a: &str) -> String {
    format!(r##"<rect id="{id}" x="20" y="10" width="40" height="40" fill="#56b4e9"{a}/>"##)
}

fn scelto(a: &str) -> String {
    rettangolo(SCELTO, a)
}

fn stella(a: &str) -> String {
    format!(
        r##"<path id="{SCELTO}" fub:shape="star" fub:geom="40 30 20 5 0.382 0 0" d="M40 10 L60 30 L40 50 L20 30 Z" fill="#56b4e9"{a}/>"##
    )
}

fn testo(a: &str) -> String {
    format!(
        r##"<text id="{SCELTO}" x="20" y="40" font-family="Inter" font-size="30" fill="#56b4e9"{a}>A<tspan fill="#ff0000">b</tspan></text>"##
    )
}

/// Un gruppo con `a`, che ha dentro un oggetto con `b`.
fn gruppo(a: &str, b: &str) -> String {
    format!(
        r##"<g id="{SCELTO}"{a}>{}<rect id="oc2c2c2c2" x="40" y="30" width="30" height="30" fill="#e69f00"/></g>"##,
        rettangolo("oc1c1c1c1", b)
    )
}

fn gruppo_col_filtro(a: &str) -> String {
    gruppo(a, "")
}

fn gruppo_con_dentro(a: &str) -> String {
    gruppo("", a)
}

fn collegamento(a: &str, b: &str) -> String {
    format!(
        r#"<a id="{SCELTO}" href="https://example.com"{a}>{}</a>"#,
        rettangolo("oc1c1c1c1", b)
    )
}

fn istanza(a: &str) -> String {
    format!(r##"<use id="{SCELTO}" href="#rs1s1s1s1"{a}/>"##)
}

/// Le forme che si copiano da sole.
const DA_SOLE: [fn(&str) -> String; 4] = [scelto, stella, gruppo_col_filtro, gruppo_con_dentro];

/// Ogni id del file una volta sola.
fn id_unici(svg: &str) {
    let mut visti = HashSet::new();
    for id in svg.split(" id=\"").skip(1) {
        let id = id.split('"').next().unwrap();
        assert!(visti.insert(id), "{id}: {svg}");
    }
}

fn quanti(svg: &str, cosa: &str) -> usize {
    svg.matches(cosa).count()
}

/// Il file dopo la copia: id unici, e Annulla al byte.
fn copiato_bene(dentro: &str, modo: &str) -> String {
    let svg = foglio_con(DEFS, dentro);
    let dopo = copiato(&svg, modo);
    id_unici(&dopo);
    annulla_al_byte(&common::disegni(), &svg, &dopo);
    dopo
}

#[test]
fn la_copia_ha_i_pixel_dell_originale() {
    for a in LETTI {
        for modo in MODI {
            for forma in DA_SOLE {
                copia_uguale_con(DEFS, &forma(a), modo);
            }
        }
    }
}

/// Un collegamento verso un sito si copia solo col suo livello, anche senza
/// filtro.
#[test]
fn la_copia_del_livello_tiene_i_filtri_di_collegamenti_istanze_e_testi() {
    for a in LETTI.into_iter().chain([NUVOLE]) {
        for forma in [
            collegamento(a, ""),
            collegamento("", a),
            istanza(a),
            testo(a),
        ] {
            copia_uguale_con(DEFS, &forma, "livello");
        }
    }
    let svg = foglio_con(DEFS, &collegamento("", ""));
    assert!(copia(&svg, "duplica").refused.is_some());
}

/// Dentro un gruppo o un livello si perdeva in silenzio.
#[test]
fn un_filtro_che_il_motore_non_legge_resta_nella_copia() {
    for modo in ["duplica", "sposta"] {
        copia_uguale_con(DEFS, &gruppo("", NUVOLE), modo);
    }
    for forma in DA_SOLE {
        copia_uguale_con(DEFS, &forma(NUVOLE), "livello");
    }
}

/// Negli appunti va ciò che il motore tiene: senza il filtro che non legge,
/// Copia e Taglia si rifiutano.
#[test]
fn un_filtro_che_il_motore_non_legge_non_va_negli_appunti() {
    for forma in DA_SOLE {
        let forma = forma(NUVOLE);
        for id in ["edit.copy", "edit.cut"] {
            let esito = esegui(&foglio_con(DEFS, &forma), &[(id, &[SCELTO], json!({}))]);
            assert_eq!(
                esito.refused,
                Some(DrawingRefusal::Unmapped),
                "{id}: {forma}"
            );
            assert_eq!(esito.ops, None, "{id}: {forma}");
        }
    }
}

/// La maschera accanto al filtro, in un gruppo o nel livello.
#[test]
fn col_filtro_e_la_maschera_la_copia_del_contenitore_tiene_tutto() {
    let a = r#" filter="url(#rf1f1f1f1)" mask="url(#rm1m1m1m1)""#;
    for modo in MODI {
        copia_uguale_con(DEFS, &gruppo(a, ""), modo);
        copia_uguale_con(DEFS, &gruppo("", a), modo);
    }
    for forma in [scelto(a), stella(a), collegamento(a, "")] {
        copia_uguale_con(DEFS, &forma, "livello");
    }
    let dopo = copiato_bene(&gruppo(a, ""), "duplica");
    for privata in ["rf1f1f1f1", "rm1m1m1m1"] {
        assert_eq!(quanti(&dopo, &format!("url(#{privata})")), 1, "{dopo}");
    }
}

/// Cambiare l'effetto di uno non deve cambiare l'altro.
#[test]
fn il_filtro_privato_si_copia_e_gli_altri_si_condividono() {
    let prima = quanti(DEFS, "<filter ");
    for modo in MODI {
        for forma in DA_SOLE {
            let dopo = copiato_bene(&forma(r#" filter="url(#rf1f1f1f1)""#), modo);
            assert_eq!(quanti(&dopo, "url(#rf1f1f1f1)"), 1, "{modo}: {dopo}");
            assert_eq!(quanti(&dopo, "<filter "), prima + 1, "{modo}: {dopo}");
            for altrui in ["rf2f2f2f2", "lineare"] {
                let usa = format!("url(#{altrui})");
                let dopo = copiato_bene(&forma(&format!(" filter=\"{usa}\"")), modo);
                assert_eq!(quanti(&dopo, &usa), 2, "{modo}: {dopo}");
                assert_eq!(quanti(&dopo, "<filter "), prima, "{modo}: {dopo}");
            }
        }
    }
}

/// Due oggetti di un gruppo con lo stesso filtro privato lo dividono anche
/// nella copia.
#[test]
fn un_filtro_privato_di_due_oggetti_si_copia_una_volta() {
    let a = r#" filter="url(#rf1f1f1f1)""#;
    let dentro = format!(
        r#"<g id="{SCELTO}">{}{}</g>"#,
        rettangolo("oc1c1c1c1", a),
        rettangolo("oc2c2c2c2", a)
    );
    let dopo = copiato_bene(&dentro, "duplica");
    assert_eq!(quanti(&dopo, "<filter "), quanti(DEFS, "<filter ") + 1);
    assert_eq!(quanti(&dopo, "url(#rf1f1f1f1)"), 2, "{dopo}");
}

#[test]
fn i_capi_di_un_connettore_in_un_gruppo_col_filtro_seguono_la_copia() {
    let dentro = format!(
        r##"<g id="{SCELTO}" filter="url(#rf1f1f1f1)">{}<rect id="oc2c2c2c2" x="120" y="10" width="40" height="40" fill="#e69f00"/><path id="oc3c3c3c3" fub:shape="connector" fub:geom="straight 60 30 120 30" fub:from="oc1c1c1c1 right" fub:to="oc2c2c2c2 left" d="M60 30 L120 30" fill="none" stroke="#000000" stroke-width="2"/></g>"##,
        rettangolo("oc1c1c1c1", "")
    );
    for modo in MODI {
        let dopo = copiato_bene(&dentro, modo);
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

/// L'effetto del motore di un oggetto dentro si riprende anche nella copia.
#[test]
fn la_ricetta_dentro_un_gruppo_col_filtro_va_anche_alla_copia() {
    let svg = foglio_con(DEFS, &gruppo("", r#" filter="url(#r8k2m4p1q)""#));
    let esito = esegui(
        &svg,
        &[(
            "effect.apply",
            &["oc2c2c2c2"],
            json!({"effect": "stylize.roundCorners"}),
        )],
    );
    assert_eq!(esito.refused, None);
    let ops: Value = serde_json::from_str(esito.ops.as_ref().expect("le operazioni")).unwrap();
    let svg = applica(&svg, &ops).expect("si applica");
    assert_eq!(quanti(&svg, "<vectorcraft:recipe "), 1, "{svg}");
    let dopo = copiato(&svg, "duplica");
    id_unici(&dopo);
    let ricette: Vec<&str> = dopo
        .split("<vectorcraft:recipe ")
        .skip(1)
        .filter_map(|r| r.split("for=\"").nth(1)?.split('"').next())
        .collect();
    assert_eq!(ricette.len(), 2, "{dopo}");
    assert_ne!(ricette[0], ricette[1], "{dopo}");
    for id in ricette {
        assert!(dopo.contains(&format!(" id=\"{id}\"")), "{dopo}");
    }
    annulla_al_byte(&common::disegni(), &svg, &dopo);
}

/// La pittura del gruppo in cui sta l'originale si scrive sulla copia che va
/// altrove; uno stile che un attributo non dice si rifiuta.
#[test]
fn la_copia_fuori_dal_gruppo_tiene_i_colori_che_ne_prendeva() {
    let forma = format!(
        r#"<rect id="{SCELTO}" x="20" y="10" width="40" height="40" filter="url(#lineare)"/>"#
    );
    let incolla = |attorno: &str| {
        let svg = foglio_con(DEFS, &format!("<g id=\"og1g1g1g1\" {attorno}>{forma}</g>"));
        copia(&svg, "incolla")
    };
    let ops = incolla(r##"fill="#56b4e9""##).ops.expect("le operazioni");
    assert!(ops.contains("#56b4e9"), "{ops}");
    assert!(ops.contains("url(#lineare)"), "{ops}");
    let esito = incolla(r#"style="fill:#56b4e9""#);
    assert_eq!((esito.refused.is_some(), esito.ops), (true, None));
}

/// La copia di un livello non saprebbe da dove riprendere quel filtro.
#[test]
fn un_filtro_che_non_si_legge_su_un_oggetto_senza_id_si_rifiuta() {
    let senza_id = rettangolo("x", NUVOLE).replace(" id=\"x\"", "");
    let svg = foglio_con(DEFS, &senza_id);
    assert!(svg.contains(LIVELLO));
    let esito = copia(&svg, "livello");
    assert_eq!((esito.refused.is_some(), esito.ops), (true, None));
}

/// Mosso da uno `style`, la copia com'è scritta finirebbe altrove: si rifiuta.
/// Un pezzo del gruppo lo porta con sé, e la copia è uguale.
#[test]
fn col_filtro_e_una_transform_nello_stile_la_copia_non_si_sposta() {
    for a in LETTI.into_iter().chain([NUVOLE]) {
        let a = format!(r#"{a} style="transform: translate(30px, 0)""#);
        for modo in ["duplica", "sposta"] {
            for forma in [scelto, stella, gruppo_col_filtro] {
                let svg = foglio_con(DEFS, &forma(&a));
                assert!(copia(&svg, modo).refused.is_some(), "{modo}: {svg}");
            }
            copia_uguale_con(DEFS, &gruppo_con_dentro(&a), modo);
        }
    }
}
