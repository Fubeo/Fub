use super::*;
use kurbo::{Line, Rect as KRect};
use std::io::Cursor;
use wordcraft_metafile::write::{Op, Pen};

/// Un disegno di 72 × 36 punti: un quadrato rosso a sinistra e una linea blu
/// larga 2 punti a metà altezza della metà destra.
fn ops() -> Vec<Op> {
    vec![
        Op::Fill {
            path: KRect::new(0.0, 0.0, 36.0, 36.0).to_path(0.1),
            even_odd: false,
            rgb: [255, 0, 0],
        },
        Op::Stroke {
            path: Line::new((40.0, 18.0), (70.0, 18.0)).to_path(0.1),
            pen: Pen {
                rgb: [0, 0, 255],
                width: 2.0,
                cap: wordcraft_metafile::Cap::Flat,
                join: wordcraft_metafile::Join::Miter,
                miter: 10.0,
                dash: None,
            },
        },
    ]
}

const REGION: KRect = KRect::new(0.0, 0.0, 72.0, 36.0);

fn emf() -> Vec<u8> {
    wordcraft_metafile::write::emf(&ops(), REGION, "Fub", "prova").unwrap()
}

fn png(bytes: &[u8]) -> image::RgbaImage {
    assert_eq!(&bytes[..8], b"\x89PNG\r\n\x1a\n", "non è un PNG");
    image::load_from_memory_with_format(bytes, image::ImageFormat::Png)
        .unwrap()
        .into_rgba8()
}

fn later() -> Instant {
    Instant::now() + RENDITION_DEADLINE
}

fn tiff(width: u32, height: u32, rgba: Vec<u8>) -> Vec<u8> {
    let mut out = Cursor::new(Vec::new());
    image::DynamicImage::ImageRgba8(image::RgbaImage::from_raw(width, height, rgba).unwrap())
        .write_to(&mut out, image::ImageFormat::Tiff)
        .unwrap();
    out.into_inner()
}

#[test]
fn un_emf_si_disegna_a_due_pixel_per_pixel_css() {
    let image = png(&render_png(&emf(), later()).unwrap());
    // 72 × 36 punti a 8/3 di pixel per punto.
    assert_eq!(image.dimensions(), (192, 96));
    assert_eq!(image.get_pixel(48, 48).0, [255, 0, 0, 255], "il quadrato");
    assert_eq!(image.get_pixel(150, 48).0, [0, 0, 255, 255], "la linea");
    assert_eq!(
        image.get_pixel(150, 10).0[3],
        0,
        "fuori dal disegno è trasparente"
    );
}

#[test]
fn un_wmf_si_disegna_come_l_emf() {
    let wmf = wordcraft_metafile::write::wmf(&ops(), REGION)
        .unwrap()
        .bytes;
    let image = png(&render_png(&wmf, later()).unwrap());
    assert_eq!(image.dimensions(), (192, 96));
    assert_eq!(image.get_pixel(48, 48).0, [255, 0, 0, 255]);
    assert_eq!(image.get_pixel(150, 48).0, [0, 0, 255, 255]);
}

#[test]
fn un_disegno_enorme_sta_nel_lato_massimo() {
    let ops = vec![Op::Fill {
        path: KRect::new(0.0, 0.0, 10_000.0, 100.0).to_path(0.1),
        even_odd: false,
        rgb: [0, 128, 0],
    }];
    let emf =
        wordcraft_metafile::write::emf(&ops, KRect::new(0.0, 0.0, 10_000.0, 100.0), "Fub", "")
            .unwrap();
    let image = png(&render_png(&emf, later()).unwrap());
    // Il lato lungo al tetto, l'altro in proporzione.
    assert_eq!(image.dimensions(), (RENDITION_MAX_SIDE, 41));
    assert_eq!(image.get_pixel(2000, 20).0, [0, 128, 0, 255]);
}

/// Un WMF piazzabile scritto a mano (il writer non scrive testo): un pollice
/// per mezzo, 1440 unità per pollice, con «MMMM» in nero alto 20 punti.
fn wmf_with_text() -> Vec<u8> {
    let mut records: Vec<u8> = Vec::new();
    let record = |out: &mut Vec<u8>, function: u16, params: &[u8]| {
        assert_eq!(params.len() % 2, 0);
        let words = 3 + params.len() as u32 / 2;
        out.extend_from_slice(&words.to_le_bytes());
        out.extend_from_slice(&function.to_le_bytes());
        out.extend_from_slice(params);
    };
    // CREATEFONTINDIRECT: alto -400 (il corpo), peso 400, "Arial".
    let mut font = Vec::new();
    for v in [-400i16, 0, 0, 0, 400] {
        font.extend_from_slice(&v.to_le_bytes());
    }
    font.extend_from_slice(&[0, 0, 0, 0, 0, 0, 0, 0]);
    let mut face = [0u8; 32];
    face[..5].copy_from_slice(b"Arial");
    font.extend_from_slice(&face);
    record(&mut records, 0x02FB, &font);
    record(&mut records, 0x012D, &0u16.to_le_bytes()); // SELECTOBJECT
    record(&mut records, 0x0209, &0u32.to_le_bytes()); // SETTEXTCOLOR nero
    record(&mut records, 0x0102, &1u16.to_le_bytes()); // SETBKMODE trasparente
    let mut text = Vec::new();
    text.extend_from_slice(&4u16.to_le_bytes());
    text.extend_from_slice(b"MMMM");
    text.extend_from_slice(&100i16.to_le_bytes()); // y
    text.extend_from_slice(&100i16.to_le_bytes()); // x
    record(&mut records, 0x0521, &text); // TEXTOUT
    record(&mut records, 0x0000, &[]); // EOF

    let mut out = Vec::new();
    let mut placeable = Vec::new();
    placeable.extend_from_slice(&0x9AC6_CDD7u32.to_le_bytes());
    for v in [0u16, 0, 0, 1440, 720, 1440, 0, 0] {
        placeable.extend_from_slice(&v.to_le_bytes());
    }
    let checksum = placeable
        .chunks_exact(2)
        .fold(0u16, |x, w| x ^ u16::from_le_bytes([w[0], w[1]]));
    out.extend_from_slice(&placeable);
    out.extend_from_slice(&checksum.to_le_bytes());
    let total_words = 9 + records.len() as u32 / 2;
    for v in [1u16, 9, 0x0300] {
        out.extend_from_slice(&v.to_le_bytes());
    }
    out.extend_from_slice(&total_words.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&28u32.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes());
    out.extend_from_slice(&records);
    out
}

