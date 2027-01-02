#![cfg(feature = "template")]
//! Template e note giornaliere end-to-end attraverso il kernel vero.

use camino::Utf8PathBuf;
use fub_abi::command::{CommandEffect, InvokeMode};
use fub_abi::event::Actor;
use fub_abi::model::{DocId, Span};
use fub_abi::options::source;
#[cfg(all(feature = "properties", feature = "commands"))]
use fub_abi::session::{SelectionSet, ViewContext};
use fub_abi::traits::{PluginManifest, ViewInstance};
use fub_abi::ui::{UiAction, UiKind, UiNode};
use fub_abi::OptionMap;
#[cfg(all(feature = "properties", feature = "commands"))]
use fub_features::{
    CoreCommands, PropertiesCommands, PropertiesView, COMMANDS_ID, NOTES_INSERT_TEMPLATE,
    PROPERTIES_ID, PROPERTIES_VIEW, VAULT_UNDO,
};
use fub_features::{
    TemplateCommands, TemplateView, NOTES_DAILY, NOTES_EXTRACT, NOTES_FROM_TEMPLATE, TEMPLATE_ID,
    TEMPLATE_VIEW,
};
use fub_format_markdown::MarkdownProvider;
#[cfg(all(feature = "properties", feature = "commands"))]
use fub_kernel::MAIN_PANE;
use fub_kernel::{FormatRegistry, Workspace};
use fub_testkit::SampleText;

pub(crate) struct Vault {
    _dir: tempfile::TempDir,
    pub(crate) root: Utf8PathBuf,
}

impl Vault {
    pub(crate) fn new() -> Self {
        let dir = tempfile::tempdir().expect("tempdir");
        let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("utf8");
        Vault { _dir: dir, root }
    }

    pub(crate) fn put(&self, rel: &str, body: &str) {
        let path = self.root.join(rel);
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).unwrap();
        }
        std::fs::write(path, body).unwrap();
    }

    pub(crate) fn open(&self) -> Workspace {
        let mut registry = FormatRegistry::new();
        registry
            .register(MarkdownProvider::boxed())
            .expect("nessun conflitto di estensioni");
        // Una prosa che non legge il frontmatter: per lei `---` è testo.
        registry
            .register(
                SampleText::by_extension("txt")
                    .with_syntax(OptionMap::new().with(source::PROSE, true))
                    .boxed(),
            )
            .expect("nessun conflitto di estensioni");
        let mut ws = Workspace::new(&self.root, registry).expect("l'apertura del vault riesce");
        let mut manifest = PluginManifest::core(TEMPLATE_ID, TEMPLATE_ID)
            .speaking("it", fub_features::template::catalog());
        manifest.settings = TemplateCommands::settings();
        ws.register_plugin(manifest, fub_kernel::Trust::Core)
            .expect("dichiarato");
        ws.register_view_provider(TEMPLATE_ID, Box::new(TemplateView))
            .expect("view");
        ws.register_command_provider(TEMPLATE_ID, Box::new(TemplateCommands))
            .expect("comandi");
        ws.reindex().expect("reindex");
        ws
    }

    #[cfg(all(feature = "properties", feature = "commands"))]
    pub(crate) fn open_with_properties(&self) -> Workspace {
        let mut ws = self.open();
        ws.register_plugin(
            PluginManifest::core(COMMANDS_ID, COMMANDS_ID)
                .speaking("it", fub_features::commands::catalog()),
            fub_kernel::Trust::Core,
        )
        .expect("core commands");
        ws.register_command_provider(COMMANDS_ID, Box::new(CoreCommands))
            .expect("core commands provider");
        ws.register_plugin(
            PluginManifest::core(PROPERTIES_ID, PROPERTIES_ID)
                .speaking("it", fub_features::properties::catalog()),
            fub_kernel::Trust::Core,
        )
        .expect("properties");
        ws.register_command_provider(PROPERTIES_ID, Box::new(PropertiesCommands))
            .expect("properties provider");
        ws.register_view_provider(PROPERTIES_ID, Box::new(PropertiesView))
            .expect("properties view");
        ws.reindex().expect("reindex");
        ws
    }
}

fn entries(tree: &UiNode) -> Vec<String> {
    fn walk(node: &UiNode, out: &mut Vec<String>) {
        match &node.kind {
            UiKind::ListItem { title, .. } => out.push(title.to_string()),
            UiKind::Stack { children, .. } => children.iter().for_each(|c| walk(c, out)),
            UiKind::List { items } => items.iter().for_each(|c| walk(c, out)),
            _ => {}
        }
    }
    let mut out = Vec::new();
    walk(tree, &mut out);
    out
}

#[test]
fn unique_collisions_random_names_and_datetime_insert_round_trip() {
    use fub_features::{NOTES_INSERT_DATETIME, NOTES_RANDOM, NOTES_UNIQUE};
    let vault = Vault::new();
    vault.put("Nota.md", "occupata\n");
    vault.put("Templates/Card.md", "# {{title}}\n");
    let mut ws = vault.open();
    // Di default il nome porta il prefisso temporale dell'host.
    let stamped = ws
        .invoke_command(
            NOTES_UNIQUE,
            serde_json::json!({"name": "Idea"}),
            InvokeMode::Apply,
            Actor::User,
        )
        .expect("nota col prefisso");
    let CommandEffect::Navigate { doc } = stamped.effect else {
        panic!("unique naviga alla nota creata")
    };
    let (prefix, rest) = doc.as_str().split_once(' ').expect("prefisso e nome");
    assert!(
        prefix.len() == 12 && prefix.bytes().all(|b| b.is_ascii_digit()),
        "{doc}"
    );
    assert_eq!(rest, "Idea.md");
    // Senza prefisso, le collisioni si risolvono come sempre.
    ws.set_setting(
        fub_features::template::UNIQUE_PREFIX_KEY,
        fub_abi::settings::SettingValue::Text(String::new()),
    )
    .expect("prefisso spento");
    let second = ws
        .invoke_command(
            NOTES_UNIQUE,
            serde_json::json!({"name": "Nota"}),
            InvokeMode::Apply,
            Actor::User,
        )
        .expect("collisione risolta");
    let CommandEffect::Navigate { doc } = second.effect else {
        panic!("unique naviga alla nota creata")
    };
    assert_eq!(doc.as_str(), "Nota 1.md");
    let random = ws
        .invoke_command(
            NOTES_UNIQUE,
            serde_json::json!({"name": "Qualsiasi", "random": true}),
            InvokeMode::Apply,
            Actor::User,
        )
        .expect("nome casuale");
    let CommandEffect::Navigate { doc } = random.effect else {
        panic!("unique casuale naviga alla nota creata")
    };
    assert!(doc.as_str().starts_with("Nota-") && doc.as_str().ends_with(".md"));
    let pick = ws
        .invoke_command(
            NOTES_RANDOM,
            serde_json::Value::Null,
            InvokeMode::Apply,
            Actor::User,
        )
        .expect("nota casuale");
    let CommandEffect::Navigate { doc } = pick.effect else {
        panic!("random naviga a una nota esistente")
    };
    assert!(ws.documents().contains(&doc));
    vault.put("note.md", "base\n");
    let mut ws = vault.open();
    ws.invoke_command(
        NOTES_INSERT_DATETIME,
        serde_json::json!({"doc": "note.md", "at": [5], "format": "date"}),
        InvokeMode::Apply,
        Actor::User,
    )
    .expect("inserimento data");
    let text = ws.read_source(&DocId::new("note.md")).expect("rilettura");
    assert!(
        text.starts_with("base\n20")
            && !text.ends_with("\n\n")
            && text[5..15].chars().filter(|c| *c == '-').count() == 2,
        "{text:?}"
    );
}
#[test]
fn from_template_replaces_and_creates() {
    let vault = Vault::new();
    vault.put("Templates/Meeting.md", "# {{title}}\n\nData: {{date}}\n");
    let mut ws = vault.open();
    let outcome = ws
        .invoke_command(
            NOTES_FROM_TEMPLATE,
            serde_json::json!({"template": "Templates/Meeting.md", "name": "Standup"}),
            InvokeMode::Apply,
            Actor::User,
        )
        .expect("from_template");
    let CommandEffect::Navigate { doc } = outcome.effect else {
        panic!("atteso Navigate, {:?}", outcome.effect);
    };
    assert_eq!(doc, DocId::new("Standup.md"));
    let body = ws.read_source(&doc).unwrap();
    assert!(body.starts_with("# Standup\n"), "{body}");
    assert!(body.contains("Data: 20"), "{body}");
}

