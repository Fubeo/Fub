//! La riscrittura dei link chiesta al formato di ogni sorgente: che cosa si
//! accetta come risposta, che cosa si fa dei link che il formato non riscrive,
//! e come torna il testo che una persona aveva scritto.

use std::cell::OnceCell;
use std::collections::{BTreeMap, HashMap, HashSet};

use super::*;
use crate::index::core::RawText;

/// Un link dentro una sorgente: i suoi estremi in byte.
pub(super) type LinkAt = (usize, usize);

pub(super) fn link_at(span: Span) -> LinkAt {
    (span.start, span.end)
}

/// Ciò che il piano sa di un link per percorso da riscrivere.
pub(super) struct PathLink {
    /// Punta al documento rinominato (e non da lui a un altro).
    pub(super) names_it: bool,
    /// Il testo di partenza, se Fub l'aveva già riscritto.
    pub(super) known: Option<KnownText>,
}

/// Il testo di partenza di un link che Fub ha già riscritto.
pub(super) struct KnownText {
    /// La destinazione decodificata.
    pub(super) written: String,
    pub(super) raw: Option<RawText>,
}

/// Che ne è stato di un link per percorso del piano.
pub(super) enum LinkFate {
    /// Il formato non sa riscriverlo: è rimasto com'era.
    Left,
    Written {
        text: String,
        raw: Option<RawText>,
    },
}

/// Che cosa fare di un link per percorso scritto in una forma che il formato
/// legge ma non riscrive, o in una sorgente che non si riesce a leggere.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Unwritable {
    /// Ferma il piano: non c'è un'operazione già decisa a cui dire l'avviso.
    Refuse,
    /// Resta com'è e si nomina: il file si sposta comunque.
    Leave,
}

/// Il risultato di [`invoke_prepared_link_rewrites`]: gli edit da applicare e
/// le sorgenti a byte lasciate com'erano, nell'ordine del piano.
pub(super) struct PreparedLinkRewriteOutcome {
    pub(super) edits: Vec<RenameRecoveryEdit>,
    pub(super) unwritable_bytes: Vec<DocId>,
    /// Una riga per ogni link lasciato com'era ([`Unwritable::Leave`]).
    pub(super) left: Vec<String>,
    /// La somma di [`PreparedExplicitLinkRewrite::naming`] sulle sorgenti che
    /// hanno davvero un edit in [`Self::edits`]: i riferimenti al documento
    /// rinominato che la rinomina riscriverà.
    pub(super) naming_links: usize,
    pub(super) fates: HashMap<DocId, HashMap<LinkAt, LinkFate>>,
}

