// La cucitura verso il backend Rust: wrapper tipizzati sui comandi e sul canale
// eventi dell'IPC. I tipi del contratto plugin stanno in `contract.ts`;
// i record di supporto macchina sono qui, accanto ai comandi locali dell'app.
//
// Questo modulo e `dialog.ts` sono gli unici della shell autorizzati a
// importare `@tauri-apps` (§1.3), e il test `no-tauri-outside-host.test.ts`
// lo verifica leggendo i sorgenti: un `import` di troppo altrove è rosso, non
// una svista che si scopre il giorno del port su PWA o mobile.
import { Channel, convertFileSrc, invoke, isTauri } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type {
  BundleInfo,
  ComponentAction,
  ComponentsApplied,
  ComponentsMap,
  InstalledPluginInfo,
  CommandOutcome,
  CommandSpec,
  DocumentSource,
  DocumentWindowEvent,
  DocumentWindowListed,
  DocumentWindowRequest,
  FieldValue,
  DrawingCommandInfo,
  DrawingCommandRequest,
  DrawingGesture,
  DrawingOpen,
  DrawingOutcome,
  DrawingSync,
  DrawingSynced,
  GridApplyRequest,
  GridBytesSession,
  GridBytesWindow,
  GridCommandOutcome,
  GridCommandRequest,
  GridCommandState,
  GridSelection,
  GridCommit,
  GridSurfaceSpec,
  GridWindowRequest,
  IndexQuery,
  IndexResult,
  InvokeMode,
  KernelNotice,
  ResourceDescriptor,
  ResourceWriteOptions,
  Locale,
  PluginError,
  SettingValue,
  ThemeFolderCheck,
  ThemeFolderInstall,
  ThemeFolderLink,
  ThemeInfo,
  ThemeLink,
  ThemeLight,
  ThemePayload,
  KnownVault,
  LiveEndReason,
  LiveEvent,
  LivePairing,
  LiveShellMessage,
  LiveStart,
  LiveStarted,
  LiveStatus,
  LiveStopReport,
  UiNode,
  UndoStep,
  VaultInfo,
  ViewContext,
  ViewSpec,
  ViewUpdate,
  ViewerAction,
  ViewerEvent,
  WriteBase,
  SettingScope,
  CatalogEntry,
} from "./contract";
import { openViewer, ReuseSupport, saveViewer, writeResource } from "../editors/media/transport";
import { readCraftPreview, type CraftPreview, type CraftPreviewSize } from "./craft";
import type { DocumentAssetPort, DocumentPackagePort, DocumentWriteHeader } from "./contract-documents";
import {
  readDocumentDraftPackage,
  readDocumentFont,
  readDocumentPackage,
  readDocumentRendition,
  saveDocumentDraft,
  writeDocumentPackage,
} from "./document-package-transport";
import { createMobileBridge } from "../shells/mobile/bridge";
import type { MobileBridge } from "../shells/mobile/bridge";

/** The Tauri primitives are injected here, never imported by the mobile shell. */
export function nativeMobileBridge(): MobileBridge {
  return createMobileBridge(
    { invoke: <T>(command: string, args?: Record<string, unknown>) => invoke<T>(command, args) },
    { listen: <T>(event: string, handler: (payload: T) => void) =>
      listen<T>(event, ({ payload }) => handler(payload)) },
  );
}

// Resource transport keeps the only raw-byte protocol in one place.
const mediaInvoke = <T>(
  cmd: string,
  args?: Uint8Array | ArrayBuffer | Record<string, unknown>,
  options?: { headers?: Record<string, string> },
): Promise<T> => options?.headers
  ? invoke<T>(cmd, args, { headers: options.headers })
  : invoke<T>(cmd, args);

// Se l'host di questa seduta ha già rifiutato `reuse` (un host di prima): i
// depositi dopo vanno subito senza (T32b). Uno per finestra, quanto l'host.
const reuseSupport = new ReuseSupport();


// Mirror esatto dei record serde in fub-host::support e fub-app::support.
// I comandi di supporto sono UI di macchina, non comandi del registro plugin.
export interface DemoOpened { root: string; previous: string | null }
export interface DemoClosed { errors: PluginError[]; current: string | null }
export interface ExportConsent {
  acknowledged_preview: boolean;
  include_log: boolean;
  destination: string;
}
export interface DiagnosticSummary { kind: string; help: string }
export interface SupportPreview {
  v: number;
  at: number;
  fub: string;
  vault: { root: string; watching: boolean; startup_diagnostics: DiagnosticSummary[] } | null;
  machine: { settings_keys: string[]; known_vaults: number; log_path: string | null };
  log_tail: string[];
  note: string;
}
export type ConfigFileKind = "machine_settings" | "vault_registry" | "view_state";
export type ConfigStatus =
  | { kind: "healthy" }
  | { kind: "missing" }
  | { kind: "unreadable"; reason: string }
  | { kind: "future_version"; found: string; supported: number };
export interface ConfigReport {
  kind: ConfigFileKind;
  path: string;
  status: ConfigStatus;
}
export type RecoverAction =
  | "backup_only"
  | "reset_empty"
  | { restore_backup: { backup: string } };
