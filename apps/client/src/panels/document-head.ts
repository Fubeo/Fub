// La vista dei riquadri (`panels/document.ts`): la testata del riquadro
// (navigazione, percorso a briciole, stato, modalità) e il suo menu «…».

import { isFolderPage } from "../rules/mirrored";
import { modeIcon, openModeMenu } from "../state/mode-menu";
import type { SurfaceMode } from "../editors/core/registry";
import { formatKindOf } from "../ui/format-kind";
import { iconEl } from "../ui/icons";
import { emit, state } from "../state/store";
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
import { t } from "../i18n/strings";
import { setTooltip } from "../ui/tooltip";
import { notePaneItems } from "./pane-menu";
import { pickMoveFolders } from "./explorer-rows";
import { openTitleRename, titleRenameOffered } from "../state/title-rename";
import { activeShell } from "../platform/capabilities";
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

export function drawToolbar(r: Pane): void {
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
export function createModeCurrent(id: string): HTMLButtonElement {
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
  const group = resolvePaneStatusEl();
  if (!group) return;
  if (group.parentElement !== slot) slot.append(group);
  group.hidden = false;
}

/// Menu riquadro con sole azioni esistenti (U25). Registratore, slide e
/// stampa seguono le capacità che la superficie montata dichiara.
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
  const focusCommand = command("shell.focus.toggle");
  const sourceItem: MenuItem[] = sourceView ? [{
    label: t("pane.menu.source_side"),
    run: () => {
      focusPane(r.id);
      void openSourceViewBeside(r.id);
    },
  }] : [];
  const tools: MenuItem[] = [
    ...(doc && surface?.mountPresentation ? [{ label: t("pane.slides"), run: () => presentSlides(r, doc) }] : []),
    ...(doc && surface?.insertReferences ? [{
      label: t(r.disposeRecorder ? "pane.recorder.close" : "pane.recorder.open"),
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
  // Una nota Markdown ha il menu del prototipo (`pane-menu.ts`): «Esporta in
  // PDF…» apre lo spazio con le pagine vere e la sua «Stampa…», «Esporta…»
  // gli altri formati, una volta sola ciascuno (UX-210).
  const items: MenuItem[] = doc && markdownNote ? notePaneItems({
    actions: surface?.editorActions,
    focus: focusCommand ? {
      label: t("pane.menu.focus"),
      description: t("pane.menu.focus.desc"),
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
    exportPdf: surface?.printable ? () => void presentExport(r, doc) : null,
    exportOther: offeredExports(r).length > 0 ? { formats: offeredExports(r).map((format) => format.label()), run: chooseOther } : null,
    more: tools,
    pane: [
      ...offered("shell.pane.split.right", t("pane.menu.split_right")),
      ...offered("shell.pane.split.down", t("pane.menu.split_down")),
      ...sourceItem,
      ...closing,
    ],
  }) : paneItems(r, doc, offered, sourceItem, tools, closing, chooseOther);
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

/// Il menu ⋯ delle altre superfici: dividere, la sorgente, esportare e
/// stampare, presentare e registrare, e in fondo le due chiusure.
function paneItems(r: Pane, doc: string | null | undefined, offered: (id: string, label: string) => MenuItem[], source: MenuItem[], tools: MenuItem[], closing: MenuItem[], chooseOther: () => void): MenuItem[] {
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
    ...(exports.length > 0 ? [{ separator: true, label: t("pane.menu.export"), items: exports }] : []),
    ...(doc && r.surface?.printable ? [{ separator: exports.length === 0, label: t("pane.print"), run: () => void presentPrint(r, doc) }] : []),
    ...tools,
    ...closing,
  ];
}
