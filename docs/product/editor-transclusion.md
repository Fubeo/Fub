# La trasclusione viva

> **Per chi:** chi riporta in una nota una sezione o un blocco di un'altra.
> **Risultato:** sapere come si scrive dentro la nota riportata, dove va il
> testo, che cosa succede quando qualcosa cambia sotto, e come si mette lo
> stesso blocco in più note.

## Che cosa si vede

Un embed di una sezione di un'altra nota (`![[Riunioni#Decisioni]]`) si vede
in Scrittura come un vassoio col filo d'accento: in testata la provenienza
(«Riunioni › Decisioni») e, al passaggio o col fuoco, **Modifica qui** e
**Apri**, che va alla nota d'origine col nome che ha adesso, anche se è stata
rinominata mentre ci si scriveva; se non c'è più lo dice, e non crea una nota.
Il testo resta nella nota d'origine: la trasclusione lo scrive dove sta.
L'embed di un blocco (`![[Riunioni#^decisioni]]`) è un blocco sincronizzato,
qui sotto: le regole del salvataggio sono le stesse.

Finché la nota riportata non arriva, il suo posto tiene l'altezza che aveva
l'ultima volta che si è vista a quella larghezza, anche in Lettura: il testo
sotto non salta. La memoria è della finestra, non del file
(`editors/text/profiles/markdown/embed-heights.ts`). La prima volta, nella
Scrittura che si scrive, il posto tiene almeno il vassoio con una riga, e
cresce quando il contenuto arriva: allora Scrittura e Lettura tengono ferma la
riga che si sta leggendo, quella a un terzo della vista dall'alto (o la prima
dopo l'incorporato, se il punto di lettura cade su di lui). Per un secondo e
mezzo dall'arrivo ogni cambio d'altezza riporta quella riga dov'era, entro un
pixel; la rotella, un tocco, un tasto, un clic o una modifica smettono subito,
e così uno scorrimento che fa l'editor (un salto a un titolo, il riquadro
gemello che segue). Un incorporato sotto il punto di lettura sposta solo il
testo che gli sta sotto. Se più incorporati arrivano insieme, vale la riga
letta al primo arrivo; ma se quella riga è il posto di un incorporato che
arriva dopo, la tutela passa alla riga che lo segue. La regola è una sola
(`editors/text/profiles/markdown/reading-anchor.ts`); la Scrittura la applica
con CodeMirror (`embed-anchor.ts`), la Lettura sulla resa
(`reading-embed-anchor.ts`), anche quando l'incorporato che cresce sta sopra
la vista.

- **Modifica qui**, o Invio sul blocco scelto, o «Modifica qui» nel gruppo
  «Trasclusione» della barra, apre dentro l'embed un editor sul solo tratto,
  col bordo d'accento e la fascia «Scrivi in X: si salva là, con la sua
  revisione. Esc esce.», col cursore in fondo al tratto. **Esc** (o
  **Fatto**) salva ed esce, e il fuoco torna su «Modifica qui»; un Esc che
  l'editor usa già (la chiusura in grigio, un completamento) resta suo, come
  nella sbirciata.
- L'editor del tratto è la superficie ristretta della sessione dell'origine:
  con l'origine aperta in un riquadro, anche con modifiche non salvate, si
  scrive sullo stesso testo, e ogni battuta passa all'altro riquadro;
  l'annulla è di ciascuno. Una scheda di nota della lavagna monta la stessa
  Scrittura, e la sua trasclusione fa lo stesso.
- Si scrive un livello solo: una trasclusione dentro quella riportata resta da
  leggere. Una nota che riporta sé stessa non si scrive da lì, e lo dice. La
  nota intera (`![[Riunioni]]`) si apre e basta.
- Il salvataggio è quello della nota d'origine, con la sua revisione: una
  revisione cambiata nel frattempo dà il conflitto di ogni riquadro, con le
  sue scelte, dentro la trasclusione; Esc non esce finché non si sceglie.
- Chiudere la nota che ospita salva l'origine; se non si salva, chiede come
  un riquadro che si chiude.
- Un'àncora che non c'è (un blocco senza id, un titolo cambiato) non apre
  niente e lo dice. Un tratto tolto o riscritto altrove mentre si scrive, o
  l'origine cancellata, fermano l'editor sull'ultimo testo, da leggere. Una
  nota rinominata segue il nome nuovo. Un'origine in sola lettura (chiusura in
  corso, prestata a un'app) non si apre, e dice perché; se ci diventa mentre
  si scrive, l'editor del tratto si ferma subito e lo dice, e riprende da sé
  quando finisce.
