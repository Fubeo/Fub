// Il PDF lungo nella shell (piano `piano/cornice-pdf` T1): la scena da cui il
// banco di conformità del lettore (`conformita/mappa-pdf.mjs`) legge l'app.
// `?pdf-scena=lungo` mette nel vault `Libri/prova-lunga.pdf`, le 240 pagine
// di `bench/pdf-fixture.ts`, lo stesso documento del prototipo.
import { fromTreeDrawer, openFolder } from "./gesti-documenti.mjs";

export const PDF_LUNGO = "Libri/prova-lunga.pdf";

/// Apre il PDF lungo dall'albero e aspetta la prima pagina: il contatore
/// delle pagine dice un numero e la tela della prima pagina è disegnata.
export async function openLongPdf(page) {
  await fromTreeDrawer(page, async () => {
    await openFolder(page, "Libri");
    await page.click(`#file-list .tree-row[data-path="${PDF_LUNGO}"]`);
    await page.waitForSelector(".pane.focus .pdv");
  });
  await page.waitForFunction(() => {
    const pdf = document.querySelector(".pane.focus .pdv");
    return /\d/.test(pdf?.querySelector(".pdv-pg span")?.textContent ?? "")
      && (pdf?.querySelector(".pdv-page canvas.pdv-base")?.width ?? 0) > 0;
  });
  await page.mouse.move(0, 0);
}

/// La scena del PDF lungo aperto.
export const S_PDF = {
  id: "pdf-lungo",
  title: "Il PDF lungo aperto: 240 pagine, la prima disegnata, il contatore delle pagine",
  query: "pdf-scena=lungo",
  prepare: openLongPdf,
};
