// Senza le cargo feature `lavagna` e `commands` (l'annulla e il cestino) i
// comandi non ci sono, e un test che li nomina non avrebbe un soggetto.
#![cfg(all(feature = "lavagna", feature = "commands"))]
//! **I link seguono i blocchi fra una nota e una lavagna**, attraverso il
//! kernel vero e i formati veri: quelli che un blocco si porta dietro, quelli
//! che dal resto del vault lo nominano, e ciò che l'annulla rimette.

use camino::Utf8PathBuf;
use fub_abi::command::{CommandEffect, CommandOutcome, InvokeMode};
use fub_abi::edit::WriteBase;
use fub_abi::event::Actor;
use fub_abi::model::{DocId, LinkTarget};
use fub_abi::traits::{IndexQuery, IndexResult};
use fub_abi::PluginError;
use fub_features::lavagna::{CANVAS_FROM_NOTE, CANVAS_TO_NOTE};
use fub_features::{CoreCommands, LavagnaCommands, COMMANDS_ID, LAVAGNA_ID, VAULT_UNDO};
use fub_format_canvas::CanvasProvider;
use fub_format_markdown::MarkdownProvider;
use fub_kernel::{FormatRegistry, Workspace};
use serde_json::{json, Value};

/// Un vault con questi file, e i comandi che servono.
pub(crate) fn vault(files: &[(&str, &str)]) -> (tempfile::TempDir, Workspace) {
    let dir = tempfile::tempdir().expect("tempdir");
    let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("utf8");
    for (path, text) in files {
        let path = root.join(path);
        std::fs::create_dir_all(path.parent().expect("una cartella")).expect("la cartella");
        std::fs::write(path, text).expect("si scrive");
    }
    let mut registry = FormatRegistry::new();
    registry.register(MarkdownProvider::boxed()).expect("note");
    registry.register(CanvasProvider::boxed()).expect("lavagne");
    let mut ws = Workspace::new(&root, registry).expect("il vault si apre");
    for (id, catalog) in [
        (LAVAGNA_ID, fub_features::lavagna::catalog()),
        (COMMANDS_ID, fub_features::commands::catalog()),
    ] {
        ws.register_plugin(
            fub_abi::traits::PluginManifest::core(id, id).speaking("it", catalog),
            fub_kernel::Trust::Core,
        )
        .expect("dichiarato");
    }
    ws.register_command_provider(LAVAGNA_ID, Box::new(LavagnaCommands))
        .expect("registrato");
    ws.register_command_provider(COMMANDS_ID, Box::new(CoreCommands))
        .expect("registrato");
    ws.reindex().expect("reindex");
    (dir, ws)
}

pub(crate) fn invoke(ws: &mut Workspace, command: &str, args: Value) -> CommandOutcome {
    ws.invoke_command(command, args, InvokeMode::Apply, Actor::User)
        .expect("va")
}

pub(crate) fn source(ws: &Workspace, id: &str) -> String {
    ws.read_source(&DocId::new(id)).expect("legge")
}

pub(crate) fn opened(outcome: &CommandOutcome) -> String {
    match &outcome.effect {
        CommandEffect::Navigate { doc } => doc.as_str().to_string(),
        other => panic!("il file nuovo si apre, non {other:?}"),
    }
}

pub(crate) fn said(outcome: &CommandOutcome) -> String {
    outcome.notify.as_ref().expect("si racconta").to_string()
}

/// Porta su una lavagna i byte di `doc` da `first` a `last` compresi.
pub(crate) fn to_board(
    ws: &mut Workspace,
    doc: &str,
    first: &str,
    last: &str,
    more: Value,
) -> CommandOutcome {
    let text = source(ws, doc);
    let start = text.find(first).expect("l'inizio c'è");
    let end = text.rfind(last).expect("la fine c'è") + last.len();
    let mut args = json!({ "doc": doc, "at": [start, end], "text": &text[start..end] });
    for (key, value) in more.as_object().into_iter().flatten() {
        args[key] = value.clone();
    }
    invoke(ws, CANVAS_FROM_NOTE, args)
}

pub(crate) fn texts(ws: &Workspace, board: &str) -> Vec<String> {
    let canvas: Value = serde_json::from_str(&source(ws, board)).expect("JSON");
    canvas["nodes"]
        .as_array()
        .expect("schede")
        .iter()
        .map(|card| card["text"].as_str().unwrap_or_default().to_string())
        .collect()
}

