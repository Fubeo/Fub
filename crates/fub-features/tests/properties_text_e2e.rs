// Il banco vive con le feature che annulla e che prova: senza una delle due il
// modulo non è compilato.
#![cfg(all(feature = "properties", feature = "commands"))]
//! **Cambiare una proprietà cambia solo quella**, attraverso il kernel vero: le
//! righe delle altre, ciò che la persona digita e il registro dei tipi.

use camino::Utf8PathBuf;
use fub_abi::command::{CommandEffect, CommandOutcome, InvokeMode};
use fub_abi::error::PluginError;
use fub_abi::event::Actor;
use fub_abi::model::DocId;
use fub_abi::session::ViewContext;
use fub_abi::settings::SettingValue;
use fub_abi::traits::{PluginManifest, ViewInstance};
use fub_abi::ui::{FieldValue, UiAction, UiKind, UiNode, UiValue, ViewUpdate};
use fub_features::{
    CoreCommands, PropertiesCommands, PropertiesView, COMMANDS_ID, NOTES_ALIAS_ADD,
    NOTES_PROPERTIES_CLEAR, NOTES_PROPERTY_REMOVE, NOTES_PROPERTY_SET, NOTES_TYPE_SET,
    PROPERTIES_ID, PROPERTIES_VIEW, PROPERTY_KEYS_MIGRATE, PROPERTY_KEY_DELETE,
    PROPERTY_KEY_RENAME, PROPERTY_OPTION_SET, PROPERTY_TARGET_SET, PROPERTY_TYPE_SET, VAULT_UNDO,
};
use fub_format_markdown::MarkdownProvider;
use fub_kernel::{FormatRegistry, Workspace, MAIN_PANE};
use serde_json::{json, Value};

const TYPES: &str = "properties.types";

struct Vault {
    _dir: tempfile::TempDir,
    root: Utf8PathBuf,
}

impl Vault {
    fn with(notes: &[(&str, &str)]) -> (Self, Workspace) {
        let dir = tempfile::tempdir().expect("tempdir");
        let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("utf8");
        let vault = Vault { _dir: dir, root };
        for (rel, body) in notes {
            let path = vault.root.join(rel);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, body).unwrap();
        }
        let ws = vault.open();
        (vault, ws)
    }

    fn read(&self, rel: &str) -> String {
        std::fs::read_to_string(self.root.join(rel)).unwrap()
    }

    fn open(&self) -> Workspace {
        let mut registry = FormatRegistry::new();
        registry
            .register(MarkdownProvider::boxed())
            .expect("nessun conflitto di estensioni");
        let mut ws = Workspace::new(&self.root, registry).expect("l'apertura del vault riesce");
        for manifest in [
            PluginManifest::core("fub.core-test", "Core test")
                .configuring(fub_kernel::properties::properties_settings())
                .speaking("it", fub_kernel::properties::catalog()),
            PluginManifest::core(COMMANDS_ID, COMMANDS_ID)
                .speaking("it", fub_features::commands::catalog()),
            PluginManifest::core(PROPERTIES_ID, PROPERTIES_ID)
                .speaking("it", fub_features::properties::catalog()),
        ] {
            ws.register_plugin(manifest, fub_kernel::Trust::Core)
                .expect("dichiarato");
        }
        ws.register_command_provider(COMMANDS_ID, Box::new(CoreCommands))
            .expect("comandi di base");
        ws.register_command_provider(PROPERTIES_ID, Box::new(PropertiesCommands))
            .expect("comandi");
        ws.register_view_provider(PROPERTIES_ID, Box::new(PropertiesView))
            .expect("view");
        ws.reindex().expect("reindex");
        ws
    }
}

fn run(ws: &mut Workspace, command: &str, args: Value) -> Result<CommandOutcome, PluginError> {
    ws.invoke_command(command, args, InvokeMode::Apply, Actor::User)
}

fn set(ws: &mut Workspace, key: &str, value: &str) -> Result<CommandOutcome, PluginError> {
    run(
        ws,
        NOTES_PROPERTY_SET,
        json!({ "doc": "n.md", "key": key, "value": value }),
    )
}

fn undo(ws: &mut Workspace) -> Result<CommandOutcome, PluginError> {
    run(ws, VAULT_UNDO, Value::Null)
}

fn frontmatter(ws: &Workspace, rel: &str) -> Value {
    serde_json::to_value(ws.read_model(&DocId::new(rel)).unwrap().frontmatter.0).unwrap()
}

