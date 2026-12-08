// Il banco di questa feature vive con lei: senza la cargo feature `properties`
// (§16.3) il modulo non è compilato, e un test che lo nomina non avrebbe un
// soggetto.
#![cfg(feature = "properties")]
//! Il pannello proprietà end-to-end attraverso il kernel vero: frontmatter
//! lessicale, tipi dichiarati, vista globale e rinomina reversibile.

use camino::Utf8PathBuf;
use fub_abi::command::{CommandEffect, InvokeMode, UndoStep};
use fub_abi::event::Actor;
use fub_abi::model::{DocId, PropertyType, PropertyTypes};
use fub_abi::session::ViewContext;
use fub_abi::settings::SettingValue;
use fub_abi::text::Text;
use fub_abi::traits::{PluginManifest, ViewInstance};
use fub_abi::ui::{FieldValue, UiAction, UiKind, UiNode, UiValue, DATE_TIME_NS};
use fub_features::{
    PropertiesCommands, PropertiesView, GLOBAL_PROPERTIES_VIEW, NOTES_ALIAS_ADD,
    NOTES_PROPERTIES_CLEAR, NOTES_PROPERTY_REMOVE, NOTES_PROPERTY_SET, PROPERTIES_ID,
    PROPERTIES_STATUS_VIEW, PROPERTIES_VIEW, PROPERTY_KEYS_MIGRATE, PROPERTY_KEY_DELETE,
    PROPERTY_KEY_RENAME, PROPERTY_OPTION_SET, PROPERTY_TARGET_SET, PROPERTY_TYPES_RESTORE,
    PROPERTY_TYPE_SET,
};
use fub_format_markdown::MarkdownProvider;
use fub_kernel::{FormatRegistry, Workspace, MAIN_PANE};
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
        ws.register_view_provider(PROPERTIES_ID, Box::new(PropertiesView))
            .expect("view");
        ws.register_command_provider(PROPERTIES_ID, Box::new(PropertiesCommands))
            .expect("comandi");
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

