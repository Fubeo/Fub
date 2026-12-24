// Il banco di questa feature vive con lei: senza la cargo feature `backlinks`
// (§16.3) il modulo non è compilato, e un test che lo nomina non avrebbe un
// soggetto.
#![cfg(feature = "backlinks")]
//! Il pannello backlink end-to-end **attraverso il kernel vero**: vault su
//! disco, provider markdown vero, grafo vero, `KernelHost` vero.
//!
//! È la prova che il dogfooding non è finto. La `BacklinksView` non riceve
//! nulla dall'app: `render_view` le presta un `HostApi` del kernel, e da lì la
//! view chiede il documento attivo ([`Workspace::set_active_document`]) e i suoi
//! backlink ([`HostQuery::query_index`] → grafo). Il click torna dal kernel come
//! `view_action` e la view risponde [`ViewUpdate::Navigate`]. Ogni pezzo del
//! giro passa dal contratto, esattamente come dovrà passarci un plugin WASM.

use camino::Utf8PathBuf;
use fub_abi::model::DocId;
use fub_abi::traits::ViewInstance;
use fub_abi::ui::{ActionRef, UiAction, UiKind, UiNode, ViewUpdate};
use fub_features::{BacklinksView, BACKLINKS_ID, BACKLINKS_VIEW};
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
        let path = self.root.join(rel);
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).unwrap();
        }
        std::fs::write(path, body).unwrap();
    }

    /// Apre il vault come l'app: registry markdown + la `BacklinksView`
    /// registrata come provider fidato, poi `reindex` per costruire il grafo.
    fn open(&self) -> Workspace {
        let mut registry = FormatRegistry::new();
        registry
            .register(MarkdownProvider::boxed())
            .expect("nessun conflitto di estensioni");
        let mut ws = Workspace::new(&self.root, registry).expect("l'apertura del vault riesce");
        // I plugin di prova si dichiarano prima di registrare (§7.3): il
        // kernel non presta capacità a una stringa.
        ws.register_core_feature(BACKLINKS_ID, BACKLINKS_ID)
            .expect("dichiarato");
        ws.register_view_provider(BACKLINKS_ID, Box::new(BacklinksView))
            .expect("registrato");
        ws.reindex().expect("reindex");
        ws
    }
}

/// I titoli delle voci della lista di backlink, in ordine, estratti dall'albero
/// `UiNode` reso dalla view. Un albero senza lista (segnaposto) → vuoto.
fn backlink_titles(tree: &UiNode) -> Vec<String> {
    fn list_items(node: &UiNode) -> Vec<String> {
        match &node.kind {
            UiKind::List { items } => items
                .iter()
                .filter_map(|the| match &the.kind {
                    UiKind::ListItem { title, .. } => Some(title.to_string()),
                    _ => None,
                })
                .collect(),
            UiKind::Stack { children, .. } | UiKind::Section { children, .. } => {
                children.iter().flat_map(list_items).collect()
            }
            _ => Vec::new(),
        }
    }
    list_items(tree)
}

/// L'azione della prima voce di backlink — id **e payload**: è ciò che il
/// frontend rimanda al provider su un click, e dal §2.7 sono due cose.
fn first_action(tree: &UiNode) -> ActionRef {
    fn find(node: &UiNode) -> Option<ActionRef> {
        match &node.kind {
            UiKind::ListItem {
                action: Some(a), ..
            } => Some(a.clone()),
            UiKind::Stack { children, .. } | UiKind::Section { children, .. } => {
                children.iter().find_map(find)
            }
            UiKind::List { items } => items.iter().find_map(find),
            _ => None,
        }
    }
    find(tree).expect("una voce di backlink con azione")
}

#[test]
fn the_view_reads_active_doc_and_backlinks_from_the_kernel_host() {
    let vault = Vault::new();
    // Due note che linkano a Target, una che non c'entra.
    vault.put("Target.md", "# Target\n");
    vault.put("Uno.md", "vedi [[Target]]\n");
    vault.put("sub/Due.md", "anche qui [[Target]]\n");
    vault.put("Estranea.md", "nessun link\n");
    let ws = vault.open();

    // Nessun documento attivo: la view è un segnaposto, non un errore.
    let tree = ws
        .render_view(&ViewInstance::only(BACKLINKS_VIEW))
        .expect("render senza attivo");
    assert!(backlink_titles(&tree).is_empty());

    // La shell attiva Target: ora la view mostra i suoi due backlink, presi dal
    // grafo del kernel via HostQuery::query_index — non passati dall'app.
    ws.set_active_document(Some(DocId::new("Target.md")));
    let tree = ws
        .render_view(&ViewInstance::only(BACKLINKS_VIEW))
        .expect("render con attivo");
    let mut titles = backlink_titles(&tree);
    titles.sort();
    assert_eq!(titles, vec!["Due".to_string(), "Uno".to_string()]);
}

