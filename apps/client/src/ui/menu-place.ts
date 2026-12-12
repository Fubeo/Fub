// Dove si posa un menu: accanto al pulsante, dentro la finestra, il
// sottomenu accanto alla sua voce, la barra sopra. Solo misure, niente stato:
// `menu.ts` le usa all'apertura.
import type { MenuBox } from "./menu";

/// La barra sopra il menu, allineata al suo lato sinistro; sotto se sopra
/// esce dalla finestra.
export function placeStrip(strip: HTMLElement, menu: DOMRectReadOnly): void {
  const margin = 8;
  const box = strip.getBoundingClientRect();
  let top = menu.top - ANCHOR_GAP - box.height;
  if (top < margin) top = menu.bottom + ANCHOR_GAP;
  let left = menu.left;
  if (left + box.width > window.innerWidth - margin) left = window.innerWidth - margin - box.width;
  strip.style.left = `${Math.max(margin, left)}px`;
  strip.style.top = `${Math.max(margin, top)}px`;
}

/// Un sottomenu sta accanto alla sua voce, a destra del menu o a sinistra
/// dove a destra esce, con la prima voce sulla riga della voce che lo apre.
export function placeCascade(sub: HTMLElement, button: DOMRectReadOnly, parent: DOMRectReadOnly): void {
  const margin = 8;
  const box = sub.getBoundingClientRect();
  let left = parent.right - 2;
  if (left + box.width > window.innerWidth - margin) left = Math.max(margin, parent.left - box.width + 2);
  const height = Math.min(box.height, window.innerHeight - 2 * margin);
  let top = button.top - 4;
  if (top + height > window.innerHeight - margin) top = window.innerHeight - margin - height;
  sub.style.left = `${Math.max(margin, left)}px`;
  sub.style.top = `${Math.max(margin, top)}px`;
}

/// Il menu cresce dal punto `x`,`y` della finestra, anche quando il bordo l'ha
/// spinto sopra o a sinistra del puntatore: l'origine è quel punto, dentro il
/// menu.
export function growFrom(menu: HTMLElement, left: number, top: number, x: number, y: number): void {
  const box = menu.getBoundingClientRect();
  const originX = Math.min(Math.max(x - left, 0), box.width);
  const originY = Math.min(Math.max(y - top, 0), box.height);
  menu.style.transformOrigin = `${Math.round(originX)}px ${Math.round(originY)}px`;
}

/// Un menu aperto vicino al bordo resta dentro la finestra: si ribalta a
/// sinistra o in alto invece di uscire, e un elenco lungo scorre. Con `avoid`
/// (la cosa di cui parla, dalla tastiera) non la copre: se spinto dal bordo ci
/// finirebbe sopra, va sopra di lei o di lato; dove non ha posto da nessuna
/// parte resta dentro la finestra anche coprendola.
export function placeInViewport(menu: HTMLElement, x: number, y: number, avoid?: MenuBox): void {
  const margin = 8;
  const box = menu.getBoundingClientRect();
  const width = box.width;
  const height = Math.min(box.height, window.innerHeight - 2 * margin);
  let left = x;
  let top = y;
  if (left + width > window.innerWidth - margin) left = Math.max(margin, x - width);
  if (top + height > window.innerHeight - margin) top = Math.max(margin, window.innerHeight - margin - height);
  left = Math.max(margin, left);
  top = Math.max(margin, top);
  let origin = { x, y };
  if (avoid && overlaps({ left, top, right: left + width, bottom: top + height }, avoid)) {
    const beside = besideBox(width, height, avoid, margin);
    if (beside) ({ left, top, origin } = beside);
  }
  // Al pixel intero: un menu posato su una frazione di pixel, dopo l'entrata a
  // scalare, il motore lo dipingerebbe un pixel più in là.
  const at = { left: Math.round(left), top: Math.round(top) };
  menu.style.left = `${at.left}px`;
  menu.style.top = `${at.top}px`;
  growFrom(menu, at.left, at.top, origin.x, origin.y);
}

function overlaps(a: MenuBox, b: MenuBox): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

/// Il primo posto, fra sotto, sopra, a destra e a sinistra di `avoid`, dove
/// un menu `width`×`height` sta intero nella finestra senza coprirla; `null`
/// se non ce n'è. `origin` è il punto di `avoid` da cui il menu cresce.
function besideBox(
  width: number,
  height: number,
  avoid: MenuBox,
  margin: number,
): { left: number; top: number; origin: { x: number; y: number } } | null {
  const maxLeft = window.innerWidth - margin - width;
  const maxTop = window.innerHeight - margin - height;
  if (maxLeft < margin || maxTop < margin) return null;
  const alongX = Math.min(Math.max(margin, avoid.left), maxLeft);
  const alongY = Math.min(Math.max(margin, avoid.top), maxTop);
  const places = [
    { left: alongX, top: avoid.bottom + ANCHOR_GAP, origin: { x: avoid.left, y: avoid.bottom } },
    { left: alongX, top: avoid.top - ANCHOR_GAP - height, origin: { x: avoid.left, y: avoid.top } },
    { left: avoid.right + ANCHOR_GAP, top: alongY, origin: { x: avoid.right, y: avoid.top } },
    { left: avoid.left - ANCHOR_GAP - width, top: alongY, origin: { x: avoid.left, y: avoid.top } },
  ];
  return places.find((place) => place.left >= margin && place.left <= maxLeft && place.top >= margin && place.top <= maxTop) ?? null;
}

/// Quanto un menu sta staccato dal pulsante che lo apre.
export const ANCHOR_GAP = 4;

/// Un menu aperto da un pulsante gli sta sotto, allineato a sinistra, o a
/// destra nella metà destra della finestra (`openMenu` del simulatore) o se a
/// sinistra uscirebbe. Se sotto non c'è posto e sopra ce n'è di più, si apre
/// sopra; dalla parte dove si apre, un elenco più alto del posto scorre. Il pulsante resta sempre visibile, perché è lì che
/// si guarda e che torna il fuoco. Un menu che cerca dappertutto (`grows`)
/// tiene sotto l'altezza del posto anche quando ci sta: la ricerca senza tetto
/// può trovare più voci di quante ce ne fossero, e scorrono invece di uscire
/// dalla finestra.
export function placeBeside(menu: HTMLElement, anchor: DOMRectReadOnly, grows = false): void {
  const margin = 8;
  const box = menu.getBoundingClientRect();
  const below = window.innerHeight - margin - (anchor.bottom + ANCHOR_GAP);
  const above = anchor.top - ANCHOR_GAP - margin;
  let top = anchor.bottom + ANCHOR_GAP;
  let room = below;
  if (box.height > below && above > below) {
    room = above;
    top = anchor.top - ANCHOR_GAP - Math.min(box.height, above);
  }
  if (box.height > room || (grows && top > anchor.top)) menu.style.maxHeight = `${Math.max(0, room)}px`;
  let left = anchor.left > window.innerWidth / 2 ? anchor.right - box.width : anchor.left;
  if (left + box.width > window.innerWidth - margin) left = anchor.right - box.width;
  const at = { left: Math.round(Math.max(margin, left)), top: Math.round(top) };
  Object.assign(menu.style, { left: `${at.left}px`, top: `${at.top}px` });
  // Dal lato del pulsante: sotto cresce dal bordo alto e scende, sopra dal basso e sale.
  if (at.top < anchor.top) menu.dataset.opens = "above";
  growFrom(menu, at.left, at.top, at.left + box.width / 2 > anchor.left + anchor.width / 2 ? anchor.left : anchor.right, at.top > anchor.top ? anchor.bottom : anchor.top);
}
