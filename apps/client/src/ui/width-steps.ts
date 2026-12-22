// Le soglie di larghezza del riquadro e del suo foglio, scritte come attributi.
//
// La pelle stringe il riquadro (`.pane`) e il foglio dell'editor
// (`.pane-editor`) sotto certe larghezze: la testata perde la cartella, la
// barra multifunzione si fa più fitta, la nota perde margine. Erano domande
// `@container pane` e `@container sheet`. In WebKitGTK, il motore dell'app
// Debian, un contenitore di query che cambia larghezza fa ricalcolare lo stile
// di tutto ciò che contiene, anche di un solo pixel: aprire la barra laterale
// sopra un foglio di 3000 righe costava 20–30 ms di stile, trascinare un
// divisorio altrettanto a ogni fotogramma (misure nella segnalazione delle
// aree, «Foglio grande, barra laterale»).
//
// Qui un solo `ResizeObserver` segue i riquadri e i fogli e scrive le soglie
// passate: `data-sotto` elenca quelle con la larghezza minore o uguale
// (come `max-width`), `data-sopra` quelle con la larghezza maggiore o uguale
// (come `min-width`). L'attributo cambia solo quando si passa una soglia, e
// solo allora lo stile si ricalcola. La pelle scrive
// `:where(.pane-editor[data-sotto~="560px"]) .x`: `:where` lascia la
// specificità della regola quella che aveva dentro la domanda.
//
// Le soglie sono quelle che la pelle usa: `width-steps.test.ts` controlla che
// ogni soglia scritta nei fogli di stile sia in questo elenco, e che non
// torni una domanda `@container pane` o `@container sheet`.

/// Le soglie «al massimo», nell'unità con cui le scrive la pelle.
export const STEPS_BELOW = ["240px", "350px", "420px", "430px", "480px", "540px", "560px", "620px", "700px", "900px", "940px", "40rem"] as const;
/// Le soglie «almeno».
export const STEPS_ABOVE = ["941px", "1181px"] as const;

/// Una soglia in pixel: `rem` vale la dimensione del carattere della radice,
/// come nelle domande di contenitore.
function pixels(step: string, remPx: number): number {
  const value = Number.parseFloat(step);
  return step.endsWith("rem") ? value * remPx : value;
}

/// Gli attributi per la larghezza `width` (in pixel, quella del contenuto,
/// come la misura una domanda di contenitore).
export function widthSteps(width: number, remPx: number): { below: string; above: string } {
  return {
    below: STEPS_BELOW.filter((step) => width <= pixels(step, remPx)).join(" "),
    above: STEPS_ABOVE.filter((step) => width >= pixels(step, remPx)).join(" "),
  };
}

/// Se `element` (un riquadro o un foglio seguito) è largo al massimo `step`:
/// per chi, sotto una soglia, sposta un comando e non solo il suo aspetto.
export function isBelow(element: HTMLElement, step: (typeof STEPS_BELOW)[number]): boolean {
  return (element.dataset.sotto ?? "").split(" ").includes(step);
}

let observer: ResizeObserver | null = null;
/// Gli elementi seguiti, con l'ultima larghezza vera (zero finché non si sa).
const followed = new Map<HTMLElement, number>();
/// Un elemento largo 1rem, fuori vista e seguito dallo stesso osservatore:
/// cambia larghezza quando cambia il carattere della radice (un tema, un
/// frammento CSS), e allora le soglie in `rem` si ricalcolano anche se nessun
/// riquadro ha cambiato larghezza.
let ruler: HTMLElement | null = null;

function rootRem(): number {
  return Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
}

function write(element: HTMLElement, width: number, remPx: number): void {
  const { below, above } = widthSteps(width, remPx);
  // Lo stesso valore non si riscrive: anche un attributo uguale invalida lo
  // stile di chi lo legge.
  if (element.dataset.sotto !== below) element.dataset.sotto = below;
  if (element.dataset.sopra !== above) element.dataset.sopra = above;
}

function forget(element: HTMLElement): void {
  observer?.unobserve(element);
  followed.delete(element);
  // L'ultimo seguito se ne va: l'osservatore e il righello con lui, e il
  // prossimo `followWidthSteps` li ricrea.
  if (followed.size === 0) {
    observer?.disconnect();
    observer = null;
    ruler?.remove();
    ruler = null;
  }
}

function notified(entries: ResizeObserverEntry[]): void {
  const remPx = rootRem();
  let remChanged = false;
  for (const entry of entries) {
    const target = entry.target as HTMLElement;
    if (target === ruler) {
      remChanged = true;
      continue;
    }
    if (!target.isConnected) {
      forget(target);
      continue;
    }
    const width = entry.contentBoxSize?.[0]?.inlineSize ?? entry.contentRect.width;
    // Nascosto (una superficie messa da parte, un riquadro chiuso) misura
    // zero: si tengono le soglie dell'ultima larghezza vera, che tornano
    // giuste quando riappare.
    if (width > 0) {
      followed.set(target, width);
      write(target, width, remPx);
    }
  }
  if (!remChanged) return;
  for (const [element, width] of followed) {
    if (!element.isConnected) forget(element);
    else if (width > 0) write(element, width, remPx);
  }
}

/// Segue la larghezza di `element` finché resta nel documento. Chiamarla di
/// nuovo sullo stesso elemento non fa niente. Un elemento tolto dal documento
/// mentre si vedeva smette di essere seguito alla notifica che segue (la sua
/// larghezza va a zero); uno tolto quando era già nascosto non ne riceve:
/// chi lo toglie chiama `unfollowWidthSteps`.
export function followWidthSteps(element: HTMLElement): void {
  if (followed.has(element) || typeof ResizeObserver === "undefined") return;
  followed.set(element, 0);
  if (!observer) observer = new ResizeObserver(notified);
  if (!ruler) {
    ruler = document.createElement("div");
    ruler.setAttribute("aria-hidden", "true");
    ruler.style.cssText =
      "position:absolute;top:0;left:0;width:1rem;height:0;overflow:hidden;visibility:hidden;pointer-events:none";
    document.body.append(ruler);
    observer.observe(ruler);
  }
  observer.observe(element);
}

/// Smette di seguire `element`.
export function unfollowWidthSteps(element: HTMLElement): void {
  if (followed.has(element)) forget(element);
}
