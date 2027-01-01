//! I gesti di Fub tradotti per il motore del disegno.
//!
//! Un gesto arriva a pezzi: ogni richiesta porta gli eventi nuovi, nella fase
//! `preview` finché il dito è giù, `commit` alla fine, `cancel` se il gesto
//! si abbandona. Gli eventi diventano chiamate allo strumento del motore
//! (`PointerKind` giù, trascina, su, muovi, con pressione e modificatori, in
//! coordinate del documento del motore); le azioni dello strumento (`Begin`,
//! `Preview`, `Commit`) le esegue la sessione del motore sulla copia.
//!
//! - `preview` dà un [`DrawingPreview`], se lo strumento ne disegna uno;
//! - `commit` dà la differenza fra la copia e il documento dopo il gesto
//!   ([`crate::differenza`]), e la sessione torna alla copia: lo stato vero
//!   è il file, che le operazioni cambiano;
//! - `cancel` riporta la sessione alla copia, senza operazioni.
//!
//! Ogni strumento di Fub è un [`Strumento`]: lo strumento del motore che lo
//! fa, come si prepara e, se vuole, come disegna l'anteprima e come scrive
//! l'elemento nuovo. Uno strumento che [`strumento`] non conosce ancora
//! risponde `unsupported`. Un panico del motore lo prende
//! `vectorcraft_engine::guard::catch_panic`: il gesto è `unsupported`, la
//! sessione si ricarica dalla copia e l'istanza resta viva.

mod difese;
/// Disegnare le forme.
pub mod forme;
mod misure;
/// I punti scelti dagli strumenti del motore fra un gesto e il successivo.
pub mod scelti;
/// Selezionare, spostare, ridimensionare e ruotare.
pub mod selezione;
/// Gli strumenti del motore come sono (`DrawingTool::Engine`).
pub mod strumento;
/// Scrivere e modificare il testo.
pub mod testo;

use std::any::Any;
use std::cell::{Cell, OnceCell};
use std::collections::HashSet;
use std::sync::Arc;

use fub_abi::{
    DrawingFrame, DrawingGesture, DrawingOutcome, DrawingPhase, DrawingPointer, DrawingPointerKind,
    DrawingPreview, DrawingRefusal, DrawingTool,
};
use serde_json::{Map, Value};
use vectorcraft_doc::{Document, Node, NodeId};
use vectorcraft_engine::tools::{Mods, PointerEvent, PointerKind};
use vectorcraft_engine::{Session, ViewInfo};
use vectorcraft_geom::{Affine, Point};

use crate::apertura::Copia;
use crate::differenza::{self, Differenza, Rifiuto};

/// Ciò che uno strumento vede del gesto.
// Il gesto e la copia li leggono gli strumenti, che arrivano con i loro task.
#[allow(dead_code)]
pub(crate) struct Contesto<'a> {
    pub gesto: &'a DrawingGesture,
    pub copia: &'a Copia,
    pub vista: ViewInfo,
    /// La pressione del gesto come l'ha mandata Fub, prima di
    /// [`Strumento::evento`]; `None` prima di lei.
    pub pressione: Option<DrawingPointer>,
    /// Il gesto ha passato la soglia del trascinamento: lo strumento lo
    /// segna, la sessione lo ricorda fra un pezzo e l'altro del gesto.
    pub trascinato: Cell<bool>,
    /// La cornice che il client tiene per la selezione di prima
    /// ([`DrawingGesture::frame`], già controllata da `validate`); `None` se
    /// non ne tiene una.
    pub cornice: Option<DrawingFrame>,
    /// Ciò che lo strumento ricava una volta dal pezzo del gesto e rilegge
    /// in ogni fase (la Selezione: il gesto che la pressione comincia, che
    /// dipende solo dal gesto, dalla copia e dalla vista).
    pub memo: OnceCell<Box<dyn Any>>,
}

