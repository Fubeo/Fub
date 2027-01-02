//! Che cosa succede al PDF redatto quando un PDF è strano, rotto o fatto per
//! costare: una pagina che non si legge con certezza diventa un'immagine e il
//! log lo dice, una pagina che non si può disegnare ferma l'export con un
//! errore che la nomina, e il lavoro resta in proporzione al file.

use std::io::Write as _;

use super::*;

/// Un quadrato nero nella pagina: il contenuto che non si deve perdere. Il
/// punto (60, 140) dall'alto è suo.
pub(super) const MARK: &str = "0 g 20 20 100 100 re f";

/// Un PDF con la prima pagina da coprire e la seconda con il contenuto
/// `content`, che fra gli XObject ha `/F`, il quadrato di [`MARK`].
pub(super) fn second(content: &[u8]) -> Bench {
    let mut bench = Bench::new(&["0 g", ""], |doc| {
        let mark = form(doc, None, MARK);
        dictionary! { "XObject" => dictionary! { "F" => mark } }
    });
    set_content(&mut bench, 1, content);
    bench
}

pub(super) fn set_content(bench: &mut Bench, index: usize, content: &[u8]) {
    let id = bench
        .doc
        .add_object(Stream::new(Dictionary::new(), content.to_vec()).with_compression(false));
    bench.page(index).set("Contents", id);
}

pub(super) fn compressed(doc: &mut Document, content: &[u8]) -> ObjectId {
    let mut encoder = flate2::write::ZlibEncoder::new(Vec::new(), flate2::Compression::default());
    encoder.write_all(content).unwrap();
    let data = encoder.finish().unwrap();
    doc.add_object(
        Stream::new(dictionary! { "Filter" => "FlateDecode" }, data).with_compression(false),
    )
}

/// `last` dentro `depth` array, ognuno con `width` riferimenti al successivo.
fn nested(doc: &mut Document, last: Object, width: usize, depth: usize) -> Object {
    (0..depth).fold(last, |value, _| {
        Object::Reference(doc.add_object(vec![value; width]))
    })
}

fn unread(report: &ExportReport) -> bool {
    messages(report, NoteLevel::Warning)
        .iter()
        .any(|m| m.starts_with("Page 2 became an image"))
}

/// Redige `pdf` con la prima pagina coperta: la seconda resta un contenuto.
pub(super) fn assert_copied(what: &str, pdf: &[u8]) -> Vec<u8> {
    let report = redacted(&host(pdf, &covered_first(pdf))).unwrap();
    assert!(!unread(&report), "{what}: {:?}", report.log);
    only_artifact(&report).1
}

/// Come [`assert_copied`], ma la seconda pagina diventa un'immagine e il log
/// lo dice.
pub(super) fn assert_image(what: &str, pdf: &[u8]) -> Vec<u8> {
    let report = redacted(&host(pdf, &covered_first(pdf))).unwrap();
    assert!(unread(&report), "{what}: {:?}", report.log);
    only_artifact(&report).1
}

/// L'export di `pdf` si ferma con l'errore che nomina la pagina `page`.
pub(super) fn assert_refused(what: &str, page: u32, pdf: &[u8]) {
    let error = redacted(&host(pdf, &covered_first(pdf))).unwrap_err();
    assert_eq!(error_key(&error), "e_annotated_page_unsafe", "{what}");
    assert!(
        format!("{error:?}").contains(&format!("\"{page}\"")),
        "{what}: {error:?}"
    );
}

pub(super) fn assert_mark(what: &str, bytes: &[u8]) {
    assert_eq!(at(&drawn(bytes, 1), 60, 140), [0; 3], "{what}");
}