#[test]
fn daily_creates_and_the_second_time_opens() {
    let vault = Vault::new();
    vault.put("Templates/Daily.md", "diario {{date}}\n");
    let mut ws = vault.open();
    let first = ws
        .invoke_command(
            NOTES_DAILY,
            serde_json::json!({}),
            InvokeMode::Apply,
            Actor::User,
        )
        .expect("daily");
    let CommandEffect::Navigate { doc } = first.effect else {
        panic!("{:?}", first.effect);
    };
    assert!(doc.as_str().starts_with("Daily/"), "{}", doc.as_str());
    assert!(doc.as_str().ends_with(".md"));
    let body = ws.read_source(&doc).unwrap();
    assert!(body.starts_with("diario 20"), "{body}");

    let second = ws
        .invoke_command(
            NOTES_DAILY,
            serde_json::json!({}),
            InvokeMode::Apply,
            Actor::User,
        )
        .expect("daily di nuovo");
    let CommandEffect::Navigate { doc: of_new } = second.effect else {
        panic!("{:?}", second.effect);
    };
    assert_eq!(doc, of_new);
    assert_eq!(ws.read_source(&doc).unwrap(), body);
}

/// La cartella di serie delle giornaliere segue la lingua in un vault nuovo, e
/// non sposta mai il diario di un vault che le ha già in `Daily` (UX-1806).
#[test]
fn the_default_daily_folder_follows_the_language_but_keeps_an_existing_diary() {
    let italian = || {
        let system = std::sync::Arc::new(fub_kernel::SystemLocale::default());
        system.publish(fub_abi::locale::Locale {
            language: "it-IT".into(),
            ..fub_abi::locale::Locale::default()
        });
        system
    };
    let daily = |ws: &mut Workspace| {
        let outcome = ws
            .invoke_command(
                NOTES_DAILY,
                serde_json::json!({ "date": "2026-11-04" }),
                InvokeMode::Apply,
                Actor::User,
            )
            .expect("daily");
        let CommandEffect::Navigate { doc } = outcome.effect else {
            panic!("{:?}", outcome.effect);
        };
        doc
    };

    let fresh = Vault::new();
    let mut ws = fresh.open().with_system_locale(italian());
    assert_eq!(daily(&mut ws), DocId::new("Giornaliere/2026-11-04.md"));

    let old = Vault::new();
    old.put("Daily/2026-11-03.md", "ieri\n");
    let mut ws = old.open().with_system_locale(italian());
    assert_eq!(
        daily(&mut ws),
        DocId::new("Daily/2026-11-04.md"),
        "il diario che c'è resta dov'è"
    );
    assert!(!old.root.join("Giornaliere").exists());

    // Una cartella scritta vince anche su un diario che c'è.
    ws.set_setting(
        "daily.folder",
        fub_abi::settings::SettingValue::Text("Diario".into()),
    )
    .expect("cartella");
    assert_eq!(daily(&mut ws), DocId::new("Diario/2026-11-04.md"));
}

#[test]
fn daily_format_names_the_note_and_makes_subfolders() {
    use fub_abi::settings::SettingValue;
    let vault = Vault::new();
    vault.put("Templates/Daily.md", "# {{title}}\n");
    let mut ws = vault.open();
    ws.set_setting(
        "daily.format",
        SettingValue::Text("YYYY/MM MMMM/[Diario] DD".into()),
    )
    .expect("formato");
    let daily = |ws: &mut Workspace| {
        let outcome = ws
            .invoke_command(
                NOTES_DAILY,
                serde_json::json!({ "date": "2026-10-19" }),
                InvokeMode::Apply,
                Actor::User,
            )
            .expect("daily");
        let CommandEffect::Navigate { doc } = outcome.effect else {
            panic!("{:?}", outcome.effect);
        };
        doc
    };
    let doc = daily(&mut ws);
    // Il locale del banco non dichiara una lingua: i nomi sono in inglese.
    assert_eq!(doc, DocId::new("Daily/2026/10 October/Diario 19.md"));
    assert_eq!(ws.read_source(&doc).unwrap(), "# Diario 19\n");
    assert_eq!(daily(&mut ws), doc, "la seconda volta la ritrova");

    ws.set_setting("daily.format", SettingValue::Text("../YYYY".into()))
        .expect("formato");
    let before = ws.documents();
    assert!(ws
        .invoke_command(
            NOTES_DAILY,
            serde_json::json!({ "date": "2026-10-20" }),
            InvokeMode::Apply,
            Actor::User,
        )
        .is_err());
    assert_eq!(
        ws.documents(),
        before,
        "un nome che esce dal vault non crea niente"
    );
}

#[test]
fn the_view_lists_the_template() {
    let vault = Vault::new();
    vault.put("Templates/A.md", "a\n");
    vault.put("Templates/B.md", "b\n");
    vault.put("Altro.md", "no\n");
    let ws = vault.open();
    let tree = ws.render_view(&ViewInstance::only(TEMPLATE_VIEW)).unwrap();
    let entries = entries(&tree);
    assert_eq!(entries, vec!["A".to_string(), "B".to_string()]);
}

