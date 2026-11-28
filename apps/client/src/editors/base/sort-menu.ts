// **Il menu di «Ordina»** della barra della Base, come `#b-s` del prototipo
// (`PLAN-ui/editor.html`, `openMenu` di «Ordina per»): una voce per colonna,
// ognuna col suo sottomenu Crescente e Decrescente. La scelta sostituisce
// l'ordinamento della vista con quel solo criterio. Più criteri restano
// possibili dal menu dell'intestazione di colonna, che ne aggiunge uno, e le
// etichette sotto la barra li tolgono uno per uno.
//
// Dopo le colonne, separato, «Raggruppa» (una scelta della superficie che il
// prototipo non ha): i suoi controlli sono della superficie, e il menu li
// rispecchia senza possederli.
import { t } from "../../i18n/strings";
import type { MenuItem } from "../../ui/menu";
import { sameKey, sortValue, type SortEntry } from "./sort";

export interface SortMenuInput {
  /// L'ordinamento di adesso della vista: il primo criterio ha la spunta.
  readonly sort: readonly SortEntry[];
  /// Le colonne per cui si può ordinare, nell'ordine del menu.
  readonly keys: readonly string[];
  readonly label: (key: string) => string;
  readonly icon: (key: string) => string;
  /// Il file si può riscrivere: senza, le voci si vedono e non si attivano.
  readonly writable: boolean;
  /// Scrive la chiave `sort` della vista.
  readonly write: (value: unknown) => void;
  /// I controlli di «Raggruppa» della superficie, o `null` se la vista non si
  /// raggruppa.
  readonly grouping: HTMLElement | null;
}

/// Le voci del menu di «Ordina».
export function sortMenuItems(input: SortMenuInput): MenuItem[] {
  const first = input.sort[0];
  const items: MenuItem[] = input.keys.map((key) => {
    const direction = (descending: boolean): MenuItem => ({
      label: t(descending ? "base.sort.desc" : "base.sort.asc"),
      icon: "base-sort",
      choice: "radio",
      checked: first !== undefined && sameKey(first.key, key) && first.descending === descending,
      run: () => input.write(sortValue([{ key, descending }])),
    });
    return { label: input.label(key), icon: input.icon(key), submenu: true, disabled: !input.writable, items: [direction(false), direction(true)] };
  });
  items.push(...groupingItems(input.grouping));
  return items;
}

/// «Raggruppa» e «Ordine dei gruppi» come sottomenu, dalle due tendine della
/// superficie: scegliere una voce cambia la tendina e le manda `change`,
/// come se la persona l'avesse scelta lì. Una tendina nascosta (la vista non
/// si raggruppa, o non ha gruppi da ordinare) non dà voce.
function groupingItems(grouping: HTMLElement | null): MenuItem[] {
  if (grouping === null || grouping.hidden) return [];
  const out: MenuItem[] = [];
  const mirror = (select: HTMLSelectElement | null, label: string, icon: string): void => {
    if (select === null || select.hidden || select.options.length === 0) return;
    out.push({
      label, icon, submenu: true, separator: out.length === 0, disabled: select.disabled,
      items: [...select.options].map((option) => ({
        label: option.textContent ?? option.value,
        choice: "radio" as const,
        checked: option.value === select.value,
        run: () => {
          if (select.value === option.value) return;
          select.value = option.value;
          select.dispatchEvent(new Event("change"));
        },
      })),
    });
  };
  mirror(grouping.querySelector<HTMLSelectElement>("select.base-group-by"), t("base.group.by"), "base-group");
  mirror(grouping.querySelector<HTMLSelectElement>("select.base-group-order"), t("base.group.order"), "base-sort");
  return out;
}
