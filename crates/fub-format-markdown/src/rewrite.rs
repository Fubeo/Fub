//! Riscrittura chirurgica dei riferimenti Markdown.
//!
//! Il kernel decide quale identità deve essere raggiunta; questo modulo possiede
//! la sintassi persistita. Ogni richiesta viene ricontrollata contro il parse
//! della sorgente corrente e produce una patch dentro lo span osservato, senza
//! riserializzare il documento. Un link per riferimento (`[testo][nome]`) ha la
//! destinazione altrove: la patch cade nella sua definizione, una sola volta
//! quanti che siano i link che la usano.

use std::cell::{OnceCell, RefCell};
use std::collections::HashMap;
use std::ops::Range;

use fub_abi::format::{LinkRewrite, ParseContext};
use fub_abi::model::{parse_wikilink_inner, DocumentModel, LinkTarget, Span};
use fub_abi::{FormatError, TextEdit};

use crate::destination::{angled_dest, dest_text};
use crate::parse::{decode_destination, dest_at, parse_with_definitions, title_at, DefinitionSite};

/// La sorgente di una richiesta, letta.
struct Reading {
    source: String,
    ctx: ParseContext,
    model: DocumentModel,
    /// I link in ordine di span, per cercarli invece di scorrerli: una rinomina
    /// che riscrive centomila link di una nota lunga li scorreva centomila volte.
    by_span: Vec<usize>,
    definitions: Definitions,
}

impl Reading {
    fn of(source: &str, ctx: &ParseContext) -> Result<Self, FormatError> {
        let (model, sites) = parse_with_definitions(source, ctx)?;
        let mut by_span: Vec<usize> = (0..model.links.len()).collect();
        by_span.sort_by_key(|&at| span_key(model.links[at].span));
        Ok(Reading {
            source: source.to_string(),
            ctx: ctx.clone(),
            model,
            by_span,
            definitions: Definitions::new(sites),
        })
    }

    fn holds(&self, rewrite: &LinkRewrite) -> bool {
        let link = |at: &usize| &self.model.links[*at];
        let key = span_key(rewrite.span);
        let first = self
            .by_span
            .partition_point(|at| span_key(link(at).span) < key);
        self.by_span[first..]
            .iter()
            .map(link)
            .take_while(|link| link.span == rewrite.span)
            .any(|link| link.target == rewrite.target)
    }
}

fn span_key(span: Span) -> (usize, usize) {
    (span.start, span.end)
}

thread_local! {
    /// La lettura dell'ultima sorgente con una richiesta rifiutata. Chi si vede
    /// rifiutare una richiesta cerca i link che non si possono riscrivere
    /// ripetendola a pezzi, e rileggere la nota a ogni prova costava il
    /// quadrato. È una sola per thread, e la prima richiesta su un'altra
    /// sorgente la lascia andare.
    static REFUSED: RefCell<Option<Reading>> = const { RefCell::new(None) };
}

pub(crate) fn rewrite_links(
    source: &str,
    ctx: &ParseContext,
    rewrites: &[LinkRewrite],
) -> Result<Vec<TextEdit>, FormatError> {
    let kept = REFUSED
        .take()
        .filter(|reading| reading.source == source && reading.ctx == *ctx);
    let tried = kept.is_some();
    let reading = match kept {
        Some(reading) => reading,
        None => Reading::of(source, ctx)?,
    };
    let edits = rewrite_read(&reading, rewrites);
    if tried || edits.is_err() {
        REFUSED.set(Some(reading));
    }
    edits
}

fn rewrite_read(reading: &Reading, rewrites: &[LinkRewrite]) -> Result<Vec<TextEdit>, FormatError> {
    let source = reading.source.as_str();
    let mut edits = Vec::with_capacity(rewrites.len());

    for rewrite in rewrites {
        if !reading.holds(rewrite) {
            return Err(FormatError::Parse(format!(
                "markdown link changed under rewrite at {}..{}",
                rewrite.span.start, rewrite.span.end
            )));
        }
        edits.push(match &rewrite.target {
            LinkTarget::Wiki { .. } => rewrite_wikilink(source, rewrite)?,
            LinkTarget::Path(_) => rewrite_path(source, rewrite, &reading.definitions)?,
            LinkTarget::Url(_) => {
                return Err(FormatError::Parse(
                    "a remote URL is not rewritten by a vault rename".to_string(),
                ));
            }
        });
    }

    edits.sort_by_key(|edit| (edit.span.start, edit.span.end));
    // Ogni riferimento a una definizione ha chiesto la stessa modifica: se ne
    // hanno chieste due diverse, restano entrambe e il controllo sotto rifiuta.
    edits.dedup();
    for pair in edits.windows(2) {
        if pair[1].span.start < pair[0].span.end {
            return Err(FormatError::Parse(
                "markdown link rewrites overlap; refusing a partial rename".to_string(),
            ));
        }
    }
    Ok(edits)
}

