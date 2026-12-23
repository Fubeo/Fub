//! Offset Path and Outline Stroke.

use kurbo::{BezPath, PathEl, Stroke, StrokeOpts};
use vectorcraft_geom::{FillRule, PathData, SubPath};

pub use kurbo::{Cap, Join};

use linesweeper::topology::{ContourIdx, Contours};

use crate::boolean::{Arrangement, DEFAULT_PRECISION, Tidy, all_contours_to_path, contours_to_path, fill_bezpath, normalize_bez};
use crate::edit::remove_redundant_points;

/// Flattening/fit tolerance handed to kurbo's stroker.
const STROKE_TOL: f64 = 1e-3;

/// Drop collinear and coincident spine vertices before stroking (#3446). Uses `tol` only for
/// redundancy; does not simplify or refit the spine.
fn compact_stroke_spine(bp: &BezPath, tol: f64) -> BezPath {
    if bp.elements().is_empty() {
        return BezPath::new();
    }
    let tol = if tol.is_finite() && tol > 0.0 { tol } else { STROKE_TOL };
    remove_redundant_points(&PathData::from_bezpath(bp), tol).to_bezpath()
}

fn stroke_bez(bp: &BezPath, width: f64, cap: Cap, join: Join, miter_limit: f64) -> BezPath {
    let spine = compact_stroke_spine(bp, STROKE_TOL);
    let style = Stroke::new(width).with_join(join).with_caps(cap).with_miter_limit(miter_limit.max(1.0));
    close_all(&kurbo::stroke(spine.iter(), &style, &StrokeOpts::default(), STROKE_TOL))
}

/// Like [`stroke_bez`] but without [`compact_stroke_spine`] (regression baseline in unit tests).
#[cfg(test)]
fn stroke_bez_without_spine_compact(bp: &BezPath, width: f64, cap: Cap, join: Join, miter_limit: f64) -> BezPath {
    let style = Stroke::new(width).with_join(join).with_caps(cap).with_miter_limit(miter_limit.max(1.0));
    close_all(&kurbo::stroke(bp.iter(), &style, &StrokeOpts::default(), STROKE_TOL))
}

/// kurbo's stroker may leave the outline of an open path without a final `ClosePath`.
fn close_all(bp: &BezPath) -> BezPath {
    let mut out = BezPath::new();
    let mut open = false;
    for el in bp.iter() {
        match el {
            PathEl::MoveTo(_) => {
                if open {
                    out.close_path();
                }
                open = true;
            }
            PathEl::ClosePath => open = false,
            _ => {}
        }
        out.push(el);
    }
    if open {
        out.close_path();
    }
    out
}

/// Object → Path → Outline Stroke: the filled area painted by stroking `path` with `width`.
/// Overlaps produced by the stroker are removed, so the result is a clean compound path.
pub fn outline_stroke(path: &PathData, width: f64, cap: Cap, join: Join, miter_limit: f64) -> PathData {
    if width <= 0.0 || !width.is_finite() || path.is_empty() {
        return PathData::default();
    }
    stroke_region(&[stroke_bez(&path.to_bezpath(), width, cap, join, miter_limit)])
}

/// The area covered by stroke outlines (each filled with the non-zero rule, open subpaths
/// closed) as one clean path: overlaps removed and the stroker's pieces refitted.
pub fn stroke_region(outlines: &[BezPath]) -> PathData {
    let tidy = Tidy::free(DEFAULT_PRECISION);
    let parts: Vec<BezPath> = outlines.iter().map(close_all).filter(|o| !o.elements().is_empty()).collect();
    if let [one] = &parts[..] {
        return normalize_bez(one, FillRule::NonZero).map(|c| all_contours_to_path(&c, &tidy)).unwrap_or_default();
    }
    // Each outline is normalised on its own first: a hollow arrowhead may wind against the line
    // it overlaps, and the raw windings would cancel there under the non-zero rule.
    let mut all = BezPath::new();
    for p in &parts {
        if let Ok(c) = normalize_bez(p, FillRule::NonZero) {
            for ct in c.contours() {
                all.extend(ct.path.iter());
            }
        }
    }
    if all.elements().is_empty() {
        return PathData::default();
    }
    normalize_bez(&all, FillRule::NonZero).map(|c| all_contours_to_path(&c, &tidy)).unwrap_or_default()
}

