// La vista dei riquadri (`panels/document.ts`): la testata del riquadro
// (navigazione, percorso a briciole, stato, modalità) e il suo menu «…».

import { isFolderPage } from "../rules/mirrored";
import { graphModeSummary, modeIcon, modeMenuItems, openModeMenu, type ModeSummary } from "../state/mode-menu";
import type { SurfaceMode } from "../editors/core/registry";
import { formatKindOf, formatTagOf } from "../ui/format-kind";
import { iconEl, registerIcon } from "../ui/icons";
import { emit, state } from "../state/store";
import { documentSessions } from "../state/document-session";
import { graphCountText, paneStatsItems } from "./pane-stats";
import { canSplit } from "../state/layout-limits";
import {
  activeDoc,
  focusPane,
  layout,
  pane as paneState,
  activeTab,
  tabOverride,
} from "../state/layout";
import { showContextMenu, type MenuItem } from "../ui/menu";
import { allCommands, displayBinding, type CommandEntry } from "../ui/commands";
import { notify } from "../ui/notify";
import { revealSidePanel } from "../ui/side-panels";
import { t } from "../i18n/strings";
import { setTooltip } from "../ui/tooltip";
import { notePaneItems, pageZoomFitItems } from "./pane-menu";
import { openTabSwitcher } from "../shells/scrittoio/tab-switcher/tab-switcher";
import { openEntries } from "../state/open-order";
import { pickMoveFolders } from "./explorer-rows";
import { openTitleRename, titleRenameOffered } from "../state/title-rename";
import {
  chooseExport,
  copyNoteLinks,
  docTitle,
  exportWindow,
  loadPaneTools,
  nameTab,
  offeredExports,
  offeredSourceView,
  openSourceViewBeside,
  paneBack,
  paneForward,
  presentExport,
  presentPrint,
  presentSlides,
  readingBesideWriting,
  runExport,
  selectedMode,
  setMode,
  showSourceView,
  toggleRecorder,
  type Pane,
} from "../state/document-controller";
import { frameOf, resolvePaneStatusEl } from "./document-frames";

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
  // La pagina di una cartella (`X/_index.md`) è la cartella stessa: il
  // percorso finisce sulla cartella, senza il nome interno del file.
  const page = isFolderPage(path);
  const parts = (page ? path.slice(0, path.lastIndexOf("/")) : path).split("/");
  parts.forEach((part, i) => {
    if (i === parts.length - 1) {
      const name = document.createElement("span");
      name.className = "crumb-name";
      // La nota è la casa e si chiama senza «.md», come nella sua linguetta;
      // ogni altro file tiene l'estensione, che dice il formato.
      name.textContent = page || formatKindOf(path) !== "note" ? part : docTitle(part);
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

let splitRegistered = false;
function ensureSplitIcon(): void {
  if (splitRegistered) return;
  splitRegistered = true;
  try {
    registerIcon("split", ["M7.5 4.5h9a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3h-9a3 3 0 0 1-3-3v-9a3 3 0 0 1 3-3z", "M12 4.5v15"]);
  } catch {
    // Già registrata o modulo delle icone sostituito in un test.
  }
}

/// Sigla e attributo `data-f` del chip di formato nella testata nuova
/// (`PLAN-ui/src/panes.js` 76–77). Per formati sconosciuti il chip resta grigio.
function formatChipOf(path: string): { label: string; key: string } | null {
  const lower = path.toLowerCase();
  if (lower.endsWith(".excalidraw.md")) return { label: "EX", key: "ex" };
  const base = path.split("#")[0]!.split("/").pop() ?? "";
  const dot = base.lastIndexOf(".");
  const ext = dot > 0 ? base.slice(dot + 1).toLowerCase() : "";
  if (ext === "md" || ext === "markdown") return { label: "MD", key: "md" };
  if (ext === "pdf") return { label: "PDF", key: "pdf" };
  if (ext === "svg") return { label: "SVG", key: "svg" };
  if (ext === "docx") return { label: "DOCX", key: "docx" };
  if (ext === "xlsx") return { label: "XLSX", key: "xlsx" };
  if (ext === "base") return { label: "BASE", key: "base" };
  if (ext === "canvas") return { label: "CANVAS", key: "canvas" };
  if (ext === "jpg" || ext === "jpeg") return { label: "JPG", key: "jpg" };
  if (ext === "png") return { label: "PNG", key: "png" };
  if (ext === "heic") return { label: "HEIC", key: "heic" };
  const tag = formatTagOf(path);
  if (tag) return { label: tag, key: ext || tag.toLowerCase() };
  if (ext) return { label: ext.toUpperCase(), key: ext };
  return null;
}

function drawButtonGlyph(button: HTMLElement, name: string, fallback: string): void {
  if (button.querySelector(":scope > svg")) return;
  const glyph = iconEl(name);
  if (glyph) button.replaceChildren(glyph);
  else if (button.textContent !== fallback) button.textContent = fallback;
}

function runShellCommand(paneId: string, commandId: string): void {
  focusPane(paneId);
  void allCommands().find((entry) => entry.id === commandId)?.run?.();
}

/// La testata a riga unica sul computer (`PLAN-ui/src/panes.js` 13, 82):
/// formato, cartella, nome, numerino, spazio di presa e comandi del riquadro.
function drawPaneHead(r: Pane, bar: HTMLElement): void {
  ensureSplitIcon();
  if (!bar.firstElementChild) {
    const left = document.createElement("div");
    left.className = "ph-l";
    const docBox = document.createElement("div");
    docBox.className = "ph-doc";
    docBox.dataset.act = "switch";
    docBox.addEventListener("click", (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest(".ph-dir, input, .sheet-title-edit")) return;
      if (event.detail > 1 || openEntries().length < 2) return;
      openTabSwitcher({ paneId: r.id });
    });
    const fmt = document.createElement("span");
    fmt.className = "ph-fmt";
    const dir = document.createElement("span");
    dir.className = "ph-dir";
    dir.addEventListener("click", (event) => {
      if (event.detail === 0 || dir.dataset.folder === undefined) return;
      emit("reveal-folder", dir.dataset.folder);
    });
    const name = document.createElement("span");
    name.className = "ph-name";
    const dirty = document.createElement("i");
    dirty.className = "ph-dirty";
    dirty.setAttribute("aria-hidden", "true");
    docBox.append(fmt, dir, name, dirty);

    const count = document.createElement("button");
    count.type = "button";
    count.className = "ph-count";
    count.dataset.act = "pills";
    count.setAttribute("aria-expanded", "false");

    const tablist = document.createElement("span");
    tablist.className = "sr-only ph-tablist";
    tablist.setAttribute("role", "tablist");

    const tabs = document.createElement("div");
    tabs.className = "ph-tabs";

    left.append(docBox, frameOf(r).standing.element, count, tablist, tabs);

    const grab = document.createElement("span");
    grab.className = "grow ph-grab";

    const right = document.createElement("div");
    right.className = "ph-r";

    const status = document.createElement("span");
    status.className = "pane-status-slot";

    const group = document.createElement("span");
    group.className = "segmented";
    group.setAttribute("role", "group");
    group.hidden = true;

    const modeBtn = createModeButton(r);

    const splitBtn = document.createElement("button");
    splitBtn.type = "button";
    splitBtn.className = "titlebar-btn";
    splitBtn.dataset.act = "split";
    splitBtn.addEventListener("click", (event) => {
      runShellCommand(r.id, event.shiftKey ? "shell.pane.split.down" : "shell.pane.split.right");
    });

    const menuBtn = document.createElement("button");
    menuBtn.type = "button";
    menuBtn.className = "titlebar-btn";
    menuBtn.dataset.act = "pane-menu";
    menuBtn.dataset.paneMenu = "";
    menuBtn.setAttribute("aria-haspopup", "menu");
    menuBtn.addEventListener("pointerdown", notePressFocus);
    menuBtn.addEventListener("click", (event) => openPaneMenu(r, event));

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "titlebar-btn";
    closeBtn.dataset.act = "pane-close";
    closeBtn.addEventListener("click", () => {
      const many = Object.keys(layout.panes).length > 1;
      runShellCommand(r.id, many ? "shell.pane.close" : "shell.tab.close");
    });

    right.append(status, group, modeBtn, splitBtn, menuBtn, closeBtn);
    bar.append(left, grab, right);
  }

  const docBox = bar.querySelector<HTMLElement>(".ph-doc")!;
  const fmtEl = bar.querySelector<HTMLElement>(".ph-fmt")!;
  const dirEl = bar.querySelector<HTMLElement>(".ph-dir")!;
  const nameEl = bar.querySelector<HTMLElement>(".ph-name")!;
  const countBtn = bar.querySelector<HTMLButtonElement>(".ph-count")!;
  const status = bar.querySelector<HTMLElement>(".pane-status-slot")!;
  const group = bar.querySelector<HTMLElement>(".segmented")!;
  const modeBtn = bar.querySelector<HTMLButtonElement>(".mode-btn")!;
  const splitBtn = bar.querySelector<HTMLButtonElement>('[data-act="split"]')!;
  const menuBtn = bar.querySelector<HTMLButtonElement>("[data-pane-menu]")!;
  const closeBtn = bar.querySelector<HTMLButtonElement>('[data-act="pane-close"]')!;

  if (r.id === layout.focus) hostPaneStatus(status);
  const tab = activeTab(r.id);
  status.hidden = tab?.k !== "doc";

  if (tab?.k === "doc") {
    const path = tab.doc;
    const chip = formatChipOf(path);
    if (chip) {
      const existing = fmtEl.querySelector<HTMLElement>(".ph-chip");
      if (existing && existing.dataset.f === chip.key && existing.textContent === chip.label) {
        // invariato
      } else {
        const i = document.createElement("i");
        i.className = "ph-chip";
        i.dataset.f = chip.key;
        i.textContent = chip.label;
        fmtEl.replaceChildren(i);
      }
    } else {
      fmtEl.replaceChildren();
    }
    const page = isFolderPage(path);
    const parts = (page ? path.slice(0, path.lastIndexOf("/")) : path).split("/");
    const base = parts[parts.length - 1] ?? "";
    const parent = parts.length > 1 ? parts[parts.length - 2] ?? "" : "";
    const parentPath = parts.length > 1 ? parts.slice(0, -1).join("/") : "";
    const title = page || formatKindOf(path) !== "note" ? base : docTitle(base);
    if (dirEl.textContent !== parent) dirEl.textContent = parent;
    if (parent) dirEl.dataset.folder = parentPath;
    else delete dirEl.dataset.folder;
    if (nameEl.textContent !== title) nameEl.textContent = title;
    nameEl.dataset.path = path;
    setTooltip(docBox, path);
    markSaving(bar, path);
  } else if (tab?.k === "view" || tab?.k === "shell") {
    fmtEl.replaceChildren();
    dirEl.textContent = "";
    delete dirEl.dataset.folder;
    const title = nameTab(tab);
    if (nameEl.textContent !== title) nameEl.textContent = title;
    delete nameEl.dataset.path;
    setTooltip(docBox, title);
    for (const mark of ["data-dirty", "data-conflict", "data-fail"]) bar.removeAttribute(mark);
  } else {
    fmtEl.replaceChildren();
    dirEl.textContent = "";
    delete dirEl.dataset.folder;
    nameEl.textContent = "";
    delete nameEl.dataset.path;
    setTooltip(docBox, "");
    for (const mark of ["data-dirty", "data-conflict", "data-fail"]) bar.removeAttribute(mark);
  }

  const count = paneState(r.id)?.tabs.length ?? 0;
  countBtn.textContent = String(count);
  countBtn.hidden = count <= 1;
  countBtn.setAttribute("aria-label", t("finestra.head.count_label", { count: String(count) }));

  frameOf(r).standing.follow(tab?.k === "doc" ? r.surface?.standing ?? null : null);

  const modes = r.surface && r.surface.modes.length > 1 ? r.surface.modes : [];
  const active = selectedMode(r);
  group.setAttribute("aria-label", t("document.toolbar.modes"));
  group.hidden = true;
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
  drawModeFigure(modeBtn, r, modes, active);

  drawButtonGlyph(splitBtn, "split", "⊞");
  splitBtn.disabled = !canSplit(layout);
  splitBtn.setAttribute("aria-label", t("finestra.head.split"));
  setTooltip(splitBtn, t("finestra.head.split_tip"));

  drawPaneMenuGlyph(menuBtn);
  menuBtn.setAttribute("aria-label", t("finestra.head.menu"));
  setTooltip(menuBtn, t("finestra.head.menu"));

  const many = Object.keys(layout.panes).length > 1;
  drawButtonGlyph(closeBtn, "close", "×");
  closeBtn.disabled = !many && !tab;
  const closeLabel = t(many ? "finestra.head.close_pane" : "finestra.head.close_file");
  closeBtn.setAttribute("aria-label", closeLabel);
  setTooltip(closeBtn, closeLabel);

  frameOf(r).formatBar.update(state.commandSpecs);
  frameOf(r).selectionBubble.update(state.commandSpecs);
}

/// La figura della modalità in alto a destra del foglio (prototipo,
/// `sheet.js` 190–224), sul computer come sul telefono: apre il menu di tutti
/// (`state/mode-menu.ts`).
function createModeButton(r: Pane): HTMLButtonElement {
  const modeBtn = document.createElement("button");
  modeBtn.type = "button";
  modeBtn.className = "titlebar-btn mode-btn";
  modeBtn.dataset.act = "mode";
  modeBtn.setAttribute("aria-haspopup", "menu");
  modeBtn.setAttribute("aria-expanded", "false");
  modeBtn.hidden = true;
  // Chiuso il menu il fuoco torna sulla figura, come nel prototipo
  // (`sheet.js` 220–224): da tastiera si resta dove si era.
  const openModes = (pointer = false): void =>
    openModeMenu(modeBtn, r.id, {
      pointer,
      onClose: () => {
        if (modeBtn.isConnected && !modeBtn.hidden && document.activeElement === document.body) {
          modeBtn.focus({ preventScroll: true });
        }
      },
    });
  modeBtn.addEventListener("click", (event) => openModes(event.detail > 0));
  // ↓ apre il menu che scende dalla figura, come un bottone di menu.
  modeBtn.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowDown" || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    openModes();
  });
  return modeBtn;
}

