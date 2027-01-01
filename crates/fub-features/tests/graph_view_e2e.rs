// Il banco di questa feature vive con lei: senza la cargo feature `graph`
// (§16.3) il modulo non è compilato, e un test che lo nomina non avrebbe un
// soggetto.
#![cfg(feature = "graph")]
//! La vista a grafo end-to-end **attraverso il kernel vero**: vault su disco,
//! markdown vero, wikilink veri, grafo vero.
//!
//! È il banco che conta più degli altri per questa feature, e la ragione è la
//! §3.3: qui non si prova che un pannello disegni una lista, si prova che
//! **nodi e archi arrivino dal canale dati**. Finché arrivavano da un comando
//! bespoke della shell, una vista a grafo di terzi era impossibile e quella
//! ufficiale era una superficie privilegiata; se un giorno questi due test si
//! potessero passare solo con una porta in più, il debito sarebbe tornato.
//!
//! Ciò che questi test **non** dicono è come il grafo appaia: il disegno è della
//! shell e di un canvas, e nessun test di questo crate può guardarlo. Dicono che
//! il dato che la shell riceve è quello giusto.

use camino::Utf8PathBuf;
use fub_abi::traits::ViewInstance;
use fub_abi::ui::{UiAction, UiKind, UiNode, ViewUpdate};
use fub_features::{GraphView, GRAPH_ID, GRAPH_NS, GRAPH_VIEW};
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

    fn open(&self) -> Workspace {
        let mut registry = FormatRegistry::new();
        registry
            .register(MarkdownProvider::boxed())
            .expect("nessun conflitto di estensioni");
        let mut ws = Workspace::new(&self.root, registry).expect("l'apertura del vault riesce");
        ws.register_core_feature(GRAPH_ID, GRAPH_ID)
            .expect("dichiarato");
        ws.register_view_provider(GRAPH_ID, Box::new(GraphView))
            .expect("registrato");
        ws.reindex().expect("reindex");
        ws
    }
}

/// Il payload del nodo custom, che è tutto ciò che questa view produce.
fn payload(tree: &UiNode) -> serde_json::Value {
    let UiKind::Custom { ns, payload, .. } = &tree.kind else {
        panic!("il grafo è un nodo custom, non {:?}", tree.kind)
    };
    assert_eq!(ns, GRAPH_NS);
    payload.clone()
}

fn nodes(p: &serde_json::Value) -> Vec<String> {
    let mut out: Vec<String> = p["nodes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_str().unwrap().to_string())
        .collect();
    out.sort();
    out
}

fn edges(p: &serde_json::Value) -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> = p["edges"]
        .as_array()
        .unwrap()
        .iter()
        .map(|and| {
            (
                and["from"].as_str().unwrap().to_string(),
                and["to"].as_str().unwrap().to_string(),
            )
        })
        .collect();
    out.sort();
    out
}

/// Gli archi **nell'ordine in cui il provider li manda** — senza `sort`, che è
/// ciò che il test sull'ordine deterministico deve sorvegliare: gli altri helper
/// ordinano perché presidian l'insieme, qui la proprietà è la sequenza.
fn edges_in_order(p: &serde_json::Value) -> Vec<(String, String)> {
    p["edges"]
        .as_array()
        .unwrap()
        .iter()
        .map(|and| {
            (
                and["from"].as_str().unwrap().to_string(),
                and["to"].as_str().unwrap().to_string(),
            )
        })
        .collect()
}

/// I nodi sono **tutte** le note, anche quelle che non nomina nessuno.
///
/// È la differenza fra un grafo e un elenco di link: una nota isolata è
/// un'informazione — è esattamente ciò che si va a cercare in una vista a
/// grafo — e un grafo che mostrasse solo chi ha archi non la farebbe vedere mai.
#[test]
fn every_notes_is_a_node_even_the_lonely_ones() {
    let vault = Vault::new();
    vault.put("A.md", "vedi [[B]]\n");
    vault.put("B.md", "niente\n");
    vault.put("Sola.md", "nessuno mi nomina e io non nomino nessuno\n");
    let ws = vault.open();

    let p = payload(&ws.render_view(&ViewInstance::only(GRAPH_VIEW)).unwrap());
    assert_eq!(nodes(&p), ["A.md", "B.md", "Sola.md"]);
}

