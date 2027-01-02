//! # fub-host — chi monta Fub
//!
//! Il **composition root** e la sessione di un vault aperto, fuori da qualunque
//! host concreto: registro dei formati, dichiarazione delle feature ufficiali,
//! indice di ricerca, versioning, view, comandi, sintassi innestate e renderer
//! si montano qui — non dentro un `#[tauri::command]`.
//!
//! La ragione è il conto del §8.2: quel montaggio ha **cinque clienti
//! previsti** — la CLI (27.1), l'API locale (27.2), l'headless degli e2e (17.2
//! e 27.4), il mobile (26.2) e la PWA (26.3) — e finché stava dentro un comando
//! Tauri nessuno di loro poteva riusarlo. Ognuno avrebbe finito per ricopiarlo,
//! cioè per avere una **propria idea** di quali feature esistono e in che ordine
//! si registrano; e due idee diverse della stessa tabella di montaggio non si
//! accorgono mai di essere diverse, perché nessuna delle due è scritta in un
//! posto dove l'altra la legge.
//!
//! **Invariante:** questo crate non dipende da `tauri`. È il rovescio del §16.3
//! — quello divide le feature, questo separa *chi le monta* da *chi disegna* —
//! ed è presidiata da `crates/fub-abi/tests/dependency_invariant.rs`, perché
//! «`fub-app` è ridotto a colla Tauri» detto e basta è un'affermazione, non
//! una proprietà.
//!
//! ## Le tre porte verso l'host concreto
//!
//! Ciò che di un'app vera *non* può stare qui non è il montaggio: sono i tre
//! punti in cui il montaggio tocca il mondo, e ognuno ha un trait.
//!
//! - Il watcher interno — `notify` quando disponibile, nessun rilevamento
//!   altrimenti — osserva le scritture altrui senza esporre il lock del
//!   workspace.
//! - [`EventSink`] — dove finiscono gli eventi del kernel una volta usciti.
//!   Per l'app è il webview; per una CLI è stdout; per gli e2e è niente.
//! - [`Host::open`] — chi decide *quando* si apre. L'host non apre da sé.
//!
//! ## Le capacità di un lavoro lungo
//!
//! [`JobHost`] è l'`HostApi` che un job riceve (§9.1,
//! [decisione 0027](../../../docs/decisions/0183-composizione-host-kernel.md)),
//! e sta qui per la stessa ragione del `RwLock`: il kernel non sa che esiste un
//! lock, e un host che ne prende uno **per chiamata** può nascere solo dove il
//! lock è di casa.
//!
//! ## Chi possiede i bundle
//!
//! [`BundleRegistry`] è chi monta un plugin coi suoi provider e lo **possiede**
//! finché è vivo (§9.3,
//! [decisione 0031](../../../docs/decisions/0183-composizione-host-kernel.md)). Sta
//! qui e non nel kernel per una ragione sola: l'`HostApi` non ha capacità di
//! registrazione ([decisione 0013](../../../docs/decisions/0185-capability-un-solo-guard.md)),
//! quindi un plugin non può registrarsi da sé — qualcuno che ha un
//! `&mut Workspace` deve leggergli il manifest, dichiararlo, attivarlo e
//! registrare ciò che offre. [`mount()`] è la tabella delle otto righe ufficiali,
//! e ogni riga è un [`Bundle`] come lo sarà un plugin di terzi.
//!
//! ## Chi esegue il lavoro lungo
//!
//! [`JobRunner`] è il pool che drena la coda dei job e li esegue fuori dal giro
//! sincrono (§9.3,
//! [decisione 0032](../../../docs/decisions/0183-composizione-host-kernel.md)). Prima
//! quella coda non la drenava nessuno in produzione: `spawn_job` accodava e
//! basta. Il pool passa al job un [`JobHost`] — che il prestito se lo prende una
//! chiamata alla volta — e il **corpo** glielo dà [`BundleRegistry::body`].
//! Annullare un job è alzare una bandiera: da lì in poi il suo host gli dice di
//! no, e chi chiude aspetta chi ha già cominciato.
//!
//! ## Dove sta la configurazione
//!
//! Il §11.1 ha dato all'host due cose che non aveva: il **livello macchina**
//! delle impostazioni (`config`, `MachineSettings` del kernel) e il **registro
//! dei vault** (`VaultRegistry`). Sono la stessa mancanza vista da due lati —
//! *un elenco di vault non sta in nessun vault* — e stanno qui perché *dove* si
//! scrive è una decisione dell'installazione, non del kernel: chi non ne ha una
//! (un test, un e2e headless) lavora in memoria, e non tocca la cartella di
//! configurazione di chi lo esegue. L'host possiede il registro e distribuisce
//! soltanto il suo [`VaultRegistryHandle`], una porta cloneable che non dipende
//! dal lock di alcun workspace.
//!
//! ## Cosa NON è ancora qui
//!
//! Il §8.2 elencava anche lo storage del §15.1.

