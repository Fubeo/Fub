//! I link che seguono un testo quando cambia nota: quelli che il testo si porta
//! dietro e quelli che, dalle altre note, nominano ciò che si sposta.
//!
//! Li usano «Sposta in…» (`commands`), l'estrazione e l'unione di note
//! (`template`) e il passaggio fra una nota e una lavagna (`lavagna`): una
//! regola sola, che non nomina nessuno dei tre.

use fub_abi::edit::{EditRequest, Revision, TextEdit};
use fub_abi::error::PluginError;
use fub_abi::model::{
    canonical_anchor, heading_matches, DocId, DocumentModel, Heading, LinkTarget, Span,
};
use fub_abi::rules::path::{percent_decode, percent_encode_path, relative_ref, split_fragment};
use fub_abi::traits::{HostApi, IndexQuery, IndexResult, Page, ResolvedRef};

/// Una nota letta per il piano: la revisione su cui si calcola, il testo e il
/// modello.
pub(crate) struct Read {
    pub(crate) revision: Revision,
    pub(crate) source: String,
    pub(crate) model: DocumentModel,
}

pub(crate) fn read(host: &dyn HostApi, doc: &DocId) -> Result<Read, PluginError> {
    // Prima la revisione, poi il testo: se la nota cambia in mezzo, la
    // modifica ha una base vecchia e la scrittura è un conflitto, non un
    // taglio nei byte sbagliati.
    let revision = host.document_revision(doc)?;
    let source = host.read_document(doc)?;
    let model = host.read_model(doc)?;
    Ok(Read {
        revision,
        source,
        model,
    })
}

/// Il link wiki `page` scritto in `from` porta a `doc`? Una pagina vuota è la
/// nota stessa.
pub(crate) fn resolves_to(
    host: &dyn HostApi,
    page: &str,
    from: &DocId,
    doc: &DocId,
) -> Result<bool, PluginError> {
    if page.trim().is_empty() {
        return Ok(from == doc);
    }
    match reached(host, LinkTarget::wiki(page), from) {
        Ok(found) => Ok(found.as_ref() == Some(doc)),
        // Un host che non sa risolvere: il nome della pagina basta, com'è
        // scritto o col percorso senza estensione.
        Err(PluginError::Unserved(_)) => Ok(page == doc.page_name()
            || doc
                .as_str()
                .rsplit_once('.')
                .is_some_and(|(stem, _)| stem == page)),
        Err(error) => Err(error),
    }
}

/// Il file a cui porta `target` scritto in `from`.
fn reached(
    host: &dyn HostApi,
    target: LinkTarget,
    from: &DocId,
) -> Result<Option<DocId>, PluginError> {
    let answer = host.query_index(IndexQuery::Resolve {
        target,
        from: Some(from.clone()),
    })?;
    Ok(match answer {
        IndexResult::Resolved(Some(ResolvedRef { doc, .. })) => Some(doc),
        _ => None,
    })
}

/// Dove arriva ciò che si sposta.
pub(crate) struct Arrival<'a> {
    pub(crate) doc: &'a DocId,
    /// La pagina con cui un `[[…]]` la nomina; vuota, la nota stessa.
    pub(crate) page: &'a str,
    /// Arriva una copia: l'originale resta alla partenza, e un link che lo
    /// nomina con la sua pagina funziona com'è.
    pub(crate) copy: bool,
}

/// La pagina di una destinazione Markdown, e il titolo o l'id di blocco che il
/// frammento nomina.
fn parts(raw: &str) -> (&str, Option<String>, Option<String>) {
    let (page, fragment) = split_fragment(raw);
    let point = percent_decode(fragment.trim_start_matches('#'));
    let point = point.trim();
    match point.strip_prefix('^') {
        _ if point.is_empty() => (page, None, None),
        Some(id) => (page, None, Some(id.to_string())),
        None => (page, Some(point.to_string()), None),
    }
}

