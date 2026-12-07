// Pulsanti del filtro automatico nelle intestazioni delle colonne filtrate
// (`.grid-filter-button`, Piano 7 T48), portati da `xlPaintFilter`
// (`PLAN-ui/src/xlsx.js` 180–187). Costruisce il piccolo SVG con
// `createElementNS` (senza toccare `icon-names.json`) e posiziona i pulsanti
// solo sulle celle d'intestazione visibili nello strato dei segni.

import { catalog } from "../../i18n/strings";
import { colIndexToLetters, type FilterStateSummary } from "./filtro";

const SVG_NS = "http://www.w3.org/2000/svg";

const IT = {
  colFilter: "Filtro della colonna {col}",
  colFilterNamed: "Filtro della colonna {col} ({header})",
} as const;

const EN: Record<keyof typeof IT, string> = {
  colFilter: "Filter column {col}",
  colFilterNamed: "Filter column {col} ({header})",
};

const FILTER_BTN_TEXT = catalog(IT, { en: EN }).t;

export interface FilterHeaderBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface FilterButtonsContext {
  readonly layer: HTMLElement;
  readonly state: FilterStateSummary;
  readonly zoom: number;
  readonly openColumn: string | null;
  readonly cellBox: (row: number, col: number) => FilterHeaderBox | null;
  readonly headerText?: (row: number, col: number) => string;
  readonly onActivate: (column: string, anchor: HTMLButtonElement) => void;
}

function buildFilterSvg(doc: Document, active: boolean): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 14 14");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const path = doc.createElementNS(SVG_NS, "path");
  path.setAttribute(
    "d",
    active
      ? "M 3.5 4.6 H 10.5 M 5 7 H 9 M 6.3 9.4 H 7.7"
      : "M 4.2 5.8 L 7 8.8 L 9.8 5.8",
  );
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "1.4");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  svg.append(path);
  return svg;
}

export interface FilterButtonsLayer {
  render(ctx: FilterButtonsContext): void;
  clear(): void;
  buttonFor(column: string): HTMLButtonElement | null;
}

export function createFilterButtonsLayer(): FilterButtonsLayer {
  const buttons = new Map<string, HTMLButtonElement>();
  const activeFlags = new Map<string, boolean>();
  let currentLayer: HTMLElement | null = null;
  let currentOnActivate: ((col: string, btn: HTMLButtonElement) => void) | null = null;

  const removeButton = (col: string) => {
    const btn = buttons.get(col);
    if (btn) {
      btn.remove();
      buttons.delete(col);
      activeFlags.delete(col);
    }
  };

  const clear = () => {
    for (const col of [...buttons.keys()]) removeButton(col);
    currentOnActivate = null;
  };

  const render = (ctx: FilterButtonsContext) => {
    if (currentLayer && currentLayer !== ctx.layer) {
      clear();
    }
    currentLayer = ctx.layer;
    currentOnActivate = ctx.onActivate;

    const bounds = ctx.state.bounds;
    if (!bounds) {
      clear();
      return;
    }

    const doc = ctx.layer.ownerDocument;
    const z = Math.max(0.25, ctx.zoom || 1);
    const size = 14 * z;
    const padRight = 4 * z;
    const activeSet = new Set(ctx.state.active.map((c) => c.toUpperCase()));
    const seen = new Set<string>();

    for (let col = bounds.c1; col <= bounds.c2; col++) {
      const box = ctx.cellBox(bounds.r1, col);
      if (!box || box.width <= 0 || box.height <= 0) continue;

      const letters = colIndexToLetters(col);
      seen.add(letters);
      const isOn = activeSet.has(letters);
      const isExpanded = ctx.openColumn?.toUpperCase() === letters;

      let btn = buttons.get(letters);
      if (!btn) {
        btn = doc.createElement("button");
        btn.type = "button";
        btn.className = "grid-filter-button";
        btn.dataset.col = letters;
        btn.setAttribute("aria-haspopup", "dialog");
        btn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          currentOnActivate?.(letters, btn!);
        });
        ctx.layer.append(btn);
        buttons.set(letters, btn);
      }

      if (activeFlags.get(letters) !== isOn || btn.childNodes.length === 0) {
        btn.textContent = "";
        btn.append(buildFilterSvg(doc, isOn));
        activeFlags.set(letters, isOn);
      }

      btn.toggleAttribute("data-on", isOn);
      btn.setAttribute("aria-expanded", String(isExpanded));

      const header = ctx.headerText?.(bounds.r1, col).trim() ?? "";
      btn.setAttribute(
        "aria-label",
        header
          ? FILTER_BTN_TEXT("colFilterNamed", { col: letters, header })
          : FILTER_BTN_TEXT("colFilter", { col: letters }),
      );

      const bx = box.left + box.width - size - padRight;
      const by = box.top + (box.height - size) / 2;
      btn.style.left = `${bx.toFixed(2)}px`;
      btn.style.top = `${by.toFixed(2)}px`;
      btn.style.width = `${size.toFixed(2)}px`;
      btn.style.height = `${size.toFixed(2)}px`;
    }

    for (const col of [...buttons.keys()]) {
      if (!seen.has(col)) removeButton(col);
    }
  };

  return {
    render,
    clear,
    buttonFor: (column: string) => buttons.get(column.trim().toUpperCase()) ?? null,
  };
}
