//! Test dell'indice del core.

use super::*;
use fub_abi::Span;

#[test]
fn declared_types_change_property_filter_facets_columns_and_sort_without_reindexing() {
    use fub_abi::model::PropertyValue;
    use fub_abi::query::{QueryClause, QueryExpr, QueryLiteral};
    use fub_abi::traits::{Excerpts, PropertyFilter, PropertyTest};

    let storage = Arc::new(crate::storage::MemStorage::new());
    let settings = Arc::new(std::sync::RwLock::new(
        crate::settings::SettingsStore::open(
            camino::Utf8Path::new("/vault"),
            storage.clone(),
            crate::settings::MachineSettings::in_memory(),
        ),
    ));
    settings
        .write()
        .unwrap()
        .declare("fub.core", &crate::properties::properties_settings())
        .unwrap();
    let mut index = CoreIndex::new(
        Arc::new(crate::registry::FormatRegistry::new()),
        settings.clone(),
        crate::organization::OrganizationStore::in_memory(),
        Arc::new(crate::drafts::Drafts::open(
            camino::Utf8Path::new("/vault"),
            storage.clone(),
        )),
    );
    for (path, value) in [("a.md", "10"), ("b.md", "2")] {
        let id = DocId::new(path);
        let frontmatter = Frontmatter(
            serde_json::json!({"priority": value})
                .as_object()
                .unwrap()
                .clone(),
        );
        index.metas.insert(
            id.clone(),
            DocMeta {
                id,
                frontmatter,
                outline: Vec::new(),
                links: Vec::new(),
                anchors: Vec::new(),
            },
        );
    }

    let matching = QueryExpr {
        any: vec![QueryClause {
            all: vec![QueryLiteral {
                negated: false,
                predicate: QueryPredicate::Property {
                    filter: PropertyFilter {
                        key: "priority".into(),
                        test: PropertyTest::GreaterThan(PropertyValue::Number(3.0)),
                    },
                },
            }],
        }],
    };
    let filter = || {
        let IndexResult::Documents(rows) = index
            .query(IndexQuery::Documents {
                matching: matching.clone(),
                sort: None,
                select: PropertySelect::keys(&["priority"]),
                page: None,
                excerpts: Excerpts::Omit,
            })
            .unwrap()
        else {
            panic!("documents response");
        };
        rows.items
    };
    assert!(filter().is_empty(), "undeclared numeric strings stay text");
    assert_eq!(index.property_types(), PropertyTypes::default());

    let declaration = r#"{"version":1,"types":{"priority":"number"}}"#;
    settings
        .write()
        .unwrap()
        .set(
            crate::properties::TYPES,
            SettingValue::Text(declaration.into()),
        )
        .unwrap();
    let rows = filter();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].doc, DocId::new("a.md"));
    assert_eq!(rows[0].properties[0].value, PropertyValue::Number(10.0));

    let IndexResult::PropertyValues(facets) = index
        .query(IndexQuery::PropertyValues {
            key: "priority".into(),
            matching: QueryExpr::default(),
            page: None,
        })
        .unwrap()
    else {
        panic!("property values response");
    };
    assert_eq!(facets.items.len(), 2);
    for value in [2.0, 10.0] {
        assert!(facets
            .items
            .iter()
            .any(|item| item.value == PropertyValue::Number(value) && item.count == 1));
    }

    let IndexResult::Documents(sorted) = index
        .query(IndexQuery::Documents {
            matching: QueryExpr::default(),
            sort: Some(PropertySort {
                key: "priority".into(),
                descending: false,
            }),
            select: PropertySelect::keys(&["priority"]),
            page: None,
            excerpts: Excerpts::Omit,
        })
        .unwrap()
    else {
        panic!("documents response");
    };
    assert_eq!(
        sorted
            .items
            .iter()
            .map(|row| row.doc.as_str())
            .collect::<Vec<_>>(),
        vec!["b.md", "a.md"]
    );
    assert_eq!(
        sorted.items[0].properties[0].value,
        PropertyValue::Number(2.0)
    );

    let mut reopened = crate::settings::SettingsStore::open(
        camino::Utf8Path::new("/vault"),
        storage,
        crate::settings::MachineSettings::in_memory(),
    );
    reopened
        .declare("fub.core", &crate::properties::properties_settings())
        .unwrap();
    assert_eq!(
        reopened.effective(crate::properties::TYPES).unwrap().0,
        SettingValue::Text(declaration.into())
    );
}

