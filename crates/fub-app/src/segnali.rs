//! I segnali con cui il sistema chiede di uscire (SIGTERM allo spegnimento e
//! all'uscita dalla sessione, SIGHUP e SIGINT da un terminale) chiudono Fub
//! dalla strada di sempre.
//!
//! Di serie un segnale termina il processo sul posto, e il testo degli ultimi
//! istanti, che non è ancora né nel file né nella bozza, si perde. Qui diventa
//! una richiesta di chiusura della finestra principale: la shell registra,
//! salva, e solo allora la finestra si distrugge
//! (`document_windows::finish_main_close`). Se la shell rifiuta la chiusura
//! perché del testo non ha una copia, il processo resta: chi spegne lo uccide
//! dopo la sua attesa, ma nel frattempo si è provato a salvare.
//!
//! Lo stesso segnale ripetuto entro [`INSISTE`] vale come di serie: un'app
//! bloccata si deve poter terminare. Segnali diversi, o lo stesso due volte
//! nello stesso istante, sono una richiesta sola: systemd con `SendSIGHUP=yes`
//! manda SIGTERM e SIGHUP insieme.
//!
//! **Il segnale arriva a tutti, e la pagina non deve sentirlo.** Un'app del
//! desktop sta in uno scope di systemd, che allo spegnimento manda SIGTERM a
//! ogni suo processo; Ctrl+C in un terminale va a tutto il gruppo. La pagina
//! cadrebbe prima di poter salvare. WebKit rimette le azioni di serie nei suoi
//! processi, ma non tocca la maschera, che un figlio eredita dal thread che lo
//! avvia: il thread della finestra, da cui WebKit avvia i suoi, tiene bloccati
//! i segnali di uscita ([`prepara`]). Pagina e rete escono da sé quando cade la
//! connessione con l'host, anche se l'host è ucciso. A ricevere sono i thread
//! del runtime, e da lì partono anche gli altri programmi: senza blocco, o non
//! si fermerebbero più.
//!
//! **Il rifiuto della pagina non è il suo silenzio.** Una pagina che non c'è
//! più non chiude niente: allora esce l'host, e resta la bozza. Lo stesso se la
//! pagina è bloccata: passata [`ATTESA`], una domanda a cui risponde qualunque
//! pagina viva dice se si è rifiutata (Fub resta) o se tace (Fub esce).
//!
//! **Chi non ha sentito non ha rifiutato.** Durante l'avvio, o se la pagina si
//! ricarica, la richiesta arriva quando la guardia della shell non ascolta
//! ancora. Finché è aperta si rimanda alla pagina che si dice pronta
//! ([`pagina_ascolta`]), e la sua attesa riparte da lì.

use std::marker::PhantomData;
use std::rc::Rc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use gtk::glib;
use parking_lot::Mutex;
use tauri::{AppHandle, Manager};

/// I segnali con cui il sistema chiede di uscire.
const DI_USCITA: [libc::c_int; 3] = [libc::SIGTERM, libc::SIGINT, libc::SIGHUP];

/// Entro quanto lo stesso segnale ripetuto è insistenza e non una richiesta nuova.
const INSISTE: Duration = Duration::from_secs(10);

/// Due segnali uguali più vicini di così sono lo stesso gesto, arrivato due volte.
const ISTANTE: Duration = Duration::from_millis(500);

/// Quanto si lascia alla shell per chiudere. Più della somma delle sue attese:
/// 20 secondi per registrare ciò che editor e campi tengono (`RECORD_WAIT_MS`,
/// `state/hold-surfaces.ts`) e 15 per le finestre di documento che non rispondono
/// (`HUNG_AFTER_MS`, `state/document-windows.ts`); il resto è dei salvataggi.
const ATTESA: Duration = Duration::from_secs(45);

/// Quanto si aspetta la risposta di una pagina viva.
const RISPOSTA: Duration = Duration::from_secs(5);

/// Quando è arrivato l'ultimo segnale di ogni specie.
#[derive(Default)]
struct Arrivi(Vec<(libc::c_int, Instant)>);