/// Gli archi vengono dal **grafo del kernel**, in una domanda sola su tutto il
/// vault: è ciò per cui `IndexQuery::Neighbors` prende un'espressione invece di
/// un documento (0004).
#[test]
fn edges_as_from_the_data_channel_for_the_whole_vault_at_once() {
    let vault = Vault::new();
    vault.put("A.md", "vedi [[B]] e anche [[C]]\n");
    vault.put("B.md", "torno a [[A]]\n");
    vault.put("C.md", "niente\n");
    let ws = vault.open();

    let p = payload(&ws.render_view(&ViewInstance::only(GRAPH_VIEW)).unwrap());
    assert_eq!(
        edges(&p),
        [
            ("A.md".to_string(), "B.md".to_string()),
            ("A.md".to_string(), "C.md".to_string()),
            ("B.md".to_string(), "A.md".to_string()),
        ]
    );
}

/// Due link fra le stesse due note sono **un** arco: la molteplicità non disegna
/// niente, e due segmenti sovrapposti sono solo un segmento più scuro.
#[test]
fn a_notes_that_links_the_same_notes_twice_draws_one_edge() {
    let vault = Vault::new();
    vault.put("A.md", "[[B]] e più sotto ancora [[B]]\n");
    vault.put("B.md", "niente\n");
    let ws = vault.open();

    let p = payload(&ws.render_view(&ViewInstance::only(GRAPH_VIEW)).unwrap());
    assert_eq!(edges(&p), [("A.md".to_string(), "B.md".to_string())]);
}

/// Un vault vuoto è un grafo vuoto, non un errore: il ripiego c'è comunque, e
/// chi disegna riceve due elenchi vuoti invece di niente.
#[test]
fn an_empty_vault_is_an_empty_graph() {
    let vault = Vault::new();
    let ws = vault.open();

    let tree = ws.render_view(&ViewInstance::only(GRAPH_VIEW)).unwrap();
    let p = payload(&tree);
    assert!(nodes(&p).is_empty());
    assert!(edges(&p).is_empty());
}

/// Cliccare un nodo chiede al core di navigare, dalla stessa porta di ogni altra
/// azione di view.
#[test]
fn clicking_a_node_asks_the_core_to_open_that_notes() {
    let vault = Vault::new();
    vault.put("A.md", "vedi [[B]]\n");
    vault.put("B.md", "niente\n");
    let mut ws = vault.open();

    let update = ws
        .view_action(
            &ViewInstance::only(GRAPH_VIEW),
            UiAction::new("open").with_payload(serde_json::json!({ "doc": "B.md" })),
        )
        .unwrap();
    assert_eq!(
        update,
        ViewUpdate::Navigate {
            doc_id: "B.md".into()
        }
    );
}

/// Aprire un documento che non esiste chiede comunque al core di navigarci.
///
/// È il contratto, non una mancanza: `on_action` non interroga il vault — è il
/// kernel, che conosce i documenti, a decidere cosa fare di un `Navigate` verso
/// un id sconosciuto. Il provider si limita a inoltrare la richiesta, e il
/// `Navigate` esce comunque. Se un giorno il core vorrà rifiutarlo, lo farà da
/// sé e questo test dirà che cosa è cambiato.
#[test]
fn opening_a_nonexistent_doc_still_navigates() {
    let vault = Vault::new();
    vault.put("A.md", "niente\n");
    let mut ws = vault.open();

    let update = ws
        .view_action(
            &ViewInstance::only(GRAPH_VIEW),
            UiAction::new("open").with_payload(serde_json::json!({ "doc": "Inesistente.md" })),
        )
        .unwrap();
    assert_eq!(
        update,
        ViewUpdate::Navigate {
            doc_id: "Inesistente.md".into()
        }
    );
}

/// Un `[[A]]` dentro `A.md` non è un arco: il kernel esclude il self-loop a
/// monte (il seed di `neighbors` è già fra i visti), e il payload deve arrivare
/// senza di esso — un grafo che disegnasse un nodo che punta a se stesso
/// disegnerebbe un cappio che nessuno ha chiesto.
#[test]
fn a_self_link_is_not_an_edge() {
    let vault = Vault::new();
    vault.put("A.md", "vedi [[A]]\n");
    let ws = vault.open();

    let p = payload(&ws.render_view(&ViewInstance::only(GRAPH_VIEW)).unwrap());
    assert_eq!(nodes(&p), ["A.md"]);
    assert!(edges(&p).is_empty());
}

