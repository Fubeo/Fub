// I figli di un gruppo grande divisi in blocchi: gruppi `g` senza attributi
// che il disegno non vede (niente trasforma, pittura o stile: la resa è la
// stessa), e che servono al motore della pagina. Quando un oggetto cambia,
// il motore rifà il riquadro del suo contenitore passando su tutti i figli:
// con 47.000 forme sotto un gruppo solo sono 12–15 ms per ogni cambio, anche
// se cambia una forma sola. A blocchi passa sui figli di un blocco e sui
// blocchi del gruppo.
//
// I blocchi restano gli stessi da un giro all'altro: un oggetto nuovo entra
// nel blocco del vicino, uno che esce lascia il suo, e solo un blocco troppo
// pieno si divide. Così un cambio sposta pochi nodi e sporca pochi blocchi.

import { place } from "./elements";

const SVG = "http://www.w3.org/2000/svg";

/// Sotto questo numero di figli il gruppo resta piatto.
export const FLAT_LIMIT = 512;
/// I figli di un blocco nuovo.
export const BLOCK_SIZE = 256;
/// Oltre questo numero un blocco si divide.
export const BLOCK_MAX = 2 * BLOCK_SIZE;

interface Plan {
  block: Element | null;
  children: Element[];
}

/// Mette `children` sotto `parent` nell'ordine dato: piatti fino a
/// `FLAT_LIMIT`, in blocchi oltre. `blocks` ricorda quali `g` sono blocchi.
export function placeInBlocks(parent: Element, children: readonly Element[], blocks: WeakSet<Element>): void {
  if (children.length <= FLAT_LIMIT) {
    place(parent, children);
    for (const child of [...parent.children]) if (blocks.has(child)) child.remove();
    return;
  }
  const plans: Plan[] = [];
  const closed = new Set<Element>();
  let current: Plan | null = null;
  for (const child of children) {
    const up = child.parentElement;
    const home = up !== null && blocks.has(up) && up.parentElement === parent ? up : null;
    if (current !== null && home !== null && home === current.block) {
      if (current.children.length < BLOCK_MAX) {
        current.children.push(child);
        continue;
      }
      // Il blocco è pieno: il resto dei suoi figli va in uno nuovo.
      closed.add(home);
      current = { block: null, children: [child] };
      plans.push(current);
      continue;
    }
    if (home !== null && !closed.has(home)) {
      if (current?.block) closed.add(current.block);
      current = { block: home, children: [child] };
      plans.push(current);
      continue;
    }
    // Un oggetto nuovo, o di un blocco già chiuso: va col vicino di prima.
    const room = current === null ? 0 : (current.block === null ? BLOCK_SIZE : BLOCK_MAX) - current.children.length;
    if (current !== null && room > 0) {
      current.children.push(child);
      continue;
    }
    if (current?.block) closed.add(current.block);
    current = { block: null, children: [child] };
    plans.push(current);
  }
  const placed: Element[] = [];
  for (const plan of plans) {
    let block = plan.block;
    if (block === null) {
      block = parent.ownerDocument.createElementNS(SVG, "g");
      blocks.add(block);
    }
    place(block, plan.children);
    placed.push(block);
  }
  place(parent, placed);
  const kept = new Set(placed);
  for (const child of [...parent.children]) if (!kept.has(child)) child.remove();
}
