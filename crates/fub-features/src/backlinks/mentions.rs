//! **Che cos'è una menzione**, e il comando che la collega.
//!
//! Una menzione è il nome di una nota (o un suo alias) scritto **in prosa**: in
//! un paragrafo, un titolo, una cella, come parola intera. Non lo è il testo che
//! sta già dentro un collegamento (`[[Progetti/Alpha|Alfa]]`), dentro il codice
//! (`` `_index` ``, un blocco recintato), in un indirizzo scritto nudo
//! (`https://sito.it/Alpha`), in un tag, in una formula, in un commento o nel frontmatter:
//! collegarlo vorrebbe dire scrivere un link dentro un link o dentro il codice,
//! e il documento si rovina (`_[[[[index]]]]`).
//!
//! La regola sta qui una volta sola, e la usano tutti quelli che ne hanno
//! bisogno: le due liste del pannello (menzioni entranti e uscenti) e il
//! comando [`MENTION_LINK`], che la ricontrolla sul testo attuale prima di
//! scrivere. La struttura viene dal modello del formato (blocchi, link, tag
//! con i loro span); dal sorgente si leggono i due pezzi di sintassi di cui il
//! modello non dice la posizione: il codice in linea (le coppie di apici inversi
//! della stessa lunghezza, come le legge CommonMark) e gli indirizzi nudi, che
//! la Lettura mostra come link.
//!
//! Il collegamento è un comando, e non una scrittura della vista, perché un
//! comando dichiara il proprio inverso: la conversione è **una** voce della
//! pila delle operazioni, e «Annulla l'ultima operazione» la disfa in un passo.

use fub_abi::command::{
    Args, CommandEffect, CommandOutcome, CommandPlan, CommandReach, CommandScope, CommandSpec,
    InvokeMode, ParamKind, ParamSpec, PlannedEdit, Undo,
};
use fub_abi::edit::{EditRequest, Revision, TextEdit};
use fub_abi::error::PluginError;
use fub_abi::model::{canonical_anchor, custom_kind, Block, DocId, DocumentModel, Inline, Span};
use fub_abi::options::source::PROSE;
use fub_abi::rules::composition::is_accent;
use fub_abi::text::{Arg, Text};
use fub_abi::traits::{CommandProvider, HostApi};

/// Collega una menzione non collegata: la parola resta, diventa un link.
pub const MENTION_LINK: &str = "mention.link";

pub(super) const A_DOC: &str = "doc";
pub(super) const A_TARGET: &str = "target";
pub(super) const A_MENTION: &str = "mention";
pub(super) const A_START: &str = "start";
pub(super) const A_END: &str = "end";
pub(super) const A_REVISION: &str = "revision";

pub(super) const N_LINKED: &str = "mention.n_linked";
pub(super) const P_LINK: &str = "mention.p_link";
pub(super) const U_LINK: &str = "mention.u_link";
pub(super) const E_CHANGED: &str = "mention.e_changed";
pub(super) const E_NOT_A_MENTION: &str = "mention.e_not_a_mention";
pub(super) const E_ARGS: &str = "mention.e_args";

/// Le parti di un sorgente in cui una parola è prosa, in byte, ordinate e
/// disgiunte.
#[derive(Debug, Default)]
pub(super) struct Prose {
    ranges: Vec<(usize, usize)>,
    /// Le celle di tabella.
    cells: Vec<Span>,
}

impl Prose {
    /// La prosa di `source`, il testo da cui `model` è stato letto.
    ///
    /// Le foglie sono i blocchi che portano testo in linea (paragrafi, titoli,
    /// celle), dentro liste, citazioni e blocchi personalizzati che ne hanno;
    /// da ciascuna si tolgono i link, i tag, i nodi in linea personalizzati
    /// (le formule), il codice in linea e gli indirizzi nudi. Il frontmatter,
    /// i blocchi di codice e ciò che il modello non porta come testo restano
    /// fuori da sé. Uno span del modello che non cade in `source` non è prosa:
    /// il modello non è di questo testo, e meglio nessuna menzione che una
    /// sbagliata.
    pub(super) fn of(model: &DocumentModel, source: &str) -> Self {
        let mut leaves = Vec::new();
        let mut cells = Vec::new();
        let mut excluded: Vec<Span> = model.links.iter().map(|link| link.span).collect();
        for block in &model.body {
            walk_block(block, source, &mut leaves, &mut cells, &mut excluded);
        }
        // L'id di un blocco (`^riunione`) è il suo nome, non una parola della frase.
        excluded.extend(model.anchors.iter().map(|anchor| anchor.marker));
        leaves.extend(&cells);
        let mut ranges = Vec::new();
        for leaf in leaves {
            let Some(text) = source.get(leaf.start..leaf.end) else {
                continue;
            };
            let mut cuts: Vec<(usize, usize)> = excluded
                .iter()
                .filter(|span| span.start < leaf.end && span.end > leaf.start)
                .map(|span| (span.start.max(leaf.start), span.end.min(leaf.end)))
                .collect();
            cuts.extend(code_spans(text, leaf.start));
            cuts.sort_unstable();
            let comments = comments(text, leaf.start, &cuts);
            cuts.extend(comments);
            cuts.extend(bare_addresses(text, leaf.start));
            cuts.sort_unstable();
            let mut at = leaf.start;
            for (start, end) in cuts {
                if start > at {
                    ranges.push((at, start));
                }
                at = at.max(end);
            }
            if at < leaf.end {
                ranges.push((at, leaf.end));
            }
        }
        ranges.sort_unstable();
        Prose { ranges, cells }
    }