/// Object → Path → Offset Path. Positive `delta` grows the filled area, negative insets it.
/// Closed subpaths are treated as a non-zero filled region; open subpaths are outlined with a
/// stroke of width `2|delta|` (butt caps). An open subpath whose last anchor sits on its first is
/// offset as a closed one.
pub fn offset_path(path: &PathData, delta: f64, join: Join, miter_limit: f64) -> PathData {
    if !delta.is_finite() || path.is_empty() {
        return PathData::default();
    }
    let subpaths: Vec<SubPath> = path.subpaths.iter().map(close_if_ends_meet).collect();
    let closed = PathData::new(subpaths.iter().filter(|s| s.closed && s.anchors.len() > 1).cloned().collect());
    let open: Vec<SubPath> = subpaths.into_iter().filter(|s| !s.closed && s.anchors.len() > 1).collect();
    let d = delta.abs();
    let fill = fill_bezpath(&closed);
    let ring = if d > 0.0 { stroke_bez(&closed.to_bezpath(), 2.0 * d, Cap::Butt, join, miter_limit) } else { BezPath::new() };
    let open_bp = if d > 0.0 && !open.is_empty() {
        stroke_bez(&PathData::new(open).to_bezpath(), 2.0 * d, Cap::Butt, join, miter_limit)
    } else {
        BezPath::new()
    };
    let Ok(arr) = Arrangement::new(vec![(fill, FillRule::NonZero), (ring, FillRule::NonZero), (open_bp, FillRule::NonZero)]) else {
        return PathData::default();
    };
    let c = if delta >= 0.0 { arr.contours(|m| m[0] || m[1] || m[2]) } else { arr.contours(|m| m[0] && !m[1]) };
    // When `d` exceeds a curvature radius the stroker's inner offset inverts and its loops cancel
    // winding, leaving faces uncovered that are really within `d` of the path. Every face of the
    // true offset is bounded by arrangement edges, so a contour is spurious iff a point deep inside
    // it lies closer than `d`: holes when growing, islands when insetting.
    let src = path.to_bezpath();
    // The point is taken inside the face the contour bounds, its children cut out: a point inside
    // the outer boundary alone may fall in a counter, next to the path, and drop a true island
    // (vectorcraft#12686).
    let drop_outer = delta < 0.0;
    let contours: Vec<_> = c.contours().collect();
    let tree = nesting(&c);
    let mut children = vec![Vec::new(); contours.len()];
    for (i, k) in tree.iter().enumerate() {
        if let Some(p) = k.parent {
            children[p].push(i);
        }
    }
    let face = |i: usize| {
        let mut f = contours[i].path.clone();
        for &ch in &children[i] {
            f.extend(contours[ch].path.iter());
        }
        f
    };
    let spurious: Vec<bool> = (0..contours.len())
        .map(|i| tree[i].outer == drop_outer && deep_point(&face(i)).is_some_and(|p| dist_to(&src, p) < d * (1.0 - 1e-4) - 1e-6))
        .collect();
    if !spurious.contains(&true) {
        return all_contours_to_path(&c, &Tidy::free(DEFAULT_PRECISION));
    }
    let keep = (0..spurious.len()).filter(|&i| !has_marked_ancestor(&tree, i, &spurious)).map(ContourIdx);
    contours_to_path(&c, keep, &Tidy::free(DEFAULT_PRECISION))
}

