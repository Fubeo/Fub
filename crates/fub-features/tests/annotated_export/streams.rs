//! I flussi del PDF redatto: ognuno si controlla prima di decomprimerlo, uno
//! che non si legge ferma l'export, e quelli che la pagina non usa non
//! contano.

use super::limits::*;
use super::*;

/// La larghezza di una riga che nessuno può tenere in memoria.
const ENDLESS: i64 = 35_184_372_088_832;
/// Byte LZW validi: l'esempio della norma.
const LZW: &[u8] = b"\x80\x0b\x60\x50\x22\x0c\x0c\x85\x01";

fn raw(doc: &mut Document, dict: Dictionary, data: &[u8]) -> ObjectId {
    doc.add_object(Stream::new(dict, data.to_vec()).with_compression(false))
}

fn dict_of(doc: &mut Document, id: ObjectId) -> &mut Dictionary {
    &mut doc
        .get_object_mut(id)
        .and_then(Object::as_stream_mut)
        .unwrap()
        .dict
}

/// Toglie a `id` la sua lunghezza.
fn lose(doc: &mut Document, id: ObjectId) {
    dict_of(doc, id).set("Length", Object::Reference((900, 0)));
}

fn picture(more: Dictionary) -> Dictionary {
    let mut dict = dictionary! {
        "Type" => "XObject", "Subtype" => "Image", "Width" => 8, "Height" => 8,
        "ColorSpace" => "DeviceGray", "BitsPerComponent" => 8,
    };
    for (key, value) in more.iter() {
        dict.set(key.clone(), value.clone());
    }
    dict
}

/// La pagina `index` con `image` fra le risorse, disegnata.
fn with_image(index: usize, image: impl FnOnce(&mut Document) -> ObjectId) -> Vec<u8> {
    on_page(index, b"q 100 0 0 100 0 0 cm /I Do Q", |doc| {
        let image = image(doc);
        dictionary! { "XObject" => dictionary! { "I" => image } }
    })
}

fn assert_exported(what: &str, pdf: &[u8]) -> Vec<u8> {
    let report = redacted(&host(pdf, &covered_first(pdf)))
        .unwrap_or_else(|error| panic!("{what}: {error:?}"));
    only_artifact(&report).1
}

#[test]
fn the_rows_of_a_predictor_are_measured_before_they_are_read() {
    let flate = |doc: &mut Document, dict: Dictionary| {
        let id = compressed(doc, b"0 g 0 0 9 9 re f");
        for (key, value) in dict.iter() {
            dict_of(doc, id).set(key.clone(), value.clone());
        }
        id
    };
    let lzw = |doc: &mut Document, mut dict: Dictionary| {
        dict.set("Filter", "LZWDecode");
        raw(doc, dict, LZW)
    };
    for predictor in [15, 2] {
        for columns in [ENDLESS, -1] {
            let what = format!("{predictor}, {columns}");
            let parms = |key: &str| {
                let mut dict = Dictionary::new();
                dict.set(
                    key,
                    dictionary! { "Predictor" => predictor, "Columns" => columns },
                );
                dict
            };
            for (index, key) in [(0, "DecodeParms"), (1, "DecodeParms"), (0, "DP"), (1, "DP")] {
                for filter in [&flate as &dyn Fn(&mut Document, _) -> _, &lzw] {
                    let mut bench = second(b"/F Do");
                    let id = filter(&mut bench.doc, parms(key));
                    bench.page(index).set("Contents", id);
                    let page = index as u32 + 1;
                    assert_refused(&format!("contenuto {key} {what}"), page, &save(bench.doc));
                    let pdf = with_image(0, |doc| filter(doc, picture(parms(key))));
                    assert_refused(&format!("immagine {key} {what}"), 1, &pdf);
                }
            }
            let pdf = with_image(0, |doc| {
                let mut dict = parms("DecodeParms");
                dict.set("Width", 8);
                dict.set("Height", 8);
                let mask = lzw(doc, dict);
                raw(doc, picture(dictionary! { "SMask" => mask }), &[0; 64])
            });
            assert_refused(&format!("maschera {what}"), 1, &pdf);
            let inline = format!(
                "BI /W 8 /H 8 /BPC 8 /CS /G /F [/AHx /LZW] /DP [null <</Predictor {predictor} /Columns {columns}>>] ID 800B6050220C0C8501> EI"
            );
            let pdf = on_page(0, inline.as_bytes(), |_| Dictionary::new());
            assert_refused(&format!("immagine in linea {what}"), 1, &pdf);
        }
    }
}