fn asset(path: &str) -> VaultEntry {
    VaultEntry {
        id: DocId::new(path),
        kind: EntryKind::Asset,
        size: 1,
        mtime: 1,
        fingerprint: None,
    }
}

#[test]
fn a_bare_attachment_link_prefers_the_declared_folder() {
    let entries = BTreeMap::from([
        (
            DocId::new("attachments/photo.png"),
            asset("attachments/photo.png"),
        ),
        (DocId::new("other/photo.png"), asset("other/photo.png")),
    ]);
    let names = EntryNames::of(&entries);
    let source = DocId::new("note.md");

    let target = LinkTarget::Wiki {
        page: "photo.png".into(),
        heading: None,
        block: None,
    };
    assert_eq!(
        resolve_entry_in_folder(&entries, &names, &source, &target, Some("attachments"),),
        Some(DocId::new("attachments/photo.png"))
    );
}

#[test]
fn changing_the_declared_folder_changes_existing_link_resolution() {
    let entries = BTreeMap::from([
        (
            DocId::new("attachments/photo.png"),
            asset("attachments/photo.png"),
        ),
        (DocId::new("media/photo.png"), asset("media/photo.png")),
    ]);
    let names = EntryNames::of(&entries);
    let source = DocId::new("note.md");
    let target = LinkTarget::wiki("photo.png");
    assert_eq!(
        resolve_entry_in_folder(&entries, &names, &source, &target, Some("attachments")),
        Some(DocId::new("attachments/photo.png"))
    );
    assert_eq!(
        resolve_entry_in_folder(&entries, &names, &source, &target, Some("media")),
        Some(DocId::new("media/photo.png"))
    );
}

#[test]
fn a_dot_folder_looks_next_to_the_note_that_names_the_attachment() {
    let entries = BTreeMap::from([
        (DocId::new("a/photo.png"), asset("a/photo.png")),
        (DocId::new("b/img/photo.png"), asset("b/img/photo.png")),
    ]);
    let names = EntryNames::of(&entries);
    let target = LinkTarget::wiki("photo.png");
    assert_eq!(
        resolve_entry_in_folder(
            &entries,
            &names,
            &DocId::new("a/note.md"),
            &target,
            Some("./")
        ),
        Some(DocId::new("a/photo.png"))
    );
    assert_eq!(
        resolve_entry_in_folder(
            &entries,
            &names,
            &DocId::new("b/note.md"),
            &target,
            Some("./img")
        ),
        Some(DocId::new("b/img/photo.png"))
    );
}

fn unknown(path: &str) -> VaultEntry {
    VaultEntry {
        kind: EntryKind::Unknown,
        ..asset(path)
    }
}

fn resolve_bare(
    entries: &BTreeMap<DocId, VaultEntry>,
    page: &str,
    folder: Option<&str>,
) -> Option<DocId> {
    let names = EntryNames::of(entries);
    resolve_entry_in_folder(
        entries,
        &names,
        &DocId::new("Note/nota.md"),
        &LinkTarget::wiki(page),
        folder,
    )
}

/// UX-2801: `[[Capitolo 3]]` trova `Capitolo 3.pdf`, per nome o per path
/// senza estensione, come in Obsidian.
#[test]
fn a_name_without_extension_reaches_the_attachment_with_that_name() {
    let pdf = "Tesi/Capitolo 3 - Analisi della letteratura.pdf";
    let entries = BTreeMap::from([(DocId::new(pdf), asset(pdf))]);
    for page in [
        "Capitolo 3 - Analisi della letteratura",
        "capitolo 3 - analisi della letteratura",
        "Tesi/Capitolo 3 - Analisi della letteratura",
        "Capitolo 3 - Analisi della letteratura.pdf",
    ] {
        assert_eq!(
            resolve_bare(&entries, page, None),
            Some(DocId::new(pdf)),
            "{page}"
        );
    }
    // Un'estensione d'allegato scritta è presa sul serio, e una parte del
    // nome non basta.
    for page in [
        "Capitolo 3 - Analisi della letteratura.png",
        "Capitolo 3",
        "Analisi della letteratura",
    ] {
        assert_eq!(resolve_bare(&entries, page, None), None, "{page}");
    }
}

