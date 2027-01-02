//! **Il lotto del watcher non tiene il vault mentre legge il disco.**
//!
//! È la regola della [0024](../../../docs/decisions/README.md)
//! applicata alla porta da cui il vault cambia da fuori: il lotto prendeva
//! `write()` e sotto quel lucchetto leggeva e parsava ogni file cambiato, quindi
//! chi legge — la ricerca, l'autocompletamento, il disegno dei pannelli —
//! aspettava la fine di un'I/O che non ha niente a che fare con lui.
//!
//! **Qui non si cronometra niente.** Un tempo su una macchina condivisa non è
//! un segnale, e la proprietà non è «più veloce»: è che *durante* quella
//! lettura il prestito condiviso si prende ancora. Il presidio la osserva
//! direttamente, e la sincronizzazione è un canale — un formato di prova che
//! blocca dentro `parse` finché il lettore non ha letto. Deterministico: o il
//! lettore entra, o il test resta appeso e libtest lo dice.
//!
//! Il modo di perdere la proprietà è una parola: `read()` riscritto in `write()`
//! nella fase 1 di `ExternalSync::batch` compila, passa ogni test funzionale e
//! non si vede in nessuna diff che non sia questa.

use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::{Arc, Mutex};

use camino::{Utf8Path, Utf8PathBuf};
use fub_abi::error::FormatError;
use fub_abi::format::{
    DocumentSource, FormatCapabilities, FormatDescriptor, ParseContext, RenderOptions,
};
use fub_abi::model::{DocId, DocumentModel};
use fub_abi::rules::doc_data;
use fub_abi::traits::{
    EntryKind, HostApi, IndexLoss, IndexProvider, IndexQuery, IndexResult, QueryRoute, VaultEntry,
};
use fub_abi::{Event, FormatProvider, PluginError, Revision, WriteBase};
use fub_host::{Custody, ExternalChange, ExternalSync};
use fub_kernel::storage::{DirEntry, Merge, Stat, VaultStorage};
use fub_kernel::{
    data_root, ExternalRenamePlan, FormatRegistry, MachineSettings, MemStorage,
    ParsedExternalRename, Workspace,
};

/// Il cancello che rende **osservabile** una lettura lenta senza dormire.
///
/// `inside` dice al test che il parse è cominciato, `via` gli lascia decidere
/// quando finisce. Finché non sono armati il formato parsa come qualunque
/// altro: la scansione iniziale del vault passa di qui, e un cancello sempre
/// chiuso la bloccherebbe.
#[derive(Default)]
struct Gate {
    inside: Mutex<Option<Sender<()>>>,
    via: Mutex<Option<Receiver<()>>>,
}

impl Gate {
    /// Arma il cancello per **una** lettura: restituisce l'estremo da cui il
    /// test sente che il parse è entrato, e quello con cui lo lascia uscire.
    fn arm(&self) -> (Receiver<()>, Sender<()>) {
        let (inside_tx, inside_rx) = channel();
        let (exit_tx, exit_rx) = channel();
        *self.inside.lock().unwrap() = Some(inside_tx);
        *self.via.lock().unwrap() = Some(exit_rx);
        (inside_rx, exit_tx)
    }

    fn traverse(&self) {
        let inside = self.inside.lock().unwrap().take();
        let via = self.via.lock().unwrap().take();
        if let (Some(inside), Some(via)) = (inside, via) {
            inside.send(()).expect("the test waits for the parse");
            via.recv().expect("the test lets the parse exit");
        }
    }
}

/// Un formato di testo nudo che, a cancello armato, si ferma dentro `parse`.
struct Slow(Arc<Gate>);

impl FormatProvider for Slow {
    fn descriptor(&self) -> FormatDescriptor {
        FormatDescriptor::text("prova.lento", "Slow", &["md"])
    }
    fn capabilities(&self) -> FormatCapabilities {
        FormatCapabilities::default()
    }
    fn parse(
        &self,
        source: &DocumentSource,
        ctx: &ParseContext,
    ) -> Result<DocumentModel, FormatError> {
        self.0.traverse();
        let mut model = DocumentModel::empty(DocId::new(ctx.doc_id.clone()));
        model.text = source.text().unwrap_or_default().to_string();
        Ok(model)
    }
    fn render_html(&self, m: &DocumentModel, _or: &RenderOptions) -> Result<String, FormatError> {
        Ok(m.text.clone())
    }
    fn serialize(&self, m: &DocumentModel) -> Result<String, FormatError> {
        Ok(m.text.clone())
    }
}

/// Entra nel watcher mentre questo indice sta ricevendo un feed: la prepare
/// della rinomina incontra intenzionalmente il divieto di rientro dell'indice.
struct PrepareErrorIndex {
    workspace: Custody<Workspace>,
    from: Utf8PathBuf,
    to: Utf8PathBuf,
    armed: AtomicBool,
}

impl IndexProvider for PrepareErrorIndex {
    fn routes(&self) -> Vec<QueryRoute> {
        Vec::new()
    }

    fn activate(&mut self, _: &mut dyn HostApi) -> Result<(), PluginError> {
        Ok(())
    }

    fn on_documents_indexed(&mut self, _: &[DocumentModel]) -> Vec<IndexLoss> {
        if self.armed.swap(false, Ordering::SeqCst) {
            ExternalSync::new(self.workspace.clone()).batch(&[ExternalChange::Renamed {
                from: self.from.clone(),
                to: self.to.clone(),
            }]);
        }
        Vec::new()
    }

    fn on_documents_removed(&mut self, _: &[DocId]) -> Vec<IndexLoss> {
        Vec::new()
    }

    fn reconcile(&mut self, _: &[DocId]) -> Vec<IndexLoss> {
        Vec::new()
    }

    fn flush(&mut self, _: &mut dyn HostApi) -> Result<(), PluginError> {
        Ok(())
    }

    fn close(&mut self, _: &mut dyn HostApi) -> Result<(), PluginError> {
        Ok(())
    }

    fn query(&self, _: IndexQuery) -> Result<IndexResult, PluginError> {
        Err(PluginError::Unserved("feed-only test index".into()))
    }
}