/// Disegna la figura della modalità nella testata: nascosta senza modalità da
/// scegliere; il nome e la scorciatoia della modalità corrente li dicono il
/// nome per chi ascolta e il suggerimento.
function drawModeFigure(
  button: HTMLButtonElement,
  r: Pane,
  modes: readonly SurfaceMode[],
  active: SurfaceMode | undefined,
): void {
  // Una versione di prima si legge soltanto (prototipo, `sheet.js` 216–218):
  // la figura dice la modalità di lettura del documento, se ne ha una, e si
  // spegne. Si cerca per ruolo (`contextMode`), non per come si disegna: nel
  // docx, nel PDF e nel foglio di calcolo la lettura è anch'essa una superficie.
  const previewing = r.root.classList.contains("is-version-preview");
  const shown = previewing ? modes.find((mode) => mode.contextMode === "reading") ?? active : active;
  // Quella del documento, o quella del grafo, che non ha una superficie ma ha
  // le sue due modalità.
  const summary: ModeSummary | null =
    modes.length > 1 && shown
      ? { icon: modeIcon(shown), label: shown.label() }
      : !r.surface
        ? graphModeSummary(r.id)
        : null;
  button.hidden = summary === null;
  button.disabled = previewing;
  if (!summary) return;
  if (button.dataset.icon !== summary.icon) {
    const glyph = summary.icon ? iconEl(summary.icon) : null;
    button.replaceChildren(...(glyph ? [glyph] : []));
    button.dataset.icon = summary.icon;
  }
  // Il nome per chi ascolta resta quello della modalità anche su una versione
  // di prima; cambia solo il suggerimento, come nel prototipo.
  button.setAttribute("aria-label", t("document.toolbar.mode_change", { mode: summary.label }));
  if (previewing) {
    setTooltip(button, t("document.toolbar.mode_old_version"));
    return;
  }
  const keys = modeMenuItems(r.id).find((item) => item.checked)?.hint;
  setTooltip(button, t("document.toolbar.mode_current", { mode: summary.label }), keys ? { tasti: keys } : undefined);
}