fn fields(tree: &UiNode) -> Vec<(String, &'static str)> {
    fn walk(node: &UiNode, out: &mut Vec<(String, &'static str)>) {
        match &node.kind {
            UiKind::TextInput { field, .. } => out.push((field.clone(), "text")),
            UiKind::Number { field, .. } => out.push((field.clone(), "number")),
            UiKind::Checkbox { field, .. } => out.push((field.clone(), "checkbox")),
            UiKind::DatePicker { field, .. } => out.push((field.clone(), "date")),
            UiKind::Select { field, .. } => out.push((field.clone(), "select")),
            UiKind::Custom { ns, fallback, .. } if ns == DATE_TIME_NS => {
                for child in fallback {
                    if let UiKind::TextInput { field, .. } = &child.kind {
                        out.push((field.clone(), "date_time"));
                    }
                }
            }
            UiKind::Stack { children, .. } => children.iter().for_each(|c| walk(c, out)),
            UiKind::List { items } => items.iter().for_each(|c| walk(c, out)),
            UiKind::Form { children, .. } | UiKind::Section { children, .. } => {
                children.iter().for_each(|c| walk(c, out))
            }
            _ => {}
        }
    }
    let mut out = Vec::new();
    walk(tree, &mut out);
    out
}

fn and_empty_state(tree: &UiNode) -> bool {
    fn walk(node: &UiNode) -> bool {
        match &node.kind {
            UiKind::EmptyState { .. } => true,
            UiKind::Stack { children, .. } => children.iter().any(walk),
            UiKind::List { items } => items.iter().any(walk),
            UiKind::Form { children, .. } | UiKind::Section { children, .. } => {
                children.iter().any(walk)
            }
            _ => false,
        }
    }
    walk(tree)
}

const MISTA: &str = "\
---
title: Hello
count: 3
done: false
when: 2026-01-02
tags:
  - a
  - b
see: \"[[Other]]\"
---

# Body stays

paragraph
";

#[test]
fn render_mixed_has_the_widget_right_for_key() {
    let vault = Vault::new();
    vault.put("a.md", MISTA);
    let ws = vault.open();
    open_notes(&ws, "a.md");
    let tree = ws.render_view(&instance()).unwrap();
    let fields = fields(&tree);
    assert!(fields.contains(&("title".into(), "text")), "{fields:?}");
    assert!(fields.contains(&("count".into(), "number")), "{fields:?}");
    assert!(fields.contains(&("done".into(), "checkbox")), "{fields:?}");
    assert!(fields.contains(&("when".into(), "date")), "{fields:?}");
    assert!(fields.contains(&("tags".into(), "text")), "{fields:?}");
    assert!(fields.contains(&("see".into(), "text")), "{fields:?}");
}

#[test]
fn no_one_notes_open_and_empty_state() {
    let vault = Vault::new();
    vault.put("a.md", MISTA);
    let ws = vault.open();
    let tree = ws.render_view(&instance()).unwrap();
    assert!(and_empty_state(&tree));
}

#[test]
fn the_status_bar_counts_the_properties_and_is_silent_otherwise() {
    let vault = Vault::new();
    vault.put("a.md", MISTA);
    vault.put("b.md", "# Solo corpo\n");
    let ws = vault.open();
    let status = ViewInstance::only(PROPERTIES_STATUS_VIEW);
    let silent = |tree: &UiNode| tree.children().is_empty();
    assert!(silent(&ws.render_view(&status).unwrap()));
    open_notes(&ws, "a.md");
    let tree = ws.render_view(&status).unwrap();
    let UiKind::Text { content } = &tree.kind else {
        panic!("the status is a text: {tree:?}");
    };
    assert_eq!(*content, Text::from("Proprietà: 6".to_string()));
    open_notes(&ws, "b.md");
    assert!(silent(&ws.render_view(&status).unwrap()));
}

/// Il titolo dell'unico stato vuoto del pannello, già risolto dal kernel.
fn empty_title(tree: &UiNode) -> Option<String> {
    fn walk(node: &UiNode) -> Option<String> {
        match &node.kind {
            UiKind::EmptyState { title, .. } => Some(title.to_string()),
            UiKind::Stack { children, .. } => children.iter().find_map(walk),
            _ => None,
        }
    }
    walk(tree)
}

/// Un PDF o un'immagine che nessun formato rivendica: il pannello si disegna e
/// dice che il file non ha proprietà, in modalità strutturata e sorgente,
/// invece di fallire a ogni ridisegno (`read_model` risponde `NotFound`,
/// `read_document` rifiuta i byte non UTF-8). Niente modulo per aggiungere:
/// non c'è un frontmatter dove scriverle.
#[test]
fn a_file_without_a_format_says_it_has_no_properties() {
    let vault = Vault::new();
    std::fs::write(
        vault.root.join("Stampa.pdf"),
        b"%PDF-1.7\n%\x80\x81\x82\x83\n",
    )
    .unwrap();
    std::fs::write(vault.root.join("Immagine.png"), b"\x89PNG\r\n\x1a\n\0\0").unwrap();
    let mut ws = vault.open();
    let status = ViewInstance::only(PROPERTIES_STATUS_VIEW);
    for mode in ["structured", "source"] {
        ws.view_action(
            &instance(),
            UiAction::new("mode").with_payload(serde_json::json!({ "mode": mode })),
        )
        .unwrap();
        for rel in ["Stampa.pdf", "Immagine.png"] {
            open_notes(&ws, rel);
            let tree = ws
                .render_view(&instance())
                .unwrap_or_else(|error| panic!("{mode} {rel}: {error:?}"));
            assert_eq!(
                empty_title(&tree).as_deref(),
                Some("Questo file non è una nota: non ha proprietà da mostrare."),
                "{mode} {rel}: {tree:?}"
            );
            assert!(fields(&tree).is_empty(), "{mode} {rel}: {tree:?}");
            assert!(
                ws.render_view(&status).unwrap().children().is_empty(),
                "the status bar stays silent on {rel}"
            );
        }
    }
}

#[test]
fn set_bool_writes_yaml_and_leaves_the_body() {
    let vault = Vault::new();
    vault.put("a.md", MISTA);
    let mut ws = vault.open();
    open_notes(&ws, "a.md");
    ws.view_action(
        &instance(),
        UiAction::new("set")
            .with_payload(serde_json::json!({"key": "done", "doc": "a.md"}))
            .with_fields(vec![FieldValue {
                field: "done".into(),
                value: UiValue::Bool(true),
            }]),
    )
    .expect("view_action");
    let after = vault.read("a.md");
    assert!(
        after.contains("done: true") || after.contains("done: true\n"),
        "{after}"
    );
    assert!(after.contains("# Body stays"), "{after}");
    assert!(after.contains("paragraph\n"), "{after}");
    let body = after.split_once("\n# Body stays").expect("corpo").1;
    let expected = MISTA.split_once("\n# Body stays").expect("orig").1;
    assert_eq!(body, expected);
}

#[test]
fn add_on_notes_without_frontmatter_born_the_block() {
    let vault = Vault::new();
    vault.put("a.md", "# Solo corpo\n\nresto\n");
    let mut ws = vault.open();
    open_notes(&ws, "a.md");
    ws.view_action(
        &instance(),
        UiAction::new("add")
            .with_payload(serde_json::json!({"doc": "a.md"}))
            .with_fields(vec![
                FieldValue {
                    field: "new_key".into(),
                    value: UiValue::Text("title".into()),
                },
                FieldValue {
                    field: "new_value".into(),
                    value: UiValue::Text("Ciao".into()),
                },
            ]),
    )
    .expect("view_action");
    let after = vault.read("a.md");
    assert!(after.starts_with("---\n"), "{after}");
    assert!(after.contains("title:"), "{after}");
    assert!(after.contains("# Solo corpo"), "{after}");
    assert!(after.contains("resto\n"), "{after}");
    let body = after.split_once("# Solo corpo").expect("corpo").1;
    let expected = "# Solo corpo\n\nresto\n"
        .split_once("# Solo corpo")
        .expect("orig")
        .1;
    assert_eq!(body, expected);
}

#[test]
fn remove_removes_the_key_and_the_body_remains() {
    let vault = Vault::new();
    vault.put("a.md", MISTA);
    let mut ws = vault.open();
    open_notes(&ws, "a.md");
    ws.view_action(
        &instance(),
        UiAction::new("remove").with_payload(serde_json::json!({"key": "count", "doc": "a.md"})),
    )
    .expect("view_action");
    let after = vault.read("a.md");
    assert!(!after.contains("count:"), "{after}");
    assert!(after.contains("title:"), "{after}");
    let body = after.split_once("\n# Body stays").expect("corpo").1;
    let expected = MISTA.split_once("\n# Body stays").expect("orig").1;
    assert_eq!(body, expected);
}

#[test]
fn dry_run_not_writes() {
    let vault = Vault::new();
    vault.put("a.md", MISTA);
    let mut ws = vault.open();
    let before = vault.read("a.md");
    let outcome = ws
        .invoke_command(
            NOTES_PROPERTY_SET,
            serde_json::json!({"doc": "a.md", "key": "done", "value": "true"}),
            InvokeMode::DryRun,
            Actor::User,
        )
        .expect("dry_run");
    assert!(
        matches!(outcome.effect, CommandEffect::Plan(_)),
        "{:?}",
        outcome.effect
    );
    assert_eq!(vault.read("a.md"), before);
}

#[test]
fn undo_of_the_set_restores_the_block() {
    let vault = Vault::new();
    vault.put("a.md", MISTA);
    let mut ws = vault.open();
    let before = vault.read("a.md");
    let outcome = ws
        .invoke_command(
            NOTES_PROPERTY_SET,
            serde_json::json!({"doc": "a.md", "key": "done", "value": "true"}),
            InvokeMode::Apply,
            Actor::User,
        )
        .expect("apply");
    let after = vault.read("a.md");
    assert_ne!(after, before);
    let undo = outcome.undo.expect("undoable");
    let UndoStep::Edit(p) = &undo.steps[0] else {
        panic!("atteso Edit, trovato {:?}", undo.steps);
    };
    ws.apply_edit(&p.doc, p.edit.clone()).expect("inverse");
    assert_eq!(vault.read("a.md"), before);
}

#[test]
fn tagged_property_cas_distinguishes_absent_null_false_and_revision() {
    let vault = Vault::new();
    vault.put("a.md", "---\nnullable:\nflag: false\n---\n\nBody\n");
    let mut ws = vault.open();
    let original = ws.document_revision(&DocId::new("a.md")).unwrap();
    let run = |ws: &mut Workspace,
               key: &str,
               value: &str,
               expected: serde_json::Value,
               revision: Option<&str>| {
        let mut args = serde_json::json!({
            "doc": "a.md", "key": key, "value": value,
            "expected": expected.to_string()
        });
        if let Some(revision) = revision {
            args["expected_revision"] = revision.into();
        }
        ws.invoke_command(NOTES_PROPERTY_SET, args, InvokeMode::Apply, Actor::User)
    };
    let present_null = serde_json::json!({"kind":"value","value":{"kind":"empty"}});
    let absent = serde_json::json!({"kind":"absent"});
    assert!(matches!(
        run(&mut ws, "nullable", "42", absent.clone(), None),
        Err(fub_abi::PluginError::Conflict(_))
    ));
    assert!(vault.read("a.md").contains("nullable:"));
    run(&mut ws, "nullable", "42", present_null, Some(&original.0)).unwrap();
    let after_null = vault.read("a.md");
    assert!(after_null.contains("nullable: 42"), "{after_null}");
    assert!(matches!(
        run(
            &mut ws,
            "flag",
            "true",
            serde_json::json!({"kind":"value","value":{"kind":"bool","value":true}}),
            None
        ),
        Err(fub_abi::PluginError::Conflict(_))
    ));
    assert!(matches!(
        run(
            &mut ws,
            "flag",
            "true",
            serde_json::json!({"kind":"value","value":{"kind":"bool","value":false}}),
            Some(&original.0)
        ),
        Err(fub_abi::PluginError::Conflict(_))
    ));
    assert!(vault.read("a.md").contains("flag: false"));
    run(&mut ws, "missing", "false", absent, None).unwrap();
    assert!(vault.read("a.md").contains("missing: false"));
}

#[test]
fn the_commands_are_in_the_record() {
    let vault = Vault::new();
    let ws = vault.open();
    let ids: Vec<String> = ws.commands().into_iter().map(|c| c.id).collect();
    assert!(ids.contains(&NOTES_PROPERTY_SET.to_string()), "{ids:?}");
    assert!(ids.contains(&NOTES_PROPERTY_REMOVE.to_string()), "{ids:?}");
    assert!(ids.contains(&PROPERTY_TYPE_SET.to_string()), "{ids:?}");
    assert!(ids.contains(&PROPERTY_KEY_RENAME.to_string()), "{ids:?}");
}

fn declare(ws: &mut Workspace, key: &str, kind: &str) {
    ws.invoke_command(
        PROPERTY_TYPE_SET,
        serde_json::json!({"key": key, "type": kind}),
        InvokeMode::Apply,
        Actor::User,
    )
    .expect("declare property type");
}

#[test]
fn declared_widgets_preserve_datetime_and_unknown_yaml_is_source_only() {
    let vault = Vault::new();
    vault.put("a.md", "---\ncount: \"5\"\ndue: 2026-01-02\nwhen: 2026-01-02T10:20:30+02:00\nnested:\n  child: [a, {b: c}]\nlist: [a, [nested]]\n---\n\n# Body\n");
    let mut ws = vault.open();
    declare(&mut ws, "count", "number");
    declare(&mut ws, "due", "date");
    declare(&mut ws, "when", "date_time");
    open_notes(&ws, "a.md");
    let tree = ws.render_view(&instance()).unwrap();
    let fields = fields(&tree);
    assert!(fields.contains(&("count".into(), "number")), "{fields:?}");
    assert!(fields.contains(&("due".into(), "date")), "{fields:?}");
    assert!(fields.contains(&("when".into(), "date_time")), "{fields:?}");
    assert!(
        !fields
            .iter()
            .any(|(key, _)| key == "nested" || key == "list"),
        "{fields:?}"
    );
    let json = serde_json::to_string(&tree).unwrap();
    assert!(
        json.contains("source only") || json.contains("solo sorgente"),
        "{json}"
    );
    let before = vault.read("a.md");
    ws.view_action(
        &instance(),
        UiAction::new("set")
            .with_payload(serde_json::json!({"key":"when","doc":"a.md"}))
            .with_fields(vec![FieldValue {
                field: "when".into(),
                value: UiValue::Text("2026-01-02T10:20:30+02:00".into()),
            }]),
    )
    .unwrap();
    assert!(vault.read("a.md").contains("2026-01-02T10:20:30+02:00"));
    assert!(before.contains("nested:\n  child: [a, {b: c}]"));
    assert!(vault.read("a.md").contains("nested:\n  child: [a, {b: c}]"));
}

#[test]
fn presentation_modes_hide_widgets_and_reveal_exact_frontmatter() {
    let vault = Vault::new();
    vault.put("a.md", "---\nodd: {nested: true} # keep\n---\n\n# Body\n");
    let mut ws = vault.open();
    open_notes(&ws, "a.md");
    ws.view_action(
        &instance(),
        UiAction::new("mode").with_payload(serde_json::json!({"mode":"hidden"})),
    )
    .unwrap();
    assert!(
        !serde_json::to_string(&ws.render_view(&instance()).unwrap())
            .unwrap()
            .contains("odd")
    );
    ws.view_action(
        &instance(),
        UiAction::new("mode").with_payload(serde_json::json!({"mode":"source"})),
    )
    .unwrap();
    let source_tree = serde_json::to_string(&ws.render_view(&instance()).unwrap()).unwrap();
    assert!(
        source_tree.contains("odd: {nested: true} # keep"),
        "{source_tree}"
    );
    let update = ws
        .view_action(
            &instance(),
            UiAction::new("source").with_payload(serde_json::json!({"doc":"a.md"})),
        )
        .unwrap();
    assert!(
        matches!(update, fub_abi::ui::ViewUpdate::Reveal { doc_id, span }
        if doc_id == "a.md" && &vault.read("a.md")[span.start..span.end] == "---\nodd: {nested: true} # keep\n---\n")
    );
    ws.view_action(
        &instance(),
        UiAction::new("mode").with_payload(serde_json::json!({"mode":"structured"})),
    )
    .unwrap();
    assert!(serde_json::to_string(&ws.render_view(&instance()).unwrap())
        .unwrap()
        .contains("odd"));
}

#[test]
fn types_persist_across_reopen_and_invalid_registry_is_not_overwritten() {
    let vault = Vault::new();
    vault.put("a.md", "---\nflag: true\nrating: 4\n---\n");
    {
        let mut ws = vault.open();
        declare(&mut ws, "flag", "checkbox");
        declare(&mut ws, "rating", "text");
        let SettingValue::Text(raw) = ws.setting("properties.types").unwrap() else {
            panic!("text setting")
        };
        let types: PropertyTypes = serde_json::from_str(&raw).unwrap();
        assert_eq!(types.version, 1);
        assert_eq!(types.types["flag"], PropertyType::Checkbox);
        assert_eq!(types.types["rating"], PropertyType::Text);
    }
    let mut ws = vault.open();
    open_notes(&ws, "a.md");
    let fields = fields(&ws.render_view(&instance()).unwrap());
    assert!(fields.contains(&("flag".into(), "checkbox")), "{fields:?}");
    assert!(!fields.iter().any(|(key, _)| key == "rating"), "{fields:?}");
    for raw in ["{broken", "{\"version\":2,\"types\":{\"future\":\"text\"}}"] {
        ws.set_setting("properties.types", SettingValue::Text(raw.into()))
            .unwrap();
        assert!(ws
            .invoke_command(
                PROPERTY_TYPE_SET,
                serde_json::json!({"key":"new","type":"text"}),
                InvokeMode::Apply,
                Actor::User
            )
            .is_err());
        assert_eq!(
            ws.setting("properties.types").unwrap(),
            SettingValue::Text(raw.into())
        );
    }
}

#[test]
fn conventional_keys_are_editable_and_global_view_counts_and_opens() {
    let vault = Vault::new();
    vault.put(
        "a.md",
        "---\ntags: [rust, notes]\nalias: Primary\ncssclasses: [red]\n---\n",
    );
    vault.put(
        "b.md",
        "---\ntags: [rust]\naliases: [Secondary]\ncssclass: blue\n---\n",
    );
    let mut ws = vault.open();
    open_notes(&ws, "a.md");
    let fields = fields(&ws.render_view(&instance()).unwrap());
    for key in ["tags", "alias", "cssclasses"] {
        assert!(fields.contains(&(key.into(), "text")), "{fields:?}");
    }
    let global = serde_json::to_string(&ws.render_view(&global_instance()).unwrap()).unwrap();
    assert!(global.contains("tags"), "{global}");
    assert!(global.contains("rust · 2"), "{global}");
    assert!(
        global.contains("a.md") && global.contains("b.md"),
        "{global}"
    );
    ws.view_action(
        &global_instance(),
        UiAction::new("filter").with_fields(vec![FieldValue {
            field: "property_filter".into(),
            value: UiValue::Text("Secondary".into()),
        }]),
    )
    .unwrap();
    let filtered = serde_json::to_string(&ws.render_view(&global_instance()).unwrap()).unwrap();
    assert!(
        filtered.contains("aliases") && filtered.contains("b.md"),
        "{filtered}"
    );
    assert!(!filtered.contains("a.md"), "{filtered}");
    let opened = ws
        .view_action(
            &global_instance(),
            UiAction::new("open").with_payload(serde_json::json!({"doc":"b.md"})),
        )
        .unwrap();
    assert!(matches!(opened, fub_abi::ui::ViewUpdate::Navigate { doc_id } if doc_id == "b.md"));
}

#[test]
fn global_rename_previews_lexical_edits_and_one_undo_restores_all_sources() {
    let vault = Vault::new();
    vault.put(
        "a.md",
        "---\n'old key': {nested: [a, b]} # comment\nother: yes\n---\n\n# Keep\n",
    );
    vault.put("b.md", "---\n\"old key\": [one, two]\n---\n\nText\n");
    let mut ws = vault.open();
    let before_a = vault.read("a.md");
    let before_b = vault.read("b.md");
    let args = serde_json::json!({"old_key":"old key","new_key":"new key"});
    let plan = ws
        .invoke_command(
            PROPERTY_KEY_RENAME,
            args.clone(),
            InvokeMode::DryRun,
            Actor::User,
        )
        .unwrap();
    let CommandEffect::Plan(plan) = plan.effect else {
        panic!("expected dry-run plan")
    };
    assert_eq!(plan.docs.len(), 2);
    assert_eq!(plan.edits.len(), 2);
    assert_eq!(vault.read("a.md"), before_a);
    assert_eq!(vault.read("b.md"), before_b);
    let result = ws
        .invoke_command(
            PROPERTY_KEY_RENAME,
            args.clone(),
            InvokeMode::Apply,
            Actor::User,
        )
        .unwrap();
    assert!(result.partial.is_none());
    assert_eq!(result.undo.as_ref().unwrap().steps.len(), 2);
    assert_eq!(
        vault.read("a.md"),
        before_a.replace("'old key'", "'new key'")
    );
    assert_eq!(
        vault.read("b.md"),
        before_b.replace("\"old key\"", "\"new key\"")
    );
    let rerun = ws
        .invoke_command(PROPERTY_KEY_RENAME, args, InvokeMode::Apply, Actor::User)
        .unwrap();
    assert!(rerun.undo.is_none());
    for step in result.undo.unwrap().steps {
        let UndoStep::Edit(planned) = step else {
            panic!("inverse edit expected")
        };
        ws.apply_edit(&planned.doc, planned.edit).unwrap();
    }
    assert_eq!(vault.read("a.md"), before_a);
    assert_eq!(vault.read("b.md"), before_b);
}

#[test]
fn concurrent_cas_failure_reports_partial_undo_and_rerun_only_remaining() {
    let vault = Vault::new();
    vault.put("a.md", "---\nold: A\n---\n");
    vault.put("b.md", "---\nold: B\n---\n");
    let mut ws = vault.open();
    let root = vault.root.clone();
    let once = Arc::new(AtomicBool::new(true));
    let armed = once.clone();
    ws.set_before_write_hook(
        PROPERTIES_ID,
        Some(Arc::new(move |_, doc| {
            if doc.as_str() == "a.md" && armed.swap(false, Ordering::SeqCst) {
                // External concurrent writer after all rename CAS revisions were
                // captured, before b's edit reaches its disk CAS.
                std::fs::write(root.join("b.md"), "---\nold: B\nnewer: true\n---\n").unwrap();
            }
            Ok(())
        })),
    );
    let args = serde_json::json!({"old_key":"old","new_key":"new"});
    let outcome = ws
        .invoke_command(
            PROPERTY_KEY_RENAME,
            args.clone(),
            InvokeMode::Apply,
            Actor::User,
        )
        .unwrap();
    let partial = outcome.partial.expect("explicit partial outcome");
    assert_eq!(
        (partial.attempted, partial.done, partial.failures.len()),
        (2, 1, 1)
    );
    assert_eq!(partial.failures[0].subject, Some(DocId::new("b.md")));
    assert!(matches!(
        &partial.failures[0].error,
        fub_abi::PluginError::Conflict(_)
    ));
    assert_eq!(outcome.undo.as_ref().unwrap().steps.len(), 1);
    assert!(vault.read("a.md").contains("new: A"));
    assert!(vault.read("b.md").contains("old: B"));
    ws.set_before_write_hook(PROPERTIES_ID, None);
    ws.reindex().unwrap();
    let resumed = ws
        .invoke_command(PROPERTY_KEY_RENAME, args, InvokeMode::Apply, Actor::User)
        .unwrap();
    assert!(resumed.partial.is_none());
    assert_eq!(resumed.undo.as_ref().unwrap().steps.len(), 1);
    assert!(vault.read("a.md").contains("new: A"));
    assert!(vault.read("b.md").contains("new: B\nnewer: true"));
    for step in outcome.undo.unwrap().steps {
        let UndoStep::Edit(planned) = step else {
            panic!("inverse edit expected")
        };
        ws.apply_edit(&planned.doc, planned.edit).unwrap();
    }
    assert!(vault.read("a.md").contains("old: A"));
    assert!(vault.read("b.md").contains("new: B"));
}

#[test]
fn typed_rename_copies_conventional_type_before_edit_without_clobbering_future_schema() {
    let vault = Vault::new();
    vault.put("a.md", "---\ntags: [rust, notes]\n---\n");
    let mut ws = vault.open();
    let args = serde_json::json!({"old_key":"tags","new_key":"topics"});
    let before = ws.setting("properties.types").unwrap();
    ws.invoke_command(
        PROPERTY_KEY_RENAME,
        args.clone(),
        InvokeMode::DryRun,
        Actor::User,
    )
    .unwrap();
    assert_eq!(ws.setting("properties.types").unwrap(), before);
    ws.invoke_command(
        PROPERTY_KEY_RENAME,
        args.clone(),
        InvokeMode::Apply,
        Actor::User,
    )
    .unwrap();
    let SettingValue::Text(raw) = ws.setting("properties.types").unwrap() else {
        panic!("text setting")
    };
    let types: PropertyTypes = serde_json::from_str(&raw).unwrap();
    assert_eq!(types.resolve("topics"), Some(PropertyType::Tags));
    assert_eq!(types.resolve("tags"), Some(PropertyType::Tags));
    open_notes(&ws, "a.md");
    assert!(fields(&ws.render_view(&instance()).unwrap()).contains(&("topics".into(), "text")));
    ws.set_setting(
        "properties.types",
        SettingValue::Text("{\"version\":3,\"types\":{}}".into()),
    )
    .unwrap();
    let source = vault.read("a.md");
    assert!(ws
        .invoke_command(
            PROPERTY_KEY_RENAME,
            serde_json::json!({"old_key":"topics","new_key":"subjects"}),
            InvokeMode::Apply,
            Actor::User
        )
        .is_err());
    assert_eq!(vault.read("a.md"), source);
}

/// Senza i modelli di nota il pulsante della nota del giorno non porta da
/// nessuna parte e lo dice, invece di non fare niente.
#[test]
fn without_templates_the_daily_button_says_why() {
    let vault = Vault::new();
    vault.put("a.md", "---\ndate: 2024-03-05\n---\n");
    let mut ws = vault.open();
    open_notes(&ws, "a.md");
    let update = ws
        .view_action(
            &instance(),
            UiAction::new("daily").with_payload(serde_json::json!({ "value": "2024-03-05" })),
        )
        .unwrap();
    let fub_abi::ui::ViewUpdate::Replace { root } = update else {
        panic!("{update:?}");
    };
    let shown = serde_json::to_string(&root).unwrap();
    assert!(shown.contains("i modelli di nota sono spenti"), "{shown}");
    assert!(!vault.root.join("Daily").exists());
}

/// Dalla data di una nota (la `date` di una giornaliera, o qualunque altra) alle
/// altre note di quel giorno: qualsiasi chiave, anche con l'ora o dentro un
/// elenco; lo stesso pulsante chiude la lista, e una nota senza quel giorno
/// non la mostra.
#[test]
fn the_same_day_button_lists_the_other_notes_with_that_date() {
    let vault = Vault::new();
    vault.put("Diario.md", "---\ndate: 2024-03-05\n---\n");
    vault.put("Riunione.md", "---\ncreata: 2024-03-05T10:00+02:00\n---\n");
    vault.put("Viaggio.md", "---\ngiorni: [2024-03-05, 2024-04-01]\n---\n");
    vault.put("Dopo.md", "---\ndate: 2024-03-06\n---\n");
    vault.put("Nuda.md", "Niente frontmatter.\n");
    let mut ws = vault.open();
    open_notes(&ws, "Diario.md");
    let press = |ws: &mut Workspace| {
        let update = ws
            .view_action(
                &instance(),
                UiAction::new("same_day")
                    .with_payload(serde_json::json!({ "value": "2024-03-05" })),
            )
            .unwrap();
        let fub_abi::ui::ViewUpdate::Replace { root } = update else {
            panic!("{update:?}");
        };
        serde_json::to_string(&root).unwrap()
    };
    let shown = press(&mut ws);
    assert!(shown.contains("Altre note del 2024-03-05"), "{shown}");
    assert!(
        shown.contains("Riunione.md") && shown.contains("Viaggio.md"),
        "{shown}"
    );
    assert!(
        !shown.contains("Dopo.md") && !shown.contains("Nuda.md"),
        "{shown}"
    );
    assert!(
        !shown.contains("\"key\":\"Diario.md\""),
        "la nota stessa non c'è: {shown}"
    );
    let navigate = ws
        .view_action(
            &instance(),
            UiAction::new("open").with_payload(serde_json::json!({ "doc": "Riunione.md" })),
        )
        .unwrap();
    assert_eq!(
        navigate,
        fub_abi::ui::ViewUpdate::Navigate {
            doc_id: "Riunione.md".into()
        }
    );
    open_notes(&ws, "Dopo.md");
    let elsewhere = serde_json::to_string(&ws.render_view(&instance()).unwrap()).unwrap();
    assert!(!elsewhere.contains("Riunione.md"), "{elsewhere}");
    open_notes(&ws, "Diario.md");
    let closed = press(&mut ws);
    assert!(!closed.contains("Riunione.md"), "{closed}");
}

/// Un giorno che nessun'altra nota ha lo dice, invece di una lista vuota.
#[test]
fn the_same_day_list_says_when_no_other_note_has_the_day() {
    let vault = Vault::new();
    vault.put("Sola.md", "---\ndate: 2024-03-05\n---\n");
    let mut ws = vault.open();
    open_notes(&ws, "Sola.md");
    let update = ws
        .view_action(
            &instance(),
            UiAction::new("same_day").with_payload(serde_json::json!({ "value": "2024-03-05" })),
        )
        .unwrap();
    let shown = serde_json::to_string(&update).unwrap();
    assert!(
        shown.contains("Nessun'altra nota ha la data 2024-03-05."),
        "{shown}"
    );
}

/// Oltre la cinquantesima le note dello stesso giorno si contano, non si
/// elencano: il pannello resta leggibile.
#[test]
fn the_same_day_list_counts_what_it_does_not_show() {
    let vault = Vault::new();
    vault.put("Oggi.md", "---\ndate: 2024-03-05\n---\n");
    for n in 0..53 {
        vault.put(&format!("n{n:02}.md"), "---\ndate: 2024-03-05\n---\n");
    }
    let mut ws = vault.open();
    open_notes(&ws, "Oggi.md");
    let update = ws
        .view_action(
            &instance(),
            UiAction::new("same_day").with_payload(serde_json::json!({ "value": "2024-03-05" })),
        )
        .unwrap();
    let shown = serde_json::to_string(&update).unwrap();
    assert!(
        shown.contains("n49.md") && !shown.contains("n50.md"),
        "{shown}"
    );
    assert!(shown.contains("e altre 3"), "{shown}");
}

#[test]
fn deleting_a_key_from_the_vault_previews_applies_and_undoes() {
    let vault = Vault::new();
    vault.put(
        "a.md",
        "---\nstato: bozza # da rivedere\naltro: si\n---\n\n# Resta\n",
    );
    vault.put("b.md", "---\nstato: [uno, due]\n---\n\nTesto\n");
    vault.put("c.md", "---\naltro: no\n---\n");
    let mut ws = vault.open();
    let before_a = vault.read("a.md");
    let before_b = vault.read("b.md");
    let before_c = vault.read("c.md");
    let args = serde_json::json!({"key":"stato"});
    let plan = ws
        .invoke_command(
            PROPERTY_KEY_DELETE,
            args.clone(),
            InvokeMode::DryRun,
            Actor::User,
        )
        .unwrap();
    let CommandEffect::Plan(plan) = plan.effect else {
        panic!("expected dry-run plan")
    };
    assert_eq!(plan.edits.len(), 2);
    assert_eq!(vault.read("a.md"), before_a);
    let result = ws
        .invoke_command(
            PROPERTY_KEY_DELETE,
            args.clone(),
            InvokeMode::Apply,
            Actor::User,
        )
        .unwrap();
    assert!(result.partial.is_none());
    let a = vault.read("a.md");
    assert!(!a.contains("stato"), "{a}");
    assert!(a.contains("altro: si") && a.contains("# Resta"), "{a}");
    assert!(!vault.read("b.md").contains("stato"));
    assert!(vault.read("b.md").contains("Testo"));
    assert_eq!(vault.read("c.md"), before_c);
    let rerun = ws
        .invoke_command(PROPERTY_KEY_DELETE, args, InvokeMode::Apply, Actor::User)
        .unwrap();
    assert!(rerun.undo.is_none());
    for step in result.undo.unwrap().steps {
        let UndoStep::Edit(planned) = step else {
            panic!("inverse edit expected")
        };
        ws.apply_edit(&planned.doc, planned.edit).unwrap();
    }
    assert_eq!(vault.read("a.md"), before_a);
    assert_eq!(vault.read("b.md"), before_b);
}

#[test]
fn old_keys_become_plural_in_one_edit_per_note_and_both_forms_are_left_alone() {
    let vault = Vault::new();
    vault.put(
        "a.md",
        "---\ntag: [uno]\nalias: Prima\n\"cssclass\": wide\n---\n\nTesto\n",
    );
    vault.put("b.md", "---\ntag: due\ntags: [tre]\n---\n");
    vault.put("c.md", "---\ntags: [quattro]\n---\n");
    let mut ws = vault.open();
    let before_a = vault.read("a.md");
    let before_b = vault.read("b.md");
    let before_c = vault.read("c.md");
    let args = serde_json::json!({});
    let plan = ws
        .invoke_command(
            PROPERTY_KEYS_MIGRATE,
            args.clone(),
            InvokeMode::DryRun,
            Actor::User,
        )
        .unwrap();
    let CommandEffect::Plan(plan) = plan.effect else {
        panic!("expected dry-run plan")
    };
    assert_eq!(plan.edits.len(), 1);
    assert_eq!(plan.edits[0].edit.edits.len(), 3);
    assert_eq!(vault.read("a.md"), before_a);
    let result = ws
        .invoke_command(
            PROPERTY_KEYS_MIGRATE,
            args.clone(),
            InvokeMode::Apply,
            Actor::User,
        )
        .unwrap();
    assert_eq!(
        vault.read("a.md"),
        "---\ntags: [uno]\naliases: Prima\n\"cssclasses\": wide\n---\n\nTesto\n"
    );
    assert_eq!(vault.read("b.md"), before_b);
    assert_eq!(vault.read("c.md"), before_c);
    let partial = result.partial.as_ref().expect("b.md non si converte");
    assert_eq!(partial.failures.len(), 1, "{partial:?}");
    let rerun = ws
        .invoke_command(PROPERTY_KEYS_MIGRATE, args, InvokeMode::Apply, Actor::User)
        .unwrap();
    assert!(rerun.undo.is_none());
    for step in result.undo.unwrap().steps {
        let UndoStep::Edit(planned) = step else {
            panic!("inverse edit expected")
        };
        ws.apply_edit(&planned.doc, planned.edit).unwrap();
    }
    assert_eq!(vault.read("a.md"), before_a);
}

#[test]
fn deleting_an_empty_key_is_refused() {
    let vault = Vault::new();
    let mut ws = vault.open();
    assert!(ws
        .invoke_command(
            PROPERTY_KEY_DELETE,
            serde_json::json!({"key":"  "}),
            InvokeMode::Apply,
            Actor::User,
        )
        .is_err());
}

#[test]
fn an_alias_joins_the_list_and_a_string_becomes_a_list() {
    let vault = Vault::new();
    vault.put("a.md", "---\ntitolo: Uno\n---\n\nTesto\n");
    vault.put("b.md", "---\naliases: Primo\n---\n");
    vault.put("c.md", "---\nalias: [Vecchio]\n---\n");
    let mut ws = vault.open();
    let mut add = |doc: &str, alias: &str| {
        ws.invoke_command(
            NOTES_ALIAS_ADD,
            serde_json::json!({"doc": doc, "alias": alias}),
            InvokeMode::Apply,
            Actor::User,
        )
        .unwrap()
    };
    let first = add("a.md", "Uno bis");
    assert!(first.undo.is_some());
    add("a.md", "Altro");
    let a = vault.read("a.md");
    assert!(a.contains("titolo: Uno") && a.contains("Testo"), "{a}");
    assert!(a.contains("Uno bis") && a.contains("Altro"), "{a}");
    let again = add("a.md", "Altro");
    assert!(again.undo.is_none(), "un alias già presente non riscrive");
    add("b.md", "Secondo");
    let b = vault.read("b.md");
    assert!(b.contains("Primo") && b.contains("Secondo"), "{b}");
    add("c.md", "Nuovo");
    let c = vault.read("c.md");
    assert!(c.contains("alias:") && !c.contains("aliases"), "{c}");
    assert!(c.contains("Vecchio") && c.contains("Nuovo"), "{c}");
}

#[test]
fn clearing_takes_the_whole_block_and_leaves_the_body() {
    let vault = Vault::new();
    vault.put(
        "a.md",
        "---\r\ntitolo: Uno # nota\r\ntags: [a]\r\n---\r\n\r\n# Corpo\r\n",
    );
    vault.put("b.md", "# Senza\n");
    let mut ws = vault.open();
    let before = vault.read("a.md");
    let mut clear = |doc: &str, mode: InvokeMode| {
        ws.invoke_command(
            NOTES_PROPERTIES_CLEAR,
            serde_json::json!({"doc": doc}),
            mode,
            Actor::User,
        )
        .unwrap()
    };
    let plan = clear("a.md", InvokeMode::DryRun);
    assert!(matches!(plan.effect, CommandEffect::Plan(_)), "{plan:?}");
    assert_eq!(vault.read("a.md"), before);
    let done = clear("a.md", InvokeMode::Apply);
    assert_eq!(vault.read("a.md"), "\r\n# Corpo\r\n");
    let none = clear("b.md", InvokeMode::Apply);
    assert!(none.undo.is_none());
    assert_eq!(vault.read("b.md"), "# Senza\n");
    for step in done.undo.unwrap().steps {
        let UndoStep::Edit(planned) = step else {
            panic!("inverse edit expected")
        };
        ws.apply_edit(&planned.doc, planned.edit).unwrap();
    }
    assert_eq!(vault.read("a.md"), before);
}

fn registry(ws: &Workspace) -> String {
    let SettingValue::Text(raw) = ws.setting("properties.types").unwrap() else {
        panic!("text setting")
    };
    raw
}

fn option(ws: &mut Workspace, args: serde_json::Value) -> fub_abi::command::CommandOutcome {
    ws.invoke_command(PROPERTY_OPTION_SET, args, InvokeMode::Apply, Actor::User)
        .expect("option set")
}

fn undo_by_command(ws: &mut Workspace, outcome: &fub_abi::command::CommandOutcome) {
    let undo = outcome.undo.as_ref().expect("undoable");
    let UndoStep::Command { command, args } = &undo.steps[0] else {
        panic!("atteso Command, trovato {:?}", undo.steps);
    };
    ws.invoke_command(command, args.clone(), InvokeMode::Apply, Actor::User)
        .expect("undo");
}

/// Aggiungere, rinominare, colorare e raggruppare un'opzione passa dal
/// registro; ogni passo si annulla e torna byte per byte al testo di prima.
#[test]
fn options_are_added_renamed_colored_and_undone_byte_for_byte() {
    let vault = Vault::new();
    let mut ws = vault.open();
    declare(&mut ws, "stage", "status");
    let declared = registry(&ws);
    assert_eq!(declared, r#"{"version":1,"types":{"stage":"status"}}"#);

    let dry = ws
        .invoke_command(
            PROPERTY_OPTION_SET,
            serde_json::json!({"key": "stage", "option": "Da fare"}),
            InvokeMode::DryRun,
            Actor::User,
        )
        .unwrap();
    assert!(matches!(dry.effect, CommandEffect::Plan(_)), "{dry:?}");
    assert_eq!(registry(&ws), declared, "il dry-run non scrive");

    let added = option(
        &mut ws,
        serde_json::json!({"key": "stage", "option": "Da fare", "color": "gray", "group": "todo"}),
    );
    let with_one = registry(&ws);
    assert_eq!(
        with_one,
        concat!(
            r#"{"version":1,"types":{"stage":"status"},"#,
            r#""options":{"stage":[{"name":"Da fare","color":"gray","group":"todo"}]}}"#
        )
    );
    let renamed = option(
        &mut ws,
        serde_json::json!({
            "key": "stage", "option": "Da fare", "name": "Da iniziare", "color": "blue",
            "expected": with_one
        }),
    );
    let types: PropertyTypes = serde_json::from_str(&registry(&ws)).unwrap();
    let only = &types.options("stage")[0];
    assert_eq!(only.name, "Da iniziare");
    assert_eq!(only.color(), fub_abi::model::PropertyColor::Blue);
    assert_eq!(only.group(), fub_abi::model::StatusGroup::Todo);

    undo_by_command(&mut ws, &renamed);
    assert_eq!(registry(&ws), with_one);
    undo_by_command(&mut ws, &added);
    assert_eq!(registry(&ws), declared);

    // Lo stesso gesto due volte: la seconda non scrive e non si annulla.
    let fatto = serde_json::json!({"key": "stage", "option": "Fatto", "group": "done"});
    option(&mut ws, fatto.clone());
    let after = registry(&ws);
    let same = option(&mut ws, fatto);
    assert!(same.undo.is_none());
    assert_eq!(registry(&ws), after);
}

/// L'annullo non sovrascrive un registro cambiato nel frattempo; un
/// `expected` vecchio non scrive.
#[test]
fn a_registry_changed_meanwhile_is_neither_overwritten_nor_undone() {
    use fub_abi::error::PluginError;
    let vault = Vault::new();
    let mut ws = vault.open();
    declare(&mut ws, "tint", "select");
    let before = registry(&ws);
    let added = option(
        &mut ws,
        serde_json::json!({"key": "tint", "option": "Rosso", "color": "red"}),
    );
    declare(&mut ws, "rating", "number");
    let changed = registry(&ws);
    let undo = added.undo.as_ref().unwrap();
    let UndoStep::Command { command, args } = &undo.steps[0] else {
        panic!("{:?}", undo.steps);
    };
    assert_eq!(command, PROPERTY_TYPES_RESTORE);
    let refused = ws.invoke_command(command, args.clone(), InvokeMode::Apply, Actor::User);
    assert!(
        matches!(refused, Err(PluginError::Conflict(_))),
        "{refused:?}"
    );
    assert_eq!(registry(&ws), changed);
    let stale = ws.invoke_command(
        PROPERTY_OPTION_SET,
        serde_json::json!({"key": "tint", "option": "Blu", "expected": before}),
        InvokeMode::Apply,
        Actor::User,
    );
    assert!(matches!(stale, Err(PluginError::Conflict(_))), "{stale:?}");
    assert_eq!(registry(&ws), changed);
    // Un testo illeggibile non entra nel registro dal ripristino.
    let unreadable = ws.invoke_command(
        PROPERTY_TYPES_RESTORE,
        serde_json::json!({"value": "{broken", "expected": changed}),
        InvokeMode::Apply,
        Actor::User,
    );
    assert!(
        matches!(unreadable, Err(PluginError::BadArgs(_))),
        "{unreadable:?}"
    );
    assert_eq!(registry(&ws), changed);
}

/// Un registro di una versione futura o illeggibile non si riscrive, neanche
/// per un'opzione.
#[test]
fn options_never_rewrite_a_future_or_unreadable_registry() {
    let vault = Vault::new();
    let mut ws = vault.open();
    for raw in [
        "{broken",
        r#"{"version":2,"types":{"tint":"select"}}"#,
        r#"{"version":1,"types":{"tint":"select"},"options":{"tint":[{"name":"a","icon":"x"}]}}"#,
    ] {
        ws.set_setting("properties.types", SettingValue::Text(raw.into()))
            .unwrap();
        let refused = ws.invoke_command(
            PROPERTY_OPTION_SET,
            serde_json::json!({"key": "tint", "option": "Rosso"}),
            InvokeMode::Apply,
            Actor::User,
        );
        assert!(
            matches!(refused, Err(fub_abi::error::PluginError::BadArgs(_))),
            "{raw}: {refused:?}"
        );
        assert_eq!(registry(&ws), raw);
    }
}

/// Le opzioni restano quando il registro si riscrive per un'altra proprietà,
/// e seguono il tipo quando la chiave si rinomina.
#[test]
fn options_survive_other_rewrites_and_follow_a_renamed_key() {
    let vault = Vault::new();
    vault.put("a.md", "---\ntint: Rosso\n---\n");
    let mut ws = vault.open();
    declare(&mut ws, "tint", "select");
    option(
        &mut ws,
        serde_json::json!({"key": "tint", "option": "Rosso", "color": "red"}),
    );
    declare(&mut ws, "rating", "number");
    let types: PropertyTypes = serde_json::from_str(&registry(&ws)).unwrap();
    assert_eq!(types.types["rating"], PropertyType::Number);
    assert_eq!(types.options("tint")[0].name, "Rosso");
    assert_eq!(types.options("tint")[0].color.as_deref(), Some("red"));

    ws.invoke_command(
        PROPERTY_KEY_RENAME,
        serde_json::json!({"old_key": "tint", "new_key": "hue"}),
        InvokeMode::Apply,
        Actor::User,
    )
    .unwrap();
    let types: PropertyTypes = serde_json::from_str(&registry(&ws)).unwrap();
    assert_eq!(types.resolve("hue"), Some(PropertyType::Select));
    assert_eq!(types.options("hue"), types.options("tint"));
}

#[test]
fn option_arguments_are_checked_with_typed_errors() {
    use fub_abi::error::PluginError;
    let vault = Vault::new();
    let mut ws = vault.open();
    declare(&mut ws, "tint", "select");
    declare(&mut ws, "plain", "text");
    option(
        &mut ws,
        serde_json::json!({"key": "tint", "option": "Rosso"}),
    );
    option(&mut ws, serde_json::json!({"key": "tint", "option": "Blu"}));
    let before = registry(&ws);
    let cases = [
        (serde_json::json!({"key": "plain", "option": "x"}), "bad"),
        (serde_json::json!({"key": "missing", "option": "x"}), "bad"),
        (serde_json::json!({"key": "tint", "option": "  "}), "bad"),
        (
            serde_json::json!({"key": "tint", "option": "Rosso", "name": " "}),
            "bad",
        ),
        (
            serde_json::json!({"key": "tint", "option": "Rosso", "color": "teal"}),
            "bad",
        ),
        (
            serde_json::json!({"key": "tint", "option": "Rosso", "group": "done"}),
            "bad",
        ),
        // Due opzioni con lo stesso nome non nascono da un comando.
        (
            serde_json::json!({"key": "tint", "option": "Blu", "name": "Rosso"}),
            "conflict",
        ),
        (
            serde_json::json!({"key": "tint", "option": "Verde", "name": "Giallo"}),
            "missing",
        ),
    ];
    for (args, expected) in cases {
        let result = ws.invoke_command(
            PROPERTY_OPTION_SET,
            args.clone(),
            InvokeMode::Apply,
            Actor::User,
        );
        let ok = match expected {
            "bad" => matches!(result, Err(PluginError::BadArgs(_))),
            "conflict" => matches!(result, Err(PluginError::Conflict(_))),
            _ => matches!(result, Err(PluginError::NotFound(_))),
        };
        assert!(ok, "{args}: {result:?}");
    }
    assert_eq!(registry(&ws), before);
    // Un'opzione che c'è già si aggiorna, non si duplica.
    option(
        &mut ws,
        serde_json::json!({"key": "tint", "option": "Rosso", "color": "pink"}),
    );
    let types: PropertyTypes = serde_json::from_str(&registry(&ws)).unwrap();
    assert_eq!(types.options("tint").len(), 2);
    assert_eq!(types.options("tint")[0].color.as_deref(), Some("pink"));
}

/// Nel pannello una Selezione dentro le opzioni è una tendina; fuori dalle
/// opzioni resta un campo di testo. Un numero scritto in una Selezione si
/// salva come testo.
#[test]
fn the_panel_offers_the_options_and_keeps_outside_values_as_text() {
    let vault = Vault::new();
    vault.put(
        "a.md",
        "---\ntint: Rosso\nother: Verde\nlink: https://fub.example\n---\n",
    );
    let mut ws = vault.open();
    declare(&mut ws, "tint", "select");
    declare(&mut ws, "other", "select");
    declare(&mut ws, "link", "url");
    option(
        &mut ws,
        serde_json::json!({"key": "tint", "option": "Rosso"}),
    );
    option(
        &mut ws,
        serde_json::json!({"key": "other", "option": "Blu"}),
    );
    open_notes(&ws, "a.md");
    let fields = fields(&ws.render_view(&instance()).unwrap());
    assert!(fields.contains(&("tint".into(), "select")), "{fields:?}");
    assert!(fields.contains(&("other".into(), "text")), "{fields:?}");
    assert!(fields.contains(&("link".into(), "text")), "{fields:?}");
    ws.invoke_command(
        NOTES_PROPERTY_SET,
        serde_json::json!({"doc": "a.md", "key": "tint", "value": "3"}),
        InvokeMode::Apply,
        Actor::User,
    )
    .unwrap();
    let text = vault.read("a.md");
    assert!(
        text.contains("tint: '3'") || text.contains("tint: \"3\""),
        "{text}"
    );
}

fn target(ws: &mut Workspace, args: serde_json::Value) -> fub_abi::command::CommandOutcome {
    ws.invoke_command(PROPERTY_TARGET_SET, args, InvokeMode::Apply, Actor::User)
        .expect("target set")
}

/// Il bersaglio di una Relazione si dice, si cambia e si toglie dal registro;
/// ogni passo si annulla byte per byte, un registro senza bersagli resta
/// quello di prima e le note non cambiano.
#[test]
fn a_relation_target_is_set_cleared_and_undone_byte_for_byte() {
    use fub_abi::model::RelationTarget;
    let vault = Vault::new();
    let note = "---\nlibri: [\"[[Fuori/Altro]]\"]\n---\n";
    vault.put("a.md", note);
    let mut ws = vault.open();
    declare(&mut ws, "libri", "relation");
    let declared = registry(&ws);
    assert_eq!(declared, r#"{"version":1,"types":{"libri":"relation"}}"#);

    let dry = ws
        .invoke_command(
            PROPERTY_TARGET_SET,
            serde_json::json!({"key": "libri", "target": "Libri"}),
            InvokeMode::DryRun,
            Actor::User,
        )
        .unwrap();
    assert!(matches!(dry.effect, CommandEffect::Plan(_)), "{dry:?}");
    assert_eq!(registry(&ws), declared, "il dry-run non scrive");

    let folder = target(
        &mut ws,
        serde_json::json!({"key": "libri", "target": "/Libri/", "expected": declared}),
    );
    let with_folder = registry(&ws);
    assert_eq!(
        with_folder,
        r#"{"version":1,"types":{"libri":"relation"},"targets":{"libri":"Libri"}}"#
    );
    let kind = target(
        &mut ws,
        serde_json::json!({"key": "libri", "target": "[[Tipi/Libro]]"}),
    );
    let types: PropertyTypes = serde_json::from_str(&registry(&ws)).unwrap();
    assert_eq!(
        types.target("libri"),
        Some(RelationTarget::Type("Tipi/Libro".into()))
    );
    // Lo stesso bersaglio due volte non scrive e non si annulla.
    let same = target(
        &mut ws,
        serde_json::json!({"key": "libri", "target": "[[Tipi/Libro]]"}),
    );
    assert!(same.undo.is_none());
    let cleared = target(&mut ws, serde_json::json!({"key": "libri"}));
    assert_eq!(
        registry(&ws),
        declared,
        "senza bersaglio, il registro di prima"
    );

    undo_by_command(&mut ws, &cleared);
    undo_by_command(&mut ws, &kind);
    assert_eq!(registry(&ws), with_folder);
    undo_by_command(&mut ws, &folder);
    assert_eq!(registry(&ws), declared);
    // Un link fuori dal bersaglio resta com'era: il bersaglio non tocca le note.
    assert_eq!(vault.read("a.md"), note);
}

/// Gli argomenti sbagliati hanno un errore col suo tipo e non scrivono; un
/// registro futuro non si riscrive; il bersaglio segue una chiave rinominata.
#[test]
fn relation_target_arguments_are_checked_and_the_target_follows_a_rename() {
    use fub_abi::error::PluginError;
    let vault = Vault::new();
    vault.put("a.md", "---\nlibri: [\"[[Dune]]\"]\n---\n");
    let mut ws = vault.open();
    declare(&mut ws, "libri", "relation");
    declare(&mut ws, "nota", "text");
    let before = registry(&ws);
    for (args, expected) in [
        (serde_json::json!({"key": "nota", "target": "Libri"}), "bad"),
        (
            serde_json::json!({"key": "manca", "target": "Libri"}),
            "bad",
        ),
        (
            serde_json::json!({"key": "libri", "target": "../fuori"}),
            "bad",
        ),
        (serde_json::json!({"key": "libri", "target": "[[]]"}), "bad"),
        (
            serde_json::json!({"key": "libri", "target": "Libri", "expected": "{}"}),
            "conflict",
        ),
    ] {
        let result = ws.invoke_command(
            PROPERTY_TARGET_SET,
            args.clone(),
            InvokeMode::Apply,
            Actor::User,
        );
        match expected {
            "bad" => assert!(
                matches!(result, Err(PluginError::BadArgs(_))),
                "{args}: {result:?}"
            ),
            _ => assert!(
                matches!(result, Err(PluginError::Conflict(_))),
                "{args}: {result:?}"
            ),
        }
        assert_eq!(registry(&ws), before, "{args}");
    }

    target(
        &mut ws,
        serde_json::json!({"key": "libri", "target": "Libri"}),
    );
    ws.invoke_command(
        PROPERTY_KEY_RENAME,
        serde_json::json!({"old_key": "libri", "new_key": "letture"}),
        InvokeMode::Apply,
        Actor::User,
    )
    .unwrap();
    let types: PropertyTypes = serde_json::from_str(&registry(&ws)).unwrap();
    assert_eq!(types.resolve("letture"), Some(PropertyType::Relation));
    assert_eq!(types.target("letture"), types.target("libri"));
    assert!(types.target("letture").is_some());

    for raw in [
        r#"{"version":2,"types":{"libri":"relation"}}"#,
        r#"{"version":1,"types":{"libri":"relation"},"targets":{"libri":{"folder":"x"}}}"#,
    ] {
        ws.set_setting("properties.types", SettingValue::Text(raw.into()))
            .unwrap();
        let refused = ws.invoke_command(
            PROPERTY_TARGET_SET,
            serde_json::json!({"key": "libri", "target": "Libri"}),
            InvokeMode::Apply,
            Actor::User,
        );
        assert!(
            matches!(refused, Err(PluginError::BadArgs(_))),
            "{raw}: {refused:?}"
        );
        assert_eq!(registry(&ws), raw);
    }
}

/// «Add» senza chiave (IMP-108): la riga dice cosa manca in parole, e non
/// porta davanti il nome della variante dell'errore («invalid arguments»).
#[test]
fn add_without_a_key_says_what_is_missing_in_words() {
    let vault = Vault::new();
    vault.put("a.md", "---\ntitle: Ciao\n---\ncorpo\n");
    let mut ws = vault.open();
    open_notes(&ws, "a.md");
    let update = ws
        .view_action(
            &instance(),
            UiAction::new("add")
                .with_payload(serde_json::json!({"doc": "a.md"}))
                .with_fields(vec![
                    FieldValue {
                        field: "new_key".into(),
                        value: UiValue::Text(String::new()),
                    },
                    FieldValue {
                        field: "new_value".into(),
                        value: UiValue::Text("x".into()),
                    },
                ]),
        )
        .expect("view_action");
    let fub_abi::ui::ViewUpdate::Replace { root } = update else {
        panic!("{update:?}");
    };
    let shown = serde_json::to_string(&root).unwrap();
    assert!(
        shown.contains("Non ho aggiornato le proprietà: Manca il nome della proprietà."),
        "{shown}"
    );
    assert!(!shown.contains("invalid arguments"), "{shown}");
    assert_eq!(vault.read("a.md"), "---\ntitle: Ciao\n---\ncorpo\n");
}

/// La shell nomina una nota che sul disco non c'è più: la linguetta
/// ripristinata di un file tolto ad app chiusa, o tolto da un altro programma
/// prima che il kernel lo sappia. Il pannello mostra lo stato vuoto invece di
/// fallire con `NotFound`, che la shell diceva come «il pannello «Proprietà»
/// non si è ridisegnato: non esiste più» (IMP-1800).
#[test]
fn a_note_gone_from_disk_is_the_empty_state_not_an_error() {
    let vault = Vault::new();
    vault.put("a.md", MISTA);
    let ws = vault.open();
    open_notes(&ws, "a.md");
    std::fs::remove_file(vault.root.join("a.md")).unwrap();
    let tree = ws
        .render_view(&instance())
        .expect("una nota sparita non è un pannello rotto");
    assert!(and_empty_state(&tree));
    let status = ws
        .render_view(&ViewInstance::only(PROPERTIES_STATUS_VIEW))
        .expect("nemmeno nella barra di stato");
    assert!(status.children().is_empty());
}
