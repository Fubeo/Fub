//! **La rinomina che non ha visto nessuno** (§23.1), dal livello `Workspace`.
//!
//! Il path è la chiave e lo è per sempre (decisione 0043). Chi rinomina una nota
//! mentre Fub è aperto la fa seguire da tutto ciò che le sta attaccato — il
//! rilevatore accoppia i due path e si finisce in `migrate_identity`. Chi la
//! rinomina mentre Fub è **chiuso** non ha nessuno che accoppi, e alla
//! riapertura la bozza non salvata, lo spazio per-documento e le versioni
//! restano attaccati a un nome che non esiste più.
//!
//! Le proprietà sotto esame sono quattro, e nessuna si vede da dentro un modulo
//! perché tutte e quattro vogliono **due aperture** con un disco che cambia in
//! mezzo:
//!
//! 1. **Identità filesystem + contenuto.** Un documento sparito e uno comparso
//!    si ricongiungono soltanto quando l'identità del file è la stessa e anche
//!    SHA-256 coincide: né inode/file-index né contenuto bastano da soli.
//! 2. **Una copia non è una rinomina.** Copy+delete produce un file nuovo anche
//!    con gli stessi byte e non eredita bozza o side-data.
//! 3. **Identità prima dell'ambiguità di contenuto.** Più file con testo uguale
//!    possono essere rinominati insieme: device/inode o volume/file-index rende
//!    l'accoppiamento univoco senza indovinare dal digest.
//! 4. **Una raccolta si fa su un'anagrafe completa, o non si fa.** È la regola
//!    che `finish_index` applicava già al suo vicino di tre righe sopra.

use camino::Utf8PathBuf;
use fub_abi::edit::{Revision, WriteBase};
use fub_abi::error::FormatError;
use fub_abi::event::{Event, Notice};
use fub_abi::format::{
    DocumentSource, FormatCapabilities, FormatDescriptor, ParseContext, RenderOptions,
};
use fub_abi::model::{DocId, DocumentModel};
use fub_abi::rules::doc_data;
use fub_abi::traits::{IndexQuery, IndexResult};
use fub_abi::FormatProvider;
use fub_kernel::{FormatRegistry, Subscription, Workspace};

mod known_renames;
mod live_notes;
mod other_identities;
mod replaced_files;
mod unseen_renames;

/// Il plugin di prova che tiene qualcosa attaccato a una nota. Non serve che sia
/// montato: la migrazione e la raccolta camminano il **disco**, apposta per
/// coprire chi è spento (decisione 0044).
const PLUGIN: &str = "test.appiccicoso";

/// Provider `.txt` minimo: qui il parse non è sotto esame.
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

    fn render_html(
        &self,
        model: &DocumentModel,
        _opts: &RenderOptions,
    ) -> Result<String, FormatError> {
        Ok(model.text.clone())
    }

    fn serialize(&self, model: &DocumentModel) -> Result<String, FormatError> {
        Ok(model.text.clone())
    }
}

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

    fn write(&self, rel: &str, body: &str) {
        let path = self.root.join(rel);
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).unwrap();
        }
        std::fs::write(path, body).unwrap();
    }

    fn rename(&self, from: &str, to: &str) {
        let dest = self.root.join(to);
        if let Some(parent) = dest.parent() {
            std::fs::create_dir_all(parent).unwrap();
        }
        std::fs::rename(self.root.join(from), dest).unwrap();
    }

    /// Un workspace montato e non ancora aperto.
    ///
    /// La pausa è la **regola *racily clean*** vista da qui: l'anagrafe non
    /// crede a ciò che ha una data non anteriore alla propria scrittura, e in un
    /// test i file nascono nello stesso millisecondo in cui il vault si apre.
    /// Senza, la tabella di ieri si rileggerebbe vuota — cioè non ci sarebbe
    /// nessuna impronta con cui accoppiare, e questi banchi passerebbero o no a
    /// seconda di dove cade il tick del millisecondo.
    fn mounted(&self) -> Workspace {
        beyond_the_millisecondo();
        let mut registry = FormatRegistry::new();
        registry
            .register(Box::new(TxtProvider))
            .expect("nessun conflitto");
        Workspace::new(&self.root, registry).expect("l'apertura del vault riesce")
    }

    /// Apre il vault da zero, come farebbe un riavvio dell'app.
    fn open(&self) -> Workspace {
        let mut ws = self.mounted();
        ws.reindex().expect("reindex");
        ws
    }

    /// La cartella dello spazio per-documento di `doc`, per il plugin di prova.
    fn space(&self, doc: &str) -> Utf8PathBuf {
        self.root
            .join(".fub/data/plugins")
            .join(PLUGIN)
            .join(doc_data::DOC_SPACE)
            .join(doc_data::encode(doc))
    }

    /// Ci mette dentro un byte, che è ciò che un plugin farebbe scrivendo
    /// un'annotazione: la cartella vuota non dimostrerebbe che il **contenuto**
    /// ha seguito la nota.
    fn attach_data(&self, doc: &str) {
        let dir = self.space(doc);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("annotazione"), format!("i dati di {doc}")).unwrap();
    }

    fn data_of(&self, doc: &str) -> Option<String> {
        std::fs::read_to_string(self.space(doc).join("annotazione")).ok()
    }
}

/// Vedi [`Fixture::montato`].
fn beyond_the_millisecondo() {
    std::thread::sleep(std::time::Duration::from_millis(5));
}

fn events(rx: &Subscription) -> Vec<Notice> {
    let mut seen = Vec::new();
    while let Ok(n) = rx.try_recv() {
        seen.push(n);
    }
    seen
}

fn draft_of(ws: &Workspace, doc: &str) -> Option<String> {
    ws.drafts()
        .expect("bozze")
        .drafts
        .into_iter()
        .find(|b| b.doc.as_str() == doc)
        .map(|b| b.text)
}

// --- 1. si riconosce dal contenuto -----------------------------------------

