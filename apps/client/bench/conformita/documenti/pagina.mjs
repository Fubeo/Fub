// La mappa dei documenti, area «pagina» (T21): la tela, la carta dipinta e i
// suoi livelli (`docx.css` del simulatore, «la pagina è dipinta»). Un pezzo di
// `mappa-documenti.mjs`. Nell'app, la scena `documenti-lettera`
// (`scene/documenti/lettera.mjs`) apre la lettera d'esempio dietro la
// bandiera dell'editor nuovo; la vista stretta usa la stessa scena, perché la
// finestra la dà lo stato della mappa.
// La carta si confronta per la sua cornice DOM: il testo è dipinto sul canvas.
import { A, P, LARGHI, STRETTI, TUTTI, ALLINEAMENTO, apri } from "./comuni.mjs";

export const VISTE = {
  "pagina-lettera": { stati: TUTTI, prototipo: { prepara: (page) => apri(page) }, app: { scena: "documenti-lettera" } },
  // Lo scorrimento stretto dipende dalla larghezza dell'editor (`@container
  // dxw (max-width: 520px)`), non della finestra: nella «Stretta» del
  // simulatore (760) l'editor sta sotto i 520 px, nell'app a 700 la barra
  // laterale va sopra il riquadro e l'editor resta sui 644. Qui il riquadro
  // dell'app si stringe sotto la soglia, per confrontare la stessa regola.
  "pagina-stretta": {
    stati: STRETTI,
    prototipo: { prepara: (page) => apri(page) },
    app: {
      scena: "documenti-lettera",
      prepara: (page) =>
        page.evaluate((s) => {
          const dx = document.querySelector(s);
          if (dx?.parentElement) dx.parentElement.style.maxWidth = "480px";
        }, `${A} .dx`),
    },
  },
};

export const PEZZI = [
  { id: "pagina.editor", vista: "pagina-lettera", prototipo: `${P} .dx`, app: `${A} .dx`, proprieta: ["flex-direction", ...ALLINEAMENTO] },
  { id: "pagina.corpo", vista: "pagina-lettera", prototipo: `${P} .dx-body`, app: `${A} .dx-body`, proprieta: ["margin"] },
  { id: "pagina.scorrimento", vista: "pagina-lettera", stati: LARGHI, prototipo: `${P} .dx-scroll`, app: `${A} .dx-scroll`, proprieta: ["padding", "overflow-y", "background"] },
  { id: "pagina.scorrimento-stretto", vista: "pagina-stretta", prototipo: `${P} .dx-scroll`, app: `${A} .dx-scroll`, proprieta: ["padding"] },
  { id: "pagina.carta", vista: "pagina-lettera", contesto: "documento", prototipo: `${P} .dx-paper`, app: `${A} .dx-paper`, proprieta: ["border-radius", "background", "box-shadow"] },
  { id: "pagina.dipinto", vista: "pagina-lettera", contesto: "documento", prototipo: `${P} .dx-paper > canvas`, app: `${A} .dx-paper > canvas`, proprieta: ["display", "border-radius"] },
  { id: "pagina.margini", vista: "pagina-lettera", contesto: "documento", prototipo: `${P} .dx-guide`, app: `${A} .dx-guide`, proprieta: ["border-radius", "box-shadow", "opacity"] },
];

/// La carta adattata al tema scuro: nel simulatore è accesa all'apertura
/// (`adapt: true`, `dxTone`), nell'app la porta T28 (`night.ts`, la riga di
/// `data-ink` e `data-paper` nella tabella del piano). Fino ad allora la carta
/// resta bianca anche di notte.
export const DA_COPRIRE = [
  {
    id: "pagina.carta",
    proprieta: ["background", "box-shadow"],
    stati: ["scuro-1280", "scuro-700"],
    perche: "T28: la carta adattata al tema scuro (`night.ts` da `dxTone`), accesa all'apertura nel simulatore",
  },
];

/// Lo zoom della carta lo misura l'area «viste».
export const ANIMAZIONI = [];
