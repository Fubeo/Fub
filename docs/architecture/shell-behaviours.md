# Comportamenti della shell

> **Domanda:** che cosa fa la shell dello Scrittoio sopra le porte generiche,
> senza contratti propri: avvisi, menu, albero, linguette, avvisi nel foglio?
> **Fonti autorevoli:** `apps/client/src/desktop-shell.ts`,
> `apps/client/src/panels/`, `apps/client/src/state/`,
> `apps/client/src/ui/`, `apps/client/src/shells/scrittoio/`.
> **Contesto:** [Frontend e IPC](frontend-and-ipc.md#la-finestra-lo-scrittoio)
> descrive la finestra e le sue parti; questa pagina descrive ciò che la shell
> fa sopra di esse. Dove va il fuoco e quali tasti valgono fuori dal foglio
> sta in [Fuoco e tastiera nella shell](shell-focus.md). Nessuno di questi
> comportamenti ha una porta IPC propria.

## I comportamenti

Ciò che la shell fa sopra le porte generiche, senza contratti propri:

- **Il foglio stretto si legge da un attributo.** Il riquadro (`.pane`) e
  la colonna dell'editor (`.pane-editor`) non sono contenitori di query: in
  WebKitGTK ogni cambio di larghezza di un contenitore ricalcola lo stile di
  tutto ciò che contiene, e aprire la barra laterale sopra un foglio grande
  costava 20–30 ms. Un solo `ResizeObserver` (`ui/width-steps.ts`) scrive le
  soglie passate in `data-sotto` (larghezza minore o uguale) e `data-sopra`
  (maggiore o uguale), e le cambia solo quando se ne passa una. La pelle le
  legge come `:where(.pane-editor[data-sotto~="560px"]) .x`, che tiene la
  specificità della regola. `ui/width-steps.test.ts` controlla che ogni
  soglia dei fogli di stile sia nell'elenco e che non torni una domanda
  `@container pane` o `@container sheet`.
- **Le finestre si aprono dall'inizio.** Le superfici modali (il dialogo del
  kit, i dialoghi della shell, la palette, le preferenze) tengono il fuoco con
  `trapFocus` di `ui/a11y.ts`: il fuoco iniziale va dove deve andare senza far
  scorrere la superficie (`preventScroll`), anche quando quel comando sta in
  fondo a un corpo lungo e resta fuori vista. Il giro del Tab invece scorre, e
  alla chiusura il fuoco torna al comando che ha aperto la superficie. Le
  guardie sono `ui/a11y.test.ts`, `kit/dialog.test.ts` e la scena
  `dialog-long` del banco.
- **Ogni finestra di dialogo ha lo stesso ordine e la stessa corsa.** La via
  d'uscita (Annulla, Chiudi, «Tienila aperta») sta a sinistra e l'azione che
  conferma o distrugge all'estremo destro, qualunque ordine dia chi chiama:
  la regola è una, in `kit/dialog-order.ts`, e la spendono il dialogo del kit
  e la riga delle azioni della `.modale` (`ui/dialogs.ts`, la palette).
  L'entrata è una sola anche lei, quella della modale del prototipo «Fub, la
  cornice nuova» (`kit/dialog-motion.ts`): il velo sfuma in 140 ms, la scatola
  scende di 6 px e cresce da 0,975 in 220 ms; si esce sfumando in 140 ms. Col
  moto ridotto non si muove niente, né il velo né la scatola, come ogni
  superficie e come nel prototipo. Le guardie sono
  `kit/dialog.test.ts`, `ui/dialogs.test.ts` e `ui/motion.test.ts`.
