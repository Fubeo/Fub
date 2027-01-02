//! I documenti aperti, per handle: il livello sicuro del ponte.
//!
//! [`Docs`] tiene una sessione del motore per documento aperto, con la sua
//! cronologia di annulla (ADR 0255, punto 5): ogni riquadro manda la propria
//! selezione con il comando, il motore la prende e risponde con quella nuova.
//! Ogni funzione prende JSON UTF-8 (o i byte di un pacchetto) e risponde con
//! JSON UTF-8 (o con i byte del pacchetto, per [`Docs::package`]); un errore
//! è un [`Failure`], che si scrive `{"error": {"code", "message"}}`.
//!
//! Gli handle partono da 1, crescono e non si riusano: un handle chiuso
//! risponde `handle` per sempre. `0` non è mai un handle.
//!
//! **Pagine sporche.** La finestra chiede la lista di disegno delle pagine
//! che mostra; il ponte tiene le ultime [`MAX_KNOWN_PAGES`] che ha dato.
//! Dopo un comando che cambia l'impaginazione rifà soltanto quelle e dice
//! quali sono cambiate: le altre la finestra le chiede quando le mostra. Così
//! un tasto costa la lista di poche pagine, non di tutto il documento.

#![forbid(unsafe_code)]

use std::collections::{BTreeMap, VecDeque};
use std::sync::{Arc, Weak};

use serde::Deserialize;
use serde_json::{json, Value};
use wordcraft_doc::{Document, Pos, StoryRef};
use wordcraft_engine::cmd::table_mouse;
use wordcraft_engine::layout::DocLayout;
use wordcraft_engine::{CmdError, Selection, Session};
use wordcraft_geom::Rect;
use wordcraft_layout::display::{page_layers, page_layers_in, Band, DisplayOptions};

use crate::cells::{KeptBlocks, PaneSelection};
use crate::clicks;
use crate::commands;
use crate::display::page_json;
use crate::geometry;
use crate::objects;
use crate::places::Places;
use crate::stories::Stories;

/// Un handle: il numero di un documento aperto.
pub type Handle = u32;

/// Il limite d'ingresso di una chiamata: un pacchetto di al più 256 MiB, come
/// i documenti che l'host apre.
pub const MAX_INPUT_BYTES: usize = 256 * 1024 * 1024;

/// Quanti documenti stanno aperti insieme in un worker.
pub const MAX_DOCUMENTS: usize = 32;

/// Quante liste di pagina il ponte ricorda per documento (vedi sopra).
pub const MAX_KNOWN_PAGES: usize = 4;

/// Perché una chiamata non riesce. `code` è una parola stabile:
/// `request` (l'ingresso non si legge), `limit`, `handle`, `locked` (un
/// pacchetto cifrato: lo apre l'host), `unreadable` (il pacchetto non si
/// legge), `command` (un id fuori dall'elenco), `params`, `disabled`,
/// `failed` (il motore rifiuta il comando), `page` (una pagina che non c'è),
/// `cells` (le celle scelte non si ritrovano: vedi [`crate::cells`]).
#[derive(Clone, Debug, PartialEq)]
pub struct Failure {
    pub code: &'static str,
    pub message: String,
}

impl Failure {
    pub(crate) fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }

    fn handle(handle: Handle) -> Self {
        Self::new("handle", format!("no open document has handle {handle}"))
    }

    pub(crate) fn page(page: usize) -> Self {
        Self::new("page", format!("the document has no page {page}"))
    }

    /// `{"error": {"code", "message"}}`.
    pub fn to_json(&self) -> String {
        json!({ "error": { "code": self.code, "message": self.message } }).to_string()
    }
}

impl From<CmdError> for Failure {
    fn from(error: CmdError) -> Self {
        let code = match &error {
            CmdError::Unknown(_) => "command",
            CmdError::Params(_) => "params",
            CmdError::Disabled(_) => "disabled",
            CmdError::ClipboardEmpty | CmdError::Failed(_) => "failed",
        };
        Self::new(code, error.to_string())
    }
}

/// Le opzioni di [`Docs::open`]: l'ora e il fuso dell'host (il motore nel
/// browser non ha un orologio suo), la lingua di scrittura e il nome di chi
/// scrive, per le revisioni e i commenti.
#[derive(Default, Deserialize)]
#[serde(default, deny_unknown_fields)]
struct OpenOptions {
    now_ms: Option<f64>,
    offset_secs: Option<i64>,
    lang: Option<String>,
    author: Option<String>,
    initials: Option<String>,
}

