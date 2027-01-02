//! Il **cestino** come `ViewProvider` — e la prova che una view sa fare anche
//! ciò che finora aveva fatto solo un pannello cablato.
//!
//! Il §1.2 chiedeva di migrare cestino e cronologia al protocollo dichiarativo
//! come dogfooding, e il cestino è il primo dei due perché non gli manca niente:
//! l'elenco è una capacità di lettura del contratto
//! ([`VaultRead::list_trash`](fub_abi::traits::VaultRead::list_trash)), e le due
//! azioni che compie — ripristinare e svuotare — sono **comandi del registro**
//! che esistono da prima (`trash.restore`, `trash.empty`, in
//! [`crate::commands`]). Questa view non ha una capacità sua: chiede quello che
//! chiederebbe un plugin di terzi.
//!
//! # Una view non chiede con una finestra: chiede con l'albero che sta disegnando
//!
//! È la cosa che la migrazione ha trovato, e non era prevista. Il pannello
//! nativo aveva due domande da fare — *«svuoto davvero?»* e *«il path è di nuovo
//! occupato: la ripristino con un altro nome?»* — e le faceva con la modale
//! della shell, che è una capacità che un provider **non ha** e che non gli
//! serve avere: `ViewUpdate` non ha un `Confirm`, e aggiungerlo avrebbe messo
//! nel contratto un secondo modo di disegnare (una finestra descritta a parole,
//! fuori dall'albero) accanto a quello che c'è già.
//!
//! La domanda si disegna: [`ViewUpdate::Replace`] con un albero in cui, al posto
//! del bottone che l'ha aperta, c'è la domanda e i suoi bottoni, dentro un nodo
//! [`UiNode::confirmation`] che le dà Esc e il fuoco. La domanda in corso sta in
//! [`TrashView`], **per esemplare** — due cestini aperti non si rubano la
//! conferma a vicenda — e sparisce appena si risponde, o col processo: non sta
//! nello stato di vista, che sopravvive al riavvio (IMP-110). La risposta costa
//! un giro in più di `on_action`, che è esattamente quello che costerebbe una
//! modale.
//!
//! Ne segue una proprietà che la modale non aveva: la domanda **è nel pannello**,
//! cioè accanto alle cose di cui parla, e chi la lascia lì aperta non blocca il
//! resto dell'app.
//!
//! # Il nome libero lo propone chi ripristina
//!
//! `trash.restore` senza `to` fallisce con
//! [`PluginError::AlreadyExists`](fub_abi::error::PluginError::AlreadyExists) se
//! il path d'origine è di nuovo occupato — «il kernel non inventa nomi al posto
//! dell'utente» (decisione 0058) — e questa view fa quel che faceva la shell:
//! chiede a [`VaultRead::free_name`](fub_abi::traits::VaultRead::free_name) un
//! nome che si può usare e lo mette **in un campo modificabile**, che è la
//! differenza fra proporre e decidere. Il campo porta il nome senza la cartella,
//! e la nota torna nella sua: chi la vuole altrove scrive il path. La convenzione dei nomi resta una sola,
//! ed è del kernel.

use std::collections::{BTreeSet, HashMap};
use std::sync::atomic::{AtomicBool, Ordering};

use fub_abi::command::{CommandEffect, CommandOutcome};
use fub_abi::error::PluginError;
use fub_abi::event::{EventKind, EventMask};
use fub_abi::model::DocId;
use fub_abi::session::ContextMask;
use fub_abi::text::{Arg, StringCatalog, Text};
use fub_abi::traits::{
    HostApi, ReadApi, TrashEntry, ViewInstance, ViewInterests, ViewProvider, ViewSpec, ViewSurface,
};
use fub_abi::ui::{ActionRef, Intent, UiAction, UiKind, UiNode, ViewUpdate};

