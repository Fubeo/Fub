# Disegni, effetti e fusione

> **Per chi:** chi apre un disegno con ombre, bagliori, sfocature o modi di
> fusione, e chi vuole cambiare al volo l'opacità degli oggetti.
> **Risultato:** sapere che cosa Fub disegna degli effetti e della fusione
> che un disegno porta, dov'è l'opacità nella barra, e che cosa ne fanno i
> comandi e l'export.

Un disegno può portare degli **effetti**, come l'Aspetto di Illustrator o gli
Effetti di Figma: ombre e bagliori, fuori e dentro la forma, e una sfocatura,
uno sopra l'altro; e un **modo di fusione**, che dice come l'oggetto si
mescola coi colori sotto di lui, Moltiplica o Scolora come in Photoshop. Fub
li disegna e li conserva quando un disegno li porta, scritti da una versione
precedente o da un altro programma, ma non li aggiunge e non li cambia: la
sezione «Effetti» e il campo «Fusione» se ne sono andati col livello Esperto
(decisione 0231). Spostare, ridimensionare o cambiare il contorno di un
oggetto porta con sé i suoi effetti. Nello spazio Completo la barra
«Disponi» ha l'**opacità** degli oggetti scelti. Il modello è in
`apps/client/src/editors/spatial/tools/effects.ts`, l'opacità in
`tools/look.ts`.

## Gli effetti

| Effetto | Che cosa fa | Di partenza |
|---|---|---|
| Ombra esterna | l'ombra della forma, spostata e sfocata, sotto l'oggetto | 0, 4 · 8 · nero al 25% |
| Ombra interna | un'ombra dentro la forma, dal bordo | 0, 2 · 4 · nero al 25% |
| Bagliore esterno | un alone del suo colore attorno alla forma | 8 · giallo al 75% |
| Bagliore interno | un alone del suo colore dal bordo verso l'interno | 6 · bianco al 75% |
| Sfocatura | sfoca l'oggetto, coi suoi altri effetti | 4 |

- **Le misure sono quelle di CSS e di Figma.** Un'ombra «0, 4 · 8» è il
  `box-shadow: 0 4px 8px` di una pagina web: lo scostamento in X e in Y, poi
  la sfocatura. La dimensione di un bagliore e il raggio della sfocatura si
  misurano allo stesso modo.
- **L'ordine conta.** Gli effetti esterni stanno sotto l'oggetto, il primo
  della lista più in basso; quelli interni sopra il suo riempimento, nello
  stesso ordine; la sfocatura vale per tutto.
- **Al più otto effetti**, e una sola sfocatura.
- **Un effetto nascosto** resta nel file coi suoi valori e non si disegna;
  con tutti nascosti l'oggetto non ha filtro, e
  non costa niente a chi lo disegna.
- **Sono nelle coordinate dell'oggetto,** come lo spessore del contorno: un
  oggetto ingrandito dalle maniglie ha l'ombra più grande e più sfocata, e
  uno ruotato la gira con sé.

## La fusione

I sedici modi, coi nomi e nei gruppi di Illustrator e di Photoshop:

| Modi | Che cosa fanno |
|---|---|
| Normale | l'oggetto copre ciò che sta sotto |
| Scurisci, Moltiplica, Brucia colore | scuriscono; il bianco non cambia niente |
| Schiarisci, Scolora, Scherma colore | schiariscono; il nero non cambia niente |
| Sovrapponi, Luce soffusa, Luce intensa | alzano il contrasto; il grigio medio non cambia niente |
| Differenza, Escludi | tolgono un colore dall'altro |
| Tonalità, Saturazione, Colore, Luminosità | prendono una parte del colore dell'oggetto, il resto da sotto |

- **Ciò che sta sotto** è il disegno sotto l'oggetto, carta compresa,
  attraverso i livelli: un oggetto in Moltiplica sulla carta bianca resta
  com'è, sopra una foto la scurisce. Mai l'editor o la pagina attorno al
  disegno.
- **Un gruppo o un livello che isola la fusione** tiene le fusioni dei suoi
  oggetti dentro di lui: si fondono fra loro, e lui si posa intero su ciò che
  sta sotto.
- **Un filtro scritto da un altro programma** si vede e si conserva come gli
  effetti di Fub.

## Aggiungi riempimento e Aggiungi contorno

Aggiungi riempimento mette in cima allo stack di ogni oggetto scelto una copia
del suo riempimento più alto (con il colore predefinito, se non ne ha); Aggiungi
contorno fa lo stesso col contorno, con spessore 1 se non ce n'è uno. Più
oggetti scelti ricevono ciascuno il proprio, in un solo passo. Il file tiene
più riempimenti come ricetta e si riapre con tutti. Su un testo, su una maschera
di opacità, su un oggetto nascosto e su un tratto dell'Inchiostro il comando è
spento, con la sua ragione.

## Riduci ad aspetto di base