/// An open subpath of three or more anchors whose last anchor lies within 1e-6 of its first (the
/// test Object → Path → Join applies to one path) as a closed subpath: the last anchor is merged
/// into the first, which takes its in-handle. Any other subpath is returned unchanged.
fn close_if_ends_meet(sp: &SubPath) -> SubPath {
    let mut sp = sp.clone();
    if !sp.closed
        && sp.anchors.len() > 2
        && sp.anchors.first().zip(sp.anchors.last()).is_some_and(|(f, l)| f.p.distance(l.p) < 1e-6)
        && let Some(last) = sp.anchors.pop()
        && let Some(first) = sp.anchors.first_mut()
    {
        first.h_in = last.h_in;
        sp.closed = true;
    }
    sp
}

/// Where a contour lies in the output of a pass.
struct Nested {
    /// It bounds a face from outside; a hole otherwise.
    outer: bool,
    /// The smallest contour around it, of the other kind.
    parent: Option<usize>,
}

/// The nesting of the contours of `c`. Patch di Fub (`0012-rientro-con-i-fori`): the sweep walks
/// two holes that touch at a point as one loop and marks the second an outer contour inside the
/// first, winding against its flag (see `pathfinder::face_groups`). An inset dropped such a hole
/// as a spurious island. When a flag and a winding disagree the nesting is read from the geometry.
fn nesting(c: &Contours) -> Vec<Nested> {
    use kurbo::{ParamCurve, Shape};
    let areas: Vec<f64> = c.contours().map(|k| k.path.area()).collect();
    if c.contours().zip(&areas).all(|(k, &a)| k.outer == (a > 0.0)) {
        return c.contours().map(|k| Nested { outer: k.outer, parent: k.parent.map(|ContourIdx(p)| p) }).collect();
    }
    let boxes: Vec<kurbo::Rect> = c.contours().map(|k| k.path.bounding_box()).collect();
    c.contours()
        .zip(&areas)
        .map(|(k, &a)| {
            let outer = a > 0.0;
            // Contours share no edge, so the middle of a piece is strictly inside or outside the others.
            let parent = k.path.segments().next().map(|s| s.eval(0.5)).and_then(|p| {
                c.contours()
                    .enumerate()
                    .filter(|&(j, o)| (areas[j] > 0.0) != outer && boxes[j].contains(p) && o.path.winding(p) != 0)
                    .min_by(|(j, _), (k, _)| areas[*j].abs().total_cmp(&areas[*k].abs()))
                    .map(|(j, _)| j)
            });
            Nested { outer, parent }
        })
        .collect()
}

fn has_marked_ancestor(tree: &[Nested], mut i: usize, marked: &[bool]) -> bool {
    loop {
        if marked[i] {
            return true;
        }
        match tree[i].parent {
            Some(p) => i = p,
            None => return false,
        }
    }
}

/// A point well inside the face that the closed subpaths of `bp` bound under the even-odd rule: the
/// midpoint of its widest span on three horizontal lines. The lines meet the curves themselves,
/// because flattening moves a wall thinner than its tolerance off the face.
fn deep_point(bp: &BezPath) -> Option<kurbo::Point> {
    use kurbo::{ParamCurve, ParamCurveExtrema, Shape};
    let r = bp.bounding_box();
    if !(r.width() > 0.0 && r.height() > 0.0) {
        return None;
    }
    let lines = [0.5, 0.3, 0.7].map(|f| r.y0 + r.height() * f);
    let mut crossings = [const { Vec::new() }; 3];
    for seg in bp.segments() {
        // Between two extrema a segment only rises or only falls, so it meets each line at most once.
        let (mut t0, mut y0) = (0.0, seg.start().y);
        for t1 in seg.extrema().into_iter().chain([1.0]) {
            let y1 = if t1 < 1.0 { seg.eval(t1).y } else { seg.end().y };
            for (&y, xs) in lines.iter().zip(&mut crossings) {
                if (y0 <= y) != (y1 <= y) {
                    xs.push(x_at_height(&seg, t0, t1, y));
                }
            }
            (t0, y0) = (t1, y1);
        }
    }
    let mut best: Option<(f64, kurbo::Point)> = None;
    for (y, mut xs) in lines.into_iter().zip(crossings) {
        xs.sort_by(f64::total_cmp);
        for w in xs.as_chunks::<2>().0 {
            let span = w[1] - w[0];
            if best.is_none_or(|(b, _)| span > b) {
                best = Some((span, kurbo::Point::new((w[0] + w[1]) / 2.0, y)));
            }
        }
    }
    best.map(|(_, p)| p)
}

