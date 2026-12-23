//! Il clic nel testo: di quale storia è il punto di una pagina, e quale lettera
//! c'è sotto. È la regola di tutto ciò che nell'editor segue il puntatore: chi
//! clicca su un testo che vede scrive in quello, mai altrove.
//!
//! Un clic libero ([`under`]) trova la casella più in alto sotto il punto, poi
//! il testo e le note, come il motore (`DocLayout::story_at`); lontano dalle
//! righe vale l'ultimo testo a quell'altezza o sopra. L'intestazione e il piè
//! di pagina restano fuori: ci si entra apposta ([`in_band`]). Un
//! trascinamento resta nella storia da cui è partito ([`within`]).
//!
//! **Le caselle ruotate.** Il motore impagina il testo di una casella nella sua
//! cornice diritta e lo gira soltanto nel disegno: qui il punto si riporta
//! diritto prima di cercare la lettera, e [`turned`] gira il cursore e i
//! rettangoli come il testo che si vede. Le caselle di un gruppo il motore le
//! disegna sempre diritte.

use wordcraft_doc::para::Wrap;
use wordcraft_doc::{Document, PartKind, Pos, StoryRef};
use wordcraft_engine::layout::DocLayout;
use wordcraft_geom::{Point, Rect, Spin};
use wordcraft_layout::hit::{page_lines, LineHit};
use wordcraft_layout::{Page, Placed};

/// Quanto sopra una riga un clic è ancora suo, in punti: come nel motore.
const ABOVE: f32 = 2.0;

/// Una casella di testo sulla pagina.
struct Frame {
    part: u32,
    /// La cornice diritta.
    rect: Rect,
    /// Come è girata la casella: dice quali punti sono suoi.
    spin: Spin,
    /// Come è girato il testo: con la casella, ma mai allo specchio.
    text: Spin,
    /// Dietro al testo.
    behind: bool,
}

impl Frame {
    fn center(&self) -> (f32, f32) {
        (
            self.rect.x + self.rect.w / 2.0,
            self.rect.y + self.rect.h / 2.0,
        )
    }

    fn contains(&self, x: f32, y: f32) -> bool {
        let (cx, cy) = self.center();
        let (x, y) = self.spin.unapply(cx, cy, x, y);
        self.rect.contains(Point::new(x, y))
    }
}

/// Le caselle fra `items`, la più in alto per prima.
fn frames(items: &[Placed]) -> impl Iterator<Item = Frame> + '_ {
    items.iter().rev().flat_map(|item| {
        let mut out = Vec::new();
        if let Placed::Object {
            rect,
            spin,
            text_box,
            group_boxes,
            wrap,
            ..
        } = item
        {
            let behind = *wrap == Wrap::BehindText;
            let upside = if spin.flip_v { 180.0 } else { 0.0 };
            out.extend(text_box.map(|part| Frame {
                part,
                rect: *rect,
                spin: *spin,
                text: Spin::new(spin.deg + upside, false, false),
                behind,
            }));
            out.extend(group_boxes.iter().rev().map(|(r, part)| Frame {
                part: *part,
                rect: Rect::new(rect.x + r.x, rect.y + r.y, r.w, r.h),
                spin: Spin::default(),
                text: Spin::default(),
                behind,
            }));
        }
        out
    })
}

fn all_frames(page: &Page) -> impl Iterator<Item = Frame> + '_ {
    [&page.items, &page.header, &page.footer]
        .into_iter()
        .flat_map(|items| frames(items))
}

/// La lettera di `story` più vicina al punto, se quella pagina la mostra.
pub fn within(layout: &DocLayout, page: usize, x: f32, y: f32, story: StoryRef) -> Option<Pos> {
    let shown = layout.pages.get(page)?;
    let (x, y) = match story {
        StoryRef::Body => (x, y),
        // Le caselle collegate mostrano la stessa storia: vale quella sotto il punto.
        StoryRef::Part(id) => {
            let own: Vec<Frame> = all_frames(shown).filter(|f| f.part == id).collect();
            own.iter()
                .find(|f| f.contains(x, y))
                .or(own.first())
                .map_or((x, y), |f| {
                    let (cx, cy) = f.center();
                    f.text.unapply(cx, cy, x, y)
                })
        }
    };
    layout.hit(page, x, y, story)
}

/// La lettera sotto un clic libero: nel corpo, in una casella o in una nota.
pub fn under(doc: &Document, layout: &DocLayout, page: usize, x: f32, y: f32) -> Option<Pos> {
    let shown = layout.pages.get(page)?;
    within(
        layout,
        page,
        x,
        y,
        story_under(doc, layout, shown, page, x, y),
    )
}

/// La lettera sotto un clic libero, soltanto se lì c'è davvero del testo della
/// pagina: una sua riga, o l'interno di una casella che si vede. Una casella
/// dietro al testo lascia il posto alle righe e alle caselle dell'intestazione.
pub fn seen(layout: &DocLayout, page: usize, x: f32, y: f32) -> Option<Pos> {
    let shown = layout.pages.get(page)?;
    let story = layout.story_at(page, x, y)?;
    if let StoryRef::Part(id) = story {
        let own: Vec<Frame> = frames(&shown.items).filter(|f| f.part == id).collect();
        if !own.is_empty() {
            let here = own.iter().find(|f| f.contains(x, y))?;
            if here.behind && band_text_at(shown, x, y) {
                return None;
            }
        }
    }
    within(layout, page, x, y, story)
}

