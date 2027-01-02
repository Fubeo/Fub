//! **Dove sta il codice** in un testo Markdown che nel vault non c'è ancora.
//!
//! L'export di Notion si converte prima di scriverlo, e ciò che sta dentro un
//! blocco di codice è testo della persona da lasciare byte per byte. Per una
//! nota già scritta lo dice il parser del formato
//! ([`fub_abi::traits::VaultRead::read_model`]); qui non c'è ancora un modello.
//!
//! È la lettura a blocchi di CommonMark ridotta a ciò che serve per non
//! sbagliare sul codice: citazioni ed elenchi annidati, recinti, codice
//! rientrato, HTML a blocchi, frontmatter. Le prove la confrontano col parser
//! vero (`fub-format-markdown`).

use fub_abi::model::MAX_DOCUMENT_DEPTH;

/// Che cos'è una riga.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum LineKind {
    /// Tutto ciò che non è codice.
    Text,
    /// La riga che apre o chiude un recinto.
    Fence,
    /// Il contenuto di un blocco di codice.
    Code,
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct Line {
    pub start: usize,
    /// Dove finisce il testo della riga, senza la fine di riga.
    end: usize,
    /// Dove comincia la riga dopo.
    pub next: usize,
    pub kind: LineKind,
}

enum Container {
    Quote,
    /// Una voce d'elenco: le sue righe rientrano di almeno `width` colonne. Se
    /// è ancora vuota, una riga vuota la chiude.
    Item {
        width: usize,
        empty: bool,
    },
}

enum Open {
    Nothing,
    Paragraph,
    Fence {
        mark: u8,
        len: usize,
    },
    Indented,
    /// Un blocco HTML: finisce con la riga che contiene `until`, o con una
    /// riga vuota se è `None`.
    Html {
        until: Option<&'static str>,
    },
}

/// Il resto di una riga mentre se ne tolgono i contenitori: le tabulazioni
/// valgono fino alla prossima colonna multipla di quattro.
struct Rest<'a> {
    text: &'a str,
    column: usize,
    /// Colonne avanzate da una tabulazione consumata a metà.
    pending: usize,
}

impl Rest<'_> {
    fn indent(&self) -> usize {
        let mut column = self.column + self.pending;
        for byte in self.text.bytes() {
            match byte {
                b' ' => column += 1,
                b'\t' => column += 4 - column % 4,
                _ => break,
            }
        }
        column - self.column
    }

    /// Toglie fino a `wanted` colonne di spazio.
    fn skip(&mut self, mut wanted: usize) {
        while wanted > 0 {
            if self.pending > 0 {
                let taken = self.pending.min(wanted);
                self.pending -= taken;
                self.column += taken;
                wanted -= taken;
                continue;
            }
            match self.text.as_bytes().first() {
                Some(b' ') => {
                    self.text = &self.text[1..];
                    self.column += 1;
                    wanted -= 1;
                }
                Some(b'\t') => {
                    self.text = &self.text[1..];
                    self.pending = 4 - self.column % 4;
                }
                _ => return,
            }
        }
    }

    /// Toglie `bytes` byte ASCII che non sono spazio.
    fn eat(&mut self, bytes: usize) {
        self.text = &self.text[bytes..];
        self.column += bytes;
    }

    fn is_blank(&self) -> bool {
        self.text.trim_matches([' ', '\t']).is_empty()
    }

    fn trimmed(&self) -> &str {
        self.text.trim_start_matches([' ', '\t'])
    }
}

fn run(text: &str, mark: u8) -> usize {
    text.bytes().take_while(|byte| *byte == mark).count()
}

/// Un recinto che si apre qui: il segno e quanti ne ha.
fn fence(text: &str) -> Option<(u8, usize)> {
    let mark = *text.as_bytes().first()?;
    if !matches!(mark, b'`' | b'~') {
        return None;
    }
    let len = run(text, mark);
    (len >= 3 && !(mark == b'`' && text[len..].contains('`'))).then_some((mark, len))
}

fn is_thematic_break(text: &str) -> bool {
    let mut marks = text.bytes().filter(|byte| !matches!(byte, b' ' | b'\t'));
    let Some(mark @ (b'-' | b'*' | b'_')) = marks.next() else {
        return false;
    };
    let mut count = 1;
    marks.all(|byte| {
        count += 1;
        byte == mark
    }) && count >= 3
}

