#![cfg(all(feature = "template", feature = "properties", feature = "commands"))]
//! Estrarre una selezione in una nota nuova, attraverso il kernel vero: ciò che
//! il testo porta con sé e i link che lo seguono, da questa nota e dalle altre.

use crate::template_e2e::Vault;
use fub_abi::command::{CommandEffect, CommandOutcome, InvokeMode};
use fub_abi::event::Actor;
use fub_abi::model::{DocId, Span};
use fub_abi::session::{SelectionSet, ViewContext};
use fub_features::{NOTES_EXTRACT, VAULT_UNDO};
use fub_kernel::Workspace;

/// Estrae `selected` da `source`: l'esito e il vault dopo.
fn extracting_part(
    vault: &Vault,
    (doc, source, selected): (&str, &str, &str),
    args: serde_json::Value,
    mode: InvokeMode,
) -> (Workspace, CommandOutcome) {
    vault.put(doc, source);
    let mut ws = vault.open_with_properties();
    let at = source.find(selected).expect("la selezione");
    ws.set_active_context(Some(
        ViewContext::new("main")
            .with_doc(Some(DocId::new(doc)))
            .with_selections(Some(SelectionSet::anchored(
                Span::new(at, at + selected.len()),
                selected,
            ))),
    ));
    let outcome = ws
        .invoke_command(NOTES_EXTRACT, args, mode, Actor::User)
        .expect("l'estrazione");
    (ws, outcome)
}

fn source_of(ws: &Workspace, doc: &str) -> String {
    ws.read_source(&DocId::new(doc)).unwrap()
}

#[test]
fn an_extracted_text_takes_its_footnotes_along() {
    let vault = Vault::new();
    let source =
        "Resta[^2].\n\nVa via[^1] e pure[^2].\n\nFine.\n\n[^1]: Sola.\n\n[^2]: Di tutti.\n";
    let (mut ws, _) = extracting_part(
        &vault,
        ("madre.md", source, "Va via[^1] e pure[^2]."),
        serde_json::json!({"name": "figlia"}),
        InvokeMode::Apply,
    );
    assert_eq!(
        source_of(&ws, "figlia.md"),
        "Va via[^1] e pure[^2].\n\n[^1]: Sola.\n\n[^2]: Di tutti."
    );
    // La nota che nessun altro richiama se ne va, quella che serve ancora resta.
    assert_eq!(
        source_of(&ws, "madre.md"),
        "Resta[^2].\n\n[[figlia]]\n\nFine.\n\n[^2]: Di tutti.\n"
    );
    ws.invoke_command(
        VAULT_UNDO,
        serde_json::Value::Null,
        InvokeMode::Apply,
        Actor::User,
    )
    .expect("un annullamento solo");
    assert_eq!(source_of(&ws, "madre.md"), source);
    assert!(!ws.documents().contains(&DocId::new("figlia.md")));
}

#[test]
fn a_definition_in_the_selection_stays_where_it_is_still_cited() {
    let vault = Vault::new();
    let (ws, _) = extracting_part(
        &vault,
        (
            "madre.md",
            "Resta[^1].\n\nVa[^1].\n\n[^1]: Nota.\n\nFine.\n",
            "Va[^1].\n\n[^1]: Nota.\n",
        ),
        serde_json::json!({"name": "figlia"}),
        InvokeMode::Apply,
    );
    assert_eq!(source_of(&ws, "figlia.md"), "Va[^1].\n\n[^1]: Nota.\n");
    assert_eq!(
        source_of(&ws, "madre.md"),
        "Resta[^1].\n\n[[figlia]]\n\n[^1]: Nota.\n\nFine.\n"
    );
}

#[test]
fn links_follow_an_extracted_heading() {
    let part = "## Capo\n\nVedi [[#Capo]], [[madre#Capo]], [[#Altro]] e ^b1\n";
    let source = format!("# Madre\n\n[[#Capo]] e [[#^b1|qui]]\n\n{part}\n## Altro\n");
    let elsewhere = "[[madre#Capo|il capo]], ![[madre#^b1]], [[madre#Altro]], [[madre]]\n";
    for replace in ["link", "none"] {
        let vault = Vault::new();
        vault.put("terza.md", elsewhere);
        let (mut ws, _) = extracting_part(
            &vault,
            ("madre.md", &source, part),
            serde_json::json!({"name": "figlia", "replace": replace}),
            InvokeMode::Apply,
        );
        assert_eq!(
            source_of(&ws, "figlia.md"),
            "## Capo\n\nVedi [[#Capo]], [[#Capo]], [[madre#Altro]] e ^b1\n"
        );
        let place = if replace == "link" {
            "[[figlia]]\n"
        } else {
            ""
        };
        assert_eq!(
            source_of(&ws, "madre.md"),
            format!("# Madre\n\n[[figlia#Capo]] e [[figlia#^b1|qui]]\n\n{place}\n## Altro\n")
        );
        assert_eq!(
            source_of(&ws, "terza.md"),
            "[[figlia#Capo|il capo]], ![[figlia#^b1]], [[madre#Altro]], [[madre]]\n"
        );
        ws.invoke_command(
            VAULT_UNDO,
            serde_json::Value::Null,
            InvokeMode::Apply,
            Actor::User,
        )
        .expect("un annullamento solo");
        assert_eq!(source_of(&ws, "madre.md"), source);
        assert_eq!(source_of(&ws, "terza.md"), elsewhere);
        assert!(!ws.documents().contains(&DocId::new("figlia.md")));
    }
}

