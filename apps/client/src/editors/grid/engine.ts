import type {
  GridCommand,
  GridBytesCell,
  GridBytesSession,
  GridBytesWindow,
  GridCellPatch as GridRequestPatch,
  GridCellStyle as GridBytesStyle,
  GridCommandState,
  GridBook,
  GridMerge,
  GridObject,
  GridSheetView,
  GridTable,
} from "../../host/contract";
import { settings } from "../../host/query";
import { onEvent } from "../../state/kernel";
import { type TextOperation } from "../core/text-operation";
import { gridJournalEntry, gridJournalText, parseGridJournal, recordGridJournal } from "../../state/grid-journal";
import { adapter, type Adapter, type Paper } from "../../theme/adapt";
import type { Theme } from "../../theme/theme";
import type { PdfEngineLoader } from "../media/pdf-engine";
import type { Spring } from "../../moto/spring";
import { t, onLanguage, resolvedLanguage } from "../../i18n/strings";
import { textButton } from "../../kit";
import { openLifetime, type Lifetime } from "../../ui/lifetime";
import { createTextEngine, type TextEngine } from "../text/engine";
import { createFormulaProfile } from "../text/profiles/formula";
import {
  coordinateAt,
  normalizedSelection,
  type GridPosition,
  type GridSelection,
  type GridWorkbook,
} from "./model";
import { inverseGridPatches, selectionText } from "./operation";
import { cellA1, parseCellA1, rangeA1, type GridRange } from "./merges";
import { attachCommentCards } from "./comment-card";
import {
  COPY_MARK_KEY,
  copyMarkOf,
  createMarksMotion,
  SELECTION_SPEED_KEY,
  selectionSpeedOf,
  type CopyMark,
  type MarksMotion,
  type SelectionSpeed,
} from "./grid-motion";
import { type Zone } from "./marks";
import { GridMediaCache } from "./objects";
import { hasBorders } from "./paint";
import { decimalSeparator, DEFAULT_SHEET_VIEW, fileInput, objectKey, refusedText, shownText, type WorkbookView } from "./workbook";
import { UNREAD_MS, type RefusedText } from "../../state/document-session-contract";
import {
  tableRange,
  type AxisLayout,
  type CellDrag,
  type ObjectGesture,
  type ObjectRect,
  type Pointing,
  type ResizeDrag,
  type SizePreview,
} from "./engine-geometry";
import { type BytesState, type GridCommandEffect, type GridEngineOptions, type GridRun } from "./engine-host";
import {
  SELECTED_TEXT_CELLS,
  DEFAULT_ROW_HEIGHT,
  ROW_HEADER_WIDTH,
  COLUMN_HEADER_HEIGHT,
  type GridMeasures,
  readMeasures,
  GRID_FRAME_NEW_ROWS,
  Copied,
  Waiting,
  QUERIES,
  READ_WITHOUT_PARAMS,
  UNDO,
  REDO,
  SheetFrame,
  HistoryStep,
  EditingState,
  GridEditMode,
  EditorDress,
  TouchPress,
  PaperView,
  DrawnRow,
  WrittenCell,
  HeldStep,
} from "./engine-parts";
import { mixMethods } from "../core/mix-methods";
import { NameBox } from "./name-box";
import { GO_TO_COMMAND } from "./go-to";
import { SheetLayout } from "./engine-moves";
import { GOES_TO, leapMethods, type Leap, type LeapNotice, type LeapMethods } from "./engine-leap";
import { objectsMethods, type ObjectsMethods } from "./engine-objects";
import { objectTextMethods, type ObjectTextMethods, type ObjectWrite, type OpenObjectText, type RefusedTexts } from "./engine-object-text";
import { sheetsMethods, type SheetsMethods } from "./engine-sheets";
import { sessionMethods, type SessionMethods } from "./engine-session";
import { writeMethods, type WriteMethods } from "./engine-write";
import { commandsMethods, type CommandsMethods } from "./engine-commands";
import { selectionMethods, type SelectionMethods } from "./engine-selection";
import { keysMethods, type KeysMethods } from "./engine-keys";
import { paintMethods, type PaintMethods } from "./engine-paint";
import { marksMethods, type MarksMethods } from "./engine-marks";
import { editingMethods, type EditingMethods } from "./engine-editing";
import { clipboardMethods, type ClipboardMethods } from "./engine-clipboard";
import { pointerMethods, type PointerMethods } from "./engine-pointer";
import { formulaMethods, type FormulaChecking, type FormulaMethods, type FormulaProfiles } from "./engine-formula";
import type { FormulaAidSession } from "./formula-aiuti";
import { FormulaControls } from "./formula-comandi";
import { pennelloMethods, type PaintSource, type PennelloMethods } from "./engine-pennello";
import { filtroMethods, type FilterTracking, type FiltroMethods } from "./engine-filtro";
import { newZoomState, zoomMethods, type ZoomMethods } from "./engine-zoom";
import type { FooterController } from "./piede";
export {
  GRID_WINDOW_ROWS,
  GRID_WINDOW_COLUMNS,
  MAX_GRID_SESSION_WINDOWS,
  type GridEditMode,
  typingOpens,
} from "./engine-parts";

export { fillTarget, gestureRect, openSpan, pixelsToChars } from "./engine-geometry";
export type { GridChange, GridCommandEffect, GridEngineOptions, GridHost, GridRun } from "./engine-host";
export { GRID_OVERSCAN, uniformRowRange } from "../core/row-window";
// I suggerimenti dei tasti viaggiano col motore: `core/grid-mount.ts` li prende da qui,
// perché un suo `import` fermo legherebbe i due chunk in un ciclo.
export { gridHints } from "./suggerimenti";

/**
 * I membri `_nome` sono interni al motore: li usano soltanto i file
 * `engine*.ts` di questa cartella, e una guardia lo controlla
 * (`editors/core/mix-methods.test.ts`). Erano privati del linguaggio (`#nome`)
 * finché la classe stava in un file solo.
 */
