// Il banco di questa feature vive con lei: senza la cargo feature `properties`
// (§16.3) il modulo non è compilato, e un test che lo nomina non avrebbe un
// soggetto.
#![cfg(feature = "properties")]
//! La data e ora nel pannello proprietà attraverso il kernel vero: il nodo
//! `fub.date_time` col ripiego del campo di testo, e la forma del file che
//! resta intera (secondi e fuso) anche nella vista globale.

use camino::Utf8PathBuf;
use fub_abi::model::DocId;
use fub_abi::session::ViewContext;
use fub_abi::text::Text;
use fub_abi::traits::{PluginManifest, ViewInstance};
use fub_abi::ui::{UiKind, UiNode, DATE_TIME_NS};
use fub_features::{PropertiesView, GLOBAL_PROPERTIES_VIEW, PROPERTIES_ID, PROPERTIES_VIEW};
use fub_format_markdown::MarkdownProvider;
use fub_kernel::{FormatRegistry, Workspace, MAIN_PANE};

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
        ws.register_view_provider(PROPERTIES_ID, Box::new(PropertiesView))
            .expect("view");
        ws.reindex().expect("reindex");
        ws
    }
}

fn instance() -> ViewInstance {
    ViewInstance::only(PROPERTIES_VIEW)
}

fn global_instance() -> ViewInstance {
    ViewInstance::only(GLOBAL_PROPERTIES_VIEW)
}

fn open_notes(ws: &Workspace, rel: &str) {
    ws.set_active_context(Some(
        ViewContext::new(MAIN_PANE).with_doc(Some(DocId::new(rel))),
    ));
}

/// Il nodo di una data senza ora, il `date_picker` del campo `key`.
fn date_picker(node: &UiNode, key: &str) -> bool {
    match &node.kind {
        UiKind::DatePicker { field, .. } => field == key,
        UiKind::Stack { children, .. }
        | UiKind::Form { children, .. }
        | UiKind::Section { children, .. } => children.iter().any(|c| date_picker(c, key)),
        UiKind::List { items } => items.iter().any(|c| date_picker(c, key)),
        _ => false,
    }
}

#[test]
fn datetime_inside_a_list_keeps_its_clock_and_offset_in_global_values() {
    let vault = Vault::new();
    vault.put("a.md", "---\nwhen: [\"2026-01-02T10:20:30+02:00\"]\n---\n");
    let ws = vault.open();
    let global = serde_json::to_string(&ws.render_view(&global_instance()).unwrap()).unwrap();
    assert!(global.contains("2026-01-02T10:20:30+02:00"), "{global}");
}

/// Il nodo di una data e ora, col suo ripiego.
fn date_time_node<'a>(node: &'a UiNode, key: &str) -> Option<&'a UiNode> {
    match &node.kind {
        UiKind::Custom { ns, fallback, .. } if ns == DATE_TIME_NS => fallback
            .iter()
            .any(|c| matches!(&c.kind, UiKind::TextInput { field, .. } if field == key))
            .then_some(node),
        UiKind::Stack { children, .. }
        | UiKind::Form { children, .. }
        | UiKind::Section { children, .. } => children.iter().find_map(|c| date_time_node(c, key)),
        UiKind::List { items } => items.iter().find_map(|c| date_time_node(c, key)),
        _ => None,
    }
}

/// Una data e ora nel pannello è il nodo `fub.date_time` (la shell la mostra
/// nella lingua di chi la usa) col ripiego per una shell che non lo conosce:
/// un solo campo di testo con la forma esatta del file, secondi e fuso
/// compresi. Una data senza ora resta il `date_picker`.
#[test]
fn a_date_and_time_is_the_date_time_node_with_the_iso_text_field_as_fallback() {
    let vault = Vault::new();
    vault.put(
        "a.md",
        "---\nwhen: 2027-01-30T14:30:15+02:00\nplain: 2027-01-30T14:30\nday: 2027-01-30\n---\n",
    );
    let ws = vault.open();
    open_notes(&ws, "a.md");
    let tree = ws.render_view(&instance()).unwrap();
    for (key, raw) in [
        ("when", "2027-01-30T14:30:15+02:00"),
        ("plain", "2027-01-30T14:30"),
    ] {
        let node = date_time_node(&tree, key).unwrap_or_else(|| panic!("{key}: {tree:?}"));
        let UiKind::Custom {
            payload, fallback, ..
        } = &node.kind
        else {
            unreachable!()
        };
        assert_eq!(payload, &serde_json::json!({}));
        assert_eq!(fallback.len(), 1, "{fallback:?}");
        let UiKind::TextInput {
            value,
            label,
            action,
            ..
        } = &fallback[0].kind
        else {
            panic!("{fallback:?}")
        };
        assert_eq!(value, raw);
        assert_eq!(label, &Some(Text::from(key)));
        let action = action.as_ref().expect("il campo ha la sua azione");
        assert_eq!(action.action.0, "set");
        assert_eq!(action.payload["key"], key);
    }
    assert!(date_time_node(&tree, "day").is_none());
    assert!(date_picker(&tree, "day"));
}