impl<'a> Contesto<'a> {
    /// Il contesto di un pezzo del gesto. Lo zoom della vista è quello del
    /// client portato nel documento del motore (la radice lo scala).
    pub(crate) fn nuovo(
        gesto: &'a DrawingGesture,
        copia: &'a Copia,
        pressione: Option<DrawingPointer>,
        trascinato: bool,
    ) -> Contesto<'a> {
        Contesto {
            gesto,
            copia,
            pressione,
            trascinato: Cell::new(trascinato),
            cornice: gesto.frame,
            memo: OnceCell::new(),
            vista: ViewInfo {
                zoom: gesto.zoom
                    * copia
                        .radice
                        .determinant()
                        .abs()
                        .sqrt()
                        .max(f64::MIN_POSITIVE)
                        .recip(),
                smart_guides: gesto.snap.guides.unwrap_or(true),
                snap_to_point: gesto.snap.points.unwrap_or(true),
                snap_to_glyph: gesto.snap.glyphs.unwrap_or(false),
                ..ViewInfo::default()
            },
        }
    }
}

/// Uno strumento di Fub fatto con uno strumento del motore.
pub(crate) trait Strumento: Sync {
    /// L'id dello strumento del motore.
    fn id_motore(&self) -> &'static str;

    /// Prima del primo evento: le opzioni dello strumento (stile, griglia),
    /// o un rifiuto (livello bloccato, nascosto).
    fn prepara(&self, _sessione: &mut Session, _cx: &Contesto<'_>) -> Result<(), DrawingRefusal> {
        Ok(())
    }

    /// Un evento di Fub prima che lo veda lo strumento del motore: le regole
    /// di Fub che il motore farebbe a modo suo (la griglia, Maiusc, i
    /// modificatori che il motore leggerebbe in un altro modo). `inizio` è
    /// la pressione del gesto, già passata di qui; `None` prima di lei.
    fn evento(
        &self,
        e: DrawingPointer,
        _inizio: Option<&DrawingPointer>,
        _cx: &Contesto<'_>,
    ) -> DrawingPointer {
        e
    }

    /// Ciò che la superficie disegna mentre il gesto continua.
    fn anteprima(&self, _sessione: &mut Session, _cx: &Contesto<'_>) -> Option<DrawingPreview> {
        None
    }

    /// L'`Elem` di un oggetto nuovo, se lo strumento lo scrive a modo suo
    /// (vedi [`differenza::Scrittore`]).
    fn elemento(&self, _nodo: &Node, _locale: Affine) -> Option<(String, Map<String, Value>)> {
        None
    }

    /// Al `commit`, prima della differenza: gli oggetti che il gesto ha
    /// scelto e trasformato, che ricevono la `transform` come nel client
    /// (vedi [`differenza::differenza`]); `None` se lo strumento non sceglie.
    fn unita(&self, _cx: &Contesto<'_>) -> Option<HashSet<NodeId>> {
        None
    }

    /// Dopo il `commit`: l'ultima parola sull'esito (un gesto che non tocca
    /// niente è `empty`).
    fn rifinisci(&self, _esito: &mut DrawingOutcome, _cx: &Contesto<'_>) {}
}

/// Lo strumento che fa `tool`, se c'è già. I task che li fanno aggiungono
/// qui il loro braccio: le forme in [`forme`], la selezione in
/// [`selezione`], il testo in [`testo`].
pub(crate) fn strumento(tool: &DrawingTool) -> Option<&'static dyn Strumento> {
    match tool {
        DrawingTool::Rect | DrawingTool::Ellipse | DrawingTool::Line | DrawingTool::Arrow => {
            Some(forme::strumento(tool.clone()))
        }
        DrawingTool::Select => Some(selezione::strumento()),
        DrawingTool::Text => Some(testo::strumento()),
        // Il ponte di [`strumento`]: non è uno strumento di Fub.
        DrawingTool::Engine { .. } => None,
    }
}

/// Il gesto che la sessione sta facendo, fra una richiesta e l'altra.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct InCorso {
    tool: DrawingTool,
    revisione: u64,
}