export class GridEngine {
  readonly _root: HTMLElement;
  readonly _formulaHost: HTMLElement;
  readonly _viewport: HTMLElement;
  /// Il piano: grande quanto il foglio, con gli strati uno sopra l'altro
  /// (le righe del corpo, i livelli dei segni, la testa). Le fasce ferme ci
  /// stanno col solo `sticky`: nessuno script le rimette a posto.
  readonly _plane: HTMLElement;
  /// La testa, ferma in alto: la riga delle intestazioni e le righe bloccate.
  readonly _head: HTMLElement;
  /// Le righe del corpo, che scorrono.
  readonly _body: HTMLElement;
  /// Un livello dei segni per zona: ognuno taglia ciò che esce dalla zona.
  readonly _layers: Readonly<Record<Zone, HTMLElement>>;
  /// Il livello «lift» di ogni zona: i segni d'angolo e gli oggetti, interi.
  /// Per il corpo è il suo livello dei segni.
  readonly _lifts: Readonly<Record<Zone, HTMLElement>>;
  /// Fermo nell'angolo del riquadro: la guida e la misura di un bordo tirato.
  readonly _fixed: HTMLElement;
  /// La carta sotto le righe, coi suoi fili: dove una riga non è ancora
  /// disegnata si vede la griglia vuota, mai il bianco. È grande quanto il
  /// riquadro e ci sta ferma; i fili delle colonne in `_paperRulesHost`. Sta
  /// nel riquadro prima del piano, non nel piano: vedi `structure.css`. La
  /// sua copia nelle fasce ferme: la testa, la colonna ferma e l'angolo.
  readonly _sheetPaper: HTMLElement;
  readonly _paperRulesHost: HTMLElement;
  readonly _paperTop: HTMLElement;
  readonly _paperLeft: HTMLElement;
  readonly _paperCorner: HTMLElement;
  /// Le carte coi fili delle righe, che prendono la fase (`_placePaper`): la
  /// carta del corpo e le due strisce della colonna ferma, non i fili delle
  /// colonne che ci stanno accanto.
  readonly _paperStrips: readonly HTMLElement[];
  /// Ciò che la carta ha scritto l'ultima volta (`_placePaper`): la misura,
  /// la fase dei fili delle righe e lo spostamento di quelli delle colonne.
  _paperPlaced = "";
  /// L'altezza di serie delle righe, su cui la carta ripete i fili.
  _paperPeriod = DEFAULT_ROW_HEIGHT;
  /// Le celle disegnate che aspettano di essere misurate (`_fitPending`).
  _pendingFits: HTMLElement[] = [];
  /// Le misure del riquadro lette dal gestore dello scorrimento prima di
  /// scrivere, buone fino al fotogramma chiesto: chi disegna in mezzo (una
  /// finestra arrivata) non obbliga il browser a impaginare per rileggerle.
  _scrollView: PaperView | null = null;
  /// Quante celle già disegnate il disegno in corso può ancora rifare
  /// (`_renderRows`), e se ne ha lasciate per il fotogramma dopo.
  _refills = Infinity;
  _rowsBehind = false;
  readonly _corner: HTMLElement;
  /// La cella aperta (griglia T4): sta nel livello «lift» della zona della
  /// sua cella, non dentro la cella, così ne esce e cresce. Dentro, la
  /// cornice (un pezzo a parte, attorno) e il campo di CodeMirror.
  readonly _cellEditorHost: HTMLElement;
  readonly _cellEditorFrame: HTMLElement;
  readonly _cellEditorField: HTMLElement;
  /// Com'è vestita la cella aperta: la cella da cui ha preso il carattere, la
  /// carta e i margini, il carattere che misura il testo e i margini letti.
  _editorDress: EditorDress | null = null;
  /// La misura del testo della cella aperta, rifatta a ogni cambio della
  /// bozza: la riga più larga (margini compresi) e quante righe.
  _editorNeed: { readonly width: number; readonly lines: number } | null = null;
  /// L'altezza del testo andato a capo, letta per la larghezza `width`.
  _editorHeight: { readonly width: number; readonly height: number } | null = null;
  readonly _notice: HTMLElement;
  /// La casella del nome della cella attiva, a sinistra della formula.
  readonly _nameBox: NameBox;
  readonly _trayHost: HTMLElement;
  readonly _sheetBar: HTMLElement;
  readonly _formulaEditor: TextEngine;
  /// Il campo della cella aperta, creato la prima volta che una cella si
  /// apre (`_cellEditor`): una cartella che si guarda soltanto non monta un
  /// secondo CodeMirror. Il tema e la sola lettura arrivano con lui.
  _cellEngine: TextEngine | null = null;
  _cellTheme: Theme | undefined;
  readonly _options: GridEngineOptions;
  /// Le misure di serie, dal contenitore (`readMeasures`).
  readonly _measures: GridMeasures;
  readonly _stopLanguage: () => void;
  readonly _abort = new AbortController();
  _workbook: GridWorkbook | null = null;
  /// La cartella di Excel che la griglia mostra.
  _view: WorkbookView | null = null;
  /// La sessione aperta; `null` mentre si apre o se non si è aperta.
  _bytes: BytesState | null = null;
  _bytesOpening = false;
  /// Annulla e ripeti arrivati mentre il giornale si scriveva, quando la
  /// scrittura ha fatto riaprire la cartella: vanno alla sessione nuova appena
  /// aperta, prima delle celle che la riapertura riporta (`_openBytes`).
  _heldHistory: HeldStep[] = [];
  /// L'ultima sessione mostrata e le finestre lette: restano mentre la
  /// cartella si riapre, così la griglia non si svuota.
  _shownSession: GridBytesSession | null = null;
  _windows: GridBytesWindow[] = [];
  /// La revisione dei byte su cui la sessione è aperta.
  _bytesBase: string | null = null;
  /// Il giornale pubblicato alla sessione, e quello che il provider tiene.
  _journal = "";
  _confirmedJournal = "";
  /// Cresce a ogni apertura: un passo in coda di prima non vale più.
  _bytesEpoch = 0;
  /// Cresce quando una modifica non entra: quelle in coda partivano da lei.
  _editEpoch = 0;
  _bytesTickets = 0;
  /// Le battute e i gesti di chi scrive, non ciò che la griglia ne fa da sé
  /// (la coda che li rifà, la conferma di chi salva): vedi `writesMark`.
  _given = 0;
  /// Quante volte la persona ha spostato la selezione: un tasto, un clic, un
  /// trascinamento, Trova, e un Ctrl+Fine o Ctrl+freccia appena premuto, che
  /// aspetta il motore. Un comando ricorda il numero di quando è stato dato, e
  /// la sua risposta mette la selezione solo se è ancora quello (`_giveNow`).
  _moves = 0;
  /// Il salto che aspetta il motore, con ciò che si è premuto intanto
  /// (`engine-leap.ts`).
  _leaping: Leap | null = null;
  /// Ciò che non è entrato nel foglio dopo un salto, da dire (`_sayLeap`).
  _leapNotice: readonly LeapNotice[] | null = null;
  /// Il testo battuto dopo il salto che non è entrato, com'è detto con lui.
  _leapText: string | null = null;
  /// Quanti salti finiti aspettano che ciò che hanno scritto sia applicato.
  _leapWrites = 0;
  /// Le celle scritte a comandi il cui giornale il provider non ha ancora
  /// confermato e pubblicato alla sessione: soltanto il provider le tiene.
  /// Una riapertura che tiene il documento (dopo un salvataggio, un altro
  /// riquadro) le riscrive sulla sessione nuova invece di perderle (IMP-512).
  /// Con loro i testi delle caselle (`engine-object-text.ts`).
  _unpublished: (GridRequestPatch | ObjectWrite)[] = [];
  /// Dove stanno le celle, nella cartella e sullo schermo: ciò che si scrive
  /// non entra in una cella diversa da quella vista (`engine-moves.ts`).
  readonly _layout = new SheetLayout();
  /// I comandi in volo che possono spostare celle: ciò che si preme aspetta la
  /// loro risposta (`_holdMoves`).
  _moving: Promise<void> | null = null;
  /// L'ultimo testo non entrato, com'è detto, e a che punto era chi scrive.
  _refusedSaid: { readonly message: string; readonly given: number } | null = null;
  /// I testi non entrati insieme (`_sayRefused`).
  _refusedTexts: RefusedTexts | null = null;
  /// Quelle portate da una riapertura, finché una non riesce e le riscrive.
  _carried: (GridRequestPatch | ObjectWrite)[] = [];
  /// Il biglietto dell'ultima scrittura prima della riapertura: quelle
  /// scritte mentre si riapre hanno il loro, e pubblicano dopo.
  _carriedTicket = 0;
  /// Quanti passi in coda portano ciò che la sessione non ha ancora
  /// (`_enqueueProtocol`): la riapertura che li riporta è uno di loro.
  _writesQueued = 0;
  /// Una riapertura fallita ha lasciato fuori ciò che era in viaggio.
  _lost = false;
  /// L'avviso dato durante una riapertura, che lei ridice alla fine.
  _saidOpening: string | null = null;
  /// Le scritture non entrate finora, e la ragione dell'ultima.
  _refused: { readonly count: number; readonly reason: string } = { count: 0, reason: "" };
  /// Chi vuole sapere di ogni scrittura rifiutata (`watchRefused`).
  readonly _refusedWatchers = new Set<(refused: RefusedText) => void>();
  /// Quelle dette soltanto dalla striscia, e quando (`UNREAD_MS`).
  _unread: { readonly refused: RefusedText; readonly at: number }[] = [];
  _bytesConflicts = 0;
  /// L'ultima frase di un gesto rifiutato o di un guasto, sotto gli avvisi.
  _bytesMessage: string | null = null;
  _decimal: "." | "," = decimalSeparator(resolvedLanguage());
  /// Il piede del foglio (`piede.ts`): i fogli che mostra e la cartella
  /// (`_bytesEpoch`) di cui ha letto i colori delle linguette.
  _sheetTabs: { readonly footer: FooterController; names: string; colorsEpoch: number; readonly lifetime: Lifetime } | null = null;
  _sheetIndex = 0;
  _viewportLoad: Promise<void> | null = null;
  _viewportLoadQueued = false;
  _selection: GridSelection = { anchor: { row: 0, column: 0 }, focus: { row: 0, column: 0 } };
  _rows: AxisLayout = { offsets: [0], sizes: [], total: 0 };
  _columns: AxisLayout = { offsets: [0], sizes: [], total: 0 };
  _editing: EditingState | null = null;
  /// Gli aiuti della formula (`engine-formula.ts`).
  _checking: FormulaChecking | null = null;
  _functionsFailed = false;
  _formulaProfiles: FormulaProfiles = {};
  readonly _formulaAid: FormulaAidSession;
  readonly _formulaControls: FormulaControls;
  readonly _fxButton: HTMLElement;
  /// Chi vuole sapere se la cella aperta tiene testo non confermato (la
  /// sessione, per la bozza di recupero), e l'ultima risposta data.
  readonly _pendingWatchers = new Set<(pending: boolean) => void>();
  _pendingSaid = false;
  _pointing: Pointing | null = null;
  /// Ciò che si è tagliato e non ancora incollato: le formiche attorno
  /// all'intervallo, e il testo che l'incolla riconosce per spostarlo.
  _cutMark: { readonly sheet: string; readonly range: GridRange; readonly text: string } | null = null;
  /// Ciò che copia o taglia hanno preso dalla cartella: l'incolla che trova
  /// lo stesso testo negli appunti lo rifà con `fub.pasteFrom`.
  _copied: Copied | null = null;
  /// Ciò che si è copiato e non ancora incollato: il tratteggio largo attorno
  /// all'intervallo, sul suo foglio, finché non si incolla, si scrive o si
  /// preme Esc (griglia T6).
  _copyMark: { readonly sheet: string; readonly range: GridRange } | null = null;
  /// Le due preferenze della griglia (griglia T9): il segno di una copia e
  /// come la selezione va alla cella nuova. Di serie come il prototipo finché
  /// l'host non le dice; valgono dal gesto dopo che cambiano.
  _copyMarkStyle: CopyMark = "dash-pulse";
  _selectionSpeed: SelectionSpeed = "normal";
  /// L'ultima lettura delle preferenze: una risposta più vecchia non scrive
  /// sopra una più nuova.
  _preferencesRead = 0;
  /// L'ultimo gesto che aspetta il foglio (un riempimento, un taglio
  /// incollato): le formiche attorno camminano finché non risponde.
  _waiting: Waiting | null = null;
  /// La colonna dove una serie di Tab è cominciata: Invio ci torna.
  _tabStart: number | null = null;
  /// Il disegno chiesto dallo scorrimento, uno per fotogramma.
  _renderFrame: number | null = null;
  /// Le righe disegnate restano: ognuna ricorda le sue celle, che cambiano
  /// solo se cambia ciò che mostrano (`_drawRow`).
  readonly _drawnRows = new WeakMap<HTMLElement, DrawnRow>();
  /// Un numero per ogni oggetto letto (la cella della finestra, lo stile, la
  /// carta): la firma di una cella li confronta per identità.
  readonly _refIds = new WeakMap<object, number>();
  _nextRefId = 1;
  /// Cresce quando cambia ciò che una cella mostra senza che cambino i suoi
  /// dati: la lingua (le descrizioni dei commenti).
  _cellEpoch = 0;
  /// Il foglio delle righe disegnate: un altro foglio le rifà tutte.
  _drawnSheet: string | null = null;
  /// I fili delle colonne della carta, per colonna: quelli delle colonne
  /// disegnate, nella carta del corpo o in quella della colonna ferma.
  readonly _paperRules = new Map<number, { readonly element: HTMLElement; left: number }>();
  _readOnly = false;
  /// Perché il foglio non si cambia, quando lo dice chi lo monta (la
  /// Visualizzazione): un tasto che scriverebbe lo mostra, al più ogni
  /// `READ_ONLY_NOTICE_GAP` ms. Senza, la sola lettura resta muta.
  _readOnlyNotice: string | null = null;
  _readOnlyNoticeAt = -Infinity;
  /// L'effetto di un comando, da chi conosce il catalogo
  /// (`setCommandEffects`): in sola lettura passano soltanto `legge` e
  /// `mostra`, e le finestre di `_readOnlyDialogs`.
  _effectOf: (id: string) => GridCommandEffect | undefined = () => undefined;
  _readOnlyDialogs: ReadonlySet<string> = new Set();
  _destroyed = false;
  _providerCommitTail: Promise<void> = Promise.resolve();
  /// Annulla e ripeti dei gesti sulle celle. Un passo «nel giornale» è un
  /// comando che il provider ha ancora in cima al suo giornale (una formula
  /// scritta nella sessione a comandi): lo annulla il provider. Gli altri si
  /// annullano scrivendo l'input di prima, anche dopo che un salvataggio ha
  /// messo il giornale nei byte (IMP-027).
  _undo: HistoryStep[] = [];
  _redo: HistoryStep[] = [];
  /// Il gesto del puntatore sulle celle: una selezione che si allarga
  /// (celle, righe o colonne intere) o il quadratino di riempimento tirato.
  _drag: CellDrag | null = null;
  /// Dove stava il riquadro all'ultimo evento del gesto: se al rilascio sta
  /// altrove, ciò che c'è sopra ha cambiato misura e la cella sotto il punto
  /// fermo può essere un'altra.
  _dragSeen: { readonly left: number; readonly top: number } | null = null;
  _resize: ResizeDrag | null = null;
  /// Il dito giù, finché non è un tocco, un tocco lungo o uno scorrimento.
  _touch: TouchPress | null = null;
  /// L'ultimo puntatore è stato un dito: il quadratino non si mostra, perché
  /// col dito il riempimento si fa dal menu.
  _touchLast = false;
  /// Le due maniglie del tocco lungo, agli angoli della selezione.
  _grips = false;
  /// La cella che dichiara sua la cella aperta (`aria-owns`), finché è aperta:
  /// l'elemento disegnato e la sua posizione, perché ogni cella rifatta dal
  /// disegno porti lo stesso attributo.
  _editorOwner: { readonly cell: HTMLElement; readonly position: GridPosition } | null = null;
  /// L'ultimo tocco su una cella, per il doppio tocco che la apre.
  _lastTap: { readonly at: number; readonly position: GridPosition } | null = null;
  /// Gli altri intervalli di una selezione a più intervalli, sul foglio
  /// mostrato; quello in cui si lavora è `_selection`.
  _others: GridRange[] = [];
  /// Maiusc+F8: i movimenti tengono gli intervalli già scelti.
  _adding = false;
  /// Lo scorrimento mentre il gesto esce dal bordo della griglia.
  _dragScroll: ReturnType<typeof setInterval> | null = null;
  /// Il catalogo dei comandi sulla selezione, come il provider l'ha dato.
  _commands: GridCommandState[] = [];
  _commandsLoad: Promise<void> | null = null;
  _commandsQueued = false;
  /// Il giornale confermato è di comandi: annulla e ripeti sono del provider.
  _confirmedCommands = false;
  /// Le richieste in coda che porteranno la sessione ai comandi.
  _pendingCommandMode = 0;
  _frame: SheetFrame = {
    view: DEFAULT_SHEET_VIEW,
    zoom: 1,
    rowHeader: ROW_HEADER_WIDTH,
    columnHeader: COLUMN_HEADER_HEIGHT,
    frozenRows: 0,
    frozenColumns: 0,
    frozenHeight: 0,
    frozenWidth: 0,
  };
  /// La famiglia di caratteri della griglia, per un carattere del file che manca.
  _fallbackFont: string | null = null;
  /// La carta su cui i colori del file si portano, nell'aspetto adattato.
  _paper: Adapter | null = null;
  /// Le immagini lette, per impronta: restano fra una finestra e l'altra, e
  /// l'host non le rimanda.
  readonly _media = new GridMediaCache();
  /// Le finestre lette hanno portato immagini nuove: quelle a cui ne
  /// mancano si possono richiedere.
  _mediaAdded = false;
  /// L'elenco degli oggetti del foglio, per chi non li vede.
  readonly _objectsSummary: HTMLElement;
  /// L'oggetto selezionato (`objectKey`): la tastiera è sua finché c'è.
  _selectedObject: string | null = null;
  _objectGesture: ObjectGesture | null = null;
  /// Dove un oggetto spostato si mostra finché la finestra riletta non lo
  /// porta lì: vale finché l'oggetto è ancora quello di prima.
  _placed: { readonly key: string; readonly before: GridObject; readonly rect: ObjectRect; readonly zone: Zone } | null = null;
  /// Il testo di una casella di testo che si scrive.
  _objectText: OpenObjectText | null = null;
  /// Ciò che si dice a chi non vede quando un oggetto si seleziona.
  readonly _objectsAnnounce: HTMLElement;
  /// L'avviso di una bozza la cui cella è cambiata sotto, con i due pulsanti.
  readonly _draftNotice: HTMLElement;
  readonly _draftText: HTMLElement;
  /// Ciò che vive quanto la griglia e si toglie con una vita: la scheda delle
  /// note e dei commenti.
  readonly _life: Lifetime = openLifetime();
  /// I segni della selezione, che restano e scivolano (`grid-motion.ts`).
  readonly _marks: MarksMotion;
  /// Il prossimo disegno dei segni salta al bersaglio: una selezione rimessa
  /// dall'host. Anche il cambio di foglio salta (`_marksSheet`).
  _marksJump = true;
  _marksSheet: string | null = null;
  /// La molla del prossimo disegno dei segni, se non è `GLIDE`: `SLIDE`
  /// quando una misura tirata sposta le colonne o le righe (griglia T5).
  _marksSpring: Spring | null = null;
  /// Il pennello acceso e da dove prende il formato (`engine-pennello.ts`).
  _paint: PaintSource | null = null;
  /// Il filtro automatico del foglio mostrato (`engine-filtro.ts`).
  _filter: FilterTracking | null = null;
  /// Lo zoom mostrato prima che il foglio risponda (`engine-zoom.ts`).
  readonly _zoom = newZoomState();
  /// Le celle scritte che aspettano il provider (griglia T5), per foglio,
  /// riga e colonna: l'anteprima che `_showWritten` ha messo nella finestra.
  _written = new Map<string, WrittenCell>();
  /// Le anteprime di una formula scritta: tenui finché il provider non le
  /// rilegge (la sua cella è un oggetto nuovo).
  _pendingCells = new WeakSet<GridBytesCell>();
  /// Le misure tirate che aspettano il provider (griglia T5), dalla più
  /// vecchia: valgono subito nelle misure della griglia, e la più nuova vince.
  _sizePreviews: SizePreview[] = [];
  _sizeTickets = 0;
  /// La misura dell'etichetta di un bordo tirato all'ultimo disegno, nel
  /// verso del bordo, per metterla dentro il riquadro senza misurarla prima
  /// che ci sia.
  _resizeLabelSize = 0;

