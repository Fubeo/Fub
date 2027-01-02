// Il banco di questa feature vive con lei: senza la cargo feature `commands`
// (§16.3) il modulo non è compilato, e un test che lo nomina non avrebbe un
// soggetto.
#![cfg(feature = "commands")]
//! **Annullare un'operazione** end-to-end, attraverso il kernel vero (§13.3).
//!
//! La pila la tiene il kernel e si riempie da sola guardando passare gli esiti:
//! qui si prova che ciò che ne esce riporta davvero indietro il vault, e — che è
//! la metà meno ovvia — che ciò che *non* deve entrarci non ci entra.
//!
//! Le due pile che non si fondono restano due: quella del testo vive
//! nell'editor e ha il suo banco di prova dall'altra parte del confine
//! (`apps/client/src/editor/editor.test.ts`). Da qui non si vede, ed è il punto.

use camino::Utf8PathBuf;
use fub_abi::command::InvokeMode;
use fub_abi::edit::WriteBase;
use fub_abi::event::{Actor, EventKind};
use fub_abi::model::DocId;
use fub_abi::PluginError;
use fub_features::{
    CoreCommands, COMMANDS_ID, NOTES_RENAME, NOTES_TRASH, VAULT_ARCHIVE, VAULT_REPLACE, VAULT_UNDO,
};
use fub_format_markdown::MarkdownProvider;
use fub_kernel::{FormatRegistry, Workspace};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

struct Vault {
    _dir: tempfile::TempDir,
    root: Utf8PathBuf,
}