fn rewrite_wikilink(source: &str, rewrite: &LinkRewrite) -> Result<TextEdit, FormatError> {
    let whole = source_slice(source, rewrite.span)?;
    let inner_start = if whole.starts_with("![[") {
        3
    } else if whole.starts_with("[[") {
        2
    } else {
        return Err(FormatError::Parse(
            "wikilink rewrite span does not start on a wikilink".to_string(),
        ));
    };
    let Some(inner_end) = whole.len().checked_sub(2) else {
        return Err(FormatError::Parse(
            "truncated wikilink rewrite span".to_string(),
        ));
    };
    if inner_end < inner_start || !whole.ends_with("]]") {
        return Err(FormatError::Parse(
            "wikilink rewrite span does not end on a wikilink".to_string(),
        ));
    }
    let inner = &whole[inner_start..inner_end];
    let (read, written_at) = unescaped(inner);
    if parse_wikilink_inner(&read).target != rewrite.target {
        return Err(FormatError::Parse(
            "wikilink target changed under rewrite".to_string(),
        ));
    }

    let page_end = read
        .char_indices()
        .find_map(|(at, ch)| matches!(ch, '#' | '^' | '|').then_some(written_at[at]))
        .unwrap_or(inner.len());
    let raw_page = &inner[..page_end];
    let left = raw_page.len() - raw_page.trim_start().len();
    let right = raw_page.trim_end().len();
    if left == right {
        return Err(FormatError::Parse(
            "a heading-only wikilink does not name the renamed document".to_string(),
        ));
    }
    if rewrite
        .replacement
        .chars()
        .any(|ch| matches!(ch, ']' | '|' | '#' | '^' | '\n' | '\r'))
    {
        return Err(FormatError::Parse(
            "renamed page cannot be represented losslessly as a wikilink".to_string(),
        ));
    }

    Ok(TextEdit::replace(
        Span::new(
            rewrite.span.start + inner_start + left,
            rewrite.span.start + inner_start + right,
        ),
        rewrite.replacement.clone(),
    ))
}

/// L'interno di un wikilink come lo legge il parser, con le barre degli escape
/// sciolte, e per ogni byte letto il byte scritto da cui comincia il suo
/// carattere: la barra, per un carattere escapato.
///
/// comrak scioglie gli escape del bersaglio (`clean_url`), e in una cella toglie
/// prima la barra di ogni `\|`: in entrambi i casi `[[Nota\|alias]]` punta a
/// `Nota`, e il `|` separa l'alias. Letto sui byte scritti, quel bersaglio era
/// `Nota\` e la rinomina lo rifiutava come cambiato.
fn unescaped(inner: &str) -> (String, Vec<usize>) {
    let mut read = String::with_capacity(inner.len());
    let mut written_at = Vec::with_capacity(inner.len());
    let mut chars = inner.char_indices().peekable();
    while let Some((at, ch)) = chars.next() {
        let ch = match chars.peek() {
            Some(&(_, next)) if ch == '\\' && next.is_ascii_punctuation() => {
                chars.next();
                next
            }
            _ => ch,
        };
        read.push(ch);
        written_at.resize(read.len(), at);
    }
    (read, written_at)
}

/// Il `replacement` di un path è la destinazione **decodificata** che il link
/// deve avere, non testo da incollare: `Nuova Nota.md` scritto nudo in
/// `[titolo](…)` non è più un link, e la nota perderebbe l'arco del grafo.
/// La destinazione si riscrive nella forma che rileggendola torna la stessa
/// ([`dest_text`], [`angled_dest`]): fra parentesi angolari resta fra
/// angolari, una nuda resta nuda finché può.
fn rewrite_path(
    source: &str,
    rewrite: &LinkRewrite,
    definitions: &Definitions,
) -> Result<TextEdit, FormatError> {
    let whole = source_slice(source, rewrite.span)?;
    let destination = match inline_destination(source, rewrite)? {
        Some(inline) => inline,
        None => definitions.of_link(whole, &rewrite.target).ok_or_else(|| {
            FormatError::Parse(
                "path-link has neither an inline destination nor a known definition".to_string(),
            )
        })?,
    };
    let replacement = &rewrite.replacement;
    if replacement.is_empty() || replacement.contains(['\n', '\r']) {
        return Err(FormatError::Parse(
            "renamed path cannot be represented losslessly as a Markdown destination".to_string(),
        ));
    }
    let angled = destination.start > 0 && source.as_bytes()[destination.start - 1] == b'<';
    let written = if angled {
        angled_dest(replacement)
    } else {
        dest_text(replacement)
    };
    Ok(TextEdit::replace(destination, written))
}

