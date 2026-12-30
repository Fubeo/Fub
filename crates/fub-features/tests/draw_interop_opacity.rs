//! L'export dei disegni verso Excalidraw e draw.io: l'opacità, gli effetti,
//! il blocco e i collegamenti che un oggetto prende da sé e da ciò che lo
//! contiene, con o senza id.

#![cfg(feature = "draw")]

use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use fub_abi::format::{DocumentFormat, FormatCapabilities, FormatDescriptor};
use fub_abi::model::DocId;
use fub_abi::transfer::{ExportProvider, ExportReport, ExportRequest, ExportSelection, MemorySink};
use fub_features::{DrawioExport, ExcalidrawExport, DRAW_DRAWIO, DRAW_EXCALIDRAW};
use fub_sdk::testing::MemoryHost;
use resvg::usvg::roxmltree;
use serde_json::{json, Value};

fn export(provider: &dyn ExportProvider, target: &str, body: &str) -> (String, ExportReport) {
    let svg = format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" xmlns:xlink="http://www.w3.org/1999/xlink" fub:version="1" viewBox="0 0 400 200" width="400" height="200">{body}</svg>"##
    );
    let host = MemoryHost::new()
        .with_format(
            "svg",
            DocumentFormat {
                descriptor: FormatDescriptor::text("svg", "Drawing", &["svg"]),
                capabilities: FormatCapabilities::default(),
            },
        )
        .with_document("prova.svg", &svg);
    let request = ExportRequest::new(
        target,
        ExportSelection::Documents(vec![DocId::new("prova.svg")]),
    )
    .with_options(Value::Null);
    let report = provider
        .export(&request, &host, &mut MemorySink::default())
        .unwrap();
    assert_eq!(report.artifacts.len(), 1, "{:?}", report.log);
    let bytes = report.artifacts[0].as_bytes().expect("in memoria").to_vec();
    (String::from_utf8(bytes).unwrap(), report)
}

fn excalidraw(body: &str) -> (Value, ExportReport) {
    let (text, report) = export(&ExcalidrawExport, DRAW_EXCALIDRAW, body);
    (serde_json::from_str(&text).unwrap(), report)
}

fn drawio(body: &str) -> String {
    export(&DrawioExport, DRAW_DRAWIO, body).0
}

fn element<'v>(file: &'v Value, id: &str) -> &'v Value {
    file["elements"]
        .as_array()
        .unwrap()
        .iter()
        .find(|element| element["id"] == id)
        .unwrap_or_else(|| panic!("{id} manca"))
}

/// Lo stile della cella `id`.
fn style(file: &str, id: &str) -> String {
    let doc = roxmltree::Document::parse(file).unwrap();
    let node = doc
        .descendants()
        .find(|node| node.attribute("id") == Some(id))
        .unwrap_or_else(|| panic!("{id} manca"));
    let cell = match node.has_tag_name("UserObject") {
        true => node.first_element_child().unwrap(),
        false => node,
    };
    cell.attribute("style").unwrap_or_default().to_string()
}

fn pictures(report: &ExportReport) -> bool {
    report.log.iter().any(|note| {
        note.message.contains("became a picture") || note.message.contains("became pictures")
    })
}

#[test]
fn every_opacity_above_a_shape_reaches_it() {
    let body = r##"
  <g id="l1" fub:layer="Uno" opacity="0.5">
    <rect id="solo" x="10" y="10" width="40" height="20" fill="#ff0000"/>
    <rect id="suo" x="60" y="10" width="40" height="20" fill="#ff0000" opacity="0.5"/>
    <ellipse id="stile" cx="140" cy="20" rx="20" ry="10" fill="#ff0000" style="opacity:50%"/>
    <g opacity="0.8"><rect id="dentro" x="10" y="50" width="40" height="20" fill="#ff0000"/></g>
  </g>
  <g id="l2" fub:layer="Due">
    <rect id="pieno" x="200" y="50" width="40" height="20" fill="#ff0000"/>
  </g>"##;
    let wanted = [
        ("solo", 50.0),
        ("suo", 25.0),
        ("stile", 25.0),
        ("dentro", 40.0),
        ("pieno", 100.0),
    ];
    let (file, report) = excalidraw(body);
    assert!(!pictures(&report), "{:?}", report.log);
    let cells = drawio(body);
    for (id, opacity) in wanted {
        assert_eq!(element(&file, id)["opacity"], json!(opacity), "{id}");
        let style = style(&cells, id);
        match opacity < 100.0 {
            true => assert!(
                style.contains(&format!(";opacity={opacity};")),
                "{id}: {style}"
            ),
            false => assert!(!style.contains("opacity="), "{id}: {style}"),
        }
    }
}