impl Arrivi {
    /// Chi manda `segnale` insiste: ha già mandato quello stesso da poco.
    fn insiste(&mut self, segnale: libc::c_int, adesso: Instant) -> bool {
        let Some((_, prima)) = self.0.iter_mut().find(|(ognuno, _)| *ognuno == segnale) else {
            self.0.push((segnale, adesso));
            return false;
        };
        let passato = adesso.saturating_duration_since(*prima);
        if passato < ISTANTE {
            return false;
        }
        *prima = adesso;
        passato < INSISTE
    }
}

/// Che cosa si sa della pagina, e che cosa le si è chiesto.
#[derive(Clone, Copy, Default)]
struct Pagina {
    /// Il suo processo è finito, e nessuna pagina nuova è partita.
    caduta: bool,
    /// Un segnale ha chiesto di uscire, e la pagina non ha ancora risposto.
    chiesta: bool,
    /// La guardia della shell di questa pagina ascolta le chiusure.
    ascolta: bool,
    /// Quale attesa vale: ogni pagina a cui si chiede ha la sua, e quella di
    /// prima scade per niente.
    attesa: u64,
    /// L'host esce senza aspettarla.
    esce: bool,
}

impl Pagina {
    /// Non c'è nessuno che possa salvare: vero una volta sola.
    fn da_sola(&mut self) -> bool {
        let esce = self.caduta && self.chiesta && !self.esce;
        self.esce |= esce;
        esce
    }

    /// Un segnale chiede di uscire. L'attesa che comincia, o `None` se una
    /// richiesta è già aperta: un secondo segnale non rimanda il suo termine.
    fn chiede(&mut self) -> Option<u64> {
        (!std::mem::replace(&mut self.chiesta, true)).then(|| self.nuova_attesa())
    }

    /// Una pagina nuova parte, e non ascolta ancora. Con una richiesta aperta ha
    /// il tempo di avviarsi.
    fn parte(&mut self) -> Option<u64> {
        self.caduta = false;
        self.ascolta = false;
        self.chiesta.then(|| self.nuova_attesa())
    }

    /// La guardia della pagina ascolta. Con una richiesta aperta le si manda, e
    /// comincia la sua attesa; la seconda volta della stessa pagina no.
    fn sente(&mut self) -> Option<u64> {
        let prima = !std::mem::replace(&mut self.ascolta, true);
        (prima && self.chiesta).then(|| self.nuova_attesa())
    }

    fn nuova_attesa(&mut self) -> u64 {
        self.attesa += 1;
        self.attesa
    }

    /// `attesa` è quella che vale, e la richiesta è ancora aperta.
    fn vale(&self, attesa: u64) -> bool {
        self.chiesta && self.attesa == attesa
    }

    /// La pagina ha risposto alla domanda di `attesa`, o no. Una pagina viva che
    /// ha sentito e non si è chiusa ha rifiutato, e la richiesta finisce lì; una
    /// viva che non ascolta non ha rifiutato niente, e la richiesta resta aperta.
    fn risponde(&mut self, attesa: u64, viva: bool) {
        if !self.vale(attesa) {
            return;
        }
        if !viva {
            self.caduta = true;
        } else if self.ascolta {
            self.chiesta = false;
        }
    }
}

/// Lo stato dell'uscita, gestito dall'app.
#[derive(Default)]
pub struct Uscita(Mutex<Pagina>);

impl Uscita {
    /// L'host ha deciso di uscire senza la pagina: `ExitRequested` non si ferma.
    pub fn decisa(&self) -> bool {
        self.0.lock().esce
    }
}

/// Una pagina nuova è partita nella finestra principale: al posto di quella
/// caduta, o perché si è ricaricata.
pub fn pagina_nuova(app: &AppHandle) {
    let Some(uscita) = app.try_state::<Uscita>() else {
        return;
    };
    let attesa = uscita.0.lock().parte();
    if let Some(attesa) = attesa {
        aspetta(app, attesa);
    }
}

/// La shell della finestra principale ha montato la guardia di chiusura. Lo dice
/// il primo `session_notice`, che chiede a ogni avvio dopo averla montata.
pub fn pagina_ascolta(app: &AppHandle) {
    let Some(uscita) = app.try_state::<Uscita>() else {
        return;
    };
    let attesa = uscita.0.lock().sente();
    if let Some(attesa) = attesa {
        tracing::info!(target: "fub.app", "the page can hear now: asking it to quit again");
        manda(app);
        aspetta(app, attesa);
    }
}

