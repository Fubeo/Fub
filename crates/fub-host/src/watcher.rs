//! Chi vede le scritture altrui, dietro un trait.
//!
//! Il watcher era un `Box<dyn Any + Send>` dentro la sessione dell'app: un
//! oggetto senza tipo, tenuto vivo e basta, e con un'unica implementazione
//! possibile perché il codice che lo costruiva era lo stesso che lo usava.
//! Dietro un trait diventa una **scelta di chi monta**, ed è la scelta che i
//! cinque clienti del §8.2 fanno diversa: sul desktop c'è `notify`, sugli e2e
//! headless non serve, su PWA (26.3) e mobile (26.2) non esiste.
//!
//! Due implementazioni fin da subito, e non per simmetria: un'astrazione con un
//! solo cliente non è un'astrazione — è la stessa ragione per cui il §15.1
//! chiede un `MemStorage` accanto a `FsStorage`.
//!
//! **E il rilevatore può morire** (§9.7,
//! [decisione 0030](../../../docs/decisions/0183-composizione-host-kernel.md)).
//! Prima [`VaultWatcher::is_watching`] rispondeva *per costruzione* — `false`
//! per [`NoWatcher`], `true` per un debouncer **avviato** — e nessuno gliela
//! chiedeva: un debouncer che moriva continuava a rispondere `true` per sempre.
//! Adesso la risposta è una bandiera condivisa che il kernel presta
//! (`Workspace::watch_flag`), il debouncer la abbassa quando riporta errori e
//! quando smette, e chiunque può leggerla dal canale dati
//! (`IndexQuery::VaultStatus`).

use std::collections::BTreeSet;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex};

use camino::{Utf8Path, Utf8PathBuf};
use fub_abi::{PluginError, Severity};
use fub_kernel::workspace::{
    ParsedExternalDocumentRename, PreparedExternalDocumentRename, RenameToRemember,
};
use fub_kernel::{
    ExternalRenamePlan, ParsedChange, ParsedExternalAssetRename, ParsedExternalRename,
    PreparedCatchUp, PreparedExternalAssetRename, PreparedIgnoreCheck, SyncPlan, Workspace,
};

use crate::custody::{Custody, WriteTurn};
use crate::jobs::{append_entry_rows, drain_events, with_event_drain};

/// Un rilevatore vivo: si tiene, e quando cade smette di guardare.
///
/// Il metodo è uno solo perché uno solo è ciò che l'host vorrà davvero sapere
/// di un watcher. Senza di lui il trait sarebbe `Box<dyn Any + Send>` con un
/// nome nuovo, che è esattamente il punto di partenza.
/// **`Sync` e non solo `Send`**, e non è un vezzo: un rilevatore vive dentro la
/// mappa delle sessioni, e da quando quella mappa sta dietro la porta unica
/// della [decisione 0120] la si presta **in condivisione** a più thread insieme.
/// La premessa che quella decisione ha rotto è che «un `RwLock` sia un `Mutex`
/// con un permesso in più»: `Mutex<T>` è `Sync` per ogni `T: Send`, perché
/// presta a uno alla volta; `RwLock<T>` lo è solo per `T: Send + Sync`. Il
/// rilevatore stava in una mappa condivisa contando su un lucchetto che non lo
/// prestava mai a due lettori — cioè su una proprietà che nessuno aveva scelto.
///
/// **Lasciarne andare uno vuol dire che ha finito** (difetto 0159). Un
/// rilevatore consegna da un thread suo, e quel thread entra nel workspace in
/// scrittura: chi chiude un vault lascia andare il rilevatore **per primo**
/// proprio perché nessun altro possa più entrarci, e un `Drop` che torna mentre
/// una consegna è ancora in volo rende quell'ordine una dichiarazione senza
/// effetto. Chi implementa questo trait aspetta i propri thread dentro il
/// proprio `Drop`; chi non ne ha — [`NoWatcher`] — non ha niente da aspettare.
///
/// [decisione 0120]: ../../../docs/decisions/README.md
pub trait VaultWatcher: Send + Sync {
    /// `true` se questo vault ha il rilevamento delle modifiche esterne
    /// **adesso**.
    ///
    /// Non «è stato avviato»: un debouncer che riporta errori ha smesso di
    /// guardare, e da quel momento risponde `false` (§9.7). È la stessa
    /// risposta che il canale dati serve come
    /// `VaultStatus.watching`, perché è lo stesso `AtomicBool`: due copie
    /// sarebbero due verità, e la seconda mentirebbe in silenzio.
    fn is_watching(&self) -> bool;

    /// Perché l'avvio non è riuscito, se non è riuscito.
    ///
    /// Una fabbrica il cui avvio fallisce **dopo** che un suo thread può essere
    /// già entrato rende il rilevatore com'è, con questo messaggio, invece di
    /// un errore: fermarlo vuol dire aspettare quel thread, che a sua volta
    /// aspetta il turno di chi apre. L'apertura fallisce lo stesso, ma lo ferma
    /// dopo avere lasciato il turno.
    fn start_failure(&self) -> Option<String> {
        None
    }
}

/// Chi sa avviare un rilevatore su una radice.
///
/// Sta separato dal watcher perché è la parte che si sceglie **prima** di avere
/// un vault: `Host::with_watcher` la prende una volta, e ogni apertura la usa.
pub trait WatcherFactory: Send + Sync {
    /// Avvia il rilevamento su `root`, sincronizzando `workspace` a ogni
    /// cambiamento. L'apertura chiama questo metodo senza un read-lock o un
    /// write-lock del workspace: una fabbrica può quindi verificarlo, leggere o
    /// scrivere sincronicamente durante l'avvio. Il turno di apertura resta
    /// invece prenotato: i thread che consegnano cambiamenti aspettano che il
    /// subscriber live sia registrato prima di iniziare una mutazione.
    ///
    /// `watching` è la bandiera del kernel (`Workspace::watch_flag`): chi
    /// guarda davvero la alza avviandosi e la abbassa quando smette. Chi non
    /// guarda la lascia dov'è, che è `false`.
    fn start(
        &self,
        root: &Utf8Path,
        workspace: Custody<Workspace>,
        watching: Arc<AtomicBool>,
    ) -> Result<Box<dyn VaultWatcher>, String>;
}

/// Un watcher consegnato alla sessione insieme al rollback della bandiera.
///
/// La fabbrica esterna può restituire un oggetto il cui `Drop` pania. La
/// bandiera non può quindi essere affidata a quel distruttore: questo involucro
/// la abbassa da codice host anche quando la rete trasforma il panico in errore.
pub(crate) struct RunningWatcher {
    watcher: Option<Box<dyn VaultWatcher>>,
    watching: Arc<AtomicBool>,
}

