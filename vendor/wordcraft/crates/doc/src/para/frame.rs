//! What a file says of a drawing's frame that Fub neither shows nor edits. Added in Fub's
//! vendored copy.

use super::{Deserialize, Serialize};
use crate::connector::KeptExtension;

/// Longest name or identifier kept, in characters.
pub const MAX_FRAME_NAME: usize = 1_000;

/// The parts of a drawing's frame kept as the file had them, so a save writes them back: the name
/// the user gave it, its locks, the identifiers other programs track it by, and a picture's
/// outline. Empty for a drawing made here. Every `String` of markup stands on its own (it declares
/// its namespaces) and names no relationship.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Default)]
#[serde(default, rename_all = "camelCase")]
pub struct KeptFrame {
    /// `wp:docPr/@name`, unless it is one the writer numbers itself.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// `pic:cNvPr/@name`, unless it is the image's file name, which the writer gives itself.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub picture_name: Option<String>,
    /// `wp14:anchorId` and `wp14:editId`.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub anchor_id: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub edit_id: String,
    /// `wp:anchor/@locked`: the anchor stays on its paragraph.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub locked: bool,
    /// `wp:anchor/@allowOverlap="0"`.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub no_overlap: bool,
    /// The distances from the text the model has no place for: an inline drawing's, or left and
    /// right ones that differ. Points: top, bottom, left, right.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dist: Option<[f32; 4]>,
    /// The whole `wp:cNvGraphicFramePr`, when it locks something.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub frame_locks: String,
    /// The whole `pic:cNvPicPr`, when it says more than the writer does.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub picture_locks: String,
    /// `wp14:sizeRelH` and `wp14:sizeRelV` of 0 %, which leave the object its own size.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub own_size: String,
    /// The extensions of `wp:docPr`, `pic:cNvPr` and `a:blip` the model doesn't read.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub extensions: Vec<KeptExtension>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub picture_extensions: Vec<KeptExtension>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub blip_extensions: Vec<KeptExtension>,
    /// `a:blip/@cstate`: how far the image was compressed.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub compression: String,
    /// A picture's own `a:prstGeom`, when it isn't the plain rectangle.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub geometry: String,
    /// A picture's fill and outline (`a:noFill`, `a:solidFill`, `a:ln`).
    #[serde(skip_serializing_if = "String::is_empty")]
    pub outline: String,
}

impl KeptFrame {
    pub fn is_empty(&self) -> bool {
        *self == KeptFrame::default()
    }

    /// The frame round another image: what described the old image's bytes goes.
    pub fn forget_image(&mut self) {
        self.picture_name = None;
        self.compression.clear();
        self.blip_extensions.clear();
    }

    /// The frame without the picture's own shape and outline, for a command that gives it others.
    pub fn forget_outline(&mut self) {
        self.geometry.clear();
        self.outline.clear();
    }
}