- Un link Markdown scritto nella nota riportata parte dalla cartella di quella
  nota, non da quella che la ospita: vale per il clic, la sbirciata, la scheda
  al passaggio e il trascinamento.
- Una nuova resa della nota che ospita (l'origine salvata) aspetta che si esca
  dall'editor del tratto: chi scrive non perde il fuoco.

## Il blocco sincronizzato

Lo stesso blocco in più note: nel file è l'embed del blocco col suo id,
`![[Nota#^id]]`, che Obsidian legge uguale. Non c'è un formato in più.

- **Blocco sincronizzato…** nel menu del blocco (un blocco solo, non le
  proprietà), o «Sincronizza in un'altra nota» nello spazio comandi, sul
  blocco del cursore: si sceglie la nota («Sincronizza in un'altra nota»), e il comando `note.block.sync` dà al
  blocco un id se non ce l'ha (`^a1b2c3`, a fine riga; su una riga sua dopo
  un recinto o una tabella) e scrive l'embed in fondo all'altra nota. In una
  voce d'elenco l'id va in coda al suo testo, prima di codice, tabelle,
  citazioni e voci figlie; una voce che comincia con uno di questi non ha testo
  che possa portarlo, e Fub lo dice. Le due
  scritture sono un piano solo: tutte e due o nessuna, con un **Annulla** che
  rimette le due note com'erano. Un id già usato nell'altra nota non si
  riusa; un id chiesto da chi chiama segue la regola delle ancore (lettere,
  cifre, `-` e `_`) e si confronta con quelli della nota senza badare a
  maiuscole e minuscole, come li confronta il link; un blocco cambiato mentre si sceglie, o una nota cambiata da fuori
  dopo la lettura, non scrivono niente e lo dicono.
- **Blocco di un'altra nota** nel «/» (dopo «Trasclusione»): si sceglie la
  nota e un suo blocco; il comando gli dà l'id, poi l'embed si scrive al
  posto del «/». Se l'id non si scrive, la nota resta com'era e lo dice.
- Nella nota che lo ospita il blocco sincronizzato sta come un blocco suo:
  niente vassoio né «Modifica qui», un filo d'accento discreto a sinistra e,
  al passaggio o col fuoco, la targhetta **Sincronizzato con …** con **Apri**.
  Un clic sul testo (Invio sul blocco scelto, «Scrivi qui» nel gruppo «Blocco
  sincronizzato» della barra) apre la superficie ristretta
  sul blocco, col cursore dove si è cliccato, senza fascia; **Esc**, o il
  fuoco che va altrove, salva ed esce. Una voce d'elenco si scrive con tutto
  ciò che le sta sotto, come si vede.
- Salvataggio, conflitto, sola lettura e nota rinominata sono quelli della
  trasclusione viva. Il blocco d'origine cancellato lascia al suo posto
  **Blocco non trovato**.
- Un blocco sincronizzato non monta niente finché non ci si scrive: dieci in
  una nota non pesano sulla battuta.

## Dove sta nel codice

- `apps/client/src/editors/text/profiles/markdown/transclusion.ts`: la
  trasclusione viva (`Transclusions`, `LiveTransclusion`), sulla superficie
  ristretta di `editors/core/range-surface.ts`; `markdown/mount.ts` la monta
  sugli embed (`transclude`) e tiene ferma la resa mentre si scrive;
  `state/document-controller.ts` (con le sue parti `document-controller-*.ts`) le dà le sessioni e il conflitto di un
  riquadro;
- `apps/client/src/editors/text/profiles/markdown/block-groups.ts`: «Modifica
  qui» nel gruppo «Trasclusione» della barra;
- `crates/fub-features/src/commands/sync_block.rs`: il comando
  `note.block.sync` (l'id e l'embed, un piano solo);
  `apps/client/src/editors/text/profiles/markdown/blocks/sync-to.ts` le
  domande del menu del blocco e del «/», caricate al primo uso;
  `apps/client/src/state/sync-block.ts` la strada dal client;
- `apps/client/bench/scene/shell-scrittura.mjs`: le scene `trasclusione-viva-*`, sulla nota
  della Live `trasclusione` di `bench/live-fixture.ts`.