#[test]
fn a_picture_has_its_opacity_once() {
    // Un tracciato curvo esce come immagine, che tiene i suoi contenitori: la
    // loro opacità è già dentro.
    let body = r##"
  <g id="g1" opacity="0.5">
    <path id="curva" d="M10 10 C 40 0 60 60 90 20 Z" fill="#ff0000" opacity="0.5"/>
  </g>"##;
    let (file, _) = excalidraw(body);
    let picture = element(&file, "curva");
    assert_eq!(picture["type"], "image");
    assert_eq!(picture["opacity"], json!(100.0));
    let cells = drawio(body);
    assert!(!style(&cells, "curva").contains(";opacity="));
}

#[test]
fn an_effect_above_a_shape_makes_it_a_picture() {
    let defs = r##"<defs>
    <filter id="f1" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="4"/></filter>
    <mask id="m1"><rect width="400" height="200" fill="#808080"/></mask>
    <clipPath id="c1"><rect width="30" height="200"/></clipPath>
  </defs>"##;
    for effect in [
        r#"filter="url(#f1)""#,
        r#"mask="url(#m1)""#,
        r#"clip-path="url(#c1)""#,
    ] {
        for body in [
            format!(
                r##"{defs}<g id="l1" fub:layer="Uno" {effect}><rect id="r1" x="10" y="10" width="40" height="20" fill="#ff0000"/></g>"##
            ),
            format!(
                r##"{defs}<g id="l1" fub:layer="Uno"><g {effect}><rect id="r1" x="10" y="10" width="40" height="20" fill="#ff0000"/></g></g>"##
            ),
            format!(
                r##"{defs}<g id="l1" fub:layer="Uno"><rect id="r1" x="10" y="10" width="40" height="20" fill="#ff0000" {effect}/></g>"##
            ),
        ] {
            let (file, report) = excalidraw(&body);
            let picture = element(&file, "r1");
            assert_eq!(picture["type"], "image", "{body}");
            assert!(pictures(&report), "{:?}", report.log);
            // Il filtro disegna fuori dall'oggetto, e l'immagine lo tiene.
            if effect.starts_with("filter") {
                assert!(picture["width"].as_f64().unwrap() > 60.0, "{picture}");
            }
            assert!(style(&drawio(&body), "r1").contains("shape=image;"));
        }
    }
}

#[test]
fn a_locked_holder_locks_the_layer_inside() {
    let body = r##"
  <g id="l1" fub:layer="Fuori" fub:locked="true">
    <g id="l2" fub:layer="Dentro">
      <rect id="r1" x="10" y="10" width="40" height="20" fill="#ff0000"/>
    </g>
  </g>"##;
    let (file, _) = excalidraw(body);
    assert_eq!(element(&file, "r1")["locked"], json!(true));
    let cells = drawio(body);
    assert!(style(&cells, "l2").contains("locked=1;"));
    assert!(style(&cells, "r1").contains("locked=1;"));
}

