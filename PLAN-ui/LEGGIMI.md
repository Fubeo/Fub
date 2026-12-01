# Prototipo del piano «Il PDF nella cornice nuova»

Questa cartella contiene la copia di riferimento del simulatore «Fub, la cornice nuova» (versione 41) usata dai compiti di `PLAN.md` e dal banco di conformità (`apps/client/bench/conformita/mappa-pdf.mjs`).

## Contenuto

- `pdf.html` — la pagina montata del simulatore; si apre sempre servita da un indirizzo HTTP (mai `file:`), perché carica `pdf-motore.js` e i PDF con `fetch`.
- `pdf-motore.js` — il motore `pdf.js` del prototipo (con la funzione `night()` usata in T8).
- `prova-lunga.pdf` e `modulo-pdf.pdf` — i PDF di prova del prototipo.
- `genera-pdf.mjs` — lo script di riferimento (`lunga()`) usato da T1 per costruire il PDF lungo sintetico in `apps/client/bench/pdf-fixture.ts`.
- `src/` — i sorgenti del prototipo da leggere per intero prima di scrivere codice (`pdf-view.js`, `pdf-doc.js`, `pdf-tools.js`, `pdf.css`, `ink-core.js`, `ink.css`, `graph.css`, `icons.js`, `sheet.js`, `margin.js`, `margin.css`, `legato.js`, `core.js`, `menus.js`, `cite.js`, `cite.css`). `margin.js` e `margin.css` sono qui in sola lettura per i tre riquadri di T15.
- `scene/t.mjs` e `scene/scena-pdf.mjs` — il banco del prototipo per vedere e fotografare le scene (`pdf1`, `pdfzoom`, `pdfzp`, `pdfcarta`, `pdfcerca`, `pdfmini`, `pdftesto`, `pdfmod`, `pdfastuccio`, `pdflazo`, `pdflato`, `pdfpostit`, `pdfnota`, `pdfsel`, `pdfscorri`, `pdfgiro`).
- `piani-craft.txt` — copia dei piani `base` e `pdf` da `src/piani-craft-dati.js` del simulatore (29/11/2026), seguita dai compiti T26–T50 di `PLAN.md`.
- `note-simulatore.md` — il `LEGGIMI.md` integrale del simulatore (tabella dei moduli e note di versione).

## Come guardare una scena

Dalla radice del repository (o passando `FUB_CLIENT=<percorso di apps/client>` in un worktree senza `node_modules`):

```bash
node PLAN-ui/scene/t.mjs pdf1
```

Le foto vengono salvate in `PLAN-ui/scene/shots/` (cartella locale, non committata). Per aprire il PDF lungo dalla console della pagina servita: `window.__fub.show('pdf-lungo')`.
