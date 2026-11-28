// La vista dei riquadri della shell di oggi: la loro cornice.
//
// Il controller (`state/document-controller.ts`) possiede i riquadri — quale
// documento mostrano, la superficie montata, il collegamento con la sessione,
// i comandi — e non disegna. Qui sta ciò che disegna: la striscia delle
// linguette con i suoi gesti, la barra del riquadro, la barra di
// formattazione, il banner del conflitto, lo stato vuoto, i divisori e l'albero
// dei contenitori dentro `#panes`. Il controller la raggiunge soltanto dalla
// porta `PaneView`, che questo modulo gli consegna in `mountDocument`.
//
// Chi importava da qui continua a farlo: ciò che è passato al controller è
// riesportato sotto, con gli stessi nomi.
import { pageName } from "../rules/mirrored";
import { promptText } from "../ui/dialogs";
import { openCompare } from "../ui/compare";
import { pageIcon } from "../state/page-icons";
import { readPageMark } from "../ui/page-mark";
import { primaryClicksOnly } from "../ui/primary-clicks";
import { modeIcon, openModeMenu } from "../state/mode-menu";
import type { SurfaceMode } from "../editors/core/registry";
import { FORMAT_ICON, formatKindOf, formatNameOf } from "../ui/format-kind";
import { iconEl } from "../ui/icons";
import { api } from "../host/ipc";
import { emit, on, state } from "../state/store";
import { documentSessions } from "../state/document-session";
import { lentTo, unlend } from "../state/lend";
import { saveStateKey } from "../state/saving";
import type { CardNotices } from "../editors/core/cards/editor-port";
import { appPreviewSubject, CRAFT_CONSENT_SETTING, craftServed, forgetConsent, peekPreview, previewOf, renderPreview, watchCraftPreviews } from "../state/craft-previews";
import { openDocument as openRecreated, peekSurfaceIn } from "../state/document-controller";
import { clearRemovedNotice, dismissSheetNotice, limitedMode, removedNoticeOf, sheetNoticesOf, type SheetNoticeKind } from "../state/sheet-notices";
import {
  openIn,
  activateTab,
  closeTab,
  moveTab,
  moveTabToPane,
  splitWithTab,
  setPinnedTab,
  setTabStack,
  split,
  activeDoc,
  focusPane,
  layout,
  pane as paneState,
  panes as layoutPanes,
  activeTab,
  tabOverride,
  setSplitSizes,
  MIN_SPLIT_FRACTION,
  type LayoutNode,
  type SplitNode,
  type Tab,
} from "../state/layout";
import { $ } from "../ui/dom";
import { closeContextMenu, showContextMenu, type MenuItem } from "../ui/menu";
import { confirm } from "../platform/confirm";
import { discardBody } from "../state/conflict-keep";
import { allCommands, ariaBinding, canCreateDrawing, displayBinding, newDrawing, type CommandEntry } from "../ui/commands";
import { notify } from "../ui/notify";
import { errorText } from "../host/errors";
import { t, type Key } from "../i18n/strings";
import { openLifetime, type Lifetime } from "../ui/lifetime";
import { textButton } from "../kit/button";
import { setTooltip } from "../ui/tooltip";
import { distinctiveTails } from "./tab-names";
import { tabIndexForKey } from "../ui/tab-keys";
import { createFormatBar, currentToolbarForm, registerFormatIcons, type FormatBar } from "./format-bar";
import { createSelectionBubble, type SelectionBubble } from "./selection-bubble";
import { bubbleWanted, miniBarMode, mountMiniBar } from "./mini-bar";
import { openEditorMenu, type EditorMenuHost } from "./editor-menu";
import { blocksPreferred, setBlocksPreference } from "../state/editor-blocks";
import { createStandingChip, type StandingChip } from "./standing";
import { activeShell, platformSupports } from "../platform/capabilities";
import { writeClipboardText } from "../platform/clipboard";
import {
  chooseExport,
  closeAllAndRelease,
  closeOthersAndRelease,
  closeRightAndRelease,
  closeTabAt,
  closeUnpinnedAndRelease,
  describeTab,
  docTitle,
  exportWindow,
  loadPaneTools,
  mountDocumentController,
  nameTab,
  offeredExports,
  offeredSourceView,
  openSourceViewBeside,
  paneBack,
  paneForward,
  paneOf,
  presentExport,
  presentPrint,
  presentSlides,
  releaseTab,
  renderPane,
  resolveDiscardingMine,
  resolveKeepingMine,
  runExport,
  selectedMode,
  setMode,
  showSourceView,
  synchronize,
  toggleRecorder,
  type DocumentDeps,
  type Pane,
  type PaneElements,
  type PaneView,
  type FileOnly,
  runSlashCommand,
} from "../state/document-controller";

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

/// La cornice di un riquadro: i nodi che questa vista ha creato attorno
/// all'editor. Lo stato del riquadro — cosa mostra, con quale superficie — è
/// del controller (`Pane`), e da qui lo si legge soltanto.
interface PaneFrame {
  id: string;
  root: HTMLElement;
  tabsShell: HTMLElement;
  tabsEl: HTMLElement;
  contentEl: HTMLElement;
  tabMenuEl: HTMLButtonElement;
  toolbarEl: HTMLElement;
  /// La barra di formattazione, sotto la toolbar: i pulsanti che i plugin
  /// offrono in `CommandSurface::Toolbar`. Vuota e nascosta senza nessuno.
  formatBar: FormatBar;
  /// Il bottone della modalità accesa, figlio del foglio dopo la barra di
  /// formato: sul computer la modalità la cambia la banda, e il bottone si
  /// vede solo sul telefono, nel tondo in basso a destra (`mobile.css`).
  modeCurrent: HTMLButtonElement;
  /// La bolla di selezione: la barra ristretta, accanto al testo scelto,
  /// quando la barra del foglio è spenta.
  selectionBubble: SelectionBubble;
  conflictEl: HTMLElement;
  /// Gli altri avvisi della nota, sotto il conflitto (bozza, ricaricato,
  /// sola lettura, errore di salvataggio, modalità limitata).
  noticeEl: HTMLElement;
  /// Lo stato vuoto: cosa fare quando il riquadro non ha tab.
  emptyEl: HTMLElement;
  /// Il chip dello stato del documento, accanto al percorso.
  standing: StandingChip;
  /// Firma dell'ultima striscia disegnata: un cambio di riquadro non deve
  /// ricreare tab identiche e togliere il fuoco al loro nodo DOM.
  tabsSignature: string | null;
  /// La linguetta da portare in vista al prossimo fotogramma
  /// (`drawTabOverflow`), e la richiesta di quel fotogramma, se c'è.
  tabRevealIndex: number;
  tabRevealFrame: number | null;
}
const frames = new Map<string, PaneFrame>();
let panesEl: HTMLElement;
let deps: DocumentDeps;
/// Il gruppo dello stato del documento, trovato una volta: quando il riquadro
/// che lo ospita viene smontato esce dal documento, e `getElementById` non lo
/// ritroverebbe più.
let paneStatusEl: HTMLElement | null = null;