#[test]
fn what_follows_an_inline_image_is_never_lost() {
    let after = b"\n/F Do\nq 5 0 0 5 190 190 cm BI /W 1 /H 1 /BPC 8 /CS /G ID A\nEI Q\n";
    let inline = |image: &[u8]| [b"q 5 0 0 5 0 0 cm ".as_slice(), image, after].concat();
    for (what, image) in [
        (
            "esadecimale senza spazio",
            b"BI /W 1 /H 1 /BPC 8 /CS /G /F /AHx ID 00>EI Q".as_slice(),
        ),
        ("senza filtro", b"BI /W 1 /H 1 /BPC 8 /CS /G ID AEI Q"),
        (
            "un testo accentato dopo",
            b"BI /W 1 /H 1 /BPC 8 /CS /G ID A\nEI Q (\xe8\xe9) Tj",
        ),
        (
            "dati che sembrano la fine",
            b"BI /W 6 /H 1 /BPC 8 /CS /G ID a EI Q\nEI Q",
        ),
    ] {
        let bytes = assert_copied(what, &save(second(&inline(image)).doc));
        let out = Document::load_mem(&bytes).unwrap();
        let page = page_ids(&out)[1];
        let (own, _) = out.get_page_resources(page).unwrap();
        assert!(own.unwrap().has(b"XObject"), "{what}");
    }
    let uncertain = b"BI /W 1 /H 1 /BPC 8 /CS /G /F /LZW ID \x80\x0bEI Q";
    assert_image("fine non certa", &save(second(&inline(uncertain)).doc));
}

#[test]
fn many_unfinished_inline_images_are_read_in_one_pass() {
    // Nel secondo, per decidere una fine bisogna decidere anche le seguenti.
    for image in ["BI /W 1 ID x ", "BI /W 1 /H 1 ID x EI EI "] {
        let pdf = save(second(image.repeat(300_000).as_bytes()).doc);
        // La pagina o si disegna o si rifiuta: qui conta che la lettura finisca.
        match redacted(&host(&pdf, &covered_first(&pdf))) {
            Ok(report) => assert!(unread(&report)),
            Err(error) => assert_eq!(error_key(&error), "e_annotated_page_unsafe"),
        }
    }
}

/// Un nome che non c'è certi lettori lo cercano altrove e altri no: la pagina
/// diventa un'immagine.
#[test]
fn a_name_that_is_not_in_its_resources_makes_the_page_an_image() {
    let mut bench = second(b"/R Do");
    let mark = form(&mut bench.doc, None, MARK);
    let outer = form(
        &mut bench.doc,
        Some(Object::Dictionary(Dictionary::new())),
        "/F Do",
    );
    bench.page(1).set(
        "Resources",
        dictionary! { "XObject" => dictionary! { "F" => mark, "R" => outer } },
    );
    assert_mark("modulo", &assert_image("modulo", &save(bench.doc)));
    for content in [
        "/No gs /F Do",
        "BT /No 9 Tf ET /F Do",
        "/No cs /F Do",
        "/Pattern cs /No scn /F Do",
        "/No sh /F Do",
        "/F Do /No Do",
        "/F Do /OC /No BDC EMC",
    ] {
        let bytes = assert_image(content, &save(second(content.as_bytes()).doc));
        assert_mark(content, &bytes);
    }
    // Le proprietà di un contenuto marcato che non sia un livello non si
    // disegnano.
    let content = "/Span /No BDC /F Do EMC";
    let bytes = assert_copied(content, &save(second(content.as_bytes()).doc));
    assert_mark(content, &bytes);
}

#[test]
fn a_content_that_is_not_there_makes_the_page_an_image() {
    let mut bench = second(b"/F Do");
    let own = bench.page(1).get(b"Contents").unwrap().clone();
    bench
        .page(1)
        .set("Contents", vec![own, Object::Reference((900, 0))]);
    assert_mark("elenco", &assert_image("elenco", &save(bench.doc)));

    // Che cosa contiene un flusso senza la sua lunghezza non si sa: nemmeno
    // l'immagine sarebbe intera.
    for length in ["", "/Length 99 0 R"] {
        let objects = [
            "<</Type/Catalog/Pages 2 0 R>>".to_string(),
            "<</Type/Pages/Count 2/Kids[3 0 R 4 0 R]/MediaBox[0 0 200 200]>>".to_string(),
            "<</Type/Page/Parent 2 0 R>>".to_string(),
            "<</Type/Page/Parent 2 0 R/Contents 5 0 R>>".to_string(),
            format!("<<{length}>>\nstream\n{MARK}\n\nendstream"),
        ];
        let mut pdf = b"%PDF-1.7\n".to_vec();
        let mut table = "xref\n0 6\n0000000000 65535 f \n".to_string();
        for (index, object) in objects.iter().enumerate() {
            table += &format!("{:010} 00000 n \n", pdf.len());
            pdf.extend(format!("{} 0 obj\n{object}\nendobj\n", index + 1).bytes());
        }
        let start = pdf.len();
        pdf.extend(table.bytes());
        pdf.extend(format!("trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n{start}\n%%EOF").bytes());
        assert_refused("lunghezza", 2, &pdf);
    }
}

