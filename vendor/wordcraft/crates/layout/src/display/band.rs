//! A band of a page: what can show between two heights of it.
//!
//! A page as long as its document (the web view) is drawn a piece at a time: only the items that
//! can touch the band give their draws, whole and in the page's order, so a tile inside the band
//! gets the picture the whole page would give it. An item is left out only when it surely stays
//! clear: everything whose reach isn't plain from its placement is kept.

use super::{Document, InlineObject, Placed};
use crate::para::ParaLayout;

/// The heights `top..=bottom` of a page, in points.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Band {
    pub top: f32,
    pub bottom: f32,
}

impl Band {
    /// Whether something reaching from `top` to `bottom` touches the band. Not a number: yes.
    fn meets(&self, top: f32, bottom: f32) -> bool {
        !(bottom < self.top || top > self.bottom)
    }

    /// Whether `it` may draw inside the band.
    pub(super) fn may_show(&self, doc: &Document, it: &Placed) -> bool {
        match it {
            Placed::Fill { rect, .. } => self.meets(rect.y.min(rect.bottom()), rect.y.max(rect.bottom())),
            Placed::Rule { y0, y1, border, .. } => {
                let w = super::rule_width(border) + 1.0;
                self.meets(y0.min(*y1) - w, y0.max(*y1) + w)
            }
            Placed::Lines { story, path, para, turn, .. } if !turn.is_turned() => {
                let (top, bottom) = it.vertical_span();
                let reach = reach(para);
                self.meets(top - reach, bottom + reach) || carries_objects(doc.para(*story, path), para)
            }
            // Pictures, shapes and turned text can reach out of their frame (a shadow, a turn).
            _ => true,
        }
    }
}

/// How far the letters of `para` and their marks can reach out of their lines: a line can be
/// set shorter than its text, and an accent or a swash goes past the font's own height.
fn reach(para: &ParaLayout) -> f32 {
    para.styles.iter().map(|s| s.size.abs() * (s.rc.scale / 100.0).max(1.0) * 2.0 + s.shift.abs()).fold(0.0, f32::max) + 8.0
}

/// Whether the paragraph's lines draw more than letters: a picture, a shape or an equation can
/// be taller than an exact line, and text effects cast shadows.
fn carries_objects(p: Option<&wordcraft_doc::Paragraph>, para: &ParaLayout) -> bool {
    !(para.maths.is_empty() && para.rubies.is_empty() && para.enclosures.is_empty())
        || para.styles.iter().any(|s| s.rc.text_effects.is_some())
        || p.is_some_and(|p| {
            p.objects.iter().any(|o| {
                matches!(
                    o,
                    InlineObject::Image { .. }
                        | InlineObject::Graphic { .. }
                        | InlineObject::Shape { .. }
                        | InlineObject::Group { .. }
                        | InlineObject::Equation { .. }
                )
            })
        })
}
