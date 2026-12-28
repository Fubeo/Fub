// La vista dei riquadri della shell di oggi: la loro cornice.
//
// Il controller (`state/document-controller.ts`) possiede i riquadri — quale
// documento mostrano, la superficie montata, il collegamento con la sessione,
// i comandi — e non disegna. Qui sta ciò che disegna: la barra di
// formattazione, il banner del conflitto, gli avvisi, lo stato vuoto, i
// divisori e l'albero dei contenitori dentro `#panes`, mentre lo stato
// condiviso dei riquadri sta in `document-frames.ts`, la striscia delle
// linguette in `document-tabs.ts` e la testata col suo menu in
// `document-head.ts`. Il controller la raggiunge soltanto dalla porta
// `PaneView`, che questo modulo gli consegna in `mountDocument`.
//
// Chi importava da qui continua a farlo: ciò che è passato al controller è
// riesportato sotto, con gli stessi nomi.
import { pageName } from "../rules/mirrored";
import { activeShell } from "../platform/capabilities";
import { saveFailedLine } from "./document-save-notice";
import { onGraphPaneChange } from "./graph-pane";
import { openCompare } from "../ui/compare";
import { primaryClicksOnly } from "../ui/primary-clicks";
import { api } from "../host/ipc";
import { on, state } from "../state/store";
import { documentSessions } from "../state/document-session";
import { lentTo, unlend } from "../state/lend";
import { saveStateKey } from "../state/saving";
import type { CardNotices } from "../editors/core/cards/editor-port";
import { appPreviewSubject, CRAFT_CONSENT_SETTING, craftServed, forgetConsent, peekPreview, previewOf, renderPreview, watchCraftPreviews } from "../state/craft-previews";
import { peekSurfaceIn } from "../state/document-controller";
import { clearRemovedNotice, dismissSheetNotice, limitedMode, removedNoticeOf, sheetNoticesOf, type SheetNoticeKind } from "../state/sheet-notices";
import {
  activateTab,
  activeDoc,
  focusPane,
  layout,
  pane as paneState,
  panes as layoutPanes,
  activeTab,
  setSplitSizes,
  MIN_SPLIT_FRACTION,
  type LayoutNode,
  type SplitNode,
} from "../state/layout";
import { keepFieldOnFrame, leaving } from "../state/leave-pane";
import { $ } from "../ui/dom";
import { closeContextMenu, showContextMenu } from "../ui/menu";
import { confirm } from "../platform/confirm";
import { discardBody } from "../state/conflict-keep";
import { allCommands, canCreateDrawing, displayBinding, newDrawing } from "../ui/commands";
import { notify } from "../ui/notify";
import { errorText } from "../host/errors";
import { t, type Key } from "../i18n/strings";
import { openLifetime, type Lifetime } from "../ui/lifetime";
import { textButton } from "../kit/button";
import { createFormatBar, currentToolbarForm, registerFormatIcons } from "./format-bar";
import { createSelectionBubble, type SelectionBubble } from "./selection-bubble";
import { bubbleWanted, miniBarMode, mountMiniBar } from "./mini-bar";
import { openEditorMenu, type EditorMenuHost } from "./editor-menu";
import { createStandingChip } from "./standing";
import { paneSaveState, surfaceStatusFollower } from "./pane-stats";
import { createPaneBar, findPaneScroller } from "./pane-bar";
import {
  mountDocumentController,
  nameTab,
  paneBack,
  paneForward,
  paneOf,
  renderPane,
  resolveDiscardingMine,
  resolveKeepingMine,
  selectedMode,
  type DocumentDeps,
  type PaneElements,
  type PaneView,
  type FileOnly,
  runSlashCommand,
} from "../state/document-controller";
import {
  deps,
  frameOf,
  frames,
  panePanelId,
  panesEl,
  paneStatusEl,
  setDeps,
  setPanesEl,
  type PaneFrame,
} from "./document-frames";
import { cancelTabReveal, drawTab, focusedTab, followChromePrefs, focusPaneTab, sameControlForClickRuns } from "./document-tabs";
import { drawToolbar } from "./document-head";
import { followWidthSteps, unfollowWidthSteps } from "../ui/width-steps";

// Ciò che questo modulo esportava e che adesso è del controller: i percorsi
// di import di chi lo usa non cambiano.
export {
  canShowFile,
  closeCurrentTab,
  closeDocument,
  closeOtherTabs,
  closeUnpinnedTabs,
  describeTab,
  focusEditor,
  freezeDocumentSurfaces,
  hasUnknownPersistedMode,
  isOpen,
  linkCurrentPane,
  moveCurrentTab,
  moveCurrentTabToPane,
  openDocument,
  openDocumentBeside,
  openFromView,
  openWikilink,
  paneBack,
  paneForward,
  pinCurrentTab,
  publishContext,
  recoverDrafts,
  refreshLooks,
  resetDocumentsForVault,
  reveal,
  runEditorAction,
  setEditorTheme,
  setLook,
  setMode,
  showsFileBytes,
  synchronize,
  textProfileFor,
} from "../state/document-controller";
export type { DocumentDeps } from "../state/document-controller";

