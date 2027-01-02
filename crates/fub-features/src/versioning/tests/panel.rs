//! Ciò che il pannello dice a chi lo guarda: il plurale dei conti di righe
//! (UX-031), la riga che si apre (UX-032) e il perché di una Cronologia vuota
//! (UX-033).

use super::*;
use fub_abi::settings::SettingValue;
use fub_abi::text::{Localize, Message};
use fub_abi::traits::{ViewStateRead, ViewStateWrite};
use fub_abi::ui::DISCLOSURE_NS;

/// Ogni messaggio dell'albero: chiave e argomenti, nell'ordine.
fn messages(mut node: UiNode) -> Vec<Message> {
    let mut out = Vec::new();
    node.visit_texts(&mut |t| {
        if let Text::Message(m) = t {
            out.push(m.clone());
        }
    });
    out
}

fn keys(node: UiNode) -> Vec<String> {
    messages(node).into_iter().map(|m| m.key).collect()
}

/// Ogni chiave scritta c'è in tutte e due le lingue: una forma nuova senza
/// la sua traduzione sarebbe la chiave nuda a schermo.
fn translated(keys: &[String]) {
    for catalog in catalog() {
        for key in keys {
            assert!(
                catalog.entries.contains_key(key),
                "il catalogo {} non ha la chiave {key}",
                catalog.locale
            );
        }
    }
}

#[test]
fn one_line_reads_in_the_singular() {
    // Una riga in più e nessuna in meno.
    let summary = keys(comparison(b"a\nb\n", b"a\nx\nb\n"));
    assert!(
        summary.contains(&DIFF_SUMMARY_ONE.to_string()),
        "{summary:?}"
    );
    assert!(!summary.contains(&DIFF_SUMMARY.to_string()), "{summary:?}");
    translated(&summary);

    let two = keys(comparison(b"a\n", b"a\nb\nc\n"));
    assert!(two.contains(&DIFF_SUMMARY.to_string()), "{two:?}");

    // «… 1 riga uguale» fra due blocchi cambiati lontani.
    let mut old = String::from("primo\n");
    let mut new = String::from("PRIMO\n");
    for n in 0..5 {
        old.push_str(&format!("uguale {n}\n"));
        new.push_str(&format!("uguale {n}\n"));
    }
    old.push_str("ultimo\n");
    new.push_str("ULTIMO\n");
    let skipped = keys(comparison(old.as_bytes(), new.as_bytes()));
    assert!(
        skipped.contains(&DIFF_SKIPPED_ONE.to_string()),
        "{skipped:?}"
    );
    translated(&skipped);

    // Una sola riga oltre il tetto: «un'altra riga non mostrata».
    let rows = (0..DIFF_MAX_LINES + 1)
        .map(|n| format!("n{n}\n"))
        .collect::<String>();
    let truncated = keys(comparison(b"", rows.as_bytes()));
    assert!(
        truncated.contains(&DIFF_TRUNCATED_ONE.to_string()),
        "{truncated:?}"
    );
    translated(&truncated);
}

/// La regola del plurale, sulla funzione che la sceglie: uno, e tutto il resto.
#[test]
fn the_count_picks_its_form() {
    assert_eq!(counted("uno", "molti", 1), Text::key("uno"));
    for n in [0, 2, 7] {
        assert_eq!(
            counted("uno", "molti", n),
            Text::message("molti", vec![Arg::int("count", n as i64)])
        );
    }
}

fn two_versions() -> (MemoryHost, u64) {
    let mut host = MemoryHost::new()
        .with_instance("cronologia")
        .with_document("a.md", "seconda");
    let store = VersionStore::open(&mut host).unwrap();
    store
        .snapshot(&id("a.md"), "prima".as_bytes(), &mut host)
        .unwrap();
    host.advance(1_000);
    store
        .snapshot(&id("a.md"), "seconda".as_bytes(), &mut host)
        .unwrap();
    host.set_active(Some("a.md"));
    let oldest = store.list(&id("a.md")).last().unwrap().ts;
    (host, oldest)
}