/// La richiesta di [`Docs::command`]: l'id, i parametri del motore e la
/// selezione del riquadro che lo manda.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct CommandRequest {
    id: String,
    #[serde(default)]
    params: Value,
    #[serde(default)]
    sel: Option<PaneSelection>,
    /// Il riquadro che manda il comando: le celle che sceglie prendono il posto
    /// delle sue di prima, e i suoi tasti non si uniscono a quelli di un altro
    /// in un passo di annullamento.
    #[serde(default)]
    pane: Option<String>,
    /// Gli altri oggetti scelti nel riquadro insieme a quello della selezione.
    /// Valgono solo con `sel`: così il comando di un altro riquadro non tocca
    /// quelli di questo.
    #[serde(default)]
    also: Vec<Pos>,
    /// Il comando fa parte del passo di annullamento di quello prima, per
    /// togliere o spostare più oggetti con un solo Annulla.
    #[serde(default)]
    join: bool,
    /// La pagina su cui il riquadro sta scrivendo un'intestazione o un piè di
    /// pagina: la stessa storia sta su molte pagine, il cursore su questa.
    #[serde(default)]
    page: Option<usize>,
    /// Il cursore resta dov'era: il comando cambia una parte del documento
    /// (l'intestazione dal vassoio) senza portarci chi scrive.
    #[serde(default)]
    stay: bool,
}

/// La richiesta di [`Docs::state`]: la selezione del riquadro che chiede
/// e le voci da provare.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct StateRequest {
    #[serde(default)]
    sel: Option<PaneSelection>,
    #[serde(default)]
    ids: Vec<String>,
}

/// La richiesta di [`Docs::selected_text`].
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SelectedTextRequest {
    sel: PaneSelection,
}

/// La richiesta di [`Docs::count_words`]: senza `sel`, tutto il documento.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct CountWordsRequest {
    #[serde(default)]
    sel: Option<PaneSelection>,
}

/// La domanda del cursore: la selezione del riquadro che la fa, se c'è.
#[derive(Deserialize, Default)]
struct CaretRequest {
    #[serde(default)]
    sel: Option<PaneSelection>,
    /// Il riquadro che chiede: la risposta dà un nome al suo posto.
    #[serde(default)]
    pane: Option<String>,
    /// Come in [`CommandRequest`].
    #[serde(default)]
    page: Option<usize>,
}

/// Da che cosa viene una lista di pagina: con la stessa impaginazione e la stessa
/// vista la lista è la stessa. L'impaginazione è nuova a ogni cambio del
/// documento; tenerla debole la lascia andare, ma il suo posto in memoria non passa
/// a un'altra.
struct Drawn {
    layout: Weak<DocLayout>,
    markup: bool,
    hide_ink: bool,
}

impl PartialEq for Drawn {
    fn eq(&self, other: &Self) -> bool {
        self.layout.ptr_eq(&other.layout)
            && (self.markup, self.hide_ink) == (other.markup, other.hide_ink)
    }
}

/// Una lista di pagina data.
struct KnownPage {
    page: usize,
    /// La fascia di cui è la lista, o la pagina intera.
    band: Option<Band>,
    list: String,
    from: Drawn,
    /// Se la finestra ha chiesto proprio questa lista. Una rifatta da un comando
    /// aspetta di essere chiesta: al comando dopo, se nessuno l'ha voluta (un
    /// altro tasto era già in fila, la fascia non si vede più), non si rifà.
    taken: bool,
}

/// Un documento aperto.
pub(crate) struct Doc {
    pub(crate) session: Session,
    /// Quante volte un comando ha cambiato il documento: la revisione locale
    /// che il worker confronta con la sua.
    pub(crate) revision: u64,
    /// Le ultime liste di pagina date, la più recente in fondo.
    known: VecDeque<KnownPage>,
    /// Quante liste di pagina sono state fatte, per provare il costo.
    #[cfg(test)]
    pub(crate) drawn_lists: usize,
    /// Dove stanno le revisioni, con la revisione locale a cui
    /// sono state lette: si rileggono solo dopo un cambio.
    changes: Option<(u64, Vec<(Pos, Pos)>)>,
    /// Se c'è dell'inchiostro, con la revisione locale a cui è stato contato.
    ink: Option<(u64, bool)>,
    /// L'inchiostro nascosto delle pagine ricordate: «Nascondi inchiostro» non
    /// rifà l'impaginazione, ma le liste di pagina vanno rifatte.
    ink_hidden: bool,
    /// Le celle che i riquadri hanno scelto.
    cells: KeptBlocks,
    /// Dove stanno le caselle, le note e le intestazioni in cui si scrive.
    pub(crate) stories: Stories,
    /// Dove sta ogni riquadro nel testo.
    pub(crate) places: Places,
    /// Il riquadro dell'ultimo tasto, e dove ha lasciato il cursore.
    typed: Option<(Option<String>, Selection)>,
}

impl Doc {
    fn page_list(
        &mut self,
        layout: &DocLayout,
        page: usize,
        band: Option<Band>,
    ) -> Result<String, Failure> {
        #[cfg(test)]
        {
            self.drawn_lists += 1;
        }
        let pg = layout.pages.get(page).ok_or_else(|| Failure::page(page))?;
        // Come l'impaginazione: senza i segni di revisione se la vista non li mostra.
        let options = DisplayOptions {
            markup: self.session.view.show_markup,
            hide_ink: self.session.view.hide_ink,
            ..DisplayOptions::default()
        };
        let [(_, header), (_, body)] = match band {
            Some(band) => page_layers_in(&self.session.doc, pg, band, &options),
            None => page_layers(&self.session.doc, pg, &options),
        };
        Ok(page_json(pg.w, pg.h, band, &header, &body))
    }

