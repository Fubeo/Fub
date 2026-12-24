//! **Due identità diverse non sono sempre due file.** Lo sono se la nota che
//! c'era già ha ancora la sua di ieri: se è cambiata anche quella, o il disco
//! ha rinumerato tutto (il volume dopo un riavvio, i file dopo un nuovo mount),
//! o sotto quel nome c'è un file nuovo. In tutti e due i casi può essere la
//! nota sparita, e i suoi dati restano.

use super::replaced_files::{
    assert_stays_across_openings, atomic_save, save_with_backup, set_date, SAVED,
};
use super::unseen_renames::{close, three_notes, NOTES};
use super::*;

/// Passa a `change` l'identità scritta in ogni riga dell'anagrafe, col nome
/// della nota: è ciò che si vede quando a cambiare sono i numeri del disco.
fn with_identities(f: &Fixture, mut change: impl FnMut(&str, &mut serde_json::Value)) {
    let path = f.root.join(".fub/data/entries.json");
    let table = std::fs::read_to_string(&path).expect("la tabella");
    let mut snapshot: serde_json::Value =
        serde_json::from_str(table.trim()).expect("la sola tabella scritta alla chiusura");
    let rows = snapshot["entries"].as_object_mut().expect("le righe");
    for (id, row) in rows {
        change(id, row.get_mut("identity").expect("un'identità"));
    }
    std::fs::write(&path, format!("\n{snapshot}\n")).expect("la tabella");
}

fn renumber(f: &Fixture, field: &str) {
    with_identities(f, |_, identity| {
        let was = identity[field].as_u64().expect("un numero");
        identity[field] = (was + 1_000_003).into();
    });
}

#[test]
fn a_note_put_over_another_on_a_renumbered_disk_keeps_its_data() {
    for field in ["volume", "file"] {
        for stopped in [false, true] {
            for to in ["b.txt", "d.txt"] {
                let (f, ws) = three_notes();
                close(ws);
                renumber(&f, field);
                f.rename("a.txt", to);
                if stopped {
                    close(stopped_opening(&f));
                }
                let what = format!("{field} → {to}, apertura fermata {stopped}");
                assert_stays_across_openings(&f, &["a.txt", "b.txt"], &what);
            }
        }
    }
}

/// I numeri nuovi possono ricapitare: `b` ha quello che aveva ieri, ma il file
/// è quello di `a`, e lo dice la sua data.
#[test]
fn a_number_that_comes_back_does_not_prove_the_note_stayed() {
    let (f, ws) = three_notes();
    close(ws);
    let mut of_a = None;
    with_identities(&f, |id, identity| {
        if id == "a.txt" {
            of_a = Some(identity.clone());
            identity["file"] = 1_000_003.into();
        }
    });
    with_identities(&f, |id, identity| {
        if id == "b.txt" {
            *identity = of_a.clone().expect("quella di a");
        }
    });
    f.rename("a.txt", "b.txt");
    assert_stays_across_openings(&f, &["a.txt", "b.txt"], "numero ricapitato");
}

/// Un client di sync porta la rinomina scrivendo un file nuovo sopra `b`, e poi
/// toglie `a`.
#[test]
fn a_rename_brought_by_a_sync_over_another_note_keeps_its_data() {
    for unseen in [false, true] {
        let (f, ws) = three_notes();
        let bring = || {
            atomic_save(&f, "b.txt", NOTES[0].1);
            std::fs::remove_file(f.root.join("a.txt")).expect("tolta");
        };
        if unseen {
            bring();
            close(ws);
        } else {
            close(ws);
            bring();
        }
        let what = format!("sincronizzata a Fub aperto {unseen}");
        assert_stays_across_openings(&f, &["a.txt", "b.txt"], &what);
    }
}

/// La nota finita sopra la sua gemella, vista da un'apertura fermata e poi
/// modificata: il nome che quella ha scritto è tutto ciò che resta a dirlo.
#[test]
fn a_note_put_over_its_twin_and_then_changed_deletes_nothing() {
    let f = Fixture::new();
    for doc in ["a.txt", "b.txt"] {
        f.write(doc, "identico");
        set_date(&f, doc);
    }
    let mut ws = f.open();
    for doc in ["a.txt", "b.txt"] {
        attach_everything(&f, &mut ws, doc);
    }
    close(ws);
    f.rename("a.txt", "b.txt");
    close(stopped_opening(&f));
    f.write("b.txt", "cambiata dopo l'apertura fermata");
    assert_stays_across_openings(&f, &["a.txt", "b.txt"], "gemella cambiata");
}