/// Automazione locale P13: parser `fub://`, callback, capture v1, pairing e
/// framing NM. Puro: nessuna I/O, nessun vault, nessuna rete.
pub mod automation;
mod bridge;
/// La cattura rapida: il comando dell'host `capture.apply`, uno per ogni
/// trasporto (clipper, condivisione mobile, CLI).
pub mod capture;
/// Il registro dei guasti della pagina: le eccezioni e i rifiuti che nessuno
/// ha raccolto nella WebView, scritti nel log di questa macchina.
pub mod client_faults;
/// I componenti di un vault: la mappa (le righe stanno in `fub-features`, il
/// risolutore in `fub-componenti`), lo stato nelle chiavi del vault, e come
/// si accendono e si spengono.
pub mod componenti;
pub mod config;
/// **La porta unica dei lucchetti** e la politica del veleno (decisione 0120).
mod connector_tokens;
/// Il canale di controllo: la CLI e l'host nativo del clipper chiedono all'app
/// che tiene aperto il vault, invece di trovarlo occupato.
pub mod control;
/// I file delle app Craft: il bundle `fub.craft`, che risponde l'anteprima di
/// un file con la sua cache.
#[cfg(feature = "craft")]
pub mod craft;
/// L'anteprima di un file Craft fatta dalla CLI dell'app, dopo un gesto.
pub mod craft_render;
mod custody;
mod doc_names;
/// Il contratto del pacchetto dei documenti scambiato tra host e worker (Piano 7 T3).
pub mod document_package;
/// I disegni aperti nel motore del disegno e le sei porte lato host (K5).
mod drawing;
mod engines;
mod export_folder;
pub mod format_source;
mod job_phrases;
pub mod jobs;
/// La scheda di un collegamento: titolo e icona di un URL, soltanto su richiesta.
#[cfg(feature = "http-client")]
pub mod link_card;
/// Le tessere della vista Mappa di una Base, dagli host che questa macchina ammette.
pub mod map_tiles;
pub mod mount;
/// Il filo verso fuori (§23.3), dietro la cargo feature `http-client` per la
/// ragione del watcher: il trait esiste anche per i montaggi che una rete non
/// ce l'hanno.
#[cfg(feature = "http-client")]
pub mod net;
#[cfg(any(feature = "rich", feature = "xlsx"))]
mod new_file;
pub mod obsidian_import;
/// «Apri con»: quali app Craft aprono un file del vault, e aprirlo con una.
pub mod open_with;
#[cfg(feature = "http-client")]
pub mod publish;
mod query;
pub mod records;
pub mod registry;
pub mod regular_file;
#[cfg(feature = "http-client")]
pub mod remote;
pub mod resources;
mod rich;
pub mod runner;
mod secret_file;
pub mod session;
pub mod settings;
pub mod shell;
mod startup_diagnostic;
/// Una bandiera di annullamento sola per chi ne ha più d'una, o un tempo limite.
mod stop_relay;
pub mod support;
mod teardown;
pub mod theme;
/// Il custode del tema collegato e l'osservatore della sua cartella.
pub mod theme_watch;
#[cfg(feature = "http-client")]
pub mod updates;
pub mod uri_inbox;
pub mod vault_path;
pub mod vaults;
/// **Chi aspetta cosa** fra il turno di scrittura e l'istanza di un componente
/// (FUB-019): il grafo che lascia cedere a chi sta dentro il guest.
pub mod waits;
/// Il tempo di **parete** dello scheduler (§22.4, decisione 0091).
mod wall;
mod watcher;
pub mod web_clip;
mod workbook;
extern crate self as fub_host;
pub use custody::Custody;
pub use engines::OpenKey;
#[cfg(feature = "notify-watcher")]
pub use watcher::NotifyWatcher;
#[cfg(test)]
pub(crate) use watcher::{ExternalChange, ExternalSync};
/// Il rilevamento delle modifiche esterne è una scelta di chi compone l'host
/// ([`Host::with_watcher`]): `notify` di serie, nessuno, o una fabbrica del
/// banco che consegna i cambiamenti a comando.
pub use watcher::{NoWatcher, VaultWatcher, WatcherFactory};
#[cfg(test)]
mod legacy_tests;
#[cfg(test)]
mod quiet_panic;