  constructor(parent: HTMLElement, options: GridEngineOptions) {
    const signal = this._abort.signal;
    this._options = options;
    this._measures = readMeasures(parent);
    this._root = document.createElement("div");
    this._root.className = "grid-surface";
    this._notice = document.createElement("p");
    this._notice.className = "grid-notice";
    this._notice.setAttribute("role", "status");
    this._notice.hidden = true;
    this._draftNotice = document.createElement("div");
    this._draftNotice.className = "grid-draft-notice";
    this._draftNotice.setAttribute("role", "alert");
    this._draftNotice.hidden = true;
    this._draftText = document.createElement("p");
    this._draftNotice.append(
      this._draftText,
      textButton({ label: t("grid.draft.keep"), kind: "primary", onPress: () => this._keepDraft() }),
      textButton({ label: t("grid.draft.take"), onPress: () => this._takeTheirs() }),
    );
    this._trayHost = document.createElement("div");
    this._trayHost.className = "grid-tray-host";
    this._sheetBar = document.createElement("div");
    this._sheetBar.className = "grid-sheets";
    this._sheetBar.hidden = true;

    const formula = document.createElement("div");
    formula.className = "grid-formula-bar";
    // La casella del nome: mostra la cella attiva, e ci si scrive per andare
    // altrove con la regola di Ctrl+G (`name-box.ts`).
    this._nameBox = new NameBox({
      go: (params) => this.run(GO_TO_COMMAND, params),
      back: () => this.focus(),
    }, this._abort.signal);
    // Chi va nella casella del nome sta scegliendo un'altra cella.
    this._nameBox.input.addEventListener("focus", () => { if (!this._waitsFormula()) this._dropLeap(); }, { signal });
    this._formulaHost = document.createElement("div");
    this._formulaHost.className = "grid-formula-editor";
    this._formulaControls = new FormulaControls({
      insertFunction: options.onInsertFunction || options.onDialog ? (anchor) => this._insertFunction(anchor) : null,
      cancel: () => this._cancelInPlace(),
      confirm: () => this._confirmInPlace(),
    }, signal);
    this._fxButton = this._formulaControls.elements[0]!;
    this._formulaAid = this._createFormulaAid();
    formula.append(this._nameBox.input, this._nameBox.error, ...this._formulaControls.elements, this._formulaHost);

    this._viewport = document.createElement("div");
    this._viewport.className = "grid-viewport";
    this._viewport.tabIndex = 0;
    this._viewport.setAttribute("role", "grid");
    this._viewport.setAttribute("aria-label", t("grid.surface"));
    const part = (className: string, hidden = true): HTMLElement => {
      const element = document.createElement("div");
      element.className = className;
      if (hidden) element.setAttribute("aria-hidden", "true");
      return element;
    };
    this._plane = part("grid-plane", false);
    this._plane.setAttribute("role", "presentation");
    this._head = part("grid-head", false);
    this._body = part("grid-rows", false);
    const body = part("grid-marks-body");
    this._layers = { body, top: part("grid-marks-top"), left: part("grid-marks-left"), corner: part("grid-marks-corner") };
    this._lifts = { body, top: part("grid-lift-top"), left: part("grid-lift-left"), corner: part("grid-lift-corner") };
    this._fixed = part("grid-fixed");
    this._marks = createMarksMotion({
      layers: this._layers,
      lifts: this._lifts,
      lifetime: this._life,
      bands: () => this._bands(),
      title: (kind) => (kind === "handle" ? t("grid.fill.handle") : null),
    });
    this._sheetPaper = part("grid-paper");
    this._paperRulesHost = part("grid-paper-rules", false);
    this._sheetPaper.append(this._paperRulesHost);
    this._paperTop = part("grid-paper-top");
    this._paperCorner = part("grid-paper-corner");
    this._paperLeft = part("grid-paper-left");
    const leftStrips = [part("grid-paper-left-head", false), part("grid-paper-left-cells", false)];
    this._paperLeft.append(...leftStrips);
    this._paperStrips = [this._sheetPaper, ...leftStrips];
    // La testa prima del corpo, per chi legge: `sticky` e `z-index` la tengono
    // sopra comunque. La sua carta sta sotto le sue righe, i suoi livelli
    // dopo.
    this._head.append(this._paperTop, this._paperCorner, this._layers.top, this._lifts.top, this._layers.corner, this._lifts.corner);
    this._corner = document.createElement("div");
    this._corner.className = "grid-corner";
    this._cellEditorHost = document.createElement("div");
    this._cellEditorHost.className = "grid-cell-editor";
    this._cellEditorHost.id = `grid-${this._options.surfaceId}-editor`;
    this._cellEditorHost.hidden = true;
    this._cellEditorHost.setAttribute("aria-hidden", "true");
    this._cellEditorFrame = part("grid-cell-editor-frame");
    this._cellEditorField = part("grid-cell-editor-text", false);
    this._cellEditorHost.append(this._cellEditorFrame, this._cellEditorField);
    this._plane.append(this._head, this._body, body, this._paperLeft, this._layers.left, this._lifts.left, this._fixed, this._cellEditorHost);
    // La carta prima del piano, nel riquadro: `structure.css` dice perché.
    this._viewport.append(this._sheetPaper, this._plane);
    this._objectsSummary = document.createElement("p");
    this._objectsSummary.className = "grid-objects-summary sr-only";
    this._objectsSummary.id = `grid-${options.surfaceId}-objects`;
    this._objectsAnnounce = document.createElement("p");
    this._objectsAnnounce.className = "grid-objects-announce sr-only";
    this._objectsAnnounce.setAttribute("role", "status");
    this._root.append(this._trayHost, this._notice, this._draftNotice, formula, this._viewport, this._objectsSummary, this._objectsAnnounce, this._sheetBar);
    parent.replaceChildren(this._root);
    this._root.addEventListener("keydown", (event) => this._captureKey(event), { signal, capture: true });
    // Le preferenze si rileggono quando una delle due cambia: tutte le
    // griglie aperte, dal gesto dopo, senza riaprire il foglio.
    this._life.add(onEvent("setting_changed", (event) => {
      if (event.key === COPY_MARK_KEY || event.key === SELECTION_SPEED_KEY) void this._loadPreferences();
    }));
    void this._loadPreferences();
    this._stopLanguage = onLanguage(() => {
      this._cellEpoch += 1;
      this._viewport.setAttribute("aria-label", t("grid.surface"));
      this._nameBox.relabel();
      this._formulaControls.relabel();
      this._decimal = decimalSeparator(resolvedLanguage());
      this._showNotice();
      this._sheetTabs?.footer.relabel();
      if (!this._editing) this._syncFormulaBar();
      this._render();
    });

    // La barra della formula è sempre in «Modifica»: le frecce muovono il
    // cursore, Invio e Tab confermano e spostano come nella cella.
    const formulaProfile = createFormulaProfile({
      singleLine: false,
      callbacks: {
        commit: (_value, move, arrow) => this._commitAndMove(move, arrow),
        cancel: () => this._finishEditing(false, "input"),
        // Alt+Invio e F4 in sola lettura: come una battuta (`beforeinput`).
        refused: () => this._noticeReadOnly(),
      },
      completions: this._formulaSources(),
      hintParent: this._root,
    });
    this._formulaProfiles.formula = formulaProfile;
    this._formulaEditor = createTextEngine(this._formulaHost, {
      onChange: (change) => this._draftFromEditor("formula", change.text),
      onSelectionChange: () => {},
      theme: options.theme,
      field: true,
      extensions: () => formulaProfile.extensions(),
    });
    this._cellTheme = options.theme;

    // Le righe si disegnano nel gestore dello scorrimento, non in un
    // fotogramma dopo: quelle nuove ci sono già nel fotogramma che le mostra.
    // Il resto (i segni, gli oggetti, la cella aperta) nel fotogramma. Il
    // caricamento chiede le sue misure prima che le righe scrivano: dopo,
    // obbligherebbe il browser a impaginare dentro il gestore.
    this._viewport.addEventListener("scroll", () => {
      void this._loadViewport();
      const view = this._readView();
      this._scrollView = view;
      if (this._workbook) this._renderRows(this._selectedRange(), true, view, Infinity, GRID_FRAME_NEW_ROWS);
      // Sotto il puntatore fermo passa un'altra cella: il gesto la prende.
      if (this._drag) this._dragTo(this._drag);
      this._scheduleRender();
    }, { signal });
    // L'editor della cella e il campo di una casella di testo stanno dentro la
    // griglia, e i loro eventi salgono fin qui: battute, clic per spostare il
    // cursore, appunti. Sono loro, e la griglia non li legge come gesti sulle
    // celle (riaprirebbe la cella, la chiuderebbe, o taglierebbe la selezione
    // invece del testo).
    const grid = <E extends Event>(handler: (event: E) => void) => (event: E) => {
      const on = event.target;
      if (on instanceof Element && (this._cellEditorHost.contains(on) || on.closest(".grid-object-text-editor"))) return;
      handler(event);
    };
    this._viewport.addEventListener("keydown", grid((event) => this._keydown(event)), { signal });
    this._viewport.addEventListener("pointerdown", grid((event) => this._pointerDown(event)), { signal });
    this._viewport.addEventListener("pointermove", grid((event) => this._pointerMove(event)), { signal });
    this._viewport.addEventListener("pointerup", (event) => this._pointerUp(event, true), { signal });
    this._viewport.addEventListener("pointercancel", (event) => this._pointerUp(event, false), { signal });
    // Col dito chi decide se il foglio scorre è `touch-action` (la griglia
    // dice `pan-x pan-y`); la presa di una maniglia invece è geometrica, e
    // la si ferma qui: un dito solo sulla maniglia la tira, non fa scorrere.
    // Due dita (lo zoom del sistema) passano.
    this._viewport.addEventListener("touchstart", (event) => {
      const finger = event.touches.length === 1 ? event.touches[0] : null;
      if (finger && this._gripAt(finger.clientX, finger.clientY)) event.preventDefault();
    }, { signal, passive: false });
    // Il tocco lungo mette le maniglie, non il menu: né quello del sistema né
    // quello dell'editor. Il mouse e la tastiera aprono il menu come sempre.
    this._viewport.addEventListener("contextmenu", (event) => {
      if (this._touch || ("pointerType" in event && (event as PointerEvent).pointerType === "touch")) event.preventDefault();
    }, { signal });
    this._viewport.addEventListener("mousedown", (event) => this._keepBarFocus(event), { signal });
    this._viewport.addEventListener("wheel", (event) => this._wheelZoom(event), { signal, passive: false });
    this._life.add(() => this._stopZoomGesture());
    this._life.add(() => this._stopDragScroll());
    this._life.add(() => this._cancelTouch());
    // Mentre un salto aspetta gli appunti vanno in coda, anche dalla cella
    // che la coda ha aperto: prima che li prenda il suo campo.
    this._root.addEventListener("contextmenu", (event) => this._holdMenu(event), { signal, capture: true });
    for (const kind of ["copy", "cut", "paste"] as const) {
      this._viewport.addEventListener(kind, (event) => {
        if (this._leapClipboard(kind, event)) event.stopImmediatePropagation();
      }, { signal, capture: true });
    }
    this._viewport.addEventListener("copy", grid((event) => this._copy(event)), { signal });
    this._viewport.addEventListener("cut", grid((event) => this._cut(event)), { signal });
    this._viewport.addEventListener("paste", grid((event) => this._paste(event)), { signal });
    this._viewport.addEventListener("dblclick", grid((event) => this._doubleClick(event)), { signal });
    this._formulaHost.addEventListener("focusin", () => this._enterFormulaBar(), { signal });
    // Come la cella qui sotto: chi va all'avviso sta scegliendo che cosa resta.
    this._formulaHost.addEventListener("focusout", (event) => {
      if (event.relatedTarget instanceof Node && this._draftNotice.contains(event.relatedTarget)) return;
      this._commitAfterBlur("formula");
    }, { signal });
    // In sola lettura la barra della formula non cambia, e lo dice come la
    // cella (il simulatore, `xlsx-edit.js`): non resta muta sotto le dita.
    this._formulaHost.addEventListener("beforeinput", () => {
      if (this._readOnly) this._noticeReadOnly();
    }, { signal });
    // Un clic altrove, o il fuoco che se ne va, conferma la cella, come la
    // barra della formula; non quando il fuoco passa alla barra.
    this._cellEditorHost.addEventListener("focusout", (event) => {
      if (
        event.relatedTarget instanceof Node
        && (this._formulaHost.contains(event.relatedTarget) || this._draftNotice.contains(event.relatedTarget))
      ) return;
      this._commitAfterBlur("cell");
    }, { signal });
    attachCommentCards({
      root: this._viewport,
      lifetime: this._life,
      comment: (cell) => {
        const position = this._positionOf(cell);
        return position ? this._workbookCell(position)?.bytes?.comment ?? null : null;
      },
      address: (cell) => {
        const position = this._positionOf(cell);
        return position ? cellA1(position) : "";
      },
      serves: (id) => this.commandable() && this._commands.some((command) => command.id === id && command.enabled),
      run: (id, params) => this.run(id, JSON.stringify(params)),
      edit: (cell) => {
        const position = this._positionOf(cell);
        if (!position) return;
        const threaded = cell.dataset.comment === "thread";
        const open = (): void => {
          this._select(position, false);
          this.focus();
          this.openDialog(threaded ? "comment" : "note", JSON.stringify({ threaded }));
        };
        if (!this._afterFormula(this._closed(open))) open();
      },
    });
  }
  setDoc(source: string): void {
    if (this._destroyed) return;
    this._openWorkbook(source, true);
  }