/// L'ordine degli archi è parte del contratto, non un dettaglio: `Neighbors`
/// risponde per seed in ordine di `DocId` e a parità di distanza per
/// destinazione, e il dedup del provider tiene il primo occorrente — con questo
/// ordine la paginazione di un grafo grande non ripete righe della prima.
/// Gli altri test di questo file confrontano con `.sort()`, che è la tolleranza
/// giusta quando la proprietà è l'insieme; qui la proprietà è l'ordine, e il
/// confronto è senza sort apposta.
#[test]
fn edges_arrive_in_a_deterministic_order() {
    let vault = Vault::new();
    vault.put("A.md", "vedi [[B]] e anche [[C]]\n");
    vault.put("B.md", "torno a [[A]]\n");
    vault.put("C.md", "niente\n");
    let ws = vault.open();

    let p = payload(&ws.render_view(&ViewInstance::only(GRAPH_VIEW)).unwrap());
    assert_eq!(
        edges_in_order(&p),
        [
            ("A.md".to_string(), "B.md".to_string()),
            ("A.md".to_string(), "C.md".to_string()),
            ("B.md".to_string(), "A.md".to_string()),
        ]
    );
}

/// Un documento linkato molte volte è **un nodo solo**: `nodes` elenca i
/// documenti del vault, e un documento c'è una volta anche se lo si cita in dieci
/// punti — il grafo non deve mostrare palline sovrapposte. È il pattugliamento
/// del contratto che il report S3-3 segnalava scoperto: un payload con un
/// documento duplicato non deve mai arrivare alla shell.
#[test]
fn a_document_is_one_node_however_many_times_it_is_linked() {
    let vault = Vault::new();
    vault.put("A.md", "[[B]] e ancora [[B]] e [[B]]\n");
    vault.put("B.md", "niente\n");
    let ws = vault.open();

    let p = payload(&ws.render_view(&ViewInstance::only(GRAPH_VIEW)).unwrap());
    assert_eq!(nodes(&p), ["A.md", "B.md"]);
}

#[test]
fn tag_groups_are_memberships_of_each_node_not_a_shared_facet() {
    let vault = Vault::new();
    vault.put("A.md", "#alfa #zeta\n");
    vault.put("B.md", "#beta\n");
    vault.put("C.md", "senza tag\n");
    let mut ws = vault.open();
    let instance = ViewInstance::only(GRAPH_VIEW);
    let update = ws
        .view_action(
            &instance,
            UiAction::new("group_by").with_payload(serde_json::json!({ "group_by": "tag" })),
        )
        .unwrap();
    let ViewUpdate::Replace { root } = update else {
        panic!("graph redraw")
    };
    let p = payload(&root);
    assert_eq!(p["groups"]["A.md"], "alfa");
    assert_eq!(p["groups"]["B.md"], "beta");
    assert_eq!(p["groups"]["C.md"], "");
}

/// Un passo di filtro sulla view, e il payload che ne esce.
fn toggle(ws: &mut Workspace, key: &str) -> serde_json::Value {
    let update = ws
        .view_action(
            &ViewInstance::only(GRAPH_VIEW),
            UiAction::new("filter").with_payload(serde_json::json!({ "key": key })),
        )
        .unwrap();
    let ViewUpdate::Replace { root } = update else {
        panic!("graph redraw")
    };
    payload(&root)
}

/// Attorno a una nota gli archi sono quelli del vault: quello di chi la nomina
/// parte da chi la nomina, e due vicine legate fra loro lo mostrano.
#[test]
fn around_a_note_edges_keep_their_direction_and_join_the_neighbors() {
    let vault = Vault::new();
    vault.put("A.md", "vedi [[B]]\n");
    vault.put("B.md", "foglia\n");
    vault.put("C.md", "torna a [[A]] e vai a [[B]] e [[D]]\n");
    vault.put("D.md", "lontana\n");
    let mut ws = vault.open();
    let update = ws
        .view_action(
            &ViewInstance::only(GRAPH_VIEW),
            UiAction::new("seed").with_payload(serde_json::json!({ "doc": "A.md" })),
        )
        .unwrap();
    let ViewUpdate::Replace { root } = update else {
        panic!("graph redraw")
    };
    let p = payload(&root);
    assert_eq!(nodes(&p), ["A.md", "B.md", "C.md"]);
    let edge = |from: &str, to: &str| (from.to_string(), to.to_string());
    assert_eq!(
        edges(&p),
        [
            edge("A.md", "B.md"),
            edge("C.md", "A.md"),
            edge("C.md", "B.md"),
        ]
    );
}

