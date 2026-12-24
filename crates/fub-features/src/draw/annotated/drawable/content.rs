//! Ciò che un contenuto disegna, letto una volta sola con lo stesso lettore
//! di `hayro`: quante volte nomina ogni disegno, e con quale aspetto.

use std::collections::{BTreeMap, HashMap};
use std::rc::Rc;

use hayro::hayro_syntax::content::ops::TypedInstruction;
use hayro::hayro_syntax::content::TypedIter;
use hayro::hayro_syntax::object::{Array, Number, Object};

use super::kept::Spread;
use super::{search, Parts, GRADIENT};

/// Quanti stati grafici possono essere aperti insieme.
const OPEN: usize = 10_000;
/// Quanti stati grafici diversi possono scegliere il carattere o il tratteggio
/// uno dopo l'altro.
const CHOSEN: usize = 64;
/// Quante volte costa più di un colore pieno un pixel di sfumatura o di motivo.
const PAINTED: f64 = 16.0;
/// Lo stesso per un'immagine.
pub(super) const PICTURED: f64 = 4.0;
/// Quanto lavoro è cominciare a leggere un contenuto.
const STARTED: f64 = 5.0;

/// Un nome del contenuto.
pub(super) type Word = Rc<[u8]>;
/// Una matrice, come la scrive un PDF.
pub(super) type Matrix = [f64; 6];
/// Un rettangolo: sinistra, basso, destra, alto.
pub(super) type Area = [f64; 4];

const EVERYWHERE: Area = [
    f64::NEG_INFINITY,
    f64::NEG_INFINITY,
    f64::INFINITY,
    f64::INFINITY,
];

/// Con che cosa si dipinge.
#[derive(Clone, PartialEq, Eq, Hash)]
pub(super) enum Paint {
    /// Un colore.
    Plain,
    /// Il riempimento di chi disegna il contenuto.
    Fill,
    /// Il colore dei tratti di chi disegna il contenuto.
    Stroke,
    Pattern(Word),
}

/// Il carattere: quello di `Tf`, o quello di uno stato grafico.
#[derive(Clone, PartialEq, Eq, Hash)]
pub(super) enum Face {
    Inherited,
    Named(Word),
    /// Quello di uno stato grafico, o quello di prima se non lo sceglie.
    State(Word, Rc<Face>),
}

/// Il tratteggio dei tratti.
#[derive(Clone, PartialEq, Eq, Hash)]
pub(super) enum Dash {
    Inherited,
    Solid,
    /// La lunghezza di un giro e quanto se ne salta prima, come bit.
    Period(u64, u64),
    /// Quello di uno stato grafico, o quello di prima se non lo sceglie.
    State(Word, Rc<Dash>),
}

/// Un aspetto che uno stato grafico può cambiare.
trait Chosen: Sized + Clone {
    fn state(name: Word, before: Rc<Self>) -> Self;
    fn before(&self) -> Option<(&Word, &Rc<Self>)>;

    /// L'aspetto dopo lo stato `name`; dello stesso stato conta l'ultima volta.
    fn after(&self, name: &Word) -> Result<Self, String> {
        let mut others = Vec::new();
        let mut at = self;
        while let Some((other, before)) = at.before() {
            if other != name {
                others.push(other.clone());
            }
            at = before;
        }
        if others.len() >= CHOSEN {
            return Err("it changes its graphics state in too many ways".to_string());
        }
        let first = others.into_iter().rev().fold(at.clone(), |before, other| {
            Self::state(other, Rc::new(before))
        });
        Ok(Self::state(name.clone(), Rc::new(first)))
    }
}

impl Chosen for Face {
    fn state(name: Word, before: Rc<Self>) -> Self {
        Self::State(name, before)
    }
    fn before(&self) -> Option<(&Word, &Rc<Self>)> {
        match self {
            Self::State(name, before) => Some((name, before)),
            _ => None,
        }
    }
}

impl Chosen for Dash {
    fn state(name: Word, before: Rc<Self>) -> Self {
        Self::State(name, before)
    }
    fn before(&self) -> Option<(&Word, &Rc<Self>)> {
        match self {
            Self::State(name, before) => Some((name, before)),
            _ => None,
        }
    }
}

impl Dash {
    pub(super) fn of(lengths: &Array<'_>, offset: f64) -> Self {
        let mut any = false;
        let mut sum = 0.0;
        for length in lengths.iter::<Number>() {
            any = true;
            let length = length.as_f64();
            // Uno zero `hayro` lo prende per un centesimo; con una lunghezza
            // negativa il giro non va avanti.
            sum += if length < 0.0 {
                f64::NEG_INFINITY
            } else {
                length.max(0.01)
            };
        }
        if !any {
            return Self::Solid;
        }
        Self::Period(sum.max(0.0).to_bits(), offset.abs().to_bits())
    }
}

