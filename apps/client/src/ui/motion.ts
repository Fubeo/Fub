// La coreografia delle superfici sovrane della shell: modali, menu, pannelli.
//
// Passa da `moto`, come tutto il resto: lo stato cambia subito e ciò che si
// vede è la differenza. Una superficie entra dalla sua posa verso il riposo del
// CSS; esce lasciando un'immagine ferma che se ne va in `DURATION.swap` al
// più, mentre lei è già nascosta o tolta. Riaprirla mentre l'immagine esce la
// fa ripartire da lì (`enter`). Niente fotogrammi chiave nella pelle e niente
// View Transitions: animano una fotografia della pagina invece dell'elemento,
// non sentono il livello del moto, e su alcuni WebKitGTK la cattura del
// vecchio fotogramma fa cadere il processo.
//
// Col moto ridotto una superficie c'è e basta, in entrata come in uscita: è la
// regola del prototipo (`.win *` senza animazioni), e tiene le due metà
// uguali. Entrare sfumando e sparire in un fotogramma sembrava un'uscita
// dimenticata (UX-042).
import { POP_ENTER } from "../kit/pop-enter";
import { DIALOG_MOTION } from "../kit/dialog-motion";
import { DURATION, animate, enter, exitGhost, type Pose, type SpringName } from "../moto";

interface SurfaceMotion {
  /// Da dove entra la superficie, verso il suo riposo.
  readonly from: Pose;
  /// Dove va l'immagine che esce.
  readonly to: Pose;
  readonly spring: SpringName;
  /// Quanto dura l'uscita: una voce di `DURATION`, letta quando si esce.
  readonly leave: "state" | "swap";
  /// Una parte che entra a modo suo, dentro la superficie.
  /// Con `timed` corre a tempo, sennò con la molla della superficie.
  readonly part?: { readonly selector: string; readonly from: Pose; readonly timed?: Timed };
  /// L'entrata a tempo, con la sua curva, invece che a molla.
  readonly enterTimed?: Timed;
  /// L'uscita con durata e curva sue, invece di `leave` in `ease-in`.
  readonly leaveTimed?: Timed;
  /// Che cosa resta nel livello «ridotto»; di serie niente, come l'uscita, che
  /// col moto ridotto non lascia immagini (`prepareExit`).
  readonly reduced?: "none" | "fade";
}

/// Una corsa a tempo: durata (ms) e curva.
interface Timed {
  readonly ms: number;
  readonly easing: string;
}

/// L'entrata dei pannelli del prototipo (`popin`), per il menu aperto da un
/// pulsante.
const POP_TIMED: Timed = { ms: POP_ENTER.ms, easing: POP_ENTER.easing };

const FADE: SurfaceMotion = { from: { opacity: 0 }, to: { opacity: 0 }, spring: "soft", leave: "swap" };

