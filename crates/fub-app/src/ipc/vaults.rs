//! Comandi IPC dei vault: aprire, elencare, scegliere il corrente, chiudere, ricordare.

use std::sync::mpsc::{RecvTimeoutError, TryRecvError};

use fub_abi::text::{Arg, Text};

use super::*;

/// I vault aperti e quale è il corrente (§9.6): rispecchiato da `OpenVaults` in
/// `apps/client/src/host/contract.ts`.
///
/// Il "corrente" è una comodità della shell e non un'assunzione del backend:
/// serve a chi non nomina un vault, e chi ne ha due davanti li nomina.
#[derive(serde::Serialize)]
pub struct OpenVaults {
    pub roots: Vec<String>,
    pub current: Option<String>,
}

/// Apre un vault e lo rende corrente. Fuori dal thread principale, nella
/// corsia dell'indice (`domande::CORSIA_INDICE`): aprire monta i provider e
/// legge il disco, e una domanda mandata dopo deve trovare il vault nuovo.
#[tauri::command]
pub(crate) async fn open_vault(
    app: AppHandle,
    corsie: State<'_, domande::Corsie>,
    path: String,
) -> Result<VaultInfo, PluginError> {
    // Su mobile si monta il vault privato, che il backend risolve da sé nella
    // sandbox, o la cartella condivisa che il codice nativo ha consegnato per
    // un grant verificato (`mobile_open_shared`): nessun altro path.
    #[cfg(mobile)]
    return host_lane(
        app.clone(),
        &corsie,
        "vault open",
        domande::CORSIA_INDICE,
        move |host| {
            for_the_shell(
                host,
                None,
                mobile::open_mobile_vault(
                    host,
                    mobile::private_vault_root(&app).as_deref(),
                    app.try_state::<tree_access::TreeAccess>()
                        .and_then(|tree| tree.shared_root())
                        .as_deref(),
                    &path,
                ),
            )
        },
    )
    .await;
    #[cfg(not(mobile))]
    {
        let opened = open_vault_in_lane(app.clone(), &corsie, path).await;
        if opened.is_ok() {
            crate::promemoria::vault_opened(&app);
        }
        opened
    }
}

// Su mobile `open_vault` apre da sé: questa resta per il desktop e le prove.
#[cfg_attr(mobile, allow(dead_code))]
pub(crate) async fn open_vault_in_lane(
    source: impl HostSource + Clone,
    corsie: &domande::Corsie,
    path: String,
) -> Result<VaultInfo, PluginError> {
    // La domanda più semplice: se il disco risponde a questa, il resto
    // dell'apertura è lavoro e non attesa.
    let asks = |root: &Utf8Path| drop(std::fs::metadata(root.as_std_path()));
    open_vault_leaving_lane(source, corsie, path, asks, LANE_PATIENCE).await
}

/// Quanto un'apertura tiene la corsia dell'indice aspettando il disco del
/// vault, o il processo che lo tiene. Un disco sano risponde in millisecondi e
/// l'apertura non lascia mai il suo posto in fila; oltre, chi sceglie un altro
/// vault non deve aspettare lei. Sta sotto i dieci secondi dopo i quali la
/// shell manda comunque la scelta nuova (`apps/client/src/state/vault-queue.ts`).
#[cfg_attr(mobile, allow(dead_code))]
pub(crate) const LANE_PATIENCE: std::time::Duration = std::time::Duration::from_secs(8);

/// A che punto è un giro di apertura nella corsia.
#[cfg_attr(mobile, allow(dead_code))]
enum Opening {
    Done(VaultInfo),
    /// Il disco non ha ancora risposto: la sua domanda torna a chi aspetta.
    Silent(std::sync::mpsc::Receiver<()>),
    /// Un altro processo tiene il vault.
    Busy(PluginError),
}