/// La finestra principale ha chiesto di chiudersi: se la sua pagina non c'è più
/// nessuno risponderebbe, e l'app esce.
pub fn chiusura_chiesta(app: &AppHandle) {
    aggiorna(app, |pagina| {
        if pagina.caduta {
            pagina.chiesta = true;
        }
    });
}

/// Cambia ciò che si sa della pagina, ed esce se non resta nessuno a chiudere.
fn aggiorna(app: &AppHandle, cambia: impl FnOnce(&mut Pagina)) {
    let Some(uscita) = app.try_state::<Uscita>() else {
        return;
    };
    let esce = {
        let mut pagina = uscita.0.lock();
        cambia(&mut pagina);
        pagina.da_sola()
    };
    if esce {
        tracing::warn!(target: "fub.app", "the page is gone: Fub quits, the drafts stay");
        app.exit(0);
    }
}

/// Chi ha avviato il processo ha chiesto di ignorare il segnale (`nohup`).
fn ignorato(segnale: libc::c_int) -> bool {
    // SAFETY: `sigaction` con l'azione nuova nulla legge soltanto quella di
    // adesso dentro `azione`, che è valida e azzerata.
    unsafe {
        let mut azione: libc::sigaction = std::mem::zeroed();
        libc::sigaction(segnale, std::ptr::null(), &mut azione) == 0
            && azione.sa_sigaction == libc::SIG_IGN
    }
}

/// Blocca (`SIG_BLOCK`) o sblocca (`SIG_UNBLOCK`) i segnali di uscita nel thread
/// che chiama. Chi nasce da lui, thread o processo, parte con la sua maschera.
fn maschera(come: libc::c_int) {
    // SAFETY: `insieme` è locale, e `sigemptyset` lo inizializza prima di ogni
    // altro uso; la maschera di prima non si chiede (puntatore nullo).
    let esito = unsafe {
        let mut insieme: libc::sigset_t = std::mem::zeroed();
        libc::sigemptyset(&mut insieme);
        for segnale in DI_USCITA {
            libc::sigaddset(&mut insieme, segnale);
        }
        libc::pthread_sigmask(come, &insieme, std::ptr::null_mut())
    };
    if esito != 0 {
        tracing::warn!(target: "fub.app", esito, "signal mask not changed");
    }
}

/// Fa nascere i processi di WebKit sordi ai segnali di uscita. Va chiamata dal
/// thread principale, prima che nasca una finestra: da qui in poi li tiene
/// bloccati, perché WebKit avvia un processo anche per una finestra nuova o per
/// una pagina caduta.
///
/// Il runtime nasce prima del blocco: i suoi thread ricevono i segnali, e i
/// programmi che Fub avvia da lì non ereditano niente. Un programma avviato dal
/// thread principale, o da un thread nato da lui, non si fermerebbe con SIGTERM.
/// Finché [`ascolta`] non parte vale l'azione di serie, e Fub esce subito.
pub fn prepara() {
    // Chi ha avviato Fub può avergli passato un blocco: resterebbe sordo.
    maschera(libc::SIG_UNBLOCK);
    let _ = tauri::async_runtime::handle();
    maschera(libc::SIG_BLOCK);
}

/// Finché vive, il thread che l'ha chiesta non tiene bloccati i segnali di
/// uscita: ciò che avvia nasce come se [`prepara`] non ci fosse.
#[must_use]
pub struct Sbloccati(PhantomData<*const ()>);

/// Sblocca i segnali di uscita per chi avvia dei thread dal thread principale.
pub fn sbloccati() -> Sbloccati {
    maschera(libc::SIG_UNBLOCK);
    Sbloccati(PhantomData)
}

impl Drop for Sbloccati {
    fn drop(&mut self) {
        maschera(libc::SIG_BLOCK);
    }
}

/// Rimette il comportamento di serie e rimanda il segnale a questo processo.
fn di_serie(segnale: libc::c_int) {
    // `raise` lo manda a questo thread, che lo tiene bloccato.
    maschera(libc::SIG_UNBLOCK);
    // SAFETY: due chiamate di libc senza puntatori; la seconda termina il
    // processo con lo stato che chi ha mandato il segnale si aspetta.
    unsafe {
        libc::signal(segnale, libc::SIG_DFL);
        libc::raise(segnale);
    }
}

