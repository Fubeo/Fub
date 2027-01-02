// La rail: la colonna di icone a sinistra, sempre visibile.
//
// Sostituisce la ribbon di prima, che era una barra orizzontale che
// compariva solo quando una view la dichiarava. La rail è verticale, è
// sempre lì, e porta le due icone shell — Note, Cerca — prima di quelle
// delle view dichiarate: le view principali che si aprono senza argomenti,
// e le view `left_sidebar`.
//
// # Perché le icone shell sono qui e non in views.ts
//
// `views.ts` scopre le view dal backend e le monta: non sa cosa sia una
// nota né una ricerca, e non le cablia. La rail invece è **della shell**: i
// suoi due bottoni sono la scorciatoia per i due pannelli che la shell ha
// sempre avuto. Quindi le icone shell le monta questo modulo, e `views.ts`
// appende le proprie dopo, nello stesso contenitore `#views-ribbon`.
//
// Una view non ha un posto riservato qui: il grafo è una view principale
// come le altre, e la sua icona c'è finché il suo componente la dichiara.
//
// # syncRail
//
// Le view dichiarate si scoprono dopo l'apertura del vault
// (`mountDeclaredViews`), e la rail deve rifletterle. `main.ts` chiama
// `syncRail()` in coda all'apertura, dopo che `mountDeclaredViews` ha
// riempito `#views-left` e l'elenco delle view principali: la rail legge
// cosa c'è e aggiunge i bottoni.
//
// # I gruppi
//
// Le icone vanno a gruppi separati da un filo (`.rail-sep`), così chi cerca il
// cestino o i conflitti non passa il mouse su dodici icone uguali. Il gruppo
// non è un elenco di id della shell: lo dice la view stessa. Le icone shell
// sono la **navigazione**, le view principali un gruppo loro; le view della barra sinistra
// fanno gruppo per decina del loro `order` (0–9 l'archivio: cestino, modelli,
// raccolte; 20–29 la sincronizzazione e la pubblicazione), la convenzione
// scritta su `ViewSpec::order`. Il filo nasce fra due icone visibili vicine di
// gruppo diverso: ordine e icone nascoste restano della persona, e un'icona
// spostata fuori dal suo gruppo porta con sé il suo filo.
import { $ } from "../ui/dom";
import { iconEl } from "../ui/icons";
import { enterPanel, lastShownPanel, showPanel } from "./sidebar";
import { t, onLanguage } from "../i18n/strings";
import type { Teardown } from "../ui/lifetime";
import { setTooltip } from "../ui/tooltip";
import { showContextMenu } from "../ui/menu";
import type { ShellGeometry } from "../state/shell-geometry";
import { settings } from "../host/query";
import { adoptLegacyChrome, writeChrome } from "../state/machine-chrome";
import { errorText } from "../host/errors";
import { Race } from "../ui/race";
import { notify } from "../ui/notify";
import type { SettingEntry } from "../host/contract";
import { onEvent } from "../state/kernel";
import { sidePanelVisible, toggleSidePanel } from "../ui/side-panels";
import { allCommands, ariaBinding } from "../ui/commands";
import { openPrimaryView, opensWithoutParams, primaryViews, sidePanelView } from "../ui/primary-views";
import { RAIL_DRAG_TYPE } from "../ui/drag-types";

/// Il gruppo delle icone shell: la navigazione nel vault.
const NAVIGATION_GROUP = "nav";

/// Il gruppo delle view principali (Grafo, Scrivania): un filo le separa dalle
/// icone shell, come nel simulatore.
const MAIN_GROUP = "main";

/// Il gruppo di una view della barra sinistra: la decina del suo `order`.
/// Un pannello senza spec sta con la prima decina, come una view che non
/// dichiara l'ordine.
export function sideRailGroup(order: number | undefined): string {
  return `side:${Math.floor((order ?? 0) / 10)}`;
}