function frameOf(pane: Pane): PaneFrame {
  return frames.get(pane.id)!;
}

/// Monta l'area principale con la cornice di questa shell: accende il
/// controller dei riquadri e gli consegna la vista.
export function mountDocument(lifetime: Lifetime, d: DocumentDeps): void {
  deps = d;
  lifetime.add(registerFormatIcons());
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
  // La domanda sulle anteprime fatte dalle app (T31) segue le risposte dello
  // store: un'anteprima arrivata, il consenso cambiato (allora `""`, tutti).
  watchCraftPreviews(lifetime, (doc) => {
    if (doc === "") consentAsked.clear();
    else consentAsked.delete(doc);
    redrawNoticesOf(doc);
  });
  lifetime.add(() => consentAsked.clear());
  mountDocumentController(lifetime, d, view);
}

/// La porta che il controller riceve. Ogni voce è il pezzo di disegno che
/// prima stava nel punto da cui adesso arriva la chiamata.
const view: PaneView = {
  attach: () => {
    panesEl = $("#panes");
  },
  createPane,
  releaseFrame: (pane) => {
    const r = frameOf(pane);
    // Il riquadro si chiude col menu delle modalità aperto: il menu si chiude
    // con lui, perché non sceglierebbe più niente.
    if (r.modeCurrent.getAttribute("aria-expanded") === "true") closeContextMenu();
    if (r.tabRevealFrame !== null) cancelAnimationFrame(r.tabRevealFrame);
    r.tabRevealFrame = null;
    frameOf(pane).formatBar.destroy();
    frameOf(pane).selectionBubble.destroy();
    frameOf(pane).standing.destroy();
  },
  removePane: (pane) => {
    pane.root.remove();
    frames.delete(pane.id);
  },
  layoutTree,
  drawTabs: (pane, tabs, active) => drawTab(frameOf(pane), tabs, active),
  drawFocus: (pane, focused) => {
    pane.root.classList.toggle("focus", focused);
  },
  drawViewSurface: (pane, shown) => {
    pane.root.classList.toggle("con-vista", shown);
  },
  drawToolbar,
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

/// La linguetta col fuoco della tastiera, se il fuoco è su una linguetta — le
/// frecce della striscia la raggiungono senza attivarla.
function focusedTab(): { pane: string; index: number } | null {
  const focused = document.activeElement;
  if (focused instanceof HTMLElement && focused.matches('.tab[role="tab"]')) {
    for (const r of frames.values()) {
      if (r.tabsShell.contains(focused)) return { pane: r.id, index: Number(focused.dataset.index) };
    }
  }
  return null;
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
    show(shifted(dragging.start, (at - dragging.origin) / span()));
  });
  const release = (): void => {
    if (!dragging) return;
    dragging = null;
    delete handle.dataset.dragging;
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
      run: () => activateTab(id, index),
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

  // La seconda superficie del riquadro (§3.3). Non è `declared-view` come nella
  // sidebar e non deve esserlo: là una view è un pannello con un titolo che si
  // apre e si chiude, qui **è** il contenuto del riquadro, e il titolo è già
  // sulla tab.
  const viewEl = document.createElement("div");
  viewEl.className = "pane-view";

  const toolbarEl = document.createElement("div");
  toolbarEl.className = "pane-toolbar";
  toolbarEl.setAttribute("role", "toolbar");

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
    wanted: () => bubbleWanted(miniBarMode(), currentToolbarForm(), barHost.surface()?.ownBar === true),
    active: () => root.contains(document.activeElement) || selectionBubble.element.contains(document.activeElement),
  });
  const modeCurrent = createModeCurrent(id);
  root.append(tabsShell, toolbarEl, formatBar.element, modeCurrent, conflictEl, noticeEl, contentEl);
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

  const r: PaneFrame = {
    id,
    root,
    tabsShell,
    tabsEl,
    contentEl,
    tabMenuEl,
    toolbarEl,
    formatBar,
    modeCurrent,
    selectionBubble,
    conflictEl,
    noticeEl,
    emptyEl,
    standing: createStandingChip(),
    tabsSignature: null,
    tabRevealIndex: -1,
    tabRevealFrame: null,
  };
  frames.set(id, r);
  return { root, editorEl, viewEl };
}

/// Il secondo clic di un doppio clic vale solo sul controllo del primo (IMP-013).
///
/// Chiusa una scheda con la ×, la vicina (o il «+») scorre sotto il puntatore
/// prima del secondo clic: il doppio clic sulla × attivava la vicina, o creava
/// una nota. Un clic che continua una serie (`detail` > 1) e cade su un
/// controllo diverso da quello della prima pressione non arriva a nessuno, e
/// nemmeno il suo `dblclick`. Il vuoto della striscia è un controllo anche lui:
/// il doppio clic lì crea una nota (`tab-strip.ts`), ma solo se ci comincia.
function sameControlForClickRuns(strip: HTMLElement): void {
  const controlOf = (target: EventTarget | null): Element =>
    (target instanceof Element ? target.closest(".tab, .tab-close, .tab-new, [data-tab-menu]") : null) ?? strip;
  let first: Element = strip;
  strip.addEventListener("mousedown", (event) => {
    if (event.detail <= 1) first = controlOf(event.target);
    // La seconda pressione su un altro controllo non sceglie nemmeno la
    // parola che le capita sotto.
    else if (controlOf(event.target) !== first) event.preventDefault();
  }, { capture: true });
  const guard = (event: MouseEvent): void => {
    if (event.detail <= 1 || controlOf(event.target) === first) return;
    event.preventDefault();
    event.stopPropagation();
  };
  strip.addEventListener("click", guard, { capture: true });
  strip.addEventListener("dblclick", guard, { capture: true });
}

function panePanelId(id: string): string {
  return `pane-${id}-tabpanel`;
}

function paneTabId(id: string, index: number): string {
  return `pane-${id}-tab-${index}`;
}

