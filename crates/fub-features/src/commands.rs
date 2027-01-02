//! I comandi ufficiali come `CommandProvider`: il dogfooding del registro
//! (decisione 0009) e della sua descrizione a una macchina (decisione 0010).
//!
//! Tre comandi, scelti perché insieme esercitano tutto ciò che la firma promette
//! e niente che non esista ancora:
//!
//! - `search.open` — nessuna scrittura, un parametro obbligatorio, un effetto
//!   che la shell deve eseguire. È l'azione «apri la ricerca» che finora era
//!   cablata nel frontend: adesso la dichiara il kernel e la palette la trova da
//!   sola.
//! - `selection.wikilink` — il comando che vive nel **contesto di sessione**
//!   (decisione 0007) e scrive con la **modifica chirurgica** (decisione 0008): trasforma il testo
//!   selezionato in un wikilink. È la prova che le tre firme si compongono, e
//!   che la regola dello span della decisione 0007 ha un cliente che ne dipende davvero —
//!   senza span non c'è nessun punto in cui scrivere, e il comando lo dice
//!   invece di indovinare.
//! - `vault.replace` — la sostituzione su N note: parametri di quattro specie,
//!   un piano che si guarda prima di applicarlo, e un raggio dichiarato che dice
//!   a chi invoca di chiedere conferma. È il caso di 7.2 (bulk fix con dry-run) e
//!   la forma che 22.4 chiede per ogni operazione in blocco.
//!
//! Dalla decisione 0013 ci sono anche i **comandi strutturali** — creare, rinominare,
//! cestinare, il giro del cestino — che fino al giro scorso restavano cablati
//! nella shell perché l'`HostApi` non aveva le capacità per farli. Adesso le
//! ha, e questi comandi le usano **dal di fuori**, esattamente come le userebbe
//! un plugin: è il dogfooding che il registro non aveva ancora potuto fare, ed
//! è ciò che ha permesso di togliere sei comandi Tauri dalla shell (§16.6: una
//! feature nuova non deve poter aggiungere un comando Tauri — regola che
//! finché quei sei erano lì valeva solo per le feature che non toccano il
//! vault).
//!
//! E c'è `vault.archive`: simula i passi invocando `note.rename` tramite
//! `run_command`, così il piano è l'unione dei loro. In applicazione verifica
//! tutto il lotto, persiste l'intenzione e sposta una nota alla volta tramite
//! l'host: il recupero dopo un arresto sa riprendere senza sovrascrivere.
//!
//! # Cosa NON c'è qui, e perché
//!
//! Non c'è un comando che **legge** il cestino: `VaultRead::list_trash` è una
//! capacità, ma un elenco non è l'esito di un comando (`CommandOutcome` porta
//! un messaggio e un effetto, non dati). Chi deve mostrare il cestino lo legge
//! dal canale di lettura — la shell dal suo IPC, una view da `list_trash`.

use std::collections::{BTreeMap, HashMap, HashSet};

use fub_abi::command::{
    Args, CommandEffect, CommandOutcome, CommandPlan, CommandReach, CommandScope, CommandSpec,
    CommandSurface, Failure, InvokeMode, ParamKind, ParamShape, ParamSpec, Partial, PlannedEdit,
    Undo, UndoStep,
};
use fub_abi::edit::{EditRequest, Revision, TextEdit};
use fub_abi::error::PluginError;
use fub_abi::model::{Block, DocId, DocumentModel, Span, TaskMarker, FOLDER_PAGE_STEM};
use fub_abi::settings::{SettingEntry, SettingKind, SettingSource, SettingValue};
use fub_abi::text::{Arg, StringCatalog, Strings, Text};
use fub_abi::traits::{
    BacklinkRef, CommandProvider, FolderScope, HostApi, IndexQuery, IndexResult, RenameReport,
};
use serde::{Deserialize, Serialize};

use crate::property_links::{
    E_RELINK_CHANGED, E_RELINK_FORM, E_RELINK_INDEX, E_RELINK_UNREACHABLE, E_RELINK_UNWRITABLE,
};

pub(crate) mod recurrence;

/// Id del provider: lo spazio dati e la registrazione, come per le view.
pub const COMMANDS_ID: &str = "fub.commands";

/// Cerca nel vault.
pub const SEARCH_OPEN: &str = "search.open";
/// Trasforma la selezione in un wikilink.
pub const SELECTION_WIKILINK: &str = "selection.wikilink";
/// Sostituisci in tutte le note.
pub const VAULT_REPLACE: &str = "vault.replace";
/// Crea una nota.
pub const NOTES_CREATE: &str = "note.create";
/// Duplica una nota (o un file) accanto all'originale, con un nome libero.
pub const NOTES_DUPLICATE: &str = "note.duplicate";
/// Rinomina/sposta una nota (e i wikilink che la nominano).
pub const NOTES_RENAME: &str = "note.rename";
/// Sposta più note nella stessa cartella con un comando solo: chi non si
/// sposta finisce nell'esito parziale, e le altre vanno lo stesso.
pub const NOTES_MOVE: &str = "note.move";
/// Sposta una nota nel cestino.
pub const NOTES_TRASH: &str = "note.trash";
/// Ripristina una voce del cestino.
pub const TRASH_RESTORE: &str = "trash.restore";
/// Svuota il cestino.
pub const TRASH_EMPTY: &str = "trash.empty";
/// Sposta N note in una cartella con intento durevole e recupero.
pub const VAULT_ARCHIVE: &str = "vault.archive";
/// Rinomina o sposta una cartella intera, con ciò che contiene.
pub const FOLDER_RENAME: &str = "folder.rename";
/// Manda nel cestino una cartella intera, voce per voce.
pub const FOLDER_TRASH: &str = "folder.trash";
/// Fa di una nota la pagina della sua cartella: la rinomina in `_index`,
/// tenendo l'estensione (decisione 0229). Soltanto su richiesta.
pub const NOTES_FOLDER_PAGE: &str = "note.folder_page";
/// «Nuova sottopagina»: la nota diventa la pagina della sua cartella, se non
/// lo è già, e nella cartella nasce una nota nuova.
pub const NOTES_SUBPAGE: &str = "note.subpage";
/// Spunta (o de-spunta) un task.
pub const NOTES_TASK_TOGGLE: &str = "note.task.toggle";
/// «Sposta in…»: un blocco in fondo a un'altra nota o a una sua sezione, con
/// niente, un link o una trasclusione al suo posto (E13).
pub const NOTES_BLOCK_MOVE: &str = "note.block.move";
/// Il blocco sincronizzato: dà l'id al blocco se manca e scrive la sua
/// trasclusione in fondo a un'altra nota, tutte e due o nessuna (E14).
pub const NOTES_BLOCK_SYNC: &str = "note.block.sync";
/// «Trasforma in foglio» (E23): la tabella diventa un file `.xlsx` accanto
/// alla nota, e al suo posto resta la scheda dei suoi valori.
#[cfg(feature = "xlsx")]
pub const NOTE_TABLE_SHEET: &str = "note.table.sheet";
/// Cambia un'impostazione (§11.1).
pub const SETTINGS_SET: &str = "settings.set";
/// Riporta un'impostazione a ciò che valeva prima che qualcuno decidesse.
pub const SETTINGS_RESET: &str = "settings.reset";
/// Tira fuori la configurazione decisa, in JSON.
pub const SETTINGS_EXPORT: &str = "settings.export";
/// Rimette dentro una configurazione esportata.
pub const SETTINGS_IMPORT: &str = "settings.import";
/// Annulla l'ultima operazione annullabile (§13.3).
pub const VAULT_UNDO: &str = "vault.undo";

/// Il `ns` con cui l'esito di `settings.export` arriva alla shell.
pub const SETTINGS_NS: &str = fub_abi::ui::SETTINGS_EXPORT_NS;

