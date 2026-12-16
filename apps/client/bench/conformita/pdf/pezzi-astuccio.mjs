// La mappa del PDF, l'astuccio e le sue finestrelle (T19): la barra degli
// strumenti in Modifica, la maniglia, i bottoni, e la finestrella del colore
// e dello spessore di una penna (`pdkPop` del prototipo).
import { attende, clic, entrata, fuoco, modifica, pezzo, premi, sopra } from "./comuni.mjs";

const V = "pdf-modifica";
const POP = "pdf-astuccio-pop";
const FERMO = '.pdk-b:not([aria-pressed="true"]):not([aria-expanded="true"]):not(:disabled)';

export const PEZZI = [
  pezzo("astuccio.barra", V, ".pdk", ["bottom", "gap", "padding", "border-radius", "background", "box-shadow", "color"]),
  pezzo("astuccio.gruppo", V, ".pdk-g", ["gap"]),
  pezzo("astuccio.maniglia", V, ".pdk-grip", ["width", "height", "border-radius", "cursor"]),
  pezzo("astuccio.maniglia-segno", V, ".pdk-grip::before", ["width", "height", "border-radius", "background"]),
  pezzo("astuccio.separatore", V, ".pdk-sep", ["width", "height", "margin", "background"]),
  pezzo("astuccio.bottone", V, FERMO, ["width", "height", "border-radius", "color", "background"]),
  pezzo("astuccio.bottone-sopra", V, FERMO, ["color", "background"], { gesto: sopra(FERMO) }),
  pezzo("astuccio.bottone-scelto", V, '.pdk-b[aria-pressed="true"]', ["color", "background"]),
  pezzo("astuccio.bottone-spento", V, ".pdk-b:disabled", ["opacity"]),
  pezzo("astuccio.angolo", V, ".pdk-more", ["width", "height", "right", "bottom", "border", "opacity"]),
  pezzo("astuccio.colore", V, ".pdk-dot", ["width", "height", "border-radius", "box-shadow"]),
  pezzo("astuccio.traccia", V, ".pdk-tr", ["stroke-width", "stroke-linecap", "filter"]),
  pezzo("astuccio.finestrella", POP, ".pdk-pop", ["gap", "padding", "border-radius", "background", "box-shadow", "color"]),
  pezzo("astuccio.riga", POP, ".pdk-row", ["gap"]),
  pezzo("astuccio.bottone-aperto", POP, '.pdk-b[aria-expanded="true"]', ["color", "background"]),
  pezzo("astuccio.colore-tondo", POP, '.pdk-c:not([aria-pressed="true"])', ["width", "height", "border-radius"]),
  pezzo("astuccio.colore-tondo-dentro", POP, '.pdk-c:not([aria-pressed="true"])::before', ["width", "height", "border-radius", "box-shadow"]),
  pezzo("astuccio.colore-scelto", POP, '.pdk-c[aria-pressed="true"]', ["box-shadow"]),
  pezzo("astuccio.spessore", POP, '.pdk-s:not([aria-pressed="true"])', ["width", "height", "border-radius", "color"]),
  pezzo("astuccio.spessore-linea", POP, ".pdk-s i", ["width", "border-radius"]),
  pezzo("astuccio.spessore-scelto", POP, '.pdk-s[aria-pressed="true"]', ["color", "background"]),
];

/// L'astuccio entra in Modifica (`pdkEnter`, molla `soft`) e la finestrella
/// di una penna si posa sopra il suo bottone (`pdkPlace`, molla `snap`).
export const ANIMAZIONI = [
  entrata({
    id: "astuccio.entra",
    prepara: fuoco,
    gesto: (page) => page.keyboard.press("Control+e"),
    compare: ".pdk",
    elementi: [["barra", ".pdk"]],
  }),
  // La finestrella della penna del prototipo ha in fondo le penne salvate (T20): finché non ci
  // sono nell'app è più bassa, e la molla parte da 0,9 px più in alto.
  ...attende("T20", [entrata({
    id: "astuccio.finestrella",
    prepara: async (page, r) => {
      await modifica(page, r);
      await clic(page, `${r} .pdk [data-pdk="pen"]`);
      await page.waitForSelector(`${r} .pdk [data-pdk="pen"][aria-pressed="true"]`);
    },
    gesto: (page, r) => premi(page, `${r} .pdk [data-pdk="pen"]`),
    compare: ".pdk-pop",
    elementi: [["finestrella", ".pdk-pop"]],
  })]),
];
