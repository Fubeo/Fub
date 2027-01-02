//! `ARCH-001`: i confini staccati di comandi e servizi, provati da `Custody`.
//!
//! Questi banchi completano quelli storici di `concurrency.rs` in quattro
//! direzioni: chiedono **entrambi** i prestiti (`try_read` e `try_write`),
//! attraversano sia `Host` sia `JobHost`, e provano il ripristino dopo un
//! errore normale e dopo un panico convertito dal boundary del kernel.
//!
//! # Staleness
//!
//! Un comando preparato non porta fuori dal lock uno snapshot da applicare in
//! seguito: il suo `CommandOutcome` viene finalizzato soltanto dopo il ritorno.
//! Il writer turn resta posseduto fra prepare e finalize, quindi retire e
//! replace del provider — che richiedono lo stesso turno esclusivo — non
//! possono attraversare `CommandProvider::invoke`. Le mutazioni compiute da
//! una capacità lecita durante la callback sono invece parte della stessa
//! operazione e sono compatibili per costruzione.
//!
//! Un servizio è ancora più stretto: il valore JSON restituito non viene mai
//! applicato al workspace. Il finalize ripristina soltanto pila, flag e coda
//! degli eventi; anche qui il writer turn serializza retire/replace del
//! provider. Non esiste quindi un payload di servizio obsoleto da committare o
//! un riferimento estratto da reinserire. La seconda chiamata dopo errore e
//! panico prova che pila e flag sono stati effettivamente ripristinati.

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::{Duration, Instant};

use camino::Utf8PathBuf;
use fub_abi::command::{CommandOutcome, CommandScope, CommandSpec, InvokeMode};
use fub_abi::model::DocId;
use fub_abi::net::{HttpRequest, HttpResponse};
use fub_abi::options::permission;
use fub_abi::traits::{
    CommandProvider, HostApi, HostCommands, HostNetwork, HostServices, PluginManifest,
    ServiceProvider,
};
use fub_abi::PluginError;
use fub_host::{Custody, Host, JobHost, NoWatcher};
use fub_kernel::{Trust, Workspace};

const COMMAND_OWNER: &str = "fub.audit-command-boundary";
const COMMAND: &str = "fub.audit-command-boundary.invoke";
const SERVICE_OWNER: &str = "fub.audit-service-boundary";
const SERVICE: &str = "fub.audit-service-boundary";
const CALLER: &str = "fub.audit-boundary-caller";
const TIMEOUT: Duration = Duration::from_secs(10);

struct Vault {
    _dir: tempfile::TempDir,
    root: Utf8PathBuf,
}

fn vault() -> Vault {
    let dir = tempfile::tempdir().expect("tempdir");
    let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("utf8 vault path");
    std::fs::write(root.join("Note 0.md"), "# Note 0\n").expect("seed note");
    Vault { _dir: dir, root }
}

fn open(vault: &Vault) -> (Host, Custody<Workspace>) {
    let host = Host::new().with_watcher(Box::new(NoWatcher));
    host.open(&vault.root).expect("the vault opens");
    host.wait_indexed(None).expect("opening indexing finishes");
    let workspace = host.debug_workspace(None).expect("debug custody");
    (host, workspace)
}

#[derive(Clone, Copy, Debug)]
struct LockObservation {
    read: bool,
    write: bool,
}

/// Stato condiviso col provider soltanto per il banco. L'`Option` viene
/// svuotata a chiamata conclusa: il provider vive dentro il workspace e non
/// deve lasciare un ciclo `Workspace -> provider -> Custody -> Workspace`.
struct BlockingBoundary {
    workspace: Mutex<Option<Custody<Workspace>>>,
    entered: mpsc::SyncSender<LockObservation>,
    release: Mutex<mpsc::Receiver<()>>,
}

impl BlockingBoundary {
    fn exercise(&self, host: &mut dyn HostApi) -> Result<(), PluginError> {
        // Il segnale viene mandato *dopo* una vera re-entry. Riceverlo prova
        // quindi progresso osservabile, non la sola entrata nella callback.
        let source = host.read_document(&DocId::new("Note 0.md"))?;
        if !source.contains("Note 0") {
            return Err(PluginError::Internal(
                "boundary re-entry returned the wrong document".into(),
            ));
        }

        let workspace = self
            .workspace
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .as_ref()
            .expect("the probe custody is installed")
            .clone();

        // `try_write` comprende il writer turn. La callback gira sul thread
        // che possiede quel turn, dove esso è intenzionalmente rientrante:
        // l'esito misura quindi il vero RwLock e non la serializzazione fra
        // writer. Con una read-guard residua fallisce `write`; con una
        // write-guard residua falliscono entrambi.
        let read_progressed = super::read_comes_free(&workspace);
        let write_progressed = super::write_comes_free(&workspace);

        self.entered
            .send(LockObservation {
                read: read_progressed,
                write: write_progressed,
            })
            .map_err(|_| PluginError::Internal("boundary receiver disappeared".into()))?;
        self.release
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .recv_timeout(TIMEOUT)
            .map_err(|_| PluginError::Internal("boundary probe was not released".into()))?;
        Ok(())
    }

    fn detach_workspace(&self) {
        self.workspace
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .take();
    }
}

struct BlockingCommand(Arc<BlockingBoundary>);

impl CommandProvider for BlockingCommand {
    fn commands(&self) -> Vec<CommandSpec> {
        vec![CommandSpec::new(COMMAND, "Detached command probe")
            .with_scope(CommandScope::read_only())]
    }

