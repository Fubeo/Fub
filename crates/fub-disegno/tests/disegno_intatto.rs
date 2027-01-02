//! Ciò che un gesto non nomina resta com'è: il testo scritto, le opacità, i gruppi di colori, il
//! testo arrivato con la stessa revisione. Ogni prova applica le operazioni al file, o lo riapre.
#![cfg(feature = "completo")]

use std::sync::Arc;
use std::time::Duration;

use crate::common;

use common::applica::{applica, piatte};
use fub_abi::{
    DrawingChange, DrawingCommandRequest, DrawingOutcome, DrawingSync, DRAWING_COMMAND_STROKE_COLOR,
};
use fub_disegno::famiglie::Filtro;
use fub_disegno::motore::{Disegni, Disegno};
use serde_json::{json, Value};
use vectorcraft_doc::color::{BlendMode, Color, Paint};
use vectorcraft_doc::{AppearanceItem, FillLayer, NodeKind, StrokeLayer};
use vectorcraft_geom::{Affine, Anchor, Point};

const PROLOGO: &str = r##"<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" viewBox="0 0 400 300" width="400" height="300">
  <rect id="fub-paper" fub:role="paper" x="0" y="0" width="400" height="300" fill="#ffffff"/>
"##;

/// Un foglio con `dentro` dopo la carta: il primo elemento ha il percorso `[1]`.
fn foglio(dentro: &str) -> String {
    format!("{PROLOGO}{dentro}\n</svg>\n")
}

fn motore() -> Arc<Disegni> {
    let disegni = common::disegni_con_inter();
    disegni.filtra(Filtro::Tutte);
    disegni
}

fn apri(svg: &str) -> Disegno {
    Disegno::apri_con(&motore(), svg).expect("si apre").0
}

fn comando(d: &mut Disegno, id: &str, scelti: &[&str], valore: Value) -> DrawingOutcome {
    d.comando(DrawingCommandRequest {
        revision: d.revisione(),
        id: format!("disegno.{id}"),
        selection: scelti.iter().map(|s| s.to_string()).collect(),
        value: valore,
        preview: false,
    })
    .unwrap_or_else(|e| panic!("{id}: {e:?}"))
}

/// Il file dopo le operazioni dell'esito.
fn dopo(svg: &str, esito: &DrawingOutcome) -> String {
    assert_eq!(esito.refused, None, "{esito:?}");
    applica(svg, &common::ops_di(esito)).expect("le operazioni si applicano")
}

/// Il testo nuovo che lo strumento Testo scrive in un livello con `attributi`.
fn testo_nuovo_nel_livello(attributi: &str, testo: &str) -> Value {
    let svg = foglio(&format!(
        r##"  <g id="l1a2b3c4d" fub:layer="Livello 1"{attributi}>
    <rect id="oa1a1a1a1" x="100" y="100" width="20" height="10" fill="#cccccc"/>
  </g>"##
    ));
    let mut d = apri(&svg);
    let evento = |tipo: &str| json!({ "kind": tipo, "x": 60, "y": 40, "pressure": 0.5, "shift": false, "alt": false, "cmd": false });
    let mut manda = |fase: &str, eventi: Vec<Value>, ingressi: Vec<Value>| {
        let gesto = serde_json::from_value(json!({
            "phase": fase, "tool": { "engine": { "id": "type" } }, "layer": "l1a2b3c4d", "selection": [],
            "zoom": 1, "snap": { "grid": null, "free": false },
            "style": { "stroke": "#000000", "width": 2, "fill": null }, "events": eventi, "inputs": ingressi,
        }))
        .expect("il gesto si legge");
        let esito = d.gesto(gesto).expect("il gesto");
        assert_eq!(esito.refused, None, "{esito:?}");
        esito
    };
    manda("preview", vec![evento("down"), evento("up")], vec![]);
    manda(
        "preview",
        vec![],
        vec![json!({"kind": "text", "text": testo})],
    );
    let esc = json!({ "kind": "key", "key": "Escape", "code": "Escape", "pressed": true });
    let esito = manda("commit", vec![], vec![esc]);
    let passi = piatte(&common::ops_di(&esito));
    passi
        .iter()
        .find(|o| o["op"] == "add" && o["elem"]["tag"] == "text")
        .unwrap_or_else(|| panic!("un testo nuovo: {passi:?}"))["elem"]
        .clone()
}

