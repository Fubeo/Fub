//! Ciò che un gesto scrive nel file è ciò che il motore mostra: i decimali
//! bastano anche dove l'unità del file è grande, un oggetto messo in un
//! gruppo con la ricetta non si sdoppia, e la copia di un testo resta il
//! testo che è.

#![cfg(feature = "completo")]

use crate::common::{applica::applica, nodo};
use crate::ritagli::{apri, comando, motore, un_passo};
use fub_abi::{DrawingOutcome, DrawingRefusal};
use serde_json::{json, Value};

fn foglio(radice: &str, dentro: &str) -> String {
    format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" {radice}>
{dentro}
</svg>"##
    )
}

const DIRITTO: &str = r#"viewBox="0 0 400 300" width="400" height="300""#;

fn fatto(svg: &str, id: &str, scelti: &[&str], valore: Value) -> String {
    let ds = motore();
    let mut d = apri(&ds, svg);
    let esito = comando(&mut d, id, scelti, valore);
    let dopo = applica(svg, &un_passo(&esito)).expect("si applica");
    apri(&ds, &dopo);
    dopo
}

fn numeri(testo: &str, dopo_di: &str) -> Vec<f64> {
    let d = testo
        .split(dopo_di)
        .nth(1)
        .expect("c'è")
        .split('"')
        .next()
        .expect("finisce");
    d.split(|c: char| !(c.is_ascii_digit() || c == '.' || c == '-'))
        .filter_map(|n| n.parse().ok())
        .collect()
}

/// Un disegno la cui unità è grande (400 pixel) tiene i decimali che servono.
#[test]
fn dove_l_unita_e_grande_i_punti_non_si_arrotondano() {
    let svg = foglio(
        r#"viewBox="0 0 1 1" width="400" height="400""#,
        r##"<path id="oa1a1a1a1" d="M0.111 0.111 L0.333 0.127 L0.222 0.333 Z" fill="#ff0000"/>"##,
    );
    let dopo = fatto(
        &svg,
        "edit.duplicate",
        &["oa1a1a1a1"],
        json!({"dx": 0.1, "dy": 0.1}),
    );
    let copia = dopo.split("<path").nth(2).expect("la copia");
    let punti = numeri(copia, " d=\"");
    let attesi = [0.211, 0.211, 0.433, 0.227, 0.322, 0.433];
    assert_eq!(punti.len(), attesi.len(), "{dopo}");
    for (p, a) in punti.iter().zip(attesi) {
        assert!((p - a).abs() < 1e-4, "{p} invece di {a}: {dopo}");
    }
}

/// Alt e trascina dal rettangolo, scelto insieme al testo: dove cade un punto
/// sul testo dipende dai caratteri del processo.
fn trascina_una_copia(testo: &str, scelto: &str) -> DrawingOutcome {
    let evento = |kind: &str, x: f64, y: f64| json!({"kind": kind, "x": x, "y": y, "pressure": 0.5, "shift": false, "alt": true, "cmd": false});
    let gesto = json!({
        "phase": "commit", "tool": {"engine": {"id": "selection"}}, "layer": null, "selection": [scelto, "ob2b2b2b2"], "zoom": 1,
        "snap": {"grid": null, "free": true}, "style": null,
        "events": [evento("down", 260.0, 60.0), evento("drag", 265.0, 90.0), evento("drag", 270.0, 120.0), evento("up", 270.0, 120.0)],
    });
    let ds = motore();
    apri(&ds, testo)
        .gesto(serde_json::from_value(gesto).expect("il gesto si legge"))
        .expect("il gesto")
}

const RETTANGOLO: &str =
    r##"<rect id="ob2b2b2b2" x="240" y="40" width="40" height="40" fill="#0000ff"/>"##;
const TESTO: &str =
    r##"id="oa1a1a1a1" x="50" y="100" fill="#ff0000" font-family="Inter" font-size="60""##;