/// La chiave del nome di una nota senza nome, nella lingua di chi la crea: è
/// il nome che la descrizione di `note.create` promette. L'estensione la
/// sceglie l'impostazione del core `files.new-note-extension`, la stessa che
/// legge il kernel (vedi [`crate::formats::new_note_extension`]).
const N_UNTITLED: &str = "note.untitled";

/// Il nome di una nota senza nome, dal catalogo di questo componente.
pub(crate) fn untitled(host: &dyn HostApi) -> String {
    Strings::new(&catalog(), "it", &host.user_locale()).render(&Text::key(N_UNTITLED))
}

/// Un comando del core, col titolo e la descrizione presi dal catalogo.
///
/// Le chiavi si **derivano dall'id** — `vault.replace` diventa
/// `vault.replace.title` e `vault.replace.desc` —, e non è pigrizia: era
/// l'alternativa a ottantadue costanti, una per ogni pezzo di prosa di
/// quindici comandi e ventisei parametri, e ottantadue costanti usate una
/// volta sola sono un secondo elenco da tenere allineato al primo. L'id di un
/// comando è già identità stabile per contratto — «cambiarla rompe scorciatoie,
/// macro e automazioni che la nominano» —, quindi derivarne le chiavi non
/// aggiunge nessuna fragilità che non ci fosse.
///
/// Ciò che una chiave derivata perde è il compilatore: una chiave sbagliata non
/// è più un errore di compilazione, è una stringa che scende alla chiave nuda.
/// Al suo posto c'è un presidio che vale di più, perché copre anche le chiavi
/// costanti — `ogni_chiave_dichiarata_ha_una_voce`, in fondo a questo file:
/// cammina sulle spec vere e pretende che ogni chiave che producono abbia una
/// voce in **tutte** le lingue del catalogo.
fn command(id: &str) -> CommandSpec {
    CommandSpec::new(id, Text::key(format!("{id}.title")))
        .describing(Text::key(format!("{id}.desc")))
}

/// Un parametro, con le chiavi derivate da comando e nome.
fn parameter(command: &str, name: &str, kind: ParamKind) -> ParamSpec {
    ParamSpec::new(name, Text::key(format!("{command}.{name}.title")), kind)
        .describing(Text::key(format!("{command}.{name}.desc")))
}

/// Un messaggio con un argomento solo: la forma di due terzi delle righe che
/// un comando scrive.
fn one(key: &str, name: &str, value: &str) -> Text {
    Text::message(key, vec![Arg::text(name, value)])
}

/// Un messaggio su due documenti: da chi a chi.
fn two(key: &str, doc: &str, to: &str) -> Text {
    Text::message(key, vec![Arg::text(A_DOC, doc), Arg::text(A_TO, to)])
}

/// Un messaggio con un conteggio solo.
fn count_text(key: &str, n: usize) -> Text {
    Text::message(key, vec![Arg::int(A_COUNT, n as i64)])
}

/// Un messaggio con due conteggi.
fn count_pair(key: &str, a: &str, na: usize, b: &str, nb: usize) -> Text {
    Text::message(key, vec![Arg::int(a, na as i64), Arg::int(b, nb as i64)])
}

/// Il messaggio dell'archiviazione: quante note, in che cartella, e — se ce ne
/// sono — quelle rimaste indietro.
fn archive(key: &str, n: usize, folder: &str, failed: Option<String>) -> Text {
    let mut args = vec![Arg::int(A_COUNT, n as i64), Arg::text(A_FOLDER, folder)];
    if let Some(f) = failed {
        args.push(Arg::text(A_FAILED, f));
    }
    Text::message(key, args)
}

/// L'esito di un'archiviazione: le note non spostate e le note i cui
/// collegamenti nelle proprietà sono rimasti col nome vecchio, ognuna detta
/// per nome; nessuna delle due tace.
fn archive_done(
    host: &dyn HostApi,
    n: usize,
    folder: &str,
    failed: &[Failure],
    links: &[Failure],
) -> Text {
    match (failed.is_empty(), links.is_empty()) {
        (true, true) => archive(D_ARCHIVE, n, folder, None),
        (false, true) => archive(D_ARCHIVE_PARTIAL, n, folder, Some(why(host, failed))),
        (true, false) => Text::message(
            D_ARCHIVE_RELINK,
            vec![
                Arg::int(A_COUNT, n as i64),
                Arg::text(A_FOLDER, folder),
                Arg::text(A_LINKS, why(host, links)),
            ],
        ),
        (false, false) => Text::message(
            D_ARCHIVE_PARTIAL_RELINK,
            vec![
                Arg::int(A_COUNT, n as i64),
                Arg::text(A_FOLDER, folder),
                Arg::text(A_FAILED, why(host, failed)),
                Arg::text(A_LINKS, why(host, links)),
            ],
        ),
    }
}

/// Le chiavi delle righe che i comandi scrivono **mentre girano**: gli errori,
/// i riassunti di un piano, e ciò che si dice quando è andata.
///
/// Queste sono costanti e le chiavi delle spec no, e la differenza non è di
/// gusto: una chiave di spec la produce `comando()` a partire dall'id, e chi la
/// legge ha l'id davanti; queste invece stanno sparse in millecinquecento righe
/// di comandi, e scritte a mano si sarebbero scritte diverse due volte.
///
/// I prefissi dicono **quando** si leggono, ed è l'unica cosa che serve sapere
/// per tradurle: `E_` mentre qualcosa non si può fare, `Y_` in simulazione
/// (*se* lo facessi), `P_` nel riassunto di un piano, `D_` a cose fatte.
const E_NO_ACTIVE_PANE: &str = "err.no_active_pane";
const AND_NO_OPEN_NOTES: &str = "err.no_open_note";
const AND_NOTHING_SELECTED: &str = "err.nothing_selected";
const E_EMPTY_SELECTION: &str = "err.empty_selection";
const E_DIRTY_SELECTION: &str = "err.dirty_selection";
const E_SELECTION_OUTSIDE: &str = "err.selection_outside";
const AND_SELECTION_HAS_LINK: &str = "err.selection_has_link";
const E_EMPTY_FIND: &str = "err.empty_find";
const E_EMPTY_TO: &str = "err.empty_to";
const AND_NO_NOTES_GIVEN: &str = "err.no_note_given";
const AND_NOT_IN_TRASH: &str = "err.not_in_trash";
const E_PAGE_AT_ROOT: &str = "err.folder_page_at_root";
const E_PAGE_ALREADY: &str = "err.folder_page_already";
const E_SUBPAGE_NAME: &str = "err.subpage_name";
const AND_TASK_NO_NOTES: &str = "err.task_no_note";
const AND_TASK_NO_POSITION: &str = "err.task_no_position";
const AND_TASK_WRONG_PANE: &str = "err.task_wrong_pane";
const AND_TASK_NO_CARET: &str = "err.task_no_caret";
const AND_TASK_DIRTY_BUFFER: &str = "err.task_dirty_buffer";
const AND_TASK_NOT_FOUND: &str = "err.task_not_found";
const AND_TASK_CHANGED: &str = "err.task_changed";
const AND_NOT_A_TOGGLE: &str = "err.not_a_toggle";
const AND_NOT_A_NUMBER: &str = "err.not_a_number";
const E_EMPTY_FOLDER: &str = "err.empty_folder";
const E_FOLDER_INTO_ITSELF: &str = "err.folder_into_itself";
const E_FOLDER_ROLLBACK: &str = "err.folder_rollback";
const E_UNDECLARED_KEY: &str = "err.undeclared_key";
const E_NOT_PROGRAM_WRITABLE: &str = "err.not_program_writable";
const E_NOT_JSON: &str = "err.not_json";
const E_NOT_AN_OBJECT: &str = "err.not_an_object";
const E_SETTING_REFUSED: &str = "err.setting_refused";
const E_SETTING_UNKNOWN: &str = "err.setting_unknown";
const E_SETTING_PROTECTED: &str = "err.setting_protected";
const E_SETTING_UNREADABLE: &str = "err.setting_unreadable";
const E_SETTING_KIND: &str = "err.setting_kind";
const E_SETTING_RANGE: &str = "err.setting_range";
const E_SETTING_MIN: &str = "err.setting_min";
const E_SETTING_MAX: &str = "err.setting_max";
const E_SETTING_CHOICE: &str = "err.setting_choice";
const E_LINKS_LEFT: &str = "err.links_left";
const E_LINKS_LEFT_IN: &str = "err.links_left_in";
const E_FOLDER_KEPT: &str = "err.folder_kept";
const E_ARCHIVE_CHANGED: &str = "err.archive_changed";
const E_ARCHIVE_TWICE: &str = "err.archive_twice";
const E_ARCHIVE_ALREADY: &str = "err.archive_already";
const E_ARCHIVE_SAME_NAME: &str = "err.archive_same_name";

