//! Dove stanno i richiami delle storie che si vedono: l'oggetto di una casella, il
//! segno di una nota.
//!
//! Dopo un comando si rileggono soltanto i blocchi che ha toccato. Il motore non
//! cambia un blocco che altri tengono, ne fa uno nuovo: qui si tengono quelli
//! dell'ultima lettura, e un blocco che è lo stesso in memoria ha gli stessi
//! richiami. Quali storie si vedono lo dice sempre il motore
//! (`Document::shown_stories`, che rilegge tutto il documento): glielo si chiede da
//! capo solo se è cambiato qualcosa da cui dipende, cioè gli oggetti o le sezioni
//! dei blocchi toccati, le parti, l'ultima sezione o le intestazioni pari e dispari.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::Arc;

use wordcraft_doc::para::InlineObject;
use wordcraft_doc::section::HeaderSet;
use wordcraft_doc::{
    Block, Blocks, Document, Paragraph, PartKind, StoryRef, TextBody, PARA_WALK_DEPTH,
};

/// Un richiamo in una storia.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Anchor {
    pub(crate) path: Vec<u32>,
    pub(crate) off: usize,
    /// La storia che mostra.
    pub(crate) part: u32,
}

/// Una storia com'era all'ultima lettura.
#[derive(Default)]
struct Story {
    blocks: Blocks,
    /// Nell'ordine del testo.
    anchors: Vec<Anchor>,
}

/// Il tratto di blocchi che un comando ha cambiato: `old` dopo `head` sono diventati
/// `new`, il resto è lo stesso.
struct Change {
    head: usize,
    old: usize,
    new: usize,
}

/// Quello da cui dipendono le storie che si vedono, oltre ai blocchi.
#[derive(PartialEq)]
struct Frame {
    parts: Vec<(u32, PartKind, TextBody)>,
    last: (HeaderSet, HeaderSet, bool),
    even_odd: bool,
}

/// Come tornare ai blocchi di prima dell'ultima lettura: al posto dei `new` blocchi
/// dopo `head`, quelli di `old`.
struct Undone {
    head: usize,
    old: Vec<Arc<Block>>,
    new: usize,
}

#[derive(Default)]
pub(crate) struct Anchors {
    frame: Option<Frame>,
    stories: BTreeMap<StoryRef, Story>,
    undone: BTreeMap<StoryRef, Undone>,
    /// I blocchi delle storie che dall'ultima lettura non si vedono più.
    hidden: BTreeMap<StoryRef, Blocks>,
    /// Quanti paragrafi sono stati riletti in tutto, per provare il costo.
    #[cfg(test)]
    read: usize,
}

impl Anchors {
    /// Porta le storie al documento di adesso. Dice se è cambiato un richiamo o una
    /// storia che si vede.
    pub(crate) fn update(&mut self, doc: &Document) -> bool {
        let frame = Frame::of(doc);
        let none = Blocks::new();
        let mut same = self.frame.as_ref() == Some(&frame);
        let mut changes = BTreeMap::new();
        for (story, was) in &self.stories {
            let now = doc.story(*story).unwrap_or(&none);
            if let Some(change) = changed(&was.blocks, now) {
                let old = &was.blocks[change.head..change.head + change.old];
                let new = &now[change.head..change.head + change.new];
                same = same && shows(old) == shows(new);
                changes.insert(*story, change);
            }
        }
        self.frame = Some(frame);
        self.undone.clear();
        self.hidden.clear();
        let mut moved = false;
        if !same {
            let shown: BTreeSet<StoryRef> = doc.shown_stories().into_iter().collect();
            moved = !self.stories.keys().eq(&shown);
            for (story, was) in std::mem::take(&mut self.stories) {
                if shown.contains(&story) {
                    self.stories.insert(story, was);
                } else {
                    self.hidden.insert(story, was.blocks);
                }
            }
            for story in shown {
                self.stories.entry(story).or_insert_with(|| {
                    let new = doc.story(story).map_or(0, Vec::len);
                    let (head, old) = (0, 0);
                    changes.insert(story, Change { head, old, new });
                    Story::default()
                });
            }
        }
        for (story, change) in changes {
            let Some(was) = self.stories.get_mut(&story) else {
                continue;
            };
            let now = doc.story(story).unwrap_or(&none);
            let Change { head, old, new } = change;
            let mut found = Vec::new();
            let mut paragraphs = 0;
            for (i, block) in now.iter().enumerate().skip(head).take(new) {
                each_para(block, &mut vec![i as u32], 0, &mut |path, para| {
                    paragraphs += 1;
                    anchors_of(para, path, &mut found);
                });
            }
            #[cfg(test)]
            {
                self.read += paragraphs;
            }
            let _ = paragraphs;
            let before = |end: usize| move |a: &Anchor| (a.path[0] as usize) < end;
            let from = was.anchors.partition_point(before(head));
            let to = was.anchors.partition_point(before(head + old));
            if new != old {
                for anchor in &mut was.anchors[to..] {
                    anchor.path[0] = (anchor.path[0] as usize + new - old) as u32;
                    moved = true;
                }
            }
            if was.anchors[from..to] != found[..] {
                was.anchors.splice(from..to, found);
                moved = true;
            }
            let fresh = now[head..head + new].iter().cloned();
            let old = was.blocks.splice(head..head + old, fresh).collect();
            self.undone.insert(story, Undone { head, old, new });
        }
        moved
    }

