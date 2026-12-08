// Riquadri `.fbx` modulari della barra fluttuante: 4 viste (`tiles`, `rows`,
// `icons`, `folder`), mazzo `6+1` con promozione dell'attivo/recente, roving
// tabindex, protezione principianti (`data-fb-customizing`) e ridimensionamento
// diretto con guida magnetica `.fbx-guide` (`PLAN.md` T6).
// Porting fedele di `PLAN-ui/src/fub-barre.js` righe 404-460, 758-815, 1560-1855, 2522-2598.
import { t } from "../../i18n/strings";
import { openLifetime, type Lifetime } from "../../ui/lifetime";
import { showContextMenu, type MenuItem } from "../../ui/menu";
import { floatingBarIcon } from "./icons";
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
  /** Copia o toglie la voce dai preferiti (le puntine `svb-tile-pin`/`svb-row-pin`). */
  readonly onTogglePin?: (itemId: string) => void;
}

export interface BoxRenderOptions {
  readonly ribLabels: boolean;
  readonly customizing: boolean;
  readonly lastUsedId?: string;
  readonly isFirst: boolean;
  /** La voce è già fra i preferiti. */
  readonly isPinned?: (itemId: string) => boolean;
  readonly autoFolded?: boolean;
  readonly resizeStepPx?: number;
  readonly minW?: number;
  readonly maxW?: number;
}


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

function applyItemCssVars(el: HTMLElement, item: FloatingBarItem): void {
  if (!item.cssVars) return;
  for (const [key, value] of Object.entries(item.cssVars)) {
    el.style.setProperty(key, value);
  }
}

/** Il tip delle voci come nel simulatore: nome, poi motivo o scorciatoia dopo `|`. */
export function itemTip(item: FloatingBarItem): string {
  const name = item.fullLabel ?? item.label;
  if (item.disabledReason) return `${name}: ${item.disabledReason}`;
  return item.key ? `${name}|${item.key}` : name;
}

/** `renderIconInner` del simulatore (`fub-barre.js:506-517`). */
export function iconInner(doc: Document, item: FloatingBarItem, isTile: boolean): HTMLElement | null {
  if (item.isFs && item.fsHtml !== undefined) {
    const s = doc.createElement("span");
    s.className = "svb-ic svb-fs-in";
    s.innerHTML = item.fsHtml;
    return s;
  }
  if (item.customHtml) {
    const s = doc.createElement("span");
    s.className = "svb-ic";
    s.innerHTML = item.customHtml;
    return s;
  }
  if (item.val !== undefined) {
    if (!isTile) return null;
    const s = doc.createElement("span");
    s.className = "svb-tile-val";
    const v = doc.createElement("span");
    v.textContent = item.val;
    s.append(v);
    s.insertAdjacentHTML("beforeend", floatingBarIcon("caret-down", 11));
    return s;
  }
  const s = doc.createElement("span");
  s.className = "svb-ic";
  s.setAttribute("aria-hidden", "true");
  s.innerHTML = item.icon;
  if (item.hasColor) {
    const bar = doc.createElement("i");
    bar.className = "of-cbar";
    s.append(bar);
  }
  return s;
}

function pickButton(
  doc: Document,
  item: FloatingBarItem,
  cls: string,
  boxId: string,
  callbacks: BoxRenderCallbacks,
  lifetime: Lifetime,
): HTMLButtonElement {
  const btn = doc.createElement("button");
  btn.type = "button";
  btn.className = cls;
  btn.dataset.fbId = item.id;
  btn.dataset.svbPick = item.id;
  btn.setAttribute("aria-pressed", String(item.on === true));
  btn.setAttribute("aria-disabled", String(item.disabled === true));
  if (item.hasColor && !item.color) btn.dataset.nocol = "true";
  if (item.opensPop) btn.setAttribute("aria-haspopup", "menu");
  if (item.disabled) btn.dataset.disabled = "true";
  btn.setAttribute("aria-label", item.fullLabel ?? item.label);
  btn.dataset.tip = itemTip(item);
  applyItemCssVars(btn, item);
  if (item.hasColor) btn.style.setProperty("--fb-col", item.color || "transparent");
  lifetime.listen(btn, "click", () => {
    if (item.disabled) return;
    callbacks.onRunItem(item, btn, boxId);
  });
  if (item.disabled) fermaTastiSpento(btn, (type, fn) => lifetime.listen(btn, type, fn));
  return btn;
}

