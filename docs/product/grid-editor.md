# La griglia dei fogli di calcolo

> **Per chi:** chi apre una cartella di Excel in Fub.
> **Risultato:** sapere come si muove la griglia, come arrivano i valori e
> quali preferenze cambiano i suoi segni.

La griglia mostra intestazioni, celle e selezione rettangolare in una viewport
virtualizzata. Supporta tastiera, schede dei fogli, formula bar e copia TSV
(celle multilinea fra virgolette, come in Excel). Tab e Maiusc+Tab percorrono
le celle visibili; raggiunti i due estremi, lasciano la griglia e proseguono
verso gli altri controlli della shell. Nessuna battuta attraversa IPC.

Come nel simulatore, il foglio ha due **modalità**, scelte dal selettore della
testata del foglio: **Modifica**, quella con cui si apre, e
**Visualizzazione** («Si guarda, si seleziona, si copia: niente cambia»). In
Visualizzazione la griglia è la stessa, in sola lettura: si scelgono celle, si
copia, si cerca e si va a un riferimento, ma un tasto, un doppio clic, Taglia
o Incolla, le scorciatoie dei comandi, Annulla e la barra della formula non
cambiano niente e un avviso che passa dice di passare a Modifica, al più una
volta ogni 1,6 secondi anche premendo più tasti. Al posto dei comandi della
barra c'è una riga col gufo («Visualizzazione: il foglio com'è…»), come il
vassoio quieto del simulatore (nel vassoio è la sua riga `.of-say`). Il foglio
porta il modo sulla radice (`data-mode="visualizzazione"`), dove la formula si
legge in grigio e il puntatore è la freccia, non la croce delle celle. La cella
aperta si conferma prima di entrare in Visualizzazione. Ctrl+E non passa dall'una all'altra, come
nel simulatore, che non dà al foglio una scorciatoia: si cambia dal selettore, e
il menu non mostra «Ctrl E». La scelta vale per quel foglio in quel riquadro,
finché il riquadro resta aperto, e non si salva (`modePerDocument`): ogni altro
foglio, lo stesso in un altro riquadro e lo stesso dopo un riavvio si aprono in
Modifica, come nel simulatore; una scheda della lavagna ha soltanto Modifica. La sola lettura del vault resta anche tornando in
Modifica: le due cause si sommano (`apps/client/src/editors/core/grid-mount.ts`).

La banda di stato dice il modo della cella: «Pronto», «Inserisci», «Modifica»
e «Punta» mentre si sceglie un riferimento dentro una formula, con le frecce o
col puntatore. La riga dei suggerimenti, col fuoco nel foglio, dice i tasti
che il foglio esegue in quel momento, come `xlsxHints` del simulatore: in
Visualizzazione Ctrl+F e Ctrl+rotella, che lì ingrandisce soltanto ciò che si
vede, fino al ritorno in Modifica; a cella chiusa F2, «=», Alt+= e
Ctrl+F; nella cella aperta Invio, Tab ed Esc; in una formula F4, Invio ed Esc
(`apps/client/src/editors/grid/suggerimenti.ts`). Si aggiornano al cambio di
modo, all'apertura e chiusura della cella e quando il testo comincia o smette
di cominciare con «=», mai a ogni tasto.

Inserire o eliminare righe e colonne intere (dal menu delle intestazioni o
dalla barra) lascia la griglia dov'era, e così il loro annulla: la selezione
diventa la riga o la colonna intera che il motore restituisce, ma la vista non
corre all'altro capo (fino a `XFD` o all'ultima riga). Una riga intera fuori
vista si porta in vista solo in verticale, una colonna solo in orizzontale
(`_adoptSelection` in `apps/client/src/editors/grid/engine-commands.ts`).

Ctrl+frecce salta al bordo dei dati e Ctrl+Fine va all'ultima riga e colonna
con dati, anche nelle righe che la griglia non ha ancora letto: lì risponde il
motore, che ha il foglio intero (`_jump` e `_lastCell` in
`apps/client/src/editors/grid/engine-selection.ts`). Fra celle già lette la
griglia salta da sé, senza chiedere.

