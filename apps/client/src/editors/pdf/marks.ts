// Strati di annotazioni in sola lettura sopra ogni pagina PDF (T5).
// Portato da `pdkLayer`, `pdkNode`, `pdkPage` di `PLAN-ui/src/pdf-tools.js` (righe 236-288),
// con sfondo `<img>` sicuro per gli elementi `.fubann` sconosciuti (`store.backdrop(page)`).
import { t } from "../../i18n/strings";
import { notify, type NoticeAction } from "../../ui/notify";
import { inkGrainFill } from "../../ink/dom/grain";
import { inkPath } from "../../ink/outline";
import type { PenId } from "../../ink/pens";
import { quantizeInk, type InkSample } from "../../ink/sample";
import { isClosedShape, isLinePen, PDF_NOTE_COLOR_ATTR, strokeBrush, strokeSamples, type AnnotationStore, type PdfMark, type PdfMarkDraft } from "./annotations";
import type { PdfPageRec, PdfViewState } from "./state";

const SVG_NS = "http://www.w3.org/2000/svg";
const PDK_LEAF = "M3 1.5h14A1.5 1.5 0 0 1 18.5 3v9.5l-6 6H3A1.5 1.5 0 0 1 1.5 17V3A1.5 1.5 0 0 1 3 1.5z";

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

function fmt(n: number): number {
  return +n.toFixed(2);
}

/// Il colore `color` come sta sulla carta di `state`: di notte la carta e
/// l'inchiostro nero di serie si scambiano.
export function tintColor(state: PdfViewState, color: string): string {
  if (color === "carta") {
    return state.tone.night ? "#1b1d1c" : "#ffffff";
  }
  if (state.tone.night && color.toLowerCase() === "#1c1f1e") {
    return "#e8eae9";
  }
  return color;
}

/// La linea di una penna dal segno uniforme: gli angoli fra un campione e
/// l'altro si arrotondano di poco, come fa la punta vera; una forma chiusa e
/// una linea dritta restano come sono.
function strokePathD(pts: readonly number[], sharp: boolean): string {
  const n = Math.floor(pts.length / 2);
  const at = (i: number): string => `${fmt(pts[2 * i]!)} ${fmt(pts[2 * i + 1]!)}`;
  if (n === 0) return "";
  if (n === 1) return `M${at(0)}h0`;
  let d = `M${at(0)}`;
  for (let i = 1; i < n - 1; i++) {
    const mid = `${fmt((pts[2 * i]! + pts[2 * i + 2]!) / 2)} ${fmt((pts[2 * i + 1]! + pts[2 * i + 3]!) / 2)}`;
    d += sharp ? `L${at(i)}` : `Q${at(i)} ${mid}`;
  }
  return `${d}L${at(n - 1)}`;
}

/// Un tratto (`pdkInkNode` del simulatore): le penne dal segno uniforme sono
/// una linea col tratto tondo, le altre il contorno pieno che mostra anche la
/// lavagna; la matita ha la sua grana.
function strokeNode(it: PdfMark, pts: readonly number[], color: string, line: Record<string, string | number>): SVGElement {
  const pen: PenId | null = it.k === "hi" ? "highlighter" : it.pen ?? (it.brush ? null : "ballpoint");
  const opacity: Record<string, number> = pen === "marker" ? { opacity: 0.9 } : pen === "pencil" ? { opacity: 0.92 } : {};
  if (pen !== null && isLinePen(pen)) return svgEl("path", { ...line, ...opacity, d: strokePathD(pts, isClosedShape(it)) });
  let d = it.outline ?? "";
  if (!d) {
    try {
      d = inkPath(quantizeInk(strokeSamples(it)), strokeBrush(it));
    } catch {
      return svgEl("path", { ...line, ...opacity, d: strokePathD(pts, false) });
    }
  }
  return svgEl("path", { d, fill: pen === "pencil" ? inkGrainFill(color) : color, ...opacity, "data-id": it.id });
}

/// Il nodo di un segno, con l'aspetto che la lavagna gli ha dato.
function buildMarkNode(state: PdfViewState, it: PdfMark): SVGElement {
  const node = plainMarkNode(state, it);
  for (const [name, value] of Object.entries(it.look ?? {})) {
    node.setAttribute(name, name === "fill" ? tintColor(state, value) : value);
  }
  return node;
}