/// Alt e trascina su un testo: la copia tiene anche il pezzo in grassetto, il
/// colore, la rotazione e il contorno dell'originale.
#[test]
fn la_copia_di_un_testo_non_perde_niente_in_silenzio() {
    let svg = foglio(
        DIRITTO,
        &format!(r#"<text {TESTO}><tspan x="50" dy="0">Ciao</tspan></text>{RETTANGOLO}"#),
    );
    let esito = trascina_una_copia(&svg, "oa1a1a1a1");
    let dopo = applica(&svg, &un_passo(&esito)).expect("si applica");
    assert_eq!(dopo.matches("Ciao").count(), 2, "{dopo}");
    assert_eq!(dopo.matches("#ff0000").count(), 2, "{dopo}");

    for (nome, attributi, dentro, tenuto) in [
        (
            "grassetto",
            "",
            r#"<tspan x="50" dy="0">Ciao </tspan><tspan font-weight="bold">forte</tspan>"#,
            "bold",
        ),
        (
            "colore",
            "",
            r##"<tspan x="50" dy="0">Ciao </tspan><tspan fill="#00ff00">verde</tspan>"##,
            "#00ff00",
        ),
        (
            "contorno",
            r##"stroke="#00ff00" stroke-width="2""##,
            r#"<tspan x="50" dy="0">Ciao</tspan>"#,
            r##"stroke="#00ff00""##,
        ),
        (
            "ruotato",
            r#"transform="rotate(5 50 100)""#,
            r#"<tspan x="50" dy="0">Ciao</tspan>"#,
            "transform=",
        ),
    ] {
        let svg = foglio(
            DIRITTO,
            &format!("<text {TESTO} {attributi}>{dentro}</text>{RETTANGOLO}"),
        );
        let esito = trascina_una_copia(&svg, "oa1a1a1a1");
        assert_eq!(esito.refused, None, "{nome}: {esito:?}");
        let dopo = applica(&svg, &un_passo(&esito)).expect("si applica");
        assert_eq!(dopo.matches(dentro).count(), 2, "{nome}: {dopo}");
        assert_eq!(dopo.matches(tenuto).count(), 2, "{nome}: {dopo}");
        apri(&motore(), &dopo);
    }
}

/// Un oggetto portato in un gruppo che il motore riscrive col suo corpo non
/// resta anche dov'era.
#[test]
fn un_oggetto_messo_in_un_gruppo_con_la_ricetta_non_si_sdoppia() {
    let svg = foglio(
        DIRITTO,
        r##"<g id="g7g7g7g7g"><rect id="oa1a1a1a1" x="10" y="10" width="20" height="20" fill="#ff0000"/><rect id="ob2b2b2b2" x="200" y="100" width="40" height="40" fill="#0000ff"/></g><path id="oc3c3c3c3" d="M300 200 L340 200 L320 240 Z" fill="#00ff00"/>"##,
    );
    let ds = motore();
    let mut d = apri(&ds, &svg);
    let gruppo = nodo(&mut d, "g7g7g7g7g");
    let esito = comando(
        &mut d,
        "object.setProps",
        &["g7g7g7g7g"],
        json!({"id": gruppo, "knockout": "on", "blend": "Multiply"}),
    );
    let con_ricetta = applica(&svg, &un_passo(&esito)).expect("si applica");
    assert!(con_ricetta.contains("vectorcraft:recipe"), "{con_ricetta}");
    let mut d = apri(&ds, &con_ricetta);
    let (chi, dove) = (nodo(&mut d, "oc3c3c3c3"), nodo(&mut d, "g7g7g7g7g"));
    let esito = comando(
        &mut d,
        "node.move",
        &[],
        json!({"id": chi, "parent": dove, "index": 0}),
    );
    let dopo = applica(&con_ricetta, &un_passo(&esito)).expect("si applica");
    apri(&ds, &dopo);
    assert_eq!(dopo.matches("fill=\"#00ff00\"").count(), 1, "{dopo}");
}

/// Isolamento e foro di un'istanza il file non li sa dire: si rifiutano.
#[test]
fn l_isolamento_di_un_istanza_si_rifiuta() {
    let svg = foglio(
        DIRITTO,
        r##"<defs id="fub-defs"><symbol id="r3s3s3s3s" overflow="visible"><title>Segno</title><rect x="20" y="20" width="40" height="30" fill="#ff0000"/></symbol></defs><use id="oa9a9a9a9" href="#r3s3s3s3s"/>"##,
    );
    for valore in [
        json!({"isolate": true}),
        json!({"knockout": "on"}),
        json!({"knockoutShape": true}),
    ] {
        let ds = motore();
        let mut d = apri(&ds, &svg);
        let mut v = valore.clone();
        v["id"] = json!(nodo(&mut d, "oa9a9a9a9"));
        let esito = comando(&mut d, "object.setProps", &["oa9a9a9a9"], v);
        assert_eq!(
            esito.refused,
            Some(DrawingRefusal::Unsupported),
            "{valore}: {esito:?}"
        );
    }
}

/// Un campione col `<title>` prima dello `<stop>`, e chi lo usa con le altre
/// forme di `url()` che la scena accetta: il colore nuovo arriva a tutti.
#[test]
fn un_campione_col_titolo_cambia_colore_e_chi_lo_usa_lo_segue() {
    let svg = foglio(
        DIRITTO,
        r##"<defs id="fub-defs"><linearGradient id="r1a1a1a1a" fub:role="swatch" fub:name="Blu" gradientUnits="userSpaceOnUse"><title>Il &lt;blu&gt;</title><stop stop-color="#0072b2"/></linearGradient></defs>
<rect id="oa1a1a1a1" x="10" y="10" width="20" height="20" fill="url('#r1a1a1a1a') #0072b2"/>
<rect id="ob2b2b2b2" x="50" y="10" width="20" height="20" fill="URL(#r1a1a1a1a) #0072b2"/>"##,
    );
    let dopo = fatto(
        &svg,
        "swatch.edit",
        &[],
        json!({"name": "Blu", "color": "#d55e00"}),
    );
    assert!(dopo.contains(r##"<stop stop-color="#d55e00"/>"##), "{dopo}");
    assert_eq!(dopo.matches("url(#r1a1a1a1a) #d55e00").count(), 2, "{dopo}");
}

/// La copia di un testo tiene l'opacità e il campione del suo colore.
#[test]
fn la_copia_di_un_testo_tiene_opacita_e_campione() {
    let testo = |attributi: &str| {
        foglio(
            DIRITTO,
            &format!(
                r##"<defs id="fub-defs"><linearGradient id="r1a1a1a1a" fub:role="swatch" fub:name="Blu" gradientUnits="userSpaceOnUse"><stop stop-color="#0072b2"/></linearGradient></defs>
<text id="oa1a1a1a1" x="50" y="100" font-family="Inter" font-size="60" {attributi}><tspan x="50" dy="0">Ciao</tspan></text>{RETTANGOLO}"##
            ),
        )
    };
    for (attributi, tenuto) in [
        (
            r##"fill="url(#r1a1a1a1a) #0072b2""##,
            "url(#r1a1a1a1a) #0072b2",
        ),
        (r##"fill="#ff0000" opacity="0.4""##, r#"opacity="0.4""#),
    ] {
        let svg = testo(attributi);
        assert!(svg.contains(tenuto));
        let esito = trascina_una_copia(&svg, "oa1a1a1a1");
        assert_eq!(esito.refused, None, "{attributi}");
        let dopo = applica(&svg, &un_passo(&esito)).expect("si applica");
        assert_eq!(dopo.matches("Ciao").count(), 2, "{dopo}");
        assert!(dopo.matches(tenuto).count() >= 2, "{tenuto}: {dopo}");
        apri(&motore(), &dopo);
    }
    // Anche la fusione passa alla copia.
    let svg = testo(r##"fill="#ff0000" style="mix-blend-mode:multiply""##);
    let dopo =
        applica(&svg, &un_passo(&trascina_una_copia(&svg, "oa1a1a1a1"))).expect("si applica");
    assert_eq!(dopo.matches("multiply").count(), 2, "{dopo}");
}

/// Dentro un gruppo molto ingrandito la copia di un'istanza tiene le cifre che
/// le servono, come i punti di un tracciato.
#[test]
fn la_copia_di_un_istanza_in_un_gruppo_ingrandito_tiene_la_misura() {
    let svg = foglio(
        DIRITTO,
        r##"<defs id="fub-defs"><symbol id="r1uno1uno" overflow="visible"><title>Uno</title><rect id="osimbolo1" x="-20" y="-20" width="40" height="40" fill="#ff0000"/></symbol></defs>
<g id="ga1a1a1a1" transform="scale(10000)"><use id="ou1u1u1u1" transform="matrix(0.00012345 0 0 0.00012345 0.0112345 0.0112345)" href="#r1uno1uno"/></g>"##,
    );
    let dopo = fatto(
        &svg,
        "edit.duplicate",
        &["ou1u1u1u1"],
        json!({"dx": 10, "dy": 10}),
    );
    let copia = dopo.split("<use").nth(2).expect("la copia");
    let m = numeri(copia, "matrix(");
    for (v, atteso) in m
        .iter()
        .zip([0.00012345, 0.0, 0.0, 0.00012345, 0.0122345, 0.0122345])
    {
        assert!((v - atteso).abs() * 10000.0 * 20.0 < 0.2, "{v}: {copia}");
    }
}

/// Un pezzo di testo con un colore suo non è del campione del testo: il
/// campione cambia, il pezzo no.
#[test]
fn un_pezzo_di_testo_col_suo_colore_non_segue_il_campione() {
    let svg = foglio(
        DIRITTO,
        r##"<defs id="fub-defs"><linearGradient id="r1a1a1a1a" fub:role="swatch" fub:name="Blu" gradientUnits="userSpaceOnUse"><stop stop-color="#0072b2"/></linearGradient></defs>
<text id="oa1a1a1a1" x="50" y="100" fill="url(#r1a1a1a1a) #0072b2" font-family="Inter" font-size="60"><tspan x="50" dy="0">Ciao </tspan><tspan fill="#00ff00">verde</tspan></text>"##,
    );
    let dopo = fatto(
        &svg,
        "swatch.edit",
        &[],
        json!({"name": "Blu", "color": "#d55e00"}),
    );
    assert!(dopo.contains(r##"<stop stop-color="#d55e00"/>"##), "{dopo}");
    assert!(dopo.contains("url(#r1a1a1a1a) #d55e00"), "{dopo}");
    assert!(
        dopo.contains(r##"<tspan fill="#00ff00">verde</tspan>"##),
        "{dopo}"
    );
}

/// `fub-defs` è già l'id di un altro oggetto: il campione nuovo nasce in una
/// `defs` con un id libero.
#[test]
fn un_campione_nuovo_nasce_anche_se_fub_defs_e_preso() {
    let svg = foglio(
        DIRITTO,
        r##"<rect id="fub-defs" x="10" y="10" width="20" height="20" fill="#ff0000"/>"##,
    );
    let dopo = fatto(
        &svg,
        "swatch.new",
        &[],
        json!({"name": "Verde", "color": "#009e73"}),
    );
    assert!(dopo.contains(r#"<defs id="fub-defs-2">"#), "{dopo}");
    // Il secondo campione va nella stessa `defs`.
    let dopo = fatto(
        &dopo,
        "swatch.new",
        &[],
        json!({"name": "Rosa", "color": "#ff00aa"}),
    );
    assert_eq!(dopo.matches("<defs").count(), 1, "{dopo}");
}

/// Il disegno dice «fub-defs» solo in un testo: l'id è libero.
#[test]
fn un_testo_che_cita_fub_defs_non_prende_l_id() {
    let svg = foglio(
        DIRITTO,
        r##"<text id="oa1a1a1a1" x="10" y="40" font-size="20">fub-defs</text>"##,
    );
    let dopo = fatto(
        &svg,
        "swatch.new",
        &[],
        json!({"name": "Blu", "color": "#0072b2"}),
    );
    assert!(dopo.contains(r#"<defs id="fub-defs">"#), "{dopo}");
}

const COPERTI: &str = r##"<defs id="fub-defs"><linearGradient id="r1a1a1a1a" fub:role="swatch" fub:name="Blu" gradientUnits="userSpaceOnUse"><stop stop-color="#0072b2"/></linearGradient><linearGradient id="r2b2b2b2b" fub:role="swatch" fub:name="Rosso" gradientUnits="userSpaceOnUse"><stop stop-color="#d55e00"/></linearGradient></defs><text id="oa1a1a1a1" x="10" y="40" font-size="20" fill="url(#r1a1a1a1a) #0072b2"><tspan fill="#00ff00">Verde</tspan></text><g id="gb1b1b1b1" fill="url(#r1a1a1a1a) #0072b2"><rect id="oc1c1c1c1" x="10" y="60" width="20" height="20" fill="#00ff00"/><rect id="od1d1d1d1" x="40" y="60" width="20" height="20"/></g>"##;

/// Un campione scritto su un testo i cui pezzi hanno un colore loro, o su un
/// gruppo, si toglie e si unisce: l'attributo prende il colore.
#[test]
fn un_campione_coperto_si_elimina_e_si_unisce() {
    let svg = foglio(DIRITTO, COPERTI);
    for (id, valore) in [
        ("swatch.delete", json!({"name": "Blu"})),
        ("swatch.merge", json!({"names": ["Rosso", "Blu"]})),
    ] {
        let dopo = fatto(&svg, id, &[], valore);
        assert!(!dopo.contains("r1a1a1a1a"), "{id}: {dopo}");
        assert_eq!(dopo.matches("#0072b2").count(), 2, "{id}: {dopo}");
        assert_eq!(dopo.matches("#00ff00").count(), 2, "{id}: {dopo}");
    }
}

/// Un nome nuovo cambia solo il campione; un testo bloccato non si riscrive.
#[test]
fn un_campione_coperto_da_un_bloccato_non_se_ne_va() {
    let svg = foglio(DIRITTO, COPERTI);
    let bloccato = svg.replace(
        r#"<text id="oa1a1a1a1""#,
        r#"<text id="oa1a1a1a1" fub:locked="true""#,
    );
    let ds = motore();
    let mut d = apri(&ds, &bloccato);
    let esito = comando(&mut d, "swatch.delete", &[], json!({"name": "Blu"}));
    assert_eq!(esito.refused, Some(DrawingRefusal::Locked), "{esito:?}");
    assert!(esito.ops.is_none(), "{esito:?}");
    let dopo = fatto(
        &bloccato,
        "swatch.edit",
        &[],
        json!({"name": "Blu", "newName": "Mare"}),
    );
    assert!(dopo.contains(r#"fub:name="Mare""#), "{dopo}");
    assert_eq!(dopo.matches("url(#r1a1a1a1a)").count(), 2, "{dopo}");
}
