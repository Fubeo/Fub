// La barra delle schede dell'ispettore: gruppi, contesto e «altre».
//
// Le schede sono tante (tredici con una nota aperta), tutte icone uguali: in
// una riga sola scendevano a 16 px, sotto il bersaglio minimo, e non dicevano
// quali parlano della nota e quali del vault (UX-008, UX-009). Qui:
//
// - due gruppi, in quest'ordine: le viste che seguono la nota a fuoco
//   (`data-follows` con `document`) e le altre, del vault; fra i due una riga;
// - senza una nota aperta le schede della nota non si vedono, se c'è almeno
//   una scheda del vault da mostrare al loro posto;
// - una scheda non scende sotto `TAB_MIN`: quelle che non ci stanno vanno nel
//   menu «Altre schede», e la scheda accesa resta sempre in vista.
//
// Chi possiede la scelta (quale scheda è accesa, cosa si ricorda) resta
// `views.ts`: questo modulo dice solo quali bottoni si vedono.
import { t } from "../i18n/strings";
import { iconEl } from "./icons";
import { openLifetime } from "./lifetime";
import { showContextMenu, type MenuItem } from "./menu";
import { setTooltip } from "./tooltip";

/// La larghezza minima di una scheda: il bersaglio di WCAG 2.5.8.
export const TAB_MIN = 24;

export type InspectorGroup = "note" | "vault";

/// Il gruppo di un pannello dell'ispettore: della nota se la sua vista segue
/// il documento a fuoco, altrimenti del vault.
export function inspectorGroup(panel: HTMLElement): InspectorGroup {
  return panel.dataset.follows?.split(" ").includes("document") ? "note" : "vault";
}

/// I pannelli nell'ordine della barra: prima quelli della nota, poi quelli del
/// vault, ciascun gruppo nell'ordine in cui è arrivato.
export function orderByGroup(panels: readonly HTMLElement[]): HTMLElement[] {
  return [...panels.filter((p) => inspectorGroup(p) === "note"), ...panels.filter((p) => inspectorGroup(p) === "vault")];
}

/// Quali schede stanno in vista. `available` sono gli indici delle schede che
/// il contesto ammette, in ordine; `room` lo spazio della barra in px più un
/// passo vuoto (`n` schede ci stanno se `n * slot <= room`); `slot` il passo di
/// una scheda, `TAB_MIN` più lo spazio fra due schede. Quando non ci stanno
/// tutte, un posto va al bottone «altre» e la scheda accesa prende l'ultimo
/// posto se non era già fra le prime. Lo spazio non misurato (`room <= 0`: la
/// barra è nascosta o non ancora disposta) le mostra tutte.
export function fitTabs(available: readonly number[], active: number, room: number, slot: number): number[] {
  if (room <= 0 || slot <= 0 || available.length * slot <= room) return [...available];
  const fit = Math.max(1, Math.floor(room / slot) - 1);
  const shown = available.slice(0, fit);
  if (available.includes(active) && !shown.includes(active)) shown[shown.length - 1] = active;
  return shown.sort((a, b) => available.indexOf(a) - available.indexOf(b));
}

export interface InspectorBarOptions {
  /// La barra: il pozzetto che le schede riempiono, e dove sta il bottone «altre».
  readonly tray: HTMLElement;
  /// Il `tablist` dentro la barra, che porta le schede.
  readonly list: HTMLElement;
  readonly tabs: readonly HTMLButtonElement[];
  readonly groups: readonly InspectorGroup[];
  /// Il nome e la figura di ogni scheda, per il menu «altre».
  readonly names: readonly string[];
  readonly icons: readonly string[];
  readonly active: () => number;
  readonly hasNote: () => boolean;
  /// Una scheda scelta dal menu «altre»: la sceglie chi possiede la scelta.
  readonly onPick: (index: number) => void;
}

export interface InspectorBar {
  /// Ridispone la barra: contesto, gruppi, spazio. Si richiama quando cambia
  /// la scheda accesa o la nota a fuoco.
  refresh(): void;
  /// Gli indici delle schede che il contesto ammette (in vista o nel menu).
  available(): number[];
  dispose(): void;
}

