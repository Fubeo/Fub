// Impaginazione progressiva a 6 stadi, auto-fold `6+1`, stack destro `.svb-more-pill`
// con popup `.svb-more-pop` e FLIP orizzontale (`PLAN.md` T8).
// Porting fedele di `PLAN-ui/src/fub-barre.js` righe 1392-1558 e 1856-2220.
import { t } from "../../i18n/strings";
import { floatingBarIcon } from "./icons";
import { motionLevel } from "../../moto";
import type { Lifetime } from "../../ui/lifetime";
import type { ResolvedBoxData } from "./boxes";
import {
  computePopoverPlacement,
  computeRibbonPlacement,
  type FreeStageBounds,
  type RectBox,
  type RibbonPlacement,
} from "./collision";
import {
  animateFlowGhost,
  exitInterruptible,
  flipHorizontal,
  playSpringPose,
} from "./springs";
import type { DockSide, EditorBarKey, FloatingBarItem, FloatingBarStoreState } from "./types";

export interface LayoutRibbonContext {
  readonly key: EditorBarKey;
  readonly el: HTMLElement;
  readonly ribEl: HTMLElement;
  readonly moreBtnEl: HTMLElement;
  readonly store: FloatingBarStoreState;
  readonly activeTabId: string | null;
  readonly anchorEl: HTMLElement | null;
  readonly bounds: FreeStageBounds;
  readonly libTop: number;
  readonly xlsxFxBottom: number | null;
  readonly boxElements: readonly HTMLElement[];
  readonly boxDataOf: (bx: HTMLElement) => ResolvedBoxData | null;
  readonly animate: boolean;
  readonly lifetime: Lifetime;
}

export interface LayoutRibbonResult {
  readonly density: 0 | 1 | 2;
  readonly autoFoldedIds: readonly string[];
  readonly overflowBoxIds: readonly string[];
  readonly placement: RibbonPlacement;
}

function squeezeLabels(bx: HTMLElement, on: boolean): void {
  if (on) bx.dataset.sq = "true";
  else delete bx.dataset.sq;
}

function isPrimaryBox(bx: HTMLElement, first: HTMLElement | undefined, data: ResolvedBoxData | null): boolean {
  return bx === first || data?.config.size === "open";
}

function paintMorePill(
  moreBtnEl: HTMLElement,
  overflowBoxes: readonly { el: HTMLElement; data: ResolvedBoxData }[],
  overflowItemsCount: number,
): void {
  const totalCount = overflowBoxes.length + overflowItemsCount;
  if (totalCount === 0) {
    delete moreBtnEl.dataset.stack;
    moreBtnEl.hidden = true;
    moreBtnEl.replaceChildren();
    return;
  }

  // Markup del simulatore (`fub-barre.js:277-279`, `2077-2082`): la pila con le icone dei
  // riquadri raccolti e il conto sotto.
  const doc = moreBtnEl.ownerDocument;
  moreBtnEl.dataset.stack = "on";
  moreBtnEl.hidden = false;
  const names = overflowBoxes.map((e) => e.data.mod.shortTitle ?? e.data.mod.title).join(", ");
  const label = names ? `${t("barra.altro.etichetta")}: ${names}` : `${t("barra.altro.etichetta")} (+${totalCount})`;
  moreBtnEl.setAttribute("aria-label", label);
  moreBtnEl.dataset.tip = label;

  const topEl = doc.createElement("span");
  topEl.className = "svb-more-top";
  const stack = doc.createElement("span");
  stack.className = "svb-more-stack";
  for (const entry of overflowBoxes.slice(0, 3)) {
    const chip = doc.createElement("i");
    chip.className = "svb-ms-ic";
    chip.innerHTML = entry.data.mod.icon ? floatingBarIcon(entry.data.mod.icon) : entry.data.items[0]?.icon ?? floatingBarIcon("grid");
    stack.append(chip);
  }
  const ic = doc.createElement("span");
  ic.className = "svb-more-ic";
  ic.innerHTML = floatingBarIcon("more");
  ic.hidden = overflowBoxes.length > 0;
  topEl.append(stack, ic);

  const sub = doc.createElement("span");
  sub.className = "svb-more-sub";
  const cnt = doc.createElement("span");
  cnt.className = "svb-more-cnt";
  cnt.textContent = `+${overflowBoxes.length > 0 ? overflowBoxes.length : totalCount}`;
  const chv = doc.createElement("span");
  chv.className = "svb-more-chv";
  chv.innerHTML = floatingBarIcon("caret-down");
  sub.append(cnt, chv);

  moreBtnEl.replaceChildren(topEl, sub);
}

