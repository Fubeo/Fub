//! **Un altro file sotto il nome di una nota, senza che nessuno l'abbia
//! detto**: il salvataggio di un altro editor, che scrive un file nuovo e lo
//! mette al posto del primo. Alla chiusura l'anagrafe non lo ha mai letto: le
//! prove della nota letta e quelle del file che ne porta il nome sono due, non
//! si mescolano, e finché dicono cose diverse i dati restano dove sono.

use super::unseen_renames::{close, open_without_identity, three_notes, NOTES};
use super::*;

pub(super) const SAVED: &str = "a salvata da un altro editor, con più parole";

/// Il file nuovo prende il posto del vecchio, che non c'è più.
pub(super) fn atomic_save(f: &Fixture, doc: &str, text: &str) {
    let new = f.root.join(".salvataggio.tmp");
    std::fs::write(&new, text).expect("il file nuovo");
    std::fs::rename(&new, f.root.join(doc)).expect("la sostituzione");
}

/// Il file vecchio resta accanto, come copia.
pub(super) fn save_with_backup(f: &Fixture, doc: &str, text: &str) {
    f.rename(doc, "copia.bak.txt");
    f.write(doc, text);
}

pub(super) fn set_date(f: &Fixture, doc: &str) {
    let date = std::time::UNIX_EPOCH + std::time::Duration::from_secs(1_600_000_000);
    std::fs::File::options()
        .write(true)
        .open(f.root.join(doc))
        .and_then(|file| file.set_modified(date))
        .expect("la data");
}

pub(super) fn assert_stays_across_openings(f: &Fixture, docs: &[&str], what: &str) {
    for opening in 1..=3 {
        let ws = f.open();
        for doc in docs {
            assert_eq!(
                f.data_of(doc),
                Some(format!("i dati di {doc}")),
                "{what}, apertura {opening}: i dati di {doc}"
            );
            assert_everything_stays(f, &ws, doc);
        }
        close(ws);
    }
}

type Save = fn(&Fixture, &str, &str);
const SAVES: [(&str, Save); 2] = [("atomico", atomic_save), ("con copia", save_with_backup)];

#[test]
fn a_note_saved_unseen_and_then_renamed_while_closed_keeps_its_data() {
    for (what, save) in SAVES {
        let (f, ws) = three_notes();
        save(&f, "a.txt", SAVED);
        close(ws);
        f.rename("a.txt", "d.txt");
        assert_stays_across_openings(&f, &["a.txt", "b.txt"], what);
    }
}

/// Il file salvato finisce sopra un'altra nota: né i dati dell'una né quelli
/// dell'altra si toccano.
#[test]
fn a_note_saved_unseen_and_then_put_over_another_keeps_its_data() {
    for (what, save) in SAVES {
        let (f, ws) = three_notes();
        save(&f, "a.txt", SAVED);
        close(ws);
        f.rename("a.txt", "b.txt");
        assert_stays_across_openings(&f, &["a.txt", "b.txt"], what);
    }
}

#[test]
fn a_note_saved_unseen_and_not_renamed_keeps_its_data() {
    for (what, save) in SAVES {
        let (f, ws) = three_notes();
        save(&f, "a.txt", SAVED);
        close(ws);
        assert_stays_across_openings(&f, &["a.txt", "b.txt"], what);
        // Riletta, è di nuovo una nota come le altre: la rinomina dopo segue.
        f.rename("a.txt", "d.txt");
        assert_everything_followed(&f, &f.open(), "a.txt", "d.txt");
    }
}

/// La nota salvata di nascosto lascia il nome a un'altra: nella sua riga la
/// copia non è la nota, e la catena non passa da lì.
#[test]
fn a_chain_through_a_note_saved_unseen_moves_nothing() {
    for (what, save) in SAVES {
        let (f, ws) = three_notes();
        save(&f, "b.txt", SAVED);
        close(ws);
        f.rename("b.txt", "d.txt");
        f.rename("a.txt", "b.txt");
        assert_stays_across_openings(&f, &["a.txt", "b.txt"], what);
    }
}

#[test]
fn a_disk_without_identity_keeps_the_data_of_a_note_saved_unseen() {
    for (what, save) in SAVES {
        for to in [None, Some("d.txt"), Some("b.txt")] {
            let f = Fixture::new();
            for (name, body) in NOTES {
                f.write(name, body);
            }
            let ws = open_without_identity(&f);
            for (name, _) in NOTES {
                f.attach_data(name);
            }
            save(&f, "a.txt", SAVED);
            close(ws);
            if let Some(to) = to {
                f.rename("a.txt", to);
            }
            for opening in 1..=3 {
                close(open_without_identity(&f));
                for (name, _) in NOTES {
                    assert_eq!(
                        f.data_of(name),
                        Some(format!("i dati di {name}")),
                        "{what}, poi {to:?}, apertura {opening}"
                    );
                }
            }
        }
    }
}

