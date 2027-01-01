// Senza la cargo feature `outline` il modulo non è compilato, e il banco non ha
// un soggetto.
#![cfg(feature = "outline")]
//! `heading.rename` attraverso il kernel vero: il titolo, i link della nota e
//! quelli delle altre, ciò che non va toccato, l'anteprima e l'annulla.

use camino::Utf8PathBuf;
use fub_abi::command::{CommandEffect, InvokeMode, UndoStep};
use fub_abi::event::Actor;
use fub_abi::traits::PluginManifest;
use fub_features::{OutlineCommands, HEADING_RENAME, OUTLINE_ID};
use fub_format_markdown::MarkdownProvider;
use fub_kernel::{FormatRegistry, Workspace};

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

    fn put(&self, rel: &str, body: &str) {
        std::fs::write(self.root.join(rel), body).unwrap();
    }

    fn read(&self, rel: &str) -> String {
        std::fs::read_to_string(self.root.join(rel)).unwrap()
    }

    fn open(&self) -> Workspace {
        let mut registry = FormatRegistry::new();
        registry
            .register(MarkdownProvider::boxed())
            .expect("nessun conflitto di estensioni");
        registry
            .register(Box::new(fub_format_canvas::CanvasProvider::new()))
            .expect("nessun conflitto di estensioni");
        let mut ws = Workspace::new(&self.root, registry).expect("l'apertura del vault riesce");
        ws.register_plugin(
            PluginManifest::core(OUTLINE_ID, OUTLINE_ID)
                .speaking("it", fub_features::outline::catalog()),
            fub_kernel::Trust::Core,
        )
        .expect("dichiarato");
        ws.register_command_provider(OUTLINE_ID, Box::new(OutlineCommands))
            .expect("comandi");
        ws.reindex().expect("reindex");
        ws
    }
}

const NOTA: &str = "# Nota\n\n## Piano iniziale ##\n\nVedi [[#Piano iniziale]].\n\n## Altro\n";
const A: &str = "Il [[Nota#Piano iniziale|piano]], ![[Nota#piano-iniziale]] e [[Nota#Altro]].\n";
const B: &str = "Un omonimo: [[Altra#Piano iniziale]].\n";
const ALTRA: &str = "## Piano iniziale\n";

#[test]
fn the_heading_and_the_links_to_it_are_renamed_and_undone() {
    let vault = Vault::new();
    vault.put("Nota.md", NOTA);
    vault.put("a.md", A);
    vault.put("b.md", B);
    vault.put("Altra.md", ALTRA);
    let mut ws = vault.open();
    let args = serde_json::json!({"doc": "Nota.md", "heading": "Piano iniziale", "new_heading": "Piano finale"});

    let plan = ws
        .invoke_command(
            HEADING_RENAME,
            args.clone(),
            InvokeMode::DryRun,
            Actor::User,
        )
        .unwrap();
    let CommandEffect::Plan(plan) = plan.effect else {
        panic!("un'anteprima")
    };
    assert_eq!(plan.docs.len(), 2);
    assert_eq!(vault.read("Nota.md"), NOTA);

    let done = ws
        .invoke_command(HEADING_RENAME, args.clone(), InvokeMode::Apply, Actor::User)
        .unwrap();
    assert!(done.partial.is_none(), "{:?}", done.partial);
    assert_eq!(
        vault.read("Nota.md"),
        "# Nota\n\n## Piano finale ##\n\nVedi [[#Piano finale]].\n\n## Altro\n"
    );
    assert_eq!(
        vault.read("a.md"),
        "Il [[Nota#Piano finale|piano]], ![[Nota#Piano finale]] e [[Nota#Altro]].\n"
    );
    assert_eq!(vault.read("b.md"), B, "un'altra nota con lo stesso titolo");
    assert_eq!(vault.read("Altra.md"), ALTRA);

    // Il titolo vecchio non c'è più: rieseguire è un errore, non una scrittura.
    assert!(ws
        .invoke_command(HEADING_RENAME, args, InvokeMode::Apply, Actor::User)
        .is_err());

    for step in done.undo.unwrap().steps {
        let UndoStep::Edit(planned) = step else {
            panic!("un edit inverso")
        };
        ws.apply_edit(&planned.doc, planned.edit).unwrap();
    }
    assert_eq!(vault.read("Nota.md"), NOTA);
    assert_eq!(vault.read("a.md"), A);
}

