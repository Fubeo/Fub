//! I commenti `%%…%%`: il testo che l'autore scrive per sé.
//!
//! Nell'albero il commento resta, con ciò che ha dentro: i suoi `#tag` e i suoi
//! link si trovano cercandoli, e chi riscrive la nota lo rimette com'era. La
//! `CommentRule` di `fub.blocks` lo riconosce soltanto quando sta tutto in un
//! testo; un tag, un grassetto o un a capo lo spezzano fra più fratelli. Chi
//! mostra la nota a qualcuno (l'anteprima, la stampa, gli export, il sito)
//! passa quindi da [`without_comments`], che li accoppia su tutti i figli di un
//! contenitore: la regola sta qui e in un posto solo.
//!
//! Un `%` scritto con un escape o con un'entità non fa mai parte di un segno:
//! arriva dal parser in un testo suo (`parse/inlines.rs`). Tre testi il modello
//! li porta come stringhe, dalla sorgente: il titolo di un riquadro, la nota in
//! riga e la scheda di una lavagna. Per quelli c'è [`strip`], che legge apici
//! inversi ed escape senza un parser; il sito, che non può sbagliare, confronta
//! il suo esito con ciò che ne dice il parser ([`published`]).

use fub_abi::format::ParseContext;
use fub_abi::model::{custom_kind, Block, Inline, LinkTarget};
use fub_abi::rules::path::resolution_key;
use std::borrow::Cow;
use std::cell::Cell;
use std::collections::{BTreeMap, BTreeSet};

mod addresses;
pub(crate) use addresses::use_public_anchors;
pub use addresses::Addresses;

/// Il segno che apre e chiude un commento.
pub const MARK: &str = "%%";

/// Un testo in riga portato come sorgente, senza i suoi commenti. Fra apici
/// inversi `%%` è testo, e non apre né chiude; un segno senza compagno resta.
pub fn strip(text: &str) -> Cow<'_, str> {
    if !text.contains(MARK) {
        return Cow::Borrowed(text);
    }
    let marks = marks(text);
    let mut out = String::with_capacity(text.len());
    let mut cursor = 0;
    for pair in marks.chunks_exact(2) {
        // `%%%%` non dice niente: resta com'è scritto.
        if pair[1] == pair[0] + MARK.len() {
            continue;
        }
        out.push_str(&text[cursor..pair[0]]);
        cursor = pair[1] + MARK.len();
    }
    out.push_str(&text[cursor..]);
    Cow::Owned(out)
}

/// Come [`strip`], per un testo di più blocchi: un commento e un codice in riga
/// finiscono col loro blocco, e un recinto resta com'è.
fn strip_blocks(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut block = String::new();
    let mut fence: Option<(u8, usize)> = None;
    for line in text.split_inclusive('\n') {
        let start = line.trim_start().as_bytes();
        let sign = start.first().copied().unwrap_or(b'\n');
        let run = start.iter().take_while(|b| **b == sign).count();
        if let Some((opened, len)) = fence {
            out.push_str(line);
            if sign == opened && run >= len && start[run..].trim_ascii().is_empty() {
                fence = None;
            }
            continue;
        }
        if opens_block(start) {
            out.push_str(&strip(&block));
            block.clear();
        }
        if matches!(sign, b'`' | b'~') && run >= 3 && !start[run..].contains(&b'`') {
            fence = Some((sign, run));
            out.push_str(line);
            continue;
        }
        block.push_str(line);
        if opens_heading(start) {
            out.push_str(&strip(&block));
            block.clear();
        }
    }
    out.push_str(&strip(&block));
    out
}

/// Questa riga, senza rientro, non continua il paragrafo di prima?
fn opens_block(line: &[u8]) -> bool {
    let digits = line.iter().take_while(|b| b.is_ascii_digit()).count();
    match line.get(digits) {
        None | Some(b'\r' | b'\n') => digits == 0,
        Some(b'.' | b')') if digits > 0 => blank(line.get(digits + 1)),
        Some(b'-' | b'*' | b'+') if digits == 0 => blank(line.get(1)),
        Some(b'>' | b'|') if digits == 0 => true,
        Some(b'#') if digits == 0 => opens_heading(line),
        Some(_) => line.starts_with(b"```") || line.starts_with(b"~~~"),
    }
}

fn opens_heading(line: &[u8]) -> bool {
    let signs = line.iter().take_while(|b| **b == b'#').count();
    (1..=6).contains(&signs) && blank(line.get(signs))
}

fn blank(byte: Option<&u8>) -> bool {
    byte.is_none_or(u8::is_ascii_whitespace)
}

