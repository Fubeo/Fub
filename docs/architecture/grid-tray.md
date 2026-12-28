# Vassoio dei fogli

> **Domanda:** come la cartella mostra e dà i suoi comandi nel vassoio, in
> «Comandi», nel menu del tasto destro e nella mini-barra?
> **Fonti autorevoli:** `apps/client/src/editors/grid/vassoio/`,
> `apps/client/src/editors/grid/comandi/`,
> `apps/client/src/editors/grid/menu-comandi.ts`,
> `apps/client/src/kit/office-bar/`,
> `crates/fub-format-xlsx/tests/fixtures/vassoio.tsv`.
> **Decisioni:** [ADR 0219](../decisions/0219-la-cartella-si-modifica-con-i-comandi-di-gridcraft.md).

Il resto della superficie (griglia, celle, selezione, appunti,
tavolozza, oggetti, stampa) è nella [superficie dei fogli](grid-surface.md).

## Il vassoio

Sopra la barra della formula di una cartella a comandi sta il vassoio
(`editors/grid/vassoio/vassoio.ts`), che `editors/core/grid-mount.ts` carica
con un `import()` insieme alle finestre: chi non apre una cartella di Excel
non li scarica. È la barra comune d'ufficio del kit (`kit/office-bar/`, la
stessa dei documenti), su una riga sola: a sinistra Annulla e Ripeti, al
centro le sezioni Home, Inserisci, Formule, Dati, Revisione, Visualizza e,
con la cella in una tabella e nessun oggetto scelto, la contestuale
Tabella; a destra Trova, lo zoom e «Comandi». Le voci che non ci stanno si
piegano in «Altri comandi», come nel simulatore.

`vassoio/sezioni.ts` è l'unico posto dove le voci prendono il comportamento:
le sezioni del simulatore (`xlBarSpec`, `PLAN-ui/src/xlsx-bar.js`) voce per
voce, con gli stessi id, nomi, icone, priorità e larghezze. Ogni voce dà il
comando che `crates/fub-format-xlsx/tests/fixtures/vassoio.tsv` le assegna:
il test del provider prova il file contro il catalogo servito e fa il giro
su disco di ogni comando che scrive; quello del vassoio
(`vassoio/vassoio.test.ts`) lo prova contro le voci. Una voce dà il comando
dalla tavolozza dei fogli (`GridPalette.give`), che mostra il risultato di un
comando che legge, o apre la finestra che lo chiede, o un riquadro suo.

Lo stato si legge dal motore a ogni aggiornamento, al più una volta per
fotogramma: premute dallo stile della cella e dalla vista del foglio
(`editors/grid/vista.ts`), spente col perché che il motore dà a quel comando
(`commandUnavailable`, che in sola lettura spegne soltanto i comandi che
cambiano la cartella). Una voce il cui comando la cartella non serve non si
vede. Ctrl Z e Ctrl Y valgono anche col fuoco nel vassoio; un campo tiene il
suo annulla del testo.

## I modi

Il foglio ha due modi, come il simulatore: Modifica e Visualizzazione, la
stessa griglia in sola lettura. In Visualizzazione il vassoio tace
(`data-quiet` sul suo ospite): al posto delle sezioni restano il gufo e che
cosa si può fare, e la riga Trova cerca lo stesso. In una cartella che non
serve i comandi il vassoio è nascosto. In tutti e due i casi nessun
riquadro resta aperto, e il menu del tasto destro e la mini-barra non danno
comandi. La scheda compatta della lavagna (`editors/grid/compact.ts`) non
ha il vassoio: l'ospite `.grid-tray-host` resta vuoto.

## I riquadri

Alcune voci aprono un riquadro sotto di sé (`vassoio/pop-*.ts`, sull'
`officePop` del kit) invece di un menu: la formattazione condizionale (barre,
scale di colori, cancella regole), gli stili di tabella (gli stili veri di
Excel nei colori del tema; dentro una tabella cambiano il suo stile), i
simboli, l'elenco delle funzioni per categoria e il commento della cella
attiva, aperto accanto alla cella col filo e il campo per rispondere: ciò che
si è scritto resta nel campo finché il motore non l'ha preso, e un rifiuto si
legge lì sotto, o in un avviso col testo se il riquadro non c'è più. Le risposte
vanno alla cella su cui il riquadro si è aperto. Il pulsante fx della barra della formula apre sempre l'elenco delle funzioni;
la finestra delle funzioni (`dialogs/`) resta per chi la chiede da «Comandi»
o dalla tavolozza. Chiuso un riquadro il fuoco torna alla griglia; cambiata
la cella attiva il riquadro si chiude, perché parla della cella di prima.
Mentre si scrive una cella le funzioni e i simboli non prendono il fuoco ed
entrano nel testo dell'editor (`writeFormula`), e il commento non si apre.

