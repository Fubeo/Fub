//! Riprendere l'impaginazione da una pagina che la modifica non può aver cambiato, e smettere dove
//! ritrova le pagine di prima.
//!
//! Una passata intera lascia ogni tante pagine un [`Point`]: lo stato di chi impagina prima di un
//! blocco. La successiva confronta il documento con quello di prima: se è cambiato solo il corpo
//! riparte dall'ultimo punto che non aveva ancora guardato i blocchi cambiati e, passati quelli,
//! si ferma al primo punto di prima in cui ha di nuovo lo stesso stato. Nel dubbio rinuncia, e
//! [`layout`](super::layout) fa la passata intera.

use std::collections::BTreeMap;
use std::sync::LazyLock;

use super::cache::{LayoutCache, Totals, env_hash};
use super::ctx::{Ctx, Pass};
use super::fields::NoteNum;
use super::floats::EarlyFloats;
use super::headers::{begins_section, headers_footers_refer_to_pages};
use super::index::{LineIndex, PageIndex};
use super::notes::{NoteBox, NoteSeps, SepBox};
use super::page::PageBuilder;
use super::pass::layout_pass;
use super::placed::Placed;
use super::styleref::headers_use_styleref;
use super::{Arc, Block, Blocks, Counters, DocLayout, Document, HashMap, LayoutOptions, Page, SectionProps, ViewMode, para};
use wordcraft_doc::section::{NoteRestart, NumFormat};
use wordcraft_doc::{NoteSeparators, Part, Settings};

/// Quanti punti si tengono al più: oltre, resta un punto ogni due.
const MAX_POINTS: usize = 256;

/// Una pagina che al primo confine di blocco ha già più pezzi di così non fa da punto.
const MAX_POINT_ITEMS: usize = 64;

/// Quanto rispetto al documento, blocchi a parte, decide l'impaginazione: se cambia si rifà tutto.
/// Stili e numerazione stanno in `LayoutCache::env`; titolo, autore e revisioni nei paragrafi già
/// composti, che anche la passata intera riusa; le figure contano solo dove il testo ne segue il
/// contorno, e lì non si riprende ([`Trail::end`]).
struct Globals {
    parts: BTreeMap<u32, Part>,
    settings: Settings,
    separators: [NoteSeparators; 2],
    /// Le sezioni, in ordine: dove finiscono lo dicono i blocchi.
    sections: Vec<SectionProps>,
}

fn same_blocks(a: &[Arc<Block>], b: &[Arc<Block>]) -> bool {
    a.len() == b.len() && a.iter().zip(b).all(|(a, b)| Arc::ptr_eq(a, b))
}

fn same_parts(a: &BTreeMap<u32, Part>, b: &BTreeMap<u32, Part>) -> bool {
    a.len() == b.len()
        && a.iter().zip(b).all(|((ia, a), (ib, b))| {
            let Part { kind, blocks, body } = a;
            ia == ib && *kind == b.kind && same_blocks(blocks, &b.blocks) && *body == b.body
        })
}

impl Globals {
    fn of(doc: &Document) -> Globals {
        Globals {
            parts: doc.parts.clone(),
            settings: doc.settings.clone(),
            separators: [doc.footnote_separators.clone(), doc.endnote_separators.clone()],
            sections: doc.sections().into_iter().map(|(_, s)| s.clone()).collect(),
        }
    }

    fn same(&self, doc: &Document) -> bool {
        let Globals { parts, settings, separators, sections } = self;
        same_parts(parts, &doc.parts)
            && *settings == doc.settings
            && separators[0] == doc.footnote_separators
            && separators[1] == doc.endnote_separators
            && doc.sections().into_iter().map(|(_, s)| s).eq(sections.iter())
    }
}

/// L'ultima impaginazione e i punti da cui riprenderla ([`LayoutCache::kept`]).
pub(crate) struct Kept {
    globals: Globals,
    body: Blocks,
    opts: LayoutOptions,
    notes: Arc<HashMap<u32, NoteNum>>,
    pages: Vec<Arc<Page>>,
    index: LineIndex,
    totals: Totals,
    points: Points,
    /// Le voci di `LayoutCache` usate dall'ultima passata intera, la sola che toglie le vecchie.
    used: usize,
}

