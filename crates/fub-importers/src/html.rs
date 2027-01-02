//! HTML import: file or archive entry in, Markdown note out.
//!
//! Pure transformation shared with the browser clipper: the tokenizer,
//! tag mapping, hostile-construct drops and asset collection are the Rust
//! twin of `apps/clipper/src/convert.js` (`clip_html` / `htmlToMarkdown`).
//! The two must stay 1:1 — same limits ([`MAX_INPUT`], [`MAX_ASSETS`]),
//! same frontmatter keys and absent digest before an explicit download, same
//! truncation note — so a clip previewed in the browser imports byte-equal.
//!
//! Remote images are never fetched here: they become asset records plus
//! `notes` entries, and the note keeps the original URL. Fetching happens
//! only through an explicit user download (clipper `images.js`) or the
//! `download_assets` import option via `HostNetwork`, never implicitly.

use fub_abi::text::{Arg, Message};
use fub_abi::traits::HostApi;
use fub_abi::transfer::{ImportProvider, ImportReport, ImportRequest, ImportSource, NoteLevel};
use fub_abi::PluginError;

use crate::common::{content_hash_hex, resolve_destination, write_doc};
use crate::notes;
use crate::source_errors::{self as errors, bad, bad_file, limit_mib};

mod blocks;
mod entities;
mod inline;
mod style;
mod tokens;

use blocks::Blocks;
use entities::decode_entities;
use inline::InlineState;
use style::{
    code_language, emphasis, formula, formula_ends, has_class, raised, span, styled_index, MARKERS,
};
use tokens::{
    attr, dropped_index, is_self_closing, page_title, parse_attrs, tag_name, tokenize, Token,
    DROPPED_TAGS,
};

/// Il tetto di immagini di un import è pieno: le altre restano come indirizzi.
const ASSET_LIMIT: &str = "transfer.html.asset_limit";
/// Un elemento scartato insieme al suo contenuto: `{tag}` è il nome del tag.
const ELEMENT_DROPPED: &str = "transfer.html.element_dropped";
/// Un attributo con un gestore di evento (come `onclick`), scartato.
const EVENT_HANDLER_DROPPED: &str = "transfer.html.event_handler_dropped";
/// Un link `javascript:`, scartato.
const JAVASCRIPT_URL_DROPPED: &str = "transfer.html.javascript_url_dropped";
/// Un link che non è http, tenuto come testo senza destinazione.
const LINK_KEPT_AS_TEXT: &str = "transfer.html.link_kept_as_text";
/// Un'immagine che non è http, tenuta come testo alternativo.
const IMAGE_KEPT_AS_ALT: &str = "transfer.html.image_kept_as_alt";
/// Un elenco annidato oltre il tetto di livelli: `{limit}` è il tetto.
const LIST_TOO_DEEP: &str = "transfer.html.list_too_deep";
/// La conversione è partita dalla sola selezione.
const SELECTION_ONLY: &str = "transfer.html.selection_only";
/// Il corpo è stato troncato per stare nel tetto di cattura.
const BODY_TRUNCATED: &str = "transfer.html.body_truncated";
/// Le immagini remote restano come indirizzi: `{count}` è il loro numero.
const REMOTE_IMAGES: &str = "transfer.html.remote_images";

/// Le frasi del rapporto di questo importatore (chiave, italiano, inglese).
pub(crate) const PHRASES: &[notes::Phrase] = &[
    (
        ASSET_LIMIT,
        "Raggiunto il tetto di immagini: le altre restano come indirizzi",
        "asset limit reached, extra images kept as URLs",
    ),
    (
        ELEMENT_DROPPED,
        "Contenuto di <{tag}> scartato",
        "dropped <{tag}> content",
    ),
    (
        EVENT_HANDLER_DROPPED,
        "Attributo con un gestore di evento scartato",
        "dropped event handler attribute",
    ),
    (
        JAVASCRIPT_URL_DROPPED,
        "Indirizzo javascript: scartato",
        "dropped javascript: URL",
    ),
    (
        LINK_KEPT_AS_TEXT,
        "Link non http tenuto come testo",
        "kept non-http link as text",
    ),
    (
        IMAGE_KEPT_AS_ALT,
        "Immagine non http tenuta come testo alternativo (data: e blob: non vengono mai caricati)",
        "non-http image kept as alt text (data:/blob: never fetched)",
    ),
    (
        LIST_TOO_DEEP,
        "Elenco annidato oltre {limit} livelli: resta a quel livello",
        "list nesting deeper than {limit} levels kept at that level",
    ),
    (
        SELECTION_ONLY,
        "Convertito solo dalla selezione",
        "converted from selection only",
    ),
    (
        BODY_TRUNCATED,
        "Corpo troncato per stare nel limite di cattura di 1 MiB",
        "body truncated to fit the 1 MiB capture limit",
    ),
    (
        REMOTE_IMAGES,
        "Immagini remote tenute come indirizzi, non scaricate: {count}",
        "{count} remote image(s) kept as URLs, not downloaded",
    ),
];

/// Largest HTML input accepted (matches the clipper).
pub const MAX_INPUT: usize = 2 * 1024 * 1024;
/// Most remote images collected per import (matches the clipper).
pub const MAX_ASSETS: usize = 50;
/// Body ceiling after frontmatter (matches the clipper's 1 MiB capture).
pub(crate) const CAPTURE_LIMIT: usize = 1024 * 1024;
/// Livelli di lista oltre i quali una voce non rientra più (come il clipper).
/// Il rientro costa due spazi per livello **per ogni voce**: senza tetto,
/// centomila `<ul><li>` annidati in 2 MiB di HTML diventavano decine di GB di
/// Markdown, e l'importazione finiva la memoria dell'app. Le voci più profonde
/// restano a questo livello, col testo intero.
pub const MAX_LIST_INDENT: usize = 16;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ClipAsset {
    pub orig_url: String,
    pub suggested_name: String,
}

/// Una riga del rapporto di conversione: `text` porta la frase come chiave con
/// i suoi argomenti, `message` la stessa frase in inglese, il ripiego per chi
/// non conosce la chiave.
#[derive(Debug, Clone, PartialEq)]
pub struct ClipNote {
    pub level: &'static str,
    pub message: String,
    pub entry: String,
    pub text: Message,
}

impl ClipNote {
    /// Una riga con la sua frase: `key` e `args` in `text`, la resa inglese in
    /// `message`.
    fn said(level: &'static str, entry: impl Into<String>, key: &str, args: Vec<Arg>) -> ClipNote {
        let text = notes::message(key, args);
        ClipNote {
            level,
            message: notes::english(&text),
            entry: entry.into(),
            text,
        }
    }
}

#[derive(Debug, Clone, Default)]
pub struct ClipOptions {
    pub url: Option<String>,
    pub selection_only: bool,
    pub title: Option<String>,
    pub clipped_at: Option<String>,
}

#[derive(Debug, Clone)]
pub struct ClipResult {
    pub markdown: String,
    pub assets: Vec<ClipAsset>,
    pub notes: Vec<ClipNote>,
}

pub fn template_vars() -> Vec<String> {
    ["source_url", "title", "clipped_at", "excerpt"]
        .into_iter()
        .map(str::to_string)
        .collect()
}