/// Apre `path` nella corsia dell'indice, e la lascia libera se il disco o un
/// altro scrittore la terrebbero oltre `patience`: da lì aspetta fuori, senza
/// limite per il disco e fino a [`WRITER_PATIENCE`] per lo scrittore, e
/// rientra quando si può aprire. Una scelta venuta dopo la supera: allora non
/// apre più niente e risponde `Cancelled`.
///
/// `asks` è la domanda al disco; gira su un thread suo, perché un disco di rete
/// caduto può non farla tornare mai.
#[cfg_attr(mobile, allow(dead_code))]
pub(crate) async fn open_vault_leaving_lane(
    source: impl HostSource + Clone,
    corsie: &domande::Corsie,
    path: String,
    asks: impl FnOnce(&Utf8Path) + Send + 'static,
    patience: std::time::Duration,
) -> Result<VaultInfo, PluginError> {
    let choice = corsie.scelta();
    let root = Utf8PathBuf::from(path);
    let started = std::time::Instant::now();
    let (answers, answered) = std::sync::mpsc::channel();
    let asked = root.clone();
    // Il mittente cade con il thread, anche se non parte o se va in panico:
    // vale come risposta, e l'errore vero lo dà l'apertura.
    let _ = std::thread::Builder::new()
        .name("fub-disco-vault".into())
        .spawn(move || {
            let _answers: std::sync::mpsc::Sender<()> = answers;
            asks(&asked);
        });
    let mut disk = Some(answered);
    let mut patience = patience;
    // Il lock di scrittura fra processi lo prende l'host aprendo, e lo lascia
    // chiudendo: qui non c'è niente da tenere. Un altro scrittore è un
    // conflitto con la sua chiave, che la shell legge come frase, ma solo dopo
    // averlo aspettato un poco: vedi [`open_waiting_for_writer`].
    loop {
        let (mine, dir, disk_now) = (choice.clone(), root.clone(), disk.take());
        let turn = host_lane(
            source.clone(),
            corsie,
            "vault open",
            domande::CORSIA_INDICE,
            move |host| {
                if mine.superata() {
                    return Err(overtaken(&dir));
                }
                let entered = std::time::Instant::now();
                if let Some(disk) = disk_now {
                    if disk.recv_timeout(patience) == Err(RecvTimeoutError::Timeout) {
                        return Ok(Opening::Silent(disk));
                    }
                }
                let left = patience.saturating_sub(entered.elapsed());
                match open_waiting_for_writer(host, &dir, left, WRITER_POLL) {
                    Err(busy) if fub_host::automation::is_writer_busy(&busy) => {
                        for_the_shell(host, None, Err(busy)).or_else(|busy| Ok(Opening::Busy(busy)))
                    }
                    outcome => for_the_shell(host, None, outcome).map(Opening::Done),
                }
            },
        )
        .await?;
        match turn {
            Opening::Done(info) => return Ok(info),
            Opening::Busy(busy) if started.elapsed() >= WRITER_PATIENCE => return Err(busy),
            Opening::Busy(_) => tokio::time::sleep(WRITER_POLL).await,
            Opening::Silent(disk) => {
                tracing::warn!(target: "fub.app", "the vault's disk does not answer, waiting aside");
                while disk.try_recv() == Err(TryRecvError::Empty) {
                    if choice.superata() {
                        return Err(overtaken(&root));
                    }
                    tokio::time::sleep(WRITER_POLL).await;
                }
            }
        }
        // Il posto in fila è già perso: da qui un tentativo alla volta.
        patience = std::time::Duration::ZERO;
    }
}

#[cfg_attr(mobile, allow(dead_code))]
fn overtaken(root: &Utf8Path) -> PluginError {
    PluginError::Cancelled(Text::message(
        "host.vault.overtaken",
        vec![Arg::text("root", root.as_str())],
    ))
}

/// Quanto l'app aspetta che un altro processo lasci il vault prima di dire
/// che lo tiene. Un'istanza appena chiusa lo lascia solo alla fine della sua
/// chiusura (indici, dati dei plugin, il lease per ultimo), e su un vault di
/// centinaia di migliaia di note ci vogliono decine di secondi: chi riapre
/// Fub in quel tempo non deve trovare il vault «aperto altrove».
pub(crate) const WRITER_PATIENCE: std::time::Duration = std::time::Duration::from_secs(90);
/// Ogni quanto si riprova a prendere il lease mentre si aspetta.
pub(crate) const WRITER_POLL: std::time::Duration = std::time::Duration::from_millis(250);

/// Apre `root`; se un altro processo ne tiene il lease di scrittura, riprova
/// fino a `patience` e solo dopo restituisce il conflitto.
///
/// Sull'app un secondo processo che tiene il vault è quasi sempre un'istanza
/// che sta finendo di chiudersi: una ancora viva avrebbe preso il nuovo avvio
/// con l'istanza unica. L'attesa sta qui e non nell'host, che resta senza
/// attese per la CLI e per chi ha già un altro modo di passare (l'host nativo
/// va per l'app); e il lease si chiede da capo a ogni giro, senza tenere
/// niente fra un tentativo e l'altro.
pub(crate) fn open_waiting_for_writer(
    host: &Host,
    root: &Utf8Path,
    patience: std::time::Duration,
    poll: std::time::Duration,
) -> Result<VaultInfo, PluginError> {
    let deadline = std::time::Instant::now() + patience;
    let mut said = false;
    loop {
        match host.open(root) {
            Err(error)
                if fub_host::automation::is_writer_busy(&error)
                    && std::time::Instant::now() < deadline =>
            {
                if !said {
                    said = true;
                    tracing::info!(
                        target: "fub.app",
                        "vault held by another process, waiting for it to let go"
                    );
                }
                std::thread::sleep(poll);
            }
            outcome => return outcome,
        }
    }
}

