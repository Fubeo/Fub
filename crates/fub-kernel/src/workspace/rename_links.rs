//! I link Markdown per percorso in una rinomina: dove devono puntare dopo, e
//! con quale testo.
//!
//! Il testo che una riscrittura calcola è canonico (relativo, codificato, con
//! l'estensione); quello che una persona ha scritto può non esserlo:
//! `./foto/mare.png`, `foto/mia foto.png`, `altra` per `altra.md`. Una cartella
//! si sposta una voce alla volta, quindi un link interno passa da un testo
//! intermedio, e un annullamento è la rinomina all'incontrario: senza ricordare
//! il testo di partenza nessuno dei due potrebbe ridarlo.

use std::collections::HashMap;

use fub_abi::model::FOLDER_PAGE_STEM;

use super::*;
use crate::index::core::{DocTexts, LinkState, OriginalLink, Renamed};

/// I testi nuovi dei wikilink scritti **col percorso** (`[[Progetti/Bando]]`)
/// verso `to`. Chi aveva scritto il percorso intero lo ritrova intero, chi ne
/// aveva scritto la coda (`[[Bandi/Uno]]` per `Lavoro/Bandi/Uno`) ne ritrova una
/// con altrettante cartelle: così disfare la rinomina ridà il testo di prima.
pub(super) struct WikiPaths {
    /// `to` com'è scritto in un wikilink: con l'estensione, o senza.
    full: String,
    whole: String,
    /// Le due chiavi di chi ha scritto il percorso intero di `from`.
    from: [String; 2],
    /// `to` è la pagina di una cartella: si nomina con la cartella, non `_index`.
    folder_page: bool,
    /// Per numero di pezzi della coda (0: percorso intero): la contesa si cerca
    /// una volta sola.
    found: HashMap<usize, String>,
}

impl WikiPaths {
    pub(super) fn new(from: &DocId, to: &DocId, with_extension: bool) -> Self {
        WikiPaths {
            full: if with_extension {
                to.as_str().to_string()
            } else {
                strip_ext(to.as_str())
            },
            whole: to.as_str().to_string(),
            from: [
                resolution_key(from.as_str()),
                resolution_key(&strip_ext(from.as_str())),
            ],
            folder_page: to.is_folder_page(),
            found: HashMap::new(),
        }
    }

    /// Il testo che prende il posto di `written`; `None` se si scrive il nome:
    /// `written` è un nome solo, `to` sta nella radice, o è diventata la pagina
    /// di una cartella.
    pub(super) fn text<'a, I: Iterator<Item = &'a DocId>>(
        &mut self,
        written: &str,
        rivals: impl Fn() -> I,
    ) -> Option<String> {
        if !written.contains('/') || !self.full.contains('/') {
            return None;
        }
        let last = written.rsplit('/').next().unwrap_or(written);
        if self.folder_page && strip_ext(last) != FOLDER_PAGE_STEM {
            return None;
        }
        let tail_pieces = if self.from.contains(&resolution_key(written)) {
            0
        } else {
            written.split('/').count()
        };
        let WikiPaths {
            full, whole, found, ..
        } = self;
        let text = found.entry(tail_pieces).or_insert_with(|| {
            let same = |id: &DocId, matches: &dyn Fn(&str) -> bool| {
                matches(&resolution_key(id.as_str()))
                    || matches(&resolution_key(&strip_ext(id.as_str())))
            };
            // La coda di `to` lunga quanto quella scritta, se nessun altro
            // finisce così; poi il percorso dalla radice, che precede ogni coda;
            // poi quello con l'estensione.
            let cut = tail_pieces
                .checked_sub(1)
                .and_then(|n| full.rmatch_indices('/').nth(n));
            if let Some((at, _)) = cut {
                let tail = &full[at + 1..];
                let key = resolution_key(tail);
                let ending = format!("/{key}");
                if !rivals().any(|id| same(id, &|other| other == key || other.ends_with(&ending))) {
                    return tail.to_string();
                }
            }
            let key = resolution_key(full);
            if rivals().any(|id| same(id, &|other| other == key)) {
                whole.clone()
            } else {
                full.clone()
            }
        });
        Some(text.clone())
    }
}

/// Un link per percorso di una sorgente, prima e dopo la rinomina.
struct Slot {
    at: LinkAt,
    before: String,
    after: String,
    state: LinkState,
    /// Se il piano lo riscrive: il testo di partenza, e quello già ricordato.
    rewritten: Option<(OriginalLink, Option<OriginalLink>)>,
}

