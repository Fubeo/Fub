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
import type { BoxView, DockSide, EditorBarKey, FloatingBarItem, FloatingBarStoreState } from "./types";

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
    moreBtnEl.dataset.hasActive = "false";
    moreBtnEl.hidden = true;
    moreBtnEl.replaceChildren();
    return;
  }

  // Markup del simulatore (`fub-barre.js:277-279`, `2077-2082`): la pila con le icone dei
  // riquadri raccolti e il conto sotto.
  const doc = moreBtnEl.ownerDocument;
  moreBtnEl.dataset.stack = "on";
  moreBtnEl.hidden = false;
  moreBtnEl.dataset.hasActive = String(
    overflowBoxes.some((e) => [...e.data.items, ...e.data.extraItems].some((it) => !it.isAction && it.on)),
  );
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
    chip.innerHTML = floatingBarIcon(entry.data.mod.icon || "grid", 12);
    stack.append(chip);
  }
  const ic = doc.createElement("span");
  ic.className = "svb-more-ic";
  ic.innerHTML = floatingBarIcon("more", 13);
  ic.hidden = overflowBoxes.length > 0;
  topEl.append(stack, ic);

  const sub = doc.createElement("span");
  sub.className = "svb-more-sub";
  const cnt = doc.createElement("span");
  cnt.className = "svb-more-cnt";
  cnt.textContent = `+${overflowBoxes.length > 0 ? overflowBoxes.length : totalCount}`;
  const chv = doc.createElement("span");
  chv.className = "svb-more-chv";
  chv.innerHTML = floatingBarIcon("caret-down", 10);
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
  let overflowItemsCount = 0;

  // Come il simulatore (`fub-barre.js:1885-1890`): la fascia dei riquadri ha `overflow: hidden`,
  // quindi lo `scrollWidth` della barra non vede ciò che sborda: si sommano le larghezze.
  const sc = ribEl.querySelector<HTMLElement>(".svb-rib-scroll");
  // Il margine interno della fascia si legge una volta, e solo quando c'è una larghezza da
  // confrontare: dipende da `data-boxes` e `data-pinned`, già fissati prima di questa funzione,
  // non dagli stadi qui sotto. Senza layout (`clientWidth` 0) lo stile calcolato non serve, e in
  // happy-dom costa quanto tutta la pelle: era un quinto del tempo delle prove che montano la barra.
  let scPad: number | null = null;
  const fits = (): boolean => {
    if (!sc || !sc.clientWidth) return ribEl.scrollWidth <= maxW + 1;
    if (scPad === null) {
      const scCs = getComputedStyle(sc);
      scPad = (parseFloat(scCs.paddingLeft) || 0) + (parseFloat(scCs.paddingRight) || 0);
    }
    let sum = 0;
    for (const b of boxElements) if (!b.hidden) sum += b.offsetWidth;
    return sum <= sc.clientWidth - scPad + 1;
  };

  // Viste effettive ed «etichette raccolte» come `fub-barre.js:1902-1930`: con «Mostra i nomi»
  // spento le righe senza valore sono già icone e i medaglioni compatti; stringendo, un riquadro
  // raccoglie le etichette (le righe diventano icone, i medaglioni perdono il nome sotto).
  const baseCompact = !ctx.store.ribLabels;
  const hasVal = (d: ResolvedBoxData): boolean => d.items.some((it) => !!it.val);
  const baseEff = (d: ResolvedBoxData): BoxView =>
    baseCompact && d.view === "rows" && !hasVal(d) ? "icons" : d.view;
  const setEffView = (bx: HTMLElement, v: BoxView): void => {
    const body = bx.querySelector<HTMLElement>(".fbx-body");
    if (body) body.dataset.effView = v;
    bx.dataset.effView = v;
  };
  const isFolded = (bx: HTMLElement): boolean => bx.dataset.folded === "true";
  // `setBoxFolded` (`fub-barre.js:1710-1715`): il riquadro segna anche se ha una voce accesa.
  const setFolded = (bx: HTMLElement, folded: boolean): void => {
    bx.dataset.folded = String(folded);
    const d = boxDataOf(bx);
    if (d) bx.dataset.hasActive = String([...d.items, ...d.extraItems].some((it) => !it.isAction && it.on));
  };
  const squeezeLabels = (bx: HTMLElement, on: boolean): boolean => {
    const d = boxDataOf(bx);
    if (!d || isFolded(bx)) return false;
    if (on) {
      if (bx.dataset.sq === "true") return false;
      const eff = baseEff(d);
      if (eff === "rows" && !hasVal(d)) setEffView(bx, "icons");
      else if (eff === "tiles" && !baseCompact) bx.dataset.compact = "true";
      else return false;
      bx.dataset.sq = "true";
      return true;
    }
    if (bx.dataset.sq !== "true") return false;
    const eff = baseEff(d);
    setEffView(bx, eff);
    bx.dataset.compact = String(baseCompact && eff === "tiles");
    delete bx.dataset.sq;
    return true;
  };
  const setDensity = (dd: 0 | 1 | 2): void => {
    density = dd;
    ribEl.dataset.density = String(dd);
  };
  // La pila occupa posto nella barra: si mostra subito, mentre si misura (`showStack`).
  const showStack = (on: boolean): void => {
    moreBtnEl.hidden = !on;
    if (on) moreBtnEl.dataset.stack = "on";
    else delete moreBtnEl.dataset.stack;
  };

  /**
   * Porting di `layoutRib` (`fub-barre.js:1946-2044`): stato comodo, poi si stringe per gradi
   * finché la fascia non entra, infine si recupera tutto ciò che torna a entrare.
   */
  const applyStages = (): void => {
    setDensity(0);
    showStack(false);
    for (const bx of boxElements) {
      bx.hidden = false;
      delete bx.dataset.sq;
      delete bx.dataset.autoFold;
      for (const btn of bx.querySelectorAll<HTMLElement>("[data-cap-hidden]")) {
        btn.hidden = false;
        delete btn.dataset.capHidden;
      }
      const d = boxDataOf(bx);
      if (!d) continue;
      if (d.config.size === "fold" || d.effView === "folder") {
        setFolded(bx, true);
        setEffView(bx, "folder");
        bx.dataset.compact = "false";
      } else {
        setFolded(bx, false);
        const eff = baseEff(d);
        setEffView(bx, eff);
        bx.dataset.compact = String(baseCompact && eff === "tiles");
      }
    }
    if (boxElements.length === 0 || fits()) return;

    const isPrimary = (bx: HTMLElement): boolean => isPrimaryBox(bx, first, boxDataOf(bx));
    const fromRight = [...boxElements].reverse();

    // 1. si stringono gli spazi
    setDensity(1);
    if (!fits()) setDensity(2);
    // 2. i secondari raccolgono le etichette, da destra
    for (const bx of fromRight) {
      if (fits()) break;
      if (!isPrimary(bx)) squeezeLabels(bx, true);
    }
    // 2b. i secondari larghi si compattano in cartella 6+1 prima di finire oltre il bordo
    for (const bx of fromRight) {
      if (fits()) break;
      const d = boxDataOf(bx);
      if (!d || isPrimary(bx) || isFolded(bx)) continue;
      if (d.items.length >= 4 && bx.offsetWidth > 96) {
        setFolded(bx, true);
        setEffView(bx, "folder");
        bx.dataset.autoFold = "true";
      }
    }
    // 3. i secondari che non stanno ancora vanno oltre il bordo, da destra
    for (const bx of fromRight) {
      if (fits()) break;
      const d = boxDataOf(bx);
      if (bx === first || bx.hidden || !d || d.config.size === "open") continue;
      if (moreBtnEl.hidden) showStack(true);
      bx.hidden = true;
    }
    // 4. poi anche i principali raccolgono le etichette; i «Sempre aperto» vanno oltre il bordo per ultimi
    for (const bx of fromRight) {
      if (fits()) break;
      if (isPrimary(bx) && !bx.hidden) squeezeLabels(bx, true);
    }
    for (const bx of fromRight) {
      if (fits()) break;
      if (bx === first || bx.hidden || !boxDataOf(bx)) continue;
      if (moreBtnEl.hidden) showStack(true);
      bx.hidden = true;
    }
    // 5. recupero: rientra ciò che può (da sinistra), poi si riaprono le auto-cartelle, poi le
    // etichette, poi gli spazi
    for (const bx of boxElements) {
      if (!bx.hidden) continue;
      bx.hidden = false;
      if (!boxElements.some((b) => b.hidden)) showStack(false);
      if (!fits()) {
        bx.hidden = true;
        showStack(true);
        break;
      }
    }
    for (const bx of boxElements) {
      if (bx.hidden || bx.dataset.autoFold !== "true") continue;
      const d = boxDataOf(bx);
      if (!d) continue;
      setFolded(bx, false);
      setEffView(bx, baseEff(d));
      if (!fits()) {
        setFolded(bx, true);
        setEffView(bx, "folder");
      } else {
        delete bx.dataset.autoFold;
      }
    }
    for (const bx of boxElements) {
      if (bx.hidden || bx.dataset.sq !== "true" || isFolded(bx)) continue;
      squeezeLabels(bx, false);
      if (!fits()) squeezeLabels(bx, true);
    }
    for (const dd of [1, 0] as const) {
      if (density <= dd) continue;
      setDensity(dd);
      if (!fits()) {
        setDensity(dd === 1 ? 2 : 1);
        break;
      }
    }

    // 6. ultima risorsa (< 340 px): cap interno ai bottoni del primo riquadro
    if (first && !first.hidden && !isFolded(first) && !fits()) {
      const buttons = [...first.querySelectorAll<HTMLElement>(".fbx-body > .svb-tile, .fbx-body > .svb-row")].reverse();
      for (const btn of buttons) {
        if (fits()) break;
        if (buttons.length - overflowItemsCount <= 1) break;
        btn.hidden = true;
        btn.dataset.capHidden = "true";
        overflowItemsCount += 1;
      }
      if (overflowItemsCount > 0) showStack(true);
    }
  };

  if (ctx.animate && motionLevel() !== "reduced") {
    flipHorizontal(boxElements, applyStages, lifetime, "soft");
  } else {
    applyStages();
  }

  const overflowBoxes: { el: HTMLElement; data: ResolvedBoxData }[] = [];
  for (const bx of boxElements) {
    const data = boxDataOf(bx);
    if (bx.hidden && data) overflowBoxes.push({ el: bx, data });
  }
  const autoFoldedIds = boxElements
    .filter((bx) => !bx.hidden && bx.dataset.autoFold === "true")
    .map((bx) => boxDataOf(bx)?.config.id)
    .filter((id): id is string => !!id);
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
