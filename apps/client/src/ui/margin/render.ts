// Il margine a riquadri sul computer (`piano/cornice-margine`, T7).
// Costruisce la pila di riquadri (`.box`) divisi in schede del file (a
// sinistra) e schede del Vault (a destra), leggendo e salvando `margin.layout`.
import { api } from "../../host/ipc";
import { t, type Key } from "../../i18n/strings";
import { activeDoc } from "../../state/layout";
import { on } from "../../state/store";
import { iconEl, registerIcon } from "../icons";
import { inspectorGroup } from "../inspector-tabs";
import { openLifetime, type Lifetime } from "../lifetime";
import { gripEyes } from "../lift";
import { setTooltip } from "../tooltip";
import {
  BOX_MIN,
  currentTab,
  defaultLayout,
  fromInspectorTab,
  MARGIN_KEY,
  marginGroup,
  parseLayout,
  picked,
  shownBoxes,
  withBox,
  withHeight,
  withoutBox,
  movedBox,
  type BoxHeight,
  type MarginGroup,
  type MarginLayout,
  type MarginTab,
  type MarginView,
} from "./model";

let boxAddRegistered = false;
function ensureMarginIcons(): void {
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
  readonly round: number;
  readonly isCurrentRound: () => boolean;
  readonly onShown: (panel: HTMLElement) => void;
}

export interface MarginHandle {
  open(viewId: string): boolean;
  focus(): boolean;
  teardown(): void;
}

function tabLabel(tab: MarginTab): string {
  if (tab.name !== null) return tab.name;
  const key = `margine.tab.${tab.id}` as Key;
  const translated = t(key);
  return translated === key ? tab.id : translated;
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

function setBoxHeight(box: HTMLElement, h: BoxHeight): void {
  box.dataset.h = typeof h === "number" ? "px" : h;
  if (typeof h === "number") {
    box.style.setProperty("--h", `${Math.max(BOX_MIN, Math.round(h))}px`);
  } else {
    box.style.removeProperty("--h");
  }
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
    size.tabIndex = 0;
    size.setAttribute("aria-label", t("margine.altezzaLabel", { name: titleText }));
    setTooltip(size, t("margine.altezzaTip"));
    panel.append(size);
  }

  if (body) {
    life.listen(body, "scroll", () => boxEdges(panel), { passive: true });
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(() => boxEdges(panel));
      ro.observe(body);
      life.add(() => ro.disconnect());
    }
    boxEdges(panel);
  }
}

