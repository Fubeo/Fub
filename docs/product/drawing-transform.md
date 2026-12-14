# Disegni, trasformare

> **Per chi:** chi ridimensiona o ruota gli oggetti di un disegno.
> **Risultato:** sapere che cosa fanno le maniglie della cornice e i tasti
> che le accompagnano, e che cosa resta scritto nel file del
> [disegno](drawing.md).

Con lo strumento Selezione, in tutti e due gli spazi, gli oggetti scelti stanno in una
cornice: otto maniglie quadrate, una per angolo e una per lato, e sopra una
maniglia tonda, legata al lato in alto, che ruota. La cornice comprende il
contorno. Si vede finché il disegno si modifica, e si toglie di mezzo mentre
si sposta la selezione o si sceglie col riquadro
(`apps/client/src/editors/spatial/tools/frame.ts`).

## La cornice

- Un oggetto solo ha la sua cornice, che ruota con lui: un rettangolo girato
  di 30° si ridimensiona lungo i suoi lati, senza inclinarsi.
- Più oggetti hanno il riquadro che li contiene tutti. Dopo una rotazione la
  cornice resta girata con loro, e uno spostamento la porta con sé, finché la
  selezione o il disegno non cambiano in altro modo: rotazioni di fila girano
  attorno allo stesso centro.
- Le maniglie dei lati si nascondono quando la cornice, sullo schermo, è più
  corta di 32 pixel, così gli angoli restano facili da prendere. Una linea
  dritta, alta zero, ha soltanto le maniglie alle estremità e quella tonda.
- Sopra una maniglia il puntatore mostra il verso in cui ridimensiona,
  girato con la cornice, o la mano che ruota. Fuori dalla cornice una
  maniglia si prende entro 8 pixel dal suo centro col mouse, 10 con la penna
  e 22 col dito; dentro, entro 6. Dentro una cornice più corta di 24 pixel
  vince l'oggetto, che si sposta.
- Il segno di un collegamento scelto si scosta in alto a destra, per lasciare
  libera la maniglia del suo angolo.

## Ridimensionare

- Una maniglia d'angolo tira due bordi, una di lato un bordo solo; il bordo
  opposto resta fermo, e con `Alt` resta fermo il centro.
- Gli angoli tengono le proporzioni dei gruppi, dei collegamenti, dei tratti
  a penna, dei testi e delle immagini, che deformati non sarebbero più loro.
  Le forme le tengono con `Maiusc`; per gli altri `Maiusc` le lascia libere.