Il comando Riduci ad aspetto di base lascia un solo riempimento e un solo
contorno visibili: con più riempimenti il file è una ricetta, e la
riapertura conserva quei riempimenti finché Riduci non ne toglie uno. Con
niente scelto, con un oggetto bloccato o con una maschera di opacità il
comando non parte e dice perché. Svuota l'aspetto non c'è ancora: un oggetto
svuotato si riapre come grafica semplice, e questo il file non lo tiene.

## L'opacità nella barra

Nello spazio Completo la barra «Disponi», accanto alla selezione, ha il campo
**«Opacità»**, come il pannello Controllo di Illustrator: la stessa opacità
della sezione «Aspetto», in percentuale, senza aprire il pannello. Con
opacità diverse è vuoto e dice «Misto».

- Le frecce in su e in giù cambiano di 1, con `Maiusc`, `PagSu` e `PagGiù`
  di 10; `Inizio` e `Fine` portano a 0 e a 100. Ogni passo vale subito, e i
  passi di fila fanno un passo solo nella cronologia, «Opacità».
- Un valore scritto vale con `Invio` o lasciando il campo, e si calcola come
  nel pannello: «50», «50%», «40+10». Uno che non si legge è detto, e il
  campo torna all'opacità che vale. `Esc` torna al valore di prima, e poi al
  foglio.
- Le frecce a destra e a sinistra muovono il cursore nel campo; dagli altri
  pulsanti della barra ci arrivano come a un pulsante.

## Con gli altri comandi

- **La selezione, la cornice, l'aggancio e il riquadro** restano sulla geometria dell'oggetto, come in Illustrator e
  in Figma: un'ombra non si sceglie, e non sposta la cornice.
- **L'export della selezione e «Adatta la pagina al disegno»** contengono
  ciò che gli effetti dipingono fuori dalla geometria: un'ombra non esce
  tagliata. La pagina che cresce da sé, quando un oggetto ne esce, guarda
  la geometria: un'ombra che sfiora il bordo non la allarga.
