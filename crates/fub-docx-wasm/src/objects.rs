//! Gli oggetti di una pagina (immagini, forme, caselle, gruppi, formule) e i
//! disegni di Fub: dove stanno, per le cornici e le maniglie, e lo scambio del
//! disegno dopo che la persona lo ha cambiato. Spostare, ridimensionare e
//! togliere un oggetto sono comandi del motore ([`crate::commands`]).
//!
//! Un disegno di Fub è un'immagine PNG con accanto il suo SVG (ADR 0226): chi
//! non legge l'SVG vede il PNG. Tutt'e due arrivano dalla finestra, che è
//! l'unica a saper disegnare un SVG; il ponte li mette nel documento.

#![forbid(unsafe_code)]

use std::collections::BTreeSet;

use serde::Deserialize;
use serde_json::{json, Value};
use wordcraft_doc::para::{Float, InlineObject, OBJ};
use wordcraft_doc::{Document, PartKind, Pos, StoryRef};
use wordcraft_docx::ink;
use wordcraft_engine::cmd::insert::base64_decode;
use wordcraft_engine::layout::DocLayout;
use wordcraft_engine::{CmdError, Selection, Session};
use wordcraft_layout::hit::ObjectHit;
use wordcraft_layout::para::ClKind;
use wordcraft_layout::{Page, Placed};

use crate::api::{request, Docs, Failure, Handle};
use crate::cells::PaneSelection;

/// La domanda di [`Docs::objects`]: una sola delle tre.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ObjectsRequest {
    /// L'oggetto sotto un punto, come lo prende il motore.
    #[serde(default)]
    at: Option<AtRequest>,
    /// Gli oggetti a queste posizioni, nello stesso ordine.
    #[serde(default)]
    pos: Option<Vec<Pos>>,
    /// Tutti gli oggetti di una pagina, quello più in alto per primo.
    #[serde(default)]
    page: Option<usize>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct AtRequest {
    page: usize,
    x: f32,
    y: f32,
    /// Quanto vicino al bordo conta ancora come bordo, in punti.
    edge: f32,
    #[serde(default)]
    story: StoryRef,
}

/// La richiesta di [`Docs::set_drawing`].
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct DrawingRequest {
    /// Il disegno da cambiare; senza, ne entra uno nuovo alla selezione.
    #[serde(default)]
    of: Option<DrawingRef>,
    #[serde(default)]
    sel: Option<PaneSelection>,
    svg: String,
    /// Il PNG per chi non legge l'SVG, in base64.
    png: String,
    /// La misura di un disegno nuovo, in punti.
    #[serde(default)]
    w: Option<f32>,
    #[serde(default)]
    h: Option<f32>,
    #[serde(default)]
    alt: Option<String>,
}

/// Un disegno del documento: dov'era e la chiave del suo SVG, che lo ritrova
/// se intanto il testo prima di lui è cambiato.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct DrawingRef {
    pos: Pos,
    svg: String,
}