/// Monta l'area principale con la cornice di questa shell: accende il
/// controller dei riquadri e gli consegna la vista.
export function mountDocument(lifetime: Lifetime, d: DocumentDeps): void {
  keepFieldOnFrame(lifetime);
  setDeps(d);
  lifetime.add(registerFormatIcons());
  followChromePrefs(lifetime);
  // I pulsanti della barra sono comandi: quando l'elenco cambia — un
  // componente acceso o spento — ogni riquadro ridisegna la sua.
  lifetime.add(on("commands", () => {
    for (const pane of frames.values()) {
      pane.formatBar.update(state.commandSpecs);
      pane.selectionBubble.update(state.commandSpecs);
    }
    // Il riquadro vuoto offre «Nuovo disegno…» quando il kernel ha il comando,
    // e l'elenco arriva dopo che il vault è già aperto.
    for (const id of layoutPanes()) {
      const frame = frames.get(id);
      const current = paneState(id);
      if (frame && current) drawEmptyPane(frame, current.tabs.length === 0);
    }
  }));
  // «Si scrive» della banda: la spiegazione è quella del chip del riquadro a
  // fuoco, accanto al bottone della banda.
  lifetime.add(on("standing-open", (anchor) => {
    const pane = paneOf(layout.focus);
    if (pane && activeTab(pane.id)?.k === "doc") frameOf(pane).standing.openFrom(anchor);
  }));
  // Il nome del vault apre il percorso di ogni testata: arriva dopo
  // l'apertura (il nome scelto dalla persona lo dice il registro dei vault).
  lifetime.add(on("vault-name", () => {
    for (const id of frames.keys()) {
      const pane = paneOf(id);
      if (pane) drawToolbar(pane);
    }
  }));
  // La figura della modalità di un grafo segue la sua modalità: il grafo non
  // ha una superficie, lo dice il suo registro (`graph-pane.ts`).
  lifetime.add(onGraphPaneChange(() => {
    for (const id of frames.keys()) {
      const pane = paneOf(id);
      if (pane) drawToolbar(pane);
    }
  }));
  // La domanda sulle anteprime fatte dalle app (T31) segue le risposte dello
  // store: un'anteprima arrivata, il consenso cambiato (allora `""`, tutti).
  watchCraftPreviews(lifetime, (doc) => {
    if (doc === "") consentAsked.clear();
    else consentAsked.delete(doc);
    redrawNoticesOf(doc);
  });
  lifetime.add(() => consentAsked.clear());
  mountDocumentController(lifetime, d, view);
  lifetime.add(() => saveFollower.stop());
}

/// La porta che il controller riceve. Ogni voce è il pezzo di disegno che
/// prima stava nel punto da cui adesso arriva la chiamata.
const view: PaneView = {
  attach: () => {
    setPanesEl($("#panes"));
  },
  createPane,
  releaseFrame: (pane) => {
    const r = frameOf(pane);
    // Il riquadro si chiude col menu delle modalità aperto: il menu si chiude
    // con lui, perché non sceglierebbe più niente.
    if (r.root.querySelector('.mode-btn[aria-expanded="true"]')) closeContextMenu();
    cancelTabReveal(r);
    // Anche quando la shell si chiude senza togliere i riquadri.
    unfollowWidthSteps(pane.root);
    unfollowWidthSteps(pane.editorEl);
    frameOf(pane).formatBar.destroy();
    frameOf(pane).selectionBubble.destroy();
    frameOf(pane).standing.destroy();
    frameOf(pane).bar.dispose();
  },
  removePane: (pane) => {
    // Si smette di seguirli qui: tolti da nascosti non riceverebbero più
    // notifiche di larghezza.
    unfollowWidthSteps(pane.root);
    unfollowWidthSteps(pane.editorEl);
    pane.root.remove();
    frames.delete(pane.id);
  },
  layoutTree,
  drawTabs: (pane, tabs, active) => drawTab(frameOf(pane), tabs, active, drawEmptyPane),
  drawFocus: (pane, focused) => {
    pane.root.classList.toggle("focus", focused);
    pane.root.toggleAttribute("data-focus", focused);
  },
  drawViewSurface: (pane, shown) => {
    pane.root.classList.toggle("con-vista", shown);
  },
  // La modalità può cambiare che cosa si dice del salvataggio (la Sorgente di un
  // file che il disegno non legge).
  drawToolbar: (pane) => {
    drawToolbar(pane);
    drawSave();
  },
  drawConflict: (pane, doc) => drawConflict(frameOf(pane), doc),
  drawCardConflict,
  drawCardNotices,
  drawSave,
  focusTab: (pane, index) => focusPaneTab(frameOf(pane), index),
  focusedTab,
  recorderHost: (pane) => frameOf(pane).toolbarEl,
  drawFileOnly: (_pane, host, file) => drawFileOnly(host, file),
  // La sbirciata sta nel riquadro, sotto le linguette (lo dice il tema).
  peekHost: (pane) => pane.root,
};

/// La vita dei pulsanti dell'ultimo disegno di ciascun riquadro «solo come
/// file»: il disegno dopo la chiude.
const fileOnlyDrawn = new WeakMap<HTMLElement, Lifetime>();

/// Il riquadro «solo come file» (K2): il file c'è, il suo editor è di un
/// componente spento. Nome e dimensione, una frase che dice cosa manca, e i
/// due gesti: accendere il componente qui, o aprire il file con un'altra app.
/// I file non si toccano.
function drawFileOnly(host: HTMLElement, file: FileOnly): void {
  fileOnlyDrawn.get(host)?.close();
  const drawn = openLifetime();
  fileOnlyDrawn.set(host, drawn);
  const focused = host.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.action : undefined;

  const title = document.createElement("p");
  title.className = "file-only-title";
  title.textContent = t("file_only.title");
  const name = document.createElement("p");
  name.className = "file-only-name";
  name.textContent = file.name;
  const size = document.createElement("p");
  size.className = "file-only-size";
  size.textContent = file.size ?? "";
  size.hidden = file.size === null;
  const note = document.createElement("p");
  note.className = "file-only-note";
  note.textContent = file.component ? t("file_only.note", { name: file.component }) : t("file_only.note_unnamed");

  const actions = document.createElement("div");
  actions.className = "file-only-actions";
  if (file.component) {
    const on = textButton({
      label: file.busy ? t("file_only.switching_on", { name: file.component }) : t("file_only.switch_on", { name: file.component }),
      kind: "primary",
      lifetime: drawn,
      onPress: () => file.switchOn(),
    });
    on.dataset.action = "switch-on";
    // Mentre si accende resta al suo posto col fuoco, e non risponde.
    if (file.busy) on.setAttribute("aria-disabled", "true");
    actions.append(on);
  }
  const outside = textButton({
    label: t("explorer.open_system"),
    lifetime: drawn,
    onPress: () => file.openOutside(),
  });
  outside.dataset.action = "open-outside";
  actions.append(outside);

  const problem = document.createElement("p");
  problem.className = "file-only-problem";
  problem.setAttribute("role", "alert");
  problem.textContent = file.problem ?? "";
  problem.hidden = file.problem === null;

  host.setAttribute("aria-label", `${t("file_only.title")}: ${file.name}`);
  host.replaceChildren(title, name, size, note, actions, problem);
  // Il fuoco resta dov'era: ridisegnare il riquadro non lo butta via.
  if (focused) (host.querySelector<HTMLElement>(`[data-action="${focused}"]`) ?? host).focus();
}