/// I due comandi del registro che questa view invoca.
///
/// Sono **stringhe scritte qui** e non le costanti di [`crate::commands`], e la
/// prima stesura le importava: il presidio `i_moduli_non_si_parlano` l'ha
/// fermata dicendo che si stava sbloccando la §16.3, e aveva ragione a fermarla
/// — ma la riparazione non è lo split, è che quell'import era **la forma
/// sbagliata di dogfooding**. L'id di un comando è un nome del *registro*, cioè
/// del contratto: è ciò che scriverebbe un plugin di terzi, che non ha i nostri
/// `const` fra le mani e non li avrà mai. Importarlo dava a questa view una
/// dipendenza di compilazione che il suo modello — «chiedo quello che
/// chiederebbe un plugin» — non può avere.
///
/// Che le due stringhe restino i due comandi che esistono non è affidato a
/// questa prosa: `tests/trash_view_e2e.rs` le cerca fra le `CommandSpec`
/// registrate, ed è rosso se un id cambia. È lo stesso scambio del §16.6 — un
/// accoppiamento che diventa un presidio invece di un import.
const TRASH_RESTORE: &str = "trash.restore";
const TRASH_EMPTY: &str = "trash.empty";

/// Id del provider (spazio dati/registrazione) e id della view che offre.
pub const TRASH_ID: &str = "fub.trash";
/// Id della `ViewSpec`: è ciò con cui la shell chiede questa view al kernel.
pub const TRASH_VIEW: &str = "trash";

/// Ripristina una voce: l'id della voce e il suo path d'origine stanno nel
/// payload, che è il proprietario giusto (§2.7).
const RESTORE: &str = "restore";
/// Ripristina con il nome che sta nel campo [`NAME_FIELD`]: è la risposta alla
/// domanda che nasce da un path di nuovo occupato.
const RESTORE_AS: &str = "restore_as";
/// Chiedi conferma prima di svuotare, e — al secondo giro — svuota.
const EMPTY: &str = "empty";
const EMPTY_CONFIRM: &str = "empty_confirm";
/// Rinuncia alla domanda in corso, dal bottone o da Esc.
const CANCEL: &str = "cancel";

/// Le chiavi del payload.
const ENTRY: &str = "entry";
const ORIGINAL: &str = "original";

/// Il campo in cui si legge (e si corregge) il nome proposto.
const NAME_FIELD: &str = "name";

/// La chiave sotto cui le versioni di prima ricordavano la domanda in corso
/// nello stato di vista. Non si scrive più (vedi [`TrashView`]): si legge solo
/// per toglierla, perché una domanda «Svuoto davvero?» rimasta lì da un avvio
/// di prima è a un clic dalla distruzione del cestino (IMP-110).
const LEGACY_ASK: &str = "ask";

/// La chiave del bottone «Svuota il cestino», che la sua domanda eredita:
/// chiusa la domanda, il fuoco torna al bottone.
const EMPTY_KEY: &str = "trash-empty";

const VIEW_TITLE: &str = "view_title";
const IS_EMPTY: &str = "is_empty";
const RESTORE_LABEL: &str = "restore";
const EMPTY_LABEL: &str = "empty";
const CANCEL_LABEL: &str = "cancel";
const DELETED_AT: &str = "deleted_at";
const CONFIRM_EMPTY: &str = "confirm_empty";
/// La stessa domanda con una voce sola: il plurale si sceglie con una chiave
/// per forma, come nel resto dei cataloghi del kernel (UX-031).
const CONFIRM_EMPTY_ONE: &str = "confirm_empty.one";
/// Le voci che svuotare non tocca, sotto la domanda o al posto del bottone.
const KEPT: &str = "kept";
const KEPT_ONE: &str = "kept.one";
const EXISTS_AGAIN: &str = "exists_again";
const RESTORE_FAILED: &str = "restore_failed";
/// Gli stessi rifiuti col perché nella lingua di chi legge: quello dell'errore
/// è il solo percorso, o la prosa del kernel.
const RESTORE_TAKEN: &str = "restore_failed.taken";
const RESTORE_BAD_NAME: &str = "restore_failed.bad_name";
const RESTORE_CHANGED: &str = "restore_failed.changed";
const RESTORE_DISK: &str = "restore_failed.disk";
const EMPTY_FAILED: &str = "empty_failed";
const EMPTY_DISK: &str = "empty_failed.disk";
const GONE: &str = "gone";