/// Una voce spenta resta raggiungibile (il suggerimento dice perché), ma Invio e
/// Spazio si fermano qui, prima che il browser ne faccia un clic.
export function fermaTastiSpento(
  btn: HTMLButtonElement,
  listen: (type: "keydown" | "keyup", fn: (event: KeyboardEvent) => void) => void,
): void {
  const stop = (event: KeyboardEvent) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    event.stopPropagation();
  };
  listen("keydown", stop);
  listen("keyup", stop);
}

function pinButton(
  doc: Document,
  item: FloatingBarItem,
  cls: string,
  pinned: boolean,
  callbacks: BoxRenderCallbacks,
  lifetime: Lifetime,
): HTMLButtonElement | null {
  if (!callbacks.onTogglePin) return null;
  const pin = doc.createElement("button");
  pin.type = "button";
  pin.className = cls;
  pin.dataset.svbPin = item.id;
  pin.tabIndex = -1;
  pin.setAttribute("aria-pressed", String(pinned));
  // `fub-barre.js:2261`: la puntina copia la voce nei preferiti (la stella della Libreria la aggiunge).
  const label = pinned ? t("barra.preferiti.rimuovi") : t("barra.preferiti.copia");
  pin.setAttribute("aria-label", label);
  pin.dataset.tip = label;
  // `fub-barre.js:2261,2276,2328`: 11 px sulle tessere e sulle righe, 12 sulle pastiglie.
  pin.innerHTML = floatingBarIcon("pin", cls === "svb-pin" ? 12 : 11);
  lifetime.listen(pin, "click", (e) => {
    e.stopPropagation();
    callbacks.onTogglePin?.(item.id);
  });
  return pin;
}

/** `renderV64Tile` del simulatore (`fub-barre.js:2302-2316`). */
function renderTile(
  doc: Document,
  item: FloatingBarItem,
  boxId: string,
  idx: number,
  pinned: boolean,
  callbacks: BoxRenderCallbacks,
  lifetime: Lifetime,
): HTMLElement {
  const tile = doc.createElement("div");
  tile.className = "svb-tile";
  tile.dataset.active = String(item.on === true);
  tile.dataset.pinned = String(pinned);
  if (item.opensPop) tile.dataset.hasArrow = "true";
  if (item.val !== undefined) tile.dataset.hasVal = "true";
  tile.dataset.svbDrag = item.id;
  tile.dataset.fbxBox = boxId;
  tile.dataset.svbZone = "main";
  tile.dataset.svbIdx = String(idx);
  tile.dataset.v64Name = item.fullLabel ?? item.label;
  const btn = pickButton(doc, item, "svb-tile-btn", boxId, callbacks, lifetime);
  const inner = iconInner(doc, item, true);
  if (item.val !== undefined) {
    if (inner) btn.append(inner);
  } else {
    const box = doc.createElement("span");
    box.className = "svb-tile-ic";
    if (item.hasColor && !item.color) box.dataset.nocol = "true";
    if (inner) box.append(inner);
    btn.append(box);
  }
  const lbl = doc.createElement("span");
  lbl.className = "svb-tile-lbl";
  lbl.textContent = item.short ?? item.label;
  btn.append(lbl);
  tile.append(btn);
  const pin = pinButton(doc, item, "svb-tile-pin", pinned, callbacks, lifetime);
  if (pin) tile.append(pin);
  return tile;
}