/// L'aspetto con cui un contenuto ne disegna un altro.
#[derive(Clone, PartialEq, Eq, Hash)]
pub(super) struct Look {
    pub(super) fill: Paint,
    pub(super) stroke: Paint,
    pub(super) face: Face,
    pub(super) dash: Dash,
}

/// Qualcosa che un contenuto nomina, e che si sa solo con le sue risorse.
#[derive(Clone, PartialEq, Eq, Hash)]
pub(super) enum Event {
    /// Un modulo o un'immagine.
    Draw(Word, Look),
    /// Un disegno con un colore che forse è un motivo.
    Paint(Paint),
    /// Un'immagine scritta nel contenuto, larga e alta così, come bit.
    Inline(u64, u64),
    /// Un'immagine di un colore solo.
    Stencil(Paint),
    /// Un tratto con un tratteggio.
    Stroke(Dash),
    /// Un testo.
    Text(Look),
    /// Uno stato grafico.
    State(Word),
}

/// Quante volte un codice di un byte è scritto.
#[derive(Clone, Default)]
pub(super) struct Codes(BTreeMap<u8, f64>);

impl Codes {
    pub(super) fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    pub(super) fn iter(&self) -> impl Iterator<Item = (u8, f64)> + '_ {
        self.0.iter().map(|(code, count)| (*code, *count))
    }

    pub(super) fn add(&mut self, other: &Self, times: f64) {
        for (code, count) in other.iter() {
            *self.0.entry(code).or_default() += count * times;
        }
    }
}

/// Quante volte un evento succede, e quanto grande.
#[derive(Clone, Default)]
pub(super) struct Tally {
    pub(super) count: f64,
    /// La lunghezza dei tratti.
    pub(super) length: f64,
    /// L'ingrandimento più grande.
    pub(super) scale: f64,
    /// Il corpo del carattere più grande.
    pub(super) size: f64,
    /// La superficie delle immagini, se l'evento ne disegna.
    pub(super) area: f64,
    /// Quanto sono grandi, anche dove non si vedono.
    pub(super) spread: Spread,
    /// La finestra più grande in cui succede.
    pub(super) window: f64,
    pub(super) codes: Codes,
}

/// Il conto di un contenuto.
pub(super) struct Summary {
    pub(super) events: HashMap<Event, Tally>,
    /// Il lavoro degli operatori, dove 1 è circa un operatore.
    pub(super) work: f64,
    /// La superficie dipinta, e in quanti disegni.
    pub(super) area: f64,
    pub(super) paints: f64,
    /// Vero se chiude più stati grafici di quanti ne apre: gli aspetti di chi
    /// lo disegna non sono più quelli contati.
    pub(super) leaks: bool,
}

#[derive(Clone)]
struct State {
    matrix: Matrix,
    window: Area,
    fill: Paint,
    stroke: Paint,
    face: Face,
    dash: Dash,
    size: f64,
    mode: i64,
    line: f64,
    text: Matrix,
}

impl State {
    fn look(&self) -> Look {
        Look {
            fill: self.fill.clone(),
            stroke: self.stroke.clone(),
            face: self.face.clone(),
            dash: self.dash.clone(),
        }
    }
}

struct Reader<'s> {
    parts: &'s Parts,
    summary: Summary,
    states: Vec<State>,
    /// Il tracciato aperto: la sua scatola nelle unità del contenuto, la
    /// lunghezza e l'ultimo punto.
    path: Area,
    length: f64,
    last: [f64; 2],
    start: [f64; 2],
    clip: bool,
    /// Quanti `Q` senza il loro `q`.
    extra: usize,
}

const NO_PATH: Area = [
    f64::INFINITY,
    f64::INFINITY,
    f64::NEG_INFINITY,
    f64::NEG_INFINITY,
];

