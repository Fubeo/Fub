// La scheda di foglio sul banco dei test: il `GridHost` finto che conta
// aperture, finestre e chiusure, la scheda montata nel suo contesto finto e i
// gesti. Solo per i test di `card*.test.ts`.
import fixture from "../../__fixtures__/xlsx-grid.json";
import type {
  GridBytesSession,
  GridBytesWindow,
  GridCellStyle,
  GridMerge,
  GridObject,
  GridSurfaceSpec,
  GridWindowRequest,
  PluginError,
} from "../../host/contract";
import { openLifetime, type Lifetime } from "../../ui/lifetime";
import { CardCache } from "../canvas/card-cache";
import type {
  CardContext,
  CardEditorPort,
  CardEditorState,
  CardMode,
  CardView,
  CardWriting,
} from "../core/cards/contract";
import type { CanvasNode } from "../canvas/model";
import {
  SHEET_CARD_COLUMN_HEADER,
  SHEET_CARD_COLUMN_WIDTH,
  SHEET_CARD_ROW_HEADER,
  SHEET_CARD_ROW_HEIGHT,
  sheetCardRenderer,
  type SheetCardPort,
} from "./card";
import type { GridHost } from "./engine";

export const PATH = "Statistica/voti.xlsx";
export const FORMAT = "xlsx";
/// Cinque colonne e quattro righe di serie, intestazioni comprese.
export const WIDTH = SHEET_CARD_ROW_HEADER + SHEET_CARD_COLUMN_WIDTH * 5;
export const HEIGHT = SHEET_CARD_COLUMN_HEADER + SHEET_CARD_ROW_HEIGHT * 4;

export const BOOK = (fixture.session as GridBytesSession).book;
export const PLAIN = (fixture.windows[0] as GridBytesWindow).styles[0]!;
export const VIEW = (fixture.windows[0] as GridBytesWindow).view;

export interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
}

export function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

export async function settle(): Promise<void> {
  for (let i = 0; i < 40; i++) await Promise.resolve();
}

export function conflict(): PluginError {
  return { kind: "conflict", message: "stale" };
}

export interface SheetShape {
  readonly id: string;
  /// Il nome che si legge; senza, è `id`.
  readonly name?: string;
  readonly rows: number;
  readonly columns: number;
}

export interface FakeOptions {
  sheets?: readonly SheetShape[];
  active?: string;
  hidden?: string[];
  merges?: GridMerge[];
  /// Le righe nascoste (per indice) e quelle alte, in punti.
  hiddenRows?: ReadonlySet<number>;
  rowHeight?: (index: number) => number | null;
  styleOf?: (row: number, column: number) => GridCellStyle | null;
  surfaces?: GridSurfaceSpec[];
  /// Quante aperture rifiutare con `conflict` prima di aprire.
  stale?: number;
  /// La risposta di `fub.part` al testo della parte (T43); senza, la
  /// sessione non serve il comando.
  part?: (text: string) => unknown;
  /// Le celle con un valore non ricalcolato.
  staleAt?: (row: number, column: number) => boolean;
  /// Gli oggetti della finestra (T54: il grafico).
  objects?: (request: GridWindowRequest) => GridObject[];
}

export interface FakeHost extends GridHost {
  readonly opens: { surface: string; doc: string; journal: string; base: string }[];
  readonly windows: { instance: string; request: GridWindowRequest }[];
  readonly closes: string[];
  applies: number;
  commands: number;
  /// I testi delle parti chieste con `fub.part`.
  readonly parts: string[];
  /// Se c'è, la prossima apertura (o finestra) aspetta questa promessa.
  holdOpen: Deferred<void> | null;
  holdWindow: Deferred<void> | null;
  revision: string;
  options: FakeOptions;
}

export function display(row: number, column: number): string {
  return `R${row + 1}C${column + 1}`;
}

