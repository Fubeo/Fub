//! **L'identità segue solo una rinomina esplicita.**
//!
//! Le notifiche `Touched` descrivono soltanto lo stato di un path. Anche quando
//! una rimozione e una creazione hanno gli stessi byte, il kernel non può
//! dedurne che siano lo stesso documento: bozza, organizzazione e dati
//! per-documento restano sotto la chiave precedente. La rotta esplicita di
//! rename, invece, migra quell'identità una volta sola.
//!
//! Il secondo presidio resta il difetto 0168: `rename_document` deve spostare i
//! dati prima del file, così un crash fra le due operazioni non lascia il file
//! al nome nuovo e i dati sotto quello vecchio.

use std::sync::Arc;

use camino::{Utf8Path, Utf8PathBuf};
use fub_abi::error::FormatError;
use fub_abi::event::{Event, Notice};
use fub_abi::format::{
    DocumentSource, FormatCapabilities, FormatDescriptor, ParseContext, RenderOptions,
};
use fub_abi::model::{DocId, DocumentModel};
use fub_abi::rules::doc_data;
use fub_abi::traits::{IndexQuery, IndexResult};
use fub_abi::FormatProvider;
use fub_kernel::storage::{DirEntry, FileIdentity, Merge, RootedFsStorage, Stat, VaultStorage};
use fub_kernel::{
    ExternalRenamePlan, FormatRegistry, JournalOp, KernelError, MachineSettings, Subscription,
    Workspace,
};

const PLUGIN: &str = "test.appiccicoso";

struct TxtProvider;

