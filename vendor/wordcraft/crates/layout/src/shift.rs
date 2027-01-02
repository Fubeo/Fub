//! Le pagine di prima dopo una modifica che ha aggiunto o tolto blocchi o pagine: uguali, con i
//! numeri spostati ([`crate::resume`]).

use super::cache::{has_page_number_fields, has_total_fields};
use super::ctx::Ctx;
use super::index::PageIndex;
use super::pass::section_tops;
use super::placed::Placed;
use super::resume::Point;
use super::{Anchor, Block, Document, FloatAlign, Page, Paragraph, Path, SectionStart, StoryRef};
use wordcraft_doc::para::{RelSize, SizeFrom, Wrap};
use wordcraft_doc::{NoteSeparators, ParaProps, PartKind, Table};

/// Di quanto si spostano i blocchi da `from` in poi, e le pagine dall'incontro in poi.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Shift {
    pub(crate) from: usize,
    pub(crate) blocks: isize,
    pub(crate) pages: isize,
}

impl Shift {
    pub(crate) fn nothing(&self) -> bool {
        self.blocks == 0 && self.pages == 0
    }

    fn block(&self, b: &mut usize) {
        if *b >= self.from {
            *b = b.saturating_add_signed(self.blocks);
        }
    }

    pub(crate) fn number(&self, n: &mut u32) {
        *n = n.saturating_add_signed(i32::try_from(self.pages).unwrap_or(0));
    }

    fn path(&self, p: &mut Path) {
        if let Some(b) = p.0.first_mut() {
            let mut at = *b as usize;
            self.block(&mut at);
            *b = u32::try_from(at).unwrap_or(u32::MAX);
        }
    }

    fn items(&self, items: &mut [Placed]) {
        for it in items {
            match it {
                Placed::Lines { story: StoryRef::Body, path, .. }
                | Placed::Image { story: StoryRef::Body, path, .. }
                | Placed::Graphic { story: StoryRef::Body, path, .. }
                | Placed::Object { story: StoryRef::Body, path, .. }
                | Placed::Cell { story: StoryRef::Body, table: path, .. } => self.path(path),
                Placed::Shape { object: Some(at), .. } if at.story == StoryRef::Body => self.path(&mut at.path),
                Placed::Clip { items, .. } => self.items(items),
                // Note, intestazioni e caselle hanno percorsi loro.
                Placed::Lines { .. }
                | Placed::Image { .. }
                | Placed::Graphic { .. }
                | Placed::Object { .. }
                | Placed::Cell { .. }
                | Placed::Shape { .. }
                | Placed::Fill { .. }
                | Placed::Rule { .. } => {}
            }
        }
    }

    /// Una pagina, intestazione e piè di pagina a parte: se i numeri cambiano si rifanno.
    pub(crate) fn page(&self, page: &mut Page) {
        if self.blocks != 0 {
            self.items(&mut page.items);
            self.block(&mut page.first_block);
            page.float_tables.iter_mut().for_each(|p| self.path(p));
        }
        self.number(&mut page.number);
    }

    pub(crate) fn index(&self, index: &mut PageIndex) {
        index.move_blocks(|b| {
            let mut at = *b as usize;
            self.block(&mut at);
            *b = u32::try_from(at).unwrap_or(u32::MAX);
        });
    }

    pub(crate) fn point(&self, point: &mut Point) {
        let page = |p: &mut usize| *p = p.saturating_add_signed(self.pages);
        page(&mut point.page);
        self.block(&mut point.block);
        self.block(&mut point.seen);
        self.page(super::Arc::make_mut(&mut point.partial));
        self.number(&mut point.fields.0);
        let pb = &mut point.pb;
        self.number(&mut pb.number);
        if let Some(joint) = &mut pb.joint {
            self.block(&mut joint.next);
            page(&mut joint.page);
        }
        if let Some(lines) = &mut pb.column_lines {
            self.block(&mut lines.first_block);
            page(&mut lines.page);
        }
        if let Some((at, ..)) = &mut pb.para_end {
            page(at);
        }
        if let Some(at) = &mut pb.col_break_page {
            page(at);
        }
    }
}

/// Se un paragrafo passa `para` o una tabella passa `table`, celle comprese.
pub(crate) fn any<'a>(
    blocks: impl IntoIterator<Item = &'a super::Arc<Block>>,
    para: &dyn Fn(&Paragraph) -> bool,
    table: &dyn Fn(&Table) -> bool,
) -> bool {
    let mut todo: Vec<&Block> = Vec::new();
    for b in blocks {
        todo.push(b);
        while let Some(b) = todo.pop() {
            match b {
                Block::Para(p) if para(p) => return true,
                Block::Para(_) => {}
                Block::Table(t) if table(t) => return true,
                Block::Table(t) => todo.extend(t.rows.iter().flat_map(|r| &r.cells).flat_map(|c| &c.blocks).map(|b| &**b)),
            }
        }
    }
    false
}

/// Il corpo con quello che si impagina insieme a lui: note, caselle e separatori delle note.
fn body_shows(doc: &Document, para: &dyn Fn(&Paragraph) -> bool) -> bool {
    let rules = [&doc.footnote_separators, &doc.endnote_separators].into_iter().flat_map(|s| {
        let NoteSeparators { separator, continuation_separator, continuation_notice } = s;
        [separator, continuation_separator, continuation_notice].into_iter().flatten().flatten()
    });
    let parts = doc.parts.values().filter(|p| !in_margin(p.kind)).flat_map(|p| &p.blocks);
    any(doc.body.iter().chain(rules).chain(parts), para, &|_| false)
}