/** `renderV64Row` del simulatore (`fub-barre.js:2317-2331`): righe e solo icone. */
function renderRow(
  doc: Document,
  item: FloatingBarItem,
  boxId: string,
  idx: number,
  pinned: boolean,
  callbacks: BoxRenderCallbacks,
  lifetime: Lifetime,
): HTMLElement {
  const row = doc.createElement("div");
  row.className = "svb-row";
  row.dataset.active = String(item.on === true);
  row.dataset.pinned = String(pinned);
  if (item.opensPop) row.dataset.hasArrow = "true";
  if (item.val !== undefined) row.dataset.hasVal = "true";
  row.dataset.svbDrag = item.id;
  row.dataset.fbxBox = boxId;
  row.dataset.svbZone = "main";
  row.dataset.svbIdx = String(idx);
  row.dataset.v64Name = item.fullLabel ?? item.label;
  const btn = pickButton(doc, item, "svb-row-btn", boxId, callbacks, lifetime);
  const inner = iconInner(doc, item, false);
  if (inner) btn.append(inner);
  if (item.val !== undefined) {
    const v = doc.createElement("span");
    v.className = "svb-pi-val";
    v.textContent = item.val;
    btn.append(v);
    btn.insertAdjacentHTML("beforeend", floatingBarIcon("caret-down", 11));
    btn.lastElementChild?.classList.add("svb-pi-car");
  } else {
    const lbl = doc.createElement("span");
    lbl.className = "svb-row-lbl";
    lbl.textContent = item.short ?? item.label;
    btn.append(lbl);
  }
  row.append(btn);
  const pin = pinButton(doc, item, "svb-row-pin", pinned, callbacks, lifetime);
  if (pin) row.append(pin);
  return row;
}

/** Gli «occhi» della maniglia (`lift.js:140`), costruiti nodo per nodo: le
 * due figure (`open`, `held`) le alterna il CSS, quindi non passano dal
 * costrutto delle icone. */
