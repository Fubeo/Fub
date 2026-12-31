//! Le immagini come le scrive Word: il nome, i blocchi, gli identificativi e
//! il bordo che Fub non mostra non chiudono il paragrafo, e il salvataggio li
//! tiene quando cambia il testo accanto.

use std::io::{Read, Write};

use fub_format_rich::{open, save, Codec, Saved};
use serde_json::Value;

const RT: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

/// I pezzi di un'immagine che cambiano da un caso all'altro, nell'ordine in cui
/// il file li scrive.
struct Picture {
    open: &'static str,
    place: &'static str,
    wrap: &'static str,
    name: &'static str,
    locks: &'static str,
    inner: &'static str,
    blip: &'static str,
    shape: &'static str,
    close: &'static str,
}

const PLAIN: Picture = Picture {
    open: r#"wp:inline distT="0" distB="0" distL="0" distR="0""#,
    place: "",
    wrap: "",
    name: r#"<wp:docPr id="3" name="Immagine 3"/>"#,
    locks: r#"<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>"#,
    inner: r#"<pic:cNvPr id="3" name="foto delle vacanze.jpg"/><pic:cNvPicPr/>"#,
    blip: r#"<a:blip r:embed="rId7"/>"#,
    shape: r#"<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>"#,
    close: "</wp:inline>",
};

const ANCHORED: Picture = Picture {
    open: r#"wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" relativeHeight="251658240" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1""#,
    place: r#"<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>12700</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>12700</wp:posOffset></wp:positionV>"#,
    wrap: r#"<wp:wrapSquare wrapText="bothSides"/>"#,
    close: "</wp:anchor>",
    ..PLAIN
};

impl Picture {
    fn xml(&self) -> String {
        let Picture {
            open,
            place,
            wrap,
            name,
            locks,
            inner,
            blip,
            shape,
            close,
        } = self;
        format!(
            r#"<w:drawing><{open}>{place}<wp:extent cx="900000" cy="900000"/><wp:effectExtent l="0" t="0" r="0" b="0"/>{wrap}{name}{locks}<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr>{inner}</pic:nvPicPr><pic:blipFill>{blip}<a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="900000" cy="900000"/></a:xfrm>{shape}</pic:spPr></pic:pic></a:graphicData></a:graphic>{close}</w:drawing>"#
        )
    }
}

