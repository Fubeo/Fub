//! Native ink and SVG pictures on WordCraft's document model: the work is `craft_docx::ink`'s,
//! on the parts and media this document holds. Added in Fub's vendored copy
//! (`vendor/wordcraft/UPSTREAM.md`).

use std::sync::Arc;

use wordcraft_doc::graphic::{Graphic, GraphicKind};
use wordcraft_doc::para::Float;
use wordcraft_doc::{Document, InlineObject};

pub use craft_docx::ink::{EMBEDDED_PARTS, INK_REL, INK_URI, INKML_CONTENT_TYPE, InkError, MAX_INK_BYTES, SVG_EXT, SVG_NS, SVG_PICTURES};

/// The InkML of a native ink graphic, as kept from its file or made by [`new_ink`].
pub fn ink_markup<'d>(doc: &'d Document, graphic: &Graphic) -> Option<&'d Arc<Vec<u8>>> {
    if graphic.kind != GraphicKind::Ink {
        return None;
    }
    let source = graphic.source.as_deref()?;
    let part = source.refs.iter().find(|r| !r.external && r.kind == INK_REL)?;
    doc.passthrough.get(&part.target)
}

/// The SVG companion of picture `media`, when it has one.
pub fn svg_of<'d>(doc: &'d Document, media: &str) -> Option<&'d Arc<Vec<u8>>> {
    doc.media.get(&svg_key_of(doc, media)?)
}

/// The media key of picture `media`'s SVG companion, when it has one.
pub fn svg_key_of(doc: &Document, media: &str) -> Option<String> {
    let list = doc.passthrough.get(SVG_PICTURES)?;
    String::from_utf8_lossy(list).lines().find_map(|line| match line.split_once('\t') {
        Some((picture, svg)) if picture == media && doc.media.contains_key(svg) => Some(svg.to_string()),
        _ => None,
    })
}

/// A new native ink object, `w` × `h` points, from an InkML document and a PNG picture of it (the
/// fallback). Its parts are added to `doc`; the object still has to be placed in a paragraph.
pub fn new_ink(doc: &mut Document, inkml: &[u8], preview_png: &[u8], w: f32, h: f32, alt: &str, float: Float) -> Result<InlineObject, InkError> {
    let float = crate::model_bridge::convert(float).map_err(|_| InkError::Data("object"))?;
    let made = on_parts(doc, |shared| craft_docx::ink::new_ink(shared, inkml, preview_png, w, h, alt, float))?;
    crate::model_bridge::object_from_shared(made).map_err(|_| InkError::Data("ink"))
}

/// A new picture, `w` × `h` points, that is an SVG with a PNG for readers without SVG. Its media
/// are added to `doc`; the object still has to be placed in a paragraph.
pub fn new_svg_picture(doc: &mut Document, svg: &[u8], png: &[u8], w: f32, h: f32, alt: &str, float: Float) -> Result<InlineObject, InkError> {
    let float = crate::model_bridge::convert(float).map_err(|_| InkError::Data("object"))?;
    let made = on_parts(doc, |shared| craft_docx::ink::new_svg_picture(shared, svg, png, w, h, alt, float))?;
    crate::model_bridge::object_from_shared(made).map_err(|_| InkError::Data("picture"))
}

/// Runs `make` on a shared-model document that holds `doc`'s kept parts and media (moved, not
/// copied), and gives them back with what `make` added.
fn on_parts<T>(doc: &mut Document, make: impl FnOnce(&mut craft_wordmodel::Document) -> T) -> T {
    let mut shared = craft_wordmodel::Document::default();
    shared.media = std::mem::take(&mut doc.media);
    shared.passthrough = std::mem::take(&mut doc.passthrough);
    let out = make(&mut shared);
    doc.media = std::mem::take(&mut shared.media);
    doc.passthrough = std::mem::take(&mut shared.passthrough);
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use wordcraft_doc::{CharProps, Paragraph, para_block};

    const INKML: &[u8] = br#"<ink xmlns="http://www.w3.org/2003/InkML"><trace>0 0, 10 10</trace></ink>"#;
    const PNG: &[u8] = b"\x89PNG\r\n\x1a\n0000";
    const SVG: &[u8] = br#"<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>"#;

    fn placed(made: &Document, object: InlineObject) -> Document {
        let mut doc = Document::default();
        doc.body.clear();
        let mut p = Paragraph::new();
        p.insert_object(0, object, &CharProps::default()).unwrap();
        doc.body.push(para_block(p));
        doc.passthrough = made.passthrough.clone();
        doc.media = made.media.clone();
        doc
    }

    fn first_object(doc: &Document) -> &InlineObject {
        doc.body.iter().find_map(|b| b.as_para()).and_then(|p| p.objects.first()).expect("an object")
    }

    #[test]
    fn new_ink_survives_a_save_as_ink() {
        let mut doc = Document::default();
        doc.media.insert("ink1.png".into(), Arc::new(PNG.to_vec()));
        let ink = new_ink(&mut doc, INKML, PNG, 72.0, 36.0, "firma", Float::default()).unwrap();
        // The media already there stay, and the new picture takes a free name.
        assert!(doc.media.contains_key("ink1.png") && doc.media.len() == 2, "{:?}", doc.media.keys());
        let back = crate::read(&crate::write(&placed(&doc, ink)).unwrap()).unwrap();
        let InlineObject::Graphic { graphic, .. } = first_object(&back) else { panic!("ink read back as something else") };
        assert_eq!(ink_markup(&back, graphic).map(|b| b.as_slice()), Some(INKML));
    }

    #[test]
    fn bad_data_leaves_the_document_as_it_was() {
        let mut doc = Document::default();
        doc.media.insert("a.png".into(), Arc::new(PNG.to_vec()));
        assert_eq!(new_ink(&mut doc, b"", PNG, 1.0, 1.0, "", Float::default()), Err(InkError::Data("InkML")));
        assert_eq!(new_svg_picture(&mut doc, b"<p/>", PNG, 1.0, 1.0, "", Float::default()), Err(InkError::Data("SVG")));
        assert!(doc.passthrough.is_empty() && doc.media.len() == 1);
    }

    #[test]
    fn an_svg_picture_keeps_its_svg_through_a_save() {
        let mut doc = Document::default();
        let picture = new_svg_picture(&mut doc, SVG, PNG, 120.0, 80.0, "disegno", Float::default()).unwrap();
        let back = crate::read(&crate::write(&placed(&doc, picture)).unwrap()).unwrap();
        let InlineObject::Image { media, .. } = first_object(&back) else { panic!("not a picture") };
        assert_eq!(back.media.get(media).map(|b| b.as_slice()), Some(PNG));
        assert_eq!(svg_of(&back, media).map(|b| b.as_slice()), Some(SVG));
    }
}
