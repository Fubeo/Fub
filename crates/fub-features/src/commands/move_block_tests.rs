//! Test di «Sposta in…» sul doppio dell'host, coi modelli del provider
//! Markdown vero: le due scritture insieme, i conflitti, i link che seguono.

use super::*;

use fub_abi::format::ParseContext;
use fub_abi::traits::{VaultRead, VaultWrite};
use fub_abi::FormatProvider;
use fub_sdk::testing::MemoryHost;
use serde_json::json;

fn model(doc: &str, source: &str) -> DocumentModel {
    fub_format_markdown::MarkdownProvider::new()
        .parse(&source.into(), &ParseContext::obsidian(doc))
        .expect("si legge")
}

/// Un vault di note col loro modello vero.
fn vault(notes: &[(&str, &str)]) -> MemoryHost {
    notes.iter().fold(MemoryHost::new(), |host, (doc, source)| {
        host.with_document(doc, source)
            .with_model(doc, model(doc, source))
    })
}

fn text(host: &MemoryHost, doc: &str) -> String {
    host.read_document(&DocId::new(doc)).unwrap()
}

/// I byte `[inizio, fine]` della prima occorrenza di `block` in `source`.
fn at(source: &str, block: &str) -> serde_json::Value {
    let start = source.find(block).expect("il blocco c'è");
    json!([start, start + block.len()])
}

fn invoke(
    host: &mut MemoryHost,
    args: serde_json::Value,
    mode: InvokeMode,
) -> Result<CommandOutcome, PluginError> {
    let spec = CoreCommands::specs()
        .into_iter()
        .find(|s| s.id == NOTES_BLOCK_MOVE)
        .expect("comando dichiarato");
    spec.validate_args(&args)?;
    CoreCommands.invoke(NOTES_BLOCK_MOVE, args, mode, host)
}

fn apply(host: &mut MemoryHost, args: serde_json::Value) -> CommandOutcome {
    invoke(host, args, InvokeMode::Apply).expect("si sposta")
}

/// Esegue l'annullamento come il kernel: i passi in ordine, ognuno sulla sua
/// base.
fn undo(host: &mut MemoryHost, outcome: &CommandOutcome) {
    let undo = outcome.undo.as_ref().expect("si annulla");
    for step in &undo.steps {
        match step {
            UndoStep::Edit(edit) => {
                host.apply_edit(&edit.doc, edit.edit.clone())
                    .expect("si rimette");
            }
            other => panic!("passo inatteso {other:?}"),
        }
    }
}

fn notify_key(outcome: &CommandOutcome) -> String {
    match outcome.notify.as_ref().expect("una frase") {
        Text::Message(message) => message.key.clone(),
        other => panic!("una frase del catalogo, arrivata {other:?}"),
    }
}

const SOURCE: &str =
    "# Riunione\n\nPrimo punto.\n\nDa spostare, con **grassetto**.\n\nUltimo punto.\n";
const DEST: &str = "# Progetto\n\nIntro.\n\n## Idee\n\nUna idea.\n\n## Fine\n\nChiusa.\n";

#[test]
fn move_block_goes_to_the_end_and_leaves_a_link() {
    let mut host = vault(&[("Riunione.md", SOURCE), ("Progetto.md", DEST)]);
    let block = "Da spostare, con **grassetto**.";
    let outcome = apply(
        &mut host,
        json!({ "doc": "Riunione.md", "at": at(SOURCE, block), "text": block, "to": "Progetto.md" }),
    );
    assert_eq!(
        text(&host, "Progetto.md"),
        format!("{DEST}\n{block}\n"),
        "in fondo, dopo una riga vuota"
    );
    assert_eq!(
        text(&host, "Riunione.md"),
        "# Riunione\n\nPrimo punto.\n\n[[Progetto]]\n\nUltimo punto.\n"
    );
    assert_eq!(notify_key(&outcome), "done.block_move.end.link");

    undo(&mut host, &outcome);
    assert_eq!(
        text(&host, "Riunione.md"),
        SOURCE,
        "l'annulla rimette la partenza"
    );
    assert_eq!(text(&host, "Progetto.md"), DEST, "e l'arrivo, in un passo");
}

#[test]
fn move_block_lands_at_the_end_of_a_section() {
    let mut host = vault(&[("Riunione.md", SOURCE), ("Progetto.md", DEST)]);
    let block = "Primo punto.";
    apply(
        &mut host,
        json!({ "doc": "Riunione.md", "at": at(SOURCE, block), "to": "Progetto.md", "heading": "idee", "leave": "none" }),
    );
    assert_eq!(
        text(&host, "Progetto.md"),
        "# Progetto\n\nIntro.\n\n## Idee\n\nUna idea.\n\nPrimo punto.\n\n## Fine\n\nChiusa.\n"
    );
    assert_eq!(
        text(&host, "Riunione.md"),
        "# Riunione\n\nDa spostare, con **grassetto**.\n\nUltimo punto.\n",
        "niente al suo posto, e nessuna riga vuota doppia"
    );
}

#[test]
fn move_block_leaving_nothing_at_the_end_of_the_note_trims_the_blank_line() {
    let mut host = vault(&[("Riunione.md", SOURCE), ("Progetto.md", DEST)]);
    let block = "Ultimo punto.";
    apply(
        &mut host,
        json!({ "doc": "Riunione.md", "at": at(SOURCE, block), "to": "Progetto.md", "leave": "none" }),
    );
    assert_eq!(
        text(&host, "Riunione.md"),
        "# Riunione\n\nPrimo punto.\n\nDa spostare, con **grassetto**.\n"
    );
}

#[test]
fn move_block_embed_gives_the_block_an_id() {
    let mut host = vault(&[("Riunione.md", SOURCE), ("Progetto.md", DEST)]);
    let block = "Primo punto.";
    apply(
        &mut host,
        json!({ "doc": "Riunione.md", "at": at(SOURCE, block), "to": "Progetto.md", "leave": "embed" }),
    );
    let dest = text(&host, "Progetto.md");
    let line = dest.lines().last().unwrap();
    let id = line
        .strip_prefix("Primo punto. ^")
        .unwrap_or_else(|| panic!("l'id in coda alla riga: {line}"));
    assert_eq!(id.len(), 6);
    assert!(
        text(&host, "Riunione.md").contains(&format!("\n![[Progetto#^{id}]]\n")),
        "la trasclusione nomina l'id nuovo: {}",
        text(&host, "Riunione.md")
    );
}