/// I segni di `text` in ordine e disgiunti, alternando apertura e chiusura.
/// Un `%` sotto escape non ne fa parte.
fn marks(text: &str) -> Vec<usize> {
    let bytes = text.as_bytes();
    let mut out: Vec<usize> = Vec::new();
    let mut at = 0;
    while at < bytes.len() {
        match bytes[at] {
            b'\\' => {
                let closes_message = !out.len().is_multiple_of(2)
                    && bytes[at + 1..].starts_with(MARK.as_bytes())
                    && bytes[at - 1] == b'%'
                    && opens_archive(&text[out[out.len() - 1] + MARK.len()..]);
                if closes_message {
                    out.push(at + 1);
                    at += 1;
                }
                at += 2;
            }
            b'`' => {
                let run = bytes[at..].iter().take_while(|b| **b == b'`').count();
                at = code_end(bytes, at + run, run).unwrap_or(at + run);
            }
            b'%' if bytes.get(at + 1) == Some(&b'%') => {
                out.push(at);
                at += MARK.len();
            }
            _ => at += 1,
        }
    }
    out
}

/// Il commento che comincia così è un messaggio dell'archivio delle
/// discussioni? Lì un testo che finisce per `%` si chiude con `%\%%`.
fn opens_archive(after: &str) -> bool {
    after.starts_with('>') || after.starts_with("fub:")
}

/// Ciò che segue `before` può stare in un messaggio dell'archivio?
pub(crate) fn in_archive(before: &str) -> bool {
    before
        .rfind(MARK)
        .is_some_and(|open| opens_archive(&before[open + MARK.len()..]))
}

/// Un testo di più blocchi (la scheda di una lavagna) come lo pubblica il sito.
/// `None` se non è certo che cosa vi sia commento.
pub fn published_text(text: &str) -> Option<Cow<'_, str>> {
    if !text.contains(MARK) {
        return Some(Cow::Borrowed(text));
    }
    let shown = strip_blocks(text);
    // La riga vuota: una scheda non ha un frontmatter.
    let read = format!("\n{shown}");
    if !verified(&format!("\n{text}"), &read, 0) {
        return None;
    }
    // La scheda esce com'è scritta, anche ciò che il modello non mostra (il
    // titolo di un link, una definizione): i segni rimasti stanno nel codice.
    let left = shown.matches(MARK).count();
    if left > 0 && left != crate::parse::marks(&read).in_code {
        return None;
    }
    Some(Cow::Owned(shown))
}

/// Quanto a fondo si rileggono le note dentro le note.
const DEEPEST: usize = 8;

/// `shown` è davvero `source` senza i commenti che il parser vede, e niente di
/// ciò che resta porta un segno?
fn verified(source: &str, shown: &str, depth: usize) -> bool {
    let read = |text: &str| {
        crate::parse::parse_markdown(text, &ParseContext::obsidian("n.md"))
            .ok()
            .map(|model| model.body)
    };
    let written = |blocks: &[Block]| {
        let mut model = fub_abi::model::DocumentModel::empty(fub_abi::model::DocId::new("n.md"));
        model.body = blocks.to_vec();
        let mut text = crate::serialize::serialize(&model).ok()?;
        text.retain(|c| !c.is_whitespace());
        Some(text)
    };
    let (Some(mut source), Some(shown)) = (read(source), read(shown)) else {
        return false;
    };
    let doubt = Doubt::new(depth);
    clean(&mut source, Some(&doubt));
    if doubt.found.get() || holds_mark(&source) {
        return false;
    }
    let source = written(&source);
    source.is_some() && source == written(&shown)
}

/// Il sito chiede anche se la pulizia è certa; gli altri no.
struct Doubt {
    found: Cell<bool>,
    depth: usize,
}

impl Doubt {
    fn new(depth: usize) -> Self {
        Self {
            found: Cell::new(depth > DEEPEST),
            depth,
        }
    }

    /// Un testo in riga: la parola davanti lo tiene in un paragrafo.
    fn look(&self, source: &str, shown: &str) {
        if source.contains(MARK) && !self.found.get() {
            let inline = |text: &str| format!("x {}", text.trim());
            self.found
                .set(!verified(&inline(source), &inline(shown), self.depth + 1));
        }
    }
}

/// Dove finisce il codice aperto da `run` apici inversi, se si chiude.
fn code_end(bytes: &[u8], from: usize, run: usize) -> Option<usize> {
    let mut at = from;
    while at < bytes.len() {
        if bytes[at] != b'`' {
            at += 1;
            continue;
        }
        let len = bytes[at..].iter().take_while(|b| **b == b'`').count();
        at += len;
        if len == run {
            return Some(at);
        }
    }
    None
}