/// `target`, scritto nel documento `model`, nomina un punto del documento
/// stesso (`[[#Titolo]]`, `[x](#titolo)`) che non c'è?
pub(crate) fn dangles(model: &DocumentModel, target: &LinkTarget) -> bool {
    let (page, heading, block) = match target {
        LinkTarget::Wiki {
            page,
            heading,
            block,
        } => (page.as_str(), heading.clone(), block.clone()),
        LinkTarget::Path(raw) => parts(raw),
        _ => return false,
    };
    page.trim().is_empty()
        && match (block, heading) {
            (Some(block), _) => {
                let wanted = canonical_anchor(&block);
                !model.anchors.iter().any(|anchor| anchor.id == wanted)
            }
            (None, Some(heading)) => !model.outline.iter().any(|h| heading_matches(&heading, h)),
            (None, None) => false,
        }
}

/// Un link Markdown del vault, `[testo](pagina#frammento)`.
struct Written<'a> {
    /// I byte della pagina, senza il frammento.
    page_span: Span,
    page: &'a str,
    heading: Option<String>,
    block: Option<String>,
}

impl<'a> Written<'a> {
    /// `None` se la destinazione non si ritrova tale e quale dopo `](` (link
    /// per riferimento, escape): non si indovina dove sia.
    fn of(source: &str, span: Span, raw: &'a str) -> Option<Self> {
        let text = source.get(span.start..span.end)?;
        // L'ultimo, perché il testo di un link può avere dentro un'immagine.
        let at = text.rmatch_indices("](").find_map(|(open, _)| {
            let rest = &text[open + 2..];
            let from = rest.trim_start().trim_start_matches('<');
            from.starts_with(raw)
                .then(|| span.start + text.len() - from.len())
        })?;
        let (page, heading, block) = parts(raw);
        Some(Self {
            page_span: Span::new(at, at + page.len()),
            page,
            heading,
            block,
        })
    }

    fn own_page(&self) -> bool {
        self.page.trim().is_empty()
    }

    fn reached(&self, host: &dyn HostApi, from: &DocId) -> Result<Option<DocId>, PluginError> {
        if self.own_page() {
            return Ok(Some(from.clone()));
        }
        match reached(host, LinkTarget::Path(self.page.to_string()), from) {
            // Un host che non sa risolvere: il link resta com'è.
            Err(PluginError::Unserved(_)) => Ok(None),
            answer => answer,
        }
    }

    /// La pagina che da `from` porta a `to`, dalla radice del vault se il link
    /// partiva da lì.
    fn page_to(&self, from: &DocId, to: &DocId) -> String {
        if from == to {
            String::new()
        } else if self.page.trim_start().starts_with('/') {
            format!("/{}", percent_encode_path(to.as_str()))
        } else {
            relative_ref(from, to)
        }
    }
}

/// Ciò che il blocco si porta dietro e per cui un link lo può nominare: gli id
/// (`^abc`, canonici) e i titoli.
#[derive(Default)]
pub(crate) struct Names {
    ids: Vec<String>,
    /// I titoli della partenza, in ordine, ciascuno con «si sposta»: fra due
    /// omonimi un link nomina il primo, e conta se è lui ad andarsene.
    headings: Vec<(Heading, bool)>,
}

impl Names {
    pub(crate) fn of(model: &DocumentModel, start: usize, end: usize) -> Self {
        let mut names = Names::none(model);
        names.add(model, start, end);
        names
    }

    /// Niente si sposta, ancora: [`Names::add`] dice ogni tratto.
    pub(crate) fn none(model: &DocumentModel) -> Self {
        let headings = model.outline.iter().cloned();
        Names {
            ids: Vec::new(),
            headings: headings.map(|heading| (heading, false)).collect(),
        }
    }

    /// Anche ciò che sta in un altro tratto che si sposta insieme, dello stesso
    /// documento.
    pub(crate) fn add(&mut self, model: &DocumentModel, start: usize, end: usize) {
        for anchor in &model.anchors {
            if anchor.marker.start >= start && anchor.marker.end <= end {
                self.ids.push(anchor.id.clone());
            }
        }
        for (heading, moves) in &mut self.headings {
            if heading.span.start < start || heading.span.start >= end {
                continue;
            }
            if heading.explicit_anchor.is_some() {
                self.ids.push(heading.slug.clone());
            }
            *moves = true;
        }
    }

    pub(crate) fn is_empty(&self) -> bool {
        self.ids.is_empty() && !self.headings.iter().any(|(_, moves)| *moves)
    }