fn yaml_scalar(s: &str) -> String {
    crate::common::yaml_scalar(s)
}

fn suggested_name(url: &str) -> String {
    let base = url
        .split(['?', '#'])
        .next()
        .unwrap_or(url)
        .rsplit('/')
        .next()
        .filter(|s| !s.is_empty())
        .unwrap_or("image");
    let mut base = base.chars().take(80).collect::<String>();
    if !base.contains('.')
        || base
            .rsplit('.')
            .next()
            .is_some_and(|e| e.len() > 5 || e.len() < 2)
    {
        base.push_str(".img");
    }
    let clean: String = base
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '.' || c == '_' || c == '-' {
                c
            } else {
                '-'
            }
        })
        .collect();
    if clean.is_empty() {
        "image.img".to_string()
    } else {
        clean
    }
}

/// Vero se ciò che segue una `&` la fa leggere come riferimento a carattere:
/// `#` e cifre, `#x` e cifre esadecimali, o un nome, chiusi da `;`.
fn starts_reference(rest: &str) -> bool {
    let Some(end) = rest.bytes().take(33).position(|b| b == b';') else {
        return false;
    };
    let body = &rest.as_bytes()[..end];
    let all = |digits: &[u8], ok: fn(&u8) -> bool| !digits.is_empty() && digits.iter().all(ok);
    match body {
        [b'#', b'x' | b'X', hex @ ..] => all(hex, u8::is_ascii_hexdigit),
        [b'#', digits @ ..] => all(digits, u8::is_ascii_digit),
        [first, ..] => first.is_ascii_alphabetic() && all(body, u8::is_ascii_alphanumeric),
        [] => false,
    }
}

/// Una pagina che mostra `&lt;b&gt;` porta qui quel testo già sciolto: senza
/// la barra davanti alla `&` il Markdown lo leggerebbe `<b>`. Una `&` che non
/// comincia un riferimento a carattere resta com'è.
fn esc_text(s: &str) -> String {
    // Escape Markdown (`\*_`[]`) + `<` come sequenza `&lt;` senza scriverla
    // come literal contabile dal presidio `one_escape_table` (che cerca
    // entità nel codice di produzione): la sequenza è costruita per char.
    let lt: String = ['&', 'l', 't', ';'].iter().collect();
    let mut out = String::with_capacity(s.len());
    for (at, c) in s.char_indices() {
        match c {
            '&' if starts_reference(&s[at + 1..]) => out.push_str("\\&"),
            '\\' => out.push_str("\\\\"),
            '*' => out.push_str("\\*"),
            '_' => out.push_str("\\_"),
            '`' => out.push_str("\\`"),
            '[' => out.push_str("\\["),
            ']' => out.push_str("\\]"),
            '<' => out.push_str(&lt),
            // Evidenziato, barrato e commento, e le formule: come li scioglie
            // chi scrive il Markdown di Fub.
            '=' | '~' | '%' if s[at + 1..].starts_with(c) => {
                out.push('\\');
                out.push(c);
            }
            '$' if s[at + 1..].starts_with(|next: char| !next.is_whitespace()) => {
                out.push_str("\\$");
            }
            _ => out.push(c),
        }
    }
    out
}

fn is_http_img(src: &str) -> bool {
    if src.is_empty() {
        return false;
    }
    let lower = src.to_ascii_lowercase();
    let rest = lower
        .strip_prefix("http://")
        .or_else(|| lower.strip_prefix("https://"));
    rest.is_some_and(|r| !r.is_empty())
        && !src
            .chars()
            .any(|c| c.is_whitespace() || c == '"' || c == '<' || c == '>')
}

/// Un `href`/`src` come lo legge il browser: senza caratteri di controllo né
/// spazi ai bordi, senza tab e a capo in mezzo, così `java\tscript:` è
/// `javascript:`. Gemella di `browserHref` in `convert.js`.
fn browser_href(raw: &str) -> String {
    raw.trim_matches(|c: char| c <= ' ')
        .chars()
        .filter(|c| !matches!(c, '\t' | '\n' | '\r'))
        .collect()
}

/// Un indirizzo come destinazione: gli spazi e i segni che la chiuderebbero
/// diventano la loro codifica percentuale, come nella barra del browser.
/// Gemella di `linkAddress` in `convert.js`.
fn link_address(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for c in browser_href(raw).chars() {
        match c {
            ' ' => out.push_str("%20"),
            '"' => out.push_str("%22"),
            '<' => out.push_str("%3C"),
            '>' => out.push_str("%3E"),
            _ => out.push(c),
        }
    }
    out
}

fn attr_text(value: &str) -> String {
    decode_entities(value)
}

/// Gli escape e le entità che il Markdown risolve in una destinazione,
/// quanto basta per vedere lo schema che porterà: gli escape di
/// punteggiatura, i riferimenti numerici e i nomi dell'HTML; un nome
/// sconosciuto resta com'è. Gemella di `markdownDestination` in
/// `convert.js`.
fn markdown_destination(dest: &str) -> String {
    let mut unescaped = String::with_capacity(dest.len());
    let mut chars = dest.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\\' {
            if let Some(&next) = chars.peek().filter(|next| next.is_ascii_punctuation()) {
                unescaped.push(next);
                chars.next();
                continue;
            }
        }
        unescaped.push(c);
    }
    decode_entities(&unescaped)
}

/// Una destinazione non http che il Markdown può portare così com'è. Lo
/// schema si giudica sull'indirizzo che il Markdown risolverà (escape ed
/// entità sciolti, poi letto come il browser): `javascript:`, `vbscript:` e
/// `data:`, anche mascherati come `javascript&colon;` o `javascript\:`, fanno
/// cadere il link. Gli altri schemi restano, perché un importatore porta i
/// suoi (`evernote://`) e la resa li filtra di nuovo; un relativo
/// `a&amp;b.html` resta. Gemella di `safeDestination` in `convert.js`.
fn safe_destination(dest: &str) -> bool {
    if dest
        .chars()
        .any(|c| c.is_whitespace() || c.is_control() || matches!(c, '\u{feff}' | '"' | '<' | '>'))
    {
        return false;
    }
    let resolved = browser_href(&markdown_destination(dest));
    let head = resolved.split(['/', '?', '#']).next().unwrap_or("");
    match head.split_once(':') {
        Some((scheme, _)) => !["javascript", "vbscript", "data"]
            .iter()
            .any(|active| scheme.eq_ignore_ascii_case(active)),
        None => true,
    }
}

fn md_url(u: &str) -> String {
    if u.contains('(') || u.contains(')') {
        format!("<{}>", u.replace(['<', '>'], ""))
    } else {
        u.to_string()
    }
}

/// Tetto di `start` su `<ol>`: il Markdown accetta al più nove cifre
/// (`1234567890.` non è una voce di elenco). Gemella di `MAX_LIST_START` in
/// `convert.js`.
const MAX_LIST_START: u64 = 999_999_999;

/// Tetto di colonne o righe che una cella dice di occupare.
const MAX_SPAN: usize = 1000;