#[test]
fn move_block_keeps_its_id_and_links_follow_the_new_note() {
    let source = "Testo con id. ^abc123\n\nRimanda a [[#^abc123]] e a [[Riunione#^abc123|qui]].\n";
    let other = "Vedi [[Riunione#^abc123]] e [[Riunione]].\n";
    let mut host = vault(&[
        ("Riunione.md", source),
        ("Progetto.md", DEST),
        ("Altro.md", other),
    ])
    .with_backlink("Riunione.md", &["Altro.md"]);
    let block = "Testo con id. ^abc123";
    let outcome = apply(
        &mut host,
        json!({ "doc": "Riunione.md", "at": at(source, block), "to": "Progetto.md" }),
    );
    assert!(text(&host, "Progetto.md").ends_with("\nTesto con id. ^abc123\n"));
    assert_eq!(
        text(&host, "Riunione.md"),
        "[[Progetto#^abc123]]\n\nRimanda a [[Progetto#^abc123]] e a [[Progetto#^abc123|qui]].\n",
        "il link lasciato nomina il blocco, e i link della nota lo seguono"
    );
    assert_eq!(
        text(&host, "Altro.md"),
        "Vedi [[Progetto#^abc123]] e [[Riunione]].\n",
        "un'altra nota segue il blocco; il link alla nota resta"
    );

    undo(&mut host, &outcome);
    assert_eq!(text(&host, "Riunione.md"), source);
    assert_eq!(text(&host, "Altro.md"), other);
    assert_eq!(text(&host, "Progetto.md"), DEST);
}

#[test]
fn move_block_a_heading_takes_its_links_along() {
    let source = "## Sezione\n\nRimanda a [[#Sezione]].\n";
    let mut host = vault(&[("Riunione.md", source), ("Progetto.md", DEST)]);
    apply(
        &mut host,
        json!({ "doc": "Riunione.md", "at": at(source, "## Sezione"), "to": "Progetto.md", "leave": "none" }),
    );
    assert_eq!(
        text(&host, "Riunione.md"),
        "Rimanda a [[Progetto#Sezione]].\n"
    );
}

#[test]
fn move_block_markdown_links_follow_like_the_wiki_ones() {
    let part =
        "## Sezione\n\n[qui](#sezione), [su](#Resto), [nota](Riunione.md#sezione)\n\nTesto ^b1";
    let source = format!("[a](#sezione), [b](Riunione.md#^b1), [c](#Resto)\n\n{part}\n\n# Resto\n");
    let other = "[a](../note/Riunione.md#sezione \"t\"), [b](/note/Riunione.md#%5Eb1), [c](../note/Riunione.md#Resto), [d](../note/Riunione.md)\n";
    let (from, to, third) = (
        "note/Riunione.md",
        "archivio/Il Progetto.md",
        "altre/Terza.md",
    );
    let mut host =
        vault(&[(from, &source), (to, "Arrivo.\n"), (third, other)]).with_backlink(from, &[third]);
    let outcome = apply(
        &mut host,
        json!({ "doc": from, "at": at(&source, part), "to": to, "leave": "none" }),
    );
    assert_eq!(
        text(&host, to),
        "Arrivo.\n\n## Sezione\n\n[qui](#sezione), [su](../note/Riunione.md#Resto), [nota](#sezione)\n\nTesto ^b1\n"
    );
    assert_eq!(
        text(&host, from),
        "[a](../archivio/Il%20Progetto.md#sezione), [b](../archivio/Il%20Progetto.md#^b1), [c](#Resto)\n\n# Resto\n"
    );
    assert_eq!(
        text(&host, third),
        "[a](../archivio/Il%20Progetto.md#sezione \"t\"), [b](/archivio/Il%20Progetto.md#%5Eb1), [c](../note/Riunione.md#Resto), [d](../note/Riunione.md)\n"
    );
    undo(&mut host, &outcome);
    assert_eq!(text(&host, from), source);
    assert_eq!(text(&host, third), other);
}

#[test]
fn move_block_relative_links_are_rewritten_from_the_new_folder() {
    let part = "[x](Altra.md) [y](/note/Altra.md#Capo) [z](manca.md) [w](https://a.it) [r][rif] [![i](Altra.md)](Altra.md)";
    let source = format!("{part}\n\nResto.\n");
    let notes = [
        ("note/Riunione.md", source.as_str()),
        ("note/Altra.md", "# Capo\n"),
        ("note/Vicina.md", "Qui.\n"),
        ("archivio/Progetto.md", "Arrivo.\n"),
    ];
    for (to, expected) in [
        (
            "archivio/Progetto.md",
            part.replace("(Altra.md)", "(../note/Altra.md)"),
        ),
        ("note/Vicina.md", part.to_string()),
    ] {
        let mut host = vault(&notes);
        apply(
            &mut host,
            json!({ "doc": "note/Riunione.md", "at": at(&source, part), "to": to, "leave": "none" }),
        );
        assert!(
            text(&host, to).ends_with(&format!("\n\n{expected}\n")),
            "{to}: {}",
            text(&host, to)
        );
    }
}

#[test]
fn move_block_several_blocks_move_together() {
    let mut host = vault(&[("Riunione.md", SOURCE), ("Progetto.md", DEST)]);
    let block = "Primo punto.\n\nDa spostare, con **grassetto**.";
    let error = invoke(
        &mut host,
        json!({ "doc": "Riunione.md", "at": at(SOURCE, block), "to": "Progetto.md", "leave": "embed" }),
        InvokeMode::Apply,
    )
    .unwrap_err();
    assert!(
        matches!(error, PluginError::BadArgs(_)),
        "una trasclusione è di un blocco: {error:?}"
    );
    apply(
        &mut host,
        json!({ "doc": "Riunione.md", "at": at(SOURCE, block), "to": "Progetto.md" }),
    );
    assert!(text(&host, "Progetto.md").ends_with(&format!("\n\n{block}\n")));
    assert_eq!(
        text(&host, "Riunione.md"),
        "# Riunione\n\n[[Progetto]]\n\nUltimo punto.\n"
    );
}

#[test]
fn move_block_a_list_item_keeps_its_bullet_and_joins_the_list() {
    let source = "- uno\n- [ ] due\n  - figlio\n- tre\n";
    let dest = "Lista:\n\n- a\n- b\n";
    let mut host = vault(&[("Riunione.md", source), ("Progetto.md", dest)]);
    let block = "- [ ] due\n  - figlio";
    apply(
        &mut host,
        json!({ "doc": "Riunione.md", "at": at(source, block), "to": "Progetto.md" }),
    );
    assert_eq!(
        text(&host, "Progetto.md"),
        "Lista:\n\n- a\n- b\n- [ ] due\n  - figlio\n"
    );
    assert_eq!(text(&host, "Riunione.md"), "- uno\n- [[Progetto]]\n- tre\n");
}

#[test]
fn move_block_a_nested_item_loses_its_indent() {
    let source = "- uno\n  - figlio\n    con seguito\n";
    let mut host = vault(&[("Riunione.md", source), ("Progetto.md", "")]);
    let block = "  - figlio\n    con seguito";
    apply(
        &mut host,
        json!({ "doc": "Riunione.md", "at": at(source, block), "to": "Progetto.md", "leave": "none" }),
    );
    assert_eq!(text(&host, "Progetto.md"), "- figlio\n  con seguito\n");
    assert_eq!(text(&host, "Riunione.md"), "- uno\n");
}