impl FormatProvider for TxtProvider {
    fn descriptor(&self) -> FormatDescriptor {
        FormatDescriptor::text("plain", "Testo semplice (test)", &["txt"])
    }
    fn capabilities(&self) -> FormatCapabilities {
        FormatCapabilities::default()
    }
    fn parse(
        &self,
        source: &DocumentSource,
        ctx: &ParseContext,
    ) -> Result<DocumentModel, FormatError> {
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

fn registry() -> FormatRegistry {
    let mut registry = FormatRegistry::new();
    registry
        .register(Box::new(TxtProvider))
        .expect("nessun conflitto");
    registry
}

struct Bench {
    _dir: tempfile::TempDir,
    root: Utf8PathBuf,
    ws: Workspace,
}

impl Bench {
    fn new() -> Self {
        let dir = tempfile::tempdir().expect("tempdir");
        let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("utf8");
        std::fs::write(root.join("a.txt"), "il contenuto che si sposta\n").expect("semina");
        let mut ws = Workspace::new(&root, registry()).expect("apertura");
        ws.reindex().expect("reindex");
        Bench {
            _dir: dir,
            root,
            ws,
        }
    }

    fn attach_data(&self, doc: &str) {
        let dir = self
            .ws
            .plugin_data_dir(PLUGIN)
            .expect("spazio dati")
            .join(doc_data::DOC_SPACE)
            .join(doc_data::encode(doc));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("annotazione"), format!("i dati di {doc}")).unwrap();
    }

    fn data_of(&self, doc: &str) -> Option<String> {
        let path = self
            .root
            .join(".fub/plugins")
            .join(PLUGIN)
            .join(doc_data::DOC_SPACE)
            .join(doc_data::encode(doc))
            .join("annotazione");
        std::fs::read_to_string(path).ok()
    }

    fn draft_of(&self, doc: &str) -> Option<String> {
        self.ws
            .drafts()
            .expect("bozze")
            .drafts
            .into_iter()
            .find(|b| b.doc.as_str() == doc)
            .map(|b| b.text)
    }
}

/// Gli avvisi arrivati sul bus da quando ci si è iscritti.
fn events(rx: &Subscription) -> Vec<Notice> {
    let mut seen = Vec::new();
    while let Ok(n) = rx.try_recv() {
        seen.push(n);
    }
    seen
}

/// Rimozione e creazione successiva con gli stessi byte sono due identità.
#[test]
fn same_bytes_remove_then_create_does_not_migrate_identity() {
    let mut b = Bench::new();
    b.ws.save_draft(&DocId::new("a.txt"), "e questo non l'ho salvato", None)
        .expect("bozza");
    b.ws.set_icon("a.txt", Some("📌".into())).expect("icona");
    b.attach_data("a.txt");

    let bytes = std::fs::read(b.root.join("a.txt")).expect("contenuto");
    std::fs::remove_file(b.root.join("a.txt")).expect("rimozione");
    b.ws.sync_path(&b.root.join("a.txt"))
        .expect("il path è sparito");
    std::fs::write(b.root.join("b.txt"), bytes).expect("creazione successiva");
    b.ws.sync_path(&b.root.join("b.txt"))
        .expect("il nuovo path compare");

    assert!(b.draft_of("b.txt").is_none());
    assert_eq!(
        b.draft_of("a.txt").as_deref(),
        Some("e questo non l'ho salvato")
    );
    assert!(b.data_of("b.txt").is_none());
    assert_eq!(b.data_of("a.txt").as_deref(), Some("i dati di a.txt"));
    assert!(!b.ws.organization().icons.contains_key("b.txt"));
    assert_eq!(
        b.ws.organization().icons.get("a.txt").map(String::as_str),
        Some("📌")
    );
}

/// La rotta `Renamed` del watcher conserva l'identità senza eseguire le fasi
/// detached sotto il workspace.
#[test]
fn a_watcher_rename_carries_identity_once() {
    let mut b = Bench::new();
    b.ws.save_draft(&DocId::new("a.txt"), "testo non salvato", None)
        .expect("bozza");
    b.ws.set_icon("a.txt", Some("📌".into())).expect("icona");
    b.attach_data("a.txt");
    b.ws.set_active_document(Some(DocId::new("a.txt")));
    let rx = b.ws.bus().subscribe();
    let to = b.root.join("nested/b.txt");
    std::fs::create_dir_all(to.parent().expect("cartella destinazione")).expect("cartella");
    std::fs::rename(b.root.join("a.txt"), &to).expect("rinomina sul disco");
    let prepared = match b.ws.plan_external_rename(&b.root.join("a.txt"), &to) {
        ExternalRenamePlan::Document(plan) => plan,
        _ => panic!("la rinomina documento nota deve avere la rotta staged"),
    };
    let parsed = prepared.invoke();
    let pending =
        b.ws.prepare_external_document_rename(parsed)
            .expect("prepare")
            .expect("fotografia corrente");
    let completed = pending.invoke();

    let other_dir = tempfile::tempdir().expect("secondo tempdir");
    let other_root =
        Utf8PathBuf::from_path_buf(other_dir.path().to_path_buf()).expect("seconda radice utf8");
    let mut other = Workspace::new(&other_root, registry()).expect("secondo workspace");
    let completed = match other.finish_external_document_rename(completed) {
        Err(failure) => {
            let (_error, completed) = *failure;
            completed
        }
        Ok(outcome) => panic!("il workspace sbagliato ha consumato il token: {outcome}"),
    };
    let result = b.ws.finish_external_document_rename(completed);
    let Ok(rename_is_current) = result else {
        panic!("il proprietario recupera il token");
    };
    assert!(rename_is_current, "la fotografia resta corrente");

    let renamed = DocId::new("nested/b.txt");
    assert!(!b.ws.documents().contains(&DocId::new("a.txt")));
    assert!(b.ws.documents().contains(&renamed));
    assert_eq!(
        b.draft_of(renamed.as_str()).as_deref(),
        Some("testo non salvato")
    );
    assert!(b.draft_of("a.txt").is_none());
    assert_eq!(
        b.data_of(renamed.as_str()).as_deref(),
        Some("i dati di a.txt")
    );
    assert!(b.data_of("a.txt").is_none());
    assert_eq!(
        b.ws.organization()
            .icons
            .get(renamed.as_str())
            .map(String::as_str),
        Some("📌")
    );
    assert!(
        !b.ws.organization().icons.contains_key("a.txt"),
        "l'organizzazione non conserva la chiave vecchia"
    );
    assert_eq!(
        b.ws.active_document().as_ref().map(DocId::as_str),
        Some("nested/b.txt")
    );
    let IndexResult::Folders(folders) =
        b.ws.query_index(IndexQuery::Folders {
            under: None,
            page: None,
        })
        .expect("indice cartelle")
    else {
        panic!("risposta cartelle");
    };
    assert!(
        folders.items.iter().any(|folder| folder.path == "nested"),
        "la prepare registra la cartella d'arrivo"
    );

    let seen = events(&rx);
    assert_eq!(
        seen.iter()
            .filter(|notice| matches!(&notice.event, Event::DocumentRenamed { .. }))
            .count(),
        1,
        "DocumentRenamed esce una volta: {seen:?}"
    );
    assert_eq!(
        seen.iter()
            .filter(|notice| matches!(&notice.event, Event::IndexUpdated))
            .count(),
        1,
        "IndexUpdated esce una volta: {seen:?}"
    );
    assert!(
        seen.iter().all(|notice| !matches!(
            &notice.event,
            Event::DocumentRemoved { .. } | Event::DocumentChanged { .. }
        )),
        "nessun evento remove/change duplicato: {seen:?}"
    );
}

/// Anche attraverso le fasi detached di due lotti, gli stessi byte non
/// trasformano due `Touched` in una rinomina.
#[test]
fn same_bytes_in_two_watcher_windows_do_not_migrate_identity() {
    let mut b = Bench::new();
    b.ws.save_draft(&DocId::new("a.txt"), "e questo non l'ho salvato", None)
        .expect("bozza");
    b.attach_data("a.txt");
    let rx = b.ws.bus().subscribe();

    let bytes = std::fs::read(b.root.join("a.txt")).expect("contenuto");
    std::fs::remove_file(b.root.join("a.txt")).expect("rimozione");
    let plan =
        b.ws.plan_sync(&b.root.join("a.txt"))
            .expect("piano di rimozione")
            .invoke();
    b.ws.sync_path_prepared(&b.root.join("a.txt"), Some(plan))
        .expect("primo lotto");

    std::fs::write(b.root.join("b.txt"), bytes).expect("creazione");
    let plan =
        b.ws.plan_sync(&b.root.join("b.txt"))
            .expect("piano di creazione")
            .invoke();
    b.ws.sync_path_prepared(&b.root.join("b.txt"), Some(plan))
        .expect("secondo lotto");

    assert!(b.draft_of("b.txt").is_none());
    assert_eq!(
        b.draft_of("a.txt").as_deref(),
        Some("e questo non l'ho salvato")
    );
    assert!(b.data_of("b.txt").is_none());
    assert_eq!(b.data_of("a.txt").as_deref(), Some("i dati di a.txt"));
    assert!(events(&rx)
        .iter()
        .all(|notice| !matches!(&notice.event, Event::DocumentRenamed { .. })));
}

/// Più rimozioni e creazioni nello stesso scenario non si accoppiano per
/// contenuto: senza un fatto di rename ogni nuova chiave resta nuova.
#[test]
fn multiple_same_bytes_pairs_do_not_migrate_without_explicit_renames() {
    let dir = tempfile::tempdir().expect("tempdir");
    let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("utf8");
    std::fs::write(root.join("a.txt"), "contenuto a\n").unwrap();
    std::fs::write(root.join("b.txt"), "contenuto b\n").unwrap();
    let mut ws = Workspace::new(&root, registry()).expect("apertura");
    ws.reindex().expect("reindex");
    ws.save_draft(&DocId::new("a.txt"), "bozza a", None)
        .expect("bozza a");
    ws.save_draft(&DocId::new("b.txt"), "bozza b", None)
        .expect("bozza b");

    std::fs::remove_file(root.join("a.txt")).unwrap();
    std::fs::remove_file(root.join("b.txt")).unwrap();
    ws.sync_path(&root.join("a.txt")).expect("a sparisce");
    ws.sync_path(&root.join("b.txt")).expect("b sparisce");
    std::fs::write(root.join("c.txt"), "contenuto a\n").unwrap();
    std::fs::write(root.join("d.txt"), "contenuto b\n").unwrap();
    ws.sync_path(&root.join("c.txt")).expect("c compare");
    ws.sync_path(&root.join("d.txt")).expect("d compare");

    let drafts = ws.drafts().expect("bozze");
    let of = |doc: &str| {
        drafts
            .drafts
            .iter()
            .find(|draft| draft.doc.as_str() == doc)
            .map(|draft| draft.text.as_str())
    };
    assert_eq!(of("a.txt"), Some("bozza a"));
    assert_eq!(of("b.txt"), Some("bozza b"));
    assert_eq!(of("c.txt"), None);
    assert_eq!(of("d.txt"), None);
}

/// Una destinazione già viva non è una rinomina (0135): i dati di chi sparisce
/// non si scrivono sopra quelli di chi c'è.
#[test]
fn a_destination_live_not_is_overwrites() {
    let dir = tempfile::tempdir().expect("tempdir");
    let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("utf8");
    std::fs::write(root.join("a.txt"), "aaa\n").unwrap();
    std::fs::write(root.join("b.txt"), "bbb\n").unwrap();
    let mut ws = Workspace::new(&root, registry()).expect("apertura");
    ws.reindex().expect("reindex");
    ws.save_draft(&DocId::new("a.txt"), "bozza di a", None)
        .expect("bozza a");
    ws.save_draft(&DocId::new("b.txt"), "bozza di b", None)
        .expect("bozza b");

    std::fs::remove_file(root.join("a.txt")).unwrap();
    ws.sync_path(&root.join("a.txt")).expect("a sparisce");
    // `b` è già in anagrafe: anche se i byte coincidessero, non è una rinomina.
    std::fs::write(root.join("b.txt"), "aaa\n").unwrap();
    ws.sync_path(&root.join("b.txt")).expect("b toccato");

    let drafts = ws.drafts().expect("bozze");
    let of = |doc: &str| {
        drafts
            .drafts
            .iter()
            .find(|d| d.doc.as_str() == doc)
            .map(|d| d.text.as_str())
    };
    assert_eq!(of("b.txt"), Some("bozza di b"), "la bozza di b resta di b");
    assert_eq!(
        of("a.txt"),
        Some("bozza di a"),
        "la destinazione viva non mangia la bozza di a: a è sparita dal disco \
         e la bozza resta orfana sul suo nome"
    );
}

/// Un arrivo con impronta diversa non consuma il posto: non è quella rinomina.
#[test]
fn a_arrival_with_another_fingerprint_not_pairs() {
    let mut b = Bench::new();
    b.ws.save_draft(&DocId::new("a.txt"), "bozza di a", None)
        .expect("bozza");
    b.attach_data("a.txt");

    std::fs::remove_file(b.root.join("a.txt")).unwrap();
    b.ws.sync_path(&b.root.join("a.txt")).expect("a sparisce");
    std::fs::write(b.root.join("c.txt"), "tutt'altra cosa\n").unwrap();
    b.ws.sync_path(&b.root.join("c.txt")).expect("c compare");

    assert!(
        b.draft_of("c.txt").is_none(),
        "un contenuto diverso non eredita la bozza"
    );
    assert_eq!(
        b.data_of("a.txt").as_deref(),
        Some("i dati di a.txt"),
        "i dati restano sotto la chiave vecchia: non si è accoppiato"
    );
}

/// Il supporto verifica **nell'istante del rename del file** che i dati siano
/// già sotto la chiave nuova (difetto 0168).
struct Order {
    inner: RootedFsStorage,
    doc_from: Utf8PathBuf,
    data_from: Utf8PathBuf,
    data_to: Utf8PathBuf,
    fail_document_rename: bool,
    fail_journal_append: bool,
}

impl VaultStorage for Order {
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
        if self.fail_journal_append && path.file_name() == Some("journal.jsonl") {
            return Err(std::io::Error::new(
                std::io::ErrorKind::PermissionDenied,
                "guasto forzato del registro",
            ));
        }
        self.inner.append(path, bytes)
    }
    fn rename(&self, from: &Utf8Path, to: &Utf8Path) -> std::io::Result<()> {
        self.inner.rename(from, to)
    }
    fn rename_no_replace(&self, from: &Utf8Path, to: &Utf8Path) -> std::io::Result<()> {
        if from == self.doc_from {
            assert!(
                self.inner.exists(&self.data_to),
                "i dati per-documento devono già essere sotto la chiave nuova \
                 quando il file si muove (0168)"
            );
            assert!(
                !self.inner.exists(&self.data_from),
                "e non devono più stare sotto la chiave vecchia"
            );
            if self.fail_document_rename {
                return Err(std::io::Error::new(
                    std::io::ErrorKind::PermissionDenied,
                    "guasto forzato del rename",
                ));
            }
        }
        self.inner.rename_no_replace(from, to)
    }
    fn remove(&self, path: &Utf8Path) -> std::io::Result<()> {
        self.inner.remove(path)
    }
    fn list(&self, dir: &Utf8Path) -> std::io::Result<Vec<DirEntry>> {
        self.inner.list(dir)
    }
    fn stat(&self, path: &Utf8Path) -> std::io::Result<Stat> {
        self.inner.stat(path)
    }
    fn file_identity(&self, path: &Utf8Path) -> std::io::Result<Option<FileIdentity>> {
        self.inner.file_identity(path)
    }
    fn remove_empty_dir(&self, dir: &Utf8Path) -> std::io::Result<()> {
        self.inner.remove_empty_dir(dir)
    }
}