/// Una lavagna di schede di testo in colonna.
pub(crate) fn board(cards: &[(&str, &str)]) -> String {
    let nodes: Vec<Value> = cards
        .iter()
        .enumerate()
        .map(|(row, (id, text))| {
            json!({ "id": id, "type": "text", "text": text,
                    "x": 0, "y": row * 100, "width": 200, "height": 60 })
        })
        .collect();
    json!({ "nodes": nodes, "edges": [] }).to_string()
}

/// Dove porta `[[page#heading]]` scritto in `from`: il file, e se il punto
/// si trova.
pub(crate) fn lands(ws: &Workspace, from: &str, page: &str, heading: &str) -> (String, bool) {
    let target = LinkTarget::Wiki {
        page: page.into(),
        heading: Some(heading.into()),
        block: None,
    };
    match ws
        .query_index(IndexQuery::Resolve {
            target,
            from: Some(DocId::new(from)),
        })
        .expect("risolve")
    {
        IndexResult::Resolved(Some(found)) => (found.doc.as_str().to_string(), found.at.is_some()),
        other => panic!("non risolve: {other:?}"),
    }
}

#[test]
fn lavagna_link_a_cio_che_resta_nella_nota_la_nominano() {
    for eol in ["\n", "\r\n"] {
        let text = "# Uno\n\nQui. ^resta\n\nVedi [[#Uno|su]], ![[#^resta]] e [x](#uno \"t\").\n\n```\n[[#Uno]] [x](#uno)\n```\n\nFine `[[#Uno]]`.\n"
            .replace('\n', eol);
        let (_dir, mut ws) = vault(&[("Mostra.md", &text)]);
        let there = to_board(&mut ws, "Mostra.md", "Vedi", "Fine `[[#Uno]]`.", json!({}));
        assert_eq!(
            texts(&ws, &opened(&there)),
            [
                "Vedi [[Mostra#Uno|su]], ![[Mostra#^resta]] e [x](Mostra.md#uno \"t\").",
                "```\n[[#Uno]] [x](#uno)\n```",
                "Fine `[[#Uno]]`.",
            ]
        );
        assert_eq!(
            lands(&ws, "Mostra.canvas", "Mostra", "Uno"),
            ("Mostra.md".into(), true)
        );
        invoke(&mut ws, VAULT_UNDO, Value::Null);
        assert_eq!(source(&ws, "Mostra.md"), text);
    }
}

#[test]
fn lavagna_link_relativi_partono_dalla_cartella_della_lavagna() {
    let text = "Vedi [x](Altra.md#uno), ![f](img/a.png), [r](/Progetti/Altra.md), [w](https://a.b) e [[Altra]].\n";
    let files = [
        ("Progetti/Mostra.md", text),
        ("Progetti/Altra.md", "# Uno\n"),
        ("Progetti/img/a.png", "png"),
    ];
    let (_dir, mut ws) = vault(&files);
    let there = to_board(
        &mut ws,
        "Progetti/Mostra.md",
        "Vedi",
        ".",
        json!({ "folder": "Tavole" }),
    );
    assert_eq!(opened(&there), "Tavole/Mostra.canvas");
    assert_eq!(
        texts(&ws, "Tavole/Mostra.canvas"),
        ["Vedi [x](../Progetti/Altra.md#uno), ![f](../Progetti/img/a.png), [r](/Progetti/Altra.md), [w](https://a.b) e [[Altra]]."]
    );
    // Il ritorno in un'altra cartella ancora li riscrive da lì.
    let back = invoke(
        &mut ws,
        CANVAS_TO_NOTE,
        json!({ "doc": "Tavole/Mostra.canvas", "folder": "Progetti" }),
    );
    assert_eq!(source(&ws, &opened(&back)), text);

    // Accanto alla nota non cambia niente.
    let (_dir, mut ws) = vault(&files);
    let there = to_board(&mut ws, "Progetti/Mostra.md", "Vedi", ".", json!({}));
    assert_eq!(texts(&ws, &opened(&there)), [text.trim_end()]);
}

