//! Chi guarda la cartella del tema collegato, e chi la tiene: il custode dei
//! temi dell'host ([`ThemeKeeper`]).
//!
//! Sta accanto a [`crate::watcher`], ma non è l'osservatore del vault e non ne
//! condivide niente oltre a `notify` e al suo debouncer: il vault si
//! sincronizza col kernel, un tema collegato dice soltanto alla shell «è
//! cambiato, rileggilo». Ci sono tre differenze che contano:
//!
//! - **una cartella sola**, quella scritta nella chiave
//!   [`DEVELOPER_THEME_FOLDER`](crate::settings::DEVELOPER_THEME_FOLDER), e
//!   solo con la modalità sviluppatore accesa e solo se le porte la dicono
//!   `ready` (mai una radice qualunque, mai seguendo i link simbolici); il
//!   montaggio gira su un thread del custode, mai su quello di chi scrive
//!   l'impostazione, e fra due richieste vince l'ultima; con una cartella nuova il
//!   vecchio osservatore si smonta prima che parta il nuovo, e si smonta con
//!   «Scollega», con la modalità spenta e alla chiusura dell'app;
//! - **un debounce di circa 200 ms** ([`THEME_WATCH_DEBOUNCE`]): un editor che
//!   salva con un rename (un file temporaneo, poi il nome vero) fa un cambio
//!   solo, e cinquanta salvataggi di fila fanno pochi eventi, non cinquanta;
//!   le notifiche dello stesso salvataggio che arrivano oltre il debounce (un
//!   rename lento, su Windows) trovano gli stessi file con lo stesso
//!   contenuto e non fanno un secondo evento;
//! - **nessun lucchetto dell'host attraverso la consegna**: la callback legge
//!   la cartella con le porte di [`crate::theme::theme_link`] e chiama
//!   l'uscita (l'evento `fub://theme-changed` dell'app), senza prendere il
//!   lucchetto del custode. Chi smonta può quindi aspettare che la consegna in
//!   volo finisca (`Debouncer::stop` aspetta il suo thread) tenendo il proprio
//!   lucchetto, e dopo lo smontaggio niente di vecchio esce più.

use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use camino::{Utf8Path, Utf8PathBuf};
use fub_kernel::storage::{identity_of_the_file, Identity};

use crate::theme::{theme_link, ThemeLink, ThemeLinkState};

/// Quanto aspetta il debouncer prima di dire che la cartella è cambiata.
pub const THEME_WATCH_DEBOUNCE: Duration = Duration::from_millis(200);

/// L'uscita degli eventi del tema collegato: l'app la riempie con l'evento
/// `fub://theme-changed` verso la finestra principale.
pub type ThemeLinkSink = Arc<dyn Fn(&ThemeLink) + Send + Sync>;

/// L'ultimo id e nome letti dal manifest della cartella collegata: un
/// salvataggio a metà, col manifest che non si legge, dice ancora di chi è
/// l'evento.
#[cfg_attr(not(feature = "notify-watcher"), allow(dead_code))]
#[derive(Clone, Default)]
struct Known {
    id: Option<String>,
    name: Option<String>,
}

/// Ogni quanto il custode riprova una cartella collegata che nessuno guarda
/// (sparita, rifiutata all'avvio, un osservatore perso): appena torna pronta,
/// la si guarda di nuovo e la shell lo sa.
pub const THEME_WATCH_RETRY: Duration = Duration::from_secs(1);

/// Il custode guarda da sé, ogni [`THEME_WATCH_RETRY`], se la cartella è
/// ancora quella? Solo su macOS: FSEvents mette insieme ciò che è successo da
/// poco a un file, e una cartella creata e tolta a breve distanza arriva come
/// «creata e tolta»; il debounce le annulla a vicenda e nessuno dice che la
/// cartella non c'è più.
const LOOKS_AT_THE_FOLDER: bool = cfg!(target_os = "macos");

/// Che cosa rileggere per decidere la cartella: la chiave e la modalità.
type Resolve = Box<dyn FnOnce() -> (Option<Utf8PathBuf>, Option<Utf8PathBuf>) + Send>;

/// Una richiesta di sincronizzazione, col suo numero.
struct Job {
    generation: u64,
    resolve: Resolve,
}

/// Lo slot fra chi chiede e il thread del custode: **una** richiesta che
/// aspetta (l'ultima: una nuova prende il posto di quella che aspettava), e
/// ciò che il thread sta facendo.
#[derive(Default)]
struct Slot {
    next: Option<Job>,
    busy: bool,
    /// Un osservatore si è scoperto morto, o qualcuno chiede di riprovare.
    recheck: bool,
    /// C'è una cartella collegata che nessuno guarda: il thread riprova ogni
    /// [`THEME_WATCH_RETRY`].
    degraded: bool,
    /// C'è una cartella guardata da un osservatore vivo.
    watching: bool,
    closed: bool,
}

#[derive(Default)]
struct Shared {
    slot: Mutex<Slot>,
    turn: Condvar,
}

impl Shared {
    fn wake_recheck(&self) {
        held(&self.slot).recheck = true;
        self.turn.notify_all();
    }
}

/// Il custode del tema collegato: la cartella guardata e il suo osservatore.
///
/// Ogni cambio di collegamento passa da [`ThemeKeeper::watch_now`] o da
/// [`ThemeKeeper::request`], serializzato dal lucchetto `ops`; la consegna
/// degli eventi non lo prende mai. Le richieste le esegue **un solo thread**
/// del custode, con uno slot per l'ultima: mille richieste di fila non fanno
/// mille thread, e di quelle che aspettano vale l'ultima. Ogni richiesta ha un
/// numero (`generation`): sotto `ops` passa soltanto l'ultima, quindi un
/// risultato vecchio non sovrascrive mai uno nuovo.
pub(crate) struct ThemeKeeper {
    /// Serializza montaggio e smontaggio, e tiene ciò che è montato.
    ops: Mutex<Mounted>,
    /// L'uscita, che l'app installa dopo aver creato la finestra.
    sink: Arc<Mutex<Option<ThemeLinkSink>>>,
    known: Arc<Mutex<Known>>,
    /// Il numero dell'ultima richiesta: chi arriva sotto `ops` con un numero
    /// più vecchio non tocca niente.
    generation: AtomicU64,
    /// Chiuso (fine dell'app): nessuna richiesta monta più niente.
    closed: AtomicBool,
    shared: Arc<Shared>,
    /// Il thread del custode, nato alla prima richiesta.
    worker: Mutex<Option<std::thread::JoinHandle<()>>>,
    /// Quanti thread del custode sono nati: uno, per tutta la vita.
    workers_started: AtomicUsize,
    /// Chi fa partire l'osservatore: `FolderWatch::start`, o un finto nei test.
    start: StartWatch,
}