    /// Se un lettore vede la storia.
    pub(crate) fn shows(&self, story: StoryRef) -> bool {
        self.stories.contains_key(&story)
    }

    /// I richiami di ogni storia che si vede.
    pub(crate) fn all(&self) -> impl Iterator<Item = (StoryRef, &[Anchor])> {
        self.stories
            .iter()
            .map(|(story, s)| (*story, s.anchors.as_slice()))
    }

    /// I blocchi di `story`, che si vedeva, com'erano prima dell'ultima lettura.
    pub(crate) fn before(&self, story: StoryRef) -> Option<Blocks> {
        if let Some(blocks) = self.hidden.get(&story) {
            return Some(blocks.clone());
        }
        let mut blocks = self.stories.get(&story)?.blocks.clone();
        if let Some(Undone { head, old, new }) = self.undone.get(&story) {
            blocks.splice(*head..head + new, old.iter().cloned());
        }
        Some(blocks)
    }
}

impl Frame {
    fn of(doc: &Document) -> Self {
        let last = &doc.last_section;
        Self {
            parts: doc
                .parts
                .iter()
                .map(|(id, part)| (*id, part.kind, part.body))
                .collect(),
            last: (last.headers, last.footers, last.title_page),
            even_odd: doc.settings.even_odd_headers,
        }
    }
}

/// Dove due versioni di una storia non hanno gli stessi blocchi in memoria.
fn changed(old: &Blocks, new: &Blocks) -> Option<Change> {
    let same = |(a, b): &(&Arc<Block>, &Arc<Block>)| Arc::ptr_eq(a, b);
    let head = old.iter().zip(new).take_while(same).count();
    let room = old.len().min(new.len()) - head;
    let back = old.iter().rev().zip(new.iter().rev());
    let tail = back.take(room).take_while(same).count();
    let (old, new) = (old.len() - tail - head, new.len() - tail - head);
    (old > 0 || new > 0).then_some(Change { head, old, new })
}

/// Quello che nei blocchi decide quali storie si vedono.
fn shows(
    blocks: &[Arc<Block>],
) -> (
    Vec<&InlineObject>,
    Vec<&wordcraft_doc::section::SectionProps>,
) {
    let (mut objects, mut sections) = (Vec::new(), Vec::new());
    for block in blocks {
        each_para(block, &mut vec![0], 0, &mut |_, para| {
            objects.extend(&para.objects);
            sections.extend(para.section.as_deref());
        });
    }
    (objects, sections)
}

/// I paragrafi di un blocco nell'ordine del testo, celle comprese, col loro percorso.
fn each_para<'a>(
    block: &'a Block,
    path: &mut Vec<u32>,
    depth: usize,
    see: &mut dyn FnMut(&[u32], &'a Paragraph),
) {
    if depth > PARA_WALK_DEPTH {
        return;
    }
    let table = match block {
        Block::Para(para) => return see(path, para),
        Block::Table(table) => table,
    };
    for (r, row) in table.rows.iter().enumerate() {
        for (c, cell) in row.cells.iter().enumerate() {
            for (i, block) in cell.blocks.iter().enumerate() {
                path.extend([r as u32, c as u32, i as u32]);
                each_para(block, path, depth + 1, see);
                path.truncate(path.len() - 3);
            }
        }
    }
}

