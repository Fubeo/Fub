// Senza queste cargo feature i comandi non ci sono, e un test che li nomina non
// avrebbe un soggetto.
#![cfg(all(
    feature = "lavagna",
    feature = "commands",
    feature = "template",
    feature = "outline"
))]
//! **Le altre lavagne seguono ciò che si sposta o cambia nome**: i link delle
//! schede di testo e la parte che una scheda di file mostra, attraverso ogni
//! comando che porta via un titolo o un `^id`; e ciò che un blocco richiama da
//! lontano (le note a piè di pagina, i link per riferimento) quando passa fra
//! una nota e una lavagna.

use crate::lavagna_link::{board, invoke, lands, opened, said, source, texts, to_board, vault};
use fub_abi::model::{DocId, Span};
use fub_abi::session::{SelectionSet, ViewContext};
use fub_features::lavagna::CANVAS_TO_NOTE;
use fub_features::{
    OutlineCommands, TemplateCommands, HEADING_RENAME, NOTES_BLOCK_MOVE, NOTES_EXTRACT,
    NOTES_MERGE, NOTES_MOVE, NOTES_RENAME, OUTLINE_ID, TEMPLATE_ID, VAULT_UNDO,
};
use fub_kernel::Workspace;
use serde_json::{json, Value};

/// Il vault di [`vault`] anche coi comandi dei modelli e dei titoli.
fn whole(files: &[(&str, &str)]) -> (tempfile::TempDir, Workspace) {
    let (dir, mut ws) = vault(files);
    for (id, catalog) in [
        (TEMPLATE_ID, fub_features::template::catalog()),
        (OUTLINE_ID, fub_features::outline::catalog()),
    ] {
        ws.register_plugin(
            fub_abi::traits::PluginManifest::core(id, id).speaking("it", catalog),
            fub_kernel::Trust::Core,
        )
        .expect("dichiarato");
    }
    ws.register_command_provider(TEMPLATE_ID, Box::new(TemplateCommands))
        .expect("registrato");
    ws.register_command_provider(OUTLINE_ID, Box::new(OutlineCommands))
        .expect("registrato");
    (dir, ws)
}

const NOTE: &str = "# Uno\n\nResta.\n\n## Due\n\nTesto. ^id\n";

/// Una lavagna scritta a mano: spazi strani, campi sconosciuti e un escape che
/// una riscrittura intera cambierebbe.
fn other_board(file: &str, text: &str) -> String {
    let text = Value::from(text).to_string();
    format!(
        r##"{{ "x-mio":  [1,2 ],
  "nodes": [
    {{"id":"t","type":"text", "text":{text},"x":0,"y":0,"width":200,"height":60,"mio":"\u00e8"}},
    {{"id":"f","type":"file","file":"{file}", "subpath":"#Due","x":0,"y":100,"width":200,"height":60}},
    {{"id":"i","type":"file","file":"{file}","subpath":"#^id","x":0,"y":200,"width":200,"height":60}},
    {{"id":"r","type":"file","file":"{file}","subpath":"#Uno","x":0,"y":300,"width":200,"height":60}},
    {{"id":"p","type":"file","file":"{file}","subpath":"#Uno","fub:parts":{{"kind":"sections","sections":["Uno","Due"]}},"x":0,"y":400,"width":200,"height":60}},
    {{"id":"n","type":"file","file":"{file}","x":0,"y":500,"width":200,"height":60}}
  ],
  "edges":[] }}
"##
    )
}

const LINKS: &str =
    "È [[Riunione#Due|q]],\n![[Riunione#^id]] \"e\" [x](Riunione.md#due), [[Riunione#Uno]].";

fn select(ws: &mut Workspace, doc: &str, selected: &str) {
    let text = source(ws, doc);
    let at = text.find(selected).expect("la selezione");
    ws.set_active_context(Some(
        ViewContext::new("main")
            .with_doc(Some(DocId::new(doc)))
            .with_selections(Some(SelectionSet::anchored(
                Span::new(at, at + selected.len()),
                selected,
            ))),
    ));
}