/// Un valore o una nota cambiati nel frattempo si rifiutano con una frase dei
/// cataloghi, che nomina la proprietà o la nota.
#[test]
fn a_value_changed_meanwhile_is_refused_by_name() {
    for command in [NOTES_PROPERTY_SET, NOTES_PROPERTY_REMOVE] {
        for (field, stale, phrase) in [
            (
                "expected",
                json!({ "kind": "absent" }).to_string(),
                "Intanto la proprietà «voto» è cambiata: riprova.",
            ),
            (
                "expected_revision",
                "un'altra".to_string(),
                "n.md è cambiata mentre sceglievi: riprova.",
            ),
        ] {
            let source = "---\nvoto: 7\n---\ntesto\n";
            let (vault, mut ws) = Vault::with(&[("n.md", source)]);
            let mut args = json!({ "doc": "n.md", "key": "voto" });
            args[field] = stale.into();
            if command == NOTES_PROPERTY_SET {
                args["value"] = "8".into();
            }
            let refused = run(&mut ws, command, args).unwrap_err();
            assert!(
                matches!(&refused, PluginError::Conflict(text) if format!("{text:?}").contains(phrase)),
                "{command}, {field}: {refused:?}"
            );
            assert_eq!(vault.read("n.md"), source, "{command}, {field}");
        }
    }
}

/// Le forme in cui una persona scrive un frontmatter che un conteggio di righe
/// legge male: la proprietà cambiata è sempre `voto`, le altre restano intere,
/// anche nel testo.
#[test]
fn setting_and_removing_a_property_leaves_the_others_alone() {
    for (name, others) in [
        ("un apostrofo nella chiave", "l'autore: Kant\nanno: 1781\n"),
        (
            "un apostrofo nel valore",
            "nota: l'albero # di casa\nanno: 1781\n",
        ),
        (
            "voci a colonna zero",
            "opere:\n- titolo: Critica\n  anno: 1781\n- titolo: Prolegomeni\nanno: 3\n",
        ),
        (
            "testo fra virgolette su più righe",
            "frase: \"prima riga\n  voto: non è una chiave\n  ultima\"\nanno: 3\n",
        ),
        (
            "un blocco con trattini e cancelletti",
            "testo: |\n  # titolo\n  ---\n  voto: finto\nanno: 3\n",
        ),
        (
            "chiavi fra virgolette",
            "\"due punti: dentro\": 1\n'altra chiave': 2\n",
        ),
        (
            "un commento fra due chiavi",
            "# un appunto\nanno: 3\n# in fondo\n",
        ),
        (
            "una mappa",
            "autore:\n  nome: Kant\n  voto: finto\nanno: 3\n",
        ),
        (
            "un elenco su più righe",
            "tag: [uno,\n  due, \"voto: tre\"]\nanno: 3\n",
        ),
    ] {
        for source in [
            format!("---\nvoto: 1\n{others}---\n\nCorpo\n"),
            format!("---\n{others}voto: 1\n---\n\nCorpo\n"),
            format!("\u{feff}---\n{others}voto: 1\n---\n\nCorpo\n"),
            format!("---\n{others}voto: 1\n---\n\nCorpo\n").replace('\n', "\r\n"),
        ] {
            let (vault, mut ws) = Vault::with(&[("n.md", &source)]);
            let mut expected = frontmatter(&ws, "n.md");
            assert_eq!(expected["voto"], 1, "{name}: {source:?}");

            set(&mut ws, "voto", "2").unwrap_or_else(|e| panic!("{name}: {e} in {source:?}"));
            expected["voto"] = json!(2);
            assert_eq!(frontmatter(&ws, "n.md"), expected, "{name}: {source:?}");
            assert_eq!(
                vault.read("n.md"),
                source.replacen("voto: 1", "voto: 2", 1),
                "{name}: cambia solo il valore"
            );

            run(
                &mut ws,
                NOTES_PROPERTY_REMOVE,
                json!({ "doc": "n.md", "key": "voto" }),
            )
            .unwrap_or_else(|e| panic!("{name}: {e} in {source:?}"));
            expected.as_object_mut().unwrap().remove("voto");
            assert_eq!(frontmatter(&ws, "n.md"), expected, "{name}: {source:?}");
            let eol = if source.contains('\r') { "\r\n" } else { "\n" };
            assert_eq!(
                vault.read("n.md"),
                source.replacen(&format!("voto: 1{eol}"), "", 1),
                "{name}: va via solo la sua riga"
            );

            undo(&mut ws).unwrap();
            undo(&mut ws).unwrap();
            assert_eq!(
                vault.read("n.md"),
                source,
                "{name}: annullare riporta il testo"
            );
        }
    }
}

