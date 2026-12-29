// Il kit del sollevamento (`piano/cornice-margine`, T2; `PLAN-ui/sorgenti/lift.js`):
// prendere in mano un riquadro (margine, Scrivania, schede), aprire il posto con
// FLIP, scorrere ai bordi, calamita, posa con rimbalzo, e trascinamento del bordo
// in basso (`edgeDrag`) con guide d'incastro.
import { reducedMotion } from "../theme/reduced-motion";
import { openLifetime, type Lifetime } from "./lifetime";
import { closeContextMenu } from "./menu";
import { closeTooltip } from "./tooltip";

export const LIFT = {
  H: 104,
  ease: "cubic-bezier(0.22, 1.18, 0.36, 1)",
  ms: 300,
  land: "cubic-bezier(0.22, 1.12, 0.36, 1)",
  landMs: 340,
} as const;

export interface LiftList {
  readonly box: HTMLElement;
  readonly items: HTMLElement[];
}

export interface LiftTarget {
  readonly el: HTMLElement;
  readonly say: string;
}

export interface LiftDragOptions {
  readonly item: HTMLElement;
  readonly box?: HTMLElement;
  readonly items?: () => HTMLElement[];
  readonly lists?: () => LiftList[];
  readonly scroller?: HTMLElement | null;
  readonly name?: string;
  readonly targets?: () => LiftTarget[];
  readonly freeze?: () => void;
  readonly thaw?: () => void;
  readonly slot?: (slot: HTMLElement, item: HTMLElement) => void;
  readonly drop?: (index: number, listIndex: number) => void;
  readonly dropOn?: (target: HTMLElement) => void;
  readonly click?: () => void;
  readonly lifetime: Lifetime;
  readonly container?: HTMLElement | null;
}

export interface EdgeSnapCandidate {
  readonly h: number;
  readonly say: string;
  readonly mode?: string;
}

export interface EdgeDragOptions {
  readonly el: HTMLElement;
  readonly min: number;
  readonly max?: number;
  readonly cands: readonly EdgeSnapCandidate[];
  readonly apply: (height: number) => void;
  readonly guide: (y: number | null, say: string) => void;
  readonly done: (height: number, snap: EdgeSnapCandidate | null) => void;
  readonly cancel: () => void;
  readonly lifetime: Lifetime;
  readonly container?: HTMLElement | null;
}

interface InternalList {
  readonly box: HTMLElement;
  readonly home: number;
  readonly items: HTMLElement[];
}

interface LiftSession {
  readonly o: LiftDragOptions;
  readonly root: HTMLElement;
  readonly item: HTMLElement;
  readonly lists: InternalList[];
  readonly every: HTMLElement[];
  readonly lift: HTMLElement;
  readonly slot: HTMLElement;
  readonly li0: number;
  readonly i0: number;
  li: number;
  s: number;
  readonly h0: number;
  readonly H: number;
  readonly gy: number;
  readonly gx: number;
  readonly px0: number;
  readonly left0: number;
  readonly w: number;
  x: number;
  y: number;
  tx: number;
  ty: number;
  cx: number;
  cy: number;
  rot: number;
  raf: number;
  hot: LiftTarget | null;
  edge: number;
}

let lifting: LiftSession | null = null;

/// Chiusure dei gesti in corso per ogni `Lifetime`: un solo gancio per vita,
/// perché `Lifetime` non toglie i singoli smontaggi e i gesti finiti non devono
/// accumularvisi.
const activeGestures = new WeakMap<Lifetime, Set<() => void>>();

function registerGesture(lifetime: Lifetime, abort: () => void): () => void {
  let set = activeGestures.get(lifetime);
  if (!set) {
    const owned = new Set<() => void>();
    set = owned;
    activeGestures.set(lifetime, owned);
    lifetime.add(() => {
      activeGestures.delete(lifetime);
      const pending = [...owned];
      owned.clear();
      for (const fn of pending) fn();
    });
  }
  set.add(abort);
  const group = set;
  return () => {
    group.delete(abort);
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function appRoot(explicit?: HTMLElement | null): HTMLElement {
  return explicit ?? document.getElementById("app") ?? document.body;
}

function onAnimFinish(anim: Animation | null | undefined, fn: () => void): void {
  if (!anim) {
    fn();
    return;
  }
  anim.finished.then(fn, fn);
}

export function liftRects(els: readonly HTMLElement[]): Map<HTMLElement, DOMRect> {
  return new Map(els.map((el) => [el, el.getBoundingClientRect()]));
}

export function liftFlip(
  els: readonly HTMLElement[],
  before: ReadonlyMap<HTMLElement, DOMRect>,
  ms: number,
  ease: string,
): void {
  for (const el of els) {
    const a = before.get(el);
    if (typeof el.getAnimations === "function") {
      for (const anim of el.getAnimations()) {
        if (anim.id === "lift") anim.cancel();
      }
    }
    if (!a || reducedMotion()) continue;
    const b = el.getBoundingClientRect();
    const dx = a.left - b.left;
    const dy = a.top - b.top;
    if ((Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) && typeof el.animate === "function") {
      el.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: "none" }], {
        duration: ms,
        easing: ease,
        id: "lift",
      });
    }
  }
}