/// Tiene aperto il primo feed mentre il test committa una revisione più nuova
/// dello stesso documento, poi restituisce una perdita che il finalizzatore
/// stale deve comunque riportare.
struct ReentrantFeedIndex {
    gate: Arc<Gate>,
    lose_once: AtomicBool,
}

impl IndexProvider for ReentrantFeedIndex {
    fn routes(&self) -> Vec<QueryRoute> {
        Vec::new()
    }

    fn activate(&mut self, _: &mut dyn HostApi) -> Result<(), PluginError> {
        Ok(())
    }

    fn on_documents_indexed(&mut self, models: &[DocumentModel]) -> Vec<IndexLoss> {
        self.gate.traverse();
        if self.lose_once.swap(false, Ordering::SeqCst) {
            vec![IndexLoss::new(
                models[0].id.clone(),
                PluginError::Io("perdita dal feed rientrante".into()),
            )]
        } else {
            Vec::new()
        }
    }

    fn on_documents_removed(&mut self, _: &[DocId]) -> Vec<IndexLoss> {
        Vec::new()
    }

    fn reconcile(&mut self, _: &[DocId]) -> Vec<IndexLoss> {
        Vec::new()
    }

    fn flush(&mut self, _: &mut dyn HostApi) -> Result<(), PluginError> {
        Ok(())
    }

    fn close(&mut self, _: &mut dyn HostApi) -> Result<(), PluginError> {
        Ok(())
    }

    fn query(&self, _: IndexQuery) -> Result<IndexResult, PluginError> {
        Err(PluginError::Unserved("feed-only test index".into()))
    }
}

/// Osserva il feed che rende necessario il flush e verifica che la callback
/// durevole non rientri mentre il workspace è in prestito.
struct PartialBatchIndex {
    workspace: Custody<Workspace>,
    feeds: Arc<AtomicUsize>,
    flushes: Arc<AtomicUsize>,
}

impl IndexProvider for PartialBatchIndex {
    fn routes(&self) -> Vec<QueryRoute> {
        Vec::new()
    }

    fn activate(&mut self, _: &mut dyn HostApi) -> Result<(), PluginError> {
        Ok(())
    }

    fn on_documents_indexed(&mut self, documents: &[DocumentModel]) -> Vec<IndexLoss> {
        self.feeds.fetch_add(documents.len(), Ordering::SeqCst);
        Vec::new()
    }

    fn on_documents_removed(&mut self, _: &[DocId]) -> Vec<IndexLoss> {
        Vec::new()
    }

    fn reconcile(&mut self, _: &[DocId]) -> Vec<IndexLoss> {
        Vec::new()
    }

    fn flush(&mut self, _: &mut dyn HostApi) -> Result<(), PluginError> {
        assert!(
            super::read_comes_free(&self.workspace),
            "il flush ha conservato il prestito esclusivo del workspace"
        );
        assert!(
            super::write_comes_free(&self.workspace),
            "il flush non è interamente fuori da Custody"
        );
        self.flushes.fetch_add(1, Ordering::SeqCst);
        Ok(())
    }

    fn close(&mut self, _: &mut dyn HostApi) -> Result<(), PluginError> {
        Ok(())
    }

    fn query(&self, _: IndexQuery) -> Result<IndexResult, PluginError> {
        Err(PluginError::Unserved(
            "feed-only partial batch index".into(),
        ))
    }
}

/// Un supporto che rende osservabili sia la camminata di `catch_up` sia lo
/// `stat` discriminante del filtro watcher.
///
/// I due cancelli sono separati: il primo prova la scansione, il secondo arma
/// soltanto un path che combacia con una regola folder-only.
struct BlockingListStorage {
    inner: MemStorage,
    gate: Arc<Gate>,
    stat_gate: Arc<Gate>,
    stat_path: Option<Utf8PathBuf>,
    fail: AtomicBool,
}

impl BlockingListStorage {
    fn new(gate: Arc<Gate>) -> Self {
        Self {
            inner: MemStorage::new(),
            gate,
            stat_gate: Arc::default(),
            stat_path: None,
            fail: AtomicBool::new(false),
        }
    }

    fn blocking_stat(gate: Arc<Gate>, stat_path: Utf8PathBuf) -> Self {
        Self {
            inner: MemStorage::new(),
            gate,
            stat_gate: Arc::default(),
            stat_path: Some(stat_path),
            fail: AtomicBool::new(false),
        }
    }

    fn arm_stat(&self) -> (Receiver<()>, Sender<()>) {
        self.stat_gate.arm()
    }
}

impl VaultStorage for BlockingListStorage {
    fn read(&self, path: &Utf8Path) -> std::io::Result<Vec<u8>> {
        self.inner.read(path)
    }

    fn write(&self, path: &Utf8Path, bytes: &[u8]) -> std::io::Result<Stat> {
        self.inner.write(path, bytes)
    }

    fn update(&self, path: &Utf8Path, merge: Merge<'_>) -> std::io::Result<()> {
        self.inner.update(path, merge)
    }

    fn append(&self, path: &Utf8Path, bytes: &[u8]) -> std::io::Result<()> {
        self.inner.append(path, bytes)
    }

    fn rename(&self, from: &Utf8Path, to: &Utf8Path) -> std::io::Result<()> {
        self.inner.rename(from, to)
    }

    fn rename_no_replace(&self, from: &Utf8Path, to: &Utf8Path) -> std::io::Result<()> {
        self.inner.rename_no_replace(from, to)
    }

    fn remove(&self, path: &Utf8Path) -> std::io::Result<()> {
        self.inner.remove(path)
    }

    fn list(&self, dir: &Utf8Path) -> std::io::Result<Vec<DirEntry>> {
        if self.fail.load(Ordering::Relaxed) {
            return Err(std::io::Error::new(
                std::io::ErrorKind::PermissionDenied,
                "catch-up list denied",
            ));
        }
        self.gate.traverse();
        self.inner.list(dir)
    }

    fn stat(&self, path: &Utf8Path) -> std::io::Result<Stat> {
        let blocked = self.stat_path.as_deref() == Some(path);
        if blocked {
            self.stat_gate.traverse();
        }
        self.inner.stat(path)
    }

    fn remove_empty_dir(&self, dir: &Utf8Path) -> std::io::Result<()> {
        self.inner.remove_empty_dir(dir)
    }
}