/// Il marcatore d'elenco che apre `text`: quanti byte occupa.
fn list_marker(text: &str, in_paragraph: bool) -> Option<usize> {
    let bytes = text.as_bytes();
    let (len, starts_at_one) = match bytes.first()? {
        b'-' | b'+' | b'*' => (1, true),
        b'0'..=b'9' => {
            let digits = bytes.iter().take_while(|b| b.is_ascii_digit()).count();
            if digits > 9 || !matches!(bytes.get(digits), Some(b'.' | b')')) {
                return None;
            }
            (digits + 1, text[..digits].parse() == Ok(1u32))
        }
        _ => return None,
    };
    let rest = &text[len..];
    if !(rest.is_empty() || rest.starts_with([' ', '\t'])) {
        return None;
    }
    // Un paragrafo lo interrompe solo una voce con del testo, e un elenco
    // ordinato solo se comincia da 1.
    if in_paragraph && (!starts_at_one || rest.trim().is_empty()) {
        return None;
    }
    Some(len)
}

/// I tag che aprono un blocco HTML anche in mezzo a un paragrafo.
const BLOCK_TAGS: &[&str] = &[
    "address",
    "article",
    "aside",
    "base",
    "basefont",
    "blockquote",
    "body",
    "caption",
    "center",
    "col",
    "colgroup",
    "dd",
    "details",
    "dialog",
    "dir",
    "div",
    "dl",
    "dt",
    "fieldset",
    "figcaption",
    "figure",
    "footer",
    "form",
    "frame",
    "frameset",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "head",
    "header",
    "hr",
    "html",
    "iframe",
    "legend",
    "li",
    "link",
    "main",
    "menu",
    "menuitem",
    "nav",
    "noframes",
    "ol",
    "optgroup",
    "option",
    "p",
    "param",
    "search",
    "section",
    "summary",
    "table",
    "tbody",
    "td",
    "tfoot",
    "th",
    "thead",
    "title",
    "tr",
    "track",
    "ul",
];

/// Un blocco HTML che si apre qui, e che cosa lo chiude.
fn html_block(text: &str, in_paragraph: bool) -> Option<Option<&'static str>> {
    let rest = text.strip_prefix('<')?;
    for (open, close) in [("!--", "-->"), ("?", "?>"), ("![CDATA[", "]]>")] {
        if rest.starts_with(open) {
            return Some(Some(close));
        }
    }
    if let Some(declaration) = rest.strip_prefix('!') {
        return declaration
            .starts_with(|c: char| c.is_ascii_alphabetic())
            .then_some(Some(">"));
    }
    let closing = rest.starts_with('/');
    let name = rest.strip_prefix('/').unwrap_or(rest);
    let len = name
        .bytes()
        .take_while(|b| b.is_ascii_alphanumeric() || *b == b'-')
        .count();
    let after = &name[len..];
    let name = name[..len].to_ascii_lowercase();
    if !name.starts_with(|c: char| c.is_ascii_alphabetic()) {
        return None;
    }
    let ends = after.is_empty() || after.starts_with([' ', '\t', '>']);
    if ends && !closing {
        for (tag, close) in [
            ("pre", "</pre>"),
            ("script", "</script>"),
            ("style", "</style>"),
            ("textarea", "</textarea>"),
        ] {
            if name == tag {
                return Some(Some(close));
            }
        }
    }
    if (ends || after.starts_with("/>")) && BLOCK_TAGS.contains(&name.as_str()) {
        return Some(None);
    }
    // Un tag qualunque, da solo sulla riga.
    let alone = !in_paragraph
        && !after.starts_with([':', '@', '.', '+'])
        && after
            .find('>')
            .is_some_and(|at| after[at + 1..].trim().is_empty());
    alone.then_some(None)
}

/// Le righe di `text`, con `\n`, `\r\n` o `\r` in fondo.
fn split_lines(text: &str) -> Vec<Line> {
    let bytes = text.as_bytes();
    let mut lines = Vec::new();
    let mut start = 0;
    while start < bytes.len() {
        let end = bytes[start..]
            .iter()
            .position(|byte| matches!(byte, b'\n' | b'\r'))
            .map_or(bytes.len(), |at| start + at);
        let next = match (bytes.get(end), bytes.get(end + 1)) {
            (None, _) => end,
            (Some(b'\r'), Some(b'\n')) => end + 2,
            _ => end + 1,
        };
        lines.push(Line {
            start,
            end,
            next,
            kind: LineKind::Text,
        });
        start = next;
    }
    lines
}

