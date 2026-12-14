// La mappa dei documenti, area «pagina» (T21): la tela, la carta dipinta e i
// suoi livelli (`docx.css` del simulatore, «la pagina è dipinta»). Un pezzo di
// `mappa-documenti.mjs`. Nell'app, la scena `documenti-pagina` (nasce con
// T21) apre la lettera d'esempio dietro la bandiera dell'editor nuovo.
// La carta si confronta per la sua cornice DOM: il testo è dipinto sul canvas.
import { A, P, TUTTI, ALLINEAMENTO, apri, attende } from "./comuni.mjs";

export const VISTE = {
  "pagina-lettera": { stati: TUTTI, prototipo: { prepara: (page) => apri(page) }, app: { scena: "documenti-pagina" } },
};

export const PEZZI = attende("T21", [
  { id: "pagina.editor", vista: "pagina-lettera", prototipo: `${P} .dx`, app: `${A} .dx`, proprieta: ["flex-direction", ...ALLINEAMENTO] },
  { id: "pagina.corpo", vista: "pagina-lettera", prototipo: `${P} .dx-body`, app: `${A} .dx-body`, proprieta: ["margin"] },
  { id: "pagina.scorrimento", vista: "pagina-lettera", prototipo: `${P} .dx-scroll`, app: `${A} .dx-scroll`, proprieta: ["padding", "overflow-y", "background"] },
  { id: "pagina.carta", vista: "pagina-lettera", contesto: "documento", prototipo: `${P} .dx-paper`, app: `${A} .dx-paper`, proprieta: ["border-radius", "background", "box-shadow"] },
  { id: "pagina.dipinto", vista: "pagina-lettera", contesto: "documento", prototipo: `${P} .dx-paper > canvas`, app: `${A} .dx-paper > canvas`, proprieta: ["display", "border-radius"] },
  { id: "pagina.margini", vista: "pagina-lettera", contesto: "documento", prototipo: `${P} .dx-guide`, app: `${A} .dx-guide`, proprieta: ["border-radius", "box-shadow", "opacity"] },
]);

/// Lo zoom della carta lo misura l'area «viste».
export const ANIMAZIONI = [];