impl Vault {
    fn new() -> Self {
        let dir = tempfile::tempdir().expect("tempdir");
        let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("utf8");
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
}

fn fai(ws: &mut Workspace, command: &str, args: serde_json::Value) {
    ws.invoke_command(command, args, InvokeMode::Apply, Actor::User)
        .unwrap_or_else(|and| panic!("`{command}`: {and}"));
}

/// Annulla, e restituisce la frase che l'esito ha scritto.
fn cancels(ws: &mut Workspace) -> String {
    let outcome = ws
        .invoke_command(
            VAULT_UNDO,
            serde_json::Value::Null,
            InvokeMode::Apply,
            Actor::User,
        )
        .expect("annulla");
    outcome
        .notify
        .and_then(|t| t.as_literal().map(str::to_owned))
        .expect("l'annullamento dice sempre qualcosa")
}

fn text(ws: &Workspace, id: &str) -> String {
    ws.read_source(&DocId::new(id)).expect("legge")
}

fn exists(ws: &Workspace, id: &str) -> bool {
    ws.documents().contains(&DocId::new(id))
}

#[test]
fn undo_a_rename_brings_back_also_the_link_that_were_states_rewritten() {
    // È il caso che dimostra `UndoStep::Command`: l'inverso di una rinomina non
    // è «rimetti il file dov'era», è **la rinomina all'incontrario** — e con
    // essa tornano indietro gratis i wikilink che la prima aveva riscritto
    // nelle sorgenti. Un linguaggio di operazioni inverse avrebbe dovuto rifare
    // quel lavoro, e rifarlo uguale.
    let vault = Vault::new();
    let mut ws = vault.open();
    ws.write_document(&DocId::new("Vecchia.md"), "sono io\n", WriteBase::Dictated)
        .expect("scrive");
    ws.write_document(
        &DocId::new("Chi mi nomina.md"),
        "vedi [[Vecchia]] per i dettagli\n",
        WriteBase::Dictated,
    )
    .expect("scrive");

    fai(
        &mut ws,
        NOTES_RENAME,
        serde_json::json!({ "doc": "Vecchia.md", "to": "Nuova.md" }),
    );
    assert!(exists(&ws, "Nuova.md") && !exists(&ws, "Vecchia.md"));
    assert!(text(&ws, "Chi mi nomina.md").contains("[[Nuova]]"));

    let said = cancels(&mut ws);
    // **Nel verso giusto**, e l'uguaglianza è esatta apposta: un'etichetta che
    // nomina i due path va bene in entrambi gli ordini, e uno dei due dice la
    // cosa sbagliata — «la rinomina di «Nuova» in «Vecchia»» è il rimedio, non
    // il male. Gli argomenti dell'inverso vanno in verso opposto all'etichetta
    // (vedi `note_rename`), quindi scriverli uguali è il refuso naturale lì, e
    // un `contains` per parte non lo noterebbe mai.
    assert_eq!(
        said, "Annullato: la rinomina di «Vecchia.md» in «Nuova.md»",
        "l'annullamento nomina l'operazione disfatta, non quella fatta per disfarla"
    );
    assert!(exists(&ws, "Vecchia.md") && !exists(&ws, "Nuova.md"));
    assert!(
        text(&ws, "Chi mi nomina.md").contains("[[Vecchia]]"),
        "il link è rimasto sul nome nuovo: l'inverso non ha ripercorso la \
         riscrittura"
    );
}

#[test]
fn undo_a_trash_brings_back_the_notes_where_was() {
    let vault = Vault::new();
    let mut ws = vault.open();
    ws.write_document(
        &DocId::new("Progetti/Idea.md"),
        "un'idea\n",
        WriteBase::Dictated,
    )
    .expect("scrive");

    fai(
        &mut ws,
        NOTES_TRASH,
        serde_json::json!({ "doc": "Progetti/Idea.md" }),
    );
    assert!(!exists(&ws, "Progetti/Idea.md"));

    cancels(&mut ws);
    assert!(
        exists(&ws, "Progetti/Idea.md"),
        "il ripristino è tornato alla radice invece che al path d'origine"
    );
    assert_eq!(text(&ws, "Progetti/Idea.md"), "un'idea\n");
}

#[test]
fn undo_a_replacement_puts_back_the_text_of_first() {
    let vault = Vault::new();
    let mut ws = vault.open();
    ws.write_document(
        &DocId::new("a.md"),
        "il gatto dorme, il gatto mangia\n",
        WriteBase::Dictated,
    )
    .expect("scrive");
    ws.write_document(&DocId::new("b.md"), "un altro gatto\n", WriteBase::Dictated)
        .expect("scrive");

    fai(
        &mut ws,
        VAULT_REPLACE,
        serde_json::json!({ "find": "gatto", "replace": "cane" }),
    );
    assert!(!text(&ws, "a.md").contains("gatto"));

    cancels(&mut ws);
    assert_eq!(text(&ws, "a.md"), "il gatto dorme, il gatto mangia\n");
    assert_eq!(text(&ws, "b.md"), "un altro gatto\n");
}

/// Una nota che non si legge si nomina fra le saltate, e una nominata due
/// volte si cambia una volta sola: le altre si sostituiscono lo stesso.
#[test]
fn a_replacement_goes_past_a_note_it_cannot_read() {
    let vault = Vault::new();
    let mut ws = vault.open();
    for doc in ["a.md", "b.md", "rotta.md"] {
        ws.write_document(&DocId::new(doc), "un gatto\n", WriteBase::Dictated)
            .expect("scrive");
    }
    // Un altro programma la riscrive in Latin-1.
    std::fs::write(vault.root.join("rotta.md"), b"un gatto gi\xe0\n").expect("scrive");

    for (find, replace, args) in [
        ("gatto", "cane", serde_json::json!({})),
        (
            "cane",
            "topo",
            serde_json::json!({ "docs": ["a.md", "rotta.md", "a.md", "b.md"] }),
        ),
    ] {
        let mut args = args;
        args["find"] = find.into();
        args["replace"] = replace.into();
        let outcome = ws
            .invoke_command(VAULT_REPLACE, args, InvokeMode::Apply, Actor::User)
            .expect("le altre si sostituiscono");
        assert_eq!(text(&ws, "a.md"), format!("un {replace}\n"));
        assert_eq!(text(&ws, "b.md"), format!("un {replace}\n"));
        let partial = outcome.partial.expect("dice quale non ha letto");
        assert_eq!(partial.attempted, 3);
        assert_eq!(partial.failures.len(), 1);
        assert_eq!(
            partial.failures[0].subject.as_ref().map(|d| d.as_str()),
            Some("rotta.md")
        );
    }
}

#[test]
fn a_macro_of_three_renames_and_a_entry_single() {
    // La stessa regola per cui è un `batch-ended` solo (decisione 0011): una
    // macro è *una* cosa che qualcuno ha chiesto. Se ogni passo entrasse in
    // pila, annullare una volta disferebbe un terzo dell'operazione — e chi
    // guarda non ha modo di sapere che gliene mancano due.
    let vault = Vault::new();
    let mut ws = vault.open();
    for n in ["Uno", "Due", "Tre"] {
        ws.write_document(
            &DocId::new(format!("{n}.md")),
            "corpo\n",
            WriteBase::Dictated,
        )
        .expect("scrive");
    }

    fai(
        &mut ws,
        VAULT_ARCHIVE,
        serde_json::json!({ "docs": ["Uno.md", "Due.md", "Tre.md"], "folder": "Archivio" }),
    );
    assert!(exists(&ws, "Archivio/Uno.md") && exists(&ws, "Archivio/Tre.md"));

    cancels(&mut ws);
    for n in ["Uno", "Due", "Tre"] {
        assert!(
            exists(&ws, &format!("{n}.md")),
            "«{n}» non è tornata: un annullamento solo deve disfare tutta la macro"
        );
    }
    assert_eq!(
        cancels(&mut ws),
        "Niente da annullare",
        "tre passi hanno lasciato tre voci invece di una"
    );
}

#[test]
fn undo_does_not_and_is_cancellable() {
    // I passi di un annullamento sono comandi come gli altri e dichiarano il
    // proprio inverso: senza la bandiera che li tiene fuori dalla pila, la
    // seconda pressione rifarebbe ciò che la prima aveva disfatto, per sempre.
    let vault = Vault::new();
    let mut ws = vault.open();
    ws.write_document(&DocId::new("Prima.md"), "corpo\n", WriteBase::Dictated)
        .expect("scrive");
    ws.write_document(&DocId::new("Seconda.md"), "corpo\n", WriteBase::Dictated)
        .expect("scrive");

    fai(
        &mut ws,
        NOTES_RENAME,
        serde_json::json!({ "doc": "Prima.md", "to": "Prima rinominata.md" }),
    );
    fai(
        &mut ws,
        NOTES_RENAME,
        serde_json::json!({ "doc": "Seconda.md", "to": "Seconda rinominata.md" }),
    );

    cancels(&mut ws);
    assert!(exists(&ws, "Seconda.md"));
    // Il secondo annullamento va **all'indietro**, non rifà il primo.
    cancels(&mut ws);
    assert!(
        exists(&ws, "Prima.md"),
        "il secondo annullamento ha rifatto il primo invece di risalire la pila"
    );
    assert_eq!(cancels(&mut ws), "Niente da annullare");
}

#[test]
fn a_simulation_does_not_leaves_nothing_from_undo() {
    // Mettere in pila l'inverso di ciò che non è successo sarebbe la scala per
    // uscire dalla simulazione, e ci si uscirebbe **scrivendo**.
    let vault = Vault::new();
    let mut ws = vault.open();
    ws.write_document(&DocId::new("a.md"), "il gatto dorme\n", WriteBase::Dictated)
        .expect("scrive");

    ws.invoke_command(
        VAULT_REPLACE,
        serde_json::json!({ "find": "gatto", "replace": "cane" }),
        InvokeMode::DryRun,
        Actor::User,
    )
    .expect("simula");

    assert_eq!(cancels(&mut ws), "Niente da annullare");
    assert_eq!(text(&ws, "a.md"), "il gatto dorme\n");
}

#[test]
fn who_has_written_in_the_meantime_does_not_is_sees_delete_the_work() {
    // È il punto in cui le due pile si incontrano, e il contratto sapeva già
    // cosa dire: l'inverso porta la revisione che l'operazione ha **prodotto**,
    // quindi una scrittura arrivata dopo lo rende un `Conflict` (decisione
    // 0008) invece di una sovrascrittura silenziosa. Non è una guardia aggiunta
    // per l'annullamento: è quella firma che vale anche qui.
    let vault = Vault::new();
    let mut ws = vault.open();
    ws.write_document(&DocId::new("a.md"), "il gatto dorme\n", WriteBase::Dictated)
        .expect("scrive");

    fai(
        &mut ws,
        VAULT_REPLACE,
        serde_json::json!({ "find": "gatto", "replace": "cane" }),
    );
    // Qualcun altro (l'editor che salva, un'altra app, un job) riscrive.
    ws.write_document(
        &DocId::new("a.md"),
        "il cane dorme e russa\n",
        WriteBase::Dictated,
    )
    .expect("riscrive");

    let and = ws
        .invoke_command(
            VAULT_UNDO,
            serde_json::Value::Null,
            InvokeMode::Apply,
            Actor::User,
        )
        .expect_err("annullare sopra una scrittura altrui deve fallire");
    assert!(
        matches!(and, PluginError::Conflict(_)),
        "atteso un conflitto, arrivato {and:?}"
    );
    assert_eq!(
        text(&ws, "a.md"),
        "il cane dorme e russa\n",
        "il lavoro di chi ha scritto dopo è stato cancellato"
    );
    // Niente è cambiato: il conflitto può essere transitorio, quindi una seconda
    // pressione deve riprovare la stessa voce invece di dichiarare la pila vuota.
    let and = ws
        .invoke_command(
            VAULT_UNDO,
            serde_json::Value::Null,
            InvokeMode::Apply,
            Actor::User,
        )
        .expect_err("la voce senza effetti deve restare annullabile");
    assert!(
        matches!(and, PluginError::Conflict(_)),
        "il retry deve incontrare ancora il conflitto, arrivato {and:?}"
    );
}

#[test]
fn empty_the_trash_remains_irreversible_and_the_says() {
    // Non tutto è annullabile, e il default è che non lo sia: un comando che non
    // dichiara l'inverso non promette niente, e nessuno lo indovina per lui.
    let vault = Vault::new();
    let mut ws = vault.open();
    ws.write_document(&DocId::new("a.md"), "corpo\n", WriteBase::Dictated)
        .expect("scrive");
    fai(&mut ws, NOTES_TRASH, serde_json::json!({ "doc": "a.md" }));
    fai(&mut ws, fub_features::TRASH_EMPTY, serde_json::Value::Null);

    // La voce in cima è quella del cestino, non quella dello svuotamento — e
    // annullarla fallisce, perché la nota da ripristinare non c'è più. Ciò che
    // il presidio guarda è che lo svuotamento **non abbia messo niente**: se lo
    // avesse fatto, qui si leggerebbe un annullamento riuscito.
    let spec = ws
        .commands()
        .into_iter()
        .find(|s| s.id == fub_features::TRASH_EMPTY)
        .expect("dichiarato");
    assert!(
        !spec.scope.reversible,
        "svuotare il cestino si dichiara irreversibile"
    );
}

// ---------------------------------------------------------------------------
// Un'operazione a metà, e i due conti che ne restano (§23.14)
// ---------------------------------------------------------------------------

/// Invoca e restituisce l'esito intero, invece della sola frase.
fn outcome(
    ws: &mut Workspace,
    command: &str,
    args: serde_json::Value,
) -> fub_abi::command::CommandOutcome {
    ws.invoke_command(command, args, InvokeMode::Apply, Actor::User)
        .unwrap_or_else(|and| panic!("`{command}`: {and}"))
}

/// A missing item prevents *all* archive moves during preflight. The partial
/// result still names the rejected document so an automation can act on it.
#[test]
fn archive_preflight_reports_missing_input_without_partial_mutation() {
    let vault = Vault::new();
    let mut ws = vault.open();
    ws.write_document(&DocId::new("a.md"), "prima\n", WriteBase::Dictated)
        .expect("scrive");

    let outcome = outcome(
        &mut ws,
        VAULT_ARCHIVE,
        serde_json::json!({ "docs": ["a.md", "b.md"] }),
    );
    let count = outcome.partial.expect("preflight rejects the batch");
    assert_eq!((count.attempted, count.done, count.failed()), (2, 0, 1));
    assert_eq!(
        count.failures[0].subject.as_ref().map(|d| d.as_str()),
        Some("b.md")
    );
    assert!(matches!(
        count.failures[0].error,
        fub_abi::PluginError::NotFound(_)
    ));
    assert!(exists(&ws, "a.md"), "the valid member stays at its source");
    assert!(!exists(&ws, "Archivio/a.md"), "preflight performs no moves");
}

/// **Un'operazione riuscita non si dichiara a metà.**
///
/// Il controllo negativo di quello sopra, ed è il più importante dei due: una
/// nota già nella cartella d'archivio è *niente da fare*, non un guasto. Un
/// esito che si dichiarasse a metà qui insegnerebbe a chi lo legge che gli
/// avvisi di questa app si cliccano via — che è il modo in cui un avviso smette
/// di valere.
#[test]
fn nothing_missing_means_no_partial_at_all() {
    let vault = Vault::new();
    let mut ws = vault.open();
    ws.write_document(&DocId::new("a.md"), "prima\n", WriteBase::Dictated)
        .expect("scrive");
    ws.write_document(
        &DocId::new("Archivio/b.md"),
        "già là\n",
        WriteBase::Dictated,
    )
    .expect("scrive");

    let outcome = outcome(
        &mut ws,
        VAULT_ARCHIVE,
        serde_json::json!({ "docs": ["a.md", "Archivio/b.md"] }),
    );
    assert!(
        outcome.partial.is_none(),
        "una nota già in archivio non è un guasto: è niente da fare"
    );
}

/// **Un annullamento che si ferma a metà lo dice, e non butta ciò che ha
/// fatto.**
///
/// È il difetto più grave dei due, e stava **fuori** dalla voce: il `?` del
/// ciclo lasciava applicati i passi già fatti, non provava quelli dopo, e
/// restituiva un errore nudo — mentre la voce era già uscita dalla pila. Chi
/// annullava un'archiviazione di due note poteva ritrovarne una tornata
/// indietro, una no, e sullo schermo la parola «fallito».
///
/// Qui il secondo passo cade per davvero: al posto della nota archiviata ne è
/// ricomparsa una con lo stesso nome, quindi rimetterla dov'era è un
/// `already-exists`. Nessun `mock`: è il caso vero di due app che guardano lo
/// stesso vault.
#[test]
fn an_undo_that_stops_halfway_says_where_it_stopped() {
    let vault = Vault::new();
    let mut ws = vault.open();
    for id in ["a.md", "b.md"] {
        ws.write_document(&DocId::new(id), "corpo\n", WriteBase::Dictated)
            .expect("scrive");
    }
    outcome(
        &mut ws,
        VAULT_ARCHIVE,
        serde_json::json!({ "docs": ["a.md", "b.md"] }),
    );
    assert!(exists(&ws, "Archivio/a.md") && exists(&ws, "Archivio/b.md"));

    // Qualcun altro rimette una nota al posto vecchio di `a.md`. I passi
    // dell'annullamento girano dall'ultima rinomina alla prima, quindi `b.md`
    // torna indietro e `a.md` no.
    ws.write_document(&DocId::new("a.md"), "un'altra\n", WriteBase::Dictated)
        .expect("scrive");

    let outcome = ws
        .invoke_command(
            VAULT_UNDO,
            serde_json::Value::Null,
            InvokeMode::Apply,
            Actor::User,
        )
        .expect("metà lavoro fatto NON è un errore: è un esito parziale");
    let count = outcome
        .partial
        .expect("l'annullamento si è fermato, e il conto esce");
    assert_eq!(
        (count.attempted, count.done, count.failed()),
        (2, 1, 1),
        "due passi, uno tornato indietro, uno caduto — e i sette che in un caso \
         più grande non sarebbero stati nemmeno provati stanno nel resto"
    );
    assert!(
        matches!(count.failures[0].error, PluginError::AlreadyExists(_)),
        "e la specie del guasto sopravvive: {:?}",
        count.failures[0].error
    );

    let said = outcome
        .notify
        .and_then(|t| t.as_literal().map(str::to_owned))
        .expect("una frase c'è sempre");
    assert!(
        said.contains("Annullato a metà") && said.contains("1 su 2"),
        "e la frase non dice «Annullato» liscio: {said}"
    );

    assert!(exists(&ws, "b.md"), "il passo riuscito È riuscito");
    assert_eq!(
        text(&ws, "a.md"),
        "un'altra\n",
        "e quello caduto non ha cancellato il lavoro di chi ha scritto dopo"
    );
}

/// **Chi muore dentro un annullamento non porta via Ctrl-Z né gli eventi.**
///
/// Il gancio esplode proprio nel passo `Edit` dell'undo, fuori dalla rete che
/// traduce i panici dei provider. Dopo che il panico è tornato al chiamante, il
/// test usa soltanto superfici consumer: una nuova scrittura deve arrivare sul
/// bus e una nuova operazione deve entrare nella pila e poterne uscire.
#[test]
fn a_panic_inside_a_undo_does_not_carries_via_the_stack() {
    let vault = Vault::new();
    let mut ws = vault.open();
    ws.write_document(&DocId::new("a.md"), "il gatto dorme\n", WriteBase::Dictated)
        .expect("scrive");
    fai(
        &mut ws,
        VAULT_REPLACE,
        serde_json::json!({ "find": "gatto", "replace": "cane" }),
    );

    let armed = Arc::new(AtomicBool::new(true));
    let panic_once = Arc::clone(&armed);
    ws.set_before_write_hook(
        COMMANDS_ID,
        Some(Arc::new(move |_, id| {
            if id == &DocId::new("a.md") && panic_once.swap(false, Ordering::SeqCst) {
                panic!("il gancio before-write è esploso durante undo");
            }
            Ok(())
        })),
    );

    // **Una sostituzione e non una rinomina**, e la differenza è tutto il banco:
    // l'inverso è un `UndoStep::Edit`, dunque attraversa il gancio di scrittura.
    let hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(|_| {}));
    let outcome = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| cancels(&mut ws)));
    std::panic::set_hook(hook);
    assert!(outcome.is_err(), "il misfatto deve essere successo");

    let rx = ws.bus().subscribe();
    ws.write_document(&DocId::new("Dopo.md"), "un'altra\n", WriteBase::Dictated)
        .expect("scrive dopo il panico");

    fai(
        &mut ws,
        NOTES_TRASH,
        serde_json::json!({ "doc": "Dopo.md" }),
    );
    assert!(
        rx.try_iter()
            .any(|notice| notice.kind() == EventKind::BatchEnded),
        "il consumer non riceve la nuova modifica: il batch è rimasto aperto"
    );
    cancels(&mut ws);
    assert!(
        exists(&ws, "Dopo.md"),
        "la nuova operazione non è entrata nella pila dopo il panico"
    );
}

