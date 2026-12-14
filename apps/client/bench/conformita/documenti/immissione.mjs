// La mappa dei documenti, area «immissione» (T24): il cursore, la scelta e i
// risultati della ricerca sopra la carta (`docx.css`, «i riquadri sopra la
// carta»). Un pezzo di `mappa-documenti.mjs`; scena dell'app
// `documenti-scelta` (nasce con T24: la lettera con «olio su tela» scelto).
// Il cursore si legge a riposo (il suo lampeggio è fermo col moto ridotto).
import { A, P, LARGHI, apri, attende, scegli } from "./comuni.mjs";

export const VISTE = {
  "immissione-cursore": {
    stati: LARGHI,
    prototipo: { prepara: async (page) => { await apri(page); await scegli(page, "Gentile", true); } },
    app: { scena: "documenti-cursore" },
  },
  "immissione-scelta": {
    stati: LARGHI,
    prototipo: { prepara: async (page) => { await apri(page); await scegli(page, "olio su tela"); } },
    app: { scena: "documenti-scelta" },
  },
};

export const PEZZI = attende("T24", [
  { id: "immissione.cursore", vista: "immissione-cursore", contesto: "documento", prototipo: `${P} .dx-caret`, app: `${A} .dx-caret`, proprieta: ["width", "margin", "border-radius", "background"] },
  { id: "immissione.scelta", vista: "immissione-scelta", contesto: "documento", prototipo: `${P} .dx-sels > .dx-r`, app: `${A} .dx-sels > .dx-r`, proprieta: ["border-radius", "background", "mix-blend-mode"] },
]);

export const ANIMAZIONI = [];