    fn drawn(&self, layout: &Arc<DocLayout>) -> Drawn {
        Drawn {
            layout: Arc::downgrade(layout),
            markup: self.session.view.show_markup,
            hide_ink: self.session.view.hide_ink,
        }
    }

    fn remember(&mut self, page: usize, band: Option<Band>, list: String, from: Drawn) {
        self.known
            .retain(|known| (known.page, known.band) != (page, band));
        if self.known.len() == MAX_KNOWN_PAGES {
            self.known.pop_front();
        }
        self.known.push_back(KnownPage {
            page,
            band,
            list,
            from,
            taken: true,
        });
    }

    /// Rifà le pagine ricordate e dà quelle cambiate; dimentica quelle che non
    /// ci sono più, e quelle già cambiate che nessuno ha richiesto.
    fn refresh(&mut self, layout: &Arc<DocLayout>) -> Vec<usize> {
        let mut dirty = Vec::new();
        for known in std::mem::take(&mut self.known) {
            let (page, band) = (known.page, known.band);
            if !known.taken {
                dirty.push(page);
                continue;
            }
            if let Ok(list) = self.page_list(layout, page, band) {
                let same = list == known.list;
                if !same {
                    dirty.push(page);
                }
                let from = self.drawn(layout);
                self.known.push_back(KnownPage {
                    page,
                    band,
                    list,
                    from,
                    taken: same,
                });
            }
        }
        dirty.sort_unstable();
        dirty.dedup();
        dirty
    }

    /// Le liste ricordate, quelle che `dirty` conosce: `[pagina]`, o `[pagina, da, a]`
    /// per una fascia. Di ogni altra lista la finestra non sa se è cambiata.
    fn checked(&self) -> Vec<Value> {
        self.known
            .iter()
            .map(|known| match known.band {
                Some(band) => json!([known.page, band.top, band.bottom]),
                None => json!([known.page]),
            })
            .collect()
    }

    fn caret(&mut self, layout: &DocLayout) -> Value {
        match layout.caret_on(&self.session.sel.focus, self.session.page_hint) {
            Some(c) => {
                let bar = Rect::new(c.x, c.top, c.width, c.height);
                let r = clicks::turned(layout, c.page, bar, self.session.sel.focus.story);
                json!({"page": c.page, "x": r.x, "top": r.y, "height": r.h, "width": r.w})
            }
            None => Value::Null,
        }
    }

    /// Prende la selezione di un riquadro, stretta al documento: una che
    /// esce dal testo (un riquadro rimasto indietro) non fa panico. Un errore se
    /// la casella, la nota o l'intestazione dove il riquadro scriveva non c'è più
    /// (`story`: il cursore è dov'era lei, vedi [`crate::stories`]), o se le celle
    /// che aveva scelto non si ritrovano (`cells`): la selezione è allora un
    /// cursore. Ogni domanda che porta una selezione passa da qui: tutte vedono lo
    /// stesso posto. Una lettura risponde da lì; un comando che cambia il
    /// documento non parte.
    pub(crate) fn select(&mut self, sel: &PaneSelection) -> Result<(), Failure> {
        let sel = &sel.now(&self.places);
        let story = sel.story();
        if story != StoryRef::Body {
            let layout = self.session.layout();
            let hint = self.session.page_hint;
            let name = sel.story_name();
            let near = self.stories.gone(&self.session, &layout, hint, story, name);
            if let Some(near) = near {
                self.cells.no_pane();
                self.session.choose_text(Selection::caret(near));
                return Err(Failure::new("story", "the text of the caret is gone"));
            }
        }
        if self.cells.select(&mut self.session, sel) {
            return Ok(());
        }
        Err(Failure::new("cells", "the chosen cells have changed"))
    }

    /// La selezione del documento come la tiene il riquadro `pane`.
    fn selection(&mut self, pane: Option<&str>) -> Value {
        let mut answer = self.cells.answer(&self.session, pane);
        let story = self.session.sel.focus.story;
        if let Some(name) = self.stories.name(&self.session, story) {
            answer["storyName"] = json!(name.to_string());
        }
        if let (Some(pane), None) = (pane, answer.get("cells")) {
            let sel = &self.session.sel;
            let name = self
                .places
                .name(&self.session, &mut self.stories, pane, sel);
            answer["place"] = json!(name.to_string());
        }
        answer
    }