#[test]
fn the_templates_folder_is_a_setting() {
    use fub_abi::settings::SettingValue;
    let vault = Vault::new();
    vault.put("Modelli/Scheda.md", "# {{title}}\n");
    vault.put("Modelli/Libri/Lettura.md", "libro\n");
    vault.put("Modelli/Daily.md", "diario {{date}}\n");
    // Una cartella che comincia allo stesso modo non è la cartella dei modelli.
    vault.put("Modelli-vecchi/No.md", "no\n");
    vault.put("Templates/Vecchio.md", "vecchio\n");
    let mut ws = vault.open();
    // Gli slash e gli spazi ai capi non contano, come per ogni cartella.
    ws.set_setting("template.folder", SettingValue::Text(" /Modelli/ ".into()))
        .expect("cartella dei modelli");

    let tree = ws.render_view(&ViewInstance::only(TEMPLATE_VIEW)).unwrap();
    assert_eq!(entries(&tree), vec!["Daily", "Lettura", "Scheda"]);

    let outcome = ws
        .invoke_command(
            NOTES_FROM_TEMPLATE,
            serde_json::json!({"template": "Modelli/Scheda", "name": "Prova"}),
            InvokeMode::Apply,
            Actor::User,
        )
        .expect("nota dal modello");
    let CommandEffect::Navigate { doc } = outcome.effect else {
        panic!("{:?}", outcome.effect);
    };
    assert_eq!(ws.read_source(&doc).unwrap(), "# Prova\n");

    // La giornaliera senza un modello scelto usa `Daily` della cartella dei
    // modelli.
    let outcome = ws
        .invoke_command(
            NOTES_DAILY,
            serde_json::json!({ "date": "2026-10-19" }),
            InvokeMode::Apply,
            Actor::User,
        )
        .expect("giornaliera");
    let CommandEffect::Navigate { doc } = outcome.effect else {
        panic!("{:?}", outcome.effect);
    };
    assert_eq!(ws.read_source(&doc).unwrap(), "diario 2026-10-19\n");

    // Una cartella che non c'è non è un errore: nessun modello, e la vista lo
    // dice nominando la cartella.
    ws.set_setting("template.folder", SettingValue::Text("Inesistente".into()))
        .expect("cartella dei modelli");
    let tree = ws.render_view(&ViewInstance::only(TEMPLATE_VIEW)).unwrap();
    assert!(entries(&tree).is_empty());
    assert!(matches!(tree.kind, UiKind::EmptyState { .. }), "{tree:?}");
    assert!(
        serde_json::to_string(&tree)
            .unwrap()
            .contains("Inesistente"),
        "{tree:?}"
    );
    // Vuota vale quella di serie.
    ws.set_setting("template.folder", SettingValue::Text(String::new()))
        .expect("cartella dei modelli");
    let tree = ws.render_view(&ViewInstance::only(TEMPLATE_VIEW)).unwrap();
    assert_eq!(entries(&tree), vec!["Vecchio"]);
}

#[test]
fn dry_run_not_writes() {
    let vault = Vault::new();
    vault.put("Templates/X.md", "x\n");
    let mut ws = vault.open();
    let before = ws.documents();
    let outcome = ws
        .invoke_command(
            NOTES_FROM_TEMPLATE,
            serde_json::json!({"template": "Templates/X.md", "name": "Y"}),
            InvokeMode::DryRun,
            Actor::User,
        )
        .expect("dry_run");
    assert!(matches!(outcome.effect, CommandEffect::Plan(_)));
    assert_eq!(ws.documents(), before);
}

#[test]
fn click_creates_from_template() {
    let vault = Vault::new();
    vault.put("Templates/Scheda.md", "ciao {{title}}\n");
    let mut ws = vault.open();
    let update = ws
        .view_action(
            &ViewInstance::only(TEMPLATE_VIEW),
            UiAction::new("use")
                .with_payload(serde_json::json!({"template": "Templates/Scheda.md"})),
        )
        .expect("view_action");
    match update {
        fub_abi::ui::ViewUpdate::Navigate { doc_id } => {
            assert!(doc_id.ends_with(".md"), "{doc_id}");
            let body = ws.read_source(&DocId::new(&doc_id)).unwrap();
            assert!(body.contains("ciao "), "{body}");
        }
        other => panic!("atteso Navigate, {other:?}"),
    }
}

/// **Una nota da template è il template espanso, e nient'altro** (difetto
/// I22).
///
/// La proprietà `date` lega una nota giornaliera al suo giorno, ed è di
/// `note.daily`. `note.from_template` la scriveva in ogni nota nuova
/// (progetti, verbali, schede), e così anche la cattura e `fub://new` che ci
/// passano. Si vede solo con il provider delle proprietà montato, come nell'app.
#[cfg(all(feature = "properties", feature = "commands"))]
#[test]
fn a_note_from_a_template_gets_no_property_the_template_does_not_have() {
    let vault = Vault::new();
    vault.put("templates/project.md", "# Project\nDescription here\n");
    vault.put(
        "templates/card.md",
        "---\nstatus: draft\n---\n# {{title}}\n",
    );
    let mut ws = vault.open_with_properties();
    for (template, name, expected) in [
        (
            "templates/project",
            "my_project",
            "# Project\nDescription here\n",
        ),
        (
            "templates/card",
            "Scheda",
            "---\nstatus: draft\n---\n# Scheda\n",
        ),
    ] {
        ws.invoke_command(
            NOTES_FROM_TEMPLATE,
            serde_json::json!({"template": template, "name": name}),
            InvokeMode::Apply,
            Actor::User,
        )
        .unwrap();
        let doc = DocId::new(format!("{name}.md"));
        assert_eq!(ws.read_source(&doc).unwrap(), expected);
        assert_eq!(ws.read_model(&doc).unwrap().frontmatter.get("date"), None);
    }
}

/// Il percorso inverso di `note.daily`: dalla data di una nota alla nota di
/// quel giorno, dal pannello delle proprietà.
#[cfg(all(feature = "properties", feature = "commands"))]
#[test]
fn a_date_property_opens_the_daily_note_of_that_day() {
    let vault = Vault::new();
    vault.put("Riunione.md", "---\ndate: 2024-03-05\n---\nappunti\n");
    let mut ws = vault.open_with_properties();
    ws.set_active_context(Some(
        ViewContext::new(MAIN_PANE).with_doc(Some(DocId::new("Riunione.md"))),
    ));
    let panel = ViewInstance::only(PROPERTIES_VIEW);
    let tree = serde_json::to_string(&ws.render_view(&panel).unwrap()).unwrap();
    assert!(
        tree.contains("\"action\":\"daily\"") && tree.contains("2024-03-05"),
        "{tree}"
    );
    let update = ws
        .view_action(
            &panel,
            UiAction::new("daily").with_payload(serde_json::json!({ "value": "2024-03-05" })),
        )
        .unwrap();
    let fub_abi::ui::ViewUpdate::Navigate { doc_id } = update else {
        panic!("{update:?}");
    };
    assert_eq!(doc_id, "Daily/2024-03-05.md");
    let daily = DocId::new(doc_id.as_str());
    assert_eq!(
        ws.read_model(&daily).unwrap().frontmatter.get("date"),
        Some(&serde_json::json!("2024-03-05")),
    );
    // La seconda volta la apre, non ne fa un'altra.
    let again = ws
        .view_action(
            &panel,
            UiAction::new("daily").with_payload(serde_json::json!({ "value": "2024-03-05" })),
        )
        .unwrap();
    assert!(
        matches!(&again, fub_abi::ui::ViewUpdate::Navigate { doc_id } if doc_id == "Daily/2024-03-05.md"),
        "{again:?}"
    );
}

