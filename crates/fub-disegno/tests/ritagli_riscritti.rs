//! Un gruppo riscritto intero con la sua ricetta (`src/differenza_riscrittura.rs`)
//! resta lo stesso gruppo per il resto del file: lui e i suoi pezzi tengono
//! id, titolo e descrizione, e chi li nomina (i capi di un connettore, un
//! `<use>`) punta ancora all'oggetto giusto.

#![cfg(feature = "completo")]

use crate::common::applica::applica;
use crate::ritagli::{apri, comando, motore, un_passo};
use serde_json::{json, Value};

const RITAGLIO: &str = r##"<defs id="fub-defs"><clipPath id="r1c1c1c1c" fub:role="private" clipPathUnits="userSpaceOnUse"><path id="r2c2c2c2c" d="M20 20 L320 20 L320 120 L20 120 Z"/></clipPath></defs>"##;
const PEZZI: &str = r##"<rect id="oa1a1a1a1" x="20" y="20" width="40" height="30" fill="#ff0000"><title>Rosso &amp; tondo</title><desc>Il primo</desc></rect><rect id="ob2b2b2b2" x="200" y="20" width="40" height="30" fill="#00ff00"/>"##;
const DENTRO: &str = r##"<path id="oc3c3c3c3" fub:shape="connector" fub:geom="straight 60 35 200 35" fub:from="oa1a1a1a1 right" fub:to="ob2b2b2b2 left" d="M60 35 L200 35" fill="none" stroke="#000000" stroke-width="2"/>"##;
const FUORI: &str = r##"<path id="od4d4d4d4" fub:shape="connector" fub:geom="straight 60 35 330 200" fub:from="oa1a1a1a1 right" fub:to="g1a2b3c4d left" d="M60 35 L330 200" fill="none" stroke="#000000" stroke-width="2"/>"##;
const ISTANZA: &str = r##"<use id="ou1u1u1u1" href="#oa1a1a1a1" x="5" y="90"/>"##;

fn foglio(dentro: &str) -> String {
    format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" viewBox="0 0 400 300" width="400" height="300"><rect id="fub-paper" fub:role="paper" x="0" y="0" width="400" height="300" fill="#ffffff"/>{RITAGLIO}{dentro}</svg>"##
    )
}