/// Le stesse forme, quando a essere cambiate sono loro.
#[test]
fn a_property_with_an_odd_shape_is_replaced_whole() {
    for (key, lines) in [
        ("l'autore", "l'autore: Kant\n"),
        ("nota", "nota: \"una riga\n  e un'altra: finta\"\n"),
        ("testo", "testo: |\n  uno\n\n  # due\n"),
        ("due punti: dentro", "\"due punti: dentro\": 1\n"),
    ] {
        let source = format!("---\nprima: 1\n{lines}dopo: 2\n---\nCorpo\n");
        let (vault, mut ws) = Vault::with(&[("n.md", &source)]);
        set(&mut ws, key, "nuovo").unwrap_or_else(|e| panic!("{key}: {e}"));
        assert_eq!(
            frontmatter(&ws, "n.md"),
            json!({ "prima": 1, key: "nuovo", "dopo": 2 }),
            "{}",
            vault.read("n.md")
        );
    }
}

/// Un'ancora usata più sotto, o un frontmatter che YAML non legge: cambiare la
/// proprietà toccherebbe le altre, quindi non si scrive niente.
#[test]
fn an_edit_that_would_change_other_properties_is_refused() {
    for source in [
        "---\nvoto: &x 1\naltro: *x\n---\nCorpo\n",
        "---\nvoto: 1\nrotto: [a, b\naltro: 2\n---\nCorpo\n",
    ] {
        let (vault, mut ws) = Vault::with(&[("n.md", source)]);
        let written = set(&mut ws, "voto", "2");
        assert!(written.is_err(), "{}", vault.read("n.md"));
        assert_eq!(vault.read("n.md"), source);
        // Dove YAML non legge, la proprietà non c'è: togliere può dire di sì,
        // ma non tocca niente.
        let _ = run(
            &mut ws,
            NOTES_PROPERTY_REMOVE,
            json!({ "doc": "n.md", "key": "voto" }),
        );
        assert_eq!(vault.read("n.md"), source);
    }
}

/// Ciò che si digita resta: dove YAML leggerebbe niente, un oggetto o solo un
/// pezzo, la proprietà è il testo.
#[test]
fn what_is_typed_is_never_lost() {
    for typed in [
        "#idea",
        "Rosso # 2",
        "Nota: da rivedere",
        "{bozza}",
        "a: 1, b: 2",
        "[uno, due] # tre",
        "&co",
        "| riga",
        "-",
        "- a: 1",
        "123456789012345678901234567890",
        "\"citazione\" # nota",
    ] {
        let (vault, mut ws) = Vault::with(&[("n.md", "---\nvoto: 1\n---\n")]);
        set(&mut ws, "campo", typed).unwrap_or_else(|e| panic!("{typed}: {e}"));
        assert_eq!(
            frontmatter(&ws, "n.md"),
            json!({ "voto": 1, "campo": typed }),
            "{}",
            vault.read("n.md")
        );
    }
}

/// Numeri, sì/no, date, elenchi e il niente scritto apposta tengono la specie;
/// un valore annidato passa soltanto in JSON.
#[test]
fn a_typed_value_keeps_its_kind() {
    for (typed, value) in [
        ("3", json!(3)),
        ("-2.5", json!(-2.5)),
        ("true", json!(true)),
        ("2026-12-24", json!("2026-12-24")),
        ("[a, 2]", json!(["a", 2])),
        ("- a\n- b", json!(["a", "b"])),
        ("\"007\"", json!("007")),
        ("null", Value::Null),
        ("~", Value::Null),
        ("https://fub.it/#capo", json!("https://fub.it/#capo")),
        ("{\"x\": [1, 2]}", json!({ "x": [1, 2] })),
    ] {
        let (_vault, mut ws) = Vault::with(&[("n.md", "---\nvoto: 1\n---\n")]);
        set(&mut ws, "campo", typed).unwrap_or_else(|e| panic!("{typed}: {e}"));
        assert_eq!(frontmatter(&ws, "n.md")["campo"], value, "{typed}");
    }
}

/// Chi scrive senza dire che cosa aveva letto non cancella un oggetto: un
/// testo, un numero o un elenco semplice al suo posto si rifiutano.
#[test]
fn a_nested_value_is_not_replaced_by_a_simple_one_even_without_the_observed_value() {
    let source = "---\nautore: {nome: Kant}\nopere: [{anno: 1781}]\n---\n";
    let (vault, mut ws) = Vault::with(&[("n.md", source)]);
    for key in ["autore", "opere"] {
        for value in ["Hegel", "3", "[a, b]"] {
            assert!(set(&mut ws, key, value).is_err(), "{key} ← {value}");
            assert_eq!(vault.read("n.md"), source);
        }
    }
    set(&mut ws, "autore", "{\"nome\": \"Hegel\"}").expect("un oggetto al posto di un oggetto");
    assert_eq!(
        frontmatter(&ws, "n.md")["autore"],
        json!({ "nome": "Hegel" })
    );
}