/// Le righe disegnate: `(aperta, azione)` di ogni voce della lista.
fn rows(tree: &UiNode) -> Vec<(bool, String)> {
    fn walk(node: &UiNode, out: &mut Vec<(bool, String)>) {
        if let UiKind::Custom {
            ns,
            payload,
            fallback,
        } = &node.kind
        {
            if ns == DISCLOSURE_NS {
                let open = payload["expanded"].as_bool().expect("expanded");
                let [item] = fallback.as_slice() else {
                    panic!("una voce sola: {fallback:?}")
                };
                let UiKind::ListItem {
                    action, selected, ..
                } = &item.kind
                else {
                    panic!("la voce è una riga: {item:?}")
                };
                assert_eq!(*selected, open, "aperta è scelta");
                assert!(node.key.is_some() && item.key.is_none(), "la chiave sale");
                out.push((open, action.as_ref().expect("cliccabile").action.0.clone()));
                return;
            }
        }
        for child in node.children() {
            walk(child, out);
        }
    }
    let mut out = Vec::new();
    walk(tree, &mut out);
    out
}

#[test]
fn every_row_says_it_opens_and_the_open_one_closes() {
    let (mut host, oldest) = two_versions();
    let closed = rows(&tree(&host).unwrap());
    assert_eq!(
        closed,
        vec![(false, A_PREVIEW.into()), (false, A_PREVIEW.into())]
    );

    host.set_view_state("preview", Some(serde_json::Value::from(oldest)))
        .unwrap();
    let open = rows(&tree(&host).unwrap());
    assert_eq!(
        open,
        vec![(false, A_PREVIEW.into()), (true, A_CLOSE_PREVIEW.into())],
        "la riga aperta si richiude col clic che l'ha aperta"
    );
}

/// Il titolo e il dettaglio di una Cronologia vuota: il vuoto è la radice, o
/// il primo figlio della colonna che gli mette sotto un bottone.
fn empty(host: &MemoryHost) -> (Text, Option<Text>) {
    let root = tree(host).unwrap();
    let node = match root.kind {
        UiKind::Stack { children, .. } => children.into_iter().next().unwrap().kind,
        other => other,
    };
    match node {
        UiKind::EmptyState { title, detail, .. } => (title, detail),
        other => panic!("vuota: {other:?}"),
    }
}

/// I bottoni dell'albero: etichetta e azione.
fn buttons(node: &UiNode) -> Vec<(Text, String)> {
    let mut out = Vec::new();
    if let UiKind::Button { label, action, .. } = &node.kind {
        out.push((label.clone(), action.action.0.clone()));
    }
    for child in node.children() {
        out.extend(buttons(child));
    }
    out
}

fn interval(minutes: f64) -> MemoryHost {
    let spec = settings()
        .into_iter()
        .find(|s| s.key == VERSIONING_INTERVAL_KEY)
        .unwrap();
    let host = MemoryHost::new().with_value(spec, SettingValue::Number(minutes));
    host.set_active(Some("a.md"));
    host
}

#[test]
fn an_empty_history_says_when_the_first_version_arrives() {
    let host = MemoryHost::new();
    host.set_active(Some("a.md"));
    assert_eq!(
        empty(&host),
        (Text::key(EMPTY), Some(Text::key(EMPTY_FIRST)))
    );

    assert_eq!(
        empty(&interval(1.0)).1,
        Some(Text::key(EMPTY_FIRST_INTERVAL_ONE))
    );
    assert_eq!(
        empty(&interval(30.0)).1,
        Some(Text::message(
            EMPTY_FIRST_INTERVAL,
            vec![Arg::int("minutes", 30)]
        ))
    );
    assert_eq!(empty(&interval(0.0)).1, Some(Text::key(EMPTY_FIRST)));
}

#[test]
fn an_empty_history_with_versioning_off_says_so_and_where_to_turn_it_on() {
    let switch = SettingSpec::toggle(VERSIONING_ENABLED_KEY, "Versioning", true);
    let host = MemoryHost::new().with_value(switch.clone(), SettingValue::Toggle(false));
    host.set_active(Some("a.md"));
    assert_eq!(
        empty(&host),
        (Text::key(EMPTY_OFF), Some(Text::key(EMPTY_OFF_DETAIL)))
    );
    // Acceso, è il caso di sempre.
    let on = MemoryHost::new().with_setting(switch);
    on.set_active(Some("a.md"));
    assert_eq!(empty(&on).0, Text::key(EMPTY));
}

