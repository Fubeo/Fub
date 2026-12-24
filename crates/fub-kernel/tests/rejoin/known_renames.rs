//! **Ciò che l'anagrafe sa delle rinomine**: quelle fatte in Fub, che non si
//! rifanno a una riapertura o a una ricostruzione, e i nomi che un dubbio segue
//! per ogni via.

use super::*;

fn id(name: &str) -> DocId {
    DocId::new(name)
}

/// `a` e `b`, ognuna con la sua bozza, la sua icona e i suoi dati, più una nota
/// che non c'entra.
fn two_notes() -> Fixture {
    let f = Fixture::new();
    f.write("z.txt", "zzz");
    f.write("a.txt", "testo di a");
    f.write("b.txt", "testo di b, più lungo");
    let mut ws = f.open();
    for (doc, icon) in [("a.txt", "A"), ("b.txt", "B")] {
        ws.save_draft(&id(doc), &format!("bozza di {doc}"), None)
            .expect("bozza");
        ws.set_icon(doc, Some(icon.into())).expect("icona");
        f.attach_data(doc);
    }
    f
}

/// Sotto `doc` ci sono dati, bozza e icona della nota che si chiamava `owner`.
#[track_caller]
fn assert_belongs(f: &Fixture, ws: &Workspace, doc: &str, owner: &str) {
    assert_belongs_when(f, ws, doc, owner, "");
}

#[track_caller]
fn assert_belongs_when(f: &Fixture, ws: &Workspace, doc: &str, owner: &str, when: &str) {
    let data = Some(format!("i dati di {owner}"));
    assert_eq!(f.data_of(doc), data, "{doc} {when}");
    let draft = Some(format!("bozza di {owner}"));
    assert_eq!(draft_of(ws, doc), draft, "{doc} {when}");
    let icon = Some(owner[..1].to_uppercase());
    assert_eq!(icon_of(ws, doc), icon, "{doc} {when}");
}

#[track_caller]
fn assert_chain(f: &Fixture, ws: &Workspace) {
    assert_chain_when(f, ws, "");
}

#[track_caller]
fn assert_chain_when(f: &Fixture, ws: &Workspace, when: &str) {
    assert_belongs_when(f, ws, "b.txt", "a.txt", when);
    assert_belongs_when(f, ws, "c.txt", "b.txt", when);
    assert!(!f.space("a.txt").exists(), "niente sotto a.txt {when}");
    for doc in ["b.txt", "c.txt"] {
        assert!(!set_aside(f, doc).exists(), "da parte per {doc} {when}");
    }
}

/// Dove finiscono i dati che sotto `doc` hanno lasciato il posto. La tilde è
/// del nome della cartella: codificata, sarebbe quella di un'altra nota.
fn set_aside(f: &Fixture, doc: &str) -> Utf8PathBuf {
    let space = f.space(doc);
    let name = space.file_name().expect("la cartella");
    space.with_file_name(format!("{name}~displaced"))
}

fn rename_in_fub(ws: &mut Workspace, from: &str, to: &str) {
    ws.rename_document(&id(from), &id(to)).expect("rinomina");
}

fn chain_in_fub(ws: &mut Workspace) {
    rename_in_fub(ws, "b.txt", "c.txt");
    rename_in_fub(ws, "a.txt", "b.txt");
}

fn table(f: &Fixture) -> Utf8PathBuf {
    f.root.join(".fub/data/entries.json")
}

/// **Una rinomina fatta in Fub non si rifà.** L'anagrafe durevole si scrive
/// alla fine di un'apertura e alla chiusura: chi ricostruisce l'indice, o muore,
/// confrontava il vault con la tabella di prima delle rinomine, e spostava una
/// seconda volta dati che si erano già spostati.
#[test]
fn a_chain_made_in_fub_is_not_replayed_by_a_rebuild() {
    let f = two_notes();
    let mut ws = f.open();
    chain_in_fub(&mut ws);
    ws.reindex().expect("reindex");
    assert_chain(&f, &ws);
    ws.store_entries();
    drop(ws);
    assert_chain(&f, &f.open());
}

#[test]
fn a_chain_made_in_fub_is_not_replayed_after_a_crash() {
    let f = two_notes();
    let mut ws = f.open();
    chain_in_fub(&mut ws);
    drop(ws);
    assert_chain(&f, &f.open());
}

