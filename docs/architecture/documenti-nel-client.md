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
worker dei documenti (sotto), che si scarica al primo documento aperto o
alla prima miniatura.

- Un handle per documento aperto (al più 32), ognuno con la sua sessione e
  la sua cronologia di annulla; il riquadro manda la propria selezione con
  il comando, che il ponte stringe dentro il documento.
- I comandi e le scelte di un riquadro vanno in una fila sola (`queued` di
  `surface.ts`): ognuno parte con la selezione che ha lasciato quello prima,
  anche se i tasti sono più svelti del motore. Ciò che dipende da dov'è la
  selezione, o da un punto della carta (un clic, un elenco da accendere o
  spegnere), si decide al turno (`decide`, che con `null` non fa partire il
  comando), mai leggendo prima `pane.selection()` o lo stato del vassoio:
  finché `doc.busy()` possono essere vecchi. Anche `pane.setSelection` prende
  il suo posto nella fila.
- Una posizione letta prima (un oggetto cliccato, un risultato di Trova, una
  revisione, una parola segnata) non vale dopo le lettere in fila: la si
  ritrova al turno, rileggendo il documento, con `pane.seek` per sceglierla o
  con `selection` data come funzione per un comando solo. Se non si ritrova con
  certezza (non c'è più, o ce ne sono due uguali) non si cambia niente: lo si
  dice, e i comandi già in fila dopo `seek` non partono, fino alla prossima
  scelta messa in un punto nuovo (un clic, `setSelection`, un altro `seek`);
  una freccia o Maiusc+clic, che partono da ciò che è scelto, no. Così Canc,
  Invio, Esc, le frecce e le lettere guardano al turno se è scelto un oggetto,
  e lo dice il motore (`chosenObjects`), non la lunghezza della selezione:
  svelti o lenti fanno lo stesso.
- Un gesto di più comandi li mette in fila tutti subito, il secondo legato al
  primo (`onlyIf`): il commento e il cursore dopo il suo testo, l'immagine e il
  testo che le gira attorno. Per la firma si aspettano le Impostazioni al più
  un secondo, poi vale l'ultimo nome letto. Un modulo che si apre dopo la fila
  (un commento, un link) si prende intanto i tasti (`input/hold.ts`): le lettere
  vanno nel suo campo, Esc o un clic lo annullano.
- Chiudere il riquadro non cambia la regola: la fila si svuota, ogni comando
  con la selezione di quello prima, e solo allora il documento si lascia e si
  salva. Se il motore cade, i comandi rimasti in fila rifiutano; se poi non è
  tornato tutto (`moved` di `reopened`), ogni riquadro riparte dall'inizio del
  documento, col cursore in vista: il posto di prima indicherebbe un altro testo.
- I comandi sono un elenco chiuso (`src/commands.rs`, un test verifica che
  il motore li abbia tutti); fuori restano salvare, stampare e tutto ciò che
  tocca il disco: li fa l'host, che riceve i byte del pacchetto.
- La pagina si dà come lista di disegno JSON (`src/display.rs`): lettere,
  riempimenti, linee, inchiostro, immagini, gruppi trasformati e ritagliati,
  tracciati (le forme chiuse e le caselle di testo col loro contorno, i
  poligoni dei grafici, con colore o sfumatura e bordo; ombre, aloni e bordi
  sfumati delle forme non ancora); quello che non sa ancora dire (segni di
  formattazione, WordArt) si conta in `skip`. Le lettere hanno la y
  sulla linea di base; il testo di un gruppo (una legatura, una lettera con
  l'accento a parte) sta alla sua prima lettera, vuoto alle altre. Le
  lettere che il motore dà senza testo (il numero di un elenco, il trattino a
  fine riga, i puntini di una tabulazione) prendono il carattere dalla faccia;
  quelle che restano senza (il segno di sommatoria di una formula) si danno
  come contorno, con la matrice che lo porta sulla pagina.
- Ogni voce di lettere porta il numero della sua faccia (`fi`), valido finché
  vive il modulo che l'ha dato; `fub_face` ne dà i byte, come carattere a sé
  anche quando la faccia sta in una raccolta (`.ttc`, `src/faces.rs`).
  `fub_relayout` rifà l'impaginazione dopo nuovi caratteri e alza la
  revisione.
- Le voci d'immagine portano la chiave dell'immagine nel modello (`m`, il
  nome del file, non il percorso della parte); `fub_media` ne dà i byte, anche
  per un'immagine inserita e non ancora salvata: la finestra non legge lo ZIP.
- Il correttore del motore è spento all'apertura: le parole le segna quello
  di Fub, nella finestra, con le lingue, le impostazioni e il dizionario
  personale delle note. Il ponte gli dà, per una pagina, i paragrafi del
  corpo che ci stanno (`fub_proof_text`: il testo con oggetti e testo
  cancellato come U+0001, la lingua `w:lang` risolta con gli stili, se è una
  voce d'elenco, i pezzi da non controllare: testo nascosto, collegamenti,
  «non controllare»), e i rettangoli in punti dei pezzi da sottolineare
  (`fub_proof_rects`, al più 1024 per volta; un pezzo che non c'è più ha
  l'elenco vuoto), con la revisione che descrivono (`src/proof.rs`). Gli
  scarti sono byte UTF-8, come nelle posizioni.
- La ricerca è del motore, che conosce note, caselle e intestazioni
  (`fub_find`, `src/find.rs`): una parola e una posizione, e torna i risultati
  con i loro rettangoli in punti, quanti sono in tutto e qual è il primo da
  quella posizione (dopo l'ultimo si ricomincia). Non cambia il documento, né
  la selezione.
- Il testo scelto (o il cursore) di un riquadro ha un nome nella selezione,
  `place`, che dà la risposta a un comando o al cursore chiesti col suo `pane`
  (`places.rs`, gli ultimi 4 di ogni riquadro, al più 64 per documento). Un
  comando di un altro riquadro sposta quel posto col testo (`carry.rs`): chi
  rimanda il nome con gli stessi estremi parte da lì, e la risposta lo dice in
  `from`. Con altri estremi, o un nome sconosciuto, valgono gli estremi.
- Le celle scelte per intero hanno un nome nella selezione
  (`"sel": {"anchor", "focus", "cells"}`), dato dal ponte (`cells.rs`), che
  ricorda le ultime 4 scelte di ogni riquadro (il campo `pane` dei comandi) e
  al più 64 per documento: due riquadri sulle stesse celle hanno due nomi.
  Dove sono adesso lo ritrova il motore (`Session::choose_kept`) dall'identità
  di ogni cella (`CellId`), che vive finché il documento è aperto e non va nel
  file: la tengono modifiche, spostamenti, Annulla e Ripeti; una cella
  incollata, unita o divisa ne ha una nuova. Ogni domanda con una selezione vede le
  stesse celle: comandi, stato, cursore, testo scelto, parole. Senza `cells`
  gli stessi estremi sono testo. Se non si ritrovano, le letture rispondono
  col cursore e i comandi che cambiano il documento con l'errore `cells`;
  Annulla e Ripeti, che non guardano la scelta, vanno. I tasti di fila sono un
  passo solo di Annulla finché partono dallo stesso riquadro e da dove il
  precedente ha lasciato il cursore.
- Il testo scelto si chiede da solo (`fub_selected_text`), con la selezione
  del riquadro: intero fino a 1 MiB, oltre risponde che non c'è. Non passa da
  `edit.copy`, che cambierebbe gli appunti del motore. Così le parole
  (`fub_count_words`), del documento o di una selezione: contarle lascia
  com'erano la selezione, le celle scelte, la formattazione in attesa al
  cursore e l'annullamento.
- Dopo un comando il ponte rifà solo le ultime quattro liste che ha dato, se
  l'impaginazione è cambiata, e dice quali pagine sono diverse (`dirty`) e
  quali liste ha guardato (`checked`, `[pagina]` o `[pagina, da, a]`; manca se
  le pagine non sono cambiate). La lista rifatta resta pronta per chi la
  chiede subito dopo; una che nessuno chiede prima del comando dopo non si
  rifà più. `fub_display_in` dà una fascia di una pagina, in punti:
  tutte le voci che ci si vedono, intere e nell'ordine della pagina; con
  `watch` a 0 la lista non entra fra quelle seguite.
- Gli errori sono parole stabili (`request`, `limit`, `handle`, `locked`,
  `unreadable`, `command`, `params`, `disabled`, `failed`, `page`,
  `cells`).

La finestra legge la lista con i tipi e la guardia di
`apps/client/src/editors/documenti/engine/display.ts`: una voce di forma
diversa è un errore, non una pagina dipinta a metà. La fixture
`apps/client/src/__fixtures__/docx-display.json` è la prima pagina di un
documento del corpus come la scrive il ponte (`UPDATE_MIRROR=1 cargo test -p
fub-docx-wasm`), e il test della guardia la legge.

Il test `corpus_roundtrip` apre nel ponte ogni `.docx` del corpus di
`fub-format-rich` che l'host dice scrivibile, e lo salva come fa l'host
([`save_package`](../reference/rich-projection.md)): senza modifiche il file
non si riscrive, con lo stesso testo e le stesse pagine; con una parola in più
cambia soltanto `word/document.xml`. Una sola modifica la fa il motore da sé:
aprendo il file aggiorna alla data corrente i campi data non bloccati (`DATE`,
`TIME`), come Word, con i nomi della lingua del testo. Dove quei nomi non li
ha, una data con il mese o il giorno in lettere resta com'è nel file.

`node .github/scripts/check-docx-wasm.mjs` (nella CI e in `scripts/check.sh
--rapido` quando cambiano il ponte, il motore o il worker) compila il modulo
con la funzione del plugin del client e fallisce se importa qualcosa o se, compresso con
brotli, supera il suo tetto. Poi lo fa lavorare, istanziato senza import: un
carattere, un documento del corpus, la prima pagina, i byte di una sua faccia,
una nuova impaginazione, una parola scritta, il pacchetto e i pacchetti ostili
del corpus, che devono dare un errore e mai una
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
  modulo virtuale, quindi l'asset resta uno. Il modulo
  compilato resta alla finestra, uno per tutti: ogni documento ha il suo
  worker, e quelli dopo il primo lo ricevono già pronto (`compiled`), senza
  riscaricarlo né ricompilarlo.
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

Le prove col modulo vero (i file `*.motore.test.ts`; `worker-core.motore.test.ts`
apre un documento del corpus, scrive, dipinge, serializza, riapre, e prova gli
errori tipati e i pacchetti ostili) chiedono la compilazione di WordCraft, minuti la prima
volta. Girano solo con `FUB_DOCX_WASM=1`: nella CI nel job degli invarianti,
dopo `check-docx-wasm.mjs` che ha già fatto il modulo, e in `scripts/check.sh`
con lo scope del ponte. Le altre prove del worker usano un ponte finto o il
worker finto e girano sempre.

## Il pittore

`apps/client/src/editors/documenti/paint/` dipinge la lista di una pagina su
Canvas2D, una voce dopo l'altra nell'ordine del ponte, come il prototipo
(`docx-paint.js`): il motore ha già messo in fila gli strati e ogni lettera al
suo posto, il pittore non misura e non riordina niente.

- **Lettere** (`glyphs.ts`): un `fillText` per gruppo, col `FontFace` fatto
  dagli stessi byte del motore (sotto, «I caratteri»). Un carattere che la
  finestra non ha ancora si scrive col nome della famiglia e il ripiego del
  sistema, senza aspettare. Grassetto e corsivo finti come il motore: un
  ripasso del contorno di 0,03 della misura e un'inclinazione di 0,21. Una
  lettera data come contorno si riempie con un `Path2D`.
- **Inchiostro** (`ink.ts`): il contorno delle penne di Fub (`src/ink/`),
  Pennarello per un tratto pieno, Evidenziatore (che si fonde con la carta)
  per uno velato; i contorni si ricordano per il contenuto del tratto.
- **Immagini** (`images.ts`): il formato dai byte; PNG, JPEG, GIF, BMP e WebP
  con `createImageBitmap`, SVG con un `<img>`, TIFF, EMF e WMF dalla resa
  dell'host (`rendition.ts`, ancora nessuna). Una parte illeggibile lascia la
  cornice «Immagine non mostrata». Le decodificate stanno in 256 MiB per
  documento: oltre si lasciano quelle non chieste da più tempo, e si rileggono
  quando la loro pagina torna in vista.
- **Tasselli** (`tiles.ts`): tele da 512 pixel del dispositivo dentro la
  carta, solo quelle visibili più un margine, ridipinte quando cambiano la
  versione della pagina, lo zoom o un carattere (di una fascia solo le tele
  che ci stanno intere); ognuna dipinge solo le voci che la toccano
  (`bounds.ts`). La densità arriva al più a 2 e una pagina al
  più a 16 milioni di pixel; le tele tenute stanno in 64 MiB (o due schermi),
  le più vecchie si lasciano. Una tela che perde il contesto si ridipinge
  quando torna.
- **Gli strati**: le prime voci della lista (`hf`) sono dell'intestazione e
  del piè di pagina, sbiadite mentre si scrive il testo; mentre si scrive lì
  si sbiadisce il testo (`setWriting`).
- La carta resta carta in ogni luce: i colori sono quelli del file.

## I caratteri

`apps/client/src/editors/documenti/fonts/` tiene allineati i caratteri del
motore e quelli della finestra, perché le lettere cadano dove il motore le ha
misurate.

- **Le facce della pagina** (`broker.ts`, `faceName`): la prima volta che il
  pittore incontra un numero di faccia lo chiede al worker, una volta sola, e
  intanto scrive col ripiego; arrivati i byte, `faces.ts` ne fa un
  `FontFace` e il pittore ridipinge, una volta per gruppo di facce. Vale per
  ogni faccia: quelle dentro il documento (che il motore carica da solo
  all'apertura), i gemelli, Source Sans 3 del modulo e quelle del sistema.
- **Un `FontFace` per byte, peso e stile** (`faces.ts`): il nome viene
  dall'impronta SHA-256 dei byte, così due numeri con gli stessi byte
  dividono un `FontFace`; il peso registrato è quello della faccia, che per
  un carattere variabile muove l'asse `wght` (gli altri assi restano quelli
  di serie). Un worker nuovo dà numeri nuovi: quelli vecchi si dimenticano, i
  `FontFace` restano. Alla chiusura del documento si tolgono tutti.
- **Mai `load()` su una faccia fatta dai byte** (`readyFace` in
  `apps/client/src/ui/font-face.ts`, per i documenti, i disegni e
  l'esportazione in PDF): è pronta appena costruita, e lo dice `status`. In
  WebKit chiedere la promessa di `load()` o di `loaded` tiene viva la faccia,
  coi suoi byte, finché vive la finestra, anche tolta da `document.fonts`.
- **Le famiglie che mancano** (`fill`): per quelle che il worker elenca
  (`fontsNeeded`) cerca il gemello metrico (`twins.ts`, tutti e quattro gli
  stili), poi il sistema (`system.ts`, per ora nessuno), ognuno con 10
  secondi al più; manda i byte al motore (`addFont`) e chiede una sola nuova
  impaginazione. Un carattere che l'impaginazione mostra già col suo gemello
  non la rifà. Una faccia oltre 64 MiB resta al ripiego.

## La superficie

L'editor nel riquadro (`editors/documenti/surface.ts`) e le sue parti hanno la
loro pagina: [documenti-superficie.md](documenti-superficie.md).

## La sessione del pacchetto

`apps/client/src/state/document-session-package.ts` è il proprietario di un
documento aperto a pacchetto: un `.docx`, `.odt`,
`.rtf`, `.doc` o `.dot` non ha la sessione di testo (`packageFormatOf` in `editors/documenti/package-format.ts`,
che la shell guarda prima di leggere una sorgente). Sta accanto a
`DocumentSession` e non dentro: la collezione delle sessioni la interroga
(`attachPackages`) per sporco, stato del salvataggio, scrittura prima della
chiusura, cambio sul disco, conflitto, rinomina e cancellazione, così la
shell vede un documento solo.

- **Un motore per documento** (`engine/shared.ts`): il worker, il documento
  aperto, i caratteri e le immagini, condivisi dai riquadri col prestito
  (`acquire`). L'ultimo prestito restituito salva (al più 5 secondi), lascia
  una bozza se non ce l'ha fatta, chiude il motore e la chiave di apertura
  (`documentClosed`).
- **Il salvataggio** serializza il motore e scrive sul file con la revisione
  letta come base (`writePackage`): dopo l'ultima modifica, con un'attesa di
  quattro volte la serializzazione precedente, fra 400 ms e 5 secondi. Una
  modifica durante la scrittura lascia il documento sporco e ne chiede
  un'altra.
- **I comandi in viaggio.** Chi dà un comando che può cambiare il documento lo
  dice alla sessione subito (`command` del prestito), non alla risposta: fino
  ad allora il documento conta come modificato. Chi salva o chiude aspetta
  quei comandi e poi salva; un cambio sul disco li aspetta prima di decidere.
  Restano della sessione anche se il riquadro si chiude. Le regole di chi chiude
  sono in [Quando la pagina se ne va](page-leaving.md#prima-si-registra-poi-si-ferma).
- **La bozza** (`saveDocumentDraft`) parte dopo la prima modifica non ancora
  in bozza, con un'attesa di quattro volte la serializzazione e almeno un
  secondo, e si butta dopo un salvataggio riuscito. All'apertura una bozza
  sulla stessa revisione del file si riprende (avviso «Modifiche non salvate
  ritrovate»); quella di un'altra revisione si apre sulla sua base e trova il
  conflitto, o resta da parte se il file è di sola lettura. Una sessione chiusa
  non tocca più la bozza di chi ha riaperto il documento dopo di lei. Il banco del recupero delle bozze di testo non le mostra
  (`toRecover` in `state/drafts.ts`). Una bozza che non si scrive si dice come
  quelle delle note, con un avviso solo per tutti: resta finché ogni documento
  non salvato ha di nuovo la sua bozza (`BlindDrafts`).
- **Il conflitto**: un file cambiato sotto la base ferma i salvataggi
  automatici (le bozze continuano) finché non si sceglie «mio» (si scrive
  sulla revisione nuova) o «loro» (si riapre il file e si butta la bozza). Un
  cambio sul disco che è l'eco del proprio salvataggio non conta; su un
  documento pulito il file si riapre, su uno sporco diventa un avviso. Che sia
  pulito si guarda di nuovo appena prima di sostituirlo: ciò che si scrive
  mentre il file si legge resta, e il cambio diventa un avviso. Se con «loro» il
  file non si legge, o intanto si scrive, il conflitto resta da scegliere.
  Quando si sono persi degli eventi un documento pulito si rilegge, e il motore
  si riapre solo se la revisione è un'altra.
- **La rinomina** su un nome che un documento aperto tiene già, a pacchetto o di
  testo, è una collisione e non parte (`occupies`).
- **Il guasto del motore**: la sessione aspetta la scrittura in corso e riapre
  il documento dall'ultima copia (avviso «Riaperto dopo un guasto del motore»):
  i byte dell'ultima serializzazione, tenuti in memoria fino a 16 MiB, o la
  bozza. Il file cambiato intanto prende il loro posto solo se non avevano
  niente in più: se no il conflitto resta, o lo trova il salvataggio dopo. Una
  serializzazione rotta dal guasto non conta come salvataggio fallito.
- **Le aperture vanno una per volta** (`#load`), e il motore caduto lo riapre un
  giro solo. Se cade anche riaprendo la copia, o più di tre volte di fila senza
  aver eseguito niente, ci si ferma: il riquadro lo dice con «Riprova», che
  riparte dalla stessa copia, e ciò che era solo in memoria va in bozza. Se non
  ci va, chi chiude lo sa. Lo sa, una volta sola, anche se della battitura non
  l'aveva nessuna copia: chiudendo di nuovo si esce.
- **Aperto vuol dire pronto.** Il documento è dei riquadri (`docId`, i comandi)
  solo quando i caratteri sono cercati, la battitura è ridata e la vista è la
  loro: un tasto che arriva prima rifiuta come quelli in fila, perché porterebbe
  la selezione di prima. Una caduta in uno di quei passi è un'apertura fallita;
  un carattere che non si carica no.
- **La battitura dopo l'ultima copia** torna (`engine/typed.ts`, `reopen` di
  `engine/shared.ts`): lettere, cancellature, a capo e tabulazioni nel corpo che
  il motore caduto aveva già eseguito si ridanno a quello nuovo, nell'ordine e
  una volta sola, prima che accetti altri comandi. Vale perché un documento
  riaperto dagli stessi byte ha le stesse posizioni
  (`guasto.motore.test.ts`); ogni comando deve lasciare il cursore dove l'aveva
  lasciato, e se non lo fa, o se il motore cade di nuovo, si riapre la copia
  senza ridare niente. Non tornano: il comando rimasto senza risposta (può
  averlo fatto cadere lui) e quelli in fila dietro; un comando di un altro tipo
  (formato, oggetti, incolla, Annulla, un'intestazione) e ciò che viene dopo,
  fino alla copia seguente; ciò che si è scritto quando, al momento della copia,
  al cursore poteva esserci un formato in attesa, che nei byte non c'è: dopo
  averlo scelto, e anche se l'ultimo tasto era Invio, Tab o una cancellatura
  (il motore può portare avanti quello del testo tolto, e non lo dice). Se
  l'ultimo riquadro si chiude dopo un guasto e la riapertura passa i 5 secondi,
  la battitura dopo l'ultima copia si perde. Annulla riparte dalla copia: toglie
  la battitura ridata, non ciò che la precede.
- **Il file cancellato** da fuori ferma i salvataggi e lascia una bozza se il
  documento era sporco. Se il motore deve ancora eseguire un comando o dare i
  byte, la bozza e l'avviso lo aspettano fino a 2 secondi (`LEAVE_WAIT_MS`), come
  per i fogli; ciò che non arriva, o che la bozza non prende, l'avviso lo dice
  (`lost`). Cancellato da qui (`beginDeletion`, `delete`,
  `cancelDeletion`), mentre la persona conferma non si scrive e non si salva;
  annullato o fallito il gesto, tutto riprende; riuscito, la bozza se ne va
  col file.

La prova col motore vero (`sessione.motore.test.ts`, con `FUB_DOCX_WASM=1`)
scrive nella lettera del banco, salva, la riapre dai byte salvati e controlla
che nessuna parte si perda. Il pacchetto che la sessione manda non è il file
byte per byte (il motore riscrive le parti XML): le parti che la modifica non
tocca le rimette com'erano l'innesto dell'host alla scrittura
(`save_package`, ADR 0255), provato in `crates/fub-format-rich/tests/`.

## La miniatura

La scheda di un documento a pacchetto (`.docx`,
`.odt`, `.rtf`, `.doc`, `.dot`), a riposo in una nota o su una lavagna, mostra
la prima pagina al posto della resa in continuo (`editors/documenti/thumb.ts`,
cablata in `editors/core/cards/kinds/document.ts`). Attiva, la scheda scrive
come sempre.

- **Quando.** Solo quando la scheda si vede (un `IntersectionObserver` sul
  contenitore che scorre, con 200 px di anticipo); una scheda che va via prima
  non chiede niente. Il motore, il pittore e i caratteri si scaricano alla
  prima miniatura (`thumb-host.ts`): una lavagna senza documenti non li paga.
- **Come.** Due miniature alla volta, in un worker del motore suo, che si
  chiude dopo 30 s senza lavoro. Il pacchetto si legge con una chiave
  d'apertura sua, chiusa subito dopo; il documento si apre, si impagina, la
  pagina 1 si dipinge sulla carta bianca (in tutte e due le luci, come nel
  prototipo) larga 480 px per la densità dello schermo, e si chiude. Le
  immagini e i caratteri che arrivano dopo ridipingono, al più per 1,5 s.
- **La memoria.** Le ultime 32 miniature, per documento e revisione: un file
  cambiato ne fa una nuova. Sono indirizzi `data:`, perché la scheda ferma
  tiene la sua resa anche dopo aver chiuso la sua vita.
- **I guasti.** Un documento che il motore o l'host non leggono è la carta
  grigia con l'avviso (`.dx-th[data-broken]`); un guasto del worker si riprova
  una volta da solo (un guasto fa cadere tutte le chiamate in corso). Se il
  motore non si carica la scheda torna alla resa in continuo, e il file che
  manca resta la scheda del file che manca.

Il telefono non ha ancora la sua parte: aspetta l'interfaccia nuova del
telefono, che il manutentore rifà.

## Le scene del banco

La lettera apre due scene, `documenti-lettera` (larga) e
`documenti-lettera-stretta` (800 px), in `bench/scene/documenti/`: il gesto
`openWordDocument` di `scene/gesti-documenti.mjs` la apre dall'albero e
aspetta che ogni carta sullo schermo abbia le sue tessere;
un'apertura fallita ferma la scena con il messaggio della superficie.
`documenti-revisioni`, `documenti-commenti` (col filo aperto) e
`documenti-proprieta` aprono le schede dei pannelli sulla stessa lettera, che
ha revisioni e commenti. Le foto,
il contrasto e la tastiera le provano come le altre scene, e la mappa della
conformità dei documenti confronta la carta su `documenti-lettera`.
Le scene di `scene/documenti/immissione.mjs` ci arrivano come una persona (un
clic sulla carta, poi i tasti): `documenti-cursore`, `documenti-scelta` (le
prime tre parole), `documenti-scrivi` (una riga scritta in cima) e
`documenti-ime` (una parola in composizione); la mappa confronta il cursore e
la scelta. Il banco della tastiera esce dal testo con Esc e Tab, come chi
scrive.

Le scene di `scene/documenti/oggetti.mjs` prendono gli oggetti col mouse, nel
loro punto della pagina: `documenti-oggetto` (un'immagine con le maniglie),
`documenti-formula`, `documenti-oggetti` (due insieme) e `documenti-lazo`; la
mappa confronta la cornice sulle prime due. `documenti-mini-barra`
(`scene/documenti/vassoio.mjs`) trascina il mouse sulla prima riga.

Le scene di `scene/documenti/inchiostro.mjs` scrivono col mouse nel margine
in alto: `documenti-penna` (l'astuccio e un tratto), `documenti-lazo-inchiostro`
(due segni presi, con la barretta) e `documenti-riproduci` (a riproduzione
finita); la mappa confronta l'astuccio e il canvas vivo sulla prima.

`documenti-correttore` scrive in cima una parola sbagliata e apre il menu dei
suggerimenti sulla sua ondina; la rotta del correttore è finta
(`?correttore=refusi`).

Le miniature hanno `documenti-schede` e `documenti-schede-stretta`: la nota
`live=schede-documenti` affianca in tre colonne la lettera, il verbale e il
preventivo rotto del corpus del banco; la scena aspetta le tre miniature (o
l'avviso), e la mappa confronta la miniatura su `documenti-schede`.

In CI il motore (`fub-docx-wasm`) si compila con cargo solo in `invarianti`,
che lo prova (`check-docx-wasm.mjs`) e lo mette in una cache sua, con la
chiave della versione di `rustc` e dell'impronta dei sorgenti
(`check-docx-wasm.mjs --chiave`). I banchi (`visual`, `conformita`, `a11y`,
`benches`) e le build del client (`client`, `webview-app`) la leggono e passano
il modulo a Vite con `FUB_PRECOMPILED_WASM`
([`rust-wasm.mjs`](../../apps/client/build/rust-wasm.mjs)): non aspettano
cargo. Senza la chiave (un motore cambiato) il job lo compila prima; un modulo
che non viene dai sorgenti di adesso è un errore, mai
un ripiego. Per lo stesso motivo il filtro `client` di `cosa cambia`
comprende il motore.
