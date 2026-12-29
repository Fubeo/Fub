//! Test della domanda che mancava (§14.2): cosa è cambiato fra un'apertura
//! e l'altra, revisioni, indice mancante o corrotto.

use super::*;

// --- la domanda che mancava (§14.2) ------------------------------------

/// Una voce d'anagrafe come la costruisce il kernel: la specie, e
/// l'impronta del **sorgente** se qualcuno ne ha già avuto i byte in mano.
fn entry(id: &str, source: Option<&str>) -> VaultEntry {
    VaultEntry {
        id: DocId::new(id),
        kind: EntryKind::Document,
        size: 0,
        mtime: 0,
        fingerprint: source.map(Revision::of),
    }
}

/// Il giro dell'apertura come lo fa il kernel: prima si chiede cosa c'è
/// già, poi si consegna ciò che non c'era.
fn round(idx: &mut SearchIndex, vault: &[(&str, &str)]) -> Vec<String> {
    let entries: Vec<VaultEntry> = vault
        .iter()
        .map(|(id, source)| entry(id, Some(source)))
        .collect();
    let already = idx.up_to_date(&entries);
    for (id, source) in vault {
        if already.iter().any(|d| d.as_str() == *id) {
            continue;
        }
        let _ = idx.on_documents_indexed(std::slice::from_ref(&doc(id, source)));
    }
    already.iter().map(|d| d.to_string()).collect()
}

#[test]
fn to_the_first_opening_not_exists_nothing_of_already_a_place() {
    let (_g, path) = tmp();
    let (idx, _host) = fresh(&path);
    assert!(
        idx.up_to_date(&[entry("a.md", Some("contenuto"))])
            .is_empty(),
        "an empty index asks for everything, which is the safe direction to err in"
    );
}

#[test]
fn to_the_reopening_is_recognizes_that_that_not_and_changed() {
    let (_g, path) = tmp();
    let mut host = MemoryHost::new();
    let vault = [("a.md", "il gatto"), ("b.md", "il cane")];
    {
        let mut idx = open(&path, &mut host);
        assert!(
            round(&mut idx, &vault).is_empty(),
            "the first round knows nothing"
        );
        idx.flush(&mut host).unwrap();
    }

    // Le impronte dei sorgenti sono nel manifest, accanto a quelle dei
    // modelli: sono due informazioni diverse, e fra le due c'è un parser.
    let manifest = manifest_of(&host);
    assert_eq!(manifest.sources.len(), 2);
    assert_eq!(
        manifest.sources.get("a.md"),
        Some(&Revision::of("il gatto").0)
    );

    let mut idx = open(&path, &mut host);
    let mut already = round(&mut idx, &vault);
    already.sort();
    assert_eq!(
        already,
        ["a.md", "b.md"],
        "and on reopen it answers WITHOUT anyone having opened a file"
    );
    assert_eq!(
        search(&idx, "gatto").len(),
        1,
        "and the index is still the same one"
    );
}

#[test]
fn a_slice_not_cancels_the_declarations_of_that_first() {
    // **Il giro dell'apertura come lo fa il kernel su un vault grande**: la
    // domanda arriva per fetta (`Workspace::plan_batch`), e fra la domanda e
    // la consegna il prestito passa di mano — dalla 0119 pianificare e
    // applicare sono due chiamate pubbliche distinte, che un chiamante può
    // sovrapporre. Qui le due domande stanno prima delle due consegne, che è
    // l'ordine peggiore fra quelli che il contratto permette.
    //
    // Prima che questa riga esistesse `up_to_date` faceva `clear()` in
    // testa: la seconda domanda si portava via la dichiarazione della prima,
    // `a.md` finiva nell'indice senza la revisione del suo sorgente, e alla
    // riapertura lo si rileggeva pur non essendo cambiato — a ogni apertura,
    // per sempre, in silenzio.
    let (_g, path) = tmp();
    let mut host = MemoryHost::new();
    let vault = [("a.md", "il gatto"), ("b.md", "il cane")];
    {
        let mut idx = open(&path, &mut host);
        for (id, source) in vault {
            assert!(
                idx.up_to_date(&[entry(id, Some(source))]).is_empty(),
                "the first round knows nothing"
            );
        }
        for (id, source) in vault {
            let _ = idx.on_documents_indexed(std::slice::from_ref(&doc(id, source)));
        }
        idx.flush(&mut host).unwrap();
    }

    assert_eq!(
        manifest_of(&host).sources.len(),
        2,
        "source revisions are two as many as the slices: the first's wasn't \
             cancelled by the second's question"
    );

    let idx = open(&path, &mut host);
    let mut already: Vec<String> = idx
        .up_to_date(&[
            entry("a.md", Some("il gatto")),
            entry("b.md", Some("il cane")),
        ])
        .iter()
        .map(|d| d.to_string())
        .collect();
    already.sort();
    assert_eq!(
        already,
        ["a.md", "b.md"],
        "and on reopen neither needs re-reading"
    );
}

