import { describe, expect, it } from "vitest";
import { DRAWING_COMMAND_FAMILY_PREPARE, DRAWING_COMMAND_TOOL_OPTION, DRAWING_COMMAND_TOOL_STATE, DRAWING_FAMILIES, GRID_THEME_COLORS, MAIN_PANE } from "./contract";
import { themeIconsFileHolds } from "../rules/mirrored";
import type {
  BacklinkRef,
  BundleInfo,
  ComponentAction,
  ComponentEffect,
  ComponentGroup,
  ComponentMissing,
  ComponentOrphans,
  ComponentOutcome,
  ComponentProfile,
  ComponentRefusal,
  ComponentRow,
  ComponentState,
  ComponentWhy,
  ComponentWrite,
  ComponentsApplied,
  ComponentsMap,
  DiskCause,
  ThemeBlock,
  ThemeSide,
  ThemeFolderCheck,
  ThemeFolderInstall,
  ThemeFolderLight,
  ThemeFolderLink,
  ThemeLink,
  ThemeFolderRefusal,
  ThemeFont,
  ThemeInfo,
  ThemePayload,
  InstalledPluginInfo,
  CommandEffect,
  CommandOutcome,
  CommandScope,
  CommandSpec,
  DocPosition,
  DocumentMatch,
  DocumentSource,
  DrawingChange,
  DrawingCommandInfo,
  DrawingCommandRequest,
  DrawingDisabledReason,
  DrawingEdit,
  DrawingFrame,
  DrawingGesture,
  DrawingInput,
  DrawingKeyMods,
  DrawingLoss,
  DrawingLossKind,
  DrawingOpen,
  DrawingOutcome,
  DrawingOverlay,
  DrawingOverlayRole,
  DrawingPhase,
  DrawingPointer,
  DrawingPointerKind,
  DrawingPreview,
  DrawingRefusal,
  DrawingSnap,
  DrawingStyle,
  DrawingSync,
  DrawingSynced,
  DrawingTool,
  DrawingToolState,
  EmbedContent,
  Failure,
  EventMask,
  ExportReport,
  GridApplyRequest,
  GridBorder,
  GridBorders,
  GridBytesCell,
  GridBytesSession,
  GridBytesWindow,
  GridCellKey,
  GridCellPatch,
  GridCellStyle,
  GridColumn,
  GridCommandOutcome,
  GridCommandRequest,
  GridCommandState,
  GridComment,
  GridCommentReply,
  GridCommit,
  GridDataBar,
  GridIcon,
  GridLink,
  GridBook,
  GridMedia,
  GridMerge,
  GridNotice,
  GridObject,
  GridRow,
  GridSelection,
  GridSheet,
  GridShape,
  GridSheetView,
  GridTable,
  GridSourceEdit,
  GridSurfaceSpec,
  GridValue,
  GridWindowRequest,
  IndexQuery,
  IndexResult,
  LinkTarget,
  UndoStep,
  NeighborRef,
  OpenVaults,
  Partial,
  RenderedDocument,
  ResolvedRef,
  Actor,
  KernelEvent,
  KernelNotice,
  HourCycle,
  Locale,
  QueryExpr,
  PaneMode,
  AnchoredSelection,
  AnchoredSelections,
  FloatingSelection,
  FloatingSelections,
  Span,
  SettingEntry,
  SettingKind,
  Severity,
  Subject,
  TagCount,
  VaultStatus,
  JobProgress,
  JobStatus,
  FieldValue,
  TrashEntry,
  UiAction,
  UiDrag,
  UiNode,
  ViewInstance,
  PluginInfo,
  KnownVault,
  EntryKind,
  VaultEntry,
  VaultInfo,
  UnreadDoc,
  VersionRef,
  ViewContext,
  ViewSpec,
  ViewUpdate,
  Weekday,
  Organization,
  PluginError,
  PluginErrorKind,
  LiveAddress,
  LiveCaps,
  LiveClock,
  LiveDevice,
  LiveEndReason,
  LiveEvent,
  LiveLeaveReason,
  LiveNackReason,
  LivePairing,
  LivePendingCommit,
  LiveReleaseReason,
  LiveSessionInfo,
  LiveShellMessage,
  LiveStart,
  LiveStarted,
  LiveStats,
  LiveStatus,
  LiveStopReport,
  LiveView,
  LiveWriterStatus,
  ResourceWriteReceipt,
} from "./contract";
import type {
  ConfigFileKind, ConfigReport, ConfigStatus, DemoClosed, DemoOpened, DiagnosticSummary,
  ExportConsent, ExternalEditor, OpenedWith, OpenHow, RecoverAction, RecoverOutcome, SupportPreview,
} from "./ipc";
// Le fixture sono generate dai tipi Rust (serde) — vedi
// `crates/fub-features/tests/ts_mirror.rs` (tipi del contratto) e
// `crates/fub-app/tests/ts_mirror_app.rs` (tipi dell'app).
import type { EventKind } from "./enums.generated";
import { asPluginError, errorText, isErrorKind } from "./errors";
import samples from "../__fixtures__/mirror-samples.json";
import appSamples from "../__fixtures__/mirror-samples-app.json";
import { COMPONENT_SCENARIO } from "./fake";

// L'altra metà del presidio dei mirror (la prima è `crates/fub-abi`… ehm,
// `crates/fub-features/tests/ts_mirror.rs`): la fixture è generata dai tipi
// Rust con serde; qui si verifica che il **mirror TS gestisca ogni
// discriminante** che Rust produce. Il meccanismo è doppio:
//
// - a compile-time, `assertNever` nel `default` obbliga lo `switch` a coprire
//   ogni caso del tipo TS: aggiungere una variante al mirror senza gestirla non
//   compila;
// - a runtime, un caso presente nella fixture (cioè in Rust) ma non nello
//   `switch` finisce nel `default` e fa lanciare `assertNever` → test rosso.
//
// Così un caso aggiunto in Rust e non rispecchiato in TS non può passare in
// silenzio, che è esattamente il buco che questo confine aveva.
//
// # E un terzo anello, senza fixture di mezzo (decisione 0053)
//
// `KernelEvent` resta rispecchiato a mano: un enum con payload non si deriva
// senza riscrivere serde. Il suo DISCRIMINANTE no — `EventKind` è emesso
// dall'omonimo enum Rust in `enums.generated.ts`. Qui si verifica che i due
// insiemi siano **lo stesso**, nelle due direzioni: un `Event` nuovo in Rust fa
// crescere `EventKind` **da solo** (l'elenco degli enum è una regola, non una
// lista), e da quel momento la riga qui sotto non compila finché `KernelEvent`
// non porta il caso. È l'esaustività del §16.7 senza nessun elenco scritto a
// mano, e il presidio è `npx tsc --noEmit`, che gira in CI.
type EqualTypes<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
export const _event_kinds_match: EqualTypes<KernelEvent["type"], EventKind> = true;

const fixture = samples as unknown as Record<string, unknown[]>;
const appFixture = appSamples as unknown as Record<string, unknown[]>;

function assertNever(x: never): never {
  throw new Error(`discriminante non gestito nel mirror TS: ${JSON.stringify(x)}`);
}

function touchUiNode(n: UiNode): void {
  switch (n.node) {
    case "stack":
      n.children.forEach(touchUiNode);
      return;
    case "list":
      n.items.forEach(touchUiNode);
      return;
    case "section":
    case "tab":
      n.children.forEach(touchUiNode);
      return;
    case "tree_item":
      n.children.forEach(touchUiNode);
      return;
    case "table":
      n.rows.forEach(touchUiNode);
      return;
    case "row":
      n.cells.forEach(touchUiNode);
      return;
    case "tree":
      n.roots.forEach(touchUiNode);
      return;
    case "tabs":
      n.tabs.forEach(touchUiNode);
      return;
    case "form":
      n.children.forEach(touchUiNode);
      return;
    case "custom":
      n.fallback.forEach(touchUiNode);
      return;
    case "text":
    case "heading":
    case "list_item":
    case "button":
    case "html":
    case "web_view":
    case "badge":
    case "icon":
    case "progress":
    case "separator":
    case "empty_state":
    case "key_value":
    case "text_input":
    case "text_area":
    case "number":
    case "checkbox":
    case "select":
    case "radio":
    case "slider":
    case "date_picker":
    case "pending":
    case "failed":
      return;
    default:
      assertNever(n);
  }
}

/// Ogni specie di valore di campo dev'essere costruibile da questa parte: è la
/// metà del §2.7 che la shell **scrive**, e un tipo nuovo in Rust che qui non
/// arrivasse sarebbe un campo che il provider riceve vuoto.
function touchUiValue(v: FieldValue["value"]): void {
  switch (v.type) {
    case "text":
    case "number":
    case "bool":
    case "choices":
      return;
    default:
      assertNever(v);
  }
}

function touchViewUpdate(u: ViewUpdate): void {
  switch (u.kind) {
    case "replace":
      touchUiNode(u.root);
      return;
    case "none":
    case "navigate":
    case "reveal":
    case "run_search":
    case "custom":
      return;
    case "patch":
      touchUiNode(u.node);
      return;
    default:
      assertNever(u);
  }
}

function touchCommandEffect(e: CommandEffect): void {
  switch (e.kind) {
    case "done":
    case "navigate":
    case "reveal":
    case "run_search":
    case "plan":
    case "custom":
    case "open_view":
      return;
    default:
      assertNever(e);
  }
}

/// Ogni specie di parametro dev'essere disegnabile: un `param_kind` nuovo in
/// Rust deve arrivare qui come rosso, non come un campo che la palette non
/// mostra.
function touchParamKind(k: CommandSpec["params"][number]["kind"]): void {
  switch (k.kind) {
    case "text":
    case "number":
    case "bool":
    case "document":
    case "documents":
      return;
    case "choice":
      k.value.forEach((c) => c.title);
      return;
    // Più numeri (§23.4): la forma con cui si chiede un'operazione su
    // *queste* posizioni. Come i documenti, un elenco — e come i documenti lo
    // disegna la shell.
    case "numbers":
      return;
    default:
      assertNever(k);
  }
}

// Le dodici specie di fallimento che il contratto sa distinguere (§12.2).
//
// L'esaustivita' e' il punto: un `kind` nuovo in Rust che qui non avesse un
// ramo sarebbe una distinzione che il backend fa e la shell no — cioe'
// esattamente il difetto che la decisione 0041 e' venuta a togliere, riaperto
// dall'altro capo.
function touchPluginErrorKind(k: PluginErrorKind): void {
  switch (k) {
    case "unknown_command":
    case "unknown_view":
    case "unknown_job":
    case "bad_args":
    case "permission_denied":
    case "internal":
    case "conflict":
    case "unserved":
    case "cancelled":
    case "not_found":
    case "already_exists":
    case "io":
      return;
    default:
      assertNever(k);
  }
}

function touchReach(r: CommandScope["reach"]): void {
  switch (r) {
    case "session":
    case "document":
    case "documents":
    case "vault":
    case "settings":
      return;
    default:
      assertNever(r);
  }
}

function touchEvent(e: KernelEvent): void {
  switch (e.type) {
    case "vault_opened":
    case "document_changed":
    case "document_removed":
    case "document_renamed":
    case "index_updated":
    case "job_done":
    case "overflow":
    case "custom":
    case "batch_ended":
    case "view_invalidated":
    case "vault_closed":
    case "job_started":
      return;
    // Il ciclo di un lavoro lungo (§10.3): la riga compare, dice dove è
    // arrivata, sparisce. Il progresso è l'unico dei tre con un payload da
    // toccare — l'evento porta il record, non tre campi sciolti.
    case "job_progress":
      e.progress.done;
      return;
    // Un'impostazione è cambiata (§11.1): la chiave dice *cosa riguardarsi*, e
    // il valore nuovo non c'è apposta — chi reagisce lo rilegge.
    case "setting_changed":
      e.key;
      return;
    // I tre dell'anagrafe (§14.1). Si toccano la **specie**, che è la sola
    // ragione per cui non sono i tre eventi dei documenti: chi ascolta
    // `document_changed` è codice scritto per un documento, e un PNG
    // consegnato lì sarebbe una bugia retroattiva.
    case "entry_changed":
    case "entry_removed":
      touchEntryKind(e.kind);
      return;
    case "entry_renamed":
      touchEntryKind(e.kind);
      e.from;
      e.to;
      return;
    // Ciò che è andato storto (§20.2). Si toccano tutti e tre i campi: la
    // severità perché è ciò che sceglie il tono, il soggetto perché è
    // `null` per i guasti del vault intero, e l'errore perché è la ragione
    // per cui questa variante ha aspettato il §12.2.
    case "trouble":
      touchSeverity(e.severity);
      e.subject;
      e.error.kind;
      // La porta da cui è entrato il guasto (§17.3): `null` quando non passa
      // da una porta di provider — un flush fallito, il watcher che smette.
      e.gate;
      return;
    // Una sveglia dichiarata nel manifest è scaduta (§22.1): non nomina nessun
    // documento, e chi si riconosce lo fa da `owner`.
    case "timer_fired":
      e.owner;
      e.timer;
      return;
    default:
      assertNever(e);
  }
}