- Un [testo in area](drawing-typography.md#il-testo-in-area) si scala come
  ogni oggetto: la parte che ne cambiava la larghezza se n'è andata col
  livello Esperto (decisione 0231).
- Con l'aggancio alla griglia, a cornice dritta, il bordo tirato va sulla
  riga più vicina. Conta la geometria, senza il contorno, come negli
  spostamenti; `Ctrl` o `⌘` lascia libero.
- Un lato non scende sotto un'unità, e l'oggetto non si ribalta tirando oltre
  il bordo opposto.
- Mentre si tira, sotto la cornice si leggono le misure, contorno compreso;
  alla fine si annunciano, per esempio «Misure: 150 × 75.».
- Mentre si sposta, accanto al puntatore (14 px a destra, 18 sotto, mai
  fuori dalla vista) si legge dove arriva l'angolo in alto a sinistra di ciò
  che si porta, per esempio «X 79 · Y 64», contorno compreso; sopra il
  puntatore la pastiglia dice di quanto ci si è mossi. Mentre si disegna un
  rettangolo o un'ellisse lo stesso posto dice larghezza × altezza; una linea
  o una freccia, la lunghezza e l'angolo, contato da destra in senso
  antiorario («42,4 · 45°»). Lasciato il gesto, la scritta sparisce. Con gli
  strumenti del motore (Disegno completo) le misure le disegna il motore.

## Spostare nel Semplice

Come il prototipo (`svg-v27.js`, `svzMoveLive`, `svzAltCopy`, `svzRepeat`):

- Mentre si sposta una selezione, accanto al puntatore la pastiglia dice di
  quanto ci si è mossi, con le frecce per il verso e i valori come la banda
  (un decimale al più, la virgola: «→ 12  ↓ 24,5»). In cima alla tavola un
  suggerimento ricorda i tasti: «Alt lascia una copia · Maiusc dritto»; con
  Alt tenuto diventa «Alt Lasci una copia · poi Ctrl D la ripete». Il
  suggerimento sta in alto come nel prototipo (il piano lo diceva in basso).
  Le due scritte non vanno allo screen reader mentre si trascina: al
  rilascio parla l'annuncio.
- Con Alt tenuto al rilascio gli oggetti restano dov'erano e nasce una copia
  spostata, in un passo di annulla «Copia spostata» («Copie spostate» per
  più oggetti); la selezione passa alla copia. Uno spostamento nullo non copia. Il prototipo ne fa due passi
  (duplica, poi sposta): qui è uno solo, così un annulla toglie la copia.
- `Ctrl+D` ripete l'ultima mossa: dopo una copia ne fa un'altra allo stesso
  passo, dopo uno spostamento sposta di nuovo («Ripetuto lo spostamento»).
  Senza un'ultima mossa `Ctrl+D` duplica accanto, come Duplica. Ripete solo
  il tasto: i pulsanti «Duplica» (la barretta, le azioni rapide) duplicano
  sempre. L'ultima mossa si dimentica cambiando selezione, strumento o
  annullando.
- Maiusc tenuto sposta dritto: lo scarto resta sull'asse più lungo, in
  orizzontale o in verticale.
- Vale anche quando la Selezione passa dal motore del disegno: la pastiglia
  segue l'anteprima del motore (griglia e guide comprese), e con Alt il gesto
  del motore si annulla e la copia la scrive l'editor, dove è il puntatore
  anche se l'anteprima del motore non l'ha ancora raggiunto. Senza Alt
  l'ultima mossa è quanto il motore ha spostato davvero gli oggetti: un esito
  che non li sposta non lascia niente da ripetere. Maiusc arriva al motore
  come punto già dritto, perché il motore non lo usa per spostare.

## Ruotare

- La maniglia tonda ruota la selezione attorno al centro della cornice.
- L'angolo si ferma da solo su un angolo retto quando ci passa a meno di
  1,5°; `Ctrl` o `⌘` lo lascia libero, a decimi di grado.
- Con `Maiusc` l'angolo che l'oggetto avrà va a multipli di 15°, contati
  dall'orizzontale e non da dove si è partiti.
- Mentre si ruota, sotto la cornice si legge quell'angolo; alla fine si
  annuncia di quanto si è ruotato e in che senso, per esempio «Rotazione di
  90° in senso orario.».

## Da tastiera

`]` ruota la selezione di 15° in senso orario e `[` in senso antiorario; `}` e
`{` di 90°. Valgono come si scrivono, anche con `AltGr`: su una tastiera
italiana sono `AltGr++` e `AltGr+è`, con `Maiusc` per le graffe. Con `Ctrl` le
parentesi restano all'ordine, come dice «Disporre» in [Disegni](drawing.md).
Come per le frecce, i colpi di fila si annullano insieme.

## Nel disegno completo

Nel menu ≡ › Oggetto › Trasforma del Disegno completo ci sono Sposta, Ruota,
Rifletti, Scala e Inclina. Ciascuna apre una finestra con l'anteprima sul
foglio. Scala accetta da 0,01 % a 10000 %: un numero fuori dai limiti è in
errore accanto al campo, e OK resta spento. Ripeti trasformazione applica di
nuovo l'ultima. Con un oggetto bloccato nella selezione il comando non parte,
e la frase dice di sbloccarlo o toglierlo dalla selezione.

Nella colonna, il gruppo «modificare» ha Ruota, Rifletti, Scala e Inclina come
strumenti. Con uno di loro un clic senza trascinare sulla tavola apre la finestra
del suo comando, sulla selezione: senza selezione la finestra non si apre e si
dice «Scegli un oggetto.». Il clic non cambia il centro: Ruota, Rifletti, Scala
e Inclina lavorano attorno al centro della selezione, che la finestra non chiede
(il suo comando non ha un punto). Un trascinamento sulla tavola con lo strumento
trasforma la selezione attorno a quel centro, e il rilascio è un solo passo di
annulla. Con un oggetto bloccato nella
selezione il gesto è rifiutato, con la stessa frase della finestra.

Nella stessa casella c'è la **Trasformazione libera** (`E`): si trascina una
maniglia della cornice per scalare (`Maiusc` proporzionale, `Alt` dal centro),
dentro per spostare, appena fuori da un angolo per ruotare; `Ctrl` su una
maniglia di lato inclina lungo quel lato.
Nella riga delle opzioni in alto, come nel riquadro di VectorCraft, ci sono
**Vincola** (come tenere `Maiusc`: scala proporzionale, spostamenti e rotazioni
a 45°) e i tre modi: Trasformazione libera, Distorsione prospettica (gli angoli
si muovono a coppie lungo il loro lato) e Distorsione libera (ogni angolo per
conto suo). Vincola vale solo nel primo modo, e negli altri è spenta. `Ctrl` su
un angolo deforma anche nel modo libero, come nell'Illustrator classico.

Nella stessa casella c'è **Rimodella**: si prende il contorno di un oggetto
scelto in un punto qualsiasi, entro 4 pixel, e lo si tira. Lì nasce un punto
nuovo che segue il puntatore, e i punti vicini lo seguono un poco, come in
VectorCraft; `Maiusc` tiene la direzione a multipli di 45°, `Esc` lascia tutto
com'era. Un tiro lontano dal contorno non cambia niente, e un tratto della
penna di Fub non si rimodella: lo si dice.

Sempre lì c'è **Altera marionetta**, come in VectorCraft: con un oggetto scelto
mostra subito gli spilli automatici, al centro e alle estremità. Un clic
sull'oggetto aggiunge uno spillo, `Maiusc` ne sceglie più d'uno; trascinare uno
spillo sposta quelli scelti e piega l'oggetto, mentre gli altri lo tengono
fermo. `Alt` trascinando vicino a uno spillo gira l'oggetto attorno a lui, e
`Canc` toglie gli spilli scelti. Ogni deformazione riparte dalla forma di
partenza: riportare lo spillo dov'era ridà l'oggetto com'era. Gli spilli restano
finché resta scelto lo stesso oggetto, ma il file non li salva.

Nella casella «Larghezza» ci sono i sette **pennelli che deformano**, come in
VectorCraft: Altera spinge il contorno nel verso in cui si trascina, Vortice lo
avvolge, Contrai lo stringe verso il centro del pennello, Gonfia lo allarga,
Smerla, Cristallizza e Grinza lo increspano. Con una selezione cambiano solo
gli oggetti scelti; senza, tutto ciò che il pennello tocca. Il tiro intero è un
passo di annulla, e `Esc` lo lascia com'era. Un tiro che non tocca niente non
cambia niente, e un tratto della penna di Fub non si deforma: lo si dice.

La prima della casella è la **Larghezza**, come in VectorCraft: trascinata dal
contorno di una linea la allarga (o la stringe) in quel punto, e la linea
cambia spessore lungo il percorso; con `Alt` si muove un lato solo. Un clic
sul centro di un punto lo sceglie, `Maiusc` ne aggiunge altri; `Canc` (o
Backspace) toglie i punti scelti e `Esc` toglie la scelta. I punti restano
scelti da un gesto all'altro. Il file tiene la linea come contorno pieno e il
profilo nella ricetta, che si riapre e si modifica ancora.

Come in VectorCraft, rettangoli, ellissi, cerchi e poligoni si comportano da
tracciati: con la Selezione diretta se ne spostano i punti, e la
Trasformazione libera li distorce. Una forma deformata diventa un tracciato al
suo posto nel file, con lo stesso id, gli stessi colori, il titolo e gli altri
attributi; annulla la riporta com'era, byte per byte. Una forma solo spostata,
scalata o ruotata resta quella che era. Una linea, un tracciato in un file con
uno stile CSS o una forma con una freccia non si deformano, e lo si dice.

La sezione Trasforma, nella scheda Design, è il pannello Trasforma di
VectorCraft. Il punto di riferimento (una griglia di nove posti, di serie il
centro) dice quale punto del riquadro sono X e Y e attorno a quale punto
girano rotazione, inclinazione e riflessi. Il riquadro lo legge Ispeziona
documento (`transformBox`): segue la rotazione dell'oggetto, e le misure sono
quelle della scena anche quando la radice del file è scalata. Larghezza e
altezza tengono le proporzioni col lucchetto acceso (preferenza
`constrainProportions` del motore) o confermando con Ctrl+Invio; Alt+Invio
applica il valore a una copia. La rotazione è l'angolo del riquadro, in senso
antiorario, e parte solo se cambia; l'inclinazione si scrive di quanto
inclinare, da 0 (fra -90° e 90°, esclusi). Ci sono gli angoli pronti (rotazione
ogni 45°, inclinazione ogni 15° fino a 60°), Rifletti in orizzontale e in
verticale, Reimposta riquadro e le caselle Scala angoli e Scala tratti, che
cambiano le preferenze del motore. Sotto ci sono le proprietà della forma viva
scelta (rettangolo, poligono, ellisse, angoli di un tracciato: vedi
`drawing-shapes.md`), lette da Ispeziona documento (`liveShape`). Senza una selezione i comandi sono spenti;
il lucchetto e le caselle no. Senza motore i campi mostrano le misure della
vista, nell'unità del pannello. Nel Disegno completo «Posizione e misure» e i
gruppi Distribuisci non ci sono: li dà questa sezione e la sezione Allinea.

Nel menu ≡ › Oggetto › Disponi ci sono le sette voci che dispongono gli oggetti
scelti: Disponi in griglia, Scambia oggetti, Sostituisci con l'oggetto superiore,
Imposta dimensione di ciascuno, Raggruppa oggetti sovrapposti, Opacità casuale e
Ordina oggetti. Disponi in griglia mette gli oggetti in righe e colonne a partire
dall'angolo in alto a sinistra della selezione, con una cella per il più largo
della colonna e il più alto della riga. Scambia oggetti vuole esattamente due
oggetti; Sostituisci con l'oggetto superiore, Raggruppa oggetti sovrapposti e
Ordina oggetti ne vogliono almeno due; le altre bastano a una selezione. Imposta
dimensione di ciascuno e Opacità casuale aprono una finestra: larghezza e altezza
(con «Proporzionale» l'altezza segue), oppure minimo, massimo e seme. Lo stesso
seme, sugli stessi oggetti nello stesso ordine, dà la stessa scelta. Con un
oggetto bloccato o con un inchiostro di Fub il comando non parte, e la voce dice
perché; se non cambia niente, non parte.

Trasforma singolarmente (Oggetto › Trasforma, T13 giro 7) sposta, scala e ruota
ogni oggetto della selezione attorno al proprio centro, con la sua finestra e
l'anteprima: la scala orizzontale e verticale da 0,01 % a 10000 %, lo spostamento
in pt e l'angolo in gradi. Un valore fuori dai limiti è in errore accanto al
campo, e la scala a zero è rifiutata.

Sposta leggermente, Distorci e le forme dal vivo non ci sono ancora: le forme
dal vivo aspettano T27.

## Che cosa si scrive

Ogni gesto è un passo di annulla, «Ridimensionamento» o «Rotazione», e scrive
un `transform` sugli oggetti, come la trasformazione in numeri del spazio
Completo: la forma resta scritta com'era, lo spessore del contorno segue la
scala, e la pagina cresce se un oggetto ne esce. Un tocco su una maniglia,
senza tirarla, non cambia niente, ed `Esc` a metà del gesto lascia tutto
com'era. Se un oggetto diventerebbe troppo piccolo per scriverne la
trasformazione, niente cambia, e lo si sente dire.