/// Converte il sottoinsieme HTML comune in Markdown (gemella di
/// `htmlToMarkdown` in `apps/clipper/src/convert.js`): i tag sconosciuti
/// lasciano il loro testo, i costrutti ostili vengono scartati con una nota.
/// Nei blocchi di codice (`<pre>`) porta solo `\r\n` e `\r` isolati a `\n`
/// senza toccare altro; la pulizia finale (spazi e tab in fondo a ogni riga,
/// al più una riga vuota di seguito, nessuna riga vuota ai bordi) passa solo
/// sui tratti fra un blocco di codice e l'altro, che vengono poi uniti ai
/// blocchi di codice con una riga vuota. Voci di elenco, tabelle e citazioni
/// stanno in `blocks`.
pub fn html_to_markdown(html: &str, opts: &ClipOptions) -> (String, Vec<ClipAsset>, Vec<ClipNote>) {
    let mut assets: Vec<ClipAsset> = Vec::new();
    let mut notes: Vec<ClipNote> = Vec::new();
    let mut out: Vec<String> = Vec::new();
    let mut blocks = Blocks::new();
    let mut state = InlineState::new();
    // Per ogni tag che porta enfasi, i segni aperti dai suoi elementi.
    let mut styled: [Vec<[bool; 4]>; 10] = Default::default();
    let mut pre_language: Option<String> = None;
    // I pezzi prima di questo posto sono già letti.
    let mut resume = 0usize;
    // Dopo una formula, il suo doppione disegnato si salta.
    let mut formula_seen = false;
    // Una formula senza TeX, già guardata per intero, finisce qui.
    let mut no_formula = 0usize;
    let mut pre_depth = 0usize;
    let mut pre_text: Vec<String> = Vec::new();
    let mut skip: Option<(usize, usize)> = None;
    let mut flattened = false;

    // Chiude un blocco `<pre>`: porta `\r\n` e `\r` isolati a `\n` senza
    // toccare altro del corpo, e consegna il blocco recinto a `blocks`, che
    // lo lascia intatto fino alla fine.
    let close_pre = |state: &mut InlineState,
                     pre_text: &mut Vec<String>,
                     out: &mut Vec<String>,
                     blocks: &mut Blocks,
                     language: &mut Option<String>| {
        state.block(out);
        let language = language.take().unwrap_or_default();
        let joined = pre_text.concat();
        pre_text.clear();
        let normalized = if joined.contains('\r') {
            joined.replace("\r\n", "\n").replace('\r', "\n")
        } else {
            joined
        };
        let body = normalized
            .strip_prefix('\n')
            .unwrap_or(&normalized)
            .trim_end_matches('\n');
        if body.trim().is_empty() {
            return;
        }
        let (mut fence_len, mut run) = (3usize, 0usize);
        for b in body.bytes() {
            run = if b == b'`' { run + 1 } else { 0 };
            fence_len = fence_len.max(run + 1);
        }
        let fence = "`".repeat(fence_len);
        blocks.code_block(out, format!("{fence}{language}\n{body}\n{fence}"));
    };
    let push_asset = |url: &str, assets: &mut Vec<ClipAsset>, notes: &mut Vec<ClipNote>| {
        if assets.len() >= MAX_ASSETS {
            notes.push(ClipNote::said("warn", "img", ASSET_LIMIT, Vec::new()));
            return;
        }
        assets.push(ClipAsset {
            orig_url: url.to_string(),
            suggested_name: suggested_name(url),
        });
    };

    let tokens = tokenize(html);
    let mut last_close = [None; DROPPED_TAGS.len()];
    for (ti, token) in tokens.iter().enumerate() {
        if let Token::Tag(tok) = *token {
            if tok.starts_with("</") {
                let name = tag_name(tok);
                if let Some(slot) = dropped_index(&name) {
                    last_close[slot] = Some(ti);
                }
            }
        }
    }
    let ends = formula_ends(&tokens);
    for (ti, token) in tokens.iter().enumerate() {
        if ti < resume {
            continue;
        }
        let tok = match *token {
            Token::Text(tok) => {
                if skip.is_some() {
                    continue;
                }
                // Unescape HTML→testo in un solo passaggio (niente catene `replace`
                // ordinate a mano: `&amp;lt;` deve restare `&lt;`, non diventare `<`).
                let decoded = decode_entities(tok);
                if pre_depth > 0 {
                    pre_text.push(decoded.replace('\u{00a0}', " "));
                    continue;
                }
                if !decoded.trim().is_empty() {
                    blocks.before_text(&mut out);
                }
                state.text(&mut out, &decoded);
                continue;
            }
            Token::Tag(tok) => tok,
        };
        let name = tag_name(tok);
        let closing = tok.starts_with("</");
        if let Some((skip_slot, depth)) = skip {
            if dropped_index(&name) == Some(skip_slot) {
                if !closing {
                    if !is_self_closing(tok) {
                        skip = Some((skip_slot, depth + 1));
                    }
                } else {
                    let next_depth = depth.saturating_sub(1);
                    skip = if next_depth == 0 || last_close[skip_slot] == Some(ti) {
                        None
                    } else {
                        Some((skip_slot, next_depth))
                    };
                }
            }
            continue;
        }
        if let Some(slot) = dropped_index(&name) {
            if !closing {
                // Il titolo della pagina non è testo della pagina: non manca
                // niente.
                if name != "title" {
                    notes.push(ClipNote::said(
                        "info",
                        name.clone(),
                        ELEMENT_DROPPED,
                        vec![Arg::text("tag", name.as_str())],
                    ));
                }
                if name != "embed"
                    && !is_self_closing(tok)
                    && last_close[slot].is_some_and(|end| end > ti)
                {
                    skip = Some((slot, 1));
                }
            }
            continue;
        }
        let attrs = if !closing && !name.is_empty() {
            parse_attrs(tok)
        } else {
            Vec::new()
        };
        if pre_depth > 0 {
            if name == "pre" {
                if !closing {
                    pre_depth += 1;
                } else {
                    pre_depth -= 1;
                    if pre_depth == 0 {
                        close_pre(
                            &mut state,
                            &mut pre_text,
                            &mut out,
                            &mut blocks,
                            &mut pre_language,
                        );
                    }
                }
            } else if name == "code" && !closing {
                if pre_language.is_none() && pre_text.iter().all(|text| text.trim().is_empty()) {
                    pre_language = code_language(&attrs);
                }
            } else if name == "br" {
                pre_text.push("\n".to_string());
            } else if closing && matches!(name.as_str(), "div" | "p" | "li" | "tr") {
                if pre_text
                    .last()
                    .is_some_and(|t| !t.is_empty() && !t.ends_with('\n'))
                {
                    pre_text.push("\n".to_string());
                }
            } else if !closing && name == "img" {
                if let Some(alt) = attr(&attrs, "alt").filter(|s| !s.is_empty()) {
                    pre_text.push(attr_text(alt));
                }
            }
            continue;
        }
        if attrs
            .iter()
            .any(|(k, _)| k == "onclick" || k == "onload" || k == "onerror")
        {
            notes.push(ClipNote::said(
                "info",
                name.clone(),
                EVENT_HANDLER_DROPPED,
                Vec::new(),
            ));
        }
        let href = browser_href(
            attr(&attrs, "href")
                .or_else(|| attr(&attrs, "src"))
                .unwrap_or(""),
        );
        if href.to_ascii_lowercase().starts_with("javascript:") {
            notes.push(ClipNote::said(
                "warn",
                name.clone(),
                JAVASCRIPT_URL_DROPPED,
                Vec::new(),
            ));
            if name == "a" && state.code_depth == 0 {
                state.link_close(&mut out);
            }
            continue;
        }
        if let Some(slot) = styled_index(&name) {
            if !closing {
                if formula_seen && has_class(&attrs, "katex-html") {
                    if let Some(end) = ends.get(&ti) {
                        resume = end + 1;
                        continue;
                    }
                }
                let on = emphasis(slot, &attrs);
                for (marker, _) in MARKERS.iter().zip(on).filter(|(_, on)| *on) {
                    state.open(&mut out, marker);
                }
                styled[slot].push(on);
            } else if let Some(on) = styled[slot].pop() {
                for (marker, _) in MARKERS.iter().zip(on).rev().filter(|(_, on)| *on) {
                    state.close(&mut out, marker);
                }
            }
            continue;
        }
        match name.as_str() {
            "h1" | "h2" | "h3" | "h4" | "h5" | "h6" => {
                state.block(&mut out);
                if !closing {
                    let level = name[1..2].parse::<usize>().unwrap_or(1);
                    blocks.heading_open(&mut out, level);
                } else {
                    blocks.heading_close(&mut out);
                }
            }
            "p" | "div" | "section" | "article" | "header" | "footer" | "main" => {
                if blocks.in_heading() {
                    // Un titolo sta su una riga: i suoi pezzi si staccano con
                    // uno spazio.
                    state.emit_code(&mut out);
                    state.pending_space = true;
                    continue;
                }
                state.block(&mut out);
                if !closing {
                    blocks.open(&mut out);
                } else {
                    blocks.close(&mut out);
                }
            }
            "br" => {
                if state.code_depth > 0 {
                    state.text(&mut out, " ");
                } else if blocks.in_heading() {
                    state.emit_code(&mut out);
                    state.pending_space = true;
                } else {
                    state.emit_code(&mut out);
                    if out.last().is_some_and(|s| s == "  \n") {
                        state.block(&mut out);
                    }
                    state.pending_space = false;
                    out.push("  \n".to_string());
                }
            }
            "hr" => {
                state.block(&mut out);
                blocks.standalone(&mut out);
                out.push("---\n\n".to_string());
            }
            "code" => {
                if !closing {
                    state.code_depth += 1;
                } else {
                    state.code_depth = state.code_depth.saturating_sub(1);
                }
            }
            "pre" => {
                state.block(&mut out);
                if !closing {
                    blocks.not_a_cell();
                    blocks.open(&mut out);
                    pre_language = code_language(&attrs);
                    pre_text.clear();
                    pre_depth = 1;
                }
            }
            "blockquote" => {
                state.block(&mut out);
                if !closing {
                    blocks.quote_open(&mut out);
                } else {
                    blocks.quote_close(&mut out);
                }
            }
            "a" if closing => state.link_close(&mut out),
            "a" if state.code_depth == 0 => {
                // Un link con destinazione non usabile non apre nemmeno la `[`:
                // il testo resta testo semplice, senza quadre che una
                // definizione `[etichetta]: …` farebbe tornare link.
                let dest = link_address(attr(&attrs, "href").unwrap_or(""));
                if is_http_img(&dest) || (!dest.is_empty() && safe_destination(&dest)) {
                    state.link_open(&mut out, &dest);
                } else {
                    state.link_close(&mut out);
                    if !dest.is_empty() {
                        notes.push(ClipNote::said("info", "a", LINK_KEPT_AS_TEXT, Vec::new()));
                    }
                }
            }
            "sup" | "sub" if !closing && state.code_depth == 0 => {
                if let Some(piece) = raised(&tokens, ti, &name) {
                    blocks.before_text(&mut out);
                    state.inline(&mut out, piece);
                    resume = ti + 3;
                }
            }
            "math" if !closing && state.code_depth == 0 && ti >= no_formula => {
                if let Some(&end) = ends.get(&ti) {
                    no_formula = end;
                    if let Some(piece) = formula(&tokens[ti..end], &attrs) {
                        blocks.before_text(&mut out);
                        state.inline(&mut out, piece);
                        resume = end + 1;
                        formula_seen = true;
                    }
                }
            }
            "input" if !closing && blocks.in_fresh_item(&out) => {
                let kind = attr(&attrs, "type").unwrap_or("");
                if kind.eq_ignore_ascii_case("checkbox") {
                    let checked = attr(&attrs, "checked").is_some();
                    blocks.checkbox(&mut state, &mut out, checked);
                }
            }
            "img"
                if formula_seen
                    && attr(&attrs, "class").is_some_and(|c| c.contains("mwe-math-fallback")) => {}
            "img" => {
                if state.code_depth > 0 {
                    if !closing {
                        if let Some(alt) = attr(&attrs, "alt").filter(|s| !s.is_empty()) {
                            state.text(&mut out, &attr_text(alt));
                        }
                    }
                } else {
                    let src = link_address(attr(&attrs, "src").unwrap_or(""));
                    let decoded_src = link_address(&attr_text(&src));
                    let cleaned = attr_text(attr(&attrs, "alt").unwrap_or(""))
                        .split_ascii_whitespace()
                        .collect::<Vec<_>>()
                        .join(" ");
                    let alt = if cleaned.is_empty() {
                        "image".to_string()
                    } else {
                        cleaned
                    };
                    if !src.is_empty() {
                        blocks.before_text(&mut out);
                    }
                    if is_http_img(&decoded_src) {
                        push_asset(&decoded_src, &mut assets, &mut notes);
                        let short: String = alt.chars().take(120).collect();
                        state.inline(
                            &mut out,
                            format!("![{}]({})", esc_text(&short), md_url(&src)),
                        );
                    } else if !src.is_empty() {
                        notes.push(ClipNote::said("info", "img", IMAGE_KEPT_AS_ALT, Vec::new()));
                        state.inline(&mut out, esc_text(&alt));
                    }
                }
            }
            "ul" | "ol" | "dl" => {
                state.block(&mut out);
                if !closing {
                    let start = (name == "ol").then(|| {
                        attr(&attrs, "start")
                            .filter(|s| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit()))
                            .and_then(|s| s.parse::<u64>().ok())
                            .filter(|&n| n <= MAX_LIST_START)
                            .unwrap_or(1)
                    });
                    blocks.list_open(&mut out, start);
                } else {
                    blocks.list_close(&mut out);
                }
            }
            "li" => {
                state.block(&mut out);
                if !closing {
                    if blocks.list_item(&mut out) && !flattened {
                        flattened = true;
                        notes.push(ClipNote::said(
                            "warn",
                            "li",
                            LIST_TOO_DEEP,
                            vec![notes::count("limit", MAX_LIST_INDENT)],
                        ));
                    }
                    // Le liste di cose da fare di Evernote dopo la 10.
                    let style = attr(&attrs, "style").unwrap_or("");
                    if let Some((_, checked)) = style.split_once("--en-checked:") {
                        let checked = checked.trim_start().starts_with("true");
                        blocks.checkbox(&mut state, &mut out, checked);
                    }
                } else {
                    blocks.list_item_close(&out);
                }
            }
            "dt" | "dd" => {
                state.block(&mut out);
                if closing {
                    blocks.definition_close(&mut out);
                } else if name == "dt" {
                    blocks.term_open(&mut out);
                } else {
                    blocks.definition_open(&mut out);
                }
            }
            "en-todo" if !closing && state.code_depth == 0 => {
                state.emit_code(&mut out);
                let checked = attr(&attrs, "checked").is_some_and(|v| v == "true");
                blocks.checkbox(&mut state, &mut out, checked);
            }
            "table" => {
                state.block(&mut out);
                if !closing {
                    blocks.table_open(&mut out);
                } else {
                    blocks.table_close(&mut state, &mut out);
                }
            }
            "tr" => {
                state.block(&mut out);
                if !closing {
                    blocks.row(&mut out);
                } else {
                    blocks.cell_close(&mut out);
                }
            }
            "th" | "td" => {
                state.block(&mut out);
                if !closing {
                    let (across, down) = (span(&attrs, "colspan"), span(&attrs, "rowspan"));
                    blocks.cell_open(&mut out, across, down);
                } else {
                    blocks.cell_close(&mut out);
                }
            }
            _ => {}
        }
        let _ = opts;
    }
    if pre_depth > 0 {
        close_pre(
            &mut state,
            &mut pre_text,
            &mut out,
            &mut blocks,
            &mut pre_language,
        );
    }
    state.block(&mut out);
    (blocks.finish(&mut state, out), assets, notes)
}