    /// Il byte `at` sta in una cella di tabella.
    fn in_cell(&self, at: usize) -> bool {
        self.cells
            .iter()
            .any(|cell| cell.start <= at && at < cell.end)
    }

    /// `source[start..end]` è una menzione: sta tutta nella prosa ed è una
    /// parola intera (prima e dopo, niente lettere né cifre, e dopo niente
    /// accento scritto come segno a parte: «Caffe» non è «Caffè»). Dopo una
    /// `[`, una barra rovescia o un `!` non lo è: il link si leggerebbe con quel
    /// segno (`[[[riunione]]]`, `\[[riunione]]`, `![[riunione]]`) e non sarebbe
    /// più un link, o mostrerebbe la nota intera.
    pub(super) fn is_mention(&self, source: &str, start: usize, end: usize) -> bool {
        if start >= end || source.get(start..end).is_none() {
            return false;
        }
        let inside = match self.ranges.partition_point(|&(s, _)| s <= start) {
            0 => false,
            i => end <= self.ranges[i - 1].1,
        };
        let word = |c: Option<char>| c.is_some_and(char::is_alphanumeric);
        let before = source[..start].chars().next_back();
        let after = source[end..].chars().next();
        inside
            && !word(before)
            && !matches!(before, Some('[' | '\\' | '!'))
            && !word(after)
            && !after.is_some_and(is_accent)
    }

    /// Le menzioni di `name` in `source`, come span in byte.
    pub(super) fn mentions<'a>(
        &'a self,
        source: &'a str,
        name: &'a str,
    ) -> impl Iterator<Item = (usize, usize)> + 'a {
        source
            .match_indices(name)
            .map(move |(start, _)| (start, start + name.len()))
            .filter(move |&(start, end)| self.is_mention(source, start, end))
    }
}

/// Il marcatore dell'id scritto in coda al testo di un blocco. Quelli del
/// documento stanno già in `model.anchors`; quelli dentro una nota a piè di
/// pagina che nessuno cita no, perché non sono un posto dove arrivare.
fn own_marker(source: &str, span: Span, id: &str) -> Option<Span> {
    let text = source.get(span.start..span.end)?;
    let at = text.rfind('^')?;
    let written = text[at + 1..].split_whitespace().next()?;
    (canonical_anchor(written) == canonical_anchor(id))
        .then(|| Span::new(span.start + at, span.start + at + 1 + written.len()))
}

fn walk_block(
    block: &Block,
    source: &str,
    leaves: &mut Vec<Span>,
    cells: &mut Vec<Span>,
    excluded: &mut Vec<Span>,
) {
    match block {
        Block::Heading {
            inlines,
            span,
            explicit_anchor: id,
            ..
        }
        | Block::Paragraph {
            inlines,
            span,
            anchor: id,
            ..
        } => {
            leaves.push(*span);
            excluded.extend(id.as_deref().and_then(|id| own_marker(source, *span, id)));
            walk_inlines(inlines, excluded);
        }
        Block::List { items, .. } => {
            for item in items {
                for block in &item.blocks {
                    walk_block(block, source, leaves, cells, excluded);
                }
            }
        }
        Block::Quote { blocks, .. } | Block::Custom { blocks, .. } => {
            for block in blocks {
                walk_block(block, source, leaves, cells, excluded);
            }
        }
        Block::Table { head, rows, .. } => {
            for cell in head.iter().chain(rows).flat_map(|row| &row.cells) {
                cells.push(cell.span);
                walk_inlines(&cell.inlines, excluded);
            }
        }
        Block::CodeBlock { .. }
        | Block::ThematicBreak { .. }
        | Block::ReferenceDefinition { .. } => {}
    }
}

