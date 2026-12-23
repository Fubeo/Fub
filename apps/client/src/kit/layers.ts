// I piani aperti del kit: popover e dialoghi, dal più vecchio al più recente.
//
// Due regole stanno fra i piani e non dentro uno, e per questo vivono qui:
// - Esc è del piano in cima, e di lui solo;
// - un gesto dentro un piano non è «fuori» per quello da cui è nato. Un piano
//   nasce da un altro quando la sua origine (l'ancora di un popover, chi aveva
//   il fuoco all'apertura di un dialogo) sta dentro la superficie dell'altro.
//
// A shell ferma la pila è vuota: ogni piano si toglie quando si chiude.
import type { Teardown } from "../ui/lifetime";

export interface Layer {
  /// La superficie del piano.
  readonly root: HTMLElement;
  /// L'ancora, se è un elemento: un gesto su di lei non è «fuori».
  readonly anchor: Element | null;
  /// Il piano da cui questo è nato.
  readonly parent: Layer | null;
  /// Chiude il piano perché si è chiuso quello da cui è nato.
  readonly dismiss: () => void;
}

const stack: Layer[] = [];

/// Da dove è nata ogni superficie che sta fuori dal suo posto (in fondo al
/// `body`, o nella radice dell'app): gli antenati della sua origine, presi
/// all'apertura perché un ridisegno può togliere l'ancora. `null`: non si sa.
const births = new WeakMap<Element, readonly Element[] | null>();

const pathOf = (node: Node | null): Element[] => {
  const path: Element[] = [];
  for (let each = node; each; each = each.parentNode) if (each instanceof Element) path.push(each);
  return path;
};

/// `surface` nasce adesso da `origin` (l'ancora, o chi aveva il fuoco). Lo dice
/// chi non passa da `openLayer`.
export function bornFrom(surface: Element, origin: Element | null): void {
  births.set(surface, origin && origin !== origin.ownerDocument.body ? pathOf(origin) : null);
}

/// Vero se `node` sta in `area`, o in una superficie nata da lì, anche passando
/// per altre. `unknown` è la risposta per una superficie di cui non si sa da
/// dove è nata.
export function belongsTo(node: Node | null, area: Element, unknown = false): boolean {
  const within = (path: readonly Element[]): boolean => path.includes(area) || path.some((each) => {
    const birth = births.get(each);
    return birth === undefined ? false : birth === null ? unknown : within(birth);
  });
  return within(pathOf(node));
}

/// Mette un piano in cima. `origin` decide da quale piano nasce.
export function openLayer(
  root: HTMLElement,
  origin: Element | null,
  anchor: Element | null,
  dismiss: () => void,
): { layer: Layer; release: Teardown } {
  let parent: Layer | null = null;
  if (origin) {
    for (let index = stack.length - 1; index >= 0 && !parent; index--) {
      if (stack[index].root.contains(origin)) parent = stack[index];
    }
  }
  const layer: Layer = { root, anchor, parent, dismiss };
  bornFrom(root, origin);
  stack.push(layer);
  return {
    layer,
    release() {
      // Non `pop`: un piano sotto può chiudersi per conto suo mentre sopra ce
      // n'è un altro.
      const index = stack.lastIndexOf(layer);
      if (index >= 0) stack.splice(index, 1);
    },
  };
}

export function isTopLayer(layer: Layer): boolean {
  return stack[stack.length - 1] === layer;
}

function descends(layer: Layer, ancestor: Layer): boolean {
  for (let each: Layer | null = layer; each; each = each.parent) {
    if (each === ancestor) return true;
  }
  return false;
}

/// Vero se `node` sta nel piano, nella sua ancora o in un piano nato da lui.
export function layerHolds(layer: Layer, node: Node): boolean {
  if (layer.anchor?.contains(node)) return true;
  return stack.some((each) => descends(each, layer) && each.root.contains(node));
}

/// Vero sui pulsanti della finestra (`ui/titlebar.ts`), che stanno nella pagina:
/// chi li preme agisce sulla finestra e non su ciò che c'è dietro il piano. Se
/// valessero come «fuori», la X butterebbe il testo di un riquadro prima che la
/// chiusura possa chiederlo.
export function onWindowControls(node: EventTarget | null): boolean {
  return node instanceof Element && node.closest(".window-controls") !== null;
}

/// Chiude i piani nati da `layer`, dal più recente.
export function dismissChildren(layer: Layer): void {
  for (const each of [...stack].reverse()) {
    if (each !== layer && descends(each, layer)) each.dismiss();
  }
}

/// Quanti piani sono aperti: a riposo è zero.
export function openLayers(): number {
  return stack.length;
}
