// La voce che si apre (`fub_abi::ui::DISCLOSURE_NS`).
//
// Come la domanda di `ui/node.ts` (`CONFIRM_NS`), un `Custom` il cui
// `fallback` è tutto: la voce, disegnata e riconciliata come ogni altra. Il
// nodo aggiunge ciò che una voce d'elenco non sa dire (UX-032): che si apre,
// col triangolo delle sezioni (la pelle, `.ui-disclosure`), e se adesso è
// aperta, con `aria-expanded` sulla voce che riceve il fuoco. Invio e Spazio
// la aprono già: è `activatable`.

import { focusLost } from "./a11y";

/// Il `ns` del nodo, gemello di `fub_abi::ui::DISCLOSURE_NS`.
export const DISCLOSURE_NS = "fub.disclosure";

/// Dice sulla voce se è aperta. Un payload che non regge la forma è una voce
/// chiusa: il segno resta, e il clic fa ciò che il provider ha deciso.
///
/// `hadFocus` dice se la voce aveva il fuoco prima del ridisegno. Una voce
/// d'elenco cambiata si rifà, e quella vecchia se ne va col fuoco: chi l'ha
/// aperta con Invio lo ritrova sulla stessa voce, e un secondo Invio la chiude.
export function markDisclosure(el: HTMLElement, payload: unknown, hadFocus = false): void {
  el.classList.add("ui-disclosure");
  const expanded = !!payload && typeof payload === "object"
    && (payload as { expanded?: unknown }).expanded === true;
  const item = el.firstElementChild;
  if (!(item instanceof HTMLElement)) return;
  item.setAttribute("aria-expanded", String(expanded));
  if (hadFocus && focusLost()) item.focus();
}