struct Bench {
    _dir: tempfile::TempDir,
    root: Utf8PathBuf,
    gate: Arc<Gate>,
    ws: Custody<Workspace>,
}

fn bench() -> Bench {
    let dir = tempfile::tempdir().expect("tempdir");
    let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("utf8");
    std::fs::write(root.join("nota.md"), "before\n").expect("seeds");

    let gate: Arc<Gate> = Arc::default();
    let mut formats = FormatRegistry::new();
    formats
        .register(Box::new(Slow(gate.clone())))
        .expect("no conflict");
    let mut ws = Workspace::new(&root, formats).expect("the vault opens");
    // La scansione iniziale passa dal parse: il cancello è ancora aperto.
    ws.reindex().expect("initial scan");

    Bench {
        _dir: dir,
        root,
        gate,
        ws: Custody::new("the test vault", ws),
    }
}

fn entry(ws: &Workspace, id: &DocId) -> VaultEntry {
    let IndexResult::Entries(page) = ws
        .query_index(IndexQuery::Entries {
            of_kind: None,
            within: None,
            page: None,
        })
        .expect("the kernel serves the index")
    else {
        panic!("expected the index");
    };
    page.items
        .into_iter()
        .find(|and| &and.id == id)
        .expect("the note is in the index")
}

/// **La proprietà.** Mentre il lotto legge e parsa un file cambiato, chi legge
/// entra nel workspace.
///
/// `try_read` e non `read`: un `read` che aspettasse renderebbe il test verde
/// anche col prestito esclusivo — aspetterebbe la fine del parse e poi
/// passerebbe. Ciò che si vuole sapere è se in *quel momento* il vault è
/// prendibile, e a quella domanda risponde solo la forma che non aspetta.
/// La si riprova entro una scadenza, sempre col lotto fermo al cancello: un
/// `fub-job-*` passa in un istante, il prestito esclusivo del lotto no.
#[test]
fn who_reads_enters_while_the_batch_reads_the_disk() {
    let bench = bench();
    std::fs::write(bench.root.join("nota.md"), "after\n").expect("external write");

    let (inside, via) = bench.gate.arm();
    let batch = {
        let (ws, path) = (bench.ws.clone(), bench.root.join("nota.md"));
        std::thread::spawn(move || {
            ExternalSync::new(ws).batch(&[ExternalChange::Touched(path)]);
        })
    };

    // Il parse è cominciato: da qui in poi il lotto sta facendo I/O.
    inside.recv().expect("the batch enters the parse");
    let read_result = super::try_read_within(&bench.ws, super::FREE_WITHIN);
    assert!(
        read_result.is_some(),
        "the workspace is not borrowable while the batch reads the disk: the \
         phase that reads and parses holds the exclusive borrow, and whoever \
         reads — search, panel drawing — waits for an I/O that does not concern \
         it (0024)"
    );
    // E non è un prestito vuoto: da lì si legge davvero.
    assert!(read_result
        .expect("the shared borrow is there")
        .render_preview(&DocId::new("nota.md"))
        .is_ok());
    via.send(()).expect("the batch can finish");
    batch.join().expect("the batch finishes");

    // E il lotto ha fatto il suo lavoro: il modello nuovo è dentro.
    assert_eq!(
        entry(&bench.ws.read().unwrap(), &DocId::new("nota.md")).fingerprint,
        Some(Revision::of("after\n")),
        "the batch read and parsed, but applied nothing"
    );
}

/// **La stessa proprietà comprende la camminata di apertura.**
///
/// Il supporto si ferma dentro `VaultStorage::list`, non dentro un formato:
/// quando il canale segnala l'ingresso, `catch_up` sta certamente scandendo il
/// vault e il prestito condiviso deve essere ancora disponibile.
#[test]
fn who_reads_enters_while_catch_up_scans_the_vault() {
    let dir = tempfile::tempdir().expect("tempdir");
    let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("utf8");
    let gate: Arc<Gate> = Arc::default();
    let storage = Arc::new(BlockingListStorage::new(Arc::clone(&gate)));
    storage
        .write(&root.join("nota.md"), b"before\n")
        .expect("seed");

    let mut formats = FormatRegistry::new();
    formats
        .register(Box::new(Slow(Arc::default())))
        .expect("no conflict");
    let mut ws = Workspace::on(
        &root,
        formats,
        storage.clone() as Arc<dyn VaultStorage>,
        MachineSettings::in_memory(),
    )
    .expect("the vault opens");
    ws.reindex().expect("initial scan");
    let ws = Custody::new("the catch-up vault", ws);

    storage
        .write(&root.join("nota.md"), b"after\n")
        .expect("external write");
    let (inside, via) = gate.arm();
    let catch_up = {
        let ws = ws.clone();
        std::thread::spawn(move || ExternalSync::new(ws).catch_up())
    };

    inside.recv().expect("catch-up enters VaultStorage::list");
    let read_result = super::try_read_within(&ws, super::FREE_WITHIN);
    assert!(
        read_result.is_some(),
        "the workspace is not borrowable while catch-up scans the vault"
    );
    assert!(read_result
        .expect("the shared borrow is there")
        .render_preview(&DocId::new("nota.md"))
        .is_ok());
    via.send(()).expect("the scan can finish");
    catch_up.join().expect("catch-up finishes");

    assert_eq!(
        entry(&ws.read().unwrap(), &DocId::new("nota.md")).fingerprint,
        Some(Revision::of("after\n")),
        "catch-up scanned the vault but applied nothing"
    );

    let failures = ws.read().unwrap().bus().subscribe();
    storage.fail.store(true, Ordering::Relaxed);
    ExternalSync::new(ws.clone()).catch_up();
    let status = match ws.read().unwrap().query_index(IndexQuery::VaultStatus) {
        Ok(IndexResult::VaultStatus(status)) => status,
        other => panic!("expected vault status, got {other:?}"),
    };
    assert_eq!(
        status.sync_failures, 1,
        "a failed catch-up scan must be observable in vault status"
    );
    assert_eq!(
        failures
            .try_iter()
            .filter(|notice| matches!(&notice.event, Event::Trouble { .. }))
            .count(),
        1,
        "one failed scan must be reported exactly once"
    );
}
#[derive(Clone, Copy, Debug)]
enum PartialSyncPath {
    Batch,
    CatchUp,
}