impl Docs {
    /// Gli oggetti chiesti: `{"objects": [oggetto | null, …], "revision"}`. Un
    /// oggetto è `{"page", "x", "y", "w", "h", "deg", "flipH", "flipV", "pos",
    /// "wrap", "kind", "movable", "resizable", "min", "textBox", "boxes",
    /// "parts", "hf", "svg", "alt"}`: il rettangolo è quello non ruotato, in punti;
    /// `boxes` sono le caselle di testo di un gruppo, sulla pagina e diritte anche
    /// in un gruppo ruotato, come si vedono; `parts` le storie che mostra, la sua o
    /// quelle delle `boxes` nello stesso ordine; `svg` è la chiave del disegno di
    /// Fub ([`Docs::media`] ne dà i byte), nulla per gli altri.
    pub fn objects(&mut self, handle: Handle, request_bytes: &[u8]) -> Result<String, Failure> {
        let req: ObjectsRequest = request(request_bytes)?;
        let doc = self.doc(handle)?;
        let layout = doc.session.layout();
        let d = &doc.session.doc;
        let objects: Vec<Value> = match (req.at, req.pos, req.page) {
            (Some(at), None, None) => {
                if at.page >= layout.pages.len() || !(at.x + at.y + at.edge).is_finite() {
                    return Err(Failure::page(at.page));
                }
                let hit = layout
                    .object_at_in(at.page, at.x, at.y, at.edge.max(0.0), at.story)
                    .and_then(|hit| object_json(d, &layout, &hit))
                    .or_else(|| {
                        let (pos, _) = layout.equation_hit(at.page, at.x, at.y, at.story)?;
                        equation_json(d, &layout, &pos, at.page)
                    });
                vec![hit.unwrap_or(Value::Null)]
            }
            (None, Some(list), None) => list
                .iter()
                .map(|pos| {
                    layout
                        .object(pos, 0)
                        .and_then(|hit| object_json(d, &layout, &hit))
                        .or_else(|| equation_json(d, &layout, pos, 0))
                        .unwrap_or(Value::Null)
                })
                .collect(),
            (None, None, Some(page)) => {
                let pg = layout.pages.get(page).ok_or_else(|| Failure::page(page))?;
                page_objects(d, &layout, pg, page)
            }
            _ => {
                return Err(Failure::new(
                    "request",
                    "one of `at`, `pos` and `page` is needed",
                ))
            }
        };
        Ok(json!({ "objects": objects, "revision": doc.revision.to_string() }).to_string())
    }

    /// Mette un disegno di Fub nel documento e risponde come
    /// [`Docs::command`], col posto del disegno in `result.pos`. Con `of`
    /// cambia quel disegno e gli lascia posto, misura, testo intorno e
    /// descrizione; `failed` se nel documento non c'è più. È un solo passo di
    /// annullamento, fatto da un comando del motore, così valgono la
    /// protezione e le revisioni del documento.
    pub fn set_drawing(&mut self, handle: Handle, request_bytes: &[u8]) -> Result<String, Failure> {
        let req: DrawingRequest = request(request_bytes)?;
        let png = base64_decode(&req.png).ok_or_else(|| Failure::new("params", "bad base64"))?;
        let doc = self.doc(handle)?;
        let svg = req.svg.as_bytes();
        // Prima su una copia: un SVG o un PNG che non va lascia tutto com'era.
        let mut trial = doc.session.doc.clone();
        ink::new_svg_picture(&mut trial, svg, &png, 1.0, 1.0, "", Float::default())
            .map_err(|e| Failure::new("params", format!("{e:?}")))?;

        let before = doc.session.layout();
        let old = match &req.of {
            Some(of) => {
                let pos = find_drawing(&doc.session.doc, &before, of).ok_or_else(|| {
                    Failure::new("failed", "the drawing is no longer in the document")
                })?;
                let object = object_at(&doc.session.doc, &pos)
                    .cloned()
                    .ok_or_else(|| Failure::new("failed", "no object there"))?;
                doc.session.sel = whole(&pos);
                Some((pos, object))
            }
            None => {
                if let Some(sel) = &req.sel {
                    doc.select(sel)?;
                }
                None
            }
        };
        doc.session.also_selected.clear();
        let media: BTreeSet<String> = doc.session.doc.media.keys().cloned().collect();
        let (id, mut params) = match &old {
            Some(_) => ("picture.change", json!({ "data": req.png })),
            None => ("insert.picture", json!({ "data": req.png })),
        };
        if old.is_none() {
            if let Some(w) = req.w {
                // `insert.picture` prende pixel CSS, la domanda è in punti.
                params["width"] = json!(w * 96.0 / 72.0);
            }
            if let Some(alt) = &req.alt {
                params["alt"] = json!(alt);
            }
        }
        doc.stories.before_command(&doc.session);
        doc.places.before_command(&doc.session, None);
        doc.session.run(id, &params)?;

        let pos = match &old {
            Some((pos, _)) => pos.clone(),
            // `insert.picture` lascia il cursore subito dopo l'immagine.
            None => {
                let caret = doc.session.sel.focus.clone();
                Pos {
                    off: caret.off.saturating_sub(OBJ.len_utf8()),
                    ..caret
                }
            }
        };
        // Nello stesso passo: la coppia SVG e PNG al posto del solo PNG.
        let added: Vec<String> = doc.session.doc.media.keys().cloned().collect();
        let pair = ink::new_svg_picture(
            &mut doc.session.doc,
            svg,
            &png,
            1.0,
            1.0,
            "",
            Float::default(),
        )
        .map_err(|e| Failure::new("failed", format!("{e:?}")))?;
        let InlineObject::Image { media: key, .. } = pair else {
            return Err(Failure::new("failed", "the drawing is not a picture"));
        };
        let para = doc
            .session
            .doc
            .para_mut(pos.story, &pos.path)
            .map_err(|e| Failure::new("failed", e.to_string()))?;
        if let Some(InlineObject::Image {
            media, w, h, crop, ..
        }) = para.object_at_mut(pos.off)
        {
            *media = key;
            match &old {
                // `picture.change` rifà l'altezza dal PNG e toglie il ritaglio:
                // il disegno resta della misura che la persona gli ha dato.
                Some((
                    _,
                    InlineObject::Image {
                        w: ow,
                        h: oh,
                        crop: oc,
                        ..
                    },
                )) => {
                    (*w, *h, *crop) = (*ow, *oh, *oc);
                }
                _ => {
                    if let (Some(rw), Some(rh)) = (req.w, req.h) {
                        if rw > 0.0 && rh > 0.0 && (rh / rw).is_finite() {
                            *h = *w * rh / rw;
                        }
                    }
                }
            }
        }
        para.touch();
        for key in added.iter().filter(|key| !media.contains(*key)) {
            doc.session.doc.media.remove(key);
        }
        doc.session.sel = whole(&pos);
        doc.session.touch();
        doc.stories.after_command(&doc.session, false);
        doc.places
            .after_command(&doc.session, &mut doc.stories, None);
        doc.revision += 1;
        Ok(doc.outcome(&before, json!({ "pos": pos }), None, None))
    }
}

