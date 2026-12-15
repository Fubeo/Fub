// La mappa dei documenti, area «inchiostro» (T30): l'inchiostro vivo sopra
// la carta e la striscia degli attrezzi (l'astuccio del PDF, `.pdk.dxk`).
// Un pezzo di `mappa-documenti.mjs`; scena dell'app `documenti-penna` (nasce
// con T30). La pelle della striscia (`.pdk`) è del piano del PDF: i suoi
// pezzi attendono quel piano; il posto della striscia sul documento è di T30.
import { A, P, LARGHI, apri, attende, sezione } from "./comuni.mjs";

export const VISTE = {
  "inchiostro-penna": {
    stati: LARGHI,
    prototipo: {
      prepara: async (page) => {
        await apri(page);
        await sezione(page, "draw");
        await page.evaluate(() => window.__fub.dxApi.dxTool(window.__fub.DX["docx-lettera"], "pen"));
        await page.waitForSelector(`${P} .dx[data-tool="pen"]`);
      },
    },
    app: { scena: "documenti-penna" },
  },
};

export const PEZZI = [
  ...attende("T30", [
    { id: "inchiostro.vivo", vista: "inchiostro-penna", prototipo: `${P} .dx-inkl`, app: `${A} .dx-inkl`, proprieta: ["z-index", "pointer-events"] },
    { id: "inchiostro.palco", vista: "inchiostro-penna", prototipo: `${P} .dx[data-tool="pen"] .dx-stage`, app: `${A} .dx[data-tool="pen"] .dx-stage`, proprieta: ["cursor", "touch-action"] },
    { id: "inchiostro.posto", vista: "inchiostro-penna", prototipo: `${P} .dx[data-dxk="basso"] .dx-scroll`, app: `${A} .dx[data-dxk="basso"] .dx-scroll`, proprieta: ["padding-bottom"] },
  ]),
  ...attende("piano/cornice-pdf", [
    { id: "inchiostro.astuccio", vista: "inchiostro-penna", prototipo: `${P} .pdk.dxk`, app: `${A} .pdk.dxk`, proprieta: ["height", "padding", "gap", "border-radius", "background", "box-shadow"] },
  ]),
];

/// La striscia non entra con un moto: nel simulatore sta sempre sotto il
/// documento (`.pdk.dxk`, nessuna animazione d'ingresso in `pdf.css`), e i
/// passaggi dei suoi pulsanti sono transizioni di stato. Nessuna voce.
export const ANIMAZIONI = [];
