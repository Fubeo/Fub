# Disegni, proprietà

> **Per chi:** chi vuole vedere e scrivere coi numeri com'è fatto ciò che ha
> scelto, e come è fatto il disegno.
> **Risultato:** sapere che cosa c'è nel pannello delle proprietà, come vi si
> scrive un valore, e dove sta la barra della selezione.

In tutti e due gli spazi di lavoro il [disegno](drawing.md) ha il pannello
delle proprietà, nella scheda «Design» dell'ispettore. Con una selezione dice com'è fatta e come si vede,
in campi che si scrivono: posizione e misure, colori e contorno, il testo,
come disporla. Senza selezione dice com'è fatto il disegno: la pagina,
l'unità di misura, la descrizione e come si vede il foglio.
Nello Scrittoio il pannello sta nella scheda **Design** dell'ispettore, a
destra; le altre schede del disegno sono Livelli (l'albero degli oggetti),
Cronologia e Accessibilità. Dove l'editor
tiene i pannelli con sé, come nei test, il pannello sta con l'albero degli
oggetti, sotto di lui, e su un riquadro stretto va sotto il foglio
(`apps/client/src/editors/spatial/tools/properties.ts`, i campi in
`apps/client/src/editors/spatial/tools/fields.ts`).

## Aprirlo

«Proprietà», nella barra, apre e chiude il pannello. `Invio` sul foglio, o su
una riga dell'albero degli oggetti, porta il fuoco al primo campo che si
scrive, e apre il pannello se è chiuso; `Esc` riporta il fuoco al foglio.

La prima volta il pannello si apre da solo se l'editor è largo almeno 36 rem,
576 pixel coi caratteri di serie, e resta chiuso su uno schermo più stretto,
dove il foglio ha bisogno di tutto lo spazio. Aprirlo o chiuderlo è una
scelta della vista, come la griglia: non entra nel file e si ricorda su
questa macchina. Chi monta l'editor la legge e la sceglie in `grid.panel`,
con `grid`, `setGrid` e `onGridChange`.

## In cima al pannello

Sopra le sezioni il pannello ha una testa che cambia con la selezione
(`apps/client/src/editors/spatial/tools/editor/chrome/design-testa.ts`).

- **Con una selezione**, le azioni rapide: Duplica; Raggruppa (da due oggetti
  in su) o Separa (un gruppo da solo); Allinea al centro (da due in su); In
  primo piano; Ruota…; Blocca e Nascondi. Sotto, «Scegli quelli uguali»
  (stesso tipo, stesso riempimento e stesso contorno, saltando bloccati e
  quelli che non si scelgono) e «Inverti la scelta»; poi «Tutto per questa
  scelta», col numero dei suoi comandi. Accanto a ogni azione c'è il suo
  tasto, quello vero della mappa dei tasti.
- **Ruota…** nel Semplice apre una finestrella in mezzo alla tavola
  (`apps/client/src/editors/spatial/chrome/ruota.ts`): l'angolo in un campo a
  passi di 15°, di serie 90°, che si scrive anche a mano con la virgola; Ruota
  (o Invio) gira la scelta attorno al suo centro in un passo di Annulla, 0° non
  fa niente, un testo che non è un numero lascia l'angolo di prima; Annulla, Esc
  o un clic fuori chiudono. Nel Completo col motore apre la finestra di
  `object.rotate` del motore; senza motore porta al campo della rotazione (o
  gira di 90° dove il campo non c'è).
- **Tutto per questa scelta** apre accanto al pulsante un foglio a tre colonne
  (`apps/client/src/editors/spatial/chrome/tutto-per.ts`), titolato col nome
  dell'oggetto scelto o «N oggetti»: una sezione per posto (Disponi, Appunti,
  Stili, Scelta, Nome, Blocca e nascondi, Isola), riempite a turno nella colonna
  più corta. Ogni riga ha il suo tasto; una spenta dice perché. Un clic o Invio
  esegue e chiude, Esc chiude e rende il fuoco al pulsante; se la scelta cambia
  il foglio si chiude. Nel Completo col motore le righe sono i comandi del
  motore che vogliono una scelta (quelli che senza scelta dice spenti per
  «Scegli un oggetto», `vociTuttoPer` in `completo/comandi.ts`), ognuno nella
  sezione del menu dove abita e col suo stato sulla scelta di adesso; arrivano
  dopo una domanda al motore, e finché non arrivano valgono quelle del client.
- **Senza selezione**, il foglio: le misure della pagina, quanti oggetti si
  possono scegliere e i colori usati, dal più usato. Un clic su un colore apre
  i campioni (gli altri colori del disegno e la tavolozza) e lo cambia
  ovunque, riempimenti e contorni, in un solo passo di Annulla; gli oggetti
  bloccati restano come sono e l'annuncio lo dice. Sotto, «Comodità» apre tre
  scorciatoie da ricordare.

In sola lettura la testa resta: le azioni che cambiano il disegno si vedono
spente, col perché nel suggerimento e detto a chi ascolta; scegliere quelli
uguali, invertire la scelta e «Tutto per questa scelta» restano accesi. Senza
scelta il foglio si legge, coi colori usati spenti. Le azioni passano dagli
stessi comandi della barra e del menu: niente di nuovo da annullare o da
salvare. Nel Completo col motore sono i comandi del motore (`edit.duplicate`,
`object.group`, `object.ungroup`, `align.horizontalCenter`,
`object.arrange.bringToFront`, `object.lock`, `object.hide`,
`select.same.fillAndStroke`, `select.inverse`); col motore fermo le fa il
client, che fa lo stesso sul modello.

## Le sezioni

Il pannello ha in cima ciò di cui parla, «Rettangolo», «3 oggetti» o «Il
disegno», e sotto le sezioni. L'intestazione di una sezione è un
pulsante che la apre e la chiude; le sezioni chiuse si ricordano con la vista,
in `grid.closed`. Una sezione senza niente da mostrare non c'è.

Col Disegno completo acceso, in coda al pannello ci sono anche le sezioni
che le famiglie del motore portano per il Design (il documento, la griglia,
le tavole): arrivano nell'ordine della mappa e si vedono o no secondo la
selezione. Il colore di Riempimento e Contorno, col Completo acceso, si
cambia dalla sua sezione «Colore» ([Disegni, colori](drawing-colors.md#nel-disegno-completo)):
i due campi del colore escono dal pannello. Spessore e Tratteggio passano alla
sezione «Contorno» del Completo, che fa come il pannello Contorno di
VectorCraft: limite dell'angolo, contorno al centro, dentro o fuori (solo su
forme chiuse), tratteggio con tre coppie trattino/spazio, esatto o adattato
agli angoli, punte di freccia del motore con scala e allineamento; i valori
che non si leggono dalla vista li legge dal motore. Del Contorno del pannello
restano le punte di Fub, nella sezione che lì si chiama «Punte». Il carattere e l'allineamento di un testo si cambiano dalle sezioni
«Carattere» e «Paragrafo» ([Disegni, tipografia](drawing-typography.md#nel-disegno-completo)):
Carattere, Dimensione, Peso, Spaziatura e Allineamento escono dal pannello,
Enfasi, Stile e Interlinea restano. Senza il Completo acceso il pannello è
quello di sempre.

- **Posizione e misure.** X e Y sono l'angolo in alto a sinistra della
  cornice, anche di un oggetto ruotato; Larghezza e Altezza le misure lungo i
  suoi lati, contorno compreso, quelle che si leggono mentre si tira una
  maniglia ([Disegni, trasformare](drawing-transform.md)); Rotazione l'angolo
  del suo lato in alto. Più oggetti hanno il riquadro che li contiene, finché
  non ruotano insieme. Il lucchetto «Mantieni le proporzioni» parte chiuso se
  fra gli oggetti scelti c'è un gruppo, un collegamento, un tratto a penna, un
  testo o un'immagine, che deformati non sarebbero più loro, e aperto per le
  sole forme; aperto o chiuso a mano, resta così finché la selezione non
  cambia. Il lato di una linea dritta, alto zero, si legge e non si scrive.
- **Disponi.** Allineare i bordi e i centri, distribuire in orizzontale e in
  verticale, e l'ordine, come la barra «Disponi» di [Disegni](drawing.md). Un
  comando che adesso non serve resta raggiungibile, sbiadito, e dice perché.
- **Aspetto.** L'Opacità. Gli effetti e la fusione che un disegno porta si vedono sul
  foglio e non stanno nel pannello ([Disegni, effetti e
  fusione](drawing-effects.md)).
- **Trasparenza**, solo col Disegno completo, e al posto della sezione Aspetto,
  che lì non c'è: l'Opacità in percento e il Metodo di fusione dell'oggetto
  scelto, come la sezione Trasforma. I valori sono quelli del pannello; scrivere
  un valore cambia il file di un passo di Annulla. Con niente di scelto i campi
  sono spenti; con più oggetti di metodi diversi il metodo dice «Più valori», e
  non si sceglie. Le maschere d'opacità, il gruppo a foratura e la fusione
  isolata non ci sono ancora.
- **Contorno**, solo col Disegno completo: lo Spessore, gli Estremi (Piatti,
  Arrotondati, Sporgenti), gli Angoli (Vivi, Arrotondati, Smussati), il Limite
  dell’angolo (solo con gli angoli vivi) e l’Allineamento: al centro, o
  all’interno e all’esterno se ogni oggetto scelto è una forma chiusa.
  «Tratteggiato» apre tre coppie di Trattino e Spazio, con le lunghezze esatte o
  adattate ad angoli ed estremità; spento, il contorno torna pieno. Le punte
  d’inizio e di fine si scelgono e si scambiano; con almeno una punta si
  cambiano la loro scala, legata o no fra le due, e il loro allineamento. Lo
  spessore e le lunghezze non scendono sotto zero: un valore negativo diventa
  zero, e uno sopra 1000 porta a 1000. Lo stesso spessore che c’è già non fa
  nessun passo di Annulla. Un oggetto senza contorno ha la sezione spenta, che
  dice dove darglielo: in «Colore». Con niente di scelto, con soli testi o
  tratti dell’Inchiostro, che un contorno non l’hanno, o con un oggetto
  bloccato, la sezione è spenta e dice perché; valori diversi fra gli oggetti
  scelti dicono «Più valori». Ogni cambio è un passo di Annulla. Il profilo
  dello spessore non c’è ancora.
- **Sfumatura**, solo col Disegno completo: la sfumatura, lineare o radiale,
  del Riempimento o del Contorno, scelti in «Colore». Un colore pieno ha
  «Crea una sfumatura», che lo fa sfumare dal bianco al nero; il pulsante
  «Sfumatura» della sezione Colore fa lo stesso con l’ultima sfumatura usata,
  sul lato attivo. Poi il Tipo, l’Angolo, una striscia coi colori e i punti:
  per ognuno il colore, «Togli», la Posizione e l’Opacità in percento.
  «Aggiungi punto» ne mette uno a metà dello spazio più largo, «Inverti»
  rovescia l’ordine; una sfumatura tiene almeno due punti. L’Angolo è in
  gradi, in senso orario come la Rotazione: 0° va da sinistra a destra, 90°
  dall’alto in basso (il motore conta in senso antiorario, e la sezione gira il
  segno). La sfumatura si scrive nel file come una sfumatura privata
  dell’oggetto ([Disegni, sfumature](drawing-gradients.md)); quella di prima, se
  nessuno la usa più, se ne va. Il testo non prende una sfumatura, che il file
  SVG non scrive sui caratteri; un oggetto bloccato spegne la sezione e dice
  perché; con oggetti di punti diversi i punti non si cambiano, il tipo e
  l’angolo sì, per tutti. Ogni cambio è un passo di Annulla.
  In fondo, «Preimpostate» (chiuse finché non si aprono): una scelta per temi
  (Spettro, Cielo, Neutri, Due toni, Bagliori radiali, Metalli, poi le
  Salvate) con la sua striscia, e «Applica», che la dà al colore mostrato con
  un passo di Annulla, anche a un colore pieno. Con una sfumatura sola mostrata,
  un nome e «Salva» (o Invio) la tengono fra le Salvate, per tutti i disegni e
  fuori dal file; un nome vuoto o già preso lo dice senza salvare. Una salvata
  ha «Elimina». Lo strumento Sfumatura della colonna (G) disegna la sfumatura
  sulla tela: si trascina dall’inizio alla fine, sull’oggetto scelto, con la
  guida del motore mentre si trascina; un trascinamento è un passo di Annulla.
- **Riempimento**, con la parte «Colori personalizzati»: il colore che
  riempie gli oggetti, con sotto il contrasto con la carta.
- **Contorno.** Il colore, con la parte «Colori personalizzati», lo
  Spessore e il Tratteggio (col Completo acceso stanno nelle sue sezioni, e qui
  restano le punte, sotto il titolo «Punte»); per linee,
  connettori e tracciati aperti, «Punta d’inizio» e «Punta di fine»
  ([Disegni, punte delle linee](drawing-tips.md)).
- **Testo.** Per un testo libero scelto da solo, prima di tutto il campo
  «Testo» con le sue parole, una riga per riga: si scrive lì, va a capo con
  `Invio`, si scrive lasciando il campo o con `Ctrl+Invio`, e svuotato il
  testo se ne va. Non c'è per un testo su tracciato, in area, con parole di
  stili diversi o righe di stili diversi, né per le etichette delle forme e
  dei connettori, che il campo riscriverebbe perdendo qualcosa. Poi lo Stile,
  un corpo e un peso insieme ([Disegni,
  tipografia](drawing-typography.md#il-pannello)). Poi
  Carattere, fra Inter, Literata e JetBrains Mono, con sotto il carattere
  usato quando uno non si carica, anche uno dei [caratteri del
  vault](drawing-fonts.md) che il disegno nomina; Dimensione, Peso,
  l'Enfasi (grassetto, corsivo, sottolineato e barrato), Interlinea,
  Spaziatura e Allineamento, per tutto il testo anche quando le sue parole
  sono diverse ([Disegni, tipografia](drawing-typography.md)).
- **Esporta la selezione**, con oggetti scelti e la finestra «Esporta»
  disponibile: «Esporta…» apre la finestra con la selezione già scelta come
  cosa da esportare, e lì si scelgono formato e scala.
- **Documento**, senza selezione: in un disegno senza tavole Formato e
  Orientamento della pagina, con le misure pronte; poi Larghezza e Altezza
  della pagina, l'unità di misura e la descrizione. Il titolo sta
  in cima al pannello.
- **Tavole**, senza selezione, nel Disegno completo: l'elenco delle tavole,
  il nome, la posizione e le misure di quella scelta, e i pulsanti per
  crearne, duplicarne, eliminarne, riordinarle, copiarle e tagliarle
  ([Disegni, tavole](drawing-boards.md)).
- **Griglia**, senza selezione: le caselle della griglia, dell'aggancio e
  quella della barra della selezione, come in «Pagina e griglia».

## Scrivere un valore

- **Un valore parte con `Invio`, o lasciando il campo**; una scelta da un elenco parte quando si fa. `Esc` riporta il
  campo a com'era e, di nuovo, torna al foglio. Nella descrizione `Invio` va
  a capo, e `Ctrl+Invio` o `⌘Invio` scrive.
- **I numeri si calcolano**: `120+15`, `200/3`, `25mm` in un documento in
  pixel, `50%` della misura di adesso. Le frecce su e giù cambiano un numero
  di 1, 10 con `Maiusc`, e partono subito: i colpi di fila si annullano
  insieme. Un numero è un passo come nelle Impostazioni: «−» e «+» ai lati
  fanno come le frecce, fuori dal giro del Tab, e si spengono al limite del
  campo o quando il campo si legge soltanto.
- **Le lunghezze sono nell'unità del documento**, col nome del campo che la
  dice, «Larghezza (mm)», come in [Disegni, unità e
  guide](drawing-rulers.md). Lo spessore del contorno e la dimensione del
  testo sono in punti, come nei programmi di disegno e d'impaginazione, e in
  pixel in un documento in pixel. Le rotazioni sono in gradi, l'opacità in
  percentuale.
- **Un colore** si scrive come codice, `#0072b2`, come nome, `red`, col nome
  di un campione del documento, o «nessuno». Il pulsante del colore accanto
  al campo apre il selettore dei colori: in cima i consigliati, tondi e col
  nome, poi i colori del documento e i recenti, e sotto un colore qualunque
  col quadrato, la tinta e l'opacità, o scritto. Il colore si vede mentre lo
  si tira e si scrive quando lo si lascia; uno uguale a un campione del
  documento si scrive come quel campione. Sotto il campo, il contrasto con
  la carta ([Disegni, colori](drawing-colors.md#il-campo-del-colore-e-il-contrasto)).
- **Un campo misto dice «Misto»**: gli oggetti scelti hanno valori diversi.
  Scriverlo dà il valore a tutti, in un passo solo.
- **Un valore che non va non parte.** Resta scritto, il campo è segnato e
  sotto c'è che cosa ci vuole; `Invio` lo dice anche a voce.
- **Ogni cambio è un passo di annulla**, col nome di ciò che fa,
  «Spostamento», «Ridimensionamento» o «Riempimento», come lo stesso cambio
  fatto col puntatore o coi menu. Spostare un oggetto fuori dalla pagina la
  allarga, come col puntatore. Un cambio riuscito non si annuncia: il campo
  dice già il valore.
- **Il disegno può cambiare mentre si scrive**, per un annulla, per un gesto
  sul foglio o per chi lavora insieme: i campi si aggiornano, e quello col
  fuoco tiene ciò che c'è scritto. I valori seguono un gesto quando finisce,
  non mentre lo si fa.
- **I tasti del foglio non partono dal pannello**: un `?` o un `Canc` scritti
  in un campo restano lì. Fuori da un campo di testo `Ctrl+Z` annulla come
  sul foglio, e `Ctrl+G` e `Ctrl+Maiusc+G` raggruppano e separano. I pulsanti
  del pannello non prendono il fuoco al clic, come quelli della barra: dopo
  «Allinea a sinistra» `Canc` elimina ancora; dalla tastiera una fila di
  pulsanti si percorre con le frecce.

Un documento in sola lettura ha il pannello per leggere: i campi si leggono e
non si scrivono.

## La barra accanto alla selezione

Nello spazio Completo la barra «Disponi» sta accanto a ciò che si è scelto, e
non in cima al foglio, dove l'occhio e il puntatore dovrebbero andarla a
cercare (`apps/client/src/editors/spatial/tools/bar.ts`):

- **sotto la selezione**, al centro, oltre le maniglie: non ne copre mai una;
- **sopra, se sotto non c'è posto**, e in fondo a ciò che si vede se la
  selezione riempie la vista;
- **dentro ciò che si vede**: una selezione che esce dalla vista lascia la
  barra sul bordo più vicino.

Durante un gesto, spostare, ridimensionare o ruotare, la barra non si vede,
e torna quando il gesto finisce. `Alt+F10` le porta il fuoco come sempre.
La casella «Barra accanto alla selezione», nella sezione «Griglia», la riporta
in cima al foglio, e il cambiamento si annuncia; la scelta si ricorda con la
vista, in `grid.bar`.

## La barretta del Semplice

Nel Semplice, sopra la scelta, c'è una **barretta** con le azioni di tutti i
giorni: «Punti» (un tracciato o una forma sola), «Scrivi» (un testo solo),
«Duplica», «Ruota di 90°», «Blocca», «Elimina» e «Altro», che apre
il menu della scelta. Un oggetto bloccato non si sceglie: si riprende con
«Sblocca tutto» ([Disegni, selezione
avanzata](drawing-selection.md#bloccare-e-nascondere)). Con «Punti» la barretta diventa quella dei punti: «Rendi
curvo», «Togli il punto» e «Fine»; i primi due valgono sui punti scelti, con gli
stessi comandi della fila dei punti del Completo
(`apps/client/src/editors/spatial/motore/comando-punti.ts`). Una voce che adesso
non vale resta spenta ma raggiungibile: il suggerimento dice perché (il
documento in sola lettura, nessun punto scelto), e premuta lo dice a chi usa un lettore di
schermo. Le parole sono quelle del catalogo, in italiano e in inglese
(`apps/client/src/editors/spatial/tools/editor/barretta.ts`).

La barretta sta al centro della scelta, sopra la manopola che ruota (14 pixel
sopra i punti); se lì non entra o coprirebbe gli strumenti che galleggiano
sulla tavola (la barra fluttuante o la colonna) va sotto la scelta, e resta
sempre a 6 pixel dai bordi. Compare salendo di 4 pixel in 140 ms; col moto
ridotto c'è subito. Durante un trascinamento si nasconde.

Nel Semplice prende il posto della barra della selezione del Completo, che
lì non ha azioni: la barra «Disponi», i collegamenti e l'opacità sono parti
del Completo. I suoi pulsanti, «Altro» escluso, si trovano anche nella
ricerca dei comandi finché si vedono.

## Spazi e tasti

Il pannello c'è nei due spazi. Per chi monta l'editor con le sue parti è la
parte «Pannello delle proprietà»; senza, `Invio` apre la finestra «Posizione e
misure» della selezione o, senza selezione, «Proprietà del disegno».

`?` elenca i tasti del pannello: `Invio`, le frecce su e giù,
`Ctrl+Invio` nella descrizione ed `Esc`.

I campi hanno il nome sopra, che il lettore di schermo legge col valore e
l'unità; un campo misto si legge «Misto». Ciò che è scelto, l'allineamento
del testo o il lucchetto, ha il fondo attivo e un filo sotto, che lo
distingue anche senza colore; una sezione chiusa si riconosce dalla freccia girata. Col
contrasto forzato il pannello prende i colori di sistema.