/// La selezione che sceglie l'oggetto a `pos`.
fn whole(pos: &Pos) -> Selection {
    Selection {
        anchor: pos.clone(),
        focus: Pos {
            off: pos.off + OBJ.len_utf8(),
            ..pos.clone()
        },
    }
}

fn object_at<'d>(doc: &'d Document, pos: &Pos) -> Option<&'d InlineObject> {
    doc.para_at(pos)?.object_at(pos.off)
}

/// Se a `pos` c'è un oggetto che si può scegliere insieme ad altri.
pub(crate) fn is_drawing_at(doc: &Document, pos: &Pos) -> bool {
    object_at(doc, pos).is_some_and(InlineObject::is_drawing)
}

/// I comandi che il motore dà al solo primo degli oggetti scelti; gli altri che servono qui (girare,
/// riempire, contornare) li cambiano già tutti.
const ONE_BY_ONE: [&str; 4] = [
    "arrange.bringForward",
    "arrange.nudge",
    "arrange.sendBackward",
    "arrange.wrap",
];

/// Esegue un comando; con più oggetti scelti vale per ciascuno, in un passo solo di Annulla, e restano
/// scelti tutti. Chi non lo può prendere (un'immagine nella riga non si sposta) resta com'è: il comando
/// non riesce solo se non lo prende nessuno.
pub(crate) fn run_on_chosen(
    session: &mut Session,
    id: &str,
    params: &Value,
    join: bool,
) -> Result<Value, CmdError> {
    if session.also_selected.is_empty() || !ONE_BY_ONE.contains(&id) {
        return session.run(id, params);
    }
    let sel = session.sel.clone();
    let also = std::mem::take(&mut session.also_selected);
    let others = also.iter().map(|pos| {
        let mut end = pos.clone();
        end.off += OBJ.len_utf8();
        Selection {
            anchor: pos.clone(),
            focus: end,
        }
    });
    let mut done = None;
    let mut refused = None;
    for one in std::iter::once(sel.clone()).chain(others) {
        session.choose_text(one);
        if join || done.is_some() {
            session.join_next_undo();
        }
        match session.run(id, params) {
            Ok(result) => done = done.or(Some(result)),
            Err(error) => refused = refused.or(Some(error)),
        }
    }
    session.choose_text(sel);
    session.also_selected = also;
    match (done, refused) {
        (Some(result), _) => Ok(result),
        (None, Some(error)) => Err(error),
        (None, None) => Ok(Value::Null),
    }
}