    /// I rettangoli che la selezione del documento colora, in punti:
    /// `[[pagina, x, y, w, h], …]`, vuoti se la selezione è un cursore. Al più
    /// [`MAX_RECTS`]: una selezione di tutto un documento lungo non porta
    /// migliaia di righe a ogni tasto, e chi la disegna mostra solo le pagine
    /// vicine allo schermo.
    fn rects(&self, layout: &DocLayout, caret: &Value) -> Value {
        let sel = &self.session.sel;
        let cells = self.session.cell_range();
        if sel.anchor == sel.focus && cells.is_none() {
            return json!([]);
        }
        let hint = caret
            .get("page")
            .and_then(Value::as_u64)
            .and_then(|p| usize::try_from(p).ok())
            .unwrap_or(0);
        let doc = &self.session.doc;
        let rects = match cells {
            // Solo le celle scelte, non le righe intere che stanno in mezzo.
            Some(range) => table_mouse::cell_rects(layout, doc, range),
            None => table_mouse::selection_rects(layout, doc, &sel.anchor, &sel.focus, hint),
        };
        rects
            .into_iter()
            .take(MAX_RECTS)
            .map(|(page, r)| {
                let r = clicks::turned(layout, page, r, sel.focus.story);
                json!([page, r.x, r.y, r.w, r.h])
            })
            .collect()
    }

    /// La risposta di un comando riuscito, con le pagine ricordate rifatte se
    /// l'impaginazione non è più quella di `before`.
    pub(crate) fn outcome(
        &mut self,
        before: &Arc<DocLayout>,
        result: Value,
        pane: Option<&str>,
        from: Option<Selection>,
    ) -> String {
        let after = self.session.layout();
        let ink_hidden = std::mem::replace(&mut self.ink_hidden, self.session.view.hide_ink);
        let same = Arc::ptr_eq(before, &after) && ink_hidden == self.ink_hidden;
        let dirty = if same {
            Vec::new()
        } else {
            self.refresh(&after)
        };
        let caret = self.caret(&after);
        let rects = self.rects(&after, &caret);
        let mut answer = json!({
            "result": result,
            "pages": after.pages.len(),
            "dirty": dirty,
            "sel": self.selection(pane),
            "caret": caret,
            "rects": rects,
            "revision": self.revision.to_string(),
            "geometry": geometry::stamp(&self.session.doc, &after),
        });
        // Senza, non è cambiata nessuna pagina.
        if !same {
            answer["checked"] = json!(self.checked());
        }
        if let Some(from) = from {
            answer["from"] = json!(from);
        }
        if !self.session.also_selected.is_empty() {
            answer["also"] = json!(self.session.also_selected);
        }
        answer.to_string()
    }
}

/// Quanti rettangoli della selezione arrivano al più alla finestra.
pub const MAX_RECTS: usize = 4096;

/// Quanti altri oggetti un comando prende al più con quello della selezione.
pub const MAX_ALSO: usize = 1000;

/// I documenti aperti in un modulo.
#[derive(Default)]
pub struct Docs {
    docs: BTreeMap<Handle, Doc>,
    next: Handle,
}

pub(crate) fn request<'a, T: Deserialize<'a>>(bytes: &'a [u8]) -> Result<T, Failure> {
    serde_json::from_slice(bytes).map_err(|e| Failure::new("request", e.to_string()))
}

impl Docs {
    pub fn new() -> Self {
        Self {
            docs: BTreeMap::new(),
            next: 1,
        }
    }

    pub(crate) fn doc(&mut self, handle: Handle) -> Result<&mut Doc, Failure> {
        self.docs
            .get_mut(&handle)
            .ok_or_else(|| Failure::handle(handle))
    }

    /// Aggiunge un carattere (i byte di un TTF, OTF o di una collezione):
    /// `{"faces"}`, quante facce ha aggiunto. Vale per tutti i documenti.
    pub fn add_font(&mut self, bytes: &[u8]) -> Result<String, Failure> {
        if bytes.is_empty() {
            return Err(Failure::new("request", "empty font"));
        }
        let faces = wordcraft_fonts::FontDb::global().add_font(bytes.to_vec());
        Ok(json!({ "faces": faces }).to_string())
    }

    /// Apre un pacchetto `.docx` e lo impagina: `(handle, {"pages"})`.
    /// `options` è JSON ([`OpenOptions`]) o vuoto.
    pub fn open(&mut self, package: &[u8], options: &[u8]) -> Result<(Handle, String), Failure> {
        let options: OpenOptions = if options.is_empty() {
            OpenOptions::default()
        } else {
            request(options)?
        };
        if self.docs.len() >= MAX_DOCUMENTS {
            return Err(Failure::new(
                "limit",
                format!("at most {MAX_DOCUMENTS} documents are open together"),
            ));
        }
        if package.is_empty() {
            return Err(Failure::new("unreadable", "empty package"));
        }
        if wordcraft_docx::is_encrypted(package) {
            return Err(Failure::new("locked", "the package is encrypted"));
        }
        if let Some(now) = options.now_ms {
            wordcraft_engine::set_host_clock(now, options.offset_secs.unwrap_or(0));
        }
        let doc = wordcraft_engine::io::open_bytes("documento.docx", package)
            .map_err(|e| Failure::new("unreadable", e))?;
        let mut session = Session::new(doc);
        // Il correttore del motore resta spento: le parole le segna quello di
        // Fub, nella finestra (`crate::proof`), con le lingue, le impostazioni
        // e il dizionario personale delle note.
        session.prefs.check_spelling = false;
        session.view.proofing = false;
        if let Some(author) = options.author {
            session.author = author;
        }
        if let Some(initials) = options.initials {
            session.initials = initials;
        }
        if let Some(lang) = options.lang.as_deref() {
            session.set_editing_language(Some(lang));
        }
        let pages = session.layout().pages.len();
        let handle = self.next;
        self.next = self
            .next
            .checked_add(1)
            .ok_or_else(|| Failure::new("limit", "no handles left"))?;
        self.docs.insert(
            handle,
            Doc {
                session,
                revision: 0,
                known: VecDeque::new(),
                #[cfg(test)]
                drawn_lists: 0,
                changes: None,
                ink: None,
                ink_hidden: false,
                cells: KeptBlocks::default(),
                stories: Stories::default(),
                places: Places::default(),
                typed: None,
            },
        );
        Ok((
            handle,
            json!({ "handle": handle, "pages": pages }).to_string(),
        ))
    }

