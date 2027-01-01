// Il banco di questa feature vive con lei: senza la cargo feature `properties`
// (§16.3) il modulo non è compilato, e un test che lo nomina non avrebbe un
// soggetto.
#![cfg(feature = "properties")]
//! La specie di un valore riscritto da un testo (`note.property.set` col valore
//! letto), attraverso il kernel vero: ciò che si vede è il frontmatter.

use camino::Utf8PathBuf;
use fub_abi::command::InvokeMode;
use fub_abi::event::Actor;
use fub_abi::settings::SettingValue;
use fub_abi::traits::PluginManifest;
use fub_features::{
    PropertiesCommands, NOTES_PROPERTY_REMOVE, NOTES_PROPERTY_SET, PROPERTIES_ID,
    PROPERTY_KEY_RENAME, PROPERTY_TYPE_SET,
};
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
        let mut ws = Workspace::new(&self.root, registry).expect("l'apertura del vault riesce");
        ws.register_plugin(
            PluginManifest::core("fub.core-test", "Core test")
                .configuring(fub_kernel::properties::properties_settings())
                .speaking("it", fub_kernel::properties::catalog()),
            fub_kernel::Trust::Core,
        )
        .expect("impostazioni core dichiarate");
        ws.register_plugin(
            PluginManifest::core(PROPERTIES_ID, PROPERTIES_ID)
                .speaking("it", fub_features::properties::catalog()),
            fub_kernel::Trust::Core,
        )
        .expect("dichiarato");
        ws.register_command_provider(PROPERTIES_ID, Box::new(PropertiesCommands))
            .expect("comandi");
        ws.reindex().expect("reindex");
        ws
    }
}

/// Il testo scritto in una cella arriva fra virgolette col valore letto
/// (`expected`): un numero, un sì/no o un elenco restano della loro specie; un
/// testo che somiglia a un numero resta testo; il tipo dichiarato vince.
#[test]
fn a_text_over_an_observed_value_keeps_its_kind() {
    let vault = Vault::new();
    vault.put(
        "n.md",
        "---\nspesa: 1200\nfatto: false\ncodice: \"007\"\nvoci: [a, b]\ndati: {x: 1}\nvoto: \"3\"\nnumero: 5\n---\n",
    );
    let mut ws = vault.open();
    ws.invoke_command(
        PROPERTY_TYPE_SET,
        serde_json::json!({ "key": "voto", "type": "number" }),
        InvokeMode::Apply,
        Actor::User,
    )
    .expect("tipo dichiarato");
    let mut write = |key: &str, observed: serde_json::Value, typed: &str| {
        ws.invoke_command(
            NOTES_PROPERTY_SET,
            serde_json::json!({
                "doc": "n.md",
                "key": key,
                "value": serde_json::to_string(typed).unwrap(),
                "expected": serde_json::json!({ "kind": "value", "value": observed }).to_string(),
            }),
            InvokeMode::Apply,
            Actor::User,
        )
    };
    let number = |n: f64| serde_json::json!({ "kind": "number", "value": n });
    write("spesa", number(1200.0), "1500.5").expect("numero");
    assert!(
        vault.read("n.md").contains("spesa: 1500.5\n"),
        "{}",
        vault.read("n.md")
    );
    write(
        "fatto",
        serde_json::json!({ "kind": "bool", "value": false }),
        "true",
    )
    .expect("sì/no");
    assert!(vault.read("n.md").contains("fatto: true\n"));
    write(
        "codice",
        serde_json::json!({ "kind": "text", "value": "007" }),
        "008",
    )
    .expect("testo");
    assert!(vault.read("n.md").contains("codice: \"008\"\n"));
    write(
        "codice",
        serde_json::json!({ "kind": "text", "value": "008" }),
        "3331234567",
    )
    .expect("testo");
    assert!(vault.read("n.md").contains("codice: \"3331234567\"\n"));
    write(
        "codice",
        serde_json::json!({ "kind": "text", "value": "3331234567" }),
        "true",
    )
    .expect("testo");
    assert!(vault.read("n.md").contains("codice: \"true\"\n"));
    // Uno zero in testa o troppe cifre per un numero: il testo non si perde.
    write("numero", number(5.0), "007").expect("testo");
    assert!(
        vault.read("n.md").contains("numero: \"007\"\n"),
        "{}",
        vault.read("n.md")
    );
    // Il tipo dichiarato vince: la nota aveva un testo.
    write("voto", number(3.0), "4").expect("dichiarato");
    assert!(
        vault.read("n.md").contains("voto: 4\n"),
        "{}",
        vault.read("n.md")
    );
    assert!(write("voto", number(4.0), "quattro").is_err());
    // Un elenco resta elenco, un oggetto non diventa testo.
    let list = serde_json::json!({ "kind": "list", "value": [
        { "kind": "text", "value": "a" }, { "kind": "text", "value": "b" } ] });
    write("voci", list, "c").expect("elenco");
    assert!(
        vault.read("n.md").contains("voci: [\"c\"]\n"),
        "{}",
        vault.read("n.md")
    );
    let object = serde_json::json!({ "kind": "unknown", "value": { "x": 1 } });
    assert!(write("dati", object, "testo").is_err());
    assert!(vault.read("n.md").contains("dati: {x: 1}\n"));
}

