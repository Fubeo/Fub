// La mappa di conformità della carta del disegno nella cornice (T2 del piano
// `piano/cornice-disegno`, la prima mappa delle parti del disegno): la pagina
// del simulatore (`.svv-page`) contro quella dell'app (`.draw-page`), nella
// scena `draw-open`, spazio Semplice. La carta dell'app c'è già
// (`editors/spatial/tools/editor/carta.ts`): il pezzo si legge sempre, anche
// in CI. Il filtro della carta scura non si confronta qui: il simulatore la
// scurisce con le variabili della carta (`--svv-paper`), l'app inverte il
// disegno (`.draw-preview`, `.spatial-painter`), e le due cose non hanno una
// proprietà in comune sulla pagina.
//
// Comandi:
//   node bench/conformita/estrai.mjs disegno-cornice-carta   → disegno-cornice-carta.json
//   npm run bench:conformita -- --prototipo=disegno-cornice-carta  (--attese: anche i pezzi in attesa)
import { A, P, TUTTI, apriNelPrototipo, prototipo } from "./disegno-cornice/comuni.mjs";

export { STATI, TRADUZIONE, TRADUZIONI } from "./disegno-cornice/comuni.mjs";
export const PROTOTIPO = prototipo("carta");

export const VISTE = {
  carta: {
    stati: TUTTI,
    prototipo: { prepara: (page) => apriNelPrototipo(page, { spazio: "simple", modo: "modifica" }) },
    app: { scena: "draw-open" },
  },
};

export const PEZZI = [
  { id: "carta.pagina", vista: "carta", prototipo: `${P} .svv-page`, app: `${A} .draw-page`, proprieta: ["background-color", "box-shadow", "border-radius"] },
];

// Lo stato a 390 px del piano manca: vedi `TELEFONO` in `disegno-cornice/comuni.mjs`.
export const DA_COPRIRE = [];
export const ANIMAZIONI = [];
export const DA_COPRIRE_ANIMAZIONI = [];