impl Kept {
    /// Quanti punti tiene ([`MAX_POINTS`]).
    #[cfg(test)]
    pub(crate) fn points(&self) -> usize {
        self.points.list.len()
    }
}

/// Dove si trova chi impagina, oltre che nella pagina.
#[derive(Clone, Copy, PartialEq)]
pub(crate) struct Spot {
    pub(crate) si: usize,
    pub(crate) body_top: f32,
    /// Le note di chiusura ancora da mettere.
    pub(crate) endnotes: usize,
}

/// Lo stato di chi impagina prima di un blocco, sulla pagina `page`.
pub(crate) struct Point {
    pub(crate) page: usize,
    pub(crate) block: usize,
    pub(crate) spot: Spot,
    /// Senza pagine, e con sezione e oggetti in anticipo finti: [`Point::restore`] mette i veri.
    pb: PageBuilder<'static>,
    /// La pagina, fin dove è arrivata.
    partial: Arc<Page>,
    behind: usize,
    front: Vec<std::ops::Range<usize>>,
    counters: Arc<Counters>,
    eq_count: u32,
    header_repeats: usize,
    /// Pagina, formato, sezione e pagine della sezione che i campi mostrano.
    fields: (u32, NumFormat, u32, u32),
    grid: para::Grid,
    /// Il blocco più avanti guardato fin qui ([`Ctx::body`]).
    seen: usize,
}

static NO_SECTION: LazyLock<SectionProps> = LazyLock::new(SectionProps::default);
static NO_EARLY: LazyLock<EarlyFloats> = LazyLock::new(EarlyFloats::new);

/// La copia di `pb` senza le pagine e senza legami col documento.
fn detached(pb: &PageBuilder) -> PageBuilder<'static> {
    // Un campo nuovo va scelto qui e in `same_builder`.
    let PageBuilder {
        pages: _,
        sect: _,
        page_format,
        sect_idx,
        col,
        cols,
        y,
        top,
        page_top,
        bottom,
        number,
        web,
        notes,
        carry,
        orig_bottom,
        prev,
        after_break_mark,
        joint,
        next_starts_page,
        restart_at,
        excl,
        float_tables,
        line_no,
        page_items_start,
        block_marks,
        page_valign,
        seps,
        para_end,
        behind: _,
        front: _,
        max_y,
        content_bottom,
        balance,
        relaxed,
        col_break_page,
        sect_beneath,
        beneath,
        foot_top,
        leading_floor,
        early: _,
        seeded,
        framed,
        settle,
        column_lines,
    } = pb;
    PageBuilder {
        pages: Vec::new(),
        sect: &NO_SECTION,
        page_format: *page_format,
        sect_idx: *sect_idx,
        col: *col,
        cols: cols.clone(),
        y: *y,
        top: *top,
        page_top: *page_top,
        bottom: *bottom,
        number: *number,
        web: *web,
        notes: notes.clone(),
        carry: carry.clone(),
        orig_bottom: *orig_bottom,
        prev: prev.clone(),
        after_break_mark: *after_break_mark,
        joint: *joint,
        next_starts_page: *next_starts_page,
        restart_at: *restart_at,
        excl: excl.clone(),
        float_tables: float_tables.clone(),
        line_no: *line_no,
        page_items_start: *page_items_start,
        block_marks: block_marks.clone(),
        page_valign: *page_valign,
        seps: seps.clone(),
        para_end: *para_end,
        behind: Vec::new(),
        front: Vec::new(),
        max_y: *max_y,
        content_bottom: *content_bottom,
        balance: *balance,
        relaxed: *relaxed,
        col_break_page: *col_break_page,
        sect_beneath: *sect_beneath,
        beneath: *beneath,
        foot_top: *foot_top,
        leading_floor: *leading_floor,
        early: &NO_EARLY,
        seeded: *seeded,
        framed: framed.clone(),
        settle: *settle,
        column_lines: column_lines.clone(),
    }
}