/// I promemoria dei compiti per chi li notifica fuori dal kernel, cioè l'app:
/// la domanda e la risposta della rotta, la regola di quando suonano e le
/// parole della notifica. Passano di qui perché chi monta è il solo che
/// raggiunge le feature ufficiali (`the_glue_does_not_bypass_the_mounter`).
#[cfg(feature = "tasks")]
pub mod reminders {
    pub use fub_features::tasks::reminders::{
        notification_more, notification_words, NotificationWords, ReminderEntry, ReminderList,
        ReminderWatch, RemindersQuery, WatchStep,
    };
    pub use fub_features::TASKS_ID;
}

/// I file che una lista di operazioni farebbe misurare su una lavagna, per
/// l'MCP di `fub-cli`, che li giudica con le sue radici prima di `canvas.*`.
#[cfg(feature = "lavagna")]
pub use fub_features::lavagna::files_measured as canvas_files_measured;
/// Il percorso che `canvas.create` legge da nome e cartella, per lo stesso
/// giudizio.
#[cfg(feature = "lavagna")]
pub use fub_features::lavagna::placed as canvas_placed;

pub use config::{config_dir, install_logging, log_path};
pub use connector_tokens::CONNECTOR_TOKEN;
pub use document_package::{
    cap_missing, DocumentPackageError, DocumentWriteHeader, PackageFormat, PackageMeta,
    ReadOnlyReason, DOCUMENT_WRITE_HEADER, DRAFT_HEADER, DRAFT_PACKAGE_MAX_BYTES, DRAFT_VERSION,
    MISSING_MAX, PACKAGE_MAX_BYTES,
};
pub use format_source::{FormatSource, PreparedFormatSource};
pub use jobs::JobHost;
pub use mount::{mount, Mounted};
pub use records::{EmbedContent, UnreadDoc, VaultInfo};
pub use registry::{
    Bundle, BundleClaim, BundleError, BundleInfo, BundleRegistry, OnlyProviders, StartupBundle,
    StartupLease, StartupSnapshot, StartupSource, StartupValidity,
};
pub use resources::{
    ResourceDescriptor, ResourceHandle, ResourceHost, ResourceKind, ResourceLease, ResourceTable,
    ResourceWrite, ResourceWriteReceipt,
};
pub use runner::{InProgress, JobRunner, ShutDown, DEFAULT_JOB_THREADS};
pub use session::{
    doc_id, document_text, Delivery, DocumentText, DraftPackage, EventSink, Host, PackageRead,
    ShellNotice, SnapshotHostError, VaultSession,
};
pub use settings::{initial_vault, versioning_enabled, CORE_ID};
pub use startup_diagnostic::StartupDiagnostic;
pub use theme::{ThemeInfo, ThemePayload};
pub use vaults::{VaultEntry, VaultRegistry, VaultRegistryHandle};
