//! Syntax conversions as commands with dry-run plans and backup:
//! `import.normalize` (line endings, trailing space), `import.convert_legacy`
//! (a visible mark beside Bear/Craft links), `import.dedupe` (repeatable re-imports: same
//! `source_id`/`source_sha` twice → plan the skip, never a second note).
//!
//! Every command validates params at the boundary, answers `DryRun` with a
//! real [`CommandPlan`] (docs + per-document [`PlannedEdit`]s against current
//! revisions, so approval applies cleanly or conflicts), and applies through
//! `apply_edit` (CAS) — never blind overwrites. Undo is the inverse edit
//! batch. Scope: `writing(Documents)`, reversible.

use std::ops::Range;

use fub_abi::command::{
    Args, CommandEffect, CommandOutcome, CommandPlan, CommandReach, CommandScope, CommandSpec,
    Failure, InvokeMode, ParamKind, ParamSpec, Partial, PlannedEdit, Undo,
};
use fub_abi::edit::{EditRequest, Revision, TextEdit};
use fub_abi::model::{custom_kind, Block, DocId, DocumentModel, Inline, LinkTarget, Span};
use fub_abi::text::{Arg, Text};
use fub_abi::traits::{CommandProvider, HostApi};
use fub_abi::PluginError;

use crate::command_strings as strings;

pub const IMPORT_NORMALIZE: &str = "import.normalize";
pub const IMPORT_CONVERT_LEGACY: &str = "import.convert_legacy";
pub const IMPORT_DEDUPE: &str = "import.dedupe";

/// Titolo e descrizione sono chiavi del catalogo del bundle
/// ([`crate::command_strings`]), risolte dal kernel nella lingua di chi guarda.
fn spec(id: &str, title: &str, desc: &str) -> CommandSpec {
    CommandSpec::new(id, Text::key(title))
        .describing(Text::key(desc))
        .with_param(ParamSpec::new(
            "docs",
            Text::key(strings::PARAM_DOCS),
            ParamKind::Documents,
        ))
        .with_scope(CommandScope::writing(CommandReach::Documents))
}

/// Le note su cui lavorare: quelle nominate, o tutto il vault. In tutti e due
/// i casi solo i documenti il cui sorgente è prosa: queste sono trasformazioni
/// del testo importato, e sul JSON di un canvas o sullo YAML di un `.base`
/// cambierebbero struttura e significato. Una nota nominata due volte vale una:
/// non è una copia di sé stessa, e la seconda modifica troverebbe la prima.
fn target_docs(args: &Args<'_>, host: &dyn HostApi) -> Result<Vec<DocId>, PluginError> {
    let docs = match args.documents("docs") {
        Some(docs) => docs,
        None => host.list_documents(None)?.items,
    };
    let mut named = std::collections::BTreeSet::new();
    Ok(docs
        .into_iter()
        .filter(|doc| named.insert(doc.clone()))
        .filter(|doc| {
            host.format_of(doc).is_some_and(|format| {
                format
                    .capabilities
                    .supports(fub_abi::options::source::PROSE)
            })
        })
        .collect())
}

/// Le frasi di un comando di sistemazione: il piano, l'esito pieno, l'esito a
/// metà e l'etichetta di «Annulla». Chiavi di [`crate::command_strings`].
struct Phrases {
    plan: &'static str,
    done: &'static str,
    partial: &'static str,
    undo: &'static str,
}

const NORMALIZE: Phrases = Phrases {
    plan: strings::NORMALIZE_PLAN,
    done: strings::NORMALIZE_DONE,
    partial: strings::NORMALIZE_DONE_PARTIAL,
    undo: strings::NORMALIZE_UNDO,
};

const CONVERT: Phrases = Phrases {
    plan: strings::CONVERT_PLAN,
    done: strings::CONVERT_DONE,
    partial: strings::CONVERT_DONE_PARTIAL,
    undo: strings::CONVERT_UNDO,
};

/// Una frase del catalogo coi suoi conti: i numeri viaggiano come numeri, e la
/// lingua di chi guarda li compone.
fn counted(key: &str, counts: &[(&str, usize)]) -> Text {
    Text::message(
        key,
        counts
            .iter()
            .map(|(name, value)| Arg::int(*name, *value as i64))
            .collect(),
    )
}

/// Ciò che le due sistemazioni chiedono al modello del formato: dove sta il
/// testo che si può toccare, e che cosa non si tocca.
#[derive(Default)]
struct Layout<'a> {
    /// I tratti di testo coi loro inline: paragrafi, titoli e celle.
    leaves: Vec<Leaf<'a>>,
    /// Le tabelle intere, righe di separazione comprese.
    tables: Vec<Range<usize>>,
    /// Codice, HTML, matematica, commenti e definizioni di riferimento.
    opaque: Vec<Range<usize>>,
    /// I blocchi che ne contengono altri: lì dentro anche una riga vuota può
    /// voler dire qualcosa.
    containers: Vec<Range<usize>>,
    labels: Vec<&'a str>,
    /// Dove comincia ogni blocco e ogni voce.
    starts: Vec<usize>,
    /// Dove finiscono le note a piè di pagina.
    footnotes: Vec<usize>,
}