/// Le stringhe del cestino. Vedi [`backlinks::catalog`](crate::backlinks::catalog)
/// per il perché stiano nel componente e non nella shell.
pub fn catalog() -> Vec<StringCatalog> {
    vec![
        StringCatalog::new("it")
            .with(VIEW_TITLE, "Cestino")
            .with(IS_EMPTY, "Il cestino è vuoto.")
            .with(RESTORE_LABEL, "Ripristina")
            .with(EMPTY_LABEL, "Svuota il cestino")
            .with(CANCEL_LABEL, "Annulla")
            .with(DELETED_AT, "Cestinata il {when}")
            .with(
                CONFIRM_EMPTY,
                "Distruggo definitivamente {count} voci del cestino? Non si torna indietro.",
            )
            .with(
                KEPT,
                "Svuotare non tocca {count} voci: non le ha cestinate Fub, o stanno ancora \
                 arrivando. Le ripristini da qui o le togli dalla cartella «.trash».",
            )
            .with(
                KEPT_ONE,
                "Svuotare non tocca una voce: non l'ha cestinata Fub, o sta ancora arrivando. \
                 La ripristini da qui o la togli dalla cartella «.trash».",
            )
            .with(
                CONFIRM_EMPTY_ONE,
                "Distruggo definitivamente una voce del cestino? Non si torna indietro.",
            )
            .with(
                EXISTS_AGAIN,
                "«{doc}» esiste di nuovo. Con che nome la ripristino?",
            )
            .with(RESTORE_FAILED, "Non ho ripristinato «{doc}»: {reason}")
            .with(
                RESTORE_TAKEN,
                "Non ho ripristinato «{doc}»: quel nome è già preso. Scegline un altro.",
            )
            .with(
                RESTORE_BAD_NAME,
                "Non ho ripristinato «{doc}»: quel nome non si può usare. Scegline un altro.",
            )
            .with(
                RESTORE_CHANGED,
                "Non ho ripristinato «{doc}»: nel frattempo è cambiata. Riprova.",
            )
            .with(
                RESTORE_DISK,
                "Non ho ripristinato «{doc}»: il file non si è potuto leggere o scrivere.",
            )
            .with(EMPTY_FAILED, "Non ho svuotato il cestino: {reason}")
            .with(
                EMPTY_DISK,
                "Non ho svuotato tutto il cestino: qualche file non si è potuto togliere dal \
                 disco.",
            )
            .with(GONE, "«{doc}» non è più nel cestino."),
        StringCatalog::new("en")
            .with(VIEW_TITLE, "Trash")
            .with(IS_EMPTY, "The trash is empty.")
            .with(RESTORE_LABEL, "Restore")
            .with(EMPTY_LABEL, "Empty the trash")
            .with(CANCEL_LABEL, "Cancel")
            .with(DELETED_AT, "Trashed on {when}")
            .with(
                CONFIRM_EMPTY,
                "Permanently destroy {count} trash entries? There is no way back.",
            )
            .with(
                KEPT,
                "Emptying leaves {count} entries alone: Fub did not trash them, or they are \
                 still arriving. Restore them here or remove them from the «.trash» folder.",
            )
            .with(
                KEPT_ONE,
                "Emptying leaves one entry alone: Fub did not trash it, or it is still \
                 arriving. Restore it here or remove it from the «.trash» folder.",
            )
            .with(
                CONFIRM_EMPTY_ONE,
                "Permanently destroy one trash entry? There is no way back.",
            )
            .with(
                EXISTS_AGAIN,
                "«{doc}» exists again. What name should it take?",
            )
            .with(RESTORE_FAILED, "Could not restore «{doc}»: {reason}")
            .with(
                RESTORE_TAKEN,
                "Could not restore «{doc}»: that name is already taken. Choose another one.",
            )
            .with(
                RESTORE_BAD_NAME,
                "Could not restore «{doc}»: that name cannot be used. Choose another one.",
            )
            .with(
                RESTORE_CHANGED,
                "Could not restore «{doc}»: it changed in the meantime. Try again.",
            )
            .with(
                RESTORE_DISK,
                "Could not restore «{doc}»: the file could not be read or written.",
            )
            .with(EMPTY_FAILED, "Could not empty the trash: {reason}")
            .with(
                EMPTY_DISK,
                "Could not empty the whole trash: some files could not be removed from the disk.",
            )
            .with(GONE, "«{doc}» is no longer in the trash."),
    ]
}