La risposta di un comando mette la sua selezione solo se nel frattempo non ci si
è spostati: dopo una freccia, un clic, Trova o un salto che aspetta ancora il
motore, i valori entrano e la selezione resta di chi si è mosso. Fa eccezione
una selezione su un altro foglio (Inserisci foglio, un annulla che ci torna),
che vale sempre (`_moves` in `apps/client/src/editors/grid/engine.ts`).

Ciò che si preme mentre un salto aspetta il motore è della cella dove il salto
arriva, come in Excel: testo, Canc, F2, Invio, Tab, frecce, copia, taglia,
incolla e i comandi del vassoio, del menu e della tavolozza si tengono in ordine
e si rifanno all'arrivo, anche se il motore rifiuta (allora dalla cella dove la
griglia arriva da sé). Si rifanno uno alla volta, ciascuno quando la griglia è
pronta: la formula di prima provata, la cella attiva letta, la cartella riaperta
dopo un salvataggio, la parola composta finita. Fino all'ultimo ciò che si preme
va in fondo alla coda, e in una cella che la coda ha aperto copia, taglia e
incolla valgono per il suo testo. Finché la coda gira il fuoco resta al foglio, e
chi intanto scrive in un altro campo non lo perde. Una formula che non si legge
resta aperta; ciò che si è premuto dopo si lascia e un avviso lo dice, come
quando la cartella non si riapre. L'incolla porta gli appunti di quando lo si
è premuto, e una composizione (accenti, IME) si scrive in un campo fuori vista e
arriva intera. Un clic, la casella del nome, Trova ed Esc annullano il salto e
ciò che non si è ancora rifatto. Il cancello è uno, `_afterLeap` in
`apps/client/src/editors/grid/engine-leap.ts`, e la coda è `_pump`; ogni metodo
pubblico della griglia dice se aspetta, annulla o non c'entra
(`engine.leap-gate.test.ts`).

Dalla stessa porta e dalla stessa coda passa ciò che si fa mentre una formula
confermata (Invio, Tab, ✓) si prova: va dove andrebbe se la risposta fosse stata
immediata, e il fuoco lascia il suo campo, così nessun tasto né l'incolla la
tocca. Per chi scrive quella formula è già nel foglio: quindi un clic, un
trascinamento, un tocco, Trova, la casella del nome, la barra della formula e la
linguetta di un altro foglio non annullano, aspettano il loro turno
(`_elsewhere`), e prima chiudono la cella che la coda ha lasciato aperta. Una
pressione tenuta si rifà sulla cella che c'era sotto, e continua dal vivo se il
puntatore è ancora giù (`_holdPress`). Il menu del tasto destro si apre al suo
turno, sulla scelta già fatta (`_holdMenu`); se intanto si è fatto altro resta la
sola scelta. Anche Esc e ✗ sono in coda: tolgono la cella aperta dopo, non la
formula già confermata. Se la formula non entra (non si legge, la cella non si
scrive più) resta aperta col suo testo: il resto cade, e nessun menu si apre. Il
fuoco torna alla formula se la si era confermata da lì; chi l'aveva lasciata
senza Invio non se lo vede riprendere (`left`, `_leaveLeap`), salvo che sia
passato alle celle. Se ci passa dopo, ciò che batte è della formula aperta e non
apre un'altra cella; Tab, Ctrl+Fine e gli altri accordi passano (`_keyToOpenCell`). L'avviso che qualcosa non è entrato viene solo se è caduto un gesto che
scrive o cambia il foglio, non per Esc, un clic o uno spostamento (`moves`).