    /// Esegue un comando: `{"result", "pages", "dirty", "sel", "caret",
    /// "rects", "revision"}`; `rects` sono i rettangoli della selezione
    /// (`[[pagina, x, y, w, h], …]` in punti). Se un altro riquadro aveva spostato il posto di chi lo
    /// manda c'è `"from"`, da dove è partito. Se restano scelti altri oggetti c'è anche `"also"`, le loro
    /// posizioni. Un comando che non riesce lascia il documento com'era.
    /// `review.comments` porta in più dove sta ogni commento e il testo che copre ([`crate::comments`]),
    /// `review.changes` le revisioni fuori dal corpo ([`crate::changes`]);
    /// `view.webLayout` prende la larghezza della colonna ([`crate::view`]).
    pub fn command(&mut self, handle: Handle, request_bytes: &[u8]) -> Result<String, Failure> {
        let req: CommandRequest = request(request_bytes)?;
        if !commands::allowed(&req.id) {
            return Err(Failure::new(
                "command",
                format!("`{}` is not a command of the bridge", req.id),
            ));
        }
        let doc = self.doc(handle)?;
        let from = req.sel.as_ref().and_then(|sel| sel.moved(&doc.places));
        if let Some(sel) = req.sel {
            let spec = doc.session.registry.get(&req.id);
            if spec.is_some_and(|spec| spec.mutates) {
                doc.select(&sel)?;
            } else {
                let _ = doc.select(&sel);
            }
            // I tasti di fila sono un passo solo di Annulla, ma da un altro
            // riquadro o da un altro punto (un risultato di Trova) ne comincia
            // uno: qui la selezione arriva senza un comando che la sposti.
            let goes_on = doc
                .typed
                .as_ref()
                .is_some_and(|(pane, sel)| *pane == req.pane && *sel == doc.session.sel);
            if req.id == "text.insert" && !goes_on {
                doc.session.close_typing();
            }
            let d = &doc.session.doc;
            let also = req.also.into_iter().take(MAX_ALSO);
            doc.session.also_selected = also.filter(|pos| objects::is_drawing_at(d, pos)).collect();
        } else {
            doc.cells.no_pane();
        }
        if let Some(page) = req.page {
            doc.session.set_page_hint(page);
        }
        if req.join {
            doc.session.join_next_undo();
        }
        let params = if req.params.is_null() {
            json!({})
        } else {
            req.params
        };
        doc.stories.before_command(&doc.session);
        doc.places.before_command(&doc.session, req.pane.as_deref());
        if req.id == "insert.closeHeader" {
            // Il motore torna dov'era il cursore solo dalla fascia: da una casella
            // dell'intestazione ci si passa.
            let story = doc.session.sel.focus.story;
            if let Some(place) = doc.stories.in_header(&doc.session, story) {
                doc.session.choose_text(Selection::caret(place));
            }
        }
        let before = doc.session.layout();
        let depth = doc.session.undo_depth();
        let kept = req
            .stay
            .then(|| (doc.session.sel.clone(), doc.session.keep_cells()));
        // Il passo verso una revisione fuori dal corpo, che il motore non vede.
        let step = match req.id.as_str() {
            "review.nextChange" => crate::changes::step(&mut doc.session, true),
            "review.previousChange" => crate::changes::step(&mut doc.session, false),
            _ => None,
        };
        // La vista Web porta la larghezza della colonna (`crate::view`).
        let mut result = if req.id == "view.webLayout" {
            crate::view::web_layout(&mut doc.session, &params)?
        } else {
            objects::run_on_chosen(&mut doc.session, &req.id, &params, req.join)?
        };
        if let Some(sel) = step {
            doc.session.choose_text(sel);
        }
        let undone = matches!(req.id.as_str(), "edit.undo" | "edit.redo");
        doc.stories.after_command(&doc.session, undone);
        doc.places
            .after_command(&doc.session, &mut doc.stories, req.pane.as_deref());
        if req.id == "text.insert" {
            doc.typed = Some((req.pane.clone(), doc.session.sel.clone()));
        }
        match kept {
            Some((_, Some(cells))) => {
                doc.session.choose_kept(&cells);
            }
            Some((sel, None)) => doc.session.choose_text(sel),
            None => {}
        }
        if req.id == "review.comments" {
            let layout = doc.session.layout();
            crate::comments::place(&doc.session.doc, &layout, &mut result);
        }
        if let ("review.changes", Value::Array(list)) = (req.id.as_str(), &mut result) {
            list.extend(crate::changes::outside(&mut doc.session));
        }
        if req.id == "styles.list" {
            crate::styles::describe(&doc.session.doc.styles, &mut result);
        }
        // Annulla e Ripeti sono comandi «puri» per il motore (non aprono un
        // passo di annullamento) ma cambiano il documento: si riconoscono
        // dalla profondità dell'annullamento, che spostano. Annulla senza
        // niente da annullare non la sposta, e la revisione resta.
        let mutates = doc
            .session
            .registry
            .get(&req.id)
            .is_some_and(|spec| spec.mutates);
        if mutates || doc.session.undo_depth() != depth {
            doc.revision += 1;
        }
        Ok(doc.outcome(&before, result, req.pane.as_deref(), from))
    }