/// Il pannello cestino.
///
/// # La domanda vive in memoria, e muore col processo
///
/// La domanda in corso deve sopravvivere fra due `render_view`, e per esemplare:
/// due cestini aperti non devono passarsi la conferma di svuotamento, che è il
/// modo peggiore di distruggere qualcosa. Per questo è una mappa per esemplare
/// e non un campo solo. Non sta nello stato di vista, che dura fra un avvio e
/// l'altro: ritrovare al riavvio «Distruggo definitivamente…?» con il sì pronto
/// sotto il dito vuol dire un clic da una distruzione che nessuno ricorda di
/// aver chiesto (IMP-110). Si chiude con una risposta o con la fine del
/// processo.
#[derive(Default)]
pub struct TrashView {
    /// esemplare → la domanda in corso.
    asking: HashMap<String, Question>,
}

/// La domanda in corso in un esemplare del cestino.
struct Question {
    ask: Ask,
    /// Un disegno ha trovato il cestino diverso da come la domanda lo diceva.
    /// Da lì la domanda è finita: non torna da sé se poi il cestino ritorna
    /// com'era, perché chi guarda l'ha già vista sparire.
    over: AtomicBool,
}

enum Ask {
    /// «Svuoto davvero?», con le voci di cui parla: una nota cestinata dopo non
    /// è fra quelle che si è chiesto di distruggere.
    Empty { entries: BTreeSet<Print> },
    /// «Il path è di nuovo occupato: con che nome?», con il nome proposto.
    Restore { entry: Print, name: String },
}

/// Quale voce è, e non solo dove sta: id, origine, istante e misura.
///
/// L'id da solo non basta: `.trash/Uno.md`, tolto dal cestino, è di nuovo il
/// posto della prossima nota che si chiama `Uno`, e una conferma data per la
/// prima distruggerebbe la seconda.
type Print = (String, String, u64, u64);

fn print_of(entry: &TrashEntry) -> Print {
    (
        entry.id.0.clone(),
        entry.original.0.clone(),
        entry.deleted_at,
        entry.size,
    )
}

impl Question {
    fn new(ask: Ask) -> Self {
        Question {
            ask,
            over: AtomicBool::new(false),
        }
    }

    /// La domanda, se parla ancora di queste voci; se no è finita per sempre.
    /// `emptiable` sono, fra le `entries`, quelle che svuotare distruggerebbe.
    fn still_about(&self, entries: &[TrashEntry], emptiable: &[TrashEntry]) -> Option<&Ask> {
        let holds = match &self.ask {
            Ask::Empty { entries: asked } => {
                !emptiable.is_empty() && prints(emptiable).is_subset(asked)
            }
            Ask::Restore { entry, .. } => entries.iter().any(|e| print_of(e) == *entry),
        };
        if !holds {
            self.over.store(true, Ordering::Relaxed);
        }
        (!self.over.load(Ordering::Relaxed)).then_some(&self.ask)
    }
}

impl TrashView {
    fn ask(&mut self, instance: &ViewInstance, ask: Ask) {
        self.asking
            .insert(instance.instance.clone(), Question::new(ask));
    }

    /// Ridisegna con la domanda di questo esemplare, se ce n'è una.
    fn redraw(
        &self,
        instance: &ViewInstance,
        host: &dyn ReadApi,
        warning: Option<Text>,
    ) -> Result<ViewUpdate, PluginError> {
        Ok(ViewUpdate::Replace {
            root: tree(host, warning, self.asking.get(&instance.instance))?,
        })
    }
}

impl ViewProvider for TrashView {
    fn interests(&self, _instance: &ViewInstance) -> ViewInterests {
        ViewInterests {
            // Il cestino può riempirsi o svuotarsi da un'altra finestra, o da
            // Obsidian che condivide `.trash/`: invecchia con l'indice.
            refresh: EventMask::of([EventKind::IndexUpdated, EventKind::BatchEnded]),
            // Quali note ci sono dentro non dipende da quale nota si guarda.
            follows: ContextMask::default(),
        }
    }