/// Le definizioni di riferimento della sorgente, cercate per etichetta.
struct Definitions {
    sites: Vec<DefinitionSite>,
    /// La prima definizione di ogni etichetta, che è quella che vale.
    by_label: OnceCell<HashMap<String, usize>>,
}

impl Definitions {
    fn new(sites: Vec<DefinitionSite>) -> Self {
        Definitions {
            sites,
            by_label: OnceCell::new(),
        }
    }

    /// La destinazione della definizione che il link `whole` usa. L'etichetta
    /// si confronta come fa comrak, prima com'è scritta e poi senza i segni di
    /// citazione che un a capo le lascia dentro; dove la sua normalizzazione e
    /// questa si separano (maiuscole che si sciolgono in due lettere) decide il
    /// bersaglio, se è di una definizione sola.
    fn of_link(&self, whole: &str, target: &LinkTarget) -> Option<Span> {
        let leads_there = |site: &DefinitionSite| LinkTarget::classify(&site.url) == *target;
        let by_label = self.by_label.get_or_init(|| {
            let mut first = HashMap::new();
            for (at, site) in self.sites.iter().enumerate() {
                first.entry(normalized_label(&site.label)).or_insert(at);
            }
            first
        });
        let label = reference_label(whole);
        if let Some(&at) = label.and_then(|label| by_label.get(&normalized_label(label))) {
            let site = &self.sites[at];
            return leads_there(site).then_some(site.dest);
        }
        let unquoted = label
            .and_then(|label| by_label.get(&normalized_label(&without_quote_marks(label))))
            .map(|&at| &self.sites[at])
            .filter(|site| leads_there(site));
        if let Some(site) = unquoted {
            return Some(site.dest);
        }
        // Forse è un link inline che non si è saputo leggere. Un riferimento
        // finisce con la parentesi della sua etichetta.
        if whole.contains("](") && !whole.ends_with(']') {
            return None;
        }
        let mut same_target = self.sites.iter().filter(|site| leads_there(site));
        let only = same_target.next()?;
        same_target.next().is_none().then_some(only.dest)
    }
}

/// L'etichetta di `[testo][nome]`, `[nome][]` o `[nome]`: un'etichetta non
/// contiene parentesi quadre nude, quindi è ciò che segue l'ultima.
fn reference_label(link: &str) -> Option<&str> {
    let last = after_last_bracket(link.strip_suffix(']')?)?;
    if !last.trim().is_empty() {
        return Some(last);
    }
    after_last_bracket(
        link.strip_suffix(']')?
            .strip_suffix(last)?
            .strip_suffix("][")?,
    )
}

fn after_last_bracket(text: &str) -> Option<&str> {
    let mut escaped = false;
    let mut after = None;
    for (at, byte) in text.bytes().enumerate() {
        match byte {
            _ if escaped => escaped = false,
            b'\\' => escaped = true,
            b'[' => after = Some(at + 1),
            _ => {}
        }
    }
    after.map(|at| &text[at..])
}

/// L'etichetta senza i `>` con cui comincia ogni sua riga dopo la prima: in una
/// citazione sono del blocco, e il parser non li mette nell'etichetta.
fn without_quote_marks(label: &str) -> String {
    let mut lines = label.lines();
    let first = lines.next().unwrap_or_default().to_string();
    lines.fold(first, |read, line| {
        read + "\n" + line.trim_start_matches([' ', '\t', '>'])
    })
}

fn normalized_label(label: &str) -> String {
    let words: Vec<&str> = label.split_whitespace().collect();
    words.join(" ").to_lowercase()
}

fn source_slice(source: &str, span: Span) -> Result<&str, FormatError> {
    source.get(span.start..span.end).ok_or_else(|| {
        FormatError::Parse(format!(
            "markdown rewrite span {}..{} is outside the source or splits UTF-8",
            span.start, span.end
        ))
    })
}

