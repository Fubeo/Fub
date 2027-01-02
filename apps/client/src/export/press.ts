// Il pannello dello spazio «Esporta in PDF» si rifà da capo a ogni scelta, e
// un campo scritto consegna la sua quando perde il fuoco: cioè mentre il
// puntatore è ancora giù sul controllo dopo. Rifatto in quel momento, il
// controllo premuto non c'è più quando il dito si alza, e il clic va perso.
// Finché il puntatore è giù il ridisegno aspetta; arriva col clic, prima che
// il controllo risponda, o poco dopo che il dito si è alzato altrove.
// Il tasto Tab è lo stesso caso: il campo consegna prima che il fuoco passi,
// e il controllo a cui passava sparirebbe.

import type { Lifetime } from "../ui/lifetime";
import { isTab } from "../kit/sign-key";

/// Quanto si aspetta il clic dopo che il puntatore si è alzato: col tocco
/// arriva in un giro suo.
export const CLICK_WAIT_MS = 80;

/// I controlli che aprono qualcosa attaccato a sé: rifarli sotto un menu
/// aperto toglierebbe il posto a cui il fuoco torna, e sotto la scelta di un
/// colore del sistema la chiuderebbe. Il ridisegno li aspetta: arriva con la
/// scelta fatta, o col gesto dopo.
function opens(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  const control = target.closest("label")?.querySelector("input") ?? target;
  return control.matches("input[type=color]") || target.closest("[aria-haspopup]") !== null;
}

export interface PressGate {
  /// Vero se il ridisegno deve aspettare: `redraw` parte quando si può.
  hold(): boolean;
}

/// Tiene d'occhio il puntatore su `element`. `redraw` si chiama una volta
/// sola, e solo se qualcuno ha chiesto di aspettare.
export function pressGate(element: HTMLElement, lifetime: Lifetime, redraw: () => void): PressGate {
  let down = false;
  let waiting = false;
  let timer = 0;
  const release = () => {
    window.clearTimeout(timer);
    down = false;
    if (!waiting) return;
    waiting = false;
    redraw();
  };
  const releaseSoon = () => {
    if (!down && !waiting) return;
    window.clearTimeout(timer);
    timer = window.setTimeout(release, CLICK_WAIT_MS);
  };
  lifetime.listen(element, "pointerdown", () => {
    window.clearTimeout(timer);
    down = true;
  }, { capture: true });
  // Il clic è arrivato: il controllo risponde su un pannello che si può
  // rifare, e il ridisegno rimasto indietro lo segue se non l'ha già fatto.
  lifetime.listen(element, "click", (event) => {
    window.clearTimeout(timer);
    down = false;
    if (waiting && !opens(event.target)) timer = window.setTimeout(release, 0);
  }, { capture: true });
  lifetime.listen(element, "keydown", (event) => {
    if (!isTab(event) || down) return;
    down = true;
    timer = window.setTimeout(release, 0);
  }, { capture: true });
  lifetime.listen(window, "pointerup", releaseSoon, { capture: true });
  lifetime.listen(window, "pointercancel", release, { capture: true });
  // Un puntatore alzato fuori dalla finestra non lo dice a nessuno.
  lifetime.listen(window, "blur", release);
  lifetime.add(() => window.clearTimeout(timer));
  return {
    hold() {
      waiting = down;
      return down;
    },
  };
}