const P_WIKILINK: &str = "plan.wikilink";
const P_WIKILINK_MANY: &str = "plan.wikilink.many";
const P_REPLACE: &str = "plan.replace";
const P_REPLACE_PARTIAL: &str = "plan.replace_partial";
const P_CREATE: &str = "plan.create";
const P_RENAME: &str = "plan.rename";
/// «Nuova sottopagina» che sposta la nota: da dove a dove, e la nota che nasce.
const P_SUBPAGE: &str = "plan.subpage";
const P_TRASH: &str = "plan.trash";
const P_RESTORE: &str = "plan.restore";
const P_EMPTY_TRASH: &str = "plan.empty_trash";
const P_ARCHIVE: &str = "plan.archive";
/// Una simulazione che trova note che non si possono spostare.
const P_ARCHIVE_PARTIAL: &str = "plan.archive_partial";
const P_FOLDER_RENAME: &str = "plan.folder_rename";
const P_FOLDER_TRASH: &str = "plan.folder_trash";
const P_TASK_DONE: &str = "plan.task_done";
const P_TASK_TODO: &str = "plan.task_todo";
const P_SETTINGS_SET: &str = "plan.settings_set";
const P_SETTINGS_RESET: &str = "plan.settings_reset";
const P_SETTINGS_IMPORT: &str = "plan.settings_import";

const Y_SETTINGS_SET: &str = "dry.settings_set";
const Y_SETTINGS_RESET: &str = "dry.settings_reset";

const D_WIKILINK: &str = "done.wikilink";
const D_WIKILINK_MANY: &str = "done.wikilink.many";
const D_REPLACE: &str = "done.replace";
const D_REPLACE_PARTIAL: &str = "done.replace_partial";
const D_CREATE: &str = "done.create";
const D_RENAME: &str = "done.rename";
const D_RENAME_RELINK: &str = "done.rename_relink";
/// Una rinomina che cambia soltanto la cartella: si dice come lo spostamento
/// di una cartella (UX-045).
const D_MOVE: &str = "done.move";
const D_TRASH: &str = "done.trash";
const D_RESTORE: &str = "done.restore";
const D_EMPTY_TRASH: &str = "done.empty_trash";
const D_EMPTY_TRASH_KEPT: &str = "done.empty_trash.kept";
const D_ARCHIVE: &str = "done.archive";
const D_ARCHIVE_PARTIAL: &str = "done.archive_partial";
/// Il lotto di prima, interrotto, è finito adesso con note rimaste indietro:
/// quelle chieste ora non si sono toccate.
const D_ARCHIVE_EARLIER: &str = "done.archive_earlier";
/// Archiviate tutte, con dei collegamenti nelle proprietà rimasti vecchi.
const D_ARCHIVE_RELINK: &str = "done.archive_relink";
/// Qualcuna non spostata, e dei collegamenti nelle proprietà rimasti vecchi.
const D_ARCHIVE_PARTIAL_RELINK: &str = "done.archive_partial_relink";
const D_FOLDER_RENAME: &str = "done.folder_rename";
const D_FOLDER_RENAME_PARTIAL: &str = "done.folder_rename_partial";
const D_FOLDER_TRASH: &str = "done.folder_trash";
const D_FOLDER_TRASH_PARTIAL: &str = "done.folder_trash_partial";
const D_SETTINGS_SET: &str = "done.settings_set";
const D_SETTINGS_RESET: &str = "done.settings_reset";
const D_SETTINGS_EXPORT: &str = "done.settings_export";
const D_SETTINGS_IMPORT: &str = "done.settings_import";
const D_SETTINGS_IMPORT_PARTIAL: &str = "done.settings_import_partial";
const D_UNDONE: &str = "done.undone";
/// Annullato per intero, ma **l'operazione era già a metà** (§23.14): non è un
/// guasto di adesso, è la notizia che il giorno in cui è stata fatta non tutto
/// era riuscito — e quindi non tutto torna indietro.
const D_UNDONE_OF_PARTIAL: &str = "done.undone_of_partial";
/// L'annullamento **stesso** si è fermato a un passo, e i passi dopo non sono
/// stati provati.
const D_UNDONE_PARTIAL: &str = "done.undone_partial";
const D_NOTHING_TO_UNDO: &str = "done.nothing_to_undo";
const P_UNDO: &str = "plan.undo";

/// Le etichette dell'annullamento: cosa si disferebbe, non cosa è successo.
const U_WIKILINK: &str = "undo.wikilink";
const U_WIKILINK_MANY: &str = "undo.wikilink.many";
const U_REPLACE: &str = "undo.replace";
const U_CREATE: &str = "undo.create";
const U_RENAME: &str = "undo.rename";
const U_MOVE: &str = "undo.move";
const U_TRASH: &str = "undo.trash";
const U_RESTORE: &str = "undo.restore";
const U_ARCHIVE: &str = "undo.archive";
const U_FOLDER_RENAME: &str = "undo.folder_rename";
const U_FOLDER_TRASH: &str = "undo.folder_trash";
const U_TASK: &str = "undo.task";

/// I nomi degli argomenti.
const A_DOC: &str = "doc";
const A_TO: &str = "to";
const A_TEXT: &str = "text";
const A_ENTRY: &str = "entry";
const A_KEY: &str = "key";
const A_VALUE: &str = "value";
const A_FROM: &str = "from";
const A_REASON: &str = "reason";
const A_REASONS: &str = "reasons";
const A_COUNT: &str = "count";
const A_KEPT: &str = "kept";
const A_SKIPPED: &str = "skipped";
const A_OCCURRENCES: &str = "occurrences";
const A_NOTES: &str = "notes";
const A_FAILED: &str = "failed";
/// Le note i cui collegamenti nelle proprietà sono rimasti vecchi.
const A_LINKS: &str = "links";
const A_FOLDER: &str = "folder";
const A_AT: &str = "at";
/// La revisione che chi chiede una spunta ha letto (`note.task.toggle`).
const A_REVISION: &str = "revision";
const A_WHAT: &str = "what";
/// I due conti di un esito parziale (§23.14): quante cose c'erano davanti e
/// quante sono cambiate. Stanno insieme perché una da sola non si legge —
/// «undici» non dice niente finché non c'è «su dodici».
const A_ATTEMPTED: &str = "attempted";
const A_DONE: &str = "done";

mod catalog;
mod folders;
mod move_block;
mod move_notes;
mod notes;
mod provider;
mod relink;
mod rewrite;
mod sync_block;
#[cfg(feature = "xlsx")]
mod table_sheet;
mod tasks;