fn shown(ws: &Workspace) -> Vec<(String, String)> {
    fn walk(node: &UiNode, out: &mut Vec<(String, String)>) {
        if let UiKind::TextInput { field, value, .. } = &node.kind {
            out.push((field.clone(), value.clone()));
        }
        if let UiKind::Stack { children, .. }
        | UiKind::List { items: children }
        | UiKind::Form { children, .. }
        | UiKind::Section { children, .. } = &node.kind
        {
            children.iter().for_each(|child| walk(child, out));
        }
    }
    ws.set_active_context(Some(
        ViewContext::new(MAIN_PANE).with_doc(Some(DocId::new("n.md"))),
    ));
    let mut out = Vec::new();
    walk(
        &ws.render_view(&ViewInstance::only(PROPERTIES_VIEW))
            .unwrap(),
        &mut out,
    );
    out
}

/// Il campo del pannello mostra ciò che la nota ha scritto: premere Invio senza
/// toccare niente non toglie il testo di un collegamento.
#[test]
fn the_panel_shows_the_link_texts_a_list_was_written_with() {
    let source = "---\nautori: [\"[[Kant|Immanuel]]\", \"[[Hegel]]\"]\nmaestro: \"[[Platone|il maestro]]\"\nmisti: [3, \"[[Io|a, b]]\"]\n---\n";
    let (_vault, mut ws) = Vault::with(&[("n.md", source)]);
    let before = frontmatter(&ws, "n.md");
    let fields = shown(&ws);
    for (key, contained) in [
        ("autori", "[[Kant|Immanuel]]"),
        ("maestro", "[[Platone|il maestro]]"),
        ("misti", "[[Io|a, b]]"),
    ] {
        let value = fields
            .iter()
            .map(|(_, value)| value)
            .find(|value| value.contains(contained))
            .unwrap_or_else(|| panic!("{key}: {contained} non si vede in {fields:?}"))
            .clone();
        set(&mut ws, key, &value).unwrap_or_else(|e| panic!("{key}: {e}"));
        assert_eq!(frontmatter(&ws, "n.md"), before, "{key} ← {value}");
    }
}

fn types(ws: &Workspace) -> Value {
    match ws.setting(TYPES) {
        Ok(SettingValue::Text(raw)) if !raw.is_empty() => serde_json::from_str(&raw).unwrap(),
        _ => Value::Null,
    }
}

fn typed_state(ws: &mut Workspace) {
    run(
        ws,
        PROPERTY_TYPE_SET,
        json!({ "key": "stato", "type": "select" }),
    )
    .expect("tipo");
    run(
        ws,
        PROPERTY_OPTION_SET,
        json!({ "key": "stato", "option": "bozza" }),
    )
    .expect("opzione");
}

fn rename(ws: &mut Workspace, old: &str, new: &str) -> CommandOutcome {
    run(
        ws,
        PROPERTY_KEY_RENAME,
        json!({ "old_key": old, "new_key": new }),
    )
    .expect("rinomina")
}

/// Il tipo segue la chiave con opzioni e bersaglio, anche se quella nuova lo
/// aveva già, e un solo annulla rimette note e registro.
#[test]
fn renaming_a_key_carries_its_options_and_undo_restores_the_registry() {
    let source = "---\nstato: bozza\n---\n";
    let (vault, mut ws) = Vault::with(&[("n.md", source)]);
    typed_state(&mut ws);
    run(
        &mut ws,
        PROPERTY_TYPE_SET,
        json!({ "key": "fase", "type": "select" }),
    )
    .expect("tipo");
    let before = types(&ws);
    rename(&mut ws, "stato", "fase");
    assert_eq!(vault.read("n.md"), "---\nfase: bozza\n---\n");
    let after = types(&ws);
    assert_eq!(after["types"]["fase"], after["types"]["stato"]);
    assert_eq!(
        after["options"]["fase"], after["options"]["stato"],
        "{after}"
    );
    assert!(after["options"]["fase"].is_array(), "{after}");
    undo(&mut ws).expect("annulla");
    assert_eq!(vault.read("n.md"), source);
    assert_eq!(types(&ws), before);
}

#[test]
fn renaming_a_relation_carries_its_target() {
    let (_vault, mut ws) = Vault::with(&[
        ("n.md", "---\nautore: \"[[Kant]]\"\n---\n"),
        ("Persona.md", "# Persona\n"),
    ]);
    for key in ["autore", "scrittore"] {
        run(
            &mut ws,
            PROPERTY_TYPE_SET,
            json!({ "key": key, "type": "relation" }),
        )
        .expect("tipo");
    }
    run(
        &mut ws,
        PROPERTY_TARGET_SET,
        json!({ "key": "autore", "target": "[[Persona]]" }),
    )
    .expect("bersaglio");
    rename(&mut ws, "autore", "scrittore");
    let after = types(&ws);
    assert!(!after["targets"]["autore"].is_null(), "{after}");
    assert_eq!(after["targets"]["scrittore"], after["targets"]["autore"]);
}