struct InternalRenameFixture {
    _dir: tempfile::TempDir,
    root: Utf8PathBuf,
    ws: Workspace,
    data_from: Utf8PathBuf,
    data_to: Utf8PathBuf,
}

fn internal_rename_fixture(
    fail_document_rename: bool,
    fail_journal_append: bool,
) -> InternalRenameFixture {
    let dir = tempfile::tempdir().expect("tempdir");
    let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("utf8");
    std::fs::write(root.join("a.txt"), "il contenuto\n").unwrap();

    // Lo spazio dati autorevole (§31.8): è lì che la rinomina interna deve
    // migrare i dati del documento, non nella cache derivata.
    let data_from = root
        .join(".fub/plugins")
        .join(PLUGIN)
        .join(doc_data::DOC_SPACE)
        .join(doc_data::encode("a.txt"));
    let data_to = root
        .join(".fub/plugins")
        .join(PLUGIN)
        .join(doc_data::DOC_SPACE)
        .join(doc_data::encode("b.txt"));
    let support = Arc::new(Order {
        inner: RootedFsStorage::open(&root).expect("supporto ancorato"),
        doc_from: root.join("a.txt"),
        data_from: data_from.clone(),
        data_to: data_to.clone(),
        fail_document_rename,
        fail_journal_append,
    });
    let mut ws =
        Workspace::on(&root, registry(), support, MachineSettings::in_memory()).expect("apertura");
    ws.reindex().expect("reindex");
    std::fs::create_dir_all(&data_from).unwrap();
    std::fs::write(data_from.join("annotazione"), "i dati di a.txt").unwrap();
    InternalRenameFixture {
        _dir: dir,
        root,
        ws,
        data_from,
        data_to,
    }
}