#[test]
fn move_block_writes_the_target_line_endings() {
    let dest = "Uno.\r\n";
    let mut host = vault(&[("Riunione.md", SOURCE), ("Progetto.md", dest)]);
    let block = "Primo punto.";
    apply(
        &mut host,
        json!({ "doc": "Riunione.md", "at": at(SOURCE, block), "to": "Progetto.md" }),
    );
    assert_eq!(text(&host, "Progetto.md"), "Uno.\r\n\r\nPrimo punto.\r\n");
}

#[test]
fn move_block_inside_the_same_note() {
    let mut host = vault(&[("Riunione.md", SOURCE)]);
    let block = "Primo punto.";
    let outcome = apply(
        &mut host,
        json!({ "doc": "Riunione.md", "at": at(SOURCE, block), "to": "Riunione.md" }),
    );
    assert_eq!(
        text(&host, "Riunione.md"),
        "# Riunione\n\nDa spostare, con **grassetto**.\n\nUltimo punto.\n\nPrimo punto.\n"
    );
    assert_eq!(notify_key(&outcome), "done.block_move.here.end");
    undo(&mut host, &outcome);
    assert_eq!(text(&host, "Riunione.md"), SOURCE);
}

#[test]
fn move_block_inside_the_same_note_under_an_earlier_heading() {
    let mut host = vault(&[("Progetto.md", DEST)]);
    // Dallo spazio comandi si scrive il titolo com'è, non il suo slug.
    apply(
        &mut host,
        json!({ "doc": "Progetto.md", "at": at(DEST, "Chiusa."), "to": "Progetto.md", "heading": "Idee" }),
    );
    assert_eq!(
        text(&host, "Progetto.md"),
        "# Progetto\n\nIntro.\n\n## Idee\n\nUna idea.\n\nChiusa.\n\n## Fine\n"
    );
}

#[test]
fn move_block_a_heading_cannot_go_under_itself() {
    let mut host = vault(&[("Progetto.md", DEST)]);
    let error = invoke(
        &mut host,
        json!({ "doc": "Progetto.md", "at": at(DEST, "## Idee\n\nUna idea."), "to": "Progetto.md", "heading": "idee" }),
        InvokeMode::Apply,
    )
    .unwrap_err();
    assert!(matches!(error, PluginError::BadArgs(_)), "{error:?}");
    assert_eq!(text(&host, "Progetto.md"), DEST);
}

#[test]
fn move_block_a_changed_source_moves_nothing() {
    let mut host = vault(&[("Riunione.md", SOURCE), ("Progetto.md", DEST)]);
    let error = invoke(
        &mut host,
        json!({ "doc": "Riunione.md", "at": at(SOURCE, "Primo punto."), "text": "Primo punto, cambiato", "to": "Progetto.md" }),
        InvokeMode::Apply,
    )
    .unwrap_err();
    assert!(matches!(error, PluginError::Conflict(_)), "{error:?}");
    assert_eq!(text(&host, "Riunione.md"), SOURCE);
    assert_eq!(text(&host, "Progetto.md"), DEST);
}

#[test]
fn move_block_a_target_changed_from_outside_is_never_overwritten() {
    let host = vault(&[("Riunione.md", SOURCE), ("Progetto.md", DEST)]);
    let request = Request {
        doc: DocId::new("Riunione.md"),
        to: DocId::new("Progetto.md"),
        heading: None,
        leave: Leave::Link,
    };
    let from = read(&host, &request.doc).unwrap();
    let start = SOURCE.find("Primo punto.").unwrap();
    let planned = plan_move(&host, &request, from, (start, start + "Primo punto.".len())).unwrap();
    // Fra il piano e la scrittura qualcuno scrive l'arrivo.
    let changed = format!("{DEST}Scritto da fuori.\n");
    let mut host = host.with_document("Progetto.md", &changed);
    let failure = planned.plan.apply(&mut host).unwrap_err();
    assert!(matches!(
        PluginError::from(failure),
        PluginError::Conflict(_)
    ));
    assert_eq!(
        text(&host, "Progetto.md"),
        changed,
        "l'arrivo resta quello di fuori"
    );
    assert_eq!(
        text(&host, "Riunione.md"),
        SOURCE,
        "e la partenza non si tocca"
    );
}

#[test]
fn move_block_dry_run_writes_nothing() {
    let mut host = vault(&[("Riunione.md", SOURCE), ("Progetto.md", DEST)]);
    let outcome = invoke(
        &mut host,
        json!({ "doc": "Riunione.md", "at": at(SOURCE, "Primo punto."), "to": "Progetto.md" }),
        InvokeMode::DryRun,
    )
    .unwrap();
    let CommandEffect::Plan(plan) = outcome.effect else {
        panic!("un piano atteso")
    };
    assert_eq!(plan.edits.len(), 2, "due note, due modifiche");
    assert_eq!(text(&host, "Riunione.md"), SOURCE);
    assert_eq!(text(&host, "Progetto.md"), DEST);
}

#[test]
fn move_block_from_the_palette_takes_the_block_at_the_caret() {
    let mut host = vault(&[("Riunione.md", SOURCE), ("Progetto.md", DEST)]);
    host.set_active(Some("Riunione.md"));
    host.set_caret(Some(SOURCE.find("Primo").unwrap() + 3));
    apply(&mut host, json!({ "to": "Progetto.md", "leave": "none" }));
    assert!(text(&host, "Progetto.md").ends_with("\n\nPrimo punto.\n"));
    host.set_caret(None);
    let error = invoke(&mut host, json!({ "to": "Progetto.md" }), InvokeMode::Apply).unwrap_err();
    assert!(
        matches!(error, PluginError::BadArgs(_)),
        "buffer sporco: {error:?}"
    );
}

#[test]
fn move_block_refuses_a_range_that_is_not_whole_lines() {
    let mut host = vault(&[("Riunione.md", SOURCE), ("Progetto.md", DEST)]);
    let start = SOURCE.find("punto").unwrap();
    let error = invoke(
        &mut host,
        json!({ "doc": "Riunione.md", "at": [start, start + 5], "to": "Progetto.md" }),
        InvokeMode::Apply,
    )
    .unwrap_err();
    assert!(matches!(error, PluginError::BadArgs(_)), "{error:?}");
}

