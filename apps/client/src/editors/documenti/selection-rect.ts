// Dove sta la selezione sullo schermo: i moduli chiesti da tastiera (un commento, un link) nascono lì.
import type { DxPartContext } from "./context";

export function selectionRect(ctx: DxPartContext): DOMRect {
  const { content } = ctx.layers;
  const caret = content.querySelector<HTMLElement>(".dx-caret");
  return ((caret && !caret.hidden ? caret : null) ?? content.querySelector(".dx-sels > *") ?? ctx.pane.scroller).getBoundingClientRect();
}