    /// La lista di disegno di una pagina intera (vedi [`crate::display`]).
    pub fn display(&mut self, handle: Handle, page: usize) -> Result<String, Failure> {
        self.display_in(handle, page, None, true)
    }

    /// Come [`Docs::display`], anche solo per una fascia della pagina: tutto quello
    /// che ci si vede, nell'ordine della pagina. Con `watch` la lista si ricorda, e
    /// i comandi dopo dicono se è cambiata.
    pub fn display_in(
        &mut self,
        handle: Handle,
        page: usize,
        band: Option<Band>,
        watch: bool,
    ) -> Result<String, Failure> {
        let doc = self.doc(handle)?;
        let layout = doc.session.layout();
        let from = doc.drawn(&layout);
        // Dopo un comando la lista è già fatta: serviva a sapere se è cambiata.
        let ready = doc
            .known
            .iter()
            .find(|known| (known.page, known.band) == (page, band) && known.from == from);
        let list = match ready {
            Some(known) => known.list.clone(),
            None => doc.page_list(&layout, page, band)?,
        };
        if watch {
            doc.remember(page, band, list.clone(), from);
        }
        Ok(list)
    }

    /// Il punto `(x, y)` della pagina, in punti: `{"pos"}`, nullo dove non c'è
    /// testo. Di serie è quello che si vede lì (il corpo, una casella, una
    /// nota); con `header`, quello dell'intestazione o del piè di pagina di
    /// quella pagina, caselle comprese (vedi [`crate::clicks`]).
    pub fn hit(
        &mut self,
        handle: Handle,
        page: usize,
        x: f32,
        y: f32,
        header: bool,
    ) -> Result<String, Failure> {
        self.hit_with(handle, page, x, y, |doc, layout| {
            if header {
                clicks::in_band(layout, page, x, y)
            } else {
                clicks::under(doc, layout, page, x, y)
            }
        })
    }

    /// Come [`Docs::hit`] nel testo, ma soltanto se il punto ci cade sopra: su una
    /// riga o dentro una casella che si vede lì. Nullo dove non c'è testo della
    /// pagina: lì un doppio clic apre l'intestazione.
    pub fn hit_seen(
        &mut self,
        handle: Handle,
        page: usize,
        x: f32,
        y: f32,
    ) -> Result<String, Failure> {
        self.hit_with(handle, page, x, y, |_, layout| {
            clicks::seen(layout, page, x, y)
        })
    }

    /// Come [`Docs::hit`], ma sempre nella storia `story`, anche fuori da dove
    /// sta: la lettera più vicina. Così un trascinamento resta nel testo da cui
    /// è partito; nullo se la pagina non la mostra.
    pub fn hit_in(
        &mut self,
        handle: Handle,
        page: usize,
        x: f32,
        y: f32,
        story: StoryRef,
    ) -> Result<String, Failure> {
        self.hit_with(handle, page, x, y, |_, layout| {
            clicks::within(layout, page, x, y, story)
        })
    }

    fn hit_with(
        &mut self,
        handle: Handle,
        page: usize,
        x: f32,
        y: f32,
        find: impl FnOnce(&Document, &DocLayout) -> Option<Pos>,
    ) -> Result<String, Failure> {
        let doc = self.doc(handle)?;
        let layout = doc.session.layout();
        if page >= layout.pages.len() || !x.is_finite() || !y.is_finite() {
            return Err(Failure::page(page));
        }
        let pos = find(&doc.session.doc, &layout);
        Ok(json!({ "pos": pos }).to_string())
    }

