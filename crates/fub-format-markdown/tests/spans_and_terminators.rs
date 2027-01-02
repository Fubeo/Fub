//! Gli span reggono un BOM e un CRLF? (§15.5)
//!
//! Uno [`Span`] è in byte **della sorgente**, e la sorgente sono i byte del file
//! decodificati integralmente — BOM e terminatori compresi (vedi il doc di `Span`
//! in `fub-abi/src/model.rs`). Questo test lo verifica dove la promessa si può
//! rompere senza rumore: il ponte fra le posizioni riga/colonna di comrak e i
//! nostri offset in byte (`src/offsets.rs`).
//!
//! **Cosa questi test hanno trovato, e cosa no.** L'ipotesi da cui partivano era
//! che comrak tollerasse il BOM solo davanti al frontmatter, e che un BOM a inizio
//! file finisse dentro il contenuto del primo blocco. Controllato: **non è così**
//! — questi sette test passavano anche prima che `parse_markdown` chiamasse
//! `strip_bom`, e per passare serve che lo span dell'heading cominci al byte 3.
//! comrak 0.54 salta già il BOM di suo, e taglia da sé il `\r` di fine riga.
//!
//! Quello che restava vero è la ragione per cui questo file esiste comunque: le
//! proprietà reggevano per **comportamento di una dipendenza**, non per una
//! decisione di Fub, e un comportamento non dichiarato è una cosa che una `cargo
//! update` cambia in silenzio. Adesso il BOM lo salta `strip_bom` e la traslazione
//! sta in `Offsets::new`; i due giri si annullano, il risultato è identico, e la
//! differenza è chi risponde della proprietà.
//!
//! La forma dell'asserzione è sempre la stessa, ed è quella che conta: si prende
//! lo span che il modello riporta e si **affetta la sorgente originale** con lui.
//! Se il pezzo che ne esce non è quello che ci si aspetta, lo span è sbagliato —
//! qualunque cosa dica il resto del modello.

use fub_abi::format::{FormatProvider, ParseContext};
use fub_abi::model::{Block, DocumentModel, Inline, LinkTarget, Span};
use fub_format_markdown::MarkdownProvider;

fn parse(src: &str) -> DocumentModel {
    MarkdownProvider::new()
        .parse(&src.into(), &ParseContext::obsidian("nota.md"))
        .expect("il markdown parsa")
}

/// Il pezzo di sorgente che uno span nomina. È l'unico modo onesto di controllare
/// uno span: chiedere alla sorgente, non al modello.
fn slice(source: &str, span: Span) -> &str {
    assert!(
        span.end <= source.len(),
        "span {span:?} fuori dalla sorgente ({} byte)",
        source.len()
    );
    &source[span.start..span.end]
}

/// Lo span del primo heading, e il testo che il modello gli ha attribuito.
fn first_heading(doc: &DocumentModel) -> (Span, String) {
    for block in &doc.body {
        if let Block::Heading { span, inlines, .. } = block {
            return (*span, text_of(inlines));
        }
    }
    panic!("nessun heading nel modello: {:?}", doc.body);
}

/// Lo span del primo paragrafo, e il testo che il modello gli ha attribuito.
fn first_paragraph(doc: &DocumentModel) -> (Span, String) {
    for block in &doc.body {
        if let Block::Paragraph { span, inlines, .. } = block {
            return (*span, text_of(inlines));
        }
    }
    panic!("nessun paragrafo nel modello: {:?}", doc.body);
}

fn text_of(inlines: &[Inline]) -> String {
    inlines
        .iter()
        .map(|the| match the {
            Inline::Text(text) => text.clone(),
            Inline::Code(text) => text.clone(),
            Inline::Emph(within) | Inline::Strong(within) => text_of(within),
            Inline::Superscript(within) | Inline::Strikethrough(within) => text_of(within),
            other => format!("{other:?}"),
        })
        .collect()
}

/// Le quattro forme dello stesso documento. Il contenuto è identico per un umano;
/// per i byte no, ed è quello il punto.
fn four_forms(base: &str) -> Vec<(&'static str, String)> {
    vec![
        ("lf", base.to_string()),
        ("crlf", base.replace('\n', "\r\n")),
        ("bom+lf", format!("\u{feff}{base}")),
        (
            "bom+crlf",
            format!("\u{feff}{}", base.replace('\n', "\r\n")),
        ),
    ]
}

