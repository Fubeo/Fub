//! Se una pagina si può disegnare: quanto lavoro chiede, prima di farlo.
//!
//! `hayro` disegna ciò che il contenuto nomina, tutte le volte che lo nomina:
//! un modulo che disegna se stesso, o pochi moduli ognuno con dentro dieci
//! volte il successivo, non finirebbero mai, e un contenuto annidato senza
//! fine riempirebbe la pila. Qui la pagina si legge una volta sola, con lo
//! stesso lettore di `hayro`: ogni contenuto dà quante volte nomina gli
//! altri, e il lavoro totale si calcola moltiplicando i conti, senza
//! ripercorrere i disegni. Il giro comprende tutte le strade per cui un
//! contenuto ne disegna un altro: i moduli (e con loro gli aspetti delle
//! annotazioni, che la pagina da disegnare ha già fra i suoi), i motivi, i
//! caratteri disegnati (Type3) e le maschere.
//!
//! I limiti stanno molto sopra ciò che un PDF vero chiede; chi li supera non
//! si disegna, e l'export si ferma dicendo quale pagina.

mod content;
mod filters;
mod images;
mod kept;
mod parts;
mod reach;
mod search;

use std::borrow::Cow;
use std::collections::{BTreeMap, HashMap};
use std::rc::Rc;

use hayro::hayro_syntax::object::dict::keys;
use hayro::hayro_syntax::object::{Array, Dict, Name, Object, ObjectIdentifier, Rect, Stream};
use hayro::hayro_syntax::page::{Page, Resources};

use content::{norm, size, Codes, Dash, Event, Face, Look, Paint, Summary, Tally, Word};
pub(super) use filters::predictor;
use kept::Picture;
pub(super) use parts::{prepare, Parts, Prepared};
pub(super) use reach::Budget;

/// Quanti contenuti possono stare uno dentro l'altro. `hayro` ne disegna 50 e
/// poi smette senza dirlo.
const DEPTH: usize = 40;
/// Quanti contenuti diversi può avere una pagina.
const NODES: usize = 100_000;
/// Quanti legami possono avere in tutto fra loro.
const EDGES: usize = 500_000;
/// Il lavoro di una pagina, dove 1 è circa un operatore.
const WORK: f64 = 20_000_000.0;
/// Quanto lavoro è una sfumatura.
const GRADIENT: f64 = 100.0;
/// I pixel che valgono un'unità di lavoro.
const PIXELS_PER_UNIT: f64 = 1000.0;
/// I pixel che si possono dipingere in tutto, uno sull'altro: 1500 volte la
/// pagina più grande che si disegna.
const AREA: f64 = 50_000_000_000.0;
/// I pixel di una piastrella di un motivo.
const TILE: f64 = 200_000_000.0;
/// I pixel di tutte le maschere di una pagina, che `hayro` tiene insieme.
const MASKS: f64 = 4_294_967_296.0;
/// I byte di contenuto che si leggono per una pagina.
const READ: usize = 1024 * 1024 * 1024;

/// Che cosa manca a una pagina che si può disegnare.
#[derive(Debug, Default)]
pub(super) struct Checked {
    /// Vero se il contenuto nomina un disegno che non c'è.
    pub(super) missing: bool,
}