#[test]
fn a_colour_space_named_like_a_device_one_is_kept() {
    let mut bench = second(b"/G cs 1 sc 20 20 100 100 re f");
    let tint = dictionary! {
        "FunctionType" => 2, "Domain" => vec![0.into(), 1.into()], "N" => 1,
        "C0" => vec![1.into(), 1.into(), 1.into()], "C1" => vec![1.into(), 0.into(), 0.into()],
    };
    bench.page(1).set(
        "Resources",
        dictionary! { "ColorSpace" => dictionary! {
            "G" => vec!["Separation".into(), "Tinta".into(), "DeviceRGB".into(), tint.into()],
        } },
    );
    let bytes = assert_copied("spazio", &save(bench.doc));
    assert!(contains(&bytes, "Tinta"));
}

#[test]
fn a_value_shared_many_times_is_written_once() {
    let mut bench = second(b"/F Do");
    let value = nested(&mut bench.doc, 0.into(), 10, 8);
    bench.page(1).set("TrimBox", value);
    let pdf = save(bench.doc);
    let bytes = assert_copied("valore", &pdf);
    assert!(bytes.len() < pdf.len() * 2 + 4096);
}

#[test]
fn the_list_of_the_layers_stays_in_proportion() {
    let mut bench = second(b"/OC /L BDC /F Do EMC");
    let layer = bench
        .doc
        .add_object(dictionary! { "Type" => "OCG", "Name" => Object::string_literal("Livello") });
    let mark = form(&mut bench.doc, None, MARK);
    bench.page(1).set(
        "Resources",
        dictionary! {
            "XObject" => dictionary! { "F" => mark },
            "Properties" => dictionary! { "L" => layer },
        },
    );
    let order = nested(&mut bench.doc, vec![layer.into()].into(), 10, 8);
    bench.catalog().set(
        "OCProperties",
        dictionary! {
            "OCGs" => vec![layer.into()], "D" => dictionary! { "Order" => order },
        },
    );
    let pdf = save(bench.doc);
    let bytes = assert_copied("elenco", &pdf);
    assert_mark("elenco", &bytes);
    assert!(bytes.len() < pdf.len() * 2 + 4096);
}

#[test]
fn a_rule_on_layers_that_names_itself_is_decided_once() {
    let mut bench = second(b"/F Do");
    let layer = bench.doc.add_object(dictionary! { "Type" => "OCG" });
    let rule = bench.doc.new_object_id();
    let mut items = vec![Object::from("And")];
    items.extend(vec![Object::Reference(rule); 20]);
    bench.doc.objects.insert(rule, items.into());
    let member = bench
        .doc
        .add_object(dictionary! { "Type" => "OCMD", "VE" => rule });
    let stamp = bench.doc.add_object(dictionary! {
        "Type" => "Annot", "Subtype" => "Stamp", "OC" => member, "Rect" => square(9),
    });
    bench.page(1).set("Annots", vec![stamp.into()]);
    bench.catalog().set(
        "OCProperties",
        dictionary! { "OCGs" => vec![layer.into()], "D" => Dictionary::new() },
    );
    assert_mark("regola", &assert_copied("regola", &save(bench.doc)));
}

#[test]
fn a_tree_of_names_that_contains_itself_is_visited_once() {
    let mut bench = second(b"/F Do");
    let node = bench.doc.new_object_id();
    bench.doc.objects.insert(
        node,
        dictionary! { "Kids" => vec![Object::Reference(node); 4] }.into(),
    );
    bench
        .catalog()
        .set("Names", dictionary! { "Dests" => node });
    let link = bench.doc.add_object(dictionary! {
        "Type" => "Annot", "Subtype" => "Link", "Rect" => square(9),
        "Dest" => Object::string_literal("x"),
    });
    bench.page(1).set("Annots", vec![link.into()]);
    assert_mark("nomi", &assert_copied("nomi", &save(bench.doc)));
}

