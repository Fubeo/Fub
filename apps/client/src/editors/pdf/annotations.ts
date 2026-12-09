// Store vivo delle annotazioni PDF sul formato `.fubann` (T17).
// È il solo punto della vista che conosce il file: la vista e l'astuccio vedono
// solo segni (`PdfMark`), mentre su disco si scrive con `SceneEngine` e gli
// stessi costruttori della lavagna (`strokeElem`, `shapeElem`, `noteElem`).
import type { TextOperation } from "../core/text-operation";
import { penBrush, type PenId, isPenId } from "../../ink/pens";
import { quantizeInk, type InkSample } from "../../ink/sample";
import { parseInkBrush, penOf } from "../../ink/brush";
import { A4, groupsOf, pageDestination, pageGroups, rootFacts, verdict, type PdfFacts } from "../spatial/pdf/pages";
import { SceneEngine, type Undo } from "../spatial/scene/engine";
import { createId } from "../spatial/scene/ids";
import type { Elem } from "../spatial/scene/serialize";
import type { Op } from "../spatial/scene/ops";
import type { ElementPart } from "../spatial/scene/model";
import { elemOf, fubAttributes } from "../spatial/tools/arrange";
import { PaintBuilder } from "../spatial/painter/paint";
import { SceneIndexer } from "../spatial/tools/hit";
import { strokeElem } from "../spatial/tools/edit";
import { strokePoints } from "../spatial/tools/inkshape";
import { noteElem } from "../spatial/tools/note";
import { shapeElem } from "../spatial/tools/shapes";
import { readBackdrop, type BackdropNotice, type PageBackdrop } from "./backdrop";

/// Lato del segno di una nota (foglietto) in punti PDF.
export const PDF_NOTE = 20;

/// Attributo DOM che porta il colore del foglietto (`skin/astuccio.css`, `[data-pn]`).
export const PDF_NOTE_COLOR_ATTR = "data-pn";

export type PdfMarkKind = "pen" | "hi" | "rect" | "ellipse" | "line" | "arrow" | "cover" | "note";

export type PdfNoteColorIt = "giallo" | "menta" | "rosa" | "azzurro" | "lilla" | "pesca";
export type PdfNoteColorEn = "yellow" | "mint" | "pink" | "blue" | "lilac" | "peach";

const NOTE_IT_TO_EN: Readonly<Record<PdfNoteColorIt, PdfNoteColorEn>> = {
  giallo: "yellow",
  menta: "mint",
  rosa: "pink",
  azzurro: "blue",
  lilla: "lilac",
  pesca: "peach",
};

const NOTE_EN_TO_IT: Readonly<Record<PdfNoteColorEn, PdfNoteColorIt>> = {
  yellow: "giallo",
  mint: "menta",
  pink: "rosa",
  blue: "azzurro",
  lilac: "lilla",
  peach: "pesca",
};

export function noteColorToAttr(c: string): PdfNoteColorEn {
  if (c in NOTE_IT_TO_EN) return NOTE_IT_TO_EN[c as PdfNoteColorIt];
  if (c in NOTE_EN_TO_IT) return c as PdfNoteColorEn;
  return "yellow";
}

export function noteColorFromAttr(attr: string | undefined): PdfNoteColorIt {
  if (attr && attr in NOTE_EN_TO_IT) return NOTE_EN_TO_IT[attr as PdfNoteColorEn];
  return "giallo";
}

export interface PdfMark {
  id: string;
  k: PdfMarkKind;
  c: string;
  s?: number;
  pts?: number[];
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  x2?: number;
  y2?: number;
  pen?: PenId;
  text?: string;
}

export type PdfMarkDraft = Omit<PdfMark, "id"> & { id?: string };

export interface PdfMarkChange {
  readonly id: string;
  readonly patch: Partial<Omit<PdfMark, "id" | "k">>;
}

export interface StoreCommit {
  readonly text: string;
  readonly operation: TextOperation;
}

export interface AnnotationStoreOptions {
  readonly source: string;
  readonly fubannId: string;
  readonly pdfId: string;
  readonly pageSize?: (page: number) => readonly [number, number];
  readonly pdfFacts?: PdfFacts;
  readonly writable?: boolean;
  readonly onCommit?: (commit: StoreCommit) => void;
}