fn walk_inlines(inlines: &[Inline], excluded: &mut Vec<Span>) {
    for inline in inlines {
        match inline {
            // Li fanno le regole di `blocks.rs` dopo la lettura, e il loro span è
            // quello di tutto il blocco: toglierlo toglierebbe la frase intera. I
            // commenti li trova `comments`, le parole evidenziate sono prosa.
            Inline::Custom { custom_kind, .. }
                if matches!(
                    custom_kind.as_str(),
                    custom_kind::COMMENT | custom_kind::HIGHLIGHT
                ) => {}
            Inline::Link { span, .. }
            | Inline::TagRef { span, .. }
            | Inline::Custom { span, .. } => excluded.push(*span),
            Inline::Emph(children)
            | Inline::Strong(children)
            | Inline::Superscript(children)
            | Inline::Strikethrough(children)
            | Inline::Subscript(children) => walk_inlines(children, excluded),
            Inline::Text(_) | Inline::Code(_) | Inline::HardBreak | Inline::SoftBreak => {}
        }
    }
}

/// Il codice in linea di `text` (che comincia al byte `base` del sorgente):
/// una fila di N apici inversi apre, la prima fila di esattamente N chiude, e
/// una fila senza chiusura è testo. Fuori dal codice una barra rovescia toglie
/// il significato al carattere dopo; dentro no.
fn code_spans(text: &str, base: usize) -> Vec<(usize, usize)> {
    let bytes = text.as_bytes();
    let run = |from: usize| bytes[from..].iter().take_while(|&&b| b == b'`').count();
    let mut out = Vec::new();
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'\\' => i += 2,
            b'`' => {
                let open = run(i);
                let mut j = i + open;
                let mut close = None;
                while j < bytes.len() {
                    if bytes[j] == b'`' {
                        let n = run(j);
                        if n == open {
                            close = Some(j + n);
                            break;
                        }
                        j += n;
                    } else {
                        j += 1;
                    }
                }
                match close {
                    Some(end) => {
                        out.push((base + i, base + end));
                        i = end;
                    }
                    None => i += open,
                }
            }
            _ => i += 1,
        }
    }
    out
}

/// I commenti `%%…%%` di `text` (che comincia al byte `base` del sorgente),
/// segni compresi: ciò che l'autore scrive per sé non è una frase della nota. Il
/// modello non dice dove sta un commento, e lo porta solo quando sta tutto in un
/// testo: lo dicono i segni. Dentro ciò che testo non è (`skip`, in ordine:
/// codice, formule, link) e sotto un escape `%%` non è un segno; uno senza
/// compagno non toglie niente. Un messaggio dell'archivio delle discussioni che
/// finisce per `%` si chiude con `%\%%` (`docs/reference/note-conventions.md`).
fn comments(text: &str, base: usize, skip: &[(usize, usize)]) -> Vec<(usize, usize)> {
    let bytes = text.as_bytes();
    let mut skip = skip.iter().peekable();
    let mut out = Vec::new();
    let mut open = None;
    let mut i = 0;
    while i < bytes.len() {
        if let Some(&(_, end)) = skip.next_if(|&&(start, _)| start <= base + i) {
            i = i.max(end - base);
        } else if bytes[i] == b'\\' {
            let archive = open.filter(|&start| {
                let message = &text[start - base + 2..];
                bytes[i - 1] == b'%'
                    && bytes[i + 1..].starts_with(b"%%")
                    && (message.starts_with('>') || message.starts_with("fub:"))
            });
            i += 2;
            if let Some(start) = archive {
                i += 1;
                out.push((start, base + i));
                open = None;
            }
        } else if bytes[i..].starts_with(b"%%") {
            i += 2;
            match open.take() {
                Some(start) => out.push((start, base + i)),
                None => open = Some(base + i - 2),
            }
        } else {
            i += 1;
        }
    }
    out
}

/// Gli indirizzi scritti nudi in `text` (che comincia al byte `base` del
/// sorgente): `schema://…`, `mailto:…`, `www.…` dal loro inizio fino allo
/// spazio o a un `<`, e la parola che contiene una mail. Un po' più largo dei
/// link della Lettura apposta: una menzione in meno costa un gesto, una dentro
/// un indirizzo lo rompe.
fn bare_addresses(text: &str, base: usize) -> Vec<(usize, usize)> {
    let mut out = Vec::new();
    let mut at = 0;
    for word in text.split(|c: char| c.is_whitespace() || matches!(c, '<' | '>')) {
        if let Some(start) = address_start(word) {
            out.push((base + at + start, base + at + word.len()));
        }
        // Un separatore può essere lungo più di un byte (uno spazio unificatore).
        at += word.len();
        at += text[at..].chars().next().map_or(0, char::len_utf8);
    }
    out
}

