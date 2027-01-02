# I tasti e i gesti della lavagna

> **Ambito:** come la tela della lavagna prende la tastiera, il puntatore e
> la rotella: entrare in una scheda e uscirne, scrivere in una nota, la rotella,
> il trascinamento nel vuoto, il catalogo dei comandi e i loro tasti, i fili, le
> maniglie, la lavagna vuota, la colonna
> degli strumenti, la riga delle opzioni, la barra della selezione e la
> stato nel menu ⋯ del riquadro.
> **Fonti autorevoli:** `apps/client/src/editors/canvas/engine.ts` e le sue
> parti (`_keydown` in `engine-keys.ts`, `_wheel` in `engine-camera.ts`, le schede attive) e le prove in
> `apps/client/src/editors/canvas/engine.test.ts`, `engine-drag-wheel.test.ts`, `engine-radial-keyboard.test.ts`,
> `engine-cards.test.ts`, `engine-collaudo.test.ts`, `engine-lost-release.test.ts` e `engine-marquee.test.ts`
> (il rettangolo, con `marquee.test.ts` per la geometria); per i comandi,
> `apps/client/src/editors/canvas/chrome/commands.ts`, `command-search.ts`,
> `rail.ts`, `options.ts`, `selection-bar.ts` e le loro prove; per la lavagna vuota,
> `chrome/empty.ts` ed `chrome/empty.test.ts`; per la banda, `chrome/status.ts` e
> `engine-status.test.ts`; per i fili, `edges.ts` ed `edges.test.ts`.
> L'ispettore sta in [L'ispettore della lavagna](canvas-inspector.md).

Questa pagina viene da [Le schede della lavagna](canvas-cards.md), che tiene
il contratto dei renderer. Come ci si muove, la griglia, le guide e il
navigatore stanno in [La vista della lavagna](canvas-view.md).

## Entrare e uscire

Una scheda scelta si guarda; una scheda **attiva** si usa: il suo contenuto
prende il puntatore, la tastiera e la rotella. Una sola scheda è attiva alla
volta. Lo decide la tela (`engine.ts`); il renderer risponde con `enter`,
`leave` e `key`.

- **Scegliere.** Un clic su una scheda la sceglie, anche se cade su un link
  del contenuto, e il link non si segue (A-12). Ctrl+clic (Cmd+clic su
  macOS) su un link lo segue subito, nella scheda attiva o no (D-18 (c));
  fuori da un link aggiunge la scheda alla scelta, o la toglie, come
  Maiuscolo; Ctrl con uno spostamento sposta la lavagna, come prima. Un
  pulsante della vista («Apri») risponde a un clic anche fuori. Il clic che sceglie, o che cade su un filo o nel vuoto, riporta il fuoco sulla lavagna quando era fuori (un pulsante della colonna o della riga): Canc e Ctrl+Z valgono subito (IMP-040). Col fuoco rimasto su un pulsante fuori dalla vista (la colonna, la riga, la barra della scelta, il navigatore) `canvas.undo` e `canvas.redo` valgono lo stesso; un campo di testo (un `input` che scrive, un `textarea`, un testo modificabile) tiene il suo Ctrl+Z (IMP-6300). Una scheda tolta col fuoco lo lascia alla vista.