    fn views(&self) -> Vec<ViewSpec> {
        vec![
            // Chiuso di suo: il cestino è un posto in cui si va, non uno che si
            // guarda mentre si scrive. Era la stessa cosa che diceva la shell
            // tenendolo dietro un pulsante, detta dove la può leggere anche chi
            // non è questa shell.
            ViewSpec::new(TRASH_VIEW, Text::key(VIEW_TITLE), ViewSurface::LeftSidebar)
                .with_icon("trash")
                .ordered(3),
        ]
    }

    fn render_view(
        &self,
        instance: &ViewInstance,
        host: &dyn ReadApi,
    ) -> Result<UiNode, PluginError> {
        tree(host, None, self.asking.get(&instance.instance))
    }

    fn on_action(
        &mut self,
        instance: &ViewInstance,
        action: UiAction,
        host: &mut dyn HostApi,
    ) -> Result<ViewUpdate, PluginError> {
        // La domanda che le versioni di prima avevano lasciato nello stato di
        // vista: al primo gesto sul pannello se ne va dal disco. Disegnata non
        // lo è più comunque, perché `tree` non la legge.
        if host.view_state(LEGACY_ASK)?.is_some() {
            host.set_view_state(LEGACY_ASK, None)?;
        }
        match action.action.0.as_str() {
            // Ripristina, e se il path è tornato occupato **chiedi** invece di
            // decidere: la domanda diventa un pezzo dell'albero.
            RESTORE => {
                let (entry, original) = match two_ids(&action.payload) {
                    Some(two) => two,
                    None => return Ok(ViewUpdate::None),
                };
                // Chi ripristina una voce non sta più rispondendo a «Svuoto
                // davvero?».
                if matches!(
                    self.asking.get(&instance.instance),
                    Some(Question {
                        ask: Ask::Empty { .. },
                        ..
                    })
                ) {
                    self.asking.remove(&instance.instance);
                }
                match host.run_command(TRASH_RESTORE, serde_json::json!({ ENTRY: entry })) {
                    Ok(outcome) => Ok(open_restored(outcome, original)),
                    Err(PluginError::AlreadyExists(_)) => {
                        let now = host.list_trash()?;
                        if let Some(found) = now
                            .iter()
                            .find(|e| e.id.0 == entry && e.original.0 == original)
                        {
                            let free = host.free_name(&found.original).0;
                            let name = free.rsplit('/').next().unwrap_or(&free).to_string();
                            let entry = print_of(found);
                            self.ask(instance, Ask::Restore { entry, name });
                        }
                        self.redraw(instance, host, None)
                    }
                    // Ogni altro guasto è **un altro guasto**, e dirlo con la
                    // domanda sbagliata è il difetto che il §12.2 aveva già
                    // trovato in questo stesso punto quando stava nella shell:
                    // con un disco pieno si vedeva «esiste già».
                    Err(and) => self.redraw(
                        instance,
                        host,
                        Some(not_restored(&DocId::new(&original), &and)),
                    ),
                }
            }
            // La risposta alla domanda: il nome sta nel campo, che l'utente può
            // aver corretto. Vuoto = il nome proposto non c'è più, e non si
            // ripristina niente a caso.
            RESTORE_AS => {
                let new = action
                    .text_field(NAME_FIELD)
                    .unwrap_or_default()
                    .trim()
                    .to_string();
                let Some(Question {
                    ask: Ask::Restore { entry, name },
                    ..
                }) = self.asking.get_mut(&instance.instance)
                else {
                    return self.redraw(instance, host, None);
                };
                if new.is_empty() {
                    return self.redraw(instance, host, None);
                }
                // La voce di cui si parlava non c'è più, e al suo posto può
                // essercene un'altra: il nome scritto non è per lei.
                if !host.list_trash()?.iter().any(|e| print_of(e) == *entry) {
                    let doc = display_name(&DocId::new(&entry.1));
                    self.asking.remove(&instance.instance);
                    let gone = Text::message(GONE, vec![Arg::text("doc", doc)]);
                    return self.redraw(instance, host, Some(gone));
                }
                // La domanda resta finché la nota non è tornata: un nome
                // occupato si corregge lì, senza ricominciare.
                name.clone_from(&new);
                let new = named_beside(&entry.1, &new);
                let entry = entry.0.clone();
                match host.run_command(
                    TRASH_RESTORE,
                    serde_json::json!({ ENTRY: entry, "to": new }),
                ) {
                    Ok(outcome) => {
                        self.asking.remove(&instance.instance);
                        Ok(open_restored(outcome, new))
                    }
                    Err(and) => {
                        self.redraw(instance, host, Some(not_restored(&DocId::new(&new), &and)))
                    }
                }
            }
            // Svuotare è l'unica cosa da cui non si torna indietro (lo dice la
            // `CommandScope` di `trash.empty`, che è `irreversible`): si chiede,
            // e la domanda porta il conto di ciò che sta per sparire.
            EMPTY => {
                let entries = prints(&host.list_emptiable_trash()?);
                if entries.is_empty() {
                    // Le voci che c'erano se ne sono andate intanto: il
                    // disegno vecchio non resta con un bottone a vuoto.
                    return self.redraw(instance, host, None);
                }
                self.ask(instance, Ask::Empty { entries });
                self.redraw(instance, host, None)
            }
            // Il sì vale solo per la domanda in corso in questo esemplare: un
            // `empty_confirm` arrivato senza — da un albero vecchio, da un
            // altro esemplare — non svuota niente.
            EMPTY_CONFIRM => {
                let question = self.asking.remove(&instance.instance);
                let Some(question) = question.filter(|q| matches!(q.ask, Ask::Empty { .. })) else {
                    return self.redraw(instance, host, None);
                };
                // Intanto è arrivata una nota di cui la domanda non parlava: si
                // chiede di nuovo, col conto di adesso.
                let now = host.list_emptiable_trash()?;
                if question.still_about(&now, &now).is_none() {
                    if !now.is_empty() {
                        let entries = prints(&now);
                        self.ask(instance, Ask::Empty { entries });
                    }
                    return self.redraw(instance, host, None);
                }
                let outcome = host.run_command(TRASH_EMPTY, serde_json::Value::Null);
                let warning = outcome.err().map(|and| {
                    tracing::warn!(target: "fub.trash", "svuotare il cestino: {and}");
                    match and {
                        PluginError::Io(_) => Text::key(EMPTY_DISK),
                        other => Text::message(
                            EMPTY_FAILED,
                            vec![Arg::text("reason", other.message().to_string())],
                        ),
                    }
                });
                self.redraw(instance, host, warning)
            }
            // Il «no», dal bottone o da Esc (la shell manda la stessa azione).
            CANCEL => {
                self.asking.remove(&instance.instance);
                self.redraw(instance, host, None)
            }
            _ => Ok(ViewUpdate::None),
        }
    }
}