/// Un contenuto con le righe di un'immagine PNG si legge come si disegna.
#[test]
fn a_content_with_a_predictor_is_drawn() {
    let mut bench = second(b"");
    let mut rows = Vec::new();
    for row in b"0 g 20 20 100 100 re f  ".chunks(4) {
        rows.push(0);
        rows.extend(row);
    }
    let id = compressed(&mut bench.doc, &rows);
    dict_of(&mut bench.doc, id).set(
        "DecodeParms",
        dictionary! { "Predictor" => 15, "Columns" => 4 },
    );
    bench.page(1).set("Contents", id);
    bench.page(0).set("Contents", id);
    let bytes = assert_image("contenuto", &save(bench.doc));
    assert_mark("contenuto", &bytes);
    assert_eq!(at(&drawn(&bytes, 0), 60, 140), [0; 3]);
}

#[test]
fn an_image_that_would_not_fit_in_memory_stops_the_export() {
    let huge = |space: &str| {
        dictionary! {
            "Width" => 24_000, "Height" => 24_000, "ColorSpace" => space, "BitsPerComponent" => 4,
        }
    };
    for space in ["DeviceRGB", "DeviceCMYK"] {
        let pdf = with_image(0, |doc| raw(doc, picture(huge(space)), &[0; 4]));
        assert_refused(space, 1, &pdf);
        let short = &space[6..];
        let inline = format!("BI /W 24000 /H 24000 /BPC 4 /CS /{short} ID abcd EI");
        let pdf = on_page(0, inline.as_bytes(), |_| Dictionary::new());
        assert_refused(&format!("{space} in linea"), 1, &pdf);
    }
    for key in ["SMask", "Mask"] {
        for subtype in [false, true] {
            // Una maschera è un'immagine anche se non dice di esserlo.
            let pdf = with_image(0, |doc| {
                let mut dict = huge("DeviceGray");
                dict.set("Width", 40_000);
                if subtype {
                    let subtype = doc.add_object("Image");
                    dict.set("Subtype", subtype);
                }
                let mask = raw(doc, dict, &[0; 4]);
                let mut owner = Dictionary::new();
                owner.set(key, mask);
                raw(doc, picture(owner), &[0; 64])
            });
            assert_refused(&format!("{key} {subtype}"), 1, &pdf);
        }
    }
    let pdf = with_image(0, |doc| {
        let subtype = doc.add_object("Image");
        let mut dict = picture(huge("DeviceRGB"));
        dict.set("Subtype", subtype);
        raw(doc, dict, &[0; 4])
    });
    assert_refused("tipo per riferimento", 1, &pdf);
    let pdf = with_image(0, |doc| {
        let dict = picture(dictionary! {
            "BitsPerComponent" => 1, "Filter" => "CCITTFaxDecode",
            "DecodeParms" => dictionary! { "K" => -1, "Columns" => 4_000_000_000_i64, "Rows" => 4_000_000_000_i64 },
        });
        raw(doc, dict, &[0; 64])
    });
    assert_refused("fax", 1, &pdf);
    let pdf = with_image(0, |doc| {
        let dict = picture(dictionary! {
            "Width" => 65_535, "Height" => 65_535, "ColorSpace" => "DeviceRGB", "Filter" => "DCTDecode",
        });
        let header = b"\xff\xd8\xff\xc0\x00\x11\x08\xff\xff\xff\xff\x03\x01\x11\x00\x02\x11\x00\x03\x11\x00\xff\xd9";
        raw(doc, dict, header)
    });
    assert_refused("JPEG", 1, &pdf);
}

/// Una scansione A4 a 600 punti per pollice, in bianco e nero.
#[test]
fn a_real_scan_is_drawn() {
    let pdf = with_image(0, |doc| {
        let id = compressed(doc, &vec![0; 620 * 7016]);
        let dict = picture(
            dictionary! { "Width" => 4960, "Height" => 7016, "BitsPerComponent" => 1, "Filter" => "FlateDecode" },
        );
        dict_of(doc, id).extend(&dict);
        id
    });
    let bytes = assert_exported("scansione", &pdf);
    assert_eq!(at(&drawn(&bytes, 0), 60, 140), [0; 3]);
}

