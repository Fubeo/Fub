# La superficie dei documenti

L'editor dei documenti nel riquadro: le sue parti, i comandi, la scelta, il
vassoio e i modi di vista. Il motore che gli sta dietro (il ponte, il worker,
il pittore, la sessione del pacchetto) è in
[documenti-nel-client.md](documenti-nel-client.md).

`apps/client/src/editors/documenti/surface.ts` apre ogni `.docx`,
`.odt`, `.rtf`, `.doc` e `.dot`, nel riquadro e nelle schede delle note e
delle lavagne. Lo registra `editors/core/component-surfaces.ts` e lo monta
`editors/core/documenti-mount.ts`; le sue parti sono un file ciascuna in
`editors/core/documenti-parti/`, elencate in `index.ts`. In una scheda sta
in Scrittura, senza bande né barra: le sue parti solo da riquadro non si
montano (`paneOnly`).

- **L'apertura**: prende in prestito la sessione del pacchetto del documento
  (sotto), aspetta che il documento sia aperto nel suo motore, misura le
  pagine e le mette una sotto
  l'altra con 14 punti fra l'una e l'altra.
- **Il moto della carta**: quando una modifica cambia il numero delle pagine
  (un testo che riempie la pagina, un orientamento, un formato), la pagina
  nuova arriva dal basso con una molla morbida e quella di troppo sbiadisce in
  160 ms prima di lasciare la sua tela (`lay` in `surface.ts`, come `dxLay`
  del prototipo). Non all'apertura e non in Scrittura, dove la pagina è una
  sola; coi movimenti ridotti le pagine compaiono e spariscono subito. Una
  pagina che torna mentre sbiadisce riprende la sua carta, dall'opacità che ha.
- **Gli stati** (la parte `states`, `documenti/states/`): leggono il file da
  `ctx.file` (nome, metadati, stato, errore, «Riprova», byte). Un'apertura
  oltre i due secondi lo dice; un file che non si apre mostra che cosa è
  successo e «Riprova», che riapre la stessa sessione per tutti i riquadri.
  Sopra la pagina sta al più una fascia: la sola lettura col suo motivo (un
  `.odt` o `.rtf` offre la copia `.docx` accanto all'originale, che non
  sovrascrive mai un altro file; un documento protetto dice per prima cosa che
  lo ha protetto chi l'ha scritto, e solo se è vero anche che Fub non saprebbe
  riscriverlo, con «Quali?») o le parti che Fub conserva senza mostrarle,
  elencate da «Quali?»; questa, chiusa, resta chiusa finché l'app è aperta e
  le parti sono le stesse. L'host elenca parti non mostrate solo nei
  documenti in sola lettura, quindi la seconda fascia si vede solo nel banco.
- **L'intestazione e il piè di pagina** (`states/header-footer.ts`): fermandosi
  nel margine si vede la loro cornice, un doppio clic ci porta a scrivere
  (`insert.editHeader`, `insert.editFooter`), un clic fuori o Esc torna al
  testo (`insert.closeHeader`, che toglie quelli appena creati e rimasti
  vuoti). Dove nel margine si vede del testo della pagina, come una casella
  del corpo, il doppio clic prende la parola lì e non la apre, e la cornice non compare
  (`DocumentHandle.seen`, `clicks::seen` del ponte: una domanda quando il
  puntatore si ferma, non a ogni movimento). Una casella dell'intestazione si scrive in quel modo
  anche se esce dalla sua fascia. Decide la selezione: anche un comando o un
  annullamento che la porta lì apre lo stesso modo. Aprire e chiudere si decide
  al turno nella fila dei comandi: un clic dato mentre si apre trova dove si
  scrive allora. La stessa parte sta su molte pagine, perciò i
  comandi portano la pagina su cui si scrive. Solo in Pagina e in scrittura.
