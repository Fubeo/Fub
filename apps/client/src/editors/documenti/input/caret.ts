// Il cursore e i rettangoli della selezione sopra la pagina (T24, da `dxOver` e `dxReveal` del prototipo):
// le misure vengono dal motore (`caret`, `cmd`), in punti; qui diventano `--x`, `--y`, `--w`, `--h` di
// `.dx-r`, che `skin/docx.css` moltiplica per `--u`. Il campo nascosto dell'IME e la parola che si sta
// componendo (`.dx-pre`) stanno sul cursore, così la finestra delle proposte si apre lì.
import type { DocCaret, DocRect } from "../engine/protocol";
import type { Disposer, DxPartContext, PaneView } from "../context";
import { isCollapsed } from "./selection";

export interface CaretMarks {
  /** Riporta il cursore nella vista, con un po' d'aria sopra e sotto. */
  reveal(): void;
  /** Dove sta il cursore sullo schermo, o la selezione: per i menu aperti da tastiera. */
  rect(): DOMRect;
  dispose(): void;
}

const n2 = (v: number): string => v.toFixed(2);
/** Le variabili di un rettangolo: `y` dalla cima della sua pagina, nella carta continua. */
export function boxStyle(view: PaneView, r: { readonly page: number; readonly x: number; readonly y: number; readonly w: number; readonly h: number }): string {
  return `--x:${n2(r.x)};--y:${n2((view.tops[r.page] ?? 0) + r.y)};--w:${n2(r.w)};--h:${n2(r.h)}`;
}

export function mountCaret(ctx: DxPartContext): CaretMarks {
  const over = ctx.layers.content;
  const sels = over.querySelector<HTMLElement>(".dx-sels");
  const caret = over.querySelector<HTMLElement>(".dx-caret");
  const pre = over.querySelector<HTMLElement>(".dx-pre");
  const ime = ctx.layers.ime;
  let selsKey = "";
  let caretKey = "";
  let caretStyle = "";
  let blink = false;
  let asking = false;
  let shown: DocCaret | null = null;

  const paintRects = (view: PaneView, rects: readonly DocRect[]): void => {
    const key = rects.map((r) => boxStyle(view, r)).join("|");
    if (!sels || key === selsKey) return;
    selsKey = key;
    sels.replaceChildren(
      ...rects.map((r) => {
        const i = document.createElement("i");
        i.className = "dx-r";
        i.style.cssText = boxStyle(view, r);
        return i;
      }),
    );
  };

  const paint = (): void => {
    const state = ctx.pane.caret();
    if (state === null) {
      // Dopo `setSelection` il riquadro non sa ancora dov'è il cursore: lo chiede, una volta.
      if (!asking) {
        asking = true;
        void ctx.doc.caret().then(
          () => {
            asking = false;
          },
          () => {
            asking = false;
          },
        );
      }
      return;
    }
    const view = ctx.pane.view();
    const s = ctx.state.get();
    paintRects(view, state.rects);
    const c = state.caret;
    shown = c;
    const show = c !== null && isCollapsed(state.selection) && s.mode !== "lettura" && s.tool === null && s.selectedObject === null;
    if (caret) caret.hidden = !show;
    if (!c) return;
    const key = `${c.page}|${c.x}|${c.top}`;
    // Il cursore che si sposta resta acceso: l'animazione riparte alternando i due nomi.
    if (key !== caretKey) {
      caretKey = key;
      blink = !blink;
    }
    const style = `${boxStyle(view, { page: c.page, x: c.x, y: c.top, w: 0, h: c.height })};animation-name:dx-blink${blink ? "2" : ""}`;
    // Lo stile passa dal CSSOM (`style.cssText`), mai dall'attributo `style`:
    // la CSP dell'app rifiuta gli attributi di stile che il prototipo scriveva.
    if (caret && style !== caretStyle) {
      caretStyle = style;
      caret.style.cssText = style;
    }
    const at = `--x:${n2(c.x)};--y:${n2((view.tops[c.page] ?? 0) + c.top)};--h:${n2(c.height)}`;
    ime.style.cssText = at;
    if (pre && !pre.hidden) pre.style.cssText = at;
  };

  const stopPane = ctx.pane.subscribe(paint);
  const stopState = ctx.state.subscribe((now, before) => {
    if (now.mode !== before.mode || now.tool !== before.tool || now.selectedObject !== before.selectedObject || now.zoom !== before.zoom) paint();
  });
  paint();

  const stop: Disposer[] = [stopPane, stopState];
  return {
    reveal() {
      const c = shown;
      if (!c) return;
      const view = ctx.pane.view();
      const sc = ctx.pane.scroller;
      const stage = ctx.layers.stage;
      const y0 = ((view.tops[c.page] ?? 0) + c.top) * view.u + stage.offsetTop;
      const y1 = y0 + c.height * view.u;
      const x = c.x * view.u + stage.offsetLeft;
      if (y0 < sc.scrollTop + 40) sc.scrollTop = y0 - 80;
      else if (y1 > sc.scrollTop + sc.clientHeight - 60) sc.scrollTop = y1 - sc.clientHeight + 100;
      if (x < sc.scrollLeft + 20) sc.scrollLeft = x - 60;
      else if (x > sc.scrollLeft + sc.clientWidth - 20) sc.scrollLeft = x - sc.clientWidth + 60;
    },
    rect() {
      const el = (caret && !caret.hidden ? caret : null) ?? sels?.firstElementChild ?? null;
      return (el ?? ctx.pane.scroller).getBoundingClientRect();
    },
    dispose() {
      for (const off of stop) off();
      sels?.replaceChildren();
      if (caret) caret.hidden = true;
    },
  };
}
