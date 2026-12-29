// Ciò che il vassoio del foglio (`vassoio/vassoio.ts`) chiede al motore della
// griglia, e ciò che dà a chi lo monta (`core/grid-mount.ts`).
//
// Il vassoio non sa scrivere niente da sé: ogni voce dà un comando del
// catalogo della sessione (`GridEngine.command`), e lo stato che mostra lo
// legge dal motore a ogni aggiornamento.
import type { GridBook, GridCellStyle, GridCommandState, GridObject, GridSheetView, GridTable } from "../../../host/contract";
import type { SurfaceMenuEntry } from "../../core/editor-menu";
import type { GridEditMode } from "../engine-parts";
import type { PaletteEngine } from "../palette/commands";
import type { GridMenuTarget } from "./context";

export interface TrayEngine {
  /// Dove il vassoio si monta, sopra la barra della formula.
  trayHost(): HTMLElement;
  commands(): readonly GridCommandState[];
  commandable(): boolean;
  activeStyle(): GridCellStyle | undefined;
  sheetView(): GridSheetView;
  tables(): readonly GridTable[];
  book(): GridBook | null;
  hiddenSheets(): readonly { readonly id: string; readonly name: string }[];
  viewportSize(): { width: number; height: number };
  selection(): { readonly focus: { readonly row: number; readonly column: number }; readonly anchor?: { readonly row: number; readonly column: number }; readonly active?: { readonly row: number; readonly column: number } };
  /// La cella attiva ha un commento (il menu del vassoio dice «Apri il commento»).
  activeComment?(): boolean;
  /// L'oggetto selezionato sul foglio, o `null` se la selezione è di celle.
  selectedObject(): GridObject | null;
  /// L'esportazione in PDF della cartella, se la shell la offre adesso.
  pdfExport?(): (() => void) | null;
  command(id: string, params?: string): boolean;
  /// Apre la finestra `id` (`GridEngine.openDialog`).
  openDialog(id: string, params?: string): boolean;
  query(id: string, params?: string): Promise<string | null>;
  writeFormula(text: string): boolean;
  focus(): void;
  /// Ciò che il menu «Comandi» chiede in più, per dare i comandi che il
  /// vassoio non ha come li dà la tavolozza: la griglia lo ha tutto.
  writable?(): boolean;
  run?: PaletteEngine["run"];
  selectionRefs?: PaletteEngine["selectionRefs"];
  sheetNames?: PaletteEngine["sheetNames"];
  /// Se la sessione serve dei comandi anche in sola lettura
  /// (`GridEngine.servesCommands`): il vassoio resta, coi comandi che
  /// cambiano spenti.
  servesCommands?(): boolean;
  setCommandEffects?: PaletteEngine["setCommandEffects"];
  /// Il pennello di formato, la riga Trova e lo zoom del vassoio: la griglia
  /// li ha tutti.
  startPaint?(): void;
  painting?(): boolean;
  selectCell?(reference: string): void;
  getDoc?(): string;
  zoomPercent?(): number;
  /// Il filtro automatico del foglio (`engine-filtro.ts`): se c'è, e il
  /// riquadro della colonna della cella attiva.
  filtering?(): boolean;
  openActiveFilter?(): boolean;
  previewZoom?(percent: number | null): void;
  commitZoom?(): void;
  zoomTo?(percent: number): void;
  zoom100?(): void;
  zoomSelection?(): void;
  /// Ciò che i riquadri del vassoio chiedono in più (`vassoio/pop-*.ts`): se
  /// si sta scrivendo una cella, dov'è la cella attiva, quale foglio si vede.
  editMode?(): GridEditMode;
  /// Se c'è del testo battuto e non ancora scritto: Annulla lo toglie anche
  /// quando la cartella non ha passi.
  hasPending?(): boolean;
  activeCellBox?(): { left: number; top: number; right: number; bottom: number } | null;
  activeSheetId?(): string | null;
}

export interface GridTray {
  readonly element: HTMLElement;
  /// Rilegge subito lo stato del motore.
  refresh(): void;
  /// Rilegge al prossimo fotogramma: per i richiami del motore, che arrivano
  /// a raffica.
  schedule(): void;
  /// Le voci del menu del tasto destro su `target` (`context.ts`): quelle
  /// che il catalogo serve adesso, vuote se non si danno comandi.
  contextMenu(target: GridMenuTarget): SurfaceMenuEntry[];
  /// Monta la mini-barra in `host` e torna come toglierla. I suoi controlli
  /// sono del vassoio e vivono con lui: smontarla li stacca soltanto.
  mountMini(host: HTMLElement): () => void;
  /// Apre la riga Trova sopra la griglia, con `replace` anche la
  /// sostituzione. Manca soltanto con un motore delle prove che non sa
  /// cercare (`searchable` di `vassoio.ts`): allora resta la finestra.
  find?(replace: boolean): void;
  /// Apre l'elenco delle funzioni sotto `anchor`, e dice se l'ha aperto: la
  /// voce scelta si scrive nella cella aperta.
  functions(anchor: HTMLElement): boolean;
  destroy(): void;
}