/// La sessione del motore di un disegno e il gesto in corso.
pub(crate) struct Banco {
    pub sessione: Session,
    pub in_corso: Option<InCorso>,
    /// La pressione del gesto in corso, come l'ha passata
    /// [`Strumento::evento`].
    pub inizio: Option<DrawingPointer>,
    /// La stessa pressione come l'ha mandata Fub ([`Contesto::pressione`]).
    pub pressione: Option<DrawingPointer>,
    /// [`Contesto::trascinato`] del gesto in corso.
    pub trascinato: bool,
    /// Le preferenze del motore all'apertura: un gesto con uno strumento
    /// del motore riparte da loro (gli strumenti di K5 ne cambiano alcune).
    pub prefs: vectorcraft_engine::Prefs,
    /// Ciò che il ponte verso gli strumenti del motore ricorda del gesto.
    pub(crate) ponte: strumento::Ponte,
    /// L'ultimo comando di selezione del motore con la selezione di prima
    /// (`last_selection_cmd`, K6 T15 giro 2): `select.reselect` lo ripete. Il
    /// motore lo tiene nel suo stato di documento, che ogni comando ricrea
    /// (`ripristina`), quindi il ricordo sta qui fra un comando e l'altro.
    /// [`Banco::installa`] lo toglie, perché il documento è un altro.
    pub(crate) ultimo_di_selezione: Option<(String, serde_json::Value, Vec<NodeId>)>,
    /// I punti che lo strumento del motore aveva scelti alla fine dell'ultimo
    /// commit, col suo id (i punti di larghezza della Larghezza, i punti della
    /// Maglia): `ripristina` rimette lo strumento a capo, e il gesto dopo li
    /// sceglie di nuovo con dei clic ([`scelti::rimetti_i_scelti`]), come
    /// i comandi che li leggono ([`scelti::scelti_per_il_comando`]). Resta
    /// fra una revisione e l'altra, perché è il commit stesso a cambiare la
    /// revisione.
    pub(crate) scelti_dello_strumento: Option<scelti::Scelti>,
    /// Ciò che Copia o Taglia ha preso: resta fra una revisione e l'altra,
    /// come gli appunti del motore.
    pub(crate) appunti: Option<differenza::Appunti>,
}

impl Banco {
    /// Una sessione con la copia aperta; la copia riceve il documento come
    /// la sessione lo tiene (con i limiti e i riquadri del testo già
    /// calcolati), perché la differenza confronti documenti dello stesso
    /// passo.
    ///
    /// La sessione prende le preferenze `prefs` (quelle di `draw.motore`)
    /// prima del documento, così il documento nasce con la loro griglia e
    /// la loro cronologia.
    pub fn nuovo(copia: &mut Copia, prefs: vectorcraft_engine::Prefs) -> Result<Banco, String> {
        vectorcraft_engine::guard::catch_panic(|| {
            let mut sessione = Session::new();
            sessione.apply_prefs(prefs);
            sessione.add_document((*copia.documento).clone(), None);
            sessione
        })
        .and_then(|sessione| {
            let doc = sessione.doc().map_err(|e| e.to_string())?.doc.clone();
            copia.documento = doc;
            let prefs = sessione.prefs.clone();
            Ok(Banco {
                sessione,
                in_corso: None,
                inizio: None,
                pressione: None,
                trascinato: false,
                prefs,
                ponte: strumento::Ponte::default(),
                ultimo_di_selezione: None,
                scelti_dello_strumento: None,
                appunti: None,
            })
        })
    }

    /// Mette nella sessione la copia nuova, e le dà il documento come la
    /// sessione lo tiene.
    pub fn installa(&mut self, copia: &mut Copia) -> Result<(), String> {
        self.in_corso = None;
        self.inizio = None;
        self.pressione = None;
        self.trascinato = false;
        self.ponte = strumento::Ponte::default();
        self.ultimo_di_selezione = None;
        let doc = (*copia.documento).clone();
        let sessione = &mut self.sessione;
        vectorcraft_engine::guard::catch_panic(|| sessione.replace_document(0, doc))?;
        copia.documento = self.sessione.doc().map_err(|e| e.to_string())?.doc.clone();
        Ok(())
    }