impl RunningWatcher {
    pub(crate) fn is_watching(&self) -> bool {
        let Some(watcher) = self.watcher.as_ref() else {
            return false;
        };
        let status = fub_kernel::safety::external(
            "il watcher è andato in panico mentre dichiarava il proprio stato",
            |message| PluginError::Internal(message.into()),
            || Ok(watcher.is_watching()),
        );
        match status {
            Ok(watching) => {
                // Il valore osservato dalla callback diventa anche quello del
                // canale dati: un watcher difettoso non può lasciare due
                // risposte diverse alla stessa domanda.
                self.watching.store(watching, Ordering::Relaxed);
                watching
            }
            Err(error) => {
                // Lo stato esterno non è più affidabile, quindi la risposta
                // conservativa è «non sta guardando». La stessa decisione va
                // pubblicata anche nel bit del kernel: altrimenti
                // `Host::is_watching` direbbe `false` mentre
                // `VaultStatus.watching` resterebbe `true`.
                self.watching.store(false, Ordering::Relaxed);
                // Il watcher resta però posseduto dalla sessione: `close`
                // ne esegue ancora il Drop e il reset host della bandiera.
                tracing::error!(target: "fub.host", "watcher status failed: {error}");
                false
            }
        }
    }

    fn start_failure(&self) -> Option<String> {
        let watcher = self.watcher.as_ref()?;
        fub_kernel::safety::external(
            "il watcher è andato in panico mentre diceva com'era partito",
            |message| PluginError::Internal(message.into()),
            || Ok(watcher.start_failure()),
        )
        .unwrap_or_else(|error| Some(error.to_string()))
    }

    /// Ferma esplicitamente il watcher e conserva l'errore per chi chiude.
    pub(crate) fn stop(mut self) -> Result<(), PluginError> {
        self.stop_inner()
    }

    fn stop_inner(&mut self) -> Result<(), PluginError> {
        // Nasce prima della chiamata esterna e vive fuori dalla closure: anche
        // se `drop` pania, `external` prende il panico e poi questo guardiano
        // abbassa la bandiera prima che il risultato torni al chiamante.
        let reset = WatchFlagReset::new(Arc::clone(&self.watching));
        let result = match self.watcher.take() {
            Some(watcher) => fub_kernel::safety::external(
                "il watcher è andato in panico mentre smetteva di guardare il vault",
                |message| PluginError::Internal(message.into()),
                || {
                    drop(watcher);
                    Ok(())
                },
            ),
            None => Ok(()),
        };
        drop(reset);
        result
    }
}

impl Drop for RunningWatcher {
    fn drop(&mut self) {
        if let Err(error) = self.stop_inner() {
            tracing::error!(target: "fub.host", "watcher rollback failed: {error}");
        }
    }
}

/// Abbassa una bandiera su ogni uscita finché il proprietario non lo disarma.
struct WatchFlagReset {
    watching: Arc<AtomicBool>,
    armed: bool,
}

impl WatchFlagReset {
    fn new(watching: Arc<AtomicBool>) -> Self {
        Self {
            watching,
            armed: true,
        }
    }

    fn disarm(mut self) {
        self.armed = false;
    }
}

impl Drop for WatchFlagReset {
    fn drop(&mut self) {
        if self.armed {
            self.watching.store(false, Ordering::Relaxed);
        }
    }
}

/// Il tratto d'apertura che possiede insieme writer turn e watcher.
///
/// Su qualunque `?` successivo a `start`, il `Drop` rilascia prima il turno e
/// soltanto dopo lascia che il watcher fermi o raggiunga i propri thread. Un
/// worker già in attesa di scrivere può così progredire e terminare invece di
/// essere atteso da chi conserva ancora il turno che gli serve.
pub(crate) struct OpeningWatcher<'a> {
    turn: Option<WriteTurn<'a, Workspace>>,
    watcher: Option<RunningWatcher>,
}

impl<'a> OpeningWatcher<'a> {
    pub(crate) fn new(workspace: &'a Custody<Workspace>) -> Self {
        Self {
            turn: Some(workspace.write_turn()),
            watcher: None,
        }
    }

    pub(crate) fn start(
        &mut self,
        factory: &dyn WatcherFactory,
        root: &Utf8Path,
        workspace: Custody<Workspace>,
        watching: Arc<AtomicBool>,
    ) -> Result<(), PluginError> {
        assert!(
            self.watcher.is_none(),
            "an opening can start exactly one watcher"
        );
        let running = start_safely(factory, root, workspace, watching)?;
        let failure = running.start_failure();
        self.watcher = Some(running);
        match failure {
            // Chi apre lascia cadere questo tratto: prima il turno, poi il
            // rilevatore.
            Some(message) => Err(PluginError::Io(message.into())),
            None => Ok(()),
        }
    }

    /// Pubblica il watcher solo dopo avere liberato il writer turn.
    pub(crate) fn finish(mut self) -> RunningWatcher {
        drop(self.turn.take());
        self.watcher
            .take()
            .expect("an opening watcher is finished only after start")
    }

    /// Ritira un watcher d'apertura senza perdere l'errore del suo arresto.
    ///
    /// Il turno viene liberato per primo: un worker già accodato come writer
    /// deve poter terminare prima che il suo `Drop` venga raggiunto.
    pub(crate) fn rollback(mut self) -> Result<(), PluginError> {
        drop(self.turn.take());
        match self.watcher.take() {
            Some(watcher) => watcher.stop(),
            None => Ok(()),
        }
    }
}

impl Drop for OpeningWatcher<'_> {
    fn drop(&mut self) {
        drop(self.turn.take());
        drop(self.watcher.take());
    }
}

/// Attraversa la fabbrica esterna con la rete dei provider, prima che esista un
/// bus su cui poter riportare il guasto.
fn start_safely(
    factory: &dyn WatcherFactory,
    root: &Utf8Path,
    workspace: Custody<Workspace>,
    watching: Arc<AtomicBool>,
) -> Result<RunningWatcher, PluginError> {
    // Una fabbrica può alzare la bandiera e poi rispondere con errore o
    // paniare. Finché non esiste un `RunningWatcher`, il rollback appartiene a
    // questa chiamata e deve coprire entrambe le uscite.
    let reset = WatchFlagReset::new(Arc::clone(&watching));
    let watcher = fub_kernel::safety::external(
        "la fabbrica del watcher è andata in panico durante l'avvio",
        |message| PluginError::Internal(message.into()),
        || {
            factory
                .start(root, workspace, Arc::clone(&watching))
                .map_err(|message| PluginError::Io(message.into()))
        },
    )?;
    reset.disarm();
    Ok(RunningWatcher {
        watcher: Some(watcher),
        watching,
    })
}