/// Un primo documento valido committa core e feed; il secondo, ordinato dopo,
/// fallisce sul testo UTF-8. Il feed già staged deve essere flushato una volta
/// senza coprire la diagnosi del file guasto.
#[test]
fn a_partial_watcher_apply_still_flushes_its_staged_feed() {
    const INDEX: &str = "test.watcher-partial-flush";

    for path in [PartialSyncPath::Batch, PartialSyncPath::CatchUp] {
        let dir = tempfile::tempdir().expect("tempdir");
        let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("utf8");
        let mut formats = FormatRegistry::new();
        formats
            .register(Box::new(Slow(Arc::default())))
            .expect("no conflict");
        let mut workspace = Workspace::new(&root, formats).expect("the vault opens");
        workspace.reindex().expect("initial empty scan");
        let workspace = Custody::new("the partial watcher vault", workspace);
        let feeds = Arc::new(AtomicUsize::new(0));
        let flushes = Arc::new(AtomicUsize::new(0));
        {
            let mut ws = workspace.write().expect("the vault is alive");
            ws.register_core_feature(INDEX, "Watcher partial flush probe")
                .expect("index owner declares");
            ws.register_index_provider(
                INDEX,
                Box::new(PartialBatchIndex {
                    workspace: workspace.clone(),
                    feeds: Arc::clone(&feeds),
                    flushes: Arc::clone(&flushes),
                }),
            )
            .expect("index provider registers");
        }

        // L'ordine lessicografico rende anche catch_up deterministico; batch
        // riceve esplicitamente lo stesso ordine valid-before-invalid.
        let good = root.join("a-good.md");
        let bad = root.join("z-bad.md");
        std::fs::write(&good, "indicizzabile\n").expect("valid external document");
        std::fs::write(&bad, [0xff]).expect("invalid UTF-8 external document");
        let events = workspace
            .read()
            .expect("the vault is alive")
            .bus()
            .subscribe();
        // A malformed document is a per-file warning, not a reason to stop
        // the watcher: future external changes must still be observed.
        workspace
            .read()
            .expect("the vault is alive")
            .watch_flag()
            .store(true, Ordering::SeqCst);

        let mut sync = ExternalSync::new(workspace.clone());
        match path {
            PartialSyncPath::Batch => sync.batch(&[
                ExternalChange::Touched(good.clone()),
                ExternalChange::Touched(bad),
            ]),
            PartialSyncPath::CatchUp => sync.catch_up(),
        }

        assert_eq!(
            entry(&workspace.read().unwrap(), &DocId::new("a-good.md")).fingerprint,
            Some(Revision::of("indicizzabile\n")),
            "{path:?} did not retain the successful prefix"
        );
        assert_eq!(
            feeds.load(Ordering::SeqCst),
            1,
            "{path:?} did not feed exactly the successful prefix"
        );
        assert_eq!(
            flushes.load(Ordering::SeqCst),
            1,
            "{path:?} skipped or repeated the staged flush after the later error"
        );

        let status = match workspace
            .read()
            .unwrap()
            .query_index(IndexQuery::VaultStatus)
        {
            Ok(IndexResult::VaultStatus(status)) => status,
            other => panic!("expected vault status, got {other:?}"),
        };
        assert!(
            status.watching,
            "{path:?} malformed input is a warning; watcher remains active"
        );
        assert_eq!(status.sync_failures, 1, "{path:?} lost the apply error");
        let original = status.last_sync_error.expect("the apply error is retained");
        assert!(
            original.to_lowercase().contains("utf-8"),
            "{path:?} replaced the original invalid UTF-8 error: {original}"
        );
        let trouble: Vec<_> = events
            .try_iter()
            .filter_map(|notice| match notice.event {
                Event::Trouble { error, .. } => Some(error.to_string()),
                _ => None,
            })
            .collect();

        assert_eq!(
            trouble.len(),
            1,
            "{path:?} must report only the original apply error: {trouble:?}"
        );
        assert!(
            trouble[0].to_lowercase().contains("utf-8"),
            "{path:?} reported a replacement error: {trouble:?}"
        );
    }
}
/// Un file che non si legge è un guasto **di quel percorso**: i file che nel
/// lotto vengono dopo si sincronizzano lo stesso. Prima il lotto si fermava al
/// primo errore, e la riconciliazione con lui (eventi persi, una cartella
/// portata nel vault): un solo file non UTF-8 lasciava fuori dall'anagrafe
/// tutto ciò che in ordine lo seguiva, fino alla riapertura.
#[test]
fn a_bad_file_does_not_hold_back_the_rest_of_the_batch() {
    #[derive(Clone, Copy, Debug)]
    enum Via {
        Files,
        Folder,
        CatchUp,
    }
    for via in [Via::Files, Via::Folder, Via::CatchUp] {
        let dir = tempfile::tempdir().expect("tempdir");
        let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("utf8");
        let mut formats = FormatRegistry::new();
        formats
            .register(Box::new(Slow(Arc::default())))
            .expect("no conflict");
        let mut workspace = Workspace::new(&root, formats).expect("the vault opens");
        workspace.reindex().expect("initial empty scan");
        let workspace = Custody::new("the stubborn file vault", workspace);
        workspace
            .read()
            .expect("the vault is alive")
            .watch_flag()
            .store(true, Ordering::SeqCst);

        let folder = root.join("cartella");
        std::fs::create_dir(&folder).expect("the folder arrives");
        let bad = folder.join("a-bad.md");
        let good = folder.join("z-good.md");
        std::fs::write(&bad, [0xff]).expect("invalid UTF-8 external document");
        std::fs::write(&good, "indicizzabile\n").expect("valid external document");

        let mut sync = ExternalSync::new(workspace.clone());
        match via {
            Via::Files => {
                sync.batch(&[ExternalChange::Touched(bad), ExternalChange::Touched(good)])
            }
            Via::Folder => sync.batch(&[ExternalChange::Touched(folder)]),
            Via::CatchUp => sync.catch_up(),
        }

        assert_eq!(
            entry(
                &workspace.read().unwrap(),
                &DocId::new("cartella/z-good.md")
            )
            .fingerprint,
            Some(Revision::of("indicizzabile\n")),
            "{via:?} dropped the file after the bad one"
        );
        let status = match workspace
            .read()
            .unwrap()
            .query_index(IndexQuery::VaultStatus)
        {
            Ok(IndexResult::VaultStatus(status)) => status,
            other => panic!("expected vault status, got {other:?}"),
        };
        assert!(status.watching, "{via:?} a bad file stopped the watcher");
        assert_eq!(status.sync_failures, 1, "{via:?} lost the bad file");
    }
}