- **Duplicare, copiare e incollare** danno alla copia i suoi effetti e il
  suo filtro ([Disegni, risorse](drawing-resources.md#i-comandi)).
- **«Incolla lo stile»** porta gli effetti e il modo di fusione, con
  l'opacità. Un oggetto
  che non prende effetti tiene i suoi, e prende il resto dello stile.
  L'isolamento della fusione no: dice come è fatto un gruppo, non come si
  vede.
- **Separa e «Togli il collegamento»** lasciano interi un gruppo o un
  collegamento con degli effetti, anche nascosti, e lo dicono: valgono per
  tutto ciò che contengono.

## In Visualizzazione e nell'export

In Visualizzazione, in PNG, in JPEG e nell'SVG pulito gli effetti e la fusione sono
quelli del foglio. Nel PDF la fusione resta vettoriale; gli effetti, che il
PDF non ha, si dipingono in un'immagine a 300 punti per pollice, con
l'oggetto che li porta, e il resto della pagina resta vettoriale. Un disegno
con effetti molto grandi li dipinge a una risoluzione più bassa, e l'export
si fa comunque ([Disegni, esportare](drawing-export.md)).

## Il menu Effetto (spazio Completo)

Nello spazio Completo il menu ≡ ha **Effetto**, con i sottomenu di VectorCraft
(3D e materiali, Artistico, Sfocatura, Pennellate, Regolazioni colore, Effetti
colore, Converti in forma, Distorci, Distorci e trasforma, Tracciato, Effetti
tracciato, Elaborazione tracciati, Pixel, Nitidezza, Schizzo, Stilizza,
Texture, Video, Deforma). Ogni voce aggiunge un **effetto dal vivo** agli
oggetti scelti: la sua finestra (per esempio il Raggio di «Arrotonda angoli»)
mostra l'anteprima sul disegno mentre si cambiano i valori, e OK lo aggiunge
in un passo solo di Annulla. Le voci sono spente senza oggetti scelti, con un
oggetto bloccato o su un disegno di sola lettura. Le voci:

- **Stilizza ›** Arrotonda angoli, Ombra esterna, Bagliore interno, Bagliore
  esterno, Sfuma bordi, Scarabocchio (il metodo di fusione dell'ombra e dei
  bagliori si sceglie fra quelli del pannello Trasparenza);
- **Sfocatura ›** Sfocatura gaussiana, Sfocatura radiale, Sfocatura intelligente;
- **Nitidezza ›** Maschera di contrasto;
- **Artistico, Pennellate, Schizzo, Texture, Pixel, Video, Distorci ›** tutti
  i filtri a pixel (Matita colorata, Bagliore neon, Acquerello, Sumi-e,
  Carboncino, Cromo, Tessere di mosaico, Vetro, Increspatura oceanica,
  Cristallizza, Deinterlaccia…), più Bordi luminosi in Stilizza e
  **Rasterizza**: nel file l'oggetto diventa
  un'immagine di come appare, e la ricetta tiene l'oggetto e l'effetto per
  cambiarlo ancora. Su un gruppo con dentro un
  [collegamento](drawing.md#collegamenti) non si applicano: l'immagine lo
  farebbe sparire dal file;
- **Distorci e trasforma ›** Contrai e gonfia, Torci, Zig-zag, Irruvidisci,
  Ritocca, Trasforma (con le copie), Distorsione libera;
- **Tracciato ›** Sposta tracciato, Contorna oggetto, Contorna tratto;
- **Converti in forma ›** Rettangolo, Rettangolo arrotondato, Ellisse.
- **Effetti tracciato ›** Tratti in geometria, Aggiungi punti di ancoraggio,
  Estendi tracciato, Chiudi tracciato, Smussa e Semplifica punti di
  ancoraggio, Ritira maniglie, Inverti direzione, Dividi ai punti di ancoraggio;
- **Elaborazione tracciati ›** Aggiungi, Intersezione, Escludi, Sottrai, Meno
  dietro, Dividi, Rifila, Fondi, Ritaglia, Contorno, Miscela intensa, Miscela
  soffice, Trapping: lavorano sugli oggetti dentro un gruppo (o un livello),
  come in VectorCraft, e il gruppo resta modificabile. Anche questi non si
  applicano se fondendo gli oggetti sparirebbe un collegamento, e Fub lo dice;
- **Regolazioni colore ›** Luminosità/contrasto, Curve, Tonalità/saturazione,
  Livelli tonali, Sposta verso colore, Temperatura/tinta;
- **Effetti colore ›** Desatura, Bicromia, Esposizione, Inverti colori, Retino
  vettoriale;
- **Deforma ›** le quindici deformazioni (Arco, Arco inferiore e superiore,
  Arcata, Rigonfiamento, Conchiglia inferiore e superiore, Bandiera, Onda,
  Pesce, Ascesa, Occhio di pesce, Gonfia, Compressione, Torci), con piega,
  distorsione orizzontale e verticale e direzione;
- **3D e materiali ›** Estrusione e smusso, Rivoluzione, Gonfia, Ruota: il
  file tiene le facce come poligoni ombreggiati (Gonfia ne fa migliaia).
  **Predefinito illuminazione 3D…** cambia la luce di un effetto 3D già
  applicato con uno di quattro rig (Standard, Diffusa, In alto a sinistra,
  Destra) e lascia com'è il resto; vale sul primo effetto 3D della pila, e
  con più oggetti scelti solo se lo hanno nello stesso posto;
- **Segni di ritaglio**, in fondo al menu: linee sottili agli angoli
  dell'oggetto, che resta com'è.

Il file salva il risultato come grafica normale,
leggibile da ogni programma, e la ricetta dell'effetto per poterlo cambiare
([Formato della scena, ricette](../reference/scene-format-recipe.md)).

## La sezione Aspetto (spazio Completo)

Nella scheda Design del Completo la sezione **Aspetto** mostra la pila degli
effetti degli oggetti scelti, nell'ordine in cui si applicano, come il
pannello Aspetto di VectorCraft: prima gli effetti dell'oggetto, poi quelli di
ogni riempimento o contorno che ne ha. Ogni riga ha:

- l'**occhio**, che spegne o riaccende l'effetto senza toglierlo;
- il **nome**, che riapre la finestra dell'effetto coi valori che ha: OK
  cambia solo i valori toccati, e un valore che la finestra non mostra resta
  com'è;
- **Su** e **Giù**, che spostano l'effetto nella pila;
- **Duplica** e **Togli**.

Con più oggetti scelti e pile diverse la sezione mostra solo gli effetti che
hanno in comune (nello stesso ordine), e un comando li cambia su tutti; lo
spostamento è spento, come in VectorCraft. In fondo, **Espandi aspetto** (anche
nel menu Oggetto) rende gli effetti grafica normale e toglie la ricetta.
Ogni comando è un passo solo di Annulla.

## Un effetto già applicato

Se il primo oggetto scelto ha già nella sua pila l'effetto scelto dal menu,
Fub chiede prima che cosa fare: **Modifica** apre la finestra di quell'effetto
con i valori che ha, e OK li cambia al loro posto (con più oggetti scelti, in
ognuno che ha l'effetto nello stesso posto); **Aggiungi nuovo** apre la finestra
con i valori di serie e ne aggiunge un altro; **Annulla** o `Esc` non fanno
niente. Un effetto di un
riempimento o di un contorno si cambia dalla sezione Aspetto.

## Ultimo effetto

Nel menu Effetto, **Applica ultimo effetto** rifà l'ultimo effetto applicato
dal menu, con gli stessi valori, sugli oggetti scelti adesso; **Ultimo
effetto…** lo rilancia aprendone la finestra coi valori ricordati. Le due voci
sono spente, col perché, finché non se n'è applicato uno; un effetto rifiutato
o cambiato dalla sezione Aspetto non conta. Il ricordo dura finché lo spazio
Completo è aperto.

## Nel file

Gli effetti stanno in `fub:effect` (con un filtro SVG 1.1 privato fra le
risorse); la fusione sta in `style` con `mix-blend-mode`. La grammatica è in
[Formato della scena, effetti e fusione](../reference/scene-format-effects.md).

## Spazi e parti

L'opacità nella barra viene nello spazio Completo, con la barra «Disponi». Gli
effetti e le fusioni restano nel disegno e si vedono in ogni spazio e in sola
lettura.