#[test]
fn that_that_and_changed_ad_app_closed_not_results_a_place() {
    let (_g, path) = tmp();
    let mut host = MemoryHost::new();
    {
        let mut idx = open(&path, &mut host);
        round(&mut idx, &[("a.md", "il gatto"), ("b.md", "il cane")]);
        idx.flush(&mut host).unwrap();
    }

    let mut idx = open(&path, &mut host);
    let already = round(&mut idx, &[("a.md", "il gatto"), ("b.md", "il criceto")]);
    assert_eq!(already, ["a.md"], "only the one with the same fingerprint");
    assert_eq!(
        search(&idx, "criceto").len(),
        1,
        "e l'altro è stato riletto"
    );
    assert_eq!(search(&idx, "cane").len(), 0);
}

/// Il crash fra consegna e commit (#522): ciò che è stato consegnato e non
/// committato non è durevole, e alla riapertura la nota si rilegge. Con la
/// coda le consegne aspettano il commit più a lungo di prima, e questo test
/// tiene fermo il verso giusto: perderle costa una rilettura, non un
/// documento vecchio dato per nuovo.
#[test]
fn a_delivery_without_flush_is_not_up_to_date_on_reopen() {
    let (_g, path) = tmp();
    let mut host = MemoryHost::new();
    {
        let mut idx = open(&path, &mut host);
        round(&mut idx, &[("a.md", "il gatto")]);
        idx.flush(&mut host).unwrap();
    }
    {
        let mut idx = open(&path, &mut host);
        let already = round(&mut idx, &[("a.md", "il topo")]);
        assert!(already.is_empty(), "the changed note is delivered");
        // Nessun flush: l'indice muore qui, come l'app.
    }

    let idx = open(&path, &mut host);
    assert!(
        idx.up_to_date(&[entry("a.md", Some("il topo"))]).is_empty(),
        "the delivery never reached a commit: the note must be read again"
    );
    assert_eq!(search(&idx, "topo").len(), 0);
    assert_eq!(
        search(&idx, "gatto").len(),
        1,
        "the committed text is still there"
    );
}

#[test]
fn without_fingerprint_declared_not_is_responds() {
    // Il kernel non calcola l'impronta di ciò che non deve leggere: chi non
    // sa di che revisione è un file non può sapere se è la sua.
    let (_g, path) = tmp();
    let mut host = MemoryHost::new();
    {
        let mut idx = open(&path, &mut host);
        round(&mut idx, &[("a.md", "il gatto")]);
        idx.flush(&mut host).unwrap();
    }
    let idx = open(&path, &mut host);
    assert!(idx.up_to_date(&[entry("a.md", None)]).is_empty());
    // E ciò che non è un documento non è affar suo, per quanta impronta
    // porti: il kernel oggi manda solo documenti, ma leggerlo più stretto di
    // com'è scritto sarebbe un'assunzione, non una lettura.
    let mut attachment = entry("a.md", Some("il gatto"));
    attachment.kind = EntryKind::Asset;
    assert!(idx.up_to_date(&[attachment]).is_empty());
}

