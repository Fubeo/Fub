//! La feature `draw` (ADR 0203), accesa e spenta, sul montaggio di produzione.
//!
//! Spenta, che è il `default`, un `.svg` resta un allegato: nessun formato lo
//! rivendica, la shell lo apre come testo col profilo `svg` e lo salva come
//! byte. Accesa, il provider `svg` lo rivendica e il file diventa un
//! documento. Un `.svgz` resta di specie sconosciuta nei due casi: è
//! compresso, e nessuna tabella gli dà un MIME. Il Markdown non cambia.
//!
//! Lo stesso vale per le annotazioni di un PDF, `<nome>.pdf.fubann`: spenta,
//! il file è di specie sconosciuta come ogni estensione senza formato né
//! MIME; accesa, il provider `fubann` lo rivendica e il PDF accanto prende un
//! backlink.
//!
//! Accesa, il vault ha anche le impostazioni dell'editor dei disegni; spenta,
//! le chiavi non ci sono. La cartella delle librerie di simboli
//! (`draw.symbols`), il livello d'interfaccia (`draw.level`) e le parti del
//! Personalizzato (`draw.custom`) non ci sono più in nessuno dei due casi
//! (decisione 0231), e il valore che un vault ne porta resta nel file senza
//! che nessuno lo legga.
//!
//! Lo stesso file si compila nei due giri della CI: `cargo test --workspace`
//! prova il ramo spento, `cargo test -p fub-host --features draw` quello acceso.

use std::sync::Arc;

use camino::{Utf8Path, Utf8PathBuf};
use fub_abi::model::DocId;
use fub_abi::settings::SettingValue;
use fub_abi::traits::{EntryKind, IndexQuery, IndexResult, Page};
use fub_kernel::{MachineSettings, SystemLocale, ViewStates};

const DRAWING: &str = concat!(
    r#"<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" viewBox="0 0 100 100" width="100" height="100">"#,
    "\n  <title>Schizzo</title>\n",
    r#"  <a href="nota.md"><text x="1" y="2">vai alla nota</text></a>"#,
    "\n</svg>\n",
);

/// Le annotazioni di `Bando.pdf`: una nota sulla prima pagina.
const ANNOTATIONS: &str = concat!(
    r#"<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" fub:annotates="Bando.pdf" fub:pages="2">"#,
    "\n  <title>Revisione</title>\n",
    r#"  <g fub:page="1"><text x="10" y="20" fub:note="Il corpo della nota">vista</text></g>"#,
    "\n</svg>\n",
);

fn mounted(root: &Utf8Path) -> fub_host::mount::Mounted {
    let mut mounted = fub_host::mount::mount(
        root,
        MachineSettings::in_memory(),
        ViewStates::in_memory(),
        Arc::new(SystemLocale::default()),
        &fub_kernel::log::Levels::default(),
    )
    .expect("il vault si monta");
    mounted.workspace.reindex().expect("il vault si indicizza");
    mounted
}

fn kind_of(ws: &fub_kernel::Workspace, id: &str) -> EntryKind {
    let Ok(IndexResult::Entries(entries)) = ws.query_index(IndexQuery::Entries {
        of_kind: None,
        within: None,
        page: Some(Page::first(100)),
    }) else {
        panic!("l'anagrafe risponde")
    };
    entries
        .items
        .iter()
        .find(|entry| entry.id.as_str() == id)
        .unwrap_or_else(|| panic!("{id} non è nell'anagrafe"))
        .kind
}

/// Chi punta a `target`, anche se è un allegato: la domanda del pannello dei
/// backlink.
fn referrers(ws: &fub_kernel::Workspace, target: &str) -> Vec<DocId> {
    let Ok(IndexResult::Backlinks(found)) = ws.query_index(IndexQuery::Backlinks {
        target: DocId::new(target),
        page: None,
    }) else {
        panic!("i backlink rispondono")
    };
    found.items.into_iter().map(|link| link.source).collect()
}

