//! Riscrittura provider-owned dei riferimenti `.canvas`.
//!
//! Contratto (Main, `FormatProvider::rewrite_links`): batch di [`LinkRewrite`]
//! → `Some(Vec<TextEdit>)` che copre **tutte** le richieste, o errore. Mai
//! omissioni silenziose, mai fallback raw del kernel, mai riserializzazione
//! dell'intero documento: ogni edit tocca solo i byte dello span richiesto,
//! il resto dei byte resta identico — escape e campi unknown compresi.
//!
//! Decide il literale in cui cade lo span, non la specie del bersaglio:
//! - `file` di una card: lo span copre il contenuto del literale. Il
//!   `replacement` è il nuovo path URI-like deciso dal kernel; nel JSON Canvas
//!   va il percorso **letterale** relativo al vault, quindi si toglie il
//!   prefisso `/` del grafo, si decodificano i `%XX` e si scrive JSON-escapato.
//! - `text` di una card: è Markdown, e la regola è quella delle note. Gli span
//!   si portano nel testo decodificato via mappa esatta, il provider Markdown
//!   riscrive wikilink, link e immagini (e rifiuta i nomi che non sa scrivere),
//!   le sue modifiche si rimappano nei byte grezzi.
//!
//! Mai interi valori, mai prima occorrenza per contenuto: con escape prima o
//! dentro il target, Unicode, o due link identici, lo span identifica
//! l'occorrenza e la mappa le coordinate. Span fuori da ogni literale, a metà
//! escape/char, o su un interno che non parsa al target → errore Parse.
//!
//! Lo span è risolto contro il **percorso** del literale (`nodes[i].file`,
//! `nodes[i].text`), mai cercato per chiave+valore: uno span dentro `extra` o
//! in un'altra card non corrisponde a nessun percorso e viene rifiutato, anche
//! se il testo coincide.

use std::collections::BTreeMap;

use fub_abi::format::{DocumentSource, LinkRewrite, ParseContext};
use fub_abi::model::{LinkTarget, Span};
use fub_abi::rules::path::{percent_decode, split_fragment};
use fub_abi::{FormatError, FormatProvider, TextEdit};
use fub_format_markdown::MarkdownProvider;

use super::json_map::{
    canvas_literals, decoded_to_raw, literal_containing, raw_to_decoded, CanvasField, LiteralPath,
    MappedLiteral,
};
use super::parse::{card_ctx, vault_path};

/// Riscrittura batch reale, consumata dal trait `FormatProvider::rewrite_links`.
pub fn rewrite_links(
    source: &str,
    ctx: &ParseContext,
    rewrites: &[LinkRewrite],
) -> Result<Vec<TextEdit>, FormatError> {
    let literals = canvas_literals(source).map_err(FormatError::Parse)?;
    let mut edits = Vec::with_capacity(rewrites.len());
    // Le richieste di ogni card di testo, insieme: il suo Markdown si legge una
    // volta sola.
    let mut in_text: BTreeMap<usize, (&MappedLiteral, Vec<LinkRewrite>)> = BTreeMap::new();
    for rewrite in rewrites {
        if let LinkTarget::Url(_) = rewrite.target {
            return Err(FormatError::Parse(
                "canvas rewrite of a remote URL is not a vault rename".to_string(),
            ));
        }
        let literal = literal_containing(&literals, rewrite.span.start, rewrite.span.end);
        match literal.map(|lit| (lit, &lit.path)) {
            Some((
                lit,
                LiteralPath::Node {
                    field: CanvasField::Text,
                    ..
                },
            )) => {
                let decoded = LinkRewrite {
                    span: decoded_span(lit, rewrite.span)?,
                    target: rewrite.target.clone(),
                    replacement: rewrite.replacement.clone(),
                };
                let (_, wanted) = in_text
                    .entry(lit.content_start)
                    .or_insert_with(|| (lit, Vec::new()));
                wanted.push(decoded);
            }
            Some((
                lit,
                LiteralPath::Node {
                    field: CanvasField::File,
                    ..
                },
            )) => edits.push(rewrite_file_literal(lit, rewrite)?),
            _ => {
                return Err(FormatError::Parse(
                    "canvas rewrite span is not inside a text or file card".to_string(),
                ))
            }
        }
    }
    for (lit, wanted) in in_text.into_values() {
        rewrite_text_literal(lit, ctx, &wanted, &mut edits)?;
    }
    // Ordine stabile per span, come EditRequest vuole un insieme non
    // sovrapposto: due rewrite sullo stesso punto = errore, non merge.
    edits.sort_by_key(|e: &TextEdit| (e.span.start, e.span.end));
    for pair in edits.windows(2) {
        if pair[1].span.start < pair[0].span.end {
            return Err(FormatError::Parse(
                "canvas link rewrites overlap; refusing a partial rename".to_string(),
            ));
        }
    }
    Ok(edits)
}

