//! **Le rese delle immagini** che la WebView non decodifica: un TIFF, un EMF o
//! un WMF dentro un documento diventano un PNG che la pagina dell'editor
//! dipinge (piano dell'editor Word, T22).
//!
//! - Un **TIFF** si decodifica col decodificatore delle immagini di WordCraft
//!   (`wordcraft_geom::picture`: la prima pagina, il fax CCITT, il tetto di
//!   memoria fissato prima di allocare, le compressioni che non si possono
//!   tenere a tetto rifiutate), e si riduce se un lato passa
//!   [`RENDITION_MAX_SIDE`].
//! - Un **EMF** o un **WMF** si legge con `craft-metafile` e si disegna con
//!   `tiny-skia`: tracciati, penne con estremi, giunti e tratteggi, bitmap,
//!   riempimenti a motivo, testo con i caratteri di WordCraft, ciascuno dentro
//!   la sua regione e i suoi tracciati di ritaglio. Le regole che decidono
//!   *come* (il tratteggio di una penna cosmetica, il limite dello spigolo, il
//!   colore medio di un motivo troppo fitto, la disposizione del testo) sono
//!   quelle di `wordcraft-layout`, le stesse dell'impaginazione e dell'export
//!   di WordCraft. Il disegno è a due pixel per pixel CSS a 96 dpi, e il lato
//!   più lungo non passa [`RENDITION_MAX_SIDE`].
//!
//! Un file ostile ha tetti di tempo ([`RENDITION_DEADLINE`]) e di memoria (i
//! limiti del lettore, quello della decodifica del TIFF e la tela); oltre, la
//! resa è un errore tipato, mai un'immagine a metà. Niente si scrive su disco:
//! le rese stanno in memoria ([`Renditions`]).

use std::collections::{HashMap, VecDeque};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};

use kurbo::{Affine, BezPath, PathEl, Rect, Shape};
use sha2::{Digest, Sha256};
use tiny_skia as sk;
use wordcraft_metafile::{Item, Kind, Picture, PlacedClip, PlacedItem};

/// Il lato più lungo di una resa, in pixel.
pub const RENDITION_MAX_SIDE: u32 = 4096;
/// Il tetto dei byte di un'immagine da rendere: quello delle immagini che la
/// pagina dell'editor legge (`MAX_IMAGE_BYTES` di `paint/images.ts`).
pub const RENDITION_INPUT_MAX_BYTES: usize = 64 * 1024 * 1024;
/// Quanto può durare una resa prima di arrendersi.
pub const RENDITION_DEADLINE: Duration = Duration::from_secs(10);

/// Pixel per punto: due pixel per pixel CSS (96 dpi, 72 punti per pollice),
/// nitido con lo zoom al 200% o su uno schermo denso.
const PIXELS_PER_POINT: f64 = 8.0 / 3.0;
/// Quanta memoria la decodifica di un TIFF può chiedere: una scansione A4 a
/// 600 dpi a colori ci sta, una tela dichiarata di decine di migliaia di pixel
/// per lato no.
const TIFF_BUDGET: u64 = 512 * 1024 * 1024;
/// Quanti byte di PNG si ricordano, e quante risposte (anche gli errori).
const CACHE_MAX_BYTES: usize = 64 * 1024 * 1024;
const CACHE_MAX_ENTRIES: usize = 1024;
/// Il lato di un motivo sotto cui si riempie col suo colore medio: un motivo
/// più fitto di così farebbe solo aliasing (pixel della resa).
const MIN_TILE_PX: f64 = 1.5;
/// Il lato più grande di una lettera disegnata, in pixel, quattro volte la tela
/// più larga: un corpo assurdo scritto nel file si salta invece di appiattire
/// milioni di segmenti (la regola di WordCraft, alla misura delle rese).
const MAX_GLYPH_PX: f64 = 4.0 * RENDITION_MAX_SIDE as f64;
/// Ogni quanti elementi del disegno si guarda l'orologio.
const DEADLINE_EVERY: usize = 64;