/// Nessun rilevamento: il vault cambia solo attraverso Fub.
///
/// È l'implementazione onesta per chi non ha un watcher — e non un ripiego: un
/// e2e headless (27.4) che aprisse un debouncer vero starebbe provando anche il
/// debouncer, e un test che fallisce per il filesystem non dice più niente su
/// ciò che doveva provare.
///
/// Serve sia da fabbrica sia da rilevatore: non c'è niente da tenere vivo.
pub struct NoWatcher;

impl VaultWatcher for NoWatcher {
    fn is_watching(&self) -> bool {
        false
    }
}

impl WatcherFactory for NoWatcher {
    /// La bandiera resta com'è, cioè `false`: non alzarla è l'unica cosa da
    /// fare, ed è ciò che rende «qui nessuno vede le scritture altrui» un fatto
    /// che si può chiedere invece di una proprietà del montaggio che nessuno
    /// scrive da nessuna parte.
    fn start(
        &self,
        _root: &Utf8Path,
        _workspace: Custody<Workspace>,
        _watching: Arc<AtomicBool>,
    ) -> Result<Box<dyn VaultWatcher>, String> {
        Ok(Box::new(NoWatcher))
    }
}

/// Un cambiamento visto da fuori, **nel vocabolario di nessun rilevatore**.
///
/// I tipi di `notify` restano di là dietro la cargo feature: qui passa ciò che
/// un lotto significa, e significa la stessa cosa se un giorno a formarlo sarà
/// il rilevamento di una piattaforma diversa — o un test, che è il primo
/// cliente non-`notify` che questo tipo ha.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum ExternalChange {
    /// Un path che è cambiato: creato, riscritto, sparito. Chi lo riceve non sa
    /// quale dei tre, e non deve: lo scopre il kernel guardando il disco.
    Touched(Utf8PathBuf),
    /// Una rinomina **accoppiata**: la stessa identità, un nome nuovo. Non è
    /// remove+add — la storia del versioning resta attaccata alla nota, e
    /// `DocumentRenamed` viene emesso anche per i rename fatti da
    /// Finder/Obsidian/sync.
    Renamed { from: Utf8PathBuf, to: Utf8PathBuf },
}

/// Ciclo di vita condiviso fra il debouncer e il sincronizzatore.
///
/// Il contatore permette al proprietario del watcher di chiudere gli ingressi
/// e aspettare le sole operazioni già accettate. La `Condvar` rilascia il mutex
/// mentre aspetta.
struct SyncLifecycle {
    state: Mutex<SyncLifecycleState>,
    settled: Condvar,
}

struct SyncLifecycleState {
    accepting: bool,
    in_flight: usize,
}

impl SyncLifecycle {
    fn new() -> Self {
        Self {
            state: Mutex::new(SyncLifecycleState {
                accepting: true,
                in_flight: 0,
            }),
            settled: Condvar::new(),
        }
    }

    fn enter(self: &Arc<Self>) -> Option<SyncOperation> {
        let mut state = self.state.lock().unwrap_or_else(|and| and.into_inner());
        if !state.accepting {
            return None;
        }
        state.in_flight += 1;
        Some(SyncOperation {
            lifecycle: Arc::clone(self),
        })
    }

    fn invalidate_and_wait(&self) {
        let mut state = self.state.lock().unwrap_or_else(|and| and.into_inner());
        state.accepting = false;
        self.settled.notify_all();
        while state.in_flight != 0 {
            state = self
                .settled
                .wait(state)
                .unwrap_or_else(|and| and.into_inner());
        }
    }

    #[cfg(test)]
    fn wait_until_invalidated(&self) {
        let mut state = self.state.lock().unwrap_or_else(|and| and.into_inner());
        while state.accepting {
            state = self
                .settled
                .wait(state)
                .unwrap_or_else(|and| and.into_inner());
        }
    }
}

struct SyncOperation {
    lifecycle: Arc<SyncLifecycle>,
}

impl Drop for SyncOperation {
    fn drop(&mut self) {
        let mut state = self
            .lifecycle
            .state
            .lock()
            .unwrap_or_else(|and| and.into_inner());
        state.in_flight -= 1;
        if state.in_flight == 0 {
            self.lifecycle.settled.notify_all();
        }
    }
}

enum WatcherPreflight {
    Sync {
        path: Utf8PathBuf,
        ignore: PreparedIgnoreCheck,
    },
    Rename {
        from: Utf8PathBuf,
        from_ignore: PreparedIgnoreCheck,
        to: Utf8PathBuf,
        to_ignore: PreparedIgnoreCheck,
    },
}

enum PreflightedWatcherChange {
    Sync {
        path: Utf8PathBuf,
        admitted: bool,
    },
    Rename {
        from: Utf8PathBuf,
        from_admitted: bool,
        to: Utf8PathBuf,
        to_admitted: bool,
    },
}

impl WatcherPreflight {
    fn invoke(self) -> PreflightedWatcherChange {
        match self {
            WatcherPreflight::Sync { path, ignore } => PreflightedWatcherChange::Sync {
                path,
                admitted: !ignore.invoke(),
            },
            WatcherPreflight::Rename {
                from,
                from_ignore,
                to,
                to_ignore,
            } => PreflightedWatcherChange::Rename {
                from,
                from_admitted: !from_ignore.invoke(),
                to,
                to_admitted: !to_ignore.invoke(),
            },
        }
    }
}

impl PreflightedWatcherChange {
    /// Ogni path che il cambiamento nomina, ammesso o no.
    fn paths(&self) -> Vec<&Utf8PathBuf> {
        match self {
            PreflightedWatcherChange::Sync { path, .. } => vec![path],
            PreflightedWatcherChange::Rename { from, to, .. } => vec![from, to],
        }
    }

    /// I path che il filtro di esclusione lascia passare.
    fn admitted_paths(&self) -> Vec<&Utf8PathBuf> {
        match self {
            PreflightedWatcherChange::Sync { path, admitted } => {
                admitted.then_some(path).into_iter().collect()
            }
            PreflightedWatcherChange::Rename {
                from,
                from_admitted,
                to,
                to_admitted,
            } => [(from, *from_admitted), (to, *to_admitted)]
                .into_iter()
                .filter_map(|(path, admitted)| admitted.then_some(path))
                .collect(),
        }
    }

