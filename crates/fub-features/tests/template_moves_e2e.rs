#![cfg(all(feature = "template", feature = "commands"))]
//! **Unire ed estrarre spostano testo fra note**: un annulla lo rimette tutto,
//! e nessun collegamento finisce su un'altra nota o su niente.

use camino::Utf8PathBuf;
use fub_abi::command::{CommandEffect, CommandOutcome, InvokeMode};
use fub_abi::event::Actor;
use fub_abi::model::{DocId, Span};
use fub_abi::session::{SelectionSet, ViewContext};
use fub_abi::traits::PluginManifest;
use fub_features::{
    CoreCommands, TemplateCommands, COMMANDS_ID, NOTES_EXTRACT, NOTES_MERGE, TEMPLATE_ID,
    VAULT_UNDO,
};
use fub_format_markdown::MarkdownProvider;
use fub_kernel::{FormatRegistry, Workspace};
use serde_json::{json, Value};

struct Vault {
    _dir: tempfile::TempDir,
    root: Utf8PathBuf,
}

impl Vault {
    fn with(notes: &[(&str, &str)]) -> (Self, Workspace) {
        let dir = tempfile::tempdir().expect("tempdir");
        let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("utf8");
        for (rel, body) in notes {
            let path = root.join(rel);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, body).unwrap();
        }
        let mut registry = FormatRegistry::new();
        registry
            .register(MarkdownProvider::boxed())
            .expect("nessun conflitto di estensioni");
        let mut ws = Workspace::new(&root, registry).expect("l'apertura del vault riesce");
        let mut template = PluginManifest::core(TEMPLATE_ID, TEMPLATE_ID)
            .speaking("it", fub_features::template::catalog());
        template.settings = TemplateCommands::settings();
        ws.register_plugin(template, fub_kernel::Trust::Core)
            .expect("dichiarato");
        ws.register_plugin(
            PluginManifest::core(COMMANDS_ID, COMMANDS_ID)
                .speaking("it", fub_features::commands::catalog()),
            fub_kernel::Trust::Core,
        )
        .expect("dichiarato");
        ws.register_command_provider(TEMPLATE_ID, Box::new(TemplateCommands))
            .expect("comandi");
        ws.register_command_provider(COMMANDS_ID, Box::new(CoreCommands))
            .expect("comandi di base");
        ws.reindex().expect("reindex");
        (Vault { _dir: dir, root }, ws)
    }

    fn read(&self, rel: &str) -> String {
        std::fs::read_to_string(self.root.join(rel)).unwrap_or_else(|e| panic!("{rel}: {e}"))
    }
}

fn run(ws: &mut Workspace, command: &str, args: Value) -> Result<(), fub_abi::PluginError> {
    ws.invoke_command(command, args, InvokeMode::Apply, Actor::User)
        .map(|outcome| {
            let failures = outcome.partial.map(|partial| partial.failures);
            assert!(failures.is_none_or(|f| f.is_empty()), "{command}");
        })
}

/// Seleziona `part` in `doc`, che contiene `source`.
fn select(ws: &mut Workspace, doc: &str, source: &str, part: &str) {
    let at = source.find(part).expect("la selezione sta nella nota");
    ws.set_active_context(Some(
        ViewContext::new("main")
            .with_doc(Some(DocId::new(doc)))
            .with_selections(Some(SelectionSet::anchored(
                Span::new(at, at + part.len()),
                part,
            ))),
    ));
}

/// Il testo che la simulazione promette per `rel`, che oggi contiene `now`.
fn foreseen(outcome: &CommandOutcome, rel: &str, now: &str) -> String {
    let CommandEffect::Plan(plan) = &outcome.effect else {
        panic!("una simulazione dà un piano: {:?}", outcome.effect);
    };
    let mut edits: Vec<_> = plan
        .edits
        .iter()
        .filter(|edit| edit.doc.as_str() == rel)
        .flat_map(|edit| &edit.edit.edits)
        .collect();
    edits.sort_by_key(|edit| std::cmp::Reverse(edit.span.start));
    let mut text = now.to_string();
    for edit in edits {
        text.replace_range(edit.span.start..edit.span.end, &edit.text);
    }
    text
}

