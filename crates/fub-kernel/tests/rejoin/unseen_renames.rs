//! **La rinomina avvenuta a Fub aperto che nessuno ha raccontato**: il
//! rilevatore spento, un evento perso, la chiusura arrivata prima del lotto.
//! Alla chiusura l'anagrafe scrive la nota che conosceva, non ciò che trova
//! adesso sotto il suo nome: è la prova con cui la riapertura la riconosce.

use std::io;
use std::sync::Arc;

use camino::Utf8Path;
use fub_kernel::storage::{
    DirEntry, FileIdentity, FileWitness, Merge, RootedFsStorage, Stat, VaultStorage,
};
use fub_kernel::MachineSettings;

use super::*;

pub(super) const NOTES: [(&str, &str); 3] = [
    ("a.txt", "testo di a"),
    ("b.txt", "testo di b, lungo"),
    ("c.txt", "testo di c, ancora più lungo"),
];

/// Tre note con tutto, e il vault aperto.
pub(super) fn three_notes() -> (Fixture, Workspace) {
    let f = Fixture::new();
    for (name, body) in NOTES {
        f.write(name, body);
    }
    let mut ws = f.open();
    for (name, _) in NOTES {
        attach_everything(&f, &mut ws, name);
    }
    (f, ws)
}

/// La chiusura del vault, per la parte che riguarda l'anagrafe.
pub(super) fn close(ws: Workspace) {
    ws.store_entries();
}

#[test]
fn a_rename_nobody_told_is_recognized_at_the_next_opening() {
    let (f, ws) = three_notes();
    f.rename("a.txt", "d.txt");
    close(ws);
    for _ in 0..2 {
        let ws = f.open();
        assert_everything_followed(&f, &ws, "a.txt", "d.txt");
        close(ws);
    }
}

/// Anche come si guardava ogni file: in una catena ognuno tiene il suo.
#[test]
fn a_chain_nobody_told_moves_what_the_shell_remembers() {
    use fub_kernel::viewstate::SHELL_OWNER;
    let (f, ws) = three_notes();
    for name in ["a.txt", "b.txt", "c.txt"] {
        ws.set_view_state(
            SHELL_OWNER,
            "window",
            &format!("view:{name}"),
            Some(name.into()),
        )
        .unwrap();
    }
    let states = ws.view_states();
    f.rename("c.txt", "d.txt");
    f.rename("b.txt", "c.txt");
    f.rename("a.txt", "b.txt");
    close(ws);
    let mut ws = f.mounted().with_view_states(states);
    ws.reindex().unwrap();
    for (was, is) in [("a.txt", "b.txt"), ("b.txt", "c.txt"), ("c.txt", "d.txt")] {
        assert_eq!(
            ws.view_state(SHELL_OWNER, "window", &format!("view:{is}")),
            Some(was.into()),
            "{was} is now {is}"
        );
    }
}

#[test]
fn a_chain_nobody_told_moves_every_note() {
    let (f, ws) = three_notes();
    f.rename("c.txt", "d.txt");
    f.rename("b.txt", "c.txt");
    f.rename("a.txt", "b.txt");
    close(ws);
    for _ in 0..2 {
        let ws = f.open();
        for (from, to) in [("a.txt", "b.txt"), ("b.txt", "c.txt"), ("c.txt", "d.txt")] {
            assert_eq!(f.data_of(to), Some(format!("i dati di {from}")), "{to}");
        }
        close(ws);
    }
}

/// Come ad app chiusa: i dati seguono la nota spostata, quelli della nota che
/// non c'è più si mettono accanto.
#[test]
fn a_note_put_over_another_unseen_deletes_nothing() {
    let (f, ws) = three_notes();
    f.rename("a.txt", "b.txt");
    close(ws);
    let space = f.space("b.txt");
    let aside = space.with_file_name(format!("{}~displaced", space.file_name().unwrap()));
    for _ in 0..2 {
        close(f.open());
        assert_eq!(f.data_of("b.txt").as_deref(), Some("i dati di a.txt"));
        assert_eq!(std::fs::read_dir(&aside).expect("quelli di b").count(), 1);
    }
}

