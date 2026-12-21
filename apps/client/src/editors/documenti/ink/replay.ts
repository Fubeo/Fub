// Riproduci (`dxInkReplay` di `PLAN-ui/src/docx-ink.js`, `inkPlay`, `inkDur`, `inkCut` di `ink-core.js`): i
// segni tornano a scriversi sul canvas vivo, nell'ordine in cui sono nati e al passo di chi scrive. Le pause
// fra un segno e l'altro si accorciano, e un documento lungo non dura più di 12 secondi. Intanto la pagina
// nasconde l'inchiostro («Nascondi», `review.hideInk`): la lista che il motore dipinge non dice quale segno è
// quale, così il canvas porta anche quelli che non si riscrivono. Alla fine l'inchiostro si vede.
import { openLifetime } from "../../../ui/lifetime";
import type { DxPartContext } from "../context";
import type { DocInk, DocObject } from "../engine/protocol";
import { clearLive, fillInk, INK_ALPHA, liveCanvas, liveFrame } from "./live";
import { inkTint } from "./strip";

/** La pausa fra un segno e il seguente, in millisecondi. */
const GAP = 180;
/** Il passo di chi scrive, in punti al millisecondo, per i segni senza i loro tempi. */
const PACE = 0.35;
const MIN_DURATION = 120;
/** Più di così (in millisecondi, alla velocità di chi scrive) e la riproduzione accelera. */
const LONGEST = 12000;
const MIN_SPEED = 1.4;

type Path = readonly (readonly [number, number])[];

export interface ReplayMark {
  readonly page: number;
  readonly ink: DocInk;
}

/** La lunghezza dei percorsi di un segno, in punti. */
export function inkLength(paths: readonly Path[]): number {
  let total = 0;
  for (const path of paths) {
    for (let i = 1; i < path.length; i++) total += Math.hypot(path[i]![0] - path[i - 1]![0], path[i]![1] - path[i - 1]![1]);
  }
  return total;
}

/** I percorsi tagliati dopo `want` punti di lunghezza: il segno a metà. */
export function cutPaths(paths: readonly Path[], want: number): Path[] {
  const out: Path[] = [];
  let left = want;
  for (const path of paths) {
    if (path.length === 0) continue;
    const kept: [number, number][] = [[path[0]![0], path[0]![1]]];
    for (let i = 1; i < path.length; i++) {
      const [ax, ay] = path[i - 1]!;
      const [bx, by] = path[i]!;
      const step = Math.hypot(bx - ax, by - ay);
      if (step >= left) {
        const k = step > 0 ? left / step : 0;
        kept.push([ax + (bx - ax) * k, ay + (by - ay) * k]);
        out.push(kept);
        return out;
      }
      left -= step;
      kept.push([bx, by]);
    }
    out.push(kept);
  }
  return out;
}

/** In che ordine si riscrivono: come sono nati; quelli senza ordine (di un altro programma) prima. */
export function playOrder(marks: readonly ReplayMark[]): ReplayMark[] {
  return marks
    .map((mark, i) => ({ mark, i }))
    .sort((a, b) => (a.mark.ink.order ?? -1) - (b.mark.ink.order ?? -1) || a.i - b.i)
    .map(({ mark }) => mark);
}

export interface InkReplay {
  playing(): boolean;
  /** Riscrive `play`; `still` sono gli altri segni, che il canvas porta fermi. */
  start(play: readonly ReplayMark[], still: readonly ReplayMark[]): Promise<void>;
  stop(): void;
  dispose(): void;
}

/** Gli oggetti che sono inchiostro, coi loro segni. */
export function marksOf(objects: readonly (DocObject | null)[]): ReplayMark[] {
  const out: ReplayMark[] = [];
  for (const object of objects) if (object?.ink) out.push({ page: object.page, ink: object.ink });
  return out;
}

export function createReplay(ctx: DxPartContext, onChange: (playing: boolean) => void): InkReplay {
  const canvas = liveCanvas(ctx);
  let run: { stop(): void } | null = null;

  const paintMark = (mark: ReplayMark, paths: readonly Path[]): void => {
    const g = liveFrame(ctx, canvas, mark.page, { keep: true });
    if (!g) return;
    const highlighter = mark.ink.tool === "highlighter";
    const hex = `#${mark.ink.color ?? "1c1f1e"}`;
    const color = highlighter ? hex : inkTint(ctx.state.get(), hex);
    for (const p of paths) fillInk(g, { k: "i", p, w: mark.ink.width, c: color, a: INK_ALPHA[mark.ink.tool] }, highlighter);
  };

  const start = async (play: readonly ReplayMark[], still: readonly ReplayMark[]): Promise<void> => {
    run?.stop();
    const list = playOrder(play);
    if (list.length === 0) return;
    const lengths = list.map((mark) => inkLength(mark.ink.paths));
    const durations = lengths.map((length) => Math.max(MIN_DURATION, length / PACE));
    const sum = durations.reduce((a, b) => a + b, 0) + GAP * (list.length - 1);
    const speed = Math.max(MIN_SPEED, sum / LONGEST);
    const life = openLifetime();
    let frame = 0;
    let begun = 0;
    let on = true;
    const finish = (): void => {
      if (!on) return;
      on = false;
      run = null;
      life.close();
      if (frame !== 0) cancelAnimationFrame(frame);
      clearLive(canvas);
      if (canvas) delete canvas.dataset.pen;
      // Prima il comando, poi l'avviso: lo stato chiesto dopo un comando lo aspetta, e trova l'inchiostro visibile.
      void ctx.doc.cmd("review.hideInk", { value: false }).catch(() => {});
      onChange(false);
    };
    run = { stop: finish };
    life.add(ctx.keys.push({ close: finish }));
    const abort = (): void => finish();
    ctx.signal.addEventListener("abort", abort, { once: true });
    life.add(() => ctx.signal.removeEventListener("abort", abort));
    onChange(true);
    if (canvas) canvas.dataset.pen = "play";
    try {
      await ctx.doc.cmd("review.hideInk", { value: true });
    } catch {
      finish();
      return;
    }
    if (!on) return;
    const tick = (now: number): void => {
      frame = 0;
      if (!on) return;
      if (begun === 0) begun = now;
      let ms = (now - begun) * speed;
      let k = 0;
      for (; k < list.length; k++) {
        if (k > 0) ms -= GAP;
        if (ms < durations[k]!) break;
        ms -= durations[k]!;
      }
      clearLive(canvas);
      for (const mark of still) paintMark(mark, mark.ink.paths);
      for (let j = 0; j < Math.min(k, list.length); j++) paintMark(list[j]!, list[j]!.ink.paths);
      if (k < list.length && ms > 0) paintMark(list[k]!, cutPaths(list[k]!.ink.paths, (lengths[k]! * ms) / durations[k]!));
      if (k >= list.length) {
        finish();
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
  };

  return {
    playing: () => run !== null,
    start,
    stop: () => run?.stop(),
    dispose: () => run?.stop(),
  };
}
