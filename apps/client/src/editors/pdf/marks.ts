// Strati di annotazioni in sola lettura sopra ogni pagina PDF (T5).
// Portato da `pdkLayer`, `pdkNode`, `pdkPage` di `PLAN-ui/src/pdf-tools.js` (righe 236-288),
// con sfondo `<img>` sicuro per gli elementi `.fubann` sconosciuti (`store.backdrop(page)`).
import { t } from "../../i18n/strings";
import { notify } from "../../ui/notify";
import { PDF_NOTE_COLOR_ATTR, type PdfMark, type PdfMarkDraft } from "./annotations";
import type { BackdropNotice } from "./backdrop";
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

function strokePathD(pts: readonly number[]): string {
  if (pts.length < 2) return "";
  let d = `M${fmt(pts[0]!)} ${fmt(pts[1]!)}`;
  for (let i = 2; i + 1 < pts.length; i += 2) {
    d += `L${fmt(pts[i]!)} ${fmt(pts[i + 1]!)}`;
  }
  return d;
}

function buildMarkNode(state: PdfViewState, it: PdfMark): SVGElement {
  const stroke = it.k === "hi" ? it.c : tintColor(state, it.c || "#1c1f1e");
  const lineAttrs: Record<string, string | number> = {
    fill: "none",
    stroke,
    "stroke-width": it.s || 1,
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "data-id": it.id || "",
  };

  if (it.pts && it.pts.length >= 2) {
    const opacity = it.pen === "marker" ? 0.9 : it.pen === "pencil" ? 0.92 : undefined;
    const attrs: Record<string, string | number> = { ...lineAttrs, d: strokePathD(it.pts) };
    if (opacity !== undefined) attrs.opacity = opacity;
    return svgEl("path", attrs);
  }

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
    transform: `translate(${fmt(it.x ?? 0)} ${fmt(it.y ?? 0)}) rotate(-4 10 10)`,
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

/// Esporta l'accesso allo strato SVG (`.pdv-hi` o `.pdv-ann`) della pagina `rec` (T19).
export function markLayer(state: PdfViewState, rec: PdfPageRec, hi: boolean): SVGSVGElement {
  return ensureLayer(state, rec, hi);
}

/// Cerca il nodo SVG di un segno per `id` sugli strati di `rec` (T19).
export function findMark(rec: PdfPageRec, id: string): SVGElement | null {
  return (
    rec.ann?.querySelector<SVGElement>(`[data-id="${id}"]`) ??
    rec.hi?.querySelector<SVGElement>(`[data-id="${id}"]`) ??
    null
  );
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
}

/// Mostra una volta sola all'apertura eventuali avvisi dello store `.fubann`.
export function announceStoreNotices(notices: readonly BackdropNotice[]): void {
  for (const notice of notices) {
    if (notice === "pdf.changed.pages") {
      notify(t("pdf.changed"), "info");
    } else {
      notify(t(notice), "info");
    }
  }
}