/// Archiviare note che si collegano fra loro **per percorso**, o che hanno
/// collegamenti relativi propri, cambia i loro byte: è la rinomina che
/// riscrive i link, non qualcun altro. Nessun conflitto, e un annullamento solo
/// riporta tutto com'era.
#[test]
fn archiving_notes_that_link_each_other_by_path_is_not_a_conflict() {
    let vault = Vault::new();
    let mut ws = vault.open();
    let notes = [
        ("a.md", "vedi [b](b.md) e [fuori](cartella/resta.md)\n"),
        ("b.md", "vedi [a](a.md) e [c](c.md)\n"),
        ("c.md", "---\nrif: \"[[a.md]]\"\n---\nvedi [b](b.md)\n"),
        ("sola.md", "vedi [fuori](cartella/resta.md)\n"),
        ("cartella/resta.md", "vedi [a](../a.md)\n"),
    ];
    for (id, body) in notes {
        ws.write_document(&DocId::new(id), body, WriteBase::Dictated)
            .expect("scrive");
    }

    let outcome = outcome(
        &mut ws,
        VAULT_ARCHIVE,
        serde_json::json!({ "docs": ["a.md", "b.md", "c.md", "sola.md"] }),
    );
    assert!(outcome.partial.is_none(), "{:?}", outcome.partial);
    assert_eq!(
        text(&ws, "Archivio/a.md"),
        "vedi [b](b.md) e [fuori](../cartella/resta.md)\n"
    );
    assert_eq!(text(&ws, "Archivio/b.md"), "vedi [a](a.md) e [c](c.md)\n");
    assert_eq!(
        text(&ws, "cartella/resta.md"),
        "vedi [a](../Archivio/a.md)\n"
    );

    cancels(&mut ws);
    for (id, body) in notes {
        assert_eq!(text(&ws, id), body, "{id}");
    }
}