#[test]
fn a_rename_made_ad_app_closed_is_recognizes_from_fingerprint() {
    let f = Fixture::new();
    f.write("nota.txt", "un contenuto che sta in una nota sola");
    let mut ws = f.open();
    // Il buffer sporco: è l'unica copia di questo testo, e il caso peggiore
    // della voce.
    ws.save_draft(&DocId::new("nota.txt"), "e questo non l'ho salvato", None)
        .expect("bozza");
    ws.set_icon("nota.txt", Some("📌".into())).expect("icona");
    f.attach_data("nota.txt");
    drop(ws);

    // Il client di sync, o il Finder, mentre Fub è chiuso.
    f.rename("nota.txt", "Progetti/nota rinominata.txt");

    let ws = f.open();
    assert_eq!(
        draft_of(&ws, "Progetti/nota rinominata.txt").as_deref(),
        Some("e questo non l'ho salvato"),
        "la bozza ha seguito la nota"
    );
    assert!(
        draft_of(&ws, "nota.txt").is_none(),
        "e non è rimasta anche sotto il nome vecchio"
    );
    assert_eq!(
        f.data_of("Progetti/nota rinominata.txt").as_deref(),
        Some("i dati di nota.txt"),
        "e lo spazio per-documento di un plugin nemmeno montato"
    );
    assert!(
        f.data_of("nota.txt").is_none(),
        "che si è spostato invece di essere copiato"
    );
    assert_eq!(
        ws.organization()
            .icons
            .get("Progetti/nota rinominata.txt")
            .map(String::as_str),
        Some("📌"),
        "e l'organizzazione del kernel, che passa dalla stessa funzione"
    );
}

#[test]
fn a_rename_that_finds_a_draft_to_the_destination_not_buries_the_source() {
    // La destinazione del ricongiungimento ha già una bozza sua: `b.txt` è una
    // nota mai salvata, e la sua bozza è l'unica copia di quel testo — quindi
    // quella di `a.txt` non può diventare la bozza di `b.txt` senza cancellare
    // il testo di qualcun altro. Ma non deve nemmeno restare sotto `a.txt`,
    // un nome che non esiste più e che nessun recupero ritrova: prende un
    // **nome di recupero** libero, che decodifica in un documento che
    // l'anagrafe non conosce — la bozza si elenca come orfana, una sola, e la
    // destinazione resta intatta.
    let f = Fixture::new();
    f.write("a.txt", "il contenuto che si sposta");
    let mut ws = f.open();
    ws.save_draft(
        &DocId::new("a.txt"),
        "il testo non salvato di a",
        Some(Revision::of("l'impronta di quando il buffer è partito")),
    )
    .expect("bozza");
    ws.save_draft(&DocId::new("b.txt"), "il testo non salvato di b", None)
        .expect("bozza");
    drop(ws);

    // Il client di sync, o il Finder, mentre Fub è chiuso.
    f.rename("a.txt", "b.txt");

    let ws = f.open();
    assert!(
        draft_of(&ws, "a.txt").is_none(),
        "sotto l'id morto non resta niente"
    );
    assert_eq!(
        draft_of(&ws, "b.txt").as_deref(),
        Some("il testo non salvato di b"),
        "la bozza che era già lì non si è sovrascritta"
    );
    assert_eq!(
        draft_of(&ws, "a~recovery.txt").as_deref(),
        Some("il testo non salvato di a"),
        "e quella che non è potuta atterrare è comparsa nel recupero — con \
         l'estensione del documento conservata — col testo e la base intatti"
    );
    let drafts = ws.drafts().expect("bozze");
    assert_eq!(
        drafts.drafts.len(),
        2,
        "una bozza per identità: il testo si sposta una volta sola, e non si \
         duplica"
    );
    // L'orfana: il nome di recupero decodifica in un documento che l'anagrafe
    // non conosce — è la condizione che il pannello di recupero chiama
    // «orfana» (esiste: falso), cioè la forma che offre.
    match ws.query_index(IndexQuery::Drafts { page: None }) {
        Ok(IndexResult::Drafts(page)) => {
            let orphan = page
                .items
                .iter()
                .find(|d| d.doc == DocId::new("a~recovery.txt"))
                .expect("la bozza di recupero è nell'elenco");
            assert!(
                !orphan.exists,
                "il documento `a~recovery.txt` non esiste: la bozza si offre \
                 come orfana"
            );
            assert_eq!(
                orphan.base,
                Some(Revision::of("l'impronta di quando il buffer è partito")),
                "e la base — ciò che permette di dire «il file è cambiato \
                 sotto» — ha seguito il testo"
            );
        }
        other => panic!("la query delle bozze ha risposto {other:?}"),
    }
}

#[test]
fn the_rejoin_says_with_the_rename_event() {
    // Chi tiene stato per-documento **fuori** dallo spazio dichiarato — il
    // versioning, che ha uno store suo perché deve sopravvivere alla
    // cancellazione — non ha altro modo di saperlo.
    let f = Fixture::new();
    f.write("a.txt", "il contenuto di a");
    drop(f.open());
    f.rename("a.txt", "b.txt");

    let mut ws = f.mounted();
    let rx = ws.bus().subscribe();
    ws.reindex().expect("reindex");
    let seen = events(&rx);
    assert!(
        seen.iter().any(|n| matches!(
            &n.event,
            Event::DocumentRenamed { from, to }
                if from.as_str() == "a.txt" && to.as_str() == "b.txt"
        )),
        "l'apertura ha annunciato la rinomina: {seen:?}"
    );
}

#[test]
fn a_notes_deleted_remains_a_deletion() {
    // Il verso opposto, e serve a mostrare che il ricongiungimento non ha
    // spento la raccolta: sparita senza che comparisse niente di uguale, i suoi
    // dati se ne vanno come prima.
    let f = Fixture::new();
    f.write("a.txt", "il contenuto di a");
    f.write("b.txt", "il contenuto di b");
    drop(f.open());
    f.attach_data("a.txt");
    std::fs::remove_file(f.root.join("a.txt")).unwrap();

    let _ws = f.open();
    assert!(
        f.data_of("a.txt").is_none(),
        "i dati di una nota che non c'è più si raccolgono"
    );
}