function liftPlace(d: LiftSession): void {
  const L = d.lists[d.li]!;
  const n = L.items.length;
  if (d.s < n) L.items[d.s]!.before(d.slot);
  else if (n > 0) L.items[n - 1]!.after(d.slot);
  else L.box.prepend(d.slot);
}

function liftStart(o: LiftDragOptions, px: number, py: number): LiftSession {
  const root = appRoot(o.container);
  const item = o.item;
  const A = root.getBoundingClientRect();
  const rawLists: LiftList[] = o.lists
    ? o.lists()
    : [{ box: o.box ?? item.parentElement!, items: o.items ? o.items() : [] }];
  const lists: InternalList[] = rawLists.map((l) => ({
    box: l.box,
    home: l.items.indexOf(item),
    items: l.items.filter((x) => x !== item),
  }));
  const li0 = Math.max(0, lists.findIndex((l) => l.home >= 0));
  const i0 = Math.max(0, lists[li0]?.home ?? 0);
  const every = lists.flatMap((l) => l.items);

  closeTooltip();
  closeContextMenu();
  o.freeze?.();

  const r = item.getBoundingClientRect();
  const h0 = r.height;
  const H = Math.min(h0, LIFT.H);
  const before = liftRects(every);
  const bg = getComputedStyle(item).backgroundColor;

  const lift = document.createElement("div");
  lift.className = h0 > H ? "fub-lift clip" : "fub-lift";

  const content = document.createElement("div");
  content.className = "fub-lift-c";

  const tags = document.createElement("span");
  tags.className = "fub-lift-tags";
  if (h0 > H && o.name) {
    const more = document.createElement("span");
    more.className = "more";
    more.textContent = o.name;
    tags.append(more);
  }
  const to = document.createElement("span");
  to.className = "to";
  to.hidden = true;
  tags.append(to);
  lift.append(content, tags);

  const clone = item.cloneNode(true) as HTMLElement;
  clone.removeAttribute("id");
  for (const n of clone.querySelectorAll("[id]")) n.removeAttribute("id");
  clone.inert = true;
  clone.classList.add("fub-held");
  clone.style.margin = "0";
  clone.style.width = "100%";
  clone.style.height = `${h0}px`;
  clone.style.flex = "none";
  if (bg) clone.style.background = bg;
  content.append(clone);

  const gy = clamp(py - r.top, 12, Math.max(12, H - 12));
  const fs = r.width > 0 ? Math.min(0.86, 250 / r.width) : 0.86;
  if (bg) lift.style.setProperty("--lift-bg", bg);
  lift.style.setProperty("--fs", fs.toFixed(3));
  lift.style.width = `${r.width}px`;
  lift.style.height = `${h0}px`;
  lift.style.transform = `translate(${r.left - A.left}px,${r.top - A.top}px)`;
  lift.style.transformOrigin = `${clamp(px - r.left, 0, r.width)}px ${gy}px`;

  const slot = document.createElement("div");
  slot.className = "fub-slot home";
  slot.style.height = `${H}px`;
  o.slot?.(slot, item);
  item.before(slot);
  item.classList.add("fub-lifted");
  root.append(lift);
  root.dataset.lifting = "";

  const d: LiftSession = {
    o,
    root,
    item,
    lists,
    every,
    lift,
    slot,
    li0,
    i0,
    li: li0,
    s: i0,
    h0,
    H,
    gy,
    gx: px - r.left,
    px0: px,
    left0: r.left,
    w: r.width,
    x: px,
    y: py,
    tx: r.left - A.left,
    ty: r.top - A.top,
    cx: r.left - A.left,
    cy: r.top - A.top,
    rot: 0,
    raf: 0,
    hot: null,
    edge: 0,
  };

  void lift.getBoundingClientRect();
  lift.style.height = `${H}px`;
  lift.classList.add("up");
  liftFlip(every, before, LIFT.ms, LIFT.ease);
  if (!reducedMotion() && typeof requestAnimationFrame === "function") {
    d.raf = requestAnimationFrame(() => liftFrame(d));
  }
  return d;
}