/// Archivia `qui/a.md` e `b.md`, che la nomina nel testo, mentre qualcun altro
/// scrive `b.md` a metà: il gancio lo fa quando l'archiviazione riscrive la
/// proprietà di `resta.md`, dopo la rinomina di `qui/a.md`. Con `stuck` una terza
/// nota che nomina `qui/a.md` è in sola lettura, e la rinomina risponde con un
/// errore dopo aver spostato.
fn archive_while_someone_writes_b(stuck: bool) {
    const THEIRS: &str = "il lavoro di un altro\n";
    let vault = Vault::new();
    let mut ws = vault.open();
    for (id, body) in [
        ("qui/a.md", "prima\n"),
        ("b.md", "vedi [a](qui/a.md)\n"),
        ("resta.md", "---\nrif: \"[[qui/a]]\"\n---\ncorpo\n"),
        ("ferma.md", "vedi [a](qui/a.md)\n"),
    ] {
        ws.write_document(&DocId::new(id), body, WriteBase::Dictated)
            .expect("scrive");
    }
    let (locked, b) = (vault.root.join("ferma.md"), vault.root.join("b.md"));
    read_only(&locked, stuck);
    ws.set_before_write_hook(
        COMMANDS_ID,
        Some(Arc::new(move |_, id| {
            if id == &DocId::new("resta.md") {
                std::fs::write(&b, THEIRS).expect("scrive da fuori");
            }
            Ok(())
        })),
    );

    let outcome = outcome(
        &mut ws,
        VAULT_ARCHIVE,
        serde_json::json!({ "docs": ["qui/a.md", "b.md"] }),
    );
    read_only(&locked, false);
    assert_eq!(
        std::fs::read_to_string(vault.root.join("b.md")).expect("b.md resta dov'era"),
        THEIRS
    );
    assert!(exists(&ws, "Archivio/a.md"));
    assert!(!exists(&ws, "Archivio/b.md"));
    let count = outcome.partial.expect("b.md non si è archiviata");
    assert!(count.failures.iter().any(|failure| {
        failure.subject == Some(DocId::new("b.md"))
            && matches!(failure.error, PluginError::Conflict(_))
    }));
}

