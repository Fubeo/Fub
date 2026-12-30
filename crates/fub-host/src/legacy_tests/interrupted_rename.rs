//! Una rinomina non dipende dalle altre note: né da quelle che non si leggono,
//! né, quando si riprende dopo un'interruzione, da quelle cambiate nel
//! frattempo.

use std::sync::Arc;

use camino::Utf8PathBuf;
use fub_abi::model::DocId;
use fub_abi::traits::VaultStructure;
use fub_features::COMMANDS_ID;
use fub_host::{Host, JobHost};

struct Vault {
    _dir: tempfile::TempDir,
    root: Utf8PathBuf,
}

impl Vault {
    fn with(files: &[(&str, &str)]) -> Self {
        let dir = tempfile::tempdir().expect("tempdir");
        let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("utf8");
        let vault = Vault { _dir: dir, root };
        for (name, text) in files {
            vault.write(name, text);
        }
        vault
    }

    fn write(&self, name: &str, text: &str) {
        std::fs::write(self.root.join(name), text).expect("scrittura di prova");
    }

    fn read(&self, name: &str) -> String {
        std::fs::read_to_string(self.root.join(name)).expect("lettura di prova")
    }

    fn open(&self) -> Host {
        let host = Host::without_watcher();
        host.open(&self.root).expect("il vault si apre");
        host.wait_indexed(None).expect("l'indice è pronto");
        host
    }

    /// Gli intent rimasti, senza i file di lock dello storage.
    fn intents(&self) -> usize {
        std::fs::read_dir(self.root.join(".fub/rename-recovery")).map_or(0, |entries| {
            entries
                .filter(|entry| {
                    let name = entry.as_ref().expect("voce").file_name();
                    name.to_string_lossy().ends_with(".json")
                })
                .count()
        })
    }

    /// Rinomina `a.md` in `b.md` e si ferma prima del primo link riscritto.
    fn interrupted_rename(&self) {
        let host = self.open();
        let workspace = host.debug_workspace(None).expect("vault aperto");
        workspace.write().expect("workspace").set_before_write_hook(
            COMMANDS_ID,
            Some(Arc::new(|_, _| panic!("interrotta dopo lo spostamento"))),
        );
        JobHost::new(workspace, COMMANDS_ID)
            .rename_document(&DocId::new("a.md"), &DocId::new("b.md"))
            .expect_err("la rinomina resta a metà");
        assert!(host.close().is_empty());
        assert!(self.root.join("b.md").exists());
        assert_eq!(self.intents(), 1);
    }
}

#[test]
fn a_citing_note_that_cannot_be_read_does_not_stop_the_rename() {
    let v = Vault::with(&[
        ("a.md", "alfa"),
        ("Cita.md", "[a](a.md)\n"),
        ("Rotta.md", "[a](a.md)\n"),
    ]);
    let host = v.open();
    let broken = b"[a](a.md) perch\xe9\n";
    std::fs::write(v.root.join("Rotta.md"), broken).unwrap();

    let error = JobHost::new(host.debug_workspace(None).unwrap(), COMMANDS_ID)
        .rename_document(&DocId::new("a.md"), &DocId::new("b.md"))
        .expect_err("l'esito dice che cosa non è aggiornato");

    assert!(error.to_string().contains("Rotta.md"), "{error}");
    assert!(!v.root.join("a.md").exists());
    assert_eq!(v.read("b.md"), "alfa");
    assert_eq!(v.read("Cita.md"), "[a](b.md)\n");
    assert_eq!(std::fs::read(v.root.join("Rotta.md")).unwrap(), broken);
    assert_eq!(v.intents(), 0);
    assert!(host.close().is_empty());
}

#[test]
fn a_note_changed_after_the_interruption_does_not_hold_back_the_other_links() {
    let v = Vault::with(&[
        ("a.md", "alfa"),
        ("Cita 1.md", "[a](a.md)\n"),
        ("Cita 2.md", "[a](a.md)\n"),
        ("Cita 3.md", "[a](a.md)\n"),
    ]);
    v.interrupted_rename();
    v.write("Cita 1.md", "[a](a.md) scritto dopo\n");
    std::fs::remove_file(v.root.join("Cita 2.md")).unwrap();
    v.write("b.md", "alfa, scritto dopo");

    let host = v.open();

    assert_eq!(v.read("b.md"), "alfa, scritto dopo");
    assert_eq!(v.read("Cita 1.md"), "[a](a.md) scritto dopo\n");
    assert!(!v.root.join("Cita 2.md").exists());
    assert_eq!(v.read("Cita 3.md"), "[a](b.md)\n");
    assert_eq!(v.intents(), 0, "l'avviso non torna a ogni apertura");
    assert!(host.close().is_empty());
}

#[test]
fn an_interrupted_rename_of_a_deleted_note_is_closed() {
    let v = Vault::with(&[("a.md", "alfa"), ("Cita.md", "[a](a.md)\n")]);
    v.interrupted_rename();
    std::fs::remove_file(v.root.join("b.md")).unwrap();

    let host = v.open();

    assert_eq!(v.read("Cita.md"), "[a](a.md)\n");
    assert_eq!(v.intents(), 0);
    assert!(host.close().is_empty());
}

/// Con tutti e due i file non si sceglie: non si sovrascrive niente, e l'intent
/// resta perché togliendone uno la rinomina si completa.
#[test]
fn two_files_under_both_names_stay_and_so_does_the_intent() {
    let v = Vault::with(&[("a.md", "alfa"), ("Cita.md", "[a](a.md)\n")]);
    v.interrupted_rename();
    v.write("a.md", "un'altra nota");

    let host = v.open();
    assert_eq!(v.read("a.md"), "un'altra nota");
    assert_eq!(v.read("b.md"), "alfa");
    assert_eq!(v.intents(), 1);
    assert!(host.close().is_empty());

    std::fs::remove_file(v.root.join("a.md")).unwrap();
    let host = v.open();
    assert_eq!(v.read("Cita.md"), "[a](b.md)\n");
    assert_eq!(v.intents(), 0);
    assert!(host.close().is_empty());
}