/// Le righe di `text`, ognuna con ciò che è. Il costo cresce con la lunghezza
/// del testo: i contenitori aperti insieme sono al più
/// [`MAX_DOCUMENT_DEPTH`], oltre i quali il formato rifiuta comunque la nota.
pub(crate) fn read(text: &str) -> Vec<Line> {
    let mut lines = split_lines(text);
    // La marca d'ordine dei byte non è testo della prima riga.
    if let Some(line) = lines.first_mut().filter(|_| text.starts_with('\u{feff}')) {
        line.start += '\u{feff}'.len_utf8();
    }
    let mut first = 0;
    let line_text = |line: &Line| &text[line.start..line.end];
    if lines
        .first()
        .is_some_and(|line| line_text(line).trim_end() == "---")
    {
        // Un frontmatter ha almeno una riga: `---` subito dopo non lo chiude.
        if let Some(close) = lines
            .iter()
            .skip(2)
            .position(|line| line_text(line).trim_end() == "---")
        {
            first = close + 3;
        }
    }

    let mut containers: Vec<Container> = Vec::new();
    let mut open = Open::Nothing;
    // La prima delle righe vuote dopo un codice rientrato: se il codice
    // riprende, anche loro ne fanno parte.
    let mut blanks: Option<usize> = None;
    for index in first..lines.len() {
        let line = lines[index];
        let mut rest = Rest {
            text: &text[line.start..line.end],
            column: 0,
            pending: 0,
        };
        let mut matched = 0;
        for container in &mut containers {
            match container {
                Container::Quote => {
                    if rest.indent() > 3 || !rest.trimmed().starts_with('>') {
                        break;
                    }
                    rest.skip(3);
                    rest.eat(1);
                    rest.skip(1);
                }
                Container::Item { width, empty } => {
                    let blank = rest.is_blank();
                    if (blank && *empty) || (!blank && rest.indent() < *width) {
                        break;
                    }
                    *empty = false;
                    rest.skip(*width);
                }
            }
            matched += 1;
        }
        let inside = matched == containers.len();
        let mut kind = LineKind::Text;
        if inside {
            match open {
                Open::Fence { mark, len } => {
                    let trimmed = rest.trimmed();
                    let marks = run(trimmed, mark);
                    let closes = rest.indent() <= 3
                        && marks >= len
                        && trimmed[marks..].trim_matches([' ', '\t']).is_empty();
                    if closes {
                        open = Open::Nothing;
                        kind = LineKind::Fence;
                    } else {
                        kind = LineKind::Code;
                    }
                    lines[index].kind = kind;
                    continue;
                }
                Open::Html { until } => {
                    let ends = match until {
                        Some(close) => rest.text.to_ascii_lowercase().contains(close),
                        None => rest.is_blank(),
                    };
                    if ends {
                        open = Open::Nothing;
                    }
                    continue;
                }
                _ => {}
            }
        } else if !matches!(open, Open::Paragraph) {
            containers.truncate(matched);
            open = Open::Nothing;
            blanks = None;
        }
        // Contenitori nuovi, poi che cosa resta. Un paragrafo può continuare
        // senza i segni dei suoi contenitori: finché non si apre altro, quelli
        // non toccati restano aperti.
        let mut lazy = !inside && matches!(open, Open::Paragraph);
        let mut paragraph = matches!(open, Open::Paragraph);
        loop {
            if rest.is_blank() {
                if lazy {
                    containers.truncate(matched);
                }
                if matches!(open, Open::Indented) {
                    blanks.get_or_insert(index);
                } else {
                    open = Open::Nothing;
                }
                break;
            }
            let indent = rest.indent();
            if indent >= 4 {
                if !paragraph {
                    if let (Open::Indented, Some(from)) = (&open, blanks) {
                        for blank in &mut lines[from..index] {
                            blank.kind = LineKind::Code;
                        }
                    }
                    open = Open::Indented;
                    kind = LineKind::Code;
                }
                blanks = None;
                break;
            }
            blanks = None;
            let trimmed = rest.trimmed();
            let nests = containers.len() < MAX_DOCUMENT_DEPTH as usize;
            // Fuori dai contenitori del paragrafo non c'è niente da
            // interrompere: valgono le regole di una riga nuova.
            let interrupts = paragraph && !lazy;
            let rule = is_thematic_break(trimmed);
            let setext = interrupts
                && (trimmed.trim_end().bytes().all(|b| b == b'=')
                    || trimmed.trim_end().bytes().all(|b| b == b'-'));
            let marker = if rule || setext || !nests {
                None
            } else {
                list_marker(trimmed, interrupts)
            };
            let quote = nests && trimmed.starts_with('>');
            let starts = quote
                || marker.is_some()
                || rule
                || fence(trimmed).is_some()
                || html_block(trimmed, interrupts).is_some()
                || is_heading(trimmed);
            if starts && lazy {
                containers.truncate(matched);
                lazy = false;
            }
            if quote {
                rest.skip(3);
                rest.eat(1);
                rest.skip(1);
                containers.push(Container::Quote);
                open = Open::Nothing;
                paragraph = false;
                continue;
            }
            if let Some(len) = marker {
                rest.skip(indent);
                rest.eat(len);
                let empty = rest.is_blank();
                let gap = rest.indent();
                let gap = if empty || gap > 4 { 1 } else { gap };
                rest.skip(gap);
                containers.push(Container::Item {
                    width: indent + len + gap,
                    empty,
                });
                open = Open::Nothing;
                paragraph = false;
                continue;
            }
            if let Some((mark, len)) = fence(trimmed) {
                open = Open::Fence { mark, len };
                kind = LineKind::Fence;
            } else if let Some(until) = html_block(trimmed, interrupts) {
                let closed =
                    until.is_some_and(|close| trimmed[1..].to_ascii_lowercase().contains(close));
                open = if closed {
                    Open::Nothing
                } else {
                    Open::Html { until }
                };
            } else if setext || rule || is_heading(trimmed) {
                open = Open::Nothing;
            } else {
                open = Open::Paragraph;
            }
            break;
        }
        lines[index].kind = kind;
    }
    lines
}