#[test]
fn the_internal_rename_migrates_data_before_moving_the_file() {
    let mut fixture = internal_rename_fixture(false, false);

    fixture
        .ws
        .rename_document(&DocId::new("a.txt"), &DocId::new("b.txt"))
        .expect("rinomina");

    assert_eq!(
        std::fs::read_to_string(fixture.data_to.join("annotazione"))
            .ok()
            .as_deref(),
        Some("i dati di a.txt")
    );
    assert!(!fixture.data_from.exists(), "la chiave vecchia è vuota");
}

#[test]
fn a_failed_file_move_rolls_side_data_back_without_a_rename_fact() {
    let mut fixture = internal_rename_fixture(true, false);
    let rx = fixture.ws.bus().subscribe();

    assert!(fixture
        .ws
        .rename_document(&DocId::new("a.txt"), &DocId::new("b.txt"))
        .is_err());

    assert!(fixture.root.join("a.txt").exists());
    assert!(!fixture.root.join("b.txt").exists());
    assert_eq!(
        std::fs::read_to_string(fixture.data_from.join("annotazione"))
            .ok()
            .as_deref(),
        Some("i dati di a.txt")
    );
    assert!(!fixture.data_to.exists());
    assert!(events(&rx)
        .iter()
        .all(|notice| !matches!(notice.event, Event::DocumentRenamed { .. })));
}