/// Fra allegati omonimi senza estensione vale la regola dei nomi: la
/// cartella degli allegati, poi il più vicino alla radice, poi l'ordine dei
/// path. Un file che si chiama proprio così vince su chi ci arriva togliendo
/// l'estensione, e un file ignoto non è un allegato.
#[test]
fn homonymous_attachments_without_extension_follow_the_naming_rule() {
    let entries = BTreeMap::from([
        (
            DocId::new("Archivio/Relazione.pdf"),
            asset("Archivio/Relazione.pdf"),
        ),
        (DocId::new("Relazione.png"), asset("Relazione.png")),
        (DocId::new("Relazione.pdf"), asset("Relazione.pdf")),
        (
            DocId::new("Allegati/Relazione.jpg"),
            asset("Allegati/Relazione.jpg"),
        ),
        (DocId::new("Note/LEGGIMI"), unknown("Note/LEGGIMI")),
        (DocId::new("LEGGIMI.pdf"), asset("LEGGIMI.pdf")),
        (DocId::new("dati.xyz"), unknown("dati.xyz")),
    ]);
    assert_eq!(
        resolve_bare(&entries, "Relazione", None),
        Some(DocId::new("Relazione.pdf"))
    );
    assert_eq!(
        resolve_bare(&entries, "Relazione", Some("Allegati")),
        Some(DocId::new("Allegati/Relazione.jpg"))
    );
    assert_eq!(
        resolve_bare(&entries, "Archivio/Relazione", Some("Allegati")),
        Some(DocId::new("Archivio/Relazione.pdf"))
    );
    assert_eq!(
        resolve_bare(&entries, "LEGGIMI", None),
        Some(DocId::new("Note/LEGGIMI"))
    );
    assert_eq!(resolve_bare(&entries, "dati", None), None);
}

/// Un path parziale trova l'allegato come trova una nota: è la coda del path a
/// confine di cartella, il path intero precede e fra omonimi vince il più
/// vicino alla radice.
#[test]
fn a_partial_path_reaches_the_attachment_at_a_folder_boundary() {
    let entries: BTreeMap<DocId, VaultEntry> = [
        "lavoro/atti/Bando.pdf",
        "lavoro/vecchi/atti/Bando.pdf",
        "lavoro/contratti/Bando.pdf",
        "atti/Verbale.pdf",
        "lavoro/atti/Verbale.pdf",
    ]
    .into_iter()
    .map(|path| (DocId::new(path), asset(path)))
    .collect();
    for (page, right) in [
        ("atti/Bando.pdf", Some("lavoro/atti/Bando.pdf")),
        ("Atti/bando", Some("lavoro/atti/Bando.pdf")),
        ("vecchi/atti/Bando", Some("lavoro/vecchi/atti/Bando.pdf")),
        ("atti/Verbale.pdf", Some("atti/Verbale.pdf")),
        ("atti/Verbale", Some("atti/Verbale.pdf")),
        ("tratti/Bando.pdf", None),
        ("tratti/Bando", None),
        ("atti/Bando.png", None),
        ("altro/Bando.pdf", None),
    ] {
        assert_eq!(
            resolve_bare(&entries, page, None),
            right.map(DocId::new),
            "{page}"
        );
    }
}

/// Un allegato tolto o rinominato non lascia la sua chiave senza estensione.
#[test]
fn a_removed_attachment_leaves_no_name_without_extension() {
    let mut names = EntryNames::default();
    let id = DocId::new("Tesi/Capitolo 3.pdf");
    names.insert_entry(&id, EntryKind::Asset);
    assert_eq!(
        names.named_without_extension("Capitolo 3", None),
        Some(id.clone())
    );
    names.insert_entry(&id, EntryKind::Unknown);
    assert_eq!(names.named_without_extension("Capitolo 3", None), None);
    names.insert_entry(&id, EntryKind::Asset);
    names.remove_entry(&id);
    assert_eq!(names.named_without_extension("Capitolo 3", None), None);
    assert_eq!(names.named_without_extension("Tesi/Capitolo 3", None), None);
}