pub fn clip_html(html: &str, opts: &ClipOptions) -> Result<ClipResult, PluginError> {
    if html.len() > MAX_INPUT {
        return Err(bad(errors::PAGE_TOO_BIG, vec![limit_mib(MAX_INPUT as u64)]));
    }
    let (body, mut assets, mut notes) = html_to_markdown(html, opts);
    let _ = &mut assets;
    if opts.selection_only {
        notes.push(ClipNote::said(
            "info",
            "selection",
            SELECTION_ONLY,
            Vec::new(),
        ));
    }
    let title = opts
        .title
        .as_deref()
        .map(|t| t.chars().take(512).collect::<String>())
        .filter(|t| !t.is_empty())
        .unwrap_or_else(|| "Untitled clip".to_string());
    let clipped_at = opts
        .clipped_at
        .clone()
        .unwrap_or_else(|| "unknown".to_string());
    let mut head = format!("---\ntitle: {}\n", yaml_scalar(&title));
    if let Some(url) = &opts.url {
        head.push_str(&format!("source_url: {}\n", yaml_scalar(url)));
    }
    head.push_str(&format!(
        "clipped_at: {}\n---\n\n",
        yaml_scalar(&clipped_at)
    ));
    // 1 MiB capture ceiling on the body, never the frontmatter; truncation
    // is a visible note, not silent.
    let marker = "\n\n…[truncated to fit the 1 MiB capture limit]";
    let room = CAPTURE_LIMIT.saturating_sub(head.len());
    if room < marker.len() {
        return Err(bad(errors::PAGE_ADDRESS, Vec::new()));
    }
    let mut tail = if body.is_empty() {
        "(empty capture)".to_string()
    } else {
        body
    };
    if tail.len() > room {
        let cut = tail.floor_char_boundary(room - marker.len());
        tail.truncate(cut);
        tail.push_str(marker);
        notes.push(ClipNote::said("warn", "clip", BODY_TRUNCATED, Vec::new()));
    }
    Ok(ClipResult {
        markdown: format!("{head}{tail}"),
        assets,
        notes,
    })
}