Finché una formula si prova, lei e ciò che le sta dietro sono **testo tenuto**;
appena scritta è una **scrittura in viaggio**, finché l'host non risponde
(`holding()` e `inFlight()` del motore, mai tutte e due per la stessa cosa). Un
valore già nel giornale non è né l'uno né l'altra. Chi salva a mano o chiude
aspetta tutte e due; se il testo non è entrato (la formula rifiutata, la cartella
che non si riapre) o se per dieci secondi (`HELD_WAIT`) la coda non fa un passo,
`commitPending` rifiuta; nell'ultimo caso il testo resta tenuto e si scrive
quando il foglio risponde. Anche una formula lasciata senza Invio, perché si
chiude, il fuoco va altrove, si clicca o si apre un'altra cella, si cambia foglio
o si dà un comando, si prova prima di scriverla (`_triedFirst`), e il gesto aspetta: se non si legge
resta aperta col suo testo, nella cella o nella barra, e chi chiude lo legge
nell'avviso, con Esc per lasciarla. Annulla e Ripeti della barra sono comandi
come gli altri (`_closesFirst`): il testo aperto entra, Annulla lo toglie e
Ripeti lo riporta; nel campo Ctrl+Z annulla le battute. Se una scrittura data
prima di loro è rifiutata il passo non si fa (`_undoAfter`): ne toglierebbe uno più
vecchio, e l'avviso resta col testo. Chi scrive nella barra può scorrere il foglio,
col dito o con la barra di scorrimento, senza confermare; chi scrive nella cella,
con la rotella o con la barra di scorrimento. Una sola lettura decisa
dalla shell aspetta che il testo aperto sia entrato; ciò che non può entrare lo
ridice l'avviso. Gli id di righe e colonne sono la loro
posizione, e dove va una cella dopo un comando lo sa soltanto il motore: il testo
non entra mai in una cella diversa da quella vista (`engine-moves.ts`). Finché un
comando che può spostare celle non ha risposto, ciò che si batte aspetta nella
stessa coda e si scrive sul foglio nuovo; non fanno aspettare soltanto i comandi
di `STILL_COMMANDS` (valori e formati), e uno sconosciuto fa aspettare. Ogni
scrittura porta la disposizione che si vedeva (`SheetLayout`: i byte e i comandi
fino all'ultimo che può spostare). Se la cartella ne ha un'altra (righe inserite
da un altro riquadro, un file cambiato da fuori in cui si vede qualcosa di
diverso) il foglio non cambia: la cella aperta si chiude, e l'avviso riporta il
testo, che va anche negli appunti. Annulla e Ripeti possono
disfare qualunque comando: anche dopo di loro ciò che si batte aspetta, e se il
passo va oltre un salvataggio il foglio conta come spostato. Un host che tace invece non ferma la
seconda chiusura ([Quando la pagina se ne
va](../architecture/page-leaving.md)). La
Visualizzazione entra in coda anche lei (`afterHeld`): ciò che si è premuto
prima si scrive, ciò che si preme dopo è rifiutato; se una formula è rifiutata il
foglio resta in Modifica, con la cella aperta, e lo dice alla shell (`kept` di
`setMode`), che rimette il pulsante. Un comando dato in Modifica si applica anche
se intanto si passa a Visualizzazione; se l'host lo rifiuta un avviso lo dice. Gli appunti che non
rispondono si aspettano altrettanto, poi quell'incolla si salta con un avviso e
il resto si fa.

Il testo di una **casella di testo** aperta segue le regole della cella aperta
(`engine-object-text.ts`): un clic altrove, un'altra linguetta, un comando, Salva
e Annulla prima lo confermano, nella sua casella e nel suo foglio, senza spostare
la selezione di chi intanto è altrove. Scorrere non la chiude, e nemmeno passare
a un'altra finestra. Il numero di una casella cambia a ogni apertura del file,
e con un Annulla oltre un salvataggio: dopo, il testo entra solo se è certo che è
lei. Le righe e le colonne non possono essersi spostate, come per una cella, e al
suo posto, con la sua misura, ce n'era e ce n'è una sola. Se il file è cambiato
da fuori devono essere al loro posto anche gli oggetti che le stanno attorno, e
il suo testo dev'essere quello di prima; se invece il testo l'ha cambiato un
altro riquadro si sceglie fra il proprio e quello nuovo. Quando non è certo, o il
foglio rifiuta il testo, niente si scrive: l'avviso ne riporta l'inizio (200
caratteri) e il testo intero va negli appunti; più caselle rifiutate insieme si
dicono insieme, con le celle rifiutate fra loro, e ci vanno tutte. Lo stesso
succede a un testo che, contato in byte, supera i 64 KiB di un comando (da circa
21.000 caratteri cinesi): l'avviso dice che è troppo lungo per una volta sola.
Una casella che nel file supera i 32.767
caratteri, quanti se ne scrivono, si vede ma non si apre, e l'avviso dice perché:
Fub non ne mostra la fine, e scriverci sopra la perderebbe
(`grid.shape.too_long`).

La **casella del nome**, a sinistra della formula, mostra la cella attiva e,
come in Excel, ci si scrive per andare altrove: una cella (`B12`), un
intervallo (`B2:C5`, `Foglio2!A1:C3`), un nome o una tabella, poi Invio. La
regola è quella di «Vai a» (Ctrl+G, F5): il riferimento lo risolve il comando
`edit.goTo` del provider, e casella e finestra leggono il testo allo stesso
modo (`apps/client/src/editors/grid/go-to.ts`). Riuscito, il fuoco torna alla
griglia sulla selezione nuova. Un riferimento che la cartella non conosce si
dice sotto la casella, e il fuoco resta lì per correggerlo; Esc rimette il nome
della cella attiva e torna alla griglia senza cambiare niente
(`apps/client/src/editors/grid/name-box.ts`). La larghezza della casella resta
quella del nome della cella (62 pixel): il testo lungo scorre dentro mentre si
scrive, e la formula accanto non perde spazio nelle finestre strette.

Casella e finestra dicono anche **perché** un riferimento non porta a una
cella, con la stessa frase: il testo non si legge come un riferimento, il
foglio davanti al «!» non c'è, il nome definito o la tabella non c'è, la cella
è fuori dal foglio (oltre `XFD1048576`), il nome c'è ma non indica celle, o il
foglio protetto non lascia sceglierle. GridCraft dice tutti questi rifiuti con
una frase inglese sola («Reference isn't valid.») e il vendor non si cambia:
il provider rilegge il riferimento sulla cartella con le regole della facciata
e porta il perché come codice chiuso in un `bad_args`
(`grid.reference.*`, `crates/fub-format-xlsx/src/rifiuti.rs`). Allo stesso
modo Trova senza risultati (`grid.find.nothing_found`), «Vai a formato
speciale» senza celle (`grid.special.no_cells`) e il nome dato a un foglio:
vuoto, troppo lungo, con un carattere vietato, già preso (`grid.sheet.name_*`). La shell confronta il codice
intero con il suo elenco e lo dice nella lingua di chi guarda
(`apps/client/src/editors/grid/refusals.ts`, chiavi `grid.refusal.*`); un
messaggio che non è nell'elenco resta quello che era, e la finestra di «Vai a»
non mostra mai la frase inglese del motore.

Una cartella di Excel si apre con i valori salvati nel file e si modifica a
comandi; la forma è descritta nel [modello del
documento](../architecture/document-model.md).

Le formule si ricalcolano come in Excel, con il motore di GridCraft
(`crates/fub-format-xlsx/src/ricalcolo.rs`):

- **dopo un cambio**, ogni formula che legge la cella, direttamente o
  attraverso altre formule, anche su un altro foglio, mostra subito il valore
  nuovo; il salvataggio lo scrive nel file come valore della formula, che
  resta com'era (lo leggono così un altro programma, una scheda del foglio in
  una nota e l'anteprima). Il file chiede comunque a Excel e LibreOffice di
  ricalcolare all'apertura (`fullCalcOnLoad`);
- **all'apertura** una formula che un altro programma ha salvato senza valore
  si calcola e si mostra; il file non cambia finché non lo si modifica, e la
  prima modifica salva anche quei valori. Una data corrente o un numero casuale
  (`NOW`, `RAND`) resta quello del file fino alla prima cella cambiata. Lo
  stesso calcolo dà i valori alla [stampa in
  PDF](import-and-export.md#stampare-una-cartella-di-excel) della cartella
  salvata;
- **una formula che il motore non sa calcolare** (una funzione che non
  conosce o di una macro, un riferimento a un'altra cartella, una formula
  matrice o che versa in altre celle, un riferimento circolare) tiene il
  valore del file ed è segnata come non aggiornata, con ogni formula che la
  legge; una formula salvata senza valore che il motore non sa calcolare resta
  vuota, e l'avviso lo dice. Un comando che ricalcola tutta la cartella (una
  riga inserita, un ordinamento) lascia quei valori come sono, con quelli
  versati nelle altre celle, che seguono la loro formula; se cambia una
  cella che la formula legge, dopo un comando la formula dà il suo errore;
- **con il calcolo manuale** della cartella niente si ricalcola, come in
  Excel: le formule toccate restano segnate. Vale anche per una riga
  inserita, un ordinamento o un foglio nuovo: si calcolano soltanto le formule
  che quel comando scrive, e «Calcola ora» aggiorna il resto.

Si modificano anche le cartelle scritte da Excel nel cloud, Fogli Google,
LibreOffice e openpyxl; le viste filtro di Google restano nel file, ma non si
spostano con le righe inserite. Se un comando perdesse qualcosa del file che
il motore non sa riscrivere, come uno scenario, Fub lo rifiuta.

Il ricalcolo si fa alla conferma della cella, mai a ogni tasto: su un foglio
di 10.000 celle con 1.000 formule in catena costa circa 3–8 ms, e il
salvataggio circa 20 ms (build di rilascio, `cargo test --release -p
fub-format-xlsx --test tempi -- --ignored ricalcolo`).

Il protocollo Grid a byte (la versione 2) porta finestre, patch e giornale
fra la shell e un provider nativo o WASM; famiglia, versione e fallback sono negoziati prima dell'invocazione.
Limiti, coordinate e invalidazione sono normati in [ABI e
WIT](../reference/abi-and-wit.md).

Il salvataggio automatico scrive le celle confermate e lascia aperta, col
fuoco, la cella in cui si sta scrivendo: si scrive quando la si conferma (o
quando si chiude il foglio). Ctrl+S, e un file cambiato da fuori, ne registrano
subito il testo e la lasciano aperta, così ciò che si scrive dopo lo continua
(`_recordOpen`); una casella di testo invece si chiude. Fino ad allora un valore entra nella copia di
recupero; una formula, o una cella battuta dopo un comando, no: la copia tiene
ciò che era già confermato. Una formula entra anche in una cartella che l'innesto ha segnato da
ricalcolare all'apertura (`fullCalcOnLoad`): la riscrittura tiene il segno.

Scrivendo una formula, nella cella o nella barra, compare un elenco delle
funzioni e dei fogli che cominciano come si è scritto (al più sette; Invio o
Tab lo accetta, Esc chiude l'elenco e lascia aperta la cella) e, dentro una
funzione, la sua firma con l'argomento in grassetto. I pulsanti della barra
inseriscono una funzione (Maiusc F3), annullano e confermano senza spostarsi.
Alla conferma le parentesi aperte si chiudono da sole e il motore prova la
formula (`formulas.evaluate`): una che non si legge resta aperta con il
perché, e ciò che si fa intanto vale dalla cella dopo (la coda qui sopra). Un
motore che non risponde entro un secondo non ferma la scrittura.

Le funzioni di una formula si scrivono col nome inglese (`SUM`, `AVERAGE`),
come stanno nel file, o col nome italiano di Excel (`SOMMA`, `MEDIA`, `SE`,
`CONTA.SE`, `VERO`). Con l'interfaccia in italiano le proposte mentre si
scrive, la firma, «Inserisci funzione» e l'elenco del vassoio dicono il nome
italiano, dove c'è (`functionLabel` in `editors/grid/funzioni.ts`); le
proposte e la ricerca trovano anche quello inglese. Negli stessi posti anche la
spiegazione della funzione e i nomi dei suoi argomenti sono in italiano: il
motore li dà in inglese, e la traduzione sta in
`editors/grid/funzioni-italiano.ts`, caricato soltanto con l'interfaccia in
italiano, la prima volta che serve (`functionTexts`). Una funzione nuova del
motore vuole lì la sua frase, o la prova `funzioni-italiano.test.ts` cade. La
ricerca di «Inserisci funzione» guarda le parole italiane, anche sparse e senza
accenti («conta celle»), e la spiegazione inglese. Fra gli argomenti va bene
anche il punto e virgola (`=SE(A1>0;"sì";"no")`). Quando la formula entra, i
nomi italiani diventano quelli inglesi e il punto e virgola diventa la
virgola: il file resta quello che Excel e LibreOffice leggono, e la barra
della formula mostra la forma del file. Un nome definito nella cartella, o un
nome di `LET`, vince sul nome italiano; il punto e virgola resta tale se la
formula usa già la virgola fra gli argomenti. La tabella dei nomi italiani è
`crates/fub-format-xlsx/src/nomi_italiani.rs`. I numeri si scrivono col
separatore decimale della lingua.

Un nome che non è una funzione (`=MEDIAA(B2:B9)`) entra com'è scritto, e la
cella mostra `#NAME?`; la riga degli avvisi sopra il foglio dice quale nome
non esiste e, se ce n'è uno vicino, quello giusto («forse volevi scrivere
MEDIA?»).

Due preferenze dell'editor dicono come si muovono i
segni della griglia, e una scelta vale dal gesto dopo, in tutte le griglie
aperte, senza riaprire il foglio. **Segno della copia nei fogli di calcolo**
(`editor.grid.copy-mark`): «Tratteggio e battito» (di norma), «Solo il
tratteggio» o «Solo il battito»; il taglio resta un tratteggio fitto.
**Velocità della selezione nei fogli di calcolo**
(`editor.grid.selection-speed`): «Svelta», «Come di norma» (di norma),
«Morbida» o «A scatti», coi tasti, col puntatore e coi riempimenti. Col moto
ridotto la selezione si ferma subito con ogni scelta.

## Il filtro della colonna

Quando il foglio ha il filtro automatico (Ctrl Maiusc L, o «Filtro» nel
vassoio), ogni cella d'intestazione del suo rettangolo porta a destra un
piccolo pulsante con la punta in giù; quello di una colonna filtrata è pieno
del colore d'accento. Il pulsante segue lo zoom, le righe e colonne bloccate
e le celle unite, perché sta dentro la cella. Un clic, o Alt+freccia giù
sull'intestazione, apre il riquadro della colonna: Ordina (dalla A alla Z o,
per i numeri, dal più piccolo al più grande), la ricerca fra i valori, «(Seleziona
tutto)» e una casella per valore col numero delle righe, «Cancella filtro» e
«Fatto». Il filtro si applica mentre si spunta: più clic ravvicinati fanno un
comando solo, e un passo solo di Annulla; ordinare manda prima le spunte in
attesa. Se la cella attiva finisce in una riga nascosta, la selezione passa
sull'intestazione. Una colonna filtrata con un criterio (maggiore di, i primi
dieci, un colore, una data: «questo mese», un anno, un mese o un giorno scelti
in Excel) ha spuntati soltanto i valori che lo passano. In sola
lettura il riquadro mostra i valori con caselle e Ordina spenti. Il criterio
segue la sua colonna quando se ne inseriscono, tolgono o spostano altre; tolta
la colonna filtrata, le sue righe tornano visibili.