/// Il comando che ogni icona shell esegue, per scriverne l'accordo nel
/// suggerimento.
const RAIL_COMMANDS: Record<string, string> = {
  files: "shell.panel.files",
  search: "shell.panel.search",
};

/// Il clic su un'icona della rail: mostra il pannello, e se è già quello
/// davanti chiude la barra — come in ogni editor con una barra di attività.
/// Aprendo fa la strada del comando che il suggerimento promette: per la
/// ricerca e i file il fuoco entra nel pannello, come con la scorciatoia.
function railClick(panel: string): void {
  if (sidePanelVisible("sidebar") && lastShownPanel() === panel) {
    toggleSidePanel("sidebar");
    return;
  }
  enterPanel(panel);
}

const CHROME_VERSION = "chrome.schema";
const RAIL_VISIBLE = "chrome.rail.visible";
const RAIL_ORDER = "chrome.rail.order";
const RAIL_HIDDEN = "chrome.rail.hidden";
/// Dove stavano ordine e icone nascoste prima di `chrome.*`: si legge una
/// volta sola, per adottarne le icone nascoste (`state/machine-chrome.ts`).
const LEGACY_RAIL = "fub.shell.rail.v1";
/// Una scelta della persona che si sta scrivendo, e l'elenco del workspace
/// sopra cui è stata fatta.
interface Pending {
  readonly list: string[];
  readonly over: string[] | null;
}

/// Uno dei due elenchi della rail (ordine, icone nascoste), con chi lo dice:
/// la scelta in scrittura vince sul workspace applicato, che vale per la
/// sessione sopra le impostazioni della macchina.
class RailList {
  machine: string[] = [];
  private workspace: string[] | null = null;
  private pending: Pending | null = null;
  private latest: Pending | null = null;

  /// Ciò che va a schermo.
  shown(): string[] {
    return [...(this.pending?.list ?? this.workspace ?? this.machine)];
  }

  /// Un workspace applicato prende il posto anche di una scelta in scrittura.
  apply(workspace: readonly string[] | undefined): void {
    this.workspace = workspace ? [...workspace] : null;
    this.pending = null;
  }

  choose(list: readonly string[]): Pending {
    this.pending = { list: [...list], over: this.workspace };
    this.latest = this.pending;
    return this.pending;
  }

  /// Dopo questa scelta la persona ne ha fatta un'altra.
  superseded(choice: Pending): boolean {
    return this.latest !== choice;
  }

  /// La macchina ricorda `stored`: torna a comandare lei, se intanto non è
  /// arrivato un altro workspace o un'altra scelta.
  settled(choice: Pending, stored: readonly string[]): void {
    this.machine = [...stored];
    if (this.workspace === choice.over) this.workspace = null;
    if (this.pending === choice) this.pending = null;
  }

  /// La scrittura è stata rifiutata: `false` se una scelta più nuova, che porta
  /// l'elenco intero, ne ha già preso il posto.
  refused(choice: Pending): boolean {
    if (this.superseded(choice)) return false;
    if (this.pending === choice) this.pending = null;
    return true;
  }
}

const orderList = new RailList();
const hiddenList = new RailList();
let chromeVisible = true;
let order: string[] = [];
let hiddenPanels: string[] = [];
/// L'ordine con cui le icone nascono, prima di ogni scelta: le icone shell e
/// poi le viste nell'ordine in cui il vault le dichiara. È quello a cui si torna.
let defaultOrder: string[] = [];

function stringList(value: unknown): string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string") ? [...new Set(value)] : [];
}

/// Le icone nascoste della chiave di prima; `null` se non ce n'erano.
function legacyHidden(raw: string): string[] | null {
  const config = JSON.parse(raw) as unknown;
  if (!config || typeof config !== "object" || Array.isArray(config)) return null;
  const hidden = stringList((config as Record<string, unknown>).hidden);
  return hidden.length > 0 ? hidden : null;
}

/** Machine chrome settings are versioned. Unknown future versions do not
 * silently apply potentially incompatible layout values. */