/// Se da qui in poi due costruttori fanno le stesse pagine.
fn same_builder(a: &PageBuilder, b: &PageBuilder) -> bool {
    let PageBuilder {
        // Le confronta il punto, con la sezione.
        pages: _,
        behind: _,
        front: _,
        sect: _,
        early: _,
        page_format,
        sect_idx,
        col,
        cols,
        y,
        top,
        page_top,
        bottom,
        number,
        web,
        notes,
        carry,
        orig_bottom,
        prev,
        after_break_mark,
        joint,
        next_starts_page,
        restart_at,
        excl,
        float_tables,
        line_no,
        page_items_start,
        block_marks,
        page_valign,
        seps,
        para_end,
        max_y,
        content_bottom,
        balance,
        relaxed,
        col_break_page,
        sect_beneath,
        beneath,
        foot_top,
        leading_floor,
        seeded,
        framed,
        settle,
        column_lines,
    } = a;
    *page_format == b.page_format
        && *sect_idx == b.sect_idx
        && *col == b.col
        && *cols == b.cols
        && (*y, *top, *page_top, *bottom) == (b.y, b.top, b.page_top, b.bottom)
        && *number == b.number
        && *web == b.web
        && same_notes(notes, &b.notes)
        && same_notes(carry, &b.carry)
        && *orig_bottom == b.orig_bottom
        && *prev == b.prev
        && *after_break_mark == b.after_break_mark
        && *joint == b.joint
        && *next_starts_page == b.next_starts_page
        && *restart_at == b.restart_at
        && *excl == b.excl
        && *float_tables == b.float_tables
        && *line_no == b.line_no
        && *page_items_start == b.page_items_start
        && *block_marks == b.block_marks
        && *page_valign == b.page_valign
        && same_seps(seps, &b.seps)
        && *para_end == b.para_end
        && (*max_y, *content_bottom) == (b.max_y, b.content_bottom)
        && *balance == b.balance
        && *relaxed == b.relaxed
        && *col_break_page == b.col_break_page
        && (*sect_beneath, *beneath) == (b.sect_beneath, b.beneath)
        && (*foot_top, *leading_floor) == (b.foot_top, b.leading_floor)
        && *seeded == b.seeded
        && *framed == b.framed
        && *settle == b.settle
        && *column_lines == b.column_lines
}

fn same_notes(a: &[NoteBox], b: &[NoteBox]) -> bool {
    a.len() == b.len()
        && a.iter().zip(b).all(|(a, b)| {
            let NoteBox { id, items, h, cont } = a;
            *id == b.id && same_items(items, &b.items) && *h == b.h && *cont == b.cont
        })
}

fn same_seps(a: &NoteSeps, b: &NoteSeps) -> bool {
    let same = |a: &Option<SepBox>, b: &Option<SepBox>| match (a, b) {
        (None, None) => true,
        (Some((a, ha)), Some((b, hb))) => ha == hb && same_items(a, b),
        _ => false,
    };
    let NoteSeps { sep, cont, notice } = a;
    same(sep, &b.sep) && same(cont, &b.cont) && same(notice, &b.notice)
}

/// Testo, tabelle, fondi e righi uguali; con immagini e forme si va avanti.
fn same_items(a: &[Placed], b: &[Placed]) -> bool {
    a.len() == b.len()
        && a.iter().zip(b).all(|pair| match pair {
            (
                Placed::Lines { story, path, para, l0, l1, x, y, turn },
                Placed::Lines { story: s, path: p, para: q, l0: m0, l1: m1, x: u, y: v, turn: t },
            ) => Arc::ptr_eq(para, q) && (story, path, l0, l1, x, y, turn) == (s, p, m0, m1, u, v, t),
            (Placed::Fill { rect, color }, Placed::Fill { rect: r, color: c }) => (rect, color) == (r, c),
            (Placed::Rule { x0, y0, x1, y1, border }, Placed::Rule { x0: a0, y0: b0, x1: a1, y1: b1, border: b }) => {
                (x0, y0, x1, y1, border) == (a0, b0, a1, b1, b)
            }
            (
                Placed::Cell { rect, covered, table, row, cell, story, clip },
                Placed::Cell { rect: r, covered: c, table: t, row: w, cell: l, story: s, clip: p },
            ) => (rect, covered, table, row, cell, story, clip) == (r, c, t, w, l, s, p),
            _ => false,
        })
}