/// Perché `doc` non è tornata, con una frase per specie: la forma da log
/// dell'errore («already exists: Nota.md») resta nel registro. Una specie senza
/// frase sua porta il messaggio di chi ha rifiutato.
fn not_restored(doc: &DocId, error: &PluginError) -> Text {
    tracing::warn!(target: "fub.trash", "ripristino di {doc}: {error}");
    let name = Arg::text("doc", display_name(doc));
    let key = match error {
        PluginError::AlreadyExists(_) => RESTORE_TAKEN,
        PluginError::NotFound(_) => GONE,
        PluginError::Conflict(_) => RESTORE_CHANGED,
        PluginError::BadArgs(_) => RESTORE_BAD_NAME,
        PluginError::Io(_) => RESTORE_DISK,
        other => {
            let reason = Arg::text("reason", other.message().to_string());
            return Text::message(RESTORE_FAILED, vec![name, reason]);
        }
    };
    Text::message(key, vec![name])
}

fn prints(entries: &[TrashEntry]) -> BTreeSet<Print> {
    entries.iter().map(print_of).collect()
}

/// Apre la nota ripristinata dove il comando dice che è tornata: il nome
/// scritto può non avere l'estensione, che la aggiunge lui. `asked` è il posto
/// chiesto, per un comando che non lo dice.
fn open_restored(outcome: CommandOutcome, asked: String) -> ViewUpdate {
    let doc_id = match outcome.effect {
        CommandEffect::Navigate { doc } => doc.0,
        _ => asked,
    };
    ViewUpdate::Navigate { doc_id }
}