/// The x at which `seg` passes height `y` between `t0` and `t1`, two parameters on either side of it
/// between which `seg` only rises or only falls.
fn x_at_height(seg: &kurbo::PathSeg, mut t0: f64, mut t1: f64, y: f64) -> f64 {
    use kurbo::ParamCurve;
    if let kurbo::PathSeg::Line(l) = seg {
        return l.p0.x + (y - l.p0.y) / (l.p1.y - l.p0.y) * (l.p1.x - l.p0.x);
    }
    let first = seg.eval(t0).y <= y;
    // 52 halvings bring the two parameters as close together as an `f64` can tell apart near 1.
    for _ in 0..52 {
        let t = 0.5 * (t0 + t1);
        if (seg.eval(t).y <= y) == first { t0 = t } else { t1 = t }
    }
    seg.eval(0.5 * (t0 + t1)).x
}

fn dist_to(bp: &BezPath, p: kurbo::Point) -> f64 {
    use kurbo::ParamCurveNearest;
    bp.segments().map(|s| s.nearest(p, 1e-6).distance_sq).fold(f64::INFINITY, f64::min).sqrt()
}

#[cfg(test)]
mod tests {
    use kurbo::Shape;

    use super::*;

    #[test]
    fn stroke_region_unites_outlines_whatever_their_winding() {
        // A bar, and a square ring wound the other way that the bar runs into.
        let bar = kurbo::Rect::new(0.0, 0.0, 20.0, 4.0).to_path(0.1);
        let mut ring = kurbo::Rect::new(10.0, -8.0, 26.0, 12.0).to_path(0.1).reverse_subpaths();
        ring.extend(kurbo::Rect::new(14.0, -4.0, 22.0, 8.0).to_path(0.1).iter());
        let region = stroke_region(&[bar, ring]);
        let area = crate::area(&region, FillRule::NonZero);
        // Ring 16·20 − 8·12 = 224, plus the bar outside it (10·4) and inside its hole (6·4).
        assert!((area - (224.0 + 40.0 + 24.0)).abs() < 1e-6, "{area}");
    }

    #[test]
    fn miter_offset_finishes_where_the_sweep_used_to_loop() {
        // Issue #1028: with linesweeper 0.4 the sweep over this miter offset never finished and
        // its memory grew without bound, freezing the app. A synthetic outline (found by search)
        // with the same failure as the reported glyph; the exact coordinates matter.
        const OUTLINE: &str = "M74.359137297823,82.83738194552835 L88.097432485874,103.04979803227248 \
            L67.06936731196308,105.95779886823588 L53.29382873396223,98.53943925153727 \
            L29.684713319694094,94.17996020306241 L41.65480824807079,75.639672165115 \
            Q47.491034578751446,52.12555333014565 46.157302824282816,55.67193079127421 \
            Q69.08365151786553,53.9608681393331 68.37499772324333,51.17242466680129 \
            Q74.4136309339628,75.13284223919301 71.3309887459222,73.69128869058812 Z";
        let path = PathData::from_bezpath(&BezPath::from_svg(OUTLINE).unwrap());
        let (tx, rx) = std::sync::mpsc::channel();
        let input = path.clone();
        std::thread::spawn(move || tx.send(offset_path(&input, 1.8350459854022054, Join::Miter, 4.0)));
        let Ok(out) = rx.recv_timeout(std::time::Duration::from_secs(30)) else {
            // the stuck sweep keeps allocating on its thread: end the test binary now
            eprintln!("Offset Path didn't finish in 30 s (issue #1028)");
            std::process::exit(101);
        };
        let (before, after) = (crate::area(&path, FillRule::NonZero), crate::area(&out, FillRule::NonZero));
        assert_eq!(out.subpaths.len(), 1);
        assert!(after > before, "{before} → {after}");
    }