/// Il segno d'ordine dei byte in testa al file è del file, non del primo
/// blocco: il blocco si trova, si sposta da solo, e il segno resta dov'è.
#[test]
fn move_block_the_first_block_leaves_the_byte_order_mark_behind() {
    for (source, left) in [
        ("\u{feff}Solo.\n", "\u{feff}"),
        ("\u{feff}Uno.\n\nDue.\n", "\u{feff}Due.\n"),
    ] {
        let end = source.find('\n').unwrap();
        for start in [None, Some(0), Some(3)] {
            let mut host = vault(&[("Riunione.md", source), ("Progetto.md", DEST)]);
            host.set_active(Some("Riunione.md"));
            host.set_caret(Some(4));
            let mut args = json!({ "to": "Progetto.md", "leave": "none" });
            if let Some(start) = start {
                args["at"] = json!([start, end]);
            }
            apply(&mut host, args);
            assert_eq!(text(&host, "Riunione.md"), left);
            assert_eq!(
                text(&host, "Progetto.md"),
                format!("{DEST}\n{}\n", &source[3..end])
            );
        }
    }
}

#[test]
fn move_block_rules_on_text() {
    assert_eq!(line_range("a\nbc\n", 2, 5), Some((2, 4)));
    assert_eq!(line_range("a\nbc\n", 3, 5), None);
    assert_eq!(item_prefix("  1. [ ] x"), Some("  1. "));
    assert_eq!(item_prefix("-x"), None);
    assert_eq!(insertion("", 0, "x", None), "x\n");
    assert_eq!(insertion("a", 1, "x", None), "\n\nx\n");
    assert_eq!(insertion("a\n\n", 3, "x", None), "x\n");
    assert_eq!(insertion("a\n\n# b\n", 3, "x", None), "x\n\n");
    assert_eq!(
        with_id("- a\n  b\n  - c", "id0001", IdPlace::Lines { lines: 2 }),
        "- a\n  b ^id0001\n  - c"
    );
    assert_eq!(
        with_id("```\nx\n```", "id0001", IdPlace::OwnLine),
        "```\nx\n```\n\n^id0001"
    );
    assert_eq!(end_of_lines("- a  \r\n  b\r\n", 1), 3);
    assert_eq!(end_of_lines("- a", 5), 3);
}

/// **I link interni del blocco spostato puntano ancora dove puntavano.** Si
/// copiavano uguali: `[[#Titolo]]` e `[[#^id]]` della nota di partenza, nella
/// nota d'arrivo, nominavano un titolo o un blocco dell'arrivo (o niente).
/// Diventano `[[Riunione#…]]`; quelli che nominano ciò che si sposta col
/// blocco restano com'erano, e un `[[Riunione#…]]` verso ciò che si sposta
/// segue il blocco.
#[test]
fn move_block_internal_links_keep_pointing_at_the_source_note() {
    let source = "## Contesto\n\nUn fatto. ^fatto\n\n## Da spostare\n\nVedi [[#Contesto]], ![[#^fatto]], [[#^qui|qui]], [[#Da spostare]] e [[Riunione#^qui]]. ^qui\n";
    let mut host = vault(&[("Riunione.md", source), ("Progetto.md", DEST)]);
    let block = "## Da spostare\n\nVedi [[#Contesto]], ![[#^fatto]], [[#^qui|qui]], [[#Da spostare]] e [[Riunione#^qui]]. ^qui";
    let outcome = apply(
        &mut host,
        json!({ "doc": "Riunione.md", "at": at(source, block), "text": block, "to": "Progetto.md", "leave": "none" }),
    );
    assert_eq!(
        text(&host, "Progetto.md"),
        format!(
            "{DEST}\n## Da spostare\n\nVedi [[Riunione#Contesto]], ![[Riunione#^fatto]], [[#^qui|qui]], [[#Da spostare]] e [[Progetto#^qui]]. ^qui\n"
        )
    );
    assert_eq!(
        text(&host, "Riunione.md"),
        "## Contesto\n\nUn fatto. ^fatto\n"
    );
    undo(&mut host, &outcome);
    assert_eq!(text(&host, "Riunione.md"), source);
    assert_eq!(text(&host, "Progetto.md"), DEST);
}

/// Le specie di blocco il cui `^id` sta su una riga sua, e il blocco che le
/// precede: è lui che riceverebbe l'id se restasse indietro.
const OWN_LINE_ID: [(&str, &str); 6] = [
    ("la tabella", "| a | b |\n| --- | --- |\n| 1 | 2 |"),
    ("il codice", "```\ncodice\n```"),
    ("la citazione", "> citata"),
    ("la riga", "---"),
    ("il paragrafo", "Testo qualunque."),
    ("l'elenco di una voce", "- sola"),
];

/// Il `^id` su una riga sua è del blocco: lo segue, e i link delle altre note
/// con lui. Rimasto indietro sarebbe del paragrafo di sopra, e i link
/// porterebbero lì.
#[test]
fn move_block_from_the_caret_takes_the_id_on_its_own_line() {
    for (what, block) in OWN_LINE_ID {
        for eol in ["\n", "\r\n"] {
            let source = format!("Prima.\n\n{block}\n\n^mio\n\nDopo.\n").replace('\n', eol);
            let other = "Vedi [[Riunione#^mio]].\n";
            let notes = [
                ("Riunione.md", source.as_str()),
                ("Progetto.md", DEST),
                ("Altra.md", other),
            ];
            let start = source.find(&block.replace('\n', eol)).unwrap();
            // Il cursore nel blocco, o sulla riga dell'id.
            for caret in [start + 1, source.find("^mio").unwrap() + 2] {
                let mut host = vault(&notes).with_backlink("Riunione.md", &["Altra.md"]);
                host.set_active(Some("Riunione.md"));
                host.set_caret(Some(caret));
                let outcome = apply(&mut host, json!({ "to": "Progetto.md", "leave": "none" }));
                assert_eq!(
                    text(&host, "Riunione.md"),
                    format!("Prima.{eol}{eol}Dopo.{eol}"),
                    "{what}: l'id non resta alla nota"
                );
                assert_eq!(
                    text(&host, "Progetto.md"),
                    format!("{DEST}\n{block}\n\n^mio\n"),
                    "{what}: l'id arriva col blocco"
                );
                assert_eq!(text(&host, "Altra.md"), "Vedi [[Progetto#^mio]].\n");
                undo(&mut host, &outcome);
                assert_eq!(text(&host, "Riunione.md"), source, "{what}");
                assert_eq!(text(&host, "Progetto.md"), DEST, "{what}");
                assert_eq!(text(&host, "Altra.md"), other, "{what}");
            }
        }
    }
}

/// Lo stesso quando l'intervallo lo dà chi chiama e si ferma al blocco; la
/// trasclusione lasciata al suo posto nomina quell'id, non uno nuovo.
#[test]
fn move_block_a_given_range_takes_its_id_line_too() {
    let table = OWN_LINE_ID[0].1;
    let source = format!("Prima.\n\n{table}\n\n^mio\n\nDopo.\n");
    let mut host = vault(&[("Riunione.md", &source), ("Progetto.md", DEST)]);
    apply(
        &mut host,
        json!({ "doc": "Riunione.md", "at": at(&source, table), "text": table, "to": "Progetto.md", "leave": "embed" }),
    );
    assert_eq!(
        text(&host, "Riunione.md"),
        "Prima.\n\n![[Progetto#^mio]]\n\nDopo.\n"
    );
    assert_eq!(
        text(&host, "Progetto.md"),
        format!("{DEST}\n{table}\n\n^mio\n")
    );
}