/// Il puntino accanto al nome: non salvato, e come è andato l'ultimo
/// salvataggio (`attivita.css` del simulatore): ambra per un conflitto che
/// aspetta, rosso per un salvataggio non riuscito.
export function markSaving(bar: HTMLElement, path: string): void {
  bar.toggleAttribute("data-dirty", documentSessions.isDirty(path));
  const saving = documentSessions.get(path)?.saveState() ?? null;
  bar.toggleAttribute("data-conflict", saving === "conflitto");
  bar.toggleAttribute("data-fail", saving === "fallito");
}

export function drawToolbar(r: Pane): void {
  const bar = frameOf(r).toolbarEl;
  if (bar.classList.contains("pane-head")) {
    drawPaneHead(r, bar);
    return;
  }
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
    // la modalità si sceglie dalla figura `.mode-btn` della testata del foglio,
    // anche sul telefono (prototipo, `mobile.css` 122–129).
    const group = document.createElement("span");
    group.className = "segmented";
    group.setAttribute("role", "group");
    const menu = document.createElement("button");
    menu.type = "button";
    menu.dataset.paneMenu = "";
    menu.setAttribute("aria-haspopup", "menu");
    menu.addEventListener("pointerdown", notePressFocus);
    menu.addEventListener("click", (event) => openPaneMenu(r, event));
    // Il formato non sta qui: lo dice la linguetta, con la sua figura.
    bar.append(nav, crumbs, frameOf(r).standing.element, status, group, createModeButton(r), menu);
  }
  const nav = bar.querySelector<HTMLElement>(":scope > .pane-nav")!;
  const crumbs = bar.querySelector<HTMLElement>(":scope > .muted")!;
  const status = bar.querySelector<HTMLElement>(":scope > .pane-status-slot")!;
  const group = bar.querySelector<HTMLElement>(":scope > .segmented")!;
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
  const path = tab?.k === "doc" ? tab.doc : tab?.k === "view" || tab?.k === "shell" ? nameTab(tab) : "";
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
  drawModeFigure(bar.querySelector<HTMLButtonElement>(":scope > .mode-btn")!, r, modes, active);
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

