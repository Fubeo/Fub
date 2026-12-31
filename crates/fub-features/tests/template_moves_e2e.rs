#![cfg(all(feature = "template", feature = "commands"))]
//! **Unire ed estrarre spostano testo fra note**: un annulla lo rimette tutto,
//! e nessun collegamento finisce su un'altra nota o su niente.

use camino::Utf8PathBuf;
use fub_abi::command::InvokeMode;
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

/// Un collegamento relativo che da un'altra cartella non apre più lo stesso
/// file ferma l'unione prima che tocchi qualcosa; gli altri passano.
#[test]
fn a_relative_link_does_not_break_silently_in_another_folder() {
    for (body, refused) in [
        ("Vedi [dati](./dati.pdf)", true),
        ("Vedi [altra](altra.md)", true),
        ("Vedi ![](./dati.pdf)", true),
        ("Vedi [radice](/A/dati.pdf)", false),
        ("Vedi [sito](https://fub.it)", false),
        ("Vedi [capo](#capo)", false),
        ("Vedi [manca](./manca.pdf)", false),
        // Già morto in `A`: non c'è niente da perdere.
        ("Vedi [manca](./solo-b.pdf)", false),
        ("Vedi [[altra]]", false),
    ] {
        let (vault, mut ws) = Vault::with(&[
            ("A/nota.md", body),
            ("A/altra.md", "altra"),
            ("A/dati.pdf", "%PDF-1.7\n"),
            ("B/solo-b.pdf", "%PDF-1.7\n"),
            ("B/into.md", "T"),
        ]);
        let merged = run(
            &mut ws,
            NOTES_MERGE,
            json!({ "from": ["A/nota.md"], "into": "B/into.md" }),
        );
        assert_eq!(merged.is_err(), refused, "{body}: {merged:?}");
        if refused {
            assert_eq!(vault.read("A/nota.md"), body);
            assert_eq!(vault.read("B/into.md"), "T");
        }
    }
}

/// Con un'omonima in un'altra cartella, il collegamento lasciato al posto della
/// selezione porta alla nota appena estratta.
#[test]
fn the_link_left_by_an_extraction_opens_the_new_note() {
    let source = "Prima. Da spostare. Dopo.";
    let (vault, mut ws) = Vault::with(&[("Idea.md", "un'altra"), ("Sotto/nota.md", source)]);
    let at = source.find("Da spostare.").unwrap();
    ws.set_active_context(Some(
        ViewContext::new("main")
            .with_doc(Some(DocId::new("Sotto/nota.md")))
            .with_selections(Some(SelectionSet::anchored(
                Span::new(at, at + "Da spostare.".len()),
                "Da spostare.",
            ))),
    ));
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