function focusPaneTab(r: PaneFrame, index: number): void {
  const tabs = r.tabsShell.querySelectorAll<HTMLElement>(".tab");
  tabs.forEach((tab, position) => {
    tab.tabIndex = position === index ? 0 : -1;
    const close = tab.parentElement?.querySelector<HTMLElement>(".tab-close");
    if (close) close.tabIndex = tab.tabIndex;
  });
  tabs[index]?.focus();
}

/// Disegna la striscia delle tab di un riquadro.
function drawTab(r: PaneFrame, tabs: Tab[], active: number): void {
  // Solo l'identità modifica la struttura: dirty, lingua e selezione
  // ridipingono gli stessi controlli senza sottrarre il focus.
  const signature = JSON.stringify(tabs);
  const focused = document.activeElement;
  const focusedTab = focused instanceof HTMLElement && r.tabsShell.contains(focused)
    ? focused.closest(".tab-entry")?.querySelector<HTMLElement>(".tab")
    : null;
  const focusedKey = focusedTab?.dataset.key;
  const focusedIndex = focusedTab ? Number(focusedTab.dataset.index) : -1;
  const onClose = focused instanceof HTMLElement && focused.matches(".tab-close");
  if (r.tabsSignature !== signature) {
    const children = tabs.map((tab, index) => buildTab(r, tab, index));
    const tabIds = children.map((entry) => entry.querySelector<HTMLElement>(".tab")!.id);
    r.tabsShell.replaceChildren(r.tabsEl, ...children, r.tabMenuEl);
    r.tabsSignature = signature;
    // Una tab con un comando di chiusura non può contenere il suo secondo
    // controllo: un `<button>` dentro una tab interattiva è HTML invalido e
    // axe lo segnala come `nested-interactive`. La tab è posseduta dalla
    // tablist tramite `aria-owns`; il bottone di chiusura resta il suo fratello
    // nel flusso visivo (`.tab-entry` li tiene in una fila).
    if (tabIds.length > 0) r.tabsEl.setAttribute("aria-owns", tabIds.join(" "));
    else r.tabsEl.removeAttribute("aria-owns");
  }
  const buttons = [...r.tabsShell.querySelectorAll<HTMLElement>(".tab")];
  const retained = focusedKey === undefined
    ? -1
    : buttons.findIndex((tab) => tab.dataset.key === focusedKey);
  const roving = retained >= 0
    ? retained
    : focusedIndex >= 0 ? Math.min(focusedIndex, tabs.length - 1) : active;
  // Gli accordi sono gli stessi per ogni linguetta: si leggono una volta per
  // giro, non una per scheda (`allCommands` interroga ogni comando).
  const shortcuts = tabShortcuts();
  // Dove si taglia ogni nome dipende dagli altri della striscia: due che
  // cominciano uguali tengono a vista la parte che li distingue.
  const tails = distinctiveTails(tabs.map(tabText));
  tabs.forEach((tab, index) => paintTab(buttons[index]!, tab, index === active, index === roving, shortcuts, tails[index] ?? null));
  r.tabsShell.hidden = tabs.length === 0;
  r.contentEl.hidden = tabs.length === 0;
  drawEmptyPane(r, tabs.length === 0);
  const selected =
    active >= 0
      ? r.tabsShell.querySelector<HTMLElement>(`[role="tab"][data-index="${active}"]`)
      : null;
  if (selected) r.contentEl.setAttribute("aria-labelledby", selected.id);
  else r.contentEl.removeAttribute("aria-labelledby");
  r.tabsEl.setAttribute("aria-label", t("document.tab.list"));
  const activeName = tabs[active] ? nameTab(tabs[active]!) : "";
  // Il numero del riquadro, non il suo id interno (`pane-2`): è ciò che
  // distingue due riquadri per chi ascolta.
  const ordinal = layoutPanes().indexOf(r.id) + 1;
  r.root.setAttribute(
    "aria-label",
    activeName
      ? `${t("pane.named", { name: activeName })} (${ordinal})`
      : `${t("pane.empty")} (${ordinal})`,
  );
  if (focusedTab && focused && !focused.isConnected) {
    const replacement = buttons[roving];
    const control = onClose
      ? replacement?.parentElement?.querySelector<HTMLElement>(".tab-close")
      : replacement;
    (control ?? r.toolbarEl.querySelector<HTMLElement>(":scope > [data-pane-menu]"))
      ?.focus({ preventScroll: true });
  }
  drawTabOverflow(r, tabs, active);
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

/// Costruisce una tab accessibile (U21): nome breve + dirty testuale oltre
/// colore (`aria-label` "nome · Non salvato"), close "Chiudi nome" come
/// bottone vero (non span), attiva distinguibile via aria-selected, view con
/// titolo dichiarato senza fingere file.
function buildTab(r: PaneFrame, target: Tab, index: number): HTMLElement {
  const item = document.createElement("div");
  item.className = "tab-entry";
  const tab = document.createElement("button");
  tab.className = "tab";
  tab.type = "button";
  tab.id = paneTabId(r.id, index);
  tab.dataset.key = JSON.stringify(target);
  tab.dataset.index = String(index);
  tab.setAttribute("role", "tab");
  tab.setAttribute("aria-controls", panePanelId(r.id));
  const name = document.createElement("span");
  name.className = "tab-name";
  tab.append(name);
  const close = document.createElement("button");
  close.type = "button";
  close.className = "tab-close";
  close.dataset.tabId = tab.id;
  const glyph = iconEl("close");
  if (glyph) close.append(glyph);
  const remove = (): void => {
    if (!tab.isConnected) return;
    closeTab(r.id, index);
    void releaseTab(r.id, target);
  };
  close.addEventListener("mousedown", (event) => {
    // Chiudere una tab in secondo piano non deve prima attivarla, né
    // attivare quella che si sta chiudendo un istante prima di toglierla.
    // La chiusura resta al `click`: premere e trascinare fuori annulla.
    event.stopPropagation();
    event.preventDefault();
  });
  close.addEventListener("click", (event) => {
    event.stopPropagation();
    event.preventDefault();
    remove();
  });
  // Invio/Spazio sul Chiudi non devono anche attivare la tab: l'attivazione
  // resta esplicita e resta testabile senza sintesi nativa dei tasti.
  close.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.stopPropagation();
      event.preventDefault();
      close.click();
      return;
    }
    if (
      event.key === "ArrowLeft" ||
      event.key === "ArrowRight" ||
      event.key === "Home" ||
      event.key === "End"
    ) {
      event.stopPropagation();
    }
  });
  tab.addEventListener("click", () => activateTab(r.id, index));
  tab.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    openTabMenu(r, index, target, event);
  });
  tab.addEventListener("keydown", (event) => {
    if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
      event.preventDefault();
      const box = tab.getBoundingClientRect();
      openTabMenu(r, index, target, new MouseEvent("contextmenu", {
        clientX: box.left + box.width / 2, clientY: box.bottom, bubbles: true,
      }));
      return;
    }
    // Gli accordi con modificatori sono della tastiera globale: spostare la
    // tab è `shell.tab.move.*`, rimappabile e sotto il presidio dei conflitti.
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "Delete") {
      event.preventDefault();
      remove();
      return;
    }
    const next = tabIndexForKey(index, event.key, r.tabsShell.querySelectorAll(".tab").length);
    if (next !== null) {
      event.preventDefault();
      focusPaneTab(r, next);
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      tab.click();
    }
  });
  item.append(tab, close);
  wireTabDrag(r, item, index, target);
  return item;
}