#[test]
fn clicking_a_backlink_routes_navigate_back_through_the_kernel() {
    let vault = Vault::new();
    vault.put("Target.md", "# Target\n");
    vault.put("Uno.md", "vedi [[Target]]\n");
    let mut ws = vault.open();
    ws.set_active_document(Some(DocId::new("Target.md")));

    let tree = ws
        .render_view(&ViewInstance::only(BACKLINKS_VIEW))
        .expect("render");
    let action = first_action(&tree);

    // L'azione torna al provider dal kernel (view_action) e produce un Navigate
    // verso la sorgente — il giro che il frontend chiude aprendo quel documento.
    let update = ws
        .view_action(
            &ViewInstance::only(BACKLINKS_VIEW),
            UiAction {
                action: action.action,
                payload: action.payload,
                fields: Vec::new(),
            },
        )
        .expect("view_action");
    assert_eq!(
        update,
        ViewUpdate::Navigate {
            doc_id: "Uno.md".to_string()
        }
    );
}

#[test]
fn outbound_mentions_find_aliases_read_from_the_kernel_index() {
    let vault = Vault::new();
    vault.put("Diario.md", "oggi il Capo è passato da Roma\n");
    vault.put("Mario Rossi.md", "---\naliases: [Capo]\n---\n# Mario\n");
    vault.put("Città.md", "---\nalias: Roma\n---\n");
    vault.put("Estranea.md", "---\naliases: [Milano]\n---\n");
    let ws = vault.open();
    ws.set_active_document(Some(DocId::new("Diario.md")));

    // Gli alias vengono dall'indice, non dal modello di ogni candidata: le
    // due forme (`aliases` in elenco, `alias` testo) arrivano entrambe.
    let tree = ws
        .render_view(&ViewInstance::only(BACKLINKS_VIEW))
        .expect("render con attivo");
    let json = serde_json::to_string(&tree).unwrap();
    assert!(json.contains("Mario Rossi.md"), "{json}");
    assert!(json.contains("Città.md"), "{json}");
    assert!(!json.contains("Estranea.md"), "{json}");
}

/// Il banco monta il pannello senza la ricerca: nessuno valuta il testo, e le
/// menzioni non collegate entranti lo dicono invece di presentarsi come un
/// guasto. Il resto del pannello risponde.
#[test]
fn unlinked_mentions_without_search_say_so_instead_of_failing() {
    let vault = Vault::new();
    vault.put("Target.md", "# Target\n");
    vault.put("Uno.md", "vedi [[Target]]\n");
    vault.put("Due.md", "parla di Target senza link\n");
    let ws = vault.open();
    ws.set_active_document(Some(DocId::new("Target.md")));

    let tree = ws
        .render_view(&ViewInstance::only(BACKLINKS_VIEW))
        .expect("render con attivo");
    let json = serde_json::to_string(&tree).unwrap();
    assert!(json.contains("mentions_need_search"), "{json}");
    assert_eq!(backlink_titles(&tree), vec!["Uno".to_string()]);
    fn failed(node: &UiNode) -> bool {
        matches!(node.kind, UiKind::Failed { .. }) || node.children().into_iter().any(failed)
    }
    assert!(!failed(&tree), "{json}");
}

/// Le azioni «Collega» dell'albero, con il loro payload.
fn convert_actions(tree: &UiNode) -> Vec<serde_json::Value> {
    fn walk(value: &serde_json::Value, out: &mut Vec<serde_json::Value>) {
        match value {
            serde_json::Value::Object(map) => {
                if map.get("action").and_then(|a| a.as_str()) == Some("convert_to_link") {
                    out.push(map.get("payload").cloned().unwrap_or_default());
                }
                map.values().for_each(|v| walk(v, out));
            }
            serde_json::Value::Array(items) => items.iter().for_each(|v| walk(v, out)),
            _ => {}
        }
    }
    let mut out = Vec::new();
    walk(&serde_json::to_value(tree).unwrap(), &mut out);
    out
}