/// Un guasto della pagina che nessuno ha raccolto, per il log della macchina
/// (`fub_host::client_faults`).
export type ClientFaultKind = "error" | "rejection";
export interface ClientFault {
  kind: ClientFaultKind;
  message: string;
  source: string | null;
  stack: string | null;
}
/// Che cosa l'host ne ha fatto: scritto, contato perché ripetuto o oltre il
/// tetto del minuto, o niente con l'impostazione spenta.
export type ClientFaultOutcome = "written" | "repeated" | "over_limit" | "off";
export interface RecoverOutcome {
  backup: string | null;
  detail: string;
  restart_required: boolean;
}
export interface SettingsProfiles { active: string; names: string[] }
export interface FrameCapabilities { system: boolean; custom: boolean; requires_reopen: boolean }
/** Every counter is a decimal u64 string, including zero. */
export interface PluginBudgetSnapshot {
  live_instances: string;
  total_calls: string;
  timed_out_calls: string;
  oom_calls: string;
}
export interface PluginLimitedMode { enabled: boolean; reason?: string }
export interface CatalogUpdateOutcome { plugin: InstalledPluginInfo; diagnostics: PluginError[] }
export type SaveArtifactOutcome = { status: "saved"; path: string } | { status: "cancelled" };
/** How «Print…» went: opened in the system PDF program, no such program, or not written. */
export type PrintArtifactOutcome = { status: "opened" } | { status: "no_viewer" } | { status: "unwritable"; reason: string };
/** How a vault entry went to the system: taken, no program took it, or a program that opening would run. */
export type RevealOutcome = { status: "opened" } | { status: "no_opener" } | { status: "executable" };
/// Un'app Craft vista da «Apri con» (`fub_host::open_with::ExternalEditor`):
/// le estensioni che apre, minuscole e senza il punto; `installed` se Fub ha
/// trovato il suo programma; `running` se Fub l'ha avviata e non è uscita.
export interface ExternalEditor {
  id: string;
  name: string;
  opens: string[];
  installed: boolean;
  running: boolean;
}
/// Come il file è arrivato all'app: passato alla sua finestra unica, ricevuto
/// dall'app già aperta, o in un processo nuovo.
export type OpenHow = "forwarded" | "in_running" | "new_process";
/// L'esito di «Apri con» (`fub_host::open_with::OpenedWith`).
export interface OpenedWith { editor: string; how: OpenHow }

/// Il vault a cui una chiamata si rivolge, quando chi chiama lo sa (FUB-001).
///
/// Senza `vault` l'host risponde con il vault **corrente**, e «corrente» cambia
/// sotto i piedi di chi ha una chiamata in volo o un timer armato: il testo di
/// un vault finisce nell'altro. Con `vault` la chiamata nomina la radice che
/// ha aperto il suo documento o il suo gesto, e l'host la raggiunge anche se
/// nel frattempo ne è stato aperto un altro. Assente, `null` o vuoto: il
/// comportamento di sempre.
function toVault<T extends object>(payload: T, vault?: string | null): T & { vault?: string } {
  return vault ? { ...payload, vault } : payload;
}