/// Riscrittura format-owned, batch detached per sorgente.
///
/// Il kernel non conosce grammatica né escaping di alcun formato: per ogni
/// sorgente legge i byte nella forma del suo provider, invoca
/// [`FormatProvider::rewrite_links`] sotto [`Gate::FormatParse`] e valida il
/// vincolo d'output — ogni [`TextEdit`] entro uno span osservato o nella
/// definizione di riferimento che porta lo stesso bersaglio, bounds UTF-8,
/// patch non sovrapposte (validatore [`EditRequest`] esistente). `None` =
/// capability mancante, mai fallback raw: errore tipizzato per la sorgente.
/// Niente parsing JSON/Markdown nel kernel, nessun provider sotto lock, nessuna
/// omissione silenziosa. La CAS di [`EditRequest`] resta la preimmagine
/// per-file; i conflitti restano [`KernelError::Stale`]/`AlreadyExists`, senza
/// protocollo parallelo.
///
/// Tre cose non fermano il piano. Una sorgente a byte ([`SourceKind::Bytes`])
/// che non sa riscriversi (provider assente o `Ok(None)`): i file Craft
/// dichiarano i loro collegamenti ma Fub non li scrive mai (D-3); resta com'è e
/// finisce in [`PreparedLinkRewriteOutcome::unwritable_bytes`]. E, con
/// [`Unwritable::Leave`], un link per percorso che il formato legge ma rifiuta
/// di riscrivere: resta com'è e finisce in [`PreparedLinkRewriteOutcome::left`].
/// Lo stesso vale, sempre con [`Unwritable::Leave`], per una sorgente che non si
/// legge più o non è UTF-8. Chi chiama decide che cosa dirne. Una sorgente a
/// byte che risponde con degli edit resta un errore.
pub(super) fn invoke_prepared_link_rewrites(
    storage: &dyn crate::storage::VaultStorage,
    rewrites: Vec<PreparedExplicitLinkRewrite>,
    unwritable: Unwritable,
) -> Result<PreparedLinkRewriteOutcome> {
    let mut out = PreparedLinkRewriteOutcome {
        edits: Vec::new(),
        unwritable_bytes: Vec::new(),
        left: Vec::new(),
        naming_links: 0,
        fates: HashMap::new(),
    };
    for prepared in rewrites {
        let destination = prepared.destination;
        let is_bytes = prepared.source_kind == SourceKind::Bytes;
        if is_bytes && prepared.provider.is_none() {
            out.unwritable_bytes.push(destination);
            continue;
        }
        let source = match read_source(storage, &prepared.source_path, prepared.source_kind) {
            Ok(source) => source,
            Err(source) if unwritable == Unwritable::Leave => {
                out.left.push(format!(
                    "{destination}: il file non si legge ({source}), i suoi collegamenti restano com'erano"
                ));
                continue;
            }
            Err(source) => {
                return Err(KernelError::Io {
                    path: prepared.source_path,
                    source,
                })
            }
        };
        let Some(provider) = prepared.provider else {
            return Err(no_link_rewrite(&destination));
        };
        let writer = Writer {
            provider,
            provider_id: prepared.provider_id,
            ctx: prepared.ctx,
            source: &source,
            destination: &destination,
            definitions: OnceCell::new(),
        };
        let mut wanted = prepared.rewrites;
        let mut left = Vec::new();
        let edits = match writer.ask(&wanted) {
            Ok(Some(edits)) => edits,
            Ok(None) if is_bytes => {
                out.unwritable_bytes.push(destination);
                continue;
            }
            Ok(None) => return Err(no_link_rewrite(&destination)),
            Err(error) if unwritable == Unwritable::Leave => {
                writer.ask_without_refused(&mut wanted, &mut left, error)?
            }
            Err(error) => return Err(error),
        };
        // `ask` rifiuta una modifica su una sorgente a byte.
        let DocumentSource::Text(text) = &source else {
            continue;
        };
        let fates = out.fates.entry(destination.clone()).or_default();
        let mut naming = prepared.naming;
        for link in &left {
            fates.insert(link_at(link.span), LinkFate::Left);
            naming -= usize::from(
                prepared
                    .paths
                    .get(&link_at(link.span))
                    .is_some_and(|path| path.names_it),
            );
            if let LinkTarget::Path(written) = &link.target {
                out.left.push(format!(
                    "{destination}: il collegamento a {written} è scritto in una forma che non si riscrive ed è rimasto com'era"
                ));
            }
        }
        let edits = writer.as_people_wrote(text, &wanted, edits, &prepared.paths, fates);
        if edits.is_empty() {
            continue;
        }
        let request = EditRequest::new(Revision::of(text), edits);
        let (next, _) = request
            .apply_to(text)
            .map_err(|error| bad_edit(&destination, error))?;
        out.naming_links += naming;
        out.edits.push(RenameRecoveryEdit::new(
            destination,
            request,
            Revision::of(&next),
        ));
    }
    Ok(out)
}

/// La sorgente di un link, nella forma che il suo formato legge.
fn read_source(
    storage: &dyn crate::storage::VaultStorage,
    path: &Utf8Path,
    kind: SourceKind,
) -> std::io::Result<DocumentSource> {
    let bytes = storage.read(path)?;
    Ok(match kind {
        SourceKind::Text => DocumentSource::Text(
            fub_abi::rules::text_policy::decode(&bytes)
                .map_err(|at| {
                    std::io::Error::new(
                        std::io::ErrorKind::InvalidData,
                        format!("il file non è UTF-8: il primo byte non valido è a {at}"),
                    )
                })?
                .to_string(),
        ),
        SourceKind::Bytes => DocumentSource::Bytes(bytes),
    })
}

/// L'errore di una sorgente che il suo formato non sa riscrivere.
pub(super) fn no_link_rewrite(destination: &DocId) -> KernelError {
    KernelError::Format(FormatError::Parse(format!(
        "il formato di {destination} non offre la riscrittura dei link"
    )))
}

fn bad_edit(destination: &DocId, error: PluginError) -> KernelError {
    KernelError::BadEdit {
        doc: destination.to_string(),
        why: error.to_string(),
    }
}