/// Di una nota appena scritta in Fub non si sa quale file sia, e la sua data è
/// di adesso: i suoi dati restano comunque, seguiti o sotto il nome vecchio.
#[test]
fn a_note_just_written_and_renamed_unseen_keeps_its_data() {
    for closed_first in [false, true] {
        // La scrittura cade o no nel millisecondo in cui la si guarda.
        for _ in 0..10 {
            let (f, mut ws) = three_notes();
            edit(&mut ws, "a.txt", "scritta adesso in Fub");
            if closed_first {
                close(ws);
                f.rename("a.txt", "d.txt");
            } else {
                f.rename("a.txt", "d.txt");
                close(ws);
            }
            for _ in 0..2 {
                close(f.open());
                let kept = f.data_of("a.txt").or_else(|| f.data_of("d.txt"));
                assert_eq!(
                    kept.as_deref(),
                    Some("i dati di a.txt"),
                    "chiusa prima della rinomina: {closed_first}"
                );
            }
        }
    }
}

/// Un disco che non sa dire se due nomi sono lo stesso file, com'è qualche
/// cartella di rete.
struct NoIdentity(RootedFsStorage);

impl VaultStorage for NoIdentity {
    fn read(&self, path: &Utf8Path) -> io::Result<Vec<u8>> {
        self.0.read(path)
    }
    fn write(&self, path: &Utf8Path, bytes: &[u8]) -> io::Result<Stat> {
        self.0.write(path, bytes)
    }
    fn update(&self, path: &Utf8Path, merge: Merge<'_>) -> io::Result<()> {
        self.0.update(path, merge)
    }
    fn append(&self, path: &Utf8Path, bytes: &[u8]) -> io::Result<()> {
        self.0.append(path, bytes)
    }
    fn rename(&self, from: &Utf8Path, to: &Utf8Path) -> io::Result<()> {
        self.0.rename(from, to)
    }
    fn rename_no_replace(&self, from: &Utf8Path, to: &Utf8Path) -> io::Result<()> {
        self.0.rename_no_replace(from, to)
    }
    fn remove(&self, path: &Utf8Path) -> io::Result<()> {
        self.0.remove(path)
    }
    fn list(&self, dir: &Utf8Path) -> io::Result<Vec<DirEntry>> {
        self.0.list(dir)
    }
    fn stat(&self, path: &Utf8Path) -> io::Result<Stat> {
        self.0.stat(path)
    }
    fn stat_no_follow(&self, path: &Utf8Path) -> io::Result<Stat> {
        self.0.stat_no_follow(path)
    }
    fn file_identity(&self, _path: &Utf8Path) -> io::Result<Option<FileIdentity>> {
        Ok(None)
    }
    fn change_stamp(&self, path: &Utf8Path) -> io::Result<Option<u64>> {
        self.0.change_stamp(path)
    }
    fn witness(&self, path: &Utf8Path) -> io::Result<FileWitness> {
        let mut witness = self.0.witness(path)?;
        witness.identity = None;
        Ok(witness)
    }
    fn remove_empty_dir(&self, dir: &Utf8Path) -> io::Result<()> {
        self.0.remove_empty_dir(dir)
    }
}

pub(super) fn open_without_identity(f: &Fixture) -> Workspace {
    beyond_the_millisecondo();
    let mut registry = FormatRegistry::new();
    registry
        .register(Box::new(TxtProvider))
        .expect("nessun conflitto");
    let storage = Arc::new(NoIdentity(RootedFsStorage::open(&f.root).expect("radice")));
    let mut ws = Workspace::on(&f.root, registry, storage, MachineSettings::in_memory())
        .expect("l'apertura del vault riesce");
    ws.reindex().expect("reindex");
    ws
}

/// Senza identità una rinomina non si riconosce: i dati restano dove sono,
/// vista o no che fosse, e anche se la nota è finita sopra un'altra.
#[test]
fn without_a_file_identity_nothing_is_deleted() {
    for to in ["d.txt", "b.txt"] {
        for unseen in [true, false] {
            let f = Fixture::new();
            for (name, body) in NOTES {
                f.write(name, body);
            }
            let ws = open_without_identity(&f);
            for (name, _) in NOTES {
                f.attach_data(name);
            }
            if unseen {
                f.rename("a.txt", to);
                close(ws);
            } else {
                close(ws);
                f.rename("a.txt", to);
            }
            for _ in 0..3 {
                close(open_without_identity(&f));
                for (name, _) in NOTES {
                    assert_eq!(
                        f.data_of(name),
                        Some(format!("i dati di {name}")),
                        "a.txt → {to}, a Fub aperto: {unseen}"
                    );
                }
            }
        }
    }
}
