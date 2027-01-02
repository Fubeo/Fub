// Prendere e posare un riquadro dalla sua testata (`piano/cornice-finestra`, T15,
// `PLAN-ui/src/drop.js`).
//
// Delegato su `#panes .pane-head` (esclusi i comandi `.ph-r` e i bottoni):
// parte dopo 5 px (`DZ_START`), mostra l'anteprima `.dz-prev` e il cartellino
// `.dz-tag`, e al rilascio scambia (`swapPanes`) al centro o sposta (`movePane`)
// sui quattro bordi (fascia del 25%, `DZ_EDGE`, o 18 px sui bordi esterni
// dell'area, `DZ_OUT`). Esc annulla senza toccare il layout.
import { t } from "../../../i18n/strings";
import { synchronize } from "../../../state/document-controller";
import { layout } from "../../../state/layout";
import { movePane, movePaneOuter, swapPanes, type PaneEdge } from "../../../state/layout-moves";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import { closeContextMenu } from "../../../ui/menu";
import { byId } from "../frame/dom";
import { paneIdOf } from "./panes";

export const DZ_EDGE = 0.25;
export const DZ_OUT = 18;
export const DZ_START = 5;

export interface RectBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface PaneDropTarget {
  readonly kind: "swap" | "move";
  readonly targetId: string;
  readonly edge: PaneEdge | "center";
  readonly outer: boolean;
  readonly say: string;
  readonly rect: RectBox;
}

function edgeLabel(edge: PaneEdge, outer: boolean): string {
  const key = outer
    ? (`finestra.drag.move_${edge}_span` as const)
    : (`finestra.drag.move_${edge}` as const);
  return t(key);
}

/// Calcola la zona di posa dato il puntatore `(x, y)`, il contenitore `#panes`
/// e i riquadri presenti. Restituisce `null` fuori dall'area o sul riquadro di partenza.
export function computePaneDrop(
  x: number,
  y: number,
  srcId: string,
  panesRect: RectBox,
  entries: readonly { readonly id: string; readonly rect: RectBox; readonly headHeight: number }[],
): PaneDropTarget | null {
  if (
    x < panesRect.left ||
    x > panesRect.left + panesRect.width ||
    y < panesRect.top ||
    y > panesRect.top + panesRect.height
  ) {
    return null;
  }
  const hit = (r: RectBox): boolean =>
    x >= r.left && x <= r.left + r.width && y >= r.top && y <= r.top + r.height;
  const srcEntry = entries.find((entry) => entry.id === srcId);
  if (srcEntry && hit(srcEntry.rect)) return null;

  const rel = (left: number, top: number, width: number, height: number): RectBox => ({
    left: left - panesRect.left,
    top: top - panesRect.top,
    width,
    height,
  });

  // Bordo esterno di tutta l'area (DZ_OUT = 18 px).
  if (entries.length >= 2) {
    const out: PaneEdge | null =
      x - panesRect.left < DZ_OUT
        ? "left"
        : panesRect.left + panesRect.width - x < DZ_OUT
          ? "right"
          : panesRect.top + panesRect.height - y < DZ_OUT
            ? "bottom"
            : y - panesRect.top < DZ_OUT
              ? "top"
              : null;
    if (out) {
      const target = entries.find((entry) => entry.id !== srcId);
      if (target) {
        const row = out === "left" || out === "right";
        const w = row ? panesRect.width * 0.5 : panesRect.width;
        const h = row ? panesRect.height : panesRect.height * 0.5;
        const l = out === "right" ? panesRect.left + panesRect.width - w : panesRect.left;
        const top = out === "bottom" ? panesRect.top + panesRect.height - h : panesRect.top;
        const line = srcEntry?.headHeight ?? 32;
        return {
          kind: "move",
          targetId: target.id,
          edge: out,
          outer: true,
          say: edgeLabel(out, true),
          rect: rel(l, top + line, w, Math.max(0, h - line)),
        };
      }
    }
  }

  const target = entries.find((entry) => entry.id !== srcId && hit(entry.rect));
  if (!target) return null;
  const r = target.rect;
  const line = target.headHeight;
  const fx = r.width > 0 ? (x - r.left) / r.width : 0.5;
  const fy = r.height > 0 ? (y - r.top) / r.height : 0.5;
  const m = Math.min(fx, 1 - fx, fy, 1 - fy);
  const edge: PaneEdge | "center" =
    y < r.top + line || m >= DZ_EDGE
      ? "center"
      : m === fx
        ? "left"
        : m === 1 - fx
          ? "right"
          : m === fy
            ? "top"
            : "bottom";
  const sl = r.left;
  const st = r.top + line;
  const sw = r.width;
  const sh = Math.max(0, r.height - line);

  if (edge === "center") {
    return {
      kind: "swap",
      targetId: target.id,
      edge: "center",
      outer: false,
      say: t("finestra.drag.swap"),
      rect: rel(sl, st, sw, sh),
    };
  }
  const rect =
    edge === "left"
      ? rel(sl, st, sw / 2, sh)
      : edge === "right"
        ? rel(sl + sw / 2, st, sw / 2, sh)
        : edge === "top"
          ? rel(sl, st, sw, sh / 2)
          : rel(sl, st + sh / 2, sw, sh / 2);
  return {
    kind: "move",
    targetId: target.id,
    edge,
    outer: false,
    say: edgeLabel(edge, false),
    rect,
  };
}

