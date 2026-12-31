//! L'elenco delle **feature ufficiali** di questo crate: chi sono, come si
//! chiamano, cosa dichiarano e — per chi ne registra uno — come si costruisce il
//! loro provider.
//!
//! # Perché sta qui e non nel banco di prova
//!
//! La tentazione era metterlo in `fub-testkit`, dove stanno le altre comodità
//! dei presidi. Non si può: `fub-abi/tests/dependency_invariant.rs::the_test_bench_enters_no_library`
//! vieta di dichiarare il banco fra le dipendenze **normali**, e
//! `fub_host::mount` è codice di libreria. Un inventario nel banco sarebbe
//! leggibile dai test e invisibile alla produzione — cioè la forma che il
//! §16.7 della vecchia roadmap
//! accusa: un elenco che *descrive* la registrazione senza esserne la causa.
//!
//! Sta qui perché questo è il crate che **possiede** quei tipi: chi aggiunge
//! una feature ufficiale scrive il modulo qui accanto, e la riga che la mette
//! in circolo è a un file di distanza dal tipo che ha appena scritto.
//!
//! # Non è una copia: è la sorgente
//!
//! `fub_host::mount` non elenca più le feature — le **itera da qui**, in
//! quest'ordine, e monta ognuna con lo stesso ciclo: ciò che registra, le
//! impostazioni che dichiara e i servizi che fornisce o richiede sono campi di
//! questa riga, non rami scritti nell'host per id. Ciò che soltanto chi monta sa
//! fare — aprire l'indice di ricerca nella cartella dati che assegna, tenere lo
//! store delle versioni — è anch'esso dichiarato qui, come [`HostWiring`]. Ne
//! segue la proprietà che serviva: una feature fuori da questo elenco non è montata,
//! quindi non esiste per l'utente, e non c'è nessuno stato in cui l'inventario
//! sia incompleto *e* l'app funzioni. Prima l'elenco vero stava in `mount.rs`
//! e questo sarebbe stato la quinta copia.
//!
//! Che i due non divergano lo presidia `fub-host/tests/official_views.rs`: monta
//! un workspace vero e confronta i bundle montati e le view registrate con ciò
//! che l'inventario promette, nei due versi. Una registrazione a mano che
//! aggira l'inventario è rossa.
//!
//! # Le view sono un sottoinsieme, non un secondo elenco
//!
//! Il buco visibile a occhio nudo era la **quinta view**: quattro presidi ne
//! elencavano quattro per nome. Ma `catalogs.rs` ne elencava otto a mano — view
//! più ricerca, versioning, comandi e blocchi — cioè lo stesso difetto un giro
//! più largo: una **nona feature** entrerebbe senza che nessuno presidi il suo
//! catalogo. Per questo l'inventario è per le feature, e [`every_official_view`]
//! è una **view** sopra di esso, non una seconda tabella: due tabelle da tenere
//! allineate sono il problema, non la soluzione.
//!
//! Il core (`fub.core`) **non** sta qui, e non è una dimenticanza: le sue
//! impostazioni e il suo catalogo stanno in `fub-host` accanto allo schema che
//! descrivono, perché sono configurazione dell'app, non di una feature — ed è
//! anche per questo che non si può spegnere.
//!
//! # Ogni riga è anche una cargo feature
//!
//! Ogni riga di questo elenco sta dietro un `#[cfg(feature = "…")]`, e il nome
//! della cargo feature è il nome del modulo qui accanto (il suffisso dell'id:
//! `fub.search` ↔ `search`). È il primo tempo del
//! §16.3 della vecchia roadmap,
//! ed è il motivo per cui **si legge qui**: se la scelta di compilare o saltare
//! un bundle vivesse solo nel `Cargo.toml`, l'inventario tornerebbe a
//! *descrivere* ciò che esiste invece di costituirlo — verde anche in una build
//! che promette un pannello che nessuno ha compilato. Qui le due cose sono la
//! stessa per costruzione: la riga sparisce col modulo, `mount` non la vede, e
//! il bundle non è dichiarato. Che i due elenchi non divergano lo custodisce
//! `tests/cargo_features.rs`, che li confronta senza tabella di corrispondenza:
//! il nome è lo stesso, quindi si calcola.
//!
//! Ogni riga ha anche la sua riga nella mappa dei componenti
//! ([`crate::componenti`]), con la stessa cargo feature: lì stanno il gruppo,
//! il tipo e ciò che usa, e i requisiti che sono solo della mappa.
//!
//! La misura che giustifica tutto è una: con la sola `outline`, il grafo delle
//! dipendenze di questo crate scende da **120 crate a 26**, perché tantivy sta
//! dietro `search`.
//!
//! # Perché puntatori a funzione
//!
//! Ogni riga non porta un provider costruito ma la **funzione che lo costruisce**:
//! così l'elenco è uno `static`, che si legge senza allocare e si tiene per
//! riferimento senza chiedersi chi lo possiede. Ogni consumatore — la tabella
//! di mount, i presidi delle feature — se lo costruisce quando gli serve, che
//! è anche l'unica forma onesta: due mount dello stesso vault non devono
//! condividere un'istanza di pannello.