// --- i vault aperti (§9.6) -------------------------------------------------
//
// L'host tiene una **mappa** di sessioni e sa qual è la corrente: ogni comando
// qui sotto accetta un `vault` opzionale, e chi non lo passa parla con la
// corrente — che è ciò che la shell fa oggi, con una finestra sola. I tre
// comandi che seguono sono il minimo che serve a chi vorrà fare altrimenti: sapere
// quali sono aperti, sceglierne uno, e chiuderne uno senza chiudere l'app.

/// I vault aperti, e quale è il corrente.
#[tauri::command]
pub(crate) fn list_vaults(host: State<Host>) -> OpenVaults {
    OpenVaults {
        roots: host.vaults().into_iter().map(|r| r.to_string()).collect(),
        current: host.current().map(|r| r.to_string()),
    }
}

/// Rende corrente un vault già aperto. Aprirne uno nuovo lo fa `open_vault`,
/// che lo rende corrente da sé. Nella corsia dell'indice: una domanda senza
/// vault mandata dopo parla con quello scelto qui.
#[tauri::command]
pub(crate) async fn set_current_vault(
    app: AppHandle,
    corsie: State<'_, domande::Corsie>,
    path: String,
) -> Result<(), PluginError> {
    set_current_vault_in_lane(app, &corsie, path).await
}

pub(crate) async fn set_current_vault_in_lane(
    source: impl HostSource,
    corsie: &domande::Corsie,
    path: String,
) -> Result<(), PluginError> {
    corsie.scelta();
    host_lane(
        source,
        corsie,
        "current vault",
        domande::CORSIA_INDICE,
        move |host| host.set_current(&Utf8PathBuf::from(path)),
    )
    .await
}

/// Chiude un vault: flush, `close` degli indici, disattivazione dei plugin
/// (§9.5). Restituisce **ciò che è andato storto chiudendo**, che non è un
/// motivo per non chiudere: la lista è quasi sempre vuota, e quando non lo è
/// dice cosa non è diventato durevole — **con la specie di ciascuno**, come
/// ogni altro errore che esce di qui (decisione 0041): una lista di frasi
/// avrebbe fatto la stessa figura a schermo e tolto alla shell l'unica cosa su
/// cui può ramificare.
/// Una finestra documento attiva trattiene quel vault: chiuderlo prima della
/// conferma di distruzione nativa perderebbe la sessione autorevole.
/// Nella corsia dell'indice, in fila con l'apertura: chiudere e riaprire lo
/// stesso vault di fila lo lascia aperto.
#[tauri::command]
pub(crate) async fn close_vault(
    app: AppHandle,
    corsie: State<'_, domande::Corsie>,
    path: String,
) -> Result<Vec<PluginError>, PluginError> {
    close_vault_in_lane(app, &corsie, path).await
}

pub(crate) async fn close_vault_in_lane(
    source: impl WindowsSource,
    corsie: &domande::Corsie,
    path: String,
) -> Result<Vec<PluginError>, PluginError> {
    let choice = corsie.posto();
    vault_port(source, corsie, "vault close", move |host, windows| {
        // Chiudere il vault che si guarda è una scelta come aprirne un altro:
        // un'apertura rimasta ad aspettare il disco non deve arrivarle dietro.
        let looked_at = host.current().is_some_and(|current| current == path);
        let faults = document_windows::close_vault(host, windows, &path)?;
        if looked_at {
            choice.vale();
        }
        Ok(faults)
    })
    .await
}

/// Il lavoro di un comando che chiude o cambia un vault davanti alle finestre
/// documento (`close_vault`, la demo), nella corsia dell'indice, in fila con
/// `open_vault` e `set_current_vault`.
pub(crate) async fn vault_port<T, F>(
    source: impl WindowsSource,
    corsie: &domande::Corsie,
    cosa: &'static str,
    work: F,
) -> Result<T, PluginError>
where
    T: Send + 'static,
    F: FnOnce(&Host, &document_windows::DocumentWindows) -> Result<T, PluginError> + Send + 'static,
{
    corsie
        .chiedi(cosa, domande::CORSIA_INDICE.into(), move || {
            source.with_windows(work)
        })
        .await
}