function plainMarkNode(state: PdfViewState, it: PdfMark): SVGElement {
  const stroke = it.k === "hi" ? it.c : tintColor(state, it.c || "#1c1f1e");
  const lineAttrs: Record<string, string | number> = {
    fill: "none",
    stroke,
    "stroke-width": it.s || 1,
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "data-id": it.id || "",
  };

  if (it.pts && it.pts.length >= 2) return strokeNode(it, it.pts, stroke, lineAttrs);

  if (it.k === "rect") {
    return svgEl("rect", {
      ...lineAttrs,
      x: fmt(it.x ?? 0),
      y: fmt(it.y ?? 0),
      width: fmt(it.w ?? 0),
      height: fmt(it.h ?? 0),
      rx: 0.75,
    });
  }

  if (it.k === "ellipse") {
    const w = it.w ?? 0;
    const h = it.h ?? 0;
    return svgEl("ellipse", {
      ...lineAttrs,
      cx: fmt((it.x ?? 0) + w / 2),
      cy: fmt((it.y ?? 0) + h / 2),
      rx: fmt(w / 2),
      ry: fmt(h / 2),
    });
  }

  if (it.k === "line") {
    return svgEl("path", {
      ...lineAttrs,
      d: `M${fmt(it.x ?? 0)} ${fmt(it.y ?? 0)}L${fmt(it.x2 ?? 0)} ${fmt(it.y2 ?? 0)}`,
    });
  }

  if (it.k === "arrow") {
    const x1 = it.x ?? 0;
    const y1 = it.y ?? 0;
    const x2 = it.x2 ?? 0;
    const y2 = it.y2 ?? 0;
    const s = it.s || 1;
    const a = Math.atan2(y2 - y1, x2 - x1);
    const l = Math.min(Math.hypot(x2 - x1, y2 - y1) * 0.6, 5 + s * 2.6);
    const tip = (da: number) => `${fmt(x2 - l * Math.cos(a + da))} ${fmt(y2 - l * Math.sin(a + da))}`;
    return svgEl("path", {
      ...lineAttrs,
      d: `M${fmt(x1)} ${fmt(y1)}L${fmt(x2)} ${fmt(y2)}M${tip(0.46)}L${fmt(x2)} ${fmt(y2)}L${tip(-0.46)}`,
    });
  }

  if (it.k === "cover") {
    const attrs: Record<string, string | number> = {
      x: fmt(it.x ?? 0),
      y: fmt(it.y ?? 0),
      width: fmt(it.w ?? 0),
      height: fmt(it.h ?? 0),
      fill: tintColor(state, it.c || "carta"),
      "data-id": it.id || "",
    };
    if (it.c === "carta") {
      attrs.class = "pdk-cv";
      // Il tratteggio si vede solo in Modifica, quando il CSS dà il bordo.
      attrs["stroke-dasharray"] = "3 3";
    }
    return svgEl("rect", attrs);
  }

  // Nota (foglietto)
  const g = svgEl("g", {
    class: "pdk-n",
    transform: noteTransform(it),
    "data-id": it.id || "",
    [PDF_NOTE_COLOR_ATTR]: it.c || "giallo",
    role: "button",
    "aria-label": t("pen_case.tool.note"),
  });
  g.append(
    svgEl("path", { class: "pdk-n0", d: PDK_LEAF, transform: "translate(.3 1.7)" }),
    svgEl("path", { class: "pdk-n0", d: PDK_LEAF, transform: "translate(0 .7)" }),
    svgEl("path", { class: "pdk-n1", d: PDK_LEAF }),
    svgEl("path", { class: "pdk-n2", d: "M18.5 12.5h-4.25a1.75 1.75 0 0 0-1.75 1.75v4.25z" }),
    svgEl("path", { class: "pdk-n3", d: "M5 6.4h10M5 9.9h6", "stroke-linecap": "round" }),
  );
  return g;
}

/// Come sta sulla pagina il segno di una nota: appena storto.
export const noteTransform = (it: Pick<PdfMark, "x" | "y">): string => `translate(${fmt(it.x ?? 0)} ${fmt(it.y ?? 0)}) rotate(-4 10 10)`;

function ensureLayer(state: PdfViewState, rec: PdfPageRec, hi: boolean): SVGSVGElement {
  const existing = hi ? rec.hi : rec.ann;
  if (existing) return existing;
  const page = state.doc.pages[rec.i] ?? [595, 842];
  const svg = svgEl("svg", {
    class: hi ? "pdv-hi" : "pdv-ann",
    viewBox: `0 0 ${page[0]} ${page[1]}`,
    preserveAspectRatio: "none",
    "aria-hidden": hi ? "true" : "false",
  });
  if (hi) {
    rec.hi = svg;
    rec.el.insertBefore(svg, rec.marks);
  } else {
    rec.ann = svg;
    rec.el.append(svg);
  }
  return svg;
}

interface BackdropBlob {
  readonly svg: string;
  readonly url: string;
}

const backdropBlobs = new WeakMap<PdfPageRec, BackdropBlob>();

/// Revoca l'eventuale `blob:` URL dello sfondo sicuro associato a `rec`.
export function revokePageBackdrop(rec: PdfPageRec): void {
  const prev = backdropBlobs.get(rec);
  if (!prev) return;
  backdropBlobs.delete(rec);
  if (typeof URL.revokeObjectURL === "function") URL.revokeObjectURL(prev.url);
}