/// L'id di un elenco è dell'elenco: una sua voce che se ne va lo lascia dov'è.
#[test]
fn move_block_an_item_leaves_the_id_of_its_list() {
    let source = "Prima.\n\n- una\n- due\n\n^elenco\n";
    for item in ["una", "due"] {
        let mut host = vault(&[("Riunione.md", source), ("Progetto.md", DEST)]);
        host.set_active(Some("Riunione.md"));
        host.set_caret(Some(source.find(item).unwrap()));
        apply(&mut host, json!({ "to": "Progetto.md", "leave": "none" }));
        assert_eq!(
            text(&host, "Progetto.md"),
            format!("{DEST}\n- {item}\n"),
            "la voce da sola"
        );
        let left = text(&host, "Riunione.md");
        assert!(left.ends_with("\n\n^elenco\n"), "{left}");
    }
}

/// Un blocco rientrato prende il suo id come gli altri: lo span del modello
/// comincia dopo il rientro, l'intervallo a inizio riga.
#[test]
fn move_block_an_indented_block_takes_its_id_line_too() {
    for (block, moved) in [(" > cit", "> cit"), ("    codice", "    codice")] {
        let source = format!("Prima.\n\n{block}\n\n^mio\n\nDopo.\n");
        let mut host = vault(&[("Riunione.md", &source), ("Progetto.md", DEST)]);
        let outcome = apply(
            &mut host,
            json!({ "doc": "Riunione.md", "at": at(&source, block), "text": block, "to": "Progetto.md", "leave": "none" }),
        );
        assert_eq!(text(&host, "Riunione.md"), "Prima.\n\nDopo.\n", "{block}");
        let there = text(&host, "Progetto.md");
        assert!(there.contains(moved), "{there}");
        assert!(there.ends_with("\n\n^mio\n"), "{there}");
        undo(&mut host, &outcome);
        assert_eq!(text(&host, "Riunione.md"), source);
    }
}

/// Tutti gli id scritti da soli sotto un blocco vanno con lui: uno rimasto
/// passerebbe al blocco di sopra. Vale dal blocco e da ognuna di quelle righe.
#[test]
fn move_block_every_id_line_below_the_block_goes_along() {
    for (block, ids) in [
        ("> cit", "^mio\n\n^due"),
        ("Testo ^uno", "^mio"),
        ("Testo ^uno", "^mio\n\n^due"),
        ("# Titolo", "^mio"),
    ] {
        let source = format!("Prima.\n\n{block}\n\n{ids}\n\nDopo.\n");
        let mut carets = vec![source.find(block).unwrap() + 1];
        carets.extend(source.match_indices('^').map(|(at, _)| at + 1));
        for caret in carets {
            let mut host = vault(&[("Riunione.md", &source), ("Progetto.md", DEST)]);
            host.set_active(Some("Riunione.md"));
            host.set_caret(Some(caret));
            apply(&mut host, json!({ "to": "Progetto.md", "leave": "none" }));
            assert_eq!(
                text(&host, "Riunione.md"),
                "Prima.\n\nDopo.\n",
                "{source:?} da {caret}"
            );
            assert_eq!(
                text(&host, "Progetto.md"),
                format!("{DEST}\n{block}\n\n{ids}\n")
            );
        }
    }
    // È sempre un blocco solo: la trasclusione nomina il suo primo id.
    let source = "Prima.\n\n> cit\n\n^mio\n\n^due\n";
    let mut host = vault(&[("Riunione.md", source), ("Progetto.md", DEST)]);
    apply(
        &mut host,
        json!({ "doc": "Riunione.md", "at": at(source, "> cit"), "to": "Progetto.md", "leave": "embed" }),
    );
    assert_eq!(text(&host, "Riunione.md"), "Prima.\n\n![[Progetto#^mio]]\n");
    // Una voce lascia all'elenco tutti i suoi.
    let source = "Prima.\n\n- una\n- due\n\n^mio\n\n^due\n";
    let mut host = vault(&[("Riunione.md", source), ("Progetto.md", DEST)]);
    apply(
        &mut host,
        json!({ "doc": "Riunione.md", "at": at(source, "- due"), "to": "Progetto.md", "leave": "none" }),
    );
    assert_eq!(text(&host, "Progetto.md"), format!("{DEST}\n- due\n"));
}

/// Una selezione più vecchia della nota non nomina più il suo blocco: si
/// rifiuta, e niente si scrive.
#[test]
fn move_block_a_selection_older_than_the_note_is_refused() {
    for (start, chosen) in [(8, "Vecchio"), (400, "Vecchio"), (400, "")] {
        let source = "Prima.\n\nSecondo.\n";
        let mut host = vault(&[("Riunione.md", source), ("Progetto.md", DEST)]);
        host.set_active(Some("Riunione.md"));
        host.set_selection(start, chosen);
        let error = invoke(&mut host, json!({ "to": "Progetto.md" }), InvokeMode::Apply)
            .expect_err("la nota è cambiata");
        let PluginError::Conflict(Text::Message(message)) = &error else {
            panic!("{error:?}");
        };
        assert_eq!(message.key, E_BLOCK_CHANGED);
        assert_eq!(text(&host, "Riunione.md"), source);
        assert_eq!(text(&host, "Progetto.md"), DEST);
    }
}

/// Una riga di soli spazi sotto l'ultima voce non è sua: resta fra l'elenco e
/// il suo id, che non si attacca alla voce di sopra, e non arriva di là.
#[test]
fn move_block_an_item_leaves_the_blank_line_before_the_id_of_its_list() {
    let source = "- a\n- b\n \n^l\n";
    for (leave, stays, arrives) in [
        ("none", "- a\n \n^l\n", "- b\n"),
        ("link", "- a\n- [[Progetto]]\n \n^l\n", "- b\n"),
        ("embed", "", ""),
    ] {
        for block in [None, Some("- b"), Some("- b\n "), Some("- b\n \n")] {
            let mut host = vault(&[("Riunione.md", source), ("Progetto.md", DEST)]);
            host.set_active(Some("Riunione.md"));
            host.set_caret(Some(source.find("- b").unwrap() + 2));
            let mut args = json!({ "to": "Progetto.md", "leave": leave });
            if let Some(block) = block {
                args["at"] = at(source, block);
                args["text"] = json!(block);
            }
            let outcome = apply(&mut host, args);
            let (here, there) = (text(&host, "Riunione.md"), text(&host, "Progetto.md"));
            if leave == "embed" {
                // L'id nuovo è della voce, quello dell'elenco resta dov'era.
                let id = there.trim_end().rsplit_once(" ^").expect("un id").1;
                assert_eq!(there, format!("{DEST}\n- b ^{id}\n"), "{block:?}");
                assert_eq!(here, format!("- a\n- ![[Progetto#^{id}]]\n \n^l\n"));
            } else {
                assert_eq!(here, stays, "{leave} {block:?}");
                assert_eq!(there, format!("{DEST}\n{arrives}"), "{leave} {block:?}");
            }
            undo(&mut host, &outcome);
            assert_eq!(text(&host, "Riunione.md"), source);
        }
    }
}