- **Avvisi e campanella.** Sul computer la campanella (`#notify-button.status-notice`,
  `skin/notices.css`) raccoglie lavori in corso (con anello `.at-ring` determinato o
  rotella indeterminata `data-at="ind"`), puntino ambra `.at-dot` se il guardiano è
  spento e storico `.av-menu` (`#activity-button` resta sul telefono). I toast `.toast-f`
  stanno in alto a destra sotto la barra (`--ink-*`, al più tre visibili); quelli che
  aspettano una scelta (`.is-card`) restano finché non si sceglie o chiude e cedono
  per ultimi. Un'informazione esce da sola dopo cinque secondi, un guasto mai; col
  puntatore o il fuoco in un punto qualsiasi della pila nessun toast esce da solo,
  e usciti ripartono tutti da capo. `aria-live` è gentile per `info`, assertivo solo
  per i guasti. Un fatto
  di casa (`notify(…, { quiet: true })`: «Indice aggiornato: 22 file» alla fine
  dell'indice all'apertura del vault, `QUIET_JOBS` in `panels/activity.ts`) entra
  solo nello storico, senza toast, annuncio né numero, come nel simulatore. Un tasto,
  un nome o una riga dentro la frase è un pezzo tipizzato (`noticeCode`, `withCode`
  in `ui/notify.ts`), reso come `code` anche nello storico, mai HTML. Portano
  azioni e «Annulla» quando l'esito dichiara `outcome.undo` (cestinare più note
  insieme non ha un «Annulla» unico: tornano dal cestino una a una); il centro
  attività tiene lo storico dei lavori, ognuno col nome dato da chi lo chiede
  appena arriva `fub.transfer.queued` (senza nome: «Importazione o esportazione»,
  senza frasi d'avanzamento; gli altri usano la loro frase o entry point). L'ora
  è «adesso», «2 min fa», poi ora senza secondi (secondi nel suggerimento).
  Con un menu aperto la pila si fa da parte (`structure.css`) e torna alla chiusura.
  Un avviso di **stato** di una nota (salvataggio, bozza, cambio da fuori,
  conflitto) è uno per nota, col titolo, e si ritira a stato finito (resta nello
  storico); per cambio da fuori e conflitto compare a galla solo se la nota non
  si vede. Un avviso di **lettura** (zoom, dimensione del testo) riusa il suo
  `slot` senza entrare nello storico né nei non letti, restando annunciato allo
  screen reader. Un vault senza watcher lo dice in testa al centro (`.at-pin`) con «Riapri il
  vault», che salva il sospeso, chiude e riapre il vault nell'host.
- **«Annulla» accanto a un esito vale per quel gesto.** Manda `vault.undo` con
  `undoes`, i passi di `outcome.undo`: se intanto l'ultima operazione del vault
  è un'altra, anche una che stava finendo, o quella è già stata annullata,
  l'host rifiuta con `conflict` (`Host::invoke_undo_of`). Senza `undoes`, come dalla
  palette e dal tasto, `vault.undo` disfa l'ultima operazione.
- **Scrittura.** La barra di formato ha tre forme (`editor.toolbar`:
  `compatta`, `completa`, `nascosta`; `chrome.formatbar.visible` spento da
  un Fub di prima vale `nascosta` finché quella non c'è). La shell la mette
  su `#app[data-toolbar]` e, nascosta, `data-formatbar-off`; il comando
  `shell.toolbar.toggle` alterna `nascosta` e l'ultima forma visibile. Sul testo
  scelto compare la mini-barra, tranne con la barra `completa`;
  l'impostazione `editor.minibar` (`auto`, `always`, `menu`, `off`) dice se
  compare anche col tasto destro e su ogni selezione. Il «/» a inizio riga o
  dopo uno spazio apre nella nota il menu dei blocchi e dei comandi, filtrato
  da ciò che si scrive dopo (`editor.slash` lo spegne); con una selezione il
  menu «/» ha il suo campo. Entrambi passano per l'interfaccia della
  superficie testuale, mai per oggetti CodeMirror.
- **Menu delle modalità.** Sul computer il bottone `.mode-btn` nella testata
  del foglio (`panels/document-head.ts`), come nel prototipo, mostra la figura
  della modalità del riquadro e apre il menu delle modalità, uno solo
  (`state/mode-menu.ts`), col titolo «Modalità» e senza righe fra le voci;
  chiuso il menu, il fuoco torna al bottone. Sul telefono lo stesso bottone sta
  nella testata, prima di «…», alto un dito (`shells/scrittoio/mobile/mobile.css`).
  L'ordine è quello che la superficie dichiara, come nel simulatore: una nota dà
  Scrittura, Sorgente e Lettura; un disegno Visualizzazione, Modifica e Sorgente (i Blocchi sono
  confluiti in Scrittura: un id vecchio si riconosce da `SurfaceMode.formerIds`).
  La figura è la `icon` della `SurfaceMode` se `ui/icons.ts` la sa disegnare,
  sennò quella del ruolo (penna, codice, occhio). La scorciatoia è quella del
  comando che porta alla modalità, anche se la persona l'ha cambiata: il
  comando del ruolo per la prima modalità di quel ruolo, nessuna per le altre;
  `shell.mode.blocks` resta e porta anche lui a Scrittura. Il menu dà il fuoco al suo riquadro all'apertura e di
  nuovo alla scelta, perché chiudendosi rende il fuoco a chi l'aveva.
  Il bottone è alto 26 px come nel prototipo e la banda 32 px (24 px allo
  spazio più stretto, `--status-h` in `theme/scrittoio/measures.ts`): il
  bersaglio non scende mai sotto i 24 px.
- **Il salvataggio nella banda.** La voce `#status-saving` legge lo stesso
  stato della testata del foglio (`#save-state`), dalla stessa fonte:
  `DocumentSessions.saveSummary()` riassume i documenti aperti con lo stato
  più grave (conflitto, fallito, in corso, non salvato) e quanti lo hanno.
  Le parole sono quelle della testata («Non salvato», «Salvataggio fallito»),
  con «· N documenti» quando sono più d'uno; a riposo dice «Tutto salvato»,
  come il prototipo. Così un errore non si legge mai come «da salvare».
- **Le scorciatoie si leggono allo stesso modo.** Menu, riga dei
  suggerimenti, lanciatore e palette scrivono le scorciatoie dal
  catalogo `ui/spoken-keys.ts` (`readBinding`/`readKeys` in `ui/key-reading.ts`
  usa «↵», la riga dei suggerimenti «Invio»/«Enter»): «Ctrl O», «Ctrl Maiusc ↑»,
  «Canc». La forma col «+» (`displayBinding`) resta a Preferenze, tooltip e
  `aria-keyshortcuts`.
- **I suggerimenti.** Un elemento solo per tutta la finestra (`ui/tooltip.ts`).
  Un controllo lo chiede dal codice con `setTooltip`, o lo scrive nel DOM con
  `data-tip="Nome|Ctrl B"`, come fanno le barre d'ufficio e quelle fluttuanti:
  `mountDeclaredTooltips` legge il testo quando il puntatore o il fuoco ci
  arrivano, così un pulsante rifatto dice sempre il nome di quel momento.
- **Tasto destro negli editor.** Un solo ascoltatore sul riquadro
  (`panels/document.ts`) chiede alla superficie il suo `contextMenu(at)` e lo
  compone in `panels/editor-menu.ts` con le stesse sezioni, nello stesso
  ordine, in ogni editor: ciò che sta sotto il puntatore (prima le correzioni
  del correttore), gli appunti, «Formato», «Trasforma in» e «Inserisci»,
  «Comandi» (i comandi del registro dichiarati per il «/») con le voci dei
  plugin per la nota o il file, e le utilità. Al primo livello stanno al più
  dodici voci, il resto scende in «Altro». Un id d'azione o di comando prende
  nome, icona, stato e accordo da chi lo dichiara, e senza dichiarazione non
  si vede. Il menu si apre senza IPC; Maiusc+tasto destro e un evento già
  gestito (la griglia delle tabelle, il disegno) lasciano passare il menu del
  sistema o quello proprio; il tasto Menu e Maiusc+F10 lo aprono sotto il
  cursore. Sui collegamenti una scheda al passaggio mostra
  la destinazione (`render_embed`) con apri, di fianco e nuova linguetta; un
  collegamento irrisolto offre «Crea». La scheda è l'anteprima del
  prototipo «Fub, la cornice nuova» (`.hovercard`): un foglio largo 340 px
  col carattere della lettura, il titolo della nota in grassetto e una
  sfumatura in fondo quando la nota continua; la cartella e i tre gesti
  restano nel carattere dell'interfaccia. In Live, col cursore in un
  collegamento, Maiusc+Alt+Invio apre la scheda col fuoco sulla prima azione;
  Esc riporta il fuoco nel testo.
- **Piano prima di applicare.** La palette esegue in un passo un comando che
  non scrive, o che scrive un documento solo ed è reversibile
  (`scope.reach = document`: `note.create`, `note.daily`, le note da un
  modello o da un tipo). Chi scrive oltre un documento, o non si annulla,
  passa prima da «Anteprima…» (`dry_run`) e poi «Applica»
  (`needsPlan` in `apps/client/src/ui/palette.ts`). Il pulsante del modulo
  dice l'azione: «Crea» per i comandi che creano un file, una cartella o una
  nota (`createsSomething` in `ui/commands.ts`: il record `command-spec`
  0.2.0 non porta un verbo), «Esegui» per gli altri (`confirmLabel`). Una casella
  facoltativa nasce né sì né no e decide il comando; spenta a mano vale «no».
  Un comando con un modulo proprio salta il modulo generico: «Nuova cartella»
  (`folder.create`) apre il campo del nome nell'albero, e Invio la crea in un passo.
- **Cerca.** Il cassetto espone le opzioni che la porta regge (maiuscole,
  regex, tolleranza, parola intera) e «Sostituisci nel vault»: prima il piano
  (`vault.replace` in `dry_run`), poi «Applica». La sostituzione è letterale e
  sensibile alle maiuscole, solo sulle note dei risultati; il piano nomina
  quelle che non si leggono. Fermata a metà, dice quali ha già cambiato e si
  annulla. Una ricerca si salva come segnalibro.
- **Segnalibri.** Ogni modifica (`editBookmarks` in `state/bookmarks.ts`)
  rilegge l'elenco dal disco, lo ritocca e lo riscrive, una alla volta e per il
  vault in cui è stata chiesta. Un elenco non letto, rotto o di una versione
  futura non si copre mai: la modifica non passa, chi l'ha chiesta lo dice, e
  il pannello offre «Riprova» per una lettura fallita. «Salvato» si dice solo
  quando la scrittura è arrivata. L'import da Obsidian è una scrittura sola.
  Un gesto che aspetta un nome o una conferma vale per il vault in cui è
  cominciato (`stillInVault`): se intanto se ne è aperto un altro non si scrive
  in nessuno dei due, e lo si dice. Lo stesso l'import da Obsidian, che si ferma
  dov'è arrivato (segnalibri, frammenti CSS, workspace) e lo dice una volta.
  Una nota o un file rinominato o spostato è seguito dal suo segnalibro e dalle
  schede salvate in un segnalibro (`renameInBookmarks`); il titolo cambia solo
  finché è ancora quello automatico. Una rinomina la cui scrittura fallisce
  aspetta la prossima modifica o lettura dell'elenco. Il segnalibro di una
  cartella non segue.
- **Workspace.** L'elenco (`state/workspaces.ts`) segue la regola dei
  segnalibri: ogni modifica rilegge il disco, in fila (`inStateTurn` in
  `state/store.ts`), e quello che ha scritto un'altra finestra resta. «Salvato»
  si dice solo a scrittura arrivata. Una rinomina di file che non è riuscita a
  entrare nell'elenco aspetta la prossima lettura.
- **Stato di vista.** `readState` e `writeState` (`state/store.ts`) nominano il
  vault dell'istante in cui si chiede, e la coda coalesce per vault e chiave: un
  cambio di vault nel mezzo non sposta niente nell'altro. Chi riscrive un elenco
  della persona usa `readStateStrict`, che distingue «non letto» da «non c'è», e
  `writeStateStrict`, che rende l'esito. Cartelle aperte, ordine, spazio, penne
  salvate e disposizione passano da `VaultMemory`: di un vault non si scrive
  niente finché non si è letto il suo valore. Un gesto fatto intanto si unisce a
  ciò che si legge e va nel suo vault; dopo una lettura fallita la fa riprovare.
  Un gesto sull'albero del vault di prima, ancora disegnato mentre il nuovo si
  legge, non vale per nessuno dei due: né lo stato di vista, né
  l'organizzazione, né un file spostato, rinominato o cestinato. Così un gesto che
  finisce quando il vault è un altro (`treeGestureHolds`): il comando non ancora
  partito non parte. Riaprendo un vault con una scrittura ancora
  senza risposta si parte dal valore di quella, senza aspettarla; e una lettura
  arrivata da una permanenza passata non copre ciò che si è scritto dopo.
  La disposizione no: prima della lettura i riquadri sono ancora del vault di
  prima, e dopo una lettura fallita quella sul disco resta com'è fino alla
  riapertura. Anche recenti e ricerche (`state/recent.ts`) sono di un vault: una
  cronologia non letta non si copre, si dice una volta, e la cosa da ricordare dopo
  riprova; a memoria spenta si cancella anche ciò che non si è potuto leggere.
  Una cancellazione che il disco rifiuta si dice come tale, mai «cancellate».
  Finché non si è letto l'interruttore di **quel** vault non si scrive e non si
  cancella niente. I comandi recenti e preferiti (`state/command-memory.ts`) sono anch'essi di un vault.
- **Lasciare un vault, chiudere la finestra.** `flushViewState`
  (`state/flush-view.ts`) scrive punti di lettura, pagine lette, margine e
  l'ultimo pezzo di una registrazione, che ferma; `settleStateWrites` aspetta le
  scritture di stato del vault; ciascuno al più `LEAVE_WAIT_MS`. Se l'host tace il vault si lascia lo stesso e un avviso dice
  che cosa può non essere salvato; la finestra si rifiuta di chiudersi una volta,
  con l'avviso, e la chiusura dopo passa. L'avviso vale per le scritture di cui
  parla: se dopo se ne fermano altre, la finestra lo ridice.
- **Scrivania.** Il riquadro vuoto offre nota nuova, nota del giorno, da
  modello (solo se il comando è nel registro), recenti, bozze da recuperare e
  «Da sistemare» (una riga per nota con collegamenti rotti, da
  `vault_health`; se la query fallisce il gruppo manca).
- **Albero.** Ctrl/Cmd-clic e Ctrl-Spazio aggiungono o tolgono una nota dalla
  scelta, Maiusc-clic sceglie l'intervallo fra le note visibili, Esc la
  azzera. Una barra sopra l'albero dice quante sono e offre «Sposta in…»,
  «Sposta nel cestino» e «Deseleziona»; il tasto destro su una nota scelta
  apre lo stesso menu, con «Copia» e «In una cartella nuova». La scelta è solo
  su ciò che l'albero mostra, e ciò che esce dal DOM esce dalla scelta.
  Aprire o chiudere una cartella rifà solo il suo sottoalbero, e si muove
  solo ciò che si vede (`panels/explorer-view.ts`, `explorer-motion.ts`).
- **Binario.** Riordino e nascondimento sono `chrome.rail.order` e
  `chrome.rail.hidden`. Le icone si riordinano trascinandole (la metà alta
  di quella sotto il puntatore mette prima, la bassa dopo, e il tratto
  d'accento dell'albero segna dove), con Alt+↑ e Alt+↓ o dal menu: tutte e
  tre le strade scrivono lo stesso ordine, e se la scrittura fallisce torna
  quello di prima con un avviso (`panels/rail.ts`); la voce «Ripristina ordine e icone predefiniti» li
  riporta a `[]`. Le icone vanno a gruppi separati da un filo
  (`.rail-sep`, `panels/rail.ts`): Note, Cerca e le view principali sono la
  navigazione; le view della barra sinistra fanno gruppo per decina del loro
  `ViewSpec::order` (archivio 0–9, sincronizzazione e pubblicazione 20–29). Il
  filo nasce solo fra due icone visibili di gruppo diverso, quindi segue
  l'ordine e le icone nascoste scelte dalla persona. Il clic su Cerca o su Note fa la strada della loro
  scorciatoia (`enterPanel` in `panels/sidebar.ts`): la barra si apre e il
  fuoco entra nel campo della ricerca, col testo già scritto selezionato, o
  nell'albero; un secondo clic sull'icona del pannello davanti chiude la
  barra. Sul telefono la barra è un foglio dal basso e il fuoco resta alla
  sua maniglia, perché un campo col fuoco alzerebbe la tastiera.
- **Descrizioni dei comandi.** Una descrizione può segnare un termine con
  `**grassetto**` o una sintassi fra apici inversi: l'anteprima della palette
  e il menu «/» la mostrano come grassetto e codice, e il lettore di schermo
  sente le parole senza i segni (`ui/prose.ts`). Sono nodi di testo,
  mai HTML, anche per la descrizione di un plugin di terzi.
- **Grafo.** La tela ha i comandi di zoom e «Inquadra tutto»; la legenda è un
  insieme di interruttori di visibilità per gruppo, che si compone con la
  maschera della linea del tempo. Galleggia sulla tela in basso a sinistra,
  sopra di lei come la barra (`z-index`), col suo anello del fuoco.
- **Una view principale per finestra.** Rail, palette, menu Vista e
  `OpenView` aprono una view principale (il grafo) una volta sola: se è già
  in un riquadro il fuoco va lì, anche dopo una nota aperta dal grafo nel
  riquadro accanto (`openViewIn` in `state/layout.ts`). Indietro, Avanti e
  «Riapri la scheda chiusa» seguono la stessa regola: se la view che
  rimetterebbero nel riquadro sta già in un altro, il fuoco va lì (`goBack`,
  `goForward`, `reopenClosedTab`, con lo stesso `paneHolding`). Lo specchio
  di un riquadro collegato resta. Un layout salvato con due grafi dalle versioni di
  prima si rilegge col solo primo, e le altre schede restano (`parseLayout`).
- **Linguette.** Rilasciata sul corpo di un foglio, una linguetta si
  divide (quattro bordi) o si sposta in coda al riquadro (centro);
  `splitWithTab` in `state/layout.ts` è la regola pura. Fuori dalla finestra
  una linguetta di nota diventa finestra, solo con
  `platformSupports("multipleWindows")` e dove il motore consegna `dragend`
  fuori finestra. Ogni gesto ha il suo comando nel menu della linguetta.
  Una linguetta non scende sotto `--tab-min` (132 px, una decina di lettere
  oltre figura e chiusura): quelle che non ci stanno scorrono sotto il «+»,
  che si ferma accanto all'elenco e resta sempre a vista, e l'elenco in
  fondo alla striscia le nomina tutte. Il tasto centrale chiude la scheda,
  sulla linguetta come sulla ×, e non la attiva; gli altri tasti che non sono
  il sinistro non fanno niente (`ui/primary-clicks.ts`, lo stesso aiuto
  dell'albero: WebKitGTK manda un `click` anche dopo il centrale). Il secondo
  clic di un doppio clic vale solo sul controllo del primo: la vicina che
  scorre sotto la × appena premuta non si attiva, e il «+» non crea una nota.
  Chiudere un riquadro chiude le sue schede, e Ctrl+Maiusc+T le riapre nel
  riquadro col fuoco, prima quella che si guardava; il testo non salvato va
  sul disco prima che la sessione si chiuda, o si chiede. Un nome troppo lungo si taglia alla
  fine; se due nomi della striscia cominciano uguali (le note del diario,
  due omonime con la cartella in coda) la vista lo divide in testa e coda
  (`panels/tab-names.ts`) e a cedere con l'ellissi è la testa, così resta a
  vista la parte che li distingue. Il nome intero resta nel nome accessibile
  e nel suggerimento.
  Una linguetta lasciata su un'altra, nello stesso riquadro o in un altro,
  cade dal lato scelto: la metà sinistra la mette prima, la destra dopo, e
  mentre si trascina un tratto d'accento dritto di 2 px, quello dell'albero,
  segna il posto; dove non cambierebbe niente il tratto non c'è
  (`panels/tab-drag.ts`).
  Chiusa, aperta o spostata una linguetta, le altre (e il «+») scorrono dal
  posto di prima a quello nuovo in un passo solo: la misura è già quella
  finale dal primo fotogramma e si muove solo una trasformazione; col moto
  ridotto il passo è uno scatto unico (`shells/scrittoio/sheets/tab-strip.ts`).
  Le prime schede di un foglio nuovo arrivano col foglio, e lì non scorre
  niente.
- **Salta a ciò che vedi (`Alt+J`).** `shell.jump` mostra etichette sui controlli
  visibili (`shells/scrittoio/jump/jump.ts`); su Mac nei campi resta a Opzione.
- **Doppio clic nei pannelli.** In ogni albero dichiarativo (le view dei
  pannelli) il secondo clic di un doppio clic vale solo sulla voce del primo,
  con la stessa azione (`guardClickRuns` in `ui/node.ts`): la voce che
  scorre sotto il puntatore quando il primo clic apre una nota e il pannello
  si ridisegna non si apre, e la seconda pressione non sposta il fuoco, che
  resta nell'editor della nota aperta. Il clic da tastiera non cambia.
- **Cassetti sopra i fogli.** Sotto i 960 px l'albero, e sotto i 1200
  l'ispettore, sono cassetti col velo (`desktop-shell.ts`), e il velo è
  modale: la tastiera non arriva a ciò che copre. Scegliere un documento
  dall'albero (clic, Invio, «Apri») chiude il cassetto subito, con lo stesso
  moto di Esc e del clic sul velo, e il fuoco va al documento aperto invece di
  tornare al bottone che aveva aperto il cassetto (`dismissSidePanel` in
  `ui/side-panels.ts`). Qualunque fuoco che entra sotto il velo (l'editor
  raggiunto da una voce dello schema o da un collegamento dell'ispettore, il
  Tab che esce dal cassetto) chiude il cassetto prima che arrivi una battuta,
  e resta dove è andato. Il fuoco sulla rail, sulla barra, in un menu o in un
  dialogo, che stanno sopra il velo, lo lascia aperto. I pannelli che vivono
  dentro la barra laterale (segnalibri, workspace) si mostrano con
  `showInSidePanel` e `toggleInSidePanel` di `ui/side-panels.ts`: mostrarli
  apre anche la barra, e «Mostra o nascondi» li nasconde solo quando si
  vedono davvero, non quando la barra è un cassetto chiuso.
- **Voci che la shell non regge.** Una voce che la shell attiva non può
  eseguire non si offre (`platformSupports`): sul telefono il menu
  dell'albero non ha «Apri in una nuova finestra» (`multipleWindows`) né
  «Mostra nella cartella del sistema» (`fileManager`), e l'avviso del PDF
  salvato offre solo «Apri».
- **Aperture decise dalla shell.** Le aperture vanno in fila e vince l'ultima
  chiesta. La prima nota di un vault senza schede e la nota d'avvio
  (`files.startup`) la shell le decide da sola, prima di un'attesa
  sull'host: passano a `openDocument` il segno `openingsSoFar()` preso alla
  decisione (`unlessOpenedSince`), e se intanto è stata chiesta un'altra
  apertura non partono e non toccano schede, riquadro, contesto né fuoco.
  Mentre l'editor di un'apertura si carica, linguetta e percorso in testa
  sono già del documento chiesto (`show` ridisegna la testata appena cambia
  scheda).
- **Menu contestuale estendibile.** Le view sulla superficie `context_menu`
  (`ui/context-views.ts`) si aggiungono in coda al menu di una nota, di una
  cartella o di un file dell'albero. Il bersaglio del clic non è nel contesto
  di sessione: viaggia nei `params` di `render_view` e `view_action`, e la
  shell manda solo le chiavi che la view dichiara fra i propri `ParamSpec`
  (`target`, l'id cliccato; `target_kind`, `note`, `folder` o `file`). Dall'albero
  restituito si prendono i `button` e i `list_item` con un'azione, al più
  quattro view e otto voci per view, con trecento millisecondi per rispondere:
  una view che sbaglia o tarda non compare e il menu resta quello della shell.
- **Ricerca nel menu dell'applicazione.** «Cerca» è il sesto menu del
  marchio (`ui/app-menu-search.ts`): un campo con elenco che filtra, senza
  accenti né maiuscole, le voci di tutti gli altri menu, ciascuna col nome del
  suo menu e la sua scorciatoia. Non ha un elenco proprio: legge quelli dei
  menu.
- **La barra in alto e il menu di Fub** (`frame/brand-menu.ts`, `ui/app-menu.ts`).
  Sul computer la barra (`#topbar`, alta `--titlebar-h`) tiene il chip del vault
  e le frecce della cronologia a sinistra (senza pillola centrale né menubar
  orizzontale); il marchio `#brand-menu` sta in cima al binario (`#rail`) e al
  clic o al tasto `Alt` apre un menu unico con le voci rapide (Nuova nota,
  Nuovo disegno, Cerca o esegui, Apri il grafo, Impostazioni, Aiuto) seguite
  dai cinque sottomenu (`appSubmenus`: File, Modifica, Vista, Vai, Strumenti).
  Sul telefono il marchio e la pillola restano quelli della cornice mobile.
- **Il menu del vault** (`frame/vault-chip.ts`). Senza un vault il chip apre
  subito la scelta di una cartella. Con un vault aperto apre, nell'ordine del
  simulatore: i vault conosciuti (preferiti in testa, al più otto, quello
  aperto spuntato, la cartella a destra); «Nuovo spazio…» e «Apri
  vault…»; «Rinomina il vault…», importa ed esporta, copia completa e
  ripristino; «Chiudi il vault». La rinomina scrive solo il nome nel registro
  dei vault (`set_vault_look`, l'icona resta), il nome vuoto è quello della
  cartella, e l'avviso offre «Annulla». La chiusura (`VaultSession.close`)
  scrive prima ciò che è in sospeso, tiene fermi gli editor finché la pagina
  non se ne va, e non chiude niente se qualcosa resta;
  poi lascia un segno in `sessionStorage`, chiude il vault nell'host e
  ricarica la finestra, che grazie al segno salta il vault iniziale e mostra
  il benvenuto. Il segno vale per questa sessione: al prossimo avvio l'host
  riapre l'ultimo vault, come sempre.
- **Menu che si chiudono da soli** (`ui/menu-dismiss.ts`). Un menu contestuale
  o a tendina si chiude alla pressione fuori di lui, ascoltata in cattura, così
  lo chiude anche un clic su chi lo ferma (la freccia di una cartella); una
  pressione fuori rilasciata dentro non lo chiude, e il pulsante che l'ha
  aperto lo richiude col suo clic. Una scorciatoia che esegue un comando
  (Ctrl+N, Ctrl+W, Ctrl+Z fuori dal foglio) chiude il menu prima di agire
  (`ui/keyboard.ts`); un accordo che nessuno prende lo lascia aperto.
- **La campanella della barra.** Sul computer la campanella (`.status-notice`)
  apre un pannello unico con i lavori in corso in cima, poi gli avvisi e la riga
  dell'osservatore del vault quando non è attivo (`--dock-right`, misurato da
  `ui/notify.ts` e riletto quando la finestra cambia larghezza); dove la
  finestra non basta si ferma al margine.
- **Un nome per il lanciatore.** Il comando che apre lo spazio comandi si chiama
  «Cerca o esegui un comando»; il suo modo dei comandi si chiama «Esegui un
  comando», nel comando, nel menu Modifica e nel segnaposto.
- **Il lanciatore se ne va di colpo quando apre.** Chiudendosi per aprire una
  nota, un titolo o una nota nuova, il lanciatore sparisce senza dissolvenza
  (`leave` in `shells/scrittoio/launcher/launcher.ts`): l'immagine d'uscita
  copiava scheda e velo e ne misurava il layout prima dell'apertura (6–8 ms
  nell'app Debian), e i suoi 140 ms (`DURATION.swap`; il simulatore ne usa
  120) andavano in pari col documento nuovo.
  Il simulatore sfuma anche qui; il manutentore ha chiesto di togliere le
  animazioni del cambio. Esc, il velo e i comandi tengono la dissolvenza
  (`launcher-focus.test.ts`).
- **Cartelle che si aprono sostando.** Trascinando una nota, o file portati
  da fuori (`wireOutsideDrops` di `panels/explorer-drag.ts`), una cartella
  chiusa si apre dopo 700 ms sopra di lei (`scheduleHoverOpen` in
  `panels/explorer-hover.ts`); il timer è uno solo, e passare oltre, lasciare o
  finire il trascinamento lo azzera.
- **Rinomina nell'albero.** Un nome rifiutato (non valido, già in uso, errore
  del kernel) riapre il campo con ciò che è stato scritto e la frase accanto,
  `role="alert"`, che sparisce alla prima battuta; il toast non serve. Dopo
  Invio, Esc o un clic su qualcosa che non prende il fuoco, il fuoco resta
  sulla voce e la segue al nome nuovo quando l'albero la ridisegna; un clic su
  un controllo lo lascia a quel controllo.
- **Ricerca e colonna delle impostazioni.** Come nel simulatore, la ricerca
  sta in cima alla colonna (`panels/settings-ricerca.ts`) e cerca sempre in
  tutte le pagine; la crocetta e Esc la azzerano. In fondo alla colonna,
  «Solo modificate» è un interruttore, non una pagina: col numero delle voci
  cambiate su tutte le pagine, acceso mostra solo quelle. Il primo gruppo si
  chiama «Tema · nome del tema»; il nome arriva dopo la pagina, che non lo
  aspetta. La testata di ogni pagina ha «Ripristina gruppo» quando qualcosa è
  cambiato (`panels/settings-page-reset.ts`): riporta ai valori di serie
  senza chiedere conferma e offre «Annulla» nell'avviso, che rimette solo le
  voci rimaste di serie; una scrittura fallita non ferma le altre, e un
  «Annulla» non riuscito offre «Riprova». Le Scorciatoie hanno il loro filtro sotto la
  testata, e lì Mod+F porta a lui. Non c'è più l'indice «In questa pagina».
  La guida `.sel-glide.settings-tab-glide` (`createGlider`, molla `soft`)
  scivola sulla pagina corrente, con la tacca che si allunga mentre corre
  (`bar`); durante una ricerca si spegne, col moto ridotto salta, e a finestra
  stretta, con le pagine in fila, non c'è. Una scelta breve è il pozzetto
  `.segm` col suo foglietto (`panels/settings-segm.ts`).
- **Avvisi dentro il foglio.** Sotto il banner del conflitto (`drawNotices` in
  `panels/document.ts`) il foglio tiene una riga per avviso: errore di
  salvataggio con «Riprova» (`shell.doc.save`) e «Dettagli» (frase per specie,
  dettaglio tecnico nella finestra e nel registro, `panels/document-save-notice.ts`;
  nessun toast se la nota è a schermo), sola lettura durante una cancellazione
  in volo, bozza ritrovata, nota cambiata o riscritta su disco con buffer
  sporco, nota ricaricata e modalità limitata dei componenti del vault. Quelli
  derivati dalla sessione durano quanto il suo stato; gli altri vivono in
  `state/sheet-notices.ts` finché non si chiudono, e un salvataggio riuscito
  toglie «cambiato su disco» e, a buffer pulito, la bozza ritrovata. Una nota
  rimossa chiude la sua linguetta in ogni riquadro: solo `Origin.actor = watcher`
  è «da fuori» e lascia l'avviso nel riquadro (con «Ricrea» se c'era testo non
  salvato: riuscito, toglie la bozza e l'avviso da ogni riquadro; se il file è
  rinato chiede prima, vedi [`document-model.md`](document-model.md)); cestino,
  spostamento o comando chiesti in Fub mostrano solo l'avviso del gesto (con
  «Annulla» se offerto, o toast «Ricrea» senza «da fuori»); una rinomina o
  spostamento aggiorna la linguetta senza avviso.