#[test]
fn le_righe_di_un_testo_nuovo_stanno_nello_spazio_del_suo_livello() {
    let testo = testo_nuovo_nel_livello(r#" transform="translate(20 10) scale(2)""#, "Uno\nDue");
    let righe = testo["children"].as_array().expect("le righe");
    assert_eq!(testo["attrs"]["x"], "20", "{testo}");
    assert_eq!(righe[1]["attrs"]["x"], "20", "{testo}");
    let numero = |v: &Value| {
        v.as_str()
            .and_then(|v| v.parse::<f64>().ok())
            .expect("un numero")
    };
    let (corpo, passo) = (
        numero(&testo["attrs"]["font-size"]),
        numero(&righe[1]["attrs"]["dy"]),
    );
    assert!(passo < corpo * 1.5, "il passo segue il corpo: {testo}");
}

/// Un cambio a mano dell'aspetto di un rettangolo, e il file di dopo.
fn aspetto(attributi: &str, f: impl FnOnce(&mut Vec<AppearanceItem>)) -> String {
    let svg = foglio(&format!(
        r#"  <rect id="oa1a1a1a1" x="10" y="10" width="80" height="50" {attributi}/>"#
    ));
    let mut d = apri(&svg);
    let esito = d
        .a_mano(|doc, trova| {
            let n = trova(&[1]).expect("il rettangolo");
            f(&mut doc.node_mut(n).expect("il nodo").appearance.items);
        })
        .expect("il cambio");
    dopo(&svg, &esito)
}

fn rosso() -> Paint {
    Paint::solid(Color::from_hex("#ff0000").expect("rosso"))
}

#[test]
fn un_riempimento_nuovo_tiene_la_sua_opacita() {
    let file = aspetto(r##"fill="none" stroke="#000000""##, |items| {
        let mut f = FillLayer::new(rosso());
        f.opacity = 0.5;
        items.retain(|i| !i.is_fill());
        items.insert(0, AppearanceItem::Fill(f));
    });
    assert!(file.contains(r#"fill-opacity="0.5""#), "{file}");
}

#[test]
fn un_riempimento_nuovo_pieno_non_eredita_l_opacita_rimasta_nel_file() {
    let file = aspetto(
        r##"fill="none" fill-opacity="0.2" stroke="#000000""##,
        |items| {
            items.retain(|i| !i.is_fill());
            items.insert(0, AppearanceItem::Fill(FillLayer::new(rosso())));
        },
    );
    assert!(file.contains(r#"fill-opacity="1""#), "{file}");
}

#[test]
fn l_opacita_del_contorno_cambiata_si_scrive() {
    let file = aspetto(r##"fill="none" stroke="#000000""##, |items| {
        for i in items {
            if let AppearanceItem::Stroke(s) = i {
                s.opacity = 0.25;
            }
        }
    });
    assert!(file.contains(r#"stroke-opacity="0.25""#), "{file}");
}

#[test]
fn un_contorno_nuovo_che_fonde_nascosto_o_sotto_resta_tale() {
    type Cambio = fn(&mut StrokeLayer);
    let cambi: [(Cambio, usize); 3] = [
        (|s| s.blend = BlendMode::Multiply, 1),
        (|s| s.visible = false, 1),
        (|_| {}, 0),
    ];
    for (cambio, posto) in cambi {
        let file = aspetto(r##"fill="#00ff00""##, |items| {
            let mut s = StrokeLayer::new(rosso(), 3.0);
            cambio(&mut s);
            items.retain(|i| i.is_fill());
            items.insert(posto, AppearanceItem::Stroke(s));
        });
        let mut d = apri(&file);
        d.a_mano(|doc, _| {
            let mut trovato = false;
            doc.walk(&mut |n: &vectorcraft_doc::Node| {
                let strati = &n.appearance.items;
                trovato |= strati.len() == 2
                    && matches!(&strati[posto], AppearanceItem::Stroke(s)
                        if posto == 0 || s.blend == BlendMode::Multiply || !s.visible);
            });
            assert!(trovato, "l'aspetto si riapre com'era: {file}");
        })
        .expect("la prova");
    }
}

#[test]
fn una_libreria_aggiunta_non_scioglie_i_gruppi_del_disegno() {
    let svg = foglio(
        r##"  <defs id="fub-defs"><linearGradient id="fr1a2b3c4d" fub:role="swatch" fub:name="Arancio" fub:group="Caldi"><stop offset="0" stop-color="#ff8800"/></linearGradient></defs>"##,
    );
    let mut d = apri(&svg);
    let esito = comando(
        &mut d,
        "swatch.library.add",
        &[],
        json!({"library": "earth-tones", "names": ["Clay 1"]}),
    );
    let file = dopo(&svg, &esito);
    assert!(file.contains(r#"fub:group="Caldi""#), "{file}");
}

#[test]
fn un_testo_intero_con_la_stessa_revisione_si_reimporta() {
    let foglio_con = |x: u32| {
        foglio(&format!(
            r##"  <rect id="oa1a1a1a1" x="{x}" y="10" width="80" height="50" fill="#00ff00"/>"##
        ))
    };
    let mut d = apri(&foglio_con(10));
    d.sincronizza(DrawingSync {
        revision: d.revisione(),
        change: DrawingChange::Text {
            text: foglio_con(200),
        },
    })
    .expect("il testo passa");
    assert!(d.aspetta_il_reimport(Duration::from_secs(30)));
    d.a_mano(|doc, trova| {
        let n = doc
            .node(trova(&[1]).expect("il rettangolo"))
            .expect("il nodo");
        assert_eq!(n.geometric_bounds().expect("la misura").x0, 200.0);
    })
    .expect("la prova");
}

const SIMBOLI: &str = include_str!("famiglie/simboli/base.svg");

#[test]
fn un_oggetto_col_nome_di_un_uso_provvisorio_resta_nel_disegno() {
    let svg = SIMBOLI.replace("oa1a1a1a1", "fubsimbolo-1");
    let mut d = apri(&svg);
    d.a_mano(|doc, trova| {
        let n = trova(&[2, 0]).expect("il rettangolo ha un nodo");
        assert!(doc.node(n).is_some(), "e il nodo c'è");
    })
    .expect("la prova");
}

#[test]
fn un_simbolo_usato_in_una_maschera_ha_ancora_la_sua_arte() {
    let svg = foglio(
        r##"  <defs id="fub-defs">
    <symbol id="r9x8w7v6u" overflow="visible"><title>Vite</title><rect id="ob2b2b2b2" x="-6" y="-6" width="12" height="12" fill="#ffffff"/></symbol>
    <mask id="r1m2n3p4q" maskUnits="userSpaceOnUse" x="0" y="0" width="400" height="300"><use id="o2n3p4q5r" transform="translate(50 50)" href="#r9x8w7v6u"/></mask>
  </defs>
  <rect id="oa1a1a1a1" x="10" y="10" width="80" height="80" fill="#ff0000" mask="url(#r1m2n3p4q)"/>"##,
    );
    let mut d = apri(&svg);
    d.a_mano(|doc, _| {
        let mut usati = Vec::new();
        doc.walk(&mut |n: &vectorcraft_doc::Node| {
            if let Some(m) = &n.extras().mask {
                vectorcraft_doc::swatches::walk_with_masks(&m.art, &mut |m| {
                    if let vectorcraft_doc::NodeKind::SymbolInstance { symbol, .. } = &m.kind {
                        usati.push(symbol.clone());
                    }
                });
            }
        });
        assert!(!usati.is_empty(), "la maschera usa il simbolo");
        for nome in usati {
            assert!(doc.symbols.iter().any(|s| s.name == nome), "{nome}");
        }
    })
    .expect("la prova");
}

#[test]
fn l_isolamento_dell_arte_di_un_simbolo_si_scrive() {
    let mut d = apri(SIMBOLI);
    let esito = d
        .a_mano(|doc, _| {
            let s = doc
                .symbols
                .iter_mut()
                .find(|s| s.name == "Presa")
                .expect("il simbolo");
            let arte = Arc::make_mut(&mut s.art);
            assert_eq!(arte.children().map(|c| c.len()), Some(2));
            arte.isolate = true;
        })
        .expect("il cambio");
    let file = dopo(SIMBOLI, &esito);
    let simbolo = file.split("</symbol>").next().expect("il simbolo");
    assert!(simbolo.contains("<g "), "{file}");
}

const RITAGLIO: &str = r##"  <defs id="fub-defs"><clipPath id="r1a2b3c4d" fub:role="private" clipPathUnits="userSpaceOnUse"><rect id="r5e6f7g8h" x="10" y="10" width="60" height="60" rx="8" fill="#000000"/></clipPath></defs>
  <g id="g1a2b3c4d" clip-path="url(#r1a2b3c4d)"><rect id="oa1a1a1a1" x="0" y="0" width="100" height="100" fill="#ff0000"/></g>"##;

#[test]
fn la_forma_rimasta_sola_non_lascia_la_maschera() {
    let svg = foglio(RITAGLIO);
    let mut d = apri(&svg);
    let esito = d
        .a_mano(|doc, trova| {
            let g = trova(&[2]).expect("il gruppo");
            let figli: Vec<_> = doc
                .node(g)
                .and_then(|n| n.children())
                .expect("i figli")
                .iter()
                .map(|c| c.id)
                .collect();
            for id in figli {
                doc.remove(id).expect("si toglie");
            }
        })
        .expect("il cambio");
    assert!(esito.refused.is_some(), "{esito:?}");
}

#[test]
fn gli_angoli_tolti_alla_forma_che_ritaglia_se_ne_vanno_dal_file() {
    let svg = foglio(RITAGLIO);
    let mut d = apri(&svg);
    let esito = d
        .a_mano(|doc, trova| {
            let g = trova(&[2]).expect("il gruppo");
            let forma = doc.node(g).and_then(|n| n.children()).expect("i figli")[0].id;
            let vectorcraft_doc::NodeKind::Path { path, live, .. } =
                &mut doc.node_mut(forma).expect("la forma").kind
            else {
                panic!("un tracciato")
            };
            let nuova = vectorcraft_doc::LiveShape::Rectangle {
                w: 60.0,
                h: 60.0,
                radii: [0.0; 4],
                kinds: Default::default(),
                radii_relative: false,
                xf: vectorcraft_geom::Affine::translate((10.0, 10.0)),
            };
            *path = nuova.to_path();
            *live = Some(Box::new(nuova));
        })
        .expect("il cambio");
    let file = dopo(&svg, &esito);
    assert!(!file.contains("rx="), "{file}");
}

#[test]
fn la_transform_del_clip_path_conta_quando_cambia_la_forma() {
    let svg = foglio(&RITAGLIO.replace(
        r#"clipPathUnits="userSpaceOnUse""#,
        r#"clipPathUnits="userSpaceOnUse" transform="translate(20 0)""#,
    ))
    .replace(
        r#"<rect id="r5e6f7g8h" x="10" y="10" width="60" height="60" rx="8""#,
        r#"<path id="r5e6f7g8h" d="M10 10 L70 10 L70 70 Z""#,
    );
    let mut d = apri(&svg);
    let mut a_sinistra = 0.0;
    let esito = d
        .a_mano(|doc, trova| {
            let g = trova(&[2]).expect("il gruppo");
            let forma = doc.node(g).and_then(|n| n.children()).expect("i figli")[0].id;
            let vectorcraft_doc::NodeKind::Path { path, live, .. } =
                &mut doc.node_mut(forma).expect("la forma").kind
            else {
                panic!("un tracciato")
            };
            path.transform(vectorcraft_geom::Affine::translate((5.0, 0.0)));
            *live = None;
            a_sinistra = path.bounds().expect("la misura").x0;
        })
        .expect("il cambio");
    assert_eq!(a_sinistra, 35.0);
    let file = dopo(&svg, &esito);
    let mut d = apri(&file);
    d.a_mano(|doc, trova| {
        let g = trova(&[2]).expect("il gruppo");
        let forma = &doc.node(g).and_then(|n| n.children()).expect("i figli")[0];
        assert_eq!(
            forma.geometric_bounds().expect("la misura").x0,
            35.0,
            "{file}"
        );
    })
    .expect("la prova");
}

/// Il file dopo che il livello `[1]` di un disegno con `guide` se n'è andato.
fn senza_un_livello(guide: &str, percorso: &[usize]) -> Vec<Value> {
    let svg = foglio(
        r##"  <g id="l1a2b3c4d" fub:layer="Livello 1"><rect id="oa1a1a1a1" x="10" y="10" width="20" height="10" fill="#cccccc"/></g>
  <g id="l5e6f7g8h" fub:layer="Livello 2"><rect id="ob1b1b1b1" x="10" y="50" width="20" height="10" fill="#cccccc"/></g>"##,
    )
    .replace(r#"fub:version="1""#, &format!(r#"fub:version="1" fub:guides="{guide}""#));
    let mut d = apri(&svg);
    let mut livello = 0;
    let _ = d.a_mano(|_, trova| livello = trova(percorso).expect("il livello").0);
    let mut d = apri(&svg);
    let esito = comando(&mut d, "layer.delete", &[], json!({"ids": [livello]}));
    assert_eq!(esito.refused, None, "{esito:?}");
    // Le operazioni di un gesto stanno in un solo `batch`.
    let mut ops = Vec::new();
    for op in common::ops_di(&esito).as_array().expect("le operazioni") {
        match op["ops"].as_array() {
            Some(dentro) => ops.extend(dentro.iter().cloned()),
            None => ops.push(op.clone()),
        }
    }
    ops
}

#[test]
fn una_guida_senza_livello_resta_quando_un_livello_se_ne_va() {
    for percorso in [[1], [2]] {
        let ops = senza_un_livello("x 100; y 50 locked", &percorso);
        assert!(ops.iter().any(|op| op["op"] == "remove"), "{ops:?}");
        for guide in ops.iter().filter_map(|op| op["attrs"].get("fub:guides")) {
            assert_eq!(guide, "x 100; y 50 locked");
        }
    }
}

/// Un campione del file: `linearGradient` con un `stop`.
fn campione(id: &str, nome: &str, colore: &str, gruppo: &str) -> String {
    let gruppo = match gruppo {
        "" => String::new(),
        g => format!(r#" fub:group="{g}""#),
    };
    format!(
        r##"<linearGradient id="{id}" fub:role="swatch" fub:name="{nome}" gradientUnits="userSpaceOnUse"{gruppo}><stop stop-color="{colore}"/></linearGradient>"##
    )
}

#[test]
fn i_campioni_che_il_motore_non_tiene_restano_nel_file() {
    let svg = foglio(&format!(
        r##"  <defs id="fub-defs">{}{}{}</defs>
  <rect id="oa1a1a1a1" x="10" y="10" width="20" height="10" fill="url(#r1a1a1a1a) #0072b2"/>
  <rect id="ob1b1b1b1" x="50" y="10" width="20" height="10" fill="url(#r2b2b2b2b) #d55e00"/>"##,
        campione("r1a1a1a1a", "Blu", "#0072b2", ""),
        campione("r2b2b2b2b", "Blu", "#d55e00", ""),
        campione("r3c3c3c3c", "[Registration]", "#000000", ""),
    ));
    let mut d = apri(&svg);
    let esito = comando(
        &mut d,
        "swatch.edit",
        &[],
        json!({"name": "Blu", "color": "#009e73"}),
    );
    let file = dopo(&svg, &esito);
    assert!(
        file.contains(&campione("r2b2b2b2b", "Blu", "#d55e00", "")),
        "{file}"
    );
    assert!(file.contains(r#"id="r3c3c3c3c""#), "{file}");
    assert!(
        file.contains(r##"fill="url(#r1a1a1a1a) #009e73""##),
        "{file}"
    );
    assert!(
        file.contains(r##"fill="url(#r2b2b2b2b) #d55e00""##),
        "{file}"
    );
}

#[test]
fn un_campione_nuovo_sta_nella_defs_del_suo_gruppo() {
    let nel_gruppo = campione("r1a1a1a1a", "Blu", "#0072b2", "Freddi");
    let altra = foglio(&format!(
        r##"  <defs id="fub-defs"/>
  <defs id="altre">{nel_gruppo}</defs>"##
    ));
    let nuovo = json!({"name": "Verde", "color": "#009e73", "group": "Freddi"});
    let mut d = apri(&altra);
    let esito = comando(&mut d, "swatch.new", &[], nuovo.clone());
    let file = dopo(&altra, &esito);
    let altre = &file[file.find(r#"id="altre""#).expect("la defs")..];
    assert!(altre.contains(r#"fub:name="Verde""#), "{file}");
    // Una `defs` senza id non si nomina: si rifiuta, e il gruppo resta.
    let anonima = foglio(&format!("  <defs>{nel_gruppo}</defs>"));
    let mut d = apri(&anonima);
    let esito = comando(&mut d, "swatch.new", &[], nuovo);
    assert!(esito.refused.is_some(), "{esito:?}");
}

#[test]
fn un_campione_usato_da_un_oggetto_bloccato_cambia_nome() {
    let svg = foglio(&format!(
        r##"  <defs id="fub-defs">{}</defs>
  <rect id="oa1a1a1a1" fub:locked="true" x="10" y="10" width="20" height="10" fill="url(#r1a1a1a1a) #0072b2"/>"##,
        campione("r1a1a1a1a", "[Marca]", "#0072b2", ""),
    ));
    let mut d = apri(&svg);
    let esito = comando(
        &mut d,
        "swatch.edit",
        &[],
        json!({"name": "[Marca]", "newName": "Cielo"}),
    );
    let file = dopo(&svg, &esito);
    assert_eq!(file, svg.replace("[Marca]", "Cielo"));
}

/// Una linea a spessore variabile, nera, con altri `attributi`.
fn linea_a_profilo(attributi: &str) -> String {
    let linea = include_str!("famiglie/pennelli/spessore-allargata.svg")
        .lines()
        .find(|l| l.contains("oc3c3c3c3"))
        .expect("la linea");
    foglio(&linea.replace(
        r##"fill="#000000""##,
        &format!(r##"fill="#000000"{attributi}"##),
    ))
}

#[test]
fn una_linea_a_spessore_variabile_con_un_contorno_spento_si_apre() {
    let svg = linea_a_profilo(r#" stroke="none" stroke-width="2""#);
    let mut d = apri(&svg);
    let esito = d
        .a_mano(|doc, trova| {
            let n = trova(&[1]).expect("la linea si modifica");
            assert_eq!(doc.node(n).expect("il nodo").appearance.items.len(), 1);
        })
        .expect("la prova");
    assert_eq!(esito.refused, None);
}

#[test]
fn il_colore_di_una_linea_a_spessore_variabile_e_il_suo_riempimento() {
    let svg = linea_a_profilo("");
    let mut d = apri(&svg);
    let esito = d
        .comando(DrawingCommandRequest {
            revision: d.revisione(),
            id: DRAWING_COMMAND_STROKE_COLOR.into(),
            selection: vec!["oc3c3c3c3".into()],
            value: json!("#d55e00"),
            preview: false,
        })
        .expect("il comando");
    assert_eq!(
        dopo(&svg, &esito),
        svg.replace(r##"fill="#000000"/>"##, r##"fill="#d55e00"/>"##)
    );
}

const CONNETTORE: &str = r##"  <rect id="oa1a1a1a1" x="10" y="80" width="40" height="40" fill="#cccccc"/>
  <path id="oc1c1c1c1" fub:shape="connector" fub:geom="straight 50 100 150 100" fub:from="oa1a1a1a1 right" d="M50 100 L150 100" fill="none" stroke="#000000" stroke-width="4"/>"##;

#[test]
fn un_connettore_cambiato_nei_punti_resta_un_tracciato() {
    let svg = foglio(CONNETTORE);
    let mut d = apri(&svg);
    let esito = d
        .a_mano(|doc, trova| {
            let n = trova(&[2]).expect("il connettore");
            let NodeKind::Path { path, .. } = &mut doc.node_mut(n).expect("il nodo").kind else {
                panic!("un tracciato")
            };
            let mezzo = Anchor::corner(Point::new(100.0, 60.0));
            path.subpaths[0].anchors.insert(1, mezzo);
        })
        .expect("il cambio");
    let file = dopo(&svg, &esito);
    assert!(file.contains(r#"d="M50 100 L100 60 L150 100""#), "{file}");
    for attributo in ["fub:shape", "fub:geom", "fub:from"] {
        assert!(!file.contains(attributo), "{attributo}: {file}");
    }
}

#[test]
fn un_oggetto_schiacciato_non_prende_una_transform_che_non_si_inverte() {
    let svg = foglio(
        r##"  <g id="oa1a1a1a1"><path id="ob1b1b1b1" d="M10 10 L60 10 L60 40 Z" fill="#ff0000"/><path id="oc1c1c1c1" d="M80 10 L120 10 L120 40 Z" fill="#ff0000"/></g>"##,
    );
    let mut d = apri(&svg);
    let esito = d
        .a_mano(|doc, trova| {
            for percorso in [[1, 0], [1, 1]] {
                let n = trova(&percorso).expect("il tracciato");
                let NodeKind::Path { path, .. } = &mut doc.node_mut(n).expect("il nodo").kind
                else {
                    panic!("un tracciato")
                };
                path.transform(Affine::new([1.0, 0.0, 0.0, 0.0, 0.0, 20.0]));
            }
        })
        .expect("il cambio");
    let file = dopo(&svg, &esito);
    assert!(!file.contains("matrix("), "{file}");
}

#[test]
fn i_figli_senza_id_escono_dal_gruppo_separato() {
    let svg = foglio(
        r##"  <g id="oa1a1a1a1"><rect x="10" y="10" width="20" height="10" fill="#ff0000"/><rect x="50" y="10" width="20" height="10" fill="#00ff00"/></g>"##,
    );
    let mut d = apri(&svg);
    let esito = comando(&mut d, "object.ungroup", &["oa1a1a1a1"], json!({}));
    let file = dopo(&svg, &esito);
    assert!(!file.contains("<g "), "{file}");
    assert_eq!(file.matches("<rect ").count(), 3, "{file}");
}

#[test]
fn una_copia_nascosta_o_bloccata_lo_resta() {
    let svg = foglio(
        r##"  <g id="l1a2b3c4d" fub:layer="Livello 1">
    <rect id="oa1a1a1a1" display="none" x="10" y="10" width="20" height="10" fill="#ff0000"/>
    <rect id="ob1b1b1b1" fub:locked="true" x="50" y="10" width="20" height="10" fill="#00ff00"/>
  </g>"##,
    );
    let mut d = apri(&svg);
    let esito = comando(&mut d, "layer.duplicate", &[], json!({"ids": [4]}));
    let file = dopo(&svg, &esito);
    assert_eq!(file.matches(r#"display="none""#).count(), 2, "{file}");
    assert_eq!(file.matches(r#"fub:locked="true""#).count(), 2, "{file}");
}

#[test]
fn un_oggetto_nuovo_sotto_a_tutti_in_una_maschera_si_scrive() {
    let svg = foglio(RITAGLIO);
    let mut d = apri(&svg);
    let esito = d
        .a_mano(|doc, trova| {
            let g = trova(&[2]).expect("il gruppo");
            let mut nuovo = (*doc.node(g).and_then(|n| n.children()).expect("i figli")[1]).clone();
            nuovo.id = doc.alloc_id();
            nuovo.appearance.items = vec![AppearanceItem::Fill(FillLayer::new(rosso()))];
            doc.insert(Some(g), 1, nuovo).expect("si aggiunge");
        })
        .expect("il cambio");
    let file = dopo(&svg, &esito);
    let gruppo = &file[file.find(r#"<g id="g1a2b3c4d""#).expect("il gruppo")..];
    assert_eq!(gruppo.matches("fill=").count(), 2, "{file}");
    assert!(
        !gruppo
            .starts_with(r#"<g id="g1a2b3c4d" clip-path="url(#r1a2b3c4d)"><rect id="oa1a1a1a1""#),
        "{file}"
    );
}

#[test]
fn un_sottotracciato_tolto_a_un_composto_se_ne_va_dal_suo_d() {
    let svg = foglio(
        r##"  <path id="oa1a1a1a1" d="M10 10 L60 10 L60 60 L10 60 Z M20 20 L30 20 L30 30 L20 30 Z M40 40 L50 40 L50 50 L40 50 Z" fill="#ff0000" fill-rule="evenodd"/>"##,
    );
    for togli in [true, false] {
        let mut d = apri(&svg);
        let esito = d
            .a_mano(|doc, trova| {
                let c = trova(&[1]).expect("il composto");
                let figli = doc.node(c).and_then(|n| n.children()).expect("i figli");
                let ultimo = figli[2].clone();
                if togli {
                    doc.remove(ultimo.id).expect("si toglie");
                } else {
                    let mut nuovo = (*ultimo).clone();
                    nuovo.id = doc.alloc_id();
                    if let NodeKind::Path { path, .. } = &mut nuovo.kind {
                        path.transform(Affine::translate((0.0, -20.0)));
                    }
                    doc.insert(Some(c), 3, nuovo).expect("si aggiunge");
                }
            })
            .expect("il cambio");
        let file = dopo(&svg, &esito);
        assert_eq!(file.matches("<path").count(), 1, "{file}");
        assert_eq!(
            file.matches(" Z").count(),
            if togli { 2 } else { 4 },
            "{file}"
        );
    }
}

#[test]
fn una_tavola_nuova_al_posto_dell_ultima_si_scrive() {
    let svg = include_str!("famiglie/tavole/due.svg");
    let mut d = apri(svg);
    let esito = d
        .a_mano(|doc, _| {
            let mut nuova = doc.artboards.pop().expect("l'ultima tavola");
            nuova.id = 900;
            nuova.name = "Nuova".into();
            doc.artboards.push(nuova);
        })
        .expect("il cambio");
    let file = dopo(svg, &esito);
    assert!(file.contains("<title>Nuova</title>"), "{file}");
    assert_eq!(
        file.matches(r#"fub:role="paper""#).count(),
        svg.matches(r#"fub:role="paper""#).count(),
        "{file}"
    );
}

#[test]
fn i_campioni_di_serie_con_un_nome_del_disegno_si_rimettono() {
    // Un campione «Red» che il motore sostituisce col suo.
    let svg = foglio(&format!(
        r#"  <defs id="fub-defs">{}</defs>"#,
        campione("r1a1a1a1a", "Red", "#0072b2", "")
    ));
    let mut d = apri(&svg);
    let esito = comando(
        &mut d,
        "swatch.resetDefaults",
        &[],
        json!({"replace": true}),
    );
    let file = dopo(&svg, &esito);
    assert!(file.contains(r#"fub:name="Rosso""#), "{file}");
    assert!(!file.contains(r#"fub:name="Red""#), "{file}");
}

const FRECCIA: &str = r##"  <path id="oa1a1a1a1" fub:shape="arrow" fub:geom="10 20 110 20" d="M10 20 L110 20 M95.28 25.5 L110 20 L95.28 14.5" fill="none" stroke="#000000" stroke-width="2"/>"##;
const OBLIQUA: &str = r##"  <path id="oa1a1a1a1" fub:shape="arrow" fub:geom="120 100 200 160" d="M120 100 L200 160 M182.18 157.45 L200 160 L193.3 143.29" fill="none" stroke="#000000" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>"##;
const STELLA: &str = r##"  <path id="oa1a1a1a1" fub:shape="star" fub:geom="110 82 70 5 0.382 0 0" d="M110 12 L125.72 60.37 L176.57 60.37 L135.43 90.26 L151.14 138.63 L110 108.74 L68.86 138.63 L84.57 90.26 L43.43 60.37 L94.28 60.37 Z" fill="#009e73"/>"##;
const TRIANGOLO: &str = r##"  <path id="oa1a1a1a1" fub:shape="ngon" fub:geom="100 100 60 3 0 0" d="M100 40 L151.96 130 L48.04 130 Z" fill="#009e73" stroke="#000000" stroke-width="2"/>"##;
const DRITTO: &str = r##"  <path id="oa1a1a1a1" fub:shape="connector" fub:geom="straight 50 100 150 100" d="M50 100 L150 100" fill="none" stroke="#000000" stroke-width="4"/>"##;
const CON_PUNTA: &str = r##"  <path id="oa1a1a1a1" fub:shape="connector" fub:geom="straight 50 100 150 100" fub:to="ob1b1b1b1 left" d="M50 100 L150 100 M135 105 L150 100 L135 95" fill="none" stroke="#000000" stroke-width="2"/>
  <rect id="ob1b1b1b1" x="150" y="80" width="40" height="40" fill="#00ff00"/>"##;

/// Il riquadro e lo spessore del primo oggetto, riaperto il file.
fn misura(svg: &str) -> [f64; 5] {
    misura_di(svg, &[1])
}

fn misura_di(svg: &str, percorso: &[usize]) -> [f64; 5] {
    let mut fuori = [0.0; 5];
    apri(svg)
        .a_mano(|doc, trova| {
            let n = doc
                .node(trova(percorso).expect("l'oggetto"))
                .expect("il nodo");
            let r = n.geometric_bounds().expect("un riquadro");
            let spessore = n.appearance.stroke().map_or(0.0, |s| s.width);
            fuori = [r.x0, r.y0, r.x1, r.y1, spessore];
        })
        .expect("la prova");
    fuori
}

fn simili(a: [f64; 5], b: [f64; 5], cosa: &str) {
    for (x, y) in a.iter().zip(b) {
        assert!((x - y).abs() < 0.05, "{cosa}: {a:?} {b:?}");
    }
}

/// Un passo di `transform` tiene tutto il resto dell'elemento com'era.
fn solo_la_transform(prima: &str, dopo: &str, cosa: &str) {
    assert!(dopo.contains(r#" transform="matrix("#), "{cosa}: {dopo}");
    for attributo in ["fub:shape=", "fub:geom=", "fub:to=", " d="] {
        let valore = |t: &str| {
            let da = t.find(attributo)?;
            t[da..].split('"').nth(1).map(str::to_string)
        };
        assert_eq!(valore(prima), valore(dopo), "{attributo} {cosa}: {dopo}");
    }
}

#[test]
fn una_forma_mossa_intera_resta_una_forma() {
    let passi = [
        ("object.move", json!({"dx": 20, "dy": 10})),
        ("object.nudge", json!({"dx": 1})),
        ("object.scale", json!({"sx": 200, "sy": 200})),
        ("object.scale", json!({"sx": 150, "sy": 60})),
        ("object.reflect", json!({"axis": "vertical"})),
        ("object.reflect", json!({"axis": "horizontal"})),
        ("object.rotate", json!({"angle": 30})),
    ];
    for forma in [FRECCIA, OBLIQUA, STELLA, TRIANGOLO, DRITTO, CON_PUNTA] {
        for (id, valore) in &passi {
            // Una retta orizzontale capovolta è la stessa retta.
            if forma == DRITTO && *valore == json!({"axis": "horizontal"}) {
                continue;
            }
            let cosa = format!("{id} {valore} {}", &forma[..45]);
            let svg = foglio(forma);
            let mut d = apri(&svg);
            let esito = comando(&mut d, id, &["oa1a1a1a1"], valore.clone());
            let file = dopo(&svg, &esito);
            solo_la_transform(&svg, &file, &cosa);
            // Riaperta, si muove ancora allo stesso modo.
            let mut d = apri(&file);
            let esito = comando(&mut d, "object.move", &["oa1a1a1a1"], json!({"dx": 7}));
            let ancora = dopo(&file, &esito);
            solo_la_transform(&svg, &ancora, &cosa);
            let mut attesa = misura(&file);
            attesa[0] += 7.0;
            attesa[2] += 7.0;
            simili(misura(&ancora), attesa, &cosa);
        }
    }
}

#[test]
fn una_forma_mossa_sta_dove_la_mette_il_gesto() {
    // La scala 2 e lo specchio attorno al centro, il contorno che non segue la scala.
    let casi = [
        (
            FRECCIA,
            json!({"dx": 20, "dy": 10}),
            [30.0, 24.5, 130.0, 35.5, 2.0],
        ),
        (
            FRECCIA,
            json!({"sx": 200, "sy": 200}),
            [-40.0, 9.0, 160.0, 31.0, 2.0],
        ),
        (
            FRECCIA,
            json!({"sx": 200, "sy": 100}),
            [-40.0, 14.5, 160.0, 25.5, 2.0],
        ),
        (
            DRITTO,
            json!({"sx": 200, "sy": 200}),
            [0.0, 100.0, 200.0, 100.0, 4.0],
        ),
        (
            DRITTO,
            json!({"sx": 200, "sy": 100}),
            [0.0, 100.0, 200.0, 100.0, 4.0],
        ),
        (
            DRITTO,
            json!({"axis": "vertical"}),
            [50.0, 100.0, 150.0, 100.0, 4.0],
        ),
    ];
    for (forma, valore, attesa) in casi {
        let id = match &valore {
            v if v.get("dx").is_some() => "object.move",
            v if v.get("sx").is_some() => "object.scale",
            _ => "object.reflect",
        };
        let svg = foglio(forma);
        let esito = comando(&mut apri(&svg), id, &["oa1a1a1a1"], valore.clone());
        simili(
            misura(&dopo(&svg, &esito)),
            attesa,
            &format!("{valore} {forma}"),
        );
    }
}

#[test]
fn un_connettore_mosso_col_suo_oggetto_tiene_i_capi() {
    let svg = foglio(CON_PUNTA);
    let mut d = apri(&svg);
    let scelti = ["oa1a1a1a1", "ob1b1b1b1"];
    let esito = comando(&mut d, "object.move", &scelti, json!({"dx": 5, "dy": 0}));
    let ops = piatte(&common::ops_di(&esito));
    // Le sole `transform`: il client vede mossi tutti e due (`followConnectors`).
    assert_eq!(ops.len(), 2, "{ops:?}");
    for op in &ops {
        let nomi: Vec<&String> = op["attrs"].as_object().expect("un set").keys().collect();
        assert_eq!(nomi, ["transform"], "{op}");
    }
    solo_la_transform(&svg, &dopo(&svg, &esito), "col suo oggetto");
}

#[test]
fn un_punto_cambiato_a_mano_scioglie_la_forma() {
    for forma in [FRECCIA, STELLA, CON_PUNTA] {
        let svg = foglio(forma);
        let mut d = apri(&svg);
        let esito = d
            .a_mano(|doc, trova| {
                let id = trova(&[1]).expect("la forma");
                let n = doc.node_mut(id).expect("il nodo");
                let sposta = |n: &mut vectorcraft_doc::Node| {
                    if let NodeKind::Path { path, .. } = &mut n.kind {
                        let a = &mut path.subpaths[0].anchors[0];
                        *a = Anchor::corner(Point::new(a.p.x + 6.0, a.p.y - 9.0));
                    }
                };
                match n.children_mut() {
                    Some(figli) => sposta(Arc::make_mut(&mut figli[0])),
                    None => sposta(n),
                }
            })
            .expect("il cambio");
        let file = dopo(&svg, &esito);
        for attributo in ["fub:shape", "fub:geom", "fub:to", "transform"] {
            assert!(!file.contains(attributo), "{attributo}: {file}");
        }
        let mut attesa = misura(&svg);
        if forma != STELLA {
            attesa[0] += 6.0;
        } else {
            attesa[1] -= 9.0;
        }
        if forma == FRECCIA {
            attesa[1] = 11.0;
        } else if forma == CON_PUNTA {
            attesa[1] = 91.0;
        }
        simili(misura(&file), attesa, forma);
    }
}

#[test]
fn una_linea_a_spessore_variabile_non_prende_il_tratteggio_di_un_contorno_spento() {
    let mut fogli: Vec<String> = [
        r#" stroke="none" stroke-dasharray="4""#,
        r#" stroke-dasharray="4 2" stroke-dashoffset="1""#,
        r#" stroke="none" stroke-miterlimit="9""#,
    ]
    .into_iter()
    .map(linea_a_profilo)
    .collect();
    // Ereditato da un gruppo.
    let nel_gruppo = linea_a_profilo("")
        .replace(
            "  <path",
            r#"  <g id="l1a2b3c4d" fub:layer="L" stroke-dasharray="4"><path"#,
        )
        .replace("\n</svg>", "</g>\n</svg>");
    fogli.push(nel_gruppo);
    for svg in fogli {
        let mut d = apri(&svg);
        let esito = d
            .comando(DrawingCommandRequest {
                revision: d.revisione(),
                id: DRAWING_COMMAND_STROKE_COLOR.into(),
                selection: vec!["oc3c3c3c3".into()],
                value: json!("#d55e00"),
                preview: false,
            })
            .expect("il comando");
        let file = dopo(&svg, &esito);
        assert_eq!(
            file,
            svg.replace(r##"fill="#000000""##, r##"fill="#d55e00""##)
        );
        apri(&file)
            .a_mano(|doc, _| {
                let mut contorni = Vec::new();
                doc.walk(&mut |n: &vectorcraft_doc::Node| {
                    contorni.extend(n.appearance.stroke().cloned())
                });
                assert_eq!(contorni.len(), 1, "{contorni:?}");
                assert!(contorni[0].dash.is_none() && contorni[0].profile.is_some());
            })
            .expect("la prova");
    }
}

#[test]
fn un_oggetto_sbloccato_e_riscritto_resta_sbloccato() {
    let bloccato = r#"fub:locked="true""#;
    for due_riempimenti in [false, true] {
        for sblocca in [false, true] {
            let file = aspetto_del_nodo(bloccato, |n| {
                n.locked = !sblocca;
                n.blend = BlendMode::Multiply;
                if due_riempimenti {
                    let altro = AppearanceItem::Fill(FillLayer::new(rosso()));
                    n.appearance.items.push(altro);
                }
            });
            assert_eq!(file.contains(bloccato), !sblocca, "{file}");
        }
    }
}

/// Un cambio a mano di un rettangolo rosso, e il file di dopo.
fn aspetto_del_nodo(attributi: &str, f: impl FnOnce(&mut vectorcraft_doc::Node)) -> String {
    let svg = foglio(&format!(
        r##"  <rect id="oa1a1a1a1" x="10" y="10" width="80" height="50" fill="#ff0000" {attributi}/>"##
    ));
    let esito = apri(&svg)
        .a_mano(|doc, trova| f(doc.node_mut(trova(&[1]).expect("c'è")).expect("il nodo")))
        .expect("il cambio");
    dopo(&svg, &esito)
}

#[test]
fn un_oggetto_nuovo_pieno_non_eredita_l_opacita_del_gruppo() {
    let svg = foglio(
        r##"  <g id="g1a2b3c4d" fill-opacity="0.3" stroke-opacity="0.4"><rect id="ob1b1b1b1" x="1" y="1" width="8" height="8" fill="#00ff00"/></g>"##,
    );
    for ricco in [false, true] {
        for opacita in [1.0, 0.7] {
            let esito = apri(&svg)
                .a_mano(|doc, trova| {
                    let modello = trova(&[1, 0]).expect("il rettangolo");
                    let mut nuovo = doc.node(modello).expect("il nodo").clone();
                    nuovo.id = doc.alloc_id();
                    let mut fill = FillLayer::new(rosso());
                    fill.opacity = opacita;
                    let mut stroke = StrokeLayer::new(rosso(), 2.0);
                    stroke.opacity = opacita;
                    nuovo.appearance.items =
                        vec![AppearanceItem::Fill(fill), AppearanceItem::Stroke(stroke)];
                    if ricco {
                        nuovo.blend = BlendMode::Multiply;
                    }
                    doc.insert(trova(&[1]), 1, nuovo).expect("si aggiunge");
                })
                .expect("il cambio");
            let file = dopo(&svg, &esito);
            apri(&file)
                .a_mano(|doc, _| {
                    let mut viste = Vec::new();
                    doc.walk(&mut |n: &vectorcraft_doc::Node| {
                        if let (Some(f), Some(s)) = (n.appearance.fill(), n.appearance.stroke()) {
                            viste.push([f.opacity, s.opacity]);
                        }
                    });
                    assert_eq!(viste, [[opacita, opacita]], "{file}");
                })
                .expect("la prova");
        }
    }
}

#[test]
fn una_forma_mossa_dentro_un_gruppo_girato_resta_una_forma() {
    for forma in [FRECCIA, STELLA, DRITTO] {
        let svg = foglio(&format!(
            "  <g id=\"g1a2b3c4d\" transform=\"matrix(0.8 0.6 -0.6 0.8 90 5)\">{}<rect id=\"ob1b1b1b1\" x=\"1\" y=\"1\" width=\"8\" height=\"8\" fill=\"#00ff00\"/></g>",
            forma.trim()
        ));
        for (id, valore) in [
            ("object.move", json!({"dx": 20, "dy": 10})),
            ("object.scale", json!({"sx": 150, "sy": 150})),
            ("object.scale", json!({"sx": 150, "sy": 60})),
        ] {
            let cosa = format!("{id} {valore} {}", &forma[..45]);
            let esito = comando(&mut apri(&svg), id, &["oa1a1a1a1"], valore.clone());
            let file = dopo(&svg, &esito);
            let di_dentro = &file[file.find("<path").expect("la forma")..];
            assert!(
                di_dentro.contains(r#"transform="matrix("#),
                "{cosa}: {file}"
            );
            for attributo in ["fub:shape=", "fub:geom="] {
                assert!(di_dentro.contains(attributo), "{cosa}: {file}");
            }
            if id == "object.move" {
                let mut attesa = misura_di(&svg, &[1, 0]);
                attesa[0] += 20.0;
                attesa[1] += 10.0;
                attesa[2] += 20.0;
                attesa[3] += 10.0;
                simili(misura_di(&file, &[1, 0]), attesa, &cosa);
            }
        }
    }
}

/// Il primo oggetto portato da `m` nel motore: com'è lì, e il file di dopo.
fn portato(svg: &str, m: Affine, tratti: bool) -> ([f64; 5], String) {
    let mut nel_motore = [0.0; 5];
    let esito = apri(svg)
        .a_mano(|doc, trova| {
            let n = doc.node_mut(trova(&[1]).expect("c'è")).expect("il nodo");
            n.transform(m, vectorcraft_doc::Scaling::from(tratti));
            let r = n.geometric_bounds().expect("un riquadro");
            let spessore = n.appearance.stroke().map_or(0.0, |s| s.width);
            nel_motore = [r.x0, r.y0, r.x1, r.y1, spessore];
        })
        .expect("il cambio");
    (nel_motore, dopo(svg, &esito))
}

fn attributo<'a>(file: &'a str, nome: &str) -> Option<&'a str> {
    let da = file.find(&format!(" {nome}=\""))?;
    file[da..].split('"').nth(1)
}

#[test]
fn un_contorno_che_non_segue_una_scala_grande_si_riapre_spesso_uguale() {
    let rettangolo = r##"  <rect id="oa1a1a1a1" x="1" y="1" width="8" height="8" fill="none" stroke="#000000" stroke-width="2"/>"##;
    for forma in [FRECCIA, rettangolo] {
        for (spessore, scala) in [(1.0, 15.0), (1.0, 250.0), (0.25, 60.0), (2.0, 1.5)] {
            let svg = foglio(&forma.replace(
                r#"stroke-width="2""#,
                &format!(
                    r#"stroke-width="{spessore}" stroke-dasharray="4 3" stroke-dashoffset="1""#
                ),
            ));
            let (_, file) = portato(&svg, Affine::scale(scala), false);
            let cosa = format!("{spessore} x{scala}: {file}");
            assert!((misura(&file)[4] - spessore).abs() < 0.0051, "{cosa}");
            apri(&file)
                .a_mano(|doc, trova| {
                    let n = doc.node(trova(&[1]).expect("c'è")).expect("il nodo");
                    let tratto = n.appearance.stroke().expect("il contorno");
                    let trattini = tratto.dash.as_ref().expect("il tratteggio");
                    for (v, atteso) in trattini
                        .pattern
                        .iter()
                        .chain([&trattini.offset])
                        .zip([4.0, 3.0, 1.0])
                    {
                        assert!((v - atteso).abs() < 0.0051, "{trattini:?} {cosa}");
                    }
                })
                .expect("la prova");
        }
    }
    // Dove due decimali bastano restano due.
    let svg = foglio(FRECCIA);
    let (_, file) = portato(&svg, Affine::scale(1.5), false);
    assert_eq!(attributo(&file, "stroke-width"), Some("1.33"), "{file}");
}

#[test]
fn un_oggetto_nuovo_in_un_gruppo_ingrandito_ha_il_suo_contorno() {
    let svg = foglio(
        r##"  <g id="g1a2b3c4d" transform="scale(250)"><rect id="ob1b1b1b1" x="0" y="0" width="1" height="1" fill="#00ff00"/></g>"##,
    );
    let esito = apri(&svg)
        .a_mano(|doc, trova| {
            let modello = trova(&[1, 0]).expect("il rettangolo");
            let mut nuovo = doc.node(modello).expect("il nodo").clone();
            nuovo.id = doc.alloc_id();
            let stroke = StrokeLayer::new(rosso(), 1.0);
            nuovo.appearance.items = vec![AppearanceItem::Stroke(stroke)];
            doc.insert(trova(&[1]), 1, nuovo).expect("si aggiunge");
        })
        .expect("il cambio");
    let file = dopo(&svg, &esito);
    assert!(
        (misura_di(&file, &[1, 1])[4] - 1.0).abs() < 0.0051,
        "{file}"
    );
}

#[test]
fn una_rotazione_lontano_dall_origine_non_sposta_l_oggetto() {
    let lontano = r##"  <path id="oa1a1a1a1" fub:shape="connector" fub:geom="straight 20050 20100 20150 20140" d="M20050 20100 L20150 20140" fill="none" stroke="#000000" stroke-width="4"/>"##;
    let rettangolo =
        r##"  <rect id="oa1a1a1a1" x="20000" y="20000" width="80" height="80" fill="#00ff00"/>"##;
    for (forma, scarto) in [(lontano, 0.011), (rettangolo, 0.101)] {
        for gira in [
            Affine::rotate(0.7),
            Affine::rotate_about(0.7, Point::new(20100.0, 20120.0)),
        ] {
            let (attesa, file) = portato(&foglio(forma), gira, true);
            let letta = misura(&file);
            for (x, y) in attesa.iter().zip(letta) {
                assert!((x - y).abs() < scarto, "{attesa:?} {letta:?} {file}");
            }
        }
    }
    // Un foglio comune ha i quattro decimali di sempre.
    let vicino = rettangolo.replace("20000", "300");
    let (_, file) = portato(&foglio(&vicino), Affine::rotate(0.7), true);
    assert_eq!(
        attributo(&file, "transform"),
        Some("matrix(0.7648 0.6442 -0.6442 0.7648 0 0)")
    );
}

#[test]
fn una_linea_a_spessore_variabile_girata_piu_volte_non_cresce() {
    let curva = r##"  <path id="oc3c3c3c3" fub:shape="width" fub:geom="butt miter 0 5 5 0.25 20 20 1 5 5 M100 200 C150 100 250 100 300 200" d="M100 205 L300 205 L300 195 Z" fill="#000000"/>"##;
    let gira = ("object.rotate", json!({"angle": 7}));
    let scala = ("object.scale", json!({"sx": 110, "sy": 95}));
    // Un colore diverso riscrive la linea intera ogni volta; girata cambia la sola `transform`.
    for (forma, (id, valore), sola) in [
        (linea_a_profilo(""), gira.clone(), true),
        (foglio(curva), gira, true),
        (linea_a_profilo(""), scala, false),
    ] {
        let mut file = forma.clone();
        let mut misure = Vec::new();
        for _ in 0..14 {
            let mut d = apri(&file);
            let esito = comando(&mut d, id, &["oc3c3c3c3"], valore.clone());
            file = dopo(&file, &esito);
            assert_eq!(attributo(&file, "fub:shape"), Some("width"), "{file}");
            misure.push(attributo(&file, "fub:geom").expect("la geometria").len());
        }
        if sola {
            assert_eq!(
                attributo(&file, "fub:geom"),
                attributo(&forma, "fub:geom"),
                "{file}"
            );
        }
        assert!(misure[13] <= misure[0] + 20, "{id} {misure:?} {file}");
    }
}

#[test]
fn un_oggetto_spostato_in_un_gruppo_velato_resta_pieno() {
    let svg = foglio(
        r##"  <g id="g1a2b3c4d" fill-opacity="0.3" stroke-opacity="0.4"><rect id="ob1b1b1b1" x="1" y="1" width="8" height="8" fill="#00ff00" stroke="#00ff00"/></g>
  <rect id="oa1a1a1a1" x="100" y="1" width="8" height="8" fill="#0000ff" stroke="#000000"/>
  <g id="g2a2b3c4d"><rect id="oc1c1c1c1" x="50" y="1" width="8" height="8" fill="#0000ff" stroke="#000000"/><rect id="od1d1d1d1" x="70" y="1" width="8" height="8" fill="#0000ff" fill-opacity="0.6"/></g>"##,
    );
    let opacita = |doc: &vectorcraft_doc::Document| {
        let mut viste = Vec::new();
        doc.walk(&mut |n: &vectorcraft_doc::Node| {
            let di = |f: Option<f32>| f.unwrap_or(-1.0);
            if n.children().is_none() && n.name.as_deref() != Some("fub-paper") {
                viste.push([
                    di(n.appearance.fill().map(|f| f.opacity)),
                    di(n.appearance.stroke().map(|s| s.opacity)),
                ]);
            }
        });
        viste
    };
    // Da dove, dentro a chi (`None`: il livello), se cambia anche il colore.
    type Caso<'a> = (&'a [usize], Option<&'a [usize]>, bool);
    let casi: [Caso<'_>; 6] = [
        (&[2], Some(&[1]), false),
        (&[2], Some(&[1]), true),
        (&[3], Some(&[1]), false),
        (&[3, 1], Some(&[1]), false),
        (&[1, 0], None, false),
        (&[1, 0], None, true),
    ];
    for (da, a, colora) in casi {
        let mut attese = Vec::new();
        let mut d = apri(&svg);
        let esito = d
            .a_mano(|doc, trova| {
                let livello = trova(&[2]).and_then(|n| doc.parent_of(n));
                let mut n = (*doc.remove(trova(da).expect("c'è")).expect("si toglie")).clone();
                if colora {
                    n.appearance.fill_mut().expect("il fondo").paint = rosso();
                }
                let dove = a.map_or(livello, trova);
                doc.insert(dove, 1, n).expect("si mette");
                attese = opacita(doc);
            })
            .expect("il cambio");
        let file = dopo(&svg, &esito);
        apri(&file)
            .a_mano(|doc, _| assert_eq!(opacita(doc), attese, "{da:?} {a:?} {file}"))
            .expect("la prova");
        // Annulla rimette il testo di prima, e il gesto si rifà uguale.
        d.sincronizza(DrawingSync {
            revision: d.revisione() + 1,
            change: DrawingChange::Text { text: svg.clone() },
        })
        .expect("il testo passa");
        assert!(d.aspetta_il_reimport(Duration::from_secs(30)));
        let esito = comando(&mut d, "object.move", &["oa1a1a1a1"], json!({"dx": 5}));
        assert!(!dopo(&svg, &esito).contains("opacity=\"1\""));
    }
}

#[test]
fn un_testo_bloccato_resta_bloccato_quando_si_riscrive_il_suo_gruppo() {
    let bloccati = |doc: &vectorcraft_doc::Document| {
        let mut testi = Vec::new();
        doc.walk(&mut |n: &vectorcraft_doc::Node| {
            if matches!(n.kind, NodeKind::Text(_)) {
                testi.push((n.id, n.locked));
            }
        });
        testi
    };
    let di_fub = r#"<tspan x="5">Ciao</tspan>"#;
    for (scritto, sblocca) in [(di_fub, false), (di_fub, true), ("Ciao", false)] {
        let svg = foglio(&format!(
            r##"  <g id="g1a2b3c4d"><rect id="ob1b1b1b1" x="1" y="1" width="8" height="8" fill="#00ff00"/><text id="ot1d1d1d1" fub:locked="true" x="5" y="50" font-size="12">{scritto}</text></g>"##,
        ));
        let esito = apri(&svg)
            .a_mano(|doc, trova| {
                let testi = bloccati(doc);
                assert!(matches!(testi[..], [(_, true)]), "{scritto} {testi:?}");
                if sblocca {
                    doc.node_mut(testi[0].0).expect("il testo").locked = false;
                }
                let g = doc.node_mut(trova(&[1]).expect("il gruppo")).expect("c'è");
                g.appearance
                    .items
                    .push(AppearanceItem::Fill(FillLayer::new(rosso())));
            })
            .expect("il cambio");
        let file = dopo(&svg, &esito);
        apri(&file)
            .a_mano(|doc, _| {
                let testi = bloccati(doc);
                assert!(
                    matches!(testi[..], [(_, b)] if b != sblocca),
                    "{scritto} {testi:?} {file}"
                );
            })
            .expect("la prova");
    }
}