export function createInspectorBar(options: InspectorBarOptions): InspectorBar {
  const { tray, list, tabs, groups } = options;
  const firstVault = groups.indexOf("vault");
  // La riga fra i gruppi: decorativa, il `tablist` ammette solo schede.
  const separator = document.createElement("span");
  separator.className = "inspector-tabs-sep";
  separator.setAttribute("aria-hidden", "true");
  separator.hidden = true;
  if (firstVault > 0) list.insertBefore(separator, tabs[firstVault]!);

  const more = document.createElement("button");
  more.type = "button";
  more.className = "inspector-more";
  more.hidden = true;
  more.setAttribute("aria-haspopup", "menu");
  more.setAttribute("aria-expanded", "false");
  more.setAttribute("aria-label", t("inspector.more"));
  setTooltip(more, t("inspector.more"));
  const moreIcon = iconEl("more");
  if (moreIcon) more.append(moreIcon);
  tray.append(more);

  let overflow: number[] = [];

  function available(): number[] {
    const hideNote = !options.hasNote() && firstVault >= 0;
    return tabs.map((_, i) => i).filter((i) => !(hideNote && groups[i] === "note"));
  }

  function room(withSeparator: boolean): { room: number; slot: number } {
    const width = tray.clientWidth;
    if (width <= 0) return { room: 0, slot: 0 };
    const style = getComputedStyle(tray);
    const gap = parseFloat(style.columnGap) || 0;
    let space = width - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0) + gap;
    if (withSeparator) {
      const sep = getComputedStyle(separator);
      space -= separator.getBoundingClientRect().width + (parseFloat(sep.marginLeft) || 0) + (parseFloat(sep.marginRight) || 0) + gap;
    }
    return { room: space, slot: TAB_MIN + gap };
  }

  function refresh(): void {
    // La scheda accesa si vede anche fuori dal suo contesto: l'ha chiesta un
    // comando, e un pannello aperto senza la sua scheda non si capirebbe.
    const lit = options.active();
    const context = available();
    const allowed = tabs.map((_, i) => i).filter((i) => i === lit || context.includes(i));
    const bothGroups = allowed.some((i) => groups[i] === "note") && allowed.some((i) => groups[i] === "vault");
    // La riga si misura in vista: poi resta solo se dopo il taglio ci sono
    // ancora schede di tutti e due i gruppi.
    separator.hidden = !bothGroups;
    const measure = room(bothGroups);
    const shown = fitTabs(allowed, lit, measure.room, measure.slot);
    overflow = allowed.filter((i) => !shown.includes(i));
    tabs.forEach((tab, i) => {
      tab.hidden = !shown.includes(i);
    });
    separator.hidden = !(shown.some((i) => groups[i] === "note") && shown.some((i) => groups[i] === "vault"));
    more.hidden = overflow.length === 0;
  }

  function openMenu(): void {
    if (overflow.length === 0) return;
    const named = overflow.some((i) => groups[i] === "note") && overflow.some((i) => groups[i] === "vault");
    const items: MenuItem[] = overflow.map((i) => ({
      label: options.names[i]!,
      icon: options.icons[i]!,
      ...(named ? { group: t(groups[i] === "note" ? "inspector.group_note" : "inspector.group_vault"), heading: true } : {}),
      run: () => options.onPick(i),
    }));
    more.setAttribute("aria-expanded", "true");
    showContextMenu(more, items, {
      label: t("inspector.more"),
      onClose: () => more.setAttribute("aria-expanded", "false"),
    });
  }
  // Il clic su «altre» e la misura del pozzetto vivono quanto la barra.
  const life = openLifetime();
  life.listen(more, "click", openMenu);
  if (typeof ResizeObserver !== "undefined") {
    const sized = new ResizeObserver(() => refresh());
    sized.observe(tray);
    life.add(() => sized.disconnect());
  }

  return { refresh, available, dispose: () => life.close() };
}
