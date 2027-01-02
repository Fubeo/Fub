// La scheda dello spessore versione A (`svzWPop` di `PLAN-ui/sorgenti/svg-v27.js` 620–695,
// Piano 8 T11): carta con numero grande, unità ciclabile `pt → px → mm`, onda col tratto
// vero allo zoom corrente, trascinamento/rotella/frecce e 6 «I tuoi spessori».

import type { PopoverAnchor } from "../../../../../kit/popover";
import { openLifetime, type Lifetime } from "../../../../../ui/lifetime";
import { showContextMenu } from "../../../../../ui/menu";
import { t } from "../../../strings";
import {
  clampWidthPx,
  formatWidthNumber,
  nextWidthUnit,
  parseWidthInput,
  pxToUnit,
  unitToPx,
  widthStep,
  type WidthUnit,
} from "../spessore";
import type { LatoStrumenti } from "../foglio-vuoto";
import { openFloatingSheet, type FloatingSheetHandle } from "./fogli";

const SVG_NS = "http://www.w3.org/2000/svg";

export interface WidthCardOptions {
  readonly anchor: PopoverAnchor;
  readonly side?: LatoStrumenti;
  readonly widthPx: number;
  readonly unit: WidthUnit;
  readonly zoom: number;
  readonly color: string;
  readonly mine: readonly number[];
  readonly bounds?: { readonly minPx: number; readonly maxPx: number };
  readonly onWidthChange: (nextPx: number) => void;
  readonly onUnitChange: (nextUnit: WidthUnit) => void;
  readonly onMineChange: (nextMine: readonly number[]) => void;
  /// La scheda si è chiusa, da sé o da chi l'ha aperta.
  readonly onClose?: () => void;
  readonly lifetime?: Lifetime;
}

export interface WidthCardHandle extends FloatingSheetHandle {
  syncZoom(zoom: number): void;
}