/// Un contenuto con ciò che nomina, e il flusso che si può perdere.
type Case = (
    &'static str,
    &'static str,
    fn(&mut Document) -> (Dictionary, ObjectId),
);

fn category(name: &str, value: impl Into<Object>) -> Dictionary {
    let mut names = Dictionary::new();
    names.set("X", value);
    let mut out = Dictionary::new();
    out.set(name, names);
    out
}

fn sampled(doc: &mut Document, outputs: usize) -> ObjectId {
    let mut range = Vec::new();
    for _ in 0..outputs {
        range.extend([Object::Integer(0), 1.into()]);
    }
    let dict = dictionary! {
        "FunctionType" => 0, "Domain" => vec![0.into(), 1.into()], "Range" => range,
        "Size" => vec![2.into()], "BitsPerSample" => 8,
    };
    raw(doc, dict, &[0; 6])
}

fn composite(doc: &mut Document, map: Object, encoding: Object) -> Dictionary {
    let descriptor =
        doc.add_object(dictionary! { "Type" => "FontDescriptor", "FontName" => "A", "Flags" => 4 });
    let below = doc.add_object(dictionary! {
        "Type" => "Font", "Subtype" => "CIDFontType2", "BaseFont" => "A", "FontDescriptor" => descriptor,
        "CIDSystemInfo" => dictionary! { "Registry" => Object::string_literal("Adobe"), "Ordering" => Object::string_literal("Identity"), "Supplement" => 0 },
        "CIDToGIDMap" => map,
    });
    category(
        "Font",
        dictionary! {
            "Type" => "Font", "Subtype" => "Type0", "BaseFont" => "A", "Encoding" => encoding,
            "DescendantFonts" => vec![below.into()],
        },
    )
}

const CASES: [Case; 10] = [
    ("modulo", "/X Do", |doc| {
        let id = form(doc, None, MARK);
        (category("XObject", id), id)
    }),
    ("immagine", "/X Do", |doc| {
        let id = image(doc, "1234567");
        (category("XObject", id), id)
    }),
    ("maschera", "/X Do", |doc| {
        let id = image(doc, "1234567");
        let owner = image(doc, "1234567");
        dict_of(doc, owner).set("SMask", id);
        (category("XObject", owner), id)
    }),
    ("sfumatura", "/X sh", |doc| {
        let dict = dictionary! {
            "ShadingType" => 4, "ColorSpace" => "DeviceGray", "BitsPerCoordinate" => 8,
            "BitsPerComponent" => 8, "BitsPerFlag" => 8,
            "Decode" => vec![0.into(), 200.into(), 0.into(), 200.into(), 0.into(), 1.into()],
        };
        let id = raw(doc, dict, &[0, 0, 0, 0, 0, 255, 0, 0, 0, 0, 255, 0]);
        (category("Shading", id), id)
    }),
    ("profilo", "/X cs 0 sc 0 0 9 9 re f", |doc| {
        let id = raw(
            doc,
            dictionary! { "N" => 1, "Alternate" => "DeviceGray" },
            b"profilo",
        );
        (
            category("ColorSpace", vec!["ICCBased".into(), id.into()]),
            id,
        )
    }),
    ("funzione", "/X cs 1 sc 0 0 9 9 re f", |doc| {
        let id = sampled(doc, 1);
        let space: Vec<Object> = vec![
            "Separation".into(),
            "A".into(),
            "DeviceGray".into(),
            id.into(),
        ];
        (category("ColorSpace", space), id)
    }),
    ("codici dei glifi", "BT /X 9 Tf <0001> Tj ET", |doc| {
        let id = raw(doc, Dictionary::new(), &[0, 0, 0, 1]);
        (composite(doc, id.into(), "Identity-H".into()), id)
    }),
    ("codifica", "BT /X 9 Tf <0001> Tj ET", |doc| {
        let map = "/CMapName /A def 1 begincodespacerange <0000> <FFFF> endcodespacerange 1 begincidrange <0000> <FFFF> 0 endcidrange";
        let id = stream(
            doc,
            dictionary! { "Type" => "CMap", "CMapName" => "A" },
            map,
        );
        (composite(doc, "Identity".into(), id.into()), id)
    }),
    ("trasferimento", "/X gs 0 0 9 9 re f", |doc| {
        let id = sampled(doc, 1);
        (category("ExtGState", dictionary! { "TR" => id }), id)
    }),
    ("motivo", "/Pattern cs /X scn 0 0 9 9 re f", |doc| {
        let dict = dictionary! {
            "PatternType" => 1, "PaintType" => 1, "TilingType" => 1, "BBox" => square(9),
            "XStep" => 9, "YStep" => 9, "Resources" => Dictionary::new(),
        };
        let id = stream(doc, dict, "0 0 5 5 re f");
        (category("Pattern", id), id)
    }),
];