/// Path del vault da aprire all'avvio: l'override di ambiente (`FUB_VAULT`)
/// se non vuoto, altrimenti l'ultimo vault aperto ancora sul disco. Il
/// frontend lo legge e apre il vault senza passare dal dialogo. Su mobile è il
/// vault privato, se è la scelta salvata.
#[tauri::command]
pub(crate) fn initial_vault(app: AppHandle, host: State<Host>) -> Option<String> {
    #[cfg(mobile)]
    {
        let _ = host;
        mobile::initial_private_vault(&app)
    }
    #[cfg(not(mobile))]
    {
        let _ = app;
        fub_host::initial_vault().or_else(|| host.last_vault())
    }
}

/// **L'avviso di sessione** (§25.5): la diagnosi «la cartella di configurazione
/// non si può scrivere» (o non c'è), come `Event::Trouble` di severità
/// `Warning`, una volta per sessione.
///
/// È un **tiraggio** e non una spinta all'avvio: quando la diagnosi nasce
/// (`install_logging`) non esiste ancora né l'handle del webview né il ponte —
/// che parte al primo vault aperto — né l'ascoltatore della shell. Una spinta
/// a quell'ora sarebbe emessa nel vuoto e persa in silenzio; un comando chiesto
/// dalla shell dopo che il router è attaccato è l'unico istante in cui la
/// consegna è garantita dall'ordine dell'IPC. Il secondo chiamante (un test, un
/// altro frontend) trova la risposta già consumata: `None`.
///
/// La shell lo chiede a ogni avvio dopo aver montato la guardia di chiusura:
/// dalla finestra principale dice anche che un'uscita chiesta dal sistema può
/// arrivarle (`segnali`).
#[tauri::command]
pub(crate) fn session_notice(
    webview: tauri::Webview,
    host: State<Host>,
) -> Option<fub_abi::Notice> {
    #[cfg(target_os = "linux")]
    if webview.label() == "main" {
        crate::segnali::pagina_ascolta(webview.app_handle());
    }
    #[cfg(not(target_os = "linux"))]
    let _ = webview;
    host.session_notice()
}

// I vault conosciuti e le scorciatoie proposte da un vault stanno nella
// corsia dell'indice (`data_port`): l'elenco lo aggiorna anche `open_vault`,
// e le scorciatoie adottate sono impostazioni che le domande leggono.

/// I vault che questa macchina conosce: preferiti, poi recenti.
#[tauri::command]
pub(crate) async fn known_vaults(
    app: AppHandle,
    corsie: State<'_, domande::Corsie>,
) -> Result<Vec<VaultEntry>, PluginError> {
    data_port(app, &corsie, "known vaults", |host| Ok(host.known_vaults())).await
}

#[tauri::command]
pub(crate) async fn set_vault_favorite(
    app: AppHandle,
    corsie: State<'_, domande::Corsie>,
    path: String,
    favorite: bool,
) -> Result<(), PluginError> {
    data_port(app, &corsie, "known vaults", move |host| {
        host.set_vault_favorite(&Utf8PathBuf::from(path), favorite)
    })
    .await
}

/// L'aspetto con cui un vault compare nell'elenco: **tutto quanto**, nelle
/// stesse forme in cui `known_vaults` lo restituisce. L'icona che non c'è è
/// `null`, il nome che nessuno ha scelto è la stringa vuota — e questa è
/// l'unica lettura possibile della firma, che è ciò che un `null` sul nome non
/// sarebbe stato.
#[tauri::command]
pub(crate) async fn set_vault_look(
    app: AppHandle,
    corsie: State<'_, domande::Corsie>,
    path: String,
    icon: Option<String>,
    name: String,
) -> Result<(), PluginError> {
    data_port(app, &corsie, "known vaults", move |host| {
        host.set_vault_look(&Utf8PathBuf::from(path), icon, name)
    })
    .await
}

/// Toglie un vault dall'elenco dei conosciuti. **Non lo cancella dal disco.**
#[tauri::command]
pub(crate) async fn forget_vault(
    app: AppHandle,
    corsie: State<'_, domande::Corsie>,
    path: String,
) -> Result<(), PluginError> {
    data_port(app, &corsie, "known vaults", move |host| {
        host.forget_vault(&Utf8PathBuf::from(path))
    })
    .await
}