function syncBackdrop(state: PdfViewState, rec: PdfPageRec): void {
  const store = state.annotations?.store;
  const pageSize = state.doc.pages[rec.i];
  const svg = store ? store.backdrop(rec.i + 1, pageSize) : null;
  if (!svg) {
    revokePageBackdrop(rec);
    if (rec.backdrop) {
      rec.backdrop.remove();
      rec.backdrop = null;
    }
    return;
  }
  const prev = backdropBlobs.get(rec);
  let url = prev && prev.svg === svg ? prev.url : "";
  if (!url) {
    if (prev && typeof URL.revokeObjectURL === "function") URL.revokeObjectURL(prev.url);
    url =
      typeof URL.createObjectURL === "function"
        ? URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }))
        : `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    backdropBlobs.set(rec, { svg, url });
  }
  if (!rec.backdrop) {
    const img = document.createElement("img");
    img.className = "pdv-backdrop";
    img.alt = "";
    img.setAttribute("aria-hidden", "true");
    img.draggable = false;
    rec.backdrop = img;
    rec.el.insertBefore(img, rec.marks);
  }
  if (rec.backdrop.src !== url) rec.backdrop.src = url;
}

/// Il segno che si sta tirando (`.pdk-draft`): lo stesso nodo che avrà a
/// segno posato, sullo strato della sua pagina, al posto di `prev`. Senza la
/// pagina in vista toglie `prev` e risponde `null`.
export function showDraftMark(
  state: PdfViewState,
  pageIndex: number,
  mark: PdfMarkDraft,
  prev: SVGElement | null,
): SVGElement | null {
  const rec = state.pages.get(pageIndex);
  if (!rec) {
    prev?.remove();
    return null;
  }
  const node = buildMarkNode(state, { ...mark, id: "" });
  node.classList.add("pdk-draft");
  if (prev?.isConnected) prev.replaceWith(node);
  else {
    prev?.remove();
    ensureLayer(state, rec, mark.k === "hi").append(node);
  }
  return node;
}

/// Un tratto scritto fino a `samples`: Riproduci lo mostra al posto del suo
/// segno finché non è finito.
export function partialStroke(state: PdfViewState, mark: PdfMark, samples: readonly InkSample[]): SVGElement {
  const { outline: _whole, ...rest } = mark;
  const node = buildMarkNode(state, { ...rest, samples, pts: samples.flatMap(({ x, y }) => [x, y]) });
  node.removeAttribute("data-id");
  return node;
}

/// Esporta l'accesso allo strato SVG (`.pdv-hi` o `.pdv-ann`) della pagina `rec` (T19).
export function markLayer(state: PdfViewState, rec: PdfPageRec, hi: boolean): SVGSVGElement {
  return ensureLayer(state, rec, hi);
}

/// Cerca il nodo SVG di un segno per `id` sugli strati di `rec` (T19).
export function findMark(rec: PdfPageRec, id: string): SVGElement | null {
  const selector = `[data-id="${CSS.escape(id)}"]`;
  return rec.ann?.querySelector<SVGElement>(selector) ?? rec.hi?.querySelector<SVGElement>(selector) ?? null;
}

/// Ridisegna gli strati di annotazione (`.pdv-hi`, `.pdv-ann` e backdrop) sulla pagina `rec`.
export function renderPageMarks(state: PdfViewState, rec: PdfPageRec): void {
  syncBackdrop(state, rec);
  const store = state.annotations?.store;
  const items = store ? store.items(rec.i + 1) : [];
  if (rec.hi) rec.hi.replaceChildren();
  if (rec.ann) rec.ann.replaceChildren();
  for (const item of items) {
    ensureLayer(state, rec, item.k === "hi").append(buildMarkNode(state, item));
  }
  state.emit("marks", rec);
}

/// Ciò che va detto delle annotazioni aperte: non si leggono, non sono di Fub,
/// o il PDF non è più quello annotato.
export function storeNotices(store: Pick<AnnotationStore, "notices" | "pdfChange">): string[] {
  const said: string[] = store.notices().map((notice) => t(notice));
  const change = store.pdfChange();
  if (change) {
    const { before, after } = change;
    said.push(before === null || before === after ? t("pdf.changed") : `${t("pdf.changed")} ${t("pdf.changed.pages", { before, after })}`);
  }
  return said;
}

/// Dice gli avvisi di `store` che non sono in `said`, una volta ciascuno, e
/// rende quelli che valgono adesso: uno che passa e torna si ridice.
export function announceStoreNotices(store: Pick<AnnotationStore, "notices" | "pdfChange">, said: ReadonlySet<string>, action?: NoticeAction): Set<string> {
  const now = new Set(storeNotices(store));
  for (const message of now) if (!said.has(message)) notify(message, "info", action);
  return now;
}