- **Preferenze della cornice.** `applyChromePrefs` (`state/chrome-prefs.ts`, da
  `desktop-shell.ts`) imposta `data-tabs` (`chrome.tabs`) e `data-keys`
  (`chrome.keys`) su `:root`, `data-status-off` su `#app`, espone `paneMax()`
  (`chrome.panes.max`, `2–8`, di serie `4`) ed emette `fub:chrome-prefs` al
  cambio; valori invalidi tornano al predefinito senza riscrivere il file.
- **Fogli affiancati.** `canSplit` (`state/layout-limits.ts`) limita `split` a `paneMax()` con avviso `finestra.panes.max_reached` (disposizioni salvate più grandi restano intere, D7); `swapPanes`/`movePane` (`state/layout-moves.ts`) scambiano o spostano un riquadro; `createPaneBar` (`panels/pane-bar.ts`) disegna la barra sul bordo destro (`data-pane-bar-host`).
- **Linguetta della shell.** `Tab` ammette `{ k: "shell", shell }` (`state/shell-tabs.ts`, id `^[a-z][a-z0-9.-]{0,63}$`, singola per finestra): esclusa da `persistableLayout`, workspace e segnalibri; id ignoti chiudono la scheda con avviso. Le Impostazioni (`panels/settings-tab.ts`) sono così, anche sul telefono: `#open-settings` e Ctrl+, le aprono o le portano davanti dove già sono, e senza una finestra modale le scorciatoie valgono anche lì (Ctrl+N crea una nota, Ctrl+W chiude solo loro). Il testo non salvato di un campo: [`setting-values.md`](setting-values.md#il-testo-non-salvato).
- **Binario.** `#rail` (largo `--rail-w`, bersagli `--rail-target`, piede `--chrome-btn`) muove `.sel-glide.rail-glide` (`createGlider`) sulla vista attiva e raccoglie in `.rail-overflow` («Viste del binario») le icone che eccedono l'altezza senza toccare `chrome.rail.hidden`.
