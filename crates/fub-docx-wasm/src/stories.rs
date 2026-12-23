//! La storia dove sta il cursore, quando non è il corpo: una casella, una nota,
//! un'intestazione. Un altro riquadro, un Annulla o un comando possono toglierla
//! mentre qualcuno ci scrive.
//!
//! La regola è una per tutte: una storia c'è se un lettore la vede
//! (`Document::shown_stories`). Restare fra le parti del documento non basta: il
//! motore vi lascia le note senza più richiamo. Di ogni casella e di ogni nota si
//! ricorda dove sta: quando non c'è più, il cursore va lì, e il comando che voleva
//! scriverci non parte ([`crate::api`]).
//!
//! **Il nome.** Il numero di una storia non basta a riconoscerla: tolta una
//! casella, il motore dà lo stesso numero alla prossima. Ogni storia ha perciò un
//! nome che non si riusa; la risposta lo mette nella selezione (`"storyName"`) e
//! il riquadro lo rimanda com'è. Annulla e Ripeti riportano le storie di quel
//! passo, e con loro i nomi di allora. Una selezione senza nome, che la finestra
//! ha fatto da sé con un posto appena chiesto, vale per il numero.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

use wordcraft_doc::{Blocks, Document, PartKind, Path, Pos, StoryRef};
use wordcraft_engine::layout::DocLayout;
use wordcraft_engine::Session;

use crate::anchors::Anchors;
use crate::carry::carry;

/// Quante storie una dentro l'altra si risalgono al più.
const MAX_NESTED: usize = 16;

/// Di quante storie tolte si ricorda al più il posto, le ultime nate.
const MAX_GONE: usize = 64;

/// L'ultimo nome dato: non si riusa nemmeno fra un documento e l'altro.
static LAST: AtomicU64 = AtomicU64::new(0);

/// I nomi delle parti di un documento, per numero.
type Names = BTreeMap<u32, u64>;

/// Dove sta l'oggetto di una casella, o il richiamo di una nota.
struct Place {
    /// Il numero della storia, finché c'era.
    part: u32,
    /// Il nome della storia che la contiene; `None` per il corpo.
    host: Option<u64>,
    pos: Pos,
}

/// Dove stanno le storie di un documento.
#[derive(Default)]
pub(crate) struct Stories {
    /// Il documento di cui si tengono i nomi.
    document: Option<u64>,
    names: Arc<Names>,
    /// I nomi a ogni passo dell'annullamento.
    steps: BTreeMap<u64, Arc<Names>>,
    /// Un riquadro ha scritto fuori dal corpo: da allora si tiene il conto dei posti.
    used: bool,
    /// La versione del documento che `anchors` e `places` descrivono.
    rev: Option<u64>,
    /// Le storie che un lettore vede, coi loro richiami.
    anchors: Anchors,
    /// I nomi con cui `places` è stato letto.
    placed: Option<Arc<Names>>,
    /// Per nome: di quelle che non ci sono più, dove sarebbero adesso.
    places: BTreeMap<u64, Place>,
    /// Le storie che contengono quei posti, prima del comando in corso.
    before: BTreeSet<StoryRef>,
}

impl Stories {
    /// Prima di un comando: dove stanno le storie adesso, se a qualcuno serve.
    pub(crate) fn before_command(&mut self, s: &Session) {
        self.names_of(s);
        self.before.clear();
        if !self.used {
            return;
        }
        self.read(s);
        for place in self.places.values() {
            let story = place.pos.story;
            if !self.before.contains(&story) && self.host_is_here(s, place) {
                self.before.insert(story);
            }
        }
    }

    /// Dopo un comando, prima di rispondere: i nomi delle storie nuove, e i posti
    /// di quelle tolte dove il testo li ha portati. `undone` se era Annulla o
    /// Ripeti.
    pub(crate) fn after_command(&mut self, s: &Session, undone: bool) {
        self.name_all(s, undone);
        let hosts = std::mem::take(&mut self.before);
        if !self.used || self.rev == Some(s.rev()) {
            return;
        }
        self.read(s);
        // I blocchi di prima, solo delle storie da cui manca qualcosa.
        let mut before: BTreeMap<StoryRef, Option<Blocks>> = BTreeMap::new();
        let mut gone = 0;
        let mut forget = Vec::new();
        for (name, place) in self.places.iter_mut().rev() {
            let part = StoryRef::Part(place.part);
            if self.names.get(&place.part) == Some(name) && self.anchors.shows(part) {
                continue;
            }
            gone += 1;
            if gone > MAX_GONE {
                forget.push(*name);
                continue;
            }
            let story = place.pos.story;
            // Un numero passato a un'altra storia non è più il suo testo.
            let same = match (story, place.host) {
                (StoryRef::Body, _) => true,
                (StoryRef::Part(id), host) => self.names.get(&id) == host.as_ref(),
            };
            if !same || !hosts.contains(&story) {
                continue;
            }
            let old = before
                .entry(story)
                .or_insert_with(|| self.anchors.before(story));
            if let (Some(old), Some(new)) = (old, s.doc.story(story)) {
                let (path, off) = carry(old, new, &place.pos.path.0, place.pos.off);
                place.pos.path.0 = path;
                place.pos.off = off;
            }
        }
        for name in forget {
            self.places.remove(&name);
        }
    }

    /// Il nome della storia, da mettere nella selezione; `None` per il corpo.
    pub(crate) fn name(&mut self, s: &Session, story: StoryRef) -> Option<u64> {
        let StoryRef::Part(id) = story else {
            return None;
        };
        self.names_of(s);
        self.names.get(&id).copied()
    }

