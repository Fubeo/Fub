// La mappa dei documenti, area «immissione» (T24): il cursore, la scelta e i
// risultati della ricerca sopra la carta (`docx.css`, «i riquadri sopra la
// carta»). Un pezzo di `mappa-documenti.mjs`; scena dell'app
// `documenti-cursore` e `documenti-scelta` (`scene/documenti/immissione.mjs`:
// il cursore all'inizio della lettera, le prime tre parole scelte; il
// simulatore sceglie «olio su tela», ma si confronta lo stile, non il posto).
// Il cursore si legge a riposo (il suo lampeggio è fermo col moto ridotto).
import { A, P, LARGHI, apri, scegli } from "./comuni.mjs";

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

export const PEZZI = [
  { id: "immissione.cursore", vista: "immissione-cursore", contesto: "documento", prototipo: `${P} .dx-caret`, app: `${A} .dx-caret`, proprieta: ["width", "margin", "border-radius", "background"] },
  { id: "immissione.scelta", vista: "immissione-scelta", contesto: "documento", prototipo: `${P} .dx-sels > .dx-r`, app: `${A} .dx-sels > .dx-r`, proprieta: ["border-radius", "background", "mix-blend-mode"] },
];

/// Di notte la scelta del simulatore è quella della carta adattata
/// (`data-ink="dark"`: l'accento al 30% sul fondo scuro, senza moltiplicare);
/// nell'app la carta resta bianca finché T28 non porta `night.ts`, e sulla
/// carta bianca la scelta giusta è quella del giorno. Come `pagina.carta`.
export const DA_COPRIRE = [
  {
    id: "immissione.scelta",
    proprieta: ["background", "mix-blend-mode"],
    stati: ["scuro-1280"],
    perche: "T28: la carta adattata al tema scuro (`night.ts` da `dxTone`), da cui dipende il colore della scelta di notte",
  },
];

export const ANIMAZIONI = [];
