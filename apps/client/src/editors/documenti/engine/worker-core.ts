// Il cuore del worker del motore dei documenti (piano dell'editor Word, T17):
// una funzione pura sopra le esportazioni del modulo del ponte
// (`crates/fub-docx-wasm/src/abi.rs`), senza `self` né `postMessage`, così le
// prove la fanno girare in Node col modulo vero. `worker.ts` la collega al
// worker.
//
// Le regole del ponte: l'ingresso si scrive in memoria chiesta a `fub_alloc`
// e si libera con `fub_free`, anche se la chiamata fallisce; la risposta, o
// l'errore `{"error": {"code", "message"}}`, sta nell'uscita
// (`fub_out_ptr`, `fub_out_len`) fino alla chiamata dopo, e si copia subito.
// Qui il JSON del ponte diventa il protocollo di `protocol.ts`: una forma
// inattesa è `invalid_reply`, mai un valore passato a metà. Una trappola del
// WebAssembly (`panic=abort`, la memoria finita, la pila esaurita) lascia il
// modulo in uno stato che non si conosce: da lì ogni chiamata risponde
// `trap`, e il client fa partire un worker nuovo.

import { isPageDisplay } from "./display";
import type {
  DocBandState,
  DocCaret,
  DocCheckedList,
  DocCellsState,
  DocCommandState,
  DocEngineErrorCode,
  DocFontNeed,
  DocHit,
  DocInk,
  DocInkState,
  DocLink,
  DocObject,
  DocObjectKind,
  DocOpenOptions,
  DocPageBand,
  DocPageState,
  DocParaState,
  DocPos,
  DocProofPara,
  DocProofRect,
  DocRect,
  DocSelection,
  DocStory,
  DocWorkerEnvelope,
  DocWorkerError,
  DocWorkerReply,
  DocWorkerRequest,
  DocWorkerResult,
  DocWrap,
} from "./protocol";

/** Le esportazioni del modulo del ponte. */
export interface DocxWasmExports {
  readonly memory: WebAssembly.Memory;
  fub_alloc(len: number): number;
  fub_free(ptr: number, len: number): void;
  fub_add_font(ptr: number, len: number): number;
  fub_open(ptr: number, len: number, optionsPtr: number, optionsLen: number): number;
  fub_cmd(handle: number, ptr: number, len: number): number;
  /** La pagina intera se `to` non viene dopo `from`; `watch` diverso da 0 la fa seguire dai comandi. */
  fub_display_in(handle: number, page: number, from: number, to: number, watch: number): number;
  /** `within`: 0 il testo che si vede lì, 1 l'intestazione o il piè, 2 il corpo, 3 la parte `part`. */
  fub_hit(handle: number, page: number, x: number, y: number, within: number, part: number): number;
  fub_caret(handle: number, ptr: number, len: number): number;
  fub_objects(handle: number, ptr: number, len: number): number;
  fub_set_drawing(handle: number, ptr: number, len: number): number;
  fub_state(handle: number, ptr: number, len: number): number;
  fub_selected_text(handle: number, ptr: number, len: number): number;
  fub_count_words(handle: number, ptr: number, len: number): number;
  fub_proof_text(handle: number, page: number): number;
  fub_proof_rects(handle: number, ptr: number, len: number): number;
  fub_find(handle: number, ptr: number, len: number): number;
  fub_page_size(handle: number, page: number): number;
  fub_serialize(handle: number): number;
  fub_fonts_needed(handle: number): number;
  fub_relayout(handle: number): number;
  fub_face(id: number): number;
  fub_media(handle: number, ptr: number, len: number): number;
  fub_close(handle: number): number;
  fub_out_ptr(): number;
  fub_out_len(): number;
}

const FUNCTIONS = [
  "fub_alloc",
  "fub_free",
  "fub_add_font",
  "fub_open",
  "fub_cmd",
  "fub_display_in",
  "fub_hit",
  "fub_caret",
  "fub_objects",
  "fub_set_drawing",
  "fub_state",
  "fub_selected_text",
  "fub_count_words",
  "fub_proof_text",
  "fub_proof_rects",
  "fub_find",
  "fub_page_size",
  "fub_serialize",
  "fub_fonts_needed",
  "fub_relayout",
  "fub_face",
  "fub_media",
  "fub_close",
  "fub_out_ptr",
  "fub_out_len",
] as const;