  /// Il campo della cella aperta, creato adesso se non c'è ancora: soltanto
  /// chi apre una cella lo chiede.
  get _cellEditor(): TextEngine {
    this._cellEngine ??= this._createCellEditor();
    return this._cellEngine;
  }

  /// Se il campo della cella aperta è già nato (le prove lo guardano).
  cellEditorMounted(): boolean {
    return this._cellEngine !== null;
  }

  syncDoc(update: { readonly text: string; readonly operation: TextOperation | null } | string): void {
    if (this._destroyed) return;
    const source = typeof update === "string" ? update : update.text;
    // Il giornale che la griglia ha già, sugli stessi byte: niente da fare.
    // Altrimenti è cambiato altrove (un altro riquadro, un salvataggio che
    // l'ha messo nei byte, una ricarica) e la griglia si riapre.
    if (source === this._journal && this._currentBase() === this._bytesBase) return;
    this._openWorkbook(source, false);
  }

  getDoc(): string { return this._journal; }

  /// Il giornale con dentro la cella aperta, come lo scriverebbe la sua
  /// conferma; `null` se la cella non tiene niente di nuovo, o se la conferma
  /// passa dal provider (una sessione a comandi, una formula): allora la
  /// bozza tiene l'ultimo giornale accettato. Non cambia niente.
  pendingText(): string | null {
    const editing = this._editing;
    if (this._destroyed || !editing || editing.draft === editing.original || this._readOnly || !this._view) return null;
    if (this._commandMode() || this._writeRefusal(editing.position)) return null;
    const coordinate = coordinateAt(this._sheet(), editing.position);
    if (!coordinate) return null;
    const after = fileInput(editing.draft, this._decimal);
    const current = this._workbookCell(editing.position)?.bytes.input ?? "";
    try {
      const journal = parseGridJournal(this._journal);
      if (after.startsWith("=") && gridJournalEntry(journal, coordinate)?.before !== after) return null;
      return after === current ? this._journal : gridJournalText(recordGridJournal(journal, coordinate, current, after));
    } catch {
      return null;
    }
  }