Il pennello, la riga Trova e lo zoom sono del motore della griglia, il vassoio
li accende. Il pennello (`engine-pennello.ts`) prende il formato della cella
scelta e lo posa sulla prossima selezione fatta col puntatore, anche in un
altro foglio della cartella; Esc lo spegne. Ctrl F apre la riga Trova del kit
(`vassoio/trova.ts`) sotto la barra della formula, Ctrl H la apre con
Sostituisci: le celle le trova `edit.find` una volta a parola, e andare avanti
muove solo la selezione. Sostituire quando la parola, il foglio o il suo
contenuto sono appena cambiati aspetta le celle nuove, e «Sostituisci» cambia soltanto la cella che il conto indica. La
finestra intera, con più scelte, resta nella
tavolozza e in «Comandi». Lo zoom (`engine-zoom.ts`, `vassoio/zoom.ts`) si
vede mentre il cursore si trascina e si scrive nella cartella al rilascio, con
un comando solo; in sola lettura resta quello del file.

Il filtro automatico mette un pulsante nell'intestazione di ogni colonna
filtrata (`engine-filtro.ts`); il clic apre il riquadro dei valori della
colonna (`vassoio/pop-filtro.ts`), che `grid-mount.ts` carica al primo
pulsante premuto e che applica le scelte in un solo `data.filterBy`.

## Le finestre dei fogli

Le finestre della cartella (`apps/client/src/editors/grid/dialogs/`, elencate
in `catalog.ts`) si aprono da un controllo della barra, spento con il comando
che la finestra darebbe, o dall'esito di un comando che chiede una finestra
(`GridDialog`). Ognuna legge con le letture del provider (`cell.get`,
`formulas.nameManager`…) e, confermata, dà un solo comando del catalogo (la
finestra di un commento uno per ciò che è cambiato); un rifiuto resta scritto
nella finestra aperta, e nella finestra di un commento un OK dato di nuovo
manda soltanto ciò che non era entrato. Formato celle dà soltanto ciò che è
cambiato, e l'esempio del formato lo calcola il provider con `TEXT`; il
collegamento manda il testo della cella soltanto se lo si è cambiato, così una
formula o un numero restano; un testo svuotato diventa l'indirizzo. Rimuovi duplicati,
Ordina e Subtotali elencano le colonne fino a 64, con il nome della prima riga
soltanto se è dichiarata di intestazioni; oltre, le colonne si scrivono a
lettere. Testo in colonne prende un separatore solo in «Altro». Le pagine di
«Adatta a» sono numeri interi. Crea tabella dà l'area di dati della cella e
dice che senza intestazioni i dati scendono; ordinare da una cella sola
allarga prima la selezione a quell'area.

## «Comandi»

L'ultimo pulsante della parte destra è «Comandi» (`vassoio/comandi.ts`): il
simulatore non lo ha, è la scelta del piano per chi conosce Excel e cerca un
comando che il vassoio non mette in vista. Apre un menu di Fub (`ui/menu.ts`,
costruito da `editors/grid/menu-comandi.ts`) con tutti i comandi della
cartella, nell'ordine delle schede del catalogo: in ogni gruppo prima i
controlli delle schede, con le loro voci, spunte e scelte, poi «Altri comandi
del gruppo», quelli del catalogo che le schede non hanno, dati come li dà la
tavolozza. Le schede contestuali (tabella, grafico, oggetto, tabella pivot)
stanno sotto «Per ciò che hai selezionato»: accese col nome di ciò che è
selezionato («Tabella «Vendite»»), altrimenti coi controlli spenti e il
perché (`fogli.motivo.context.*`). Una voce spenta dice il suo motivo: la
sola lettura per i comandi che cambiano, il contesto che manca, o quello del
motore. Lo stato si legge all'apertura e, a menu aperto, ogni aggiornamento
del vassoio rilegge le voci. Scrivendo si cerca in tutte le voci, anche nei
sottomenu chiusi, col percorso, senza tetto (l'opzione `fullSearch` del
menu): prima le accese, poi le spente col perché, e il piede conta le voci.