impl Summary {
    /// Il conto di `data`, che si vede solo dentro `window`; l'errore dice
    /// perché leggerlo non finirebbe.
    pub(super) fn of(data: &[u8], window: Option<Area>, parts: &Parts) -> Result<Self, String> {
        search::check(data)?;
        let mut reader = Reader {
            parts,
            summary: Self {
                events: HashMap::new(),
                work: STARTED + data.len() as f64 / 1000.0,
                area: 0.0,
                paints: 0.0,
                leaks: false,
            },
            states: vec![State {
                matrix: [1.0, 0.0, 0.0, 1.0, 0.0, 0.0],
                window: window.unwrap_or(EVERYWHERE),
                fill: Paint::Fill,
                stroke: Paint::Stroke,
                face: Face::Inherited,
                dash: Dash::Inherited,
                size: 1.0,
                mode: 0,
                line: 1.0,
                text: [1.0, 0.0, 0.0, 1.0, 0.0, 0.0],
            }],
            path: NO_PATH,
            length: 0.0,
            last: [0.0; 2],
            start: [0.0; 2],
            clip: false,
            extra: 0,
        };
        let mut instructions = TypedIter::new(data);
        while let Some(instruction) = instructions.next() {
            reader.summary.work += 1.0;
            reader.read(&instruction)?;
        }
        Ok(reader.summary)
    }
}

