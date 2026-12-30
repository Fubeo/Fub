//! Il registro dei [`CustomRenderer`] e la **composizione** di un'anteprima —
//! l'innesto del §3.2, e la strada per cui la UI di un plugin entra nella shell
//! (§3.3).
//!
//! # Perché la composizione sta qui e non nel provider
//!
//! `FormatProvider::render_html` è una funzione pura per-documento: non ha
//! l'`HostApi`, non conosce i renderer registrati e non deve conoscerli — se li
//! conoscesse, aggiungere un renderer vorrebbe dire toccare ogni provider. Il
//! kernel quindi **spezza il corpo**: rende con il provider le corse di blocchi
//! che nessuno rivendica, e i blocchi custom rivendicati li rende col loro
//! renderer. Non c'è nessun segnaposto da riconoscere in una stringa e nessuna
//! chirurgia sull'HTML: è la stessa cosa che `render_embed` fa già da sempre
//! rendendo un sottomodello.
//!
//! # Il limite dichiarato
//!
//! Si delegano i blocchi custom **di primo livello**. Uno annidato dentro una
//! citazione o una voce di elenco resta al provider, che lo degrada come prima.
//! È il prezzo di non fare chirurgia sulla stringa, e cade dove fa meno male: un
//! diagramma, una formula a display, un chart o un embed di query si scrivono in
//! cima a un blocco, non dentro il terzo livello di un elenco puntato.

use std::collections::{BTreeSet, HashMap};

use fub_abi::custom::{CustomBlock, CustomRenderer, CustomRendererSpec, CustomRendering};
use fub_abi::format::{FormatProvider, RenderOptions};
use fub_abi::model::{Block, DocumentModel, Inline};
use fub_abi::options::OptionMap;
use fub_abi::ui::UiNode;
use serde::{Deserialize, Serialize};

use crate::workspace::Trust;

/// Perché un renderer non si è registrato. Stesse ragioni del
/// [`SyntaxConflict`](crate::syntax::SyntaxConflict), e non è un caso: sono lo
/// stesso spazio di nomi visto dai due lati.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum RendererConflict {
    UnnamespacedId(String),
    DuplicateId(String),
    /// Un renderer che non rivendica nessun kind.
    NoKinds(String),
    /// Due renderer per lo stesso `custom_kind`.
    Claimed {
        kind: String,
        incumbent: String,
        challenger: String,
    },
}

impl std::fmt::Display for RendererConflict {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            RendererConflict::UnnamespacedId(id) => {
                write!(f, "renderer `{id}` has no namespace (requires `ns:name`)")
            }
            RendererConflict::DuplicateId(id) => write!(f, "renderer `{id}` is already registered"),
            RendererConflict::NoKinds(id) => {
                write!(f, "renderer `{id}` claims no custom_kind")
            }
            RendererConflict::Claimed {
                kind,
                incumbent,
                challenger,
            } => write!(
                f,
                "`{challenger}` claims `{kind}`, which already belongs to `{incumbent}`"
            ),
        }
    }
}

#[derive(Clone)]
struct Registered {
    spec: CustomRendererSpec,
    trust: Trust,
    renderer: std::sync::Arc<dyn CustomRenderer>,
}

/// Chi disegna quale `custom_kind`.
#[derive(Clone, Default)]
pub struct RendererRegistry {
    renderers: Vec<Registered>,
    /// `custom_kind` → indice in `renderers`.
    by_kind: HashMap<String, usize>,
}