- **I margini** (`states/guides.ts`): quando la carta cambia formato,
  orientamento o margini, la cornice del testo si vede per un secondo e mezzo.
  La pagina rifatta sfuma dentro sotto un velo del colore della carta
  (`.dx-paper::after`), che resta mentre il pittore ne rifà le tessere.
  Le misure di ogni pagina vengono dal ponte (`pageSize`), e si richiedono
  quando l'impronta che ogni comando riporta (`geometry`) è cambiata.
- **La pittura**: al fotogramma dopo uno scorrimento o un cambio di misura
  dipinge le pagine da un'altezza sopra lo schermo a due sotto e lascia le
  tele di quelle oltre quattro sopra o cinque sotto. La lista di una pagina
  si chiede al worker una volta, e di nuovo quando un comando dice che è
  cambiata; un'immagine o un carattere che arriva fa ridipingere.
- **Le fasce** (`paint/bands.ts`): di una pagina più alta di 4000 punti (la
  pagina sola di Scrittura) si chiede la lista della fascia che serve ai
  tasselli in vista, con uno schermo di margine per lato, e la fascia nuova
  quando ne resta mezzo: un tasto costa ciò che si vede, non il documento. Una
  fascia ha intere, e nell'ordine della pagina, tutte le voci che ci si
  vedono, quindi un tassello è lo stesso che dalla lista intera e fra due
  fasce non c'è giunta. La carta ha una versione (`stamp`): i tasselli
  dipinti da una fascia restano buoni con quella dopo finché la pagina non
  cambia. Cursore, selezione, ricerca e clic vengono dal motore e delle
  fasce non sanno niente; chi legge la pagina intera (accessibilità, gomma,
  lazo) la chiede per una volta, senza farla seguire.
- **La densità dei tasselli** (`paint/tiles.ts`): quella dello schermo, fino a
  `DX_MAXPX` pixel per pagina; oltre, a uno zoom altissimo, la pagina resta
  più morbida. Di una pagina più alta di un A4 della sua larghezza conta solo
  quell'altezza: la pagina sola di Scrittura è nitida come le altre, per lungo
  che sia il documento. Sotto quell'altezza, oltre il tetto, un Invio cambia
  la densità di tutta la pagina. Ogni tassello sta sempre dove lo mette la densità con
  cui è dipinto: se cambia, quelli in vista si ridipingono e si spostano
  insieme, gli altri si buttano.