/// Dal cursore un blocco rientrato si trova da ogni punto della sua riga, il
/// rientro compreso, e in testa alla nota anche da prima del segno d'ordine
/// dei byte. Il codice rientrato resta codice: il rientro va con lui.
#[test]
fn move_block_the_caret_finds_an_indented_block_and_the_one_after_the_bom() {
    for (source, block, moved, left) in [
        (
            "Prima.\n\n    codice\n\nDopo.\n",
            "    codice",
            "    codice",
            "Prima.\n\nDopo.\n",
        ),
        (
            "Prima.\n\n > cit\n\nDopo.\n",
            " > cit",
            "> cit",
            "Prima.\n\nDopo.\n",
        ),
        (
            "Prima.\n\n  Testo\n\nDopo.\n",
            "  Testo",
            "Testo",
            "Prima.\n\nDopo.\n",
        ),
        ("Prima.\n\n - a\n - b\n", " - a", "- a", "Prima.\n\n - b\n"),
        ("Prima.\n\n - a\n - b\n", " - b", "- b", "Prima.\n\n - a\n"),
        (
            "\u{feff}Uno.\n\nDue.\n",
            "\u{feff}Uno.",
            "Uno.",
            "\u{feff}Due.\n",
        ),
        (
            "\u{feff}  Uno.\n\nDue.\n",
            "\u{feff}  Uno.",
            "Uno.",
            "\u{feff}Due.\n",
        ),
    ] {
        let start = source.find(block).unwrap();
        for caret in (start..=start + block.len()).filter(|&at| source.is_char_boundary(at)) {
            let mut host = vault(&[("Riunione.md", source), ("Progetto.md", DEST)]);
            host.set_active(Some("Riunione.md"));
            host.set_caret(Some(caret));
            let outcome = invoke(
                &mut host,
                json!({ "to": "Progetto.md", "leave": "none" }),
                InvokeMode::Apply,
            )
            .unwrap_or_else(|error| panic!("{source:?} da {caret}: {error:?}"));
            assert_eq!(text(&host, "Riunione.md"), left, "{source:?} da {caret}");
            assert_eq!(
                text(&host, "Progetto.md"),
                format!("{DEST}\n{moved}\n"),
                "{source:?} da {caret}"
            );
            undo(&mut host, &outcome);
            assert_eq!(text(&host, "Riunione.md"), source);
        }
    }
}

/// L'id di una voce figlia è suo: trascludere la voce madre non prende `^abc`,
/// ma dà un id nuovo al testo della madre e lascia la figlia com'era.
#[test]
fn an_embed_of_the_parent_does_not_take_the_child_id() {
    let source = "- madre\n  - figlia ^abc\n\nFine.\n";
    let mut host = vault(&[("Riunione.md", source), ("Progetto.md", DEST)]);
    let block = "- madre\n  - figlia ^abc";
    apply(
        &mut host,
        json!({ "doc": "Riunione.md", "at": at(source, block), "text": block, "to": "Progetto.md", "leave": "embed" }),
    );
    let dest = text(&host, "Progetto.md");
    let parent_line = dest
        .lines()
        .find(|line| line.starts_with("- madre ^"))
        .unwrap_or_else(|| panic!("la madre col suo id: {dest}"));
    let id = parent_line
        .strip_prefix("- madre ^")
        .expect("id della madre");
    assert_eq!(id.len(), 6, "{parent_line}");
    assert_ne!(id, "abc");
    assert!(
        dest.lines().any(|line| line == "  - figlia ^abc"),
        "la figlia resta com'era: {dest}"
    );
    let left = text(&host, "Riunione.md");
    assert!(
        left.contains(&format!("![[Progetto#^{id}]]")),
        "la trasclusione nomina la madre: {left}"
    );
    assert!(
        !left.contains("^abc"),
        "la trasclusione non prende l'id della figlia: {left}"
    );
}

/// Una voce seguita da un recinto di codice riceve l'id sul proprio testo,
/// così la chiusura del recinto resta pulita.
#[test]
fn an_embed_of_an_item_with_a_fence_keeps_the_fence_closed() {
    let source = "- Una voce\n  ```\n  codice\n  ```\n\nFine.\n";
    let mut host = vault(&[("Riunione.md", source), ("Progetto.md", DEST)]);
    let block = "- Una voce\n  ```\n  codice\n  ```";
    apply(
        &mut host,
        json!({ "doc": "Riunione.md", "at": at(source, block), "text": block, "to": "Progetto.md", "leave": "embed" }),
    );
    let dest = text(&host, "Progetto.md");
    assert!(
        dest.contains("\n  ```\n  codice\n  ```"),
        "il recinto resta chiuso: {dest}"
    );
    assert!(
        !dest.lines().any(|line| line.starts_with("  ``` ^")),
        "l'id non finisce sulla chiusura del recinto: {dest}"
    );
}

/// L'id di un paragrafo dentro una citazione appartiene al paragrafo, non
/// alla citazione intera.
#[test]
fn a_quote_does_not_take_the_id_of_a_paragraph_inside_it() {
    let source = "> uno ^abc\n>\n> due\n\nFine.\n";
    let mut host = vault(&[("Riunione.md", source), ("Progetto.md", DEST)]);
    let block = "> uno ^abc\n>\n> due";
    apply(
        &mut host,
        json!({ "doc": "Riunione.md", "at": at(source, block), "text": block, "to": "Progetto.md", "leave": "embed" }),
    );
    let left = text(&host, "Riunione.md");
    assert!(
        left.contains("![[Progetto#^"),
        "resta la trasclusione della citazione: {left}"
    );
    assert!(
        !left.contains("^abc"),
        "la trasclusione non prende l'id del paragrafo interno: {left}"
    );
}