struct Leaf<'a> {
    kind: LeafKind,
    span: Range<usize>,
    inlines: &'a [Inline],
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum LeafKind {
    Paragraph,
    Heading,
    Cell,
}

fn range(span: Span) -> Range<usize> {
    span.start..span.end
}

impl<'a> Layout<'a> {
    fn of(model: &'a DocumentModel) -> Self {
        let mut layout = Self::default();
        layout.read(&model.body);
        layout.starts.sort_unstable();
        for spans in [
            &mut layout.tables,
            &mut layout.opaque,
            &mut layout.containers,
        ] {
            merge(spans);
        }
        layout
    }

    fn leaf(&mut self, kind: LeafKind, span: Span, inlines: &'a [Inline]) {
        self.leaves.push(Leaf {
            kind,
            span: range(span),
            inlines,
        });
    }

    fn read(&mut self, blocks: &'a [Block]) {
        for block in blocks {
            let span = range(block.span());
            self.starts.push(span.start);
            match block {
                Block::Paragraph { inlines, span, .. } => {
                    self.leaf(LeafKind::Paragraph, *span, inlines);
                }
                Block::Heading { inlines, span, .. } => {
                    self.leaf(LeafKind::Heading, *span, inlines);
                }
                Block::Table { head, rows, .. } => {
                    self.tables.push(span);
                    for cell in head.iter().chain(rows).flat_map(|row| &row.cells) {
                        self.leaf(LeafKind::Cell, cell.span, &cell.inlines);
                    }
                }
                Block::List { items, .. } => {
                    self.containers.push(span);
                    for item in items {
                        self.starts.push(item.span.start);
                        self.read(&item.blocks);
                    }
                }
                Block::Quote { blocks, .. } => {
                    self.containers.push(span);
                    self.read(blocks);
                }
                Block::Custom {
                    blocks,
                    custom_kind,
                    ..
                } if !blocks.is_empty() && custom_kind != custom_kind::HTML => {
                    if custom_kind == custom_kind::FOOTNOTE_DEFINITION {
                        self.footnotes.push(span.end);
                    }
                    self.containers.push(span);
                    self.read(blocks);
                }
                Block::ReferenceDefinition { label, .. } => {
                    self.labels.push(label);
                    self.opaque.push(span);
                }
                Block::CodeBlock { .. } | Block::Custom { .. } => self.opaque.push(span),
                Block::ThematicBreak { .. } => {}
            }
        }
    }
}

/// Ordina i tratti e unisce quelli che si toccano o si sovrappongono.
fn merge(spans: &mut Vec<Range<usize>>) {
    spans.sort_by_key(|span| span.start);
    spans.dedup_by(|next, last| {
        let joined = next.start <= last.end;
        if joined {
            last.end = last.end.max(next.end);
        }
        joined
    });
}

/// `at` cade in uno di questi tratti (ordinati e disgiunti)?
fn covers(spans: &[Range<usize>], at: usize) -> bool {
    let after = spans.partition_point(|span| span.start <= at);
    after > 0 && at < spans[after - 1].end
}

/// `spans` tocca il tratto `from..to`?
fn touches(spans: &[Range<usize>], from: usize, to: usize) -> bool {
    let after = spans.partition_point(|span| span.start < to);
    after > 0 && from < spans[after - 1].end
}

/// Quanti a capo il parser ha letto come tali in `inlines`.
fn breaks(inlines: &[Inline]) -> usize {
    inlines
        .iter()
        .map(|inline| match inline {
            Inline::SoftBreak | Inline::HardBreak => 1,
            Inline::Emph(inner)
            | Inline::Strong(inner)
            | Inline::Superscript(inner)
            | Inline::Subscript(inner)
            | Inline::Strikethrough(inner) => breaks(inner),
            Inline::Link { label, .. } => label.as_deref().map_or(0, breaks),
            _ => 0,
        })
        .sum()
}

/// C'è un codice che va a capo con la riga di Windows? Il `\r` gli resta dentro.
fn has_wrapped_code(inlines: &[Inline]) -> bool {
    inlines.iter().any(|inline| match inline {
        Inline::Code(code) => code.contains('\r'),
        Inline::Emph(inner)
        | Inline::Strong(inner)
        | Inline::Superscript(inner)
        | Inline::Subscript(inner)
        | Inline::Strikethrough(inner) => has_wrapped_code(inner),
        Inline::Link { label, .. } => label.as_deref().is_some_and(has_wrapped_code),
        _ => false,
    })
}

