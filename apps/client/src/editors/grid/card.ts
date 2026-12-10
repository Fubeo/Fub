// La scheda di foglio della lavagna (N6 T7): un `.xlsx` mostra le celle del
// suo foglio attivo, in lettura, con le intestazioni di righe e colonne.
//
// La scheda apre la superficie del foglio come il foglio vero
// (`engine.ts`, `#openBytes`): la superficie della famiglia `grid`, della
// versione 2 del protocollo e del formato del file; poi `openGridBytes` sul
// giornale e sulla base che dà la porta (`SheetCardPort.source`), e chiede
// con `gridBytesWindow` solo le righe e le colonne che la scheda mostra. Ogni
// cella si disegna con la stessa `paintCell` della griglia, sulle stesse
// classi (`grid-cell`, `grid-header`…), dentro `look-file` o, se c'è una
// carta, `look-adattato`. La carta la dà la porta (il riquadro della lavagna
// nell'aspetto adattato); nella nota la scheda sta sempre sulla carta della
// nota, e i colori del file ci si portano sopra (`#readPaper`). Le celle sono
// una griglia ARIA vera: ogni riga disegnata è un `row` (`display: contents`,
// la posizione resta delle celle) con le sue `gridcell`.
//
// I modi:
//
// - **viva**: la sessione è aperta. Entrati nella scheda (`enter`) la
//   rotella scorre il foglio e chiede le finestre nuove, il trascinamento
//   sceglie un rettangolo di celle, Ctrl+C lo copia come testo a
//   tabulazioni. `leave` toglie la selezione e lascia lo scorrimento.
// - **ferma**: la sessione si chiude (`closeGridBytes`); restano le celle
//   disegnate, `inert`. Una scheda mai stata viva mostra la specie e il
//   percorso, il segnaposto di oggi.
//
// La resa non scrive mai: non chiama `applyGridBytes` né i comandi (A-4,
// D-7). Si scrive solo con `edit()` (T42, D-7 (b)): la scheda chiede alla
// porta di T40 (`context.editors`) la superficie vera del foglio, in modo
// compatto (`editors/grid/compact.ts`: niente nastro, linguette, finestre né
// comandi di struttura), sulla stessa sessione di un riquadro, e la mette al
// posto della resa. La cella attiva e la sua formula arrivano alla tela come
// contesto (`CardWriting.context`), non come DOM. Mentre si scrive la
// sessione di lettura è chiusa; uscendo si riapre e la resa mostra i valori
// nuovi. Ogni sessione aperta si chiude una volta sola, anche se l'apertura
// risponde dopo un cambio di modo o dopo `destroy`: un contatore di
// generazione scarta le risposte tardive, e chi le riceve chiude ciò che
// hanno aperto.
//
// L'inchiostro di cella (T38, D-6 (b)): `cellAt` e `cellRect` dicono quale
// cella sta sotto un punto e dove sta una cella, sulle celle **disegnate**
// (`#shown`, preso in `#paint`), non sulla vista che una lettura in volo ha
// già spostato: così il tratto e le celle cambiano posto insieme. Dopo ogni
// disegno che sposta le celle la scheda lo dice con `cellsShown`, e la tela
// ridisegna i tratti nello stesso fotogramma. Ferma, valgono le celle
// rimaste; mentre si scrive (la griglia vera al posto della resa) e senza
// celle non si vede nessuna cella.
//
// La parte (T43): con un `subpath` (`#Budget!A1:E7`, un nome definito, una
// tabella, un foglio), o dentro una nota (`context.host`), la scheda chiede
// al provider dove sta la parte col comando che legge soltanto `fub.part`, e
// mostra solo quel rettangolo; senza parte, il foglio attivo dalla sua prima
// cella usata. Una parte che non c'è più dice «Intervallo non trovato» con
// «Scegli di nuovo» (le parti che la cartella ha). Nella nota le lettere e i
// numeri si vedono solo a scheda attiva, nello spazio che resta loro, e la
// scheda è alta quanto le righe della parte (`fitHeight`). Un provider che
// non serve `fub.part` mostra il foglio attivo dall'inizio, come prima.
//
// Il grafico (T54): una parte può nominare un grafico col suo titolo
// (`#Grafico spese`). Allora il provider risponde anche con l'id del grafico
// e le celle che copre; la scheda legge la finestra di quelle celle e mostra
// soltanto il disegno del grafico che la finestra porta, l'SVG di GridCraft
// come nel foglio aperto, intero e nella sua proporzione (nella nota alta
// quanto serve). Segue i dati come le celle: all'evento del file la sessione
// si riapre e il disegno si rilegge. Un grafico non ha celle in cui entrare
// né da scrivere: si cambia nel foglio aperto, con «Apri».

import type { GridBytesCell, GridBytesSession, GridBytesWindow, GridCellStyle, GridMerge, GridObject, GridTable, GridWindowRequest } from "../../host/contract";
import { GRID_BYTES_PROTOCOL_VERSION, GRID_FAMILY } from "../../host/contract";
import { isErrorKind } from "../../host/errors";
import { t } from "../../i18n/strings";
import { writeClipboardText } from "../../platform/clipboard";
import { adapter, type Adapter, type Paper } from "../../theme/adapt";
import { markLook, themePaper } from "../../theme/content-look";
import { formatKindOf, formatNameOf } from "../../ui/format-kind";
import { openLifetime, type Lifetime } from "../../ui/lifetime";
import { showContextMenu } from "../../ui/menu";
import { notify } from "../../ui/notify";
import type { CardCellBox, CardContext, CardEditor, CardEditorState, CardMode, CardRenderer, CardView } from "../core/cards/contract";
import type { CanvasNode } from "../canvas/model";
import { tsvRows } from "../core/tsv";
import { editCellIn } from "./compact";
import type { GridHost } from "./engine";
import { markCell } from "./card-roles";
import { cellA1, expandToMerges, mergeAnchor, mergeAt, parseCellA1, parseRangeA1, type GridRange } from "./merges";
import { columnLabel, type GridPosition } from "./model";
import { drawObject, GridMediaCache, objectLabel } from "./objects";
import { hasBorders, paintBorders, paintCell } from "./paint";
import { cellKey, validateBytesSession, validateBytesWindow, WORKBOOK_SCALE } from "./workbook";

/// Ciò che la scheda di foglio chiede a chi la monta.
export interface SheetCardPort {
  /// Le chiamate della superficie del foglio; la scheda non usa
  /// `applyGridBytes` né i comandi.
  readonly host: GridHost;
  /// Il giornale e la base da aprire, e il formato del file: quelli della
  /// sessione aperta del documento se c'è (A-9), sennò il giornale vuoto e
  /// la revisione dei byte su disco. `null`: il file non c'è.
  source(path: string): Promise<{ journal: string; base: string; format: string | null } | null>;
  /// La carta del tema su cui portare i colori del file (l'aspetto
  /// adattato); senza, le celle stanno sulla carta del file.
  paper(): Paper | undefined;
  /// Avvisa quando il file cambia; restituisce come smettere.
  watch(path: string, changed: () => void): () => void;
  /// Apre il file, per «Apri»; senza, il pulsante non c'è.
  open?(path: string, subpath: string | null): void;
}

/// Che cosa mostra la scheda adesso; sta in `data-card-state` della radice.
export type SheetCardState = "placeholder" | "loading" | "content" | "unavailable" | "missing" | "lost";

/// La riga, la colonna e le intestazioni di serie, in unità della lavagna:
/// quelle del foglio aperto (`engine-parts.ts`).
export const SHEET_CARD_ROW_HEIGHT = 28;
export const SHEET_CARD_COLUMN_WIDTH = 120;
export const SHEET_CARD_ROW_HEADER = 52;
export const SHEET_CARD_COLUMN_HEADER = 28;
/// Nella nota (T43, `.scard-b`, `.gr td`) lettere e numeri stanno nel margine
/// del corpo, vuoto a riposo; la griglia che vi si apre ha le stesse misure
/// (`readMeasures`), e attivarla non sposta le celle (`sheetStyle`).
export const SHEET_NOTE_ROW_HEADER = 30;
export const SHEET_NOTE_COLUMN_HEADER = 22;
export const SHEET_NOTE_ROW_HEIGHT = 34;
const CARD_METRICS = { rowHeader: SHEET_CARD_ROW_HEADER, columnHeader: SHEET_CARD_COLUMN_HEADER, rowHeight: SHEET_CARD_ROW_HEIGHT };
const NOTE_METRICS = { rowHeader: SHEET_NOTE_ROW_HEADER, columnHeader: SHEET_NOTE_COLUMN_HEADER, rowHeight: SHEET_NOTE_ROW_HEIGHT };
/// Nella nota la scheda è alta quanto la parte, fino a queste righe di
/// serie; oltre si scorre dentro.
const MAX_FIT_ROWS = 16;
/// Il comando del provider che dice dove sta una parte (`fub.part`).
const PART_COMMAND = "fub.part";
/// Una finestra chiede al più queste righe e colonne: i limiti di
/// `validateBytesWindow`.
const MAX_WINDOW_ROWS = 256;
const MAX_WINDOW_COLUMNS = 128;
/// Le finestre tenute dopo lo scorrimento. Quelle che la selezione tocca si
/// tengono prima delle altre, fino a `MAX_PINNED_WINDOWS`: la copia legge
/// solo celle lette, e una selezione che perde le sue si toglie.
const MAX_KEPT_WINDOWS = 8;
const MAX_PINNED_WINDOWS = 32;
/// Di quante righe (o colonne) al più si conta la misura per trovare
/// l'angolo di un'unione scorsa via (`cellRect`): oltre, la cella non si
/// vede.
const MAX_SPAN = 65_536;
/// Quante letture al più per coprire la vista: una riga alta o nascosta
/// cambia quante righe servono, e la lettura dopo lo sa.
const MAX_WINDOW_PASSES = 4;
/// Un grafico nella nota sta fra queste altezze (T54), nella sua proporzione:
/// i limiti dell'altezza di una scheda (`docs/product/live-cards.md`).
const MIN_CHART_HEIGHT = 120;
const MAX_CHART_HEIGHT = 2400;