  /// Conferma adesso la cella aperta, come Invio senza spostarsi. La
  /// conferma arriva al giornale definitivo col suo turno della coda del
  /// provider (subito in anticipo per un valore, soltanto allora per una
  /// formula o in una sessione a comandi): la promessa dice quando, e chi
  /// salva o chiude la sessione la aspetta. Rifiuta se ciò che si è premuto
  /// dopo un salto non è entrato: la formula che non si legge è ancora nella
  /// cella aperta (`_heldWritten`). `keepOpen`: `_recordOpen`.
  commitPending(keepOpen = false): Promise<void> | undefined {
    if (this._destroyed || !this._pendingNow()) return undefined;
    // Il testo tenuto da un salto si scrive quando è arrivato, e `done`
    // aspetta che sia applicato.
    const leap = this._leaping;
    if (leap && this.holding()) {
      const written = this._heldWritten(leap).then(() => {
        const last = this.commitPending(keepOpen);
        return last && this._inTime(last);
      });
      // Chi non la aspetta non lascia un rifiuto di nessuno.
      written.catch(() => {});
      return written;
    }
    const ticket = this._bytesTickets;
    // Una formula si prova anche qui: una che non si legge resta nella sua
    // cella aperta, e chi salva lo sa (`grid.leap.formula`).
    const editing = this._editing;
    if (editing) {
      const writing = keepOpen && this._writingIn(editing);
      this._notGiven(() => this._confirmChecked(editing, () => keepOpen ? this._recordOpen(writing) : this._finishEditing(true, "input", false)));
    }
    this._notGiven(() => this._finishObjectText(true));
    if (this._leaping && this.holding()) return this.commitPending(keepOpen);
    if (this._leapWrites) {
      const written = this._inTime(this._writesSettled());
      written.catch(() => {});
      return written;
    }
    return this._bytesTickets !== ticket ? this._providerCommitTail : undefined;
  }

  /// Vero se una scrittura confermata non è ancora alla sessione: passa dal
  /// provider, o una riapertura fallita l'ha lasciata fuori. Un valore che è già
  /// nel giornale no.
  inFlight(): boolean {
    return !this._destroyed && (this._writesQueued > 0 || this._lost);
  }

  /// Quando niente è più in viaggio, nemmeno ciò che una riapertura riporta:
  /// chi conta in `_writesQueued` sta sempre nella coda. Rifiuta dopo
  /// `HELD_WAIT`.
  writesLanded(): Promise<void> {
    return this._inTime((async () => {
      do await this._writesSettled(); while (this._writesQueued > 0 && !this._destroyed);
    })());
  }

  /// Cambia a ogni battuta e a ogni gesto che scrive. Non quando la griglia
  /// porta avanti ciò che ha già (la formula provata che si scrive, la coda):
  /// per chi aspetta sono le stesse modifiche.
  writesMark(): string {
    return String(this._given);
  }

  /// Quante scritture non sono entrate finora, e perché l'ultima: chi conferma
  /// confronta prima e dopo (`commitPending`), perché a un rifiuto il giornale
  /// torna quello di prima e da solo non lo dice.
  refusal(): { readonly count: number; readonly reason: string } {
    return this._refused;
  }