#[test]
fn a_path_link_with_a_fragment_names_the_same_point_as_a_wikilink() {
    // Un `[t](Note/Doppia.md#...)` nomina lo stesso punto di `[[Doppia#...]]`:
    // il frammento si divide con `split_fragment` e `^` separa il blocco
    // come in `parse_wikilink_inner`. Senza frammento o con un punto che
    // non c'è più la risposta resta il documento con `at: None`.
    let registry = std::sync::Arc::new(crate::registry::FormatRegistry::new());
    let storage = std::sync::Arc::new(crate::storage::MemStorage::new());
    let machine = crate::settings::MachineSettings::in_memory();
    let settings = std::sync::Arc::new(std::sync::RwLock::new(
        crate::settings::SettingsStore::open(
            camino::Utf8Path::new("/vault"),
            storage.clone(),
            machine,
        ),
    ));
    let organization = crate::organization::OrganizationStore::in_memory();
    let drafts = std::sync::Arc::new(crate::drafts::Drafts::open(
        camino::Utf8Path::new("/vault"),
        storage,
    ));
    let mut index = CoreIndex::new(registry, settings, organization, drafts);
    let id = DocId::new("Note/Doppia.md");
    index.metas.insert(
        id.clone(),
        DocMeta {
            id: id.clone(),
            frontmatter: Frontmatter::default(),
            outline: vec![Heading {
                level: 1,
                text: "Il gatto".to_string(),
                slug: "il-gatto".to_string(),
                span: Span::new(0, 10),
                explicit_anchor: None,
            }],
            links: Vec::new(),
            anchors: vec![Anchor {
                id: "risveglio".to_string(),
                span: Span::new(11, 20),
                marker: Span::new(15, 20),
            }],
        },
    );
    index.set_entry(VaultEntry {
        id: id.clone(),
        kind: EntryKind::Document,
        size: 20,
        mtime: 1,
        fingerprint: Some(Revision::new("rev1")),
    });
    index.rebuild_graph();
    let wiki_section = index
        .resolve(
            &LinkTarget::Wiki {
                page: "Doppia".into(),
                heading: Some("Il gatto".into()),
                block: None,
            },
            None,
        )
        .expect("la nota c'è");
    let path_section = index
        .resolve(&LinkTarget::Path("Note/Doppia.md#Il%20gatto".into()), None)
        .expect("la nota c'è");
    assert_eq!(path_section.doc, wiki_section.doc);
    assert_eq!(path_section.at, wiki_section.at);
    assert_eq!(
        path_section.at.as_ref().and_then(|p| p.anchor.as_deref()),
        Some("il-gatto")
    );
    let wiki_block = index
        .resolve(
            &LinkTarget::Wiki {
                page: "Doppia".into(),
                heading: None,
                block: Some("risveglio".into()),
            },
            None,
        )
        .expect("la nota c'è");
    let path_block = index
        .resolve(&LinkTarget::Path("Note/Doppia.md#^risveglio".into()), None)
        .expect("la nota c'è");
    assert_eq!(path_block.at, wiki_block.at);
    assert_eq!(
        path_block.at.as_ref().and_then(|p| p.anchor.as_deref()),
        Some("risveglio")
    );
    let vanished = index
        .resolve(
            &LinkTarget::Path("Note/Doppia.md#mai-esistito".into()),
            None,
        )
        .expect("la nota c'è lo stesso");
    assert_eq!(vanished.doc, id);
    assert_eq!(vanished.at, None);
}

/// Le voci di una cartella si chiedono al suo tratto della mappa, non al
/// vault: chi lo chiede a ogni evento (il versioning, per la dimensione di
/// un file) pagava il vault intero ogni volta. I vicini di nome che non
/// stanno nella cartella restano fuori, e la radice resta tutto.
#[test]
fn the_entries_of_a_folder_cost_the_folder_not_the_vault() {
    let storage = Arc::new(crate::storage::MemStorage::new());
    let settings = Arc::new(std::sync::RwLock::new(
        crate::settings::SettingsStore::open(
            camino::Utf8Path::new("/vault"),
            storage.clone(),
            crate::settings::MachineSettings::in_memory(),
        ),
    ));
    let mut index = CoreIndex::new(
        Arc::new(crate::registry::FormatRegistry::new()),
        settings,
        crate::organization::OrganizationStore::in_memory(),
        Arc::new(crate::drafts::Drafts::open(
            camino::Utf8Path::new("/vault"),
            storage,
        )),
    );
    let entry = |path: &str| VaultEntry {
        id: DocId::new(path),
        kind: EntryKind::Asset,
        size: 1,
        mtime: 0,
        fingerprint: None,
    };
    const N: usize = 100_000;
    for i in 0..N {
        index.set_entry_from_scan(entry(&format!("archivio/{i}.png")));
    }
    for path in [
        "a b/x.png",
        "a-b/x.png",
        "a.png",
        "a/x.png",
        "a/y/z.png",
        "ab/x.png",
    ] {
        index.set_entry_from_scan(entry(path));
    }
    let ids = |index: &CoreIndex, scope: Option<FolderScope>| -> Vec<String> {
        let Ok(IndexResult::Entries(page)) = index.query(IndexQuery::Entries {
            of_kind: None,
            within: scope,
            page: None,
        }) else {
            panic!("il kernel serve l'anagrafe");
        };
        page.items.into_iter().map(|entry| entry.id.0).collect()
    };

    for _ in 0..N / 5 {
        assert_eq!(ids(&index, Some(FolderScope::direct("/a/"))), ["a/x.png"]);
    }
    assert_eq!(
        ids(
            &index,
            Some(FolderScope {
                path: "a".into(),
                descendants: true,
            })
        ),
        ["a/x.png", "a/y/z.png"]
    );
    assert_eq!(ids(&index, Some(FolderScope::direct(""))), ["a.png"]);
    assert_eq!(ids(&index, None).len(), N + 6);
}

