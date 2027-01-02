//! Il **lotto** (decisione 0011) e l'**origine degli eventi** (decisione 0012) nel kernel.
//!
//! Le due voci sono una sola perché la decisione 0012 dice essa stessa che il campo è
//! «origin *e* l'id di lotto della decisione 0011»: deciderle separate significa deciderle
//! due volte, e la seconda volta con la prima già congelata.
//!
//! Cinque invarianti, e ognuna corrisponde a una decisione del verbale:
//!
//! 1. **Un lotto coalizza `index-updated` e nient'altro.** Gli eventi
//!    per-documento passano tutti: un handler che segue i documenti non deve
//!    cambiare una riga per sopravvivere a un lotto.
//! 2. **Il terminale nomina ciò che il lotto ha toccato**, in ordine di prima
//!    apparizione e senza ripetizioni: è l'insieme su cui chi ridisegna decide.
//! 3. **Un lotto non è una transazione.** Se una scrittura fallisce le altre
//!    restano fatte, e il lotto si chiude lo stesso dicendo cosa ha toccato.
//! 4. **L'origine è chi ha CHIESTO**, non chi ha eseguito — ed è ciò che
//!    permette a un'automazione di riconoscere le proprie scritture.
//! 5. **Il dispatch è rimandato alla chiusura**: dentro un lotto il vault è a
//!    metà di un'operazione, e un handler che vi reagisse vedrebbe uno stato che
//!    non è mai esistito per nessuno.

use std::sync::{Arc, Mutex};

use camino::Utf8PathBuf;
use fub_abi::edit::WriteBase;
use fub_abi::edit::{EditRequest, TextEdit};
use fub_abi::error::{FormatError, PluginError};
use fub_abi::event::{Actor, BatchId, Event, EventKind, EventMask, Notice};
use fub_abi::format::{
    DocumentSource, FormatCapabilities, FormatDescriptor, LinkRewrite, ParseContext, RenderOptions,
};
use fub_abi::model::{DocId, DocumentModel, Link, LinkTarget, Span};
use fub_abi::options::syntax;
use fub_abi::traits::{EventHandler, HostApi};
use fub_abi::FormatProvider;
use fub_kernel::{FormatRegistry, Workspace};

/// Lo stesso provider giocattolo degli altri test del kernel: una riga non
/// vuota è un wikilink. Serve perché il caso vero del lotto è la **rinomina con
/// backlink**, e senza link non c'è niente da riscrivere.
struct LinkListProvider;

impl FormatProvider for LinkListProvider {
    fn descriptor(&self) -> FormatDescriptor {
        FormatDescriptor::text("linklist", "Lista di link (test)", &["lnk"])
    }

    fn capabilities(&self) -> FormatCapabilities {
        FormatCapabilities::of(&[syntax::WIKILINKS])
    }

    fn parse(
        &self,
        source: &DocumentSource,
        ctx: &ParseContext,
    ) -> Result<DocumentModel, FormatError> {
        let source = source.text().unwrap_or_default();
        let mut model = DocumentModel::empty(DocId::new(ctx.doc_id.clone()));
        let mut offset = 0usize;
        for line in source.lines() {
            let span = Span::new(offset, offset + line.len());
            offset += line.len() + 1;
            let page = line.trim();
            if page.is_empty() {
                continue;
            }
            model.links.push(Link {
                target: LinkTarget::wiki(page),
                embed: false,
                span,
                context: None,
            });
        }
        model.text = source.to_string();
        Ok(model)
    }

    fn render_html(
        &self,
        model: &DocumentModel,
        _opts: &RenderOptions,
    ) -> Result<String, FormatError> {
        Ok(format!("<pre>{}</pre>", model.text))
    }

    fn serialize(&self, model: &DocumentModel) -> Result<String, FormatError> {
        Ok(model.text.clone())
    }

    fn rewrite_links(
        &self,
        source: &DocumentSource,
        _ctx: &ParseContext,
        rewrites: &[LinkRewrite],
    ) -> Result<Option<Vec<TextEdit>>, FormatError> {
        let source = source.text().ok_or_else(|| FormatError::Unsupported {
            format: self.descriptor().id,
            got: source.kind(),
        })?;
        let mut edits = Vec::with_capacity(rewrites.len());
        for rewrite in rewrites {
            let slice = source
                .get(rewrite.span.start..rewrite.span.end)
                .ok_or_else(|| {
                    FormatError::Parse("rewrite span outside link-list source".into())
                })?;
            if !matches!(&rewrite.target, LinkTarget::Wiki { .. })
                || LinkTarget::wiki(slice.trim()) != rewrite.target
            {
                return Err(FormatError::Parse(
                    "link changed under link-list rewrite".into(),
                ));
            }
            edits.push(TextEdit::replace(rewrite.span, rewrite.replacement.clone()));
        }
        Ok(Some(edits))
    }
}