pub use catalog::catalog;
use folders::{folder_rename, folder_trash};
use move_block::notes_block_move;
use move_notes::notes_move;
use notes::{
    notes_create, notes_duplicate, notes_folder_page, notes_rename, notes_subpage, notes_trash,
    plan, skipped_key, trash_empty, trash_restore, vault_undo,
};
pub use provider::CoreCommands;
use rewrite::{selection_wikilink, vault_replace};
use sync_block::notes_block_sync;
#[cfg(feature = "xlsx")]
use table_sheet::note_table_sheet;
use tasks::notes_task_toggle;
pub use tasks::occurrences;

// `vault.archive` e `settings.*` restano qui e non in un modulo loro: la guardia
// `a_named_rule_is_declared` (fub-abi) dichiara `parse_value` e `vault_archive`
// per percorso, `crates/fub-features/src/commands.rs::<nome>`.

// ---------------------------------------------------------------------------
// vault.archive — durable batch intent and deterministic recovery
// ---------------------------------------------------------------------------
/// La cartella in cui archiviare, quando non è stata detta.
const ARCHIVE: &str = "Archivio";
const ARCHIVE_RECOVERY: &str = "archive-recovery.json";
const ARCHIVE_SCHEMA: u32 = 1;

#[derive(Clone, Debug, Serialize, Deserialize)]
struct ArchiveBatch {
    schema_version: u32,
    items: Vec<ArchiveItem>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
struct ArchiveItem {
    from: DocId,
    to: DocId,
    preimage: Revision,
    status: ArchiveStatus,
    /// Arrivata, ma con un testo che non si è potuto attribuire allo
    /// spostamento: archiviata, e l'annullamento non la riporta indietro.
    #[serde(default)]
    unproved: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "kind", content = "error", rename_all = "snake_case")]
enum ArchiveStatus {
    Pending,
    Done,
    Failed(PluginError),
}

/// The completed source paths and typed failures of an archive recovery pass.
/// Repeated calls after a completed batch return empty vectors.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct ArchiveRecovery {
    pub done: Vec<DocId>,
    pub failures: Vec<Failure>,
    /// Note spostate i cui collegamenti nelle proprietà non si sono riscritti
    /// tutti: la nota è archiviata, il link nomina ancora il posto vecchio.
    #[serde(default)]
    pub link_failures: Vec<Failure>,
    /// La cartella in cui il lotto archiviava.
    #[serde(default)]
    pub folder: String,
    /// Da dove a dove, per le note che ha spostato il lotto: solo queste
    /// l'annullamento riporta indietro.
    #[serde(default)]
    pub moved: Vec<(DocId, DocId)>,
}

fn archive_store(host: &mut dyn HostApi, batch: &ArchiveBatch) -> Result<(), PluginError> {
    let bytes = serde_json::to_vec(batch)
        .map_err(|error| PluginError::Internal(format!("{ARCHIVE_RECOVERY}: {error}").into()))?;
    host.data_write(ARCHIVE_RECOVERY, &bytes)
}

/// Se `to` è libero, prima di una rinomina: una lettura che fallisce non lo
/// conferma.
fn free_before_rename(host: &dyn HostApi, to: &DocId) -> bool {
    matches!(archive_revision(host, to), Ok(None))
}

/// Se una rinomina che ha risposto con un errore ha spostato lo stesso il
/// documento: la rinomina è riuscita e la riscrittura dei link no, così la
/// sorgente non c'è più e la destinazione, libera prima (`free_before`), c'è.
/// Una destinazione occupata prima è un altro documento (la sorgente poteva
/// già mancare: una scelta vecchia), e una lettura che fallisce non conferma
/// niente. Nel dubbio la rinomina non è avvenuta: l'annullamento non sposta mai
/// un documento che il comando non ha mosso, e un errore di lettura non ferma
/// il comando a metà, senza esito né annullamento per ciò che ha già fatto.
fn renamed_anyway(host: &dyn HostApi, from: &DocId, to: &DocId, free_before: bool) -> bool {
    free_before
        && matches!(archive_revision(host, from), Ok(None))
        && matches!(archive_revision(host, to), Ok(Some(_)))
}

/// L'errore di una rinomina riuscita ([`renamed_anyway`]) che non ha riscritto
/// tutti i collegamenti, detto in parole e con le note da guardare. Il kernel
/// le nomina solo nella sua riga («…: Nota.md: il motivo; …»): vale come nome
/// un pezzo che è un documento del vault, e se non se ne trova nessuno la frase
/// resta senza.
fn links_left(host: &dyn HostApi, mut error: PluginError) -> PluginError {
    tracing::warn!(%error, "rinomina riuscita, collegamenti rimasti col nome vecchio");
    let line = error.message().to_string();
    let named: Vec<String> = line
        .split("; ")
        .filter_map(|failure| {
            failure
                .split(": ")
                .map(DocId::new)
                .find(|doc| matches!(archive_revision(host, doc), Ok(Some(_))))
        })
        .map(|doc| format!("«{doc}»"))
        .collect();
    *error.message_mut() = if named.is_empty() {
        Text::key(E_LINKS_LEFT)
    } else {
        one(E_LINKS_LEFT_IN, "docs", &named.join(", "))
    };
    error
}

fn archive_revision(host: &dyn HostApi, doc: &DocId) -> Result<Option<Revision>, PluginError> {
    match host.document_revision(doc) {
        Ok(revision) => Ok(Some(revision)),
        Err(PluginError::NotFound(_)) => Ok(None),
        Err(error) => Err(error),
    }
}

enum ArchivePosition {
    Moved,
    /// La sorgente non c'è più e la destinazione, libera quando il registro è
    /// nato, c'è con un altro testo: la rinomina riscrive i link relativi della
    /// nota stessa, e un crollo subito dopo lascia questo.
    Rewritten,
    Ready,
    Conflict,
}

fn archive_position(
    host: &dyn HostApi,
    item: &ArchiveItem,
) -> Result<ArchivePosition, PluginError> {
    let source = archive_revision(host, &item.from)?;
    let destination = archive_revision(host, &item.to)?;
    Ok(match (source, destination) {
        (None, Some(revision)) if revision == item.preimage => ArchivePosition::Moved,
        (None, Some(_)) => ArchivePosition::Rewritten,
        (Some(revision), None) if revision == item.preimage => ArchivePosition::Ready,
        _ => ArchivePosition::Conflict,
    })
}

/// Le voci ancora da spostare, dopo `index`, che la rinomina di `index`
/// riscrive perché ne nominano la nota (nel testo o, `found`, nelle proprietà):
/// solo quelle che adesso sono come il registro le ha viste. Cambieranno per
/// mano nostra e non di altri, quindi dopo si rileggono (`archive_refresh`). Un
/// indice che non risponde non ne nomina nessuna: resta il conflitto, che non
/// sposta niente.
fn archive_rewritten_by(
    host: &dyn HostApi,
    batch: &ArchiveBatch,
    index: usize,
    found: &BTreeMap<DocId, Vec<crate::property_links::PropertyLink>>,
) -> Vec<usize> {
    let mut sources =
        crate::carried::backlinkers(host, &batch.items[index].from).unwrap_or_default();
    sources.extend(relink::property_link_sources(found));
    batch
        .items
        .iter()
        .enumerate()
        .skip(index + 1)
        .filter(|(_, item)| {
            matches!(item.status, ArchiveStatus::Pending)
                && sources.contains(&item.from)
                && archive_unchanged(host, item)
        })
        .map(|(later, _)| later)
        .collect()
}

/// Se la sorgente è ancora come il registro la aspetta.
fn archive_unchanged(host: &dyn HostApi, item: &ArchiveItem) -> bool {
    matches!(archive_revision(host, &item.from), Ok(Some(revision)) if revision == item.preimage)
}

