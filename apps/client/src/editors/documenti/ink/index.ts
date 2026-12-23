// La parte «ink» del documento (T30): l'astuccio della sezione Disegna, il tratto a mano, la gomma, il lazo
// dei segni con la sua barretta, e i comandi del menu Disegna: Riproduci, Trasforma in forma, Forma
// automatica, Nascondi l'inchiostro. Il lazo degli oggetti (Alt e trascinare) resta della parte «objects».
import { t } from "../../../i18n/strings";
import type { Disposer, DxPartContext } from "../context";
import { DocWorkerCallError, placeLost } from "../engine/client";
import type { DocObject } from "../engine/protocol";
import { createInkEngineState } from "./engine-state";
import { mountErase } from "./erase";
import { mountLasso, shapeName } from "./lasso";
import { createReplay, marksOf, type ReplayMark } from "./replay";
import { mountStrip } from "./strip";
import { mountStroke, type Notify } from "./stroke";
import { docInkText } from "./strings";

export interface InkOptions {
  readonly notify: Notify;
}

const noShape = (error: unknown): boolean => error instanceof DocWorkerCallError && error.message.includes("looks like a shape");

export function mount(ctx: DxPartContext, options: InkOptions): Disposer {
  const { notify } = options;
  const engine = createInkEngineState(ctx);
  const strip = mountStrip(ctx, engine);
  const stroke = mountStroke(ctx, engine, notify);
  const erase = mountErase(ctx, engine, notify);
  const replay = createReplay(ctx, (playing) => {
    ctx.state.set({ inkPlay: playing });
    lasso.sync();
    if (!playing) void engine.refresh();
  });
  const lasso = mountLasso(ctx, engine, replay, notify);

  const hide = ctx.bus.on("ink:hide", () => {
    if (replay.playing()) replay.stop();
    const hidden = engine.ink().hidden;
    void ctx.doc
      .cmd("review.hideInk", { value: !hidden })
      .then(() => {
        notify(docInkText(hidden ? "visible" : "hidden"));
        return engine.refresh();
      })
      .catch((error: unknown) => placeLost(error) || notify(docInkText("failed"), "guasto"));
  });

  // Riproduci: i segni presi, o tutti quelli del documento; di nuovo il comando lo ferma.
  const play = ctx.bus.on("ink:replay", () => {
    if (replay.playing()) {
      replay.stop();
      return;
    }
    const taken = lasso.taken();
    const marks = async (): Promise<{ play: ReplayMark[]; still: ReplayMark[] }> => {
      const pages = ctx.pane.view().tops.length;
      const all: DocObject[] = [];
      for (let page = 0; page < pages; page++) {
        for (const object of (await ctx.doc.objects({ page })).objects) if (object) all.push(object);
      }
      if (!taken) return { play: marksOf(all), still: [] };
      // Gli altri segni restano fermi sul canvas: la pagina intanto nasconde tutto l'inchiostro.
      const key = (object: DocObject): string => JSON.stringify(object.pos);
      const chosen = new Set(taken.map(key));
      return { play: marksOf(taken), still: marksOf(all.filter((object) => !chosen.has(key(object)))) };
    };
    void marks()
      .then(({ play: list, still }) => replay.start(list, still))
      .catch(() => notify(docInkText("marksFailed"), "guasto"));
  });

  // Trasforma in forma: i segni presi, o tutti, pagina per pagina, in un passo solo di Annulla.
  const shapes = ctx.bus.on("ink:shapes", () => {
    if (replay.playing()) replay.stop();
    const report = (count: number, shape: string | null): void => {
      if (count === 0) notify(t("pen_case.shape.none"));
      else if (count === 1) notify(t("pen_case.shape.became_one", { shape: shapeName(shape ?? "") }));
      else notify(t("pen_case.shape.became_many", { n: count }));
    };
    const everywhere = async (): Promise<{ count: number; shape: string | null }> => {
      const view = ctx.pane.view();
      let count = 0;
      let shape: string | null = null;
      try {
        for (let page = 0; page < view.tops.length; page++) {
          const w = view.widths[page] ?? 0;
          const h = view.heights[page] ?? 0;
          const outcome = await ctx.doc.cmd("draw.lasso", { page, points: [[0, 0], [w, 0], [w, h], [0, h]] });
          if (((outcome.result as { count?: number } | null)?.count ?? 0) === 0) continue;
          try {
            const done = await ctx.doc.cmd("draw.convertInk", {}, count > 0 ? { join: true } : undefined);
            const result = done.result as { count?: number; converted?: { shape: string }[] } | null;
            if (count === 0) shape = result?.converted?.[0]?.shape ?? null;
            count += result?.count ?? 0;
          } catch (error) {
            if (!noShape(error)) throw error;
          }
        }
      } finally {
        await ctx.doc.cmd("draw.lasso", { clear: true }).catch(() => {});
      }
      return { count, shape };
    };
    const job = lasso.taken() ? lasso.convert() : everywhere();
    void job
      .then(({ count, shape }) => report(count, shape))
      .catch((error: unknown) => {
        if (noShape(error)) report(0, null);
        else if (!placeLost(error)) notify(docInkText("marksFailed"), "guasto");
      });
  });

  // Forma automatica: il comando parte subito, prima che la barra rilegga lo stato (il worker risponde in fila).
  const auto = ctx.bus.on("ink:auto", () => {
    const on = !engine.ink().auto;
    void ctx.doc
      .cmd("draw.inkToShape", { value: on })
      .then(() => {
        notify(docInkText(on ? "autoOn" : "autoOff"));
        return engine.refresh();
      })
      .catch((error: unknown) => placeLost(error) || notify(docInkText("autoFailed"), "guasto"));
  });

  return () => {
    auto();
    shapes();
    play();
    hide();
    replay.dispose();
    lasso.dispose();
    erase();
    stroke();
    strip.dispose();
    engine.dispose();
  };
}
