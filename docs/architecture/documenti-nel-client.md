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
worker dei documenti (sotto). Lo monta l'editor dei documenti solo con la
bandiera di sviluppo `?documenti=wordcraft` nell'indirizzo
(`editors/documenti/flag.ts`); senza, un `.docx` apre l'editor di prima, e la
build vera non contiene il motore.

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
  cornice «Immagine non mostrata».
- **Tasselli** (`tiles.ts`): tele da 512 pixel del dispositivo dentro la
  carta, solo quelle visibili più un margine, ridipinte quando cambiano la
  lista, lo zoom o un carattere; ognuna dipinge solo le voci che la toccano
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
  `FontFace` restano.
- **Le famiglie che mancano** (`fill`): per quelle che il worker elenca
  (`fontsNeeded`) cerca il gemello metrico (`twins.ts`, tutti e quattro gli
  stili), poi il sistema (`system.ts`, per ora nessuno), ognuno con 10
  secondi al più; manda i byte al motore (`addFont`) e chiede una sola nuova
  impaginazione. Un carattere che l'impaginazione mostra già col suo gemello
  non la rifà. Una faccia oltre 64 MiB resta al ripiego.

## La superficie

`apps/client/src/editors/documenti/surface.ts` è l'editor nuovo nel riquadro:
c'è soltanto in sviluppo, con `?documenti=wordcraft` nell'indirizzo
(`flag.ts`); la build vera non lo contiene (`editors/core/documenti-mount.ts`,
che `bootstrap.ts` importa solo quando `import.meta.env.DEV`). Le sue parti
sono un file ciascuna in `editors/core/documenti-parti/`, elencate in
`index.ts`. Ha lo stesso proprietario, la stessa famiglia e gli stessi modi
dell'editor di prima (`editors/rich/`); nelle schede delle lavagne resta
quello di prima.

- **L'apertura**: prende in prestito la sessione del pacchetto del documento
  (sotto), aspetta che il documento sia aperto nel suo motore, misura le
  pagine e le mette una sotto
  l'altra con 14 punti fra l'una e l'altra.
- **Gli stati** (la parte `states`, `documenti/states/`): leggono il file da
  `ctx.file` (nome, metadati, stato, errore, «Riprova», byte). Un'apertura
  oltre i due secondi lo dice; un file che non si apre mostra che cosa è
  successo e «Riprova», che riapre la stessa sessione per tutti i riquadri.
  Sopra la pagina sta al più una fascia: la sola lettura col suo motivo (un
  `.odt` o `.rtf` offre la copia `.docx` accanto all'originale, che non
  sovrascrive mai un altro file) o le parti che Fub conserva senza mostrarle,
  elencate da «Quali?»; questa, chiusa, resta chiusa finché l'app è aperta e
  le parti sono le stesse. L'host elenca parti non mostrate solo nei
  documenti in sola lettura, quindi la seconda fascia si vede solo nel banco.
- **L'intestazione e il piè di pagina** (`states/header-footer.ts`): passando
  nel margine si vede la loro cornice, un doppio clic ci porta a scrivere
  (`insert.editHeader`, `insert.editFooter`), un clic fuori o Esc torna al
  testo (`insert.closeHeader`, che toglie quelli appena creati e rimasti
  vuoti). Decide la selezione: anche un comando o un annullamento che la
  porta lì apre lo stesso modo. La stessa parte sta su molte pagine, perciò i
  comandi portano la pagina su cui si scrive. Solo in Pagina e in scrittura.
- **I margini** (`states/guides.ts`): quando la carta cambia formato,
  orientamento o margini, la cornice del testo si vede per un secondo e mezzo.
  Le misure di ogni pagina vengono dal ponte (`pageSize`), e si richiedono
  quando l'impronta che ogni comando riporta (`geometry`) è cambiata.