#[cfg(all(feature = "properties", feature = "commands"))]
#[test]
fn daily_uses_explicit_civil_date_folder_template_and_typed_date() {
    let vault = Vault::new();
    vault.put("Templates/Journal.md", "Journal {{date}}\n");
    let mut ws = vault.open_with_properties();
    let args = serde_json::json!({
        "date": "2024-02-29", "folder": "Journal", "template": "Templates/Journal"
    });
    let outcome = ws
        .invoke_command(NOTES_DAILY, args, InvokeMode::Apply, Actor::User)
        .expect("leap day daily");
    assert!(
        matches!(outcome.effect, CommandEffect::Navigate { doc } if doc == DocId::new("Journal/2024-02-29.md"))
    );
    let doc = DocId::new("Journal/2024-02-29.md");
    let body = ws.read_source(&doc).unwrap();
    assert!(body.contains("Journal 2024-02-29\n"), "{body}");
    assert_eq!(
        ws.read_model(&doc).unwrap().frontmatter.get("date"),
        Some(&serde_json::json!("2024-02-29")),
    );
    assert!(ws
        .invoke_command(
            NOTES_DAILY,
            serde_json::json!({"date":"2026-02-29", "folder":"Journal"}),
            InvokeMode::Apply,
            Actor::User,
        )
        .is_err());
    assert!(!ws
        .documents()
        .contains(&DocId::new("Journal/2026-02-29.md")));
}

#[cfg(all(feature = "properties", feature = "commands"))]
#[test]
fn inserting_template_merges_typed_properties_and_one_undo_restores_both() {
    let vault = Vault::new();
    let original = "---\nexisting: yes\n---\nbase\n";
    vault.put("note.md", original);
    vault.put(
        "Templates/typed.md",
        "---\naliases:\n  - Uno\n  - Due\nmeta:\n  owner: Mario\n---\ninserted\n",
    );
    let mut ws = vault.open_with_properties();
    ws.set_active_context(Some(
        ViewContext::new(MAIN_PANE)
            .with_doc(Some(DocId::new("note.md")))
            .with_selections(Some(SelectionSet::caret(original.len()))),
    ));
    ws.invoke_command(
        NOTES_INSERT_TEMPLATE,
        serde_json::json!({"template":"Templates/typed.md"}),
        InvokeMode::Apply,
        Actor::User,
    )
    .expect("insert template");
    let merged = ws.read_source(&DocId::new("note.md")).unwrap();
    assert!(merged.ends_with("base\ninserted\n"), "{merged}");
    let model = ws.read_model(&DocId::new("note.md")).unwrap();
    assert_eq!(
        model.frontmatter.get("aliases"),
        Some(&serde_json::json!(["Uno", "Due"]))
    );
    assert_eq!(
        model.frontmatter.get("meta"),
        Some(&serde_json::json!({"owner":"Mario"}))
    );
    ws.invoke_command(
        VAULT_UNDO,
        serde_json::Value::Null,
        InvokeMode::Apply,
        Actor::User,
    )
    .expect("one composer undo");
    assert_eq!(ws.read_source(&DocId::new("note.md")).unwrap(), original);
}
#[cfg(all(feature = "properties", feature = "commands"))]
#[test]
fn partial_property_merge_still_has_one_complete_composer_undo() {
    let vault = Vault::new();
    vault.put("note.md", "original");
    vault.put(
        "Templates/partial.md",
        "---\na: 7\naliases:\n  owner: invalid-list\n---\ninserted\n",
    );
    let mut ws = vault.open_with_properties();
    ws.set_active_context(Some(
        ViewContext::new(MAIN_PANE)
            .with_doc(Some(DocId::new("note.md")))
            .with_selections(Some(SelectionSet::caret("original".len()))),
    ));
    let outcome = ws
        .invoke_command(
            NOTES_INSERT_TEMPLATE,
            serde_json::json!({"template":"Templates/partial.md"}),
            InvokeMode::Apply,
            Actor::User,
        )
        .expect("partial insert");
    assert!(
        outcome.partial.is_some(),
        "invalid declared list is reported"
    );
    let merged = ws.read_model(&DocId::new("note.md")).unwrap();
    assert_eq!(merged.frontmatter.get("a"), Some(&serde_json::json!(7)));
    assert_eq!(merged.frontmatter.get("aliases"), None);
    assert!(ws
        .read_source(&DocId::new("note.md"))
        .unwrap()
        .contains("inserted"));
    ws.invoke_command(
        VAULT_UNDO,
        serde_json::Value::Null,
        InvokeMode::Apply,
        Actor::User,
    )
    .expect("one undo after partial merge");
    assert_eq!(ws.read_source(&DocId::new("note.md")).unwrap(), "original");
}

#[test]
fn extraction_rejects_a_stale_selection_without_creating_an_orphan() {
    let vault = Vault::new();
    vault.put("note.md", "original");
    let mut ws = vault.open();
    ws.set_active_context(Some(
        fub_abi::session::ViewContext::new("main")
            .with_doc(Some(DocId::new("note.md")))
            .with_selections(Some(fub_abi::session::SelectionSet::anchored(
                Span::new(0, 4),
                "stale",
            ))),
    ));
    let err = ws
        .invoke_command(
            NOTES_EXTRACT,
            serde_json::json!({"name":"Extracted"}),
            InvokeMode::Apply,
            Actor::User,
        )
        .unwrap_err();
    assert!(matches!(err, fub_abi::PluginError::Conflict(_)));
    assert_eq!(ws.read_source(&DocId::new("note.md")).unwrap(), "original");
    assert!(!ws.documents().contains(&DocId::new("Extracted.md")));
}