/// Il posto di una nota che torna col nome scritto nel campo: la domanda è sul
/// nome, e un nome solo resta nella cartella d'origine. Con una `/` è un path
/// dalla radice del vault, e `/Nome` è la radice.
fn named_beside(original: &str, name: &str) -> String {
    if name.contains('/') {
        return name.strip_prefix('/').unwrap_or(name).to_string();
    }
    match original.rsplit_once('/') {
        Some((folder, _)) => format!("{folder}/{name}"),
        None => name.to_string(),
    }
}

/// I due id di un ripristino, dal payload del nodo che li portava.
fn two_ids(payload: &serde_json::Value) -> Option<(String, String)> {
    let entry = payload.get(ENTRY)?.as_str()?.to_string();
    let original = payload.get(ORIGINAL)?.as_str()?.to_string();
    Some((entry, original))
}

/// Il nome leggibile di un documento: l'ultimo segmento, senza estensione,
/// qualunque formato sia — la regola è quella di [`DocId::page_name`].
///
/// Il path intero è nel `title` di ciò che si passa il mouse sopra; qui serve
/// ciò che l'utente ha scritto in cima alla nota.
fn display_name(id: &DocId) -> String {
    id.page_name().to_string()
}

/// L'albero del pannello: l'elenco sempre, e la domanda in corso al posto del
/// bottone che l'ha aperta.
///
/// `warning` è ciò che è appena andato storto, e non sta nello stato di vista: un
/// guasto non deve sopravvivere alla chiusura del vault né tornare a galla alla
/// riapertura, perché nel frattempo può essere stato riparato. Vive quanto
/// l'albero che lo mostra, che è quanto deve. `question` è la domanda in corso di
/// questo esemplare, che vive in [`TrashView`] per la stessa ragione.
fn tree(
    host: &dyn ReadApi,
    warning: Option<Text>,
    question: Option<&Question>,
) -> Result<UiNode, PluginError> {
    let entries = host.list_trash()?;
    let emptiable = host.list_emptiable_trash()?;
    let ask = question.and_then(|question| question.still_about(&entries, &emptiable));
    let mut children = Vec::new();

    if let Some(warning) = warning {
        children.push(UiNode::failed(warning, None));
    }

    if entries.is_empty() {
        // Niente da svuotare né da ripristinare: una domanda rimasta, perché il
        // cestino si è vuotato da un'altra finestra, non ha più un oggetto.
        children.push(UiNode::empty_state(Text::key(IS_EMPTY)));
        return Ok(UiNode::column(1, children));
    }

    let restoring = match ask {
        Some(Ask::Restore { entry, name }) => {
            Some((entry.0.as_str(), entry.1.as_str(), name.as_str()))
        }
        _ => None,
    };
    children.push(UiNode::list(
        entries
            .iter()
            .map(|entry| row(entry, restoring.filter(|(asked, ..)| *asked == entry.id.0)))
            .collect::<Vec<_>>(),
    ));
    // Le voci che svuotare lascerebbe dove sono: cestinate da un altro
    // programma, o ancora a metà strada in un'altra finestra.
    let kept = entries.len().saturating_sub(emptiable.len());
    let asking = matches!(ask, Some(Ask::Empty { .. }));
    if kept > 0 && (asking || emptiable.is_empty()) {
        children.push(UiNode::text(Text::message(
            if kept == 1 { KEPT_ONE } else { KEPT },
            vec![Arg::int("count", kept as i64)],
        )));
    }
    if asking {
        // La domanda al posto del bottone, dove l'occhio già stava, e con la
        // sua chiave: chiusa la domanda, il fuoco torna al bottone.
        children.push(UiNode::confirmation(
            EMPTY_KEY,
            ActionRef::new(CANCEL),
            vec![
                UiNode::text(Text::message(
                    if emptiable.len() == 1 {
                        CONFIRM_EMPTY_ONE
                    } else {
                        CONFIRM_EMPTY
                    },
                    vec![Arg::int("count", emptiable.len() as i64)],
                )),
                UiNode::button(
                    Text::key(EMPTY_LABEL),
                    Intent::Danger,
                    ActionRef::new(EMPTY_CONFIRM),
                ),
                UiNode::button(
                    Text::key(CANCEL_LABEL),
                    Intent::Neutral,
                    ActionRef::new(CANCEL),
                ),
            ],
        ));
    } else if !emptiable.is_empty() {
        children.push(
            UiNode::button(
                Text::key(EMPTY_LABEL),
                Intent::Danger,
                ActionRef::new(EMPTY),
            )
            .with_key(EMPTY_KEY),
        );
    }
    Ok(UiNode::column(1, children))
}

