//! **Una fila lunga di file creati fuori da Fub si racconta come un job**: un
//! `Host` vero su un vault in una cartella temporanea, il lotto consegnato a
//! mano come farebbe il debouncer, e un sink che registra ciò che esce.
//!
//! Il silenzio che chiude il job lo decide la prova (`set_quiet`): un'ora
//! quando il job deve restare aperto, zero quando si deve chiudere. Con quello
//! vero ogni prova era una gara fra il disco del runner e un secondo e mezzo.

use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use camino::Utf8PathBuf;
use fub_abi::model::{DocId, DocumentModel};
use fub_abi::traits::{HostApi, IndexLoss, IndexProvider, IndexQuery, IndexResult, QueryRoute};
use fub_abi::{Event, Notice, PluginError};

use super::{SyncProgress, Window, QUIET, VISIBLE_FROM};
use crate::watcher::{ExternalChange, ExternalSync};
use crate::{Delivery, EventSink, Host, NoWatcher};

#[derive(Default, Clone)]
struct Seen(Arc<Mutex<Vec<Notice>>>);

impl EventSink for Seen {
    fn emit(&self, notice: &Notice, _vault: Option<&str>) -> Delivery {
        self.0.lock().unwrap().push(notice.clone());
        Delivery::Done
    }
}

impl Seen {
    fn events(&self) -> Vec<Event> {
        self.0
            .lock()
            .unwrap()
            .iter()
            .map(|n| n.event.clone())
            .collect()
    }

    fn clear(&self) {
        self.0.lock().unwrap().clear();
    }

    /// Aspetta che esca un evento che `matches` accetta: il ponte consegna
    /// su un altro thread.
    fn wait_for(&self, what: &str, matches: impl Fn(&Event) -> bool) {
        self.wait_for_nth(1, what, matches);
    }