/// La destinazione di `[label](dest "title")` o `![alt](<dest>)`, senza le
/// parentesi, angolari comprese; `None` se il link non è inline.
///
/// Un `](` può stare anche dentro il codice, un attributo HTML o un'immagine
/// del testo del link. Quello vero porta al bersaglio del link e si chiude dove
/// il link finisce; se lo fanno in due non si sa quale sia, e si rifiuta.
fn inline_destination(source: &str, rewrite: &LinkRewrite) -> Result<Option<Span>, FormatError> {
    let whole = source_slice(source, rewrite.span)?;
    let mut candidates = whole
        .match_indices("](")
        .map(|(at, _)| rewrite.span.start + at + 2)
        .filter_map(|opener| destination_closing_at(source, opener, rewrite.span.end))
        .filter(|dest| {
            let written = &source[dest.clone()];
            let leads_there =
                |dest: &str| LinkTarget::classify(&decode_destination(dest)) == rewrite.target;
            // In una cella il parser toglie prima la barra di ogni `\|`.
            leads_there(written)
                || (written.contains("\\|") && leads_there(&written.replace("\\|", "|")))
        });
    let first = candidates.next();
    if first.is_some() && candidates.next().is_some() {
        return Err(FormatError::Parse(
            "path-link destination is ambiguous; refusing a partial link".to_string(),
        ));
    }
    Ok(first.map(|dest| Span::new(dest.start, dest.end)))
}

/// La destinazione che comincia dopo la parentesi in `opener`, se il link si
/// chiude in `end`.
fn destination_closing_at(source: &str, opener: usize, end: usize) -> Option<Range<usize>> {
    // Dopo un a capo la riga ricomincia coi segni delle citazioni che la
    // contengono: non sono del link.
    let blanks = |at: usize| {
        let mut line_start = false;
        let rest = source.as_bytes()[at..].iter();
        at + rest
            .take_while(|&&byte| {
                line_start |= matches!(byte, b'\n' | b'\r');
                is_blank(byte) || (line_start && byte == b'>')
            })
            .count()
    };
    let (after, dest, start) = dest_at(source, blanks(opener))?;
    let title = blanks(after);
    let title_end = match title_at(source, title) {
        Some((title_end, _)) if title > after => title_end,
        _ => title,
    };
    let close = blanks(title_end);
    if source.as_bytes().get(close) != Some(&b')') {
        return None;
    }
    // Fra la destinazione e la parentesi c'è un a capo: per comrak il link
    // finisce con la destinazione.
    let broken = source[after..close].contains(['\n', '\r']);
    let closes = if broken { after } else { close + 1 };
    (closes == end && !dest.is_empty()).then(|| start..start + dest.len())
}

fn is_blank(byte: u8) -> bool {
    matches!(byte, b' ' | b'\t' | b'\n' | b'\r' | 0x0b | 0x0c)
}

#[cfg(test)]
mod tests {
    use fub_abi::edit::{EditRequest, Revision};
    use fub_abi::model::LinkTarget;

    use super::*;
    use crate::parse::parse_markdown;

    fn rewritten(source: &str, replacement: &str) -> String {
        let ctx = ParseContext::obsidian("note.md");
        let model = parse_markdown(source, &ctx).expect("parse");
        let link = model.links.first().expect("link");
        let edits = rewrite_links(
            source,
            &ctx,
            &[LinkRewrite {
                span: link.span,
                target: link.target.clone(),
                replacement: replacement.to_string(),
            }],
        )
        .expect("rewrite");
        EditRequest::new(Revision::of(source), edits)
            .apply_to(source)
            .expect("apply")
            .0
    }

    #[test]
    fn wikilink_changes_only_page_and_preserves_embed_heading_and_alias() {
        assert_eq!(
            rewritten("prima ![[Old#Heading|label]] dopo", "New"),
            "prima ![[New#Heading|label]] dopo"
        );
    }

    /// Ogni link della nota, riscritto da solo.
    fn each_rewritten(source: &str) -> Vec<String> {
        let ctx = ParseContext::obsidian("note.md");
        let model = parse_markdown(source, &ctx).expect("parse");
        let one = |link: &fub_abi::model::Link| {
            let rewrite = LinkRewrite {
                span: link.span,
                target: link.target.clone(),
                replacement: "N".to_string(),
            };
            let edits = rewrite_links(source, &ctx, &[rewrite])
                .unwrap_or_else(|e| panic!("{source:?}, {:?}: {e:?}", link.target));
            let request = EditRequest::new(Revision::of(source), edits);
            request.apply_to(source).expect("apply").0
        };
        model.links.iter().map(one).collect()
    }