/// La trasclusione riusa l'id su riga propria sotto un titolo o sotto un
/// elenco di una voce sola, senza scriverne un secondo.
#[test]
fn move_block_an_embed_reuses_the_id_below_a_heading_or_a_single_item() {
    for (block, embed) in [
        ("# Titolo", "![[Progetto#^mio]]"),
        ("- sola", "- ![[Progetto#^mio]]"),
    ] {
        let source = format!("Prima.\n\n{block}\n\n^mio\n\nDopo.\n");
        let mut host = vault(&[("Riunione.md", &source), ("Progetto.md", DEST)]);
        apply(
            &mut host,
            json!({ "doc": "Riunione.md", "at": at(&source, block), "text": block, "to": "Progetto.md", "leave": "embed" }),
        );
        assert_eq!(
            text(&host, "Riunione.md"),
            format!("Prima.\n\n{embed}\n\nDopo.\n"),
            "{block}: la trasclusione riusa ^mio"
        );
        let dest = text(&host, "Progetto.md");
        assert_eq!(
            dest.matches("^mio").count(),
            1,
            "{block}: ^mio una volta sola: {dest}"
        );
        assert_eq!(
            dest.matches('^').count(),
            1,
            "{block}: nessun altro ^: {dest}"
        );
    }
}

/// Un titolo sottolineato che si sposta lasciando la trasclusione prende l'id
/// sul suo testo, e resta un titolo.
#[test]
fn move_block_an_embed_of_an_underlined_heading_keeps_it_a_heading() {
    let source = "Prima.\n\nTitolo\n===\n\nDopo.\n";
    let mut host = vault(&[("Riunione.md", source), ("Progetto.md", DEST)]);
    apply(
        &mut host,
        json!({ "doc": "Riunione.md", "at": at(source, "Titolo\n==="), "to": "Progetto.md", "leave": "embed" }),
    );
    let dest = text(&host, "Progetto.md");
    let id = dest
        .strip_suffix("\n===\n")
        .and_then(|head| head.rsplit_once("\nTitolo ^"))
        .map(|(_, id)| id.to_string())
        .unwrap_or_else(|| panic!("l'id in coda al testo: {dest}"));
    assert!(text(&host, "Riunione.md").contains(&format!("![[Progetto#^{id}]]")));
    assert!(model("Progetto.md", &dest)
        .anchors
        .iter()
        .any(|a| a.id == id));
}

/// Un codice rientrato resta un codice anche sotto un elenco o una nota a piè
/// di pagina, che lo prenderebbero come loro testo: arriva fra due recinti, con
/// le stesse righe. Altrove tiene il suo rientro.
#[test]
fn move_block_an_indented_code_below_a_list_stays_code() {
    let block = "    uno ```\n\n      due\n\ttre";
    let code_of = |source: &str| {
        let body = model("Progetto.md", source).body;
        body.into_iter()
            .filter_map(|block| match block {
                Block::CodeBlock { code, .. } => Some(code.trim_end().replace("\r\n", "\n")),
                _ => None,
            })
            .collect::<Vec<_>>()
    };
    for (dest, fenced) in [
        ("- a\n- b\n", true),
        ("Testo[^1].\n\n[^1]: nota\n", true),
        ("1. a\r\n", true),
        ("Voce\n\n: testo\n", true),
        ("- a\n\nTesto.\n", false),
        ("", false),
    ] {
        for leave in ["none", "embed"] {
            let source = format!("Prima.\n\n{block}\n\nDopo.\n");
            let mut host = vault(&[("Riunione.md", &source), ("Progetto.md", dest)]);
            let outcome = apply(
                &mut host,
                json!({ "doc": "Riunione.md", "at": at(&source, block), "text": block, "to": "Progetto.md", "leave": leave }),
            );
            let there = text(&host, "Progetto.md");
            assert!(there.starts_with(dest), "{there:?}");
            assert_eq!(code_of(&there), ["uno ```\n\n  due\ntre"], "{there:?}");
            assert_eq!(there.contains("````"), fenced, "{there:?}");
            undo(&mut host, &outcome);
            assert_eq!(text(&host, "Progetto.md"), dest);
        }
    }
    // Nella stessa nota conta ciò che resta sopra il punto d'arrivo.
    let source = format!("# A\n\n- a\n\n# B\n\n{block}\n\nDopo.\n");
    let mut host = vault(&[("Riunione.md", &source)]);
    apply(
        &mut host,
        json!({ "doc": "Riunione.md", "at": at(&source, block), "text": block, "to": "Riunione.md", "heading": "a", "leave": "none" }),
    );
    let there = text(&host, "Riunione.md");
    assert_eq!(code_of(&there), ["uno ```\n\n  due\ntre"], "{there:?}");
    let source = format!("- a\n\nTesto.\n\n{block}\n\n- z\n");
    let mut host = vault(&[("Riunione.md", &source)]);
    apply(
        &mut host,
        json!({ "doc": "Riunione.md", "at": at(&source, block), "text": block, "to": "Riunione.md", "leave": "none" }),
    );
    let there = text(&host, "Riunione.md");
    assert_eq!(code_of(&there), ["uno ```\n\n  due\ntre"], "{there:?}");
}

/// Sposta `block` da `Riunione.md` a `Progetto.md` e dice come restano le due
/// note; l'annulla le rimette com'erano.
fn move_with_notes(
    source: &str,
    dest: &str,
    block: &str,
    extra: serde_json::Value,
) -> (String, String) {
    let mut host = vault(&[("Riunione.md", source), ("Progetto.md", dest)]);
    let mut args = json!({ "doc": "Riunione.md", "at": at(source, block), "text": block, "to": "Progetto.md" });
    for (key, value) in extra.as_object().unwrap() {
        args[key] = value.clone();
    }
    let outcome = apply(&mut host, args);
    let after = (text(&host, "Riunione.md"), text(&host, "Progetto.md"));
    undo(&mut host, &outcome);
    assert_eq!(text(&host, "Riunione.md"), source);
    assert_eq!(text(&host, "Progetto.md"), dest);
    after
}

#[test]
fn move_block_takes_its_footnotes_along() {
    let source = "Resta[^b].\n\nVa[^a] e[^b].\n\n[^a]: nota a, vedi[^c]\n[^b]: nota b\n[^c]: nota c, [[#Capo]]\n\n# Capo\n\nFine.\n";
    let (from, to) = move_with_notes(
        source,
        "Intro.\n",
        "Va[^a] e[^b].",
        json!({"leave": "none"}),
    );
    assert_eq!(from, "Resta[^b].\n\n[^b]: nota b\n\n# Capo\n\nFine.\n");
    assert_eq!(
        to,
        "Intro.\n\nVa[^a] e[^b].\n\n[^a]: nota a, vedi[^c]\n\n[^b]: nota b\n\n[^c]: nota c, [[Riunione#Capo]]\n"
    );
}

#[test]
fn move_block_renames_a_footnote_the_target_already_has() {
    let source = "Va[^1], [^2] e[^Fonte].\n\n[^1]: uno\n\n[^2]: due\n\n[^Fonte]: libro\n";
    let dest =
        "C'è[^1] e[^fonte].\n\n## Sotto\n\nQui.\n\n## Fine\n\n[^1]: altro\n\n[^fonte]: rivista\n";
    let (from, to) = move_with_notes(
        source,
        dest,
        "Va[^1], [^2] e[^Fonte].",
        json!({"heading": "sotto"}),
    );
    assert_eq!(from, "[[Progetto]]\n");
    assert_eq!(
        to,
        "C'è[^1] e[^fonte].\n\n## Sotto\n\nQui.\n\nVa[^3], [^2] e[^Fonte-2].\n\n## Fine\n\n[^1]: altro\n\n[^fonte]: rivista\n\n[^3]: uno\n\n[^2]: due\n\n[^Fonte-2]: libro\n"
    );
}