fn same_page(a: &Page, b: &Page) -> bool {
    // Il resto lo mette chi finisce la pagina.
    let Page { w, h, section, number, items, body, first_block, float_tables, sect_frames, .. } = a;
    (*w, *h) == (b.w, b.h)
        && *section == b.section
        && *number == b.number
        && same_items(items, &b.items)
        && *body == b.body
        && *first_block == b.first_block
        && *float_tables == b.float_tables
        && *sect_frames == b.sect_frames
}

impl Point {
    fn take(ctx: &Ctx, pb: &PageBuilder, (block, spot): (usize, Spot), before: Option<&Point>) -> Option<Point> {
        let partial = pb.pages.last()?;
        // Quasi sempre quelli del punto prima.
        let counters = match before {
            Some(p) if *p.counters == ctx.counters => Arc::clone(&p.counters),
            _ => Arc::new(ctx.counters.clone()),
        };
        Some(Point {
            page: pb.pages.len().checked_sub(1)?,
            block,
            spot,
            pb: detached(pb),
            partial: Arc::new(Page::clone(partial)),
            behind: pb.behind.last().copied().unwrap_or(0),
            front: pb.front.last().cloned().unwrap_or_default(),
            counters,
            eq_count: ctx.eq_count,
            header_repeats: ctx.header_repeats,
            fields: (ctx.fields.page, ctx.fields.page_format, ctx.fields.section, ctx.fields.section_pages),
            grid: ctx.grid,
            seen: ctx.seen.get(),
        })
    }

    /// Rimette `ctx` e il costruttore com'erano, con le pagine di prima fino a questa.
    pub(crate) fn restore<'a>(&self, ctx: &mut Ctx, (sect, early): (&'a SectionProps, &'a EarlyFloats), old: &[Arc<Page>]) -> PageBuilder<'a> {
        let mut pb: PageBuilder<'a> = self.pb.clone();
        (pb.sect, pb.early) = (sect, early);
        pb.pages.extend(old.iter().take(self.page).cloned());
        pb.behind.resize(self.page, 0);
        pb.front.resize(self.page, Vec::new());
        pb.pages.push(Arc::clone(&self.partial));
        pb.behind.push(self.behind);
        pb.front.push(self.front.clone());
        ctx.counters = Counters::clone(&self.counters);
        ctx.eq_count = self.eq_count;
        ctx.header_repeats = self.header_repeats;
        (ctx.fields.page, ctx.fields.page_format, ctx.fields.section, ctx.fields.section_pages) = self.fields;
        ctx.grid = self.grid;
        ctx.seen.set(self.seen);
        pb
    }

    /// Se i blocchi da qui in poi, uguali, danno le stesse pagine.
    fn same(&self, other: &Point) -> bool {
        let Point { page, block, spot, pb, partial, behind, front, counters, eq_count, header_repeats, fields, grid, seen } = self;
        (*page, *block, *spot) == (other.page, other.block, other.spot)
            && same_builder(pb, &other.pb)
            && same_page(partial, &other.partial)
            && *behind == other.behind
            && *front == other.front
            && **counters == *other.counters
            && *eq_count == other.eq_count
            && *header_repeats == other.header_repeats
            && *fields == other.fields
            && *grid == other.grid
            && *seen == other.seen
    }
}

/// I punti, uno al più per pagina e solo sulle pagine multiple di `stride`.
#[derive(Clone)]
struct Points {
    list: Vec<Arc<Point>>,
    stride: usize,
}

impl Points {
    fn wants(&self, page: usize) -> bool {
        page.is_multiple_of(self.stride) && self.list.last().is_none_or(|p| p.page < page)
    }

