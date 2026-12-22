//! Fub: whole cells chosen in one of several panes on the document, kept apart from the session.
//! The panes share one session, whose own cells (`Session::cell_range`) are forgotten as soon as
//! another pane's selection comes in. A pane keeps a [`KeptCells`] instead, and
//! [`Session::choose_kept`] chooses those cells again, wherever other panes' edits left them.
//!
//! Rows and columns alone can't say that the cells are still the same ones: a row moved, or
//! another table where this one was, looks just as valid. So the cells are known by their
//! paragraphs' `rev`, unique in the process, which a paragraph changes only when it is edited
//! and which moves with it.

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

use wordcraft_doc::props::VMerge;
use wordcraft_doc::{Block, Blocks, Document, Path, Pos, Table};

use super::{CellRange, Selection, Session, Widened};

/// The cell (row, index in it) a paragraph is in, and how much longer than the cell's path its
/// own is (more than one step in a table inside the cell).
type Place = ((usize, usize), usize);

/// Each row's cells: the grid column each starts at, one past its last, and its vertical merge.
type Shape = Vec<Vec<(usize, usize, VMerge)>>;

/// Chosen cells, and what tells them from the others of their table. It holds numbers, not the
/// table: some 40 to 80 bytes for each paragraph in it.
#[derive(Clone, Debug)]
pub struct KeptCells {
    range: CellRange,
    sel: Selection,
    /// Where the selection was really extended from and to, if whole cells widened it.
    ends: Option<Selection>,
    document: u64,
    rev: u64,
    shape: Shape,
    /// Where each paragraph of the table is. One whose `rev` another paragraph of the story has
    /// too (a copy) tells nothing, and isn't here.
    paras: HashMap<u64, Place>,
}

impl KeptCells {
    /// The cells.
    pub fn range(&self) -> &CellRange {
        &self.range
    }

    /// How many paragraphs it remembers: what it costs.
    pub fn weight(&self) -> usize {
        self.paras.len()
    }

    /// Whether these are the cells `s` has chosen now, ends included.
    pub fn is_chosen(&self, s: &Session) -> bool {
        s.cell_range() == Some(&self.range) && s.sel == self.sel && self.ends.as_ref().unwrap_or(&self.sel) == s.sel_ends()
    }

    /// Where the cells are now, with each cell's new place, or `None` if they can't be told for
    /// sure: some are gone, joined with others, or no longer a rectangle of one table.
    fn follow(&self, doc: &Document) -> Option<(CellRange, BTreeMap<(usize, usize), (usize, usize)>)> {
        let story = self.range.story;
        let mut table: Option<Path> = None;
        let mut seen = HashSet::new();
        let mut moved: BTreeMap<(usize, usize), (usize, usize)> = BTreeMap::new();
        let mut twice = false;
        each_para(doc.story(story)?, &mut Vec::new(), &mut |path, rev| {
            let Some(&(old, tail)) = self.paras.get(&rev) else { return };
            // The paragraph is somewhere it can't have been left in its cell, or copied.
            let Some((tp, new)) = place(path, tail) else {
                twice = true;
                return;
            };
            twice |= !seen.insert(rev) || *table.get_or_insert_with(|| tp.clone()) != tp || *moved.entry(old).or_insert(new) != new;
        });
        let table = table?;
        if twice {
            return None;
        }
        let t = doc.table(story, &table)?;
        // Cells typed into are known by their place, if nothing else in the table moved.
        let still = shape(t) == self.shape && moved.iter().all(|(old, new)| old == new);
        let mut range = CellRange { table, ..self.range.clone() };
        if still {
            for (r, row) in self.shape.iter().enumerate() {
                moved.extend((0..row.len()).map(|c| ((r, c), (r, c))));
            }
            return Some((range, moved));
        }
        let chosen = self.chosen();
        let now: BTreeSet<(usize, usize)> = chosen.iter().map(|old| moved.get(old).copied()).collect::<Option<_>>()?;
        // One cell each, and no cell nobody chose joined with them.
        if now.len() != chosen.len() || moved.iter().any(|(old, new)| now.contains(new) && !chosen.contains(old)) {
            return None;
        }
        let rows = (now.first()?.0, now.last()?.0);
        let mut cols: Option<(usize, usize)> = None;
        for &(r, c) in &now {
            let from = t.grid_col(r, c);
            let to = from.saturating_add(t.rows.get(r)?.cells.get(c)?.span()).saturating_sub(1);
            cols = Some(cols.map_or((from, to), |(a, b)| (a.min(from), b.max(to))));
        }
        (range.rows, range.cols) = (rows, cols?);
        (range.cells(t).into_iter().collect::<BTreeSet<_>>() == now).then_some((range, moved))
    }

