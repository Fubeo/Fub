# Disegni, unità e guide

> **Per chi:** chi disegna su misura, in millimetri per la stampa o in pixel
> per lo schermo, e chi apre un disegno con le guide.
> **Risultato:** sapere come l'unità del documento cambia ciò che si legge e
> si scrive, che cosa succede alle guide che un disegno porta, e come si
> misura e si quota.

Il [disegno](drawing.md) ha la sua unità di misura, che vale per i campi e
per ciò che l'editor dice. Le **guide del documento**, linee orizzontali e
verticali scritte nel file, restano dove sono quando un disegno le porta,
scritte da un altro programma o da una versione precedente. Il Semplice, e il
Completo senza motore, non le mostrano, non le creano e non le cambiano
(decisione 0231). Le unità sono in
`apps/client/src/editors/spatial/tools/rulers.ts`.

Il **Completo** col motore le riporta come in VectorCraft
(`apps/client/src/editors/spatial/tools/editor/guide-linee.ts`):

- si vedono sopra il disegno, in ciano; una guida di tavola corre solo
  sulla sua tavola, una bloccata nel file è tratteggiata, e la guida di un
  livello nascosto non si vede;
- una guida nuova si tira dal righello in alto (orizzontale) o a sinistra
  (verticale), con qualunque strumento; con Alt cambia asse, con Maiusc si
  aggancia alle tacche del righello; con lo strumento Tavola è della tavola
  sotto il puntatore; lasciata sopra un righello non nasce; Esc a metà
  trascinamento la annulla;
- con gli strumenti di selezione una guida si prende e si sposta (il
  cursore lo dice), con Alt se ne lascia una copia, e lasciata sopra un
  righello si toglie; Esc a metà la riporta dov'era, come fa un cambio
  delle guide che arriva da un altro riquadro;
- un clic su una guida la sceglie (si colora come la selezione e toglie gli
  oggetti scelti), Maiusc+clic ne aggiunge un'altra o la toglie, un clic
  fuori dalle guide le lascia; trascinarne una sposta tutte le scelte, Canc
  le toglie dal disegno e le frecce le spostano del passo della tastiera
  (Maiusc dieci passi, Alt una copia che resta scelta). La scelta vale per
  la vista, non per il file: una guida aggiunta o tolta, un oggetto scelto,
  **Guide** o **Blocca guide** la svuotano. Guide e oggetti non si scelgono
  insieme, e il riquadro di selezione non prende le guide;
- in Visualizza, **Guide** le nasconde e le rimostra, e **Blocca guide** le
  lascia vedere senza che si prendano; tutte e due valgono per la sessione,
  non per il file;
- **Crea guide** (Visualizza, Ctrl+5) fa dei tracciati e delle forme scelti
  delle guide: spariscono dal disegno e si vedono in ciano, con la loro
  forma, come le altre guide; senza niente di scelto non fa nulla.
  **Rilascia guide** le riporta oggetti; senza niente di scelto rilascia
  tutti i tracciati-guida del disegno. Un tracciato-guida non si prende
  ancora sul foglio, e non si esporta.

## I segni sopra il disegno

Mentre si lavora, sopra il disegno compaiono segni che non sono nel file
(`painter/overlay.ts`, `motore/tracciati.ts`, `motore/punti-diretti.ts`), come
nel prototipo:

- le **guide sensibili** del motore, mentre si sposta o si disegna, sono una
  riga di un pixel nel colore delle guide del tema, 8 px più lunga dei due
  oggetti che allinea, con una crocetta su ogni capo; il punto a cui il gesto
  si aggancia è un cerchio vuoto;
- con la Selezione diretta, un punto d'angolo è un quadratino e un punto
  morbido (le due maniglie in fila) un cerchio; le righe verso le maniglie
  sono sottili, nel colore della selezione e un po' trasparenti, e le
  maniglie sono cerchi di 4 px;
- la linea che il tratto della penna seguirà è tratteggiata e un po'
  trasparente;
- mentre si sposta la scelta il cursore è quello che sposta, anche fuori dalla
  forma presa; sulle zone che ruotano (gli strumenti del motore che lo dicono)
  è la freccia che gira.

## L'unità del documento

L'unità si sceglie fra pixel, millimetri, centimetri, pollici e punti, nel
campo **Unità** della sezione «Documento» delle
[proprietà](drawing-properties.md). Un pollice vale 96 pixel, 25,4 millimetri e 72 punti, come nei fogli di stile. Cambiarla
è un passo di annulla, si annuncia, «Il documento ora misura in
millimetri.», e il disegno resta com'è: cambia soltanto come si leggono e si
scrivono le misure. Col Completo e il motore, `Ctrl+Alt+Maiusc+U` (Cambia
unità, come in VectorCraft) passa all'unità successiva, nell'ordine punti,
pollici, millimetri, centimetri, pixel, e dai pixel torna ai punti.