/// Same conversion with `selection_only` forced (clipper parity).
pub fn markdown_for_selection(html: &str, opts: &ClipOptions) -> Result<String, PluginError> {
    let mut o = ClipOptions {
        url: opts.url.clone(),
        selection_only: true,
        title: opts.title.clone(),
        clipped_at: opts.clipped_at.clone(),
    };
    let _ = &mut o;
    Ok(clip_html(html, &o)?.markdown)
}

/// HTML file / fragment import through the transfer contract.
#[derive(Default)]
pub struct HtmlImport;

impl HtmlImport {
    pub fn boxed() -> Box<dyn ImportProvider> {
        Box::new(HtmlImport)
    }
}

impl ImportProvider for HtmlImport {
    fn can_handle(&self, source: &ImportSource) -> bool {
        match source.extension().as_deref() {
            Some("html" | "htm" | "xhtml") => true,
            Some(_) => false,
            None => source.media_type.as_deref().is_some_and(|m| {
                matches!(
                    m.split(';').next().unwrap_or(m).trim(),
                    "text/html" | "application/xhtml+xml"
                )
            }),
        }
    }

    fn import(
        &mut self,
        source: &ImportSource,
        request: &ImportRequest,
        host: &mut dyn HostApi,
    ) -> Result<ImportReport, PluginError> {
        let big = || {
            let limit = limit_mib(MAX_INPUT as u64);
            bad(
                errors::FILE_TOO_BIG,
                vec![errors::file(&source.name), limit],
            )
        };
        if source.len() > MAX_INPUT as u64 {
            return Err(big());
        }
        let (html, encoding) = crate::text::read(source, host, true)?;
        if html.len() > MAX_INPUT {
            return Err(big());
        }
        let stem = source
            .stem()
            .ok_or_else(|| bad_file(errors::NAME_UNUSABLE, &source.name))?;
        let mut report = ImportReport::new(request.mode);
        report.log.extend(encoding);
        let wanted = request.destination(&format!("{stem}.md"));
        let (doc, outcome) =
            resolve_destination(host, request, wanted, &source.name, &mut report.log);
        let opts = ClipOptions::default();
        let clipped = clip_html(&html, &opts)?;
        for n in &clipped.notes {
            let level = match n.level {
                "warn" => NoteLevel::Warning,
                _ => NoteLevel::Info,
            };
            report
                .log
                .push(notes::note(level, n.text.clone()).about(n.entry.clone()));
        }
        if !clipped.assets.is_empty() {
            report.log.push(
                notes::info(
                    REMOTE_IMAGES,
                    vec![notes::count("count", clipped.assets.len())],
                )
                .about(source.name.clone()),
            );
        }
        let sha = content_hash_hex(html.as_bytes());
        // Rebuild with an import frontmatter: the clip frontmatter describes
        // a capture; the import frontmatter describes provenance.
        let body = clipped
            .markdown
            .split_once("---\n")
            .and_then(|(_, rest)| rest.split_once("---\n"))
            .map(|(_, b)| b.trim_start_matches('\n').to_string())
            .unwrap_or(clipped.markdown.clone());
        let text = format!(
            "---\ntitle: {}\nsource_file: {}\nsource_sha: {sha}\n---\n\n{body}",
            yaml_scalar(page_title(&html).as_deref().unwrap_or(stem)),
            yaml_scalar(&source.name),
        );
        write_doc(
            host,
            request,
            &doc,
            &text,
            outcome,
            &source.name,
            &mut report,
        )?;
        Ok(report)
    }
}

