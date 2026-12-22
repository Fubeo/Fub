// Ciò che la griglia chiede all'host e le sue opzioni, con la sessione dei byte:
// le finestre lette che tiene, l'esito dei comandi e le modifiche al giornale.
// Le usa `engine.ts`, che ne riesporta i nomi pubblici.

import type {
  GridApplyRequest,
  GridBytesSession,
  GridBytesWindow,
  GridCommandOutcome,
  GridCommandRequest,
  GridCommandState,
  GridCommit,
  GridDialog,
  GridObject,
  GridSelection as GridCommandSelection,
  GridSurfaceSpec,
  GridWindowRequest,
} from "../../host/contract";
import type { EditorChangeOrigin, TextOperation } from "../core/text-operation";
import type { Theme } from "../../theme/theme";
import type { PdfEngineLoader } from "../media/pdf-engine";
import type { ColumnFilterRequest } from "./engine-filtro";
import type { GridPosition } from "./model";
import type { GridRefusal } from "./refusals";

/// Le finestre lette che la griglia tiene, per non rileggerle a ogni
/// scorrimento: poco più di quelle di uno schermo.
const MAX_KEPT_WINDOWS = 16;

/// La chiave dell'oggetto che un comando di inserimento dice di aver fatto
/// (`{"chart": 3}`), o `null`.
export function insertedObject(result: string | null): string | null {
  if (result === null) return null;
  let value: unknown;
  try {
    value = JSON.parse(result);
  } catch {
    return null;
  }
  if (!value || typeof value !== "object") return null;
  for (const kind of ["chart", "image", "shape"] as const) {
    const id = (value as Record<string, unknown>)[kind];
    if (typeof id === "number" && Number.isInteger(id) && id >= 0) return `${kind}:${id}`;
  }
  return null;
}

/// La cella che un comando chiede di aprire (`editCell` del risultato del
/// provider): F2, la Somma automatica senza numeri accanto, una funzione
/// scelta per nome. `text` è ciò che l'editor mostra; senza, la cella si apre
/// col suo contenuto. `null` se il comando non chiede niente.
export function cellToOpen(result: string | null): { readonly text?: string } | null {
  if (result === null) return null;
  let value: unknown;
  try {
    value = JSON.parse(result);
  } catch {
    return null;
  }
  if (!value || typeof value !== "object") return null;
  const edit = (value as Record<string, unknown>).editCell;
  if (!edit || typeof edit !== "object") return null;
  const text = (edit as Record<string, unknown>).text;
  return typeof text === "string" ? { text } : {};
}

/// L'oggetto sta dove stava: la stessa cella, lo stesso scarto e la stessa
/// misura.
export function sameObjectPlace(left: GridObject, right: GridObject): boolean {
  return left.row === right.row && left.column === right.column && left.dx === right.dx
    && left.dy === right.dy && left.width === right.width && left.height === right.height;
}

/// La sessione della versione 2 aperta su una cartella.
export interface BytesState {
  readonly surface: string;
  readonly instance: string;
  session: GridBytesSession;
}

/// Una cella da scrivere: dove, e l'input che il file deve avere.
export interface CellWrite {
  readonly position: GridPosition;
  readonly after: string;
}

function sameWindow(left: GridBytesWindow, right: GridBytesWindow): boolean {
  return left.sheet === right.sheet && left.row_start === right.row_start && left.column_start === right.column_start;
}

/// Le finestre da tenere dopo una lettura: quelle nuove, e le vecchie ancora
/// della revisione `revision` che le nuove non sostituiscono.
export function keptWindows(kept: readonly GridBytesWindow[], fresh: readonly GridBytesWindow[], revision: string): GridBytesWindow[] {
  const old = kept.filter((window) => window.revision === revision && !fresh.some((candidate) => sameWindow(candidate, window)));
  return [...old, ...fresh].slice(-MAX_KEPT_WINDOWS);
}

export interface GridHost {
  readonly listGridSurfaces: () => Promise<readonly GridSurfaceSpec[]>;
  readonly openGridBytes: (surface: string, doc: string, journal: string, base: string) => Promise<GridBytesSession>;
  readonly gridBytesWindow: (surface: string, instance: string, request: GridWindowRequest) => Promise<GridBytesWindow>;
  readonly applyGridBytes: (surface: string, instance: string, request: GridApplyRequest) => Promise<GridCommit>;
  readonly gridBytesCommands: (surface: string, instance: string, selection: GridCommandSelection) => Promise<readonly GridCommandState[]>;
  readonly gridBytesCommand: (surface: string, instance: string, request: GridCommandRequest) => Promise<GridCommandOutcome>;
  readonly closeGridBytes: (surface: string, instance: string) => Promise<void>;
}

export interface GridChange {
  readonly text: string;
  /**
   * Una conferma del provider che riscrive i byte di un commit già pubblicato
   * non ha patch di celle da dare: porta un'operazione di solo testo, e chi la
   * riceve rilegge il sorgente.
   */
  readonly operation: TextOperation;
  readonly origin: EditorChangeOrigin;
}

/// Come è andato un comando dato con `GridEngine.run`: il risultato come
/// testo JSON, o la ragione del rifiuto (`null`: non è arrivato). Un rifiuto
/// che il provider dice con un codice chiuso (`refusals.ts`) porta anche il
/// codice, e la ragione è già la sua frase nella lingua di chi guarda.
export type GridRun =
  | { readonly ok: true; readonly result: string | null }
  | { readonly ok: false; readonly error: string | null; readonly refusal?: GridRefusal };

/// Che cosa fa un comando del catalogo (`effetto` di `catalogo.generated.json`):
/// cambia la cartella, la legge, o cambia soltanto ciò che si vede.
export type GridCommandEffect = "cambia" | "legge" | "mostra";