impl RendererRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn register(
        &mut self,
        trust: Trust,
        renderer: Box<dyn CustomRenderer>,
    ) -> Result<(), RendererConflict> {
        let spec = renderer.spec();
        self.register_prepared(trust, spec, &mut Some(renderer))
    }

    /// Admission uses captured data; rejection retains ownership in the caller.
    pub(crate) fn register_prepared(
        &mut self,
        trust: Trust,
        spec: CustomRendererSpec,
        renderer: &mut Option<Box<dyn CustomRenderer>>,
    ) -> Result<(), RendererConflict> {
        if OptionMap::ns_of(&spec.id).is_none() {
            return Err(RendererConflict::UnnamespacedId(spec.id));
        }
        if self.renderers.iter().any(|r| r.spec.id == spec.id) {
            return Err(RendererConflict::DuplicateId(spec.id));
        }
        if spec.kinds.is_empty() {
            return Err(RendererConflict::NoKinds(spec.id));
        }
        for kind in &spec.kinds {
            if let Some(&at) = self.by_kind.get(kind) {
                return Err(RendererConflict::Claimed {
                    kind: kind.clone(),
                    incumbent: self.renderers[at].spec.id.clone(),
                    challenger: spec.id,
                });
            }
        }
        let at = self.renderers.len();
        for kind in &spec.kinds {
            self.by_kind.insert(kind.clone(), at);
        }
        self.renderers.push(Registered {
            spec,
            trust,
            renderer: std::sync::Arc::from(
                renderer
                    .take()
                    .expect("prepared renderer owns its provider"),
            ),
        });
        Ok(())
    }

    /// Toglie un renderer per id, coi `custom_kind` che rivendicava (§9.4).
    /// `false` = non era registrato.
    ///
    /// La mappa `kind → posizione` si **rifà**, non si aggiusta: togliere il
    /// terzo di cinque sposta il quarto e il quinto, e una mappa aggiustata a
    /// mano è il modo in cui un blocco finisce disegnato dal renderer sbagliato.
    pub fn remove(&mut self, id: &str) -> bool {
        self.take(id).is_some()
    }

    /// Ritira il renderer lasciando il disposer all'orchestratore fuori lock.
    pub(crate) fn take(&mut self, id: &str) -> Option<std::sync::Arc<dyn CustomRenderer>> {
        let at = self.renderers.iter().position(|r| r.spec.id == id)?;
        let retired = self.renderers.remove(at);
        self.by_kind.clear();
        for (at, registered) in self.renderers.iter().enumerate() {
            for kind in &registered.spec.kinds {
                self.by_kind.insert(kind.clone(), at);
            }
        }
        Some(retired.renderer)
    }

    pub fn is_empty(&self) -> bool {
        self.renderers.is_empty()
    }

    pub fn specs(&self) -> impl Iterator<Item = &CustomRendererSpec> {
        self.renderers.iter().map(|r| &r.spec)
    }

    /// I `custom_kind` che qualcuno sa disegnare.
    pub fn rendered_kinds(&self) -> BTreeSet<String> {
        self.by_kind.keys().cloned().collect()
    }

    fn for_kind(&self, kind: &str) -> Option<&Registered> {
        self.by_kind.get(kind).map(|&at| &self.renderers[at])
    }
}

/// Un'anteprima composta: l'HTML, e le parti **dichiarative** che la shell
/// monta da sé.
///
/// Non è una stringa sola perché `CustomRendering::Ui` non è una stringa: è un
/// albero `UiNode` che attraversa il confine come tutti gli altri e che la shell
/// disegna con lo stesso `mountTree` delle view. È così che il blocco di un
/// plugin arriva a schermo **senza codice nel bundle della shell** — e senza che
/// nessuno debba fidarsi del suo markup, perché un `UiNode` è sicuro per
/// costruzione.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct RenderedDocument {
    pub html: String,
    pub parts: Vec<RenderedPart>,
}

/// Una parte dichiarativa e il buco in cui va.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct RenderedPart {
    /// Il numero che compare in `data-ui-slot` nell'HTML.
    pub slot: u32,
    /// Il `custom_kind` che l'ha prodotta: serve alla shell per il CSS e a chi
    /// legge un log per sapere di chi è la parte.
    pub kind: String,
    pub node: UiNode,
}

impl RenderedDocument {
    /// L'anteprima di prima di questa seduta: solo HTML, nessuna parte.
    pub fn html(html: impl Into<String>) -> Self {
        RenderedDocument {
            html: html.into(),
            parts: Vec::new(),
        }
    }
}

/// La resa del kernel è il [`RenderedDocument`] del contratto (decisione 0163):
/// i due tipi sono identici campo per campo, e il `From` è la sola colla.
impl From<RenderedDocument> for fub_abi::RenderedDocument {
    fn from(doc: RenderedDocument) -> Self {
        fub_abi::RenderedDocument {
            html: doc.html,
            parts: doc
                .parts
                .into_iter()
                .map(|p| fub_abi::render::RenderedPart {
                    slot: p.slot,
                    kind: p.kind,
                    node: p.node,
                })
                .collect(),
        }
    }
}

