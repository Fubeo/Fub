// Riquadri `.fbx` modulari della barra fluttuante: 4 viste (`tiles`, `rows`,
// `icons`, `folder`), mazzo `6+1` con promozione dell'attivo/recente, roving
// tabindex, protezione principianti (`data-fb-customizing`) e ridimensionamento
// diretto con guida magnetica `.fbx-guide` (`PLAN.md` T6).
// Porting fedele di `PLAN-ui/src/fub-barre.js` righe 404-460, 758-815, 1560-1855, 2522-2598.
import { t } from "../../i18n/strings";
import type { Lifetime } from "../../ui/lifetime";
import type {
  BoxSizeMode,
  BoxView,
  BoxWidth,
  FloatingBarAdapter,
  FloatingBarBoxConfig,
  FloatingBarItem,
  FloatingBarModule,
} from "./types";

export interface ResolvedBoxData {
  readonly config: FloatingBarBoxConfig;
  readonly mod: FloatingBarModule;
  readonly view: Exclude<BoxView, "folder">;
  readonly effView: BoxView;
  readonly items: readonly FloatingBarItem[];
  readonly extraItems: readonly FloatingBarItem[];
}

export interface BoxRenderCallbacks {
  readonly onRunItem: (item: FloatingBarItem, btn: HTMLElement, boxId: string) => void;
  readonly onOpenFolderPop: (
    anchor: HTMLElement,
    items: readonly FloatingBarItem[],
    title: string,
    boxId: string,
  ) => void;
  readonly onCycleSize: (boxId: string, next: BoxSizeMode) => void;
  readonly onCycleView: (boxId: string, next: BoxView) => void;
  readonly onRemoveBox: (boxId: string) => void;
  readonly onBoxWidthChange: (boxId: string, width: BoxWidth) => void;
  readonly onOpenBoxMenu?: (boxId: string, anchor: HTMLElement) => void;
}

export interface BoxRenderOptions {
  readonly ribLabels: boolean;
  readonly customizing: boolean;
  readonly lastUsedId?: string;
  readonly isFirst: boolean;
  readonly autoFolded?: boolean;
  readonly resizeStepPx?: number;
  readonly minW?: number;
  readonly maxW?: number;
}

const SIZE_ORDER: readonly BoxSizeMode[] = ["auto", "open", "fold"];
const VIEW_ORDER: readonly BoxView[] = ["tiles", "rows", "icons", "folder"];

/** Porting fedele di `resolveBoxData` (`fub-barre.js:404-439`). */
export function resolveBoxData(
  boxCfg: FloatingBarBoxConfig,
  modulesMap: ReadonlyMap<string, FloatingBarModule>,
  adapter: FloatingBarAdapter,
): ResolvedBoxData | null {
  const mod = modulesMap.get(boxCfg.id);
  if (!mod) return null;

  const rawView = boxCfg.view ?? mod.defaultView ?? "rows";
  const view: Exclude<BoxView, "folder"> =
    rawView === "tiles" || rawView === "rows" || rawView === "icons"
      ? rawView
      : mod.defaultView ?? "rows";
  const effView: BoxView = boxCfg.size === "fold" || rawView === "folder" ? "folder" : view;
  const iconSize = view === "tiles" ? 17 : 15;
  const extraSet = new Set(boxCfg.extra ?? []);
  const baseIds =
    Array.isArray(boxCfg.order) && boxCfg.order.length > 0 ? boxCfg.order : mod.defaultItems;

  const seen = new Set<string>();
  const visIds: string[] = [];
  for (const id of baseIds) {
    if (seen.has(id) || extraSet.has(id)) continue;
    seen.add(id);
    visIds.push(id);
  }
  if (!boxCfg.order) {
    for (const id of mod.defaultItems) {
      if (seen.has(id) || extraSet.has(id)) continue;
      seen.add(id);
      visIds.push(id);
    }
  }

  const items: FloatingBarItem[] = [];
  for (const id of visIds) {
    const resolved = adapter.resolve(id, iconSize);
    if (resolved) items.push(resolved);
  }
  const extraItems: FloatingBarItem[] = [];
  for (const id of boxCfg.extra ?? []) {
    const resolved = adapter.resolve(id, 15);
    if (resolved) extraItems.push(resolved);
  }

  return { config: boxCfg, mod, view, effView, items, extraItems };
}

