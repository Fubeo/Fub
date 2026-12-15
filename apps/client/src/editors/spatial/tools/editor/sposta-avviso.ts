// La pastiglia accanto al puntatore e il suggerimento sulla tavola mentre si
// sposta nel Semplice (Piano 8 T5). Dal prototipo: `svg-v27.js` 747–755
// (`svzMoveLive`, `svzMoveEnd`) e `svg-v27.css` 175–178 (`.svz-pill`,
// `.svz-hint`); le classi dell'app sono `draw-move-pill` e `draw-move-hint`.
// Le due scritte non vanno allo screen reader mentre si trascina: al rilascio
// lo dice l'annuncio.
import { toScreen } from "../../view";
import { t } from "../../strings";
import type { EditorContext } from "./context";
import { resolvedLanguage } from "../../../../i18n/strings";
import { formatMovePill, traslazioneDi } from "./sposta-copia";
import type { MotoreGesture } from "./types";

export interface MoveHintHandle {
  readonly pillEl: HTMLElement;
  readonly hintEl: HTMLElement;
  update(opts: {
    readonly clientX: number;
    readonly clientY: number;
    readonly dx: number;
    readonly dy: number;
    readonly alt: boolean;
    readonly formatCoord?: (v: number) => string;
  }): void;
  hide(): void;
  destroy(): void;
}

/// Pastiglia e suggerimento in `host`, costruiti con nodi (`kbd`, `span`),
/// mai con `innerHTML`.
export function createMoveFeedback(host: HTMLElement): MoveHintHandle {
  const doc = host.ownerDocument;
  const pillEl = doc.createElement("div");
  pillEl.className = "draw-move-pill";
  pillEl.setAttribute("aria-hidden", "true");
  pillEl.hidden = true;
  const hintEl = doc.createElement("div");
  hintEl.className = "draw-move-hint";
  hintEl.setAttribute("aria-hidden", "true");
  hintEl.hidden = true;

  const kbd = (text: string): HTMLElement => {
    const el = doc.createElement("kbd");
    el.textContent = text;
    return el;
  };
  // Come il prototipo: `<kbd>Alt</kbd> lascia una copia <span>· <kbd>Maiusc</kbd>
  // dritto</span>`, e con Alt `<kbd>Alt</kbd> Lasci una copia <span>· poi
  // <kbd>Ctrl D</kbd> la ripete</span>`: lo `span` è la parte tenue.
  // Si ridipinge se cambia Alt o la lingua.
  let dipinto = "";
  const paintHint = (alt: boolean): void => {
    const chiave = `${alt}|${resolvedLanguage()}`;
    if (dipinto === chiave) return;
    dipinto = chiave;
    const tenue = doc.createElement("span");
    if (alt) tenue.append(`· ${t("draw.cornice.move.hint.then")} `, kbd(t("draw.cornice.move.key.repeat")), ` ${t("draw.cornice.move.hint.repeats")}`);
    else tenue.append("· ", kbd(t("draw.cornice.move.key.straight")), ` ${t("draw.cornice.move.hint.straight")}`);
    hintEl.replaceChildren(kbd("Alt"), ` ${t(alt ? "draw.cornice.move.hint.copying" : "draw.cornice.move.hint.copy")} `, tenue);
  };

  host.append(pillEl, hintEl);
  return {
    pillEl,
    hintEl,
    update(opts) {
      const hostRect = host.getBoundingClientRect();
      pillEl.textContent = formatMovePill(opts.dx, opts.dy, opts.formatCoord);
      // Sul puntatore: lo scarto lo dà `translate` nel tema (14 px a destra,
      // sopra di una volta e mezza la sua altezza), come `svzMoveLive`.
      pillEl.style.setProperty("left", `${Math.round(opts.clientX - hostRect.left)}px`);
      pillEl.style.setProperty("top", `${Math.round(opts.clientY - hostRect.top)}px`);
      pillEl.hidden = false;
      paintHint(opts.alt);
      hintEl.hidden = false;
    },
    hide() {
      pillEl.hidden = true;
      hintEl.hidden = true;
    },
    destroy() {
      pillEl.remove();
      hintEl.remove();
    },
  };
}

/// L'anteprima di uno spostamento del motore nel Semplice: la pastiglia sul
/// punto dove è il puntatore, con la traslazione che il motore ha applicato
/// (griglia, guide, Maiusc dritto compresi).
export function pastigliaDelMotore(ctx: Pick<EditorContext, "workspace" | "folio" | "moveFeedback" | "surface" | "camera" | "alt">, g: MotoreGesture): void {
  if (g.tool !== "select" || g.intent !== "move" || ctx.workspace !== "simple" || ctx.folio !== undefined || ctx.moveFeedback === null || g.last === null) return;
  const mossa = traslazioneDi(g.matrix);
  if (mossa === null) return;
  const box = ctx.surface.getBoundingClientRect();
  const [sx, sy] = toScreen(ctx.camera, [g.last.x, g.last.y]);
  ctx.moveFeedback.update({ clientX: box.left + sx, clientY: box.top + sy, dx: mossa[0], dy: mossa[1], alt: ctx.alt });
}