fn gruppo(id: &str, dentro: &str) -> String {
    format!(r##"<g id="{id}" clip-path="url(#r1c1c1c1c)"><title>Mio</title>{dentro}</g>"##)
}

/// I disegni: i pezzi soli, con un connettore dentro, in un gruppo annidato,
/// un'istanza che ripete un pezzo, un id qualunque.
fn disegni() -> Vec<(&'static str, String)> {
    let g = |dentro: String| gruppo("g1a2b3c4d", &dentro);
    let annidato = format!(
        r##"<g id="g9a2b3c4d" opacity="0.5"><title>Dentro</title>{PEZZI}{DENTRO}</g><circle id="Cerchio-1" cx="100" cy="90" r="9" fill="#0000ff"/>"##
    );
    let stati = r##"<rect id="oa1a1a1a1" x="20" y="20" width="40" height="30" fill="#ff0000" fub:locked="true"><title>Fermo</title></rect><g id="Fermi" fub:locked="true"><desc>Tutti</desc><circle id="Cerchio-1" cx="100" cy="90" r="9" fill="#0000ff"/></g><rect id="ob2b2b2b2" x="200" y="20" width="40" height="30" fill="#00ff00" display="none"/>"##;
    let testo = r##"<text id="Scritta" x="30" y="60" font-family="sans-serif" font-size="20" fill="#ff0000"><title>Parole</title><tspan x="30" dy="0">Ciao</tspan></text>"##;
    let doppio = format!(
        r##"<g id="Interno" clip-path="url(#r7c7c7c7c)"><title>Interno</title>{PEZZI}</g>"##
    );
    let altro = r##"<clipPath id="r7c7c7c7c" fub:role="private" clipPathUnits="userSpaceOnUse"><path id="r8c8c8c8c" d="M20 20 L300 20 L300 110 L20 110 Z"/></clipPath></defs>"##;
    let piano = |dentro: &str| {
        foglio(&(g(dentro.into()).replace(r##" clip-path="url(#r1c1c1c1c)""##, "") + FUORI))
    };
    vec![
        ("stati", foglio(&(g(stati.into()) + FUORI))),
        ("testo", foglio(&(g(format!("{testo}{PEZZI}")) + FUORI))),
        (
            "doppio",
            foglio(&(g(doppio) + FUORI)).replace("</defs>", altro),
        ),
        ("piano", piano(&annidato)),
        ("piano, stati", piano(stati)),
        ("piano, testo", piano(&format!("{testo}{PEZZI}"))),
        ("pezzi", foglio(&(g(PEZZI.into()) + FUORI))),
        (
            "connettore",
            foglio(&(g(format!("{PEZZI}{DENTRO}")) + FUORI)),
        ),
        ("annidato", foglio(&(g(annidato) + FUORI))),
        ("istanza", foglio(&(g(PEZZI.into()) + FUORI + ISTANZA))),
        (
            "id nuovi",
            foglio(&gruppo("og1g1g1g1", PEZZI)).replace("g1a2b3c4d", "og1g1g1g1"),
        ),
        (
            "nel livello",
            foglio(&format!(
                r##"<g id="l1a2b3c4d" fub:layer="L">{}{FUORI}</g>"##,
                g(PEZZI.into())
            )),
        ),
    ]
}

/// I comandi che riscrivono: sulla forma che ritaglia, e uno sul gruppo.
fn comandi(gruppo: &str) -> Vec<(&'static str, String, Value)> {
    let forma = || "r2c2c2c2c".to_string();
    vec![
        ("object.setProps", forma(), json!({"opacity": 50})),
        ("object.setProps", forma(), json!({"name": "Forma"})),
        ("object.setProps", forma(), json!({"blend": "Multiply"})),
        ("object.setProps", forma(), json!({"data": {"a": "b"}})),
        ("object.hide", forma(), json!(null)),
        ("object.lock", forma(), json!(null)),
        ("paint.setFill", forma(), json!({"color": "#ff0000"})),
        ("paint.setStroke", forma(), json!({"color": "#ff0000"})),
        (
            "effect.apply",
            gruppo.to_string(),
            json!({"effect": "stylize.dropShadow"}),
        ),
    ]
}

/// Un elemento del testo, anche uno estraneo al formato: il percorso, il tag,
/// l'id e i suoi byte.
struct Elemento {
    path: Vec<usize>,
    tag: String,
    id: Option<String>,
    da: usize,
    a: usize,
}

fn elementi(testo: &str) -> Vec<Elemento> {
    let mut fuori: Vec<Elemento> = Vec::new();
    let mut aperti: Vec<(usize, usize)> = Vec::new();
    for (da, _) in testo.match_indices('<') {
        let a = da + testo[da..].find('>').unwrap() + 1;
        let tag = &testo[da..a];
        if tag.starts_with("</") {
            fuori[aperti.pop().unwrap().0].a = a;
            continue;
        }
        let path = aperti.last_mut().map_or(vec![], |(padre, n)| {
            *n += 1;
            let sopra = fuori[*padre].path.iter().copied();
            sopra.chain([*n - 1]).collect()
        });
        if !tag.ends_with("/>") {
            aperti.push((fuori.len(), 0));
        }
        let id = tag
            .split_once(" id=\"")
            .and_then(|(_, r)| r.split_once('"'));
        fuori.push(Elemento {
            path,
            tag: tag[1..].split([' ', '>', '/']).next().unwrap().to_string(),
            id: id.map(|(id, _)| id.to_string()),
            da,
            a,
        });
    }
    fuori
}

fn uno<'a>(e: &'a [Elemento], id: &str) -> Option<&'a Elemento> {
    let trovati: Vec<_> = e.iter().filter(|e| e.id.as_deref() == Some(id)).collect();
    assert!(trovati.len() < 2, "{id} è di più oggetti");
    trovati.first().copied()
}

/// L'elemento `id` di `testo`, com'è scritto.
pub fn scritto<'a>(testo: &'a str, id: &str) -> &'a str {
    let tutti = elementi(testo);
    let e = uno(&tutti, id).unwrap_or_else(|| panic!("manca {id}: {testo}"));
    &testo[e.da..e.a]
}

/// L'id del gruppo più vicino che contiene `e`, fra quelli del disegno.
fn genitore<'a>(tutti: &'a [Elemento], e: &Elemento, noti: &[&str]) -> Option<&'a str> {
    let mut sopra: Vec<&Elemento> = tutti
        .iter()
        .filter(|p| p.path.len() < e.path.len() && e.path.starts_with(&p.path))
        .collect();
    sopra.sort_by_key(|p| std::cmp::Reverse(p.path.len()));
    sopra
        .into_iter()
        .filter_map(|p| p.id.as_deref())
        .find(|id| noti.contains(id))
}