/**
 * Porting fedele di `deckTopItems` (`fub-barre.js:758-770`):
 * promuove lo strumento attivo o l'ultimo usato nella terza posizione del mazzo
 * senza duplicati, restituendo i restanti strumenti per il badge `+N`.
 */
export function deckTopItems(
  items: readonly FloatingBarItem[],
  lastUsedId: string | undefined,
  maxTop = 3,
): { top: FloatingBarItem[]; rest: FloatingBarItem[] } {
  const cap = Math.max(1, Math.floor(maxTop));
  if (items.length <= cap) {
    return { top: items.slice(), rest: [] };
  }
  const top = items.slice(0, cap);
  const activeIt = items.find((it) => !it.isAction && it.on === true);
  const promoted = activeIt ?? (lastUsedId ? items.find((it) => it.id === lastUsedId) : undefined);
  if (promoted && !top.some((it) => it.id === promoted.id)) {
    top[cap - 1] = promoted;
  }
  const topIds = new Set(top.map((it) => it.id));
  const rest = items.filter((it) => !topIds.has(it.id));
  return { top, rest };
}

function nextInCycle<T>(list: readonly T[], current: T): T {
  const index = list.indexOf(current);
  return list[(index + 1) % list.length]!;
}

function applyItemCssVars(el: HTMLElement, item: FloatingBarItem): void {
  if (!item.cssVars) return;
  for (const [key, value] of Object.entries(item.cssVars)) {
    el.style.setProperty(key, value);
  }
}

function createItemButton(
  doc: Document,
  item: FloatingBarItem,
  cls: string,
  showLabel: boolean,
  boxId: string,
  callbacks: BoxRenderCallbacks,
  lifetime: Lifetime,
): HTMLButtonElement {
  const btn = doc.createElement("button");
  btn.type = "button";
  btn.className = cls;
  btn.dataset.fbId = item.id;
  if (item.on) btn.setAttribute("aria-pressed", "true");
  if (item.opensPop) btn.setAttribute("aria-haspopup", "menu");
  if (item.disabled) {
    btn.disabled = true;
    btn.dataset.disabled = "true";
    if (item.disabledReason) btn.dataset.tip = item.disabledReason;
  } else {
    btn.dataset.tip = item.key ? `${item.fullLabel ?? item.label} (${item.key})` : item.fullLabel ?? item.label;
  }
  btn.setAttribute("aria-label", item.fullLabel ?? item.label);
  if (item.val !== undefined) btn.dataset.hasVal = "true";
  if (item.opensPop) btn.dataset.hasArrow = "true";
  applyItemCssVars(btn, item);

  if (item.customHtml) {
    btn.innerHTML = item.customHtml;
  } else {
    const iconSpan = doc.createElement("span");
    iconSpan.className = "v64-ic";
    iconSpan.setAttribute("aria-hidden", "true");
    iconSpan.innerHTML = item.icon;
    btn.append(iconSpan);

    if (showLabel) {
      const labelSpan = doc.createElement("span");
      labelSpan.className = "v64-lb";
      labelSpan.textContent = item.short ?? item.label;
      btn.append(labelSpan);
    }

    if (item.val !== undefined) {
      const valSpan = doc.createElement("span");
      valSpan.className = "v64-val";
      valSpan.textContent = item.val;
      btn.append(valSpan);
    }
  }

  lifetime.listen(btn, "click", () => {
    if (btn.disabled) return;
    callbacks.onRunItem(item, btn, boxId);
  });

  return btn;
}