/// Dove finisce la riga che comincia a `start`, e dove comincia la prossima.
fn line_end(source: &str, start: usize) -> (usize, usize) {
    let bytes = source.as_bytes();
    let end = source[start..]
        .find(['\n', '\r'])
        .map_or(source.len(), |at| start + at);
    let next = match (bytes.get(end), bytes.get(end + 1)) {
        (None, _) => end,
        (Some(b'\r'), Some(b'\n')) => end + 2,
        _ => end + 1,
    };
    (end, next)
}

/// Le righe intere, senza l'ultimo a capo, che `span` tocca.
fn whole_lines(source: &str, span: &Range<usize>) -> Range<usize> {
    let bytes = source.as_bytes();
    let start = span.start.min(bytes.len());
    let mut last = span.end.clamp(start, bytes.len());
    if last > start && bytes[last - 1] == b'\n' {
        last -= 1;
    }
    let before = bytes[..start].iter().rposition(|b| *b == b'\n');
    let after = bytes[last..]
        .iter()
        .position(|b| matches!(b, b'\n' | b'\r'));
    before.map_or(0, |at| at + 1)..after.map_or(bytes.len(), |at| last + at)
}

/// C'è qualcosa che [`normalize_source`] potrebbe togliere? Si risponde senza
/// chiedere il modello della nota.
fn may_normalize(source: &str) -> bool {
    source.contains("\r\n")
        || source.ends_with([' ', '\t'])
        || source.contains(" \n")
        || source.contains("\t\n")
}

/// Un `\r` da solo il parser non lo legge ovunque come un a capo, e le posizioni
/// che dà non tornano: una nota così non si tocca.
fn has_lone_return(source: &str) -> bool {
    source.matches('\r').count() != source.matches("\r\n").count()
}

/// Fine riga `\n` e niente spazi in coda, dove il parser del formato legge
/// testo. Tutto il resto resta byte per byte: l'a-capo voluto, il codice, l'HTML,
/// le definizioni, un paragrafo in cui un codice o un tag va a capo, e ogni riga
/// di cui non si è sicuri. Il documento che si legge dopo è quello di prima.
fn normalize_source(source: &str, model: &DocumentModel) -> Option<String> {
    if has_lone_return(source) {
        return None;
    }
    let body = model.body_start(source).ok()?.unwrap_or(0);
    let mut layout = Layout::of(model);
    // Un capoverso rientrato sotto una nota a piè di pagina, fuori dal tratto che
    // il parser le dà, è suo o è codice secondo la riga vuota che lo precede:
    // cambiarla sposterebbe del testo.
    let indented_after = |end: &usize| {
        let after = source.get(line_end(source, *end).1..).unwrap_or_default();
        let next = after.lines().find(|line| !line.trim().is_empty());
        next.is_some_and(|line| line.starts_with([' ', '\t']))
    };
    if layout.footnotes.iter().any(indented_after) {
        return None;
    }
    let mut texts = Vec::new();
    for leaf in &layout.leaves {
        let inside = source.get(leaf.span.clone())?;
        if leaf.kind == LeafKind::Cell {
            continue;
        }
        let mut ends = 0;
        let mut at = 0;
        loop {
            let (end, next) = line_end(inside, at);
            if next == end || next >= inside.len() {
                break;
            }
            ends += 1;
            at = next;
        }
        // Un a capo che il parser non rende sta dentro un codice, un tag o un
        // altro pezzo da non toccare; in un titolo conta come uno spazio.
        // Il parser non sa dire dove finisce un capoverso attaccato a una tabella
        // con le righe di Windows.
        let lost = inside.is_empty() && !leaf.inlines.is_empty();
        // La sottolineatura di un titolo sta fuori dal suo testo.
        let underline = leaf.kind == LeafKind::Heading && !inside.starts_with('#');
        if lost
            || has_wrapped_code(leaf.inlines)
            || ends > breaks(leaf.inlines) + usize::from(underline)
        {
            layout.opaque.push(leaf.span.clone());
        } else {
            texts.push(leaf.span.clone());
        }
    }
    // Di un blocco dentro un altro, o mai chiuso, il parser può dare solo
    // l'inizio: ciò che c'è fino al blocco dopo può ancora essere suo.
    for span in &mut layout.opaque {
        let next = layout.starts.partition_point(|start| *start <= span.start);
        span.end = layout.starts.get(next).copied().unwrap_or(source.len());
    }
    merge(&mut layout.opaque);
    merge(&mut texts);

    let mut out = String::with_capacity(source.len());
    let mut at = 0;
    while at < source.len() {
        let (end, next) = line_end(source, at);
        let line = &source[at..end];
        if touches(&layout.opaque, at, next) {
            out.push_str(&source[at..next]);
            at = next;
            continue;
        }
        let trimmed = line.trim_end_matches([' ', '\t']);
        let strip = if at < body {
            false
        } else if trimmed.is_empty() {
            !touches(&layout.containers, at, next)
        } else {
            let last = at + trimmed.len() - 1;
            // Una barra, senza lo spazio, manderebbe a capo.
            !trimmed.ends_with('\\')
                && (covers(&layout.tables, last)
                    || (covers(&texts, last) && !keeps_its_blanks(line, trimmed)))
        };
        out.push_str(if strip { trimmed } else { line });
        if next > end {
            out.push('\n');
        }
        at = next;
    }
    // Il parser cerca la fine del frontmatter con l'a capo di Windows ovunque
    // nella nota: un `---` rimasto così più sotto sposterebbe il confine.
    if out.starts_with("---\n") && out.contains("\n---\r\n") {
        return None;
    }
    (out != source).then_some(out)
}