fn docx(picture: &Picture) -> Vec<u8> {
    let document = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="{RT}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:wp14="http://schemas.microsoft.com/office/word/2010/wordprocessingDrawing"><w:body><w:p><w:r><w:t>Accanto </w:t></w:r><w:r>{}</w:r></w:p><w:sectPr/></w:body></w:document>"#,
        picture.xml()
    );
    let entries: [(&str, &[u8]); 5] = [
        ("[Content_Types].xml", br#"<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>"#),
        ("_rels/.rels", br#"<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>"#),
        ("word/_rels/document.xml.rels", br#"<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId7" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/></Relationships>"#),
        ("word/media/image1.png", b"\x89PNG\r\n\x1a\n byte di una foto"),
        ("word/document.xml", document.as_bytes()),
    ];
    let mut zip = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    for (name, bytes) in entries {
        zip.start_file(name, zip::write::SimpleFileOptions::default())
            .unwrap();
        zip.write_all(bytes).unwrap();
    }
    zip.finish().unwrap().into_inner()
}

/// Cambia il testo accanto all'immagine e controlla che `kept` resti com'era.
fn stays(picture: Picture, kept: &[&str]) {
    let start = docx(&picture);
    let opened = open(Codec::Docx, &start).unwrap();
    assert_eq!(opened.readonly, None);
    let mut p: Value = serde_json::from_str(&opened.projection).unwrap();
    let block = &mut p["blocks"][0];
    assert_ne!(block["locked"], true, "paragrafo chiuso: {block}");
    let run = block["c"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .find(|i| i["t"] == "text")
        .unwrap();
    run["x"] = "Di fianco ".into();
    let Saved::Bytes(out) = save(Codec::Docx, &start, &p.to_string()).unwrap() else {
        panic!("la modifica non ha scritto niente");
    };
    let mut xml = String::new();
    zip::ZipArchive::new(std::io::Cursor::new(&out))
        .unwrap()
        .by_name("word/document.xml")
        .unwrap()
        .read_to_string(&mut xml)
        .unwrap();
    assert!(xml.contains("Di fianco"), "{xml}");
    for k in kept {
        assert!(xml.contains(k), "manca {k}\n{xml}");
    }
    let again: Value = serde_json::from_str(&open(Codec::Docx, &out).unwrap().projection).unwrap();
    assert_ne!(again["blocks"][0]["locked"], true, "{xml}");
}

#[test]
fn nomi_e_blocchi_restano() {
    stays(
        PLAIN,
        &[
            r#"name="Immagine 3""#,
            r#"name="foto delle vacanze.jpg""#,
            r#"noChangeAspect="1""#,
        ],
    );
    stays(
        Picture {
            name: r#"<wp:docPr id="3" name="" descr="Il mare"/>"#,
            inner: r#"<pic:cNvPr id="3" name=""/><pic:cNvPicPr preferRelativeResize="0"><a:picLocks noChangeAspect="1" noSelect="1"/></pic:cNvPicPr>"#,
            ..PLAIN
        },
        &[
            r#"descr="Il mare""#,
            r#"preferRelativeResize="0""#,
            r#"noSelect="1""#,
        ],
    );
}

#[test]
fn i_segni_di_word_restano() {
    stays(
        Picture {
            open: r#"wp:inline distT="0" distB="0" distL="0" distR="0" wp14:anchorId="4A3B2C1D" wp14:editId="1A2B3C4D""#,
            name: r#"<wp:docPr id="3" name="Immagine 3"><a:extLst><a:ext uri="{FF2B5EF4-FFF2-40B4-BE49-F238E27FC236}"><a16:creationId xmlns:a16="http://schemas.microsoft.com/office/drawing/2014/main" id="{11111111-2222-3333-4444-555555555555}"/></a:ext></a:extLst></wp:docPr>"#,
            blip: r#"<a:blip r:embed="rId7" cstate="print"><a:extLst><a:ext uri="{28A0092B-C50C-407E-A947-70E740481C1C}"><a14:useLocalDpi xmlns:a14="http://schemas.microsoft.com/office/drawing/2010/main" val="0"/></a:ext></a:extLst></a:blip>"#,
            ..PLAIN
        },
        &[
            r#"wp14:anchorId="4A3B2C1D""#,
            r#"wp14:editId="1A2B3C4D""#,
            r#"id="{11111111-2222-3333-4444-555555555555}""#,
            r#"cstate="print""#,
            "a14:useLocalDpi",
        ],
    );
}

#[test]
fn un_immagine_ancorata_tiene_posto_e_distanze() {
    stays(
        Picture {
            open: r#"wp:anchor distT="0" distB="0" distL="12700" distR="114300" simplePos="0" relativeHeight="251658240" behindDoc="0" locked="1" layoutInCell="1" allowOverlap="0""#,
            close: r#"<wp14:sizeRelH relativeFrom="page"><wp14:pctWidth>0</wp14:pctWidth></wp14:sizeRelH><wp14:sizeRelV relativeFrom="page"><wp14:pctHeight>0</wp14:pctHeight></wp14:sizeRelV></wp:anchor>"#,
            ..ANCHORED
        },
        &[
            r#"distL="12700""#,
            r#"distR="114300""#,
            r#"locked="1""#,
            r#"allowOverlap="0""#,
            "<wp14:pctWidth>0</wp14:pctWidth>",
            "<wp14:pctHeight>0</wp14:pctHeight>",
        ],
    );
    stays(
        Picture {
            open: r#"wp:inline distT="12700" distB="0" distL="114300" distR="114300""#,
            ..PLAIN
        },
        &[r#"distT="12700""#, r#"distL="114300""#],
    );
}

#[test]
fn bordo_e_forma_restano() {
    stays(
        Picture {
            shape: r#"<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val 20000"/></a:avLst></a:prstGeom><a:noFill/><a:ln w="12700"><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></a:ln>"#,
            ..PLAIN
        },
        &[
            r#"prst="roundRect""#,
            r#"fmla="val 20000""#,
            r#" w="12700""#,
            r#"<a:schemeClr val="accent1"/>"#,
        ],
    );
}