/// Un link in una proprietà segue il titolo come quelli del testo: nella nota
/// stessa, in una nota che la nomina solo lì, dentro un elenco, fra virgolette
/// di ogni tipo; un omonimo, un altro titolo e un commento restano com'erano.
#[test]
fn links_in_the_properties_follow_the_heading() {
    let nota = "---\nvai: \"[[#Piano iniziale]]\"\n---\n\n## Piano iniziale\n\n## Altro\n";
    let a = "---\nprogetto: \"[[Nota#Piano iniziale|il piano]]\"\n\
             elenco: ['[[Nota#piano-iniziale]]', \"[[Nota#Altro]]\"]\n\
             # \"[[Nota#Piano iniziale]]\"\n\
             altra: \"[[Altra#Piano iniziale]]\"\nintera: \"[[Nota]]\"\n---\n\nTesto.\n";
    let vault = Vault::new();
    vault.put("Nota.md", nota);
    vault.put("a.md", a);
    vault.put("Altra.md", ALTRA);
    let mut ws = vault.open();
    let args = serde_json::json!({
        "doc": "Nota.md", "heading": "Piano iniziale", "new_heading": "L'ultimo \"piano\""
    });
    let done = ws
        .invoke_command(HEADING_RENAME, args, InvokeMode::Apply, Actor::User)
        .unwrap();
    assert!(done.partial.is_none(), "{:?}", done.partial);
    assert_eq!(
        vault.read("Nota.md"),
        "---\nvai: \"[[#L'ultimo \\\"piano\\\"]]\"\n---\n\n## L'ultimo \"piano\"\n\n## Altro\n"
    );
    assert_eq!(
        vault.read("a.md"),
        a.replacen("Nota#Piano iniziale|", "Nota#L'ultimo \\\"piano\\\"|", 1)
            .replace("Nota#piano-iniziale", "Nota#L''ultimo \"piano\"")
    );
    for step in done.undo.unwrap().steps {
        let UndoStep::Edit(planned) = step else {
            panic!("un edit inverso")
        };
        ws.apply_edit(&planned.doc, planned.edit).unwrap();
    }
    assert_eq!(vault.read("Nota.md"), nota);
    assert_eq!(vault.read("a.md"), a);
}

#[test]
fn a_rename_that_would_mislead_the_links_is_refused() {
    let vault = Vault::new();
    let body = "## Zero\n\n## Uno\n\n## **Forte**\n\n## Uno\n\n## Due\n\n## In fondo ^quattro\n";
    vault.put("Nota.md", body);
    let mut ws = vault.open();
    for (heading, new_heading) in [
        ("Forte", "Debole"),    // formattazione nel testo
        ("Due", "Uno"),         // un titolo precedente ha già quel nome
        ("Uno", "Primo"),       // l'omonimo passerebbe da uno-1 a uno
        ("Due", "Tre|quattro"), // non sta in un link
        ("Zero", "Quattro"),    // i link per id andrebbero dal quarto a questo
        ("Manca", "Altro"),
    ] {
        let args =
            serde_json::json!({"doc": "Nota.md", "heading": heading, "new_heading": new_heading});
        assert!(
            ws.invoke_command(HEADING_RENAME, args, InvokeMode::Apply, Actor::User)
                .is_err(),
            "{heading} → {new_heading}"
        );
    }
    assert_eq!(vault.read("Nota.md"), body);
}

/// Il formato legge `<b>` come un segno: il titolo sarebbe «Fine», e i link
/// scritti col nome intero non lo troverebbero.
#[test]
fn a_name_the_format_reads_differently_changes_nothing() {
    let vault = Vault::new();
    vault.put("Nota.md", NOTA);
    vault.put("a.md", A);
    let mut ws = vault.open();
    let rename = |to: &str| serde_json::json!({"doc": "Nota.md", "heading": "Piano iniziale", "new_heading": to});
    // `*Fine*` risponde ancora al nome, ma il titolo sarebbe «Fine».
    for name in ["Fine <b>", "*Fine*"] {
        assert!(
            ws.invoke_command(HEADING_RENAME, rename(name), InvokeMode::Apply, Actor::User)
                .is_err(),
            "{name}"
        );
        assert_eq!(vault.read("Nota.md"), NOTA);
        assert_eq!(vault.read("a.md"), A);
    }
    // Un segno che resta testo va bene.
    ws.invoke_command(
        HEADING_RENAME,
        rename("Se a < b"),
        InvokeMode::Apply,
        Actor::User,
    )
    .unwrap();
    assert!(vault.read("a.md").contains("[[Nota#Se a < b|piano]]"));
}