    /// The chosen cells in the table as it was.
    fn chosen(&self) -> BTreeSet<(usize, usize)> {
        let ((r0, r1), (g0, g1)) = (self.range.rows, self.range.cols);
        let mut out = BTreeSet::new();
        for (r, row) in self.shape.iter().enumerate().take(r1.saturating_add(1)).skip(r0) {
            for (c, &(from, end, _)) in row.iter().enumerate() {
                if from <= g1 && end > g0 {
                    out.insert((r, c));
                }
            }
        }
        out
    }

    /// The ends of the selection after its cells moved, if both were in the table.
    fn follow_ends(&self, table: &Path, moved: &BTreeMap<(usize, usize), (usize, usize)>) -> Option<Selection> {
        let end = |p: &Pos| {
            let rest = p.path.0.strip_prefix(self.range.table.0.as_slice())?;
            let (&[r, c], tail) = rest.split_first_chunk::<2>()?;
            let &(r, c) = moved.get(&(r as usize, c as usize))?;
            let mut path = table.0.clone();
            path.extend([u32::try_from(r).ok()?, u32::try_from(c).ok()?]);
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
        let shape = shape(self.doc.table(range.story, &range.table)?);
        let depth = range.table.0.len();
        let mut times: HashMap<u64, u32> = HashMap::new();
        let mut paras = HashMap::new();
        each_para(self.doc.story(range.story)?, &mut Vec::new(), &mut |path, rev| {
            *times.entry(rev).or_default() += 1;
            if let Some(&[r, c, _, ..]) = path.strip_prefix(range.table.0.as_slice()) {
                paras.insert(rev, ((r as usize, c as usize), path.len() - depth - 2));
            }
        });
        paras.retain(|rev, _| times.get(rev) == Some(&1));
        let ends = (self.sel_ends() != &self.sel).then(|| self.sel_ends().clone());
        Some(KeptCells { range, sel: self.sel.clone(), ends, document: self.document_id, rev: self.rev, shape, paras })
    }

    /// Choose again the cells a pane kept, where they are now. `false` if they can't be told any
    /// more: the selection is then a caret where it started, never the text between its ends.
    pub fn choose_kept(&mut self, kept: &KeptCells) -> bool {
        // Nothing happened since: the goal column and the waiting formatting stay too.
        let same = kept.document == self.document_id && kept.rev == self.rev;
        if same && kept.is_chosen(self) {
            return true;
        }
        let found = if kept.document != self.document_id {
            None
        } else if same {
            Some((kept.range.clone(), kept.ends.clone()))
        } else {
            kept.follow(&self.doc).map(|(range, moved)| {
                let ends = kept.follow_ends(&range.table, &moved);
                (range, ends)
            })
        };
        if let Some((range, ends)) = found
            && crate::cmd::table::select_range(self, range.story, &range.table, range.rows, range.cols).is_ok()
        {
            self.widened = ends
                .map(|e| Widened { sel: self.sel.clone(), ends: Selection { anchor: self.doc.clamp(&e.anchor), focus: self.doc.clamp(&e.focus) } });
            return true;
        }
        self.choose_text(Selection::caret(kept.sel.anchor.clone()));
        false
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

/// The table and the cell that hold a paragraph `tail` steps inside its cell.
fn place(path: &[u32], tail: usize) -> Option<(Path, (usize, usize))> {
    let (cell, _) = path.split_at_checked(path.len().checked_sub(tail)?)?;
    let (table, &[r, c]) = cell.split_last_chunk::<2>()?;
    // A block path has one step for the block and three for each table around it.
    (table.len() % 3 == 1).then(|| (Path(table.to_vec()), (r as usize, c as usize)))
}

fn shape(t: &Table) -> Shape {
    let row = |r: &wordcraft_doc::Row| {
        let mut at = r.first_grid();
        r.cells
            .iter()
            .map(|c| {
                let from = at;
                at = at.saturating_add(c.span());
                (from, at, c.props.vmerge)
            })
            .collect()
    };
    t.rows.iter().map(row).collect()
}

/// Every paragraph of `blocks` with its path, tables descended.
fn each_para(blocks: &Blocks, path: &mut Vec<u32>, f: &mut impl FnMut(&[u32], u64)) {
    for (i, b) in blocks.iter().enumerate() {
        path.push(i as u32);
        match &**b {
            Block::Para(p) => f(path, p.rev),
            Block::Table(t) => {
                for (r, row) in t.rows.iter().enumerate() {
                    for (c, cell) in row.cells.iter().enumerate() {
                        path.extend([r as u32, c as u32]);
                        each_para(&cell.blocks, path, f);
                        path.truncate(path.len() - 2);
                    }
                }
            }
        }
        path.pop();
    }
}