#[test]
fn le_altre_lavagne_seguono_sposta_in_e_l_estrazione() {
    let block = "## Due\n\nTesto. ^id";
    let cards = other_board("Riunione.md", LINKS);
    let moved = cards
        .replace("[[Riunione#Due|q]]", "[[Progetto#Due|q]]")
        .replace("[[Riunione#^id]]", "[[Progetto#^id]]")
        .replace("](Riunione.md#due)", "](Progetto.md#due)")
        .replace(
            r##""file":"Riunione.md", "subpath":"#Due""##,
            r##""file":"Progetto.md", "subpath":"#Due""##,
        )
        .replace(
            r##""file":"Riunione.md","subpath":"#^id""##,
            r##""file":"Progetto.md","subpath":"#^id""##,
        );
    let (_dir, mut ws) = whole(&[
        ("Riunione.md", NOTE),
        ("Progetto.md", "# Progetto\n"),
        ("Altra.canvas", &cards),
    ]);
    let at = NOTE.find(block).expect("c'è");
    invoke(
        &mut ws,
        NOTES_BLOCK_MOVE,
        json!({ "doc": "Riunione.md", "at": [at, at + block.len()], "text": block,
                "to": "Progetto.md", "leave": "none" }),
    );
    assert_eq!(source(&ws, "Altra.canvas"), moved);
    invoke(&mut ws, VAULT_UNDO, Value::Null);
    assert_eq!(source(&ws, "Altra.canvas"), cards);
    assert_eq!(source(&ws, "Riunione.md"), NOTE);

    let (_dir, mut ws) = whole(&[("Riunione.md", NOTE), ("Altra.canvas", &cards)]);
    select(&mut ws, "Riunione.md", block);
    invoke(&mut ws, NOTES_EXTRACT, json!({ "name": "Progetto" }));
    assert_eq!(source(&ws, "Altra.canvas"), moved);
}

/// Un estratto di più sezioni segue solo se se ne vanno tutte.
#[test]
fn un_estratto_segue_se_le_sue_sezioni_se_ne_vanno_tutte() {
    let cards = other_board("Riunione.md", "x");
    let (_dir, mut ws) = whole(&[
        ("Riunione.md", NOTE),
        ("Progetto.md", "# Progetto\n"),
        ("Altra.canvas", &cards),
    ]);
    let block = NOTE.trim_end();
    invoke(
        &mut ws,
        NOTES_BLOCK_MOVE,
        json!({ "doc": "Riunione.md", "at": [0, block.len()], "text": block,
                "to": "Progetto.md", "leave": "none" }),
    );
    let canvas: Value = serde_json::from_str(&source(&ws, "Altra.canvas")).expect("JSON");
    let files: Vec<&str> = canvas["nodes"].as_array().expect("schede")[1..]
        .iter()
        .map(|node| node["file"].as_str().expect("un file"))
        .collect();
    assert_eq!(
        files,
        [
            "Progetto.md",
            "Progetto.md",
            "Progetto.md",
            "Progetto.md",
            "Riunione.md"
        ]
    );
    assert_eq!(
        canvas["nodes"][4]["fub:parts"]["sections"],
        json!(["Uno", "Due"])
    );
}

