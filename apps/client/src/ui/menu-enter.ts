// L'entrata del menu aperto in un punto (il tasto destro, il tasto Menu): il
// menu cresce dal punto del clic, le sue parti arrivano dal basso una dopo
// l'altra e l'icona della testata fa il suo piccolo salto. Valori e curve sono
// quelli del prototipo della cornice (`cxin`, `cxrow`, `cxpop`); il moto passa
// da `src/moto`, e col moto ridotto il menu c'è e basta.
import { animate, enter, halt, type Motion } from "../moto";

/// La curva dell'entrata del menu (`cxin`).
export const ENTER_EASING = "cubic-bezier(0.2, 0.85, 0.25, 1)";

/// La curva delle parti del menu che scivolano (`cxrow`, `cxsub`, la
/// pastiglia e la linguetta: PLAN-ui/editor.html righe 1271, 1280, 1299, 1319).
export const GLIDE_EASING = "cubic-bezier(0.2, 0.8, 0.2, 1)";

/// Di quanto scivola un sottomenu che entra, da destra, o torna, da sinistra.
export const SUB_SHIFT = 12;

/// Quanto ci mette (ms) il sottomenu a entrare, o il menu di prima a tornare
/// (`cxsub`, `cxsubb`: righe 1299-1300).
export const SUB_ENTER_MS = 200;

/// Il menu nasce dal punto del clic in 190 ms, da scala 0,94 e trasparente.
const POINT_ENTER_MS = 190;

/// Testata, appunti, voci e piede arrivano dal basso ciascuno al suo posto
/// nella fila (`cxrow`): 240 ms, 20 ms d'attesa più 15 per posto. Testata 0,
/// appunti (o campo) 1, voci da 2 fino a `last`, il piede sempre al posto 9.
/// Oltre la voce che prende il posto `last` il prototipo non dà più posti
/// (righe 1283-1296: `--n` solo fino alla quattordicesima voce): le altre
/// prendono il posto 0, cioè 20 ms, come la testata.
const PART_ENTER = { ms: 240, easing: GLIDE_EASING, wait: 20, step: 15, last: 15, foot: 9 } as const;

/// Il salto dell'icona della testata (`cxpop`): da metà, girata e trasparente,
/// con un piccolo oltre.
const HEAD_ICON_POP = { ms: 340, easing: "cubic-bezier(0.3, 1.5, 0.5, 1)", wait: 40 } as const;

/// Il posto nella fila di una parte che non è una voce (testata, appunti,
/// campo, piede); `null` per una voce, che prende il posto dopo la precedente.
function fixedSlot(part: Element): number | null {
  const c = part.classList;
  if (c.contains("menu-head")) return 0;
  if (c.contains("menu-foot")) return PART_ENTER.foot;
  if (c.contains("menu-clipboard") || c.contains("menu-field")) return 1;
  return null;
}

/// L'entrata del menu aperto in un punto: cresce dal punto del clic (l'origine
/// la mette `growFrom`) mentre testata, appunti, voci e piede arrivano ognuno
/// al suo posto nella fila. Il sottomenu che col dito prende il posto del menu
/// entra invece da destra, e il menu di prima torna da sinistra: come nel
/// prototipo (`data-dir`, righe 1299-1301) il riquadro resta fermo e
/// scivolano le parti, tutte insieme, tranne il piede della ricerca. Col moto
/// ridotto c'è e basta.
///
/// Le corse delle parti non sono legate alla vita del menu: chiuderlo a metà
/// entrata le fermerebbe prima che l'uscita ne fotografi la posa, e le parti
/// salterebbero al riposo nell'immagine che sfuma. Finiscono da sole.
export function enterAtPoint(menu: HTMLElement, parts: readonly HTMLElement[], entry: "forward" | "back" | null): void {
  if (entry !== null) {
    const from = { x: entry === "forward" ? SUB_SHIFT : -SUB_SHIFT, opacity: 0 };
    for (const part of parts) {
      if (part.classList.contains("menu-foot")) continue;
      enter(part, { from, duration: SUB_ENTER_MS, easing: GLIDE_EASING, whenReduced: "none" });
    }
    return;
  }
  enter(menu, { from: { scale: 0.94, opacity: 0 }, duration: POINT_ENTER_MS, easing: ENTER_EASING, whenReduced: "none" });
  let items = 0;
  for (const part of parts) {
    // Le voci contano da 2; oltre il posto `last` tornano al posto 0.
    const fixed = fixedSlot(part);
    const slot = fixed ?? (2 + items <= PART_ENTER.last ? 2 + items : 0);
    if (fixed === null) items++;
    const delay = PART_ENTER.wait + slot * PART_ENTER.step;
    enter(part, { from: { y: 5, opacity: 0 }, duration: PART_ENTER.ms, easing: PART_ENTER.easing, delay, whenReduced: "none" });
  }
  const icon = menu.querySelector(":scope > .menu-head > svg");
  if (icon !== null) {
    enter(icon, { from: { scale: 0.5, rotate: -12, opacity: 0 }, duration: HEAD_ICON_POP.ms, easing: HEAD_ICON_POP.easing, delay: HEAD_ICON_POP.wait, whenReduced: "none" });
  }
}

/// Il rimbalzo di ciò che si preme nel menu (`cxdone`, PLAN-ui/editor.html
/// righe 1302-1303 e 1328): da scala 0,86, con un oltre. La scelta in riga
/// intera in 200 ms, della parte degli appunti la figura in 220.
const PRESS_POP = { from: 0.86, easing: "cubic-bezier(0.3, 1.6, 0.5, 1)", choice: 200, quick: 220 } as const;

/// Fa rimbalzare una parte appena premuta: la scelta in riga intera, della
/// parte degli appunti la figura. Col moto ridotto non si muove (riga 1310).
export function pressPop(button: HTMLElement): void {
  const figure = button.classList.contains("menu-quick") ? button.querySelector(".kit-tile-icon") : null;
  animate(figure ?? button, { from: { scale: PRESS_POP.from }, duration: figure ? PRESS_POP.quick : PRESS_POP.choice, easing: PRESS_POP.easing, whenReduced: "none" });
}

/// La pastiglia della voce accesa che se ne va (nessuna voce accesa) sfuma in
/// 100 ms dove stava, come `.m-hl` (righe 1271 e 2619); tornando riappare di
/// colpo sulla voce nuova (riga 2620). Le dissolvenze in corso, per pastiglia.
const glideFades = new WeakMap<HTMLElement, Motion>();

/// Spegne la pastiglia: sfuma se si vedeva, poi si nasconde.
export function hideGlide(glide: HTMLElement, shown: boolean): void {
  if (glideFades.has(glide)) return;
  if (!shown || glide.hidden) {
    glide.hidden = true;
    return;
  }
  const fade = animate(glide, { to: { opacity: 0 }, duration: 100, easing: "ease", whenReduced: "none" });
  if (!fade.running) {
    glide.hidden = true;
    return;
  }
  glideFades.set(glide, fade);
  void fade.finished.then(() => {
    if (glideFades.get(glide) !== fade) return;
    glideFades.delete(glide);
    glide.hidden = true;
  });
}

/// Riaccende la pastiglia, fermando la dissolvenza se c'era.
export function showGlide(glide: HTMLElement): void {
  if (glideFades.delete(glide)) halt(glide);
  glide.hidden = false;
}