/// Il processo muore fra i dati e la riga: per una rinomina sola, e per
/// l'ultima di una catena. La mossa si rifà a vuoto.
#[test]
fn a_crash_between_the_data_and_the_row_moves_nothing_twice() {
    for chained in [false, true] {
        let f = two_notes();
        let mut ws = f.open();
        let before = if chained {
            rename_in_fub(&mut ws, "b.txt", "c.txt");
            let before = std::fs::read(table(&f)).unwrap();
            rename_in_fub(&mut ws, "a.txt", "b.txt");
            before
        } else {
            let before = std::fs::read(table(&f)).unwrap();
            rename_in_fub(&mut ws, "b.txt", "c.txt");
            before
        };
        drop(ws);
        std::fs::write(table(&f), before).unwrap();

        let ws = f.open();
        if chained {
            assert_chain(&f, &ws);
        } else {
            assert_belongs(&f, &ws, "a.txt", "a.txt");
            assert_belongs(&f, &ws, "c.txt", "b.txt");
        }
    }
}

/// Una riga scritta a metà: il supporto è finito, o il processo è morto, dentro
/// l'append.
///
/// Dove comincia la seconda rinomina si misura in **ogni** vault: la riga porta
/// l'identità del file, che su NTFS non ha sempre lo stesso numero di cifre, e
/// un taglio preso da un altro vault poteva portarsi via anche la prima.
#[test]
fn a_row_cut_in_half_moves_nothing_twice() {
    for kept in (0..).step_by(7) {
        let f = two_notes();
        let mut ws = f.open();
        rename_in_fub(&mut ws, "b.txt", "c.txt");
        let whole = std::fs::read(table(&f)).unwrap().len();
        rename_in_fub(&mut ws, "a.txt", "b.txt");
        drop(ws);
        let mut bytes = std::fs::read(table(&f)).unwrap();
        assert!(bytes.len() > whole, "la rinomina ha lasciato la sua riga");
        let cut = whole + kept;
        if cut >= bytes.len() {
            break;
        }
        bytes.truncate(cut);
        std::fs::write(table(&f), &bytes).unwrap();
        let when = format!(
            "col taglio a {cut} byte, {kept} dopo la prima rinomina; restava:\n{}",
            String::from_utf8_lossy(&bytes)
        );
        assert_chain_when(&f, &f.open(), &when);
    }
}

/// Le righe di **tutte e due** le rinomine perse insieme, come può fare la
/// corrente che manca subito dopo: la catena si rifà, e i dati già spostati
/// finiscono da parte. Da parte, non cancellati.
#[test]
fn a_chain_whose_rows_are_all_lost_deletes_nothing() {
    for back in [0, 1, 40] {
        let f = two_notes();
        let mut ws = f.open();
        let start = std::fs::read(table(&f)).unwrap().len();
        rename_in_fub(&mut ws, "b.txt", "c.txt");
        let whole = std::fs::read(table(&f)).unwrap().len();
        rename_in_fub(&mut ws, "a.txt", "b.txt");
        drop(ws);
        let cut = if back == 0 { start } else { whole - back };
        let mut bytes = std::fs::read(table(&f)).unwrap();
        bytes.truncate(cut);
        std::fs::write(table(&f), bytes).unwrap();

        let ws = f.open();
        assert_belongs(&f, &ws, "c.txt", "b.txt");
        let kept = ["b.txt", "c.txt"]
            .iter()
            .find_map(|doc| std::fs::read_to_string(set_aside(&f, doc).join("annotazione")).ok());
        assert_eq!(kept.as_deref(), Some("i dati di a.txt"), "taglio a {cut}");
        let drafts = std::fs::read_dir(f.root.join(".fub/drafts"))
            .expect("le bozze")
            .flatten()
            .filter_map(|draft| std::fs::read_to_string(draft.path()).ok())
            .any(|draft| draft.contains("bozza di a.txt"));
        assert!(drafts, "la bozza di a, taglio a {cut}");
    }
}

#[cfg(unix)]
fn set_mode(path: &Utf8PathBuf, mode: u32) {
    use std::os::unix::fs::PermissionsExt;
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(mode)).expect("permessi");
}

/// La riga che non si è potuta scrivere parte con la prima che ci riesce.
#[cfg(unix)]
#[test]
fn a_row_that_could_not_be_written_goes_with_the_next_one() {
    let f = two_notes();
    let mut ws = f.open();
    set_mode(&table(&f), 0o444);
    let reproduces = std::fs::OpenOptions::new()
        .append(true)
        .open(table(&f))
        .is_err();
    rename_in_fub(&mut ws, "b.txt", "c.txt");
    set_mode(&table(&f), 0o644);
    if !reproduces {
        return;
    }
    rename_in_fub(&mut ws, "a.txt", "b.txt");
    drop(ws);
    assert_chain(&f, &f.open());
}