impl PreparedLinkRewriteOutcome {
    /// Dice ai testi da ricordare che cosa il formato ha scritto davvero.
    pub(super) fn settle(&self, texts: &mut [RewrittenTexts]) {
        let after: HashMap<&DocId, &Revision> = self
            .edits
            .iter()
            .map(|edit| (edit.source(), edit.result()))
            .collect();
        for texts in texts {
            let doc = texts.doc();
            let (fates, after) = (self.fates.get(doc), after.get(doc).copied());
            texts.settle(fates, after);
        }
    }

    /// Una riga per ogni riferimento che la rinomina non aggiorna: i file a
    /// byte che puntano ancora al nome vecchio `from`, e i link lasciati
    /// com'erano. La rinomina è fatta, il resto è aggiornato, e queste righe
    /// arrivano a chi l'ha chiesta nell'esito parziale
    /// [`KernelError::LinkRewrite`].
    pub(super) fn stale_link_lines(&self, from: &DocId) -> Vec<String> {
        self.unwritable_bytes
            .iter()
            .map(|src| {
                format!("{src}: un file a byte non si riscrive, il link punta ancora a {from}")
            })
            .chain(self.left.iter().cloned())
            .collect()
    }
}

/// Il formato di una sorgente, e la sorgente su cui lavora.
struct Writer<'a> {
    provider: Arc<dyn FormatProvider>,
    provider_id: String,
    ctx: ParseContext,
    source: &'a DocumentSource,
    destination: &'a DocId,
    /// Le definizioni di riferimento della sorgente, con dove portano: si
    /// leggono solo se una modifica cade fuori dai link.
    definitions: OnceCell<Vec<(Span, LinkTarget)>>,
}