    /// La destinazione, il titolo e l'etichetta di un link possono andare a
    /// capo, anche dentro una citazione o una voce: si riscrive quel link, e
    /// quelli che lo seguono nello stesso paragrafo.
    #[test]
    fn a_link_wrapped_inside_its_parentheses_is_rewritten_and_so_are_the_next() {
        for source in [
            "[a](\n@A)\n[b](@B)\n[[@C]]",
            "[a](@A\n\"t\")\n[b](@B)",
            "[a](@A \"t\nu\")\n[b](@B)",
            "[a](\r\n@A)\r\n[b](@B) [[@C]]",
            "> [a](\n> @A)",
            "> [a](@A\n> \"t\") [b](@B)\n> [[@C]]",
            "> [a](@A\n> )",
            "> [a](@A \"t\n> u\") [b](@B)\n> [c](@C)",
            "> [a](\n@A) [b](@B)",
            ">[a](\n><@A>)",
            "> > [a](\n> > @A)\n> > [b](@B)",
            "- [a](\n  @A) è [b](@B)\n  [[@C]]",
            "- [a](\n  @A\n  \"t\") [b](@B)",
            "- [ ] [a](\n  @A) [b](@B)",
            "> - [a](\n>   @A) *x\n>   [b](@B)*",
            "> [!note]\n> [a](\n> @A)\n> [b](@B)",
            "> ![a](\n> @A) [![i](\n> @B)](\n> @C)",
            "- x [a](\n  @A) `c\n  d` [b](@B)\n  [c](@C)",
            "[x]: z.md\n[a](\n@A) [b](@B)\n[c](@C)",
            "Un[^1].\n\n[^1]: [a](\n    @A) [b](@B)\n    [[@C]]",
        ] {
            let names = ["A", "B", "C"]
                .iter()
                .filter(|n| source.contains(&format!("@{n}")));
            let written = |changed: &str| {
                let named = |text: String, name: &str| {
                    let new = if name == changed { "N" } else { name };
                    text.replace(&format!("@{name}"), new)
                };
                ["A", "B", "C"].into_iter().fold(source.to_string(), named)
            };
            let mut found = each_rewritten(&written(""));
            let mut expected: Vec<String> = names.map(|name| written(name)).collect();
            found.sort();
            expected.sort();
            assert_eq!(found, expected, "{source:?}");
        }
    }

    /// Con due definizioni verso lo stesso file si riscrive quella che il link
    /// nomina, anche quando la sua etichetta va a capo dentro una citazione.
    #[test]
    fn a_wrapped_label_inside_a_quote_finds_its_own_definition() {
        let definitions = "\n\n[altra]: Old.md\n[due parole]: Old.md\n";
        let expected = "\n\n[altra]: Old.md\n[due parole]: N\n";
        for link in [
            "[x][due\nparole]",
            "> [x][due\n> parole]",
            "> [due\n> parole]",
            "> [due\n> parole][]",
            "> [x][due\r\n> parole]",
            ">[x][due\n>parole]",
            "> > [x][due\n> > parole]",
            "> > [x][due\n>> parole]",
            "> [x][due\nparole]",
            "> - [x][due\n>   parole]",
            "- > [x][due\n  > parole]",
            "> [!note]\n> ![x][due\n> parole]",
        ] {
            assert_eq!(
                each_rewritten(&format!("{link}{definitions}")),
                [format!("{link}{expected}")],
                "{link:?}"
            );
        }
    }

    /// Un `>` che è una parola dell'etichetta resta suo, anche a inizio riga.
    #[test]
    fn a_literal_greater_than_stays_in_the_label() {
        let source = "x [y][due\n    > parole]\n\n[due parole]: Old.md\n[due > parole]: Old.md\n";
        assert_eq!(
            each_rewritten(source),
            [source.replace("[due > parole]: Old.md", "[due > parole]: N")]
        );
    }

