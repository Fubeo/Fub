//! Le note a piè di pagina di un modello, richiami e definizioni: le elenca il
//! pannello (`outline`) e le segue chi sposta un testo da una nota all'altra
//! (`commands`, `template`) o fra una nota e una lavagna (`lavagna`).

use std::collections::{HashMap, HashSet};

use fub_abi::model::{custom_kind, Block, Inline, ListItem, Span};
use fub_abi::rules::path::resolution_key;

use crate::carried::Read;
use crate::source_lines::removal;

/// Il ruolo di una nota nel sorgente. Le note in linea portano la definizione
/// dove stanno; richiami e definizioni con etichetta si ritrovano per
/// etichetta.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum FootnoteKind {
    Reference(String),
    Definition(String),
    Inline(String),
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct FootnoteOccurrence {
    pub(crate) kind: FootnoteKind,
    pub(crate) span: Span,
}

/// Le note del modello, in ordine di sorgente: le definizioni sono
/// `custom_kind::FOOTNOTE_DEFINITION`, i richiami (anche in linea)
/// `custom_kind::FOOTNOTE_REFERENCE`. Codice, HTML e marcatori sotto escape non
/// ci arrivano: li ha già scartati il parse del formato.
pub(crate) fn footnotes_of(body: &[Block]) -> Vec<FootnoteOccurrence> {
    let mut found = Vec::new();
    blocks_footnotes(body, &mut found);
    found.sort_by_key(|item| (item.span.start, item.span.end));
    found.dedup_by(|right, left| right.span == left.span);
    found
}

fn label_of(attrs: &serde_json::Value) -> Option<String> {
    attrs
        .get("label")
        .and_then(|label| label.as_str())
        .map(str::to_string)
}

fn blocks_footnotes(blocks: &[Block], out: &mut Vec<FootnoteOccurrence>) {
    for block in blocks {
        match block {
            Block::Heading { inlines, .. } | Block::Paragraph { inlines, .. } => {
                inlines_footnotes(inlines, out);
            }
            Block::List { items, .. } => {
                for ListItem { blocks, .. } in items {
                    blocks_footnotes(blocks, out);
                }
            }
            Block::Quote { blocks, .. } => blocks_footnotes(blocks, out),
            Block::Custom {
                custom_kind: kind,
                attrs,
                blocks,
                span,
                ..
            } => {
                if kind == custom_kind::FOOTNOTE_DEFINITION {
                    if let Some(label) = label_of(attrs) {
                        out.push(FootnoteOccurrence {
                            kind: FootnoteKind::Definition(label),
                            span: *span,
                        });
                    }
                }
                blocks_footnotes(blocks, out);
            }
            Block::Table { head, rows, .. } => {
                for row in head.iter().chain(rows) {
                    for cell in &row.cells {
                        inlines_footnotes(&cell.inlines, out);
                    }
                }
            }
            _ => {}
        }
    }
}

fn inlines_footnotes(inlines: &[Inline], out: &mut Vec<FootnoteOccurrence>) {
    for inline in inlines {
        match inline {
            Inline::Custom {
                custom_kind: kind,
                attrs,
                span,
            } if kind == custom_kind::FOOTNOTE_REFERENCE => {
                let Some(label) = label_of(attrs) else {
                    continue;
                };
                let inline = attrs.get("inline").and_then(|value| value.as_bool()) == Some(true);
                out.push(FootnoteOccurrence {
                    kind: if inline {
                        FootnoteKind::Inline(label)
                    } else {
                        FootnoteKind::Reference(label)
                    },
                    span: *span,
                });
            }
            Inline::Emph(children)
            | Inline::Strong(children)
            | Inline::Superscript(children)
            | Inline::Subscript(children)
            | Inline::Strikethrough(children)
            | Inline::Link {
                label: Some(children),
                ..
            } => inlines_footnotes(children, out),
            _ => {}
        }
    }
}

/// Le definizioni che valgono, per etichetta: di due uguali conta la prima, e
/// una dentro una citazione o un elenco non si sposta da sola.
fn definitions_of(source: &str, body: &[Block]) -> HashMap<String, Span> {
    let mut found = HashMap::new();
    for block in body {
        let Block::Custom {
            custom_kind: kind,
            attrs,
            span,
            ..
        } = block
        else {
            continue;
        };
        if kind != custom_kind::FOOTNOTE_DEFINITION {
            continue;
        }
        let (Some(label), Some(text)) = (label_of(attrs), source.get(span.start..span.end)) else {
            continue;
        };
        let span = Span::new(span.start, span.start + text.trim_end().len());
        found.entry(resolution_key(&label)).or_insert(span);
    }
    found
}