/// Gli spazi in fondo a `line` (senza, `trimmed`) dicono qualcosa?
fn keeps_its_blanks(line: &str, trimmed: &str) -> bool {
    // L'a-capo voluto.
    if line.ends_with("  ") {
        return true;
    }
    // Un'attività senza testo, qualunque sia il suo segno.
    let mut tail = trimmed.chars().rev();
    if tail.next() == Some(']') && tail.nth(1) == Some('[') {
        return true;
    }
    // Dopo una tabulazione il parser misura male il nome di un'ancora in fondo
    // alla riga: togliere lo spazio la farebbe sparire o accorciare.
    if trimmed.contains('\t') && trimmed.contains('^') {
        return true;
    }
    // `- ` in mezzo a un paragrafo è testo, `-` lo farebbe un titolo.
    let last = trimmed.rsplit([' ', '\t', '>']).next().unwrap_or(trimmed);
    last.chars().all(|c| "-=|:*_+#~`".contains(c))
}

/// Gli indirizzi di altre app che nel vault non hanno un corrispondente, col
/// segno che li accompagna.
const LEGACY_LINKS: [(&str, &str); 2] =
    [("bear://", "[bear-link]"), ("craftdocs://", "[craft-link]")];

fn has_legacy(source: &str) -> bool {
    LEGACY_LINKS
        .iter()
        .any(|(scheme, _)| source.contains(scheme))
}

/// I link `bear://…` e `craftdocs://…` non portano a niente nel vault: accanto
/// a ognuno va un segno che si vede. Il link resta com'è, indirizzo compreso, e
/// chi ha già il segno non ne prende un altro. Solo dove il parser del formato
/// legge un link o del testo: codice, HTML, commenti, frontmatter e definizioni
/// di riferimento restano com'erano, e così i titoli, a cui altre note puntano
/// col loro testo. I riferimenti `((uid))` di Roam restano com'erano.
fn convert_legacy_source(source: &str, model: &DocumentModel) -> Option<String> {
    let layout = Layout::of(model);
    // Se la nota definisce `[bear-link]`, il segno sarebbe un link.
    // Il parser piega le etichette in Unicode: anche `K` (kelvin) è una `k`.
    let taken = |label: &&str| {
        let label = label.to_lowercase();
        LEGACY_LINKS
            .iter()
            .any(|(_, mark)| label == mark.trim_matches(['[', ']']))
    };
    if has_lone_return(source) || layout.labels.iter().any(taken) {
        return None;
    }
    let mut tabs = Vec::new();
    let mut at = 0;
    while at < source.len() {
        let (end, next) = line_end(source, at);
        if source[at..end].contains('\t') {
            tabs.push(at..next);
        }
        at = next;
    }
    merge(&mut tabs);
    let mut marks: Vec<(usize, &str)> = Vec::new();
    for leaf in &layout.leaves {
        if leaf.kind != LeafKind::Heading {
            legacy_links(source, leaf, &tabs, &mut marks);
        }
    }
    marks.retain(|(at, mark)| {
        !covers(&layout.opaque, *at) && !source[*at..].trim_start_matches(' ').starts_with(mark)
    });
    if marks.is_empty() {
        return None;
    }
    marks.sort_by_key(|(at, _)| *at);
    let mut out = String::with_capacity(source.len() + marks.len() * 16);
    let mut from = 0;
    for (at, mark) in marks {
        out.push_str(&source[from..at]);
        out.push(' ');
        out.push_str(mark);
        // `[segno](` e `[segno][` sarebbero un link nuovo.
        if source[at..].starts_with(['(', '[', ':']) {
            out.push(' ');
        }
        from = at;
    }
    out.push_str(&source[from..]);
    Some(out)
}

/// Il segno dell'indirizzo che comincia in testa a `text`.
fn legacy_mark(text: &str) -> Option<&'static str> {
    LEGACY_LINKS
        .iter()
        .find(|(scheme, _)| text.starts_with(scheme))
        .map(|(_, mark)| *mark)
}

