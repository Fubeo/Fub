//! Un gruppo ritagliato che Fub riscrive intero tiene ciò che il motore non
//! sa dei suoi pezzi (`src/resto.rs`): la classe, i nomi di un altro
//! programma, i commenti. Nessun pezzo cambia posto, e un connettore, un
//! poligono e una stella restano tali.

#![cfg(feature = "completo")]

use crate::common::applica::applica;
use crate::common::ops_di;
use crate::ritagli::{comando, motore};
use fub_abi::DrawingRefusal;
use fub_disegno::motore::Disegno;
use serde_json::{json, Value};

const TESTA: &str = r##"<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" viewBox="0 0 400 300" width="400" height="300"><rect id="fub-paper" fub:role="paper" x="0" y="0" width="400" height="300" fill="#ffffff"/><defs id="fub-defs"><clipPath id="r1c1c1c1c" fub:role="private" clipPathUnits="userSpaceOnUse"><path id="r2c2c2c2c" d="M20 20 L320 20 L320 120 L20 120 Z"/></clipPath></defs>"##;

const A: &str = r##"<rect id="oa1a1a1a1" x="20" y="20" width="40" height="30" fill="#ff0000"/>"##;
const B: &str = r##"<rect id="ob2b2b2b2" x="200" y="20" width="40" height="30" fill="#00ff00"/>"##;
const FORME: &str = r##"<path id="oc3c3c3c3" fub:shape="connector" fub:geom="straight 60 35 200 35" fub:from="oa1a1a1a1 right" fub:to="ob2b2b2b2 left" d="M60 35 L200 35" fill="none" stroke="#000000" stroke-width="2"/><path id="od4d4d4d4" fub:shape="polygon" fub:geom="100 60 20 6 0 0" d="M100 40 L117.32 50 L117.32 70 L100 80 L82.68 70 L82.68 50 Z" fill="#0000ff"/><path id="oe5e5e5e5" fub:shape="star" fub:geom="160 60 20 5 0.6 0 0" d="M160 40 L165.88 51.91 L179.02 53.82 L169.51 63.09 L171.76 76.18 L160 70 L148.24 76.18 L150.49 63.09 L140.98 53.82 L154.12 51.91 Z" fill="#0000ff"/>"##;