/// Se nessuna nota è cambiata (la chiave nuova c'è già in tutte) il registro
/// resta com'è: il tipo non sta su una chiave che le note non hanno preso.
#[test]
fn a_rename_that_changes_no_note_leaves_the_registry_alone() {
    let source = "---\nstato: bozza\nfase: vecchia\n---\n";
    let (vault, mut ws) = Vault::with(&[("n.md", source)]);
    typed_state(&mut ws);
    let before = types(&ws);
    let outcome = rename(&mut ws, "stato", "fase");
    // Il motivo è una frase del catalogo, non un testo fisso.
    assert!(
        format!("{outcome:?}").contains("La nota ha già una proprietà «fase»."),
        "{outcome:?}"
    );
    assert_eq!(vault.read("n.md"), source);
    assert_eq!(types(&ws), before);
}

/// Senza note con la chiave non c'è niente da rinominare: il registro resta.
#[test]
fn renaming_a_key_no_note_has_leaves_the_registry_alone() {
    let (_vault, mut ws) = Vault::with(&[("n.md", "---\nvoto: 1\n---\n")]);
    typed_state(&mut ws);
    let before = types(&ws);
    rename(&mut ws, "stato", "fase");
    assert_eq!(types(&ws), before);
}

/// Un registro cambiato nel frattempo non si sovrascrive annullando, e non
/// ferma l'annullo: le note tornano, e dal registro va via solo ciò che la
/// rinomina ci aveva messo.
#[test]
fn undoing_a_rename_keeps_a_registry_changed_in_between() {
    let source = "---\nstato: bozza\n---\n";
    let (vault, mut ws) = Vault::with(&[("n.md", source)]);
    typed_state(&mut ws);
    rename(&mut ws, "stato", "fase");
    run(
        &mut ws,
        PROPERTY_TYPE_SET,
        json!({ "key": "voto", "type": "number" }),
    )
    .expect("tipo");
    let before = types(&ws);
    assert!(before["types"]["fase"].is_string(), "{before}");
    undo(&mut ws).expect("il cambio di tipo non si annulla: torna la rinomina");
    assert_eq!(vault.read("n.md"), source);
    let mut expected = before;
    expected["types"].as_object_mut().unwrap().remove("fase");
    expected["options"].as_object_mut().unwrap().remove("fase");
    assert_eq!(types(&ws), expected, "resta «voto», va via solo «fase»");
}

/// La chiave nuova ha cambiato tipo dopo la rinomina: annullare rimette le note
/// e quel tipo resta.
#[test]
fn undoing_a_rename_keeps_a_type_chosen_for_the_new_key() {
    let source = "---\nstato: bozza\n---\n";
    let (vault, mut ws) = Vault::with(&[("n.md", source)]);
    typed_state(&mut ws);
    rename(&mut ws, "stato", "fase");
    run(
        &mut ws,
        PROPERTY_TYPE_SET,
        json!({ "key": "fase", "type": "text" }),
    )
    .expect("tipo");
    let changed = types(&ws);
    undo(&mut ws).expect("si annulla");
    assert_eq!(vault.read("n.md"), source);
    assert_eq!(types(&ws), changed);
}

fn clear(ws: &mut Workspace) -> CommandOutcome {
    run(ws, NOTES_PROPERTIES_CLEAR, json!({ "doc": "n.md" })).expect("togli tutte")
}

/// Due `---` attaccati in testa sono un blocco vuoto, anche se più sotto c'è un
/// altro `---`: il testo in mezzo non è mai del frontmatter.
#[test]
fn an_empty_block_never_reaches_the_next_rule() {
    for (eol, bom) in [("\n", ""), ("\r\n", ""), ("\n", "\u{feff}")] {
        let source = format!("{bom}---\n---\nTesto\n\n---\nfine\n").replace('\n', eol);
        let body = "Testo\n\n---\nfine\n".replace('\n', eol);
        let (vault, mut ws) = Vault::with(&[("n.md", &source)]);
        clear(&mut ws);
        assert_eq!(vault.read("n.md"), format!("{bom}{body}"));
        undo(&mut ws).unwrap();
        assert_eq!(vault.read("n.md"), source);

        // La proprietà nuova va dentro, fra i due `---`.
        set(&mut ws, "voto", "1").expect("nel blocco vuoto");
        assert_eq!(
            vault.read("n.md"),
            format!("{bom}---{eol}voto: 1{eol}---{eol}{body}")
        );
        assert_eq!(frontmatter(&ws, "n.md"), json!({ "voto": 1 }));

        // «Sorgente» mostra il blocco e basta.
        undo(&mut ws).unwrap();
        ws.set_active_context(Some(
            ViewContext::new(MAIN_PANE).with_doc(Some(DocId::new("n.md"))),
        ));
        let revealed = act(&mut ws, "source", json!({ "doc": "n.md" }), &[]);
        let ViewUpdate::Reveal { span, .. } = revealed else {
            panic!("{revealed:?}")
        };
        assert_eq!(&source[span.start..span.end], format!("---{eol}---{eol}"));
    }
    // Attaccati e senza niente dopo, o con dentro solo un commento.
    for (source, written) in [
        ("---\n---", "---\nvoto: 1\n---"),
        ("---\n---\n", "---\nvoto: 1\n---\n"),
        ("---\n\n---\nCorpo\n", "---\n\nvoto: 1\n---\nCorpo\n"),
        (
            "---\n# nota\n---\nCorpo\n",
            "---\n# nota\nvoto: 1\n---\nCorpo\n",
        ),
    ] {
        let (vault, mut ws) = Vault::with(&[("n.md", source)]);
        set(&mut ws, "voto", "1").unwrap_or_else(|e| panic!("{e}: {source:?}"));
        assert_eq!(vault.read("n.md"), written);
    }
}