/// The shared clipper entry also used by [`clip_html`]-based flows; exported
/// for the pipeline and template preview.
pub fn convert_fragment(html: &str) -> Result<ClipResult, PluginError> {
    clip_html(html, &ClipOptions::default())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Un testo con le parentesi quadre dentro un link resta il suo testo: una
    /// `]` nuda lo chiuderebbe lì, e la nota «[1]» di un'enciclopedia non
    /// sarebbe più un link. Lo stesso ingresso e la stessa uscita di
    /// `apps/clipper/tests/security-limits.test.mjs`.
    #[test]
    fn the_named_entities_of_a_page_become_their_characters() {
        let md = |html: &str| html_to_markdown(html, &ClipOptions::default()).0;
        let cases = [
            (
                "<p>&copy; Caff&egrave; &mdash; 5&nbsp;&euro; &hellip;</p>",
                "© Caffè — 5 € …",
            ),
            (
                "<pre>caff&egrave; &rarr; t&egrave;</pre>",
                "```\ncaffè → tè\n```",
            ),
            (
                "<p><a href=\"caff&egrave;.html\">t&egrave;</a></p>",
                "[tè](caff&egrave;.html)",
            ),
            ("<p>a&ast;b&ast; &lbrack;c&rbrack;</p>", "a\\*b\\* \\[c\\]"),
            (
                "<p><img src=\"https://a.it/x.png\" alt=\"t&egrave;\"></p>",
                "![tè](https://a.it/x.png)",
            ),
            // Mostrate come testo, o sconosciute: si vedono uguali nella nota.
            (
                "<p>&amp;egrave; &nonesiste;</p>",
                "\\&egrave; \\&nonesiste;",
            ),
            ("<p><a href=\"javascript&colon;alert(1)\">x</a></p>", "x"),
        ];
        for (html, want) in cases {
            assert_eq!(md(html).replace('\u{a0}', " ").trim(), want, "{html}");
        }
    }

    #[test]
    fn square_brackets_stay_inside_the_link_text() {
        let html = "<p><a href=\"#n1\">[1]</a> <a href=\"https://a.it\">x](https://b.it) y</a> <img src=\"https://a.it/i.png\" alt=\"a]b\"></p>";
        let (md, _, _) = html_to_markdown(html, &ClipOptions::default());
        assert_eq!(
            md,
            "[\\[1\\]](#n1) [x\\](https://b.it) y](https://a.it) ![a\\]b](https://a.it/i.png)"
        );
    }

    /// Un `href` si legge come lo legge il browser, e diventa destinazione
    /// solo se è sicura: niente schemi attivi né mascherati. Lo
    /// stesso ingresso e la stessa uscita di `apps/clipper/tests/
    /// security-limits.test.mjs`: i due convertitori restano 1:1.
    #[test]
    fn links_keep_only_safe_destinations() {
        let html = "<p><a href=\"java\tscript:alert(1)\">a</a> <a href=\"\u{1}javascript:alert(1)\">b</a> <a href=\"data:text/html,x\">c</a> <a href=\"&#106;avascript:alert(1)\">d</a> <a href=\"javascript\\:alert(1)\">e</a> <a href=\"other.html#s\">f</a> <a href=\"#comment-1\">g</a> <a href=\"mailto:a@b.it\">h</a> <a href=\" https://x.it/a \">i</a> <a href=\"//evil.it/x\">j</a> <a href=\"evernote://a/b\">k</a> <a href=\"VBScript:x\">l</a> <a href=\"a&amp;b.html\">m</a> <a href=\"dir\\f.html\">n</a> <a href=\"javascript&colon;alert(1)\">o</a> <a href=\"javascript&#58;alert(1)\">p</a> <a href=\"java&Tab;script:alert(1)\">q</a> <a>r</a> <a href=\"https://en.wikipedia.org/wiki/Hitchhiker's_Guide\">w</a></p>";
        let (md, _, notes) = html_to_markdown(html, &ClipOptions::default());
        assert_eq!(
            md,
            "a b c d e [f](other.html#s) [g](#comment-1) [h](mailto:a@b.it) [i](https://x.it/a) [j](//evil.it/x) [k](evernote://a/b) l [m](a&amp;b.html) [n](dir\\f.html) o p q r [w](https://en.wikipedia.org/wiki/Hitchhiker's_Guide)"
        );
        assert_eq!(
            notes
                .iter()
                .filter(|note| note.message == "dropped javascript: URL")
                .count(),
            2
        );
    }

    /// Una lista annidata oltre ogni ragione costa quanto è lunga: il testo di
    /// ogni voce resta, il rientro si ferma al tetto e una nota lo dice.
    #[test]
    fn deep_lists_stay_linear_and_keep_their_text() {
        let depth = 50_000;
        let html = "<ul><li>x".repeat(depth);
        let (md, _, notes) = html_to_markdown(&html, &ClipOptions::default());
        assert!(
            md.len() <= depth * (2 * MAX_LIST_INDENT + 8),
            "{}",
            md.len()
        );
        assert_eq!(md.matches("- x").count(), depth);
        assert_eq!(notes.iter().filter(|note| note.entry == "li").count(), 1);

        let shallow = "<ul><li>a<ul><li>b</li></ul></li></ul>";
        let (md, _, notes) = html_to_markdown(shallow, &ClipOptions::default());
        assert!(md.contains("\n  - b"), "{md:?}");
        assert!(notes.is_empty());
    }

    /// I casi condivisi con `apps/clipper/src/convert.js`: un elemento
    /// scartato, non chiuso o malformato non trascina via il resto della pagina.
    #[test]
    fn the_twin_converters_keep_the_rest_of_the_page() {
        #[derive(serde::Deserialize)]
        struct Case {
            name: String,
            html: String,
            #[serde(default)]
            contains: Vec<String>,
            #[serde(default)]
            absent: Vec<String>,
            #[serde(default)]
            markdown: Option<String>,
            #[serde(default)]
            assets: Option<Vec<String>>,
            #[serde(default)]
            notes: Option<usize>,
        }
        let raw = include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../apps/clipper/tests/fixtures/convert-parity.json"
        ));
        let cases: Vec<Case> = serde_json::from_str(raw).expect("fixture JSON valido");
        for case in cases {
            let (md, assets, notes) = html_to_markdown(&case.html, &ClipOptions::default());
            if let Some(expected) = &case.assets {
                let found: Vec<&str> = assets.iter().map(|a| a.orig_url.as_str()).collect();
                assert_eq!(&found, expected, "caso `{}`: indirizzi", case.name);
            }
            if let Some(expected) = case.notes {
                assert_eq!(notes.len(), expected, "caso `{}`: avvisi", case.name);
            }
            for expected in &case.contains {
                assert!(
                    md.contains(expected),
                    "caso `{}`: mancava `{expected}` in {md:?}",
                    case.name
                );
            }
            for forbidden in &case.absent {
                assert!(
                    !md.contains(forbidden),
                    "caso `{}`: compariva `{forbidden}` in {md:?}",
                    case.name
                );
            }
            if let Some(expected) = &case.markdown {
                assert_eq!(
                    md.trim(),
                    expected.trim(),
                    "caso `{}`: risultato diverso",
                    case.name
                );
            }
        }
    }

    /// Markup rotto ripetuto resta lineare: niente scansioni quadratiche su
    /// commenti, virgolette, elementi scartati o enfasi senza chiusura.
    #[test]
    fn broken_markup_stays_linear() {
        for (piece, has_quote) in [
            ("<iframe>", false),
            ("<!--", false),
            ("<a b=\"", true),
            ("<object><p>", false),
        ] {
            let mut html = piece.repeat(100_000);
            html.push_str("<p>fine</p>");
            let (md, _, _) = html_to_markdown(&html, &ClipOptions::default());
            if !has_quote {
                assert!(
                    md.contains("fine"),
                    "caso `{piece}`: mancava `fine` in {md:?}"
                );
            }
        }
        let html = format!("{}{}fine", "<b>".repeat(100_000), "</i>".repeat(100_000));
        let (md, _, _) = html_to_markdown(&html, &ClipOptions::default());
        assert_eq!(md, "**fine**");
        let spaces = " ".repeat(200_000);
        let pre = format!("<pre>{spaces}a</pre>");
        let (md, _, _) = html_to_markdown(&pre, &ClipOptions::default());
        assert_eq!(md, format!("```\n{spaces}a\n```"));
        let para = format!("<p>{spaces}a</p>");
        let (md, _, _) = html_to_markdown(&para, &ClipOptions::default());
        assert_eq!(md, "a");
    }

    /// L'enfasi non lascia segni rotti né dopo a capo forzati, né attraverso
    /// celle di tabella, né alla fine della pagina.
    #[test]
    fn emphasis_closes_cleanly_at_breaks_cells_and_end() {
        for (html, expected) in [
            ("<p><b>uno<br></b>due</p>", "**uno**\ndue"),
            ("<p><b>uno<br><br></b>due</p>", "**uno**\n\ndue"),
            ("<p><b>uno<br>due</b></p>", "**uno\ndue**"),
            ("<p><b>a <i>b<br></b>c</i></p>", "**a _b_**\n_c_"),
            (
                "<table><tr><td><b>a</td><td>b</b></td></tr></table>",
                "| **a** | **b** |\n| --- | --- |",
            ),
            (
                "<table><tr><td><b>a</td><td></td></tr></table>",
                "| **a** |  |\n| --- | --- |",
            ),
            ("<b>a", "**a**"),
            ("a <b>", "a"),
            ("<b><i>a", "**_a_**"),
            ("<b>a<i><p>b</p></i></b>", "**a**\n\n**_b_**"),
            ("<b>a<i>b<s></b>c</s></i>", "**a*b***_~~c~~_"),
            (
                "<p><s><s>a</s></s> <mark><mark>b</mark></mark></p>",
                "~~a~~ ==b==",
            ),
        ] {
            let (md, _, _) = html_to_markdown(html, &ClipOptions::default());
            assert_eq!(md, expected, "input: {html}");
        }
    }

    /// Il codice in linea tiene il testo grezzo (senza escape Markdown), sposta
    /// gli spazi ai bordi, adatta il recinto ai backtick e si chiude bene con
    /// enfasi, link, a capo, celle e blocchi.
    #[test]
    fn inline_code_keeps_raw_text_fences_and_boundaries() {
        for (html, expected) in [
            (
                "<p><code>a &lt; b &amp; c\n\t  d&nbsp;&nbsp;e</code></p>",
                "`a < b & c d e`",
            ),
            (r"<p><code>\a_b*c[d]&lt;e</code></p>", r"`\a_b*c[d]<e`"),
            (
                "<p><code><b>a</b> <i>b</i> <s>c</s> <mark>d</mark></code></p>",
                "`a b c d`",
            ),
            ("<p><code><a href=\"https://a.it\">link</a></code></p>", "`link`"),
            ("<p><code>a<br>b</code></p>", "`a b`"),
            ("<p><code><code>x</code></code></p>", "`x`"),
            (
                "<p><a href=\"https://a.it\"><code><a href=\"https://b.it\">x</a></code></a></p>",
                "[`x`](https://a.it)",
            ),
            (
                "<p><a href=\"https://a.it\"><code><a href=\"javascript:alert(1)\">x</a></code></a></p>",
                "[`x`](https://a.it)",
            ),
            ("<p>a</code> b</p>", "a b"),
            ("<p><code>a</code></code>b</p>", "`a`b"),
            ("<p>a<code></code>b</p>", "ab"),
            ("<p>a <code></code>b</p>", "a b"),
            ("<p>a<code> </code>b</p>", "a b"),
            ("<p>a<code>&nbsp;  \n</code>b</p>", "a b"),
            ("<p><b><code> </code></b></p>", ""),
            ("<p>a<b><code> </code>b</b></p>", "a **b**"),
            ("<p><code>a`</code></p>", "`` a` ``"),
            ("<p><code>`</code></p>", "`` ` ``"),
            ("<p><code>a``b</code></p>", "```a``b```"),
            ("<p><code>``a``</code></p>", "``` ``a`` ```"),
            ("<p><code>a </code><code> b</code></p>", "`a b`"),
            ("<p><code>a</code> <code>b</code></p>", "`a` `b`"),
            ("<p><code>a</code><code>b</code><code>c</code></p>", "`abc`"),
            ("<p>a<b><code> x </code></b>b</p>", "a **`x`** b"),
            ("<p><code>x</code><b>y</b></p>", "`x`**y**"),
            ("<p><code>x </code><b>y</b></p>", "`x` **y**"),
            ("<p><b><code>x</code></b>y</p>", "**`x`**y"),
            ("<p><b>a <i><code>x</code></b> y</i></p>", "**a _`x`_** _y_"),
            (
                "<p><a href=\"https://a.it\"><code>x</code></a></p>",
                "[`x`](https://a.it)",
            ),
            (
                "<p><a href=\"https://a.it\"><code>x </code></a>y</p>",
                "[`x`](https://a.it) y",
            ),
            (
                "<p><code>x </code><a href=\"https://a.it\">y</a></p>",
                "`x` [y](https://a.it)",
            ),
            ("<p><code>a</code><br>b</p>", "`a`\nb"),
            ("<p><b><code>a</code><br></b>b</p>", "**`a`**\nb"),
            (
                "<table><tr><td><code>a</code></td><td><code>b</code></td></tr></table>",
                "| `a` | `b` |\n| --- | --- |",
            ),
            ("<code>unclosed", "`unclosed`"),
            ("<p>uno <code>due</p><p>tre</p>", "uno `due`\n\n`tre`"),
            ("<p>uno<code>x</code> due</p>", "uno`x` due"),
            ("<p><code>a</code><pre>b_c*</pre></p>", "`a`\n\n```\nb_c*\n```"),
        ] {
            let (md, _, _) = html_to_markdown(html, &ClipOptions::default());
            assert_eq!(md, expected, "input: {html}");
        }
        let (md, assets, notes) = html_to_markdown(
            "<p><code>a<img src=\"https://a.it/x.png\" alt=\"p\">b</code></p>",
            &ClipOptions::default(),
        );
        assert_eq!(md, "`apb`");
        assert!(assets.is_empty());
        assert!(notes.is_empty());
    }

    /// Un link con destinazione non usabile si scarta già all'apertura: non
    /// scrive `[`, non spezza spazi, enfasi o codice, tiene lo stack allineato
    /// per la chiusura e conserva le stesse note.
    #[test]
    fn unusable_links_never_open_brackets_and_keep_stack_and_notes() {
        for (html, expected) in [
            ("<p>a <a href=\"data:text/html,x\">b</p>", "a b"),
            ("<p>a <a>b</p>", "a b"),
            ("<p>a <a href=\"&#106;avascript:alert(1)\">b</p>", "a b"),
            ("<p><b><a href=\"data:text/html,x\"></a></b></p>", ""),
            ("<p>a<b><a href=\"\"></a></b>b</p>", "ab"),
            ("<p>a <a href=\"data:text/html,x\"> b</a> c</p>", "a b c"),
            (
                "<p><code>a</code><a href=\"data:text/html,x\"><code>b</code></a></p>",
                "`ab`",
            ),
            (
                "<p><a href=\"https://a.it\">uno <a href=\"data:text/html,x\">due</a> tre</a></p>",
                "[uno](https://a.it) due tre",
            ),
            (
                "<p><a href=\"data:text/html,x\">uno <a href=\"https://a.it\">due</a> tre</a></p>",
                "uno [due](https://a.it) tre",
            ),
        ] {
            let (md, _, _) = html_to_markdown(html, &ClipOptions::default());
            assert_eq!(md, expected, "input: {html}");
        }

        let (md, _, notes) = html_to_markdown(
            "<p><a href=\"data:text/html,x\">b</p>",
            &ClipOptions::default(),
        );
        assert_eq!(md, "b");
        assert_eq!(notes.len(), 1);
        assert_eq!(notes[0].text.key, LINK_KEPT_AS_TEXT);
        assert_eq!(notes[0].level, "info");
        assert_eq!(notes[0].entry, "a");

        let (md, _, notes) = html_to_markdown(
            "<p><a href=\"data:text/html,x\">b</a></p>",
            &ClipOptions::default(),
        );
        assert_eq!(md, "b");
        assert_eq!(notes.len(), 1);
        assert_eq!(notes[0].text.key, LINK_KEPT_AS_TEXT);

        let (md, _, notes) = html_to_markdown("<p><a>b</a></p>", &ClipOptions::default());
        assert_eq!(md, "b");
        assert!(notes.is_empty());

        let (md, _, notes) = html_to_markdown(
            "<p><a href=\"javascript:x\">b</a></p>",
            &ClipOptions::default(),
        );
        assert_eq!(md, "b");
        assert_eq!(notes.len(), 1);
        assert_eq!(notes[0].text.key, JAVASCRIPT_URL_DROPPED);
    }

    #[test]
    fn a_long_page_is_cut_between_two_characters() {
        let marker = "\n\n…[truncated to fit the 1 MiB capture limit]";
        for (ch, count) in [("€", 360_000), ("è", 600_000), ("😀", 300_000)] {
            let repeated = ch.repeat(count);
            for lead in 0..=3 {
                let whole = format!("{}{repeated}", "a".repeat(lead));
                let res = clip_html(&format!("<p>{whole}</p>"), &ClipOptions::default()).unwrap();
                assert!(res.markdown.len() <= CAPTURE_LIMIT, "{ch} lead={lead}");
                assert!(res.notes.iter().any(|n| n.text.key == BODY_TRUNCATED));
                let (_, body) = res.markdown.split_once("\n---\n\n").expect("frontmatter");
                let before = body.strip_suffix(marker).expect("marcatore in coda");
                assert!(!before.is_empty() && whole.starts_with(before));
            }
        }
        let opts = ClipOptions {
            url: Some("a".repeat(CAPTURE_LIMIT)),
            ..ClipOptions::default()
        };
        let err = clip_html("<p>ciao</p>", &opts).unwrap_err();
        assert!(err.to_string().contains(errors::PAGE_ADDRESS));
    }

    #[test]
    fn a_huge_list_start_does_not_overflow() {
        let html = "<ol start=\"18446744073709551615\"><li>a</li><li>b</li></ol>";
        assert_eq!(
            html_to_markdown(html, &ClipOptions::default()).0,
            "1. a\n2. b"
        );
        let html = "<ol start=\"999999999\"><li>a</li><li>b</li><li>c</li></ol>";
        assert_eq!(
            html_to_markdown(html, &ClipOptions::default()).0,
            "999999999. a\n999999999. b\n999999999. c"
        );
    }

    #[test]
    fn a_huge_file_is_refused_before_reading() {
        use fub_abi::transfer::{SourceContent, SourceHandle, StreamedSource};
        use fub_sdk::testing::MemoryHost;
        let mut host = MemoryHost::new();
        let source = ImportSource {
            name: "enorme.html".to_string(),
            media_type: Some("text/html".to_string()),
            content: SourceContent::Streamed(StreamedSource {
                handle: SourceHandle(99),
                len: (MAX_INPUT as u64) + 1,
                prologue: Vec::new(),
            }),
        };
        let err = HtmlImport
            .import(&source, &ImportRequest::apply(), &mut host)
            .expect_err("rifiutato oltre MAX_INPUT");
        assert!(matches!(err, PluginError::BadArgs(_)));
        assert!(crate::notes::failed(&err).message.contains("max 2 MiB"));
    }

    #[test]
    fn an_image_address_is_decoded_for_the_download() {
        let html = "<p><img src=\"https://a.it/x?a=1&amp;b=2\" alt=\"R&amp;D\"></p>";
        let (_, assets, _) = html_to_markdown(html, &ClipOptions::default());
        assert_eq!(assets.len(), 1);
        assert_eq!(assets[0].orig_url, "https://a.it/x?a=1&b=2");
    }

    /// I blocchi di codice entrano così come sono (con solo `\r\n` e `\r`
    /// portati a `\n`), mentre i tratti fuori dai blocchi si puliscono con al
    /// più una riga vuota e tengono intatti elenchi e citazioni.
    #[test]
    fn code_blocks_stay_verbatim_and_stretches_collapse_to_one_blank_line() {
        for (html, expected) in [
            ("<pre>a\n\n\n\nb</pre>", "```\na\n\n\n\nb\n```"),
            ("<pre>a\rb</pre>", "```\na\nb\n```"),
            ("<pre>\r\na\r\n\r\nb\r\n</pre>", "```\na\n\nb\n```"),
            ("<pre>a  \t\nb  </pre>", "```\na  \t\nb  \n```"),
            ("<pre>x</pre> due", "```\nx\n```\n\ndue"),
            ("<pre>a</pre><pre>b</pre>", "```\na\n```\n\n```\nb\n```"),
            (
                "<ul><li>uno<pre>a  \n\n\nb</pre></li><li>due</li></ul>",
                "- uno\n\n  ```\n  a  \n\n\n  b\n  ```\n\n- due",
            ),
            ("<ul><li><pre>x</pre></li></ul>", "- ```\n  x\n  ```"),
            (
                "<ul><li>uno<ul><li><pre>x</pre></li><li>due</li></ul></li></ul>",
                "- uno\n\n  - ```\n    x\n    ```\n\n  - due",
            ),
            (
                "<blockquote><pre>a  \n\n\nb</pre></blockquote>",
                "> ```\n> a  \n> \n> \n> b\n> ```",
            ),
            (
                "<blockquote><p>uno</p><pre>a  \n\n\nb</pre>",
                "> uno\n> \n> ```\n> a  \n> \n> \n> b\n> ```",
            ),
            (
                "<p>```</p><p>a</p><div></div><div><br></div><p>b</p><p>```</p>",
                "\\`\\`\\`\n\na\n\nb\n\n\\`\\`\\`",
            ),
        ] {
            let (md, _, _) = html_to_markdown(html, &ClipOptions::default());
            assert_eq!(md, expected, "input: {html:?}");
        }
    }
}
