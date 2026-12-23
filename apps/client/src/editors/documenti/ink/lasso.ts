// Il lazo dell'inchiostro (`dxInkLasso`, `dxInkMove`, `dxInkBarSync` di `PLAN-ui/src/docx-ink.js`): un giro
// intorno ai segni li prende (`draw.lasso` del motore: un tratto con più di metà dei punti dentro, un
// disegno col centro dentro); un clic prende il segno sotto il puntatore; dentro il riquadro preso si
// trascinano (`draw.lassoMove`). Sopra il riquadro la barretta `.ink-sel`: Colore, Trasforma in forma,
// Riproduci, Elimina. Il motore tiene la scelta finché il documento non cambia (`LassoSelection`) ma non la
// dice: qui si tengono le posizioni prese, e un cambio d'altri (Annulla, un'altra vista) la lascia.
import { t } from "../../../i18n/strings";
import { officeList, type OfficeListItem } from "../../../kit/office-bar";
import { penCaseText } from "../../../ui/astuccio-testi";
import { HI_COLORS, INK_COLORS, openInkBar, type InkBar } from "../../../ui/ink-selection";
import { openLifetime } from "../../../ui/lifetime";
import { POINTER_PRIORITY, type DxPartContext } from "../context";
import { DocWorkerCallError, placeLost } from "../engine/client";
import type { DocObject, DocPos } from "../engine/protocol";
import { boxStyle } from "../geometry";
import { dragInk, panInk } from "./drag";
import type { InkEngineState } from "./engine-state";
import { clearLive, fillInk, INK_ALPHA, liveCanvas, liveFrame } from "./live";
import type { InkReplay } from "./replay";
import { inkTint } from "./strip";
import { pagePoint, pageUnder, type Notify } from "./stroke";
import { docInkText } from "./strings";

type Point = readonly [number, number];

/** Il giro non tiene più punti di così (`MAX_LASSO_POINTS` del motore). */
const MAX_POINTS = 512;
/** I punti più vicini di così, in pixel, non si tengono. */
const STEP = 1.5;
/** Quanto si muove il puntatore, in pixel, prima che il clic nel riquadro diventi uno spostamento. */
const MOVE_FROM = 3;

/** Il giro con un punto in più, se è abbastanza lontano dall'ultimo (come `objects/lasso.ts`). */
export function traced(ring: readonly Point[], p: Point, min: number): readonly Point[] {
  const last = ring[ring.length - 1];
  if (last && Math.hypot(p[0] - last[0], p[1] - last[1]) < min) return ring;
  const next = [...ring, p];
  return next.length > MAX_POINTS ? next.filter((_, i) => i % 2 === 0) : next;
}

const loopPath = (ring: readonly Point[]): string => `M${ring.map((p) => `${p[0].toFixed(2)} ${p[1].toFixed(2)}`).join("L")}Z`;

/** Il riquadro di un oggetto preso, in punti della sua pagina: i tratti col loro spessore, gli altri girati. */
export function objectBounds(object: DocObject): [number, number, number, number] {
  const ink = object.ink;
  if (ink && ink.paths.some((path) => path.length > 0)) {
    const m = ink.width / 2;
    let b: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const path of ink.paths) for (const [x, y] of path) b = [Math.min(b[0], x - m), Math.min(b[1], y - m), Math.max(b[2], x + m), Math.max(b[3], y + m)];
    return b;
  }
  const a = (object.deg * Math.PI) / 180;
  const cx = object.x + object.w / 2;
  const cy = object.y + object.h / 2;
  const hw = (Math.abs(Math.cos(a)) * object.w + Math.abs(Math.sin(a)) * object.h) / 2;
  const hh = (Math.abs(Math.sin(a)) * object.w + Math.abs(Math.cos(a)) * object.h) / 2;
  return [cx - hw, cy - hh, cx + hw, cy + hh];
}

const isHi = (object: DocObject): boolean => object.ink?.tool === "highlighter";