    fn outline_max_deviation(a: &BezPath, b: &BezPath) -> f64 {
        use kurbo::ParamCurve;
        use vectorcraft_geom::Point;
        let pa = PathData::from_bezpath(a);
        let pb = PathData::from_bezpath(b);
        let mut worst: f64 = 0.0;
        for (src, dst) in [(a, &pb), (b, &pa)] {
            for seg in src.segments() {
                for i in 0..=12 {
                    let p = seg.eval(i as f64 / 12.0);
                    let pt = Point::new(p.x, p.y);
                    worst = worst.max(dst.nearest(pt).unwrap().4);
                }
            }
        }
        worst
    }

    #[test]
    fn compact_stroke_spine_drops_colinear_points_without_moving_curved_outlines() {
        let width = 10.0;
        let cap = Cap::Round;
        let join = Join::Round;
        let miter = 4.0;
        // Dense colinear spine: compact outline should match the uncompacted one closely.
        let dense: Vec<vectorcraft_geom::Point> = (0..=40).map(|i| vectorcraft_geom::Point::new(i as f64 * 2.5, 50.0)).collect();
        let dense_path = PathData::single(SubPath::polyline(&dense, false));
        let dense_bez = dense_path.to_bezpath();
        let compact = stroke_bez(&dense_bez, width, cap, join, miter);
        let raw = stroke_bez_without_spine_compact(&dense_bez, width, cap, join, miter);
        assert!(outline_max_deviation(&compact, &raw) <= 1e-3, "colinear compaction must not refit the stroke outline");
        let sparse =
            PathData::single(SubPath::polyline(&[vectorcraft_geom::Point::new(0.0, 50.0), vectorcraft_geom::Point::new(100.0, 50.0)], false));
        let sparse_outline = outline_stroke(&sparse, width, cap, join, miter);
        let compact_region = stroke_region(&[compact]);
        assert!(
            outline_max_deviation(&compact_region.to_bezpath(), &sparse_outline.to_bezpath()) <= 1e-3,
            "compacted colinear spine should outline like the endpoints alone"
        );
        // Sampled arc: only redundant vertices are removed; outline must track the raw stroke.
        let arc: Vec<vectorcraft_geom::Point> = (0..=32)
            .map(|i| {
                let t = i as f64 / 32.0 * std::f64::consts::PI;
                vectorcraft_geom::Point::new(50.0 + 50.0 * t.cos(), 50.0 + 8.0 * t.sin())
            })
            .collect();
        let arc_bez = PathData::single(SubPath::polyline(&arc, false)).to_bezpath();
        let arc_compact = stroke_bez(&arc_bez, width, cap, join, miter);
        let arc_raw = stroke_bez_without_spine_compact(&arc_bez, width, cap, join, miter);
        assert!(outline_max_deviation(&arc_compact, &arc_raw) <= 1e-3, "curved spine compaction must not refit the stroke outline");
    }

    /// A filled bar whose only counter is a thin slit across its middle: the widest span of the
    /// outer boundary runs through the slit, within any small inset of the outline.
    fn slit_bar() -> PathData {
        let mut bp = BezPath::new();
        bp.move_to((0.0, 0.0));
        bp.line_to((100.0, 0.0));
        bp.line_to((100.0, 40.0));
        bp.line_to((0.0, 40.0));
        bp.close_path();
        bp.move_to((10.0, 19.5));
        bp.line_to((10.0, 20.5));
        bp.line_to((90.0, 20.5));
        bp.line_to((90.0, 19.5));
        bp.close_path();
        PathData::from_bezpath(&bp)
    }