/// Dove sta scritta l'etichetta di `[^etichetta]`.
fn label_span(source: &str, span: Span) -> Option<Span> {
    let written = source.get(span.start..span.end)?;
    let open = written.find("[^")? + 2;
    let close = open + written[open..].find(']')?;
    Some(Span::new(span.start + open, span.start + close))
}

/// Il testo di una definizione dopo l'etichetta, con gli a capo LF.
fn meaning(source: &str, span: Span) -> Option<String> {
    let (_, text) = source.get(span.start..span.end)?.split_once("]:")?;
    Some(text.trim().replace("\r\n", "\n"))
}

fn inside(inner: Span, outer: Span) -> bool {
    inner.start >= outer.start && inner.end <= outer.end
}

/// Le etichette già in uso nella nota d'arrivo, e che cosa dice ognuna.
#[derive(Clone, Default)]
pub(crate) struct Taken {
    pub(crate) labels: HashSet<String>,
    pub(crate) meanings: HashMap<String, String>,
}

impl Taken {
    pub(crate) fn of(read: &Read) -> Self {
        let mut taken = Taken::default();
        for item in footnotes_of(&read.model.body) {
            if let FootnoteKind::Reference(label) | FootnoteKind::Definition(label) = item.kind {
                taken.labels.insert(resolution_key(&label));
            }
        }
        for (key, span) in definitions_of(&read.source, &read.model.body) {
            if let Some(text) = meaning(&read.source, span) {
                taken.meanings.insert(key, text);
            }
        }
        taken
    }

    /// Le etichette del testo di `read` da `start` in poi, entrato coi nomi
    /// nuovi di `carried`: da qui sono prese anche loro.
    pub(crate) fn arrived(&mut self, read: &Read, carried: &Carried, start: usize) {
        for item in footnotes_of(&read.model.body) {
            if let FootnoteKind::Reference(label) | FootnoteKind::Definition(label) = item.kind {
                if item.span.start >= start {
                    self.labels.insert(resolution_key(&label));
                }
            }
        }
        for (_, name) in &carried.renames {
            self.labels.insert(resolution_key(name));
        }
    }

    /// Un'etichetta libera al posto di `label`: il numero libero che segue, o
    /// lo stesso nome con un numero in coda.
    pub(crate) fn free(&mut self, label: &str) -> String {
        let number = label.trim().parse::<u32>().ok();
        let mut next = number.map_or(2, |n| n.saturating_add(1));
        loop {
            let candidate = match number {
                Some(_) => next.to_string(),
                None => format!("{}-{next}", label.trim()),
            };
            if self.labels.insert(resolution_key(&candidate)) {
                return candidate;
            }
            next = next.saturating_add(1);
        }
    }
}

/// Che cosa succede alle note a piè di pagina quando un tratto di una nota ne
/// raggiunge un'altra.
#[derive(Default)]
pub(crate) struct Carried {
    /// Le definizioni fuori dal tratto che il tratto richiama, anche l'una per
    /// mezzo dell'altra: vanno in fondo alla nota d'arrivo.
    pub(crate) brought: Vec<Span>,
    /// Di quelle, le definizioni che nella partenza non richiama più nessuno.
    pub(crate) leaving: Vec<Span>,
    /// Le definizioni scritte nel tratto e richiamate anche da ciò che resta:
    /// la partenza se ne tiene una copia.
    pub(crate) kept: Vec<Span>,
    renames: Vec<(Span, String)>,
}

impl Carried {
    pub(crate) fn of(read: &Read, moved: (usize, usize), taken: &Taken) -> Self {
        Self::of_all(read, &[moved], taken)
    }