#[test]
fn a_manifest_of_a_other_era_is_carries_via_also_the_fingerprints_of_the_sources() {
    let (_g, path) = tmp();
    let mut host = MemoryHost::new();
    {
        let mut idx = open(&path, &mut host);
        round(&mut idx, &[("a.md", "il gatto")]);
        idx.flush(&mut host).unwrap();
    }
    let mut m = manifest_of(&host);
    m.opstamp += 1;
    put_manifest(&mut host, &m);

    let idx = open(&path, &mut host);
    assert!(
        idx.up_to_date(&[entry("a.md", Some("il gatto"))])
            .is_empty(),
        "il guardiano è uno solo: se il manifest è di un'altra epoca non se ne \
             crede nessuna parte — dire «ce l'ho» a sproposito farebbe SALTARE un \
             documento, cioè mentire in silenzio"
    );
}

#[test]
fn a_write_a_session_open_not_inherits_the_revision_of_first() {
    // Il caso in cui la mappa mentirebbe: alla riapertura il kernel dichiara
    // le revisioni di *adesso*, poi l'utente salva, e l'indice riceve un
    // documento nuovo senza che nessuno gli abbia detto di che revisione è.
    // Tenere quella dichiarata all'avvio vorrebbe dire attribuire al testo di
    // adesso la revisione del testo di allora — e alla riapertura saltare un
    // documento modificato.
    let (_g, path) = tmp();
    let mut host = MemoryHost::new();
    {
        let mut idx = open(&path, &mut host);
        round(&mut idx, &[("a.md", "il gatto")]);
        idx.flush(&mut host).unwrap();
    }
    {
        let mut idx = open(&path, &mut host);
        round(&mut idx, &[("a.md", "il gatto")]);
        // L'apertura finisce come la finisce il kernel.
        let _ = idx.reconcile(&[DocId::new("a.md")]);
        // Salvataggio a sessione aperta: nessuna domanda prima.
        let _ = idx.on_documents_indexed(std::slice::from_ref(&doc("a.md", "il cane")));
        idx.close(&mut host).unwrap();
    }
    assert!(
        !manifest_of(&host).sources.contains_key("a.md"),
        "nessuna dichiarazione = nessuna promessa: alla prossima apertura lo si rilegge"
    );

    let idx = open(&path, &mut host);
    assert!(idx.up_to_date(&[entry("a.md", Some("il cane"))]).is_empty());
}

#[test]
fn a_document_said_current_but_delivered_anyway_keeps_its_revision() {
    // Accanto c'è un indice prudente che non ha niente: il kernel consegna
    // anche `a.md`, che la ricerca aveva detto di avere. Il manifest scritto
    // dopo (`b.md` è cambiato, l'opstamp sale) deve tenere la sua revisione,
    // o alla prossima apertura `a.md` si rilegge.
    let (_g, path) = tmp();
    let mut host = MemoryHost::new();
    {
        let mut idx = open(&path, &mut host);
        round(&mut idx, &[("a.md", "il gatto"), ("b.md", "il cane")]);
        idx.flush(&mut host).unwrap();
    }
    {
        let mut idx = open(&path, &mut host);
        let entries = [
            entry("a.md", Some("il gatto")),
            entry("b.md", Some("il criceto")),
        ];
        assert_eq!(idx.up_to_date(&entries), [DocId::new("a.md")]);
        let _ = idx.on_documents_indexed(&[doc("a.md", "il gatto"), doc("b.md", "il criceto")]);
        let _ = idx.reconcile(&[DocId::new("a.md"), DocId::new("b.md")]);
        idx.flush(&mut host).unwrap();
    }
    let sources = manifest_of(&host).sources;
    assert_eq!(sources.get("a.md"), Some(&Revision::of("il gatto").0));
    assert_eq!(sources.get("b.md"), Some(&Revision::of("il criceto").0));
}