export function applyRailMachineSettings(entries: readonly SettingEntry[]): void {
  const values = new Map(entries.map((entry) => [entry.spec.key, entry.value]));
  if (values.get(CHROME_VERSION) !== 1) {
    chromeVisible = true;
    orderList.machine = [];
    hiddenList.machine = [];
  } else {
    chromeVisible = values.get(RAIL_VISIBLE) !== false;
    orderList.machine = stringList(values.get(RAIL_ORDER));
    hiddenList.machine = stringList(values.get(RAIL_HIDDEN));
  }
  const ribbon = document.getElementById("views-ribbon");
  if (ribbon) {
    ribbon.hidden = !chromeVisible;
    // Lo stato lo porta anche lo spazio di lavoro, per le regole che stanno
    // fuori dal binario (`frame-states.css`): un `:has()` su `[hidden]` fuori
    // dal soggetto a ogni `hidden` della pagina la ripasserebbe tutta.
    ribbon.closest("#workspace")?.toggleAttribute("data-ribbon-hidden", !chromeVisible);
    showRail();
  }
}

function railButtons(): HTMLButtonElement[] {
  return [...document.querySelectorAll<HTMLButtonElement>("#views-ribbon .rail-btn[data-panel]")];
}

/// Ordine e icone nascoste come li dice adesso chi comanda.
function showRail(): void {
  order = orderList.shown();
  hiddenPanels = hiddenList.shown();
  arrangeRail();
}

function arrangeRail(): void {
  const ribbon = $("#views-ribbon");
  for (const old of ribbon.querySelectorAll(":scope > .rail-sep")) old.remove();
  const buttons = railButtons();
  // Le icone che l'elenco non nomina vengono dopo, come nascono: non
  // nell'ordine in cui stanno a schermo, che può essere di una scelta rifiutata.
  const present = buttons.map((button) => button.dataset.panel!);
  const natural = [...defaultOrder.filter((id) => present.includes(id)), ...present];
  order = [...new Set([...order, ...natural])];
  buttons.sort((a, b) => order.indexOf(a.dataset.panel!) - order.indexOf(b.dataset.panel!));
  let previous: string | null = null;
  for (const button of buttons) {
    button.hidden = hiddenPanels.includes(button.dataset.panel!);
    if (!button.hidden) {
      const group = button.dataset.group ?? NAVIGATION_GROUP;
      if (previous !== null && group !== previous) ribbon.append(railSeparator());
      previous = group;
    }
    ribbon.append(button);
  }
  // «Configura» sta in fondo, dopo le icone che configura.
  const manage = ribbon.querySelector<HTMLButtonElement>(".rail-btn-manage");
  if (manage) ribbon.append(manage);
}

/// Il filo fra due gruppi: un separatore della barra degli strumenti, che il
/// fuoco salta e un lettore di schermo annuncia come confine.
function railSeparator(): HTMLElement {
  const separator = document.createElement("div");
  separator.className = "rail-sep";
  separator.setAttribute("role", "separator");
  return separator;
}

export function configureRail(geometry: ShellGeometry): void {
  orderList.apply(geometry.railOrder);
  hiddenList.apply(geometry.hiddenPanels);
  showRail();
}

/// Nasconde o mostra icone, e lo ricorda sulla macchina come l'ordine.
function setHiddenPanels(next: string[]): void {
  const choice = hiddenList.choose(next);
  showRail();
  void writeChrome(RAIL_HIDDEN, [...choice.list]).then(() => {
    hiddenList.settled(choice, choice.list);
    showRail();
  }, (error: unknown) => {
    if (!hiddenList.refused(choice)) return;
    showRail();
    notify(t("rail.hidden_failed", { reason: errorText(error) }), "guasto");
  });
}