function wireRovingKeys(container: HTMLElement, lifetime: Lifetime): void {
  const buttons = () =>
    [...container.querySelectorAll<HTMLButtonElement>("button:not([disabled])")].filter(
      (btn) => btn.tabIndex >= -1 && btn.closest("[inert]") === null,
    );

  const list = buttons();
  list.forEach((btn, idx) => {
    btn.tabIndex = idx === 0 ? 0 : -1;
  });

  lifetime.listen(container, "keydown", (e) => {
    const ke = e as KeyboardEvent;
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(ke.key)) return;
    const active = container.ownerDocument.activeElement;
    const items = buttons();
    const cur = items.findIndex((b) => b === active);
    if (cur < 0 || items.length <= 1) return;
    ke.preventDefault();
    let next = cur;
    if (ke.key === "ArrowRight") next = (cur + 1) % items.length;
    else if (ke.key === "ArrowLeft") next = (cur - 1 + items.length) % items.length;
    else if (ke.key === "Home") next = 0;
    else if (ke.key === "End") next = items.length - 1;
    items.forEach((b, idx) => {
      b.tabIndex = idx === next ? 0 : -1;
    });
    items[next]!.focus();
  });
}

export function renderBoxElement(
  data: ResolvedBoxData,
  opts: BoxRenderOptions,
  callbacks: BoxRenderCallbacks,
  lifetime: Lifetime,
): HTMLElement {
  const doc = document;
  const box = doc.createElement("section");
  box.className = "fbx";
  box.dataset.fbxId = data.config.id;
  box.dataset.view = data.view;
  const effView: BoxView = opts.autoFolded ? "folder" : data.effView;
  box.dataset.effView = effView;
  const folded = effView === "folder";
  if (folded) box.dataset.folded = "true";
  if (opts.autoFolded) box.dataset.autoFold = "true";
  if (opts.isFirst) box.dataset.first = "true";
  if (typeof data.config.w === "number") {
    box.dataset.w = "custom";
    box.style.setProperty("--fbx-w", `${Math.round(data.config.w)}px`);
  }
  box.setAttribute("aria-label", data.mod.title);

  // Intestazione `.fbx-h` con controlli protetti sotto modifica
  const head = doc.createElement("div");
  head.className = "fbx-h";

  const title = doc.createElement("span");
  title.className = "fbx-t";
  title.textContent = data.mod.shortTitle ?? data.mod.title;
  head.append(title);

  const custBar = doc.createElement("span");
  custBar.className = "fbx-cust";
  if (!opts.customizing) custBar.setAttribute("inert", "");

  const szBtn = doc.createElement("button");
  szBtn.type = "button";
  szBtn.className = "fbx-cust-sz";
  szBtn.tabIndex = opts.customizing ? 0 : -1;
  szBtn.textContent = data.config.size === "fold" ? t("barra.riquadro.espandi") : t("barra.riquadro.compatta");
  szBtn.setAttribute("aria-label", szBtn.textContent);
  lifetime.listen(szBtn, "click", () => {
    callbacks.onCycleSize(data.config.id, nextInCycle(SIZE_ORDER, data.config.size));
  });

  const vwBtn = doc.createElement("button");
  vwBtn.type = "button";
  vwBtn.className = "fbx-cust-vw";
  vwBtn.tabIndex = opts.customizing ? 0 : -1;
  const viewLabelKey =
    effView === "tiles"
      ? "barra.riquadro.vista.tessere"
      : effView === "rows"
        ? "barra.riquadro.vista.righe"
        : effView === "icons"
          ? "barra.riquadro.vista.icone"
          : "barra.riquadro.vista.cartella";
  vwBtn.textContent = t(viewLabelKey);
  vwBtn.setAttribute("aria-label", vwBtn.textContent);
  lifetime.listen(vwBtn, "click", () => {
    callbacks.onCycleView(data.config.id, nextInCycle(VIEW_ORDER, effView));
  });

  const rmBtn = doc.createElement("button");
  rmBtn.type = "button";
  rmBtn.className = "fbx-cust-rm";
  rmBtn.tabIndex = opts.customizing ? 0 : -1;
  rmBtn.textContent = "×";
  rmBtn.setAttribute("aria-label", t("barra.riquadro.rimuovi"));
  lifetime.listen(rmBtn, "click", () => {
    callbacks.onRemoveBox(data.config.id);
  });

  custBar.append(szBtn, vwBtn, rmBtn);
  head.append(custBar);

  lifetime.listen(head, "dblclick", () => {
    if (!opts.customizing) return;
    callbacks.onCycleSize(data.config.id, folded ? "open" : "fold");
  });

  box.append(head);

  // Corpo del riquadro
  const body = doc.createElement("div");
  body.className = "fbx-b";
  body.setAttribute("role", "group");
  body.setAttribute("aria-label", data.mod.title);

  const allItems = [...data.items, ...data.extraItems];

  if (allItems.length === 0) {
    body.dataset.empty = "true";
  } else if (folded) {
    // Vista `folder` — mazzo 6+1
    const folder = doc.createElement("div");
    folder.className = "v64-folder";
    const { top, rest } = deckTopItems(allItems, opts.lastUsedId, 3);
    folder.dataset.deckN = String(top.length);

    const deckTop = doc.createElement("div");
    deckTop.className = "v64-deck-top";
    for (const item of top) {
      deckTop.append(
        createItemButton(doc, item, "v64-deck-ic", false, data.config.id, callbacks, lifetime),
      );
    }
    folder.append(deckTop);

    // Mai "+0": il bottone del mazzo compare solo se ci sono voci restanti.
    if (rest.length > 0) {
      const more = doc.createElement("button");
      more.type = "button";
      more.className = "v64-deck-more";
      more.setAttribute("aria-haspopup", "menu");
      more.setAttribute("aria-label", `${t("barra.riquadro.apri_cartella")}: ${data.mod.title} (+${rest.length})`);

      const stack = doc.createElement("span");
      stack.className = "v64-deck-cards";
      stack.setAttribute("aria-hidden", "true");
      for (let i = 0; i < Math.min(3, rest.length); i++) {
        const card = doc.createElement("i");
        card.className = "v64-deck-card";
        stack.append(card);
      }

      const badge = doc.createElement("span");
      badge.className = "v64-deck-n";
      badge.textContent = `+${rest.length}`;

      more.append(stack, badge);
      lifetime.listen(more, "click", () => {
        callbacks.onOpenFolderPop(more, allItems, data.mod.title, data.config.id);
      });
      folder.append(more);
    }

    body.append(folder);
  } else {
    const grid = doc.createElement("div");
    grid.className =
      data.view === "tiles" ? "v64-tiles" : data.view === "rows" ? "v64-rows" : "v64-icons";
    const btnCls =
      data.view === "tiles" ? "v64-tile" : data.view === "rows" ? "v64-row" : "v64-ico";
    const showLabel = data.view === "rows" || (data.view === "tiles" && opts.ribLabels);
    for (const item of data.items) {
      grid.append(createItemButton(doc, item, btnCls, showLabel, data.config.id, callbacks, lifetime));
    }
    if (data.extraItems.length > 0) {
      const extraBtn = doc.createElement("button");
      extraBtn.type = "button";
      extraBtn.className = "v64-extra";
      extraBtn.setAttribute("aria-haspopup", "menu");
      extraBtn.setAttribute("aria-label", `${data.mod.title} (+${data.extraItems.length})`);
      extraBtn.textContent = `+${data.extraItems.length}`;
      lifetime.listen(extraBtn, "click", () => {
        callbacks.onOpenFolderPop(extraBtn, data.extraItems, data.mod.title, data.config.id);
      });
      grid.append(extraBtn);
    }
    body.append(grid);
  }

  wireRovingKeys(body, lifetime);
  box.append(body);

  // Maniglia di ridimensionamento (attiva solo in modifica)
  const resizeHandle = doc.createElement("button");
  resizeHandle.type = "button";
  resizeHandle.className = "fbx-rz";
  resizeHandle.setAttribute("aria-label", t("barra.riquadro.ridimensiona"));
  resizeHandle.tabIndex = opts.customizing ? 0 : -1;
  if (!opts.customizing) resizeHandle.setAttribute("inert", "");

  const stepPx = opts.resizeStepPx ?? 48;
  const minW = opts.minW ?? 96;
  const maxW = opts.maxW ?? 520;

  lifetime.listen(resizeHandle, "pointerdown", (e) => {
    if (!opts.customizing) return;
    const pe = e as PointerEvent;
    const hostEl = box.parentElement ?? doc.body;
    startBoxResize(
      box,
      pe,
      { minW, maxW, stepPx, hostEl, onCommit: (w) => callbacks.onBoxWidthChange(data.config.id, w) },
      lifetime,
    );
  });

  lifetime.listen(resizeHandle, "dblclick", () => {
    if (!opts.customizing) return;
    callbacks.onBoxWidthChange(data.config.id, "fit");
  });

  lifetime.listen(resizeHandle, "keydown", (e) => {
    if (!opts.customizing) return;
    const ke = e as KeyboardEvent;
    if (!ke.shiftKey || (ke.key !== "ArrowLeft" && ke.key !== "ArrowRight")) return;
    ke.preventDefault();
    const cur = typeof data.config.w === "number" ? data.config.w : Math.max(minW, Math.round(box.offsetWidth || minW));
    const delta = ke.key === "ArrowRight" ? stepPx : -stepPx;
    const snapped = Math.max(minW, Math.min(maxW, Math.round((cur + delta) / stepPx) * stepPx));
    callbacks.onBoxWidthChange(data.config.id, snapped);
  });

  box.append(resizeHandle);
  return box;
}