/// La sorgente che ne cita un'altra riceve il cambio di link e poi va nel
/// cestino: l'annullo ne rimette il testo dopo averla ripescata, e tutte le
/// note tornano com'erano.
#[test]
fn undoing_a_merge_restores_a_source_that_cited_another_one() {
    let notes = [
        ("a.md", "A cita [[b]]"),
        ("b.md", "B cita [[a]]"),
        ("into.md", "T"),
        ("lettore.md", "Vedi [[a]] e [[b]]"),
    ];
    for mode in ["append", "prepend"] {
        let (vault, mut ws) = Vault::with(&notes);
        run(
            &mut ws,
            NOTES_MERGE,
            json!({ "from": ["a.md", "b.md"], "into": "into.md", "mode": mode }),
        )
        .expect("unione");
        assert_eq!(vault.read("lettore.md"), "Vedi [[into]] e [[into]]");
        run(&mut ws, VAULT_UNDO, Value::Null).expect("annulla");
        for (rel, body) in notes {
            assert_eq!(vault.read(rel), body, "{mode}: {rel}");
        }
    }
}

/// La stessa nota nominata due volte entra una volta sola.
#[test]
fn a_source_named_twice_is_merged_once() {
    let (vault, mut ws) = Vault::with(&[("a.md", "A"), ("into.md", "T")]);
    run(
        &mut ws,
        NOTES_MERGE,
        json!({ "from": ["a.md", "a.md"], "into": "into.md" }),
    )
    .expect("unione");
    assert_eq!(vault.read("into.md"), "T\n\nA");
}

/// Un collegamento relativo apre ancora lo stesso file anche quando il testo
/// passa in un'altra cartella, unendo ed estraendo; gli altri restano com'erano.
#[test]
fn a_relative_link_still_opens_its_file_from_another_folder() {
    for (body, expected) in [
        ("Vedi [dati](./dati.pdf)", "Vedi [dati](../A/dati.pdf)"),
        (
            "Vedi [alt](altra.md#Capo)",
            "Vedi [alt](../A/altra.md#Capo)",
        ),
        (
            "Vedi ![](foto/io%20qui.png)",
            "Vedi ![](../A/foto/io%20qui.png)",
        ),
        ("Vedi [arrivo](../B/into.md)", "Vedi [arrivo](into.md)"),
        (
            "Vedi [dati][d].\n\n[d]: dati.pdf \"Conti\"",
            "Vedi [dati][d].\n\n[d]: ../A/dati.pdf \"Conti\"",
        ),
        ("Vedi [radice](/A/dati.pdf)", "Vedi [radice](/A/dati.pdf)"),
        ("Vedi [sito](https://fub.it)", "Vedi [sito](https://fub.it)"),
        (
            "Vedi ![](https://fub.it/a.png)",
            "Vedi ![](https://fub.it/a.png)",
        ),
        ("Vedi [capo](#capo)", "Vedi [capo](#capo)"),
        // Già morto in `A`: non c'è niente da perdere.
        ("Vedi [manca](./solo-b.pdf)", "Vedi [manca](./solo-b.pdf)"),
        ("Vedi [[altra]]", "Vedi [[altra]]"),
    ] {
        let notes = [
            ("A/nota.md", body),
            ("A/altra.md", "# Capo"),
            ("A/dati.pdf", "%PDF-1.7\n"),
            ("A/foto/io qui.png", "png"),
            ("B/solo-b.pdf", "%PDF-1.7\n"),
            ("B/into.md", "T"),
        ];
        let (vault, mut ws) = Vault::with(&notes);
        run(
            &mut ws,
            NOTES_MERGE,
            json!({ "from": ["A/nota.md"], "into": "B/into.md" }),
        )
        .expect(body);
        assert_eq!(vault.read("B/into.md"), format!("T\n\n{expected}"));

        let (vault, mut ws) = Vault::with(&notes);
        select(&mut ws, "A/nota.md", body, body);
        run(&mut ws, NOTES_EXTRACT, json!({ "name": "B/estratta" })).expect(body);
        // Il titolo non viene via con la selezione: il punto resta nella nota.
        let expected = expected.replace("(#capo)", "(../A/nota.md#capo)");
        assert_eq!(vault.read("B/estratta.md"), expected);
    }
}