  /// Avvisa di ogni scrittura rifiutata che il foglio non tiene più, col testo,
  /// e subito di quelle di un attimo fa: chi mette via il foglio lo fa spesso
  /// registrare prima, e la striscia sparisce con lui senza che nessuno l'abbia
  /// letta.
  watchRefused(listener: (refused: RefusedText) => void): () => void {
    this._refusedWatchers.add(listener);
    for (const { refused, at } of this._unread.splice(0)) if (performance.now() - at < UNREAD_MS) listener(refused);
    return () => this._refusedWatchers.delete(listener);
  }

  /// Ciò che si è scritto e il foglio tiene ancora fuori dal documento: la cella
  /// o la casella di testo aperta, o ciò che una riapertura fallita ha lasciato
  /// indietro.
  openText(): string | null {
    const draft = this.editingDraft();
    if (draft !== null) return shownText(draft);
    const box = this._objectDraft();
    if (box !== null) return shownText(box);
    return this._lost ? refusedText([...this._carried, ...this._unpublished], this._decimal) : null;
  }

  /// Avvisa a ogni cambio del testo della cella aperta, con `true` finché
  /// ce n'è di non confermato, e subito se ce n'è già (un foglio che torna da
  /// parte con una formula rifiutata). Il disposer ferma gli avvisi.
  watchPending(listener: (pending: boolean) => void): () => void {
    this._pendingWatchers.add(listener);
    if (this._pendingNow()) {
      this._pendingSaid = true;
      listener(true);
    }
    return () => this._pendingWatchers.delete(listener);
  }

  /// Se c'è del testo battuto e non ancora scritto, in una cella o in una
  /// casella: Annulla lo toglie anche quando la cartella non ha passi.
  hasPending(): boolean { return !this._destroyed && this._pendingNow(); }

  _pendingNow(): boolean {
    const editing = this._editing;
    return this.holding() || (editing !== null && editing.draft !== editing.original) || this._objectDraft() !== null;
  }

  /// Ogni battuta conta (la sessione riarma la bozza su ogni cambio); quando
  /// non resta niente lo si dice una volta.
  _pendingChanged(): void {
    const pending = this._pendingNow();
    if (!pending && !this._pendingSaid) return;
    this._pendingSaid = pending;
    for (const listener of [...this._pendingWatchers]) listener(pending);
  }

  selection(): GridSelection {
    const { anchor, focus, active } = this._selection;
    return active
      ? { anchor: { ...anchor }, focus: { ...focus }, active: { ...active } }
      : { anchor: { ...anchor }, focus: { ...focus } };
  }

  /// Le celle tagliate in attesa di un incolla, sul foglio di adesso, o
  /// `null`: lo stesso segno della Tabella (`TableFrame.cutRange`).
  cutRange(): { r0: number; c0: number; r1: number; c1: number } | null {
    const mark = this._cutMark;
    return mark && mark.sheet === this._sheet().id ? tableRange(mark.range) : null;
  }

  /// Quanti intervalli sono scelti (Ctrl+clic, Maiusc+F8).
  rangeCount(): number {
    return this._others.length + 1;
  }

  /// Il modo della cella: «Pronto», «Inserisci», «Modifica» o «Punta».
  editMode(): GridEditMode {
    if (this._editing && this._pointing) return "point";
    return this._editing?.mode ?? "ready";
  }

  /// La bozza della cella aperta, o `null` a cella chiusa.
  editingDraft(): string | null {
    return this._editing?.draft ?? null;
  }

  /// La Visualizzazione del riquadro: la radice porta `data-mode`, come
  /// `.xl[data-mode="visualizzazione"]` del simulatore. La sola lettura la
  /// decide chi monta la griglia (`setReadOnly`), che sa anche quella del file.
  setViewing(on: boolean): void {
    if (on) this._root.dataset.mode = "visualizzazione";
    else delete this._root.dataset.mode;
  }

  renderedCellCount(): number {
    return this._viewport.querySelectorAll(".grid-cell").length;
  }

  focus(): void {
    if (this._destroyed) return;
    // Mentre un salto aspetta i tasti passano dal foglio (`_takeFocus`).
    if (this._leaping) {
      if (!this._viewport.contains(document.activeElement)) this._viewport.focus();
      return;
    }
    // Una cella aperta (Inserisci funzione l'ha appena cominciata) tiene il
    // fuoco nel suo campo: la griglia lo prenderebbe chiudendola.
    if (this._editing) (this._editing.owner === "cell" ? this._cellEditor : this._formulaEditor).focus();
    else if (this._objectText) this._objectText.field.focus({ preventScroll: true });
    else this._viewport.focus();
  }

  /** Il testo della selezione da leggere ([`selectionText`]), o `null` oltre il tetto. */
  selectedText(): { primary: string; secondary: string[] } | null {
    if (this._destroyed || !this._workbook) return null;
    const range = normalizedSelection(this._selection);
    const cells = (range.rowEnd - range.rowStart + 1) * (range.columnEnd - range.columnStart + 1);
    if (cells > SELECTED_TEXT_CELLS) return null;
    return { primary: selectionText(this._selection, (position) => this._cellAt(position)), secondary: [] };
  }

  setReadOnly(requested: boolean, notice: string | null = null): void {
    const readOnly = requested;
    const changed = readOnly !== this._readOnly;
    this._readOnly = readOnly;
    this._readOnlyNotice = readOnly ? notice : null;
    // Lo zoom della Visualizzazione era solo da guardare: si torna a quello del file.
    if (changed && !readOnly) this.previewZoom(null);
    // Una cella bloccata resta bloccata anche tornando in Modifica.
    const locked = !readOnly && this._workbook ? Boolean(this._workbookCell(this._active())?.bytes?.lock) : false;
    this._formulaEditor.setReadOnly(readOnly || locked);
    this._cellEngine?.setReadOnly(readOnly);
    this._sheetTabs?.footer.setReadOnly(readOnly);
    this._formulaControls.setReadOnly(readOnly);
    this._root.dataset.readOnly = String(readOnly);
    this._viewport.setAttribute("aria-readonly", String(readOnly));
    if (readOnly) {
      // La formula in prova non entrerà, né ciò che si è premuto dopo.
      if (this._leaping && this._waitsFormula()) this._loseLeap(this._leaping);
      const editing = this._editing;
      this._finishEditing(false, "input");
      // Chi può aspettare l'ha fatta registrare prima (`afterHeld`): ciò che
      // resta aperto non entrerà più, e si dice col suo testo.
      if (editing && editing.draft !== editing.original) this._refuseWrite(t("grid.draft.locked"), shownText(editing.draft));
      this._loseObjectText(t("grid.draft.locked"));
      this.stopPaint();
      // Uno zoom non ancora scritto non si può più scrivere.
      this.previewZoom(null);
    }
    // Quali comandi si danno cambia con la sola lettura: la barra si rilegge.
    if (changed && !this._destroyed) this._options.onCommands?.();
  }

  setTheme(theme: Theme): void {
    this._formulaEditor.setTheme(theme);
    this._cellTheme = theme;
    this._cellEngine?.setTheme(theme);
    this._root.dataset.theme = theme;
  }

  /// La carta del tema nell'aspetto adattato, o `null` negli altri: le celle
  /// si ridipingono soltanto se cambia.
  setPaper(paper: Paper | null): void {
    const next = paper ? adapter(paper) : null;
    if (next === this._paper) return;
    this._paper = next;
    this._render();
  }

  /// In sola lettura la storia delle celle non si muove: lo dice, come il
  /// rifiuto della storia del provider (`_documentHistory`).
  _refuseHistory(): false {
    this._noticeReadOnly();
    return false;
  }

  undo(): boolean { return this._undoAfter(this._refused.count); }

  /// Annulla, dato quando i rifiuti erano `refused`: se una scrittura di prima
  /// non è entrata il passo non si fa, o ne toglierebbe uno più vecchio.
  _undoAfter(refused: number): boolean {
    if (this._afterLeap(this._closed(() => this._undoAfter(refused)))) return true;
    if (this._readOnly && !this._providerHistory()) return this._refuseHistory();
    if (this._closesFirst(() => { this._undoAfter(refused); })) return true;
    if (this._refused.count !== refused) return false;
    if (this._providerHistory()) return this._documentHistory(UNDO, refused);
    if (this._refuseStaleHistory()) return false;
    return this._history(this._undo, this._redo, UNDO, (step) => this._commit(inverseGridPatches(step.patches), "undo", false));
  }

  redo(): boolean { return this._redoAfter(this._refused.count); }

  _redoAfter(refused: number): boolean {
    if (this._afterLeap(this._closed(() => this._redoAfter(refused)))) return true;
    if (this._readOnly && !this._providerHistory()) return this._refuseHistory();
    if (this._closesFirst(null)) return true;
    if (this._refused.count !== refused) return false;
    if (this._providerHistory()) return this._documentHistory(REDO, refused);
    if (this._refuseStaleHistory()) return false;
    return this._history(this._redo, this._undo, REDO, (step) => this._commit(step.patches, "redo", false));
  }

  /// Il catalogo dei comandi sulla selezione: vuoto se la sessione non ne
  /// serve.
  commands(): readonly GridCommandState[] {
    return this._commands;
  }