/// Un `# …` da solo fra due `---` può essere un commento o un titolo: la
/// proprietà va accanto, ma «Togli tutte» non ha proprietà da togliere e lo
/// lascia.
#[test]
fn clearing_leaves_a_block_with_only_a_comment() {
    for source in [
        "---\n# Titolo\n---\nCorpo\n",
        "---\r\n# Titolo\r\n---\r\nCorpo\r\n",
    ] {
        let (vault, mut ws) = Vault::with(&[("n.md", source)]);
        assert!(clear(&mut ws).undo.is_none(), "{source:?}");
        assert_eq!(vault.read("n.md"), source);
    }
}

/// Se il pannello legge proprietà più sotto del blocco vuoto, scriverci dentro
/// le farebbe diventare testo: si rifiuta.
#[test]
fn properties_under_an_empty_block_are_not_turned_into_text() {
    let source = "---\n---\na: 1\n---\nCorpo\n";
    let (vault, mut ws) = Vault::with(&[("n.md", source)]);
    if frontmatter(&ws, "n.md") == json!({ "a": 1 }) {
        assert!(set(&mut ws, "voto", "1").is_err());
        assert!(set(&mut ws, "a", "2").is_err());
        assert_eq!(vault.read("n.md"), source);
    }
}

/// Una nota che comincia con una frase o un elenco fra due `---` non ha un
/// frontmatter: la proprietà va in un blocco nuovo sopra, e «Togli tutte» non
/// toglie il testo.
#[test]
fn text_between_two_rules_is_not_a_frontmatter() {
    for text in [
        "---\nUna frase qualsiasi.\n---\nCorpo\n",
        "---\n- uno\n- due\n---\nCorpo\n",
        "---\r\nUna frase\r\nsu due righe\r\n---\r\nCorpo\r\n",
    ] {
        let (vault, mut ws) = Vault::with(&[("n.md", text)]);
        let eol = if text.contains('\r') { "\r\n" } else { "\n" };
        let none = clear(&mut ws);
        assert!(none.undo.is_none(), "{text:?}");
        assert_eq!(vault.read("n.md"), text);

        set(&mut ws, "voto", "1").unwrap_or_else(|e| panic!("{e}: {text:?}"));
        assert_eq!(
            vault.read("n.md"),
            format!("---{eol}voto: 1{eol}---{eol}{eol}{text}")
        );
        assert_eq!(frontmatter(&ws, "n.md"), json!({ "voto": 1 }));
        undo(&mut ws).unwrap();
        assert_eq!(vault.read("n.md"), text);
    }
    // Uno YAML rotto invece può essere un frontmatter: non se ne scrive uno
    // sopra.
    let broken = "---\na: [x\nb: 1\n---\nCorpo\n";
    let (vault, mut ws) = Vault::with(&[("n.md", broken)]);
    assert!(set(&mut ws, "voto", "1").is_err());
    assert_eq!(vault.read("n.md"), broken);
}