/// Mette l'albero dei riquadri dentro `#panes`: i nodi dei riquadri si riusano
/// e si riappendono, i contenitori delle divisioni si rifanno.
function layoutTree(tree: LayoutNode): void {
  const onboarding = document.getElementById("onboarding");
  // I divisori si rifanno a ogni cambio dell'albero, anche quando cambiano solo
  // le proporzioni: quello mosso con le frecce perdeva il fuoco alla prima, e
  // la seconda non lo spostava più (IMP-016). Il fuoco passa al divisore nuovo
  // nello stesso posto dell'albero.
  const focused = document.activeElement;
  const divider = focused instanceof HTMLElement && focused.matches(".pane-divider") && panesEl.contains(focused)
    ? focused.dataset.divider
    : undefined;
  panesEl.replaceChildren(node(tree, "0"));
  panesEl.dataset.n = String(Object.keys(layout.panes).length);
  for (const r of frames.values()) {
    r.bar.bind(findPaneScroller(r.contentEl));
  }
  if (divider !== undefined) {
    panesEl.querySelector<HTMLElement>(`.pane-divider[data-divider="${CSS.escape(divider)}"]`)?.focus({ preventScroll: true });
  }
  // La schermata senza vault vive nell'HTML statico dentro #panes: il layout
  // la spazzerebbe via a ogni synchronize, quindi la si rimette in fondo —
  // `hidden` resta padrone della visibilità (A01, syncOnboarding in shell).
  if (onboarding) panesEl.append(onboarding);
}

/// `path` è il posto del nodo nell'albero (gli indici dei figli dalla radice):
/// nomina i divisori fra un disegno e l'altro.
function node(n: LayoutNode, path: string): HTMLElement {
  if (n.k === "leaf") {
    // Un riquadro riusato può venire da una divisione: fuori da lì la sua
    // frazione non vale più, e un `flex-grow` rimasto lo stringerebbe.
    const root = renderPane(n.pane).root;
    root.style.removeProperty("flex-grow");
    return root;
  }
  const el = document.createElement("div");
  el.className = `pane-split ${n.dir}`;
  const items = n.children.map((child, index) => node(child, `${path}.${index}`));
  const sizes = n.sizes ?? items.map(() => 1 / items.length);
  items.forEach((item, index) => {
    item.style.flexGrow = String(sizes[index]);
    if (index > 0) {
      const handle = splitDivider(n, index, el, items);
      handle.dataset.divider = `${path}:${index}`;
      el.append(handle);
    }
    el.append(item);
  });
  return el;
}

/// Il divisore fra due figli di una divisione: si trascina, si sposta con le
/// frecce (a passi del 5%), e un doppio clic riporta le parti uguali. Durante
/// il trascinamento cambia solo lo stile; il layout si scrive al rilascio.
function splitDivider(split: SplitNode, index: number, container: HTMLElement, items: HTMLElement[]): HTMLElement {
  const handle = document.createElement("div");
  handle.className = "pane-divider";
  handle.setAttribute("role", "separator");
  handle.setAttribute("aria-orientation", split.dir === "row" ? "vertical" : "horizontal");
  handle.setAttribute("aria-label", t("pane.resize"));
  handle.setAttribute("aria-valuemin", String(Math.round(MIN_SPLIT_FRACTION * 100)));
  handle.setAttribute("aria-valuemax", String(Math.round((1 - MIN_SPLIT_FRACTION) * 100)));
  handle.tabIndex = 0;
  const current = (): number[] => items.map((item) => Number(item.style.flexGrow) || 1 / items.length);
  const show = (sizes: number[]): void => {
    items.forEach((item, i) => { item.style.flexGrow = String(sizes[i]); });
    const pair = sizes[index - 1]! + sizes[index]!;
    handle.setAttribute("aria-valuenow", String(Math.round((sizes[index - 1]! / pair) * 100)));
  };
  // Si spostano solo i due vicini del divisore: gli altri riquadri non si
  // accorgono di niente.
  const shifted = (from: number[], delta: number): number[] => {
    const sizes = [...from];
    const pair = sizes[index - 1]! + sizes[index]!;
    const before = Math.min(Math.max(sizes[index - 1]! + delta, MIN_SPLIT_FRACTION), pair - MIN_SPLIT_FRACTION);
    sizes[index - 1] = before;
    sizes[index] = pair - before;
    return sizes;
  };
  show(current());
  const span = (): number => {
    const rect = container.getBoundingClientRect();
    return Math.max(1, split.dir === "row" ? rect.width : rect.height);
  };
  let dragging: { origin: number; start: number[] } | null = null;
  handle.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    handle.setPointerCapture?.(event.pointerId);
    handle.dataset.dragging = "";
    dragging = { origin: split.dir === "row" ? event.clientX : event.clientY, start: current() };
  });
  handle.addEventListener("pointermove", (event) => {
    if (!dragging) return;
    const at = split.dir === "row" ? event.clientX : event.clientY;
    const totalPx = span();
    const next = shifted(dragging.start, (at - dragging.origin) / totalPx);
    const pair = next[index - 1]! + next[index]!;
    const frac = next[index - 1]! / pair;
    const pairPx = pair * totalPx;
    const snap = Math.abs(frac - 0.5) * pairPx < 9;
    handle.toggleAttribute("data-snap", snap);
    if (snap) {
      next[index - 1] = pair * 0.5;
      next[index] = pair * 0.5;
    }
    show(next);
  });
  const release = (): void => {
    if (!dragging) return;
    dragging = null;
    delete handle.dataset.dragging;
    handle.removeAttribute("data-snap");
    setSplitSizes(split, current());
  };
  handle.addEventListener("pointerup", release);
  handle.addEventListener("pointercancel", release);
  handle.addEventListener("dblclick", () => setSplitSizes(split, items.map(() => 1)));
  handle.addEventListener("keydown", (event) => {
    const back = split.dir === "row" ? "ArrowLeft" : "ArrowUp";
    const forward = split.dir === "row" ? "ArrowRight" : "ArrowDown";
    if (event.key !== back && event.key !== forward) return;
    event.preventDefault();
    const sizes = shifted(current(), event.key === back ? -0.05 : 0.05);
    show(sizes);
    setSplitSizes(split, sizes);
  });
  return handle;
}

