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
  **Ripeti**, a destra gli ultimi tre strumenti usati prima di quello in mano
  (il più recente in orizzontale, il secondo sopra, il terzo sotto) e a sinistra
  gli ultimi tre colori. Finché se ne sono usati meno di tre, completano
  l'anello gli strumenti che si alternano di più alla penna, a partire da gomma,
  selezione ed evidenziatore, e i colori della tavolozza nel loro ordine. Gli
  strumenti usati si ricordano finché il disegno è aperto; i colori sono i
  recenti, che la macchina ricorda per tutti i disegni
  ([Disegni, colori](drawing-colors.md#i-colori-recenti)).
- **Il centro** mostra lo strumento in mano, cerchiato del colore corrente. Lo
  strumento e il colore in mano non compaiono fra gli spicchi, perché ci sono
  già. Mentre si indica uno spicchio attivo, il centro ne mostra l'anteprima e
  una piccola tacca sul bordo ruota verso quella direzione.
- **La pillola sopra l'anello** dice il nome della voce indicata e, accanto, il
  suo tasto (per esempio «Gomma · E») oppure il motivo per cui una voce è
  spenta.
- **Gli archi esterni**, quando presenti, affiancano l'anello con i colori a
  sinistra e gli spessori a destra.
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
- col **tocco lungo di un dito**, sui sistemi che lo fanno valere come clic
  destro. Il tocco non lascia un punto sul foglio, e il menu resta aperto per il
  tocco che sceglie;
- col mouse e da tastiera, dalla voce **«Menu radiale»** in fondo al menu del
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
(per esempio «Penna» o «Rosso · contorno»), poi se ne va dopo 600 ms. Una voce
che lascia il menu aperto, come lo spessore sull'arco di destra, invece batte:
si gonfia e un piccolo bagliore si allarga dietro di lei. Se il disegno si
chiude mentre la bolla o la pillola sono ancora in volo, spariscono con lui.

Con il movimento ridotto del sistema o delle impostazioni non ci sono molle,
scala né immagini in uscita: il menu compare e sparisce subito, la scelta non ha
bolla né battito, e la pillola compare ferma e se ne va.