fn anchors_of(para: &Paragraph, path: &[u32], out: &mut Vec<Anchor>) {
    if para.objects.is_empty() {
        return;
    }
    for (off, object) in para.objects_with_offsets() {
        let parts = match object {
            InlineObject::NoteRef { id, .. } => vec![*id],
            object => object.text_boxes(),
        };
        out.extend(parts.into_iter().map(|part| Anchor {
            path: path.to_vec(),
            off,
            part,
        }));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use wordcraft_doc::Pos;
    use wordcraft_engine::{Selection, Session};

    /// Le storie e i richiami letti per strada sono quelli di una lettura da capo.
    fn check(kept: &Anchors, doc: &Document, step: &str) {
        let mut fresh = Anchors::default();
        fresh.update(doc);
        let all = |a: &Anchors| -> Vec<(StoryRef, Vec<Anchor>)> {
            a.all().map(|(s, a)| (s, a.to_vec())).collect()
        };
        assert_eq!(all(kept), all(&fresh), "{step}");
    }

    fn long(n: usize) -> Session {
        wordcraft_fonts::FontDb::init_test_fonts();
        let text: Vec<String> = (0..n).map(|i| format!("Paragrafo {i} del testo")).collect();
        Session::new(Document::from_text(&text.join("\n")))
    }

    fn go(s: &mut Session, block: usize, off: usize) {
        s.choose_text(Selection::caret(Pos::body(block, off)));
    }

    #[test]
    fn a_letter_rereads_its_paragraph_only() {
        for n in [100, 800] {
            let mut s = long(n);
            go(&mut s, 5, 3);
            s.run("references.footnote", &json!({})).unwrap();
            let mut kept = Anchors::default();
            kept.update(&s.doc);
            // Nel testo e nel paragrafo del richiamo: nessuno dei due mostra altre storie.
            for block in [n / 2, 5] {
                go(&mut s, block, 1);
                s.run("text.insert", &json!({"text": "x"})).unwrap();
                let read = kept.read;
                let moved = kept.update(&s.doc);
                assert_eq!(kept.read - read, 1, "{n}: {block}");
                assert_eq!(moved, block == 5, "{n}: {block}");
                check(&kept, &s.doc, "lettera");
            }
            go(&mut s, 1, 3);
            let was = s.doc.body.clone();
            s.run("text.newParagraph", &json!({})).unwrap();
            let read = kept.read;
            assert!(kept.update(&s.doc), "il richiamo scende di uno");
            assert!(kept.read - read <= 2, "{n}: Invio");
            assert_eq!(kept.before(StoryRef::Body), Some(was));
            check(&kept, &s.doc, "Invio");
        }
    }

    #[test]
    fn random_edits_read_as_from_scratch() {
        let mut seed = 0x5eed_u64;
        let mut roll = move |n: usize| {
            seed = seed
                .wrapping_mul(6_364_136_223_846_793_005)
                .wrapping_add(1_442_695_040_888_963_407);
            (seed >> 33) as usize % n.max(1)
        };
        let mut s = long(40);
        let mut kept = Anchors::default();
        let mut done = 0;
        for step in 0..400 {
            let paths: Vec<(StoryRef, wordcraft_doc::Path)> = s
                .doc
                .shown_stories()
                .into_iter()
                .flat_map(|st| s.doc.para_paths(st).into_iter().map(move |p| (st, p)))
                .collect();
            let (story, path) = paths[roll(paths.len())].clone();
            let len = s.doc.para(story, &path).map_or(0, |p| p.text.len());
            let mut off = roll(len + 1);
            while !s.doc.para(story, &path).unwrap().text.is_char_boundary(off) {
                off -= 1;
            }
            let at = Pos::new(story, path, off);
            let mut to = s.doc.end_of(story);
            to.path = at.path.clone();
            to.off = len;
            let sel = if roll(4) == 0 {
                Selection {
                    anchor: at,
                    focus: to,
                }
            } else {
                Selection::caret(at)
            };
            s.choose_text(sel);
            let (id, params) = [
                ("text.insert", json!({"text": "a"})),
                ("text.newParagraph", json!({})),
                ("text.backspace", json!({})),
                ("text.delete", json!({})),
                ("references.footnote", json!({})),
                ("references.endnote", json!({})),
                ("insert.textBox", json!({"text": "Casella"})),
                ("insert.table", json!({"rows": 2, "cols": 2})),
                ("insert.header", json!({})),
                ("insert.footer", json!({})),
                ("layout.break", json!({"kind": "nextPage"})),
                ("edit.undo", json!({})),
                ("edit.undo", json!({})),
                ("edit.redo", json!({})),
            ][roll(14)]
            .clone();
            let ran = s.run(id, &params);
            done += usize::from(ran.is_ok());
            kept.update(&s.doc);
            check(&kept, &s.doc, &format!("{step}: {id} {ran:?}"));
        }
        assert!(done > 200, "solo {done} comandi riusciti");
    }
}