export interface AnnotationStore {
  items(page: number): readonly PdfMark[];
  add(page: number, draft: PdfMarkDraft): PdfMark | null;
  del(page: number, ids: ReadonlySet<string>): boolean;
  set(page: number, changes: readonly PdfMarkChange[]): boolean;
  swap(page: number, ids: ReadonlySet<string>, drafts: readonly PdfMarkDraft[]): PdfMark[];
  retract(page: number, id: string): boolean;
  undo(): boolean;
  redo(): boolean;
  canUndo(): boolean;
  canRedo(): boolean;
  count(): number;
  notices(): readonly BackdropNotice[];
  backdrop(page: number, size?: readonly [number, number]): string | null;
  text(): string;
  sync(source: string): void;
  writable(): boolean;
  /// Il file è bloccato dalla shell (prestato, in attesa di eliminazione, sola
  /// lettura): finché lo è, nessun gesto cambia i segni, annulla compreso.
  setLocked(locked: boolean): void;
  isLocked(): boolean;
  subscribe(listener: () => void): () => void;
}

// ---------------------------------------------------------------------------
// Geometria pura (portata da `PLAN-ui/src/pdf-doc.js` righe 130–158)
// ---------------------------------------------------------------------------

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function inkReach(it: PdfMark): number {
  return ((it.s ?? (it.k === "hi" ? 12 : 2)) * (it.k === "hi" ? 1 : 0.6)) / 2 + 1;
}

function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const l = dx * dx + dy * dy;
  const t = l ? clamp(((px - ax) * dx + (py - ay) * dy) / l, 0, 1) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

export function box(it: PdfMark): [number, number, number, number] {
  if (it.pts && it.pts.length >= 2) {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (let k = 0; k < it.pts.length; k += 2) {
      const px = it.pts[k]!;
      const py = it.pts[k + 1]!;
      if (px < x0) x0 = px;
      if (px > x1) x1 = px;
      if (py < y0) y0 = py;
      if (py > y1) y1 = py;
    }
    const r = inkReach(it);
    return [x0 - r, y0 - r, x1 + r, y1 + r];
  }
  if (it.k === "line" || it.k === "arrow") {
    const r = (it.s ?? 1) / 2 + (it.k === "arrow" ? 3 : 0);
    const x1 = it.x ?? 0;
    const y1 = it.y ?? 0;
    const x2 = it.x2 ?? x1;
    const y2 = it.y2 ?? y1;
    return [Math.min(x1, x2) - r, Math.min(y1, y2) - r, Math.max(x1, x2) + r, Math.max(y1, y2) + r];
  }
  if (it.k === "note") {
    const x = it.x ?? 0;
    const y = it.y ?? 0;
    return [x, y, x + PDF_NOTE, y + PDF_NOTE];
  }
  const x = it.x ?? 0;
  const y = it.y ?? 0;
  return [x, y, x + (it.w ?? 0), y + (it.h ?? 0)];
}

export function hit(it: PdfMark, x: number, y: number, tol: number): boolean {
  const b = box(it);
  if (x < b[0] - tol || y < b[1] - tol || x > b[2] + tol || y > b[3] + tol) return false;
  if (it.pts && it.pts.length >= 2) {
    const lim = tol + inkReach(it);
    if (it.pts.length === 2) return Math.hypot(x - it.pts[0]!, y - it.pts[1]!) <= lim;
    for (let k = 0; k + 3 < it.pts.length; k += 2) {
      if (segDist(x, y, it.pts[k]!, it.pts[k + 1]!, it.pts[k + 2]!, it.pts[k + 3]!) <= lim) return true;
    }
    return false;
  }
  if (it.k === "line" || it.k === "arrow") {
    return segDist(x, y, it.x ?? 0, it.y ?? 0, it.x2 ?? 0, it.y2 ?? 0) <= tol + (it.s ?? 1) / 2 + 1;
  }
  if (it.k === "rect") {
    const lim = tol + (it.s ?? 1) / 2 + 1;
    const ix = it.x ?? 0;
    const iy = it.y ?? 0;
    const iw = it.w ?? 0;
    const ih = it.h ?? 0;
    return (
      Math.min(Math.abs(x - ix), Math.abs(x - ix - iw)) <= lim ||
      Math.min(Math.abs(y - iy), Math.abs(y - iy - ih)) <= lim
    );
  }
  if (it.k === "ellipse") {
    const rx = (it.w ?? 0) / 2;
    const ry = (it.h ?? 0) / 2;
    if (rx < 1 || ry < 1) return true;
    const q = Math.hypot((x - (it.x ?? 0) - rx) / rx, (y - (it.y ?? 0) - ry) / ry);
    return Math.abs(q - 1) * Math.min(rx, ry) <= tol + (it.s ?? 1) / 2 + 1;
  }
  return true;
}

