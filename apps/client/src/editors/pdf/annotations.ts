// Store vivo delle annotazioni PDF sul formato `.fubann` (T17).
// È il solo punto della vista che conosce il file: la vista e l'astuccio vedono
// solo segni (`PdfMark`), mentre su disco si scrive con `SceneEngine` e gli
// stessi costruttori della lavagna (`strokeElem`, `shapeElem`, `noteElem`).
import type { TextOperation } from "../core/text-operation";
import { penBrush, type PenId, isPenId } from "../../ink/pens";
import { PRESSURE_STEPS, quantizeInk, type InkSample, type InkTilt, type InkScale } from "../../ink/sample";
import { parseInkBrush, penOf, type InkBrush } from "../../ink/brush";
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
import { decodeInk, inkLength, inkSample } from "../spatial/ink/codec";
import { noteElem, noteLabel } from "../spatial/tools/note";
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
  /// Di un tratto: i campioni com'è nato (tempi, pressione, inclinazione), uno
  /// per punto di `pts`, che resta la sola a dire dove sta. Senza, il tratto
  /// non ha una velocità sua.
  samples?: readonly InkSample[];
  /// Di un tratto letto dal file: il pennello con cui è scritto e il contorno
  /// che la lavagna ne mostra.
  brush?: InkBrush;
  outline?: string;
  /// Di una forma letta dal file: ciò che la lavagna le ha dato e qui non si
  /// sceglie (riempimento, opacità, tratteggio, angoli), con i nomi di SVG.
  look?: Readonly<Record<string, string>>;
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

/// Chi tiene il file non ha preso un cambio: la pagina torna a `text`, o a
/// com'era se non c'è, e nelle pile dell'annulla non cambia niente.
export interface StoreRefusal {
  readonly text?: string;
}

export interface AnnotationStoreOptions {
  readonly source: string;
  readonly fubannId: string;
  readonly pdfId: string;
  readonly pageSize?: (page: number) => readonly [number, number];
  /// La versione del PDF che si vede adesso; `null` finché non si sa. Il primo
  /// gesto la scrive nel file, nello stesso passo d'annulla.
  readonly pdfFacts?: () => PdfFacts | null;
  readonly writable?: boolean;
  readonly onCommit?: (commit: StoreCommit) => StoreRefusal | null;
}

/// Il PDF non è quello annotato: le pagine di allora, se il file le dice, e
/// quelle di adesso.
export interface PdfChange {
  readonly before: number | null;
  readonly after: number;
}

