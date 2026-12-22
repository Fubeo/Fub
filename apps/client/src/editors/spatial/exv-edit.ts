// La Modifica dei disegni di Excalidraw: gli strumenti dell'astuccio, la scelta,
// i gesti sulla tela e la cronologia dei passi, come `obs-exv.js` del
// simulatore (righe 100-130 e 270-563).
//
// Un gesto cambia gli elementi del file sul posto (la tela si ridisegna a ogni
// movimento); al rilascio il file si riscrive con `exvWrite`, che tocca solo la
// scena e le sezioni dei testi, e la superficie lo manda al documento. I campi
// che Fub non conosce restano com'erano. Un gesto annullato a metà (Esc, il
// puntatore perso) rilegge la scena dal file, che non è ancora cambiato.
//
// Diverso dal simulatore, di proposito: la cronologia è del riquadro (una per
// superficie, come vuole ADR 0252 per gli editor), non una sola per file; un
// cambiamento che arriva da un altro riquadro non diventa un passo qui.

import { t } from "../../i18n/strings";
import type { FloatingBarInsets } from "../../kit/floating-bar/types";
import type { MenuItem } from "../../ui/menu";
import {
  absPts,
  bindArrow,
  byId,
  cloneEls,
  corners,
  deleteEls,
  EXV_BINDS,
  EXV_BOX,
  fitText,
  hitEl,
  ink,
  innerOf,
  measure,
  newElement,
  newId,
  r2,
  rebind,
  reorderKeys,
  setPts,
  snapArrow,
  topOf,
  touch,
  unbindArrow,
  type ById,
} from "./exv-geom";
import { EXV_DEFAULT_STYLE, type ExvStyleState, type ExvSurfaceHost, type ExvToolId } from "./exv-host";
import { center, col, exvBounds, family, num, type Pt } from "./exv-render";
import { typedFile, typedValue, writeTyped, type ExvTyping } from "./exv-typed";
import { exvWrite, type ExvCodec, type ExvElement, type ExvFile } from "./exv-scene";

/** Ciò che la superficie dà alla Modifica: il file, la camera, la tela. */
export interface ExvEditIO {
  /** Il file letto, i cui elementi la Modifica cambia sul posto. */
  file(): ExvFile | null;
  /** Il testo del file com'è adesso nel documento. */
  text(): string;
  /** Scrive il file nuovo: la superficie lo rilegge e lo manda al documento. */
  write(next: string, origin: "input" | "undo" | "redo"): void;
  /** Il testo che si batte è cambiato (`true`), o non c'è più: il documento non l'ha ancora. */
  held?(on: boolean): void;
  /** Il tratto a mano (`draw.excalidraw-stroke`): il campo del testo prende la sua famiglia. Senza, a mano. */
  hand?(): boolean;
  /** Rilegge la scena dal testo, per annullare un gesto a metà. */
  reload(): void;
  /** Ridisegna la tela e la sovrapposizione dagli elementi come sono ora. */
  repaint(): void;
  /** Ridisegna solo la sovrapposizione (scelta, banda, maniglie). */
  overlay(): void;
  /** Dallo schermo (coordinate del client) al mondo del disegno, e indietro. */
  world(clientX: number, clientY: number): Pt;
  screen(p: Pt): Pt;
  /** Lo zoom della camera. */
  scale(): number;
  setZoom(value: number | "fit"): void;
  /** La modalità del riquadro e se il documento si può scrivere. */
  mode(): "draw" | "read" | "source";
  writable(): boolean;
  splitOpen(): boolean;
  toggleSplit(): void;
  /** Dice una cosa nella barra per un momento («Annullato: …»). */
  say(text: string): void;
  /** La tela che riceve i gesti. */
  readonly stage: HTMLElement;
  readonly codec?: ExvCodec;
  /** Gli elementi nascosti alla vista dai Livelli: non si prendono né si agganciano. */
  hidden?(): ReadonlySet<string>;
}

/** Ciò che i riquadri Livelli, Design e Cronologia chiedono alla Modifica (`obs-exv-side.js`). */
export interface ExvEditSide {
  /** Si disegna: Modifica, documento scrivibile, file che si sa riscrivere. */
  editable(): boolean;
  selection(): readonly string[];
  select(ids: readonly string[]): void;
  /** La scelta più i testi delle forme e ciò che sta nelle cornici. */
  moveSet(ids: readonly string[]): Set<string>;
  /** Scrive un passo; `join` unisce i ritocchi dello stesso campo. */
  commit(label: string, changed: ReadonlyArray<ExvElement | undefined>, join?: string | null): boolean;
  /** Elimina gli elementi (Canc su una riga dei Livelli). */
  remove(ids: readonly string[]): void;
  /** I passi fatti e quelli disfatti, dal più vecchio. */
  history(): { readonly undo: readonly Step[]; readonly redo: readonly Step[] };
  /** Salta a un passo della Cronologia (`r<j>`, `u<i>`, `o`) con una scrittura sola. */
  goTo(key: string): void;
}

interface Step {
  label: string;
  at: number;
  b: string;
  a: string;
  join: string | null;
}

export interface ExvEditor {
  readonly host: ExvSurfaceHost;
  /** Il puntatore premuto sulla tela in Modifica: `true` se è un gesto suo. */
  pointerDown(event: PointerEvent): boolean;
  /** Un tasto in Modifica (Canc, Esc, Ctrl Z, Ctrl A): `true` se l'ha usato. */
  keyDown(event: KeyboardEvent): boolean;
  /** La sovrapposizione in coordinate dello schermo. */
  overlayHtml(): string;
  /** Gli elementi che la gomma sta per togliere, disegnati spenti. */
  fading(): ReadonlySet<string>;
  /** Il testo che si sta battendo: la tela non lo disegna, lo mostra il riquadro. */
  typing(): string | null;
  /** Il file col testo che si sta battendo dentro, per la bozza; `null` se non si batte niente. */
  typedText(): string | null;
  /** Chiude il testo che si sta battendo e lo scrive. */
  settle(): void;
  /** Il doppio clic in Modifica: scrive dove si clicca, o dentro la forma. */
  doubleClick(event: MouseEvent): boolean;
  /** La camera si è mossa: il riquadro del testo la segue. */
  reposition(): void;
  /** Ciò che la barra dice della scelta, quando non sta dicendo altro. */
  what(): string;
  /** Il file è cambiato da fuori (Sorgente, un altro riquadro): la scelta si ripulisce. */
  synced(): void;
  /** Un gesto a metà si annulla (la modalità cambia, il riquadro si chiude). */
  cancel(): void;
  /** Il tasto destro in Modifica: sceglie ciò che sta sotto e dà le voci del menu (`exvMenu`);
   *  `null` se il disegno non si modifica. Senza evento, il menu da tastiera sulla scelta. */
  menu(event: MouseEvent | null): { title: string; items: MenuItem[]; bounds: [number, number, number, number] | null } | null;
  /** I confini della scelta, per «Inquadra la scelta» (Maiusc 2). */
  selectionBounds(): [number, number, number, number] | null;
  /** Le porte dei riquadri laterali. */
  readonly side: ExvEditSide;
}

const LIVE_TOOLS: ReadonlySet<ExvToolId> = new Set(["select", "hand", "rectangle", "diamond", "ellipse", "arrow", "line", "freedraw", "text", "eraser"]);
const JOIN_WAIT = 1200;
const NONE: ReadonlySet<string> = new Set();
const MAX_STEPS = 200;

const STYLE_FIELDS: ReadonlyArray<[keyof ExvStyleState, string]> = [
  ["stroke", "strokeColor"],
  ["bg", "backgroundColor"],
  ["fill", "fillStyle"],
  ["strokeWidth", "strokeWidth"],
  ["strokeStyle", "strokeStyle"],
  ["roughness", "roughness"],
  ["opacity", "opacity"],
  ["fontSize", "fontSize"],
  ["fontFamily", "fontFamily"],
  ["align", "textAlign"],
  ["startArrowhead", "startArrowhead"],
  ["endArrowhead", "endArrowhead"],
];

/** Una maniglia: un punto di una linea (`pt`) o un angolo, un lato della scelta (`h`). */
type Handle = { pt: number; X: number; Y: number } | { h: string; X: number; Y: number };