/// Lo span nel testo decodificato del literale che lo contiene.
fn decoded_span(lit: &MappedLiteral, span: Span) -> Result<Span, FormatError> {
    raw_to_decoded(
        &lit.map,
        lit.content_end - lit.content_start,
        span.start - lit.content_start,
        span.end - lit.content_start,
    )
    .map(|(start, end)| Span::new(start, end))
    .ok_or_else(|| {
        FormatError::Parse("canvas rewrite span splits a JSON escape or character".to_string())
    })
}

/// Card testo: riscrive i link con la regola delle note, sullo stesso testo e
/// con lo stesso contesto con cui il parse li ha trovati.
fn rewrite_text_literal(
    lit: &MappedLiteral,
    ctx: &ParseContext,
    wanted: &[LinkRewrite],
    edits: &mut Vec<TextEdit>,
) -> Result<(), FormatError> {
    let rewritten = MarkdownProvider::new()
        .rewrite_links(
            &DocumentSource::Text(lit.decoded.clone()),
            &card_ctx(ctx),
            wanted,
        )?
        .ok_or_else(|| {
            FormatError::Parse("the text of a canvas card has no link rule".to_string())
        })?;
    let raw_len = lit.content_end - lit.content_start;
    for edit in rewritten {
        let (start, end) = decoded_to_raw(&lit.map, raw_len, edit.span.start, edit.span.end)
            .ok_or_else(|| {
                FormatError::Parse("canvas text link does not map to JSON bytes".to_string())
            })?;
        edits.push(TextEdit::replace(
            Span::new(lit.content_start + start, lit.content_start + end),
            json_escape(&edit.text),
        ));
    }
    Ok(())
}

/// Card file: lo span copre il contenuto del literale. Si verifica che il
/// valore logico corrisponda al target atteso, poi si scrive il percorso
/// letterale. Un `%20` che fa parte del nome resta scritto `%20`.
fn rewrite_file_literal(
    lit: &MappedLiteral,
    rewrite: &LinkRewrite,
) -> Result<TextEdit, FormatError> {
    let LinkTarget::Path(expected) = &rewrite.target else {
        return Err(FormatError::Parse(
            "canvas file rewrite carries a non-path target".to_string(),
        ));
    };
    let span = decoded_span(lit, rewrite.span)?;
    let current = lit.decoded.get(span.start..span.end).ok_or_else(|| {
        FormatError::Parse("canvas rewrite span is not on a char boundary".to_string())
    })?;
    if !path_matches(&vault_path(current), expected) {
        return Err(FormatError::Parse(format!(
            "canvas rewrite target changed under us: expected {expected:?}, found {current:?}"
        )));
    }
    let (path, fragment) = split_fragment(&rewrite.replacement);
    let path = percent_decode(path.strip_prefix('/').unwrap_or(path));
    Ok(TextEdit::replace(
        rewrite.span,
        json_escape(&format!("{path}{fragment}")),
    ))
}

/// Confronto tollerante solo per fragment assente da un lato. Non tollera path
/// diversi: quello è un conflitto vero.
fn path_matches(current_normalized: &str, expected: &str) -> bool {
    if current_normalized == expected {
        return true;
    }
    let (c_path, c_frag) = split_fragment(current_normalized);
    let (e_path, e_frag) = split_fragment(expected);
    if c_frag.is_empty() || e_frag.is_empty() {
        return c_path == e_path;
    }
    false
}

/// Escaping JSON canonico di un frammento (virgolette escluse dal chiamante —
/// l'edit copre solo i byte dello span, mai i delimitatori del literale).
fn json_escape(value: &str) -> String {
    let mut out = String::with_capacity(value.len() + 2);
    for ch in value.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            '\u{0008}' => out.push_str("\\b"),
            '\u{000C}' => out.push_str("\\f"),
            c if (c as u32) < 0x20 => {
                out.push_str(&format!("\\u{:04x}", c as u32));
            }
            c => out.push(c),
        }
    }
    out
}