/// Dove comincia l'indirizzo nella parola `word`, se c'è.
fn address_start(word: &str) -> Option<usize> {
    let after = |at: usize| word[at..].chars().next().is_some_and(char::is_alphanumeric);
    let scheme = word.match_indices("://").find_map(|(at, sign)| {
        let start = word[..at]
            .rfind(|c: char| !(c.is_ascii_alphanumeric() || matches!(c, '+' | '-' | '.')))
            .map_or(0, |i| {
                i + word[i..].chars().next().map_or(1, char::len_utf8)
            });
        (start < at && word.len() > at + sign.len()).then_some(start)
    });
    let prefix = ["www.", "mailto:"].into_iter().filter_map(|sign| {
        // Il segno vale con qualunque maiuscola (`WWW.`).
        let mut windows = word.as_bytes().windows(sign.len()).enumerate();
        windows.find_map(|(at, seen)| {
            (seen.eq_ignore_ascii_case(sign.as_bytes())
                && after(at + sign.len())
                && !word[..at]
                    .chars()
                    .next_back()
                    .is_some_and(char::is_alphanumeric))
            .then_some(at)
        })
    });
    let mail = word.match_indices('@').find_map(|(at, _)| {
        let start = word[..at]
            .rfind(|c: char| !(c.is_alphanumeric() || matches!(c, '+' | '-' | '.' | '_')))
            .map_or(0, |i| {
                i + word[i..].chars().next().map_or(1, char::len_utf8)
            });
        let host = word[at + 1..].find('.').map(|dot| at + 1 + dot);
        (start < at && after(at + 1) && host.is_some_and(|dot| after(dot + 1))).then_some(start)
    });
    scheme.into_iter().chain(prefix).chain(mail).min()
}

/// I nomi che si cercano di una nota: il suo e i suoi alias, una volta l'uno,
/// il suo per primo.
pub(super) fn names(doc: &DocId, aliases: Vec<String>) -> Vec<String> {
    let mut seen = std::collections::BTreeSet::new();
    std::iter::once(doc.page_name().to_string())
        .chain(aliases)
        .filter(|name| !name.is_empty() && seen.insert(name.clone()))
        .collect()
}

/// Quanti nomi di una nota si cercano al più.
pub(super) const MAX_NAMES: usize = 32;

/// Il comando che collega una menzione.
pub struct MentionCommands;

impl CommandProvider for MentionCommands {
    fn commands(&self) -> Vec<CommandSpec> {
        vec![
            CommandSpec::new(MENTION_LINK, Text::key(format!("{MENTION_LINK}.title")))
                .describing(Text::key(format!("{MENTION_LINK}.desc")))
                .with_param(parameter(A_DOC, ParamKind::Document).required())
                .with_param(parameter(A_TARGET, ParamKind::Document).required())
                .with_param(parameter(A_MENTION, ParamKind::Text).required())
                .with_param(parameter(A_START, ParamKind::Number).required())
                .with_param(parameter(A_END, ParamKind::Number).required())
                .with_param(parameter(A_REVISION, ParamKind::Text).required())
                .with_scope(CommandScope::writing(CommandReach::Document)),
        ]
    }

    fn invoke(
        &self,
        command: &str,
        args: serde_json::Value,
        mode: InvokeMode,
        host: &mut dyn HostApi,
    ) -> Result<CommandOutcome, PluginError> {
        match command {
            MENTION_LINK => link_mention(Args::new(&args), mode, host),
            other => Err(PluginError::UnknownCommand(other.to_string().into())),
        }
    }
}

fn parameter(name: &str, kind: ParamKind) -> ParamSpec {
    ParamSpec::new(
        name,
        Text::key(format!("{MENTION_LINK}.{name}.title")),
        kind,
    )
    .describing(Text::key(format!("{MENTION_LINK}.{name}.desc")))
}

/// Un offset in byte da un numero JSON: intero e non negativo, o niente.
fn offset(value: Option<f64>) -> Option<usize> {
    value
        .filter(|n| n.is_finite() && *n >= 0.0 && n.fract() == 0.0 && *n <= usize::MAX as f64)
        .map(|n| n as usize)
}

