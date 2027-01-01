//! Un comando o uno strumento che consuma gli oggetti scelti non fa sparire
//! l'indirizzo di un collegamento (`src/collegamenti.rs`): se non lo può
//! tenere, non parte e il file resta com'è.
#![cfg(feature = "completo")]

use crate::common;
use fub_abi::{DrawingCommandRequest, DrawingGesture, DrawingOutcome, DrawingRefusal};
use fub_disegno::famiglie::Filtro;
use fub_disegno::motore::{Disegni, Disegno};
use serde_json::{json, Value};
use std::sync::Arc;

const FORMA: &str = "oa1a1a1a1";
const DENTRO: &str = "ob1b1b1b1";
const LINK: &str = "oc2c2c2c2";
const ALTRO_LINK: &str = "od2d2d2d2";
const DENTRO_ALTRO: &str = "oe1e1e1e1";
const GRUPPO: &str = "g1a2b3c4d";

fn motore() -> Arc<Disegni> {
    let ds = common::disegni();
    ds.filtra(Filtro::Tutte);
    ds
}

fn foglio(corpo: &str) -> String {
    format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" viewBox="0 0 400 300" width="400" height="300">
  <rect id="fub-paper" fub:role="paper" x="0" y="0" width="400" height="300" fill="#ffffff"/>
  <g id="l1a2b3c4d" fub:layer="Livello 1">
{corpo}
  </g>
</svg>
"##
    )
}

/// Un quadrato largo 40 da `x`, fra y 20 e 60.
fn quadrato(id: &str, x: i32) -> String {
    format!(
        r##"    <path id="{id}" d="M{x} 20 L{d} 20 L{d} 60 L{x} 60 Z" fill="#ff0000" stroke="#000000"/>"##,
        d = x + 40
    )
}

fn collegamento(id: &str, href: &str, dentro: &str) -> String {
    format!("    <a id=\"{id}\" href=\"{href}\">\n{dentro}\n    </a>")
}

/// Il nome della scena, il disegno e gli oggetti scelti.
type Scena = (&'static str, String, Vec<&'static str>);

fn link() -> String {
    collegamento(LINK, "una.md", &quadrato(DENTRO, 40))
}

fn forma_e_link() -> Scena {
    let corpo = format!("{}\n{}", quadrato(FORMA, 20), link());
    (
        "una forma e un collegamento",
        foglio(&corpo),
        vec![FORMA, LINK],
    )
}

/// Il collegamento sotto la forma: chi fonde un suo pezzo con la forma mette
/// il risultato al posto di quella, fuori dal collegamento.
fn pezzo_sotto() -> String {
    foglio(&format!("{}\n{}", link(), quadrato(FORMA, 20)))
}

fn link_da_solo() -> Scena {
    ("un collegamento da solo", foglio(&link()), vec![LINK])
}

/// Il collegamento chiuso in un gruppo, scelto da solo.
fn gruppo_da_solo() -> Scena {
    let corpo = format!(
        "    <g id=\"{GRUPPO}\">\n{}\n{}\n    </g>",
        link(),
        quadrato(DENTRO_ALTRO, 50)
    );
    (
        "un gruppo con un collegamento",
        foglio(&corpo),
        vec![GRUPPO],
    )
}

fn due_link(nome: &'static str, secondo: &str) -> Scena {
    let altro = collegamento(ALTRO_LINK, secondo, &quadrato(DENTRO_ALTRO, 50));
    let corpo = format!("{}\n{altro}", link());
    (nome, foglio(&corpo), vec![LINK, ALTRO_LINK])
}