/// Monta il trascinamento dei riquadri dalla loro testata `.pane-head`.
export function mountPaneDrag(lifetime: Lifetime): void {
  const panes = byId("panes");
  if (!panes) return;

  let active = false;
  let srcId = "";
  let srcPane: HTMLElement | null = null;
  let tag: HTMLElement | null = null;
  let prev: HTMLElement | null = null;
  let zone: PaneDropTarget | null = null;
  let cancelDrag: (() => void) | null = null;

  const cleanup = (): void => {
    active = false;
    delete document.getElementById("app")?.dataset.dragging;
    if (srcPane) delete srcPane.dataset.held;
    tag?.remove();
    prev?.remove();
    tag = null;
    prev = null;
    zone = null;
    srcPane = null;
    srcId = "";
  };

  const start = (paneEl: HTMLElement, id: string): void => {
    closeContextMenu();
    active = true;
    srcId = id;
    srcPane = paneEl;
    const app = document.getElementById("app");
    if (app) app.dataset.dragging = "";
    paneEl.dataset.held = "";

    tag = document.createElement("div");
    tag.className = "dz-tag";
    const fmt = paneEl.querySelector(".pane-head .ph-fmt");
    if (fmt) tag.append(fmt.cloneNode(true));
    const title = document.createElement("span");
    title.textContent = paneEl.querySelector(".pane-head .ph-name")?.textContent ?? "";
    const say = document.createElement("em");
    tag.append(title, say);
    (app ?? document.body).append(tag);

    prev = document.createElement("div");
    prev.className = "dz-prev";
    prev.hidden = true;
    panes.append(prev);
  };

  const move = (x: number, y: number): void => {
    if (!tag || !prev) return;
    const appRect = (document.getElementById("app") ?? document.body).getBoundingClientRect();
    tag.style.transform = `translate(${Math.round(x - appRect.left + 14)}px, ${Math.round(y - appRect.top + 16)}px)`;

    const panesRect = panes.getBoundingClientRect();
    const entries = [...panes.querySelectorAll<HTMLElement>(".pane[data-pane]")].map((el) => ({
      id: paneIdOf(el) ?? "",
      rect: el.getBoundingClientRect(),
      headHeight: el.querySelector<HTMLElement>(".pane-head")?.getBoundingClientRect().height ?? 32,
    })).filter((entry) => entry.id !== "");

    zone = computePaneDrop(x, y, srcId, panesRect, entries);
    const sayEl = tag.lastElementChild;
    if (sayEl) sayEl.textContent = zone?.say ?? "";
    prev.hidden = !zone;
    if (!zone) return;
    prev.style.left = `${zone.rect.left}px`;
    prev.style.top = `${zone.rect.top}px`;
    prev.style.width = `${zone.rect.width}px`;
    prev.style.height = `${zone.rect.height}px`;
  };

  const stop = (commit: boolean): void => {
    const chosen = zone;
    const fromId = srcId;
    cleanup();
    if (!commit || !chosen) return;
    const changed =
      chosen.kind === "swap"
        ? swapPanes(fromId, chosen.targetId)
        : chosen.edge !== "center" &&
          (chosen.outer
            ? movePaneOuter(fromId, chosen.edge)
            : movePane(fromId, chosen.targetId, chosen.edge));
    if (changed) synchronize();
  };

  lifetime.listen(window, "keydown", (event) => {
    if (!active) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      cancelDrag?.();
    }
  }, { capture: true });

  lifetime.listen(panes, "pointerdown", (event) => {
    if (event.button !== 0 || !event.isPrimary) return;
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    const head = target.closest<HTMLElement>(".pane-head");
    if (!head || target.closest(".ph-r, button, input, [data-tab-x]")) return;
    if (Object.keys(layout.panes).length < 2) return;
    const paneEl = head.closest<HTMLElement>(".pane[data-pane]");
    const id = paneEl ? paneIdOf(paneEl) : null;
    if (!paneEl || !id) return;

    // Chiude un eventuale trascinamento rimasto aperto prima di avviarne un altro.
    cancelDrag?.();

    const x0 = event.clientX;
    const y0 = event.clientY;
    const pid = event.pointerId;
    let started = false;

    const dragLife = openLifetime();
    const detach = (): void => {
      dragLife.close();
      cancelDrag = null;
    };
    const onMove = (ev: PointerEvent): void => {
      if (ev.pointerId !== pid) return;
      if (!started) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < DZ_START) return;
        started = true;
        start(paneEl, id);
      }
      move(ev.clientX, ev.clientY);
    };
    const onUp = (ev: PointerEvent): void => {
      if (ev.pointerId !== pid) return;
      detach();
      if (started) stop(true);
    };
    const onCancel = (ev?: PointerEvent): void => {
      if (ev && ev.pointerId !== pid) return;
      detach();
      if (started) stop(false);
    };
    cancelDrag = () => onCancel();
    dragLife.listen(window, "pointermove", onMove, { capture: true });
    dragLife.listen(window, "pointerup", onUp, { capture: true });
    dragLife.listen(window, "pointercancel", onCancel, { capture: true });
    dragLife.listen(window, "blur", () => onCancel());
  });

  lifetime.add(() => {
    cancelDrag?.();
    cleanup();
  });
}
