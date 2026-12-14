// La mappa del foglio, area «griglia» (T41). Nel simulatore le celle, le
// intestazioni, la selezione, la cella attiva e la maniglia sono dipinte su
// una tela (`xlsx.js`, i colori letti da CSS con `xlTone`): non hanno un
// elemento da leggere, e T41 confronta i loro colori sulle regole (T15). Qui
// si confrontano le cornici di DOM attorno: la cella in scrittura e il
// cartellino di un commento. Il lampo dopo un comando (`xlFlash`) e l'arrivo
// su una cella (`xlGoal`) sono dipinti anche loro, fuori dalla portata del
// banco delle animazioni (che legge `document.getAnimations()`): li prova T41
// col test delle loro curve.
import { A, X, attende } from "./comuni.mjs";

export const PEZZI = attende("T41", [
  // Nell'app la cornice (`-frame`) sta sopra il testo e resta trasparente:
  // la carta della cella aperta è sul suo contenitore (`grid.css`).
  { id: "griglia.cella-in-scrittura", vista: "xl-formula", prototipo: `${X} .xl-ed[data-on]`, app: `${A} .grid-cell-editor-frame`, proprieta: ["border-radius", "box-shadow"] },
  { id: "griglia.cella-in-scrittura-carta", vista: "xl-formula", prototipo: `${X} .xl-ed[data-on]`, app: `${A} .grid-cell-editor`, proprieta: ["background"] },
  // Il cartellino del commento si apre su `document.body` (`comment-card.ts`,
  // `kit/popover.ts`), fuori dal riquadro.
  { id: "griglia.nota", vista: "xl-nota", prototipo: `${X} .xl-note`, app: ".grid-comment-card", proprieta: ["width", "padding", "border-radius", "background", "box-shadow", "font"] },
]);

const TELA = "nel simulatore è dipinto sulla tela della griglia, senza un elemento da leggere: T41 confronta i colori sulle regole che la tela legge (`xlTone`)";

export const DA_COPRIRE = [
  { id: "griglia.intestazioni", prototipo: null, app: `${A} .grid-column-header-row`, perche: TELA },
  { id: "griglia.selezione", prototipo: null, app: `${A} .grid-selection`, perche: TELA },
  { id: "griglia.cella-attiva", prototipo: null, app: `${A} .grid-cell.active`, perche: TELA },
  { id: "griglia.maniglia", prototipo: null, app: `${A} .grid-selection`, perche: TELA },
  { id: "griglia.riferimenti", prototipo: null, app: `${A} .grid-mark-ants`, perche: TELA },
  // Le regole della tela del simulatore (`.xl-cv`, `.xl-mk`, `.xl-scroll`):
  // l'app ha una griglia di DOM al posto della tela (T15).
  { id: "griglia.tela", prototipo: `${X} .xl-cv`, app: null, perche: "la tela delle celle: l'app ha una griglia di DOM (T15)", escluso: "deciso in T15" },
];

export const ANIMAZIONI = [];
