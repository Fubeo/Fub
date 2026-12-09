// La riga di stato del riquadro (T11, `frame.css` 173–199, `sheet.js` 168):
// una sola, sotto la carta dei riquadri, e segue il riquadro a fuoco. Come
// nel simulatore di solito non si vede: c'è solo con i suggerimenti dei tasti
// accesi, in concentrazione o, in più del simulatore, mentre si sceglie un
// gruppo di celle (`statusFit`, `sheet.js` 172).
//
//   .cap-l         nav.crumbs, .status-save, .status-words: il markup del
//                  simulatore, spento dal CSS come lì (`frame.css` 178). Nome,
//                  cartella e salvataggio stanno nella testata; parole e voci
//                  della superficie nella riga di nota del menu ⋯
//                  (`panels/pane-stats.ts`).
//   .status-hints  i suggerimenti dei tasti (`hints-row.ts`)
//   .cap-r         la somma delle celle scelte (`selection-sum.ts`) e «Esci
//                  dalla concentrazione» (in modo concentrazione)
//
// La modalità non sta qui: come nel prototipo (`sheet.js` 190–219) si sceglie
// dalla figura nella testata del foglio (`panels/document-head.ts`).
//
// Sul telefono resta `#status-band` (`status-band.ts`): qui si monta soltanto
// quando `#status-band` non c'è e `#panes` c'è.
import type { SurfaceCellSelectionSource, SurfaceWorkspace } from "../../../editors/core/registry";
import { onLanguage, t } from "../../../i18n/strings";
import { keepFocusOnPress } from "../../../kit/keep-focus";
import { registerPaneStatusFooter } from "../../../panels/document-head";
import { paneOf } from "../../../state/document-controller";
import { documentSessions } from "../../../state/document-session";
import { activeDoc, activeTab, layout } from "../../../state/layout";
import type { SaveState } from "../../../state/saving";
import { on, state } from "../../../state/store";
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

const SVG_NS = "http://www.w3.org/2000/svg";
/// Sotto questa larghezza i suggerimenti si spengono
/// (`@container stato (max-width: 620px)` in `structure/sheets.css`).
const HINTS_MIN_WIDTH = 620;

