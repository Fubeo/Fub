# Il motore dei documenti nel client

Il nuovo editor dei documenti fa girare WordCraft nel worker del client, non
nel processo dell'host (ADR [0255](../decisions/0255-documenti-con-wordcraft-nel-worker.md)).
L'host resta il padrone del disco: legge e scrive i pacchetti e innesta i
byte che il motore serializza nell'originale. Lo strato dei motori dell'host
è in [motori.md](motori.md).

## Il ponte

`crates/fub-docx-wasm` porta il motore di WordCraft (sessioni, impaginazione,
caratteri) nel worker del client, come modulo WebAssembly che non importa
niente (ADR 0255): niente disco, rete, orologio o JavaScript. Non è ancora
caricato da nessuna parte del client; lo userà il nuovo editor dei documenti.

- Un handle per documento aperto (al più 32), ognuno con la sua sessione e
  la sua cronologia di annulla; il riquadro manda la propria selezione con
  il comando, che il ponte stringe dentro il documento.
- I comandi sono un elenco chiuso (`src/commands.rs`, un test verifica che
  il motore li abbia tutti); fuori restano salvare, stampare e tutto ciò che
  tocca il disco: li fa l'host, che riceve i byte del pacchetto.
- La pagina si dà come lista di disegno JSON (`src/display.rs`): lettere,
  riempimenti, linee, inchiostro, immagini, gruppi trasformati e ritagliati;
  quello che non sa ancora dire si conta in `skip`.
- Dopo un comando il ponte rifà solo le ultime quattro pagine che ha dato, se
  l'impaginazione è cambiata, e dice quali sono diverse.
- Gli errori sono parole stabili (`request`, `limit`, `handle`, `locked`,
  `unreadable`, `command`, `params`, `disabled`, `failed`, `page`).

`node .github/scripts/check-docx-wasm.mjs` compila il modulo come lo
compilerà il client e fallisce se importa qualcosa.