/// Senza orfane il filtro conta anche i link nelle proprietà, nei due versi e
/// con la regola della salute: chi nomina un'altra nota in una proprietà e
/// chi ne è nominato restano; la nota che nomina soltanto sé stessa e quella
/// che non nomina nessuno se ne vanno.
#[test]
fn hiding_orphans_keeps_notes_linked_only_in_properties() {
    let vault = Vault::new();
    vault.put(
        "A.md",
        "---\nprogetto: \"[[B]]\"\n---\n\nniente nel corpo\n",
    );
    vault.put("B.md", "niente\n");
    vault.put("Se.md", "---\nse: \"[[Se]]\"\n---\n\nsolo me\n");
    vault.put("Sola.md", "nessuno\n");
    vault.put("C.md", "vedi [[D]]\n");
    vault.put("D.md", "niente\n");
    let mut ws = vault.open();
    let p = toggle(&mut ws, "show_orphans");
    assert_eq!(p["filter"]["show_orphans"], false);
    assert_eq!(nodes(&p), ["A.md", "B.md", "C.md", "D.md"]);
    assert_eq!(edges(&p), [("C.md".to_string(), "D.md".to_string())]);
}

/// Coi tag come nodi ogni tag è un nodo `#nome`, collegato alle note che lo
/// portano; una nota che ha solo un tag non è più orfana.
#[test]
fn tags_become_nodes_linked_to_their_notes() {
    let vault = Vault::new();
    vault.put("A.md", "#alfa #beta\n");
    vault.put("B.md", "#alfa\n");
    vault.put("C.md", "niente\n");
    let mut ws = vault.open();
    toggle(&mut ws, "show_orphans");
    let p = toggle(&mut ws, "show_tags");
    assert_eq!(nodes(&p), ["#alfa", "#beta", "A.md", "B.md"]);
    let mut got = edges(&p);
    got.sort();
    assert_eq!(
        got,
        [
            ("A.md".to_string(), "#alfa".to_string()),
            ("A.md".to_string(), "#beta".to_string()),
            ("B.md".to_string(), "#alfa".to_string()),
        ]
    );
    assert_eq!(p["tags"], serde_json::json!(["#alfa", "#beta"]));
    assert!(p["groups"].get("#alfa").is_none(), "un tag non ha cartella");
    assert_eq!(p["filter"]["show_tags"], true);
}

/// Con le note mancanti un link che non risolve diventa un nodo, collegato a
/// chi lo scrive; spento, il grafo mostra solo i file che esistono.
#[test]
fn missing_notes_become_nodes_only_when_asked() {
    let vault = Vault::new();
    vault.put("A.md", "[[B]] e [[Fantasma]] e [[Fantasma]]\n");
    vault.put("B.md", "![[manca.png]]\n");
    let mut ws = vault.open();
    let tree = ws.render_view(&ViewInstance::only(GRAPH_VIEW)).unwrap();
    let off = payload(&tree);
    assert_eq!(nodes(&off), ["A.md", "B.md"]);
    assert!(off.get("missing").is_none());
    let on = toggle(&mut ws, "show_missing");
    assert_eq!(nodes(&on), ["A.md", "B.md", "Fantasma"]);
    assert!(edges(&on).contains(&("A.md".to_string(), "Fantasma".to_string())));
    assert_eq!(on["missing"], serde_json::json!(["Fantasma"]));
    // Un allegato mancante segue il filtro degli allegati.
    let with_attachments = toggle(&mut ws, "show_attachments");
    assert!(nodes(&with_attachments).contains(&"manca.png".to_string()));
}

/// Un punto nel nome non fa un allegato: `Versione 1.2` è una nota che manca, e
/// un link Markdown a un titolo nomina la sua nota, non un file a parte.
#[test]
fn a_missing_note_with_a_dot_in_its_name_is_not_an_attachment() {
    let vault = Vault::new();
    vault.put(
        "A.md",
        "[[Versione 1.2]] ![[manca.png]] [x](persa.md#Uno) [y](persa.md#Due)\n",
    );
    let mut ws = vault.open();
    let on = toggle(&mut ws, "show_missing");
    assert_eq!(
        on["missing"],
        serde_json::json!(["Versione 1.2", "persa.md"])
    );
}

