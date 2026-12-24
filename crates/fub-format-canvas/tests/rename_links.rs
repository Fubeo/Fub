//! Che cosa scrive una rinomina in una lavagna: il percorso di una scheda di
//! file, e i collegamenti dentro il testo di una scheda.

use fub_abi::edit::{EditRequest, Revision};
use fub_abi::format::{DocumentSource, LinkRewrite, ParseContext};
use fub_abi::model::LinkTarget;
use fub_abi::rules::path::{percent_encode_path, resolve_against};
use fub_abi::{FormatError, FormatProvider};
use fub_format_canvas::{parse_canvas, CanvasProvider};
use fub_format_markdown::MarkdownProvider;

const BOARD: &str = "Tavole/board.canvas";

fn card(field: &str, value: &str) -> String {
    let kind = if field == "file" { "file" } else { "text" };
    serde_json::json!({
        "nodes": [{ "id": "n", "type": kind, "x": 0, "y": 0, "width": 200, "height": 100, field: value }],
        "edges": []
    })
    .to_string()
}

fn target(source: &str) -> LinkTarget {
    links(source)[0].target.clone()
}

fn links(source: &str) -> Vec<fub_abi::model::Link> {
    CanvasProvider::new()
        .parse(&source.into(), &ParseContext::obsidian(BOARD))
        .expect("la lavagna si legge")
        .links
}

/// La lavagna con tutti i suoi collegamenti riscritti in `replacement`.
fn renamed(source: &str, replacement: &str) -> Result<String, FormatError> {
    let wanted: Vec<LinkRewrite> = links(source)
        .into_iter()
        .map(|link| LinkRewrite {
            span: link.span,
            target: link.target,
            replacement: replacement.to_string(),
        })
        .collect();
    let edits = CanvasProvider::new()
        .rewrite_links(
            &DocumentSource::Text(source.to_string()),
            &ParseContext::obsidian(BOARD),
            &wanted,
        )?
        .expect("la lavagna riscrive i suoi collegamenti");
    Ok(EditRequest::new(Revision::of(source), edits)
        .apply_to(source)
        .expect("le modifiche si applicano")
        .0)
}

fn field(source: &str) -> String {
    let node = &parse_canvas(source).expect("JSON valido").nodes[0];
    node.file.clone().or(node.text.clone()).unwrap()
}

/// Il nome che il nucleo passa per un file della radice: codificato, dalla `/`.
fn from_root(path: &str) -> String {
    format!("/{}", percent_encode_path(path))
}

/// Dove porta la scheda, come lo chiede il grafo.
fn reached(source: &str) -> Option<String> {
    match target(source) {
        LinkTarget::Path(raw) => resolve_against(&fub_abi::model::DocId::new(BOARD), &raw),
        other => panic!("atteso un percorso, {other:?}"),
    }
}

#[test]
fn a_file_card_holds_the_literal_path() {
    for name in [
        "Note/Nuova Nota.md",
        "Note/Città (1).md",
        "Note/100%.md",
        "Note/Appunti C#.md",
        "Foto/a+b & c.png",
    ] {
        let after = renamed(&card("file", "Note/Vecchia.md"), &from_root(name)).unwrap();
        assert_eq!(field(&after), name);
        assert_eq!(reached(&after).as_deref(), Some(name), "{name}");
    }
}

/// `%20` scritto davvero nel nome: la scheda lo tiene letterale, come vuole
/// JSON Canvas e come lo leggono la lavagna e gli altri programmi. Il grafo
/// invece legge `%XX` come una codifica, per le lavagne che Fub ha scritto
/// così: per lui quel nome è l'altro.
#[test]
fn a_name_that_contains_a_percent_sequence_is_written_literally() {
    let after = renamed(&card("file", "a.md"), &from_root("Note/a%20b.md")).unwrap();
    assert_eq!(field(&after), "Note/a%20b.md");
    assert_eq!(reached(&after).as_deref(), Some("Note/a b.md"));
}

#[test]
fn a_file_card_keeps_its_fragment() {
    let source = card("file", "Vecchia.md#Una sezione");
    let after = renamed(
        &source,
        &format!("{}#Una sezione", from_root("Nuova Nota.md")),
    )
    .unwrap();
    assert_eq!(field(&after), "Nuova Nota.md#Una sezione");
    assert_eq!(reached(&after).as_deref(), Some("Nuova Nota.md"));
}

/// Le lavagne scritte da Fub fino a dicembre 2026 hanno il percorso
/// codificato: si aprono, il grafo le segue, e la rinomina dopo le aggiusta.
#[test]
fn an_encoded_card_still_opens_and_the_next_rename_heals_it() {
    for (written, name) in [
        ("Note/Nuova%20Nota.md", "Note/Nuova Nota.md"),
        ("Note/C%23.md", "Note/C#.md"),
        ("Note/a%2520b.md", "Note/a%20b.md"),
    ] {
        let source = card("file", written);
        assert_eq!(reached(&source).as_deref(), Some(name));
        let after = renamed(&source, &from_root("Note/Altra Nota.md")).unwrap();
        assert_eq!(field(&after), "Note/Altra Nota.md");
    }
}

#[test]
fn markdown_links_in_a_text_card_are_rewritten_as_in_a_note() {
    let source = card(
        "text",
        "à \"q\"\n[n](Altra.md \"titolo\") ![f](<Altra.md>)\n\n[[Altra\\|x]]",
    );
    let after = renamed(&source, "../Nuova%20Nota.md").unwrap();
    assert_eq!(
        field(&after),
        "à \"q\"\n[n](../Nuova%20Nota.md \"titolo\") ![f](<../Nuova%20Nota.md>)\n\n[[../Nuova%20Nota.md\\|x]]"
    );
}

/// Una regola sola: la scheda di testo dà, per ogni caso, il testo che dà una
/// nota, e rifiuta gli stessi nomi.
#[test]
fn a_text_card_and_a_note_follow_the_same_rule() {
    let note = MarkdownProvider::new();
    let ctx = ParseContext::obsidian(BOARD);
    for text in [
        "| a |\n|---|\n| [[Old\\|alias]] |\n",
        "![[ Old #Titolo|alias]] e [[Old^b1]]",
        "[t](Old.md)",
    ] {
        for name in ["New", "a]b", "a|b", "a#b", "a^b", "a\nb", "a\"b\\c"] {
            let model = note.parse(&text.into(), &ctx).unwrap();
            let wanted: Vec<LinkRewrite> = model
                .links
                .iter()
                .map(|link| LinkRewrite {
                    span: link.span,
                    target: link.target.clone(),
                    replacement: name.to_string(),
                })
                .collect();
            let in_a_note = note
                .rewrite_links(&text.into(), &ctx, &wanted)
                .map(|edits| {
                    EditRequest::new(Revision::of(text), edits.unwrap())
                        .apply_to(text)
                        .unwrap()
                        .0
                });
            let in_a_card = renamed(&card("text", text), name);
            match (in_a_note, in_a_card) {
                (Ok(note), Ok(card)) => assert_eq!(field(&card), note),
                (Err(FormatError::Parse(_)), Err(FormatError::Parse(_))) => {}
                other => panic!("{text:?} in {name:?}: {other:?}"),
            }
        }
    }
}