/// Perché un'immagine non ha una resa.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum RenditionError {
    /// Non è un TIFF, un EMF o un WMF: la WebView la sa già mostrare, o non è
    /// un'immagine.
    #[error("l'immagine non è un TIFF, un EMF o un WMF")]
    NotRenderable,
    /// I byte passano [`RENDITION_INPUT_MAX_BYTES`].
    #[error("l'immagine supera {limit} byte")]
    TooLarge { limit: usize },
    /// Il file non si legge, o non disegna niente che abbia una misura.
    #[error("l'immagine non si legge")]
    Unreadable,
    /// La resa ha passato [`RENDITION_DEADLINE`].
    #[error("la resa dell'immagine ha passato il tempo")]
    TooSlow,
}

type Key = [u8; 32];
type Answer = Result<Arc<Vec<u8>>, RenditionError>;

/// Le rese dell'host, una alla volta e ricordate per impronta del contenuto:
/// la stessa immagine in due documenti, o riaperta, non si rifà.
pub struct Renditions {
    cache: Mutex<Cache>,
    /// Una resa alla volta: ognuna può tenere centinaia di MiB (il lettore, la
    /// tela), e tante immagini chieste insieme non devono moltiplicarli.
    turn: Mutex<()>,
}

#[derive(Default)]
struct Cache {
    answers: HashMap<Key, Answer>,
    order: VecDeque<Key>,
    bytes: usize,
}

impl Default for Renditions {
    fn default() -> Self {
        Self::new()
    }
}

impl Renditions {
    pub fn new() -> Self {
        Renditions {
            cache: Mutex::new(Cache::default()),
            turn: Mutex::new(()),
        }
    }

    /// Il PNG di `bytes`, un TIFF, un EMF o un WMF, o perché non c'è.
    pub fn render(&self, bytes: &[u8]) -> Answer {
        if bytes.len() > RENDITION_INPUT_MAX_BYTES {
            return Err(RenditionError::TooLarge {
                limit: RENDITION_INPUT_MAX_BYTES,
            });
        }
        let key: Key = Sha256::digest(bytes).into();
        if let Some(answer) = self.cached(&key) {
            return answer;
        }
        let _turn = self.turn.lock().unwrap_or_else(PoisonError::into_inner);
        // Chi aspettava il turno trova la resa che l'altro ha appena fatto.
        if let Some(answer) = self.cached(&key) {
            return answer;
        }
        let answer = render_png(bytes, Instant::now() + RENDITION_DEADLINE).map(Arc::new);
        self.remember(key, answer.clone());
        answer
    }

    fn cached(&self, key: &Key) -> Option<Answer> {
        let cache = self.cache.lock().unwrap_or_else(PoisonError::into_inner);
        cache.answers.get(key).cloned()
    }

    fn remember(&self, key: Key, answer: Answer) {
        let size = answer.as_ref().map_or(0, |png| png.len());
        if size > CACHE_MAX_BYTES {
            return;
        }
        let mut cache = self.cache.lock().unwrap_or_else(PoisonError::into_inner);
        while cache.bytes + size > CACHE_MAX_BYTES || cache.order.len() >= CACHE_MAX_ENTRIES {
            let Some(old) = cache.order.pop_front() else {
                break;
            };
            if let Some(Ok(png)) = cache.answers.remove(&old) {
                cache.bytes -= png.len();
            }
        }
        cache.bytes += size;
        cache.order.push_back(key);
        cache.answers.insert(key, answer);
    }
}

/// Il PNG di un TIFF, un EMF o un WMF, entro `deadline`. Senza cache: la usa
/// [`Renditions`].
pub fn render_png(bytes: &[u8], deadline: Instant) -> Result<Vec<u8>, RenditionError> {
    let pixmap = if is_tiff(bytes) {
        tiff(bytes)?
    } else {
        match wordcraft_metafile::sniff(bytes) {
            Some(Kind::Emf | Kind::Wmf) => metafile(bytes, deadline)?,
            None => return Err(RenditionError::NotRenderable),
        }
    };
    pixmap.encode_png().map_err(|_| RenditionError::Unreadable)
}