    /// La sessione torna alla copia.
    pub fn ripristina(&mut self, copia: &Copia) {
        self.in_corso = None;
        self.inizio = None;
        self.pressione = None;
        self.trascinato = false;
        self.ponte = strumento::Ponte::default();
        let doc = (*copia.documento).clone();
        let sessione = &mut self.sessione;
        if vectorcraft_engine::guard::catch_panic(|| sessione.replace_document(0, doc)).is_err() {
            // Anche la sostituzione è andata in panico: una sessione nuova,
            // con le preferenze del disegno e non quelle di serie (che
            // altrimenti si salverebbero in `draw.motore` come un cambio).
            let prefs = &self.prefs;
            if let Ok(s) = vectorcraft_engine::guard::catch_panic(|| {
                let mut s = Session::new();
                s.prefs = prefs.clone();
                s.add_document((*copia.documento).clone(), None);
                s
            }) {
                self.sessione = s;
            }
        }
    }

    /// Il documento della sessione adesso.
    pub fn documento(&self) -> Option<Arc<Document>> {
        self.sessione.doc().ok().map(|d| d.doc.clone())
    }

    /// La differenza fra la copia e il documento della sessione cambiato a
    /// mano da `f`: la prova di [`crate::differenza`] senza uno strumento. La
    /// sessione torna poi alla copia.
    pub fn a_mano(
        &mut self,
        copia: &Copia,
        f: impl FnOnce(&mut Document),
    ) -> Result<Differenza, Rifiuto> {
        let Some(doc) = self.documento() else {
            return Err(Rifiuto::NonSupportato(
                "la sessione non ha il documento".into(),
            ));
        };
        let mut dopo = (*doc).clone();
        f(&mut dopo);
        let esito = differenza::differenza(copia, &dopo, None, None, false);
        self.ripristina(copia);
        esito
    }

    /// Rimette nella sessione le preferenze del disegno, senza ciò che uno strumento ha cambiato
    /// per il suo gesto (le calamite spente, il testo segnaposto). Le opzioni tenute degli
    /// strumenti restano: sono del motore, non del gesto.
    pub fn preferenze_del_disegno(&mut self) {
        let sessione = &mut self.sessione;
        let tenute = std::mem::take(&mut sessione.prefs.tool_settings);
        let raggio = sessione.prefs.corner_radius;
        sessione.prefs = self.prefs.clone();
        sessione.prefs.tool_settings = tenute;
        sessione.prefs.corner_radius = raggio;
    }

    /// Esegue un pezzo del gesto `gesto` sulla copia `copia`. Quando il gesto finisce, comunque
    /// finisca (commit, annullato, rifiutato), la sessione torna alle preferenze del disegno: i
    /// comandi che vengono dopo non vedono quelle del gesto.
    pub fn gesto(&mut self, copia: &Copia, gesto: &DrawingGesture) -> DrawingOutcome {
        let esito = self.pezzo_di_gesto(copia, gesto);
        if self.in_corso.is_none() {
            self.preferenze_del_disegno();
        }
        esito
    }