/// Una nota oltre un limite (troppo lunga, troppi alias) si salta da sola: le
/// menzioni delle altre restano, nei due versi.
#[cfg(feature = "search")]
#[test]
fn a_note_over_a_limit_does_not_switch_off_the_mentions_of_the_others() {
    use fub_features::{SearchIndex, SEARCH_ID};

    let many = |prefix: &str| {
        let names: Vec<_> = (0..40).map(|n| format!("{prefix}{n:02}")).collect();
        format!("---\naliases: [{}]\n---\n", names.join(", "))
    };
    let vault = Vault::new();
    // La nota aperta ha più nomi di quanti se ne cercano: il suo c'è sempre.
    vault.put(
        "Zeta.md",
        &format!("{}Qui si parla di Milano.\n", many("Alias")),
    );
    vault.put(
        "Lunga.md",
        &format!("Zeta all'inizio.\n\n{}", "parola altra\n\n".repeat(20_000)),
    );
    vault.put("Corta.md", "Una riga su Zeta.\n");
    vault.put("Troppi.md", &many("Soprannome"));
    vault.put("Milano.md", "# Città\n");
    let mut ws = vault.open();
    ws.register_core_feature(SEARCH_ID, SEARCH_ID)
        .expect("dichiarato");
    let data = ws.plugin_data_dir(SEARCH_ID).expect("spazio dati");
    ws.register_index_provider(
        SEARCH_ID,
        Box::new(SearchIndex::open(&data).expect("indice")),
    )
    .expect("registrato");
    ws.reindex().expect("reindex");
    ws.set_active_document(Some(DocId::new("Zeta.md")));

    let tree = ws
        .render_view(&ViewInstance::only(BACKLINKS_VIEW))
        .expect("render con attivo");
    let mut offered: Vec<_> = convert_actions(&tree)
        .iter()
        .map(|a| format!("{} -> {}", a["doc"], a["target"]).replace('"', ""))
        .collect();
    offered.sort();
    assert_eq!(
        offered,
        ["Corta.md -> Zeta.md", "Zeta.md -> Milano.md"],
        "{}",
        serde_json::to_string(&tree).unwrap()
    );
}

/// Due note con lo stesso alias offrono la stessa parola: due righe, e due
/// chiavi, o la lista ne ridisegna una al posto dell'altra.
#[test]
fn two_notes_with_the_same_alias_are_two_rows_with_two_keys() {
    let vault = Vault::new();
    vault.put("Diario.md", "oggi il Capo è passato\n");
    vault.put("Mario.md", "---\naliases: [Capo]\n---\n");
    vault.put("Luigi.md", "---\naliases: [Capo]\n---\n");
    let ws = vault.open();
    ws.set_active_document(Some(DocId::new("Diario.md")));
    let tree = ws
        .render_view(&ViewInstance::only(BACKLINKS_VIEW))
        .expect("render con attivo");
    fn keys(node: &UiNode, out: &mut Vec<String>) {
        if let UiKind::List { items } = &node.kind {
            out.extend(items.iter().filter_map(|item| item.key.clone()));
        }
        for child in node.children() {
            keys(child, out);
        }
    }
    let mut found = Vec::new();
    keys(&tree, &mut found);
    assert_eq!(found.len(), 2, "{found:?}");
    assert_ne!(found[0], found[1]);
}

/// IMP-102, IMP-104, IMP-105 attraverso il kernel vero: il pannello offre
/// solo la menzione in prosa (non quella già dentro un link, non quella nel
/// codice); «Collega» la converte sul disco; la stessa azione ripetuta non
/// scrive niente; «Annulla l'ultima operazione» riporta i byte di prima in un
/// passo solo.
#[cfg(feature = "commands")]
#[test]
fn linking_a_mention_writes_the_file_once_and_undoes_in_one_step() {
    use fub_abi::command::InvokeMode;
    use fub_abi::event::Actor;
    use fub_features::commands::{CoreCommands, COMMANDS_ID, VAULT_UNDO};
    use fub_features::MentionCommands;

    let before = "Il Capo passa. Vedi [[Altra|Capo]] e `Capo`.\n";
    let vault = Vault::new();
    vault.put("Diario.md", before);
    vault.put("Mario Rossi.md", "---\naliases: [Capo]\n---\n# Mario\n");
    vault.put("Altra.md", "# Altra\n");
    let mut ws = vault.open();
    ws.register_command_provider(BACKLINKS_ID, Box::new(MentionCommands))
        .expect("registrato");
    ws.register_plugin(
        fub_abi::traits::PluginManifest::core(COMMANDS_ID, COMMANDS_ID),
        fub_kernel::Trust::Core,
    )
    .expect("dichiarato");
    ws.register_command_provider(COMMANDS_ID, Box::new(CoreCommands))
        .expect("registrato");
    ws.set_active_document(Some(DocId::new("Diario.md")));
    let instance = ViewInstance::only(BACKLINKS_VIEW);
    let disk = || std::fs::read_to_string(vault.root.join("Diario.md")).unwrap();

    let offered = convert_actions(&ws.render_view(&instance).expect("render"));
    assert_eq!(offered.len(), 1, "solo la menzione in prosa: {offered:?}");
    assert_eq!(offered[0]["start"], 3, "{offered:?}");
    let convert = UiAction::new("convert_to_link").with_payload(offered[0].clone());

    ws.view_action(&instance, convert.clone()).expect("collega");
    let linked = disk();
    assert_eq!(
        linked,
        "Il [[Mario Rossi|Capo]] passa. Vedi [[Altra|Capo]] e `Capo`.\n"
    );
    assert!(
        convert_actions(&ws.render_view(&instance).expect("render")).is_empty(),
        "una menzione collegata non si offre di nuovo"
    );

    // Il secondo «Collega» (un clic doppio, un pannello vecchio) non scrive.
    let again = ws.view_action(&instance, convert);
    assert!(again.is_err(), "{again:?}");
    assert_eq!(disk(), linked);

    ws.invoke_command(
        VAULT_UNDO,
        serde_json::Value::Null,
        InvokeMode::Apply,
        Actor::User,
    )
    .expect("annulla");
    assert_eq!(disk(), before, "un passo solo riporta i byte di prima");
}