    /// Solo gli id e solo i titoli, per un arrivo che trova gli uni e non gli
    /// altri.
    pub(crate) fn split(self) -> (Self, Self) {
        let ids = Names {
            ids: self.ids,
            headings: Vec::new(),
        };
        let headings = Names {
            ids: Vec::new(),
            headings: self.headings,
        };
        (ids, headings)
    }

    /// Il punto che `target` nomina si sposta?
    pub(crate) fn moves(&self, target: &LinkTarget) -> bool {
        matches!(target, LinkTarget::Wiki { heading, block, .. }
            if self.named(heading.as_deref(), block.as_deref()))
    }

    /// Il link nomina qualcosa che si sposta?
    fn named(&self, heading: Option<&str>, block: Option<&str>) -> bool {
        match (block, heading) {
            (Some(block), _) => self.ids.contains(&canonical_anchor(block)),
            (None, Some(heading)) => self
                .headings
                .iter()
                .find(|(found, _)| heading_matches(heading, found))
                .is_some_and(|(_, moves)| *moves),
            (None, None) => false,
        }
    }
}

/// Le modifiche che portano verso `arrival` i link di `doc` che nominano ciò
/// che si sposta da `from`, fuori da `skip` (ciò che si sposta, che si porta
/// dietro i suoi). Si riscrive soltanto la pagina, dentro `[[…]]` o `](…)`.
pub(crate) fn retarget(
    host: &dyn HostApi,
    doc: &DocId,
    read: &Read,
    from: &DocId,
    names: &Names,
    arrival: &Arrival<'_>,
    skip: &[Span],
) -> Result<Vec<TextEdit>, PluginError> {
    let mut edits = Vec::new();
    for link in &read.model.links {
        if skip
            .iter()
            .any(|moved| link.span.start >= moved.start && link.span.end <= moved.end)
        {
            continue;
        }
        if let LinkTarget::Path(raw) = &link.target {
            let Some(written) = Written::of(&read.source, link.span, raw) else {
                continue;
            };
            if names.named(written.heading.as_deref(), written.block.as_deref())
                && written.reached(host, doc)?.as_ref() == Some(from)
            {
                let page = written.page_to(doc, arrival.doc);
                edits.push(TextEdit::replace(written.page_span, page));
            }
            continue;
        }
        let LinkTarget::Wiki {
            page,
            heading,
            block,
        } = &link.target
        else {
            continue;
        };
        if !names.named(heading.as_deref(), block.as_deref()) {
            continue;
        }
        if !resolves_to(host, page, doc, from)? {
            continue;
        }
        let Some(written) = read.source.get(link.span.start..link.span.end) else {
            continue;
        };
        let open = if written.starts_with("![[") {
            3
        } else if written.starts_with("[[") {
            2
        } else {
            continue;
        };
        let inner = &written[open..];
        let page_len = inner.find(['#', '|', ']']).unwrap_or(inner.len());
        let at = link.span.start + open;
        edits.push(TextEdit::replace(
            Span::new(at, at + page_len),
            arrival.page,
        ));
    }
    // Chi la nomina già così resta com'è, e la sua nota non si riscrive.
    edits.retain(|edit| read.source.get(edit.span.start..edit.span.end) != Some(&edit.text));
    Ok(edits)
}

