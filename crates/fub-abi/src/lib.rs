//! # fub-abi — il contratto di Fub
//!
//! Questo crate è l'unica fonte di verità del contratto tra il core agnostico
//! e i provider (nativi o, in futuro, plugin WASM di terzi):
//!
//! - il **modello di documento comune** ([`model`]), agnostico rispetto al formato,
//!   e la sua forma **al confine** ([`arena`]: alberi appiattiti, span a
//!   larghezza fissa) — la conversione che il proxy WASM di M5 erediterà;
//! - il trait centrale [`format::FormatProvider`], e i due innesti con cui **ciò
//!   che il core non conosce** entra lo stesso ([`custom`]): chi aggiunge la
//!   sintassi e chi disegna il blocco che ne esce;
//! - la mappa con namespace ([`options`]) con cui si dichiara *cosa è acceso, e
//!   con quale parametro* — la forma che sostituisce i booleani là dove la
//!   domanda ha una coda aperta;
//! - gli altri **trait di estensione** ([`traits`]): comandi, view (UI dichiarativa),
//!   index (ricerca/backlink), event handler, ciclo di vita del plugin;
//! - il **linguaggio delle interrogazioni** ([`query`]): quali documenti, detto
//!   con un albero di predicati invece che con una stringa nella sintassi di una
//!   dipendenza — e chi valuta cosa, dichiarato invece che scoperto per
//!   tentativi;
//! - i **comandi** ([`command`]): un'azione descritta a una macchina — argomenti
//!   dichiarati, raggio dichiarato, e la simulazione come modo di invocarla;
//! - i trait di **import ed export** ([`transfer`]): come i dati entrano nel
//!   vault e come ne escono, a byte e non a path;
//! - la **modifica chirurgica** di un documento ([`edit`]): l'edit come coppia
//!   (span, testo) sopra la revisione su cui è stato calcolato;
//! - il protocollo di **UI dichiarativa** ([`ui`]) e gli **eventi** ([`event`]):
//!   cosa è successo, **chi lo ha chiesto** e di quale **lotto** fa parte;
//! - il **contesto di sessione** ([`session`]): quale pannello ha il focus, che
//!   documento guarda, cosa c'è selezionato dentro;
//! - il **locale** ([`locale`]): in che lingua legge chi guarda, in che fuso
//!   vive, con che calendario — il fatto dell'host senza il quale un orologio
//!   sa dire *quando*, e non sa dirlo a nessuno;
//! - le **impostazioni** ([`settings`]): cosa un componente dichiara di poter
//!   configurare, su quale livello quel valore ha il diritto di stare, e quali
//!   chiavi un programma può scrivere;
//! - le **regole** ([`rules`]): la parte di una risposta che non dipende da chi
//!   la dà — come si confrontano due proprietà, quando un path relativo diventa
//!   un `DocId`, cosa conta come link rotto. Stanno qui e non nel kernel perché
//!   chi serve una `IndexQuery` può non avere il kernel fra le mani.
//!
//! **Invariante:** nessuna dipendenza da markdown, tauri, wasmtime o tokio.
//! Definendo ogni trait una volta sola qui, l'impl nativa (diretta) e l'impl
//! WASM-proxy (M5) condividono la stessa firma e il kernel non distingue i due.

pub mod arena;
pub mod command;
pub mod custom;
pub mod drawing;
pub mod edit;
pub mod error;
pub mod event;
pub mod format;
pub mod gate;
pub mod grid;
pub mod grid_bytes;
pub mod html;
pub mod ipc;
pub mod locale;
pub mod model;
pub mod net;
pub mod options;
pub mod organization;
pub mod query;
pub mod render;
pub mod rules;
pub mod schema;
pub mod session;
pub mod settings;
pub mod text;
pub mod theme;
pub mod traits;
pub mod transfer;
pub mod ui;