#[test]
fn lavagna_link_fra_due_blocchi_portati_insieme_restano_come_sono() {
    let text = "# Uno\n\n## Due\n\nA [[#Tre]] e [[#^id]].\n\n## Tre\n\nB [x](#due). ^id\n";
    let (_dir, mut ws) = vault(&[("Mostra.md", text)]);
    let there = to_board(&mut ws, "Mostra.md", "## Due", "^id", json!({}));
    let on_board = opened(&there);
    assert_eq!(
        texts(&ws, &on_board),
        [
            "## Due\n\nA [[#Tre]] e [[#^id]].",
            "## Tre\n\nB [x](#due). ^id"
        ]
    );
    assert_eq!(lands(&ws, &on_board, "", "Tre"), (on_board.clone(), true));
    let back = invoke(&mut ws, CANVAS_TO_NOTE, json!({ "doc": on_board }));
    assert_eq!(
        source(&ws, &opened(&back)),
        text[text.find("## Due").unwrap()..]
    );
}

/// Un link a un titolo portato va alla lavagna, da ogni nota; uno a un
/// blocco (`^id`) resta com'è, perché una lavagna non ha id di blocco, e
/// l'esito lo conta.
#[test]
fn lavagna_link_a_cio_che_se_ne_va_seguono_i_titoli_e_contano_i_blocchi() {
    let text =
        "# Uno\n\nVedi [[#Percorso|qui]] e [p](#percorso).\n\n## Percorso ^perc\n\nSala. ^sala\n";
    let other = "[[Mostra#Percorso]] ![[Mostra#^sala]] [[Mostra#Uno]] [[Mostra]] [x](../Mostra.md#percorso)\n";
    let (_dir, mut ws) = vault(&[("Mostra.md", text), ("Note/Altra.md", other)]);
    let there = to_board(&mut ws, "Mostra.md", "## Percorso", "^sala", json!({}));
    assert_eq!(
        source(&ws, "Mostra.md"),
        "# Uno\n\nVedi [[Mostra.canvas#Percorso|qui]] e [p](Mostra.canvas#percorso).\n"
    );
    assert_eq!(
        source(&ws, "Note/Altra.md"),
        "[[Mostra.canvas#Percorso]] ![[Mostra#^sala]] [[Mostra#Uno]] [[Mostra]] [x](../Mostra.canvas#percorso)\n"
    );
    assert_eq!(
        lands(&ws, "Note/Altra.md", "Mostra.canvas", "Percorso"),
        ("Mostra.canvas".into(), true)
    );
    assert_eq!(
        said(&there),
        "Portato sulla lavagna «Mostra»: una scheda. Un link a un suo blocco (^id) non ci arriva più: per riaverlo, annulla."
    );

    // Una lavagna non ha id di blocco, nemmeno quello di un titolo.
    for id in ["sala", "perc"] {
        let target = LinkTarget::Wiki {
            page: "Mostra.canvas".into(),
            heading: None,
            block: Some(id.into()),
        };
        let found = ws
            .query_index(IndexQuery::Resolve { target, from: None })
            .expect("risolve");
        assert!(
            matches!(&found, IndexResult::Resolved(Some(at)) if at.at.is_none()),
            "{found:?}"
        );
    }

    // Nella stessa nota tornano tutti com'erano.
    invoke(
        &mut ws,
        CANVAS_TO_NOTE,
        json!({ "doc": "Mostra.canvas", "to": "Mostra.md" }),
    );
    assert_eq!(source(&ws, "Mostra.md"), text);
    assert_eq!(source(&ws, "Note/Altra.md"), other);

    // Un annulla solo per gesto, su tutti i file.
    invoke(&mut ws, VAULT_UNDO, Value::Null);
    invoke(&mut ws, VAULT_UNDO, Value::Null);
    assert_eq!(source(&ws, "Mostra.md"), text);
    assert_eq!(source(&ws, "Note/Altra.md"), other);
}

#[test]
fn lavagna_link_persi_si_contano_tutti_anche_fra_le_schede() {
    let text = "Uno [[#^due]] e [x](#^due).\n\nDue. ^due\n\nResta [[#^due]].\n";
    let (_dir, mut ws) = vault(&[("Mostra.md", text)]);
    let there = to_board(&mut ws, "Mostra.md", "Uno", "Due. ^due", json!({}));
    assert_eq!(
        said(&there),
        "Portato sulla lavagna «Mostra»: 2 schede. 3 link ai loro blocchi (^id) non ci arrivano più: per riaverli, annulla."
    );
    assert_eq!(source(&ws, "Mostra.md"), "Resta [[#^due]].\n");
}