/// Un segno fra i figli di un contenitore: quale figlio, e a che byte del suo
/// testo.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Mark {
    pub(crate) at: usize,
    pub(crate) from: usize,
}

/// Il testo in cui si cercano i segni. Un `COMMENT` torna la sua sorgente: la
/// regola accoppia dentro un testo solo, e fra due commenti spezzati può aver
/// preso per commento ciò che sta in mezzo.
pub(crate) fn written(inline: &Inline) -> Option<&str> {
    match inline {
        Inline::Text(text) => Some(text),
        Inline::Custom {
            custom_kind, attrs, ..
        } if custom_kind == custom_kind::COMMENT => attrs
            .get("source")?
            .as_str()
            .filter(|source| source.starts_with(MARK) && source.ends_with(MARK)),
        _ => None,
    }
}

/// Il testo a `at` segue un `%\`? Il parser lo dice con un testo vuoto fra i due
/// (`push_decoded`).
pub(crate) fn after_bar(inlines: &[Inline], at: usize) -> bool {
    at > 0 && matches!(&inlines[at - 1], Inline::Text(text) if text.is_empty())
}

/// I commenti fra questi fratelli, apertura e chiusura, in ordine e disgiunti.
/// Un `%%` senza compagno non è in elenco, e `%%%%` non dice niente.
pub(crate) fn pairs(inlines: &[Inline]) -> Vec<(Mark, Mark)> {
    let mut out = Vec::new();
    let mut open: Option<Mark> = None;
    for (at, inline) in inlines.iter().enumerate() {
        let Some(text) = written(inline) else {
            continue;
        };
        let mut cursor = 0;
        while let Some(found) = text[cursor..].find(MARK) {
            let mark = Mark {
                at,
                from: cursor + found,
            };
            // Dopo una barra di escape il primo `%` non è di un segno, se non
            // chiude un messaggio dell'archivio.
            if mark.from == 0
                && after_bar(inlines, at)
                && !open.is_some_and(|open| {
                    written(&inlines[open.at])
                        .is_some_and(|text| opens_archive(&text[open.from + MARK.len()..]))
                })
            {
                cursor = 1;
                continue;
            }
            cursor = mark.from + MARK.len();
            let Some(opening) = open.take() else {
                open = Some(mark);
                continue;
            };
            let after = opening.from + MARK.len();
            let empty = if opening.at == at {
                after == mark.from
            } else {
                opening.at + 1 == at
                    && mark.from == 0
                    && written(&inlines[opening.at]).is_some_and(|text| after == text.len())
            };
            if !empty {
                out.push((opening, mark));
            }
        }
    }
    out
}

/// Questi inline come li vede chi legge: senza i commenti, a ogni profondità.
/// Un segno senza compagno resta.
pub fn visible(inlines: &[Inline]) -> Vec<Inline> {
    visible_with(inlines, None)
}

fn visible_with(inlines: &[Inline], doubt: Option<&Doubt>) -> Vec<Inline> {
    let pairs = pairs(inlines);
    if let Some(doubt) = doubt {
        if comment_in_bare_address(inlines, &pairs) {
            doubt.found.set(true);
        }
    }
    let mut out = Vec::with_capacity(inlines.len());
    let mut next = 0;
    for (at, inline) in inlines.iter().enumerate() {
        while pairs.get(next).is_some_and(|(_, close)| close.at < at) {
            next += 1;
        }
        let Some(text) = written(inline) else {
            if pairs.get(next).is_none_or(|(open, _)| open.at >= at) {
                out.extend(visible_inside(inline, doubt));
            } else if let Some(found) = doubt.map(|doubt| &doubt.found) {
                // Un segno che se ne va col suo contenitore sposta le coppie che
                // seguono: nessuno sa più che cosa sia commento.
                let rest = visible_inside(inline, doubt);
                if rest.is_some_and(|rest| inlines_hold_mark(&[rest])) {
                    found.set(true);
                }
            }
            continue;
        };
        let mut shown = String::new();
        let mut cursor = 0;
        for (open, close) in pairs[next..].iter().take_while(|(open, _)| open.at <= at) {
            if open.at == at {
                shown.push_str(&text[cursor..open.from]);
            }
            cursor = if close.at == at {
                close.from + MARK.len()
            } else {
                text.len()
            };
        }
        shown.push_str(&text[cursor..]);
        if !shown.is_empty() {
            out.push(Inline::Text(shown));
        }
    }
    out
}