/// Subito dopo una nostra scrittura riuscita: le voci che ha riscritto si
/// aspettano nei byte di adesso. Dopo una scrittura fallita non si chiama: la
/// sorgente può essere rimasta indietro proprio perché altri l'hanno cambiata.
/// La porta non dice quale revisione ha scritto, quindi un cambio di altri nel
/// mezzo fra la scrittura e questa lettura passa per nostro.
fn archive_refresh(host: &dyn HostApi, batch: &mut ArchiveBatch, rewritten: &[usize]) {
    for &later in rewritten {
        let item = &mut batch.items[later];
        if let Ok(Some(revision)) = archive_revision(host, &item.from) {
            item.preimage = revision;
        }
    }
}

fn archive_conflict(item: &ArchiveItem) -> PluginError {
    PluginError::Conflict(Text::message(
        E_ARCHIVE_CHANGED,
        vec![
            Arg::text(A_DOC, item.from.as_str()),
            Arg::text(A_TO, item.to.as_str()),
        ],
    ))
}

/// Riscrive i link delle proprietà verso la nota appena spostata, e rilegge le
/// voci di `rewritten` che ha cambiato lei: quelle ancora come il registro le
/// aspettava prima, e scritte.
fn archive_property_links(
    host: &mut dyn HostApi,
    batch: &mut ArchiveBatch,
    rewritten: &[usize],
    found: &BTreeMap<DocId, Vec<crate::property_links::PropertyLink>>,
    moved: &[(DocId, DocId)],
) -> Vec<Failure> {
    let sources = relink::property_link_sources(found);
    let mut ours: Vec<usize> = rewritten.to_vec();
    ours.retain(|&later| {
        let item = &batch.items[later];
        sources.contains(&item.from) && archive_unchanged(&*host, item)
    });
    let relinked = relink::rewrite_property_links(host, found, moved);
    // Anche una nota con un link rimasto indietro, se gli altri si sono
    // scritti: il cambiamento è nostro, non un conflitto.
    ours.retain(|&later| relinked.written.contains(&batch.items[later].from));
    archive_refresh(&*host, batch, &ours);
    relinked.failures
}

/// Resume one authoritative archive batch. Only an unchanged source with an
/// empty destination can be moved; an already moved item is never moved twice.
/// A conflict is terminal for that item, not for the independent tail.
pub fn recover_archive_batch(host: &mut dyn HostApi) -> Result<ArchiveRecovery, PluginError> {
    let Some(bytes) = host.data_read(ARCHIVE_RECOVERY)? else {
        return Ok(ArchiveRecovery::default());
    };
    let mut batch: ArchiveBatch = serde_json::from_slice(&bytes)
        .map_err(|error| PluginError::Internal(format!("{ARCHIVE_RECOVERY}: {error}").into()))?;
    if batch.schema_version != ARCHIVE_SCHEMA {
        return Err(PluginError::Internal(
            format!(
                "{ARCHIVE_RECOVERY}: unsupported schema {}",
                batch.schema_version
            )
            .into(),
        ));
    }

    let mut report = ArchiveRecovery {
        folder: batch
            .items
            .first()
            .and_then(|item| item.to.as_str().rsplit_once('/'))
            .map_or_else(String::new, |(folder, _)| folder.to_string()),
        ..Default::default()
    };
    for index in 0..batch.items.len() {
        let item = &batch.items[index].clone();
        let status = match &item.status {
            ArchiveStatus::Done => {
                report.done.push(item.from.clone());
                if !item.unproved {
                    report.moved.push((item.from.clone(), item.to.clone()));
                }
                continue;
            }
            ArchiveStatus::Failed(error) => {
                report
                    .failures
                    .push(Failure::of(item.from.clone(), error.clone()));
                continue;
            }
            ArchiveStatus::Pending => match archive_position(host, item)? {
                position @ (ArchivePosition::Moved | ArchivePosition::Rewritten) => {
                    // Spostata prima del crollo, e lo stato non si era scritto:
                    // i link delle proprietà possono essere rimasti al posto
                    // vecchio. Il nome vecchio non si risolve più, quindi si
                    // cercano fra le proprietà (stessa regola, nessun link
                    // riscritto due volte); una domanda che fallisce li dice
                    // da guardare.
                    let moved = [(item.from.clone(), item.to.clone())];
                    match relink::property_links_left_behind(&*host, &item.from, &item.to) {
                        Ok(found) => report
                            .link_failures
                            .extend(relink::rewrite_property_links(host, &found, &moved).failures),
                        Err(error) => report
                            .link_failures
                            .push(Failure::of(item.from.clone(), error)),
                    }
                    if matches!(position, ArchivePosition::Moved) {
                        report.moved.push((item.from.clone(), item.to.clone()));
                    } else {
                        batch.items[index].unproved = true;
                    }
                    ArchiveStatus::Done
                }
                ArchivePosition::Conflict => ArchiveStatus::Failed(archive_conflict(item)),
                ArchivePosition::Ready => {
                    // I link delle proprietà si cercano col nome vecchio, prima
                    // della rinomina, e si riscrivono dopo: la stessa regola di
                    // `note.rename` (IMP-2805). Una domanda che fallisce non
                    // ferma l'archiviazione: la nota si sposta, e i suoi link
                    // da guardare si dicono.
                    let found =
                        match relink::property_links_to(&*host, std::slice::from_ref(&item.from)) {
                            Ok(found) => found,
                            Err(error) => {
                                report
                                    .link_failures
                                    .push(Failure::of(item.from.clone(), error));
                                Default::default()
                            }
                        };
                    let rewritten = archive_rewritten_by(&*host, &batch, index, &found);
                    let result = host.rename_document(&item.from, &item.to);
                    if result.is_ok() {
                        archive_refresh(&*host, &mut batch, &rewritten);
                    }
                    // A backlink update may fail *after* the underlying rename.
                    // Reclassification, not the returned error, decides whether
                    // this move belongs to the completed batch. La destinazione
                    // era libera, e la rinomina può aver riscritto i link
                    // relativi della nota stessa: i suoi byte non si confrontano.
                    let position = if renamed_anyway(&*host, &item.from, &item.to, true) {
                        ArchivePosition::Moved
                    } else {
                        archive_position(host, item)?
                    };
                    match position {
                        ArchivePosition::Moved | ArchivePosition::Rewritten => {
                            report.moved.push((item.from.clone(), item.to.clone()));
                            // La nota è archiviata, ma qualche link nel testo
                            // può essere rimasto al nome vecchio: si dice.
                            if let Err(error) = result {
                                let left = links_left(&*host, error);
                                report
                                    .link_failures
                                    .push(Failure::of(item.from.clone(), left));
                            }
                            let moved = [(item.from.clone(), item.to.clone())];
                            report.link_failures.extend(archive_property_links(
                                host, &mut batch, &rewritten, &found, &moved,
                            ));
                            ArchiveStatus::Done
                        }
                        ArchivePosition::Conflict => ArchiveStatus::Failed(archive_conflict(item)),
                        ArchivePosition::Ready => ArchiveStatus::Failed(
                            result.err().unwrap_or_else(|| archive_conflict(item)),
                        ),
                    }
                }
            },
        };
        match &status {
            ArchiveStatus::Done => report.done.push(batch.items[index].from.clone()),
            ArchiveStatus::Failed(error) => report
                .failures
                .push(Failure::of(batch.items[index].from.clone(), error.clone())),
            ArchiveStatus::Pending => unreachable!(),
        }
        batch.items[index].status = status;
        archive_store(host, &batch)?;
    }
    host.data_remove(ARCHIVE_RECOVERY)?;
    Ok(report)
}