/// Ordine e icone nascoste tornano quelli di partenza, e la macchina li
/// dimentica: scrive liste vuote, che per `arrangeRail` vogliono dire «come nascono».
function resetRail(): void {
  const newOrder = orderList.choose(defaultOrder);
  const newHidden = hiddenList.choose([]);
  showRail();
  void (async () => {
    try {
      await writeChrome(RAIL_ORDER, []);
      // Un ordine già dimenticato dalla macchina resta quello di partenza,
      // anche se il resto fallisce: è ciò che si ritrova al prossimo avvio.
      orderList.settled(newOrder, []);
      // Un'icona nascosta o mostrata intanto è una scelta più nuova.
      if (!hiddenList.superseded(newHidden)) {
        await writeChrome(RAIL_HIDDEN, []);
        hiddenList.settled(newHidden, []);
      }
      showRail();
    } catch (error) {
      orderList.refused(newOrder);
      hiddenList.refused(newHidden);
      showRail();
      notify(t("rail.reset_failed", { reason: errorText(error) }), "guasto");
    }
  })();
}

/// C'è qualcosa da riportare indietro?
function railArranged(): boolean {
  const current = railButtons().map((button) => button.dataset.panel!);
  const natural = defaultOrder.filter((id) => current.includes(id));
  return hiddenPanels.length > 0 || natural.some((id, index) => current[index] !== id);
}

function manageRail(at: MouseEvent, selected?: string, opener?: HTMLElement): void {
  const buttons = railButtons();
  const names = buttons.map((button) => button.getAttribute("aria-label") ?? button.dataset.panel!);
  const items = buttons.flatMap((button, index) => {
    const id = button.dataset.panel!;
    const name = names[index]!;
    return [
      { separator: index > 0, label: t(button.hidden ? "rail.show" : "rail.hide", { name }), run: () => {
        setHiddenPanels(button.hidden ? hiddenPanels.filter((value) => value !== id) : [...hiddenPanels, id]);
      } },
      ...(index > 0 ? [{ label: t("rail.move_up", { name }), run: () => shiftRail(id, -1) }] : []),
      ...(index < buttons.length - 1 ? [{ label: t("rail.move_down", { name }), run: () => shiftRail(id, 1) }] : []),
    ];
  });
  if (railArranged()) items.push({ separator: true, label: t("rail.reset"), run: resetRail });
  // Il bottone «Altro» dice se il suo menu è aperto, come gli altri bottoni
  // che aprono un menu.
  opener?.setAttribute("aria-expanded", "true");
  showContextMenu(at, items, { labelledBy: selected, onClose: () => opener?.setAttribute("aria-expanded", "false") });
}

function shiftRail(id: string, delta: number): void {
  const at = order.indexOf(id);
  const to = at + delta;
  if (at < 0 || to < 0 || to >= order.length) return;
  const next = [...order];
  [next[at], next[to]] = [next[to]!, next[at]!];
  commitOrder(next);
  railButtons().find((button) => button.dataset.panel === id)?.focus();
}

/// Mette l'icona `id` prima o dopo l'icona `target`: il rilascio di un
/// trascinamento sulla rail (UX-047). Stessa scrittura di «Sposta … prima/dopo».
function moveRail(id: string, target: string, side: "before" | "after"): void {
  const next = movedOrder(id, target, side);
  if (next) commitOrder(next);
}

/// L'ordine dopo quel rilascio, o `null` se non cambierebbe niente.
function movedOrder(id: string, target: string, side: "before" | "after"): string[] | null {
  if (id === target || !order.includes(id) || !order.includes(target)) return null;
  const next = order.filter((each) => each !== id);
  next.splice(next.indexOf(target) + (side === "after" ? 1 : 0), 0, id);
  return next.every((each, index) => each === order[index]) ? null : next;
}

/// Il nuovo ordine si vede subito e si ricorda sulla macchina; se la
/// scrittura fallisce torna quello di prima, e lo si dice.
function commitOrder(next: string[]): void {
  const choice = orderList.choose(next);
  showRail();
  void writeChrome(RAIL_ORDER, [...choice.list]).then(() => {
    orderList.settled(choice, choice.list);
    showRail();
  }, (error: unknown) => {
    if (!orderList.refused(choice)) return;
    showRail();
    notify(t("rail.order_failed", { reason: errorText(error) }), "guasto");
  });
}