// --- 2. uno a uno, o niente ------------------------------------------------

#[test]
fn two_file_identical_without_nothing_of_vanished_are_a_copy() {
    let f = Fixture::new();
    f.write("a.txt", "identici");
    let mut ws = f.open();
    ws.save_draft(&DocId::new("a.txt"), "il mio testo", None)
        .expect("bozza");
    drop(ws);

    // Nessuno è sparito: `a.txt` c'è ancora, e `copia.txt` è una copia.
    f.write("copia.txt", "identici");

    let ws = f.open();
    assert_eq!(
        draft_of(&ws, "a.txt").as_deref(),
        Some("il mio testo"),
        "la bozza è rimasta dov'era"
    );
    assert!(
        draft_of(&ws, "copia.txt").is_none(),
        "e non è stata consegnata alla copia"
    );
}

#[test]
fn a_file_empty_not_and_a_proof_of_identity() {
    // Due file vuoti hanno per forza la stessa impronta: la regola «uno a uno»
    // sarebbe soddisfatta e la conclusione falsa.
    let f = Fixture::new();
    f.write("vuota.txt", "");
    let mut ws = f.open();
    ws.save_draft(&DocId::new("vuota.txt"), "quello che stavo scrivendo", None)
        .expect("bozza");
    drop(ws);

    std::fs::remove_file(f.root.join("vuota.txt")).unwrap();
    f.write("un'altra vuota.txt", "");

    let ws = f.open();
    assert!(
        draft_of(&ws, "un'altra vuota.txt").is_none(),
        "zero byte non accoppiano niente"
    );
    assert_eq!(
        draft_of(&ws, "vuota.txt").as_deref(),
        Some("quello che stavo scrivendo"),
        "e la bozza resta orfana, che è il caso che `vault.repair` sa mostrare — \
         non cancellata"
    );
}

// --- 3. nel dubbio non si accoppia e non si raccoglie -----------------------

#[test]
fn equal_contents_do_not_make_two_real_renames_ambiguous() {
    let f = Fixture::new();
    f.write("a.txt", "due note con lo stesso identico testo");
    f.write("b.txt", "due note con lo stesso identico testo");
    let mut ws = f.open();
    ws.save_draft(&DocId::new("a.txt"), "la bozza di a", None)
        .expect("bozza");
    f.attach_data("a.txt");
    f.attach_data("b.txt");
    drop(ws);

    // Il digest è uguale, ma i due file hanno identità filesystem diverse e
    // ciascun rename conserva la propria: non serve indovinare dal contenuto.
    f.rename("a.txt", "c.txt");
    f.rename("b.txt", "d.txt");

    let ws = f.open();
    assert_eq!(
        draft_of(&ws, "c.txt").as_deref(),
        Some("la bozza di a"),
        "la bozza segue l'identità di a, non una scelta fra due digest uguali"
    );
    assert!(
        draft_of(&ws, "a.txt").is_none(),
        "il vecchio nome non resta vivo"
    );
    assert_eq!(f.data_of("c.txt").as_deref(), Some("i dati di a.txt"));
    assert_eq!(f.data_of("d.txt").as_deref(), Some("i dati di b.txt"));
    assert!(f.data_of("a.txt").is_none() && f.data_of("b.txt").is_none());
}

#[test]
fn repair_keeps_side_data_after_two_equal_content_files_are_renamed() {
    let f = Fixture::new();
    f.write("a.txt", "stesso testo");
    f.write("b.txt", "stesso testo");
    drop(f.open());
    f.attach_data("a.txt");
    f.rename("a.txt", "c.txt");
    f.rename("b.txt", "d.txt");

    let mut ws = f.mounted();
    ws.register_plugin(
        fub_abi::traits::PluginManifest::core(
            fub_kernel::maintenance::MAINTENANCE_ID,
            "Manutenzione",
        )
        .speaking("it", fub_kernel::maintenance::catalog()),
        fub_kernel::Trust::Core,
    )
    .expect("dichiarato");
    ws.register_command_provider(
        fub_kernel::maintenance::MAINTENANCE_ID,
        Box::new(fub_kernel::maintenance::Maintenance),
    )
    .expect("registrato");
    ws.reindex().expect("reindex");
    assert_eq!(
        f.data_of("c.txt").as_deref(),
        Some("i dati di a.txt"),
        "il rejoin forte ha già spostato i dati sulla vera destinazione"
    );
    ws.invoke_command(
        "vault.repair",
        serde_json::Value::Null,
        fub_abi::command::InvokeMode::Apply,
        fub_abi::Actor::User,
    )
    .expect("riparazione");
    assert_eq!(
        f.data_of("c.txt").as_deref(),
        Some("i dati di a.txt"),
        "la manutenzione non raccoglie dati ormai associati a una nota viva"
    );
}

#[test]
fn deindexing_interrupted_not_collects_nothing() {
    // Ci si arriva premendo «annulla» sulla prima indicizzazione di un vault
    // grande, o chiudendo l'app mentre gira: le note ci sono tutte, e l'anagrafe
    // non le ha ancora guardate. Chi raccogliesse lì cancellerebbe dal disco lo
    // spazio per-documento di note che esistono — e quello non lo rifà nessuno.
    let f = Fixture::new();
    f.write("a.txt", "una nota che esiste eccome");
    f.attach_data("a.txt");

    let mut ws = f.mounted();
    let work = ws.scan_vault().expect("scansione");
    // Nessuna fetta: si chiude subito, come farebbe la bandiera dell'annullamento.
    let opening = ws.finish_index(work);
    assert!(opening.interrupted, "l'apertura non è arrivata in fondo");
    assert_eq!(
        f.data_of("a.txt").as_deref(),
        Some("i dati di a.txt"),
        "da un'anagrafe parziale «sparito» e «non ancora guardato» sono la \
         stessa cosa, e una delle due mosse è irreversibile"
    );
}