/** Il tipo di un elemento, detto a parole (`exvKindOf`). */
export const exvKindName = (e: ExvElement): string => (KIND[e.type] ? t(KIND[e.type]) : e.type);

/** Il nome di un elemento nella barra e nei passi (`exvName`). */
export function exvName(e: ExvElement, by: ById): string {
  const clean = (s: unknown): string => String(s ?? "").replace(/\s+/g, " ").trim();
  if (e.type === "text") return clean(e.originalText ?? e.text) || t("exv.kind.empty-text");
  const inner = innerOf(by, e)[0];
  if (inner) return clean(inner.originalText ?? inner.text);
  if (typeof e["name"] === "string" && e["name"]) return e["name"];
  return exvKindName(e);
}
const KIND: Readonly<Record<string, Parameters<typeof t>[0]>> = {
  rectangle: "exv.kind.rectangle",
  diamond: "exv.kind.diamond",
  ellipse: "exv.kind.ellipse",
  arrow: "exv.kind.arrow",
  line: "exv.kind.line",
  freedraw: "exv.kind.freedraw",
  text: "exv.kind.text",
  image: "exv.image",
  frame: "exv.frame",
  magicframe: "exv.frame",
  embeddable: "exv.embed",
  iframe: "exv.embed",
};
const ART: Readonly<Record<string, Parameters<typeof t>[0]>> = {
  rectangle: "exv.art.rectangle",
  diamond: "exv.art.diamond",
  ellipse: "exv.art.ellipse",
  arrow: "exv.art.arrow",
  line: "exv.art.line",
  freedraw: "exv.art.freedraw",
};

export interface ExvEditorOptions {
  readonly isCard?: boolean;
  /** L'ora dei campi `updated`; i test la fissano. */
  readonly now?: () => number;
  readonly random?: () => number;
}

/** Ciò che si è copiato: vale per tutti i disegni aperti, come nel simulatore (`EX_HAND.copied`). */
let clip: ExvElement[] | null = null;
/** Lo stile copiato con Ctrl Alt C (`EX_HAND.styleCopy`): vale fra tutti i disegni aperti. */
let styleClip: Record<string, unknown> | null = null;
/** Quali campi di stile valgono per un tipo di elemento (`exvFits`). */
export function fitsStyle(type: string, field: string): boolean {
  const box = EXV_BOX.has(type);
  const lin = type === "arrow" || type === "line";
  if (field === "strokeColor" || field === "opacity") return true;
  if (field === "backgroundColor" || field === "fillStyle") return box || type === "line";
  if (field === "strokeWidth" || field === "strokeStyle" || field === "roughness") return box || lin || (field === "strokeWidth" && type === "freedraw");
  if (field === "startArrowhead" || field === "endArrowhead") return type === "arrow";
  if (field === "fontSize" || field === "fontFamily" || field === "textAlign") return type === "text";
  return false;
}