#[test]
fn markdown_links_keep_the_way_their_fragment_was_written() {
    let vault = Vault::new();
    let nota =
        "## Piano iniziale\n\n[qui](#piano-iniziale) e [[Nota#Piano iniziale]].\n\n## Altro\n";
    let c = "[uno](Nota.md#piano-iniziale) [due](Nota.md#Piano%20iniziale) \
             [tre](<Nota.md#Piano iniziale>) [quattro](Altra.md#piano-iniziale) \
             [cinque](Nota.md#altro) [sei](Nota.md#^blocco)\n[sette ![x](Nota.md#piano-iniziale.png)](Nota.md#piano-iniziale)\n";
    vault.put("Nota.md", nota);
    vault.put("c.md", c);
    vault.put("Altra.md", ALTRA);
    let mut ws = vault.open();
    let args = serde_json::json!({"doc": "Nota.md", "heading": "Piano iniziale", "new_heading": "Piano finale"});
    let done = ws
        .invoke_command(HEADING_RENAME, args, InvokeMode::Apply, Actor::User)
        .unwrap();
    assert!(done.partial.is_none(), "{:?}", done.partial);
    assert_eq!(
        vault.read("Nota.md"),
        "## Piano finale\n\n[qui](#piano-finale) e [[Nota#Piano finale]].\n\n## Altro\n",
        "un link della nota a sé stessa, scritto col suo nome, è un link a questo titolo"
    );
    assert_eq!(
        vault.read("c.md"),
        "[uno](Nota.md#piano-finale) [due](Nota.md#Piano%20finale) \
         [tre](<Nota.md#Piano%20finale>) [quattro](Altra.md#piano-iniziale) \
         [cinque](Nota.md#altro) [sei](Nota.md#^blocco)\n[sette ![x](Nota.md#piano-iniziale.png)](Nota.md#piano-finale)\n"
    );
    assert_eq!(vault.read("Altra.md"), ALTRA);
}

/// Il campo «Documento» scritto a mano (#486): «nota» è la sola nota che si
/// chiama così, e il titolo si rinomina lì.
#[test]
fn a_heading_of_a_note_written_by_name_is_renamed() {
    let vault = Vault::new();
    vault.put("Nota.md", NOTA);
    let mut ws = vault.open();
    let args = serde_json::json!({"doc": "nota", "heading": "Piano iniziale", "new_heading": "Piano finale"});
    ws.invoke_command(HEADING_RENAME, args, InvokeMode::Apply, Actor::User)
        .expect("il nome nomina la sola nota");
    assert_eq!(
        vault.read("Nota.md"),
        "# Nota\n\n## Piano finale ##\n\nVedi [[#Piano finale]].\n\n## Altro\n"
    );
}

#[test]
fn a_link_in_a_table_keeps_its_escaped_pipe() {
    const NOTA_T: &str = "\
        # Nota\n\n## Piano iniziale\n\n\
        | a | b |\n| --- | --- |\n\
        | [[#Piano iniziale\\|qui]] | x |\n";
    const A_T: &str = "\
        | a | b |\n| --- | --- |\n\
        | [[Nota#Piano iniziale\\|piano]] | ![[Nota#Piano iniziale \\|p]] |\n\
        | [[Nota#Piano iniziale]] | y |\n";

    let vault = Vault::new();
    vault.put("Nota.md", NOTA_T);
    vault.put("a.md", A_T);
    let mut ws = vault.open();
    let args = serde_json::json!({"doc": "Nota.md", "heading": "Piano iniziale", "new_heading": "Piano finale"});

    let done = ws
        .invoke_command(HEADING_RENAME, args, InvokeMode::Apply, Actor::User)
        .unwrap();
    assert!(done.partial.is_none(), "{:?}", done.partial);
    assert_eq!(
        vault.read("Nota.md"),
        NOTA_T.replace("Piano iniziale", "Piano finale")
    );
    assert_eq!(
        vault.read("a.md"),
        A_T.replace("Piano iniziale", "Piano finale")
    );

    for step in done.undo.unwrap().steps {
        let UndoStep::Edit(planned) = step else {
            panic!("un edit inverso")
        };
        ws.apply_edit(&planned.doc, planned.edit).unwrap();
    }
    assert_eq!(vault.read("Nota.md"), NOTA_T);
    assert_eq!(vault.read("a.md"), A_T);
}