#[test]
fn clearing_the_index_forgets_the_scan_and_the_instants() {
    let storage = Arc::new(crate::storage::MemStorage::new());
    let settings = Arc::new(std::sync::RwLock::new(
        crate::settings::SettingsStore::open(
            camino::Utf8Path::new("/vault"),
            storage.clone(),
            crate::settings::MachineSettings::in_memory(),
        ),
    ));
    let mut index = CoreIndex::new(
        Arc::new(crate::registry::FormatRegistry::new()),
        settings,
        crate::organization::OrganizationStore::in_memory(),
        Arc::new(crate::drafts::Drafts::open(
            camino::Utf8Path::new("/vault"),
            storage,
        )),
    );
    let id = DocId::new("foto.png");
    // Una voce osservata nel suo stesso istante, e la scansione finita.
    index.set_entry_observed(asset("foto.png"), 1);
    index.mark_scanned();
    assert!(index.anagrafe_complete());
    assert_eq!(index.observed_at(&id), Some(1));

    // Svuotato, l'indice non sa più quali file ci sono finché una scansione
    // non lo dice di nuovo, e non si porta dietro gli istanti delle voci che
    // non ha più.
    index.clear();
    assert!(
        !index.anagrafe_complete(),
        "un indice svuotato non ha finito nessuna scansione"
    );
    assert_eq!(index.observed_at(&id), None);
}

/// Un indice del core vuoto, coi tipi delle proprietà dichiarabili.
fn property_index() -> CoreIndex {
    let storage = Arc::new(crate::storage::MemStorage::new());
    let settings = Arc::new(std::sync::RwLock::new(
        crate::settings::SettingsStore::open(
            camino::Utf8Path::new("/vault"),
            storage.clone(),
            crate::settings::MachineSettings::in_memory(),
        ),
    ));
    settings
        .write()
        .unwrap()
        .declare("fub.core", &crate::properties::properties_settings())
        .unwrap();
    CoreIndex::new(
        Arc::new(crate::registry::FormatRegistry::new()),
        settings,
        crate::organization::OrganizationStore::in_memory(),
        Arc::new(crate::drafts::Drafts::open(
            camino::Utf8Path::new("/vault"),
            storage,
        )),
    )
}

fn note_with(path: &str, frontmatter: serde_json::Value) -> DocumentModel {
    let mut doc = DocumentModel::empty(DocId::new(path));
    doc.frontmatter = Frontmatter(frontmatter.as_object().unwrap().clone());
    doc
}

/// Le note che la foglia `fub:property-link` trova, in ordine.
fn property_linked(index: &CoreIndex, doc: &str, key: Option<&str>) -> Vec<String> {
    use fub_abi::query::{PropertyLinkPredicate, QueryExpr};
    use fub_abi::traits::Excerpts;
    let leaf = PropertyLinkPredicate {
        targets: vec![DocId::new(doc)],
        key: key.map(str::to_string),
    };
    let IndexResult::Documents(rows) = index
        .query(IndexQuery::Documents {
            matching: QueryExpr::of(leaf.into_predicate()),
            sort: None,
            select: PropertySelect::None,
            page: None,
            excerpts: Excerpts::Omit,
        })
        .unwrap()
    else {
        panic!("documents response");
    };
    rows.items
        .into_iter()
        .map(|row| row.doc.as_str().to_string())
        .collect()
}

