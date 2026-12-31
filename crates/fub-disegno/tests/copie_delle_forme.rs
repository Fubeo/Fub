//! La copia di una freccia, un connettore, un poligono, una stella o un
//! tratto della penna resta ciò che è: `fub:shape` e `fub:geom`, i campioni
//! della penna, e i capi di un connettore rivolti alle copie
//! (`src/differenza_copie.rs`).

#![cfg(feature = "completo")]

use crate::common::{self, applica::applica};
use crate::ritagli::{apri, comando, motore, un_passo};
use serde_json::json;

const FORME: &str = r##"<rect id="oa1a1a1a1" x="20" y="20" width="40" height="30" fill="#ffffff" stroke="#000000"/>
<rect id="ob2b2b2b2" x="200" y="20" width="40" height="30" fill="#ffffff" stroke="#000000"/>
<path id="oc3c3c3c3" fub:shape="connector" fub:geom="straight 60 35 200 35" fub:from="oa1a1a1a1 right" fub:to="ob2b2b2b2 left" d="M60 35 L200 35" fill="none" stroke="#000000" stroke-width="2" stroke-dasharray="6 4"/>
<path id="od4d4d4d4" fub:shape="arrow" fub:geom="20 100 120 140" d="M20 100 L120 140 M108 141 L120 140 L112 131" fill="none" stroke="#ff0000" stroke-width="3" stroke-linecap="round" transform="rotate(10)"/>
<path id="oe5e5e5e5" fub:shape="star" fub:geom="1100 820 70 5 0.382 0 0" d="M1100 750 L1115.72 798.37 L1166.57 798.37 L1125.43 828.26 L1141.14 876.63 L1100 846.74 L1058.86 876.63 L1074.57 828.26 L1033.43 798.37 L1084.28 798.37 Z" fill="#009e73" stroke="none" opacity="0.5"/>"##;

const PENNA: &str = include_str!("famiglie/tracciati/taglio-linea.svg");

fn foglio(radice: &str, dentro: &str) -> String {
    format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" {radice}><rect id="fub-paper" fub:role="paper" x="0" y="0" width="400" height="300" fill="#ffffff"/>
{dentro}
</svg>"##
    )
}

const DIRITTO: &str = r#"viewBox="0 0 400 300" width="400" height="300""#;
/// Il disegno a due terzi: il motore lavora in un'altra scala.
const SCALATO: &str = r#"viewBox="0 0 400 300" width="600" height="450""#;

/// Il tag di apertura dell'elemento che contiene `cosa` e non ha `id`.
fn copia_di<'a>(testo: &'a str, cosa: &str, id: &str) -> &'a str {
    testo
        .split('<')
        .find(|t| t.contains(cosa) && !t.contains(&format!("id=\"{id}\"")))
        .unwrap_or_else(|| panic!("manca la copia con {cosa}: {testo}"))
}

fn attributo<'a>(tag: &'a str, nome: &str) -> Option<&'a str> {
    tag.split(&format!(" {nome}=\"")).nth(1)?.split('"').next()
}

fn duplica(svg: &str, scelti: &[&str]) -> String {
    let ds = motore();
    let mut d = apri(&ds, svg);
    let esito = comando(
        &mut d,
        "edit.duplicate",
        scelti,
        json!({"dx": 10, "dy": 20}),
    );
    let dopo = applica(svg, &un_passo(&esito)).expect("si applica");
    apri(&ds, &dopo);
    dopo
}

#[test]
fn una_copia_porta_gli_attributi_della_forma() {
    for radice in [DIRITTO, SCALATO] {
        let svg = foglio(radice, FORME);
        for (id, forma) in [
            ("oc3c3c3c3", "fub:shape=\"connector\""),
            ("od4d4d4d4", "fub:shape=\"arrow\""),
            ("oe5e5e5e5", "fub:shape=\"star\""),
        ] {
            let dopo = duplica(&svg, &[id]);
            let prima = svg.split('<').find(|t| t.contains(id)).unwrap();
            let copia = copia_di(&dopo, forma, id);
            for nome in [
                "fub:geom",
                "d",
                "fill",
                "stroke",
                "stroke-dasharray",
                "opacity",
            ] {
                assert_eq!(attributo(copia, nome), attributo(prima, nome), "{copia}");
            }
            let t = attributo(copia, "transform").expect("la copia è spostata");
            if id != "od4d4d4d4" {
                assert_eq!(t, "matrix(1 0 0 1 10 20)", "{copia}");
            }
        }
    }
}