/// La chiave dell'SVG dell'immagine a `pos`, se è un disegno di Fub.
fn svg_at(doc: &Document, pos: &Pos) -> Option<String> {
    match object_at(doc, pos)? {
        InlineObject::Image { media, .. } => ink::svg_key_of(doc, media),
        _ => None,
    }
}

/// Dove sta adesso il disegno: al suo posto, o il primo con lo stesso SVG.
fn find_drawing(doc: &Document, layout: &DocLayout, of: &DrawingRef) -> Option<Pos> {
    let same = |pos: &Pos| svg_at(doc, pos).is_some_and(|key| key == of.svg);
    if same(&of.pos) {
        return Some(of.pos.clone());
    }
    let pages = layout.pages.iter().enumerate();
    pages
        .flat_map(|(i, page)| placed_objects(page, i))
        .map(|(hit, ..)| hit.pos())
        .find(same)
}

/// Una casella di testo di un gruppo: dove sta sulla pagina, e la sua storia.
type GroupBox = ([f32; 4], u32);

/// Gli oggetti che una pagina mostra, quello più in alto per primo: il corpo,
/// poi l'intestazione e il piè di pagina, come li cerca il motore; con ognuno
/// le caselle di testo del suo gruppo e le loro storie, e se sta nell'intestazione o nel piè di
/// pagina (anche dentro una loro casella di testo).
fn placed_objects(
    page: &Page,
    index: usize,
) -> impl Iterator<Item = (ObjectHit, Vec<GroupBox>, bool)> + '_ {
    [
        (&page.items, false),
        (&page.header, true),
        (&page.footer, true),
    ]
    .into_iter()
    .flat_map(|(items, hf)| items.iter().rev().map(move |item| (item, hf)))
    .filter_map(move |(item, hf)| match item {
        Placed::Object {
            rect,
            spin,
            story,
            path,
            off,
            text_box,
            wrap,
            origin,
            group_boxes,
            ..
        } => Some((
            ObjectHit {
                page: index,
                rect: *rect,
                spin: *spin,
                story: *story,
                path: path.clone(),
                off: *off,
                text_box: *text_box,
                wrap: *wrap,
                origin: *origin,
                member: None,
            },
            group_boxes
                .iter()
                // Il motore le dà rispetto al gruppo, già portate al loro posto.
                .map(|(r, part)| ([rect.x + r.x, rect.y + r.y, r.w, r.h], *part))
                .collect(),
            hf,
        )),
        _ => None,
    })
}

fn page_objects(doc: &Document, layout: &DocLayout, page: &Page, index: usize) -> Vec<Value> {
    let mut out: Vec<Value> = placed_objects(page, index)
        .filter_map(|(hit, boxes, hf)| hit_json(doc, &hit, &boxes, hf))
        .collect();
    for items in [&page.items, &page.header, &page.footer] {
        for item in items {
            let Placed::Lines {
                para,
                l0,
                l1,
                story,
                path,
                ..
            } = item
            else {
                continue;
            };
            if para.maths.is_empty() {
                continue;
            }
            for line in para.lines.get(*l0..*l1).unwrap_or_default() {
                for cluster in para.clusters.get(line.c0..line.c1).unwrap_or_default() {
                    let ClKind::Object(oi) = cluster.kind else {
                        continue;
                    };
                    if para.maths.iter().any(|(o, _)| *o == oi) {
                        let pos = Pos::new(*story, path.clone(), cluster.start);
                        out.extend(
                            equation_json(doc, layout, &pos, index).filter(|e| e["page"] == index),
                        );
                    }
                }
            }
        }
    }
    out
}

fn object_json(doc: &Document, layout: &DocLayout, hit: &ObjectHit) -> Option<Value> {
    let page = layout.pages.get(hit.page)?;
    let (_, boxes, hf) = placed_objects(page, hit.page)
        .find(|(o, ..)| o.off == hit.off && o.story == hit.story && o.path == hit.path)?;
    hit_json(doc, hit, &boxes, hf)
}