/// Il renderer delle schede di foglio.
export function sheetCardRenderer(port: SheetCardPort): CardRenderer {
  return {
    kinds: ["sheet"],
    mount(_node: CanvasNode, host: HTMLElement, mode: CardMode, context: CardContext): CardView {
      return new SheetCard(port, host, mode, context);
    },
  };
}

/// Una sessione aperta: chi la chiude per primo la segna chiusa.
interface OpenSession {
  readonly surface: string;
  readonly instance: string;
  readonly session: GridBytesSession;
  closed: boolean;
}

/// Le righe (o le colonne) che la scheda mostra: indice, posizione e misura.
interface AxisSlot {
  readonly index: number;
  readonly offset: number;
  readonly size: number;
}

interface Selection {
  anchor: GridPosition;
  focus: GridPosition;
}

/// La misura di una riga (o colonna) letta: `null` quella di serie.
interface AxisMetric {
  readonly size: number | null;
  readonly hidden: boolean;
}

/// Le celle come sono disegnate (T38): il foglio, le righe e le colonne in
/// vista, le unioni e le misure lette, per `cellAt` e `cellRect`.
interface ShownCells {
  readonly sheet: string;
  readonly rows: readonly AxisSlot[];
  readonly columns: readonly AxisSlot[];
  readonly merges: readonly GridMerge[];
  readonly heights: ReadonlyMap<number, AxisMetric>;
  readonly widths: ReadonlyMap<number, AxisMetric>;
  /// La forma della disposizione: cambiata lei, l'inchiostro si ridisegna.
  readonly key: string;
}

/// La porta dice che il file non c'è.
class SheetMissing extends Error {}

/// La parte che la scheda mostra (T43): il foglio, per id e per nome, e il
/// rettangolo, come lo dice il provider; per un grafico (T54) anche il suo id
/// nel file.
interface SheetPart {
  readonly sheet: string;
  readonly name: string;
  readonly range: GridRange;
  readonly chart: number | null;
}

/// Dove sta una parte trovata, come la dice `fub.part`.
export interface FoundPart {
  readonly sheet: string;
  readonly range: GridRange;
  /// L'id del grafico che la parte nomina (T54); `null` per celle.
  readonly chart: number | null;
}

/// Una parte che il provider non trova: il testo cercato e le parti che ci
/// sono (`kind` `sheet`, `name`, `table`).
interface LostPart {
  readonly text: string;
  readonly parts: readonly { readonly kind: string; readonly name: string }[];
}

/// La risposta di `fub.part`: dove sta, le parti che ci sono, o `null` se non
/// si legge (un provider diverso): allora la scheda mostra il foglio attivo.
export function sheetPartAnswer(
  result: string | null | undefined,
): FoundPart | { readonly parts: LostPart["parts"] } | null {
  if (typeof result !== "string") return null;
  let json: unknown;
  try {
    json = JSON.parse(result);
  } catch {
    return null;
  }
  if (typeof json !== "object" || json === null) return null;
  const answer = json as { found?: unknown; kind?: unknown; sheet?: unknown; range?: unknown; chart?: unknown; parts?: unknown };
  if (answer.found === true) {
    const range = typeof answer.range === "string" ? parseRangeA1(answer.range) : null;
    if (typeof answer.sheet !== "string" || !range) return null;
    if (answer.kind !== "chart") return { sheet: answer.sheet, range, chart: null };
    // Un grafico senza un id che si legge non si sa trovare nella finestra.
    const chart = answer.chart;
    return typeof chart === "number" && Number.isSafeInteger(chart) && chart >= 0 ? { sheet: answer.sheet, range, chart } : null;
  }
  if (answer.found !== false || !Array.isArray(answer.parts)) return null;
  const parts = answer.parts.flatMap((part: unknown) => {
    if (typeof part !== "object" || part === null) return [];
    const { kind, name } = part as { kind?: unknown; name?: unknown };
    return typeof kind === "string" && typeof name === "string" && name !== "" ? [{ kind, name }] : [];
  });
  return { parts };
}