/// La riga di stato `footer.pane-status` (T11), registrata da `pane-status.ts`:
/// `hostPaneStatus` la tiene agganciata in fondo a `#panes` anche dopo che
/// `layoutTree` ha rimontato l'albero dei riquadri.
let statusFooterEl: HTMLElement | null = null;

export function registerPaneStatusFooter(footer: HTMLElement | null): void {
  statusFooterEl = footer;
}

/// Porta lo stato del documento a fuoco — `#pane-status`: il salvataggio e
/// le view della superficie di stato — nella toolbar del riquadro col fuoco.
/// È un gruppo solo e si sposta, non si copia: i suoi proprietari
/// (`drawSave`, `ui/views.ts`) continuano a scrivere sugli stessi nodi.
function hostPaneStatus(slot: HTMLElement): void {
  const group = resolvePaneStatusEl();
  if (group) {
    if (group.parentElement !== slot) slot.append(group);
    group.hidden = false;
  }
  if (statusFooterEl) {
    const panes = document.getElementById("panes");
    if (panes && statusFooterEl.parentElement !== panes) panes.append(statusFooterEl);
  }
}

/// Menu riquadro con sole azioni esistenti (U25). Registratore, slide e
/// stampa seguono le capacità che la superficie montata dichiara.
/// Il riquadro che aveva il fuoco quando si è premuto un ⋯: il `mousedown`
/// del riquadro lo sposta prima del `click`, e le viste `status_bar` del
/// nucleo arrivano dopo, con un giro IPC.
let focusAtPress: string | null = null;
function notePressFocus(): void {
  focusAtPress = layout.focus;
}

