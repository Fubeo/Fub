//! L'inchiostro nella proiezione: i tratti di un inchiostro tenuto, letti dal
//! suo InkML e portati nella misura dell'oggetto, e il ritorno a InkML.

use wordcraft_doc::{Document, InlineObject};

use super::{Budget, InkLine, InkShape};

/// I tratti di un inchiostro tenuto, quando il suo InkML si legge: in punti
/// dall'angolo dell'oggetto, i tratti portati nella sua misura.
pub(super) fn ink_shape(
    document: &Document,
    object: &InlineObject,
    left: &Budget,
) -> Option<InkShape> {
    let InlineObject::Graphic { w, h, graphic, .. } = object else {
        return None;
    };
    let bytes = wordcraft_docx::ink::ink_markup(document, graphic)?;
    if bytes.len() > left.get() {
        return None;
    }
    let ink = fub_ink::inkml::from_inkml(std::str::from_utf8(bytes).ok()?).ok()?;
    left.set(left.get() - bytes.len());
    Some(InkShape::fitted(&ink, *w, *h))
}

impl InkShape {
    /// I tratti di `ink` portati in un riquadro `w` × `h` dall'angolo in alto
    /// a sinistra, senza deformarli.
    pub fn fitted(ink: &fub_ink::inkml::InkDocument, w: f32, h: f32) -> InkShape {
        let points = ink.strokes.iter().flat_map(|stroke| stroke.samples.iter());
        let (mut x0, mut y0, mut x1, mut y1) = (f64::MAX, f64::MAX, f64::MIN, f64::MIN);
        for sample in points {
            x0 = x0.min(sample.x);
            y0 = y0.min(sample.y);
            x1 = x1.max(sample.x);
            y1 = y1.max(sample.y);
        }
        let (bw, bh) = ((x1 - x0).max(1e-6), (y1 - y0).max(1e-6));
        // Un riquadro vuoto o fuori misura lascia i tratti nella loro scala.
        let scale = if x0 <= x1 && w > 0.0 && h > 0.0 {
            (f64::from(w) / bw).min(f64::from(h) / bh).min(1.0)
        } else {
            1.0
        };
        let (x0, y0) = if x0 <= x1 { (x0, y0) } else { (0.0, 0.0) };
        InkShape {
            strokes: ink
                .strokes
                .iter()
                .map(|stroke| InkLine {
                    color: stroke.brush.color.clone(),
                    width: (stroke.brush.width * scale) as f32,
                    hl: stroke.brush.highlighter,
                    pen: if stroke.brush.highlighter {
                        None
                    } else {
                        stroke.brush.pen.clone()
                    },
                    xy: stroke
                        .samples
                        .iter()
                        .flat_map(|s| [((s.x - x0) * scale) as f32, ((s.y - y0) * scale) as f32])
                        .collect(),
                    p: if stroke.samples.iter().all(|s| s.p.is_some()) {
                        stroke
                            .samples
                            .iter()
                            .map(|s| s.p.unwrap_or(0.5) as f32)
                            .collect()
                    } else {
                        Vec::new()
                    },
                })
                .collect(),
        }
    }

    /// Lo stesso inchiostro per InkML.
    pub fn to_ink(&self) -> fub_ink::inkml::InkDocument {
        fub_ink::inkml::InkDocument {
            strokes: self
                .strokes
                .iter()
                .map(|line| fub_ink::inkml::InkStroke {
                    brush: line.brush(),
                    samples: line
                        .xy
                        .chunks_exact(2)
                        .enumerate()
                        .map(|(i, xy)| fub_ink::sample::Sample {
                            x: f64::from(xy[0]),
                            y: f64::from(xy[1]),
                            p: line.p.get(i).map(|p| f64::from(*p)),
                            t: i as f64 * 8.0,
                            tilt: None,
                        })
                        .collect(),
                })
                .collect(),
        }
    }
}

impl InkLine {
    /// Il pennello InkML del tratto. La penna di Fub diventa ciò che Word sa
    /// fare: la Calligrafia una punta rettangolare dritta, alta quanto il suo
    /// taglio (angolo e fissità si perdono); il Pennarello uno spessore che
    /// non segue la pressione. Il nome della penna viaggia in `fubPen`.
    pub fn brush(&self) -> fub_ink::inkml::InkBrush {
        let width = f64::from(self.width);
        let pen = if self.hl { None } else { self.pen.as_deref() };
        let calligraphy = pen == Some("calligraphy");
        fub_ink::inkml::InkBrush {
            color: self.color.clone(),
            width,
            height: if calligraphy { width.min(1.0) } else { width },
            tip: if self.hl || calligraphy {
                fub_ink::inkml::InkTip::Rectangle
            } else {
                fub_ink::inkml::InkTip::Ellipse
            },
            highlighter: self.hl,
            transparency: if self.hl { 128 } else { 0 },
            ignore_pressure: pen == Some("marker"),
            pen: pen.map(str::to_owned),
        }
    }
}