- **La banda di stato**: la pagina letta (quella a due quinti dell'altezza) e
  le parole del documento, più ciò che
  offrono le parti.
- **Le parti** (`input`, `states`, `objects`, `bar`, `views`, `side`, `ink`,
  `proof`) si montano col contesto di `context.ts`: il puntatore per
  priorità, la tastiera a strati, gli avvisi fra parti con un elenco chiuso,
  le offerte alla shell (menu, banda, pannelli, zone di F6). Smontata, la
  superficie chiude parti e tele e restituisce il prestito: il motore resta
  finché un altro riquadro mostra lo stesso documento.
- **Il vassoio** (parte `bar`, T27) è la barra a sezioni del kit
  (`kit/office-bar`) in cima al riquadro: Home (copia formato, stile, carattere, misura,
  grassetto e gli altri segni, colore e evidenziatore, elenchi, rientri,
  allineamento, interlinea), Inserisci (tabella dalla griglia di 6×8 caselle,
  immagine e disegno del vault, forme dal loro menu, casella di testo,
  equazione col modulo che la cambia mentre si scrive, un passo di Annulla
  per tutto il modulo; link; nota a piè di
  pagina e di chiusura, interruzione di pagina, sommario, numero di pagina;
  le voci stanno in `bar/insert.ts`, immagine e disegno in `bar/media.ts`, il
  link in `bar/link.ts`), Disegna («Riproduci», «Trasforma in
  forma», «Forma automatica», «Nascondi l'inchiostro»; gli
  attrezzi stanno nell'astuccio, vedi sotto), Layout (margini,
  orientamento, dimensione della carta; intestazione e piè di pagina, ognuno
  con un modulo a comparsa, `bar/running-form.ts`: l'interruttore lo mette o
  lo toglie da ogni sezione, il campo riscrive il testo quando è semplice,
  mandato dopo una pausa della scrittura come un passo solo di annulla, con
  `stay` perché il cursore resti nel corpo; «Modifica sulla pagina», in
  Pagina, porta il cursore nella fascia; numero di pagina dalla galleria,
  centrato, a destra o «Pagina X di Y» con le parole della lingua
  dell'interfaccia), Revisione («Registra», i passi fra
  le revisioni, Accetta e Rifiuta per una o per tutte, commento) e, col
  cursore in una cella, Tabella (righe, colonne, sposta, unisci, dividi,
  elimina); con un oggetto preso, Oggetto: il testo intorno, riempimento e contorno per forme e
  caselle di testo, «Modifica» per un disegno di Fub (lo apre accanto) e per
  un'equazione (il suo modulo, anche con Invio o un doppio clic sulla formula:
  `equation:open` sul bus), il
  testo alternativo e Elimina. Che oggetto è preso lo dice la parte
  `objects` in `DxState.chosen` (tipo, testo intorno, disegno, quanti), e i
  comandi che sono suoi (testo alternativo, togliere) il vassoio li chiede
  sul bus (`object:alt`, `object:remove`). A destra il
  pulsante di «Trova» e quello dello zoom, che dice il numero del riquadro
  (`DxState.zoomShown`): valgono anche in sola lettura. Lo stato delle voci viene dal motore
  (`DocumentHandle.state`, `fub_state` del ponte: il formato, il paragrafo,
  annulla e ripeti, «Registra», la carta della sezione con la sua
  intestazione, il suo piè e il numero di pagina, quante revisioni ha
  il corpo e se il cursore è su una, se c'è inchiostro, se è nascosto e se
  la forma automatica è accesa, i
  comandi spenti), riletto (dopo i
  comandi già dati, anche quelli ancora in fila) al fotogramma dopo
  un cambio di selezione, di stato del riquadro o un comando; una risposta
  vecchia non copre una nuova, e col file rotto non si chiede niente. Un
  valore misto si mostra vuoto. In sola lettura, col file rotto o prima
  dell'apertura le voci sono spente; in Lettura il vassoio lo dice al posto
  dei comandi. La parte offre alla shell le stesse azioni con gli id
  dell'editor ricco (`markdown.bold`, `rich.align.center`…, `bar/commands.ts`),
  le scorciatoie col fuoco nel documento (anche Ctrl+Alt+F e Ctrl+Alt+D per
  le note), la zona di F6 e «Registra» nella banda di stato. La **mini-barra**
  (`bar/mini.ts`: grassetto, corsivo, sottolineato, evidenziatore, colore,
  commento, link) nasce sopra il testo scelto quando il mouse lo lascia, se nella
  scelta c'è almeno una lettera (`blank` dello stato), e ricorda gli stessi
  colori del vassoio; se ne va a scelta chiusa, scorrendo o perdendo il fuoco.
  Dopo il rilascio aspetta la scelta del gesto anche se prima passa un
  cursore chiuso (il doppio clic mette il cursore e poi chiede la parola);
  un tasto o un clic fuori dalla carta finiscono l'attesa, così una scelta
  fatta da tastiera o dal vassoio non la mostra.
  «Mini-barra di formattazione» su `menu` o `off` la toglie; con `auto` c'è
  anche se il vassoio ha già tutto, come nel simulatore. Il **menu del tasto
  destro** (`bar/context-menu.ts`, priorità 10, sotto il correttore e
  l'oggetto) dà ciò che sta al cursore (Accetta e Rifiuta su una revisione,
  «Tabella ▸» in una cella), gli appunti, «Formato ▸», lo stile (gli stili di
  paragrafo della galleria, chiesti al motore quando il sottomenu si apre),
  allineamento e rientro, «Inserisci ▸» (interruzione di pagina, nota,
  commento) e Trova; le voci che il motore non farebbe partire sono spente. In
  sola lettura e in Lettura restano copia, «Seleziona tutto» e Trova. Gli
  appunti del menu non hanno l'evento del browser: li fa la parte `input`
  (`clipboard:run` sul bus), che per incollare legge gli appunti da sé.
  **Copia formato** (`bar/painter.ts`) prende l'aspetto col comando del
  motore e lo dà, una volta, alla prossima scelta fatta nel documento: col
  mouse, quando `input/clicks.ts` dice che è finita (`text:picked`: rilasciata,
  coi passi tornati dal motore; dopo un doppio clic si aspetta il terzo, e
  col Maiusc ancora giù che si alzi), o con la tastiera, quando si alza il
  Maiusc. Una selezione messa da altri
  (Trova, i commenti, le revisioni, Annulla) non riceve niente. L'aspetto
  preso è uno per documento, quindi il pennello in mano pure: prenderlo in un
  riquadro posa quello di un altro sullo stesso documento (la chiave è
  `doc.shared`). Lo posano anche un secondo tocco, prima ancora che l'aspetto
  arrivi, Esc, un documento che non si scrive più e uno riaperto, dove il
  motore non ha più l'aspetto preso. Su celle intere il motore formatta ogni
  cella scelta.
  **`Ctrl+]` e `Ctrl+[`** (`rich.font.grow`, `rich.font.shrink`) danno
  `format.growFont` e `format.shrinkFont` con l'elenco delle misure
  (`DX_SIZES`, da 6 a 96): il passo lo fa il motore dalla misura vera di ogni
  pezzo, e oltre i capi dell'elenco una misura resta com'è.
  **Le celle**: lo stato del motore (`cells`: unire, dividere, spostare nei
  quattro versi, dividere in due righe) viene dalle stesse funzioni che
  decidono i comandi, e accende le voci di Tabella, del menu e
  della tastiera; «Dividi» manda `mergeFirst: false`, così più celle scelte
  si dividono una per una e il loro testo non si mischia. Le parti di una
  cella divisa ne hanno l'aspetto. Una tabella ha al più 63 colonne: una
  divisione che ne vuole di più è rifiutata intera, e il vassoio dice perché.
  Uno spostamento che il motore rifiuta (`disabled`, per esempio la scorciatoia
  tenuta giù fino al bordo) non dà avvisi, come con la voce spenta.