/// Le scene con almeno due oggetti scelti, di cui uno è o ha un collegamento.
fn scene() -> Vec<Scena> {
    let (_, gruppo, _) = gruppo_da_solo();
    let con_forma = gruppo.replace(
        &format!("    <g id=\"{GRUPPO}\">"),
        &format!("{}\n    <g id=\"{GRUPPO}\">", quadrato(FORMA, 20)),
    );
    let (_, testo, _) = forma_e_link();
    // Un terzo collegamento allo stesso documento, che nessuno tocca: il suo
    // indirizzo non vale per quello consumato.
    let terzo = collegamento(ALTRO_LINK, "una.md", &quadrato(DENTRO_ALTRO, 200));
    let con_terzo = testo.replace("  </g>\n</svg>", &format!("{terzo}\n  </g>\n</svg>"));
    vec![
        forma_e_link(),
        ("una forma e un gruppo", con_forma, vec![FORMA, GRUPPO]),
        due_link("due collegamenti uguali", "una.md"),
        due_link("due collegamenti diversi", "due.md"),
        (
            "un pezzo del collegamento",
            pezzo_sotto(),
            vec![FORMA, DENTRO],
        ),
        ("un altro uguale altrove", con_terzo, vec![FORMA, LINK]),
    ]
}

/// I comandi che consumano due oggetti o più.
const FONDONO: [&str; 13] = [
    "object.pathfinder.unite",
    "object.pathfinder.minusFront",
    "object.pathfinder.intersect",
    "object.pathfinder.exclude",
    "object.pathfinder.divide",
    "object.pathfinder.trim",
    "object.pathfinder.merge",
    "object.pathfinder.crop",
    "object.pathfinder.outline",
    "object.pathfinder.minusBack",
    "object.compoundPath.make",
    "object.compoundShape.make",
    "livePaint.make",
];

/// Quelli che consumano anche un oggetto solo.
const ANCHE_UNO: [&str; 3] = [
    "object.compoundPath.make",
    "livePaint.make",
    "artboard.convertToArtboards",
];

fn apri(ds: &Arc<Disegni>, testo: &str) -> Disegno {
    let (d, aperto) = Disegno::apri_con(ds, testo).expect("il disegno si apre");
    assert!(aperto.losses.is_empty(), "{:?}", aperto.losses);
    d
}

fn esegui(
    d: &mut Disegno,
    id: &str,
    scelti: &[&str],
    value: Value,
    preview: bool,
) -> DrawingOutcome {
    d.comando(DrawingCommandRequest {
        revision: d.revisione(),
        id: format!("disegno.{id}"),
        selection: scelti.iter().map(|s| s.to_string()).collect(),
        value,
        preview,
    })
    .expect("il comando gira")
}

fn trascina(
    d: &mut Disegno,
    strumento: &str,
    scelti: &[&str],
    punti: &[(f64, f64)],
) -> DrawingOutcome {
    let eventi: Vec<Value> = punti
        .iter()
        .enumerate()
        .map(|(i, (x, y))| {
            let kind = match i {
                0 => "down",
                _ if i + 1 == punti.len() => "up",
                _ => "move",
            };
            json!({ "kind": kind, "x": x, "y": y, "pressure": 0.5, "shift": false, "alt": false, "cmd": false })
        })
        .collect();
    let gesto: DrawingGesture = serde_json::from_value(json!({
        "phase": "commit",
        "tool": { "engine": { "id": strumento } },
        "layer": null,
        "selection": scelti,
        "zoom": 1,
        "snap": { "grid": null, "free": false },
        "style": { "stroke": "#000000", "width": 2, "fill": "#ff0000" },
        "events": eventi,
        "inputs": [],
    }))
    .expect("il gesto si legge");
    d.gesto(gesto).expect("il gesto")
}

/// Il file dopo l'esito; quello di prima se il comando non scrive niente.
fn scritto(testo: &str, esito: &DrawingOutcome) -> String {
    match &esito.ops {
        Some(_) => common::applica::applica(testo, &common::ops_di(esito)).expect("si applica"),
        None => testo.to_string(),
    }
}

