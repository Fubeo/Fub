//! **Il notificatore dei promemoria**: con l'app aperta, la notifica del
//! sistema all'ora scritta nel `⏰` di un compito, e il clic che apre la nota.
//!
//! # Chi decide cosa
//!
//! Cosa è un promemoria e quando suona non si decide qui: l'indice è del
//! componente dei compiti (`fub_features::tasks::reminders`), la regola dello
//! sguardo pure ([`ReminderWatch`]), e il permesso è del `Guard` del vault
//! (`fub:notifications`, dichiarato da `fub.tasks`). Qui c'è solo ciò che il
//! kernel non può fare: un filo che si sveglia a ogni minuto, la notifica del
//! sistema (`notify-rust`, la stessa libreria che usa il plugin delle notifiche
//! di Tauri) e il clic, che diventa un `fub://open` come quello che arriva da
//! fuori, nella stessa coda.
//!
//! Il permesso si chiede **a ogni minuto**, come lo chiede il cancello: un
//! interruttore spento nelle impostazioni vale dalla notifica dopo. Spento, lo
//! sguardo va avanti lo stesso, così riaccendendolo non arriva la raffica di
//! ciò che è suonato nel frattempo: quei promemoria restano nella nota e
//! nell'elenco all'avvio.
//!
//! # Il sistema che rifiuta
//!
//! Un sistema senza servizio di notifiche (Linux senza un demone che risponda
//! su D-Bus), o con le notifiche negate a Fub, rende un errore da `show`: va
//! nel log, una riga per sguardo e non una per promemoria, e l'app non si
//! ferma. Il promemoria resta nella nota.
//!
//! # Ciò che si è visto
//!
//! Un promemoria la cui notifica il sistema ha accettato si ricorda nello
//! stato di vista della shell, per questa macchina e questo vault
//! ([`RUNG_KEY`]): l'elenco dei promemoria passati, al prossimo avvio, di
//! serie non lo ripete. Una notifica rifiutata, o quella che conta gli altri
//! senza nominarli, non conta come vista, e quei promemoria tornano
//! nell'elenco ([`ring`]).
//!
//! # Quanti fili
//!
//! Il clic si aspetta su un filo per notifica, perché l'attesa di
//! `notify-rust` è bloccante. Una notifica che nessuno chiude può restare nel
//! centro notifiche per giorni: i fili in attesa sono al più
//! [`WAITING_MAX`], e oltre quel numero la notifica si mostra senza aspettare
//! il clic, che è meglio di nessuna notifica e di un filo per promemoria.

use std::collections::HashMap;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use camino::Utf8PathBuf;
use fub_abi::Locale;
use fub_host::reminders::{
    notification_more, notification_words, NotificationWords, ReminderEntry, ReminderList,
    ReminderWatch, RemindersQuery, WatchStep, TASKS_ID,
};
use fub_host::Host;
use fub_kernel::Capability;
use tauri::{AppHandle, Manager};

/// Quanti fili aspettano al più il clic su una notifica.
const WAITING_MAX: usize = 16;

/// Quante notifiche si mostrano al più in uno sguardo. Mille promemoria alla
/// stessa ora sono mille righe nell'elenco, non mille notifiche: oltre questo
/// numero se ne mostra una che dice quante ne restano.
const SHOWN_MAX: usize = 5;

/// L'azione del clic sul corpo della notifica, quella che D-Bus chiama
/// `default`.
const OPEN_ACTION: &str = "default";

/// Avvia il notificatore, su un filo suo. Una volta per processo.
pub(crate) fn start(app: &AppHandle) {
    prepare_platform(app);
    let app_of_thread = app;
    let app = app.clone();
    let waiting = Arc::new(AtomicUsize::new(0));
    let started = std::thread::Builder::new()
        .name("fub-promemoria".into())
        .spawn(move || watch_forever(&app, &waiting));
    match started {
        Ok(thread) => {
            app_of_thread.manage(Watcher(thread.thread().clone()));
        }
        Err(error) => {
            tracing::warn!(target: "fub.app", %error, "notificatore dei promemoria non avviato");
        }
    }
}

/// Il filo del notificatore, per svegliarlo prima del minuto.
struct Watcher(std::thread::Thread);

/// Un vault si è appena aperto: il suo primo sguardo è adesso. Al minuto dopo
/// sarebbe tardi: un promemoria delle 9:00 in un vault aperto alle 8:59 non
/// starebbe né nell'elenco dei passati né fra le notifiche.
pub(crate) fn vault_opened(app: &AppHandle) {
    if let Some(watcher) = app.try_state::<Watcher>() {
        watcher.0.unpark();
    }
}