export function fakeHost(options: FakeOptions = {}): FakeHost {
  let counter = 0;
  const sheets = () => options.sheets ?? [{ id: "s1", rows: 100, columns: 26 }];
  const host: FakeHost = {
    opens: [],
    windows: [],
    closes: [],
    applies: 0,
    commands: 0,
    parts: [],
    holdOpen: null,
    holdWindow: null,
    revision: "rev-1",
    options,
    async listGridSurfaces() {
      return options.surfaces ?? [
        { id: "text-grid", format: FORMAT, family: "text", protocol_version: 2 },
        { id: "old-grid", format: FORMAT, family: "grid", protocol_version: 1 },
        { id: "csv-grid", format: "csv", family: "grid", protocol_version: 2 },
        { id: "xlsx-grid", format: FORMAT, family: "grid", protocol_version: 2 },
      ];
    },
    async openGridBytes(surface, doc, journal, base) {
      host.opens.push({ surface, doc, journal, base });
      const held = host.holdOpen;
      host.holdOpen = null;
      if (held) await held.promise;
      if ((options.stale ?? 0) > 0) {
        options.stale! -= 1;
        throw conflict();
      }
      const list = sheets();
      return {
        instance: `i${++counter}`,
        revision: host.revision,
        sheets: list.map((sheet) => ({ id: sheet.id, name: sheet.name ?? sheet.id, row_count: sheet.rows, column_count: sheet.columns })),
        active: options.active ?? list[0]!.id,
        hidden: options.hidden ?? [],
        notices: [],
        conflicts: [],
        commands: options.part ? [{ id: "fub.part", enabled: true, reason: null }] : [],
        book: BOOK,
      };
    },
    async gridBytesWindow(_surface, instance, request) {
      host.windows.push({ instance, request });
      const held = host.holdWindow;
      host.holdWindow = null;
      if (held) await held.promise;
      const sheet = sheets().find((candidate) => candidate.id === request.sheet)!;
      const rows = Array.from({ length: request.row_count }, (_, at) => {
        const index = request.row_start + at;
        return { id: `r${index}`, index, height: options.rowHeight?.(index) ?? null, hidden: options.hiddenRows?.has(index) ?? false };
      });
      const columns = Array.from({ length: request.column_count }, (_, at) => {
        const index = request.column_start + at;
        return { id: `c${index}`, index, width: null, hidden: false };
      });
      const styles: GridCellStyle[] = [PLAIN];
      const cells = rows.flatMap((row) => columns.map((column) => {
        const own = options.styleOf?.(row.index, column.index) ?? null;
        let style = 0;
        if (own) {
          styles.push(own);
          style = styles.length - 1;
        }
        const text = display(row.index, column.index);
        return {
          key: { sheet: sheet.id, row: row.id, column: column.id },
          input: text,
          style,
          value: { kind: "text" as const, value: text },
          display: text,
          lock: null,
          stale: options.staleAt?.(row.index, column.index) ?? false,
          conflict: false,
          data_bar: null,
          icon: null,
          comment: null,
          link: null,
        };
      }));
      const merges = (options.merges ?? []).filter((merge) =>
        merge.row <= request.row_start + request.row_count - 1 && merge.row + merge.rows - 1 >= request.row_start
        && merge.column <= request.column_start + request.column_count - 1 && merge.column + merge.columns - 1 >= request.column_start);
      return {
        revision: request.revision,
        sheet: sheet.id,
        row_start: request.row_start,
        column_start: request.column_start,
        total_rows: sheet.rows,
        total_columns: sheet.columns,
        rows,
        columns,
        cells,
        styles,
        merges,
        view: VIEW,
        tables: [],
        objects: options.objects?.(request) ?? [],
      };
    },
    async applyGridBytes() {
      host.applies += 1;
      throw new Error("the sheet card never writes");
    },
    async gridBytesCommands() {
      host.commands += 1;
      return [];
    },
    async gridBytesCommand(_surface, _instance, request) {
      if (request.command.id === "fub.part" && options.part) {
        const text = (JSON.parse(request.command.params) as { part: string }).part;
        host.parts.push(text);
        return { result: JSON.stringify(options.part(text)) } as never;
      }
      host.commands += 1;
      throw new Error("the sheet card runs no commands");
    },
    async closeGridBytes(_surface, instance) {
      host.closes.push(instance);
    },
  };
  return host;
}

export interface Bench {
  readonly host: HTMLElement;
  readonly grid: FakeHost;
  readonly lifetime: Lifetime;
  readonly port: SheetCardPort & { sources: number; changed: (() => void)[]; unwatched: number; opened: string[] };
  readonly missing: { count: number };
  readonly size: { width: number; height: number };
  /// Ciò che la scheda ha detto alla tela della scrittura (T42).
  readonly writings: (CardWriting | null)[];
  readonly states: [CardEditorState | null, string | undefined][];
  /// Quante volte la scheda ha detto che le celle si sono spostate (T38), e
  /// che cosa fare ogni volta (per guardare la scheda in quel momento).
  readonly cells: { count: number; seen: (() => void) | null };
  /// Quante volte la scheda ha detto `enterable`.
  readonly enterable: { count: number };
  /// Le altezze chieste dalla scheda nella nota (T43) e le parti scelte.
  readonly fits: (number | null)[];
  readonly chosen: string[];
  mount(mode: CardMode): CardView;
  root(): HTMLElement;
}