    fn invoke(
        &self,
        _: &str,
        _: serde_json::Value,
        _: InvokeMode,
        host: &mut dyn HostApi,
    ) -> Result<CommandOutcome, PluginError> {
        self.0.exercise(host)?;
        Ok(CommandOutcome::done())
    }
}

struct BlockingService(Arc<BlockingBoundary>);

impl ServiceProvider for BlockingService {
    fn call(
        &self,
        _: &str,
        _: &str,
        _: serde_json::Value,
        host: &mut dyn HostApi,
    ) -> Result<serde_json::Value, PluginError> {
        self.0.exercise(host)?;
        Ok(serde_json::json!({ "status": "ok" }))
    }
}

struct CountingProvider(Arc<AtomicUsize>);

impl CommandProvider for CountingProvider {
    fn commands(&self) -> Vec<CommandSpec> {
        vec![CommandSpec::new(COMMAND, "Caller policy probe").with_scope(CommandScope::read_only())]
    }

    fn invoke(
        &self,
        _: &str,
        _: serde_json::Value,
        _: InvokeMode,
        _: &mut dyn HostApi,
    ) -> Result<CommandOutcome, PluginError> {
        self.0.fetch_add(1, Ordering::SeqCst);
        Ok(CommandOutcome::done())
    }
}

impl ServiceProvider for CountingProvider {
    fn call(
        &self,
        _: &str,
        _: &str,
        _: serde_json::Value,
        _: &mut dyn HostApi,
    ) -> Result<serde_json::Value, PluginError> {
        self.0.fetch_add(1, Ordering::SeqCst);
        Ok(serde_json::json!({ "called": true }))
    }
}

struct CountingNetwork(Arc<AtomicUsize>);

impl HostNetwork for CountingNetwork {
    fn fetch(&self, _request: HttpRequest) -> Result<HttpResponse, PluginError> {
        self.0.fetch_add(1, Ordering::SeqCst);
        Ok(HttpResponse {
            status: 200,
            headers: Vec::new(),
            body: Vec::new(),
        })
    }
}

fn boundary(
    workspace: &Custody<Workspace>,
) -> (
    Arc<BlockingBoundary>,
    mpsc::Receiver<LockObservation>,
    mpsc::SyncSender<()>,
) {
    let (entered_tx, entered_rx) = mpsc::sync_channel(1);
    let (release_tx, release_rx) = mpsc::sync_channel(1);
    (
        Arc::new(BlockingBoundary {
            workspace: Mutex::new(Some(workspace.clone())),
            entered: entered_tx,
            release: Mutex::new(release_rx),
        }),
        entered_rx,
        release_tx,
    )
}

fn register_command(workspace: &Custody<Workspace>, provider: Box<dyn CommandProvider>) {
    let mut ws = workspace.write().expect("the vault is alive");
    ws.register_core_feature(COMMAND_OWNER, "Audit command boundary")
        .expect("command owner declares");
    ws.register_command_provider(COMMAND_OWNER, provider)
        .expect("command provider registers");
    ws.register_core_feature(CALLER, "Audit boundary caller")
        .expect("caller declares");
}

fn register_service(workspace: &Custody<Workspace>, provider: Box<dyn ServiceProvider>) {
    let mut ws = workspace.write().expect("the vault is alive");
    ws.register_plugin(
        PluginManifest::core(SERVICE_OWNER, "Audit service boundary").providing(&[SERVICE]),
        Trust::Core,
    )
    .expect("service owner declares");
    ws.register_service_provider(SERVICE_OWNER, provider)
        .expect("service provider registers");
    ws.register_core_feature(CALLER, "Audit boundary caller")
        .expect("caller declares");
}

/// Esegue una callback bloccabile senza affidarsi a `join` come timeout.
/// `join` viene chiamato soltanto dopo che il canale ha certificato la fine.
fn run_blocked<T: Send + 'static>(
    workspace: &Custody<Workspace>,
    entered: mpsc::Receiver<LockObservation>,
    release: mpsc::SyncSender<()>,
    call: impl FnOnce() -> Result<T, PluginError> + Send + 'static,
) -> (LockObservation, Result<T, PluginError>) {
    let (done_tx, done_rx) = mpsc::sync_channel(1);
    let thread = std::thread::spawn(move || {
        let outcome = call();
        let _ = done_tx.send(outcome);
    });

    let observation = entered
        .recv_timeout(TIMEOUT)
        .expect("callback re-entry completes before the timeout");
    let foreign_read_progressed = super::read_comes_free(workspace);

    // Si rilascia prima di ogni assert: anche una regressione non lascia il
    // thread del provider sospeso dietro al banco.
    release.send(()).expect("release boundary callback");
    let outcome = done_rx
        .recv_timeout(TIMEOUT)
        .expect("callback and finalize complete before the timeout");
    thread.join().expect("call thread does not panic");

    assert!(
        foreign_read_progressed,
        "a foreign reader could not enter Custody<Workspace> while the callback was active"
    );
    (observation, outcome)
}

fn assert_both_guards_released(observation: LockObservation) {
    assert!(
        observation.read,
        "the callback retained a write guard on Custody<Workspace>"
    );
    assert!(
        observation.write,
        "the callback retained a read or write guard on Custody<Workspace>"
    );
}

fn assert_workspace_reusable(workspace: &Custody<Workspace>) {
    let deadline = Instant::now() + TIMEOUT;
    loop {
        if let Some(read) = workspace.try_read() {
            assert!(
                read.read_source(&DocId::new("Note 0.md"))
                    .expect("the note remains readable")
                    .contains("Note 0"),
                "the recovered workspace reads the seeded note"
            );
            drop(read);
            break;
        }
        assert!(
            Instant::now() < deadline,
            "the workspace did not become readable after callback cleanup"
        );
        std::thread::yield_now();
    }

    let deadline = Instant::now() + TIMEOUT;
    loop {
        if let Some(write) = workspace.try_write() {
            drop(write);
            break;
        }
        assert!(
            Instant::now() < deadline,
            "the workspace did not become writable after callback cleanup"
        );
        std::thread::yield_now();
    }
    assert_eq!(
        workspace.reports(),
        0,
        "a provider panic outside the guard must not poison the custody"
    );
}