function touchSeverity(s: Severity): void {
  switch (s) {
    case "warning":
    case "failure":
      return;
    default:
      assertNever(s);
  }
}

function touchActor(a: Actor): void {
  switch (a.kind) {
    case "user":
    case "watcher":
    case "kernel":
    case "plugin":
      return;
    default:
      assertNever(a);
  }
}

/// Ogni domanda che il kernel sa fare ha un ramo di qua: la shell le
/// **costruisce**, e una variante aggiunta in Rust che qui non esistesse
/// resterebbe una domanda che la shell non può porre — cioè il §5.4 riaperto.
function touchIndexQuery(q: IndexQuery): void {
  switch (q.kind) {
    case "documents":
      touchQueryExpr(q.matching);
      return;
    case "backlinks":
    case "outline":
      return;
    case "tags":
      touchQueryExpr(q.matching);
      return;
    case "neighbors":
      touchQueryExpr(q.seeds);
      return;
    case "property_values":
      touchQueryExpr(q.matching);
      return;
    case "vault_health":
    case "custom":
    case "vault_status":
    case "jobs":
    case "settings":
    case "organization":
      return;
    // Ogni **specie di bersaglio** dev'essere risolvibile: una variante nuova
    // di `LinkTarget` in Rust deve arrivare qui come rosso, non come un
    // riferimento che la shell passa al kernel senza saperlo nominare.
    case "resolve":
      touchLinkTarget(q.target);
      return;
    // L'anagrafe (§14.1, §14.2): `of_kind` assente = tutte le specie, ed è la
    // sola domanda del canale che risponde anche su ciò che non è un
    // documento.
    case "entries":
      if (q.of_kind != null) touchEntryKind(q.of_kind);
      return;
    // Le cartelle (§14.3): la domanda che l'albero fa per ogni livello che
    // apre. Non porta specie da nominare — una cartella non ne ha.
    case "folders":
      return;
    // Le bozze (§15.2): la domanda non porta niente da nominare — chiede tutto
    // ciò che è rimasto non salvato, e la finestra la governa `page`.
    case "drafts":
      return;
    // Il rendering dal canale dati (0163, §16.6): un'anteprima e un ritaglio,
    // chiesti come ogni altra lettura del vault e non da comandi bespoke.
    case "render_preview":
    case "render_embed":
    case "syntax_forms":
    case "render_print":
      return;
    default:
      assertNever(q);
  }
}

function touchUndoStep(s: UndoStep): void {
  switch (s.kind) {
    case "edit":
    case "command":
      return;
    default:
      assertNever(s);
  }
}

function touchLinkTarget(t: LinkTarget): void {
  switch (t.kind) {
    case "wiki":
      t.value.page;
      return;
    case "url":
    case "path":
      return;
    default:
      assertNever(t);
  }
}

/// E ogni **foglia** del linguaggio: è il pezzo che un query builder dovrà
/// disegnare, e quello che un predicato nuovo in Rust deve far diventare rosso.
function touchQueryExpr(e: QueryExpr): void {
  for (const clause of e.any) {
    for (const literal of clause.all) {
      const p = literal.predicate;
      switch (p.kind) {
        case "text":
        case "property":
        case "tag":
        case "folder":
        case "linked":
        case "docs":
        case "custom":
        case "regex":
        case "task":
        case "path":
        case "file":
        case "scoped":
        case "task_due":
          continue;
        default:
          assertNever(p);
      }
    }
  }
}

function touchIndexResult(r: IndexResult): void {
  switch (r.kind) {
    case "documents":
    case "backlinks":
    case "outline":
    case "tags":
    case "neighbors":
    case "property_values":
    case "vault_health":
    case "custom":
    case "vault_status":
      return;
    case "jobs":
      r.value.forEach((j) => j.progress?.done);
      return;
    // Ogni specie di impostazione dev'essere **disegnabile**: una specie nuova
    // in Rust deve arrivare qui come rosso, non come una riga che il pannello
    // salta in silenzio. È la stessa regola dei `param_kind` della palette, e
    // per la stessa ragione — il form lo genera questa shell.
    case "settings":
      r.value.forEach((e: SettingEntry) => touchSettingKind(e.spec.kind));
      return;
    case "organization":
    case "resolved":
      return;
    // Ogni specie dev'essere **nominabile** da questa shell: una specie nuova
    // in Rust deve arrivare qui come rosso, non come una voce che l'albero
    // salta in silenzio.
    case "entries":
      r.value.items.forEach((e: VaultEntry) => touchEntryKind(e.kind));
      return;
    case "folders":
      return;
    case "drafts":
      return;
    // Le risposte del rendering (0163): il documento reso e il ritaglio col
    // suo id, perché chi monta un embed deve sapere da quale nota viene.
    case "render_preview":
    case "render_embed":
    case "syntax_forms":
    case "render_print":
      return;
    default:
      assertNever(r);
  }
}

/// La specie di una voce del vault (§14.1). Non è una proprietà del file: un
/// `.canvas` è `unknown` finché nessuno rivendica quell'estensione, e diventa
/// `document` senza che un byte cambi.
function touchEntryKind(k: EntryKind): void {
  switch (k) {
    case "document":
    case "asset":
    case "unknown":
      return;
    default:
      assertNever(k);
  }
}

function touchSettingKind(k: SettingKind): void {
  switch (k.kind) {
    case "toggle":
    case "number":
    case "text":
    case "list":
      return;
    case "choice":
      k.options.forEach((o) => o.label);
      return;
    default:
      assertNever(k);
  }
}

function touchSubject(s: Subject): void {
  switch (s.kind) {
    case "document":
    case "folder":
      return;
    default:
      assertNever(s);
  }
}

/// L'insieme esatto delle chiavi di un record TS: `Record<keyof T, true>`
/// obbliga il literal ad avere **tutte e sole** le chiavi di `T`, così se il
/// tipo TS cambia senza aggiornare questa lista non compila.
function keysOf<T extends object>(spec: Record<keyof T, true>): string[] {
  return Object.keys(spec).sort();
}

const RECORD_KEYS: Record<string, string[]> = {
  GridSurfaceSpec: keysOf<GridSurfaceSpec>({
    id: true,
    format: true,
    family: true,
    protocol_version: true,
  }),
  GridSheet: keysOf<GridSheet>({ id: true, name: true, row_count: true, column_count: true }),
  GridRow: keysOf<GridRow>({ id: true, index: true, height: true, hidden: true }),
  GridColumn: keysOf<GridColumn>({ id: true, index: true, width: true, hidden: true }),
  GridCellKey: keysOf<GridCellKey>({ sheet: true, row: true, column: true }),
  GridCellStyle: keysOf<GridCellStyle>({
    bold: true,
    italic: true,
    text_color: true,
    fill_color: true,
    horizontal: true,
    number_format: true,
    font: true,
    font_size: true,
    underline: true,
    strike: true,
    script: true,
    vertical: true,
    wrap: true,
    shrink: true,
    indent: true,
    rotation: true,
    borders: true,
  }),
  GridWindowRequest: keysOf<GridWindowRequest>({
    revision: true,
    sheet: true,
    row_start: true,
    row_count: true,
    column_start: true,
    column_count: true,
    known_media: true,
  }),
  GridCellPatch: keysOf<GridCellPatch>({ cell: true, before: true, after: true }),
  GridApplyRequest: keysOf<GridApplyRequest>({ revision: true, patches: true }),
  GridSourceEdit: keysOf<GridSourceEdit>({
    from: true,
    to: true,
    deleted: true,
    inserted: true,
  }),
  GridCommit: keysOf<GridCommit>({ revision: true, edit: true, invalidation: true }),
  GridNotice: keysOf<GridNotice>({ code: true, count: true }),
  GridBytesSession: keysOf<GridBytesSession>({
    instance: true,
    revision: true,
    sheets: true,
    active: true,
    hidden: true,
    notices: true,
    conflicts: true,
    commands: true,
    book: true,
  }),
  GridBytesCell: keysOf<GridBytesCell>({
    key: true,
    input: true,
    style: true,
    value: true,
    display: true,
    lock: true,
    stale: true,
    conflict: true,
    data_bar: true,
    icon: true,
    comment: true,
    link: true,
  }),
  GridSelection: keysOf<GridSelection>({ sheet: true, selection: true, active: true }),
  GridCommandState: keysOf<GridCommandState>({ id: true, enabled: true, reason: true }),
  GridCommandRequest: keysOf<GridCommandRequest>({ revision: true, command: true }),
  GridCommandOutcome: keysOf<GridCommandOutcome>({
    commit: true,
    sheets: true,
    hidden: true,
    selection: true,
    result: true,
    dialog: true,
    commands: true,
    book: true,
  }),
  GridBytesWindow: keysOf<GridBytesWindow>({
    revision: true,
    sheet: true,
    row_start: true,
    column_start: true,
    total_rows: true,
    total_columns: true,
    rows: true,
    columns: true,
    cells: true,
    styles: true,
    merges: true,
    view: true,
    tables: true,
    objects: true,
  }),
  // Il disegno sul motore (K5): la shell costruisce gesti, sync e comandi, e
  // un campo dimenticato di qua è un errore di serde a runtime.
  DrawingOpen: keysOf<DrawingOpen>({ instance: true, revision: true, mapped: true, unmapped: true, losses: true }),
  DrawingLoss: keysOf<DrawingLoss>({ element: true, kind: true, detail: true }),
  DrawingSync: keysOf<DrawingSync>({ revision: true, change: true }),
  DrawingEdit: keysOf<DrawingEdit>({ from: true, to: true, deleted: true, inserted: true }),
  DrawingSynced: keysOf<DrawingSynced>({ revision: true }),
  DrawingPointer: keysOf<DrawingPointer>({ kind: true, x: true, y: true, pressure: true, shift: true, alt: true, cmd: true }),
  DrawingStyle: keysOf<DrawingStyle>({ stroke: true, width: true, fill: true }),
  DrawingFrame: keysOf<DrawingFrame>({ matrix: true, bounds: true, geometry: true }),
  DrawingGesture: keysOf<DrawingGesture>({
    revision: true,
    phase: true,
    tool: true,
    layer: true,
    selection: true,
    zoom: true,
    snap: true,
    style: true,
    text: true,
    frame: true,
    events: true,
    inputs: true,
    anchors: true,
  }),
  DrawingPreview: keysOf<DrawingPreview>({ shape: true, matrix: true, marquee: true, overlays: true }),
  DrawingOutcome: keysOf<DrawingOutcome>({
    revision: true,
    preview: true,
    ops: true,
    selection: true,
    losses: true,
    refused: true,
    frame: true,
    state: true,
    reading: true,
  }),
  DrawingToolState: keysOf<DrawingToolState>({
    busy: true,
    transforming: true,
    wants_text: true,
    composing: true,
    cursor: true,
    options: true,
    anchors: true,
    switch_tool: true,
    claims_keys: true,
  }),
  DrawingCommandInfo: keysOf<DrawingCommandInfo>({ id: true, enabled: true, disabled_reason: true }),
  DrawingCommandRequest: keysOf<DrawingCommandRequest>({ revision: true, id: true, selection: true, value: true, preview: true }),
  Span: keysOf<Span>({ start: true, end: true }),
  NeighborRef: keysOf<NeighborRef>({ doc: true, via: true, depth: true }),
  BacklinkRef: keysOf<BacklinkRef>({ source: true, context: true }),
  TrashEntry: keysOf<TrashEntry>({ id: true, original: true, deleted_at: true, size: true }),
  TagCount: keysOf<TagCount>({ name: true, count: true }),
  VaultStatus: keysOf<VaultStatus>({
    watching: true,
    sync_failures: true,
    last_sync_error: true,
    indexing: true,
  }),
  JobProgress: keysOf<JobProgress>({ done: true, total: true, label: true }),
  JobStatus: keysOf<JobStatus>({
    id: true,
    job: true,
    plugin: true,
    since: true,
    progress: true,
  }),
  ExportReport: keysOf<ExportReport>({ artifacts: true, log: true }),
  ViewSpec: keysOf<ViewSpec>({
    id: true,
    title: true,
    surface: true,
    refresh: true,
    follows: true,
    params: true,
    icon: true,
    order: true,
    open_by_default: true,
    preferred_size: true,
    closable: true,
  }),
  // L'esemplare vivo che la shell manda a ogni render (§2.3): la costruisce
  // lei, quindi vale la stessa ragione del contesto di sessione — un campo
  // dimenticato di qua è un errore di serde a runtime.
  ViewInstance: keysOf<ViewInstance>({ view: true, instance: true, params: true }),
  UiAction: keysOf<UiAction>({ action: true, payload: true, fields: true }),
  // Il contesto di sessione viaggia dalla shell al kernel: qui il mirror serve
  // due volte, perché un campo che il TS dimenticasse di mandare arriverebbe
  // `undefined` e serde lo rifiuterebbe a runtime, non in compilazione.
  ViewContext: keysOf<ViewContext>({ pane: true, doc: true, selections: true, mode: true }),
  AnchoredSelection: keysOf<AnchoredSelection>({ span: true, text: true }),
  FloatingSelection: keysOf<FloatingSelection>({ text: true }),
  AnchoredSelections: keysOf<AnchoredSelections>({ primary: true, secondary: true }),
  FloatingSelections: keysOf<FloatingSelections>({ primary: true, secondary: true }),
  // Il locale (§12.3): l'altro tipo che la shell costruisce e il kernel
  // consuma, quindi vale la stessa ragione del contesto — un campo dimenticato
  // di qua arriverebbe `undefined`, e serde lo rifiuterebbe a runtime.
  Locale: keysOf<Locale>({
    language: true,
    timezone: true,
    utc_offset_minutes: true,
    first_day_of_week: true,
    hour_cycle: true,
  }),
  // I comandi: la palette disegna ciò che la spec dichiara, quindi un campo
  // nuovo in Rust non deve poter restare invisibile di qua.
  CommandSpec: keysOf<CommandSpec>({
    id: true,
    title: true,
    description: true,
    keybinding: true,
    params: true,
    scope: true,
    surfaces: true,
  }),
  CommandOutcome: keysOf<CommandOutcome>({
    notify: true,
    effect: true,
    undo: true,
    partial: true,
  }),
  // L'esito parziale (§23.14). I guasti si guardano uno per uno perché è
  // l'unica parte azionabile — «undici su dodici» non dice quale nota riaprire
  // — e un campo nuovo di là qui deve fermarsi.
  Partial: keysOf<Partial>({ attempted: true, done: true, failures: true }),
  Failure: keysOf<Failure>({ subject: true, error: true }),
  // L'errore (§12.2): due chiavi, ed è la forma su cui la shell rama. Se Rust
  // ne aggiungesse una terza senza che di qua se ne sappia niente, sarebbe
  // un'informazione che arriva a chi disegna e che chi disegna non guarda.
  PluginError: keysOf<PluginError>({ kind: true, message: true }),
  // Le impostazioni (§11.1): il pannello disegna ciò che la spec dichiara,
  // quindi un campo nuovo in Rust non deve poter restare invisibile di qua.
  SettingSpec: keysOf<SettingEntry["spec"]>({
    key: true,
    label: true,
    description: true,
    group: true,
    scope: true,
    kind: true,
    program_writable: true,
  }),
  SettingEntry: keysOf<SettingEntry>({ spec: true, value: true, source: true }),
  // L'organizzazione del vault (§11.3): stava fra i record dell'app e si
  // chiamava `WorkspaceMeta` — col §11.3 è salita nel contratto, perché la si
  // chiede dal canale dati e non più da un comando IPC.
  Organization: keysOf<Organization>({
    icons: true,
    pinned: true,
    order: true,
    spaces: true,
  }),
};