struct TempDir(Utf8PathBuf);

impl TempDir {
    fn new(tag: &str) -> Self {
        let base = Utf8PathBuf::from_path_buf(std::env::temp_dir())
            .expect("temp dir non UTF-8")
            .join(format!("fub-lotto-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        std::fs::create_dir_all(&base).expect("crea temp dir");
        TempDir(base)
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn workspace(dir: &Utf8PathBuf) -> Workspace {
    let mut registry = FormatRegistry::new();
    registry
        .register(Box::new(LinkListProvider))
        .expect("nessun conflitto di estensioni");
    let mut ws = Workspace::new(dir, registry).expect("l'apertura del vault riesce");
    // I plugin di prova si dichiarano prima di registrare (§7.3): il
    // kernel non presta capacità a una stringa.
    for plugin in [AUTOMATION, "test.spia"] {
        ws.register_core_feature(plugin, plugin)
            .expect("dichiarato");
    }
    ws.reindex().expect("reindex vault vuoto");
    ws
}

/// Un vault con `Vecchia.lnk` e `n` note che la linkano.
fn with_backlink(dir: &Utf8PathBuf, n: usize) -> Workspace {
    let mut ws = workspace(dir);
    ws.write_document(&DocId::new("Vecchia.lnk"), "", WriteBase::Dictated)
        .unwrap();
    for the in 0..n {
        ws.write_document(
            &DocId::new(format!("src{the}.lnk")),
            "Vecchia",
            WriteBase::Dictated,
        )
        .unwrap();
    }
    ws
}

// ---------------------------------------------------------------------------
// 1-2. Cosa il lotto coalizza, e cosa dice il terminale
// ---------------------------------------------------------------------------

#[test]
fn a_rename_with_backlinks_is_one_redraw_and_not_one_for_source() {
    let dir = TempDir::new("uno-non-n");
    let mut ws = with_backlink(&dir.0, 20);
    let rx = ws.bus().subscribe();

    ws.rename_document(&DocId::new("Vecchia.lnk"), &DocId::new("Nuova.lnk"))
        .unwrap();

    let notices: Vec<Notice> = rx.try_iter().collect();
    let by_kind = |k: EventKind| notices.iter().filter(|n| n.kind() == k).count();

    assert_eq!(
        by_kind(EventKind::IndexUpdated),
        0,
        "dentro un lotto `index-updated` non esce: è l'unico evento senza \
         payload, e N copie dicono quanto ne dice una"
    );
    assert_eq!(
        by_kind(EventKind::BatchEnded),
        1,
        "e al suo posto arriva UN terminale, non uno per sorgente"
    );
    assert_eq!(
        by_kind(EventKind::DocumentChanged),
        20,
        "gli eventi per-documento invece passano tutti: chi li segue non perde \
         niente, ed è la ragione per cui questa voce non chiede a nessuno di \
         migrare"
    );

    let Some(Event::BatchEnded { batch, changed }) = notices
        .iter()
        .find(|n| n.kind() == EventKind::BatchEnded)
        .map(|n| n.event.clone())
    else {
        panic!("il terminale del lotto")
    };
    assert_eq!(
        changed.len(),
        21,
        "le 20 sorgenti riscritte più la nota rinominata: `changed` è l'insieme \
         che chi ridisegna deve considerare stantio"
    );
    assert!(changed.contains(&DocId::new("Nuova.lnk")));
    assert!(
        notices
            .iter()
            .filter(|n| n.kind() != EventKind::BatchEnded)
            .all(|n| n.origin.batch == Some(batch)),
        "ogni evento del lotto porta il suo id: è così che si correla ciò che \
         è successo dentro col terminale che lo chiude"
    );
}

#[test]
fn the_touched_set_has_no_repetitions_and_keeps_the_order_of_what_happened() {
    let dir = TempDir::new("insieme");
    let mut ws = workspace(&dir.0);
    let rx = ws.bus().subscribe();

    ws.batch(|ws| {
        ws.write_document(&DocId::new("b.lnk"), "uno", WriteBase::Dictated)
            .unwrap();
        ws.write_document(&DocId::new("a.lnk"), "due", WriteBase::Dictated)
            .unwrap();
        // Scritta due volte: un documento toccato N volte resta un documento.
        ws.write_document(&DocId::new("b.lnk"), "tre", WriteBase::Dictated)
            .unwrap();
    });

    let Some(Event::BatchEnded { changed, .. }) = rx
        .try_iter()
        .map(|n| n.event)
        .find(|and| matches!(and, Event::BatchEnded { .. }))
    else {
        panic!("il terminale del lotto")
    };
    assert_eq!(
        changed,
        vec![DocId::new("b.lnk"), DocId::new("a.lnk")],
        "ordine di prima apparizione, non alfabetico: è l'ordine in cui le cose \
         sono successe, che è quello che si mostrerebbe a un umano"
    );
}

#[test]
fn a_batch_that_touched_nothing_says_nothing() {
    let dir = TempDir::new("vuoto");
    let mut ws = workspace(&dir.0);
    let rx = ws.bus().subscribe();

    ws.batch(|ws| {
        // Solo letture.
        let _ = ws.documents();
    });

    assert_eq!(
        rx.try_iter().count(),
        0,
        "un lotto senza scritture non emette il terminale: come una modifica \
         senza edit non è una scrittura, un lotto che non ha toccato niente non \
         è una notizia — e un ridisegno chiesto per niente è comunque un \
         ridisegno"
    );
}

#[test]
fn a_nested_batch_joins_the_one_that_is_open() {
    let dir = TempDir::new("annidato");
    let mut ws = with_backlink(&dir.0, 3);
    let rx = ws.bus().subscribe();

    // Una rinomina è già un lotto: dentro un lotto esterno non deve chiuderne
    // uno proprio, o il terminale arriverebbe mentre l'operazione esterna è
    // ancora in corso.
    ws.batch(|ws| {
        ws.rename_document(&DocId::new("Vecchia.lnk"), &DocId::new("Nuova.lnk"))
            .unwrap();
        ws.write_document(&DocId::new("dopo.lnk"), "coda", WriteBase::Dictated)
            .unwrap();
    });

    let terminal_events: Vec<Event> = rx
        .try_iter()
        .map(|n| n.event)
        .filter(|and| matches!(and, Event::BatchEnded { .. }))
        .collect();
    assert_eq!(
        terminal_events.len(),
        1,
        "un terminale solo: {terminal_events:?}"
    );
    let Event::BatchEnded { changed, .. } = &terminal_events[0] else {
        unreachable!()
    };
    assert!(
        changed.contains(&DocId::new("dopo.lnk")),
        "e copre anche ciò che è stato scritto DOPO la rinomina, dentro lo \
         stesso lotto: {changed:?}"
    );
}

// ---------------------------------------------------------------------------
// 3. Un lotto non è una transazione
// ---------------------------------------------------------------------------

#[test]
fn a_batch_does_not_roll_back_and_says_so_by_closing_anyway() {
    let dir = TempDir::new("niente-rollback");
    let mut ws = workspace(&dir.0);
    let a = DocId::new("a.lnk");
    let b = DocId::new("b.lnk");
    ws.write_document(&a, "prima", WriteBase::Dictated).unwrap();
    ws.write_document(&b, "prima", WriteBase::Dictated).unwrap();
    // Una base calcolata adesso e resa stantia da una scrittura che arriva
    // prima che il lotto la usi: è il caso di un'automazione lunga (decisione 0008).
    let base_old = ws.document_revision(&b).unwrap();
    ws.write_document(&b, "qualcun altro", WriteBase::Dictated)
        .unwrap();
    let rx = ws.bus().subscribe();

    let outcome = ws.batch(|ws| {
        ws.write_document(&a, "dopo", WriteBase::Dictated).unwrap();
        ws.apply_edit(
            &b,
            EditRequest::new(base_old, vec![TextEdit::insert(0, "x")]),
        )
    });

    let err = outcome.unwrap_err();
    assert!(
        err.to_string().contains("b.lnk"),
        "chi ha aperto il lotto sa cosa non è andato, dal PROPRIO valore di \
         ritorno: il lotto lo passa intatto invece di inghiottirlo — {err}"
    );
    assert_eq!(
        ws.read_source(&a).unwrap(),
        "dopo",
        "e ciò che era riuscito resta fatto: un lotto non annulla niente. Il \
         tutto-o-niente vuole il journal del §15.2, e prometterlo con un nome \
         (`transaction`, `rollback`) sarebbe farlo credere a chi legge solo la \
         firma"
    );
    assert_eq!(
        ws.read_source(&b).unwrap(),
        "qualcun altro",
        "e la scrittura dell'altro non è stata cancellata: il conflitto del \
         decisione 0008 vale dentro un lotto come fuori"
    );

    let terminal_events: Vec<Event> = rx
        .try_iter()
        .map(|n| n.event)
        .filter(|and| matches!(and, Event::BatchEnded { .. }))
        .collect();
    assert_eq!(
        terminal_events.len(),
        1,
        "il lotto si chiude lo stesso: chi ridisegna deve ridisegnare proprio \
         quando qualcosa è andato storto a metà"
    );
    let Event::BatchEnded { changed, .. } = &terminal_events[0] else {
        unreachable!()
    };
    assert_eq!(
        changed,
        &vec![a],
        "e il terminale nomina ciò che è stato toccato DAVVERO, non ciò che il \
         lotto si proponeva di toccare: chi ridisegna su una nota che non è \
         cambiata paga un giro per niente"
    );
}

// ---------------------------------------------------------------------------
// 4. L'origine è chi ha chiesto
// ---------------------------------------------------------------------------

const AUTOMATION: &str = "test.automa";

/// Un'automazione su-modifica **che scrive**: il caso di 16.2, e quello che
/// senza l'origine si richiama da sé finché il budget del dispatch non tronca.
///
/// Tiene conto di quante volte è stata chiamata su un evento non suo, e
/// `guardia` decide se difendersi con l'origine o no — così il test può
/// mostrare le due storie invece di raccontarne una.
struct Automation {
    guard: bool,
    writes: Arc<Mutex<usize>>,
}

impl EventHandler for Automation {
    fn subscribed(&self) -> EventMask {
        EventMask::of([EventKind::DocumentChanged])
    }

    fn handle(&mut self, notice: &Notice, host: &mut dyn HostApi) -> Result<(), PluginError> {
        if self.guard && notice.origin.actor.is_plugin(AUTOMATION) {
            // Questa l'ho scritta io: non ci reagisco.
            return Ok(());
        }
        let Event::DocumentChanged { .. } = &notice.event else {
            return Ok(());
        };
        let journal = DocId::new("diario.lnk");
        let source = host.read_document(&journal).unwrap_or_default();
        *self.writes.lock().unwrap() += 1;
        // Scrive SEMPRE qualcosa di nuovo: è il caso che una guardia di
        // contenuto non sa fermare, perché il documento è ogni volta diverso.
        host.write_document(&journal, &format!("{source}\nriga"), WriteBase::Dictated)
            .map(|_| ())
    }
}

fn count_writes(tag: &str, guard: bool) -> usize {
    let dir = TempDir::new(tag);
    let mut ws = workspace(&dir.0);
    let writes = Arc::new(Mutex::new(0usize));
    ws.register_event_handler(
        AUTOMATION,
        Box::new(Automation {
            guard,
            writes: writes.clone(),
        }),
    )
    .expect("registrato");
    ws.write_document(&DocId::new("innesco.lnk"), "via", WriteBase::Dictated)
        .unwrap();
    let n = *writes.lock().unwrap();
    n
}

#[test]
fn an_on_change_automation_recognises_its_own_writes_by_the_origin() {
    // Con la guardia: reagisce all'innesco, scrive, e il proprio evento lo
    // riconosce. Due giri in tutto — l'innesco e il `document-changed` del
    // diario, che salta.
    let with = count_writes("automa-con", true);
    assert_eq!(
        with, 1,
        "una scrittura sola: l'automazione ha riconosciuto la propria dall'origine"
    );

    // Senza: ogni scrittura del diario è un `document-changed` che la richiama,
    // e l'unica cosa che la ferma è il budget del dispatch — cioè una rete di
    // sicurezza, non una semantica.
    let without = count_writes("automa-senza", false);
    assert!(
        without > 100,
        "senza la guardia dell'origine l'automazione si richiama da sola fino \
         al troncamento della coda ({without} scritture): è esattamente il buco \
         che la decisione 0012 esiste per chiudere, e un guardiano di CONTENUTO qui non \
         funzionerebbe — il diario è ogni volta diverso"
    );
}

#[test]
fn the_actor_of_a_plugin_write_is_the_plugin_and_of_a_shell_write_is_the_user() {
    let dir = TempDir::new("attori");
    let mut ws = workspace(&dir.0);
    ws.register_event_handler(
        AUTOMATION,
        Box::new(Automation {
            guard: true,
            writes: Arc::new(Mutex::new(0)),
        }),
    )
    .expect("registrato");
    let rx = ws.bus().subscribe();

    ws.write_document(&DocId::new("innesco.lnk"), "via", WriteBase::Dictated)
        .unwrap();

    let mut for_doc: Vec<(String, Actor)> = rx
        .try_iter()
        .filter_map(|n| match n.event {
            Event::DocumentChanged { id, .. } => Some((id.0, n.origin.actor)),
            _ => None,
        })
        .collect();
    for_doc.sort_by(|a, b| a.0.cmp(&b.0));

    assert_eq!(
        for_doc,
        vec![
            (
                "diario.lnk".to_string(),
                Actor::Plugin {
                    id: AUTOMATION.to_string()
                }
            ),
            ("innesco.lnk".to_string(), Actor::User),
        ],
        "l'attore è chi ha CHIESTO: la nota l'ha scritta la shell, il diario \
         l'ha voluto il plugin di propria iniziativa"
    );
}

#[test]
fn the_watcher_is_a_distinct_actor_because_that_write_did_not_pass_from_us() {
    let dir = TempDir::new("watcher");
    let mut ws = workspace(&dir.0);
    let id = DocId::new("fuori.lnk");
    ws.write_document(&id, "nostra", WriteBase::Dictated)
        .unwrap();
    let rx = ws.bus().subscribe();

    // Un'altra app scrive il file, e il watcher ce lo riferisce.
    std::fs::write(dir.0.join("fuori.lnk"), "loro").unwrap();
    ws.sync_path(&dir.0.join("fuori.lnk")).unwrap();

    let attori: Vec<Actor> = rx
        .try_iter()
        .filter(|n| n.kind() == EventKind::DocumentChanged)
        .map(|n| n.origin.actor)
        .collect();
    assert_eq!(
        attori,
        vec![Actor::Watcher],
        "è l'unica origine che dice «il vault è cambiato senza passare da noi», \
         e senza di essa la shell non può distinguere il lavoro di un'altra \
         app dalla propria riscrittura dei link"
    );
}

#[test]
fn what_the_kernel_does_on_its_own_is_not_attributed_to_anyone_else() {
    let dir = TempDir::new("kernel");
    let mut ws = workspace(&dir.0);
    let rx = ws.bus().subscribe();
    ws.reindex().unwrap();

    let attori: Vec<Actor> = rx.try_iter().map(|n| n.origin.actor).collect();
    assert!(
        !attori.is_empty() && attori.iter().all(|a| *a == Actor::Kernel),
        "apertura del vault e indice sono del kernel: intestarli all'utente \
         direbbe a un'automazione «questa l'hai chiesta tu» all'avvio, cioè \
         nel momento in cui non ha chiesto niente ({attori:?})"
    );
}

// ---------------------------------------------------------------------------
// 5. Il dispatch è rimandato alla chiusura
// ---------------------------------------------------------------------------

/// Registra, per ogni evento che riceve, cosa vedeva il vault in quel momento.
struct Spy(Arc<Mutex<Vec<(String, usize)>>>);

impl EventHandler for Spy {
    fn subscribed(&self) -> EventMask {
        EventMask::all()
    }

    fn handle(&mut self, notice: &Notice, host: &mut dyn HostApi) -> Result<(), PluginError> {
        let count = host.list_documents(None)?.items.len();
        self.0
            .lock()
            .unwrap()
            .push((format!("{:?}", notice.kind()), count));
        Ok(())
    }
}

#[test]
fn inside_a_batch_no_handler_sees_the_vault_halfway_through() {
    let dir = TempDir::new("mai-a-meta");
    let mut ws = workspace(&dir.0);
    let seen = Arc::new(Mutex::new(Vec::new()));
    ws.register_event_handler("test.spia", Box::new(Spy(seen.clone())))
        .expect("registrato");

    ws.batch(|ws| {
        for the in 0..5 {
            ws.write_document(&DocId::new(format!("n{the}.lnk")), "x", WriteBase::Dictated)
                .unwrap();
        }
    });

    let seen = seen.lock().unwrap();
    assert!(!seen.is_empty(), "gli eventi sono arrivati");
    assert!(
        seen.iter().all(|(_, count)| *count == 5),
        "ogni handler ha visto il vault COMPLETO: dentro il lotto il dispatch è \
         rimandato, perché uno stato a metà di un'operazione non è mai esistito \
         per nessuno — {seen:?}"
    );
    assert_eq!(
        seen.last().map(|(kind, _)| kind.as_str()),
        Some("BatchEnded"),
        "e il terminale arriva per ultimo, dopo ciò che il lotto ha fatto"
    );
}

/// Come [`Spy`], per i soli guasti: `EventMask::all` non li comprende.
struct TroubleSpy(Arc<Mutex<Vec<EventKind>>>);

impl EventHandler for TroubleSpy {
    fn subscribed(&self) -> EventMask {
        EventMask::of([EventKind::Trouble])
    }

    fn handle(&mut self, notice: &Notice, _host: &mut dyn HostApi) -> Result<(), PluginError> {
        self.0.lock().unwrap().push(notice.kind());
        Ok(())
    }
}

/// Chi segnala una riconciliazione fallita tiene il workspace in prestito
/// esclusivo: il guasto si accoda, e gli handler lo sentono al drenaggio.
#[test]
fn a_failed_catch_up_is_queued_and_not_dispatched_on_the_spot() {
    let dir = TempDir::new("riconciliazione-fallita");
    let mut ws = workspace(&dir.0);
    let seen = Arc::new(Mutex::new(Vec::new()));
    ws.register_event_handler("test.spia", Box::new(TroubleSpy(seen.clone())))
        .expect("registrato");

    ws.note_catch_up_failure(fub_kernel::KernelError::NoProvider("prova".into()));
    assert!(seen.lock().unwrap().is_empty(), "nessun handler sul posto");

    ws.write_document(&DocId::new("n.lnk"), "x", WriteBase::Dictated)
        .unwrap();
    let seen = seen.lock().unwrap();
    assert!(!seen.is_empty(), "il guasto arriva col primo drenaggio");
}

#[test]
fn a_batch_id_is_new_every_time() {
    let dir = TempDir::new("id");
    let mut ws = workspace(&dir.0);
    let rx = ws.bus().subscribe();

    let mut ids = Vec::new();
    for the in 0..3 {
        ws.batch(|ws| {
            ws.write_document(&DocId::new(format!("n{the}.lnk")), "x", WriteBase::Dictated)
                .unwrap();
        });
    }
    for n in rx.try_iter() {
        if let Event::BatchEnded { batch, .. } = n.event {
            ids.push(batch);
        }
    }
    assert_eq!(ids.len(), 3);
    let unique: std::collections::BTreeSet<u64> = ids.iter().map(|BatchId(n)| *n).collect();
    assert_eq!(
        unique.len(),
        3,
        "due lotti diversi hanno id diversi: è l'unica cosa che l'identità \
         promette, e basta a correlare gli eventi col loro terminale"
    );
}

/// **Chi muore dentro un lotto non porta con sé il dispatch.**
///
/// È il difetto che il `Drop` di `Lotto` esiste per non avere: con la chiusura
/// scritta come una riga *dopo* la chiamata, un panico dentro `f` la saltava, il
/// campo del lotto restava pieno, e da lì in poi ogni drenaggio trovava
/// `batch.is_some()` e tornava subito — per sempre, e senza dire niente.
///
/// Il panico si produce come lo produce la vita — dentro `f`, non fabbricato
/// attorno — e l'hook tace per la sua durata, o una traccia stampata farebbe
/// sembrare rotto un banco verde.
#[test]
fn a_panic_inside_a_batch_does_not_leave_the_batch_open() {
    let dir = TempDir::new("panico");
    let mut ws = workspace(&dir.0);
    let seen = Arc::new(Mutex::new(Vec::new()));
    ws.register_event_handler("test.spia", Box::new(Spy(seen.clone())))
        .expect("registrato");

    let hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(|_| {}));
    let outcome = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        ws.batch(|ws| {
            ws.write_document(&DocId::new("dentro.lnk"), "x", WriteBase::Dictated)
                .unwrap();
            panic!("a metà del lotto");
        })
    }));
    std::panic::set_hook(hook);
    assert!(outcome.is_err(), "il misfatto deve essere successo");

    // Il vault è di nuovo un vault: un'operazione qualunque arriva agli handler.
    ws.write_document(&DocId::new("dopo.lnk"), "y", WriteBase::Dictated)
        .unwrap();
    let seen = seen.lock().unwrap();
    assert!(
        !seen.is_empty(),
        "il lotto è rimasto aperto: `dispatch_pending` trova `batch.is_some()` e \
         torna subito, quindi da qui in poi nessun handler riceve più niente e \
         nessuno dice perché — la coda del vault è morta con chi è panicato dentro"
    );
}