/// Di `b` si sa il contenuto di adesso ma non da quale file: la riga non
/// prende in prestito l'identità di chi le è finito sopra.
#[test]
fn a_chain_after_a_change_that_was_told_mixes_no_proofs() {
    let (f, mut ws) = three_notes();
    f.write("b.txt", "b cambiata da fuori, e vista");
    beyond_the_millisecondo();
    ws.sync_path(&f.root.join("b.txt")).expect("vista");
    f.rename("b.txt", "d.txt");
    f.rename("a.txt", "b.txt");
    close(ws);
    assert_stays_across_openings(&f, &["a.txt", "b.txt"], "catena");
}

/// Una nota cancellata non è quella che c'era già e oggi ha gli stessi byte:
/// sono due file, e si sa.
#[test]
fn the_same_bytes_in_a_note_that_was_already_there_are_not_a_doubt() {
    let (f, ws) = three_notes();
    close(ws);
    std::fs::remove_file(f.root.join("a.txt")).expect("cancellata");
    f.write("b.txt", NOTES[0].1);
    close(f.open());
    assert_eq!(f.data_of("a.txt"), None);
    assert_eq!(f.data_of("b.txt").as_deref(), Some("i dati di b.txt"));
}

/// Stesso contenuto e stessa data: `b` sembra quella di ieri, ma il file è
/// quello di `a`.
#[test]
fn a_note_put_over_its_twin_deletes_nothing() {
    for unseen in [true, false] {
        for stopped in [false, true] {
            let f = Fixture::new();
            for doc in ["a.txt", "b.txt"] {
                f.write(doc, "identico");
                set_date(&f, doc);
            }
            let mut ws = f.open();
            for doc in ["a.txt", "b.txt"] {
                attach_everything(&f, &mut ws, doc);
            }
            if unseen {
                f.rename("a.txt", "b.txt");
                close(ws);
            } else {
                close(ws);
                f.rename("a.txt", "b.txt");
            }
            if stopped {
                close(stopped_opening(&f));
            }
            let what = format!("nascosta {unseen}, apertura fermata {stopped}");
            assert_stays_across_openings(&f, &["a.txt", "b.txt"], &what);
        }
    }
}

/// La gemella che c'era già, e che nessuno ha toccato, non tiene in vita i dati
/// di quella cancellata.
#[test]
fn an_untouched_twin_does_not_hold_the_data_of_a_deleted_note() {
    let f = Fixture::new();
    for doc in ["a.txt", "b.txt"] {
        f.write(doc, "identico");
    }
    let ws = f.open();
    f.attach_data("a.txt");
    beyond_the_millisecondo();
    close(ws);
    std::fs::remove_file(f.root.join("a.txt")).expect("cancellata");
    close(f.open());
    assert_eq!(f.data_of("a.txt"), None);
}

/// Il dubbio non è per sempre: salvata di nascosto e poi cancellata, senza
/// nessun file che possa essere lei, i suoi dati si raccolgono.
#[test]
fn a_note_saved_unseen_and_then_deleted_is_a_deletion() {
    let (f, ws) = three_notes();
    atomic_save(&f, "a.txt", SAVED);
    close(ws);
    std::fs::remove_file(f.root.join("a.txt")).expect("cancellata");
    close(f.open());
    assert_eq!(f.data_of("a.txt"), None);
}

/// Una nota con la data non ancora passata si rilegge a ogni apertura, perché
/// può cambiare senza che la data lo dica. Che ci fosse però si ricorda: se no i
/// suoi dati risulterebbero di nessuno, e si raccoglierebbero.
#[test]
fn a_note_dated_in_the_future_keeps_its_data() {
    for closed_first in [false, true] {
        for deleted in [false, true] {
            let (f, mut ws) = three_notes();
            f.write("a.txt", "scritta con l'orologio avanti");
            let ahead = std::time::SystemTime::now() + std::time::Duration::from_secs(3600);
            std::fs::File::options()
                .write(true)
                .open(f.root.join("a.txt"))
                .and_then(|file| file.set_modified(ahead))
                .expect("la data");
            ws.sync_path(&f.root.join("a.txt")).expect("vista");
            let leave = || match deleted {
                true => std::fs::remove_file(f.root.join("a.txt")).expect("cancellata"),
                false => f.rename("a.txt", "d.txt"),
            };
            if closed_first {
                close(ws);
                leave();
            } else {
                leave();
                close(ws);
            }
            for opening in 1..=3 {
                close(f.open());
                let kept = f.data_of("a.txt").or_else(|| f.data_of("d.txt"));
                assert_eq!(
                    kept.as_deref(),
                    (!deleted).then_some("i dati di a.txt"),
                    "chiusa prima: {closed_first}, cancellata: {deleted}, apertura {opening}"
                );
            }
        }
    }
}