/// I record con campi **facoltativi**, che serde omette quando non ci sono: il
/// controllo è che ogni chiave sia dichiarata dal tipo TS e che le obbligatorie
/// ci siano, non che ci siano tutte. Un campo aggiunto in Rust e non qui resta
/// comunque rosso — arriva nella fixture e non è fra le chiavi dichiarate.
const PARTIAL_RECORD_KEYS: Record<string, { all: string[]; required: string[] }> = {
  // Gli interruttori della vista del motore (Visualizza) ci sono solo se diversi da quelli di serie.
  DrawingSnap: {
    all: keysOf<Required<DrawingSnap>>({ grid: true, free: true, guides: true, points: true, glyphs: true }),
    required: ["grid", "free"],
  },
  // La nota c'è solo sui testi conservati (`version.keep`), assente altrove.
  VersionRef: {
    all: keysOf<Required<VersionRef>>({ ts: true, hash: true, size: true, note: true }),
    required: ["ts", "hash", "size"],
  },
  DocumentMatch: {
    all: keysOf<Required<DocumentMatch>>({
      doc: true,
      score: true,
      snippet: true,
      highlights: true,
      properties: true,
      occurrences: true,
    }),
    required: ["doc"],
  },
  // Un punto dentro un documento (§21.3, §21.10): `anchor` c'è solo quando il
  // punto cade in un blocco che ne ha una, `revision` sempre — una coordinata
  // che non sa dire *di quando* è una coordinata da indovinare.
  DocPosition: {
    all: keysOf<Required<DocPosition>>({
      span: true,
      anchor: true,
      revision: true,
    }),
    required: ["span", "revision"],
  },
  ResolvedRef: {
    all: keysOf<Required<ResolvedRef>>({
      doc: true,
      at: true,
    }),
    required: ["doc"],
  },
};

// I tipi che arrivano dall'APP (fixture gemella, `mirror-samples-app.json`).
const APP_RECORD_KEYS: Record<string, string[]> = {
  VaultInfo: keysOf<VaultInfo>({
    root: true,
    extensions: true,
    plugins: true,
    unread: true,
  }),
  PluginInfo: keysOf<PluginInfo>({
    id: true,
    name: true,
    version: true,
    abi_version: true,
    trust: true,
    permissions: true,
    registrations: true,
  }),
  UnreadDoc: keysOf<UnreadDoc>({ doc_id: true, why: true }),
  EmbedContent: keysOf<EmbedContent>({ doc_id: true, html: true, parts: true }),
  RenderedDocument: keysOf<RenderedDocument>({ html: true, parts: true }),
  OpenVaults: keysOf<OpenVaults>({ roots: true, current: true }),
  DocumentSource: keysOf<DocumentSource>({
    text: true,
    revision: true,
    format_id: true,
    source_kind: true,
    text_kind: true,
  }),
  BundleInfo: keysOf<BundleInfo>({
    id: true,
    name: true,
    mounted: true,
    kind: true,
    trust: true,
    permissions: true,
  }),
  ThemeInfo: keysOf<ThemeInfo>({ manifest: true, trust: true }),
  ThemePayload: keysOf<ThemePayload>({
    manifest: true,
    light: true,
    sheet: true,
    skin: true,
    assets: true,
  }),
  // La chiave resta il nome del tipo RUST (`fub_host::VaultEntry`), che è
  // ciò che la fixture gemella scrive; di qua si chiama `KnownVault` perché
  // l'anagrafe del §14.1 porta lo stesso nome dal contratto (vedi
  // `contract.ts`).
  VaultEntry: keysOf<KnownVault>({
    root: true,
    name: true,
    icon: true,
    favorite: true,
    last_opened: true,
    keys_seen: true,
  }),
  DemoOpened: keysOf<DemoOpened>({ root: true, previous: true }),
  DemoClosed: keysOf<DemoClosed>({ errors: true, current: true }),
  DiagnosticSummary: keysOf<DiagnosticSummary>({ kind: true, help: true }),
  VaultSummary: keysOf<NonNullable<SupportPreview["vault"]>>({
    root: true, watching: true, startup_diagnostics: true,
  }),
  MachineSummary: keysOf<SupportPreview["machine"]>({
    settings_keys: true, known_vaults: true, log_path: true,
  }),
  SupportPreview: keysOf<SupportPreview>({
    v: true, at: true, fub: true, vault: true, machine: true, log_tail: true, note: true,
  }),
  ExportConsent: keysOf<ExportConsent>({
    acknowledged_preview: true, include_log: true, destination: true,
  }),
  ConfigReport: keysOf<ConfigReport>({ kind: true, path: true, status: true }),
  RecoverOutcome: keysOf<RecoverOutcome>({ backup: true, detail: true, restart_required: true }),
  // La ricevuta di `resource_write` (`fub_host::resources`).
  ResourceWriteReceipt: keysOf<ResourceWriteReceipt>({ id: true, revision: true, reused: true }),
  // La sessione live: le chiavi sono i nomi dei tipi di `fub_live::host`,
  // che di qua portano il prefisso `Live`.
  LiveStarted: keysOf<LiveStarted>({ session: true, pairing: true, addresses: true }),
  SessionInfo: keysOf<LiveSessionInfo>({ session: true, addr: true, fingerprint: true, hostName: true }),
  Pairing: keysOf<LivePairing>({ payload: true, qrSvg: true, expiresInMs: true }),
  LiveAddress: keysOf<LiveAddress>({ addr: true, interface: true, defaultRoute: true }),
  LiveStatus: keysOf<LiveStatus>({
    ended: true, seq: true, pairingExpiresInMs: true, writer: true, pending: true, stats: true,
  }),
  WriterStatus: keysOf<LiveWriterStatus>({
    writer: true, device: true, caps: true, connected: true, resumeExpiresInMs: true, lastC: true, clock: true,
  }),
  ClockEstimate: keysOf<LiveClock>({ offsetMs: true, rttMs: true }),
  PendingCommit: keysOf<LivePendingCommit>({ writer: true, c: true, ops: true }),
  Stats: keysOf<LiveStats>({
    accepted: true, refused: true, admitted: true, rejected: true, commits: true, answered: true,
  }),
  StopReport: keysOf<LiveStopReport>({ pending: true }),
  // La pagina «Componenti» (A7): le chiavi sono i nomi dei tipi Rust
  // (`fub_app_lib::Components*`, e quelli di `fub_host::componenti` col
  // prefisso `Component`).
  ComponentsMap: keysOf<ComponentsMap>({
    gruppi: true, righe: true, stato: true, profilo: true, profili: true, mancanti: true,
  }),
  ComponentRow: keysOf<ComponentRow>({
    id: true, nome: true, gruppo: true, bundle: true, acceso: true, perche: true,
    richiesto_da: true, descrizione: true, tipo: true, ui: true, richiede: true, usa: true,
  }),
  ComponentGroup: keysOf<ComponentGroup>({ id: true, nome: true }),
  ComponentProfile: keysOf<ComponentProfile>({
    nome: true, etichetta: true, componenti: true, arriva_con: true, piu_avanti: true,
  }),
  ComponentState: keysOf<ComponentState>({ scelti: true, in_attesa: true }),
  ComponentMissing: keysOf<ComponentMissing>({ chiave: true, id: true }),
  ComponentEffect: keysOf<ComponentEffect>({
    accesi_anche: true, spenti_anche: true, orfani: true, mancanti: true,
  }),
  ComponentWrite: keysOf<ComponentWrite>({ id: true, acceso: true, bundle: true }),
  ComponentOutcome: keysOf<ComponentOutcome>({
    azione: true, effetto: true, scritture: true, chiavi: true, stato: true, applicato: true, avvisi: true,
  }),
  // «Apri con» un'app Craft (`fub_host::open_with`).
  ExternalEditor: keysOf<ExternalEditor>({
    id: true, name: true, opens: true, installed: true, running: true,
  }),
  OpenedWith: keysOf<OpenedWith>({ editor: true, how: true }),
};
const APP_OPTIONAL_KEYS = {
  InstalledPluginInfo: {
    all: keysOf<InstalledPluginInfo>({
      id: true, name: true, mounted: true, kind: true, trust: true,
      permissions: true, installation: true, version: true, enabled: true,
      consent: true, runtime_known: true, catalog: true, revoked: true,
      revocation: true,
    }),
    required: [
      "id", "name", "mounted", "kind", "trust", "permissions",
      "installation", "version", "enabled", "consent", "runtime_known", "revoked",
    ],
  },
  // Il notice come lo manda l'app su `fub://event` (#216): col vault del
  // fatto, e senza per un fatto della macchina.
  ShellNotice: {
    all: keysOf<Required<KernelNotice>>({ event: true, origin: true, vault: true }),
    required: ["event", "origin"],
  },
  // Senza indirizzo la sessione ascolta su quello della rotta predefinita.
  LiveStart: {
    all: keysOf<Required<LiveStart>>({ document: true, snapshot: true, address: true }),
    required: ["document", "snapshot"],
  },
};

// --- la sessione live (ADR 0205) ---------------------------------------------
//
// Gli eventi e i messaggi sono unioni con il tag `t`, e i motivi stringhe; ogni
// variante ha esattamente le chiavi del suo ramo TS, e ogni contatore `u64` è
// una stringa nella grafia unica del protocollo.