    fn thin(&mut self) {
        while self.list.len() > MAX_POINTS {
            self.stride *= 2;
            self.list.retain(|p| p.page.is_multiple_of(self.stride));
        }
    }
}

/// Quello che una passata lascia alla prossima e, se riprende, quello che riceve.
pub(crate) struct Trail {
    points: Points,
    notes: Option<Arc<HashMap<u32, NoteNum>>>,
    totals: Option<Totals>,
    /// Numeri d'elenco, equazioni e righe ripetute prima di intestazioni e piè di pagina.
    before_headers: Option<(Counters, u32, usize)>,
    /// Qualcosa conta su tutto il documento: da questa passata non si riprende.
    spoiled: bool,
    old: Option<Old>,
    /// La pagina da cui le vecchie tornano buone.
    met: Option<usize>,
}

struct Old {
    kept: Box<Kept>,
    start: Option<Arc<Point>>,
    /// Il primo blocco da cui le pagine possono tornare quelle di prima.
    same_from: Option<usize>,
}

impl Default for Trail {
    fn default() -> Self {
        Trail::new(Points { list: Vec::new(), stride: 1 }, None)
    }
}

impl Trail {
    fn new(points: Points, old: Option<Old>) -> Trail {
        Trail { points, notes: None, totals: None, before_headers: None, spoiled: false, old, met: None }
    }

    pub(crate) fn start(&self) -> Option<Arc<Point>> {
        self.old.as_ref().and_then(|o| o.start.clone())
    }

    pub(crate) fn old_pages(&self) -> &[Arc<Page>] {
        self.old.as_ref().map_or(&[], |o| &o.kept.pages)
    }

    pub(crate) fn met(&self) -> bool {
        self.met.is_some()
    }

    /// Se le note del corpo hanno i numeri di prima: li mostrano anche le pagine tenute.
    pub(crate) fn same_notes(&mut self, ctx: &Ctx) -> bool {
        self.notes = Some(Arc::clone(&ctx.fields.notes));
        self.old.as_ref().is_none_or(|o| o.kept.notes == ctx.fields.notes)
    }

    /// Prima di `block`: prende un punto se la pagina ne vuole uno. Vero se da qui in poi le
    /// pagine sono quelle di prima.
    pub(crate) fn reach(&mut self, ctx: &Ctx, pb: &PageBuilder, at: (usize, Spot)) -> bool {
        let Some(page) = pb.pages.len().checked_sub(1).filter(|p| self.points.wants(*p)) else { return false };
        // Una pagina ancora vuota può essere tolta da una sezione che comincia.
        let items = pb.pages.last().map_or(0, |p| p.items.len());
        if items <= pb.page_items_start || items > MAX_POINT_ITEMS {
            return false;
        }
        let Some(point) = Point::take(ctx, pb, at, self.points.list.last().map(|p| &**p)) else { return false };
        if self.old.as_ref().is_some_and(|o| o.meets(ctx, pb, &point)) {
            self.met = Some(page);
            return true;
        }
        self.points.list.push(Arc::new(point));
        self.points.thin();
        false
    }

    /// Le pagine e la loro parte di indice, con quelle di prima dopo l'incontro.
    pub(crate) fn join(&self, pages: &mut Vec<Arc<Page>>, fresh: Vec<Arc<PageIndex>>) -> Vec<Arc<PageIndex>> {
        let Some(Old { kept, start, .. }) = &self.old else { return fresh };
        let from = self.met.unwrap_or(usize::MAX);
        pages.extend(kept.pages.iter().skip(from).cloned());
        let old = &kept.index.pages;
        old.iter().take(start.as_ref().map_or(0, |p| p.page)).cloned().chain(fresh).chain(old.iter().skip(from).cloned()).collect()
    }

    /// Se le pagine, in tutto e per sezione, sono quante prima: intestazioni e piè di pagina
    /// tenuti le mostrano. Un corpo che le mostra chiede di rifare la passata, e non si riprende.
    pub(crate) fn same_totals(&mut self, ctx: &Ctx, found: &Totals) -> bool {
        self.totals = Some(found.clone());
        self.before_headers = Some((ctx.counters.clone(), ctx.eq_count, ctx.header_repeats));
        self.old.as_ref().is_none_or(|o| o.kept.totals == *found)
    }