#[test]
fn a_trailing_backslash_leaves_an_escaped_pipe_link_untouched() {
    const NOTA_T: &str = "\
        # Nota\n\n## Piano iniziale\n\n\
        | a | b |\n| --- | --- |\n\
        | [[#Piano iniziale\\|qui]] | x |\n";
    const A_T: &str = "\
        | a | b |\n| --- | --- |\n\
        | [[Nota#Piano iniziale\\|piano]] | ![[Nota#Piano iniziale \\|p]] |\n\
        | [[Nota#Piano iniziale]] | y |\n";

    let vault = Vault::new();
    vault.put("Nota.md", NOTA_T);
    vault.put("a.md", A_T);
    let mut ws = vault.open();
    let args = serde_json::json!({"doc": "Nota.md", "heading": "Piano iniziale", "new_heading": "Piano\\"});

    let done = ws
        .invoke_command(HEADING_RENAME, args, InvokeMode::Apply, Actor::User)
        .unwrap();
    assert!(done.partial.is_none(), "{:?}", done.partial);
    assert_eq!(
        vault.read("Nota.md"),
        "\
        # Nota\n\n## Piano\\\n\n\
        | a | b |\n| --- | --- |\n\
        | [[#Piano iniziale\\|qui]] | x |\n"
    );
    assert_eq!(
        vault.read("a.md"),
        "\
        | a | b |\n| --- | --- |\n\
        | [[Nota#Piano iniziale\\|piano]] | ![[Nota#Piano\\ \\|p]] |\n\
        | [[Nota#Piano\\]] | y |\n"
    );
}

/// In una lavagna il link sta dentro il JSON: il nome nuovo ci entra con i suoi
/// escape, e la scheda che mostra quella parte della nota la segue.
#[test]
fn a_canvas_follows_the_heading_and_stays_valid_json() {
    const TELA: &str = "{\n\t\"nodes\":[\n\t\t{\"id\":\"a\",\"type\":\"text\",\"text\":\"caff\\u00e9 \\ud83d\\ude00\\n[[Nota#Pi\\u0061no iniziale|qui]] e [[Nota#Altro]]\",\"x\":0,\"y\":0,\"width\":100,\"height\":60},\n\t\t{\"id\":\"b\",\"type\":\"file\",\"file\":\"Nota.md\",\"subpath\":\"#Piano iniziale\",\"x\":0,\"y\":100,\"width\":100,\"height\":60},\n\t\t{\"id\":\"c\",\"type\":\"file\",\"file\":\"Altra.md\",\"subpath\":\"#Piano iniziale\",\"x\":0,\"y\":200,\"width\":100,\"height\":60},\n\t\t{\"id\":\"d\",\"type\":\"file\",\"file\":\"Nota.md\",\"subpath\":\"#piano-iniziale\",\"x\":0,\"y\":300,\"width\":100,\"height\":60}\n\t],\n\t\"edges\":[]\n}\n";
    let vault = Vault::new();
    vault.put("Nota.md", NOTA);
    vault.put("Altra.md", ALTRA);
    vault.put("tela.canvas", TELA);
    let mut ws = vault.open();
    let args = serde_json::json!({"doc": "Nota.md", "heading": "Piano iniziale", "new_heading": "Via C:\\nuovo \"1\""});
    let done = ws
        .invoke_command(HEADING_RENAME, args, InvokeMode::Apply, Actor::User)
        .unwrap();
    assert!(done.partial.is_none(), "{:?}", done.partial);
    let expected = TELA
        .replace(
            "Nota#Pi\\u0061no iniziale",
            "Nota#Via C:\\\\nuovo \\\"1\\\"",
        )
        .replacen(
            "\"subpath\":\"#Piano iniziale\"",
            "\"subpath\":\"#Via C:\\\\nuovo \\\"1\\\"\"",
            1,
        )
        .replace("#piano-iniziale", "#via-cnuovo-1");
    assert_eq!(vault.read("tela.canvas"), expected);

    for step in done.undo.unwrap().steps {
        let UndoStep::Edit(planned) = step else {
            panic!("un edit inverso")
        };
        ws.apply_edit(&planned.doc, planned.edit).unwrap();
    }
    assert_eq!(vault.read("tela.canvas"), TELA);
}