fn is_tiff(bytes: &[u8]) -> bool {
    matches!(
        bytes.get(..4),
        Some(b"II*\0" | b"MM\0*" | b"II+\0" | b"MM\0+")
    )
}

/// La misura della resa di un disegno `width` × `height` (in punti, o nelle
/// unità del file quando non ne dice): a [`PIXELS_PER_POINT`], ridotta perché
/// il lato più lungo stia in [`RENDITION_MAX_SIDE`], almeno un pixel.
fn target(width: f64, height: f64, per_unit: f64) -> Option<(u32, u32)> {
    if !(width.is_finite() && height.is_finite() && width > 0.0 && height > 0.0) {
        return None;
    }
    let max = f64::from(RENDITION_MAX_SIDE);
    let k = per_unit.min(max / width.max(height));
    let side = |v: f64| (v * k).round().clamp(1.0, max) as u32;
    Some((side(width), side(height)))
}

/// Un TIFF: la prima pagina, entro il tetto di memoria, ridotta se serve.
fn tiff(bytes: &[u8]) -> Result<sk::Pixmap, RenditionError> {
    let rgba = wordcraft_geom::picture::decode(bytes, TIFF_BUDGET)
        .map_err(|_| RenditionError::Unreadable)?
        .into_rgba8();
    let (width, height) = rgba.dimensions();
    let mut data = rgba.into_raw();
    premultiply(&mut data);
    let size = sk::IntSize::from_wh(width, height).ok_or(RenditionError::Unreadable)?;
    let source = sk::Pixmap::from_vec(data, size).ok_or(RenditionError::Unreadable)?;
    let (w, h) =
        target(f64::from(width), f64::from(height), 1.0).ok_or(RenditionError::Unreadable)?;
    if (w, h) == (width, height) {
        return Ok(source);
    }
    let mut out = sk::Pixmap::new(w, h).ok_or(RenditionError::Unreadable)?;
    let scale = sk::Transform::from_scale(w as f32 / width as f32, h as f32 / height as f32);
    let paint = sk::PixmapPaint {
        quality: sk::FilterQuality::Bicubic,
        ..sk::PixmapPaint::default()
    };
    out.draw_pixmap(0, 0, source.as_ref(), &paint, scale, None);
    Ok(out)
}

/// Un EMF o un WMF disegnato sulla sua tela.
fn metafile(bytes: &[u8], deadline: Instant) -> Result<sk::Pixmap, RenditionError> {
    let picture = wordcraft_metafile::parse(bytes).map_err(|_| RenditionError::Unreadable)?;
    if Instant::now() > deadline {
        return Err(RenditionError::TooSlow);
    }
    if !picture.has_size() {
        return Err(RenditionError::Unreadable);
    }
    let (w, h) = target(
        f64::from(picture.width),
        f64::from(picture.height),
        PIXELS_PER_POINT,
    )
    .ok_or(RenditionError::Unreadable)?;
    let mut canvas = Canvas {
        pixmap: sk::Pixmap::new(w, h).ok_or(RenditionError::Unreadable)?,
        picture: &picture,
    };
    let frame = Rect::new(0.0, 0.0, f64::from(w), f64::from(h));
    for (n, item) in picture.place(frame, [0.0; 4]).into_iter().enumerate() {
        if n % DEADLINE_EVERY == 0 && Instant::now() > deadline {
            return Err(RenditionError::TooSlow);
        }
        canvas.draw(item);
    }
    Ok(canvas.pixmap)
}

struct Canvas<'a> {
    pixmap: sk::Pixmap,
    picture: &'a Picture,
}