/// Ciò che una rinomina cambia per una sorgente fra i testi ricordati
/// ([`DocTexts`]).
pub(super) struct RewrittenTexts {
    doc: DocId,
    renamed: Renamed,
    /// L'impronta che la sorgente avrà a rinomina finita.
    revision: Option<Revision>,
    slots: Vec<Slot>,
}

impl RewrittenTexts {
    pub(super) fn doc(&self) -> &DocId {
        &self.doc
    }

    /// Che cosa il formato ha davvero scritto di ciò che il piano chiedeva, e
    /// l'impronta della sorgente se è stata riscritta.
    pub(super) fn settle(
        &mut self,
        fates: Option<&HashMap<LinkAt, LinkFate>>,
        after: Option<&Revision>,
    ) {
        if let Some(after) = after {
            self.revision = Some(after.clone());
            // Un link rotto si ricorda per la nota com'era dopo la sua
            // rinomina, non dopo un'altra che l'ha riscritta.
            for slot in &mut self.slots {
                slot.state.broken.take_if(|broken| *broken != self.renamed);
            }
        }
        for slot in &mut self.slots {
            let Some((mut original, before)) = slot.rewritten.take() else {
                continue;
            };
            match fates.and_then(|fates| fates.get(&slot.at)) {
                Some(LinkFate::Written { text, raw }) => {
                    slot.after.clone_from(text);
                    original.raw.clone_from(raw);
                    slot.state.original = (original.written != *text).then_some(original);
                }
                Some(LinkFate::Left) | None => {
                    slot.after.clone_from(&slot.before);
                    slot.state.original = before;
                }
            }
        }
    }
}

/// Un link per percorso da portare dietro a una rinomina.
pub(super) struct PathRebase {
    /// Chi lo scrive, al suo posto dopo la rinomina.
    pub(super) source: DocId,
    pub(super) target_before: DocId,
    pub(super) target_after: DocId,
    /// Il testo canonico, senza frammento.
    pub(super) reference: String,
}

/// Sceglie i testi dei link per percorso di una sorgente e annota ciò che poi
/// andrà ricordato.
pub(super) struct PathTexts<'a> {
    ws: &'a Workspace,
    known: Option<&'a DocTexts>,
    links: &'a [fub_abi::model::Link],
    renamed: Renamed,
    revision: Option<Revision>,
    retarget: bool,
    /// Uno per link, `None` per quelli che non sono per percorso. Si compone
    /// solo se la rinomina riguarda la sorgente.
    slots: Option<Vec<Option<Slot>>>,
}

impl<'a> PathTexts<'a> {
    pub(super) fn new(
        ws: &'a Workspace,
        source: &DocId,
        links: &'a [fub_abi::model::Link],
        from: &DocId,
        to: &DocId,
        retarget: bool,
    ) -> Self {
        PathTexts {
            ws,
            known: ws.indexes.core.link_texts_of(source).filter(|_| !retarget),
            links,
            renamed: Renamed {
                from: from.clone(),
                to: to.clone(),
            },
            revision: ws.entry_fingerprint(source),
            retarget,
            slots: None,
        }
    }

    /// Il testo nuovo del link in posizione `at`, col testo di partenza se era
    /// già stato riscritto; `None` se resta com'è. Vale il testo di partenza se
    /// dal posto nuovo nomina ancora il file, sennò il canonico.
    pub(super) fn text(
        &mut self,
        at: usize,
        rebase: &PathRebase,
    ) -> Option<(String, Option<KnownText>)> {
        let ws = self.ws;
        let renamed = self.renamed.clone();
        let slot = self.slot(at)?;
        let broken = slot.state.broken.take();
        if broken.is_some_and(|broken| renamed.undoes(&broken))
            && ws.names_nothing(&slot.before, rebase, &renamed)
        {
            return None;
        }
        let before = slot.state.original.clone();
        let original = before.clone().unwrap_or_else(|| OriginalLink {
            written: slot.before.clone(),
            target: rebase.target_before.clone(),
            raw: None,
        });
        let text = if ws.still_names(&original, rebase) {
            original.written.clone()
        } else {
            let (_, fragment) = rules_path::split_fragment(&slot.before);
            format!("{}{fragment}", rebase.reference)
        };
        if text == slot.before {
            if original.written == text {
                slot.state.original = None;
            }
            return None;
        }
        let known = before.as_ref().map(|original| KnownText {
            written: original.written.clone(),
            raw: original.raw.clone(),
        });
        slot.after.clone_from(&text);
        slot.rewritten = Some((original, before));
        Some((text, known))
    }