/// macOS e Windows vogliono sapere a nome di quale applicazione si notifica:
/// l'identificativo del bundle, o in sviluppo quello del terminale, perché un
/// binario non installato non ha un'identità registrata presso il sistema.
fn prepare_platform(app: &AppHandle) {
    #[cfg(target_os = "macos")]
    {
        let identifier = if tauri::is_dev() {
            "com.apple.Terminal".to_string()
        } else {
            app.config().identifier.clone()
        };
        if let Err(error) = notify_rust::set_application(&identifier) {
            tracing::warn!(target: "fub.app", %error, "identità delle notifiche non impostata");
        }
    }
    #[cfg(not(target_os = "macos"))]
    let _ = app;
}

fn watch_forever(app: &AppHandle, waiting: &Arc<AtomicUsize>) {
    let mut watches: HashMap<Utf8PathBuf, ReminderWatch> = HashMap::new();
    loop {
        let host = app.state::<Host>();
        let open = host.vaults();
        // Un vault chiuso perde il suo sguardo: riaperto, ricomincia come
        // all'avvio, e ciò che è passato va nell'elenco.
        watches.retain(|root, _| open.contains(root));
        for root in open {
            let watch = watches.entry(root.clone()).or_default();
            look(app, &host, &root, watch, waiting);
        }
        // Un vault che si apre lo sveglia prima ([`vault_opened`]); uno
        // sguardo in più nello stesso minuto non chiede niente.
        std::thread::park_timeout(until_next_minute());
    }
}

/// Fino al prossimo minuto intero, più un margine: lo sguardo cade appena
/// dopo che l'ora del muro è cambiata, non appena prima.
fn until_next_minute() -> Duration {
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    Duration::from_millis(60_000 - millis % 60_000 + 250)
}

/// Uno sguardo su un vault: l'ora del muro, i promemoria arrivati, il permesso
/// e le notifiche.
fn look(
    app: &AppHandle,
    host: &Host,
    root: &Utf8PathBuf,
    watch: &mut ReminderWatch,
    waiting: &Arc<AtomicUsize>,
) {
    let vault = Some(root.as_str());
    let Ok((now, locale)) = host.wall_minute(vault) else {
        return;
    };
    let WatchStep::Ask { after, until } = watch.look(now) else {
        return;
    };
    match host.component_allows(vault, TASKS_ID, Capability::Notifications) {
        Ok(true) => {}
        // Spento, o il componente dei compiti non c'è: lo sguardo è già
        // andato avanti, e non si notifica niente.
        Ok(false) | Err(_) => return,
    }
    let due = host
        .query_index(
            vault,
            RemindersQuery::between(Some(after), Some(until)).to_index_query(),
        )
        .and_then(ReminderList::from_index_result);
    let due = match due {
        Ok(list) => list,
        Err(error) => {
            tracing::warn!(target: "fub.app", %error, "promemoria non letti");
            return;
        }
    };
    if due.reminders.is_empty() {
        return;
    }
    let words = notification_words(&locale, fub_host::settings::CORE_DEFAULT_LOCALE);
    let planned = plan(&due, SHOWN_MAX);
    let (shown, refused) = ring(&planned, |planned| {
        show(app, &words, planned.notice(root, &locale), waiting)
    });
    if let Some(error) = refused {
        tracing::warn!(target: "fub.app", %error, "il sistema ha rifiutato una notifica");
    }
    if !shown.is_empty() {
        remember_rung(host, vault, &shown);
    }
}