- **Spostare.** Dalla testata sempre; dal corpo finché la scheda non è attiva né in scrittura e il gesto non parte da un controllo del contenuto; un gruppo anche dall'etichetta. Il clic che segue il rilascio non entra (IMP-041). Il corpo prende il puntatore solo oltre 3 px: un clic fermo, o il suo doppio clic, arriva alla scheda, e il doppio clic su una scheda di testo la apre per scrivere (IMP-053), col cursore sotto il punto del clic se cade sul testo dell'editor, se no in fondo (IMP-3808: `CardTextEditor.focusAtPoint`, che la porta fa con `caretAt` della superficie). Il doppio clic nel vuoto fa nascere una scheda di testo in scrittura a ogni zoom: `_beginCardEdit` rifà il livello di dettaglio prima del fuoco, così la scheda col campo aperto non è mai da lontano né a blocchi (IMP-714). Dopo un doppio clic che non apre un campo (un filo, un controllo, la sola lettura) le lettere senza Ctrl, Alt o Meta non sono tasti degli strumenti per 1,5 s dall'ultima (`LOST_TYPING_MS`): non fanno niente e la barra mostra `canvas.typed_nowhere`; il pointerdown seguente toglie la finestra, e Canc, Esc e le frecce restano tasti. L'aggancio vale al rilascio ([La griglia e le guide](canvas-view.md#la-griglia-e-le-guide)).
- **Entrare.** Un clic dentro una scheda che era già la sola scelta, Invio
  con una scheda scelta che non è di testo, o il doppio clic su una nota, un
  documento o un foglio chiamano `enter()`. Una scheda ferma prima si
  accende (la scelta delle schede vive la accende con le altre), poi entra.
  Se `enter()` dice `true` la scheda è attiva: `data-card-active` sulla
  scheda, «Esc per uscire» (`canvas.card.exit_hint`, `.canvas-exit-hint`)
  nella testata, il fuoco nel corpo. Se dice `false`, o la vista non ha
  `enter`, Invio e il doppio clic fanno ciò che facevano (il campo della
  scheda), salvo per una scheda di file che non si mostra (la voce qui sotto).
  Si entra anche in sola lettura; non si entra in una scheda fuori dalla vista
  né con la penna giù.
- **Una scheda di file che non si mostra (T93).** Invio e il doppio clic su
  una scheda di file non aprono il campo del percorso quando la scheda mostra
  altro. Se il file manca («File mancante»), chiedono il file come «Ritrova…»
  (`canvas.card.relink`), con lo stesso selettore e lo stesso commit di T16; in
  sola lettura, o senza un selettore, dicono «File mancante» nel posto degli
  avvisi, senza chiedere niente. Se il file c'è ma non si mostra («Non riesco a
  mostrare», «Il foglio non si può mostrare qui», la scheda troppo grande), il
  file si apre come «Apri» del menu della scheda (T17), anche in sola lettura.
  Mentre carica («Apro…») il gesto non fa niente finché la resa non arriva. Il
  doppio clic su un pulsante della scheda («Ritrova…», «Apri») fa solo ciò che
  fa il suo clic. La tela legge lo stato dal segnaposto di un file mancante e da
  `data-card-state` della radice della vista ([il contratto](canvas-cards.md#il-contratto)).
  Una scheda che si mostra, o che non scrive lo stato, apre il campo come prima.
- **Dentro.** I clic arrivano al contenuto (i link si seguono con un clic),
  la rotella sopra il corpo lo scorre (Ctrl+rotella e il pizzico ingrandiscono
  sempre la lavagna, A-11), i tasti sono del contenuto e la tela non li usa,
  salvo Esc: quelli che non prende, se non si scrive, vanno a `key()` (pagine,
  copia delle celle). La scheda attiva resta viva anche se la regola delle schede vive la spegnerebbe (lo zoom sotto 0,35, il limite).
- **Seguire un link.** Un link a un file del vault (wikilink `[[…]]` o percorso
  Markdown) si segue con Ctrl+clic, o con un clic nella scheda attiva: lo
  prende la tela (N6 T57). Se il file ha una scheda su questa lavagna, la vista
  vola fino a lei, Indietro (Alt+←) torna al punto di partenza, e la scheda
  lampeggia una volta (`data-card-flash`: `pulse`, o `still` col movimento
  ridotto). Con più schede dello stesso file vince quella con la sezione del
  link, poi la più vicina alla vista. Senza scheda qui il file si apre accanto,
  come una nota; un link rotto va dove va quello delle note. Un indirizzo web
  resta alla montatura. Lo stesso in una scheda di testo.
- **Uscire.** Esc (se il contenuto non lo usa da sé, per esempio per
  annullare un rettangolo di celle che si sta scegliendo: allora chiama
  `preventDefault`), un clic fuori dalla scheda, la scheda che esce dalla
  vista a fine gesto, la scheda tolta (un annulla, una modifica da fuori) o
  un documento nuovo chiamano `leave()`. Con Esc il fuoco torna sulla
  scheda; se è lei a uscire dalla vista, alla lavagna. Uscita, la scheda torna alla regola: può diventare ferma.
- **Scelta e non attiva.** PgSu, PgGiù, Home e Fine vanno a `key()`; se
  dice `true` la tela non li usa (il PDF volta pagina). Gli altri tasti
  restano della tela.
- **Il doppio clic su un'immagine** apre il visore: lo ascolta la vista
  dell'immagine, la tela non apre il campo.

Il clic passa prima dalla tela (in cattura): fuori da una scheda attiva il
contenuto non lo riceve. Nel tema (`structure.css`) il contenuto di una
scheda non attiva non prende il puntatore e non scorre, salvo i link, i
pulsanti e l'immagine; dentro una scheda attiva il corpo scorre.

## Scrivere in una scheda di nota

Una nota Markdown sulla lavagna si scrive sul posto, con l'editor Live vero
e sulla stessa `DocumentSession` di un riquadro (la porta è in
[Scrivere dentro una scheda](canvas-cards.md#scrivere-dentro-una-scheda)). La
tela chiede alla vista `edit()` prima di `enter()`; la nota
(`editors/core/cards/kinds/note.ts`) dice `true` solo per un `.md` viva, con la resa arrivata.

- **Entrare.** Invio con la nota scelta, o il doppio clic sulla nota (scelta,
  attiva per leggere o no). La scheda prima diventa attiva, poi la nota
  chiede l'editor alla porta; finché non arriva si vede la resa. Mentre la
  resa carica («Apro…») il gesto non fa niente (T93). Arrivato,
  l'editor prende il posto della resa con la tipografia della scheda, il
  fuoco va nel testo, e la tela mette `data-card-editing` sulla scheda:
  l'anello pieno e «Esc per uscire» pieno d'accento (prototipo T27). Con
  `Nota#Titolo` si scrive la nota intera, vista dal titolo. Un documento
  Word o ODT resta in lettura (D-14 (a)): `kinds/document.ts` lo scrive solo
  [nella nota](../product/live-cards.md#la-scheda-di-documento). La sola lettura è della nota, non
  della lavagna (T96): una lavagna che non si riscrive (il pannello, la
  chiave doppia, il prestito) non toglie la scrittura di una nota che si
  scrive, che è un altro file con la sua sessione.
- **Dentro.** I tasti sono dell'editor: le lettere della lavagna (`C`, `T`,
  `H`, Canc…) e Spazio scrivono, e Ctrl+Z annulla solo ciò che si è scritto
  in quella scheda, non la lavagna né un riquadro sulla stessa nota. Quello
  che si scrive si vede nei riquadri della nota, e viceversa, senza
  rileggere il disco. Fuori dalla vista, o sotto lo zoom delle schede vive,
  la scheda che scrive resta viva; il tasto centrale sposta la lavagna senza
  togliere la scrittura.
- **La barra di formato** della nota, quella dei riquadri senza annulla e
  ripeti, va nella riga delle opzioni (`setCardOptions`, voce `format`). La
  banda dice «In scrittura: Nota» al posto delle schede scelte.
- **Lo stato** sta nella riga del titolo della scheda, con la parola della
  testata di un riquadro sulla stessa nota (`saveStateKey`): «Salvato»,
  «Salvataggio…», «Non salvato», «Salvataggio fallito», «Cambiato su
  disco». In cima al corpo, sopra il testo, il banner del conflitto e gli
  avvisi della nota di un riquadro, con le stesse azioni: la bozza
  ritrovata, il salvataggio fallito con «Riprova», la cancellazione in
  sospeso, il prestito con «Riprendi qui». Una scelta o un avviso chiuso in
  un posto vale in tutti: riquadri e schede. Una nota di sola lettura
  (chiusura in corso, cancellazione in sospeso, prestito a un'app) non entra
  in scrittura: resta attiva per leggere, con «Sola lettura» nella riga del
  titolo e un avviso che dice perché con le parole del riquadro; se lo
  diventa mentre si scrive, l'editor resta fermo col lucchetto. Il file
  tolto mentre si scrive riporta la scheda alla resa, che dice «File
  mancante»; il testo resta nella bozza della sessione.
- **Il cursore** va dove cade il doppio clic; con Invio, in cima. L'editor rispetta gli
  a capo del file, che la resa unisce: in un paragrafo su più righe quelle dopo la prima possono spostarsi.
- **Uscire.** Esc, un clic fuori o la scheda che si spegne: l'editor registra
  il testo e salva (`leave()`), poi si smonta e la nota rifà la resa col
  testo nuovo. Con Esc la scheda resta scelta, col fuoco. La shell monta
  l'editor con `escapeLeaves` (`editors/core/cards/editor-port.ts`): in Scrittura Esc
  sul testo non seleziona il blocco del cursore come in un riquadro, e una
  selezione di blocchi già fatta si chiude col primo Esc.

## Scrivere in una scheda di testo

- **Cresce**, nel Live e nel campo semplice: si allarga col testo fino a 480 px, poi va a capo e cresce in altezza (griglia di 8 px); non si restringe da sola. Se il testo andava già a capo all'apertura, o ridimensionata a mano da quando la lavagna è aperta, solo in altezza.
- **Ferma aprendola.** Il testo che si scrive ha voce, margini e righe di quello che si legge: il doppio clic mette il cursore sulla lettera cliccata, anche nel nome di un gruppo, e niente si sposta. Vale anche per elenchi, compiti, citazioni e blocchi di codice, nelle schede di testo e in quelle di nota: l'editor aperto in una scheda (`hosted`) prende rientri e distanze da quella letta (`card-rows.ts`, `hanging.ts`, e le regole in `skin/canvas-cards.css`). Fanno eccezione i segni del Markdown che la riga del cursore mostra e le righe vuote oltre la prima, che la scheda letta non disegna. Nel codice i recinti di un blocco non occupano posto finché il cursore non è sulla loro riga. La testata (lingua, «A capo», «Copia») sta sopra la prima riga del codice, e compare col puntatore su quella riga, col fuoco dentro di lei o col cursore sul recinto. Le righe lunghe non vanno a capo, come nella scheda letta; «A capo» lo cambia per quel blocco. Un diagramma e il codice dentro un riquadro tengono il disegno che hanno in una nota.
- **Esc** (se non chiude dei suggerimenti) registra e chiude, e la scheda resta scelta; un secondo Esc toglie la scelta.
- **Ctrl+Invio** registra, chiude e apre in scrittura una scheda di testo larga uguale 24 px sotto (**Ctrl+Maiusc+Invio**: a destra, con un filo); su un'altra scheda, gruppi esclusi, scende sotto di lei al più 20 volte, poi resta sopra.
- **Una scheda nuova lasciata vuota** (dal Testo, da Ctrl+Invio, da «Aggiungi testo») se ne va uscendo, anche con Esc, coi suoi passi d'annulla; una che c'era già resta.
- **Se la lavagna cambia da fuori**, il campo aperto prende il testo nuovo se non c'è niente di scritto ancora in attesa di essere registrato (fuori da una composizione IME); se c'è testo in attesa, resta quello scritto e si registra sulla lavagna nuova, e se da fuori era cambiato anche quel campo con un testo diverso un avviso (`canvas.card_overrode`) dice che Annulla rimette l'altro; se il testo nuovo rende la lavagna impossibile da riscrivere, un campo con testo in attesa resta aperto e si registra appena la lavagna torna scrivibile, uno senza si chiude.
- **«Aggiungi testo»** (`canvas.add.text`: la barra dei comandi, il menu, Ctrl+/) apre la scheda già in scrittura, col fuoco nel testo: dal menu nel punto del clic, se no nel primo posto libero vicino al centro della vista (`free-spot.ts`: anelli di 40 unità, 16 di margine, i gruppi non contano). Lo stesso posto libero lo prendono «Aggiungi file» (`canvas.add.file`) e «Aggiungi collegamento» senza un punto dato (`_addOps`), così più schede aggiunte di fila non si coprono (IMP-722).
- **Il doppio clic nel vuoto** (e il doppio tocco del dito) fa nascere una scheda di testo di 320×160 col centro nel punto, come in Obsidian, già in scrittura; vicino al bordo rientra tutta nella vista, a 16 px dal bordo; se coprirebbe un'altra scheda va al posto libero più vicino, con la regola di «Aggiungi testo». Con l'angolo nel punto la scheda si allargava tutta in basso a destra e copriva il punto del doppio clic seguente, che allora scriveva in lei (UX-616). Lo strumento Testo e «Aggiungi testo» del menu mettono invece l'angolo in alto a sinistra nel punto.
- **«Aggiungi gruppo»** (`canvas.add.group`: la barra dei comandi, Ctrl+/) con delle schede scelte fa ciò che fa Raggruppa: un gruppo attorno a loro, 24 unità di margine per lato, scelto lui, in un passo d'annulla (UX-6302). Senza scelta nasce un gruppo vuoto di 480×320 al posto libero più vicino al centro della vista, così non taglia le schede accanto; dal menu, nel punto del clic.
- **Solo il testo, e il «/».** Il Live di una scheda si monta `pageless`: niente titolo della pagina, proprietà, icona, copertina né sottopagina (IMP-044). Nel Live di una scheda (di testo o di nota) il «/» apre il menu dei blocchi dell'editor: la superficie si monta `hosted`, il menu offre solo le azioni dell'editor (niente comandi del vault, niente palette con Ctrl+/: agirebbero sulla lavagna, il documento del riquadro) e il pannello galleggia sopra la finestra, posato dal cursore, fuori dalla scheda che lo zoom trasforma e che taglia ai bordi. Esc chiude prima il menu, poi esce dalla scheda.
- **I tasti della shell.** Un tasto con Ctrl (Cmd) che l'editor non usa sale alla shell, e la tela non ne fa un suo comando: Ctrl+W chiude la linguetta. Restano al campo Invio, Esc e Ctrl+A, C, V, X, Y, Z.

## La rotella

Fuori da una scheda attiva la rotella fa ciò che dice «La rotella del mouse»
(`canvas.wheel`, Impostazioni › Lavagna, di questo computer): `pan`, di
serie, sposta la lavagna come prima; `zoom` la ingrandisce intorno al
puntatore (A-11, D-17 (b)). La tela legge l'impostazione a ogni cambio: vale
dallo scatto dopo, senza riaprire la lavagna.

- **Ctrl+rotella** (Cmd su macOS) e il **pizzico** del touchpad, che arriva
  come Ctrl+rotella, ingrandiscono sempre, in `pan` e in `zoom`. Uno scatto
  senza parte verticale non ingrandisce.
- **Maiusc+rotella** sposta di lato, in tutte e due. Dove il sistema non
  manda `deltaX` (WebKitGTK), vale il `deltaY` dello scatto.
- **In `zoom`** uno scatto solo verticale ingrandisce. Un evento con una
  parte orizzontale (le due dita sul touchpad) sposta come in `pan`, così il
  touchpad resta usabile.
- **Unità.** Una riga di `deltaMode` 1 vale 16 px, una pagina di `deltaMode`
  2 la misura della vista. Sono valori di partenza, non misure.
- **Ai limiti** lo zoom (da 0,05 a 4) resta fermo, senza salto: il punto
  sotto il puntatore non si sposta.
- **Sopra una scheda non attiva** la rotella è della lavagna. **Dentro una
  scheda attiva** scorre la scheda, e Ctrl+rotella ingrandisce la lavagna.

## Il trascinamento nel vuoto

Col mouse e con la Selezione, il trascinamento sinistro che parte dal vuoto
della lavagna disegna un rettangolo (`editors/canvas/marquee.ts`, la
geometria; il gesto in `engine.ts`) e sceglie le schede che tocca, con gli
archi fra due di loro. Maiusc aggiunge alla scelta che c'è; senza Maiusc la
sostituisce. Il rettangolo si disegna al movimento, la scelta si aggiorna una
volta per fotogramma, e al rilascio resta dov'è. Esc lo annulla: la scelta
torna com'era. Un clic senza spostamento (fino a 3 px) toglie la scelta come
prima, e con Maiusc la lascia. Una scheda sotto il punto di partenza prende il
gesto, e il rettangolo non parte dal suo corpo. In sola lettura sceglie e
basta. Il Lazo non cambia: sceglie anche i tratti a mano libera, il
rettangolo no.

L'impostazione «Trascinare nel vuoto» (`canvas.drag_empty`, Impostazioni ›
Lavagna, di questo computer) dice che cosa fa: «sceglie», di serie, o «sposta la
vista», il comportamento di prima. Il suggerimento della Selezione dice il gesto
che c'è. Spazio tenuto, il tasto di mezzo, la rotella, la Mano, il dito e la
penna nel vuoto spostano sempre la vista.

## Un gesto che perde il rilascio

Un gesto della lavagna (lo spostamento della vista, il trascinamento di una
scheda, il ridimensionamento, il filo, il Lazo, il rettangolo della Selezione,
il pizzico e il dito) si
chiude come se il puntatore si fosse alzato, una sola volta, quando il
rilascio non arriva: la cattura del puntatore persa, un movimento senza tasto
del mouse o della penna, o la finestra che perde il fuoco (Alt+Tab, un'altra
finestra a metà gesto). La vista resta dov'è, una scheda si posa dove il
puntatore l'ha portata, le schede vive tornano come dopo un rilascio, e un
rilascio che arriva dopo non fa niente. Il dito non si chiude per la cattura
persa, che il browser e lo strato della penna gli tolgono quando passa a
scrivere: il suo gesto lo chiudono il rilascio, il `pointercancel` o la
finestra. Il tratto della penna segue la stessa regola: la cattura persa e la
finestra che perde il fuoco lo chiudono e lo salvano fino all'ultimo punto
(vedi [L'inchiostro sulla lavagna](../architecture/ink-on-canvas.md)). Il
menu radiale che la penna o il dito tengono si chiude con loro, senza
scegliere una voce.

## Comandi e tasti

Ogni cosa che la tela sa fare è un comando di `CANVAS_COMMANDS`
(`editors/canvas/chrome/commands.ts`): un id stabile che comincia con
`canvas.`, il nome, il posto e i tasti. Il menu del tasto destro ne prende il
nome, il tasto e il perché di una voce spenta; sceglie solo quali voci, in che
ordine e su che cosa. `Ctrl+/` apre la ricerca dei comandi
(`chrome/command-search.ts`) in un popover, con `rankCommands` e l'aspetto del
disegno: un comando spento si vede col perché; i cinque usati da poco in quella
lavagna stanno in cima (stato di vista `canvas.commands:<documento>`; se non si
scrive, valgono quelli della sessione). `Esc` torna dov'eri, anche in un campo.

Un comando che scrive ha `op`, le sue [operazioni d'intento](canvas-code.md#le-operazioni): menu, barra, campi e tasti le fanno compilare al nucleo (col seme di `seed`, se no a caso) e le scrivono in un passo d'annulla; se il nucleo rifiuta non cambia niente, la barra lo dice e il campo torna com'era. Il posto e la misura di sempre li sceglie la GUI e li scrive nell'operazione. Collega è `connect` con `sides: "auto"`, Inverti il filo è `reverse` (le punte restano sulla loro scheda), Raggruppa è `group`, e Ctrl+D è `duplicate`, che copia anche i fili fra le schede copiate. Le schede e i fili che nascono così, e quelli del doppio clic e dello strumento Testo, hanno l'id del seme, sedici cifre esadecimali ([gli id nuovi](canvas-code.md#gli-id-nuovi)), non più `n-…`. Anche i gesti scrivono con le operazioni (LIC T24), compilate dal nucleo e scritte in un passo d'annulla: trascinare schede è una `move` sola con lo spostamento del gesto (un gruppo con `contents: true`, così porta le schede che contiene; oltre 1000 schede portate, il tetto di `contents`, la `move` le nomina tutte); ridimensionare è `resize` con le misure del gesto, preceduta da una `move` se l'angolo in alto a sinistra si sposta; il filo lasciato sul corpo di una scheda è `connect` con `sides: "auto"`, lasciato da un punto ha i suoi lati, e riattaccato è una `set` dell'estremo; le schede incollate sono `insert` del frammento, il testo incollato `add_card` nella forma breve; i file lasciati cadere sono descritti in [Il rilascio e l'incolla](canvas-cards.md#il-rilascio-e-lincolla). L'inchiostro: la fine di un tratto è `add_strokes`, la forma che lo sostituisce `erase_strokes` e `add_strokes` con lo stesso id, la gomma `erase_strokes` o `erase_along` (sulla pagina di un PDF con `on: {card, page, page_size}` in punti della pagina mostrata, su una cella con `on: {card, sheet, cell}`; una passata oltre i tetti del nucleo va in più `erase_along` di fila nella stessa lista), il Lazo `move_strokes` e `restyle_strokes`. Le misure del gesto sono in unità della lavagna a ogni zoom. Mentre si trascina la tela mostra le posizioni da sé: è vista, e il file cambia solo al rilascio; Esc durante un trascinamento o un ridimensionamento rimette le schede dov'erano e il file non cambia. Le schede che un gesto fa nascere (i file lasciati, Collega nel vuoto, Ctrl+Invio) prendono l'id da `newId` delle opzioni della tela, di serie `newNodeId()`; quelle incollate li prendono dal nucleo.

| Comandi | Tasti |
|---|---|
| `canvas.tool.select`, `.lasso`, `.hand`, `.pen`, `.highlighter`, `.eraser`, `.text`, `.connect` | `V`, `Q`, `H`, `P`, `Maiusc+P`, `E`, `T`, `C` |
| `canvas.escape` (toglie la scelta; senza scelta torna alla Selezione) | `Esc` |
| `canvas.undo`, `canvas.redo` | `Ctrl+Z`; `Ctrl+Maiusc+Z`, `Ctrl+Y` |
| `canvas.commands`, `canvas.select_all`, `canvas.duplicate` | `Ctrl+/`, `Ctrl+A`, `Ctrl+D` |
| `canvas.enter` (col fuoco sulla tela o su una scheda), `canvas.delete` («Togli dalla lavagna») | `Invio`; `Canc`, `Backspace` |
| `canvas.nudge.<lato>`, `.far`, `.fine` (questo solo col fuoco sulla tela o su una scheda) | frecce; `Maiusc`+frecce; `Alt+Maiusc`+frecce |
| `canvas.group` (Raggruppa), `canvas.bring_front`, `canvas.send_back` | `Ctrl+G`; `Ctrl+]`, `Ctrl+[` |
| `canvas.edit` (scrivi il testo; su un gruppo «Rinomina il gruppo», UX-716), `canvas.open` (apre il file della scheda, UX-718); col fuoco sulla tela o su una scheda | `F2`; `Ctrl+Invio` |
| `canvas.fit`, `canvas.fit_selection` | `Maiusc+1`, `Ctrl+0`; `Maiusc+2` |
| `canvas.zoom_in`, `canvas.zoom_out`, `canvas.zoom_reset` | `+`, `Ctrl+=`; `-`, `Ctrl+-`; `0` |
| `canvas.grid_toggle` (la griglia di questa lavagna), `canvas.bare` (l'interfaccia, [lo spazio di lavoro](canvas-view.md#lo-spazio-di-lavoro)): le mostrano e le nascondono | `Ctrl+'`; `Ctrl+.` |
| `canvas.add.*`, `canvas.open_url`, `canvas.edge.reverse`, `canvas.color.*`, `canvas.align.*`, `canvas.distribute_*`, `canvas.layout.*`, `canvas.copy_code`, `canvas.paste_code` ([la lavagna come codice](canvas-check.md#nella-lavagna)) | nessuno |
| `canvas.open_beside`, `canvas.open_viewer`, `canvas.crop`, `canvas.web_preview`, `canvas.spread_pages` (solo su un PDF), `canvas.connect`, `canvas.trash_file`, `canvas.extract_note`, `canvas.copy_note_text`, `canvas.replace_file` ([convertire](canvas-convert.md)) (il menu della scheda); `canvas.open_beside_here` ([la vista](canvas-view.md#apri-a-lato-per-questo)); `canvas.finger_writes` e `canvas.ruler` («Il dito scrive» e «Righello» della colonna), `canvas.find` («Cerca nella lavagna»), anche in sola lettura | nessuno (`canvas.connect` anche con `C`, vedi sotto) |
| `canvas.pen_menu`, `canvas.color_menu`, `canvas.align_menu`, `canvas.tips.none`, `.start`, `.end`, `canvas.text_size.s`, `.m`, `.l`, `.xl`, `canvas.text_align.start`, `.center`, `.end` (la riga delle opzioni) | nessuno |

I tasti sono quelli della tabella «Tasti» della lavagna dove fanno la stessa
cosa (ADR 0223), e nessuno è di due comandi. Un tasto senza `Ctrl` né `Alt`
non vale mentre si scrive; vale solo coi modificatori scritti (`Alt+←` è
dello Scrittoio, fuori da una scheda a fuoco); prima vince il segno scritto, poi il posto del tasto
(`Maiusc+1`). Dello Scrittoio la tela prende solo lo zoom (`Ctrl+=`, `Ctrl+-`,
`Ctrl+0`, `CANVAS_DECLARED_SHELL_KEYS`), com'era già. Restano com'erano e
diversi dalla tabella: `Ctrl+0` mostra tutto, le frecce spostano di 8
(`Maiusc` 32, `Alt+Maiusc` 1); Tab e `Alt`+frecce muovono il fuoco ([la vista](canvas-view.md#da-tastiera-e-col-lettore-di-schermo)). Come nel disegno, i tasti della lavagna non si cambiano ancora.
Sulla tastiera italiana le quadre non hanno un tasto loro: `Ctrl+[` si preme con `Ctrl+è`, dal posto del tasto; `Ctrl+]` non c'è, perché al suo posto sta
`+` e `Ctrl++` resta lo zoom. Porta davanti si fa dal menu o da `Ctrl+/`. I tasti dello zoom (`+`, `-`, `0`, «Mostra tutto») valgono anche col fuoco su un pulsante della riga, della colonna o del navigatore; in un campo che scrive o in una casella a discesa valgono solo con Ctrl (IMP-040).

### Il menu della scheda

Il tasto destro su una scheda (non un gruppo, che tiene il suo menu con «Rinomina il gruppo» in testa) apre
«Scheda della lavagna»: la testata dice «Scheda di {specie}» col nome (il file,
l'host della pagina, la prima riga del testo), o «{n} schede». Le voci, tutte
comandi del catalogo col loro nome e il loro tasto:

1. la riga degli appunti; Parti…, per una scheda di nota sola (il selettore
   delle sezioni, in `canvas-parts.md`); Apri (Modifica il testo per una scheda di testo,
   Apri nel visore per un'immagine, Apri la pagina web e Mostra l'anteprima
   per una pagina); Ritaglia e ruota, per un'immagine sola, non in sola
   lettura ([gli estratti](canvas-parts.md)); Apri a lato, per una scheda di file, se l'host la dà
   (`onOpenPathBeside`); Spargi le pagine…, per un PDF (sotto); Estrai in una nota…, Copia il testo qui, Sostituisci il file… ([convertire](canvas-convert.md)); Collega… · `C`;
2. Colore › come scelte esclusive: Nessuno, i sei di JSON Canvas col pallino, «Colori delle note ›» coi nove, «Altro…», che apre il selettore del kit (i colori in `canvas-format.md`); Disponi › (Porta davanti, Porta dietro, Allinea ›, Distribuisci ›; In griglia, In riga, In colonna, Ad albero: `layout`); Duplica; Copia come codice, Incolla codice ([la lavagna come codice](canvas-check.md#nella-lavagna));
3. in fondo, in rosso: Togli dalla lavagna · `Canc`; Sposta anche il file nel cestino, solo con schede di file e se l'host dà `onTrashPath`.

Con più schede non ci sono Apri né Collega…; in sola lettura le voci che
cambiano la lavagna sono spente col perché, non nascoste.

- **Spargi le pagine…** (T72), su un PDF, chiede quali pagine: il campo parte
  con tutte (`1-N`) e accetta «3-7, 9» o «20-» fino all'ultima. Ogni pagina
  nasce come scheda di file con `#page=N`, in una riga di dieci accanto al PDF,
  a capo dopo dieci, con le misure di nascita del PDF (vedi `canvas-cards.md`).
  Oltre dodici schede nascono in un gruppo «N pagine». Un intervallo oltre
  l'ultima pagina si taglia, e il campo lo dice; un pezzo che non si legge lo
  dice e il dialogo resta aperto. Oltre 200 pagine chiedono conferma, e
  «Annulla» non fa nulla. Scrive `spread_pages` del nucleo, col conto e le
  misure lette dal PDF, in un passo solo che «Annulla» riporta. Se
  il PDF non si apre, il comando lo dice e resta spento col perché finché il
  file non cambia; in sola lettura è spento col perché.
- **`C`** con una scheda scelta comincia il filo da lei, come «Collega…» e il
  pulsante → della testata: il prossimo clic su un'altra scheda lo chiude e la
  colonna torna alla Selezione; `Esc` rinuncia. Con due schede scelte le
  collega, dalla prima alla seconda (D-19 (a)); così anche `canvas.connect`,
  spento con tre o più. Senza scheda `C` sceglie lo strumento Collega. Mentre si scrive in una scheda, `C` è una lettera.
- **Togli dalla lavagna** (e `Canc`, `Backspace`, e il pulsante della scheda
  mancante) toglie le schede, mai i file, e lo dice nel posto degli avvisi:
  «Tolta dalla lavagna. Il file resta.», «{n} schede tolte dalla lavagna. I
  file restano.», o «Scheda tolta.» senza schede di file. «Annulla» accanto fa
  ciò che fa `Ctrl+Z`; la modifica dopo spegne l'avviso, così annulla sempre e
  solo il togliere.
- **Sposta anche il file nel cestino** (senza tasto; spento oltre il limite
  interattivo) manda ogni file scelto nel cestino col gesto dell'albero
  (`note.trash`, la domanda del cestino di sistema, l'avviso della shell con
  «Annulla»), una volta per file; poi toglie ogni sua scheda, anche non scelta,
  e lo dice («2 schede tolte dalla lavagna. «Idee.md» è nel cestino.»). Un file
  che l'host rifiuta lascia le sue schede e l'errore dell'host nel posto degli
  avvisi; se intanto si supera il limite, la scheda resta e un avviso lo dice.

## I fili

La geometria è pura, in `editors/canvas/edges.ts`; i gesti li fa `engine.ts`.
Il filo è una curva che esce e arriva in orizzontale (quella che segue i
lati è D6, v2).

- **Tirare.** Passando sopra una scheda compaiono quattro punti a metà dei lati
  (`.canvas-port`, `data-side`). Da un punto, dal pulsante → della testata, con
  `Alt` trascinando il corpo di una scheda o con lo strumento Collega si tira un
  filo (`.canvas-edge-draft`); si rilascia su qualsiasi parte di un'altra
  scheda, quella più in alto se due si coprono (`data-connect-target` mentre si
  tira). Il lato d'arrivo lo sceglie `edges.ts`: i punti di mezzo più vicini;
  partito da un punto, il lato di partenza è quello. `Alt` nel vuoto sposta
  ancora la vista.
- **Nel vuoto** nasce una scheda di testo col lato verso l'altro capo sotto il
  puntatore, collegata e già in scrittura: un commit e un solo `Ctrl+Z`. Un clic
  fermo su un punto, o il rilascio sulla scheda di partenza, non fanno niente.
  `Esc` durante il tiro lo lascia senza traccia.
- **Riattaccare.** Il filo scelto ha due prese (`.canvas-edge-reconnect`, nel
  livello `.canvas-edge-handles` sopra le schede: la presa vince sul punto della
  scheda che la copre): una trascinata su un'altra scheda cambia scheda e lato;
  nel vuoto il filo torna dov'era e niente si cancella.
- **Strati.** I fili stanno nello stage, sotto le schede. Un gruppo sta sotto
  ogni filo, quindi un filo che attraversa un gruppo si vede sopra il suo
  sfondo. Le schede stanno sopra i fili, nell'ordine del file.
- **Prendere.** Un filo si prende entro 8 px sullo schermo, a ogni zoom, e
  al passaggio si scurisce (`data-hover`); la ricerca guarda solo i fili in
  vista. Sopra una scheda il filo vince solo dove si vede, fuori dalla scheda;
  altrove vince la scheda. Un clic lo sceglie, `Canc` lo toglie con la patch
  `remove-edge` che dice `at`, e `Ctrl+Z` lo rimette al suo posto.
- In sola lettura non ci sono punti né prese, `Alt` non collega, e i fili si
  scelgono per leggerli. La penna scrive e non collega mai (D3 è v2).

## Le maniglie

La scheda scelta ha quattro maniglie agli angoli (`.canvas-resize` con
`data-corner`): un quadratino di 10 px col filo d'accento, dentro un'area di
presa di 20 px centrata sull'angolo. Le due misure restano quelle sullo
schermo a ogni zoom: la tela scrive lo zoom in `--canvas-zoom` sulla scena e
la pelle ci divide le misure. Il cursore dice la direzione (`nwse-resize`,
`nesw-resize`). Le schede non scelte non hanno maniglie; in sola lettura
nessuna scheda ne ha.

- **Tirare un angolo** sposta quell'angolo; l'opposto resta fermo. La misura
  si aggancia alle guide ([La griglia e le guide](canvas-view.md#la-griglia-e-le-guide)) o
  alla griglia di `canvas.snap_step` (8 px di serie), se `canvas.snap` è acceso; e non scende sotto 40 px
  (`CANVAS_MIN_SIZE`).
- **Maiusc** tiene le proporzioni di partenza: vince il lato che cresce di
  più, e l'aggancio non c'è. **Alt** tiene fermo il centro e cambia la misura
  dai due lati, senza aggancio per quel gesto. Tutti e due insieme valgono
  insieme. I tasti si leggono mentre si tira: Alt su una maniglia non sposta la
  lavagna.
- **Un clic** sulla maniglia, senza muovere più di 3 px, non cambia niente.
- **Doppio clic** su una maniglia adatta la scheda al suo contenuto:
  una scheda di testo prende la larghezza del testo senza andare a capo,
  fino a 480 px, e l'altezza che allora le serve, testata compresa (per
  eccesso, sulla griglia di 8 px); un'immagine o un PDF tengono la larghezza
  e prendono le proporzioni del contenuto disegnato; le altre non cambiano.
  L'angolo in alto a sinistra resta.
- **Più schede scelte** hanno una cornice tratteggiata attorno a tutte
  (`.canvas-selection-frame`), con le sue quattro maniglie; quelle delle
  schede si nascondono. Tirarla scala posizioni e misure di tutte, Maiusc e
  Alt compresi, senza aggancio e senza che una scheda scenda sotto 40 px; il
  doppio clic adatta ognuna.
- **Una scheda piccolissima sullo schermo** (un lato sotto 24 px) tiene solo la
  maniglia in basso a destra (`data-handles="one"`), perché le quattro si
  coprirebbero; così anche la cornice.
- **Il dito** prende un angolo della scheda scelta, o della cornice, entro
  22 px sullo schermo: un'area di 44 px. Lo decide il tipo di puntatore
  (`touch`); un pulsante sotto il dito resta suo.

Ogni ridimensionamento, e ogni doppio clic, è un commit e un annulla.
L'inchiostro attaccato a una scheda sta nella scheda e la segue: il file non
cambia, cambia la resa ([L'inchiostro della lavagna](canvas-ink.md)).

## Mentre la penna scrive

Si sa prima di alzare la penna a che cosa si attaccherà il tratto (T69).
Dal primo movimento la scheda che lo terrebbe se finisse adesso ha quattro
lati tratteggiati (`.canvas-ink-frame`, in `.canvas-ink-frames` sullo
stage) e accanto alla punta,
sopra a destra e mai sotto, l'etichetta `.canvas-ink-label` dice «Si attacca a
{nome}» o «Libero sulla lavagna». La regola è quella dell'alzata
(`anchorAt` di `anchor.ts`, col riquadro che cresce in `StrokeBox`), quindi
il tratto si attacca a ciò che l'etichetta diceva; a cavallo di due schede,
dove nessuna ha metà del riquadro, è libero. Con `Alt` tenuto il tratto resta
libero, e l'etichetta lo dice subito anche a punta ferma.

- La lavagna legge i `pointermove` dopo lo strato della penna, uno per
  fotogramma, senza `requestAnimationFrame`: rifà la regola solo quando il
  riquadro cresce o `Alt` cambia, e il testo e i lati solo quando cambia
  l'ancora. La scia e `ink/` non si toccano.
- Etichetta e lati nascono al primo tratto e restano per i tratti dopo,
  nascosti a penna su: un tratto che comincia non crea nodi. La misura
  dell'etichetta (per girarla a sinistra o sotto vicino al bordo) arriva da
  un `ResizeObserver` dopo il layout, mai da una lettura forzata.
- I lati non sono il contorno della scheda: mostrarlo e toglierlo ridipinge
  tutta la scheda, e su una scheda grande (S8) la penna rallentava.
- All'alzata, o se il tratto si annulla, etichetta e lati si nascondono. Il
  lettore di schermo non sente l'etichetta (`aria-hidden`): una regione
  `status` nascosta dice l'ancora del tratto scritto, solo se è cambiata.
  Niente si anima, nemmeno col movimento pieno. La gomma non ha etichetta.

## La lavagna vuota

Una lavagna senza schede, collegamenti né inchiostro mostra al centro tre
righe e tre pulsanti (`chrome/empty.ts`). **Scrivi una scheda** mette una
scheda di testo al centro della vista, già in scrittura. **Aggiungi file…**
apre il selettore del sistema e manda i file scelti al deposito, come un
rilascio; c'è solo dove la lavagna può depositare i file. **Incolla** fa ciò
che fa Ctrl+V, e legge gli appunti solo al clic. Un gruppo vuoto o l'inchiostro
sulla lavagna non la rendono vuota. Alla prima scheda i pulsanti spariscono, e
tornano quando la lavagna torna vuota, annulla compreso. In sola lettura
restano solo le tre righe.

Appunti vuoti, o che il sistema nega, dicono con un avviso normale che non c'è
niente da incollare: non è un errore. Un selettore annullato non fa nulla.

## La colonna degli strumenti

A sinistra della lavagna sta la colonna degli strumenti (`chrome/rail.ts`, sulla
colonna del kit come quella del disegno): Selezione (col Lazo in tendina), Mano,
Penna (con l'Evidenziatore in tendina), Gomma, Testo e Collega. Ogni casella è
il comando `canvas.tool.<id>`; i tasti valgono sulla lavagna e col fuoco sulla
colonna, mai mentre si scrive. La Mano sposta la lavagna anche sopra le schede;
il Testo mette una scheda di testo dove si fa clic, col campo aperto, e torna
alla Selezione; Collega tira un filo da una scheda a un'altra. Penna,
Evidenziatore e Gomma fanno scrivere il mouse con la penna del menu di N4: sono
lo stesso stato dell'interruttore «Scrivi col mouse», e la scelta passa al menu
della penna. `D` tenuto presta la penna a ogni strumento.
In fondo alla colonna «Righello» mette o toglie il righello sulla lavagna
([le forme e il righello](canvas-ink.md#le-forme-maiusc-e-il-righello)),
sopra «Il dito scrive».

`canvas.toolbar` sceglie quali strumenti stanno nella colonna e in che ordine
(`canvasRailLayout`): vuota è quella di serie; un nome che la lavagna non
conosce si salta, la Selezione c'è sempre (in cima, se la scelta non la nomina), uno
strumento tolto resta nei tasti e in `Ctrl+/`. In sola lettura gli strumenti che scrivono si vedono
spenti col perché nel nome; Selezione e Mano restano. Con la finestra fino a
700 px, o un riquadro fino a 480, la colonna va sotto la lavagna, in riga.

## La riga delle opzioni

Sopra la lavagna, nella testata (`.canvas-header`), sta la riga delle opzioni
(`chrome/options.ts`, sulla barra delle opzioni del kit come quella del
disegno). Che cosa mostra lo dice `canvasOptionsMode`, dallo strumento e dalle
schede scelte:

- **Penna, Evidenziatore, Gomma:** il pulsante del menu della penna di N4
  (`pen-menu.ts`, il contenuto com'è); passare fra i tre dal menu non lo
  chiude. `canvas.pen_menu` lo apre anche da `Ctrl+/`: con un altro
  strumento prima sceglie quello della penna.
- **Selezione o Lazo con schede scelte:** il colore (un pozzo col colore e il
  nome, «Colori diversi» se non sono uguali, che apre i colori
  `canvas.color.*`), [la misura e l'allineamento del testo](canvas-format.md#nella-riga-delle-opzioni) e Disponi: davanti, dietro, «Allinea e distribuisci» (`canvas.align_menu`, spento con meno di due schede).
- **Testo:** [la misura e l'allineamento del testo](canvas-format.md#nella-riga-delle-opzioni).
- **Fili scelti senza schede**, con ogni strumento che non scrive a mano: «Collegamento scelto.» (o quanti) e, con un filo solo, il campo «Etichetta collegamento» (scrive al cambio, e anche scegliendo un altro filo o nessuno prima del cambio: il testo va al filo di prima; un'etichetta su più righe si legge su una, come sul filo, e i suoi a capo restano finché non la si riscrive; in sola lettura si legge) e «Inverti la direzione» (`canvas.edge.reverse`); l'etichetta è l'ultima ad andare in «…».
- **Selezione o Lazo senza schede né fili, Collega:** una riga sul gesto; Collega ha le
  punte del filo (`canvas.tips.*`: nessuna, all'inizio, alla fine, quella di
  serie, `toEnd: "arrow"`), che valgono finché la lavagna resta aperta.
- **In ogni riga** la Vista (riduci, ingrandisci, mostra tutto); prima, con una scheda attiva, [«Apri a lato» sul punto](canvas-view.md#apri-a-lato-per-questo).

Ogni controllo, salvo l'etichetta del filo, è un comando del catalogo: il nome e il tasto vengono da lì, uno spento si vede col perché (`aria-disabled`) e il clic non fa niente. Cambiando riga si chiudono il menu della penna e i menu che la riga ha aperto. Quando non c'è posto i controlli vanno in «…», prima la Vista. La riga è una `toolbar` con un solo punto di tabulazione e le frecce.

Mentre si scrive dentro una scheda, chi scrive dà la sua barra con
`CanvasEngine.setCardOptions(items)` e la riga la mostra al posto delle
opzioni dello strumento; con `null` torna allo strumento. È il posto della
barra di formato della nota (T41) e della formula della cella (T42).

La barra di sotto, quella di N4, tiene ciò che non è ancora passato altrove:
«Scrivi col mouse», aggiungi, duplica, togli, inquadra la selezione, la scelta
del filo, le sue estremità, i lati e le punte. È la fila del kit: ciò che non ci sta va in «…»
(«Altri comandi»), gli avvisi per ultimi; un Tab, le frecce, Esc torna su «…».

## La barra della selezione

Sopra le schede scelte sta la barra della selezione
(`chrome/selection-bar.ts`, `.canvas-selection-bar`, una pillola come
«Disponi» del disegno): Colore (il pallino e il menu dei colori di T47, che si
apre sotto di lei), Collega… (`canvas.connect`), Raggruppa (`canvas.group`),
«Allinea e distribuisci» con più schede, Apri con una scheda che si apre
(`canvas.open` per un file, `canvas.open_url` per una pagina web), Togli dalla
lavagna. Ogni pulsante è un comando del catalogo, col nome, il tasto e il
perché quando è spento (`aria-disabled`); in sola lettura restano accesi solo
quelli che non cambiano il file (Apri). I fili scelti da soli non la mostrano.

- **Quando.** Compare a fine gesto (il rilascio del clic, un tasto): un `pointerdown` nella vista la toglie, e non torna mentre si spostano o si ridimensionano schede, si sceglie col rettangolo o col lazo, la penna è giù (torna quando si alza) o si scrive in una scheda (il campo del testo, una scheda attiva, una barra data con `setCardOptions`). La camera che si muove senza puntatore giù (la rotella, lo zoom dai tasti, un volo) non la toglie: la barra segue le schede a ogni passo, senza rifare i pulsanti (#411 C-06).
- **Dove.** Sopra il riquadro delle schede scelte, centrata, a 26 px dalle
  schede per lasciare il titolo (T39); al bordo alto va sotto; dentro la vista
  ai lati (`bubblePlace` della bolla del testo). Con le schede tutte fuori
  dalla vista non c'è; durante lo zoom resta attaccata alle schede.
- **Raggruppa** fa un gruppo senza nome attorno alle schede scelte, con 24 px
  di margine (valore di partenza), messo nella pila subito sotto la prima di
  loro, e sceglie il gruppo: un commit solo, che «Annulla» riporta.
- **Tastiera.** È una `toolbar` dopo la vista: un solo punto di tabulazione,
  le frecce, `Inizio` e `Fine`; `Esc` torna alla lavagna, e il fuoco ci torna
  anche quando la barra sparisce (dopo Togli).

## Lo stato nel menu ⋯

La nota grigia in cima al menu ⋯ del riquadro (al telefono la banda in fondo)
dice della lavagna cinque cose; le voci che si premono diventano azioni dello
stesso menu (`panels/pane-stats.ts`). La shell le disegna da
`EditorSurface.status`; le voci vengono da `engine.statusItems()`
(`chrome/status.ts`).

- **Zoom**: la percentuale di adesso, per esempio `140%`. Un clic apre il menu
  dello zoom, accanto all'angolo in basso a destra della lavagna: 50%, 100% e
  200% (quella di adesso è segnata, se è una di queste), poi «Mostra tutta la
  lavagna» e «Inquadra la selezione». Quest'ultima è spenta senza una scheda
  scelta, e dice perché.
- **Schede scelte**: «N schede scelte», o «Una scheda scelta». Compare solo con
  una scelta. Mentre si scrive in una nota, al suo posto «In scrittura: Nota».
- **Copie**: «N copie di questo file», per le copie che «×N» illumina o per
  quelle della sola scheda scelta; un clic le inquadra
  ([Le citazioni e le copie](canvas-view.md#le-citazioni-e-le-copie)).
- **Sola lettura**: compare quando la lavagna non si cambia, per il pannello in
  sola lettura o perché il file ha una chiave doppia. Il suggerimento dice
  perché.
- **Cartella dei file trascinati**: `Trascinati in «attachments»`, frase del
  catalogo; la cartella segue la regola del deposito (`dropFolderFor`, T34): con
  `canvas.drop_folder` su «notes» la cartella degli allegati delle note
  (`files.attachment-folder`, di serie `attachments` alla radice; un nome che
  comincia con `./` sta accanto alla lavagna), su «board» il percorso accanto
  alla lavagna, su «folder» dalla radice del vault. Un clic apre le
  Impostazioni su `canvas.drop_folder`. La scelta della lavagna si segue dal
  vivo; `files.attachment-folder` si legge quando la lavagna si apre.

La banda si rilegge a fine gesto: una rotella che gira non la tocca finché non
si ferma, e una panoramica non ne cambia le voci.

## L'ispettore

La lavagna porta nell'ispettore dello Scrittoio le sue linguette, «Schede»,
«Scheda», «Fili» e «Fonti»: stanno in
[L'ispettore della lavagna](canvas-inspector.md).