/// Un PDF dove la pagina `index` ha il contenuto `content` e le risorse
/// `resources`.
pub(super) fn on_page(
    index: usize,
    content: &[u8],
    resources: impl FnOnce(&mut Document) -> Dictionary,
) -> Vec<u8> {
    let mut bench = second(b"/F Do");
    let resources = resources(&mut bench.doc);
    bench.page(index).set("Resources", resources);
    set_content(&mut bench, index, content);
    save(bench.doc)
}

#[test]
fn a_form_that_draws_itself_stops_the_export() {
    let twice = |doc: &mut Document| {
        let a = form(doc, None, "/A Do /A Do");
        dictionary! { "XObject" => dictionary! { "A" => a } }
    };
    assert_refused("coperta", 1, &on_page(0, b"/A Do", twice));
    assert_refused("non letta", 2, &on_page(1, b"/A Do strano", twice));
}

#[test]
fn a_pattern_that_paints_with_itself_stops_the_export() {
    let pdf = on_page(0, b"/Pattern cs /P scn 0 0 50 50 re f", |doc| {
        let p = stream(
            doc,
            dictionary! {
                "PatternType" => 1, "PaintType" => 1, "TilingType" => 1, "BBox" => square(9),
                "XStep" => 9, "YStep" => 9,
            },
            "/Pattern cs /P scn 0 0 5 5 re f 1 1 5 5 re f",
        );
        dictionary! { "Pattern" => dictionary! { "P" => p } }
    });
    assert_refused("motivo", 1, &pdf);
}

#[test]
fn a_font_that_writes_with_itself_stops_the_export() {
    let pdf = on_page(0, b"BT /T 9 Tf (a) Tj ET", |doc| {
        let glyph = stream(doc, Dictionary::new(), "9 0 d0 BT /T 9 Tf (aa) Tj ET");
        let font = doc.add_object(dictionary! {
            "Type" => "Font", "Subtype" => "Type3", "FontBBox" => square(9),
            "FontMatrix" => vec![1.into(), 0.into(), 0.into(), 1.into(), 0.into(), 0.into()],
            "FirstChar" => 97, "LastChar" => 97, "Widths" => vec![9.into()],
            "Encoding" => dictionary! { "Differences" => vec![97.into(), "g".into()] },
            "CharProcs" => dictionary! { "g" => glyph },
        });
        dictionary! { "Font" => dictionary! { "T" => font } }
    });
    assert_refused("carattere", 1, &pdf);
}

#[test]
fn a_mask_that_masks_itself_stops_the_export() {
    let pdf = on_page(0, b"/M gs 0 0 9 9 re f", |doc| {
        let group = stream(
            doc,
            dictionary! {
                "Subtype" => "Form", "BBox" => square(200),
                "Group" => dictionary! { "S" => "Transparency", "CS" => "DeviceGray" },
            },
            "/M gs 0 0 9 9 re f /M gs 0 0 9 9 re f",
        );
        let state = doc.add_object(dictionary! {
            "SMask" => dictionary! { "S" => "Luminosity", "G" => group },
        });
        dictionary! { "ExtGState" => dictionary! { "M" => state } }
    });
    assert_refused("maschera", 1, &pdf);
}

#[test]
fn an_appearance_that_draws_itself_stops_the_export() {
    let mut bench = second(b"/F Do");
    let own = form(&mut bench.doc, None, "/A Do /A Do");
    bench.page(0).set(
        "Resources",
        dictionary! { "XObject" => dictionary! { "A" => own } },
    );
    let stamp = bench.doc.add_object(dictionary! {
        "Type" => "Annot", "Subtype" => "Stamp", "Rect" => square(200),
        "AP" => dictionary! { "N" => own },
    });
    bench.page(0).set("Annots", vec![stamp.into()]);
    assert_refused("aspetto", 1, &save(bench.doc));
}

/// Pochi moduli, ognuno con dentro molte volte il successivo.
#[test]
fn a_drawing_that_multiplies_stops_the_export() {
    let chain = |width: usize, depth: usize| {
        on_page(0, b"/A Do", |doc| {
            let mut inner = form(doc, None, "0 0 1 1 re f");
            for _ in 0..depth {
                inner = form(
                    doc,
                    Some(dictionary! { "XObject" => dictionary! { "A" => inner } }.into()),
                    &"/A Do ".repeat(width),
                );
            }
            dictionary! { "XObject" => dictionary! { "A" => inner } }
        })
    };
    assert_copied("pochi", &chain(3, 4));
    assert_refused("profondi", 1, &chain(1, 60));
    assert_refused("molti", 1, &chain(10, 9));
}

