# I commenti nei documenti di Word

> **Per chi:** chi legge e scrive commenti in un `.docx` e chi modifica la
> superficie dei documenti.
> **Risultato:** sapere dove si vedono i commenti di un documento, cosa si
> fa con loro e cosa resta nel file.

Pagina figlia di [Documenti di Word](word-documents.md).

## Dove si vedono

- **A margine della pagina**, come in Word: ogni commento è una bolla con
  l'iniziale dell'autore, nel margine destro all'altezza del testo che commenta.
  Se ha delle risposte, un numero dice quanti messaggi sono. Un commento
  risolto ha il segno di spunta. Al passaggio del puntatore si legge l'autore e
  l'inizio del testo.
- La bolla apre il **filo**: il commento, le risposte e le azioni. È accesa col
  filo aperto o quando il cursore sta nel testo commentato. Con la tastiera Tab
  passa da una bolla all'altra nell'ordine del testo.
- La scheda **Commenti** dell'ispettore li elenca tutti, con autore, data,
  testo commentato e risposte. Una risposta data a un'altra risposta, come ne
  scrivono altri programmi, sta nello stesso filo.
- L'impostazione **Commenti a margine nei documenti**
  (`editor.rich-comment-margin`, accesa di partenza) toglie le bolle: i
  commenti si leggono allora nella scheda. In Lettura non ci sono mai.

## Cosa si fa

- Un commento nuovo (`Ctrl+Alt+M`, o **Commento** nel vassoio) segna il testo
  scelto. A un commento si risponde, si **risolve** o si riapre, si elimina con
  le sue risposte: dal filo o dalla scheda. Ogni gesto è un passo di Annulla.
- Se il commento o la risposta non entra nel documento, le parole restano nel
  campo, e si può riprovare. Se il commento a cui si rispondeva non c'è più, si
  ritrovano con **Commento**, anche quando a eliminarlo sei tu con una risposta
  a metà; se lo risolvi, il filo resta aperto con ciò che stavi scrivendo. Chi chiude aspetta un commento appena inviato; se
  arriva il rifiuto a documento già chiuso, le parole sono nell'avviso.
- La firma è il nome del profilo; se manca, Fub lo chiede la prima volta, e
  senza nome firma «Anonimo».
- In sola lettura i commenti si leggono e basta.

## Cosa resta nel file

- Il testo di un commento che c'era resta com'è: cambiare il paragrafo
  commentato, dentro o fuori dal testo commentato, salva `comments.xml`
  uguale al byte e i segni `w:commentRangeStart`, `w:commentRangeEnd` e
  `w:commentReference` con il loro numero
  (`crates/fub-format-rich/tests/graft.rs`).
- Le bolle sono della vista: non entrano nel documento né nel salvataggio.