/// Ascolta i segnali, e la pagina che cade, sul ciclo di GTK. Va chiamata dal
/// thread principale, a finestra principale creata.
pub fn ascolta(app: &AppHandle) {
    segui_la_pagina(app);
    let arrivi = Rc::new(Mutex::new(Arrivi::default()));
    for segnale in DI_USCITA {
        if ignorato(segnale) {
            continue;
        }
        let app = app.clone();
        let arrivi = Rc::clone(&arrivi);
        glib::unix_signal_add_local(segnale, move || {
            if arrivi.lock().insiste(segnale, Instant::now()) {
                di_serie(segnale);
                return glib::ControlFlow::Continue;
            }
            tracing::info!(target: "fub.app", segnale, "the system asked Fub to quit");
            chiedi(&app);
            glib::ControlFlow::Continue
        });
    }
}

/// Sa quando il processo della pagina principale finisce.
fn segui_la_pagina(app: &AppHandle) {
    let Some(main) = app.get_webview_window("main") else {
        tracing::warn!(target: "fub.app", "no main window: a dead page will not be noticed");
        return;
    };
    let app = app.clone();
    if let Err(error) = main.with_webview(move |platform| {
        use webkit2gtk::WebViewExt;
        platform
            .inner()
            .connect_web_process_terminated(move |_, ragione| {
                tracing::error!(target: "fub.app", ?ragione, "the main page's process ended");
                aggiorna(&app, |pagina| pagina.caduta = true);
            });
    }) {
        tracing::warn!(target: "fub.app", %error, "a dead page will not be noticed");
    }
}

/// Chiede alla shell di chiudere, e dopo [`ATTESA`] guarda se è viva.
fn chiedi(app: &AppHandle) {
    if app.get_webview_window("main").is_none() {
        app.exit(0);
        return;
    }
    let mut attesa = None;
    aggiorna(app, |pagina| attesa = pagina.chiede());
    if app.state::<Uscita>().decisa() {
        return;
    }
    // Anche a una pagina che non si è detta pronta: se non ascolta non succede
    // niente, e una con l'avvio a metà può sentire lo stesso.
    manda(app);
    if let Some(attesa) = attesa {
        aspetta(app, attesa);
    }
}

/// Manda alla finestra principale la richiesta di chiudersi.
fn manda(app: &AppHandle) {
    let Some(main) = app.get_webview_window("main") else {
        return;
    };
    if let Err(error) = main.close() {
        tracing::error!(target: "fub.app", %error, "could not request main window drain");
    }
}

/// Fra [`ATTESA`] guarda com'è andata, se nel frattempo non è cominciata un'altra
/// attesa. Chi chiama può essere fuori dal thread principale.
fn aspetta(app: &AppHandle, attesa: u64) {
    glib::timeout_add_once(ATTESA, {
        let app = app.clone();
        move || domanda(&app, attesa)
    });
}

/// La pagina non ha chiuso: se risponde si è rifiutata, e ha detto perché. Se
/// tace non chiuderà mai.
fn domanda(app: &AppHandle, attesa: u64) {
    if !app.state::<Uscita>().0.lock().vale(attesa) {
        return;
    }
    let Some(main) = app.get_webview_window("main") else {
        return;
    };
    let viva = Arc::new(AtomicBool::new(false));
    let risposta = Arc::clone(&viva);
    if let Err(error) =
        main.eval_with_callback("1", move |_| risposta.store(true, Ordering::SeqCst))
    {
        tracing::error!(target: "fub.app", %error, "could not ask the page");
    }
    let app = app.clone();
    glib::timeout_add_local_once(RISPOSTA, move || {
        let viva = viva.load(Ordering::SeqCst);
        aggiorna(&app, |pagina| pagina.risponde(attesa, viva));
    });
}

#[cfg(test)]
mod tests {
    use std::os::unix::process::ExitStatusExt;
    use std::process::{Command, Stdio};

    use super::*;

    /// I segnali di uscita bloccati secondo uno `status` di `/proc`.
    fn bloccati(status: &str) -> Vec<libc::c_int> {
        let maschera = status
            .lines()
            .find_map(|riga| riga.strip_prefix("SigBlk:"))
            .and_then(|esadecimale| u64::from_str_radix(esadecimale.trim(), 16).ok())
            .expect("la riga SigBlk");
        DI_USCITA
            .into_iter()
            .filter(|segnale| (maschera >> (segnale - 1)) & 1 == 1)
            .collect()
    }