/// Gli indirizzi di altre app in `text`: dove cominciano, col loro segno.
fn addresses(text: &str) -> impl Iterator<Item = (usize, &'static str)> + '_ {
    text.match_indices("://").filter_map(|(at, _)| {
        LEGACY_LINKS.iter().find_map(|(scheme, mark)| {
            let start = (at + "://".len()).checked_sub(scheme.len())?;
            text.get(start..)?
                .starts_with(scheme)
                .then_some((start, *mark))
        })
    })
}

/// Ciò che il parser ha letto in un tratto di testo, in ordine.
#[derive(Default)]
struct Read<'a> {
    links: Vec<(&'a LinkTarget, Range<usize>)>,
    /// L'HTML in linea, un tag alla volta.
    html: Vec<Range<usize>>,
    /// I pezzi con un posto nel sorgente (link, tag, HTML, formule): gli
    /// indirizzi lì dentro non sono indirizzi nudi.
    apart: Vec<Range<usize>>,
    /// Gli indirizzi negli altri pezzi: il loro segno, e se sono testo o codice.
    loose: Vec<(&'static str, bool)>,
    /// Quante quadre aperte nel testo restano senza la loro chiusa.
    open: usize,
}

impl<'a> Read<'a> {
    fn read(&mut self, inlines: &'a [Inline]) {
        for inline in inlines {
            match inline {
                Inline::Text(text) => {
                    self.loose
                        .extend(addresses(text).map(|(_, mark)| (mark, true)));
                    self.open = text.bytes().fold(self.open, |open, byte| match byte {
                        b'[' => open + 1,
                        b']' => open.saturating_sub(1),
                        _ => open,
                    });
                }
                Inline::Code(code) => self
                    .loose
                    .extend(addresses(code).map(|(_, mark)| (mark, false))),
                Inline::Emph(inner)
                | Inline::Strong(inner)
                | Inline::Superscript(inner)
                | Inline::Subscript(inner)
                | Inline::Strikethrough(inner) => self.read(inner),
                Inline::Link { target, span, .. } => {
                    self.links.push((target, range(*span)));
                    self.apart.push(range(*span));
                }
                Inline::Custom {
                    custom_kind, span, ..
                } => {
                    if custom_kind == custom_kind::HTML {
                        self.html.push(range(*span));
                    }
                    self.apart.push(range(*span));
                }
                Inline::TagRef { span, .. } => self.apart.push(range(*span)),
                Inline::HardBreak | Inline::SoftBreak => {}
            }
        }
    }
}

/// L'indirizzo, o il nome della pagina, a cui porta un link.
fn target_text(target: &LinkTarget) -> &str {
    match target {
        LinkTarget::Url(target) | LinkTarget::Path(target) => target,
        LinkTarget::Wiki { page, .. } => page,
    }
}

/// `span` è, per intero, il link che porta a `target`? Vale solo se l'indirizzo
/// è scritto lì tale e quale, coi suoi delimitatori.
fn is_whole_link(source: &str, span: &Range<usize>, target: &LinkTarget) -> bool {
    let Some(piece) = source.get(span.clone()) else {
        return false;
    };
    let wiki = matches!(target, LinkTarget::Wiki { .. });
    let target = target_text(target);
    if target.is_empty() {
        return false;
    }
    let bare = piece.strip_prefix('!').unwrap_or(piece);
    let inner = |open: &str, close: &str| bare.strip_prefix(open)?.strip_suffix(close);
    if wiki {
        return inner("[[", "]]").is_some_and(|inner| {
            let rest = inner.trim_start().strip_prefix(target);
            let rest = rest.map(str::trim_start);
            !inner.contains("]]")
                && rest.is_some_and(|rest| rest.is_empty() || rest.starts_with(['|', '#', '^']))
        });
    }
    if piece == target {
        // Fra `<` e `>` l'indirizzo è soltanto l'interno del link.
        return !source[..span.start].ends_with('<');
    }
    if inner("<", ">") == Some(target) {
        return true;
    }
    let Some(inner) = inner("[", ")") else {
        return false;
    };
    let tail = inner
        .rsplit_once(&format!("](<{target}>"))
        .or_else(|| inner.rsplit_once(&format!("]({target}")));
    let Some((_, tail)) = tail else {
        return false;
    };
    let title = tail.trim();
    let quoted = [('"', '"'), ('\'', '\''), ('(', ')')]
        .iter()
        .any(|(open, close)| title.starts_with(*open) && title.ends_with(*close));
    title.is_empty() || (tail.starts_with(char::is_whitespace) && title.len() > 1 && quoted)
}

/// Di quanti byte al più si cercano gli estremi di un link dopo una tabulazione.
const MAX_SHIFT: usize = 32;

/// Dove sta davvero il link che porta a `target` e che il parser ha dato a
/// `span`. Una tabulazione gli fa dare l'inizio e la fine troppo presto, ognuno
/// del suo: vale il primo link intero che si trova da lì in avanti.
fn find_link(source: &str, span: &Range<usize>, target: &LinkTarget) -> Option<Range<usize>> {
    let bytes = source.as_bytes();
    let starts = (span.start..bytes.len().min(span.start + MAX_SHIFT + 1))
        .filter(|at| matches!(bytes[*at], b'[' | b'<' | b'!'))
        .filter(|at| !bytes[..*at].ends_with(b"\\"));
    let ends = (span.end..=bytes.len().min(span.end + MAX_SHIFT))
        .filter(|at| *at > 0 && matches!(bytes[*at - 1], b')' | b'>' | b']'));
    starts
        .flat_map(|start| ends.clone().map(move |end| start..end))
        .filter(|span| span.start < span.end)
        .find(|span| is_whole_link(source, span, target))
}

/// Dove mettere i segni nel tratto di testo `leaf`; `tabs` sono le righe con una
/// tabulazione.
fn legacy_links(
    source: &str,
    leaf: &Leaf<'_>,
    tabs: &[Range<usize>],
    marks: &mut Vec<(usize, &'static str)>,
) {
    // Dopo una tabulazione il parser dà posizioni spostate, anche al capoverso:
    // valgono le righe intere, e ogni pezzo va riconosciuto da ciò che c'è
    // scritto.
    let tabbed = touches(tabs, leaf.span.start, leaf.span.end);
    if tabbed && leaf.kind == LeafKind::Cell {
        return;
    }
    let leaf_span = if tabbed {
        whole_lines(source, &leaf.span)
    } else {
        leaf.span.clone()
    };
    let Some(text) = source
        .get(leaf_span.clone())
        .filter(|text| has_legacy(text))
    else {
        return;
    };
    let mut read = Read::default();
    read.read(leaf.inlines);
    // La quadra del segno chiuderebbe quella rimasta aperta, e un `[[` più sotto
    // cambierebbe senso.
    if read.open > 0 {
        return;
    }
    // Rimessi a posto i link, il resto si riconosce o non si tocca. Con un
    // indirizzo dentro un codice un link trovato lì accanto potrebbe essere suo.
    if tabbed && !read.links.is_empty() {
        if read.apart.len() > read.links.len() || read.loose.iter().any(|(_, text)| !text) {
            return;
        }
        for (target, span) in &mut read.links {
            let Some(found) = find_link(source, span, target) else {
                return;
            };
            *span = found;
        }
        read.links.sort_by_key(|(_, span)| (span.start, span.end));
        if read.links.windows(2).any(|two| two[0].1 == two[1].1) {
            return;
        }
        read.apart = read.links.iter().map(|(_, span)| span.clone()).collect();
    }
    let slice = |span: &Range<usize>| source.get(span.clone()).unwrap_or_default();
    // Un pezzo può non essere dove il parser dice, dopo una tabulazione o dopo un
    // link a pagina su più righe: lì non si tocca niente. Meglio un segno in meno
    // che un indirizzo rotto.
    let placed = |span: &Range<usize>| {
        let piece = slice(span);
        (piece.starts_with(['<', '[', '!']) && piece.ends_with(['>', ']', ')']))
            || !(piece.is_empty() || piece.contains(char::is_whitespace))
    };
    let link_placed = |(target, span): &(&LinkTarget, Range<usize>)| {
        let legacy = legacy_mark(target_text(target)).is_some() && has_legacy(slice(span));
        if legacy {
            is_whole_link(source, span, target)
        } else {
            placed(span)
        }
    };
    let tag_placed = |span: &Range<usize>| {
        let piece = slice(span);
        placed(span) && (!tabbed || (piece.starts_with('<') && piece.ends_with('>')))
    };
    // Formule ed etichette non hanno un testo con cui riconoscerle.
    let others = read.apart.len() - read.links.len() - read.html.len();
    if !read.links.iter().all(link_placed)
        || !read.html.iter().all(tag_placed)
        || (tabbed && others > 0)
    {
        return;
    }
    for (target, span) in &read.links {
        // Un `[testo][id]` porta l'indirizzo nella definizione: resta com'è.
        if let Some(mark) = legacy_mark(target_text(target)).filter(|_| has_legacy(slice(span))) {
            marks.push((span.end, mark));
        }
    }
    // Un `<a href>`: il segno va dopo il link chiuso.
    let mut waiting = None;
    for span in &read.html {
        let tag = slice(span);
        if tag.starts_with("<a ") {
            waiting = tag
                .find(['"', '\''])
                .and_then(|quote| legacy_mark(&tag[quote + 1..]));
        } else if tag == "</a>" {
            marks.extend(waiting.take().map(|mark| (span.end, mark)));
        }
    }
    merge(&mut read.apart);
    let found: Vec<(usize, &str)> = addresses(text)
        .map(|(at, mark)| (leaf_span.start + at, mark))
        .filter(|(at, _)| !covers(&read.apart, *at))
        .collect();
    // Il testo e il codice in linea non dicono dove stanno: si appaiano in
    // ordine agli indirizzi scritti, e se i conti non tornano non si indovina.
    if !found
        .iter()
        .map(|(_, mark)| mark)
        .eq(read.loose.iter().map(|(mark, _)| mark))
    {
        return;
    }
    let mut done = 0;
    for ((at, mark), (_, is_text)) in found.into_iter().zip(&read.loose) {
        // Un indirizzo dentro quello di prima ha già il suo segno.
        if at < done {
            continue;
        }
        let before = source[leaf_span.start..at].chars().next_back();
        if !is_text || before.is_some_and(|c| c.is_alphanumeric() || c == '/') {
            continue;
        }
        let end = at + bare_address(&source[at..leaf_span.end]);
        done = end;
        let after = source[end..leaf_span.end].trim_start_matches(['*', '_', '~', '=']);
        // Dentro un altro pezzo, o fra un grassetto e la parola che gli è
        // attaccata, il segno romperebbe ciò che c'è.
        let breaks = (covers(&read.apart, end) && covers(&read.apart, end - 1))
            || after.starts_with('{')
            || (after.len() < leaf_span.end - end
                && after.starts_with(|c: char| c.is_alphanumeric()));
        if !breaks {
            marks.push((end, mark));
        }
    }
}

/// Quanto è lungo l'indirizzo nudo in testa a `text`: fino allo spazio, senza
/// la punteggiatura della frase né la tonda che chiude un inciso.
fn bare_address(text: &str) -> usize {
    let mut address = &text[..text
        .find(|c: char| c.is_whitespace() || matches!(c, '<' | '>' | '"' | '|' | '[' | ']' | '`'))
        .unwrap_or(text.len())];
    let opened = address.matches('(').count();
    let mut closed = address.matches(')').count();
    while let Some(last) = address.chars().next_back() {
        match last {
            ')' if closed > opened => closed -= 1,
            '.' | ',' | ';' | ':' | '!' | '?' | '\'' | '*' | '_' | '~' | '\\' => {}
            _ => break,
        }
        address = &address[..address.len() - 1];
    }
    address.len()
}

fn whole_edit(source: &str, next: &str) -> EditRequest {
    EditRequest::new(
        Revision::of(source),
        vec![TextEdit::replace(
            Span::new(0, source.len()),
            next.to_string(),
        )],
    )
}

fn run_on_docs(
    docs: &[DocId],
    mode: InvokeMode,
    host: &mut dyn HostApi,
    phrases: &Phrases,
    concerns: impl Fn(&str) -> bool,
    convert: impl Fn(&str, &DocumentModel) -> Option<String>,
) -> Result<CommandOutcome, PluginError> {
    let mut planned: Vec<(DocId, EditRequest)> = Vec::new();
    // Una nota che non si legge non si tocca, e l'esito la nomina col suo
    // errore tipizzato (§23.14) invece di una frase composta qui.
    let mut failures: Vec<Failure> = Vec::new();
    for doc in docs {
        let source = match host.read_document(doc) {
            Ok(s) => s,
            Err(e) => {
                failures.push(Failure::of(doc.clone(), e));
                continue;
            }
        };
        if !concerns(&source) {
            continue;
        }
        let revision = Revision::of(&source);
        let next = host.read_model(doc).and_then(|model| {
            // Il modello si legge dopo: se la nota è cambiata nel frattempo non
            // parla di questo testo.
            if host.document_revision(doc)? == revision {
                Ok(convert(&source, &model))
            } else {
                Err(PluginError::Conflict(strings::about_doc(
                    strings::ERR_DOC_CHANGED,
                    doc,
                )))
            }
        });
        match next {
            Ok(Some(next)) => planned.push((doc.clone(), whole_edit(&source, &next))),
            Ok(None) => {}
            Err(e) => failures.push(Failure::of(doc.clone(), e)),
        }
    }
    if mode.is_dry_run() {
        let summary = counted(
            phrases.plan,
            &[("count", planned.len()), ("total", docs.len())],
        );
        let attempted = planned.len() + failures.len();
        let edits = planned
            .into_iter()
            .map(|(doc, edit)| PlannedEdit::new(doc, edit))
            .collect::<Vec<_>>();
        let plan = CommandPlan::of_edits(summary, edits);
        let done = plan.docs.len();
        return Ok(CommandOutcome::done()
            .with_effect(CommandEffect::Plan(plan))
            .partially(Partial::of(attempted, done, failures)));
    }
    let attempted = planned.len() + failures.len();
    let mut applied: Vec<(DocId, EditRequest)> = Vec::new();
    for (doc, req) in planned {
        match host.apply_edit(&doc, req) {
            Ok(rep) => {
                if !rep.is_empty() {
                    applied.push((doc, rep.inverse()));
                }
            }
            Err(e) => failures.push(Failure::of(doc, e)),
        }
    }
    let notify = if failures.is_empty() {
        counted(phrases.done, &[("count", applied.len())])
    } else {
        counted(
            phrases.partial,
            &[("count", applied.len()), ("failed", failures.len())],
        )
    };
    let partial = Partial::of(attempted, applied.len(), failures);
    let mut outcome = CommandOutcome::notify(notify).partially(partial);
    if !applied.is_empty() {
        let undo = counted(phrases.undo, &[("count", applied.len())]);
        outcome = outcome.undoable(Undo::of_edits(
            undo,
            applied
                .into_iter()
                .map(|(doc, inv)| PlannedEdit::new(doc, inv))
                .collect(),
        ));
    }
    Ok(outcome)
}

pub struct ImportCommands;

impl CommandProvider for ImportCommands {
    fn commands(&self) -> Vec<CommandSpec> {
        vec![
            spec(
                IMPORT_NORMALIZE,
                strings::NORMALIZE_TITLE,
                strings::NORMALIZE_DESC,
            ),
            spec(
                IMPORT_CONVERT_LEGACY,
                strings::CONVERT_TITLE,
                strings::CONVERT_DESC,
            ),
            spec(IMPORT_DEDUPE, strings::DEDUPE_TITLE, strings::DEDUPE_DESC),
        ]
        .into_iter()
        .chain(crate::transfer_commands::specs())
        .collect()
    }

    fn invoke(
        &self,
        command: &str,
        args: serde_json::Value,
        mode: InvokeMode,
        host: &mut dyn HostApi,
    ) -> Result<CommandOutcome, PluginError> {
        if crate::transfer_commands::specs()
            .iter()
            .any(|spec| spec.id == command)
        {
            return crate::transfer_commands::invoke(command, args, mode, host);
        }
        let spec = self
            .commands()
            .into_iter()
            .find(|c| c.id == command)
            .ok_or_else(|| PluginError::UnknownCommand(command.to_string().into()))?;
        fub_abi::command::validate_params(command, &spec.params, &args)?;
        let a = Args::new(&args);
        match command {
            IMPORT_NORMALIZE => {
                let docs = target_docs(&a, host)?;
                run_on_docs(
                    &docs,
                    mode,
                    host,
                    &NORMALIZE,
                    may_normalize,
                    normalize_source,
                )
            }
            IMPORT_CONVERT_LEGACY => {
                let docs = target_docs(&a, host)?;
                run_on_docs(
                    &docs,
                    mode,
                    host,
                    &CONVERT,
                    has_legacy,
                    convert_legacy_source,
                )
            }
            IMPORT_DEDUPE => {
                // Repeatable re-imports: group by the source fields of the
                // frontmatter (`source_key`); later duplicates of an identical hash plan a
                // skip (reported), differing hashes plan nothing (conflict
                // policy decides at import time, not here).
                let docs = target_docs(&a, host)?;
                let mut seen: std::collections::BTreeMap<String, DocId> =
                    std::collections::BTreeMap::new();
                let mut dups: Vec<DocId> = Vec::new();
                // Quante si sono guardate davvero: una nota illeggibile no.
                let mut read = 0;
                for doc in &docs {
                    let Ok(source) = host.read_document(doc) else {
                        continue;
                    };
                    read += 1;
                    let key = source_key(&source).unwrap_or_else(|| doc.to_string());
                    if let Some(_first) = seen.get(&key) {
                        dups.push(doc.clone());
                    } else {
                        seen.insert(key, doc.clone());
                    }
                }
                let counts = [("count", dups.len()), ("total", read)];
                if mode.is_dry_run() {
                    let mut plan = CommandPlan {
                        summary: counted(strings::DEDUPE_PLAN, &counts),
                        docs: dups.clone(),
                        edits: Vec::new(),
                    };
                    plan.docs.sort();
                    plan.docs.dedup();
                    return Ok(CommandOutcome::done().with_effect(CommandEffect::Plan(plan)));
                }
                Ok(CommandOutcome::notify(counted(
                    strings::DEDUPE_DONE,
                    &counts,
                )))
            }
            other => Err(PluginError::UnknownCommand(other.to_string().into())),
        }
    }
}

fn source_key(source: &str) -> Option<String> {
    let mut file = None;
    let mut row = None;
    let mut sha = None;
    let mut id = None;
    let mut entry = None;
    let mut in_fm = false;
    let mut first = true;
    for line in source.lines() {
        if first && line == "---" {
            in_fm = true;
            first = false;
            continue;
        }
        first = false;
        if in_fm && (line == "---" || line == "...") {
            break;
        }
        if in_fm {
            if let Some((k, v)) = line.split_once(':') {
                match k.trim() {
                    "source_file" => file = Some(v.trim().to_string()),
                    "source_row" => row = Some(v.trim().to_string()),
                    "source_sha" => sha = Some(v.trim().to_string()),
                    "source_id" => id = Some(v.trim().to_string()),
                    "source_entry" => entry = Some(v.trim().to_string()),
                    _ => {}
                }
            }
        }
    }
    // Pages of one source share its name: what tells them apart is the row, the
    // hash or the id, whichever the importer wrote. A name alone proves nothing.
    // Notes of one JSON file share its hash too: `source_entry` counts them.
    if row.is_none() && sha.is_none() && id.is_none() {
        return None;
    }
    let part = |value: Option<String>| value.unwrap_or_default();
    Some(format!(
        "{}|{}|{}|{}|{}",
        file?,
        part(row),
        part(sha),
        part(id),
        part(entry)
    ))
}

#[cfg(test)]
#[path = "normalize_tests.rs"]
mod tests;