    /// Il link in posizione `at` non segue la rinomina: se era
    /// rotto e sta per puntare a un file, lo si ricorda.
    pub(super) fn gained(&mut self, at: usize, source: &DocId) {
        if self.retarget
            || !self
                .ws
                .gains_a_file(&self.renamed, source, &self.links[at].target)
        {
            return;
        }
        let renamed = self.renamed.clone();
        if let Some(slot) = self.slot(at) {
            slot.state.broken = Some(renamed);
        }
    }

    fn slot(&mut self, at: usize) -> Option<&mut Slot> {
        let (links, known) = (self.links, self.known);
        self.slots
            .get_or_insert_with(|| {
                let path = |link: &'a fub_abi::model::Link| match &link.target {
                    LinkTarget::Path(path) => Some(path.as_str()),
                    _ => None,
                };
                let mut counts: HashMap<&str, usize> = HashMap::new();
                for written in links.iter().filter_map(path) {
                    *counts.entry(written).or_default() += 1;
                }
                // Fra più link con lo stesso testo vale l'ordine, finché sono
                // tanti quanti erano.
                let mut states: HashMap<&str, std::slice::Iter<'_, LinkState>> = known
                    .into_iter()
                    .flat_map(|texts| &texts.links)
                    .filter(|(written, links)| counts.get(written.as_str()) == Some(&links.len()))
                    .map(|(written, links)| (written.as_str(), links.iter()))
                    .collect();
                links
                    .iter()
                    .map(|link| {
                        let written = path(link)?;
                        Some(Slot {
                            at: link_at(link.span),
                            before: written.to_string(),
                            after: written.to_string(),
                            state: states
                                .get_mut(written)
                                .and_then(Iterator::next)
                                .cloned()
                                .unwrap_or_default(),
                            rewritten: None,
                        })
                    })
                    .collect()
            })
            .get_mut(at)?
            .as_mut()
    }

    /// Ciò che resta da ricordare di `doc`, col nome che ha dopo la rinomina;
    /// `None` se non c'è niente da ricordare. Ciò che si sapeva già si riporta
    /// anche quando la rinomina non riguarda i suoi link per percorso: può
    /// riscriverne i wikilink, e la nota cambia impronta.
    pub(super) fn finish(mut self, doc: &DocId) -> Option<RewrittenTexts> {
        if self.known.is_some() {
            self.slot(0);
        }
        Some(RewrittenTexts {
            doc: doc.clone(),
            renamed: self.renamed,
            revision: self.revision,
            slots: self.slots?.into_iter().flatten().collect(),
        })
    }
}

/// Se il percorso già risolto `path` nomina `target`: alla lettera, in un altro
/// caso, o senza l'estensione.
fn names(path: &str, target: &DocId) -> bool {
    if path == target.as_str() {
        return true;
    }
    let key = resolution_key(path);
    key == resolution_key(target.as_str()) || key == resolution_key(&strip_ext(target.as_str()))
}

/// Se i due file hanno lo stesso nome e le stesse ultime `count - 1` cartelle.
fn same_tail(one: &DocId, two: &DocId, count: usize) -> bool {
    let tail = |id: &DocId| -> Vec<String> {
        id.as_str()
            .rsplit('/')
            .take(count.max(1))
            .map(str::to_string)
            .collect()
    };
    tail(one) == tail(two)
}

impl Workspace {
    /// Dove deve puntare, dopo il rename `from` → `to`, il link Markdown
    /// `written` scritto dentro `src`; `None` se non va toccato.
    ///
    /// Ci sono tre modi di non toccarlo, e sono tre cose diverse: il link non
    /// risolve (è già rotto — riscriverlo sarebbe indovinare); né la sorgente
    /// né il bersaglio si spostano (il path relativo continua a valere); il
    /// link parte dalla radice del vault e a spostarsi è solo la sorgente (la
    /// radice non si muove).
    ///
    /// Il bersaglio lo dice il grafo, e per un file che non è un documento
    /// l'anagrafe: un'immagine accanto alla nota si perde quanto un'altra nota.
    /// L'anagrafe non si chiede in un `retarget`, dove `from` resta dov'è, né
    /// per una sorgente a byte, che nessuno può riscrivere.
    pub(super) fn rebased_path_link(
        &self,
        from: &DocId,
        to: &DocId,
        src: &DocId,
        link: &LinkTarget,
        retarget: bool,
    ) -> Option<PathRebase> {
        let LinkTarget::Path(written) = link else {
            return None;
        };
        let source_moves = src == from;
        let resolved = self
            .indexes
            .core
            .graph
            .resolve_path(src, written)
            .or_else(|| {
                (source_moves && !retarget && self.is_text_source(to))
                    .then(|| self.indexes.core.resolve_entry(src, link))
                    .flatten()
            })?;
        let target_moves = resolved == *from;
        if !source_moves && !target_moves {
            return None;
        }
        let source = if source_moves { to } else { src };
        let target_after = if target_moves { to } else { &resolved };
        let reference = path_reference(written, source, target_after, target_moves)?;
        Some(PathRebase {
            source: source.clone(),
            target_after: target_after.clone(),
            target_before: resolved,
            reference,
        })
    }