/// Fa partire l'osservatore di una cartella.
type StartWatch = fn(&Utf8Path, Delivery) -> Result<FolderWatch, String>;

impl Default for ThemeKeeper {
    fn default() -> Self {
        Self::starting_with(FolderWatch::start)
    }
}

impl Drop for ThemeKeeper {
    /// Il thread del custode tiene il custode solo per il tempo di un giro:
    /// qui gli si dice di finire, senza aspettarlo (potrebbe essere lui a far
    /// cadere l'ultimo riferimento).
    fn drop(&mut self) {
        held(&self.shared.slot).closed = true;
        self.shared.turn.notify_all();
    }
}

#[derive(Default)]
struct Mounted {
    folder: Option<Utf8PathBuf>,
    config_dir: Option<Utf8PathBuf>,
    watch: Option<FolderWatch>,
    /// Falso quando l'osservatore si è scoperto morto: la cartella è stata
    /// tolta (anche se poi è tornata, è un'altra), o il sistema ha smesso.
    alive: Arc<AtomicBool>,
    /// Chi consegna per `watch`: con lui il custode dice da sé che la cartella
    /// non è più quella.
    delivery: Option<Delivery>,
}

impl Mounted {
    /// Un osservatore c'è, ed è vivo.
    fn live(&self) -> bool {
        self.watch.is_some() && self.alive.load(Ordering::Acquire)
    }
}

fn held<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// L'identità della cartella sul disco: una cartella tolta e rifatta (un
/// `rm -rf dist` e un build) ha lo stesso nome ma non è più quella guardata.
/// Il volume e l'inode su unix, il numero di serie del volume e l'indice del
/// file su Windows ([`identity_of_the_file`]). Su Windows l'osservatore non
/// dice niente della cartella guardata stessa (riporta solo ciò che c'è
/// dentro, e tace quando la cartella sparisce): senza un'identità vera una
/// cartella rifatta sembrerebbe quella di prima, con l'osservatore già morto.
fn root_id(folder: &Utf8Path) -> Option<Identity> {
    identity_of_the_file(folder)
}

impl ThemeKeeper {
    fn starting_with(start: StartWatch) -> Self {
        Self {
            ops: Mutex::default(),
            sink: Arc::default(),
            known: Arc::default(),
            generation: AtomicU64::new(0),
            closed: AtomicBool::new(false),
            shared: Arc::default(),
            worker: Mutex::default(),
            workers_started: AtomicUsize::new(0),
            start,
        }
    }

    /// Installa l'uscita degli eventi; gli osservatori già montati la usano
    /// dal prossimo cambio.
    pub(crate) fn set_sink(&self, sink: ThemeLinkSink) {
        *held(&self.sink) = Some(sink);
    }

    /// La cartella guardata adesso da un osservatore vivo, se c'è.
    pub(crate) fn watched(&self) -> Option<Utf8PathBuf> {
        let mounted = held(&self.ops);
        if mounted.live() {
            mounted.folder.clone()
        } else {
            None
        }
    }

    /// `folder` è guardata adesso da un osservatore vivo?
    pub(crate) fn is_watching(&self, folder: &Utf8Path) -> bool {
        let mounted = held(&self.ops);
        mounted.live() && mounted.folder.as_deref() == Some(folder)
    }

    /// Fa nascere il thread del custode, una volta sola. Tiene il custode
    /// solo debolmente: un host che cade senza chiudere non resta appeso a
    /// lui.
    fn ensure_worker(self: &Arc<Self>) -> bool {
        let mut worker = held(&self.worker);
        if worker.is_some() {
            return true;
        }
        let keeper = Arc::downgrade(self);
        let shared = Arc::clone(&self.shared);
        match std::thread::Builder::new()
            .name("fub-theme-link".into())
            .spawn(move || work(keeper, shared))
        {
            Ok(handle) => {
                self.workers_started.fetch_add(1, Ordering::AcqRel);
                *worker = Some(handle);
                true
            }
            Err(error) => {
                tracing::warn!(
                    target: "fub.host",
                    "the linked theme folder keeper could not start: {error}"
                );
                false
            }
        }
    }

    /// Chiede un cambio di collegamento **fuori da chi chiama**: `resolve`
    /// (che rilegge la chiave e la modalità) e il montaggio, che legge il disco
    /// e aspetta lo smontaggio del vecchio, girano sul thread del custode. Così
    /// un comando sincrono dell'app, sul thread principale, non si ferma qui.
    /// Fra più richieste vince l'ultima: una richiesta che aspettava è presa
    /// dalla nuova.
    pub(crate) fn request(
        self: &Arc<Self>,
        resolve: impl FnOnce() -> (Option<Utf8PathBuf>, Option<Utf8PathBuf>) + Send + 'static,
    ) {
        if self.closed.load(Ordering::Acquire) || !self.ensure_worker() {
            return;
        }
        let generation = self.generation.fetch_add(1, Ordering::AcqRel) + 1;
        held(&self.shared.slot).next = Some(Job {
            generation,
            resolve: Box::new(resolve),
        });
        self.shared.turn.notify_all();
    }

    /// Chiede di riprovare adesso la cartella collegata che nessuno guarda, e
    /// aspetta che il giro sia fatto.
    pub(crate) fn revive(self: &Arc<Self>) {
        if self.closed.load(Ordering::Acquire) || !self.ensure_worker() {
            return;
        }
        self.shared.wake_recheck();
        self.settle();
    }