type LiveEventOf<T extends LiveEvent["t"]> = Extract<LiveEvent, { t: T }>;
type LiveMessageOf<T extends LiveShellMessage["t"]> = Extract<LiveShellMessage, { t: T }>;

const LIVE_EVENT_KEYS: { [T in LiveEvent["t"]]: string[] } = {
  writerConnected: keysOf<LiveEventOf<"writerConnected">>({
    t: true, writer: true, device: true, caps: true, resumed: true,
  }),
  writerDisconnected: keysOf<LiveEventOf<"writerDisconnected">>({
    t: true, writer: true, reason: true, resumable: true,
  }),
  writerReleased: keysOf<LiveEventOf<"writerReleased">>({ t: true, writer: true, reason: true }),
  inkBegin: keysOf<LiveEventOf<"inkBegin">>({
    t: true, s: true, layer: true, tool: true, fill: true, fillOpacity: true, brush: true,
  }),
  inkPoints: keysOf<LiveEventOf<"inkPoints">>({ t: true, s: true, pts: true }),
  inkEnd: keysOf<LiveEventOf<"inkEnd">>({ t: true, s: true }),
  inkCancel: keysOf<LiveEventOf<"inkCancel">>({ t: true, s: true }),
  inkGap: keysOf<LiveEventOf<"inkGap">>({ t: true, strokes: true }),
  view: keysOf<LiveEventOf<"view">>({ t: true, x: true, y: true, scale: true, w: true, h: true }),
  commit: keysOf<LiveEventOf<"commit">>({ t: true, writer: true, c: true, ops: true }),
  clock: keysOf<LiveEventOf<"clock">>({ t: true, offsetMs: true, rttMs: true }),
  pairingExpired: keysOf<LiveEventOf<"pairingExpired">>({ t: true }),
  snapshotWanted: keysOf<LiveEventOf<"snapshotWanted">>({ t: true }),
  ended: keysOf<LiveEventOf<"ended">>({ t: true, reason: true }),
};

const LIVE_MESSAGE_KEYS: { [T in LiveShellMessage["t"]]: string[] } = {
  ack: keysOf<LiveMessageOf<"ack">>({ t: true, writer: true, c: true, seq: true, echo: true, duplicate: true }),
  nack: keysOf<LiveMessageOf<"nack">>({ t: true, writer: true, c: true, reason: true, detail: true, index: true }),
  ops: keysOf<LiveMessageOf<"ops">>({ t: true, seq: true, ops: true }),
  snapshot: keysOf<LiveMessageOf<"snapshot">>({ t: true, seq: true, text: true }),
};

const LIVE_DEVICE_KEYS = keysOf<LiveDevice>({ name: true, kind: true });
const LIVE_CAPS_KEYS = keysOf<LiveCaps>({ pressure: true, tilt: true, coalesced: true, predicted: true });
// Il ramo `view` è la vista con il tag davanti.
const LIVE_VIEW_KEYS = keysOf<LiveView>({ x: true, y: true, scale: true, w: true, h: true });

function expectKeys(value: object, keys: string[]): void {
  expect(Object.keys(value).sort()).toEqual([...keys].sort());
}

function expectCounter(value: unknown): void {
  expect(value).toBeTypeOf("string");
  expect(value).toMatch(/^(0|[1-9][0-9]*)$/);
}

function expectOps(ops: unknown[]): void {
  for (const op of ops) expect((op as { op: unknown }).op).toBeTypeOf("string");
}

function touchLiveLeaveReason(reason: LiveLeaveReason): string {
  if (typeof reason === "object") {
    expectKeys(reason, ["violation"]);
    expectKeys(reason.violation, ["code"]);
    expect(Number.isInteger(reason.violation.code)).toBe(true);
    return "violation";
  }
  switch (reason) {
    case "lost": case "heartbeat": case "writerBye": case "sessionEnded":
    case "congested": case "tooMuchTraffic":
      return reason;
    default: return assertNever(reason);
  }
}

function touchLiveReleaseReason(reason: LiveReleaseReason): void {
  switch (reason) {
    case "resumeExpired": case "pairingRenewed": return;
    default: return assertNever(reason);
  }
}

function touchLiveEndReason(reason: LiveEndReason): void {
  switch (reason) {
    case "hostClosing": case "terminated": case "documentClosed": case "readOnly": return;
    default: return assertNever(reason);
  }
}

function touchLiveNackReason(reason: LiveNackReason): void {
  switch (reason) {
    case "missing-target": case "missing-parent": case "missing-anchor": case "duplicate-id": case "in-use":
    case "invalid-elem": case "locked": case "foreign": case "cycle": case "limit": case "read-only":
      return;
    default: return assertNever(reason);
  }
}

function touchLiveEvent(event: LiveEvent): void {
  expectKeys(event, LIVE_EVENT_KEYS[event.t] ?? []);
  switch (event.t) {
    case "writerConnected":
      expectCounter(event.writer);
      expectKeys(event.device, LIVE_DEVICE_KEYS);
      expectKeys(event.caps, LIVE_CAPS_KEYS);
      return;
    case "writerDisconnected":
      expectCounter(event.writer);
      touchLiveLeaveReason(event.reason);
      return;
    case "writerReleased":
      expectCounter(event.writer);
      touchLiveReleaseReason(event.reason);
      return;
    case "inkBegin":
      expect(["pen", "highlighter"]).toContain(event.tool);
      return;
    case "inkPoints":
      for (const point of event.pts) expect(point).toHaveLength(4);
      return;
    case "inkEnd": case "inkCancel": case "inkGap": case "clock":
    case "pairingExpired": case "snapshotWanted":
      return;
    case "view":
      expect(LIVE_EVENT_KEYS.view).toEqual(["t", ...LIVE_VIEW_KEYS].sort());
      return;
    case "commit":
      expectCounter(event.writer);
      expectCounter(event.c);
      expectOps(event.ops);
      return;
    case "ended":
      touchLiveEndReason(event.reason);
      return;
    default: return assertNever(event);
  }
}

function touchLiveShellMessage(message: LiveShellMessage): void {
  expectKeys(message, LIVE_MESSAGE_KEYS[message.t] ?? []);
  switch (message.t) {
    case "ack":
      expectCounter(message.writer);
      expectCounter(message.c);
      expectCounter(message.seq);
      expectOps(message.echo);
      return;
    case "nack":
      expectCounter(message.writer);
      expectCounter(message.c);
      touchLiveNackReason(message.reason);
      return;
    case "ops":
      expectCounter(message.seq);
      expectOps(message.ops);
      return;
    case "snapshot":
      expectCounter(message.seq);
      return;
    default: return assertNever(message);
  }
}

function touchConfigFileKind(kind: ConfigFileKind): void {
  switch (kind) {
    case "machine_settings": case "vault_registry": case "view_state": return;
    default: return assertNever(kind);
  }
}

function touchConfigStatus(status: ConfigStatus): void {
  switch (status.kind) {
    case "healthy": case "missing": return;
    case "unreadable":
      expect(status.reason).toBeTypeOf("string");
      return;
    case "future_version":
      expect(status.found).toBeTypeOf("string");
      expect(status.supported).toBeTypeOf("number");
      return;
    default: return assertNever(status);
  }
}

function touchOpenHow(how: OpenHow): void {
  switch (how) {
    case "forwarded": case "in_running": case "new_process": return;
    default: return assertNever(how);
  }
}

function touchRecoverAction(action: RecoverAction): void {
  if (typeof action === "string") {
    switch (action) {
      case "backup_only": case "reset_empty": return;
      default: return assertNever(action);
    }
  }
  if ("restore_backup" in action) {
    expect(Object.keys(action).sort()).toEqual(["restore_backup"]);
    expect(Object.keys(action.restore_backup).sort()).toEqual(["backup"]);
    return;
  }
  return assertNever(action);
}