/// I documenti che un'archiviazione interrotta deve ancora toccare: la prossima
/// la finisce prima di cominciare, e il suo piano li nomina. Un registro che non
/// si legge ferma l'esecuzione, che lo dice da sé.
fn archive_left_docs(host: &mut dyn HostApi) -> Vec<DocId> {
    let batch = host.data_read(ARCHIVE_RECOVERY).ok().flatten();
    let batch = batch.and_then(|bytes| serde_json::from_slice::<ArchiveBatch>(&bytes).ok());
    let mut docs = Vec::new();
    for item in batch.into_iter().flat_map(|batch| batch.items) {
        if !matches!(item.status, ArchiveStatus::Pending) {
            continue;
        }
        if let Ok(ArchivePosition::Moved | ArchivePosition::Rewritten) =
            archive_position(host, &item)
        {
            let left = relink::property_links_left_behind(&*host, &item.from, &item.to);
            let left = left.unwrap_or_default().into_values().flatten();
            docs.extend(left.map(|link| link.source));
        } else {
            let args = serde_json::json!({ "doc": item.from.as_str(), "to": item.to.as_str() });
            let renamed = host.run_command(NOTES_RENAME, args).map(|done| done.effect);
            if let Ok(CommandEffect::Plan(plan)) = renamed {
                docs.extend(plan.docs);
            }
        }
        docs.extend([item.from, item.to]);
    }
    docs
}

/// The moves of a fresh batch, and why each note that cannot move does not:
/// one of those stops the whole batch, in the dry run as in the real one.
fn archive_items(
    host: &dyn HostApi,
    docs: &[DocId],
    folder: &str,
) -> (Vec<ArchiveItem>, Vec<Failure>) {
    let mut items = Vec::new();
    let mut failed = Vec::new();
    let mut candidates = Vec::new();
    let mut sources = HashMap::<DocId, usize>::new();
    let mut destinations = HashMap::<DocId, usize>::new();
    for doc in docs {
        let name = doc.as_str().rsplit('/').next().unwrap_or(doc.as_str());
        let path = format!("{folder}/{name}");
        if path == doc.as_str() {
            continue;
        }
        let to = DocId::new(path);
        *sources.entry(doc.clone()).or_default() += 1;
        *destinations.entry(to.clone()).or_default() += 1;
        candidates.push((doc.clone(), to));
    }
    for (doc, to) in candidates {
        // Inspect *both* paths of *every* candidate before writing an intent.
        // In particular an occupied destination cannot be silently replaced.
        let source = archive_revision(host, &doc);
        let destination = archive_revision(host, &to);
        let repeated_source = sources[&doc] > 1;
        let repeated_destination = destinations[&to] > 1;
        let ambiguous = if repeated_source {
            Some(E_ARCHIVE_TWICE)
        } else if to == doc {
            Some(E_ARCHIVE_ALREADY)
        } else if repeated_destination {
            Some(E_ARCHIVE_SAME_NAME)
        } else {
            None
        };
        let error = if let Some(key) = ambiguous {
            Some(PluginError::Conflict(one(key, A_TO, to.as_str())))
        } else {
            match (
                source.as_ref().map(Option::as_ref),
                destination.as_ref().map(Option::as_ref),
            ) {
                (Err(error), _) | (_, Err(error)) => Some(error.clone()),
                (Ok(None), _) => Some(PluginError::NotFound(doc.to_string().into())),
                (_, Ok(Some(_))) => Some(PluginError::AlreadyExists(to.to_string().into())),
                (Ok(Some(_)), Ok(None)) => None,
            }
        };
        if let Some(error) = error {
            failed.push(Failure::of(doc.clone(), error));
        } else if let Ok(Some(preimage)) = source {
            items.push(ArchiveItem {
                from: doc.clone(),
                to,
                preimage,
                status: ArchiveStatus::Pending,
                unproved: false,
            });
        }
    }
    (items, failed)
}

/// The steps that take the moved notes back, the last one first.
fn archive_back(moved: Vec<(DocId, DocId)>) -> Vec<UndoStep> {
    moved
        .into_iter()
        .rev()
        .map(|(from, to)| UndoStep::Command {
            command: NOTES_RENAME.into(),
            args: serde_json::json!({ "doc": to.as_str(), "to": from.as_str() }),
        })
        .collect()
}

/// Dry-run composes nested rename plans; apply first records every revision and
/// destination, then drives the same recovery path used after a restart.
fn vault_archive(
    args: Args<'_>,
    mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    let docs = args
        .documents("docs")
        .expect("l'host ha convalidato un parametro obbligatorio");
    let folder = args
        .text("folder")
        .map(str::trim)
        .filter(|f| !f.is_empty())
        .unwrap_or(ARCHIVE)
        .trim_end_matches('/')
        .to_string();

    if mode.is_dry_run() {
        let (items, mut failed) = archive_items(host, &docs, &folder);
        let mut plans: Vec<CommandPlan> = Vec::new();
        let ready = if failed.is_empty() { items } else { Vec::new() };
        for ArchiveItem { from, to, .. } in ready {
            let args = serde_json::json!({ "doc": from.as_str(), "to": to.as_str() });
            match host.run_command(NOTES_RENAME, args) {
                Ok(CommandOutcome {
                    effect: CommandEffect::Plan(plan),
                    ..
                }) => plans.push(plan),
                Ok(_) => {}
                Err(error) => failed.push(Failure::of(from, error)),
            }
        }
        let made = plans.len();
        // The host propagates dry-run to the nested renames; combine their
        // plans, preserving the first appearance of each affected document.
        let mut touched_docs: Vec<DocId> = Vec::new();
        let mut seen: HashSet<DocId> = HashSet::new();
        let mut edits: Vec<PlannedEdit> = Vec::new();
        for plan in plans {
            for d in plan.docs {
                if seen.insert(d.clone()) {
                    touched_docs.push(d);
                }
            }
            edits.extend(plan.edits);
        }
        for d in archive_left_docs(host) {
            if seen.insert(d.clone()) {
                touched_docs.push(d);
            }
        }
        let summary = if failed.is_empty() {
            archive(P_ARCHIVE, made, &folder, None)
        } else {
            archive(P_ARCHIVE_PARTIAL, made, &folder, Some(why(host, &failed)))
        };
        let mut plan = CommandPlan::of_edits(summary, edits);
        for d in touched_docs {
            plan = plan.with_doc(d);
        }
        return Ok(CommandOutcome::done()
            .with_effect(CommandEffect::Plan(plan))
            .partially(Partial::of(docs.len(), made, failed)));
    }
    // An earlier invocation owns the single intent slot until recovery has
    // classified every item. Never replace that record with the new batch, and
    // never hide a terminal conflict behind the outcome of a later request.
    let previous = recover_archive_batch(host)?;
    if !previous.failures.is_empty() {
        let made = previous.done.len();
        let total = made + previous.failures.len();
        let mut look = previous.failures.clone();
        look.extend(previous.link_failures);
        let notify = archive(
            D_ARCHIVE_EARLIER,
            made,
            &previous.folder,
            Some(why(host, &look)),
        );
        let count = Partial::of(total, made, previous.failures);
        let outcome = CommandOutcome::notify(notify).partially(count);
        return Ok(archive_undoable(outcome, previous.moved, &previous.folder));
    }

    let (items, mut failed) = archive_items(host, &docs, &folder);
    let batch = ArchiveBatch {
        schema_version: ARCHIVE_SCHEMA,
        items,
    };

    // A bad member rejects the *entire* fresh batch; the failures still name
    // every invalid member, while successful members remain untouched.
    let mut report = if failed.is_empty() && !batch.items.is_empty() {
        archive_store(host, &batch)?;
        recover_archive_batch(host)?
    } else {
        ArchiveRecovery::default()
    };
    // I link rimasti vecchi di un lotto di prima, finito senza conflitti
    // adesso, si dicono con questo esito invece di sparire.
    report.link_failures.splice(0..0, previous.link_failures);
    let made = report.done.len();
    failed.extend(report.failures);
    let notify = archive_done(host, made, &folder, &failed, &report.link_failures);
    let count = Partial::of(docs.len(), made, failed);
    let outcome = CommandOutcome::notify(notify).partially(count);
    Ok(archive_undoable(outcome, report.moved, &folder))
}