/**
 * Pipeline progressiva a 6 stadi di `PLAN-ui/src/fub-barre.js:1856-2211`:
 * 0. Ripristino stato naturale (garantisce recupero simmetrico Stadio 5).
 * 1. Densità 1 -> 2.
 * 2. Compressione etichette sui secondari da destra -> 2b auto-fold 6+1.
 * 3. Spostamento dei secondari eccedenti nello stack `.svb-more-pill`.
 * 4. Compressione etichette sui primari -> overflow degli `"open"` (tranne `first`).
 * 6. Emergenza `< 340 px`: cap interno ai bottoni del primo riquadro.
 */
export function layoutRibbon(ctx: LayoutRibbonContext): LayoutRibbonResult {
  const { ribEl, moreBtnEl, bounds, boxElements, boxDataOf, lifetime } = ctx;
  const maxW = Math.max(220, Math.round(bounds.availW));
  ribEl.style.setProperty("max-width", `${maxW}px`);

  const wasHidden = new Set(boxElements.filter((bx) => bx.hidden));
  const first = boxElements[0];

  let density: 0 | 1 | 2 = 0;
  const autoFoldedIds: string[] = [];
  const overflowBoxes: { el: HTMLElement; data: ResolvedBoxData }[] = [];
  let overflowItemsCount = 0;

  // Come il simulatore (`fub-barre.js:1885-1890`): la fascia dei riquadri ha `overflow: hidden`,
  // quindi lo `scrollWidth` della barra non vede ciò che sborda: si sommano le larghezze.
  const sc = ribEl.querySelector<HTMLElement>(".svb-rib-scroll");
  const scCs = sc ? getComputedStyle(sc) : null;
  const scPad = scCs ? (parseFloat(scCs.paddingLeft) || 0) + (parseFloat(scCs.paddingRight) || 0) : 0;
  const fits = (): boolean => {
    if (!sc || !sc.clientWidth) return ribEl.scrollWidth <= maxW + 1;
    let sum = 0;
    for (const b of boxElements) if (!b.hidden) sum += b.offsetWidth;
    return sum <= sc.clientWidth - scPad + 1;
  };

  const applyStages = (): void => {
    // Stadio 0 / Stadio 5 (recupero simmetrico): azzera tutte le degradazioni
    density = 0;
    ribEl.dataset.density = "0";
    delete moreBtnEl.dataset.stack;
    moreBtnEl.hidden = true;
    for (const bx of boxElements) {
      bx.hidden = false;
      squeezeLabels(bx, false);
      const data = boxDataOf(bx);
      const naturallyFolded = data?.effView === "folder";
      if (naturallyFolded) {
        bx.dataset.folded = "true";
        bx.dataset.effView = "folder";
      } else {
        delete bx.dataset.folded;
        if (data) bx.dataset.effView = data.view;
      }
      delete bx.dataset.autoFold;
      for (const btn of bx.querySelectorAll<HTMLElement>("[data-cap-hidden]")) {
        btn.hidden = false;
        delete btn.dataset.capHidden;
      }
    }

    if (boxElements.length === 0 || fits()) return;

    // Stadio 1: density 1 -> density 2
    density = 1;
    ribEl.dataset.density = "1";
    if (fits()) return;
    density = 2;
    ribEl.dataset.density = "2";
    if (fits()) return;

    const fromRight = [...boxElements].reverse();

    // Stadio 2: comprime etichette sui non primari da destra a sinistra
    for (const bx of fromRight) {
      if (fits()) break;
      const data = boxDataOf(bx);
      if (isPrimaryBox(bx, first, data)) continue;
      squeezeLabels(bx, true);
    }
    if (fits()) return;

    // Stadio 2b: auto-fold 6+1 sui secondari non piegati con >= 4 voci e larghi > 96 px
    for (const bx of fromRight) {
      if (fits()) break;
      const data = boxDataOf(bx);
      if (!data || isPrimaryBox(bx, first, data)) continue;
      if (bx.dataset.folded === "true") continue;
      const totalItems = data.items.length + data.extraItems.length;
      if (totalItems >= 4 && (bx.offsetWidth === 0 || bx.offsetWidth > 96)) {
        bx.dataset.folded = "true";
        bx.dataset.effView = "folder";
        bx.dataset.autoFold = "true";
        autoFoldedIds.push(data.config.id);
      }
    }
    if (fits()) return;

    // Stadio 3: sposta i secondari eccedenti nello stack destro
    for (const bx of fromRight) {
      if (fits()) break;
      const data = boxDataOf(bx);
      if (!data || isPrimaryBox(bx, first, data)) continue;
      bx.hidden = true;
      overflowBoxes.push({ el: bx, data });
      paintMorePill(moreBtnEl, overflowBoxes, overflowItemsCount);
    }
    if (fits()) return;

    // Stadio 4: comprime etichette sui primari, poi sposta anche gli "open" eccedenti (tranne first)
    for (const bx of fromRight) {
      if (fits()) break;
      if (bx.hidden) continue;
      squeezeLabels(bx, true);
    }
    if (fits()) return;

    for (const bx of fromRight) {
      if (fits()) break;
      if (bx.hidden || bx === first) continue;
      const data = boxDataOf(bx);
      if (!data) continue;
      bx.hidden = true;
      overflowBoxes.push({ el: bx, data });
      paintMorePill(moreBtnEl, overflowBoxes, overflowItemsCount);
    }
    if (fits()) return;

    // Stadio 6 (emergenza < 340 px): cap interno ai bottoni del primo riquadro
    if (first && !fits()) {
      const buttons = [...first.querySelectorAll<HTMLElement>(".fbx-body > .svb-tile, .fbx-body > .svb-row")].reverse();
      for (const btn of buttons) {
        if (fits()) break;
        if (buttons.length - overflowItemsCount <= 1) break;
        btn.hidden = true;
        btn.dataset.capHidden = "true";
        overflowItemsCount += 1;
        paintMorePill(moreBtnEl, overflowBoxes, overflowItemsCount);
      }
    }
  };

  if (ctx.animate && motionLevel() !== "reduced") {
    flipHorizontal(boxElements, applyStages, lifetime, "soft");
  } else {
    applyStages();
  }

  paintMorePill(moreBtnEl, overflowBoxes, overflowItemsCount);

  // Filetti corti solo fra riquadri visibili (`fub-barre.js:2046-2051`): il
  // primo visibile non ne ha, quelli nascosti perdono il segno.
  let seenVisible = false;
  for (const bx of boxElements) {
    if (bx.hidden) {
      delete bx.dataset.v64Sep;
      continue;
    }
    bx.dataset.v64Sep = seenVisible ? "true" : "false";
    seenVisible = true;
  }

  if (ctx.animate && motionLevel() !== "reduced" && !moreBtnEl.hidden) {
    const moreRect = moreBtnEl.getBoundingClientRect();
    for (const bx of boxElements) {
      const hiddenBefore = wasHidden.has(bx);
      if (!hiddenBefore && bx.hidden) {
        animateFlowGhost(bx, moreRect, "out", ctx.el, lifetime);
      } else if (hiddenBefore && !bx.hidden) {
        animateFlowGhost(bx, moreRect, "in", ctx.el, lifetime);
      }
    }
  }

  const editorRect = ctx.el.getBoundingClientRect();
  const anchorRect = ctx.anchorEl ? ctx.anchorEl.getBoundingClientRect() : null;
  const ribWidth = Math.min(maxW, Math.round(ribEl.offsetWidth || ribEl.scrollWidth || maxW));
  const placement = computeRibbonPlacement({
    key: ctx.key,
    pinned: ctx.store.pinned,
    ribWidth,
    top: ctx.libTop,
    bounds,
    anchorRect,
    editorLeft: editorRect.left,
    editorTop: editorRect.top,
    xlsxFxBottom: ctx.xlsxFxBottom,
  });

  if (placement.mode === "flow-xlsx") {
    ribEl.style.removeProperty("top");
    ribEl.style.removeProperty("left");
    ribEl.style.removeProperty("transform-origin");
    ribEl.style.setProperty("margin-left", `${placement.marginLeft}px`);
    ribEl.style.setProperty("margin-right", `${placement.marginRight}px`);
  } else {
    ribEl.style.removeProperty("margin-left");
    ribEl.style.removeProperty("margin-right");
    ribEl.style.setProperty("top", `${placement.top}px`);
    ribEl.style.setProperty("left", `${placement.left}px`);
    ribEl.style.setProperty("transform-origin", `${placement.originX}px 0px`);
  }

  return {
    density,
    autoFoldedIds,
    overflowBoxIds: overflowBoxes.map((b) => b.data.config.id),
    placement,
  };
}

