# La riga dei dati

> **Per chi:** chi scrive nelle note e chi lavora sulla loro testata.
> **Risultato:** sapere che cosa dice la riga sotto il titolo, dove sta in
> ogni modalità e da dove prende i dati.

## Che cosa mostra

Sotto il titolo di una nota una riga dice quando è stata modificata, quanti
collegamenti la citano (due nella stessa nota contano due), quanti commenti
aperti ha e quali etichette porta: «Modificata 07:30 · 3 collegamenti · 2
commenti · #tema #banco». Il tempo è quello dell'ora relativa della shell
(«adesso», «2 min fa», l'ora, la data, con l'anno quando non è quello in
corso), e si riscrive da sé quando invecchia. In Scrittura e in Lettura sta in
fondo alla [testata della pagina](editor-header.md), dopo le proprietà; in
Sorgente, e nel testo di una scheda della lavagna, che non ha testata, non
c'è. Non è testo della nota: non si scrive, non si seleziona col testo, le
frecce la saltano e copiare non la copia. Ogni parte è un pulsante, come nel
prototipo: «Modificata» apre la scheda Cronologia dell'ispettore, «3
collegamenti» la scheda Collegamenti, «2 commenti» la scheda Commenti, e
un'etichetta si cerca come un tag nel testo. Se la scheda non c'è (l'ispettore
non la offre per quella nota) un avviso lo dice. Una parte vuota non si
scrive, e senza nessuna delle quattro la riga non c'è.

## Da dove vengono i dati

La legge la shell (`state/note-facts.ts`) e la passa all'editor, che non
chiama l'host da sé: le etichette con la query `tags` ristretta alla nota, i
collegamenti dal `total` della query `backlinks`, l'ultima modifica dalla voce
della nota nell'anagrafe della sua cartella (`entries`, a finestre da 1000,
finché la si trova); una nota che lì non c'è, appena arrivata o mai salvata,
non scrive il tempo. Si rilegge all'apertura, quando il kernel ha scritto la
nota e al segnale `documents`, mai a ogni battuta; una lettura vecchia non
scrive mai sopra una nuova.

I commenti invece li conta l'editor, dal testo che ha già: le discussioni
aperte della nota (i risolti, nell'archivio in fondo, non contano). Il conto
si rifà poco dopo l'ultima battuta (`comments/count.ts`), non a ogni tasto.