    /// Aspetta che le richieste in volo abbiano finito: chi legge lo stato
    /// subito dopo un cambio (Aspetto, i test) vede quello deciso.
    pub(crate) fn settle(&self) {
        if held(&self.worker).is_none() {
            return;
        }
        let mut slot = held(&self.shared.slot);
        while !slot.closed && (slot.next.is_some() || slot.busy || slot.recheck) {
            slot = self
                .shared
                .turn
                .wait(slot)
                .unwrap_or_else(PoisonError::into_inner);
        }
    }

    /// Guarda `folder` adesso, da chi chiama (che è già fuori dal thread
    /// principale): come una richiesta, ma senza aspettare il thread. Con
    /// `again` anche la stessa cartella si rimonta: chi la collega di nuovo
    /// (sparita e tornata) vuole che la si guardi da capo.
    pub(crate) fn watch_now(
        self: &Arc<Self>,
        config_dir: Option<&Utf8Path>,
        folder: Option<&Utf8Path>,
        again: bool,
    ) {
        if self.closed.load(Ordering::Acquire) {
            return;
        }
        // Il thread serve dopo: è lui che riprova una cartella non guardata.
        self.ensure_worker();
        let generation = self.generation.fetch_add(1, Ordering::AcqRel) + 1;
        self.apply(generation, config_dir, folder, again);
    }

    /// Guarda `folder`, o niente con `None`, se la richiesta `generation` è
    /// ancora l'ultima. La stessa cartella già guardata da un osservatore vivo
    /// non si rimonta; una diversa, o la stessa con l'osservatore morto,
    /// smonta prima il vecchio (aspettando la sua consegna in volo).
    fn apply(
        &self,
        generation: u64,
        config_dir: Option<&Utf8Path>,
        folder: Option<&Utf8Path>,
        again: bool,
    ) {
        let mut mounted = held(&self.ops);
        if generation != self.generation.load(Ordering::Acquire) {
            return;
        }
        if self.closed.load(Ordering::Acquire) && folder.is_some() {
            return;
        }
        let same = mounted.folder.as_deref() == folder;
        if !again && same && (folder.is_none() || mounted.live()) {
            return;
        }
        // Era la stessa cartella, e nessuno la guardava: tornata a reggere,
        // la shell la rilegge.
        let revived = same && !again;
        let announce = match folder {
            Some(folder) => self.mount(&mut mounted, config_dir, folder),
            None => {
                self.unmount(&mut mounted);
                None
            }
        };
        self.note_degraded(&mounted);
        drop(mounted);
        if let (true, Some(delivery)) = (revived, announce) {
            delivery.changed(Vec::new(), false);
        }
    }

    /// Un giro di riprova: la cartella collegata, se nessuno la guarda, si
    /// rimonta; se adesso regge, la shell la rilegge.
    fn recheck(&self) {
        let mut mounted = held(&self.ops);
        let folder = match &mounted.folder {
            Some(folder) if !mounted.live() && !self.closed.load(Ordering::Acquire) => {
                folder.clone()
            }
            _ => {
                self.note_degraded(&mounted);
                return;
            }
        };
        let config_dir = mounted.config_dir.clone();
        let announce = self.mount(&mut mounted, config_dir.as_deref(), &folder);
        self.note_degraded(&mounted);
        drop(mounted);
        if let Some(delivery) = announce {
            delivery.changed(Vec::new(), false);
        }
    }

    /// La cartella guardata è ancora quella? Se è stata tolta, o rifatta, e
    /// l'osservatore non l'ha detto, lo si dice qui: l'evento, e la riprova.
    fn look(&self) {
        let gone = {
            let mounted = held(&self.ops);
            match &mounted.delivery {
                Some(delivery) if mounted.live() && !delivery.same_root() => delivery.clone(),
                _ => return,
            }
        };
        gone.changed(Vec::new(), true);
    }

    fn unmount(&self, mounted: &mut Mounted) {
        // `drop` aspetta la consegna in volo del vecchio.
        mounted.watch = None;
        mounted.delivery = None;
        mounted.folder = None;
        mounted.config_dir = None;
        *held(&self.known) = Known::default();
    }

    /// Monta l'osservatore su `folder` al posto del vecchio. Si monta solo su
    /// una cartella che adesso è `ready`: una cartella mancante, rifiutata o
    /// di un altro tema non si guarda, e nessun percorso arrivato da chissà
    /// dove (`/`) apre un osservatore ricorsivo. Un osservatore che non parte
    /// (la piattaforma non lo sa fare, il sistema ha finito gli osservatori)
    /// lascia il collegamento senza rimontaggi, e lo dice il campo `watched`
    /// di [`ThemeLink`]. Torna chi consegna, se l'osservatore è partito.
    fn mount(
        &self,
        mounted: &mut Mounted,
        config_dir: Option<&Utf8Path>,
        folder: &Utf8Path,
    ) -> Option<Delivery> {
        self.unmount(mounted);
        let first = theme_link(config_dir, folder);
        *held(&self.known) = Known {
            id: first.id,
            name: first.name,
        };
        mounted.folder = Some(folder.to_owned());
        mounted.config_dir = config_dir.map(Utf8Path::to_owned);
        if first.state != ThemeLinkState::Ready {
            return None;
        }
        let alive = Arc::new(AtomicBool::new(true));
        let deliver = Delivery {
            config_dir: config_dir.map(Utf8Path::to_owned),
            folder: folder.to_owned(),
            root: root_id(folder),
            sink: self.sink.clone(),
            known: self.known.clone(),
            alive: alive.clone(),
            shared: self.shared.clone(),
            last: Arc::default(),
        };
        let announce = deliver.clone();
        match (self.start)(folder, deliver) {
            Ok(watch) => {
                mounted.watch = Some(watch);
                mounted.alive = alive;
                mounted.delivery = Some(announce.clone());
                Some(announce)
            }
            Err(error) => {
                tracing::warn!(
                    target: "fub.host",
                    folder = %folder,
                    "the linked theme folder is not watched: {error}"
                );
                None
            }
        }
    }