/// La chiave del bottone «Ripristina» di una voce, che la domanda del nome
/// eredita. Unica nel pannello, perché la shell rimette il fuoco al primo nodo
/// con quella chiave.
fn restore_key(entry: &str) -> String {
    format!("restore:{entry}")
}

/// Una voce del cestino: cosa era, quando è finita lì, e come tornare indietro.
///
/// La chiave è l'id nel cestino — che è unico e non cambia — perché una lista
/// che si riordina quando qualcuno cestina un'altra nota non deve spostare il
/// fuoco da sotto le dita di chi stava per premere «Ripristina» (§2.8).
///
/// `asking` è la domanda del nome per questa voce, se è in corso: `(id, path
/// d'origine, nome proposto)`. Prende il posto del bottone, sotto la voce di
/// cui parla.
fn row(entry: &TrashEntry, asking: Option<(&str, &str, &str)>) -> UiNode {
    let item = UiNode::list_item(
        Text::from(display_name(&entry.original)),
        Some(Text::message(
            DELETED_AT,
            // I secondi del cestino diventano i millisecondi
            // dell'argomento: la conversione sta qui e non nel
            // catalogo, perché è chi ha il dato a sapere in che
            // unità ce l'ha.
            vec![Arg::timestamp(
                "when",
                entry.deleted_at.saturating_mul(1000),
            )],
        )),
        None,
    );
    let (dir, action) = match asking {
        Some((_, original, proposed_name)) => (
            fub_abi::ui::Axis::Column,
            restore_question(&entry.id.0, original, proposed_name),
        ),
        None => (
            fub_abi::ui::Axis::Row,
            UiNode::button(
                Text::key(RESTORE_LABEL),
                Intent::Primary,
                ActionRef::with(
                    RESTORE,
                    serde_json::json!({
                        ENTRY: entry.id.0,
                        ORIGINAL: entry.original.0,
                    }),
                ),
            )
            .with_key(restore_key(&entry.id.0)),
        ),
    };
    UiNode::keyed(
        entry.id.0.clone(),
        UiKind::Stack {
            dir,
            gap: 1,
            children: vec![item, action],
        },
    )
}

/// La domanda del nome: il path d'origine è di nuovo occupato, e il nome
/// libero proposto sta in un campo che si può correggere.
fn restore_question(entry: &str, original: &str, proposed_name: &str) -> UiNode {
    UiNode::confirmation(
        restore_key(entry),
        ActionRef::new(CANCEL),
        vec![
            UiNode::text(Text::message(
                EXISTS_AGAIN,
                vec![Arg::text("doc", display_name(&DocId::new(original)))],
            )),
            // Un `Form` e non un campo con un bottone accanto: inviare
            // manda **tutti** i campi contenuti, ed è ciò che rende
            // l'invio da tastiera la stessa cosa del click.
            UiNode::new(UiKind::Form {
                children: vec![UiNode::new(UiKind::TextInput {
                    field: NAME_FIELD.to_string(),
                    label: None,
                    value: proposed_name.to_string(),
                    placeholder: None,
                    action: None,
                })],
                submit_label: Text::key(RESTORE_LABEL),
                submit: ActionRef::new(RESTORE_AS),
            }),
            UiNode::button(
                Text::key(CANCEL_LABEL),
                Intent::Neutral,
                ActionRef::new(CANCEL),
            ),
        ],
    )
}
