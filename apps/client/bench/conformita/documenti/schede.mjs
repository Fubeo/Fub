// La mappa dei documenti, area «schede» (T23): la miniatura della prima
// pagina (`docxThumb`, `.dx-th`). Un pezzo di `mappa-documenti.mjs`. Nel
// simulatore la miniatura sta nello scambiatore; nell'app sulla scheda del
// documento a riposo, nella scena `documenti-schede` (il computer: la parte
// del telefono aspetta l'interfaccia nuova del telefono).
import { LARGHI, apri } from "./comuni.mjs";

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
    app: { scena: "documenti-schede" },
  },
};

export const PEZZI = [
  { id: "schede.miniatura", vista: "schede-miniatura", prototipo: ".dx-th:not([data-broken])", app: ".dx-th:not([data-broken])", proprieta: ["height", "border-radius", "background", "box-shadow"] },
];

export const ANIMAZIONI = [];