    /// Il cursore di una selezione: `{"caret", "rects", "sel"}` (i
    /// rettangoli come in [`Docs::command`]). La domanda, `{"sel"}` o vuota,
    /// porta la selezione del riquadro che chiede, stretta al documento come
    /// in un comando; vuota, vale quella del documento. Così un riquadro
    /// rimette il suo cursore dopo che un altro ha cambiato le pagine.
    pub fn caret(&mut self, handle: Handle, request_bytes: &[u8]) -> Result<String, Failure> {
        let req: CaretRequest = if request_bytes.is_empty() {
            CaretRequest::default()
        } else {
            request(request_bytes)?
        };
        let doc = self.doc(handle)?;
        match &req.sel {
            Some(sel) => {
                let _ = doc.select(sel);
            }
            None => doc.cells.no_pane(),
        }
        if let Some(page) = req.page {
            doc.session.set_page_hint(page);
        }
        let layout = doc.session.layout();
        let caret = doc.caret(&layout);
        let rects = doc.rects(&layout, &caret);
        Ok(
            json!({ "caret": caret, "rects": rects, "sel": doc.selection(req.pane.as_deref()) })
                .to_string(),
        )
    }

    /// Lo stato dei comandi alla selezione del riquadro (vedi
    /// [`crate::state`]), con la revisione locale: `{"format", "para",
    /// "undo", "redo", "track", "table", "page", "changes", "change",
    /// "selection", "disabled", "ink", "revision"}`. Non cambia il documento.
    pub fn state(&mut self, handle: Handle, request_bytes: &[u8]) -> Result<String, Failure> {
        let req: StateRequest = request(request_bytes)?;
        if req.ids.len() > crate::state::MAX_STATE_IDS {
            return Err(Failure::new(
                "limit",
                format!("at most {} ids at once", crate::state::MAX_STATE_IDS),
            ));
        }
        let doc = self.doc(handle)?;
        if let Some(sel) = req.sel {
            let _ = doc.select(&sel);
        }
        let read = doc.changes.take().filter(|(at, _)| *at == doc.revision);
        let (_, changes) = doc
            .changes
            .insert(read.unwrap_or_else(|| (doc.revision, crate::changes::all(&mut doc.session))));
        let layout = doc.session.layout();
        let mut state = crate::state::of(&doc.session, &layout, &req.ids, changes);
        let counted = doc.ink.filter(|(at, _)| *at == doc.revision);
        let (_, any) = *doc.ink.insert(
            counted.unwrap_or_else(|| (doc.revision, crate::state::any_ink(&mut doc.session))),
        );
        let view = &doc.session.view;
        state["ink"] = json!({"any": any, "hidden": view.hide_ink, "auto": view.draw.ink_to_shape});
        state["revision"] = json!(doc.revision.to_string());
        Ok(state.to_string())
    }

    /// Il testo della selezione del riquadro (`{"sel"}`, come in
    /// [`Docs::state`]), per intero (vedi [`crate::state::selection_text`]):
    /// `{"text", "revision"}`, `text` nullo senza una scelta o oltre
    /// [`crate::state::MAX_SELECTION_BYTES`]. Non cambia il documento.
    pub fn selected_text(
        &mut self,
        handle: Handle,
        request_bytes: &[u8],
    ) -> Result<String, Failure> {
        let req: SelectedTextRequest = request(request_bytes)?;
        let doc = self.doc(handle)?;
        let _ = doc.select(&req.sel);
        let text = crate::state::selection_text(&doc.session);
        Ok(json!({ "text": text, "revision": doc.revision.to_string() }).to_string())
    }

    /// Quante parole ha il documento, o la selezione `sel` (vedi
    /// [`crate::state::words`]): `{"words", "revision"}`. La selezione, le
    /// celle scelte, la formattazione in attesa e l'annullamento restano come
    /// sono: contare non è un comando.
    pub fn count_words(&mut self, handle: Handle, request_bytes: &[u8]) -> Result<String, Failure> {
        let req: CountWordsRequest = request(request_bytes)?;
        let doc = self.doc(handle)?;
        let words = match &req.sel {
            None => crate::state::words(&doc.session),
            Some(sel) => {
                let sel = sel.now(&doc.places);
                let Doc { session, cells, .. } = doc;
                session.reading(|s| {
                    cells.select(s, &sel);
                    crate::state::chosen_words(s)
                })
            }
        };
        Ok(json!({ "words": words, "revision": doc.revision.to_string() }).to_string())
    }

    /// I paragrafi del corpo sulla pagina `page`, per il correttore (vedi
    /// [`crate::proof::page_paragraphs`]), con la revisione locale:
    /// `{"paras", "revision"}`. Non cambia il documento.
    pub fn proof_text(&mut self, handle: Handle, page: usize) -> Result<String, Failure> {
        let doc = self.doc(handle)?;
        let layout = doc.session.layout();
        let mut out = crate::proof::page_paragraphs(&doc.session.doc, &layout, page)
            .ok_or_else(|| Failure::page(page))?;
        out["revision"] = json!(doc.revision.to_string());
        Ok(out.to_string())
    }

    /// I rettangoli dei pezzi che il correttore segna, sulla pagina della
    /// domanda (vedi [`crate::proof::range_rects`]): `{"rects", "revision"}`.
    pub fn proof_rects(&mut self, handle: Handle, request_bytes: &[u8]) -> Result<String, Failure> {
        let req: crate::proof::RangesRequest = request(request_bytes)?;
        if req.ranges.len() > crate::proof::MAX_PROOF_RANGES {
            return Err(Failure::new(
                "limit",
                format!("at most {} ranges at once", crate::proof::MAX_PROOF_RANGES),
            ));
        }
        let doc = self.doc(handle)?;
        let layout = doc.session.layout();
        if req.page >= layout.pages.len() {
            return Err(Failure::page(req.page));
        }
        let mut out = crate::proof::range_rects(&doc.session.doc, &layout, &req);
        out["revision"] = json!(doc.revision.to_string());
        Ok(out.to_string())
    }

