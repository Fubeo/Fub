use super::*;
use fub_abi::traits::{ViewStateRead, ViewStateWrite};
use fub_sdk::testing::MemoryHost;

/// Il nodo custom dell'albero, con il suo payload.
fn custom(tree: &UiNode) -> (&str, &serde_json::Value) {
    let UiKind::Custom { ns, payload, .. } = &tree.kind else {
        panic!("the graph is a custom node")
    };
    (ns, payload)
}

fn names(payload: &serde_json::Value, key: &str) -> Vec<String> {
    payload[key]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.to_string())
        .collect()
}

/// Il contratto con la shell: lo `ns` che riconosce e le due chiavi che
/// legge. Se questo test cambia, cambia `apps/client/src/panels/graph.ts`.
#[test]
fn the_graph_is_a_custom_node_with_nodes_and_edges() {
    let host = MemoryHost::new()
        .with_document("a.md", "[[b]]")
        .with_document("b.md", "")
        .with_edge("a.md", "b.md");
    let tree = GraphView
        .render_view(&ViewInstance::only(GRAPH_VIEW), &host)
        .unwrap();
    let (ns, payload) = custom(&tree);
    assert_eq!(ns, GRAPH_NS);
    assert_eq!(names(payload, NODES), [r#""a.md""#, r#""b.md""#]);
    assert_eq!(
        payload[EDGES].as_array().unwrap(),
        &[json!({ FROM: "a.md", TO: "b.md" })]
    );
}

/// **Deduplicati**: due link fra le stesse due note sono una riga sola. È
/// la regola che prima stava nella shell, e che passando di qua smette di
/// essere una cosa che ogni chi-disegna deve rifarsi.
#[test]
fn two_links_between_the_same_notes_are_one_edge() {
    let host = MemoryHost::new()
        .with_document("a.md", "[[b]] and again [[b]]")
        .with_document("b.md", "")
        .with_edge("a.md", "b.md")
        .with_edge("a.md", "b.md");
    let tree = GraphView
        .render_view(&ViewInstance::only(GRAPH_VIEW), &host)
        .unwrap();
    let (_, payload) = custom(&tree);
    assert_eq!(payload[EDGES].as_array().unwrap().len(), 1);
}

/// Il ripiego c'è **sempre**, non solo a grafo vuoto: è ciò che vede una
/// shell che non conosce `fub:graph`, e una shell che non lo conosce non lo
/// conosce nemmeno quando il vault è pieno.
#[test]
fn the_fallback_says_what_is_missing() {
    let host = MemoryHost::new().with_document("a.md", "");
    let tree = GraphView
        .render_view(&ViewInstance::only(GRAPH_VIEW), &host)
        .unwrap();
    let UiKind::Custom { fallback, .. } = &tree.kind else {
        panic!("custom")
    };
    assert!(matches!(&fallback[0].kind, UiKind::EmptyState { .. }));
}

/// «Aggiorna» rilegge il vault: la maschera resta vuota, il gesto no.
#[test]
fn refresh_rereads_the_vault() {
    let mut host = MemoryHost::new().with_document("a.md", "");
    let update = GraphView
        .on_action(
            &ViewInstance::only(GRAPH_VIEW),
            UiAction::new(REFRESH_ACTION),
            &mut host,
        )
        .unwrap();
    let ViewUpdate::Replace { root } = update else {
        panic!("replace");
    };
    let (_, payload) = custom(&root);
    assert_eq!(names(payload, NODES), [r#""a.md""#]);
}

/// Cliccare un nodo naviga, e non con un intento nuovo.
#[test]
fn clicking_a_node_navigates() {
    let mut host = MemoryHost::new();
    let update = GraphView
        .on_action(
            &ViewInstance::only(GRAPH_VIEW),
            UiAction::new(OPEN).with_payload(json!({ DOC: "note.md" })),
            &mut host,
        )
        .unwrap();
    assert_eq!(
        update,
        ViewUpdate::Navigate {
            doc_id: "note.md".into()
        }
    );
}

/// Un'azione senza documento non fa niente invece di sbagliare: un payload
/// storto arriva da chi disegna, e chi disegna può essere una shell che non
/// è questa.
#[test]
fn an_open_without_a_document_does_nothing() {
    let mut host = MemoryHost::new();
    let update = GraphView
        .on_action(
            &ViewInstance::only(GRAPH_VIEW),
            UiAction::new(OPEN),
            &mut host,
        )
        .unwrap();
    assert_eq!(update, ViewUpdate::None);
}

/// Il gesto che apre il grafo è del grafo: un comando con la sua
/// scorciatoia, che chiede alla shell di aprire la view e non tocca niente.
#[test]
fn the_open_command_asks_the_shell_for_the_view() {
    let specs = GraphCommands.commands();
    assert_eq!(specs.len(), 1);
    assert_eq!(specs[0].id, GRAPH_OPEN);
    assert_eq!(specs[0].keybinding.as_deref(), Some(GRAPH_OPEN_KEY));
    let mut host = MemoryHost::new();
    let outcome = GraphCommands
        .invoke(
            GRAPH_OPEN,
            serde_json::Value::Null,
            InvokeMode::Apply,
            &mut host,
        )
        .unwrap();
    assert_eq!(
        outcome.effect,
        CommandEffect::OpenView {
            view: GRAPH_VIEW.to_string(),
            params: serde_json::Value::Null,
        }
    );
    let dry = GraphCommands
        .invoke(
            GRAPH_OPEN,
            serde_json::Value::Null,
            InvokeMode::DryRun,
            &mut host,
        )
        .unwrap();
    assert_eq!(dry.effect, CommandEffect::Done);
    assert!(matches!(
        GraphCommands.invoke(
            "graph.other",
            serde_json::Value::Null,
            InvokeMode::Apply,
            &mut host
        ),
        Err(PluginError::UnknownCommand(_))
    ));
}

/// La superficie che nessuno aveva mai dichiarato.
#[test]
fn it_declares_the_main_surface() {
    let spec = &GraphView.views()[0];
    assert_eq!(spec.surface, ViewSurface::Main);
    assert_eq!(spec.id, GRAPH_VIEW);
}

/// La maschera vuota è una **dichiarazione**, non un default caduto lì: un
/// grafo che si ridisegna fa saltare i nodi sotto il mouse.
#[test]
fn the_graph_does_not_redraw_on_its_own() {
    let interests = GraphView.interests(&ViewInstance::only(GRAPH_VIEW));
    assert_eq!(interests.refresh, EventMask::of([]));
    assert_eq!(interests.follows, ContextMask::default());
}

/// Il payload resta quello che la shell sa leggere: `nodes`/`edges` ci
/// sono sempre, e le chiavi nuove sono opzionali — una shell vecchia che
/// legge solo le due disegna lo stesso grafo globale.
#[test]
fn the_payload_stays_backward_compatible() {
    let host = MemoryHost::new()
        .with_document("a.md", "[[b]]")
        .with_document("b.md", "")
        .with_edge("a.md", "b.md");
    let tree = GraphView
        .render_view(&ViewInstance::only(GRAPH_VIEW), &host)
        .unwrap();
    let (_, payload) = custom(&tree);
    assert_eq!(names(payload, NODES), [r#""a.md""#, r#""b.md""#]);
    assert_eq!(
        payload[EDGES].as_array().unwrap(),
        &[json!({ FROM: "a.md", TO: "b.md" })]
    );
    assert!(payload.get(GROUPS).is_some(), "groups sempre presenti");
    assert!(payload.get(FILTER).is_some(), "filter sempre presente");
    assert!(payload.get(LOCAL).is_none(), "local solo col seme");
}

/// Senza orfani i nodi isolati spariscono, con gli orfani restano: è un
/// filtro di disegno, non una seconda topologia.
#[test]
fn hiding_orphans_keeps_only_linked_nodes() {
    let nodes = vec![
        "a.md".to_string(),
        "b.md".to_string(),
        "solo.md".to_string(),
    ];
    let edges = vec![json!({ FROM: "a.md", TO: "b.md" })];
    let hidden = GraphFilter {
        show_orphans: false,
        show_attachments: true,
        show_tags: false,
        show_missing: false,
    };
    let (nodes, edges) = apply_filter(&MemoryHost::new(), nodes, edges, &hidden);
    assert_eq!(nodes, vec!["a.md".to_string(), "b.md".to_string()]);
    assert_eq!(edges.len(), 1);
}

/// Senza allegati spariscono i non-documenti e i loro archi; con gli
/// allegati l'estremo di un arco entra fra i nodi anche se la lista dei
/// documenti (il grafo globale) non lo portava. Il documento lo dice il
/// registro dei formati: `foto.png` non ne ha uno, `a.md` sì.
#[test]
fn the_attachments_filter_shows_and_hides_the_attachment() {
    let host = MemoryHost::new();
    let nodes = || vec!["a.md".to_string()];
    let edges = || vec![json!({ FROM: "a.md", TO: "foto.png" })];
    let hidden = GraphFilter {
        show_orphans: true,
        show_attachments: false,
        show_tags: false,
        show_missing: false,
    };
    let (shown_nodes, shown_edges) = apply_filter(&host, nodes(), edges(), &hidden);
    assert_eq!(shown_nodes, ["a.md"]);
    assert!(shown_edges.is_empty());
    let shown = GraphFilter {
        show_orphans: true,
        show_attachments: true,
        show_tags: false,
        show_missing: false,
    };
    let (shown_nodes, shown_edges) = apply_filter(&host, nodes(), edges(), &shown);
    assert_eq!(shown_nodes, ["a.md", "foto.png"]);
    assert_eq!(shown_edges, edges());
}

/// Profondità oltre il massimo e versi illeggibili leggono come i default:
/// una riga scritta a mano non spegne il pannello.
#[test]
fn garbage_local_state_reads_as_defaults() {
    let mut host = MemoryHost::new().with_instance("uno");
    host.set_view_state(DEPTH_STATE, Some(serde_json::json!(99)))
        .unwrap();
    host.set_view_state(DIRECTION_STATE, Some(serde_json::json!("diagonale")))
        .unwrap();
    let selection = LocalSelection::of(&host).unwrap();
    assert!(selection.seed.is_none());
    assert_eq!(selection.depth, 1);
    assert!(matches!(selection.direction, LinkDirection::Both));
}

/// Senza una scelta salvata il grafo locale segue i due versi; la scelta
/// salvata resta quella.
#[test]
fn local_direction_defaults_to_both() {
    let host = MemoryHost::new().with_instance("uno");
    assert!(matches!(
        LocalSelection::of(&host).unwrap().direction,
        LinkDirection::Both
    ));
    for (saved, expected) in [
        ("outbound", LinkDirection::Outbound),
        ("inbound", LinkDirection::Inbound),
        ("both", LinkDirection::Both),
    ] {
        let mut host = MemoryHost::new().with_instance("uno");
        host.set_view_state(DIRECTION_STATE, Some(serde_json::json!(saved)))
            .unwrap();
        assert_eq!(
            std::mem::discriminant(&LocalSelection::of(&host).unwrap().direction),
            std::mem::discriminant(&expected),
            "{saved}"
        );
    }
}

/// Il click su un nodo tag cerca il tag, e un nome con spazi va fra
/// virgolette: la barra lo legge come un tag solo.
#[test]
fn clicking_a_tag_node_searches_the_tag() {
    let mut host = MemoryHost::new().with_instance("uno");
    let update = GraphView
        .on_action(
            &ViewInstance::only(GRAPH_VIEW),
            UiAction::new(OPEN).with_payload(json!({ TAG: "progetto/fub" })),
            &mut host,
        )
        .unwrap();
    assert_eq!(
        update,
        ViewUpdate::RunSearch {
            query: "tag:progetto/fub".into()
        }
    );
    assert_eq!(tag_query("due parole"), "tag:\"due parole\"");
    let empty = GraphView
        .on_action(
            &ViewInstance::only(GRAPH_VIEW),
            UiAction::new(OPEN).with_payload(json!({ TAG: " " })),
            &mut host,
        )
        .unwrap();
    assert_eq!(empty, ViewUpdate::None);
}

/// I filtri nuovi si commutano come gli altri, e tornati ai default la
/// riga di stato sparisce.
#[test]
fn tags_and_missing_toggle_and_fall_back_to_defaults() {
    let mut host = MemoryHost::new().with_instance("uno");
    let toggle = |host: &mut MemoryHost, key: &str| {
        GraphView
            .on_action(
                &ViewInstance::only(GRAPH_VIEW),
                UiAction::new(FILTER_ACTION).with_payload(json!({ FILTER_KEY: key })),
                host,
            )
            .unwrap();
    };
    toggle(&mut host, SHOW_TAGS);
    toggle(&mut host, SHOW_MISSING);
    let filter = filter_of(&host).unwrap();
    assert!(filter.show_tags && filter.show_missing);
    toggle(&mut host, SHOW_TAGS);
    toggle(&mut host, SHOW_MISSING);
    assert!(filter_of(&host).unwrap().is_default());
    assert_eq!(host.view_state(FILTER_STATE).unwrap(), None);
}

/// I gruppi per cartella sono puri path: la radice è il gruppo vuoto, una
/// sottocartella il suo path. Nessuna interrogazione per nodo.
#[test]
fn groups_by_folder_are_parent_paths() {
    let host = MemoryHost::new();
    let groups = groups_for(
        &host,
        &["a.md".to_string(), "sub/b.md".to_string()],
        GROUP_FOLDER,
    )
    .unwrap();
    assert_eq!(groups["a.md"], "");
    assert_eq!(groups["sub/b.md"], "sub");
}

#[test]
fn direction_action_saves_outbound_and_clears_both() {
    let mut host = MemoryHost::new().with_instance(GRAPH_VIEW);
    let view = ViewInstance::only(GRAPH_VIEW);

    GraphView
        .on_action(
            &view,
            UiAction::new(DIRECTION_ACTION).with_payload(json!({ DIRECTION: "outbound" })),
            &mut host,
        )
        .unwrap();
    assert_eq!(
        LocalSelection::of(&host).unwrap().direction,
        LinkDirection::Outbound
    );

    GraphView
        .on_action(
            &view,
            UiAction::new(DIRECTION_ACTION).with_payload(json!({ DIRECTION: "inbound" })),
            &mut host,
        )
        .unwrap();
    assert_eq!(
        LocalSelection::of(&host).unwrap().direction,
        LinkDirection::Inbound
    );

    GraphView
        .on_action(
            &view,
            UiAction::new(DIRECTION_ACTION).with_payload(json!({ DIRECTION: "both" })),
            &mut host,
        )
        .unwrap();
    assert_eq!(
        LocalSelection::of(&host).unwrap().direction,
        LinkDirection::Both
    );
    assert_eq!(host.view_state(DIRECTION_STATE).unwrap(), None);

    let ignored = GraphView
        .on_action(
            &view,
            UiAction::new(DIRECTION_ACTION).with_payload(json!({ DIRECTION: "sideways" })),
            &mut host,
        )
        .unwrap();
    assert_eq!(ignored, ViewUpdate::None);
}

#[test]
fn group_none_omits_groups_and_reports_none() {
    let mut host = MemoryHost::new()
        .with_instance(GRAPH_VIEW)
        .with_document("a.md", "ciao");
    let view = ViewInstance::only(GRAPH_VIEW);
    GraphView
        .on_action(
            &view,
            UiAction::new(GROUP_ACTION).with_payload(json!({ GROUP_BY: GROUP_NONE })),
            &mut host,
        )
        .unwrap();
    let root = GraphView.render_view(&view, &host).unwrap();
    let UiKind::Custom { payload, .. } = root.kind else {
        panic!("atteso Custom");
    };
    assert_eq!(payload[GROUP_BY], json!("none"));
    assert!(payload.get(GROUPS).is_none());
}

#[test]
fn local_graph_without_active_doc_renders_empty_state() {
    let host = MemoryHost::new().with_instance(GRAPH_LOCAL_VIEW);
    let root = GraphView
        .render_view(&ViewInstance::only(GRAPH_LOCAL_VIEW), &host)
        .unwrap();
    assert!(matches!(root.kind, UiKind::EmptyState { .. }));
}

#[test]
fn local_graph_actions_and_cap_150() {
    use fub_abi::session::ViewContext;
    let mut host = MemoryHost::new()
        .with_instance(GRAPH_LOCAL_VIEW)
        .with_document("a.md", "seme");
    host.set_context(Some(
        ViewContext::new("main").with_doc(Some(DocId::new("a.md"))),
    ));
    let view = ViewInstance::only(GRAPH_LOCAL_VIEW);

    let nav = GraphView
        .on_action(
            &view,
            UiAction::new(OPEN).with_payload(json!({ DOC: "b.md" })),
            &mut host,
        )
        .unwrap();
    assert_eq!(
        nav,
        ViewUpdate::Navigate {
            doc_id: "b.md".into()
        }
    );

    let d2 = GraphView
        .on_action(
            &view,
            UiAction::new(DEPTH_ACTION).with_payload(json!({ DEPTH: 2 })),
            &mut host,
        )
        .unwrap();
    assert!(matches!(d2, ViewUpdate::Replace { .. }));
    assert_eq!(LocalSelection::of(&host).unwrap().depth, 2);

    let out = GraphView
        .on_action(
            &view,
            UiAction::new(DIRECTION_ACTION).with_payload(json!({ DIRECTION: "outbound" })),
            &mut host,
        )
        .unwrap();
    assert!(matches!(out, ViewUpdate::Replace { .. }));
    assert_eq!(
        LocalSelection::of(&host).unwrap().direction,
        LinkDirection::Outbound
    );

    let bad = GraphView
        .on_action(
            &view,
            UiAction::new("unknown_action").with_payload(json!({})),
            &mut host,
        )
        .unwrap();
    assert_eq!(bad, ViewUpdate::None);
}

/// Il seme scelto è stato eliminato o rinominato: il grafo locale è vuoto, non
/// una nota sola che non esiste più, e le altre note non entrano al suo posto.
#[test]
fn a_seed_that_is_gone_gives_an_empty_local_graph() {
    let mut host = MemoryHost::new()
        .with_instance("uno")
        .with_document("a.md", "#tag [[manca]]");
    host.set_view_state(SEED_STATE, Some(json!("vecchia.md")))
        .unwrap();
    let tree = GraphView
        .render_view(&ViewInstance::only(GRAPH_VIEW), &host)
        .unwrap();
    let (_, payload) = custom(&tree);
    assert_eq!(names(payload, NODES), Vec::<String>::new());
    assert!(payload[EDGES].as_array().unwrap().is_empty());
    // La scelta resta detta: la barra sa attorno a che cosa si era.
    assert_eq!(payload[LOCAL][SEED], "vecchia.md");

    host.set_view_state(SEED_STATE, Some(json!("a.md")))
        .unwrap();
    let tree = GraphView
        .render_view(&ViewInstance::only(GRAPH_VIEW), &host)
        .unwrap();
    assert!(names(custom(&tree).1, NODES).contains(&r#""a.md""#.to_string()));
}
