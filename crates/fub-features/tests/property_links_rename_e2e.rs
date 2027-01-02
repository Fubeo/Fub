// Il banco di questa feature vive con lei: senza la cargo feature `commands`
// il modulo non è compilato, e un test che lo nomina non avrebbe un soggetto.
#![cfg(feature = "commands")]
//! **I collegamenti nelle proprietà** seguono la nota rinominata, attraverso
//! il kernel vero (IMP-2805).
//!
//! La rinomina del kernel riscrive i link del corpo; quelli del frontmatter
//! (`progetto: "[[Progetto Gestione Scorte]]"`) non sono archi del grafo, e li
//! riscrivono i comandi che spostano note. Il banco prova che arrivano col
//! nome nuovo, con titolo, alias e virgolette com'erano; che un link per alias
//! resta; che la prova a vuoto li mette nel piano senza scrivere; e che
//! l'annullamento li rimette come stavano.

use camino::Utf8PathBuf;
use fub_abi::command::{CommandEffect, InvokeMode};
use fub_abi::event::Actor;
use fub_abi::PluginError;
use fub_features::{
    CoreCommands, COMMANDS_ID, FOLDER_RENAME, NOTES_RENAME, NOTES_TRASH, TRASH_RESTORE,
    VAULT_ARCHIVE, VAULT_UNDO,
};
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

fn run(
    ws: &mut Workspace,
    command: &str,
    args: serde_json::Value,
    mode: InvokeMode,
) -> Result<fub_abi::command::CommandOutcome, PluginError> {
    ws.invoke_command(command, args, mode, Actor::User)
}

const PROGETTO: &str = "---\naliases: [PGS]\n---\n\n# Progetto Gestione Scorte\n";
const VERBALE: &str = "---\ndata: 2026-11-10\nprogetto: \"[[Progetto Gestione Scorte]]\"\n---\n\nVisto con [[Progetto Gestione Scorte|il progetto]].\n";
const ELENCO: &str = "---\nprogetti:\n  - \"[[progetto gestione scorte#Fasi|Fasi]]\"\n  - \"[[Altro]]\"\nvia_alias: \"[[PGS]]\"\n---\n\nNiente nel corpo.\n";
const ALTRO: &str = "# Altro\n";

fn vault() -> Vault {
    Vault::with(&[
        ("Progetto Gestione Scorte.md", PROGETTO),
        ("Riunioni/Verbale 1.md", VERBALE),
        ("Riunioni/Elenco.md", ELENCO),
        ("Altro.md", ALTRO),
    ])
}

#[test]
fn renaming_a_note_rewrites_the_links_in_properties_and_undo_puts_them_back() {
    let vault = vault();
    let mut ws = vault.open();
    let args = serde_json::json!({
        "doc": "Progetto Gestione Scorte.md",
        "to": "Progetto scorte Ferramenta Bosco.md",
    });

    // La prova a vuoto mette nel piano anche chi la nomina in una proprietà,
    // e non scrive niente.
    let planned = run(&mut ws, NOTES_RENAME, args.clone(), InvokeMode::DryRun).unwrap();
    let CommandEffect::Plan(plan) = planned.effect else {
        panic!("un'anteprima")
    };
    let docs: Vec<&str> = plan.docs.iter().map(|d| d.as_str()).collect();
    assert!(docs.contains(&"Riunioni/Elenco.md"), "{docs:?}");
    assert!(docs.contains(&"Riunioni/Verbale 1.md"), "{docs:?}");
    assert_eq!(vault.read("Riunioni/Elenco.md"), ELENCO);

    let done = run(&mut ws, NOTES_RENAME, args, InvokeMode::Apply).unwrap();
    assert!(done.partial.is_none(), "{:?}", done.partial);
    assert_eq!(
        vault.read("Riunioni/Verbale 1.md"),
        "---\ndata: 2026-11-10\nprogetto: \"[[Progetto scorte Ferramenta Bosco]]\"\n---\n\nVisto con [[Progetto scorte Ferramenta Bosco|il progetto]].\n"
    );
    // Titolo e alias restano; il link per alias resta un alias; l'altro link
    // non si tocca.
    assert_eq!(
        vault.read("Riunioni/Elenco.md"),
        "---\nprogetti:\n  - \"[[Progetto scorte Ferramenta Bosco#Fasi|Fasi]]\"\n  - \"[[Altro]]\"\nvia_alias: \"[[PGS]]\"\n---\n\nNiente nel corpo.\n"
    );

    run(
        &mut ws,
        VAULT_UNDO,
        serde_json::Value::Null,
        InvokeMode::Apply,
    )
    .unwrap();
    assert_eq!(vault.read("Progetto Gestione Scorte.md"), PROGETTO);
    assert_eq!(vault.read("Riunioni/Verbale 1.md"), VERBALE);
    // Il nome torna scritto come lo scrive la rinomina, con le sue maiuscole:
    // è lo stesso collegamento, che porta alla stessa nota.
    assert_eq!(
        vault.read("Riunioni/Elenco.md"),
        ELENCO.replace(
            "progetto gestione scorte#Fasi",
            "Progetto Gestione Scorte#Fasi"
        )
    );
}

