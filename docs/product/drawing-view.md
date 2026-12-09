# Disegni, vista, gesti e menu radiale

> **Per chi:** chi disegna con la penna o con le dita, su una tavoletta o su
> uno schermo che si tocca, e vuole girare il foglio come un quaderno,
> annullare con un tocco e avere gli strumenti sotto la mano.
> **Risultato:** sapere come si muove, si ingrandisce, si gira e si
> raddrizza la vista, che cosa fanno i tocchi di due e di tre dita, come si
> sceglie dal menu radiale con la penna, col dito, col mouse e da tastiera, e
> come si regola la pressione della penna.

In tutti e due gli spazi di [lavoro](drawing.md#completo-e-semplice) il foglio gira come un
quaderno sul tavolo, le dita annullano e ripetono, e un menu attorno al
puntatore porta gli strumenti e i colori di prima. Niente di tutto questo
cambia il disegno: l'angolo è della vista, e il file resta quello che sarebbe
stato col foglio dritto.

## Muovere e ingrandire la vista

In tutti e due gli spazi, e nelle annotazioni di un PDF, la colonna degli strumenti ha
la **Mano** (`H`) e, nella sua tendina, lo **Zoom** (`Z`). Nessuno dei due
cambia il disegno.

- La **Mano** trascina la vista. `Spazio` tenuto giù col mouse fermo sul
  foglio la presta a ogni strumento finché non lo si lascia; da tastiera, o col
  cursore del foglio in vista, `Spazio` resta il «premi» del cursore.
- Lo **Zoom** ingrandisce due volte dove si fa clic, rimpicciolisce con `Alt`,
  e trascinato inquadra il riquadro che si tira.
- Da tastiera `+` e `-` ingrandiscono e rimpiccioliscono; `0`, e `Ctrl+0` col
  foglio a fuoco, tornano al 100%; `Maiusc+1` mostra tutto il disegno e
  `Maiusc+2` la selezione.
- `Ctrl+'` mostra e nasconde la griglia.
- `Ctrl+.` nasconde la colonna, la riga delle opzioni e la barra della
  selezione, e lascia il foglio; lo stesso tasto le riporta.
- `Ctrl+Y`, col foglio a fuoco, mostra i **contorni**: ogni tracciato è un
  filo di un pixel, senza riempimenti, effetti né maschere, il testo resta
  pieno e le immagini si velano. Serve a trovare ciò che sta sotto o è
  nascosto. Lo stesso tasto torna al disegno pieno; sul foglio Ripeti è
  `Ctrl+Maiusc+Z`, e fuori dal foglio `Ctrl+Y` resta Ripeti.

Le stesse voci stanno nel menu **Disegno › Vista**: Mostra tutto, Mostra la
selezione, 100%, Contorni, **Navigatore** e Nascondi l'interfaccia. Il
navigatore è una panoramica del disegno nell'angolo in basso a destra del
foglio, col riquadro di ciò che si vede: premere lì porta la vista in quel
punto, e trascinare la sposta. È un aiuto del puntatore; da tastiera gli
stessi spostamenti si fanno coi tasti qui sopra.

Sotto la selezione ferma ci sono le sue misure, larghezza per altezza, e la
barra della selezione si mette sotto di loro; mentre si ridimensiona le
misure seguono, e mentre si gira l'angolo.

Nella banda di stato dello Scrittoio il disegno dice lo zoom, l'angolo della
vista girata (un clic la raddrizza), la vista dei contorni (un clic torna al
disegno pieno), le misure (dove sta il puntatore, accanto alla misura della
selezione: un'unica voce, aggiornata al più una volta per fotogramma) e quanti
oggetti ci sono o sono scelti.

Nel Disegno completo lo zoom apre un menu: ingrandisci, riduci, zoom al 100%,
adatta tavola alla finestra (la tavola di adesso; senza tavole, tutto), adatta
tutto alla finestra, e sotto un campo dove si scrive la percentuale. Un
valore fuori dai limiti della vista (dal 10% al 3200%) lo dice e lo zoom non
cambia. Il menu si apre con Invio o Spazio, le frecce vanno fra le voci, Esc lo
chiude e riporta il fuoco alla voce dello zoom. Negli altri spazi di lavoro e nel
Semplice, un clic sulla voce dello zoom torna al 100%, come prima. Gli stessi
comandi stanno in Ctrl+/ e nella ricerca dei comandi.

Nel Disegno completo, ≡ › Visualizza ha la griglia («Mostra griglia» e
«Aggancia alla griglia», le stesse impostazioni del Semplice), «Aggancia ai
pixel», «Guide sensibili», «Aggancia al punto», «Aggancia ai glifi», «Mostra
griglia trasparenza», il contorno, i righelli del bordo del foglio
(«Mostra righelli»), «Nascondi bordi», «Nascondi riquadro di delimitazione» e
«Nascondi tavole da disegno», «Reimposta rotazione vista», che è spenta finché
la vista non è girata, e «Vai alla tavola da disegno…», spenta se il disegno non
ha tavole. Le voci stanno in sette file, separate da una riga: griglia e
aggancio; guide e agganci del motore; trasparenza, contorno e righelli; bordi,
riquadro e tavole; la croce di precisione; la rotazione; la tavola da
inquadrare. Le
voci «Nascondi» hanno la spunta quando nascondono davvero. «Usa cursori di
precisione» mette la croce al posto del cursore degli strumenti che disegnano
(penna, matita, forme, pennelli e gomma dei punti di ancoraggio); la scelta resta
su questa macchina, come la griglia.

«Aggancia ai pixel» porta i punti di un rettangolo, di un tracciato, di uno
spostamento e di una copia su interi della scena. Un pixel è un'unità del file,
cioè un px CSS (1/96 di pollice): un pt vale 4/3 di pixel. Lo zoom non lo
cambia: a 200% un pixel della scena sono due pixel dello schermo. Se la griglia
aggancia anche lei, vince la griglia, come nel motore; le righe della griglia
restano quelle che si vedono. Le frecce spostano la selezione fino al pixel
seguente, e con Maiusc di cinque. Nel Semplice l'aggancio al pixel non agisce:
il valore resta salvato con la griglia, e lì i punti non si arrotondano.

«Guide sensibili», «Aggancia al punto» e «Aggancia ai glifi» sono gli
interruttori di VectorCraft, con i suoi valori di serie: le prime due accese, la
terza spenta. Valgono per gli strumenti del motore. Con le guide accese, un bordo
o un punto tirato vicino al bordo, al centro o a un punto di un altro oggetto ci
va sopra, e si vedono le linee della guida. Con le guide spente, «Aggancia al
punto» porta il punto preso sul punto più vicino di un altro oggetto; spente
tutte e due, il puntatore resta dov'è. Con la griglia che aggancia, le guide non
agiscono, come in VectorCraft. «Aggancia ai glifi» arriva al motore, ma il motore
la usa solo con i testi.

La carta del disegno è quella dei PDF: segue il tema, oppure resta chiara,
scura o scura di notte (20–7), come scelto nella finestrella dello zoom di un
PDF. Sulla carta scura il disegno si vede ritinto al contrario, con le tinte
che restano le loro; il file salvato e l'esportazione non cambiano.

La griglia di trasparenza mette la carta a scacchi, dove il foglio non ha un
fondo suo: un PDF di sfondo, con la sua pagina, la copre. «Nascondi bordi»
toglie il contorno di ogni oggetto scelto. «Nascondi riquadro di delimitazione»
toglie la cornice della selezione, le sue maniglie, le misure e il rotore: senza
maniglie non si ridimensiona né si gira la selezione con il mouse, ma la si
sposta ancora trascinandola. «Nascondi tavole da disegno» toglie alle carte
delle tavole il bordo, l'ombra e il nome: le carte restano, col loro fondo.
«Vai alla tavola da disegno…» apre un dialogo con le tavole in ordine, che parte
da quella di adesso: «Vai» la inquadra nella finestra, Annulla ed Esc non
cambiano la vista. Un clic su una tavola nella sezione «Tavole» del Design la
inquadra allo stesso modo. I righelli stanno sul bordo in alto e a sinistra
del foglio, con le tacche e i numeri nell'unità del documento; non spostano il
disegno, e con la vista girata non si leggono. Lo stato dei righelli non si
salva nel file. Gli interruttori della vista (trasparenza, bordi, riquadro, tavole,
agganci e guide) si ricordano come la griglia, nelle sue stesse impostazioni:
non cambiano il file e non entrano nella cronologia. Le altre voci di Visualizza
(l'anteprima dei pixel, la modalità presentazione e lo schermo intero, il
widget d'angolo, le viste salvate) non ci
sono ancora: non compaiono nel menu.

Il navigatore si accende e si spegne dalla banda, con la voce «Navigatore» nel
Disegno completo, o da Vista nel Semplice. La panoramica mostra tutto il
disegno e il riquadro di ciò che si vede; un clic porta la vista lì, e il
riquadro si trascina. Si rilegge al più una volta per fotogramma.

## La testa

In cima al foglio la testa del disegno è una barra in una fila, come la barra
di formato delle note e la barra del PDF: un vassoio un tono sotto la carta,
coi foglietti del menu «Disegno» con Annulla e Ripeti, del colore, degli
spessori e degli altri gruppi dello strumento, ed «Esporta» in fondo. Ciò che
non ci sta va in «…». Da tastiera la testa ha un solo punto di Tab: le frecce
sinistra e destra passano da un comando all'altro, dal menu a «Esporta», e
girano ai capi; `Inizio` e `Fine` vanno al primo e all'ultimo. Le annotazioni
di un PDF hanno la stessa testa, con le pagine in un foglietto. `Ctrl+.` la
nasconde insieme al resto.

## Cercare un comando

`?` elenca i tasti dello spazio di adesso, e «Mostra tutto» quelli che il
Completo aggiunge. Un campo in cima cerca fra le righe, anche fra quelle tenute da parte;
«Che cosa è cambiato», chiuso sopra l'elenco, dice i tasti che hanno cambiato
posto: `H` è la Mano, `Spazio` tenuto la Mano, `Maiusc+F10` il menu
della selezione, `Ctrl+Y` i contorni.

`Ctrl+/` cerca fra i comandi del disegno: gli strumenti, Annulla e Ripeti, le
voci del menu «Disegno» coi loro sottomenu, i pulsanti della barra e, con una
selezione, le azioni della sua barra. Ogni comando ha il tasto e il posto da
cui viene. Un comando spento dice perché, e i comandi usati da poco stanno in
cima. Con uno strumento che disegna c'è anche «Menu radiale», che apre il
radiale in mezzo alla vista da tastiera. La palette dello Scrittoio resta
`Ctrl+Maiusc+P`.

Con il Disegno completo aperto, `Ctrl+/` e il menu ≡ «Disegno» cercano fra i
comandi del motore, dal loro indice: ogni voce col suo posto e il tasto che la
fa partire ([i tasti](drawing-keys.md)), in italiano e in inglese. Un comando che non vale per la selezione resta visibile,
spento, col suo perché; Invio su di lui non fa niente e ripete il perché. Se
l'indice non arriva, lo dicono, con «Riprova». Finché nessuna funzione del
Completo è pronta, l'indice è vuoto e lo dicono anche loro.

## Girare il foglio

La vista si gira:

- coi tasti **`4`** e **`6`**, a sinistra e a destra di 15° per volta,
  attorno al centro di ciò che si vede; **`5`** la raddrizza;
- con la rotella tenendo **`Ctrl+Maiusc`** (o `⌘+Maiusc`): 15° per scatto,
  attorno al puntatore;
- con **due dita** che ruotano sul foglio, insieme allo zoom e allo
  spostamento. Il foglio comincia a girare quando le dita hanno ruotato di
  8°, così un pizzico per lo zoom non lo gira per sbaglio, e parte da dov'è,
  senza scatti. Lasciato a meno di 5° da un angolo retto, ci si posa;
- con **Ruota la vista a sinistra**, **Ruota la vista a destra** e
  **Raddrizza la vista**, in «Pagina e griglia».

L'angolo va da −180° a 180°, in senso orario. Sul foglio girato, accanto allo
zoom, un pulsante lo dice, «30°: raddrizza la vista», e un clic lo raddrizza.
Ogni passo si annuncia: «Vista ruotata di 30°.», «Vista diritta.». Girare la
vista non è un passo di annulla e non modifica il documento.

Sul foglio girato si disegna come sul quaderno girato: il tratto va dove va
la penna, un rettangolo ha i lati lungo quelli del disegno, e il testo si
scrive nel verso delle sue righe. Il resto si adatta allo schermo:

- la cornice della selezione gira con gli oggetti, ma le maniglie, i nodi, le
  misure accanto e le scritte restano diritti, e il cursore di ogni maniglia
  punta dove la maniglia tira sullo schermo;
- il clic e l'aggancio alla griglia sono esatti a
  ogni angolo, perché si fanno nel disegno;
- il riquadro tirato sul vuoto è un rettangolo dello schermo: di sbieco
  sceglie ciò che racchiude per intero;
- le frecce spostano la selezione lungo l'asse del disegno che si vede più
  vicino al loro verso, e con `Ctrl` o `⌘` allargano con `→` e `↓` e
  stringono con `←` e `↑` la misura che si vede in quel verso; il cursore del
  foglio va dove la freccia punta sullo schermo, come il puntatore, e con
  l'aggancio alla griglia di riga in riga;
- la griglia gira col foglio;
- un'immagine messa nel disegno sta in ciò che si vede del foglio.

Tolta la parte a chi monta l'editor con le sue parti, la vista si
raddrizza.

## I tocchi delle dita

Un tocco di **due dita** annulla l'ultimo passo, uno di **tre dita** lo
ripete, come sulle tavolette. È un tocco se le dita si appoggiano e si alzano
entro 300 millisecondi e nessuna scorre più di 12 pixel: un pizzico, uno
scorrimento, un tocco lungo e la mano appoggiata mentre la penna è vicina non
lo sono. Se non c'è niente da annullare o da ripetere lo si annuncia,
«Niente da annullare.», perché il dito non vede succedere niente. In sola
lettura i tocchi non fanno niente.

## Il menu radiale

Con uno strumento che disegna, la penna e il dito aprono attorno al
puntatore il **menu radiale**: otto voci in cerchio, sempre allo stesso
posto, così la mano impara la direzione e non deve leggere.

- In alto **Annulla**, in basso **Ripeti**, spenti se non c'è niente da fare.
- A destra gli ultimi tre strumenti usati prima di quello in mano: il più
  recente in orizzontale, il secondo sopra, il terzo sotto.
- A sinistra, allo stesso modo, gli ultimi tre colori.

Al centro c'è l'icona dello strumento in mano, in un anello del colore di
adesso. Lo strumento e il colore in mano non sono fra le voci, perché ci sono
già. Finché se ne sono usati meno di tre, completano le voci gli strumenti che
si alternano di più alla penna, a partire da gomma, selezione ed
evidenziatore, e i colori della tavolozza nel loro ordine. Gli strumenti usati
si ricordano finché il disegno è aperto; i colori sono i recenti, che la
macchina ricorda per tutti i disegni
([Disegni, colori](drawing-colors.md#i-colori-recenti)).

Il menu si apre:

- col **tasto laterale della penna**: tenendolo premuto si appoggia la penna,
  e il menu si apre lì. Si va verso la voce e si alza la penna. Il tasto
  può fare altro, si sceglie in «Penna e dita»;
- col **tocco lungo di un dito**, sui sistemi che lo fanno valere come clic
  destro. Il tocco non lascia un punto sul foglio, e il menu resta aperto per
  il tocco che sceglie;
- col mouse e da tastiera, dalla voce **«Menu radiale»** in fondo al menu
  del clic destro, che si apre anche con `Maiusc+F10` o col tasto del menu.

Mentre il puntatore è giù conta la direzione: oltre 28 pixel dal centro, la
voce è quella verso cui punta, anche lontano dalle voci, così il gesto può
essere rapido e largo. Rilasciato al centro, o su una voce spenta, il menu
resta aperto. Sopra il cerchio una scritta dice la voce sotto il puntatore,
col suo tasto: «Gomma · E».

`Esc`, un clic fuori, che non arriva al foglio, o un altro clic destro
chiudono il menu senza scegliere; si chiude anche se la finestra cambia
misura o perde il fuoco. Scelta una voce, il menu si chiude e il fuoco torna
dov'era.

Da tastiera il fuoco va alla prima voce che si può scegliere. Le frecce
girano attorno al cerchio, `→` e `↓` in senso orario, `←` e `↑` al
contrario, `Home` e `Fine` vanno alla prima e all'ultima voce, e `Invio` o
`Spazio` sceglie. Le cifre scelgono la voce nella direzione che hanno sul
tastierino numerico: `8` in alto, `9` in alto a destra, `6` a destra, fino a
`7` in alto a sinistra; `5` chiude. Il lettore di schermo legge un menu con le
sue voci e le loro scorciatoie.

Il clic destro del mouse apre con ogni strumento il menu del foglio
([Disegni, selezione](drawing-selection.md#il-menu-della-selezione)), che
finisce con «Menu radiale»: con la Selezione sceglie prima l'oggetto sotto il
puntatore, con gli altri strumenti resta sulla selezione che c'è. Dove il
menu della selezione non c'è, `Maiusc+F10` apre il menu radiale. In sola
lettura il menu radiale non c'è.

Il menu resta diritto anche sul foglio girato. Compare crescendo appena dal
centro; col movimento ridotto del sistema compare e sparisce senza
animazione.

## Penna e dita

**«Penna e dita…»**, in «Pagina e griglia», apre la finestra con le due
caselle delle dita, **Due dita che ruotano girano il foglio** e **Un tocco di
due dita annulla, uno di tre ripete**, accese di partenza, e la curva della
pressione della penna, con tre manopole:

- **Morbidezza**, da −100% a 100%: sopra lo zero una pressione leggera dà già
  molto, sotto ne serve di più;
- **Pressione minima**, fino al 50%: quella che dà anche il tocco più
  leggero, perché un tratto leggero non sparisca;
- **Pieno da**, dal 50% al 100%: da dove la penna dà già tutto, per chi non
  vuole premere fino in fondo.

Accanto alle manopole si vede la curva, e sotto c'è il riquadro di prova: la
penna ci disegna con la curva scelta, e un punto sulla curva dice quanto si
sta premendo. Senza prove il riquadro mostra un tratto d'esempio, sottile ai
capi e pieno a metà. **Ripristina la curva** torna alla diagonale, la
pressione come la dà la penna, e **Pulisci la prova** toglie i tratti di
prova.

Sotto la curva c'è lo **Stabilizzatore**, spento di partenza: **Levigatura**,
da spento al 100%, leviga il tratto mentre si disegna, per una mano che trema
o per il mouse; con **Tira il tratto con una corda** il pennino segue il
puntatore solo quando la corda è tesa, e un tremito più corto della corda non
lo muove. Il tratto finisce comunque dove si è alzato il puntatore. Come la
curva, vale su questo dispositivo in tutti i disegni.

In fondo, **I tasti della penna**. La penna girata cancella con qualunque
strumento, come la gomma scelta, e lo strumento in mano resta. Il **Tasto
laterale** apre il menu radiale (di partenza), cancella o non fa niente. Il clic destro che il sistema manda dopo il tasto non apre il
menu del foglio.

Le scelte valgono con **OK**: «Penna e dita aggiornate.».

Come la griglia, sono scelte di questo dispositivo, perché ogni tavoletta e
ogni mano premono a modo loro: non entrano nel file e si ricordano su questa
macchina, per tutti i disegni. La curva vale soltanto per la penna, l'unica
che misura la pressione. Il tratto scritto nel file ha la pressione già
curvata, quella che si è vista, così chi lo apre altrove lo vede uguale.

## La riga dei suggerimenti

Col fuoco nel disegno, la riga dei
suggerimenti della banda dice i tasti utili adesso, come nel prototipo
(`tools/editor/suggerimenti.ts`, porta `editors/core/hints.ts`):

| Che cosa si sta facendo | Che cosa dice la riga |
| --- | --- |
| un tracciato aperto con la Penna | «Invio finisci · ⌫ togli l'ultimo punto · un clic sul primo punto chiude» |
| i punti (Selezione diretta) | «Canc togli il punto · trascina un punto per spostarlo · Alt spezza la maniglia» |
| coi tasti di VectorCraft (Completo col motore) | «V selezione · A punti · P penna · Ctrl senza agganci · Ctrl Y contorni» |
| coi tasti di Fub | «V scegli · R rettangolo · E gomma · # griglia · Ctrl E torna a guardare» |

Una voce c'è solo se il suo tasto fa davvero quella cosa: la lettera di uno
strumento solo se lo strumento c'è (di Fub, o pronto nel motore); Invio e ⌫
del tracciato solo se lo strumento li prende (`claims_keys`); Canc dei punti
solo con punti scelti; «torna a guardare» coi tasti che la persona ha dato
alla Lettura. In un campo dove si scrive, in sola lettura e senza il fuoco
la riga lascia la parola agli altri.

## Nel file

L'angolo della vista, i tocchi e il menu non entrano nel file. Un tratto
disegnato sul foglio girato è scritto come sul foglio dritto, nelle
coordinate del disegno, e l'azimut della penna si misura dall'asse x del
disegno, non dello schermo ([Formato della scena](../reference/scene-format.md)).

## Chi monta l'editor

La vista girata sta in `apps/client/src/editors/spatial/view.ts`, coi conti
fra lo schermo e il disegno a ogni angolo; il menu radiale in
`tools/radial.ts`, la finestra «Penna e dita» in `tools/touch-dialog.ts`, i
gesti in `tools/editor/input.ts`. La curva della pressione non è dell'editor:
sta nel nucleo dell'inchiostro, in `apps/client/src/ink/input/pressure.ts`
(vedi [Inchiostro e strumenti](../architecture/ink-and-tools.md)).
Le due caselle e la curva sono `twist`, `taps` e `pen` nella griglia che
l'editor riceve e restituisce con `onGridChange`.

Non c'è niente da montare: la vista ruotata, i gesti e il menu radiale
ci sono nei due spazi, e per chi monta l'editor con le sue parti sono la parte «Vista
ruotata, gesti e menu radiale» ([Disegni, spazio di lavoro e barra](drawing-custom.md)).