/// La prima voce scritta in una cella vuota di una proprietà a elenco apre
/// l'elenco, anche se la nota non ha ancora la proprietà.
#[test]
fn a_text_in_an_empty_list_cell_starts_the_list() {
    let vault = Vault::new();
    vault.put("n.md", "---\ntags:\n---\n");
    let mut ws = vault.open();
    for (doc, key, expected, wanted) in [
        (
            "n.md",
            "tags",
            serde_json::json!({ "kind": "value", "value": { "kind": "empty" } }),
            "tags: [\"lavoro\"]\n",
        ),
        (
            "n.md",
            "aliases",
            serde_json::json!({ "kind": "absent" }),
            "aliases: [\"lavoro\"]\n",
        ),
    ] {
        ws.invoke_command(
            NOTES_PROPERTY_SET,
            serde_json::json!({
                "doc": doc,
                "key": key,
                "value": "\"lavoro\"",
                "expected": expected.to_string(),
            }),
            InvokeMode::Apply,
            Actor::User,
        )
        .expect(key);
        let now = vault.read(doc);
        assert!(now.contains(wanted), "{doc}: {now}");
    }
}

/// Senza il valore letto la scrittura resta quella chiesta: `"1500"` fra
/// virgolette è un testo, com'era.
#[test]
fn a_quoted_text_without_an_observed_value_stays_text() {
    let vault = Vault::new();
    vault.put("n.md", "---\nspesa: 1200\n---\n");
    let mut ws = vault.open();
    ws.invoke_command(
        NOTES_PROPERTY_SET,
        serde_json::json!({ "doc": "n.md", "key": "spesa", "value": "\"1500\"" }),
        InvokeMode::Apply,
        Actor::User,
    )
    .expect("scritto");
    assert!(vault.read("n.md").contains("spesa: \"1500\"\n"));
}

/// Un oggetto letto, anche dentro un elenco, non si sostituisce con niente di
/// ciò che si scrive in una cella: né un numero, né un elenco, né un testo di
/// un tipo dichiarato. Togliere la proprietà resta possibile.
#[test]
fn an_observed_object_is_never_replaced() {
    let vault = Vault::new();
    let body = "---\nvoce: {x: 1}\nautore: {x: 1}\nopere: [{a: 1}, {b: 2}]\npersone: [{a: 1}]\nmisto: [a, b]\n---\n";
    vault.put("n.md", body);
    let mut ws = vault.open();
    for (key, kind) in [("autore", "text"), ("persone", "people"), ("misto", "text")] {
        ws.invoke_command(
            PROPERTY_TYPE_SET,
            serde_json::json!({ "key": key, "type": kind }),
            InvokeMode::Apply,
            Actor::User,
        )
        .expect("tipo dichiarato");
    }
    let mut write = |key: &str, observed: serde_json::Value, value: &str| {
        ws.invoke_command(
            NOTES_PROPERTY_SET,
            serde_json::json!({
                "doc": "n.md",
                "key": key,
                "value": value,
                "expected": serde_json::json!({ "kind": "value", "value": observed }).to_string(),
            }),
            InvokeMode::Apply,
            Actor::User,
        )
    };
    let unknown =
        |value: serde_json::Value| serde_json::json!({ "kind": "unknown", "value": value });
    let object = || unknown(serde_json::json!({ "x": 1 }));
    let items = |values: Vec<serde_json::Value>| serde_json::json!({ "kind": "list", "value": values.into_iter().map(unknown).collect::<Vec<_>>() });
    let works = || {
        items(vec![
            serde_json::json!({ "a": 1 }),
            serde_json::json!({ "b": 2 }),
        ])
    };
    for (key, observed, value) in [
        ("voce", object(), "3"),
        ("voce", object(), "[a, b]"),
        ("voce", object(), "true"),
        ("voce", object(), "\"testo\""),
        ("autore", object(), "\"testo\""),
        ("opere", works(), "\"c\""),
        ("opere", works(), "[c]"),
        ("voce", items(vec![serde_json::json!([1, 2])]), "3"),
        (
            "persone",
            items(vec![serde_json::json!({ "a": 1 })]),
            "\"c\"",
        ),
    ] {
        let refused = write(key, observed, value).expect_err(key);
        assert!(
            format!("{refused:?}").contains("ha dentro altre voci"),
            "{key} {value}: {refused:?}"
        );
        assert_eq!(vault.read("n.md"), body, "{key} {value}");
    }
    // Un elenco semplice sotto un tipo dichiarato Testo si può correggere.
    write("misto", unknown(serde_json::json!(["a", "b"])), "\"a, b\"").expect("corretto");
    assert!(vault.read("n.md").contains("misto: \"a, b\"\n"));
    ws.invoke_command(
        NOTES_PROPERTY_REMOVE,
        serde_json::json!({
            "doc": "n.md",
            "key": "voce",
            "expected": serde_json::json!({ "kind": "value", "value": object() }).to_string(),
        }),
        InvokeMode::Apply,
        Actor::User,
    )
    .expect("tolta");
    assert!(!vault.read("n.md").contains("voce"));
}