/// L'icona della rail in volo, ricordata alla partenza: durante `dragover` il
/// browser non lascia leggere i dati, e un trascinamento che non parte dalla
/// rail (una nota, un file) non la riordina.
let railDragged: string | null = null;

function railSide(button: HTMLElement, clientY: number): "before" | "after" {
  const box = button.getBoundingClientRect();
  return box.height > 0 && clientY >= box.top + box.height / 2 ? "after" : "before";
}

function clearRailMarks(): void {
  for (const each of document.querySelectorAll(".rail-btn.drop-before, .rail-btn.drop-after")) {
    each.classList.remove("drop-before", "drop-after");
  }
}

/// Riordinare trascinando (UX-047): la metà alta dell'icona sotto il
/// puntatore la mette prima, la bassa dopo, e un tratto d'accento segna dove,
/// come nell'albero. Tastiera (Alt+Su/Giù) e menu restano le altre strade.
function wireRailDrag(button: HTMLButtonElement): void {
  const id = button.dataset.panel!;
  button.draggable = true;
  button.addEventListener("dragstart", (event) => {
    railDragged = id;
    event.dataTransfer!.effectAllowed = "move";
    event.dataTransfer!.setData(RAIL_DRAG_TYPE, id);
  });
  button.addEventListener("dragend", () => {
    railDragged = null;
    clearRailMarks();
  });
  button.addEventListener("dragover", (event) => {
    if (!railDragged) return;
    event.preventDefault();
    event.dataTransfer!.dropEffect = "move";
    const side = railSide(button, event.clientY);
    clearRailMarks();
    // Su sé stessa, o accanto dal lato dove già sta, nessun tratto: non cambierebbe niente.
    if (movedOrder(railDragged, id, side)) button.classList.add(side === "before" ? "drop-before" : "drop-after");
  });
  button.addEventListener("dragleave", () => button.classList.remove("drop-before", "drop-after"));
  button.addEventListener("drop", (event) => {
    const dragged = railDragged ?? event.dataTransfer?.getData(RAIL_DRAG_TYPE);
    railDragged = null;
    clearRailMarks();
    if (!dragged) return;
    event.preventDefault();
    moveRail(dragged, id, railSide(button, event.clientY));
  });
}

function wireConfiguration(button: HTMLButtonElement): void {
  wireRailDrag(button);
  button.addEventListener("keydown", (event) => {
    if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      event.preventDefault();
      shiftRail(button.dataset.panel!, event.key === "ArrowUp" ? -1 : 1);
    } else if (event.key === "ContextMenu" || event.shiftKey && event.key === "F10") {
      event.preventDefault();
      manageRail(new MouseEvent("contextmenu", {
        clientX: button.getBoundingClientRect().left, clientY: button.getBoundingClientRect().bottom,
      }), button.id || undefined);
    }
  });
  button.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    manageRail(event, button.id || undefined);
  });
}

/// Le due icone shell, nell'ordine canonico.
const SHELL = [
  { id: "files", icon: "notes", label: "rail.notes", hint: "rail.notes.hint" },
  { id: "search", icon: "search", label: "rail.search", hint: "rail.search.hint" },
] as const;

