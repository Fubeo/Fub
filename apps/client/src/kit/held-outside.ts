// Un clic fuori da una superficie in cui si è scritto senza confermare: la
// superficie resta, col fuoco nel campo e l'avviso di come uscirne
// (`kit/typed.ts`). Vale per i riquadri del kit e del vassoio, per i dialoghi e
// per le finestre col velo.
//
// Quel clic **si consuma**. Lasciato passare aprirebbe un altro riquadro al
// posto di questo, cambierebbe scheda o sposterebbe il cursore sotto un riquadro
// ancora aperto: il testo si perderebbe lo stesso, o la pagina cambierebbe
// dietro a una domanda in sospeso. Consumato, non succede niente oltre a ciò che
// l'avviso dice, e il gesto si ripete dopo Invio o Esc.
import { belongsTo, onWindowControls } from "./layers";
import { heldIn, keepTyped } from "./typed";
import { openLifetime, type Lifetime } from "../ui/lifetime";

/// Gli eventi che seguono un `pointerdown` nello stesso gesto.
const REST = ["mousedown", "pointerup", "mouseup", "click", "auxclick", "contextmenu"] as const;

/// Il gesto che si sta consumando.
let gesture: Lifetime | null = null;

/// Ferma `event`, che comincia un gesto, e tutto ciò che ne segue fino al
/// prossimo gesto. `onClick` riceve il clic con cui finisce.
export function swallowGesture(event: Event, onClick?: (click: MouseEvent) => void): void {
  gesture?.close();
  const own = openLifetime();
  gesture = own;
  const stop = (each: Event): void => {
    each.preventDefault();
    each.stopImmediatePropagation();
  };
  const rest = (each: Event): void => {
    // Un clic senza puntatore (Invio su un pulsante, o fatto dal programma) non
    // è di questo gesto.
    if (each.type === "click" && (each as MouseEvent).detail === 0) return;
    stop(each);
    if (each.type === "click") onClick?.(each as MouseEvent);
  };
  stop(event);
  for (const type of REST) own.listen(window, type, rest, { capture: true });
  for (const type of ["pointerdown", "keydown"] as const) own.listen(window, type, () => own.close(), { capture: true });
}

/// Dove un gesto o il fuoco non riguardano la superficie: i pulsanti della
/// finestra, gli avvisi (si leggono e si chiudono col testo ancora aperto) e i
/// menu.
function apart(target: EventTarget | null): boolean {
  return onWindowControls(target)
    || (target instanceof Element && target.closest(".toast-stack, .toast, .context-menu") !== null);
}

/// Vero se `target` sta in una finestra modale aperta sopra `root`, o sul suo
/// velo: `root` le sta sotto, e quel gesto è della finestra.
function above(target: EventTarget | null, root: Element): boolean {
  if (!(target instanceof Element)) return false;
  const modal = target.closest(MODAL) ?? (target.matches(".kit-dialog-scrim") ? target.querySelector(MODAL) : null);
  return modal !== null && !belongsTo(root, modal);
}

const MODAL = '[aria-modal="true"]';

/// Vero se il gesto fuori da `root` non la deve chiudere: tiene del testo.
export function staysOpen(root: Element, event: Event): boolean {
  const form = heldIn(root);
  if (!form) return false;
  if (apart(event.target) || above(event.target, root)) return true;
  swallowGesture(event);
  keepTyped(form);
  return true;
}

/// Vero se `root` non si chiude per il fuoco andato su `next`: il fuoco torna
/// nel campo. Lo decide un giro dopo, perché chi conferma può spostare il fuoco
/// un attimo prima di chiudere; allora `leave` chiude, come sempre, se intanto il
/// testo non c'è più. Una finestra aperta sopra il fuoco se lo tiene, e quando
/// si chiude lo rende. `own` è la vita di `root`.
export function keepsFocus(own: Lifetime, root: Element, next: EventTarget | null, leave: () => void): boolean {
  if (!heldIn(root)) return false;
  if (apart(next) || above(next, root)) return true;
  const timer = setTimeout(() => {
    if (belongsTo(root.ownerDocument.activeElement, root)) return;
    const form = heldIn(root);
    if (form) keepTyped(form);
    else leave();
  }, 0);
  own.add(() => clearTimeout(timer));
  return true;
}
