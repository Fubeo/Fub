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

### La banda del disegno

In fondo al foglio, dentro il riquadro come nel simulatore, una banda
(`chrome/banda.ts`, `role="toolbar"` «Vista e agganci») tiene in fila, da
sinistra: **Spazio** (lo spazio di lavoro e il suo menu), lo **zoom**, l'angolo
della vista (sempre nel Completo; nel Semplice solo con la vista girata, per
esempio da un gesto con due dita; un clic, o 5, la raddrizza), le misure («x 12
y 4» col puntatore sulla tavola, se no la misura della scelta, se no quella del
foglio: nell'unità del disegno, come i campi X e Y, aggiornate al più una volta
per fotogramma), che cosa è scelto («3 oggetti scelti», «Dentro Gruppo · Esc
per uscire»; con un oggetto solo il livello e il suo nome, senza scelta il titolo
del disegno), poi a destra **Aggancia**, **Navigatore** (nel Completo) e
**Viste** (griglia, aggancio alla griglia, nel Completo guide sensibili e solo i
contorni, passo della griglia e altro). La banda non c'è in sola lettura, in Lettura e nel riquadro compatto;
sotto i 640 px tiene solo le voci che ci stanno. Lo spazio di lavoro del disegno
sta qui e nella barra: la riga in fondo alla finestra non lo ripete. La lingua
che cambia rinomina le voci senza riaprire il disegno.

«Passo della griglia e altro…» apre il foglio **Spazio di lavoro, griglia e
guide**: lo spazio (Semplice o Completo) con la sua nota, gli interruttori della
griglia, dell'aggancio e, solo nel Completo, delle guide sensibili (le stesse di
≡ › Visualizza) e dei contorni, il passo
della griglia col campo a passi delle impostazioni (ai capi il pulsante resta
raggiungibile e dice che è spento), e **Sblocca tutto N** e **Mostra tutto N**
solo quando ci sono oggetti bloccati o nascosti che si possono cambiare.

Nella nota grigia in cima al menu ⋯ del riquadro il disegno dice lo zoom,
l'angolo della vista girata, la vista dei contorni e quanti oggetti ci sono o
sono scelti; le voci che si premevano (raddrizzare la vista, tornare al disegno
pieno, il menu dello zoom) sono azioni dello stesso menu.

Nel Disegno completo lo zoom apre un menu: ingrandisci, riduci, zoom al 100%,
adatta tavola alla finestra (la tavola di adesso; senza tavole, tutto), adatta
tutto alla finestra, e sotto un campo dove si scrive la percentuale. Un
valore fuori dai limiti della vista (dal 10% al 3200%) lo dice e lo zoom non
cambia. Il menu si apre con Invio o Spazio, le frecce vanno fra le voci, Esc lo
chiude e riporta il fuoco alla voce dello zoom. Negli altri spazi di lavoro e nel
Semplice, lo zoom della banda apre un menu corto: 50%, 100%, 200%, Adatta e
«Mostra la selezione» (Maiusc+2, spenta senza scelta). Gli stessi
comandi stanno in Ctrl+/ e nella ricerca dei comandi.

Con la barra fluttuante lo zoom sta anche nella barra in alto: Rimpicciolisci
(Ctrl −), la percentuale, Ingrandisci (Ctrl +) e Adatta (Maiusc 1); ai limiti
della vista il pulsante che andrebbe oltre si spegne, e nella barra stretta
restano solo la percentuale e Adatta. La percentuale apre un riquadro, come nel
prototipo: «Adatta» (Maiusc 1), «Inquadra la scelta» (Maiusc 2, spenta senza
niente di scelto) e le misure 25, 50, 100, 200 e 400%. «Adatta» resta segnato
finché la vista non cambia d'altro; se no è segnata la misura di adesso, quando
è una delle cinque. Un clic su una riga la fa e chiude il riquadro; Esc lo chiude
e rende il fuoco alla percentuale; aperto da tastiera, il fuoco ci entra.

Nel Disegno completo, ≡ › Visualizza ha la griglia («Mostra griglia» e
«Aggancia alla griglia», le stesse impostazioni del Semplice), «Aggancia ai
pixel», «Guide sensibili», «Aggancia al punto», «Aggancia a glifo», «Mostra
griglia trasparenza», il contorno, i righelli del bordo del foglio
(«Mostra righelli»), le [guide](drawing-rulers.md), «Nascondi bordi», «Nascondi
riquadro di delimitazione», «Nascondi tavole», «Mostra spazi vuoti pittura
dinamica», «Ruota vista», «Reimposta rotazione vista», che è spenta finché la
vista non è girata, «Vai alla tavola», spenta se il disegno non ha tavole, e la
[«Modalità di disegno»](drawing-layers.md). Le voci stanno in file, separate da
una riga: griglia e aggancio; guide sensibili e agganci del motore; trasparenza,
contorno e righelli; guide; bordi, riquadro, tavole e spazi vuoti; la croce di
precisione; la rotazione; la tavola da inquadrare; la modalità di disegno. Le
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

«Guide sensibili», «Aggancia al punto» e «Aggancia a glifo» sono gli
interruttori di VectorCraft, con i suoi valori di serie: le prime due accese, la
terza spenta. Valgono per gli strumenti del motore. Con le guide accese, un bordo
o un punto tirato vicino al bordo, al centro o a un punto di un altro oggetto ci
va sopra, e si vedono le linee della guida. Con le guide spente, «Aggancia al
punto» porta il punto preso sul punto più vicino di un altro oggetto; spente
tutte e due, il puntatore resta dov'è. Con la griglia che aggancia, le guide non
agiscono, come in VectorCraft. «Aggancia a glifo» arriva al motore, ma il motore
la usa solo con i testi.

