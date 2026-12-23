// F6 e Maiusc+F6: il fuoco da una zona della finestra alla seguente, come in
// Office. Le zone sono il pannello dei file, ogni foglio nell'ordine in cui
// è diviso, l'ispettore e la banda di stato; una zona chiusa non si conta. Un
// foglio può averne di sue (la barra e la pagina di un documento): le gira lui,
// poi si va avanti.
import { focusEditor, stepSurfaceZone } from "../../state/document-controller";
import { focusPane } from "../../state/layout";
import { takingFocus } from "../../state/leave-pane";
import { focusZone } from "../../ui/a11y";
import { landOnPane } from "./pane-focus";

interface Zone {
  readonly element: HTMLElement;
  /** L'id del foglio, che può avere zone sue; `null` per le altre zone. */
  readonly pane: string | null;
}

/** Le zone aperte adesso, nell'ordine di F6. */
export function zones(): Zone[] {
  const ring: Zone[] = [];
  const add = (element: HTMLElement | null, pane: string | null = null): void => {
    if (element && !element.closest("[hidden]")) ring.push({ element, pane });
  };
  add(document.getElementById("sidebar"));
  for (const pane of document.querySelectorAll<HTMLElement>(".pane[data-pane]")) add(pane, pane.dataset.pane ?? "");
  add(document.getElementById("right-pane"));
  add(document.getElementById("status-band"));
  return ring;
}

/** Porta il fuoco alla zona seguente (`1`) o a quella prima (`-1`). */
export function stepZone(step: 1 | -1): void {
  const ring = zones();
  if (ring.length === 0) return;
  const at = ring.findIndex((zone) => zone.element.contains(document.activeElement));
  // Il fuoco dichiarato segue quello vero: le zone si chiedono al foglio dove
  // si sta.
  const here = at >= 0 ? ring[at]!.pane : null;
  if (here !== null) {
    focusPane(here);
    if (stepSurfaceZone(step) === true) return;
  }
  const from = at < 0 ? (step > 0 ? -1 : 0) : at;
  enter(ring[(from + step + ring.length) % ring.length]!, step);
}

function enter(zone: Zone, step: 1 | -1): void {
  const { pane, element } = zone;
  if (pane === null) {
    focusZone(element);
    return;
  }
  void takingFocus(() => {
    focusPane(pane);
    // Da fuori, la superficie entra dalla sua prima zona (o dall'ultima, tornando
    // indietro); senza zone sue prende il fuoco come sempre.
    if (stepSurfaceZone(step) === true) return;
    focusEditor();
    landOnPane(element);
    if (!element.contains(document.activeElement)) focusZone(element);
  });
}