function liftTo(d: LiftSession, x: number, y: number): void {
  d.x = x;
  d.y = y;
  const o = d.o;
  const A = d.root.getBoundingClientRect();
  const many = d.lists.length > 1;
  const boxes = d.lists.map((l) => l.box.getBoundingClientRect());
  const sr = (o.scroller ?? d.lists[0]!.box).getBoundingClientRect();

  let hot: LiftTarget | null = null;
  for (const tgt of o.targets ? o.targets() : []) {
    const q = tgt.el.getBoundingClientRect();
    if (x >= q.left && x <= q.right && y >= q.top && y <= q.bottom) {
      hot = tgt;
      break;
    }
  }
  if ((d.hot?.el ?? null) !== (hot?.el ?? null)) {
    d.hot?.el.classList.remove("drop");
    hot?.el.classList.add("drop");
  }
  d.hot = hot;

  const minLeft = Math.min(...boxes.map((b) => b.left));
  const maxRight = Math.max(...boxes.map((b) => b.right));
  const out = Boolean(hot) || x < minLeft - 90 || x > maxRight + 90;
  d.lift.classList.toggle("free", out);

  let left = out ? x + 14 : many ? x - d.gx : d.left0 + clamp((x - d.px0) * 0.3, -28, 28);
  let top = out ? y + 16 : clamp(y - d.gy, sr.top + 4, Math.max(sr.top + 4, sr.bottom - d.H - 4));
  const li0 = d.li;
  const s0 = d.s;
  const mid = (el: HTMLElement): number => el.offsetTop + el.offsetHeight / 2;

  if (out) {
    d.li = d.li0;
    d.s = d.i0;
  } else {
    let li = d.li;
    if (many) {
      const cx = left + d.w / 2;
      const cy = top + d.H / 2;
      let best = Infinity;
      boxes.forEach((b, k) => {
        const dx = cx < b.left ? b.left - cx : cx > b.right ? cx - b.right : 0;
        const dy = cy < b.top ? b.top - cy : cy > b.bottom ? cy - b.bottom : 0;
        const dist = dx * 4 + dy;
        if (dist < best) {
          best = dist;
          li = k;
        }
      });
    }
    const it = d.lists[li]!.items;
    const n = it.length;
    const yc = top + d.H / 2 - boxes[li]!.top;
    if (li !== d.li) {
      d.li = li;
      d.s = 0;
      while (d.s < n && yc > mid(it[d.s]!)) d.s += 1;
    } else {
      for (;;) {
        if (d.s < n && yc > mid(it[d.s]!)) d.s += 1;
        else if (d.s > 0 && yc < mid(it[d.s - 1]!)) d.s -= 1;
        else break;
      }
    }
  }

  if (d.li !== li0 || d.s !== s0) {
    const before = liftRects(d.every);
    liftPlace(d);
    liftFlip(d.every, before, LIFT.ms, LIFT.ease);
  }
  d.slot.classList.toggle("home", d.li === d.li0 && d.s === d.i0);
  const to = d.lift.querySelector<HTMLElement>(".to");
  if (to) {
    to.hidden = !hot;
    if (hot) to.textContent = hot.say;
  }
  if (!out) {
    const br = d.lists[d.li]!.box.getBoundingClientRect();
    const gap = br.top + d.slot.offsetTop - top;
    if (Math.abs(gap) < 36) top += gap * 0.42 * (1 - (gap / 36) ** 2);
    if (many) {
      const gl = br.left + d.slot.offsetLeft - left;
      if (Math.abs(gl) < 36) left += gl * 0.42 * (1 - (gl / 36) ** 2);
    }
  }
  d.tx = left - A.left;
  d.ty = top - A.top;
  if (reducedMotion()) {
    d.cx = d.tx;
    d.cy = d.ty;
    d.lift.style.transform = `translate(${d.cx}px,${d.cy}px)`;
  }
}

function liftFrame(d: LiftSession): void {
  const sc = d.o.scroller;
  if (sc && !d.lift.classList.contains("free")) {
    const sr = sc.getBoundingClientRect();
    const e = 72;
    let v = 0;
    if (d.y < sr.top + e) v = -(Math.min(1, (sr.top + e - d.y) / e) ** 2) * 13;
    else if (d.y > sr.bottom - e) v = Math.min(1, (d.y - (sr.bottom - e)) / e) ** 2 * 13;
    d.edge = v ? Math.min(1, d.edge + 0.04) : 0;
    v *= d.edge;
    if (v) {
      const st = sc.scrollTop;
      sc.scrollTop = st + v;
      if (sc.scrollTop !== st) liftTo(d, d.x, d.y);
    }
  }
  const vx = d.tx - d.cx;
  d.cx += vx * 0.5;
  d.cy += (d.ty - d.cy) * 0.72;
  d.rot += (clamp(vx * 0.045, -1.1, 1.1) - d.rot) * 0.18;
  d.lift.style.transform = `translate(${d.cx.toFixed(2)}px,${d.cy.toFixed(2)}px) rotate(${d.rot.toFixed(3)}deg)`;
  d.raf = requestAnimationFrame(() => liftFrame(d));
}