/// #503/#479: la foglia dei link nelle proprietà trova chi nomina la nota
/// per nome, per percorso dalla radice e parziale, per alias e in un elenco;
/// non un link rotto né un `[[…]]` dentro altro testo; la nota che nomina
/// sé stessa sì. Con la chiave, solo quella chiave.
#[test]
fn the_property_link_leaf_finds_who_names_a_note_in_the_frontmatter() {
    let mut index = property_index();
    index.on_documents_indexed(&[
        note_with(
            "Area/Progetti/Scorte.md",
            serde_json::json!({"aliases": ["Magazzino"], "se": "[[Scorte]]"}),
        ),
        note_with(
            "Riunioni/v1.md",
            serde_json::json!({"progetto": "[[Scorte]]"}),
        ),
        note_with(
            "Riunioni/v2.md",
            serde_json::json!({"progetto": "[[Area/Progetti/Scorte|Scorte]]"}),
        ),
        note_with(
            "Riunioni/v3.md",
            serde_json::json!({"progetto": "[[Progetti/Scorte]]"}),
        ),
        note_with(
            "Altro/v4.md",
            serde_json::json!({"rif": ["[[Altro]]", "[[Scorte#Uno]]"]}),
        ),
        note_with("v5.md", serde_json::json!({"progetto": "[[Magazzino]]"})),
        note_with("v6.md", serde_json::json!({"progetto": "[[Inesistente]]"})),
        note_with("v7.md", serde_json::json!({"progetto": "vedi [[Scorte]]"})),
        note_with("v8.md", serde_json::json!({"titolo": "Scorte"})),
    ]);

    assert_eq!(
        property_linked(&index, "Area/Progetti/Scorte.md", None),
        [
            "Altro/v4.md",
            "Area/Progetti/Scorte.md",
            "Riunioni/v1.md",
            "Riunioni/v2.md",
            "Riunioni/v3.md",
            "v5.md",
        ]
    );
    assert_eq!(
        property_linked(&index, "Area/Progetti/Scorte.md", Some("progetto")),
        [
            "Riunioni/v1.md",
            "Riunioni/v2.md",
            "Riunioni/v3.md",
            "v5.md"
        ]
    );
    assert!(property_linked(&index, "Riunioni/v1.md", None).is_empty());

    // Più bersagli in una domanda: chi nomina l'uno o l'altro.
    let IndexResult::Documents(rows) = index
        .query(IndexQuery::Documents {
            matching: fub_abi::query::QueryExpr::of(
                fub_abi::query::PropertyLinkPredicate {
                    targets: vec![DocId::new("Altro.md"), DocId::new("Riunioni/v1.md")],
                    key: None,
                }
                .into_predicate(),
            ),
            sort: None,
            select: PropertySelect::None,
            page: None,
            excerpts: fub_abi::traits::Excerpts::Omit,
        })
        .unwrap()
    else {
        panic!("documents response");
    };
    assert!(rows.items.is_empty());
    index.on_documents_indexed(&[note_with("Altro.md", serde_json::json!({}))]);
    let IndexResult::Documents(rows) = index
        .query(IndexQuery::Documents {
            matching: fub_abi::query::QueryExpr::of(
                fub_abi::query::PropertyLinkPredicate {
                    targets: vec![
                        DocId::new("Altro.md"),
                        DocId::new("Area/Progetti/Scorte.md"),
                    ],
                    key: Some("rif".into()),
                }
                .into_predicate(),
            ),
            sort: None,
            select: PropertySelect::None,
            page: None,
            excerpts: fub_abi::traits::Excerpts::Omit,
        })
        .unwrap()
    else {
        panic!("documents response");
    };
    assert_eq!(
        rows.items
            .iter()
            .map(|r| r.doc.as_str())
            .collect::<Vec<_>>(),
        ["Altro/v4.md"]
    );

    // Un payload che non è la foglia è un errore di chi chiede.
    let error = index
        .predicate(&QueryPredicate::Custom {
            ns: fub_abi::query::PROPERTY_LINK_PREDICATE_NS.into(),
            predicate: serde_json::json!({"targets": ["a.md"], "chiave": "x"}),
        })
        .unwrap_err();
    assert!(matches!(error, PluginError::BadArgs(_)), "{error:?}");
}

