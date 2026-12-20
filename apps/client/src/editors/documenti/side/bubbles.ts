// Le bolle dei commenti nel margine destro, all'altezza del loro testo (T29, da `dxMarks` del prototipo): in
// `.dx-marks`, come i segni del correttore. Una bolla resta lo stesso elemento finché c'è il suo commento:
// il fuoco e il filo aperto, che le sta ancorato, non si perdono quando il documento cambia.
import { animate } from "../../../moto";
import { iconEl } from "../../../ui/icons";
import { setTooltip } from "../../../ui/tooltip";
import type { DxPartContext } from "../context";
import type { SideComment } from "./data";
import { docSideText } from "./strings";

/** Metà dell'altezza di una bolla e la distanza minima fra due, in px. */
const HALF = 11;
const STEP = 24;

export interface CommentBubbles {
  /** Le bolle dei commenti; `on` è quello acceso. */
  paint(comments: readonly SideComment[], on: string | null): void;
  at(id: string): HTMLElement | null;
  /** Una bolla appena nata entra con la molla. */
  pop(id: string): void;
  dispose(): void;
}

const cut60 = (text: string): string => (text.length > 60 ? `${text.slice(0, 58)}…` : text);

export function mountBubbles(ctx: DxPartContext, open: (id: string, bubble: HTMLElement) => void): CommentBubbles {
  const host = document.createElement("div");
  ctx.layers.marks.append(host);
  const bubbles = new Map<string, { readonly el: HTMLButtonElement; key: string }>();

  const create = (id: string): HTMLButtonElement => {
    const el = document.createElement("button");
    el.type = "button";
    el.className = "dx-bub";
    el.dataset.cmOpen = id;
    el.setAttribute("aria-haspopup", "dialog");
    // Il testo sotto la bolla non prende il cursore.
    el.addEventListener("pointerdown", (event) => event.stopPropagation());
    el.addEventListener("click", () => open(id, el));
    return el;
  };

  const fill = (el: HTMLButtonElement, comment: SideComment): void => {
    const who = comment.author.trim() || docSideText("anonymous");
    el.toggleAttribute("data-done", comment.done);
    el.setAttribute("aria-label", docSideText(comment.done ? "commentOfDone" : "commentOf", { name: who }));
    setTooltip(el, `${who}: ${cut60(comment.text)}`);
    // La lettera intera, non mezzo carattere, per i nomi fuori dal piano di base.
    const check = comment.done ? iconEl("check") : null;
    el.replaceChildren(check ?? [...who][0]!);
    if (comment.replies.length > 0) {
      const n = document.createElement("i");
      n.textContent = String(comment.replies.length + 1);
      el.append(n);
    }
  };

  return {
    paint(comments, on) {
      const { mode } = ctx.state.get();
      ctx.layers.marks.dataset.paged = String(mode !== "scrittura");
      const view = ctx.pane.view();
      // Nell'ordine della carta: è anche quello di Tab.
      const placed = mode === "lettura" ? [] : comments
        .flatMap((comment) => (comment.at && view.tops[comment.at.page] !== undefined ? [{ comment, y: (view.tops[comment.at.page]! + comment.at.top + comment.at.height / 2) * view.u - HALF }] : []))
        .sort((a, b) => a.y - b.y);
      const gone = new Set(bubbles.keys());
      let last = -Infinity;
      let next = host.firstElementChild;
      for (const { comment, y } of placed) {
        // Due commenti sulla stessa riga: il secondo scende.
        const top = y < last + STEP ? y + STEP * Math.ceil((last + STEP - y) / STEP) : y;
        last = top;
        gone.delete(comment.id);
        let bubble = bubbles.get(comment.id);
        if (!bubble) bubbles.set(comment.id, (bubble = { el: create(comment.id), key: "" }));
        const { el } = bubble;
        const key = JSON.stringify([comment.author, comment.text, comment.done, comment.replies.length]);
        if (key !== bubble.key) {
          bubble.key = key;
          fill(el, comment);
        }
        el.style.top = `${top.toFixed(1)}px`;
        el.style.setProperty("--mr", String(comment.at!.margin));
        el.toggleAttribute("data-on", comment.id === on);
        // Si sposta solo chi non è al suo posto: spostare un elemento gli toglie il fuoco.
        if (el === next) next = el.nextElementSibling;
        else host.insertBefore(el, next);
      }
      for (const id of gone) {
        bubbles.get(id)!.el.remove();
        bubbles.delete(id);
      }
    },
    at: (id) => bubbles.get(id)?.el ?? null,
    pop(id) {
      const el = bubbles.get(id)?.el;
      if (el) animate(el, { from: { scale: 0.4, opacity: 0 }, spring: "soft", whenReduced: "none" });
    },
    dispose() {
      host.remove();
      bubbles.clear();
    },
  };
}