    /// Il bersaglio si legge come lo legge il parser, con gli escape sciolti:
    /// `[[Old\|alias]]` è la forma di un alias in una cella, e nel resto del
    /// testo `\|` e `\#` separano come `|` e `#`. La barra resta dov'era.
    #[test]
    fn an_escaped_separator_stays_a_separator() {
        for (source, expected) in [
            (
                "| a |\n|---|\n| [[Old\\|alias]] |\n",
                "| a |\n|---|\n| [[New\\|alias]] |\n",
            ),
            (
                "| a |\n|---|\n| [[Old#H\\|alias]] |\n",
                "| a |\n|---|\n| [[New#H\\|alias]] |\n",
            ),
            (
                "| a |\n|---|\n| x\\|y [[Old]] |\n",
                "| a |\n|---|\n| x\\|y [[New]] |\n",
            ),
            (
                "| a |\n|---|\n| x\\|y [l](Old) |\n",
                "| a |\n|---|\n| x\\|y [l](New) |\n",
            ),
            ("[[Old\\|alias]] fuori", "[[New\\|alias]] fuori"),
            ("[[Old\\#H]]", "[[New\\#H]]"),
            ("[[Old\\\\|alias]]", "[[New|alias]]"),
            ("[[Dir\\Old|alias]]", "[[New|alias]]"),
            ("[[Città#H]]", "[[New#H]]"),
        ] {
            assert_eq!(rewritten(source, "New"), expected, "{source:?}");
        }
    }

    #[test]
    fn inline_path_preserves_label_title_and_delimiters() {
        assert_eq!(
            rewritten("[label](old.md \"title\")", "dir/new%20name.md"),
            "[label](dir/new%20name.md \"title\")"
        );
        assert_eq!(
            rewritten("![alt](<old file.md>)", "new%20file.md"),
            "![alt](<new%20file.md>)"
        );
    }

    fn reparsed_target(source: &str) -> Option<LinkTarget> {
        let ctx = ParseContext::obsidian("note.md");
        let model = parse_markdown(source, &ctx).expect("parse");
        model.links.first().map(|link| link.target.clone())
    }

    #[test]
    fn renamed_path_stays_a_link_that_reaches_the_new_name() {
        // Il caso della segnalazione: una destinazione nuda con uno spazio
        // non è più un link.
        assert_eq!(
            rewritten("[titolo](vecchia.md)", "Nuova Nota.md"),
            "[titolo](<Nuova Nota.md>)"
        );
        let names = [
            "Nuova Nota.md",
            "cartella/Nuova Nota.md#Sezione con spazi",
            "città vecchia.md",
            "a(b.md",
            "a)b.md",
            "a(b)c.md",
            "x<y>.md",
            "barra\\rovescia.md",
            "R&D.md",
            "a&amp;b.md",
            "a&#38;b.md",
            "a&#x26;b.md",
            "tab\tqui.md",
            "Nuova%20Nota.md",
        ];
        let sources = [
            "[titolo](vecchia.md)",
            "[titolo](vecchia.md \"titolo\")",
            "[titolo](<vecchia file.md>)",
            "![alt](vecchia.md)",
        ];
        for name in names {
            for source in sources {
                let out = rewritten(source, name);
                assert_eq!(
                    reparsed_target(&out),
                    Some(LinkTarget::Path(name.to_string())),
                    "{source:?} rinominato in {name:?} è diventato {out:?}"
                );
            }
        }
    }

    #[test]
    fn a_destination_that_markdown_cannot_hold_is_refused() {
        let ctx = ParseContext::obsidian("note.md");
        let source = "[titolo](vecchia.md)";
        let model = parse_markdown(source, &ctx).expect("parse");
        let link = model.links.first().expect("link");
        for replacement in ["a\nb.md", "a\r\nb.md", ""] {
            let err = rewrite_links(
                source,
                &ctx,
                &[LinkRewrite {
                    span: link.span,
                    target: link.target.clone(),
                    replacement: replacement.to_string(),
                }],
            )
            .expect_err("a line ending has no form in a destination");
            assert!(matches!(err, FormatError::Parse(_)));
        }
    }

    #[test]
    fn request_must_name_the_link_observed_at_that_span() {
        let ctx = ParseContext::obsidian("note.md");
        let err = rewrite_links(
            "[[Old]]",
            &ctx,
            &[LinkRewrite {
                span: Span::new(0, 7),
                target: LinkTarget::wiki("Other"),
                replacement: "New".to_string(),
            }],
        )
        .expect_err("stale target");
        assert!(matches!(err, FormatError::Parse(_)));
    }

