# I commenti nei documenti di Word

> **Per chi:** chi legge e scrive commenti in un `.docx` e chi modifica la
> superficie dei documenti.
> **Risultato:** sapere dove si vedono i commenti di un documento, cosa si
> fa con loro e cosa resta nel file.

Pagina figlia di [Documenti di Word](word-documents.md).

## Dove si vedono

- **A margine della pagina**, come in Word e in LibreOffice: ogni commento è
  un fumetto a destra della carta, all'altezza del testo che commenta, con
  il pallino dell'autore, l'autore, la data, il testo e le risposte sotto.
  Due fumetti che si toccano si spingono in basso. Un commento risolto resta,
  più tenue, con la scritta «risolto».
- Il testo commentato ha uno sfondo nel colore dei commenti. Toccare un
  fumetto accende il suo testo con uno sfondo più pieno; mettere il cursore
  nel testo commentato accende il suo fumetto.
- **Nello stretto** (la finestra a 700 px, o la carta larga quanto la vista)
  accanto alla carta non c'è posto: il fumetto diventa un segno tondo sul
  margine destro della carta, accanto alla riga, col numero dei messaggi.
  Il segno apre il fumetto sopra la pagina; Esc o un clic fuori lo chiudono.
- Con la tastiera Tab passa dal foglio ai fumetti (o ai segni), uno per
  commento nell'ordine del testo; Invio su un fumetto seleziona il testo che
  commenta. Il lettore di schermo legge il velo come «Commenti a margine» e
  ogni fumetto come «Commento di *autore*, *data*».
- Un segno rotto non rompe la pagina: un commento a cui il file dà soltanto
  l'inizio o soltanto la fine del testo sta lì, e uno senza segni sta in
  fondo al documento; il fumetto lo dice.
- I fumetti si spengono con l'impostazione **Commenti a margine nei
  documenti** (`editor.rich-comment-margin`, accesa di partenza); spenti, i
  commenti si leggono nel pannello. Un documento senza commenti non cambia
  aspetto, e in una scheda di una base i fumetti non ci sono.
- Il pannello **Commenti** li elenca tutti, con autore, data e risposte
  sotto; il testo commentato mostra il commento anche al passaggio del
  puntatore.

## Cosa si fa

- Un commento nuovo (`Ctrl+Alt+M`) segna la selezione, con testo semplice
  (una riga per paragrafo) e l'autore del profilo: senza testo o nome
  **Commenta** lo dice accanto al pulsante. Ogni commento si mostra nel testo,
  riceve una risposta, si **risolve** o si riapre con le sue risposte, e si
  elimina con loro e con i loro segni; ogni gesto è una battuta, che l'annulla
  disfa. Questi gesti stanno nel pannello: i fumetti a margine si leggono
  soltanto.
- Il segno di un commento nuovo si sposta trascinandolo, ma non si copia.

## Cosa resta nel file

- Il testo di un commento che c'era resta com'è: cambiare il paragrafo
  commentato, dentro o fuori dal testo commentato, salva `comments.xml`
  uguale al byte e i segni `w:commentRangeStart`, `w:commentRangeEnd` e
  `w:commentReference` con il loro numero
  (`crates/fub-format-rich/tests/graft.rs`).
- I fumetti sono della vista: non entrano nel documento né nel salvataggio.