#[test]
fn a_failed_journal_append_does_not_roll_back_or_duplicate_the_rename() {
    let mut fixture = internal_rename_fixture(false, true);
    let rx = fixture.ws.bus().subscribe();

    fixture
        .ws
        .rename_document(&DocId::new("a.txt"), &DocId::new("b.txt"))
        .expect("la rinomina riuscita non dipende dal registro");

    assert!(!fixture.root.join("a.txt").exists());
    assert!(fixture.root.join("b.txt").exists());
    assert!(
        fixture
            .ws
            .journal()
            .expect("lettura registro")
            .records
            .iter()
            .all(|record| !matches!(record.op, JournalOp::Renamed { .. })),
        "un append fallito non fabbrica un fatto"
    );
    let seen = events(&rx);
    assert_eq!(
        seen.iter()
            .filter(|notice| matches!(notice.event, Event::Trouble { .. }))
            .count(),
        1,
        "il guasto del registro viene riportato una volta: {seen:?}"
    );
    assert_eq!(
        seen.iter()
            .filter(|notice| matches!(notice.event, Event::DocumentRenamed { .. }))
            .count(),
        1,
        "la rinomina riuscita resta un solo evento: {seen:?}"
    );
}

/// Un file toccato senza cambiarlo ha solo una data nuova: è lo stesso
/// contenuto, e la rinomina riesce.
#[test]
fn a_touched_source_is_still_the_same_document() {
    let mut fixture = internal_rename_fixture(false, false);
    std::fs::File::options()
        .write(true)
        .open(fixture.root.join("a.txt"))
        .and_then(|file| {
            file.set_modified(std::time::UNIX_EPOCH + std::time::Duration::from_secs(1_000_000))
        })
        .expect("la data cambia");

    fixture
        .ws
        .rename_document(&DocId::new("a.txt"), &DocId::new("b.txt"))
        .expect("la rinomina esplicita di un file toccato");
    let prepared = fixture
        .ws
        .prepare_explicit_rename(&DocId::new("b.txt"), &DocId::new("c.txt"))
        .expect("prepare")
        .expect("documento");
    std::fs::File::options()
        .write(true)
        .open(fixture.root.join("b.txt"))
        .and_then(|file| {
            file.set_modified(std::time::UNIX_EPOCH + std::time::Duration::from_secs(2_000_000))
        })
        .expect("la data cambia");
    let parsed = prepared.invoke().expect("invoke detached");
    assert!(
        fixture.ws.commit_explicit_rename(parsed).is_ok(),
        "la sola data ha fermato la rinomina"
    );
    assert!(fixture.root.join("c.txt").exists());
}