/// `tipo` è una proprietà come le altre: il link alla pagina del tipo segue la
/// rinomina, il nome in testo semplice non è un link e resta.
#[test]
fn renaming_a_note_type_rewrites_the_type_link_and_not_the_plain_name() {
    let vault = Vault::with(&[
        ("Tipi/Libro.md", "---\nproperties: [autore]\n---\n"),
        ("Dune.md", "---\ntipo: \"[[Tipi/Libro]]\"\n---\n"),
        ("Emma.md", "---\ntipo: Libro\n---\n"),
    ]);
    let mut ws = vault.open();
    let args = serde_json::json!({ "doc": "Tipi/Libro.md", "to": "Tipi/Romanzo.md" });
    run(&mut ws, NOTES_RENAME, args, InvokeMode::Apply).unwrap();
    assert_eq!(
        vault.read("Dune.md"),
        "---\ntipo: \"[[Tipi/Romanzo]]\"\n---\n"
    );
    assert_eq!(vault.read("Emma.md"), "---\ntipo: Libro\n---\n");
}

#[test]
fn moving_a_folder_rewrites_a_property_link_written_as_a_path() {
    let vault = Vault::with(&[
        ("Progetti/Scorte.md", "# Scorte\n"),
        (
            "Indice.md",
            "---\nprogetto: \"[[Progetti/Scorte]]\"\nper_nome: \"[[Scorte]]\"\n---\n\nIndice.\n",
        ),
    ]);
    let mut ws = vault.open();
    let done = run(
        &mut ws,
        FOLDER_RENAME,
        serde_json::json!({ "folder": "Progetti", "to": "Archivio" }),
        InvokeMode::Apply,
    )
    .unwrap();
    assert!(done.partial.is_none(), "{:?}", done.partial);
    // Il percorso segue la cartella; il nome, che porta ancora alla nota, resta.
    assert_eq!(
        vault.read("Indice.md"),
        "---\nprogetto: \"[[Archivio/Scorte]]\"\nper_nome: \"[[Scorte]]\"\n---\n\nIndice.\n"
    );
}

#[test]
fn a_self_link_in_a_property_follows_the_note_itself() {
    let vault = Vault::with(&[("Vecchia.md", "---\nsé: \"[[Vecchia]]\"\n---\n\nTesto.\n")]);
    let mut ws = vault.open();
    run(
        &mut ws,
        NOTES_RENAME,
        serde_json::json!({ "doc": "Vecchia.md", "to": "Nuova.md" }),
        InvokeMode::Apply,
    )
    .unwrap();
    assert_eq!(
        vault.read("Nuova.md"),
        "---\nsé: \"[[Nuova]]\"\n---\n\nTesto.\n"
    );
}

/// Le note che la foglia `fub:property-link` trova sul Workspace vero.
fn named_in_properties(ws: &Workspace, target: &str, key: Option<&str>) -> Vec<String> {
    use fub_abi::query::{PropertyLinkPredicate, QueryExpr};
    use fub_abi::traits::{Excerpts, IndexQuery, IndexResult, PropertySelect};
    let leaf = PropertyLinkPredicate {
        targets: vec![fub_abi::model::DocId::new(target)],
        key: key.map(str::to_string),
    };
    match ws
        .query_index(IndexQuery::Documents {
            matching: QueryExpr::of(leaf.into_predicate()),
            sort: None,
            select: PropertySelect::None,
            page: None,
            excerpts: Excerpts::Omit,
        })
        .expect("la foglia")
    {
        IndexResult::Documents(rows) => rows
            .items
            .into_iter()
            .map(|row| row.doc.as_str().to_string())
            .collect(),
        other => panic!("attesi documenti, trovato {other:?}"),
    }
}