/** La larghezza utile di `#panes`, senza i margini interni ai lati. */
function innerWidth(panes: HTMLElement | null): number {
  if (!panes) return 0;
  const style = getComputedStyle(panes);
  return panes.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0);
}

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

  capL.append(crumbs, saveBtn, words);

  // ── .cap-r: somma delle celle, «Esci dalla concentrazione» ──
  // La somma sta qui e non in `.cap-l`, che il CSS spegne: il simulatore la
  // mostra solo nel piede del foglio di calcolo, ma nelle tabelle delle note e
  // nelle Base è un gesto che c'era e che resta.
  const capR = document.createElement("span");
  capR.className = "cap-r";
  const sum = new BandSum(lifetime);

  const workspaceBtn = document.createElement("button");
  workspaceBtn.id = "status-workspace";
  workspaceBtn.type = "button";
  workspaceBtn.className = "status-item status-item--button status-workspace";
  workspaceBtn.setAttribute("aria-haspopup", "menu");
  workspaceBtn.setAttribute("aria-expanded", "false");
  workspaceBtn.hidden = true;

  const focusExit = document.createElement("button");
  focusExit.type = "button";
  focusExit.className = "status-item status-item--button status-focus-exit";
  focusExit.textContent = t("finestra.status.focus_exit");
  focusExit.hidden = true;
  lifetime.listen(focusExit, "click", () => {
    void allCommands().find((entry) => entry.id === "shell.focus.toggle")?.run?.();
  });

  capR.append(sum.element, sum.voice, workspaceBtn, focusExit);
  footer.append(capL, capR);

  // La riga dei suggerimenti al centro, fra `.cap-l` e `.cap-r`.
  const hints = mountHintsRow(lifetime, footer, capR);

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
      markSaveAlert(false);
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
    markSaveAlert(vis.attr === "fail");
  };
  // Un salvataggio fallito resta in vista sotto il foglio (il resto di
  // `.cap-l` no, `centres.css`): la riga si accende finché non si risolve.
  function markSaveAlert(alert: boolean): void {
    if (alert === footer.hasAttribute("data-save-alert")) return;
    if (alert) footer.dataset.saveAlert = "";
    else delete footer.dataset.saveAlert;
    drawFrameState();
  }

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
    drawFrameState();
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
    const wasHidden = footer.dataset.fit === "none";
    if (summary) footer.dataset.selectionSum = "";
    else delete footer.dataset.selectionSum;
    drawFrameState();
    // La regione viva della somma sta nella riga: se la riga si è appena
    // accesa, la frase si riscrive al fotogramma dopo, quando il lettore di
    // schermo la vede già, o il primo annuncio si perde.
    sum.show(summary);
    if (summary && wasHidden && footer.dataset.fit === "row") {
      const said = sum.voice.textContent;
      sum.voice.textContent = "";
      requestAnimationFrame(() => {
        if (sum.voice.textContent === "") sum.voice.textContent = said;
      });
    }
  };

  // ── Modo concentrazione e stato spento (`statusFit`) ──
  const app = byId("app");
  const drawFrameState = (): void => {
    const focusMode = app?.hasAttribute("data-focus-mode") === true;
    const statusOff = app?.hasAttribute("data-status-off") === true;
    const welcome = app?.hasAttribute("data-welcome") === true;
    focusExit.hidden = !focusMode;
    // Sotto `HINTS_MIN_WIDTH` il CSS (`@container stato`) spegne i
    // suggerimenti: da soli allora non accendono la riga, che resterebbe una
    // striscia vuota. La larghezza è quella di `#panes` senza i suoi margini
    // interni, cioè quella che la riga avrebbe: spenta non ne ha una sua.
    const hintsFit = !hints.hidden && innerWidth(panes) > HINTS_MIN_WIDTH;
    const shown =
      focusMode || hintsFit || footer.dataset.selectionSum !== undefined || footer.dataset.saveAlert !== undefined ||
      footer.dataset.views !== undefined;
    const fit = statusOff || welcome || !shown ? "none" : "row";
    if (footer.dataset.fit !== fit) footer.dataset.fit = fit;
  };

  const drawAll = (): void => {
    ensureMounted();
    drawCrumbs();
    drawSave();
    drawWorkspaceItem();
    drawSum();
    drawFrameState();
  };

  drawAll();
  lifetime.add(on("active-doc", drawAll));
  lifetime.add(on("layout", drawAll));
  lifetime.add(on("vault", drawAll));
  lifetime.add(documentSessions.subscribe(drawSave));
  follow(lifetime, panes, drawAll, { attributes: ["data-mode"], subtree: true });
  follow(lifetime, hints, drawFrameState, { attributes: ["hidden"] });
  // Le viste `status_bar` dei plugin (`ui/views.ts`) si montano in
  // `.status-words`: sono l'unica cosa che vi resta, ora che parole e
  // salvataggio stanno nella nota del menu ⋯. Se un plugin ne ha, la riga si
  // accende per mostrarle; senza plugin resta spenta come nel simulatore.
  const drawViews = (): void => {
    const any = words.childElementCount > 0;
    words.hidden = !any;
    if (any !== (footer.dataset.views !== undefined)) {
      if (any) footer.dataset.views = "";
      else delete footer.dataset.views;
    }
    drawFrameState();
  };
  drawViews();
  follow(lifetime, words, drawViews);
  if (panes && typeof ResizeObserver === "function") {
    const watchWidth = new ResizeObserver(drawFrameState);
    watchWidth.observe(panes);
    lifetime.add(() => watchWidth.disconnect());
  }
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