#[test]
fn undeclared_and_ungranted_job_hosts_do_not_invoke_commands() {
    let vault = vault();
    let (_host, workspace) = open(&vault);
    let calls = Arc::new(AtomicUsize::new(0));
    {
        let mut ws = workspace.write().expect("the vault is alive");
        ws.register_core_feature(COMMAND_OWNER, "Audit command boundary")
            .expect("command owner declares");
        ws.register_command_provider(COMMAND_OWNER, Box::new(CountingProvider(calls.clone())))
            .expect("command provider registers");
    }

    let mut job = JobHost::new(workspace.clone(), CALLER);
    assert!(matches!(
        job.run_command(COMMAND, serde_json::Value::Null),
        Err(PluginError::PermissionDenied(_))
    ));
    assert_eq!(calls.load(Ordering::SeqCst), 0);

    workspace
        .write()
        .expect("the vault is alive")
        .register_plugin(
            PluginManifest::new(CALLER, "Audit boundary caller"),
            Trust::Community,
        )
        .expect("caller declares without grants");
    let denied = job.run_command(COMMAND, serde_json::Value::Null);
    assert!(
        matches!(&denied, Err(PluginError::PermissionDenied(message))
            if message.to_string().contains(permission::RUN_COMMAND)),
        "the missing command grant must be reported: {denied:?}"
    );
    assert_eq!(calls.load(Ordering::SeqCst), 0);
}

#[test]
fn undeclared_and_ungranted_job_hosts_do_not_invoke_services() {
    let vault = vault();
    let (_host, workspace) = open(&vault);
    let calls = Arc::new(AtomicUsize::new(0));
    {
        let mut ws = workspace.write().expect("the vault is alive");
        ws.register_plugin(
            PluginManifest::core(SERVICE_OWNER, "Audit service boundary").providing(&[SERVICE]),
            Trust::Core,
        )
        .expect("service owner declares");
        ws.register_service_provider(SERVICE_OWNER, Box::new(CountingProvider(calls.clone())))
            .expect("service provider registers");
    }

    let mut job = JobHost::new(workspace.clone(), CALLER);
    assert!(matches!(
        job.call_service(SERVICE, "probe", serde_json::Value::Null),
        Err(PluginError::PermissionDenied(_))
    ));
    assert_eq!(calls.load(Ordering::SeqCst), 0);

    workspace
        .write()
        .expect("the vault is alive")
        .register_plugin(
            PluginManifest::new(CALLER, "Audit boundary caller"),
            Trust::Community,
        )
        .expect("caller declares without grants");
    let denied = job.call_service(SERVICE, "probe", serde_json::Value::Null);
    assert!(
        matches!(&denied, Err(PluginError::PermissionDenied(message))
            if message.to_string().contains(permission::CALL_SERVICE)),
        "the missing service grant must be reported: {denied:?}"
    );
    assert_eq!(calls.load(Ordering::SeqCst), 0);
}

#[test]
fn a_direct_dry_run_job_host_never_reaches_the_service_provider() {
    let vault = vault();
    let (_host, workspace) = open(&vault);
    let calls = Arc::new(AtomicUsize::new(0));
    register_service(&workspace, Box::new(CountingProvider(Arc::clone(&calls))));

    let denied = JobHost::new(workspace, CALLER)
        .in_mode(InvokeMode::DryRun)
        .call_service(SERVICE, "probe", serde_json::Value::Null);

    assert!(matches!(denied, Err(PluginError::PermissionDenied(_))));
    assert_eq!(
        calls.load(Ordering::SeqCst),
        0,
        "DryRun is rejected before ServiceProvider::call"
    );
}

#[test]
fn a_direct_dry_run_job_host_never_reaches_the_network_provider() {
    let vault = vault();
    let (_host, workspace) = open(&vault);
    let calls = Arc::new(AtomicUsize::new(0));
    {
        let mut ws = workspace.write().expect("the vault is alive");
        ws.register_core_feature(CALLER, "Audit boundary caller")
            .expect("network caller declares");
        ws.set_network(Arc::new(CountingNetwork(Arc::clone(&calls))));
    }

    let denied = JobHost::new(workspace, CALLER)
        .in_mode(InvokeMode::DryRun)
        .fetch(HttpRequest::get("https://api.acme.test/probe"));

    assert!(matches!(denied, Err(PluginError::PermissionDenied(_))));
    assert_eq!(
        calls.load(Ordering::SeqCst),
        0,
        "DryRun is rejected before HostNetwork::fetch"
    );
}

/// Un trasferimento che non finisce da solo: aspetta finché la bandiera che
/// riceve si alza, o finché scade il suo tetto di prova. Ricorda se si è
/// fermato per la bandiera; `None` vuol dire che il filo non è mai stato
/// chiamato.
struct UntilCancelled {
    stopped_by_flag: Mutex<Option<bool>>,
}