#[test]
fn copy_then_delete_with_the_same_bytes_is_not_a_rename() {
    let f = Fixture::new();
    f.write("a.txt", "gli stessi byte");
    let mut ws = f.open();
    ws.save_draft(&DocId::new("a.txt"), "bozza di a", None)
        .expect("bozza");
    ws.set_icon("a.txt", Some("📌".into())).expect("icona");
    drop(ws);

    let bytes = std::fs::read(f.root.join("a.txt")).unwrap();
    std::fs::write(f.root.join("b.txt"), bytes).unwrap();
    std::fs::remove_file(f.root.join("a.txt")).unwrap();

    let ws = f.open();
    assert!(
        draft_of(&ws, "b.txt").is_none(),
        "una copia con gli stessi byte ha un'identità filesystem diversa: non eredita la bozza"
    );
    assert!(
        !ws.organization().icons.contains_key("b.txt"),
        "e non eredita lo stato per-documento della sorgente"
    );
}

/// **Un'anagrafe che non si legge non è un'anagrafe vuota.** Il disco che
/// risponde con un errore non dice che ieri non c'era niente: prenderla per
/// vuota spegneva il ricongiungimento, e la raccolta toglieva lo spazio
/// per-documento della nota rinominata ad app chiusa; poi la sessione
/// riscriveva l'anagrafe senza la voce vecchia, e nemmeno la riapertura
/// successiva avrebbe più potuto riconoscere la rinomina. Tornata leggibile,
/// la rinomina si riconosce come sempre.
#[cfg(unix)]
#[test]
fn an_unreadable_entry_store_collects_nothing_and_is_not_rewritten() {
    use std::os::unix::fs::PermissionsExt;

    let f = Fixture::new();
    f.write("nota.txt", "un contenuto che sta in una nota sola");
    let ws = f.open();
    f.attach_data("nota.txt");
    drop(ws);
    f.rename("nota.txt", "Progetti/nota rinominata.txt");

    let store = f.root.join(".fub/data/entries.json");
    let before = std::fs::read(&store).expect("l'anagrafe scritta alla chiusura");
    let set = |mode| {
        std::fs::set_permissions(&store, std::fs::Permissions::from_mode(mode))
            .expect("permessi dell'anagrafe")
    };
    set(0o000);
    if std::fs::read(&store).is_ok() {
        // Chi gira da root legge comunque: il guasto non si riproduce.
        set(0o644);
        return;
    }
    let ws = f.open();
    drop(ws);
    set(0o644);
    assert_eq!(
        f.data_of("nota.txt").as_deref(),
        Some("i dati di nota.txt"),
        "la raccolta ha preso un'anagrafe illeggibile per un'anagrafe vuota"
    );
    assert_eq!(
        std::fs::read(&store).expect("l'anagrafe"),
        before,
        "un'anagrafe che non si è letta è stata riscritta"
    );

    let _ws = f.open();
    assert_eq!(
        f.data_of("Progetti/nota rinominata.txt").as_deref(),
        Some("i dati di nota.txt"),
        "tornata leggibile, l'anagrafe riconosce la rinomina"
    );
    assert!(f.data_of("nota.txt").is_none());
}

// --- 4. nessuna traccia si butta finché la sorte della nota non è decisa ----

/// Mette alla nota tutto ciò che deve seguirla: bozza, icona, dati.
fn attach_everything(f: &Fixture, ws: &mut Workspace, doc: &str) {
    ws.save_draft(&DocId::new(doc), "testo mai salvato", None)
        .expect("bozza");
    ws.set_icon(doc, Some("📌".into())).expect("icona");
    f.attach_data(doc);
}

fn assert_everything_followed(f: &Fixture, ws: &Workspace, from: &str, to: &str) {
    assert_eq!(
        f.data_of(to),
        Some(format!("i dati di {from}")),
        "i dati dei componenti hanno seguito la nota"
    );
    assert!(f.data_of(from).is_none(), "e non restano sotto {from}");
    assert_eq!(
        draft_of(ws, to).as_deref(),
        Some("testo mai salvato"),
        "la bozza ha seguito la nota"
    );
    assert_eq!(
        ws.organization().icons.get(to).map(String::as_str),
        Some("📌"),
        "l'icona ha seguito la nota"
    );
}

/// **Un'apertura interrotta non dimentica le note sparite.** Chi annulla
/// l'indicizzazione, o chiude il vault mentre gira, scriveva un'anagrafe senza
/// la riga della nota rinominata: l'apertura dopo non aveva più di che
/// riconoscerla, e la raccolta ne toglieva i dati.
#[test]
fn an_interrupted_opening_does_not_forget_what_was_renamed_while_closed() {
    let f = Fixture::new();
    f.write("a.txt", "il contenuto che cambia nome");
    f.write("altra.txt", "una nota ferma");
    let mut ws = f.open();
    attach_everything(&f, &mut ws, "a.txt");
    drop(ws);
    f.rename("a.txt", "Cartella/b.txt");

    let mut ws = f.mounted();
    let work = ws.scan_vault().expect("scansione");
    assert!(ws.finish_index(work).interrupted, "l'apertura si ferma qui");
    ws.store_entries();
    drop(ws);

    let ws = f.open();
    assert_everything_followed(&f, &ws, "a.txt", "Cartella/b.txt");
}