#[test]
fn markdown_links_follow_an_extracted_heading() {
    let part = "## Capo\n\n[qui](#capo), [resta](#altro)\n";
    let source = format!("[su](#Capo)\n\n{part}\n## Altro\n");
    let vault = Vault::new();
    vault.put("terza.md", "[capo](madre.md#capo), [nota](madre.md)\n");
    let (ws, _) = extracting_part(
        &vault,
        ("madre.md", &source, part),
        serde_json::json!({"name": "Parti/figlia", "replace": "none"}),
        InvokeMode::Apply,
    );
    assert_eq!(
        source_of(&ws, "Parti/figlia.md"),
        "## Capo\n\n[qui](#capo), [resta](../madre.md#altro)\n"
    );
    assert_eq!(
        source_of(&ws, "madre.md"),
        "[su](Parti/figlia.md#Capo)\n\n\n## Altro\n"
    );
    assert_eq!(
        source_of(&ws, "terza.md"),
        "[capo](Parti/figlia.md#capo), [nota](madre.md)\n"
    );
}

#[test]
fn a_namesake_in_another_folder_links_back_by_path() {
    let vault = Vault::new();
    let (ws, _) = extracting_part(
        &vault,
        (
            "Idea.md",
            "## Altro\n\nvedi [[#Altro]]\n",
            "vedi [[#Altro]]",
        ),
        serde_json::json!({"name": "Progetti/Idea"}),
        InvokeMode::Apply,
    );
    let text = source_of(&ws, "Progetti/Idea.md");
    let page = text
        .strip_prefix("vedi [[")
        .and_then(|rest| rest.strip_suffix("#Altro]]"))
        .expect("un link alla partenza");
    assert_eq!(ws.resolve_link(page), Some(DocId::new("Idea.md")));
}

/// L'anteprima dice le stesse modifiche che «Applica» fa.
#[test]
fn the_plan_of_an_extraction_lists_every_note_it_edits() {
    let source = "[[#Capo]]\n\n## Capo\n\nTesto[^1]\n\n[^1]: Nota.\n";
    let run = |mode| {
        let vault = Vault::new();
        vault.put("terza.md", "[[madre#Capo]]\n");
        let (ws, outcome) = extracting_part(
            &vault,
            ("madre.md", source, "## Capo\n\nTesto[^1]"),
            serde_json::json!({"name": "figlia"}),
            mode,
        );
        (vault, ws, outcome)
    };
    let (_open, mut ws, outcome) = run(InvokeMode::DryRun);
    let CommandEffect::Plan(plan) = outcome.effect else {
        panic!("un piano: {:?}", outcome.effect);
    };
    assert_eq!(source_of(&ws, "madre.md"), source, "l'anteprima non scrive");
    for planned in plan.edits {
        ws.apply_edit(&planned.doc, planned.edit)
            .expect("applicabile");
    }
    let (_done, applied, _) = run(InvokeMode::Apply);
    for doc in ["madre.md", "terza.md"] {
        assert_eq!(source_of(&ws, doc), source_of(&applied, doc), "{doc}");
    }
}

#[test]
fn an_open_block_in_the_selection_is_closed_before_its_footnotes() {
    let vault = Vault::new();
    let source = "[^1]: Nota.\n\nVia[^1].\n\n~~~\ncodice";
    let (ws, _) = extracting_part(
        &vault,
        ("madre.md", source, "Via[^1].\n\n~~~\ncodice"),
        serde_json::json!({"name": "figlia"}),
        InvokeMode::Apply,
    );
    assert_eq!(
        source_of(&ws, "figlia.md"),
        "Via[^1].\n\n~~~\ncodice\n~~~\n\n[^1]: Nota."
    );
}
