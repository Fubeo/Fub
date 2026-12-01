// «Apri» nella testata di una scheda di file (UX-718). Il doppio clic su una
// nota la fa scrivere sul posto; per aprirla intera, nel suo editor, c'era
// solo il menu della scheda. Il pulsante sta prima di →, compare come lui (al
// passaggio, col fuoco, con la scheda scelta) e fa ciò che fa «Apri il file»
// del menu; con Ctrl (Cmd) apre a lato. Il gesto lo prende la testata
// (`data-card-open`), come ↗ di un estratto, che ha già il suo pulsante e non
// prende questo.

import { modifierName } from "../../ui/commands";
import { t } from "../../i18n/strings";

/**
 * Mette, aggiorna o toglie «Apri» nella testata `handle`, subito prima di
 * `before` (→). `name` è il nome del file da dire a chi legge, `null` se la
 * scheda non si apre così; `beside` dice se Ctrl+clic apre a lato.
 */
export function syncCardOpen(handle: HTMLElement, before: Element | null, name: string | null, beside: boolean): void {
  let open = handle.querySelector<HTMLButtonElement>(":scope > .canvas-node-open");
  if (name === null) {
    open?.remove();
    return;
  }
  if (!open) {
    open = document.createElement("button");
    open.type = "button";
    open.className = "canvas-node-open";
    open.dataset.cardOpen = "";
  }
  const text = t("canvas.card.open");
  if (open.textContent !== text) open.textContent = text;
  const label = beside
    ? t("canvas.card.open_beside_hint", { name, mod: modifierName("mod") ?? "Ctrl" })
    : t("canvas.card.open_name", { name });
  if (open.getAttribute("aria-label") !== label) {
    open.setAttribute("aria-label", label);
    open.title = label;
  }
  const anchor = before !== null && before.parentElement === handle ? before : null;
  if (open.nextElementSibling !== anchor || open.parentElement !== handle) handle.insertBefore(open, anchor);
}