/// **Un template senza `{{selection}}` non fa sparire la selezione** (difetto
/// I21).
///
/// La sorgente la sostituisce con un link in ogni caso: se il template non
/// diceva dove metterla, la nota nuova nasceva senza, e il testo non stava più
/// da nessuna parte. Va in coda al template, dopo una riga vuota; dove il
/// segnaposto c'è, resta dove dice lui.
#[test]
fn extract_keeps_the_selection_when_the_template_does_not_place_it() {
    for (template, expected) in [
        (
            "# Template Header\nSome boilerplate text.\n",
            "# Template Header\nSome boilerplate text.\n\nvery important",
        ),
        ("prima\0dopo\n", "prima\0dopo\n\nvery important"),
        ("\0{{selection}}\0\u{1}\n", "\0very important\0\u{1}\n"),
        (
            "# Header\r\nboilerplate",
            "# Header\r\nboilerplate\r\n\r\nvery important",
        ),
        ("> {{selection}}\n— fine\n", "> very important\n— fine\n"),
    ] {
        let vault = Vault::new();
        let source = "Initial source text that is very important";
        vault.put("source.md", source);
        vault.put("templates/simple.md", template);
        let mut ws = vault.open();
        let at = source.find("very important").unwrap();
        ws.set_active_context(Some(
            fub_abi::session::ViewContext::new("main")
                .with_doc(Some(DocId::new("source.md")))
                .with_selections(Some(fub_abi::session::SelectionSet::anchored(
                    Span::new(at, source.len()),
                    "very important",
                ))),
        ));
        ws.invoke_command(
            NOTES_EXTRACT,
            serde_json::json!({"name": "extracted_note", "template": "templates/simple"}),
            InvokeMode::Apply,
            Actor::User,
        )
        .unwrap();
        assert_eq!(
            ws.read_source(&DocId::new("extracted_note.md")).unwrap(),
            expected,
            "the new note of {template:?}"
        );
        assert_eq!(
            ws.read_source(&DocId::new("source.md")).unwrap(),
            "Initial source text that is [[extracted_note]]"
        );
    }
}

/// Un titolo che contiene `{{selection}}` resta com'è scritto: il testo scelto
/// va dove il template lo chiede, o in coda.
#[test]
fn extract_leaves_a_title_that_spells_the_selection_placeholder() {
    for (template, expected) in [
        (
            "# {{title}}\n\n> {{selection}}\n",
            "# Il {{selection}}\n\n> very important\n",
        ),
        ("# {{title}}\n", "# Il {{selection}}\n\nvery important"),
    ] {
        let vault = Vault::new();
        vault.put("source.md", "very important");
        vault.put("templates/simple.md", template);
        let mut ws = vault.open();
        ws.set_active_context(Some(
            fub_abi::session::ViewContext::new("main")
                .with_doc(Some(DocId::new("source.md")))
                .with_selections(Some(fub_abi::session::SelectionSet::anchored(
                    Span::new(0, 14),
                    "very important",
                ))),
        ));
        ws.invoke_command(
            NOTES_EXTRACT,
            serde_json::json!({"name": "Il {{selection}}", "template": "templates/simple"}),
            InvokeMode::Apply,
            Actor::User,
        )
        .unwrap();
        assert_eq!(
            ws.read_source(&DocId::new("Il {{selection}}.md")).unwrap(),
            expected,
            "the new note of {template:?}"
        );
    }
}

/// «Niente» al posto della selezione: la sorgente perde il testo, la nota nuova
/// lo tiene, e un solo annullamento rimette le cose com'erano.
#[test]
fn extracting_with_nothing_in_its_place_leaves_no_link_and_undoes_in_one_step() {
    let vault = Vault::new();
    let source = "Prima. Da spostare. Dopo.";
    vault.put("source.md", source);
    let mut ws = vault.open_with_properties();
    let at = source.find("Da spostare.").unwrap();
    ws.set_active_context(Some(
        fub_abi::session::ViewContext::new("main")
            .with_doc(Some(DocId::new("source.md")))
            .with_selections(Some(fub_abi::session::SelectionSet::anchored(
                Span::new(at, at + "Da spostare.".len()),
                "Da spostare.",
            ))),
    ));
    ws.invoke_command(
        NOTES_EXTRACT,
        serde_json::json!({"name": "spostata", "replace": "none"}),
        InvokeMode::Apply,
        Actor::User,
    )
    .expect("the extraction");
    assert_eq!(
        ws.read_source(&DocId::new("source.md")).unwrap(),
        "Prima.  Dopo."
    );
    assert_eq!(
        ws.read_source(&DocId::new("spostata.md")).unwrap(),
        "Da spostare."
    );
    ws.invoke_command(
        VAULT_UNDO,
        serde_json::Value::Null,
        InvokeMode::Apply,
        Actor::User,
    )
    .expect("one undo");
    assert_eq!(ws.read_source(&DocId::new("source.md")).unwrap(), source);
    assert!(!ws.documents().contains(&DocId::new("spostata.md")));
}

/// Estrae tutto `source` in `name`: l'esito e il vault dopo.
fn extracting(
    vault: &Vault,
    doc: &str,
    source: &str,
    args: serde_json::Value,
) -> (
    Workspace,
    Result<fub_abi::command::CommandOutcome, fub_abi::PluginError>,
) {
    vault.put(doc, source);
    let mut ws = vault.open();
    ws.set_active_context(Some(
        fub_abi::session::ViewContext::new("main")
            .with_doc(Some(DocId::new(doc)))
            .with_selections(Some(fub_abi::session::SelectionSet::anchored(
                Span::new(0, source.len()),
                source,
            ))),
    ));
    let outcome = ws.invoke_command(NOTES_EXTRACT, args, InvokeMode::Apply, Actor::User);
    (ws, outcome)
}

#[test]
fn an_extracted_note_with_a_namesake_is_linked_by_its_path() {
    let vault = Vault::new();
    vault.put("Idea.md", "un'altra\n");
    let (ws, outcome) = extracting(
        &vault,
        "diario.md",
        "testo scelto",
        serde_json::json!({"name": "Progetti/Idea"}),
    );
    outcome.expect("estratta");
    assert_eq!(
        ws.read_source(&DocId::new("diario.md")).unwrap(),
        "[[Progetti/Idea]]"
    );
    assert_eq!(
        ws.read_source(&DocId::new("Progetti/Idea.md")).unwrap(),
        "testo scelto"
    );
}

#[test]
fn extract_to_another_folder_rewrites_what_would_break_and_nothing_else() {
    let vault = Vault::new();
    vault.put("notes/altra.md", "altra\n");
    vault.put("notes/images/pic.png", "png");
    // Dalla cartella d'arrivo il terzo porta già lì, scritto nel modo più
    // corto; gli altri sono già rotti, un punto che resta nella nota, un indirizzo.
    let source = "![foto](images/pic.png) [a](altra.md) [b](../notes/altra.md) \
                  [c](manca.md) [d](#sezione) [e](https://a.it)";
    let (ws, outcome) = extracting(
        &vault,
        "notes/source.md",
        source,
        serde_json::json!({"name": "other/new"}),
    );
    outcome.expect("estratta");
    assert_eq!(
        ws.read_source(&DocId::new("other/new.md")).unwrap(),
        "![foto](../notes/images/pic.png) [a](../notes/altra.md) [b](../notes/altra.md) \
         [c](manca.md) [d](../notes/source.md#sezione) [e](https://a.it)"
    );
}

