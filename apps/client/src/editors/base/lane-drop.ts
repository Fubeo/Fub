// Una corsia della bacheca come bersaglio del trascinamento di una scheda:
// sotto la scheda si accende (`data-over`, il bordo d'accento della pelle,
// come `.lane.over` del prototipo), il rilascio la sposta. Come il giorno del
// calendario (`calendar.ts`).

import { BASE_DOC_MIME } from "./calendar";

/// Fa di `lane` un bersaglio: `drop` riceve il documento della scheda lasciata.
export function laneDropTarget(lane: HTMLElement, drop: (doc: string) => void): void {
  const clear = () => {
    delete lane.dataset.over;
  };
  lane.addEventListener("dragover", (event) => {
    event.preventDefault();
    lane.dataset.over = "true";
  });
  lane.addEventListener("dragleave", (event) => {
    const next = event.relatedTarget instanceof Node ? event.relatedTarget : null;
    if (!next || !lane.contains(next)) clear();
  });
  lane.addEventListener("drop", (event) => {
    event.preventDefault();
    clear();
    drop(event.dataTransfer?.getData(BASE_DOC_MIME) ?? "");
  });
}