/// Il contestuale di una tab (P06/F21): chiudere, tenere, dividere e dove
/// sta il file. Le appuntate non si chiudono per sbaglio: «Chiudi le altre» le
/// tiene. Spostare la scheda si fa trascinando o coi tasti: nel menu quelle
/// voci si trovano scrivendo, con le pile quando non ce n'è ancora una.
function openTabMenu(r: PaneFrame, index: number, target: Tab, at: MouseEvent): void {
  const pinned = target.pinned === true;
  const paneIds = layoutPanes().filter((id) => id !== r.id);
  const tabs = paneState(r.id)?.tabs ?? [];
  const stacks = [...new Set(tabs.map((tab) => tab.stack).filter((name): name is string => !!name))];
  const chord = (id: string): string | undefined =>
    displayBinding(allCommands().find((entry) => entry.id === id)?.binding ?? null) || undefined;
  const doc = target.k === "doc" ? target.doc : null;
  const hasRight = tabs.some((tab, i) => i > index && !tab.pinned);
  const hasUnpinned = tabs.some((tab) => !tab.pinned);
  const closeAlso: MenuItem[] = [
    ...(hasRight ? [{ label: t("tabmenu.close_also.right"), run: () => void closeRightAndRelease(r.id, index) }] : []),
    ...(hasUnpinned ? [{ label: t("tabmenu.close_also.unpinned"), run: () => void closeUnpinnedAndRelease(r.id) }] : []),
    { label: t("tabmenu.close_also.all"), run: () => void closeAllAndRelease(r.id) },
  ];
  const stackItems: MenuItem[] = [
    ...stacks.filter((name) => name !== target.stack).map((name) => ({
      label: t("tabmenu.to_stack", { stack: name }),
      run: () => {
        setTabStack(r.id, index, name);
        void synchronize();
      },
    })),
    ...(target.stack ? [{
      label: t("tabmenu.leave_stack"),
      run: () => {
        setTabStack(r.id, index, null);
        void synchronize();
      },
    }] : []),
    {
      separator: true,
      label: t("tabmenu.new_stack"),
      run: async () => {
        const name = await promptText({ title: t("tabmenu.new_stack"), label: t("tabmenu.stack_name") });
        if (name?.trim()) {
          setTabStack(r.id, index, name);
          void synchronize();
        }
      },
    },
  ];
  const moves: MenuItem[] = [
    ...(index > 0 ? [{
      label: t("tabmenu.left"),
      hint: chord("shell.tab.move.left"),
      run: () => {
        if (moveTab(r.id, index, index - 1)) void synchronize();
      },
    }] : []),
    ...(index < tabs.length - 1 ? [{
      label: t("tabmenu.right"),
      hint: chord("shell.tab.move.right"),
      run: () => {
        if (moveTab(r.id, index, index + 1)) void synchronize();
      },
    }] : []),
    // Gli stessi quattro bordi su cui si rilascia una linguetta: il gesto col
    // mouse ha il suo comando (§18.2).
    ...(!pinned && tabs.length > 1
      ? (["left", "right", "top", "bottom"] as const).map((edge) => ({
          label: t(`tabmenu.move_split.${edge}` as const),
          run: () => {
            if (splitWithTab(r.id, index, r.id, edge)) void synchronize();
          },
        }))
      : []),
    ...(!pinned ? paneIds.map((id) => ({
      label: t("tabmenu.to_pane", { pane: String(layoutPanes().indexOf(id) + 1) }),
      run: () => { if (moveTabToPane(r.id, index, id)) void synchronize(); },
    })) : []),
  ];
  showContextMenu(at, [
    {
      label: t("tabmenu.close"),
      hint: chord("shell.tab.close"),
      run: () => void closeTabAt(r.id, index),
    },
    ...(tabs.length > 1 ? [{ label: t("tabmenu.close_others"), run: () => void closeOthersAndRelease(r.id, index) }] : []),
    { label: t("tabmenu.close_also"), items: closeAlso },
    {
      separator: true,
      label: t("tabmenu.pinned"),
      choice: "checkbox",
      checked: pinned,
      run: () => {
        setPinnedTab(r.id, index, !pinned);
        void synchronize();
      },
    },
    ...(doc ? [{
      label: t("tabmenu.split_right"),
      hint: chord("shell.pane.split.right"),
      run: () => {
        const added = split(r.id, "row");
        if (added) {
          openIn(added, doc);
          void synchronize();
        }
      },
    }, ...(platformSupports("multipleWindows") ? [{
      label: t("tabmenu.new_window"),
      run: () => void import("../state/document-windows").then((windows) => windows.openCurrentInNewWindow(doc)),
    }] : [])] : []),
    // Le pile compaiono soltanto quando ce n'è una.
    ...(stacks.length > 0 ? [{ label: t("tabmenu.stacks"), items: stackItems }] : []),
    ...(doc ? [{
      separator: true,
      label: t("tabmenu.copy_path"),
      run: () => {
        void writeClipboardText(doc).then(
          () => notify(t("tabmenu.path_copied", { path: doc }), "info"),
          () => notify(t("tabmenu.copy_failed"), "guasto"),
        );
      },
    }, {
      label: t("tabmenu.reveal"),
      run: () => {
        activateTab(r.id, index);
        void synchronize().then(() => allCommands().find((entry) => entry.id === "shell.explorer.reveal")?.run?.());
      },
    }] : []),
  ], {
    header: { icon: "notes", kind: t("tabmenu.head"), name: describeTab(target).label },
    searchable: [...moves, ...(stacks.length > 0 ? [] : stackItems.slice(-1))],
  });
}