    /// Dice al thread se c'è una cartella collegata, e se qualcuno la guarda.
    fn note_degraded(&self, mounted: &Mounted) {
        let live = mounted.live();
        {
            let mut slot = held(&self.shared.slot);
            slot.degraded = mounted.folder.is_some() && !live;
            slot.watching = live;
        }
        // Il thread può essere fermo ad aspettare senza scadenza.
        if LOOKS_AT_THE_FOLDER && live {
            self.shared.turn.notify_all();
        }
    }

    /// Smonta l'osservatore (chiusura dell'app): dopo, nessuna richiesta
    /// rimonta più niente, e il thread del custode finisce.
    pub(crate) fn close(&self) {
        self.closed.store(true, Ordering::Release);
        {
            let mut slot = held(&self.shared.slot);
            slot.closed = true;
            slot.next = None;
        }
        self.shared.turn.notify_all();
        if let Some(worker) = held(&self.worker).take() {
            let _ = worker.join();
        }
        let generation = self.generation.fetch_add(1, Ordering::AcqRel) + 1;
        self.apply(generation, None, None, false);
    }

    /// Solo per i test: la cartella collegata adesso, guardata o no.
    #[cfg(test)]
    fn linked(&self) -> Option<Utf8PathBuf> {
        held(&self.ops).folder.clone()
    }
}

/// Il giro del thread del custode: prende l'ultima richiesta, o una riprova,
/// la fa, e lo dice a chi aspetta.
fn work(keeper: std::sync::Weak<ThemeKeeper>, shared: Arc<Shared>) {
    loop {
        let task = {
            let mut slot = held(&shared.slot);
            loop {
                if slot.closed {
                    return;
                }
                if let Some(job) = slot.next.take() {
                    slot.busy = true;
                    break Some(job);
                }
                if slot.recheck {
                    slot.recheck = false;
                    slot.busy = true;
                    break None;
                }
                if slot.degraded {
                    let (again, waited) = shared
                        .turn
                        .wait_timeout(slot, THEME_WATCH_RETRY)
                        .unwrap_or_else(PoisonError::into_inner);
                    slot = again;
                    if waited.timed_out() && slot.degraded && slot.next.is_none() && !slot.closed {
                        slot.busy = true;
                        break None;
                    }
                } else if LOOKS_AT_THE_FOLDER && slot.watching {
                    let (again, waited) = shared
                        .turn
                        .wait_timeout(slot, THEME_WATCH_RETRY)
                        .unwrap_or_else(PoisonError::into_inner);
                    slot = again;
                    if waited.timed_out() && slot.next.is_none() && !slot.recheck && !slot.closed {
                        drop(slot);
                        let Some(keeper) = keeper.upgrade() else {
                            return;
                        };
                        keeper.look();
                        drop(keeper);
                        slot = held(&shared.slot);
                    }
                } else {
                    slot = shared
                        .turn
                        .wait(slot)
                        .unwrap_or_else(PoisonError::into_inner);
                }
            }
        };
        let Some(keeper) = keeper.upgrade() else {
            return;
        };
        match task {
            Some(job) => {
                let (config_dir, folder) = (job.resolve)();
                keeper.apply(
                    job.generation,
                    config_dir.as_deref(),
                    folder.as_deref(),
                    false,
                );
            }
            None => keeper.recheck(),
        }
        drop(keeper);
        held(&shared.slot).busy = false;
        shared.turn.notify_all();
    }
}

/// Ciò che la callback dell'osservatore usa: niente del custode oltre
/// all'uscita, all'ultimo manifest e allo slot del suo thread, ognuno col suo
/// lucchetto breve.
#[derive(Clone)]
#[cfg_attr(not(feature = "notify-watcher"), allow(dead_code))]
struct Delivery {
    config_dir: Option<Utf8PathBuf>,
    folder: Utf8PathBuf,
    /// L'identità della cartella quando la si è cominciata a guardare.
    root: Option<Identity>,
    sink: Arc<Mutex<Option<ThemeLinkSink>>>,
    known: Arc<Mutex<Known>>,
    alive: Arc<AtomicBool>,
    shared: Arc<Shared>,
    /// L'impronta dell'ultimo evento con file salvati: un gruppo di notifiche
    /// che arriva oltre il debounce (un rename lento, su Windows) e trova gli
    /// stessi file con lo stesso contenuto non è un cambio nuovo.
    last: Arc<Mutex<Option<u64>>>,
}

#[cfg_attr(not(feature = "notify-watcher"), allow(dead_code))]
impl Delivery {
    /// La cartella è ancora quella che si è cominciata a guardare.
    fn same_root(&self) -> bool {
        self.root.is_some() && root_id(&self.folder) == self.root
    }

    /// La cartella è cambiata: si rilegge con le porte e si dice. `touched`
    /// sono i path toccati, che diventano i file salvati; `lost` dice che
    /// l'osservatore stesso ha smesso: ha riportato un errore, o ha visto
    /// togliere (o spostare) la cartella guardata.
    ///
    /// Se la cartella non è più quella guardata (tolta, o tolta e rifatta da
    /// un build) o l'osservatore ha smesso, l'osservatore è morto: lo si
    /// segna, l'evento dice `watched: false`, e il thread del custode lo
    /// rimonta appena la cartella regge. L'identità sul disco da sola non
    /// basta: una cartella rifatta sul posto può riavere lo stesso inode (ext4
    /// riusa subito quelli liberati), mentre l'osservatore di quella tolta è
    /// già morto. Un salvataggio a metà (`refused`) nella stessa cartella non
    /// lo uccide.
    fn changed(&self, touched: impl IntoIterator<Item = std::path::PathBuf>, lost: bool) {
        let mut link = theme_link(self.config_dir.as_deref(), &self.folder);
        link.changed = saved_files(&self.folder, touched);
        let lost = lost || !self.same_root();
        if lost {
            self.alive.store(false, Ordering::Release);
            self.shared.wake_recheck();
        }
        link.watched = self.alive.load(Ordering::Acquire);
        if !self.is_new(&link, lost) {
            return;
        }
        {
            let mut known = held(&self.known);
            if link.id.is_some() {
                known.id = link.id.clone();
                known.name = link.name.clone();
            } else {
                link.id = known.id.clone();
                link.name = known.name.clone();
            }
        }
        let sink = held(&self.sink).clone();
        if let Some(sink) = sink {
            sink(&link);
        }
    }