#[test]
fn a_question_without_fingerprint_withdraws_the_declaration() {
    // Un'apertura interrotta: il kernel ha chiesto, non consegna, e ritira
    // chiedendo di nuovo senza impronta. Il salvataggio a sessione aperta
    // che arriva dopo non si prende la revisione di prima.
    let (_g, path) = tmp();
    let mut host = MemoryHost::new();
    {
        let mut idx = open(&path, &mut host);
        round(&mut idx, &[("a.md", "il gatto")]);
        idx.flush(&mut host).unwrap();
    }
    {
        let mut idx = open(&path, &mut host);
        assert_eq!(idx.up_to_date(&[entry("a.md", Some("il gatto"))]).len(), 1);
        assert!(idx.up_to_date(&[entry("a.md", None)]).is_empty());
        let _ = idx.on_documents_indexed(std::slice::from_ref(&doc("a.md", "il cane")));
        idx.close(&mut host).unwrap();
    }
    assert!(!manifest_of(&host).sources.contains_key("a.md"));
}

#[test]
fn a_document_exited_from_the_vault_not_leaves_a_revision_behind() {
    let (_g, path) = tmp();
    let mut host = MemoryHost::new();
    let mut idx = open(&path, &mut host);
    round(&mut idx, &[("a.md", "il gatto"), ("b.md", "il cane")]);

    let _ = idx.on_documents_removed(std::slice::from_ref(&DocId::new("a.md")));
    let _ = idx.reconcile(&[DocId::new("b.md")]);
    idx.flush(&mut host).unwrap();
    assert_eq!(
        manifest_of(&host).sources.keys().collect::<Vec<_>>(),
        ["b.md"],
        "una revisione senza il documento dietro è una risposta sbagliata che \
             aspetta di essere data"
    );
}

#[test]
fn a_edit_that_not_changes_the_model_updates_the_same_the_revision() {
    // Due sorgenti diversi che danno lo stesso modello: succede davvero —
    // una riga di frontmatter che nessuno indicizza, uno spazio in fondo.
    // Se la revisione non si aggiornasse, quel documento risulterebbe
    // «cambiato» a ogni apertura, per sempre.
    let (_g, path) = tmp();
    let mut host = MemoryHost::new();
    let mut idx = open(&path, &mut host);
    idx.up_to_date(&[entry("a.md", Some("prima"))]);
    let _ = idx.on_documents_indexed(std::slice::from_ref(&doc("a.md", "testo identico")));
    idx.up_to_date(&[entry("a.md", Some("dopo"))]);
    let _ = idx.on_documents_indexed(std::slice::from_ref(&doc("a.md", "testo identico")));
    idx.flush(&mut host).unwrap();

    assert_eq!(
        manifest_of(&host).sources.get("a.md"),
        Some(&Revision::of("dopo").0)
    );
}

#[test]
fn a_missing_manifest_is_not_an_error() {
    // Il primo avvio, e ogni avvio dopo un manifest perso: non si fallisce,
    // si reindicizza. Un'attivazione che fallisse per questo impedirebbe la
    // ricerca per un file che il vault non ha nemmeno bisogno di avere.
    let (_g, path) = tmp();
    let mut host = MemoryHost::new();
    let mut idx = SearchIndex::open_dir(&path).unwrap();
    assert!(idx.activate(&mut host).is_ok());
    assert!(idx.is_empty());
}

/// Un indice con due note, la seconda cancellata ad app chiusa dopo una
/// chiusura che ha perso il manifest; `spoil` dice come.
fn after_a_lost_manifest(spoil: impl FnOnce(&mut MemoryHost)) {
    let (_g, path) = tmp();
    let mut host = MemoryHost::new();
    {
        let mut idx = open(&path, &mut host);
        round(&mut idx, &[("a.md", "il gatto"), ("b.md", "il cane")]);
        idx.flush(&mut host).unwrap();
    }
    spoil(&mut host);

    let mut idx = open(&path, &mut host);
    round(&mut idx, &[("a.md", "il gatto")]);
    // Una chiusura prima della riconciliazione: il manifest che scrive è di
    // questa epoca, ma la nota cancellata è ancora nell'indice.
    idx.flush(&mut host).unwrap();
    drop(idx);

    let mut idx = open(&path, &mut host);
    round(&mut idx, &[("a.md", "il gatto")]);
    assert_eq!(search(&idx, "cane").len(), 1, "it is still in the index");
    assert!(idx.reconcile(&[DocId::new("a.md")]).is_empty());
    assert!(
        search(&idx, "cane").is_empty(),
        "a note that no longer exists is not a result"
    );
    assert_eq!(search(&idx, "gatto").len(), 1);
    assert_eq!(idx.len(), 1);
    idx.flush(&mut host).unwrap();
    assert!(!manifest_of(&host).unaccounted);
}