#[test]
fn a_headings_span_slices_its_title_in_every_form() {
    for (name, source) in four_forms("# Titolo\n\nUn paragrafo.\n") {
        let doc = parse(&source);
        let (span, text) = first_heading(&doc);
        assert_eq!(
            slice(&source, span),
            "# Titolo",
            "{name}: lo span dell'heading non affetta l'heading"
        );
        assert_eq!(text, "Titolo", "{name}: il testo dell'heading");
    }
}

#[test]
fn a_bom_at_file_start_does_not_end_up_in_content() {
    // Il caso su cui la proprietà si romperebbe senza rumore: un `U+FEFF` dentro
    // il testo del primo blocco è invisibile a schermo e comunque presente nel
    // modello, nell'HTML e nell'indice di ricerca — una nota che si trova
    // cercando il suo titolo, e un titolo che non si trova.
    //
    // Oggi non capita, e la riga che lo garantisce è `strip_bom` in
    // `parse_markdown`. Prima lo garantiva comrak, che è un'altra cosa.
    for (name, source) in four_forms("Prima riga.\n") {
        let doc = parse(&source);
        let (span, text) = first_paragraph(&doc);
        assert_eq!(
            slice(&source, span),
            "Prima riga.",
            "{name}: lo span del paragrafo non affetta il paragrafo"
        );
        assert!(
            !text.contains('\u{feff}'),
            "{name}: il BOM è finito nel contenuto ({text:?})"
        );
        assert!(
            !doc.text.contains('\u{feff}'),
            "{name}: il BOM è finito nel testo indicizzato ({:?})",
            doc.text
        );
        assert_eq!(text, "Prima riga.", "{name}: il testo del paragrafo");
    }
}

#[test]
fn frontmatter_handles_bom_and_crlf() {
    for (name, source) in four_forms("---\ntitolo: Ciao\n---\n\n# Corpo\n") {
        let doc = parse(&source);
        assert_eq!(
            doc.frontmatter.get("titolo").and_then(|v| v.as_str()),
            Some("Ciao"),
            "{name}: il frontmatter non è stato read_value"
        );
        let (span, _) = first_heading(&doc);
        assert_eq!(
            slice(&source, span),
            "# Corpo",
            "{name}: dopo il frontmatter lo span è spostato"
        );
    }
}

#[test]
fn a_wikilinks_span_slices_the_wikilink() {
    // Un inline in fondo a un documento a più righe: se la tabella riga→byte
    // sbaglia di un byte per riga, qui si vede.
    for (name, source) in four_forms("# T\n\nuna\n\ndue\n\nvedi [[Altra]] qui\n") {
        let doc = parse(&source);
        let link = doc.links.first().expect("un link");
        assert_eq!(
            slice(&source, link.span),
            "[[Altra]]",
            "{name}: lo span del wikilink non affetta il wikilink"
        );
    }
}