La carta del disegno è quella dei PDF: segue il tema, oppure resta chiara,
scura o scura di notte (20–7), come scelto nella finestrella dello zoom di un
PDF. Sulla carta scura il disegno si vede ritinto al contrario, con le tinte
che restano le loro; il file salvato e l'esportazione non cambiano. Si ritinge
anche un'immagine messa nel disegno, come nel prototipo; le tavole sono fogli
della stessa carta, e un disegno senza pagina la prende su tutta la superficie.

La griglia di trasparenza mette la carta a scacchi, dove il foglio non ha un
fondo suo: un PDF di sfondo, con la sua pagina, la copre. «Nascondi bordi»
toglie il contorno di ogni oggetto scelto. «Nascondi riquadro di delimitazione»
toglie la cornice della selezione, le sue maniglie, le misure e il rotore: senza
maniglie non si ridimensiona né si gira la selezione con il mouse, ma la si
sposta ancora trascinandola. «Nascondi tavole» toglie alle carte
delle tavole il bordo, l'ombra e il nome: le carte restano, col loro fondo.
«Vai alla tavola» apre un dialogo con le tavole in ordine, che parte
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

Il navigatore si accende e si spegne dalla banda del disegno, con
«Navigatore» (acceso, il bottone resta segnato), o da Vista nel Semplice. La panoramica mostra tutto il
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

## Il cassetto degli strumenti

**Tutti gli strumenti**, in fondo alla colonna del Disegno completo, apre il
cassetto: un foglio largo accanto alla colonna. In testa il conto, il filtro
(trova anche il nome inglese dello strumento, senza maiuscole né accenti),
«Griglia e guide», «Passa al Semplice» e «Modifica la colonna…»; sotto, le
famiglie, che portano alla loro sezione; poi gli strumenti in colonne
(quattro, tre o due secondo la larghezza), ogni famiglia con il suo conto e
ogni strumento con il suo tasto, quello in uso segnato. Col motore il
cassetto elenca gli strumenti del motore, nelle famiglie della colonna;
senza, quelli di Fub. Freccia giù dal filtro entra nell'elenco, Esc chiude e
torna alla casella.

## Cercare un comando

`?` elenca i tasti dello spazio di adesso, e «Mostra tutto» quelli che il
Completo aggiunge. Un campo in cima cerca fra le righe, anche fra quelle tenute da parte;
«Che cosa è cambiato», chiuso sopra l'elenco, dice i tasti che hanno cambiato
posto: `H` è la Mano, `Spazio` tenuto la Mano, `Maiusc+F10` il menu
della selezione, `Ctrl+Y` i contorni.

`Ctrl+/` (e «Cerca» della barra, o «Cerca un comando…» del menu ≡) apre la
ricerca: un foglio che galleggia in alto, al centro del disegno, col campo e i
risultati sotto. Cerca fra gli strumenti, Annulla e Ripeti, le voci del menu
«Disegno» coi loro sottomenu, i pulsanti della barra e, con una selezione, le
azioni della sua barra. La palette dello Scrittoio resta `Ctrl+Maiusc+P`.

- **A ricerca vuota** mostra da dove cominciare: con una selezione «Per questa
  scelta» (le sue azioni), senza «Per cominciare» (gli strumenti nel Semplice,
  i comandi di base nel Completo); sotto, «Di recente» coi comandi usati da poco.
- **Scrivendo**, i risultati si dividono in Strumenti, Comandi e, nel Completo,
  Design (le voci dell'ispettore); le pastiglie in alto contano ogni tipo e
  filtrano. Le lettere trovate sono evidenziate; un nome che contiene la ricerca
  passa avanti alle lettere sparse.
- Ogni riga ha la figura dello strumento, il posto da cui viene e il tasto. Un
  comando che non vale per la selezione resta visibile, spento, col suo perché:
  le frecce lo saltano. Invio fa partire la riga accesa, Esc chiude e il fuoco
  torna al disegno.

Con il Disegno completo aperto la ricerca cerca fra i comandi del motore, dal
loro indice, in italiano e in inglese ([i tasti](drawing-keys.md)). Un comando
che vuole i valori del suo strumento o pannello (un punto, un colore, il nome
di un campione) non è fra i risultati né nel menu: si usa da lì. Il menu ≡
«Disegno» mostra gli stessi comandi a due piani, per gruppi, senza ricerca: una
voce spenta dice il perché a destra del nome, e le frecce la saltano. Se l'indice
non arriva, lo dicono tutti e due, con «Riprova». Finché nessuna funzione del
Completo è pronta, l'indice è vuoto e lo dicono anche loro.

La ricerca trova anche i pannelli, come «Campioni», «Sfumatura» o «Elaborazione
tracciati»: Invio apre la scheda Design o Risorse e porta il fuoco sulla sezione.
Una sezione che adesso non si vede è spenta e dice che cosa fare: scegliere un
oggetto, scegliere un testo o, per «Tavole», togliere la selezione. «Bacchetta
magica» sceglie lo strumento, che ha le opzioni nella sua fila.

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

L'angolo va da −180° a 180°, in senso orario. Sul foglio girato lo dice un
pulsante della banda in fondo, accanto allo zoom, e un clic lo raddrizza.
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

Attorno al puntatore si apre un anello a otto spicchi con Annulla, Ripeti,
strumenti e colori: vedi [Disegni, menu radiale](drawing-radial.md).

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
