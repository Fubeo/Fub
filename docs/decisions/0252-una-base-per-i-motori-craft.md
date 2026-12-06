# 0252 — Una base comune per i motori Craft

- **Stato:** accolta
- **Data:** 2026-12-06
- **Area:** motori

## Contesto

Fub integra motori di terzi della famiglia Craft (fogli, documenti, disegni,
PDF) come copie nel repository sotto `vendor/`. Con più motori Craft nello
stesso workspace Cargo, ciascuno porta dipendenze condivise (`craft-libs` e
renderizzatori PDF come `hayro`). Senza una revisione unica, Cargo compila
due versioni dello stesso crate, raddoppia la dimensione dei binari e rende
imprevedibili le patch locali.

## Decisione

1. **Una sola copia comune (`vendor/craft-libs`).** Le librerie condivise dai
   motori Craft vivono in una sola cartella a una sola revisione dichiarata,
   aggiornata in modo esplicito.
2. **Un solo `hayro` nel workspace.** L'esportazione PDF e i motori Craft
   condividono lo stesso `hayro`, evitando duplicazioni nell'albero Cargo.
3. **Intestazione obbligatoria sulle patch locali.** Ogni modifica locale a un
   crate copiato sotto `vendor/` porta un'intestazione che dichiara il motivo
   e il riferimento al piano o all'issue, così un aggiornamento futuro non la
   perde per sbaglio.
4. **Librerie vietate e conto dei buffer condivisi.** Le dipendenze proibite
   (GPU, rete, OCR, motori JS, crittografia nativa non autorizzata) sono
   bloccate sull'albero `normal` da `check-motori.mjs`, e i buffer condivisi
   dei documenti rientrano nel budget di memoria di `fub-motori` senza essere
   contati due volte né scaricati come cache.

## Conseguenze

- Ogni aggiornamento di un motore Craft allinea prima `vendor/craft-libs`.
- I dettagli operativi e le regole di verifica stanno nella pagina sorella
  [i motori Craft](../architecture/motori-craft.md).