#[test]
fn il_testo_di_un_wmf_si_disegna_coi_caratteri_di_wordcraft() {
    let image = png(&render_png(&wmf_with_text(), later()).unwrap());
    assert_eq!(image.dimensions(), (192, 96));
    // Le lettere stanno sotto e a destra di (100, 100) unità, cioè di circa
    // 13 pixel: qualcosa di scuro c'è, e l'angolo in basso a destra è vuoto.
    let ink = (13..90)
        .flat_map(|y| (13..190).map(move |x| (x, y)))
        .filter(|&(x, y)| {
            let [r, g, b, a] = image.get_pixel(x, y).0;
            a > 128 && r < 64 && g < 64 && b < 64
        })
        .count();
    assert!(ink > 100, "le lettere mancano: {ink} pixel scuri");
    assert_eq!(image.get_pixel(191, 95).0[3], 0);
}

#[test]
fn un_tiff_diventa_un_png_con_gli_stessi_pixel() {
    let pixels = vec![
        255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, //
        0, 0, 0, 0, 255, 255, 255, 255, 10, 20, 30, 128,
    ];
    let image = png(&render_png(&tiff(3, 2, pixels.clone()), later()).unwrap());
    assert_eq!(image.dimensions(), (3, 2));
    assert_eq!(image.get_pixel(0, 0).0, [255, 0, 0, 255]);
    assert_eq!(image.get_pixel(1, 1).0, [255, 255, 255, 255]);
    assert_eq!(image.get_pixel(0, 1).0[3], 0);
    // Un pixel mezzo trasparente torna com'era, a meno dell'arrotondamento
    // dell'alfa premoltiplicato.
    let [r, g, b, a] = image.get_pixel(2, 1).0;
    assert_eq!(a, 128);
    assert!(r.abs_diff(10) <= 2 && g.abs_diff(20) <= 2 && b.abs_diff(30) <= 2);
}

#[test]
fn un_tiff_piu_largo_del_tetto_si_riduce() {
    let image = png(&render_png(&tiff(5000, 10, vec![200; 5000 * 10 * 4]), later()).unwrap());
    assert_eq!(image.dimensions(), (RENDITION_MAX_SIDE, 8));
}

#[test]
fn cio_che_non_e_tiff_emf_o_wmf_non_si_rende() {
    let png_bytes = render_png(&tiff(1, 1, vec![0; 4]), later()).unwrap();
    assert_eq!(
        render_png(&png_bytes, later()),
        Err(RenditionError::NotRenderable)
    );
    assert_eq!(render_png(b"", later()), Err(RenditionError::NotRenderable));
    assert_eq!(
        render_png(b"ciao", later()),
        Err(RenditionError::NotRenderable)
    );
}

#[test]
fn un_file_rotto_non_si_rende() {
    let mut emf = emf();
    emf.truncate(60);
    assert_eq!(render_png(&emf, later()), Err(RenditionError::Unreadable));
    let mut tiff = tiff(4, 4, vec![9; 64]);
    tiff.truncate(16);
    assert_eq!(render_png(&tiff, later()), Err(RenditionError::Unreadable));
}

#[test]
fn passato_il_tempo_la_resa_si_ferma() {
    let past = Instant::now()
        .checked_sub(Duration::from_secs(1))
        .unwrap_or_else(Instant::now);
    assert_eq!(render_png(&emf(), past), Err(RenditionError::TooSlow));
}

#[test]
fn le_rese_si_ricordano_e_hanno_un_tetto() {
    let renditions = Renditions::new();
    let first = renditions.render(&emf()).unwrap();
    let again = renditions.render(&emf()).unwrap();
    assert!(
        Arc::ptr_eq(&first, &again),
        "la seconda volta è la stessa resa"
    );
    // Anche un errore si ricorda, e torna uguale.
    assert_eq!(
        renditions.render(b"ciao"),
        Err(RenditionError::NotRenderable)
    );
    assert_eq!(
        renditions.render(b"ciao"),
        Err(RenditionError::NotRenderable)
    );
    let large = vec![0u8; RENDITION_INPUT_MAX_BYTES + 1];
    assert_eq!(
        renditions.render(&large),
        Err(RenditionError::TooLarge {
            limit: RENDITION_INPUT_MAX_BYTES
        })
    );
}