function gripEyes(doc: Document): SVGSVGElement {
  const NS = "http://www.w3.org/2000/svg";
  const svg = doc.createElementNS(NS, "svg");
  svg.setAttribute("class", "grip-eyes");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", "16");
  svg.setAttribute("height", "16");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  for (const [cls, d] of [
    ["open", "M4.8 8h.01M11.2 8h.01"],
    ["held", "M3 7.4q1.7 1.6 3.4 0M9.6 7.4q1.7 1.6 3.4 0"],
  ] as const) {
    const path = doc.createElementNS(NS, "path");
    path.setAttribute("class", cls);
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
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

/**
 * Un riquadro `.fbx` come lo costruisce il simulatore nel ramo v64 (`fub-barre.js:2333-2357`):
 * `.v64-open` con intestazione (maniglia, titolo, «altre voci», menu), corpo con le voci e la
 * cartella `.v64-folder` col mazzo. I comandi di personalizzazione (vista, cartella, rimuovi)
 * stanno nel menu del riquadro, come nel simulatore, non più in pulsanti di testo.
 */
export function renderBoxElement(
  data: ResolvedBoxData,
  opts: BoxRenderOptions,
  callbacks: BoxRenderCallbacks,
  lifetime: Lifetime,
): HTMLElement {
  const doc = document;
  const boxId = data.config.id;
  const title = data.mod.title;
  const box = doc.createElement("section");
  box.className = "fbx";
  box.dataset.fbxId = boxId;
  box.dataset.fbxTitle = title;
  box.dataset.view = data.view;
  const effView: BoxView = opts.autoFolded ? "folder" : data.effView;
  box.dataset.effView = effView;
  const folded = effView === "folder";
  box.dataset.folded = String(folded);
  if (opts.autoFolded) box.dataset.autoFold = "true";
  if (opts.isFirst) box.dataset.first = "true";
  box.dataset.w = "fit";
  if (typeof data.config.w === "number") {
    box.dataset.w = "px";
    box.style.setProperty("--fbx-w", `${Math.round(data.config.w)}px`);
  }
  box.setAttribute("aria-label", title);

  const open = doc.createElement("div");
  open.className = "v64-open";

  // Intestazione
  const head = doc.createElement("header");
  head.className = "fbx-h";
  const grip = doc.createElement("button");
  grip.type = "button";
  grip.className = "fbx-grip";
  grip.setAttribute("aria-label", t("barra.riquadro.sposta", { titolo: title }));
  grip.setAttribute("aria-haspopup", "menu");
  grip.append(gripEyes(doc));
  const tt = doc.createElement("b");
  tt.className = "fbx-t";
  const tl = doc.createElement("span");
  tl.className = "fbx-tl";
  tl.textContent = title;
  tt.append(tl);
  if (data.mod.shortTitle && data.mod.shortTitle !== title) {
    const ts = doc.createElement("span");
    ts.className = "fbx-ts";
    ts.textContent = data.mod.shortTitle;
    tt.append(ts);
  }
  const live = doc.createElement("em");
  live.className = "v64-live";
  live.dataset.v64Live = "";
  live.setAttribute("aria-hidden", "true");
  const more = doc.createElement("button");
  more.type = "button";
  more.className = "fbx-more";
  more.dataset.fbxMore = boxId;
  more.setAttribute("aria-haspopup", "dialog");
  more.setAttribute("aria-expanded", "false");
  more.setAttribute("aria-label", t("barra.riquadro.altre", { titolo: title }));
  const moreN = doc.createElement("b");
  more.append(moreN);
  more.insertAdjacentHTML("beforeend", floatingBarIcon("caret-down", 9));
  if (data.extraItems.length > 0) {
    moreN.textContent = `+${data.extraItems.length}`;
    more.dataset.hasActive = String(data.extraItems.some((it) => !it.isAction && it.on));
    lifetime.listen(more, "click", () => {
      callbacks.onOpenFolderPop(more, data.extraItems, title, boxId);
    });
  } else {
    more.hidden = true;
  }
  const menu = doc.createElement("button");
  menu.type = "button";
  menu.className = "fbx-menu";
  menu.dataset.fbxMenu = boxId;
  menu.setAttribute("aria-haspopup", "menu");
  menu.setAttribute("aria-expanded", "false");
  menu.setAttribute("aria-label", t("barra.riquadro.azioni", { titolo: title }));
  menu.dataset.tip = t("barra.riquadro.azioni_tip");
  menu.innerHTML = floatingBarIcon("more", 12);
  const openMenu = (anchor: HTMLElement): void => {
    if (callbacks.onOpenBoxMenu) {
      callbacks.onOpenBoxMenu(boxId, anchor);
      return;
    }
    openBoxMenu(anchor, data, effView, callbacks);
  };
  lifetime.listen(menu, "click", () => openMenu(menu));
  lifetime.listen(grip, "click", () => {
    if (opts.customizing) return;
    openMenu(grip);
  });
  head.append(grip, tt, live, more, menu);

  lifetime.listen(head, "dblclick", (e) => {
    if ((e.target as Element | null)?.closest("button")) return;
    callbacks.onCycleSize(boxId, folded ? "auto" : "fold");
  });

  // Corpo
  const body = doc.createElement("div");
  body.className = "fbx-body";
  body.dataset.view = data.view;
  body.dataset.effView = effView;
  body.dataset.fbxDrop = boxId;
  body.setAttribute("role", "group");
  body.setAttribute("aria-label", title);
  const pinnedOf = (id: string): boolean => opts.isPinned?.(id) ?? false;
  if (data.items.length === 0) {
    const empty = doc.createElement("span");
    empty.className = "fbx-empty-drop";
    empty.textContent = t("barra.riquadro.trascina_qui");
    body.append(empty);
  } else {
    data.items.forEach((item, idx) => {
      body.append(
        data.view === "tiles"
          ? renderTile(doc, item, boxId, idx, pinnedOf(item.id), callbacks, lifetime)
          : renderRow(doc, item, boxId, idx, pinnedOf(item.id), callbacks, lifetime),
      );
    });
  }
  wireRovingKeys(body, lifetime);

  // Cartella: il mazzo con le prime tre voci e la pila «+N»
  const folder = doc.createElement("div");
  folder.className = "v64-folder";
  folder.dataset.fbxCap = boxId;
  const allItems = [...data.items, ...data.extraItems];
  const { top, rest } = deckTopItems(allItems, opts.lastUsedId, 3);
  const deck = doc.createElement("div");
  deck.className = "v64-deck-grid";
  deck.dataset.deckN = String(rest.length > 0 ? 4 : Math.max(1, top.length));
  for (const item of top) {
    const b = pickButton(doc, item, "v64-deck-ic", boxId, callbacks, lifetime);
    b.dataset.v64Name = item.fullLabel ?? item.label;
    b.dataset.active = String(item.on === true);
    b.dataset.tip = itemTip(item).replace("|", ": ");
    const inner = iconInner(doc, item, false);
    if (inner) b.append(inner);
    deck.append(b);
  }
  // Mai «+0»: la pila compare solo se ci sono voci restanti.
  if (rest.length > 0) {
    const pile = doc.createElement("button");
    pile.type = "button";
    pile.className = "v64-deck-more";
    pile.dataset.fbxExplode = boxId;
    pile.dataset.v64Name = `${title} (+${rest.length})`;
    pile.setAttribute("aria-haspopup", "dialog");
    pile.setAttribute("aria-expanded", "false");
    // `fub-barre.js:2342`.
    pile.setAttribute("aria-label", t("barra.riquadro.apri_tutti", { titolo: title, n: String(rest.length) }));
    pile.dataset.tip = t("barra.riquadro.altri_tip", { titolo: title, n: String(rest.length) });
    for (const c of ["v64-deck-c v64-deck-c3", "v64-deck-c v64-deck-c2"]) {
      const card = doc.createElement("span");
      card.className = c;
      pile.append(card);
    }
    const n = doc.createElement("span");
    n.className = "v64-deck-c1";
    n.textContent = `+${rest.length}`;
    pile.append(n);
    lifetime.listen(pile, "click", () => {
      callbacks.onOpenFolderPop(pile, allItems, title, boxId);
    });
    deck.append(pile);
  }
  folder.append(deck);

  open.append(head, body, folder);
  box.append(open);
  return box;
}

/** Il menu del riquadro (simulatore: «Tipo di riquadro, priorità, sposta»). */
function openBoxMenu(
  anchor: HTMLElement,
  data: ResolvedBoxData,
  effView: BoxView,
  callbacks: BoxRenderCallbacks,
): void {
  const boxId = data.config.id;
  const views: readonly [BoxView, Parameters<typeof t>[0]][] = [
    ["tiles", "barra.riquadro.vista.tessere"],
    ["rows", "barra.riquadro.vista.righe"],
    ["icons", "barra.riquadro.vista.icone"],
    ["folder", "barra.riquadro.vista.cartella"],
  ];
  const items: MenuItem[] = views.map(([view, key], i) => ({
    label: t(key),
    choice: "radio",
    checked: effView === view,
    group: i === 0 ? t("barra.riquadro.tipo") : undefined,
    heading: i === 0,
    run: () => callbacks.onCycleView(boxId, view),
  }));
  if (typeof data.config.w === "number") {
    items.push({
      label: t("barra.riquadro.adatta"),
      separator: true,
      run: () => callbacks.onBoxWidthChange(boxId, "fit"),
    });
  }
  items.push({
    label: t("barra.riquadro.rimuovi"),
    danger: true,
    separator: true,
    run: () => callbacks.onRemoveBox(boxId),
  });
  anchor.setAttribute("aria-expanded", "true");
  showContextMenu(anchor, items, { onClose: () => anchor.setAttribute("aria-expanded", "false") });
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

  const dragLife = openLifetime();

  const cleanup = (commit: boolean): void => {
    if (finished) return;
    finished = true;
    delete boxEl.dataset.sizing;
    guide.remove();
    dragLife.close();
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

  dragLife.listen(doc, "pointermove", onMove);
  dragLife.listen(doc, "pointerup", onUp);
  dragLife.listen(doc, "pointercancel", onCancel);
  dragLife.listen(doc, "keydown", onKey);
  lifetime.add(() => cleanup(false));
}