/// Mostra le notifiche pianificate e dice quali promemoria **si sono visti**:
/// solo quelli con una notifica loro che il sistema ha accettato. Una notifica
/// rifiutata non conta, e nemmeno quella che conta gli altri senza nominarli:
/// quei promemoria tornano nell'elenco del prossimo avvio. Rende anche
/// l'ultimo rifiuto, per il registro.
fn ring<'a, E>(
    planned: &[NoticeOf<'a>],
    mut show: impl FnMut(&NoticeOf<'a>) -> Result<(), E>,
) -> (Vec<&'a ReminderEntry>, Option<E>) {
    let mut shown = Vec::new();
    let mut refused = None;
    for each in planned {
        match show(each) {
            Ok(()) => {
                if let NoticeOf::One(entry) = each {
                    shown.push(*entry);
                }
            }
            Err(error) => refused = Some(error),
        }
    }
    (shown, refused)
}

/// La chiave dello stato di vista della shell dove si ricordano i promemoria
/// già suonati a schermo: la legge l'elenco all'avvio
/// (`apps/client/src/panels/reminders.ts`), che di serie non li ripete.
///
/// Sta nello stato di vista perché è un fatto di **questa macchina** e di
/// questo vault, non della nota: la notifica l'ha vista chi stava qui, e un
/// altro computer con lo stesso vault non l'ha vista. Il file è quello della
/// macchina (`view-state.json`), con lo schema che ha già; chi scrive la
/// chiave è solo questo filo, la shell la legge e basta.
const RUNG_KEY: &str = "reminders.rung";
/// La versione della forma del valore: un'altra si butta e si riparte.
const RUNG_VERSION: u32 = 1;
/// Quanti se ne ricordano al più, i più recenti per ora. Dimenticarne uno
/// vecchio vuol dire al più rivederlo nell'elenco, che è il verso sicuro.
const RUNG_MAX: usize = 500;

/// Un promemoria suonato. Senza il byte del compito, che si sposta quando si
/// scrive sopra di lui: la nota, l'ora e il testo lo riconoscono anche dopo.
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
struct Rung {
    doc: String,
    when: String,
    text: String,
}

#[derive(Debug, Default, serde::Serialize, serde::Deserialize)]
struct RungState {
    version: u32,
    rung: Vec<Rung>,
}

/// Aggiunge i promemoria appena suonati a quelli che lo stato di vista
/// ricordava. Un valore che non si legge, o di un'altra versione, si butta:
/// il peggio è che un promemoria già suonato torni nell'elenco.
fn rung_with(previous: Option<serde_json::Value>, shown: &[&ReminderEntry]) -> serde_json::Value {
    let mut state = previous
        .and_then(|value| serde_json::from_value::<RungState>(value).ok())
        .filter(|state| state.version == RUNG_VERSION)
        .unwrap_or_default();
    state.version = RUNG_VERSION;
    for entry in shown {
        let each = Rung {
            doc: entry.doc.as_str().to_string(),
            when: entry.when.clone(),
            text: entry.text.clone(),
        };
        if !state.rung.contains(&each) {
            state.rung.push(each);
        }
    }
    // Stabile: a pari ora resta l'ordine d'arrivo.
    state.rung.sort_by(|a, b| a.when.cmp(&b.when));
    let extra = state.rung.len().saturating_sub(RUNG_MAX);
    state.rung.drain(..extra);
    serde_json::to_value(state).unwrap_or(serde_json::Value::Null)
}

/// Scrive nello stato di vista che questi promemoria si sono visti. Se non si
/// scrive lo dice il registro, e al prossimo avvio tornano nell'elenco.
fn remember_rung(host: &Host, vault: Option<&str>, shown: &[&ReminderEntry]) {
    let owner = crate::ipc::SHELL_OWNER;
    let instance = crate::ipc::SHELL_INSTANCE;
    let written = host
        .view_state(vault, owner, instance, RUNG_KEY)
        .and_then(|previous| {
            let value = rung_with(previous, shown);
            host.set_view_state(vault, owner, instance, RUNG_KEY, Some(value))
        });
    if let Err(error) = written {
        tracing::warn!(target: "fub.app", %error, "promemoria suonati non ricordati");
    }
}

/// Una notifica da mostrare: il testo, e la nota che il clic apre.
#[derive(Debug, PartialEq, Eq)]
struct Notice {
    body: String,
    link: Option<String>,
}

/// Le notifiche di uno sguardo: una per promemoria fino a `max`, e oltre una
/// sola che li conta, senza collegamento (l'elenco è nella vista dei compiti).
fn plan(due: &ReminderList, max: usize) -> Vec<NoticeOf<'_>> {
    let total = due.reminders.len();
    if total <= max && !due.more {
        return due.reminders.iter().map(NoticeOf::One).collect();
    }
    let mut out: Vec<NoticeOf<'_>> = due
        .reminders
        .iter()
        .take(max - 1)
        .map(NoticeOf::One)
        .collect();
    out.push(NoticeOf::More {
        count: total - (max - 1),
        more: due.more,
    });
    out
}

/// Una notifica pianificata, prima di avere il vault e le parole.
#[derive(Debug, PartialEq, Eq)]
enum NoticeOf<'a> {
    One(&'a ReminderEntry),
    /// `count` promemoria in più (e altri ancora se `more`).
    More {
        count: usize,
        more: bool,
    },
}

