// Selezione e lazo sui segni del PDF (`pdkSel*`, `pdkLasso`, `pdkMoveSel`, `pdkBar*`, `pdkToShapes`,
// `pdkReplay`, `pdkPick` del simulatore, T22). Un giro intorno ai segni li prende tutti, un clic ne prende
// uno; dentro il riquadro preso si trascinano. La barretta `.ink-sel` c'è solo per i segni presi col lazo;
// la freccia della Selezione ne mostra il riquadro e basta, e prende anche i foglietti.
import type { InkSample } from "../../../ink/sample";
import { t } from "../../../i18n/strings";
import { penCaseText } from "../../../ui/astuccio-testi";
import { HI_COLORS, INK_COLORS, openInkBar, playInk, type InkBar } from "../../../ui/ink-selection";
import { showContextMenu } from "../../../ui/menu";
import { notify } from "../../../ui/notify";
import { HOLD_PX, inkShapeOf, type Recognized } from "../../canvas/ink-shapes";
import { Lasso } from "../../spatial/tools/hit/geometry";
import { box, INVENTED_STEP, isClosedShape, moved as movedMark, strokeSamples, type PdfMark, type PdfMarkDraft } from "../annotations";
import { PDF_HAND } from "../hand";
import { pageX } from "../layout";
import { findMark, markLayer, noteTransform, partialStroke, tintColor } from "../marks";
import { openNote } from "../notes";
import type { PdfViewState } from "../state";
import { clamp, coalesced, topMark, type PdfPointHit, type PdfToolContext } from "./context";
import { markOfShape } from "./ink";

const SVG_NS = "http://www.w3.org/2000/svg";

/** Il margine del riquadro intorno ai segni, in pixel dello schermo. */
const BOX_MARGIN = 3;
/** Quanto fuori dal riquadro si può ancora afferrarlo, in pixel. */
const GRAB = 4;
/** Quanto si muove il puntatore, in pixel, prima che un clic diventi uno spostamento. */
const MOVE_FROM = 3;
/** Quanto vicino a un segno arriva un clic, in pixel. */
const PICK = 5;
/** I punti del giro più vicini di così, in pixel, non si tengono. */
const LOOP_STEP = 1.5;
/** Il passo di chi scrive, in punti al millisecondo, per i tratti senza i loro tempi. */
const PACE = 0.35;
const SHORTEST_PLAY = 120;

type Bounds = readonly [number, number, number, number];

export interface PdfLassoSelection {
  readonly page1Based: number;
  readonly ids: readonly string[];
  /** Presi col lazo: con la barretta. Senza, è la freccia della Selezione. */
  readonly bar?: boolean;
}

interface SelectionHost {
  sel: PdfLassoSelection | null;
  bar: InkBar | null;
  boxEl: SVGRectElement | null;
  play: { stop(): void } | null;
  /** Un cambio dei segni presi fatto da qui: la scelta la rimette chi lo fa. */
  holding: boolean;
  stop: () => void;
}

const HOSTS = new WeakMap<PdfViewState, SelectionHost>();

/** I punti che dicono se un segno sta nel giro; un foglietto non si prende col lazo. */
export function markSamples(mark: PdfMark): readonly (readonly [number, number])[] {
  if (mark.k === "note") return [];
  if (mark.pts) {
    const out: [number, number][] = [];
    for (let i = 0; i + 1 < mark.pts.length; i += 2) out.push([mark.pts[i]!, mark.pts[i + 1]!]);
    return out;
  }
  const x = mark.x ?? 0;
  const y = mark.y ?? 0;
  if (mark.k === "line" || mark.k === "arrow") {
    const x2 = mark.x2 ?? x;
    const y2 = mark.y2 ?? y;
    return [[x, y], [(x + x2) / 2, (y + y2) / 2], [x2, y2]];
  }
  const w = mark.w ?? 0;
  const h = mark.h ?? 0;
  return [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x + w / 2, y + h / 2]];
}

/** I segni con almeno metà dei punti dentro il giro. */
export function marksInsideLasso(marks: readonly PdfMark[], loop: readonly (readonly [number, number])[]): PdfMark[] {
  if (loop.length < 3) return [];
  const lasso = new Lasso(loop);
  return marks.filter((mark) => {
    const pts = markSamples(mark);
    return pts.length > 0 && pts.filter((p) => lasso.contains(p)).length * 2 >= pts.length;
  });
}

