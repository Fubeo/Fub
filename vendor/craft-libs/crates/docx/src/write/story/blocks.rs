use craft_wordmodel::props::{Cnf, TableLook};
use craft_wordmodel::styles::PartSet;

use super::toc::written_toc_span;
use super::{Block, Blocks, CharProps, MAX_DEPTH, PartRels, Table, W, Writer, empty_change, tblpr, tcpr, trpr, twips};

/// Table style marks as they hold where they are written: in a cell or row of the parts `here`,
/// or outside any table (none).
pub(super) fn place_cnf(cnf: &mut Option<Cnf>, here: Option<u16>) {
    *cnf = cnf.zip(here).map(|(c, here)| c.at(here));
}

impl Writer<'_> {
    fn write_trailing_para(&mut self, w: &mut W, depth: usize) {
        // A header with no paragraph of its own before: the watermark goes in this one.
        if depth == 0
            && let Some(run) = self.pending_watermark.take()
        {
            w.raw("<w:p>");
            w.raw(&run);
            w.raw("</w:p>");
        } else {
            w.raw("<w:p/>");
        }
    }

    /// Write a block list. `top` = body level (sections allowed).
    pub fn blocks(&mut self, w: &mut W, bl: &Blocks, rels: &mut PartRels, top: bool, depth: usize) {
        if depth > MAX_DEPTH {
            w.raw("<w:p/>");
            return;
        }
        let plan = crate::write::sdt::plan(bl);
        let toc = if top { written_toc_span(bl) } else { None };
        // Whether the heading's TOC field was written and still needs its end.
        let mut toc_field_open = false;
        for (i, b) in bl.iter().enumerate() {
            for c in plan.opens.get(i).into_iter().flatten() {
                crate::write::sdt::open(w, c);
            }
            self.update_toc_before_block(i, toc, toc_field_open, w);
            match &**b {
                Block::Para(p) => {
                    self.inline_controls = plan.inline_in(i);
                    self.para(w, p, rels, top, depth);
                }
                Block::Table(t) => self.table(w, t, rels, depth),
            }
            self.update_toc_after_block(i, toc, &mut toc_field_open, w);
            for _ in 0..plan.closes.get(i).copied().unwrap_or(0) {
                crate::write::sdt::close(w);
            }
        }
        if depth == 0 {
            self.move_ranges(w, &[]);
        }
        if bl.last().is_none_or(|b| matches!(**b, Block::Table(_))) {
            self.write_trailing_para(w, depth);
        }
    }

    /// The moves (revision, destination?) in `props`.
    pub(super) fn moves_of(&self, props: &CharProps) -> Vec<(u32, bool)> {
        [(props.del, false), (props.ins, true)]
            .into_iter()
            .filter_map(|(r, to)| r.filter(|r| self.doc.move_name(Some(*r)).is_some()).map(|r| (r, to)))
            .collect()
    }

    /// Bring the open move ranges to `want` (ECMA-376 §17.13.5.22–27): end the ranges of moves
    /// that stop here, start those that begin. A range is written around each stretch of a
    /// move's text (and paragraph marks), with the move's name, author and date.
    pub(super) fn move_ranges(&mut self, w: &mut W, want: &[(u32, bool)]) {
        let mut k = 0;
        while k < self.open_moves.len() {
            match self.open_moves.get(k) {
                Some((rev, id, to)) if !want.contains(&(*rev, *to)) => {
                    w.empty(if *to { "w:moveToRangeEnd" } else { "w:moveFromRangeEnd" }, &[("w:id", id)]);
                    self.open_moves.remove(k);
                }
                _ => k += 1,
            }
        }
        for &(rev, to) in want {
            if self.open_moves.iter().any(|(r, _, t)| *r == rev && *t == to) {
                continue;
            }
            let name = self.doc.move_name(Some(rev)).unwrap_or("").to_string();
            let mut a = self.change_attrs(rev);
            let id = a.first().map(|(_, id)| id.clone()).unwrap_or_default();
            a.insert(1, ("w:name", name));
            let tag = if to { "w:moveToRangeStart" } else { "w:moveFromRangeStart" };
            empty_change(w, tag, &a);
            self.open_moves.push((rev, id, to));
        }
    }

    fn table(&mut self, w: &mut W, t: &Table, rels: &mut PartRels, depth: usize) {
        let rows: Vec<_> = t.rows.iter().filter(|r| !r.cells.is_empty()).collect();
        if rows.is_empty() {
            return;
        }
        w.open("w:tbl", &[]);
        let chg = t.props.fmt_change.as_ref().map(|c| self.change_attrs(c.rev));
        tblpr(w, &t.props, chg.as_ref());
        w.open("w:tblGrid", &[]);
        let cols = t.cols().clamp(1, 63);
        for g in 0..cols {
            let gw = t.grid.get(g).copied().unwrap_or(72.0);
            w.empty("w:gridCol", &[("w:w", &twips(gw.max(0.0)))]);
        }
        w.close("w:tblGrid");
        // Controls around rows and cells (repeating sections): opens and closes balanced
        // whatever editing left, the ones still open closed at the end.
        let mut open_rows = 0u32;
        let band = |st: Option<u32>| st.unwrap_or(1).max(1);
        let style = t.props.style.as_deref().and_then(|id| self.styles().table_style(id));
        let bands = style.map_or((1, 1), |s| (band(s.parts.band_size), band(s.parts.col_band_size)));
        let nrows = rows.len();
        for (ri, r) in rows.into_iter().enumerate() {
            let mut g = r.first_grid();
            for c in &r.controls.open {
                crate::write::sdt::open(w, c);
                open_rows += 1;
            }
            w.open("w:tr", &[]);
            let chg = r.props.fmt_change.as_ref().map(|c| self.change_attrs(c.rev));
            // A row's marks: the parts whole rows are in (any cell's; the columns' are not its).
            let row_parts = PartSet::of_cell(
                &TableLook { first_column: false, last_column: false, banded_columns: false, ..t.props.look },
                bands,
                (ri, nrows),
                (0, 1, cols),
            )
            .cnf();
            let mut rp = r.props.clone();
            place_cnf(&mut rp.cnf, Some(row_parts));
            if let Some(ch) = &mut rp.fmt_change {
                place_cnf(&mut ch.old.cnf, Some(row_parts));
            }
            trpr(w, &rp, chg.as_ref());
            let mut open_cells = 0u32;
            for c in &r.cells {
                for ctl in &c.controls.open {
                    crate::write::sdt::open(w, ctl);
                    open_cells += 1;
                }
                w.open("w:tc", &[]);
                let chg = c.props.fmt_change.as_ref().map(|c| self.change_attrs(c.rev));
                let span = c.span();
                let parts = PartSet::of_cell(&t.props.look, bands, (ri, nrows), (g, span, cols)).cnf();
                g = g.saturating_add(span);
                let mut cp = c.props.clone();
                place_cnf(&mut cp.cnf, Some(parts));
                if let Some(ch) = &mut cp.fmt_change {
                    place_cnf(&mut ch.old.cnf, Some(parts));
                }
                tcpr(w, &cp, chg.as_ref());
                let outer = self.cell_parts.replace(parts);
                self.blocks(w, &c.blocks, rels, false, depth + 1);
                self.cell_parts = outer;
                w.close("w:tc");
                let n = c.controls.close.min(open_cells);
                for _ in 0..n {
                    crate::write::sdt::close(w);
                }
                open_cells -= n;
            }
            for _ in 0..open_cells {
                crate::write::sdt::close(w);
            }
            w.close("w:tr");
            let n = r.controls.close.min(open_rows);
            for _ in 0..n {
                crate::write::sdt::close(w);
            }
            open_rows -= n;
        }
        for _ in 0..open_rows {
            crate::write::sdt::close(w);
        }
        w.close("w:tbl");
    }
}
