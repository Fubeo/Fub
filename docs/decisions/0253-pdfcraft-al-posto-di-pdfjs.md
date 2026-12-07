# 0253 — PdfCraft al posto di pdf.js

- **Stato:** accolta
- **Data:** 2026-12-06
- **Area:** motori

## Contesto

Il visore dei PDF si appoggia inizialmente a `pdf.js` nel worker del browser e non può
salvare annotazioni dentro il PDF né estrarre il testo nell'indice di ricerca
del vault sul lato nativo. Come valutato nella prova del motore
([ADR 0247](0247-la-prova-del-motore-del-pdf.md)) e sulla base comune dei
motori Craft ([ADR 0252](0252-una-base-per-i-motori-craft.md)), PdfCraft
permette un solo motore Rust per resa a tessere, testo e salvataggio
incrementale.

## Decisione

1. **Ordine di migrazione: prima la vista, poi il motore.** Prima si porta la
   nuova vista PDF della cornice sopra `pdf.js` attraverso la stessa interfaccia
   `PdfEngine` estesa coi metodi facoltativi `pageText` e `renderTile`; poi
   entra PdfCraft dietro l'impostazione temporanea `pdf.engine` (`pdfjs` /
   `pdfcraft`), così il confronto visivo e prestazionale avviene sulla vista
   vera prima del passaggio definitivo e della rimozione di `pdf.js`.
2. **Due componenti con confini netti:**
   - `fub-pdf-wasm`: modulo WebAssembly eseguito nel worker della vista per la
     resa a tessere, il testo di pagina e il sommario, senza accesso a rete o
     filesystem;
   - `fub-format-pdf`: adattatore nativo nell'host per indicizzazione del testo
     dei PDF nel vault e salvataggio verificato (`pdf_save`), appoggiato a
     `fub-motori` per il budget di memoria dei buffer condivisi.
3. **Vincoli di prodotto approvati:**
   - **Annotazioni in `.fubann` di serie** (scelta D1): il file `.fubann`
     affiancato resta il predefinito anche dopo l'introduzione delle
     annotazioni interne (`pdf.annotations`) e dell'azione «Porta dentro il
     PDF».
   - **Perimetro iniziale** (scelta D6): compilazione moduli AcroForm,
     organizzatore pagine e oscuramento distruttivo restano fuori da questo
     ciclo.
   - **Firmati e protetti** (scelta D9): i PDF firmati o certificati usano solo
     aggiornamenti incrementali con avviso esplicito; la password dei PDF
     protetti vive solo in memoria col worker e non viene salvata su disco.

## Conseguenze

- La vista PDF non conosce i dettagli di `pdf.js` né di PdfCraft: parla solo
  con `PdfEngine`.
- I dettagli dei due componenti stanno in
  [i motori Craft](../architecture/motori-craft.md) e
  [componenti e confini](../architecture/components-and-boundaries.md).