fn is_heading(text: &str) -> bool {
    let marks = run(text, b'#');
    (1..=6).contains(&marks) && (text.len() == marks || text[marks..].starts_with([' ', '\t']))
}

/// Quante volte costa di più `work` su un testo quattro volte più lungo: circa 4
/// se il costo cresce con la lunghezza, 16 se cresce col suo quadrato.
///
/// Misura un testo sedici volte più lungo e ne dà la radice: una quadrupla sola
/// che esce dalla memoria veloce costa il doppio del dovuto, e un costo lineare
/// sembrava quasi quadratico (8,4 in CI). Su sedici volte quel doppio pesa 1,4, e
/// il quadrato dà lo stesso 16.
///
/// Conta il giro migliore delle due misure, prese una accanto all'altra: una
/// macchina occupata le rallenta insieme, e un rallentamento durato solo una
/// delle due se ne va coi giri dopo. Per questo, finché il conto resta alto, si
/// riprova: un costo che cresce davvero col quadrato resta alto comunque.
#[cfg(test)]
pub(crate) fn growth(n: usize, work: impl Fn(usize)) -> f64 {
    let time = |n: usize| {
        let start = std::time::Instant::now();
        work(n);
        start.elapsed().as_secs_f64()
    };
    let (mut small, mut large) = (f64::INFINITY, f64::INFINITY);
    let mut grows = f64::INFINITY;
    for round in 1..=40 {
        small = small.min(time(n));
        large = large.min(time(n * 16));
        grows = (large / small.max(1e-6)).sqrt();
        if round >= 5 && grows < 8.0 {
            break;
        }
    }
    grows
}

#[cfg(test)]
mod tests {
    use super::*;

    fn kinds(text: &str) -> String {
        read(text)
            .iter()
            .map(|line| match line.kind {
                LineKind::Text => '.',
                LineKind::Fence => '`',
                LineKind::Code => 'C',
            })
            .collect()
    }

    #[test]
    fn le_righe_di_codice_si_riconoscono_dentro_elenchi_e_citazioni() {
        for (text, expected) in [
            ("a\n```\nx\n```\nb", ".`C`."),
            ("~~~~\n~~~\n~~~~\nb", "`C`."),
            // Un recinto dentro un codice rientrato non apre niente.
            ("a\n\n    ```\n\nb\n```\nx\n```\n", "..C..`C`"),
            // In una voce d'elenco lo stesso rientro è un recinto vero.
            ("1.  a\n\n    ```\n    x\n    ```\n", "..`C`"),
            ("- ```\n  x\n  ```\nb", "`C`."),
            ("> ```\n> x\nb", "`C."),
            ("- a\n\n  - b\n\n        x\n", "....C"),
            ("- a\n    continua\n", ".."),
            ("a\n    continua\n\n    x\n  \n    y\n", "...CCC"),
            ("---\na: |\n    x\n---\n\n    y\n", ".....C"),
            ("\tx\n", "C"),
            ("-\tx\n\n\t  y\n", "..."),
            ("<pre>\n\n  x\n</pre>\nb", "....."),
            ("```a`b\nx\n", ".."),
            ("a\r\n```\r\nx \r\n```\r\n", ".`C`"),
            ("# t\n    x\n", ".C"),
            ("* * *\n    x\n", ".C"),
            ("\u{feff}```\nx\n```\nb", "`C`."),
        ] {
            assert_eq!(kinds(text), expected, "{text:?}");
        }
    }

