# Il motore dei documenti nel client

Il nuovo editor dei documenti fa girare WordCraft nel worker del client, non
nel processo dell'host (ADR [0255](../decisions/0255-documenti-con-wordcraft-nel-worker.md)).
L'host resta il padrone del disco: legge e scrive i pacchetti e innesta i
byte che il motore serializza nell'originale. Lo strato dei motori dell'host
è in [motori.md](motori.md).

## Il ponte

`crates/fub-docx-wasm` porta il motore di WordCraft (sessioni, impaginazione,
caratteri) nel worker del client, come modulo WebAssembly che non importa
niente (ADR 0255): niente disco, rete, orologio o JavaScript. Lo carica il
worker dei documenti (sotto); nessun editor monta ancora il worker.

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

La finestra legge la lista con i tipi e la guardia di
`apps/client/src/editors/documenti/engine/display.ts`: una voce di forma
diversa è un errore, non una pagina dipinta a metà. La fixture
`apps/client/src/__fixtures__/docx-display.json` è la prima pagina di un
documento del corpus come la scrive il ponte (`UPDATE_MIRROR=1 cargo test -p
fub-docx-wasm`), e il test della guardia la legge.

`node .github/scripts/check-docx-wasm.mjs` (nella CI e in `scripts/check.sh
--rapido` quando cambiano il ponte, il motore o il worker) compila il modulo
con la funzione del plugin del client e fallisce se importa qualcosa o se, compresso con
brotli, supera il suo tetto. Poi lo fa lavorare, istanziato senza import: un
carattere, un documento del corpus, la prima pagina, una parola scritta, il
pacchetto e i pacchetti ostili del corpus, che devono dare un errore e mai una
trappola. Stampa i tempi e la memoria.

## Il worker

I file sono in `apps/client/src/editors/documenti/engine/`.

- **Il modulo.** Il plugin di Vite `apps/client/build/docx-wasm.mjs` (lo
  stesso passo della lavagna, in `build/rust-wasm.mjs`, con
  `CARGO_TARGET_DIR=target/docx-wasm`) dà il modulo virtuale
  `virtual:fub-docx-wasm` (`docxWasmUrl`, `loadDocxWasm()`, `docxWasmHash`).
  Compila solo quando qualcuno importa il modulo virtuale: lo importa soltanto
  `worker.ts`, e nella build i worker hanno i loro plugin
  (`worker.plugins` in `vite.config.ts`), da cui esce l'asset
  `fub-docx-<hash>.wasm`.
- **`worker.ts`** compila il modulo (`compileStreaming`, poi i byte) e lo
  istanzia con un oggetto d'import vuoto. Se la politica della pagina (la CSP
  di WebKitGTK) rifiuta la compilazione nel worker, manda i byte alla finestra
  con `needModule`: la finestra lo compila (`load.ts`) e gli rimanda il
  `WebAssembly.Module`, oppure `moduleFailed`. La finestra non importa il
  modulo virtuale, quindi l'asset resta uno.
- **`worker-core.ts`** traduce il protocollo (`protocol.ts`) nell'interfaccia
  C del ponte. Ogni risposta del ponte passa una guardia: una forma
  inattesa è `invalid_reply`. Gli errori del ponte restano con la loro parola.
  Il modulo che non si carica dà `load_failed`, e la chiamata dopo riprova.
  Un'eccezione del modulo durante una chiamata (una trappola, `panic=abort`)
  dà `trap` a quella e a ogni chiamata dopo: l'istanza non si usa più.
- **Le pagine.** `cmd` e `display` portano la revisione del documento (il
  numero di comandi che l'hanno cambiato): una pagina con una revisione più
  vecchia dell'ultimo comando non si dipinge.
- **`client.ts`** è la finestra: una coda ordinata per documento, l'avviso
  «sto preparando» se il primo avvio passa i 150 ms, e la caduta (`trap`, o un
  errore del worker) come evento tipato. Alla chiamata dopo parte un worker
  nuovo, e i documenti li riapre la sessione. Gli id dei documenti sono del
  client: una chiamata per un documento del worker caduto risponde `trap` e
  non arriva mai a un documento del worker nuovo, che ricomincia a contare i
  suoi handle. Dopo `dispose` non resta nessun ascoltatore.
- **`fake-worker.ts`** parla lo stesso protocollo in memoria, con un
  documento finto di due pagine, per le prove e per il banco.

Le prove col modulo vero (`worker-core.motore.test.ts`: apre un documento del
corpus, scrive, dipinge, serializza, riapre, e prova gli errori tipati e i
pacchetti ostili) chiedono la compilazione di WordCraft, minuti la prima
volta. Girano solo con `FUB_DOCX_WASM=1`: nella CI nel job degli invarianti,
dopo `check-docx-wasm.mjs` che ha già fatto il modulo, e in `scripts/check.sh`
con lo scope del ponte. Le altre prove del worker usano un ponte finto o il
worker finto e girano sempre.