/// Il drag di una tab (P06/F21): riordino dentro il riquadro, spostamento fra
/// riquadri. Le appuntate non si trascinano via: restano dov'erano. Il gesto
/// col mouse ha gli stessi comandi del contestuale e della tastiera, che è la
/// regola del §18.2 — un gesto che vive solo in un listener non compare da
/// nessuna parte.
function wireTabDrag(r: PaneFrame, item: HTMLElement, index: number, target: Tab): void {
  if (target.pinned) return;
  item.draggable = true;
  item.addEventListener("dragstart", (e) => {
    e.dataTransfer!.effectAllowed = "move";
    e.dataTransfer!.setData("text/plain", JSON.stringify({ pane: r.id, index }));
    // Si solleva la linguetta d'origine; il fantasma resta quello del sistema.
    item.dataset.lifted = "";
  });
  item.addEventListener("dragend", () => item.removeAttribute("data-lifted"));
  item.addEventListener("dragover", (e) => {
    e.preventDefault();
    e.dataTransfer!.dropEffect = "move";
  });
  item.addEventListener("drop", (e) => {
    e.preventDefault();
    let payload: { pane: string; index: number } | null = null;
    try {
      payload = JSON.parse(e.dataTransfer?.getData("text/plain") ?? "") as { pane: string; index: number };
    } catch {
      payload = null;
    }
    if (!payload || typeof payload.pane !== "string" || typeof payload.index !== "number") return;
    if (payload.pane === r.id) {
      if (moveTab(r.id, payload.index, index)) void synchronize();
    } else if (moveTabToPane(payload.pane, payload.index, r.id)) {
      void synchronize();
    }
  });
}

/// Il nome che una linguetta mostra: quello della scheda, la pila e la vista
/// sorgente. La vista sorgente si dice a vista e al lettore di schermo: lo
/// stesso documento in due riquadri, una volta disegnato e una volta come
/// testo, darebbe due schede indistinguibili.
function tabText(target: Tab): string {
  const source = tabOverride(target) ? t("document.tab.source_view") : null;
  return nameTab(target) + (target.stack ? ` [${target.stack}]` : "") + (source ? ` · ${source}` : "");
}

/// Ridipinge etichette e selezione senza ricreare i controlli. Il nome
/// accessibile porta anche lo stato non salvato, non soltanto il colore.
///
/// `tail` è dove comincia la parte del nome che resta a vista quando la
/// linguetta è stretta (`tab-names.ts`): la testa si accorcia con l'ellissi,
/// la coda no. Senza, il nome si taglia alla fine.
function paintTab(tab: HTMLElement, target: Tab, selected: boolean, tabStop: boolean, shortcuts: string, tail: number | null): void {
  const described = describeTab(target);
  tab.classList.toggle("dirty", described.dirty);
  tab.classList.toggle("tab-view", described.kind === "view");
  tab.classList.toggle("tab-pinned", target.pinned === true);
  tab.setAttribute("aria-selected", String(selected));
  tab.tabIndex = tabStop ? 0 : -1;
  const source = tabOverride(target) ? t("document.tab.source_view") : null;
  const name = tab.querySelector<HTMLElement>(".tab-name")!;
  const text = tabText(target);
  const head = document.createElement("span");
  head.className = "tab-name-head";
  head.textContent = tail === null ? text : text.slice(0, tail);
  name.replaceChildren(head);
  if (tail !== null) {
    const end = document.createElement("span");
    end.className = "tab-name-tail";
    end.textContent = text.slice(tail);
    name.append(end);
  }
  // Il formato lo dice la linguetta, non la testata: ogni documento porta in
  // testa la figura del suo formato, anche la nota. Una nota con `icon:` nel
  // frontmatter porta invece la sua icona (K9), che dice di più.
  const kind = target.k === "doc" ? formatKindOf(target.doc) : null;
  // Un'emoji, o una figura del set (`page-mark.ts`) che sta dove sta la figura
  // del formato e ne prende la misura e il colore; un `fub:` che questa
  // versione non conosce vale come nessuna icona, e torna la figura del formato.
  const written = target.k === "doc" && (kind === "note" || kind === null) ? pageIcon(target.doc) : null;
  const pageMark = readPageMark(written);
  const format = pageMark?.kind === "figure" ? iconEl(pageMark.name) : kind && !pageMark ? iconEl(FORMAT_ICON[kind]) : null;
  if (format) {
    format.classList.add("tab-format");
    name.prepend(format);
  }
  if (pageMark?.kind === "text") {
    const mark = document.createElement("span");
    mark.className = "tab-page-icon";
    mark.setAttribute("aria-hidden", "true");
    mark.textContent = pageMark.text;
    name.prepend(mark);
  }
  const pin = target.pinned ? iconEl("pin") : null;
  if (pin) {
    pin.classList.add("tab-pin");
    name.prepend(pin);
  }
  setTooltip(tab, (target.k === "doc" ? target.doc : described.label) + (source ? ` · ${source}` : ""));
  // Si ridipinge a ogni giro: segue gli accordi riconfigurati.
  tab.setAttribute("aria-keyshortcuts", shortcuts);
  tab.setAttribute(
    "aria-label",
    (target.pinned ? `${t("tabmenu.pinned")} · ` : "") + (described.dirty ? `${described.label} · ${t("save.unsaved")}` : described.label) + (kind && kind !== "note" ? ` · ${formatNameOf(kind)}` : "") + (source ? ` · ${source}` : "") + (target.stack ? ` · ${t("tabmenu.stack", { stack: target.stack })}` : ""),
  );
  const close = tab.parentElement!.querySelector<HTMLElement>(".tab-close")!;
  close.tabIndex = tab.tabIndex;
  const closeLabel = t("document.tab.close", { doc: described.label });
  close.setAttribute("aria-label", closeLabel);
  setTooltip(close, closeLabel);
}

/// I comandi che agiscono sulla tab col fuoco, oltre ai due tasti della striscia.
const TAB_COMMANDS = ["shell.tab.move.left", "shell.tab.move.right", "shell.tab.move.pane.previous", "shell.tab.move.pane.next"];

function tabShortcuts(): string {
  const bound = allCommands().filter((entry) => TAB_COMMANDS.includes(entry.id));
  return ["Delete", "Shift+F10", ...bound.map((entry) => ariaBinding(entry.binding)).filter(Boolean)].join(" ");
}

