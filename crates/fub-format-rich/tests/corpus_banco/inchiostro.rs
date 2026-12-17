//! Gli appunti del sopralluogo con l'inchiostro di Fub: un cerchio a penna
//! stilografica davanti al testo e un tratto d'evidenziatore. L'inchiostro lo
//! scrive Fub stesso, con il salvataggio della proiezione (l'estensione dei
//! tratti di T10): così il file è quello che l'editor si troverà davanti.

use base64::Engine;
use fub_format_rich::projection::{
    AtomKind, Block, InkLine, InkShape, Inline, Place, PlaceWrap, Projection,
};
use fub_format_rich::{open, save, Codec, Saved};

use super::pacchetto::{docx, png, Parts, Props};
use super::testo::*;

fn base() -> Vec<u8> {
    let mut body = String::new();
    body.push_str(&h(1, "Sopralluogo nella sala grande"));
    body.push_str(&para(
        "Martedì 17 novembre, con lo studio Fontana. Le misure sono prese a mano sulla pianta; qui sotto gli appunti in bella.",
    ));
    for item in [
        "Parete lunga: 14,20 m; «Le barche» va al centro, a 1,60 m da terra.",
        "La finestra a est va schermata: la luce del mattino arriva fino alla terza campata.",
        "Le prese sono solo sul lato corto: servono due prolunghe per i faretti.",
    ] {
        body.push_str(&li(1, 0, &t(item)));
    }
    body.push_str(&para("Da rivedere a gennaio, con le didascalie."));
    body.push_str(&section("", "", ""));
    docx(&Parts {
        body,
        props: Props {
            title: "Sopralluogo",
            ..Props::default()
        },
        ..Parts::default()
    })
}

/// Un atomo d'inchiostro `w`×`h` punti, davanti al testo in (`x`, `y`).
fn ink(label: &str, (w, h): (f32, f32), (x, y): (f32, f32), stroke: InkLine) -> Inline {
    Inline::Atom {
        ins: None,
        del: None,
        k: None,
        kind: AtomKind::Ink,
        label: label.into(),
        w: Some(w),
        h: Some(h),
        data: Some(base64::engine::general_purpose::STANDARD.encode(png(w as u32, h as u32))),
        note: None,
        end: false,
        toc: None,
        comment: None,
        ink: Some(InkShape {
            strokes: vec![stroke],
        }),
        svg: None,
        float: Some(Place {
            wrap: PlaceWrap::Front,
            x,
            y,
        }),
    }
}

/// Un cerchio un po' storto, come lo traccia una mano: 25 punti, la
/// pressione che cresce e cala.
fn loop_stroke() -> InkLine {
    let mut xy = Vec::new();
    let mut pressure = Vec::new();
    for n in 0..=24 {
        let a = n as f32 / 24.0 * std::f32::consts::TAU + 0.3;
        let wobble = 1.0 + 0.04 * (3.0 * a).sin();
        xy.push((60.0 + 56.0 * a.cos() * wobble).round());
        xy.push((20.0 + 17.0 * a.sin() * wobble).round());
        pressure.push(
            ((0.35 + 0.4 * (n as f32 / 24.0 * std::f32::consts::PI).sin()) * 100.0).round() / 100.0,
        );
    }
    InkLine {
        color: "#c0392b".into(),
        width: 2.0,
        hl: false,
        xy,
        p: pressure,
        pen: Some("fountain".into()),
    }
}

fn highlighter_stroke() -> InkLine {
    InkLine {
        color: "#ffe66b".into(),
        width: 12.0,
        hl: true,
        xy: vec![0.0, 6.0, 90.0, 7.0, 180.0, 6.0],
        p: Vec::new(),
        pen: None,
    }
}

pub fn inchiostro() -> Vec<u8> {
    let file = base();
    let opened = open(Codec::Docx, &file).expect("gli appunti si aprono");
    assert_eq!(opened.readonly, None, "gli appunti si scrivono");
    let mut projection = Projection::from_json(&opened.projection).unwrap();
    let mut add = |index: usize, atom: Inline| match &mut projection.blocks[index] {
        Block::Para(para) => para.c.push(atom),
        Block::Table(_) => panic!("il blocco {index} è una tabella"),
    };
    add(
        1,
        ink(
            "Cerchio a mano",
            (120.0, 40.0),
            (250.0, -8.0),
            loop_stroke(),
        ),
    );
    add(
        3,
        ink(
            "Evidenziato",
            (180.0, 12.0),
            (36.0, 2.0),
            highlighter_stroke(),
        ),
    );
    match save(Codec::Docx, &file, &projection.to_json().unwrap()).expect("l'inchiostro si salva") {
        Saved::Bytes(bytes) => bytes,
        Saved::Unchanged => panic!("l'inchiostro non ha cambiato niente"),
    }
}