#[test]
fn a_stale_commit_rolls_the_invoked_move_back_without_a_rename_fact() {
    let mut fixture = internal_rename_fixture(false, false);
    let prepared = fixture
        .ws
        .prepare_explicit_rename(&DocId::new("a.txt"), &DocId::new("b.txt"))
        .expect("prepare")
        .expect("documento");
    let parsed = prepared.invoke().expect("invoke detached");
    fixture
        .ws
        .sync_path(&fixture.root.join("a.txt"))
        .expect("il core cambia dopo l'invoke");
    let rx = fixture.ws.bus().subscribe();

    let parsed = match fixture.ws.commit_explicit_rename(parsed) {
        Err(failure) => {
            let (_error, parsed) = *failure;
            parsed
        }
        Ok(_) => panic!("la fotografia stale non può essere committata"),
    };
    parsed.rollback().expect("rollback detached");

    assert!(fixture.root.join("a.txt").exists());
    assert!(!fixture.root.join("b.txt").exists());
    assert_eq!(
        std::fs::read_to_string(fixture.data_from.join("annotazione"))
            .ok()
            .as_deref(),
        Some("i dati di a.txt")
    );
    assert!(!fixture.data_to.exists());
    assert!(events(&rx)
        .iter()
        .all(|notice| !matches!(notice.event, Event::DocumentRenamed { .. })));
}

