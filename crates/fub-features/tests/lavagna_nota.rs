// Senza le cargo feature `lavagna` e `commands` (l'annulla e il cestino) i
// comandi non ci sono, e un test che li nomina non avrebbe un soggetto.
#![cfg(all(feature = "lavagna", feature = "commands"))]
//! **«Porta su una lavagna» e «Porta in una nota» end-to-end** (E25, T48),
//! attraverso il kernel vero, il formato vero delle note e quello delle
//! lavagne: andata e ritorno nota, lavagna, nota danno lo stesso testo; due
//! file con un annulla solo, che li rimette tutti e due o, se uno è cambiato
//! dopo, non tocca niente; una nota o una lavagna cambiata nel frattempo non
//! muove niente.

use camino::Utf8PathBuf;
use fub_abi::command::{CommandEffect, CommandOutcome, InvokeMode};
use fub_abi::edit::WriteBase;
use fub_abi::event::Actor;
use fub_abi::model::{DocId, Span};
use fub_abi::session::{AnchoredSelection, AnchoredSelections, SelectionSet, ViewContext};
use fub_abi::PluginError;
use fub_features::lavagna::{CANVAS_FROM_NOTE, CANVAS_TO_NOTE};
use fub_features::{CoreCommands, LavagnaCommands, COMMANDS_ID, LAVAGNA_ID, VAULT_UNDO};
use fub_format_canvas::CanvasProvider;
use fub_format_markdown::MarkdownProvider;
use fub_kernel::{FormatRegistry, Workspace};
use serde_json::{json, Value};