function liftEnd(d: LiftSession, cancel: boolean, immediate = false): void {
  if (typeof cancelAnimationFrame === "function" && d.raf) cancelAnimationFrame(d.raf);
  lifting = null;
  delete d.root.dataset.lifting;
  const o = d.o;
  const hot = cancel ? null : d.hot;
  d.hot?.el.classList.remove("drop");

  const liftC = d.lift.querySelector<HTMLElement>(".fub-lift-c");
  const lr = immediate ? null : (liftC ?? d.lift).getBoundingClientRect();
  const before = immediate ? null : liftRects(d.every);

  if (hot) {
    const q = hot.el.getBoundingClientRect();
    const A = d.root.getBoundingClientRect();
    if (!reducedMotion() && typeof d.lift.animate === "function") {
      const anim = d.lift.animate(
        [
          { opacity: 1 },
          {
            opacity: 0,
            transform: `translate(${q.left + q.width / 2 - A.left - d.w * 0.15}px,${q.top + q.height / 2 - A.top - 10}px) scale(0.3)`,
          },
        ],
        { duration: 180, easing: "cubic-bezier(0.4, 0, 1, 1)", fill: "forwards" },
      );
      onAnimFinish(anim, () => d.lift.remove());
    } else {
      d.lift.remove();
    }
    d.slot.replaceWith(d.item);
    d.item.classList.remove("fub-lifted");
    o.thaw?.();
    o.dropOn?.(hot.el);
    return;
  }

  if (cancel) {
    d.li = d.li0;
    d.s = d.i0;
    liftPlace(d);
  }
  d.slot.replaceWith(d.item);
  d.item.classList.remove("fub-lifted");
  o.thaw?.();
  d.lift.remove();

  if (!cancel && (d.li !== d.li0 || d.s !== d.i0)) {
    o.drop?.(d.s, d.li);
  }
  // Nello smontaggio non c'è posa da attendere: il DOM resta subito pulito.
  if (immediate || reducedMotion() || !before || !lr) return;

  liftFlip(d.every, before, LIFT.landMs, LIFT.land);
  if (typeof d.item.animate === "function") {
    const br = d.item.getBoundingClientRect();
    const cut = Math.max(0, br.height - d.H);
    d.item.style.zIndex = "5";
    const anim = d.item.animate(
      [
        {
          transform: `translate(${lr.left - br.left}px,${lr.top - br.top}px) scale(1.015)`,
          clipPath: `inset(-30px -30px ${cut}px -30px round 10px)`,
        },
        {
          transform: "none",
          clipPath: "inset(-30px -30px 0px -30px round 10px)",
        },
      ],
      { duration: LIFT.landMs, easing: LIFT.land, id: "lift" },
    );
    onAnimFinish(anim, () => {
      d.item.style.zIndex = "";
    });
  }
}

/// Avvia un gesto di sollevamento dal `pointerdown` sulla maniglia (`lift.js` 16–25).
export function liftDrag(e: PointerEvent, o: LiftDragOptions): void {
  if (e.button !== 0 || lifting || o.lifetime.closed) return;
  const pointerId = e.pointerId;
  const sx = e.clientX;
  const sy = e.clientY;
  let d: LiftSession | null = null;
  let ended = false;
  const dragLife = openLifetime();

  const stop = (teardown: boolean): void => {
    if (ended) return;
    ended = true;
    unbind();
    dragLife.close();
    if (d) liftEnd(d, true, teardown);
  };
  const unbind = registerGesture(o.lifetime, () => stop(true));

  const move = (ev: PointerEvent): void => {
    if (ev.pointerId !== pointerId) return;
    if (!d) {
      if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return;
      // Intanto un altro dito ha già sollevato: se ne porta uno solo alla volta.
      if (lifting) {
        stop(false);
        return;
      }
      d = lifting = liftStart(o, sx, sy);
    }
    liftTo(d, ev.clientX, ev.clientY);
  };
  const key = (ev: KeyboardEvent): void => {
    if (ev.key !== "Escape") return;
    // Esc si consuma solo quando il sollevamento è davvero cominciato.
    if (d) {
      ev.preventDefault();
      ev.stopPropagation();
    }
    stop(false);
  };
  const up = (ev: PointerEvent): void => {
    if (ev.pointerId !== pointerId || ended) return;
    ended = true;
    unbind();
    dragLife.close();
    if (d) liftEnd(d, false);
    else o.click?.();
  };
  const cancelPointer = (ev: PointerEvent): void => {
    if (ev.pointerId !== pointerId) return;
    stop(false);
  };
  const blur = (): void => stop(false);

  dragLife.listen(window, "pointermove", move);
  dragLife.listen(window, "pointerup", up);
  dragLife.listen(window, "pointercancel", cancelPointer);
  dragLife.listen(window, "keydown", key, { capture: true });
  dragLife.listen(window, "blur", blur);
}