/// Lo stesso con il vault chiuso **mentre** l'indicizzazione gira: nessuno
/// chiama `finish_index`, e l'anagrafe la scrive la chiusura.
#[test]
fn closing_while_indexing_does_not_forget_what_was_renamed_while_closed() {
    let f = Fixture::new();
    f.write("a.txt", "il contenuto che cambia nome");
    let mut ws = f.open();
    attach_everything(&f, &mut ws, "a.txt");
    drop(ws);
    f.rename("a.txt", "b.txt");

    let mut ws = f.mounted();
    let _work = ws.scan_vault().expect("scansione");
    ws.store_entries();
    drop(ws);

    let ws = f.open();
    assert_everything_followed(&f, &ws, "a.txt", "b.txt");
}

/// **Il dubbio dura quanto ciò che lo fa nascere, non una sola apertura.** Due
/// nomi dello stesso file (hard link) non dicono quale sia la nota rinominata:
/// i dati si tengono, a ogni apertura, e il giorno che resta un nome solo
/// seguono quello.
#[cfg(unix)]
#[test]
fn an_ambiguous_rename_is_kept_across_openings_and_resolved_later() {
    let f = Fixture::new();
    f.write("a.txt", "un contenuto con due nomi");
    let mut ws = f.open();
    attach_everything(&f, &mut ws, "a.txt");
    drop(ws);
    f.rename("a.txt", "b.txt");
    std::fs::hard_link(f.root.join("b.txt"), f.root.join("c.txt")).expect("hard link");

    for opening in 1..=3 {
        drop(f.open());
        assert_eq!(
            f.data_of("a.txt").as_deref(),
            Some("i dati di a.txt"),
            "apertura {opening}: nel dubbio i dati restano"
        );
    }

    std::fs::remove_file(f.root.join("c.txt")).expect("toglie il nome di troppo");
    let ws = f.open();
    assert_everything_followed(&f, &ws, "a.txt", "b.txt");
}

/// **Ricreata con gli stessi byte: né rinomina né cancellazione.** Un client di
/// sync che scarica la nota sotto il nome nuovo e toglie il vecchio lascia un
/// file con lo stesso contenuto e un'altra identità. Non si accoppia
/// ([`copy_then_delete_with_the_same_bytes_is_not_a_rename`]), ma non si sa
/// nemmeno che la nota sia sparita: i dati si tengono finché quel file c'è.
#[test]
fn a_note_recreated_with_the_same_bytes_keeps_its_data_until_the_doubt_ends() {
    let f = Fixture::new();
    f.write("a.txt", "gli stessi byte");
    let mut ws = f.open();
    attach_everything(&f, &mut ws, "a.txt");
    drop(ws);
    f.write("b.txt", "gli stessi byte");
    std::fs::remove_file(f.root.join("a.txt")).unwrap();

    for opening in 1..=3 {
        let ws = f.open();
        assert_eq!(
            f.data_of("a.txt").as_deref(),
            Some("i dati di a.txt"),
            "apertura {opening}: i dati non si tolgono nel dubbio"
        );
        assert!(
            f.data_of("b.txt").is_none() && draft_of(&ws, "b.txt").is_none(),
            "e non passano a una copia"
        );
    }

    std::fs::remove_file(f.root.join("b.txt")).unwrap();
    drop(f.open());
    assert!(
        f.data_of("a.txt").is_none(),
        "senza più un file che possa essere la nota, è una cancellazione"
    );
}

/// Rinominata **e modificata sul posto** ad app chiusa: l'identità è quella, il
/// contenuto no. Non basta per accoppiare, basta per non cancellare.
#[cfg(unix)]
#[test]
fn a_note_renamed_and_edited_in_place_keeps_its_data() {
    use std::io::Write;

    let f = Fixture::new();
    f.write("a.txt", "il testo di prima");
    let mut ws = f.open();
    attach_everything(&f, &mut ws, "a.txt");
    drop(ws);
    f.rename("a.txt", "b.txt");
    std::fs::OpenOptions::new()
        .append(true)
        .open(f.root.join("b.txt"))
        .and_then(|mut file| file.write_all(b" e quello aggiunto"))
        .expect("modifica sul posto");

    for opening in 1..=2 {
        drop(f.open());
        assert_eq!(
            f.data_of("a.txt").as_deref(),
            Some("i dati di a.txt"),
            "apertura {opening}: lo stesso file con un altro contenuto è un dubbio"
        );
    }
}

/// Cambia i permessi di `path` per la durata di `during`. Rende `false` se il
/// guasto non si riproduce (chi gira da root legge comunque).
#[cfg(unix)]
fn while_unreadable(path: &Utf8PathBuf, during: impl FnOnce()) -> bool {
    use std::os::unix::fs::PermissionsExt;

    let set = |mode| {
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(mode)).expect("permessi")
    };
    set(0o000);
    let reproduces = std::fs::read_dir(path).is_err();
    if reproduces {
        during();
    }
    set(0o755);
    reproduces
}

/// **Una cartella dei plugin che non si legge non è una cartella vuota.** Presa
/// per vuota, la rinomina risultava portata dietro per intero: la riga vecchia
/// usciva dall'anagrafe, e alla riapertura la raccolta toglieva i dati rimasti
/// sotto il nome di prima. Bozza e icona, che non stanno lì, seguono subito.
#[cfg(unix)]
#[test]
fn an_unreadable_plugins_folder_does_not_leave_a_rename_half_told() {
    let f = Fixture::new();
    f.write("a.txt", "il contenuto che cambia nome");
    let mut ws = f.open();
    attach_everything(&f, &mut ws, "a.txt");
    drop(ws);
    f.rename("a.txt", "b.txt");

    let plugins = f.root.join(".fub/data/plugins");
    let reproduced = while_unreadable(&plugins, || {
        let mut ws = f.open();
        assert_eq!(
            draft_of(&ws, "b.txt").as_deref(),
            Some("testo mai salvato"),
            "ciò che si può spostare segue subito"
        );
        assert!(
            ws.doc_data_warnings()
                .iter()
                .any(|warning| warning.contains("a.txt")),
            "e ciò che non ha seguito si dice"
        );
        assert!(
            ws.collect_doc_data().is_err(),
            "una raccolta che non sa elencare gli spazi non risponde «zero»"
        );
        ws.store_entries();
    });
    if !reproduced {
        return;
    }

    let ws = f.open();
    assert_everything_followed(&f, &ws, "a.txt", "b.txt");
}