/// La risposta segue le scritture senza un secondo stato: spostata la nota,
/// il nome vecchio non porta più a lei e il percorso parziale nemmeno; la
/// nota spostata la trova chi la nomina per alias, che viaggia con lei.
#[test]
fn the_property_link_leaf_follows_a_rename() {
    let mut index = property_index();
    index.on_documents_indexed(&[
        note_with(
            "Area/Progetti/Scorte.md",
            serde_json::json!({"aliases": ["Magazzino"]}),
        ),
        note_with("v1.md", serde_json::json!({"progetto": "[[Scorte]]"})),
        note_with(
            "v2.md",
            serde_json::json!({"progetto": "[[Progetti/Scorte]]"}),
        ),
        note_with("v3.md", serde_json::json!({"progetto": "[[Magazzino]]"})),
    ]);
    assert_eq!(
        property_linked(&index, "Area/Progetti/Scorte.md", None),
        ["v1.md", "v2.md", "v3.md"]
    );

    index.on_documents_removed(&[DocId::new("Area/Progetti/Scorte.md")]);
    index.on_documents_indexed(&[note_with(
        "Area/Archivio/Ferramenta.md",
        serde_json::json!({"aliases": ["Magazzino"]}),
    )]);
    assert!(property_linked(&index, "Area/Progetti/Scorte.md", None).is_empty());
    assert_eq!(
        property_linked(&index, "Area/Archivio/Ferramenta.md", None),
        ["v3.md"]
    );
}

/// Il registro non cambia che cosa è un link della proprietà: una Relazione
/// lo è, e un `[[…]]` solo in una chiave dichiarata Testo lo resta (una
/// rinomina deve poterlo riscrivere). La chiave restringe.
#[test]
fn the_property_link_leaf_reads_the_declared_types() {
    let mut index = property_index();
    index
        .settings
        .write()
        .unwrap()
        .set(
            crate::properties::TYPES,
            SettingValue::Text(
                r#"{"version":1,"types":{"libri":"relation","nota":"text"}}"#.into(),
            ),
        )
        .unwrap();
    index.on_documents_indexed(&[
        note_with("Libri/Dune.md", serde_json::json!({})),
        note_with(
            "a.md",
            serde_json::json!({"libri": ["[[Dune]]", "a parole"]}),
        ),
        note_with("b.md", serde_json::json!({"nota": "[[Dune]]"})),
    ]);
    assert_eq!(
        property_linked(&index, "Libri/Dune.md", Some("libri")),
        ["a.md"]
    );
    assert_eq!(
        property_linked(&index, "Libri/Dune.md", None),
        ["a.md", "b.md"]
    );
}

/// L'anagrafe di una riapertura ferma si scopre già scritta confrontando i
/// metadati al loro posto (#524): il confronto deve dire «diverso» per ogni
/// campo che `stored_metadata` scriverebbe diverso, tag compresi, o una
/// sessione lascerebbe sul disco metadati più vecchi di quelli veri.
#[test]
fn the_metadata_comparison_sees_every_field_the_registry_writes() {
    let mut index = property_index();
    let id = DocId::new("nota.md");
    let other = DocId::new("altra.md");
    let stored = crate::entries::StoredMeta {
        frontmatter: Frontmatter(
            serde_json::json!({"tipo": "progetto"})
                .as_object()
                .unwrap()
                .clone(),
        ),
        outline: Vec::new(),
        links: Vec::new(),
        anchors: Vec::new(),
        tags: vec!["#Rust".to_string(), "#casa".to_string()],
    };
    index.restore(&id, stored);
    // Le grafie tornano nell'ordine delle chiavi canoniche: il riferimento è
    // ciò che l'anagrafe scriverebbe.
    let stored = index.stored_metadata(&id).unwrap();
    assert_eq!(stored.tags, ["#casa", "#Rust"]);
    assert!(index.stores_metadata_as(&id, Some(&stored)));
    assert!(
        !index.stores_metadata_as(&id, None),
        "a row without metadata"
    );
    assert!(
        index.stores_metadata_as(&other, None),
        "nothing known, nothing written"
    );
    assert!(!index.stores_metadata_as(&other, Some(&stored)));

    let mut changed = stored.clone();
    changed.frontmatter = Frontmatter(serde_json::Map::new());
    assert!(
        !index.stores_metadata_as(&id, Some(&changed)),
        "frontmatter"
    );
    for tags in [
        vec!["#casa".to_string()],
        vec!["#Rust".to_string(), "#casa".to_string()],
        vec!["#casa".to_string(), "#rust".to_string()],
        vec![
            "#casa".to_string(),
            "#Rust".to_string(),
            "#orto".to_string(),
        ],
        Vec::new(),
    ] {
        let mut changed = stored.clone();
        changed.tags = tags.clone();
        assert!(
            !index.stores_metadata_as(&id, Some(&changed)),
            "tags {tags:?}"
        );
    }
}

