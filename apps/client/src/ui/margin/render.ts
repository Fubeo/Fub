// Il margine a riquadri sul computer (`piano/cornice-margine`, T7).
// Costruisce la pila di riquadri (`.box`) divisi in schede del file (a
// sinistra) e schede del Vault (a destra), leggendo e salvando `margin.layout`.
import { keepingScroll } from "../keep-scroll";
import { animate } from "../../moto/animate";
import { motionLevel } from "../../moto/level";
import { t } from "../../i18n/strings";
import { activeDoc } from "../../state/layout";
import { on, openVaultRoot } from "../../state/store";
import { iconEl, registerIcon } from "../icons";
import { inspectorGroup } from "../inspector-tabs";
import { openLifetime, type Lifetime } from "../lifetime";
import { gripEyes } from "../lift";
import { setTooltip } from "../tooltip";
import { mountMarginBoxes } from "./boxes";
import { mountMarginTabs } from "./tabs";
import { vaultLayout, type MarginEdit } from "./vault-layout";
import {
  BOX_MAX,
  BOX_MIN,
  currentTab,
  marginGroup,
  picked,
  shownBoxes,
  withBox,
  type BoxHeight,
  type MarginGroup,
  type MarginLayout,
  type MarginView,
} from "./model";

/// Le schede nuove fatte prima che arrivi la disposizione salvata: `m1` può
/// essere già di una scheda che sta sul disco.
let earlyTabs = 0;

let boxAddRegistered = false;
export function ensureMarginIcons(): void {
  if (boxAddRegistered) return;
  boxAddRegistered = true;
  try {
    registerIcon("box-add", [
      "M12.5 4.5h-5a3 3 0 0 0-3 3v9a3 3 0 0 0 3 3h9a3 3 0 0 0 3-3v-5",
      "M4.5 9.5h8",
      "M17.75 2.75v6M14.75 5.75h6",
    ]);
  } catch {
    // Già registrata.
  }
}

export interface MarginContext {
  readonly pane: HTMLElement;
  readonly stack: HTMLElement;
  readonly panels: readonly HTMLElement[];
  readonly surfacePanels: readonly HTMLElement[];
  readonly onShown: (panel: HTMLElement) => void;
}

export interface MarginHandle {
  open(viewId: string): boolean;
  focus(): boolean;
  teardown(): void;
}

function viewOfPanel(
  panel: HTMLElement,
  surfacePanels: readonly HTMLElement[],
): MarginView {
  const id = panel.dataset.viewId ?? "";
  if (surfacePanels.includes(panel)) {
    const group = inferSurfaceGroup(id);
    return { id, kind: "surface", group };
  }
  const group = inspectorGroup(panel);
  return { id, kind: group === "vault" ? "vault" : "document" };
}

function inferSurfaceGroup(viewId: string): MarginGroup {
  if (viewId.startsWith("draw.")) return "svg";
  if (viewId.startsWith("rich.")) return "docx";
  if (viewId.startsWith("canvas.")) return "canvas";
  if (viewId.startsWith("pdf.")) return "pdf";
  if (viewId.startsWith("grid.") || viewId.startsWith("sheet.")) return "xlsx";
  if (viewId.startsWith("ex.")) return "ex";
  if (viewId.startsWith("media.") || viewId.startsWith("img.")) return "img";
  return "nota";
}

function boxEdges(box: HTMLElement): void {
  const body = box.querySelector<HTMLElement>(":scope > .box-b");
  if (!body) return;
  box.toggleAttribute("data-up", body.scrollTop > 1);
  box.toggleAttribute("data-down", body.scrollTop + body.clientHeight < body.scrollHeight - 1);
}

/// Scrive l'altezza del riquadro. Il valore della maniglia per chi legge lo
/// schermo, quando l'altezza la decide il contenuto, si legge dopo, con
/// `sizeValue`: una lettura fra le scritture di ogni riquadro forzerebbe un
/// layout per riquadro a ogni cambio di nota.
function setBoxHeight(box: HTMLElement, h: BoxHeight): void {
  box.dataset.h = typeof h === "number" ? "px" : h;
  if (typeof h === "number") {
    box.style.setProperty("--h", `${Math.max(BOX_MIN, Math.round(h))}px`);
  } else {
    box.style.removeProperty("--h");
  }
}