/// Uno spazio che non si è potuto spostare (la cartella dei documenti di un
/// plugin in sola lettura) lascia la rinomina **da finire**, non finita.
#[cfg(unix)]
#[test]
fn a_move_that_failed_is_tried_again_at_the_next_opening() {
    use std::os::unix::fs::PermissionsExt;

    let f = Fixture::new();
    f.write("a.txt", "il contenuto che cambia nome");
    let mut ws = f.open();
    attach_everything(&f, &mut ws, "a.txt");
    drop(ws);
    f.rename("a.txt", "b.txt");

    let spaces = f.space("a.txt").parent().expect("una cartella").to_owned();
    let set = |mode| {
        std::fs::set_permissions(&spaces, std::fs::Permissions::from_mode(mode)).expect("permessi")
    };
    set(0o555);
    if std::fs::create_dir(spaces.join("prova")).is_ok() {
        // Chi gira da root scrive comunque: il guasto non si riproduce.
        set(0o755);
        return;
    }
    let ws = f.open();
    ws.store_entries();
    drop(ws);
    set(0o755);
    assert_eq!(f.data_of("a.txt").as_deref(), Some("i dati di a.txt"));

    let ws = f.open();
    assert_everything_followed(&f, &ws, "a.txt", "b.txt");
}

// --- 6. ciò che si è capito non si perde per strada ---------------------------

/// Una nota con dati, bozza e icona, scritti a vault aperto e poi chiuso.
fn a_note_with_everything(name: &str, body: &str) -> Fixture {
    let f = Fixture::new();
    f.write(name, body);
    let mut ws = f.open();
    attach_everything(&f, &mut ws, name);
    drop(ws);
    f
}

/// Un'apertura fermata prima di leggere, com'è chiudere Fub appena aperto.
fn stopped_opening(f: &Fixture) -> Workspace {
    let mut ws = f.mounted();
    let work = ws.scan_vault().expect("scansione");
    assert!(ws.finish_index(work).interrupted);
    ws
}

fn edit(ws: &mut Workspace, doc: &str, text: &str) {
    ws.write_document(&DocId::new(doc), text, WriteBase::Dictated)
        .expect("scrittura");
}

/// Ciò che fa un client di sync: lo stesso testo sotto il nome nuovo, in un
/// altro file, e il vecchio tolto.
fn recreate(f: &Fixture, from: &str, to: &str) {
    std::fs::copy(f.root.join(from), f.root.join(to)).expect("copia");
    std::fs::remove_file(f.root.join(from)).expect("toglie");
}

fn icon_of(ws: &Workspace, doc: &str) -> Option<String> {
    ws.organization().icons.get(doc).cloned()
}

fn assert_everything_stays(f: &Fixture, ws: &Workspace, doc: &str) {
    assert_eq!(f.data_of(doc), Some(format!("i dati di {doc}")), "{doc}");
    assert_eq!(draft_of(ws, doc).as_deref(), Some("testo mai salvato"));
    assert_eq!(icon_of(ws, doc).as_deref(), Some("📌"));
}

/// Il file che **potrebbe** essere la nota sparita è una nota come le altre:
/// ha la sua riga, e rinominato ad app chiusa si riconosce. Restava senza riga
/// finché durava il dubbio, e la rinomina dopo cancellava i dati **suoi**.
#[test]
fn a_candidate_keeps_its_own_protection_while_the_doubt_lasts() {
    let f = a_note_with_everything("a.txt", "il testo di a");
    recreate(&f, "a.txt", "b.txt");
    let mut ws = f.open();
    attach_everything(&f, &mut ws, "b.txt");
    ws.store_entries();
    drop(ws);
    drop(f.open());

    f.rename("b.txt", "c.txt");
    for _ in 0..2 {
        let ws = f.open();
        assert_everything_followed(&f, &ws, "b.txt", "c.txt");
        assert_eq!(f.data_of("a.txt").as_deref(), Some("i dati di a.txt"));
    }
    // Il nome registrato ha seguito la rinomina: tolta `c`, il dubbio finisce.
    std::fs::remove_file(f.root.join("c.txt")).unwrap();
    drop(f.open());
    assert!(f.data_of("a.txt").is_none(), "nessun file può più essere a");
}

/// E lo stesso una nota estranea, che con quella sparita ha in comune la sola
/// misura.
#[test]
fn an_unrelated_note_of_the_same_size_is_not_part_of_the_doubt() {
    let f = a_note_with_everything("a.txt", "il testo di a");
    recreate(&f, "a.txt", "b.txt");
    let mut ws = f.open();
    edit(&mut ws, "z.txt", "IL TESTO DI Z");
    attach_everything(&f, &mut ws, "z.txt");
    ws.store_entries();
    drop(ws);
    drop(f.open());
    drop(f.open());

    f.rename("z.txt", "y.txt");
    let ws = f.open();
    assert_everything_followed(&f, &ws, "z.txt", "y.txt");
    assert_eq!(f.data_of("a.txt").as_deref(), Some("i dati di a.txt"));
}

/// Apertura fermata, poi la nota rinominata si modifica: in Fub, o in un altro
/// programma che salva sostituendo il file. Identità e contenuto non sono più
/// quelli, ma la coppia si era già riconosciuta.
#[cfg(unix)]
#[test]
fn an_edit_after_a_stopped_opening_does_not_erase_the_rename() {
    for outside in [false, true] {
        let f = a_note_with_everything("a.txt", "il testo di a");
        f.rename("a.txt", "b.txt");
        let mut ws = stopped_opening(&f);
        if !outside {
            edit(&mut ws, "b.txt", "il testo di a, cresciuto in Fub");
            ws.store_entries();
        }
        drop(ws);
        if outside {
            f.write("n.tmp", "il testo di a, cresciuto fuori");
            f.rename("n.tmp", "b.txt");
        }
        let ws = f.open();
        assert_everything_followed(&f, &ws, "a.txt", "b.txt");
    }
}

