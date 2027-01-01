// La vista dei riquadri (`panels/document.ts`): la striscia delle linguette,
// il loro disegno, il fuoco da tastiera, il menu contestuale e l'overflow.

import { promptText } from "../ui/dialogs";
import { openLifetime, type Lifetime } from "../ui/lifetime";
import { pageIcon } from "../state/page-icons";
import { readPageMark } from "../ui/page-mark";
import { FORMAT_ICON, formatKindOf, formatNameOf } from "../ui/format-kind";
import { iconEl } from "../ui/icons";
import {
  openIn,
  activateTab,
  moveTab,
  moveTabToPane,
  splitWithTab,
  setPinnedTab,
  setTabStack,
  split,
  pane as paneState,
  panes as layoutPanes,
  placeOfTab,
  tabOverride,
  type Tab,
} from "../state/layout";
import { showContextMenu, type MenuItem } from "../ui/menu";
import { allCommands, ariaBinding, displayBinding } from "../ui/commands";
import { notify } from "../ui/notify";
import { t } from "../i18n/strings";
import { setTooltip } from "../ui/tooltip";
import { primaryClicksOnly } from "../ui/primary-clicks";
import { distinctiveTails } from "./tab-names";
import { wireTabDrag } from "./tab-drag";
import { tabIndexForKey } from "../ui/tab-keys";
import { platformSupports } from "../platform/capabilities";
import { writeClipboardText } from "../platform/clipboard";
import {
  closeAllAndRelease,
  closeOthersAndRelease,
  closeRightAndRelease,
  closeTabAt,
  closeUnpinnedAndRelease,
  describeTab,
  nameTab,
  synchronize,
} from "../state/document-controller";
import { leaving } from "../state/leave-pane";
import { frames, panePanelId, type PaneFrame } from "./document-frames";

/// Lo stato per-riquadro delle pillole nella testata (`PLAN-ui/src/tabs.js` 14):
/// vale finché non cambia `chrome.tabs` (`fub:chrome-prefs`), e non si salva.
const pillsOverride = new Map<string, boolean>();
const wiredHeads = new WeakSet<HTMLElement>();

/// Un cambio di `chrome.tabs` dimentica le scelte fatte riquadro per riquadro e
/// ridisegna le pillole di tutti: un ascolto solo, che vive quanto il pannello
/// del documento (`mountDocument`).
export function followChromePrefs(lifetime: Lifetime): void {
  lifetime.listen(window, "fub:chrome-prefs", () => {
    pillsOverride.clear();
    for (const frame of frames.values()) {
      if (!frame.toolbarEl.classList.contains("pane-head")) continue;
      const phTabs = frame.toolbarEl.querySelector<HTMLElement>(".ph-tabs");
      if (!phTabs) continue;
      const current = paneState(frame.id);
      syncPanePills(frame, current?.tabs.length ?? 0, phTabs);
    }
  });
}

function pillsWanted(paneId: string, count: number): boolean {
  if (count <= 1) return false;
  return pillsOverride.get(paneId) ?? document.documentElement.dataset.tabs === "tabs";
}

function updatePillsMore(box: HTMLElement): void {
  box.toggleAttribute("data-more-l", box.scrollLeft > 1);
  box.toggleAttribute("data-more-r", box.scrollLeft + box.clientWidth < box.scrollWidth - 1);
}

function syncPanePills(r: PaneFrame, count: number, box: HTMLElement): void {
  const head = r.toolbarEl;
  const cnt = head.querySelector<HTMLButtonElement>(".ph-count");
  if (!cnt) return;
  const on = pillsWanted(r.id, count);
  cnt.textContent = String(count);
  cnt.hidden = count <= 1;
  cnt.setAttribute("aria-expanded", String(on));
  const tip = on
    ? t("finestra.pills.hide")
    : t("finestra.pills.show", { count: String(count) });
  setTooltip(cnt, tip);
  cnt.setAttribute("aria-label", tip);
  head.toggleAttribute("data-pills", on);
  if (on) updatePillsMore(box);
  else {
    box.removeAttribute("data-more-l");
    box.removeAttribute("data-more-r");
  }
  if (wiredHeads.has(head)) return;
  wiredHeads.add(head);
  cnt.addEventListener("click", () => {
    const current = paneState(r.id);
    const total = current?.tabs.length ?? 0;
    if (total <= 1) return;
    const next = !pillsWanted(r.id, total);
    pillsOverride.set(r.id, next);
    syncPanePills(r, total, box);
    if (next) revealSelectedTab(r);
  });
  box.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (!head.hasAttribute("data-pills")) return;
    event.preventDefault();
    event.stopPropagation();
    const total = paneState(r.id)?.tabs.length ?? 0;
    pillsOverride.set(r.id, false);
    syncPanePills(r, total, box);
    cnt.focus({ preventScroll: true });
  });
  box.addEventListener("scroll", () => updatePillsMore(box), { passive: true });
  if (typeof ResizeObserver !== "undefined") {
    const roLife = openLifetime();
    const ro = new ResizeObserver(() => {
      if (!box.isConnected) {
        roLife.close();
        return;
      }
      if (head.hasAttribute("data-pills")) updatePillsMore(box);
    });
    ro.observe(box);
    roLife.add(() => ro.disconnect());
  }
  primaryClicksOnly(box, {
    onMiddle: (target) => target.closest(".tab-entry")?.querySelector<HTMLElement>(".tab-close")?.click(),
  });
  sameControlForClickRuns(box);
}