#[track_caller]
fn rifiutato(esito: &DrawingOutcome, che: &str) {
    assert_eq!(
        (esito.refused, esito.ops.is_some(), esito.preview.is_some()),
        (Some(DrawingRefusal::Unsupported), false, false),
        "{che}: {esito:?}"
    );
}

#[test]
fn chi_fonde_gli_oggetti_scelti_non_consuma_un_collegamento() {
    let ds = motore();
    for (nome, testo, scelti) in scene() {
        for id in FONDONO {
            for preview in [true, false] {
                let mut d = apri(&ds, &testo);
                let esito = esegui(&mut d, id, &scelti, json!({}), preview);
                rifiutato(&esito, &format!("{id}, {nome}"));
            }
        }
    }
}

#[test]
fn nemmeno_da_solo_o_dentro_un_gruppo() {
    let ds = motore();
    for (nome, testo, scelti) in [link_da_solo(), gruppo_da_solo()] {
        for id in ANCHE_UNO {
            let mut d = apri(&ds, &testo);
            let esito = esegui(&mut d, id, &scelti, json!({}), false);
            rifiutato(&esito, &format!("{id}, {nome}"));
        }
    }
}

#[test]
fn sostituisci_e_dividi_in_griglia_non_tolgono_il_collegamento() {
    let ds = motore();
    // Sostituisci mette una copia dell'oggetto più in alto al posto degli
    // altri, e qui toglierebbe il collegamento.
    let testo = pezzo_sotto();
    let casi = [
        ("addon.arrange.replace", [LINK, FORMA]),
        ("object.path.splitIntoGrid", [FORMA, DENTRO]),
    ];
    for (id, scelti) in casi {
        let mut d = apri(&ds, &testo);
        rifiutato(&esegui(&mut d, id, &scelti, json!({}), false), id);
    }
}

#[test]
fn gli_strumenti_seguono_la_stessa_regola() {
    let ds = motore();
    for (nome, testo, scelti) in scene().into_iter().take(4) {
        for (strumento, punti) in [
            ("shapeBuilder", [(25.0, 40.0), (50.0, 40.0), (75.0, 41.0)]),
            (
                "livePaintBucket",
                [(70.0, 40.0), (70.0, 40.0), (70.0, 40.0)],
            ),
        ] {
            let mut d = apri(&ds, &testo);
            let esito = trascina(&mut d, strumento, &scelti, &punti);
            rifiutato(&esito, &format!("{strumento}, {nome}"));
        }
    }
    // Unisci attacca la linea del collegamento a quella accanto.
    let linea = |id: &str, da: i32| {
        format!(
            r##"    <path id="{id}" d="M{da} 20 L{} 20" fill="none" stroke="#000000"/>"##,
            da + 40
        )
    };
    let corpo = format!(
        "{}\n{}",
        linea(FORMA, 20),
        collegamento(LINK, "una.md", &linea(DENTRO, 65))
    );
    let mut d = apri(&ds, &foglio(&corpo));
    let esito = trascina(
        &mut d,
        "join",
        &[],
        &[(50.0, 20.0), (62.0, 21.0), (75.0, 20.0)],
    );
    rifiutato(&esito, "join");
}

#[test]
fn dopo_un_rifiuto_il_disegno_e_quello_di_prima() {
    let ds = motore();
    let (_, testo, scelti) = forma_e_link();
    let mut d = apri(&ds, &testo);
    let revisione = d.revisione();
    rifiutato(
        &esegui(&mut d, "object.pathfinder.unite", &scelti, json!({}), false),
        "Unione",
    );
    assert_eq!(d.revisione(), revisione);
    // Un comando dopo lavora sugli oggetti di prima, come se niente fosse.
    let sposta = json!({ "dx": 10, "dy": 0 });
    let dopo = esegui(&mut d, "object.move", &scelti, sposta.clone(), false);
    let mut nuovo = apri(&ds, &testo);
    let atteso = esegui(&mut nuovo, "object.move", &scelti, sposta, false);
    assert!(dopo.ops.is_some(), "{dopo:?}");
    assert_eq!(dopo.ops, atteso.ops);
}