/// Monta la rail: le icone shell in `#rail-shell`, dentro `#views-ribbon`.
/// Le view dichiarate si aggiungono dopo con `syncRail`.
export function mountRail(): Teardown {
  const shell = $("#rail-shell");
  defaultOrder = SHELL.map((each) => each.id);
  let disposed = false;
  const reads = new Race();
  const readChrome = () => reads.last(async (expected) => {
    // A machine configuration without a vault may not yet be available.
    let entries = await expected(settings().catch(() => null));
    if (!entries) return;
    const hidden = await expected(adoptLegacyChrome(
      LEGACY_RAIL,
      entries.find((entry) => entry.spec.key === RAIL_HIDDEN),
      legacyHidden,
    ));
    if (hidden) entries = entries.map((entry) => entry.spec.key === RAIL_HIDDEN ? { ...entry, value: hidden } : entry);
    if (!disposed) applyRailMachineSettings(entries);
  });
  const offSetting = onEvent("setting_changed", (event) => {
    if (event.key === CHROME_VERSION || event.key === RAIL_VISIBLE || event.key === RAIL_ORDER
      || event.key === RAIL_HIDDEN) {
      void readChrome();
    }
  });
  void readChrome();
  // Pulisce: il rimontaggio (un vault che si riapre) non deve accumulare.
  shell.replaceChildren();
  $("#views-ribbon").querySelectorAll(".rail-btn:not(.rail-btn-view)").forEach((button) => button.remove());

  for (const entry of SHELL) {
    const btn = createRailButton(entry.icon, entry.label, entry.hint);
    btn.dataset.panel = entry.id;
    btn.dataset.group = NAVIGATION_GROUP;
    btn.setAttribute("aria-pressed", String(entry.id === "files"));
    btn.addEventListener("click", () => railClick(entry.id));
    wireConfiguration(btn);
    shell.append(btn);
  }

  const manage = document.createElement("button");
  manage.type = "button";
  manage.className = "rail-btn rail-btn-manage";
  // L'icona «altro» del set, come il simulatore: non un carattere, che segue
  // il carattere dell'interfaccia e non la griglia delle icone.
  const more = iconEl("more");
  if (more) manage.append(more);
  manage.setAttribute("aria-haspopup", "menu");
  manage.setAttribute("aria-label", t("rail.manage"));
  setTooltip(manage, t("rail.manage"));
  manage.setAttribute("aria-expanded", "false");
  manage.addEventListener("click", (event) => manageRail(event, undefined, manage));
  shell.append(manage);
  arrangeRail();
  updateLabel();
  // I label della rail seguono la lingua. Si iscrivono qui e si smontano
  // col ritorno.
  const offLanguage = onLanguage(() => updateLabel());
  return () => {
    disposed = true;
    reads.cancel();
    offSetting();
    offLanguage();
  };
}

/// Aggiorna i label dei bottoni rail quando la lingua cambia.
function updateLabel(): void {
  const shell = $("#views-ribbon");
  for (const btn of shell.querySelectorAll<HTMLButtonElement>(".rail-btn:not(.rail-btn-view)")) {
    // Il nome accessibile è la frase («Il grafo dei collegamenti»), come prima:
    // l'icona non ha testo, e la parola sola dice meno di ciò che il bottone fa.
    const key = btn.dataset.hint ?? btn.dataset.label;
    if (key) labelRailButton(btn, t(key as never), btn.dataset.panel);
  }
  const manage = document.querySelector<HTMLButtonElement>("#views-ribbon .rail-btn-manage");
  if (manage) {
    manage.setAttribute("aria-label", t("rail.manage"));
    setTooltip(manage, t("rail.manage"));
  }
}

/// Nome e suggerimento di un'icona sono la stessa frase («Il grafo dei
/// collegamenti»); la scorciatoia che fa la stessa cosa si annuncia
/// (`aria-keyshortcuts`) ma non si legge nel suggerimento.
export function labelRailButton(btn: HTMLElement, name: string, panel?: string): void {
  btn.setAttribute("aria-label", name);
  const id = panel ? RAIL_COMMANDS[panel] : undefined;
  const binding = id ? allCommands().find((entry) => entry.id === id)?.binding ?? null : null;
  // Il suggerimento dice solo il nome, come `data-tip` del binario nel
  // simulatore (tree.js, riga 11); la scorciatoia resta per chi ascolta.
  setTooltip(btn, name);
  // Il suggerimento si legge (`⌘⇧E`), l'attributo si annuncia (`Meta+Shift+E`).
  const aria = ariaBinding(binding);
  if (aria) btn.setAttribute("aria-keyshortcuts", aria);
  else btn.removeAttribute("aria-keyshortcuts");
}