/// La cornice di un riquadro nuovo. Lo stato del riquadro lo tiene il
/// controller, che riceve da qui i tre elementi in cui monta.
function createPane(id: string): PaneElements {
  const root = document.createElement("section");
  root.className = "pane";
  followWidthSteps(root);
  root.dataset.pane = id;
  // Ogni riquadro è una regione con un nome: senza, un lettore di schermo
  // annuncia N sezioni identiche e non c'è modo di sapere in quale si è
  // finiti. Il nome è il numero, che è l'unica cosa che li distingua finché
  // non hanno un titolo — e col documento aperto lo aggiorna `disegnaTab`.
  root.setAttribute("role", "region");
  root.tabIndex = -1;

  const tabsShell = document.createElement("div");
  tabsShell.className = "pane-tabs";
  const tabsEl = document.createElement("div");
  tabsEl.setAttribute("role", "tablist");
  // Le tab sono possedute dal tablist con `aria-owns`, ma il loro bottone di
  // chiusura resta nel flusso visivo accanto senza diventare un figlio vietato
  // della tablist. `display: contents` lascia la striscia un'unica fila.
  tabsEl.style.display = "contents";
  tabsShell.append(tabsEl);
  const tabMenuEl = document.createElement("button");
  tabMenuEl.type = "button";
  tabMenuEl.dataset.tabMenu = "";
  tabMenuEl.setAttribute("aria-haspopup", "menu");
  tabMenuEl.textContent = "▾";
  tabMenuEl.addEventListener("click", (event) => {
    const current = paneState(id);
    if (!current) return;
    showContextMenu(event, current.tabs.map((tab, index) => ({
      label: nameTab(tab) + (tab.k === "doc" && documentSessions.isDirty(tab.doc) ? ` · ${t("save.unsaved")}` : ""),
      selected: index === current.active,
      run: () => void leaving((l, at) => activateTab(id, at(id, index), l)),
    })));
  });
  tabsShell.append(tabMenuEl);
  // Il tasto centrale chiude la scheda sotto il puntatore, sulla linguetta come
  // sulla ×, come nei browser; non la attiva mai (IMP-012). La striscia resta
  // la stessa per tutta la vita del riquadro: si ascolta una volta.
  primaryClicksOnly(tabsShell, {
    onMiddle: (target) => target.closest(".tab-entry")?.querySelector<HTMLElement>(".tab-close")?.click(),
  });
  sameControlForClickRuns(tabsShell);

  const contentEl = document.createElement("div");
  contentEl.setAttribute("role", "tabpanel");
  contentEl.style.display = "flex";
  contentEl.style.flex = "1";
  contentEl.style.minHeight = "0";
  contentEl.style.flexDirection = "column";
  contentEl.id = panePanelId(id);

  const editorEl = document.createElement("div");
  editorEl.className = "pane-editor";
  followWidthSteps(editorEl);

  // La seconda superficie del riquadro (§3.3). Non è `declared-view` come nella
  // sidebar e non deve esserlo: là una view è un pannello con un titolo che si
  // apre e si chiude, qui **è** il contenuto del riquadro, e il titolo è già
  // sulla tab.
  const viewEl = document.createElement("div");
  viewEl.className = "pane-view";

  const desktop = activeShell().id !== "mobile";
  const toolbarEl = document.createElement(desktop ? "header" : "div");
  toolbarEl.className = desktop ? "pane-head" : "pane-toolbar";
  if (!desktop) toolbarEl.setAttribute("role", "toolbar");
  root.toggleAttribute("data-focus", id === layout.focus);

  const conflictEl = document.createElement("div");
  conflictEl.hidden = true;
  const noticeEl = document.createElement("div");
  noticeEl.className = "sheet-notices";
  noticeEl.hidden = true;

  // I collegamenti entranti e uscenti non stanno sotto il testo: li mostra
  // la scheda Collegamenti dell'ispettore, che segue il documento a fuoco.
  contentEl.append(editorEl, viewEl);
  // La sbirciata sopra il riquadro che ha la scrittura (T20) prende la barra,
  // la bolla e il menu del testo: agiscono sulla nota sbirciata.
  const barHost = {
    surface: () => {
      const peek = peekSurfaceIn(id);
      if (peek) return peek;
      const pane = paneOf(id);
      return pane?.shown?.k === "doc" ? pane.surface : null;
    },
    writing: () => {
      if (peekSurfaceIn(id)) return true;
      const pane = paneOf(id);
      return pane ? selectedMode(pane)?.presentation === "surface" : false;
    },
    focusPane: () => focusPane(id),
    runCommand: (command: string) => deps.runCommand(command),
  };
  // La barra del riquadro segue il blocco del cursore, nella forma che
  // `editor.toolbar` sceglie; la bolla e la mini-barra restano intere.
  const formatBar = createFormatBar({ ...barHost, blocks: true, form: currentToolbarForm });
  const selectionBubble: SelectionBubble = createSelectionBubble({
    ...barHost,
    wanted: () => bubbleWanted(miniBarMode(), currentToolbarForm(), barHost.surface()),
    active: () => root.contains(document.activeElement) || selectionBubble.element.contains(document.activeElement),
  });
  root.append(tabsShell, toolbarEl, formatBar.element, conflictEl, noticeEl, contentEl);
  // Il tasto destro nell'editor: il menu che la superficie offre, composto
  // nelle sezioni di tutti i menu dell'editor (`editor-menu.ts`). Un menu già
  // aperto da un pezzo dell'editor (la griglia di una tabella, il disegno) ha
  // già preso l'evento; Maiusc lascia il menu del sistema.
  const selectedText = (): string => barHost.surface()?.selections?.()?.primary.text ?? "";
  const menuHost: EditorMenuHost = {
    surface: barHost.surface,
    specs: () => state.commandSpecs,
    commands: () => allCommands(),
    selection: selectedText,
    runSlash: (command) =>
      runSlashCommand(contentEl, command, selectedText(), barHost.surface()?.editorActions?.selectionBox?.() ?? null),
    runCommand: (command) => deps.runCommand(command),
    focusPane: () => focusPane(id),
    miniBar: () => mountMiniBar(barHost, state.commandSpecs, barHost.surface()?.miniBar?.() ?? null),
  };
  contentEl.addEventListener("contextmenu", (event) => {
    if (event.defaultPrevented || event.shiftKey) return;
    openEditorMenu(event, contentEl, menuHost);
  });
  // Toccare un riquadro gli dà il fuoco. `mousedown` e non `click` perché il
  // fuoco deve essere già di questo riquadro quando l'editor riceve l'evento:
  // altrimenti il contesto pubblicato subito dopo sarebbe quello di prima.
  root.addEventListener("mousedown", () => focusPane(id));
  root.addEventListener("focusin", () => focusPane(id));
  // I tasti laterali del mouse: indietro e avanti nella cronologia del riquadro.
  root.addEventListener("mouseup", (event) => {
    if (event.button !== 3 && event.button !== 4) return;
    event.preventDefault();
    focusPane(id);
    if (event.button === 3) paneBack();
    else paneForward();
  });

  // Un riquadro senza tab dice cosa si può fare, invece di restare bianco.
  const emptyEl = document.createElement("div");
  emptyEl.className = "pane-empty";
  emptyEl.hidden = true;
  root.append(emptyEl);

  const bar = createPaneBar(root);

  const r: PaneFrame = {
    id,
    root,
    tabsShell,
    tabsEl,
    contentEl,
    tabMenuEl,
    toolbarEl,
    formatBar,
    selectionBubble,
    conflictEl,
    noticeEl,
    emptyEl,
    bar,
    standing: createStandingChip(),
    tabsSignature: null,
    tabRevealIndex: -1,
    tabRevealFrame: null,
  };
  frames.set(id, r);
  return { root, editorEl, viewEl };
}