/// Una `\|` in una cella non sposta quello che le viene dopo.
///
/// comrak legge gli inline di una cella dopo averne tolto la barra di ogni
/// `\|`, e ne contava le posizioni su quel testo: ogni barra tolta spostava
/// di un byte a sinistra tutto ciò che seguiva. Lo span di `[[w]]` affettava
/// ` [[w]`, che la rinomina rifiuta, e il `#tag` non era un tag perché la sua
/// fetta non era più quella del sorgente.
#[test]
fn an_escaped_pipe_in_a_cell_does_not_shift_what_follows_it() {
    let cases: [(&str, &[&str], &[&str]); 12] = [
        ("| a |\n|---|\n| a\\|b [[w]] |\n", &["[[w]]"], &[]),
        ("| a |\n|---|\n| [[n\\|alias]] |\n", &["[[n\\|alias]]"], &[]),
        (
            "| a |\n|---|\n| x\\|y\\|z [l](u.md) ![[i.png]] |\n",
            &["[l](u.md)", "![[i.png]]"],
            &[],
        ),
        ("| a\\|b [[w]] |\n|---|\n", &["[[w]]"], &[]),
        ("> | a |\n> |---|\n> | a\\|b [[w]] |\n", &["[[w]]"], &[]),
        ("- | a |\n  |---|\n  | a\\|b [[w]] |\n", &["[[w]]"], &[]),
        ("| a\\\\\\|b [[w]] |\n|---|\n", &["[[w]]"], &[]),
        ("| a |\n|---|\n| é\\|b [[w]] |\r\n", &["[[w]]"], &[]),
        ("| a | b |\n|---|---|\n| x\\|y | [[w]] |\n", &["[[w]]"], &[]),
        (
            "| a |\n|---|\n| a\\|b #tag e #altro |\n",
            &[],
            &["#tag", "#altro"],
        ),
        ("| a |\n|---|\n| a\\|[[w]] |\n", &["[[w]]"], &[]),
        ("| a |\n|---|\n| #tag\\|*b* |\n", &[], &["#tag"]),
    ];
    for (source, links, tags) in cases {
        let doc = parse(source);
        let found: Vec<&str> = doc
            .links
            .iter()
            .map(|link| slice(source, link.span))
            .collect();
        assert_eq!(found, links, "{source:?}: link");
        let found: Vec<&str> = doc.tags.iter().map(|tag| slice(source, tag.span)).collect();
        assert_eq!(found, tags, "{source:?}: tag");
    }

    let source = "| a | b |\n|---|---|\n| $x \\| y$ e \\| $w$ | $z$ |\n";
    let doc = parse(source);
    let Some(Block::Table { rows, .. }) = doc.body.first() else {
        panic!("non è una tabella: {:?}", doc.body);
    };
    let formulas: Vec<&str> = rows
        .iter()
        .flat_map(|row| &row.cells)
        .flat_map(|cell| &cell.inlines)
        .filter_map(|inline| match inline {
            Inline::Custom {
                custom_kind, span, ..
            } if custom_kind == "math" => Some(slice(source, *span)),
            _ => None,
        })
        .collect();
    assert_eq!(formulas, ["$x \\| y$", "$w$", "$z$"]);
    let cells: Vec<&str> = rows
        .iter()
        .flat_map(|row| &row.cells)
        .map(|cell| slice(source, cell.span))
        .collect();
    assert_eq!(cells, [" $x \\| y$ e \\| $w$ ", " $z$ "]);
}

#[test]
fn a_crlf_rows_span_does_not_carry_the_carriage_return() {
    // Il `\r` è terminatore, non contenuto: uno span che se lo prendesse dentro
    // farebbe finire un carattere invisibile in ogni titolo di ogni file Windows.
    let source = "# Titolo\r\n\r\nParagrafo.\r\n";
    let doc = parse(source);
    let (span, _) = first_heading(&doc);
    let affected = slice(source, span);
    assert_eq!(affected, "# Titolo");
    assert!(
        !affected.contains('\r'),
        "lo span si è portato dentro il `\\r`: {affected:?}"
    );
}

#[test]
fn mixed_terminators_do_not_shift_spans() {
    // Un file mezzo convertito da qualcun altro: è la forma che nessuno scrive
    // di proposito e che si trova nei vault veri.
    let source = "# Titolo\r\n\nuna riga\r\n\naltra riga\n\nvedi [[Altra]]\r\n";
    let doc = parse(source);
    let (span, text) = first_heading(&doc);
    assert_eq!(slice(source, span), "# Titolo");
    assert_eq!(text, "Titolo");
    let link = doc.links.first().expect("un link");
    assert_eq!(slice(source, link.span), "[[Altra]]");
}

#[test]
fn reference_definitions_in_containers_accept_crlf() {
    let source = "> [rif]: nota.md\r\n> testo [[Dest]]\r\n";
    let doc = parse(source);
    let link = doc
        .links
        .iter()
        .find(|link| matches!(&link.target, LinkTarget::Wiki { page, .. } if page == "Dest"))
        .expect("il wikilink dopo la definizione c'è");
    assert_eq!(slice(source, link.span), "[[Dest]]");
}