#[test]
fn fatal_watcher_failure_is_reported_and_clears_status() {
    let bench = bench();
    bench
        .ws
        .read()
        .expect("the vault is alive")
        .watch_flag()
        .store(true, Ordering::SeqCst);
    let events = bench
        .ws
        .read()
        .expect("the vault is alive")
        .bus()
        .subscribe();

    ExternalSync::new(bench.ws.clone()).watch_died(vec!["watcher fatal".to_string()]);

    let status = match bench
        .ws
        .read()
        .expect("the vault is alive")
        .query_index(IndexQuery::VaultStatus)
    {
        Ok(IndexResult::VaultStatus(status)) => status,
        other => panic!("expected vault status, got {other:?}"),
    };
    assert!(
        !status.watching,
        "a fatal watcher failure must stop watching"
    );
    let troubles: Vec<_> = events
        .try_iter()
        .filter_map(|notice| match notice.event {
            Event::Trouble {
                severity, error, ..
            } => Some((severity, error.to_string())),
            _ => None,
        })
        .collect();
    assert_eq!(troubles.len(), 1, "fatal watcher failure is reported once");
    assert_eq!(troubles[0].0, fub_abi::Severity::Failure);
    assert!(troubles[0].1.contains("watcher fatal"));
}

/// Il ramo folder-only di `is_ignored` può chiedere uno `stat`: anche quel
/// preflight deve vivere interamente fuori da `Custody`, per `Touched` e
/// `Renamed`.
#[test]
fn watcher_ignore_preflight_releases_custody_before_folder_stat() {
    let dir = tempfile::tempdir().expect("tempdir");
    let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("utf8");
    let excluded = root.join("node_modules");
    let storage = Arc::new(BlockingListStorage::blocking_stat(
        Arc::default(),
        excluded.clone(),
    ));
    let ws = Workspace::on(
        &root,
        FormatRegistry::new(),
        storage.clone() as Arc<dyn VaultStorage>,
        MachineSettings::in_memory(),
    )
    .expect("the vault opens");
    let ws = Custody::new("the ignore-preflight vault", ws);

    for (kind, change) in [
        ("Touched", ExternalChange::Touched(excluded.clone())),
        (
            "Renamed",
            ExternalChange::Renamed {
                from: excluded.clone(),
                to: root.join("ordinary"),
            },
        ),
    ] {
        let (inside, via) = storage.arm_stat();
        let batch = {
            let ws = ws.clone();
            std::thread::spawn(move || ExternalSync::new(ws).batch(&[change]))
        };

        inside
            .recv()
            .expect("the ignore preflight enters VaultStorage::stat");
        let read = super::try_read_within(&ws, super::FREE_WITHIN);
        assert!(
            read.is_some(),
            "the {kind} ignore preflight kept the workspace read-locked"
        );
        drop(read);
        let write = super::try_write_within(&ws, super::FREE_WITHIN);
        assert!(
            write.is_some(),
            "the {kind} ignore preflight kept the workspace locked"
        );
        drop(write);

        via.send(()).expect("the stat preflight can finish");
        batch.join().expect("the watcher batch finishes");
    }
}

/// **Il fatto Renamed precede anche una scrittura che supera il suo feed.**
///
/// Il provider trattiene la callback con un canale mentre il core committa una
/// revisione più nuova sotto l'identità d'arrivo. Il completamento vecchio deve
/// recuperare frame e perdita senza applicare il proprio grafo sul modello
/// nuovo; il fatto di rename già accodato resta prima di quelli del rientro.
#[test]
fn a_completed_feed_does_not_announce_over_a_newer_write() {
    const INDEX: &str = "test.watcher-feed-reentry";

    let bench = bench();
    let gate = Arc::new(Gate::default());
    {
        let mut ws = bench.ws.write().expect("the vault is alive");
        ws.register_core_feature(INDEX, "Watcher feed reentry probe")
            .expect("index owner declares");
        ws.register_index_provider(
            INDEX,
            Box::new(ReentrantFeedIndex {
                gate: gate.clone(),
                lose_once: AtomicBool::new(true),
            }),
        )
        .expect("index provider registers");
    }

    let from_id = DocId::new("nota.md");
    let id = DocId::new("moved/nota.md");
    let from = bench.root.join(from_id.as_str());
    let to = bench.root.join(id.as_str());
    std::fs::create_dir_all(to.parent().expect("rename parent")).expect("rename directory");
    let events = bench
        .ws
        .read()
        .expect("the vault is alive")
        .bus()
        .subscribe();
    std::fs::rename(&from, &to).expect("external rename");
    let prepared = match bench
        .ws
        .read()
        .expect("the vault is alive")
        .plan_external_rename(&from, &to)
    {
        ExternalRenamePlan::Document(prepared) => prepared,
        _ => panic!("the known document has a staged rename"),
    };
    let parsed = prepared.invoke();
    let pending = bench
        .ws
        .write()
        .expect("the vault is alive")
        .prepare_external_document_rename(parsed)
        .expect("the parsed rename is valid")
        .expect("the feed is pending");

    let (inside, via) = gate.arm();
    let invoking = std::thread::spawn(move || pending.invoke());
    inside.recv().expect("the old feed entered the provider");

    let newer = {
        let prepared = bench
            .ws
            .write()
            .expect("the vault is alive")
            .prepare_document_write(&id, WriteBase::Dictated)
            .expect("the newer write prepares");
        let model = prepared
            .parse("from user\n")
            .expect("the newer source parses");
        bench
            .ws
            .write()
            .expect("the vault is alive")
            .commit_document_write(prepared, "from user\n", model, Ok(()))
            .expect("the newer write commits while the old provider is active")
    };

    via.send(()).expect("the old feed can finish");
    let completed = invoking.join().expect("the old feed returns");
    {
        let mut ws = bench.ws.write().expect("the vault is alive");
        assert!(
            matches!(ws.finish_external_document_rename(completed), Ok(false)),
            "the stale rename epilogue must be a no-op"
        );
    }

    let newer = newer.invoke_indexes();
    bench
        .ws
        .write()
        .expect("the vault is alive")
        .finalize_document_write(newer)
        .expect("the newer feed finalizes");

    let mut ws = bench.ws.write().expect("the vault is alive");
    assert!(
        !ws.documents().contains(&from_id),
        "the stale epilogue did not resurrect the source identity"
    );
    assert_eq!(
        entry(&ws, &id).fingerprint,
        Some(Revision::of("from user\n")),
        "the stale feed replaced the newer core revision"
    );
    ws.deactivate_plugin(INDEX)
        .expect("the stale owner restored the provider frame");
    let observed: Vec<_> = events
        .try_iter()
        .filter(|notice| {
            matches!(
                &notice.event,
                Event::DocumentRenamed { from, to } if *from == from_id && *to == id
            ) || matches!(
                &notice.event,
                Event::DocumentChanged { id: changed, .. } if *changed == id
            ) || matches!(
                &notice.event,
                Event::Trouble {
                    subject: Some(changed),
                    ..
                } if *changed == id
            )
        })
        .map(|notice| notice.event)
        .collect();
    assert_eq!(observed.len(), 3, "fact, loss and newer fact survive");
    assert!(matches!(observed[0], Event::DocumentRenamed { .. }));
    assert!(matches!(observed[1], Event::Trouble { .. }));
    assert!(matches!(observed[2], Event::DocumentChanged { .. }));
}

