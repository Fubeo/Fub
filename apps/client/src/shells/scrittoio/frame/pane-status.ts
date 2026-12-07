// La riga di stato del riquadro (T11, `frame.css` 173–199, `sheet.js` 168):
// una sola, sotto la carta dei riquadri, e segue il riquadro a fuoco.
//
//   .cap-l         nav.crumbs (percorso cliccabile), .status-save (salvataggio),
//                  .status-words (parole / somma celle da `selection-sum.ts`)
//   .status-hints  i suggerimenti dei tasti (`hints-row.ts`)
//   .cap-r         voci della superficie, «Si scrive», commutatore modalità,
//                  «Esci dalla concentrazione» (in modo concentrazione)
//
// Sul telefono resta `#status-band` (`status-band.ts`): qui si monta soltanto
// quando `#status-band` non c'è e `#panes` c'è.
import type { SurfaceCellSelectionSource, SurfaceStanding, SurfaceStatus, SurfaceWorkspace } from "../../../editors/core/registry";
import { onLanguage, resolvedLanguage, t } from "../../../i18n/strings";
import { keepFocusOnPress } from "../../../kit/keep-focus";
import { animate, DURATION, prepareExit } from "../../../moto";
import { registerPaneStatusFooter } from "../../../panels/document-head";
import { graphPaneOf, onGraphPaneChange } from "../../../panels/graph-pane";
import { paneOf, selectedMode } from "../../../state/document-controller";
import { documentSessions } from "../../../state/document-session";
import { activeDoc, activeTab, layout } from "../../../state/layout";
import { graphModeSummary, modeIcon, openModeMenu, type ModeSummary } from "../../../state/mode-menu";
import type { SaveState } from "../../../state/saving";
import { emit, on, state } from "../../../state/store";
import { allCommands } from "../../../ui/commands";
import { iconEl } from "../../../ui/icons";
import type { Lifetime } from "../../../ui/lifetime";
import { closeContextMenu, showContextMenu } from "../../../ui/menu";
import { setTooltip } from "../../../ui/tooltip";
import { toggleSaveStatePopover } from "../sheets/save-state";
import { byId, follow } from "./dom";
import { mountHintsRow } from "./hints-row";
import { BandSum, summarizeSelection } from "./selection-sum";
import { drawWorkspaceButton, workspaceMenuItems } from "./workspace-button";

const BEAT_SCALE = 0.8;
const SVG_NS = "http://www.w3.org/2000/svg";

/// Crea l'icona del salvataggio (`.save-mark` con la spunta SVG del prototipo).
function createSaveMark(): HTMLElement {
  const mark = document.createElement("i");
  mark.className = "save-mark";
  mark.setAttribute("aria-hidden", "true");
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 12 12");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", "M2.5 6.5l2.5 2.5 4.5-5.5");
  svg.append(path);
  mark.append(svg);
  return mark;
}

/// Disegna il bottone della modalità in `.cap-r`.
function drawModeButton(button: HTMLElement, active: ModeSummary | null): void {
  if (!active) {
    button.hidden = true;
    if (button.firstChild) button.replaceChildren();
    delete button.dataset.icon;
    button.setAttribute("aria-label", t("document.toolbar.modes"));
    return;
  }
  const figure = active.icon;
  if (button.dataset.icon !== figure || !button.querySelector(":scope > .status-mode-name")) {
    const glyph = iconEl(figure);
    const name = document.createElement("span");
    name.className = "status-mode-name";
    const arrow = document.createElement("span");
    arrow.className = "status-mode-arrow";
    arrow.setAttribute("aria-hidden", "true");
    const chevron = iconEl("chevron-up");
    if (chevron) arrow.append(chevron);
    button.replaceChildren(...(glyph ? [glyph] : []), name, arrow);
    button.dataset.icon = figure;
  }
  const label = active.label;
  const name = button.querySelector<HTMLElement>(":scope > .status-mode-name")!;
  if (name.textContent !== label) name.textContent = label;
  button.setAttribute("aria-label", t("document.toolbar.mode_current", { mode: label }));
  button.hidden = false;
}

/// Mappa lo stato di salvataggio della sessione sullo stato visivo del prototipo.
function saveVisual(stateKind: SaveState): {
  readonly attr: "done" | "saving" | "fail";
  readonly key: "finestra.status.saved" | "finestra.status.saving" | "finestra.status.failed";
} {
  if (stateKind === "fallito" || stateKind === "conflitto") return { attr: "fail", key: "finestra.status.failed" };
  if (stateKind === "non_salvato" || stateKind === "in_corso") return { attr: "saving", key: "finestra.status.saving" };
  return { attr: "done", key: "finestra.status.saved" };
}