/// Un titolo portato su una lavagna: i link delle altre lavagne lo seguono. Una
/// lavagna non ha id di blocco, e una scheda di file non ne mostra una parte:
/// restano, e si contano.
#[test]
fn le_altre_lavagne_seguono_un_titolo_portato_su_una_lavagna_e_ritorno() {
    let cards = other_board("Riunione.md", LINKS);
    let (_dir, mut ws) = whole(&[("Riunione.md", NOTE), ("Altra.canvas", &cards)]);
    let there = to_board(
        &mut ws,
        "Riunione.md",
        "## Due",
        "^id",
        json!({ "name": "Tavola" }),
    );
    let on_board = cards
        .replace("[[Riunione#Due|q]]", "[[Tavola.canvas#Due|q]]")
        .replace("](Riunione.md#due)", "](Tavola.canvas#due)");
    assert_eq!(source(&ws, "Altra.canvas"), on_board);
    assert_eq!(
        lands(&ws, "Altra.canvas", "Tavola.canvas", "Due"),
        ("Tavola.canvas".into(), true)
    );
    // Il link al blocco, la scheda del titolo e quella del blocco.
    assert!(said(&there).contains('3'), "{}", said(&there));

    invoke(
        &mut ws,
        CANVAS_TO_NOTE,
        json!({ "doc": "Tavola.canvas", "name": "Nuova" }),
    );
    assert_eq!(
        source(&ws, "Altra.canvas"),
        cards
            .replace("[[Riunione#Due|q]]", "[[Nuova#Due|q]]")
            .replace("](Riunione.md#due)", "](Nuova.md#due)")
    );
    invoke(&mut ws, VAULT_UNDO, Value::Null);
    assert_eq!(source(&ws, "Altra.canvas"), on_board);
    invoke(&mut ws, VAULT_UNDO, Value::Null);
    assert_eq!(source(&ws, "Altra.canvas"), cards);
}

/// Una scheda di file che mostra un titolo di una lavagna lo segue nella nota.
#[test]
fn una_scheda_di_file_segue_un_titolo_che_dalla_lavagna_va_in_una_nota() {
    let cards = other_board("Idee.canvas", "[[Idee.canvas#Due]]");
    let (_dir, mut ws) = whole(&[
        ("Idee.canvas", &board(&[("a", "## Due\n\nTesto.")])),
        ("Altra.canvas", &cards),
    ]);
    invoke(
        &mut ws,
        CANVAS_TO_NOTE,
        json!({ "doc": "Idee.canvas", "name": "Nota" }),
    );
    assert_eq!(
        source(&ws, "Altra.canvas"),
        cards
            .replace("[[Idee.canvas#Due]]", "[[Nota#Due]]")
            .replace(
                r##""file":"Idee.canvas", "subpath":"#Due""##,
                r##""file":"Nota.md", "subpath":"#Due""##
            )
    );
}

#[test]
fn le_altre_lavagne_seguono_l_unione() {
    let cards = other_board("Riunione.md", LINKS);
    let (_dir, mut ws) = whole(&[
        ("Riunione.md", NOTE),
        ("Progetto.md", "# Progetto\n"),
        ("Altra.canvas", &cards),
    ]);
    invoke(
        &mut ws,
        NOTES_MERGE,
        json!({ "from": ["Riunione.md"], "into": "Progetto.md" }),
    );
    assert_eq!(
        source(&ws, "Altra.canvas"),
        cards.replace("Riunione", "Progetto")
    );
}