/// Il valore della maniglia dell'altezza: letto, quindi da chiamare dopo
/// tutte le scritture del giro.
function sizeValue(box: HTMLElement, h: BoxHeight): void {
  const size = box.querySelector<HTMLElement>(":scope > i.box-size");
  if (!size) return;
  const val = typeof h === "number" ? Math.max(BOX_MIN, Math.round(h)) : Math.max(BOX_MIN, Math.round(box.offsetHeight || BOX_MIN));
  const text = String(val);
  if (size.getAttribute("aria-valuenow") !== text) size.setAttribute("aria-valuenow", text);
}

function decorateBox(panel: HTMLElement, life: Lifetime): void {
  const viewId = panel.dataset.viewId ?? "";
  const titleEl = panel.querySelector<HTMLElement>(":scope > .panel-title");
  const titleText = titleEl?.textContent?.trim() || viewId;
  const iconName = titleEl?.dataset.icon ?? "outline";

  panel.classList.add("box");
  panel.dataset.box = viewId;
  panel.setAttribute("aria-label", titleText);

  const body = panel.querySelector<HTMLElement>(":scope > .declared-view");
  if (body) body.classList.add("box-b");

  if (!panel.querySelector(":scope > header.box-h")) {
    const header = document.createElement("header");
    header.className = "box-h";

    const grip = document.createElement("button");
    grip.type = "button";
    grip.className = "box-grip";
    grip.setAttribute("aria-label", t("margine.sposta", { name: titleText }));
    grip.setAttribute("aria-keyshortcuts", "Control+Shift+ArrowUp Control+Shift+ArrowDown");
    grip.setAttribute("aria-haspopup", "menu");
    setTooltip(grip, t("margine.spostaTip"));
    const glyph = iconEl(iconName) ?? iconEl("outline");
    if (glyph) grip.append(glyph);
    grip.append(gripEyes());
    header.append(grip);

    const b = document.createElement("b");
    b.className = "box-t";
    b.textContent = titleText;
    header.append(b);

    const count = document.createElement("span");
    count.className = "box-n";
    header.append(count);

    const grow = document.createElement("span");
    grow.className = "grow";
    header.append(grow);

    const more = document.createElement("button");
    more.type = "button";
    more.className = "titlebar-btn box-more";
    more.dataset.boxMenu = "";
    more.setAttribute("aria-haspopup", "menu");
    more.setAttribute("aria-expanded", "false");
    more.setAttribute("aria-label", t("margine.azioni", { name: titleText }));
    setTooltip(more, t("margine.azioniTip"));
    const moreSvg = iconEl("more");
    if (moreSvg) more.append(moreSvg);
    header.append(more);

    if (body) panel.insertBefore(header, body);
    else panel.prepend(header);
  }

  if (!panel.querySelector(":scope > i.box-size")) {
    const size = document.createElement("i");
    size.className = "box-size";
    size.setAttribute("role", "separator");
    size.setAttribute("aria-orientation", "horizontal");
    size.setAttribute("aria-valuemin", String(BOX_MIN));
    size.setAttribute("aria-valuemax", String(BOX_MAX));
    size.setAttribute("aria-valuenow", String(BOX_MIN));
    size.tabIndex = 0;
    size.setAttribute("aria-label", t("margine.altezzaLabel", { name: titleText }));
    setTooltip(size, t("margine.altezzaTip"));
    panel.append(size);
  }

  if (body) {
    life.listen(body, "scroll", () => boxEdges(panel), { passive: true });
    // Il `ResizeObserver` avvisa subito una prima volta, dopo il layout: le
    // ombre ai bordi si leggono lì, senza forzare un layout per riquadro
    // mentre la barra si costruisce.
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(() => boxEdges(panel));
      ro.observe(body);
      life.add(() => ro.disconnect());
    } else boxEdges(panel);
    if (viewId === "outline") countHeadings(panel, body, life);
  }
}

