// Selezione e lazo sulle annotazioni del PDF, con la barretta `.ink-sel` (T22).
// Portato da `PLAN-ui/src/pdf-tools.js` (righe 291-409, 539-557); riusa `Lasso` di `editors/spatial/tools/hit/geometry.ts`.
import { t } from "../../../i18n/strings";
import { iconEl } from "../../../ui/icons";
import { Lasso } from "../../spatial/tools/hit/geometry";
import type { PdfMark, PdfMarkChange } from "../annotations";
import { PDF_HAND } from "../hand";
import { pageX } from "../layout";
import { markLayer } from "../marks";
import { openNote } from "../notes";
import type { PdfViewState } from "../state";
import type { PdfPointHit, PdfToolContext } from "./context";
import { markHitAt } from "./eraser";

const SVG_NS = "http://www.w3.org/2000/svg";

export interface PdfLassoSelection {
  readonly page1Based: number;
  ids: string[];
}

interface SelectionHost {
  sel: PdfLassoSelection | null;
  bar: HTMLDivElement | null;
  boxEl: SVGRectElement | null;
  playing: boolean;
  stop: () => void;
}

const HOSTS = new WeakMap<PdfViewState, SelectionHost>();

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function markSamples(mark: PdfMark): readonly (readonly [number, number])[] {
  if (mark.pts && mark.pts.length >= 2) {
    const n = Math.floor(mark.pts.length / 2);
    const step = Math.max(1, Math.ceil(n / 64));
    const out: [number, number][] = [];
    for (let i = 0; i < n; i += step) {
      out.push([mark.pts[2 * i]!, mark.pts[2 * i + 1]!]);
    }
    return out;
  }
  if (mark.k === "line" || mark.k === "arrow") {
    const x1 = mark.x ?? 0;
    const y1 = mark.y ?? 0;
    const x2 = mark.x2 ?? 0;
    const y2 = mark.y2 ?? 0;
    return [
      [x1, y1],
      [(x1 + x2) / 2, (y1 + y2) / 2],
      [x2, y2],
    ];
  }
  const x = mark.x ?? 0;
  const y = mark.y ?? 0;
  const w = mark.w ?? 20;
  const h = mark.h ?? 20;
  return [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
    [x + w / 2, y + h / 2],
  ];
}

export function marksInsideLasso(marks: readonly PdfMark[], loop: readonly (readonly [number, number])[]): PdfMark[] {
  if (loop.length < 3) return [];
  const lasso = new Lasso(loop);
  const out: PdfMark[] = [];
  for (const m of marks) {
    const pts = markSamples(m);
    if (pts.length === 0) continue;
    let inside = 0;
    for (const p of pts) {
      if (lasso.contains(p)) inside += 1;
    }
    if (inside * 2 >= pts.length) out.push(m);
  }
  return out;
}

function selectionBounds(items: readonly PdfMark[]): readonly [number, number, number, number] | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const m of items) {
    for (const [x, y] of markSamples(m)) {
      if (x < x0) x0 = x;
      if (y < y0) y0 = y;
      if (x > x1) x1 = x;
      if (y > y1) y1 = y;
    }
  }
  if (!Number.isFinite(x0)) return null;
  return [x0 - 4, y0 - 4, x1 + 4, y1 + 4];
}

function getHost(state: PdfViewState): SelectionHost {
  let host = HOSTS.get(state);
  if (host) return host;
  const onScroll = (): void => placeBar(state);
  state.els.scroll.addEventListener("scroll", onScroll, { passive: true });
  const stopAnn = state.onEvent("ann", () => syncSelectionWithStore(state));
  host = {
    sel: null,
    bar: null,
    boxEl: null,
    playing: false,
    stop: () => {
      state.els.scroll.removeEventListener("scroll", onScroll);
      stopAnn();
    },
  };
  HOSTS.set(state, host);
  return host;
}

function selectedItems(state: PdfViewState, sel: PdfLassoSelection | null): PdfMark[] {
  if (!sel || !state.annotations) return [];
  const wanted = new Set(sel.ids);
  return state.annotations.store.items(sel.page1Based).filter((m) => wanted.has(m.id));
}

function removeVisuals(host: SelectionHost): void {
  if (host.boxEl) {
    host.boxEl.remove();
    host.boxEl = null;
  }
  if (host.bar) {
    host.bar.remove();
    host.bar = null;
  }
}