/// Riscrive i suggerimenti quando le scorciatoie cambiano.
export function refreshRailShortcuts(): void {
  updateLabel();
}

/// Riscopre le view dichiarate e aggiunge un bottone rail per ciascuna: prima
/// le view principali che si aprono senza argomenti, poi le view
/// `left_sidebar` montate in `#views-left`. Da chiamare dopo
/// `mountDeclaredViews`.
///
/// Non cabla id di feature: le view principali le legge dall'elenco che
/// `mountDeclaredViews` scrive, quelle di barra dal DOM di `#views-left`, che
/// riempie con i loro pannelli. Ogni pannello ha `data-view-id` e un titolo;
/// la rail ne fa un bottone icona.
export function syncRail(): void {
  const ribbon = $("#views-ribbon");
  const declared: string[] = [];
  // Rimuove i bottoni delle view dichiarate di un eventuale giro precedente:
  // le icone shell (dentro `#rail-shell`) non si toccano.
  for (const old of ribbon.querySelectorAll(".rail-btn-view")) {
    old.remove();
  }
  // Una view principale non è un pannello della barra: il clic la apre nel
  // riquadro col fuoco, come la palette e un `OpenView`, e il bottone non ha
  // uno stato «premuto» — la linguetta è nel riquadro, non qui.
  for (const spec of primaryViews()) {
    if (!opensWithoutParams(spec)) continue;
    const btn = createRailButton(spec.icon ?? "outline", "rail.notes", "rail.notes.hint");
    btn.classList.add("rail-btn-view", "rail-btn-main");
    btn.dataset.panel = spec.id;
    btn.dataset.group = MAIN_GROUP;
    btn.dataset.label = spec.title;
    btn.dataset.hint = spec.title;
    labelRailButton(btn, spec.title);
    btn.addEventListener("click", () => openPrimaryView(spec.id));
    ribbon.append(btn);
    wireConfiguration(btn);
    declared.push(spec.id);
  }
  const viewsLeft = $("#views-left");
  for (const panel of viewsLeft.querySelectorAll<HTMLElement>(
    ".declared-view-panel",
  )) {
    const viewId = panel.dataset.viewId;
    if (!viewId) continue;
    const title = panel.querySelector<HTMLElement>(".panel-title");
    const name = title?.textContent ?? viewId;
    const icon = title?.dataset.icon ?? "outline";
    const btn = createRailButton(icon, "rail.notes", "rail.notes.hint");
    btn.classList.add("rail-btn-view");
    btn.dataset.panel = viewId;
    btn.dataset.group = sideRailGroup(sidePanelView(viewId)?.order);
    btn.dataset.label = name;
    btn.dataset.hint = name;
    setTooltip(btn, name);
    btn.setAttribute("aria-label", name);
    btn.setAttribute("aria-pressed", "false");
    btn.addEventListener("click", () => railClick(viewId));
    ribbon.append(btn);
    wireConfiguration(btn);
    declared.push(viewId);
  }
  defaultOrder = [...SHELL.map((each) => each.id), ...declared];
  // R07: una view ancora valida sopravvive a refresh/cambio vault — si
  // rimostra l'ultimo pannello chiesto se esiste ancora, i file altrimenti.
  // Mai un azzeramento arbitrario: se l'utente stava su una view dichiarata
  // rimossa, `showPanel` ricade sui file da sé.
  showPanel(lastShownPanel());
  arrangeRail();
}

/// Crea un bottone rail: icona + aria-label + title, classe `.rail-btn`.
function createRailButton(
  icon: string,
  label: string,
  hint: string,
): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "rail-btn";
  btn.dataset.label = label;
  btn.dataset.hint = hint;
  labelRailButton(btn, t(hint as never));
  const svg = iconEl(icon) ?? iconEl("outline");
  if (svg) btn.append(svg);
  return btn;
}