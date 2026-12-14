//! Fub: the natural size of a picture, as `wordcraft_render::{image_size, metafile_size}` give it
//! upstream. The renderer isn't in Fub's copy, so these two read headers here, unchanged.

/// The pixel size of a raster picture (PNG, JPEG, GIF, WebP, BMP, TIFF), or None.
pub fn image_size(bytes: &[u8]) -> Option<(u32, u32)> {
    wordcraft_geom::picture::dimensions(bytes)
}

/// The natural size in points of a Windows Metafile or Enhanced Metafile picture, and the file
/// extension it is stored under (`"wmf"` or `"emf"`), or None for anything else (#802). Very large
/// frames are scaled down to 22 inches on the longer side, keeping the shape.
pub fn metafile_size(bytes: &[u8]) -> Option<(f32, f32, &'static str)> {
    if !craft_metafile::is_metafile(bytes) {
        return None;
    }
    // The frame comes from the header where the file has one, so no bitmap is decoded for it.
    let (w, h) = craft_metafile::size(bytes).ok()?;
    if !(w.is_finite() && h.is_finite() && w > 0.0 && h > 0.0) {
        return None;
    }
    let k = (1584.0 / w.max(h)).min(1.0);
    // An EMF starts with its header record, type 1.
    let ext = if bytes.get(..4) == Some(&[1, 0, 0, 0]) { "emf" } else { "wmf" };
    Some((w * k, h * k, ext))
}