/// Un commento comincia attaccato a un indirizzo nudo (`https://…`, `www.…`)?
/// Per la Lettura è parte del link, qui è testo.
fn comment_in_bare_address(inlines: &[Inline], pairs: &[(Mark, Mark)]) -> bool {
    let mut last = Mark { at: 0, from: 0 };
    pairs.iter().any(|(open, close)| {
        // Un `COMMENT` comincia col suo segno: l'indirizzo sta nel testo prima.
        let (at, end) = match open.from {
            0 => (open.at.saturating_sub(1), None),
            from => (open.at, Some(from)),
        };
        let text = written(&inlines[at]).unwrap_or("");
        let from = if last.at == at { last.from } else { 0 };
        let before = text.get(from..end.unwrap_or(text.len())).unwrap_or("");
        last = Mark {
            at: close.at,
            from: close.from + MARK.len(),
        };
        let word = &before[before.rfind(char::is_whitespace).unwrap_or(0)..];
        ["://", "www.", "mailto:"]
            .iter()
            .any(|sign| word.contains(sign))
    })
}

/// `None` per una nota in riga fatta di solo commento: vuota non dice niente.
fn visible_inside(inline: &Inline, doubt: Option<&Doubt>) -> Option<Inline> {
    let mut inline = inline.clone();
    match &mut inline {
        Inline::Emph(inner)
        | Inline::Strong(inner)
        | Inline::Strikethrough(inner)
        | Inline::Superscript(inner)
        | Inline::Subscript(inner)
        | Inline::Link {
            label: Some(inner), ..
        } => *inner = visible_with(inner, doubt),
        Inline::Custom {
            custom_kind, attrs, ..
        } if custom_kind == custom_kind::HIGHLIGHT => {
            // Testo già decodificato: un codice o un escape lo avrebbero diviso.
            if let Some(text) = attrs.get("text").and_then(|v| v.as_str()) {
                if text.contains(MARK) {
                    attrs["text"] = visible_text(&[Inline::Text(text.to_owned())]).into();
                }
            }
        }
        // L'etichetta è già decodificata: gli escape si leggono nella sorgente.
        Inline::Custom {
            custom_kind, attrs, ..
        } if custom_kind == custom_kind::FOOTNOTE_REFERENCE => {
            let source = attrs.get("source").and_then(|v| v.as_str()).unwrap_or("");
            if let Cow::Owned(shown) = strip(source) {
                if let Some(doubt) = doubt {
                    doubt.look(source, &shown);
                }
                if shown.trim().is_empty() {
                    return None;
                }
                let as_written = attrs.get("label").and_then(|v| v.as_str()) == Some(source);
                attrs["label"] = if as_written {
                    shown.into()
                } else {
                    crate::parse::decoded(&shown).into()
                };
            }
        }
        _ => {}
    }
    Some(inline)
}

/// La nota come la vede chi legge: gli stessi blocchi, senza i commenti nei
/// testi, nei titoli dei riquadri, nelle note in riga e nelle etichette. Una
/// nota a piè di pagina citata solo da un commento non la cita più nessuno.
///
/// Le ancore dei titoli non cambiano: dentro Fub sono l'indirizzo dei link già
/// scritti. Chi porta la nota fuori usa anche [`Addresses`].
pub fn without_comments(blocks: &[Block]) -> Cow<'_, [Block]> {
    if !holds_mark(blocks) {
        return Cow::Borrowed(blocks);
    }
    let mut blocks = blocks.to_vec();
    clean(&mut blocks, None);
    forget_uncited(&mut blocks);
    Cow::Owned(blocks)
}

/// La nota come la pubblica il sito. `None` se resta un `%%` fuori dal codice
/// (nel testo, in un indirizzo, in una formula, nell'HTML) o se non è certo che
/// cosa sia commento.
pub fn published(blocks: &[Block]) -> Option<Cow<'_, [Block]>> {
    if !holds_mark(blocks) {
        return Some(Cow::Borrowed(blocks));
    }
    let mut blocks = blocks.to_vec();
    let doubt = Doubt::new(0);
    clean(&mut blocks, Some(&doubt));
    if doubt.found.get() || holds_mark(&blocks) {
        return None;
    }
    forget_uncited(&mut blocks);
    Some(Cow::Owned(blocks))
}