#[test]
fn move_block_reuses_the_same_footnote_and_keeps_one_still_cited() {
    // La stessa nota c'è già: non si scrive due volte.
    let source = "Resta[^1].\n\nVa[^1].\n\n[^1]: uno\n";
    let (from, to) = move_with_notes(
        source,
        "C'è[^1].\n\n[^1]: uno\n",
        "Va[^1].",
        json!({"leave": "none"}),
    );
    assert_eq!(from, "Resta[^1].\n\n[^1]: uno\n");
    assert_eq!(to, "C'è[^1].\n\n[^1]: uno\n\nVa[^1].\n");
    // La definizione sta nel blocco e la partenza la richiama ancora.
    let source = "Resta[^1].\r\n\r\n[^1]: uno\r\n\r\nFine.\r\n";
    let (from, to) = move_with_notes(source, "Intro.\n", "[^1]: uno", json!({}));
    assert_eq!(
        from,
        "Resta[^1].\r\n\r\n[[Progetto]]\r\n\r\n[^1]: uno\r\n\r\nFine.\r\n"
    );
    assert_eq!(to, "Intro.\n\n[^1]: uno\n");
}

#[test]
fn move_block_leaves_an_undefined_or_inline_footnote_as_it_is() {
    let source = "Va[^9] e ^[in linea].\n\nResta.\n";
    let (from, to) = move_with_notes(
        source,
        "C'è[^9].\n\n[^9]: nove\n",
        "Va[^9] e ^[in linea].",
        json!({"leave": "none"}),
    );
    assert_eq!(from, "Resta.\n");
    assert_eq!(to, "C'è[^9].\n\n[^9]: nove\n\nVa[^9] e ^[in linea].\n");
}

/// Un codice, un commento o un `<pre>` non chiusi finiscono con la nota: ciò
/// che arriva in fondo non deve diventare loro.
#[test]
fn what_lands_after_an_open_block_stays_out_of_it() {
    for (target, closed) in [
        (
            "Intro.\n\n~~~js\ncodice\n",
            "Intro.\n\n~~~js\ncodice\n~~~\n",
        ),
        ("~~~~\ncodice\n~~~", "~~~~\ncodice\n~~~\n~~~~\n"),
        ("```\ncodice\n", "```\ncodice\n```\n"),
        ("```", "```\n```\n"),
        ("<!-- nota\n\ndue\n", "<!-- nota\n\ndue\n-->\n"),
        ("<PRE>\na\n", "<PRE>\na\n</pre>\n"),
        ("~~~\r\ncodice\r\n", "~~~\r\ncodice\r\n~~~\r\n"),
        // Già chiusi, o chiusi da sé: niente da aggiungere.
        ("~~~\ncodice\n~~~\n", "~~~\ncodice\n~~~\n"),
        ("<!-- nota -->\n", "<!-- nota -->\n"),
        ("- ~~~\n  codice\n", "- ~~~\n  codice\n"),
        ("> ~~~\n> codice\n", "> ~~~\n> codice\n"),
        ("testo\n\n    ~~~\n", "testo\n\n    ~~~\n"),
    ] {
        let mut host = vault(&[("Riunione.md", SOURCE), ("Progetto.md", target)]);
        let block = "Primo punto.";
        let outcome = apply(
            &mut host,
            json!({ "doc": "Riunione.md", "at": at(SOURCE, block), "to": "Progetto.md", "leave": "none" }),
        );
        let eol = if target.contains('\r') { "\r\n" } else { "\n" };
        assert_eq!(
            text(&host, "Progetto.md"),
            format!("{closed}{eol}{block}{eol}"),
            "{target:?}"
        );
        undo(&mut host, &outcome);
        assert_eq!(text(&host, "Progetto.md"), target);
    }
}

#[test]
fn an_open_block_is_closed_before_what_follows_it() {
    let source = "Uno.\n\n~~~\ncodice\n";
    let block = "~~~\ncodice\n";
    // Sotto un titolo, con un'altra sezione dopo.
    let mut host = vault(&[("Riunione.md", source), ("Progetto.md", DEST)]);
    apply(
        &mut host,
        json!({ "doc": "Riunione.md", "at": at(source, block), "to": "Progetto.md", "heading": "idee", "leave": "none" }),
    );
    assert_eq!(
        text(&host, "Progetto.md"),
        DEST.replace("Una idea.\n", "Una idea.\n\n~~~\ncodice\n~~~\n")
    );
    // In fondo resta com'era; con l'id dell'incorporamento no.
    let mut host = vault(&[("Riunione.md", source), ("Progetto.md", "A\n")]);
    apply(
        &mut host,
        json!({ "doc": "Riunione.md", "at": at(source, block), "to": "Progetto.md", "leave": "none" }),
    );
    assert_eq!(text(&host, "Progetto.md"), "A\n\n~~~\ncodice\n");
    let mut host = vault(&[("Riunione.md", source), ("Progetto.md", "A\n")]);
    apply(
        &mut host,
        json!({ "doc": "Riunione.md", "at": at(source, block), "to": "Progetto.md", "leave": "embed" }),
    );
    let after = text(&host, "Progetto.md");
    assert!(after.starts_with("A\n\n~~~\ncodice\n~~~\n\n^"), "{after:?}");
}

#[test]
fn an_open_block_and_its_own_note_keep_their_blocks_apart() {
    // Un blocco scende sotto il codice aperto in fondo.
    let source = "# A\n\nUno.\n\n# B\n\n~~~\ncodice\n";
    let mut host = vault(&[("Nota.md", source)]);
    let outcome = apply(
        &mut host,
        json!({ "doc": "Nota.md", "at": at(source, "Uno."), "to": "Nota.md" }),
    );
    assert_eq!(
        text(&host, "Nota.md"),
        "# A\n\n# B\n\n~~~\ncodice\n~~~\n\nUno.\n"
    );
    undo(&mut host, &outcome);
    assert_eq!(text(&host, "Nota.md"), source);
    // Il codice aperto sale sopra un'altra sezione.
    apply(
        &mut host,
        json!({ "doc": "Nota.md", "at": at(source, "~~~\ncodice\n"), "to": "Nota.md", "heading": "a" }),
    );
    let after = text(&host, "Nota.md");
    assert!(
        after.starts_with("# A\n\nUno.\n\n~~~\ncodice\n~~~\n\n# B\n"),
        "{after:?}"
    );
}