// **Ogni tipo pubblico del contratto si vede da qui.** Non è un elenco dei
// "tipi più usati" — quella formula lasciava decidere a chi scriveva, e chi
// scriveva decideva per omissione: un tipo nuovo nasceva raggiungibile solo per
// il path lungo, che passa dal modulo di implementazione in cui è dichiarato.
// L'elenco è presidiato da `tests/superficie_della_radice.rs`, che lo confronta
// coi tipi `pub` letti dai sorgenti: chi ne aggiunge uno e non lo mette qui
// trova rosso, e chi lo toglie pure. Gli unici moduli che restano qualificati
// sono quelli dichiarati là dentro, con la ragione per cui lo sono.
pub use command::{
    document_named, resolve_document_name, AppliedPlan, AppliedStep, Args, Choice, CommandEffect,
    CommandOutcome, CommandPlan, CommandReach, CommandScope, CommandSpec, CommandSurface,
    DocumentNameKeys, DocumentNamed, Failure, InvokeMode, ParamKind, ParamShape, ParamSpec,
    Partial, PlannedEdit, Reversal, Undo, UndoStep, Undone, WritePlan, WriteStep,
};
pub use custom::{
    CustomBlock, CustomRenderer, CustomRendererSpec, CustomRendering, SyntaxForm, SyntaxMatch,
    SyntaxProduct, SyntaxRule, SyntaxRuleSpec, SyntaxTrigger,
};
pub use drawing::{
    DrawingAnchor, DrawingChange, DrawingCommandInfo, DrawingCommandRequest, DrawingDisabledReason,
    DrawingEdit, DrawingFrame, DrawingGesture, DrawingInput, DrawingKeyMods, DrawingLoss,
    DrawingLossKind, DrawingOpen, DrawingOutcome, DrawingOverlay, DrawingOverlayRole, DrawingPhase,
    DrawingPoint, DrawingPointer, DrawingPointerKind, DrawingPreview, DrawingRefusal, DrawingSnap,
    DrawingStyle, DrawingSync, DrawingSynced, DrawingTool, DrawingToolState,
    DRAWING_CLAIMABLE_KEYS, DRAWING_COMMANDS, DRAWING_COMMAND_FAMILY_PREPARE,
    DRAWING_COMMAND_FILL_COLOR, DRAWING_COMMAND_STROKE_COLOR, DRAWING_COMMAND_TOOL_OPTION,
    DRAWING_COMMAND_TOOL_STATE, DRAWING_COMMAND_WIDTH, DRAWING_FAMILIES, MAX_DRAWING_ANCHORS,
    MAX_DRAWING_COLOR_BYTES, MAX_DRAWING_INPUTS, MAX_DRAWING_KEY_BYTES, MAX_DRAWING_LOSSES,
    MAX_DRAWING_OPS, MAX_DRAWING_OPS_BYTES, MAX_DRAWING_OPTION_KEY_BYTES, MAX_DRAWING_OVERLAYS,
    MAX_DRAWING_OVERLAY_PATH_BYTES, MAX_DRAWING_OVERLAY_TEXT_BYTES, MAX_DRAWING_TEXT_BYTES,
    MAX_DRAWING_TOOL_ID_BYTES, MAX_GESTURE_EVENTS,
};
pub use edit::{
    AppliedEdit, EditReport, EditRequest, Fnv1a, Revision, RevisionHasher, TextEdit, WriteBase,
};
pub use error::{FormatError, PluginError};
pub use event::{
    Actor, BatchId, DocChange, DocChanges, Event, EventKind, EventMask, Notice, Origin, Severity,
    Subject,
};
pub use format::{
    DocumentFormat, DocumentSource, FormatCapabilities, FormatDescriptor, FormatProvider,
    LinkInsert, LinkRewrite, ParseContext, RenderOptions, RenderTarget, SourceKind,
};
pub use gate::Gate;
pub use grid::{
    GridApplyRequest, GridBorder, GridBorderStyle, GridBorders, GridCellKey, GridCellPatch,
    GridCellStyle, GridColumn, GridCommit, GridHorizontalAlign, GridInvalidation, GridRow,
    GridScript, GridSheet, GridSourceEdit, GridSurfaceSpec, GridUnderline, GridVerticalAlign,
    GridWindowRequest, GRID_FAMILY, GRID_STACKED_ROTATION, MAX_GRID_FONT_BYTES,
    MAX_GRID_INVALIDATED_CELLS, MAX_GRID_KNOWN_MEDIA, MAX_GRID_MEDIA_KEY_BYTES, MAX_GRID_PATCHES,
    MAX_GRID_PATCH_INPUT_BYTES, MAX_GRID_RESPONSE_BYTES, MAX_GRID_SESSION_CELLS,
    MAX_GRID_SESSION_COLUMNS, MAX_GRID_SESSION_ROWS, MAX_GRID_SESSION_SHEETS,
    MAX_GRID_SESSION_WINDOWS, MAX_GRID_SHAPE_TEXT_CHARS, MAX_GRID_WINDOW_CELLS,
    MAX_GRID_WINDOW_COLUMNS, MAX_GRID_WINDOW_ROWS,
};
pub use grid_bytes::{
    grid_bytes_revision, grid_journal_match, validate_grid_catalog, GridBytesCell,
    GridBytesProvider, GridBytesSession, GridBytesWindow, GridCommand, GridCommandOutcome,
    GridCommandRequest, GridCommandState, GridComment, GridCommentReply, GridDataBar, GridDialog,
    GridIcon, GridJournal, GridJournalEntry, GridJournalMatch, GridLink, GridMerge, GridNotice,
    GridSelection, GridSheetView, GridValue, GRID_BYTES_PROTOCOL_VERSION,
    GRID_COMMAND_JOURNAL_VERSION, GRID_JOURNAL_VERSION, MAX_GRID_BYTES_SOURCE,
    MAX_GRID_CATALOG_COMMANDS, MAX_GRID_COMMAND_JOURNAL_BYTES, MAX_GRID_COMMAND_PARAMS_BYTES,
    MAX_GRID_COMMAND_REASON_BYTES, MAX_GRID_COMMAND_RESULT_BYTES, MAX_GRID_ID_BYTES,
    MAX_GRID_JOURNAL_COMMANDS, MAX_GRID_JOURNAL_ENTRIES, MAX_GRID_JOURNAL_INPUT_BYTES,
    MAX_GRID_NOTICES, MAX_GRID_SELECTION_BYTES,
};
pub use grid_bytes::{
    GridBook, GridCalculation, GridTable, GridViewMode, GRID_THEME_COLORS, MAX_GRID_BOOK_NAMES,
    MAX_GRID_NAME_BYTES, MAX_GRID_WINDOW_TABLES,
};
pub use grid_bytes::{
    GridMedia, GridObject, GridObjectKind, GridObjectMissing, GridShape, GridShapeAlign,
    GridShapeAnchor, GridShapeKind, GRID_MEDIA_TYPES, MAX_GRID_MEDIA_BYTES,
    MAX_GRID_OBJECT_SVG_BYTES, MAX_GRID_SHAPE_TEXT_BYTES, MAX_GRID_WINDOW_OBJECTS,
};
pub use locale::{HourCycle, Locale, Weekday};
pub use model::Payload;
pub use model::{
    Anchor, Block, ColumnAlign, DateFormats, DateOrder, DocId, DocumentModel, Frontmatter, Heading,
    HeadingSlugs, Inline, Link, LinkTarget, ListItem, OptionMatch, ParsedWikilink, PropertyColor,
    PropertyDate, PropertyOption, PropertyScalar, PropertyTime, PropertyType, PropertyTypes,
    PropertyValue, RelationTarget, Span, StatusGroup, TableCell, TableRow, Tag, TaskMarker,
};
pub use net::{HttpHeader, HttpMethod, HttpRequest, HttpResponse, LimitedFetchError};
pub use options::{OptionMap, OptionStatus};
pub use organization::Organization;
pub use query::{
    DueBound, Matches, PropertyLinkPredicate, QueryClause, QueryEvaluator, QueryExpr, QueryLiteral,
    QueryPredicate, TaskStatus, TextField, TextMode, TextQuery, TextScope, TextTolerance,
};
pub use render::{EmbedContent, RenderedDocument, RenderedPart};
pub use schema::SchemaVersion;
pub use session::{
    AnchoredSelection, AnchoredSelections, ContextKind, ContextMask, FloatingSelection,
    FloatingSelections, PaneId, PaneMode, SelectionSet, ViewContext,
};
pub use settings::{
    SettingEntry, SettingKind, SettingScope, SettingSource, SettingSpec, SettingValue,
};
pub use text::{Arg, ArgValue, Localize, Message, StringCatalog, Strings, Text};
pub use theme::{
    ThemeEngine, ThemeFont, ThemeFontStyle, ThemeLight, ThemeManifest, ThemeMotion, ThemeSetting,
    MAX_THEME_FONTS, MAX_THEME_FONT_BYTES, MAX_THEME_FONT_FAMILY, MAX_THEME_FONT_TOTAL_BYTES,
    MAX_THEME_ICONS, MAX_THEME_ICONS_BYTES, MAX_THEME_ICON_BYTES, MAX_THEME_ICON_PATHS,
    MAX_THEME_SETTINGS, THEME_ENGINE, THEME_ENGINE_2,
};
pub use traits::{
    BacklinkRef, CivilTime, CommandProvider, ComponentKind, DataRead, DataWrite, Delivery,
    DocPosition, DocumentMatch, DraftInfo, EntryKind, EventHandler, Excerpts, FolderScope,
    HealthCheck, HealthIssue, HostApi, HostCommands, HostEnv, HostEvents, HostNetwork, HostQuery,
    HostServices, IndexLoss, IndexProvider, IndexQuery, IndexResult, IndexingState, JobId,
    JobProgress, JobSpec, JobStatus, LinkDirection, NeighborRef, Page, Paged, Plugin,
    PluginManifest, PluginPermissions, PredicateKind, PropertyCount, PropertyEntry, PropertyFilter,
    PropertySelect, PropertySort, PropertyTest, QueryKind, QueryRoute, ReadApi, RenameReport,
    ResolvedRef, ServiceProvider, SettingsRead, SettingsWrite, TagCount, TimerSchedule, TimerSpec,
    TransferRead, TrashEntry, VaultEntry, VaultFolder, VaultRead, VaultStatus, VaultStructure,
    VaultWrite, ViewInstance, ViewInterests, ViewProvider, ViewSpec, ViewStateRead, ViewStateWrite,
    ViewSurface, WallClock, MAX_RANDOM_BYTES,
};
pub use transfer::{
    ArtifactContent, ArtifactHandle, ArtifactSink, ConflictPolicy, ExportArtifact, ExportProvider,
    ExportReport, ExportRequest, ExportSelection, ExportTarget, ImportMode, ImportOutcome,
    ImportProvider, ImportReport, ImportRequest, ImportSource, ImportedDocument, MemorySink,
    NoteLevel, SourceContent, SourceHandle, StreamedSource, TransferNote,
};
pub use ui::{
    ActionId, ActionRef, Align, Axis, FieldValue, Intent, KeyValueEntry, TableColumn, UiAction,
    UiDrag, UiKind, UiNode, UiOption, UiValue, ViewUpdate,
};