Nell'unità del documento ci sono:

- i campi di «Posizione e misure» e della misura della pagina, col nome che
  dice l'unità, «Larghezza (mm)»;
- il passo della griglia, che ogni unità ricorda per conto suo: 1, 2, 5, 10
  o 20 millimetri, da 5 la prima volta; 0,2, 0,5, 1, 2 o 5 centimetri, da
  0,5; un sedicesimo, un ottavo, un quarto, mezzo pollice o un pollice, da un
  quarto; 6, 12, 18, 36 o 72 punti, da 12; in pixel restano quelli di
  sempre;
- le misure che si leggono accanto al puntatore e quelle che si dicono:
  «Misure: 20 millimetri × 10,6 millimetri.», e le coordinate del cursore;
- le stesse misure quando le scrive il motore del Completo (la Misura, le
  forme, i raggi, le distanze dell'aggancio, le aree in unità al quadrato),
  coi numeri nella lingua dell'interfaccia.

Lo spessore del contorno, la dimensione del testo e gli angoli restano nelle
loro unità.

## Lo strumento Misura

Nel Completo, nella casella del Contagocce, c'è la **Misura**, come in
VectorCraft: si trascina da un punto a un altro e accanto alla fine si
leggono la distanza, l'angolo e gli spostamenti in orizzontale e in
verticale; con Maiusc la linea va a passi di 45°, e senza si aggancia come
gli altri strumenti. Il disegno non cambia e non c'è un passo di annulla. La
linea e le misure restano sul foglio fino alla misura dopo; Esc a metà
trascinamento la annulla e riporta quella di prima, e un altro strumento le
toglie. Con «Etichette delle misure» spenta resta solo la linea. A uno zoom
fatto dopo, le scritte si rifanno alla scala nuova, come i segni del
passaggio di «Misura e ispeziona».

Accanto c'è **Misura e ispeziona**, che VectorCraft ha in più: il
trascinamento misura come la Misura, e la misura resta allo stesso modo. Il
mouse che passa sopra un tracciato, senza premere, ne legge accanto al
puntatore se è aperto o chiuso, quanti punti ha, la lunghezza del segmento e
del tracciato, l'area che chiude, il raggio di curvatura e la direzione in
quel punto; sopra un punto anche il suo angolo e le maniglie. Il segmento
sotto il mouse si illumina. Il disegno non cambia.

## Lo strumento Quota

Nella stessa casella c'è la **Quota**, come in VectorCraft: lascia nel
disegno la misura di un lato, di un angolo o di un cerchio, con le linee di
estensione, le frecce e il numero.

- **Col trascinamento.** Sopra un lato (lineare), un angolo (angolare) o un
  cerchio o un arco (radiale) si trascina verso l'esterno; il rilascio posa
  la quota.
- **Coi clic.** Due punti (lineare) o due lati diritti (angolare), poi un
  clic posa la quota; un clic su un cerchio ne dà il raggio. Esc annulla
  senza lasciare niente.
- **La fila dello strumento** sceglie il tipo (Lineare, Angolare, Radiale) e
  apre «Opzioni quota…», lo stile delle quote nuove: unità, decimali, scala
  «disegno:reale» (1:10 scrive 10 per ogni unità del foglio), linea, frecce,
  linee di estensione e testo. La finestra non manda un valore fuori dai
  limiti e spegne OK con una scala sbagliata.
- **Il numero** è la misura della scena, come nel resto di Fub: 96 pixel sono
  un pollice, 25,4 mm o 72 punti, anche se il foglio ha un'altra scala.
  L'unità è quella delle opzioni, all'inizio i punti, e non segue quella del
  documento. Una quota disegnata quando Fub contava 72 pixel per pollice
  tiene il numero di allora finché non la si cambia o non si usa «Applica a
  tutti».
- **La sezione «Quota» del Design** c'è quando ogni oggetto scelto è una
  quota: cambia la distanza della linea dall'oggetto misurato, apre le
  opzioni della prima quota (OK le manda a tutte le scelte) e «Applica a
  tutti» copia lo stile della prima su ogni quota del disegno. Ogni cambio è
  un passo di annulla.

Nel file una quota è un gruppo di linee, tracciati e testo, con la sua
ricetta nei metadati: si riapre come quota, con le sue opzioni. Il legame
con l'oggetto misurato non si scrive nel file: una quota riaperta non segue
l'oggetto quando cambia.

## Nel file

Le guide e l'unità sono attributi della radice: `fub:guides="x 120; y 340.5
locked"` e `fub:units="mm"`. I pixel sono l'unità di serie e non si scrivono.
Fub non tocca `fub:guides`: i cambi agli oggetti lo lasciano com'era. La
grammatica è in [Formato della scena, unità e
guide](../reference/scene-format-rulers.md).