/// Rinomina «Piano iniziale» di `Nota.md` nel vault con `tela.canvas` e
/// restituisce la lavagna di dopo, avendo provato che annullare la rimette.
fn canvas_after_rename(canvas: &str) -> String {
    let vault = Vault::new();
    vault.put("Nota.md", NOTA);
    vault.put("Altra.md", ALTRA);
    vault.put("tela.canvas", canvas);
    let mut ws = vault.open();
    let args = serde_json::json!({"doc": "Nota.md", "heading": "Piano iniziale", "new_heading": "Piano finale"});
    let done = ws
        .invoke_command(HEADING_RENAME, args, InvokeMode::Apply, Actor::User)
        .unwrap();
    assert!(done.partial.is_none(), "{:?}", done.partial);
    let after = vault.read("tela.canvas");
    for step in done.undo.unwrap().steps {
        let UndoStep::Edit(planned) = step else {
            panic!("un edit inverso")
        };
        ws.apply_edit(&planned.doc, planned.edit).unwrap();
    }
    assert_eq!(vault.read("tela.canvas"), canvas);
    after
}

/// Una scheda che mostra più sezioni le tiene tutte, che il titolo cambiato sia
/// la prima o un'altra.
#[test]
fn an_excerpt_of_many_sections_follows_the_heading() {
    const TELA: &str = "{\n\t\"nodes\":[\n\t\t{\"id\":\"a\",\"type\":\"file\",\"file\":\"Nota.md\",\"subpath\":\"#Piano iniziale\",\"fub:parts\":{\"kind\":\"sections\",\"sections\":[\"Piano iniziale\",\"Altro\"]},\"x\":0,\"y\":0,\"width\":100,\"height\":60},\n\t\t{\"id\":\"b\",\"type\":\"file\",\"file\":\"Nota.md\",\"subpath\":\"#Altro\",\"fub:parts\":{\"kind\":\"sections\",\"sections\":[\"Altro\",\"piano-iniziale\"]},\"x\":0,\"y\":100,\"width\":100,\"height\":60},\n\t\t{\"id\":\"c\",\"type\":\"file\",\"file\":\"Altra.md\",\"subpath\":\"#Piano iniziale\",\"fub:parts\":{\"kind\":\"sections\",\"sections\":[\"Piano iniziale\",\"Altro\"]},\"x\":0,\"y\":200,\"width\":100,\"height\":60}\n\t],\n\t\"edges\":[]\n}\n";
    let expected = TELA
        .replacen("#Piano iniziale", "#Piano finale", 1)
        .replacen("[\"Piano iniziale\"", "[\"Piano finale\"", 1)
        .replace("piano-iniziale", "piano-finale");
    assert_eq!(canvas_after_rename(TELA), expected);
}

/// Un link di una scheda di testo che si legge come il file di un'altra scheda
/// non dice dove porta quella scheda.
#[test]
fn a_link_named_as_another_card_does_not_move_that_card() {
    const TELA: &str = "{\n\t\"nodes\":[\n\t\t{\"id\":\"a\",\"type\":\"text\",\"text\":\"[Altra.md](Nota.md)\",\"x\":0,\"y\":0,\"width\":100,\"height\":60},\n\t\t{\"id\":\"b\",\"type\":\"file\",\"file\":\"Altra.md\",\"subpath\":\"#Piano iniziale\",\"x\":0,\"y\":100,\"width\":100,\"height\":60},\n\t\t{\"id\":\"c\",\"type\":\"file\",\"file\":\"Nota.md\",\"subpath\":\"#Piano iniziale\",\"x\":0,\"y\":200,\"width\":100,\"height\":60}\n\t],\n\t\"edges\":[]\n}\n";
    let at = TELA.rfind("#Piano iniziale").unwrap();
    let mut expected = TELA.to_string();
    expected.replace_range(at..at + "#Piano iniziale".len(), "#Piano finale");
    assert_eq!(canvas_after_rename(TELA), expected);
}