impl UntilCancelled {
    fn wait(&self, cancelled: &std::sync::atomic::AtomicBool) -> Result<HttpResponse, PluginError> {
        let started = Instant::now();
        while started.elapsed() < Duration::from_secs(5) {
            if cancelled.load(Ordering::Relaxed) {
                *self.stopped_by_flag.lock().unwrap() = Some(true);
                return Err(PluginError::Cancelled("stopped".into()));
            }
            std::thread::sleep(Duration::from_millis(5));
        }
        *self.stopped_by_flag.lock().unwrap() = Some(false);
        Ok(HttpResponse {
            status: 200,
            headers: Vec::new(),
            body: Vec::new(),
        })
    }
}

impl HostNetwork for UntilCancelled {
    /// Senza bandiera non si ferma niente: un host che la perde per strada
    /// arriva qui, e la prova lo vede.
    fn fetch(&self, _request: HttpRequest) -> Result<HttpResponse, PluginError> {
        self.wait(&std::sync::atomic::AtomicBool::new(false))
    }

    fn fetch_cancelled(
        &self,
        _request: HttpRequest,
        cancelled: &std::sync::atomic::AtomicBool,
    ) -> Result<HttpResponse, PluginError> {
        self.wait(cancelled)
    }

    fn fetch_limited(
        &self,
        _request: HttpRequest,
        cancelled: &std::sync::atomic::AtomicBool,
        _max_bytes: u64,
    ) -> Result<HttpResponse, fub_abi::net::LimitedFetchError> {
        Ok(self.wait(cancelled)?)
    }
}

/// Il vault con il plugin `CALLER`, che ha il permesso di rete, e il filo che
/// aspetta la bandiera.
fn waiting_network(workspace: &Custody<Workspace>) -> Arc<UntilCancelled> {
    let network = Arc::new(UntilCancelled {
        stopped_by_flag: Mutex::new(None),
    });
    let mut ws = workspace.write().expect("the vault is alive");
    ws.register_plugin(
        PluginManifest::new(CALLER, "Network caller").granting(
            fub_abi::traits::PluginPermissions::of(&[permission::NETWORK]),
        ),
        Trust::Community,
    )
    .expect("the caller declares with the network grant");
    ws.set_network(Arc::clone(&network) as Arc<dyn HostNetwork>);
    network
}

fn raise_later(flag: Arc<std::sync::atomic::AtomicBool>) -> std::thread::JoinHandle<()> {
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(50));
        flag.store(true, Ordering::Relaxed);
    })
}

/// Le tre porte della rete di un job, ognuna con la bandiera del chiamante
/// quando ce l'ha.
fn every_door(
    host: &JobHost,
    caller: &std::sync::atomic::AtomicBool,
    door: usize,
) -> Result<HttpResponse, PluginError> {
    let request = HttpRequest::get("https://api.acme.test/x");
    match door {
        0 => host.fetch(request),
        1 => host.fetch_cancelled(request, caller),
        _ => host
            .fetch_limited(request, caller, 1024)
            .map_err(|error| match error {
                fub_abi::net::LimitedFetchError::Failed(error) => error,
                other => PluginError::Internal(format!("{other:?}").into()),
            }),
    }
}

/// Il trasferimento si ferma quando si alza la bandiera del chiamante (il cane
/// da guardia di un tempo limite dentro il job) **o** quella del job, da
/// `fetch_cancelled` e da `fetch_limited`: tutte e due contano.
#[test]
fn job_fetch_stops_on_the_caller_flag_or_the_job_flag() {
    use std::sync::atomic::AtomicBool;
    let vault = vault();
    let (_host, workspace) = open(&vault);
    let network = waiting_network(&workspace);

    for door in 0..3 {
        for which in ["caller", "job"] {
            if door == 0 && which == "caller" {
                continue; // `fetch` non ha la bandiera del chiamante.
            }
            *network.stopped_by_flag.lock().unwrap() = None;
            let caller = Arc::new(AtomicBool::new(false));
            let job_flag = Arc::new(AtomicBool::new(false));
            let raiser = raise_later(if which == "caller" {
                Arc::clone(&caller)
            } else {
                Arc::clone(&job_flag)
            });
            let job = JobHost::new(workspace.clone(), CALLER).cancelled_by(Arc::clone(&job_flag));
            let started = Instant::now();
            let result = every_door(&job, &caller, door);
            raiser.join().unwrap();
            assert!(
                matches!(result, Err(PluginError::Cancelled(_))),
                "door {door}, {which}: {result:?}"
            );
            assert_eq!(
                *network.stopped_by_flag.lock().unwrap(),
                Some(true),
                "door {door}, {which}"
            );
            assert!(
                started.elapsed() < Duration::from_secs(2),
                "door {door}, {which}"
            );
        }
    }
}

/// L'host di una **lettura** dentro un job ha una bandiera sua, e sopra quella
/// del job: annullare il job ferma il trasferimento della lettura da tutte e
/// tre le porte, non solo da `fetch_limited`.
#[test]
fn cancelling_the_job_stops_the_transfer_of_a_read_inside_it() {
    use std::sync::atomic::AtomicBool;
    let vault = vault();
    let (_host, workspace) = open(&vault);
    let network = waiting_network(&workspace);

    for door in 0..3 {
        *network.stopped_by_flag.lock().unwrap() = None;
        let job_flag = Arc::new(AtomicBool::new(false));
        let job = JobHost::new(workspace.clone(), CALLER).cancelled_by(Arc::clone(&job_flag));
        let read = job.for_read(CALLER, InvokeMode::Apply, Arc::new(AtomicBool::new(false)));
        let raiser = raise_later(Arc::clone(&job_flag));
        let started = Instant::now();
        let result = every_door(&read, &AtomicBool::new(false), door);
        raiser.join().unwrap();
        assert!(
            matches!(result, Err(PluginError::Cancelled(_))),
            "door {door}: {result:?}"
        );
        assert_eq!(
            *network.stopped_by_flag.lock().unwrap(),
            Some(true),
            "door {door}"
        );
        assert!(started.elapsed() < Duration::from_secs(2), "door {door}");
    }
}