impl Canvas<'_> {
    fn draw(&mut self, item: PlacedItem) {
        match item {
            PlacedItem::Path {
                path,
                fill,
                stroke,
                line,
                even_odd,
                region,
                clips,
            } => {
                let Some(shape) = to_sk(&path) else { return };
                let Some(mask) = self.mask(region.as_deref(), &clips) else {
                    return;
                };
                // Un tracciato senza area non si riempie (tiny-skia lo scarta
                // e lo scrive nel log): una linea ha solo la penna.
                let flat = shape.bounds().width() <= 0.0 || shape.bounds().height() <= 0.0;
                if let Some(color) = fill.filter(|_| !flat) {
                    self.pixmap.fill_path(
                        &shape,
                        &paint(color),
                        rule(even_odd),
                        sk::Transform::identity(),
                        mask.as_ref(),
                    );
                }
                if let Some((color, width)) = stroke {
                    self.pixmap.stroke_path(
                        &shape,
                        &paint(color),
                        &pen(width, &line, &path),
                        sk::Transform::identity(),
                        mask.as_ref(),
                    );
                }
            }
            PlacedItem::Bitmap {
                index,
                transform,
                region,
                clips,
                ..
            } => {
                let Some(Item::Bitmap {
                    width,
                    height,
                    rgba,
                    ..
                }) = self.picture.items.get(index)
                else {
                    return;
                };
                let Some(bitmap) = premultiplied(*width, *height, rgba) else {
                    return;
                };
                let Some(mask) = self.mask(region.as_deref(), &clips) else {
                    return;
                };
                // `transform` porta il quadrato unitario al suo posto: il
                // pixel della bitmap è un `1/width` × `1/height` di quello.
                let place = transform
                    * Affine::scale_non_uniform(1.0 / f64::from(*width), 1.0 / f64::from(*height));
                let paint = sk::PixmapPaint {
                    quality: sk::FilterQuality::Bilinear,
                    ..sk::PixmapPaint::default()
                };
                self.pixmap.draw_pixmap(
                    0,
                    0,
                    bitmap.as_ref(),
                    &paint,
                    affine(place),
                    mask.as_ref(),
                );
            }
            PlacedItem::Pattern {
                index,
                path,
                even_odd,
                tile,
                region,
                clips,
            } => {
                let Some(Item::Pattern { tile: t, .. }) = self.picture.items.get(index) else {
                    return;
                };
                let Some(shape) = to_sk(&path) else { return };
                let Some(mask) = self.mask(region.as_deref(), &clips) else {
                    return;
                };
                let c = tile.as_coeffs();
                let across = c[0].hypot(c[1]) * f64::from(t.width);
                let down = c[2].hypot(c[3]) * f64::from(t.height);
                let pixels = premultiplied(t.width, t.height, &t.rgba);
                let painted = match &pixels {
                    Some(pm) if across.max(down) >= MIN_TILE_PX => sk::Paint {
                        shader: sk::Pattern::new(
                            pm.as_ref(),
                            sk::SpreadMode::Repeat,
                            sk::FilterQuality::Nearest,
                            1.0,
                            affine(tile),
                        ),
                        anti_alias: true,
                        ..sk::Paint::default()
                    },
                    _ => paint(wordcraft_layout::metafile_average_color(&t.rgba)),
                };
                self.pixmap.fill_path(
                    &shape,
                    &painted,
                    rule(even_odd),
                    sk::Transform::identity(),
                    mask.as_ref(),
                );
            }
            PlacedItem::Text {
                index,
                transform,
                clip,
                region,
                clips,
            } => {
                let Some(Item::Text(text)) = self.picture.items.get(index) else {
                    return;
                };
                let Some(mut mask) = self.mask(region.as_deref(), &clips) else {
                    return;
                };
                if let Some(clip) = clip {
                    let Some(rect) = to_sk(&clip.to_path(0.1)) else {
                        return;
                    };
                    match mask.as_mut() {
                        Some(mask) => mask.intersect_path(
                            &rect,
                            sk::FillRule::Winding,
                            true,
                            sk::Transform::identity(),
                        ),
                        None => match self.mask_of(&rect, sk::FillRule::Winding) {
                            Some(made) => mask = Some(made),
                            None => return,
                        },
                    }
                }
                self.text(text, transform, mask.as_ref());
            }
        }
    }

    /// Il testo `t`: `tf` porta il suo spazio (lungo la linea di base, y in
    /// giù) alla tela. Lo sfondo opaco riempie prima le celle dei caratteri.
    fn text(&mut self, t: &wordcraft_metafile::Text, tf: Affine, mask: Option<&sk::Mask>) {
        let run = wordcraft_layout::metafile_text_run(t);
        let Some(lay) = run.layout(t) else { return };
        let canvas = Rect::new(
            0.0,
            0.0,
            f64::from(self.pixmap.width()),
            f64::from(self.pixmap.height()),
        );
        if let Some(background) = t.background {
            let [x0, y0, x1, y1] = lay.cell;
            let cell = tf * Rect::new(x0, y0, x1, y1).to_path(0.1);
            let b = cell.bounding_box();
            let finite = [b.x0, b.y0, b.x1, b.y1]
                .iter()
                .all(|v| v.is_finite() && v.abs() <= MAX_GLYPH_PX * 16.0);
            if x1 > x0 && finite && b.overlaps(canvas) {
                if let Some(cell) = to_sk(&cell) {
                    self.pixmap.fill_path(
                        &cell,
                        &paint(background),
                        sk::FillRule::Winding,
                        sk::Transform::identity(),
                        mask,
                    );
                }
            }
        }
        let color = paint(t.color);
        let fonts = wordcraft_fonts::FontDb::global();
        for ((face, glyph), (x, y)) in run.glyphs().zip(&lay.glyphs) {
            let k = lay.em / face.upem.max(1.0);
            let outline = fonts.outline(&face, glyph.gid);
            let place = tf * Affine::translate((*x, *y)) * Affine::scale(k);
            let bounds = place.transform_rect_bbox(outline.bounding_box());
            if !sane(bounds) || !bounds.overlaps(canvas) {
                continue;
            }
            let Some(shape) = to_sk(&outline) else {
                continue;
            };
            self.pixmap
                .fill_path(&shape, &color, sk::FillRule::Winding, affine(place), mask);
        }
    }

    /// La maschera di una regione e dei tracciati di ritaglio di un elemento:
    /// `Some(None)` quando non ce n'è nessuno, `None` quando non lasciano
    /// vedere niente.
    fn mask(
        &self,
        region: Option<&BezPath>,
        clips: &[Arc<PlacedClip>],
    ) -> Option<Option<sk::Mask>> {
        let mut mask: Option<sk::Mask> = None;
        let mut add = |path: &BezPath, fill: sk::FillRule| -> bool {
            let Some(shape) = to_sk(path) else {
                return false;
            };
            match mask.as_mut() {
                Some(mask) => mask.intersect_path(&shape, fill, true, sk::Transform::identity()),
                None => match self.mask_of(&shape, fill) {
                    Some(made) => mask = Some(made),
                    None => return false,
                },
            }
            true
        };
        if let Some(region) = region {
            if !add(region, sk::FillRule::Winding) {
                return None;
            }
        }
        for clip in clips {
            if !add(&clip.path, rule(clip.even_odd)) {
                return None;
            }
        }
        Some(mask)
    }

    fn mask_of(&self, shape: &sk::Path, fill: sk::FillRule) -> Option<sk::Mask> {
        let mut mask = sk::Mask::new(self.pixmap.width(), self.pixmap.height())?;
        mask.fill_path(shape, fill, true, sk::Transform::identity());
        Some(mask)
    }
}