- **La pittura**: al fotogramma dopo uno scorrimento o un cambio di misura
  dipinge le pagine da un'altezza sopra lo schermo a due sotto e lascia le
  tele di quelle oltre quattro sopra o cinque sotto. La lista di una pagina
  si chiede al worker una volta; un'immagine o un carattere che arriva fa
  ridipingere.
- **La banda di stato**: la pagina letta (quella a due quinti dell'altezza) e
  le parole del documento (`review.wordCount` del motore), più ciò che
  offrono le parti.
- **Le parti** (`input`, `states`, `objects`, `bar`, `views`, `side`, `ink`,
  `proof`) si montano col contesto di `context.ts`: il puntatore per
  priorità, la tastiera a strati, gli avvisi fra parti con un elenco chiuso,
  le offerte alla shell (menu, banda, pannelli, zone di F6). Smontata, la
  superficie chiude parti e tele e restituisce il prestito: il motore resta
  finché un altro riquadro mostra lo stesso documento.
- **Il vassoio** (parte `bar`, T27) è la barra a sezioni del kit
  (`kit/office-bar`) in cima al riquadro: Home (stile, carattere, misura,
  grassetto e gli altri segni, colore e evidenziatore, elenchi, rientri,
  allineamento, interlinea), Inserisci (nota a piè di pagina e di chiusura,
  interruzione di pagina, sommario, numero di pagina), Layout (margini,
  orientamento, dimensione della carta), Revisione («Registra», i passi fra
  le revisioni, Accetta e Rifiuta per una o per tutte, commento) e, col
  cursore in una cella, Tabella (righe, colonne, elimina). A destra il
  pulsante dello zoom dice il numero del riquadro (`DxState.zoomShown`) e lo
  apre, anche in sola lettura. Lo stato delle voci viene dal motore
  (`DocumentHandle.state`, `fub_state` del ponte: il formato, il paragrafo,
  annulla e ripeti, «Registra», la carta della sezione, quante revisioni ha
  il corpo e se il cursore è su una, i comandi spenti), riletto al fotogramma dopo
  un cambio di selezione, di stato del riquadro o un comando; una risposta
  vecchia non copre una nuova, e col file rotto non si chiede niente. Un
  valore misto si mostra vuoto. In sola lettura, col file rotto o prima
  dell'apertura le voci sono spente; in Lettura il vassoio lo dice al posto
  dei comandi. La parte offre alla shell le stesse azioni con gli id
  dell'editor ricco (`markdown.bold`, `rich.align.center`…, `bar/commands.ts`),
  le scorciatoie col fuoco nel documento (anche Ctrl+Alt+F e Ctrl+Alt+D per
  le note), la zona di F6 e «Registra» nella banda di stato. La **mini-barra**
  (`bar/mini.ts`: grassetto, corsivo, sottolineato, evidenziatore, colore,
  commento) nasce sopra il testo scelto quando il mouse lo lascia, se nella
  scelta c'è almeno una lettera (`blank` dello stato), e ricorda gli stessi
  colori del vassoio; se ne va a scelta chiusa, scorrendo o perdendo il fuoco.
  «Mini-barra di formattazione» su `menu` o `off` la toglie; con `auto` c'è
  anche se il vassoio ha già tutto, come nel simulatore.
- **Scrivere, scegliere, incollare** (la parte `input`, `documenti/input/`): il cursore e la scelta sono riquadri in punti
  sopra la carta; il fuoco sta in un campo nascosto vuoto che traduce tasti
  e intenzioni (`beforeinput`: lettere, dettatura, tastiere a schermo) in
  comandi del motore, e mostra in `.dx-pre` la parola che l'IME compone. Il
  puntatore mette il cursore, sceglie a parole o paragrafi col doppio e il
  triplo clic, trascina un passo alla volta e fa scorrere ai bordi. Gli
  appunti scrivono testo e HTML del motore; un incolla troppo grande (16 MB di
  testo, 96 MB d'immagine) lo dice invece di bloccare. In sola lettura e in
  Lettura si sceglie e si copia ma non si scrive; in Lettura frecce e spazio
  scorrono. Tab rientra nel testo; si esce come da una nota
  (`editors/core/tab-exit.ts`): Esc concede per due secondi il Tab che porta
  il fuoco fuori, e lo dice al lettore di schermo, o l'impostazione
  `editor.tab-focus` lo fa uscire sempre. La copia per i lettori di schermo (`.dx-flow`) dà le righe delle
  pagine in vista, rifatta 300 ms dopo l'ultima modifica: la lista di
  disegno non ha titoli, elenchi o tabelle da dire. Il dito non c'è ancora.
- **I pannelli** (parte `side`, `side/index.ts`): Revisioni, Commenti e
  Proprietà nell'ispettore. Leggono dal motore (`review.changes`,
  `review.comments`, `file.info`, comandi puri) quando una scheda si apre, e
  dopo una modifica, al più ogni 120 ms, solo se una scheda è aperta; i
  commenti sempre, tranne in Lettura, per le **bolle** nel margine destro
  (`side/bubbles.ts`, in `.dx-marks`): il ponte aggiunge a ogni commento il
  posto sulla carta, la fine e il testo commentato (`comments.rs`). Una bolla
  apre il filo; è accesa col filo aperto o col cursore nel suo testo.
  «Commento» nel vassoio, o Ctrl Alt M, commenta il testo scelto. Accetta,
  rifiuta, rispondi, risolvi ed elimina passano da `doc.cmd` con la selezione
  del riquadro; accettando o rifiutando una revisione ciò che va via sbiadisce
  sotto un velo di 170 ms, e se il documento cambia in quel tempo il comando
  non parte. I commenti, le risposte e le
  revisioni portano il nome di `profile.name` (o di `comments.author`, il
  nome chiesto la prima volta nel filo): il motore lo riceve con
  `file.setAuthor` a ogni apertura, che non sporca il documento; senza nome
  firma «Anonimo». Un documento in sola lettura mostra i pannelli senza
  azioni.
- **Il correttore** (parte `proof`, `documenti/proof/`): lo stesso delle note
  (`editors/core/proof.ts`, la rotta `fub.proof`), con le stesse impostazioni,
  la stessa cache e lo stesso dizionario personale. Controlla i paragrafi
  delle pagine in vista, nella lingua del paragrafo e poi in quella di
  `proof.language`, 400 ms dopo l'ultima modifica o l'ultimo scorrimento: mai
  una richiesta per tasto. Fra un controllo e l'altro i segni seguono il testo
  coi rilievi che ci sono già, e una risposta su una revisione passata si
  scarta. Le ondine stanno in `.dx-marks`, alte quanto le lettere e non quanto
  la riga. Il menu dà i suggerimenti, «Aggiungi al dizionario» e «Ignora»
  (finché il documento è aperto); la sostituzione è un `text.insert` sulla
  parola, e non scrive se il testo nel frattempo è cambiato. In sola lettura i
  segni restano e i suggerimenti no; in Lettura non ci sono segni né
  richieste.
- **Gli oggetti** (parte `objects`, `documenti/objects/`): immagini, forme,
  caselle, gruppi, grafici e formule si prendono con un clic; con Maiusc o col
  lazo (Alt e trascina, o «Scegli più oggetti» nel menu) se ne prendono
  diversi. La cornice ha otto maniglie (dagli angoli immagini e disegni
  tengono le proporzioni); si sposta trascinando, anche a frecce, ma non un
  oggetto in linea col testo o un grafico. Durante il trascinamento si
  muove solo la cornice: il motore riceve un comando al rilascio
  (`arrange.*`). Il menu dà testo intorno, rotazione, ordine, testo
  alternativo ed Elimina. Un disegno di Fub nasce dal «/» o si riapre con un
  doppio clic nell'editor dei disegni (`objects/drawing.ts`,
  `editors/rich/drawing-svg.ts`): nel pacchetto entrano l'SVG e il PNG di
  ripiego, che fa la finestra. Se il documento si chiude col disegno aperto,
  le modifiche fatte fin lì si salvano.