function openPaneMenu(r: Pane, event: MouseEvent): void {
  // Da tastiera (o senza un `pointerdown` prima) il fuoco è già lì.
  const viewsFresh = (event.detail > 0 && focusAtPress !== null ? focusAtPress : layout.focus) === r.id;
  focusAtPress = null;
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
  // La testata non mostra «Si scrive» (lo stato normale) e la riga sotto il
  // foglio non c'è più: lo dice la prima voce di «…», che apre la stessa
  // spiegazione del chip, accanto a «…». Gli altri stati restano nel chip,
  // dove si vedono.
  const standing = doc ? surface?.standing?.current() ?? null : null;
  const menuButton = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
  const writes: MenuItem[] = standing?.kind === "writes" && menuButton
    ? [{ label: standing.text, run: () => frameOf(r).standing.openFrom(menuButton) }]
    : [];
  // La vista sorgente si chiede a **questo** riquadro, non a quello col fuoco
  // come farebbe `available`: il menu si apre anche su un riquadro accanto.
  const sourceView = offeredSourceView(r);
  const sourceShown = tabOverride(activeTab(r.id)) !== null;
  const markdownNote = surface?.family === "text" && surface.profile === "markdown";
  const focusCommand = command("shell.focus.toggle");
  const sourceItem: MenuItem[] = sourceView ? [{
    label: t("pane.menu.source_side"),
    run: () => {
      focusPane(r.id);
      void openSourceViewBeside(r.id);
    },
  }] : [];
  const tools: MenuItem[] = [
    ...(doc && surface?.mountPresentation ? [{ label: t("pane.slides"), icon: "monitor", run: () => presentSlides(r, doc) }] : []),
    ...(doc && surface?.insertReferences ? [{
      label: t(r.disposeRecorder ? "pane.recorder.close" : "pane.recorder.open"),
      icon: "music",
      run: () => void toggleRecorder(r, doc),
    }] : []),
  ];
  const closing = [
    ...offered("shell.tab.close", t("pane.menu.close_tab")).map((item) => ({ ...item, separator: true })),
    ...offered("shell.pane.close", t("pane.menu.close_pane")),
  ];
  const chooseOther = (): void => {
    focusPane(r.id);
    void chooseExport(r.id);
  };
  const page = pageZoomFitItems(surface?.paperFit, offered);
  // Una nota Markdown ha il menu del prototipo (`pane-menu.ts`): «Esporta in
  // PDF…» apre lo spazio con le pagine vere e la sua «Stampa…», «Esporta…»
  // gli altri formati, una volta sola ciascuno (UX-210).
  const items: MenuItem[] = doc && markdownNote ? notePaneItems({
    actions: surface?.editorActions,
    focus: focusCommand ? {
      // Una riga sola col tasto, come la voce del simulatore: la spiegazione
      // resta della palette.
      label: t("pane.menu.focus"),
      hint: chord("shell.focus.toggle"),
      run: () => runCommand("shell.focus.toggle"),
    } : null,
    // Rinomina e Sposta sono le strade che ci sono già: il campo del titolo
    // (doppio clic, F2) e il selettore delle cartelle dell'albero (UX-2802).
    rename: titleRenameOffered() ? () => {
      focusPane(r.id);
      if (!openTitleRename(r.id)) notify(t("pane.menu.rename_unavailable"), "info");
    } : null,
    move: () => void pickMoveFolders([doc]),
    copyLink: () => void copyNoteLinks([doc]),
    // La cronologia delle versioni è la scheda dell'ispettore, come i fatti
    // della nota («Modificata …», `note-facts.ts`) la aprono.
    history: () => {
      revealSidePanel("inspector");
      void import("../ui/views").then(({ selectInspectorTab }) => {
        if (!selectInspectorTab("history")) notify(t("note_facts.history_missing"), "info");
      }, () => {});
    },
    exportPdf: surface?.printable ? () => void presentExport(r, doc) : null,
    exportOther: offeredExports(r).length > 0 ? { formats: offeredExports(r).map((format) => format.label()), run: chooseOther } : null,
    more: tools,
    page,
    pane: [
      ...offered("shell.pane.split.right", t("pane.menu.split_right")),
      ...offered("shell.pane.split.down", t("pane.menu.split_down")),
      ...sourceItem,
      ...closing,
    ],
  }) : paneItems(r, doc, offered, [...sourceItem, ...linkItems(r, offered)], tools, closing, chooseOther, page);
  // «Si scrive» sta da sé, in cima: una riga lo separa dai gesti del riquadro.
  if (writes.length > 0 && items[0]) items[0] = { ...items[0], separator: true };
  // In testa, com'è il documento (parole, salvato): la nota del simulatore,
  // che una riga separa dai gesti.
  const stats = paneStatsItems(doc, doc ? surface?.status : null, doc ? "" : graphCountText(r.id), viewsFresh);
  const first = writes[0] ?? items[0];
  const rest = [...writes, ...items];
  if (stats.length > 0 && first) rest[0] = { ...first, separator: true };
  // Il menu della nota è il `pageMenu` del simulatore: la veste dell'editor,
  // senza testata e senza il piede della ricerca. Le altre superfici tengono
  // la testata «Riquadro» e la ricerca.
  const noteMenu = Boolean(doc && markdownNote);
  showContextMenu(menuButton ?? event, [...stats, ...rest], { pointer: event.detail > 0,
    ...(noteMenu ? { editor: true, search: false } : { header: { icon: "layout-dashboard", kind: t("pane.menu.head") }, search: true }),
    searchable: sourceView || sourceShown ? [{
      label: t(sourceShown ? "commands.doc.source.close" : "commands.doc.source.open"),
      run: () => {
        focusPane(r.id);
        void showSourceView(r.id, sourceShown ? null : sourceView);
      },
    }] : [],
  });
}