/// La penna di un tracciato: larghezza (almeno un pixel, così una penna
/// cosmetica, larga 0, è un filo a ogni misura), estremi, giunti, limite dello
/// spigolo e tratteggio, con le regole di WordCraft.
fn pen(width: f64, line: &wordcraft_metafile::LineStyle, path: &BezPath) -> sk::Stroke {
    let mut stroke = sk::Stroke {
        width: width.max(1.0) as f32,
        miter_limit: wordcraft_layout::metafile_miter_limit(line.miter_limit),
        line_cap: match line.cap {
            wordcraft_metafile::Cap::Round => sk::LineCap::Round,
            wordcraft_metafile::Cap::Square => sk::LineCap::Square,
            wordcraft_metafile::Cap::Flat => sk::LineCap::Butt,
        },
        line_join: match line.join {
            wordcraft_metafile::Join::Round => sk::LineJoin::Round,
            wordcraft_metafile::Join::Bevel => sk::LineJoin::Bevel,
            wordcraft_metafile::Join::Miter => sk::LineJoin::Miter,
        },
        dash: None,
    };
    if !line.dash.is_empty() {
        if let Some(mut dash) =
            wordcraft_layout::metafile_dashes(&line.dash, width == 0.0, 1.0, path.perimeter(1.0))
        {
            // Un elenco dispari si ripete, come in SVG: tiny-skia vuole coppie.
            if dash.len() % 2 == 1 {
                dash.extend_from_within(..);
            }
            stroke.dash = sk::StrokeDash::new(dash.into_iter().map(|d| d as f32).collect(), 0.0);
        }
    }
    stroke
}