use fub_abi::custom::{CustomRenderer, SyntaxRule};
use fub_abi::settings::SettingSpec;
use fub_abi::text::StringCatalog;
use fub_abi::traits::{CommandProvider, IndexProvider, ViewProvider};
use fub_abi::transfer::ExportProvider;

#[cfg(feature = "backlinks")]
use crate::backlinks::{self, BacklinksView, MentionCommands, BACKLINKS_ID};
#[cfg(feature = "backup")]
use crate::backup::{self, BackupCommands, BackupView, BACKUP_ID};
#[cfg(feature = "base")]
use crate::base::{self, BaseCommands, BaseIndex, BASE_ID};
#[cfg(feature = "blocks")]
use crate::blocks::{
    self, CommentRule, DiagramRenderer, DiagramRule, HighlightRule, MathRenderer, MathRule,
    BLOCKS_ID,
};
#[cfg(feature = "commands")]
use crate::commands::{self, CoreCommands, COMMANDS_ID};
#[cfg(feature = "dashboard")]
use crate::dashboard::{self, DashboardView, DASHBOARD_ID};
#[cfg(feature = "draw")]
use crate::draw::{self, DRAW_ID};
#[cfg(feature = "formatting")]
use crate::formatting::{self, FormattingCommands, FORMATTING_ID};
#[cfg(feature = "graph")]
use crate::graph::{self, GraphCommands, GraphView, GRAPH_ID};
#[cfg(feature = "lavagna")]
use crate::lavagna::{self, LavagnaCommands, LAVAGNA_ID};
#[cfg(feature = "outline")]
use crate::outline::{self, OutlineCommands, OutlineView, OUTLINE_ID};
#[cfg(feature = "draw")]
use crate::pdf_export::book::{self as pdf_libro, ConIlLibro};
#[cfg(feature = "draw")]
use crate::pdf_export::command::{self as pdf_comando, ConIlComando};
#[cfg(feature = "draw")]
use crate::pdf_export::lavoro::{self as pdf_lavoro, ConIlPdf};
#[cfg(feature = "proof")]
use crate::proof::{self, ProofCommands, PROOF_ID};
#[cfg(feature = "properties")]
use crate::properties::{self, PropertiesCommands, PropertiesView, PROPERTIES_ID};
#[cfg(feature = "queries")]
use crate::queries::{self, QueriesCommands, QueriesView, QUERIES_ID};
#[cfg(feature = "search")]
use crate::search::{self, SEARCH_ID};
#[cfg(feature = "stats")]
use crate::stats::{self, StatsView, STATS_ID};
#[cfg(feature = "tags")]
use crate::tags::{self, TagCommands, TagPanelView, TAGS_ID};
#[cfg(feature = "tasks")]
use crate::tasks::{self, TasksView, TASKS_ID};
#[cfg(feature = "template")]
use crate::template::{self, TemplateCommands, TemplateView, TEMPLATE_ID};
#[cfg(feature = "trash")]
use crate::trash::{self, TrashView, TRASH_ID};
#[cfg(feature = "versioning")]
use crate::versioning::{self, HistoryView, VersioningCommands, VERSIONING_ID};

/// Costruisce le regole di sintassi di una feature.
pub type SyntaxRules = fn() -> Vec<Box<dyn SyntaxRule>>;
/// Costruisce i renderer di una feature.
pub type Renderers = fn() -> Vec<Box<dyn CustomRenderer>>;
/// Costruisce i provider di export di una feature.
pub type Exports = fn() -> Vec<Box<dyn ExportProvider>>;
/// Il corpo dei lavori lunghi che i comandi di una feature accodano
/// (`HostEvents::spawn_job`): il nome del lavoro, la sua richiesta e l'host del
/// lavoro, che lo ferma quando è annullato.
pub type Jobs = fn(
    &str,
    serde_json::Value,
    &mut dyn fub_abi::traits::HostApi,
) -> Result<serde_json::Value, fub_abi::PluginError>;

