// Le figure delle card (simulatore, `settings-preview.js`, `pvArt`): un disegno
// per ogni scelta. Per ora ci sono i campioni dei caratteri (`fg-face`); una
// card senza la sua figura tiene il riquadro vuoto.
//
// Differenze dal simulatore, ognuna col suo perché:
// - la famiglia la dà la serie montata (`themeSeries`), la stessa che poi
//   veste l'app, non la tabella `setFont`;
// - il testo sta in `.setting-face-big` e `.setting-face-line`, non in `b` e
//   `i`: l'anatomia della pelle vuole hook unici in tutta la serie.
import { themeSeries } from "../../../../theme/theme";

export type FaceKind = "read" | "ui" | "mono";

const SAMPLE: Readonly<Record<FaceKind, string>> = {
  read: "Le luci arrivano",
  ui: "Apri accanto",
  mono: "fn(x) → 0",
};

/// Il carattere di una voce dei caratteri: la famiglia che la serie le dà.
export function fontOf(kind: FaceKind, value: string): string {
  const series = themeSeries();
  const fonts = kind === "read" ? series.readingFonts : kind === "ui" ? series.uiFonts : series.monoFonts;
  return (fonts && fonts[value]) ?? "";
}

/// Riempie il riquadro di una card dei caratteri col campione scritto nel
/// carattere che la card sceglie. Le altre facce non sono ancora disegnate.
export function paintFace(art: HTMLElement, face: string | undefined, value: string): void {
  if (face !== "read" && face !== "ui" && face !== "mono") return;
  art.classList.add("setting-face");
  art.style.fontFamily = fontOf(face, value);
  const big = document.createElement("span");
  big.className = "setting-face-big";
  big.textContent = "Ag";
  const line = document.createElement("span");
  line.className = "setting-face-line";
  line.textContent = SAMPLE[face];
  art.append(big, line);
}