Le schede, i gruppi e i controlli di «Comandi» sono quelli del vecchio nastro
del foglio, rimasti come dati in `editors/grid/comandi/` (`tabs.ts`,
`tabs/`, `context.ts`, `palette.ts`, `strings.ts`, `icons.ts`): le leggono
«Comandi», la tavolozza e il test del catalogo (`ts_catalogo.rs`, che vuole
ogni comando del catalogo in una scheda e un gruppo). Il test «ciò che dava
il nastro» di `vassoio/vassoio.test.ts` prova che ogni comando delle schede
si dà ancora dal vassoio, dal menu del tasto destro, dalla mini-barra, da
«Comandi» o dalla tavolozza. Le lettere di Alt del nastro (`keytip`) non ci
sono più: il vassoio non le ha, e la tavolozza (Ctrl Maiusc P) trova ogni
comando per nome. Il vassoio non si ritira: Ctrl F1 non fa niente nei
fogli, e il nastro ritirato non si ricordava fuori dalla sessione.

## Il menu del tasto destro e la mini-barra

Il tasto destro sceglie come Excel: fuori dalla selezione sceglie la cella,
la riga o la colonna sotto il puntatore, dentro la lascia. Il menu del
vassoio (`vassoio/menu.ts`) ha le voci pensate per una cella, una riga e una
colonna, e dice quante righe o colonne tocca la selezione; per la linguetta e
un oggetto restano quelle dichiarate in `comandi/context.ts`. Il menu
dell'editor (`editors/grid/menu.ts`) le prende da `GridTray.contextMenu` e
aggiunge gli appunti in TSV e «Copia il riferimento». Sopra il menu di una
cella sta la mini-barra (`vassoio/mini.ts`) coi formati di tutti i giorni
(`MINI_CONTROLS`: carattere, dimensione, grassetto, corsivo, percentuale,
separatore delle migliaia e decimali). Una voce che la cartella non serve
non c'è, una spenta dice perché; in sola lettura restano le voci che non
scrivono. La voce del commento apre lo stesso riquadro del vassoio, accanto
alla cella.

## Il piede

Sotto la griglia sta il piede del foglio (`editors/grid/piede.ts`): le
linguette colorate con l'ombra che scivola, «+» per un foglio nuovo, la
rinomina sul posto e le somme della selezione.

## Stretto

Il foglio si stringe con il riquadro che lo contiene, non con la finestra: le
soglie sono del kit (`OF_TIGHT` e `OF_SLIM` in `kit/office-bar/bar.ts`) e si
misurano sul vassoio. Le voci che non ci stanno vanno in «⋯» («Altri
comandi»), dalla priorità più bassa. Se fra loro c'è una modalità rimasta in
mano (`inHand` nella voce: qui «Copia formato»), il pulsante prende l'accento
e un trattino, e il suo nome dice quale («Altro, acceso: Copia formato»); gli
stati della cella, come il grassetto, si leggono solo nel menu.

| Largo meno di | Che cosa cambia | Dove si ritrova |
|---|---|---|
| 520 px | Il vassoio mostra solo la linguetta della sezione scelta | Un clic su quella linguetta apre il menu delle sezioni |
| 520 px | Il piede lascia solo l'ultima somma | Le altre tornano allargando il riquadro |
| 380 px | La linguetta perde la scritta e il vassoio Annulla e Ripeti | «Comandi», Ctrl Z e Ctrl Y |

Nel piede le linguette scorrono e «+» resta al suo posto; quella scelta torna
in vista quando la fila cambia misura (`piede.ts`). Il test «a 360 px ogni
voce di ogni sezione si raggiunge» di `vassoio/vassoio.test.ts` controlla che
stringendo non sparisca nessun comando.

## Dove si trova

- `apps/client/src/editors/grid/vassoio/` (`vassoio.ts`, `sezioni.ts`,
  `comandi.ts`, `menu.ts`, `mini.ts`, `pop-*.ts`, `trova.ts`, `zoom.ts`,
  `strings.ts`); le schede come dati in `editors/grid/comandi/`, con
  `engine.ts` (`TrayEngine`, `GridTray`, `GridDialogs`);
  `editors/grid/menu-comandi.ts`, `editors/grid/menu.ts`, il piede in
  `editors/grid/piede.ts`, il pennello, lo zoom e il filtro in
  `editors/grid/engine-pennello.ts`, `engine-zoom.ts` e `engine-filtro.ts`,
  la lettura dello stato comune in `editors/grid/vista.ts`
- `apps/client/src/kit/office-bar/`; la pelle in `theme/scrittoio/skin/ufficio.css`
  e `skin/xlsx.css`
