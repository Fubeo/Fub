# Disegni, menu radiale

> **Per chi:** chi disegna con la penna, col dito, col mouse o da tastiera e
> vuole cambiare strumento, colore o passo senza spostarsi sulle barre.
> **Risultato:** sapere com'è fatto il menu radiale, come si apre, come si
> sceglie una voce e come si chiude.

Attorno al puntatore, in entrambi gli spazi di [lavoro](drawing.md#completo-e-semplice),
si apre il **menu radiale**: un anello compatto diviso in otto spicchi con
angoli arrotondati, sempre nello stesso ordine, così la mano impara la direzione
e non deve leggere.

## Com'è fatto

- **Gli otto spicchi** stanno attorno al centro: in alto **Annulla**, in basso
  **Ripeti**, a destra tre **caselle degli strumenti** e a sinistra tre
  **caselle dei colori**. Le caselle stanno ferme, così la mano impara dove
  trovare una voce: di serie rettangolo (a destra), penna (sopra) ed
  evidenziatore (sotto); nero (a sinistra), vermiglio (sopra) e blu (sotto).
  Il prototipo mette nero, rosso e blu fuori dalla tavolozza: qui sono gli
  stessi tre della tavolozza di Fub, che hanno un nome e si leggono nelle due
  luci.
- **All'apertura** lo strumento e il colore in mano entrano nelle caselle, se
  non ci sono già: prendono il posto della voce scelta dal menu meno di recente,
  fra quelle non fissate. Aprire il menu non conta come un uso. Uno strumento
  che lo spazio di lavoro non ha lascia la sua casella vuota.
- **Fissare una casella**: il tasto destro su una casella la fissa (o la
  libera), e una casella fissata non cambia più; da tastiera lo fanno
  `Maiusc+F10` e il tasto del menu. Fermandosi un secondo su una casella la
  pillola lo ricorda. Il menu resta aperto, col fuoco dov'era. Se le tre caselle di un tipo
  sono fissate, lo strumento o il colore in mano resta fuori e la pillola lo
  dice finché non si indica una voce. Le caselle e le puntine si ricordano per
  ogni spazio di lavoro, anche dopo aver riaperto Fub.
- **Il centro** mostra lo strumento in mano, cerchiato del colore corrente.
  Mentre si indica uno spicchio attivo, il centro ne mostra l'anteprima e una
  piccola tacca sul bordo ruota verso quella direzione; su uno spessore mostra il
  punto largo quanto verrà sul foglio. Se il colore è «Nessuno» il cerchio è
  tratteggiato. Premere il centro chiude il menu, e la pillola lo dice.
- **La pillola sopra l'anello**, finché non si indica niente, dice ciò che si ha
  in mano: strumento, colore e spessore. Poi dice il nome della voce indicata e, accanto, il
  suo dettaglio: il passo che Annulla o Ripeti disfa o rifà (per esempio
  «Annulla · «Tratto»»), «in uso» sullo strumento in mano, il codice di un
  colore; altrimenti il tasto dello strumento (per esempio «Gomma · E»), oppure
  il motivo per cui una voce è spenta. «Fissato» segna le caselle che non
  cambiano.
- **Con Scegli e con Nodi**, nel Completo, il tocco lungo e il clic destro aprono
  il menu della selezione, non il radiale, anche con gli strumenti del motore nel Completo.
- **Gli archi esterni**, quando presenti, affiancano l'anello con i colori a
  sinistra e gli spessori a destra. Nel Completo l'arco dei colori offre anche
  «Nessuno» e, con uno strumento che ha un riempimento, **Riempimento o
  contorno**: dice che cosa si sta colorando e lo cambia senza chiudere il menu.
  È la stessa scelta della [scheda del colore](drawing-colors.md): vale per le
  caselle, per l'arco e per «Nessuno», e il centro ne mostra il colore. Il prototipo offre anche il colore del testo (`currentColor`), che
  il formato dei disegni di Fub non ammette fra i colori: qui non c'è.
- **Una voce spenta o vuota** resta visibile ma attenuata, e non può essere
  scelta: per esempio Annulla e Ripeti quando non c'è niente da fare, oppure uno
  spicchio privo di icona e di colore.

Il menu si apre centrato sul punto scelto, ma resta sempre intero dentro la
finestra, con lo spazio sopra per la pillola; in una finestra più stretta o più
bassa del menu si posa al centro della vista. Resta diritto anche sul foglio
girato ([Disegni, vista e gesti](drawing-view.md)).

## Come si apre

Con uno strumento che disegna, il menu si apre:

- col **tasto laterale della penna**: tenendolo premuto si appoggia la penna e
  il menu si apre lì; si va verso la voce e si alza la penna. Il tasto può fare
  altro, si sceglie in «Penna e dita» ([Disegni, vista e gesti](drawing-view.md#penna-e-dita));
- **tenendo premuto il dito o la penna** per poco meno di mezzo secondo, mentre un
  anello si riempie attorno alla punta. Spostarsi o appoggiare un secondo dito
  lo annulla. Il tocco non lascia un punto sul foglio, e il menu resta aperto per
  il tocco che sceglie;
- col **clic della rotella**, che lo chiude se è già aperto, con qualunque
  strumento; trascinando con la rotella premuta si sposta invece la vista;
- nel Semplice, col **clic destro del mouse**;
- col comando **«Menu radiale»** della ricerca, che lo apre al centro della vista;
- nel Completo, col mouse e da tastiera, dalla voce **«Menu radiale»** in fondo al menu del
  clic destro ([Disegni, selezione](drawing-selection.md#il-menu-della-selezione)),
  che si apre anche con `Maiusc+F10` o col tasto del menu. Dove il menu della
  selezione non c'è, `Maiusc+F10` apre direttamente il menu radiale.

In sola lettura il menu radiale non c'è.

## Scegliere e chiudere

- **Premi, trascina, lascia:** mentre il puntatore è tenuto premuto, oltre la
  zona neutra centrale conta la direzione, anche lontano dagli spicchi, così il
  gesto può essere rapido e largo. Rilasciato al centro, o su una voce spenta,
  il menu resta aperto e si usa col clic o col tocco.
- **Da tastiera:** all'apertura il fuoco va alla prima voce attiva e la pillola
  segue il fuoco. Le frecce girano attorno all'anello (`→` e `↓` in senso
  orario, `←` e `↑` al contrario, saltando le voci spente), `Home` e `Fine`
  vanno alla prima e all'ultima voce, `Tab` percorre anche gli eventuali archi
  esterni, e `Invio` o `Spazio` esegue la scelta. Le cifre scelgono la direzione
  corrispondente sul tastierino numerico: `8` in alto, `9` in alto a destra, `6`
  a destra, fino a `7` in alto a sinistra; `5` chiude. Il lettore di schermo
  annuncia il menu, ogni voce e le sue scorciatoie.
- **Tasti che lasciano aperto il menu:** `[` e `]` passano allo spessore prima e
  dopo fra [i tuoi](drawing-pen.md). Nel Completo, con uno strumento che ha un
  riempimento, `X` passa dal riempimento al contorno e `Maiusc+X` ne scambia i
  colori.
- **Annulla e Ripeti** lasciano aperto il menu, per farne più di uno: la pillola
  dice che cosa è cambiato e quanti passi restano (per esempio «Annullato
  «Tratto» · ancora 3 passi»). Fatti trascinando e lasciando, lo chiudono.
- **Chiudere senza scegliere:** `Esc`, `5`, un clic fuori dagli spicchi (che non
  arriva al foglio sotto) o un altro clic destro chiudono il menu. Si chiude
  anche se la finestra cambia misura o perde il fuoco. Scelta una voce, il menu
  si chiude e il fuoco torna dov'era.

## Entrata e uscita

All'apertura il menu compare con un movimento elastico: l'anello si allarga dal
centro, la pillola scende di poco sopra di lui e gli otto spicchi entrano uno
dopo l'altro in senso orario. Chiudendo senza scegliere, un'immagine ferma si
restringe appena e svanisce senza intercettare i clic sul foglio; aprendo di
nuovo il menu subito, quello precedente sparisce all'istante senza lasciare
copie sullo schermo.

Scegliendo una voce, lo spicchio diventa una bolla col colore della voce (o
dell'accento, se non è un colore): corre fuori di qualche pixel nel suo verso, si
allunga mentre corre e si schiaccia tornando, e dopo 200 ms scoppia. Lo sfondo
dello spicchio sparisce in 90 ms, il resto del menu svanisce in 80 ms
allargandosi appena, e al posto del menu una pillola dice che cosa è successo
(per esempio «Penna» o «Blu · al contorno»), poi se ne va dopo 600 ms. Una voce
che lascia il menu aperto (Annulla, Ripeti, «Riempimento o contorno») invece batte:
si gonfia e un piccolo bagliore si allarga dietro di lei. Se il disegno si
chiude mentre la bolla o la pillola sono ancora in volo, spariscono con lui.

Con il movimento ridotto del sistema o delle impostazioni non ci sono molle,
scala né immagini in uscita: il menu compare e sparisce subito, la scelta non ha
bolla né battito, e la pillola compare ferma e se ne va.
