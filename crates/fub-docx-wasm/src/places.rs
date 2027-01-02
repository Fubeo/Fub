//! Il posto di ogni riquadro nel testo, quando a scrivere è un altro.
//!
//! Il motore tiene una selezione sola, e un riquadro rimanda la sua come l'ha
//! avuta. Se intanto un altro ha scritto più su, quelle posizioni sono di prima:
//! la lettera finirebbe in un altro punto. Ogni selezione di testo data a un
//! riquadro ha perciò un nome (`"place"`), che il riquadro rimanda com'è insieme
//! agli estremi; a ogni comando i posti degli altri seguono il testo
//! ([`crate::carry`]). Le celle scelte hanno già il loro ([`crate::cells`]).
//!
//! Il nome vale solo con gli estremi con cui è stato dato: una selezione che la
//! finestra ha fatto da sé partendo da un'altra resta quella che dice.

use std::collections::{BTreeMap, VecDeque};
use std::sync::atomic::{AtomicU64, Ordering};

use wordcraft_doc::{Blocks, Pos, StoryRef};
use wordcraft_engine::{Selection, Session};

use crate::carry::carry;
use crate::stories::Stories;

/// Quanti posti si ricordano per riquadro, i più recenti: ne serve uno, più
/// quelli di una risposta ancora in viaggio.
const MAX_PANE: usize = 4;

/// Quanti per documento, contando i riquadri chiusi.
const MAX_KEPT: usize = 64;

/// L'ultimo nome dato: non si riusa nemmeno fra un documento e l'altro.
static LAST: AtomicU64 = AtomicU64::new(0);

struct Kept {
    id: u64,
    pane: String,
    /// Com'era nella risposta.
    given: Selection,
    /// Dov'è adesso.
    now: Selection,
    /// I nomi delle storie dei due estremi ([`Stories::name`]).
    stories: [Option<u64>; 2],
}

/// I posti di un documento, l'ultimo dato in fondo.
#[derive(Default)]
pub(crate) struct Places {
    document: Option<u64>,
    kept: VecDeque<Kept>,
    /// La versione del documento prima del comando in corso, e le storie dove
    /// stanno i posti degli altri riquadri.
    before: Option<(u64, BTreeMap<StoryRef, Blocks>)>,
}

impl Places {
    /// Dove sta adesso la selezione arrivata col nome `name`; `None` se è ancora
    /// lì, o se il nome non è il suo.
    pub(crate) fn moved(&self, name: &str, anchor: &Pos, focus: &Pos) -> Option<Selection> {
        let id = name.parse::<u64>().ok()?;
        let kept = self.kept.iter().find(|kept| kept.id == id)?;
        let given = (&kept.given.anchor, &kept.given.focus) == (anchor, focus);
        (given && kept.now != kept.given).then(|| kept.now.clone())
    }

    /// I posti sono del documento aperto in `s`: quelli di un altro non valgono.
    fn follow(&mut self, s: &Session) {
        if self.document != Some(s.document_id()) {
            self.document = Some(s.document_id());
            self.kept.clear();
        }
    }

    /// Prima di un comando di `pane`: il testo dove stanno i posti degli altri.
    /// Con un riquadro solo non c'è niente da tenere.
    pub(crate) fn before_command(&mut self, s: &Session, pane: Option<&str>) {
        self.before = None;
        self.follow(s);
        let mut stories = BTreeMap::new();
        for kept in self.kept.iter().filter(|kept| Some(&*kept.pane) != pane) {
            for story in [kept.now.anchor.story, kept.now.focus.story] {
                if stories.contains_key(&story) {
                    continue;
                }
                if let Some(blocks) = s.doc.story(story) {
                    stories.insert(story, blocks.clone());
                }
            }
        }
        if !stories.is_empty() {
            self.before = Some((s.rev(), stories));
        }
    }

    /// Dopo il comando: i posti degli altri dove il testo li ha portati.
    pub(crate) fn after_command(&mut self, s: &Session, stories: &mut Stories, pane: Option<&str>) {
        let Some((rev, before)) = self.before.take() else {
            return;
        };
        if rev == s.rev() {
            return;
        }
        if self.document != Some(s.document_id()) {
            self.kept.clear();
            return;
        }
        for kept in self
            .kept
            .iter_mut()
            .filter(|kept| Some(&*kept.pane) != pane)
        {
            let ends = [&mut kept.now.anchor, &mut kept.now.focus];
            for (pos, name) in ends.into_iter().zip(kept.stories) {
                // Un numero passato a un'altra storia non è più il suo testo.
                if stories.name(s, pos.story) != name {
                    continue;
                }
                if let (Some(old), Some(new)) = (before.get(&pos.story), s.doc.story(pos.story)) {
                    let (path, off) = carry(old, new, &pos.path.0, pos.off);
                    pos.path.0 = path;
                    pos.off = off;
                }
            }
        }
    }

    /// Il nome della selezione di testo `sel`, che si sta dando al riquadro
    /// `pane`: lo stesso, se è quella dell'ultima volta e le sue storie sono
    /// ancora quelle. Un nome può arrivare prima di ogni comando, quando un
    /// riquadro chiede il cursore di un documento appena aperto.
    pub(crate) fn name(
        &mut self,
        s: &Session,
        stories: &mut Stories,
        pane: &str,
        sel: &Selection,
    ) -> u64 {
        self.follow(s);
        let named = [&sel.anchor, &sel.focus].map(|pos| stories.name(s, pos.story));
        let mut mine = self.kept.iter().filter(|kept| kept.pane == pane);
        if let Some(last) = mine.next_back() {
            if last.given == *sel && last.now == *sel && last.stories == named {
                return last.id;
            }
        }
        if self.kept.iter().filter(|kept| kept.pane == pane).count() >= MAX_PANE {
            if let Some(oldest) = self.kept.iter().position(|kept| kept.pane == pane) {
                self.kept.remove(oldest);
            }
        }
        if self.kept.len() >= MAX_KEPT {
            self.kept.pop_front();
        }
        let id = LAST.fetch_add(1, Ordering::Relaxed) + 1;
        self.kept.push_back(Kept {
            id,
            pane: pane.to_owned(),
            given: sel.clone(),
            now: sel.clone(),
            stories: named,
        });
        id
    }
}
