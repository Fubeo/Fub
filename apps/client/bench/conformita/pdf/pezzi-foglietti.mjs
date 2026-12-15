// La mappa del PDF, i foglietti (T23): il foglietto aperto (la carta, il
// lembo, la testata, il testo, i sei colori) e il suo segno sulla pagina.
import { attende, clic, entrata, modifica, pagina, pezzo } from "./comuni.mjs";

const V = "pdf-foglietto";
const FERMO = '.pdk-nc:not([aria-pressed="true"])';

export const PEZZI = attende("T23", [
  pezzo("foglietti.foglio", V, ".pdk-note", ["width", "min-height", "color", "font"]),
  pezzo("foglietti.fondo", V, ".pdk-note::before", ["border-radius", "background", "filter"]),
  pezzo("foglietti.lembo", V, ".pdk-note::after", ["width", "height", "border-top-left-radius", "background", "filter"]),
  pezzo("foglietti.testata", V, ".pdk-nh", ["height", "padding", "border-radius", "background", "font"]),
  pezzo("foglietti.pagina", V, ".pdk-nh span", ["opacity"]),
  pezzo("foglietti.bottone", V, ".pdk-nb", ["width", "height", "border-radius", "opacity"]),
  pezzo("foglietti.testo", V, ".pdk-note textarea", ["min-height", "padding", "color", "caret-color", "font"]),
  pezzo("foglietti.colori", V, ".pdk-nf", ["height", "padding", "gap"]),
  pezzo("foglietti.colore", V, FERMO, ["width", "height", "border-radius"]),
  pezzo("foglietti.colore-dentro", V, `${FERMO}::before`, ["width", "height", "border-radius", "background", "box-shadow"]),
  pezzo("foglietti.colore-scelto", V, '.pdk-nc[aria-pressed="true"]::before', ["box-shadow"]),
  pezzo("foglietti.segno", V, ".pdk-n .pdk-n1", ["fill", "stroke", "stroke-width"]),
]);

/// Il foglietto nasce dal suo segno: si apre dal suo angolo, raddrizzandosi
/// (molla `snap` di `pdkNoteOpen`).
export const ANIMAZIONI = attende("T23", [
  entrata({
    id: "foglietti.apre",
    prepara: async (page, r) => {
      await modifica(page, r);
      await clic(page, `${r} .pdk [data-pdk="note"]`);
    },
    gesto: async (page, r) => {
      const p = await pagina(page, r);
      await page.mouse.click(p.x + p.width * 0.7, p.y + 220);
    },
    compare: ".pdk-note",
    elementi: [["foglio", ".pdk-note"]],
  }),
]);