export function buildMargin(ctx: MarginContext): MarginHandle {
  ensureMarginIcons();
  const life = openLifetime();
  const { pane, stack, panels, surfacePanels, isCurrentRound, onShown } = ctx;

  pane.dataset.margin = "pila";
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
  addBtn.setAttribute("aria-label", t("margine.aggiungiRiquadro"));
  setTooltip(addBtn, t("margine.aggiungiRiquadro"));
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

  let layout: MarginLayout = defaultLayout();
  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  life.add(() => {
    if (saveTimer !== null) clearTimeout(saveTimer);
    saveTimer = null;
  });

  const persist = (): void => {
    if (saveTimer !== null) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      void api.setViewState(MARGIN_KEY, layout).catch(() => {});
    }, 250);
  };

  const currentFileGroup = (): MarginGroup | null => {
    const doc = activeDoc();
    return doc ? marginGroup(doc) : null;
  };

  const drawTabs = (fileGroup: MarginGroup | null, activeTab: MarginTab | null): void => {
    mtabs.replaceChildren();

    const ctxGroup = document.createElement("div");
    ctxGroup.className = "mgroup";
    ctxGroup.dataset.g = "ctx";
    ctxGroup.setAttribute("role", "presentation");

    const ctxTabs = fileGroup ? layout.tabs.filter((tab) => tab.group === fileGroup) : [];
    if (!fileGroup || ctxTabs.length === 0) {
      const none = document.createElement("span");
      none.className = "mnone";
      none.textContent = t("margine.nessunFile");
      ctxGroup.append(none);
    } else {
      for (const tab of ctxTabs) {
        ctxGroup.append(makeTabButton(tab, activeTab?.id === tab.id));
      }
    }
    mtabs.append(ctxGroup);

    const spacer = document.createElement("span");
    spacer.className = "grow";
    spacer.setAttribute("role", "presentation");
    mtabs.append(spacer);

    const vaultGroup = document.createElement("div");
    vaultGroup.className = "mgroup";
    vaultGroup.dataset.g = "vault";
    vaultGroup.setAttribute("role", "presentation");
    for (const tab of layout.tabs.filter((tab) => tab.group === "vault")) {
      vaultGroup.append(makeTabButton(tab, activeTab?.id === tab.id));
    }
    mtabs.append(vaultGroup);
  };

  const makeTabButton = (tab: MarginTab, selected: boolean): HTMLButtonElement => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "mtab";
    btn.setAttribute("role", "tab");
    btn.dataset.mtab = tab.id;
    btn.setAttribute("aria-selected", String(selected));
    btn.tabIndex = selected ? 0 : -1;
    const label = tabLabel(tab);
    btn.setAttribute("aria-label", label);
    setTooltip(btn, label);
    const svg = iconEl(tab.icon) ?? iconEl("outline");
    if (svg) btn.append(svg);
    const span = document.createElement("span");
    span.textContent = label;
    btn.append(span);

    life.listen(btn, "click", () => {
      layout = picked(layout, tab.id);
      persist();
      render();
    });
    return btn;
  };

  const render = (): void => {
    if (life.closed) return;
    const fileGroup = currentFileGroup();
    const tab = currentTab(layout, fileGroup);
    drawTabs(fileGroup, tab);
    addBtn.disabled = !tab;

    const visibleIds = new Set<string>();
    const boxes = tab ? shownBoxes(tab, available) : [];

    for (const b of boxes) {
      const panel = panelByView.get(b.view);
      if (!panel) continue;
      visibleIds.add(b.view);
      panel.hidden = false;
      setBoxHeight(panel, b.h);
      stack.append(panel);
      boxEdges(panel);
      onShown(panel);
    }

    for (const [id, panel] of panelByView.entries()) {
      if (!visibleIds.has(id)) {
        panel.hidden = true;
      }
    }

    const isEmpty = !tab || boxes.length === 0;
    emptyEl!.hidden = !isEmpty;
    if (isEmpty) {
      emptyEl!.replaceChildren();
      const strong = document.createElement("b");
      strong.textContent = tab ? t("margine.schedaVuota") : t("margine.nessunFile");
      emptyEl!.append(
        strong,
        document.createTextNode(
          tab ? t("margine.schedaVuota.dettaglio") : t("margine.nessunFile.dettaglio"),
        ),
      );
      stack.append(emptyEl!);
    }
  };

  // Azioni tastiera sulle maniglie dei riquadri (Ctrl+Shift+Up/Down)
  life.listen(stack, "keydown", (e) => {
    if (!e.ctrlKey || !e.shiftKey) return;
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    const box = e.target instanceof Element ? e.target.closest<HTMLElement>(".box[data-box]") : null;
    if (!box) return;
    const viewId = box.dataset.box;
    const tab = currentTab(layout, currentFileGroup());
    if (!viewId || !tab) return;
    const idx = tab.boxes.findIndex((b) => b.view === viewId);
    if (idx < 0) return;
    const nextIdx = e.key === "ArrowUp" ? idx - 1 : idx + 1;
    if (nextIdx < 0 || nextIdx >= tab.boxes.length) return;
    e.preventDefault();
    layout = movedBox(layout, tab.id, viewId, nextIdx);
    persist();
    render();
  });

  // Cambio documento a fuoco -> aggiorna le schede del file lasciando fermo il Vault.
  life.add(on("active-doc", () => render()));

  // Caricamento asincrono dello stato salvato (`margin.layout` o migrazione da `inspector.tab`).
  void Promise.all([
    api.viewState(MARGIN_KEY).catch(() => null),
    api.viewState("inspector.tab").catch(() => null),
  ]).then(([saved, legacy]) => {
    if (life.closed || !isCurrentRound()) return;
    if (saved !== null && saved !== undefined) {
      layout = parseLayout(saved);
    } else if (typeof legacy === "string" && legacy.length > 0) {
      layout = fromInspectorTab(defaultLayout(), legacy, views);
    }
    render();
  });

  render();

  const open = (viewId: string): boolean => {
    if (!panelByView.has(viewId)) return false;
    const tab = layout.tabs.find((candidate) => candidate.boxes.some((b) => b.view === viewId));
    if (tab) {
      layout = picked(layout, tab.id);
      persist();
      render();
      return true;
    }
    // Se la view non è in nessuna scheda, la aggiunge alla scheda corrente del suo gruppo.
    const view = views.find((v) => v.id === viewId);
    if (!view) return false;
    const targetGroup: MarginGroup =
      view.kind === "vault" ? "vault" : view.kind === "surface" && view.group ? view.group : (currentFileGroup() ?? "nota");
    const targetTab = layout.tabs.find((candidate) => candidate.group === targetGroup);
    if (!targetTab) return false;
    layout = picked(withBox(layout, targetTab.id, view, "fit"), targetTab.id);
    persist();
    render();
    return true;
  };

  const focus = (): boolean => {
    const activeBtn =
      mtabs.querySelector<HTMLButtonElement>('.mtab[aria-selected="true"]') ??
      mtabs.querySelector<HTMLButtonElement>(".mtab");
    if (!activeBtn) return false;
    activeBtn.focus();
    return true;
  };

  // Helper esportati per i test / T11 (altezza, rimozione).
  void withHeight;
  void withoutBox;

  const teardown = (): void => {
    life.close();
  };

  return { open, focus, teardown };
}