/// Una bandiera già alzata, del chiamante o di chi contiene l'host, non fa
/// partire niente: il filo non viene nemmeno chiamato.
#[test]
fn a_raised_flag_never_reaches_the_wire() {
    use std::sync::atomic::AtomicBool;
    let vault = vault();
    let (_host, workspace) = open(&vault);
    let network = waiting_network(&workspace);

    for door in 1..3 {
        *network.stopped_by_flag.lock().unwrap() = None;
        let job = JobHost::new(workspace.clone(), CALLER);
        let result = every_door(&job, &AtomicBool::new(true), door);
        assert!(
            matches!(result, Err(PluginError::Cancelled(_))),
            "door {door}: {result:?}"
        );
        assert_eq!(
            *network.stopped_by_flag.lock().unwrap(),
            None,
            "door {door}: the wire was called"
        );
    }
    for door in 0..3 {
        *network.stopped_by_flag.lock().unwrap() = None;
        let job =
            JobHost::new(workspace.clone(), CALLER).cancelled_by(Arc::new(AtomicBool::new(true)));
        let read = job.for_read(CALLER, InvokeMode::Apply, Arc::new(AtomicBool::new(false)));
        let result = every_door(&read, &AtomicBool::new(false), door);
        assert!(
            matches!(result, Err(PluginError::Cancelled(_))),
            "outer, door {door}: {result:?}"
        );
        assert_eq!(
            *network.stopped_by_flag.lock().unwrap(),
            None,
            "outer, door {door}: the wire was called"
        );
    }
}

#[test]
fn host_command_releases_both_workspace_guards_and_reenters() {
    let vault = vault();
    let (host, workspace) = open(&vault);
    let (boundary, entered, release) = boundary(&workspace);
    register_command(&workspace, Box::new(BlockingCommand(boundary.clone())));

    let (observation, outcome) = run_blocked(&workspace, entered, release, move || {
        host.invoke_user_command(None, COMMAND, serde_json::Value::Null, InvokeMode::Apply)
    });
    boundary.detach_workspace();

    assert_both_guards_released(observation);
    outcome.expect("the top-level command completes");
    assert_workspace_reusable(&workspace);
}

#[test]
fn job_host_nested_command_uses_the_same_detached_boundary() {
    let vault = vault();
    let (_host, workspace) = open(&vault);
    let (boundary, entered, release) = boundary(&workspace);
    register_command(&workspace, Box::new(BlockingCommand(boundary.clone())));

    let workspace_for_call = workspace.clone();
    let (observation, outcome) = run_blocked(&workspace, entered, release, move || {
        let mut job = JobHost::new(workspace_for_call, CALLER);
        job.run_command(COMMAND, serde_json::Value::Null)
    });
    boundary.detach_workspace();

    assert_both_guards_released(observation);
    outcome.expect("the JobHost command completes");
    assert_workspace_reusable(&workspace);
}

#[test]
fn job_host_calls_service_directly_outside_both_workspace_guards() {
    let vault = vault();
    let (_host, workspace) = open(&vault);
    let (boundary, entered, release) = boundary(&workspace);
    register_service(&workspace, Box::new(BlockingService(boundary.clone())));

    let workspace_for_call = workspace.clone();
    let (observation, outcome) = run_blocked(&workspace, entered, release, move || {
        let mut job = JobHost::new(workspace_for_call, CALLER);
        job.call_service(SERVICE, "probe", serde_json::Value::Null)
    });
    boundary.detach_workspace();

    assert_both_guards_released(observation);
    assert_eq!(
        outcome.expect("the direct service call completes"),
        serde_json::json!({ "status": "ok" })
    );
    assert_workspace_reusable(&workspace);
}

#[derive(Clone, Copy)]
enum FirstFailure {
    Error,
    Panic,
}

struct RecoveringCommand {
    failure: FirstFailure,
    calls: AtomicUsize,
}

impl CommandProvider for RecoveringCommand {
    fn commands(&self) -> Vec<CommandSpec> {
        vec![CommandSpec::new(COMMAND, "Recovering command probe")
            .with_scope(CommandScope::read_only())]
    }

    fn invoke(
        &self,
        _: &str,
        _: serde_json::Value,
        _: InvokeMode,
        host: &mut dyn HostApi,
    ) -> Result<CommandOutcome, PluginError> {
        if self.calls.fetch_add(1, Ordering::SeqCst) == 0 {
            match self.failure {
                FirstFailure::Error => {
                    return Err(PluginError::BadArgs(
                        "errore intenzionale del comando".into(),
                    ));
                }
                FirstFailure::Panic => panic!("panic intenzionale del comando"),
            }
        }
        host.read_document(&DocId::new("Note 0.md"))?;
        Ok(CommandOutcome::done())
    }
}

struct RecoveringService {
    failure: FirstFailure,
    calls: AtomicUsize,
}

impl ServiceProvider for RecoveringService {
    fn call(
        &self,
        _: &str,
        _: &str,
        _: serde_json::Value,
        host: &mut dyn HostApi,
    ) -> Result<serde_json::Value, PluginError> {
        if self.calls.fetch_add(1, Ordering::SeqCst) == 0 {
            match self.failure {
                FirstFailure::Error => {
                    return Err(PluginError::BadArgs(
                        "errore intenzionale del servizio".into(),
                    ));
                }
                FirstFailure::Panic => panic!("panic intenzionale del servizio"),
            }
        }
        host.read_document(&DocId::new("Note 0.md"))?;
        Ok(serde_json::json!({ "recovered": true }))
    }
}