/// Un accoppiamento già provato dal watcher entra nel batch come `Renamed` e
/// migra l'identità una volta sola.
#[test]
fn an_explicit_rename_batch_migrates_identity_exactly_once() {
    let bench = bench();
    let from_id = DocId::new("nota.md");
    let to_id = DocId::new("spostata.md");
    let from = bench.root.join(from_id.as_str());
    let to = bench.root.join(to_id.as_str());
    {
        let mut ws = bench.ws.write().expect("the vault is alive");
        ws.save_draft(&from_id, "unsaved", None).expect("draft");
    }
    let events = bench.ws.read().unwrap().bus().subscribe();
    std::fs::rename(&from, &to).expect("external rename");

    ExternalSync::new(bench.ws.clone()).batch(&[ExternalChange::Renamed { from, to }]);

    let ws = bench.ws.read().expect("the vault is alive");
    let drafts = ws.drafts().expect("drafts");
    assert!(drafts
        .drafts
        .iter()
        .any(|draft| draft.doc == to_id && draft.text == "unsaved"));
    assert!(drafts.drafts.iter().all(|draft| draft.doc != from_id));
    let renamed = events
        .try_iter()
        .filter(|notice| {
            matches!(
                &notice.event,
                Event::DocumentRenamed { from, to }
                    if *from == from_id && *to == to_id
            )
        })
        .count();
    assert_eq!(renamed, 1);
}

/// Una rinomina che non si convalida degrada ai due path, come per un
/// allegato: la sorgente se n'è andata, la destinazione è quello che è. Prima
/// la rinomina si perdeva, e l'id vecchio restava in anagrafe — un fantasma
/// che nessuno poteva aprire — fino alla riapertura del vault.
#[test]
fn a_rename_that_cannot_be_verified_still_leaves_no_ghost() {
    // Rinominata due volte dentro lo stesso lotto: `b.md` non c'è più quando
    // la prima rinomina la cerca.
    let chain = bench();
    let a = chain.root.join("nota.md");
    let b = chain.root.join("b.md");
    let c = chain.root.join("c.md");
    std::fs::rename(&a, &b).expect("first external rename");
    std::fs::rename(&b, &c).expect("second external rename");
    ExternalSync::new(chain.ws.clone()).batch(&[
        ExternalChange::Renamed {
            from: a,
            to: b.clone(),
        },
        ExternalChange::Renamed { from: b, to: c },
    ]);
    assert_eq!(ids(&chain.ws), ["c.md"]);

    // Rinominata e riscritta in un testo che non si legge: la sorgente va
    // via, la destinazione resta fuori e il guasto si dice una volta.
    let unreadable = bench();
    unreadable
        .ws
        .read()
        .expect("the vault is alive")
        .watch_flag()
        .store(true, Ordering::SeqCst);
    let a = unreadable.root.join("nota.md");
    let b = unreadable.root.join("b.md");
    std::fs::rename(&a, &b).expect("external rename");
    std::fs::write(&b, [0xff]).expect("invalid UTF-8 external document");
    ExternalSync::new(unreadable.ws.clone()).batch(&[ExternalChange::Renamed { from: a, to: b }]);
    assert!(ids(&unreadable.ws).is_empty());
    let status = match unreadable
        .ws
        .read()
        .unwrap()
        .query_index(IndexQuery::VaultStatus)
    {
        Ok(IndexResult::VaultStatus(status)) => status,
        other => panic!("expected vault status, got {other:?}"),
    };
    assert!(status.watching, "an unreadable file stopped the watcher");
    assert_eq!(status.sync_failures, 1, "the failure was not said once");
}

/// Gli id in anagrafe, in ordine.
fn ids(ws: &Custody<Workspace>) -> Vec<String> {
    let IndexResult::Entries(page) = ws
        .read()
        .expect("the vault is alive")
        .query_index(IndexQuery::Entries {
            of_kind: None,
            within: None,
            page: None,
        })
        .expect("the kernel serves the index")
    else {
        panic!("expected the index");
    };
    let mut ids: Vec<String> = page.items.into_iter().map(|entry| entry.id.0).collect();
    ids.sort();
    ids
}