- **Le parole** (`surface.status`: la nota in cima al menu ⋯, sul telefono la
  banda) si ricontano 400 ms dopo l'ultima modifica, di questo riquadro o di
  un altro; con del testo scelto dicono «12 di 418 parole», e finché il conto
  di una scelta nuova non c'è, solo il totale. Un oggetto scelto non è testo:
  resta il totale. Le conta `fub_count_words`, che non è un comando: un
  comando scorderebbe la formattazione in attesa al cursore.
- **Immagini, disegni e link** escono dal file per le porte di
  `documenti/ports.ts` (`DocShellPorts`), che la shell dà al riquadro
  (`state/document-shell-ports.ts`); una voce senza la sua porta non c'è.
  Nel corpo un'immagine nasce col testo attorno, in una cella o in una nota
  sta nella riga; un disegno SVG entra largo 220 punti e alto al più 320,
  «Nuovo disegno» lo comincia sulla pagina. Il link è una pagina web, un
  indirizzo di posta o una nota (il nome o `[[nota#titolo]]`); il modulo si
  apre anche con Ctrl+K e, col cursore in un link, lo cambia o lo toglie
  intero (`link` dello stato: indirizzo, inizio e fine). Ctrl e un clic lo
  seguono: la nota si apre accanto e, se non c'è, nasce vuota. Il documento
  non è fidato: gli altri schemi (`file:`, `javascript:`…) non si scrivono
  dal modulo e non si aprono (`documenti/links.ts`).