fn clean(blocks: &mut [Block], doubt: Option<&Doubt>) {
    for block in blocks {
        match block {
            Block::Heading { inlines, .. } | Block::Paragraph { inlines, .. } => {
                *inlines = visible_with(inlines, doubt);
            }
            Block::Table { head, rows, .. } => {
                for cell in head.iter_mut().chain(rows).flat_map(|row| &mut row.cells) {
                    cell.inlines = visible_with(&cell.inlines, doubt);
                }
            }
            Block::Quote { blocks, .. } => clean(blocks, doubt),
            Block::List { items, .. } => {
                for item in items {
                    clean(&mut item.blocks, doubt);
                }
            }
            Block::Custom {
                custom_kind,
                attrs,
                blocks,
                ..
            } => {
                if custom_kind == custom_kind::CALLOUT {
                    clean_title(attrs, doubt);
                }
                clean(blocks, doubt);
            }
            _ => {}
        }
    }
}

/// Il titolo di un riquadro: con un `%%` il parser ne porta anche la sorgente.
fn clean_title(attrs: &mut serde_json::Value, doubt: Option<&Doubt>) {
    let field = |key: &str| attrs.get(key).and_then(|v| v.as_str());
    let Some(title) = field("title").filter(|title| title.contains(MARK)) else {
        return;
    };
    let shown = match field("source") {
        Some(source) => {
            let shown = strip(source);
            if let Some(doubt) = doubt {
                doubt.look(source, &shown);
            }
            crate::parse::decoded(shown.trim())
        }
        None => {
            if let Some(doubt) = doubt {
                doubt.found.set(true);
            }
            strip(title).trim().to_owned()
        }
    };
    attrs["title"] = shown.into();
    if let Some(attrs) = attrs.as_object_mut() {
        attrs.remove("source");
    }
}

/// Segna `unreferenced` le definizioni a cui, tolti i commenti, non porta più
/// nessun richiamo: né dal testo né da una definizione citata.
fn forget_uncited(blocks: &mut [Block]) {
    fn cited(inlines: &[Inline], out: &mut Vec<String>) {
        for inline in inlines {
            match inline {
                Inline::Emph(inner)
                | Inline::Strong(inner)
                | Inline::Strikethrough(inner)
                | Inline::Superscript(inner)
                | Inline::Subscript(inner)
                | Inline::Link {
                    label: Some(inner), ..
                } => cited(inner, out),
                Inline::Custom {
                    custom_kind, attrs, ..
                } if custom_kind == custom_kind::FOOTNOTE_REFERENCE => {
                    out.extend(
                        attrs
                            .get("label")
                            .and_then(|v| v.as_str())
                            .map(resolution_key),
                    );
                }
                _ => {}
            }
        }
    }
    /// `text` riceve i richiami del testo, `notes` quelli di ogni definizione.
    fn walk(blocks: &[Block], text: &mut Vec<String>, notes: &mut BTreeMap<String, Vec<String>>) {
        for block in blocks {
            match block {
                Block::Heading { inlines, .. } | Block::Paragraph { inlines, .. } => {
                    cited(inlines, text);
                }
                Block::Table { head, rows, .. } => {
                    for cell in head.iter().chain(rows).flat_map(|row| &row.cells) {
                        cited(&cell.inlines, text);
                    }
                }
                Block::List { items, .. } => {
                    for item in items {
                        walk(&item.blocks, text, notes);
                    }
                }
                Block::Custom { attrs, blocks, .. } => match definition(block) {
                    Some(key) if attrs.get("unreferenced").is_none() => {
                        let mut inner = Vec::new();
                        walk(blocks, &mut inner, notes);
                        notes.entry(key).or_default().extend(inner);
                    }
                    Some(_) => {}
                    None => walk(blocks, text, notes),
                },
                Block::Quote { blocks, .. } => walk(blocks, text, notes),
                _ => {}
            }
        }
    }
    fn mark(blocks: &mut [Block], reached: &BTreeSet<String>) {
        for block in blocks {
            let uncited = definition(block).is_some_and(|key| !reached.contains(&key));
            match block {
                Block::List { items, .. } => {
                    for item in items {
                        mark(&mut item.blocks, reached);
                    }
                }
                Block::Custom { attrs, blocks, .. } => {
                    if let (true, Some(attrs)) = (uncited, attrs.as_object_mut()) {
                        attrs.insert("unreferenced".into(), true.into());
                    }
                    mark(blocks, reached);
                }
                Block::Quote { blocks, .. } => mark(blocks, reached),
                _ => {}
            }
        }
    }
    let mut next = Vec::new();
    let mut notes = BTreeMap::new();
    walk(blocks, &mut next, &mut notes);
    let mut reached = BTreeSet::new();
    while let Some(key) = next.pop() {
        if let Some(inner) = notes.remove(&key) {
            next.extend(inner);
            reached.insert(key);
        }
    }
    if !notes.is_empty() {
        mark(blocks, &reached);
    }
}