/// Collega la menzione `mention` che sta in `doc` fra `start` e `end`, letta
/// alla revisione `revision`, alla nota `target`.
///
/// Non scrive niente se la nota non è più quella letta, se in quel punto non
/// c'è più quel testo, o se quel testo non è (più) una menzione: già dentro un
/// collegamento, nel codice, a metà di una parola. Il controllo e la scrittura
/// stanno nello stesso passo: l'edit porta la revisione letta, e l'host lo
/// rifiuta se il file cambia ancora nel mezzo.
fn link_mention(
    args: Args<'_>,
    mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    let bad = || PluginError::BadArgs(Text::key(E_ARGS));
    let doc = args.document(A_DOC).ok_or_else(bad)?;
    let target = args.document(A_TARGET).ok_or_else(bad)?;
    let mention = args
        .text(A_MENTION)
        .filter(|m| !m.is_empty())
        .ok_or_else(bad)?;
    let start = offset(args.number(A_START)).ok_or_else(bad)?;
    let end = offset(args.number(A_END)).ok_or_else(bad)?;
    let expected = Revision::new(args.text(A_REVISION).ok_or_else(bad)?);
    // Si sostituisce una parola: ha senso solo in un sorgente in prosa. Come
    // si scrive il link lo decide il formato della nota.
    crate::formats::require(host, &doc, PROSE)?;
    let changed = || {
        PluginError::Conflict(Text::message(
            E_CHANGED,
            vec![Arg::text(A_DOC, doc.as_str())],
        ))
    };
    if host.document_revision(&doc)? != expected {
        return Err(changed());
    }
    let source = host.read_document(&doc)?;
    let model = host.read_model(&doc)?;
    // Testo e modello devono essere della revisione letta: uno dei due più
    // nuovo direbbe che la menzione c'è dove non c'è più.
    if host.document_revision(&doc)? != expected || source.get(start..end) != Some(mention) {
        return Err(changed());
    }
    let prose = Prose::of(&model, &source);
    if !prose.is_mention(&source, start, end) {
        return Err(PluginError::Conflict(Text::message(
            E_NOT_A_MENTION,
            vec![Arg::text(A_MENTION, mention)],
        )));
    }
    // La parola resta quella che si leggeva: si collega, non si riscrive. Il
    // riferimento è il più corto che porta davvero alla nota, e se la parola
    // è scritta altrimenti (un alias) resta come testo del link.
    let reference = crate::formats::link_reference(host, &target)?;
    let link = crate::formats::link_text(
        host,
        &doc,
        &crate::formats::wikilink(&reference, Some(mention), false),
    )?;
    let link = if prose.in_cell(start) {
        crate::formats::in_table_cell(&link)
    } else {
        link
    };
    let request = EditRequest::new(
        expected,
        vec![TextEdit::replace(Span::new(start, end), link)],
    );
    let about = |key: &str| {
        Text::message(
            key,
            vec![
                Arg::text(A_MENTION, mention),
                Arg::text(A_DOC, doc.as_str()),
            ],
        )
    };
    if mode.is_dry_run() {
        return Ok(
            CommandOutcome::done().with_effect(CommandEffect::Plan(CommandPlan::of_edits(
                about(P_LINK),
                vec![PlannedEdit::new(doc, request)],
            ))),
        );
    }
    let report = host.apply_edit(&doc, request)?;
    let undo = Undo::of_edits(
        about(U_LINK),
        vec![PlannedEdit::new(doc.clone(), report.inverse())],
    );
    Ok(CommandOutcome::notify(about(N_LINKED)).undoable(undo))
}

#[cfg(test)]
mod tests {
    use super::*;
    use fub_abi::command::UndoStep;
    use fub_abi::format::ParseContext;
    use fub_abi::model::DocId;
    use fub_abi::traits::{VaultRead, VaultWrite};
    use fub_abi::FormatProvider;
    use fub_sdk::testing::MemoryHost;

    /// Il modello come lo dà il kernel: la lettura e poi le regole di
    /// `blocks.rs`, i cui nodi hanno lo span di tutto il blocco.
    fn model(source: &str) -> DocumentModel {
        let ctx = ParseContext::obsidian("nota.md");
        let mut model = fub_format_markdown::MarkdownProvider::new()
            .parse(&source.into(), &ctx)
            .expect("si legge");
        let mut rules = fub_kernel::SyntaxRegistry::new();
        rules
            .register(Box::new(crate::blocks::CommentRule))
            .expect("si registra");
        rules
            .register(Box::new(crate::blocks::HighlightRule))
            .expect("si registra");
        rules.apply(&mut model, &ctx, "markdown");
        model
    }

    fn prose(source: &str) -> Prose {
        Prose::of(&model(source), source)
    }

    fn found(source: &str, name: &str) -> Vec<String> {
        let prose = prose(source);
        prose
            .mentions(source, name)
            .map(|(start, end)| format!("{start}:{}", &source[start..end]))
            .collect()
    }