- **Gli stili** (`bar/style-form.ts`): l'elenco del campo «Stile» mostra gli
  stili di paragrafo della galleria (`w:qFormat`) ognuno nel suo aspetto
  (carattere, misura, grassetto, corsivo, maiuscolo e colore, schiarito sulla
  carta scura), che il worker dà già risolto lungo la catena «basato su»
  (`look` e `next` di `styles.list`, `crates/fub-docx-wasm/src/styles.rs`).
  In fondo «Modifica lo stile…» (quello del cursore) e «Nuovo stile dal testo
  scelto…» aprono il modulo: nome, carattere, misura, aspetto, colore, spazio
  prima e dopo, interlinea, stile successivo, con l'anteprima in testa.
  Salvare dà `styles.modify` (lo stile cambia in tutto il documento) o
  `styles.create` più `styles.modify` unito allo stesso passo, così un solo
  Annulla toglie lo stile nuovo; poi un avviso con «Annulla». Un nome già
  preso prende un numero («Stile nuovo 2»); il nome di uno stile di serie si
  manda al motore solo se la persona lo cambia, perché Word riconosce quegli
  stili dal nome inglese.
- **Trova e sostituisci** (parte `find`, `bar/find.ts`): la riga del kit,
  aperta da Ctrl+F (il comando della shell, `offer.find`), da Ctrl+H e dal
  vassoio (`find:open` sul bus). Parte dalla parola scelta
  (`DocCommandState.selected`), cerca quando la tastiera sta ferma e segna i
  risultati in `.dx-hits`; quello corrente è anche la selezione. Se il
  documento cambia il conto si rifà, senza muovere il cursore. Sostituire è
  `edit.replace` ed `edit.replaceAll` del motore; in Lettura e in sola lettura
  si cerca soltanto.