function boundsOf(items: readonly PdfMark[]): Bounds | null {
  let all: Bounds | null = null;
  for (const item of items) {
    const b = box(item);
    all = all ? [Math.min(all[0], b[0]), Math.min(all[1], b[1]), Math.max(all[2], b[2]), Math.max(all[3], b[3])] : b;
  }
  return all;
}

/** Pixel per punto della pagina `index`; zero senza impaginazione. */
function scaleOf(state: PdfViewState, index: number): number {
  const size = state.doc.pages[index];
  const page = state.layout.pages[index];
  return size && page && size[0] > 0 ? page.width / size[0] : 0;
}

function getHost(state: PdfViewState): SelectionHost {
  const existing = HOSTS.get(state);
  if (existing) return existing;
  const onScroll = (): void => placeBar(state);
  state.els.scroll.addEventListener("scroll", onScroll, { passive: true });
  const stopAnn = state.onEvent("ann", () => syncWithStore(state));
  // Una pagina ridisegnata (uno zoom, un segno nuovo, una pagina che torna) ha perso il riquadro.
  const stopMarks = state.onEvent("marks", (rec) => {
    const host = HOSTS.get(state);
    if (!host?.sel || host.holding || rec.i !== host.sel.page1Based - 1) return;
    host.play?.stop();
    paintBox(state, host, rec);
  });
  const stopLayout = state.onEvent("layout", () => placeBar(state));
  const host: SelectionHost = {
    sel: null,
    bar: null,
    boxEl: null,
    play: null,
    holding: false,
    stop: () => {
      state.els.scroll.removeEventListener("scroll", onScroll);
      stopAnn();
      stopMarks();
      stopLayout();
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

/** Mette la barretta sopra il riquadro preso, spostato di `dx`, `dy` punti mentre lo si trascina. */
function placeBar(state: PdfViewState, dx = 0, dy = 0): void {
  const host = HOSTS.get(state);
  if (!host?.bar || !host.sel) return;
  const index = host.sel.page1Based - 1;
  const b = boundsOf(selectedItems(state, host.sel));
  const page = state.layout.pages[index];
  const zp = scaleOf(state, index);
  if (!b || !page || zp === 0) return;
  const X = (x: number): number => pageX(state.layout, index, state.cw) + (x + dx) * zp - state.els.scroll.scrollLeft;
  const Y = (y: number): number => page.top + (y + dy) * zp - state.els.scroll.scrollTop;
  host.bar.place([X(b[0]), Y(b[1]), X(b[2]), Y(b[3])], state.cw, state.ch);
}

function paintBox(state: PdfViewState, host: SelectionHost, rec = state.pages.get((host.sel?.page1Based ?? 0) - 1)): void {
  host.boxEl?.remove();
  host.boxEl = null;
  const b = boundsOf(selectedItems(state, host.sel));
  if (!rec || !b) return;
  const m = BOX_MARGIN / (scaleOf(state, rec.i) || 1);
  const rect = document.createElementNS(SVG_NS, "rect");
  rect.setAttribute("class", host.sel?.bar ? "pdk-sel pdk-lsel" : "pdk-sel");
  const attrs = { x: b[0] - m, y: b[1] - m, width: b[2] - b[0] + 2 * m, height: b[3] - b[1] + 2 * m, rx: m };
  for (const [name, value] of Object.entries(attrs)) rect.setAttribute(name, String(+value.toFixed(2)));
  markLayer(state, rec, false).append(rect);
  host.boxEl = rect;
}

/** La forma che un tratto scritto a mano somiglia, se ne somiglia una. */
function shapeOf(mark: PdfMark, zp: number): Recognized | null {
  if (mark.k !== "pen" || isClosedShape(mark)) return null;
  return inkShapeOf(markSamples(mark), zp, HOLD_PX.mouse);
}

function paint(state: PdfViewState): void {
  const host = getHost(state);
  const items = selectedItems(state, host.sel);
  if (!host.sel || items.length === 0) {
    drop(host);
    return;
  }
  paintBox(state, host);
  if (!host.sel.bar) {
    host.bar?.close();
    host.bar = null;
    return;
  }
  host.bar ??= openInkBar(state.els.stage, {
    home: state.els.scroll,
    run(key, button) {
      if (key === "del") {
        deleteSelection(state);
        state.els.scroll.focus({ preventScroll: true });
      } else if (key === "color") colorMenu(state, button);
      else if (key === "shape") void toShapes(state);
      else replay(state);
    },
    escape() {
      if (escapeSelection(state) && !host.sel) state.els.scroll.focus({ preventScroll: true });
    },
  });
  const zp = scaleOf(state, host.sel.page1Based - 1) || 1;
  const first = items.find((m) => m.k !== "hi" && m.k !== "cover") ?? items[0]!;
  host.bar.paint({
    count: items.length,
    color: first.k === "hi" ? first.c : tintColor(state, first.c),
    shape: items.some((m) => shapeOf(m, zp) !== null),
    play: items.some((m) => m.pts !== undefined),
    playing: host.play !== null,
  });
  placeBar(state);
}

function drop(host: SelectionHost): void {
  host.play?.stop();
  host.sel = null;
  host.boxEl?.remove();
  host.boxEl = null;
  host.bar?.close();
  host.bar = null;
}

/** Annulla, un'altra vista o il file riletto hanno cambiato i segni: restano presi quelli che ci sono ancora. */
function syncWithStore(state: PdfViewState): void {
  const host = HOSTS.get(state);
  if (!host?.sel || host.holding) return;
  host.play?.stop();
  host.sel = { ...host.sel, ids: selectedItems(state, host.sel).map((m) => m.id) };
  paint(state);
}

export function setSelection(state: PdfViewState, sel: PdfLassoSelection | null): void {
  const host = getHost(state);
  host.play?.stop();
  if (sel === null || sel.ids.length === 0) {
    drop(host);
    return;
  }
  host.sel = { ...sel, ids: [...sel.ids] };
  paint(state);
}

export function getSelection(state: PdfViewState): PdfLassoSelection | null {
  return HOSTS.get(state)?.sel ?? null;
}

export function clearSelection(state: PdfViewState): void {
  const host = HOSTS.get(state);
  if (host) drop(host);
}

/** Esc a strati: prima ferma Riproduci (i segni restano presi), poi lascia i segni. Falso se non c'è niente. */
export function escapeSelection(state: PdfViewState): boolean {
  const host = HOSTS.get(state);
  if (!host?.sel) return false;
  if (host.play) host.play.stop();
  else drop(host);
  return true;
}

/** Toglie i segni presi; falso se non ce ne sono. */
export function deleteSelection(state: PdfViewState): boolean {
  const host = HOSTS.get(state);
  if (!host?.sel || !state.annotations?.store.writable()) return false;
  const { page1Based, ids } = host.sel;
  drop(host);
  void state.annotations.del(page1Based, new Set(ids));
  return true;
}

/** La vista si chiude: niente barretta, niente ascoltatori. */
export function disposeSelection(state: PdfViewState): void {
  const host = HOSTS.get(state);
  if (!host) return;
  drop(host);
  host.stop();
  HOSTS.delete(state);
}

/** Il colore: un passo solo per tutti i segni; se sono tutti evidenziatori, i colori dell'evidenziatore. */
function colorMenu(state: PdfViewState, anchor: HTMLElement): void {
  const sel = getSelection(state);
  const items = selectedItems(state, sel);
  if (!sel || items.length === 0) return;
  const allHi = items.every((m) => m.k === "hi");
  const wanted = items.filter((m) => (m.k === "hi") === allHi && m.k !== "cover" && m.k !== "note");
  const names = penCaseText().colors;
  showContextMenu(
    anchor,
    (allHi ? HI_COLORS : INK_COLORS).map((hex) => {
      const color = `#${hex}`;
      return {
        label: names[color] ?? color,
        swatches: [allHi ? color : tintColor(state, color)],
        choice: "radio" as const,
        checked: wanted[0]?.c === color,
        run: () => {
          const changes = wanted.filter((m) => m.c !== color).map((m) => ({ id: m.id, patch: { c: color } }));
          if (changes.length > 0) void state.annotations?.set(sel.page1Based, changes);
        },
      };
    }),
    { label: t("pen_case.lasso.color_menu") },
  );
}

function shapeName(shape: Recognized): string {
  if (shape.kind === "line" || shape.kind === "arrow" || shape.kind === "rect" || shape.kind === "ellipse") return t(`pen_case.shape.one.${shape.kind}`);
  const sides = shape.kind === "regular" && shape.ratio === null ? shape.count : shape.kind === "polygon" ? shape.points.length : 0;
  return t(sides === 3 ? "pen_case.shape.one.tri" : "pen_case.shape.one.poly");
}

/** «Trasforma in forma»: i tratti che somigliano a una forma la diventano; gli altri restano come sono. */
export async function toShapes(state: PdfViewState): Promise<void> {
  const host = getHost(state);
  const { sel } = host;
  const session = state.annotations;
  if (!sel || !session?.store.writable()) return;
  host.play?.stop();
  const zp = scaleOf(state, sel.page1Based - 1) || 1;
  const gone = new Set<string>();
  const drafts: PdfMarkDraft[] = [];
  let last: Recognized | null = null;
  for (const mark of selectedItems(state, sel)) {
    const shape = shapeOf(mark, zp);
    if (!shape) continue;
    gone.add(mark.id);
    drafts.push(markOfShape(shape, mark.pen ?? "ballpoint", { c: mark.c, s: mark.s ?? 2 }, false));
    last = shape;
  }
  if (last === null) {
    notify(t("pen_case.shape.none"), "info");
    return;
  }
  host.holding = true;
  try {
    const made = await session.swap(sel.page1Based, gone, drafts);
    if (made.length === 0) return;
    host.sel = { ...sel, ids: [...sel.ids.filter((id) => !gone.has(id)), ...made.map((m) => m.id)] };
    notify(made.length === 1 ? t("pen_case.shape.became_one", { shape: shapeName(last) }) : t("pen_case.shape.became_many", { n: made.length }), "info");
  } finally {
    host.holding = false;
    if (state.on && host.sel) syncWithStore(state);
  }
}

function lengthOf(samples: readonly InkSample[]): number {
  let total = 0;
  for (let i = 1; i < samples.length; i++) total += Math.hypot(samples[i]!.x - samples[i - 1]!.x, samples[i]!.y - samples[i - 1]!.y);
  return total;
}

/** I campioni di un tratto con tempi buoni per riprodurlo: i suoi, o al passo di chi scrive se non ne ha. */
export function playSamples(mark: PdfMark): InkSample[] {
  const samples = strokeSamples(mark);
  const born = mark.samples;
  const invented = !born || born.length !== samples.length || born.every((s, i) => s.p === undefined && s.t === i * INVENTED_STEP);
  const length = lengthOf(samples);
  if (!invented || length === 0) return samples;
  const total = Math.max(SHORTEST_PLAY, length / PACE);
  let done = 0;
  return samples.map((s, i) => {
    if (i > 0) done += Math.hypot(s.x - samples[i - 1]!.x, s.y - samples[i - 1]!.y);
    return { ...s, t: Math.round((done / length) * total) };
  });
}

/** Riproduci: i tratti presi tornano a scriversi sulla pagina, nell'ordine e al ritmo in cui sono nati. */
function replay(state: PdfViewState): void {
  const host = getHost(state);
  if (host.play) {
    host.play.stop();
    return;
  }
  const rec = state.pages.get((host.sel?.page1Based ?? 0) - 1);
  const list = selectedItems(state, host.sel)
    .filter((m) => m.pts !== undefined)
    .map((mark) => ({ mark, samples: playSamples(mark), node: rec ? findMark(rec, mark.id) : null }));
  if (!rec || list.length === 0) return;
  let live: SVGElement | null = null;
  for (const { node } of list) node?.classList.add("pdk-play");
  const clock = playInk(
    list.map(({ samples }) => Math.max(SHORTEST_PLAY, samples[samples.length - 1]?.t ?? 0)),
    (k, ms) => {
      for (let j = 0; j < Math.min(k, list.length); j++) list[j]!.node?.classList.remove("pdk-play");
      const now = list[k];
      const cut = now && ms > 0 ? now.samples.filter((s, i) => i === 0 || s.t <= ms) : [];
      const next = now && cut.length > 0 ? partialStroke(state, now.mark, cut) : null;
      if (next && now?.node) now.node.before(next);
      live?.remove();
      live = next;
    },
    () => {
      live?.remove();
      for (const { node } of list) node?.classList.remove("pdk-play");
      host.play = null;
      if (host.sel) paint(state);
    },
  );
  host.play = clock;
  paint(state);
}

/** Trascina i segni presi: i loro nodi e il riquadro seguono il puntatore, alzandolo si scrive un passo solo. */
function moveSelection(ctx: PdfToolContext, e: PointerEvent, from: PdfPointHit, still?: () => void): void {
  const { state } = ctx;
  const host = getHost(state);
  const items = selectedItems(state, host.sel);
  const b = boundsOf(items);
  const rec = state.pages.get(from.pageIndex);
  if (!b || !rec) return;
  const nodes = items.map((mark) => ({ node: findMark(rec, mark.id), base: mark.k === "note" ? noteTransform(mark) : "" }));
  let dx = 0;
  let dy = 0;
  let started = false;
  const put = (shift: string): void => {
    const set = (node: SVGElement | null, value: string): void => {
      if (value) node?.setAttribute("transform", value);
      else node?.removeAttribute("transform");
    };
    for (const { node, base } of nodes) set(node, `${shift} ${base}`.trim());
    set(host.boxEl, shift);
  };
  ctx.drag(
    e,
    (ev) => {
      if (!started && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < MOVE_FROM) return;
      const p = ctx.pointOn(from.pageIndex, ev);
      if (!p) return;
      if (!started) host.play?.stop();
      started = true;
      // Un segno che già sporge dalla pagina non vi rientra di scatto.
      dx = clamp(p.x - from.x, Math.min(0, -b[0]), Math.max(0, from.w - b[2]));
      dy = clamp(p.y - from.y, Math.min(0, -b[1]), Math.max(0, from.h - b[3]));
      put(`translate(${dx.toFixed(2)} ${dy.toFixed(2)})`);
      placeBar(state, dx, dy);
    },
    (cancelled) => {
      put("");
      if (cancelled || !started || (dx === 0 && dy === 0)) {
        placeBar(state);
        if (!cancelled && !started) still?.();
        return;
      }
      void state.annotations?.set(from.pageIndex + 1, items.map((mark) => ({ id: mark.id, patch: movedMark(mark, dx, dy) })));
    },
  );
}

/** La freccia: prende il segno sotto il puntatore e lo sposta; un foglietto su cui si alza senza muoversi si apre. */
function pick(ctx: PdfToolContext, e: PointerEvent, hit: PdfPointHit): void {
  const page1Based = hit.pageIndex + 1;
  const found = topMark(ctx.annotations?.store.items(page1Based) ?? [], hit.x, hit.y, PICK / hit.zp);
  if (!found) {
    clearSelection(ctx.state);
    return;
  }
  setSelection(ctx.state, { page1Based, ids: [found.id] });
  moveSelection(ctx, e, hit, found.k === "note" ? () => openNote(ctx.state, page1Based, found.id) : undefined);
}

export function down(ctx: PdfToolContext, e: PointerEvent, hit: PdfPointHit): void {
  if (!ctx.annotations?.store.writable()) return;
  if (PDF_HAND.tool === "select") {
    pick(ctx, e, hit);
    return;
  }
  const page1Based = hit.pageIndex + 1;
  const sel = getSelection(ctx.state);
  const b = sel?.page1Based === page1Based ? boundsOf(selectedItems(ctx.state, sel)) : null;
  const m = GRAB / hit.zp;
  if (b && hit.x >= b[0] - m && hit.y >= b[1] - m && hit.x <= b[2] + m && hit.y <= b[3] + m) {
    moveSelection(ctx, e, hit);
    return;
  }
  clearSelection(ctx.state);
  const rec = ctx.state.pages.get(hit.pageIndex);
  if (!rec) return;
  const loop: [number, number][] = [[hit.x, hit.y]];
  const loopEl = document.createElementNS(SVG_NS, "path");
  loopEl.setAttribute("class", "ink-loop");
  loopEl.setAttribute("aria-busy", "true");
  markLayer(ctx.state, rec, false).append(loopEl);
  ctx.drag(
    e,
    (ev) => {
      for (const one of coalesced(ev)) {
        const p = ctx.pointOn(hit.pageIndex, one);
        const last = loop[loop.length - 1]!;
        if (p && Math.hypot(p.x - last[0], p.y - last[1]) >= LOOP_STEP / hit.zp) loop.push([p.x, p.y]);
      }
      loopEl.setAttribute("d", `M${loop.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join("L")}Z`);
    },
    (cancelled) => {
      loopEl.remove();
      if (cancelled) return;
      const items = ctx.annotations?.store.items(page1Based) ?? [];
      const top = loop.length < 4 ? topMark(items, hit.x, hit.y, PICK / hit.zp) : null;
      const caught = loop.length < 4 ? (top && top.k !== "note" ? [top] : []) : marksInsideLasso(items, loop);
      setSelection(ctx.state, { page1Based, ids: caught.map((mark) => mark.id), bar: true });
    },
  );
}