#[test]
fn an_svg_is_a_document_only_with_the_draw_feature() {
    let dir = tempfile::tempdir().unwrap();
    let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).unwrap();
    std::fs::write(root.join("schizzo.svg"), DRAWING).unwrap();
    std::fs::write(root.join("nota.md"), "# Nota\n\nCorpo.\n").unwrap();
    // L'intestazione di gzip: un `.svgz` non è testo.
    std::fs::write(root.join("schizzo.svgz"), [0x1f, 0x8b, 0x08, 0x00]).unwrap();
    let mounted = mounted(&root);
    let ws = &mounted.workspace;
    let drawing = DocId::new("schizzo.svg");

    assert_eq!(kind_of(ws, "nota.md"), EntryKind::Document);
    assert_eq!(kind_of(ws, "schizzo.svgz"), EntryKind::Unknown);
    assert_eq!(ws.format_of(&DocId::new("schizzo.svgz")), None);

    #[cfg(not(feature = "draw"))]
    {
        assert_eq!(kind_of(ws, "schizzo.svg"), EntryKind::Asset);
        assert_eq!(ws.format_of(&drawing), None);
        assert!(!ws.extensions().iter().any(|ext| ext == "svg"));
        assert!(!ws.documents().contains(&drawing));
        // Un allegato non porta collegamenti: la nota non ha backlink.
        assert!(ws.backlinks(&DocId::new("nota.md")).is_empty());
    }

    #[cfg(feature = "draw")]
    {
        assert_eq!(kind_of(ws, "schizzo.svg"), EntryKind::Document);
        let format = ws.format_of(&drawing).expect("il formato svg");
        assert_eq!(format.descriptor.id, fub_format_svg::FORMAT_ID);
        assert_eq!(format.descriptor.name, "Disegno SVG");
        assert!(ws.extensions().iter().any(|ext| ext == "svg"));
        assert!(ws.documents().contains(&drawing));
        let backlinks = ws.backlinks(&DocId::new("nota.md"));
        assert_eq!(backlinks.len(), 1);
        assert_eq!(backlinks[0].source, drawing);
    }

    // Il sorgente è quello del disco in tutti e due i casi.
    assert_eq!(ws.read_source(&drawing).unwrap(), DRAWING);
}

#[test]
fn annotations_are_a_document_only_with_the_draw_feature() {
    let dir = tempfile::tempdir().unwrap();
    let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).unwrap();
    std::fs::write(root.join("Bando.pdf"), b"%PDF-1.7\n").unwrap();
    std::fs::write(root.join("Bando.pdf.fubann"), ANNOTATIONS).unwrap();
    let mounted = mounted(&root);
    let ws = &mounted.workspace;
    let annotations = DocId::new("Bando.pdf.fubann");

    assert_eq!(kind_of(ws, "Bando.pdf"), EntryKind::Asset);

    #[cfg(not(feature = "draw"))]
    {
        assert_eq!(kind_of(ws, "Bando.pdf.fubann"), EntryKind::Unknown);
        assert_eq!(ws.format_of(&annotations), None);
        assert!(!ws.extensions().iter().any(|ext| ext == "fubann"));
        assert!(!ws.documents().contains(&annotations));
        assert!(referrers(ws, "Bando.pdf").is_empty());
    }

    #[cfg(feature = "draw")]
    {
        assert_eq!(kind_of(ws, "Bando.pdf.fubann"), EntryKind::Document);
        let format = ws.format_of(&annotations).expect("il formato fubann");
        assert_eq!(format.descriptor.id, fub_format_svg::ANNOTATIONS_FORMAT_ID);
        assert!(ws.extensions().iter().any(|ext| ext == "fubann"));
        assert!(ws.documents().contains(&annotations));
        assert_eq!(referrers(ws, "Bando.pdf"), [DocId::new("Bando.pdf.fubann")]);
    }

    assert_eq!(ws.read_source(&annotations).unwrap(), ANNOTATIONS);
}

#[test]
fn the_settings_of_an_older_vault_stay_in_the_file_unread() {
    let dir = tempfile::tempdir().unwrap();
    let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).unwrap();
    std::fs::create_dir_all(root.join(".fub")).unwrap();
    let file = root.join(".fub").join("settings.json");
    std::fs::write(
        &file,
        serde_json::json!({"version": 1, "values": {
            "draw.symbols": "Simboli",
            "draw.level": "essential",
            "draw.custom": ["pen", "layers"],
        }})
        .to_string(),
    )
    .unwrap();
    let mut mounted = mounted(&root);
    let ws = &mut mounted.workspace;

    // Nessuno le dichiara: non si leggono e non si scrivono.
    for key in ["draw.symbols", "draw.level", "draw.custom"] {
        assert!(ws.setting(key).is_err(), "{key}");
        assert!(
            ws.set_setting(key, SettingValue::Text("Altro".into()))
                .is_err(),
            "{key}"
        );
    }
    // Il vault le porta ancora, com'erano, anche dopo che un'altra chiave si
    // scrive.
    #[cfg(feature = "draw")]
    ws.set_setting("draw.templates", SettingValue::Text("Modelli".into()))
        .unwrap();
    let written: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(&file).unwrap()).unwrap();
    assert_eq!(written["values"]["draw.symbols"], "Simboli", "{written}");
    assert_eq!(written["values"]["draw.level"], "essential", "{written}");
    assert_eq!(
        written["values"]["draw.custom"],
        serde_json::json!(["pen", "layers"]),
        "{written}"
    );
}