/// L'elenco resta fuori dalla tablist e non viene ricreato a ogni ridisegno.
///
/// La linguetta scelta si porta in vista al fotogramma dopo, non qui:
/// `scrollIntoView` chiede al motore stile e layout aggiornati, e qui si è a
/// metà di un cambio di scheda, con la superficie vecchia smontata e la nuova
/// ancora da montare. Nel fotogramma il layout si fa una volta, ed è lo stesso
/// che l'editor appena montato misura; più disegni nello stesso fotogramma
/// fanno uno scorrimento solo, verso l'ultima scheda scelta.
function drawTabOverflow(r: PaneFrame, tabs: Tab[], active: number): void {
  r.tabMenuEl.hidden = tabs.length <= 1;
  r.tabMenuEl.setAttribute("aria-label", t("document.tab.list"));
  setTooltip(r.tabMenuEl, t("document.tab.list"));
  r.tabRevealIndex = active;
  if (r.tabRevealFrame !== null) return;
  r.tabRevealFrame = requestAnimationFrame(() => {
    r.tabRevealFrame = null;
    revealSelectedTab(r);
  });
}

/// Porta in vista la linguetta col fuoco, o se il fuoco è altrove quella attiva.
function revealSelectedTab(r: PaneFrame): void {
  if (!r.tabsShell.isConnected || r.tabsShell.hidden) return;
  const focused = document.activeElement;
  const selected = focused instanceof HTMLElement && r.tabsShell.contains(focused)
    ? focused
    : r.tabsShell.querySelectorAll<HTMLElement>(".tab")[r.tabRevealIndex];
  selected?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
}

/// Toolbar per-riquadro (U23-U26): percorso contestuale + modi dichiarati
/// dalla superficie + menu con azioni esistenti. Usa percorso focus/mode
/// esistente, mai seconda verità; una sola modalità = nessun segmentato (U24);
/// mai ricreare EditorView (solo chrome, superficie intatta).

/// Il percorso nella testata, a briciole. Per un documento: la figura della
/// cartella e il nome del vault, poi le cartelle, poi il nome in
/// `span.crumb-name`. Il vault e ogni cartella sono pezzi a sé (`data-folder`
/// col percorso intero, `""` per il vault), così si possono premere; fra un
/// pezzo e l'altro c'è un segno (`span.crumb-sep`, nascosto al lettore di
/// schermo), non una «/» scritta. Una vista resta il suo nome, in testo.
///
/// Si riscrive soltanto quando il percorso o il nome del vault cambiano.
function drawCrumbs(crumbs: HTMLElement, path: string, doc: boolean): void {
  const vault = state.vaultName;
  if (!doc) {
    if (crumbs.dataset.path === undefined && crumbs.textContent === path) return;
    delete crumbs.dataset.path;
    delete crumbs.dataset.vault;
    crumbs.textContent = path;
    return;
  }
  if (crumbs.dataset.path === path && crumbs.dataset.vault === vault && crumbs.querySelector(":scope > .crumb-name")) return;
  crumbs.dataset.path = path;
  crumbs.dataset.vault = vault;
  const separator = (): HTMLElement => {
    const sep = document.createElement("span");
    sep.className = "crumb-sep";
    sep.setAttribute("aria-hidden", "true");
    sep.textContent = "/";
    return sep;
  };
  const pieces: Node[] = [];
  const figure = iconEl("folder");
  if (figure) pieces.push(figure);
  // Un vault senza nome (nessuno aperto, il banco senza radice) non ha la sua
  // briciola: il percorso parte dalle cartelle.
  if (vault) {
    const root = document.createElement("span");
    root.dataset.folder = "";
    root.textContent = vault;
    pieces.push(root, separator());
  }
  const parts = path.split("/");
  parts.forEach((part, i) => {
    if (i === parts.length - 1) {
      const name = document.createElement("span");
      name.className = "crumb-name";
      // La nota è la casa e si chiama senza «.md», come nella sua linguetta;
      // ogni altro file tiene l'estensione, che dice il formato.
      name.textContent = formatKindOf(path) === "note" ? docTitle(part) : part;
      pieces.push(name);
      return;
    }
    const folder = document.createElement("span");
    folder.dataset.folder = parts.slice(0, i + 1).join("/");
    folder.textContent = part;
    pieces.push(folder, separator());
  });
  crumbs.replaceChildren(...pieces);
}

