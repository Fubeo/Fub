// La spunta di una voce: una regola di presentazione dei nodi dichiarativi.
//
// Una casella (`checkbox`) nella stessa riga di una voce d'elenco, o figlia di
// una voce d'albero, seleziona **quella** voce: il pannello Tag ne mette una
// accanto a ogni tag. Il suo nome («Seleziona #lavoro») serve a chi legge lo
// schermo, ma scritto accanto a ogni riga ripeterebbe la voce che sta lì
// vicino. Resta il nome della casella, si nasconde alla vista (`data-tick`,
// vestito dalla struttura) e diventa il suggerimento, quello della shell.
//
// Una casella da sola, come quella dei compiti, non è la spunta di niente: la
// sua etichetta resta dove si vede.
import { setTooltip } from "./tooltip";

/// Segna le spunte di `item`: una riga che contiene una voce d'elenco, o una
/// voce d'albero. Si richiama a ogni disegno e riconciliazione: il nome può
/// cambiare, e il suggerimento lo segue.
export function markItemTicks(item: HTMLElement): void {
  const boxes = item.classList.contains("ui-tree-item")
    ? item.querySelectorAll<HTMLElement>(":scope > .ui-children > .ui-checkbox")
    : item.querySelector(":scope > .ui-list-item")
      ? item.querySelectorAll<HTMLElement>(":scope > .ui-checkbox")
      : [];
  for (const box of boxes) {
    box.dataset.tick = "";
    const input = box.querySelector<HTMLElement>("input");
    const name = box.querySelector(":scope > .ui-field-label")?.textContent ?? "";
    if (input && name !== "") setTooltip(input, name);
  }
}