/// I tipi delle proprietà dopo aver rinominato `tint` in `hue`, partendo da
/// `types`; `wrote`: se una nota è cambiata.
fn types_after_rename(vault: &Vault, types: &str, wrote: bool) -> serde_json::Value {
    let mut ws = vault.open();
    ws.set_setting("properties.types", SettingValue::Text(types.into()))
        .unwrap();
    let outcome = ws
        .invoke_command(
            PROPERTY_KEY_RENAME,
            serde_json::json!({"old_key": "tint", "new_key": "hue"}),
            InvokeMode::Apply,
            Actor::User,
        )
        .unwrap();
    assert_eq!(outcome.undo.is_some(), wrote, "{outcome:?}");
    let SettingValue::Text(raw) = ws.setting("properties.types").unwrap() else {
        panic!("text setting")
    };
    serde_json::from_str(&raw).unwrap()
}

const TINT: &str =
    r#"{"version":1,"types":{"tint":"select"},"options":{"tint":[{"name":"Rosso"}]}}"#;

/// Una proprietà che nessuna nota può rinominare non lascia una chiave nuova
/// nel registro dei tipi.
#[test]
fn a_rename_that_changes_no_note_leaves_the_types_alone() {
    let vault = Vault::new();
    let before: serde_json::Value = serde_json::from_str(TINT).unwrap();
    assert_eq!(types_after_rename(&vault, TINT, false), before);
    // La chiave nuova c'è già: la nota resta com'è.
    vault.put("a.md", "---\ntint: Rosso\nhue: Blu\n---\n");
    assert_eq!(types_after_rename(&vault, TINT, false), before);
    assert_eq!(vault.read("a.md"), "---\ntint: Rosso\nhue: Blu\n---\n");
}

/// Lo stesso quando la nota cambia sotto, a comando già partito.
#[test]
fn a_rename_refused_while_writing_puts_the_types_back() {
    let vault = Vault::new();
    vault.put("a.md", "---\ntint: Rosso\n---\n");
    let mut ws = vault.open();
    ws.set_setting("properties.types", SettingValue::Text(TINT.into()))
        .unwrap();
    ws.set_before_write_hook(
        PROPERTIES_ID,
        Some(std::sync::Arc::new(|_, _| {
            Err(fub_abi::PluginError::Conflict("altrove".into()))
        })),
    );
    let outcome = ws
        .invoke_command(
            PROPERTY_KEY_RENAME,
            serde_json::json!({"old_key": "tint", "new_key": "hue"}),
            InvokeMode::Apply,
            Actor::User,
        )
        .unwrap();
    assert!(outcome.partial.is_some() && outcome.undo.is_none());
    assert_eq!(
        ws.setting("properties.types").unwrap(),
        SettingValue::Text(TINT.into())
    );
}

/// Una chiave nuova che ha già lo stesso tipo, ma non le opzioni, le prende.
#[test]
fn a_renamed_key_brings_its_options_to_a_key_of_the_same_type() {
    let vault = Vault::new();
    vault.put("a.md", "---\ntint: Rosso\n---\n");
    let types = types_after_rename(
        &vault,
        r#"{"version":1,"types":{"tint":"select","hue":"select"},"options":{"tint":[{"name":"Rosso"}]}}"#,
        true,
    );
    assert_eq!(types["options"]["hue"], types["options"]["tint"]);
}