function placeBar(state: PdfViewState): void {
  const host = HOSTS.get(state);
  if (!host || !host.bar || !host.sel) return;
  const items = selectedItems(state, host.sel);
  const b = selectionBounds(items);
  if (!b) return;
  const idx = host.sel.page1Based - 1;
  const box = state.layout.pages[idx];
  const size = state.doc.pages[idx];
  if (!box || !size || !size[0]) return;
  const zp = box.width / size[0];
  const X = (x: number) => pageX(state.layout, idx, state.cw) + x * zp - state.els.scroll.scrollLeft;
  const Y = (y: number) => box.top + y * zp - state.els.scroll.scrollTop;
  const bx0 = X(b[0]);
  const by0 = Y(b[1]);
  const bx1 = X(b[2]);
  const by1 = Y(b[3]);
  const ch = state.ch || state.els.stage.clientHeight || 600;
  const cw = state.cw || state.els.stage.clientWidth || 800;
  host.bar.hidden = by1 < 0 || by0 > ch;
  if (host.bar.hidden) return;
  const w = host.bar.offsetWidth || 180;
  const h = host.bar.offsetHeight || 40;
  const left = clamp((bx0 + bx1) / 2 - w / 2, 8, Math.max(8, cw - w - 8));
  let top = by0 - h - 10;
  if (top < 8) top = by1 + 10;
  if (top + h > ch - 8) top = clamp(by0 + 10, 8, Math.max(8, ch - h - 8));
  host.bar.style.setProperty("left", `${Math.round(left)}px`);
  host.bar.style.setProperty("top", `${Math.round(top)}px`);
}

function paintSelection(state: PdfViewState): void {
  const host = getHost(state);
  removeVisuals(host);
  const sel = host.sel;
  if (!sel || sel.ids.length === 0) return;

  const items = selectedItems(state, sel);
  if (items.length === 0) {
    host.sel = null;
    return;
  }

  // Riquadro tratteggiato `.pdk-sel.pdk-lsel`, come `pdkSel` del prototipo
  const rec = state.pages.get(sel.page1Based - 1);
  const b = selectionBounds(items);
  if (rec && b) {
    const svg = markLayer(state, rec, false);
    const rect = document.createElementNS(SVG_NS, "rect");
    rect.setAttribute("class", "pdk-sel pdk-lsel");
    rect.setAttribute("x", String(+b[0].toFixed(2)));
    rect.setAttribute("y", String(+b[1].toFixed(2)));
    rect.setAttribute("width", String(+(b[2] - b[0]).toFixed(2)));
    rect.setAttribute("height", String(+(b[3] - b[1]).toFixed(2)));
    rect.setAttribute("rx", "2");
    svg.append(rect);
    host.boxEl = rect;
  }

  // Barretta `.ink-sel` costruita con DOM (senza innerHTML)
  const bar = document.createElement("div");
  bar.className = "ink-sel";
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", t("pen_case.lasso.toolbar"));

  const count = document.createElement("span");
  count.className = "ink-sel-n";
  count.textContent =
    items.length === 1
      ? t("pen_case.lasso.count_one")
      : t("pen_case.lasso.count_many", { n: items.length });

  const sep = document.createElement("i");
  sep.className = "ink-sel-sep";
  sep.setAttribute("aria-hidden", "true");

  const makeBarBtn = (kind: string, label: string, child: Node | null, disabled = false): HTMLButtonElement => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "ink-sel-b";
    btn.dataset.ink = kind;
    btn.setAttribute("aria-label", label);
    btn.disabled = disabled;
    if (child) btn.append(child);
    return btn;
  };

  const dot = document.createElement("span");
  dot.className = "ink-dot";
  dot.style.setProperty("--c", items[0]!.c || "#1c1f1e");
  const colorBtn = makeBarBtn("color", t("pen_case.lasso.color"), dot);
  const delBtn = makeBarBtn("del", t("pen_case.lasso.delete"), iconEl("trash"));

  bar.append(count, sep, colorBtn, delBtn);

  bar.addEventListener("pointerdown", (e) => e.stopPropagation());
  bar.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>("[data-ink]");
    if (!btn || btn.disabled) return;
    if (btn.dataset.ink === "del") {
      deleteSelection(state);
    } else if (btn.dataset.ink === "color") {
      const nextColor = PDF_HAND.style.pen.c;
      const changes: PdfMarkChange[] = items
        .filter((m) => m.k !== "cover" && m.k !== "note" && m.c !== nextColor)
        .map((m) => ({ id: m.id, patch: { c: nextColor } }));
      if (changes.length > 0) void state.annotations?.set(sel.page1Based, changes);
    }
  });
  bar.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (host.playing) {
        host.playing = false;
        return;
      }
      clearSelection(state);
      state.els.scroll.focus({ preventScroll: true });
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      e.stopPropagation();
      deleteSelection(state);
      state.els.scroll.focus({ preventScroll: true });
    }
  });

  host.bar = bar;
  state.els.stage.append(bar);
  placeBar(state);
}