#[test]
fn a_note_deleted_while_closed_leaves_the_results_without_a_manifest() {
    after_a_lost_manifest(|host| {
        host.data_write(MANIFEST, b"non sono json").unwrap();
    });
}

#[test]
fn a_note_deleted_while_closed_leaves_the_results_with_a_manifest_of_another_era() {
    after_a_lost_manifest(|host| {
        let mut m = manifest_of(host);
        m.opstamp += 1;
        put_manifest(host, &m);
    });
}

#[test]
fn a_note_removed_before_the_count_leaves_the_results_without_a_manifest() {
    let (_g, path) = tmp();
    let mut host = MemoryHost::new();
    {
        let mut idx = open(&path, &mut host);
        round(&mut idx, &[("a.md", "il gatto"), ("b.md", "il cane")]);
        idx.flush(&mut host).unwrap();
    }
    host.data_write(MANIFEST, b"non sono json").unwrap();

    // Cestinata mentre il vault si apre, prima che la riconciliazione conti.
    let mut idx = open(&path, &mut host);
    assert!(idx.on_documents_removed(&[DocId::new("b.md")]).is_empty());
    assert!(
        search(&idx, "cane").is_empty(),
        "cestinata: non si trova più"
    );
    assert_eq!(search(&idx, "gatto").len(), 1);
}

#[test]
fn a_note_kept_without_being_read_again_can_still_be_removed() {
    let (_g, path) = tmp();
    let mut host = MemoryHost::new();
    {
        let mut idx = open(&path, &mut host);
        round(&mut idx, &[("a.md", "il gatto")]);
        idx.flush(&mut host).unwrap();
    }
    host.data_write(MANIFEST, b"non sono json").unwrap();

    // `a.md` esiste ma non si è riuscito a rileggerlo: resta com'era.
    let mut idx = open(&path, &mut host);
    assert!(idx.reconcile(&[DocId::new("a.md")]).is_empty());
    assert_eq!(search(&idx, "gatto").len(), 1);
    assert!(
        idx.up_to_date(&[entry("a.md", Some("il gatto"))])
            .is_empty(),
        "it asks for the note again"
    );
    assert!(idx.on_documents_removed(&[DocId::new("a.md")]).is_empty());
    assert!(search(&idx, "gatto").is_empty());
}

#[test]
fn a_corrupt_index_is_rebuilt_not_diagnosed() {
    let (_g, path) = tmp();
    let mut host = MemoryHost::new();
    {
        let mut idx = open(&path, &mut host);
        let _ = idx.on_documents_indexed(std::slice::from_ref(&doc("a.md", "contenuto")));
        idx.flush(&mut host).unwrap();
    }
    std::fs::write(path.join("meta.json"), b"non sono json").unwrap();

    let mut idx = open(&path, &mut host);
    assert_eq!(idx.len(), 0);
    let _ = idx.on_documents_indexed(std::slice::from_ref(&doc("a.md", "contenuto")));
    assert_eq!(search(&idx, "contenuto").len(), 1);
}

/// **Non esiste più una query malformata.** Prima `campo:valore` andava nel
/// parser di tantivy e un campo sconosciuto era un `BadArgs` che la shell
/// mostrava come «Query incompleta»: la sintassi di ricerca dell'utente era
/// quella di una dipendenza. Adesso quella stringa è ciò che sembra — dei
/// termini — e la risposta è un elenco, eventualmente vuoto.
#[test]
fn what_used_to_be_a_syntax_error_is_now_just_terms() {
    let (_g, path) = tmp();
    let (mut idx, _host) = fresh(&path);
    let _ = idx.on_documents_indexed(std::slice::from_ref(&doc(
        "a.md",
        "qui c'è scritto campo_inesistente:valore",
    )));
    let _ = idx.on_documents_indexed(std::slice::from_ref(&doc("b.md", "qui no")));

    let hits = search(&idx, "campo_inesistente:valore");
    assert_eq!(
        hits.len(),
        1,
        "i due token sono termini, e il documento che li contiene combacia"
    );
    assert_eq!(hits[0].doc, DocId::new("a.md"));
}