/// Il testo del blocco `[start, end)` di `doc` con i suoi link wiki pronti per
/// la nota d'arrivo: chi nomina un titolo o un blocco della partenza che
/// **resta** lì (`[[#Titolo]]`, `[[#^id]]`) riceve la pagina della partenza
/// (`source_reference`), e chi nomina con la pagina della partenza ciò che si
/// sposta col blocco (`[[Riunione#^id]]`) la pagina dell'arrivo, come fa
/// [`retarget`] per i link fuori dal blocco. Un `[[#…]]` verso ciò che si
/// sposta resta com'è: nell'arrivo nomina la stessa cosa. I link Markdown
/// seguono la stessa regola, e uno relativo verso un altro file si riscrive
/// dalla cartella dell'arrivo. Di una copia ([`Arrival::copy`]) ciò che nomina
/// la partenza con la sua pagina resta com'è. Si riscrive soltanto la pagina, e
/// in `also` (byte della nota) ciò che chi chiama cambia nello stesso testo.
#[allow(clippy::too_many_arguments)]
pub(crate) fn carried_links(
    host: &dyn HostApi,
    doc: &DocId,
    read: &Read,
    (start, end): (usize, usize),
    names: &Names,
    source_reference: &str,
    arrival: &Arrival<'_>,
    also: &[(Span, String)],
) -> Result<String, PluginError> {
    let mut edits: Vec<(usize, usize, String)> = also
        .iter()
        .filter(|(span, _)| span.start >= start && span.end <= end)
        .map(|(span, text)| (span.start - start, span.end - start, text.clone()))
        .collect();
    for link in &read.model.links {
        if link.span.start < start || link.span.end > end {
            continue;
        }
        if let LinkTarget::Path(raw) = &link.target {
            let Some(written) = Written::of(&read.source, link.span, raw) else {
                continue;
            };
            let Some(found) = written.reached(host, doc)? else {
                continue;
            };
            let moves = names.named(written.heading.as_deref(), written.block.as_deref());
            let to = if found == *doc && moves && (written.own_page() || !arrival.copy) {
                arrival.doc
            } else {
                &found
            };
            // `[x]()` non porta a niente, e un link dalla radice o dalla
            // stessa cartella vale anche nell'arrivo.
            let same_page = written.own_page() && to == arrival.doc;
            let nowhere =
                written.own_page() && written.heading.is_none() && written.block.is_none();
            let still = !written.own_page()
                && to == &found
                && (written.page.trim_start().starts_with('/')
                    || folder(doc) == folder(arrival.doc));
            if !(same_page || nowhere || still) {
                let span = written.page_span;
                let page = written.page_to(arrival.doc, to);
                edits.push((span.start - start, span.end - start, page));
            }
            continue;
        }
        let LinkTarget::Wiki {
            page,
            heading,
            block,
        } = &link.target
        else {
            continue;
        };
        if heading.is_none() && block.is_none() {
            continue;
        }
        let moves = names.named(heading.as_deref(), block.as_deref());
        let own_page = page.trim().is_empty();
        let reference = match (own_page, moves) {
            (true, false) => source_reference,
            (false, true) if !arrival.copy && resolves_to(host, page, doc, doc)? => arrival.page,
            _ => continue,
        };
        let Some(written) = read.source.get(link.span.start..link.span.end) else {
            continue;
        };
        let open = if written.starts_with("![[") {
            3
        } else if written.starts_with("[[") {
            2
        } else {
            continue;
        };
        let inner = &written[open..];
        let page_len = inner.find(['#', '|', ']']).unwrap_or(inner.len());
        let at = link.span.start + open - start;
        edits.push((at, at + page_len, reference.to_string()));
    }
    let mut text = read.source[start..end].to_string();
    edits.sort_by_key(|(from, _, _)| std::cmp::Reverse(*from));
    for (from, to, reference) in edits {
        text.replace_range(from..to, &reference);
    }
    Ok(text)
}

fn folder(doc: &DocId) -> Option<&str> {
    doc.as_str().rsplit_once('/').map(|(folder, _)| folder)
}

pub(crate) fn request_of(revision: Revision, mut edits: Vec<TextEdit>) -> EditRequest {
    edits.sort_by_key(|edit| (edit.span.start, edit.span.end));
    EditRequest::new(revision, edits)
}

/// Le note che linkano `doc`, tutte, pagina per pagina.
pub(crate) fn backlinkers(host: &dyn HostApi, doc: &DocId) -> Result<Vec<DocId>, PluginError> {
    const WINDOW: u32 = 200;
    let mut out: Vec<DocId> = Vec::new();
    let mut offset = 0u32;
    loop {
        let page = match host.query_index(IndexQuery::Backlinks {
            target: doc.clone(),
            page: Some(Page {
                offset,
                limit: WINDOW,
            }),
        }) {
            Ok(result) => result.backlinks()?,
            // Senza indice dei backlink i link delle altre note restano com'erano.
            Err(PluginError::Unserved(_)) => return Ok(out),
            Err(error) => return Err(error),
        };
        let got = page.items.len() as u32;
        for found in page.items {
            if !out.contains(&found.source) {
                out.push(found.source);
            }
        }
        offset += got;
        if got == 0 || offset >= page.total {
            return Ok(out);
        }
    }
}
