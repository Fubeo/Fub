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
  quello che non sa ancora dire si conta in `skip`. Le lettere hanno la y
  sulla linea di base; il testo di un gruppo (una legatura, una lettera con
  l'accento a parte) sta alla sua prima lettera, vuoto alle altre. Le
  lettere che il motore dà senza testo (il numero di un elenco, il trattino a
  fine riga, i puntini di una tabulazione) prendono il carattere dalla faccia.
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
--rapido` quando cambiano il ponte o il motore) compila il modulo come lo
compilerà il client e fallisce se importa qualcosa o se, compresso con
brotli, supera il suo tetto. Poi lo fa lavorare, istanziato senza import: un
carattere, un documento del corpus, la prima pagina, una parola scritta, il
pacchetto e i pacchetti ostili del corpus, che devono dare un errore e mai una
trappola. Stampa i tempi e la memoria.

## Il pittore

`apps/client/src/editors/documenti/paint/` dipinge la lista di una pagina su
Canvas2D, una voce dopo l'altra nell'ordine del ponte, come il prototipo
(`docx-paint.js`): il motore ha già messo in fila gli strati e ogni lettera al
suo posto, il pittore non misura e non riordina niente.

- **Lettere** (`glyphs.ts`): un `fillText` per gruppo, col `FontFace` fatto
  dagli stessi byte del motore (`fonts/faces.ts`). Un carattere che la
  finestra non ha ancora si scrive col nome della famiglia e il ripiego del
  sistema, senza aspettare. Grassetto e corsivo finti come il motore: un
  ripasso del contorno di 0,03 della misura e un'inclinazione di 0,21.
- **Inchiostro** (`ink.ts`): il contorno delle penne di Fub (`src/ink/`),
  Pennarello per un tratto pieno, Evidenziatore (che si fonde con la carta)
  per uno velato; i contorni si ricordano per il contenuto del tratto.
- **Immagini** (`images.ts`): il formato dai byte; PNG, JPEG, GIF, BMP e WebP
  con `createImageBitmap`, SVG con un `<img>`, TIFF, EMF e WMF dalla resa
  dell'host (`rendition.ts`, ancora nessuna). Una parte illeggibile lascia la
  cornice «Immagine non mostrata».
- **Tasselli** (`tiles.ts`): tele da 512 pixel del dispositivo dentro la
  carta, solo quelle visibili più un margine, ridipinte quando cambiano la
  lista, lo zoom o un carattere; ognuna dipinge solo le voci che la toccano
  (`bounds.ts`). La densità arriva al più a 2 e una pagina al
  più a 16 milioni di pixel; le tele tenute stanno in 64 MiB (o due schermi),
  le più vecchie si lasciano. Una tela che perde il contesto si ridipinge
  quando torna.
- La carta resta carta in ogni luce: i colori sono quelli del file.