    /// Questo evento dice qualcosa di nuovo? Sì se l'osservatore ha smesso, se
    /// non porta file salvati (un file tolto, una cartella cambiata), o se
    /// lo stato, i file salvati o il loro contenuto non sono quelli
    /// dell'ultimo evento con file salvati. Due salvataggi con lo stesso
    /// contenuto non hanno niente da far rileggere alla shell.
    fn is_new(&self, link: &ThemeLink, lost: bool) -> bool {
        let mut last = held(&self.last);
        if lost || link.changed.is_empty() {
            *last = None;
            return true;
        }
        let print = fingerprint(&self.folder, link);
        if *last == Some(print) {
            return false;
        }
        *last = Some(print);
        true
    }
}

/// L'impronta di un evento con file salvati: stato, id, nome, file e il loro
/// contenuto (un file che non si legge conta come assente).
#[cfg_attr(not(feature = "notify-watcher"), allow(dead_code))]
fn fingerprint(folder: &Utf8Path, link: &ThemeLink) -> u64 {
    use std::hash::{DefaultHasher, Hash, Hasher};
    let mut hasher = DefaultHasher::new();
    format!(
        "{:?}|{:?}|{:?}|{}",
        link.state, link.id, link.name, link.watched
    )
    .hash(&mut hasher);
    for file in &link.changed {
        file.hash(&mut hasher);
        std::fs::read(folder.join(file)).ok().hash(&mut hasher);
    }
    hasher.finish()
}

/// I file salvati, relativi alla cartella e scritti con `/`: solo quelli che
/// adesso sono file veri dentro di lei (il temporaneo di un editor che salva
/// con un rename non c'è già più), senza doppioni, al più
/// [`MAX_LINK_CHANGED`](crate::theme::MAX_LINK_CHANGED), in ordine.
#[cfg_attr(not(feature = "notify-watcher"), allow(dead_code))]
fn saved_files(
    folder: &Utf8Path,
    touched: impl IntoIterator<Item = std::path::PathBuf>,
) -> Vec<String> {
    let mut files = std::collections::BTreeSet::new();
    for path in touched {
        let Ok(path) = Utf8PathBuf::from_path_buf(path) else {
            continue;
        };
        let Ok(relative) = path.strip_prefix(folder) else {
            continue;
        };
        if relative.as_str().is_empty() || !stays_inside(folder, relative) {
            continue;
        }
        let regular = std::fs::symlink_metadata(&path).is_ok_and(|metadata| metadata.is_file());
        if regular {
            files.insert(
                relative
                    .components()
                    .map(|part| part.as_str())
                    .collect::<Vec<_>>()
                    .join("/"),
            );
        }
    }
    files
        .into_iter()
        .take(crate::theme::MAX_LINK_CHANGED)
        .collect()
}

/// `relative` resta dentro `folder`: solo nomi veri (niente `..`), e nessuna
/// cartella di mezzo è un link simbolico, che porterebbe il file fuori.
#[cfg_attr(not(feature = "notify-watcher"), allow(dead_code))]
fn stays_inside(folder: &Utf8Path, relative: &Utf8Path) -> bool {
    let mut parts = relative.components().peekable();
    let mut at = folder.to_owned();
    while let Some(part) = parts.next() {
        let camino::Utf8Component::Normal(name) = part else {
            return false;
        };
        at.push(name);
        if parts.peek().is_some() {
            let directory =
                std::fs::symlink_metadata(&at).is_ok_and(|metadata| metadata.file_type().is_dir());
            if !directory {
                return false;
            }
        }
    }
    true
}

#[cfg(feature = "notify-watcher")]
use notify_folder::FolderWatch;

#[cfg(feature = "notify-watcher")]
mod notify_folder {
    use std::path::Path;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Arc;

    use camino::Utf8Path;
    use notify::event::{EventKind, ModifyKind, RenameMode};
    use notify::{RecommendedWatcher, RecursiveMode};
    use notify_debouncer_full::{
        new_debouncer_opt, DebounceEventResult, Debouncer, RecommendedCache,
    };

    use super::{Delivery, THEME_WATCH_DEBOUNCE};

    /// Il debouncer vivo sulla cartella collegata. Cade = ha finito: `stop`
    /// aspetta il thread che consegna, e la bandiera ferma una consegna che
    /// arriva dopo che lo smontaggio è cominciato.
    pub(super) struct FolderWatch {
        debouncer: Option<Debouncer<RecommendedWatcher, RecommendedCache>>,
        live: Arc<AtomicBool>,
    }

    impl FolderWatch {
        pub(super) fn start(folder: &Utf8Path, deliver: Delivery) -> Result<Self, String> {
            let live = Arc::new(AtomicBool::new(true));
            let open = live.clone();
            let root = folder.as_std_path().to_path_buf();
            // I link simbolici dentro la cartella non si seguono: le porte li
            // rifiutano, e un osservatore che li seguisse guarderebbe fuori.
            let config = notify::Config::default().with_follow_symlinks(false);
            let mut debouncer = new_debouncer_opt::<_, RecommendedWatcher, RecommendedCache>(
                THEME_WATCH_DEBOUNCE,
                None,
                move |result: DebounceEventResult| {
                    if !open.load(Ordering::Acquire) {
                        return;
                    }
                    match result {
                        Ok(events) => {
                            let gone = events.iter().any(|event| leaves_root(event, &root));
                            let touched =
                                touched_paths(events.into_iter().map(|event| event.event));
                            if gone || !touched.is_empty() {
                                deliver.changed(touched, gone);
                            }
                        }
                        // L'osservatore non vede più la cartella (sparita, o il
                        // sistema ha smesso): si rilegge e si dice com'è.
                        Err(errors) => {
                            tracing::warn!(
                                target: "fub.host",
                                "the linked theme folder watch reported: {errors:?}"
                            );
                            deliver.changed(Vec::new(), true);
                        }
                    }
                },
                RecommendedCache::new(),
                config,
            )
            .map_err(|error| error.to_string())?;
            debouncer
                .watch(folder.as_std_path(), RecursiveMode::Recursive)
                .map_err(|error| error.to_string())?;
            Ok(Self {
                debouncer: Some(debouncer),
                live,
            })
        }
    }