#[test]
fn empty_query_returns_nothing() {
    let (_g, path) = tmp();
    let (mut idx, _host) = fresh(&path);
    let _ = idx.on_documents_indexed(std::slice::from_ref(&doc("a.md", "qualcosa")));
    assert!(search(&idx, "   ").is_empty());
}

/// Stato lasciato da un `commit` il cui `drain` è fallito: la nota non è in
/// tantivy, ma `fingerprints` e `sources` la credono aggiornata e il suo id è
/// finito in `refused`.
fn seed_refused(idx: &mut SearchIndex, id: &str, text: &str) {
    let doc_id = DocId::new(id);
    idx.fingerprints
        .insert(doc_id.clone(), fingerprint(&doc(id, text)));
    idx.sources.insert(doc_id.clone(), Revision::of(text));
    idx.refused.lock().unwrap().push(doc_id);
}

#[test]
fn persist_drops_a_refused_note_even_when_manifest_at_matches_opstamp() {
    let (_g, path) = tmp();
    let (mut idx, mut host) = fresh(&path);
    round(&mut idx, &[("presente.md", "il gatto")]);
    idx.flush(&mut host).unwrap();
    let writes_before = host.writes_on(MANIFEST).0;
    let opstamp = idx.opstamp.load(Ordering::Relaxed);
    assert_eq!(idx.manifest_at, Some(opstamp));

    // Senza note rifiutate, un `flush` a opstamp invariato non scrive nulla.
    idx.flush(&mut host).unwrap();
    assert_eq!(host.writes_on(MANIFEST).0, writes_before);

    seed_refused(&mut idx, "persa.md", "la volpe");
    assert!(search(&idx, "volpe").is_empty());

    // `manifest_at` coincide già con l'`opstamp` corrente, ma c'è un id in
    // `refused`: `flush` lo dimentica e riscrive il manifest senza di lui.
    idx.flush(&mut host).unwrap();
    assert_eq!(host.writes_on(MANIFEST).0, writes_before + 1);
    let manifest = manifest_of(&host);
    assert!(!manifest.docs.contains_key("persa.md"));
    assert!(!manifest.sources.contains_key("persa.md"));
    assert!(manifest.docs.contains_key("presente.md"));
    assert!(manifest.sources.contains_key("presente.md"));
    assert!(idx.refused.lock().unwrap().is_empty());

    // Con `refused` vuota un secondo `flush` di fila non scrive nulla.
    idx.flush(&mut host).unwrap();
    assert_eq!(host.writes_on(MANIFEST).0, writes_before + 1);

    // Riconsegnata la stessa nota identica, non viene saltata e la ricerca la
    // trova.
    let lost = idx.on_documents_indexed(std::slice::from_ref(&doc("persa.md", "la volpe")));
    assert!(lost.is_empty());
    assert!(idx.dirty.load(Ordering::Acquire));
    let hits = search(&idx, "volpe");
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].doc, DocId::new("persa.md"));
}

#[test]
fn a_refused_note_reindexed_before_persist_keeps_its_new_fingerprint() {
    let (_g, path) = tmp();
    let (mut idx, mut host) = fresh(&path);
    round(&mut idx, &[("presente.md", "il gatto")]);
    idx.flush(&mut host).unwrap();

    seed_refused(&mut idx, "ripresa.md", "la volpe");
    seed_refused(&mut idx, "mancante.md", "il gufo");

    // Prima del `flush`, `ripresa.md` arriva di nuovo: `on_documents_indexed`
    // svuota `refused` in testa, così non la salta e la sua impronta nuova
    // sopravvive al `flush` successivo, mentre `mancante.md` resta fuori.
    let resent = doc("ripresa.md", "la volpe");
    let lost = idx.on_documents_indexed(std::slice::from_ref(&resent));
    assert!(lost.is_empty());
    assert!(idx.refused.lock().unwrap().is_empty());
    assert_eq!(search(&idx, "volpe").len(), 1);

    idx.flush(&mut host).unwrap();
    let manifest = manifest_of(&host);
    assert_eq!(manifest.docs.get("ripresa.md"), Some(&fingerprint(&resent)));
    assert!(!manifest.docs.contains_key("mancante.md"));
    assert!(!manifest.sources.contains_key("mancante.md"));
    assert!(manifest.docs.contains_key("presente.md"));
}