/// **Il rollback di una rinomina non porta una bozza sotto il nome sbagliato.**
/// La sorgente non aveva una bozza e la destinazione sì: la mossa in avanti non
/// sposta niente, quella al contrario non deve prendere la bozza della
/// destinazione. Con entrambe, ognuna resta del proprio documento.
#[test]
fn a_rolled_back_rename_keeps_every_draft_with_its_own_note() {
    for source_has_draft in [false, true] {
        let mut fixture = internal_rename_fixture(false, false);
        let from = DocId::new("a.txt");
        let to = DocId::new("b.txt");
        fixture
            .ws
            .save_draft(&to, "bozza di b", None)
            .expect("draft of the destination");
        if source_has_draft {
            fixture
                .ws
                .save_draft(&from, "bozza di a", None)
                .expect("draft of the source");
        }
        let prepared = fixture
            .ws
            .prepare_explicit_rename(&from, &to)
            .expect("prepare")
            .expect("documento");
        let parsed = prepared.invoke().expect("invoke detached");
        fixture
            .ws
            .sync_path(&fixture.root.join("a.txt"))
            .expect("il core cambia dopo l'invoke");
        let parsed = match fixture.ws.commit_explicit_rename(parsed) {
            Err(failure) => failure.1,
            Ok(_) => panic!("la fotografia stale non può essere committata"),
        };
        parsed.rollback().expect("rollback detached");

        let drafts = fixture.ws.drafts().expect("drafts").drafts;
        let text_of = |doc: &DocId| {
            drafts
                .iter()
                .find(|draft| draft.doc == *doc)
                .map(|draft| draft.text.clone())
        };
        assert_eq!(text_of(&to).as_deref(), Some("bozza di b"), "{drafts:?}");
        assert_eq!(
            text_of(&from).as_deref(),
            source_has_draft.then_some("bozza di a"),
            "{drafts:?}"
        );
        assert_eq!(
            drafts.len(),
            1 + usize::from(source_has_draft),
            "{drafts:?}"
        );
    }
}

