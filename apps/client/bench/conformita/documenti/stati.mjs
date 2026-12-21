// La mappa dei documenti, area «stati» (T25): le fasce sopra la pagina (le
// parti conservate), il file che non si apre. Un pezzo di
// `mappa-documenti.mjs`; scene dell'app `documenti-conservate` e
// `documenti-rotto`. L'apertura (`.dx-load`) dura meno di
// un secondo nel simulatore e non si legge a riposo: la guarda la scena.
import { A, ADATTATA, P, LARGHI, ALLINEAMENTO, apri } from "./comuni.mjs";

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
  "stati-testa": {
    stati: LARGHI,
    prototipo: {
      prepara: async (page) => {
        await apri(page);
        const carta = await page.locator(`${P} .dx-paper`).first().boundingBox();
        await page.mouse.dblclick(carta.x + carta.width / 2, carta.y + (carta.width * 43) / 595);
        await page.waitForSelector(`${P} .dx-hf[data-k="hdr"][data-on]`);
      },
    },
    app: { scena: "documenti-testa", query: ADATTATA },
  },
};

export const PEZZI = [
  { id: "stati.fasce", vista: "stati-conservate", prototipo: `${P} .dx-bands`, app: `${A} .dx-bands`, proprieta: ["gap", "padding", "flex-direction"] },
  { id: "stati.fascia", vista: "stati-conservate", prototipo: `${P} .dx-band[data-k="kept"]`, app: `${A} .dx-band[data-k="kept"]`, proprieta: ["min-height", "padding", "gap", "border-radius", "background", "font", "color", ...ALLINEAMENTO] },
  { id: "stati.fascia-icona", vista: "stati-conservate", prototipo: `${P} .dx-band[data-k="kept"] > .ico`, app: `${A} .dx-band[data-k="kept"] > svg`, proprieta: ["color"] },
  { id: "stati.rotto", vista: "stati-rotto", prototipo: `${P} .dx-err`, app: `${A} .dx-err`, proprieta: ["gap", "padding", "color", "text-align", ...ALLINEAMENTO] },
  { id: "stati.rotto-icona", vista: "stati-rotto", prototipo: `${P} .dx-err > .ico`, app: `${A} .dx-err > svg`, proprieta: ["color", "margin"] },
  { id: "stati.rotto-titolo", vista: "stati-rotto", prototipo: `${P} .dx-err h3`, app: `${A} .dx-err h3`, proprieta: ["margin", "font", "color"] },
  { id: "stati.rotto-testo", vista: "stati-rotto", prototipo: `${P} .dx-err p`, app: `${A} .dx-err p`, proprieta: ["max-width", "margin", "line-height", "color"] },
  { id: "stati.rotto-azioni", vista: "stati-rotto", prototipo: `${P} .dx-err-do`, app: `${A} .dx-err-do`, proprieta: ["gap", "margin", ...ALLINEAMENTO] },
  { id: "stati.testa", vista: "stati-testa", prototipo: `${P} .dx-hf[data-k="hdr"]`, app: `${A} .dx-hf[data-k="hdr"]`, proprieta: ["border-radius", "box-shadow", "background"] },
  { id: "stati.testa-nome", vista: "stati-testa", prototipo: `${P} .dx-hf[data-k="hdr"] > span`, app: `${A} .dx-hf[data-k="hdr"] > span`, proprieta: ["left", "padding", "border-radius", "background", "font", "color"] },
];

export const ANIMAZIONI = [];
