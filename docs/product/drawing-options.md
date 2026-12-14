# Disegni, fila delle opzioni e riempimento

> **Per chi:** chi disegna in un vault e vuole regolare colore, spessore,
> levigatura o riempimento direttamente sul foglio mentre lavora.
> **Risultato:** sapere che cosa mostra la fila delle opzioni dello strumento e
> come funziona la scelta Vuoto, Tinta, Pieno per le forme nuove nei due spazi.

## La fila delle opzioni dello strumento

In modalità Modifica, nella parte alta del foglio compare una fila compatta con
le opzioni dello strumento in mano. Si mostra soltanto per gli strumenti che
disegnano o campionano (penna, evidenziatore, forme chiuse, linee, frecce e
contagocce); sparisce con la Selezione, la Mano, lo Zoom, in sola lettura e
nelle schede compatte dentro una nota.

Nello spazio **Semplice** la fila raccoglie, da sinistra a destra:

- il **nome dello strumento**;
- **quattro colori rapidi** e il pulsante **Altri colori** (`+`), che apre la
  scheda dei [colori](drawing-colors.md);
- il pulsante dello **spessore**, che apre la scheda con l'anteprima a grandezza
  reale, l'unità e i propri spessori preferiti;
- le opzioni proprie dello strumento:
  - con **Penna** ed **Evidenziatore**, la **Levigatura** (*Poca*, *Media*,
    *Molta*);
  - con le cinque **forme chiuse** (**Rettangolo**, **Rettangolo arrotondato**,
    **Ellisse**, **Poligono** e **Stella**), la scelta del **Riempimento**
    (*Vuoto*, *Tinta*, *Pieno*);
  - con **Rettangolo arrotondato**, **Poligono** e **Stella**, i pulsanti per
    regolare **Raggio**, **Lati** e **Punte** prima di disegnare;
  - con il **Contagocce**, il promemoria che un clic su una forma ne prende
    colore e spessore.

## Il riempimento: Vuoto, Tinta, Pieno

Quando si sceglie una delle cinque forme chiuse — Rettangolo, Rettangolo
arrotondato, Ellisse, Poligono o Stella — la fila delle opzioni mostra un
selettore a tre scelte chiamato **Riempimento**:

- **Vuoto**: la forma nasce senza riempimento, con il solo contorno.
- **Tinta** (la scelta di partenza): la forma nasce con il contorno e un
  riempimento leggero del proprio colore, semitrasparente al 14 % dell'opacità
  del riempimento.
- **Pieno**: la forma nasce con il contorno e un riempimento pieno del proprio
  colore, con l'opacità del riempimento scelta.

Valgono quattro regole fisse:

- **Vale per ciò che nasce.** Cambiare Vuoto, Tinta o Pieno non tocca le forme
  già presenti sul foglio, nemmeno quelle aperte da un altro programma con una
  propria trasparenza. Per modificare una forma già disegnata si usa il
  [pannello delle proprietà](drawing-properties.md) o la scheda Design.
- **Resta finché il disegno è aperto, ma non si salva fra una sessione e
  l'altra.** Se si passa alla Penna o a una Linea e poi si torna a una forma,
  la scelta fatta sul selettore resta quella; chiudendo e riaprendo il disegno,
  si riparte da **Tinta**, come accade per il colore e lo spessore.
- **Vale solo per le cinque forme chiuse.** Linee e frecce nascono sempre senza
  riempimento; l'evidenziatore conserva il proprio tratto semitrasparente; nelle
  [annotazioni dei PDF](pdf-annotations.md) le forme restano vuote e la
  copertura resta piena e opaca.
- **Il contagocce aggiorna la scelta.** Quando il **Contagocce** (`I`) campiona
  lo stile per ciò che si disegna dopo, porta il riempimento su **Vuoto** se la
  forma toccata non ha riempimento, oppure su **Pieno** se è riempita, spostando
  subito la pastiglia del selettore.

## Nei due spazi di lavoro

La scelta **Vuoto / Tinta / Pieno** è disponibile sia nello spazio **Semplice**
sia nello spazio **Completo**:

- nel **Semplice** sta nella fila delle opzioni sul foglio insieme a colori,
  spessore e parametri della forma, e il riempimento usa sempre il colore della
  forma;
- nel **Completo**, quando è in mano una delle cinque forme chiuse, sul foglio
  compare il solo selettore del riempimento mentre il resto delle opzioni resta
  nella barra del Completo. Se nella scheda del colore del Completo si sceglie
  un colore separato per il riempimento, **Tinta** e **Pieno** usano quel
  colore (e scegliendo «Nessuno» per il riempimento la forma nasce vuota);
  altrimenti il riempimento segue il colore del contorno.

Per i dettagli sugli strumenti di forma e sul contagocce vedi
[Disegni, poligoni e stelle](drawing-shapes.md); per il quadro generale
dell'editor vedi [Disegni](drawing.md).