/// La chiave della nota a piè di pagina che questo blocco definisce.
fn definition(block: &Block) -> Option<String> {
    match block {
        Block::Custom {
            custom_kind, attrs, ..
        } if custom_kind == custom_kind::FOOTNOTE_DEFINITION => attrs
            .get("label")
            .and_then(|v| v.as_str())
            .map(resolution_key),
        _ => None,
    }
}

/// C'è un `%%` in ciò che questi blocchi mostrano o portano con sé? Il codice,
/// i diagrammi e le discussioni non contano; le definizioni di riferimento sì
/// solo per il link che le usa. I testi fratelli vicini si leggono uniti:
/// `%\%` sta in due, e chi legge vede `%%`.
fn holds_mark(blocks: &[Block]) -> bool {
    blocks.iter().any(|block| match block {
        Block::Heading { inlines, .. } | Block::Paragraph { inlines, .. } => {
            inlines_hold_mark(inlines)
        }
        Block::Table { head, rows, .. } => head
            .iter()
            .chain(rows)
            .flat_map(|row| &row.cells)
            .any(|cell| inlines_hold_mark(&cell.inlines)),
        Block::Quote { blocks, .. } => holds_mark(blocks),
        Block::List { items, .. } => items.iter().any(|item| holds_mark(&item.blocks)),
        Block::Custom {
            custom_kind,
            attrs,
            blocks,
            ..
        } => attrs_hold_mark(custom_kind, attrs) || holds_mark(blocks),
        // Senza la regola di `fub.blocks` una formula a sé arriva come codice.
        Block::CodeBlock { lang, code, .. } => {
            lang.as_deref() == Some("math") && code.contains(MARK)
        }
        Block::ThematicBreak { .. } | Block::ReferenceDefinition { .. } => false,
    })
}

fn attrs_hold_mark(kind: &str, attrs: &serde_json::Value) -> bool {
    let holds = |key: &str| {
        attrs
            .get(key)
            .and_then(|v| v.as_str())
            .is_some_and(|text| text.contains(MARK))
    };
    match kind {
        custom_kind::DIAGRAM | custom_kind::COMMENT | custom_kind::COMMENT_RANGE => false,
        // Un messaggio non si pubblica, ma un suo segno senza compagno
        // accoppierebbe altrimenti quelli del testo intorno.
        custom_kind::COMMENT_MESSAGE => attrs
            .get("source")
            .and_then(|v| v.as_str())
            .is_some_and(lone_mark),
        // La sorgente di una nota in riga la legge `visible_inside`.
        custom_kind::FOOTNOTE_REFERENCE => holds("label"),
        _ => attrs
            .as_object()
            .is_some_and(|attrs| attrs.keys().any(|key| holds(key))),
    }
}

fn inlines_hold_mark(inlines: &[Inline]) -> bool {
    let mut run = String::new();
    for inline in inlines {
        if let Some(text) = written(inline) {
            run.push_str(text);
            continue;
        }
        if run.contains(MARK) {
            return true;
        }
        run.clear();
        let found = match inline {
            Inline::Emph(inner)
            | Inline::Strong(inner)
            | Inline::Strikethrough(inner)
            | Inline::Superscript(inner)
            | Inline::Subscript(inner) => inlines_hold_mark(inner),
            Inline::Link { target, label, .. } => {
                target_holds_mark(target) || label.as_deref().is_some_and(inlines_hold_mark)
            }
            Inline::Custom {
                custom_kind, attrs, ..
            } => attrs_hold_mark(custom_kind, attrs),
            _ => false,
        };
        if found {
            return true;
        }
    }
    run.contains(MARK)
}

fn target_holds_mark(target: &LinkTarget) -> bool {
    match target {
        LinkTarget::Url(address) | LinkTarget::Path(address) => address.contains(MARK),
        LinkTarget::Wiki {
            page,
            heading,
            block,
        } => [Some(page), heading.as_ref(), block.as_ref()]
            .into_iter()
            .flatten()
            .any(|part| part.contains(MARK)),
    }
}

/// Un segno di `text` resta senza compagno?
pub(crate) fn lone_mark(text: &str) -> bool {
    !text.matches(MARK).count().is_multiple_of(2)
}

/// Il titolo di un link (`[a](b "titolo")`) porta un segno senza compagno? Il
/// modello i titoli non li tiene: chi pubblica lo chiede alla sorgente.
pub fn lone_mark_in_a_title(source: &str) -> bool {
    source.contains(MARK) && crate::parse::marks(source).lone_in_a_title
}