/// Ogni nome dato in `testo` (`fub:from`, `fub:to`, `href`, `url`).
fn nominati(testo: &str) -> Vec<String> {
    let mut fuori = Vec::new();
    for (segno, fine) in [
        ("fub:from=\"", ' '),
        ("fub:to=\"", ' '),
        ("href=\"#", '"'),
        ("url(#", ')'),
    ] {
        let resti = testo.split(segno).skip(1);
        fuori.extend(resti.filter_map(|r| r.split(fine).next().map(str::to_string)));
    }
    fuori
}

fn titolo(testo: &str, e: &Elemento, tag: &str) -> Option<String> {
    let dentro = &testo[e.da..e.a];
    let resto = &dentro[dentro.find('>')? + 1..];
    // I titoli sono i primi figli.
    let mut resto = resto.trim_start();
    while resto.starts_with("<title>") || resto.starts_with("<desc>") {
        let fine = resto.find("</")?;
        let inizio = resto.find('>')? + 1;
        if resto.starts_with(&format!("<{tag}>")) {
            return Some(resto[inizio..fine].to_string());
        }
        resto = resto[fine..].split_once('>')?.1.trim_start();
    }
    None
}

/// Gli oggetti di `prima` sono ancora in `dopo`, con lo stesso id, sotto lo
/// stesso gruppo e con gli stessi titoli, e ogni nome trova il suo oggetto.
fn gli_stessi(caso: &str, prima: &str, dopo: &str) {
    let (p, d) = (elementi(prima), elementi(dopo));
    let noti: Vec<&str> = p
        .iter()
        .filter(|e| !e.tag.starts_with("clip") && !e.path.is_empty())
        .filter_map(|e| e.id.as_deref())
        .filter(|id| !id.starts_with('r') && !id.starts_with("fub-"))
        .collect();
    for id in &noti {
        let vecchio = uno(&p, id).unwrap();
        let nuovo = uno(&d, id).unwrap_or_else(|| panic!("{caso}: manca {id}: {dopo}"));
        assert_eq!(
            genitore(&p, vecchio, &noti),
            genitore(&d, nuovo, &noti),
            "{caso}: {id} cambia gruppo: {dopo}"
        );
        for tag in ["title", "desc"] {
            // Un testo diventato contorni tiene il suo titolo, e dice le parole nella descrizione.
            let a_contorni = vecchio.tag == "text" && nuovo.tag != "text" && tag == "desc";
            let parole = a_contorni.then(|| "Ciao".to_string());
            assert_eq!(
                titolo(prima, vecchio, tag).or(parole),
                titolo(dopo, nuovo, tag),
                "{caso}: {tag} di {id}: {dopo}"
            );
        }
        let colore = |t: &str, e: &Elemento| {
            let dentro = &t[e.da..e.a];
            ["#ff0000", "#00ff00", "#0000ff"].map(|c| dentro.contains(c))
        };
        if vecchio.tag == "rect" || vecchio.tag == "circle" {
            assert_eq!(
                colore(prima, vecchio),
                colore(dopo, nuovo),
                "{caso}: {id} è un altro oggetto: {dopo}"
            );
        }
    }
    for nome in nominati(dopo) {
        assert!(
            dopo.contains(&format!(" id=\"{nome}\"")),
            "{caso}: {nome} non c'è: {dopo}"
        );
    }
    for capo in ["fub:from=\"", "fub:to=\""] {
        let di = |t: &str| {
            let mut v: Vec<String> = t
                .split(capo)
                .skip(1)
                .filter_map(|r| Some(r.split('"').next()?.to_string()))
                .collect();
            v.sort();
            v
        };
        assert_eq!(di(prima), di(dopo), "{caso}: {dopo}");
    }
}

#[test]
fn un_gruppo_riscritto_e_i_suoi_pezzi_restano_gli_stessi() {
    let ds = motore();
    for (nome, svg) in disegni() {
        let g = if svg.contains("g1a2b3c4d") {
            "g1a2b3c4d"
        } else {
            "og1g1g1g1"
        };
        let ritaglia = svg.contains(" clip-path=");
        for (id, scelto, valore) in comandi(g) {
            if scelto != g && !ritaglia {
                continue;
            }
            let caso = format!("{nome}, {id} {valore}");
            let mut d = apri(&ds, &svg);
            let ops = un_passo(&comando(&mut d, id, &[&scelto], valore));
            let dopo = applica(&svg, &ops).unwrap_or_else(|e| panic!("{caso}: {e}: {ops}"));
            gli_stessi(&caso, &svg, &dopo);
            assert!(dopo.contains("<metadata"), "{caso}: {dopo}");

            // La ricetta vale ancora: una seconda riscrittura la rilegge, e
            // tiene gli stessi oggetti.
            let mut d = apri(&ds, &dopo);
            let ops = un_passo(&comando(
                &mut d,
                "effect.apply",
                &[g],
                json!({"effect": "blur.gaussian"}),
            ));
            let ancora = applica(&dopo, &ops).unwrap_or_else(|e| panic!("{caso}: {e}: {ops}"));
            gli_stessi(&format!("{caso}, due volte"), &svg, &ancora);
        }
    }
}