/// Un'azione della view, e il payload del grafo ridisegnato.
fn act(ws: &mut Workspace, action: &str, args: serde_json::Value) -> serde_json::Value {
    let update = ws
        .view_action(
            &ViewInstance::only(GRAPH_VIEW),
            UiAction::new(action).with_payload(args),
        )
        .unwrap();
    let ViewUpdate::Replace { root } = update else {
        panic!("graph redraw")
    };
    payload(&root)
}

/// Il filtro si scrive con la sintassi della ricerca: restano le note che
/// trova, con gli archi fra loro. Uno che non si legge lascia il grafo intero
/// e lo dice; vuoto si dimentica.
#[test]
fn the_search_filter_keeps_the_notes_it_finds() {
    let vault = Vault::new();
    vault.put("A.md", "#alfa [[B]] [[C]]\n");
    vault.put("B.md", "#alfa\n");
    vault.put("C.md", "niente\n");
    let mut ws = vault.open();
    let p = act(&mut ws, "query", serde_json::json!({ "query": "tag:alfa" }));
    assert_eq!(nodes(&p), ["A.md", "B.md"]);
    assert_eq!(edges(&p), [("A.md".to_string(), "B.md".to_string())]);
    assert_eq!(p["query"], "tag:alfa");
    assert!(p.get("query_invalid").is_none());
    let bad = act(
        &mut ws,
        "query",
        serde_json::json!({ "query": "(tag:alfa" }),
    );
    assert_eq!(nodes(&bad), ["A.md", "B.md", "C.md"]);
    assert_eq!(bad["query_invalid"], true);
    let cleared = act(&mut ws, "query", serde_json::json!({ "query": "  " }));
    assert_eq!(nodes(&cleared), ["A.md", "B.md", "C.md"]);
    assert!(cleared.get("query").is_none());
}

/// Coi gruppi per ricerca ogni nota va nel gruppo della prima ricerca che la
/// trova, e il gruppo si chiama come la ricerca.
#[test]
fn search_groups_take_the_first_query_that_finds_the_note() {
    let vault = Vault::new();
    vault.put("A.md", "#alfa #beta\n");
    vault.put("B.md", "#beta\n");
    vault.put("C.md", "niente\n");
    let mut ws = vault.open();
    act(
        &mut ws,
        "group_by",
        serde_json::json!({ "group_by": "query" }),
    );
    let p = act(
        &mut ws,
        "group_queries",
        serde_json::json!({ "group_queries": ["tag:alfa", " ", "tag:beta", "tag:alfa"] }),
    );
    assert_eq!(p["group_by"], "query");
    assert_eq!(
        p["group_queries"],
        serde_json::json!(["tag:alfa", "tag:beta"])
    );
    assert_eq!(p["groups"]["A.md"], "tag:alfa");
    assert_eq!(p["groups"]["B.md"], "tag:beta");
    assert_eq!(p["groups"]["C.md"], "");
}

/// Ogni nota mancante arriva con l'arco da chi la scrive, anche quando la
/// scrive soltanto una proprietà, con un'ancora, un alias, un percorso o
/// l'estensione, e anche con le orfane nascoste: il disegno non riceve mai un
/// nodo mancante senza arco.
#[test]
fn a_missing_note_named_only_in_a_property_comes_with_its_edge() {
    let vault = Vault::new();
    vault.put(
        "A.md",
        "---\nprogetto: \"[[Sparita]]\"\nfonti: [\"[[Persa#Titolo]]\", \"[[cartella/Via|alias]]\"]\nsu: \"[[Altra.md]]\"\n---\n\nniente nel corpo\n",
    );
    vault.put("B.md", "---\nrel: \"[[Sparita]]\"\n---\n\nniente\n");
    let mut ws = vault.open();
    let with_orphans = toggle(&mut ws, "show_missing");
    let without_orphans = toggle(&mut ws, "show_orphans");
    for p in [with_orphans, without_orphans] {
        assert_eq!(
            p["missing"],
            serde_json::json!(["Altra.md", "Persa", "Sparita", "cartella/Via"])
        );
        let got = edges(&p);
        for (from, to) in [
            ("A.md", "Altra.md"),
            ("A.md", "Persa"),
            ("A.md", "Sparita"),
            ("A.md", "cartella/Via"),
            ("B.md", "Sparita"),
        ] {
            assert!(
                got.contains(&(from.to_string(), to.to_string())),
                "manca l'arco {from} → {to}: {got:?}"
            );
        }
    }
}