/// Una riga dell'inventario: una feature ufficiale di questo repo.
///
/// I campi sono ciò che serve a **dichiararla** — id, nome, stringhe,
/// impostazioni, servizi forniti e richiesti — più i provider che si costruiscono
/// con una chiamata e basta. Chi monta li legge tutti con lo stesso ciclo e non
/// confronta l'id con niente: una feature nuova che registra un indice, una
/// regola o un renderer lo dichiara qui e basta.
///
/// Resta fuori ciò che una chiamata non costruisce: l'indice di ricerca si apre
/// nella cartella dati che l'host assegna e può non aprirsi, l'handler del
/// versioning ha bisogno di uno store che vive in chi monta. Quelle due non
/// diventano un campo per eccezione: la riga dichiara *quale* collegamento le
/// serve ([`HostWiring`]) e l'host sa farlo.
pub struct OfficialFeature {
    /// L'id del **componente**: lo spazio dati, l'intestazione dell'`HostApi`,
    /// la chiave nell'inventario dei bundle e in `plugins.disabled`. Non è l'id
    /// di una `ViewSpec`, che è un'altra cosa e la dichiara il provider.
    pub id: &'static str,
    /// Il nome leggibile del bundle, quello che finisce nel manifest e quindi
    /// sotto gli occhi di chi apre il pannello delle impostazioni.
    pub name: &'static str,
    /// Le stringhe che il componente dichiara (§12.1), in tutte le lingue in cui
    /// sono scritte.
    pub catalog: fn() -> Vec<StringCatalog>,
    /// Come si costruisce il suo [`ViewProvider`], se ne registra uno. `None`
    /// per ricerca, comandi, blocchi, base e disegni, che registrano altro.
    ///
    /// Ne nasce uno per montaggio: un pannello non ha stato da condividere fra
    /// vault diversi, e se un giorno ne avesse sarebbe una ragione in più per
    /// non condividerlo.
    pub view: Option<fn() -> Box<dyn ViewProvider>>,
    /// Come si costruisce il suo [`CommandProvider`], se ne registra uno. Oggi
    /// è uno solo, ed è precisamente il motivo per cui il campo esiste invece di
    /// un caso speciale scritto nel presidio: «oggi è uno solo» è la premessa
    /// che il §16.7 accusa, non una che si possa dare per buona.
    pub commands: Option<fn() -> Box<dyn CommandProvider>>,
    /// Come si costruisce il suo [`IndexProvider`], se ne registra uno che non
    /// chiede niente a chi monta.
    pub index: Option<fn() -> Box<dyn IndexProvider>>,
    /// Le regole di sintassi che innesta, nell'ordine in cui si registrano.
    pub syntax: Option<SyntaxRules>,
    /// I renderer delle specie che quelle regole producono.
    pub renderers: Option<Renderers>,
    /// I provider di export, cioè le destinazioni che la feature aggiunge al
    /// dialogo di export. Un elenco e non un provider solo perché un provider
    /// dichiara le proprie destinazioni, e due formati che non condividono
    /// niente oltre al bundle sono più chiari come due provider.
    pub exports: Option<Exports>,
    /// Le impostazioni che il componente dichiara nel proprio manifest.
    pub settings: Option<fn() -> Vec<SettingSpec>>,
    /// I servizi che il bundle fornisce ad altri bundle. È una dipendenza di
    /// montaggio, non un provider: il provider vero resta nel suo registro.
    pub provides: &'static [&'static str],
    /// I servizi senza i quali il bundle non si monta.
    pub requires: &'static [&'static str],
    /// I permessi che il bundle chiede oltre a quelli di ogni bundle del core
    /// (`PluginPermissions::core`), dai nomi di
    /// [`fub_abi::options::permission`]. Finiscono nel manifest come quelli di
    /// un plugin, quindi ognuno ha il suo interruttore nelle impostazioni e lo
    /// stesso `Guard` che li controlla: il core non ha una strada sua.
    pub permissions: &'static [&'static str],
    /// I lavori che i suoi comandi accodano, se ne accodano: chi monta li
    /// dà al runner come corpo del bundle (`Plugin::run_job`).
    pub jobs: Option<Jobs>,
    /// Il collegamento che soltanto chi monta sa fare.
    pub wiring: HostWiring,
}