/// Esegue due chiamate sullo stesso provider, fermandosi fra le due per
/// verificare il workspace. Anche i banchi di errore hanno così un timeout:
/// una regressione che si trasformasse in deadlock produce un rosso finito.
fn two_calls_with_cleanup<T: std::fmt::Debug + Send + 'static>(
    workspace: &Custody<Workspace>,
    mut call: impl FnMut() -> Result<T, PluginError> + Send + 'static,
) -> (PluginError, T) {
    let (first_tx, first_rx) = mpsc::sync_channel(1);
    let (continue_tx, continue_rx) = mpsc::sync_channel(1);
    let (second_tx, second_rx) = mpsc::sync_channel(1);
    let thread = std::thread::spawn(move || {
        let _ = first_tx.send(call());
        if continue_rx.recv_timeout(TIMEOUT).is_ok() {
            let _ = second_tx.send(call());
        }
    });

    let failed = first_rx
        .recv_timeout(TIMEOUT)
        .expect("the failing callback completes before the timeout")
        .expect_err("the first provider call fails");
    assert_workspace_reusable(workspace);
    continue_tx.send(()).expect("allow the recovery call");
    let recovered = second_rx
        .recv_timeout(TIMEOUT)
        .expect("the recovery callback completes before the timeout")
        .expect("the same provider succeeds after cleanup");
    thread.join().expect("recovery thread does not panic");
    assert_workspace_reusable(workspace);
    (failed, recovered)
}

fn command_recovers_after(failure: FirstFailure) -> PluginError {
    let vault = vault();
    let (host, workspace) = open(&vault);
    register_command(
        &workspace,
        Box::new(RecoveringCommand {
            failure,
            calls: AtomicUsize::new(0),
        }),
    );

    let (failed, _) = two_calls_with_cleanup(&workspace, move || {
        host.invoke_user_command(None, COMMAND, serde_json::Value::Null, InvokeMode::Apply)
    });
    failed
}

fn service_recovers_after(failure: FirstFailure) -> PluginError {
    let vault = vault();
    let (_host, workspace) = open(&vault);
    register_service(
        &workspace,
        Box::new(RecoveringService {
            failure,
            calls: AtomicUsize::new(0),
        }),
    );
    let mut job = JobHost::new(workspace.clone(), CALLER);

    let (failed, recovered) = two_calls_with_cleanup(&workspace, move || {
        job.call_service(SERVICE, "probe", serde_json::Value::Null)
    });
    assert_eq!(recovered, serde_json::json!({ "recovered": true }));
    failed
}

#[test]
fn a_command_error_propagates_and_the_next_call_still_works() {
    let failed = command_recovers_after(FirstFailure::Error);
    assert!(
        matches!(&failed, PluginError::BadArgs(message)
            if message.to_string().contains("errore intenzionale del comando")),
        "the normal provider error must propagate: {failed:?}"
    );
}

#[test]
fn a_command_panic_is_converted_and_the_next_call_still_works() {
    let failed = command_recovers_after(FirstFailure::Panic);
    assert!(
        matches!(&failed, PluginError::Internal(message)
            if message.to_string().contains(COMMAND_OWNER)
                && message.to_string().contains(COMMAND)
                && message.to_string().contains("panic intenzionale del comando")),
        "the command panic must become a qualified provider error: {failed:?}"
    );
}

#[test]
fn a_service_error_propagates_and_the_next_call_still_works() {
    let failed = service_recovers_after(FirstFailure::Error);
    assert!(
        matches!(&failed, PluginError::BadArgs(message)
            if message.to_string().contains("errore intenzionale del servizio")),
        "the normal service error must propagate: {failed:?}"
    );
}

#[test]
fn a_service_panic_is_converted_and_the_next_call_still_works() {
    let failed = service_recovers_after(FirstFailure::Panic);
    assert!(
        matches!(&failed, PluginError::Internal(message)
            if message.to_string().contains(SERVICE_OWNER)
                && message.to_string().contains(SERVICE)
                && message.to_string().contains("panic intenzionale del servizio")),
        "the service panic must become a qualified provider error: {failed:?}"
    );
}