/// #503/#479, da capo a fondo: `query_index` risponde chi nomina una nota
/// nel frontmatter (per nome, per alias, in un elenco; un percorso parziale
/// come in Obsidian), senza i link del corpo; con la chiave, solo quella. Dopo
/// la rinomina la stessa domanda trova i link riscritti sulla nota nuova.
#[test]
fn query_index_answers_who_names_a_note_in_its_properties() {
    let vault = Vault::with(&[
        ("Progetto Gestione Scorte.md", PROGETTO),
        ("Riunioni/Verbale 1.md", VERBALE),
        ("Riunioni/Elenco.md", ELENCO),
        ("Altro.md", ALTRO),
        (
            "Archivio/Progetti/Alpha.md",
            "---\nprogetto: \"[[Progetto Gestione Scorte]]\"\n---\n",
        ),
        ("Note/indice.md", "---\nrif: \"[[Progetti/Alpha]]\"\n---\n"),
        (
            "Corpo.md",
            "Solo nel corpo: [[Progetto Gestione Scorte]].\n",
        ),
    ]);
    let mut ws = vault.open();

    assert_eq!(
        named_in_properties(&ws, "Progetto Gestione Scorte.md", None),
        [
            "Archivio/Progetti/Alpha.md",
            "Riunioni/Elenco.md",
            "Riunioni/Verbale 1.md"
        ]
    );
    assert_eq!(
        named_in_properties(&ws, "Progetto Gestione Scorte.md", Some("progetto")),
        ["Archivio/Progetti/Alpha.md", "Riunioni/Verbale 1.md"]
    );
    assert_eq!(
        named_in_properties(&ws, "Archivio/Progetti/Alpha.md", None),
        ["Note/indice.md"]
    );

    let done = run(
        &mut ws,
        NOTES_RENAME,
        serde_json::json!({
            "doc": "Progetto Gestione Scorte.md",
            "to": "Scorte.md",
        }),
        InvokeMode::Apply,
    )
    .unwrap();
    assert!(done.partial.is_none(), "{:?}", done.partial);
    assert!(named_in_properties(&ws, "Progetto Gestione Scorte.md", None).is_empty());
    assert_eq!(
        named_in_properties(&ws, "Scorte.md", None),
        [
            "Archivio/Progetti/Alpha.md",
            "Riunioni/Elenco.md",
            "Riunioni/Verbale 1.md"
        ]
    );
}

/// L'archiviazione sposta la nota con la rinomina del kernel, che riscrive i
/// link del corpo: quelli delle proprietà seguono con la stessa regola, e
/// l'annullamento li rimette come stavano.
#[test]
fn archiving_a_note_rewrites_its_property_links_like_the_body() {
    const INDICE: &str =
        "---\nprogetto: \"[[Progetti/Scorte]]\"\n---\n\nVedi [[Progetti/Scorte]].\n";
    let vault = Vault::with(&[("Progetti/Scorte.md", "# Scorte\n"), ("Indice.md", INDICE)]);
    let mut ws = vault.open();
    let done = run(
        &mut ws,
        VAULT_ARCHIVE,
        serde_json::json!({ "docs": ["Progetti/Scorte.md"] }),
        InvokeMode::Apply,
    )
    .unwrap();
    assert!(
        done.partial.as_ref().is_none_or(|p| p.failures.is_empty()),
        "{:?}",
        done.partial
    );
    assert_eq!(
        vault.read("Indice.md"),
        "---\nprogetto: \"[[Archivio/Scorte]]\"\n---\n\nVedi [[Archivio/Scorte]].\n"
    );
    run(
        &mut ws,
        VAULT_UNDO,
        serde_json::Value::Null,
        InvokeMode::Apply,
    )
    .unwrap();
    assert_eq!(vault.read("Indice.md"), INDICE);
}