    /// Come `wait_for`, per l'`nth` evento di quelli.
    fn wait_for_nth(&self, nth: usize, what: &str, matches: impl Fn(&Event) -> bool) {
        let until = Instant::now() + Duration::from_secs(10);
        while Instant::now() < until {
            if self.events().iter().filter(|e| matches(e)).count() >= nth {
                return;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        panic!("{what} non è uscito: {:?}", self.events());
    }
}

struct Bench {
    _dir: tempfile::TempDir,
    root: Utf8PathBuf,
    host: Host,
    seen: Seen,
}

/// Un vault aperto e già indicizzato, con il racconto dell'apertura alle spalle.
fn bench() -> Bench {
    let dir = tempfile::tempdir().expect("tempdir");
    // La radice canonica, come quella che il vault aperto tiene: su Windows la
    // cartella temporanea ha un nome corto (`RUNNER~1`) e i cambiamenti con
    // l'altro nome cadrebbero fuori dal vault.
    let root =
        Utf8PathBuf::from_path_buf(dir.path().canonicalize().expect("canonical")).expect("utf8");
    std::fs::write(root.join("Prima.md"), "# Prima\n").expect("seed");
    let seen = Seen::default();
    let host = Host::new()
        .with_watcher(Box::new(NoWatcher))
        .with_sink(Arc::new(seen.clone()));
    host.open(&root).expect("the vault opens");
    host.wait_indexed(None).expect("waits");
    seen.wait_for("the opening's job_done", |e| {
        matches!(e, Event::JobDone { .. })
    });
    seen.clear();
    Bench {
        _dir: dir,
        root,
        host,
        seen,
    }
}

/// `count` note scritte da fuori, e i cambiamenti che il debouncer ne darebbe.
fn written(root: &Utf8PathBuf, from: usize, count: usize) -> Vec<ExternalChange> {
    (from..from + count)
        .map(|n| {
            let path = root.join(format!("Fuori{n:05}.md"));
            std::fs::write(&path, format!("# Fuori {n}\n")).expect("external write");
            ExternalChange::Touched(path)
        })
        .collect()
}

/// Un silenzio che nessuna prova raggiunge.
const NEVER: Duration = Duration::from_secs(3600);

type Shared = Arc<(Mutex<Window>, std::sync::Condvar)>;

/// Da adesso basta `quiet` di silenzio, anche a un job già aperto.
fn set_quiet(shared: &Shared, quiet: Duration) {
    shared.0.lock().unwrap().quiet = quiet;
    shared.1.notify_all();
}

/// Se un job è aperto, e se un lotto gira.
fn state(shared: &Shared) -> (bool, bool) {
    let window = shared.0.lock().unwrap();
    (window.job.is_some(), window.idle_since.is_none())
}

fn started(events: &[Event]) -> Vec<String> {
    events
        .iter()
        .filter_map(|e| match e {
            Event::JobStarted { job, .. } => Some(job.clone()),
            _ => None,
        })
        .collect()
}

fn progress(events: &[Event]) -> Vec<(u64, Option<u64>)> {
    events
        .iter()
        .filter_map(|e| match e {
            Event::JobProgress { progress, .. } => Some((progress.done, progress.total)),
            _ => None,
        })
        .collect()
}

#[test]
fn a_long_queue_is_one_job_whose_total_grows_with_the_batches() {
    let b = bench();
    let ws = b.host.debug_workspace(None).expect("workspace");
    let mut sync = ExternalSync::new(ws);
    set_quiet(&sync.progress.shared, NEVER);
    sync.batch(&written(&b.root, 0, 250));
    sync.batch(&written(&b.root, 250, 50));
    drop(sync);
    b.seen
        .wait_for("job_done", |e| matches!(e, Event::JobDone { .. }));

    let events = b.seen.events();
    assert_eq!(
        started(&events),
        vec![fub_kernel::INDEX_JOB.to_string()],
        "two batches of the same queue are one indexing job"
    );
    let steps = progress(&events);
    assert!(
        steps.windows(2).all(|w| w[0].0 <= w[1].0),
        "done only grows: {steps:?}"
    );
    assert_eq!(
        steps.last(),
        Some(&(300, Some(300))),
        "the bar ends full: {steps:?}"
    );
    assert!(
        steps.len() >= 3,
        "a batch of 250 says where it is every {} files: {steps:?}",
        super::SLICE
    );
    // Le note arrivano mentre la fila scorre: la prima fetta si vede prima
    // che il job finisca.
    let first_change = events
        .iter()
        .position(|e| matches!(e, Event::DocumentChanged { .. }))
        .expect("the notes reach the sink");
    let done = events
        .iter()
        .position(|e| matches!(e, Event::JobDone { .. }))
        .expect("job_done");
    assert!(first_change < done, "the notes come out slice by slice");
}

/// Chi lascia andare la sorveglianza trova il job già chiuso: il suo thread non
/// resta in giro su un vault che si sta chiudendo.
#[test]
fn letting_go_of_the_watcher_waits_for_its_job() {
    let b = bench();
    let ws = b.host.debug_workspace(None).expect("workspace");
    let mut sync = ExternalSync::new(ws.clone());
    let shared = Arc::clone(&sync.progress.shared);
    set_quiet(&shared, NEVER);
    sync.batch(&written(&b.root, 0, VISIBLE_FROM));
    // Il workspace occupato tiene fermo il thread che chiude il job.
    let busy = ws.write().expect("write");
    let (gone_tx, gone_rx) = std::sync::mpsc::channel();
    let closing = std::thread::spawn(move || {
        drop(sync);
        gone_tx.send(()).expect("the test listens");
    });
    let (window, _) = shared
        .1
        .wait_timeout_while(shared.0.lock().unwrap(), Duration::from_secs(10), |w| {
            !w.ended
        })
        .unwrap();
    assert!(window.ended);
    drop(window);
    assert!(
        gone_rx.recv_timeout(Duration::from_millis(300)).is_err(),
        "the watcher is gone while its job is still open"
    );
    drop(busy);
    gone_rx
        .recv_timeout(Duration::from_secs(10))
        .expect("the watcher goes once the job is closed");
    closing.join().expect("no panic");
}

/// Il job di prima aspetta ancora il workspace quando ne nasce un altro: chi
/// smette aspetta tutti e due i thread.
#[test]
fn letting_go_of_the_watcher_waits_for_every_job() {
    let b = bench();
    let ws = b.host.debug_workspace(None).expect("workspace");
    let mut sync = ExternalSync::new(ws.clone());
    let shared = Arc::clone(&sync.progress.shared);
    set_quiet(&shared, NEVER);
    sync.batch(&written(&b.root, 0, VISIBLE_FROM));
    // Il thread del job resta fermo sul workspace, col suo job già tolto.
    let busy = ws.write().expect("write");
    set_quiet(&shared, Duration::ZERO);
    let until = Instant::now() + Duration::from_secs(10);
    while state(&shared).0 && Instant::now() < until {
        std::thread::sleep(Duration::from_millis(5));
    }
    assert!(!state(&shared).0, "the first job left the window");
    // Un altro thread prende il suo posto, come fa il lotto dopo.
    let next = std::thread::spawn(|| {});
    while !next.is_finished() {
        std::thread::yield_now();
    }
    sync.progress.keep(next);
    let (gone_tx, gone_rx) = std::sync::mpsc::channel();
    let closing = std::thread::spawn(move || {
        drop(sync);
        gone_tx.send(()).expect("the test listens");
    });
    assert!(
        gone_rx.recv_timeout(Duration::from_millis(300)).is_err(),
        "the watcher is gone while an earlier job is still closing"
    );
    drop(busy);
    gone_rx
        .recv_timeout(Duration::from_secs(10))
        .expect("the watcher goes once every job is closed");
    closing.join().expect("no panic");
}

#[test]
fn a_small_batch_opens_no_job() {
    let b = bench();
    let ws = b.host.debug_workspace(None).expect("workspace");
    let mut sync = ExternalSync::new(ws);
    sync.batch(&written(&b.root, 0, VISIBLE_FROM - 1));
    drop(sync);
    b.seen
        .wait_for("the notes", |e| matches!(e, Event::DocumentChanged { .. }));
    let events = b.seen.events();
    assert!(
        started(&events).is_empty(),
        "no job for a short batch: {events:?}"
    );
    assert!(progress(&events).is_empty());
}

/// Un indice che a ogni flush annota se un lotto gira ancora.
struct FlushIndex {
    shared: Shared,
    running: Arc<Mutex<Vec<bool>>>,
}

impl IndexProvider for FlushIndex {
    fn routes(&self) -> Vec<QueryRoute> {
        Vec::new()
    }
    fn activate(&mut self, _: &mut dyn HostApi) -> Result<(), PluginError> {
        Ok(())
    }
    fn on_documents_indexed(&mut self, _: &[DocumentModel]) -> Vec<IndexLoss> {
        Vec::new()
    }
    fn on_documents_removed(&mut self, _: &[DocId]) -> Vec<IndexLoss> {
        Vec::new()
    }
    fn reconcile(&mut self, _: &[DocId]) -> Vec<IndexLoss> {
        Vec::new()
    }
    fn close(&mut self, _: &mut dyn HostApi) -> Result<(), PluginError> {
        Ok(())
    }
    fn query(&self, _: IndexQuery) -> Result<IndexResult, PluginError> {
        Err(PluginError::Internal("nessuna domanda".into()))
    }
    fn flush(&mut self, _: &mut dyn HostApi) -> Result<(), PluginError> {
        self.running.lock().unwrap().push(state(&self.shared).1);
        Ok(())
    }
}

/// Un lotto non è silenzio dal primo all'ultimo passo, per lento che sia: né
/// mentre si prepara, prima di sapere quanti cambiamenti porta, né mentre
/// scrive gli indici. Prima il job si chiudeva lì in mezzo: la barra ripartiva
/// a metà fila, o spariva se il lotto dopo era piccolo.
#[test]
fn a_slow_batch_is_not_quiet() {
    let b = bench();
    let ws = b.host.debug_workspace(None).expect("workspace");
    let mut sync = ExternalSync::new(ws.clone());
    let shared = Arc::clone(&sync.progress.shared);
    let running = Arc::new(Mutex::new(Vec::new()));
    {
        let mut ws = ws.write().expect("write");
        ws.register_core_feature("fub.prova-flush", "fub.prova-flush")
            .expect("feature");
        ws.register_index_provider(
            "fub.prova-flush",
            Box::new(FlushIndex {
                shared: Arc::clone(&shared),
                running: Arc::clone(&running),
            }),
        )
        .expect("index");
    }
    set_quiet(&shared, NEVER);
    sync.batch(&written(&b.root, 0, 250));
    assert_eq!(state(&shared), (true, false), "the queue may go on");

    // Il secondo lotto si ferma nella preparazione: il workspace è occupato.
    let second = written(&b.root, 250, 50);
    let busy = ws.write().expect("write");
    let batch = std::thread::spawn(move || {
        sync.batch(&second);
        sync
    });
    let (window, _) = shared
        .1
        .wait_timeout_while(shared.0.lock().unwrap(), Duration::from_secs(10), |w| {
            w.idle_since.is_some()
        })
        .unwrap();
    assert!(
        window.idle_since.is_none(),
        "a batch still preparing is already running"
    );
    drop(window);
    // Da qui qualunque silenzio chiuderebbe il job.
    set_quiet(&shared, Duration::ZERO);
    drop(busy);
    let sync = batch.join().expect("the batch ends");
    b.seen
        .wait_for("job_done", |e| matches!(e, Event::JobDone { .. }));
    drop(sync);

    let events = b.seen.events();
    assert_eq!(started(&events).len(), 1, "one queue, one job");
    assert_eq!(progress(&events).last(), Some(&(300, Some(300))));
    let running = running.lock().unwrap();
    assert!(
        running.len() >= 2 && running.iter().all(|r| *r),
        "the indexes are written while the batch runs: {running:?}"
    );
}

#[test]
fn quiet_closes_the_job_without_closing_the_vault() {
    let b = bench();
    let ws = b.host.debug_workspace(None).expect("workspace");
    let fresh = SyncProgress::new(ws.clone());
    assert_eq!(fresh.shared.0.lock().unwrap().quiet, QUIET);
    let mut sync = ExternalSync::new(ws);
    let shared = Arc::clone(&sync.progress.shared);
    let done = |e: &Event| matches!(e, Event::JobDone { .. });
    set_quiet(&shared, NEVER);
    sync.batch(&written(&b.root, 0, VISIBLE_FROM));
    assert_eq!(
        state(&shared),
        (true, false),
        "the job waits for the quiet, in case another batch of the queue comes"
    );
    set_quiet(&shared, Duration::ZERO);
    b.seen.wait_for("job_done", done);
    // Un lotto dopo il silenzio è una fila nuova: un job nuovo, che il suo
    // silenzio chiude da sé, con la sorveglianza ancora viva.
    set_quiet(&shared, Duration::from_millis(50));
    sync.batch(&written(&b.root, VISIBLE_FROM, VISIBLE_FROM));
    b.seen.wait_for_nth(2, "the second job_done", done);
    assert_eq!(started(&b.seen.events()).len(), 2);
    drop(sync);
}