/** Il nome di una forma del motore nella frase «Il segno è diventato …». */
export function shapeName(shape: string): string {
  switch (shape) {
    case "line":
      return t("pen_case.shape.one.line");
    case "arrow":
      return t("pen_case.shape.one.arrow");
    case "rectangle":
      return t("pen_case.shape.one.rect");
    case "square":
      return docInkText("square");
    case "ellipse":
      return t("pen_case.shape.one.ellipse");
    case "circle":
      return docInkText("circle");
    case "triangle":
      return t("pen_case.shape.one.tri");
    default:
      return t("pen_case.shape.one.poly");
  }
}

interface Converted {
  readonly count: number;
}

export interface InkLasso {
  /** I segni presi, o `null`. */
  taken(): readonly DocObject[] | null;
  /** Trasforma in forma i segni presi; torna quanti ne sono cambiati e di che forma il primo. */
  convert(join?: boolean): Promise<{ count: number; shape: string | null }>;
  /** Lascia i segni presi (anche nel motore). */
  drop(): void;
  /** Rilegge la barretta (Riproduci è partito o finito). */
  sync(): void;
  dispose(): void;
}

export function mountLasso(ctx: DxPartContext, engine: InkEngineState, replay: InkReplay, notify: Notify): InkLasso {
  const life = openLifetime();
  const canvas = liveCanvas(ctx);
  let taken: { page: number; objects: DocObject[]; revision: number } | null = null;
  /** I comandi dei segni presi in volo: il cambio che fanno non è d'altri. */
  let pending = 0;
  let asked = 0;
  let shift: [number, number] | null = null;
  let box: HTMLElement | null = null;
  let bar: InkBar | null = null;
  let layer: (() => void) | null = null;

  const positions = (): DocPos[] => taken?.objects.map((object) => object.pos) ?? [];

  /** Il riquadro dei segni presi in punti della carta continua, spostato se si stanno trascinando. */
  const bounds = (): [number, number, number, number] | null => {
    if (!taken || taken.objects.length === 0) return null;
    const view = ctx.pane.view();
    const [dx, dy] = shift ?? [0, 0];
    let b: [number, number, number, number] | null = null;
    for (const object of taken.objects) {
      const top = view.tops[object.page] ?? 0;
      const q = objectBounds(object);
      const r: [number, number, number, number] = [q[0] + dx, q[1] + top + dy, q[2] + dx, q[3] + top + dy];
      b = b ? [Math.min(b[0], r[0]), Math.min(b[1], r[1]), Math.max(b[2], r[2]), Math.max(b[3], r[3])] : r;
    }
    return b;
  };

  const placeBar = (): void => {
    if (!bar || !box) return;
    const host = ctx.layers.chrome;
    const c = host.getBoundingClientRect();
    const r = box.getBoundingClientRect();
    bar.place([r.left - c.left, r.top - c.top, r.right - c.left, r.bottom - c.top], host.clientWidth, host.clientHeight);
  };

  const placeBox = (): void => {
    const b = bounds();
    if (!b) return;
    const view = ctx.pane.view();
    if (!box) {
      box = document.createElement("div");
      box.className = "dx-r dx-lsel";
      box.dataset.ink = "";
      box.setAttribute("aria-hidden", "true");
      ctx.layers.content.append(box);
    }
    const top0 = view.tops[0] ?? 0;
    box.style.cssText = boxStyle(view, { page: 0, x: b[0], y: b[1] - top0, w: b[2] - b[0], h: b[3] - b[1] });
    placeBar();
  };

  const leave = (): void => {
    taken = null;
    shift = null;
    layer?.();
    layer = null;
    box?.remove();
    box = null;
    bar?.close();
    bar = null;
  };

  /** Lascia i segni presi; il motore li dimentica anche lui. */
  const drop = (): void => {
    if (!taken) return;
    leave();
    void ctx.doc.cmd("draw.lasso", { clear: true }).catch(() => {});
  };

  const fail = (error: unknown): void => {
    if (error instanceof DocWorkerCallError && error.message.includes("nothing is selected")) {
      leave();
      return;
    }
    if (error instanceof DocWorkerCallError && error.message.includes("can be moved")) notify(docInkText("cantMove"));
    else if (error instanceof DocWorkerCallError && error.message.includes("outline to recolour")) notify(docInkText("cantColor"));
    else if (!placeLost(error)) notify(docInkText("marksFailed"), "guasto");
  };

  /** Un comando sui segni presi; poi li rilegge alle stesse posizioni (o li lascia, se non c'è più niente). */
  const run = async (command: string, params: unknown, after: "same" | "drop" | "none" = "same"): Promise<unknown> => {
    pending++;
    try {
      const outcome = await ctx.doc.cmd(command, params);
      if (after === "drop") leave();
      else if (after === "same") await read(positions());
      return outcome.result;
    } finally {
      pending--;
    }
  };

  const colorMenu = (anchor: HTMLElement): void => {
    const objects = taken?.objects ?? [];
    const allHi = objects.length > 0 && objects.every(isHi);
    const first = objects.find((object) => isHi(object) === allHi && object.ink);
    const current = first?.ink?.color ?? null;
    const names = penCaseText().colors;
    const items: OfficeListItem[] = (allHi ? HI_COLORS : INK_COLORS).map((hex) => {
      const shown = allHi ? `#${hex}` : inkTint(ctx.state.get(), `#${hex}`);
      return {
        t: names[`#${hex}`] ?? `#${hex}`,
        check: current === hex,
        style: `--c:${shown}`,
        cls: "dx-ink-c",
        run: () => void run("draw.lassoColor", { color: hex }).catch(fail),
      };
    });
    officeList(anchor, items, { label: t("pen_case.lasso.color_menu") });
  };

  const syncBar = (): void => {
    const objects = taken?.objects ?? [];
    if (objects.length === 0) {
      leave();
      return;
    }
    bar ??= openInkBar(ctx.layers.chrome, {
      home: ctx.pane.scroller,
      run(key, button) {
        if (key === "del") {
          void run("draw.lassoDelete", {}, "drop").catch(fail);
          ctx.pane.scroller.focus({ preventScroll: true });
        } else if (key === "play") ctx.bus.emit("ink:replay");
        else if (key === "shape") ctx.bus.emit("ink:shapes");
        else colorMenu(button);
      },
      escape() {
        if (replay.playing()) {
          replay.stop();
          return;
        }
        drop();
        ctx.pane.scroller.focus({ preventScroll: true });
      },
    });
    const first = objects.find((object) => !isHi(object)) ?? objects[0]!;
    const hex = `#${first.ink?.color ?? "1c1f1e"}`;
    bar.paint({
      count: objects.length,
      color: isHi(first) ? hex : inkTint(ctx.state.get(), hex),
      shape: objects.some((object) => object.ink && !isHi(object)),
      play: objects.some((object) => object.ink),
      playing: replay.playing(),
    });
    if (!layer) {
      layer = ctx.keys.push({
        key(event) {
          if (event.key !== "Delete" && event.key !== "Backspace") return false;
          void run("draw.lassoDelete", {}, "drop").catch(fail);
          return true;
        },
        close() {
          layer = null;
          drop();
        },
      });
    }
    placeBox();
  };

  /** Rilegge i segni alle posizioni prese: la barretta e il riquadro li seguono. */
  const read = async (pos: readonly DocPos[]): Promise<void> => {
    const mine = ++asked;
    if (pos.length === 0) {
      leave();
      return;
    }
    const answer = await ctx.doc.objects({ pos: [...pos] });
    if (mine !== asked || ctx.signal.aborted) return;
    const objects = answer.objects.filter((object): object is DocObject => object !== null);
    taken = objects.length > 0 ? { page: objects[0]!.page, objects, revision: answer.revision } : null;
    syncBar();
  };

  /** Prende col motore i segni dentro `ring` sulla pagina `page`. */
  const take = async (page: number, ring: readonly Point[]): Promise<number> => {
    pending++;
    try {
      const outcome = await ctx.doc.cmd("draw.lasso", { page, points: ring });
      const result = outcome.result as { selected?: DocPos[] } | null;
      const selected = result?.selected ?? [];
      await read(selected);
      return selected.length;
    } finally {
      pending--;
    }
  };

  const rectRing = (b: readonly [number, number, number, number]): Point[] => [
    [b[0], b[1]],
    [b[2], b[1]],
    [b[2], b[3]],
    [b[0], b[3]],
  ];

  /** Un clic: il segno (o il disegno) sotto il puntatore. */
  const pick = async (page: number, x: number, y: number): Promise<void> => {
    const u = ctx.pane.view().u;
    const hit = await ctx.doc.objects({ at: { page, x, y, edge: 5 / u } });
    const object = hit.objects.find((o): o is DocObject => o !== null);
    if (!object) return;
    const b = objectBounds(object);
    await take(object.page, rectRing([b[0] - 1, b[1] - 1, b[2] + 1, b[3] + 1]));
  };

  const loop = (down: PointerEvent, page: number): void => {
    const view = ctx.pane.view();
    const w = view.widths[page] ?? 0;
    const h = view.heights[page] ?? 0;
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "dx-r dx-lasso");
    svg.setAttribute("viewBox", `0 0 ${w.toFixed(2)} ${h.toFixed(2)}`);
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("aria-hidden", "true");
    svg.style.cssText = boxStyle(view, { page, x: 0, y: 0, w, h });
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("class", "ink-loop");
    path.setAttribute("aria-busy", "true");
    svg.append(path);
    ctx.layers.content.append(svg);
    const first = pagePoint(ctx, down, page);
    let ring: readonly Point[] = [first];
    dragInk(ctx, down, {
      move(steps) {
        for (const step of steps) ring = traced(ring, pagePoint(ctx, step, page), STEP / view.u);
        path.setAttribute("d", loopPath(ring));
      },
      end(cancel) {
        svg.remove();
        if (cancel) return;
        const job = ring.length < 4 ? pick(page, first[0], first[1]) : take(page, ring);
        void job.catch(fail);
      },
    });
  };

  /** Trascina i segni presi: il canvas vivo li porta, alzando il motore li sposta (`draw.lassoMove`). */
  const move = (down: PointerEvent): void => {
    const b0 = bounds();
    if (!taken || !b0) return;
    const view = ctx.pane.view();
    const page = taken.page;
    const top = view.tops[page] ?? 0;
    const pw = view.widths[page] ?? 0;
    const ph = view.heights[page] ?? 0;
    const lx = Math.min(0, -b0[0]);
    const hx = Math.max(0, pw - b0[2]);
    const ly = Math.min(0, top - b0[1]);
    const hy = Math.max(0, top + ph - b0[3]);
    const objects = taken.objects;
    let moved = false;
    let frame = 0;
    const paint = (): void => {
      frame = 0;
      const [dx, dy] = shift ?? [0, 0];
      clearLive(canvas);
      for (const object of objects) {
        const ink = object.ink;
        if (!ink) continue;
        const g = liveFrame(ctx, canvas, object.page, { dx, dy, keep: true });
        if (!g) continue;
        const hex = `#${ink.color ?? "1c1f1e"}`;
        const hi = ink.tool === "highlighter";
        for (const p of ink.paths) fillInk(g, { k: "i", p, w: ink.width, c: hi ? hex : inkTint(ctx.state.get(), hex), a: INK_ALPHA[ink.tool] }, hi);
      }
    };
    const end = (): void => {
      if (frame !== 0) cancelAnimationFrame(frame);
      frame = 0;
      clearLive(canvas);
      shift = null;
      placeBox();
    };
    dragInk(ctx, down, {
      move(_steps, event) {
        if (!moved && Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) < MOVE_FROM) return;
        moved = true;
        const clamp = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), hi);
        shift = [clamp((event.clientX - down.clientX) / view.u, lx, hx), clamp((event.clientY - down.clientY) / view.u, ly, hy)];
        if (frame === 0) frame = requestAnimationFrame(paint);
        placeBox();
      },
      end(cancel) {
        const [dx, dy] = shift ?? [0, 0];
        if (cancel || !moved || (dx === 0 && dy === 0)) {
          end();
          return;
        }
        // Il canvas si svuota quando la pagina coi segni spostati è dipinta, come per il tratto nuovo.
        void run("draw.lassoMove", { dx, dy })
          .then(async () => {
            await ctx.doc.display(page).catch(() => null);
            await new Promise<void>((done) => {
              frame = requestAnimationFrame(() => {
                frame = 0;
                done();
              });
            });
          })
          .catch(fail)
          .finally(end);
      },
    });
  };

  life.add(ctx.pointer.claim(POINTER_PRIORITY.ink, (event) => {
    const state = ctx.state.get();
    if (state.tool !== "lasso") return false;
    if (event.button !== 0 || !event.isPrimary) return false;
    if (state.readonly || state.broken || state.mode === "lettura") return false;
    if (event.pointerType === "touch") {
      panInk(ctx, event);
      return true;
    }
    ctx.pane.scroller.focus({ preventScroll: true });
    const at = pageUnder(ctx, event);
    const b = bounds();
    if (b && at) {
      const m = 4 / ctx.pane.view().u;
      const y = at.y + (ctx.pane.view().tops[at.page] ?? 0);
      if (at.x >= b[0] - m && at.x <= b[2] + m && y >= b[1] - m && y <= b[3] + m) {
        move(event);
        return true;
      }
    }
    if (replay.playing()) replay.stop();
    drop();
    if (at !== null) loop(event, at.page);
    return true;
  }));

  // Un cambio d'altri (Annulla, un'altra vista, il file riletto) lascia i segni presi: il motore li ha già lasciati.
  life.add(ctx.doc.subscribe(() => {
    if (!taken || pending > 0) return;
    const was = taken.revision;
    void ctx.doc.objects({ pos: [] }).then((answer) => {
      if (taken && pending === 0 && taken.revision === was && answer.revision !== was) leave();
    }).catch(() => {});
  }));
  // L'inchiostro nascosto non si prende (`dxInkHide`); Riproduci lo nasconde da sé.
  life.add(engine.subscribe(() => {
    if (taken && engine.ink().hidden && !replay.playing()) drop();
  }));
  life.add(ctx.state.subscribe((now, before) => {
    if (before.tool === "lasso" && now.tool !== "lasso") {
      if (replay.playing()) replay.stop();
      drop();
    } else if (taken && now.ink !== before.ink) syncBar();
  }));
  let scrolled = 0;
  life.listen(ctx.pane.scroller, "scroll", () => {
    if (scrolled === 0 && bar) scrolled = requestAnimationFrame(() => {
      scrolled = 0;
      placeBar();
    });
  }, { passive: true });
  life.add(() => {
    if (scrolled !== 0) cancelAnimationFrame(scrolled);
  });

  const convert = async (join = false): Promise<{ count: number; shape: string | null }> => {
    const b = bounds();
    const page = taken?.page ?? 0;
    pending++;
    try {
      const outcome = await ctx.doc.cmd("draw.convertInk", {}, join ? { join: true } : undefined);
      const result = outcome.result as (Converted & { converted?: { shape: string }[] }) | null;
      // Le punte delle frecce se ne vanno: le posizioni cambiano, si riprende il riquadro di prima.
      if (taken && b) {
        const top = ctx.pane.view().tops[page] ?? 0;
        await take(page, rectRing([b[0] - 1, b[1] - top - 1, b[2] + 1, b[3] - top + 1]));
      }
      return { count: result?.count ?? 0, shape: result?.converted?.[0]?.shape ?? null };
    } finally {
      pending--;
    }
  };

  return {
    taken: () => taken?.objects ?? null,
    convert,
    drop,
    sync: () => {
      if (taken) syncBar();
    },
    dispose() {
      life.close();
      if (taken) drop();
      leave();
    },
  };
}