#[test]
fn removing_or_reconciling_also_forgets_refused_notes() {
    let (_g, path) = tmp();
    let (mut idx, mut host) = fresh(&path);
    round(&mut idx, &[("presente.md", "il gatto")]);
    idx.flush(&mut host).unwrap();
    let writes = host.writes_on(MANIFEST).0;

    seed_refused(&mut idx, "persa.md", "la volpe");
    let _ = idx.on_documents_removed(std::slice::from_ref(&DocId::new("inesistente.md")));
    assert!(idx.refused.lock().unwrap().is_empty());
    assert!(!idx.fingerprints.contains_key(&DocId::new("persa.md")));
    idx.flush(&mut host).unwrap();
    assert_eq!(host.writes_on(MANIFEST).0, writes + 1);
    assert!(!manifest_of(&host).docs.contains_key("persa.md"));

    seed_refused(&mut idx, "persa2.md", "il gufo");
    let _ = idx.reconcile(&[DocId::new("presente.md"), DocId::new("persa2.md")]);
    assert!(idx.refused.lock().unwrap().is_empty());
    assert!(!idx.fingerprints.contains_key(&DocId::new("persa2.md")));
    idx.flush(&mut host).unwrap();
    assert_eq!(host.writes_on(MANIFEST).0, writes + 2);
    assert!(!manifest_of(&host).docs.contains_key("persa2.md"));
}

#[test]
fn a_refused_note_deleted_afterwards_leaves_no_ghost() {
    let (_g, path) = tmp();
    let (mut idx, mut host) = fresh(&path);
    round(
        &mut idx,
        &[("a.md", "vecchio"), ("presente.md", "il gatto")],
    );
    idx.flush(&mut host).unwrap();
    assert_eq!(search(&idx, "vecchio").len(), 1);

    // La riscrittura è stata rifiutata da tantivy (che tiene ancora "vecchio"),
    // poi la nota viene cancellata: `forget_refused` mette in coda la
    // cancellazione così il vecchio testo non resta come fantasma.
    seed_refused(&mut idx, "a.md", "nuovo");
    let lost = idx.on_documents_removed(std::slice::from_ref(&DocId::new("a.md")));
    assert!(lost.is_empty());
    assert_eq!(search(&idx, "vecchio").len(), 0);
    assert_eq!(search(&idx, "gatto").len(), 1);

    idx.flush(&mut host).unwrap();
    let manifest = manifest_of(&host);
    assert!(!manifest.docs.contains_key("a.md"));
    assert!(!manifest.sources.contains_key("a.md"));
}

#[test]
fn a_refused_note_missing_at_reconcile_leaves_no_ghost() {
    let (_g, path) = tmp();
    let (mut idx, mut host) = fresh(&path);
    round(
        &mut idx,
        &[("a.md", "vecchio"), ("presente.md", "il gatto")],
    );
    idx.flush(&mut host).unwrap();
    assert_eq!(search(&idx, "vecchio").len(), 1);

    seed_refused(&mut idx, "a.md", "nuovo");
    let lost = idx.reconcile(std::slice::from_ref(&DocId::new("presente.md")));
    assert!(lost.is_empty());
    assert_eq!(search(&idx, "vecchio").len(), 0);
    assert_eq!(search(&idx, "gatto").len(), 1);

    idx.flush(&mut host).unwrap();
    let manifest = manifest_of(&host);
    assert!(!manifest.docs.contains_key("a.md"));
    assert!(!manifest.sources.contains_key("a.md"));
}