/// «…» è una figura, non tre caratteri: `more` del set di serie. Se un set
/// ridotto non l'avesse, restano i tre punti scritti.
function drawPaneMenuGlyph(menu: HTMLElement): void {
  if (menu.querySelector(":scope > svg")) return;
  const glyph = iconEl("more");
  if (glyph) menu.replaceChildren(glyph);
  else if (menu.textContent !== "…") menu.textContent = "…";
}
function drawToolbar(r: Pane): void {
  const bar = frameOf(r).toolbarEl;
  if (!bar.firstElementChild) {
    // Indietro e avanti nella cronologia del riquadro: i comandi ci sono, qui
    // diventano visibili.
    const nav = document.createElement("span");
    nav.className = "pane-nav";
    for (const [direction, glyph] of [["back", "←"], ["forward", "→"]] as const) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.nav = direction;
      button.textContent = glyph;
      button.addEventListener("click", () => {
        focusPane(r.id);
        if (direction === "back") paneBack();
        else paneForward();
      });
      nav.append(button);
    }
    const crumbs = document.createElement("span");
    crumbs.className = "muted";
    // Una cartella del percorso si preme col puntatore e si apre nell'esplora;
    // il resto del titolo è della rinomina (`title-rename.ts`).
    crumbs.addEventListener("click", (event) => {
      const folder = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-folder]") : null;
      if (!folder || event.detail === 0 || folder.dataset.folder === undefined) return;
      emit("reveal-folder", folder.dataset.folder);
    });
    // Il posto dello stato del documento (salvataggio, statistiche): lo
    // occupa soltanto il riquadro col fuoco, vedi `hostPaneStatus`.
    const status = document.createElement("span");
    status.className = "pane-status-slot";
    // I segmenti delle modalità restano nel DOM, ma la cornice non li mostra:
    // la modalità si sceglie dalla banda, o dal tondo del telefono
    // (`modeCurrent`, fuori dalla testata).
    const group = document.createElement("span");
    group.className = "segmented";
    group.setAttribute("role", "group");
    const menu = document.createElement("button");
    menu.type = "button";
    menu.dataset.paneMenu = "";
    menu.setAttribute("aria-haspopup", "menu");
    menu.addEventListener("click", (event) => openPaneMenu(r, event));
    // Il formato non sta qui: lo dice la linguetta, con la sua figura.
    bar.append(nav, crumbs, frameOf(r).standing.element, status, group, menu);
  }
  const nav = bar.querySelector<HTMLElement>(":scope > .pane-nav")!;
  const crumbs = bar.querySelector<HTMLElement>(":scope > .muted")!;
  const status = bar.querySelector<HTMLElement>(":scope > .pane-status-slot")!;
  const group = bar.querySelector<HTMLElement>(":scope > .segmented")!;
  const current = frameOf(r).modeCurrent;
  const menu = bar.querySelector<HTMLElement>(":scope > [data-pane-menu]")!;
  const history = paneState(r.id)?.history;
  for (const button of nav.querySelectorAll<HTMLButtonElement>("button")) {
    const back = button.dataset.nav === "back";
    const label = t(back ? "commands.pane.back" : "commands.pane.forward");
    button.setAttribute("aria-label", label);
    setTooltip(button, label);
    button.disabled = back ? !history?.past.length : !history?.future.length;
  }
  if (r.id === layout.focus) hostPaneStatus(status);
  const tab = activeTab(r.id);
  // Senza una tab non c'è documento di cui dire lo stato né una strada da
  // ripercorrere a vista: restano il menu del riquadro e lo stato vuoto.
  status.hidden = tab?.k !== "doc";
  nav.hidden = !tab;
  const path = tab?.k === "doc" ? tab.doc : tab?.k === "view" ? nameTab(tab) : "";
  drawCrumbs(crumbs, path, tab?.k === "doc");
  setTooltip(crumbs, path);
  // Si scrive tutto, in parte o per niente: lo dice il documento.
  frameOf(r).standing.follow(tab?.k === "doc" ? r.surface?.standing ?? null : null);
  group.setAttribute("aria-label", t("document.toolbar.modes"));
  drawPaneMenuGlyph(menu);
  menu.setAttribute("aria-label", t("document.pane.menu"));
  setTooltip(menu, t("document.pane.menu"));
  const modes = r.surface && r.surface.modes.length > 1 ? r.surface.modes : [];
  const active = selectedMode(r);
  group.hidden = modes.length <= 1;
  current.hidden = group.hidden;
  drawModeCurrent(current, active);
  while (group.children.length > modes.length) group.lastElementChild!.remove();
  modes.forEach((mode, index) => {
    let button = group.children[index] as HTMLButtonElement | undefined;
    if (!button) {
      const control = document.createElement("button");
      control.type = "button";
      control.className = "segmented-option";
      control.addEventListener("click", () => {
        focusPane(r.id);
        void setMode(control.dataset.mode!);
      });
      group.append(control);
      button = control;
    }
    button.dataset.mode = mode.id;
    button.textContent = mode.label();
    button.setAttribute("aria-pressed", String(active?.id === mode.id));
  });
  // La barra segue la superficie e la sua modalità: si ridisegna qui, dove
  // entrambe sono appena state decise.
  frameOf(r).formatBar.update(state.commandSpecs);
  frameOf(r).selectionBubble.update(state.commandSpecs);
}

/// Il bottone della modalità accesa, che apre la scelta. Il menu è quello di
/// tutti (`state/mode-menu.ts`): stesso ordine, stesse icone, le scorciatoie
/// della persona. Sta nel foglio, subito dopo la barra di formato, e non nella
/// testata, che taglia ciò che sporge: sul telefono è il tondo all'angolo
/// basso della carta.
function createModeCurrent(id: string): HTMLButtonElement {
  const current = document.createElement("button");
  current.type = "button";
  current.className = "pane-mode-current";
  current.setAttribute("aria-haspopup", "menu");
  current.setAttribute("aria-expanded", "false");
  current.hidden = true;
  current.addEventListener("click", () => openModeMenu(current, id));
  return current;
}

/// Il bottone della modalità accesa: la sua figura e il suo nome. La figura
/// si riscrive solo quando cambia, il nome a ogni giro (la lingua può essere
/// cambiata nel frattempo).
function drawModeCurrent(current: HTMLButtonElement, active: SurfaceMode | undefined): void {
  const figure = active ? modeIcon(active) : "";
  if (current.dataset.icon !== figure || !current.querySelector(":scope > .pane-mode-name")) {
    const name = document.createElement("span");
    name.className = "pane-mode-name";
    const glyph = figure ? iconEl(figure) : null;
    current.replaceChildren(...(glyph ? [glyph] : []), name);
    current.dataset.icon = figure;
  }
  const label = active?.label() ?? "";
  current.querySelector(":scope > .pane-mode-name")!.textContent = label;
  current.setAttribute("aria-label", t("document.toolbar.mode_current", { mode: label }));
  setTooltip(current, label);
}

/// Porta lo stato del documento a fuoco — `#pane-status`: il salvataggio e
/// le view della superficie di stato — nella toolbar del riquadro col fuoco.
/// È un gruppo solo e si sposta, non si copia: i suoi proprietari
/// (`drawSave`, `ui/views.ts`) continuano a scrivere sugli stessi nodi.
function hostPaneStatus(slot: HTMLElement): void {
  const group = paneStatusEl ??= document.getElementById("pane-status");
  if (!group) return;
  if (group.parentElement !== slot) slot.append(group);
  group.hidden = false;
}