#[test]
fn an_extracted_note_gets_a_name_that_can_be_seen() {
    for (source, name) in [
        (".gitignore e altri file...", "gitignore e altri file.md"),
        ("# Sezione uno\n\nCorpo.", "Sezione uno.md"),
        ("vedi [[Altra]] e [^1]", "vedi Altra e 1.md"),
        ("CON", "Senza titolo.md"),
        ("???", "Senza titolo.md"),
    ] {
        let vault = Vault::new();
        let (ws, outcome) = extracting(&vault, "diario.md", source, serde_json::json!({}));
        outcome.expect(source);
        assert_eq!(
            ws.read_source(&DocId::new(name)).as_deref().ok(),
            Some(source),
            "{source}: {:?}",
            ws.documents()
        );
    }
}

/// Un nome che non sta in un link si rifiuta già nell'anteprima, e niente
/// passa dal cestino; se al posto della selezione non resta un link, va bene.
#[test]
fn extract_refuses_a_name_that_no_link_can_hold_before_writing() {
    let vault = Vault::new();
    let name = "Nota [bozza]";
    let (mut ws, outcome) = extracting(
        &vault,
        "diario.md",
        "testo scelto",
        serde_json::json!({ "name": name }),
    );
    outcome.expect_err("il link non si scrive");
    ws.invoke_command(
        NOTES_EXTRACT,
        serde_json::json!({ "name": name }),
        InvokeMode::DryRun,
        Actor::User,
    )
    .expect_err("e l'anteprima lo dice");
    assert_eq!(ws.documents().len(), 1, "{:?}", ws.documents());
    assert!(!vault.root.join(".trash").exists());
    ws.invoke_command(
        NOTES_EXTRACT,
        serde_json::json!({ "name": name, "replace": "none" }),
        InvokeMode::Apply,
        Actor::User,
    )
    .expect("senza link il nome va bene");
    assert_eq!(
        ws.read_source(&DocId::new("Nota [bozza].md")).unwrap(),
        "testo scelto"
    );
}

#[test]
fn a_unique_note_in_a_folder_keeps_the_folder_name() {
    let vault = Vault::new();
    let mut ws = vault.open();
    for (name, tail) in [
        ("Progetti/Idea", Some(" Idea.md")),
        ("Progetti/", None),
        ("Progetti/Sotto/Idea.md", Some(" Idea.md")),
    ] {
        let outcome = ws
            .invoke_command(
                fub_features::NOTES_UNIQUE,
                serde_json::json!({ "name": name }),
                InvokeMode::Apply,
                Actor::User,
            )
            .expect(name);
        let CommandEffect::Navigate { doc } = outcome.effect else {
            panic!("unique naviga alla nota creata")
        };
        let folder = name.rsplit_once('/').unwrap().0;
        let leaf = doc
            .as_str()
            .strip_prefix(&format!("{folder}/"))
            .unwrap_or_else(|| panic!("{name}: {doc}"));
        assert!(leaf[..12].bytes().all(|b| b.is_ascii_digit()), "{doc}");
        assert_eq!(&leaf[12..], tail.unwrap_or(".md"), "{doc}");
    }
}

/// Le proprietà vanno nel frontmatter: per nome vale la sola nota che ne ha
/// uno, e il testo omonimo (prosa senza frontmatter) non la rende ambigua.
#[cfg(all(feature = "properties", feature = "commands"))]
#[test]
fn a_property_set_on_a_note_written_by_name() {
    let vault = Vault::new();
    vault.put("Idea.md", "# Idea\n");
    vault.put("Idea.txt", "testo");
    let mut ws = vault.open_with_properties();
    ws.invoke_command(
        fub_features::NOTES_PROPERTY_SET,
        serde_json::json!({"doc":"idea", "key":"stato", "value":"bozza"}),
        InvokeMode::Apply,
        Actor::User,
    )
    .expect("il nome nomina la sola nota con frontmatter");
    let model = ws.read_model(&DocId::new("Idea.md")).unwrap();
    assert!(
        model.frontmatter.get("stato").is_some(),
        "{:?}",
        model.frontmatter
    );
    assert_eq!(ws.read_source(&DocId::new("Idea.txt")).unwrap(), "testo");
}

/// Una nota che nasce da un modello non è un modello (UX-3803): il valore che
/// segna il modello (`categoria: modello`, la voce `template` dei tag) non si
/// copia, la proprietà resta vuota e le altre arrivano intatte. Un valore che
/// non è il segno (`categoria: riunione`) resta com'è.
#[cfg(all(feature = "properties", feature = "commands"))]
#[test]
fn a_note_from_a_template_does_not_carry_the_template_mark() {
    let vault = Vault::new();
    vault.put(
        "Modelli/Modello riunione.md",
        "---\ncategoria: Modello\nstato: da fare\ntags: [template, riunione]\n---\n## Partecipanti\n",
    );
    vault.put(
        "Modelli/Modello lettera.md",
        "---\ncategoria: lettera\n---\nGentile cliente,\n",
    );
    let mut ws = vault.open_with_properties();
    for (template, name) in [
        ("Modelli/Modello riunione.md", "Riunione studio"),
        ("Modelli/Modello lettera.md", "Lettera Barbieri"),
    ] {
        let outcome = ws
            .invoke_command(
                NOTES_FROM_TEMPLATE,
                serde_json::json!({"template": template, "name": name}),
                InvokeMode::Apply,
                Actor::User,
            )
            .expect("from_template");
        assert!(outcome.partial.is_none(), "{:?}", outcome.partial);
    }
    let meeting = DocId::new("Riunione studio.md");
    let props = ws.read_model(&meeting).unwrap().frontmatter;
    assert_eq!(props.get("categoria"), Some(&serde_json::Value::Null));
    assert_eq!(props.get("stato"), Some(&serde_json::json!("da fare")));
    assert_eq!(props.get("tags"), Some(&serde_json::json!(["riunione"])));
    let body = ws.read_source(&meeting).unwrap();
    assert!(!body.to_lowercase().contains("modello"), "{body}");
    assert!(body.ends_with("## Partecipanti\n"), "{body}");
    // Il modello resta un modello.
    let template = ws
        .read_model(&DocId::new("Modelli/Modello riunione.md"))
        .unwrap()
        .frontmatter;
    assert_eq!(
        template.get("categoria"),
        Some(&serde_json::json!("Modello"))
    );
    // Un valore che non segna un modello si copia.
    let letter = ws
        .read_model(&DocId::new("Lettera Barbieri.md"))
        .unwrap()
        .frontmatter;
    assert_eq!(letter.get("categoria"), Some(&serde_json::json!("lettera")));
}