function docLeafName(doc: string): string {
  const leaf = doc.split("/").pop() ?? doc;
  return leaf.endsWith(".md") ? leaf.slice(0, -3) : leaf;
}

/// Monta `footer.pane-status` sotto `#panes` sul computer. Sul telefono
/// (`#status-band` presente) non fa nulla e restituisce `null`.
export function mountPaneStatus(lifetime: Lifetime): HTMLElement | null {
  if (byId("status-band")) return null;
  const panes = byId("panes");
  if (!panes) return null;

  const footer = document.createElement("footer");
  footer.className = "pane-status";
  footer.dataset.paneStatusRow = "";
  footer.dataset.fit = "row";
  footer.setAttribute("aria-label", t("finestra.status.label"));

  // ── .cap-l: percorso, salvataggio, parole / somma selezione ──
  const capL = document.createElement("span");
  capL.className = "cap-l";

  const crumbs = document.createElement("nav");
  crumbs.className = "crumbs";
  crumbs.setAttribute("aria-label", t("finestra.status.crumbs"));

  const saveBtn = document.createElement("button");
  saveBtn.type = "button";
  saveBtn.className = "status-item status-item--button status-save";
  saveBtn.dataset.state = "done";
  const saveLabel = document.createElement("span");
  saveLabel.textContent = t("finestra.status.saved");
  saveBtn.append(createSaveMark(), saveLabel);
  saveBtn.hidden = true;
  setTooltip(saveBtn, t("finestra.status.save_tip"));
  keepFocusOnPress(saveBtn, { lifetime });
  lifetime.listen(saveBtn, "click", () => {
    if (!toggleSaveStatePopover(saveBtn)) {
      void allCommands().find((entry) => entry.id === "shell.doc.save")?.run?.();
    }
  });

  const words = document.createElement("span");
  words.id = "views-status";
  words.className = "status-words";
  words.hidden = true;
  if (byId("views-left")) {
    void import("../../../ui/views").then((m) => m.adoptViewsStatusHost(words));
  }

  const sum = new BandSum(lifetime);
  capL.append(crumbs, saveBtn, words, sum.element, sum.voice);

  // ── .cap-r: voci superficie, «Si scrive», modalità, «Esci dalla concentrazione» ──
  const capR = document.createElement("span");
  capR.className = "cap-r";

  const standing = document.createElement("button");
  standing.type = "button";
  standing.className = "status-item status-item--button status-standing";
  standing.dataset.surfaceItem = "standing";
  standing.setAttribute("aria-haspopup", "dialog");
  standing.setAttribute("aria-expanded", "false");
  standing.setAttribute("aria-label", t("document.standing.name"));
  standing.hidden = true;
  const standingMark = document.createElement("span");
  standingMark.className = "status-standing-mark";
  standingMark.setAttribute("aria-hidden", "true");
  const standingWord = document.createElement("span");
  standingWord.className = "status-standing-text";
  standing.append(standingMark, standingWord);
  lifetime.listen(standing, "click", () => emit("standing-open", standing));

  const workspaceBtn = document.createElement("button");
  workspaceBtn.id = "status-workspace";
  workspaceBtn.type = "button";
  workspaceBtn.className = "status-item status-item--button status-workspace";
  workspaceBtn.setAttribute("aria-haspopup", "menu");
  workspaceBtn.setAttribute("aria-expanded", "false");
  workspaceBtn.hidden = true;

  const mode = document.createElement("button");
  mode.type = "button";
  mode.className = "status-item status-item--button status-mode";
  mode.setAttribute("aria-haspopup", "menu");
  mode.setAttribute("aria-expanded", "false");
  mode.setAttribute("aria-label", t("document.toolbar.modes"));
  mode.hidden = true;

  const focusExit = document.createElement("button");
  focusExit.type = "button";
  focusExit.className = "status-item status-item--button status-focus-exit";
  focusExit.textContent = t("finestra.status.focus_exit");
  focusExit.hidden = true;
  lifetime.listen(focusExit, "click", () => {
    void allCommands().find((entry) => entry.id === "shell.focus.toggle")?.run?.();
  });

  capR.append(standing, workspaceBtn, mode, focusExit);
  footer.append(capL, capR);

  // La riga dei suggerimenti al centro, fra `.cap-l` e `.cap-r`.
  mountHintsRow(lifetime, footer, capR);

  const ensureMounted = (): void => {
    if (!lifetime.closed && panes.isConnected && footer.parentElement !== panes) {
      panes.append(footer);
    }
  };
  ensureMounted();
  registerPaneStatusFooter(footer);
  lifetime.add(() => {
    registerPaneStatusFooter(null);
    footer.remove();
  });

  // ── Percorso (nav.crumbs) ──
  let drawnPath: string | null = null;
  const drawCrumbs = (): void => {
    const doc = state.vaultRoot ? activeDoc(layout.focus) : null;
    if (!doc) {
      if (drawnPath !== "") {
        crumbs.replaceChildren();
        drawnPath = "";
      }
      return;
    }
    if (drawnPath === doc) return;
    drawnPath = doc;
    const parts = doc.split("/").filter(Boolean);
    const dirs = parts.slice(0, -1);
    const nodes: Node[] = [];
    dirs.forEach((dir, index) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.dataset.crumbDir = dirs.slice(0, index + 1).join("/");
      setTooltip(btn, t("finestra.status.reveal_folder", { name: dir }));
      if (index === 0) {
        const ico = iconEl("folder");
        if (ico) btn.append(ico);
      }
      const label = document.createElement("span");
      label.textContent = dir;
      btn.append(label);
      nodes.push(btn);
      const sep = document.createElement("i");
      sep.setAttribute("aria-hidden", "true");
      sep.textContent = "/";
      nodes.push(sep);
    });
    const cur = document.createElement("button");
    cur.type = "button";
    cur.className = "cur";
    cur.dataset.crumbNote = doc;
    setTooltip(cur, t("finestra.status.reveal_note"));
    const curSpan = document.createElement("span");
    curSpan.textContent = docLeafName(doc);
    cur.append(curSpan);
    nodes.push(cur);
    crumbs.replaceChildren(...nodes);
  };
  lifetime.listen(crumbs, "click", (event) => {
    const target = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("button") : null;
    if (!target) return;
    if (target.dataset.crumbNote || target.dataset.crumbDir) {
      void allCommands().find((entry) => entry.id === "shell.explorer.reveal")?.run?.();
    }
  });

  // ── Salvataggio (.status-save) ──
  const drawSave = (): void => {
    const doc = state.vaultRoot ? activeDoc(layout.focus) : null;
    if (!doc) {
      saveBtn.hidden = true;
      return;
    }
    const session = documentSessions.get(doc);
    const saveState: SaveState = session?.saveState() ?? documentSessions.saveSummary().state;
    const vis = saveVisual(saveState);
    saveBtn.hidden = false;
    if (saveBtn.dataset.state !== vis.attr) saveBtn.dataset.state = vis.attr;
    if (vis.attr === "saving") saveBtn.setAttribute("aria-busy", "true");
    else saveBtn.removeAttribute("aria-busy");
    const word = t(vis.key);
    if (saveLabel.textContent !== word) saveLabel.textContent = word;
  };

  // ── Modalità (.status-mode) ──
  let menuFor: string | null = null;
  const drawModeItem = (): void => {
    const tab = state.vaultRoot ? activeTab() : null;
    const pane = tab?.k === "doc" ? paneOf(layout.focus) : undefined;
    const several = (pane?.surface?.modes.length ?? 0) > 1;
    const docMode = several ? selectedMode(pane) : undefined;
    if (docMode) {
      drawModeButton(mode, { icon: modeIcon(docMode), label: docMode.label() });
      return;
    }
    const graphSummary = state.vaultRoot && tab?.k !== "doc" ? graphModeSummary(layout.focus) : null;
    drawModeButton(mode, graphSummary);
  };
  const openMenu = (): void => {
    if (mode.hidden) return;
    const paneId = layout.focus;
    menuFor = paneId;
    openModeMenu(mode, paneId, {
      onClose: () => {
        menuFor = null;
        if (!lifetime.closed && mode.isConnected && !mode.hidden) mode.focus({ preventScroll: true });
      },
    });
  };
  lifetime.listen(mode, "click", openMenu);
  lifetime.listen(mode, "keydown", (event) => {
    if (event.key !== "ArrowUp" || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    openMenu();
  });
  lifetime.add(() => {
    if (menuFor !== null) closeContextMenu();
  });

  // ── Spazio di lavoro del disegno (#status-workspace) ──
  let workspaceMenuFor: string | null = null;
  let heardWorkspace: SurfaceWorkspace | null = null;
  let stopHearingWorkspace: (() => void) | null = null;
  lifetime.add(() => stopHearingWorkspace?.());
  const focusedWorkspace = (): SurfaceWorkspace | null => {
    const tab = state.vaultRoot ? activeTab() : null;
    return tab?.k === "doc" ? paneOf(layout.focus)?.surface?.workspace ?? null : null;
  };
  const drawWorkspaceItem = (): void => {
    const source = focusedWorkspace();
    if (source !== heardWorkspace) {
      stopHearingWorkspace?.();
      heardWorkspace = source;
      stopHearingWorkspace = source?.subscribe(drawWorkspaceItem) ?? null;
    }
    drawWorkspaceButton(workspaceBtn, source);
    if (workspaceMenuFor !== null && !paneOf(workspaceMenuFor)) closeContextMenu();
  };
  const openWorkspaceMenu = (): void => {
    const source = focusedWorkspace();
    if (!source || workspaceBtn.hidden) return;
    workspaceMenuFor = layout.focus;
    workspaceBtn.setAttribute("aria-expanded", "true");
    showContextMenu(workspaceBtn, workspaceMenuItems(source), {
      label: t("frame.workspace.open"),
      onClose: () => {
        workspaceMenuFor = null;
        workspaceBtn.setAttribute("aria-expanded", "false");
        if (!lifetime.closed && workspaceBtn.isConnected && !workspaceBtn.hidden) workspaceBtn.focus({ preventScroll: true });
      },
    });
  };
  lifetime.listen(workspaceBtn, "click", openWorkspaceMenu);
  lifetime.listen(workspaceBtn, "keydown", (event) => {
    if (event.key !== "ArrowUp" || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    openWorkspaceMenu();
  });
  lifetime.add(() => {
    if (workspaceMenuFor !== null) closeContextMenu();
  });

  // ── «Si scrive» (.status-standing) ──
  let heard: SurfaceStanding | null = null;
  let stopHearing: (() => void) | null = null;
  lifetime.add(() => stopHearing?.());
  const drawStanding = (): void => {
    const tab = state.vaultRoot ? activeTab() : null;
    const source = tab?.k === "doc" ? paneOf(layout.focus)?.surface?.standing ?? null : null;
    if (source !== heard) {
      stopHearing?.();
      heard = source;
      stopHearing = source?.subscribe(drawStanding) ?? null;
    }
    const now = source?.current() ?? null;
    standing.hidden = now?.kind !== "writes";
    if (!now || standing.hidden) return;
    if (standingWord.textContent !== now.text) standingWord.textContent = now.text;
    standing.setAttribute("aria-label", t("document.standing.label", { state: now.text }));
    setTooltip(standing, now.title);
  };

  // ── Voci della superficie (`.status-words` + `.cap-r`) ──
  const items = new Map<string, HTMLElement>();
  let told: SurfaceStatus | null = null;
  let stopTelling: (() => void) | null = null;
  lifetime.add(() => {
    stopTelling?.();
    for (const el of items.values()) el.remove();
    items.clear();
  });
  const statusOf = (): SurfaceStatus | null => {
    const tab = state.vaultRoot ? activeTab() : null;
    return tab?.k === "doc" ? paneOf(layout.focus)?.surface?.status ?? null : null;
  };
  const graphCountText = (): string => {
    if (!state.vaultRoot) return "";
    const tab = activeTab();
    if (tab?.k === "doc") return "";
    const count = graphPaneOf(layout.focus)?.state().count ?? null;
    if (!count) return "";
    const fmt = new Intl.NumberFormat(resolvedLanguage());
    return t("grafo.count.summary", {
      notes: fmt.format(count.notes),
      links: fmt.format(count.links),
    });
  };
  const onStatus = (): void => {
    drawModeItem();
    drawSurface();
  };
  const drawSurface = (): void => {
    const status = statusOf();
    const same = status !== null && status === told;
    if (status !== told) {
      stopTelling?.();
      told = status;
      stopTelling = status?.subscribe(onStatus) ?? null;
    }
    const list = status?.items() ?? [];
    const wordItem = list.find((item) => item.id === "words" || item.id === "count");
    if (wordItem && !wordItem.open) {
      words.hidden = false;
      if (words.textContent !== wordItem.text) words.textContent = wordItem.text;
    } else {
      const graphText = graphCountText();
      if (graphText) {
        words.hidden = false;
        if (words.textContent !== graphText) words.textContent = graphText;
      } else {
        words.hidden = true;
        words.textContent = "";
      }
    }
    const rest = wordItem && !wordItem.open ? list.filter((item) => item !== wordItem) : list;
    const beats: HTMLElement[] = [];
    const ids = new Set(rest.map((item) => item.id));
    for (const [id, el] of items) {
      if (ids.has(id)) continue;
      const ghost = same && el.dataset.beat !== undefined ? prepareExit(el) : null;
      el.remove();
      items.delete(id);
      ghost?.play({ duration: DURATION.state });
    }
    for (const item of rest) {
      let el = items.get(item.id);
      const button = item.open !== undefined;
      if (!el || (el instanceof HTMLButtonElement) !== button) {
        el?.remove();
        el = document.createElement(button ? "button" : "span");
        el.className = button ? "status-item status-item--button" : "status-item";
        el.dataset.surfaceItem = item.id;
        if (el instanceof HTMLButtonElement) {
          el.type = "button";
          const id = item.id;
          el.addEventListener("click", () => statusOf()?.items().find((each) => each.id === id)?.open?.());
          keepFocusOnPress(el, { when: () => statusOf()?.items().find((each) => each.id === id)?.inPlace === true });
        }
        items.set(item.id, el);
        if (item.beat && same) beats.push(el);
      }
      if (item.beat) el.dataset.beat = "";
      else delete el.dataset.beat;
      if (el.textContent !== item.text) el.textContent = item.text;
      if (item.hint) setTooltip(el, item.hint);
    }
    let next: Element | null = standing;
    for (const item of [...rest].reverse()) {
      const el = items.get(item.id)!;
      if (el.nextElementSibling !== next) capR.insertBefore(el, next);
      next = el;
    }
    for (const el of beats) animate(el, { from: { scale: BEAT_SCALE }, spring: "elastic", whenReduced: "none", lifetime });
  };

  // ── Somma della selezione di celle (`selection-sum.ts`) ──
  let counted: SurfaceCellSelectionSource | null = null;
  let stopCounting: (() => void) | null = null;
  lifetime.add(() => stopCounting?.());
  const drawSum = (): void => {
    const tab = state.vaultRoot ? activeTab() : null;
    const source = tab?.k === "doc" ? paneOf(layout.focus)?.surface?.cellSelection ?? null : null;
    if (source !== counted) {
      stopCounting?.();
      counted = source;
      stopCounting = source?.subscribe(drawSum) ?? null;
    }
    const selection = source?.read() ?? null;
    const summary = selection ? summarizeSelection(selection) : null;
    sum.show(summary);
    if (summary) footer.dataset.selectionSum = "";
    else delete footer.dataset.selectionSum;
  };

  // ── Modo concentrazione e stato spento (`statusFit`) ──
  const app = byId("app");
  const drawFrameState = (): void => {
    const focusMode = app?.hasAttribute("data-focus-mode") === true;
    const statusOff = app?.hasAttribute("data-status-off") === true;
    const welcome = app?.hasAttribute("data-welcome") === true;
    focusExit.hidden = !focusMode;
    footer.dataset.fit = statusOff || welcome ? "none" : "row";
  };

  const drawAll = (): void => {
    ensureMounted();
    drawCrumbs();
    drawSave();
    drawWorkspaceItem();
    drawModeItem();
    drawStanding();
    if (menuFor !== null && !paneOf(menuFor) && !graphPaneOf(menuFor)) closeContextMenu();
    drawSurface();
    drawSum();
    drawFrameState();
  };

  drawAll();
  lifetime.add(on("active-doc", drawAll));
  lifetime.add(on("layout", drawAll));
  lifetime.add(on("vault", drawAll));
  lifetime.add(documentSessions.subscribe(drawSave));
  lifetime.add(
    onGraphPaneChange(() => {
      drawModeItem();
      drawSurface();
      if (menuFor !== null && !paneOf(menuFor) && !graphPaneOf(menuFor)) closeContextMenu();
    }),
  );
  follow(lifetime, panes, drawAll, { attributes: ["data-mode"], subtree: true });
  if (app) {
    follow(lifetime, app, drawFrameState, { attributes: ["data-focus-mode", "data-status-off", "data-welcome", "data-export"] });
  }
  lifetime.add(
    onLanguage(() => {
      drawnPath = null;
      footer.setAttribute("aria-label", t("finestra.status.label"));
      crumbs.setAttribute("aria-label", t("finestra.status.crumbs"));
      setTooltip(saveBtn, t("finestra.status.save_tip"));
      focusExit.textContent = t("finestra.status.focus_exit");
      drawAll();
    }),
  );

  return footer;
}