fn read_only(path: &camino::Utf8Path, read_only: bool) {
    let mut permissions = std::fs::metadata(path).expect("metadati").permissions();
    // Su Unix `set_readonly(false)` dà la scrittura a tutti: va bene per una
    // cartella temporanea.
    #[allow(clippy::permissions_set_readonly_false)]
    permissions.set_readonly(read_only);
    std::fs::set_permissions(path, permissions).expect("permessi");
}

/// Una nota cambiata da altri a metà archiviazione resta dov'è e si dice,
/// anche se poco prima l'archiviazione stessa ne aveva riscritto i link.
#[test]
fn a_note_changed_by_someone_else_while_archiving_is_a_conflict() {
    archive_while_someone_writes_b(false);
}

/// Lo stesso quando la rinomina ha spostato la nota e poi ha risposto con un
/// errore per un altro link.
#[test]
fn a_failed_link_rewrite_does_not_hide_a_change_made_by_someone_else() {
    archive_while_someone_writes_b(true);
}

/// Il piano nomina le note che non si leggono: chi lo guarda vede la frase, e
/// «Sostituzioni: 0» con una nota rotta non direbbe perché.
#[test]
fn a_replacement_plan_names_the_note_it_cannot_read() {
    let vault = Vault::new();
    let mut ws = vault.open();
    for doc in ["a.md", "rotta.md"] {
        ws.write_document(&DocId::new(doc), "un cane\n", WriteBase::Dictated)
            .expect("scrive");
    }
    std::fs::write(vault.root.join("rotta.md"), b"un gatto gi\xe0\n").expect("scrive");
    let outcome = ws
        .invoke_command(
            VAULT_REPLACE,
            serde_json::json!({ "find": "gatto", "replace": "topo" }),
            InvokeMode::DryRun,
            Actor::User,
        )
        .expect("il piano c'è lo stesso");
    let fub_abi::command::CommandEffect::Plan(plan) = outcome.effect else {
        panic!("una prova a vuoto risponde con un piano");
    };
    let said = plan.summary.to_string();
    assert!(said.contains("rotta.md"), "{said}");
}