/// Il numero accanto a «Struttura» conta i titoli della nota, come nel
/// simulatore (`margin.js` 97): ogni titolo è un `treeitem` dell'albero della
/// vista (`build_outline_view`), a qualunque livello.
function countHeadings(panel: HTMLElement, body: HTMLElement, life: Lifetime): void {
  const badge = panel.querySelector<HTMLElement>(":scope > header.box-h > .box-n");
  if (!badge) return;
  const sync = (): void => {
    const n = body.querySelectorAll(".ui-tree [role=treeitem]").length;
    badge.textContent = n > 0 ? String(n) : "";
  };
  sync();
  if (typeof MutationObserver === "undefined") return;
  const mo = new MutationObserver(sync);
  mo.observe(body, { childList: true, subtree: true });
  life.add(() => mo.disconnect());
}

/// Porta in vista il riquadro chiesto e ne accende il titolo per un attimo
/// (`openSection` del prototipo). Col moto ridotto si vede e basta.
function flashBox(panel: HTMLElement): void {
  const still = motionLevel() === "reduced";
  panel.scrollIntoView?.({ block: "nearest", behavior: still ? "auto" : "smooth" });
  const title = panel.querySelector<HTMLElement>(":scope > header.box-h > .box-t");
  if (still || !title || typeof title.animate !== "function") return;
  // Un colore, che `moto/animate.ts` non muove (solo posa e opacità).
  title.animate([{ color: "var(--accent)" }, { color: "var(--accent)", offset: 0.5 }, {}], { duration: 900 });
}

