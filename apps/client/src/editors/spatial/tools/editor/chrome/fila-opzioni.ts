// La fila delle opzioni dello strumento nella cornice (`svzOptsPaint` di `svg-v27.js` 537–620,
// Piano 8 T11 + T23): nome dello strumento, 4 colori + «Altri colori», pulsante spessore con
// scheda versione A, `.segm` «Riempimento» Vuoto/Tinta/Pieno per le cinque forme (T23),
// levigatura per penna/evidenziatore e passi Raggio/Lati/Punte.

import { createSegm, type SegmHandle } from "../../../../../kit/segm";
import { openLifetime, type Lifetime } from "../../../../../ui/lifetime";
import { MAX_PEN_SIZE, MIN_PEN_SIZE } from "../../../../../ink/pens";
import { currentShapes, currentWidths, saveShapes, saveWidths, SHAPE_LIMITS } from "../../../preferences";
import { inviaOpzioneFormaSemplice } from "../../../motore/strumenti-semplice";
import { formaConRiempimento } from "../../../motore/stile-forme";
import { t } from "../../../strings";
import { PALETTE } from "../../palette";
import type { ToolId } from "../../registry";
import { formatWidthNumber, pxToUnit } from "../spessore";
import type { EditorContext } from "../context";
import type { Riempimento } from "../types";
import { openWidthCard, type WidthCardHandle } from "./scheda-spessore";

export type SmoothingLevel = "poca" | "media" | "molta";

export function smoothingFromAmount(amount: number | undefined): SmoothingLevel | null {
  if (!amount || amount <= 0) return "poca";
  if (Math.abs(amount - 0.3) < 0.05) return "media";
  if (Math.abs(amount - 0.6) < 0.05) return "molta";
  return null;
}

export function amountForSmoothing(level: SmoothingLevel): number {
  if (level === "media") return 0.3;
  if (level === "molta") return 0.6;
  return 0;
}

export function radiusStep(current: number): number {
  return current >= 40 ? 10 : current >= 10 ? 4 : 1;
}

export function optsVisibleForTool(tool: ToolId, editable: boolean, compact: boolean): boolean {
  if (!editable || compact) return false;
  return (
    tool === "pen" ||
    tool === "highlighter" ||
    tool === "rect" ||
    tool === "roundedRect" ||
    tool === "ellipse" ||
    tool === "polygon" ||
    tool === "star" ||
    tool === "line" ||
    tool === "arrow" ||
    tool === "eyedropper"
  );
}

export interface ToolOptionsRowHandle {
  readonly element: HTMLElement;
  sync(): void;
  closePopups(): void;
  destroy(): void;
}

export interface ToolOptionsRowDeps {
  readonly host: HTMLElement;
  readonly ctx: EditorContext;
  readonly onOpenColor?: (anchor: HTMLElement) => void;
  readonly lifetime: Lifetime;
}