#[test]
fn i_capi_di_un_connettore_seguono_le_copie() {
    let svg = foglio(DIRITTO, FORME);
    let connettore = "fub:shape=\"connector\"";
    let solo = duplica(&svg, &["oc3c3c3c3"]);
    let copia = copia_di(&solo, connettore, "oc3c3c3c3");
    assert_eq!(attributo(copia, "fub:from"), None, "{copia}");
    assert_eq!(attributo(copia, "fub:to"), None, "{copia}");

    let con_una = duplica(&svg, &["oa1a1a1a1", "oc3c3c3c3"]);
    let copia = copia_di(&con_una, connettore, "oc3c3c3c3");
    let capo = attributo(copia, "fub:from").expect("il capo segue la copia");
    let id = capo.strip_suffix(" right").expect("lo stesso aggancio");
    assert_ne!(id, "oa1a1a1a1");
    assert!(con_una.contains(&format!(" id=\"{id}\"")), "{con_una}");
    assert_eq!(attributo(copia, "fub:to"), None, "{copia}");
}

#[test]
fn in_un_gruppo_la_copia_resta_una_forma_agganciata() {
    let dentro = format!(r#"<g id="g1a2b3c4d" transform="translate(5 5) scale(0.5)">{FORME}</g>"#);
    let dopo = duplica(&foglio(SCALATO, &dentro), &["g1a2b3c4d"]);
    for forma in ["connector", "arrow", "star"] {
        let quante = dopo.matches(&format!("fub:shape=\"{forma}\"")).count();
        assert_eq!(quante, 2, "{forma}: {dopo}");
    }
    let copia = copia_di(&dopo, "fub:shape=\"connector\"", "oc3c3c3c3");
    for (capo, vecchio) in [("fub:from", "oa1a1a1a1"), ("fub:to", "ob2b2b2b2")] {
        let id = attributo(copia, capo)
            .expect(capo)
            .split(' ')
            .next()
            .unwrap();
        assert_ne!(id, vecchio);
        assert!(dopo.contains(&format!("id=\"{id}\"")), "{dopo}");
    }
}

#[test]
fn la_copia_di_un_tratto_della_penna_tiene_i_campioni() {
    let dopo = duplica(PENNA, &["oi8b8b8b8"]);
    assert_eq!(dopo.matches("fub:ink=").count(), 2, "{dopo}");
    assert_eq!(dopo.matches("fub:brush=").count(), 2, "{dopo}");
}

/// Un oggetto da cui parte un connettore, comunque si scriva la sua copia.
const DI_OGNI_RAMO: [(&str, &str); 5] = [
    (
        "gruppo",
        r##"<g id="oa9a9a9a9"><title>Coppia</title><rect id="of6f6f6f6" x="20" y="20" width="40" height="30" fill="#ff0000"/><rect id="og7g7g7g7" x="30" y="30" width="10" height="10" fill="#00ff00"/></g>"##,
    ),
    (
        "gruppo d'altri",
        r##"<g id="g1a2b3c4d"><rect id="of6f6f6f6" x="20" y="20" width="40" height="30" fill="#ff0000"/></g>"##,
    ),
    (
        "ritaglio",
        r##"<g id="oa9a9a9a9" clip-path="url(#r1c1c1c1c)"><title>Coppia</title><rect id="of6f6f6f6" x="20" y="20" width="40" height="30" fill="#ff0000"><title>Pezzo</title></rect><rect id="og7g7g7g7" x="30" y="30" width="10" height="10" fill="#00ff00"/></g>"##,
    ),
    (
        "gruppo ricco",
        r##"<g id="oa9a9a9a9" opacity="0.5"><rect id="of6f6f6f6" x="20" y="20" width="40" height="30" fill="#ff0000"/></g>"##,
    ),
    ("istanza", r##"<use id="oa9a9a9a9" href="#r3s3s3s3s"/>"##),
];

const RISORSE: &str = r##"<defs id="fub-defs"><clipPath id="r1c1c1c1c" fub:role="private" clipPathUnits="userSpaceOnUse"><path id="r2c2c2c2c" d="M20 20 L320 20 L320 120 L20 120 Z"/></clipPath><symbol id="r3s3s3s3s" overflow="visible"><title>Segno</title><rect x="20" y="20" width="40" height="30" fill="#ff0000"/></symbol></defs>"##;

#[test]
fn la_copia_di_un_connettore_segue_la_copia_di_ogni_oggetto() {
    for (caso, oggetto) in DI_OGNI_RAMO {
        let da = attributo(oggetto, "id").unwrap();
        let connettore = format!(
            r##"<path id="oc3c3c3c3" fub:shape="connector" fub:geom="straight 60 35 200 35" fub:from="{da} right" fub:to="ob2b2b2b2 left" d="M60 35 L200 35" fill="none" stroke="#000000" stroke-width="2"/><rect id="ob2b2b2b2" x="200" y="20" width="40" height="30" fill="#ffffff"/>"##
        );
        let svg = foglio(DIRITTO, &format!("{RISORSE}{oggetto}{connettore}"));
        let dopo = duplica(&svg, &[da, "oc3c3c3c3", "ob2b2b2b2"]);
        let copia = copia_di(&dopo, "fub:shape=\"connector\"", "oc3c3c3c3");
        for (capo, vecchio) in [("fub:from", da), ("fub:to", "ob2b2b2b2")] {
            let id = attributo(copia, capo)
                .unwrap_or_else(|| panic!("{caso}: manca {capo}: {dopo}"))
                .split(' ')
                .next()
                .unwrap();
            assert_ne!(id, vecchio, "{caso}: {dopo}");
            assert!(dopo.contains(&format!("id=\"{id}\"")), "{caso}: {dopo}");
        }
        for titolo in ["<title>Coppia</title>", "<title>Pezzo</title>"] {
            assert_eq!(
                dopo.matches(titolo).count(),
                2 * svg.matches(titolo).count(),
                "{caso}: {dopo}"
            );
        }
    }
}

#[test]
fn in_un_livello_copiato_il_connettore_segue_il_sottolivello() {
    let svg = foglio(
        DIRITTO,
        r##"<g id="l1a2b3c4d" fub:layer="Sopra"><title>Primo</title><g id="l5e6f7a8b" fub:layer="Dentro"><desc>Secondo</desc><rect id="oa1a1a1a1" x="20" y="20" width="40" height="30" fill="#ff0000"/></g><path id="oc3c3c3c3" fub:shape="connector" fub:geom="straight 60 35 200 35" fub:from="l5e6f7a8b right" fub:to="l1a2b3c4d left" d="M60 35 L200 35" fill="none" stroke="#000000" stroke-width="2"/></g>"##,
    );
    let ds = motore();
    let mut d = apri(&ds, &svg);
    let riga = common::nodo(&mut d, "l1a2b3c4d");
    let esito = comando(&mut d, "layer.duplicate", &[], json!({"ids": [riga]}));
    let dopo = applica(&svg, &un_passo(&esito)).expect("si applica");
    let copia = copia_di(&dopo, "fub:shape=\"connector\"", "oc3c3c3c3");
    for (capo, vecchio) in [("fub:from", "l5e6f7a8b"), ("fub:to", "l1a2b3c4d")] {
        let valore = attributo(copia, capo).unwrap_or_else(|| panic!("manca {capo}: {dopo}"));
        let id = valore.split(' ').next().unwrap();
        assert_ne!(id, vecchio, "{dopo}");
        assert!(dopo.contains(&format!("<g id=\"{id}\"")), "{dopo}");
    }
    for uno in [
        "<title>Primo</title>",
        "<desc>Secondo</desc>",
        "fub:layer=\"Dentro\"",
    ] {
        assert_eq!(dopo.matches(uno).count(), 2, "{uno}: {dopo}");
    }
    assert!(
        dopo.contains("fub:layer=\"Sopra copia\"><title>Primo</title>"),
        "{dopo}"
    );
}

/// Una copia usa la sfumatura privata dell'originale: tolto quello, resta.
#[test]
fn tolto_l_originale_la_copia_tiene_la_sua_sfumatura() {
    let stella = FORME.lines().last().unwrap();
    let sfumata = stella.replace("fill=\"#009e73\"", "fill=\"url(#r5f5f5f5f)\"");
    let svg = foglio(
        DIRITTO,
        &format!(
            r##"<defs id="fub-defs"><linearGradient id="r5f5f5f5f" fub:role="private"><stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#0000ff"/></linearGradient></defs>{sfumata}"##
        ),
    );
    let con_la_copia = duplica(&svg, &["oe5e5e5e5"]);
    let copia = copia_di(&con_la_copia, "fub:shape=\"star\"", "oe5e5e5e5");
    let colore = attributo(copia, "fill").expect("la copia ha il colore");
    let ds = motore();
    let mut d = apri(&ds, &con_la_copia);
    let esito = comando(&mut d, "edit.clear", &["oe5e5e5e5"], json!(null));
    let dopo = applica(&con_la_copia, &common::ops_di(&esito)).expect("si applica");
    assert_eq!(dopo.matches("fub:shape=\"star\"").count(), 1, "{dopo}");
    assert!(dopo.contains(&format!("fill=\"{colore}\"")), "{dopo}");
    let id = &colore["url(#".len()..colore.len() - 1];
    assert!(
        dopo.contains(&format!("<linearGradient id=\"{id}\"")),
        "{dopo}"
    );
}

/// La copia di un gruppo che si scrive col corpo espanso: i connettori dentro
/// e fuori nominano i pezzi della copia, nel file e nella ricetta.
#[test]
fn i_capi_seguono_i_pezzi_di_un_gruppo_copiato() {
    let svg = include_str!("famiglie/nucleo/gruppo-nominato.svg");
    let conta = |testo: &str| {
        ["oa1a1a1a1 right", "ob2b2b2b2 left", "g1a2b3c4d left"].map(|c| testo.matches(c).count())
    };
    let controlla = |testo: &str, quanti: usize| {
        assert_eq!(conta(testo), conta(svg), "{testo}");
        for capo in ["fub:from=\"", "fub:to=\""] {
            let capi: Vec<&str> = testo.split(capo).skip(1).collect();
            assert_eq!(capi.len(), quanti, "{testo}");
            for id in capi.iter().filter_map(|r| r.split(' ').next()) {
                assert!(testo.contains(&format!(" id=\"{id}\"")), "{id}: {testo}");
            }
        }
    };
    let dopo = duplica(svg, &["g1a2b3c4d", "od4d4d4d4"]);
    controlla(&dopo, 4);
    // Riscritta, la copia rilegge la ricetta.
    let copia = dopo
        .split("<g id=\"")
        .filter(|g| g.contains("<title>Coppia</title>"))
        .filter_map(|g| g.split('"').next())
        .find(|id| *id != "g1a2b3c4d")
        .unwrap();
    let ds = motore();
    let mut d = apri(&ds, &dopo);
    let esito = comando(
        &mut d,
        "effect.apply",
        &[copia],
        json!({"effect": "blur.gaussian"}),
    );
    controlla(&applica(&dopo, &un_passo(&esito)).expect("si applica"), 4);

    // Il gruppo solo: il connettore fuori resta dell'originale.
    controlla(&duplica(svg, &["g1a2b3c4d"]), 3);
}

/// Titolo e descrizione di una forma sola vanno anche alla copia.
#[test]
fn la_copia_di_una_stella_tiene_titolo_e_descrizione() {
    let stella = FORME.lines().last().unwrap();
    let titoli = "<title>Stella</title><desc>Verde &amp; piena</desc>";
    let con_titoli = stella.replace("/>", &format!(">{titoli}</path>"));
    let dopo = duplica(&foglio(DIRITTO, &con_titoli), &["oe5e5e5e5"]);
    assert_eq!(dopo.matches(titoli).count(), 2, "{dopo}");
}

const RIGHE: &str = r##"<title>T</title><tspan x="20" dy="0">Ciao &amp; <tspan font-weight="bold">tu</tspan></tspan><tspan x="20" dy="20">due</tspan>"##;

/// Il `<text>` che non ha l'id `id`, fino alla chiusura.
fn testo_copiato<'a>(svg: &'a str, id: &str) -> &'a str {
    svg.split("<text ")
        .skip(1)
        .find(|t| !t.contains(&format!("id=\"{id}\"")))
        .and_then(|t| t.split("</text>").next())
        .unwrap_or_else(|| panic!("manca la copia del testo: {svg}"))
}

