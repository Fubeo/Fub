// La mappa dei documenti, area «schede» (T23): la miniatura della prima
// pagina (`docxThumb`, `.dx-th`). Un pezzo di `mappa-documenti.mjs`. Nel
// simulatore la miniatura sta nello scambiatore; nell'app sulla scheda del
// documento, nella scena `documenti-telefono` di T23.
import { LARGHI, apri, attende } from "./comuni.mjs";

export const VISTE = {
  "schede-miniatura": {
    stati: LARGHI,
    prototipo: {
      prepara: async (page) => {
        // lo scambiatore mostra il file aperto prima: un altro documento
        await apri(page, "docx-verbale");
        await apri(page);
        await page.evaluate(() => window.__fub.openSwitcher());
        await page.waitForSelector(".dx-th");
      },
    },
    app: { scena: "documenti-telefono" },
  },
};

export const PEZZI = attende("T23", [
  { id: "schede.miniatura", vista: "schede-miniatura", prototipo: ".dx-th:not([data-broken])", app: ".dx-th:not([data-broken])", proprieta: ["height", "border-radius", "background", "box-shadow"] },
]);

export const ANIMAZIONI = [];
