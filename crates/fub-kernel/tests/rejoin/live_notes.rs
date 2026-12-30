//! **Le note nate, scritte e sparite a Fub aperto.** L'anagrafe si scrive
//! intera solo alla chiusura: se Fub muore prima, o se una nota sparisce mentre
//! gira, la riga con cui la prossima apertura la riconosce deve esserci già.

use super::unseen_renames::close;
use super::*;

/// Fub muore: niente chiusura, l'anagrafe resta com'è sul disco.
fn dies(ws: Workspace) {
    drop(ws);
}

/// Il rilevatore dice che a quel nome è successo qualcosa.
fn seen(f: &Fixture, ws: &mut Workspace, doc: &str) {
    ws.sync_path(&f.root.join(doc)).expect("sincronizza");
}

fn opened_on_another_note() -> (Fixture, Workspace) {
    let f = Fixture::new();
    f.write("altra.txt", "una nota che c'era già");
    let ws = f.open();
    (f, ws)
}

#[test]
fn a_note_written_before_a_crash_is_recognized_under_its_new_name() {
    let (f, mut ws) = opened_on_another_note();
    edit(&mut ws, "nuova.txt", "scritta in questa sessione");
    attach_everything(&f, &mut ws, "nuova.txt");
    dies(ws);
    f.rename("nuova.txt", "spostata.txt");
    for _ in 0..2 {
        let ws = f.open();
        assert_everything_followed(&f, &ws, "nuova.txt", "spostata.txt");
        close(ws);
    }
}

/// Una nota nasce vuota e si scrive dopo: conta il testo di adesso, non quello
/// della prima riga.
#[test]
fn a_note_edited_many_times_before_a_crash_is_recognized() {
    let (f, mut ws) = opened_on_another_note();
    for text in ["", "prima stesura", "seconda stesura, più lunga"] {
        edit(&mut ws, "nuova.txt", text);
        beyond_the_millisecondo();
    }
    attach_everything(&f, &mut ws, "nuova.txt");
    dies(ws);
    f.rename("nuova.txt", "spostata.txt");
    let ws = f.open();
    assert_everything_followed(&f, &ws, "nuova.txt", "spostata.txt");
}

/// Anche una nota di ieri, riscritta oggi.
#[test]
fn a_known_note_edited_before_a_crash_is_recognized() {
    let (f, mut ws) = opened_on_another_note();
    edit(&mut ws, "altra.txt", "riscritta in questa sessione");
    attach_everything(&f, &mut ws, "altra.txt");
    dies(ws);
    f.rename("altra.txt", "spostata.txt");
    let ws = f.open();
    assert_everything_followed(&f, &ws, "altra.txt", "spostata.txt");
}

/// Una rinomina arrivata come due fatti staccati, una nota sparita e una
/// comparsa: chi le guarda una alla volta non le accoppia. Lo fa l'apertura.
#[test]
fn a_rename_seen_as_two_facts_is_recognized_at_the_next_opening() {
    for closed in [true, false] {
        let f = Fixture::new();
        f.write("a.txt", "testo di a");
        let mut ws = f.open();
        attach_everything(&f, &mut ws, "a.txt");
        f.rename("a.txt", "b.txt");
        seen(&f, &mut ws, "a.txt");
        seen(&f, &mut ws, "b.txt");
        if closed {
            close(ws);
        } else {
            dies(ws);
        }
        for _ in 0..2 {
            let ws = f.open();
            assert_everything_followed(&f, &ws, "a.txt", "b.txt");
            close(ws);
        }
    }
}

/// `a` potrebbe essere `b` o `c`; poi, a Fub aperto, `b` diventa `d`. Il dubbio
/// resta, e il giorno che c'è un nome solo i dati lo seguono.
#[cfg(unix)]
#[test]
fn a_doubt_survives_a_candidate_renamed_as_two_facts() {
    let f = Fixture::new();
    f.write("a.txt", "un contenuto con due nomi");
    let mut ws = f.open();
    attach_everything(&f, &mut ws, "a.txt");
    close(ws);
    f.rename("a.txt", "b.txt");
    std::fs::hard_link(f.root.join("b.txt"), f.root.join("c.txt")).expect("hard link");
    let mut ws = f.open();
    std::fs::remove_file(f.root.join("c.txt")).expect("toglie c");
    seen(&f, &mut ws, "c.txt");
    f.rename("b.txt", "d.txt");
    seen(&f, &mut ws, "b.txt");
    seen(&f, &mut ws, "d.txt");
    close(ws);
    let ws = f.open();
    assert_everything_followed(&f, &ws, "a.txt", "d.txt");
}

/// Tante note dello stesso peso arrivate da fuori: chiuse, e rinominate tutte
/// insieme, si riconoscono una per una.
#[test]
fn many_notes_of_the_same_size_from_outside_are_all_recognized() {
    let (f, mut ws) = opened_on_another_note();
    let names: Vec<String> = (0..6).map(|n| format!("n{n}.txt")).collect();
    for (n, name) in names.iter().enumerate() {
        f.write(name, &format!("modello {n}"));
        seen(&f, &mut ws, name);
        attach_everything(&f, &mut ws, name);
    }
    close(ws);
    for name in &names {
        f.rename(name, &format!("via-{name}"));
    }
    let ws = f.open();
    for name in &names {
        assert_everything_followed(&f, &ws, name, &format!("via-{name}"));
    }
}

/// Tolta da un'altra app, senza niente che le somigli: è una cancellazione, e
/// i suoi dati si raccolgono come sempre.
#[test]
fn a_note_deleted_outside_is_collected_at_the_next_opening() {
    let f = Fixture::new();
    f.write("a.txt", "testo di a");
    f.write("altra.txt", "una nota che resta");
    let mut ws = f.open();
    f.attach_data("a.txt");
    std::fs::remove_file(f.root.join("a.txt")).expect("toglie");
    seen(&f, &mut ws, "a.txt");
    close(ws);
    drop(f.open());
    assert!(f.data_of("a.txt").is_none(), "nessuno li reclama più");
}

/// Sparita e tornata sotto lo stesso nome: è lei, e non resta nessun dubbio.
#[test]
fn a_note_that_comes_back_keeps_its_data() {
    let f = Fixture::new();
    f.write("a.txt", "testo di a");
    let mut ws = f.open();
    attach_everything(&f, &mut ws, "a.txt");
    std::fs::remove_file(f.root.join("a.txt")).expect("toglie");
    seen(&f, &mut ws, "a.txt");
    f.write("a.txt", "testo di a, tornato");
    seen(&f, &mut ws, "a.txt");
    close(ws);
    for _ in 0..2 {
        let ws = f.open();
        assert_everything_stays(&f, &ws, "a.txt");
        close(ws);
    }
}