/// Un allegato che c'è è un file come una nota: ha la sua cartella e la sua
/// data, e linea del tempo e legenda lo trattano con quelle. Uno che manca non
/// ha né l'una né l'altra, e sta fra le note mancanti, appeso a chi lo scrive.
#[test]
fn an_attachment_has_its_own_folder_and_date_a_missing_one_hangs() {
    let vault = Vault::new();
    vault.put("A.md", "![[foto.png]] ![[manca.png]]\n");
    vault.put("foto.png", "xx");
    let mut ws = vault.open();
    toggle(&mut ws, "show_attachments");
    let p = toggle(&mut ws, "show_missing");
    assert_eq!(nodes(&p), ["A.md", "foto.png", "manca.png"]);
    assert_eq!(p["groups"]["foto.png"], "");
    assert!(p["modified"]["foto.png"].is_string(), "{p}");
    assert!(p["groups"].get("manca.png").is_none());
    assert!(p["modified"].get("manca.png").is_none());
    assert_eq!(p["missing"], serde_json::json!(["manca.png"]));
    assert_eq!(p["assets"], serde_json::json!(["foto.png"]));
}

#[test]
fn local_graph_view_e2e_reports_directions_groups_and_actions() {
    use fub_abi::model::DocId;
    use fub_abi::session::ViewContext;
    use fub_features::{GRAPH_LOCAL_NS, GRAPH_LOCAL_VIEW};
    use fub_kernel::MAIN_PANE;

    let vault = Vault::new();
    std::fs::create_dir_all(vault.root.join("sub")).unwrap();
    vault.put("A.md", "vedi [[sub/B]] e ![[foto.png]]\n");
    vault.put("sub/B.md", "torna a [[A]] e vai a [[C]]\n");
    vault.put("C.md", "foglia\n");
    vault.put("foto.png", "xx");
    let mut ws = vault.open();
    ws.set_active_context(Some(
        ViewContext::new(MAIN_PANE).with_doc(Some(DocId::new("A.md"))),
    ));

    let inst = ViewInstance::only(GRAPH_LOCAL_VIEW);
    let root = ws.render_view(&inst).unwrap();
    let UiKind::Custom { ns, payload, .. } = root.kind else {
        panic!("atteso Custom {GRAPH_LOCAL_NS}");
    };
    assert_eq!(ns, GRAPH_LOCAL_NS);
    assert_eq!(payload["seed"], "A.md");
    assert_eq!(payload["depth"], 1);
    assert_eq!(payload["direction"], "both");
    assert_eq!(payload["total"], 1);
    assert_eq!(payload["groups"]["A.md"], "");
    assert_eq!(payload["groups"]["sub/B.md"], "sub");
    let nodes = payload["nodes"].as_array().unwrap();
    assert_eq!(nodes.len(), 1);
    assert_eq!(nodes[0]["doc"], "sub/B.md");
    assert_eq!(nodes[0]["fw"], true);
    assert_eq!(nodes[0]["bw"], true);

    // Profondità 2 raggiunge anche C.md (escludendo sempre foto.png).
    let ViewUpdate::Replace { root } = ws
        .view_action(
            &inst,
            UiAction::new("depth").with_payload(serde_json::json!({ "depth": 2 })),
        )
        .unwrap()
    else {
        panic!("atteso Replace");
    };
    let UiKind::Custom { payload, .. } = root.kind else {
        panic!("atteso Custom");
    };
    assert_eq!(payload["depth"], 2);
    assert_eq!(payload["total"], 2);

    // Azione open naviga.
    let nav = ws
        .view_action(
            &inst,
            UiAction::new("open").with_payload(serde_json::json!({ "doc": "C.md" })),
        )
        .unwrap();
    assert_eq!(
        nav,
        ViewUpdate::Navigate {
            doc_id: "C.md".into()
        }
    );
}