  /// Lo stile della cella attiva, per lo stato dei controlli della barra.
  activeStyle(): GridBytesStyle | undefined {
    return this._workbookCell(this._active())?.style;
  }

  /// La cella attiva ha un commento (il menu del tasto destro del vassoio).
  activeComment(): boolean {
    return this._workbookCell(this._active())?.bytes?.comment != null;
  }

  /// Dove il vassoio si monta, sopra la barra della formula.
  trayHost(): HTMLElement {
    return this._trayHost;
  }

  /// La vista del foglio mostrato.
  sheetView(): GridSheetView {
    return this._sheetView();
  }

  /// Il lettore dei PDF per l'anteprima di stampa, se la shell ne ha uno.
  pdfLoader(): PdfEngineLoader | null {
    return this._options.pdf ?? null;
  }

  /// L'esportazione in PDF, se la shell la offre adesso.
  pdfExport(): (() => void) | null {
    const exporting = this._options.exportPdf;
    if (!exporting || !this._bytes || !exporting.available()) return null;
    const give = (): void => {
      if (this._destroyed || this._afterFormula(give) || this._triedFirst(give, { moves: true })) return;
      this._closeWriting();
      exporting.run();
    };
    return give;
  }

  /// L'oggetto selezionato, per le schede che lo cambiano.
  selectedObject(): GridObject | null {
    return this._objects().find((object) => objectKey(object) === this._selectedObject) ?? null;
  }

  /// Le tabelle lette del foglio mostrato.
  tables(): readonly GridTable[] {
    return this._view?.sheets[this._sheetIndex]?.tables ?? [];
  }

  /// Ciò che vale per la cartella; `null` finché nessuna sessione è mostrata.
  book(): GridBook | null {
    return this._shownSession?.book ?? null;
  }

  /// I fogli nascosti della cartella, per scoprirli.
  hiddenSheets(): readonly { id: string; name: string }[] {
    const session = this._shownSession;
    if (!session) return [];
    return session.sheets
      .filter((sheet) => session.hidden.includes(sheet.id))
      .map((sheet) => ({ id: sheet.id, name: sheet.name }));
  }

  /// Dice alla griglia l'effetto di ogni comando e le finestre scritte a
  /// mano che non cambiano niente: in sola lettura lascia passare soltanto
  /// quelli. Senza, in sola lettura non passa niente.
  setCommandEffects(effectOf: (id: string) => GridCommandEffect | undefined, readOnlyDialogs: Iterable<string> = []): void {
    this._effectOf = effectOf;
    this._readOnlyDialogs = new Set(readOnlyDialogs);
  }

  /// Se la sessione serve dei comandi, anche in sola lettura: quelli che
  /// leggono o cambiano soltanto ciò che si vede si danno lo stesso.
  servesCommands(): boolean {
    return !this._destroyed && this._bytes !== null && this._commands.length > 0;
  }

  /// Se i comandi si possono dare adesso: una sessione che ne serve, e un
  /// documento che si modifica.
  commandable(): boolean {
    return !this._destroyed && this._bytes !== null && !this._readOnly && this._commands.length > 0;
  }

  /// La misura della parte della griglia che si vede, in pixel CSS.
  viewportSize(): { width: number; height: number } {
    return { width: this._viewport.clientWidth, height: this._viewport.clientHeight };
  }

  /// Scrive `text` dove si sta scrivendo una cella, al cursore; senza una
  /// cella aperta, apre la cella attiva con `=` e `text`: una funzione da
  /// cominciare (`SOMMA(`) o un nome definito.
  writeFormula(text: string): boolean {
    if (this._destroyed || this._readOnly || !this._workbook) return false;
    if (this._afterLeap(() => this.writeFormula(text), { text })) return true;
    if (this._editing) {
      const editor = this._editing.owner === "cell" ? this._cellEditor : this._formulaEditor;
      const written = editor.insertAtCursor(text);
      this._takeFocus(editor);
      return written;
    }
    this._beginEditing("cell", this._active(), `=${text}`);
    if (!this._editing) return false;
    this._takeFocus(this._cellEditor);
    return true;
  }

  /// Chiede al provider un comando che soltanto legge, come l'elenco delle
  /// funzioni: il risultato come testo JSON, o `null` se non arriva. La
  /// cartella, la selezione e la cronologia restano come sono.
  query(id: string, params = "{}"): Promise<string | null> {
    return this._ask(id, params).then((answer) => answer.result);
  }

  /// Come `query`, con l'errore di chi non risponde: un rifiuto del provider
  /// non è una lettura che non è arrivata (`error` nullo).
  _ask(id: string, params: string): Promise<{ readonly result: string | null; readonly error: unknown }> {
    const nothing = { result: null, error: null };
    if (!QUERIES.has(id) || !this._bytes || !this._serves(id)) return Promise.resolve(nothing);
    if (READ_WITHOUT_PARAMS.has(id) && params.trim() !== "{}") return Promise.resolve(nothing);
    const command: GridCommand = { id, params, ...this._commandSelection() };
    const epoch = this._bytesEpoch;
    return new Promise((resolve) => {
      this._enqueueProtocol(async () => {
        const host = this._options.grid;
        const state = this._bytes;
        if (!host || !state || this._destroyed || epoch !== this._bytesEpoch) {
          resolve(nothing);
          return;
        }
        try {
          const outcome = await host.gridBytesCommand(state.surface, state.instance, { revision: state.session.revision, command });
          const edit = outcome.commit.edit;
          resolve(edit.from === edit.to && !edit.inserted ? { result: outcome.result, error: null } : nothing);
        } catch (error) {
          resolve({ result: null, error });
        }
      });
    });
  }

  /// Dà il comando `id` del catalogo sulla selezione, con i parametri come
  /// testo di un oggetto JSON. Falso se il catalogo non lo serve acceso.
  command(id: string, params = "{}"): boolean {
    const go = (): void => { this.command(id, params); };
    if (GOES_TO.has(id) ? this._elsewhere(go) : this._serves(id) && this._allowed(id) && this._afterLeap(go, { moves: !this._changes(id) })) return true;
    return this._command(id, params);
  }

  /// Dà il comando `id` come `command`, e rende come è andato: il risultato
  /// del provider, o la ragione per cui non l'ha dato. Per le finestre di
  /// dialogo, che dicono il rifiuto dentro di sé e non in un avviso della
  /// griglia. `error: null` vuol dire che il comando non è arrivato: la
  /// cartella è cambiata sotto, o la griglia è stata smontata.
  run(id: string, params = "{}"): Promise<GridRun> {
    const state = this._commands.find((command) => command.id === id);
    if (!this._bytes || !this._allowed(id) || !state) return Promise.resolve({ ok: false, error: null });
    const later = (resolve: (run: GridRun) => void) => [() => void this.run(id, params).then(resolve), {
      drop: () => resolve({ ok: false, error: null }),
      moves: GOES_TO.has(id) || !this._changes(id),
    }] as const;
    if (GOES_TO.has(id) && !this._waitsFormula()) this._dropLeap();
    else if (this._leaping && !this._leaping.inside) {
      return new Promise((resolve) => {
        this._afterLeap(...later(resolve));
      });
    }
    if (!state.enabled) return Promise.resolve({ ok: false, error: state.reason ?? null });
    let answer = (_run: GridRun): void => {};
    const waiting = new Promise<GridRun>((resolve) => { answer = resolve; });
    if (this._triedFirst(...later(answer))) return waiting;
    this._closeWriting();
    return new Promise((resolve) => this._give(id, params, false, resolve));
  }

  /// Chiede alla shell la finestra `id` (`onDialog`), come la chiederebbe
  /// un comando: per le finestre che nessun comando del catalogo apre da sé.
  openDialog(id: string, params = "{}"): boolean {
    const allowed = this._readOnly ? this.servesCommands() && this._readOnlyDialogs.has(id) : this.commandable();
    if (!allowed || !this._options.onDialog) return false;
    const open = (): void => { this.openDialog(id, params); };
    if (this._afterLeap(open, { moves: true }) || this._triedFirst(open, { moves: true })) return true;
    this._closeWriting();
    this._options.onDialog({ id, params });
    return true;
  }

  /// Il riquadro della cella attiva nella finestra, per aprire il menu dalla
  /// tastiera.
  activeCellBox(): { left: number; top: number; right: number; bottom: number } | null {
    const cell = this._viewport.querySelector<HTMLElement>(".grid-cell.active");
    const box = (cell ?? this._viewport).getBoundingClientRect();
    return { left: box.left, top: box.top, right: box.right, bottom: box.bottom };
  }

  /// La cella `position` del foglio mostrato è letta: la si può aprire.
  cellRead(position: GridPosition): boolean {
    return this._workbook !== null && this._windowAt(position) !== undefined;
  }

  /// Apre in scrittura la cella `reference` del foglio `sheet`, che può non
  /// essere quello mostrato: `params` sono quelli di `selection.set` che ci
  /// porta. Finché il provider non risponde la griglia mostra la cella di
  /// prima: l'apertura è il primo gesto della coda, che aspetta la risposta e
  /// le celle; ciò che si preme dopo viene dopo. Se non ci si arriva non si
  /// apre niente. Falso se non si può nemmeno chiedere.
  openCell(sheet: string, reference: string, params: string): boolean {
    if (!this.writable()) return false;
    this._viewport.focus({ preventScroll: true });
    if (!this.command("selection.set", params)) return false;
    const open = (): void => {
      const refs = this.selectionRefs();
      if (refs.sheet === sheet && refs.active === reference) this._beginEditing("cell", this._active(), undefined, "edit");
    };
    if (!this._afterLeap(open, { moves: true })) open();
    return true;
  }