#[test]
fn a_scoped_job_cannot_partially_replay_a_global_undo() {
    let dir = tempfile::tempdir().expect("tempdir");
    let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("utf8 vault path");
    std::fs::create_dir(root.join("public")).expect("public folder");
    std::fs::create_dir(root.join("secret")).expect("secret folder");
    let public = root.join("public/Note.md");
    let secret = root.join("secret/Note.md");
    std::fs::write(&public, "before public\n").expect("public note");
    std::fs::write(&secret, "before secret\n").expect("secret note");

    let mut formats = fub_kernel::FormatRegistry::new();
    formats
        .register(fub_format_markdown::MarkdownProvider::boxed())
        .expect("markdown format registers");
    let mut workspace = Workspace::new(&root, formats).expect("workspace opens");
    workspace
        .register_plugin(
            PluginManifest::core(fub_features::COMMANDS_ID, fub_features::COMMANDS_ID)
                .speaking("it", fub_features::commands::catalog()),
            Trust::Core,
        )
        .expect("core commands declare");
    workspace
        .register_command_provider(
            fub_features::COMMANDS_ID,
            Box::new(fub_features::CoreCommands),
        )
        .expect("core commands register");

    let mut permissions =
        fub_abi::traits::PluginPermissions::of(&[permission::RUN_COMMAND, permission::WRITE_VAULT]);
    permissions
        .granted
        .set(permission::WRITE_VAULT, serde_json::json!(["public/"]));
    workspace
        .register_plugin(
            PluginManifest::new(CALLER, "Scoped undo caller").granting(permissions),
            Trust::Community,
        )
        .expect("scoped caller declares");
    workspace.reindex().expect("seed notes enter the workspace");
    workspace
        .invoke_command(
            fub_features::VAULT_REPLACE,
            serde_json::json!({
                "find": "before",
                "replace": "after",
                "docs": ["public/Note.md", "secret/Note.md"],
            }),
            InvokeMode::Apply,
            fub_abi::event::Actor::User,
        )
        .expect("the user seeds a two-document undo");
    assert_eq!(std::fs::read_to_string(&public).unwrap(), "after public\n");
    assert_eq!(std::fs::read_to_string(&secret).unwrap(), "after secret\n");

    let workspace = Custody::new("the scoped undo workspace", workspace);
    let error = JobHost::new(workspace.clone(), CALLER)
        .undo_last()
        .expect_err("a public-only caller cannot begin a vault-wide undo");
    assert!(matches!(error, PluginError::PermissionDenied(_)));
    assert_eq!(
        std::fs::read_to_string(&public).unwrap(),
        "after public\n",
        "the allowed first replay step must not run"
    );
    assert_eq!(
        std::fs::read_to_string(&secret).unwrap(),
        "after secret\n",
        "the denied replay step must not be reached"
    );

    workspace
        .write()
        .expect("workspace is alive")
        .invoke_command(
            fub_features::VAULT_UNDO,
            serde_json::Value::Null,
            InvokeMode::Apply,
            fub_abi::event::Actor::User,
        )
        .expect("the denied call left the undo entry available");
    assert_eq!(std::fs::read_to_string(public).unwrap(), "before public\n");
    assert_eq!(std::fs::read_to_string(secret).unwrap(), "before secret\n");
}

/// Il client di rete è una scelta di chi compone l'host, non di `mount`: il
/// workspace montato usa quello passato a `Host::with_network`, e `Host::network`
/// lo restituisce a chi — il visore — deve chiedere fuori dal vault.
#[test]
fn the_workspace_uses_the_network_the_host_was_given() {
    let vault = vault();
    let calls = Arc::new(AtomicUsize::new(0));
    let network: Arc<dyn HostNetwork> = Arc::new(CountingNetwork(Arc::clone(&calls)));
    let host = Host::new()
        .with_watcher(Box::new(NoWatcher))
        .with_network(Arc::clone(&network));
    host.open(&vault.root).expect("the vault opens");
    let workspace = host.debug_workspace(None).expect("debug custody");
    let mounted = workspace
        .read()
        .expect("the vault is alive")
        .network()
        .expect("the workspace has the host's network");
    assert!(Arc::ptr_eq(&mounted, &network));
    assert!(host
        .network()
        .is_some_and(|shared| Arc::ptr_eq(&shared, &network)));
}

#[test]
fn a_granted_plugin_cannot_invoke_a_host_command_through_run_command() {
    let vault = vault();
    let (host, workspace) = open(&vault);
    workspace
        .write()
        .expect("the vault is alive")
        .register_plugin(
            PluginManifest::new(CALLER, "Granted caller").granting(
                fub_abi::traits::PluginPermissions::of(&[permission::RUN_COMMAND]),
            ),
            Trust::Community,
        )
        .expect("the caller declares with the grant");

    let mut job = JobHost::new(workspace.clone(), CALLER);
    for command in [
        "folder.create",
        "mount.list",
        "trash.os",
        "vault.snapshot.create",
        "capture.apply",
    ] {
        let denied = job.run_command(command, serde_json::json!({}));
        assert!(
            matches!(&denied, Err(PluginError::Unserved(message))
                if message.to_string().contains("host")),
            "`{command}` is named as the host's, not unknown: {denied:?}"
        );
    }

    // The same command still reaches the host from the shell.
    host.invoke_user_command(
        None,
        "folder.create",
        serde_json::json!({ "path": "cartella" }),
        InvokeMode::Apply,
    )
    .expect("the shell reaches the host command");
    assert!(vault.root.join("cartella").is_dir());
}

/// L'«Annulla» di un avviso, premuto mentre un'altra operazione sta finendo:
/// aspetta il suo turno e poi rifiuta, invece di disfare quella.
#[test]
fn undoing_from_a_notice_waits_for_the_operation_still_running() {
    let vault = vault();
    let (host, workspace) = open(&vault);
    let create = |path: &str| {
        host.invoke_user_command(
            None,
            "note.create",
            serde_json::json!({ "name": path }),
            InvokeMode::Apply,
        )
        .expect("the note is created")
    };
    let first = create("Prima").undo.expect("creating undoes").steps;

    std::thread::scope(|scope| {
        let turn = workspace.write_turn();
        let undoing = scope.spawn(|| {
            host.invoke_undo_of(
                None,
                &first,
                fub_features::VAULT_UNDO,
                serde_json::Value::Null,
                InvokeMode::Apply,
            )
        });
        let since = Instant::now();
        while workspace.queued() == 0 {
            assert!(since.elapsed() < TIMEOUT, "the undo never asked for a turn");
            std::thread::yield_now();
        }
        create("Seconda");
        drop(turn);
        let refused = undoing.join().expect("the undo returns");
        assert!(
            matches!(refused, Err(PluginError::Conflict(_))),
            "{refused:?}"
        );
    });
    assert!(vault.root.join("Prima.md").exists());
    assert!(vault.root.join("Seconda.md").exists());
}

