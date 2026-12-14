// La mappa dei documenti, area «stati» (T25): le fasce sopra la pagina (le
// parti conservate), il file che non si apre. Un pezzo di
// `mappa-documenti.mjs`; scene dell'app `documenti-conservate` e
// `documenti-rotto` (nascono con T25). L'apertura (`.dx-load`) dura meno di
// un secondo nel simulatore e non si legge a riposo: la guarda la scena.
import { A, P, LARGHI, ALLINEAMENTO, apri, attende } from "./comuni.mjs";

export const VISTE = {
  "stati-conservate": { stati: LARGHI, prototipo: { prepara: (page) => apri(page) }, app: { scena: "documenti-conservate" } },
  "stati-rotto": {
    stati: LARGHI,
    prototipo: {
      prepara: async (page) => {
        await page.evaluate(() => window.__fub.show("docx-rotto"));
        await page.waitForSelector(`${P} .dx-err`);
      },
    },
    app: { scena: "documenti-rotto" },
  },
};

export const PEZZI = attende("T25", [
  { id: "stati.fasce", vista: "stati-conservate", prototipo: `${P} .dx-bands`, app: `${A} .dx-bands`, proprieta: ["gap", "padding", "flex-direction"] },
  { id: "stati.fascia", vista: "stati-conservate", prototipo: `${P} .dx-band[data-k="kept"]`, app: `${A} .dx-band[data-k="kept"]`, proprieta: ["min-height", "padding", "gap", "border-radius", "background", "font", "color", ...ALLINEAMENTO] },
  { id: "stati.fascia-icona", vista: "stati-conservate", prototipo: `${P} .dx-band[data-k="kept"] > .ico`, app: `${A} .dx-band[data-k="kept"] > .ico`, proprieta: ["color"] },
  { id: "stati.rotto", vista: "stati-rotto", prototipo: `${P} .dx-err`, app: `${A} .dx-err`, proprieta: ["gap", "padding", "color", "text-align", ...ALLINEAMENTO] },
  { id: "stati.rotto-icona", vista: "stati-rotto", prototipo: `${P} .dx-err > .ico`, app: `${A} .dx-err > .ico`, proprieta: ["color", "margin"] },
  { id: "stati.rotto-titolo", vista: "stati-rotto", prototipo: `${P} .dx-err h3`, app: `${A} .dx-err h3`, proprieta: ["margin", "font", "color"] },
  { id: "stati.rotto-testo", vista: "stati-rotto", prototipo: `${P} .dx-err p`, app: `${A} .dx-err p`, proprieta: ["max-width", "margin", "line-height", "color"] },
  { id: "stati.rotto-azioni", vista: "stati-rotto", prototipo: `${P} .dx-err-do`, app: `${A} .dx-err-do`, proprieta: ["gap", "margin", ...ALLINEAMENTO] },
]);

export const ANIMAZIONI = [];