/// Lo stato vuoto del riquadro: i gesti con le loro scorciatoie, e «Nuovo
/// disegno…» se il kernel sa farli. Si ridisegna a ogni giro perché segue
/// lingua, accordi riconfigurati e l'elenco dei comandi del kernel, che arriva
/// dopo l'apertura del vault.
function drawEmptyPane(r: PaneFrame, empty: boolean): void {
  r.emptyEl.hidden = !empty || state.vaultRoot === "";
  if (r.emptyEl.hidden) return;
  const chord = (id: string): string =>
    displayBinding(allCommands().find((entry) => entry.id === id)?.binding ?? null);
  /// Un gesto del comando di shell `id`, col nome `label` e la sua scorciatoia.
  const shellGesture = (id: string, label: "commands.note.new" | "pane.empty.open") => {
    const keys = chord(id);
    return {
      text: keys ? `${t(label)} (${keys})` : t(label),
      run: () => allCommands().find((candidate) => candidate.id === id)?.run?.(),
    };
  };
  const gestures = [
    shellGesture("shell.note.new", "commands.note.new"),
    // La porta di un disegno, fra la nota nuova e l'apertura: due creazioni
    // vicine. Senza il comando del kernel non c'è, e non lascia un buco.
    ...(canCreateDrawing() ? [{ text: t("pane.empty.new_drawing"), run: () => void newDrawing() }] : []),
    shellGesture("shell.switcher", "pane.empty.open"),
  ];
  // Se i gesti sono gli stessi non si tocca niente: chi ha il fuoco su un
  // bottone non lo perde per un elenco di comandi che è arrivato uguale.
  const signature = JSON.stringify([t("pane.empty.title"), gestures.map((gesture) => gesture.text)]);
  if (r.emptyEl.dataset.gestures === signature) return;
  r.emptyEl.dataset.gestures = signature;
  const title = document.createElement("p");
  title.className = "pane-empty-title";
  title.textContent = t("pane.empty.title");
  const actions = document.createElement("div");
  actions.className = "pane-empty-actions";
  for (const gesture of gestures) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "link-button";
    button.textContent = gesture.text;
    button.addEventListener("click", () => {
      focusPane(r.id);
      gesture.run();
    });
    actions.append(button);
  }
  r.emptyEl.replaceChildren(title, actions);
}

