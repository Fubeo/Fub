//! Fub: whole cells chosen in one of several panes on the document, kept apart from the session.
//! The panes share one session, whose own cells (`Session::cell_range`) are forgotten as soon as
//! another pane's selection comes in. A pane keeps a [`KeptCells`] instead, and
//! [`Session::choose_kept`] chooses those cells again, wherever other panes' edits left them.
//!
//! Rows and columns alone can't say that the cells are still the same ones: a row moved, or
//! another table where this one was, looks just as valid. So each is known by its [`CellId`].

use std::collections::{BTreeMap, BTreeSet, HashMap};

use wordcraft_doc::props::VMerge;
use wordcraft_doc::{Blocks, CellId, Document, Path, Pos, StoryRef, Table};

use super::{CellRange, Selection, Session, Widened};

/// A cell in its table: the row, and its index in it.
type Place = (usize, usize);

/// Chosen cells, and what tells them from the others. It holds numbers, not the table.
#[derive(Clone, Debug)]
pub struct KeptCells {
    range: CellRange,
    sel: Selection,
    /// Where the selection was really extended from and to, if whole cells widened it.
    ends: Option<Selection>,
    document: u64,
    rev: u64,
    /// Each chosen cell, and where it was.
    cells: Vec<(CellId, Place)>,
}

/// A kept cell found in the document.
struct Found {
    table: Path,
    old: Place,
    new: Place,
    /// The cell over it shows in its place.
    covered: bool,
}

impl KeptCells {
    /// The cells.
    pub fn range(&self) -> &CellRange {
        &self.range
    }

    /// Whether these are the cells `s` has chosen now, ends included.
    pub fn is_chosen(&self, s: &Session) -> bool {
        s.cell_range() == Some(&self.range) && s.sel == self.sel && self.ends.as_ref().unwrap_or(&self.sel) == s.sel_ends()
    }

    /// Whether nothing happened to the document of `s` since the cells were kept.
    pub fn is_fresh(&self, s: &Session) -> bool {
        self.document == s.document_id && self.rev == s.rev
    }

    /// The kept cells that are still in the document, in its order.
    fn find(&self, doc: &Document) -> Vec<Found> {
        let olds: HashMap<u64, Place> = self.cells.iter().map(|(id, at)| (id.get(), *at)).collect();
        let mut found = Vec::new();
        if let Some(blocks) = doc.story(self.range.story) {
            each_table(blocks, &mut Vec::new(), &mut |table, t| {
                for (r, row) in t.rows.iter().enumerate() {
                    for (c, cell) in row.cells.iter().enumerate() {
                        if let Some(&old) = olds.get(&cell.id.get()) {
                            found.push(Found { table: Path(table.to_vec()), old, new: (r, c), covered: cell.props.vmerge == VMerge::Continue });
                        }
                    }
                }
            });
        }
        found
    }

    /// Where the cells are now, with each cell's new place, or `None` if some are gone (joined with
    /// others or split, too), or they are no longer a rectangle of one table.
    fn follow(&self, doc: &Document, found: &[Found]) -> Option<(CellRange, BTreeMap<Place, Place>)> {
        let table = &found.first()?.table;
        let moved: BTreeMap<Place, Place> = found.iter().map(|f| (f.old, f.new)).collect();
        // Each of them, once.
        if found.len() != self.cells.len() || moved.len() != self.cells.len() || found.iter().any(|f| f.table != *table) {
            return None;
        }
        let t = doc.table(self.range.story, table)?;
        let now: BTreeSet<Place> = moved.values().copied().collect();
        let rows = (now.first()?.0, now.last()?.0);
        let mut cols: Option<(usize, usize)> = None;
        for &(r, c) in &now {
            let from = t.grid_col(r, c);
            let to = from.saturating_add(t.rows.get(r)?.cells.get(c)?.span()).saturating_sub(1);
            cols = Some(cols.map_or((from, to), |(a, b)| (a.min(from), b.max(to))));
        }
        let range = CellRange { table: table.clone(), rows, cols: cols?, ..self.range.clone() };
        (range.cells(t).into_iter().collect::<BTreeSet<_>>() == now).then_some((range, moved))
    }

    /// The ends of the selection after its cells moved, if both were in them.
    fn follow_ends(&self, table: &Path, moved: &BTreeMap<Place, Place>) -> Option<Selection> {
        let end = |p: &Pos| {
            let rest = p.path.0.strip_prefix(self.range.table.0.as_slice())?;
            let (&[r, c], tail) = rest.split_first_chunk::<2>()?;
            let &to = moved.get(&(r as usize, c as usize))?;
            let mut path = cell_path(table, to)?;
            path.extend_from_slice(tail);
            Some(Pos { story: p.story, path: Path(path), off: p.off })
        };
        let ends = self.ends.as_ref()?;
        Some(Selection { anchor: end(&ends.anchor)?, focus: end(&ends.focus)? })
    }
}