/// Con l'impostazione vuota il segno si copia com'è: chi vuole note che
/// restano modelli lo decide nel vault.
#[cfg(all(feature = "properties", feature = "commands"))]
#[test]
fn an_empty_mark_setting_copies_everything() {
    let vault = Vault::new();
    vault.put("Templates/Base.md", "---\ncategoria: modello\n---\nTesto\n");
    let mut ws = vault.open_with_properties();
    ws.set_setting(
        fub_features::template::MARKS_KEY,
        fub_abi::settings::SettingValue::Text(String::new()),
    )
    .expect("impostazione");
    ws.invoke_command(
        NOTES_FROM_TEMPLATE,
        serde_json::json!({"template": "Templates/Base", "name": "Copia"}),
        InvokeMode::Apply,
        Actor::User,
    )
    .expect("from_template");
    assert_eq!(
        ws.read_source(&DocId::new("Copia.md")).unwrap(),
        "---\ncategoria: modello\n---\nTesto\n"
    );
}

/// Il modello che non c'è (UX-6204): l'anteprima lo dice già, prima di
/// «Applica», e la frase nomina il modello col suo nome nel vault, non col
/// percorso sul disco e non col `NotFound` generico della lettura.
#[test]
fn a_missing_template_is_named_by_the_preview_too() {
    let vault = Vault::new();
    vault.put("Templates/Meeting.md", "x");
    let mut ws = vault.open();
    // Il kernel consegna la frase già composta nella lingua del vault.
    let expected = fub_abi::text::Text::Literal(
        "Il modello «Modelli/non esiste.md» non c'è nel vault: controlla il nome o scegline \
         uno fra quelli proposti."
            .into(),
    );
    for mode in [InvokeMode::DryRun, InvokeMode::Apply] {
        let refused = ws.invoke_command(
            NOTES_FROM_TEMPLATE,
            serde_json::json!({"template": "Modelli/non esiste", "name": "Nota"}),
            mode,
            Actor::User,
        );
        match refused {
            Err(fub_abi::PluginError::NotFound(text)) => assert_eq!(text, expected, "{mode:?}"),
            other => panic!("{mode:?}: un modello che non c'è è un NotFound, non {other:?}"),
        }
    }
    assert!(
        !vault.root.join("Nota.md").exists(),
        "il rifiuto non scrive niente"
    );
}

/// Un nome che la creazione rifiuta lo dice già l'anteprima, con una frase
/// che nomina ciò che è stato scritto.
#[test]
fn a_name_that_cannot_be_used_is_refused_by_the_preview_too() {
    let vault = Vault::new();
    vault.put("Templates/Meeting.md", "x");
    let mut ws = vault.open();
    let before = ws.documents();
    for mode in [InvokeMode::DryRun, InvokeMode::Apply] {
        let refused = ws.invoke_command(
            NOTES_FROM_TEMPLATE,
            serde_json::json!({"template": "Templates/Meeting", "name": "Che ora: 9?"}),
            mode,
            Actor::User,
        );
        match refused {
            Err(fub_abi::PluginError::BadArgs(text)) => {
                assert!(
                    format!("{text:?}").contains("Che ora: 9?"),
                    "{mode:?}: {text:?}"
                )
            }
            other => panic!("{mode:?}: {other:?}"),
        }
    }
    assert_eq!(ws.documents(), before);
}

/// Il modello scelto per la giornaliera che non c'è più: la nota nasce lo
/// stesso, e lo si dice. Quello di serie può mancare in silenzio.
#[test]
fn a_daily_note_says_that_its_chosen_template_is_missing() {
    let vault = Vault::new();
    let mut ws = vault.open();
    let daily = |ws: &mut Workspace, args: serde_json::Value| {
        let outcome = ws
            .invoke_command(NOTES_DAILY, args, InvokeMode::Apply, Actor::User)
            .expect("la giornaliera nasce comunque");
        let said = format!("{:?}", outcome.notify);
        assert_eq!(
            said.contains("Modelli/Giorno.md"),
            outcome.partial.is_some(),
            "l'avviso nomina il modello che manca: {said}"
        );
        outcome.partial
    };
    assert_eq!(
        daily(&mut ws, serde_json::json!({ "date": "2026-10-19" })),
        None
    );
    let missing = |partial: Option<fub_abi::command::Partial>| {
        let failures = partial.expect("il modello che manca si dice").failures;
        assert_eq!(failures.len(), 1);
        assert_eq!(failures[0].subject, Some(DocId::new("Modelli/Giorno.md")));
    };
    let asked = serde_json::json!({ "date": "2026-10-20", "template": "Modelli/Giorno" });
    missing(daily(&mut ws, asked));
    ws.set_setting(
        "daily.template",
        fub_abi::settings::SettingValue::Text("Modelli/Giorno".into()),
    )
    .expect("modello");
    missing(daily(&mut ws, serde_json::json!({ "date": "2026-10-21" })));
    assert_eq!(
        ws.read_source(&DocId::new("Daily/2026-10-21.md")).unwrap(),
        ""
    );
}

/// Il calendario risponde col nodo `fub:calendar` e il suo fallback contiene
/// ancora i bottoni dei giorni.
#[test]
fn the_calendar_view_emits_custom_node_with_fallback_buttons() {
    let vault = Vault::new();
    vault.put("Daily/2026-11-03.md", "Appunto del giorno");
    let ws = vault.open();
    let root = ws
        .render_view(&ViewInstance::new(
            fub_features::template::CALENDAR_VIEW,
            "cal",
            serde_json::Value::Null,
        ))
        .expect("render calendario");
    let fub_abi::ui::UiKind::Custom {
        ns,
        payload,
        fallback,
    } = &root.kind
    else {
        panic!("atteso nodo Custom fub:calendar, avuto {:?}", root.kind);
    };
    assert_eq!(ns, "fub:calendar");
    assert_eq!(payload["v"], 1);
    assert!(!fallback.is_empty(), "il fallback resta presente");
    fn count_buttons(node: &fub_abi::ui::UiNode) -> usize {
        match &node.kind {
            fub_abi::ui::UiKind::Button { .. } => 1,
            fub_abi::ui::UiKind::Stack { children, .. } => children.iter().map(count_buttons).sum(),
            fub_abi::ui::UiKind::Table { rows, .. } => rows.iter().map(count_buttons).sum(),
            fub_abi::ui::UiKind::Row { cells, .. } => cells.iter().map(count_buttons).sum(),
            _ => 0,
        }
    }
    assert!(
        count_buttons(&fallback[0]) >= 28,
        "il fallback ha ancora i bottoni dei giorni"
    );
}