#[test]
fn an_empty_history_with_versioning_off_has_a_button_to_the_settings() {
    let switch = SettingSpec::toggle(VERSIONING_ENABLED_KEY, "Versioning", true);
    let mut host = MemoryHost::new().with_value(switch.clone(), SettingValue::Toggle(false));
    host.set_active(Some("a.md"));
    assert_eq!(
        buttons(&tree(&host).unwrap()),
        vec![(Text::key(OPEN_SETTINGS), A_OPEN_SETTINGS.to_string())],
        "spento, il vuoto porta un bottone alle Impostazioni"
    );
    // Il bottone chiede alla shell le Impostazioni sulla riga del versioning.
    let instance = ViewInstance::only(HISTORY_VIEW);
    let update = HistoryView::default()
        .on_action(&instance, UiAction::new(A_OPEN_SETTINGS), &mut host)
        .unwrap();
    match update {
        ViewUpdate::Custom { ns, payload } => {
            assert_eq!(ns, fub_abi::ui::SETTINGS_OPEN_NS);
            assert_eq!(
                payload,
                serde_json::json!({ "key": VERSIONING_ENABLED_KEY })
            );
        }
        other => panic!("atteso l'intento delle Impostazioni: {other:?}"),
    }
    // Acceso, nessun bottone: non c'è niente da riaccendere.
    let on = MemoryHost::new().with_setting(switch);
    on.set_active(Some("a.md"));
    assert!(buttons(&tree(&on).unwrap()).is_empty());
}

#[test]
fn every_empty_history_reason_is_translated() {
    translated(
        &[
            EMPTY,
            EMPTY_FIRST,
            EMPTY_FIRST_INTERVAL,
            EMPTY_FIRST_INTERVAL_ONE,
            EMPTY_TOO_LARGE,
            EMPTY_OFF,
            EMPTY_OFF_DETAIL,
            OPEN_SETTINGS,
            DIFF_SUMMARY_ONE,
            DIFF_SKIPPED_ONE,
            DIFF_TRUNCATED_ONE,
        ]
        .map(String::from),
    );
}

/// Il payload `fub:history-tree` disegnato adesso.
fn payload(host: &MemoryHost) -> serde_json::Value {
    match tree(host).expect("il pannello si disegna").kind {
        UiKind::Custom { payload, .. } => payload,
        other => panic!("atteso l'albero: {other:?}"),
    }
}

fn on(action: &str, ts: u64, host: &mut MemoryHost) -> Result<ViewUpdate, PluginError> {
    HistoryView::default().on_action(
        &ViewInstance::only(HISTORY_VIEW),
        UiAction {
            payload: serde_json::json!({ DOC: "a.md", TS: ts }),
            ..UiAction::new(action)
        },
        host,
    )
}

/// Il file dei byte della versione `ts` di `a.md`.
fn blob_of(ts: u64, host: &MemoryHost) -> String {
    let docs = read_index(host).unwrap();
    blob(&docs["a.md"].dir, &snapshot_name(ts, "a.md"))
}

/// Una versione col contenuto sparito o alterato si rifiuta con l'errore, e
/// la Cronologia resta: ricordarla come anteprima aperta la chiudeva per
/// intero, a ogni ridisegno e dopo ogni riavvio.
#[test]
fn a_broken_version_is_refused_and_the_panel_stays() {
    for altered in [false, true] {
        for action in [A_PREVIEW, A_COMPARE, A_SHOW_TEXT] {
            let (mut host, oldest) = two_versions();
            let path = blob_of(oldest, &host);
            if altered {
                host.data_write(&path, b"altro").unwrap();
            } else {
                host.data_remove(&path).unwrap();
            }

            assert!(on(action, oldest, &mut host).is_err(), "{action}");
            let drawn = payload(&host);
            assert_eq!(drawn["versions"].as_array().unwrap().len(), 2, "{action}");
            assert!(drawn.get("preview").is_none(), "{action}");
        }
    }
}