    /// Tutti i link per percorso della sorgente, verso `to`.
    fn all_paths(source: &str, to: impl Fn(&str) -> &'static str) -> Result<String, FormatError> {
        let ctx = ParseContext::obsidian("note.md");
        let model = parse_markdown(source, &ctx).expect("parse");
        let rewrites: Vec<_> = model
            .links
            .iter()
            .filter_map(|link| match &link.target {
                LinkTarget::Path(path) => Some(LinkRewrite {
                    span: link.span,
                    target: link.target.clone(),
                    replacement: to(path).to_string(),
                }),
                _ => None,
            })
            .collect();
        assert!(!rewrites.is_empty(), "nessun link in {source:?}");
        let edits = rewrite_links(source, &ctx, &rewrites)?;
        Ok(EditRequest::new(Revision::of(source), edits)
            .apply_to(source)
            .expect("apply")
            .0)
    }

    #[test]
    fn a_reference_is_rewritten_once_in_its_definition() {
        for (source, expected) in [
            ("[a][r]\n\n[r]: old.md\n", "[a][r]\n\n[r]: new.md\n"),
            ("[r][]\n\n[r]: old.md 'T'", "[r][]\n\n[r]: new.md 'T'"),
            (
                "![r]\n\n[r]:  <old.md>  \"T\"\n",
                "![r]\n\n[r]:  <new.md>  \"T\"\n",
            ),
            // Molti riferimenti, scritti in modi diversi.
            (
                "[a][Il  Nome] ![il nome][] [IL NOME] [b [c]][il nome]\n\n[Il Nome]:\n  old.md\n",
                "[a][Il  Nome] ![il nome][] [IL NOME] [b [c]][il nome]\n\n[Il Nome]:\n  new.md\n",
            ),
            // La prima definizione vale, la seconda e quella che nessuno usa no.
            (
                "[r]\n\n[r]: old.md\n[r]: old.md\n[s]: old.md\n",
                "[r]\n\n[r]: new.md\n[r]: old.md\n[s]: old.md\n",
            ),
            // Dentro una citazione, una lista, e in testa a un paragrafo.
            ("> [r]\n>\n> [r]: old.md\n", "> [r]\n>\n> [r]: new.md\n"),
            ("- [r]\n\n  [r]: old.md\n", "- [r]\n\n  [r]: new.md\n"),
            // La destinazione sulla riga dopo, dentro i contenitori.
            (
                "> [a][r]\n>\n> [r]:\n> old.md\n",
                "> [a][r]\n>\n> [r]:\n> new.md\n",
            ),
            (
                "- > [a][r]\n  >\n  > [r]:\n  >   <old.md>\n  >   \"T\"\n",
                "- > [a][r]\n  >\n  > [r]:\n  >   <new.md>\n  >   \"T\"\n",
            ),
            (
                "> [r]:\r\n> old.md\r\n> testo [r]\r\n",
                "> [r]:\r\n> new.md\r\n> testo [r]\r\n",
            ),
            // La seconda definizione di fila dentro una citazione.
            (
                "> [s]: altro.md\n> [r]: old.md\n\n[a][r]\n",
                "> [s]: altro.md\n> [r]: new.md\n\n[a][r]\n",
            ),
            ("[r]: old.md\ntesto [r]\n", "[r]: new.md\ntesto [r]\n"),
            (
                "[a\\]b]\n\n[a\\]b]: old.md\n",
                "[a\\]b]\n\n[a\\]b]: new.md\n",
            ),
            // L'etichetta a capo dentro una citazione: decide il bersaglio.
            (
                "> [x][uno\n> due]\n\n[uno due]: old.md\n",
                "> [x][uno\n> due]\n\n[uno due]: new.md\n",
            ),
            // Un'immagine per riferimento dentro un link scritto per esteso.
            (
                "[![i][r]](old.md)\n\n[r]: old.md\n",
                "[![i][r]](new.md)\n\n[r]: new.md\n",
            ),
        ] {
            let read = all_paths(source, |_| "new.md");
            assert_eq!(read.as_deref(), Ok(expected), "{source:?}");
        }
        assert_eq!(
            all_paths("[r]\n\n[r]: old.md\n", |_| "a b(.md").unwrap(),
            "[r]\n\n[r]: <a b(.md>\n"
        );
    }