#[test]
fn a_replaced_same_bytes_destination_makes_rollback_stale_without_a_rename_fact() {
    let mut fixture = internal_rename_fixture(false, false);
    let prepared = fixture
        .ws
        .prepare_explicit_rename(&DocId::new("a.txt"), &DocId::new("b.txt"))
        .expect("prepare")
        .expect("documento");
    let parsed = prepared.invoke().expect("invoke detached");
    fixture
        .ws
        .sync_path(&fixture.root.join("a.txt"))
        .expect("il core cambia dopo l'invoke");
    let replacement = fixture.root.join("replacement.txt");
    std::fs::write(&replacement, "il contenuto\n").expect("sostituto con gli stessi byte");
    std::fs::remove_file(fixture.root.join("b.txt")).expect("destinazione invocata");
    std::fs::rename(&replacement, fixture.root.join("b.txt")).expect("sostituzione");
    let rx = fixture.ws.bus().subscribe();

    let parsed = match fixture.ws.commit_explicit_rename(parsed) {
        Err(failure) => {
            let (_error, parsed) = *failure;
            parsed
        }
        Ok(_) => panic!("la fotografia stale non può essere committata"),
    };
    let error = parsed
        .rollback()
        .expect_err("il sostituto non appartiene al token");

    assert!(matches!(error, KernelError::Stale(_)), "{error:?}");
    assert!(
        !fixture.root.join("a.txt").exists(),
        "il nome originale resta libero"
    );
    assert_eq!(
        std::fs::read_to_string(fixture.root.join("b.txt")).expect("destinazione corrente"),
        "il contenuto\n",
        "la destinazione corrente resta intatta"
    );
    assert!(
        fixture
            .ws
            .journal()
            .expect("lettura registro")
            .records
            .iter()
            .all(|record| !matches!(record.op, JournalOp::Renamed { .. })),
        "il rollback rifiutato non fabbrica un fatto"
    );
    assert!(events(&rx)
        .iter()
        .all(|notice| !matches!(notice.event, Event::DocumentRenamed { .. })));
}

#[test]
fn a_stale_asset_commit_rolls_the_exact_move_back_without_a_rename_fact() {
    let dir = tempfile::tempdir().expect("tempdir");
    let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("utf8");
    std::fs::write(root.join("photo.png"), b"PNG").expect("seed asset");
    let mut ws = Workspace::new(&root, registry()).expect("workspace");
    ws.register_core_feature(PLUGIN, "Asset rename rollback")
        .expect("asset state owner");
    ws.reindex().expect("asset indexed");
    ws.set_icon("photo.png", Some("pin".into()))
        .expect("asset icon");
    let plugin_root = ws.plugin_data_dir(PLUGIN).expect("plugin data");
    let data_from = plugin_root
        .join(doc_data::DOC_SPACE)
        .join(doc_data::encode("photo.png"))
        .join("thumbnail");
    let data_to = plugin_root
        .join(doc_data::DOC_SPACE)
        .join(doc_data::encode("media/photo.png"))
        .join("thumbnail");
    std::fs::create_dir_all(data_from.parent().expect("asset data parent"))
        .expect("asset data directory");
    std::fs::write(&data_from, b"preview").expect("asset data");
    let prepared = ws
        .prepare_explicit_asset_rename(&DocId::new("photo.png"), &DocId::new("media/photo.png"))
        .expect("prepare")
        .expect("asset");
    let moved = prepared.invoke().expect("move detached");
    ws.sync_path(&root.join("media/photo.png"))
        .expect("the core changes after the move");
    let rx = ws.bus().subscribe();

    let moved = match ws.commit_explicit_asset_rename(moved) {
        Err(failure) => {
            let (error, moved) = *failure;
            assert!(matches!(error, KernelError::Stale(_)), "{error:?}");
            moved
        }
        Ok(_) => panic!("the stale asset snapshot cannot commit"),
    };
    moved.rollback().expect("exact rollback detached");

    assert_eq!(std::fs::read(root.join("photo.png")).unwrap(), b"PNG");
    assert!(!root.join("media/photo.png").exists());
    assert_eq!(
        ws.organization().icons.get("photo.png").map(String::as_str),
        Some("pin")
    );
    assert!(!ws.organization().icons.contains_key("media/photo.png"));
    assert_eq!(std::fs::read(&data_from).unwrap(), b"preview");
    assert!(!data_to.exists());
    assert!(
        events(&rx)
            .iter()
            .all(|notice| !matches!(notice.event, Event::EntryRenamed { .. })),
        "a stale commit is not an asset rename fact"
    );
    assert!(
        ws.journal()
            .expect("journal")
            .records
            .iter()
            .all(|record| !matches!(record.op, JournalOp::Renamed { .. })),
        "a stale asset commit is not journaled"
    );
}