impl Writer<'_> {
    /// Le modifiche del formato per `wanted`, già validate: dentro il recinto,
    /// e una [`EditRequest`] che si applica (confini, UTF-8, sovrapposizioni).
    fn ask(&self, wanted: &[LinkRewrite]) -> Result<Option<Vec<TextEdit>>> {
        let edits = self.ask_fenced(wanted)?;
        if let (Some(edits), DocumentSource::Text(text)) = (&edits, self.source) {
            EditRequest::new(Revision::of(text), edits.clone())
                .apply_to(text)
                .map_err(|error| bad_edit(self.destination, error))?;
        }
        Ok(edits)
    }

    /// Le modifiche del formato, in ordine di posizione, se stanno tutte nei
    /// riferimenti chiesti ([`Self::owners`]).
    fn ask_fenced(&self, wanted: &[LinkRewrite]) -> Result<Option<Vec<TextEdit>>> {
        let destination = self.destination;
        let edits = crate::safety::caught(
            &self.provider_id,
            Gate::FormatParse,
            destination.as_str(),
            FormatError::Parse,
            || self.provider.rewrite_links(self.source, &self.ctx, wanted),
        )?;
        let Some(mut edits) = edits else {
            return Ok(None);
        };
        edits.sort_by_key(|edit| link_at(edit.span));
        if !matches!(self.source, DocumentSource::Text(_)) {
            return Err(KernelError::Format(FormatError::Parse(format!(
                "riscrittura dei link non applicabile a una sorgente non testuale in {destination}"
            ))));
        }
        if !wanted.is_empty() && edits.is_empty() {
            return Err(KernelError::Format(FormatError::Parse(format!(
                "il formato di {destination} non ha riscritto alcun riferimento richiesto"
            ))));
        }
        let owners = self.owners(wanted, &edits);
        if owners.iter().any(|owner| matches!(owner, Owner::Nobody)) {
            return Err(KernelError::Format(FormatError::Parse(format!(
                "il formato di {destination} ha scritto fuori dai riferimenti dichiarati"
            ))));
        }
        Ok(Some(edits))
    }

    /// Le modifiche per tutti i link che il formato sa riscrivere; gli altri
    /// passano da `wanted` a `left`. Una richiesta che non è più nella sorgente,
    /// o che non è un link per percorso, resta il rifiuto `error`.
    fn ask_without_refused(
        &self,
        wanted: &mut Vec<LinkRewrite>,
        left: &mut Vec<LinkRewrite>,
        error: KernelError,
    ) -> Result<Vec<TextEdit>> {
        let DocumentSource::Text(text) = self.source else {
            return Err(error);
        };
        let Some(model) = self.parse(text) else {
            return Err(error);
        };
        let mut observed: HashMap<LinkAt, Vec<&LinkTarget>> = HashMap::new();
        for link in &model.links {
            observed
                .entry(link_at(link.span))
                .or_default()
                .push(&link.target);
        }
        let still_there = |want: &LinkRewrite| {
            observed
                .get(&link_at(want.span))
                .is_some_and(|targets| targets.contains(&&want.target))
        };
        if !wanted.iter().all(still_there) {
            return Err(error);
        }
        // Più riferimenti a una definizione sola le chiedono tutti lo stesso
        // testo: vale quello del primo.
        let mut first: HashMap<String, String> = HashMap::new();
        for want in wanted.iter_mut() {
            if let LinkTarget::Path(path) = &want.target {
                want.replacement = first
                    .entry(path.clone())
                    .or_insert_with(|| want.replacement.clone())
                    .clone();
            }
        }
        if self.set_aside_refused(wanted, left).is_none() {
            return Err(error);
        }
        let refused: HashSet<LinkAt> = left.iter().map(|link| link_at(link.span)).collect();
        wanted.retain(|want| !refused.contains(&link_at(want.span)));
        // Una richiesta sola per ciò che resta: due metà possono riscrivere la
        // stessa definizione.
        self.ask(wanted)
            .map(Option::unwrap_or_default)
            .map_err(|_| error)
    }

    /// Mette in `left` i link che il formato rifiuta: dimezza la richiesta
    /// finché ogni rifiuto è di un link solo. `None` se a essere rifiutato è un
    /// link che non è per percorso.
    fn set_aside_refused(&self, wanted: &[LinkRewrite], left: &mut Vec<LinkRewrite>) -> Option<()> {
        if self.ask_fenced(wanted).is_ok() {
            return Some(());
        }
        if let [only] = wanted {
            return matches!(only.target, LinkTarget::Path(_)).then(|| left.push(only.clone()));
        }
        let (one, two) = wanted.split_at(wanted.len() / 2);
        self.set_aside_refused(one, left)?;
        self.set_aside_refused(two, left)
    }

    fn parse(&self, text: &str) -> Option<DocumentModel> {
        let source = DocumentSource::Text(text.to_string());
        crate::safety::caught(
            &self.provider_id,
            Gate::FormatParse,
            self.destination.as_str(),
            FormatError::Parse,
            || self.provider.parse(&source, &self.ctx),
        )
        .ok()
    }

    fn definitions(&self) -> &[(Span, LinkTarget)] {
        self.definitions.get_or_init(|| {
            let mut found = Vec::new();
            let DocumentSource::Text(text) = self.source else {
                return found;
            };
            let Some(model) = self.parse(text) else {
                return found;
            };
            let mut blocks: Vec<&Block> = model.body.iter().collect();
            while let Some(block) = blocks.pop() {
                match block {
                    Block::ReferenceDefinition { url, span, .. } => {
                        found.push((*span, LinkTarget::classify(url)));
                    }
                    Block::Quote { blocks: inner, .. } | Block::Custom { blocks: inner, .. } => {
                        blocks.extend(inner);
                    }
                    Block::List { items, .. } => {
                        blocks.extend(items.iter().flat_map(|item| &item.blocks));
                    }
                    _ => {}
                }
            }
            found.sort_by_key(|(span, _)| link_at(*span));
            found
        })
    }

    /// Di chi è ogni modifica di `edits` (in ordine di posizione): il link più
    /// interno che la contiene, o la definizione di uno dei bersagli chiesti.
    fn owners(&self, wanted: &[LinkRewrite], edits: &[TextEdit]) -> Vec<Owner> {
        let mut by_start: Vec<usize> = (0..wanted.len()).collect();
        by_start.sort_by_key(|&at| {
            let span = wanted[at].span;
            (span.start, std::cmp::Reverse(span.end))
        });
        let mut upcoming = by_start.into_iter().peekable();
        let mut open: Vec<usize> = Vec::new();
        let mut targets: Option<HashSet<&str>> = None;
        edits
            .iter()
            .map(|edit| {
                while let Some(at) =
                    upcoming.next_if(|&at| wanted[at].span.start <= edit.span.start)
                {
                    open.push(at);
                }
                while open
                    .last()
                    .is_some_and(|&at| wanted[at].span.end < edit.span.start)
                {
                    open.pop();
                }
                let holder = open
                    .iter()
                    .rev()
                    .find(|&&at| wanted[at].span.end >= edit.span.end);
                if let Some(&at) = holder {
                    return Owner::Link(at);
                }
                let definitions = self.definitions();
                let after = definitions.partition_point(|(span, _)| span.start <= edit.span.start);
                let Some((span, LinkTarget::Path(target))) =
                    after.checked_sub(1).map(|at| &definitions[at])
                else {
                    return Owner::Nobody;
                };
                let targets = targets.get_or_insert_with(|| {
                    wanted
                        .iter()
                        .filter_map(|want| match &want.target {
                            LinkTarget::Path(path) => Some(path.as_str()),
                            _ => None,
                        })
                        .collect()
                });
                if span.end >= edit.span.end && targets.contains(target.as_str()) {
                    Owner::Definition(target.clone())
                } else {
                    Owner::Nobody
                }
            })
            .collect()
    }

    /// Le modifiche da applicare, con il testo di partenza rimesso carattere
    /// per carattere dove un link torna a quello, e in `fates` ciò che resta da
    /// ricordare di ogni link per percorso.
    ///
    /// Il formato ricompone una destinazione a modo suo; quella di partenza la
    /// si rimette solo se rileggendola i link sono gli stessi.
    fn as_people_wrote(
        &self,
        text: &str,
        wanted: &[LinkRewrite],
        edits: Vec<TextEdit>,
        paths: &HashMap<LinkAt, PathLink>,
        fates: &mut HashMap<LinkAt, LinkFate>,
    ) -> Vec<TextEdit> {
        let known = |want: &LinkRewrite| {
            paths
                .get(&link_at(want.span))
                .and_then(|path| path.known.as_ref())
        };
        let mut restored: Vec<(usize, TextEdit)> = Vec::new();
        for (want, own) in wanted.iter().zip(self.edit_of_each(wanted, &edits, known)) {
            if !matches!(want.target, LinkTarget::Path(_)) {
                continue;
            }
            let raws = own.iter().map(|&at| {
                let edit = &edits[at];
                let Some(known) = known(want) else {
                    return Some(RawText {
                        original: text[edit.span.start..edit.span.end].to_string(),
                        now: edit.text.clone(),
                    });
                };
                let raw = known.raw.as_ref()?;
                let whole = extent(text, edit.span, &raw.now)?;
                if want.replacement == known.written {
                    restored.push((at, TextEdit::replace(whole, raw.original.clone())));
                }
                Some(RawText {
                    original: raw.original.clone(),
                    now: format!(
                        "{}{}{}",
                        &text[whole.start..edit.span.start],
                        edit.text,
                        &text[edit.span.end..whole.end]
                    ),
                })
            });
            let mut raws: Vec<Option<RawText>> = raws.collect();
            raws.dedup();
            let raw = raws.pop().flatten().filter(|_| raws.is_empty());
            fates.insert(
                link_at(want.span),
                LinkFate::Written {
                    text: want.replacement.clone(),
                    raw,
                },
            );
        }
        // Più riferimenti riscrivono la stessa definizione.
        restored.sort_by_key(|(at, _)| *at);
        restored.dedup();
        restored.retain(|(at, edit)| edits[*at] != *edit);
        if restored.is_empty() {
            return edits;
        }
        let Some(canonical) = self.links_after(text, &edits) else {
            return edits;
        };
        let mut people = edits;
        let mut rereadings = MOST_REREADINGS;
        self.restore(text, &mut people, &restored, &canonical, &mut rereadings);
        people
    }

    /// Le modifiche di ogni link di `wanted`. Un link inline ha la sua; quella di
    /// un riferimento sta in una definizione, e se più definizioni portano allo
    /// stesso bersaglio il formato dice, richiesto di quei link soltanto, quale
    /// sia. Più d'una se sono intercambiabili; nessuna dopo troppe domande.
    fn edit_of_each<'k>(
        &self,
        wanted: &[LinkRewrite],
        edits: &[TextEdit],
        known: impl Fn(&LinkRewrite) -> Option<&'k KnownText>,
    ) -> Vec<Vec<usize>> {
        let mut found: Vec<Vec<usize>> = vec![Vec::new(); wanted.len()];
        let mut of_target: HashMap<String, Vec<usize>> = HashMap::new();
        for (edit, owner) in self.owners(wanted, edits).into_iter().enumerate() {
            match owner {
                Owner::Link(at) => found[at].push(edit),
                Owner::Definition(target) => of_target.entry(target).or_default().push(edit),
                Owner::Nobody => {}
            }
        }
        let mut references: BTreeMap<&str, Vec<usize>> = BTreeMap::new();
        for (at, want) in wanted.iter().enumerate() {
            if let (LinkTarget::Path(target), true) = (&want.target, found[at].is_empty()) {
                references.entry(target).or_default().push(at);
            }
        }
        let mut questions = MOST_QUESTIONS;
        for (target, links) in references {
            let Some(definitions) = of_target.get(target) else {
                continue;
            };
            let raw = |at: usize| known(&wanted[at]).map(|known| &known.raw);
            let before = |at: usize| {
                let span = edits[at].span;
                raw(links[0])
                    .is_none()
                    .then(|| self.source.text()?.get(span.start..span.end))
            };
            let alike = definitions.windows(2).all(|two| {
                edits[two[0]].text == edits[two[1]].text && before(two[0]) == before(two[1])
            }) && links.windows(2).all(|two| raw(two[0]) == raw(two[1]));
            if alike {
                for at in links {
                    found[at].clone_from(definitions);
                }
            } else {
                self.ask_whose(wanted, edits, &links, &mut found, &mut questions);
            }
        }
        found
    }

    /// Chiede al formato di chi è la modifica di ognuno di `links`, dimezzando
    /// finché la risposta è una modifica sola.
    fn ask_whose(
        &self,
        wanted: &[LinkRewrite],
        edits: &[TextEdit],
        links: &[usize],
        found: &mut [Vec<usize>],
        questions: &mut usize,
    ) {
        if *questions == 0 {
            return;
        }
        *questions -= 1;
        let part: Vec<LinkRewrite> = links.iter().map(|&at| wanted[at].clone()).collect();
        let Ok(Some(own)) = self.ask_fenced(&part) else {
            return;
        };
        if let [one] = &own[..] {
            let position = edits.iter().position(|edit| edit == one);
            for &at in links {
                found[at].extend(position);
            }
        } else if links.len() > 1 {
            let (one, two) = links.split_at(links.len() / 2);
            self.ask_whose(wanted, edits, one, found, questions);
            self.ask_whose(wanted, edits, two, found, questions);
        }
    }

    /// Mette in `people` i testi `restored`, ognuno al posto della modifica con
    /// quel numero, se a rileggerli i link restano `links`. Se uno non torna,
    /// gli altri tornano lo stesso.
    fn restore(
        &self,
        text: &str,
        people: &mut Vec<TextEdit>,
        restored: &[(usize, TextEdit)],
        links: &[(LinkTarget, bool)],
        rereadings: &mut usize,
    ) {
        if restored.is_empty() || *rereadings == 0 {
            return;
        }
        *rereadings -= 1;
        let mut tried = people.clone();
        for (at, edit) in restored {
            tried[*at] = edit.clone();
        }
        if self.links_after(text, &tried).as_deref() == Some(links) {
            *people = tried;
        } else if restored.len() > 1 {
            let (one, two) = restored.split_at(restored.len() / 2);
            self.restore(text, people, one, links, rereadings);
            self.restore(text, people, two, links, rereadings);
        }
    }

    /// I link che si leggono dopo aver applicato `edits`.
    fn links_after(&self, text: &str, edits: &[TextEdit]) -> Option<Vec<(LinkTarget, bool)>> {
        let (next, _) = EditRequest::new(Revision::of(text), edits.to_vec())
            .apply_to(text)
            .ok()?;
        let links = self.parse(&next)?.links.into_iter();
        Some(links.map(|link| (link.target, link.embed)).collect())
    }
}

/// Quante volte, per nota, si chiede al formato di chi è una modifica e quante
/// si rilegge la nota coi testi di partenza: ognuna può costare una lettura
/// intera. Oltre, quei link tengono il testo canonico, che è giusto lo stesso.
const MOST_QUESTIONS: usize = 32;
const MOST_REREADINGS: usize = 16;

/// Di chi è una modifica del formato.
enum Owner {
    /// Un link della richiesta, per posizione.
    Link(usize),
    /// Una definizione di riferimento, col bersaglio a cui porta.
    Definition(String),
    Nobody,
}

/// Dove sta `now` nella sorgente, se contiene la modifica `edit`.
fn extent(text: &str, edit: Span, now: &str) -> Option<Span> {
    let before = &text[edit.start..edit.end];
    now.match_indices(before).find_map(|(at, _)| {
        let start = edit.start.checked_sub(at)?;
        let end = start + now.len();
        (text.get(start..end) == Some(now)).then(|| Span::new(start, end))
    })
}
