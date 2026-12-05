// Il banco di questa feature vive con lei: senza la cargo feature `commands`
// il modulo non è compilato, e un test che lo nomina non avrebbe un soggetto.
#![cfg(feature = "commands")]
//! **La rinomina dice quanti link ha aggiornato**, attraverso il kernel vero.
//!
//! `note.rename` porta l'effetto `fub.note.renamed` con `links`: i
//! riferimenti che nominavano la nota e che sono stati riscritti, nel corpo
//! di più note (wikilink, incorporamenti, link Markdown, il link a sé) e nelle
//! proprietà. Un link per alias non si riscrive e non si conta; i link che la
//! nota ha verso altri, ri-basati da uno spostamento, non la nominano e non si
//! contano. Una rinomina che fallisce non porta un conto: l'errore resta
//! tipato.

use camino::Utf8PathBuf;
use fub_abi::command::{CommandEffect, CommandOutcome, InvokeMode};
use fub_abi::event::Actor;
use fub_abi::model::DocId;
use fub_abi::PluginError;
use fub_features::{CoreCommands, COMMANDS_ID, NOTES_RENAME};
use fub_format_markdown::MarkdownProvider;
use fub_kernel::{FormatRegistry, Workspace};

struct Vault {
    _dir: tempfile::TempDir,
    root: Utf8PathBuf,
}

impl Vault {
    fn with(files: &[(&str, &str)]) -> Self {
        let dir = tempfile::tempdir().expect("tempdir");
        let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("utf8");
        for (rel, body) in files {
            let path = root.join(rel);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, body).unwrap();
        }
        Vault { _dir: dir, root }
    }

    fn open(&self) -> Workspace {
        let mut registry = FormatRegistry::new();
        registry
            .register(MarkdownProvider::boxed())
            .expect("nessun conflitto di estensioni");
        let mut ws = Workspace::new(&self.root, registry).expect("l'apertura del vault riesce");
        ws.register_plugin(
            fub_abi::traits::PluginManifest::core(COMMANDS_ID, COMMANDS_ID)
                .speaking("it", fub_features::commands::catalog()),
            fub_kernel::Trust::Core,
        )
        .expect("dichiarato");
        ws.register_command_provider(COMMANDS_ID, Box::new(CoreCommands))
            .expect("registrato");
        ws.reindex().expect("reindex");
        ws
    }

    fn read(&self, rel: &str) -> String {
        std::fs::read_to_string(self.root.join(rel)).unwrap()
    }
}

fn rename(ws: &mut Workspace, doc: &str, to: &str) -> Result<CommandOutcome, PluginError> {
    ws.invoke_command(
        NOTES_RENAME,
        serde_json::json!({ "doc": doc, "to": to }),
        InvokeMode::Apply,
        Actor::User,
    )
}

/// Il payload di `fub.note.renamed`; l'effetto deve esserci.
fn renamed(outcome: &CommandOutcome) -> &serde_json::Value {
    match &outcome.effect {
        CommandEffect::Custom { ns, payload } if ns == "fub.note.renamed" => payload,
        other => panic!("atteso l'effetto fub.note.renamed, arrivato {other:?}"),
    }
}

const PROGETTO: &str =
    "---\naliases: [PGS]\n---\n\n# Progetto\n\nTorna a [[Progetto]]. Vedi [l'altra](Altro.md).\n";
// Quattro riferimenti nel corpo: due wikilink, un incorporamento, un link
// Markdown per percorso.
const DIARIO: &str =
    "Oggi [[Progetto]] e ancora [[Progetto#Fasi|le fasi]].\n\n![[Progetto]]\n\nVia [file](Progetto.md).\n";
// Uno per nome, uno per alias che resta com'è.
const VERBALE: &str = "Visto [[Progetto]], detto anche [[PGS]].\n";
// Uno in una proprietà.
const SCHEDA: &str = "---\nprogetto: \"[[Progetto]]\"\n---\n\nNiente nel corpo.\n";
const ALTRO: &str = "# Altro\n";

fn vault() -> Vault {
    Vault::with(&[
        ("Progetto.md", PROGETTO),
        ("Diario.md", DIARIO),
        ("Riunioni/Verbale.md", VERBALE),
        ("Schede/Scheda.md", SCHEDA),
        ("Altro.md", ALTRO),
    ])
}

#[test]
fn the_count_is_the_links_rewritten_across_notes_embeds_and_properties() {
    let vault = vault();
    let mut ws = vault.open();

    let outcome = rename(&mut ws, "Progetto.md", "Archivio/Piano.md").expect("rinominata");
    let payload = renamed(&outcome);
    assert_eq!(payload["from"], "Progetto.md");
    assert_eq!(payload["to"], "Archivio/Piano.md");

    // Ciò che è stato riscritto davvero.
    let diario = vault.read("Diario.md");
    assert_eq!(diario.matches("[[Piano").count(), 3, "{diario}");
    assert!(diario.contains("](Archivio/Piano.md)"), "{diario}");
    let verbale = vault.read("Riunioni/Verbale.md");
    assert!(verbale.contains("[[Piano]]"), "{verbale}");
    assert!(verbale.contains("[[PGS]]"), "l'alias resta: {verbale}");
    let scheda = vault.read("Schede/Scheda.md");
    assert!(scheda.contains("[[Piano]]"), "{scheda}");
    let piano = vault.read("Archivio/Piano.md");
    assert!(piano.contains("[[Piano]]"), "il link a sé: {piano}");
    assert!(piano.contains("](../Altro.md)"), "ri-basato: {piano}");

    // Diario 4, Verbale 1, Scheda 1, il link a sé 1. Non l'alias, non il link
    // verso Altro.md che la mossa ha ri-basato.
    assert_eq!(payload["links"], 7, "{payload}");
}

#[test]
fn a_note_nobody_names_counts_zero() {
    let vault = vault();
    let mut ws = vault.open();

    let outcome = rename(&mut ws, "Altro.md", "Diverso.md").expect("rinominata");
    // Altro.md è nominata solo dal link Markdown di Progetto.md.
    assert_eq!(renamed(&outcome)["links"], 1);

    let outcome = rename(&mut ws, "Diverso.md", "Ancora.md").expect("rinominata");
    assert_eq!(renamed(&outcome)["links"], 1);

    let solitaria = Vault::with(&[("Sola.md", "# Sola\n")]);
    let mut ws = solitaria.open();
    let outcome = rename(&mut ws, "Sola.md", "Sola2.md").expect("rinominata");
    assert_eq!(renamed(&outcome)["links"], 0);
}

#[test]
fn a_failed_rename_has_no_count_and_a_typed_error() {
    let vault = vault();
    let mut ws = vault.open();

    let error = rename(&mut ws, "Progetto.md", "Altro.md").expect_err("il nome è preso");
    assert!(
        matches!(error, PluginError::AlreadyExists(_)),
        "errore tipato, arrivato {error:?}"
    );
    // Niente è stato riscritto.
    assert_eq!(vault.read("Diario.md"), DIARIO);
}

#[test]
fn the_kernel_reports_the_links_it_rewrote() {
    let vault = vault();
    let mut ws = vault.open();

    // Il kernel conta il corpo; le proprietà le riscrive il comando.
    let report = ws
        .rename_document(&DocId::new("Progetto.md"), &DocId::new("Piano.md"))
        .expect("rinominata");
    assert_eq!(report.links_rewritten, Some(6));

    let same = ws
        .rename_document(&DocId::new("Piano.md"), &DocId::new("Piano.md"))
        .expect("niente da fare");
    assert_eq!(same.links_rewritten, Some(0));
}