export interface AnnotationStore {
  items(page: number): readonly PdfMark[];
  add(page: number, draft: PdfMarkDraft): PdfMark | null;
  del(page: number, ids: ReadonlySet<string>): boolean;
  erase(doomed: ReadonlyMap<number, ReadonlySet<string>>): boolean;
  set(page: number, changes: readonly PdfMarkChange[]): boolean;
  swap(page: number, ids: ReadonlySet<string>, drafts: readonly PdfMarkDraft[]): PdfMark[];
  retract(page: number, id: string): boolean;
  /// Finisce un segno appena posato (il testo e il colore di un foglietto
  /// nuovo): nello stesso passo d'annulla della posa, se è l'ultimo.
  complete(page: number, id: string, patch: PdfMarkChange["patch"]): boolean;
  undo(): boolean;
  redo(): boolean;
  /// La pagina dell'ultimo passo annullato o rifatto.
  changedPage(): number | null;
  canUndo(): boolean;
  canRedo(): boolean;
  count(): number;
  notices(): readonly BackdropNotice[];
  /// Se il PDF è cambiato da quando è stato annotato; `null` se è lui, o se non si sa.
  pdfChange(): PdfChange | null;
  backdrop(page: number, size?: readonly [number, number]): string | null;
  text(): string;
  sync(source: string): void;
  /// Un altro file al posto di questo: riparte dal suo testo, senza passi d'annulla.
  restart(source: string): void;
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
  if (it.look?.fill && it.k === "rect") return true;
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
    if (it.look?.fill && q <= 1) return true;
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

/// I campioni di un tratto: quelli con cui è nato, messi dove dice `pts`. A un
/// tratto senza tempi se ne danno di regolari, senza pressione.
export function strokeSamples(mark: PdfMarkDraft): InkSample[] {
  const pts = mark.pts ?? [];
  const n = Math.floor(pts.length / 2);
  const born = mark.samples?.length === n ? mark.samples : null;
  const out: InkSample[] = [];
  for (let i = 0; i < n; i++) {
    const at = { x: pts[2 * i]!, y: pts[2 * i + 1]! };
    out.push(born ? { ...born[i]!, ...at } : { ...at, t: i * INVENTED_STEP });
  }
  return out;
}

/// Il passo dei tempi inventati, in millisecondi.
export const INVENTED_STEP = 8;

/// La misura di un tratto senza la sua.
const strokeSize = (mark: PdfMarkDraft): number => mark.s ?? (mark.k === "hi" ? 12 : 2);

/// Una penna dal segno largo uguale dappertutto, che sul PDF è una linea.
export const isLinePen = (pen: PenId): boolean => pen === "ballpoint" || pen === "marker" || pen === "highlighter";

/// Il tratto è una forma chiusa (`markOfShape`), non scritta a mano: una mano
/// non torna mai proprio sul primo punto.
export function isClosedShape(mark: PdfMarkDraft): boolean {
  const pts = mark.pts ?? [];
  return pts.length >= 8 && pts[0] === pts[pts.length - 2] && pts[1] === pts[pts.length - 1];
}

/// Il pennello di un tratto: quello con cui è scritto, o quello della sua penna.
export function strokeBrush(mark: PdfMarkDraft): InkBrush {
  const size = strokeSize(mark);
  if (mark.brush) return mark.brush.size === size ? mark.brush : { ...mark.brush, size };
  const pen: PenId = mark.k === "hi" ? "highlighter" : mark.pen ?? "ballpoint";
  return penBrush(pen, size, mark.samples?.[0]?.p !== undefined);
}

function markToElem(mark: PdfMark, at: string | null = null): Elem | null {
  if (mark.k === "pen" || mark.k === "hi") {
    const samples = strokeSamples(mark);
    if (samples.length === 0) return null;
    return strokeElem(mark.id, mark.c, strokeBrush(mark), quantizeInk(samples), at, mark.k === "hi" ? "highlighter" : "pen");
  }
  const shape = shapeOf(mark);
  if (shape) return mark.look ? { ...shape, attrs: { ...shape.attrs, ...mark.look } } : shape;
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

/// L'elemento di una forma, senza `look`; `null` se `mark` non è una forma.
function shapeOf(mark: PdfMark): Elem | null {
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
  return null;
}

/// Ciò che di una forma si porta in `look`, e quando il valore si sa disegnare.
const NUMBER = /^\+?(?:\d+\.?\d*|\.\d+)$/;
const LOOK: Readonly<Record<string, RegExp>> = {
  "fill-opacity": NUMBER,
  "stroke-opacity": NUMBER,
  opacity: NUMBER,
  "stroke-dasharray": /^(?:none|[\d.]+(?:[\s,]+[\d.]+)*)$/,
  "stroke-linecap": /^(?:butt|round|square)$/,
  "stroke-linejoin": /^(?:miter|round|bevel)$/,
  rx: NUMBER,
  ry: NUMBER,
};

/// L'aspetto di una forma oltre a ciò che dice il suo segno (`own`): `null` se
/// ha qualcosa che la vista non sa disegnare uguale, e la forma resta nello
/// sfondo, che la mostra com'è.
function lookOf(attrs: Record<string, string>, own: readonly string[]): { look?: Record<string, string> } | null {
  const look: Record<string, string> = {};
  for (const [name, value] of Object.entries(attrs)) {
    if (own.includes(name) || name === "id" || name.startsWith("fub:")) continue;
    if (!LOOK[name]?.test(value.trim())) return null;
    look[name] = value;
  }
  return Object.keys(look).length > 0 ? { look } : {};
}

/// Il riempimento di una forma col contorno: `null` se non si sa disegnare.
/// Senza `fill` SVG riempie di nero, o come dice il gruppo: resta allo sfondo.
function filled(fill: string | undefined, rest: { look?: Record<string, string> } | null): { look?: Record<string, string> } | null {
  if (rest === null || !isSimpleColor(fill)) return null;
  return fill === "none" ? rest : { look: { ...rest.look, fill } };
}

/// I campioni di un `fub:ink`, nei punti della pagina; `null` se non si legge.
function inkSamples(text: string): InkSample[] | null {
  try {
    const ink = decodeInk(text);
    const scale: InkScale = ink.scale;
    const [x, y, p, t, a, z] = ["x", "y", "p", "t", "a", "z"].map((c) => ink.channels.indexOf(c)) as [number, number, number, number, number, number];
    const out: InkSample[] = [];
    for (let i = 0; i < inkLength(ink); i++) {
      const v = inkSample(ink, i);
      const tilt: InkTilt = a < 0 || z < 0 ? {} : { a: v[a]!, z: v[z]! };
      out.push({
        x: v[x]! / scale,
        y: v[y]! / scale,
        ...(p < 0 ? {} : { p: v[p]! / PRESSURE_STEPS }),
        t: t < 0 ? i * INVENTED_STEP : v[t]!,
        ...tilt,
      });
    }
    return out.length > 0 ? out : null;
  } catch {
    return null;
  }
}

/// Un evidenziatore scritto da questa vista quando il suo pennello era largo
/// quattro volte il segno: nessuna ora e i tempi inventati, che né la lavagna
/// né la vista di adesso scrivono. Si rilegge della misura che aveva sul PDF.
function isWideHighlighter(fub: ReadonlyMap<string, string>, samples: readonly InkSample[]): boolean {
  return !fub.has("at") && samples.every((one, i) => one.p === undefined && one.t === i * INVENTED_STEP);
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
    const samples = inkSamples(fub.get("ink")!);
    if (samples === null) return null;
    const pts = samples.flatMap(({ x, y }) => [x, y]);
    let brush: InkBrush | null = null;
    try {
      brush = fub.has("brush") ? parseInkBrush(fub.get("brush")!) : null;
    } catch {
      return null; // un pennello che non si legge resta nello sfondo
    }
    const penRaw = brush ? penOf(brush) : undefined;
    const pen = isPenId(penRaw) ? penRaw : undefined;
    const base = { id, k: isHi ? "hi" : "pen", c: fill, pts, samples, ...(pen ? { pen } : {}) } as const;
    if (isHi && isWideHighlighter(fub, samples)) return { ...base, s: (brush?.size ?? 48) / 4 };
    return { ...base, s: brush?.size ?? (isHi ? 12 : 2), ...(brush ? { brush } : {}), ...(attrs.d ? { outline: attrs.d } : {}) };
  }

  if (elem.tag === "path" && fub.get("shape") === "arrow") {
    const stroke = attrs.stroke;
    if (!isSimpleColor(stroke)) return null;
    const geom = (fub.get("geom") ?? "").trim().split(/\s+/).map(Number);
    if (geom.length < 4 || geom.some((v) => !Number.isFinite(v))) return null;
    const s = numAttr(attrs, "stroke-width") ?? 2;
    const look = lookOf(attrs, ["d", "fill", "stroke", "stroke-width"]);
    if (look === null) return null;
    return { id, k: "arrow", c: stroke, s, ...look, x: geom[0]!, y: geom[1]!, x2: geom[2]!, y2: geom[3]! };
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
      const look = lookOf(attrs, ["x", "y", "width", "height", "fill", "stroke", "stroke-width"]);
      if (look === null) return null;
      const c = fill.toLowerCase() === "#ffffff" || fill.toLowerCase() === "#fff" ? "carta" : fill;
      return { id, k: "cover", c, ...look, x, y, w, h };
    }
    if (!isSimpleColor(stroke)) return null;
    const look = filled(fill, lookOf(attrs, ["x", "y", "width", "height", "fill", "stroke", "stroke-width"]));
    if (look === null) return null;
    return { id, k: "rect", c: stroke, ...look, s: numAttr(attrs, "stroke-width") ?? 2, x, y, w, h };
  }

