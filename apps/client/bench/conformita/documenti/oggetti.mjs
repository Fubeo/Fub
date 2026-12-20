// La mappa dei documenti, area «oggetti» (T26): la cornice dell'oggetto preso
// con le otto maniglie, e la formula presa (`docx.css`, «l'oggetto scelto»).
// Un pezzo di `mappa-documenti.mjs`; scene dell'app `documenti-oggetto` e
// `documenti-formula` (`scene/documenti/oggetti.mjs`).
import { A, ADATTATA, P, LARGHI, apri, oggetto } from "./comuni.mjs";

export const VISTE = {
  "oggetti-immagine": { stati: LARGHI, prototipo: { prepara: async (page) => { await apri(page); await oggetto(page, { tipo: "img" }); } }, app: { scena: "documenti-oggetto", query: ADATTATA } },
  "oggetti-formula": { stati: LARGHI, prototipo: { prepara: async (page) => { await apri(page); await oggetto(page, { id: "eq1" }); } }, app: { scena: "documenti-formula", query: ADATTATA } },
};

export const PEZZI = [
  { id: "oggetti.cornice", vista: "oggetti-immagine", contesto: "documento", prototipo: `${P} .dx-frame[data-k="img"]`, app: `${A} .dx-frame[data-k="img"]`, proprieta: ["border-radius", "box-shadow", "cursor"] },
  { id: "oggetti.maniglia", vista: "oggetti-immagine", contesto: "documento", prototipo: `${P} .dx-frame > [data-h="se"]`, app: `${A} .dx-frame > [data-h="se"]`, proprieta: ["width", "height", "margin", "border-radius", "background", "box-shadow", "cursor"] },
  { id: "oggetti.formula", vista: "oggetti-formula", contesto: "documento", prototipo: `${P} .dx-frame[data-k="eq"]`, app: `${A} .dx-frame[data-k="eq"]`, proprieta: ["box-shadow", "cursor"] },
];

export const ANIMAZIONI = [];
