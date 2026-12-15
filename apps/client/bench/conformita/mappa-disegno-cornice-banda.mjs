// La mappa di conformità della banda in fondo alla tavola (T8 del piano
// `piano/cornice-disegno`): `.svz-band` del simulatore contro `.draw-banda`
// dell'app, coi suoi bottoni (`.svz-bb` → `.draw-banda-b`), Aggancia acceso
// (`.svz-bbon` → `.draw-banda-on`) e, nel Completo, l'angolo e il Navigatore.
// Nel Semplice e nel Completo, in modifica: in visualizzazione la banda non c'è.
// Le misure sotto i 640 px (posizione e Navigatore nascosti) le dice
// `display` dei due pezzi negli stati a 700.
//
// Comandi:
//   node bench/conformita/estrai.mjs disegno-cornice-banda   → disegno-cornice-banda.json
//   npm run bench:conformita -- --prototipo=disegno-cornice-banda
import { A, P, TUTTI, apriNelPrototipo, prototipo } from "./disegno-cornice/comuni.mjs";

export { STATI, TRADUZIONE, TRADUZIONI } from "./disegno-cornice/comuni.mjs";
export const PROTOTIPO = prototipo("banda");

/// Nell'app lo spazio si sceglie dal menu della banda (il banco parte dal
/// Completo); Aggancia si accende col suo bottone, nei due lati.
async function spazioNellApp(page, nome) {
  await page.waitForSelector('.draw-banda:not([hidden]) [data-banda="space"]');
  await page.click('.draw-banda [data-banda="space"]');
  await page.click(`#context-menu [role='menuitemradio']:has-text('${nome}')`);
  await page.waitForSelector("#context-menu", { state: "hidden" });
}
async function agganciaAcceso(page, radice, selettore) {
  const acceso = await page.evaluate(([r, s]) => document.querySelector(`${r} ${s}`)?.getAttribute("aria-pressed") === "true", [radice, selettore]);
  if (!acceso) await page.click(`${radice} ${selettore}`);
}

const prepara = (spazio) => ({
  prototipo: {
    prepara: async (page) => {
      await apriNelPrototipo(page, { spazio, modo: "modifica" });
      await page.waitForSelector(`${P} .svz-band`, { timeout: 5000 });
      await agganciaAcceso(page, P, '.svz-band [data-svzb="snap"]');
    },
  },
  app: {
    scena: "draw-open",
    prepara: async (page) => {
      await spazioNellApp(page, spazio === "full" ? "Completo" : "Semplice");
      await page.waitForSelector(`${A} .draw-banda:not([hidden])`, { timeout: 5000 });
      await agganciaAcceso(page, A, '.draw-banda [data-banda="snap"]');
    },
  },
});

export const VISTE = {
  semplice: { stati: TUTTI, ...prepara("simple") },
  completo: { stati: TUTTI, ...prepara("full") },
};

const BANDA = ["display", "align-items", "gap", "height", "margin", "padding", "border-top", "color", "font-size", "font-variant-numeric", "white-space"];
const BOTTONE = ["display", "align-items", "gap", "height", "padding", "border-radius", "color", "font-size", "background-color"];
const GRASSETTO = ["color", "font-weight"];
const ACCESO = ["background-color", "color"];

const pezzi = (vista) => [
  { id: `${vista}.banda`, vista, prototipo: `${P} .svz-band`, app: `${A} .draw-banda`, proprieta: BANDA },
  { id: `${vista}.spazio`, vista, prototipo: `${P} .svz-band [data-svzb="ws"]`, app: `${A} .draw-banda [data-banda="space"]`, proprieta: BOTTONE },
  { id: `${vista}.spazio.nome`, vista, prototipo: `${P} .svz-band [data-svzb="ws"] b`, app: `${A} .draw-banda [data-banda="space"] b`, proprieta: GRASSETTO },
  { id: `${vista}.zoom`, vista, prototipo: `${P} .svz-band [data-svzb="zoom"]`, app: `${A} .draw-banda [data-banda="zoom"]`, proprieta: BOTTONE },
  { id: `${vista}.posizione`, vista, prototipo: `${P} .svz-band [data-svzb="xy"]`, app: `${A} .draw-banda [data-banda="xy"]`, proprieta: ["display", "color", "font-size"] },
  { id: `${vista}.aggancia`, vista, prototipo: `${P} .svz-band [data-svzb="snap"]`, app: `${A} .draw-banda [data-banda="snap"]`, proprieta: [...BOTTONE.filter((p) => !ACCESO.includes(p)), ...ACCESO] },
  { id: `${vista}.viste`, vista, prototipo: `${P} .svz-band [data-svzb="views"]`, app: `${A} .draw-banda [data-banda="views"]`, proprieta: BOTTONE },
];

export const PEZZI = [
  ...pezzi("semplice"),
  ...pezzi("completo"),
  { id: "completo.angolo", vista: "completo", prototipo: `${P} .svz-band [data-svzb="ang"]`, app: `${A} .draw-banda [data-banda="angle"]`, proprieta: ["display", "height", "padding", "color", "font-size"] },
  { id: "completo.navigatore", vista: "completo", prototipo: `${P} .svz-band [data-svzb="nav"]`, app: `${A} .draw-banda [data-banda="nav"]`, proprieta: BOTTONE },
];

// Lo stato a 390 px del piano manca: vedi `TELEFONO` in `disegno-cornice/comuni.mjs`.
export const DA_COPRIRE = [];
export const ANIMAZIONI = [];
export const DA_COPRIRE_ANIMAZIONI = [];