#[test]
fn lavagna_link_di_una_copia_non_cambiano_il_resto() {
    let text = "# Uno\n\nVedi [[#Percorso]].\n\n## Percorso\n\nDa [[#Uno]], [[#Percorso]] e [[Mostra#Percorso]], [x](Mostra.md#percorso).\n";
    let other = "[[Mostra#Percorso]]\n";
    let (_dir, mut ws) = vault(&[("Mostra.md", text), ("Altra.md", other)]);
    let there = to_board(
        &mut ws,
        "Mostra.md",
        "## Percorso",
        "percorso).",
        json!({ "keep": true }),
    );
    assert_eq!(source(&ws, "Mostra.md"), text);
    assert_eq!(source(&ws, "Altra.md"), other);
    assert_eq!(
        texts(&ws, &opened(&there)),
        ["## Percorso\n\nDa [[Mostra#Uno]], [[#Percorso]] e [[Mostra#Percorso]], [x](Mostra.md#percorso)."]
    );
    assert_eq!(said(&there), "Copiato sulla lavagna «Mostra»: una scheda.");

    // Anche dalla lavagna: la copia nomina la lavagna, e basta.
    let cards = board(&[
        ("aaaa", "# A"),
        ("bbbb", "# B\n\n[[#A]] [[#B]] [[Idee.canvas#B]]"),
    ]);
    let linking = "[[Idee.canvas#B]]\n";
    let (_dir, mut ws) = vault(&[("Idee.canvas", &cards), ("Altra.md", linking)]);
    let back = invoke(
        &mut ws,
        CANVAS_TO_NOTE,
        json!({ "doc": "Idee.canvas", "ids": "bbbb", "keep": true }),
    );
    assert_eq!(
        source(&ws, &opened(&back)),
        "# B\n\n[[Idee.canvas#A]] [[#B]] [[Idee.canvas#B]]\n"
    );
    assert_eq!(source(&ws, "Idee.canvas"), cards);
    assert_eq!(source(&ws, "Altra.md"), linking);
}

/// Il ritorno: la scheda che se ne va nomina la lavagna per ciò che resta
/// là, e chi la nominava (altre note, le schede che restano, la nota
/// d'arrivo) la trova nella nota.
#[test]
fn lavagna_link_di_una_scheda_la_seguono_nella_nota() {
    // «è» e le virgolette sono escape nel JSON; un link nel codice è codice.
    let cards = board(&[
        ("aaaa", "# Arrivo\n\nCosì \"è\": [[#Sala è]] `[[#Sala è]]` [[#^x]]"),
        ("bbbb", "# Sala è\n\nDa\t\"lì\" [[#Arrivo]] 🎨 [x](#arrivo), [[#Nessuno]] e [[#^x]], `[[#Arrivo]]` [y](img/è.md)"),
    ])
    .replace('è', "\\u00e8")
    .replace("🎨", "\\ud83c\\udfa8");
    let diary = "Vedi [[Idee.canvas#Sala è]].\n";
    let (_dir, mut ws) = vault(&[
        ("Tavole/Idee.canvas", &cards),
        ("Tavole/img/è.md", "x\n"),
        ("Note/Diario.md", diary),
        (
            "Altra.md",
            "[[Idee.canvas#Sala è|s]] [[Idee.canvas#Arrivo]]\n",
        ),
    ]);
    invoke(
        &mut ws,
        CANVAS_TO_NOTE,
        json!({ "doc": "Tavole/Idee.canvas", "ids": "bbbb", "to": "Note/Diario.md" }),
    );
    assert_eq!(
        source(&ws, "Note/Diario.md"),
        "Vedi [[#Sala è]].\n\n# Sala è\n\nDa\t\"lì\" [[Idee.canvas#Arrivo]] 🎨 [x](../Tavole/Idee.canvas#arrivo), [[#Nessuno]] e [[#^x]], `[[#Arrivo]]` [y](../Tavole/img/è.md)\n"
    );
    assert_eq!(
        texts(&ws, "Tavole/Idee.canvas"),
        ["# Arrivo\n\nCosì \"è\": [[Diario#Sala è]] `[[#Sala è]]` [[#^x]]"]
    );
    assert_eq!(
        source(&ws, "Altra.md"),
        "[[Diario#Sala è|s]] [[Idee.canvas#Arrivo]]\n"
    );
    invoke(&mut ws, VAULT_UNDO, Value::Null);
    assert_eq!(source(&ws, "Tavole/Idee.canvas"), cards);
    assert_eq!(source(&ws, "Note/Diario.md"), diary);
}