/// La nota si archivia, ma quella che la cita sta in una cartella dove non si
/// può scrivere: il link nel testo resta al nome vecchio, e l'esito lo dice
/// invece di contare solo la nota spostata.
#[cfg(unix)]
#[test]
fn a_body_link_left_behind_by_an_archive_is_told() {
    use std::os::unix::fs::PermissionsExt;
    let vault = Vault::with(&[
        ("Progetti/Scorte.md", "# Scorte\n"),
        ("Chiusa/Indice.md", "Vedi [[Progetti/Scorte]].\n"),
    ]);
    let mut ws = vault.open();
    let locked = |mode| {
        std::fs::set_permissions(
            vault.root.join("Chiusa"),
            std::fs::Permissions::from_mode(mode),
        )
        .expect("permessi");
    };
    locked(0o555);
    let done = run(
        &mut ws,
        VAULT_ARCHIVE,
        serde_json::json!({ "docs": ["Progetti/Scorte.md"] }),
        InvokeMode::Apply,
    );
    locked(0o755);
    let done = done.expect("la nota si archivia lo stesso");
    assert_eq!(vault.read("Archivio/Scorte.md"), "# Scorte\n");
    assert_eq!(
        vault.read("Chiusa/Indice.md"),
        "Vedi [[Progetti/Scorte]].\n"
    );
    let said = done.notify.as_ref().expect("si racconta").to_string();
    assert!(said.contains("«Chiusa/Indice.md»"), "{said}");
}

/// Un'archiviazione interrotta fra la rinomina e la riscrittura dei link:
/// sul disco la nota è già in `Archivio/`, il lotto la dice ancora da fare e
/// le proprietà nominano il posto vecchio. La ripresa (qui, la richiesta
/// successiva) le riscrive con la regola della rinomina; un link già scritto
/// col posto nuovo e uno che porta a un'altra nota restano come sono, e una
/// seconda ripresa non riscrive niente.
#[test]
fn an_archive_interrupted_after_the_move_still_rewrites_property_links() {
    const SCORTE: &str = "# Scorte\n";
    const INDICE: &str = "---\nprogetto: \"[[Progetti/Scorte]]\"\nvia_nome: \"[[Scorte]]\"\n---\n\nVedi [[Scorte]].\n";
    const GIA: &str = "---\nprogetto: \"[[Archivio/Scorte]]\"\n---\n";
    const ALTRA: &str = "---\nprogetto: \"[[Altri/Scorte]]\"\n---\n";
    let vault = Vault::with(&[
        ("Archivio/Scorte.md", SCORTE),
        ("Altri/Scorte.md", "# Altre scorte\n"),
        ("Indice.md", INDICE),
        ("Gia.md", GIA),
        ("Altra.md", ALTRA),
        ("Dopo.md", "# Dopo\n"),
    ]);
    let data = vault.root.join(".fub/plugins").join(COMMANDS_ID);
    std::fs::create_dir_all(&data).unwrap();
    let intent = serde_json::json!({
        "schema_version": 1,
        "items": [{
            "from": "Progetti/Scorte.md",
            "to": "Archivio/Scorte.md",
            "preimage": fub_abi::edit::Revision::of(SCORTE),
            "status": { "kind": "pending" }
        }]
    });
    std::fs::write(
        data.join("archive-recovery.json"),
        serde_json::to_vec(&intent).unwrap(),
    )
    .unwrap();
    let mut ws = vault.open();

    // Il piano nomina anche ciò che resta dell'archiviazione interrotta.
    let tried = run(
        &mut ws,
        VAULT_ARCHIVE,
        serde_json::json!({ "docs": ["Dopo.md"] }),
        InvokeMode::DryRun,
    )
    .unwrap();
    let CommandEffect::Plan(plan) = tried.effect else {
        panic!("una prova risponde con un piano");
    };
    for doc in [
        "Dopo.md",
        "Archivio/Dopo.md",
        "Indice.md",
        "Archivio/Scorte.md",
    ] {
        assert!(
            plan.docs.iter().any(|d| d.as_str() == doc),
            "{doc}: {plan:?}"
        );
    }
    assert_eq!(vault.read("Indice.md"), INDICE);

    let done = run(
        &mut ws,
        VAULT_ARCHIVE,
        serde_json::json!({ "docs": ["Dopo.md"] }),
        InvokeMode::Apply,
    )
    .unwrap();
    assert!(
        done.partial.as_ref().is_none_or(|p| p.failures.is_empty()),
        "{:?}",
        done.partial
    );
    assert!(!data.join("archive-recovery.json").exists());
    assert_eq!(
        vault.read("Indice.md"),
        INDICE.replace("[[Progetti/Scorte]]", "[[Archivio/Scorte]]"),
        "the old path follows the note; the name already reached it"
    );
    assert_eq!(vault.read("Gia.md"), GIA, "already rewritten: not again");
    assert_eq!(vault.read("Altra.md"), ALTRA, "another note's link stays");
    assert!(vault.read("Archivio/Dopo.md").starts_with("# Dopo"));
}