#[test]
fn reference_definitions_in_containers_keep_inline_spans() {
    for (name, source) in [
        ("blockquote", "> [rif]: nota.md\n> testo [[Dest]]\n"),
        ("blockquote lazy", "> [rif]: nota.md\ntesto [[Dest]]\n"),
        (
            "blockquote indented",
            "> [rif]: nota.md\n  testo [[Dest]]\n",
        ),
        ("blockquote compact", ">[rif]: nota.md\n>testo [[Dest]]\n"),
        (
            "blockquote compact lazy",
            ">[rif]: nota.md\ntesto [[Dest]]\n",
        ),
        (
            "blockquote nested",
            "> > [rif]: nota.md\n> > testo [[Dest]]\n",
        ),
        (
            "blockquote nested lazy",
            "> > [rif]: nota.md\n> testo [[Dest]]\n",
        ),
        ("list", "- [rif]: nota.md\n  testo [[Dest]]\n"),
        ("list indented", "- [rif]: nota.md\n    testo [[Dest]]\n"),
        ("ordered", "1. [rif]: nota.md\n   testo [[Dest]]\n"),
        (
            "blockquote indented marker",
            "  > [rif]: nota.md\n  > testo [[Dest]]\n",
        ),
        (
            "list blockquote",
            "- > [rif]: nota.md\n  > testo [[Dest]]\n",
        ),
        (
            "blockquote list",
            "> - [rif]: nota.md\n>   testo [[Dest]]\n",
        ),
        (
            "list leading indent",
            "  - [rif]: nota.md\n    testo [[Dest]]\n",
        ),
        (
            "ordered leading indent",
            "  1. [rif]: nota.md\n     testo [[Dest]]\n",
        ),
    ] {
        let doc = parse(source);
        let link = doc
            .links
            .iter()
            .find(|link| matches!(&link.target, LinkTarget::Wiki { page, .. } if page == "Dest"))
            .unwrap_or_else(|| panic!("{name}: manca il wikilink residuo"));
        assert_eq!(
            slice(source, link.span),
            "[[Dest]]",
            "{name}: span {:?}",
            link.span
        );
    }
}

#[test]
fn every_model_span_falls_within_the_source() {
    // La proprietà debole ma esaustiva: qualunque cosa il modello contenga, i
    // suoi span devono essere affettabili. Un `end` oltre la fine, o un offset a
    // metà di un carattere, farebbe panicare uno slice — che è come questo
    // difetto si presenterebbe a chi apre una nota.
    let base = "---\na: 1\n---\n\n# Titolo\n\nUn *paragrafo* con `codice`, [[Link]] e #tag.\n\n\
                - [ ] un task\n- [x] fatto\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n> citazione\n";
    for (name, source) in four_forms(base) {
        let doc = parse(&source);
        let mut seen = 0;
        for block in &doc.body {
            slice(&source, block.span());
            seen += 1;
        }
        for link in &doc.links {
            slice(&source, link.span);
        }
        for tag in &doc.tags {
            slice(&source, tag.span);
        }
        for heading in &doc.outline {
            slice(&source, heading.span);
        }
        assert!(seen > 3, "{name}: il documento non è stato parsato");
    }
}

/// Una colonna di comrak è un byte anche dopo una tabulazione: ciò che la segue
/// si legge dov'è scritto.
#[test]
fn what_follows_a_tab_is_read_where_it_is_written() {
    let source = "T\ttermine #tag fine\n";
    let doc = parse(source);
    assert_eq!(doc.tags.len(), 1, "il tag entra nell'indice");
    assert_eq!(slice(source, doc.tags[0].span), "#tag");

    let source = "T\t![[Nota]] parola finale\n";
    let doc = parse(source);
    assert_eq!(slice(source, doc.links[0].span), "![[Nota]]");
    assert_eq!(doc.text, "T\tNota parola finale");

    let doc = parse("Testo\t^rif \n");
    assert_eq!(doc.anchors[0].id, "rif");

    let source = "- a\n\t- b\t[[N]] #t\n";
    let doc = parse(source);
    assert_eq!(slice(source, doc.links[0].span), "[[N]]");
    assert_eq!(slice(source, doc.tags[0].span), "#t");
}

/// Il paragrafo attaccato sopra una tabella finisce dove finisce la sua riga,
/// con ogni terminatore.
#[test]
fn a_paragraph_above_a_table_ends_with_its_own_line() {
    for (name, source) in four_forms("Uno\nSopra #uno\n| a |\n| - |\n| c |\n") {
        let (span, _) = first_paragraph(&parse(&source));
        assert!(
            slice(&source, span).starts_with("Uno") && slice(&source, span).ends_with("Sopra #uno"),
            "{name}: {:?}",
            slice(&source, span)
        );
    }
}