#[test]
fn a_flush_alone_removes_the_old_text_of_a_refused_note() {
    let (_g, path) = tmp();
    let (mut idx, mut host) = fresh(&path);
    round(
        &mut idx,
        &[("a.md", "vecchio"), ("presente.md", "il gatto")],
    );
    idx.flush(&mut host).unwrap();
    assert_eq!(search(&idx, "vecchio").len(), 1);

    seed_refused(&mut idx, "a.md", "nuovo");
    idx.flush(&mut host).unwrap();
    let writes_after = host.writes_on(MANIFEST).0;

    assert_eq!(search(&idx, "vecchio").len(), 0);
    let manifest = manifest_of(&host);
    assert!(!manifest.docs.contains_key("a.md"));
    assert!(!manifest.sources.contains_key("a.md"));

    // Senza novità un secondo `flush` non riscrive il manifest.
    idx.flush(&mut host).unwrap();
    assert_eq!(host.writes_on(MANIFEST).0, writes_after);
}

#[test]
fn up_to_date_does_not_claim_a_refused_note() {
    let (_g, path) = tmp();
    let (mut idx, mut host) = fresh(&path);
    seed_refused(&mut idx, "persa.md", "la volpe");

    // Una nota rifiutata non va data per aggiornata, ma la sua dichiarazione
    // deve restare in `announced` per la consegna subito dopo.
    let already = idx.up_to_date(&[entry("persa.md", Some("la volpe"))]);
    assert!(already.is_empty());

    let resent = doc("persa.md", "la volpe");
    let lost = idx.on_documents_indexed(std::slice::from_ref(&resent));
    assert!(lost.is_empty());
    idx.flush(&mut host).unwrap();

    let manifest = manifest_of(&host);
    assert_eq!(manifest.docs.get("persa.md"), Some(&fingerprint(&resent)));
    assert_eq!(
        manifest.sources.get("persa.md"),
        Some(&Revision::of("la volpe").0)
    );
}

#[test]
fn a_deletion_refused_again_is_tried_again() {
    let (_g, path) = tmp();
    let (mut idx, mut host) = fresh(&path);
    round(
        &mut idx,
        &[("a.md", "vecchio"), ("presente.md", "il gatto")],
    );
    idx.flush(&mut host).unwrap();
    assert_eq!(search(&idx, "vecchio").len(), 1);

    seed_refused(&mut idx, "a.md", "nuovo");
    idx.forget_refused();
    {
        let _writer = idx.writer.lock().unwrap();
        let mut pending = idx.pending.lock().unwrap();
        assert!(pending.touched.contains(&DocId::new("a.md")));
        // Simula un secondo rifiuto del lotto: la coda si svuota e l'id
        // rientra in `refused` per riprovare la cancellazione.
        let _ = std::mem::take(&mut *pending);
    }
    idx.refused.lock().unwrap().push(DocId::new("a.md"));

    idx.flush(&mut host).unwrap();
    assert_eq!(search(&idx, "vecchio").len(), 0);
}

/// Un file cambiato senza che cambi ciò che si indicizza non muove l'epoca
/// dell'indice, ma la sua revisione nuova va salvata lo stesso: altrimenti si
/// rilegge a ogni apertura.
#[test]
fn a_new_source_with_the_same_fingerprint_is_saved() {
    let (_g, path) = tmp();
    let mut host = MemoryHost::new();
    {
        let mut idx = open(&path, &mut host);
        round(&mut idx, &[("a.md", "il gatto")]);
        idx.flush(&mut host).unwrap();
    }
    let changed = entry("a.md", Some("colore: rosso / il gatto"));
    {
        let mut idx = open(&path, &mut host);
        assert!(idx.up_to_date(std::slice::from_ref(&changed)).is_empty());
        let _ = idx.on_documents_indexed(&[doc("a.md", "il gatto")]);
        idx.flush(&mut host).unwrap();
    }
    let idx = open(&path, &mut host);
    assert_eq!(idx.up_to_date(&[changed]), [DocId::new("a.md")]);
}