/// Menu riquadro con sole azioni esistenti (U25): dividere, la sorgente,
/// esportare e stampare, presentare e registrare, e in fondo le due chiusure,
/// dove la mano le cerca. Registratore, slide e stampa seguono le capacità
/// che la superficie montata dichiara.
function openPaneMenu(r: Pane, event: MouseEvent): void {
  // La stampa, le slide e il registratore arrivano con un `import()`: si
  // chiedono adesso, e quando se ne sceglie uno il codice c'è già.
  loadPaneTools();
  const command = (id: string): CommandEntry | undefined => allCommands().find((entry) => entry.id === id);
  const chord = (id: string): string | undefined => displayBinding(command(id)?.binding ?? null) || undefined;
  const runCommand = (id: string): void => {
    focusPane(r.id);
    void command(id)?.run?.();
  };
  const offered = (id: string, label: string): MenuItem[] =>
    command(id) ? [{ label, hint: chord(id), run: () => runCommand(id) }] : [];
  const doc = activeDoc(r.id);
  const surface = r.surface;
  // Sul telefono la testata non mostra «Si scrive» (`mobile.css`) e la banda
  // non c'è: lo dice la prima voce di «…», che apre la stessa spiegazione del
  // chip, accanto a «…». Gli altri stati restano nel chip, dove si vedono. La
  // condizione è la stessa della regola, la shell del telefono.
  const standing = doc ? surface?.standing?.current() ?? null : null;
  const menuButton = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
  const writes: MenuItem[] = standing?.kind === "writes" && menuButton && activeShell().id === "mobile"
    ? [{ label: standing.text, run: () => frameOf(r).standing.openFrom(menuButton) }]
    : [];
  // La vista sorgente si chiede a **questo** riquadro, non a quello col fuoco
  // come farebbe `available`: il menu si apre anche su un riquadro accanto.
  const sourceView = offeredSourceView(r);
  const sourceShown = tabOverride(activeTab(r.id)) !== null;
  const markdownNote = surface?.family === "text" && surface.profile === "markdown";
  const exports: MenuItem[] = [
    ...offeredExports(r).map((format) => ({
      label: t("pane.menu.export_as", { what: format.label() }),
      run: () => {
        focusPane(r.id);
        if (r.shown?.k === "doc") void runExport(r.shown.doc, format);
      },
    })),
    // Il PDF di una nota Markdown è lo spazio «Esporta in PDF», con le pagine
    // vere: «PDF…» lo apre, al posto del vecchio PDF di solo testo.
    ...(doc && markdownNote && surface?.printable && offeredExports(r).length > 0 ? [{
      label: t("pane.menu.export_as", { what: t("markdown.export.pdf") }),
      run: () => void presentExport(r, doc),
    }] : []),
    ...(exportWindow(r) ? [{
      label: t("pane.menu.export_other"),
      run: () => {
        focusPane(r.id);
        void chooseExport(r.id);
      },
    }] : []),
  ];
  // Le scelte di Scrittura, sulle note: per prima i blocchi (`editor.blocks`),
  // la stessa chiave delle Impostazioni, che cambia senza riaprire la nota.
  const blocksOn = blocksPreferred();
  // Poi la concentrazione: il comando della shell, lo stesso del menu Vista e
  // di Ctrl O. La macchina da scrivere del prototipo non entra: il menu sta
  // nel bilancio di nove voci (le prove `shell-*.e2e.test.ts`), e la preferenza
  // `editor.typewriter` sta nelle Impostazioni › Editor.
  const focusCommand = command("shell.focus.toggle");
  const writingRest: MenuItem[] = [
    ...(focusCommand ? [{
      label: t("pane.menu.focus"),
      description: t("pane.menu.focus.desc"),
      hint: chord("shell.focus.toggle"),
      icon: "eye",
      group: t("pane.menu.writing"),
      run: () => runCommand("shell.focus.toggle"),
    }] : []),
  ];
  const writing: MenuItem[] = doc && markdownNote ? [{
    label: t("pane.menu.blocks"),
    description: t(blocksOn ? "pane.menu.blocks.on" : "pane.menu.blocks.off", { chord: displayBinding("Mod-a") }),
    icon: "blocks",
    group: t("pane.menu.writing"),
    choice: "checkbox",
    checked: blocksOn,
    run: () => {
      void setBlocksPreference(!blocksOn).then(
        () => notify(t(blocksOn ? "pane.menu.blocks.turned_off" : "pane.menu.blocks.turned_on", { chord: displayBinding("Mod-a") }), "info"),
        (error: unknown) => notify(t("pane.menu.blocks.failed", { reason: errorText(error) }), "guasto"),
      );
    },
  }, ...writingRest] : [];
  const items: MenuItem[] = [
    ...writing,
    ...offered("shell.pane.split.right", t("pane.menu.split_right")),
    ...offered("shell.pane.split.down", t("pane.menu.split_down")),
    ...(sourceView ? [{
      label: t("pane.menu.source_side"),
      run: () => {
        focusPane(r.id);
        void openSourceViewBeside(r.id);
      },
    }] : []),
    ...(exports.length > 0 ? [{ separator: true, label: t("pane.menu.export"), items: exports }] : []),
    // Una nota Markdown si stampa dallo spazio «Esporta in PDF», che ha le
    // pagine vere e «Stampa…»: la voce ne prende il posto, e il menu resta
    // nel bilancio di nove voci. Le altre superfici stampabili (la tela)
    // tengono «Stampa».
    ...(doc && surface?.printable ? [markdownNote
      ? { separator: exports.length === 0, label: t("pane.export_pdf"), run: () => void presentExport(r, doc) }
      : { separator: exports.length === 0, label: t("pane.print"), run: () => void presentPrint(r, doc) }] : []),
    ...(doc && surface?.mountPresentation ? [{ label: t("pane.slides"), run: () => presentSlides(r, doc) }] : []),
    ...(doc && surface?.insertReferences ? [{
      label: t(r.disposeRecorder ? "pane.recorder.close" : "pane.recorder.open"),
      run: () => void toggleRecorder(r, doc),
    }] : []),
    ...offered("shell.tab.close", t("pane.menu.close_tab")).map((item) => ({ ...item, separator: true })),
    ...offered("shell.pane.close", t("pane.menu.close_pane")),
  ];
  // «Si scrive» sta da sé, in cima: una riga lo separa dai gesti del riquadro.
  if (writes.length > 0 && items[0]) items[0] = { ...items[0], separator: true };
  showContextMenu(menuButton ?? event, [...writes, ...items], { pointer: event.detail > 0,
    header: { icon: "layout-dashboard", kind: t("pane.menu.head") },
    search: true,
    searchable: sourceView || sourceShown ? [{
      label: t(sourceShown ? "commands.doc.source.close" : "commands.doc.source.open"),
      run: () => {
        focusPane(r.id);
        void showSourceView(r.id, sourceShown ? null : sourceView);
      },
    }] : [],
  });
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
  box.replaceChildren();
  if (!doc || documentSessions.saveState(doc) !== "conflitto") {
    if (doc) deferredConflicts.delete(doc);
    box.hidden = true;
    box.removeAttribute("role");
    return;
  }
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
              label: t("document.recreate"),
              run: () => {
                clearRemovedNotice(pane);
                void recreate().then(() => openRecreated(removed.doc));
              },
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
    lines.push({
      id: "save_failed",
      tone: "danger",
      text: t("notice.save_failed", { doc: name }),
      actions: [{
        label: t("app.retry"),
        run: () => void allCommands().find((entry) => entry.id === "shell.doc.save")?.run?.(),
      }],
    });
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
  const signature = lines.map((line) => `${line.id}:${line.text}`).join("\n");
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
  const state = doc ? documentSessions.saveState(doc) : null;
  if (!state) {
    el.textContent = "";
    delete el.dataset.state;
    return;
  }
  el.dataset.state = state;
  el.textContent = t(saveStateKey(state));
}