    /// An inset keeps a shape whose counter runs through its middle (vectorcraft#12686: glyphs such
    /// as a "g" vanished under small negative offsets and came back under larger ones).
    #[test]
    fn inset_keeps_a_shape_with_a_counter_through_its_middle() {
        let bar = slit_bar();
        for d in [0.25, 0.5, 1.0, 2.0] {
            let inset = offset_path(&bar, -d, Join::Round, 4.0).to_bezpath();
            let width = inset.bounding_box().width();
            assert!((width - (100.0 - 2.0 * d)).abs() < 0.01, "inset by {d} left a bar {width} wide");
            assert_eq!(inset.winding(kurbo::Point::new(50.0, 20.0)), 0, "inset by {d} filled the slit");
        }
    }

    /// Growing a frame keeps the gap around an island that runs through the middle of its hole: the
    /// widest span of the hole's outline runs through the island.
    #[test]
    fn growing_keeps_the_gap_around_an_island_through_its_middle() {
        let mut frame = kurbo::Rect::new(-20.0, -20.0, 120.0, 60.0).to_path(0.1);
        frame.extend(slit_bar().to_bezpath().reverse_subpaths());
        let frame = PathData::from_bezpath(&frame);
        for d in [0.25, 1.0, 2.0] {
            let grown = offset_path(&frame, d, Join::Miter, 4.0).to_bezpath();
            assert_ne!(grown.winding(kurbo::Point::new(50.0, d / 2.0)), 0, "growing by {d} left the hole's edge in place");
            assert_eq!(grown.winding(kurbo::Point::new(50.0, 10.0)), 0, "growing by {d} filled the gap");
            assert_ne!(grown.winding(kurbo::Point::new(50.0, 20.0)), 0, "growing by {d} lost the island");
        }
    }

    /// A curved ring whose wall is thin beside the size of the ring stays under an inset, and loses
    /// `d` from each side of the wall.
    #[test]
    fn inset_keeps_a_thin_curved_ring() {
        // The counter's anchors sit between those of the outline, so a coarse flattening bends the
        // two curves differently.
        let circle = |r: f64, turn: f64| kurbo::Affine::rotate(turn) * kurbo::Circle::new((0.0, 0.0), r).to_path(1.0);
        for (size, wall) in [(10.0, 0.4), (100.0, 2.0), (1000.0, 8.0)] {
            let mut ring = circle(size, 0.1);
            ring.extend(circle(size - wall, 0.9).reverse_subpaths());
            let ring = PathData::from_bezpath(&ring);
            for part in [0.1, 0.25, 0.4] {
                let d = wall * part;
                let left = crate::area(&offset_path(&ring, -d, Join::Round, 4.0), FillRule::NonZero);
                let want = crate::area(&ring, FillRule::NonZero) * (1.0 - 2.0 * part);
                assert!((left - want).abs() < 0.1 * want, "ring of {size} with wall {wall} inset by {d}: {left}, not {want}");
            }
        }
    }

    /// Two holes that an inset brings to touch at a corner both stay, whichever side the second is
    /// on, and so does what lies around them. Patch di Fub (`0012-rientro-con-i-fori`).
    #[test]
    fn inset_keeps_holes_that_come_to_touch_at_a_point() {
        let square = |x: f64, y: f64, side: f64| kurbo::Rect::new(x, y, x + side, y + side).to_path(0.1);
        for (dx, dy) in [(14.0, 14.0), (-14.0, 14.0), (14.0, -14.0), (-14.0, -14.0)] {
            let mut bp = square(0.0, 0.0, 160.0);
            bp.extend(square(50.0, 50.0, 4.0).reverse_subpaths());
            bp.extend(square(50.0 + dx, 50.0 + dy, 4.0).reverse_subpaths());
            let inset = offset_path(&PathData::from_bezpath(&bp), -5.0, Join::Miter, 4.0);
            let left = crate::area(&inset, FillRule::NonZero);
            assert!((left - (150.0 * 150.0 - 2.0 * 14.0 * 14.0)).abs() < 1e-3, "holes ({dx}, {dy}) apart: {left}");
        }
    }
}