export const api = {
  initialVault: () => invoke<string | null>("initial_vault"),
  // La versione di questo binario, dalla configurazione Tauri (che la prende
  // da `Cargo.toml`): è quella che la scheda «Informazioni» mostra.
  appVersion: () => getVersion(),
  // L'avviso di sessione (§25.5): la diagnosi «la cartella di configurazione
  // non si può scrivere» (o non c'è), una volta per sessione. È un tiraggio:
  // la diagnosi nasce all'avvio del backend, prima che questo ascoltatore
  // esista — una spinta a quell'ora sarebbe persa — e la shell la chiede
  // appena il router è in piedi.
  sessionNotice: () => invoke<KernelNotice | null>("session_notice"),
  demoRoot: () => invoke<string | null>("demo_root"),
  openDemo: () => invoke<DemoOpened>("open_demo"),
  closeDemo: (returnTo: string | null) =>
    invoke<DemoClosed>("close_demo", { returnTo }),
  resetDemo: () => invoke<string>("reset_demo"),
  startupDiagnostics: (vault: string | null = null) =>
    invoke<PluginError[]>("startup_diagnostics", { vault }),
  logClientFault: (fault: ClientFault) =>
    invoke<ClientFaultOutcome>("log_client_fault", { fault }),
  supportPreview: (vault: string | null, logLines: number) =>
    invoke<SupportPreview>("support_preview", { vault, logLines }),
  supportExport: (preview: SupportPreview, consent: ExportConsent) =>
    invoke<string>("support_export", { preview, consent }),
  configHealth: () => invoke<ConfigReport[]>("config_health"),
  recoverConfig: (path: string, action: RecoverAction) =>
    invoke<RecoverOutcome>("recover_config", { path, action }),
  openVault: (path: string) => invoke<VaultInfo>("open_vault", { path }),
  // Chiude un vault nell'host: flush, indici, plugin, watcher e lock di
  // scrittura. Torna ciò che è andato storto chiudendo, con la specie di
  // ciascuno (#216).
  closeVault: (path: string) => invoke<PluginError[]>("close_vault", { path }),
  // `listDocuments` **non c'è più** (§14.4): restituiva l'intero vault in un
  // `string[]`, senza finestra e senza saper dire *quale cartella*. Chi vuole
  // l'elenco lo chiede dal canale dati (`vociDelVault`, `contenutoDiCartella`),
  // che è la stessa porta da cui lo chiederebbe un plugin.
  //
  // Il sorgente **e la revisione che lo nomina** (§18.1). Due campi in una
  // porta sola e non due chiamate: chi apre un documento è chi lo salverà, e
  // per salvarlo in sicurezza deve poter dire da cosa era partito. Che la
  // revisione arrivi da qui invece di essere ricalcolata di qua è la stessa
  // regola per cui è opaca — due implementazioni della stessa impronta sono due
  // verità, e la seconda mente in silenzio.
  //
  // `readDocument` è una **lettura semplice**: l'anteprima, una ricerca, un
  // confronto. Il documento non conta come aperto e l'host non tiene niente.
  // `openDocument` è la stessa lettura sotto la chiave di apertura `open` di
  // una sessione (da 1 a 64 fra lettere, cifre, `-` e `_`): la revisione resta
  // segnata sotto la chiave finché `documentClosed(open)` non la chiude.
  readDocument: (id: string, vault?: string | null) =>
    invoke<DocumentSource>("read_document", toVault({ id }, vault)),
  openDocument: (id: string, open: string, vault?: string | null) =>
    invoke<DocumentSource>("read_document", toVault({ id, open }, vault)),
  // I motori dei formati (fogli, documenti) si costruiscono alla prima
  // apertura. Scaldare quello di un'estensione lo prepara prima, in
  // sottofondo: un'estensione senza motore non fa niente e non è un errore.
  warmEngine: (extension: string) => invoke<void>("warm_engine", { extension }),
  // Il pacchetto `.docx` dell'editor dei documenti (ADR 0255): i metadati, i
  // byte e la revisione sotto la chiave `open`; la scrittura con la `base`
  // letta e le prove dell'host. Gli errori del contratto sono
  // `DocumentPackageFailure`.
  readPackage: (id: string, open: string, vault?: string) => readDocumentPackage(mediaInvoke, id, open, vault),
  writePackage: (header: DocumentWriteHeader, bytes: Uint8Array) => writeDocumentPackage(mediaInvoke, header, bytes),
  // I caratteri installati nel sistema per l'editor dei documenti: i byte
  // del file della famiglia nello stile chiesto, `null` se il sistema non
  // l'ha. L'host cerca per nome, mai per percorso.
  readFont: (family: string, bold: boolean, italic: boolean) => readDocumentFont(mediaInvoke, family, bold, italic),
  // Le immagini TIFF, EMF e WMF dei documenti, che la WebView non decodifica:
  // l'host le rende in PNG (`null` quando non c'è resa).
  readRendition: (image: Uint8Array) => readDocumentRendition(mediaInvoke, image),
  // La bozza del pacchetto (il buffer di crash dell'editor dei documenti):
  // i byte interi, partiti dalla revisione `base`; la lettura dà l'ultima,
  // anche una dell'editor di prima convertita, o `null`.
  saveDocumentDraft: (id: string, base: string, bytes: Uint8Array, vault?: string) =>
    saveDocumentDraft(mediaInvoke, id, base, bytes, vault),
  readDraftPackage: (id: string, vault?: string) => readDocumentDraftPackage(mediaInvoke, id, vault),
  // La shell ha chiuso la sessione con la chiave di apertura `open`: l'host
  // dimentica le prove a vuoto che nessun'altra chiave tiene, e le cache dei
  // documenti se non resta aperta nessuna chiave. Una chiave sconosciuta o già
  // chiusa non è un errore.
  documentClosed: (open: string, vault?: string | null) =>
    invoke<void>("document_closed", toVault({ open }, vault)),
  resourceOpen: (id: string, vault: string | null = null) =>
    invoke<ResourceDescriptor>("resource_open", { id, vault }),
  resourceReadChunk: (handle: string, offset: number, len: number) =>
    invoke<ArrayBuffer>("resource_read_chunk", { handle, offset, len }),
  resourceClose: (handle: string) => invoke<void>("resource_close", { handle }),
  /// L'URL con cui la webview chiede i byte di un lease al protocollo
  /// `fub-asset:`. La forma dipende dalla piattaforma — `fub-asset://localhost/N`
  /// su Linux e macOS, `http://fub-asset.localhost/N` su Windows e Android —
  /// e la sa soltanto Tauri: costruirla a mano rompeva le immagini delle note
  /// su Windows. L'handle è un numero: niente percorso, niente query.
  assetUrl: (handle: string) => convertFileSrc(handle, "fub-asset"),
  /// Deposita byte grezzi: `expected` null crea soltanto, una stringa è il CAS.
  /// `options.reuse: "same-content"` non scrive se il vault ha già questi byte
  /// (vedi `writeResource` e la sezione «Depositare un file» del contratto).
  resourceWrite: (id: string, bytes: Uint8Array, expected: string | null, vault?: string | null, options?: ResourceWriteOptions) =>
    writeResource(mediaInvoke, id, bytes, expected, vault ?? undefined, options, reuseSupport),
  viewerOpen: (url: string, title: string, policy: { allowRemote: boolean; allowlist: readonly string[] }) =>
    openViewer(mediaInvoke, url, title, policy),
  viewerSave: (url: string, title: string, allowlist: readonly string[], attachmentFolder: string, vault?: string) =>
    saveViewer(mediaInvoke, url, title, allowlist, attachmentFolder, vault),
  /** Una tessera della vista Mappa di una Base, in byte: la scarica l'host,
   * soltanto da un sito che `map.tile-hosts` ammette su questa macchina. */
  mapTile: (url: string, kind: "raster" | "vector") => invoke<ArrayBuffer>("map_tile", { url, kind }),
  /** Indietro, avanti, ricarica, chiudi o porta davanti la finestra del visore. */
  viewerControl: (action: ViewerAction) => invoke<void>("viewer_control", { action }),
  /** Le navigazioni del visore, ammesse o fermate, e la sua chiusura. */
  onViewer: (handler: (event: ViewerEvent) => void): Promise<() => void> =>
    listen<ViewerEvent>("fub://viewer", ({ payload }) => handler(payload)),
  /** Native picker owns the destination. Never accept a destination path from JS. */
  saveArtifact: (suggestedName: string, mediaType: string, bytes: readonly number[]) =>
    invoke<SaveArtifactOutcome>("save_artifact", { suggestedName, mediaType, bytes }),
  /** A PDF goes to the program the system opens PDFs with, and is printed from there. */
  printArtifact: (suggestedName: string, mediaType: string, bytes: readonly number[]) =>
    invoke<PrintArtifactOutcome>("print_artifact", { suggestedName, mediaType, bytes }),
  /// «Mostra nel file manager» (`open: false`) e «Apri con l'app di sistema»
  /// (`open: true`) di una voce del vault, per percorso relativo alla radice.
  revealInSystem: (path: string, open: boolean, vault?: string | null) =>
    invoke<RevealOutcome>("reveal_in_system", toVault({ path, open }, vault)),
  /// Le app Craft che aprono `doc` (percorso relativo alla radice), o senza
  /// `doc` tutte quelle che Fub conosce. Soltanto dalla shell principale.
  externalEditors: (doc: string | null, vault?: string | null) =>
    invoke<ExternalEditor[]>("external_editors", toVault({ doc }, vault)),
  /// Apre la voce `path` del vault con l'app Craft `editor`; `page` vale per
  /// PdfCraft. Soltanto dalla shell principale.
  openWith: (path: string, editor: string, page?: number | null, vault?: string | null) =>
    invoke<OpenedWith>("open_with", toVault({ path, editor, page: page ?? null }, vault)),
  /// L'anteprima di `doc` fatta dalla CLI della sua app, dopo un gesto: la
  /// risposta ha `queued: true` quando il job `craft.render` è in coda, e il
  /// risultato arriva come `job_done`. Una forma che non è quella del
  /// contratto è un errore `internal`, non un oggetto a metà.
  craftRender: async (doc: string, size: CraftPreviewSize, vault?: string | null): Promise<CraftPreview> => {
    const answer = await invoke<unknown>("craft_render", toVault({ doc, size }, vault));
    const preview = readCraftPreview(answer);
    if (preview === null) {
      throw { kind: "internal", message: "craft_render: the answer is not a CraftPreview" } satisfies PluginError;
    }
    return preview;
  },
  listGridSurfaces: () => invoke<GridSurfaceSpec[]>("list_grid_surfaces"),
  openGridBytes: (surface: string, doc: string, journal: string, base: string) =>
    invoke<GridBytesSession>("open_grid_bytes", { surface, doc, journal, base }),
  gridBytesWindow: (surface: string, instance: string, request: GridWindowRequest) =>
    invoke<GridBytesWindow>("grid_bytes_window", { surface, instance, request }),
  applyGridBytes: (surface: string, instance: string, request: GridApplyRequest) =>
    invoke<GridCommit>("apply_grid_bytes", { surface, instance, request }),
  gridBytesCommands: (surface: string, instance: string, selection: GridSelection) =>
    invoke<GridCommandState[]>("grid_bytes_commands", { surface, instance, selection }),
  gridBytesCommand: (surface: string, instance: string, request: GridCommandRequest) =>
    invoke<GridCommandOutcome>("grid_bytes_command", { surface, instance, request }),
  closeGridBytes: (surface: string, instance: string) =>
    invoke<void>("close_grid_bytes", { surface, instance }),
  // Il disegno sul motore (K5): il motore tiene una copia del disegno che
  // segue il testo della `DocumentSession` e risponde ai gesti con operazioni
  // di scena che il client applica (`editors/spatial/motore/sessione.ts`).
  // Sei porte tipate con il vault in coda; senza il motore in questa build
  // l'host rifiuta con `unserved` e la sessione dà il motore spento.
  openDrawing: (doc: string, text: string, vault?: string | null) =>
    invoke<DrawingOpen>("open_drawing", toVault({ doc, text }, vault)),
  drawingSync: (instance: string, sync: DrawingSync, vault?: string | null) =>
    invoke<DrawingSynced>("drawing_sync", toVault({ instance, sync }, vault)),
  drawingGesture: (instance: string, gesture: DrawingGesture, vault?: string | null) =>
    invoke<DrawingOutcome>("drawing_gesture", toVault({ instance, gesture }, vault)),
  drawingCommands: (instance: string, selection: string[], vault?: string | null) =>
    invoke<DrawingCommandInfo[]>("drawing_commands", toVault({ instance, selection }, vault)),
  drawingCommand: (instance: string, request: DrawingCommandRequest, vault?: string | null) =>
    invoke<DrawingOutcome>("drawing_command", toVault({ instance, request }, vault)),
  closeDrawing: (instance: string, vault?: string | null) =>
    invoke<void>("close_drawing", toVault({ instance }, vault)),
  // `base` dice **da cosa si parte**, e non ha un default (§23.11, decisione
  // 0092): `descends_from` = «scrivi solo se il file è ancora quello», e un
  // `PluginError` di specie `conflict` vuol dire che non lo era e che **non è
  // stato scritto niente**; `dictated` = «copri, è voluto». Prima era
  // `base: string | null = null`, cioè la guardia si perdeva non passandola —
  // e chi la perdeva non lo scriveva da nessuna parte. Torna la revisione
  // prodotta, cioè la base della scrittura dopo. Con `open`, la chiave della
  // sessione che scrive, la revisione sovrascritta e quella nuova restano
  // segnate sotto la chiave; senza, l'host non tiene niente.
  writeDocument: (id: string, source: string, base: WriteBase, vault?: string | null, open?: string) =>
    invoke<string>(
      "write_document",
      toVault(open === undefined ? { id, source, base } : { id, source, base, open }, vault),
    ),
  // Il **buffer di crash** (§15.2): ciò che è nell'editor e non è ancora sul
  // disco. Due porte e non due comandi del registro, ed è l'unica coppia di
  // questo file la cui capacità mancante è voluta per sempre: il testo non
  // salvato è il dato più privato di un vault, e una capacità lo darebbe a ogni
  // plugin montato. Leggerle invece è del canale di tutti (`IndexQuery::Drafts`).
  //
  // `base` è la revisione da cui il buffer si è discostato, quando chi lo tiene
  // la sa; `null` è «non lo so», e chi legge lo tratta come tale. `saving` è
  // la revisione che il salvataggio in volo produrrà, quando la bozza parte
  // durante un salvataggio: al recupero il kernel riconosce il file già
  // scritto, e la bozza non diventa un conflitto (IMP-1801).
  saveDraft: (id: string, text: string, base: string | null = null, vault?: string | null, saving?: string | null) =>
    invoke<void>("save_draft", toVault(saving ? { id, text, base, saving } : { id, text, base }, vault)),
  discardDraft: (id: string, vault?: string | null) =>
    invoke<void>("discard_draft", toVault({ id }, vault)),
  // Crea, rinomina, cestina, ripristina e svuota NON hanno più un comando
  // Tauri: sono comandi del registro, e la shell li chiede con `invokeCommand`
  // (vedi `COMANDI` in `contract.ts`). Quelle due che restano restano perché
  // **leggono**: un `CommandOutcome` porta un messaggio e un effetto, non
  // dati, e ciò che risponde con dei dati passa dal canale di lettura.
  // Il primo nome libero della famiglia «Nota», «Nota 1», … (D3). La
  // convenzione vive nel kernel: chiederla evita di averne due versioni.
  //
  // `render_preview` e `render_embed` (0163) non sono più qui: sono passati al
  // canale dati (`queryIndex` con `render_preview` / `render_embed`), come
  // l'outline e ogni altra lettura. Un fatto sul vault che solo la shell
  // sapeva chiedere è adesso una domanda del canale di tutti.
  // View dichiarative (protocollo generico). La shell pubblica il contesto del
  // pannello, chiede l'albero di una view e rimanda le azioni al provider,
  // senza sapere cosa la view faccia — è il percorso di un plugin.
  //
  // Restituisce gli id delle view da ridisegnare: quali seguano cosa lo sa il
  // kernel (`ViewSpec.follows`), non la shell. Senza questa risposta, l'unica
  // strada sarebbe ridisegnarle tutte a ogni movimento del cursore.
  setActiveContext: (context: ViewContext | null) =>
    invoke<string[]>("set_active_context", { context }),
  // Il locale del sistema (§12.3): uno per l'app e non per vault, perché la
  // lingua di chi guarda non è di un vault. Risponde `true` se è cambiato
  // qualcosa rispetto all'ultima volta — solo allora vale ridisegnare.
  setSystemLocale: (locale: Locale) =>
    invoke<boolean>("set_system_locale", { locale }),
  // Le view offerte dai provider registrati: la shell le monta per
  // `placement`, senza cablare gli id — una view di plugin compare da sola.
  //
  // `vault` nomina il vault da cui si legge (vedi `toVault`): la shell lo sa
  // quando monta, e l'host risponde col corrente soltanto se non lo dice.
  listViews: (vault?: string | null) => invoke<ViewSpec[]>("list_views", toVault({}, vault)),
  // L'istanza e i suoi parametri viaggiano accanto all'id della view (§2.3):
  // assenti = l'esemplare unico, quello che la shell monta da sé.
  renderView: (view: string, instance?: string, params?: unknown, vault?: string | null) =>
    invoke<UiNode>(
      "render_view",
      toVault({ view, instance: instance ?? null, params: params ?? null }, vault),
    ),
  // Le due metà di un'azione arrivano come due argomenti distinti, ed è ciò che
  // impedisce alla shell di riscrivere quella del provider (§2.7): `payload` è
  // suo, `fields` è ciò che l'utente ha compilato.
  viewAction: (
    view: string,
    instance: string | null,
    params: unknown,
    action: string,
    payload?: unknown,
    fields?: FieldValue[],
    // Il vault della view montata: un'azione può scrivere, e finirebbe nel
    // corrente dell'host invece che in quello che la view mostra.
    vault?: string | null,
  ) =>
    invoke<ViewUpdate>(
      "view_action",
      toVault(
        {
          view,
          instance,
          params: params ?? null,
          action,
          payload: payload ?? null,
          fields: fields ?? null,
        },
        vault,
      ),
    ),
  // Comandi (protocollo generico, gemello di listViews/viewAction). La palette
  // legge questo elenco e non cabla nessun id: un comando di plugin comparirà
  // da solo, coi suoi parametri e il suo raggio.
  listCommands: (vault?: string | null) =>
    invoke<CommandSpec[]>("list_commands", toVault({}, vault)),
  // `mode` assente = `apply`: è la scelta di questo confine, non del contratto
  // (dove un default non esiste apposta).
  //
  // `vault` nomina il vault del gesto (vedi `toVault`): il comando lo raggiunge
  // anche se, fra il gesto e la chiamata, ne è stato aperto un altro.
  //
  // `undoes` va con `vault.undo` chiesto accanto a un esito: i passi di
  // `outcome.undo`. Se intanto l'ultima operazione è un'altra, l'host rifiuta.
  invokeCommand: (command: string, args?: Record<string, unknown>, mode?: InvokeMode, vault?: string | null, undoes?: readonly UndoStep[]) =>
    invoke<CommandOutcome>(
      "invoke_command",
      toVault({ command, args: args ?? null, mode: mode ?? null, ...(undoes ? { undoes } : {}) }, vault),
    ),
  // Il canale dati, **generico**: il gemello di renderView/viewAction. Erano
  // quattro comandi (`search`, `list_tags`, `graph_data`, `backlinks`), e il
  // quarto scavalcava perfino il canale chiamando il grafo del kernel diretto.
  // Adesso la shell ha le stesse capacità di un plugin, e una variante nuova
  // del contratto non chiede un comando in più.
  queryIndex: (query: IndexQuery, vault?: string | null) =>
    invoke<IndexResult>("query_index", toVault({ query }, vault)),
  // Ferma un lavoro lungo (§10.3). L'id viaggia come **stringa**: è un u64
  // pieno, e `JSON.parse` perde i bit oltre 2⁵³ in silenzio — un job che ogni
  // tanto non si annulla somiglierebbe a un job lento.
  //
  // Non c'è un «job sconosciuto» da gestire: annullare un job appena finito è la
  // cosa più normale che l'utente faccia, e il backend risponde di sì.
  cancelJob: (id: string, vault?: string | null) =>
    invoke<void>("cancel_job", toVault({ id }, vault)),
  // L'organizzazione del vault (§11.3): icone, appuntate, ordinamenti, spazi.
  //
  // **Leggerla non è qui**: passa da `queryIndex` (`organization`), come le
  // impostazioni e i tag. Prima erano due comandi che leggevano e riscrivevano
  // il blob intero, e con due finestre sullo stesso vault quella era una lost
  // update — la seconda che salva cancella ciò che ha fatto la prima. Adesso si
  // scrive per chiave, e il kernel tiene la verità. `vault` nomina il vault del
  // gesto (vedi `toVault`): la scrittura lo raggiunge anche se nel frattempo ne
  // è stato aperto un altro.
  setIcon: (path: string, icon: string | null, vault?: string | null) =>
    invoke<void>("set_icon", toVault({ path, icon }, vault)),
  setPinned: (id: string, pinned: boolean, vault?: string | null) =>
    invoke<void>("set_pinned", toVault({ id, pinned }, vault)),
  setSpace: (path: string, space: boolean, vault?: string | null) =>
    invoke<void>("set_space", toVault({ path, space }, vault)),
  setOrder: (folder: string, names: string[], vault?: string | null) =>
    invoke<void>("set_order", toVault({ folder, names }, vault)),

  // --- impostazioni, componenti, vault conosciuti (§11.1) ------------------
  //
  // **Leggere** le impostazioni non è qui: passa da `queryIndex` (`settings`),
  // come i tag e i backlink — un elenco è dati, e i dati hanno un canale solo.
  // Qui ci sono le tre cose che dati non sono.
  //
  // Scrivere passa da un comando IPC e non dal `settings.set` del registro
  // perché sono **due autorità**: di qui passa la persona che ha cliccato
  // sull'interruttore, di là un programma — che tocca solo le chiavi che si sono
  // dichiarate scrivibili da un programma. Una strada sola vorrebbe dire o che
  // l'utente non può cambiare le proprie impostazioni di privacy, o che un
  // plugin può.
  setSetting: (key: string, value: SettingValue) =>
    invoke<void>("set_setting", { key, value }),
  // Azzerare non è scrivere il default: la chiave **ricade** al livello sotto,
  // che è il default solo se non c'era niente in mezzo.
  resetSetting: (key: string) => invoke<void>("reset_setting", { key }),
  settingsProfiles: (scope: SettingScope, vault?: string) =>
    invoke<SettingsProfiles>("settings_profiles", { scope, vault: vault ?? null }),
  exportSettingsProfile: (scope: SettingScope, name: string, vault?: string) =>
    invoke<string>("export_settings_profile", { scope, name, vault: vault ?? null }),
  importSettingsProfile: (scope: SettingScope, json: string, vault?: string) =>
    invoke<void>("import_settings_profile", { scope, json, vault: vault ?? null }),
  duplicateSettingsProfile: (scope: SettingScope, source: string, name: string, vault?: string) =>
    invoke<void>("duplicate_settings_profile", { scope, source, name, vault: vault ?? null }),
  switchSettingsProfile: (scope: SettingScope, name: string, vault?: string) =>
    invoke<void>("switch_settings_profile", { scope, name, vault: vault ?? null }),
  resetSettingsProfile: (scope: SettingScope, name: string, vault?: string) =>
    invoke<void>("reset_settings_profile", { scope, name, vault: vault ?? null }),
  frameCapabilities: () => invoke<FrameCapabilities>("frame_capabilities"),
  settingRequiresReopen: (key: string) => invoke<boolean>("setting_requires_reopen", { key }),
  // L'inventario dei temi installati è già filtrato dal backend ai bundle
  // caricabili; il path resta un dettaglio dell'host. Il fascio CSS arriva
  // soltanto per la luce che la shell sta per montare.
  listThemes: () => invoke<ThemeInfo[]>("list_themes"),
  readTheme: (id: string, light: ThemeLight) =>
    invoke<ThemePayload>("read_theme", { id, light }),
  // «Installa da cartella…»: apre la finestra nativa di scelta (il titolo lo
  // scrive l'host) e legge la cartella scelta senza installarla: i fasci di
  // ogni luce, per i cancelli della shell, e l'impronta dei byte. La webview
  // non passa un path. Solo con `developer.mode` acceso: lo decide l'host, che
  // altrimenti risponde `permission_denied`.
  checkThemeFolder: () => invoke<ThemeFolderCheck>("check_theme_folder"),
  // Scarta il permesso del controllo: «no» a «Sostituisci», o la shell rifiuta
  // la cartella col suo cancello.
  discardThemeFolder: () => invoke<void>("discard_theme_folder"),
  // Installa la cartella che l'ultimo controllo ha letto, se `digest` è la sua
  // impronta, e consuma il permesso: senza (controllo superato, già usato o
  // scartato) l'esito è `unchecked`, e una cartella cambiata è `changed`;
  // niente si scrive. Solo con `developer.mode` acceso. Senza `replace` un id
  // già installato torna come `collision`, e niente si tocca.
  installThemeFromFolder: (replace: boolean, digest: string) =>
    invoke<ThemeFolderInstall>("install_theme_from_folder", { replace, digest }),
  // «Collega una cartella…»: la finestra nativa di scelta (il titolo lo scrive
  // l'host), poi l'host legge la cartella con le porte dell'installazione e,
  // se è pronta, la collega al posto di quella di prima e la guarda. Solo con
  // `developer.mode` acceso. La webview non passa un path.
  linkThemeFolder: () => invoke<ThemeFolderLink>("link_theme_folder"),
  // «Scollega»: la cartella collegata si dimentica e non si guarda più.
  unlinkThemeFolder: () => invoke<void>("unlink_theme_folder"),
  // Il tema collegato com'è adesso, `null` se nessuna cartella è collegata
  // o la modalità sviluppatore è spenta.
  themeLink: () => invoke<ThemeLink | null>("theme_link"),
  // Il campanello del tema collegato: la cartella è cambiata (un salvataggio,
  // un rifiuto, la cartella sparita), col suo stato. Il debounce è dell'host.
  onThemeChanged: (handler: (link: ThemeLink) => void): Promise<() => void> =>
    listen<ThemeLink>("fub://theme-changed", ({ payload }) => handler(payload)),
  // Chi questo host sa montare, e chi è acceso: non è `VaultInfo.plugins`, che
  // elenca chi è dichiarato nel kernel — un componente spento non lo è.
  listBundles: () => invoke<BundleInfo[]>("list_bundles"),
  // Ciò che torna sono gli errori dello **spegnimento**, interi: la specie e
  // non solo la frase (decisione 0041), che è l'unica cosa su cui questa shell
  // può ramificare.
  setPluginEnabled: (id: string, enabled: boolean) =>
    invoke<PluginError[]>("set_plugin_enabled", { id, enabled }),
  // La pagina «Componenti» (A7): la mappa con lo stato del vault, e la scelta.
  // `apply` assente è una prova: dice che cosa cambierebbe e non scrive. Un
  // rifiuto (`{ risposta: "rifiuto" }`) è una risposta, non un errore; l'errore
  // resta per il vault non aperto. Non passa dalle porte generiche: lo stato
  // dei componenti lo cambia solo la shell, come `set_plugin_enabled`.
  componentsMap: (vault?: string | null) =>
    invoke<ComponentsMap>("components_map", { vault: vault ?? null }),
  componentsApply: (azione: ComponentAction, apply?: boolean, vault?: string | null) =>
    invoke<ComponentsApplied>("components_apply", { vault: vault ?? null, azione, apply: apply ?? null }),
  // L'inventario installato è macchina, quindi resta leggibile anche senza un
  // guest montato. `vault` serve soltanto a riferire lo stato runtime.
  listInstalledPlugins: (vault?: string) =>
    invoke<InstalledPluginInfo[]>("list_installed_plugins", { vault: vault ?? null }),
  installPlugin: (path: string) =>
    invoke<InstalledPluginInfo>("install_plugin", { path }),
  // Le mutazioni nominano l'installazione u64, non l'id del manifest: due
  // sorgenti che dichiarano lo stesso id non possono cambiare l'una l'altra.
  setInstalledPluginEnabled: (installation: string, enabled: boolean) =>
    invoke<PluginError[]>("set_installed_plugin_enabled", { installation, enabled }),
  setInstalledPluginConsent: (
    installation: string,
    consent: InstalledPluginInfo["consent"],
  ) =>
    invoke<PluginError[]>("set_installed_plugin_consent", { installation, consent }),
  removeInstalledPlugin: (installation: string) =>
    invoke<PluginError[]>("remove_installed_plugin", { installation }),
  catalogSearch: (needle: string) => invoke<CatalogEntry[]>("catalog_search", { needle }),
  catalogInstall: (id: string, version: string, source: string) =>
    invoke<InstalledPluginInfo>("catalog_install", { id, version, source }),
  catalogUpdate: (installation: string, version: string, source: string) =>
    invoke<CatalogUpdateOutcome>("catalog_update", { installation, version, source }),
  catalogRollback: (installation: string, priorVersion: string, source: string) =>
    invoke<CatalogUpdateOutcome>("catalog_rollback", { installation, priorVersion, source }),
  catalogRevoke: (installation: string) =>
    invoke<PluginError[]>("catalog_revoke", { installation }),
  catalogInstallTheme: (id: string, version: string, source: string) =>
    invoke<string>("catalog_install_theme", { id, version, source }),
  catalogUpdateTheme: (id: string, version: string, source: string) =>
    invoke<string>("catalog_update_theme", { id, version, source }),
  catalogRollbackTheme: (id: string, priorVersion: string, source: string) =>
    invoke<string>("catalog_rollback_theme", { id, priorVersion, source }),
  catalogRevokeTheme: (id: string) => invoke<void>("catalog_revoke_theme", { id }),
  pluginBudgetSnapshot: () => invoke<PluginBudgetSnapshot>("plugin_budget_snapshot"),
  pluginLimitedMode: () => invoke<PluginLimitedMode>("plugin_limited_mode"),
  // I vault che questa macchina conosce, fra un avvio e l'altro: un elenco di
  // vault non sta in nessun vault, quindi vive nel livello macchina.
  knownVaults: () => invoke<KnownVault[]>("known_vaults"),
  setVaultFavorite: (path: string, favorite: boolean) =>
    invoke<void>("set_vault_favorite", { path, favorite }),
  // L'aspetto **intero**, nelle stesse forme che `knownVaults` restituisce:
  // icona assente = `null`, nome non scelto = `""` (che chi disegna sostituisce
  // col nome della cartella). Il nome non è un `string | null` apposta: un
  // `null` accanto a quello dell'icona si leggerebbe «lascialo com'era», e
  // sarebbe la stessa firma con due significati opposti.
  setVaultLook: (path: string, icon: string | null, name: string) =>
    invoke<void>("set_vault_look", { path, icon, name }),
  // Toglie dall'elenco. **Non cancella niente dal disco.** Dimentica anche come
  // lo si stava guardando (§11.2): riaprire fra un anno un vault dimenticato non
  // deve ritrovare le cartelle aperte com'erano.
  forgetVault: (path: string) => invoke<void>("forget_vault", { path }),

  // --- i tasti che un vault propone (§23.13) -------------------------------
  //
  // Chiave d'impostazione → accordo, e non l'id del comando col suo titolo: il
  // titolo lo risolve **questa** parte, che ha già l'elenco dei comandi
  // localizzato. Farlo risolvere di là vorrebbe dire cercarlo nel catalogo di
  // chi ha registrato il comando — cioè, per un comando di un componente, nel
  // catalogo del componente: la stessa riga per cui il pannello dei permessi
  // riceve un identificatore e non una frase (§12.1, 0098).
  //
  // L'elenco è vuoto per quasi ogni apertura, ed è il caso da non far pesare a
  // nessuno: chi non ha il problema paga una chiamata che risponde `{}`.
  pendingKeybindings: () => invoke<Record<string, string>>("pending_keybindings"),
  // «Usa le sue»: valgono da adesso, e non le si chiede più.
  adoptKeybindings: () => invoke<void>("adopt_keybindings"),
  // «Tieni le mie»: escono dal file del vault. Non restano sospese per sempre —
  // un valore che nessuno leggerà mai è la cosa peggiore che un file di
  // configurazione possa contenere.
  discardKeybindings: () => invoke<void>("discard_keybindings"),

  // --- lo stato di vista (§11.2) ------------------------------------------
  //
  // Dove la shell era rimasta: la modalità, le cartelle aperte, lo spazio
  // selezionato. Stava in `localStorage`, che era il posto giusto per la ragione
  // giusta — non viaggia col vault — e sbagliato per due che si vedono usandolo:
  // moriva col profilo della webview (una reinstallazione, un `clear site data`,
  // e non c'era più), e non lo conosceva nessuno **fuori** dalla webview. Ora è
  // un file della macchina che il kernel possiede, gemello delle impostazioni.
  //
  // Il vault non è un parametro: lo mette la porta, come per tutto il resto qui
  // dentro. Nemmeno il proprietario e l'esemplare lo sono — li timbra il lato
  // Rust, o una pagina qualunque potrebbe rileggere lo stato di un provider.
  // Senza `vault` vale quello attivo; chi deve restare sul suo vault anche se
  // nel frattempo la finestra ne apre un altro lo nomina.
  viewState: <T>(key: string, vault?: string | null) => invoke<T | null>("view_state", toVault({ key }, vault)),
  // `null` **dimentica** la chiave: è ciò che «non c'è» significa, e tiene il
  // file dalla parte di chi lo pota.
  setViewState: (key: string, value: unknown, vault?: string | null) =>
    invoke<void>("set_view_state", toVault({ key, value: value ?? null }, vault)),
  openDocumentWindow: (request: DocumentWindowRequest) =>
    invoke<{ label: string }>("open_document_window", { request }),
  closeDocumentWindow: (request: { label: string }) =>
    invoke<void>("close_document_window", request),
  // Le finestre rimaste dalla pagina di prima: dopo una ricarica lo sa l'host.
  listDocumentWindows: () => invoke<DocumentWindowListed[]>("list_document_windows"),
  onDocumentWindowCloseRequested: (handler: (event: DocumentWindowEvent) => void): Promise<() => void> =>
    listen<DocumentWindowEvent>("fub://document-window-close-requested", ({ payload }) => handler(payload)),
  onDocumentWindowClosed: (handler: (event: DocumentWindowEvent) => void): Promise<() => void> =>
    listen<DocumentWindowEvent>("fub://document-window-closed", ({ payload }) => handler(payload)),
  // Un `fub://` è arrivato dal sistema. L'evento è soltanto un campanello: i
  // collegamenti li tiene l'host, e la shell li prende con `uri.pending`, così
  // anche quelli arrivati prima che la finestra esistesse.
  onPendingUris: (handler: () => void): Promise<() => void> =>
    listen<unknown>("fub://pending-action", () => handler()),
  // La coda stessa: è il comando `uri.pending` del registro, con una porta sua
  // perché la shell lo chiede a ogni avvio e non è un gesto di chi scrive.
  takePendingUris: () =>
    invoke<CommandOutcome>("invoke_command", { command: "uri.pending", args: null, mode: null }),

  // --- la sessione live (ADR 0205) ------------------------------------------
  //
  // Un tablet scrive sul disegno di questa finestra. Gli eventi arrivano a
  // gruppi da un canale che nasce con `liveStart` e si chiude dopo `ended`:
  // `onEvents` va passato alla chiamata, perché gli eventi non aspettano che
  // la shell legga la risposta. Il canale non è autorevole: i commit a cui la
  // shell non ha risposto tornano da `liveStatus` e da `liveStop`.
  //
  // La sessione è della finestra che l'ha aperta: un'altra non la vede, e una
  // pagina che si ricarica la chiude.
  //
  // Le porte le serve solo l'app: in un browser `liveSupported` è falso, e la
  // shell non offre la sessione.
  liveSupported: (): boolean => isTauri(),
  liveStart: (request: LiveStart, onEvents: (events: LiveEvent[]) => void) =>
    invoke<LiveStarted>("live_start", { request, events: new Channel<LiveEvent[]>(onEvents) }),
  // Il QR in corso, `null` se il segreto è già usato o scaduto; con `renew`
  // uno nuovo, che lo scrittore collegato impedisce (`already_exists`).
  livePairing: (session: string, renew: boolean) =>
    invoke<LivePairing | null>("live_pairing", { session, renew }),
  liveSend: (session: string, message: LiveShellMessage) =>
    invoke<void>("live_send", { session, message }),
  liveStatus: (session: string) => invoke<LiveStatus>("live_status", { session }),
  liveStop: (session: string, reason: LiveEndReason) =>
    invoke<LiveStopReport>("live_stop", { session, reason }),
};