/// Affiancare la Lettura e collegare il riquadro, come nel menu del pannello
/// del simulatore (`lkItems` di `legato.js`): «Affianca la Lettura» c'è
/// sempre, e dove la superficie non ha una Lettura da affiancare (un disegno,
/// un foglio) è spenta e dice perché. Il simulatore le mette in un gruppo in
/// fondo; qui stanno coi gesti del riquadro (dividere, la sorgente accanto),
/// perché il menu tiene al massimo quattro gruppi (`editor-menus.md`).
function linkItems(r: Pane, offered: (id: string, label: string) => MenuItem[]): MenuItem[] {
  const beside = offered("shell.pane.reading.beside", t("commands.pane.reading_beside"));
  const readable = readingBesideWriting(r) !== null;
  const link = paneState(r.id)?.link
    ? offered("shell.pane.unlink", t("commands.pane.unlink"))
    : offered("shell.pane.link", t("commands.pane.link"));
  return [
    ...beside.map((item): MenuItem => (readable ? item : { ...item, disabled: true, description: t("pane.menu.reading_beside_off") })),
    ...link,
  ];
}

/// Il menu ⋯ delle altre superfici: dividere, la sorgente, esportare e
/// stampare, presentare e registrare, e in fondo le due chiusure.
function paneItems(r: Pane, doc: string | null | undefined, offered: (id: string, label: string) => MenuItem[], source: MenuItem[], tools: MenuItem[], closing: MenuItem[], chooseOther: () => void, page: readonly MenuItem[] = []): MenuItem[] {
  const exports: MenuItem[] = [
    ...offeredExports(r).map((format) => ({
      label: t("pane.menu.export_as", { what: format.label() }),
      run: () => {
        focusPane(r.id);
        if (r.shown?.k === "doc") void runExport(r.shown.doc, format);
      },
    })),
    ...(exportWindow(r) ? [{ label: t("pane.menu.export_other"), run: chooseOther }] : []),
  ];
  return [
    ...offered("shell.pane.split.right", t("pane.menu.split_right")),
    ...offered("shell.pane.split.down", t("pane.menu.split_down")),
    ...source,
    ...(page.length > 0 ? [{ separator: true, label: t("finestra.status.page_menu"), icon: "page-width", items: page }] : []),
    ...(exports.length > 0 ? [{ separator: page.length === 0, label: t("pane.menu.export"), items: exports }] : []),
    ...(doc && r.surface?.printable ? [{ separator: exports.length === 0 && page.length === 0, label: t("pane.print"), run: () => void presentPrint(r, doc) }] : []),
    ...tools,
    ...closing,
  ];
}