mod lavagna_nota {
    use super::*;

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
            registry
                .register(CanvasProvider::boxed())
                .expect("nessun conflitto di estensioni");
            let mut ws = Workspace::new(&self.root, registry).expect("l'apertura del vault riesce");
            ws.register_plugin(
                fub_abi::traits::PluginManifest::core(LAVAGNA_ID, LAVAGNA_ID)
                    .speaking("it", fub_features::lavagna::catalog()),
                fub_kernel::Trust::Core,
            )
            .expect("dichiarato");
            ws.register_command_provider(LAVAGNA_ID, Box::new(LavagnaCommands))
                .expect("registrato");
            ws.register_plugin(
                fub_abi::traits::PluginManifest::core(COMMANDS_ID, COMMANDS_ID)
                    .speaking("it", fub_features::commands::catalog()),
                fub_kernel::Trust::Core,
            )
            .expect("dichiarato");
            ws.register_command_provider(COMMANDS_ID, Box::new(CoreCommands))
                .expect("registrato");
            ws
        }
    }

    /// Una nota coi casi del piano: un titolo con sotto una sezione, un
    /// elenco, un embed di un file (che resta lo stesso file) e un paragrafo
    /// fuori dalla scelta.
    const NOTE: &str = "Mostra.md";
    const NOTE_TEXT: &str = "# Mostra\n\nIntro che resta.\n\n- lunedì chiuso\n- martedì 10-18\n\n![[Pianta]]\n\n## Percorso\n\nSi entra dal cortile.\n\nPoi la sala grande.\n\n## Dopo\n\nFine che resta.\n";
    /// La scelta: dall'elenco alla sezione «Percorso» compresa.
    const CHOSEN: &str = "- lunedì chiuso\n- martedì 10-18\n\n![[Pianta]]\n\n## Percorso\n\nSi entra dal cortile.\n\nPoi la sala grande.";

    fn with_note() -> (Vault, Workspace) {
        let vault = Vault::new();
        std::fs::write(vault.root.join(NOTE), NOTE_TEXT).expect("la nota si scrive");
        std::fs::write(vault.root.join("Pianta.md"), "La pianta.\n").expect("si scrive");
        let mut ws = vault.open();
        ws.reindex().expect("reindex");
        (vault, ws)
    }

    fn chosen_args() -> Value {
        let start = NOTE_TEXT.find(CHOSEN).expect("la scelta c'è");
        json!({ "doc": NOTE, "at": [start, start + CHOSEN.len()], "text": CHOSEN })
    }

    fn invoke(
        ws: &mut Workspace,
        command: &str,
        args: Value,
        mode: InvokeMode,
    ) -> Result<CommandOutcome, PluginError> {
        ws.invoke_command(command, args, mode, Actor::User)
    }

    fn undo(ws: &mut Workspace) -> Result<CommandOutcome, PluginError> {
        invoke(ws, VAULT_UNDO, Value::Null, InvokeMode::Apply)
    }

    fn source(ws: &Workspace, id: &str) -> String {
        ws.read_source(&DocId::new(id)).expect("legge")
    }

    fn opened(outcome: &CommandOutcome) -> DocId {
        match &outcome.effect {
            CommandEffect::Navigate { doc } => doc.clone(),
            other => panic!("il file nuovo si apre, non {other:?}"),
        }
    }

    fn nodes(ws: &Workspace, id: &str) -> Vec<Value> {
        let canvas: Value = serde_json::from_str(&source(ws, id)).expect("la lavagna è JSON");
        canvas["nodes"].as_array().expect("schede").clone()
    }

    #[test]
    fn lavagna_andata_e_ritorno_danno_lo_stesso_testo_e_l_annulla_rimette_i_due_file() {
        let (_vault, mut ws) = with_note();

        // Andata: quattro schede, nello stesso ordine e una sotto l'altra.
        let there = invoke(&mut ws, CANVAS_FROM_NOTE, chosen_args(), InvokeMode::Apply)
            .expect("i blocchi vanno sulla lavagna");
        let board = opened(&there);
        assert_eq!(
            board.as_str(),
            "Mostra.canvas",
            "accanto alla nota, col suo nome"
        );
        let cards = nodes(&ws, board.as_str());
        assert_eq!(cards.len(), 4, "{cards:#?}");
        assert_eq!(cards[0]["text"], "- lunedì chiuso");
        assert_eq!(cards[1]["text"], "- martedì 10-18");
        assert_eq!(cards[2]["type"], "file");
        assert_eq!(
            cards[2]["file"], "Pianta.md",
            "il file incorporato resta lo stesso"
        );
        assert_eq!(
            cards[3]["text"], "## Percorso\n\nSi entra dal cortile.\n\nPoi la sala grande.",
            "il titolo porta la sua sezione"
        );
        let ys: Vec<i64> = cards
            .iter()
            .map(|card| card["y"].as_i64().unwrap())
            .collect();
        assert!(
            ys.windows(2).all(|pair| pair[0] < pair[1]),
            "in colonna: {ys:?}"
        );
        assert_eq!(
            source(&ws, NOTE),
            "# Mostra\n\nIntro che resta.\n\n## Dopo\n\nFine che resta.\n",
            "i blocchi lasciano la nota"
        );
        assert_eq!(
            there.notify.as_ref().expect("si racconta").to_string(),
            "Portato sulla lavagna «Mostra»: 4 schede."
        );

        // Ritorno: una nota nuova col testo di prima.
        let back = invoke(
            &mut ws,
            CANVAS_TO_NOTE,
            json!({ "doc": board.as_str() }),
            InvokeMode::Apply,
        )
        .expect("le schede tornano in una nota");
        let note = opened(&back);
        assert_eq!(
            note.as_str(),
            "Mostra 1.md",
            "accanto alla lavagna, nel primo nome libero"
        );
        assert_eq!(source(&ws, note.as_str()), format!("{CHOSEN}\n"));
        assert!(
            nodes(&ws, board.as_str()).is_empty(),
            "le schede lasciano la lavagna"
        );

        // Due annulla: ognuno rimette i suoi due file.
        undo(&mut ws).expect("si annulla il ritorno");
        assert!(
            ws.read_source(&note).is_err(),
            "la nota nata va nel cestino"
        );
        assert_eq!(nodes(&ws, board.as_str()).len(), 4, "le schede tornano");
        undo(&mut ws).expect("si annulla l'andata");
        assert!(
            ws.read_source(&board).is_err(),
            "la lavagna nata va nel cestino"
        );
        assert_eq!(source(&ws, NOTE), NOTE_TEXT, "la nota è com'era");
    }

    #[test]
    fn lavagna_con_lascia_nella_nota_copia_e_la_nota_non_cambia() {
        let (_vault, mut ws) = with_note();
        let mut args = chosen_args();
        args["keep"] = json!(true);
        let outcome = invoke(&mut ws, CANVAS_FROM_NOTE, args, InvokeMode::Apply).expect("copia");
        assert_eq!(source(&ws, NOTE), NOTE_TEXT);
        assert_eq!(nodes(&ws, opened(&outcome).as_str()).len(), 4);
        assert_eq!(
            outcome.notify.as_ref().expect("si racconta").to_string(),
            "Copiato sulla lavagna «Mostra»: 4 schede."
        );
    }

    #[test]
    fn lavagna_un_titolo_da_solo_porta_tutta_la_sezione() {
        let (_vault, mut ws) = with_note();
        let heading = "## Percorso";
        let start = NOTE_TEXT.find(heading).expect("c'è");
        let outcome = invoke(
            &mut ws,
            CANVAS_FROM_NOTE,
            json!({ "doc": NOTE, "at": [start, start + heading.len()], "text": heading }),
            InvokeMode::Apply,
        )
        .expect("il titolo va sulla lavagna");
        let cards = nodes(&ws, opened(&outcome).as_str());
        assert_eq!(cards.len(), 1);
        assert_eq!(
            cards[0]["text"],
            "## Percorso\n\nSi entra dal cortile.\n\nPoi la sala grande."
        );
        assert_eq!(
            source(&ws, NOTE),
            "# Mostra\n\nIntro che resta.\n\n- lunedì chiuso\n- martedì 10-18\n\n![[Pianta]]\n\n## Dopo\n\nFine che resta.\n"
        );
    }

    #[test]
    fn lavagna_una_nota_cambiata_non_muove_niente() {
        let (_vault, mut ws) = with_note();
        let changed = NOTE_TEXT.replace("Intro che resta.", "Intro riscritta da fuori, più lunga.");
        ws.write_document(&DocId::new(NOTE), &changed, WriteBase::Dictated)
            .expect("scrive");
        let error = invoke(&mut ws, CANVAS_FROM_NOTE, chosen_args(), InvokeMode::Apply)
            .expect_err("i byte non sono più quelli");
        assert!(matches!(error, PluginError::Conflict(_)), "{error:?}");
        assert_eq!(source(&ws, NOTE), changed);
        assert!(
            ws.read_source(&DocId::new("Mostra.canvas")).is_err(),
            "nessuna lavagna"
        );
    }

    #[test]
    fn lavagna_la_simulazione_nomina_i_due_file_e_non_scrive() {
        let (_vault, mut ws) = with_note();
        let outcome =
            invoke(&mut ws, CANVAS_FROM_NOTE, chosen_args(), InvokeMode::DryRun).expect("il piano");
        let CommandEffect::Plan(plan) = outcome.effect else {
            panic!("una simulazione dà il piano");
        };
        let docs: Vec<&str> = plan.docs.iter().map(DocId::as_str).collect();
        assert!(
            docs.contains(&NOTE) && docs.contains(&"Mostra.canvas"),
            "{docs:?}"
        );
        assert_eq!(source(&ws, NOTE), NOTE_TEXT);
        assert!(ws.read_source(&DocId::new("Mostra.canvas")).is_err());
    }

    /// Una lavagna con un gruppo, un filo verso una scheda di testo, uno verso
    /// una scheda di file e uno verso il gruppo.
    const BOARD: &str = "Idee.canvas";
    const BOARD_TEXT: &str = r#"{
  "nodes": [
    {"id": "gruppo1", "type": "group", "x": 0, "y": 200, "width": 600, "height": 400, "label": "Da fare"},
    {"id": "dentro2", "type": "text", "x": 40, "y": 400, "width": 200, "height": 60, "text": "Seconda dentro"},
    {"id": "dentro1", "type": "text", "x": 40, "y": 260, "width": 200, "height": 60, "text": "Prima dentro"},
    {"id": "fuori1", "type": "text", "x": 0, "y": 0, "width": 200, "height": 60, "text": "In cima"},
    {"id": "file1", "type": "file", "x": 700, "y": 0, "width": 300, "height": 200, "file": "Pianta.md"},
    {"id": "sotto1", "type": "text", "x": 0, "y": 700, "width": 200, "height": 60, "text": "In fondo"}
  ],
  "edges": [
    {"id": "e1", "fromNode": "fuori1", "toNode": "sotto1"},
    {"id": "e2", "fromNode": "fuori1", "toNode": "file1", "label": "pianta"},
    {"id": "e3", "fromNode": "sotto1", "toNode": "gruppo1"}
  ]
}
"#;

    fn with_board() -> (Vault, Workspace) {
        let vault = Vault::new();
        std::fs::write(vault.root.join(BOARD), BOARD_TEXT).expect("si scrive");
        std::fs::write(vault.root.join("Pianta.md"), "La pianta.\n").expect("si scrive");
        std::fs::write(
            vault.root.join("Diario.md"),
            "# Diario\n\nPrima.\n\nDopo.\n",
        )
        .expect("si scrive");
        let mut ws = vault.open();
        ws.reindex().expect("reindex");
        (vault, ws)
    }

    #[test]
    fn lavagna_coi_gruppi_e_i_fili_diventa_una_colonna_coi_link() {
        let (_vault, mut ws) = with_board();
        let outcome = invoke(
            &mut ws,
            CANVAS_TO_NOTE,
            json!({ "doc": BOARD, "keep": true }),
            InvokeMode::Apply,
        )
        .expect("in una nota");
        let note = opened(&outcome);
        assert_eq!(note.as_str(), "Idee.md");
        assert_eq!(
            source(&ws, note.as_str()),
            "In cima\n\n→ [[#^sotto1]] · [[Pianta|pianta]]\n\n![[Pianta]]\n\n## Da fare\n\nPrima dentro\n\nSeconda dentro\n\nIn fondo ^sotto1\n\n→ [[#Da fare]]\n"
        );
        assert_eq!(
            source(&ws, BOARD),
            BOARD_TEXT,
            "con «lascia» la lavagna non cambia"
        );
    }

    #[test]
    fn lavagna_le_schede_scelte_vanno_in_una_nota_che_c_e_e_l_annulla_rimette_i_due_file() {
        let (_vault, mut ws) = with_board();
        let diary = "# Diario\n\nPrima.\n\nDopo.\n";
        let at = diary.find("Dopo.").expect("c'è");
        invoke(
            &mut ws,
            CANVAS_TO_NOTE,
            json!({ "doc": BOARD, "ids": "gruppo1", "to": "Diario.md", "at": at }),
            InvokeMode::Apply,
        )
        .expect("nella nota");
        assert_eq!(
            source(&ws, "Diario.md"),
            "# Diario\n\nPrima.\n\n## Da fare\n\nPrima dentro\n\nSeconda dentro\n\nDopo.\n",
            "il gruppo porta le sue schede, all'inizio della riga detta"
        );
        let left: Vec<String> = nodes(&ws, BOARD)
            .iter()
            .map(|node| node["id"].as_str().unwrap().to_string())
            .collect();
        assert_eq!(
            left,
            ["fuori1", "file1", "sotto1"],
            "il gruppo e le sue schede lasciano la lavagna"
        );
        let canvas: Value = serde_json::from_str(&source(&ws, BOARD)).unwrap();
        assert_eq!(
            canvas["edges"].as_array().unwrap().len(),
            2,
            "il filo verso il gruppo se ne va"
        );

        undo(&mut ws).expect("si annulla");
        assert_eq!(source(&ws, "Diario.md"), diary);
        assert_eq!(source(&ws, BOARD), BOARD_TEXT);
    }

    /// Porta le schede `ids` di `board` in `Diario.md`, che era `diary`: la nota
    /// e l'avviso.
    fn into_diary(board: &str, diary: &str, mut args: Value) -> (String, String) {
        let vault = Vault::new();
        std::fs::write(vault.root.join("Mappa.canvas"), board).expect("si scrive");
        std::fs::write(vault.root.join("Diario.md"), diary).expect("si scrive");
        let mut ws = vault.open();
        ws.reindex().expect("reindex");
        args["doc"] = "Mappa.canvas".into();
        args["to"] = "Diario.md".into();
        let outcome = invoke(&mut ws, CANVAS_TO_NOTE, args, InvokeMode::Apply).expect("va");
        let notice = outcome.notify.expect("si racconta").to_string();
        (source(&ws, "Diario.md"), notice)
    }

    /// Schede di testo in colonna, coi loro fili.
    fn column_board(cards: &[(&str, &str)], edges: Value) -> String {
        let nodes: Vec<Value> = cards
            .iter()
            .enumerate()
            .map(|(row, (id, text))| {
                json!({ "id": id, "type": "text", "text": text,
                        "x": 0, "y": row * 100, "width": 200, "height": 60 })
            })
            .collect();
        json!({ "nodes": nodes, "edges": edges }).to_string()
    }

    /// Un filo che non diventa un link si perde con la scheda: l'esito lo dice.
    #[test]
    fn lavagna_i_fili_che_non_diventano_link_si_contano() {
        let board = column_board(
            &[("aaaa", "Uno"), ("bbbb", "Due"), ("cccc", "Tre")],
            json!([
                { "id": "e1", "fromNode": "aaaa", "toNode": "bbbb" },
                { "id": "e2", "fromNode": "cccc", "toNode": "aaaa" },
                { "id": "e3", "fromNode": "bbbb", "toNode": "cccc" }
            ]),
        );
        let (note, notice) = into_diary(&board, "", json!({ "ids": "aaaa" }));
        assert_eq!(note, "Uno\n");
        assert_eq!(
            notice,
            "Portato nella nota «Diario». 2 fili non sono diventati link: per riaverli, annulla."
        );
        let (note, notice) = into_diary(&board, "", json!({ "ids": "aaaa,bbbb" }));
        assert_eq!(note, "Uno\n\n→ [[#^bbbb]]\n\nDue ^bbbb\n");
        assert!(notice.contains("2 fili"), "{notice}");
        let (_, notice) = into_diary(&board, "", json!({ "ids": "aaaa", "keep": true }));
        assert_eq!(notice, "Copiato nella nota «Diario».");
        let (_, notice) = into_diary(&board, "", json!({}));
        assert_eq!(notice, "Portato nella nota «Diario».");
    }

    /// L'etichetta di un filo resta anche verso un indirizzo, o quando dentro
    /// un link non ci sta: prima fermava tutto il comando.
    #[test]
    fn lavagna_l_etichetta_di_un_filo_non_si_perde_e_non_ferma_il_comando() {
        let board = json!({
            "nodes": [
                { "id": "aaaa", "type": "text", "text": "Uno", "x": 0, "y": 0, "width": 200, "height": 60 },
                { "id": "bbbb", "type": "text", "text": "Due", "x": 0, "y": 100, "width": 200, "height": 60 },
                { "id": "sito", "type": "link", "url": "https://fub.example", "x": 0, "y": 200, "width": 200, "height": 60 }
            ],
            "edges": [
                { "id": "e1", "fromNode": "aaaa", "toNode": "bbbb", "label": "[da\nfare]" },
                { "id": "e2", "fromNode": "aaaa", "toNode": "sito", "label": "fonte" }
            ]
        })
        .to_string();
        let (note, notice) = into_diary(&board, "", json!({}));
        assert_eq!(
            note,
            "Uno\n\n→ [[#^bbbb]] ([da fare]) · https://fub.example (fonte)\n\nDue ^bbbb\n\nhttps://fub.example\n"
        );
        assert_eq!(notice, "Portato nella nota «Diario».");
    }

    /// Due blocchi con lo stesso id farebbero arrivare un link nel posto
    /// sbagliato: la scheda ne prende uno nuovo, e il suo filo la segue.
    #[test]
    fn lavagna_un_id_che_la_nota_ha_gia_cambia_nella_scheda() {
        let board = column_board(
            &[("aaaa", "Uno"), ("bbbb", "Due ^mio"), ("cccc", "Tre ^suo")],
            json!([{ "id": "e1", "fromNode": "aaaa", "toNode": "bbbb" }]),
        );
        let (note, _) = into_diary(&board, "Prima. ^mio\n", json!({}));
        assert_eq!(
            note,
            "Prima. ^mio\n\nUno\n\n→ [[#^bbbb]]\n\nDue ^bbbb\n\nTre ^suo\n"
        );
    }

    /// Un link trova `^Mio` anche scritto `#^mio`: sono lo stesso id. Con un
    /// trattino basso o un accento è un id come gli altri.
    #[test]
    fn lavagna_un_id_si_riconosce_come_lo_trova_un_link() {
        for (diary, card, wanted) in [
            ("Prima. ^Mio\n", "Due ^mio", "Due ^bbbb"),
            ("Prima. ^mio_1\n", "Due ^mio_1", "Due ^bbbb"),
            ("Prima.\n", "Due ^città_1", "Due ^città_1"),
            ("Prima. ^BBBB\n", "Due", "Due ^"),
        ] {
            let board = column_board(
                &[("aaaa", "Uno"), ("bbbb", card)],
                json!([{ "id": "e1", "fromNode": "aaaa", "toNode": "bbbb" }]),
            );
            let (note, _) = into_diary(&board, diary, json!({}));
            assert!(note.contains(wanted), "{note}");
            let id = note.trim_end().rsplit_once('^').expect("un id").1;
            assert!(note.contains(&format!("[[#^{id}]]")), "{note}");
            // Preso con altre maiuscole è preso: ne serve uno nuovo.
            assert!(card != "Due" || !id.eq_ignore_ascii_case("bbbb"), "{note}");
        }
    }

    /// Il `^` in fondo a un recinto è codice, chiuso o no: il filo arriva a un
    /// id scritto sotto.
    #[test]
    fn lavagna_un_id_dentro_il_codice_non_e_un_id() {
        let board = column_board(
            &[
                ("aaaa", "Uno"),
                ("bbbb", "```\ncodice ^mio"),
                ("cccc", "Tre ^mio"),
            ],
            json!([{ "id": "e1", "fromNode": "aaaa", "toNode": "bbbb" }]),
        );
        let (note, _) = into_diary(&board, "", json!({}));
        assert_eq!(
            note,
            "Uno\n\n→ [[#^bbbb]]\n\n```\ncodice ^mio\n```\n\n^bbbb\n\nTre ^mio\n"
        );
    }

    /// Un id in mezzo a una scheda è preso come quello in fondo.
    #[test]
    fn lavagna_un_id_in_mezzo_a_una_scheda_non_si_ripete() {
        let board = column_board(
            &[
                ("aaaa", "Primo ^bbbb\n\nUno"),
                ("bbbb", "Due"),
                ("cccc", "- a ^mio\n- b"),
            ],
            json!([{ "id": "e1", "fromNode": "aaaa", "toNode": "bbbb" }]),
        );
        let (note, _) = into_diary(&board, "Prima. ^mio\n", json!({}));
        assert_eq!(note.matches("^bbbb").count(), 1, "{note}");
        assert_eq!(note.matches("^mio").count(), 1, "{note}");
        assert!(note.contains("- a ^cccc\n- b"), "{note}");
    }

    #[test]
    fn lavagna_un_recinto_aperto_in_una_scheda_non_prende_i_blocchi_dopo() {
        let board = column_board(&[("aaaa", "```\ncodice"), ("bbbb", "Due")], json!([]));
        let (note, _) = into_diary(&board, "Dopo.\n", json!({ "at": 0 }));
        assert_eq!(note, "```\ncodice\n```\n\nDue\n\nDopo.\n");
    }

    #[test]
    fn lavagna_un_commento_aperto_non_prende_i_blocchi_dopo() {
        let cards = [
            ("aaaa", "Uno\n\n<!-- appunto"),
            ("bbbb", "<pre>\nx"),
            ("cccc", "<!-- chiuso --> <!--"),
        ];
        let board = column_board(&cards, json!([]));
        let (note, _) = into_diary(&board, "~~~\ncodice\n", json!({}));
        assert_eq!(
            note,
            "~~~\ncodice\n~~~\n\nUno\n\n<!-- appunto\n-->\n\n<pre>\nx\n</pre>\n\n<!-- chiuso --> <!--\n"
        );
    }

    #[test]
    fn lavagna_in_testa_vuol_dire_dopo_le_proprieta() {
        let board = column_board(&[("aaaa", "Uno")], json!([]));
        for (diary, wanted) in [
            (
                "---\na: 1\n---\n\nDopo.\n",
                "---\na: 1\n---\n\nUno\n\nDopo.\n",
            ),
            ("\u{feff}Dopo.\n", "\u{feff}Uno\n\nDopo.\n"),
        ] {
            let (note, _) = into_diary(&board, diary, json!({ "at": 0 }));
            assert_eq!(note, wanted);
        }
    }

    #[test]
    fn lavagna_l_annulla_dopo_che_un_file_e_cambiato_non_tocca_niente() {
        let (_vault, mut ws) = with_board();
        invoke(
            &mut ws,
            CANVAS_TO_NOTE,
            json!({ "doc": BOARD, "ids": "fuori1", "to": "Diario.md" }),
            InvokeMode::Apply,
        )
        .expect("nella nota");
        let board_after = source(&ws, BOARD);
        let later = format!("{}Scritto dopo.\n", source(&ws, "Diario.md"));
        ws.write_document(&DocId::new("Diario.md"), &later, WriteBase::Dictated)
            .expect("scrive");
        let error = undo(&mut ws).expect_err("la nota è cambiata dopo");
        assert!(matches!(error, PluginError::Conflict(_)), "{error:?}");
        assert_eq!(source(&ws, "Diario.md"), later);
        assert_eq!(source(&ws, BOARD), board_after);
    }

    #[test]
    fn lavagna_cambiata_o_scheda_sparita_non_muovono_niente() {
        let (_vault, mut ws) = with_board();
        let error = invoke(
            &mut ws,
            CANVAS_TO_NOTE,
            json!({ "doc": BOARD, "base": "vecchia" }),
            InvokeMode::Apply,
        )
        .expect_err("la revisione non è quella");
        assert!(matches!(error, PluginError::Conflict(_)), "{error:?}");
        let error = invoke(
            &mut ws,
            CANVAS_TO_NOTE,
            json!({ "doc": BOARD, "ids": "fuori1,sparita" }),
            InvokeMode::Apply,
        )
        .expect_err("una scheda non c'è");
        assert!(matches!(error, PluginError::Conflict(_)), "{error:?}");
        assert_eq!(source(&ws, BOARD), BOARD_TEXT);
        assert!(ws.read_source(&DocId::new("Idee.md")).is_err());
    }

    #[test]
    fn lavagna_i_blocchi_vanno_in_una_lavagna_che_c_e_a_destra_di_cio_che_ha() {
        let (_vault, mut ws) = with_board();
        let block = "Prima.";
        let start = "# Diario\n\nPrima.\n\nDopo.\n".find(block).unwrap();
        invoke(
            &mut ws,
            CANVAS_FROM_NOTE,
            json!({ "doc": "Diario.md", "at": [start, start + block.len()], "text": block, "to": BOARD }),
            InvokeMode::Apply,
        )
        .expect("sulla lavagna");
        let cards = nodes(&ws, BOARD);
        assert_eq!(cards.len(), 7);
        let added = cards.last().unwrap();
        assert_eq!(added["text"], "Prima.");
        assert!(
            added["x"].as_i64().unwrap() >= 1000,
            "a destra di ciò che c'è: {added}"
        );
        assert_eq!(source(&ws, "Diario.md"), "# Diario\n\nDopo.\n");
        undo(&mut ws).expect("si annulla");
        assert_eq!(source(&ws, BOARD), BOARD_TEXT);
        assert_eq!(source(&ws, "Diario.md"), "# Diario\n\nPrima.\n\nDopo.\n");
    }

    /// Un vault con la sola `Diario.md`, scritta così.
    fn with_diary(text: &str) -> (Vault, Workspace) {
        let vault = Vault::new();
        std::fs::write(vault.root.join("Diario.md"), text).expect("si scrive");
        let mut ws = vault.open();
        ws.reindex().expect("reindex");
        (vault, ws)
    }

    /// La nota aperta con `span` selezionato (vuoto: il cursore).
    fn select(ws: &Workspace, text: &str, start: usize, end: usize) {
        ws.set_active_context(Some(
            ViewContext::new("main")
                .with_doc(Some(DocId::new("Diario.md")))
                .with_selections(Some(SelectionSet::anchored(
                    Span::new(start, end),
                    &text[start..end],
                ))),
        ));
    }

    /// Maiusc+Giù e il triplo clic finiscono la selezione all'inizio della
    /// riga dopo: di quella riga non è scelto niente, e il suo blocco resta.
    #[test]
    fn lavagna_una_selezione_fino_a_inizio_riga_non_prende_il_blocco_dopo() {
        for text in ["Uno.\n\nDue.\n\nTre.\n", "Uno.\r\n\r\nDue.\r\n\r\nTre.\r\n"] {
            let (_vault, mut ws) = with_diary(text);
            select(&ws, text, 0, text.find("Due.").unwrap());
            let outcome = invoke(&mut ws, CANVAS_FROM_NOTE, Value::Null, InvokeMode::Apply)
                .expect("sulla lavagna");
            let cards = nodes(&ws, opened(&outcome).as_str());
            assert_eq!(cards.len(), 1, "{cards:#?}");
            assert_eq!(cards[0]["text"], "Uno.");
            assert_eq!(source(&ws, "Diario.md"), text[text.find("Due.").unwrap()..]);
        }

        // Il cursore all'inizio di una riga nomina invece il blocco di quella.
        let text = "Uno.\n\nDue.\n";
        let (_vault, mut ws) = with_diary(text);
        let at = text.find("Due.").unwrap();
        select(&ws, text, at, at);
        invoke(&mut ws, CANVAS_FROM_NOTE, Value::Null, InvokeMode::Apply).expect("va");
        assert_eq!(source(&ws, "Diario.md"), "Uno.\n");
    }

    /// Il segno d'ordine dei byte in testa al file è del file, non del primo
    /// blocco: resta nella nota, e non va sulla scheda.
    #[test]
    fn lavagna_il_primo_blocco_di_una_nota_col_bom_se_ne_va_e_il_bom_resta() {
        for (text, left) in [
            ("\u{feff}Solo.\n", "\u{feff}"),
            ("\u{feff}Uno.\n\nDue.\n", "\u{feff}Due.\n"),
        ] {
            for whole in [false, true] {
                let (_vault, mut ws) = with_diary(text);
                let end = text.find('\n').unwrap();
                let start = if whole { 0 } else { 3 };
                select(&ws, text, start, end);
                let outcome = invoke(&mut ws, CANVAS_FROM_NOTE, Value::Null, InvokeMode::Apply)
                    .expect("sulla lavagna");
                let cards = nodes(&ws, opened(&outcome).as_str());
                assert_eq!(cards[0]["text"], text[3..end]);
                assert_eq!(source(&ws, "Diario.md"), left);
            }
        }
    }

    /// La nota aperta con più selezioni, la prima è la principale.
    fn select_many(ws: &Workspace, text: &str, spans: &[(usize, usize)]) {
        let placed = |&(start, end): &(usize, usize)| {
            AnchoredSelection::new(Span::new(start, end), &text[start..end])
        };
        let mut set = AnchoredSelections::one(placed(&spans[0]));
        set.secondary = spans[1..].iter().map(placed).collect();
        ws.set_active_context(Some(
            ViewContext::new("main")
                .with_doc(Some(DocId::new("Diario.md")))
                .with_selections(Some(SelectionSet::Anchored(set))),
        ));
    }

    fn texts(ws: &Workspace, outcome: &CommandOutcome) -> Vec<String> {
        nodes(ws, opened(outcome).as_str())
            .iter()
            .map(|card| card["text"].as_str().unwrap_or_default().to_string())
            .collect()
    }

    #[test]
    fn lavagna_con_piu_selezioni_cio_che_sta_in_mezzo_resta_nella_nota() {
        let text = "Uno.\n\nDue.\n\nTre.\n\nQuattro.\n";
        let at = |word: &str| {
            let start = text.find(word).unwrap();
            (start, start + word.len())
        };
        let (_vault, mut ws) = with_diary(text);
        select_many(&ws, text, &[at("Tre."), at("Uno.")]);
        let outcome =
            invoke(&mut ws, CANVAS_FROM_NOTE, Value::Null, InvokeMode::Apply).expect("va");
        assert_eq!(texts(&ws, &outcome), ["Uno.", "Tre."]);
        assert_eq!(source(&ws, "Diario.md"), "Due.\n\nQuattro.\n");
        undo(&mut ws).expect("si annulla");
        assert_eq!(source(&ws, "Diario.md"), text);

        // Due scelte attaccate in fondo lasciano la nota come una sola.
        select_many(&ws, text, &[at("Tre."), at("Quattro.")]);
        invoke(&mut ws, CANVAS_FROM_NOTE, Value::Null, InvokeMode::Apply).expect("va");
        assert_eq!(source(&ws, "Diario.md"), "Uno.\n\nDue.\n");
    }

    /// Un titolo porta la sua sezione: una seconda scelta lì dentro non fa una
    /// scheda in più.
    #[test]
    fn lavagna_una_selezione_dentro_la_sezione_di_un_altra_non_si_ripete() {
        let text = "Prima.\n\n# Uno\n\nTesto.\n\n# Due\n";
        let (_vault, mut ws) = with_diary(text);
        let title = text.find("# Uno").unwrap();
        let inside = text.find("Testo.").unwrap();
        select_many(&ws, text, &[(title, title), (inside, inside + 6)]);
        let outcome =
            invoke(&mut ws, CANVAS_FROM_NOTE, Value::Null, InvokeMode::Apply).expect("va");
        assert_eq!(texts(&ws, &outcome), ["# Uno\n\nTesto."]);
        assert_eq!(source(&ws, "Diario.md"), "Prima.\n\n# Due\n");
    }

    /// Un blocco toccato da una selezione va intero: niente si spezza, e di
    /// ciò che è scelto niente resta nella nota.
    #[test]
    fn lavagna_un_blocco_toccato_da_una_selezione_va_intero() {
        type Case<'a> = (&'a str, &'a str, &'a [&'a str], &'a str);
        let code = "```\na\nb\n```";
        let table = "| a | b |\n| - | - |\n| c | d |";
        let callout = "> [!note] T\n> uno\n> due";
        let after = "Fine.\n";
        let whole = |block: &str| format!("{block}\n\n{after}");
        let blocks = [whole(code), whole(table), whole(callout)];
        let blocks_crlf = blocks[2].replace('\n', "\r\n");
        // Il testo della nota, ciò che si sceglie, le schede, ciò che resta.
        let cases: &[Case] = &[
            // Comincia dentro un paragrafo: prima si perdeva la sua testa.
            (
                "Uno\ndue.\n\nTre.\n\nFine.\n",
                "e.\n\nTr",
                &["Uno\ndue.", "Tre."],
                after,
            ),
            // Dentro un blocco solo.
            ("Uno\ndue.\n\nFine.\n", "due", &["Uno\ndue."], after),
            // Finisce dentro: prima se ne andava un pezzo.
            ("Uno\ndue.\n\nFine.\n", "Un", &["Uno\ndue."], after),
            (&blocks[0], "```\na", &[code], after),
            (&blocks[0], "b", &[code], after),
            (&blocks[1], "| c", &[table], after),
            (&blocks[2], "uno", &[callout], after),
            (&blocks_crlf, "uno", &[callout], "Fine.\r\n"),
            // Una voce di primo livello porta le sue.
            ("- a\n- b\n  - c\n- d\n", "c", &["- b\n  - c"], "- a\n- d\n"),
            // L'id sulla sua riga è del blocco sopra.
            (
                "```\na\n```\n\n^cod\n\nFine.\n",
                "a\n",
                &["```\na\n```\n\n^cod"],
                after,
            ),
            // Il rientro se ne va col suo blocco.
            (
                "Uno.\n\n  Due.\n\nFine.\n",
                "Due",
                &["Due."],
                "Uno.\n\nFine.\n",
            ),
            // Il rientro del codice rientrato è il codice: va nella scheda.
            (
                "Uno.\n\n    cod\n      e\n\nDue.\n",
                "\n\n    c",
                &["    cod\n      e"],
                "Uno.\n\nDue.\n",
            ),
            (
                "Uno.\n\n\tcod\n\te\n\nDue.\n",
                "e\n",
                &["\tcod\n\te"],
                "Uno.\n\nDue.\n",
            ),
            // Gli spazi in coda alla riga se ne vanno col blocco.
            (
                "Uno.\n\nDue.  \n\nTre.\n",
                "Due",
                &["Due."],
                "Uno.\n\nTre.\n",
            ),
            ("Uno.\n\nDue. \t", "Due", &["Due."], "Uno.\n"),
            // Fino a inizio riga, anche se il blocco dopo è attaccato.
            ("- a\n- b\n", "- a\n", &["- a"], "- b\n"),
            ("Uno.\n# Due\n", "Uno.\n", &["Uno."], "# Due\n"),
            // Il solo a capo di una riga non sceglie niente di quel blocco.
            ("Uno.\n\nDue.\n", "\n\nDue.", &["Due."], "Uno.\n"),
        ];
        for &(text, chosen, cards, left) in cases {
            let (_vault, mut ws) = with_diary(text);
            let start = text.find(chosen).unwrap();
            select(&ws, text, start, start + chosen.len());
            let outcome = invoke(&mut ws, CANVAS_FROM_NOTE, Value::Null, InvokeMode::Apply)
                .unwrap_or_else(|error| panic!("{chosen:?} in {text:?}: {error:?}"));
            assert_eq!(texts(&ws, &outcome), cards, "{chosen:?} in {text:?}");
            assert_eq!(source(&ws, "Diario.md"), left, "{chosen:?} in {text:?}");
        }

        // Due selezioni nello stesso blocco ne fanno una scheda sola, e l'esito
        // dice quante sono andate.
        let text = "Uno\ndue.\n\nTre.\n\nFine.\n";
        let (_vault, mut ws) = with_diary(text);
        select_many(&ws, text, &[(4, 6), (0, 2), (10, 11)]);
        let outcome =
            invoke(&mut ws, CANVAS_FROM_NOTE, Value::Null, InvokeMode::Apply).expect("va");
        assert_eq!(texts(&ws, &outcome), ["Uno\ndue.", "Tre."]);
        assert_eq!(
            outcome.notify.as_ref().expect("si racconta").to_string(),
            "Portato sulla lavagna «Diario»: 2 schede."
        );
        assert_eq!(source(&ws, "Diario.md"), after);
    }

    /// Chi dice i byte del solo blocco (il menu di una scheda viva) porta anche
    /// l'id scritto sulla riga sotto: lasciato lì, passerebbe al blocco di sopra
    /// e i link delle altre note porterebbero a quello.
    #[test]
    fn lavagna_l_id_sulla_sua_riga_va_col_blocco_detto_in_byte() {
        for block in ["```\na\n```", "| a |\n| - |\n| c |", "> uno", "![[Pianta]]"] {
            for eol in ["\n", "\r\n"] {
                let text = format!("Sopra.\n\n{block}\n\n^mio\n\nFine.\n").replace('\n', eol);
                let chosen = block.replace('\n', eol);
                let start = text.find(&chosen).unwrap();
                for keep in [false, true] {
                    let (_vault, mut ws) = with_diary(&text);
                    let outcome = invoke(
                        &mut ws,
                        CANVAS_FROM_NOTE,
                        json!({
                            "doc": "Diario.md",
                            "at": [start, start + chosen.len()],
                            "text": chosen,
                            "keep": keep,
                        }),
                        InvokeMode::Apply,
                    )
                    .unwrap_or_else(|error| panic!("{text:?}: {error:?}"));
                    assert_eq!(texts(&ws, &outcome), [format!("{block}\n\n^mio")]);
                    let left = match keep {
                        true => text.clone(),
                        false => "Sopra.\n\nFine.\n".replace('\n', eol),
                    };
                    assert_eq!(source(&ws, "Diario.md"), left, "{text:?}");
                    undo(&mut ws).expect("si annulla");
                    assert_eq!(source(&ws, "Diario.md"), text);
                }
            }
        }
    }

    /// Lo stesso dal cursore, nel blocco o sulla riga dell'id, anche con un
    /// rientro o con due id: l'ultima scheda di un elenco porta l'id
    /// dell'elenco, che se ne va intero.
    #[test]
    fn lavagna_l_id_sulla_sua_riga_va_col_blocco_del_cursore() {
        type Case<'a> = (&'a str, &'a str, &'a [&'a str]);
        let cases: &[Case] = &[
            ("> uno", "^mio", &["> uno\n\n^mio"]),
            (
                "| a |\n| - |\n| c |",
                "^mio",
                &["| a |\n| - |\n| c |\n\n^mio"],
            ),
            ("```\na\n```", "^mio", &["```\na\n```\n\n^mio"]),
            ("- una\n- due", "^mio", &["- una", "- due\n\n^mio"]),
            (" > uno", "^mio", &["> uno\n\n^mio"]),
            ("    cod", "^mio", &["    cod\n\n^mio"]),
            ("> uno", "^mio\n\n^due", &["> uno\n\n^mio\n\n^due"]),
            ("Testo ^uno", "^mio", &["Testo ^uno\n\n^mio"]),
        ];
        for &(block, ids, cards) in cases {
            for eol in ["\n", "\r\n"] {
                let text = format!("Sopra.\n\n{block}\n\n{ids}\n\nFine.\n").replace('\n', eol);
                let first = text.find(&block.replace('\n', eol)).unwrap();
                let mut carets = vec![(first + 4, first + 4)];
                for id in ids.split("\n\n") {
                    let at = text.find(id).unwrap();
                    // Il cursore, e una selezione di un pezzo dell'id.
                    carets.extend([(at + 2, at + 2), (at + 1, at + 3)]);
                }
                for (start, end) in carets {
                    let (_vault, mut ws) = with_diary(&text);
                    select(&ws, &text, start, end);
                    let outcome = invoke(&mut ws, CANVAS_FROM_NOTE, Value::Null, InvokeMode::Apply)
                        .unwrap_or_else(|error| panic!("{text:?} {start}: {error:?}"));
                    assert_eq!(texts(&ws, &outcome), cards, "{text:?} {start}..{end}");
                    assert_eq!(
                        source(&ws, "Diario.md"),
                        "Sopra.\n\nFine.\n".replace('\n', eol),
                        "{text:?} {start}..{end}"
                    );
                    undo(&mut ws).expect("si annulla");
                    assert_eq!(source(&ws, "Diario.md"), text);
                }
            }
        }
    }

    /// Una voce scelta da sola lascia all'elenco il suo id; l'elenco scelto
    /// intero lo porta.
    #[test]
    fn lavagna_una_voce_scelta_lascia_l_id_al_suo_elenco() {
        type Case<'a> = (&'a str, &'a [&'a str], &'a str);
        let text = "Sopra.\n\n- una\n- due\n\n^mio\n\nFine.\n";
        let cases: &[Case] = &[
            ("ue", &["- due"], "Sopra.\n\n- una\n\n^mio\n\nFine.\n"),
            ("un", &["- una"], "Sopra.\n\n- due\n\n^mio\n\nFine.\n"),
            (
                "una\n- du",
                &["- una", "- due\n\n^mio"],
                "Sopra.\n\nFine.\n",
            ),
            (
                "ue\n\n^mio\n\nFi",
                &["- una", "- due\n\n^mio", "Fine."],
                "Sopra.\n",
            ),
        ];
        for &(chosen, cards, left) in cases {
            let (_vault, mut ws) = with_diary(text);
            let start = text.find(chosen).unwrap();
            select(&ws, text, start, start + chosen.len());
            let outcome =
                invoke(&mut ws, CANVAS_FROM_NOTE, Value::Null, InvokeMode::Apply).expect("va");
            assert_eq!(texts(&ws, &outcome), cards, "{chosen:?}");
            assert_eq!(source(&ws, "Diario.md"), left, "{chosen:?}");
        }
    }

    /// Se un elenco resta lo dicono tutte le selezioni insieme: portate via le
    /// sue voci una per una, il suo id va con l'ultima; se ne resta una, l'id
    /// resta all'elenco.
    #[test]
    fn lavagna_piu_selezioni_nello_stesso_elenco_decidono_insieme_dell_id() {
        type Case<'a> = (&'a str, &'a [&'a str], &'a [&'a str], &'a str);
        let cases: &[Case] = &[
            (
                "Sopra.\n\n- a\n- b\n\n^l\n\nFine.\n",
                &["- a", "- b"],
                &["- a", "- b\n\n^l"],
                "Sopra.\n\nFine.\n",
            ),
            (
                "- a\n- b\n\n^l\n",
                &["- a", "- b"],
                &["- a", "- b\n\n^l"],
                "",
            ),
            (
                "- a\n- b\n\n^l\n\n^m\n\nFine.\n",
                &["- a", "- b"],
                &["- a", "- b\n\n^l\n\n^m"],
                "Fine.\n",
            ),
            (
                "Sopra.\n\n- a\n- b\n- c\n\n^l\n\nFine.\n",
                &["- b", "- c"],
                &["- b", "- c"],
                "Sopra.\n\n- a\n\n^l\n\nFine.\n",
            ),
            (
                "Sopra.\n\n- a\n- b\n- c\n\n^l\n\nFine.\n",
                &["- a", "- c"],
                &["- a", "- c"],
                "Sopra.\n\n- b\n\n^l\n\nFine.\n",
            ),
            (
                "Sopra.\n\n- a\n  - x\n  - y\n- b\n\n^l\n\nFine.\n",
                &["- x", "- y"],
                &["- a\n  - x\n  - y"],
                "Sopra.\n\n- b\n\n^l\n\nFine.\n",
            ),
            (
                "Sopra.\n\n- a\n  - x\n- b\n\n^l\n\nFine.\n",
                &["- x", "- b"],
                &["- a\n  - x", "- b\n\n^l"],
                "Sopra.\n\nFine.\n",
            ),
            // L'id scelto da solo nomina l'elenco intero, anche dopo una sua
            // voce già scelta.
            (
                "Sopra.\n\n- a\n- b\n\n^l\n\nFine.\n",
                &["- b", "^l"],
                &["- a", "- b\n\n^l"],
                "Sopra.\n\nFine.\n",
            ),
        ];
        for &(text, chosen, cards, left) in cases {
            let mut placed: Vec<AnchoredSelection> = chosen
                .iter()
                .map(|piece| {
                    let start = text.find(piece).unwrap();
                    AnchoredSelection::new(Span::new(start, start + piece.len()), *piece)
                })
                .collect();
            // La primaria può essere l'ultima della nota.
            for _ in 0..2 {
                placed.reverse();
                let (_vault, mut ws) = with_diary(text);
                ws.set_active_context(Some(
                    ViewContext::new("main")
                        .with_doc(Some(DocId::new("Diario.md")))
                        .with_selections(Some(SelectionSet::Anchored(AnchoredSelections {
                            primary: placed[0].clone(),
                            secondary: placed[1..].to_vec(),
                        }))),
                ));
                let outcome =
                    invoke(&mut ws, CANVAS_FROM_NOTE, Value::Null, InvokeMode::Apply).expect("va");
                assert_eq!(texts(&ws, &outcome), cards, "{text:?} {chosen:?}");
                assert_eq!(source(&ws, "Diario.md"), left, "{text:?} {chosen:?}");
            }
        }
    }

    /// Senza una selezione vale il blocco del cursore, anche in testa a una
    /// nota col segno d'ordine dei byte.
    #[test]
    fn lavagna_il_cursore_in_testa_a_una_nota_col_bom_nomina_il_primo_blocco() {
        let text = "\u{feff}Uno.\n\nDue.\n";
        let (_vault, mut ws) = with_diary(text);
        select(&ws, text, 0, 0);
        let outcome =
            invoke(&mut ws, CANVAS_FROM_NOTE, Value::Null, InvokeMode::Apply).expect("va");
        assert_eq!(texts(&ws, &outcome), ["Uno."]);
        assert_eq!(
            outcome.notify.as_ref().expect("si racconta").to_string(),
            "Portato sulla lavagna «Diario»: una scheda."
        );
        assert_eq!(source(&ws, "Diario.md"), "\u{feff}Due.\n");
    }

    /// Una selezione che non corrisponde al file (a metà di un carattere) è un
    /// rifiuto, non un crash.
    #[test]
    fn lavagna_una_selezione_a_meta_di_un_carattere_si_rifiuta() {
        let (_vault, mut ws) = with_diary("è così\n");
        for (start, end) in [(1, 4), (0, 1)] {
            ws.set_active_context(Some(
                ViewContext::new("main")
                    .with_doc(Some(DocId::new("Diario.md")))
                    .with_selections(Some(SelectionSet::anchored(Span::new(start, end), "x"))),
            ));
            let error = invoke(&mut ws, CANVAS_FROM_NOTE, Value::Null, InvokeMode::Apply)
                .expect_err("non è un posto del file");
            assert!(matches!(error, PluginError::Conflict(_)), "{error:?}");
        }
        assert_eq!(source(&ws, "Diario.md"), "è così\n");
    }

    /// Un contesto più vecchio della nota non nomina più i suoi blocchi: si
    /// rifiuta tutto, anche se una delle selezioni vale ancora, e niente si
    /// scrive.
    #[test]
    fn lavagna_un_contesto_piu_vecchio_della_nota_si_rifiuta() {
        let before = "Uno.\n\nDue.\n\nTre, più lungo.\n";
        let due = before.find("Due.").unwrap();
        let end = before.len() - 1;
        for (now, spans) in [
            // Le coordinate ci stanno ancora, il testo è un altro.
            ("Zero.\n\nUno.\n\nDue.\n\nFine.\n", vec![(due, due + 4)]),
            // Oltre la fine, da sole o accanto a una che vale ancora.
            ("Uno.\n", vec![(due, end)]),
            ("Uno.\n", vec![(end, end)]),
            ("Uno.\n", vec![(0, 4), (due, end)]),
        ] {
            let (_vault, mut ws) = with_diary(now);
            select_many(&ws, before, &spans);
            let error = invoke(&mut ws, CANVAS_FROM_NOTE, Value::Null, InvokeMode::Apply)
                .expect_err("la nota è cambiata");
            assert!(matches!(error, PluginError::Conflict(_)), "{error:?}");
            assert_eq!(source(&ws, "Diario.md"), now);
            assert!(ws.read_source(&DocId::new("Diario.canvas")).is_err());
        }

        // Una finestra può dire gli a capo del file come `\n`.
        let text = "Uno\r\ndue.\r\n\r\nTre.\r\n";
        let (_vault, mut ws) = with_diary(text);
        ws.set_active_context(Some(
            ViewContext::new("main")
                .with_doc(Some(DocId::new("Diario.md")))
                .with_selections(Some(SelectionSet::anchored(Span::new(0, 9), "Uno\ndue."))),
        ));
        invoke(&mut ws, CANVAS_FROM_NOTE, Value::Null, InvokeMode::Apply).expect("va");
        assert_eq!(source(&ws, "Diario.md"), "Tre.\r\n");
    }

    /// Col segno d'ordine dei byte in testa, qualunque scelta si porta o si
    /// rifiuta, il segno resta e l'annulla rimette la nota.
    #[test]
    fn lavagna_ogni_scelta_di_una_nota_col_bom_lascia_il_bom() {
        for text in [
            "\u{feff}Uno.\n",
            "\u{feff}\n\n  Uno.\n\n",
            "\u{feff}- è\n- b",
        ] {
            let (_vault, mut ws) = with_diary(text);
            let at = |i: &usize| text.is_char_boundary(*i);
            for start in (0..=text.len()).filter(at) {
                for end in (start..=text.len()).filter(at) {
                    select(&ws, text, start, end);
                    if invoke(&mut ws, CANVAS_FROM_NOTE, Value::Null, InvokeMode::Apply).is_ok() {
                        let left = source(&ws, "Diario.md");
                        assert!(left.starts_with('\u{feff}'), "{text:?} {start}..{end}");
                        undo(&mut ws).expect("si annulla");
                    }
                    assert_eq!(source(&ws, "Diario.md"), text, "{start}..{end}");
                }
            }
        }
    }

    /// Le schede con gli a capo di Windows arrivano in una nota come i suoi.
    #[test]
    fn lavagna_gli_a_capo_delle_schede_diventano_quelli_della_nota() {
        let board = r#"{"nodes": [
  {"id": "a", "type": "text", "text": "Uno\r\ndue", "x": 0, "y": 0, "width": 200, "height": 60}
], "edges": []}"#;
        for eol in ["\n", "\r\n"] {
            let vault = Vault::new();
            let text = "Prima.\n".replace('\n', eol);
            std::fs::write(vault.root.join("Diario.md"), &text).expect("si scrive");
            std::fs::write(vault.root.join("Mappa.canvas"), board).expect("si scrive");
            let mut ws = vault.open();
            ws.reindex().expect("reindex");
            invoke(
                &mut ws,
                CANVAS_TO_NOTE,
                json!({ "doc": "Mappa.canvas", "to": "Diario.md" }),
                InvokeMode::Apply,
            )
            .expect("le schede vanno nella nota");
            let wanted = "Prima.\n\nUno\ndue\n";
            assert_eq!(source(&ws, "Diario.md"), wanted.replace('\n', eol));
        }
    }

    /// Un titolo dentro una citazione o un elenco non ha una sezione che esce
    /// dal suo blocco.
    #[test]
    fn lavagna_un_titolo_in_una_citazione_non_porta_via_i_blocchi_dopo() {
        for block in ["> # Titolo\n> testo", "- # Titolo\n  testo"] {
            let text = format!("{block}\n\nDopo.\n\nAncora.\n");
            let (_vault, mut ws) = with_diary(&text);
            select(&ws, &text, 0, block.len());
            let outcome =
                invoke(&mut ws, CANVAS_FROM_NOTE, Value::Null, InvokeMode::Apply).expect("va");
            assert_eq!(texts(&ws, &outcome), [block]);
            assert_eq!(source(&ws, "Diario.md"), "Dopo.\n\nAncora.\n");
        }
        // E non chiude la sezione di un titolo della nota.
        let text = "# Uno\n\n> # Citato\n\nDopo.\n\n# Due\n";
        let (_vault, mut ws) = with_diary(text);
        select(&ws, text, 0, 5);
        invoke(&mut ws, CANVAS_FROM_NOTE, Value::Null, InvokeMode::Apply).expect("va");
        assert_eq!(source(&ws, "Diario.md"), "# Due\n");
    }

    /// Il file nuovo ha il formato di ciò che ci si scrive dentro, qualunque
    /// nome gli si dia.
    #[test]
    fn lavagna_un_nome_di_un_altro_formato_si_rifiuta() {
        let (_vault, mut ws) = with_note();
        for name in ["Mappa.md", "Mappe/"] {
            let mut args = chosen_args();
            args["name"] = name.into();
            invoke(&mut ws, CANVAS_FROM_NOTE, args, InvokeMode::Apply).expect_err(name);
        }
        assert!(ws.read_source(&DocId::new("Mappa.md")).is_err());

        let (_vault, mut ws) = with_board();
        for name in ["Elenco.canvas", "Note/"] {
            invoke(
                &mut ws,
                CANVAS_TO_NOTE,
                json!({ "doc": BOARD, "name": name }),
                InvokeMode::Apply,
            )
            .expect_err(name);
        }
        assert!(ws.read_source(&DocId::new("Elenco.canvas")).is_err());
        assert_eq!(source(&ws, BOARD), BOARD_TEXT);
    }

    /// Chi porta le schede in una nota legge di una nota, non di una lavagna,
    /// anche quando il nome non va.
    #[test]
    fn lavagna_il_nome_rifiutato_di_una_nota_parla_di_una_nota() {
        let (_vault, mut ws) = with_board();
        for (name, said) in [
            ("Note/", "La nota non può chiamarsi «Note/»: manca il nome."),
            (
                "../Fuori",
                "La nota non può chiamarsi «../Fuori.md»: «.» e «..» non sono nomi.",
            ),
            (
                "Diario",
                "«Diario.md» c'è già: una nota nuova non prende il posto di un file.",
            ),
        ] {
            let error = invoke(
                &mut ws,
                CANVAS_TO_NOTE,
                json!({ "doc": BOARD, "name": name }),
                InvokeMode::Apply,
            )
            .expect_err(name);
            assert!(format!("{error:?}").contains(said), "{name}: {error:?}");
        }
        assert_eq!(source(&ws, BOARD), BOARD_TEXT);
    }
}
