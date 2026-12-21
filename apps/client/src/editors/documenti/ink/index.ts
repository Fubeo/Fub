// La parte «ink» del documento (T30): l'astuccio della sezione Disegna, il
// tratto a mano, la gomma e «Nascondi l'inchiostro». Il lazo è della parte
// degli oggetti (i tratti sono forme del documento): l'astuccio lo mette in
// mano con `DX_LASSO_TOOL`.
import type { Disposer, DxPartContext } from "../context";
import { createInkEngineState } from "./engine-state";
import { mountErase } from "./erase";
import { mountStrip } from "./strip";
import { mountStroke, type Notify } from "./stroke";
import { docInkText } from "./strings";

export interface InkOptions {
  readonly notify: Notify;
}

export function mount(ctx: DxPartContext, options: InkOptions): Disposer {
  const engine = createInkEngineState(ctx);
  const strip = mountStrip(ctx, engine);
  const stroke = mountStroke(ctx, engine, options.notify);
  const erase = mountErase(ctx, options.notify);
  const hide = ctx.bus.on("ink:hide", () => {
    const hidden = engine.ink().hidden;
    void ctx.doc
      .cmd("review.hideInk", { value: !hidden })
      .then(() => {
        options.notify(docInkText(hidden ? "visible" : "hidden"));
        return engine.refresh();
      })
      .catch(() => options.notify(docInkText("failed"), "guasto"));
  });
  return () => {
    hide();
    erase();
    stroke();
    strip.dispose();
    engine.dispose();
  };
}