/// Spostamento da tastiera con FLIP dei vicini (`lift.js` 119–123).
export function liftStep(items: readonly HTMLElement[], change: () => void): void {
  const before = liftRects(items);
  change();
  liftFlip(items, before, LIFT.ms, LIFT.ease);
}

/// Ridimensionamento del bordo in basso con calamita sulle guide (`lift.js` 126–137).
export function edgeDrag(e: PointerEvent, o: EdgeDragOptions): void {
  if (o.lifetime.closed) return;
  const pointerId = e.pointerId;
  const root = appRoot(o.container);
  const y0 = e.clientY;
  const h0 = o.el.offsetHeight || Math.round(o.el.getBoundingClientRect().height);
  const maxH = o.max ?? 1600;
  let snap: EdgeSnapCandidate | null = null;
  let now = h0;
  // Un clic senza muovere non è un ridimensionamento: `done` e `cancel` non si chiamano.
  let moved = false;
  let ended = false;

  o.el.dataset.sizing = "";
  root.dataset.resizing = "b";
  closeTooltip();

  const dragLife = openLifetime();
  const finish = (cancelled: boolean): void => {
    if (ended) return;
    ended = true;
    unbind();
    dragLife.close();
    delete o.el.dataset.sizing;
    delete root.dataset.resizing;
    o.guide(null, "");
    if (!moved) return;
    if (cancelled) o.cancel();
    else o.done(now, snap);
  };
  const unbind = registerGesture(o.lifetime, () => finish(true));

  const mv = (ev: PointerEvent): void => {
    if (ev.pointerId !== pointerId) return;
    if (!moved && ev.clientY === y0) return;
    moved = true;
    let h = clamp(h0 + ev.clientY - y0, o.min, maxH);
    snap = null;
    if (!ev.altKey) {
      for (const c of o.cands) {
        if (c.h >= o.min && Math.abs(c.h - h) <= 7 && (!snap || Math.abs(c.h - h) < Math.abs(snap.h - h))) {
          snap = c;
        }
      }
    }
    if (snap) h = snap.h;
    now = Math.round(h);
    o.apply(now);
    o.guide(snap ? o.el.getBoundingClientRect().bottom : null, snap ? snap.say : "");
  };
  const up = (ev: PointerEvent): void => {
    if (ev.pointerId !== pointerId) return;
    finish(false);
  };
  const cancelPointer = (ev: PointerEvent): void => {
    if (ev.pointerId !== pointerId) return;
    finish(true);
  };
  const key = (ev: KeyboardEvent): void => {
    if (ev.key !== "Escape") return;
    // Esc si consuma solo se il bordo si è davvero spostato.
    if (moved) {
      ev.preventDefault();
      ev.stopPropagation();
    }
    finish(true);
  };
  const blur = (): void => finish(true);

  dragLife.listen(window, "pointermove", mv);
  dragLife.listen(window, "pointerup", up);
  dragLife.listen(window, "pointercancel", cancelPointer);
  dragLife.listen(window, "keydown", key, { capture: true });
  dragLife.listen(window, "blur", blur);
}

/// La maniglia con i due occhi che si chiudono quando si afferra (`lift.js` 139).
export function gripEyes(): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("class", "grip-eyes desk-grip-eyes");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", "16");
  svg.setAttribute("height", "16");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const open = document.createElementNS(ns, "path");
  open.setAttribute("class", "open");
  open.setAttribute("d", "M4.8 8h.01M11.2 8h.01");
  const held = document.createElementNS(ns, "path");
  held.setAttribute("class", "held");
  held.setAttribute("d", "M3 7.4q1.7 1.6 3.4 0M9.6 7.4q1.7 1.6 3.4 0");
  svg.append(open, held);
  return svg;
}