/// Il collegamento che una feature **dichiara** e che soltanto l'host sa fare.
///
/// Non è un id travestito: due feature con lo stesso bisogno dichiarerebbero la
/// stessa variante, e l'host non saprebbe (né dovrebbe sapere) quale delle due
/// sta montando.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum HostWiring {
    /// Nessuno: bastano i provider dichiarati nella riga.
    None,
    /// L'indice full-text si apre nella cartella dati che l'host assegna al
    /// componente, e può non aprirsi. L'host registra anche l'handler che ne
    /// aggiorna i pesi quando cambiano le impostazioni.
    SearchIndex,
    /// Lo store delle versioni vive in chi monta, che lo pubblica soltanto
    /// quando tutti i provider della riga sono entrati. L'interruttore è
    /// dell'host: spento, la feature si dichiara e non registra niente.
    VersionStore,
    /// Il correttore legge i dizionari Hunspell installati sulla macchina,
    /// fuori dal vault. Concedere quella lettura è di chi monta, che registra
    /// l'indice del correttore costruito con quell'accesso.
    MachineDictionaries,
}

impl OfficialFeature {
    /// Una riga che non dichiara niente da registrare: nessun provider e nessun
    /// collegamento. Chi monta la rifiuta invece di montare un bundle vuoto.
    pub fn registers_nothing(&self) -> bool {
        self.view.is_none()
            && self.commands.is_none()
            && self.index.is_none()
            && self.syntax.is_none()
            && self.renderers.is_none()
            && self.exports.is_none()
            && self.jobs.is_none()
            && self.wiring == HostWiring::None
    }
}