    fn pezzo_di_gesto(&mut self, copia: &Copia, gesto: &DrawingGesture) -> DrawingOutcome {
        let mut esito = esito_vuoto(gesto.revision);
        if gesto.phase == DrawingPhase::Cancel {
            let del_motore = matches!(
                self.in_corso.as_ref().map(|c| &c.tool),
                Some(DrawingTool::Engine { .. })
            );
            if del_motore {
                strumento::annulla(self, copia);
            } else if self.in_corso.is_some() {
                self.ripristina(copia);
            }
            return esito;
        }
        // Un gesto di un altro strumento dimentica i punti scelti: in
        // VectorCraft cambiare strumento li toglie.
        let stesso = matches!(&gesto.tool, DrawingTool::Engine { id }
            if self.scelti_dello_strumento.as_ref().is_some_and(|s| &s.strumento == id));
        if !stesso {
            self.scelti_dello_strumento = None;
        }
        if let DrawingTool::Engine { id } = &gesto.tool {
            return strumento::gesto(self, copia, gesto, id);
        }
        let rifiuta = |banco: &mut Banco, mut esito: DrawingOutcome, r: DrawingRefusal| {
            if banco.in_corso.is_some() {
                banco.ripristina(copia);
            }
            esito.refused = Some(r);
            esito
        };
        if !copia.modificabile {
            return rifiuta(self, esito, DrawingRefusal::Unsupported);
        }
        let Some(strumento) = strumento(&gesto.tool) else {
            return rifiuta(self, esito, DrawingRefusal::Unsupported);
        };
        let qui = InCorso {
            tool: gesto.tool.clone(),
            revisione: gesto.revision,
        };
        let ricomincia = self.in_corso.as_ref() != Some(&qui)
            || gesto
                .events
                .first()
                .is_some_and(|e| e.kind == DrawingPointerKind::Down);
        let pressione = gesto
            .events
            .iter()
            .find(|e| e.kind == DrawingPointerKind::Down)
            .copied()
            .or(if ricomincia { None } else { self.pressione });
        let cx = Contesto::nuovo(gesto, copia, pressione, !ricomincia && self.trascinato);
        let sessione_pronta = if ricomincia {
            if self.in_corso.is_some() {
                self.ripristina(copia);
            }
            let sessione = &mut self.sessione;
            match vectorcraft_engine::guard::catch_panic(|| {
                sessione
                    .select_tool(strumento.id_motore(), cx.vista)
                    .map_err(|_| DrawingRefusal::Unsupported)?;
                strumento.prepara(sessione, &cx)
            }) {
                Ok(Ok(())) => true,
                Ok(Err(r)) => return rifiuta(self, esito, r),
                Err(_) => false,
            }
        } else {
            true
        };
        if !sessione_pronta {
            self.ripristina(copia);
            return rifiuta(self, esito, DrawingRefusal::Unsupported);
        }
        self.in_corso = Some(qui);
        self.pressione = pressione;
        let (sessione, inizio) = (&mut self.sessione, &mut self.inizio);
        let eventi = vectorcraft_engine::guard::catch_panic(|| {
            for e in &gesto.events {
                let e = strumento.evento(*e, inizio.as_ref(), &cx);
                if e.kind == DrawingPointerKind::Down {
                    *inizio = Some(e);
                }
                sessione.pointer(&evento(&e, copia.radice), cx.vista)?;
            }
            Ok::<(), vectorcraft_engine::EngineError>(())
        });
        match eventi {
            Ok(Ok(())) => {}
            Ok(Err(_)) | Err(_) => return rifiuta(self, esito, DrawingRefusal::Unsupported),
        }
        self.trascinato = cx.trascinato.get();
        if gesto.phase == DrawingPhase::Preview {
            let sessione = &mut self.sessione;
            match vectorcraft_engine::guard::catch_panic(|| strumento.anteprima(sessione, &cx)) {
                Ok(anteprima) => esito.preview = anteprima,
                Err(_) => return rifiuta(self, esito, DrawingRefusal::Unsupported),
            }
            return esito;
        }
        // Il commit.
        let Some(dopo) = self.documento() else {
            return rifiuta(self, esito, DrawingRefusal::Unsupported);
        };
        let selezione: Vec<NodeId> = self
            .sessione
            .doc()
            .map(|d| d.selection.objects.clone())
            .unwrap_or_default();
        let scrittore = |n: &Node, m: Affine| strumento.elemento(n, m);
        let differenza = vectorcraft_engine::guard::catch_panic(|| {
            let unita = strumento.unita(&cx);
            differenza::differenza(copia, &dopo, Some(&scrittore), unita.as_ref(), false)
        });
        self.ripristina(copia);
        let differenza = match differenza {
            Ok(Ok(d)) => d,
            Ok(Err(r)) => return rifiuta(self, esito, r.rifiuto()),
            Err(_) => return rifiuta(self, esito, DrawingRefusal::Unsupported),
        };
        match differenza.testo() {
            Ok(ops) => esito.ops = ops,
            Err(r) => return rifiuta(self, esito, r.rifiuto()),
        }
        esito.selection = selezione_di_fub(copia, &differenza, &selezione);
        strumento.rifinisci(&mut esito, &cx);
        esito
    }
}