/// Il testo della parte nel `subpath` (`#Budget!A1:E7` → `Budget!A1:E7`);
/// vuoto senza parte.
function partText(subpath: string | null): string {
  return subpath === null ? "" : subpath.replace(/^#/, "").trim();
}

/// Il nome di un foglio come lo scrive una formula: fra apici se serve.
export function sheetRef(name: string): string {
  return /^[A-Za-z_][A-Za-z0-9_.]*$/.test(name) && !/^[A-Za-z]{1,3}[0-9]+$/.test(name) ? name : `'${name.replaceAll("'", "''")}'`;
}

class SheetCard implements CardView {
  readonly #port: SheetCardPort;
  readonly #context: CardContext;
  readonly #root: HTMLElement;
  #mode: CardMode;
  #state: SheetCardState = "placeholder";
  #destroyed = false;
  #entered = false;
  /// Cresce a ogni apertura, chiusura e cambio di modo: risponde solo l'ultima.
  #generation = 0;
  #open: OpenSession | null = null;
  /// `enter()` ha detto no perché il foglio non era pronto: al prossimo
  /// disegno con la sessione aperta la scheda dice `enterable`.
  #refused = false;
  /// Il foglio mostrato e le finestre lette della sua revisione.
  #sheet: string | null = null;
  #windows: GridBytesWindow[] = [];
  /// La prima riga e la prima colonna in vista.
  #top = 0;
  #left = 0;
  #selection: Selection | null = null;
  #dragging = false;
  /// Le celle disegnate: restano, ferme, quando la scheda si ferma.
  #grid: HTMLElement | null = null;
  #rows: AxisSlot[] = [];
  #columns: AxisSlot[] = [];
  #heights = new Map<number, AxisMetric>();
  #widths = new Map<number, AxisMetric>();
  /// Le celle disegnate (T38); `null` senza celle.
  #shown: ShownCells | null = null;
  /// Dov'è l'angolo della resa nella scheda, in unità della lavagna,
  /// misurato una volta (cambia solo con la misura della scheda).
  #origin: { readonly x: number; readonly y: number } | null = null;
  #loading: Promise<void> | null = null;
  #loadQueued = false;
  #stateLife: Lifetime | null = null;
  #unwatch: (() => void) | null;
  #paper: Adapter | null = null;
  /// Il corpo della scheda, dove sta anche il contenitore della griglia che
  /// scrive.
  readonly #host: HTMLElement;
  /// La scrittura (T42): la vita della griglia in apertura o aperta (chiusa,
  /// la griglia si smonta), il suo contenitore e l'editor, quando c'è.
  #editLife: Lifetime | null = null;
  #writer: HTMLElement | null = null;
  #editor: CardEditor | null = null;
  /// L'uscita in corso: il giornale va alla sessione, poi la resa si rilegge.
  #leaving: Promise<void> | null = null;
  /// Dentro una nota (T43).
  readonly #inNote: boolean;
  /// La parte mostrata (T43); `null`: il foglio intero.
  #part: SheetPart | null = null;
  /// L'ultima altezza chiesta con `fitHeight`.
  #fitted: number | null = null;
  /// Il grafico mostrato (T54): la proporzione del suo disegno, larghezza su
  /// altezza; `null` senza disegno.
  #chartAspect: number | null = null;
  /// Le immagini lette; un grafico arriva in SVG e non le usa, ma
  /// `drawObject` le chiede.
  readonly #media = new GridMediaCache();

  constructor(port: SheetCardPort, host: HTMLElement, mode: CardMode, context: CardContext) {
    this.#port = port;
    this.#context = context;
    this.#mode = mode;
    this.#host = host;
    this.#inNote = context.host === "note";
    this.#root = document.createElement("div");
    this.#root.className = "canvas-card-sheet";
    this.#root.dataset.cardKind = "sheet";
    this.#root.style.cssText = `overflow: hidden; ${sheetStyle(this.#inNote)}`;
    host.append(this.#root);
    this.#unwatch = port.watch(context.path, () => this.#changed());
    const life = context.lifetime;
    life.listen(this.#root, "wheel", (event) => this.#wheel(event), { passive: false });
    life.listen(this.#root, "pointerdown", (event) => this.#pointerDown(event));
    life.listen(this.#root, "pointermove", (event) => this.#pointerMove(event));
    life.listen(this.#root.ownerDocument, "pointerup", () => {
      this.#dragging = false;
    });
    life.add(() => this.destroy());
    this.#setState("placeholder", [this.#placeholder()]);
    if (mode === "live") void this.#start();
    else this.#root.inert = true;
  }

  setMode(mode: CardMode): void {
    if (this.#destroyed || mode === this.#mode) return;
    this.#mode = mode;
    if (mode === "live") {
      this.#root.inert = false;
      void this.#start();
      return;
    }
    this.#freeze();
  }

  /// La luce o il tema sono cambiati: la carta della nota è un'altra, e le
  /// celle si ridipingono coi colori del file portati su di lei. Mentre si
  /// scrive la griglia vera segue la luce da sé; la resa si rilegge
  /// uscendo.
  themeChanged(): void {
    if (this.#destroyed) return;
    this.#paper = this.#readPaper();
    if (this.#editLife !== null) return;
    if (this.#grid) this.#paint();
    else if (this.#state === "content") markLook(this.#root, this.#paper ? "adattato" : "file");
  }

  /// La carta su cui portare i colori del file: quella che dà la porta (la
  /// lavagna nell'aspetto adattato) o, nella nota, la carta della nota, su cui
  /// la scheda sta comunque. Sulla carta scura della notte il rosso di un
  /// file scenderebbe sotto 4,5:1; portato sulla carta tiene la tinta e
  /// regge. `null`: le celle stanno sulla carta del file.
  #readPaper(): Adapter | null {
    const paper = this.#port.paper() ?? (this.#inNote ? themePaper(this.#host) : null);
    return paper ? adapter(paper) : null;
  }

  resize(): void {
    if (this.#destroyed) return;
    this.#origin = null;
    if (this.#showsChart()) {
      this.#fitChart();
      return;
    }
    if (this.#mode === "live" && this.#open) void this.#load();
  }

  /// La proporzione del grafico mostrato (T54): l'inchiostro della lavagna
  /// la segue. Le celle non ne hanno una.
  contentAspect(): number | null {
    return this.#showsChart() ? this.#chartAspect : null;
  }

  enter(): boolean {
    // Un grafico non ha celle da scegliere né da scrivere (T54).
    if (this.#showsChart() || this.#destroyed) return false;
    if (this.#mode !== "live" || this.#state !== "content" || !this.#open) {
      // Il foglio si legge, o si riapre dopo una pausa: quando le celle sono
      // di nuovo sue, la scheda lo dice (`enterable`) e chi voleva entrare
      // ci riprova.
      this.#refused = true;
      return false;
    }
    this.#refused = false;
    this.#entered = true;
    this.#root.dataset.cardEntered = "true";
    // Nella nota le lettere e i numeri si vedono da attiva.
    if (this.#inNote && this.#grid) this.#paint();
    return true;
  }

  leave(): void {
    this.#refused = false;
    this.#leaveEditing();
    this.#entered = false;
    this.#dragging = false;
    delete this.#root.dataset.cardEntered;
    if (this.#selection || (this.#inNote && this.#grid && this.#state === "content")) {
      this.#selection = null;
      this.#paint();
    }
  }

  key(event: KeyboardEvent): boolean {
    if (!this.#entered || this.#destroyed || this.#mode !== "live") return false;
    const copy = (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "c";
    if (!copy || !this.#selection) return false;
    // Gli appunti della webview si scrivono solo dentro il gesto: la copia
    // non aspetta l'host, quindi porta solo celle lette. Una selezione con
    // celle non lette non c'è (`#pointerMove`, `#keep`); se ci fosse, non si
    // copia niente piuttosto che celle vuote al posto di quelle vere.
    const text = this.#selectionTsv();
    if (text !== null) void writeClipboardText(text).catch(() => {});
    return true;
  }

  edit(from?: EventTarget | null): boolean {
    if (this.#editLife !== null) return true;
    const editors = this.#context.editors;
    if (this.#destroyed || this.#leaving !== null || this.#mode !== "live" || !editors) return false;
    if (this.#state !== "content" || this.#showsChart()) return false;
    // La cella sotto il doppio clic, o quella scelta sulla resa (Invio).
    const cell = this.#cellAt(from) ?? this.#selection?.focus ?? null;
    const life = openLifetime();
    this.#editLife = life;
    const writer = document.createElement("div");
    writer.className = "canvas-card-sheet";
    writer.dataset.cardKind = "sheet";
    writer.dataset.cardState = "editing";
    writer.style.cssText = sheetStyle(this.#inNote);
    // La griglia porta i colori del file come la resa: sulla carta del tema
    // (adattato) o sulla sua.
    markLook(writer, this.#paper ? "adattato" : "file");
    // Nascosto finché la griglia non c'è: fino ad allora si vede la resa.
    writer.hidden = true;
    this.#writer = writer;
    this.#host.append(writer);
    let opened: Promise<CardEditor | null>;
    try {
      opened = editors.open(this.#context.path, writer, { compact: true, readOnly: false, lifetime: life });
    } catch (error) {
      opened = Promise.reject(error);
    }
    opened.then(
      (editor) => this.#opened(life, editor, cell),
      (error: unknown) => {
        console.warn(`canvas: il foglio ${this.#context.path} non si scrive`, error);
        this.#opened(life, null, null);
      },
    );
    return true;
  }

  /// La griglia è arrivata (o no) per la scrittura che ha vita `life`.
  #opened(life: Lifetime, editor: CardEditor | null, cell: GridPosition | null): void {
    if (life.closed || this.#editLife !== life) {
      editor?.destroy();
      return;
    }
    if (editor === null) {
      // Nessuna griglia per questo file: la scheda resta a leggere.
      this.#stopEditing();
      this.#context.writing?.(null);
      return;
    }
    if (editor.state() === "readonly") {
      // Un foglio di sola lettura non si scrive: la scheda resta attiva per
      // scorrere e copiare, la riga del titolo e una notifica dicono perché.
      editor.destroy();
      this.#stopEditing();
      const reason = t("canvas.card.readonly_why", { name: baseName(this.#context.path) });
      this.#context.editState?.("readonly", reason);
      this.#context.writing?.(null);
      notify(reason, "info");
      return;
    }
    this.#editor = editor;
    const writer = this.#writer!;
    writer.hidden = false;
    this.#hideRender(true);
    // Mentre si scrive la resa non legge: una sola sessione sul file, quella
    // della griglia; la selezione della resa non serve più.
    this.#generation += 1;
    this.#closeSession();
    this.#selection = null;
    const report = (state: CardEditorState): void => {
      if (this.#editLife === life) this.#context.editState?.(state === "salvato" ? null : state);
    };
    life.add(editor.onState(report));
    report(editor.state());
    // La cella attiva e la sua formula: dati per la tela, a ogni cambio. La
    // prima volta che ci sono, la griglia mostra la cartella: allora si apre
    // la cella del doppio clic (o quella scelta sulla resa), una volta sola.
    let pending = cell;
    // La griglia mostra il foglio attivo dall'inizio: la prima volta si porta
    // alla parte (T43), alla cella del doppio clic o alla prima della parte.
    const part = this.#part;
    let landing = part === null ? null : { name: part.name, cell: cell ?? { row: part.range.rowStart, column: part.range.columnStart } };
    const tell = (): void => {
      if (this.#editLife !== life) return;
      const context = editor.context?.() ?? null;
      if (landing !== null && context !== null) {
        const at = landing;
        landing = null;
        editor.select?.(at.name, cellA1(at.cell));
      }
      if (pending !== null && context !== null) {
        editCellIn(writer, pending);
        pending = null;
      }
      this.#context.writing?.({ toolbar: null, context: editor.context?.() ?? null });
    };
    const stop = editor.onContext?.(tell);
    if (stop) life.add(stop);
    editor.focus();
    tell();
  }

  /// Esce dalla scrittura: il giornale va alla sessione (e si salva), la resa
  /// si rilegge col file nuovo, poi la griglia si smonta. Fino ad allora la
  /// griglia resta lì, ferma: niente lampo dei valori vecchi.
  #leaveEditing(): void {
    const life = this.#editLife;
    if (life === null) return;
    const editor = this.#editor;
    const writer = this.#writer;
    this.#editLife = null;
    this.#editor = null;
    this.#writer = null;
    if (editor === null || writer === null) {
      // La griglia non era ancora arrivata: la sua apertura si ferma.
      life.close();
      writer?.remove();
      return;
    }
    writer.inert = true;
    const leaving = editor.leave()
      .catch((error: unknown) => {
        console.warn(`canvas: il foglio ${this.#context.path} non si salva uscendo`, error);
      })
      .then(() => (!this.#destroyed && this.#mode === "live" ? this.#start() : undefined))
      .catch(() => {})
      .finally(() => {
        if (this.#leaving === leaving) this.#leaving = null;
        life.close();
        writer.remove();
        if (!this.#destroyed) this.#hideRender(false);
      });
    this.#leaving = leaving;
  }

  /// Smette di scrivere subito: la griglia si smonta (la porta porta alla
  /// sessione ciò che teneva) e la resa torna com'era.
  #stopEditing(): void {
    const life = this.#editLife;
    if (life === null) return;
    const writer = this.#writer;
    const wrote = this.#editor !== null;
    this.#editLife = null;
    this.#editor = null;
    this.#writer = null;
    life.close();
    writer?.remove();
    this.#hideRender(false);
    // La resa aveva chiuso la sua sessione: da viva si riapre.
    if (wrote && !this.#destroyed && this.#mode === "live") void this.#start();
  }

  /// La cella della resa sotto `from`, se c'è.
  #cellAt(from: EventTarget | null | undefined): GridPosition | null {
    const target = from instanceof Element ? from.closest<HTMLElement>(".grid-cell[data-row][data-column]") : null;
    if (!target || !this.#root.contains(target)) return null;
    return { row: Number(target.dataset.row), column: Number(target.dataset.column) };
  }

  // ── Le celle per l'inchiostro (T38) ────────────────────────────────────

  cellAt(point: { readonly x: number; readonly y: number }): CardCellBox | null {
    const shown = this.#visibleCells();
    if (!shown) return null;
    const card = this.#context.size();
    if (!(point.x >= 0 && point.x < card.width && point.y >= 0 && point.y < card.height)) return null;
    const origin = this.#originInCard();
    const x = point.x - origin.x;
    const y = point.y - origin.y;
    // Le intestazioni non sono celle.
    if (!(x >= this.#metrics().rowHeader) || !(y >= this.#metrics().columnHeader)) return null;
    const row = shown.rows.find((slot) => y >= slot.offset && y < slot.offset + slot.size);
    const column = shown.columns.find((slot) => x >= slot.offset && x < slot.offset + slot.size);
    if (!row || !column) return null;
    // Sopra un'unione, la sua cella in alto a sinistra.
    const anchor = mergeAnchor(shown.merges, { row: row.index, column: column.index });
    return this.#cellBox(shown, origin, anchor, cellA1(anchor));
  }

  cellRect(sheet: string, cell: string): CardCellBox | null {
    const shown = this.#visibleCells();
    if (!shown || sheet !== shown.sheet) return null;
    const position = parseCellA1(cell);
    if (!position) return null;
    return this.#cellBox(shown, this.#originInCard(), position, cell);
  }

  /// Le celle disegnate, se si vedono: non mentre la griglia vera sta al
  /// posto della resa.
  #visibleCells(): ShownCells | null {
    if (this.#destroyed || this.#root.hidden || this.#state !== "content") return null;
    return this.#shown;
  }

  /// La cella `position` (scritta `cell`) nella scheda: il suo rettangolo, o
  /// quello della sua unione se ne è la cella in alto a sinistra, anche con
  /// l'angolo scorso via. `null` se non si vede niente di lei.
  #cellBox(
    shown: ShownCells,
    origin: { readonly x: number; readonly y: number },
    position: GridPosition,
    cell: string,
  ): CardCellBox | null {
    const merge = mergeAt(shown.merges, position);
    const own = merge !== undefined && merge.row === position.row && merge.column === position.column ? merge : undefined;
    const rows = axisSpan(shown.rows, position.row, own?.rows ?? 1, shown.heights, this.#metrics().rowHeight);
    const columns = axisSpan(shown.columns, position.column, own?.columns ?? 1, shown.widths, SHEET_CARD_COLUMN_WIDTH);
    if (!rows || !columns) return null;
    return {
      sheet: shown.sheet,
      cell,
      rect: { x: origin.x + columns.start, y: origin.y + rows.start, width: columns.size, height: rows.size },
      // La scheda mostra il foglio al 100%: un pixel del foglio è un'unità
      // della lavagna.
      zoom: 1,
    };
  }

  /// L'angolo della resa nella scheda, in unità della lavagna: misurato
  /// sullo schermo e diviso per la scala della scheda (come la pagina del
  /// PDF, T19), dentro il bordo; se non si misura (il corpo nascosto da
  /// lontano, nessun layout) l'ultima misura, o l'angolo della scheda.
  #originInCard(): { readonly x: number; readonly y: number } {
    if (this.#origin) return this.#origin;
    const card = this.#host.closest<HTMLElement>(".canvas-node") ?? this.#host;
    const outer = card.getBoundingClientRect();
    const inner = this.#root.getBoundingClientRect();
    const { width } = this.#context.size();
    if (outer.width > 0 && inner.width > 0 && width > 0) {
      const k = width / outer.width;
      const origin = { x: (inner.left - outer.left) * k - card.clientLeft, y: (inner.top - outer.top) * k - card.clientTop };
      if (Number.isFinite(origin.x) && Number.isFinite(origin.y)) {
        this.#origin = origin;
        return origin;
      }
    }
    return { x: 0, y: 0 };
  }

  /// Le celle disegnate adesso sono `shown`: se sono cambiate di posto, la
  /// tela ridisegna l'inchiostro di cella.
  #showCells(shown: ShownCells | null): void {
    const before = this.#shown;
    this.#shown = shown;
    if (before?.key === shown?.key || this.#destroyed) return;
    this.#context.cellsShown?.();
  }

  /// Nasconde la resa (la griglia vera scrive al suo posto) o la rimostra:
  /// le sue celle spariscono e tornano per l'inchiostro.
  #hideRender(hidden: boolean): void {
    if (this.#root.hidden === hidden) return;
    this.#root.hidden = hidden;
    if (this.#shown !== null && !this.#destroyed) this.#context.cellsShown?.();
  }

  destroy(): void {
    if (this.#destroyed) return;
    this.#destroyed = true;
    this.#stopEditing();
    this.#entered = false;
    this.#generation += 1;
    this.#closeSession();
    this.#stateLife?.close();
    this.#stateLife = null;
    const unwatch = this.#unwatch;
    this.#unwatch = null;
    unwatch?.();
    this.#root.remove();
  }

  // ── Apertura e chiusura ────────────────────────────────────────────────

  async #start(): Promise<void> {
    this.#closeSession();
    const generation = ++this.#generation;
    if (this.#grid === null) this.#setState("loading", [this.#message(t("canvas.card.loading"), "canvas-card-loading")]);
    const current = () => !this.#destroyed && generation === this.#generation && this.#mode === "live";
    let opened: OpenSession;
    try {
      const found = await this.#openSession(current);
      if (found === null) return;
      opened = found;
    } catch (error) {
      if (!current()) return;
      if (error instanceof SheetMissing || isErrorKind(error, "not_found")) {
        this.#showMissing();
      } else {
        this.#showUnavailable();
      }
      return;
    }
    this.#open = opened;
    this.#paper = this.#readPaper();
    const session = opened.session;
    const hidden = new Set(session.hidden);
    const visible = session.sheets.filter((sheet) => !hidden.has(sheet.id));
    let sheet = visible.find((candidate) => candidate.id === session.active) ?? visible[0]!;
    const found = await this.#findPart(opened, current);
    if (!current()) return;
    if (found !== null && "parts" in found) {
      this.#showLost(found);
      return;
    }
    const partSheet = found === null ? undefined : session.sheets.find((candidate) => candidate.id === found.sheet);
    const before = this.#part;
    this.#part = partSheet && found ? { sheet: partSheet.id, name: partSheet.name, range: found.range, chart: found.chart } : null;
    if (partSheet) sheet = partSheet;
    const moved = before?.range.rowStart !== this.#part?.range.rowStart || before?.range.columnStart !== this.#part?.range.columnStart;
    if (sheet.id !== this.#sheet || moved) {
      this.#top = this.#part?.range.rowStart ?? 0;
      this.#left = this.#part?.range.columnStart ?? 0;
      this.#selection = null;
    }
    this.#sheet = sheet.id;
    const bounds = this.#bounds(sheet.row_count, sheet.column_count);
    this.#top = clamp(this.#top, bounds.rowStart, Math.max(bounds.rowStart, bounds.rowEnd));
    this.#left = clamp(this.#left, bounds.columnStart, Math.max(bounds.columnStart, bounds.columnEnd));
    // Le finestre di prima sono di un'altra sessione: la selezione, che ne
    // copierebbe le celle, si toglie con loro.
    this.#windows = [];
    this.#selection = null;
    await this.#load();
  }

  /// Dove sta la parte (T43), chiesto al provider con `fub.part`: soltanto
  /// con un `subpath` o dentro una nota, e soltanto se la sessione serve il
  /// comando. `null`: il foglio attivo intero, come prima; anche se la
  /// domanda non riesce.
  async #findPart(
    opened: OpenSession,
    current: () => boolean,
  ): Promise<FoundPart | LostPart | null> {
    const text = partText(this.#context.subpath);
    const session = opened.session;
    if (text === "" && !this.#inNote) return null;
    if (!session.commands.some((command) => command.id === PART_COMMAND && command.enabled)) return null;
    try {
      const outcome = await this.#port.host.gridBytesCommand(opened.surface, opened.instance, {
        revision: session.revision,
        command: { id: PART_COMMAND, params: JSON.stringify({ part: text }), sheet: session.active, selection: "A1", active: "A1" },
      });
      if (!current()) return null;
      const answer = sheetPartAnswer(outcome.result);
      if (answer === null) return null;
      return "parts" in answer ? { text, parts: answer.parts } : answer;
    } catch (error) {
      if (current()) console.warn(`canvas: la parte «${text}» di ${this.#context.path} non si legge`, error);
      return null;
    }
  }

  /// Le righe e le colonne che la scheda può mostrare: la parte (dentro il
  /// foglio), o tutto il foglio.
  #bounds(rows: number, columns: number): GridRange {
    // Un foglio senza righe (o colonne) finisce prima di cominciare: -1.
    const part = this.#part?.range;
    const lastRow = rows - 1;
    const lastColumn = columns - 1;
    if (!part) return { rowStart: 0, rowEnd: lastRow, columnStart: 0, columnEnd: lastColumn };
    return {
      rowStart: Math.min(part.rowStart, Math.max(0, lastRow)),
      rowEnd: Math.min(part.rowEnd, lastRow),
      columnStart: Math.min(part.columnStart, Math.max(0, lastColumn)),
      columnEnd: Math.min(part.columnEnd, lastColumn),
    };
  }

  /// Lo spazio delle lettere (in alto) e dei numeri (a sinistra), e
  /// l'altezza di serie delle righe.
  #metrics(): typeof CARD_METRICS {
    return this.#inNote ? NOTE_METRICS : CARD_METRICS;
  }

  /// Se le lettere e i numeri si disegnano: sulla lavagna sempre, nella nota
  /// a scheda attiva.
  #showsHeaders(): boolean {
    return !this.#inNote || this.#entered;
  }

  /// Apre la sessione: la porta, la superficie, `openGridBytes`. Una base
  /// vecchia (`conflict`, lo `Stale` dell'host) si riprova una volta con il
  /// giornale e la base di adesso. `null` se nel frattempo non serve più.
  async #openSession(current: () => boolean): Promise<OpenSession | null> {
    const host = this.#port.host;
    const path = this.#context.path;
    for (let attempt = 0; ; attempt++) {
      const source = await this.#port.source(path);
      if (!current()) return null;
      if (source === null) throw new SheetMissing();
      const surface = (await host.listGridSurfaces()).find((candidate) =>
        candidate.family === GRID_FAMILY
        && candidate.protocol_version === GRID_BYTES_PROTOCOL_VERSION
        && candidate.format === source.format);
      if (!current()) return null;
      if (!surface) throw new Error("no grid surface for the sheet card");
      let session: GridBytesSession;
      try {
        session = await host.openGridBytes(surface.id, path, source.journal, source.base);
      } catch (error) {
        if (attempt === 0 && isErrorKind(error, "conflict") && current()) continue;
        throw error;
      }
      const opened: OpenSession = { surface: surface.id, instance: session.instance, session, closed: false };
      if (!current()) {
        this.#close(opened);
        return null;
      }
      try {
        validateBytesSession(session);
      } catch (error) {
        this.#close(opened);
        throw error;
      }
      return opened;
    }
  }

  #close(opened: OpenSession): void {
    if (opened.closed) return;
    opened.closed = true;
    try {
      void this.#port.host.closeGridBytes(opened.surface, opened.instance).catch(() => {});
    } catch {
      // Una chiusura che lancia subito non cambia niente: la sessione è
      // segnata chiusa e non si richiude.
    }
  }

  #closeSession(): void {
    const opened = this.#open;
    this.#open = null;
    if (opened) this.#close(opened);
  }

  #freeze(): void {
    // Una scheda ferma non scrive: la griglia si smonta (il giornale va alla
    // sessione) e restano le celle disegnate.
    this.#stopEditingFrozen();
    this.#generation += 1;
    this.#closeSession();
    this.#entered = false;
    this.#dragging = false;
    delete this.#root.dataset.cardEntered;
    this.#root.inert = true;
    if (this.#selection) {
      this.#selection = null;
      if (this.#grid) this.#paint();
    }
    // Una scheda che non ha ancora celle torna al segnaposto.
    if (this.#state === "loading") this.#setState("placeholder", [this.#placeholder()]);
    else if (this.#state === "content") this.#stateLife?.close();
  }

  #changed(): void {
    if (this.#destroyed) return;
    // Mentre si scrive la griglia segue la sessione da sé; la resa si rilegge
    // uscendo.
    if (this.#editLife !== null || this.#leaving !== null) return;
    if (this.#mode === "live") {
      void this.#start();
      return;
    }
    // Da ferma si segna soltanto: l'accensione dopo riapre dal file.
    this.#root.dataset.cardStale = "true";
  }

  // ── Le finestre ─────────────────────────────────────────────────────────

  /// Legge le finestre che servono alla vista e la ridisegna. Una lettura
  /// alla volta: chi arriva mentre una è in volo ne chiede un'altra dopo.
  #load(): Promise<void> {
    if (this.#loading) {
      this.#loadQueued = true;
      return this.#loading;
    }
    const load = this.#readWindows().finally(() => {
      this.#loading = null;
      if (this.#loadQueued) {
        this.#loadQueued = false;
        void this.#load();
      }
    });
    this.#loading = load;
    return load;
  }

  async #readWindows(): Promise<void> {
    const opened = this.#open;
    const sheetId = this.#sheet;
    if (!opened || opened.closed || sheetId === null) return;
    const generation = this.#generation;
    const current = () => !this.#destroyed && generation === this.#generation && this.#open === opened;
    const sheet = opened.session.sheets.find((candidate) => candidate.id === sheetId);
    if (!sheet) return;
    const part = this.#part;
    if (part !== null && part.chart !== null) {
      await this.#readChart(opened, sheet.id, part, current);
      return;
    }
    try {
      for (let pass = 0; pass < MAX_WINDOW_PASSES; pass++) {
        this.#layout();
        const range = this.#visibleRange();
        if (range === null || this.#covered(range)) break;
        const request: GridWindowRequest = {
          revision: opened.session.revision,
          sheet: sheet.id,
          row_start: range.rowStart,
          row_count: Math.min(MAX_WINDOW_ROWS, range.rowEnd - range.rowStart + 1),
          column_start: range.columnStart,
          column_count: Math.min(MAX_WINDOW_COLUMNS, range.columnEnd - range.columnStart + 1),
          known_media: [],
        };
        const window = await this.#port.host.gridBytesWindow(opened.surface, opened.instance, request);
        if (!current()) return;
        validateBytesWindow(window, opened.session);
        this.#keep(window);
      }
    } catch {
      if (!current()) return;
      this.#closeSession();
      this.#showUnavailable();
      return;
    }
    if (!current()) return;
    delete this.#root.dataset.cardStale;
    this.#layout();
    this.#paint();
  }

  /// Il grafico della parte (T54): una finestra sulle celle che copre, e di
  /// quella soltanto il disegno del grafico. Il provider rifà il disegno sui
  /// dati della sessione a ogni lettura.
  async #readChart(opened: OpenSession, sheet: string, part: SheetPart, current: () => boolean): Promise<void> {
    const range = part.range;
    let window: GridBytesWindow;
    try {
      window = await this.#port.host.gridBytesWindow(opened.surface, opened.instance, {
        revision: opened.session.revision,
        sheet,
        row_start: range.rowStart,
        row_count: Math.max(1, Math.min(MAX_WINDOW_ROWS, range.rowEnd - range.rowStart + 1)),
        column_start: range.columnStart,
        column_count: Math.max(1, Math.min(MAX_WINDOW_COLUMNS, range.columnEnd - range.columnStart + 1)),
        known_media: [],
      });
      if (!current()) return;
      validateBytesWindow(window, opened.session);
    } catch {
      if (!current()) return;
      this.#closeSession();
      this.#showUnavailable();
      return;
    }
    if (!current()) return;
    delete this.#root.dataset.cardStale;
    this.#windows = [window];
    const chart = window.objects.find((object) => object.kind === "chart" && object.id === part.chart) ?? null;
    if (chart === null || chart.missing !== null || chart.svg === null || chart.width <= 0 || chart.height <= 0) {
      // Il file nomina il grafico, ma il disegno non arriva (troppo grande,
      // una misura che non si disegna): lo si guarda nel foglio aperto.
      this.#showUnavailable(t("canvas.card.chart_unavailable"));
      return;
    }
    this.#paintChart(chart);
  }

  /// Il disegno del grafico, intero nella scheda e nella sua proporzione.
  #paintChart(chart: GridObject): void {
    const box = document.createElement("div");
    box.className = "canvas-card-sheet-chart";
    box.setAttribute("role", "img");
    box.setAttribute("aria-label", objectLabel(chart));
    box.style.position = "absolute";
    box.style.inset = "0";
    const font = getComputedStyle(this.#root).fontFamily ?? "";
    const drawing = drawObject(chart, chart.width, chart.height, 1, this.#media, font);
    if (drawing instanceof HTMLElement) drawing.style.objectFit = "contain";
    box.append(drawing);
    this.#grid = null;
    this.#chartAspect = chart.width / chart.height;
    markLook(this.#root, this.#paper ? "adattato" : "file");
    this.#setState("content", [box]);
    // Nessuna cella in vista: l'inchiostro di cella non si vede.
    this.#showCells(null);
    this.#fitChart();
    this.#context.contentShown?.();
  }

  /// La scheda mostra un grafico (T54), non celle.
  #showsChart(): boolean {
    return this.#part !== null && this.#part.chart !== null;
  }

  /// Il disegno del grafico non si vede più: l'inchiostro della lavagna, che
  /// ne seguiva la proporzione, si ridisegna.
  #forgetChart(): void {
    if (this.#chartAspect === null) return;
    this.#chartAspect = null;
    this.#context.contentShown?.();
  }

  /// Nella nota il grafico chiede l'altezza che la sua proporzione vuole alla
  /// larghezza della scheda.
  #fitChart(): void {
    const aspect = this.#chartAspect;
    if (!this.#inNote || !this.#context.fitHeight || aspect === null || this.#state !== "content") return;
    const width = this.#context.size().width;
    if (!(width > 0)) return;
    const wanted = Math.round(clamp(width / aspect, MIN_CHART_HEIGHT, MAX_CHART_HEIGHT));
    if (wanted === this.#fitted) return;
    this.#fitted = wanted;
    this.#context.fitHeight(wanted);
  }

  /// Tiene la finestra nuova. Si lasciano prima le più vecchie che la
  /// selezione non tocca (mentre si trascina, nessuna); oltre `MAX_PINNED_WINDOWS` anche le sue, e allora
  /// una selezione con celle non più lette si toglie.
  #keep(window: GridBytesWindow): void {
    const kept = [...this.#windows.filter((each) => each.revision === window.revision && each.sheet === window.sheet), window];
    const selected = this.#selectionRange(this.#cells().merges);
    // Mentre si trascina, la selezione può arrivare su ogni finestra letta
    // dall'ancora in qua: si tengono tutte, fino al limite.
    const touches = (each: GridBytesWindow) => selected !== null && (this.#dragging
      || each.row_start <= selected.rowEnd && each.row_start + each.rows.length - 1 >= selected.rowStart
      && each.column_start <= selected.columnEnd && each.column_start + each.columns.length - 1 >= selected.columnStart);
    while (kept.length > MAX_KEPT_WINDOWS) {
      // La finestra appena letta resta sempre: è la vista.
      const free = kept.findIndex((each, at) => at < kept.length - 1 && !touches(each));
      if (free >= 0) kept.splice(free, 1);
      else if (kept.length > MAX_PINNED_WINDOWS) kept.shift();
      else break;
    }
    this.#windows = kept;
    if (this.#selection) {
      const range = this.#selectionRange(this.#cells().merges);
      if (!range || !this.#read(range)) this.#selection = null;
    }
  }

  /// Vera se ogni cella di `range` è in una finestra letta (anche in più
  /// finestre insieme), riga per riga.
  #read(range: GridRange): boolean {
    const own = this.#windows.filter((window) => window.sheet === this.#sheet);
    for (let row = range.rowStart; row <= range.rowEnd; row++) {
      const spans = own
        .filter((window) => window.row_start <= row && row < window.row_start + window.rows.length)
        .map((window) => [window.column_start, window.column_start + window.columns.length - 1] as const)
        .sort((a, b) => a[0] - b[0]);
      let reached = range.columnStart - 1;
      for (const [start, end] of spans) {
        if (start > reached + 1) break;
        reached = Math.max(reached, end);
      }
      if (reached < range.columnEnd) return false;
    }
    return true;
  }

  /// Vera se una finestra letta copre tutto `range`.
  #covered(range: GridRange): boolean {
    return this.#windows.some((window) =>
      window.sheet === this.#sheet
      && window.row_start <= range.rowStart
      && window.row_start + window.rows.length > range.rowEnd
      && window.column_start <= range.columnStart
      && window.column_start + window.columns.length > range.columnEnd);
  }

  #sheetSize(): { rows: number; columns: number } | null {
    const sheet = this.#open?.session.sheets.find((candidate) => candidate.id === this.#sheet);
    return sheet ? { rows: sheet.row_count, columns: sheet.column_count } : null;
  }

  /// Un avviso al posto della griglia (parte persa, cartella che non si
  /// legge) ha l'altezza sua: la scheda smette di chiedere quella delle righe.
  #unfit(): void {
    if (this.#fitted === null) return;
    this.#fitted = null;
    this.#context.fitHeight?.(null);
  }

  /// Le righe e le colonne in vista, dalla prima in alto a sinistra fino a
  /// riempire la scheda, con le misure delle finestre lette o quelle di serie.
  #layout(): void {
    const size = this.#sheetSize();
    if (!size) {
      this.#rows = [];
      this.#columns = [];
      return;
    }
    const card = this.#context.size();
    const heights = new Map<number, AxisMetric>();
    const widths = new Map<number, AxisMetric>();
    for (const window of this.#windows) {
      if (window.sheet !== this.#sheet) continue;
      for (const row of window.rows) heights.set(row.index, { size: row.height, hidden: row.hidden });
      for (const column of window.columns) widths.set(column.index, { size: column.width, hidden: column.hidden });
    }
    this.#heights = heights;
    this.#widths = widths;
    const bounds = this.#bounds(size.rows, size.columns);
    const { columnHeader, rowHeader, rowHeight } = this.#metrics();
    this.#fit(bounds, heights);
    this.#rows = axisSlots(this.#top, bounds.rowEnd + 1, card.height - columnHeader, columnHeader, heights, rowHeight, MAX_WINDOW_ROWS);
    this.#columns = axisSlots(this.#left, bounds.columnEnd + 1, card.width - rowHeader, rowHeader, widths, SHEET_CARD_COLUMN_WIDTH, MAX_WINDOW_COLUMNS);
  }

  /// Nella nota la scheda chiede di essere alta quanto le righe della parte
  /// (fino a `MAX_FIT_ROWS` righe di serie), con lo spazio delle lettere.
  #fit(bounds: GridRange, heights: ReadonlyMap<number, AxisMetric>): void {
    if (!this.#inNote || !this.#context.fitHeight) return;
    const { columnHeader, rowHeight } = this.#metrics();
    const most = MAX_FIT_ROWS * rowHeight;
    let height = 0;
    for (let row = bounds.rowStart; row <= bounds.rowEnd && height < most; row++) {
      height += axisSize(heights.get(row), rowHeight);
    }
    const wanted = Math.ceil(columnHeader + Math.min(height, most));
    if (wanted === this.#fitted) return;
    this.#fitted = wanted;
    this.#context.fitHeight(wanted);
  }

  /// Le righe e le colonne che la vista mostra, nascoste comprese; `null`
  /// per un foglio senza righe o senza colonne.
  #visibleRange(): GridRange | null {
    const size = this.#sheetSize();
    if (!size || size.rows === 0 || size.columns === 0) return null;
    const bounds = this.#bounds(size.rows, size.columns);
    const lastRow = this.#rows[this.#rows.length - 1]?.index ?? this.#top;
    const lastColumn = this.#columns[this.#columns.length - 1]?.index ?? this.#left;
    return {
      rowStart: this.#top,
      rowEnd: Math.min(bounds.rowEnd, Math.max(this.#top, lastRow)),
      columnStart: this.#left,
      columnEnd: Math.min(bounds.columnEnd, Math.max(this.#left, lastColumn)),
    };
  }

  // ── Il disegno ─────────────────────────────────────────────────────────

  #cells(): { readonly cells: Map<number, { readonly cell: GridBytesCell; readonly style: GridCellStyle | undefined }>; readonly merges: GridMerge[]; readonly tables: GridTable[] } {
    const cells = new Map<number, { readonly cell: GridBytesCell; readonly style: GridCellStyle | undefined }>();
    const merges = new Map<string, GridMerge>();
    const tables = new Map<string, GridTable>();
    for (const window of this.#windows) {
      if (window.sheet !== this.#sheet) continue;
      const rows = new Map(window.rows.map((row) => [row.id, row.index] as const));
      const columns = new Map(window.columns.map((column) => [column.id, column.index] as const));
      for (const merge of window.merges) merges.set(`${merge.row}:${merge.column}`, merge);
      for (const table of window.tables) tables.set(table.name, table);
      for (const cell of window.cells) {
        const row = rows.get(cell.key.row);
        const column = columns.get(cell.key.column);
        if (row === undefined || column === undefined) continue;
        cells.set(cellKey({ row, column }), { cell, style: window.styles[cell.style] });
      }
    }
    return { cells, merges: [...merges.values()], tables: [...tables.values()] };
  }

  #gridlines(): boolean {
    const own = this.#windows.filter((window) => window.sheet === this.#sheet);
    return own[own.length - 1]?.view.gridlines ?? true;
  }

  #paint(): void {
    const grid = document.createElement("div");
    grid.className = this.#gridlines() ? "canvas-card-sheet-grid" : "canvas-card-sheet-grid no-gridlines";
    grid.setAttribute("role", "grid");
    grid.style.position = "absolute";
    grid.style.inset = "0";
    // Nella nota la carta è quella della nota adesso: alla prima apertura la
    // scheda può non essere ancora nella pagina.
    if (this.#inNote) this.#paper = this.#readPaper();
    const font = getComputedStyle(this.#root).fontFamily ?? "";
    const { cells, merges, tables } = this.#cells();
    const rows = this.#rows;
    const columns = this.#columns;
    const range = this.#selectionRange(merges);

    const { columnHeader, rowHeader } = this.#metrics();
    if (this.#showsHeaders()) {
      const corner = document.createElement("div");
      corner.className = "grid-corner";
      place(corner, 0, 0, rowHeader, columnHeader);
      grid.append(corner);
      for (const column of columns) {
        const header = this.#header("grid-header grid-column-header", columnLabel(column.index), font);
        header.dataset.column = String(column.index);
        if (range && column.index >= range.columnStart && column.index <= range.columnEnd) header.classList.add("selected");
        place(header, column.offset, 0, column.size, columnHeader);
        grid.append(header);
      }
      for (const row of rows) {
        const header = this.#header("grid-header grid-row-header", String(row.index + 1), font);
        header.dataset.row = String(row.index);
        if (range && row.index >= range.rowStart && row.index <= range.rowEnd) header.classList.add("selected");
        place(header, 0, row.offset, rowHeader, row.size);
        grid.append(header);
      }
    }

    const rowAt = new Map(rows.map((slot, at) => [slot.index, at] as const));
    const columnAt = new Map(columns.map((slot, at) => [slot.index, at] as const));
    const firstRow = rows[0]?.index ?? 0;
    const firstColumn = columns[0]?.index ?? 0;
    for (const row of rows) {
      // La riga della griglia ARIA: non si disegna (`display: contents`), le
      // celle restano posate sulla griglia. Entra solo con almeno una cella:
      // una riga coperta da un'unione sopra di lei non ne ha.
      const line = document.createElement("div");
      line.className = "canvas-card-sheet-row";
      line.setAttribute("role", "row");
      line.setAttribute("aria-rowindex", String(row.index + 1));
      line.style.display = "contents";
      for (const column of columns) {
        const merge = mergeAt(merges, { row: row.index, column: column.index });
        let lastRow = row;
        let lastColumn = column;
        let source: GridPosition = { row: row.index, column: column.index };
        if (merge) {
          // Un'unione si disegna una volta, dalla sua prima cella in vista,
          // con il contenuto e l'aspetto della sua cella in alto a sinistra.
          const top = Math.max(merge.row, firstRow);
          const left = Math.max(merge.column, firstColumn);
          if (row.index !== top || column.index !== left) continue;
          source = { row: merge.row, column: merge.column };
          lastRow = lastSlot(rows, rowAt, merge.row + merge.rows - 1) ?? row;
          lastColumn = lastSlot(columns, columnAt, merge.column + merge.columns - 1) ?? column;
        }
        const width = lastColumn.offset + lastColumn.size - column.offset;
        const height = lastRow.offset + lastRow.size - row.offset;
        if (width <= 0 || height <= 0) continue;
        const known = cells.get(cellKey(source));
        const element = document.createElement("div");
        element.className = merge ? "grid-cell merged" : "grid-cell";
        element.dataset.row = String(row.index);
        element.dataset.column = String(column.index);
        element.setAttribute("role", "gridcell");
        element.setAttribute("aria-colindex", String(column.index + 1));
        if (merge) {
          // Le righe e le colonne in vista che l'unione copre.
          const rowSpan = (rowAt.get(lastRow.index) ?? 0) - (rowAt.get(row.index) ?? 0) + 1;
          const columnSpan = (columnAt.get(lastColumn.index) ?? 0) - (columnAt.get(column.index) ?? 0) + 1;
          if (rowSpan > 1) element.setAttribute("aria-rowspan", String(rowSpan));
          if (columnSpan > 1) element.setAttribute("aria-colspan", String(columnSpan));
        }
        const text = document.createElement("span");
        text.className = "grid-cell-text";
        text.textContent = known?.cell.display ?? "";
        paintCell(element, text, known?.style, known?.cell, font, this.#paper);
        // I ruoli della cella (intestazione, totale, numero, formula,
        // errore) e il segno del valore che Fub non ha ricalcolato.
        markCell(element, known?.cell, tables, source);
        element.append(text);
        place(element, column.offset, row.offset, width, height);
        line.append(element);
        const borders = known?.style?.borders;
        if (hasBorders(borders)) {
          const border = document.createElement("div");
          border.className = "grid-border";
          border.setAttribute("aria-hidden", "true");
          paintBorders(border, borders);
          place(border, column.offset - 1, row.offset - 1, width + 1, height + 1);
          line.append(border);
        }
      }
      if (line.querySelector('[role="gridcell"]')) grid.append(line);
    }

    if (range) {
      const top = rows.find((slot) => slot.index >= range.rowStart && slot.index <= range.rowEnd);
      const bottom = [...rows].reverse().find((slot) => slot.index >= range.rowStart && slot.index <= range.rowEnd);
      const left = columns.find((slot) => slot.index >= range.columnStart && slot.index <= range.columnEnd);
      const right = [...columns].reverse().find((slot) => slot.index >= range.columnStart && slot.index <= range.columnEnd);
      if (top && bottom && left && right) {
        const outline = document.createElement("div");
        outline.className = "grid-selection";
        outline.setAttribute("aria-hidden", "true");
        place(outline, left.offset, top.offset, right.offset + right.size - left.offset, bottom.offset + bottom.size - top.offset);
        grid.append(outline);
      }
    }

    this.#grid = grid;
    markLook(this.#root, this.#paper ? "adattato" : "file");
    this.#setState("content", [grid]);
    // Le celle sono al loro posto nuovo: l'inchiostro le segue adesso, nello
    // stesso fotogramma.
    this.#showCells(this.#shownNow(merges));
    // Un'entrata rifiutata mentre il foglio si leggeva si può fare adesso:
    // le celle disegnate possono avere lo stesso posto di prima della pausa,
    // e allora `cellsShown` non suona.
    if (this.#refused && this.#open !== null && this.#mode === "live" && !this.#destroyed) {
      this.#refused = false;
      this.#context.enterable?.();
    }
  }

  /// Le celle che `#paint` ha appena disegnato; `null` senza il nome del
  /// foglio.
  #shownNow(merges: readonly GridMerge[]): ShownCells | null {
    const sheet = this.#open?.session.sheets.find((candidate) => candidate.id === this.#sheet)?.name;
    if (sheet === undefined || sheet === "") return null;
    const rows = this.#rows;
    const columns = this.#columns;
    const slots = (each: readonly AxisSlot[]) => each.map((slot) => `${slot.index}:${slot.offset}:${slot.size}`).join(",");
    const spans = merges.map((merge) => `${merge.row}:${merge.column}:${merge.rows}:${merge.columns}`).join(",");
    return {
      sheet,
      rows,
      columns,
      merges,
      heights: this.#heights,
      widths: this.#widths,
      key: `${JSON.stringify(sheet)}|${slots(rows)}|${slots(columns)}|${spans}`,
    };
  }

  #header(className: string, label: string, font: string): HTMLElement {
    const header = document.createElement("div");
    header.className = className;
    header.setAttribute("aria-hidden", "true");
    const text = document.createElement("span");
    text.className = "grid-cell-text";
    text.textContent = label;
    paintCell(header, text, undefined, undefined, font, null);
    header.style.textAlign = "center";
    header.style.alignContent = "center";
    header.append(text);
    return header;
  }

  // ── Scorrimento, selezione e copia ─────────────────────────────────────

  #wheel(event: WheelEvent): void {
    // Fuori da una scheda attiva la rotella è della lavagna (A-11).
    if (!this.#entered || this.#mode !== "live" || !this.#open) return;
    event.preventDefault();
    event.stopPropagation();
    const size = this.#sheetSize();
    if (!size) return;
    const steps = (delta: number, unit: number) =>
      delta === 0 ? 0 : Math.sign(delta) * Math.max(1, Math.round(Math.abs(delta) / unit));
    const unit = event.deltaMode === 0 /* DOM_DELTA_PIXEL */ ? this.#metrics().rowHeight : 1;
    const vertical = event.shiftKey ? 0 : event.deltaY;
    const horizontal = event.shiftKey ? event.deltaY || event.deltaX : event.deltaX;
    const bounds = this.#bounds(size.rows, size.columns);
    const top = clamp(this.#top + steps(vertical, unit), bounds.rowStart, Math.max(bounds.rowStart, bounds.rowEnd));
    const left = clamp(this.#left + steps(horizontal, unit === 1 ? 1 : SHEET_CARD_COLUMN_WIDTH), bounds.columnStart, Math.max(bounds.columnStart, bounds.columnEnd));
    if (top === this.#top && left === this.#left) return;
    this.#top = top;
    this.#left = left;
    void this.#load();
  }

  /// Smette di scrivere perché la scheda si ferma: come `#stopEditing`, ma
  /// senza riaprire la lettura; la prossima accensione la riapre.
  #stopEditingFrozen(): void {
    const life = this.#editLife;
    if (life === null) return;
    const writer = this.#writer;
    this.#editLife = null;
    this.#editor = null;
    this.#writer = null;
    life.close();
    writer?.remove();
    this.#hideRender(false);
  }

  #cellOf(event: Event): GridPosition | null {
    const target = event.target instanceof Element ? event.target.closest<HTMLElement>(".grid-cell[data-row][data-column]") : null;
    if (!target || !this.#root.contains(target)) return null;
    return { row: Number(target.dataset.row), column: Number(target.dataset.column) };
  }

  #pointerDown(event: PointerEvent): void {
    if (!this.#entered || this.#mode !== "live" || event.button !== 0) return;
    const cell = this.#cellOf(event);
    if (!cell) return;
    event.stopPropagation();
    event.preventDefault();
    const next: Selection = { anchor: cell, focus: cell };
    // Un'unione che comincia fuori dalle celle lette non si sceglie.
    const range = this.#selectionRange(this.#cells().merges, next);
    if (!range || !this.#read(range)) return;
    this.#dragging = true;
    this.#selection = next;
    this.#paint();
  }

  #pointerMove(event: PointerEvent): void {
    if (!this.#dragging || !this.#entered || !this.#selection) return;
    if ((event.buttons & 1) === 0) {
      this.#dragging = false;
      return;
    }
    const cell = this.#cellOf(event);
    if (!cell) return;
    event.stopPropagation();
    const focus = this.#selection.focus;
    if (focus.row === cell.row && focus.column === cell.column) return;
    const next: Selection = { anchor: this.#selection.anchor, focus: cell };
    // La selezione non va oltre le celle lette: ciò che si copia è sempre
    // ciò che il file ha, mai una cella vuota al posto di una non letta.
    const range = this.#selectionRange(this.#cells().merges, next);
    if (!range || !this.#read(range)) return;
    this.#selection = next;
    this.#paint();
  }

  /// La selezione come rettangolo, allargato alle unioni che tocca.
  #selectionRange(merges: readonly GridMerge[], selection: Selection | null = this.#selection): GridRange | null {
    if (!selection) return null;
    return expandToMerges({
      rowStart: Math.min(selection.anchor.row, selection.focus.row),
      rowEnd: Math.max(selection.anchor.row, selection.focus.row),
      columnStart: Math.min(selection.anchor.column, selection.focus.column),
      columnEnd: Math.max(selection.anchor.column, selection.focus.column),
    }, merges);
  }

  /// Il testo delle celle scelte, come lo mostra il foglio, a tabulazioni.
  /// Una cella coperta da un'unione è vuota, come in Excel.
  #selectionTsv(): string | null {
    const { cells, merges } = this.#cells();
    const range = this.#selectionRange(merges);
    if (!range || !this.#read(range)) return null;
    const rows: string[][] = [];
    for (let row = range.rowStart; row <= range.rowEnd; row++) {
      const line: string[] = [];
      for (let column = range.columnStart; column <= range.columnEnd; column++) {
        const merge = mergeAt(merges, { row, column });
        const covered = merge !== undefined && (merge.row !== row || merge.column !== column);
        line.push(covered ? "" : cells.get(cellKey({ row, column }))?.cell.display ?? "");
      }
      rows.push(line);
    }
    return tsvRows(rows);
  }

  // ── Gli stati ──────────────────────────────────────────────────────────

  #setState(state: SheetCardState, children: readonly Node[], life: Lifetime | null = null): void {
    this.#stateLife?.close();
    this.#stateLife = life;
    this.#state = state;
    this.#root.dataset.cardState = state;
    this.#root.replaceChildren(...children);
    // Senza celle l'inchiostro di cella non si vede.
    if (state !== "content") this.#showCells(null);
  }

  #showMissing(): void {
    this.#grid = null;
    this.#windows = [];
    this.#setState("missing", [this.#placeholder()]);
    this.#context.missing();
  }

  /// Senza superficie o con un errore: il perché e «Apri».
  #showUnavailable(reason: string = t("canvas.card.sheet_unavailable")): void {
    this.#grid = null;
    this.#windows = [];
    this.#unfit();
    this.#entered = false;
    delete this.#root.dataset.cardEntered;
    this.#forgetChart();
    const children: Node[] = [this.#placeholder(), this.#message(reason, "canvas-card-message")];
    const open = this.#port.open;
    let life: Lifetime | null = null;
    if (open !== undefined) {
      life = openLifetime();
      const button = document.createElement("button");
      button.type = "button";
      button.className = "canvas-file-link internal-path";
      button.textContent = t("canvas.card.open");
      const path = this.#context.path;
      const subpath = this.#context.subpath;
      life.listen(button, "click", (event) => {
        event.stopPropagation();
        open.call(this.#port, path, subpath);
      });
      children.push(button);
    }
    this.#setState("unavailable", children, life);
  }

  /// La parte non c'è più (T43): «Intervallo non trovato: …», e «Scegli di
  /// nuovo» con le parti che la cartella ha, dove la nota si scrive.
  #showLost(lost: LostPart): void {
    this.#grid = null;
    this.#windows = [];
    this.#part = null;
    this.#forgetChart();
    this.#entered = false;
    delete this.#root.dataset.cardEntered;
    this.#closeSession();
    this.#unfit();
    const box = document.createElement("div");
    box.className = "canvas-card-lost";
    const message = this.#message(t("canvas.card.part_lost", { part: lost.text }), "canvas-card-message");
    message.title = message.textContent ?? "";
    box.append(message);
    const choose = this.#context.choosePart;
    let life: Lifetime | null = null;
    if (choose && lost.parts.length > 0) {
      life = openLifetime();
      const button = document.createElement("button");
      button.type = "button";
      button.className = "kit-button";
      button.dataset.kind = "primary";
      button.dataset.cardAction = "choose-part";
      button.textContent = t("canvas.card.part_choose");
      button.setAttribute("aria-haspopup", "menu");
      life.listen(button, "click", (event) => {
        event.stopPropagation();
        showContextMenu(button, lost.parts.map((part) => ({
          label: part.kind === "sheet"
            ? t("canvas.card.part_sheet", { name: part.name })
            : part.kind === "chart" ? t("canvas.card.part_chart", { name: part.name }) : part.name,
          run: () => choose(part.kind === "sheet" ? sheetRef(part.name) : part.name),
        })));
      });
      box.append(button);
    }
    this.#setState("lost", [box], life);
  }

  #placeholder(): HTMLElement {
    const kind = formatKindOf(this.#context.path) ?? "sheet";
    return this.#message(`${formatNameOf(kind)} · ${this.#context.path}`, "canvas-media-placeholder");
  }

  #message(text: string, className: string): HTMLElement {
    const span = document.createElement("span");
    span.className = className;
    span.textContent = text;
    return span;
  }
}

/// Le righe (o colonne) da `first` che riempiono `extent`, dopo `start`
/// (l'intestazione). Una nascosta non c'è; una senza misura ha quella di serie.
function axisSlots(
  first: number,
  count: number,
  extent: number,
  start: number,
  known: ReadonlyMap<number, AxisMetric>,
  fallback: number,
  most: number,
): AxisSlot[] {
  const slots: AxisSlot[] = [];
  let offset = start;
  const end = start + Math.max(0, extent);
  for (let index = first; index < count && offset < end; index++) {
    const size = axisSize(known.get(index), fallback);
    if (size === 0) continue;
    slots.push({ index, offset, size });
    offset += size;
    // Mai più righe (o colonne) di quante una finestra ne porti.
    if (slots.length >= most) break;
  }
  return slots;
}

/// La misura di una riga (o colonna): 0 se è nascosta, quella di serie se
/// non è letta.
function axisSize(metric: AxisMetric | undefined, fallback: number): number {
  if (metric?.hidden) return 0;
  return metric?.size !== null && metric?.size !== undefined && Number.isFinite(metric.size) && metric.size > 0
    ? metric.size * WORKBOOK_SCALE
    : fallback;
}

/// Dove comincia e quanto è lunga la fila di `count` righe (o colonne) da
/// `index` nella vista `slots` (in ordine): dall'inizio della prima, anche
/// scorsa via prima della vista, alla fine dell'ultima, anche oltre la
/// vista. `null` se nessuna di loro è in vista, o se la fila è più lunga di
/// `MAX_SPAN`.
function axisSpan(
  slots: readonly AxisSlot[],
  index: number,
  count: number,
  known: ReadonlyMap<number, AxisMetric>,
  fallback: number,
): { readonly start: number; readonly size: number } | null {
  if (count > MAX_SPAN) return null;
  const last = index + count - 1;
  let first: AxisSlot | undefined;
  let final: AxisSlot | undefined;
  for (const slot of slots) {
    if (slot.index < index || slot.index > last) continue;
    first ??= slot;
    final = slot;
  }
  if (!first || !final) return null;
  let start = first.offset;
  for (let at = index; at < first.index; at++) start -= axisSize(known.get(at), fallback);
  let end = final.offset + final.size;
  for (let at = final.index + 1; at <= last; at++) end += axisSize(known.get(at), fallback);
  const size = end - start;
  return Number.isFinite(start) && size > 0 ? { start, size } : null;
}

/// L'ultima riga (o colonna) in vista fino a `index` compreso.
function lastSlot(slots: readonly AxisSlot[], at: ReadonlyMap<number, number>, index: number): AxisSlot | undefined {
  const exact = at.get(index);
  if (exact !== undefined) return slots[exact];
  let found: AxisSlot | undefined;
  for (const slot of slots) if (slot.index <= index) found = slot;
  return found;
}

/// La radice e la griglia aperta: nella nota misura dalla pelle e misure di serie della nota.
function sheetStyle(inNote: boolean): string {
  const { rowHeader: row, columnHeader: column, rowHeight: height } = NOTE_METRICS;
  return `position: relative; ${inNote ? `--grid-row-header: ${row}; --grid-column-header: ${column}; --grid-row-height: ${height}` : "width: 100%; height: 100%"}`;
}

function place(element: HTMLElement, left: number, top: number, width: number, height: number): void {
  element.style.left = `${left}px`;
  element.style.top = `${top}px`;
  element.style.width = `${width}px`;
  element.style.height = `${height}px`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function baseName(path: string): string {
  return path.split("/").pop() || path;
}