«Filtro» nel vassoio accende il filtro se manca; se c'è e la cella attiva gli
sta dentro apre il riquadro della sua colonna, fuori lo spegne. Quando il
filtro nasconde righe, la voce di stato dice quante se ne vedono («Modifica ·
3 di 9 righe»), e se fra quelle c'era la cella attiva la selezione passa
all'intestazione della colonna filtrata.

La griglia legge lo stato con `fub.filterState` del provider all'apertura, al
cambio di foglio e dopo ogni modifica confermata, mai a ogni tasto; una
risposta vecchia si scarta. La scheda compatta della lavagna non lo legge. Il
codice è in `apps/client/src/editors/grid/engine-filtro.ts`, `filtro.ts` e
`vassoio/pop-filtro.ts`; la lettura in
`crates/fub-format-xlsx/src/grid/letture.rs`.

## Il piede

Sotto la griglia, come nel simulatore, il piede porta una linguetta per ogni
foglio mostrato (anche quando ce n'è uno solo; i fogli nascosti no), il «+»
per un foglio nuovo («Foglio2», il primo nome libero nella lingua
dell'interfaccia) e le somme della selezione.

- **Linguette.** Un clic sceglie il foglio e rende il fuoco alla griglia;
  l'ombra della linguetta scelta scivola con la molla `snap`, e la linguetta
  di un foglio appena inserito entra con `soft`. Con il fuoco sulle linguette
  le frecce passano al foglio accanto (si fermano al primo e all'ultimo),
  Inizio e Fine vanno agli estremi. Il pallino ha il colore della linguetta
  scritto nel file, adattato alla notte nel tema scuro; i colori si rileggono
  con `fub.sheetTabs` a ogni apertura della cartella, quando i fogli cambiano
  e dopo «Colore linguetta», un Annulla o un Ripeti.
- **Riquadro stretto.** Le linguette scorrono e il «+» resta in vista;
  stringendo il riquadro quella scelta non esce dalla fila. Sotto i 520 px
  delle somme resta l'ultima.
- **Rinomina.** Doppio clic o F2 sulla linguetta scelta aprono il campo sul
  posto: Invio o un clic fuori danno il comando `sheet.rename`, Esc lascia il
  nome com'era; chi passa a un altro campo ci resta. Un nome che il foglio rifiuta fa scuotere la linguetta e il
  campo resta aperto, con l'avviso del motivo. In sola lettura non si
  rinomina e il «+» non c'è: un campo aperto si chiude senza dare il nome.
- **Somme.** Con più celle scelte, dopo 200 ms di quiete (mai durante un
  trascinamento) il piede legge `fub.cellSide` e mostra Conteggio, e con
  almeno due numeri anche Media e Somma, nel formato della cella attiva se il
  provider lo scrive. Un intervallo contato solo in parte non mostra somme.

Il codice è in `apps/client/src/editors/grid/piede.ts` (montato da
`engine-sheets.ts`); la lettura dei colori in
`crates/fub-format-xlsx/src/grid/letture.rs`.

## La barra destra

Con un foglio aperto la barra destra ha due schede, come nel simulatore.

- **Cella**: la cella scelta con foglio e indirizzo, valore, tipo, formato,
  la formula coi riferimenti negli stessi colori dei contorni sulla griglia,
  il commento e le righe «Legge da» e «Usata da» (al più dodici per parte, col
  numero totale nel titolo); una riga porta alla cella, anche su un altro
  foglio. Con un intervallo scelto dice il nome («Colonna B», «Righe 3–7»,
  «Tutto il foglio»), le celle piene e, se ci sono numeri, somma, media,
  minimo, massimo e quanti sono. Sotto, i **Commenti** del foglio aperto:
  quello della cella scelta è segnato, il clic porta alla cella, il cestino
  lo elimina (non in sola lettura) o dice perché non si può. La riga del
  commento in «Cella» porta alla sua scheda qui sotto.
- **Proprietà del file**: fogli, foglio aperto, area usata, celle piene,
  formule, commenti, tabelle e cartella.

Una riga che porta a un foglio nascosto non cambia foglio: un avviso dice
quale scoprire. Di un riferimento a più celle la riga dice quante sono, di un
commento il testo che la sua cella mostra.

I riquadri leggono il provider con `fub.cellSide`, `fub.comments` e
`fub.bookFacts` (letture del catalogo, senza modalità a comandi) soltanto
mentre si vedono e a cambi finiti: dopo 200 ms di quiete, 500 ms le proprietà,
mai durante un trascinamento, una lettura per volta. In una scheda nascosta
aspettano, e si rileggono una volta quando torna a vista. Il codice è
in `apps/client/src/editors/grid/riquadri/` e
`crates/fub-format-xlsx/src/grid/riquadri.rs`.

Barra, finestre, riquadri e comandi della tavolozza arrivano dopo il foglio. Se
una parte non si carica, un avviso lo dice una volta e ha «Riprova»; chiedere
una finestra che manca la richiede da sé, e si apre appena arriva. Le celle
restano scrivibili.

## La miniatura nel commutatore

In Ctrl+Tab una cartella mostra l'angolo in alto del foglio attivo: 18 righe e
5 colonne col testo che le celle mostrano, gli allineamenti, il grassetto, le
unioni e le intestazioni delle tabelle, senza righe e colonne nascoste. Sotto
dice dove sta il file, quanti fogli ha e dove si vede. Mostra anche ciò che non
è ancora salvato. Di un file rotto, protetto o che non c'è più restano le
righe, senza miniatura. Il codice è in
`apps/client/src/editors/grid/thumb.ts`; la registrazione in
`apps/client/src/shells/scrittoio/tab-switcher/sheet-preview.ts`.

## Dove si trova

- `apps/client/src/editors/grid/`
- `crates/fub-format-xlsx/src/grid.rs`