    /// Le riscritture di una rinomina appena entrata nel core.
    pub(super) fn install_link_texts(&mut self, rewritten: Vec<RewrittenTexts>) {
        for texts in rewritten {
            let states = texts.slots.into_iter().map(|slot| (slot.after, slot.state));
            let remembered = texts
                .revision
                .map(|revision| DocTexts::new(revision, states));
            self.indexes.core.remember_link_texts(texts.doc, remembered);
        }
    }

    /// Se il link `link` di `src`, oggi rotto, dopo la rinomina punterà a un
    /// file: a quello che prende il nome che lui cercava, o a uno che sta
    /// vicino al posto nuovo di chi lo scrive.
    fn gains_a_file(&self, renamed: &Renamed, src: &DocId, link: &LinkTarget) -> bool {
        let LinkTarget::Path(written) = link else {
            return false;
        };
        let Renamed { from, to } = renamed;
        let core = &self.indexes.core;
        let finds = |src: &DocId| {
            core.graph
                .resolve_path(src, written)
                .or_else(|| core.resolve_entry(src, link))
        };
        let source_moves = src == from;
        let source = if source_moves { to } else { src };
        let Some(path) = rules_path::resolve_against(source, written) else {
            return false;
        };
        let gains =
            names(&path, to) || (source_moves && finds(source).is_some_and(|found| found != *from));
        gains && finds(src).is_none()
    }

    /// Se dal posto di chi lo scrive, a rinomina finita, `written` non nomina
    /// nessun file: né quello che ha cambiato nome né uno arrivato nel mentre.
    fn names_nothing(&self, written: &str, rebase: &PathRebase, renamed: &Renamed) -> bool {
        rules_path::resolve_against(&rebase.source, written).is_some_and(|path| {
            !names(&path, &renamed.to) && !self.indexes.core.path_is_taken(&path, &renamed.from)
        })
    }

    fn is_text_source(&self, id: &DocId) -> bool {
        self.rewrite_plan_for(id)
            .is_some_and(|plan| plan.source_kind == SourceKind::Text)
    }

    /// Il testo di partenza nomina ancora il file, dal posto nuovo di chi lo
    /// scrive? Alla lettera, o impreciso come lo era all'inizio, purché nel
    /// frattempo quel testo non nomini un altro.
    fn still_names(&self, original: &OriginalLink, rebase: &PathRebase) -> bool {
        let Some(path) = rules_path::resolve_against(&rebase.source, &original.written) else {
            return false;
        };
        let target = &rebase.target_after;
        if path == target.as_str() {
            return true;
        }
        let folder = |path: &str| path.rsplit_once('/').map_or("", |(dir, _)| dir).to_string();
        // Le cartelle che il testo nomina (non i `..`): se sono quelle di
        // prima, il loro caso era già così quando il link era giusto.
        let named = rules_path::split_fragment(&original.written)
            .0
            .split('/')
            .filter(|part| !matches!(part.trim(), "" | "." | ".."))
            .count();
        let same_place = original.target == *target
            || same_tail(&original.target, target, named)
            || (same_tail(&original.target, target, 1) && folder(&path) == folder(target.as_str()));
        if !same_place || !names(&path, target) {
            return false;
        }
        let link = LinkTarget::Path(original.written.clone());
        self.indexes
            .core
            .graph
            .resolve_path(&rebase.source, &original.written)
            .or_else(|| self.indexes.core.resolve_entry(&rebase.source, &link))
            .is_none_or(|named| named == *target || named == rebase.target_before)
    }
}

/// Il riferimento canonico a `target` dentro `source`. Un link dalla radice
/// resta dalla radice — è una scelta di stile di chi scrive — e se il bersaglio
/// sta fermo non cambia (`None`).
///
/// L'estensione c'è sempre, anche se il link non l'aveva: vedi
/// [`fub_abi::rules::path::relative_ref`].
pub(super) fn path_reference(
    written: &str,
    source: &DocId,
    target: &DocId,
    target_moves: bool,
) -> Option<String> {
    let (path, _) = rules_path::split_fragment(written);
    if !path.trim_start().starts_with('/') {
        return Some(rules_path::relative_ref(source, target));
    }
    target_moves.then(|| format!("/{}", rules_path::percent_encode_path(target.as_str())))
}