impl NoticeOf<'_> {
    fn notice(&self, root: &Utf8PathBuf, locale: &Locale) -> Notice {
        match self {
            NoticeOf::One(entry) => Notice {
                body: format!("{}\n{}", entry.text, note_name(entry.doc.as_str())),
                link: Some(open_link(root, entry)),
            },
            NoticeOf::More { count, more } => Notice {
                body: notification_more(
                    locale,
                    fub_host::settings::CORE_DEFAULT_LOCALE,
                    *count,
                    *more,
                ),
                link: None,
            },
        }
    }
}

/// Il nome della nota come lo si legge: senza cartelle e senza `.md`.
fn note_name(doc: &str) -> &str {
    let name = doc.rsplit('/').next().unwrap_or(doc);
    name.strip_suffix(".md").unwrap_or(name)
}

/// Il collegamento che il clic manda nella coda dei `fub://`: la nota del
/// compito nel suo vault, sulla sezione che lo contiene.
fn open_link(root: &Utf8PathBuf, entry: &ReminderEntry) -> String {
    let mut link = format!(
        "fub://open?vault={}&note={}",
        query_encode(root.as_str()),
        query_encode(entry.doc.as_str())
    );
    if let Some(heading) = &entry.heading {
        link.push_str("&heading=");
        link.push_str(&query_encode(heading));
    }
    link
}

/// Un valore dentro la query di un `fub://`: tutto ciò che non è una lettera,
/// una cifra, `-._~` o `/` diventa `%XX`, così `&`, `=`, `#` e `+` di un
/// nome di nota non spezzano il collegamento.
fn query_encode(value: &str) -> String {
    const HEX: &[u8; 16] = b"0123456789ABCDEF";
    let mut out = String::with_capacity(value.len());
    for byte in value.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'.' | b'_' | b'~' | b'/') {
            out.push(byte as char);
        } else {
            out.push('%');
            out.push(HEX[(byte >> 4) as usize] as char);
            out.push(HEX[(byte & 0x0f) as usize] as char);
        }
    }
    out
}