/// I rifiuti di `path:` e `file:` sono chiavi del catalogo dell'indice, che il
/// `Workspace` risolve nella lingua di chi guarda: mai una frase inglese fissa.
#[test]
fn path_and_extension_refusals_are_keys_spoken_in_italian() {
    use fub_abi::locale::Locale;
    use fub_abi::text::Strings;

    let key_of = |result: Result<_, PluginError>| match result {
        Err(PluginError::BadArgs(text)) => text
            .as_message()
            .map(|m| m.key.clone())
            .unwrap_or_else(|| panic!("attesa una chiave, trovato il letterale {text:?}")),
        Err(other) => panic!("atteso BadArgs, trovato {other:?}"),
        Ok(_) => panic!("atteso un rifiuto"),
    };
    assert!(
        path_glob(&"a".repeat(256)).is_ok(),
        "256 byte passano ancora"
    );
    let refused = key_of(path_glob(&"a".repeat(257)).map(|_| ()));
    assert_eq!(refused, super::super::catalog::PATH_GLOB_TOO_LONG);

    let catalogs = super::super::catalog::catalog();
    let italian = Locale {
        language: "it-IT".into(),
        ..Locale::default()
    };
    let said = Strings::new(&catalogs, "it", &italian).render(&Text::key(refused));
    assert!(
        said.starts_with("Il percorso cercato è troppo lungo"),
        "{said}"
    );
    for catalog in &catalogs {
        for key in [
            super::super::catalog::PATH_GLOB_TOO_LONG,
            super::super::catalog::EXTENSION_INVALID,
        ] {
            assert!(
                catalog.entries.contains_key(key),
                "{key} in {}",
                catalog.locale
            );
        }
    }
}

/// I testi di partenza dei link valgono per la nota com'era dopo la rinomina:
/// una scrittura o la sua scomparsa li tolgono, e non restano ad accumularsi.
#[test]
fn a_note_that_changes_or_goes_leaves_no_link_text_behind() {
    use crate::index::core::{DocTexts, LinkState, Renamed};

    let storage = Arc::new(crate::storage::MemStorage::new());
    let root = camino::Utf8Path::new("/vault");
    let mut index = CoreIndex::new(
        Arc::new(crate::registry::FormatRegistry::new()),
        Arc::new(std::sync::RwLock::new(
            crate::settings::SettingsStore::open(
                root,
                storage.clone(),
                crate::settings::MachineSettings::in_memory(),
            ),
        )),
        crate::organization::OrganizationStore::in_memory(),
        Arc::new(crate::drafts::Drafts::open(root, storage)),
    );
    let note = DocId::new("a.md");
    let entry = |text: &str| VaultEntry {
        id: note.clone(),
        kind: EntryKind::Document,
        size: text.len() as u64,
        mtime: 0,
        fingerprint: Some(Revision::of(text)),
    };
    let remember = |index: &mut CoreIndex| {
        index.set_entry(entry("dopo"));
        let broken = Some(Renamed {
            from: DocId::new("x.png"),
            to: DocId::new("y.png"),
        });
        let state = LinkState {
            original: None,
            broken,
        };
        let texts = DocTexts::new(Revision::of("dopo"), [("y.png".to_string(), state)]);
        index.remember_link_texts(note.clone(), Some(texts));
        assert_eq!(index.remembered_link_texts(), 1);
    };

    remember(&mut index);
    index.set_entry(entry("dopo"));
    assert!(index.link_texts_of(&note).is_some(), "la nota è la stessa");
    index.set_entry(entry("scritta a mano"));
    assert_eq!(index.remembered_link_texts(), 0);
    remember(&mut index);
    index.remove_entry(&note);
    assert_eq!(index.remembered_link_texts(), 0);
}