/// Un percorso scritto con un escape non si ritrova nel sorgente: il gesto si
/// ferma prima di toccare qualcosa.
#[test]
fn a_relative_link_that_cannot_be_rewritten_stops_the_move() {
    let body = "Vedi [dati](dati\\_miei.pdf)";
    let (vault, mut ws) = Vault::with(&[
        ("A/nota.md", body),
        ("A/dati_miei.pdf", "%PDF-1.7\n"),
        ("B/into.md", "T"),
    ]);
    run(
        &mut ws,
        NOTES_MERGE,
        json!({ "from": ["A/nota.md"], "into": "B/into.md" }),
    )
    .expect_err("unione");
    select(&mut ws, "A/nota.md", body, body);
    run(&mut ws, NOTES_EXTRACT, json!({ "name": "B/estratta" })).expect_err("estrazione");
    assert_eq!(vault.read("A/nota.md"), body);
    assert_eq!(vault.read("B/into.md"), "T");
    assert!(!vault.root.join("B/estratta.md").exists());
}

/// Le note unite si nominano fra loro coi percorsi della loro cartella: i link
/// finiscono sulla nota che le contiene, e la simulazione mostra quel testo.
#[test]
fn merged_notes_that_link_each_other_by_path_end_on_the_destination() {
    for mode in ["append", "prepend"] {
        for trash in [true, false] {
            let (vault, mut ws) = Vault::with(&[
                ("A/uno.md", "Uno: [due](due.md), [sé](uno.md#Capo)."),
                ("A/due.md", "Due: [uno](uno.md), [[uno]], [tre](tre.md)."),
                ("A/tre.md", "Tre."),
                ("B/into.md", "T"),
            ]);
            let args = json!({
                "from": ["A/uno.md", "A/due.md"], "into": "B/into.md", "mode": mode, "trash": trash,
            });
            let planned = ws
                .invoke_command(NOTES_MERGE, args.clone(), InvokeMode::DryRun, Actor::User)
                .expect("simulazione");
            let foreseen = foreseen(&planned, "B/into.md", "T");
            run(&mut ws, NOTES_MERGE, args).expect("unione");
            let text = vault.read("B/into.md");
            assert_eq!(foreseen, text, "{mode}, {trash}");
            let (uno, due, head) = if trash {
                ("into.md", "into.md", "into.md#Capo")
            } else {
                ("../A/uno.md", "../A/due.md", "../A/uno.md#Capo")
            };
            for link in [
                format!("[due]({due})"),
                format!("[sé]({head})"),
                format!("[uno]({uno})"),
                "[tre](../A/tre.md)".to_string(),
            ] {
                assert!(text.contains(&link), "{mode}, {trash}: {link} in {text}");
            }
        }
    }
}

/// Con un'omonima in un'altra cartella, il collegamento lasciato al posto della
/// selezione porta alla nota appena estratta.
#[test]
fn the_link_left_by_an_extraction_opens_the_new_note() {
    let source = "Prima. Da spostare. Dopo.";
    let (vault, mut ws) = Vault::with(&[("Idea.md", "un'altra"), ("Sotto/nota.md", source)]);
    select(&mut ws, "Sotto/nota.md", source, "Da spostare.");
    run(&mut ws, NOTES_EXTRACT, json!({ "name": "Sotto/Idea" })).expect("estrazione");
    assert_eq!(vault.read("Sotto/Idea.md"), "Da spostare.");
    let model = ws.read_model(&DocId::new("Sotto/nota.md")).unwrap();
    let Ok(fub_abi::traits::IndexResult::Resolved(Some(found))) =
        ws.query_index(fub_abi::traits::IndexQuery::Resolve {
            target: model.links[0].target.clone(),
            from: Some(DocId::new("Sotto/nota.md")),
        })
    else {
        panic!("il collegamento porta da qualche parte: {:?}", model.links)
    };
    assert_eq!(
        found.doc.as_str(),
        "Sotto/Idea.md",
        "{}",
        vault.read("Sotto/nota.md")
    );
}