    /// `](` nel codice, in un attributo o nel titolo non apre la destinazione, e
    /// una destinazione che non si sa indicare con certezza si rifiuta.
    /// Una nota a piè di pagina che nessuno richiama esce dall'albero di comrak,
    /// ma le definizioni scritte dentro o subito dopo valgono lo stesso.
    #[test]
    fn a_definition_in_an_uncited_footnote_is_rewritten_too() {
        for source in [
            "[a][rif]\n\n[^n]: testo\n\n    [rif]: vecchia.md\n",
            "[a][rif]\n\n[^n]: testo\n\n[rif]: vecchia.md\n",
            "[a][rif]\n\n[^n]: [rif]: vecchia.md\n",
            "\u{feff}[a][rif]\n\n[^n]: testo\n\n    [rif]: vecchia.md\n",
            "[a][rif] e [^n]\n\n[^n]: testo\n\n    [rif]: vecchia.md\n",
        ] {
            assert_eq!(
                all_paths(source, |_| "nuova.md").ok(),
                Some(source.replace("vecchia.md", "nuova.md")),
                "{source:?}"
            );
        }
    }

    #[test]
    fn only_the_destination_of_the_link_itself_is_rewritten() {
        for (source, expected) in [
            ("[`x](y`](old.md) z", "[`x](y`](new.md) z"),
            ("[`x](old.md`](old.md) z", "[`x](old.md`](new.md) z"),
            (
                "[`x](y`][r]\n\n[r]: old.md\n",
                "[`x](y`][r]\n\n[r]: new.md\n",
            ),
            (
                "[`x](old.md)`][r]\n\n[r]: old.md\n",
                "[`x](old.md)`][r]\n\n[r]: new.md\n",
            ),
            (
                "[<a title=\"](\">z</a>](old.md)",
                "[<a title=\"](\">z</a>](new.md)",
            ),
            ("[![i](old.md)](old.md)", "[![i](new.md)](new.md)"),
            (
                "[a](old.md \"](old.md\") ![b]( <old.md> '(' )",
                "[a](new.md \"](old.md\") ![b]( <new.md> '(' )",
            ),
            ("[a](\\old&#46;md)", "[a](new.md)"),
            ("[a](old.md\n\"t\") b", "[a](new.md\n\"t\") b"),
            ("[a](\nold.md\n) b", "[a](\nnew.md\n) b"),
            ("[a](old.md \"t\nu\") b", "[a](new.md \"t\nu\") b"),
        ] {
            let read = all_paths(source, |_| "new.md");
            assert_eq!(read.as_deref(), Ok(expected), "{source:?}");
        }
        let two = "[`](b.md' '`](b.md')";
        assert!(all_paths(two, |_| "new.md").is_err(), "{two}");
        // La barra di una cella, che il parser toglie prima di leggere il link.
        assert_eq!(
            all_paths("| a |\n|---|\n| [l](a\\|b.md) |\n", |_| "new.md").unwrap(),
            "| a |\n|---|\n| [l](new.md) |\n"
        );
    }

    /// La lettura tenuta dopo un rifiuto vale solo per la stessa sorgente.
    #[test]
    fn a_refusal_does_not_change_the_answers_that_follow() {
        let ctx = ParseContext::obsidian("note.md");
        let ask = |source: &str, replacement: &str| {
            let model = parse_markdown(source, &ctx).expect("parse");
            let link = model.links.first().expect("link");
            let request = LinkRewrite {
                span: link.span,
                target: link.target.clone(),
                replacement: replacement.to_string(),
            };
            rewrite_links(source, &ctx, &[request])
        };
        let kept = || REFUSED.with_borrow(Option::is_some);
        assert!(ask("[a](old.md)", "").is_err());
        assert!(ask("[a](old.md)", "new.md").is_ok());
        assert!(kept());
        let edits = ask("[abc](old.md)", "new.md").expect("un'altra sorgente");
        assert_eq!(edits[0].span, Span::new(6, 12));
        assert!(!kept(), "la lettura di prima è andata");
    }

    #[test]
    fn two_references_cannot_send_their_definition_to_two_places() {
        let ctx = ParseContext::obsidian("note.md");
        let source = "[r] [r]\n\n[r]: old.md\n";
        let model = parse_markdown(source, &ctx).expect("parse");
        let rewrites: Vec<_> = model
            .links
            .iter()
            .zip(["uno.md", "due.md"])
            .map(|(link, to)| LinkRewrite {
                span: link.span,
                target: link.target.clone(),
                replacement: to.to_string(),
            })
            .collect();
        assert_eq!(rewrites.len(), 2);
        rewrite_links(source, &ctx, &rewrites).expect_err("una definizione, due destinazioni");
    }
}