    /// La maschera con cui nasce un programma avviato da questo thread: la legge
    /// lui stesso.
    fn di_un_figlio() -> Vec<libc::c_int> {
        let letto = Command::new("cat")
            .arg("/proc/self/status")
            .output()
            .expect("cat parte");
        bloccati(&String::from_utf8(letto.stdout).expect("testo"))
    }

    fn di_questo_thread() -> Vec<libc::c_int> {
        bloccati(&std::fs::read_to_string("/proc/thread-self/status").expect("/proc"))
    }

    /// Avvia un figlio da questo thread, gli manda SIGTERM, e dice se lo ferma.
    fn sigterm_ferma_un_figlio() -> bool {
        let mut figlio = Command::new("sleep")
            .arg("60")
            .stdin(Stdio::null())
            .spawn()
            .expect("sleep parte");
        // SAFETY: `kill` senza puntatori, a un figlio vivo e non ancora raccolto.
        unsafe { libc::kill(figlio.id() as libc::pid_t, libc::SIGTERM) };
        let fine = Instant::now() + UN_SECONDO;
        while Instant::now() < fine {
            if let Some(stato) = figlio.try_wait().expect("il figlio") {
                assert_eq!(stato.signal(), Some(libc::SIGTERM));
                return true;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        figlio.kill().expect("SIGKILL");
        figlio.wait().expect("il figlio");
        false
    }

    /// Un thread suo: la maschera non passa alle altre prove.
    fn da_un_thread(prova: impl FnOnce() + Send + 'static) {
        std::thread::spawn(prova).join().expect("la prova");
    }

    #[test]
    fn chi_nasce_dal_thread_della_finestra_non_sente_i_segnali_di_uscita() {
        da_un_thread(|| {
            prepara();
            assert_eq!(di_un_figlio(), DI_USCITA);
            assert!(!sigterm_ferma_un_figlio());
            {
                let _sbloccati = sbloccati();
                assert!(di_un_figlio().is_empty());
                assert!(sigterm_ferma_un_figlio());
            }
            assert_eq!(di_un_figlio(), DI_USCITA);
        });
    }

    #[test]
    fn i_thread_del_runtime_ricevono_e_i_programmi_che_avviano_si_fermano() {
        da_un_thread(|| {
            prepara();
            // Come un comando `async`: gira sul runtime, e da lì passa il
            // lavoro lungo a un thread per i lavori bloccanti.
            let (runtime, lavoro, figlio, fermato) = tauri::async_runtime::block_on(async {
                tauri::async_runtime::spawn(async {
                    let runtime = di_questo_thread();
                    let (lavoro, figlio, fermato) = tauri::async_runtime::spawn_blocking(|| {
                        (
                            di_questo_thread(),
                            di_un_figlio(),
                            sigterm_ferma_un_figlio(),
                        )
                    })
                    .await
                    .expect("il lavoro");
                    (runtime, lavoro, figlio, fermato)
                })
                .await
                .expect("il comando")
            });
            assert!(runtime.is_empty());
            assert!(lavoro.is_empty());
            assert!(figlio.is_empty());
            assert!(fermato);
            // Il thread della finestra resta com'era.
            assert_eq!(di_questo_thread(), DI_USCITA);
        });
    }

    /// Dice al processo di prova di fare la parte di Fub che riceve l'insistenza.
    const INSISTITO: &str = "FUB_PROVA_SEGNALE_INSISTITO";

    #[test]
    fn chi_insiste_ferma_fub_anche_col_segnale_bloccato() {
        if std::env::var_os(INSISTITO).is_some() {
            prepara();
            di_serie(libc::SIGTERM);
            // Ancora qui: il segnale non ha fermato nessuno.
            std::process::exit(0);
        }
        let stato = Command::new(std::env::current_exe().expect("il binario"))
            .args([
                "--exact",
                "segnali::tests::chi_insiste_ferma_fub_anche_col_segnale_bloccato",
            ])
            .env(INSISTITO, "1")
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .expect("il processo di prova");
        assert_eq!(stato.signal(), Some(libc::SIGTERM));
    }

    const UN_SECONDO: Duration = Duration::from_secs(1);

    #[test]
    fn insiste_solo_chi_ripete_lo_stesso_segnale() {
        let prima = Instant::now();
        let mut arrivi = Arrivi::default();
        assert!(!arrivi.insiste(libc::SIGTERM, prima));
        // systemd li manda insieme: sono una richiesta sola.
        assert!(!arrivi.insiste(libc::SIGHUP, prima));
        assert!(!arrivi.insiste(libc::SIGHUP, prima + Duration::from_millis(1)));
        assert!(!arrivi.insiste(libc::SIGINT, prima + UN_SECONDO));
        assert!(arrivi.insiste(libc::SIGTERM, prima + UN_SECONDO));
    }

    #[test]
    fn dopo_un_po_lo_stesso_segnale_e_una_richiesta_nuova() {
        let prima = Instant::now();
        let mut arrivi = Arrivi::default();
        assert!(!arrivi.insiste(libc::SIGTERM, prima));
        assert!(!arrivi.insiste(libc::SIGTERM, prima + INSISTE));
        assert!(arrivi.insiste(libc::SIGTERM, prima + INSISTE + UN_SECONDO));
    }

    #[test]
    fn l_host_esce_da_solo_se_la_pagina_e_caduta_e_gli_si_chiede_di_uscire() {
        for caduta_prima in [true, false] {
            let mut pagina = Pagina::default();
            if caduta_prima {
                pagina.caduta = true;
            } else {
                pagina.chiesta = true;
            }
            assert!(!pagina.da_sola());
            pagina.caduta = true;
            pagina.chiesta = true;
            assert!(pagina.da_sola());
            // Una volta sola: l'uscita è già partita.
            assert!(!pagina.da_sola());
            assert!(pagina.esce);
        }
    }

    #[test]
    fn una_pagina_viva_che_rifiuta_tiene_aperto_fub() {
        let mut pagina = Pagina::default();
        assert_eq!(pagina.sente(), None);
        let attesa = pagina.chiede().expect("una richiesta nuova");
        pagina.risponde(attesa, true);
        assert!(!pagina.chiesta);
        assert!(!pagina.da_sola());
        // Se poi cade, senza un'altra richiesta non si esce.
        pagina.caduta = true;
        assert!(!pagina.da_sola());
    }

    #[test]
    fn una_pagina_che_tace_non_trattiene_fub() {
        let mut pagina = Pagina::default();
        let attesa = pagina.chiede().expect("una richiesta nuova");
        pagina.risponde(attesa, false);
        assert!(pagina.da_sola());
    }

    #[test]
    fn chi_non_ascolta_ancora_non_ha_rifiutato_e_la_richiesta_gli_si_rimanda() {
        let mut pagina = Pagina::default();
        let avvio = pagina.chiede().expect("una richiesta nuova");
        // Un secondo segnale non rimanda il termine del primo.
        assert_eq!(pagina.chiede(), None);
        pagina.risponde(avvio, true);
        assert!(pagina.chiesta);
        let pronta = pagina.sente().expect("la richiesta si rimanda");
        assert!(!pagina.vale(avvio));
        assert!(pagina.vale(pronta));
        // La stessa pagina lo dice più volte: si manda una volta.
        assert_eq!(pagina.sente(), None);
        pagina.risponde(pronta, true);
        assert!(!pagina.chiesta);
    }

    #[test]
    fn una_ricarica_con_la_richiesta_aperta_la_rimanda_alla_pagina_nuova() {
        let mut pagina = Pagina::default();
        assert_eq!(pagina.sente(), None);
        let prima = pagina.chiede().expect("una richiesta nuova");
        let avvio = pagina.parte().expect("la pagina nuova ha il suo tempo");
        // L'attesa della pagina di prima scade per niente.
        pagina.risponde(prima, false);
        assert!(!pagina.da_sola());
        assert!(pagina.vale(avvio));
        assert!(pagina.sente().is_some());
    }

    #[test]
    fn senza_richieste_una_pagina_che_parte_o_ascolta_non_chiede_niente() {
        let mut pagina = Pagina::default();
        assert_eq!(pagina.parte(), None);
        assert_eq!(pagina.sente(), None);
        // Un rifiuto vale: ricaricare dopo non fa uscire.
        let attesa = pagina.chiede().expect("una richiesta nuova");
        pagina.risponde(attesa, true);
        assert_eq!(pagina.parte(), None);
        assert_eq!(pagina.sente(), None);
    }
}