/// IMP-039: un disegno non è prosa. La copia di un disegno, col titolo
/// dell'originale nel suo `<title>` e in un testo, non offre l'originale né
/// una nota con lo stesso nome come menzione uscente, e il pannello non
/// mostra mai un pezzo del suo markup come contesto: «Collega» scriverebbe un
/// wikilink dentro l'XML.
#[cfg(feature = "draw")]
#[test]
fn a_drawing_offers_no_mentions_from_its_markup() {
    let drawing = "<svg xmlns=\"http://www.w3.org/2000/svg\" \
        xmlns:fub=\"https://fubeo.github.io/ns/scene/1\" fub:version=\"1\" viewBox=\"0 0 210 297\">\
        <title>Mappa del quartiere</title>\
        <text x=\"10\" y=\"200\"><tspan>Mappa del quartiere, scritta</tspan></text></svg>\n";
    let vault = Vault::new();
    vault.put("Disegni/Mappa del quartiere.svg", drawing);
    vault.put("Disegni/i8/c-est2.svg", drawing);
    vault.put("Note/Mappa del quartiere.md", "# Mappa\n");
    let mut registry = FormatRegistry::new();
    registry
        .register(MarkdownProvider::boxed())
        .expect("markdown");
    registry
        .register(fub_format_svg::SvgProvider::boxed())
        .expect("svg");
    let mut ws = Workspace::new(&vault.root, registry).expect("vault");
    ws.register_core_feature(BACKLINKS_ID, BACKLINKS_ID)
        .expect("dichiarato");
    ws.register_view_provider(BACKLINKS_ID, Box::new(BacklinksView))
        .expect("registrato");
    ws.reindex().expect("reindex");
    ws.set_active_document(Some(DocId::new("Disegni/i8/c-est2.svg")));

    let tree = ws
        .render_view(&ViewInstance::only(BACKLINKS_VIEW))
        .expect("render con un disegno attivo");
    let json = serde_json::to_string(&tree).unwrap();
    assert!(convert_actions(&tree).is_empty(), "{json}");
    for markup in ["fub:version", "<title>", "<tspan>", "xmlns"] {
        assert!(!json.contains(markup), "{markup}: {json}");
    }
}

/// I collegamenti di un documento (`document_links`) col documento scritto per
/// nome (#486), attraverso il kernel vero: il nome vale il solo documento che
/// lo porta; più omonimi sono la frase che li elenca, non un errore; una nota
/// che non c'è si disegna lo stesso, senza collegamenti.
#[test]
fn the_links_of_a_document_read_a_written_name() {
    let vault = Vault::new();
    vault.put("Lavoro/Relazione.md", "# Relazione\n");
    vault.put("Diario.md", "vedi [[Relazione]]\n");
    vault.put("Bozza.md", "# Bozza\n");
    vault.put("Altro/Bozza.md", "# Bozza\n");
    let ws = vault.open();
    let links = |doc: &str| {
        ws.render_view(&ViewInstance::new(
            "document_links",
            "pane",
            serde_json::json!({ "doc": doc }),
        ))
        .expect("una view dichiarata si disegna")
    };

    assert_eq!(
        backlink_titles(&links("Relazione")),
        vec!["Diario".to_string()]
    );
    assert_eq!(links("Relazione"), links("Lavoro/Relazione.md"));
    assert!(backlink_titles(&links("Manca.md")).is_empty());
    let ambiguous = links("Bozza");
    assert!(
        matches!(ambiguous.kind, UiKind::EmptyState { .. }),
        "{ambiguous:?}"
    );
    assert!(
        serde_json::to_string(&ambiguous)
            .unwrap()
            .contains("e_doc_ambiguous"),
        "{ambiguous:?}"
    );
}