/// Come [`any`], in intestazioni e piè di pagina.
fn in_margins(doc: &Document, para: &dyn Fn(&Paragraph) -> bool, table: &dyn Fn(&Table) -> bool) -> bool {
    any(doc.parts.values().filter(|p| in_margin(p.kind)).flat_map(|p| &p.blocks), para, table)
}

fn in_margin(kind: PartKind) -> bool {
    matches!(kind, PartKind::Header | PartKind::Footer)
}

/// Se il testo mostra quante pagine ci sono.
pub(crate) fn body_shows_totals(doc: &Document) -> bool {
    body_shows(doc, &has_total_fields)
}

/// Se intestazioni o piè di pagina mostrano quante pagine ci sono.
pub(crate) fn margins_show_totals(doc: &Document) -> bool {
    in_margins(doc, &has_total_fields, &|_| false)
}

/// Se intestazioni o piè di pagina mostrano il numero della pagina.
pub(crate) fn margins_show_numbers(doc: &Document) -> bool {
    in_margins(doc, &has_page_number_fields, &|_| false)
}

/// Se una pagina con un altro numero può essere diversa anche nel testo, e non solo in testa e al
/// piede: il testo mostra il numero, o qualcosa sta dalla parte interna o esterna del foglio. Coi
/// margini a specchio il testo si gira a pagina fatta ([`super::headers::mirror_even_pages`]), ma
/// dove va un oggetto mobile lo decide già il lato.
pub(crate) fn bound_to_numbers(doc: &Document) -> bool {
    let mirror = doc.settings.mirror_margins;
    let sheet = |p: &ParaProps| {
        p.mirror_indents == Some(true)
            || p.frame.as_ref().is_some_and(|f| mirror || [&f.x_align, &f.y_align].into_iter().flatten().any(|a| a == "inside" || a == "outside"))
    };
    let side =
        |p: &Paragraph| sheet(&p.props) || p.objects.iter().any(|o| o.frame().is_some_and(|(_, _, f)| sided(f) || mirror && placed_on_page(f)));
    let table = |t: &Table| t.props.float.is_some_and(|f| mirror || [f.h_align, f.v_align].into_iter().any(inner));
    sheet(&doc.styles.default_para)
        || doc.styles.styles.iter().any(|s| sheet(&s.para))
        || body_shows(doc, &has_page_number_fields)
        || any(doc.body.iter().chain(doc.parts.values().flat_map(|p| &p.blocks)), &side, &table)
        // Le tabelle libere evitano quelle di testa, e il testo quelle libere al piede.
        || in_margins(doc, &|_| false, &|_| true)
            && any(doc.body.iter().chain(doc.parts.values().flat_map(|p| &p.blocks)), &|_| false, &|t| t.props.float.is_some())
}

fn inner(a: Option<FloatAlign>) -> bool {
    matches!(a, Some(FloatAlign::Inside | FloatAlign::Outside))
}

fn sided(f: &super::Float) -> bool {
    let anchor = |a: Anchor| matches!(a, Anchor::InsideMargin | Anchor::OutsideMargin);
    let size = |r: Option<RelSize>| r.is_some_and(|r| matches!(r.from, SizeFrom::InsideMargin | SizeFrom::OutsideMargin));
    anchor(f.h_rel) || anchor(f.v_rel) || inner(f.h_align) || inner(f.v_align) || size(f.rel_w) || size(f.rel_h)
}

/// Se `f` è fuori dal testo, o prende la misura dalla pagina.
fn placed_on_page(f: &super::Float) -> bool {
    f.wrap != Wrap::Inline || f.rel_w.is_some() || f.rel_h.is_some()
}

/// Se una pagina che cambia lato cambia in testa e al piede, o si gira.
pub(crate) fn margins_know_sides(doc: &Document) -> bool {
    doc.settings.mirror_margins || doc.settings.even_odd_headers
}

/// Se una sezione dopo la `si` riparte da un suo numero o vuole un lato del foglio.
pub(crate) fn numbered_again(doc: &Document, si: usize) -> bool {
    doc.sections().iter().skip(si + 1).any(|(_, s)| s.page_num_start.is_some() || matches!(s.start, SectionStart::OddPage | SectionStart::EvenPage))
}

/// Se le sezioni dopo la `si` lasciano la stessa altezza a testa e piede anche con numeri di pagina
/// più alti di `pages`. `starts` è il numero che c'era cominciando ogni sezione ([`Ctx::fields`]).
pub(crate) fn same_tops(ctx: &mut Ctx, starts: &[u32], si: usize, pages: isize) -> bool {
    if !margins_show_numbers(ctx.doc) {
        return true;
    }
    let hf = super::Arc::clone(&ctx.hf);
    let shift = Shift { from: 0, blocks: 0, pages };
    let (counters, boxes, chains) = (std::mem::take(&mut ctx.counters), std::mem::take(&mut ctx.boxes), std::mem::take(&mut ctx.chains));
    let (fields, grid) = (ctx.fields.clone(), std::mem::take(&mut ctx.grid));
    let (equations, repeats) = (ctx.eq_count, ctx.header_repeats);
    let same = hf.sections.iter().enumerate().skip(si + 1).all(|(i, (_, sect))| {
        let Some(&was) = starts.get(i) else { return false };
        ctx.fields.section = u32::try_from(i).unwrap_or(u32::MAX).saturating_add(1);
        let mut tops = |number: u32| {
            ctx.fields.page = number;
            section_tops(ctx, &hf, (i, sect), sect.text_direction.is_turned())
        };
        let mut now = was;
        shift.number(&mut now);
        tops(was) == tops(now)
    });
    (ctx.counters, ctx.boxes, ctx.chains) = (counters, boxes, chains);
    (ctx.fields, ctx.grid) = (fields, grid);
    (ctx.eq_count, ctx.header_repeats) = (equations, repeats);
    same
}
