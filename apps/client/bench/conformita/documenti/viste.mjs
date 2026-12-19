// La mappa dei documenti, area «viste» (T28): Pagina, Scrittura e Lettura
// (`docxMode`, `docx.css` «le tre viste») e lo zoom della carta. Un pezzo di
// `mappa-documenti.mjs`; scene dell'app `documenti-scrittura` e
// `documenti-lettura` (`scene/documenti/viste.mjs`).
import { A, ADATTATA, P, LARGHI, apri, modo } from "./comuni.mjs";

const in_modo = (m) => async (page) => { await apri(page); await modo(page, m); };

export const VISTE = {
  "viste-scrittura": { stati: LARGHI, prototipo: { prepara: in_modo("scrittura") }, app: { scena: "documenti-scrittura" } },
  "viste-lettura": { stati: LARGHI, prototipo: { prepara: in_modo("lettura") }, app: { scena: "documenti-lettura", query: ADATTATA } },
};

export const PEZZI = [
  { id: "viste.scrittura-carta", vista: "viste-scrittura", prototipo: `${P} .dx[data-mode="scrittura"] .dx-paper`, app: `${A} .dx[data-mode="scrittura"] .dx-paper`, proprieta: ["background", "box-shadow", "border-radius"] },
  { id: "viste.lettura-carta", vista: "viste-lettura", contesto: "documento", prototipo: `${P} .dx[data-mode="lettura"] .dx-paper`, app: `${A} .dx[data-mode="lettura"] .dx-paper`, proprieta: ["background", "box-shadow", "border-radius"] },
];

/// Lo zoom della carta non ha una voce: nel simulatore lo muove una molla in
/// JavaScript (`dxZoomTo` → `runSpring`), che il banco delle animazioni non
/// campiona (legge le corse di `document.getAnimations()`); provato il
/// 2026-12-14, la carta resta ferma in tutti i campioni. La molla dello zoom
/// la prova il test della sua curva in `src/editors/documenti/views/zoom.test.ts`.
export const ANIMAZIONI = [];