/**
 * La griglia di una cartella di Excel: il testo della sessione è il giornale
 * delle sue celle cambiate, e la griglia si apre sui byte con la versione 2
 * del protocollo (`editors/grid/workbook.ts`).
 */
export interface GridEngineOptions {
  readonly surfaceId: string;
  readonly formatId?: string | null;
  readonly revision?: string;
  /// Il documento, per aprire la versione 2 sui suoi byte.
  readonly documentId?: string | (() => string);
  /// La revisione dei byte da cui il giornale discende adesso: cambia a ogni
  /// salvataggio. Senza, si usa `revision`.
  readonly base?: () => string | null;
  /// La revisione dei byte che il file ha adesso sul disco. La griglia la
  /// chiede quando i byte di `base` non ci sono più (il file è cambiato
  /// fuori mentre il giornale aveva modifiche): si apre allora il giornale
  /// su quelli, come li scriverebbe «Tieni il mio testo», invece di restare
  /// bianca.
  readonly diskRevision?: () => Promise<string | null>;
  /// La scrittura del giornale in volo, o `null`: si compie quando la
  /// sessione ha il suo esito e la griglia il testo sui byte nuovi. Annulla e
  /// ripeti la aspettano, poi vanno alla sessione riaperta su quei byte: un
  /// comando annullato mentre il giornale si scrive non si toglierebbe più
  /// dal file (IMP-6400).
  readonly writing?: () => Promise<void> | null;
  readonly onChange: (change: GridChange) => void;
  readonly onSelectionChange: () => void;
  /// Il catalogo dei comandi è cambiato (`GridEngine.commands`).
  readonly onCommands?: () => void;
  /// Copia o Taglia hanno messo `text` negli appunti `data`: le celle sono la
  /// selezione di adesso (`GridEngine.selectionRefs`).
  readonly onCopy?: (data: Pick<DataTransfer, "setData">, text: string) => void;
  /// Il pennello si è acceso o spento (`GridEngine.startPaint`).
  readonly onPaint?: (on: boolean) => void;
  /// Un comando chiede una finestra di dialogo alla shell.
  readonly onDialog?: (dialog: GridDialog) => void;
  /// «Inserisci funzione» dalla barra della formula o con Maiusc F3: chi
  /// ospita apre il suo elenco sotto `anchor` senza chiudere la cella che si
  /// scrive. Falso se non ne ha uno: si apre la finestra.
  readonly onInsertFunction?: (anchor: HTMLElement) => boolean;
  /// Vero se l'accordo è anche di un comando dell'app: in sola lettura la
  /// griglia non lo ferma per dire che il foglio non si cambia.
  readonly shellOwns?: (event: KeyboardEvent) => boolean;
  /// La cartella mostrata è cambiata: vista del foglio, tabelle o libro.
  readonly onView?: () => void;
  /// Il modo della cella è cambiato (`GridEngine.editMode`).
  readonly onEditMode?: () => void;
  /// Il pulsante del filtro di una colonna chiede il suo riquadro
  /// (`engine-filtro.ts`). Senza, la griglia non mostra i pulsanti e non
  /// legge lo stato del filtro.
  readonly onColumnFilter?: (request: ColumnFilterRequest) => void;
  /// Lo stato del filtro è cambiato (`GridEngine.filteredRows`).
  readonly onFilter?: () => void;
  readonly grid?: GridHost;
  readonly theme?: Theme;
  /// Il lettore dei PDF della shell: l'anteprima di stampa ci disegna le
  /// pagine.
  readonly pdf?: PdfEngineLoader;
  /// L'esportazione in PDF della cartella, con l'export dell'host: se si può
  /// adesso, e come si chiede.
  readonly exportPdf?: { readonly available: () => boolean; readonly run: () => void };
}

function byteOffset(value: number): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new Error("grid source diff offset is not a safe integer");
  }
  return value;
}

function safeSourceBoundary(bytes: Uint8Array, at: number): boolean {
  return at >= 0
    && at <= bytes.length
    && !(at > 0 && at < bytes.length && bytes[at - 1] === 0x0d && bytes[at] === 0x0a);
}

/// Se l'esito di un comando non porta modifiche al giornale.
export function emptyEdit(edit: GridCommit["edit"]): boolean {
  return edit.from === edit.to && !edit.inserted;
}

export function applySourceEdit(source: string, edit: GridCommit["edit"]): string {
  if (typeof edit.deleted !== "string" || typeof edit.inserted !== "string") {
    throw new Error("grid source diff has invalid text");
  }
  const bytes = new TextEncoder().encode(source);
  const from = byteOffset(edit.from);
  const to = byteOffset(edit.to);
  if (from > to || to > bytes.length || !safeSourceBoundary(bytes, from) || !safeSourceBoundary(bytes, to)) {
    throw new Error("grid source diff splits UTF-8 or CRLF");
  }
  let deleted: string;
  try {
    deleted = new TextDecoder("utf-8", { fatal: true }).decode(bytes.slice(from, to));
  } catch {
    throw new Error("grid source diff splits UTF-8 or CRLF");
  }
  if (deleted !== edit.deleted) throw new Error("grid source diff preimage mismatch");
  const inserted = new TextEncoder().encode(edit.inserted);
  const resultLength = from + inserted.length + bytes.length - to;
  if (!Number.isSafeInteger(resultLength)) throw new Error("grid source diff result is too large");
  const result = new Uint8Array(resultLength);
  result.set(bytes.slice(0, from), 0);
  result.set(inserted, from);
  result.set(bytes.slice(to), from + inserted.length);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(result);
  } catch {
    throw new Error("grid source diff has invalid UTF-8");
  }
}