fn paint(color: [u8; 4]) -> sk::Paint<'static> {
    let mut paint = sk::Paint::default();
    paint.set_color_rgba8(color[0], color[1], color[2], color[3]);
    paint.anti_alias = true;
    paint
}

fn rule(even_odd: bool) -> sk::FillRule {
    if even_odd {
        sk::FillRule::EvenOdd
    } else {
        sk::FillRule::Winding
    }
}

fn affine(a: Affine) -> sk::Transform {
    let [sx, ky, kx, sy, tx, ty] = a.as_coeffs().map(|v| v as f32);
    sk::Transform::from_row(sx, ky, kx, sy, tx, ty)
}

/// Un rettangolo finito e non più grande di [`MAX_GLYPH_PX`] per lato.
fn sane(b: Rect) -> bool {
    [b.x0, b.y0, b.x1, b.y1].iter().all(|v| v.is_finite())
        && b.width() <= MAX_GLYPH_PX
        && b.height() <= MAX_GLYPH_PX
}

/// Una bitmap RGBA con l'alfa dritto, premoltiplicata per la tela.
fn premultiplied(width: u32, height: u32, rgba: &[u8]) -> Option<sk::Pixmap> {
    let size = sk::IntSize::from_wh(width, height)?;
    if rgba.len() != (width as usize) * (height as usize) * 4 {
        return None;
    }
    let mut data = rgba.to_vec();
    premultiply(&mut data);
    sk::Pixmap::from_vec(data, size)
}

/// RGBA con l'alfa dritto → premoltiplicato, come lo vuole la tela di tiny-skia.
fn premultiply(data: &mut [u8]) {
    for px in data.chunks_exact_mut(4) {
        let a = u16::from(px[3]);
        for c in &mut px[..3] {
            *c = ((u16::from(*c) * a + 127) / 255) as u8;
        }
    }
}

/// Un tracciato di kurbo per tiny-skia; `None` se è vuoto o non finito.
fn to_sk(path: &BezPath) -> Option<sk::Path> {
    let mut out = sk::PathBuilder::new();
    let p = |v: f64| v as f32;
    for el in path.elements() {
        match *el {
            PathEl::MoveTo(a) => out.move_to(p(a.x), p(a.y)),
            PathEl::LineTo(a) => out.line_to(p(a.x), p(a.y)),
            PathEl::QuadTo(a, b) => out.quad_to(p(a.x), p(a.y), p(b.x), p(b.y)),
            PathEl::CurveTo(a, b, c) => {
                out.cubic_to(p(a.x), p(a.y), p(b.x), p(b.y), p(c.x), p(c.y))
            }
            PathEl::ClosePath => out.close(),
        }
    }
    out.finish()
}

#[cfg(test)]
mod tests;