/// Mostra una notifica, e se ha un collegamento aspetta il clic su un filo
/// suo (al più [`WAITING_MAX`]).
fn show(
    app: &AppHandle,
    words: &NotificationWords,
    notice: Notice,
    waiting: &Arc<AtomicUsize>,
) -> Result<(), notify_rust::error::Error> {
    let mut notification = notify_rust::Notification::new();
    notification
        .summary(&words.title)
        .body(&notice.body)
        .appname("Fub");
    #[cfg(windows)]
    if !tauri::is_dev() {
        notification.app_id(&app.config().identifier);
    }
    let Some(link) = notice.link else {
        notification.show()?;
        return Ok(());
    };
    notification.action(OPEN_ACTION, &words.open);
    let handle = notification.show()?;
    if waiting.fetch_add(1, Ordering::SeqCst) >= WAITING_MAX {
        waiting.fetch_sub(1, Ordering::SeqCst);
        return Ok(());
    }
    let app = app.clone();
    let waiting_now = Arc::clone(waiting);
    let spawned = std::thread::Builder::new()
        .name("fub-promemoria-clic".into())
        .spawn(move || {
            handle.wait_for_action(|action| {
                if action != "__closed" {
                    crate::forward_uri(&app, &link);
                    if let Some(window) = app.get_webview_window("main") {
                        let _ = window.unminimize();
                        let _ = window.show();
                        let _ = window.set_focus();
                    }
                }
            });
            waiting_now.fetch_sub(1, Ordering::SeqCst);
        });
    if spawned.is_err() {
        waiting.fetch_sub(1, Ordering::SeqCst);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use fub_abi::model::DocId;

    fn entry(doc: &str, text: &str, heading: Option<&str>) -> ReminderEntry {
        ReminderEntry {
            doc: DocId::new(doc),
            at: 3,
            when: "2026-11-13 09:00".into(),
            text: text.into(),
            heading: heading.map(str::to_string),
        }
    }

    #[test]
    fn the_click_opens_the_note_of_the_task_on_its_section() {
        let root = Utf8PathBuf::from("/home/me/Il mio vault");
        let link = open_link(
            &root,
            &entry(
                "Lavoro/Riunioni & note #1.md",
                "Chiamare",
                Some("Oggi + domani"),
            ),
        );
        match crate::uri::handle_fub_uri(&link).expect("a valid fub:// link") {
            crate::uri::UriOutcome::Navigate {
                vault,
                note,
                heading,
                block,
                ..
            } => {
                assert_eq!(vault.as_deref(), Some("/home/me/Il mio vault"));
                assert_eq!(note.as_deref(), Some("Lavoro/Riunioni & note #1.md"));
                assert_eq!(heading.as_deref(), Some("Oggi + domani"));
                assert_eq!(block, None);
            }
            other => panic!("not a navigation: {other:?}"),
        }
        let without = open_link(&root, &entry("a.md", "Chiamare", None));
        assert!(!without.contains("heading"), "{without}");
    }

    #[test]
    fn many_reminders_at_once_are_a_few_notifications() {
        let list = |n: usize, more: bool| ReminderList {
            reminders: (0..n)
                .map(|i| entry(&format!("{i}.md"), "x", None))
                .collect(),
            more,
        };
        let three = list(3, false);
        assert_eq!(plan(&three, 5).len(), 3);
        let thousand = list(1_000, true);
        let planned = plan(&thousand, 5);
        assert_eq!(planned.len(), 5);
        assert_eq!(
            planned[4],
            NoticeOf::More {
                count: 996,
                more: true
            }
        );
        let root = Utf8PathBuf::from("/v");
        let it = Locale {
            language: "it".into(),
            ..Locale::default()
        };
        let summary = planned[4].notice(&root, &it);
        assert_eq!(
            summary.body,
            "Più di 996 altri promemoria: sono nella vista dei compiti."
        );
        assert_eq!(summary.link, None, "the list is in the tasks view");
        assert_eq!(planned[0].notice(&root, &it).body, "x\n0");
    }

    #[test]
    fn only_a_notification_the_system_accepted_counts_as_seen() {
        let reminders: Vec<ReminderEntry> = (0..7)
            .map(|i| entry(&format!("{i}.md"), "x", None))
            .collect();
        let due = ReminderList {
            reminders,
            more: false,
        };
        let planned = plan(&due, 5);
        // La seconda notifica la rifiuta il sistema.
        let mut calls = 0;
        let (shown, refused) = ring(&planned, |_| {
            calls += 1;
            if calls == 2 {
                Err("no D-Bus")
            } else {
                Ok(())
            }
        });
        assert_eq!(refused, Some("no D-Bus"));
        let docs: Vec<&str> = shown.iter().map(|e| e.doc.as_str()).collect();
        // «1.md» è stata rifiutata; dal «4.md» in poi li conta una notifica
        // sola, che non li nomina: tornano all'avvio.
        assert_eq!(docs, ["0.md", "2.md", "3.md"]);
        let (none, _) = ring(&planned, |_| Err::<(), _>("refused"));
        assert!(none.is_empty(), "a refused notification is not seen");
    }

    #[test]
    fn the_rung_reminders_are_remembered_without_repeats_and_with_a_ceiling() {
        let a = entry("a.md", "Chiama", None);
        let mut b = entry("b.md", "Paga", None);
        b.when = "2026-11-12 08:00".into();
        let first = rung_with(None, &[&a, &b]);
        assert_eq!(
            first,
            serde_json::json!({
                "version": 1,
                "rung": [
                    { "doc": "b.md", "when": "2026-11-12 08:00", "text": "Paga" },
                    { "doc": "a.md", "when": "2026-11-13 09:00", "text": "Chiama" },
                ],
            })
        );
        // Lo stesso promemoria suonato di nuovo non si ripete.
        assert_eq!(rung_with(Some(first.clone()), &[&a]), first);
        // Un valore che non si legge, o di un'altra versione, si butta.
        let fresh = rung_with(Some(serde_json::json!({ "version": 9, "rung": [] })), &[&a]);
        assert_eq!(fresh["rung"].as_array().map(Vec::len), Some(1));
        let fresh = rung_with(Some(serde_json::json!("rotto")), &[&a]);
        assert_eq!(fresh["rung"].as_array().map(Vec::len), Some(1));
        // Oltre il tetto restano i più recenti.
        let many: Vec<ReminderEntry> = (0..RUNG_MAX + 3)
            .map(|i| {
                let mut each = entry(&format!("{i}.md"), "x", None);
                each.when = format!("2026-11-13 {:02}:{:02}", i / 60 % 24, i % 60);
                each
            })
            .collect();
        let refs: Vec<&ReminderEntry> = many.iter().collect();
        let capped = rung_with(None, &refs);
        let kept = capped["rung"].as_array().expect("a list");
        assert_eq!(kept.len(), RUNG_MAX);
        assert_eq!(kept[0]["doc"], "3.md");
    }

    #[test]
    fn the_note_name_is_read_without_folders_and_extension() {
        assert_eq!(note_name("Lavoro/Riunioni.md"), "Riunioni");
        assert_eq!(note_name("a.md"), "a");
        assert_eq!(note_name("Disegno.fubdraw"), "Disegno.fubdraw");
    }
}