/// Banner conflitto persistente nel riquadro coinvolto (U59-U60): documento,
/// spiegazione, Mantieni mio / Usa disco, conferma esplicita con conseguenza,
/// comandi shell.doc.conflict.* esistenti. Mai merge finto, mai risoluzione
/// automatica; buffer recuperabile finché irrisolto (solo ridisegno + comandi).
/// In una modalità di lettura una riga dice che il reso è il testo di chi
/// scrive, non ancora salvato (R03): la Lettura disegna dal buffer.
/// I conflitti rimandati: il banner si riduce a una riga finché chi scrive non
/// torna a deciderlo. La decisione resta sua; rimandarla non la perde.
const deferredConflicts = new Set<string>();

function drawConflict(r: PaneFrame, doc: string | null): void {
  drawNotices(r, doc);
  if (doc) redrawCardNotices(doc);
  // In Lettura il reso viene dal buffer della sessione, lo stesso della
  // scrittura: la riga dice che quel testo è quello di chi scrive, non
  // ancora salvato, e non la versione sul disco (R03).
  const pane = paneOf(r.id);
  const reading = pane !== undefined && selectedMode(pane)?.contextMode === "reading";
  fillConflict(r.conflictEl, doc, reading, () => drawConflict(r, doc));
}

/// La stessa scelta dentro una scheda della lavagna che scrive nel documento
/// (N6 T41): il banner del riquadro, nel corpo della scheda.
function drawCardConflict(box: HTMLElement, doc: string): void {
  fillConflict(box, doc, false, () => drawCardConflict(box, doc));
}

/// Il banner del conflitto di `doc` in `box`, o `box` vuoto e nascosto se
/// non c'è conflitto. `redraw` lo ridisegna dopo «Decidi dopo» e «Riprendi».
function fillConflict(box: HTMLElement, doc: string | null, readingMode: boolean, redraw: () => void): void {
  if (!doc || documentSessions.saveState(doc) !== "conflitto") {
    if (doc) deferredConflicts.delete(doc);
    delete box.dataset.conflictShape;
    box.replaceChildren();
    box.hidden = true;
    box.removeAttribute("role");
    return;
  }
  // Il banner si ridisegna a ogni passata del riquadro e a ogni evento della
  // sessione (bozza, salvataggio, file cambiato): se è lo stesso non si tocca,
  // così chi ha il fuoco su «Mantieni il mio testo» non lo perde e il lettore
  // di schermo non risente l'avviso. Come la vista vuota del riquadro.
  const shape = JSON.stringify([doc, deferredConflicts.has(doc), readingMode, t("document.conflict.title", { doc: pageName(doc) }), t("document.conflict.body")]);
  if (box.dataset.conflictShape === shape && !box.hidden) return;
  box.dataset.conflictShape = shape;
  box.replaceChildren();
  box.hidden = false;
  box.className = "conflict-banner";
  box.setAttribute("data-banner", "document.conflict.body");
  const current = doc;
  if (deferredConflicts.has(current)) {
    // Ridotto: una riga che dice che la scelta aspetta, e la riapre.
    box.dataset.collapsed = "";
    box.setAttribute("role", "status");
    const line = document.createElement("span");
    line.textContent = t("document.conflict.pending", { doc: pageName(current) });
    const reopen = document.createElement("button");
    reopen.type = "button";
    reopen.className = "link-button";
    reopen.textContent = t("document.conflict.resume");
    reopen.addEventListener("click", () => {
      deferredConflicts.delete(current);
      redraw();
    });
    box.append(line, reopen);
    return;
  }
  delete box.dataset.collapsed;
  box.setAttribute("role", "alert");
  const title = document.createElement("strong");
  title.textContent = t("document.conflict.title", { doc: pageName(current) });
  const body = document.createElement("p");
  body.textContent = t("document.conflict.body");
  body.setAttribute("data-doc", current);
  const reading = readingMode ? document.createElement("p") : null;
  if (reading) {
    reading.dataset.conflictReading = "";
    reading.textContent = t("document.conflict.reading");
  }
  const actions = document.createElement("div");
  actions.className = "conflict-actions";
  const compare = document.createElement("button");
  compare.type = "button";
  compare.textContent = t("document.conflict.compare");
  const mine = document.createElement("button");
  mine.type = "button";
  mine.className = "primary";
  mine.dataset.choice = "mine";
  mine.textContent = t("document.conflict.keep_mine");
  const theirs = document.createElement("button");
  theirs.type = "button";
  theirs.dataset.choice = "theirs";
  theirs.textContent = t("document.conflict.use_disk");
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "link-button";
  cancel.textContent = t("document.conflict.cancel");
  // La conferma chiede in una frase che cosa succede e che cosa si perde; il
  // bottone ripete la scelta della barra, con le sue stesse parole.
  const ask = async (choice: "mine" | "theirs"): Promise<void> => {
    const doc = pageName(current);
    const ok = await confirm(
      t(choice === "mine" ? "document.conflict.mine.body" : discardBody(current), { doc }),
      {
        title: t(choice === "mine" ? "document.conflict.mine.title" : "document.conflict.theirs.title"),
        okLabel: t(choice === "mine" ? "document.conflict.keep_mine" : "document.conflict.use_disk"),
        danger: choice === "theirs",
      },
    );
    if (!ok) return;
    deferredConflicts.delete(current);
    if (choice === "mine") await resolveKeepingMine(current);
    else await resolveDiscardingMine(current);
  };
  compare.addEventListener("click", () => {
    // Il testo su disco si legge adesso, non da una copia: è quello che la
    // scelta «usa la versione su disco» metterebbe al posto del mio.
    void api.readDocument(current, documentSessions.vaultFor(current)).then(
      (source) => openCompare(t("document.conflict.compare_title", { doc: pageName(current) }), source.text, documentSessions.text(current) ?? ""),
      (error: unknown) => notify(t("document.reload_failed", { doc: pageName(current) }) + ` ${errorText(error)}`, "guasto"),
    );
  });
  mine.addEventListener("click", () => void ask("mine"));
  theirs.addEventListener("click", () => void ask("theirs"));
  cancel.addEventListener("click", () => {
    deferredConflicts.add(current);
    redraw();
  });
  actions.append(compare, mine, theirs, cancel);
  box.append(title, body, ...(reading ? [reading] : []), actions);
}