    /// L'evento dice che la cartella guardata **stessa** è stata tolta o
    /// spostata via: l'osservatore di quella cartella non vede più niente
    /// (su Linux inotify ne toglie l'osservazione), anche se al suo posto c'è
    /// già una cartella nuova con lo stesso nome. Un file tolto dentro la
    /// cartella non conta.
    pub(super) fn leaves_root(event: &notify::Event, root: &Path) -> bool {
        let leaves = matches!(
            event.kind,
            EventKind::Remove(_)
                | EventKind::Modify(ModifyKind::Name(RenameMode::From | RenameMode::Any))
        );
        leaves && event.paths.first().is_some_and(|path| path == root)
    }

    /// I path che contano come toccati. Chi ha solo guardato non ha cambiato
    /// niente; un file creato o scritto che adesso non c'è più è nato e morto
    /// fra due giri, il temporaneo di un editor che salva con un rename: su
    /// Windows la sua creazione può arrivare in un gruppo di notifiche e il
    /// rename nel successivo, e quel primo gruppo, da solo, sarebbe un cambio
    /// senza file. Un file tolto, o spostato via, conta anche se non c'è più.
    pub(super) fn touched_paths(
        events: impl IntoIterator<Item = notify::Event>,
    ) -> Vec<std::path::PathBuf> {
        let mut touched = Vec::new();
        for event in events {
            let short_lived = match event.kind {
                EventKind::Access(_) => continue,
                EventKind::Create(_) => true,
                EventKind::Modify(ModifyKind::Name(_)) => false,
                EventKind::Modify(_) => true,
                _ => false,
            };
            touched.extend(
                event
                    .paths
                    .into_iter()
                    .filter(|path| !short_lived || std::fs::symlink_metadata(path).is_ok()),
            );
        }
        touched
    }

    impl Drop for FolderWatch {
        fn drop(&mut self) {
            self.live.store(false, Ordering::Release);
            if let Some(debouncer) = self.debouncer.take() {
                debouncer.stop();
            }
        }
    }
}

/// Senza `notify` (gli host headless, mobile e PWA) la cartella non si guarda:
/// il tema collegato si legge, ma non si rimonta da solo.
#[cfg(not(feature = "notify-watcher"))]
struct FolderWatch;