/// Se in quel punto c'è una riga o una casella dell'intestazione o del piè.
fn band_text_at(shown: &Page, x: f32, y: f32) -> bool {
    let line = |item: &Placed| {
        let Placed::Lines {
            para,
            l0,
            l1,
            x: left,
            y: top,
            ..
        } = item
        else {
            return false;
        };
        let lines = para.lines.get(*l0..*l1).unwrap_or_default();
        let Some(first) = lines.first() else {
            return false;
        };
        lines.iter().any(|l| {
            let y0 = top + l.top - first.top;
            (y0..=y0 + l.height).contains(&y) && (*left..=left + l.right).contains(&x)
        })
    };
    [&shown.header, &shown.footer]
        .into_iter()
        .any(|items| items.iter().any(line) || frames(items).any(|f| f.contains(x, y)))
}

/// La lettera sotto un clic mentre si scrive l'intestazione o il piè di pagina:
/// anche in una loro casella di testo.
pub fn in_band(layout: &DocLayout, page: usize, x: f32, y: f32) -> Option<Pos> {
    let shown = layout.pages.get(page)?;
    let text_box = frames(&shown.header)
        .chain(frames(&shown.footer))
        .find(|f| f.contains(x, y))
        .map(|f| StoryRef::Part(f.part));
    let story = text_box.or_else(|| crate::geometry::header_story_at(layout, page, y))?;
    within(layout, page, x, y, story)
}

fn story_under(
    doc: &Document,
    layout: &DocLayout,
    shown: &Page,
    page: usize,
    x: f32,
    y: f32,
) -> StoryRef {
    let found = layout.story_at(page, x, y);
    if let Some(StoryRef::Part(id)) = found {
        // Il motore conta le righe di una casella di un gruppo fra il testo, e
        // prende anche i clic lì accanto: fuori dalla cornice non sono suoi.
        let mut own = frames(&shown.items).filter(|f| f.part == id).peekable();
        if own.peek().is_some() && !own.any(|f| f.contains(x, y)) {
            return nearest_text(doc, shown, x, y);
        }
    }
    found.unwrap_or_else(|| nearest_text(doc, shown, x, y))
}

/// Il corpo o la nota di un punto lontano dalle righe: nella sua colonna,
/// l'ultimo testo a quell'altezza o sopra; sopra a tutto, il primo.
fn nearest_text(doc: &Document, shown: &Page, x: f32, y: f32) -> StoryRef {
    let mut stories = vec![StoryRef::Body];
    for item in &shown.items {
        let Placed::Lines { story, .. } = item else {
            continue;
        };
        if !stories.contains(story) && is_note(doc, *story) {
            stories.push(*story);
        }
    }
    if stories.len() == 1 {
        return StoryRef::Body;
    }
    let lines: Vec<LineHit> = stories
        .iter()
        .flat_map(|story| page_lines(shown, *story))
        .collect();
    // Dove comincia la colonna di `x`: le righe fuori dalle tabelle lo dicono.
    let column = |x: f32| {
        lines
            .iter()
            .filter(|l| l.path.0.len() == 1 && l.x <= x + 1.0)
            .map(|l| l.x)
            .max_by(f32::total_cmp)
    };
    let mine = column(x);
    let near = |l: &&LineHit| match mine {
        Some(_) => column(l.x) == mine,
        // A sinistra di tutto, nel margine: la prima colonna.
        None => true,
    };
    let above = lines
        .iter()
        .filter(near)
        .filter(|l| l.top - ABOVE <= y)
        .max_by(|a, b| a.top.total_cmp(&b.top));
    let first = || {
        lines
            .iter()
            .filter(near)
            .min_by(|a, b| a.top.total_cmp(&b.top))
    };
    above.or_else(first).map_or(StoryRef::Body, |l| l.story)
}

fn is_note(doc: &Document, story: StoryRef) -> bool {
    let StoryRef::Part(id) = story else {
        return false;
    };
    doc.parts
        .get(&id)
        .is_some_and(|part| matches!(part.kind, PartKind::Footnote | PartKind::Endnote))
}

/// Un rettangolo del testo di `story` sulla pagina, dove si vede: girato con la
/// sua casella intorno al centro di questa. Coricato resta diritto (un cursore
/// diventa orizzontale); fra un quarto di giro e l'altro si sposta soltanto.
pub fn turned(layout: &DocLayout, page: usize, r: Rect, story: StoryRef) -> Rect {
    let (StoryRef::Part(id), Some(shown)) = (story, layout.pages.get(page)) else {
        return r;
    };
    let (mx, my) = (r.x + r.w / 2.0, r.y + r.h / 2.0);
    // La cornice in cui il motore ha impaginato la riga, ancora diritta.
    let away = |f: &Frame| {
        let dx = (f.rect.x - mx).max(mx - f.rect.right()).max(0.0);
        let dy = (f.rect.y - my).max(my - f.rect.bottom()).max(0.0);
        dx.hypot(dy)
    };
    let frame = all_frames(shown)
        .filter(|f| f.part == id)
        .min_by(|a, b| away(a).total_cmp(&away(b)));
    let Some(frame) = frame.filter(|f| !f.text.is_identity()) else {
        return r;
    };
    let (cx, cy) = frame.center();
    let (x, y) = frame.text.apply(cx, cy, mx, my);
    let lying = (45.0..135.0).contains(&frame.text.deg.rem_euclid(180.0));
    let (w, h) = if lying { (r.h, r.w) } else { (r.w, r.h) };
    Rect::new(x - w / 2.0, y - h / 2.0, w, h)
}