#[test]
fn the_drawing_settings_exist_only_with_the_draw_feature() {
    let dir = tempfile::tempdir().unwrap();
    let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).unwrap();
    std::fs::write(root.join("schizzo.svg"), DRAWING).unwrap();
    let mut mounted = mounted(&root);
    let ws = &mut mounted.workspace;

    #[cfg(not(feature = "draw"))]
    {
        for key in [
            "draw.workspace",
            "draw.workspaces",
            "draw.toolbar",
            "draw.templates",
            "draw.suggestions",
        ] {
            assert!(ws.setting(key).is_err(), "{key}");
        }
        assert!(ws
            .set_setting("draw.suggestions", SettingValue::Toggle(false))
            .is_err());
    }

    #[cfg(feature = "draw")]
    {
        use fub_abi::settings::SettingScope;
        let text = |value: &str| SettingValue::Text(value.into());
        let Ok(IndexResult::Settings(entries)) = ws.query_index(IndexQuery::Settings {
            plugin: Some(fub_features::DRAW_ID.into()),
        }) else {
            panic!("le impostazioni dei disegni rispondono")
        };
        // Il bundle porta anche le chiavi sintetiche dei permessi e delle
        // scorciatoie: qui contano le sue.
        let keys: Vec<_> = entries
            .iter()
            .map(|entry| entry.spec.key.as_str())
            .filter(|key| key.starts_with("draw."))
            .collect();
        assert_eq!(
            keys,
            [
                "draw.workspace",
                "draw.workspaces",
                "draw.toolbar",
                "draw.templates",
                "draw.suggestions",
                "draw.keys",
                "draw.motore",
                "draw.excalidraw-stroke"
            ]
        );
        let entry = |key: &str| entries.iter().find(|entry| entry.spec.key == key).unwrap();
        // I valori di serie.
        assert_eq!(entry("draw.workspace").value, text("full"));
        assert_eq!(entry("draw.workspaces").value, SettingValue::List(vec![]));
        assert_eq!(entry("draw.toolbar").value, SettingValue::List(vec![]));
        assert_eq!(entry("draw.templates").value, text("Templates"));
        assert_eq!(entry("draw.suggestions").value, SettingValue::Toggle(true));
        assert_eq!(entry("draw.excalidraw-stroke").value, text("hand"));
        // Il vault le porta con sé, la macchina i suggerimenti.
        assert_eq!(entry("draw.workspace").spec.scope, SettingScope::Vault);
        assert_eq!(entry("draw.workspaces").spec.scope, SettingScope::Vault);
        assert_eq!(entry("draw.toolbar").spec.scope, SettingScope::Vault);
        assert_eq!(entry("draw.templates").spec.scope, SettingScope::Vault);
        assert_eq!(entry("draw.suggestions").spec.scope, SettingScope::Machine);

        // La casella «Non mostrare più suggerimenti» scrive la chiave.
        ws.set_setting("draw.suggestions", SettingValue::Toggle(false))
            .expect("i suggerimenti si spengono dall'interfaccia");
        assert_eq!(
            ws.setting("draw.suggestions").unwrap(),
            SettingValue::Toggle(false)
        );
        ws.set_setting("draw.suggestions", SettingValue::Toggle(true))
            .expect("e si riaccendono");
        assert_eq!(
            ws.setting("draw.suggestions").unwrap(),
            SettingValue::Toggle(true)
        );
        assert!(ws.set_setting("draw.suggestions", text("no")).is_err());

        // Lo spazio di lavoro è un id di testo: uno di serie, uno del Completo
        // o uno salvato. Un id che nessuno conosce si scrive lo stesso (lo legge
        // il client, che lo tratta come Completo), perché uno spazio salvato non
        // è una scelta che lo schema conosce.
        ws.set_setting("draw.workspace", text("simple")).unwrap();
        assert_eq!(ws.setting("draw.workspace").unwrap(), text("simple"));
        ws.set_setting("draw.workspace", text("automazione"))
            .unwrap();
        assert_eq!(ws.setting("draw.workspace").unwrap(), text("automazione"));
        ws.set_setting("draw.workspace", text("full")).unwrap();
        // Gli spazi salvati sono un elenco di voci JSON, ciascuna con la sua
        // versione: il vault le porta come sono.
        let saved = SettingValue::List(vec![r#"{"v":1,"id":"mio","nome":"Mio"}"#.into()]);
        ws.set_setting("draw.workspaces", saved.clone()).unwrap();
        assert_eq!(ws.setting("draw.workspaces").unwrap(), saved);
        // La colonna è un elenco.
        let column = SettingValue::List(vec!["pen".into(), "select".into()]);
        ws.set_setting("draw.toolbar", column.clone()).unwrap();
        assert_eq!(ws.setting("draw.toolbar").unwrap(), column);

        // La cartella è un testo.
        ws.set_setting("draw.templates", text("Modelli")).unwrap();
        assert_eq!(ws.setting("draw.templates").unwrap(), text("Modelli"));

        let written = std::fs::read_to_string(root.join(".fub").join("settings.json")).unwrap();
        for key in [
            "draw.workspace",
            "draw.workspaces",
            "draw.toolbar",
            "draw.templates",
        ] {
            assert!(written.contains(&format!("\"{key}\"")), "{key}: {written}");
        }
        // I suggerimenti sono della macchina: non entrano nel file del vault.
        assert!(!written.contains("draw.suggestions"), "{written}");
    }

    // Le impostazioni non toccano i disegni.
    assert_eq!(
        std::fs::read_to_string(root.join("schizzo.svg")).unwrap(),
        DRAWING
    );
}