#[cfg(not(feature = "notify-watcher"))]
impl FolderWatch {
    fn start(_folder: &Utf8Path, _deliver: Delivery) -> Result<Self, String> {
        Err("this host has no folder watcher".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temporary() -> (tempfile::TempDir, Utf8PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let path = Utf8PathBuf::from_path_buf(dir.path().canonicalize().unwrap()).unwrap();
        (dir, path)
    }

    /// Un tema che passa le porte: manifest, un foglio per luce, la pelle.
    fn write_theme(root: &Utf8Path, id: &str) {
        std::fs::create_dir_all(root).unwrap();
        let manifest = format!(
            r#"{{"id": "{id}", "name": "Prova", "version": "1.0.0", "engine": "theme-2", "lights": ["light", "dark"], "asset_namespace": "theme://{id}/", "motion": ["opacity", "transform"]}}"#
        );
        std::fs::write(root.join("manifest.json"), manifest).unwrap();
        std::fs::write(root.join("sheet-light.css"), "body { color: #333; }\n").unwrap();
        std::fs::write(root.join("sheet-dark.css"), "body { color: #ddd; }\n").unwrap();
        std::fs::write(root.join("skin.css"), ".surface { color: inherit; }\n").unwrap();
    }

    fn never_started(folder: &Utf8Path, _deliver: Delivery) -> Result<FolderWatch, String> {
        panic!("no watch may start on {folder}");
    }

    fn refused(_folder: &Utf8Path, _deliver: Delivery) -> Result<FolderWatch, String> {
        Err("no more watches on this system".into())
    }

    /// Una cartella che non è pronta non si guarda mai: né la radice del disco
    /// (un valore arrivato da fuori), né una cartella vuota, né una sparita.
    #[test]
    fn only_a_ready_folder_is_watched() {
        let keeper = Arc::new(ThemeKeeper::starting_with(never_started));
        let (_dir, empty) = temporary();
        for folder in [Utf8Path::new("/"), empty.as_path(), &empty.join("sparita")] {
            keeper.watch_now(None, Some(folder), true);
            assert_eq!(keeper.watched(), None);
            assert!(!keeper.is_watching(folder));
        }
        keeper.close();
    }

    /// Un osservatore che non parte lascia il collegamento non guardato, e lo
    /// si sa: `watched` resta falso.
    #[test]
    fn a_watch_that_does_not_start_is_not_watching() {
        let keeper = Arc::new(ThemeKeeper::starting_with(refused));
        let (_dir, root) = temporary();
        let folder = root.join("carta");
        write_theme(&folder, "acme.carta");
        keeper.watch_now(None, Some(&folder), false);
        assert!(!keeper.is_watching(&folder));
        assert_eq!(keeper.watched(), None);
        keeper.close();
    }

    /// Mille richieste di fila: un thread solo, e vince l'ultima. Quelle che
    /// aspettavano sono prese dalla nuova, non eseguite tutte.
    #[test]
    fn a_thousand_requests_use_one_thread_and_the_last_wins() {
        let keeper = Arc::new(ThemeKeeper::starting_with(never_started));
        let (_dir, root) = temporary();
        let resolved = Arc::new(AtomicUsize::new(0));
        for index in 0..1000 {
            let folder = root.join(format!("{index}"));
            let resolved = resolved.clone();
            keeper.request(move || {
                resolved.fetch_add(1, Ordering::AcqRel);
                (None, Some(folder))
            });
        }
        keeper.settle();
        assert_eq!(keeper.workers_started.load(Ordering::Acquire), 1);
        assert_eq!(keeper.linked(), Some(root.join("999")));
        assert!(resolved.load(Ordering::Acquire) <= 1000);
        keeper.close();
    }

    /// Fra due richieste vince l'ultima, anche se la prima finisce dopo.
    #[cfg(feature = "notify-watcher")]
    #[test]
    fn the_last_request_wins() {
        let keeper = Arc::new(ThemeKeeper::default());
        let (_dir, root) = temporary();
        let first = root.join("carta");
        let second = root.join("lino");
        write_theme(&first, "acme.carta");
        write_theme(&second, "acme.lino");
        let (release, wait) = std::sync::mpsc::channel::<()>();
        let (began, started) = std::sync::mpsc::channel::<()>();
        let slow = first.clone();
        keeper.request(move || {
            let _ = began.send(());
            let _ = wait.recv_timeout(Duration::from_secs(10));
            (None, Some(slow))
        });
        // La prima è in volo (con una scadenza: se il custode non parte, il
        // test fallisce invece di fermarsi).
        started
            .recv_timeout(Duration::from_secs(10))
            .expect("the first request starts");
        let fast = second.clone();
        keeper.request(move || (None, Some(fast)));
        // La prima finisce dopo che è arrivata la seconda: è vecchia, e non
        // monta niente; poi la seconda decide.
        release.send(()).unwrap();
        keeper.settle();
        assert_eq!(keeper.watched().as_deref(), Some(second.as_path()));
        keeper.close();
        assert_eq!(keeper.watched(), None);
        // Chiuso, niente rimonta più.
        keeper.request(move || (None, Some(first)));
        keeper.settle();
        assert_eq!(keeper.watched(), None);
    }

    /// Un osservatore vivo che non dice niente della cartella collegata: ne
    /// guarda un'altra.
    #[cfg(feature = "notify-watcher")]
    fn silent(folder: &Utf8Path, deliver: Delivery) -> Result<FolderWatch, String> {
        FolderWatch::start(&folder.with_file_name("altra"), deliver)
    }

    /// La cartella tolta mentre l'osservatore tace (su macOS capita quando la
    /// si è appena creata): il custode, guardandola, lo dice e la riprova.
    #[cfg(feature = "notify-watcher")]
    #[test]
    fn a_folder_removed_in_silence_is_found_by_looking() {
        let keeper = Arc::new(ThemeKeeper::starting_with(silent));
        let (_dir, root) = temporary();
        let folder = root.join("carta");
        write_theme(&folder, "acme.carta");
        std::fs::create_dir(root.join("altra")).unwrap();
        let (sent, got) = std::sync::mpsc::channel();
        let sent = Mutex::new(sent);
        *held(&keeper.sink) = Some(Arc::new(move |link: &ThemeLink| {
            let _ = held(&sent).send(link.clone());
        }));
        keeper.watch_now(None, Some(&folder), true);
        assert!(keeper.is_watching(&folder));
        keeper.look();
        assert!(keeper.is_watching(&folder), "la cartella è ancora quella");
        assert!(got.try_recv().is_err());

        std::fs::remove_dir_all(&folder).unwrap();
        keeper.look();
        let link = got.recv_timeout(Duration::from_secs(10)).unwrap();
        assert_eq!(link.state, ThemeLinkState::Missing);
        assert!(!link.watched);

        write_theme(&folder, "acme.carta");
        let link = got.recv_timeout(Duration::from_secs(10)).unwrap();
        assert_eq!(link.state, ThemeLinkState::Ready);
        assert!(link.watched);
        keeper.close();
    }

    /// La cartella guardata tolta, o spostata via, ferma il suo osservatore;
    /// un file tolto dentro, o un'altra cartella tolta, no.
    #[cfg(feature = "notify-watcher")]
    #[test]
    fn only_the_root_leaving_stops_the_watch() {
        use notify::event::{CreateKind, ModifyKind, RemoveKind, RenameMode};
        use notify::{Event, EventKind};
        let root = std::path::Path::new("/temi/dist");
        let event = |kind, path: &str| Event::new(kind).add_path(path.into());
        let removed = EventKind::Remove(RemoveKind::Folder);
        let moved = EventKind::Modify(ModifyKind::Name(RenameMode::From));
        assert!(notify_folder::leaves_root(
            &event(removed, "/temi/dist"),
            root
        ));
        assert!(notify_folder::leaves_root(
            &event(moved, "/temi/dist"),
            root
        ));
        assert!(!notify_folder::leaves_root(
            &event(EventKind::Remove(RemoveKind::File), "/temi/dist/skin.css"),
            root
        ));
        assert!(!notify_folder::leaves_root(
            &event(removed, "/temi/altro"),
            root
        ));
        assert!(!notify_folder::leaves_root(
            &event(EventKind::Create(CreateKind::Folder), "/temi/dist"),
            root
        ));
    }

    /// Il temporaneo di un salvataggio con rename, già sparito, non è un
    /// cambio: su Windows la sua creazione arriva a volte da sola, prima del
    /// rename. Un file tolto o spostato via conta anche se non c'è più, e chi
    /// ha solo letto non conta mai.
    #[cfg(feature = "notify-watcher")]
    #[test]
    fn a_temporary_that_is_already_gone_is_not_a_change() {
        use notify::event::{
            AccessKind, CreateKind, DataChange, ModifyKind, RemoveKind, RenameMode,
        };
        use notify::{Event, EventKind};
        let (_dir, root) = temporary();
        let skin = root.join("skin.css").into_std_path_buf();
        std::fs::write(&skin, "x").unwrap();
        let gone = root.join(".skin.css.tmp").into_std_path_buf();
        let event = |kind, path: &std::path::PathBuf| Event::new(kind).add_path(path.clone());
        let written = EventKind::Modify(ModifyKind::Data(DataChange::Content));

        let only_the_temporary = [
            event(EventKind::Create(CreateKind::File), &gone),
            event(written, &gone),
        ];
        assert!(notify_folder::touched_paths(only_the_temporary).is_empty());

        let saved = [
            event(EventKind::Create(CreateKind::File), &gone),
            event(EventKind::Modify(ModifyKind::Name(RenameMode::From)), &gone),
            event(EventKind::Modify(ModifyKind::Name(RenameMode::To)), &skin),
        ];
        assert_eq!(
            notify_folder::touched_paths(saved),
            [gone.clone(), skin.clone()]
        );

        let removed = [event(EventKind::Remove(RemoveKind::File), &gone)];
        assert_eq!(notify_folder::touched_paths(removed), [gone]);

        let read = [event(EventKind::Access(AccessKind::Read), &skin)];
        assert!(notify_folder::touched_paths(read).is_empty());

        let edited = [event(written, &skin)];
        assert_eq!(notify_folder::touched_paths(edited), [skin]);
    }

    /// Una cartella rifatta sul posto con lo stesso inode (ext4 li riusa):
    /// l'identità non cambia, ma l'osservatore che ha visto togliere la
    /// cartella è morto, e il custode deve saperlo per rimontarlo.
    #[test]
    fn a_watch_that_saw_its_folder_leave_is_lost_even_with_the_same_identity() {
        let (_dir, root) = temporary();
        let folder = root.join("dist");
        write_theme(&folder, "acme.carta");
        let shared = Arc::new(Shared::default());
        let alive = Arc::new(AtomicBool::new(true));
        let deliver = Delivery {
            config_dir: None,
            folder: folder.clone(),
            root: root_id(&folder),
            sink: Arc::default(),
            known: Arc::default(),
            alive: alive.clone(),
            shared: shared.clone(),
            last: Arc::default(),
        };
        deliver.changed(Vec::new(), false);
        assert!(alive.load(Ordering::Acquire), "same folder, same watch");
        deliver.changed(Vec::new(), true);
        assert!(!alive.load(Ordering::Acquire));
        assert!(held(&shared.slot).recheck, "the keeper is told to remount");
    }

    /// Un gruppo di notifiche che arriva oltre il debounce (un rename lento)
    /// con gli stessi file e lo stesso contenuto non fa un secondo evento; un
    /// contenuto nuovo, un file tolto o un osservatore perso sì.
    #[test]
    fn the_same_save_seen_twice_is_one_event() {
        let (_dir, root) = temporary();
        let folder = root.join("carta");
        write_theme(&folder, "acme.carta");
        let seen = Arc::new(Mutex::new(Vec::<ThemeLink>::new()));
        let sink: ThemeLinkSink = {
            let seen = seen.clone();
            Arc::new(move |link: &ThemeLink| held(&seen).push(link.clone()))
        };
        let deliver = Delivery {
            config_dir: None,
            folder: folder.clone(),
            root: root_id(&folder),
            sink: Arc::new(Mutex::new(Some(sink))),
            known: Arc::default(),
            alive: Arc::new(AtomicBool::new(true)),
            shared: Arc::new(Shared::default()),
            last: Arc::default(),
        };
        let skin = folder.join("skin.css");
        let save = |text: &str| {
            std::fs::write(&skin, text).unwrap();
            deliver.changed([skin.clone().into_std_path_buf()], false);
        };
        let count = || held(&seen).len();
        save(".a { color: red; }");
        assert_eq!(count(), 1);
        deliver.changed([skin.clone().into_std_path_buf()], false);
        assert_eq!(count(), 1, "the late notifications of the same save");
        save(".a { color: red; }");
        assert_eq!(count(), 1, "the same content saved again");
        save(".a { color: blue; }");
        assert_eq!(count(), 2, "new content");
        assert_eq!(held(&seen)[1].changed, ["skin.css"]);
        deliver.changed(Vec::new(), false);
        assert_eq!(count(), 3, "an event without saved files always goes out");
        save(".a { color: blue; }");
        assert_eq!(count(), 4, "after it, the same content is news again");
    }

    /// Un nome con `..`, o un file dietro una cartella che è un link
    /// simbolico, non è un file salvato della cartella.
    #[cfg(unix)]
    #[test]
    fn saved_files_stay_inside_the_folder() {
        let (_outside_dir, outside) = temporary();
        std::fs::write(outside.join("segreto.css"), "a").unwrap();
        let (_dir, root) = temporary();
        let folder = root.join("carta");
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::write(root.join("vicino.css"), "a").unwrap();
        std::os::unix::fs::symlink(&outside, folder.join("fuori")).unwrap();
        let touched = vec![
            folder.join("..").join("vicino.css").into_std_path_buf(),
            folder.join("fuori").join("segreto.css").into_std_path_buf(),
        ];
        assert!(saved_files(&folder, touched).is_empty());
    }

    #[test]
    fn saved_files_are_the_regular_files_inside_the_folder() {
        let dir = tempfile::tempdir().unwrap();
        let folder = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).unwrap();
        std::fs::create_dir(folder.join("fonts")).unwrap();
        std::fs::write(folder.join("skin.css"), "a").unwrap();
        std::fs::write(folder.join("fonts").join("a.woff2"), "a").unwrap();
        let touched = vec![
            folder.join("skin.css").into_std_path_buf(),
            folder.join("skin.css").into_std_path_buf(),
            // Il temporaneo di un editor, già rinominato.
            folder.join(".skin.css.swp").into_std_path_buf(),
            folder.join("fonts").into_std_path_buf(),
            folder.join("fonts").join("a.woff2").into_std_path_buf(),
            folder.clone().into_std_path_buf(),
            std::path::PathBuf::from("/altrove/skin.css"),
        ];
        assert_eq!(saved_files(&folder, touched), ["fonts/a.woff2", "skin.css"]);
    }

    #[test]
    fn at_most_the_limit_of_saved_files() {
        let dir = tempfile::tempdir().unwrap();
        let folder = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).unwrap();
        let touched: Vec<_> = (0..20)
            .map(|index| {
                let path = folder.join(format!("{index:02}.css"));
                std::fs::write(&path, "a").unwrap();
                path.into_std_path_buf()
            })
            .collect();
        assert_eq!(
            saved_files(&folder, touched).len(),
            crate::theme::MAX_LINK_CHANGED
        );
    }
}
