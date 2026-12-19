// Il suggerimento della shell: un solo elemento, acceso dal fuoco o dal puntatore.
// Il testo è della shell; la pelle che lo veste sta in theme/scrittoio/skin/controls.css.

import type { Lifetime } from "./lifetime";

// Misure del simulatore (`core.js` 136–158): 450 ms la prima volta, subito se
// un altro suggerimento si è chiuso da meno di 400 ms; 6 px dal bersaglio sopra
// o sotto, 8 di fianco; 6 dal bordo della finestra.
export const TOOLTIP_DELAY_MS = 450;
const TOOLTIP_WARM_MS = 400;
const TOOLTIP_ID = "fub-tooltip";
const GAP = 6;
const SIDE_GAP = 8;
const EDGE = 6;

export interface TooltipOptions {
  /** Riga lunga aggiuntiva sotto la prima riga (Piano 8 T14). */
  readonly lunga?: string;
  /** I tasti che fanno lo stesso gesto, in piccolo dopo il nome, come nel
   *  prototipo (`data-tip="Nome|Ctrl E"`, `overlays.css` 25). */
  readonly tasti?: string;
}

type Registration = {
  text: string;
  lunga: string | undefined;
  tasti: string | undefined;
  timer: number | undefined;
  disposed: boolean;
  show: () => void;
  hide: () => void;
  cancel: () => void;
  update: (text: string, options?: TooltipOptions) => void;
  dispose: () => void;
};

const registrations = new WeakMap<HTMLElement, Registration>();
let current: { target: HTMLElement; registration: Registration; element: HTMLElement } | null = null;
let serial = 0;
/// Chi guarda, finché un suggerimento si vede, che il suo bersaglio resti nel
/// documento (`watchTarget`).
let watcher: MutationObserver | null = null;
/// Dove il puntatore ha premuto l'ultima volta un controllo con suggerimento.
///
/// Un clic chiude il suggerimento, e il suggerimento non torna finché il
/// puntatore non si sposta. Un clic che ridisegna ciò che ha sotto (una
/// cartella dell'albero che si apre) mette sotto il puntatore fermo un nodo
/// nuovo, e il motore gli manda un `mouseenter` come se ci fosse appena
/// arrivato: mezzo secondo dopo la didascalia copriva la prima riga aperta.
/// Quel `mouseenter` arriva nel punto esatto del clic; uno vero no.
let pressedAt: { x: number; y: number } | null = null;
/// Quando si è chiuso l'ultimo suggerimento visto: chi passa da un bottone al
/// vicino legge il nome nuovo subito, senza riaspettare.
let warmUntil = 0;