/** Le esportazioni di un'istanza, se sono quelle del ponte. */
export function asDocxExports(exports: WebAssembly.Exports): DocxWasmExports {
  if (!(exports.memory instanceof WebAssembly.Memory)) throw new Error("the module does not export its memory");
  for (const name of FUNCTIONS) {
    if (typeof exports[name] !== "function") throw new Error(`the module does not export ${name}`);
  }
  return exports as unknown as DocxWasmExports;
}

const ENGINE_CODES: ReadonlySet<string> = new Set<DocEngineErrorCode>([
  "request",
  "limit",
  "handle",
  "locked",
  "unreadable",
  "command",
  "params",
  "disabled",
  "failed",
  "page",
  "cells",
  "story",
]);

/** Una chiamata che finisce con un errore del protocollo. */
class CallFailure extends Error {
  constructor(readonly failure: DocWorkerError) {
    super(failure.message);
  }
}

const invalid = (what: string): CallFailure =>
  new CallFailure({ code: "invalid_reply", message: `the bridge answered an unexpected ${what}` });

function record(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw invalid(what);
  return value as Record<string, unknown>;
}

function count(value: unknown, what: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw invalid(what);
  return value;
}

/** Le liste che un comando ha guardato: `[pagina]`, o `[pagina, da, a]` di una fascia. */
function checkedLists(value: unknown): DocCheckedList[] {
  if (!Array.isArray(value)) throw invalid("command");
  return value.map((entry: unknown): DocCheckedList => {
    if (!Array.isArray(entry) || (entry.length !== 1 && entry.length !== 3)) throw invalid("command");
    const page = count(entry[0], "page");
    return entry.length === 1 ? [page] : [page, finite(entry[1], "band"), finite(entry[2], "band")];
  });
}

function finite(value: unknown, what: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw invalid(what);
  return value;
}

function story(value: unknown): DocStory {
  if (value === "body") return "body";
  const part = record(value, "story");
  return { part: count(part.part, "story") };
}

function pos(value: unknown): DocPos {
  const p = record(value, "position");
  if (!Array.isArray(p.path)) throw invalid("position");
  return { story: story(p.story), path: p.path.map((n) => count(n, "position")), off: count(p.off, "position") };
}

function selection(value: unknown): DocSelection {
  const s = record(value, "selection");
  const ends = { anchor: pos(s.anchor), focus: pos(s.focus) };
  return {
    ...ends,
    ...(typeof s.cells === "string" ? { cells: s.cells } : {}),
    ...(typeof s.storyName === "string" ? { storyName: s.storyName } : {}),
    ...(typeof s.place === "string" ? { place: s.place } : {}),
  };
}

function caret(value: unknown): DocCaret | null {
  if (value === null) return null;
  const c = record(value, "caret");
  return {
    page: count(c.page, "caret"),
    x: finite(c.x, "caret"),
    top: finite(c.top, "caret"),
    height: finite(c.height, "caret"),
    width: finite(c.width, "caret"),
  };
}

function numbers(value: unknown, length: number): number[] {
  if (!Array.isArray(value) || value.length !== length) throw invalid("page size");
  return value.map((n) => finite(n, "page size"));
}

/** L'intestazione o il piè di pagina di una pagina. */
function band(value: unknown): DocPageBand {
  const b = record(value, "page size");
  return { story: b.story === null ? null : count(b.story, "page size"), y: numbers(b.y, 2) as [number, number] };
}

/** L'impronta delle misure delle pagine: si confronta, non si legge. */
function hash(value: unknown): string {
  if (typeof value !== "string") throw invalid("command");
  return value;
}

function proofPara(value: unknown): DocProofPara {
  const p = record(value, "proof paragraph");
  if (
    !Array.isArray(p.path) ||
    typeof p.text !== "string" ||
    (p.lang !== null && typeof p.lang !== "string") ||
    typeof p.list !== "boolean" ||
    !Array.isArray(p.skip)
  ) {
    throw invalid("proof paragraph");
  }
  const skip = p.skip.map((pair): [number, number] => {
    if (!Array.isArray(pair) || pair.length !== 2) throw invalid("proof paragraph");
    return [count(pair[0], "proof paragraph"), count(pair[1], "proof paragraph")];
  });
  return {
    path: p.path.map((n) => count(n, "proof paragraph")),
    text: p.text,
    lang: p.lang as string | null,
    list: p.list,
    skip,
  };
}