/// Un trasferimento fermato dall'annullamento del job lo dice con la frase del
/// job, nella lingua dell'app; quello fermato dal solo chiamante tiene il
/// testo del filo, che è per chi ha alzato la bandiera.
#[test]
fn a_transfer_stopped_by_the_job_says_so_in_the_language_of_the_app() {
    use std::sync::atomic::AtomicBool;
    let vault = vault();
    let (_host, workspace) = open(&vault);
    let _network = waiting_network(&workspace);

    for (language, expected) in [
        ("it", "L'operazione è stata fermata."),
        ("en", "The operation was stopped."),
    ] {
        for door in 0..3 {
            let flag = Arc::new(AtomicBool::new(false));
            let job = JobHost::new(workspace.clone(), CALLER)
                .speaking(fub_abi::Locale {
                    language: language.into(),
                    ..fub_abi::Locale::default()
                })
                .cancelled_by(Arc::clone(&flag));
            let raiser = raise_later(flag);
            let error = every_door(&job, &AtomicBool::new(false), door).unwrap_err();
            raiser.join().unwrap();
            assert_eq!(error.message().as_literal(), Some(expected), "{door}");
        }
    }

    let caller = Arc::new(AtomicBool::new(false));
    let raiser = raise_later(Arc::clone(&caller));
    let job = JobHost::new(workspace.clone(), CALLER);
    let error = every_door(&job, &caller, 1).unwrap_err();
    raiser.join().unwrap();
    assert_eq!(error.message().as_literal(), Some("stopped"));
}

/// Un comando che si trova annullato a metà lettura.
struct StoppedInside(Arc<std::sync::atomic::AtomicBool>);

impl CommandProvider for StoppedInside {
    fn commands(&self) -> Vec<CommandSpec> {
        vec![CommandSpec::new(COMMAND, "Stopped command probe")
            .with_scope(CommandScope::read_only())]
    }

    fn invoke(
        &self,
        _: &str,
        _: serde_json::Value,
        _: InvokeMode,
        host: &mut dyn HostApi,
    ) -> Result<CommandOutcome, PluginError> {
        self.0.store(true, Ordering::Relaxed);
        host.read_document(&DocId::new("Note 0.md"))?;
        Ok(CommandOutcome::done())
    }
}

/// Il comando di sola lettura annidato prende la lingua dell'app anche quando
/// l'host che lo chiama non ne porta una.
#[test]
fn a_nested_read_stopped_halfway_says_so_in_the_language_of_the_app() {
    for (language, expected) in [
        ("it", "L'operazione è stata fermata."),
        ("en", "The operation was stopped."),
    ] {
        let vault = vault();
        let (host, workspace) = open(&vault);
        host.publish_locale(fub_abi::Locale {
            language: language.into(),
            ..fub_abi::Locale::default()
        });
        let flag = Arc::new(std::sync::atomic::AtomicBool::new(false));
        register_command(&workspace, Box::new(StoppedInside(Arc::clone(&flag))));
        let error = JobHost::new(workspace.clone(), CALLER)
            .cancelled_by(flag)
            .run_command(COMMAND, serde_json::Value::Null)
            .unwrap_err();
        assert_eq!(error.message().as_literal(), Some(expected));
    }
}

/// Rifare l'indice di un vault che non si legge tutto.
#[test]
fn a_rebuild_that_cannot_read_the_vault_says_so_in_the_language_of_the_app() {
    for (language, expected) in [
        (
            "it",
            "L'indice non è stato rifatto: Fub non riesce a leggere un file o una cartella del \
             vault. Controlla che si possa aprire e riprova. Dettaglio: ",
        ),
        (
            "en",
            "The index was not rebuilt: Fub cannot read a file or folder of the vault. Check \
             that it can be opened and try again. Detail: ",
        ),
    ] {
        let vault = vault();
        let (host, _workspace) = open(&vault);
        host.publish_locale(fub_abi::Locale {
            language: language.into(),
            ..fub_abi::Locale::default()
        });
        // Le regole di esclusione sono la prima cosa che la rilettura legge.
        std::fs::create_dir(vault.root.join(".gitignore")).unwrap();
        let error = host
            .invoke_user_command(
                None,
                fub_kernel::maintenance::VAULT_REBUILD_INDEX,
                serde_json::Value::Null,
                InvokeMode::Apply,
            )
            .unwrap_err();
        let text = error.message().as_literal().expect("una frase");
        assert!(text.starts_with(expected), "{text}");
    }
}

/// Sparita la cartella intera, la frase non manda a cercare un file: dice di
/// rimetterla, e l'indice resta quello di prima.
#[cfg(unix)]
#[test]
fn a_rebuild_without_the_vault_folder_says_that_it_is_gone() {
    for (language, expected) in [
        (
            "it",
            "L'indice non è stato rifatto: la cartella del vault non c'è più, quindi Fub ha \
             tenuto quello che aveva. Rimetti la cartella al suo posto, poi chiudi e riapri il \
             vault.",
        ),
        (
            "en",
            "The index was not rebuilt: the vault folder is no longer there, so Fub kept what \
             it had. Put the folder back in its place, then close and reopen the vault.",
        ),
    ] {
        let vault = vault();
        let (host, workspace) = open(&vault);
        host.publish_locale(fub_abi::Locale {
            language: language.into(),
            ..fub_abi::Locale::default()
        });
        let before = workspace.read().unwrap().documents().len();
        std::fs::remove_dir_all(&vault.root).unwrap();
        let error = host
            .invoke_user_command(
                None,
                fub_kernel::maintenance::VAULT_REBUILD_INDEX,
                serde_json::Value::Null,
                InvokeMode::Apply,
            )
            .unwrap_err();
        assert_eq!(error.message().as_literal(), Some(expected));
        assert_eq!(workspace.read().unwrap().documents().len(), before);
    }
}