    /// Un indirizzo scritto nudo è un collegamento già da sé: «Collega» su un
    /// suo pezzo lo spezzerebbe. Vale anche in una cella, e per una mail.
    #[test]
    fn a_bare_address_is_not_prose() {
        for source in [
            "Vedi https://sito.it/Alpha/doc per il resto.\n",
            "Vedi (www.sito.it/Alpha).\n",
            "Vedi **HTTPS://sito.it/?q=Alpha&b=1**.\n",
            "Vedi <https://sito.it/Alpha>.\n",
            "Vedi obsidian://open?file=Alpha.\n",
            "Scrivi a Alpha@sito.it o a mailto:x@Alpha.it.\n",
            "Vedi WWW.sito.it/Alpha, o Www.Alpha.it.\n",
            "Vedi MAILTO:Alpha@localhost.\n",
            "| a | b |\n| --- | --- |\n| https://sito.it/Alpha | x |\n",
        ] {
            assert!(found(source, "Alpha").is_empty(), "{source}");
        }
        for (source, at) in [
            ("https://sito.it/Alpha e Alpha dopo\n", "24:Alpha"),
            ("Alpha: https://sito.it\n", "0:Alpha"),
            ("Alpha(https://sito.it)\n", "0:Alpha"),
            ("Le www. e Alpha, @Alpha no\n", "10:Alpha"),
            ("sito.it/Alpha\n", "8:Alpha"),
            ("tra // e Alpha :// niente\n", "9:Alpha"),
        ] {
            assert_eq!(found(source, "Alpha")[0], at, "{source}");
        }
    }

    /// IMP-102: il testo dentro un collegamento non è una menzione, né il
    /// percorso né l'alias; quello fuori sì.
    #[test]
    fn the_text_inside_a_link_is_not_a_mention() {
        let source = "Collegamenti: [[Progetti/Alpha|Alfa]] e Alfa, poi [Alpha](Alpha.md).\n";
        assert_eq!(found(source, "Alfa"), ["40:Alfa"]);
        assert!(found(source, "Alpha").is_empty());
    }

    /// IMP-104: una menzione già convertita non lo è più, e non si riconverte.
    #[test]
    fn a_converted_mention_is_no_longer_a_mention() {
        assert_eq!(found("vedi index qui\n", "index"), ["5:index"]);
        assert!(found("vedi [[index]] qui\n", "index").is_empty());
        assert!(found("vedi [[index|index]] qui\n", "index").is_empty());
    }

    /// IMP-105: il codice, in linea o recintato, non è prosa.
    #[test]
    fn the_text_inside_code_is_not_a_mention() {
        let source =
            "# La pagina è `_index`\n\nUn `` doppio `index` `` e index.\n\n```\nindex\n```\n";
        let at = source.rfind("index.").unwrap();
        assert_eq!(found(source, "index"), [format!("{at}:index")]);
        // Un apice senza chiusura è testo, e la parola dopo resta prosa.
        assert_eq!(found("un ` solo e index\n", "index"), ["12:index"]);
        // Un apice scritto con la barra non apre il codice.
        assert_eq!(found("\\`index`\n", "index"), ["2:index"]);
    }

    /// Una parola dentro un'altra non è una menzione; frontmatter, tag e
    /// formule nemmeno.
    /// Ciò che l'autore scrive per sé non è una frase della nota, nemmeno quando
    /// un grassetto o un a capo spezzano il commento.
    #[test]
    fn the_text_inside_a_comment_is_not_a_mention() {
        for hidden in [
            "%%riunione%%",
            "a %%la riunione di ieri%% b",
            "a %%b **c** riunione%% d",
            "a %%b\nriunione%% c",
            "%%a `%%` riunione%% b",
            "$100%%$ e %%b **c** riunione%% d",
            "[a](https://sito.it/%%) e %%b **c** riunione%% d",
            "%%fub:risolto 2026-11-16 14:02: sconto 10%\\%%\n%%> @Luca: **ok** riunione%%",
        ] {
            assert_eq!(found(hidden, "riunione"), Vec::<String>::new(), "{hidden}");
        }
        for (shown, at) in [
            ("%%a%% riunione %%b%%", 6),
            ("sconto 100%% riunione", 13),
            ("`%%` riunione `%%`", 5),
            ("\\%%a riunione %%b%%", 5),
            ("$100%%$ alla riunione vale $50%%$.", 13),
            (
                "[a](https://sito.it/%%) riunione [b](https://sito.it/%%)",
                24,
            ),
        ] {
            assert_eq!(
                found(shown, "riunione"),
                [format!("{at}:riunione")],
                "{shown}"
            );
        }
    }

    /// Le parole evidenziate sono della frase, e un'evidenziazione non toglie
    /// quelle accanto.
    #[test]
    fn highlighted_words_are_prose() {
        for (source, at) in [
            ("==giallo== e riunione", 13),
            ("la ==riunione== di ieri", 5),
            ("# ==Titolo== riunione", 13),
        ] {
            assert_eq!(
                found(source, "riunione"),
                [format!("{at}:riunione")],
                "{source}"
            );
        }
        let table = "| a |\n|---|\n| ==x== riunione |\n";
        assert_eq!(found(table, "riunione").len(), 1);
    }