/// Controlla che disegnare `page` in `width` × `height` pixel sia un lavoro
/// che finisce; l'errore dice perché no.
pub(super) fn check(
    page: &Page<'_>,
    width: u32,
    height: u32,
    parts: &Parts,
) -> Result<Checked, String> {
    let mut plan = Plan {
        parts,
        nodes: Vec::new(),
        seen: HashMap::new(),
        read: HashMap::new(),
        chains: HashMap::new(),
        open: Vec::new(),
        edges: 0,
        bytes: 0,
        leaks: false,
        lasting: false,
        missing: parts.doubtful,
    };
    // Chi disegna salta senza dirlo un contenuto che non riesce a leggere, e
    // tiene insieme gli altri.
    let contents = page.raw();
    let single = contents.get::<Stream<'_>>(keys::CONTENTS);
    let several = contents.get::<Array<'_>>(keys::CONTENTS);
    let several = several.iter().flat_map(|list| list.iter::<Stream<'_>>());
    for stream in single.into_iter().chain(several) {
        plan.read_more(readable(&stream)?.len())?;
    }
    let view = page.media_box();
    let window = [view.x0, view.y0, view.x1, view.y1];
    let summary = Summary::of(page.page_stream().unwrap_or_default(), Some(window), parts)?;
    let own = plan.chain(page.resources().ext_g_states.data().as_ptr() as usize, 0);
    plan.node(&summary, page.resources(), own)?;
    let (w, h) = page.render_dimensions();
    let scale = f64::from((width as f32 / w).max(height as f32 / h));
    plan.total(scale, f64::from(width) * f64::from(height))?;
    Ok(Checked {
        missing: plan.missing,
    })
}

/// Ciò che un contenuto prende da chi lo disegna, e chi lo disegna deve
/// contare: i colori, il carattere e il tratteggio che non sceglie lui.
#[derive(Clone, Default)]
struct Loose {
    fill: f64,
    stroke: f64,
    dashed: f64,
    length: f64,
    text: Codes,
    /// L'ingrandimento più grande di quel testo.
    scale: f64,
}

/// Un contenuto con le risorse con cui si legge.
#[derive(Default)]
struct Node {
    /// Il lavoro suo, senza quello dei contenuti che nomina.
    work: f64,
    /// Quanto lavoro in più per ogni pixel della pagina.
    page: f64,
    masks: f64,
    /// Le immagini che disegna, e quante grandi quanto la pagina.
    pictures: Vec<Picture>,
    sheets: f64,
    /// La superficie che dipinge, nelle sue unità, e in quanti disegni.
    area: f64,
    paints: f64,
    drawn: Vec<Drawn>,
    /// I motivi con cui dipinge.
    tiles: Vec<(Tile, f64)>,
    loose: Loose,
}

/// Un contenuto disegnato da un altro.
struct Drawn {
    node: usize,
    count: f64,
    scale: f64,
    /// La finestra in cui si vede: una superficie, tutta la pagina se manca.
    window: Window,
}

#[derive(Clone, Copy)]
enum Window {
    Area(f64),
    Tile(Tile),
    Page,
}

#[derive(Clone, Copy)]
struct Tile {
    size: [f64; 2],
    step: [f64; 2],
    scale: f64,
}

impl Tile {
    /// I pixel della piastrella, come li calcola `hayro`: la scala sta fra
    /// quella che dà un punto e quella che ne dà 3000 per lato.
    fn pixels(&self, scale: f64) -> f64 {
        (0..2)
            .map(|side| {
                let scale = (scale * self.scale)
                    .max(1.0 / self.size[side])
                    .min(3000.0 / self.size[side]);
                (scale * self.step[side]).clamp(1.0, 65_535.0)
            })
            .product()
    }
}

/// Una catena di risorse: quelle di un contenuto, e dietro quelle di chi lo
/// disegna, dove `hayro` cerca i nomi che le prime non hanno.
type Chain = u32;

struct Plan<'s> {
    parts: &'s Parts,
    /// I contenuti, ognuno dopo quelli che disegna.
    nodes: Vec<Node>,
    /// Ogni contenuto già letto, con quanti ne ha uno dentro l'altro, lui
    /// compreso.
    seen: HashMap<(ObjectIdentifier, Chain), (usize, usize)>,
    read: HashMap<ObjectIdentifier, Rc<Summary>>,
    chains: HashMap<(usize, Chain), Chain>,
    /// I contenuti in cui si è, dal primo, e quanti se ne sono trovati dentro
    /// ognuno, uno dentro l'altro.
    open: Vec<(ObjectIdentifier, usize)>,
    edges: usize,
    bytes: usize,
    /// Vero se un contenuto cambia l'aspetto di chi lo disegna.
    leaks: bool,
    /// Vero se l'aspetto ha qualcosa che costa: un motivo, un carattere
    /// disegnato, un tratteggio.
    lasting: bool,
    missing: bool,
}