    /// Finite intestazioni e piè di pagina. Vero se la passata ne ha ripresa un'altra.
    pub(crate) fn end(&mut self, ctx: &Ctx) -> bool {
        // Un'intestazione che conta (elenchi, equazioni, righe ripetute) dipende da quelle prima,
        // e le figure decodificate dalle altre del documento.
        let counted =
            self.before_headers.as_ref().is_none_or(|(c, eq, repeats)| (c, *eq, *repeats) != (&ctx.counters, ctx.eq_count, ctx.header_repeats));
        self.spoiled |= counted || !ctx.alphas.untouched();
        self.old.is_some()
    }

    /// Dopo una passata intera.
    pub(crate) fn keep(self, doc: &Document, opts: &LayoutOptions, l: &DocLayout, used: usize) -> Option<Kept> {
        if self.spoiled {
            return None;
        }
        Some(Kept {
            globals: Globals::of(doc),
            body: doc.body.clone(),
            opts: opts.clone(),
            notes: self.notes?,
            pages: l.pages.clone(),
            index: l.index.clone(),
            totals: self.totals?,
            points: self.points,
            used,
        })
    }

    /// Dopo una passata ripresa, che ha cambiato i blocchi `edit`.
    fn update(self, doc: &Document, opts: &LayoutOptions, l: &DocLayout, edit: &Edit) -> Option<Box<Kept>> {
        let mut kept = self.old?.kept;
        kept.body.splice(edit.first..edit.old_end, doc.body.get(edit.first..edit.new_end)?.iter().cloned());
        kept.opts.clone_from(opts);
        kept.pages.clone_from(&l.pages);
        kept.index.clone_from(&l.index);
        let mut points = self.points;
        if let Some(met) = self.met {
            let after = kept.points.list.drain(..).filter(|p| p.page >= met && p.page.is_multiple_of(points.stride));
            points.list.extend(after);
            points.thin();
        }
        kept.points = points;
        Some(kept)
    }
}

impl Old {
    fn meets(&self, ctx: &Ctx, pb: &PageBuilder, point: &Point) -> bool {
        if self.same_from.is_none_or(|from| point.block < from) {
            return false;
        }
        let points = &self.kept.points.list;
        let Some(old) = points.binary_search_by_key(&point.block, |p| p.block).ok().and_then(|i| points.get(i)) else { return false };
        // L'intestazione della pagina dipende anche da quella prima.
        let begins = |pages: &[Arc<Page>]| {
            let prev = point.page.checked_sub(1).and_then(|i| pages.get(i)).map(|p| &**p);
            begins_section(&ctx.hf.sections, prev, &point.partial)
        };
        point.same(old) && begins(&pb.pages) == begins(&self.kept.pages)
    }
}

/// I blocchi cambiati: da `first` alla fine di prima e a quella di ora, escluse.
struct Edit {
    first: usize,
    old_end: usize,
    new_end: usize,
}

/// Se `b` ha un paragrafo con una di queste revisioni.
fn holds(b: &Block, revs: &[u64]) -> bool {
    let mut todo = vec![b];
    while let Some(b) = todo.pop() {
        match b {
            Block::Para(p) if revs.contains(&p.rev) => return true,
            Block::Para(_) => {}
            Block::Table(t) => todo.extend(t.rows.iter().flat_map(|r| &r.cells).flat_map(|c| &c.blocks).map(|b| &**b)),
        }
    }
    false
}