/// Il testo di una fila di inline com'è per chi legge.
pub fn visible_text(inlines: &[Inline]) -> String {
    let mut out = String::new();
    push_text(&visible(inlines), &mut out);
    out
}

fn push_text(inlines: &[Inline], out: &mut String) {
    for inline in inlines {
        match inline {
            Inline::Text(text) | Inline::Code(text) => out.push_str(text),
            Inline::SoftBreak | Inline::HardBreak => out.push(' '),
            Inline::Emph(inner)
            | Inline::Strong(inner)
            | Inline::Strikethrough(inner)
            | Inline::Superscript(inner)
            | Inline::Subscript(inner) => push_text(inner, out),
            Inline::TagRef { name, .. } => {
                out.push('#');
                out.push_str(name);
            }
            Inline::Link { target, label, .. } => match label {
                Some(label) => push_text(label, out),
                None => out.push_str(&target.wiki_inner().unwrap_or_default()),
            },
            Inline::Custom {
                custom_kind, attrs, ..
            } => {
                let key = match custom_kind.as_str() {
                    custom_kind::MATH => "source",
                    custom_kind::HIGHLIGHT => "text",
                    custom_kind::FOOTNOTE_REFERENCE => "label",
                    // Solo nel testo intero di un titolo: chi legge non lo vede.
                    custom_kind::COMMENT => "source",
                    _ => continue,
                };
                out.push_str(attrs.get(key).and_then(|v| v.as_str()).unwrap_or(""));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use fub_abi::model::Span;

    #[test]
    fn a_string_loses_its_comments_and_keeps_code_and_lone_marks() {
        for (text, shown) in [
            ("niente", "niente"),
            ("a %%b #c **d**%% e", "a  e"),
            ("%%a%%b%%c%%", "b"),
            // Un `%` sotto escape non chiude; lo fa solo nell'archivio.
            ("%%fino a 100%\\%% dopo", "%%fino a 100%\\%% dopo"),
            ("%%> fino a 100%\\%% dopo", " dopo"),
            ("a %%b \\%% c%% d", "a  d"),
            ("codice `%%x%%` e %%y%%", "codice `%%x%%` e "),
            ("%%a `%%` b%% c", " c"),
            ("sconto 100%% netto", "sconto 100%% netto"),
            ("%%%%", "%%%%"),
            ("\\%%a%%", "\\%%a%%"),
        ] {
            assert_eq!(strip(text), shown, "{text}");
        }
    }

    fn text(text: &str) -> Inline {
        Inline::Text(text.into())
    }

    fn tag() -> Inline {
        Inline::TagRef {
            name: "x".into(),
            span: Span::EMPTY,
        }
    }

    fn comment(source: &str) -> Inline {
        Inline::Custom {
            custom_kind: custom_kind::COMMENT.into(),
            attrs: serde_json::json!({ "source": source }),
            span: Span::EMPTY,
        }
    }

    #[test]
    fn a_comment_goes_away_across_its_siblings() {
        for (inlines, shown) in [
            (vec![text("a %%b%% c")], "a  c"),
            (vec![text("a "), comment("%%b%%"), text(" c")], "a  c"),
            (vec![text("a %%b "), tag(), text(" c%% d")], "a  d"),
            // Fra due commenti spezzati la regola ha preso ciò che si legge.
            (
                vec![
                    text("%%a "),
                    tag(),
                    comment("%% in mezzo %%"),
                    tag(),
                    text("%%"),
                ],
                " in mezzo ",
            ),
            (
                vec![text("%%a "), tag(), text("%% b %%c "), tag(), text("%%")],
                " b ",
            ),
            // Un segno solo, uno sotto escape e uno vuoto restano.
            (vec![text("100%% e "), tag()], "100%% e #x"),
            (vec![text("%"), text("%b%% c")], "%%b%% c"),
            (vec![text("%%%%")], "%%%%"),
            (vec![text("%%"), text("%%")], "%%%%"),
            (
                vec![text("%%a "), Inline::Strong(vec![text("b%%")])],
                "%%a b%%",
            ),
            (
                vec![Inline::Strong(vec![text("a %%b"), tag(), text("%%")])],
                "a ",
            ),
        ] {
            assert_eq!(visible_text(&inlines), shown, "{inlines:?}");
        }
    }

    fn read(source: &str) -> fub_abi::model::DocumentModel {
        let ctx = fub_abi::format::ParseContext::obsidian("n.md");
        crate::parse::parse_markdown(source, &ctx).unwrap()
    }

    /// Un `%%` sotto escape non è un segno; la nota riscritta tiene i commenti
    /// spezzati e, riletta, si vede uguale.
    #[test]
    fn escapes_and_rewriting_keep_the_comments_where_they_are() {
        for (source, shown) in [
            ("a %%b #x c%% d", "a  d"),
            ("%%x {==a%% b==}{>>messaggio<<} c", " b c"),
            ("a %%b\nc%% d", "a  d"),
            ("a \\%%b #x c%% d", "a %%b #x c%% d"),
            ("a %\\%b #x c%% d", "a %%b #x c%% d"),
            ("a \\%%b%% d", "a %%b%% d"),
            // L'archivio delle discussioni: un messaggio che finisce per `%`.
            ("a %%> 100%\\%% d", "a  d"),
            ("a %%> #x 100%\\%% d", "a  d"),
            ("a %%> 100%\\%\\%% d", "a  d"),
            ("a **b %%c #x%%** d", "a b  d"),
            ("un 100%% e #x", "un 100%% e #x"),
        ] {
            let model = read(source);
            let Some(Block::Paragraph { inlines, .. }) = model.body.first() else {
                panic!("{source}");
            };
            assert_eq!(visible_text(inlines), shown, "{source}");
            let written = crate::serialize::serialize(&model).unwrap();
            let again = read(&written);
            let Some(Block::Paragraph { inlines, .. }) = again.body.first() else {
                panic!("{written}");
            };
            if source.contains("#x") {
                assert_eq!(visible_text(inlines), shown, "{source} -> {written}");
            }
            assert_eq!(
                crate::serialize::serialize(&again).unwrap(),
                written,
                "{source}"
            );
        }
    }

    /// Dove la regola dei commenti non arriva (l'alias di un embed, il testo di
    /// un'immagine, un pedice) il commento resta un testo: si riscrive uguale.
    #[test]
    fn a_comment_is_written_back_wherever_it_stands() {
        for source in [
            "![[altra|a %%segreto%% b]]",
            "[[altra|a %%segreto%% b]]",
            "![a %%segreto%% b](i.png)",
            "H~a %%segreto%% b~",
            "~%%segreto%%~",
            "a ~~b %%segreto%% c~~",
            "a ^b%%segreto%%^ c",
            "- [[altra|a %%segreto%%]]",
        ] {
            let written = crate::serialize::serialize(&read(source)).unwrap();
            assert_eq!(written.trim_end(), source);
        }
        for source in [
            "~~%%segreto~%%",
            "x ~~~a%%segreto~~%%",
            "^[%%segreto^%%",
            "_%%segreto*%%_",
        ] {
            let before = read(source);
            let written = crate::serialize::serialize(&before).unwrap();
            let shown = |model: &fub_abi::model::DocumentModel| match &model.body[..] {
                [Block::Paragraph { inlines, .. }] => visible_text(inlines),
                other => format!("{other:?}"),
            };
            assert_eq!(
                shown(&read(&written)),
                shown(&before),
                "{source} -> {written}"
            );
        }
    }

    /// Un commento non esce dagli attributi né dalle note per la stampa, e un
    /// link che ne ha uno nell'etichetta resta un link.
    #[test]
    fn no_attribute_and_no_print_note_carries_a_comment() {
        use fub_abi::format::{RenderOptions, RenderTarget};
        for (source, kept) in [
            ("[[altra|a %%segreto%%]]", ">a"),
            (
                "[[p#Titolo %%segreto%%]]",
                "data-wikilink-heading=\"Titolo\"",
            ),
            ("![[altra|a %%segreto%%]]", "altra"),
            ("[a](https://e.it \"b %%segreto%%\")", ">a"),
            ("![a](b.png \"c %%segreto%%\")", "b.png"),
            ("[a][r]\n\n[r]: https://e.it \"b %%segreto%%\"", ">a"),
            ("a {>>b %%segreto%%<<} c", "a "),
            ("> [!note%%segreto%%] T\n> c", "data-callout=\"note\""),
        ] {
            let model = read(source);
            for target in [RenderTarget::Screen, RenderTarget::Print] {
                let opts = RenderOptions {
                    target,
                    ..RenderOptions::preview()
                };
                let html = crate::render::render_html(&model, &opts);
                // A schermo l'indirizzo cercato resta quello interno, o il link
                // non porterebbe più al titolo.
                let internal = target == RenderTarget::Screen && source.contains('#');
                let html = if internal {
                    html.replace("\"Titolo %%segreto%%\"", "\"Titolo\"")
                } else {
                    html
                };
                assert!(!html.contains("segreto"), "{source} {target:?}: {html}");
                assert!(html.contains(kept), "{source} {target:?}: {html}");
            }
        }
    }
}