#[test]
fn a_content_nested_without_end_stops_the_export() {
    let bench = |open: &str, times| {
        let mut bench = second(b"/F Do");
        let id = compressed(&mut bench.doc, open.repeat(times).as_bytes());
        bench.page(0).set("Contents", id);
        save(bench.doc)
    };
    for open in ["[", "<<", "<</a ", "[<</a "] {
        assert_refused(open, 1, &bench(open, 1_100_000));
        // Dentro il limite si disegna, e la pila basta.
        assert_copied(open, &bench(open, 450_000));
    }
}

#[test]
fn a_colour_space_that_contains_itself_stops_the_export() {
    let pdf = on_page(0, b"/C cs 0 sc 0 0 9 9 re f", |doc| {
        let own = doc.new_object_id();
        let space: Vec<Object> = vec![
            "Indexed".into(),
            own.into(),
            1.into(),
            Object::string_literal("ab"),
        ];
        doc.objects.insert(own, space.into());
        dictionary! { "ColorSpace" => dictionary! { "C" => own } }
    });
    assert_refused("spazio", 1, &pdf);
}

/// `links` oggetti, ognuno fatto da `link` con dentro quello prima.
fn linked(
    doc: &mut Document,
    first: Object,
    links: usize,
    link: impl Fn(Object) -> Object,
) -> Vec<Object> {
    let mut last = first;
    (0..links)
        .map(|_| {
            last = doc.add_object(link(last.clone())).into();
            last.clone()
        })
        .collect()
}

/// Spazi di colore uno dentro l'altro, dal più interno nelle risorse; la
/// pagina usa per primo il più esterno.
fn linked_spaces(links: usize, link: impl Fn(Object) -> Object) -> Vec<u8> {
    let names: Vec<String> = (0..links).map(|index| format!("C{index:05}")).collect();
    let used = names.iter().rev();
    let mut content: String = used.map(|name| format!("/{name} cs ")).collect();
    content += "0 sc 0 0 9 9 re f";
    on_page(0, content.as_bytes(), |doc| {
        let spaces = linked(doc, "DeviceGray".into(), links, link);
        let mut all = Dictionary::new();
        for (name, space) in names.iter().zip(spaces) {
            all.set(name.as_str(), space);
        }
        dictionary! { "ColorSpace" => all }
    })
}

/// Come [`linked_spaces`], con le funzioni di una sfumatura.
fn linked_functions(links: usize) -> Vec<u8> {
    on_page(0, b"/T sh /S sh", |doc| {
        let first = doc.add_object(dictionary! {
            "FunctionType" => 2, "Domain" => vec![0.into(), 1.into()], "N" => 1,
        });
        let functions = linked(doc, first.into(), links, |inner| {
            Object::Dictionary(dictionary! {
                "FunctionType" => 3, "Domain" => vec![0.into(), 1.into()],
                "Functions" => vec![inner], "Bounds" => Vec::<Object>::new(),
                "Encode" => vec![0.into(), 1.into()],
            })
        });
        let shading = |function: Object| {
            dictionary! {
                "ShadingType" => 2, "ColorSpace" => "DeviceGray", "Function" => function,
                "Coords" => vec![0.into(), 0.into(), 9.into(), 9.into()],
            }
        };
        let last = shading(functions[links - 1].clone());
        let all = shading(functions.into());
        dictionary! { "Shading" => dictionary! { "S" => all, "T" => last } }
    })
}

fn indexed(inner: Object) -> Object {
    vec![
        "Indexed".into(),
        inner,
        1.into(),
        Object::string_literal("ab"),
    ]
    .into()
}

fn uncoloured(inner: Object) -> Object {
    vec!["Pattern".into(), inner].into()
}

fn separated(inner: Object) -> Object {
    let tint = dictionary! {
        "FunctionType" => 2, "Domain" => vec![0.into(), 1.into()], "N" => 1,
    };
    vec!["Separation".into(), "Ink".into(), inner, tint.into()].into()
}

/// Quanto sono annidati non dipende da quale si guarda per primo.
#[test]
fn colour_spaces_inside_one_another_stop_the_export() {
    for link in [indexed, uncoloured, separated] {
        assert_copied("pochi", &linked_spaces(10, link));
        assert_refused("annidati", 1, &linked_spaces(40, link));
    }
}