    /// Dove sta un testo nel documento, senza spostare la selezione (vedi
    /// [`crate::find::hits`]): `{"hits", "total", "next", "revision"}`.
    pub fn find(&mut self, handle: Handle, request_bytes: &[u8]) -> Result<String, Failure> {
        let req: crate::find::FindRequest = request(request_bytes)?;
        if req.text.len() > crate::find::MAX_QUERY_BYTES {
            return Err(Failure::new(
                "limit",
                format!("at most {} bytes to find", crate::find::MAX_QUERY_BYTES),
            ));
        }
        let doc = self.doc(handle)?;
        let layout = doc.session.layout();
        let mut out = crate::find::hits(&mut doc.session, &layout, &req)?;
        out["revision"] = json!(doc.revision.to_string());
        Ok(out.to_string())
    }

    /// Quante pagine ha il documento.
    pub fn page_count(&mut self, handle: Handle) -> Result<usize, Failure> {
        Ok(self.doc(handle)?.session.layout().pages.len())
    }

    /// Le misure di una pagina, in punti (vedi [`geometry::page_json`]).
    pub fn page_size(&mut self, handle: Handle, page: usize) -> Result<String, Failure> {
        let doc = self.doc(handle)?;
        let layout = doc.session.layout();
        let pg = layout.pages.get(page).ok_or_else(|| Failure::page(page))?;
        Ok(geometry::page_json(&doc.session.doc, pg).to_string())
    }

    /// I byte del pacchetto `.docx`. L'host li rilegge e li innesta
    /// nell'originale (ADR 0255, punto 2): qui non si scrive niente.
    pub fn package(&mut self, handle: Handle) -> Result<Vec<u8>, Failure> {
        let doc = self.doc(handle)?;
        wordcraft_engine::io::save_bytes("documento.docx", &doc.session.doc)
            .map_err(|e| Failure::new("failed", e))
    }

    /// I caratteri che il documento chiede e che mancano: `{"fonts": [{"font",
    /// "shown_as", "metric_compatible"}]}`. La finestra ne cerca i gemelli e li
    /// aggiunge con [`Docs::add_font`].
    pub fn fonts_needed(&mut self, handle: Handle) -> Result<String, Failure> {
        let doc = self.doc(handle)?;
        let layout = doc.session.layout();
        let fonts: Vec<Value> = wordcraft_engine::cmd::font::missing_fonts(&doc.session.doc, &layout)
            .into_iter()
            .map(|m| json!({ "font": m.font, "shown_as": m.shown_as, "metric_compatible": m.metric_compatible }))
            .collect();
        Ok(json!({ "fonts": fonts }).to_string())
    }

    /// Rifà l'impaginazione dopo che sono arrivati dei caratteri
    /// ([`Docs::add_font`]): `{"pages", "dirty", "revision"}`, come un comando.
    /// La revisione sale sempre, così una lista data prima non si dipinge
    /// sopra una nuova.
    pub fn relayout(&mut self, handle: Handle) -> Result<String, Failure> {
        let doc = self.doc(handle)?;
        doc.session.relayout();
        doc.revision += 1;
        let layout = doc.session.layout();
        let dirty = doc.refresh(&layout);
        Ok(json!({
            "pages": layout.pages.len(),
            "dirty": dirty,
            "revision": doc.revision.to_string(),
        })
        .to_string())
    }

    /// I byte di un carattere a sé per la faccia `id` che una lista ha
    /// nominato (vedi [`crate::faces`]). Un numero mai dato risponde `request`.
    pub fn face(&mut self, id: u32) -> Result<Vec<u8>, Failure> {
        crate::faces::face_bytes(id)
            .ok_or_else(|| Failure::new("request", format!("no list has named face {id}")))
    }

    /// I byte dell'immagine `key` del documento: la chiave che le liste
    /// danno nelle voci d'immagine (`{"k": "m", "m": key}`), anche per
    /// un'immagine inserita e non ancora salvata. Una chiave che il documento
    /// non ha risponde `request`.
    pub fn media(&mut self, handle: Handle, key: &str) -> Result<Vec<u8>, Failure> {
        let doc = self.doc(handle)?;
        doc.session
            .doc
            .media
            .get(key)
            .map(|bytes| bytes.as_ref().clone())
            .ok_or_else(|| Failure::new("request", format!("the document has no image {key:?}")))
    }

    /// Chiude il documento. Un handle già chiuso risponde `handle`.
    pub fn close(&mut self, handle: Handle) -> Result<(), Failure> {
        self.docs
            .remove(&handle)
            .map(|_| ())
            .ok_or_else(|| Failure::handle(handle))
    }
}