let benches: Bench[] = [];

/// Le schede montate dal test che finisce, e la lista vuota per il prossimo.
export function takeBenches(): Bench[] {
  const taken = benches;
  benches = [];
  return taken;
}

export function bench(options: FakeOptions & {
  source?: () => Promise<{ journal: string; base: string; format: string | null } | null>;
  withOpen?: boolean;
  editors?: CardEditorPort;
  /// Dentro una nota (T43), con la parte del `subpath`.
  note?: boolean;
  subpath?: string;
} = {}): Bench {
  const element = document.createElement("div");
  document.body.append(element);
  const grid = fakeHost(options);
  const lifetime = openLifetime();
  const missing = { count: 0 };
  const size = { width: WIDTH, height: HEIGHT };
  const port: Bench["port"] = {
    host: grid,
    sources: 0,
    changed: [],
    unwatched: 0,
    opened: [],
    async source() {
      port.sources += 1;
      if (options.source) return options.source();
      return { journal: "", base: `base-${port.sources}`, format: FORMAT };
    },
    paper: () => undefined,
    watch(_path, changed) {
      port.changed.push(changed);
      return () => {
        port.unwatched += 1;
      };
    },
    ...(options.withOpen === false ? {} : {
      open(path: string) {
        port.opened.push(path);
      },
    }),
  };
  const renderer = sheetCardRenderer(port);
  const node = { id: "n1", type: "file", file: PATH, x: 0, y: 0, width: WIDTH, height: HEIGHT } as CanvasNode;
  const writings: Bench["writings"] = [];
  const states: Bench["states"] = [];
  const cells: Bench["cells"] = { count: 0, seen: null };
  const enterable: Bench["enterable"] = { count: 0 };
  const fits: Bench["fits"] = [];
  const chosen: Bench["chosen"] = [];
  const made: Bench = {
    host: element,
    grid,
    lifetime,
    port,
    missing,
    size,
    writings,
    states,
    cells,
    enterable,
    fits,
    chosen,
    mount(mode) {
      const context: CardContext = {
        path: PATH,
        subpath: options.subpath ?? null,
        ...(options.note ? {
          host: "note" as const,
          fitHeight: (height: number | null) => {
            fits.push(height);
          },
          choosePart: (part: string) => {
            chosen.push(part);
          },
        } : {}),
        documentId: "Lavagne/studio.canvas",
        lifetime,
        snapshots: new CardCache(),
        size: () => size,
        zoom: () => 1,
        missing: () => {
          missing.count += 1;
        },
        cellsShown: () => {
          cells.count += 1;
          cells.seen?.();
        },
        enterable: () => {
          enterable.count += 1;
        },
        ...(options.editors ? {
          editors: options.editors,
          writing: (writing: CardWriting | null) => {
            writings.push(writing);
          },
          editState: (state: CardEditorState | null, reason?: string) => {
            states.push([state, reason]);
          },
        } : {}),
      };
      return renderer.mount(node, element, mode, context);
    },
    root: () => element.querySelector<HTMLElement>(".canvas-card-sheet")!,
  };
  benches.push(made);
  return made;
}

export function cellTexts(root: HTMLElement): string[] {
  return [...root.querySelectorAll<HTMLElement>(".grid-cell")].map((cell) => cell.textContent ?? "");
}

export function cell(root: HTMLElement, row: number, column: number): HTMLElement {
  const found = root.querySelector<HTMLElement>(`.grid-cell[data-row="${row}"][data-column="${column}"]`);
  if (!found) throw new Error(`no cell ${row},${column}`);
  return found;
}

export function pointer(target: Element, type: string, buttons = 1): void {
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, buttons }));
}

export function wheel(target: Element, deltaY: number, extra: WheelEventInit = {}): WheelEvent {
  const event = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY, ...extra });
  // Il DOM di prova non porta i tasti dall'inizializzatore della rotella.
  for (const key of ["ctrlKey", "metaKey", "shiftKey"] as const) Object.defineProperty(event, key, { value: extra[key] ?? false });
  target.dispatchEvent(event);
  return event;
}

export function copyKey(): KeyboardEvent {
  return new KeyboardEvent("keydown", { key: "c", ctrlKey: true, bubbles: true, cancelable: true });
}