#[test]
fn le_lavagne_seguono_un_titolo_rinominato() {
    let cards = other_board("Riunione.md", LINKS);
    let (_dir, mut ws) = whole(&[("Riunione.md", NOTE), ("Altra.canvas", &cards)]);
    invoke(
        &mut ws,
        HEADING_RENAME,
        json!({ "doc": "Riunione.md", "heading": "Due", "new_heading": "Tre \"bis\"" }),
    );
    assert_eq!(
        source(&ws, "Altra.canvas"),
        cards
            .replace("#Due", r#"#Tre \"bis\""#)
            .replace("#due", "#tre-bis")
            .replace(r#""Due""#, r#""Tre \"bis\"""#)
    );
}

#[test]
fn le_lavagne_seguono_una_nota_che_cambia_nome_o_cartella() {
    let cards = other_board("Riunione.md", LINKS);
    let (_dir, mut ws) = whole(&[("Riunione.md", NOTE), ("Altra.canvas", &cards)]);
    invoke(
        &mut ws,
        NOTES_RENAME,
        json!({ "doc": "Riunione.md", "to": "Incontro.md" }),
    );
    let renamed = cards.replace("Riunione", "Incontro");
    assert_eq!(source(&ws, "Altra.canvas"), renamed);
    invoke(
        &mut ws,
        NOTES_MOVE,
        json!({ "docs": ["Incontro.md"], "folder": "Atti" }),
    );
    assert_eq!(
        source(&ws, "Altra.canvas"),
        renamed
            .replace("](Incontro.md", "](Atti/Incontro.md")
            .replace(r#""file":"Incontro.md""#, r#""file":"Atti/Incontro.md""#)
    );
    // E la lavagna che si sposta: il link relativo parte dalla sua cartella.
    invoke(
        &mut ws,
        NOTES_MOVE,
        json!({ "docs": ["Altra.canvas"], "folder": "Tavole" }),
    );
    assert_eq!(
        source(&ws, "Tavole/Altra.canvas"),
        renamed
            .replace("](Incontro.md", "](../Atti/Incontro.md")
            .replace(r#""file":"Incontro.md""#, r#""file":"Atti/Incontro.md""#)
    );
}

/// Un `^id` che la nota d'arrivo ha già diventa nuovo, e i link fra le schede
/// portate insieme lo seguono; quelli della nota no.
#[test]
fn i_link_seguono_un_id_che_cambia_arrivando_in_una_nota() {
    let (_dir, mut ws) = whole(&[
        (
            "Idee.canvas",
            &board(&[
                ("aaaaaa", "Nuovo ^id"),
                (
                    "bbbbbb",
                    "Vedi [[#^id|qui]] e [x](#^id).\n\n```\n[[#^id]]\n```",
                ),
            ]),
        ),
        ("Nota.md", "Vecchio ^id\n\n[[#^id]]\n"),
    ]);
    invoke(
        &mut ws,
        CANVAS_TO_NOTE,
        json!({ "doc": "Idee.canvas", "to": "Nota.md" }),
    );
    assert_eq!(
        source(&ws, "Nota.md"),
        "Vecchio ^id\n\n[[#^id]]\n\nNuovo ^aaaaaa\n\nVedi [[#^aaaaaa|qui]] e [x](#^aaaaaa).\n\n```\n[[#^id]]\n```\n"
    );
}

/// Due definizioni che si richiamano, scelte senza altro: ognuna la porterebbe
/// l'altra, e nessuna delle due si perde.
#[test]
fn due_definizioni_che_si_richiamano_non_si_perdono() {
    let text = "Tre.\n\n[^a]: Vedi[^b].\n\n[^b]: Vedi[^a].\n";
    let (_dir, mut ws) = whole(&[("Mostra.md", text)]);
    let there = to_board(&mut ws, "Mostra.md", "[^a]:", "Vedi[^a].", json!({}));
    let cards = texts(&ws, &opened(&there)).join("\n");
    assert!(
        cards.contains("[^a]: Vedi[^b].") && cards.contains("[^b]: Vedi[^a]."),
        "{cards}"
    );
}

#[test]
fn le_note_a_pie_di_pagina_vanno_e_tornano_coi_blocchi() {
    let text = "Uno[^a].\n\nDue[^a] e[^b].\n\nTre.\n\n[^a]: Prima.\n\n[^b]: Seconda.\n";
    // Tutti i blocchi che la richiamano: la definizione lascia la nota.
    let (_dir, mut ws) = whole(&[("Mostra.md", text)]);
    let there = to_board(&mut ws, "Mostra.md", "Uno", "e[^b].", json!({}));
    let on_board = opened(&there);
    assert_eq!(
        texts(&ws, &on_board),
        [
            "Uno[^a].\n\n[^a]: Prima.",
            "Due[^a] e[^b].\n\n[^a]: Prima.\n\n[^b]: Seconda."
        ]
    );
    assert_eq!(source(&ws, "Mostra.md"), "Tre.\n");
    invoke(
        &mut ws,
        CANVAS_TO_NOTE,
        json!({ "doc": on_board, "to": "Mostra.md", "at": 0 }),
    );
    assert_eq!(
        source(&ws, "Mostra.md"),
        text,
        "andata e ritorno danno lo stesso testo"
    );

    // Una che chi resta richiama ancora sta in tutte e due.
    let (_dir, mut ws) = whole(&[("Mostra.md", text)]);
    let there = to_board(&mut ws, "Mostra.md", "Due", "e[^b].", json!({}));
    assert_eq!(
        texts(&ws, &opened(&there)),
        ["Due[^a] e[^b].\n\n[^a]: Prima.\n\n[^b]: Seconda."]
    );
    assert_eq!(
        source(&ws, "Mostra.md"),
        "Uno[^a].\n\nTre.\n\n[^a]: Prima.\n"
    );

    // Anche se la definizione era fra i blocchi scelti.
    let (_dir, mut ws) = whole(&[("Mostra.md", text)]);
    to_board(&mut ws, "Mostra.md", "Tre.", "Seconda.", json!({}));
    assert_eq!(
        source(&ws, "Mostra.md"),
        "Uno[^a].\n\nDue[^a] e[^b].\n\n[^a]: Prima.\n\n[^b]: Seconda.\n"
    );

    // Una copia non toglie niente.
    let (_dir, mut ws) = whole(&[("Mostra.md", text)]);
    to_board(
        &mut ws,
        "Mostra.md",
        "Uno",
        "Seconda.",
        json!({ "keep": true }),
    );
    assert_eq!(source(&ws, "Mostra.md"), text);
}

/// Un'etichetta che la nota d'arrivo, o una scheda prima, usa per un'altra
/// nota a piè di pagina ne prende una libera.
#[test]
fn due_note_a_pie_di_pagina_diverse_con_la_stessa_etichetta() {
    let (_dir, mut ws) = whole(&[
        (
            "Idee.canvas",
            &board(&[
                ("a", "Uno[^1] `[^1]`.\n\n[^1]: Della prima."),
                ("b", "Due[^1].\n\n[^1]: Della seconda."),
                ("c", "Tre[^1].\n\n[^1]: Della nota."),
            ]),
        ),
        ("Nota.md", "Qui[^1].\n\n[^1]: Della nota.\n"),
    ]);
    invoke(
        &mut ws,
        CANVAS_TO_NOTE,
        json!({ "doc": "Idee.canvas", "to": "Nota.md" }),
    );
    assert_eq!(
        source(&ws, "Nota.md"),
        "Qui[^1].\n\n[^1]: Della nota.\n\nUno[^2] `[^1]`.\n\nDue[^3].\n\nTre[^1].\n\n[^2]: Della prima.\n\n[^3]: Della seconda.\n"
    );
}

/// Un link per riferimento la cui definizione sta dall'altra parte diventa un
/// link normale, di qua e di là.
#[test]
fn un_link_per_riferimento_resta_un_link() {
    let text = "Vedi [il sito][web], [Nota], [questa][nota], [web][] e ![foto][img].\n\n## Due\n\nDa [qui][due] e [[Altra]].\n\n[web]: https://a.b/c \"Un titolo\"\n[nota]: Altra.md#uno\n[img]: <img/a b.png>\n[due]: #due\n";
    let files = [
        ("Atti/Riunione.md", text),
        ("Atti/Altra.md", "# Uno\n"),
        ("Progetto.md", "# Progetto\n"),
        ("Atti/img/a b.png", "png"),
    ];
    let first = "Vedi [il sito][web], [Nota], [questa][nota], [web][] e ![foto][img].";
    let inline = "Vedi [il sito](https://a.b/c \"Un titolo\"), [Nota](Atti/Altra.md#uno), [questa](Atti/Altra.md#uno), [web](https://a.b/c \"Un titolo\") e ![foto](Atti/img/a%20b.png).";
    // «Sposta in…».
    let (_dir, mut ws) = whole(&files);
    invoke(
        &mut ws,
        NOTES_BLOCK_MOVE,
        json!({ "doc": "Atti/Riunione.md", "at": [0, first.len()], "text": first,
                "to": "Progetto.md", "leave": "none" }),
    );
    assert_eq!(
        source(&ws, "Progetto.md"),
        format!("# Progetto\n\n{inline}\n")
    );
    // L'estrazione, che un collegamento relativo in un'altra cartella rifiuta.
    let (_dir, mut ws) = whole(&files);
    select(&mut ws, "Atti/Riunione.md", first);
    invoke(
        &mut ws,
        NOTES_EXTRACT,
        json!({ "name": "Atti/Nuova", "replace": "none" }),
    );
    let extracted = source(&ws, "Atti/Nuova.md");
    let here = "Vedi [il sito](https://a.b/c \"Un titolo\"), [Nota](Altra.md#uno), [questa](Altra.md#uno), [web](https://a.b/c \"Un titolo\") e ![foto](<img/a b.png>).";
    assert!(extracted.contains(here), "{extracted}");
    // Verso una lavagna.
    let (_dir, mut ws) = whole(&files);
    let there = to_board(
        &mut ws,
        "Atti/Riunione.md",
        "Vedi",
        "[img].",
        json!({ "folder": "" , "name": "Tavola"}),
    );
    assert_eq!(opened(&there), "Tavola.canvas");
    assert_eq!(texts(&ws, "Tavola.canvas"), [inline]);

    // La definizione se ne va, e chi resta la richiama.
    let (_dir, mut ws) = whole(&files);
    let tail = &text[text.find("## Due").expect("c'è")..].trim_end();
    let at = text.find("## Due").expect("c'è");
    invoke(
        &mut ws,
        NOTES_BLOCK_MOVE,
        json!({ "doc": "Atti/Riunione.md", "at": [at, at + tail.len()], "text": tail,
                "to": "Progetto.md", "leave": "none" }),
    );
    assert_eq!(
        source(&ws, "Atti/Riunione.md"),
        "Vedi [il sito](https://a.b/c \"Un titolo\"), [Nota](Altra.md#uno), [questa](Altra.md#uno), [web](https://a.b/c \"Un titolo\") e ![foto](<img/a b.png>).\n"
    );
    // Nella nota d'arrivo la definizione porta ancora dove portava.
    assert_eq!(
        source(&ws, "Progetto.md"),
        "# Progetto\n\n## Due\n\nDa [qui][due] e [[Altra]].\n\n[web]: https://a.b/c \"Un titolo\"\n[nota]: Atti/Altra.md#uno\n[img]: <Atti/img/a%20b.png>\n[due]: #due\n"
    );
}

/// Un'altra nota che nomina per riferimento ciò che si sposta lo segue.
#[test]
fn la_definizione_di_un_altra_nota_segue_il_titolo() {
    let (_dir, mut ws) = whole(&[
        ("Riunione.md", NOTE),
        ("Progetto.md", "# Progetto\n"),
        ("Altra.md", "Vedi [qui][r].\n\n[r]: Riunione.md#due \"t\"\n"),
    ]);
    let block = "## Due\n\nTesto. ^id";
    let at = NOTE.find(block).expect("c'è");
    invoke(
        &mut ws,
        NOTES_BLOCK_MOVE,
        json!({ "doc": "Riunione.md", "at": [at, at + block.len()], "text": block,
                "to": "Progetto.md", "leave": "none" }),
    );
    assert_eq!(
        source(&ws, "Altra.md"),
        "Vedi [qui][r].\n\n[r]: Progetto.md#due \"t\"\n"
    );
}