export interface MorePopoverSection {
  readonly title: string;
  readonly items: readonly FloatingBarItem[];
}

export interface MorePopoverController {
  open(
    anchor: HTMLElement,
    sections: readonly MorePopoverSection[],
    kind: "more" | "box",
    boxId?: string,
  ): void;
  close(immediate?: boolean): void;
  isOpen(): boolean;
  kind(): "more" | "box" | null;
}

export function createMorePopoverController(opts: {
  readonly ribEl: HTMLElement;
  readonly hostEl: HTMLElement;
  readonly getFreeBounds: () => FreeStageBounds;
  readonly getEditorRect: () => RectBox;
  readonly getDockState: () => { readonly visible: boolean; readonly side: DockSide };
  readonly onRunItem: (item: FloatingBarItem, anchor: HTMLElement) => void;
  readonly lifetime: Lifetime;
}): MorePopoverController {
  const doc = opts.hostEl.ownerDocument;
  let popEl: HTMLElement | null = null;
  let openState = false;
  let currentKind: "more" | "box" | null = null;
  let cancelExit: (() => void) | null = null;

  const removeNow = (): void => {
    popEl?.remove();
    popEl = null;
    openState = false;
    currentKind = null;
    cancelExit = null;
  };

  const close = (immediate = false): void => {
    if (!popEl || !openState) return;
    openState = false;
    const node = popEl;
    if (immediate) {
      cancelExit?.();
      removeNow();
      return;
    }
    cancelExit = exitInterruptible(
      node,
      {
        kind: "closeMore",
        keyframes: [
          { opacity: 1, transform: "translateY(0px) scale(1)" },
          { opacity: 0, transform: "translateY(-4px) scale(0.97)" },
        ],
        isStillClosing: () => !openState,
      },
      () => {
        if (popEl === node) removeNow();
      },
      opts.lifetime,
    );
  };

  const open = (
    anchor: HTMLElement,
    sections: readonly MorePopoverSection[],
    kind: "more" | "box",
    boxId?: string,
  ): void => {
    cancelExit?.();
    removeNow();

    const pop = doc.createElement("div");
    pop.className = "svb-more-pop";
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-label", t("barra.altro.riquadri"));
    pop.dataset.v64Pop = kind;
    if (boxId) pop.dataset.v64Src = boxId;

    for (const sec of sections) {
      const wrap = doc.createElement("section");
      wrap.className = "svb-more-sec";
      const heading = doc.createElement("h4");
      heading.className = "svb-more-h";
      heading.textContent = sec.title;
      wrap.append(heading);

      const grid = doc.createElement("div");
      grid.className = "svb-more-grid";
      const tcols = Math.max(2, Math.min(4, sec.items.length));
      grid.style.setProperty("--v64-tcols", String(tcols));

      for (const item of sec.items) {
        const btn = doc.createElement("button");
        btn.type = "button";
        btn.className = "v64-tile";
        btn.dataset.fbId = item.id;
        btn.setAttribute("aria-label", item.fullLabel ?? item.label);
        if (item.on) btn.setAttribute("aria-pressed", "true");
        if (item.disabled) btn.disabled = true;

        const ic = doc.createElement("span");
        ic.className = "v64-ic";
        ic.setAttribute("aria-hidden", "true");
        ic.innerHTML = item.icon;
        const lb = doc.createElement("span");
        lb.className = "v64-lb";
        lb.textContent = item.short ?? item.label;
        btn.append(ic, lb);

        btn.addEventListener("click", () => {
          if (btn.disabled) return;
          opts.onRunItem(item, btn);
          close(false);
        });
        grid.append(btn);
      }

      wrap.append(grid);
      pop.append(wrap);
    }

    opts.hostEl.append(pop);
    popEl = pop;
    openState = true;
    currentKind = kind;

    const dock = opts.getDockState();
    const placed = computePopoverPlacement({
      anchor: anchor.getBoundingClientRect(),
      popSize: { width: 280, height: Math.min(360, Math.max(120, sections.length * 110)) },
      bounds: opts.getFreeBounds(),
      editorRect: opts.getEditorRect(),
      dockVisible: dock.visible,
      dockSide: dock.side,
    });

    pop.style.setProperty("left", `${placed.left}px`);
    pop.style.setProperty("top", `${placed.top}px`);
    pop.style.setProperty("max-height", `${placed.maxHeight}px`);
    playSpringPose(pop, "bloom", { y: -4, scale: 0.96, opacity: 0 }, { y: 0, scale: 1, opacity: 1 }, opts.lifetime);
  };

  opts.lifetime.listen(doc, "keydown", (e) => {
    if (openState && (e as KeyboardEvent).key === "Escape") {
      e.preventDefault();
      close(false);
    }
  });
  opts.lifetime.add(() => close(true));

  return {
    open,
    close,
    isOpen: () => openState,
    kind: () => currentKind,
  };
}