/// Offre l'annullamento solo se il lotto ha spostato qualcosa.
fn archive_undoable(
    outcome: CommandOutcome,
    moved: Vec<(DocId, DocId)>,
    folder: &str,
) -> CommandOutcome {
    if moved.is_empty() {
        return outcome;
    }
    outcome.undoable(Undo {
        label: archive(U_ARCHIVE, moved.len(), folder, None),
        steps: archive_back(moved),
    })
}

// ---------------------------------------------------------------------------
// settings.* (§11.1)
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
/// Le impostazioni **dichiarate**, chieste al canale dati come le chiederebbe
/// la shell.
///
/// Passa da `query_index` e non da una capacità nuova perché è la regola della
/// decisione 0013: un elenco è *dati*, e i dati hanno un canale solo. Ne segue
/// una proprietà che serve qui e non altrove — un comando che elenca le
/// impostazioni vede **le stesse righe** che vede il pannello, comprese quelle
/// dei plugin di terzi, senza conoscerne nessuna.
fn declared(host: &dyn HostApi) -> Result<Vec<SettingEntry>, PluginError> {
    match host.query_index(IndexQuery::Settings { plugin: None })? {
        IndexResult::Settings(entries) => Ok(entries),
        other => Err(off_topic("delle impostazioni", &other)),
    }
}

/// Una risposta di `query_index` di un'altra specie da quella chiesta: è un
/// guasto dell'host, non dell'utente.
fn off_topic(expected: &str, other: &IndexResult) -> PluginError {
    PluginError::Internal(
        format!(
            "risposta fuori tema: attese {expected}, arrivato {}",
            other.kind_name()
        )
        .into(),
    )
}

/// Legge un valore **dalla stringa**, secondo la specie che la chiave dichiara.
///
/// Un comando si compila da una riga di comando, da un JSON di automazione o da
/// un modello (22.4): il suo `value` è testo, e a dargli un tipo è lo schema —
/// che è l'unico posto in cui quel tipo è scritto. È la stessa mossa dei
/// `ParamSpec`, un livello più in là: qui la specie non la dichiara il comando,
/// la dichiara la chiave che si sta toccando.
fn parse_value(kind: &SettingKind, raw: &str) -> Result<SettingValue, PluginError> {
    let bad = |key: &str| PluginError::BadArgs(one(key, A_VALUE, raw));
    match kind {
        SettingKind::Toggle { .. } => match raw.trim().to_ascii_lowercase().as_str() {
            "true" | "1" | "on" | "sì" | "si" => Ok(SettingValue::Toggle(true)),
            "false" | "0" | "off" | "no" => Ok(SettingValue::Toggle(false)),
            _ => Err(bad(AND_NOT_A_TOGGLE)),
        },
        SettingKind::Number { .. } => raw
            .trim()
            .parse::<f64>()
            .map(SettingValue::Number)
            .map_err(|_| bad(AND_NOT_A_NUMBER)),
        SettingKind::Text { .. } | SettingKind::Choice { .. } => {
            Ok(SettingValue::Text(raw.to_string()))
        }
        // La virgola e non il JSON: chi scrive `a, b` in un campo di testo sta
        // scrivendo due voci, e chiedergli le virgolette vorrebbe dire fargli
        // scrivere JSON dentro una stringa di un JSON.
        SettingKind::List { .. } => Ok(SettingValue::List(
            raw.split(',')
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .collect(),
        )),
    }
}

/// Perché `value` non va a una chiave di specie `kind`, in parole. Chi decide
/// è [`SettingKind::rejects`], che sta nel contratto e scrive per il log.
fn refused_value(key: &str, kind: &SettingKind, value: &SettingValue) -> Option<Text> {
    let detail = kind.rejects(value)?;
    tracing::warn!(key, detail, "valore di un'impostazione rifiutato");
    Some(match (kind, value) {
        (SettingKind::Number { min, max, .. }, SettingValue::Number(_)) => {
            let bound = |name: &str, bound: f64| Arg::text(name, bound.to_string());
            match (*min, *max) {
                (Some(min), Some(max)) => {
                    Text::message(E_SETTING_RANGE, vec![bound("min", min), bound("max", max)])
                }
                (Some(min), None) => Text::message(E_SETTING_MIN, vec![bound("min", min)]),
                (None, Some(max)) => Text::message(E_SETTING_MAX, vec![bound("max", max)]),
                (None, None) => Text::key(E_SETTING_KIND),
            }
        }
        (SettingKind::Choice { options, .. }, SettingValue::Text(_)) => {
            let options: Vec<_> = options.iter().map(|option| &*option.value).collect();
            one(E_SETTING_CHOICE, "choices", &options.join(", "))
        }
        _ => Text::key(E_SETTING_KIND),
    })
}

/// Un testo che non è JSON: dove guardare, e al log la prosa del parser.
fn not_json(error: &serde_json::Error) -> Text {
    tracing::warn!(%error, "JSON che non si legge");
    Text::message(
        E_NOT_JSON,
        vec![
            Arg::int("line", error.line() as i64),
            Arg::int("column", error.column() as i64),
        ],
    )
}

/// I perché dei guasti di un comando, in una riga ([`crate::refusal::why`]).
fn why(host: &dyn HostApi, failures: &[Failure]) -> String {
    crate::refusal::why(failures, &catalog(), host)
}

/// La riga di una chiave, o l'errore che dice che non esiste.
fn entry_of(host: &dyn HostApi, key: &str) -> Result<SettingEntry, PluginError> {
    declared(host)?
        .into_iter()
        .find(|and| and.spec.key == key)
        .ok_or_else(|| PluginError::BadArgs(one(E_UNDECLARED_KEY, A_KEY, key)))
}

/// Il cancello della chiave, applicato **prima di sapere in che modo si sta
/// girando**.
///
/// Un comando è un programma, quindi passa dai due cancelli come chiunque
/// altro; ciò che questa funzione aggiunge è che il rifiuto arrivi **anche in
/// simulazione**. Il gate vero resta quello dell'host
/// ([`HostApi::set_setting`]), che è dove il non-scrivere è garantito e non
/// promesso: qui si guadagna solo che il piano dica ciò che succederebbe
/// davvero, che è tutto ciò per cui un piano esiste (decisione 0010).
fn deny_if_not_writable(entry: &SettingEntry) -> Result<(), PluginError> {
    if entry.spec.program_writable {
        return Ok(());
    }
    Err(PluginError::PermissionDenied(one(
        E_NOT_PROGRAM_WRITABLE,
        A_KEY,
        &entry.spec.key,
    )))
}

