//! **Un nome legale resta usabile fino all'ultimo byte.**
//!
//! Un file col nome di 255 byte si apre e si legge come ogni altro. Fub però
//! compone altri nomi dal suo — il temporaneo della scrittura, il lock, il
//! record del cestino, la voce timbrata — e quelli passavano il limite del
//! filesystem: la nota si apriva e non si salvava, non si spostava e non si
//! cestinava. Lo stesso valeva per lo spazio di un componente, che ha per nome
//! il path intero della nota.

use std::sync::Arc;

use camino::Utf8PathBuf;
use fub_abi::edit::WriteBase;
use fub_abi::model::DocId;
use fub_kernel::{FormatRegistry, MachineSettings, RootedFsStorage, VaultStorage, Workspace};
use fub_testkit::{restore_document, SampleText};

struct Fixture {
    _dir: tempfile::TempDir,
    root: Utf8PathBuf,
}

impl Fixture {
    fn new() -> Self {
        let dir = tempfile::tempdir().expect("tempdir");
        let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("utf8");
        Fixture { _dir: dir, root }
    }

    fn put(&self, rel: &str, body: &[u8]) {
        let path = self.root.join(rel);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, body).unwrap();
    }

    fn read(&self, id: &DocId) -> String {
        std::fs::read_to_string(self.root.join(id.as_str())).unwrap()
    }

    fn workspace(&self) -> Workspace {
        let mut registry = FormatRegistry::new();
        registry
            .register(SampleText::by_extension("md").boxed())
            .expect("no extension conflict");
        let storage: Arc<dyn VaultStorage> =
            Arc::new(RootedFsStorage::open(&self.root).expect("the root opens"));
        let mut ws = Workspace::on(&self.root, registry, storage, MachineSettings::in_memory())
            .expect("the vault opens");
        ws.reindex().expect("reindex");
        ws
    }
}

/// Un nome di 255 byte che finisce per `tail`.
fn longest(tail: &str) -> String {
    format!("{}{tail}", "a".repeat(255 - tail.len()))
}

#[test]
fn a_note_with_the_longest_name_is_saved_and_moved() {
    let fx = Fixture::new();
    let id = DocId::new(format!("Note/{}", longest("1.md")));
    fx.put(id.as_str(), b"prima");
    let mut ws = fx.workspace();
    let base = ws.document_revision(&id).expect("revision");

    ws.write_document(&id, "dopo", WriteBase::DescendsFrom(base))
        .expect("save");
    assert_eq!(fx.read(&id), "dopo");

    let to = DocId::new(format!("Archivio/{}", longest("2.md")));
    ws.rename_document(&id, &to).expect("move");
    assert_eq!(fx.read(&to), "dopo");
    assert!(!fx.root.join(id.as_str()).exists());
}

/// Due note dal nome uguale fino al taglio vanno nel cestino insieme, e ognuna
/// ritrova la sua cartella: il record è suo.
#[test]
fn notes_with_the_longest_name_go_to_the_trash_and_come_back() {
    let fx = Fixture::new();
    let ids = [
        format!("Uno/{}", longest("1.md")),
        format!("Due/{}", longest("2.md")),
        // Lo stesso nome della prima: nel cestino prende il timbro.
        format!("Tre/{}", longest("1.md")),
    ]
    .map(DocId::new);
    for id in &ids {
        fx.put(id.as_str(), &id.as_str().as_bytes()[..3]);
    }
    let mut ws = fx.workspace();
    let trashed = ids
        .clone()
        .map(|id| ws.delete_document(&id).expect("trash"));

    for (id, entry) in ids.iter().zip(&trashed) {
        assert!(!fx.root.join(id.as_str()).exists());
        let back = restore_document(&mut ws, entry, None).expect("restore");
        assert_eq!(&back, id);
        assert_eq!(fx.read(id), id.as_str()[..3]);
    }
}

/// Una nota in fondo a molte cartelle, con un componente che tiene dati di
/// un'altra: del suo spazio non può esserci niente, e la rinomina passa.
#[test]
fn a_very_long_path_is_renamed_beside_component_data() {
    let fx = Fixture::new();
    let folder = "una cartella dal nome lungo/".repeat(12);
    let from = DocId::new(format!("{folder}Prima.md"));
    let to = DocId::new(format!("{folder}Dopo.md"));
    fx.put(from.as_str(), b"testo");
    fx.put(".fub/plugins/prova.dati/doc/Altra.md/stato.json", b"{}");
    fx.put(".fub/data/plugins/prova.dati/doc/Altra.md/x.json", b"{}");
    let mut ws = fx.workspace();

    ws.rename_document(&from, &to).expect("rename");
    assert_eq!(fx.read(&to), "testo");

    let entry = ws.delete_document(&to).expect("trash");
    let back = restore_document(&mut ws, &entry, None).expect("restore");
    assert_eq!(back, to);
}