/// Un'anagrafe che all'apertura non si leggeva non si riscrive, ma le rinomine
/// di quella sessione ci vanno lo stesso appena si legge.
#[cfg(unix)]
#[test]
fn a_table_unreadable_at_opening_still_learns_the_renames() {
    let f = two_notes();
    set_mode(&table(&f), 0o000);
    if std::fs::read(table(&f)).is_ok() {
        return;
    }
    let mut ws = f.open();
    set_mode(&table(&f), 0o644);
    chain_in_fub(&mut ws);
    ws.store_entries();
    drop(ws);
    assert_chain(&f, &f.open());
}

/// Il nome scritto in un dubbio segue la rinomina anche sul disco: senza, dopo
/// un crash il dubbio indicava un nome che non c'è più, ed era una
/// cancellazione.
#[test]
fn a_crash_does_not_forget_where_the_doubt_went() {
    let f = a_note_with_everything("a.txt", "testo di a");
    recreate(&f, "a.txt", "b.txt");
    let mut ws = f.open();
    edit(&mut ws, "b.txt", "cresciuta in Fub");
    rename_in_fub(&mut ws, "b.txt", "c.txt");
    drop(ws);
    let ws = f.open();
    assert_everything_stays(&f, &ws, "a.txt");
}

/// Una rinomina vista dal rilevatore con i dati che non hanno potuto seguire:
/// la riga di prima resta, e la prossima apertura riprova.
#[cfg(unix)]
#[test]
fn a_rename_seen_from_outside_keeps_the_data_it_left_behind() {
    let f = a_note_with_everything("a.txt", "testo di a");
    let mut ws = f.open();
    f.rename("a.txt", "b.txt");
    let reproduces = while_spaces_are_read_only(&f, || {
        ws.sync_renamed_path(&f.root.join("a.txt"), &f.root.join("b.txt"))
            .expect("sync");
    });
    if !reproduces {
        return;
    }
    beyond_the_millisecondo();
    ws.store_entries();
    drop(ws);
    let ws = f.open();
    assert_eq!(f.data_of("b.txt").as_deref(), Some("i dati di a.txt"));
    assert_eq!(draft_of(&ws, "b.txt").as_deref(), Some("testo mai salvato"));
}

/// La bozza che non ha potuto seguire una rinomina fatta **in** Fub la segue
/// alla prossima apertura. Anche se è cambiata la sola maiuscola: se i due nomi
/// siano un posto solo lo dice il disco, non il confronto dei nomi.
#[cfg(unix)]
#[test]
fn a_draft_left_behind_follows_at_the_next_opening() {
    use std::os::unix::fs::PermissionsExt;

    for to in ["b.txt", "A.txt"] {
        let f = a_note_with_everything("a.txt", "testo di a");
        let mut ws = f.open();
        let drafts = f.root.join(".fub/drafts");
        let set = |mode| {
            std::fs::set_permissions(&drafts, std::fs::Permissions::from_mode(mode))
                .expect("permessi")
        };
        set(0o555);
        let reproduces = std::fs::create_dir(drafts.join("prova")).is_err();
        if reproduces {
            rename_in_fub(&mut ws, "a.txt", to);
        }
        set(0o755);
        if !reproduces {
            return;
        }
        drop(ws);
        let ws = f.open();
        assert_eq!(f.data_of(to).as_deref(), Some("i dati di a.txt"), "{to}");
        assert_eq!(
            draft_of(&ws, to).as_deref(),
            Some("testo mai salvato"),
            "{to}"
        );
    }
}

/// La riga di una nota cestinata non racconta chi prende il suo nome.
#[test]
fn a_name_freed_by_the_trash_does_not_lend_its_past() {
    let f = two_notes();
    let mut ws = f.open();
    let trashed = ws.delete_document(&id("b.txt")).expect("cestino");
    fub_testkit::restore_document(&mut ws, &trashed, Some(id("c.txt"))).expect("ripristino");
    ws.write_document(&id("n.txt"), "una nota nata adesso", WriteBase::Dictated)
        .expect("nuova");
    f.attach_data("n.txt");
    rename_in_fub(&mut ws, "n.txt", "b.txt");
    drop(ws);
    let ws = f.open();
    assert_eq!(f.data_of("b.txt").as_deref(), Some("i dati di n.txt"));
    assert_eq!(f.data_of("c.txt").as_deref(), Some("i dati di b.txt"));
    assert_belongs(&f, &ws, "a.txt", "a.txt");
}