#[test]
fn a_long_chain_of_colour_spaces_stops_the_export() {
    assert_refused("catena", 1, &linked_spaces(30_000, indexed));
}

#[test]
fn functions_inside_one_another_stop_the_export() {
    assert_copied("poche", &linked_functions(10));
    assert_refused("annidate", 1, &linked_functions(40));
}

#[test]
fn a_long_chain_of_functions_stops_the_export() {
    assert_refused("catena", 1, &linked_functions(30_000));
}

/// Moduli senza risorse loro, che la pagina disegna cominciando dal più
/// interno.
#[test]
fn forms_inside_one_another_stop_the_export() {
    let chain = |links: usize| {
        let names: String = (0..links)
            .map(|index| format!("/A{index:02} Do "))
            .collect();
        on_page(0, names.as_bytes(), |doc| {
            let mut all = Dictionary::new();
            for index in 0..links {
                let content = match index.checked_sub(1) {
                    Some(inner) => format!("/A{inner:02} Do"),
                    None => MARK.to_string(),
                };
                all.set(format!("A{index:02}"), form(doc, None, &content));
            }
            dictionary! { "XObject" => all }
        })
    };
    assert_copied("pochi", &chain(20));
    assert_refused("annidati", 1, &chain(60));
}

/// Un operatore ha pochi operandi: un contenuto di soli nomi non si legge.
#[test]
fn an_operator_with_too_many_operands_makes_the_page_an_image() {
    let mut bench = second(b"");
    let id = compressed(&mut bench.doc, &b"/a ".repeat(100_000));
    bench.page(1).set("Contents", id);
    assert_image("nomi", &save(bench.doc));
}

/// Un modulo senza risorse sue usa quelle di chi lo disegna, e la copia le
/// scrive dentro: se non ne nomina, la copia è una sola.
#[test]
fn a_form_that_names_nothing_is_copied_once() {
    let mut bench = second(b"");
    let big = form(&mut bench.doc, None, &"0 g\n".repeat(50_000));
    let mut outer = Dictionary::new();
    let mut content = MARK.to_string();
    for index in 0..20 {
        let own = dictionary! { "XObject" => dictionary! { "F" => big } };
        let id = form(&mut bench.doc, Some(own.into()), "/F Do");
        outer.set(format!("R{index}"), id);
        content += &format!(" /R{index} Do");
    }
    set_content(&mut bench, 1, content.as_bytes());
    bench
        .page(1)
        .set("Resources", dictionary! { "XObject" => outer });
    let pdf = save(bench.doc);
    let bytes = assert_copied("modulo", &pdf);
    assert_mark("modulo", &bytes);
    assert!(bytes.len() < pdf.len() * 2);
}

#[test]
fn a_shared_font_keeps_only_the_names_of_the_glyphs_it_keeps() {
    let mut bench = second(b"");
    let kept = stream(
        &mut bench.doc,
        Dictionary::new(),
        "500 0 d0 0 0 400 400 re f",
    );
    let covered = stream(
        &mut bench.doc,
        Dictionary::new(),
        "500 0 d0 0 0 300 300 re f",
    );
    let zero = || Object::Integer(0);
    let font = bench.doc.add_object(dictionary! {
        "Type" => "Font", "Subtype" => "Type3", "FontBBox" => square(500),
        "FontMatrix" => vec![0.001.into(), zero(), zero(), 0.001.into(), zero(), zero()],
        "FirstChar" => 97, "LastChar" => 99, "Widths" => vec![500.into(), 500.into(), 500.into()],
        "Encoding" => dictionary! {
            "Type" => "Encoding",
            "Differences" => vec![97.into(), "SEGRETO".into(), "g".into(), "SEGRETOc".into()],
        },
        "CharProcs" => dictionary! { "SEGRETO" => covered, "g" => kept, "SEGRETOc" => covered },
    });
    let resources = bench
        .doc
        .add_object(dictionary! { "Font" => dictionary! { "T" => font } });
    for (index, text) in [(0, "ac"), (1, "b")] {
        bench.page(index).set("Resources", resources);
        let content = format!("BT /T 100 Tf 50 50 Td ({text}) Tj ET");
        set_content(&mut bench, index, content.as_bytes());
    }
    assert_redacts("carattere", bench);
}