/// Dal cestino la nota torna nel grafo con i suoi link di proprietà, nei due
/// versi: chi la nominava la ritrova, e lei ritrova chi nomina. Una rinomina
/// dopo il ripristino li riscrive come prima del cestino.
#[test]
fn a_note_restored_from_the_trash_is_back_in_the_property_links() {
    let vault = Vault::with(&[
        ("Scorte.md", "---\nrif: \"[[Altro]]\"\n---\n\n# Scorte\n"),
        ("Altro.md", ALTRO),
        (
            "Indice.md",
            "---\nprogetto: \"[[Scorte]]\"\n---\n\nVedi [[Scorte]].\n",
        ),
    ]);
    let mut ws = vault.open();
    run(
        &mut ws,
        NOTES_TRASH,
        serde_json::json!({ "doc": "Scorte.md" }),
        InvokeMode::Apply,
    )
    .unwrap();
    assert!(named_in_properties(&ws, "Altro.md", None).is_empty());
    let entry = ws.list_trash().unwrap()[0].id.clone();
    run(
        &mut ws,
        TRASH_RESTORE,
        serde_json::json!({ "entry": entry.as_str() }),
        InvokeMode::Apply,
    )
    .unwrap();
    assert_eq!(named_in_properties(&ws, "Scorte.md", None), ["Indice.md"]);
    assert_eq!(named_in_properties(&ws, "Altro.md", None), ["Scorte.md"]);
    let done = run(
        &mut ws,
        NOTES_RENAME,
        serde_json::json!({ "doc": "Scorte.md", "to": "Magazzino.md" }),
        InvokeMode::Apply,
    )
    .unwrap();
    assert!(done.partial.is_none(), "{:?}", done.partial);
    assert_eq!(
        vault.read("Indice.md"),
        "---\nprogetto: \"[[Magazzino]]\"\n---\n\nVedi [[Magazzino]].\n"
    );
}

/// I `[[…]]` di una proprietà si risolvono come nel corpo: un allegato
/// (`[[allegato.pdf]]`) e un titolo (`[[Nota#Titolo]]`) sono collegamenti
/// anche lì, e seguono il file rinominato.
#[test]
fn an_attachment_and_a_heading_in_a_property_resolve_like_the_body() {
    const FONTI: &str = "---\nfonte: \"[[allegato.pdf]]\"\nsezione: \"[[Nota#Titolo]]\"\n---\n\nVedi [[allegato.pdf]] e [[Nota#Titolo]].\n";
    let vault = Vault::with(&[
        ("Fonti.md", FONTI),
        ("Nota.md", "# Nota\n\n## Titolo\n"),
        ("Allegati/allegato.pdf", "%PDF-1.4\n"),
    ]);
    let mut ws = vault.open();

    for target in ["Nota.md", "Allegati/allegato.pdf"] {
        assert_eq!(
            named_in_properties(&ws, target, None),
            ["Fonti.md"],
            "{target}"
        );
    }

    run(
        &mut ws,
        NOTES_RENAME,
        serde_json::json!({ "doc": "Allegati/allegato.pdf", "to": "Allegati/contratto.pdf" }),
        InvokeMode::Apply,
    )
    .unwrap();
    run(
        &mut ws,
        NOTES_RENAME,
        serde_json::json!({ "doc": "Nota.md", "to": "Scheda.md" }),
        InvokeMode::Apply,
    )
    .unwrap();
    assert_eq!(
        vault.read("Fonti.md"),
        "---\nfonte: \"[[contratto.pdf]]\"\nsezione: \"[[Scheda#Titolo]]\"\n---\n\nVedi [[contratto.pdf]] e [[Scheda#Titolo]].\n"
    );
}

/// Un link sulla riga sotto la chiave, o con le virgolette raddoppiate dallo
/// YAML, segue la nota come gli altri, anche verso un nome con l'apostrofo; e
/// l'annullamento lo rimette com'era.
#[test]
fn a_property_link_below_its_key_or_with_escapes_follows_the_note() {
    const INDICE: &str =
        "---\nsotto:\n  \"[[L'amico]]\"\nsingole: '[[L''amico]]'\n---\n\nIndice.\n";
    let vault = Vault::with(&[("L'amico.md", "# Amico\n"), ("Indice.md", INDICE)]);
    let mut ws = vault.open();
    let done = run(
        &mut ws,
        NOTES_RENAME,
        serde_json::json!({ "doc": "L'amico.md", "to": "L'ospite.md" }),
        InvokeMode::Apply,
    )
    .unwrap();
    assert!(done.partial.is_none(), "{:?}", done.partial);
    assert_eq!(vault.read("Indice.md"), INDICE.replace("amico", "ospite"));
    run(
        &mut ws,
        VAULT_UNDO,
        serde_json::Value::Null,
        InvokeMode::Apply,
    )
    .unwrap();
    assert_eq!(vault.read("Indice.md"), INDICE);
}