fn un_testo(attributi: &str) -> String {
    format!(r##"<text id="of6f6f6f6" x="20" y="60" {attributi}>{RIGHE}</text>"##)
}

#[test]
fn la_copia_di_un_testo_e_il_testo_com_e_scritto() {
    for radice in [DIRITTO, SCALATO] {
        for attributi in [
            "",
            r##"font-family="A &quot;B&quot;, serif" font-size="16" fill="#112233""##,
            r##"font-size="16" transform="rotate(20)" stroke="#ff0000""##,
        ] {
            let dopo = duplica(&foglio(radice, &un_testo(attributi)), &["of6f6f6f6"]);
            let copia = testo_copiato(&dopo, "of6f6f6f6");
            assert!(copia.ends_with(&format!(">{RIGHE}")), "{copia}");
            for nome in [
                "x",
                "y",
                "font-family",
                "font-size",
                "fill",
                "stroke",
                "data-mio",
            ] {
                let prima = un_testo(attributi);
                assert_eq!(
                    attributo(&format!(" {copia}"), nome),
                    attributo(&prima, nome)
                );
            }
            let mossa = attributo(copia, "transform").unwrap();
            assert!(mossa.ends_with(" 10 20)"), "{mossa}");
        }
    }
}

#[test]
fn la_copia_di_un_etichetta_segue_la_copia_di_cio_che_nomina() {
    for (nome, id, resto) in [
        ("fub:along", "oc3c3c3c3", " 0.5 4"),
        ("fub:inside", "oa1a1a1a1", ""),
    ] {
        let testo = un_testo(&format!(r#"font-size="16" {nome}="{id}{resto}""#));
        let svg = foglio(DIRITTO, &format!("{FORME}{testo}"));
        // Da sola è un testo qualunque.
        let sola = duplica(&svg, &["of6f6f6f6"]);
        assert_eq!(attributo(testo_copiato(&sola, "of6f6f6f6"), nome), None);
        // L'ordine della scelta non conta.
        for scelti in [[id, "of6f6f6f6"], ["of6f6f6f6", id]] {
            let dopo = duplica(&svg, &scelti);
            let valore = attributo(testo_copiato(&dopo, "of6f6f6f6"), nome).unwrap();
            let nuovo = valore.strip_suffix(resto).unwrap();
            assert_ne!(nuovo, id);
            assert_eq!(
                dopo.matches(&format!(" id=\"{nuovo}\"")).count(),
                1,
                "{dopo}"
            );
        }
    }
    // Un valore fuori dalla grammatica resta com'è.
    let svg = foglio(DIRITTO, &un_testo(r#"fub:along="oc3c3c3c3 due""#));
    let dopo = duplica(&svg, &["of6f6f6f6"]);
    let copia = testo_copiato(&dopo, "of6f6f6f6");
    assert_eq!(attributo(copia, "fub:along"), Some("oc3c3c3c3 due"));
}

#[test]
fn un_livello_con_un_testo_si_duplica() {
    let duplica = |livello: &str| {
        let testo = un_testo(r#"stroke="none""#);
        let svg = foglio(
            DIRITTO,
            &format!(r#"<g id="l1a2b3c4d" fub:layer="Uno" {livello}>{testo}</g>"#),
        );
        let ds = motore();
        let mut d = apri(&ds, &svg);
        let ids = json!({"ids": [common::nodo(&mut d, "l1a2b3c4d")]});
        let esito = comando(&mut d, "layer.duplicate", &[], ids);
        (svg, esito)
    };
    // Ciò che il testo prendeva dal livello lo scrive da sé.
    let (svg, esito) = duplica(r##"fill="#0000ff""##);
    let dopo = applica(&svg, &un_passo(&esito)).expect("si applica");
    let copia = testo_copiato(&dopo, "of6f6f6f6");
    assert!(copia.ends_with(&format!(">{RIGHE}")), "{copia}");
    let livello = dopo.split("<g ").nth(2).unwrap();
    assert!(
        livello
            .split("<tspan")
            .next()
            .unwrap()
            .contains(r##"fill="#0000ff""##),
        "{dopo}"
    );
    // Un carattere preso dal livello la copia non lo saprebbe tenere.
    let (_, esito) = duplica(r#"font-size="30""#);
    let esito = serde_json::to_value(&esito).unwrap();
    assert!(!esito["refused"].is_null(), "{esito}");
}

#[test]
fn nel_gruppo_ritagliato_copiato_il_connettore_segue_i_pezzi() {
    let svg = foglio(
        DIRITTO,
        r##"<defs><clipPath id="k1"><rect id="kr" x="0" y="0" width="390" height="290"/></clipPath></defs>
<g id="gg" clip-path="url(#k1)">
<rect id="pa" x="20" y="20" width="40" height="30" fill="#ff0000"/>
<rect id="pb" x="200" y="20" width="40" height="30" fill="#ff0000"/>
<path id="co" fub:shape="connector" fub:from="pa auto" fub:to="pb auto" fub:geom="straight 60 35 200 35" d="M60 35L200 35" fill="none" stroke="#000000" stroke-width="2"/>
<text id="et" x="40" y="38" text-anchor="middle" font-size="12" fub:inside="pa">Uno</text>
</g>"##,
    );
    let ds = common::disegni_con_inter();
    ds.filtra(fub_disegno::famiglie::Filtro::Tutte);
    let (mut d, _) = fub_disegno::motore::Disegno::apri_con(&ds, &svg).unwrap();
    let e = comando(
        &mut d,
        "edit.duplicate",
        &["gg"],
        json!({"dx": 10, "dy": 20}),
    );
    assert!(e.refused.is_none(), "{:?}", e.refused);
    let ops = serde_json::to_string(&un_passo(&e))
        .unwrap()
        .replace("\\\"", "'");
    let id_di = |segno: &str| {
        let fino = ops
            .find(segno)
            .unwrap_or_else(|| panic!("manca {segno}: {ops}"));
        let da = ops[..fino].rfind("id='").unwrap() + 4;
        ops[da..].split('\'').next().unwrap().to_string()
    };
    let (a, b) = (id_di("' x='30' y='40'"), id_di("' x='210' y='40'"));
    assert!(ops.contains(&format!("fub:from='{a} auto'")), "{ops}");
    assert!(ops.contains(&format!("fub:to='{b} auto'")), "{ops}");
    // L'etichetta resta nella grafica della copia, coi suoi contorni.
    assert!(ops.contains("d='M42.863 58.141"), "{ops}");
}

/// Un `<use>` di un altro programma è un estraneo: la copia del suo livello tiene i titoli che
/// aveva, e il suo id, che per il motore è un nome, non diventa un titolo.
#[test]
fn la_copia_di_un_estraneo_non_prende_per_titolo_il_suo_id() {
    for (titoli, attesi) in [
        ("", ""),
        (
            "<title>Siepe &amp; muro</title>",
            "<title>Siepe &amp; muro</title>",
        ),
    ] {
        let svg = foglio(
            DIRITTO,
            &format!(
                r##"<rect id="oa1a1a1a1" x="20" y="20" width="60" height="40" fill="#0000ff"/><g id="l1a2b3c4d" fub:layer="Uno"><use id="ob2b2b2b2" href="#oa1a1a1a1" x="100" y="50">{titoli}</use></g>"##
            ),
        );
        let ds = motore();
        let mut d = apri(&ds, &svg);
        let ids = json!({"ids": [common::nodo(&mut d, "l1a2b3c4d")]});
        let esito = comando(&mut d, "layer.duplicate", &[], ids);
        let dopo = applica(&svg, &un_passo(&esito)).unwrap();
        let copia = dopo
            .split("fub:layer=\"Uno copia\"")
            .nth(1)
            .expect("la copia");
        assert!(copia.contains("<path "), "{copia}");
        assert!(!copia.contains("ob2b2b2b2"), "{copia}");
        assert_eq!(
            copia.matches("<title>").count(),
            attesi.matches("<title>").count(),
            "{copia}"
        );
        assert!(copia.contains(attesi), "{copia}");
    }
}

/// Il tag di apertura della copia dell'unica forma del foglio.
fn copia_della_forma(forma: &str, scelto: &str) -> String {
    let dopo = duplica(&foglio(SCALATO, forma), &[scelto]);
    let fuori = dopo
        .split('<')
        .filter(|t| t.contains("#aa0000") && !t.contains("oa1a1a1a1"))
        .map(str::to_string)
        .collect::<Vec<_>>();
    assert_eq!(fuori.len(), 1, "{dopo}");
    fuori[0].clone()
}

/// Una forma da chiudere, il suo tag e gli attributi attesi nella copia.
type Caso = (
    &'static str,
    &'static str,
    &'static [(&'static str, &'static str)],
);

#[test]
fn la_copia_di_una_forma_semplice_resta_quella_forma() {
    let casi: [Caso; 4] = [
        (
            r#"<rect x="20" y="30" width="60" height="40""#,
            "rect ",
            &[("x", "30"), ("y", "50"), ("width", "60"), ("height", "40")],
        ),
        (
            r#"<rect x="20" y="30" width="60" height="40" rx="8""#,
            "rect ",
            &[("x", "30"), ("width", "60"), ("rx", "8"), ("ry", "8")],
        ),
        (
            r#"<circle cx="50" cy="60" r="20""#,
            "circle ",
            &[("cx", "60"), ("cy", "80"), ("r", "20")],
        ),
        (
            r#"<ellipse cx="50" cy="60" rx="20" ry="10""#,
            "ellipse ",
            &[("cx", "60"), ("cy", "80"), ("rx", "20"), ("ry", "10")],
        ),
    ];
    for (forma, tag, attesi) in casi {
        let aspetto = r##"id="oa1a1a1a1" fill="#aa0000" stroke="#000000" stroke-width="3""##;
        let copia = copia_della_forma(&format!("{forma} {aspetto}/>"), "oa1a1a1a1");
        assert!(copia.starts_with(tag), "{copia}");
        for (nome, valore) in attesi {
            assert_eq!(attributo(&copia, nome), Some(*valore), "{copia}");
        }
        assert_eq!(attributo(&copia, "transform"), None, "{copia}");
        assert_eq!(attributo(&copia, "stroke-width"), Some("3"), "{copia}");

        // Ruotata, ha le misure dell'originale e la sua `transform`.
        let girata = format!(r#"{forma} {aspetto} transform="rotate(30)"/>"#);
        let copia = copia_della_forma(&girata, "oa1a1a1a1");
        assert!(copia.starts_with(tag), "{copia}");
        assert!(attributo(&copia, "transform").is_some(), "{copia}");
        assert_eq!(attributo(&copia, "stroke-width"), Some("3"), "{copia}");

        // Dentro un gruppo in scala.
        let dentro = format!(r#"<g id="g1a2b3c4d" transform="scale(2)">{forma} {aspetto}/></g>"#);
        let copia = copia_della_forma(&dentro, "oa1a1a1a1");
        assert!(copia.starts_with(tag), "{copia}");
        assert_eq!(attributo(&copia, "stroke-width"), Some("3"), "{copia}");
        assert_eq!(attributo(&copia, "transform"), None, "{copia}");
    }
}

#[test]
fn la_copia_di_un_rettangolo_inclinato_e_un_tracciato() {
    let forma = r##"<rect x="20" y="30" width="60" height="40" id="oa1a1a1a1" fill="#aa0000" transform="skewX(20)"/>"##;
    let copia = copia_della_forma(forma, "oa1a1a1a1");
    assert!(copia.starts_with("path "), "{copia}");
}