impl From<fub_abi::RenderedDocument> for RenderedDocument {
    fn from(doc: fub_abi::RenderedDocument) -> Self {
        RenderedDocument {
            html: doc.html,
            parts: doc
                .parts
                .into_iter()
                .map(|p| RenderedPart {
                    slot: p.slot,
                    kind: p.kind,
                    node: p.node,
                })
                .collect(),
        }
    }
}

/// Il segnaposto in cui la shell monta una parte dichiarativa.
///
/// Lo scrive **il kernel**, non il provider: se lo scrivesse il provider, il suo
/// formato esatto diventerebbe contratto e ogni provider dovrebbe conoscerlo.
fn slot_html(slot: u32, kind: &str) -> String {
    format!(
        "<div class=\"ui-slot\"{}{}></div>",
        fub_abi::html::attr("data-ui-slot", &slot.to_string()),
        fub_abi::html::attr("data-custom-kind", kind)
    )
}

fn renderer_html(kind: &str, span: fub_abi::model::Span, html: &str) -> String {
    format!(
        "<div{} data-fub-source-start=\"{}\" data-fub-source-end=\"{}\">{html}</div>",
        fub_abi::html::attr("data-fub-renderer", kind),
        span.start,
        span.end,
    )
}

/// Un blocco della composizione: lo rende il provider, o l'ha già reso un
/// renderer.
enum Piece<'a> {
    Block(&'a Block),
    Html(String),
}

/// Il testo che tiene il posto della parte `n`: solo lettere e cifre, che
/// nessun formato trasforma. Se la nota lo contiene già, [`whole`] rinuncia.
const PLACE: &str = "fubpostodellaparte";

fn place(n: usize) -> String {
    format!("{PLACE}{n}fine")
}