/// Le superfici, dalla prima che corrisponde. Le altre sfumano.
const SURFACES: readonly (readonly [string, SurfaceMotion])[] = [
  // Il velo sfuma, la scatola scende appena dall'alto: la corsa di ogni
  // finestra di dialogo, la stessa del dialogo del kit (`kit/dialog-motion.ts`).
  [
    ".modale",
    {
      ...FADE,
      enterTimed: DIALOG_MOTION.veil,
      leaveTimed: DIALOG_MOTION.leave,
      part: { selector: ".palette-box", from: DIALOG_MOTION.box.from, timed: DIALOG_MOTION.box },
    },
  ],
  [
    ".settings-panel, .icon-picker",
    { from: { y: 12, opacity: 0 }, to: { y: 6, scale: 0.99, opacity: 0 }, spring: "soft", leave: "swap" },
  ],
  // La modale di una vista: come quella della shell, il pannello sale.
  [".views-modal", { ...FADE, part: { selector: ".declared-view-panel", from: { y: 12 } } }],
  // Un avviso sale dal bordo come `toastin` del prototipo (PLAN-ui/editor.html
  // righe 631 e 635): 8 px e trasparente, 200 ms. Col moto ridotto c'è e
  // basta (righe 667-668).
  [
    ".toast",
    { from: { y: 8, opacity: 0 }, to: { opacity: 0 }, spring: "soft", leave: "swap", enterTimed: { ms: 200, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" }, reduced: "none" },
  ],
  // I centri e i popover scendono appena dal bottone che li apre. Entrando
  // niente scala: dopo una corsa composita con una scala Chromium dipinge un
  // elemento posato su una frazione di pixel un pixel più in là, e lo stato
  // d'arrivo non sarebbe più quello del moto ridotto.
  [
    ".dock-panel, .graph-panel-popover",
    { from: { y: -4, opacity: 0 }, to: { y: -2, scale: 0.98, opacity: 0 }, spring: "snap", leave: "swap" },
  ],
  // Il menu del tasto destro entra con `enterAtPoint` (`ui/menu-enter.ts`) ed
  // esce lasciando una copia che si stringe e sfuma, come `cxout` del
  // prototipo (riga 1278): scala 0,965, `cubic-bezier(.4, 0, .8, .4)`, ma in
  // 140 ms invece di 170, il tetto delle uscite del banco del moto (regola 5:
  // chi chiude ha già deciso). Col moto ridotto nessuna copia (riga 2578).
  [
    ".context-menu.menu-at-point",
    { from: { opacity: 0 }, to: { scale: 0.965, opacity: 0 }, spring: "snap", leave: "state", leaveTimed: { ms: 140, easing: "cubic-bezier(0.4, 0, 0.8, 0.4)" }, reduced: "none" },
  ],
  // Il menu aperto da un pulsante entra come ogni pannello del prototipo
  // (`popin`, righe 469-471): 4 px più su e a scala 0,98, in 140 ms, dal bordo
  // vicino al pulsante (l'origine la mette `ui/menu.ts`); aperto sopra il
  // pulsante sale invece di scendere. Esce sfumando in 90 ms. Col moto ridotto
  // c'è e basta.
  [
    '.context-menu[data-opens="above"]',
    { from: { y: POP_ENTER.offset, scale: POP_ENTER.scale, opacity: 0 }, to: { opacity: 0 }, spring: "snap", leave: "state", enterTimed: POP_TIMED, reduced: "none" },
  ],
  [
    ".context-menu",
    { from: { y: -POP_ENTER.offset, scale: POP_ENTER.scale, opacity: 0 }, to: { opacity: 0 }, spring: "snap", leave: "state", enterTimed: POP_TIMED, reduced: "none" },
  ],
  // La striscia del menu che il marchio apre: entra come un menu aperto da un
  // pulsante (`popin`), ma di lato, dal marchio verso destra, perché si apre
  // accanto a lui e non sotto. Esce sfumando in 90 ms, come le tendine.
  [
    ".app-menu",
    { from: { x: -POP_ENTER.offset, scale: POP_ENTER.scale, opacity: 0 }, to: { opacity: 0 }, spring: "snap", leave: "state", enterTimed: POP_TIMED },
  ],
  // Il disco del menu radiale cresce dal centro mentre lo strato appare.
  [".draw-radial", { ...FADE, part: { selector: ".draw-radial-ring", from: { scale: 0.8 } } }],
];

function motionOf(element: HTMLElement): SurfaceMotion {
  return SURFACES.find(([selector]) => element.matches(selector))?.[1] ?? FADE;
}

/// Fa entrare una superficie già nel suo stato visibile. Se una sua immagine
/// stava uscendo, riparte da dove quella era.
export function enterSurface(element: HTMLElement): void {
  const motion = motionOf(element);
  enter(element, { from: motion.from, spring: motion.spring, duration: motion.enterTimed?.ms, easing: motion.enterTimed?.easing, whenReduced: motion.reduced ?? "none" });
  const part = motion.part ? element.querySelector<HTMLElement>(motion.part.selector) : null;
  if (part && motion.part) {
    const timed = motion.part.timed;
    animate(part, { from: motion.part.from, spring: motion.spring, duration: timed?.ms, easing: timed?.easing, whenReduced: "none" });
  }
}

/// Fa uscire una superficie: ne lascia un'immagine che se ne va, poi chiama
/// subito `conceal`, che la nasconde o la toglie. Lo stato è già quello finale:
/// chi apre un'altra superficie non trova questa sotto. `layer` è dove posare
/// l'immagine, se il suo aspetto dipende da chi la contiene (di serie il `body`).
export function exitSurface(element: HTMLElement, conceal: () => void, layer?: HTMLElement): void {
  if (element.isConnected && !element.hidden) {
    const motion = motionOf(element);
    exitGhost(element, {
      to: motion.to,
      duration: motion.leaveTimed?.ms ?? DURATION[motion.leave],
      easing: motion.leaveTimed?.easing ?? "ease-in",
      whenReduced: motion.reduced ?? "none",
      layer,
    });
  }
  conceal();
}