/// Un blocco di testo in fondo al frontmatter tiene il suo ultimo a capo
/// qualunque cosa gli si scriva accanto.
#[test]
fn a_block_text_at_the_end_does_not_stop_the_others() {
    for block in ["|\n  uno\n  due\n", ">\n  uno\n", "|+\n  uno\n\n"] {
        for eol in ["\n", "\r\n"] {
            let head = format!("---\nprima: 1\ntesto: {block}").replace('\n', eol);
            let tail = format!("---{eol}Corpo{eol}");
            let source = format!("{head}{tail}");
            let check = |vault: &Vault, row: &str| {
                assert_eq!(vault.read("n.md"), format!("{head}{row}{tail}"));
            };
            let (vault, mut ws) = Vault::with(&[("n.md", &source)]);
            set(&mut ws, "voto", "1").unwrap_or_else(|e| panic!("{e}: {source:?}"));
            check(&vault, &format!("voto: 1{eol}"));
            run(
                &mut ws,
                NOTES_PROPERTY_REMOVE,
                json!({ "doc": "n.md", "key": "voto" }),
            )
            .unwrap_or_else(|e| panic!("{e}: {source:?}"));
            check(&vault, "");
            run(
                &mut ws,
                NOTES_ALIAS_ADD,
                json!({ "doc": "n.md", "alias": "x" }),
            )
            .unwrap_or_else(|e| panic!("{e}: {source:?}"));
            check(&vault, &format!("aliases: [\"x\"]{eol}"));
            let gone = run(&mut ws, PROPERTY_KEY_DELETE, json!({ "key": "aliases" })).unwrap();
            assert!(gone.partial.is_none(), "{gone:?}");
            check(&vault, "");
        }
    }
}

fn act(ws: &mut Workspace, action: &str, payload: Value, fields: &[(&str, &str)]) -> ViewUpdate {
    ws.view_action(
        &ViewInstance::only(PROPERTIES_VIEW),
        UiAction::new(action).with_payload(payload).with_fields(
            fields
                .iter()
                .map(|(field, value)| FieldValue {
                    field: field.to_string(),
                    value: UiValue::Text(value.to_string()),
                })
                .collect(),
        ),
    )
    .unwrap()
}

/// Il campo che torna com'era mostrato non scrive niente, con e senza un tipo
/// dichiarato; uno cambiato davvero sì.
#[test]
fn confirming_a_field_without_touching_it_writes_nothing() {
    for written in [
        "\"42\"",
        "\"true\"",
        "\"null\"",
        "\"\"",
        "\"[a, b]\"",
        "\"- a\"",
        "'\"ciao\"'",
        "\" spazio \"",
        "\"uno\\ndue\"",
        "[a, \"2\"]",
    ] {
        for declared in [false, true] {
            let source = format!("---\ncampo: {written}\n---\n");
            let (vault, mut ws) = Vault::with(&[("n.md", &source)]);
            if declared {
                let kind = if written.starts_with('[') {
                    "list"
                } else {
                    "text"
                };
                run(
                    &mut ws,
                    PROPERTY_TYPE_SET,
                    json!({ "key": "campo", "type": kind }),
                )
                .expect("tipo");
            }
            let fields = shown(&ws);
            let Some((_, value)) = fields.iter().find(|(key, _)| key == "campo") else {
                panic!("{written}: {fields:?}")
            };
            // Un `<input>` non tiene gli a capo.
            let value = value.replace('\n', "");
            let payload = json!({ "key": "campo", "doc": "n.md" });
            act(&mut ws, "set", payload.clone(), &[("campo", &value)]);
            assert_eq!(vault.read("n.md"), source, "{written}, {declared}");
            act(&mut ws, "set", payload, &[("campo", "altro")]);
            assert_ne!(vault.read("n.md"), source, "{written}, {declared}");
        }
    }
}

/// `[[Torino]]` scritto senza virgolette è un elenco in un elenco per YAML, ma
/// per chi scrive è un collegamento: si cambia come gli altri.
#[test]
fn an_unquoted_link_can_be_replaced() {
    for value in ["[[Roma]]", "Roma"] {
        let (vault, mut ws) = Vault::with(&[("n.md", "---\nluogo: [[Torino]]\nanno: 1\n---\n")]);
        set(&mut ws, "luogo", value).unwrap_or_else(|e| panic!("{value}: {e}"));
        assert_eq!(
            vault.read("n.md"),
            format!("---\nluogo: \"{value}\"\nanno: 1\n---\n")
        );
    }
}

/// Il commento in coda a un elenco su più righe resta.
#[test]
fn the_comment_after_a_list_on_more_rows_stays() {
    let (vault, mut ws) = Vault::with(&[("n.md", "---\na: [x,\n  y] # nota\nb: 1\n---\n")]);
    set(&mut ws, "a", "z").unwrap();
    assert_eq!(vault.read("n.md"), "---\na: \"z\" # nota\nb: 1\n---\n");
}