- **Scrivere, scegliere, incollare** (la parte `input`, `documenti/input/`): il cursore e la scelta sono riquadri in punti
  sopra la carta; il fuoco sta in un campo nascosto vuoto che traduce tasti
  e intenzioni (`beforeinput`: lettere, dettatura, tastiere a schermo) in
  comandi del motore, e mostra in `.dx-pre` la parola che l'IME compone. Il
  puntatore mette il cursore, sceglie a parole o paragrafi col doppio e il
  triplo clic, trascina un passo alla volta e fa scorrere ai bordi. In quale
  testo cade un clic lo dice il ponte (`crates/fub-docx-wasm/src/clicks.rs`):
  quello che si vede lì, nel corpo, in una casella (anche ruotata o di un
  gruppo) o in una nota, mai in un'intestazione, che ha il suo modo; lontano
  dalle righe, l'ultimo testo a quell'altezza o sopra. Una scelta resta nella
  storia da cui è partita: trascinando si chiede il punto di quella storia
  (`hit` con `story`), e Maiusc e un clic in un'altra mettono il cursore. Ctrl
  e un clic seguono il link che si vede sotto il puntatore, anche in una casella
  ruotata. Gli
  appunti scrivono testo e HTML del motore; «Taglia» copia, e toglie solo se la
  scrittura è riuscita (entro 2 secondi); un incolla troppo grande (16 MB di
  testo, 96 MB d'immagine) lo dice invece di bloccare. In sola lettura e in
  Lettura si sceglie e si copia ma non si scrive; in Lettura frecce e spazio
  scorrono. Tab rientra nel testo; si esce come da una nota
  (`editors/core/tab-exit.ts`): Esc concede per due secondi il Tab che porta
  il fuoco fuori, e lo dice al lettore di schermo, o l'impostazione
  `editor.tab-focus` lo fa uscire sempre. La copia per i lettori di schermo (`.dx-flow`) dà le righe delle
  pagine in vista, rifatta 300 ms dopo l'ultima modifica, da qualunque parte
  arrivi (un tasto, la barra, un altro riquadro), e quando cambiano le pagine
  in vista, toccando solo i paragrafi diversi (una pagina lunga si legge a fasce, e fra due il motore
  serve i tasti): la lista di
  disegno non ha titoli, elenchi o tabelle da dire. Il dito non c'è ancora.
- **I pannelli** (parte `side`, `side/index.ts`): Revisioni, Commenti e
  Proprietà nell'ispettore. Leggono dal motore (`review.changes`,
  `review.comments`, `file.info`, comandi puri) quando una scheda si apre, e
  dopo una modifica, al più ogni 120 ms, solo se una scheda è aperta; i
  commenti sempre, tranne in Lettura, per le **bolle** nel margine destro
  (`side/bubbles.ts`, in `.dx-marks`), che l'impostazione
  `editor.rich-comment-margin` spegne (`side/margin-setting.ts`): il ponte aggiunge a ogni commento il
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
  firma «Anonimo». «Registra modifiche», dal vassoio (`track:set` sul bus)
  o dall'interruttore del pannello, si accende passando dal pannello: se il
  vault firma e Fub non conosce ancora il nome, lo chiede prima («Senza
  nome» firma «Anonimo»; chiudere il modulo lascia le modifiche non
  registrate), perché una revisione già fatta non cambia firma. Un
  documento in sola lettura mostra i pannelli senza azioni.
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
  oggetto in linea col testo o un grafico. Una casella si prende dal bordo:
  dentro si scrive, e lì Esc la sceglie, un altro Esc la lascia col cursore
  dopo di lei. Quale sia lo dice la storia del cursore (`DocObject.parts`), non
  il posto: da una nota coperta da una casella Esc non la sceglie. La scelta sta
  nella fila dei comandi, e un Canc premuto subito dopo Esc toglie la casella.
  Per la tastiera la casella e l'intestazione sono posti dove si scrive
  (`KeyLayer.place`): prendono Esc e basta, e le scorciatoie del documento
  valgono come nel corpo. Una casella troppo stretta per avere un dentro (15 punti) si
  prende con un clic, e il doppio ci scrive. Durante il trascinamento si
  muove solo la cornice: il motore riceve un comando al rilascio
  (`arrange.*`). Con più oggetti scelti il comando vale per tutti in un passo
  di Annulla: quelli che il motore dà al solo primo (spostare, testo intorno,
  ordine) li ripete l'adattatore (`run_on_chosen`). Il testo intorno vale solo
  nel corpo: altrove menu e vassoio lo rifiutano con le stesse parole
  (`wrapsHere`). Il menu dà testo intorno, rotazione, ordine, testo
  alternativo ed Elimina. Un disegno di Fub nasce dal «/» o si riapre con un
  doppio clic nell'editor dei disegni (`objects/drawing.ts`,
  `editors/documenti/objects/drawing-svg.ts`): nel pacchetto entrano l'SVG e il PNG di
  ripiego, che fa la finestra. Se il documento si chiude col disegno aperto,
  le modifiche fatte fin lì si salvano.
