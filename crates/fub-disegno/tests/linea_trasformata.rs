//! Una `<line>` scalata, ruotata o riflessa, da sola o in un gruppo: i suoi
//! due punti non fissano una matrice sola, ma la `transform` che si scrive li
//! porta dove li mette il motore, e lo spessore è quello del motore.

#![cfg(feature = "completo")]

use crate::common::applica::applica;
use crate::ritagli::{apri, comando, motore, un_passo};
use fub_disegno::motore::Disegno;
use serde_json::{json, Value};
use vectorcraft_doc::{Node, NodeKind};

const LINEE: [(&str, [f64; 4]); 3] = [
    ("orizzontale", [10.0, 50.0, 110.0, 50.0]),
    ("verticale", [60.0, 20.0, 60.0, 90.0]),
    ("obliqua", [10.0, 50.0, 110.0, 90.0]),
];

fn linea(id: &str, [x1, y1, x2, y2]: [f64; 4]) -> String {
    format!(
        r##"<line id="{id}" x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="#000000" stroke-width="2"/>"##
    )
}

fn foglio(dentro: &str) -> String {
    format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" viewBox="0 0 400 300" width="400" height="300"><rect id="fub-paper" fub:role="paper" x="0" y="0" width="400" height="300" fill="#ffffff"/>{dentro}</svg>"##
    )
}

/// Le linee del motore: i punti e lo spessore del contorno.
fn linee(d: &mut Disegno) -> Vec<[f64; 5]> {
    let mut fuori = Vec::new();
    d.a_mano(|doc, _| {
        doc.walk(&mut |n: &Node| {
            let NodeKind::Path { path, .. } = &n.kind else {
                return;
            };
            let [s] = &path.subpaths[..] else { return };
            if let [a, b] = &s.anchors[..] {
                let w = n.appearance.stroke().map_or(0.0, |s| s.width);
                fuori.push([a.p.x, a.p.y, b.p.x, b.p.y, w]);
            }
        });
    })
    .expect("si legge");
    fuori
}

fn prova(nome: &str, svg: &str, scelto: &str, id: &str, valore: &Value) {
    let ds = motore();
    let mut d = apri(&ds, svg);
    let esito = comando(&mut d, id, &[scelto], valore.clone());
    assert!(esito.refused.is_none(), "{nome} {id} {valore}: {esito:?}");
    let dopo = applica(svg, &un_passo(&esito)).expect("si applica");
    assert!(dopo.contains("<line "), "{nome}: resta una linea: {dopo}");
    let attese = attese(svg, id, valore);
    let riaperte = linee(&mut apri(&ds, &dopo));
    assert_eq!(attese.len(), riaperte.len(), "{nome}: {dopo}");
    for (a, r) in attese.iter().zip(&riaperte) {
        for (x, y) in a.iter().zip(r) {
            assert!(
                (x - y).abs() < 0.02,
                "{nome} {id}: {a:?} contro {r:?}: {dopo}"
            );
        }
    }
}

/// Le stesse linee trasformate dal conto, attorno al centro del loro riquadro;
/// lo spessore non segue la scala, come di serie.
fn attese(svg: &str, id: &str, valore: &Value) -> Vec<[f64; 5]> {
    let prima = linee(&mut apri(&motore(), svg));
    let (xs, ys): (Vec<f64>, Vec<f64>) = prima
        .iter()
        .flat_map(|l| [(l[0], l[1]), (l[2], l[3])])
        .unzip();
    let mezzo = |v: &[f64]| {
        let (a, b) = v
            .iter()
            .fold((f64::MAX, f64::MIN), |(a, b), x| (a.min(*x), b.max(*x)));
        (a + b) / 2.0
    };
    let (cx, cy) = (mezzo(&xs), mezzo(&ys));
    let m: [f64; 4] = if id == "object.scale" {
        let s = |k: &str| valore[k].as_f64().unwrap() / 100.0;
        let (sx, sy) = (s("sx"), s("sy"));
        [sx, 0.0, 0.0, sy]
    } else {
        // Il verso degli angoli del comando: antiorario sullo schermo.
        let (seno, coseno) = valore["angle"].as_f64().unwrap().to_radians().sin_cos();
        [coseno, -seno, seno, coseno]
    };
    let porta = |x: f64, y: f64| {
        let (x, y) = (x - cx, y - cy);
        [cx + m[0] * x + m[2] * y, cy + m[1] * x + m[3] * y]
    };
    prima
        .iter()
        .map(|l| {
            let ([a, b], [c, d]) = (porta(l[0], l[1]), porta(l[2], l[3]));
            [a, b, c, d, l[4]]
        })
        .collect()
}

#[test]
fn una_linea_si_scala_e_si_ruota_da_sola_e_in_un_gruppo() {
    let gesti = [
        ("object.scale", json!({"sx": 200, "sy": 200})),
        ("object.scale", json!({"sx": 200, "sy": 50})),
        ("object.rotate", json!({"angle": 30})),
    ];
    for (nome, punti) in LINEE {
        let sola = foglio(&linea("oa1a1a1a1", punti));
        let gruppo = foglio(&format!(
            r#"<g id="g1a2b3c4d" transform="translate(20 10)">{}{}</g>"#,
            linea("oa1a1a1a1", punti),
            linea("ob1b1b1b1", [150.0, 50.0, 180.0, 50.0])
        ));
        for (id, valore) in &gesti {
            prova(nome, &sola, "oa1a1a1a1", id, valore);
            prova(
                &format!("{nome} nel gruppo"),
                &gruppo,
                "g1a2b3c4d",
                id,
                valore,
            );
        }
    }
}