- **Due riquadri sullo stesso documento** hanno ciascuno la sua selezione, il
  suo scorrimento e il suo pittore, e un solo motore: ogni comando porta la
  selezione del riquadro che lo manda, l'annulla è uno per documento (ADR
  0252), e una modifica fatta in un riquadro ridipinge l'altro.
- **I modi, lo zoom e la notte** (parte `views`, `documenti/views/`). La parte
  decide nello stato condiviso, la superficie scrive sul guscio: `--u` (la
  scala della carta), `data-ink`, `data-paper`. Lo zoom è del riquadro e vive
  in memoria: segue la larghezza fino al 125%, Ctrl con la rotella ingrandisce,
  Ctrl+0 torna al 100%, e la shell può chiedere Adatta larghezza e Pagina
  intera. La carta del file resta bianca col tema scuro, coi segni di Fub nei
  colori della carta (`--paper-*`); la pagina adattata
  (`appearance.content-look`) e Scrittura vestono il tema, e il pittore porta i
  colori del file sulla carta scura (`theme/adapt.ts`). Lettura posa
  l'attrezzo e chiude l'intestazione. La riga dei suggerimenti segue la
  situazione, non i tasti.
- **Ciò che non fa**: Scrittura impagina come Pagina, e la carta si stringe col
  riquadro: il ponte del motore non espone ancora la vista Web.