function proofRect(value: unknown): DocProofRect {
  if (!Array.isArray(value) || value.length !== 4) throw invalid("rectangle");
  const [x, y, w, h] = value.map((n) => finite(n, "rectangle"));
  return { x, y, w, h };
}

/** I rettangoli della selezione: `[[pagina, x, y, w, h], …]` del ponte. */
function rects(value: unknown): DocRect[] {
  if (!Array.isArray(value)) throw invalid("selection rectangles");
  return value.map((r) => {
    if (!Array.isArray(r) || r.length !== 5) throw invalid("selection rectangle");
    const what = "selection rectangle";
    return { page: count(r[0], what), x: finite(r[1], what), y: finite(r[2], what), w: finite(r[3], what), h: finite(r[4], what) };
  });
}

/** Un risultato di `fub_find`. */
function hit(value: unknown): DocHit {
  const h = record(value, "found text");
  return { start: pos(h.start), end: pos(h.end), rects: rects(h.rects) };
}

const KINDS: ReadonlySet<unknown> = new Set<DocObjectKind>(["image", "shape", "text", "group", "graphic", "equation"]);
const WRAPS: ReadonlySet<unknown> = new Set<DocWrap>(["inline", "square", "tight", "through", "topAndBottom", "behindText", "inFrontOfText"]);
/** Gli allineamenti che il ponte può dire. */
const ALIGNS = new Set(["left", "center", "right", "justify"]);

function flag(value: unknown, what: string): boolean {
  if (typeof value !== "boolean") throw invalid(what);
  return value;
}

/** Le penne che un tratto a mano può dire. */
const INK_TOOLS: ReadonlySet<unknown> = new Set<DocInk["tool"]>(["pen", "pencil", "highlighter"]);

/** Il tratto a mano di un oggetto di `fub_objects`, o `null` per gli altri. */
function ink(value: unknown): DocInk | null {
  if (value === null) return null;
  const what = "ink stroke";
  const i = record(value, what);
  if (!INK_TOOLS.has(i.tool) || (i.color !== null && typeof i.color !== "string") || !Array.isArray(i.paths)) throw invalid(what);
  return {
    order: i.order === null ? null : count(i.order, what),
    tool: i.tool as DocInk["tool"],
    color: i.color,
    width: finite(i.width, what),
    paths: i.paths.map((path) => {
      if (!Array.isArray(path)) throw invalid(what);
      return path.map((p) => {
        if (!Array.isArray(p) || p.length !== 2) throw invalid(what);
        return [finite(p[0], what), finite(p[1], what)] as const;
      });
    }),
  };
}

/** Un oggetto di `fub_objects`. */
function object(value: unknown): DocObject {
  const what = "object";
  const o = record(value, what);
  if (!KINDS.has(o.kind) || !WRAPS.has(o.wrap) || !Array.isArray(o.boxes) || !Array.isArray(o.parts) || typeof o.alt !== "string") throw invalid(what);
  if (o.svg !== null && typeof o.svg !== "string") throw invalid(what);
  return {
    page: count(o.page, what),
    x: finite(o.x, what),
    y: finite(o.y, what),
    w: finite(o.w, what),
    h: finite(o.h, what),
    deg: finite(o.deg, what),
    flipH: flag(o.flipH, what),
    flipV: flag(o.flipV, what),
    pos: pos(o.pos),
    wrap: o.wrap as DocWrap,
    kind: o.kind as DocObjectKind,
    movable: flag(o.movable, what),
    resizable: flag(o.resizable, what),
    min: finite(o.min, what),
    textBox: flag(o.textBox, what),
    boxes: o.boxes.map((b) => {
      if (!Array.isArray(b) || b.length !== 4) throw invalid(what);
      return [finite(b[0], what), finite(b[1], what), finite(b[2], what), finite(b[3], what)] as const;
    }),
    parts: o.parts.map((part) => count(part, what)),
    hf: flag(o.hf, what),
    svg: o.svg,
    alt: o.alt,
    ink: ink(o.ink),
  };
}