export function createExvEditor(io: ExvEditIO, options: ExvEditorOptions = {}): ExvEditor {
  const now = options.now ?? Date.now;
  const random = options.random ?? Math.random;
  const listeners = new Set<() => void>();
  let tool: ExvToolId = "select";
  let locked = false;
  let style: ExvStyleState = { ...EXV_DEFAULT_STYLE };
  let sel: string[] = [];
  let hover: string | null = null;
  let band: [Pt, Pt] | null = null;
  let bindHi: string | null = null;
  let erasing: Set<string> | null = null;
  let drag: { stop(cancel: boolean): void } | null = null;
  let space = false;
  const undo: Step[] = [];
  const redo: Step[] = [];

  const notify = (): void => {
    for (const fn of [...listeners]) fn();
  };
  const scene = (): ExvElement[] | null => {
    const f = io.file();
    return f?.ok ? f.scene.elements : null;
  };
  const by = (): ById => byId(scene() ?? []);
  const live = (): ExvElement[] => (scene() ?? []).filter((e) => !e.isDeleted);
  const hiddenNow = (): ReadonlySet<string> => io.hidden?.() ?? NONE;
  /** Si disegna se il riquadro è in Modifica, il documento si scrive e il file si sa riscrivere. */
  const editable = (): boolean => {
    const f = io.file();
    return io.mode() === "draw" && io.writable() && f !== null && f.ok && !f.legacy && (!f.compressed || io.codec !== undefined);
  };
  const selEls = (m: ById = by()): ExvElement[] => sel.map((k) => m.get(k)).filter((e): e is ExvElement => e !== undefined && !e.isDeleted);
  const whatOf = (els: readonly ExvElement[], m: ById): string =>
    els.length === 1 ? `«${exvName(els[0], m)}»` : t("exv.what.many", { n: els.length });

  const select = (ids: readonly string[]): void => {
    const m = by();
    const next = [...new Set(ids)].filter((k) => m.get(k) && !m.get(k)!.isDeleted);
    if (next.join() === sel.join()) return;
    sel = next;
    io.overlay();
    notify();
  };

  // ——— scrivere un passo: versione, nonce e data degli elementi toccati, poi il file ———
  const commit = (label: string, changed: ReadonlyArray<ExvElement | undefined>, join: string | null = null): boolean => {
    const f = io.file();
    const set = new Set(changed.filter((e): e is ExvElement => e !== undefined));
    if (!set.size || !f?.ok) return false;
    const at = now();
    for (const e of set) touch(e, at);
    const before = io.text();
    const after = exvWrite(f, f.scene, io.codec);
    if (after === before) return false;
    const last = undo[undo.length - 1];
    if (join && last && last.join === join && at - last.at < JOIN_WAIT) {
      last.a = after;
      last.at = at;
      last.label = label;
    } else {
      undo.push({ label, at, b: before, a: after, join });
      if (undo.length > MAX_STEPS) undo.shift();
    }
    redo.length = 0;
    io.write(after, "input");
    sel = sel.filter((k) => by().has(k));
    notify();
    return true;
  };
  const travel = (back: boolean): void => {
    if (typing) return typeDone(true);
    if (drag) drag.stop(true);
    const step = (back ? undo : redo).pop();
    if (!step) return;
    (back ? redo : undo).push(step);
    io.write(back ? step.b : step.a, back ? "undo" : "redo");
    const m = by();
    sel = sel.filter((k) => m.get(k) && !m.get(k)!.isDeleted);
    io.say(t(back ? "exv.act.undone" : "exv.act.redone", { label: step.label }));
    notify();
  };

  /** Un clic nella Cronologia: i passi cambiano pila tutti insieme, il file si scrive una volta (`exvHistGo`). */
  const goTo = (k: string): void => {
    if (typing) return typeDone(true);
    if (drag) drag.stop(true);
    const i = Number(k.slice(1));
    const steps = k === "o" ? -undo.length : k[0] === "u" ? -(undo.length - 1 - i) : redo.length - i;
    if (!steps || !Number.isFinite(steps)) return;
    let h: Step | undefined;
    for (let s = 0; s < Math.abs(steps); s++) {
      const next = (steps > 0 ? redo : undo).pop();
      if (!next) break;
      (steps > 0 ? undo : redo).push(next);
      h = next;
    }
    if (!h) return;
    io.write(steps > 0 ? h.a : h.b, steps > 0 ? "redo" : "undo");
    const m = by();
    sel = sel.filter((q) => m.get(q) && !m.get(q)!.isDeleted);
    const top = undo[undo.length - 1];
    io.say(t("exv.hist.went", { label: top ? top.label : t("exv.hist.origin") }));
    notify();
  };

  // ——— trovare: dall'alto; una forma vuota si prende dal bordo ———
  const tol = (): number => 6 / io.scale();
  const hit = (p: Pt, all = false): string | null => {
    const els = scene() ?? [];
    const m = byId(els);
    for (let i = els.length - 1; i >= 0; i--) {
      const e = els[i];
      if (e.isDeleted || hiddenNow().has(e.id) || (!all && e["locked"] === true)) continue;
      if (!hitEl(e, p, tol())) continue;
      const ring = EXV_BOX.has(e.type) && col(e["backgroundColor"], "transparent") === "transparent" && !innerOf(m, e).length && !sel.includes(e.id);
      if (ring && hitEl(e, p, -tol())) continue;
      return topOf(m, e).id;
    }
    return null;
  };
  /** Un elemento in un gruppo porta con sé il gruppo più esterno. */
  const groupOf = (id: string, m: ById = by()): string[] => {
    const e = m.get(id);
    const ids = Array.isArray(e?.["groupIds"]) ? (e!["groupIds"] as string[]) : [];
    const g = ids.length ? ids[ids.length - 1] : null;
    if (!g) return [id];
    return live()
      .filter((q) => Array.isArray(q["groupIds"]) && (q["groupIds"] as string[]).includes(g) && !(q.type === "text" && q["containerId"]))
      .map((q) => q.id);
  };
  const bindAt = (p: Pt, self: string | null): string | null => {
    const els = scene() ?? [];
    for (let i = els.length - 1; i >= 0; i--) {
      const q = els[i];
      if (q.isDeleted || q.id === self || !EXV_BINDS.has(q.type) || (q.type === "text" && q["containerId"]) || hiddenNow().has(q.id)) continue;
      if (hitEl(q, p, tol() + 8 / io.scale())) return q.id;
    }
    return null;
  };

  // ——— le maniglie: i punti di una linea scelta, o gli angoli e i lati della scelta (`exvHandles`) ———
  const handles = (): Handle[] => {
    if (io.mode() !== "draw" || drag) return [];
    const S = selEls();
    if (!S.length || S.some((q) => q["locked"] === true)) return [];
    const e = S[0];
    if (S.length === 1 && Array.isArray(e["points"]) && e.type !== "freedraw" && (e["points"] as unknown[]).length >= 2) {
      return absPts(e).map((p, i) => {
        const [X, Y] = io.screen(p);
        return { pt: i, X, Y };
      });
    }
    // una forma girata non si stira dagli angoli della sua scatola
    if (S.length === 1 && num(e["angle"])) return [];
    const B = exvBounds(S);
    if (!B) return [];
    const [X0, Y0] = io.screen([B[0], B[1]]);
    const [X1, Y1] = io.screen([B[2], B[3]]);
    const px = Math.max(0, (22 - (X1 - X0)) / 2);
    const py = Math.max(0, (22 - (Y1 - Y0)) / 2);
    const x0 = X0 - px - 4;
    const x1 = X1 + px + 4;
    const y0 = Y0 - py - 4;
    const y1 = Y1 + py + 4;
    const xm = (x0 + x1) / 2;
    const ym = (y0 + y1) / 2;
    const out: Handle[] = [
      { h: "nw", X: x0, Y: y0 },
      { h: "ne", X: x1, Y: y0 },
      { h: "se", X: x1, Y: y1 },
      { h: "sw", X: x0, Y: y1 },
    ];
    if (x1 - x0 > 48) out.push({ h: "n", X: xm, Y: y0 }, { h: "s", X: xm, Y: y1 });
    if (y1 - y0 > 48) out.push({ h: "e", X: x1, Y: ym }, { h: "w", X: x0, Y: ym });
    return out;
  };

  // ——— i gesti ———
  const capture = (event: PointerEvent, move: (ev: PointerEvent) => void, up: (cancel: boolean, ev: PointerEvent | null) => void, kind: string): void => {
    const el = io.stage;
    const pid = event.pointerId;
    try {
      el.setPointerCapture?.(pid);
    } catch {
      /* il puntatore se n'è già andato */
    }
    const mv = (ev: PointerEvent): void => {
      if (ev.pointerId === pid) move(ev);
    };
    const end = (ev: PointerEvent): void => {
      if (ev.pointerId === pid) stop(ev.type === "pointercancel", ev);
    };
    const stop = (cancel: boolean, ev: PointerEvent | null): void => {
      el.removeEventListener("pointermove", mv);
      el.removeEventListener("pointerup", end);
      el.removeEventListener("pointercancel", end);
      try {
        el.releasePointerCapture?.(pid);
      } catch {
        /* già rilasciato */
      }
      drag = null;
      delete el.dataset.drag;
      up(cancel, ev);
    };
    el.addEventListener("pointermove", mv);
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
    el.dataset.drag = kind;
    drag = { stop: (cancel) => stop(cancel, null) };
  };
  const revert = (): void => {
    bindHi = null;
    band = null;
    erasing = null;
    io.reload();
  };
  const at = (ev: MouseEvent): Pt => io.world(ev.clientX, ev.clientY);

  /** Ciò che si muove con la scelta: i testi delle forme e ciò che sta in una cornice. */
  const moveSet = (ids: readonly string[]): Set<string> => {
    const s = new Set(ids);
    for (let pass = 0; pass < 2; pass++) {
      for (const e of live()) {
        const c = e["containerId"];
        const fr = e["frameId"];
        if ((typeof c === "string" && s.has(c)) || (pass === 0 && typeof fr === "string" && s.has(fr))) s.add(e.id);
      }
    }
    return s;
  };

  const move = (event: PointerEvent, onClick: () => void): void => {
    const m = by();
    if (selEls(m).some((q) => q["locked"] === true)) return;
    const S = moveSet(sel);
    const orig = new Map([...S].map((k) => [k, [num(m.get(k)!["x"]), num(m.get(k)!["y"])] as const]));
    const x0 = event.clientX;
    const y0 = event.clientY;
    let moved = false;
    capture(event, (ev) => {
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return;
      moved = true;
      let dx = (ev.clientX - x0) / io.scale();
      let dy = (ev.clientY - y0) / io.scale();
      if (ev.shiftKey) {
        if (Math.abs(dx) > Math.abs(dy)) dy = 0;
        else dx = 0;
      }
      const cur = by();
      for (const [k, [ox, oy]] of orig) {
        const q = cur.get(k)!;
        q["x"] = r2(ox + dx);
        q["y"] = r2(oy + dy);
      }
      rebind(scene()!, cur, S);
      io.repaint();
    }, (cancel) => {
      if (cancel) {
        revert();
        return;
      }
      if (!moved) {
        onClick();
        return;
      }
      const cur = by();
      const ch = [...S].map((k) => cur.get(k)!);
      // una freccia spostata da sola si stacca dalle forme che restano ferme
      for (const q of [...ch]) {
        if (q.type !== "arrow") continue;
        for (const k of ["startBinding", "endBinding"] as const) {
          const b = q[k] as { elementId?: string } | null | undefined;
          if (b?.elementId && !S.has(b.elementId)) {
            const s = cur.get(b.elementId);
            unbindArrow(q, cur, k);
            if (s) ch.push(s);
          }
        }
      }
      const re = rebind(scene()!, cur, S).map((k) => cur.get(k));
      commit(t("exv.act.move", { what: whatOf(selEls(cur), cur) }), [...ch, ...re]);
    }, "move");
  };

  /** Le maniglie: la scelta si stira dal lato opposto; Maiusc tiene le proporzioni, sempre se c'è un testo (`exvResize`). */
  const resize = (event: PointerEvent, h: string): void => {
    const m = by();
    const S = selEls(m);
    const B = exvBounds(S);
    if (!B) return;
    const all = moveSet(sel);
    const orig = new Map([...all].map((k) => [k, JSON.parse(JSON.stringify(m.get(k))) as ExvElement]));
    const ax = h.includes("w") ? B[2] : h.includes("e") ? B[0] : null;
    const ay = h.includes("n") ? B[3] : h.includes("s") ? B[1] : null;
    const texty = S.some((q) => q.type === "text");
    const W = B[2] - B[0] || 1;
    const H = B[3] - B[1] || 1;
    let moved = false;
    capture(event, (ev) => {
      moved = true;
      const [px, py] = at(ev);
      let sx = ax === null ? 1 : (h.includes("w") ? ax - px : px - ax) / W;
      let sy = ay === null ? 1 : (h.includes("n") ? ay - py : py - ay) / H;
      if (ev.shiftKey || texty) {
        if (ax === null) sx = sy;
        else if (ay === null) sy = sx;
        else {
          const k = Math.max(Math.abs(sx), Math.abs(sy));
          sx = Math.sign(sx || 1) * k;
          sy = Math.sign(sy || 1) * k;
        }
      }
      sx = Math.sign(sx || 1) * Math.max(Math.abs(sx), 2 / W);
      sy = Math.sign(sy || 1) * Math.max(Math.abs(sy), 2 / H);
      const mx = (x: number): number => (ax === null ? x : ax + (x - ax) * sx);
      const my = (y: number): number => (ay === null ? y : ay + (y - ay) * sy);
      const cur = by();
      for (const [k, o] of orig) {
        const q = cur.get(k)!;
        const c = q["containerId"];
        if (q.type === "text" && typeof c === "string" && all.has(c)) continue;
        if (Array.isArray(o["points"]) && (o["points"] as unknown[]).length) {
          const ox = num(o["x"]);
          const oy = num(o["y"]);
          setPts(q, (o["points"] as number[][]).map(([qx, qy]) => [mx(ox + qx), my(oy + qy)] as Pt));
          continue;
        }
        const xa = mx(num(o["x"]));
        const xb = mx(num(o["x"]) + num(o["width"]));
        const ya = my(num(o["y"]));
        const yb = my(num(o["y"]) + num(o["height"]));
        q["x"] = r2(Math.min(xa, xb));
        q["y"] = r2(Math.min(ya, yb));
        q["width"] = r2(Math.abs(xb - xa));
        q["height"] = r2(Math.abs(yb - ya));
        if (q.type === "text") q["fontSize"] = r2(Math.max(4, num(o["fontSize"], 20) * Math.abs(sy)));
      }
      for (const k of orig.keys()) {
        const q = cur.get(k)!;
        for (const tx of innerOf(cur, q)) fitText(q, tx);
      }
      rebind(scene()!, cur, all);
      io.repaint();
    }, (cancel) => {
      if (cancel) {
        revert();
        return;
      }
      if (!moved) return;
      const cur = by();
      const re = rebind(scene()!, cur, all).map((k) => cur.get(k));
      commit(t("exv.act.resize", { what: whatOf(S, cur) }), [...[...all].map((k) => cur.get(k)), ...re]);
    }, "resize");
  };

  const bandSelect = (event: PointerEvent, from: Pt): void => {
    const base = event.shiftKey ? sel.slice() : [];
    capture(event, (ev) => {
      const b = at(ev);
      band = [from, b];
      const x0 = Math.min(from[0], b[0]);
      const x1 = Math.max(from[0], b[0]);
      const y0 = Math.min(from[1], b[1]);
      const y1 = Math.max(from[1], b[1]);
      const m = by();
      const ids: string[] = [];
      for (const q of live()) {
        if (q["locked"] === true || hiddenNow().has(q.id) || (q.type === "text" && q["containerId"])) continue;
        const B = exvBounds([q]);
        if (B && B[0] >= x0 && B[2] <= x1 && B[1] >= y0 && B[3] <= y1) ids.push(...groupOf(q.id, m));
      }
      sel = [...new Set([...base, ...ids])];
      io.overlay();
    }, () => {
      band = null;
      io.overlay();
      notify();
    }, "band");
  };

  const pointDrag = (event: PointerEvent, i: number): void => {
    const a = selEls()[0];
    const P0 = absPts(a);
    const end = i === 0 ? "startBinding" : i === P0.length - 1 ? "endBinding" : null;
    capture(event, (ev) => {
      const p = at(ev);
      const P = P0.map((q) => [q[0], q[1]] as [number, number]);
      P[i] = [p[0], p[1]];
      if (ev.shiftKey && P.length > 1) P[i] = [...snap15(P[i === 0 ? 1 : i - 1], p)];
      bindHi = a.type === "arrow" && end ? bindAt(P[i], a.id) : null;
      setPts(a, P);
      io.repaint();
    }, (cancel) => {
      const hi = bindHi;
      bindHi = null;
      if (cancel) {
        revert();
        return;
      }
      const m = by();
      const cur = m.get(a.id)!;
      const ch: Array<ExvElement | undefined> = [cur];
      if (end) {
        const was = cur[end] as { elementId?: string } | null | undefined;
        if (was?.elementId) ch.push(m.get(was.elementId));
        unbindArrow(cur, m, end);
        const target = hi ? m.get(hi) : undefined;
        if (target) {
          bindArrow(cur, target, end);
          ch.push(target);
          snapArrow(cur, m);
        }
      }
      commit(t("exv.act.point", { what: whatOf([cur], m) }), ch);
    }, "point");
  };

  const create = (event: PointerEvent, from: Pt, T: ExvToolId): void => {
    const lin = T === "arrow" || T === "line";
    const x0 = event.clientX;
    const y0 = event.clientY;
    const start = T === "arrow" ? bindAt(from, null) : null;
    let q: ExvElement | null = null;
    capture(event, (ev) => {
      if (!q && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return;
      const p = at(ev);
      if (!q) {
        q = newElement(T, from[0], from[1], scene()!, style, now(), random);
        scene()!.push(q);
        sel = [];
      }
      if (lin) {
        const b = ev.shiftKey ? snap15(from, p) : p;
        setPts(q, [from, b]);
        bindHi = T === "arrow" ? bindAt(b, q.id) : null;
      } else {
        let w = p[0] - from[0];
        let h = p[1] - from[1];
        if (ev.shiftKey) {
          const s = Math.max(Math.abs(w), Math.abs(h));
          w = Math.sign(w || 1) * s;
          h = Math.sign(h || 1) * s;
        }
        if (ev.altKey) {
          q["x"] = r2(from[0] - Math.abs(w));
          q["y"] = r2(from[1] - Math.abs(h));
          q["width"] = r2(Math.abs(w) * 2);
          q["height"] = r2(Math.abs(h) * 2);
        } else {
          q["x"] = r2(Math.min(from[0], from[0] + w));
          q["y"] = r2(Math.min(from[1], from[1] + h));
          q["width"] = r2(Math.abs(w));
          q["height"] = r2(Math.abs(h));
        }
      }
      io.repaint();
    }, (cancel) => {
      const hi = bindHi;
      bindHi = null;
      if (!q) return;
      if (cancel || (!lin && (num(q["width"]) < 2 || num(q["height"]) < 2))) {
        revert();
        return;
      }
      const m = by();
      const ch: Array<ExvElement | undefined> = [q];
      if (T === "arrow") {
        const s = start ? m.get(start) : undefined;
        if (s) {
          bindArrow(q, s, "startBinding");
          ch.push(s);
        }
        const e = hi && hi !== start ? m.get(hi) : undefined;
        if (e) {
          bindArrow(q, e, "endBinding");
          ch.push(e);
        }
        if (s || e) snapArrow(q, m);
      }
      sel = [q.id];
      commit(t("exv.act.add", { what: t(ART[T] ?? "exv.art.element") }), ch);
      if (!locked) setTool("select");
    }, "create");
  };

  const freehand = (event: PointerEvent, from: Pt): void => {
    const q = newElement("freedraw", from[0], from[1], scene()!, style, now(), random);
    const P: Array<[number, number]> = [[from[0], from[1]]];
    scene()!.push(q);
    sel = [];
    io.repaint();
    capture(event, (ev) => {
      const p = at(ev);
      const l = P[P.length - 1];
      if (Math.hypot(p[0] - l[0], p[1] - l[1]) < 1.5 / io.scale()) return;
      P.push([p[0], p[1]]);
      setPts(q, P);
      q["pressures"] = [];
      io.repaint();
    }, (cancel) => {
      if (cancel) {
        revert();
        return;
      }
      if (P.length === 1) P.push([from[0] + 0.5, from[1] + 0.5]);
      setPts(q, P);
      const pts = q["points"] as number[][];
      q["lastCommittedPoint"] = pts[pts.length - 1];
      commit(t("exv.act.add", { what: t("exv.art.freedraw") }), [q]);
    }, "create");
  };

  const remove = (ids: readonly string[], verb: "exv.act.erase" | "exv.act.delete" | "exv.act.untext" | "exv.act.cut"): void => {
    const els = scene();
    if (!els || !ids.length) return;
    const m = byId(els);
    const what = whatOf(ids.map((k) => m.get(k)).filter((e): e is ExvElement => e !== undefined), m);
    const sig = (q: ExvElement): string => JSON.stringify([q["boundElements"], q["startBinding"], q["endBinding"]]);
    const before = new Map(els.map((q) => [q.id, sig(q)]));
    const gone = deleteEls(els, m, ids);
    const ch = els.filter((q) => gone.has(q.id) || before.get(q.id) !== sig(q));
    sel = sel.filter((k) => !gone.has(k));
    commit(t(verb, { what }), ch);
  };

  // ——— il testo: si batte in un riquadro sopra la tela (`exvTextAt`, `exvTypeOpen`, `exvTypeDone`) ———
  let typing: ExvTyping | null = null;
  const ta = document.createElement("textarea");
  ta.className = "exv-type";
  ta.hidden = true;
  ta.rows = 1;
  ta.spellcheck = false;
  ta.setAttribute("aria-label", t("exv.type.label"));
  io.stage.append(ta);
  const night = (): boolean => io.stage.closest(".exv")?.getAttribute("data-paper") === "notte";
  const place = (): void => {
    if (!typing) return;
    const { t: q, c } = typing;
    const z = io.scale();
    const fs = num(q["fontSize"], 20) * z;
    ta.style.setProperty("--fs", `${fs}px`);
    // Il tratto può cambiare mentre si scrive (dalle Impostazioni, da
    // un'altra finestra): il campo prende la famiglia nuova come la tela.
    ta.dataset.f = family(q["fontFamily"], io.hand?.() ?? true);
    const lines = ta.value.split("\n").length;
    const [mw] = measure(ta.value || " ", num(q["fontSize"], 20), q["fontFamily"]);
    const w = Math.max(mw * z + fs, c ? (num(c["width"]) - 10) * z : fs * 2);
    const h = lines * fs * 1.25 + 4;
    let X: number, Y: number;
    if (c) {
      const [cx, cy] = io.screen([num(c["x"]) + num(c["width"]) / 2, num(c["y"]) + num(c["height"]) / 2]);
      X = cx - w / 2;
      Y = cy - h / 2;
    } else {
      [X, Y] = io.screen([num(q["x"]), num(q["y"])]);
      const tw = num(q["width"]) * z;
      if (q["textAlign"] === "center") X -= (w - tw) / 2;
      else if (q["textAlign"] === "right") X -= w - tw;
    }
    ta.style.left = `${r2(X)}px`;
    ta.style.top = `${r2(Y)}px`;
    ta.style.width = `${r2(w)}px`;
    ta.style.height = `${r2(h)}px`;
  };
  const typeOpen = (q: ExvElement, c: ExvElement | null, isNew: boolean): void => {
    if (typing) typeDone(true);
    if (topOf(by(), c ?? q)["locked"] === true) return;
    const was = String(q["originalText"] ?? q["text"] ?? "");
    typing = { t: q, c, isNew, was, w0: num(q["width"]) };
    ta.value = was;
    ta.hidden = false;
    ta.dataset.f = family(q["fontFamily"], io.hand?.() ?? true);
    ta.style.color = ink(col(q["strokeColor"]), night());
    ta.style.textAlign = typeof q["textAlign"] === "string" ? q["textAlign"] : "left";
    place();
    io.repaint();
    ta.focus({ preventScroll: true });
    ta.select();
  };
  const typeNew = (p: Pt, c: ExvElement | null): void => {
    const q = newElement("text", p[0], p[1] - style.fontSize * 0.62, scene()!, style, now(), random);
    if (c) Object.assign(q, { textAlign: "center", verticalAlign: "middle", containerId: c.id, strokeColor: c["strokeColor"] });
    typeOpen(q, c, true);
  };
  const textAt = (p: Pt, dbl: boolean): void => {
    const m = by();
    const id = hit(p);
    const e = id ? m.get(id) : undefined;
    if (e?.type === "text") return typeOpen(e, null, false);
    if (e && EXV_BOX.has(e.type)) {
      const inner = innerOf(m, e)[0];
      return inner ? typeOpen(inner, e, false) : typeNew(p, e);
    }
    if (e && dbl) return;
    typeNew(p, null);
  };
  /** Chiude il testo: lo scrive se è cambiato; un testo nuovo vuoto non lascia niente, uno svuotato si toglie. */
  const typeDone = (save: boolean): void => {
    const T = typing;
    if (!T) return;
    typing = null;
    io.held?.(false);
    const s = typedValue(ta.value);
    const had = document.activeElement === ta;
    ta.hidden = true;
    ta.value = "";
    const back = (): void => {
      if (had) io.stage.focus({ preventScroll: true });
    };
    if (!save || s === T.was || (!s && T.isNew) || !editable()) {
      io.repaint();
      return back();
    }
    const { t: q, c } = T;
    if (!s) {
      remove([q.id], "exv.act.untext");
      return back();
    }
    const ch = writeTyped(scene()!, T, s);
    sel = [c ? c.id : q.id];
    const m = by();
    const label = T.isNew
      ? c
        ? t("exv.act.textIn", { what: whatOf([c], m) })
        : t("exv.act.textAdd")
      : t("exv.act.text", { what: whatOf([c ?? q], m) });
    commit(label, ch);
    if (tool === "text" && !locked) setTool("select");
    back();
  };
  ta.addEventListener("input", () => {
    place();
    if (typing) io.held?.(true);
  });
  ta.addEventListener("keydown", (event) => {
    if (event.key === "Escape" || (event.key === "Enter" && (event.ctrlKey || event.metaKey))) {
      event.preventDefault();
      typeDone(true);
    } else if (event.key === "Tab") {
      event.preventDefault();
      document.execCommand("insertText", false, "    ");
    }
    event.stopPropagation();
  });
  ta.addEventListener("blur", () => typeDone(true));

  // ——— duplicare, copiare, incollare, l'ordine e i gruppi (`exvDuplicate` … `exvGroup`) ———
  let last: Pt | null = null;
  const pool = (): ExvElement[] => {
    const m = by();
    return [...moveSet(sel)].map((k) => m.get(k)).filter((e): e is ExvElement => e !== undefined);
  };
  const duplicate = (): void => {
    const m = by();
    const S = selEls(m);
    if (!S.length) return;
    const els = scene()!;
    const n = els.length;
    sel = cloneEls(els, pool(), 10, 10, now(), random);
    commit(t("exv.act.dup", { what: whatOf(S, m) }), els.slice(n));
  };
  const copy = (cut: boolean): void => {
    const m = by();
    const S = selEls(m);
    if (!S.length) return;
    clip = JSON.parse(JSON.stringify(pool())) as ExvElement[];
    notify();
    if (cut) remove(S.map((q) => q.id), "exv.act.cut");
    else io.say(t("exv.act.copy", { what: whatOf(S, m) }));
  };
  const paste = (): void => {
    if (!clip?.length) return;
    const B = exvBounds(clip);
    if (!B) return;
    const r = io.stage.getBoundingClientRect();
    const to = last ?? io.world(r.left + r.width / 2, r.top + r.height / 2);
    const els = scene()!;
    const n = els.length;
    sel = cloneEls(els, clip, to[0] - (B[0] + B[2]) / 2, to[1] - (B[1] + B[3]) / 2, now(), random);
    const m = by();
    commit(t("exv.act.paste", { what: whatOf(selEls(m), m) }), els.slice(n));
  };
  const order = (how: "front" | "back" | "fwd" | "bwd"): void => {
    const S = moveSet(sel);
    const els = scene();
    if (!S.size || !els) return;
    const before = new Map(els.map((q) => [q.id, q["index"]]));
    const inS = (q: ExvElement): boolean => S.has(q.id);
    let next: ExvElement[];
    if (how === "front") next = [...els.filter((q) => !inS(q)), ...els.filter(inS)];
    else if (how === "back") next = [...els.filter(inS), ...els.filter((q) => !inS(q))];
    else {
      next = els.slice();
      const up = how === "fwd";
      const n = next.length;
      for (let s = 0; s < n; s++) {
        const i = up ? n - 1 - s : s;
        if (!inS(next[i])) continue;
        let j = i + (up ? 1 : -1);
        while (j >= 0 && j < n && (next[j].isDeleted || inS(next[j]))) j += up ? 1 : -1;
        if (j < 0 || j >= n || inS(next[j])) continue;
        const [x] = next.splice(i, 1);
        next.splice(j, 0, x);
      }
    }
    if (next.every((q, i) => q === els[i])) return;
    els.length = 0;
    els.push(...next);
    reorderKeys(els, S);
    const m = by();
    const said = { front: "exv.act.order.front", back: "exv.act.order.back", fwd: "exv.act.order.fwd", bwd: "exv.act.order.bwd" } as const;
    commit(t(said[how], { what: whatOf(selEls(m), m) }), els.filter((q) => q["index"] !== before.get(q.id)));
  };
  const group = (on: boolean): void => {
    const m = by();
    const S = selEls(m);
    const all = pool();
    const gids = (q: ExvElement): string[] => (Array.isArray(q["groupIds"]) ? (q["groupIds"] as string[]) : []);
    if (on) {
      if (S.length < 2) return;
      const g = newId([...(scene() ?? []), ...all.flatMap((q) => gids(q).map((id) => ({ id, type: "" }) as ExvElement))], random);
      for (const q of all) q["groupIds"] = [...gids(q), g];
      commit(t("exv.act.group", { what: whatOf(S, m) }), all);
    } else {
      const outer = new Set(S.map((q) => gids(q).slice(-1)[0]).filter(Boolean));
      if (!outer.size) return;
      for (const q of all) if (outer.has(gids(q).slice(-1)[0])) q["groupIds"] = gids(q).slice(0, -1);
      commit(t("exv.act.ungroup", { what: whatOf(S, m) }), all);
    }
  };

  // ——— lucchetto, capovolgere, allineare, spostare coi tasti (`exvLock` … `exvNudge`) ———
  const lock = (): void => {
    const m = by();
    const S = selEls(m);
    if (!S.length) return;
    const on = !S.every((q) => q["locked"] === true);
    const all = pool();
    for (const q of all) q["locked"] = on;
    commit(t(on ? "exv.act.lock" : "exv.act.unlock", { what: whatOf(S, m) }), all);
    if (on) select([]);
  };
  const unlockAll = (): void => {
    const L = live().filter((q) => q["locked"] === true);
    if (!L.length) return;
    for (const q of L) q["locked"] = false;
    sel = L.filter((q) => !(q.type === "text" && q["containerId"])).map((q) => q.id);
    commit(t("exv.act.unlock", { what: L.length === 1 ? whatOf(L, by()) : t("exv.what.many", { n: L.length }) }), L);
  };
  const styleCopy = (): void => {
    const m = by();
    const q = selEls(m)[0];
    if (!q) return;
    const tx = q.type === "text" ? q : innerOf(m, q)[0];
    const out: Record<string, unknown> = {};
    for (const f of ["strokeColor", "backgroundColor", "fillStyle", "strokeWidth", "strokeStyle", "roughness", "opacity"]) out[f] = q[f];
    if (tx) for (const f of ["fontSize", "fontFamily", "textAlign"]) out[f] = tx[f];
    styleClip = out;
    io.say(t("exv.act.styleCopy", { what: whatOf([q], m) }));
  };
  const stylePaste = (): void => {
    const m = by();
    const S = selEls(m);
    if (!styleClip || !S.length) return;
    const ch: ExvElement[] = [];
    for (const q of S) for (const e of [q, ...innerOf(m, q)]) {
      if (e["locked"] === true) continue;
      for (const [f, v] of Object.entries(styleClip)) if (v !== undefined && fitsStyle(e.type, f)) e[f] = v;
      if (e.type === "text") {
        const c = typeof e["containerId"] === "string" ? m.get(e["containerId"]) : undefined;
        if (c) fitText(c, e);
        else [e.width, e.height] = measure(String(e["originalText"] ?? e["text"] ?? ""), num(e["fontSize"], 20), e["fontFamily"]);
      }
      ch.push(e);
    }
    if (ch.length) commit(t("exv.act.stylePaste", { what: whatOf(S, m) }), ch);
  };
  const flip = (horiz: boolean): void => {
    const m = by();
    const S = selEls(m);
    const B = exvBounds(S);
    if (!B || S.some((q) => q["locked"] === true)) return;
    const all = moveSet(sel);
    const c = horiz ? B[0] + B[2] : B[1] + B[3];
    for (const k of all) {
      const q = m.get(k)!;
      if (Array.isArray(q["points"]) && (q["points"] as unknown[]).length) {
        setPts(q, absPts(q).map(([x, y]) => (horiz ? [c - x, y] : [x, c - y]) as Pt));
        continue;
      }
      if (horiz) q["x"] = r2(c - num(q["x"]) - num(q["width"]));
      else q["y"] = r2(c - num(q["y"]) - num(q["height"]));
      if (num(q["angle"])) q["angle"] = r2(2 * Math.PI - num(q["angle"]));
    }
    for (const k of all) for (const tx of innerOf(m, m.get(k)!)) fitText(m.get(k)!, tx);
    const re = rebind(scene()!, m, all).map((k) => m.get(k));
    commit(t("exv.act.flip", { what: whatOf(S, m) }), [...[...all].map((k) => m.get(k)), ...re]);
  };
  type Side = "left" | "right" | "hc" | "top" | "bottom" | "vc";
  const align = (side: Side): void => {
    const m = by();
    const S = selEls(m);
    const units = new Map<string, ExvElement[]>();
    for (const q of S) {
      const g = (Array.isArray(q["groupIds"]) ? (q["groupIds"] as string[]) : []).slice(-1)[0] ?? q.id;
      units.set(g, [...(units.get(g) ?? []), q]);
    }
    const B = exvBounds(S);
    if (units.size < 2 || !B) return;
    const ch: ExvElement[] = [];
    for (const U of units.values()) {
      const b = exvBounds(U)!;
      const dx = side === "left" ? B[0] - b[0] : side === "right" ? B[2] - b[2] : side === "hc" ? (B[0] + B[2] - b[0] - b[2]) / 2 : 0;
      const dy = side === "top" ? B[1] - b[1] : side === "bottom" ? B[3] - b[3] : side === "vc" ? (B[1] + B[3] - b[1] - b[3]) / 2 : 0;
      if (!dx && !dy) continue;
      for (const k of moveSet(U.map((q) => q.id))) {
        const q = m.get(k)!;
        q["x"] = r2(num(q["x"]) + dx);
        q["y"] = r2(num(q["y"]) + dy);
        ch.push(q);
      }
    }
    if (!ch.length) return;
    const re = rebind(scene()!, m, new Set(ch.map((q) => q.id))).map((k) => m.get(k));
    commit(t("exv.act.align", { what: whatOf(S, m) }), [...ch, ...re]);
  };
  const nudge = (dx: number, dy: number): void => {
    const m = by();
    const S = selEls(m);
    if (!S.length || S.some((q) => q["locked"] === true)) return;
    const all = moveSet(sel);
    for (const k of all) {
      const q = m.get(k)!;
      q["x"] = r2(num(q["x"]) + dx);
      q["y"] = r2(num(q["y"]) + dy);
    }
    const re = rebind(scene()!, m, all).map((k) => m.get(k));
    commit(t("exv.act.move", { what: whatOf(S, m) }), [...[...all].map((k) => m.get(k)), ...re], `nudge:${sel.join()}`);
  };
  /** Invio sulla scelta: scrive il suo testo, o uno nuovo al centro della forma. */
  const enterText = (): boolean => {
    const m = by();
    const q = sel.length === 1 ? m.get(sel[0]) : undefined;
    if (!q || q["locked"] === true) return false;
    if (q.type === "text") typeOpen(q, null, false);
    else if (EXV_BOX.has(q.type)) {
      const it = innerOf(m, q)[0];
      if (it) typeOpen(it, q, false);
      else typeNew(center(q), q);
    } else return false;
    return true;
  };

  const erase = (event: PointerEvent, from: Pt): void => {
    const taken = new Set<string>();
    erasing = taken;
    const take = (p: Pt): void => {
      const id = hit(p);
      if (!id) return;
      let added = false;
      for (const k of groupOf(id)) if (!taken.has(k)) {
        taken.add(k);
        added = true;
      }
      if (added) io.repaint();
    };
    take(from);
    capture(event, (ev) => take(at(ev)), (cancel) => {
      erasing = null;
      if (cancel || !taken.size) {
        io.repaint();
        return;
      }
      remove([...taken], "exv.act.erase");
    }, "erase");
  };

  const pick = (event: PointerEvent, p: Pt): void => {
    const H = handles().find((h) => {
      const [X, Y] = io.screen(p);
      return Math.abs(h.X - X) <= 7 && Math.abs(h.Y - Y) <= 7;
    });
    if (H) {
      if ("pt" in H) pointDrag(event, H.pt);
      else resize(event, H.h);
      return;
    }
    let id = hit(p);
    if (!id && sel.length > 1) {
      const B = exvBounds(selEls());
      if (B && p[0] >= B[0] && p[0] <= B[2] && p[1] >= B[1] && p[1] <= B[3]) id = sel[0];
    }
    if (!id) {
      if (!event.shiftKey) select([]);
      bandSelect(event, p);
      return;
    }
    const grp = groupOf(id);
    const had = grp.every((k) => sel.includes(k));
    if (event.shiftKey) {
      select(had ? sel.filter((k) => !grp.includes(k)) : [...sel, ...grp]);
      if (had) return;
    } else if (!had) select(grp);
    move(event, () => {
      if (!event.shiftKey && had && sel.length > grp.length) select(grp);
    });
  };

  const setTool = (next: ExvToolId): void => {
    if (tool === next) return;
    tool = next;
    io.stage.dataset.tool = next;
    notify();
  };
  io.stage.dataset.tool = tool;

  const host: ExvSurfaceHost = {
    isCard: options.isCard === true,
    mode: () => io.mode(),
    tool: () => tool,
    setTool,
    toolLocked: () => locked,
    setToolLocked(next) {
      if (locked === next) return;
      locked = next;
      notify();
    },
    style: () => ({ ...style }),
    selectionCount: () => selEls().length,
    selectionStyle() {
      const e = selEls()[0];
      if (!e) return null;
      const out: Record<string, unknown> = { ...style };
      for (const [k, f] of STYLE_FIELDS) if (e[f] !== undefined) out[k] = e[f];
      out["round"] = e["roundness"] !== null && e["roundness"] !== undefined;
      return out as unknown as ExvStyleState;
    },
    updateStyle(patch) {
      const opacity = patch.opacity !== undefined ? Math.max(0, Math.min(100, Math.round(patch.opacity))) : style.opacity;
      style = { ...style, ...patch, opacity };
      const m = by();
      const S = editable() ? selEls(m) : [];
      if (!S.length) {
        notify();
        return;
      }
      // Come `exvStyle`: solo i campi che valgono per l'elemento, mai uno col
      // lucchetto; un testo che cambia carattere o misura si rimisura.
      const touched = new Set<ExvElement>();
      for (const e of S) for (const q of [e, ...innerOf(m, e)]) {
        if (q["locked"] === true) continue;
        for (const [k, f] of STYLE_FIELDS) {
          if (patch[k] === undefined || !fitsStyle(q.type, f)) continue;
          q[f] = k === "opacity" ? opacity : patch[k];
          touched.add(q);
        }
        if (patch.round !== undefined && (q.type === "rectangle" || q.type === "diamond" || q.type === "line")) {
          q["roundness"] = patch.round ? (q.type === "rectangle" ? { type: 3 } : { type: 2 }) : null;
          touched.add(q);
        }
        if (q.type === "text" && (patch.fontSize !== undefined || patch.fontFamily !== undefined)) {
          const c = typeof q["containerId"] === "string" ? m.get(q["containerId"]) : undefined;
          if (c) {
            fitText(c, q);
            touched.add(c);
          } else [q.width, q.height] = measure(String(q["originalText"] ?? q["text"] ?? ""), num(q["fontSize"], 20), q["fontFamily"]);
        }
      }
      if (!touched.size) {
        notify();
        return;
      }
      commit(t("exv.act.style", { what: whatOf(S, m) }), [...touched], `style:${Object.keys(patch).join()}:${sel.join()}`);
    },
    canUndo: () => undo.length > 0,
    canRedo: () => redo.length > 0,
    undo: () => travel(true),
    redo: () => travel(false),
    zoom: () => io.scale(),
    setZoom: (value) => io.setZoom(value),
    splitOpen: () => io.splitOpen(),
    toggleSplit: () => io.toggleSplit(),
    isEditingText: () => false,
    applyRoomInsets: (_insets: FloatingBarInsets) => undefined,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };

  const side: ExvEditSide = {
    editable,
    selection: () => sel,
    select,
    moveSet,
    commit: (label, changed, join = null) => commit(label, changed, join),
    remove: (ids) => remove(ids, "exv.act.delete"),
    history: () => ({ undo, redo }),
    goTo,
  };

  return {
    host,
    side,
    pointerDown(event) {
      if (typing) {
        typeDone(true);
        if (event.button === 0 && tool === "text") {
          event.preventDefault();
          return true;
        }
      }
      if (drag || !event.isPrimary || event.button !== 0 || !editable()) return false;
      if (space || tool === "hand") return false;
      if (!LIVE_TOOLS.has(tool)) return false;
      event.preventDefault();
      const p = at(event);
      last = p;
      if (tool === "select") pick(event, p);
      else if (tool === "eraser") erase(event, p);
      else if (tool === "freedraw") freehand(event, p);
      else if (tool === "text") textAt(p, false);
      else create(event, p, tool);
      return true;
    },
    keyDown(event) {
      if (event.type === "keyup") {
        if (event.key === " ") space = false;
        return false;
      }
      if (event.key === " " && !event.repeat) space = true;
      if (io.mode() !== "draw") return false;
      const mod = event.ctrlKey || event.metaKey;
      const k = event.key.toLowerCase();
      if (mod && !event.altKey && k === "z") {
        travel(!event.shiftKey);
        return true;
      }
      if (mod && !event.altKey && !event.shiftKey && k === "y") {
        travel(false);
        return true;
      }
      if (event.key === "Escape") {
        if (drag) {
          drag.stop(true);
          return true;
        }
        if (sel.length) {
          select([]);
          return true;
        }
        return false;
      }
      if (!editable()) return false;
      if (mod && !event.altKey && !event.shiftKey && k === "a") {
        const m = by();
        select(live().filter((q) => q["locked"] !== true && !(q.type === "text" && q["containerId"])).map((q) => q.id).filter((id) => m.has(id)));
        return true;
      }
      if (mod && !event.altKey && event.shiftKey && event.key.startsWith("Arrow")) {
        const side = ({ ArrowLeft: "left", ArrowRight: "right", ArrowUp: "top", ArrowDown: "bottom" } as const)[event.key as "ArrowLeft"];
        if (!side) return false;
        align(side);
        return true;
      }
      if (!mod && !event.altKey && event.key.startsWith("Arrow") && sel.length) {
        const s = event.shiftKey ? 5 : 1;
        const dx = event.key === "ArrowLeft" ? -s : event.key === "ArrowRight" ? s : 0;
        const dy = event.key === "ArrowUp" ? -s : event.key === "ArrowDown" ? s : 0;
        if (!dx && !dy) return false;
        nudge(dx, dy);
        return true;
      }
      if (!mod && !event.altKey && event.shiftKey && (k === "h" || k === "v") && sel.length) {
        flip(k === "h");
        return true;
      }
      if (!mod && !event.altKey && !event.shiftKey && event.key === "Enter" && !typing) return enterText();
      if (mod && event.altKey && !event.shiftKey && (event.code === "KeyC" || event.code === "KeyV")) {
        if (event.code === "KeyC") styleCopy();
        else stylePaste();
        return true;
      }
      if (mod && !event.altKey) {
        if (k === "l" && event.shiftKey) lock();
        else if (k === "d" && !event.shiftKey) duplicate();
        else if (k === "g") group(!event.shiftKey);
        else if (k === "c" && !event.shiftKey) copy(false);
        else if (k === "x" && !event.shiftKey) copy(true);
        else if (k === "v" && !event.shiftKey && clip?.length) paste();
        else if (event.code === "BracketRight" || event.code === "BracketLeft")
          order(event.code === "BracketRight" ? (event.shiftKey ? "front" : "fwd") : event.shiftKey ? "back" : "bwd");
        else return false;
        return true;
      }
      if ((event.key === "Delete" || event.key === "Backspace") && !mod && sel.length) {
        remove(sel.slice(), "exv.act.delete");
        return true;
      }
      return false;
    },
    selectionBounds() {
      return exvBounds(selEls(by()));
    },
    menu(event) {
      if (!editable()) return null;
      if (typing) typeDone(true);
      if (event) {
        const p = at(event);
        last = p;
        const id = hit(p);
        if (id && !sel.includes(id)) select(groupOf(id));
        else if (!id && sel.length) select([]);
      }
      const m = by();
      const S = selEls(m);
      const one = S.length === 1 ? S[0] : null;
      const gids = (q: ExvElement): unknown[] => (Array.isArray(q["groupIds"]) ? (q["groupIds"] as unknown[]) : []);
      if (!S.length) {
        const anyLocked = live().some((q) => q["locked"] === true);
        return {
          bounds: null,
          title: t("exv.menu.title"),
          items: [
            { label: t("exv.menu.paste"), hint: "Ctrl V", disabled: !clip?.length, run: paste },
            { label: t("exv.menu.selectAll"), hint: "Ctrl A", run: () => select(live().filter((q) => q["locked"] !== true && !(q.type === "text" && q["containerId"])).map((q) => q.id)) },
            ...(anyLocked ? [{ label: t("exv.menu.unlockAll"), run: unlockAll }] : []),
          ],
        };
      }
      const ord = (label: string, hint: string, how: "front" | "back" | "fwd" | "bwd"): MenuItem => ({ label, hint, run: () => order(how) });
      const al = (label: string, side: Side, hint?: string): MenuItem => ({ label, hint, run: () => align(side) });
      return {
        bounds: exvBounds(S),
        title: one ? exvName(one, m) : t("exv.what.many", { n: S.length }),
        items: [
          { label: t("exv.menu.cut"), icon: "cut", hint: "Ctrl X", run: () => copy(true) },
          { label: t("exv.menu.copy"), hint: "Ctrl C", run: () => copy(false) },
          { label: t("exv.menu.paste"), hint: "Ctrl V", disabled: !clip?.length, run: paste },
          { label: t("exv.menu.dup"), hint: "Ctrl D", run: duplicate },
          { label: t("exv.menu.delete"), icon: "trash", hint: "Canc", danger: true, run: () => remove(sel.slice(), "exv.act.delete") },
          {
            label: t("exv.menu.order"), description: t("exv.menu.order.desc"), separator: true, submenu: true,
            items: [
              ord(t("exv.menu.order.front"), "Ctrl Maiusc ]", "front"),
              ord(t("exv.menu.order.fwd"), "Ctrl ]", "fwd"),
              ord(t("exv.menu.order.bwd"), "Ctrl [", "bwd"),
              ord(t("exv.menu.order.back"), "Ctrl Maiusc [", "back"),
            ],
          },
          {
            label: t("exv.menu.align"), disabled: S.length < 2, submenu: true,
            items: [
              al(t("exv.menu.align.left"), "left", "Ctrl Maiusc ←"),
              al(t("exv.menu.align.hc"), "hc"),
              al(t("exv.menu.align.right"), "right", "Ctrl Maiusc →"),
              { ...al(t("exv.menu.align.top"), "top", "Ctrl Maiusc ↑"), separator: true },
              al(t("exv.menu.align.vc"), "vc"),
              al(t("exv.menu.align.bottom"), "bottom", "Ctrl Maiusc ↓"),
            ],
          },
          S.some((q) => gids(q).length)
            ? { label: t("exv.menu.ungroup"), hint: "Ctrl Maiusc G", run: () => group(false) }
            : { label: t("exv.menu.group"), hint: "Ctrl G", disabled: S.length < 2, run: () => group(true) },
          { label: t("exv.menu.flipH"), hint: "Maiusc H", run: () => flip(true) },
          { label: t("exv.menu.flipV"), hint: "Maiusc V", run: () => flip(false) },
          { label: t("exv.menu.styleCopy"), hint: "Ctrl Alt C", separator: true, run: styleCopy },
          { label: t("exv.menu.stylePaste"), hint: "Ctrl Alt V", disabled: !styleClip, run: stylePaste },
          { label: S.every((q) => q["locked"] === true) ? t("exv.menu.unlock") : t("exv.menu.lock"), hint: "Ctrl Maiusc L", run: lock },
        ],
      };
    },
    overlayHtml() {
      const f = (n: number): number => Math.round(n * 10) / 10;
      const out: string[] = [];
      const els = scene();
      if (!els || io.mode() !== "draw") return "";
      const m = byId(els);
      const poly = (e: ExvElement, cls: string, pad: number): string =>
        `<polygon class="${cls}" points="${corners(e, pad / io.scale()).map((p) => io.screen(p).map(f).join(",")).join(" ")}"/>`;
      const S = selEls(m);
      if (hover && !sel.includes(hover) && m.get(hover) && !drag) out.push(poly(m.get(hover)!, "svv-hov", 4));
      if (bindHi && m.get(bindHi)) out.push(poly(m.get(bindHi)!, "exv-bind", 6));
      for (const e of S) out.push(poly(e, "svv-sel", 4));
      if (S.length > 1) {
        const B = exvBounds(S);
        if (B) {
          const [X0, Y0] = io.screen([B[0], B[1]]);
          const [X1, Y1] = io.screen([B[2], B[3]]);
          out.push(`<rect class="svv-box" x="${f(X0 - 8)}" y="${f(Y0 - 8)}" width="${f(X1 - X0 + 16)}" height="${f(Y1 - Y0 + 16)}"/>`);
        }
      }
      for (const h of handles()) {
        out.push(
          "pt" in h
            ? `<circle class="exv-pt" cx="${f(h.X)}" cy="${f(h.Y)}" r="5"/>`
            : `<rect class="svv-h" data-h="${h.h}" x="${f(h.X - 4.5)}" y="${f(h.Y - 4.5)}" width="9" height="9" rx="2"/>`,
        );
      }
      if (band) {
        const [a, b] = band.map((p) => io.screen(p));
        out.push(`<rect class="svv-band" x="${f(Math.min(a[0], b[0]))}" y="${f(Math.min(a[1], b[1]))}" width="${f(Math.abs(a[0] - b[0]))}" height="${f(Math.abs(a[1] - b[1]))}"/>`);
      }
      return out.join("");
    },
    fading: () => erasing ?? new Set<string>(),
    typing: () => typing?.t.id ?? null,
    typedText() {
      const f = io.file();
      if (!typing || !f?.ok) return null;
      const s = typedValue(ta.value);
      return s === typing.was || (!s && typing.isNew) ? io.text() : typedFile(f, typing, s, now(), io.codec);
    },
    settle: () => typeDone(true),
    doubleClick(event) {
      if (!editable() || typing) return false;
      event.preventDefault();
      textAt(at(event), true);
      return true;
    },
    what() {
      if (io.mode() !== "draw") return "";
      const m = by();
      const S = selEls(m);
      if (S.length) return `${whatOf(S, m)}${S.some((e) => e["locked"] === true) ? t("exv.what.locked") : ""}`;
      return "";
    },
    synced() {
      if (typing) {
        typing = null;
        io.held?.(false);
        ta.hidden = true;
        ta.value = "";
      }
      const m = by();
      const next = sel.filter((k) => m.get(k) && !m.get(k)!.isDeleted);
      if (next.length !== sel.length) {
        sel = next;
        notify();
      }
    },
    cancel() {
      drag?.stop(true);
      typeDone(true);
    },
    reposition: place,
  };

  /** Maiusc: angoli di 15° attorno a `o`. */
  function snap15(o: Pt, p: Pt): Pt {
    const step = Math.PI / 12;
    const ang = Math.round(Math.atan2(p[1] - o[1], p[0] - o[0]) / step) * step;
    const L = Math.hypot(p[0] - o[0], p[1] - o[1]);
    return [o[0] + L * Math.cos(ang), o[1] + L * Math.sin(ang)];
  }
}

/** Il passaggio del puntatore non serve ai test: resta per la sovrapposizione. */
export type { Step as ExvStep };