/// Che cosa contiene un flusso senza lunghezza non si sa: né la copia né
/// l'immagine sarebbero intere, e l'export lo dice.
#[test]
fn a_stream_without_its_length_stops_the_export() {
    for index in [0, 1] {
        let page = index as u32 + 1;
        for (what, content, make) in CASES {
            let what = format!("{what}, pagina {page}");
            for lost in [false, true] {
                let pdf = on_page(index, content.as_bytes(), |doc| {
                    let (resources, id) = make(doc);
                    if lost {
                        lose(doc, id);
                    }
                    resources
                });
                if lost {
                    assert_refused(&what, page, &pdf);
                } else {
                    assert_exported(&what, &pdf);
                }
            }
        }
        let mut bench = second(b"/F Do");
        let id = stream(&mut bench.doc, Dictionary::new(), MARK);
        lose(&mut bench.doc, id);
        bench.page(index).set("Contents", id);
        assert_refused("contenuto", page, &save(bench.doc));
    }
}

/// Un contenuto rovinato, nominato da una pagina coperta, non sparisce.
#[test]
fn a_content_that_cannot_be_decompressed_stops_the_export() {
    let broken = |doc: &mut Document, mut dict: Dictionary| {
        dict.set("Filter", "FlateDecode");
        raw(doc, dict, b"questo non e' compresso")
    };
    let pdf = on_page(0, b"/X Do", |doc| {
        let id = broken(
            doc,
            dictionary! { "Type" => "XObject", "Subtype" => "Form", "BBox" => square(200) },
        );
        category("XObject", id)
    });
    assert_refused("modulo", 1, &pdf);
    for index in [0, 1] {
        let mut bench = second(b"/F Do");
        let id = broken(&mut bench.doc, Dictionary::new());
        bench.page(index).set("Contents", id);
        assert_refused("contenuto", index as u32 + 1, &save(bench.doc));
    }
}

/// Di un contenuto che si interrompe si disegna ciò che c'è, e il log dice che
/// manca qualcosa.
#[test]
fn a_content_that_breaks_off_is_said() {
    let whole = MARK.as_bytes().iter().copied().chain(
        (0..4000u32)
            .flat_map(|n| format!("{} g ", f64::from(n * 7919 % 1000) / 1000.0).into_bytes()),
    );
    let whole: Vec<u8> = whole.collect();
    for (cut, warned) in [(false, false), (true, true)] {
        let mut bench = second(b"/F Do");
        let id = compressed(&mut bench.doc, &whole);
        if cut {
            let stream = bench.doc.get_object_mut(id).and_then(Object::as_stream_mut);
            let stream = stream.unwrap();
            stream.content.truncate(stream.content.len() / 2);
        }
        bench.page(0).set("Contents", id);
        let pdf = save(bench.doc);
        let report = redacted(&host(&pdf, &covered_first(&pdf))).unwrap();
        let log = format!("{:?}", report.log);
        assert_eq!(log.contains("could not be drawn"), warned, "{log}");
    }
}

