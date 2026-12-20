// I segni del correttore sulla carta (T31): un'ondina sotto ogni pezzo, in `.dx-marks`, con le misure in
// punti che `skin/docx.css` moltiplica per `--u`. Lo stile passa dal CSSOM, mai dall'attributo `style`,
// che la CSP dell'app rifiuta.
import type { DxPartContext } from "../context";
import { boxStyle, pointAt } from "../geometry";
import type { SurfacePoint } from "../../core/registry";
import type { SelectionBox } from "../../core/editor-actions";
import type { ProofMark } from "./proof";

/** Quanto sotto la parola il puntatore prende ancora il segno, in px: l'ondina sta lì. */
const UNDER_PX = 4;
/** Uno spazio largo almeno quanto questa parte dell'altezza della riga: da qui quanti ne servono a riempire la parola. */
const SPACE_PER_HEIGHT = 0.15;

export interface ProofMarks {
  paint(marks: readonly ProofMark[]): void;
  /** Le pagine si sono spostate (una pagina in più, un altro formato): i segni al loro posto. */
  relay(): void;
  /** Il segno sotto un punto della finestra. */
  at(point: SurfacePoint): ProofMark | null;
  /** Dove sta un segno nella finestra. */
  box(mark: ProofMark): SelectionBox;
  dispose(): void;
}

export function mountMarks(ctx: DxPartContext): ProofMarks {
  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  ctx.layers.marks.append(host);
  let shown: readonly ProofMark[] = [];
  let key = "";

  const paint = (marks: readonly ProofMark[]): void => {
    shown = marks;
    const view = ctx.pane.view();
    const all = marks.flatMap((mark) => mark.rects.map((rect) => ({ kind: mark.issue.kind, rect, style: boxStyle(view, { page: mark.page, ...rect }) })));
    const next = all.map(({ kind, style }) => `${kind} ${style}`).join("|");
    if (next === key) return;
    key = next;
    host.replaceChildren(...all.map(({ kind, rect, style }) => {
      const i = document.createElement("i");
      i.className = "dx-r dx-proof";
      i.dataset.kind = kind;
      i.style.cssText = style;
      // L'ondina è la sottolineatura di questi spazi: il browser la disegna come nelle note. Dopo gli spazi
      // serve una lettera (trasparente, tagliata oltre la parola): sotto soli spazi Chromium ritaglia
      // l'ondina al riquadro della riga, e non se ne vede niente.
      i.textContent = `${"\u00a0".repeat(Math.ceil(rect.w / Math.max(1, rect.h * SPACE_PER_HEIGHT)) + 1)}x`;
      return i;
    }));
  };

  return {
    paint,
    relay: () => paint(shown),
    at(point) {
      const view = ctx.pane.view();
      const stage = ctx.layers.stage.getBoundingClientRect();
      const p = pointAt(view, (point.x - stage.left) / view.u, (point.y - stage.top) / view.u);
      return shown.find((mark) => mark.page === p.page && mark.rects.some((r) =>
        p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h + UNDER_PX / view.u)) ?? null;
    },
    box(mark) {
      const view = ctx.pane.view();
      const stage = ctx.layers.stage.getBoundingClientRect();
      const r = mark.rects[0]!;
      const left = stage.left + r.x * view.u;
      const top = stage.top + ((view.tops[mark.page] ?? 0) + r.y) * view.u;
      return { left, top, right: left + r.w * view.u, bottom: top + r.h * view.u };
    },
    dispose: () => host.remove(),
  };
}