## La sessione del pacchetto

`apps/client/src/state/document-session-package.ts` è il proprietario di un
documento aperto a pacchetto: con la bandiera accesa un `.docx`, `.odt`,
`.rtf`, `.doc` o `.dot` non ha la sessione di testo (`packageFormatOf` in `flag.ts`,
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
- **La bozza** (`saveDocumentDraft`) parte dopo la prima modifica non ancora
  in bozza, con un'attesa di quattro volte la serializzazione e almeno un
  secondo, e si butta dopo un salvataggio riuscito. All'apertura una bozza
  sulla stessa revisione del file si riprende (avviso «Modifiche non salvate
  ritrovate»); una bozza di un'altra revisione resta da parte e la banda lo
  dice. Il banco del recupero delle bozze di testo non le mostra
  (`toRecover` in `state/drafts.ts`).
- **Il conflitto**: un file cambiato sotto la base ferma i salvataggi
  automatici (le bozze continuano) finché non si sceglie «mio» (si scrive
  sulla revisione nuova) o «loro» (si riapre il file e si butta la bozza). Un
  cambio sul disco che è l'eco del proprio salvataggio non conta; su un
  documento pulito il file si riapre, su uno sporco diventa un avviso.
- **Il guasto del motore**: la sessione aspetta la scrittura in corso e riapre
  il documento dalla bozza se è sulla revisione del file, se no dal file
  (avviso «Riaperto dopo un guasto del motore»). Una serializzazione rotta
  dal guasto non conta come salvataggio fallito.
- **Il file cancellato** ferma i salvataggi e lascia una bozza se il
  documento era sporco.

La prova col motore vero (`sessione.motore.test.ts`, con `FUB_DOCX_WASM=1`)
scrive nella lettera del banco, salva, la riapre dai byte salvati e controlla
che nessuna parte si perda. Il pacchetto che la sessione manda non è il file
byte per byte (il motore riscrive le parti XML): le parti che la modifica non
tocca le rimette com'erano l'innesto dell'host alla scrittura
(`save_package`, ADR 0255), provato in `crates/fub-format-rich/tests/`.

## La miniatura

Con la bandiera accesa la scheda di un documento a pacchetto (`.docx`,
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
`openWordDocument` di `scene/gesti-documenti.mjs` la apre dall'albero con la
bandiera accesa e aspetta che ogni carta sullo schermo abbia le sue tessere;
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