impl Plan<'_> {
    fn chain(&mut self, own: usize, parent: Chain) -> Chain {
        let next = self.chains.len() as Chain + 1;
        *self.chains.entry((own, parent)).or_insert(next)
    }

    /// Le risorse `own` davanti a `parent`.
    fn within<'a>(
        &mut self,
        own: Option<Dict<'a>>,
        parent: &Resources<'a>,
        chain: Chain,
    ) -> (Resources<'a>, Chain) {
        match own {
            Some(own) if !own.is_empty() => {
                let chain = self.chain(own.data().as_ptr() as usize, chain);
                (Resources::from_parent(own, parent.clone()), chain)
            }
            _ => (parent.clone(), chain),
        }
    }

    fn read_more(&mut self, bytes: usize) -> Result<(), String> {
        self.bytes = self.bytes.saturating_add(bytes);
        if self.bytes > READ {
            return Err("its content is too large".to_string());
        }
        Ok(())
    }

    /// Il contenuto di `stream`, letto con le risorse `resources`.
    fn visit<'a>(
        &mut self,
        stream: &Stream<'a>,
        resources: &Resources<'a>,
        chain: Chain,
    ) -> Result<usize, String> {
        let id = stream.obj_id();
        if self.open.iter().any(|(open, _)| *open == id) {
            return Err("a drawing contains itself".to_string());
        }
        self.inside(1)?;
        let dict = stream.dict();
        self.read_more(dict.data().len())?;
        let (resources, chain) = self.within(dict.get(keys::RESOURCES), resources, chain);
        if let Some(&(node, levels)) = self.seen.get(&(id, chain)) {
            self.inside(levels)?;
            return Ok(node);
        }
        let summary = match self.read.get(&id) {
            Some(summary) => summary.clone(),
            None => {
                let decoded = readable(stream)?;
                self.read_more(decoded.len() + 1024)?;
                let bounds = dict.get::<Rect>(keys::BBOX);
                let bounds = bounds.map(|b| {
                    [
                        b.x0.min(b.x1),
                        b.y0.min(b.y1),
                        b.x0.max(b.x1),
                        b.y0.max(b.y1),
                    ]
                });
                let mut summary = Summary::of(&decoded, bounds, self.parts)?;
                if dict.contains_key(keys::GROUP) {
                    // Il gruppo si compone tutto insieme.
                    summary.area += bounds.map_or(0.0, |bounds| size(&bounds));
                    summary.paints += 1.0;
                }
                let summary = Rc::new(summary);
                self.leaks |= summary.leaks;
                self.read.insert(id, summary.clone());
                summary
            }
        };
        self.open.push((id, 0));
        let node = self.node(&summary, &resources, chain)?;
        let levels = 1 + self.open.pop().map_or(0, |(_, inside)| inside);
        self.inside(levels)?;
        self.seen.insert((id, chain), (node, levels));
        Ok(node)
    }

    /// Conta `levels` contenuti uno dentro l'altro dentro quello in cui si è:
    /// il limite vale in qualunque ordine si leggano.
    fn inside(&mut self, levels: usize) -> Result<(), String> {
        if self.open.len() + levels > DEPTH {
            return Err(format!("more than {DEPTH} drawings are inside one another"));
        }
        if let Some((_, inside)) = self.open.last_mut() {
            *inside = levels.max(*inside);
        }
        Ok(())
    }

    fn node<'a>(
        &mut self,
        summary: &Summary,
        resources: &Resources<'a>,
        chain: Chain,
    ) -> Result<usize, String> {
        let mut node = Node {
            work: summary.work,
            area: summary.area,
            paints: summary.paints,
            ..Node::default()
        };
        for (event, tally) in &summary.events {
            self.edges += 1;
            if self.edges > EDGES {
                return Err("it names too many drawings".to_string());
            }
            self.event(&mut node, event, tally, resources, chain)?;
        }
        if self.nodes.len() >= NODES {
            return Err(format!("it has more than {NODES} drawings"));
        }
        self.nodes.push(node);
        Ok(self.nodes.len() - 1)
    }

    fn event<'a>(
        &mut self,
        node: &mut Node,
        event: &Event,
        tally: &Tally,
        resources: &Resources<'a>,
        chain: Chain,
    ) -> Result<(), String> {
        match event {
            Event::Draw(name, look) => {
                let Some(stream) = resources.get_x_object(&named(name)) else {
                    self.missing = true;
                    return Ok(());
                };
                let dict = stream.dict();
                let kind = dict.get::<Name<'_>>(keys::SUBTYPE);
                if kind.as_deref() == Some(b"Image".as_slice()) {
                    node.work += tally.count * self.parts.image_work(&stream)?;
                    node.area += tally.area;
                    node.paints += tally.count * content::PICTURED;
                    let mask = parts::other_mask(dict);
                    if mask.is_some() {
                        node.masks += tally.count;
                        node.page += tally.count;
                    }
                    let sizes = [Some(parts::sides(dict)), mask];
                    node.pictures
                        .extend(sizes.into_iter().flatten().map(|[width, height]| Picture {
                            spread: tally.spread.clone(),
                            width,
                            height,
                        }));
                    if parts::is_stencil(dict) {
                        self.stencil(node, &look.fill, tally.count, resources, chain)?;
                    }
                    return Ok(());
                }
                if kind.as_deref() != Some(b"Form".as_slice()) {
                    // Chi disegna lo salta.
                    self.missing = true;
                    return Ok(());
                }
                let child = self.visit(&stream, resources, chain)?;
                let matrix = dict.get::<[f64; 6]>(keys::MATRIX).map_or(1.0, |m| norm(&m));
                node.drawn.push(Drawn {
                    node: child,
                    count: tally.count,
                    scale: tally.scale * matrix,
                    window: Window::Area(tally.window),
                });
                let loose = self.nodes[child].loose.clone();
                self.inherit(node, look, &loose, tally.count, resources, chain)?;
                let mut text = Tally {
                    codes: Codes::default(),
                    scale: tally.scale * tally.size * loose.scale,
                    ..tally.clone()
                };
                text.codes.add(&loose.text, tally.count);
                self.text(node, look, &text, resources, chain)
            }
            Event::Paint(paint) => self.paint(node, paint, tally.count, resources, chain),
            Event::Inline(width, height) => {
                node.pictures.push(Picture {
                    spread: tally.spread.clone(),
                    width: f64::from_bits(*width),
                    height: f64::from_bits(*height),
                });
                Ok(())
            }
            Event::Stencil(paint) => self.stencil(node, paint, tally.count, resources, chain),
            Event::Stroke(dash) => {
                self.stroke(node, dash, tally.count, tally.length, resources);
                Ok(())
            }
            Event::Text(look) => self.text(node, look, tally, resources, chain),
            Event::State(name) => {
                let mask = resources
                    .get_ext_g_state(&named(name))
                    .and_then(|state| state.get::<Dict<'_>>(keys::SMASK))
                    .and_then(|mask| mask.get::<Stream<'_>>(keys::G));
                if let Some(group) = mask {
                    let child = self.visit(&group, resources, chain)?;
                    let matrix = group.dict().get::<[f64; 6]>(keys::MATRIX);
                    node.drawn.push(Drawn {
                        node: child,
                        count: 1.0,
                        scale: tally.scale * matrix.map_or(1.0, |m| norm(&m)),
                        window: Window::Page,
                    });
                    node.masks += 1.0;
                    node.page += 1.0;
                }
                Ok(())
            }
        }
    }

    /// I colori e i tratteggi che `count` disegni di un contenuto prendono
    /// dall'aspetto `look`.
    fn inherit<'a>(
        &mut self,
        node: &mut Node,
        look: &Look,
        loose: &Loose,
        count: f64,
        resources: &Resources<'a>,
        chain: Chain,
    ) -> Result<(), String> {
        self.paint(node, &look.fill, loose.fill * count, resources, chain)?;
        self.paint(node, &look.stroke, loose.stroke * count, resources, chain)?;
        let (dashed, length) = (loose.dashed * count, loose.length * count);
        self.stroke(node, &look.dash, dashed, length, resources);
        Ok(())
    }

    /// `count` disegni con il colore `paint`.
    fn paint<'a>(
        &mut self,
        node: &mut Node,
        paint: &Paint,
        count: f64,
        resources: &Resources<'a>,
        chain: Chain,
    ) -> Result<(), String> {
        if count == 0.0 {
            return Ok(());
        }
        let name = match paint {
            Paint::Plain => return Ok(()),
            Paint::Fill => {
                node.loose.fill += count;
                return Ok(());
            }
            Paint::Stroke => {
                node.loose.stroke += count;
                return Ok(());
            }
            Paint::Pattern(name) => name,
        };
        let Some(Object::Stream(stream)) = resources.get_pattern(&named(name)) else {
            node.work += count * GRADIENT;
            return Ok(());
        };
        let child = self.visit(&stream, resources, chain)?;
        self.lasting = true;
        let dict = stream.dict();
        let scale = dict.get::<[f64; 6]>(keys::MATRIX).map_or(1.0, |m| norm(&m));
        let sides = dict
            .get::<Rect>(keys::BBOX)
            .map(|b| [b.x1 - b.x0, b.y1 - b.y0]);
        let step = |key| dict.get::<f64>(key).map(f64::abs);
        // Senza una di queste misure il motivo non si disegna.
        if let (Some(size), Some(x), Some(y)) = (sides, step(keys::X_STEP), step(keys::Y_STEP)) {
            let tile = Tile {
                size: size.map(|side| side.abs().max(f64::MIN_POSITIVE)),
                step: [x, y],
                scale,
            };
            node.tiles.push((tile, count));
            node.drawn.push(Drawn {
                node: child,
                count,
                scale,
                window: Window::Tile(tile),
            });
        }
        Ok(())
    }

    /// `count` immagini di un colore solo: con un motivo ognuna passa da
    /// un'immagine grande quanto la pagina.
    fn stencil<'a>(
        &mut self,
        node: &mut Node,
        paint: &Paint,
        count: f64,
        resources: &Resources<'a>,
        chain: Chain,
    ) -> Result<(), String> {
        if *paint != Paint::Plain {
            node.page += count;
            node.sheets += count;
        }
        self.paint(node, paint, count, resources, chain)
    }

    /// `count` tratti lunghi in tutto `length` con il tratteggio `dash`.
    fn stroke(
        &mut self,
        node: &mut Node,
        dash: &Dash,
        count: f64,
        length: f64,
        resources: &Resources<'_>,
    ) {
        if count == 0.0 {
            return;
        }
        let mut dash = dash.clone();
        while let Dash::State(name, before) = &dash {
            let own = resources
                .get_ext_g_state(&named(name))
                .and_then(|state| state.get::<Array<'_>>(keys::D))
                .and_then(|own| {
                    let mut own = own.iter::<Object<'_>>();
                    let lengths = own.next()?.into_array()?;
                    let offset = own.next()?.into_number()?.as_f64();
                    Some(Dash::of(&lengths, offset))
                });
            dash = own.unwrap_or_else(|| Dash::clone(before));
        }
        let (period, offset) = match dash {
            Dash::Solid | Dash::State(..) => return,
            Dash::Inherited => {
                node.loose.dashed += count;
                node.loose.length += length;
                return;
            }
            Dash::Period(period, offset) => (period, offset),
        };
        self.lasting = true;
        node.work += (length + count * f64::from_bits(offset)) / f64::from_bits(period);
    }

    /// Il testo `tally` scritto con l'aspetto `look`.
    fn text<'a>(
        &mut self,
        node: &mut Node,
        look: &Look,
        tally: &Tally,
        resources: &Resources<'a>,
        chain: Chain,
    ) -> Result<(), String> {
        if tally.codes.is_empty() {
            return Ok(());
        }
        let mut face = &look.face;
        let font = loop {
            match face {
                Face::Inherited => {
                    node.loose.text.add(&tally.codes, 1.0);
                    node.loose.scale = node.loose.scale.max(tally.scale);
                    return Ok(());
                }
                Face::Named(name) => break resources.get_font(&named(name)),
                Face::State(name, before) => {
                    let font = resources
                        .get_ext_g_state(&named(name))
                        .and_then(|state| state.get::<Array<'_>>(keys::FONT))
                        .and_then(|font| font.iter::<Object<'_>>().next())
                        .and_then(Object::into_dict);
                    if font.is_some() {
                        break font;
                    }
                    face = before;
                }
            }
        };
        let Some(font) = font else {
            return Ok(());
        };
        if font.get::<Name<'_>>(keys::SUBTYPE).as_deref() != Some(b"Type3".as_slice()) {
            return Ok(());
        }
        self.lasting = true;
        let glyphs = font.get::<Dict<'_>>(keys::CHAR_PROCS).unwrap_or_default();
        self.read_more(font.data().len() + glyphs.data().len())?;
        let (resources, chain) = self.within(font.get(keys::RESOURCES), resources, chain);
        let matrix = font.get::<[f64; 6]>(keys::FONT_MATRIX);
        let scale = tally.scale * matrix.map_or(0.001, |m| norm(&m));
        let names = names(&font);
        let mut counts: BTreeMap<Word, f64> = BTreeMap::new();
        // Una lettera senza un nome qui ha quello che ha di serie: vale come
        // una lettera di ogni disegno.
        let mut unnamed = 0.0;
        for (code, count) in tally.codes.iter() {
            match names.get(&code) {
                Some(name) => *counts.entry(name.clone()).or_default() += count,
                None => unnamed += count,
            }
        }
        if unnamed > 0.0 {
            for name in glyphs.keys() {
                *counts.entry(name.as_ref().into()).or_default() += unnamed;
            }
        }
        for (name, count) in counts {
            self.edges += 1;
            let Some(glyph) = glyphs.get::<Stream<'_>>(&*name) else {
                continue;
            };
            let child = self.visit(&glyph, &resources, chain)?;
            node.drawn.push(Drawn {
                node: child,
                count,
                scale,
                window: Window::Area(tally.window),
            });
            let loose = self.nodes[child].loose.clone();
            self.inherit(node, look, &loose, count, &resources, chain)?;
        }
        Ok(())
    }

    /// Il lavoro di tutta la pagina, che è l'ultimo contenuto: ognuno si
    /// disegna tante volte quante lo dicono quelli dopo di lui.
    fn total(&self, scale: f64, page: f64) -> Result<(), String> {
        if self.leaks && self.lasting {
            return Err("a drawing closes more graphics states than it opens".to_string());
        }
        let count = self.nodes.len();
        let mut times = vec![0.0f64; count];
        let mut scales = vec![0.0f64; count];
        // I pixel che un disegno di quel contenuto può toccare al massimo.
        let mut windows = vec![0.0f64; count];
        if let Some(last) = count.checked_sub(1) {
            (times[last], scales[last], windows[last]) = (1.0, scale, page);
        }
        let (mut work, mut masks, mut pixels, mut kept) = (0.0, 0.0, 0.0, 0.0);
        for (index, node) in self.nodes.iter().enumerate().rev() {
            let (count, scale, window) = (times[index], scales[index], windows[index]);
            work += count * (node.work + node.page * page / PIXELS_PER_UNIT);
            masks += count * node.masks * page;
            kept += count * node.sheets * page;
            for picture in &node.pictures {
                kept += count * picture.kept(scale)?;
            }
            pixels += count * (node.area * scale * scale).min(node.paints * window);
            for (tile, uses) in &node.tiles {
                let size = tile.pixels(scale);
                if size > TILE {
                    return Err("a pattern has a tile that is too large".to_string());
                }
                work += count * uses * size / PIXELS_PER_UNIT;
            }
            for drawn in &node.drawn {
                let child = drawn.node;
                times[child] += count * drawn.count;
                scales[child] = scales[child].max(scale * drawn.scale);
                windows[child] = windows[child].max(match drawn.window {
                    Window::Area(area) => (area * scale * scale).min(window),
                    Window::Tile(tile) => tile.pixels(scale),
                    Window::Page => page,
                });
            }
        }
        if masks > MASKS {
            return Err("it has too many masks".to_string());
        }
        kept::fits(kept)?;
        // Così anche un numero che non è un numero è troppo.
        if work <= WORK && pixels <= AREA {
            Ok(())
        } else {
            Err("it asks for too many drawings".to_string())
        }
    }
}

/// Il contenuto di `stream`, che deve leggersi.
fn readable<'a>(stream: &Stream<'a>) -> Result<Cow<'a, [u8]>, String> {
    stream
        .decoded()
        .map_err(|_| "a drawing of it cannot be decompressed".to_string())
}

/// Il nome del disegno di ogni lettera di un carattere disegnato.
fn names(font: &Dict<'_>) -> BTreeMap<u8, Word> {
    let mut names = BTreeMap::new();
    let differences = font
        .get::<Dict<'_>>(keys::ENCODING)
        .and_then(|encoding| encoding.get::<Array<'_>>(keys::DIFFERENCES));
    let mut code = 0i64;
    for item in differences
        .iter()
        .flat_map(|list| list.iter::<Object<'_>>())
    {
        match item {
            Object::Number(number) => code = number.as_i64(),
            Object::Name(name) => {
                if let Ok(code) = u8::try_from(code) {
                    names.insert(code, name.as_ref().into());
                }
                code = code.saturating_add(1);
            }
            _ => {}
        }
    }
    names
}

fn named(name: &[u8]) -> Name<'_> {
    Name::new_unescaped(name)
}