    /// Dove va il cursore se `story` non c'è più, o se ora quel numero è di
    /// un'altra (`name`): dov'era il suo oggetto o il suo richiamo, o nel corpo
    /// della pagina `page` se era un'intestazione. `None` se c'è ancora.
    pub(crate) fn gone(
        &mut self,
        s: &Session,
        layout: &DocLayout,
        page: usize,
        story: StoryRef,
        name: Option<u64>,
    ) -> Option<Pos> {
        let StoryRef::Part(id) = story else {
            return None;
        };
        self.names_of(s);
        self.used = true;
        self.read(s);
        let now = self.names.get(&id).copied();
        if self.is_here(&s.doc, story) && (name.is_none() || name == now) {
            return None;
        }
        let last = || self.places.iter().rev().find(|(_, p)| p.part == id);
        let mut at = name.or(now).or_else(|| last().map(|(name, _)| *name));
        for _ in 0..MAX_NESTED {
            let Some(place) = at.and_then(|name| self.places.get(&name)) else {
                break;
            };
            if self.host_is_here(s, place) {
                return Some(place.pos.clone());
            }
            at = place.host;
        }
        let page = page.min(layout.pages.len().saturating_sub(1));
        let body = layout.pages.get(page).map(|p| p.body);
        body.and_then(|b| layout.hit(page, b.x, b.y, StoryRef::Body))
            .or_else(|| Some(s.doc.start_of(StoryRef::Body)))
    }

    /// Per una casella dell'intestazione o del piè di pagina, anche dentro un'altra
    /// casella: il suo posto lì.
    pub(crate) fn in_header(&mut self, s: &Session, story: StoryRef) -> Option<Pos> {
        let mut at = self.name(s, story);
        self.read(s);
        for _ in 0..MAX_NESTED {
            let place = self.places.get(&at?)?;
            if let StoryRef::Part(host) = place.pos.story {
                let kind = s.doc.parts.get(&host).map(|p| p.kind);
                if matches!(kind, Some(PartKind::Header | PartKind::Footer)) {
                    return Some(place.pos.clone());
                }
            }
            at = place.host;
        }
        None
    }

    fn is_here(&self, doc: &Document, story: StoryRef) -> bool {
        let StoryRef::Part(id) = story else {
            return true;
        };
        // Un commento si scrive nel suo pannello, non fra le storie della pagina.
        self.anchors.shows(story)
            || doc
                .parts
                .get(&id)
                .is_some_and(|part| part.kind == PartKind::Comment)
    }

    /// Se la storia che contiene quel posto c'è ancora, ed è ancora lei.
    fn host_is_here(&self, s: &Session, place: &Place) -> bool {
        match place.pos.story {
            StoryRef::Body => true,
            story @ StoryRef::Part(id) => {
                self.names.get(&id) == place.host.as_ref() && self.is_here(&s.doc, story)
            }
        }
    }

    /// I nomi del documento della sessione, da capo se è un altro.
    fn names_of(&mut self, s: &Session) {
        if self.document != Some(s.document_id()) {
            let used = self.used;
            *self = Self {
                document: Some(s.document_id()),
                used,
                ..Self::default()
            };
            self.name_all(s, false);
        }
    }

    /// Dà un nome alle parti nuove e scorda quello delle parti tolte.
    fn name_all(&mut self, s: &Session, undone: bool) {
        let mark = s.undo_mark();
        if undone {
            // Un comando che ha fatto più passi ha segnato solo l'ultimo.
            let below = self.steps.range(..=mark).next_back();
            let step = match below {
                Some((at, _)) if *at == mark => below,
                _ => self.steps.range(mark..).next().or(below),
            };
            if let Some((_, names)) = step {
                self.names = Arc::clone(names);
            }
        }
        if !self.names.keys().eq(s.doc.parts.keys()) {
            let named = |id: &u32| {
                let old = self.names.get(id).copied();
                (
                    *id,
                    old.unwrap_or_else(|| LAST.fetch_add(1, Ordering::Relaxed) + 1),
                )
            };
            self.names = Arc::new(s.doc.parts.keys().map(named).collect());
        }
        self.steps.insert(mark, Arc::clone(&self.names));
        // Solo i passi a cui si può ancora tornare.
        let oldest = mark.saturating_sub(s.undo_depth() as u64);
        let redo = s.can_redo();
        self.steps
            .retain(|step, _| *step >= oldest && (*step <= mark || redo));
    }

    fn read(&mut self, s: &Session) {
        if self.rev == Some(s.rev()) {
            return;
        }
        self.rev = Some(s.rev());
        let moved = self.anchors.update(&s.doc);
        let named = self.placed.as_ref();
        if !moved && named.is_some_and(|names| Arc::ptr_eq(names, &self.names)) {
            return;
        }
        self.placed = Some(Arc::clone(&self.names));
        for (story, anchors) in self.anchors.all() {
            let host = match story {
                StoryRef::Body => None,
                StoryRef::Part(id) => self.names.get(&id).copied(),
            };
            for anchor in anchors {
                // Una nota comincia col proprio segno, che non è il suo richiamo.
                if story == StoryRef::Part(anchor.part) {
                    continue;
                }
                let Some(name) = self.names.get(&anchor.part) else {
                    continue;
                };
                self.places.insert(
                    *name,
                    Place {
                        part: anchor.part,
                        host,
                        pos: Pos::new(story, Path(anchor.path.clone()), anchor.off),
                    },
                );
            }
        }
    }
}