/// **Una cartella arriva dal rilevatore come un path solo.** Spostata dentro,
/// rinominata o portata via, i file che contiene non producono eventi propri:
/// il lotto li riallinea dalla cartella, invece di lasciare l'anagrafe ai path
/// vecchi fino alla riapertura. Un file che il lotto nomina anche da solo, o
/// che sta sotto due cartelle toccate, si applica una volta sola.
#[test]
fn a_folder_arrives_as_one_path_and_brings_its_files() {
    let bench = bench();
    let outside = tempfile::tempdir().expect("outside the vault");
    let outside = Utf8PathBuf::from_path_buf(outside.path().to_path_buf()).expect("utf8");
    let arriving = outside.join("Sub");
    std::fs::create_dir_all(arriving.join("Dentro")).expect("folders");
    std::fs::write(arriving.join("a.md"), "a\n").expect("note");
    std::fs::write(arriving.join("Dentro/b.md"), "b\n").expect("nested note");
    let mut sync = ExternalSync::new(bench.ws.clone());

    let moved_in = bench.root.join("Sub");
    std::fs::rename(&arriving, &moved_in).expect("moved in");
    sync.batch(&[
        ExternalChange::Touched(moved_in.clone()),
        ExternalChange::Touched(moved_in.join("Dentro")),
        ExternalChange::Touched(moved_in.join("a.md")),
    ]);
    assert_eq!(
        ids(&bench.ws),
        ["Sub/Dentro/b.md", "Sub/a.md", "nota.md"],
        "the files of a folder moved in are indexed"
    );

    let renamed = bench.root.join("Altra");
    std::fs::rename(&moved_in, &renamed).expect("renamed");
    sync.batch(&[ExternalChange::Renamed {
        from: moved_in,
        to: renamed.clone(),
    }]);
    assert_eq!(
        ids(&bench.ws),
        ["Altra/Dentro/b.md", "Altra/a.md", "nota.md"],
        "a renamed folder leaves no stale path and hides no new one"
    );

    std::fs::rename(&renamed, outside.join("Altra")).expect("moved out");
    sync.batch(&[ExternalChange::Touched(renamed)]);
    assert_eq!(
        ids(&bench.ws),
        ["nota.md"],
        "the files of a folder moved out leave the index"
    );
}

/// Un path senza `FormatProvider` attraversa le stesse tre fasi del documento:
/// lo `stat` avviene detached e la finalizzazione conserva l'anagrafe e gli
/// eventi di creazione, modifica, no-op e rimozione.
#[test]
fn a_providerless_entry_survives_the_watcher_batch() {
    let bench = bench();
    let path = bench.root.join("foto.png");
    let id = DocId::new("foto.png");
    let events = bench.ws.read().unwrap().bus().subscribe();
    let mut sync = ExternalSync::new(bench.ws.clone());

    std::fs::write(&path, b"one").expect("asset created");
    sync.batch(&[ExternalChange::Touched(path.clone())]);
    assert_eq!(entry(&bench.ws.read().unwrap(), &id).kind, EntryKind::Asset);
    assert_eq!(
        events
            .try_iter()
            .filter(|notice| matches!(
                &notice.event,
                Event::EntryChanged { id: changed, kind: EntryKind::Asset } if *changed == id
            ))
            .count(),
        1,
        "creation emits EntryChanged exactly once"
    );

    std::fs::write(&path, b"a longer asset").expect("asset changed");
    sync.batch(&[ExternalChange::Touched(path.clone())]);
    assert_eq!(
        entry(&bench.ws.read().unwrap(), &id).size,
        b"a longer asset".len() as u64
    );
    assert_eq!(
        events
            .try_iter()
            .filter(|notice| matches!(
                &notice.event,
                Event::EntryChanged { id: changed, kind: EntryKind::Asset } if *changed == id
            ))
            .count(),
        1,
        "a metadata change emits EntryChanged exactly once"
    );

    sync.batch(&[ExternalChange::Touched(path.clone())]);
    assert_eq!(
        events
            .try_iter()
            .filter(|notice| matches!(&notice.event, Event::EntryChanged { id: changed, .. } if *changed == id))
            .count(),
        0,
        "an unchanged entry is a no-op"
    );

    bench
        .ws
        .write()
        .unwrap()
        .set_icon(id.as_str(), Some("📌".into()))
        .expect("asset organization");
    let plugin_root = data_root(&bench.root).join("plugins").join("test.asset");
    let old_data = plugin_root.join(doc_data::path(&id, "thumbnail.bin"));
    std::fs::create_dir_all(old_data.parent().expect("data parent")).expect("data directory");
    std::fs::write(&old_data, b"preview").expect("asset side data");
    let renamed_path = bench.root.join("media/foto.png");
    let renamed_id = DocId::new("media/foto.png");
    std::fs::create_dir_all(renamed_path.parent().expect("asset parent")).expect("asset directory");
    std::fs::rename(&path, &renamed_path).expect("asset renamed");
    let prepared = match bench
        .ws
        .read()
        .unwrap()
        .plan_external_rename(&path, &renamed_path)
    {
        ExternalRenamePlan::Asset(prepared) => prepared,
        _ => panic!("the providerless rename has an asset plan"),
    };
    let renamed_bytes = b"bytes written after the rename plan";
    std::fs::write(&renamed_path, renamed_bytes).expect("asset changes after planning");
    let parsed = match prepared.invoke() {
        ParsedExternalRename::Asset(parsed) => parsed,
        _ => panic!("the stable destination remains an asset rename"),
    };
    let pending = bench
        .ws
        .write()
        .unwrap()
        .prepare_external_asset_rename(*parsed)
        .expect("the verified asset rename is current");
    let completed = pending.invoke();
    let result = bench
        .ws
        .write()
        .unwrap()
        .finish_external_asset_rename(completed);
    let Ok(rename_is_current) = result else {
        panic!("the token returns to its owner");
    };
    assert!(rename_is_current, "the asset rename remains current");

    let after_rename = entry(&bench.ws.read().unwrap(), &renamed_id);
    assert_eq!(after_rename.kind, EntryKind::Asset);
    assert_eq!(after_rename.size, renamed_bytes.len() as u64);
    assert_eq!(
        after_rename.fingerprint,
        Some(Revision::of_bytes(renamed_bytes)),
        "the destination fingerprint comes from the detached read, not the source entry"
    );
    let ws = bench.ws.read().unwrap();
    let IndexResult::Folders(folders) = ws
        .query_index(IndexQuery::Folders {
            under: None,
            page: None,
        })
        .expect("the folder index responds")
    else {
        panic!("expected folders");
    };
    assert!(
        folders.items.iter().any(|folder| folder.path == "media"),
        "the asset prepare records destination folders"
    );
    assert_eq!(
        ws.organization()
            .icons
            .get(renamed_id.as_str())
            .map(String::as_str),
        Some("📌"),
        "organization follows the asset identity"
    );
    drop(ws);
    let new_data = plugin_root.join(doc_data::path(&renamed_id, "thumbnail.bin"));
    assert_eq!(
        std::fs::read(&new_data).ok().as_deref(),
        Some(&b"preview"[..]),
        "per-document side data follows the asset identity"
    );
    assert!(!old_data.exists(), "the old side-data key is gone");
    let renamed_events: Vec<_> = events
        .try_iter()
        .filter(|notice| {
            matches!(
                &notice.event,
                Event::EntryRenamed {
                    from,
                    to,
                    kind: EntryKind::Asset
                } if *from == id && *to == renamed_id
            )
        })
        .collect();
    assert_eq!(
        renamed_events.len(),
        1,
        "an asset identity rename emits EntryRenamed exactly once"
    );

    std::fs::remove_file(&renamed_path).expect("asset removed");
    sync.batch(&[ExternalChange::Touched(renamed_path)]);
    assert_eq!(
        events
            .try_iter()
            .filter(|notice| matches!(
                &notice.event,
                Event::EntryRemoved { id: removed, kind: EntryKind::Asset } if *removed == renamed_id
            ))
            .count(),
        1,
        "removal emits EntryRemoved exactly once"
    );
}

