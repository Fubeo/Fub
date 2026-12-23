// La barra di lettura di un PDF lungo (`piano/cornice-margine`, T18), sul PDF
// di 240 pagine di `shell-pdf.mjs` già letto fino a pagina 38, come nel
// prototipo: `?letto=38` mette quella pagina nello stato di vista del vault.
import { openLongPdf } from "./shell-pdf.mjs";

export const QUERY_LETTURA = "pdf-scena=lungo&letto=38";

/// Il PDF lungo aperto, con la riga nella testata.
export async function apriLettura(page) {
  await openLongPdf(page);
  await page.waitForSelector(".pane.focus .ph-doc > .rp-bar");
}

export const S_LEGATO = [
  {
    id: "legato-lettura",
    title: "Quanto si è letto di un PDF lungo: la riga sottile sotto il nome, al 16%",
    query: QUERY_LETTURA,
    prepare: apriLettura,
  },
];
