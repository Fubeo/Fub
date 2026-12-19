// La mappa dei documenti, area «pannelli» (T29): revisioni e commenti nella
// barra destra (`docx-side.js`, `docx.css` «il filo di un commento») e i
// fumetti nel margine. Un pezzo di `mappa-documenti.mjs`; scena dell'app
// `documenti-revisioni` (la lettera del banco). Le schede stanno nella barra destra
// della cornice, fuori dal riquadro: si leggono senza `.pane`.
import { A, P, LARGHI, ALLINEAMENTO, apri, attende } from "./comuni.mjs";

export const VISTE = {
  "pannelli-revisioni": {
    stati: LARGHI,
    prototipo: { prepara: async (page) => { await apri(page); await page.waitForSelector(".dx-side-top"); } },
    app: { scena: "documenti-revisioni" },
  },
};

export const PEZZI = [
  { id: "pannelli.testa", vista: "pannelli-revisioni", prototipo: ".dx-side-top", app: ".dx-side-top", proprieta: ["padding", ...ALLINEAMENTO] },
  { id: "pannelli.registra", vista: "pannelli-revisioni", prototipo: ".dx-side-top .tog[data-dx-track]", app: ".dx-side-top .tog[data-dx-track]", proprieta: ["min-height", "padding", "border-radius", "font", "color"] },
  { id: "pannelli.revisione", vista: "pannelli-revisioni", prototipo: ".dx-card[data-dx-rev]", app: ".dx-card[data-dx-rev]", proprieta: ["padding", "border-radius", "background", "box-shadow", "font", "color"] },
  { id: "pannelli.commento", vista: "pannelli-revisioni", prototipo: ".dx-card[data-dx-cm]", app: ".dx-card[data-dx-cm]", proprieta: ["padding", "border-radius", "background", "box-shadow", "font", "color"] },
  { id: "pannelli.azioni", vista: "pannelli-revisioni", prototipo: ".dx-card[data-dx-rev] .dx-cas", app: ".dx-card[data-dx-rev] .dx-cas", proprieta: ["gap", "margin-top", "margin-right", "margin-bottom", "opacity"] }, // il margine sinistro è `auto`: in pixel dipende dalla larghezza del pannello e dal testo di autore e data
  { id: "pannelli.azione", vista: "pannelli-revisioni", prototipo: ".dx-card[data-dx-rev] .dx-ca[data-dx-acc]", app: ".dx-card[data-dx-rev] .dx-ca[data-dx-acc]", proprieta: ["width", "height", "border-radius", "color"] },
  { id: "pannelli.risposta", vista: "pannelli-revisioni", prototipo: ".dx-card .dx-re", app: ".dx-card .dx-re", proprieta: ["margin", "padding", "box-shadow"] },
  { id: "pannelli.tutte", vista: "pannelli-revisioni", prototipo: ".dx-side-all", app: ".dx-side-all", proprieta: ["gap", "padding"] },
  { id: "pannelli.tutte-pulsante", vista: "pannelli-revisioni", prototipo: '.dx-side-all .of-btn[data-dx-all="1"]', app: '.dx-side-all .of-btn[data-dx-all="1"]', proprieta: ["height", "padding", "border-radius", "font", "color", "background"] },
  // I fumetti nel margine sono la seconda parte di T29.
  ...attende("T29", [
    { id: "pannelli.fumetto", vista: "pannelli-revisioni", contesto: "documento", prototipo: `${P} .dx-bub`, app: `${A} .dx-bub`, proprieta: ["width", "height", "border-radius", "background", "color", "box-shadow"] },
  ]),
];

/// Il pannello laterale scorre col moto della barra destra della cornice
/// (`railGlide`), che misura la mappa della cornice; le schede delle revisioni
/// hanno solo transizioni di stato. Nessuna voce qui.
export const ANIMAZIONI = [];