impl Reader<'_> {
    fn state(&mut self) -> &mut State {
        // Il primo stato non si toglie mai.
        let last = self.states.len() - 1;
        &mut self.states[last]
    }

    fn read(&mut self, instruction: &TypedInstruction<'_, '_>) -> Result<(), String> {
        use TypedInstruction as I;
        match instruction {
            I::SaveState(_) => {
                if self.states.len() >= OPEN {
                    return Err("it opens too many graphics states".to_string());
                }
                let state = self.state().clone();
                self.states.push(state);
            }
            I::RestoreState(_) => {
                if self.states.len() > 1 {
                    self.states.pop();
                } else {
                    // I primi due sono quelli che `hayro` apre da sé.
                    self.extra += 1;
                    self.summary.leaks |= self.extra > 2;
                }
            }
            I::Transform(t) => {
                let matrix = numbers([&t.0, &t.1, &t.2, &t.3, &t.4, &t.5]);
                let state = self.state();
                state.matrix = joined(&matrix, &state.matrix);
            }
            I::LineWidth(width) => self.state().line = width.0.as_f64().abs(),
            I::DashPattern(dash) => self.state().dash = Dash::of(dash.0, dash.1.as_f64()),
            I::SetGraphicsState(state) => {
                let name: Word = state.0.as_ref().into();
                let tally = self.tally(Event::State(name.clone()));
                tally.count += 1.0;
                // Che cosa cambia si sa solo con le risorse.
                if let Some(&size) = self.parts.lasting.get(&*name) {
                    let state = self.state();
                    state.face = state.face.after(&name)?;
                    state.dash = state.dash.after(&name)?;
                    state.size = state.size.max(size);
                }
            }

            I::MoveTo(p) => {
                self.start = [p.0.as_f64(), p.1.as_f64()];
                self.last = self.start;
                self.reach(self.start);
            }
            I::LineTo(p) => self.line([p.0.as_f64(), p.1.as_f64()]),
            I::CubicTo(c) => {
                self.line([c.0.as_f64(), c.1.as_f64()]);
                self.line([c.2.as_f64(), c.3.as_f64()]);
                self.line([c.4.as_f64(), c.5.as_f64()]);
            }
            I::CubicStartTo(c) => {
                self.line([c.0.as_f64(), c.1.as_f64()]);
                self.line([c.2.as_f64(), c.3.as_f64()]);
            }
            I::CubicEndTo(c) => {
                self.line([c.0.as_f64(), c.1.as_f64()]);
                self.line([c.2.as_f64(), c.3.as_f64()]);
            }
            I::ClosePath(_) => self.line(self.start),
            I::RectPath(r) => {
                let [x, y, w, h] = [&r.0, &r.1, &r.2, &r.3].map(|n| n.as_f64());
                self.reach([x, y]);
                self.reach([x + w, y + h]);
                self.length += 2.0 * (w.abs() + h.abs());
            }
            I::ClipNonZero(_) | I::ClipEvenOdd(_) => self.clip = true,
            I::EndPath(_) => self.end(),
            I::FillPathNonZero(_) | I::FillPathNonZeroCompatibility(_) | I::FillPathEvenOdd(_) => {
                self.fill();
                self.end();
            }
            I::StrokePath(_) => {
                self.stroke();
                self.end();
            }
            I::CloseAndStrokePath(_) => {
                self.line(self.start);
                self.stroke();
                self.end();
            }
            I::FillAndStrokeNonZero(_) | I::FillAndStrokeEvenOdd(_) => {
                self.fill();
                self.stroke();
                self.end();
            }
            I::CloseFillAndStrokeNonZero(_) | I::CloseFillAndStrokeEvenOdd(_) => {
                self.line(self.start);
                self.fill();
                self.stroke();
                self.end();
            }

            // Uno spazio che forse è quello dei motivi lascia il motivo di
            // prima: contarlo ancora è la scelta prudente.
            I::NonStrokeColor(_)
            | I::NonStrokeColorDeviceGray(_)
            | I::NonStrokeColorDeviceRgb(_)
            | I::NonStrokeColorCmyk(_) => self.state().fill = Paint::Plain,
            I::StrokeColor(_)
            | I::StrokeColorDeviceGray(_)
            | I::StrokeColorDeviceRgb(_)
            | I::StrokeColorCmyk(_) => self.state().stroke = Paint::Plain,
            I::NonStrokeColorNamed(color) => {
                let paint = self.named(color.1.map(|name| name.as_ref()));
                self.state().fill = paint;
            }
            I::StrokeColorNamed(color) => {
                let paint = self.named(color.1.map(|name| name.as_ref()));
                self.state().stroke = paint;
            }

            I::Shading(_) => {
                self.summary.work += GRADIENT;
                let window = size(&self.state().window);
                self.painted(window * PAINTED, PAINTED);
            }
            I::XObject(object) => {
                let look = self.state().look();
                let (scale, window) = (norm(&self.state().matrix), size(&self.state().window));
                let letters = self.state().size;
                let matrix = self.state().matrix;
                let area = self.seen(&[0.0, 0.0, 1.0, 1.0]);
                let tally = self.tally(Event::Draw(object.0.as_ref().into(), look));
                tally.count += 1.0;
                tally.area += area * PICTURED;
                tally.spread.add(&matrix);
                tally.scale = tally.scale.max(scale);
                tally.size = tally.size.max(letters);
                tally.window = tally.window.max(window);
            }
            I::InlineImage(image) => {
                self.summary.work += self.parts.inline_work(image.0)?;
                let area = self.seen(&[0.0, 0.0, 1.0, 1.0]);
                self.painted(area * PICTURED, PICTURED);
                let [width, height] = super::parts::sides(image.0.dict());
                let matrix = self.state().matrix;
                let tally = self.tally(Event::Inline(width.to_bits(), height.to_bits()));
                tally.spread.add(&matrix);
                let fill = self.state().fill.clone();
                if super::parts::is_stencil(image.0.dict()) && fill != Paint::Plain {
                    self.tally(Event::Stencil(fill)).count += 1.0;
                }
            }

            I::BeginText(_) => self.state().text = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0],
            I::SetTextMatrix(t) => {
                self.state().text = numbers([&t.0, &t.1, &t.2, &t.3, &t.4, &t.5]);
            }
            I::TextFont(font) => {
                self.state().face = Face::Named(font.0.as_ref().into());
                self.state().size = font.1.as_f64().abs();
            }
            I::TextRenderingMode(mode) => self.state().mode = mode.0.as_i64(),
            I::ShowText(text) => self.text(&[text.0]),
            I::NextLineAndShowText(text) => self.text(&[text.0]),
            I::ShowTextWithParameters(text) => self.text(&[text.2]),
            I::ShowTexts(texts) => {
                for item in texts.0.iter::<Object<'_>>() {
                    if let Object::String(text) = item {
                        self.text(&[&text]);
                    }
                }
            }
            _ => {}
        }
        Ok(())
    }

    fn tally(&mut self, event: Event) -> &mut Tally {
        self.summary.events.entry(event).or_default()
    }

    /// Il colore di `scn`: con un nome è un motivo, che si prepara ogni volta.
    fn named(&mut self, name: Option<&[u8]>) -> Paint {
        match name {
            Some(name) => {
                self.summary.work += GRADIENT / 4.0;
                Paint::Pattern(name.into())
            }
            None => Paint::Plain,
        }
    }

    fn reach(&mut self, [x, y]: [f64; 2]) {
        let path = &mut self.path;
        *path = [
            path[0].min(x),
            path[1].min(y),
            path[2].max(x),
            path[3].max(y),
        ];
    }

    fn line(&mut self, to: [f64; 2]) {
        self.length += (to[0] - self.last[0]).abs() + (to[1] - self.last[1]).abs();
        self.last = to;
        self.reach(to);
    }

    /// La superficie di `area` che si vede.
    fn seen(&mut self, area: &Area) -> f64 {
        let state = self.state();
        size(&common(&placed(area, &state.matrix), &state.window))
    }

    fn painted(&mut self, area: f64, paints: f64) {
        self.summary.area += area;
        self.summary.paints += paints;
    }

    fn paint(&mut self, paint: Paint, area: f64, count: f64) {
        let weight = if matches!(paint, Paint::Pattern(_)) {
            PAINTED
        } else {
            1.0
        };
        self.painted(area * weight, count * weight);
        if paint != Paint::Plain {
            self.tally(Event::Paint(paint)).count += count;
        }
    }

    fn fill(&mut self) {
        let path = self.path;
        let area = self.seen(&path);
        let paint = self.state().fill.clone();
        self.paint(paint, area, 1.0);
    }

    fn stroke(&mut self) {
        let length = self.length;
        let state = self.state();
        let scale = norm(&state.matrix);
        let area = (length * scale * state.line * scale).min(size(&state.window));
        let (paint, dash) = (state.stroke.clone(), state.dash.clone());
        self.paint(paint, area, 1.0);
        self.dashed(dash, length, 1.0);
    }

    fn dashed(&mut self, dash: Dash, length: f64, count: f64) {
        if dash != Dash::Solid {
            let tally = self.tally(Event::Stroke(dash));
            tally.count += count;
            tally.length += length;
        }
    }

    /// Il tracciato finisce, e se serve diventa la finestra.
    fn end(&mut self) {
        let path = std::mem::replace(&mut self.path, NO_PATH);
        self.length = 0.0;
        if std::mem::take(&mut self.clip) && path[0] <= path[2] {
            let state = self.state();
            state.window = common(&placed(&path, &state.matrix), &state.window);
        }
    }

    fn text(&mut self, texts: &[&[u8]]) {
        let letters: usize = texts.iter().map(|text| text.len()).sum();
        if letters == 0 {
            return;
        }
        let letters = letters as f64;
        self.summary.work += letters;
        let state = self.state();
        let look = state.look();
        let (mode, size_of) = (state.mode, state.size);
        let scale = norm(&joined(&state.text, &state.matrix)) * size_of;
        let window = size(&state.window);
        let area = letters * (scale * scale).min(window);
        if !matches!(mode, 1 | 3 | 5 | 7) {
            self.paint(look.fill.clone(), area, letters);
        }
        if matches!(mode, 1 | 2 | 5 | 6) {
            self.paint(look.stroke.clone(), area, letters);
            // Il contorno di una lettera, largo.
            self.dashed(look.dash.clone(), letters * size_of * 10.0, letters);
        }
        let tally = self.tally(Event::Text(look));
        tally.scale = tally.scale.max(scale);
        tally.window = tally.window.max(window);
        for code in texts.iter().copied().flatten() {
            *tally.codes.0.entry(*code).or_default() += 1.0;
        }
    }
}

