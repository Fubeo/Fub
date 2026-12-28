//! Le celle scelte, riquadro per riquadro.
//!
//! Il motore ricorda un solo gruppo di celle scelte per documento, e lo
//! scorda appena arriva la selezione di un altro riquadro. Qui ogni gruppo ha
//! un nome, che la risposta mette nella selezione (`"cells"`) e che il
//! riquadro rimanda com'è, senza leggerlo. Al ritorno il motore ritrova le
//! celle dove sono adesso ([`KeptCells`]); se non è sicuro che siano quelle,
//! la selezione è un cursore, mai il testo fra i due angoli: Canc
//! svuoterebbe celle che nessuno ha scelto.

use std::collections::VecDeque;
use std::sync::atomic::{AtomicU64, Ordering};

use serde::Deserialize;
use serde_json::{json, Value};
use wordcraft_doc::{Pos, StoryRef};
use wordcraft_engine::{KeptCells, Selection, Session};

use crate::places::Places;

/// Quanti gruppi di celle si ricordano per riquadro, i più recenti: ne serve
/// uno, più quelli di una risposta ancora in viaggio. Chi sceglie trascinando
/// ne fa uno a ogni passo: scalza i suoi, non quelli di un riquadro fermo.
const MAX_PANE: usize = 4;

/// Quanti per documento, contando i riquadri chiusi. Uno costa poche decine di
/// byte per cella.
const MAX_KEPT: usize = 64;

/// Il nome dell'ultimo gruppo: non si riusa nemmeno fra un documento e
/// l'altro.
static LAST: AtomicU64 = AtomicU64::new(0);

/// La selezione di un riquadro: gli estremi e, se sono celle intere, il nome
/// che il ponte ha dato loro. Un nome che non c'è più vale come celle perse.
#[derive(Clone, Debug, Deserialize)]
pub(crate) struct PaneSelection {
    anchor: Pos,
    focus: Pos,
    #[serde(default)]
    cells: Option<String>,
    /// Il nome della storia del cursore, se non è il corpo ([`crate::stories`]).
    #[serde(default, rename = "storyName")]
    story_name: Option<String>,
    /// Il nome del suo posto nel testo ([`crate::places`]).
    #[serde(default)]
    place: Option<String>,
}

/// Un gruppo di celle col suo nome e il riquadro che le ha scelte.
struct Kept {
    id: u64,
    pane: Option<String>,
    cells: KeptCells,
}

/// I gruppi di celle di un documento, l'ultimo usato in fondo.
#[derive(Default)]
pub(crate) struct KeptBlocks {
    kept: VecDeque<Kept>,
    /// Il nome con cui è arrivata l'ultima selezione, se si è ritrovata.
    current: Option<u64>,
}

impl PaneSelection {
    /// Gli estremi dove il testo li ha portati, se non sono più quelli.
    pub(crate) fn moved(&self, places: &Places) -> Option<Selection> {
        if self.cells.is_some() {
            return None;
        }
        places.moved(self.place.as_deref()?, &self.anchor, &self.focus)
    }

    /// La selezione con gli estremi dove il testo li ha portati.
    pub(crate) fn now(&self, places: &Places) -> Self {
        let mut sel = self.clone();
        if let Some(now) = self.moved(places) {
            (sel.anchor, sel.focus) = (now.anchor, now.focus);
        }
        sel
    }

    /// La storia del cursore.
    pub(crate) fn story(&self) -> StoryRef {
        self.focus.story
    }

    /// Il nome di quella storia, se il ponte lo aveva dato: `0`, che non è di
    /// nessuna, se non è un nome.
    pub(crate) fn story_name(&self) -> Option<u64> {
        let name = self.story_name.as_ref()?;
        Some(name.parse().unwrap_or(0))
    }
}

impl KeptBlocks {
    /// Mette nella sessione la selezione di un riquadro. Falso se le sue
    /// celle non si ritrovano.
    pub(crate) fn select(&mut self, s: &mut Session, sel: &PaneSelection) -> bool {
        self.current = None;
        let Some(name) = &sel.cells else {
            s.choose_text(Selection {
                anchor: sel.anchor.clone(),
                focus: sel.focus.clone(),
            });
            return true;
        };
        let known = name.parse::<u64>().ok().and_then(|id| {
            let at = self.kept.iter().position(|kept| kept.id == id)?;
            self.kept.remove(at)
        });
        let Some(mut kept) = known else {
            s.choose_outside(&sel.anchor);
            return false;
        };
        let found = s.choose_kept(&kept.cells);
        if found {
            // Si riparte da come sono adesso: la prossima volta c'è meno da
            // ritrovare.
            if !kept.cells.is_fresh(s) {
                kept.cells = s.keep_cells().unwrap_or(kept.cells);
            }
            self.current = Some(kept.id);
        }
        self.kept.push_back(kept);
        found
    }

    /// La domanda che segue non porta la selezione di un riquadro.
    pub(crate) fn no_pane(&mut self) {
        self.current = None;
    }

    /// La selezione della sessione per il riquadro `pane`. Il nome resta lo
    /// stesso finché le celle sono quelle con cui la domanda è arrivata, e non
    /// è mai quello di un altro: due riquadri sulle stesse celle hanno due
    /// gruppi, e ciò che uno annulla o ordina non sposta la scelta dell'altro.
    pub(crate) fn answer(&mut self, s: &Session, pane: Option<&str>) -> Value {
        let mut answer = json!(s.sel);
        if s.cell_range().is_none() {
            return answer;
        }
        let current = self.current;
        let same = self
            .kept
            .iter_mut()
            .find(|kept| current == Some(kept.id) && kept.cells.is_chosen(s));
        let id = match same {
            Some(kept) => {
                if !kept.cells.is_fresh(s) {
                    if let Some(now) = s.keep_cells() {
                        kept.cells = now;
                    }
                }
                kept.id
            }
            None => {
                let Some(cells) = s.keep_cells() else {
                    return answer;
                };
                self.make_room(pane);
                let id = LAST.fetch_add(1, Ordering::Relaxed) + 1;
                self.kept.push_back(Kept {
                    id,
                    pane: pane.map(str::to_owned),
                    cells,
                });
                id
            }
        };
        answer["cells"] = json!(id.to_string());
        answer
    }

    /// Fa posto a un gruppo in più di `pane`: esce il suo più vecchio.
    fn make_room(&mut self, pane: Option<&str>) {
        let mine = |kept: &Kept| kept.pane.as_deref() == pane;
        if self.kept.iter().filter(|kept| mine(kept)).count() >= MAX_PANE {
            if let Some(oldest) = self.kept.iter().position(mine) {
                self.kept.remove(oldest);
            }
        }
        if self.kept.len() >= MAX_KEPT {
            self.kept.pop_front();
        }
    }
}