/// Il tipo della nota segue le stesse regole: dentro il blocco vuoto, sopra il
/// testo, accanto a un blocco di testo in fondo.
#[test]
fn a_note_type_goes_where_a_property_would() {
    let kind = "---\ntipo: tipo\n---\n";
    for (source, wanted) in [
        (
            "---\n---\nTesto\n\n---\nfine\n",
            "---\nROW\n---\nTesto\n\n---\nfine\n",
        ),
        (
            "---\nUna frase\n---\n",
            "---\nROW\n---\n\n---\nUna frase\n---\n",
        ),
        ("---\nt: |\n  uno\n---\n", "---\nt: |\n  uno\nROW\n---\n"),
    ] {
        let (vault, mut ws) = Vault::with(&[("n.md", source), ("Tipi/Libro.md", kind)]);
        run(
            &mut ws,
            NOTES_TYPE_SET,
            json!({ "doc": "n.md", "type": "Libro" }),
        )
        .unwrap_or_else(|e| panic!("{e}: {source:?}"));
        let after = vault.read("n.md");
        let row = after.lines().find(|l| l.starts_with("tipo:")).unwrap();
        assert_eq!(after, wanted.replace("ROW", row));
    }
    let broken = "---\na: [x\nb: 1\n---\nCorpo\n";
    let (vault, mut ws) = Vault::with(&[("n.md", broken), ("Tipi/Libro.md", kind)]);
    let written = run(
        &mut ws,
        NOTES_TYPE_SET,
        json!({ "doc": "n.md", "type": "Libro" }),
    );
    assert!(written.is_err(), "{written:?}");
    assert_eq!(vault.read("n.md"), broken);
}

/// Il rifiuto di una rinomina nel vault dice il nome, con la frase del catalogo.
#[test]
fn a_refused_rename_names_the_property() {
    let (vault, mut ws) = Vault::with(&[("n.md", "---\nstage: x\n---\n")]);
    for (key, kind) in [("stage", "status"), ("due", "date")] {
        run(
            &mut ws,
            PROPERTY_TYPE_SET,
            json!({ "key": key, "type": kind }),
        )
        .unwrap();
    }
    for (new, said) in [
        ("stage", "La proprietà si chiama già «stage»."),
        ("due", "Nel vault «due» ha già un tipo diverso"),
    ] {
        let refused = run(
            &mut ws,
            PROPERTY_KEY_RENAME,
            json!({ "old_key": "stage", "new_key": new }),
        );
        let (Err(PluginError::BadArgs(text)) | Err(PluginError::Conflict(text))) = refused else {
            panic!("rifiuto atteso per {new}: {refused:?}")
        };
        assert!(format!("{text:?}").contains(said), "{text:?}");
    }
    assert_eq!(vault.read("n.md"), "---\nstage: x\n---\n");
}

/// Tolta l'ultima proprietà non restano due `---` sole; restano se fra loro c'è
/// un commento, o se il testo dopo diventerebbe lui il blocco.
#[test]
fn removing_the_last_property_removes_the_block() {
    for (source, wanted) in [
        ("---\na: 1\n---\nCorpo\n", "Corpo\n"),
        ("---\r\na: 1\r\n---\r\nCorpo\r\n", "Corpo\r\n"),
        ("\u{feff}---\na: 1\n---\nCorpo\n", "\u{feff}Corpo\n"),
        ("---\na: 1\n---", ""),
        ("---\n\na:\n  - x\n\n---\n\nCorpo\n", "\nCorpo\n"),
        ("---\n# mio\na: 1\n---\nCorpo\n", "---\n# mio\n---\nCorpo\n"),
        (
            "---\na: 1\n---\n---\nb: 2\n---\n",
            "---\n\n---\n---\nb: 2\n---\n",
        ),
        ("---\na: 1\nb: 2\n---\n", "---\nb: 2\n---\n"),
    ] {
        for (command, args) in [
            (NOTES_PROPERTY_REMOVE, json!({ "doc": "n.md", "key": "a" })),
            (PROPERTY_KEY_DELETE, json!({ "key": "a" })),
        ] {
            let (vault, mut ws) = Vault::with(&[("n.md", source)]);
            run(&mut ws, command, args).unwrap_or_else(|e| panic!("{e}: {source:?}"));
            assert_eq!(vault.read("n.md"), wanted, "{command}: {source:?}");
            undo(&mut ws).unwrap();
            assert_eq!(vault.read("n.md"), source, "annullo di {command}");
        }
    }
}

#[test]
fn a_command_on_every_note_says_when_no_note_is_concerned() {
    let (_vault, mut ws) = Vault::with(&[("a.md", "---\ntags: [uno]\n---\n")]);
    for (command, args) in [
        (PROPERTY_KEYS_MIGRATE, json!({})),
        (PROPERTY_KEY_DELETE, json!({"key": "stato"})),
        (
            PROPERTY_KEY_RENAME,
            json!({"old_key": "stato", "new_key": "fase"}),
        ),
    ] {
        for mode in [InvokeMode::DryRun, InvokeMode::Apply] {
            let said = ws
                .invoke_command(command, args.clone(), mode, Actor::User)
                .unwrap();
            assert!(
                !matches!(said.effect, CommandEffect::Plan(_)),
                "{command}: niente da approvare"
            );
            assert!(said.notify.is_some(), "{command}");
            assert!(said.undo.is_none(), "{command}");
        }
    }
}
