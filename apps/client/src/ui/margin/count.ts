// La nota piccola accanto al nome del riquadro (`.box-n`), quella che nel
// prototipo è il primo valore di `boxBody` (`margin.js`): quante cose elenca
// il riquadro, o il mese per il calendario.
//
// Si legge da ciò che la vista ha disegnato, senza un contratto nuovo, e solo
// dove quel disegno dice il numero giusto: un elenco tagliato («Mostra altre»,
// i Compiti oltre il loro tetto) tace, perché un numero più basso del vero
// sarebbe peggio di nessun numero. Grafo locale, PDF e media hanno una vista
// scritta qui e la nota la mettono loro.
import { t, type Key } from "../../i18n/strings";
import type { Lifetime } from "../lifetime";

/// Le voci di un elenco, o `null` se ne mostra solo una parte.
function items(list: Element | null): number | null {
  if (!list) return 0;
  return list.querySelector(":scope > .ui-list-more") ? null : list.childElementCount;
}

const part = (body: HTMLElement, key: string): number | null =>
  items(body.querySelector(`.ui-section[data-key="${key}"] > .ui-children > .ui-list`));

const COUNTS: Readonly<Record<string, (body: HTMLElement) => number | string | null>> = {
  // Ogni titolo è un `treeitem` (`build_outline_view`), a qualunque livello.
  outline: (body) => body.querySelectorAll(".ui-tree [role=treeitem]").length,
  // Chi cita la nota più chi è citato, come `linksIn` + `linksOut`: le
  // proprietà e le menzioni senza link hanno il numero nel loro titolo.
  backlinks: (body) => {
    const incoming = part(body, "incoming");
    const outgoing = part(body, "outgoing");
    return incoming === null || outgoing === null ? null : incoming + outgoing;
  },
  // L'albero dice le versioni, anche quelle nella riga piegata. Una nota senza
  // versioni disegna un vuoto al suo posto, e il numero di prima se ne va.
  history: (body) => body.querySelector<HTMLElement>(".history-tree")?.dataset.count ?? null,
  // Una proprietà è una riga con la sua chiave; i bottoni in testa non ne hanno.
  properties: (body) => body.querySelectorAll(":scope > .ui-stack > .ui-stack[data-dir=row][data-key]").length,
  // Solo compiti aperti. Una riga di testo sotto i gruppi dice che la lista è
  // tagliata (`SHOWN`, `NOTES_MANY` di `tasks.rs`).
  tasks: (body) =>
    body.querySelector(":scope > .ui-stack > .ui-text") ? null : body.querySelectorAll(".ui-section .ui-checkbox").length,
  // Una spunta per tag, nell'elenco e nell'albero, dove i rami non sono tag.
  tags: (body) => (body.querySelector(".ui-list-more") ? null : body.querySelectorAll('.ui-checkbox[data-key^="select:"]').length),
  // Il primo elenco sono le ricerche salvate, il secondo i risultati di una.
  queries: (body) => items(body.querySelector(":scope > .ui-stack > .ui-list")),
  backup: (body) => items(body.querySelector(":scope > .ui-stack > .ui-list")),
  // `MESI[m].slice(0, 3)` del prototipo, dal primo giorno del mese disegnato.
  calendar: (body) => {
    const month = Number(body.querySelector<HTMLElement>(".cal-day:not([data-out])")?.dataset.day?.slice(5, 7));
    return month >= 1 && month <= 12 ? t(`calendario.mese.${month}` as Key).slice(0, 3) : null;
  },
};

/// Tiene la nota al passo con ciò che la vista disegna. Zero non si scrive: il
/// riquadro vuoto lo dice già a parole.
export function countBox(viewId: string, panel: HTMLElement, body: HTMLElement, life: Lifetime): void {
  const count = Object.prototype.hasOwnProperty.call(COUNTS, viewId) ? COUNTS[viewId] : undefined;
  const badge = panel.querySelector<HTMLElement>(":scope > header.box-h > .box-n");
  if (!count || !badge) return;
  const sync = (): void => {
    const text = String(count(body) || "");
    if (badge.textContent !== text) badge.textContent = text;
  };
  sync();
  if (typeof MutationObserver === "undefined") return;
  const mo = new MutationObserver(sync);
  mo.observe(body, { childList: true, subtree: true });
  life.add(() => mo.disconnect());
}