/// Un esito senza anteprima, operazioni, selezione né rifiuto.
pub(crate) fn esito_vuoto(revisione: u64) -> DrawingOutcome {
    DrawingOutcome {
        revision: revisione,
        preview: None,
        ops: None,
        selection: Vec::new(),
        losses: Vec::new(),
        refused: None,
        frame: None,
        state: None,
        reading: None,
    }
}

/// Gli id di Fub della selezione del motore; un oggetto senza id resta fuori,
/// e così il foglio di Fub, che non si sceglie (Sblocca tutto del motore lo
/// sblocca e lo sceglie con gli altri). Il tracciato che ritaglia una maschera
/// sta nel `clipPath` del file, non è un elemento: scelto, vale per la sua
/// maschera, il `<g clip-path>` (Seleziona › Oggetto › Maschere di ritaglio).
pub(crate) fn selezione_di_fub(
    copia: &Copia,
    differenza: &Differenza,
    selezione: &[NodeId],
) -> Vec<String> {
    let mut fuori: Vec<String> = Vec::new();
    let mut visti: std::collections::HashSet<String> = std::collections::HashSet::new();
    for n in selezione {
        // Il tracciato che ritaglia si sceglie con la forma del suo
        // `clipPath` quando il file le dà un id (`Mappa::lega_i_ritagli`);
        // senza, con il suo gruppo.
        let legato = copia
            .mappa
            .del_nodo(*n)
            .and_then(|i| copia.mappa.elemento(i))
            .is_some_and(|e| e.ritaglia);
        let n = &if legato {
            *n
        } else {
            maschera_del_ritaglio(&copia.documento, *n).unwrap_or(*n)
        };
        let id = differenza.ids.get(n).cloned().or_else(|| {
            let suo = copia.mappa.del_nodo(*n);
            suo.and_then(|i| copia.mappa.elemento(i))
                .filter(|e| e.ruolo != fub_scene::Role::Paper)
                .and_then(|e| e.id.clone())
        });
        if let Some(id) = id {
            if visti.insert(id.clone()) {
                fuori.push(id);
            }
        }
    }
    fuori
}

/// La maschera di cui `n` è il tracciato che ritaglia (il primo figlio di un
/// gruppo di ritaglio), o `None`.
fn maschera_del_ritaglio(doc: &Document, n: NodeId) -> Option<NodeId> {
    let nodo = doc.node(n)?;
    if !matches!(
        nodo.kind,
        vectorcraft_doc::NodeKind::Path { clipping: true, .. }
    ) {
        return None;
    }
    let (genitore, indice, _) = doc.position(n)?;
    let g = genitore?;
    (indice == 0 && doc.node(g).is_some_and(Node::clips)).then_some(g)
}

/// Un evento della penna di Fub come lo vuole il motore: dalle coordinate
/// della scena a quelle del documento del motore.
fn evento(e: &DrawingPointer, radice: Affine) -> PointerEvent {
    let kind = match e.kind {
        DrawingPointerKind::Down => PointerKind::Down,
        DrawingPointerKind::Drag => PointerKind::Drag,
        DrawingPointerKind::Up => PointerKind::Up,
        DrawingPointerKind::Move => PointerKind::Move,
        DrawingPointerKind::DoubleClick => PointerKind::DoubleClick,
    };
    PointerEvent {
        kind,
        pos: radice * Point::new(e.x, e.y),
        mods: Mods {
            shift: e.shift,
            alt: e.alt,
            cmd: e.cmd,
            ..Mods::default()
        },
        backquote: false,
        pressure: e.pressure,
    }
}