/// Lo stesso quando si rompe dopo, con l'anteprima già aperta e ricordata.
#[test]
fn a_version_that_breaks_while_open_leaves_the_list() {
    let (mut host, oldest) = two_versions();
    on(A_PREVIEW, oldest, &mut host).unwrap();
    assert_eq!(payload(&host)["preview"]["ts"], oldest);
    host.data_remove(&blob_of(oldest, &host)).unwrap();

    let drawn = payload(&host);
    assert_eq!(drawn["versions"].as_array().unwrap().len(), 2);
    assert!(drawn.get("preview").is_none());
    // La vista di riserva dice perché non si legge, e si può richiudere.
    let root = tree(&host).unwrap();
    assert!(buttons(&root)
        .iter()
        .any(|(_, action)| action == A_CLOSE_PREVIEW));
    assert!(keys(root).contains(&CONTENT_GONE.to_string()));
}

/// Una nota cresciuta oltre il tetto: la dimensione si chiede all'anagrafe e
/// la nota non si legge, e dal confronto che non si può fare si torna al testo
/// della versione.
#[test]
fn a_note_too_large_to_compare_is_not_read_and_the_text_stays_reachable() {
    let (mut host, oldest) = two_versions();
    let big = vec![b'a'; MAX_VERSION_BYTES as usize + 1];
    let base = host.document_revision(&id("a.md")).unwrap();
    host.write_document_bytes(&id("a.md"), &big, Some(base))
        .unwrap();
    let before = host.reads_on("a.md");
    on(A_COMPARE, oldest, &mut host).unwrap();
    let drawn = payload(&host);
    assert_eq!(host.reads_on("a.md"), before, "la nota è stata letta");

    let preview = &drawn["preview"];
    assert_eq!(preview["kind"], "too_large");
    assert_eq!(preview["compare"], true);
    assert_eq!(preview["toggle"]["action"], A_SHOW_TEXT);
    assert!(preview.get("added").is_none());

    on(A_SHOW_TEXT, oldest, &mut host).unwrap();
    assert_eq!(payload(&host)["preview"]["text"], "prima");
}

/// Un ripristino rifiutato non cambia la nota, quindi non toglie nemmeno ciò
/// che il pannello mostrava: l'anteprima aperta e l'«Annulla» del ripristino
/// di prima, che vale finché la nota resta quella.
#[test]
fn a_refused_restore_keeps_the_preview_and_the_previous_undo() {
    let (mut host, oldest) = two_versions();
    on(A_PREVIEW, oldest, &mut host).unwrap();
    let offer = serde_json::json!("offerta di prima");
    host.set_view_state("restore_undo", Some(offer.clone()))
        .unwrap();
    // Il doppio non ha comandi: `version.restore` risponde con un errore.
    assert!(on(A_RESTORE_NOW, oldest, &mut host).is_err());
    assert_eq!(host.view_state("restore_undo").unwrap(), Some(offer));
    assert_eq!(
        host.view_state("preview").unwrap(),
        Some(serde_json::Value::from(oldest))
    );
}

/// Un «Annulla» rifiutato (la nota è troppo grande, il disco non scrive) non
/// ha annullato niente: l'offerta resta, per riprovare. Toglierla prima di
/// eseguirla faceva sparire il bottone insieme al ripristino da disfare.
#[test]
fn a_refused_undo_keeps_its_offer() {
    let (mut host, oldest) = two_versions();
    let revision = host.document_revision(&id("a.md")).unwrap().0;
    let undo = fub_abi::command::Undo::by_command(
        Text::key("x"),
        VERSION_RESTORE,
        serde_json::json!({ DOC: "a.md", TS: oldest }),
    );
    let offer = serde_json::json!({
        "doc": "a.md", "ts": oldest, "revision": revision, "undo": undo,
    });
    host.set_view_state("restore_undo", Some(offer.clone()))
        .unwrap();
    // Il doppio non ha comandi: l'annullamento risponde con un errore.
    assert!(on(A_UNDO_RESTORE, oldest, &mut host).is_err());
    assert_eq!(host.view_state("restore_undo").unwrap(), Some(offer));
}