    /// Il piano, o il rinvio: una rinomina di cui il lotto ha già toccato un
    /// nome si pianifica quando tocca a lei, sullo stato lasciato da chi viene
    /// prima. Adesso troverebbe occupato un nome che si sta per liberare.
    fn plan_in_turn(
        self,
        workspace: &Workspace,
        seen: &mut BTreeSet<Utf8PathBuf>,
    ) -> Vec<PlannedWatcherChange> {
        let names: Vec<Utf8PathBuf> = self.paths().into_iter().cloned().collect();
        let later = matches!(self, PreflightedWatcherChange::Rename { .. })
            && names.iter().any(|name| seen.contains(name));
        seen.extend(names);
        match later {
            true => vec![PlannedWatcherChange::Later(self)],
            false => self.plan(workspace),
        }
    }

    fn plan(self, workspace: &Workspace) -> Vec<PlannedWatcherChange> {
        match self {
            PreflightedWatcherChange::Sync { path, admitted } => {
                let plan = admitted
                    .then(|| workspace.plan_sync_admitted(&path))
                    .flatten();
                vec![PlannedWatcherChange::Sync(path, plan)]
            }
            PreflightedWatcherChange::Rename {
                from,
                from_admitted,
                to,
                to_admitted,
            } => match workspace.plan_external_rename_admitted(
                &from,
                from_admitted,
                &to,
                to_admitted,
            ) {
                ExternalRenamePlan::Asset(plan) => vec![PlannedWatcherChange::Asset(
                    Box::new(*plan),
                    workspace.rename_to_remember(&from, &to),
                )],
                ExternalRenamePlan::Document(plan) => vec![PlannedWatcherChange::Document(
                    Box::new(*plan),
                    workspace.rename_to_remember(&from, &to),
                )],
                ExternalRenamePlan::Sync(plans) => vec![PlannedWatcherChange::Apart(
                    workspace.rename_to_remember(&from, &to),
                    plans,
                )],
            },
        }
    }
}

enum PlannedWatcherChange {
    Sync(Utf8PathBuf, Option<SyncPlan>),
    Asset(Box<PreparedExternalAssetRename>, RenameToRemember),
    Document(Box<PreparedExternalDocumentRename>, RenameToRemember),
    /// Una rinomina che si applica come due path toccati.
    Apart(RenameToRemember, Vec<(Utf8PathBuf, Option<SyncPlan>)>),
    Later(PreflightedWatcherChange),
}

enum InvokedWatcherChange {
    Sync(Utf8PathBuf, Option<ParsedChange>),
    Asset(ParsedExternalAssetRename, RenameToRemember),
    Document(ParsedExternalDocumentRename, RenameToRemember),
    Apart(RenameToRemember, Vec<(Utf8PathBuf, Option<ParsedChange>)>),
    Later(PreflightedWatcherChange),
}

impl PlannedWatcherChange {
    fn invoke(self) -> InvokedWatcherChange {
        match self {
            PlannedWatcherChange::Sync(path, plan) => {
                InvokedWatcherChange::Sync(path, plan.map(SyncPlan::invoke))
            }
            PlannedWatcherChange::Asset(plan, rename) => match (*plan).invoke() {
                ParsedExternalRename::Asset(parsed) => InvokedWatcherChange::Asset(*parsed, rename),
                ParsedExternalRename::Sync(changes) => InvokedWatcherChange::Apart(rename, changes),
            },
            PlannedWatcherChange::Document(plan, rename) => {
                InvokedWatcherChange::Document((*plan).invoke(), rename)
            }
            PlannedWatcherChange::Apart(rename, plans) => InvokedWatcherChange::Apart(
                rename,
                plans
                    .into_iter()
                    .map(|(path, plan)| (path, plan.map(SyncPlan::invoke)))
                    .collect(),
            ),
            PlannedWatcherChange::Later(change) => InvokedWatcherChange::Later(change),
        }
    }
}

/// Ripristina sempre il frame di dispatch aperto dal lotto, anche se una fase
/// preparata restituisce un errore o propaga un panico. Il distruttore prende
/// soltanto il breve prestito necessario al kernel: il drain, che può invocare
/// provider, resta esplicitamente fuori.
struct EventDispatchGuard {
    workspace: Custody<Workspace>,
    deferred: Option<fub_kernel::workspace::EventDispatchDeferral>,
}

impl EventDispatchGuard {
    fn new(workspace: &Custody<Workspace>) -> Result<Self, PluginError> {
        let deferred = workspace.write()?.defer_event_dispatch();
        Ok(Self {
            workspace: workspace.clone(),
            deferred: Some(deferred),
        })
    }

    fn restore(mut self) -> Result<(), PluginError> {
        let mut workspace = self.workspace.write()?;
        workspace.restore_event_dispatch(
            self.deferred
                .take()
                .expect("il guard di dispatch è ancora armato"),
        );
        Ok(())
    }
}