  if (elem.tag === "ellipse") {
    const cx = numAttr(attrs, "cx");
    const cy = numAttr(attrs, "cy");
    const rx = numAttr(attrs, "rx");
    const ry = numAttr(attrs, "ry");
    const stroke = attrs.stroke;
    if (cx === null || cy === null || rx === null || ry === null || !isSimpleColor(stroke)) return null;
    const look = filled(attrs.fill, lookOf(attrs, ["cx", "cy", "rx", "ry", "fill", "stroke", "stroke-width"]));
    if (look === null) return null;
    return {
      id,
      k: "ellipse",
      c: stroke,
      ...look,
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
    const look = lookOf(attrs, ["x1", "y1", "x2", "y2", "fill", "stroke", "stroke-width"]);
    if (look === null) return null;
    return { id, k: "line", c: stroke, ...look, s: numAttr(attrs, "stroke-width") ?? 2, x: x1, y: y1, x2, y2 };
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
  readonly page: number;
  readonly addedId?: string;
}

/// Gli attributi che portano `prev` a `next`: `null` toglie. Quelli che questa
/// vista non scrive non compaiono, e restano nel file come sono.
function changedAttrs(prev: Elem, next: Elem): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const [name, value] of Object.entries(next.attrs)) if (prev.attrs[name] !== value) out[name] = value;
  for (const name of Object.keys(prev.attrs)) if (!(name in next.attrs)) out[name] = null;
  return out;
}