/// Ricreata da un sync e poi modificata: che sia la stessa nota non si sa, e i
/// dati restano finché quel file c'è, qualunque cosa ci sia scritto dentro.
#[test]
fn an_edit_of_a_recreated_note_does_not_end_the_doubt() {
    let f = a_note_with_everything("a.txt", "il testo di a");
    recreate(&f, "a.txt", "b.txt");
    let mut ws = f.open();
    edit(&mut ws, "b.txt", "tutt'altra lunghezza, scritta in Fub");
    ws.store_entries();
    drop(ws);
    for _ in 0..2 {
        let ws = f.open();
        assert_everything_stays(&f, &ws, "a.txt");
        assert!(
            f.data_of("b.txt").is_none(),
            "e non passano a chi non si sa"
        );
    }
    std::fs::remove_file(f.root.join("b.txt")).unwrap();
    drop(f.open());
    assert!(
        f.data_of("a.txt").is_none(),
        "finito il dubbio, si raccoglie"
    );
}

/// Gli spazi dei plugin in sola lettura per la durata di `during`. `false` se
/// il guasto non si riproduce (chi gira da root scrive comunque).
#[cfg(unix)]
fn while_spaces_are_read_only(f: &Fixture, during: impl FnOnce()) -> bool {
    use std::os::unix::fs::PermissionsExt;

    let spaces = f.space("a.txt").parent().expect("una cartella").to_owned();
    let set = |mode| {
        std::fs::set_permissions(&spaces, std::fs::Permissions::from_mode(mode)).expect("permessi")
    };
    set(0o555);
    let reproduces = std::fs::create_dir(spaces.join("prova")).is_err();
    if reproduces {
        during();
    }
    set(0o755);
    reproduces
}

/// Una mossa fallita si riprova anche se nel frattempo la nota è cambiata.
#[cfg(unix)]
#[test]
fn a_failed_move_is_tried_again_after_an_edit() {
    let f = a_note_with_everything("a.txt", "il testo di a");
    f.rename("a.txt", "b.txt");
    let mut opened = None;
    if !while_spaces_are_read_only(&f, || opened = Some(f.open())) {
        return;
    }
    let mut ws = opened.expect("aperto");
    edit(
        &mut ws,
        "b.txt",
        "modificata dopo il guasto dello spostamento",
    );
    ws.store_entries();
    drop(ws);
    let ws = f.open();
    assert_everything_followed(&f, &ws, "a.txt", "b.txt");
}

/// E anche se la nota ha cambiato nome un'altra volta, ad app chiusa.
#[cfg(unix)]
#[test]
fn a_failed_move_follows_a_second_rename_while_closed() {
    let f = a_note_with_everything("a.txt", "il testo di a");
    f.rename("a.txt", "b.txt");
    if !while_spaces_are_read_only(&f, || drop(f.open())) {
        return;
    }
    f.rename("b.txt", "c.txt");
    let ws = f.open();
    assert_everything_followed(&f, &ws, "a.txt", "c.txt");
    assert_eq!(icon_of(&ws, "b.txt"), None);
}

/// Il nome registrato segue anche la rinomina fatta **in** Fub.
#[cfg(unix)]
#[test]
fn the_recorded_name_follows_a_rename_made_in_the_app() {
    let f = a_note_with_everything("a.txt", "il testo di a");
    f.rename("a.txt", "b.txt");
    drop(stopped_opening(&f));
    let mut ws = stopped_opening(&f);
    ws.rename_document(&DocId::new("b.txt"), &DocId::new("c.txt"))
        .expect("rinomina");
    edit(
        &mut ws,
        "c.txt",
        "e poi modificata, così resta solo il nome",
    );
    ws.store_entries();
    drop(ws);
    let ws = f.open();
    assert_everything_followed(&f, &ws, "a.txt", "c.txt");
}

/// La nota rinominata sta nel cestino: è recuperabile, e con lei i suoi dati.
#[cfg(unix)]
#[test]
fn a_renamed_note_in_the_trash_still_holds_its_old_data() {
    for (restored, to) in [(true, None), (true, Some("q.txt")), (false, None)] {
        let f = a_note_with_everything("a.txt", "il testo di a");
        f.rename("a.txt", "b.txt");
        let mut ws = stopped_opening(&f);
        let trashed = ws.delete_document(&DocId::new("b.txt")).expect("cestina");
        ws.store_entries();
        drop(ws);
        let mut ws = f.open();
        assert_everything_stays(&f, &ws, "a.txt");
        if restored {
            fub_testkit::restore_document(&mut ws, &trashed, to.map(DocId::new))
                .expect("ripristina");
            ws.store_entries();
        } else {
            std::fs::remove_file(f.root.join(trashed.as_str())).expect("svuota");
        }
        drop(ws);
        let ws = f.open();
        if restored {
            assert_everything_followed(&f, &ws, "a.txt", to.unwrap_or("b.txt"));
        } else {
            assert!(f.data_of("a.txt").is_none(), "e svuotato il cestino, no");
        }
    }
}

/// Una nota sparita il cui nome sta **anche** nel cestino (una omonima) resta
/// in sospeso: non si accoppia, e la sua riga non si perde.
#[test]
fn a_catalogue_row_survives_a_namesake_in_the_trash() {
    let f = a_note_with_everything("a.txt", "il testo di a");
    f.write("sub/a.txt", "un'altra a");
    f.write(".trash/a.txt", "una omonima cestinata altrove");
    drop(f.open());
    f.rename("a.txt", "b.txt");
    drop(f.open());
    std::fs::remove_file(f.root.join(".trash/a.txt")).unwrap();
    let ws = f.open();
    assert_everything_followed(&f, &ws, "a.txt", "b.txt");
}