fn numbers(all: [&Number; 6]) -> Matrix {
    all.map(Number::as_f64)
}

/// Prima `first`, poi `then`.
fn joined(first: &Matrix, then: &Matrix) -> Matrix {
    let [a, b, c, d, e, f] = *first;
    let [ta, tb, tc, td, te, tf] = *then;
    [
        a * ta + b * tc,
        a * tb + b * td,
        c * ta + d * tc,
        c * tb + d * td,
        e * ta + f * tc + te,
        e * tb + f * td + tf,
    ]
}

/// Quanto ingrandisce una matrice, al massimo.
pub(super) fn norm(matrix: &Matrix) -> f64 {
    let [a, b, c, d, ..] = *matrix;
    let sum = a * a + b * b + c * c + d * d;
    let det = a * d - b * c;
    ((sum + (sum * sum - 4.0 * det * det).max(0.0).sqrt()) / 2.0).sqrt()
}

/// La scatola di `area` dopo `matrix`.
fn placed(area: &Area, matrix: &Matrix) -> Area {
    if area[0] > area[2] || area[1] > area[3] {
        return NO_PATH;
    }
    let [a, b, c, d, e, f] = *matrix;
    let mut out = NO_PATH;
    for (x, y) in [
        (area[0], area[1]),
        (area[2], area[1]),
        (area[0], area[3]),
        (area[2], area[3]),
    ] {
        let (x, y) = (a * x + c * y + e, b * x + d * y + f);
        out = [out[0].min(x), out[1].min(y), out[2].max(x), out[3].max(y)];
    }
    out
}

fn common(one: &Area, other: &Area) -> Area {
    [
        one[0].max(other[0]),
        one[1].max(other[1]),
        one[2].min(other[2]),
        one[3].min(other[3]),
    ]
}

/// La superficie di `area`, zero se è vuota.
pub(super) fn size(area: &Area) -> f64 {
    let (w, h) = (area[2] - area[0], area[3] - area[1]);
    if w > 0.0 && h > 0.0 {
        w * h
    } else {
        0.0
    }
}