/// Il payload `fub:calendar` sul vault reale porta `lines`, i compiti in
/// ritardo (`late: true`), i compiti fatti contati in `tasks` e non in `open`,
/// e fissa il limite di `TaskDue` sulle note con soli compiti fatti.
#[cfg(feature = "search")]
#[test]
fn calendar_payload_counts_lines_late_and_done_tasks() {
    let vault = Vault::new();
    let long_body = "a".repeat(600);
    let mut ws = vault.open();
    let initial = ws
        .render_view(&ViewInstance::new(
            fub_features::template::CALENDAR_VIEW,
            "cal",
            serde_json::Value::Null,
        ))
        .expect("render iniziale");
    let fub_abi::ui::UiKind::Custom { payload, .. } = &initial.kind else {
        panic!("atteso Custom");
    };
    let year = payload["year"].as_i64().unwrap();
    let month = payload["month"].as_u64().unwrap();
    let today_str = payload["today"].as_str().unwrap().to_string();
    let today_day: u64 = today_str[8..10].parse().unwrap();

    let (target_y, target_m, late_day, done_only_day) = if today_day > 1 {
        (year, month, 1u64, 2u64)
    } else if month > 1 {
        (year, month - 1, 10u64, 12u64)
    } else {
        (year - 1, 12, 10u64, 12u64)
    };
    let late_iso = format!("{target_y:04}-{target_m:02}-{late_day:02}");
    let done_iso = format!("{target_y:04}-{target_m:02}-{done_only_day:02}");
    let note_iso = format!("{target_y:04}-{target_m:02}-03");

    vault.put(&format!("Daily/{note_iso}.md"), &long_body);
    vault.put(
        "Progetto.md",
        &format!("- [ ] In ritardo 📅 {late_iso}\n- [x] Fatto 📅 {late_iso}\n"),
    );
    vault.put(
        "SoloFatti.md",
        &format!("- [x] Chiuso senza aperti 📅 {done_iso}\n"),
    );
    ws = vault.open();
    ws.register_core_feature(fub_features::SEARCH_ID, fub_features::SEARCH_ID)
        .expect("dichiarato");
    let dir = ws
        .plugin_data_dir(fub_features::SEARCH_ID)
        .expect("spazio dati");
    let index = fub_features::SearchIndex::open(&dir).expect("indice");
    ws.register_index_provider(fub_features::SEARCH_ID, Box::new(index))
        .expect("attivazione dell'indice");
    ws.reindex().expect("reindex");
    let inst = ViewInstance::new(
        fub_features::template::CALENDAR_VIEW,
        "cal",
        serde_json::Value::Null,
    );
    if today_day == 1 {
        ws.view_action(&inst, fub_abi::ui::UiAction::new("calendar.prev"))
            .expect("mese precedente");
    }
    let root = ws.render_view(&inst).expect("render calendario");
    let fub_abi::ui::UiKind::Custom { payload, .. } = &root.kind else {
        panic!("atteso Custom");
    };
    assert_eq!(payload["tasks_unserved"], false);
    let find_day = |iso: &str| {
        payload["weeks"]
            .as_array()
            .unwrap()
            .iter()
            .flat_map(|w| w["days"].as_array().unwrap().iter())
            .find(|d| d["date"] == iso)
            .unwrap_or_else(|| panic!("manca {iso} nel payload"))
            .clone()
    };
    let d_note = find_day(&note_iso);
    assert_eq!(d_note["lines"], 2);
    let d_late = find_day(&late_iso);
    assert_eq!(d_late["tasks"], 2);
    assert_eq!(d_late["open"], 1);
    assert_eq!(d_late["late"], true);
    let d_done = find_day(&done_iso);
    assert_eq!(d_done["tasks"], 0, "limite TaskDue: nota con soli fatti");
}

/// Il calendario del vault con l'indice acceso, e la sua istanza.
#[cfg(feature = "search")]
fn open_with_index(vault: &Vault) -> (Workspace, ViewInstance) {
    let mut ws = vault.open();
    ws.register_core_feature(fub_features::SEARCH_ID, fub_features::SEARCH_ID)
        .expect("dichiarato");
    let dir = ws
        .plugin_data_dir(fub_features::SEARCH_ID)
        .expect("spazio dati");
    let index = fub_features::SearchIndex::open(&dir).expect("indice");
    ws.register_index_provider(fub_features::SEARCH_ID, Box::new(index))
        .expect("attivazione dell'indice");
    ws.reindex().expect("reindex");
    let view = ViewInstance::new(
        fub_features::template::CALENDAR_VIEW,
        "cal",
        serde_json::Value::Null,
    );
    (ws, view)
}

#[cfg(feature = "search")]
fn calendar_payload(ws: &Workspace, view: &ViewInstance) -> serde_json::Value {
    let root = ws.render_view(view).expect("il calendario si disegna");
    let UiKind::Custom { payload, .. } = root.kind else {
        panic!("atteso Custom");
    };
    payload
}

/// «In arrivo» sono i compiti più vicini anche quando le note con scadenze
/// dopo il mese sono più di quante se ne leggono: venticinque note lontane,
/// prime per nome, non nascondono le tre vicine, e trenta note nello stesso
/// giorno non nascondono quella del giorno prima.
#[cfg(feature = "search")]
#[test]
fn the_calendar_upcoming_tasks_are_the_nearest_of_many_notes() {
    let texts = |vault: &Vault| -> Vec<String> {
        let (ws, view) = open_with_index(vault);
        calendar_payload(&ws, &view)["upcoming"]
            .as_array()
            .unwrap()
            .iter()
            .map(|task| task["text"].as_str().unwrap().to_string())
            .collect()
    };

    let far = Vault::new();
    for n in 0..25 {
        far.put(
            &format!("A{n:02}.md"),
            &format!("- [ ] Lontano 📅 2999-05-{:02}\n", n + 1),
        );
    }
    far.put("Z1.md", "- [ ] Terzo 📅 2998-03-09\n");
    far.put("Z2.md", "- [ ] Primo 📅 2998-01-02\n");
    far.put("Z3.md", "- [ ] Secondo 📅 2998-02-28\n");
    assert_eq!(texts(&far), ["Primo", "Secondo", "Terzo"]);

    let crowded = Vault::new();
    for n in 0..30 {
        crowded.put(&format!("A{n:02}.md"), "- [ ] Insieme 📅 2999-05-02\n");
    }
    crowded.put("Z.md", "- [ ] Il giorno prima 📅 2999-05-01\n");
    assert_eq!(texts(&crowded), ["Il giorno prima", "Insieme", "Insieme"]);
}

/// Una nota che l'indice conosce e che sul disco non si legge più conta fra
/// quelle non lette: il mese e i compiti delle altre restano.
#[cfg(feature = "search")]
#[test]
fn a_note_that_cannot_be_read_does_not_hide_the_calendar() {
    let vault = Vault::new();
    vault.put("Buona.md", "- [ ] Si legge 📅 2999-05-01\n");
    vault.put("Rotta.md", "- [ ] Non si legge 📅 2999-05-02\n");
    let (ws, view) = open_with_index(&vault);
    assert_eq!(calendar_payload(&ws, &view)["unread"], 0);

    std::fs::write(vault.root.join("Rotta.md"), [0xff_u8, 0xfe, 0x00, 0xd8]).unwrap();
    let payload = calendar_payload(&ws, &view);
    assert_eq!(payload["upcoming"][0]["text"], "Si legge");
    assert_eq!(payload["unread"], 1);
}