  /// Si scrive nelle celle: una cartella letta e un documento non in sola
  /// lettura.
  writable(): boolean {
    return !this._destroyed && !this._readOnly && this._workbook !== null;
  }

  /// Sceglie tutto il foglio, come l'angolo delle intestazioni.
  selectAll(): void {
    if (this._destroyed || !this._workbook || this._afterLeap(this._closed(() => this.selectAll()), { moves: true })) return;
    const sheet = this._sheet();
    if (this._selectedObject !== null) this._selectObject(null);
    this._others = [];
    this._selection = {
      anchor: { row: Math.max(0, sheet.rows.length - 1), column: Math.max(0, sheet.columns.length - 1) },
      focus: { row: 0, column: 0 },
      active: { row: this._edgeVisible("row", false), column: this._edgeVisible("column", false) },
    };
    this._syncFormulaBar();
    this._render();
    this._selectionChanged();
  }

  /// La selezione come la scrive una formula: il nome del foglio,
  /// l'intervallo e la cella attiva in A1.
  selectionRefs(): { readonly sheet: string; readonly range: string; readonly active: string } {
    return {
      sheet: this._sheet().name,
      range: rangeA1(this._selectedRange()),
      active: cellA1(this._active()),
    };
  }

  /// Porta la selezione sulla cella `reference` del foglio mostrato e la
  /// porta in vista, senza comandi: la riga Trova, che le celle le ha già.
  selectCell(reference: string): void {
    if (!this._workbook || !parseCellA1(reference) || this._elsewhere(() => this.selectCell(reference), true)) return;
    this._moves += 1;
    this._adoptSelection({ sheet: this._sheet().id, selection: reference, active: reference });
    this._ensureVisible(this._active());
  }

  /// I nomi dei fogli della cartella, nell'ordine.
  sheetNames(): readonly string[] {
    return this._shownSession?.sheets.map((sheet) => sheet.name) ?? [];
  }

  /// I fogli della cartella con il loro id, nell'ordine: i riquadri della
  /// barra destra ricevono l'id dal provider e mostrano il nome.
  sheets(): readonly { readonly id: string; readonly name: string }[] {
    return this._shownSession?.sheets.map((sheet) => ({ id: sheet.id, name: sheet.name })) ?? [];
  }

  /// Vero se la cartella è aperta in sola lettura.
  readOnly(): boolean {
    return this._readOnly;
  }

  /// Vero se il catalogo serve acceso il comando `id` adesso.
  offers(id: string): boolean {
    return this.commandable() && this._commands.some((command) => command.id === id && command.enabled);
  }

  /// L'id del foglio mostrato, o `null` prima che la cartella sia letta.
  activeSheetId(): string | null {
    return this._workbook ? this._sheet().id : null;
  }

  /// L'altezza della riga o la larghezza della colonna `index` del foglio
  /// mostrato, nei pixel della cartella; `null` se non è letta.
  lineSize(axis: "row" | "column", index: number): number | null {
    const sheet = this._sheet();
    const size = axis === "row" ? sheet.rows[index]?.height : sheet.columns[index]?.width;
    return typeof size === "number" && Number.isFinite(size) && size > 0 ? size : null;
  }

  /// Legge le due preferenze della griglia, come `TextEngine` legge le sue.
  /// Le tiene soltanto: il segno che scivola finisce la sua corsa, e la scelta
  /// nuova vale dal gesto dopo. Senza un vault, o se la lettura fallisce,
  /// restano quelle di prima.
  async _loadPreferences(): Promise<void> {
    const read = ++this._preferencesRead;
    let entries: Awaited<ReturnType<typeof settings>>;
    try {
      entries = await settings();
    } catch {
      return;
    }
    if (this._destroyed || read !== this._preferencesRead) return;
    const value = (key: string) => entries.find((entry) => entry.spec.key === key)?.value;
    this._copyMarkStyle = copyMarkOf(value(COPY_MARK_KEY));
    this._selectionSpeed = selectionSpeedOf(value(SELECTION_SPEED_KEY));
  }

  /// Toglie il tratteggio di ciò che si è copiato, se c'è.
  _dropCopyMark(): void {
    if (!this._copyMark) return;
    this._copyMark = null;
    if (this._workbook) this._updateMarks(this._selectedRange());
  }

  destroy(): void {
    if (this._destroyed) return;
    this.stopPaint();
    this._destroyed = true;
    this._dropLeap(true);
    this._stopLanguage();
    this._abort.abort();
    if (this._renderFrame !== null) cancelAnimationFrame(this._renderFrame);
    this._renderFrame = null;
    this._bytesEpoch++;
    this._closeBytes();
    this._sheetTabs?.lifetime.close();
    this._sheetTabs = null;
    this._formulaEditor.destroy();
    this._cellEngine?.destroy();
    this._cellEngine = null;
    this._media.clear();
    this._life.close();
    this._root.remove();
  }

  /// La vista del foglio mostrato, come l'ultima finestra letta la dà.
  _sheetView(): GridSheetView {
    return this._view?.sheets[this._sheetIndex]?.view ?? DEFAULT_SHEET_VIEW;
  }

  /// Le unioni lette del foglio mostrato.
  _merges(): readonly GridMerge[] {
    return this._view?.sheets[this._sheetIndex]?.merges ?? [];
  }

  /// I bordi da disegnare attorno alla cella, o all'unione che finisce in
  /// `lastRow` e `lastColumn`: sopra e a sinistra quelli della prima cella,
  /// sotto e a destra quelli delle celle che stanno lì.
  _cellBorders(position: GridPosition, lastRow: number, lastColumn: number) {
    const own = this._workbookCell(position)?.style?.borders;
    if (lastRow === position.row && lastColumn === position.column) return hasBorders(own) ? own : null;
    const right = this._workbookCell({ row: position.row, column: lastColumn })?.style?.borders ?? own;
    const bottom = this._workbookCell({ row: lastRow, column: position.column })?.style?.borders ?? own;
    const borders = {
      top: own?.top ?? null,
      left: own?.left ?? null,
      right: right?.right ?? null,
      bottom: bottom?.bottom ?? null,
      diagonal_down: own?.diagonal_down ?? null,
      diagonal_up: own?.diagonal_up ?? null,
    };
    return hasBorders(borders) ? borders : null;
  }
  _findCell(position: GridPosition): HTMLElement | null {
    return this._viewport.querySelector<HTMLElement>(`.grid-cell[data-row="${position.row}"][data-column="${position.column}"]`);
  }

  /// La cella che l'elemento disegna, dai suoi `data-row`/`data-column`.
  _positionOf(cell: HTMLElement): GridPosition | null {
    const row = Number(cell.dataset.row);
    const column = Number(cell.dataset.column);
    return Number.isInteger(row) && Number.isInteger(column) ? { row, column } : null;
  }

  _cellId(position: GridPosition): string {
    return `grid-${this._options.surfaceId}-${position.row}-${position.column}`;
  }
}

export interface GridEngine extends ObjectsMethods {}
mixMethods(GridEngine.prototype, objectsMethods);
export interface GridEngine extends ObjectTextMethods {}
mixMethods(GridEngine.prototype, objectTextMethods);
export interface GridEngine extends SheetsMethods {}
mixMethods(GridEngine.prototype, sheetsMethods);
export interface GridEngine extends SessionMethods {}
mixMethods(GridEngine.prototype, sessionMethods);
export interface GridEngine extends WriteMethods {}
mixMethods(GridEngine.prototype, writeMethods);
export interface GridEngine extends CommandsMethods {}
mixMethods(GridEngine.prototype, commandsMethods);
export interface GridEngine extends SelectionMethods {}
mixMethods(GridEngine.prototype, selectionMethods);
export interface GridEngine extends LeapMethods {}
mixMethods(GridEngine.prototype, leapMethods);
export interface GridEngine extends KeysMethods {}
mixMethods(GridEngine.prototype, keysMethods);
export interface GridEngine extends PaintMethods {}
mixMethods(GridEngine.prototype, paintMethods);
export interface GridEngine extends MarksMethods {}
mixMethods(GridEngine.prototype, marksMethods);
export interface GridEngine extends EditingMethods {}
mixMethods(GridEngine.prototype, editingMethods);
export interface GridEngine extends ClipboardMethods {}
mixMethods(GridEngine.prototype, clipboardMethods);
export interface GridEngine extends PointerMethods {}
mixMethods(GridEngine.prototype, pointerMethods);
export interface GridEngine extends FiltroMethods {}
mixMethods(GridEngine.prototype, filtroMethods);
export interface GridEngine extends PennelloMethods {}
mixMethods(GridEngine.prototype, pennelloMethods);
export interface GridEngine extends ZoomMethods {}
mixMethods(GridEngine.prototype, zoomMethods);
export interface GridEngine extends FormulaMethods {}
mixMethods(GridEngine.prototype, formulaMethods);