/// Le schede che la lavagna d'arrivo aveva già nominano il titolo che
/// arriva, e il nome di un gruppo è un titolo della lavagna.
#[test]
fn lavagna_link_delle_schede_che_c_erano_seguono_il_titolo() {
    let cards = board(&[("aaaa", "Vedi [[Mostra#Due]] e [[Mostra#Uno]]")]);
    let text = "# Uno\n\n## Due\n\nTesto.\n";
    let (_dir, mut ws) = vault(&[("Mostra.md", text), ("Idee.canvas", &cards)]);
    to_board(
        &mut ws,
        "Mostra.md",
        "## Due",
        "Testo.",
        json!({ "to": "Idee.canvas" }),
    );
    assert_eq!(
        texts(&ws, "Idee.canvas"),
        ["Vedi [[#Due]] e [[Mostra#Uno]]", "## Due\n\nTesto."]
    );
    invoke(&mut ws, VAULT_UNDO, Value::Null);
    assert_eq!(source(&ws, "Idee.canvas"), cards);

    let group = json!({ "nodes": [
        { "id": "gruppo", "type": "group", "label": "Da fare", "x": 0, "y": 0, "width": 400, "height": 400 },
        { "id": "dentro", "type": "text", "text": "Dentro", "x": 20, "y": 20, "width": 200, "height": 60 }
    ], "edges": [] })
    .to_string();
    let (_dir, mut ws) = vault(&[
        ("Idee.canvas", &group),
        ("Altra.md", "[[Idee.canvas#Da fare]]\n"),
    ]);
    invoke(&mut ws, CANVAS_TO_NOTE, json!({ "doc": "Idee.canvas" }));
    assert_eq!(source(&ws, "Altra.md"), "[[Idee#Da fare]]\n");
    assert_eq!(
        lands(&ws, "Altra.md", "Idee", "Da fare"),
        ("Idee.md".into(), true)
    );
}

/// Una lavagna nuova con lo stesso nome più in alto prenderebbe il nome
/// solo: la nota si nomina col percorso.
#[test]
fn lavagna_link_alla_nota_di_un_altra_cartella_col_nome_della_lavagna() {
    let text = "# Uno\n\nVedi [[#Uno]].\n";
    let (_dir, mut ws) = vault(&[("A/B/Mostra.md", text), ("A/Altra.md", "x\n")]);
    let there = to_board(
        &mut ws,
        "A/B/Mostra.md",
        "Vedi",
        ".",
        json!({ "folder": "A" }),
    );
    assert_eq!(opened(&there), "A/Mostra.canvas");
    assert_eq!(texts(&ws, "A/Mostra.canvas"), ["Vedi [[A/B/Mostra#Uno]]."]);
    assert_eq!(
        lands(&ws, "A/Mostra.canvas", "A/B/Mostra", "Uno"),
        ("A/B/Mostra.md".into(), true)
    );
}

/// La nota di partenza cambiata ferma tutto, anche i link delle altre.
#[test]
fn lavagna_link_una_nota_cambiata_non_riscrive_le_altre() {
    let text = "# Uno\n\n## Due\n";
    let (_dir, mut ws) = vault(&[("Mostra.md", text), ("Altra.md", "[[Mostra#Due]]\n")]);
    let start = text.find("## Due").unwrap();
    ws.write_document(
        &DocId::new("Mostra.md"),
        "# Altro testo, più lungo\n",
        WriteBase::Dictated,
    )
    .expect("scrive");
    let error = ws
        .invoke_command(
            CANVAS_FROM_NOTE,
            json!({ "doc": "Mostra.md", "at": [start, start + 6], "text": "## Due" }),
            InvokeMode::Apply,
            Actor::User,
        )
        .expect_err("è cambiata");
    assert!(matches!(error, PluginError::Conflict(_)), "{error:?}");
    assert_eq!(source(&ws, "Altra.md"), "[[Mostra#Due]]\n");
}