export function createToolOptionsRow(deps: ToolOptionsRowDeps): ToolOptionsRowHandle {
  const { host, ctx, lifetime } = deps;
  const doc = host.ownerDocument;
  const el = doc.createElement("div");
  el.className = "draw-opzioni";
  el.setAttribute("role", "group");
  el.setAttribute("aria-label", t("draw.cornice.opts.label"));
  el.hidden = true;
  host.append(el);

  let rowLife: Lifetime | null = null;
  let widthCard: WidthCardHandle | null = null;
  let fillSegm: SegmHandle | null = null;
  let renderedSignature = "";

  const closePopups = () => {
    widthCard?.close();
    widthCard = null;
  };

  const fourColors = (currentColor: string): readonly string[] => {
    const base = PALETTE.slice(0, 4).map((s) => s.color);
    const norm = currentColor.toLowerCase();
    if (base.some((c) => c.toLowerCase() === norm)) return base;
    return [base[0]!, base[1]!, base[2]!, currentColor];
  };

  const makeSep = (): HTMLElement => {
    const sep = doc.createElement("i");
    sep.className = "draw-opzioni-sep";
    sep.setAttribute("aria-hidden", "true");
    return sep;
  };

  const makeShapeStepper = (
    kind: "radius" | "sides" | "points",
    label: string,
    life: Lifetime,
  ): HTMLElement => {
    const [min, max] = SHAPE_LIMITS[kind];
    const wrap = doc.createElement("span");
    wrap.className = "draw-opzioni-step";
    const lbl = doc.createElement("span");
    lbl.className = "draw-opzioni-lbl";
    lbl.textContent = label;

    const minus = doc.createElement("button");
    minus.type = "button";
    minus.className = "draw-opzioni-step-b";
    minus.textContent = "−";
    minus.setAttribute("aria-label", `${label} −`);

    const val = doc.createElement("span");
    val.className = "draw-opzioni-step-v";

    const plus = doc.createElement("button");
    plus.type = "button";
    plus.className = "draw-opzioni-step-b";
    plus.textContent = "+";
    plus.setAttribute("aria-label", `${label} +`);

    const paintVal = () => {
      const cur = currentShapes()[kind];
      val.textContent = String(cur);
      minus.disabled = cur <= min;
      plus.disabled = cur >= max;
    };

    const bump = (dir: -1 | 1) => {
      const cur = currentShapes()[kind];
      const delta = kind === "radius" ? radiusStep(cur) * dir : dir;
      const next = Math.max(min, Math.min(max, cur + delta));
      const saved = saveShapes({ [kind]: next });
      inviaOpzioneFormaSemplice(ctx.opzioneMotore, ctx.tool, saved);
      paintVal();
    };

    life.listen(minus, "click", () => bump(-1));
    life.listen(plus, "click", () => bump(1));
    paintVal();
    wrap.append(lbl, minus, val, plus);
    return wrap;
  };

  const motoreForma = (): boolean =>
    typeof ctx.motoreTool === "string" && formaConRiempimento({ engine: { id: ctx.motoreTool } });

  const currentSignature = (onlyMotoreFill: boolean): string => {
    if (onlyMotoreFill) {
      return `motore|${ctx.motoreTool}|${ctx.workspace}|${ctx.shapeFill}`;
    }
    const st = ctx.style();
    const u = currentWidths().unit[ctx.workspace];
    return `${ctx.tool}|${ctx.workspace}|${st.color}|${st.width}|${ctx.shapeFill}|${u}|${ctx.grid.steady?.amount ?? 0}`;
  };

  const makeFillSegm = (life: Lifetime): SegmHandle =>
    createSegm({
      label: t("draw.cornice.fill"),
      choices: [
        { value: "vuoto", label: t("draw.cornice.fill.vuoto") },
        { value: "tinta", label: t("draw.cornice.fill.tinta") },
        { value: "pieno", label: t("draw.cornice.fill.pieno") },
      ],
      value: ctx.shapeFill,
      lifetime: life,
      onChange: (val) => {
        ctx.shapeFill = val as Riempimento;
        renderedSignature = currentSignature(motoreForma());
      },
    });

  const sync = () => {
    // Con uno strumento del motore scelto la fila è nella testata (`fila-motore.ts`),
    // tranne il solo `.segm` del riempimento (col separatore) per le cinque forme (T23).
    const onlyMotoreFill = motoreForma() && ctx.editable() && !ctx.compact;
    const show = onlyMotoreFill || (!ctx.motoreTool && optsVisibleForTool(ctx.tool, ctx.editable(), !!ctx.compact));
    el.hidden = !show;
    if (!show) {
      closePopups();
      rowLife?.close();
      rowLife = null;
      fillSegm = null;
      renderedSignature = "";
      return;
    }

    if (onlyMotoreFill) {
      closePopups();
      const sig = currentSignature(true);
      if (sig === renderedSignature) return;
      renderedSignature = sig;
      rowLife?.close();
      rowLife = openLifetime();
      fillSegm = makeFillSegm(rowLife);
      const frag = doc.createDocumentFragment();
      frag.append(makeSep(), fillSegm.element);
      el.replaceChildren(frag);
      el.removeAttribute("data-fold");
      return;
    }

    const style = ctx.style();
    const widths = currentWidths();
    const unit = widths.unit[ctx.workspace];
    const sig = currentSignature(false);
    if (sig === renderedSignature) {
      widthCard?.syncZoom(ctx.camera.scale);
      return;
    }
    renderedSignature = sig;
    rowLife?.close();
    rowLife = openLifetime();
    fillSegm = null;

    const frag = doc.createDocumentFragment();

    // Nome strumento
    const nameEl = doc.createElement("span");
    nameEl.className = "draw-opzioni-nome";
    nameEl.textContent = t(ctx.toolLabel(ctx.tool));
    frag.append(nameEl);

    if (ctx.tool === "eyedropper") {
      frag.append(makeSep());
      const hint = doc.createElement("span");
      hint.className = "draw-opzioni-lbl";
      hint.textContent = t("draw.cornice.opts.eyedropper_hint");
      frag.append(hint);
      el.replaceChildren(frag);
      return;
    }

    frag.append(makeSep());

    // 4 colori + Altri colori
    const colors = fourColors(style.color);
    for (const color of colors) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = "draw-opzioni-col";
      btn.style.setProperty("--c", color);
      btn.setAttribute("aria-label", color);
      btn.setAttribute("aria-pressed", String(color.toLowerCase() === style.color.toLowerCase()));
      rowLife.listen(btn, "click", () => {
        ctx.setColor(color);
        sync();
      });
      frag.append(btn);
    }

    const moreBtn = doc.createElement("button");
    moreBtn.type = "button";
    moreBtn.className = "draw-opzioni-more";
    moreBtn.textContent = "+";
    moreBtn.setAttribute("aria-label", t("draw.cornice.opts.more_colors"));
    rowLife.listen(moreBtn, "click", () => {
      if (deps.onOpenColor) deps.onOpenColor(moreBtn);
      else ctx.colorWell.element.querySelector<HTMLButtonElement>("button")?.click();
    });
    frag.append(moreBtn, makeSep());

    // Pulsante spessore → apre la scheda versione A
    const widthBtn = doc.createElement("button");
    widthBtn.type = "button";
    widthBtn.className = "draw-opzioni-wbtn";
    widthBtn.setAttribute("aria-label", `${t("draw.cornice.opts.width")}: ${formatWidthNumber(pxToUnit(style.width, unit))} ${unit}`);
    const dotWrap = doc.createElement("span");
    dotWrap.className = "draw-opzioni-wdot";
    const dotPx = Math.max(2, Math.min(20, style.width * ctx.camera.scale));
    dotWrap.style.setProperty("--d", `${Math.round(dotPx * 10) / 10}px`);
    dotWrap.style.setProperty("--c", style.color);

    const valSpan = doc.createElement("span");
    valSpan.className = "draw-opzioni-wval";
    valSpan.append(doc.createTextNode(formatWidthNumber(pxToUnit(style.width, unit))));
    const unitSmall = doc.createElement("small");
    unitSmall.textContent = unit;
    valSpan.append(unitSmall);
    widthBtn.append(dotWrap, valSpan);

    rowLife.listen(widthBtn, "click", () => {
      if (widthCard !== null) {
        closePopups();
        return;
      }
      const isPen = ctx.tool === "pen" || ctx.tool === "highlighter";
      const curW = currentWidths();
      widthCard = openWidthCard({
        anchor: widthBtn,
        widthPx: ctx.style().width,
        unit: curW.unit[ctx.workspace],
        zoom: ctx.camera.scale,
        color: ctx.style().color,
        mine: curW.mine,
        ...(isPen ? { bounds: { minPx: MIN_PEN_SIZE, maxPx: MAX_PEN_SIZE } } : {}),
        onWidthChange: (nextPx) => {
          ctx.setWidth(nextPx);
          ctx.syncPenOptions();
          sync();
        },
        onUnitChange: (nextUnit) => {
          saveWidths({ unit: { ...currentWidths().unit, [ctx.workspace]: nextUnit } });
          sync();
        },
        onMineChange: (nextMine) => {
          saveWidths({ mine: nextMine });
        },
        lifetime,
      });
    });
    frag.append(widthBtn);

    // T23: Riempimento Vuoto / Tinta / Pieno per le cinque forme
    if (formaConRiempimento(ctx.tool)) {
      frag.append(makeSep());
      fillSegm = makeFillSegm(rowLife);
      frag.append(fillSegm.element);
    }

    // T11: Levigatura per Penna ed Evidenziatore
    if (ctx.tool === "pen" || ctx.tool === "highlighter") {
      frag.append(makeSep());
      const lbl = doc.createElement("span");
      lbl.className = "draw-opzioni-lbl";
      lbl.textContent = t("draw.cornice.opts.smoothing");
      const currentLevel = smoothingFromAmount(ctx.grid.steady?.amount);
      const smSegm = createSegm({
        label: t("draw.cornice.opts.smoothing"),
        choices: [
          { value: "poca", label: t("draw.cornice.opts.smoothing.poca") },
          { value: "media", label: t("draw.cornice.opts.smoothing.media") },
          { value: "molta", label: t("draw.cornice.opts.smoothing.molta") },
        ],
        value: currentLevel ?? "",
        lifetime: rowLife,
        onChange: (val) => {
          const amount = amountForSmoothing(val as SmoothingLevel);
          const prev = ctx.grid.steady ?? { amount: 0, string: false };
          ctx.changeGrid({ ...ctx.grid, steady: { ...prev, amount } });
        },
      });
      frag.append(lbl, smSegm.element);
    }

    // T11 + T4: Raggio / Lati / Punte
    if (ctx.tool === "roundedRect") {
      frag.append(makeSep(), makeShapeStepper("radius", t("draw.cornice.opts.radius"), rowLife));
    } else if (ctx.tool === "polygon") {
      frag.append(makeSep(), makeShapeStepper("sides", t("draw.cornice.opts.sides"), rowLife));
    } else if (ctx.tool === "star") {
      frag.append(makeSep(), makeShapeStepper("points", t("draw.cornice.opts.points"), rowLife));
    }

    el.replaceChildren(frag);
    const stageWidth = host.clientWidth;
    el.toggleAttribute("data-fold", stageWidth > 0 && el.scrollWidth > stageWidth - 24);
  };

  ctx.syncShapeFill = () => {
    if (fillSegm === null) return;
    fillSegm.set(ctx.shapeFill, false);
    renderedSignature = currentSignature(motoreForma());
  };

  lifetime.add(() => {
    closePopups();
    rowLife?.close();
    el.remove();
  });

  return {
    element: el,
    sync,
    closePopups,
    destroy() {
      closePopups();
      rowLife?.close();
      el.remove();
    },
  };
}