/** Collega un suggerimento a un elemento della shell e restituisce lo smontaggio. */
export function attachTooltip(target: HTMLElement, text: string, options?: TooltipOptions): () => void {
  // Conserva il timer dell'ambiente che possiede il bersaglio: il callback può
  // scattare durante il teardown, quando il binding globale `window` non esiste più.
  const ownerWindow = target.ownerDocument.defaultView ?? window;
  const previous = registrations.get(target);
  previous?.dispose();

  const registration = {} as Registration;
  registration.text = text;
  registration.lunga = options?.lunga;
  registration.tasti = options?.tasti;
  registration.timer = undefined;
  registration.disposed = false;

  const paintContent = (element: HTMLElement): void => {
    const lunga = registration.lunga?.trim() ?? "";
    const tasti = registration.tasti?.trim() ?? "";
    element.classList.toggle("shell-tooltip--lungo", lunga !== "");
    if (lunga === "" && tasti === "") {
      element.textContent = registration.text;
      return;
    }
    const doc = element.ownerDocument;
    const parts: Node[] = [doc.createTextNode(registration.text)];
    if (tasti !== "") {
      const keys = doc.createElement("small");
      keys.className = "shell-tooltip-tasti";
      keys.textContent = tasti;
      parts.push(keys);
    }
    if (lunga !== "") {
      const sub = doc.createElement("span");
      sub.className = "shell-tooltip-lunga";
      sub.textContent = lunga;
      parts.push(sub);
    }
    element.replaceChildren(...parts);
  };

  // Il puntatore che arriva: se è ancora fermo dove ha premuto, non è
  // arrivato niente, è cambiato il DOM sotto di lui.
  const hover = (event: MouseEvent) => {
    if (pressedAt && event.clientX === pressedAt.x && event.clientY === pressedAt.y) return;
    pressedAt = null;
    schedule();
  };
  const press = (event: MouseEvent) => {
    pressedAt = { x: event.clientX, y: event.clientY };
    cancel();
  };
  const schedule = () => {
    if (registration.disposed || registration.text.trim() === "" || expanded(target)) return;
    ownerWindow.clearTimeout(registration.timer);
    registration.timer = ownerWindow.setTimeout(registration.show, Date.now() < warmUntil ? 0 : TOOLTIP_DELAY_MS);
  };
  // Col fuoco la descrizione serve **subito**: il lettore di schermo annuncia
  // il controllo appena lo raggiunge, e un `aria-describedby` che arriva mezzo
  // secondo dopo non viene mai letto. Il testo si prepara nell'elemento ancora
  // nascosto (una descrizione può puntare a un nodo nascosto); a vedersi resta
  // il ritardo di sempre. Si vede solo col fuoco della tastiera: un pannello
  // aperto col mouse che porta il fuoco sul suo primo bottone non deve
  // spuntare, mezzo secondo dopo, la didascalia di un bottone che nessuno ha
  // indicato.
  const focus = () => {
    if (registration.disposed || registration.text.trim() === "") return;
    if (current && current.target !== target) current.registration.hide();
    const element = tooltipElement();
    paintContent(element);
    target.setAttribute("aria-describedby", element.id);
    current = { target, registration, element };
    if (keyboardFocus(target)) schedule();
  };
  const cancel = (registration.cancel = () => {
    ownerWindow.clearTimeout(registration.timer);
    registration.timer = undefined;
    if (current?.target === target) registration.hide();
  });
  registration.show = () => {
    registration.timer = undefined;
    if (registration.disposed || registration.text.trim() === "" || expanded(target)) return;
    // Un ridisegno può rimuovere il bersaglio mentre il ritardo è ancora in
    // corso. Quel nodo non riceverà più `mouseleave`, quindi il suo timer non
    // verrà cancellato: senza questo cancello aprirebbe un tooltip senza
    // coordinate nell'angolo della finestra. Un bersaglio staccato non è più
    // una superficie della shell e porta via con sé anche la registrazione.
    if (!target.isConnected) {
      registration.dispose();
      return;
    }
    if (current && current.target !== target) current.registration.hide();
    const element = tooltipElement();
    paintContent(element);
    element.hidden = false;
    element.style.left = "0px";
    element.style.top = "0px";
    target.setAttribute("aria-describedby", element.id);
    position(element, target);
    current = { target, registration, element };
    watchTarget(ownerWindow, target);
  };
  registration.hide = () => {
    if (current?.target !== target) return;
    if (!current.element.hidden) warmUntil = Date.now() + TOOLTIP_WARM_MS;
    current.element.hidden = true;
    target.removeAttribute("aria-describedby");
    current = null;
    unwatch();
  };
  registration.update = (next: string, nextOptions?: TooltipOptions) => {
    registration.text = next;
    registration.lunga = nextOptions?.lunga;
    registration.tasti = nextOptions?.tasti;
    if (current?.target === target) {
      paintContent(current.element);
      // Col fuoco il suggerimento è pronto ma nascosto: si misura quando si
      // mostra (`show`). Misurarlo qui forzava un layout a ogni testo nuovo
      // (il bottone della modalità ne paga due passando a Lettura).
      if (next.trim() === "") registration.hide();
      else if (!current.element.hidden) position(current.element, target);
    }
  };
  registration.dispose = () => {
    if (registration.disposed) return;
    registration.disposed = true;
    ownerWindow.clearTimeout(registration.timer);
    registration.timer = undefined;
    registration.hide();
    target.removeEventListener("focus", focus);
    target.removeEventListener("mouseenter", hover);
    target.removeEventListener("pointerdown", press);
    target.removeEventListener("blur", cancel);
    target.removeEventListener("mouseleave", cancel);
    target.removeEventListener("keydown", escape);
    if (registrations.get(target) === registration) registrations.delete(target);
  };
  function escape(event: KeyboardEvent): void {
    if (event.key === "Escape") cancel();
  }

  target.addEventListener("focus", focus);
  target.addEventListener("mouseenter", hover);
  target.addEventListener("pointerdown", press);
  target.addEventListener("blur", cancel);
  target.addEventListener("mouseleave", cancel);
  target.addEventListener("keydown", escape);
  registrations.set(target, registration);
  return registration.dispose;
}

/// Un suggerimento non sopravvive al suo bersaglio. Un ridisegno che toglie la
/// riga sotto il puntatore (l'albero dopo una rinomina) non le manda
/// `mouseleave`: senza questo il riquadro restava acceso a dire il percorso di
/// una riga che non c'è più, sopra quella nuova. L'osservatore vive solo
/// mentre un suggerimento si vede, e a ogni giro guarda una cosa sola.
function watchTarget(ownerWindow: Window, target: HTMLElement): void {
  unwatch();
  const Observer = (ownerWindow as Window & { MutationObserver?: typeof MutationObserver }).MutationObserver;
  const root = target.ownerDocument.body;
  if (!Observer || !root) return;
  watcher = new Observer(() => {
    if (current && !current.target.isConnected) current.registration.dispose();
  });
  watcher.observe(root, { childList: true, subtree: true });
}

function unwatch(): void {
  watcher?.disconnect();
  watcher = null;
}

/** Aggiorna o crea il suggerimento di un elemento già montato. */
export function setTooltip(target: HTMLElement, text: string, options?: TooltipOptions): void {
  const existing = registrations.get(target);
  if (existing) existing.update(text, options);
  else attachTooltip(target, text, options);
}

/// Il testo di `data-tip` già collegato a ogni elemento che lo porta.
const declared = new WeakMap<HTMLElement, string>();