export function buildMargin(ctx: MarginContext): MarginHandle {
  ensureMarginIcons();
  const life = openLifetime();
  const { pane, stack, panels, surfacePanels, onShown } = ctx;

  pane.dataset.margin = "pila";
  // La stessa colonna, sul telefono, è l'«Ispettore»: il nome lo dà chi la riempie.
  pane.dataset.i18nLabel = "margine.region";
  pane.setAttribute("aria-label", t("margine.region"));
  // Rimuove eventuali testate del vecchio ispettore (passaggio telefono -> desktop).
  stack.querySelector(".inspector-tabs")?.remove();
  stack.querySelector(".inspector-title")?.remove();

  // Contenitore `.insp-head` prima dello stack
  let head = pane.querySelector<HTMLElement>(":scope > .insp-head");
  if (!head) {
    head = document.createElement("div");
    head.className = "insp-head";
    pane.prepend(head);
  }
  head.replaceChildren();

  const mtabs = document.createElement("div");
  mtabs.id = "mtabs";
  mtabs.className = "segm mtabs";
  mtabs.setAttribute("role", "tablist");
  mtabs.setAttribute("aria-label", t("margine.schede"));
  head.append(mtabs);

  const grow = document.createElement("span");
  grow.className = "grow";
  head.append(grow);

  const addBtn = document.createElement("button");
  addBtn.type = "button";
  addBtn.className = "titlebar-btn titlebar-btn--m";
  addBtn.dataset.act = "box-add";
  addBtn.setAttribute("aria-label", t("margine.riquadriScheda"));
  addBtn.setAttribute("aria-haspopup", "menu");
  addBtn.setAttribute("aria-expanded", "false");
  setTooltip(addBtn, t("margine.riquadriTip"));
  const addSvg = iconEl("box-add");
  if (addSvg) addBtn.append(addSvg);
  head.append(addBtn);

  // Avvolge `#views-right` in `div.insp-stack#stack-box`
  stack.classList.add("mstack");
  let stackBox = pane.querySelector<HTMLElement>(":scope > #stack-box");
  if (!stackBox) {
    stackBox = document.createElement("div");
    stackBox.id = "stack-box";
    stackBox.className = "insp-stack";
    head.after(stackBox);
  }
  if (stack.parentElement !== stackBox) {
    stackBox.append(stack);
  }

  let guide = pane.querySelector<HTMLElement>(":scope > #mguide");
  if (!guide) {
    guide = document.createElement("div");
    guide.id = "mguide";
    guide.className = "mguide";
    guide.hidden = true;
    guide.setAttribute("aria-hidden", "true");
    guide.append(document.createElement("i"), document.createElement("span"));
    stackBox.after(guide);
  }

  let emptyEl = stack.querySelector<HTMLElement>(":scope > #stack-empty");
  if (!emptyEl) {
    emptyEl = document.createElement("div");
    emptyEl.id = "stack-empty";
    emptyEl.className = "stack-empty";
    emptyEl.hidden = true;
    stack.append(emptyEl);
  }

  const panelByView = new Map<string, HTMLElement>();
  const views: MarginView[] = [];
  for (const panel of panels) {
    const viewId = panel.dataset.viewId;
    if (!viewId) continue;
    decorateBox(panel, life);
    panelByView.set(viewId, panel);
    views.push(viewOfPanel(panel, surfacePanels));
  }
  const available = new Set<string>(panelByView.keys());

  const vault = openVaultRoot();
  const own = vaultLayout(vault);
  // Un avviso può restare a schermo più della barra: con un vault si cerca la
  // sua disposizione di quel momento.
  const store = () => (vault === undefined ? own : vaultLayout(vault));
  const change = (edit: MarginEdit): void => store().change(edit);
  const getLayout = (): MarginLayout => store().layout;

  const currentFileGroup = (): MarginGroup | null => {
    const doc = activeDoc();
    return doc ? marginGroup(doc) : null;
  };

  let openAddMenuFn: (anchor: HTMLElement, keyboard: boolean) => void = () => {};
  const tabsHandle = mountMarginTabs({
    container: mtabs,
    lifetime: life,
    getLayout,
    change,
    getFileGroup: currentFileGroup,
    hasFile: () => activeDoc() !== null,
    newTabId: () => (store().settled ? undefined : `m${Date.now().toString(36)}-${(earlyTabs += 1)}`),
    onOpenAddMenu: (anchor, kb) => openAddMenuFn(anchor, kb),
  });

  const boxesHandle = mountMarginBoxes({
    pane,
    stack,
    stackBox,
    mtabs,
    guide,
    addBtn,
    lifetime: life,
    views,
    titleOf: (viewId) =>
      panelByView.get(viewId)?.querySelector<HTMLElement>(":scope > .panel-title")?.textContent?.trim() ||
      viewId,
    iconOf: (viewId) => panelByView.get(viewId)?.querySelector<HTMLElement>(":scope > .panel-title")?.dataset.icon,
    getLayout,
    change,
    getFileGroup: currentFileGroup,
    hasFile: () => activeDoc() !== null,
    onNewTab: (group) => tabsHandle.startNewTab(group),
    reveal: (viewId) => {
      // Dalla pila e non dai pannelli di questa barra: può essersi rifatta.
      if (openVaultRoot() !== vault) return;
      const panel = [...stack.querySelectorAll<HTMLElement>(":scope > .box")].find((x) => x.dataset.box === viewId);
      if (panel && !panel.hidden) flashBox(panel);
    },
    // Un altro giro può aver misurato chi è a filo a metà di un'entrata.
    onStill: () => measureShown(),
  });
  openAddMenuFn = boxesHandle.openAddMenu;

  let lastTabId: string | null = null;
  let lastTabIdx = -1;
  let lastDoc: string | null = null;
  let shown: readonly (readonly [HTMLElement, BoxHeight])[] = [];
  const measureShown = (): void => {
    for (const [panel, h] of shown) {
      sizeValue(panel, h);
      boxEdges(panel);
    }
  };

  const render = (): void => {
    if (life.closed) return;
    const layout = getLayout();
    const fileGroup = currentFileGroup();
    const tab = currentTab(layout, fileGroup);
    const tabId = tab?.id ?? null;
    const tabIdx = tab ? layout.tabs.findIndex((x) => x.id === tab.id) : -1;
    const switchedTab = tabId !== null && lastTabId !== null && tabId !== lastTabId;
    const slideDir = tabIdx >= lastTabIdx ? 1 : -1;
    lastTabId = tabId;
    lastTabIdx = tabIdx;
    // I riquadri in moto sono di un'altra scheda, o seguono un altro file.
    const doc = activeDoc();
    if (switchedTab || doc !== lastDoc) boxesHandle.settle();
    lastDoc = doc;
    tabsHandle.sync(fileGroup, tab, true);

    const visibleIds = new Set<string>();
    const boxes = tab ? shownBoxes(tab, available) : [];

    // I riquadri si spostano solo se non sono già al loro posto: un
    // `append` di un nodo già nella pila lo stacca e lo rimette, e il
    // riquadro perde il fuoco e lo scorrimento del suo corpo a ogni giro.
    let prev: HTMLElement | null = null;
    const drawn: [HTMLElement, BoxHeight][] = [];
    for (const b of boxes) {
      const panel = panelByView.get(b.view);
      if (!panel) continue;
      visibleIds.add(b.view);
      panel.hidden = false;
      const body = panel.querySelector<HTMLElement>(":scope > .box-b");
      if (body) body.hidden = false;
      setBoxHeight(panel, b.h);
      // In ordine basta che venga dopo il precedente: i pannelli nascosti in
      // mezzo non si vedono e non contano.
      const inPlace =
        panel.parentNode === stack &&
        (prev === null || (prev.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0);
      if (!inPlace) {
        const at = prev;
        keepingScroll(panel, () => {
          if (at) at.after(panel);
          else stack.prepend(panel);
        });
      }
      prev = panel;
      drawn.push([panel, b.h]);
      onShown(panel);
    }
    for (const [id, panel] of panelByView.entries()) {
      if (!visibleIds.has(id)) {
        panel.hidden = true;
      }
    }
    shown = drawn;
    boxesHandle.redrawn(visibleIds);

    if (switchedTab && motionLevel() !== "reduced") {
      animate(stack, {
        from: { x: slideDir * 14, opacity: 0 },
        to: { x: 0, opacity: 1 },
        duration: 180,
        easing: "cubic-bezier(0.22, 1, 0.36, 1)",
        lifetime: life,
      });
    }

    const isEmpty = !tab || boxes.length === 0;
    emptyEl!.hidden = !isEmpty;
    if (isEmpty) {
      emptyEl!.replaceChildren();
      // Un file a fuoco che non ha schede sue non è «nessun file».
      const [title, detail] = tab
        ? [t("margine.schedaVuota"), t("margine.schedaVuota.dettaglio")]
        : activeDoc() !== null
          ? [t("margine.nessunaScheda"), t("margine.nessunaScheda.dettaglio")]
          : [t("margine.nessunFile"), t("margine.nessunFile.dettaglio")];
      const strong = document.createElement("b");
      strong.textContent = title;
      emptyEl!.append(strong, document.createTextNode(detail));
      if (emptyEl!.parentNode !== stack) stack.append(emptyEl!);
    }

    // Le letture dopo tutte le scritture: un layout solo per giro, non uno
    // per riquadro, e chi è a filo si misura senza i riquadri appena nascosti.
    measureShown();
  };

  // Cambio documento a fuoco -> aggiorna le schede del file lasciando fermo il Vault.
  life.add(on("active-doc", () => render()));

  life.add(own.attach(views, render));
  render();

  /// La disposizione in cui il riquadro `view` si vede: quella di adesso se si
  /// vede già; altrimenti la prima scheda del suo gruppo che lo contiene, o la
  /// scheda corrente del gruppo, dove si aggiunge. Una view che segue il
  /// documento sta nel gruppo del file a fuoco. `null` se adesso non si può
  /// vedere: senza un file a fuoco, o con un file di un altro tipo.
  const showing = (from: MarginLayout, view: MarginView, fileGroup: MarginGroup | null): MarginLayout | null => {
    const sees = (layout: MarginLayout): boolean =>
      currentTab(layout, fileGroup)?.boxes.some((b) => b.view === view.id) ?? false;
    if (sees(from)) return from;
    const group = view.kind === "vault" ? "vault" : view.kind === "surface" && view.group ? view.group : fileGroup;
    if (!group) return null;
    const holder =
      from.tabs.find((tab) => tab.group === group && tab.boxes.some((b) => b.view === view.id)) ??
      currentTab({ ...from, side: group === "vault" ? "vault" : "file" }, group);
    if (!holder) return null;
    const next = picked(withBox(from, holder.id, view, "fit"), holder.id);
    return sees(next) ? next : null;
  };

  const open = (viewId: string): boolean => {
    const view = views.find((v) => v.id === viewId);
    const panel = panelByView.get(viewId);
    if (!view || !panel) return false;
    const fileGroup = currentFileGroup();
    if (!showing(getLayout(), view, fileGroup)) return false;
    change((from) => showing(from, view, fileGroup) ?? from);
    if (!panel.hidden) flashBox(panel);
    return true;
  };

  const focus = (): boolean => tabsHandle.focus();

  const teardown = (): void => {
    life.close();
  };

  return { open, focus, teardown };
}