export function openWidthCard(opts: WidthCardOptions): WidthCardHandle {
  const life = opts.lifetime?.child() ?? openLifetime();
  const doc = document;

  let widthPx = opts.widthPx;
  let unit: WidthUnit = opts.unit;
  let zoom = opts.zoom;
  let mine = [...opts.mine];

  const wrap = doc.createElement("div");
  wrap.className = "draw-spessore";

  // La carta con numero grande, unità, hint e onda SVG
  const paper = doc.createElement("div");
  paper.className = "draw-spessore-carta";

  const numBox = doc.createElement("div");
  numBox.className = "draw-spessore-num";

  const input = doc.createElement("input");
  input.type = "text";
  input.inputMode = "decimal";
  input.setAttribute("aria-label", t("draw.cornice.opts.width"));

  const unitBtn = doc.createElement("button");
  unitBtn.type = "button";
  unitBtn.setAttribute("aria-label", t("draw.cornice.opts.width"));

  numBox.append(input, unitBtn);

  const hint = doc.createElement("span");
  hint.className = "draw-spessore-hint";
  hint.textContent = t("draw.cornice.width.drag_hint");

  const zoomNote = doc.createElement("span");
  zoomNote.className = "draw-spessore-zoom";

  const waveSvg = doc.createElementNS(SVG_NS, "svg");
  waveSvg.setAttribute("viewBox", "0 0 240 52");
  waveSvg.setAttribute("aria-hidden", "true");
  const wavePath = doc.createElementNS(SVG_NS, "path");
  wavePath.setAttribute("d", "M16 32 C 62 12, 118 48, 166 24 S 212 18, 226 30");
  wavePath.setAttribute("fill", "none");
  wavePath.setAttribute("stroke-linecap", "round");
  wavePath.setAttribute("stroke-linejoin", "round");
  waveSvg.append(wavePath);

  paper.append(numBox, hint, waveSvg, zoomNote);

  // I tuoi spessori
  const heading = doc.createElement("div");
  heading.className = "draw-spessore-h";
  heading.textContent = t("draw.cornice.width.mine");

  const mineRow = doc.createElement("div");
  mineRow.className = "draw-spessore-miei";

  const renderWave = () => {
    const pxOnScreen = Math.max(0.3, Math.min(90, widthPx * zoom));
    wavePath.setAttribute("stroke", opts.color);
    wavePath.setAttribute("stroke-width", String(Math.round(pxOnScreen * 100) / 100));
    zoomNote.textContent = t("draw.cornice.width.at_zoom", { zoom: Math.round(zoom * 100) });
  };

  const renderMine = () => {
    mineRow.replaceChildren();
    mine.forEach((pxVal, index) => {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = "draw-spessore-voce";
      btn.setAttribute("aria-pressed", String(Math.abs(pxVal - widthPx) < 0.02));

      const dotWrap = doc.createElement("span");
      dotWrap.className = "draw-spessore-dot";
      const d = Math.max(2, Math.min(20, pxVal));
      dotWrap.style.setProperty("--d", `${d}px`);
      dotWrap.style.setProperty("--c", opts.color);

      const small = doc.createElement("small");
      small.textContent = formatWidthNumber(pxToUnit(pxVal, unit));
      btn.append(dotWrap, small);

      life.listen(btn, "click", () => {
        applyWidthPx(pxVal);
      });
      life.listen(btn, "contextmenu", (ev) => {
        ev.preventDefault();
        const me = ev as MouseEvent;
        showContextMenu({ x: me.clientX, y: me.clientY }, [
          {
            label: t("draw.cornice.width.use_current"),
            run: () => {
              mine[index] = widthPx;
              opts.onMineChange([...mine]);
              renderMine();
            },
          },
        ]);
      });
      mineRow.append(btn);
    });
  };

  const syncDisplay = () => {
    input.value = formatWidthNumber(pxToUnit(widthPx, unit));
    unitBtn.textContent = unit;
    renderWave();
    renderMine();
  };

  const applyWidthPx = (nextRawPx: number) => {
    const clamped = clampWidthPx(nextRawPx, unit, opts.bounds);
    widthPx = clamped;
    opts.onWidthChange(widthPx);
    syncDisplay();
  };

  const commitInput = () => {
    // Il campo mostra due decimali: uscirne senza averlo cambiato non arrotonda lo spessore.
    if (input.value === formatWidthNumber(pxToUnit(widthPx, unit))) return;
    const parsed = parseWidthInput(input.value);
    if (parsed === null) {
      input.value = formatWidthNumber(pxToUnit(widthPx, unit));
      return;
    }
    applyWidthPx(unitToPx(parsed, unit));
  };

  life.listen(unitBtn, "click", () => {
    unit = nextWidthUnit(unit);
    opts.onUnitChange(unit);
    syncDisplay();
  });

  life.listen(input, "keydown", (ev) => {
    const ke = ev as KeyboardEvent;
    if (ke.key === "Enter") {
      ke.preventDefault();
      commitInput();
      return;
    }
    if (ke.key === "Escape") {
      const formatted = formatWidthNumber(pxToUnit(widthPx, unit));
      if (input.value !== formatted) {
        ke.preventDefault();
        ke.stopPropagation();
        input.value = formatted;
      }
      return;
    }
    if (ke.key === "ArrowUp" || ke.key === "ArrowDown") {
      ke.preventDefault();
      const curUnit = pxToUnit(widthPx, unit);
      const step = widthStep(curUnit, ke.shiftKey) * (ke.key === "ArrowUp" ? 1 : -1);
      applyWidthPx(unitToPx(curUnit + step, unit));
    }
  });

  life.listen(input, "blur", () => commitInput());

  // Trascinamento orizzontale sulla carta (`s0 * exp(dx/120)`)
  let dragStart: { readonly x: number; readonly s0: number } | null = null;
  life.listen(paper, "pointerdown", (ev) => {
    const pe = ev as PointerEvent;
    if (pe.target === input || pe.target === unitBtn || pe.button !== 0) return;
    dragStart = { x: pe.clientX, s0: widthPx };
    paper.setPointerCapture?.(pe.pointerId);
  });
  life.listen(paper, "pointermove", (ev) => {
    if (dragStart === null) return;
    const pe = ev as PointerEvent;
    const dx = pe.clientX - dragStart.x;
    applyWidthPx(dragStart.s0 * Math.exp(dx / 120));
  });
  life.listen(paper, "pointerup", () => {
    dragStart = null;
  });

  // Rotella (`exp(-deltaY/400)`)
  life.listen(paper, "wheel", (ev) => {
    const we = ev as WheelEvent;
    we.preventDefault();
    applyWidthPx(widthPx * Math.exp(-we.deltaY / 400));
  }, { passive: false });

  wrap.append(paper, heading, mineRow);
  syncDisplay();

  const sheet = openFloatingSheet({
    anchor: opts.anchor,
    side: opts.side,
    content: wrap,
    label: t("draw.cornice.opts.width"),
    className: "draw-spessore-foglio",
    lifetime: life,
    onClose: () => {
      opts.onClose?.();
      life.close();
    },
    // Entra come `svzWPop` (svg-v27.js 645): da 6 px più in basso e trasparente, in
    // 150 ms lungo la curva di `tween` del prototipo (core.js 38).
    motion: { from: { opacity: 0, y: 6 }, duration: 150, easing: "cubic-bezier(0.25, 0.1, 0.25, 1)" },
  });

  return {
    ...sheet,
    syncZoom(nextZoom: number) {
      zoom = nextZoom;
      renderWave();
    },
  };
}