/// Un foglietto con la sua etichetta (scritto dalla lavagna) dopo il cambio: le
/// righe seguono lo spostamento, e l'etichetta che ripeteva l'inizio del testo
/// ripete quello nuovo.
function labelledNote(elem: Elem, attrs: Record<string, string | null>, prev: PdfMark, next: PdfMark): Elem {
  const dx = (next.x ?? 0) - (prev.x ?? 0);
  const label = noteLabel(prev.text ?? "", "");
  const children = (elem.children ?? []).map((child, i): Elem => {
    const x = Number(child.attrs.x);
    const placed = child.attrs.x !== undefined && Number.isFinite(x) ? { ...child, attrs: { ...child.attrs, x: String(+(x + dx).toFixed(2)) } } : child;
    return i === 0 && child.tag === "tspan" && child.text === label ? { ...placed, text: noteLabel(next.text ?? "", "") } : placed;
  });
  const merged: Record<string, string> = { ...elem.attrs };
  for (const [name, value] of Object.entries(attrs)) {
    if (value === null) delete merged[name];
    else merged[name] = value;
  }
  return { ...elem, attrs: merged, children };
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
  /// Gli elementi dei segni vivi, com'erano scritti nel file.
  let parts = new Map<string, ElementPart>();
  /// Gli altri elementi delle pagine, che stanno nello sfondo.
  let others: unknown[] = [];
  let backdropSheet: PageBackdrop | null = null;
  let currentNotices: BackdropNotice[] = [];
  let rawSource = options.source;
  const undoStack: UndoEntry[] = [];
  const redoStack: UndoEntry[] = [];
  let lastChanged: number | null = null;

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

  /// I segni come li dice `source`. `current` è il motore che ha già quel
  /// testo, dopo un suo cambio: il file non si rilegge da capo a ogni gesto.
  function rebuildFromSource(source: string, current?: SceneEngine): void {
    rawSource = source;
    byPage = new Map();
    liveIds = new Set();
    allIds = new Set();
    parts = new Map();
    totalCount = 0;
    engine = null;
    const before = others;
    others = [];

    try {
      const opened = current ?? SceneEngine.open(source);
      engine = opened;
      if (opened.model) {
        collectIds(opened.model.root, allIds);
        const groups = pageGroups(opened.model);
        for (const group of groups) {
          const list = byPage.get(group.number) ?? [];
          for (const child of group.node.parts) {
            if (typeof child === "string") continue;
            const element = child.kind === "leaf" || child.kind === "container" ? child : null;
            const mark = element && elemToMark(element);
            if (!element || !mark) others.push(child);
            else {
              list.push(mark);
              liveIds.add(mark.id);
              parts.set(mark.id, element);
              totalCount++;
            }
          }
          if (list.length > 0) byPage.set(group.number, list);
        }
      }
    } catch {
      engine = null;
    }

    // Un gesto tocca solo i segni: finché il resto delle pagine è lo stesso, lo
    // sfondo è quello di prima, e il file non si legge un'altra volta.
    if (current && engine && backdropSheet && others.length === before.length && others.every((part, i) => part === before[i])) return;

    const bd = readBackdrop(source, options.fubannId, options.pdfId, liveIds);
    if (bd.kind === "ok") {
      backdropSheet = bd.backdrop;
      currentNotices = [];
    } else {
      backdropSheet = null;
      currentNotices = bd.notice ? [bd.notice] : [];
    }
  }

  function isWritableNow(): boolean {
    return canWriteFlag && !locked && engine !== null && engine.readOnly.length === 0;
  }

  /// Il motore ha cambiato il testo, che prima era `before`: i segni si
  /// rileggono e chi ascolta lo sa. `record` aggiorna le pile dell'annulla solo
  /// se chi tiene il file ha preso il cambio; falso se l'ha rifiutato.
  function committed(operation: TextOperation, before: string, record: () => void): boolean {
    const nextText = engine!.text;
    rebuildFromSource(nextText, engine!);
    const refusal = options.onCommit?.({ text: nextText, operation }) ?? null;
    if (refusal) rebuildFromSource(refusal.text ?? before);
    else record();
    emit();
    return refusal === null;
  }

  /// Le operazioni che cambiano `prev` in `next`, al suo posto nella pila.
  function changeOps(prev: PdfMark, next: PdfMark): Op[] {
    const part = parts.get(prev.id);
    const before = markToElem(prev);
    const after = markToElem(next);
    if (!part || !before || !after) return [];
    const attrs = changedAttrs(before, after);
    // Un evidenziatore dal pennello troppo largo si corregge al primo cambio.
    if (prev.k === "hi" && !prev.brush) {
      attrs["fub:brush"] = after.attrs["fub:brush"]!;
      attrs["fub:at"] = new Date().toISOString();
    }
    if (Object.keys(attrs).length === 0) return [];
    const elem = prev.k === "note" ? elemOf(part) : null;
    if (!elem?.children?.length) return [{ op: "set", id: prev.id, attrs }];
    const parent = part.parent;
    const siblings = (parent?.parts ?? []).filter((c): c is ElementPart => typeof c !== "string" && (c.kind === "leaf" || c.kind === "container"));
    const at = siblings.indexOf(part);
    const above = at > 0 ? siblings[at - 1]!.facts.id : null;
    const parentId = parent?.facts.id;
    if (!parentId) return [];
    return [
      { op: "remove", target: prev.id },
      { op: "add", parent: parentId, pos: at === 0 ? { first: true } : above ? { after: above } : { last: true }, elem: labelledNote(elem, attrs, prev, next) },
    ];
  }

  /// Annulla il passo `at` di `from` (l'ultimo) e ne mette il contrario in
  /// `into`. Falso se non si può, e il passo se ne va; falso anche se il file
  /// non lo prende, e il passo resta.
  function revert(from: UndoEntry[], into: UndoEntry[] | null, at = from.length - 1): boolean {
    const entry = from[at];
    if (!entry || !engine) return false;
    const before = engine.text;
    const outcome = engine.undo(entry.undo);
    if (outcome.outcome !== "applied") {
      from.splice(at, 1);
      // I pulsanti Annulla e Ripeti contano le pile.
      emit();
      return false;
    }
    return committed(outcome.operation, before, () => {
      lastChanged = entry.page;
      from.splice(at, 1);
      into?.push({ ...entry, undo: outcome.undo });
    });
  }

  function addMark(page: number, draft: PdfMarkDraft): PdfMark | null {
    if (!isWritableNow() || !engine) return null;
    const id = draft.id ?? createId("object", (candidate) => allIds.has(candidate));
    const mark: PdfMark = { ...draft, id };
    const elem = markToElem(mark, new Date().toISOString());
    if (!elem) return null;
    const ops = pageAddOps(page, [elem]);
    if (!ops) return null;
    return applyOps(page, ops, id) ? mark : null;
  }

  function setMarks(page: number, changes: readonly PdfMarkChange[]): boolean {
    if (!isWritableNow() || changes.length === 0) return false;
    const list = byPage.get(page) ?? [];
    const ops: Op[] = [];
    for (const ch of changes) {
      const prev = list.find((it) => it.id === ch.id);
      if (prev) ops.push(...changeOps(prev, { ...prev, ...ch.patch, id: prev.id, k: prev.k }));
    }
    return applyOps(page, ops);
  }

  function applyOps(page: number, ops: Op[], addedId?: string): boolean {
    if (!isWritableNow() || !engine || ops.length === 0) return false;
    const facts = options.pdfFacts?.() ?? null;
    const anchor = facts && engine.model ? verdict(rootFacts(engine.model), facts).op : null;
    if (anchor) ops = [...ops, anchor];
    const op: Op = ops.length === 1 ? ops[0]! : { op: "batch", ops };
    const before = engine.text;
    const outcome = engine.apply(op);
    if (outcome.outcome !== "applied") return false;
    return committed(outcome.operation, before, () => {
      undoStack.push({ undo: outcome.undo, page, addedId });
      redoStack.length = 0;
    });
  }

  /// Toglie i segni di più pagine in un passo d'annulla solo, che riporta alla prima toccata.
  function eraseMarks(doomed: ReadonlyMap<number, ReadonlySet<string>>): boolean {
    const ops: Op[] = [];
    let first: number | null = null;
    for (const [page, ids] of doomed) {
      const taken = (byPage.get(page) ?? []).filter((it) => ids.has(it.id));
      if (taken.length === 0) continue;
      first ??= page;
      ops.push(...taken.reverse().map((it): Op => ({ op: "remove", target: it.id })));
    }
    return first !== null && applyOps(first, ops);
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

    add: addMark,

    del: (page: number, ids: ReadonlySet<string>): boolean => eraseMarks(new Map([[page, ids]])),

    erase: eraseMarks,

    set: setMarks,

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
        const elem = markToElem(mark, new Date().toISOString());
        if (elem) {
          added.push(mark);
          elems.push(elem);
        }
      }
      const addOps = elems.length > 0 ? pageAddOps(page, elems) : [];
      if (!addOps) return [];
      ops.push(...addOps);
      return applyOps(page, ops) ? added : [];
    },

    retract(_page: number, id: string): boolean {
      if (!isWritableNow() || !engine) return false;
      const at = undoStack.map((entry) => entry.addedId).lastIndexOf(id);
      return at >= 0 && revert(undoStack, null, at);
    },

    complete(page: number, id: string, patch: PdfMarkChange["patch"]): boolean {
      const last = undoStack[undoStack.length - 1];
      const mark = (byPage.get(page) ?? []).find((it) => it.id === id);
      if (!mark) return false;
      if (!isWritableNow() || last?.addedId !== id) return setMarks(page, [{ id, patch }]);
      const taken: UndoEntry[] = [];
      if (!revert(undoStack, taken)) return false;
      if (addMark(page, { ...mark, ...patch, id })) return true;
      // Il file non prende il segno finito: torna com'era, col suo passo.
      revert(taken, undoStack);
      return false;
    },

    undo(): boolean {
      if (!isWritableNow()) return false;
      return revert(undoStack, redoStack);
    },

    redo(): boolean {
      if (!isWritableNow()) return false;
      return revert(redoStack, undoStack);
    },

    changedPage(): number | null {
      return lastChanged;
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

    pdfChange(): PdfChange | null {
      const facts = options.pdfFacts?.() ?? null;
      // Un file che non si legge, o di un altro PDF, non ha uno sfondo.
      if (!facts || !engine?.model || !backdropSheet) return null;
      const written = rootFacts(engine.model);
      if (verdict(written, facts).state !== "changed") return null;
      return { before: written.pages, after: facts.pages };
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

    restart(source: string): void {
      undoStack.length = 0;
      redoStack.length = 0;
      lastChanged = null;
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