/// I tag di una nota che nessuno richiama sono tag del documento, ognuno una
/// volta e al suo posto: chi ne rinomina uno lo trova anche lì.
#[test]
fn an_unreferenced_footnote_gives_its_tags() {
    for (name, source) in
        four_forms("Testo #uno[^a]\n\n[^a]: nota #due\n\n[^b]: altra #tre\n\n    segue #quattro\n")
    {
        let doc = parse(&source);
        let mut read: Vec<&str> = doc
            .tags
            .iter()
            .map(|tag| slice(&source, tag.span))
            .collect();
        read.sort_unstable();
        assert_eq!(read, ["#due", "#quattro", "#tre", "#uno"], "{name}");
    }
}

/// Una nota che nessuno richiama tiene le righe che la continuano, lette come
/// quelle di una nota richiamata.
#[test]
fn an_unreferenced_footnote_keeps_the_paragraphs_that_continue_it() {
    let source = "Testo\n\n[^n]: nota\n\n    rientrato **forte**\n\nfine\n";
    let doc = parse(source);
    let Some(Block::Custom { blocks, span, .. }) = doc.body.last() else {
        panic!("manca la nota: {:?}", doc.body);
    };
    assert_eq!(
        slice(source, *span),
        "[^n]: nota\n\n    rientrato **forte**"
    );
    let read: Vec<(&str, String)> = blocks
        .iter()
        .map(|block| match block {
            Block::Paragraph { span, inlines, .. } => (slice(source, *span), text_of(inlines)),
            other => panic!("non è un paragrafo: {other:?}"),
        })
        .collect();
    assert_eq!(
        read,
        [
            ("nota", "nota".to_string()),
            ("rientrato **forte**", "rientrato forte".to_string())
        ]
    );
    let written = MarkdownProvider::new()
        .serialize(&doc)
        .expect("si riscrive");
    assert!(written.contains("    rientrato **forte**"), "{written}");

    // Anche le definizioni di collegamento che ci stanno dentro.
    for (name, source) in
        four_forms("[^n]: nota\n\n    [rif]: altra.md\n\n    dopo\n\nvedi [x][rif]\n")
    {
        let written = MarkdownProvider::new()
            .serialize(&parse(&source))
            .expect("si riscrive");
        assert!(written.contains("    [rif]: altra.md"), "{name}: {written}");
        assert!(written.contains("    dopo"), "{name}: {written}");
    }
    let doc = parse("[^n]: nota\n\n    [rif]: altra.md\n\nfine [rif]\n\n[due]: b.md\n");
    let definitions = doc
        .body
        .iter()
        .filter(|block| matches!(block, Block::ReferenceDefinition { .. }))
        .count();
    assert_eq!(definitions, 2, "{:?}", doc.body);

    // Una recinzione mai chiusa in fondo si mangia il richiamo: resta la riga.
    let doc = parse("[^n]: nota\n\n```\ncodice\n");
    assert!(format!("{:?}", doc.body).contains("nota"));
}

/// Due note in linea con del grassetto nella stessa riga, e un'entità nel testo.
#[test]
fn every_rich_inline_note_of_a_line_is_read() {
    let doc = parse("Testo ^[*uno*] e ^[**due** &amp; #tre] fine\n");
    let Block::Paragraph { inlines, .. } = &doc.body[0] else {
        panic!("{:?}", doc.body);
    };
    let labels: Vec<&str> = inlines
        .iter()
        .filter_map(|inline| match inline {
            Inline::Custom { attrs, .. } => attrs["label"].as_str(),
            _ => None,
        })
        .collect();
    assert_eq!(labels, ["*uno*", "**due** & #tre"]);
    assert_eq!(inlines.last(), Some(&Inline::Text(" fine".into())));
}

/// Molti `![[` mai chiusi costano la loro lunghezza, non il suo quadrato; e
/// quello che si chiude dopo di loro resta un embed.
#[test]
fn an_unclosed_embed_does_not_hide_the_next_line() {
    let doc = parse("![[ ![[ mai\n![[Nota]] poi\n");
    assert_eq!(doc.links.len(), 1);
    assert!(doc.links[0].embed);
}