/// L'elenco, **in ordine di montaggio** — e di questa build.
///
/// L'ordine conta e non è alfabetico. L'indice va registrato prima di `reindex`
/// (vedi `fub_host::mount`), e l'ordine delle view è quello in cui i pannelli
/// compaiono nella barra laterale: cambiarlo qui sposta la UI sotto gli occhi di
/// chi usa l'app, il che è una decisione di prodotto e non un riordino di un
/// elenco.
static OFFICIALS: &[OfficialFeature] = &[
    #[cfg(feature = "search")]
    OfficialFeature {
        id: SEARCH_ID,
        name: "Search",
        catalog: search::catalog,
        view: None,
        commands: None,
        index: None,
        syntax: None,
        renderers: None,
        exports: None,
        settings: Some(search::settings),
        provides: &[],
        requires: &[],
        permissions: &[],
        jobs: None,
        wiring: HostWiring::SearchIndex,
    },
    #[cfg(feature = "versioning")]
    OfficialFeature {
        id: VERSIONING_ID,
        name: "Versioning",
        catalog: versioning::catalog,
        // La cronologia (§1.2) e `version.restore` sono dichiarate qui come
        // quelle di chiunque altro. Ciò che resta dell'host è **quando** si
        // registrano — insieme all'handler e sotto l'interruttore del
        // versioning — e lo dice `wiring`.
        view: Some(|| Box::new(HistoryView::default())),
        // Senza store: i comandi che si eseguono li costruisce chi monta, che
        // lo store ce l'ha (`VersioningCommands::over`).
        commands: Some(|| Box::new(VersioningCommands::default())),
        index: None,
        syntax: None,
        renderers: None,
        exports: None,
        settings: Some(versioning::settings),
        provides: &[],
        requires: &[],
        permissions: &[],
        jobs: None,
        wiring: HostWiring::VersionStore,
    },
    #[cfg(feature = "backlinks")]
    OfficialFeature {
        id: BACKLINKS_ID,
        name: "Backlinks",
        catalog: backlinks::catalog,
        view: Some(|| Box::new(BacklinksView)),
        commands: Some(|| Box::new(MentionCommands)),
        index: None,
        syntax: None,
        renderers: None,
        exports: None,
        settings: None,
        provides: &[],
        requires: &[],
        permissions: &[],
        jobs: None,
        wiring: HostWiring::None,
    },
    #[cfg(feature = "outline")]
    OfficialFeature {
        id: OUTLINE_ID,
        name: "Structure",
        catalog: outline::catalog,
        view: Some(|| Box::new(OutlineView)),
        commands: Some(|| Box::new(OutlineCommands)),
        index: None,
        syntax: None,
        renderers: None,
        exports: None,
        settings: None,
        provides: &[],
        requires: &[],
        permissions: &[],
        jobs: None,
        wiring: HostWiring::None,
    },
    #[cfg(feature = "tags")]
    OfficialFeature {
        id: TAGS_ID,
        name: "Tags",
        catalog: tags::catalog,
        view: Some(|| Box::new(TagPanelView)),
        commands: Some(|| Box::new(TagCommands)),
        index: None,
        syntax: None,
        renderers: None,
        exports: None,
        settings: None,
        provides: &[],
        requires: &[],
        permissions: &[],
        jobs: None,
        wiring: HostWiring::None,
    },
    // I compiti usano la ricerca se c'è (`uses` nella mappa, non `requires`: la
    // ricerca non offre servizi), e la vista dice quando non può leggere.
    #[cfg(feature = "tasks")]
    OfficialFeature {
        id: TASKS_ID,
        name: "Tasks",
        catalog: tasks::catalog,
        view: Some(|| Box::new(TasksView)),
        commands: None,
        // I promemoria: un indice derivato dalle note, che si ricorda ciò che
        // ha visto in `reminders.json`, una cache che si può perdere (#521).
        index: Some(|| Box::new(tasks::reminders::ReminderIndex::new())),
        // Il recinto ```tasks```: dichiararlo è ciò che lo fa leggere reso, e
        // col componente spento resta codice.
        syntax: Some(tasks::syntax_rules),
        renderers: Some(tasks::renderers),
        exports: None,
        // Se l'elenco all'avvio ripete i promemoria già suonati a schermo.
        settings: Some(tasks::reminders::settings),
        provides: &[],
        requires: &[],
        // Le notifiche dei promemoria: un permesso che chi usa Fub può
        // spegnere dalle impostazioni, e allora i promemoria restano nella nota
        // e nell'elenco all'avvio.
        permissions: &[fub_abi::options::permission::NOTIFICATIONS],
        jobs: None,
        wiring: HostWiring::None,
    },
    #[cfg(feature = "properties")]
    OfficialFeature {
        id: PROPERTIES_ID,
        name: "Properties",
        catalog: properties::catalog,
        view: Some(|| Box::new(PropertiesView)),
        commands: Some(|| Box::new(PropertiesCommands)),
        index: None,
        syntax: None,
        renderers: None,
        exports: None,
        settings: None,
        // `note.property.set`/`remove`, che template e Base invocano.
        provides: &[PROPERTIES_ID],
        requires: &[],
        permissions: &[],
        jobs: None,
        wiring: HostWiring::None,
    },
    #[cfg(feature = "template")]
    OfficialFeature {
        id: TEMPLATE_ID,
        name: "Templates",
        catalog: template::catalog,
        view: Some(|| Box::new(TemplateView)),
        commands: Some(|| Box::new(TemplateCommands)),
        index: None,
        syntax: None,
        renderers: None,
        exports: None,
        // Le giornaliere e gli inserimenti leggono impostazioni che il loro
        // componente dichiara: senza questa riga `daily.folder` e compagne non
        // sarebbero di nessuno, il pannello non le mostrerebbe e ogni lettura
        // cadrebbe sul default.
        settings: Some(TemplateCommands::settings),
        provides: &[],
        // Fonde le proprietà del template con `note.property.set`.
        requires: &[PROPERTIES_ID],
        permissions: &[],
        jobs: None,
        wiring: HostWiring::None,
    },
    #[cfg(feature = "queries")]
    OfficialFeature {
        id: QUERIES_ID,
        name: "Queries",
        catalog: queries::catalog,
        view: Some(|| Box::new(QueriesView)),
        commands: Some(|| Box::new(QueriesCommands)),
        index: None,
        syntax: None,
        renderers: None,
        exports: None,
        settings: None,
        provides: &[],
        requires: &[],
        permissions: &[],
        jobs: None,
        wiring: HostWiring::None,
    },
    #[cfg(feature = "dashboard")]
    OfficialFeature {
        id: DASHBOARD_ID,
        name: "Dashboard",
        catalog: dashboard::catalog,
        view: Some(|| Box::new(DashboardView)),
        commands: None,
        index: None,
        syntax: None,
        renderers: None,
        exports: None,
        // L'ordine dei riquadri della Scrivania e la sua Base.
        settings: Some(dashboard::settings),
        provides: &[],
        requires: &[],
        permissions: &[],
        jobs: None,
        wiring: HostWiring::None,
    },
    #[cfg(feature = "backup")]
    OfficialFeature {
        id: BACKUP_ID,
        name: "Backup",
        catalog: backup::catalog,
        view: Some(|| Box::new(BackupView)),
        commands: Some(|| Box::new(BackupCommands)),
        index: None,
        syntax: None,
        renderers: None,
        exports: None,
        settings: Some(backup::settings),
        provides: &[],
        requires: &[],
        permissions: &[],
        jobs: None,
        wiring: HostWiring::None,
    },
    #[cfg(feature = "trash")]
    OfficialFeature {
        id: TRASH_ID,
        name: "Trash",
        catalog: trash::catalog,
        view: Some(|| Box::new(TrashView::default())),
        commands: None,
        index: None,
        syntax: None,
        renderers: None,
        exports: None,
        settings: None,
        provides: &[],
        // Il pannello invoca `trash.restore`/`trash.empty`, che appartengono al
        // bundle dei comandi: senza quel servizio il cestino non si monta.
        requires: &[COMMANDS_ID],
        permissions: &[],
        jobs: None,
        wiring: HostWiring::None,
    },
    #[cfg(feature = "graph")]
    OfficialFeature {
        id: GRAPH_ID,
        name: "Graph",
        catalog: graph::catalog,
        view: Some(|| Box::new(GraphView)),
        // Il comando che la apre è suo: vedi `graph::GRAPH_OPEN`.
        commands: Some(|| Box::new(GraphCommands)),
        index: None,
        syntax: None,
        renderers: None,
        exports: None,
        settings: None,
        provides: &[],
        requires: &[],
        permissions: &[],
        jobs: None,
        wiring: HostWiring::None,
    },
    #[cfg(feature = "formatting")]
    OfficialFeature {
        id: FORMATTING_ID,
        name: "Formatting bar",
        catalog: formatting::catalog,
        view: None,
        // Ogni pulsante è un comando: la barra è ciò che dichiara.
        commands: Some(|| Box::new(FormattingCommands)),
        index: None,
        syntax: None,
        renderers: None,
        exports: None,
        settings: None,
        provides: &[],
        requires: &[],
        permissions: &[],
        jobs: None,
        wiring: HostWiring::None,
    },
    #[cfg(feature = "proof")]
    OfficialFeature {
        id: PROOF_ID,
        name: "Proofing",
        catalog: proof::catalog,
        view: None,
        // Aggiungere e togliere parole dal dizionario personale.
        commands: Some(|| Box::new(ProofCommands)),
        // L'indice lo costruisce chi monta: vedi `wiring`.
        index: None,
        syntax: None,
        renderers: None,
        exports: None,
        settings: Some(proof::settings),
        provides: &[],
        requires: &[],
        permissions: &[],
        jobs: None,
        wiring: HostWiring::MachineDictionaries,
    },
    #[cfg(feature = "stats")]
    OfficialFeature {
        id: STATS_ID,
        name: "Statistics",
        catalog: stats::catalog,
        view: Some(|| Box::new(StatsView)),
        commands: None,
        index: None,
        syntax: None,
        renderers: None,
        exports: None,
        settings: None,
        provides: &[],
        requires: &[],
        permissions: &[],
        jobs: None,
        wiring: HostWiring::None,
    },
    #[cfg(feature = "base")]
    OfficialFeature {
        id: BASE_ID,
        name: "Base",
        catalog: base::catalog,
        view: None,
        // Scrivere una chiave, aggiungere o togliere una vista: la toppa del
        // testo sta in `fub-format-base`, il comando qui.
        commands: Some(|| Box::new(BaseCommands)),
        index: Some(|| Box::new(BaseIndex::new())),
        syntax: Some(|| vec![Box::new(fub_format_base::BaseRule)]),
        renderers: Some(|| vec![Box::new(fub_format_base::BaseRenderer)]),
        exports: None,
        settings: None,
        provides: &[],
        // Una cella modificata diventa `note.property.set`/`remove`.
        requires: &[PROPERTIES_ID],
        permissions: &[],
        jobs: None,
        wiring: HostWiring::None,
    },
    #[cfg(feature = "commands")]
    OfficialFeature {
        id: COMMANDS_ID,
        name: "Commands",
        catalog: commands::catalog,
        view: None,
        commands: Some(|| Box::new(CoreCommands)),
        index: None,
        syntax: None,
        renderers: None,
        exports: None,
        settings: None,
        // Il servizio che il cestino richiede. L'atomicità del registro
        // garantisce che non sopravviva a una registrazione fallita.
        provides: &[COMMANDS_ID],
        requires: &[],
        permissions: &[],
        jobs: None,
        wiring: HostWiring::None,
    },
    #[cfg(feature = "blocks")]
    OfficialFeature {
        id: BLOCKS_ID,
        name: "Blocks",
        catalog: blocks::catalog,
        view: None,
        commands: None,
        index: None,
        syntax: Some(|| {
            vec![
                Box::new(DiagramRule),
                Box::new(MathRule),
                Box::new(HighlightRule),
                Box::new(CommentRule),
            ]
        }),
        renderers: Some(|| vec![Box::new(DiagramRenderer), Box::new(MathRenderer)]),
        exports: None,
        settings: None,
        provides: &[],
        requires: &[],
        permissions: &[],
        jobs: None,
        wiring: HostWiring::None,
    },
    // Ultima, e non per caso: non registra pannelli, e il suo solo comando,
    // «Nuovo disegno», si aggiunge in coda a quelli che c'erano, quindi la sua
    // posizione non sposta niente sotto gli occhi di chi usa l'app.
    #[cfg(feature = "draw")]
    OfficialFeature {
        id: DRAW_ID,
        name: "Drawings",
        // Il PDF delle note viaggia coi disegni (ne usa i caratteri, stessa
        // feature): stringhe, comandi (una nota, più note) e lavoro li compone
        // qui l'inventario.
        catalog: || {
            pdf_comando::con_le_stringhe(pdf_libro::con_le_stringhe(pdf_lavoro::con_le_stringhe(
                draw::catalog(),
            )))
        },
        view: None,
        commands: Some(|| Box::new(ConIlComando::new(ConIlLibro(ConIlPdf(draw::DrawCommands))))),
        index: Some(|| Box::new(draw::DrawIndex)),
        syntax: None,
        renderers: None,
        exports: Some(draw::exports),
        settings: Some(draw::settings),
        provides: &[],
        requires: &[],
        permissions: &[],
        jobs: Some(pdf_lavoro::run_job),
        wiring: HostWiring::None,
    },
    // In coda anche lei, per la stessa ragione: non registra pannelli, e il
    // suo solo comando si aggiunge dopo quelli che c'erano. La Penna che la
    // sua riga richiede sta solo nella mappa (`SOLO_DELLA_MAPPA`).
    #[cfg(feature = "lavagna")]
    OfficialFeature {
        id: LAVAGNA_ID,
        name: "Whiteboard",
        catalog: lavagna::catalog,
        view: None,
        commands: Some(|| Box::new(LavagnaCommands)),
        index: None,
        syntax: None,
        renderers: None,
        exports: None,
        settings: Some(lavagna::settings),
        provides: &[],
        requires: &[],
        permissions: &[],
        jobs: None,
        wiring: HostWiring::None,
    },
];

/// Le feature ufficiali, in ordine di montaggio.
///
/// Chi la chiama: `fub_host::mount`, che ne fa i bundle, e i presidi che prima
/// ricopiavano gli id a mano. Il secondo gruppo è la ragione per cui questa
/// funzione restituisce una fetta e non un `Vec`: un test che itera non deve
/// costruire niente per contare.
pub fn every_official_feature() -> &'static [OfficialFeature] {
    OFFICIALS
}

/// Le sole righe che registrano una view — **derivate** dall'inventario, mai un
/// secondo elenco.
///
/// È il nome che la
/// [decisione 0055](../../../docs/decisions/0196-test-e-artefatti-generati.md)
/// aveva promesso, e la forma in cui lo mantiene è la parte che conta: se questa
/// funzione filtrasse una tabella propria, aggiungere una view vorrebbe dire
/// ricordarsi di due posti, che è il difetto da cui siamo partiti scritto con
/// nomi migliori.
pub fn every_official_view() -> impl Iterator<Item = &'static OfficialFeature> {
    OFFICIALS.iter().filter(|f| f.view.is_some())
}