export function moved(it: PdfMark, dx: number, dy: number): Partial<PdfMark> {
  if (it.pts) return { pts: it.pts.map((v, k) => v + (k % 2 ? dy : dx)) };
  if (it.k === "line" || it.k === "arrow") {
    return { x: (it.x ?? 0) + dx, y: (it.y ?? 0) + dy, x2: (it.x2 ?? 0) + dx, y2: (it.y2 ?? 0) + dy };
  }
  return { x: (it.x ?? 0) + dx, y: (it.y ?? 0) + dy };
}

export function place(it: PdfMark): Partial<PdfMark> {
  if (it.pts) return { pts: [...it.pts] };
  if (it.k === "line" || it.k === "arrow") return { x: it.x, y: it.y, x2: it.x2, y2: it.y2 };
  return { x: it.x, y: it.y };
}

// ---------------------------------------------------------------------------
// Conversione segno <-> elemento `.fubann` (stessi costruttori della lavagna)
// ---------------------------------------------------------------------------

const SIMPLE_COLOR_RE = /^(?:#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,24})$/;

function isSimpleColor(value: string | undefined): value is string {
  return typeof value === "string" && SIMPLE_COLOR_RE.test(value.trim());
}

function numAttr(attrs: Record<string, string>, name: string): number | null {
  const raw = attrs[name];
  if (raw === undefined) return null;
  const v = Number(raw);
  return Number.isFinite(v) ? v : null;
}

function markToElem(mark: PdfMark): Elem | null {
  if (mark.k === "pen" || mark.k === "hi") {
    const pts = mark.pts ?? [];
    if (pts.length < 2) return null;
    const samples: InkSample[] = [];
    for (let i = 0; i + 1 < pts.length; i += 2) {
      samples.push({ x: pts[i]!, y: pts[i + 1]!, t: i * 4 });
    }
    const q = quantizeInk(samples);
    const isHi = mark.k === "hi";
    const penId: PenId = isHi ? "highlighter" : mark.pen ?? "ballpoint";
    const width = mark.s ?? (isHi ? 12 : 2);
    const brush = penBrush(penId, isHi ? width * 4 : width, false);
    return strokeElem(mark.id, mark.c, brush, q, null, isHi ? "highlighter" : "pen");
  }
  if (mark.k === "rect" || mark.k === "ellipse" || mark.k === "cover") {
    const x = mark.x ?? 0;
    const y = mark.y ?? 0;
    const w = mark.w ?? 0;
    const h = mark.h ?? 0;
    const color = mark.k === "cover" && mark.c === "carta" ? "#ffffff" : mark.c;
    return shapeElem(
      mark.k,
      mark.id,
      [x, y],
      [x + w, y + h],
      { color, width: mark.s ?? 2 },
      0,
    );
  }
  if (mark.k === "line" || mark.k === "arrow") {
    return shapeElem(
      mark.k,
      mark.id,
      [mark.x ?? 0, mark.y ?? 0],
      [mark.x2 ?? mark.x ?? 0, mark.y2 ?? mark.y ?? 0],
      { color: mark.c, width: mark.s ?? 2 },
      0,
    );
  }
  if (mark.k === "note") {
    const base = noteElem(mark.id, [mark.x ?? 0, mark.y ?? 0], "#000000", {
      body: mark.text ?? "",
      label: "",
    });
    return {
      tag: "text",
      attrs: {
        ...base.attrs,
        "fub:note-color": noteColorToAttr(mark.c),
      },
    };
  }
  return null;
}

function elemToMark(part: ElementPart): PdfMark | null {
  const elem = elemOf(part);
  if (!elem) return null;
  const attrs = elem.attrs ?? {};
  const id = attrs.id;
  if (!id) return null;
  if (attrs.transform) return null; // elementi trasformati restano nello sfondo

  const fub = fubAttributes(part);

  if (elem.tag === "path" && fub.has("ink")) {
    const fill = attrs.fill;
    if (!isSimpleColor(fill)) return null;
    const tool = fub.get("tool");
    const isHi = tool === "highlighter";
    const points = strokePoints(part);
    if (!points || points.length === 0) return null;
    const pts: number[] = [];
    for (const [px, py] of points) pts.push(px, py);
    const parsedBrush = fub.has("brush") ? parseInkBrush(fub.get("brush")!) : null;
    const rawSize = parsedBrush?.size ?? (isHi ? 48 : 2);
    const s = isHi ? rawSize / 4 : rawSize;
    const penRaw = parsedBrush ? penOf(parsedBrush) : undefined;
    const pen = isPenId(penRaw) ? penRaw : undefined;
    return { id, k: isHi ? "hi" : "pen", c: fill, s, pts, ...(pen ? { pen } : {}) };
  }

  if (elem.tag === "path" && fub.get("shape") === "arrow") {
    const stroke = attrs.stroke;
    if (!isSimpleColor(stroke)) return null;
    const geom = (fub.get("geom") ?? "").trim().split(/\s+/).map(Number);
    if (geom.length < 4 || geom.some((v) => !Number.isFinite(v))) return null;
    const s = numAttr(attrs, "stroke-width") ?? 2;
    return { id, k: "arrow", c: stroke, s, x: geom[0]!, y: geom[1]!, x2: geom[2]!, y2: geom[3]! };
  }

  if (elem.tag === "rect") {
    const x = numAttr(attrs, "x");
    const y = numAttr(attrs, "y");
    const w = numAttr(attrs, "width");
    const h = numAttr(attrs, "height");
    if (x === null || y === null || w === null || h === null) return null;
    const fill = attrs.fill;
    const stroke = attrs.stroke;
    if (fill && fill !== "none" && (!stroke || stroke === "none")) {
      if (!isSimpleColor(fill)) return null;
      const c = fill.toLowerCase() === "#ffffff" || fill.toLowerCase() === "#fff" ? "carta" : fill;
      return { id, k: "cover", c, x, y, w, h };
    }
    if (!isSimpleColor(stroke)) return null;
    return { id, k: "rect", c: stroke, s: numAttr(attrs, "stroke-width") ?? 2, x, y, w, h };
  }

  if (elem.tag === "ellipse") {
    const cx = numAttr(attrs, "cx");
    const cy = numAttr(attrs, "cy");
    const rx = numAttr(attrs, "rx");
    const ry = numAttr(attrs, "ry");
    const stroke = attrs.stroke;
    if (cx === null || cy === null || rx === null || ry === null || !isSimpleColor(stroke)) return null;
    return {
      id,
      k: "ellipse",
      c: stroke,
      s: numAttr(attrs, "stroke-width") ?? 2,
      x: cx - rx,
      y: cy - ry,
      w: rx * 2,
      h: ry * 2,
    };
  }

  if (elem.tag === "line") {
    const x1 = numAttr(attrs, "x1");
    const y1 = numAttr(attrs, "y1");
    const x2 = numAttr(attrs, "x2");
    const y2 = numAttr(attrs, "y2");
    const stroke = attrs.stroke;
    if (x1 === null || y1 === null || x2 === null || y2 === null || !isSimpleColor(stroke)) return null;
    return { id, k: "line", c: stroke, s: numAttr(attrs, "stroke-width") ?? 2, x: x1, y: y1, x2, y2 };
  }

  if (elem.tag === "text" && fub.has("note")) {
    const x = numAttr(attrs, "x") ?? 0;
    const y = numAttr(attrs, "y") ?? 0;
    const body = fub.get("note") ?? "";
    const color = noteColorFromAttr(fub.get("note-color"));
    return { id, k: "note", c: color, x, y, text: body };
  }

  return null;
}

// ---------------------------------------------------------------------------
// Store principale
// ---------------------------------------------------------------------------

interface UndoEntry {
  readonly undo: Undo;
  readonly addedId?: string;
}

export function createAnnotationStore(options: AnnotationStoreOptions): AnnotationStore {
  const pageSizeOf = options.pageSize ?? (() => A4);
  const canWriteFlag = options.writable ?? true;
  let locked = false;
  const subs = new Set<() => void>();

  let engine: SceneEngine | null = null;
  let byPage = new Map<number, PdfMark[]>();
  let totalCount = 0;
  let liveIds = new Set<string>();
  let allIds = new Set<string>();
  let backdropSheet: PageBackdrop | null = null;
  let currentNotices: BackdropNotice[] = [];
  let rawSource = options.source;
  const undoStack: UndoEntry[] = [];
  const redoStack: Undo[] = [];

  function emit(): void {
    for (const fn of [...subs]) fn();
  }

  function collectIds(node: ElementPart, out: Set<string>): void {
    if (node.facts.id) out.add(node.facts.id);
    if (node.kind === "leaf") {
      for (const id of node.ids) out.add(id);
    } else {
      for (const child of node.parts) {
        if (typeof child !== "string" && (child.kind === "leaf" || child.kind === "container")) {
          collectIds(child, out);
        }
      }
    }
  }

  function rebuildFromSource(source: string): void {
    rawSource = source;
    byPage = new Map();
    liveIds = new Set();
    allIds = new Set();
    totalCount = 0;
    engine = null;

    try {
      const opened = SceneEngine.open(source);
      engine = opened;
      if (opened.model) {
        collectIds(opened.model.root, allIds);
        const groups = pageGroups(opened.model);
        for (const group of groups) {
          const list = byPage.get(group.number) ?? [];
          for (const child of group.node.parts) {
            if (typeof child === "string" || (child.kind !== "leaf" && child.kind !== "container")) continue;
            const mark = elemToMark(child);
            if (mark) {
              list.push(mark);
              liveIds.add(mark.id);
              totalCount++;
            }
          }
          if (list.length > 0) byPage.set(group.number, list);
        }
      }
    } catch {
      engine = null;
    }

    const bd = readBackdrop(source, options.fubannId, options.pdfId, liveIds, options.pdfFacts);
    if (bd.kind === "ok") {
      backdropSheet = bd.backdrop;
      currentNotices = bd.notice ? [bd.notice] : [];
    } else {
      backdropSheet = null;
      currentNotices = bd.notice ? [bd.notice] : [];
    }
  }

  function isWritableNow(): boolean {
    return canWriteFlag && !locked && engine !== null && engine.readOnly.length === 0;
  }

  function applyOps(ops: Op[], addedId?: string): boolean {
    if (!isWritableNow() || !engine || ops.length === 0) return false;
    const op: Op = ops.length === 1 ? ops[0]! : { op: "batch", ops };
    const outcome = engine.apply(op);
    if (outcome.outcome !== "applied") return false;
    undoStack.push({ undo: outcome.undo, addedId });
    redoStack.length = 0;
    const nextText = engine.text;
    rebuildFromSource(nextText);
    options.onCommit?.({ text: nextText, operation: outcome.operation });
    emit();
    return true;
  }

  function pageAddOps(page: number, elems: Elem[]): Op[] | null {
    if (!engine || !engine.model) return null;
    const model = engine.model;
    const taken = (id: string) => allIds.has(id);
    const builder = new PaintBuilder();
    const index = new SceneIndexer(builder, null, (m) => groupsOf(m, page)).index(model);
    const dest = pageDestination(model, index, page, pageSizeOf(page), taken);
    if (!dest) return null;
    const ops: Op[] = [...dest.prelude];
    if (options.pdfFacts) {
      const rootOp = verdict(rootFacts(model), options.pdfFacts).op;
      if (rootOp) ops.push(rootOp);
    }
    for (const elem of elems) {
      ops.push({ op: "add", parent: dest.parent, pos: { last: true }, elem });
    }
    return ops;
  }

  rebuildFromSource(options.source);

  return {
    items(page: number): readonly PdfMark[] {
      return byPage.get(page) ?? [];
    },

    add(page: number, draft: PdfMarkDraft): PdfMark | null {
      if (!isWritableNow() || !engine) return null;
      const id = draft.id ?? createId("object", (candidate) => allIds.has(candidate));
      const mark: PdfMark = { ...draft, id };
      const elem = markToElem(mark);
      if (!elem) return null;
      const ops = pageAddOps(page, [elem]);
      if (!ops) return null;
      return applyOps(ops, id) ? mark : null;
    },

    del(page: number, ids: ReadonlySet<string>): boolean {
      if (!isWritableNow() || !engine || ids.size === 0) return false;
      const list = byPage.get(page) ?? [];
      const toRemove = list.filter((it) => ids.has(it.id));
      if (toRemove.length === 0) return false;
      const ops: Op[] = toRemove.reverse().map((it) => ({ op: "remove", target: it.id }));
      return applyOps(ops);
    },

    set(page: number, changes: readonly PdfMarkChange[]): boolean {
      if (!isWritableNow() || !engine || !engine.model || changes.length === 0) return false;
      const list = byPage.get(page) ?? [];
      const ops: Op[] = [];
      for (const ch of changes) {
        const prev = list.find((it) => it.id === ch.id);
        if (!prev) continue;
        const next: PdfMark = { ...prev, ...ch.patch, id: prev.id, k: prev.k };
        const elem = markToElem(next);
        if (!elem) continue;
        const groups = groupsOf(engine.model, page);
        const parent = groups.find((g) =>
          g.parts.some(
            (c) => typeof c !== "string" && (c.kind === "leaf" || c.kind === "container") && c.facts.id === prev.id,
          ),
        );
        const parentId = parent?.facts.id;
        if (!parentId) continue;
        ops.push({ op: "remove", target: prev.id });
        ops.push({ op: "add", parent: parentId, pos: { last: true }, elem });
      }
      return applyOps(ops);
    },

    swap(page: number, ids: ReadonlySet<string>, drafts: readonly PdfMarkDraft[]): PdfMark[] {
      if (!isWritableNow() || !engine) return [];
      const list = byPage.get(page) ?? [];
      const toRemove = list.filter((it) => ids.has(it.id));
      const ops: Op[] = toRemove.reverse().map((it) => ({ op: "remove", target: it.id }));
      const added: PdfMark[] = [];
      const elems: Elem[] = [];
      const used = new Set<string>();
      for (const draft of drafts) {
        const id = draft.id ?? createId("object", (c) => allIds.has(c) || used.has(c));
        used.add(id);
        const mark: PdfMark = { ...draft, id };
        const elem = markToElem(mark);
        if (elem) {
          added.push(mark);
          elems.push(elem);
        }
      }
      const addOps = elems.length > 0 ? pageAddOps(page, elems) : [];
      if (!addOps) return [];
      ops.push(...addOps);
      return applyOps(ops) ? added : [];
    },

    retract(_page: number, id: string): boolean {
      if (!isWritableNow() || !engine) return false;
      for (let i = undoStack.length - 1; i >= 0; i--) {
        if (undoStack[i]!.addedId === id) {
          const [entry] = undoStack.splice(i, 1);
          const outcome = engine.undo(entry!.undo);
          if (outcome.outcome !== "applied") return false;
          const nextText = engine.text;
          rebuildFromSource(nextText);
          options.onCommit?.({ text: nextText, operation: outcome.operation });
          emit();
          return true;
        }
      }
      return false;
    },

    undo(): boolean {
      if (!isWritableNow() || !engine) return false;
      const entry = undoStack.pop();
      if (!entry) return false;
      const outcome = engine.undo(entry.undo);
      if (outcome.outcome !== "applied") return false;
      redoStack.push(outcome.undo);
      const nextText = engine.text;
      rebuildFromSource(nextText);
      options.onCommit?.({ text: nextText, operation: outcome.operation });
      emit();
      return true;
    },

    redo(): boolean {
      if (!isWritableNow() || !engine) return false;
      const entry = redoStack.pop();
      if (!entry) return false;
      const outcome = engine.undo(entry);
      if (outcome.outcome !== "applied") return false;
      undoStack.push({ undo: outcome.undo });
      const nextText = engine.text;
      rebuildFromSource(nextText);
      options.onCommit?.({ text: nextText, operation: outcome.operation });
      emit();
      return true;
    },

    canUndo(): boolean {
      return undoStack.length > 0;
    },

    canRedo(): boolean {
      return redoStack.length > 0;
    },

    count(): number {
      return totalCount;
    },

    notices(): readonly BackdropNotice[] {
      return currentNotices;
    },

    backdrop(page: number, size?: readonly [number, number]): string | null {
      return backdropSheet?.svg(page, size) ?? null;
    },

    text(): string {
      return engine ? engine.text : rawSource;
    },

    sync(source: string): void {
      // Un cambio arrivato da un altro foglio ricostruisce i segni ma NON tocca l'annulla locale.
      rebuildFromSource(source);
      emit();
    },

    writable(): boolean {
      return isWritableNow();
    },

    setLocked(next: boolean): void {
      if (locked === next) return;
      locked = next;
      emit();
    },

    isLocked(): boolean {
      return locked;
    },

    subscribe(listener: () => void): () => void {
      subs.add(listener);
      return () => {
        subs.delete(listener);
      };
    },
  };
}