/// Una nota che nessun richiamo usa ha i suoi link nel modello, una volta sola
/// e coi byte giusti: senza, rinominare il file a cui portano li rompe.
#[test]
fn the_links_of_an_uncalled_footnote_are_in_the_model() {
    let links = |source: &str| -> Vec<String> {
        parse(source)
            .links
            .iter()
            .map(|link| slice(source, link.span).to_string())
            .collect()
    };
    let body = "# Titolo\n\nTesto[^usata] e [[Uno]].\n\n\
        [^usata]: vedi [[Due]]\n\
        [^mai]: vedi [[Tre|qui]] e [quattro](Quattro.md), non `[[Codice]]`\n\n    \
        altro paragrafo con ![[Cinque.png]]\n\n\
        [^sola]: [[Sei]]\n";
    let wanted = [
        "![[Cinque.png]]",
        "[[Due]]",
        "[[Sei]]",
        "[[Tre|qui]]",
        "[[Uno]]",
        "[quattro](Quattro.md)",
    ];
    for source in [
        body.to_string(),
        format!("\u{feff}{body}"),
        body.replace('\n', "\r\n"),
        format!("---\ntitolo: x\n---\n{body}"),
        body.trim_end().to_string(),
    ] {
        let mut found = links(&source);
        found.sort();
        assert_eq!(found, wanted, "{source:?}");
    }
    // Anche dopo una definizione di riferimento.
    assert_eq!(
        links("[^mai]: [rif]: url.md\n    poi [[Sei]]\n"),
        ["[[Sei]]"]
    );
    assert!(links("```\n[^mai]: [[Codice]]\n```\n").is_empty());
}

/// Le colonne di comrak contano i byte della riga, tabulazioni comprese: dopo un
/// tab gli span restano al loro posto, e del testo non si perde niente.
#[test]
fn after_a_tab_the_spans_name_the_same_text() {
    for source in [
        "T\t[[Nota]] e #tag fine\n",
        "a\tb\t\tc [[Nota]] #tag\n",
        "- voce\t[[Nota]] #tag\n",
        "-\tvoce [[Nota]] #tag\n",
        "> è\t[[Nota]] #tag\n",
        "| a\tb | c |\n| - | - |\n| x\ty [[Nota]] | #tag |\n",
    ] {
        let doc = parse(source);
        assert_eq!(slice(source, doc.links[0].span), "[[Nota]]", "{source:?}");
        let tag = doc
            .tags
            .first()
            .unwrap_or_else(|| panic!("il tag di {source:?}"));
        assert_eq!(slice(source, tag.span), "#tag", "{source:?}");
    }
    let source = "T\t![[Nota]] parola finale\n";
    let doc = parse(source);
    assert_eq!(slice(source, doc.links[0].span), "![[Nota]]");
    let Block::Paragraph { inlines, span, .. } = &doc.body[0] else {
        panic!("un paragrafo: {:?}", doc.body);
    };
    assert_eq!(slice(source, *span), source.trim_end());
    assert_eq!(inlines.last(), Some(&Inline::Text(" parola finale".into())));
}

/// Due note in riga con dentro della formattazione, nello stesso paragrafo: la
/// seconda comincia nel testo che chiude la prima.
#[test]
fn a_rich_inline_note_after_another_is_read_too() {
    for (source, labels) in [
        ("Testo ^[*uno*] e ^[*due*] fine\n", vec!["*uno*", "*due*"]),
        ("^[*a*] ^[b] ^[*c* d] fine\n", vec!["*a*", "b", "*c* d"]),
        ("^[fuori *a* ^[*b*] c] fine\n", vec!["fuori *a* ^[*b*] c"]),
        ("^[**a** &amp; b]\n", vec!["**a** & b"]),
    ] {
        let doc = parse(source);
        let Block::Paragraph { inlines, .. } = &doc.body[0] else {
            panic!("un paragrafo: {:?}", doc.body);
        };
        let found: Vec<&str> = inlines
            .iter()
            .filter_map(|inline| match inline {
                Inline::Custom { attrs, .. } => attrs["label"].as_str(),
                _ => None,
            })
            .collect();
        assert_eq!(found, labels, "{source:?}: {inlines:?}");
        let raw = |inline: &Inline| matches!(inline, Inline::Text(text) if text.contains("^["));
        assert!(!inlines.iter().any(raw), "{source:?}: {inlines:?}");
    }
}