/// Un errore della prepare non può lasciare il dispatch del watcher sospeso:
/// il lotto seguente deve rendere visibile il proprio evento.
#[test]
fn a_prepare_error_does_not_silence_the_next_watcher_batch() {
    const INDEX: &str = "test.watcher-prepare-error";

    let bench = bench();
    let from = bench.root.join("nota.md");
    let to = bench.root.join("spostata.md");
    {
        let mut ws = bench.ws.write().expect("the vault is alive");
        ws.register_core_feature(INDEX, "Watcher prepare error probe")
            .expect("index owner declares");
        ws.register_index_provider(
            INDEX,
            Box::new(PrepareErrorIndex {
                workspace: bench.ws.clone(),
                from: from.clone(),
                to: to.clone(),
                armed: AtomicBool::new(true),
            }),
        )
        .expect("prepare error index registers");
    }

    let trigger = bench.root.join("trigger.md");
    std::fs::write(&trigger, "trigger\n").expect("trigger write");
    let plan = bench
        .ws
        .read()
        .expect("the vault is alive")
        .plan_sync(&trigger)
        .expect("the trigger needs a feed");
    let parsed = plan.invoke();
    let pending = bench
        .ws
        .write()
        .expect("the vault is alive")
        .prepare_sync_path_prepared(&trigger, Some(parsed))
        .expect("the trigger prepare succeeds")
        .expect("the trigger feed is pending");

    std::fs::rename(&from, &to).expect("external document rename");
    let completed = pending.invoke();
    let result = bench
        .ws
        .write()
        .expect("the vault is alive")
        .finish_sync_path_prepared(completed);
    let Ok(true) = result else {
        panic!("the trigger feed finishes");
    };

    let events = bench
        .ws
        .read()
        .expect("the vault is alive")
        .bus()
        .subscribe();
    let asset = bench.root.join("after.png");
    let asset_id = DocId::new("after.png");
    std::fs::write(&asset, b"after").expect("second external write");
    ExternalSync::new(bench.ws.clone()).batch(&[ExternalChange::Touched(asset)]);

    assert!(
        events.try_iter().any(|notice| matches!(
            notice.event,
            Event::EntryChanged {
                id,
                kind: EntryKind::Asset
            } if id == asset_id
        )),
        "the prepare error left dispatch deferred and silenced the next batch"
    );
}

/// **Il `.gitignore` cambiato vale subito**: i file che riammette entrano con
/// lo stesso lotto, e quelli che esclude non entrano più.
#[test]
fn a_changed_gitignore_counts_from_its_own_batch() {
    let bench = bench();
    let rules = bench.root.join(".gitignore");
    let mut sync = ExternalSync::new(bench.ws.clone());

    std::fs::write(&rules, "bozza.md\n").expect("rules");
    std::fs::write(bench.root.join("bozza.md"), "a\n").expect("excluded note");
    sync.batch(&[
        ExternalChange::Touched(rules.clone()),
        ExternalChange::Touched(bench.root.join("bozza.md")),
    ]);
    assert_eq!(ids(&bench.ws), ["nota.md"], "an excluded note came in");

    std::fs::remove_file(&rules).expect("no more rules");
    sync.batch(&[ExternalChange::Touched(rules)]);
    assert_eq!(
        ids(&bench.ws),
        ["bozza.md", "nota.md"],
        "a readmitted note waits for the next opening"
    );
}

/// Un documento che non si legge ha solo la riga d'anagrafe: eliminato da
/// fuori, esce dall'albero come gli altri.
#[test]
fn an_unreadable_document_deleted_outside_leaves_the_tree() {
    let dir = tempfile::tempdir().expect("tempdir");
    let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("utf8");
    let broken = root.join("rotta.md");
    std::fs::write(&broken, [0xff, 0xfe, 0x00]).expect("not a text");
    let mut formats = FormatRegistry::new();
    formats
        .register(Box::new(Slow(Arc::default())))
        .expect("no conflict");
    let mut ws = Workspace::new(&root, formats).expect("the vault opens");
    ws.reindex().expect("initial scan");
    let events = ws.bus().subscribe();
    let ws = Custody::new("the test vault", ws);
    assert_eq!(ids(&ws), ["rotta.md"]);

    std::fs::remove_file(&broken).expect("deleted outside");
    ExternalSync::new(ws.clone()).batch(&[ExternalChange::Touched(broken)]);
    assert!(ids(&ws).is_empty(), "a ghost stays in the tree");
    assert!(events
        .try_iter()
        .any(|notice| matches!(&notice.event, Event::EntryRemoved { .. })));
}