impl Session {
    /// The whole cells chosen now, for the pane that chose them to keep (`None`: the selection
    /// isn't whole cells).
    pub fn keep_cells(&self) -> Option<KeptCells> {
        let range = self.cell_range()?.clone();
        let t = self.doc.table(range.story, &range.table)?;
        let cells = range.cells(t).into_iter().filter_map(|(r, c)| Some((t.rows.get(r)?.cells.get(c)?.id, (r, c)))).collect();
        let ends = (self.sel_ends() != &self.sel).then(|| self.sel_ends().clone());
        Some(KeptCells { range, sel: self.sel.clone(), ends, document: self.document_id, rev: self.rev, cells })
    }

    /// Choose again the cells a pane kept, where they are now. `false` if they can't be any more:
    /// the selection is then a caret, never the text between its ends, in the first of them that is
    /// left or else outside the table: not in a cell nobody chose.
    pub fn choose_kept(&mut self, kept: &KeptCells) -> bool {
        // Nothing happened since: the goal column and the waiting formatting stay too.
        let same = kept.is_fresh(self);
        if same && kept.is_chosen(self) {
            return true;
        }
        let found = if kept.document == self.document_id { kept.find(&self.doc) } else { Vec::new() };
        let place = if same {
            Some((kept.range.clone(), kept.ends.clone()))
        } else {
            kept.follow(&self.doc, &found).map(|(range, moved)| {
                let ends = kept.follow_ends(&range.table, &moved);
                (range, ends)
            })
        };
        if let Some((range, ends)) = place
            && crate::cmd::table::select_range(self, range.story, &range.table, range.rows, range.cols).is_ok()
        {
            self.widened = ends
                .map(|e| Widened { sel: self.sel.clone(), ends: Selection { anchor: self.doc.clamp(&e.anchor), focus: self.doc.clamp(&e.focus) } });
            return true;
        }
        let left = found.iter().find(|f| !f.covered).and_then(|f| {
            let mut path = cell_path(&f.table, f.new)?;
            path.push(0);
            Some(Pos { story: kept.range.story, path: Path(path), off: 0 })
        });
        match left {
            Some(at) => self.choose_text(Selection::caret(at)),
            None => self.choose_outside(&kept.sel.anchor),
        }
        false
    }

    /// A caret near `at`, where cells that aren't there any more were: in the first paragraph from
    /// there on that is in no table, or the last before it.
    pub fn choose_outside(&mut self, at: &Pos) {
        let from = at.path.0.first().map_or(0, |&i| i as usize);
        let near = self.doc.story(at.story).and_then(|blocks| {
            let free = |i: &usize| blocks.get(*i).is_some_and(|b| b.as_para().is_some());
            (from..blocks.len()).find(free).or_else(|| (0..from.min(blocks.len())).rev().find(free))
        });
        let at = match near.and_then(|i| u32::try_from(i).ok()) {
            Some(i) => Pos { story: at.story, path: Path(vec![i]), off: 0 },
            None => Pos { story: StoryRef::Body, path: Path(vec![0]), off: 0 },
        };
        self.choose_text(Selection::caret(at));
    }

    /// Run `read` on a selection it sets, then put back everything that goes with the current one:
    /// the cells, the waiting formatting, the goal column.
    pub fn reading<R>(&mut self, read: impl FnOnce(&mut Self) -> R) -> R {
        let sel = self.sel.clone();
        let (column, column_mode, widened) = (self.column.clone(), self.column_mode, self.widened.clone());
        let (goal_x, pending) = (self.goal_x, self.pending.clone());
        let answer = read(self);
        self.sel = sel;
        (self.column, self.column_mode, self.widened) = (column, column_mode, widened);
        (self.goal_x, self.pending) = (goal_x, pending);
        answer
    }

    /// Take a pane's selection that isn't whole cells: the cells another pane chose between the
    /// same two places aren't its own.
    pub fn choose_text(&mut self, sel: Selection) {
        self.sel = Selection { anchor: self.doc.clamp(&sel.anchor), focus: self.doc.clamp(&sel.focus) };
        if self.cell_range().is_some() {
            self.column = None;
            self.widened = None;
        }
    }
}

/// The path of cell (`r`, `c`) of `table`.
fn cell_path(table: &Path, (r, c): Place) -> Option<Vec<u32>> {
    let mut path = table.0.clone();
    path.extend([u32::try_from(r).ok()?, u32::try_from(c).ok()?]);
    Some(path)
}

/// Every table of `blocks` with its path, those in cells too.
fn each_table(blocks: &Blocks, path: &mut Vec<u32>, f: &mut impl FnMut(&[u32], &Table)) {
    for (i, b) in blocks.iter().enumerate() {
        let Some(t) = b.as_table() else { continue };
        path.push(i as u32);
        f(path, t);
        for (r, row) in t.rows.iter().enumerate() {
            for (c, cell) in row.cells.iter().enumerate() {
                path.extend([r as u32, c as u32]);
                each_table(&cell.blocks, path, f);
                path.truncate(path.len() - 2);
            }
        }
        path.pop();
    }
}