/// Il corpo intero, con un paragrafo al posto di ogni parte già resa.
///
/// Il provider deve vedere la nota tutta insieme: l'indice elenca i titoli di
/// tutta la nota e un ripiegabile si apre in un blocco e si chiude in un altro.
fn with_places(pieces: &[Piece<'_>]) -> Vec<Block> {
    let mut n = 0;
    pieces
        .iter()
        .map(|piece| match piece {
            Piece::Block(block) => (*block).clone(),
            Piece::Html(_) => {
                n += 1;
                Block::Paragraph {
                    inlines: vec![Inline::Text(place(n))],
                    anchor: None,
                    span: fub_abi::model::Span::new(0, 0),
                }
            }
        })
        .collect()
}

/// Mette le parti già rese al posto dei loro paragrafi, togliendo l'elemento
/// che il provider ci ha messo intorno. `None` se un posto non è un elemento
/// con dentro quel solo testo, o se non è uno: il testo della nota non decide
/// dove finisce una parte.
fn whole(pieces: &[Piece<'_>], rendered: String) -> Option<String> {
    let done: Vec<&String> = pieces
        .iter()
        .filter_map(|piece| match piece {
            Piece::Html(html) => Some(html),
            Piece::Block(_) => None,
        })
        .collect();
    if done.is_empty() {
        return Some(rendered);
    }
    if rendered.matches(PLACE).count() != done.len() {
        return None;
    }
    let mut out = String::with_capacity(rendered.len());
    let mut rest = rendered.as_str();
    for (n, html) in done.into_iter().enumerate() {
        let place = place(n + 1);
        let at = rest.find(&place)?;
        let before = rest[..at].strip_suffix('>')?;
        let open = before.rfind('<')?;
        let tag = before[open + 1..].split_whitespace().next()?;
        let after = rest[at + place.len()..]
            .strip_prefix("</")?
            .strip_prefix(tag)?
            .strip_prefix('>')?;
        out.push_str(&rest[..open]);
        out.push_str(html);
        rest = after;
    }
    out.push_str(rest);
    Some(out)
}

/// Il ripiego per un provider che non rende un paragrafo come un elemento solo:
/// i blocchi fra una parte e l'altra si rendono a gruppi.
fn in_runs(
    pieces: &[Piece<'_>],
    render: impl Fn(Vec<Block>) -> Result<String, fub_abi::FormatError>,
) -> Result<String, fub_abi::FormatError> {
    let mut out = String::new();
    let mut run: Vec<Block> = Vec::new();
    for piece in pieces {
        match piece {
            Piece::Block(block) => run.push((*block).clone()),
            Piece::Html(html) => {
                if !run.is_empty() {
                    out.push_str(&render(std::mem::take(&mut run))?);
                }
                out.push_str(html);
            }
        }
    }
    if !run.is_empty() {
        out.push_str(&render(run)?);
    }
    Ok(out)
}

/// Rende un modello componendo provider e renderer registrati.
///
/// `trust_of_ui` è la validazione del confine: un albero che arriva da un
/// renderer non fidato non può contenere `Html`/`WebView`, esattamente come
/// quello di una view. Il punto di applicazione è **uno**, ed è qui.
pub(crate) fn compose(
    model: &DocumentModel,
    provider_id: &str,
    provider: &dyn FormatProvider,
    renderers: &RendererRegistry,
    opts: &RenderOptions,
) -> Result<RenderedDocument, fub_abi::FormatError> {
    if renderers.is_empty() {
        return Ok(RenderedDocument::html(render_format(
            provider_id,
            provider,
            model,
            opts,
        )?));
    }

    let mut parts: Vec<RenderedPart> = Vec::new();
    let mut pieces: Vec<Piece<'_>> = Vec::new();
    let mut slot = 0u32;

    for block in &model.body {
        let Block::Custom {
            custom_kind,
            attrs,
            blocks,
            anchor,
            span,
        } = block
        else {
            pieces.push(Piece::Block(block));
            continue;
        };
        let Some(registered) = renderers.for_kind(custom_kind) else {
            pieces.push(Piece::Block(block));
            continue;
        };
        let custom = CustomBlock {
            custom_kind: custom_kind.clone(),
            attrs: attrs.clone(),
            blocks: blocks.clone(),
            anchor: anchor.clone(),
            span: *span,
        };
        // Un renderer che fallisce degrada al provider: un'estensione rotta
        // rende un documento meno ricco, non illeggibile. E un renderer che
        // **pania** degrada allo stesso modo (§9.3): la politica c'era già, e
        // un panico è solo il modo più brusco di fallire.
        let rendering = crate::safety::caught(
            &registered.spec.id,
            crate::safety::Gate::CustomRender,
            custom_kind,
            fub_abi::error::FormatError::Render,
            || registered.renderer.render(&custom, opts),
        )
        .unwrap_or(CustomRendering::Fallback);
        match rendering {
            CustomRendering::Fallback => pieces.push(Piece::Block(block)),
            CustomRendering::Html(html) => {
                pieces.push(Piece::Html(renderer_html(custom_kind, *span, &html)));
            }
            CustomRendering::Ui(node) => {
                // Stessa regola delle view: da chi non è il core, niente
                // contenuto attivo, a qualunque profondità dell'albero.
                if !registered.trust.allows_active_content() && node.validate_untrusted().is_err() {
                    pieces.push(Piece::Block(block));
                    continue;
                }
                pieces.push(Piece::Html(renderer_html(
                    custom_kind,
                    *span,
                    &slot_html(slot, custom_kind),
                )));
                parts.push(RenderedPart {
                    slot,
                    kind: custom_kind.clone(),
                    node: *node,
                });
                slot += 1;
            }
        }
    }
    let render = |body: Vec<Block>| {
        let mut piece = DocumentModel::empty(model.id.clone());
        piece.body = body;
        render_format(provider_id, provider, &piece, opts)
    };
    let html = match whole(&pieces, render(with_places(&pieces))?) {
        Some(html) => html,
        None => in_runs(&pieces, render)?,
    };
    Ok(RenderedDocument { html, parts })
}

/// Il confine immediato di `FormatProvider::render_html`: un panico costa la
/// proiezione corrente, non il processo e non una guardia eventualmente presa
/// dal chiamante. Sta qui perché `compose` può chiamare il provider più volte.
///
/// `FormatParse` nomina per ora la famiglia `FormatProvider`, non soltanto il
/// verbo `parse`: ABI 0.1.1 non può ricevere un nuovo discriminante WIT senza
/// una release minor. Il giorno in cui quella release introdurrà una porta di
/// render dedicata, questo è il solo boundary da aggiornare.
fn render_format(
    provider_id: &str,
    provider: &dyn FormatProvider,
    model: &DocumentModel,
    options: &RenderOptions,
) -> Result<String, fub_abi::FormatError> {
    crate::safety::caught(
        provider_id,
        crate::safety::Gate::FormatParse,
        model.id.as_str(),
        fub_abi::error::FormatError::Render,
        || provider.render_html(model, options),
    )
}