// L'api è la porta del pacchetto: le letture, le scritture e le bozze. La
// scrittura della bozza si chiama `saveDocumentDraft` perché `saveDraft` è
// già quella del testo, per ogni documento.
const packagePort: DocumentPackagePort = {
  readPackage: api.readPackage,
  writePackage: api.writePackage,
  saveDraft: api.saveDocumentDraft,
  readDraftPackage: api.readDraftPackage,
};
void packagePort;
const assetPort: DocumentAssetPort = api;
void assetPort;

/// Il canale eventi del kernel. Il ritorno è la disiscrizione.
///
/// Il tipo di ritorno è scritto `() => void` e non `UnlistenFn` di proposito:
/// è lo stesso tipo, ma nominarlo obbligherebbe chi lo riceve a importare
/// `@tauri-apps` per dichiararlo — e la regola del §1.3 vale anche per i tipi,
/// o il presidio diventa una formalità che si aggira con `import type`.
export function onKernelEvent(handler: (n: KernelNotice) => void): Promise<() => void> {
  return listen<KernelNotice>("fub://event", (evt) => handler(evt.payload));
}

/// Intercetta la X prima che Tauri distrugga la finestra: il drain può
/// rifiutare la chiusura senza perdere il buffer. Solo il comando nativo
/// `finish_main_close`, dopo il drain, può distruggere la finestra principale.
export function onClose(
  first: () => Promise<boolean>,
  onFailure: (reason: unknown) => void,
): Promise<() => void> {
  let closing: Promise<void> | null = null;
  return getCurrentWindow().onCloseRequested((event) => {
    event.preventDefault();
    if (closing) return closing;
    closing = (async () => {
      try {
        if (await first()) await invoke<void>("finish_main_close");
      } catch (error) {
        onFailure(error);
      }
    })();
    return closing.finally(() => { closing = null; });
  });
}