fn foglio(dentro: &str) -> String {
    format!(r##"{TESTA}<g id="g1a2b3c4d" clip-path="url(#r1c1c1c1c)">{dentro}</g></svg>"##)
}

/// Il disegno `svg` dopo il comando `id` su `scelto`.
fn fatto(svg: &str, id: &str, scelto: &str, valore: Value) -> String {
    let ds = motore();
    let (mut d, _) = Disegno::apri_con(&ds, svg).expect("si apre");
    let esito = comando(&mut d, id, &[scelto], valore);
    assert!(esito.refused.is_none(), "{id}: {esito:?} {svg}");
    applica(svg, &ops_di(&esito)).expect("si applica")
}

/// `svg` riscritto tre volte: dal disegno, e dal corpo appena scritto.
fn riscritti(svg: &str) -> Vec<String> {
    let mut fuori = Vec::new();
    let mut testo = svg.to_string();
    for (id, valore) in [
        ("object.setProps", json!({"opacity": 50})),
        ("object.setProps", json!({"opacity": 30})),
        ("effect.apply", json!({"effect": "stylize.dropShadow"})),
    ] {
        testo = fatto(&testo, id, "g1a2b3c4d", valore);
        assert!(testo.contains("<metadata"), "{testo}");
        fuori.push(testo.clone());
    }
    fuori
}

/// I pezzi del gruppo riscritto, com'è scritto ciò che sta nel suo ritaglio.
fn pezzi(testo: &str) -> &str {
    let ritaglio = testo.find("</clipPath></defs><g id=").expect(testo);
    let da = testo[ritaglio..].find(" clip-path=").expect(testo) + ritaglio;
    let da = testo[da..].find('>').unwrap() + da + 1;
    let mut aperti = 1;
    let mut i = da;
    while let Some(k) = testo[i..].find('<') {
        i += k;
        let resto = &testo[i..];
        if resto.starts_with("</g>") {
            aperti -= 1;
            if aperti == 0 {
                return &testo[da..i];
            }
        } else if resto.starts_with("<g") && !resto[..resto.find('>').unwrap()].ends_with('/') {
            aperti += 1;
        }
        i += 1;
    }
    panic!("il gruppo non si chiude: {testo}");
}

/// Controlla che riscritto `dentro` diventi `atteso`, ogni volta.
fn diventa(dentro: &str, atteso: &str) {
    for (volta, testo) in riscritti(&foglio(dentro)).iter().enumerate() {
        assert_eq!(pezzi(testo), atteso, "la volta {volta}: {testo}");
    }
}

#[test]
fn la_classe_e_i_commenti_restano_al_loro_posto() {
    diventa(
        &format!(
            r##"<!-- uno -->{A}<!-- due --><!-- tre --><rect id="oc3c3c3c3" class="mia tua" role="img" aria-label="Blu &amp; blu" x="80" y="20" width="40" height="30" fill="#0000ff"/>{B}"##
        ),
        &format!(
            r##"<!-- uno -->{A}<!-- due --><!-- tre --><rect id="oc3c3c3c3" x="80" y="20" width="40" height="30" fill="#0000ff" class="mia tua" role="img" aria-label="Blu &amp; blu"/>{B}"##
        ),
    );
    // Anche dentro un gruppo che la scena non legge.
    diventa(
        &format!(
            r##"{A}<g id="gc3c3c3c3" class="k"><!-- x --><rect id="oc3c3c3c3" class="z" x="80" y="20" width="40" height="30" fill="#0000ff"/><!-- y --></g>{B}"##
        ),
        &format!(
            r##"{A}<g id="gc3c3c3c3" class="k"><!-- x --><rect id="oc3c3c3c3" x="80" y="20" width="40" height="30" fill="#0000ff" class="z"/><!-- y --></g>{B}"##
        ),
    );
    // In fondo al gruppo, e in un testo: una volta sola.
    let testo = r##"<text id="oc3c3c3c3" x="30" y="60" font-family="sans-serif" font-size="20" fill="#0000ff"><!-- nel testo --><tspan x="30" dy="0">Ciao</tspan></text>"##;
    for t in riscritti(&foglio(&format!("{A}{testo}{B}<!-- fine -->"))) {
        for nota in ["<!-- nel testo -->", "<!-- fine -->"] {
            assert_eq!(t.matches(nota).count(), 1, "{nota}: {t}");
        }
    }
}

/// Il motore chiama un pezzo col nome che gli ha dato un altro programma, o
/// non sa come chiamarlo: il posto fra i fratelli dice quale elemento è.
#[test]
fn un_pezzo_col_nome_di_un_altro_programma_tiene_il_suo_id() {
    diventa(
        &format!(
            r##"{A}<rect id="oc3c3c3c3" inkscape:label="Casa" x="80" y="20" width="40" height="30" fill="#0000ff"/><rect id="oc4c4c4c4" data-name="Mio" x="120" y="20" width="40" height="30" fill="#0000ff"/>{B}"##
        ),
        &format!(
            r##"{A}<rect id="oc3c3c3c3" x="80" y="20" width="40" height="30" fill="#0000ff" inkscape:label="Casa"/><rect id="oc4c4c4c4" x="120" y="20" width="40" height="30" fill="#0000ff" data-name="Mio"/>{B}"##
        ),
    );
    // Senza un id ne prende uno, e poi lo tiene.
    let svg = foglio(&format!(
        r##"{A}<rect class="k" x="80" y="20" width="40" height="30" fill="#0000ff"><title>T</title></rect>{B}"##
    ));
    let volte = riscritti(&svg);
    let suo = pezzi(&volte[0]);
    assert!(
        suo.contains(r##" fill="#0000ff" class="k"><title>T</title></rect>"##),
        "{suo}"
    );
    for t in &volte {
        assert_eq!(pezzi(t), suo, "{t}");
    }
}

#[test]
fn un_pezzo_nascosto_e_una_guida_restano_dove_sono() {
    let nascosto = r##"<rect id="oc3c3c3c3" x="80" y="20" width="40" height="30" fill="#0000ff" display="none"/>"##;
    let dentro = |attr: &str| {
        format!(
            r##"{nascosto}{A}<g id="gc4c4c4c4" {attr}><title>Via</title><rect id="oc4c4c4c4" x="90" y="20" width="40" height="30" fill="#0000ff"/></g>{B}"##
        )
    };
    diventa(
        &dentro(r##"display="none" class="k""##),
        &dentro(r##"class="k" display="none""##),
    );
    // Senza un id non sparisce.
    let senza = nascosto.replace(r##" id="oc3c3c3c3""##, "");
    for t in riscritti(&foglio(&format!("{A}{senza}{B}"))) {
        let suoi = pezzi(&t);
        let (prima, dopo) = suoi.split_once(r##" display="none"/>"##).expect(suoi);
        assert!(prima.starts_with(A) && dopo == B, "{t}");
    }
    let guida = r##"<path id="oc3c3c3c3" fub:guide="true" display="none" d="M80 20 L80 90" fill="none" stroke="#0000ff"/>"##;
    for t in riscritti(&foglio(&format!("{A}{guida}{B}"))) {
        let suoi = pezzi(&t);
        let mezzo = suoi.strip_prefix(A).and_then(|r| r.strip_suffix(B));
        let mezzo = mezzo.expect(suoi);
        assert!(
            mezzo.contains(r##" id="oc3c3c3c3""##)
                && mezzo.ends_with(r##" fub:guide="true" display="none"/>"##),
            "{t}"
        );
    }
}

#[test]
fn un_connettore_un_poligono_e_una_stella_restano_tali() {
    let dentro = format!("{A}{FORME}{B}");
    diventa(&dentro, &dentro);
}

/// I corpi scritti prima hanno i pezzi nascosti in fondo e le forme coi loro
/// tag: i pezzi si riconoscono, e tengono gli id.
#[test]
fn i_pezzi_di_un_corpo_di_prima_si_riconoscono() {
    let forme = include_str!("famiglie/tracciati/corpo-di-prima-forme.svg");
    assert!(forme.contains("<polygon id=\"oe5e5e5e5\""));
    let nuovo = fatto(
        forme,
        "object.setProps",
        "g1a2b3c4d",
        json!({"opacity": 30}),
    );
    assert_eq!(pezzi(&nuovo), format!("{A}{FORME}{B}"));

    let nascosto = include_str!("famiglie/tracciati/corpo-di-prima-nascosto.svg");
    let suo = r##"<rect id="oc3c3c3c3" x="80" y="20" width="40" height="30" fill="#0000ff" display="none"/>"##;
    assert!(nascosto.contains(&format!("{B}</g>{suo}</g>")));
    let nuovo = fatto(
        nascosto,
        "object.setProps",
        "g1a2b3c4d",
        json!({"opacity": 30}),
    );
    assert_eq!(pezzi(&nuovo), format!("{A}{suo}{B}"));
}

/// Il motore non porta una forma senza pittura né un gruppo vuoto: riscrivere
/// il gruppo li perderebbe, e il gesto si rifiuta.
#[test]
fn un_gruppo_con_un_pezzo_che_il_motore_non_porta_non_si_riscrive() {
    let ds = motore();
    for pezzo in [
        r##"<rect id="oc3c3c3c3" x="80" y="20" width="40" height="30" fill="none"/>"##,
        r##"<g id="gc3c3c3c3"><title>Vuoto</title></g>"##,
    ] {
        let svg = foglio(&format!("{A}{pezzo}{B}"));
        let (mut d, _) = Disegno::apri_con(&ds, &svg).expect("si apre");
        let esito = comando(
            &mut d,
            "object.setProps",
            &["g1a2b3c4d"],
            json!({"opacity": 50}),
        );
        assert_eq!(esito.refused, Some(DrawingRefusal::Unmapped), "{pezzo}");
        // Un pezzo si ritocca sul posto, e gli altri restano com'erano.
        let dopo = fatto(
            &svg,
            "paint.setFill",
            "oa1a1a1a1",
            json!({"color": "#123456"}),
        );
        assert_eq!(dopo, svg.replace("#ff0000", "#123456"));
    }
}

/// La copia di un gruppo ha i suoi id, le classi e i commenti; tolta la
/// maschera, i pezzi con la loro classe e il testo ci sono ancora.
#[test]
fn copiato_o_senza_maschera_il_gruppo_tiene_i_pezzi() {
    let classe = r##"<!-- nota --><rect id="oc3c3c3c3" class="mia" x="80" y="20" width="40" height="30" fill="#0000ff"/><text id="od4d4d4d4" x="30" y="60" font-family="sans-serif" font-size="20" fill="#0000ff"><tspan x="30" dy="0">Ciao</tspan></text>"##;
    let svg = foglio(&format!("{A}{classe}{B}"));
    let riscritto = riscritti(&svg).swap_remove(1);
    let doppio = fatto(&riscritto, "edit.duplicate", "g1a2b3c4d", json!(null));
    assert_eq!(doppio.matches(r##" class="mia""##).count(), 2, "{doppio}");
    assert_eq!(doppio.matches(r##" id="oc3c3c3c3""##).count(), 1);

    let libero = fatto(
        &riscritto,
        "object.clippingMask.release",
        "g1a2b3c4d",
        json!(null),
    );
    for uno in [
        r##" id="oa1a1a1a1""##,
        r##" id="oc3c3c3c3""##,
        r##" id="ob2b2b2b2""##,
    ] {
        assert_eq!(libero.matches(uno).count(), 1, "{uno}: {libero}");
    }
    // Il corpo ha i contorni delle lettere, la ricetta le parole.
    let (_, ricetta) = libero.split_once(" v=\"1\">").expect(&libero);
    let ricetta = ricetta.split_once('<').unwrap().0;
    let ricetta = vectorcraft_svg::base64_decode(ricetta).expect("è base64");
    assert!(String::from_utf8(ricetta)
        .unwrap()
        .contains(r##""text":"Ciao""##));
}