    /// [`Carried::of`] per più tratti della stessa nota che si spostano insieme.
    pub(crate) fn of_all(read: &Read, moved: &[(usize, usize)], taken: &Taken) -> Self {
        let source = &read.source;
        let moves = |span: Span| {
            let within = |&(start, end): &(usize, usize)| inside(span, Span::new(start, end));
            moved.iter().any(within)
        };
        let found = footnotes_of(&read.model.body);
        let definitions = definitions_of(source, &read.model.body);
        let references: Vec<(String, Span)> = found
            .iter()
            .filter_map(|item| match &item.kind {
                FootnoteKind::Reference(label) => Some((resolution_key(label), item.span)),
                _ => None,
            })
            .collect();
        // Le definizioni raggiunte dai richiami di `roots`, passando per le
        // definizioni.
        let reached = |roots: &dyn Fn(Span) -> bool| {
            let mut seen: HashSet<&str> = HashSet::new();
            let mut open: Vec<&str> = references
                .iter()
                .filter(|(_, span)| roots(*span))
                .map(|(key, _)| key.as_str())
                .collect();
            while let Some(key) = open.pop() {
                let Some(definition) = definitions.get(key) else {
                    continue;
                };
                if seen.insert(key) {
                    open.extend(
                        references
                            .iter()
                            .filter(|(_, span)| inside(*span, *definition))
                            .map(|(key, _)| key.as_str()),
                    );
                }
            }
            seen
        };
        let cited = reached(&|span| moves(span));
        // Ciò che si sposta, o che il tratto richiama, non tiene in vita niente
        // da solo: lo fanno i richiami di tutto il resto.
        let still = reached(&|span| {
            !moves(span)
                && !definitions
                    .iter()
                    .any(|(key, at)| cited.contains(key.as_str()) && inside(span, *at))
        });

        let mut carried = Carried::default();
        let mut taken = taken.clone();
        // Le etichette del testo che arriva sono prese anche loro: un nome
        // nuovo non deve cadere su una di quelle.
        let clashing = taken.labels.clone();
        let mut arriving: Vec<(Span, &str, String)> = Vec::new();
        for item in &found {
            let (FootnoteKind::Reference(label) | FootnoteKind::Definition(label)) = &item.kind
            else {
                continue;
            };
            let key = resolution_key(label);
            if moves(item.span) || cited.contains(key.as_str()) {
                taken.labels.insert(key.clone());
                arriving.push((item.span, label, key));
            }
        }

        let mut names: HashMap<String, String> = HashMap::new();
        let mut ordered: Vec<(&String, &Span)> = definitions.iter().collect();
        ordered.sort_by_key(|(_, span)| span.start);
        for (key, span) in ordered {
            let within = moves(*span);
            if within && still.contains(key.as_str()) {
                carried.kept.push(*span);
            }
            if !within && !cited.contains(key.as_str()) {
                continue;
            }
            let astride = !within
                && moved
                    .iter()
                    .any(|&(start, end)| span.start < end && span.end > start);
            if !within && !astride && !still.contains(key.as_str()) {
                carried.leaving.push(*span);
            }
            // La stessa nota, già nell'arrivo con la stessa etichetta: basta
            // quella. Se richiama altre note, le parole uguali non bastano.
            let alone = !references.iter().any(|(_, at)| inside(*at, *span));
            if !within
                && alone
                && taken.meanings.contains_key(key)
                && taken.meanings.get(key) == meaning(source, *span).as_ref()
            {
                continue;
            }
            if !within {
                carried.brought.push(*span);
            }
            if clashing.contains(key) {
                let written = label_span(source, *span)
                    .and_then(|at| source.get(at.start..at.end))
                    .unwrap_or(key);
                names.insert(key.clone(), taken.free(written));
            }
        }
        for (span, _, key) in arriving {
            if let (Some(name), Some(at)) = (names.get(&key), label_span(source, span)) {
                carried.renames.push((at, name.clone()));
            }
        }
        carried
    }

    /// Le etichette da riscrivere, coi byte della nota di partenza: valgono nel
    /// testo che arriva, non in ciò che resta.
    pub(crate) fn renames(&self) -> &[(Span, String)] {
        &self.renames
    }

    /// Le righe che la partenza perde per le definizioni che se ne vanno, fuori
    /// dal tratto `(start, end)`: due di seguito se ne vanno insieme.
    pub(crate) fn lines_leaving(
        &self,
        source: &str,
        (start, end): (usize, usize),
    ) -> Vec<(usize, usize)> {
        let mut runs: Vec<(usize, usize)> = Vec::new();
        for span in &self.leaving {
            let line = source[..span.start].rfind('\n').map_or(0, |i| i + 1);
            let from = if source[line..span.start].trim().is_empty() {
                line
            } else {
                span.start
            };
            match runs.last_mut() {
                Some(last) if source[last.1..from].trim().is_empty() => last.1 = span.end,
                _ => runs.push((from, span.end)),
            }
        }
        runs.into_iter()
            .map(|(from, to)| {
                let (cut_from, cut_to) = removal(source, from, to);
                if from >= end {
                    (cut_from.max(end), cut_to)
                } else {
                    (cut_from, cut_to.min(start.max(to)))
                }
            })
            .collect()
    }
}

/// I tratti in ordine, quelli che si toccano in uno solo.
pub(crate) fn joined(mut runs: Vec<(usize, usize)>) -> Vec<(usize, usize)> {
    runs.sort_unstable();
    let mut out: Vec<(usize, usize)> = Vec::new();
    for (from, to) in runs {
        match out.last_mut() {
            Some(last) if from <= last.1 => last.1 = last.1.max(to),
            _ => out.push((from, to)),
        }
    }
    out
}