/// Un link che non si può scrivere resta col nome vecchio e si dice, col suo
/// motivo e una volta per nota; gli altri link della nota si scrivono.
#[test]
fn an_unwritable_property_link_does_not_hold_back_the_others() {
    // Una pagina spezzata su due righe: l'indice la legge, chi riscrive no.
    const INDICE: &str = "---\nspezzato: \"[[Progetti/Nota\n  lunga]]\"\nanche: \"[[Progetti/Nota\n  lunga#Uno]]\"\nbuono: \"[[Progetti/Nota lunga]]\"\n---\n";
    let vault = Vault::with(&[
        ("Progetti/Nota lunga.md", "# Nota\n"),
        ("Indice.md", INDICE),
    ]);
    let mut ws = vault.open();
    let done = run(
        &mut ws,
        NOTES_RENAME,
        serde_json::json!({ "doc": "Progetti/Nota lunga.md", "to": "Lavori/Nota lunga.md" }),
        InvokeMode::Apply,
    )
    .unwrap();
    assert_eq!(
        vault.read("Indice.md"),
        INDICE.replace("Progetti/Nota lunga", "Lavori/Nota lunga")
    );
    let failures = done.partial.expect("un link è rimasto indietro").failures;
    assert_eq!(failures.len(), 1, "{failures:?}");
    assert_eq!(failures[0].subject.as_ref().unwrap().as_str(), "Indice.md");
    let said = format!("{:?}", failures[0].error);
    assert!(said.contains("in una forma che Fub non riscrive"), "{said}");
}

/// Un link annidato, che l'indice non conta, si riscrive lo stesso ma non
/// copre quello rimasto indietro: il fallimento si dice.
#[test]
fn a_rewritten_nested_link_does_not_hide_the_one_left_behind() {
    const INDICE: &str = "---\nspezzato: \"[[Progetti/Nota\n  lunga]]\"\ndentro:\n  k: \"[[Progetti/Nota lunga]]\"\n---\n";
    let vault = Vault::with(&[
        ("Progetti/Nota lunga.md", "# Nota\n"),
        ("Indice.md", INDICE),
    ]);
    let mut ws = vault.open();
    let done = run(
        &mut ws,
        NOTES_RENAME,
        serde_json::json!({ "doc": "Progetti/Nota lunga.md", "to": "Lavori/Nota lunga.md" }),
        InvokeMode::Apply,
    )
    .unwrap();
    assert_eq!(
        vault.read("Indice.md"),
        INDICE.replace("Progetti/Nota lunga", "Lavori/Nota lunga")
    );
    let failures = done.partial.expect("un link è rimasto indietro").failures;
    assert_eq!(failures.len(), 1, "{failures:?}");
    let said = format!("{:?}", failures[0].error);
    assert!(said.contains("in una forma che Fub non riscrive"), "{said}");
}

/// In un'archiviazione di più note, quella che ha un link rimasto indietro e
/// uno riscritto è cambiata per mano nostra: si archivia, non è un conflitto.
#[test]
fn a_partly_rewritten_note_is_still_archived_with_its_batch() {
    const INDICE: &str =
        "---\nspezzato: \"[[Progetti/Nota\n  lunga]]\"\nbuono: \"[[Progetti/Nota lunga]]\"\n---\n";
    let vault = Vault::with(&[
        ("Progetti/Nota lunga.md", "# Nota\n"),
        ("Indice.md", INDICE),
    ]);
    let mut ws = vault.open();
    let done = run(
        &mut ws,
        VAULT_ARCHIVE,
        serde_json::json!({ "docs": ["Progetti/Nota lunga.md", "Indice.md"] }),
        InvokeMode::Apply,
    )
    .unwrap();
    assert_eq!(
        vault.read("Archivio/Indice.md"),
        INDICE.replace("[[Progetti/Nota lunga]]", "[[Archivio/Nota lunga]]"),
        "{done:?}"
    );
}