/// **Il file comparso segue ogni cambio di nome, anche dentro un dubbio non
/// ancora scritto.** Ricreata sotto un altro nome, apertura fermata prima del
/// confronto, cestinata: il ripristino altrove aggiornava i nomi già scritti e
/// non quello del file comparso, e la nota risultava cancellata.
#[test]
fn a_newcomer_restored_elsewhere_keeps_the_doubt() {
    for stored in [true, false] {
        let f = a_note_with_everything("a.txt", "testo di a");
        recreate(&f, "a.txt", "b.txt");
        let mut ws = stopped_opening(&f);
        let trashed = ws.delete_document(&id("b.txt")).expect("cestino");
        fub_testkit::restore_document(&mut ws, &trashed, Some(id("c.txt"))).expect("ripristino");
        if stored {
            ws.store_entries();
        }
        drop(ws);
        let ws = f.open();
        assert_everything_stays(&f, &ws, "a.txt");
    }
}

#[test]
fn a_newcomer_in_the_trash_keeps_the_doubt_after_a_crash() {
    let f = a_note_with_everything("a.txt", "testo di a");
    recreate(&f, "a.txt", "b.txt");
    let mut ws = stopped_opening(&f);
    ws.delete_document(&id("b.txt")).expect("cestino");
    drop(ws);
    let ws = f.open();
    assert_everything_stays(&f, &ws, "a.txt");
}

/// Dove finisce lo spazio di una nota che cede il nome: la tilde è letterale,
/// non il nome codificato di un'altra nota.
fn aside(f: &Fixture, doc: &str) -> Utf8PathBuf {
    let space = f.space(doc);
    let name = format!("{}~displaced", space.file_name().expect("un nome"));
    space.with_file_name(name)
}

/// **Un nome preso vale per tutto ciò che la nota tiene**, e non per i soli
/// dati dei componenti: `a` rinominata sopra `b`, ad app chiusa, mostrava
/// l'icona e — peggio — il testo mai salvato di `b`.
#[test]
fn a_rename_over_a_known_note_takes_nothing_of_hers() {
    let f = two_notes();
    f.rename("a.txt", "b.txt");
    let ws = f.open();
    assert_belongs(&f, &ws, "b.txt", "a.txt");
    assert_eq!(icon_of(&ws, "a.txt"), None);
    assert_eq!(draft_of(&ws, "a.txt"), None);
    assert_eq!(
        draft_of(&ws, "b~recovery.txt").as_deref(),
        Some("bozza di b.txt"),
        "il testo mai salvato di chi non c'è più si offre da orfano"
    );
    assert!(aside(&f, "b.txt").exists(), "i suoi dati di lato");
}

/// Chi teneva il nome non è riuscita a cederlo: la prossima apertura riprova
/// tutto, e non scambia i suoi dati per quelli di chi arriva.
#[cfg(unix)]
#[test]
fn a_note_that_could_not_make_way_does_it_at_the_next_opening() {
    let f = two_notes();
    f.rename("a.txt", "b.txt");
    let mut opened = None;
    if !while_spaces_are_read_only(&f, || opened = Some(f.open())) {
        return;
    }
    let ws = opened.expect("aperto");
    ws.store_entries();
    drop(ws);
    let ws = f.open();
    assert_belongs(&f, &ws, "b.txt", "a.txt");
    assert!(aside(&f, "b.txt").exists());
}

/// Lo stesso quando `a` non ha niente di suo da portare.
#[test]
fn a_bare_note_over_a_known_one_takes_nothing_of_hers() {
    let f = Fixture::new();
    f.write("a.txt", "testo di a");
    f.write("b.txt", "testo di b, più lungo");
    let mut ws = f.open();
    attach_everything(&f, &mut ws, "b.txt");
    drop(ws);
    f.rename("a.txt", "b.txt");
    let ws = f.open();
    assert_eq!(f.data_of("b.txt"), None);
    assert_eq!(draft_of(&ws, "b.txt"), None);
    assert_eq!(icon_of(&ws, "b.txt"), None);
    assert_eq!(
        draft_of(&ws, "b~recovery.txt").as_deref(),
        Some("testo mai salvato")
    );
    assert!(aside(&f, "b.txt").exists());
}

/// **Una catena fatta ad app chiusa resta una catena** anche se l'apertura si
/// ferma: la riga di oggi di `b` è quella di `a`, e quella di ieri sta accanto.
#[test]
fn a_chain_survives_a_stopped_opening() {
    let f = two_notes();
    f.rename("b.txt", "c.txt");
    f.rename("a.txt", "b.txt");
    drop(stopped_opening(&f));
    drop(stopped_opening(&f));
    assert_chain(&f, &f.open());
}

#[cfg(unix)]
#[test]
fn a_chain_survives_an_opening_that_could_not_read_the_spaces() {
    let f = two_notes();
    f.rename("b.txt", "c.txt");
    f.rename("a.txt", "b.txt");
    if !while_unreadable(&f.root.join(".fub/data/plugins"), || drop(f.open())) {
        return;
    }
    assert_chain(&f, &f.open());
}