#[test]
fn due_pezzi_dello_stesso_collegamento_si_fondono_li_dentro() {
    let ds = motore();
    let dentro = format!("{}\n{}", quadrato(DENTRO, 40), quadrato(DENTRO_ALTRO, 50));
    let testo = foglio(&collegamento(LINK, "una.md", &dentro));
    for id in FONDONO {
        let mut d = apri(&ds, &testo);
        let esito = esegui(&mut d, id, &[DENTRO, DENTRO_ALTRO], json!({}), false);
        assert_eq!(esito.refused, None, "{id}");
        let poi = scritto(&testo, &esito);
        let (prima, resto) = poi.split_once("href=\"una.md\"").expect(id);
        assert!(
            prima.ends_with(&format!("<a id=\"{LINK}\" ")),
            "{id}: {poi}"
        );
        let (nel_link, _) = resto.split_once("</a>").expect(id);
        assert!(
            nel_link.contains("<path") || nel_link.contains("<g"),
            "{id}: {poi}"
        );
    }
}

#[test]
fn il_risultato_che_va_nel_collegamento_lo_tiene() {
    // Il pezzo del collegamento sta sopra la forma: il risultato prende il suo
    // posto, dentro il collegamento.
    let ds = motore();
    let (_, testo, _) = forma_e_link();
    for id in ["object.pathfinder.unite", "object.path.splitIntoGrid"] {
        let mut d = apri(&ds, &testo);
        let esito = esegui(&mut d, id, &[FORMA, DENTRO], json!({}), false);
        assert_eq!(esito.refused, None, "{id}");
        let poi = scritto(&testo, &esito);
        let (_, resto) = poi.split_once("href=\"una.md\"").expect(id);
        let (nel_link, _) = resto.split_once("</a>").expect(id);
        assert!(
            nel_link.contains("<path") || nel_link.contains("<rect"),
            "{id}: {poi}"
        );
    }
}

#[test]
fn chi_tiene_il_collegamento_resta_com_era() {
    let ds = motore();
    let (_, testo, scelti) = forma_e_link();
    for (id, value) in [
        ("object.group", json!({})),
        ("object.blend.make", json!({})),
        ("symbol.new", json!({ "name": "Simbolo" })),
        ("object.path.outlineStroke", json!({})),
    ] {
        let mut d = apri(&ds, &testo);
        let esito = esegui(&mut d, id, &scelti, value, false);
        assert_eq!(esito.refused, None, "{id}");
        assert!(scritto(&testo, &esito).contains("href=\"una.md\""), "{id}");
    }
}

#[test]
fn cancellare_e_separare_tolgono_ancora_il_collegamento() {
    let ds = motore();
    let (_, testo, scelti) = forma_e_link();
    for id in ["edit.clear", "object.ungroup"] {
        let mut d = apri(&ds, &testo);
        let esito = esegui(&mut d, id, &scelti, json!({}), false);
        assert_eq!(esito.refused, None, "{id}");
        assert!(!scritto(&testo, &esito).contains("href=\"una.md\""), "{id}");
    }
    // La gomma che copre una forma intera e ne taglia un'altra cancella anche
    // quella del collegamento.
    let larga = quadrato(DENTRO_ALTRO, 40).replace("L80", "L300");
    let testo = foglio(&format!("{larga}\n{}", link()));
    let mut d = apri(&ds, &testo);
    let gomma = json!({ "points": [[10, 40], [100, 42]], "size": 100 });
    let esito = esegui(&mut d, "path.eraseRegion", &[], gomma, false);
    assert_eq!(esito.refused, None, "{esito:?}");
    let poi = scritto(&testo, &esito);
    assert!(!poi.contains(DENTRO) && poi.contains(DENTRO_ALTRO), "{poi}");
}