impl Drop for EventDispatchGuard {
    fn drop(&mut self) {
        let Some(deferred) = self.deferred.take() else {
            return;
        };
        if let Ok(mut workspace) = self.workspace.write() {
            workspace.restore_event_dispatch(deferred);
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum SyncDisposition {
    /// Nessun errore: il rilevatore può continuare normalmente.
    Complete,
    /// Un documento non si è potuto sincronizzare, ma il vault resta osservato.
    Warning,
    /// Il percorso del lotto non è più affidabile: il rilevatore va fermato.
    Fatal,
}

struct BatchApply {
    outcome: Result<(), PluginError>,
    mutated: bool,
    /// `prepare_sync_path_prepared` has already recorded its own per-path
    /// failure through `Workspace::notes_sync`; do not emit that Trouble twice.
    outcome_reported: bool,
}

/// Chi porta nel workspace ciò che è cambiato da fuori, **un lotto alla volta**.
///
/// # Perché è un tipo e non una funzione
///
/// Perché `batch` prende `&mut self`, e questo è l'unico posto in cui l'ordine
/// dei lotti è scritto invece che sperato. Un lotto legge il disco in una fase
/// e muta in un'altra: due lotti che si accavallassero potrebbero applicare in
/// ordine invertito, e il secondo lascerebbe nel workspace lo stato più vecchio
/// dei due. Oggi non si accavallano — il debouncer di `notify` chiama il
/// proprio handler da un thread solo, e l'handler è un `FnMut` — ma «oggi non
/// succede» è la forma di garanzia che la
/// [0024](../../../docs/decisions/README.md) ha
/// già dovuto scrivere in prosa una volta. Qui la dice il prestito: da un
/// `&mut ExternalSync` non se ne ricava un secondo, quindi due lotti sullo
/// stesso sincronizzatore non compilano.
///
/// # Ciclo di vita
///
/// Lo shutdown impedisce nuovi ingressi e aspetta quelli già in volo senza
/// conservare il mutex durante l'attesa. Un lotto accettato completa tutte le
/// sue fasi, compreso il flush, prima che il teardown possa tornare.
///
/// # Le tre fasi, e perché sono tre
///
/// È la regola della 0024 applicata alla porta da cui il vault cambia da fuori:
///
/// 1. **leggere e parsare** i file cambiati sotto prestito **condiviso** — è
///    l'I/O più lungo del lotto, e chi legge (la ricerca, il disegno dei
///    pannelli) non ha niente a che farci;
/// 2. **mutare** il workspace sotto quello esclusivo, con i modelli già in
///    mano;
/// 3. **rendere durevole** con un prestito suo.
///
/// # E il lotto sente rientrare le scritture di Fub
///
/// Non c'è nessun filtro qui che le tolga, e non ci deve essere: un salvataggio
/// del kernel è una rename, `notify` la riporta come qualunque altra, e un
/// rilevatore che provasse a indovinare quali eventi sono suoi si sbaglierebbe
/// nel verso caro — su una rename fatta da un altro processo nello stesso
/// momento. A riconoscerle è il kernel, che le riconosce **per impronta**:
/// `plan_sync` legge il file, e se ne porta l'impronta che l'anagrafe già ha non
/// parsa niente e la fase 2 non applica niente (difetto 0196). Prima, ogni
/// salvataggio di ogni nota tornava dentro riletto, riparsato e reingerito, con
/// un `DocumentChanged` a nome del rilevatore su una modifica che l'utente
/// aveva appena fatto lui.
///
/// La terza fase resta esclusiva, e non per distrazione: `IndexProvider::flush`
/// riceve un `&mut dyn HostApi`, che il kernel costruisce su `&mut Workspace` —
/// finché la firma è quella, la durevolezza degli indici *non può* stare fuori
/// dal prestito esclusivo. Ciò che si compra tenendola in una fase sua è che
/// chi aspetta non aspetta più il lotto **intero**: fra la 2 e la 3 il lucchetto
/// si rilascia, e i lettori in coda passano.
pub(crate) struct ExternalSync {
    workspace: Custody<Workspace>,
    lifecycle: Arc<SyncLifecycle>,
    watching: Arc<AtomicBool>,
    /// Il job che dice quanti file mancano quando la fila è lunga.
    progress: progress::SyncProgress,
}

impl ExternalSync {
    pub(crate) fn new(workspace: Custody<Workspace>) -> Self {
        let watching = match workspace.read() {
            Ok(ws) => ws.watch_flag(),
            Err(error) => {
                // A poisoned workspace cannot publish a notice, but keeping a
                // private flag lets every later fatal path still report the
                // conservative status to callers that retain this syncer.
                tracing::error!(target: "fub.host", "watcher workspace status failed: {error}");
                Arc::new(AtomicBool::new(false))
            }
        };
        ExternalSync {
            progress: progress::SyncProgress::new(workspace.clone()),
            workspace,
            lifecycle: Arc::new(SyncLifecycle::new()),
            watching,
        }
    }

    fn lifecycle(&self) -> Arc<SyncLifecycle> {
        Arc::clone(&self.lifecycle)
    }

    /// Le cartelle che la politica di esclusione vuole guardate **adesso**.
    ///
    /// Un prestito condiviso breve e nessun I/O. `None` se il workspace non si
    /// presta più: il lotto che segue lo riferisce come guasto, e chi guarda
    /// resta intanto sulle cartelle che aveva.
    #[cfg(feature = "notify-watcher")]
    fn watch_scope(&self) -> Option<fub_kernel::ignore::WatchScope> {
        self.workspace.read().ok().map(|ws| ws.watch_scope())
    }

    /// Applica un lotto di cambiamenti. Vedi le tre fasi nel doc del tipo.
    /// L'esito non viene abbandonato: un errore di un singolo documento resta
    /// un avviso osservabile e lascia vivo il rilevamento, mentre un errore del
    /// percorso di sincronizzazione pubblica un guasto fatale e abbassa la
    /// bandiera condivisa del vault.
    pub(crate) fn batch(&mut self, changes: &[ExternalChange]) {
        self.batch_outcome(changes);
    }

    fn batch_outcome(&mut self, changes: &[ExternalChange]) -> SyncDisposition {
        let Some(_operation) = self.lifecycle.enter() else {
            return SyncDisposition::Complete;
        };
        if changes.is_empty() {
            return SyncDisposition::Complete;
        }
        // Fino alla fine, durevolezza compresa: la fila non è in silenzio.
        let _running = self.progress.enter();
        let Some(rules_changed) = self.refresh_gitignore(changes) else {
            return SyncDisposition::Fatal;
        };
        // Fase 1a — politica e handle owned, senza I/O, sotto read.
        let preflights = {
            let ws = match self.workspace.read() {
                Ok(ws) => ws,
                Err(error) => {
                    self.report_fatal(error);
                    return SyncDisposition::Fatal;
                }
            };
            renames::settle(&ws, changes)
                .iter()
                .map(|change| match change {
                    ExternalChange::Touched(path) => WatcherPreflight::Sync {
                        path: path.clone(),
                        ignore: ws.prepare_is_ignored(path),
                    },
                    ExternalChange::Renamed { from, to } => WatcherPreflight::Rename {
                        from: from.clone(),
                        from_ignore: ws.prepare_is_ignored(from),
                        to: to.clone(),
                        to_ignore: ws.prepare_is_ignored(to),
                    },
                })
                .collect::<Vec<_>>()
        };
        // Fase 1b — l'eventuale stat file/cartella, fuori da Custody.
        let preflighted = preflights
            .into_iter()
            .map(WatcherPreflight::invoke)
            .collect::<Vec<_>>();
        let named = preflighted
            .iter()
            .flat_map(PreflightedWatcherChange::paths)
            .cloned()
            .collect::<BTreeSet<_>>();
        let admitted = preflighted
            .iter()
            .flat_map(PreflightedWatcherChange::admitted_paths)
            .cloned()
            .collect::<BTreeSet<_>>();
        // Fase 1c — routing e piani puri sotto read, dai soli esiti del filtro.
        let (planned, scopes) = {
            let ws = match self.workspace.read() {
                Ok(ws) => ws,
                Err(error) => {
                    self.report_fatal(error);
                    return SyncDisposition::Fatal;
                }
            };
            let mut seen = BTreeSet::new();
            let planned = preflighted
                .into_iter()
                .flat_map(|change| change.plan_in_turn(&ws, &mut seen))
                .collect::<Vec<_>>();
            let scopes = admitted
                .iter()
                .map(|path| ws.prepare_catch_up_within(path))
                // Con regole nuove i file riammessi non hanno un evento loro.
                .chain(rules_changed.then(|| ws.prepare_catch_up()))
                .collect::<Vec<_>>();
            (planned, scopes)
        };
        // Fase 1c-bis — le cartelle. Una cartella spostata dentro, rinominata
        // o portata via arriva come un path solo, senza eventi per i file che
        // contiene: la loro differenza si calcola come la riconciliazione
        // d'apertura, ristretta a quella cartella. Su un file costa una `stat`.
        let Some((folders, scope_failed)) = self.folder_plans(scopes, &named) else {
            return SyncDisposition::Fatal;
        };
        // Fase 1d — stat/read/parse e side-data restano fuori da Custody.
        let job = self.progress.begin(planned.len() + folders.len());
        let invoked = planned.into_iter().map(PlannedWatcherChange::invoke).chain(
            folders
                .into_iter()
                .map(|(path, plan)| InvokedWatcherChange::Sync(path, plan.map(SyncPlan::invoke))),
        );
        let apply = self.apply_batch_prepared(invoked, job);
        // Fase 3 — la durevolezza è un finally soltanto dopo una mutazione:
        // un errore di prepare pulito non ha feed staged da flushare.
        let flushed = if apply.outcome.is_ok() || apply.mutated {
            self.flush()
        } else {
            Ok(false)
        };
        match self.finish_batch(apply, flushed) {
            SyncDisposition::Complete if scope_failed => SyncDisposition::Warning,
            disposition => disposition,
        }
    }

    /// I piani dei file che stanno sotto le cartelle toccate dal lotto.
    ///
    /// La camminata gira fuori da `Custody`; i piani si fanno sotto prestito
    /// condiviso, come quelli del lotto. Un path che il lotto nomina già resta
    /// al suo piano, e un file sotto due cartelle toccate esce una volta sola:
    /// due piani dello stesso path presi dallo stesso stato non si applicano
    /// uno dopo l'altro. Una camminata fallita è un avviso del vault, come
    /// nella riconciliazione d'apertura, e non ferma il resto del lotto.
    /// `None` vuol dire workspace inservibile, già riferito come guasto.
    #[allow(clippy::type_complexity)]
    fn folder_plans(
        &self,
        scopes: Vec<PreparedCatchUp>,
        named: &BTreeSet<Utf8PathBuf>,
    ) -> Option<(Vec<(Utf8PathBuf, Option<SyncPlan>)>, bool)> {
        let mut snapshots = Vec::new();
        let mut failed = false;
        for scope in scopes {
            match scope.invoke() {
                Ok(snapshot) if snapshot.is_empty() => {}
                Ok(snapshot) => snapshots.push(snapshot),
                Err(error) => {
                    failed = true;
                    match self.workspace.write() {
                        Ok(mut ws) => ws.note_catch_up_failure(error),
                        Err(error) => {
                            self.report_fatal(error);
                            return None;
                        }
                    }
                }
            }
        }
        if snapshots.is_empty() {
            return Some((Vec::new(), failed));
        }
        let ws = match self.workspace.read() {
            Ok(ws) => ws,
            Err(error) => {
                self.report_fatal(error);
                return None;
            }
        };
        let mut seen = BTreeSet::new();
        let plans = snapshots
            .into_iter()
            .flat_map(|snapshot| ws.plan_catch_up(snapshot))
            .filter(|(path, _)| !named.contains(path) && seen.insert(path.clone()))
            .collect();
        Some((plans, failed))
    }

    /// Rilegge il `.gitignore` se il lotto lo nomina, prima di chiedere quali
    /// path ammettere: `true` se le regole sono cambiate. Un file che non si
    /// legge lascia le regole di prima e un avviso nel log. `None` vuol dire
    /// workspace inservibile, già riferito come guasto.
    fn refresh_gitignore(&self, changes: &[ExternalChange]) -> Option<bool> {
        let prepared = match self.workspace.read() {
            Ok(ws) => changes.iter().find_map(|change| match change {
                ExternalChange::Touched(path) => ws.prepare_gitignore(path),
                ExternalChange::Renamed { from, to } => ws
                    .prepare_gitignore(from)
                    .or_else(|| ws.prepare_gitignore(to)),
            }),
            Err(error) => {
                self.report_fatal(error);
                return None;
            }
        };
        Some(prepared.is_some_and(|prepared| {
            prepared.invoke().unwrap_or_else(|error| {
                tracing::warn!(target: "fub.host", "le regole del .gitignore restano quelle di prima: {error}");
                false
            })
        }))
    }

    /// **Il primo lotto del rilevatore, calcolato per differenza** (§15.7).
    ///
    /// Il rilevatore comincia a guardare quando chi apre lo avvia, e la
    /// scansione ha fotografato il vault **prima**: in mezzo — tutta la seconda
    /// fase dell'apertura — un cambiamento esterno non è nella fotografia e
    /// non è ancora guardato, e nessun evento lo recuperava fino alla
    /// riapertura. Chi apre chiama questo subito dopo `start`, e la finestra si
    /// chiude: i piani sono la differenza fra il disco adesso e l'anagrafe
    /// della scansione, e si applicano con la stessa porta dei lotti veri —
    /// stesso attore, stesso diritto all'impronta. Un cambiamento caduto nella
    /// finestra esce **una volta sola**: chi è rimasto com'era non si legge
    /// (la cache dei metadati, §14.1), e un lotto del rilevatore che arrivasse
    /// dopo su un path già allineato non trova niente da fare (l'impronta è la
    /// stessa, difetto 0196).
    ///
    /// La scansione, la lettura, il parse e i feed agli indici attraversano
    /// soltanto token owned fuori da `Custody`; sotto prestito restano le
    /// fotografie e le brevi mutazioni del core. Anche un vault senza
    /// rilevatore la chiama: la finestra c'è per ogni fabbrica, e ciò che il
    /// rilevatore avrebbe visto se fosse stato acceso lo vede il workspace.
    ///
    /// La usa anche il rilevatore quando il backend dichiara di aver perso
    /// eventi (`Rescan`, per esempio la coda di inotify piena): quali path
    /// siano cambiati non si sa più, e si riallinea tutto il vault.
    #[cfg(any(test, feature = "notify-watcher"))]
    pub(crate) fn catch_up(&mut self) {
        self.catch_up_outcome();
    }

    #[cfg(any(test, feature = "notify-watcher"))]
    fn catch_up_outcome(&mut self) -> SyncDisposition {
        let Some(_operation) = self.lifecycle.enter() else {
            return SyncDisposition::Complete;
        };
        let _phase = tracing::info_span!(target: "fub.opening", "catch_up").entered();
        let _running = self.progress.enter();
        // Fase 1a — soltanto handle e cache owned sotto prestito condiviso.
        let scan = {
            let ws = match self.workspace.read() {
                Ok(ws) => ws,
                Err(error) => {
                    self.report_fatal(error);
                    return SyncDisposition::Fatal;
                }
            };
            ws.prepare_catch_up()
        };
        // Fase 1b — camminata e filtro delle impronte fuori da Custody.
        let snapshot = match scan.invoke() {
            Ok(snapshot) => snapshot,
            Err(error) => {
                match self.workspace.write() {
                    Ok(mut ws) => ws.note_catch_up_failure(error),
                    Err(error) => {
                        self.report_fatal(error);
                        return SyncDisposition::Fatal;
                    }
                }
                if let Err(error) = drain_events(&self.workspace) {
                    self.report_fatal(error);
                    return SyncDisposition::Fatal;
                }
                return SyncDisposition::Warning;
            }
        };
        // Fase 1c — piani puri sullo stato corrente del kernel.
        let plans = {
            let ws = match self.workspace.read() {
                Ok(ws) => ws,
                Err(error) => {
                    self.report_fatal(error);
                    return SyncDisposition::Fatal;
                }
            };
            ws.plan_catch_up(snapshot)
        };
        if plans.is_empty() {
            return SyncDisposition::Complete;
        }
        // Fase 1d — stat-read-stat e Format/Syntax fuori da Custody.
        let job = self.progress.begin(plans.len());
        let prepared = plans
            .into_iter()
            .map(|(path, plan)| InvokedWatcherChange::Sync(path, plan.map(SyncPlan::invoke)));
        let apply = self.apply_batch_prepared(prepared, job);
        // Fase 3 — come per un lotto notificato, i feed già riusciti vanno resi
        // durevoli anche se un piano successivo ha fallito.
        let flushed = if apply.outcome.is_ok() || apply.mutated {
            self.flush()
        } else {
            Ok(false)
        };
        self.finish_batch(apply, flushed)
    }

    // Il lotto conserva un solo drain, ma ogni feed/rimozione lascia il guard
    // prima di notificare gli indici. Il turno conserva la stessa unità di
    // scrittura.
    /// Con un `job` il lotto si applica a fette di [`progress::SLICE`]: alla
    /// fine di ognuna il job dice a che punto è e gli eventi escono, sotto lo
    /// stesso turno. Senza, un drain solo alla fine, come sempre.
    fn apply_batch_prepared(
        &self,
        changes: impl IntoIterator<Item = InvokedWatcherChange>,
        job: Option<fub_abi::traits::JobId>,
    ) -> BatchApply {
        let _turn = self.workspace.write_turn();
        let mut dispatch = match EventDispatchGuard::new(&self.workspace) {
            Ok(dispatch) => Some(dispatch),
            Err(error) => {
                return BatchApply {
                    outcome: Err(error),
                    mutated: false,
                    outcome_reported: false,
                };
            }
        };
        let mut mutated = false;
        // Il primo guasto di un percorso (vedi `apply_sync`).
        let mut path_failure: Option<PluginError> = None;
        let mut sliced = 0;
        let outcome: Result<(), PluginError> = (|| {
            for change in changes {
                if let Some(job) = job {
                    if sliced == progress::SLICE {
                        self.progress
                            .advance(&mut *self.workspace.write()?, job, sliced);
                        sliced = 0;
                        if let Some(open) = dispatch.take() {
                            open.restore()?;
                        }
                        drain_events(&self.workspace)?;
                        dispatch = Some(EventDispatchGuard::new(&self.workspace)?);
                    }
                    sliced += 1;
                }
                self.apply_change(change, &mut mutated, &mut path_failure)?;
            }
            if let Some(job) = job {
                self.progress
                    .advance(&mut *self.workspace.write()?, job, sliced);
            }
            Ok(())
        })();
        let restored = dispatch.map_or(Ok(()), EventDispatchGuard::restore);
        let drained = drain_events(&self.workspace);
        let outcome = outcome.and(restored).and(drained);
        let outcome_reported = outcome.is_ok() && path_failure.is_some();
        BatchApply {
            outcome: match path_failure {
                Some(error) if outcome.is_ok() => Err(error),
                _ => outcome,
            },
            mutated,
            outcome_reported,
        }
    }

    /// Applica un cambiamento del lotto, sotto il turno di chi chiama.
    fn apply_change(
        &self,
        change: InvokedWatcherChange,
        mutated: &mut bool,
        path_failure: &mut Option<PluginError>,
    ) -> Result<(), PluginError> {
        match change {
            InvokedWatcherChange::Sync(path, parsed) => {
                self.apply_sync(&path, parsed, mutated, path_failure)
            }
            InvokedWatcherChange::Later(change) => {
                let planned = change.plan(&*self.workspace.read()?);
                for change in planned {
                    self.apply_change(change.invoke(), mutated, path_failure)?;
                }
                Ok(())
            }
            InvokedWatcherChange::Apart(rename, changes) => {
                self.apply_apart(rename, changes, mutated, path_failure)
            }
            InvokedWatcherChange::Asset(parsed, rename) => {
                let pending = self
                    .workspace
                    .write()?
                    .prepare_external_asset_rename(parsed);
                let Some(pending) = pending else {
                    return self.apply_unverified(rename, mutated, path_failure);
                };
                let completed = pending.invoke();
                let finished = self
                    .workspace
                    .write()?
                    .finish_external_asset_rename(completed);
                // Una riga per rinomina, prima che la prossima sposti i suoi
                // dati: il drenaggio è a fine lotto.
                append_entry_rows(&self.workspace)?;
                *mutated |= finished.map_err(|failure| failure.0)?;
                Ok(())
            }
            InvokedWatcherChange::Document(parsed, rename) => {
                let pending = self
                    .workspace
                    .write()?
                    .prepare_external_document_rename(parsed)?;
                let Some(pending) = pending else {
                    return self.apply_unverified(rename, mutated, path_failure);
                };
                let completed = pending.invoke();
                let finished = self
                    .workspace
                    .write()?
                    .finish_external_document_rename(completed);
                // Come sopra: la riga prima della prossima mossa.
                append_entry_rows(&self.workspace)?;
                *mutated |= finished.map_err(|failure| failure.0)?;
                Ok(())
            }
        }
    }

    /// Una rinomina non convalidata: il file si è spostato lo stesso, e i due
    /// path si riconciliano come due `Touched`, pianificati adesso. Un piano
    /// fatto prima del lotto potrebbe essere già superato.
    fn apply_unverified(
        &self,
        rename: RenameToRemember,
        mutated: &mut bool,
        path_failure: &mut Option<PluginError>,
    ) -> Result<(), PluginError> {
        let plans = {
            let ws = self.workspace.read()?;
            rename.paths().map(|path| {
                let plan = ws.plan_sync_admitted(path);
                (path.to_owned(), plan)
            })
        };
        let changes = plans.map(|(path, plan)| (path, plan.map(SyncPlan::invoke)));
        self.apply_apart(rename, changes, mutated, path_failure)
    }

    /// I due path di una rinomina che nessuno porta dietro, e poi il ricordo di
    /// chi era il nome sparito: senza, la raccolta ne cancellerebbe i dati.
    fn apply_apart(
        &self,
        rename: RenameToRemember,
        changes: impl IntoIterator<Item = (Utf8PathBuf, Option<ParsedChange>)>,
        mutated: &mut bool,
        path_failure: &mut Option<PluginError>,
    ) -> Result<(), PluginError> {
        for (path, parsed) in changes {
            self.apply_sync(&path, parsed, mutated, path_failure)?;
        }
        self.workspace.write()?.remember_rename(rename);
        append_entry_rows(&self.workspace)
    }

    /// Porta nel workspace un path già letto fuori da `Custody`.
    ///
    /// Un guasto di quel path — il kernel l'ha già annotato e riferito — resta
    /// suo: si ricorda il primo e il lotto prosegue. Un `Err` è la macchina
    /// stessa che non tiene più.
    fn apply_sync(
        &self,
        path: &Utf8Path,
        parsed: Option<ParsedChange>,
        mutated: &mut bool,
        path_failure: &mut Option<PluginError>,
    ) -> Result<(), PluginError> {
        let pending = {
            let mut ws = self.workspace.write()?;
            match ws.prepare_sync_path_prepared(path, parsed) {
                Ok(pending) => pending,
                Err(error) => {
                    // The kernel records this per-path failure (including
                    // malformed input) before returning it; the caller must
                    // not emit a duplicate Trouble.
                    path_failure.get_or_insert(error.into());
                    return Ok(());
                }
            }
        };
        let Some(pending) = pending else {
            return Ok(());
        };
        let completed = pending.invoke();
        match self.workspace.write()?.finish_sync_path_prepared(completed) {
            Ok(true) => *mutated = true,
            Ok(false) => {}
            Err(failure) => {
                let (error, completed) = *failure;
                drop(completed);
                return Err(error);
            }
        }
        Ok(())
    }

    /// Conclude a batch without losing either half of its durability attempt.
    ///
    /// Per-path parse/read failures have already gone through the kernel's
    /// warning path. Everything else means that the synchronization machinery
    /// itself is no longer trustworthy: publish a fatal Trouble and stop
    /// advertising the watcher instead of silently continuing with stale state.
    fn finish_batch(
        &self,
        apply: BatchApply,
        flushed: Result<bool, PluginError>,
    ) -> SyncDisposition {
        let mut disposition = SyncDisposition::Complete;
        if let Err(error) = apply.outcome {
            if apply.outcome_reported {
                disposition = SyncDisposition::Warning;
            } else {
                self.report_fatal(error);
                disposition = SyncDisposition::Fatal;
            }
        }
        match flushed {
            Ok(true) => {
                if disposition == SyncDisposition::Complete {
                    disposition = SyncDisposition::Warning;
                }
            }
            Ok(false) => {}
            Err(error) => {
                self.report_fatal(error);
                disposition = SyncDisposition::Fatal;
            }
        }
        disposition
    }

    /// Publish a fatal synchronization failure and make the shared status
    /// conservative even if event delivery itself is unavailable.
    fn report_fatal(&self, error: PluginError) {
        self.watching.store(false, Ordering::Release);
        tracing::error!(target: "fub.host", "watcher synchronization stopped: {error}");
        if let Err(delivery) = with_event_drain(&self.workspace, |ws| {
            ws.watch_flag().store(false, Ordering::Release);
            ws.report_host_trouble(Severity::Failure, error);
        }) {
            tracing::error!(
                target: "fub.host",
                "watcher synchronization failure could not be reported: {delivery}"
            );
        }
    }

    /// Fine del lotto: è il punto tranquillo in cui rendere durevoli gli indici.
    /// Il kernel non sa quando finisce un lotto — lo sa chi il lotto lo ha
    /// formato.
    ///
    /// Un flush che non scrive perde un **derivato** (0052: `Warning`), ed è una
    /// perdita che l'utente ha il diritto di sapere: chi cerca, fino alla
    /// prossima apertura, riceve una risposta incompleta. Pavimento e porta
    /// insieme (0062): una riga nel log, una nel canale.
    fn flush(&mut self) -> Result<bool, PluginError> {
        let flush_errors = crate::teardown::flush_indexes(&self.workspace)?;
        if flush_errors.is_empty() {
            return Ok(false);
        }
        for error in &flush_errors {
            tracing::warn!(target: "fub.host", "flush index: {error}");
        }
        with_event_drain(&self.workspace, |ws| {
            for error in flush_errors {
                ws.report_host_trouble(
                    Severity::Warning,
                    PluginError::Internal(format!("flush index: {error}").into()),
                );
            }
        })?;
        Ok(true)
    }

    /// **Il rilevamento è finito, e da adesso si vede** (§9.7). Un errore del
    /// debouncer non è un evento perso: è che questo vault ha smesso di sapere
    /// quando cambia da fuori — limite di inotify su un vault grande, un network
    /// share che si stacca. Non è la perdita di un dato ma la perdita di un
    /// meccanismo: da qui in poi l'indice drifta in silenzio, e non sapere che
    /// il rilevamento è morto è esattamente il caso in cui il canale serve.
    /// `Failure` perché ciò che si perde non si ricostruisce riaprendo il vault
    /// — il rilevamento va riallacciato a mano.
    /// È `pub` come `batch`, e per la stessa ragione: le due cose che un
    /// rilevatore ha da dire al workspace sono «ecco cosa è cambiato» e «ho
    /// smesso di vedere», e la seconda non è meno di `notify` della prima.
    pub(crate) fn watch_died(&mut self, reasons: Vec<String>) {
        self.watching.store(false, Ordering::Release);
        // I motivi si scrivono nel log **prima** del prestito: se il vault è
        // avvelenato il canale degli eventi non c'è più, e la ragione per cui
        // il rilevamento è morto resterebbe l'unica cosa che nessuno ha detto.
        for reason in &reasons {
            tracing::error!(target: "fub.host", "{reason}");
        }
        if let Err(error) = with_event_drain(&self.workspace, |ws| {
            ws.watch_flag().store(false, Ordering::Release);
            for reason in reasons {
                ws.report_host_trouble(Severity::Failure, PluginError::Internal(reason.into()));
            }
        }) {
            tracing::error!(
                target: "fub.host",
                "watcher failure could not be reported: {error}"
            );
        }
    }
}

#[cfg(feature = "notify-watcher")]
pub use notify_watcher::NotifyWatcher;

#[cfg(feature = "notify-watcher")]
mod folders;
mod progress;
mod renames;

#[cfg(feature = "notify-watcher")]
mod notify_watcher;