function paraState(value: unknown): DocParaState | null {
  if (value === null) return null;
  const p = record(value, "paragraph state");
  if (typeof p.align !== "string" || !ALIGNS.has(p.align)) throw invalid("paragraph state");
  if (p.list !== null && p.list !== "bullet" && p.list !== "number") throw invalid("paragraph state");
  return {
    align: p.align as DocParaState["align"],
    list: p.list,
    level: count(p.level, "paragraph state"),
    indent: finite(p.indent, "paragraph state"),
    lineSpacing: p.lineSpacing === null ? null : finite(p.lineSpacing, "paragraph state"),
  };
}

/** Un nome che il ponte dà solo quando ce n'è uno. */
function nameOrNull(value: unknown, what: string): string | null {
  if (value !== null && typeof value !== "string") throw invalid(what);
  return value;
}

function pageState(value: unknown): DocPageState {
  const p = record(value, "page state");
  return {
    paper: nameOrNull(p.paper, "page state"),
    landscape: flag(p.landscape, "page state"),
    margins: nameOrNull(p.margins, "page state"),
    header: bandState(p.header),
    footer: bandState(p.footer),
    number: pageNumber(p.number),
    sections: count(p.sections, "page state"),
  };
}

function inkState(value: unknown): DocInkState {
  const ink = record(value, "ink state");
  return { any: flag(ink.any, "ink state"), hidden: flag(ink.hidden, "ink state"), auto: flag(ink.auto, "ink state") };
}

function cellsState(value: unknown): DocCellsState | null {
  if (value === null) return null;
  const c = record(value, "cells state");
  const can = (key: keyof DocCellsState): boolean => flag(c[key], "cells state");
  return { merge: can("merge"), up: can("up"), down: can("down"), left: can("left"), right: can("right"), halve: can("halve"), split: can("split") };
}

/** Un'intestazione o un piè: `null` se non c'è, il testo solo se è semplice. */
function bandState(value: unknown): DocBandState | null {
  if (value === null) return null;
  const b = record(value, "page state");
  return { text: nameOrNull(b.text, "page state") };
}

const PAGE_NUMBERS: readonly DocPageState["number"][] = ["none", "center", "right", "of", "other"];

function pageNumber(value: unknown): DocPageState["number"] {
  if (!PAGE_NUMBERS.includes(value as DocPageState["number"])) throw invalid("page state");
  return value as DocPageState["number"];
}

function linkState(value: unknown): DocLink | null {
  if (value === null) return null;
  const link = record(value, "link");
  if (typeof link.url !== "string") throw invalid("link");
  return { url: link.url, start: pos(link.start), end: pos(link.end) };
}

function commandState(value: Record<string, unknown>): DocCommandState {
  if (!Array.isArray(value.disabled) || !value.disabled.every((id) => typeof id === "string")) {
    throw invalid("state");
  }
  return {
    format: record(value.format, "state"),
    para: paraState(value.para),
    undo: flag(value.undo, "state"),
    redo: flag(value.redo, "state"),
    track: flag(value.track, "state"),
    table: flag(value.table, "state"),
    cells: cellsState(value.cells),
    page: pageState(value.page),
    changes: count(value.changes, "state"),
    change: flag(value.change, "state"),
    selection: flag(value.selection, "state"),
    selected: nameOrNull(value.selected, "state"),
    blank: flag(value.blank, "state"),
    link: linkState(value.link),
    disabled: value.disabled as string[],
    ink: inkState(value.ink),
    revision: revision(value.revision),
  };
}

/** La revisione del ponte: un `u64` che attraversa il JSON come stringa. */
function revision(value: unknown): number {
  if (typeof value !== "string" || !/^\d+$/.test(value)) throw invalid("revision");
  const n = Number(value);
  if (!Number.isSafeInteger(n)) throw invalid("revision");
  return n;
}

function fontNeed(value: unknown): DocFontNeed {
  const f = record(value, "font");
  const shownAs = f.shown_as;
  if (
    typeof f.font !== "string" ||
    !Array.isArray(shownAs) ||
    !shownAs.every((family) => typeof family === "string") ||
    typeof f.metric_compatible !== "boolean"
  ) {
    throw invalid("font");
  }
  return { font: f.font, shownAs: shownAs as string[], metricCompatible: f.metric_compatible };
}