export interface StartBoxResizeOptions {
  readonly minW: number;
  readonly maxW: number;
  readonly stepPx: number;
  readonly hostEl: HTMLElement;
  readonly onCommit: (w: BoxWidth) => void;
}

/** Porting fedele di `startBoxResize` + `.fbx-guide` (`fub-barre.js:2522-2598`). */
export function startBoxResize(
  boxEl: HTMLElement,
  event: PointerEvent,
  opts: StartBoxResizeOptions,
  lifetime: Lifetime,
): void {
  event.preventDefault();
  event.stopPropagation();

  const doc = boxEl.ownerDocument;
  const startX = event.clientX;
  const startRect = boxEl.getBoundingClientRect();
  const startW = Math.max(opts.minW, Math.round(startRect.width || opts.minW));
  const hostRect = opts.hostEl.getBoundingClientRect();
  const target = event.currentTarget instanceof HTMLElement ? event.currentTarget : boxEl;

  if (typeof target.setPointerCapture === "function") {
    try {
      target.setPointerCapture(event.pointerId);
    } catch {
      // Alcuni test sintetici non hanno un pointer attivo.
    }
  }

  boxEl.dataset.sizing = "true";
  const guide = doc.createElement("i");
  guide.className = "fbx-guide";
  guide.setAttribute("aria-hidden", "true");
  opts.hostEl.appendChild(guide);

  let currentW = startW;
  let finished = false;
  const step = Math.max(8, opts.stepPx);

  const updateWidth = (rawW: number): void => {
    const clamped = Math.max(opts.minW, Math.min(opts.maxW, rawW));
    const snapped = Math.max(opts.minW, Math.min(opts.maxW, Math.round(clamped / step) * step));
    currentW = snapped;
    boxEl.style.setProperty("--fbx-w", `${snapped}px`);
    const guideLeft = Math.round(startRect.left - hostRect.left + snapped);
    guide.style.setProperty("left", `${guideLeft}px`);
  };

  updateWidth(startW);

  const cleanup = (commit: boolean): void => {
    if (finished) return;
    finished = true;
    delete boxEl.dataset.sizing;
    guide.remove();
    doc.removeEventListener("pointermove", onMove);
    doc.removeEventListener("pointerup", onUp);
    doc.removeEventListener("pointercancel", onCancel);
    doc.removeEventListener("keydown", onKey);
    if (typeof target.releasePointerCapture === "function") {
      try {
        target.releasePointerCapture(event.pointerId);
      } catch {
        // Ignora.
      }
    }
    if (commit) {
      opts.onCommit(currentW);
    } else {
      boxEl.style.setProperty("--fbx-w", `${startW}px`);
    }
  };

  const onMove = (e: PointerEvent): void => {
    updateWidth(startW + (e.clientX - startX));
  };
  const onUp = (): void => cleanup(true);
  const onCancel = (): void => cleanup(false);
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === "Escape") {
      e.preventDefault();
      cleanup(false);
    }
  };

  doc.addEventListener("pointermove", onMove);
  doc.addEventListener("pointerup", onUp);
  doc.addEventListener("pointercancel", onCancel);
  doc.addEventListener("keydown", onKey);
  lifetime.add(() => cleanup(false));
}