/// Il dubbio è nato su un nome che era di un'altra nota: se anche dopo le prove
/// dicono «è lei», ciò che sta sotto quel nome è di chi ci ha scritto intanto.
#[test]
fn a_name_that_was_of_another_note_is_not_taken_later() {
    let f = Fixture::new();
    for doc in ["a.txt", "b.txt"] {
        f.write(doc, "identico");
        set_date(&f, doc);
    }
    let mut ws = f.open();
    for doc in ["a.txt", "b.txt"] {
        attach_everything(&f, &mut ws, doc);
    }
    close(ws);
    f.rename("a.txt", "b.txt");
    let mut ws = f.open();
    // Il file di `a` esce dal vault e `b` va avanti con un altro.
    let outside = tempfile::tempdir().expect("fuori dal vault");
    let kept = Utf8PathBuf::from_path_buf(outside.path().join("b.txt")).expect("utf8");
    std::fs::rename(f.root.join("b.txt"), &kept).expect("fuori");
    f.write("b.txt", "b, andata avanti");
    beyond_the_millisecondo();
    ws.sync_path(&f.root.join("b.txt")).expect("vista");
    close(ws);
    std::fs::rename(&kept, f.root.join("b.txt")).expect("torna");
    assert_stays_across_openings(&f, &["a.txt", "b.txt"], "copia tornata");
}

/// Una rinomina sopra una nota che c'è, vista e non portata dietro: se Fub
/// muore lì e la nota cambia ancora nome e testo, a dire che è lei resta la sola
/// identità scritta col ricordo.
#[test]
fn a_remembered_rename_finds_the_note_that_moved_on() {
    for touched in [false, true] {
        let (f, mut ws) = three_notes();
        let (a, b) = (f.root.join("a.txt"), f.root.join("b.txt"));
        if touched {
            set_date(&f, "a.txt");
            ws.sync_path(&a).expect("vista");
        }
        let rename = ws.rename_to_remember(&a, &b);
        f.rename("a.txt", "b.txt");
        ws.sync_path(&a).expect("sparita");
        ws.sync_path(&b).expect("cambiata");
        ws.remember_rename(rename);
        ws.pending_entry_rows().expect("la riga").append();
        drop(ws);
        f.rename("b.txt", "d.txt");
        f.write("d.txt", "a, sotto il terzo nome e con altro testo");
        let what = format!("ricordata, data toccata {touched}");
        assert_stays_across_openings(&f, &["a.txt"], &what);
    }
}

/// Salvata con una copia accanto, `a` è un altro file da quello della sua riga:
/// il ricordo non unisce l'identità della copia al testo nuovo, o la copia
/// riscritta con quel testo passerebbe per lei.
#[test]
fn a_remembered_rename_does_not_borrow_the_identity_of_the_backup() {
    let (f, mut ws) = three_notes();
    let (a, b) = (f.root.join("a.txt"), f.root.join("b.txt"));
    save_with_backup(&f, "a.txt", SAVED);
    beyond_the_millisecondo();
    ws.sync_path(&a).expect("salvata");
    let rename = ws.rename_to_remember(&a, &b);
    f.rename("a.txt", "b.txt");
    ws.sync_path(&a).expect("sparita");
    ws.sync_path(&b).expect("cambiata");
    ws.remember_rename(rename);
    ws.pending_entry_rows().expect("la riga").append();
    drop(ws);
    std::fs::remove_file(&b).expect("cancellata");
    f.write("copia.bak.txt", SAVED);
    assert_stays_across_openings(&f, &["a.txt"], "la copia");
}

/// Una nota comparsa e letta nel futuro ha la riga senza impronta: alla
/// riapertura è ancora lei, non una di cui un'altra ha preso il nome.
#[test]
fn a_newcomer_dated_in_the_future_is_not_a_taken_name() {
    let (f, ws) = three_notes();
    close(ws);
    recreate(&f, "a.txt", "d.txt");
    let ahead = std::time::SystemTime::now() + std::time::Duration::from_secs(3600);
    std::fs::File::options()
        .write(true)
        .open(f.root.join("d.txt"))
        .and_then(|file| file.set_modified(ahead))
        .expect("la data");
    for opening in 1..=3 {
        close(f.open());
        let table = std::fs::read_to_string(f.root.join(".fub/data/entries.json")).unwrap();
        assert!(
            !table.contains("\"occupied\""),
            "apertura {opening}: {table}"
        );
        assert_eq!(f.data_of("a.txt").as_deref(), Some("i dati di a.txt"));
    }
}