    /// Il link scritto dopo una `[` o una barra rovescia non sarebbe un link, e
    /// dopo un `!` mostrerebbe la nota intera.
    #[test]
    fn a_name_after_a_bracket_or_a_backslash_is_not_a_mention() {
        for held in [
            "[riunione]",
            "[riunione di ieri]",
            "a \\riunione",
            "Ecco!riunione",
        ] {
            assert_eq!(found(held, "riunione"), Vec::<String>::new(), "{held}");
        }
        assert_eq!(found("[la riunione]", "riunione"), ["4:riunione"]);
        assert_eq!(found("- [ ] riunione", "riunione"), ["6:riunione"]);
    }

    #[test]
    fn a_mention_is_a_whole_word_in_the_body() {
        assert!(found("reindexing\n", "index").is_empty());
        assert_eq!(
            found("l'index, e (index)\n", "index"),
            ["2:index", "12:index"]
        );
        let source = "---\naliases: [Alfa]\n---\n#Alfa e $Alfa$ e Alfa\n";
        let at = source.rfind("Alfa").unwrap();
        assert_eq!(found(source, "Alfa"), [format!("{at}:Alfa")]);
    }

    /// L'id di un blocco è il nome con cui altre note lo citano: collegarlo lo
    /// toglierebbe, e i collegamenti al blocco non porterebbero più lì.
    #[test]
    fn the_id_of_a_block_is_not_a_mention() {
        let source = "Parlato alla riunione. ^riunione\n\n- la riunione ^riunione\n";
        let at = source.rfind("riunione ^").unwrap();
        assert_eq!(
            found(source, "riunione"),
            ["13:riunione".to_owned(), format!("{at}:riunione")]
        );
        // Anche in una nota a piè di pagina che nessuno cita.
        for source in [
            "[^1]: parlato qui ^riunione\n",
            "[^1]: # Titolo ^Riunione\n",
            "[^1]: Titolo ^riunione\n    ===\n",
        ] {
            assert!(found(source, "riunione").is_empty(), "{source}");
            assert!(found(source, "Riunione").is_empty(), "{source}");
        }
        assert_eq!(
            found("[^1]: la riunione ^riunione\n", "riunione"),
            ["9:riunione"]
        );
    }

    /// Un accento scritto come segno a parte è della parola che segna.
    #[test]
    fn a_combining_accent_belongs_to_the_word() {
        assert!(found("il Caffe\u{301} qui\n", "Caffe").is_empty());
        assert_eq!(found("il Caffe qui\n", "Caffe"), ["3:Caffe"]);
    }

    /// Il nome dentro un tag HTML o un commento HTML non si legge nella nota.
    #[test]
    fn the_text_inside_an_html_tag_is_not_a_mention() {
        for hidden in [
            "un <span title=\"Alpha\">nome</span> qui\n",
            "un <!-- Alpha --> qui\n",
            "<div class=\"Alpha\">\nx\n</div>\n",
            "vedi[^Alpha]\n\n[^Alpha]: nota\n",
        ] {
            assert!(found(hidden, "Alpha").is_empty(), "{hidden}");
        }
        assert_eq!(found("un <b>Alpha</b>\n", "Alpha"), ["6:Alpha"]);
    }

    /// Le liste, le citazioni e le tabelle sono prosa.
    #[test]
    fn lists_quotes_and_tables_are_prose() {
        let source = "- Alpha\n\n> Alpha\n\n| a |\n|---|\n| Alpha |\n";
        assert_eq!(found(source, "Alpha").len(), 3);
    }

    fn note(source: &str) -> MemoryHost {
        MemoryHost::new()
            .with_document("nota.md", source)
            .with_model("nota.md", model(source))
    }

    fn revision(host: &MemoryHost) -> String {
        host.document_revision(&DocId::new("nota.md"))
            .expect("revisione")
            .as_str()
            .to_string()
    }

    fn link(
        host: &mut MemoryHost,
        mention: &str,
        start: usize,
        revision: &str,
        mode: InvokeMode,
    ) -> Result<CommandOutcome, PluginError> {
        MentionCommands.invoke(
            MENTION_LINK,
            serde_json::json!({
                A_DOC: "nota.md",
                A_TARGET: "people/Rossi.md",
                A_MENTION: mention,
                A_START: start,
                A_END: start + mention.len(),
                A_REVISION: revision,
            }),
            mode,
            host,
        )
    }