/// Che cosa è cambiato nel corpo; `None` se niente. `revs` sono i paragrafi con la parola che si
/// sta scrivendo, prima e ora: cambiano aspetto anche senza cambiare testo.
fn edited(old: &[Arc<Block>], new: &[Arc<Block>], revs: &[u64]) -> Option<Edit> {
    let mut first = old.iter().zip(new).take_while(|(a, b)| Arc::ptr_eq(a, b)).count();
    let room = old.len().min(new.len()).saturating_sub(first);
    let mut tail = old.iter().rev().zip(new.iter().rev()).take(room).take_while(|(a, b)| Arc::ptr_eq(a, b)).count();
    if !revs.is_empty() {
        if let Some(at) = new.iter().take(first).position(|b| holds(b, revs)) {
            first = at;
        }
        if let Some(at) = new.iter().rev().take(tail).position(|b| holds(b, revs)) {
            tail = at;
        }
    }
    let edit = Edit { first, old_end: old.len().saturating_sub(tail), new_end: new.len().saturating_sub(tail) };
    (edit.first < edit.old_end || edit.first < edit.new_end).then_some(edit)
}

/// Se il documento si lascia riprendere: su pagine, senza niente che le leghi fra loro oltre a
/// quello che i punti e i confronti qui sopra tengono.
pub(crate) fn may_resume(doc: &Document, opts: &LayoutOptions) -> bool {
    opts.view == ViewMode::Print
        && !opts.comment_balloons
        // I rimandi del corpo mostrano pagine trovate solo alla fine, e così quelli in testata.
        && !opts.output_page_refs
        && !headers_footers_refer_to_pages(doc)
        // Lo stile in testata si cerca anche nelle pagine prima e dopo.
        && !headers_use_styleref(doc)
        // Numeri di nota per pagina, e testo che scorre fra caselle: si assestano in più passate.
        && !doc.sections().iter().any(|(_, s)| doc.note_options(s, false).num_restart == NoteRestart::EachPage)
        && !doc.parts.values().any(|p| p.body.next.is_some())
}

/// L'impaginazione di `doc` partendo dall'ultima, o `None` se va fatta intera.
pub(crate) fn resumed(doc: &Document, cache: &mut LayoutCache, opts: &LayoutOptions) -> Option<DocLayout> {
    let kept = cache.kept.take()?;
    // Solo una passata intera sa quali paragrafi in memoria non servono più.
    if cache.paras.len() + cache.measures.len() > kept.used + kept.used.clamp(512, 1024) || env_hash(doc, cache, opts) != cache.env {
        return None;
    }
    let (before, now) = (kept.opts.typing_word, opts.typing_word);
    if (LayoutOptions { typing_word: before, ..opts.clone() }) != kept.opts || !kept.globals.same(doc) {
        return None;
    }
    let revs: Vec<u64> = if before == now { Vec::new() } else { before.iter().chain(&now).map(|w| w.rev).collect() };
    if !revs.is_empty() && doc.parts.values().any(|p| p.blocks.iter().any(|b| holds(b, &revs))) {
        return None;
    }
    let Some(edit) = edited(&kept.body, &doc.body, &revs) else {
        let l = DocLayout { pages: kept.pages.clone(), index: kept.index.clone(), ms: 0.0, text_boxes: 0 };
        cache.kept = Some(kept);
        return Some(l);
    };
    let start = kept.points.list.iter().rposition(|p| p.block <= edit.first && p.seen < edit.first);
    // Con un blocco in più o in meno i percorsi dei paragrafi dopo cambiano tutti. Il blocco dopo
    // l'ultimo cambiato guarda ancora lui.
    let same_from = (edit.old_end == edit.new_end).then_some(edit.new_end + 1);
    if start.is_none() && same_from.is_none() {
        return None;
    }
    let list = kept.points.list.iter().take(start.map_or(0, |i| i + 1)).cloned().collect::<Vec<_>>();
    let points = Points { stride: kept.points.stride, list };
    let start = points.list.last().cloned();
    let mut trail = Trail::new(points, Some(Old { kept, start, same_from }));
    let totals = Totals::first_guess(doc.sections().len());
    let nothing = (&HashMap::new(), None, &Arc::default());
    match layout_pass(doc, cache, opts, nothing, (&totals, true), (&EarlyFloats::new(), true), Some(&mut trail)) {
        Pass::Done(l) if !trail.spoiled => {
            cache.kept = trail.update(doc, opts, &l, &edit);
            Some(l)
        }
        _ => None,
    }
}