- **L'inchiostro** (parte `ink`, `documenti/ink/`, T30): la sezione Disegna
  del vassoio mostra l'astuccio dell'app (`kit/pen-case`, senza le famiglie
  della mano e delle forme) e mette in mano l'ultimo attrezzo, la penna la
  prima volta; uscendo dalla sezione, in Lettura o in sola lettura lo posa.
  Penna, colori, spessori e lato sono la mano di tutta l'app
  (`editors/pdf/hand.ts`): una penna scelta qui si ritrova nel PDF. V, P,
  Maiusc P, E e Maiusc V cambiano attrezzo quando l'astuccio c'è (nel campo
  della tastiera solo con un attrezzo in mano, se no si scrive); Esc chiude
  prima il suo riquadro, poi posa l'attrezzo. Mouse e stilo scrivono, il dito
  scorre la pagina. Il tratto si dipinge sul canvas vivo (`.dx-inkl`) e alzando
  diventa un segno del documento (`draw.stroke`, un passo di Annulla), sulla
  pagina dove è cominciato; Maiusc lo tiene dritto, Esc lo annulla. Il motore
  conosce penna, matita ed evidenziatore: le altre penne dell'astuccio
  scrivono come la penna. Le penne salvate sono quelle dell'app
  (`editors/pdf/saved-pens.ts`). La gomma attenua i tratti interi che tocca
  finché la si trascina (`painter.fadeInk`) e alzandola li toglie tutti in un
  passo di Annulla (`draw.erase` con le loro posizioni, rilette se il
  documento è cambiato intanto); Esc li rimette. «Nascondi
  l'inchiostro» (`review.hideInk`) toglie i segni dalla vista senza toglierli
  dal documento, e un segno nuovo li riaccende. Il lazo (`ink/lasso.ts`)
  prende i segni col motore (`draw.lasso`: un tratto entra se il giro ne
  chiude la maggior parte, una forma o un'immagine se ne chiude il centro;
  l'inchiostro nascosto no); un clic prende il segno sotto il puntatore. Il
  riquadro tratteggiato si trascina (`draw.lassoMove`, il segno vivo segue il
  puntatore) e la sua barretta cambia colore (`draw.lassoColor`), trasforma
  in forma (`draw.convertInk`), riproduce o elimina (`draw.lassoDelete`); Esc
  lascia i segni prima di posare l'attrezzo, Canc li elimina. Il motore non
  ricorda la scelta fra le versioni, perciò il client tiene le posizioni dei
  segni presi e lascia la scelta quando il documento cambia altrove, quando
  l'inchiostro si nasconde o l'attrezzo cambia. «Riproduci» (`ink/replay.ts`)
  nasconde l'inchiostro e lo riscrive sul canvas vivo nell'ordine in cui è
  stato scritto, in un tempo che cresce con la lunghezza dei tratti; con dei
  segni presi riscrive solo quelli e tiene fermi gli altri; Esc o di nuovo il
  comando lo fermano. «Trasforma in forma» senza segni presi passa tutte le
  pagine in un passo di Annulla; «Forma automatica» (`draw.inkToShape`)
  trasforma il tratto che somiglia a una forma appena si alza la penna.
- **Due riquadri sullo stesso documento** hanno ciascuno la sua selezione, il
  suo scorrimento e il suo pittore, e un solo motore: ogni comando porta la
  selezione del riquadro che lo manda, l'annulla è uno per documento (ADR
  0252), e una modifica fatta in un riquadro ridipinge l'altro.
  **Il cursore e il testo scelto** seguono il testo mentre l'altro riquadro
  scrive o annulla: il motore dà loro un nome (`DocSelection.place`), così anche
  un tasto partito prima di sapere della modifica finisce dove il cursore si
  vedeva. Un clic calcolato sulla pagina di prima, e gli altri oggetti scelti
  insieme (`also`), restano dove dicono di essere.
  **Le celle scelte** sono del riquadro: il motore dà loro un nome, che sta
  nella selezione (`DocSelection.cells`) e torna indietro com'è. Il motore le
  ritrova dopo le modifiche altrui (testo, aspetto, annulla, righe e colonne
  che si spostano); quando un altro riquadro scrive, quello che le ha scelte richiede il
  cursore una volta, col conto delle parole. Tolte, unite, divise o non più
  una accanto all'altra, diventano un cursore, mai il testo fra i due angoli:
  nella prima che resta o fuori dalla tabella. Un comando che
  cambia il documento partito nel frattempo è rifiutato (`cells`) e il
  documento non cambia: la superficie lo dice una volta (chi ha mandato il
  comando tace, `placeLost`), e quelli che cambiano il documento già in fila
  dietro di lui, lettere e Annulla compresi, cadono con lui: chi li ha premuti
  vedeva ancora le celle. I successivi partono dal cursore.
  Se le celle si perdono da ferme, il riquadro se lo ricorda: il cursore non
  l'ha messo lì nessuno, e il primo comando che cambierebbe il documento da
  quel punto è rifiutato allo stesso modo. Un clic, una freccia, una scelta, il
  documento riaperto, o un Annulla o Ripeti che cambia il testo e porta lì il
  cursore cancellano il ricordo; le letture e la copia no, e vanno. Va anche un
  comando che porta il suo punto.
  Riaperto il documento, i nomi non valgono più.
  **La casella, la nota o l'intestazione** dove sta il cursore segue la stessa
  regola (`crates/fub-docx-wasm/src/stories.rs`): se un altro riquadro o Annulla
  la tolgono, il motore mette il cursore dov'era il suo oggetto o il suo
  richiamo (nel corpo di quella pagina, per un'intestazione) e rifiuta il comando
  che voleva scriverci (`story`). Qui conta anche un tasto che muove il cursore:
  le lettere già in fila dietro di lui cadono, perché sarebbero finite in un
  altro testo. Il motore può ridare a una casella nuova il numero di una tolta:
  perciò il ponte dà a ogni storia un nome che non si riusa (`storyName`, nella
  selezione, da rimandare com'è), e Annulla riporta con la casella il suo nome.
  Il posto di una casella tolta segue il testo che cambia dopo (`carry.rs`).
  Riaperto il documento, il cursore torna su ciò che si vede dov'era.
- **I modi, lo zoom e la notte** (parte `views`, `documenti/views/`). La parte
  decide nello stato condiviso, la superficie scrive sul guscio: `--u` (la
  scala della carta), `data-ink`, `data-paper`. Lo zoom è del riquadro e vive
  in memoria: segue la larghezza fino al 125%, Ctrl con la rotella ingrandisce,
  Ctrl+0 torna al 100%, e la shell può chiedere Adatta larghezza e Pagina
  intera. Una scala nuova tiene fermo il punto a metà del riquadro; all'apertura
  e quando il riquadro cambia misura, un documento che è in cima resta in cima.
  La carta del file resta bianca col tema scuro, coi segni di Fub nei colori
  della carta (`--paper-*`); la pagina adattata
  (`appearance.content-look`) e Scrittura vestono il tema, e il pittore porta i
  colori del file sulla carta scura (`theme/adapt.ts`). Lettura posa
  l'attrezzo e chiude l'intestazione, e mostra il testo finale: senza il colore
  delle aggiunte e senza le cancellature. L'impaginazione è una per documento,
  quindi i segni spariscono quando tutti i suoi riquadri sono in Lettura
  (`DocEngine.viewer`); accanto a uno in cui si scrive restano. La riga dei suggerimenti segue la
  situazione, non i tasti.
- **Scrittura** è una pagina sola, alta quanto il testo, con la colonna sul
  riquadro: la superficie manda al motore la colonna più larga che il
  riquadro concede allo zoom del testo (`writingColumn` in `views/fit.ts`, i
  conti di `dxLay` del prototipo), e il ponte la passa alla vista Web del
  motore (`view.webLayout` con `width`, `fub-docx-wasm/src/view.rs`): mai più
  larga del testo della pagina stampata, mai sotto i 160 punti. La larghezza
  riparte al cambio di modo, di misure del riquadro, di zoom del testo o
  dell'astuccio, mai a un tasto; più richieste in volo diventano una sola.
  Anche la vista è una per documento: la colonna vale quando tutti i
  riquadri sono in Scrittura (con la colonna del più stretto); accanto a una
  pagina stampata il motore resta impaginato e in Scrittura la carta si
  stringe col riquadro (`writingZoom`). Cambiare vista non è una modifica e
  non si salva nel file. Differenze dal prototipo: i margini della pagina
  Web sono quelli del motore, 18 punti per lato invece di 36 (la colonna di
  testo è la stessa, la carta è 36 punti più stretta), e in Scrittura lo zoom
  del testo non è ingrandito del 9%. Due patch della copia di WordCraft
  (`0006` e `0007`, in `vendor/wordcraft/UPSTREAM.md`) fanno della vista Web
  una colonna come la pagina: il testo gira intorno agli oggetti mobili,
  messi dalla cima del loro paragrafo e dentro la colonna, e una tabella più
  larga della colonna vi si stringe invece di restare tagliata.