/// I controlli della finestra custom: la titlebar disegna i propri bottoni
/// minimizza/massimizza/chiudi e ha bisogno di muovere la finestra vera.
///
/// I controlli passano dall'API JS di Tauri soltanto in questo adattatore.
/// `close()` genera una richiesta intercettabile; il permesso generale
/// `core:window:allow-destroy` non è concesso alla webview. Dopo il drain,
/// `onClose` usa soltanto `finish_main_close`, che verifica l'assenza di
/// finestre documento ancora registrate.
export const window = {
  minimize: (): Promise<void> => getCurrentWindow().minimize(),
  toggleMaximize: (): Promise<void> => getCurrentWindow().toggleMaximize(),
  close: (): Promise<void> => getCurrentWindow().close(),
  isMaximized: (): Promise<boolean> => getCurrentWindow().isMaximized(),
  /// Il titolo della finestra nativa (barra delle applicazioni, Alt+Tab): la
  /// webview non lo prende da `document.title` da sola.
  setTitle: (title: string): Promise<void> => getCurrentWindow().setTitle(title),
  /// La titlebar deve ridisegnare l'icona max/restore quando lo stato cambia.
  /// Tauri 2 non espone un `onMaximize`/`onUnmaximize` separato: `onResized`
  /// copre sia il resize manuale sia il maximize/unmaximize. Se l'ascolto non
  /// fosse disponibile (PWA/mobile), si torna un unlisten vuoto — la titlebar
  /// non si rompe, perde solo l'aggiornamento vivi dell'icona.
  onResize: (cb: () => void): Promise<() => void> =>
    getCurrentWindow().onResized(() => cb()),
};