#[test]
fn a_link_without_an_id_still_links() {
    for href in ["href", "xlink:href"] {
        let body = format!(
            r##"<a {href}="note/Porto.md"><rect id="r1" x="10" y="10" width="40" height="20" fill="#ff0000"/></a>"##
        );
        let (file, _) = excalidraw(&body);
        assert_eq!(element(&file, "r1")["link"], "note/Porto.md");
        assert!(drawio(&body).contains(r#"link="note/Porto.md""#));
    }
}

#[test]
fn a_faded_text_stays_faded() {
    let body = r##"
  <g id="g1">
    <rect id="r1" x="10" y="10" width="100" height="40" fill="#ff0000"/>
    <text id="t1" x="60" y="35" font-size="12" text-anchor="middle" fill="#000000" opacity="0.5" fub:inside="r1"><tspan x="60">Dentro</tspan></text>
  </g>
  <text id="t2" x="200" y="35" font-size="12" fill="#000000" fill-opacity="0.4"><tspan x="200">Fuori</tspan></text>"##;
    let (file, _) = excalidraw(body);
    assert_eq!(element(&file, "r1")["opacity"], json!(100.0));
    assert_eq!(element(&file, "t1")["containerId"], "r1");
    assert_eq!(element(&file, "t1")["opacity"], json!(50.0));
    let cells = drawio(body);
    assert!(style(&cells, "r1").contains("textOpacity=50;"));
    assert!(!style(&cells, "r1").contains(";opacity="));
    assert!(style(&cells, "t2").contains("textOpacity=40;"));
}

#[test]
fn an_object_never_takes_the_root_cell_of_draw_io() {
    let body = r##"<rect id="0" x="10" y="10" width="40" height="20" fill="#ff0000"/>"##;
    let cells = drawio(body);
    let doc = roxmltree::Document::parse(&cells).unwrap();
    let roots = doc
        .descendants()
        .filter(|node| node.attribute("id") == Some("0"))
        .count();
    assert_eq!(roots, 1, "{cells}");
    assert!(style(&cells, "0_").contains("fillColor=#ff0000;"));
}

/// Gli id di ogni cella della pagina, che devono essere tutti diversi.
fn cell_ids(file: &str) -> Vec<String> {
    let doc = roxmltree::Document::parse(file).unwrap();
    let ids: Vec<String> = doc
        .descendants()
        .filter(|node| node.has_tag_name("mxCell") || node.has_tag_name("UserObject"))
        .filter_map(|node| node.attribute("id").map(str::to_string))
        .collect();
    let mut once = ids.clone();
    once.sort();
    once.dedup();
    assert_eq!(once.len(), ids.len(), "{ids:?}");
    ids
}

const CONNECTOR: &str = r##"<path id="c9" fub:shape="connector" fub:geom="straight 50 20 200 20" fub:from="@ right" fub:to="r2 left" d="M50 20 L200 20" fill="none" stroke="#000000"/>"##;

/// Due oggetti con lo stesso id: ognuno ha la sua opacità, il suo posto e i
/// suoi effetti, e chi nomina quell'id trova il primo.
#[test]
fn objects_that_repeat_an_id_stay_apart() {
    let body = format!(
        r##"<defs><filter id="f1"><feGaussianBlur stdDeviation="4"/></filter><symbol id="s" overflow="visible"><rect id="sr" x="10" y="100" width="30" height="20" fill="#0f0"/></symbol><symbol id="sc" viewBox="0 0 40 40"><rect id="ssr" x="0" y="0" width="40" height="20" fill="#0f0"/></symbol></defs>
        <rect id="r1" x="10" y="10" width="40" height="20" fill="#ff0000" opacity="0.5"/>
        <rect id="r1" x="100" y="50" width="30" height="20" fill="#00ff00"/>
        <rect id="r1" x="150" y="90" width="30" height="20" fill="#0000ff" filter="url(#f1)"/>
        <rect id="r1_2" x="190" y="90" width="30" height="20" fill="#888888"/>
        <rect id="r2" x="200" y="10" width="40" height="20" fill="#000000"/>
        <text id="t1" x="30" y="24" font-size="12" fub:inside="r1"><tspan x="30">Ciao</tspan></text>
        {}"##,
        CONNECTOR.replace('@', "r1")
    );
    let (file, _) = excalidraw(&body);
    let shapes: Vec<(&str, &str, i64, i64)> = file["elements"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| {
            let text = |key: &str| e[key].as_str().unwrap();
            let round = |key: &str| e[key].as_f64().unwrap().round() as i64;
            (text("id"), text("type"), round("x"), round("opacity"))
        })
        .collect();
    assert_eq!(shapes[0], ("r1", "rectangle", 10, 50));
    assert_eq!(shapes[1].0, "t1");
    assert_eq!(shapes[2], ("r1_3", "rectangle", 100, 100));
    assert_eq!((shapes[3].0, shapes[3].1), ("r1_4", "image"));
    assert_eq!(shapes[4], ("r1_2", "rectangle", 190, 100));
    assert_eq!(element(&file, "c9")["startBinding"]["elementId"], "r1");

    let cells = drawio(&body);
    cell_ids(&cells);
    assert!(style(&cells, "r1").contains(";opacity=50;"));
    assert!(style(&cells, "r1_3").contains("fillColor=#00ff00;"));
    assert!(!style(&cells, "r1_3").contains("opacity="));
    assert!(style(&cells, "r1_4").contains("shape=image;"));
    assert!(cells.contains(r#"source="r1""#), "{cells}");
}

/// Un livello e un oggetto con l'id `0`: due celle, e il connettore va
/// all'oggetto.
#[test]
fn a_layer_and_an_object_with_the_root_id_get_two_cells() {
    for body in [
        format!(
            r##"<g id="0" fub:layer="A"><rect id="0" x="10" y="10" width="40" height="20" fill="#ff0000"/>{}</g><rect id="r2" x="200" y="10" width="40" height="20" fill="#000000"/>"##,
            CONNECTOR.replace('@', "0")
        ),
        format!(
            r##"<rect id="0" x="10" y="10" width="40" height="20" fill="#ff0000"/>{}<g id="0" fub:layer="A"><rect id="r2" x="200" y="10" width="40" height="20" fill="#000000"/></g>"##,
            CONNECTOR.replace('@', "0")
        ),
    ] {
        let cells = drawio(&body);
        cell_ids(&cells);
        let doc = roxmltree::Document::parse(&cells).unwrap();
        let source = doc
            .descendants()
            .find_map(|node| node.attribute("source"))
            .expect("il connettore è agganciato");
        assert!(
            style(&cells, source).contains("fillColor=#ff0000;"),
            "{cells}"
        );
    }
}

/// Una regola di stile per id vale per ogni elemento che lo porta, come in un
/// browser, anche per quelli che escono con un altro id.
#[test]
fn a_style_rule_by_id_reaches_every_element_with_that_id() {
    let body = r##"<style>/* #k1{fill:#111111} */
          #l1 rect{fill:#0000ff} #l1 > .c{stroke:#00ff00 !important}
          [id=r1]{fill:#ffff00} #r1{stroke-width:3} rect#r1{fill-opacity:.5}
          #r1 + rect{fill:#00ffff} #k1{fill:#ff00ff} #r10{fill:#222222}
          text[data-x="#r1"]{fill:#333333}</style>
        <defs><filter id="f1"><feGaussianBlur stdDeviation="4"/></filter><symbol id="s" overflow="visible"><rect id="sr" x="10" y="100" width="30" height="20" fill="#0f0"/></symbol><symbol id="sc" viewBox="0 0 40 40"><rect id="ssr" x="0" y="0" width="40" height="20" fill="#0f0"/></symbol></defs>
        <g id="l1" fub:layer="A"><rect id="a1" width="40" height="20" fill="#ff0000"/></g>
        <g id="l1" fub:layer="B">
          <rect id="a2" class="c" x="60" width="40" height="20" fill="#ff0000" style="stroke:#444444;stroke-width:2"/></g>
        <rect id="r1" y="50" width="40" height="20" fill="#ff0000" stroke="#000000"/>
        <rect id="r1" x="60" y="50" width="40" height="20" fill="#ff0000" stroke="#000000"/>
        <rect id="n1" x="120" y="50" width="40" height="20" fill="#ff0000"/>
        <rect id="r1" x="180" y="50" width="40" height="20" style="fill:#888888" stroke="#000000"/>
        <path id="k1" d="M0 100 L40 100 L20 140 Z" filter="url(#f1)"/>
        <path id="k1" d="M60 100 L100 100 L80 140 Z" filter="url(#f1)"/>"##;
    let cells = drawio(body);
    let all = |id: &str, parts: &[&str]| {
        let style = style(&cells, id);
        for part in parts {
            assert!(style.contains(part), "{id} {part}: {style}");
        }
    };
    all("a1", &["fillColor=#0000ff;"]);
    all(
        "a2",
        &[
            "fillColor=#0000ff;",
            "strokeColor=#00ff00;",
            "strokeWidth=2;",
        ],
    );
    all(
        "r1",
        &["fillColor=#ffff00;", "strokeWidth=3;", "fillOpacity=50;"],
    );
    all(
        "r1_2",
        &["fillColor=#00ffff;", "strokeWidth=3;", "fillOpacity=50;"],
    );
    all("n1", &["fillColor=#00ffff;"]);
    all(
        "r1_3",
        &["fillColor=#888888;", "strokeWidth=3;", "fillOpacity=50;"],
    );

    let (file, _) = excalidraw(body);
    assert_eq!(element(&file, "a2")["backgroundColor"], "#0000ff");
    let files = file["files"].as_object().unwrap();
    assert_eq!(files.len(), 2);
    for picture in files.values() {
        let uri = picture["dataURL"].as_str().unwrap();
        let bytes = BASE64.decode(uri.split_once(',').unwrap().1).unwrap();
        let svg = String::from_utf8(bytes).unwrap();
        let tree = resvg::usvg::Tree::from_str(&svg, &Default::default()).unwrap();
        assert!(
            tree.to_string(&Default::default()).contains("#ff00ff"),
            "{svg}"
        );
    }
    cell_ids(&cells);
}

/// Un id nuovo non è mai uno che il file nomina senza averlo: prenderebbe la
/// regola o il collegamento di un oggetto tolto.
#[test]
fn a_new_id_is_never_one_the_file_already_names() {
    let file = drawio(
        r##"<style>#k_2{fill:#ff0000}</style>
        <rect id="k" x="10" y="10" width="40" height="20" fill="#0000ff"/>
        <rect id="k" x="100" y="10" width="40" height="20" fill="#0000ff"/>"##,
    );
    assert!(!file.contains("k_2"), "{file}");
    assert!(style(&file, "k_3").contains("fillColor=#0000ff;"), "{file}");
}

/// Una copia collegata e l'istanza di un simbolo escono come immagine, dove si
/// vedono e con dentro ciò che ripetono, effetto compreso.
#[test]
fn a_copy_is_drawn_where_it_is_seen() {
    let body = r##"<defs><filter id="f1"><feGaussianBlur stdDeviation="4"/></filter>
<symbol id="s" overflow="visible"><rect x="10" y="100" width="30" height="20" fill="#0f0"/></symbol>
<symbol id="sc" viewBox="0 0 40 40"><rect width="40" height="20" fill="#0f0"/></symbol></defs>
<rect id="fub-paper" fub:role="paper" width="400" height="200"/>
<g id="l1" fub:layer="A" transform="translate(0 5)">
<rect id="r" x="50" y="10" width="20" height="20" fill="#f00" filter="url(#f1)"/>
<rect id="p" x="50" y="90" width="20" height="20" fill="#f00"/>
<use id="ombra" href="#r" transform="translate(100 0)"/>
<use id="liscia" href="#p" transform="translate(100 0)"/>
<use id="aperto" href="#s" transform="translate(200 0)"/>
<use id="chiuso" href="#sc" x="20" y="100" width="40" height="40" transform="translate(200 0)"/>
</g>"##;
    let (file, _) = excalidraw(body);
    for (id, x, y, inside) in [
        ("ombra", 150.0, 15.0, "<filter"),
        ("liscia", 150.0, 95.0, "id=\"p\""),
        ("aperto", 210.0, 105.0, "<symbol"),
        ("chiuso", 220.0, 105.0, "<symbol"),
    ] {
        let element = element(&file, id);
        assert_eq!(element["type"], "image", "{id}");
        for (axis, start) in [("x", x), ("y", y)] {
            // Il margine dell'immagine, e quanto esce il filtro.
            let at = element[axis].as_f64().unwrap();
            assert!((start - 4.0..=start).contains(&at), "{id} {axis} {at}");
        }
        let picture = file["files"][element["fileId"].as_str().unwrap()]["dataURL"]
            .as_str()
            .unwrap()
            .strip_prefix("data:image/svg+xml;base64,")
            .unwrap();
        let picture = String::from_utf8(BASE64.decode(picture).unwrap()).unwrap();
        assert!(picture.contains(inside), "{id} {picture}");
    }
}