/// Dove vivono le linguette di questo riquadro: nella testata `.ph-tabs` sul
/// computer (T10), nella striscia `.pane-tabs` sul telefono e finestra documento.
function stripHost(r: PaneFrame): HTMLElement {
  if (r.toolbarEl.classList.contains("pane-head")) {
    const phTabs = r.toolbarEl.querySelector<HTMLElement>(".ph-tabs");
    if (phTabs) return phTabs;
  }
  return r.tabsShell;
}

/// La linguetta col fuoco della tastiera, se il fuoco è su una linguetta — le
/// frecce della striscia la raggiungono senza attivarla.
export function focusedTab(): { pane: string; index: number } | null {
  const focused = document.activeElement;
  if (focused instanceof HTMLElement && focused.matches('.tab[role="tab"]')) {
    for (const r of frames.values()) {
      if (stripHost(r).contains(focused)) return { pane: r.id, index: Number(focused.dataset.index) };
    }
  }
  return null;
}

/// Il secondo clic di un doppio clic vale solo sul controllo del primo (IMP-013).
///
/// Chiusa una scheda con la ×, la vicina (o il «+») scorre sotto il puntatore
/// prima del secondo clic: il doppio clic sulla × attivava la vicina, o creava
/// una nota. Un clic che continua una serie (`detail` > 1) e cade su un
/// controllo diverso da quello della prima pressione non arriva a nessuno, e
/// nemmeno il suo `dblclick`. Il vuoto della striscia è un controllo anche lui:
/// il doppio clic lì crea una nota (`tab-strip.ts`), ma solo se ci comincia.
export function sameControlForClickRuns(strip: HTMLElement): void {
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

function paneTabId(id: string, index: number): string {
  return `pane-${id}-tab-${index}`;
}

export function focusPaneTab(r: PaneFrame, index: number): void {
  const tabs = stripHost(r).querySelectorAll<HTMLElement>(".tab");
  tabs.forEach((tab, position) => {
    tab.tabIndex = position === index ? 0 : -1;
    const close = tab.parentElement?.querySelector<HTMLElement>(".tab-close");
    if (close) close.tabIndex = tab.tabIndex;
  });
  tabs[index]?.focus();
}

/// Disegna la striscia delle tab di un riquadro.
export function drawTab(
  r: PaneFrame,
  tabs: Tab[],
  active: number,
  drawEmpty: (frame: PaneFrame, empty: boolean) => void,
): void {
  const host = stripHost(r);
  const inHead = host !== r.tabsShell;
  // Solo l'identità modifica la struttura: dirty, lingua e selezione
  // ridipingono gli stessi controlli senza sottrarre il focus.
  const signature = JSON.stringify(tabs) + (inHead ? ":head" : ":strip");
  const focused = document.activeElement;
  const focusedTab = focused instanceof HTMLElement && host.contains(focused)
    ? focused.closest(".tab-entry")?.querySelector<HTMLElement>(".tab")
    : null;
  const focusedKey = focusedTab?.dataset.key;
  const focusedIndex = focusedTab ? Number(focusedTab.dataset.index) : -1;
  const onClose = focused instanceof HTMLElement && focused.matches(".tab-close");
  if (r.tabsSignature !== signature) {
    const children = tabs.map((tab, index) => buildTab(r, tab, index));
    const tabIds = children.map((entry) => entry.querySelector<HTMLElement>(".tab")!.id);
    if (inHead) {
      host.replaceChildren(...children);
      const list = r.toolbarEl.querySelector<HTMLElement>(".ph-tablist") ?? host;
      if (tabIds.length > 0) list.setAttribute("aria-owns", tabIds.join(" "));
      else list.removeAttribute("aria-owns");
      if (r.tabsShell.querySelector(".tab-entry")) {
        r.tabsShell.replaceChildren(r.tabsEl, r.tabMenuEl);
        r.tabsEl.removeAttribute("aria-owns");
      }
    } else {
      r.tabsShell.replaceChildren(r.tabsEl, ...children, r.tabMenuEl);
      if (tabIds.length > 0) r.tabsEl.setAttribute("aria-owns", tabIds.join(" "));
      else r.tabsEl.removeAttribute("aria-owns");
    }
    r.tabsSignature = signature;
  }
  const buttons = [...host.querySelectorAll<HTMLElement>(".tab")];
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
  r.tabsShell.hidden = inHead || tabs.length === 0;
  if (inHead) syncPanePills(r, tabs.length, host);
  r.contentEl.hidden = tabs.length === 0;
  drawEmpty(r, tabs.length === 0);
  const selected =
    active >= 0
      ? host.querySelector<HTMLElement>(`[role="tab"][data-index="${active}"]`)
      : null;
  if (selected) r.contentEl.setAttribute("aria-labelledby", selected.id);
  else r.contentEl.removeAttribute("aria-labelledby");
  const listEl = inHead ? (r.toolbarEl.querySelector<HTMLElement>(".ph-tablist") ?? host) : r.tabsEl;
  listEl.setAttribute("aria-label", t("document.tab.list"));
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
    (control ?? r.toolbarEl.querySelector<HTMLElement>("[data-pane-menu]"))
      ?.focus({ preventScroll: true });
  }
  drawTabOverflow(r, tabs, active);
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
    void closeTabAt(r.id, index);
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
  tab.addEventListener("click", () => void leaving((l, at) => activateTab(r.id, at(r.id, index), l)));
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
    const next = tabIndexForKey(index, event.key, stripHost(r).querySelectorAll(".tab").length);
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
  wireTabDrag(r.id, item, index, target, () => void synchronize());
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
  // Il menu e la domanda del nome della pila restano aperti quanto si vuole, e
  // intanto una scheda può chiudersi o cambiare posto: ogni voce ritrova la sua.
  const now = (): number => placeOfTab(r.id, target, index);
  const stacks = [...new Set(tabs.map((tab) => tab.stack).filter((name): name is string => !!name))];
  const chord = (id: string): string | undefined =>
    displayBinding(allCommands().find((entry) => entry.id === id)?.binding ?? null) || undefined;
  const doc = target.k === "doc" ? target.doc : null;
  const hasRight = tabs.some((tab, i) => i > index && !tab.pinned);
  const hasUnpinned = tabs.some((tab) => !tab.pinned);
  const closeAlso: MenuItem[] = [
    ...(hasRight ? [{ label: t("tabmenu.close_also.right"), run: () => void closeRightAndRelease(r.id, now()) }] : []),
    ...(hasUnpinned ? [{ label: t("tabmenu.close_also.unpinned"), run: () => void closeUnpinnedAndRelease(r.id) }] : []),
    { label: t("tabmenu.close_also.all"), run: () => void closeAllAndRelease(r.id) },
  ];
  const stackItems: MenuItem[] = [
    ...stacks.filter((name) => name !== target.stack).map((name) => ({
      label: t("tabmenu.to_stack", { stack: name }),
      run: () => {
        setTabStack(r.id, now(), name);
        void synchronize();
      },
    })),
    ...(target.stack ? [{
      label: t("tabmenu.leave_stack"),
      run: () => {
        setTabStack(r.id, now(), null);
        void synchronize();
      },
    }] : []),
    {
      separator: true,
      label: t("tabmenu.new_stack"),
      run: async () => {
        const name = await promptText({ title: t("tabmenu.new_stack"), label: t("tabmenu.stack_name") });
        if (name?.trim()) {
          setTabStack(r.id, now(), name);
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
        const from = now();
        if (moveTab(r.id, from, from - 1)) void synchronize();
      },
    }] : []),
    ...(index < tabs.length - 1 ? [{
      label: t("tabmenu.right"),
      hint: chord("shell.tab.move.right"),
      run: () => {
        const from = now();
        if (moveTab(r.id, from, from + 1)) void synchronize();
      },
    }] : []),
    // Gli stessi quattro bordi su cui si rilascia una linguetta: il gesto col
    // mouse ha il suo comando (§18.2).
    ...(!pinned && tabs.length > 1
      ? (["left", "right", "top", "bottom"] as const).map((edge) => ({
          label: t(`tabmenu.move_split.${edge}` as const),
          run: () => {
            const from = now();
            void leaving((l, at) => splitWithTab(r.id, at(r.id, from), r.id, edge, l), (added) => { if (added) void synchronize(); });
          },
        }))
      : []),
    ...(!pinned ? paneIds.map((id) => ({
      label: t("tabmenu.to_pane", { pane: String(layoutPanes().indexOf(id) + 1) }),
      run: () => {
        const from = now();
        void leaving((l, at) => moveTabToPane(r.id, at(r.id, from), id, l), (moved) => { if (moved) void synchronize(); });
      },
    })) : []),
  ];
  showContextMenu(at, [
    {
      label: t("tabmenu.close"),
      hint: chord("shell.tab.close"),
      run: () => void closeTabAt(r.id, now()),
    },
    ...(tabs.length > 1 ? [{ label: t("tabmenu.close_others"), run: () => void closeOthersAndRelease(r.id, now()) }] : []),
    { label: t("tabmenu.close_also"), items: closeAlso },
    {
      separator: true,
      label: t("tabmenu.pinned"),
      choice: "checkbox",
      checked: pinned,
      run: () => {
        setPinnedTab(r.id, now(), !pinned);
        void synchronize();
      },
    },
    ...(doc ? [{
      label: t("tabmenu.split_right"),
      hint: chord("shell.pane.split.right"),
      run: () => {
        if (now() < 0) return;
        const added = split(r.id, "row");
        if (added) {
          openIn(added, doc);
          void synchronize();
        }
      },
    }, ...(platformSupports("multipleWindows") ? [{
      label: t("tabmenu.new_window"),
      run: () => {
        if (now() >= 0) void import("../state/document-windows").then((windows) => windows.openCurrentInNewWindow(doc));
      },
    }] : [])] : []),
    // Le pile compaiono soltanto quando ce n'è una.
    ...(stacks.length > 0 ? [{ label: t("tabmenu.stacks"), items: stackItems }] : []),
    ...(doc ? [{
      separator: true,
      label: t("tabmenu.copy_path"),
      run: () => {
        if (now() < 0) return;
        void writeClipboardText(doc).then(
          () => notify(t("tabmenu.path_copied", { path: doc }), "info"),
          () => notify(t("tabmenu.copy_failed"), "guasto"),
        );
      },
    }, {
      label: t("tabmenu.reveal"),
      run: () => {
        const from = now();
        if (from < 0) return;
        void leaving((l, at) => activateTab(r.id, at(r.id, from), l), () => {
          void synchronize().then(() => allCommands().find((entry) => entry.id === "shell.explorer.reveal")?.run?.());
        });
      },
    }] : []),
  ], {
    header: { icon: "notes", kind: t("tabmenu.head"), name: describeTab(target).label },
    searchable: [...moves, ...(stacks.length > 0 ? [] : stackItems.slice(-1))],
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
  // L'attiva la dice anche la sua voce: la pelle spegne il filo della vicina
  // con `.tab-entry-active + .tab-entry`. Un `:has()` su `aria-selected` fuori
  // dal soggetto, a ogni cambio di scheda, ripasserebbe tutta la pagina.
  tab.closest(".tab-entry")?.classList.toggle("tab-entry-active", selected);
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

/// Ferma la richiesta di scorrimento della linguetta, se in sospeso.
export function cancelTabReveal(r: PaneFrame): void {
  if (r.tabRevealFrame !== null) cancelAnimationFrame(r.tabRevealFrame);
  r.tabRevealFrame = null;
}

/// Porta in vista la linguetta col fuoco, o se il fuoco è altrove quella attiva.
function revealSelectedTab(r: PaneFrame): void {
  const host = stripHost(r);
  if (!host.isConnected || host.hidden) return;
  const focused = document.activeElement;
  const selected = focused instanceof HTMLElement && host.contains(focused)
    ? focused
    : host.querySelectorAll<HTMLElement>(".tab")[r.tabRevealIndex];
  selected?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  if (host !== r.tabsShell && r.toolbarEl.hasAttribute("data-pills")) updatePillsMore(host);
}