/// I suggerimenti scritti nel DOM come nel prototipo: `data-tip="Nome"`,
/// `data-tip="Nome|Ctrl B"` o `data-tip="Nome|Ctrl B|riga lunga"`. Le barre
/// d'ufficio e quelle fluttuanti rifanno i loro pulsanti di continuo: invece di
/// un collegamento per pulsante, il testo si legge quando il puntatore o il
/// fuoco ci arrivano, così è sempre quello di adesso.
///
/// Si ascolta in cattura: il suggerimento nasce prima che l'elemento riceva il
/// suo `mouseenter` o il suo `focus`, e da lì vale la regola di tutti gli altri.
/// Un suggerimento dato con `setTooltip` vince su `data-tip`.
export function mountDeclaredTooltips(lifetime: Lifetime): void {
  const adopt = (event: Event): void => {
    const target = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-tip]") : null;
    const raw = target?.dataset.tip;
    if (!target || raw === undefined || declared.get(target) === raw) return;
    if (registrations.has(target) && !declared.has(target)) return;
    const [text = "", tasti, lunga] = raw.split("|");
    declared.set(target, raw);
    setTooltip(target, text, { tasti, lunga });
  };
  lifetime.listen(document, "pointerover", adopt, { capture: true });
  lifetime.listen(document, "focus", adopt, { capture: true });
}

/// Chiude il suggerimento di `target` e ne ferma il ritardo: lo chiama chi
/// apre il riquadro di quel controllo (`kit/popover.ts`). Finché il riquadro è
/// aperto (`aria-expanded="true"`) il suggerimento non torna: la regola è una
/// sola, qui, per ogni controllo che apre qualcosa.
export function dismissTooltip(target: HTMLElement): void {
  registrations.get(target)?.cancel();
}

/// Il controllo ha aperto il suo riquadro: la didascalia gli starebbe sopra.
function expanded(target: HTMLElement): boolean {
  return target.getAttribute("aria-expanded") === "true";
}

/// Il fuoco è arrivato dalla tastiera, o il motore lo mostrerebbe come tale?
/// Un motore che non sa `:focus-visible` lo dà per vero: meglio una didascalia
/// in più che una in meno.
function keyboardFocus(target: HTMLElement): boolean {
  try {
    return target.matches(":focus-visible");
  } catch {
    return true;
  }
}

function tooltipElement(): HTMLElement {
  let element = document.getElementById(TOOLTIP_ID);
  if (!element) {
    element = document.createElement("div");
    element.id = TOOLTIP_ID;
    element.className = "shell-tooltip";
    element.setAttribute("role", "tooltip");
    // Ciò che si vede è una copia: la descrizione arriva al lettore di schermo
    // da `aria-describedby`, che legge il nodo anche nascosto perché lo nomina
    // direttamente. Fuori dall'albero dell'accessibilità il riquadro, appeso
    // al `body` fuori da ogni landmark, non è contenuto sciolto della pagina
    // (regola axe `region`) e non si legge due volte esplorando lo schermo.
    element.setAttribute("aria-hidden", "true");
    element.hidden = true;
    document.body.appendChild(element);
  }
  // Un id stabile è utile a chi già aveva un riferimento, ma ogni apertura
  // resta comunque annunciabile perché il contenuto cambia prima del fuoco.
  return element;
}

/// Dove va il riquadro: di fianco per una barra in piedi (il binario, o chi
/// lo chiede con `data-tipside="right|left"`), altrimenti centrato sopra o
/// sotto: sopra se il bersaglio sta nella metà bassa della finestra, come nel
/// simulatore (`core.js` 146–148).
function position(element: HTMLElement, target: HTMLElement): void {
  const rect = target.getBoundingClientRect();
  const width = element.offsetWidth || 0;
  const height = element.offsetHeight || 0;
  const viewportWidth = window.innerWidth || document.documentElement.clientWidth || 0;
  const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 0;
  const side = target.closest(".rail") ? "right" : (target.closest<HTMLElement>("[data-tipside]")?.dataset.tipside ?? "");
  let left: number;
  let top: number;
  if (side === "right" || side === "left") {
    left = side === "right" ? rect.right + SIDE_GAP : rect.left - width - SIDE_GAP;
    top = rect.top + (rect.height - height) / 2;
  } else {
    left = rect.left + (rect.width - width) / 2;
    top = rect.top > viewportHeight / 2 ? rect.top - height - GAP : rect.bottom + GAP;
  }
  const clamp = (value: number, max: number): number => Math.min(Math.max(EDGE, value), Math.max(EDGE, max));
  element.style.left = `${Math.round(clamp(left, viewportWidth - width - EDGE))}px`;
  element.style.top = `${Math.round(clamp(top, viewportHeight - height - EDGE))}px`;
}

/** Solo per i banchi: chiude il suggerimento attivo senza conoscere il DOM. */
export function closeTooltip(): void {
  current?.registration.hide();
}

/** Solo per i banchi: rende unico l'id in un documento che ricrea il body. */
export function resetTooltips(): void {
  current?.registration.hide();
  unwatch();
  document.getElementById(TOOLTIP_ID)?.remove();
  current = null;
  pressedAt = null;
  warmUntil = 0;
  serial += 1;
}