/// Ciò che sta fra le risorse e la pagina non nomina non si legge: né grande,
/// né rovinato.
#[test]
fn what_a_page_does_not_use_does_not_count() {
    let pdf = on_page(0, format!("{MARK} /X gs").as_bytes(), |doc| {
        let mut forms = Dictionary::new();
        let big = compressed(doc, &vec![b' '; 80_000_000]);
        dict_of(doc, big).set("Subtype", "Form");
        forms.set("A", big);
        let huge = dictionary! { "Width" => 90_000, "Height" => 90_000 };
        let huge = raw(doc, picture(huge), &[0; 4]);
        forms.set("B", huge);
        let lost = form(doc, None, "0 g");
        lose(doc, lost);
        forms.set("C", lost);
        dictionary! {
            "XObject" => forms,
            "ExtGState" => dictionary! { "X" => dictionary! { "CA" => 1 }, "Y" => dictionary! { "Font" => vec![lost.into(), 1.into()] } },
        }
    });
    let bytes = assert_exported("non usati", &pdf);
    assert_eq!(at(&drawn(&bytes, 0), 60, 140), [0; 3]);
}

/// Un nome vale comunque sia scritto, e in qualunque contenuto si trovi.
#[test]
fn what_a_form_names_is_drawn() {
    let pdf = on_page(0, b"/O#75t Do", |doc| {
        let inner = form(doc, None, MARK);
        let outer = form(
            doc,
            Some(dictionary! { "XObject" => dictionary! { "In" => inner } }.into()),
            "/I#6e Do",
        );
        dictionary! { "XObject" => dictionary! { "Out" => outer } }
    });
    let bytes = assert_exported("nomi", &pdf);
    assert_eq!(at(&drawn(&bytes, 0), 60, 140), [0; 3]);
}

#[test]
fn only_a_language_is_kept_as_the_language() {
    for (lang, kept) in [
        ("it-IT", true),
        ("de", true),
        ("", false),
        ("it-", false),
        ("SEGRETO di qualcuno", false),
        ("Rossi-Mario-nato-a-Milano-il-12-marzo-1970", false),
    ] {
        let mut bench = second(b"/F Do");
        bench.catalog().set("Lang", Object::string_literal(lang));
        let bytes = assert_copied(lang, &save(bench.doc));
        let out = Document::load_mem(&bytes).unwrap();
        let found = out.catalog().unwrap().get(b"Lang").ok();
        assert_eq!(found.is_some(), kept, "{lang}");
    }
}

/// Chi disegna tiene insieme tutte le immagini di una pagina, grandi come le
/// disegna: contano tutte, e non solo una alla volta.
#[test]
fn the_images_of_a_page_are_counted_together() {
    let sized = |width: i64, height: i64| {
        let mut dict = picture(Dictionary::new());
        dict.set("Width", width);
        dict.set("Height", height);
        dict.set("BitsPerComponent", 1);
        dict
    };
    let refused = |what: &str, content: &str, width: i64, height: i64, data: usize| {
        let pdf = on_page(0, content.as_bytes(), |doc| {
            let image = raw(doc, sized(width, height), &vec![0; data]);
            category("XObject", image)
        });
        assert_refused(what, 1, &pdf);
    };
    // Stretta da un lato e allungata dall'altro: 455 milioni di pixel.
    let pulled = "q 5000 0 0 9000000 0 0 cm /X Do Q ";
    refused("allungata", &pulled.repeat(2), 40_000, 1, 5000);
    // Ingrandita oltre il foglio, ogni volta con tutti i suoi pixel.
    let grown = "q 90000 0 0 90000 0 0 cm /X Do Q ";
    refused("ripetuta", &grown.repeat(60), 5000, 5000, 4);
    let inline = "q 5000 0 0 9000000 0 0 cm BI /W 40000 /H 1 /BPC 1 /CS /G /F /AHx ID 00> EI Q ";
    let pdf = on_page(0, inline.repeat(2).as_bytes(), |_| Dictionary::new());
    assert_refused("in linea", 1, &pdf);

    // Una maschera di un'altra misura diventa grande quanto la pagina.
    let small = "q 9 0 0 9 0 0 cm /X Do Q ";
    let masked = |width: i64, times: usize| {
        on_page(0, small.repeat(times).as_bytes(), |doc| {
            let mask = raw(doc, sized(width, 8), &[0; 64]);
            let dict = picture(dictionary! { "SMask" => mask });
            let image = raw(doc, dict, &[0; 64]);
            category("XObject", image)
        })
    };
    assert_refused("con una maschera", 1, &masked(16, 20_000));
    assert_exported("con poche maschere", &masked(16, 20));
    assert_exported("con la maschera uguale", &masked(8, 200));
}