    fn source(host: &MemoryHost) -> String {
        host.read_document(&DocId::new("nota.md"))
            .expect("si legge")
    }

    /// IMP-104 (b): la conversione scrive il link e dichiara l'inverso, e un
    /// passo solo la disfa, byte per byte. In prova a vuoto non scrive.
    #[test]
    fn linking_a_mention_is_one_undoable_edit() {
        let before = "si parla di Mario Rossi qui";
        let mut host = note(before);
        let read = revision(&host);
        let plan = link(&mut host, "Mario Rossi", 12, &read, InvokeMode::DryRun).expect("piano");
        assert!(matches!(plan.effect, CommandEffect::Plan(_)));
        assert_eq!(source(&host), before);

        let outcome =
            link(&mut host, "Mario Rossi", 12, &read, InvokeMode::Apply).expect("collega");
        // Senza chi risolve, il percorso intero; la parola resta quella letta.
        assert_eq!(
            source(&host),
            "si parla di [[people/Rossi.md|Mario Rossi]] qui"
        );
        let undo = outcome.undo.expect("si annulla");
        let [UndoStep::Edit(step)] = undo.steps.as_slice() else {
            panic!("un passo solo: {:?}", undo.steps);
        };
        host.apply_edit(&step.doc, step.edit.clone())
            .expect("annulla");
        assert_eq!(source(&host), before);
    }

    /// IMP-104 (a), IMP-105: un testo già collegato, nel codice o a metà di
    /// una parola non si collega; il comando rifiuta e la nota resta com'era.
    #[test]
    fn a_link_or_code_is_never_linked_again() {
        for (text, at) in [
            ("vedi [[index]] qui", 7),
            ("vedi [[index|index]] qui", 13),
            ("vedi `_index` qui", 7),
            ("reindex qui", 2),
        ] {
            let mut host = note(text);
            let read = revision(&host);
            let err = link(&mut host, "index", at, &read, InvokeMode::Apply).expect_err(text);
            assert!(matches!(err, PluginError::Conflict(_)), "{text}: {err:?}");
            assert_eq!(source(&host), text);
        }
    }

    /// In una cella la `|` del testo del link chiuderebbe la colonna: si scrive
    /// `\\|`, la riga tiene le sue celle e il link porta dove deve.
    #[test]
    fn an_alias_in_a_table_cell_keeps_the_row_whole() {
        for before in [
            "| chi | quando |\n|---|---|\n| Mario Rossi | ieri |\n",
            "| Mario Rossi | quando |\n|---|---|\n| io | ieri |\n",
            "> | chi | quando |\n> |---|---|\n> | con Mario Rossi | ieri |\n",
        ] {
            let mut host = note(before);
            let read = revision(&host);
            let at = before.find("Mario").unwrap();
            let outcome =
                link(&mut host, "Mario Rossi", at, &read, InvokeMode::Apply).expect("collega");
            let after = source(&host);
            assert_eq!(
                after,
                before.replace("Mario Rossi", "[[people/Rossi.md\\|Mario Rossi]]")
            );
            let model = fub_format_markdown::MarkdownProvider::new()
                .parse(&after.as_str().into(), &ParseContext::obsidian("nota.md"))
                .expect("si legge");
            let [link] = model.links.as_slice() else {
                panic!("un link solo: {:?}", model.links);
            };
            assert_eq!(
                link.target,
                fub_abi::model::LinkTarget::wiki("people/Rossi.md")
            );
            let table = match &model.body[0] {
                Block::Quote { blocks, .. } => &blocks[0],
                block => block,
            };
            let Block::Table { head, rows, .. } = table else {
                panic!("resta una tabella: {table:?}");
            };
            for row in head.iter().chain(rows) {
                assert_eq!(row.cells.len(), 2, "{after}");
            }
            let undo = outcome.undo.expect("si annulla");
            let [UndoStep::Edit(step)] = undo.steps.as_slice() else {
                panic!("un passo solo: {:?}", undo.steps);
            };
            host.apply_edit(&step.doc, step.edit.clone())
                .expect("annulla");
            assert_eq!(source(&host), before);
        }
    }

    /// Una revisione che non è più quella, o un testo che non è più lì: niente
    /// si scrive.
    #[test]
    fn a_changed_note_is_not_written() {
        let mut host = note("vedi index qui");
        let read = revision(&host);
        let stale = link(&mut host, "index", 5, "vecchia", InvokeMode::Apply);
        assert!(matches!(stale, Err(PluginError::Conflict(_))));
        let moved = link(&mut host, "index", 4, &read, InvokeMode::Apply);
        assert!(matches!(moved, Err(PluginError::Conflict(_))));
        assert_eq!(source(&host), "vedi index qui");
    }
}