/// Due rinomine in fila ad app chiusa, dove il nome nuovo della prima era
/// quello vecchio della seconda: ognuno segue la sua nota.
#[cfg(unix)]
#[test]
fn a_chain_of_renames_while_closed_moves_every_note() {
    let f = Fixture::new();
    for (name, body) in [
        ("a.txt", "testo di a"),
        ("b.txt", "testo di b, lungo"),
        ("c.txt", "testo di c, ancora più lungo"),
    ] {
        f.write(name, body);
    }
    let mut ws = f.open();
    for name in ["a.txt", "b.txt", "c.txt"] {
        attach_everything(&f, &mut ws, name);
    }
    drop(ws);
    f.rename("c.txt", "d.txt");
    f.rename("b.txt", "c.txt");
    f.rename("a.txt", "b.txt");

    for _ in 0..2 {
        let ws = f.open();
        for (from, to) in [("a.txt", "b.txt"), ("b.txt", "c.txt"), ("c.txt", "d.txt")] {
            assert_eq!(f.data_of(to), Some(format!("i dati di {from}")), "{to}");
            assert_eq!(draft_of(&ws, to).as_deref(), Some("testo mai salvato"));
            assert_eq!(icon_of(&ws, to).as_deref(), Some("📌"));
        }
        assert!(f.data_of("a.txt").is_none(), "e il primo nome resta libero");
    }
}

/// Il nome nuovo era di un'altra nota, che non c'è più da nessuna parte: i dati
/// seguono la nota spostata, e quelli di prima si mettono accanto.
#[cfg(unix)]
#[test]
fn a_rename_over_a_known_note_deletes_nothing() {
    let f = a_note_with_everything("a.txt", "il testo di a");
    f.write("b.txt", "il testo di b, più lungo");
    let ws = f.open();
    f.attach_data("b.txt");
    drop(ws);
    f.rename("a.txt", "b.txt");
    let space = f.space("b.txt");
    let aside = space.with_file_name(format!("{}~displaced", space.file_name().unwrap()));
    for _ in 0..2 {
        drop(f.open());
        assert_eq!(f.data_of("b.txt").as_deref(), Some("i dati di a.txt"));
        assert_eq!(std::fs::read_dir(&aside).expect("quelli di b").count(), 1);
    }
}

/// Due nomi scambiati ad app chiusa: il limite dichiarato. I dati restano
/// ognuno sotto il suo nome, e nessuno si toglie.
#[test]
fn two_swapped_names_lose_nothing() {
    let f = Fixture::new();
    f.write("a.txt", "testo di a");
    f.write("b.txt", "testo di b, lungo");
    let ws = f.open();
    f.attach_data("a.txt");
    f.attach_data("b.txt");
    drop(ws);
    f.rename("b.txt", "t.txt");
    f.rename("a.txt", "b.txt");
    f.rename("t.txt", "a.txt");
    drop(f.open());
    assert_eq!(f.data_of("a.txt").as_deref(), Some("i dati di a.txt"));
    assert_eq!(f.data_of("b.txt").as_deref(), Some("i dati di b.txt"));
}

/// Riconosciuta tardi, e intanto un componente ha scritto dati **nuovi** sotto
/// il nome nuovo: restano al loro posto, e quelli di prima si mettono accanto.
#[cfg(unix)]
#[test]
fn newer_data_under_the_new_name_stay_in_place() {
    let f = a_note_with_everything("a.txt", "il testo di a");
    f.rename("a.txt", "b.txt");
    drop(stopped_opening(&f));
    f.attach_data("b.txt");

    let mut ws = f.open();
    assert_eq!(f.data_of("b.txt").as_deref(), Some("i dati di b.txt"));
    let space = f.space("b.txt");
    let aside = space.with_file_name(format!("{}~displaced", space.file_name().unwrap()));
    let file = std::fs::read_dir(&aside)
        .expect("i dati di prima stanno accanto")
        .next()
        .expect("e dentro ci sono")
        .unwrap();
    assert_eq!(
        std::fs::read_to_string(file.path()).unwrap(),
        "i dati di a.txt"
    );
    assert!(
        ws.doc_data_warnings()
            .iter()
            .any(|warning| warning.contains("~displaced")),
        "e un avviso dice dove"
    );
    assert!(f.data_of("a.txt").is_none());
}

/// Un ripristino che non può riportare lo stato della nota **non riesce**: la
/// voce resta nel cestino, e con lei la protezione di quello stato. Riusciva
/// con un avviso, e la raccolta dopo lo toglieva a una nota viva.
#[cfg(unix)]
#[test]
fn a_restore_that_cannot_bring_the_data_back_leaves_the_note_in_the_trash() {
    let f = a_note_with_everything("a.txt", "il testo di a");
    let mut ws = f.open();
    let trashed = ws.delete_document(&DocId::new("a.txt")).expect("cestina");
    let plugins = f.root.join(".fub/data/plugins");
    if !while_unreadable(&plugins, || {
        assert!(fub_testkit::restore_document(&mut ws, &trashed, None).is_err());
    }) {
        return;
    }
    assert!(!f.root.join("a.txt").exists(), "la nota è ancora cestinata");
    // Anche uno spazio che si legge e non si muove ferma il ripristino.
    while_spaces_are_read_only(&f, || {
        assert!(fub_testkit::restore_document(&mut ws, &trashed, None).is_err());
    });
    assert!(!f.root.join("a.txt").exists(), "la nota è ancora cestinata");
    ws.collect_doc_data().expect("raccolta");
    drop(ws);

    let mut ws = f.open();
    fub_testkit::restore_document(&mut ws, &trashed, None).expect("adesso sì");
    drop(ws);
    drop(f.open());
    assert_eq!(f.data_of("a.txt").as_deref(), Some("i dati di a.txt"));
}