fn settings_set(
    args: Args,
    mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    let key = args.text("key").expect("parametro obbligatorio");
    let raw = args.text("value").expect("parametro obbligatorio");
    let entry = entry_of(host, key)?;
    deny_if_not_writable(&entry)?;
    let value = parse_value(&entry.spec.kind, raw)?;
    // Il piano deve attraversare lo stesso cancello dell'applicazione: il kernel
    // lo ripeterà in `set_setting`, ma il dry-run non arriva fin lì.
    if let Some(text) = refused_value(key, &entry.spec.kind, &value) {
        let reason = crate::refusal::reason(&PluginError::BadArgs(text), &catalog(), &*host);
        return Err(PluginError::BadArgs(Text::message(
            E_SETTING_REFUSED,
            vec![Arg::text(A_KEY, key), Arg::text(A_REASON, reason)],
        )));
    }

    // La simulazione dice cosa cambierebbe **e da cosa**: un piano senza
    // documenti sarebbe vuoto (un'impostazione non è una nota), quindi ciò che
    // si mostra è il messaggio. È il limite dichiarato di `CommandPlan` su
    // questo raggio, non una dimenticanza.
    if mode.is_dry_run() {
        return Ok(CommandOutcome::notify(Text::message(
            Y_SETTINGS_SET,
            vec![
                Arg::text(A_KEY, key),
                Arg::text(A_FROM, display(&entry.value)),
                Arg::text(A_VALUE, display(&value)),
            ],
        ))
        .with_effect(CommandEffect::Plan(CommandPlan {
            summary: one(P_SETTINGS_SET, A_KEY, key),
            ..CommandPlan::default()
        })));
    }
    host.set_setting(key, value.clone())?;
    Ok(CommandOutcome::notify(Text::message(
        D_SETTINGS_SET,
        vec![Arg::text(A_KEY, key), Arg::text(A_VALUE, display(&value))],
    )))
}

fn settings_reset(
    args: Args,
    mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    let key = args.text("key").expect("parametro obbligatorio");
    let entry = entry_of(host, key)?;
    deny_if_not_writable(&entry)?;
    if mode.is_dry_run() {
        return Ok(CommandOutcome::notify(Text::message(
            Y_SETTINGS_RESET,
            vec![
                Arg::text(A_KEY, key),
                Arg::text(A_VALUE, display(&entry.value)),
            ],
        ))
        .with_effect(CommandEffect::Plan(CommandPlan {
            summary: one(P_SETTINGS_RESET, A_KEY, key),
            ..CommandPlan::default()
        })));
    }
    host.reset_setting(key)?;
    Ok(CommandOutcome::notify(one(D_SETTINGS_RESET, A_KEY, key)))
}

/// Esporta ciò che **qualcuno ha deciso**, e non i default.
///
/// I default non sono una configurazione: sono ciò che vale quando non c'è una
/// configurazione, e portarli dentro un export vorrebbe dire che reimportarlo
/// **decide** tutto ciò che nessuno aveva deciso — cioè congela per sempre i
/// default di oggi, compresi quelli che cambieranno.
fn settings_export(host: &mut dyn HostApi) -> Result<CommandOutcome, PluginError> {
    let mut decise = serde_json::Map::new();
    for entry in declared(host)? {
        if entry.source != SettingSource::Default {
            decise.insert(
                entry.spec.key.clone(),
                serde_json::to_value(&entry.value)
                    .map_err(|and| PluginError::Internal(and.to_string().into()))?,
            );
        }
    }
    let count = decise.len();
    Ok(
        CommandOutcome::notify(count_text(D_SETTINGS_EXPORT, count)).with_effect(
            CommandEffect::Custom {
                ns: SETTINGS_NS.to_string(),
                payload: serde_json::Value::Object(decise),
            },
        ),
    )
}

/// Rimette dentro una configurazione esportata, **una chiave alla volta**.
///
/// Non è tutto-o-niente, ed è una scelta: un file che nomina una chiave di un
/// plugin che non c'è più non deve impedire di applicare le altre venti. Ciò
/// che non entra viene **contato e detto** — che è la differenza fra un import
/// parziale e un import parziale in silenzio.
fn settings_import(
    args: Args,
    mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    let raw = args.text("json").expect("parametro obbligatorio");
    let parsed: serde_json::Value =
        serde_json::from_str(raw).map_err(|error| PluginError::BadArgs(not_json(&error)))?;
    let object = parsed
        .as_object()
        .ok_or_else(|| PluginError::BadArgs(Text::key(E_NOT_AN_OBJECT)))?;

    let declared: BTreeMap<String, SettingEntry> = declared(host)?
        .into_iter()
        .map(|and| (and.spec.key.clone(), and))
        .collect();

    let before = object.len();
    let (mut applied, mut skipped): (usize, Vec<Failure>) = (0, Vec::new());
    for (key, raw_value) in object {
        let Some(entry) = declared.get(key) else {
            let error = PluginError::BadArgs(Text::key(E_SETTING_UNKNOWN));
            skipped.push(skipped_key(host, key, error));
            continue;
        };
        let value: SettingValue = match serde_json::from_value(raw_value.clone()) {
            Ok(value) => value,
            Err(_) => {
                let error = PluginError::BadArgs(Text::key(E_SETTING_UNREADABLE));
                skipped.push(skipped_key(host, key, error));
                continue;
            }
        };
        if let Some(text) = refused_value(key, &entry.spec.kind, &value) {
            skipped.push(skipped_key(host, key, PluginError::BadArgs(text)));
            continue;
        }
        // Il cancello della chiave si applica **anche in simulazione**, o il
        // piano direbbe una cosa e l'applicazione ne farebbe un'altra: senza
        // questa riga un dry-run su un file che nomina `privacy.telemetry`
        // risponde «2 applicate», e l'apply subito dopo «1 applicata, 1
        // saltata». Un piano che non è ciò che succederebbe non è un piano
        // (decisione 0010).
        if deny_if_not_writable(entry).is_err() {
            let error = PluginError::PermissionDenied(Text::key(E_SETTING_PROTECTED));
            skipped.push(skipped_key(host, key, error));
            continue;
        }
        if mode.is_dry_run() {
            applied += 1;
            continue;
        }
        match host.set_setting(key, value) {
            Ok(()) => applied += 1,
            // Il rifiuto più importante è questo, e va **detto**: un file di
            // impostazioni che passa di mano non sposta le chiavi che un
            // programma non può scrivere.
            Err(and) => skipped.push(skipped_key(host, key, and)),
        }
    }

    let message = if skipped.is_empty() {
        count_text(D_SETTINGS_IMPORT, applied)
    } else {
        Text::message(
            D_SETTINGS_IMPORT_PARTIAL,
            vec![
                Arg::int(A_COUNT, applied as i64),
                Arg::int(A_SKIPPED, skipped.len() as i64),
                // Ogni riga è già una frase intera, col nome della chiave.
                Arg::text(
                    A_REASONS,
                    skipped
                        .iter()
                        .map(|failure| failure.error.message().to_string())
                        .collect::<Vec<_>>()
                        .join("; "),
                ),
            ],
        )
    };
    let outcome = CommandOutcome::notify(message).partially(Partial::of(before, applied, skipped));
    Ok(if mode.is_dry_run() {
        outcome.with_effect(CommandEffect::Plan(CommandPlan {
            summary: count_text(P_SETTINGS_IMPORT, applied),
            ..CommandPlan::default()
        }))
    } else {
        outcome
    })
}

/// Un valore dentro un messaggio, **come dato**.
///
/// Diceva «acceso» e «spento» e «niente», cioè tre parole italiane che
/// finivano dentro una frase composta altrove — e una parola dentro una frase è
/// la cosa che il motore dei template della 0040 non sa comporre: un argomento
/// è `ArgValue`, e `ArgValue::Text` è dato per definizione («se andasse
/// tradotto sarebbe una chiave, non un argomento»).
///
/// Quindi un interruttore si mostra come `true`/`false`, che è la stessa cosa
/// che chi lo cambia scrive in `settings.set` e nel file: non è una resa più
/// povera, è la stessa in tutte le lingue. L'elenco vuoto è un trattino lungo,
/// che non è parola di nessuno.
fn display(value: &SettingValue) -> String {
    match value {
        SettingValue::Toggle(v) => format!("`{v}`"),
        SettingValue::Number(n) => n.to_string(),
        SettingValue::Text(t) => format!("`{t}`"),
        SettingValue::List(the) if the.is_empty() => "—".into(),
        SettingValue::List(the) => the.join(", "),
    }
}

#[cfg(test)]
mod refusal_tests;
#[cfg(test)]
mod tests;
