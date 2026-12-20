//! Le misure di una pagina, oltre a quanto è grande: i margini, e dove stanno
//! l'intestazione e il piè di pagina. Servono alla finestra per la cornice
//! dell'intestazione e per la guida dei margini.

use std::hash::{DefaultHasher, Hasher};

use serde_json::{json, Value};
use wordcraft_doc::{Document, StoryRef};
use wordcraft_engine::layout::DocLayout;
use wordcraft_layout::{Page, Placed};

/// L'altezza, in punti, di un'intestazione che non c'è ancora: una riga.
const EMPTY_LINE: f32 = 14.0;

/// I margini di sopra e di sotto di una pagina e la distanza dal bordo della
/// sua intestazione e del suo piè di pagina, come li dice la sezione. Un
/// margine negativo è quello esatto di Word: conta la sua misura.
struct Edges {
    top: f32,
    bottom: f32,
    header: f32,
    footer: f32,
}

fn edges(sections: &[Edges], page: &Page) -> Edges {
    match sections.get(page.section).or(sections.last()) {
        Some(s) => Edges { ..*s },
        None => Edges {
            top: page.body.y,
            bottom: page.h - page.body.bottom(),
            header: 0.0,
            footer: 0.0,
        },
    }
}

fn all_edges(doc: &Document) -> Vec<Edges> {
    doc.sections()
        .iter()
        .map(|(_, s)| Edges {
            top: s.margin_top.abs(),
            bottom: s.margin_bottom.abs(),
            header: s.header,
            footer: s.footer,
        })
        .collect()
}

/// Da dove a dove arriva il testo di `story` fra `items`, in punti dalla cima
/// della pagina: le righe e le celle. Gli oggetti liberi non contano: una
/// filigrana sta nell'intestazione ma copre la pagina.
fn span(items: &[Placed], story: StoryRef) -> Option<[f32; 2]> {
    let mut found: Option<[f32; 2]> = None;
    for item in items {
        let (y0, y1) = match item {
            Placed::Lines {
                story: s,
                para,
                l0,
                l1,
                y,
                turn,
                ..
            } if *s == story && !turn.is_turned() => {
                let first = para.lines.get(*l0);
                let last = l1.checked_sub(1).and_then(|l| para.lines.get(l));
                let (Some(first), Some(last)) = (first, last) else {
                    continue;
                };
                (*y, *y + last.top + last.height - first.top)
            }
            Placed::Cell { story: s, rect, .. } if *s == story => (rect.y, rect.bottom()),
            _ => continue,
        };
        found = Some(match found {
            Some([a, b]) => [a.min(y0), b.max(y1)],
            None => [y0, y1],
        });
    }
    found
}

/// L'intestazione (o il piè di pagina) della pagina: la storia che mostra, se
/// c'è, e da dove a dove arriva; senza, il posto di una riga vuota.
fn band(page: &Page, e: &Edges, header: bool) -> (Option<u32>, [f32; 2]) {
    let (story, items) = if header {
        (page.header_story, &page.header)
    } else {
        (page.footer_story, &page.footer)
    };
    let empty = if header {
        [e.header, e.header + EMPTY_LINE]
    } else {
        let bottom = page.h - e.footer;
        [bottom - EMPTY_LINE, bottom]
    };
    let found = story.and_then(|id| span(items, StoryRef::Part(id)));
    (story, found.unwrap_or(empty))
}

/// `{"w", "h", "section", "margins": [sopra, destra, sotto, sinistra],
/// "body": [y0, y1], "header": {"story", "y"}, "footer": {"story", "y"}}`.
/// `body` è dove il testo sta davvero: un'intestazione alta lo spinge giù.
pub fn page_json(doc: &Document, page: &Page) -> Value {
    let e = edges(&all_edges(doc), page);
    let side = |header: bool| {
        let (story, y) = band(page, &e, header);
        json!({ "story": story, "y": y })
    };
    json!({
        "w": page.w,
        "h": page.h,
        "section": page.section,
        "margins": [e.top, page.w - page.body.right(), e.bottom, page.body.x],
        "body": [page.body.y, page.body.bottom()],
        "header": side(true),
        "footer": side(false),
    })
}

/// Un'impronta delle misure di tutte le pagine: chi le ha lette le rilegge
/// soltanto quando cambia. Una modifica può cambiarle anche senza cambiare
/// quante pagine sono (i margini, l'orientamento, un'intestazione più alta).
pub fn stamp(doc: &Document, layout: &DocLayout) -> String {
    let sections = all_edges(doc);
    let mut hash = DefaultHasher::new();
    for page in &layout.pages {
        let e = edges(&sections, page);
        let (header, hy) = band(page, &e, true);
        let (footer, fy) = band(page, &e, false);
        let b = &page.body;
        for v in [
            page.w, page.h, e.top, e.bottom, b.x, b.y, b.w, b.h, hy[0], hy[1], fy[0], fy[1],
        ] {
            hash.write_u32(v.to_bits());
        }
        hash.write_usize(page.section);
        hash.write_u64(header.map_or(u64::MAX, u64::from));
        hash.write_u64(footer.map_or(u64::MAX, u64::from));
    }
    format!("{:016x}", hash.finish())
}

/// La storia dell'intestazione o del piè di pagina che un punto della pagina
/// prende: quella della fascia dov'è il punto; nel corpo, la più vicina delle
/// due, così un trascinamento che esce dalla fascia resta nel suo testo.
pub fn header_story_at(layout: &DocLayout, page: usize, y: f32) -> Option<StoryRef> {
    if let Some((story, _)) = layout.header_footer_zone(page, y) {
        return story;
    }
    let p = layout.pages.get(page)?;
    let (near, far) = if y - p.body.y <= p.body.bottom() - y {
        (p.header_story, p.footer_story)
    } else {
        (p.footer_story, p.header_story)
    };
    near.or(far).map(StoryRef::Part)
}