    /// Un rallentamento della macchina durato tutti i primi giri del testo lungo
    /// non fa sembrare quadrato un costo che non lo è; un costo quadrato si vede.
    #[test]
    fn il_conto_della_crescita_regge_una_macchina_occupata() {
        let spin = |micros: u64| {
            let start = std::time::Instant::now();
            while start.elapsed() < std::time::Duration::from_micros(micros) {
                std::hint::spin_loop();
            }
        };
        let calls = std::cell::Cell::new(0);
        let busy = growth(1, |n| {
            calls.set(calls.get() + 1);
            let slow = if n == 4 && calls.get() <= 12 { 5 } else { 1 };
            spin(200 * n as u64 * slow);
        });
        assert!(busy < 10.0, "{busy:.1} volte");
        let square = growth(1, |n| spin(50 * (n * n) as u64));
        assert!(square > 12.0, "{square:.1} volte");
    }

    /// Quattro volte il testo costa quattro volte tanto, non sedici.
    #[test]
    fn il_costo_cresce_con_la_lunghezza() {
        for piece in [
            "- ",
            "> ",
            "1. ",
            "- > ",
            "\\`",
            "[ ",
            "<a ",
            "- a\n",
            "\n    x\n\n",
        ] {
            let grows = growth(4_000, |n| {
                std::hint::black_box(read(&piece.repeat(n)));
            });
            assert!(grows < 10.0, "{piece:?}: {grows:.1} volte");
        }
    }

    /// Il codice che la lettura trova è quello del parser vero: le righe di
    /// codice, tolto il rientro, sono il contenuto dei suoi blocchi.
    #[test]
    fn la_lettura_a_blocchi_concorda_col_parser_del_formato() {
        use fub_abi::format::{FormatProvider, ParseContext};
        use fub_abi::model::Block;

        fn collect(blocks: &[Block], out: &mut Vec<String>) {
            for block in blocks {
                match block {
                    Block::CodeBlock { code, .. } => out.extend(
                        code.lines()
                            .map(|line| line.trim().to_string())
                            .filter(|line| !line.is_empty()),
                    ),
                    Block::List { items, .. } => {
                        for item in items {
                            collect(&item.blocks, out);
                        }
                    }
                    Block::Quote { blocks, .. } | Block::Custom { blocks, .. } => {
                        collect(blocks, out);
                    }
                    _ => {}
                }
            }
        }
        // Tutte le combinazioni di quattro righe prese da queste.
        let pieces = [
            "testo",
            "",
            "    rientro",
            "```",
            "- voce",
            "  ```",
            "> cita",
            "> ```",
            "1. uno",
            "      piu",
            "<div>",
            "\tx",
            "---",
            "> - c",
            "-",
            "+     z",
            "2) q",
        ];
        let provider = fub_format_markdown::MarkdownProvider::new();
        let n = pieces.len();
        let mut seen = 0;
        for code in 0..n.pow(4) {
            let picked = [code % n, code / n % n, code / n / n % n, code / n / n / n];
            let text = picked.map(|at| pieces[at]).join("\n") + "\n";
            let model = provider
                .parse(&text.as_str().into(), &ParseContext::obsidian("a.md"))
                .unwrap();
            let mut expected = Vec::new();
            collect(&model.body, &mut expected);
            let found: Vec<String> = read(&text)
                .iter()
                .filter(|line| line.kind == LineKind::Code)
                .map(|line| {
                    text[line.start..line.end]
                        .trim_start_matches(['>', ' ', '+', '\t'])
                        .trim()
                        .to_string()
                })
                .filter(|line| !line.is_empty())
                .collect();
            let expected: Vec<String> = expected
                .iter()
                .map(|line| line.trim_start_matches(['>', ' ', '+', '\t']).to_string())
                .filter(|line| !line.is_empty())
                .collect();
            seen += expected.len();
            assert_eq!(found, expected, "{text:?}");
        }
        assert!(seen > 1000, "solo {seen} righe di codice viste");
    }
}