/// Un gruppo che usa un simbolo di un altro programma si riscrive più volte:
/// la ricetta appena scritta vale, anche quando nel file nessun altro
/// `<use>` mostra più quel simbolo, e l'opacità è una sola.
#[test]
fn la_ricetta_con_un_simbolo_d_altri_vale_alla_riapertura() {
    let simbolo = r##"<symbol id="Segno" viewBox="0 0 40 30" overflow="visible"><rect x="0" y="0" width="40" height="30" fill="#0000ff"/></symbol></defs>"##;
    let usa = r##"<use id="Us" href="#Segno" x="80" y="40" width="40" height="30"/>"##;
    let ds = motore();
    for (caso, altrove, livello) in [
        ("solo", "", false),
        ("altrove", usa, false),
        ("nel livello", "", true),
        ("di Fub", "", false),
    ] {
        let g = gruppo("g1a2b3c4d", &format!("{PEZZI}{usa}"));
        let dentro = if livello {
            format!(r##"<g id="l1a2b3c4d" fub:layer="L">{g}</g>"##)
        } else {
            g + &altrove.replace("Us", "Altro")
        };
        let mut testo = foglio(&dentro).replace("</defs>", simbolo);
        if caso == "di Fub" {
            testo = testo.replace("<symbol ", "<symbol fub:symbol=\"Uno\" ");
        }
        for opaco in [30, 60, 40] {
            let mut d = apri(&ds, &testo);
            let valore = json!({ "opacity": opaco });
            let ops = un_passo(&comando(&mut d, "object.setProps", &["g1a2b3c4d"], valore));
            testo = applica(&testo, &ops).unwrap_or_else(|e| panic!("{caso}: {e}: {ops}"));
            let opacita: Vec<&str> = testo
                .split(" opacity=\"")
                .skip(1)
                .filter_map(|r| r.split('"').next())
                .collect();
            assert_eq!(opacita, [format!("0.{}", opaco / 10)], "{caso}: {testo}");
            for id in ["oa1a1a1a1", "ob2b2b2b2", "Segno"] {
                assert_eq!(
                    testo.matches(&format!(" id=\"{id}\"")).count(),
                    1,
                    "{caso}: {testo}"
                );
            }
        }
    }
}

/// Un pezzo che per la scena è un estraneo (un `<use>` con le sue misure, un
/// `data-*`, una classe, un commento, un `<tspan>` con un id) tiene id e
/// titoli, e il connettore che lo tocca da fuori resta attaccato.
#[test]
fn un_pezzo_che_la_scena_non_legge_resta_lo_stesso() {
    let simbolo = r##"<symbol id="Segno" viewBox="0 0 40 30" overflow="visible"><rect x="0" y="0" width="40" height="30" fill="#0000ff"/></symbol></defs>"##;
    let rect = r##"x="80" y="40" width="40" height="30" fill="#ff0000""##;
    let ds = motore();
    for (caso, id, pezzo, resta) in [
        ("istanza", "ou1u1u1u1", r##"<use id="ou1u1u1u1" href="#Segno" x="80" y="40" width="40" height="30"><title>Mio</title></use>"##.to_string(), "<use"),
        ("istanza con un nome", "Us", r##"<use id="Us" href="#Segno" x="80" y="40" width="40" height="30"><title>Mio</title></use>"##.into(), "<use"),
        ("dato e classe", "od5d5d5d5", format!(r#"<rect id="od5d5d5d5" {rect} class="c" data-a="b"><title>Mio</title></rect>"#), " data-a=\"b\""),
        ("gruppo", "Interno", format!(r#"<g id="Interno" data-a="b"><title>Mio</title><!-- nota --><rect id="od5d5d5d5" {rect}/></g>"#), " data-a=\"b\""),
        ("nascosto", "od5d5d5d5", format!(r#"<rect id="od5d5d5d5" {rect} data-a="b" display="none"><title>Mio</title></rect>"#), " display=\"none\""),
        ("scritta", "Scritta", r##"<text id="Scritta" x="30" y="60" font-family="sans-serif" font-size="20" fill="#ff0000"><title>Mio</title><tspan id="t1" x="30" dy="0">Ciao</tspan></text>"##.into(), "<title>Mio</title>"),
    ] {
        let fuori = FUORI.replace("oa1a1a1a1", id);
        let g = gruppo("g1a2b3c4d", &format!("{PEZZI}{pezzo}"));
        let svg = foglio(&(g + &fuori)).replace("</defs>", simbolo);
        let mut testo = svg.clone();
        for opaco in [50, 30] {
            let mut d = apri(&ds, &testo);
            let valore = json!({ "opacity": opaco });
            let ops = un_passo(&comando(&mut d, "object.setProps", &["g1a2b3c4d"], valore));
            testo = applica(&testo, &ops).unwrap_or_else(|e| panic!("{caso}: {e}: {ops}"));
            let dopo = elementi(&testo);
            let suo = uno(&dopo, id).unwrap_or_else(|| panic!("{caso}, {opaco}: manca {id}: {testo}"));
            assert_eq!(titolo(&testo, suo, "title").as_deref(), Some("Mio"), "{caso}, {opaco}: {testo}");
            assert!(testo[suo.da..suo.a].contains(resta), "{caso}, {opaco}: {testo}");
            assert!(testo.contains(&format!(" fub:from=\"{id} right\"")), "{caso}, {opaco}: {testo}");
        }
    }
}

/// Due `<use>` dello stesso gruppo danno al motore più oggetti con un nome
/// solo: nessuno ruba l'id, che resta uno.
#[test]
fn un_id_che_piu_oggetti_ripetono_resta_uno_solo() {
    let ds = motore();
    let altro = r##"<g id="Stampo" data-a="b"><rect id="Dentro" x="80" y="40" width="40" height="30" fill="#0000ff"/></g>"##;
    let g = gruppo(
        "g1a2b3c4d",
        &format!(r##"{PEZZI}<use id="Us" href="#Stampo" x="9"/>"##),
    );
    let svg = foglio(&(altro.to_string() + &g));
    let mut d = apri(&ds, &svg);
    let ops = un_passo(&comando(
        &mut d,
        "object.setProps",
        &["g1a2b3c4d"],
        json!({"opacity": 50}),
    ));
    let dopo = applica(&svg, &ops).unwrap();
    for id in ["Stampo", "Dentro"] {
        assert_eq!(dopo.matches(&format!(" id=\"{id}\"")).count(), 1, "{dopo}");
    }
}

/// Le misure di una forma coi parametri (`fub:geom`) vanno dove va la forma:
/// lasciate a prima, il ritocco dopo la ridisegnerebbe altrove.
#[test]
fn le_misure_di_una_forma_vanno_con_lei() {
    let ds = motore();
    let forme = r##"<path id="oe5e5e5e5" fub:shape="arrow" fub:geom="80 80 140 80" d="M80 80 L140 80 M130 74 L140 80 L130 86" fill="none" stroke="#0000ff" stroke-width="2"/><path id="of6f6f6f6" fub:shape="connector" fub:geom="curved 60 35 100 35 160 60 200 60" d="M60 35 C100 35 160 60 200 60" fill="none" stroke="#000000"/>"##;
    for (matrice, freccia, curva) in [
        (
            "translate(10 5)",
            "90 85 150 85",
            "curved 70 40 110 40 170 65 210 65",
        ),
        (
            "scale(0.5)",
            "40 40 70 40",
            "curved 30 17.5 50 17.5 80 30 100 30",
        ),
    ] {
        let gruppo = gruppo("g1a2b3c4d", &format!("{PEZZI}{forme}")).replacen(
            "<g ",
            &format!("<g transform=\"{matrice}\" "),
            1,
        );
        let mut testo = foglio(&gruppo);
        // Due volte: la seconda parte da ciò che ha scritto la prima.
        for v in [json!({"opacity": 50}), json!({"opacity": 30})] {
            let mut d = apri(&ds, &testo);
            let ops = un_passo(&comando(&mut d, "object.setProps", &["g1a2b3c4d"], v));
            testo = applica(&testo, &ops).unwrap();
            for (id, geom) in [("oe5e5e5e5", freccia), ("of6f6f6f6", curva)] {
                let e = elementi(&testo);
                let s = uno(&e, id).unwrap();
                let scritto = &testo[s.da..s.a];
                assert!(
                    scritto.contains(&format!("fub:geom=\"{geom}\"")),
                    "{matrice}: {scritto}"
                );
            }
        }
    }
}