function syncSelectionWithStore(state: PdfViewState): void {
  const host = HOSTS.get(state);
  if (!host || !host.sel || !state.annotations) return;
  const existing = new Set(state.annotations.store.items(host.sel.page1Based).map((m) => m.id));
  const kept = host.sel.ids.filter((id) => existing.has(id));
  if (kept.length === 0) {
    clearSelection(state);
  } else {
    host.sel.ids = kept;
    paintSelection(state);
  }
}

export function setSelection(state: PdfViewState, sel: PdfLassoSelection | null): void {
  const host = getHost(state);
  host.sel = sel && sel.ids.length > 0 ? { page1Based: sel.page1Based, ids: [...sel.ids] } : null;
  paintSelection(state);
}

export function getSelection(state: PdfViewState): PdfLassoSelection | null {
  return HOSTS.get(state)?.sel ?? null;
}

export function clearSelection(state: PdfViewState): void {
  const host = HOSTS.get(state);
  if (!host) return;
  host.sel = null;
  host.playing = false;
  removeVisuals(host);
}

export function deleteSelection(state: PdfViewState): void {
  const host = HOSTS.get(state);
  if (!host || !host.sel || !state.annotations) return;
  const { page1Based, ids } = host.sel;
  clearSelection(state);
  if (ids.length > 0) void state.annotations.del(page1Based, new Set(ids));
}

export function down(ctx: PdfToolContext, e: PointerEvent, hit: PdfPointHit): void {
  if (!ctx.annotations || !ctx.annotations.store.writable()) return;
  const page1Based = hit.pageIndex + 1;
  const items = ctx.annotations.store.items(page1Based);

  // Modalità selezione singola (`select`): un clic prende il segno sotto il puntatore
  if (PDF_HAND.tool === "select") {
    const tol = 7 / Math.max(0.25, ctx.state.zoom);
    const found = [...items].reverse().find((m) => markHitAt(m, hit.x, hit.y, tol));
    if (!found) {
      clearSelection(ctx.state);
      return;
    }
    setSelection(ctx.state, { page1Based, ids: [found.id] });
    // Un foglietto preso con un clic si apre (`pdkPick` del simulatore).
    if (found.k === "note") openNote(ctx.state, page1Based, found.id);
    return;
  }

  // Modalità lazo (`lasso`): traccia `.ink-loop` e all'alzata seleziona i segni dentro il giro
  const loop: [number, number][] = [[hit.x, hit.y]];
  const rec = ctx.state.pages.get(hit.pageIndex);
  let loopEl: SVGPathElement | null = null;
  if (rec) {
    const svg = markLayer(ctx.state, rec, false);
    loopEl = document.createElementNS(SVG_NS, "path");
    loopEl.setAttribute("class", "ink-loop");
    loopEl.setAttribute("aria-busy", "true");
    loopEl.setAttribute("d", `M${hit.x.toFixed(2)} ${hit.y.toFixed(2)}`);
    svg.append(loopEl);
  }

  ctx.drag(
    e,
    (ev) => {
      const next = ctx.pageAtEvent(ev);
      if (!next || next.pageIndex !== hit.pageIndex) return;
      loop.push([next.x, next.y]);
      if (loopEl) {
        const d = loop.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(2)} ${y.toFixed(2)}`).join("") + "Z";
        loopEl.setAttribute("d", d);
      }
    },
    (cancelled) => {
      loopEl?.remove();
      if (cancelled || loop.length < 3) {
        clearSelection(ctx.state);
        return;
      }
      const caught = marksInsideLasso(ctx.annotations?.store.items(page1Based) ?? [], loop);
      setSelection(ctx.state, caught.length > 0 ? { page1Based, ids: caught.map((m) => m.id) } : null);
    },
  );
}