/// Un testo o una data scritti senza virgolette restano senza; le prendono
/// solo dove YAML, o un altro programma, leggerebbe altro.
#[test]
fn a_plain_value_stays_plain() {
    for (before, value, after) in [
        ("stato: aperto # nota", "\"chiuso\"", "stato: chiuso # nota"),
        ("stato: aperto", "\"in corso\"", "stato: in corso"),
        ("stato:", "\"chiuso\"", "stato: chiuso"),
        ("stato: 2026-12-10", "\"2026-12-15\"", "stato: 2026-12-15"),
        (
            "stato: 2026-12-10T09:30",
            "\"2026-12-15T09:30\"",
            "stato: 2026-12-15T09:30",
        ),
        // Chi le aveva le tiene.
        ("stato: \"aperto\"", "\"chiuso\"", "stato: \"chiuso\""),
        // Un testo che non è una data, un numero o un sì/no, ma ci somiglia.
        ("stato: aperto", "\"2026-12-15\"", "stato: \"2026-12-15\""),
        ("stato: aperto", "\"007\"", "stato: \"007\""),
        ("stato: aperto", "\"no\"", "stato: \"no\""),
        // Ciò che YAML taglierebbe o leggerebbe come altro.
        ("stato: aperto", "\"a: b\"", "stato: \"a: b\""),
        ("stato: aperto", "\"a #b\"", "stato: \"a #b\""),
        ("stato: aperto", "\"[[Nota]]\"", "stato: \"[[Nota]]\""),
        ("stato: aperto", "\"\"", "stato: \"\""),
        ("stato: aperto", "\" a\"", "stato: \" a\""),
        ("stato: aperto", "\"a\\nb\"", "stato: \"a\\nb\""),
    ] {
        let vault = Vault::new();
        vault.put("n.md", &format!("---\n{before}\naltro: x\n---\ncorpo\n"));
        vault
            .open()
            .invoke_command(
                NOTES_PROPERTY_SET,
                serde_json::json!({ "doc": "n.md", "key": "stato", "value": value }),
                InvokeMode::Apply,
                Actor::User,
            )
            .expect("scritta");
        assert_eq!(
            vault.read("n.md"),
            format!("---\n{after}\naltro: x\n---\ncorpo\n"),
            "{before} + {value}"
        );
    }
}

/// Un rifiuto delle proprietà si legge come una frase del catalogo: niente
/// inglese, niente messaggi del lettore JSON, e niente cambia.
#[test]
fn a_refusal_is_said_in_plain_words() {
    let vault = Vault::new();
    let body = "---\nvoto: 3\ntint: Rosso\n---\n";
    vault.put("n.md", body);
    let mut ws = vault.open();
    let mut refused = |command: &str, args: serde_json::Value, said: &str| {
        let error = ws
            .invoke_command(command, args, InvokeMode::Apply, Actor::User)
            .expect_err(said);
        assert!(format!("{error:?}").contains(said), "{error:?}");
    };
    for expected in [
        "testo",
        "[]",
        "{}",
        r#"{"kind":"value"}"#,
        r#"{"kind":"value","value":{"kind":"boh"}}"#,
        r#"{"kind":"value","altro":1}"#,
    ] {
        refused(
            NOTES_PROPERTY_SET,
            serde_json::json!({ "doc": "n.md", "key": "voto", "value": "4", "expected": expected }),
            "Il valore precedente di «voto» non si legge",
        );
    }
    ws.set_setting(
        "properties.types",
        SettingValue::Text(r#"{"version":1,"types":{"voto":"number"}}"#.into()),
    )
    .unwrap();
    let error = ws
        .invoke_command(
            NOTES_PROPERTY_SET,
            serde_json::json!({ "doc": "n.md", "key": "voto", "value": "tanto" }),
            InvokeMode::Apply,
            Actor::User,
        )
        .expect_err("un testo in un numero");
    assert!(
        format!("{error:?}").contains("Il valore non va bene per il tipo dichiarato di «voto»"),
        "{error:?}"
    );
    // Il registro scritto da un Fub più nuovo, o rotto a mano.
    for types in ["{", r#"{"version":99,"types":{"voto":"boh"}}"#] {
        ws.set_setting("properties.types", SettingValue::Text(types.into()))
            .unwrap();
        for (command, args) in [
            (
                PROPERTY_TYPE_SET,
                serde_json::json!({ "key": "voto", "type": "text" }),
            ),
            (
                PROPERTY_KEY_RENAME,
                serde_json::json!({ "old_key": "tint", "new_key": "hue" }),
            ),
        ] {
            let error = ws
                .invoke_command(command, args, InvokeMode::Apply, Actor::User)
                .expect_err(types);
            assert!(
                format!("{error:?}").contains("non si leggono o vengono da un Fub più nuovo"),
                "{command}: {error:?}"
            );
        }
        assert_eq!(
            ws.setting("properties.types").unwrap(),
            SettingValue::Text(types.into())
        );
    }
    assert_eq!(vault.read("n.md"), body);
}