/// Gli avvisi della nota sotto il banner del conflitto. Alcuni si ricavano
/// dallo stato della sessione e durano quanto quello (errore di salvataggio,
/// sola lettura per una cancellazione che aspetta); altri sono fatti che il
/// controllore ha visto e che restano finché chi scrive non li chiude (bozza,
/// ricaricato, cambiato su disco). La modalità limitata è del vault, e si vede
/// in ogni foglio con una nota. Niente qui decide: ogni azione è un comando o
/// la chiusura dell'avviso.
interface SheetLine {
  readonly id: string;
  readonly tone: "info" | "warning" | "danger";
  readonly text: string;
  readonly actions?: readonly { readonly label: string; readonly run: () => void }[];
  readonly dismiss?: () => void;
}

const NOTICE_KEY = {
  recovered: "notice.recovered",
  changed_on_disk: "notice.changed_on_disk",
  overwritten: "notice.overwritten",
  reloaded: "notice.reloaded",
} as const satisfies Record<SheetNoticeKind, Key>;

function noticeLines(doc: string | null, pane: string): SheetLine[] {
  const lines: SheetLine[] = [];
  const removed = removedNoticeOf(pane);
  if (removed) {
    const recreate = removed.recreate;
    lines.push({
      id: "removed",
      tone: "warning",
      text: t("notice.removed", { doc: pageName(removed.doc) }),
      ...(recreate
        ? {
            actions: [{
              label: t(removed.label ?? "document.recreate"),
              run: () => void recreate(),
            }],
          }
        : {}),
      dismiss: () => {
        clearRemovedNotice(pane);
        const frame = frames.get(pane);
        if (frame) drawNotices(frame, doc);
      },
    });
  }
  if (doc) lines.push(...noticeLinesOf(doc));
  const limited = limitedMode();
  if (limited) {
    lines.push({ id: "limited", tone: "info", text: t("notice.limited", { reason: limited.reason ?? "" }).trim() });
  }
  return lines;
}

function noticeLinesOf(doc: string): SheetLine[] {
  const name = pageName(doc);
  const lines: SheetLine[] = [];
  const saveState = documentSessions.saveState(doc);
  if (saveState === "fallito") {
    lines.push(saveFailedLine(doc, () => void allCommands().find((entry) => entry.id === "shell.doc.save")?.run?.()));
  }
  if (documentSessions.isDeletionPending(doc)) {
    lines.push({ id: "read_only", tone: "warning", text: t("notice.read_only", { doc: name }) });
  }
  // Il prestito a un'app Craft (T17): «Riprendi qui» lo finisce, e la scheda
  // torna modificabile se nient'altro la tiene ferma.
  const app = lentTo(doc);
  if (app !== null) {
    lines.push({
      id: "lent",
      tone: "info",
      text: t("lend.notice", { app }),
      actions: [{ label: t("lend.resume"), run: () => unlend(doc) }],
    });
  }
  const consent = consentLineOf(doc);
  if (consent) lines.push(consent);
  for (const notice of sheetNoticesOf(doc)) {
    const detail = notice.detail ? t(notice.detail) : "";
    lines.push({
      id: notice.kind,
      tone: notice.kind === "reloaded" ? "info" : "warning",
      text: t(NOTICE_KEY[notice.kind], { doc: name, detail }).trim(),
      // Chiuso in un posto, l'avviso se ne va da ogni superficie della nota:
      // i riquadri e le schede della lavagna che ci scrivono (N6 T96).
      dismiss: () => {
        dismissSheetNotice(doc, notice.kind);
        for (const frame of frames.values()) drawNotices(frame, doc);
        redrawCardNotices(doc);
      },
    });
  }
  return lines;
}

/// I documenti di cui la domanda a `craft.preview` della riga del consenso è
/// già partita senza una risposta tenuta (un guasto, il componente spento):
/// un ridisegno non la rifà finché lo store non dice che qualcosa è cambiato.
const consentAsked = new Set<string>();
/// Una risposta alla domanda alla volta, in tutta la finestra.
let consentPending = false;

/// La riga che chiede di accendere le anteprime fatte dalle app (T31): un PDF
/// o un documento senza anteprima, col consenso da chiedere e l'app che la
/// farebbe installata (`render` c'è). La risposta tenuta dallo store basta;
/// se non c'è, la si chiede senza avviare niente, e la risposta ridisegna.
function consentLineOf(doc: string): SheetLine | null {
  if (appPreviewSubject(doc) === null || !craftServed()) return null;
  const answer = peekPreview(doc, "small");
  if (!answer) {
    if (!consentAsked.has(doc)) {
      consentAsked.add(doc);
      void previewOf(doc, "small").then((asked) => {
        if (asked) {
          consentAsked.delete(doc);
          redrawNoticesOf(doc);
        }
      }, () => {});
    }
    return null;
  }
  const { preview } = answer;
  if (preview.image || preview.queued || preview.render?.consent !== "ask") return null;
  return {
    id: "craft_consent",
    tone: "info",
    text: t("craft.consent.notice", { app: preview.render.app }),
    actions: [
      { label: t("craft.consent.yes"), run: () => void answerConsent(doc, "on") },
      { label: t("craft.consent.no"), run: () => void answerConsent(doc, "off") },
    ],
  };
}