fn hit_json(doc: &Document, hit: &ObjectHit, boxes: &[GroupBox], hf: bool) -> Option<Value> {
    let pos = hit.pos();
    let object = object_at(doc, &pos)?;
    let kind = match object {
        InlineObject::Image { .. } => "image",
        InlineObject::Graphic { .. } => "graphic",
        InlineObject::Shape { story: Some(_), .. } => "text",
        InlineObject::Shape { .. } => "shape",
        InlineObject::Group { .. } => "group",
        _ => return None,
    };
    // Le regole di `arrange.bounds`: un grafico resta com'è, e dentro una
    // tabella o una casella di testo un oggetto cambia misura ma non posto.
    let frozen = kind == "graphic";
    let in_page = pos.story == StoryRef::Body || in_margin(doc, pos.story);
    Some(json!({
        "page": hit.page,
        "x": hit.rect.x,
        "y": hit.rect.y,
        "w": hit.rect.w,
        "h": hit.rect.h,
        "deg": hit.spin.deg,
        "flipH": hit.spin.flip_h,
        "flipV": hit.spin.flip_v,
        "pos": pos,
        "wrap": hit.wrap,
        "kind": kind,
        "movable": !frozen && in_page && pos.path.depth() == 0,
        "resizable": !frozen,
        "min": if kind == "text" { 18.0 } else { 4.0 },
        "textBox": hit.text_box.is_some(),
        "boxes": boxes.iter().map(|(area, _)| area).collect::<Vec<_>>(),
        "parts": hit.text_box.into_iter().chain(boxes.iter().map(|(_, part)| *part)).collect::<Vec<_>>(),
        "hf": hf,
        "svg": svg_at(doc, &pos),
        "alt": object.alt_text(),
        "ink": ink_json(object, hit),
    }))
}

/// Un tratto a mano com'è sulla pagina, per il lazo e per «Riproduci»:
/// l'ordine in cui è nato, la penna, il colore, lo spessore e i punti in
/// punti della pagina, girati come si vede. `null` per ogni altro oggetto.
fn ink_json(object: &InlineObject, hit: &ObjectHit) -> Value {
    let (
        Some(f),
        InlineObject::Shape {
            stroke,
            stroke_width,
            ..
        },
    ) = (object.ink(), object)
    else {
        return Value::Null;
    };
    let tool = f.ink.unwrap_or_default();
    let r = hit.rect;
    let (cx, cy) = (r.x + r.w / 2.0, r.y + r.h / 2.0);
    let paths: Vec<Vec<[f32; 2]>> = f
        .placed(r.x, r.y, r.w, r.h)
        .into_iter()
        .map(|(pts, _)| {
            pts.into_iter()
                .map(|[x, y]| <[f32; 2]>::from(hit.spin.apply(cx, cy, x, y)))
                .collect()
        })
        .collect();
    json!({
        "order": f.order,
        "tool": tool.name(),
        "color": stroke.map(|c| c.hex()),
        "width": stroke_width,
        "paths": paths,
    })
}

/// Se una storia è quella di un'intestazione o di un piè di pagina.
fn in_margin(doc: &Document, story: StoryRef) -> bool {
    let StoryRef::Part(id) = story else {
        return false;
    };
    let part = doc.parts.get(&id);
    part.is_some_and(|p| matches!(p.kind, PartKind::Header | PartKind::Footer))
}

/// Una formula non è un oggetto piazzato ma un pezzo di riga: si sceglie, si
/// toglie e si cambia dove sta, senza maniglie.
fn equation_json(doc: &Document, layout: &DocLayout, pos: &Pos, hint: usize) -> Option<Value> {
    object_at(doc, pos)?;
    let eq = layout.equation_box(pos, hint)?;
    Some(json!({
        "page": eq.page,
        "x": eq.x,
        "y": eq.base - eq.math.ascent,
        "w": eq.math.width,
        "h": eq.math.ascent + eq.math.descent,
        "deg": 0.0,
        "flipH": false,
        "flipV": false,
        "pos": pos,
        "wrap": "inline",
        "kind": "equation",
        "movable": false,
        "resizable": false,
        "min": 0.0,
        "textBox": false,
        "boxes": [],
        "parts": [],
        "hf": in_margin(doc, pos.story),
        "svg": null,
        "alt": "",
        "ink": null,
    }))
}