/** Le opzioni d'apertura con i nomi del ponte (`OpenOptions` di `api.rs`). */
function openOptions(options: DocOpenOptions): Record<string, unknown> {
  return {
    now_ms: options.nowMs,
    offset_secs: options.offsetSecs,
    lang: options.lang,
    author: options.author,
    initials: options.initials,
  };
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export interface DocWorkerCoreDeps {
  /**
   * Il modulo istanziato. Se rifiuta, le chiamate che lo aspettavano rispondono
   * `load_failed` e la prossima riprova da capo.
   */
  readonly instantiate: () => Promise<DocxWasmExports>;
  /** L'orologio dei millisecondi impiegati a serializzare. */
  readonly now?: () => number;
}

/** La risposta e i buffer da trasferire con lei. */
export interface DocWorkerAnswer {
  readonly reply: DocWorkerReply;
  readonly transfer: Transferable[];
}

export type DocWorkerCore = (envelope: DocWorkerEnvelope) => Promise<DocWorkerAnswer>;

export function createDocWorkerCore(deps: DocWorkerCoreDeps): DocWorkerCore {
  const now = deps.now ?? (() => performance.now());
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  let loaded: Promise<DocxWasmExports> | null = null;
  /** Il messaggio della trappola, quando il modulo non si usa più. */
  let trapped: string | null = null;
  /** La revisione di ogni documento aperto, dall'ultimo comando. */
  const revisions = new Map<number, number>();

  const exportsOf = (): Promise<DocxWasmExports> => {
    if (!loaded) {
      const attempt = deps.instantiate().catch((error: unknown) => {
        if (loaded === attempt) loaded = null;
        throw new CallFailure({ code: "load_failed", message: messageOf(error) });
      });
      loaded = attempt;
    }
    return loaded;
  };

  const run = (m: DocxWasmExports, request: DocWorkerRequest): { result: DocWorkerResult; transfer: Transferable[] } => {
    const view = () => new Uint8Array(m.memory.buffer, m.fub_out_ptr(), m.fub_out_len());
    const json = (what: string): Record<string, unknown> => {
      let value: unknown;
      try {
        value = JSON.parse(decoder.decode(view()));
      } catch {
        throw invalid(what);
      }
      return record(value, what);
    };
    const fail = (): never => {
      const error = record(json("error").error, "error");
      if (typeof error.code !== "string" || !ENGINE_CODES.has(error.code) || typeof error.message !== "string") {
        throw invalid("error");
      }
      throw new CallFailure({ code: error.code as DocEngineErrorCode, message: error.message });
    };
    const ok = (status: number): void => {
      if (status !== 0) fail();
    };
    const withInput = <T>(data: Uint8Array, call: (ptr: number, len: number) => T): T => {
      const ptr = m.fub_alloc(data.length);
      if (data.length > 0 && ptr === 0) {
        throw new CallFailure({ code: "limit", message: `no memory for an input of ${data.length} bytes` });
      }
      new Uint8Array(m.memory.buffer, ptr, data.length).set(data);
      try {
        return call(ptr, data.length);
      } finally {
        m.fub_free(ptr, data.length);
      }
    };
    /** La risposta di un comando riuscito; le pagine dopo portano la sua revisione. */
    const commandReply = (docId: number): { result: DocWorkerResult; transfer: Transferable[] } => {
      const out = json("command");
      if (!Array.isArray(out.dirty)) throw invalid("command");
      // `also` c'è soltanto quando restano scelti altri oggetti.
      const also = out.also ?? [];
      if (!Array.isArray(also)) throw invalid("command");
      const rev = revision(out.revision);
      revisions.set(docId, rev);
      return {
        result: {
          type: "cmd",
          result: out.result ?? null,
          pageCount: count(out.pages, "page count"),
          dirtyPages: out.dirty.map((page) => count(page, "page")),
          ...(out.checked === undefined ? {} : { checked: checkedLists(out.checked) }),
          selection: selection(out.sel),
          caret: caret(out.caret),
          rects: rects(out.rects),
          also: also.map(pos),
          revision: rev,
          geometry: hash(out.geometry),
          ...(out.from === undefined ? {} : { from: selection(out.from) }),
        },
        transfer: [],
      };
    };
    const text = (value: unknown): Uint8Array => encoder.encode(JSON.stringify(value));

    switch (request.type) {
      case "open": {
        const options = text(openOptions(request.options));
        const handle =
          withInput(request.bytes, (p, n) => withInput(options, (op, on) => m.fub_open(p, n, op, on))) >>> 0;
        if (handle === 0) fail();
        const out = json("open");
        revisions.set(handle, 0);
        return { result: { type: "open", docId: handle, pageCount: count(out.pages, "page count") }, transfer: [] };
      }
      case "addFont": {
        ok(withInput(request.bytes, (p, n) => m.fub_add_font(p, n)));
        return { result: { type: "addFont", faces: count(json("font").faces, "face count") }, transfer: [] };
      }
      case "cmd": {
        const body = text({ id: request.command, params: request.params ?? null, sel: request.selection, pane: request.pane, also: request.also, join: request.join, page: request.page, stay: request.stay });
        ok(withInput(body, (p, n) => m.fub_cmd(request.docId, p, n)));
        return commandReply(request.docId);
      }
      case "objects": {
        ok(withInput(text(request.ask), (p, n) => m.fub_objects(request.docId, p, n)));
        const out = json("objects");
        if (!Array.isArray(out.objects)) throw invalid("objects");
        return {
          result: { type: "objects", objects: out.objects.map((o) => (o === null ? null : object(o))), revision: revision(out.revision) },
          transfer: [],
        };
      }
      case "setDrawing": {
        const body = text({ ...request.drawing, sel: request.selection });
        ok(withInput(body, (p, n) => m.fub_set_drawing(request.docId, p, n)));
        return commandReply(request.docId);
      }
      case "display": {
        const [from, to] = request.band ?? [0, 0];
        ok(m.fub_display_in(request.docId, request.page, from, to, request.watch === false ? 0 : 1));
        const list = json("page");
        if (!isPageDisplay(list)) throw invalid("page");
        const rev = revisions.get(request.docId) ?? 0;
        return { result: { type: "display", page: request.page, revision: rev, list }, transfer: [] };
      }
      case "pageSize": {
        ok(m.fub_page_size(request.docId, request.page));
        const out = json("page size");
        return {
          result: {
            type: "pageSize",
            widthPt: finite(out.w, "page size"),
            heightPt: finite(out.h, "page size"),
            section: count(out.section, "page size"),
            margins: numbers(out.margins, 4) as [number, number, number, number],
            body: numbers(out.body, 2) as [number, number],
            header: band(out.header),
            footer: band(out.footer),
          },
          transfer: [],
        };
      }
      case "hit": {
        const { story } = request;
        const [within, part] = request.seen ? [4, 0] : story === undefined ? [request.header ? 1 : 0, 0] : story === "body" ? [2, 0] : [3, story.part];
        ok(m.fub_hit(request.docId, request.page, request.x, request.y, within, part));
        const out = json("hit");
        return { result: { type: "hit", pos: out.pos === null ? null : pos(out.pos) }, transfer: [] };
      }
      case "caret": {
        const body = request.selection || request.page !== undefined ? text({ sel: request.selection, page: request.page, pane: request.pane }) : new Uint8Array(0);
        ok(withInput(body, (p, n) => m.fub_caret(request.docId, p, n)));
        const out = json("caret");
        return {
          result: { type: "caret", caret: caret(out.caret), rects: rects(out.rects), selection: selection(out.sel) },
          transfer: [],
        };
      }
      case "state": {
        const body = text({ sel: request.selection, ids: request.ids });
        ok(withInput(body, (p, n) => m.fub_state(request.docId, p, n)));
        return { result: { type: "state", state: commandState(json("state")) }, transfer: [] };
      }
      case "selectedText": {
        ok(withInput(text({ sel: request.selection }), (p, n) => m.fub_selected_text(request.docId, p, n)));
        const out = json("selected text");
        return {
          result: { type: "selectedText", text: nameOrNull(out.text, "selected text"), revision: revision(out.revision) },
          transfer: [],
        };
      }
      case "countWords": {
        ok(withInput(text({ sel: request.selection }), (p, n) => m.fub_count_words(request.docId, p, n)));
        const out = json("words");
        return {
          result: { type: "countWords", words: count(out.words, "words"), revision: revision(out.revision) },
          transfer: [],
        };
      }
      case "proofText": {
        ok(m.fub_proof_text(request.docId, request.page));
        const out = json("proof text");
        if (!Array.isArray(out.paras)) throw invalid("proof text");
        return {
          result: { type: "proofText", paras: out.paras.map(proofPara), revision: revision(out.revision) },
          transfer: [],
        };
      }
      case "proofRects": {
        const body = text({ page: request.page, ranges: request.ranges });
        ok(withInput(body, (p, n) => m.fub_proof_rects(request.docId, p, n)));
        const out = json("proof rectangles");
        if (!Array.isArray(out.rects)) throw invalid("proof rectangles");
        const lists = out.rects.map((list) => {
          if (!Array.isArray(list)) throw invalid("proof rectangles");
          return list.map(proofRect);
        });
        return { result: { type: "proofRects", rects: lists, revision: revision(out.revision) }, transfer: [] };
      }
      case "find": {
        const body = text({ text: request.text, ...(request.from ? { from: request.from } : {}) });
        ok(withInput(body, (p, n) => m.fub_find(request.docId, p, n)));
        const out = json("found text");
        if (!Array.isArray(out.hits)) throw invalid("found text");
        const hits = out.hits.map(hit);
        const next = out.next === null ? null : count(out.next, "found text");
        if (next !== null && next >= hits.length) throw invalid("found text");
        return {
          result: { type: "find", hits, total: count(out.total, "found text"), next, revision: revision(out.revision) },
          transfer: [],
        };
      }
      case "serialize": {
        const started = now();
        ok(m.fub_serialize(request.docId));
        const bytes = view().slice();
        const elapsedMs = now() - started;
        return { result: { type: "serialize", bytes, elapsedMs }, transfer: [bytes.buffer] };
      }
      case "fontsNeeded": {
        ok(m.fub_fonts_needed(request.docId));
        const fonts = json("fonts").fonts;
        if (!Array.isArray(fonts)) throw invalid("fonts");
        return { result: { type: "fontsNeeded", fonts: fonts.map(fontNeed) }, transfer: [] };
      }
      case "relayout": {
        ok(m.fub_relayout(request.docId));
        const out = json("layout");
        if (!Array.isArray(out.dirty)) throw invalid("layout");
        const rev = revision(out.revision);
        revisions.set(request.docId, rev);
        return {
          result: {
            type: "relayout",
            pageCount: count(out.pages, "page count"),
            dirtyPages: out.dirty.map((page) => count(page, "page")),
            revision: rev,
          },
          transfer: [],
        };
      }
      case "face": {
        ok(m.fub_face(request.faceId));
        const bytes = view().slice();
        return { result: { type: "face", bytes }, transfer: [bytes.buffer] };
      }
      case "media": {
        ok(withInput(encoder.encode(request.key), (p, n) => m.fub_media(request.docId, p, n)));
        const bytes = view().slice();
        return { result: { type: "media", bytes }, transfer: [bytes.buffer] };
      }
      case "close": {
        ok(m.fub_close(request.docId));
        revisions.delete(request.docId);
        return { result: { type: "close", closed: true }, transfer: [] };
      }
    }
  };

  return async (envelope) => {
    try {
      if (trapped !== null) {
        throw new CallFailure({ code: "trap", message: `the engine stopped: ${trapped}` });
      }
      const m = await exportsOf();
      let answer: { result: DocWorkerResult; transfer: Transferable[] };
      try {
        answer = run(m, envelope.request);
      } catch (error) {
        if (error instanceof CallFailure) throw error;
        // Un errore che non viene dal protocollo è venuto da dentro il modulo
        // (una trappola, la pila finita): il suo stato non si conosce più.
        trapped = messageOf(error);
        revisions.clear();
        throw new CallFailure({ code: "trap", message: `the engine stopped: ${trapped}` });
      }
      return { reply: { kind: "reply", id: envelope.id, ok: true, result: answer.result }, transfer: answer.transfer };
    } catch (error) {
      const failure =
        error instanceof CallFailure ? error.failure : ({ code: "load_failed", message: messageOf(error) } as const);
      return { reply: { kind: "reply", id: envelope.id, ok: false, error: failure }, transfer: [] };
    }
  };
}