/// «Sì, accendi»: il consenso acceso, e l'anteprima chiesta adesso (il clic
/// è il gesto); la risposta in coda toglie la riga. «No, lasciale spente»: le
/// risposte tenute dicono ancora `ask`, e si dimenticano. Il cambio del
/// consenso toglie la riga da ogni scheda.
async function answerConsent(doc: string, value: "on" | "off"): Promise<void> {
  if (consentPending) return;
  consentPending = true;
  try {
    await api.setSetting(CRAFT_CONSENT_SETTING, value);
  } catch (failure) {
    notify(errorText(failure), "guasto");
    return;
  } finally {
    consentPending = false;
  }
  if (value === "off") {
    forgetConsent();
    return;
  }
  await renderPreview(doc, "small").catch((failure: unknown) => notify(errorText(failure), "guasto"));
}

/// Ridisegna gli avvisi dei riquadri che mostrano `doc` (`""`: tutti).
function redrawNoticesOf(doc: string): void {
  for (const [pane, frame] of frames) {
    const shown = activeDoc(pane);
    if (doc === "" || shown === doc) drawNotices(frame, shown);
  }
}

function drawNotices(r: PaneFrame, doc: string | null): void {
  fillNotices(r.noticeEl, noticeLines(doc, r.id));
}

/// Le caselle degli avvisi delle schede della lavagna che scrivono in una nota
/// (N6 T96), col documento di ciascuna adesso (segue le rinomine) e chi
/// avvisare dopo un disegno.
const cardNoticeBoxes = new Map<HTMLElement, { readonly doc: () => string; readonly drawn: () => void }>();

/// Gli avvisi della nota dentro una scheda della lavagna che ci scrive (N6
/// T96): le stesse righe di un riquadro (`noticeLinesOf`: la bozza ritrovata,
/// il salvataggio fallito, la sola lettura col suo perché, il prestito a
/// un'app), con le stesse azioni. Chiudere un avviso qui lo chiude anche nei
/// riquadri e nelle altre schede, e al contrario.
function drawCardNotices(box: HTMLElement, doc: () => string, drawn: () => void): CardNotices {
  const entry = { doc, drawn };
  const redraw = (): void => {
    if (cardNoticeBoxes.get(box) !== entry) return;
    fillNotices(box, noticeLinesOf(doc()));
    drawn();
  };
  cardNoticeBoxes.set(box, entry);
  redraw();
  return {
    redraw,
    dispose: () => {
      if (cardNoticeBoxes.get(box) === entry) cardNoticeBoxes.delete(box);
    },
  };
}

function redrawCardNotices(doc: string): void {
  for (const [box, entry] of [...cardNoticeBoxes]) {
    if (entry.doc() !== doc) continue;
    fillNotices(box, noticeLinesOf(doc));
    entry.drawn();
  }
}

/// Le righe degli avvisi in `box`, nascosto se non ce n'è nessuna.
function fillNotices(box: HTMLElement, lines: readonly SheetLine[]): void {
  // Stessa firma = stesso disegno: un ridisegno dello stato non deve rifare i
  // nodi sotto un fuoco che sta sul pulsante di un avviso.
  const signature = lines.map((line) => `${line.id}:${line.text}:${line.actions?.length ?? 0}`).join("\n");
  if (box.dataset.signature === signature) return;
  box.dataset.signature = signature;
  box.replaceChildren();
  box.hidden = lines.length === 0;
  for (const line of lines) {
    const row = document.createElement("div");
    row.className = "sheet-notice";
    row.dataset.tone = line.tone;
    row.dataset.notice = line.id;
    row.setAttribute("role", line.tone === "danger" ? "alert" : "status");
    const text = document.createElement("span");
    text.className = "sheet-notice-text";
    text.textContent = line.text;
    row.append(text);
    for (const action of line.actions ?? []) {
      const run = action.run;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "link-button";
      button.textContent = action.label;
      button.addEventListener("click", () => run());
      row.append(button);
    }
    if (line.dismiss) {
      const dismiss = line.dismiss;
      const close = document.createElement("button");
      close.type = "button";
      close.className = "link-button";
      close.textContent = t("notice.dismiss");
      close.addEventListener("click", () => dismiss());
      row.append(close);
    }
    box.append(row);
  }
}

/// La superficie col fuoco, seguita per ridire il salvataggio quando il suo
/// documento diventa illeggibile o torna a leggersi.
const saveFollower = surfaceStatusFollower(() => drawSave());

/// Lo stato del salvataggio **del documento che si sta guardando**, nella
/// toolbar del riquadro col fuoco, accanto al suo percorso.
///
/// Lì e non sulla tab, perché la tab ha già il pallino del non salvato e ha
/// spazio per una parola sola: il pallino dice *quale* nota ha qualcosa da
/// scrivere, questa riga dice *cosa le è successo*. E lì e non in un pannello,
/// perché è una superficie che c'è sempre e che non chiede di essere aperta.
///
/// Se la shell non ha quell'elemento — un test, un host che monta un pezzo solo
/// — non succede niente: come per `notify`, il fatto non dipende dal suo disegno.
function drawSave(): void {
  const el = paneStatusEl?.querySelector<HTMLElement>("#save-state") ?? document.getElementById("save-state");
  if (!el) return;
  const doc = activeDoc();
  const status = doc ? paneOf(layout.focus)?.surface?.status ?? null : null;
  saveFollower.follow(status);
  const state = doc ? paneSaveState(doc, status) : null;
  if (!state) {
    el.textContent = "";
    delete el.dataset.state;
    return;
  }
  el.dataset.state = state;
  el.textContent = t(saveStateKey(state));
}