describe("mirror TS↔Rust", () => {
  it("la fixture copre tutti i tipi mirrorati, e nessuno è vuoto", () => {
    for (const type of [
      "UiNode",
      "ViewUpdate",
      "KernelEvent",
      "KernelNotice",
      "Span",
      "VersionRef",
      "DocumentMatch",
      "NeighborRef",
      "IndexQuery",
      "IndexResult",
      "BacklinkRef",
      "TrashEntry",
      "TagCount",
      "ViewSpec",
      "ViewInstance",
      "UiAction",
      "ViewContext",
      "SelectionSet",
      "AnchoredSelection",
      "FloatingSelection",
      "AnchoredSelections",
      "FloatingSelections",
      "Locale",
      "CommandSpec",
      "CommandOutcome",
      "SettingSpec",
      "SettingEntry",
      "ExportReport",
      "PluginError",
      "DrawingOpen",
      "DrawingLoss",
      "DrawingSync",
      "DrawingEdit",
      "DrawingSynced",
      "DrawingPointer",
      "DrawingSnap",
      "DrawingStyle",
      "DrawingFrame",
      "DrawingGesture",
      "DrawingPreview",
      "DrawingOutcome",
      "DrawingCommandInfo",
      "DrawingCommandRequest",
      "DrawingDisabledReason",
      "DrawingInput",
      "DrawingOverlay",
      "DrawingToolState",
    ]) {
      expect(fixture[type], `manca il type ${type} nella fixture`).toBeTruthy();
      expect(fixture[type].length, `nessun campione per ${type}`).toBeGreaterThan(0);
    }
    for (const type of [...Object.keys(APP_RECORD_KEYS), ...Object.keys(APP_OPTIONAL_KEYS)]) {
      expect(appFixture[type], `manca il type ${type} nella fixture dell'app`).toBeTruthy();
      expect(appFixture[type].length, `nessun campione per ${type}`).toBeGreaterThan(0);
    }
    for (const type of [
      "ComponentWhy", "ComponentOrphans", "ComponentAction", "ComponentRefusal", "ComponentsApplied",
      "ConfigFileKind", "ConfigStatus", "RecoverAction", "ThemeFolderCheck", "ThemeFolderInstall",
      "ThemeLink", "ThemeFolderLink",
      "LiveEvent", "ShellMessage", "LeaveReason", "ReleaseReason", "EndReason", "NackReason",
    ]) {
      expect(appFixture[type], `manca il type ${type} nella fixture dell'app`).toBeTruthy();
      expect(appFixture[type].length, `nessun campione per ${type}`).toBeGreaterThan(0);
    }
  });

  it("il pannello che la shell dichiara è quello che il kernel chiama MAIN_PANE", () => {
    // Le altre righe di questo file presidiano le **forme**; questa presidia un
    // **valore**, ed è l'unico del confine che la shell scriva da sé. Il kernel
    // confronta il `pane` di un contesto con quello di prima: uno diverso è, da
    // contratto, un cambio di pannello — cioè il ridisegno di tutto ciò che
    // segue il contesto. Due costanti scritte a mano ai due lati divergono in
    // silenzio, e il difetto si vedrebbe come «si ridisegna tutto a ogni
    // pubblicazione», che non porta a questa riga.
    //
    // La catena è: costante TS → fixture → costante Rust. Regge perché la
    // fixture è generata da `ViewContext::new(MAIN_PANE)` e non da una stringa
    // scritta a mano (crates/fub-features/tests/ts_mirror.rs); se là tornasse
    // un letterale, questo test resterebbe verde per il motivo sbagliato.
    const contexts = fixture.ViewContext as ViewContext[];
    expect(contexts.length, "nessun campione di ViewContext").toBeGreaterThan(0);
    for (const c of contexts) {
      expect(c.pane, "il pane della fixture non è il MAIN_PANE del mirror TS").toBe(MAIN_PANE);
    }
  });

  it("ogni domanda e ogni risposta del canale dati sono gestite dal mirror", () => {
    for (const q of fixture.IndexQuery) touchIndexQuery(q as IndexQuery);
    for (const r of fixture.IndexResult) touchIndexResult(r as IndexResult);
  });

  it("una riga di risposta senza pertinenza non porta i campi che non ha", () => {
    // I campi opzionali sono **omessi** da serde, non `null`: il mirror deve
    // reggere entrambe le forme, o la prima riga di una selezione senza testo
    // stamperebbe «undefined» a schermo.
    const bareMatch = fixture.DocumentMatch[0] as DocumentMatch;
    expect(bareMatch.score).toBeUndefined();
    expect(bareMatch.snippet).toBeUndefined();
    const completeMatch = fixture.DocumentMatch[1] as DocumentMatch;
    expect(completeMatch.score).toBeTypeOf("number");
    expect(completeMatch.snippet).toBeTypeOf("string");
  });

  it("ogni UiNode prodotto da Rust è una variante gestita dal mirror", () => {
    for (const s of fixture.UiNode) touchUiNode(s as UiNode);
  });

  it("ogni ViewUpdate prodotto da Rust è una variante gestita dal mirror", () => {
    for (const s of fixture.ViewUpdate) touchViewUpdate(s as ViewUpdate);
  });

  it("ogni specie di valore di campo prodotta da Rust è gestita dal mirror", () => {
    const actions = fixture.UiAction as UiAction[];
    for (const a of actions) a.fields.forEach((f) => touchUiValue(f.value));
    // Il campione «tutte le specie» esiste apposta: senza, un `ui_value` nuovo
    // passerebbe di qui senza essere toccato da nessuno.
    const richAction = actions.find((a) => a.fields.length > 1);
    expect(richAction, "manca il campione con un campo per specie").toBeTruthy();
    expect(richAction!.fields.map((f) => f.value.type)).toContain("choices");
  });

  it("la chiave viaggia accanto alla specie, non dentro", () => {
    // È la forma su cui poggia il riconciliatore (§2.8): `key` è un campo del
    // nodo, opzionale, e non un livello di annidamento in più.
    const withKey = (fixture.UiNode as UiNode[]).filter((n) => n.key !== undefined);
    expect(withKey.length, "manca un campione con la chiave").toBeGreaterThan(0);
    for (const n of withKey) expect(typeof n.key).toBe("string");
  });

  it("il trascinamento viaggia accanto alla specie e nomina una nota", () => {
    const dragged = (fixture.UiNode as UiNode[]).filter((n) => n.drag !== undefined);
    expect(dragged.length, "manca un campione col trascinamento").toBeGreaterThan(0);
    for (const n of dragged) {
      const drag: UiDrag = n.drag!;
      switch (drag.kind) {
        case "document":
          expect(typeof drag.doc).toBe("string");
          break;
        default: {
          const never: never = drag.kind;
          throw new Error(`UiDrag sconosciuto: ${String(never)}`);
        }
      }
    }
  });

  it("ogni KernelEvent prodotto da Rust è una variante gestita dal mirror", () => {
    for (const s of fixture.KernelEvent) touchEvent(s as KernelEvent);
  });

  // La maschera di un abbonamento (§10.1) non ha una voce sua nella fixture:
  // viaggia dentro `ViewSpec.refresh`, ed è da lì che la si presidia. Le due
  // cose che possono divergere in silenzio sono un campo nuovo del record — la
  // shell lo ignorerebbe, cioè filtrerebbe meno di quanto il contratto promette
  // — e una specie nuova di soggetto, che `assertNever` ferma.
  it("la maschera di una view ha le chiavi del mirror, e ogni soggetto è gestito", () => {
    const refreshMasks = (fixture.ViewSpec as ViewSpec[]).map((s) => s.refresh);
    expect(refreshMasks.length).toBeGreaterThan(0);
    const keys = keysOf<EventMask>({
      kinds: true,
      topics: true,
      subjects: true,
      changes: true,
    });
    for (const m of refreshMasks) {
      expect(Object.keys(m).sort()).toEqual(keys);
      m.kinds.forEach((k) => expect(typeof k).toBe("string"));
      m.subjects.forEach(touchSubject);
    }
    // Il campione stretto esiste apposta: senza, `topics` e `subjects`
    // sarebbero liste vuote in ogni campione e nessuno avrebbe mai toccato la
    // parte che la decisione 0033 ha aggiunto.
    const topicMatch = refreshMasks.find((m) => m.topics.length > 0);
    expect(topicMatch, "manca il campione con un prefisso di topic").toBeTruthy();
    expect(topicMatch!.subjects.map((s) => s.kind)).toEqual(["document", "folder"]);
  });

  // Ciò che il ponte Tauri consegna davvero non è un evento nudo ma un
  // `KernelNotice`: l'evento e la sua origine (decisione 0012). Un mirror che avesse
  // continuato a dichiarare la forma vecchia sarebbe rimasto verde in
  // compilazione e `e.type` sarebbe stato `undefined` a runtime.
  it("ogni attore prodotto da Rust è gestito, e il notice porta l'evento dentro", () => {
    const notices = fixture.KernelNotice as KernelNotice[];
    expect(notices.length).toBeGreaterThan(0);
    for (const n of notices) {
      touchActor(n.origin.actor);
      touchEvent(n.event);
      // `batch` è `string | null`: un u64 identità come `VersionRef.hash`,
      // e `null` — non assente — fuori da un lotto.
      expect(n.origin.batch === null || typeof n.origin.batch === "string").toBe(true);
    }
    expect(notices.some((n) => n.origin.batch === null), "manca il campione fuori da un lotto").toBe(
      true,
    );
    expect(
      notices.some((n) => n.origin.actor.kind === "plugin"),
      "manca il campione di un'origine di plugin",
    ).toBe(true);
  });

  it("ogni effetto e ogni specie di parametro prodotti da Rust sono gestiti dal mirror", () => {
    for (const s of fixture.CommandOutcome) {
      touchCommandEffect((s as CommandOutcome).effect);
      // Ogni **specie di passo** di un annullamento dev'essere nominabile di
      // qua: una variante nuova in Rust deve arrivare come rosso, non come un
      // passo che la shell inoltra senza sapere cos'è.
      (s as CommandOutcome).undo?.steps.forEach(touchUndoStep);
    }
    for (const s of fixture.CommandSpec) {
      const spec = s as CommandSpec;
      spec.params.forEach((p) => touchParamKind(p.kind));
      touchReach(spec.scope.reach);
    }
    // Il campione «tutte le specie» esiste apposta: senza, un `param_kind`
    // nuovo passerebbe di qui senza essere toccato da nessuno.
    const richCommand = (fixture.CommandSpec as CommandSpec[]).find((s) => s.params.length > 1);
    expect(richCommand, "manca il campione con un parametro per specie").toBeTruthy();
    expect(richCommand!.params.some((p) => p.kind.kind === "choice")).toBe(true);
  });

  it("ogni specie di fallimento che Rust sa dire ha un ramo di qua", () => {
    const errors = fixture.PluginError as PluginError[];
    for (const e of errors) touchPluginErrorKind(e.kind);
    // I tre campioni sono i tre che il cestino deve saper distinguere: senza
    // `already_exists` distinto dagli altri due, il ripristino torna a fare la
    // domanda sbagliata a chiunque (§12.2).
    expect(new Set(errors.map((e) => e.kind))).toEqual(
      new Set(["already_exists", "not_found", "io"]),
    );
  });

  it("l'errore si riconosce dalla forma, e non da una sottostringa nella prosa", () => {
    // `asPluginError` guarda la STRUTTURA: ciò che attraversa l'IPC è JSON, e
    // da questa parte non c'è nessuna classe da riconoscere. Un guasto della
    // webview non deve poter passare per un errore del backend.
    const exists = fixture.PluginError.find(
      (e) => (e as PluginError).kind === "already_exists",
    )!;
    expect(isErrorKind(exists, "already_exists")).toBe(true);
    expect(isErrorKind(exists, "io")).toBe(false);
    expect(errorText(exists)).toBe((exists as PluginError).message);

    expect(asPluginError(new TypeError("rotto qui dentro"))).toBeNull();
    expect(asPluginError("una stringa, come prima della 0041")).toBeNull();
    expect(errorText(new TypeError("rotto qui dentro"))).toContain("rotto qui dentro");
  });

  it("un esito di export porta byte o una ricevuta u64 come stringa, e il giornale", () => {
    for (const report of fixture.ExportReport as ExportReport[]) {
      for (const artifact of report.artifacts) {
        expect(Object.keys(artifact).sort()).toEqual(["content", "media_type", "path"]);
        expect(Object.keys(artifact.content).sort()).toEqual(["kind", "value"]);
        if (artifact.content.kind === "bytes") {
          expect(artifact.content.value.every((byte) => Number.isInteger(byte))).toBe(true);
        } else {
          expect(artifact.content.kind).toBe("delivered");
          expect(typeof artifact.content.value).toBe("string");
        }
      }
      expect(new Set(report.artifacts.map((a) => a.content.kind))).toEqual(new Set(["bytes", "delivered"]));
      for (const note of report.log) {
        // `text` (chiave e argomenti) c'è solo quando la riga ha la sua frase.
        const keys = note.text === undefined ? ["entry", "level", "message"] : ["entry", "level", "message", "text"];
        expect(Object.keys(note).sort()).toEqual(keys);
        expect(["info", "warning", "error"]).toContain(note.level);
        if (note.text !== undefined) {
          expect(typeof note.text.key).toBe("string");
          for (const arg of note.text.args ?? []) expect(Object.keys(arg.value).sort()).toEqual(["kind", "value"]);
        }
      }
      expect(report.log.some((note) => note.text?.key === "transfer.limit.reached")).toBe(true);
    }
  });

  it("ogni forma del disegno prodotta da Rust è gestita dal mirror", () => {
    const tool = (t: DrawingTool): string => {
      switch (t) {
        case "select":
        case "rect":
        case "ellipse":
        case "line":
        case "arrow":
        case "text":
          return t;
        default:
          if (typeof t === "object" && "engine" in t) {
            expect(Object.keys(t)).toEqual(["engine"]);
            expect(Object.keys(t.engine)).toEqual(["id"]);
            return "engine";
          }
          return assertNever(t);
      }
    };
    const phase = (p: DrawingPhase): string => {
      switch (p) {
        case "preview":
        case "commit":
        case "cancel":
          return p;
        default:
          return assertNever(p);
      }
    };
    const pointer = (k: DrawingPointerKind): string => {
      switch (k) {
        case "down":
        case "drag":
        case "up":
        case "move":
        case "double_click":
          return k;
        default:
          return assertNever(k);
      }
    };
    const loss = (k: DrawingLossKind): string => {
      switch (k) {
        case "unmapped":
        case "approximated":
        case "unsupported":
          return k;
        default:
          return assertNever(k);
      }
    };
    const refusal = (r: DrawingRefusal): string => {
      switch (r) {
        case "stale":
        case "unmapped":
        case "empty":
        case "unsupported":
        case "too_large":
        case "closed":
        case "not_ready":
        case "locked":
        case "hidden":
        case "no_memory":
        case "no_preview":
        case "unknown_tool":
          return r;
        default:
          return assertNever(r);
      }
    };
    const role = (r: DrawingOverlayRole): string => {
      switch (r) {
        case "selection":
        case "guide":
        case "preview":
        case "measure":
        case "perspective":
          return r;
        default:
          return assertNever(r);
      }
    };
    // Le chiavi di ogni segno, per tipo: un campo nuovo in Rust resta rosso.
    const overlay = (o: DrawingOverlay): string => {
      const keys = (...k: string[]): void => expect(Object.keys(o).sort()).toEqual(["kind", ...k].sort());
      switch (o.kind) {
        case "marquee":
          keys("rect");
          return o.kind;
        case "path":
          keys("d", "role", "width", "dashed");
          role(o.role);
          return o.kind;
        case "line":
          keys("a", "b", "role", "dashed");
          role(o.role);
          return o.kind;
        case "anchor":
        case "curve_point":
          keys("at", "role", "filled", "size");
          role(o.role);
          return o.kind;
        case "handle":
          keys("at", "role");
          role(o.role);
          return o.kind;
        case "label":
          keys("at", "text", "role");
          role(o.role);
          return o.kind;
        case "measure":
          keys("at", "text");
          return o.kind;
        case "distance":
          keys("a", "b", "text", "role");
          role(o.role);
          return o.kind;
        case "highlight":
          keys("quad", "role");
          role(o.role);
          return o.kind;
        case "swatch":
          keys("at", "color", "selected");
          return o.kind;
        case "grid_line":
          keys("a", "b", "role");
          role(o.role);
          return o.kind;
        default:
          return assertNever(o);
      }
    };
    const input = (i: DrawingInput): string => {
      switch (i.kind) {
        case "key": {
          expect(Object.keys(i).sort()).toEqual(["code", "key", "kind", "mods", "pressed"]);
          const mods: DrawingKeyMods = i.mods ?? {};
          expect(Object.keys(mods).sort()).toEqual(["alt", "cmd", "ctrl", "shift"]);
          return i.kind;
        }
        case "text":
          expect(Object.keys(i).sort()).toEqual(["kind", "text"]);
          return i.kind;
        case "ime":
          expect(Object.keys(i).sort()).toEqual(["active", "kind", "preedit"]);
          return i.kind;
        default:
          return assertNever(i);
      }
    };
    const reason = (r: DrawingDisabledReason): string => {
      switch (r) {
        case "no_selection":
        case "needs_path":
        case "needs_text":
        case "needs_group":
        case "needs_two":
        case "needs_anchors":
        case "fub_ink":
        case "read_only":
        case "unmapped":
          return r;
        default:
          expect(Object.keys(r)).toEqual(["other"]);
          expect(Object.keys(r.other)).toEqual(["text"]);
          return "other";
      }
    };
    const change = (c: DrawingChange): string => {
      switch (c.kind) {
        case "edits":
          expect(Object.keys(c.value).sort()).toEqual(["edits", "length_after", "length_before"]);
          c.value.edits.forEach((e) => expect(Object.keys(e).sort()).toEqual(RECORD_KEYS.DrawingEdit));
          return c.kind;
        case "text":
          expect(Object.keys(c.value)).toEqual(["text"]);
          return c.kind;
        default:
          return assertNever(c);
      }
    };
    const gestures = fixture["DrawingGesture"] as DrawingGesture[];
    expect(new Set(gestures.map((g) => tool(g.tool)))).toEqual(new Set(["select", "rect", "ellipse", "line", "arrow", "text", "engine"]));
    expect(new Set(gestures.flatMap((g) => (g.inputs ?? []).map(input)))).toEqual(new Set(["key", "text", "ime"]));
    expect(new Set((fixture["DrawingInput"] as DrawingInput[]).map(input))).toEqual(new Set(["key", "text", "ime"]));
    expect(new Set(gestures.map((g) => phase(g.phase)))).toEqual(new Set(["preview", "commit", "cancel"]));
    const kinds = gestures.flatMap((g) => g.events.map((e) => pointer(e.kind)));
    expect(new Set(kinds)).toEqual(new Set(["down", "drag", "up", "move", "double_click"]));
    for (const g of gestures) {
      for (const key of Object.keys(g.snap)) expect(PARTIAL_RECORD_KEYS.DrawingSnap!.all).toContain(key);
      for (const key of PARTIAL_RECORD_KEYS.DrawingSnap!.required) expect(Object.keys(g.snap)).toContain(key);
      if (g.style !== null) expect(Object.keys(g.style).sort()).toEqual(RECORD_KEYS.DrawingStyle);
      for (const e of g.events) expect(Object.keys(e).sort()).toEqual(RECORD_KEYS.DrawingPointer);
      if (g.frame !== null) expect(Object.keys(g.frame).sort()).toEqual(RECORD_KEYS.DrawingFrame);
    }
    expect(gestures.some((g) => g.frame !== null)).toBe(true);
    const opened = fixture["DrawingOpen"] as DrawingOpen[];
    expect(new Set(opened.flatMap((o) => o.losses.map((l) => loss(l.kind))))).toEqual(
      new Set(["unmapped", "approximated", "unsupported"]),
    );
    const outcomes = fixture["DrawingOutcome"] as DrawingOutcome[];
    expect(new Set(outcomes.flatMap((o) => (o.refused === null ? [] : [refusal(o.refused)])))).toEqual(
      new Set([
        "stale", "unmapped", "empty", "unsupported", "too_large", "closed", "not_ready", "locked", "hidden",
        "no_memory", "no_preview", "unknown_tool",
      ]),
    );
    const previews = outcomes.flatMap((o) => (o.preview === null ? [] : [o.preview]));
    expect(previews.length).toBeGreaterThan(0);
    for (const p of previews) {
      expect(Object.keys(p).sort()).toEqual(RECORD_KEYS.DrawingPreview);
      if (p.matrix !== null) expect(p.matrix.length).toBe(6);
      if (p.marquee !== null) expect(p.marquee.length).toBe(4);
    }
    expect(previews.some((p) => p.matrix !== null && p.marquee !== null)).toBe(true);
    const segni = [
      ...(fixture["DrawingOverlay"] as DrawingOverlay[]),
      ...previews.flatMap((p) => p.overlays ?? []),
    ];
    expect(new Set(segni.map(overlay))).toEqual(
      new Set(["marquee", "path", "line", "anchor", "curve_point", "handle", "label", "measure", "distance", "highlight", "swatch", "grid_line"]),
    );
    expect(previews.some((p) => (p.overlays ?? []).length > 0)).toBe(true);
    const roles = segni.flatMap((o) => ("role" in o ? [role(o.role)] : []));
    expect(new Set(roles)).toEqual(new Set(["selection", "guide", "preview", "measure", "perspective"]));
    expect(outcomes.some((o) => o.state != null && o.reading != null)).toBe(true);
    const infos = fixture["DrawingCommandInfo"] as DrawingCommandInfo[];
    const reasons = [
      ...(fixture["DrawingDisabledReason"] as DrawingDisabledReason[]),
      ...infos.flatMap((i) => (i.disabled_reason == null ? [] : [i.disabled_reason])),
    ];
    expect(new Set(reasons.map(reason))).toEqual(
      new Set(["no_selection", "needs_path", "needs_text", "needs_group", "needs_two", "needs_anchors", "fub_ink", "read_only", "unmapped", "other"]),
    );
    const requests = fixture["DrawingCommandRequest"] as DrawingCommandRequest[];
    expect(requests.some((r) => r.preview === true)).toBe(true);
    expect(new Set(requests.map((r) => r.id))).toContain(DRAWING_COMMAND_TOOL_OPTION);
    expect(new Set(requests.map((r) => r.id))).toContain(DRAWING_COMMAND_TOOL_STATE);
    expect(new Set(requests.map((r) => r.id))).toContain(DRAWING_COMMAND_FAMILY_PREPARE);
    expect(DRAWING_FAMILIES).toHaveLength(26);
    for (const r of requests.filter((each) => each.id === DRAWING_COMMAND_FAMILY_PREPARE)) {
      expect(DRAWING_FAMILIES).toContain((r.value as { famiglia: string }).famiglia);
    }
    expect(outcomes.some((o) => typeof o.ops === "string")).toBe(true);
    const frames = outcomes.flatMap((o) => (o.frame === null ? [] : [o.frame]));
    expect(frames.length).toBeGreaterThan(0);
    for (const f of frames) {
      expect(Object.keys(f).sort()).toEqual(RECORD_KEYS.DrawingFrame);
      expect([f.matrix.length, f.bounds.length, f.geometry.length]).toEqual([6, 4, 4]);
    }
    const syncs = fixture["DrawingSync"] as DrawingSync[];
    expect(new Set(syncs.map((s) => change(s.change)))).toEqual(new Set(["edits", "text"]));
  });

  it("i valori della griglia sui byte hanno ogni forma del tipo TS", () => {
    const touch = (value: GridValue): string => {
      switch (value.kind) {
        case "blank":
          return "blank";
        case "number":
          return typeof value.value;
        case "text":
        case "error":
          return typeof value.value;
        case "boolean":
          return typeof value.value;
        default:
          return assertNever(value);
      }
    };
    const cells = fixture["GridBytesCell"] as GridBytesCell[];
    expect(new Set(cells.map((cell) => cell.value.kind))).toEqual(
      new Set(["blank", "number", "text", "boolean", "error"]),
    );
    expect(cells.map((cell) => touch(cell.value))).toEqual([
      "blank",
      "number",
      "string",
      "boolean",
      "string",
    ]);
  });

  // Le forme dentro una finestra non hanno un campione loro: si leggono dalla
  // finestra del campione, che il test di Rust riempie di ogni segno.
  it("la finestra porta stili, segni, unioni e vista con le chiavi del tipo TS", () => {
    const sorted = (keys: string[]) => [...keys].sort();
    const window = (fixture["GridBytesWindow"] as GridBytesWindow[])[0]!;
    const styleKeys = RECORD_KEYS["GridCellStyle"]!;
    expect(window.styles.length).toBeGreaterThan(1);
    for (const style of window.styles) {
      expect(Object.keys(style).sort()).toEqual(styleKeys);
      expect(Object.keys(style.borders).sort())
        .toEqual(sorted(keysOf<GridBorders>({ top: true, right: true, bottom: true, left: true, diagonal_down: true, diagonal_up: true })));
    }
    const sides = window.styles.flatMap((style) => Object.values(style.borders).filter((side): side is GridBorder => side !== null));
    expect(sides.length).toBeGreaterThan(0);
    for (const side of sides) expect(Object.keys(side).sort()).toEqual(sorted(keysOf<GridBorder>({ style: true, color: true })));
    const marks = <T,>(pick: (cell: GridBytesCell) => T | null): T[] =>
      window.cells.map(pick).filter((mark): mark is T => mark !== null);
    const one = <T extends object>(found: T[], spec: Record<keyof T, true>) => {
      expect(found.length, "il campione ha il segno").toBeGreaterThan(0);
      for (const mark of found) expect(Object.keys(mark).sort()).toEqual(sorted(keysOf<T>(spec)));
    };
    one<GridDataBar>(marks((cell) => cell.data_bar), { fraction: true, color: true, gradient: true });
    one<GridIcon>(marks((cell) => cell.icon), { set: true, index: true });
    const comments = marks((cell) => cell.comment);
    one<GridComment>(comments, { author: true, text: true, threaded: true, resolved: true, replies: true });
    one<GridCommentReply>(comments.flatMap((comment) => comment.replies), { author: true, text: true });
    one<GridLink>(marks((cell) => cell.link), { target: true, tooltip: true, external: true });
    one<GridMerge>(window.merges, { row: true, column: true, rows: true, columns: true });
    one<GridSheetView>([window.view], {
      frozen_rows: true,
      frozen_columns: true,
      gridlines: true,
      headings: true,
      zoom: true,
      right_to_left: true,
      mode: true,
      formulas: true,
      protected: true,
      print_gridlines: true,
      print_headings: true,
    });
    one<GridTable>(window.tables, {
      name: true,
      row: true,
      column: true,
      rows: true,
      columns: true,
      header_row: true,
      totals_row: true,
      banded_rows: true,
      banded_columns: true,
      first_column: true,
      last_column: true,
      filter_button: true,
      style: true,
    });
    one<GridObject>(window.objects, {
      kind: true,
      id: true,
      row: true,
      column: true,
      dx: true,
      dy: true,
      width: true,
      height: true,
      alt: true,
      svg: true,
      media: true,
      shape: true,
      missing: true,
    });
    one<GridMedia>(window.objects.flatMap((object) => (object.media ? [object.media] : [])), { mime: true, key: true, data: true });
    one<GridShape>(window.objects.flatMap((object) => (object.shape ? [object.shape] : [])), {
      kind: true,
      fill: true,
      line: true,
      text: true,
      font: true,
      font_size: true,
      bold: true,
      italic: true,
      text_color: true,
      align: true,
      anchor: true,
      right_to_left: true,
    });
    const session = (fixture["GridBytesSession"] as GridBytesSession[])[0]!;
    one<GridBook>([session.book], { theme_colors: true, names: true, calculation: true, protected: true, font: true, font_size: true });
    expect(session.book.theme_colors).toHaveLength(GRID_THEME_COLORS);
  });

  it("i record hanno esattamente le chiavi del tipo TS", () => {
    for (const [type, keys] of Object.entries(RECORD_KEYS)) {
      for (const sample of fixture[type]) {
        expect(Object.keys(sample as object).sort()).toEqual(keys);
      }
    }
    for (const [type, { all, required }] of Object.entries(PARTIAL_RECORD_KEYS)) {
      for (const sample of fixture[type]) {
        const keys = Object.keys(sample as object);
        for (const key of keys) expect(all, `${type}.${key} non è nel mirror`).toContain(key);
        for (const key of required) expect(keys, `${type}.${key} manca`).toContain(key);
      }
    }
    for (const [type, keys] of Object.entries(APP_RECORD_KEYS)) {
      for (const sample of appFixture[type]) {
        expect(Object.keys(sample as object).sort()).toEqual(keys);
      }
    }
    for (const [type, { all, required }] of Object.entries(APP_OPTIONAL_KEYS)) {
      for (const sample of appFixture[type]) {
        const keys = Object.keys(sample as object);
        for (const key of keys) expect(all, `${type}.${key} not in TS mirror`).toContain(key);
        for (const key of required) expect(keys, `${type}.${key} missing`).toContain(key);
      }
    }
  });

  it("le unioni della pagina «Componenti» hanno un ramo TS per ogni variante Rust", () => {
    type ActionOf<T extends ComponentAction["azione"]> = Extract<ComponentAction, { azione: T }>;
    type RefusalOf<T extends ComponentRefusal["rifiuto"]> = Extract<ComponentRefusal, { rifiuto: T }>;
    // Rust scrive l'azione con tutti i campi, anche quelli col default.
    const actions: { [T in ComponentAction["azione"]]: string[] } = {
      accendi: keysOf<ActionOf<"accendi">>({ azione: true, id: true }),
      spegni: keysOf<Required<ActionOf<"spegni">>>({ azione: true, id: true, anche_questi: true, orfani: true }),
      rispondi: keysOf<Required<ActionOf<"rispondi">>>({ azione: true, orfani: true, ids: true }),
      profilo: keysOf<ActionOf<"profilo">>({ azione: true, nome: true }),
    };
    const refusals: { [T in ComponentRefusal["rifiuto"]]: string[] } = {
      sconosciuto: keysOf<RefusalOf<"sconosciuto">>({ rifiuto: true, id: true }),
      nucleo: keysOf<RefusalOf<"nucleo">>({ rifiuto: true, id: true }),
      richiesto: keysOf<RefusalOf<"richiesto">>({ rifiuto: true, id: true, da: true }),
      profilo_sconosciuto: keysOf<RefusalOf<"profilo_sconosciuto">>({ rifiuto: true, nome: true }),
      profilo_piu_avanti: keysOf<RefusalOf<"profilo_piu_avanti">>({ rifiuto: true, nome: true, arriva_con: true }),
    };
    const sampleActions = appFixture.ComponentAction as ComponentAction[];
    for (const action of sampleActions) expect(Object.keys(action).sort()).toEqual(actions[action.azione]);
    expect(new Set(sampleActions.map((action) => action.azione))).toEqual(new Set(Object.keys(actions)));
    const sampleRefusals = appFixture.ComponentRefusal as ComponentRefusal[];
    for (const refusal of sampleRefusals) expect(Object.keys(refusal).sort()).toEqual(refusals[refusal.rifiuto]);
    expect(new Set(sampleRefusals.map((refusal) => refusal.rifiuto))).toEqual(new Set(Object.keys(refusals)));

    // La risposta di `components_apply`: il tag `risposta` più le chiavi del ramo.
    const outcome = keysOf<ComponentOutcome>({
      azione: true, effetto: true, scritture: true, chiavi: true, stato: true, applicato: true, avvisi: true,
    });
    const keysOfApplied = (applied: ComponentsApplied): string[] =>
      applied.risposta === "esito"
        ? [...outcome, "risposta"].sort()
        : [...refusals[applied.rifiuto], "risposta"].sort();
    const applied = appFixture.ComponentsApplied as ComponentsApplied[];
    for (const sample of applied) expect(Object.keys(sample).sort()).toEqual(keysOfApplied(sample));
    expect(new Set(applied.map((sample) => sample.risposta))).toEqual(new Set(["esito", "rifiuto"]));

    const whys: ComponentWhy[] = ["Nucleo", "Scelto", { RichiestoDa: ["fub.lavagna", "fub.pdf"] }, "InAttesa", "Spento", "Sconosciuto"];
    expect(appFixture.ComponentWhy).toEqual(whys);
    const orphans: ComponentOrphans[] = ["chiedi", "togli", "tieni"];
    expect(appFixture.ComponentOrphans).toEqual(orphans);

    // Lo scenario dei fake è fatto degli stessi tipi: ogni mappa e ogni
    // risposta registrata dall'host vero ha le chiavi del mirror.
    expect(Object.keys(COMPONENT_SCENARIO).sort()).toEqual(["mappe", "partenze", "profilo", "scelte", "senza_vault"]);
    for (const map of COMPONENT_SCENARIO.mappe) {
      expect(Object.keys(map).sort()).toEqual(APP_RECORD_KEYS.ComponentsMap);
      for (const group of map.gruppi) expect(Object.keys(group).sort()).toEqual(APP_RECORD_KEYS.ComponentGroup);
      for (const row of map.righe) expect(Object.keys(row).sort()).toEqual(APP_RECORD_KEYS.ComponentRow);
      for (const profile of map.profili) expect(Object.keys(profile).sort()).toEqual(APP_RECORD_KEYS.ComponentProfile);
    }
    const choiceKeys = keysOf<(typeof COMPONENT_SCENARIO.scelte)[number]>({
      prima: true, azione: true, apply: true, risposta: true, dopo: true, eventi: true,
    });
    for (const choice of COMPONENT_SCENARIO.scelte) {
      expect(Object.keys(choice).sort()).toEqual(choiceKeys);
      expect(Object.keys(choice.azione).sort()).toEqual(actions[choice.azione.azione]);
      expect(Object.keys(choice.risposta).sort()).toEqual(keysOfApplied(choice.risposta));
      // Gli eventi sono quelli che la shell sa leggere: chiavi scritte e
      // rimontaggio.
      for (const event of choice.eventi) {
        expect(["setting_changed", "vault_closed", "vault_opened"]).toContain(event.type);
      }
    }
    for (const start of Object.values(COMPONENT_SCENARIO.partenze)) {
      expect(COMPONENT_SCENARIO.mappe[start]).toBeDefined();
    }
  });

  it("i caratteri del manifest di un tema hanno la forma del mirror", () => {
    const manifests = [
      ...(appFixture.ThemeInfo as ThemeInfo[]),
      ...(appFixture.ThemePayload as ThemePayload[]),
    ].map((sample) => sample.manifest);
    const fonts = manifests.flatMap((manifest) => manifest.fonts ?? []);
    expect(fonts.length, "il campione porta un carattere").toBeGreaterThan(0);
    const keys = keysOf<ThemeFont>({ family: true, file: true, weight: true, style: true }).sort();
    for (const font of fonts) {
      expect(Object.keys(font).sort()).toEqual(keys);
      expect(["normal", "italic"]).toContain(font.style);
      expect(typeof font.weight).toBe("number");
    }
  });

  it("il set di icone del manifest di un tema è il nome di un file, come nel mirror", () => {
    const manifests = [
      ...(appFixture.ThemeInfo as ThemeInfo[]),
      ...(appFixture.ThemePayload as ThemePayload[]),
    ].map((sample) => sample.manifest);
    const sets = manifests.flatMap((manifest) => (manifest.icons === undefined ? [] : [manifest.icons]));
    expect(sets.length, "il campione porta un set di icone").toBeGreaterThan(0);
    for (const file of sets) {
      expect(typeof file).toBe("string");
      expect(themeIconsFileHolds(file), file).toBe(true);
    }
  });

  it("il controllo di una cartella di tema porta i suoi tre esiti e ogni motivo di rifiuto", () => {
    const samples = appFixture.ThemeFolderCheck as ThemeFolderCheck[];
    const fields: Record<ThemeFolderCheck["outcome"], string[]> = {
      cancelled: keysOf<Extract<ThemeFolderCheck, { outcome: "cancelled" }>>({ outcome: true }),
      ready: keysOf<Extract<ThemeFolderCheck, { outcome: "ready" }>>({
        outcome: true, folder: true, manifest: true, skin: true, assets: true, lights: true, digest: true,
      }),
      refused: keysOf<Extract<ThemeFolderCheck, { outcome: "refused" }>>({ outcome: true, folder: true, refusal: true }),
    };
    const lightKeys = keysOf<ThemeFolderLight>({ light: true, sheet: true, named: true });
    const refusalFields: Record<ThemeFolderRefusal["reason"], string[]> = {
      not_a_theme: ["reason"],
      engine: keysOf<Extract<ThemeFolderRefusal, { reason: "engine" }>>({ reason: true, declared: true }),
      permissions: ["reason"],
      invalid_id: keysOf<Extract<ThemeFolderRefusal, { reason: "invalid_id" }>>({ reason: true, id: true }),
      series: ["reason"],
      traversal: keysOf<Extract<ThemeFolderRefusal, { reason: "traversal" }>>({ reason: true, path: true }),
      catalog_state: keysOf<Extract<ThemeFolderRefusal, { reason: "catalog_state" }>>({ reason: true, file: true }),
      malformed: keysOf<Extract<ThemeFolderRefusal, { reason: "malformed" }>>({ reason: true, detail: true }),
    };
    const reasons = new Set<string>();
    for (const sample of samples) {
      switch (sample.outcome) {
        case "cancelled":
          break;
        case "ready":
          expect(sample.digest).toMatch(/^sha256:[0-9a-f]{64}$/);
          expect(sample.skin === null || typeof sample.skin === "string").toBe(true);
          for (const bytes of Object.values(sample.assets)) expect(Array.isArray(bytes)).toBe(true);
          for (const light of sample.lights) {
            expect(Object.keys(light).sort()).toEqual(lightKeys);
            for (const name of light.named) expect(typeof name).toBe("string");
          }
          break;
        case "refused":
          reasons.add(sample.refusal.reason);
          expect(Object.keys(sample.refusal).sort()).toEqual(refusalFields[sample.refusal.reason]);
          break;
        default:
          assertNever(sample);
      }
      expect(Object.keys(sample).sort()).toEqual(fields[sample.outcome]);
    }
    expect(new Set(samples.map((sample) => sample.outcome))).toEqual(new Set(Object.keys(fields)));
    expect(reasons).toEqual(new Set(Object.keys(refusalFields)));
  });

  it("l'installazione da cartella porta i suoi esiti, ognuno coi suoi campi", () => {
    const samples = appFixture.ThemeFolderInstall as ThemeFolderInstall[];
    const fields: Record<ThemeFolderInstall["outcome"], string[]> = {
      installed: keysOf<Extract<ThemeFolderInstall, { outcome: "installed" }>>({
        outcome: true, id: true, name: true, version: true, replaced: true,
      }),
      collision: keysOf<Extract<ThemeFolderInstall, { outcome: "collision" }>>({
        outcome: true, id: true, name: true, version: true, installed_version: true,
      }),
      revoked: keysOf<Extract<ThemeFolderInstall, { outcome: "revoked" }>>({
        outcome: true, id: true, name: true, version: true,
      }),
      blocked: keysOf<Extract<ThemeFolderInstall, { outcome: "blocked" }>>({
        outcome: true, why: true, path: true, installed: true,
      }),
      unreadable: keysOf<Extract<ThemeFolderInstall, { outcome: "unreadable" }>>({ outcome: true, side: true, error: true }),
      replace_failed: keysOf<Extract<ThemeFolderInstall, { outcome: "replace_failed" }>>({
        outcome: true, id: true, name: true, version: true, kept: true, error: true,
      }),
      refused: keysOf<Extract<ThemeFolderInstall, { outcome: "refused" }>>({ outcome: true, refusal: true }),
      changed: keysOf<Extract<ThemeFolderInstall, { outcome: "changed" }>>({ outcome: true }),
      unchecked: keysOf<Extract<ThemeFolderInstall, { outcome: "unchecked" }>>({ outcome: true }),
      failed: keysOf<Extract<ThemeFolderInstall, { outcome: "failed" }>>({ outcome: true, cause: true, error: true }),
    };
    const causes: Record<DiskCause, true> = { full: true, denied: true, other: true };
    const seenCauses = new Set<string>();
    const blocks: Record<ThemeBlock, true> = { pointer: true, link: true, layout: true };
    const seenBlocks = new Set<string>();
    const sides: Record<ThemeSide, true> = { folder: true, themes: true };
    const seenSides = new Set<string>();
    for (const sample of samples) {
      switch (sample.outcome) {
        case "installed":
          expect(typeof sample.replaced).toBe("boolean");
          break;
        case "collision":
          expect(sample.installed_version === null || typeof sample.installed_version === "string").toBe(true);
          break;
        case "revoked":
          break;
        case "blocked":
          expect(blocks[sample.why]).toBe(true);
          seenBlocks.add(sample.why);
          expect(typeof sample.path).toBe("string");
          expect(typeof sample.installed).toBe("boolean");
          break;
        case "unreadable":
          expect(sides[sample.side]).toBe(true);
          seenSides.add(sample.side);
          touchPluginErrorKind(sample.error.kind);
          break;
        case "replace_failed":
          // Un nome dentro la cartella dei temi, non un percorso.
          expect(sample.kept).toMatch(/^\.tmp-old-[^/\\]+$/);
          touchPluginErrorKind(sample.error.kind);
          expect(Object.keys(sample.error).sort()).toEqual(RECORD_KEYS.PluginError);
          break;
        case "refused":
          expect(typeof sample.refusal.reason).toBe("string");
          break;
        case "changed":
        case "unchecked":
          break;
        case "failed":
          expect(causes[sample.cause]).toBe(true);
          seenCauses.add(sample.cause);
          touchPluginErrorKind(sample.error.kind);
          break;
        default:
          assertNever(sample);
      }
      expect(Object.keys(sample).sort()).toEqual(fields[sample.outcome]);
    }
    expect(new Set(samples.map((sample) => sample.outcome))).toEqual(new Set(Object.keys(fields)));
    expect(seenCauses).toEqual(new Set(Object.keys(causes)));
    expect(seenBlocks).toEqual(new Set(Object.keys(blocks)));
    expect(seenSides).toEqual(new Set(Object.keys(sides)));
  });

  it("il tema collegato porta i suoi stati, e il collegamento i suoi esiti", () => {
    const links = appFixture.ThemeLink as ThemeLink[];
    const base = { folder: true, id: true, name: true, state: true, changed: true, watched: true } as const;
    const fields: Record<ThemeLink["state"], string[]> = {
      ready: keysOf<Extract<ThemeLink, { state: "ready" }>>(base),
      missing: keysOf<Extract<ThemeLink, { state: "missing" }>>(base),
      refused: keysOf<Extract<ThemeLink, { state: "refused" }>>({ ...base, refusal: true }),
      collision: keysOf<Extract<ThemeLink, { state: "collision" }>>(base),
      unreadable: keysOf<Extract<ThemeLink, { state: "unreadable" }>>({ ...base, error: true }),
    };
    for (const link of links) {
      expect(Object.keys(link).sort()).toEqual(fields[link.state]);
      expect(typeof link.folder).toBe("string");
      expect(link.id === null || typeof link.id === "string").toBe(true);
      expect(link.name === null || typeof link.name === "string").toBe(true);
      expect(link.changed.every((file) => typeof file === "string")).toBe(true);
    }
    expect(new Set(links.map((link) => link.state))).toEqual(new Set(Object.keys(fields)));

    const outcomes = appFixture.ThemeFolderLink as ThemeFolderLink[];
    const outcomeFields: Record<ThemeFolderLink["outcome"], string[]> = {
      cancelled: keysOf<Extract<ThemeFolderLink, { outcome: "cancelled" }>>({ outcome: true }),
      linked: keysOf<Extract<ThemeFolderLink, { outcome: "linked" }>>({ outcome: true, link: true }),
      refused: keysOf<Extract<ThemeFolderLink, { outcome: "refused" }>>({ outcome: true, link: true }),
    };
    for (const outcome of outcomes) expect(Object.keys(outcome).sort()).toEqual(outcomeFields[outcome.outcome]);
    expect(new Set(outcomes.map((outcome) => outcome.outcome))).toEqual(new Set(Object.keys(outcomeFields)));
  });

  it("«Apri con» porta i tre modi di consegna e le tre righe del menu", () => {
    const opened = appFixture.OpenedWith as OpenedWith[];
    for (const { how } of opened) touchOpenHow(how);
    expect(new Set(opened.map(({ how }) => how))).toEqual(
      new Set<OpenHow>(["forwarded", "in_running", "new_process"]),
    );
    const editors = appFixture.ExternalEditor as ExternalEditor[];
    for (const editor of editors) {
      expect(typeof editor.installed).toBe("boolean");
      expect(typeof editor.running).toBe("boolean");
      for (const extension of editor.opens) expect(extension).toMatch(/^[a-z0-9]+$/);
    }
    expect(editors.map(({ installed, running }) => [installed, running])).toEqual(
      expect.arrayContaining([[true, false], [false, false], [true, true]]),
    );
  });

  it("il supporto serializzato conserva azioni, versioni future e campi sensibili tipizzati", () => {
    for (const kind of appFixture.ConfigFileKind as ConfigFileKind[]) touchConfigFileKind(kind);
    for (const action of appFixture.RecoverAction as RecoverAction[]) touchRecoverAction(action);
    const fields: Record<ConfigStatus["kind"], string[]> = {
      healthy: keysOf<Extract<ConfigStatus, { kind: "healthy" }>>({ kind: true }),
      missing: keysOf<Extract<ConfigStatus, { kind: "missing" }>>({ kind: true }),
      unreadable: keysOf<Extract<ConfigStatus, { kind: "unreadable" }>>({
        kind: true, reason: true,
      }),
      future_version: keysOf<Extract<ConfigStatus, { kind: "future_version" }>>({
        kind: true, found: true, supported: true,
      }),
    };
    const statuses = appFixture.ConfigStatus as ConfigStatus[];
    for (const status of statuses) {
      touchConfigStatus(status);
      expect(Object.keys(status).sort()).toEqual(fields[status.kind]);
    }
    expect(new Set(statuses.map(status => status.kind))).toEqual(new Set(Object.keys(fields)));
    const future = statuses.find(status => status.kind === "future_version");
    expect(future?.kind).toBe("future_version");
    if (future?.kind === "future_version") {
      expect(future.found).toBe("9007199254740993");
      expect(BigInt(future.found)).toBeGreaterThan(BigInt(Number.MAX_SAFE_INTEGER));
    }
    for (const sample of appFixture.SupportPreview as SupportPreview[]) {
      expect(sample.vault?.startup_diagnostics.every(summary =>
        summary.kind === "cancelled" && summary.help === "help.cancelled"
          && Object.keys(summary).sort().join(",") === "help,kind",
      )).toBe(true);
      expect(sample.machine.settings_keys.every(key => typeof key === "string")).toBe(true);
    }
  });

  it("ogni specie di impostazione prodotta da Rust è disegnabile dal pannello", () => {
    // Il form lo **genera questa shell** dallo schema (§11.1): una specie che
    // Rust sa dichiarare e che di qua non ha un ramo sarebbe una riga che il
    // pannello salta in silenzio — cioè un'impostazione che esiste e che
    // l'utente non può toccare.
    const specs = fixture.SettingSpec as SettingEntry["spec"][];
    for (const spec of specs) touchSettingKind(spec.kind);
    const kinds = new Set(specs.map((s) => s.kind.kind));
    expect(kinds.size, "manca un campione per specie").toBe(5);

    // E le tre provenienze, che sono ciò da cui il pannello decide se mostrare
    // «azzera»: senza tutte e tre, il ramo che conta non lo esercita nessuno.
    const entries = fixture.SettingEntry as SettingEntry[];
    expect(new Set(entries.map((e) => e.source))).toEqual(
      new Set(["default", "machine", "vault"]),
    );
    // Il valore è NUDO: un booleano, non `{kind, value}`.
    const toggle = entries.find((e) => e.spec.kind.kind === "toggle");
    expect(typeof toggle!.value).toBe("boolean");
  });

  it("ogni modalità prodotta da Rust è una modalità del mirror", () => {
    // Un `enum` non ha un discriminante da esaurire con uno switch: la prova è
    // che ogni valore che Rust serializza sia assegnabile al tipo TS, e che il
    // tipo TS non abbia valori in più (l'array qui sotto li elenca tutti).
    const modes: PaneMode[] = ["source", "live_preview", "reading"];
    for (const c of fixture.ViewContext as ViewContext[]) {
      expect(modes).toContain(c.mode);
    }
    // La regola dello span, dove la decisione 0093 l'ha messa: il testo c'è
    // sempre, le coordinate ci sono per tutte o per nessuna. Il campione col
    // buffer sporco è un insieme `floating`, e lì uno `span` non è nemmeno
    // esprimibile.
    const dirtyContext = (fixture.ViewContext as ViewContext[]).find(
      (c) => c.selections !== null && c.selections.kind === "floating",
    );
    expect(dirtyContext, "manca il campione col buffer sporco").toBeTruthy();
    const floatingSelections = dirtyContext!.selections as { kind: "floating"; value: FloatingSelections };
    expect(typeof floatingSelections.value.primary.text).toBe("string");
    // E il campione con più cursori: la primaria è un campo, le altre una
    // lista, e la primaria non è la prima per posizione.
    const multipleContext = (fixture.ViewContext as ViewContext[]).find(
      (c) => c.selections?.kind === "anchored" && c.selections.value.secondary.length > 1,
    );
    expect(multipleContext, "manca il campione con più cursori").toBeTruthy();
    const anchoredSelections = multipleContext!.selections as { kind: "anchored"; value: AnchoredSelections };
    expect(anchoredSelections.value.primary.span.start).toBeGreaterThan(
      anchoredSelections.value.secondary[0].span.start,
    );
  });

  it("ogni giorno e ogni clockCycleso prodotti da Rust sono del mirror", () => {
    // Come per `PaneMode`: due enum senza discriminante da esaurire, quindi la
    // prova è che ciò che Rust serializza sia assegnabile al tipo TS e che il
    // tipo TS non abbia valori in più.
    const weekdays: Weekday[] = [
      "monday",
      "tuesday",
      "wednesday",
      "thursday",
      "friday",
      "saturday",
      "sunday",
    ];
    const clockCycles: HourCycle[] = ["h23", "h12"];
    for (const l of fixture.Locale as Locale[]) {
      expect(weekdays).toContain(l.first_day_of_week);
      expect(clockCycles).toContain(l.hour_cycle);
      expect(typeof l.utc_offset_minutes).toBe("number");
    }
    // Il campione che un campo in ore avrebbe reso inesprimibile: il contratto
    // conta i minuti perché i fusi a mezz'ora e a tre quarti d'ora esistono.
    const split = (fixture.Locale as Locale[]).find(
      (l) => l.utc_offset_minutes % 60 !== 0,
    );
    expect(split, "manca il campione col fuso non a ore intere").toBeTruthy();
  });

  it("ogni evento e ogni messaggio della sessione live sono del mirror, in tutte e due le direzioni", () => {
    const events = appFixture.LiveEvent as LiveEvent[];
    for (const event of events) touchLiveEvent(event);
    expect([...new Set(events.map((event) => event.t))].sort()).toEqual(Object.keys(LIVE_EVENT_KEYS).sort());

    const messages = appFixture.ShellMessage as LiveShellMessage[];
    for (const message of messages) touchLiveShellMessage(message);
    expect([...new Set(messages.map((message) => message.t))].sort()).toEqual(Object.keys(LIVE_MESSAGE_KEYS).sort());

    // I motivi: ogni stringa che Rust sa dire, e solo quelle.
    const leaves = (appFixture.LeaveReason as LiveLeaveReason[]).map(touchLiveLeaveReason);
    expect(new Set(leaves).size).toBe(7);
    for (const reason of appFixture.ReleaseReason as LiveReleaseReason[]) touchLiveReleaseReason(reason);
    expect(appFixture.ReleaseReason).toHaveLength(2);
    for (const reason of appFixture.EndReason as LiveEndReason[]) touchLiveEndReason(reason);
    expect(appFixture.EndReason).toHaveLength(4);
    for (const reason of appFixture.NackReason as LiveNackReason[]) touchLiveNackReason(reason);
    expect(appFixture.NackReason).toHaveLength(11);
  });

  it("la richiesta e lo stato della sessione live portano i contatori come stringhe", () => {
    for (const start of appFixture.LiveStart as LiveStart[]) {
      expectKeys(start.document, ["id", "title"]);
      expectKeys(start.snapshot, ["seq", "text"]);
      expectCounter(start.snapshot.seq);
    }
    for (const started of appFixture.LiveStarted as LiveStarted[]) {
      expectKeys(started.session, APP_RECORD_KEYS.SessionInfo!);
      expectKeys(started.pairing, APP_RECORD_KEYS.Pairing!);
      for (const address of started.addresses) expectKeys(address, APP_RECORD_KEYS.LiveAddress!);
    }
    const statuses = appFixture.LiveStatus as LiveStatus[];
    for (const status of statuses) {
      expectCounter(status.seq);
      for (const value of Object.values(status.stats)) expectCounter(value);
      for (const commit of status.pending) {
        expectCounter(commit.writer);
        expectCounter(commit.c);
      }
      if (status.writer) {
        expectKeys(status.writer, APP_RECORD_KEYS.WriterStatus!);
        expectCounter(status.writer.writer);
        expectCounter(status.writer.lastC);
      }
    }
    // Senza scrittore il campo c'è, e vale `null`.
    expect(statuses.some((status) => status.writer === null), "manca lo stato senza scrittore").toBe(true);
    for (const writer of appFixture.WriterStatus as LiveWriterStatus[]) {
      expectKeys(writer.device, LIVE_DEVICE_KEYS);
      expectKeys(writer.caps, LIVE_CAPS_KEYS);
    }
  });

  it("gli u64 identità/impronta attraversano l'IPC come stringhe", () => {
    // La regola di confine (fub_abi::ipc): oltre 2^53 un number JS perde
    // bit in silenzio. Il campione Rust usa u64::MAX apposta.
    for (const sample of fixture.VersionRef as VersionRef[]) {
      expect(typeof sample.hash).toBe("string");
      expect(typeof sample.ts).toBe("number");
    }
    for (const e of fixture.KernelEvent as KernelEvent[]) {
      if (e.type === "job_done") expect(typeof e.id).toBe("string");
      if (e.type === "batch_ended") expect(typeof e.batch).toBe("string");
    }
    // Le revisioni del disegno sono `u64`: il campione Rust è oltre 2^53.
    for (const type of ["DrawingOpen", "DrawingSync", "DrawingSynced", "DrawingGesture", "DrawingOutcome", "DrawingCommandRequest"]) {
      for (const sample of fixture[type] as { revision: unknown }[]) {
        expect(typeof sample.revision, `${type}.revision`).toBe("string");
        expect(BigInt(sample.revision as string) > BigInt(Number.MAX_SAFE_INTEGER)).toBe(true);
      }
    }
  });
});
