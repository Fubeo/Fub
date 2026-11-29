# Domande per l'utente · Cronologia ad albero

Quattro domande. Ognuna si legge da sola. La prima opzione è quella che consiglio.

## 1. Le punte dei rami e la pulizia delle versioni vecchie

Domanda: Con l'albero, quando torni a una versione di prima e riprendi a scrivere, il testo che c'era dopo resta in un ramo a parte. Fub ogni tanto cancella le versioni vecchie: dopo un giorno ne tiene una all'ora, dopo una settimana una al giorno, dopo 90 giorni nessuna. Oggi in ogni ora (o giorno) vince la versione più recente. Così l'ultima versione di un ramo lasciato da parte può sparire dopo un giorno, perché nella stessa ora c'è una versione più nuova sull'altra strada. Che cosa deve fare Fub con l'ultima versione di ogni ramo?

Opzioni:

- **Resta fino al limite di giorni (consigliata).** L'ultima versione di ogni ramo non viene diradata. Se ne va solo dopo i 90 giorni (o il limite scelto), come tutte. Motivo: non perdi il testo che avevi lasciato da parte, e il disco non cresce per sempre.
- **Si dirada come le altre.** Nessuna eccezione per i rami. Motivo: occupa meno disco, ma l'ultimo stato di un ramo può sparire dopo un giorno.
- **Resta per sempre.** Anche oltre il limite di giorni, come i testi messi in salvo a mano. Motivo: non si perde mai niente, ma ogni ramo resta sul disco per sempre.

## 2. Gli stati che il prototipo non disegna

Domanda: Il prototipo disegna la Cronologia di una nota con le sue versioni. Non disegna questi casi: una nota senza versioni; un file che non è una nota (per esempio un `.txt` o un `.csv`); un file che non è testo; una versione troppo grande da mostrare (oltre 4 MB). Come li mostra Fub?

Opzioni:

- **Con i pezzi che ci sono già (consigliata).** Nessuna versione: il messaggio del pannello Cronologia di oggi («Nessuna versione»). File di testo che non è una nota: la versione si mostra come testo semplice nella stessa pagina, con la stessa banda in alto. File non di testo o troppo grande: la banda in alto con «Ripristina» e una riga nella pagina («Questa versione non si può mostrare qui»). Quando arriverà il margine nuovo, i suoi stati vuoti prenderanno il posto del messaggio di oggi. Motivo: nessuna grafica inventata, e i casi rari funzionano subito.
- **Prima li disegno nel prototipo.** Aggiungo questi stati al simulatore, te li mostro e solo dopo si fanno. Motivo: tutto uguale al prototipo, ma la vista ad albero arriva più tardi.

## 3. «Copia il testo di questa versione»

Domanda: Oggi il pannello Cronologia ha un bottone «Copia», che mette negli appunti il testo di una versione. La banda del prototipo ha solo «Confronta con adesso», «Ripristina» e la crocetta. Che cosa facciamo con «Copia»?

Opzioni:

- **Resta, come bottone della banda (consigliata).** Un bottone piccolo con la sola icona, uguale alla crocetta, messo prima di lei, con il suggerimento «Copia il testo». Motivo: non togli una funzione che c'è già, e il bottone è un pezzo che il prototipo ha già.
- **Si toglie.** Per copiare, selezioni il testo nella pagina della versione e premi Ctrl C. Motivo: la banda resta identica al prototipo.
- **Prima lo disegno nel prototipo.** Motivo: tutto uguale al prototipo, ma questo pezzo arriva più tardi.

## 4. Il conto delle parole sulle versioni vecchie

Domanda: Nell'albero ogni versione mostra quante parole sono cambiate rispetto a quella da cui viene, per esempio «+12 −3». Le versioni nuove avranno questo conto da sole. Le versioni salvate prima di questo aggiornamento non ce l'hanno. Che cosa fa Fub con quelle?

Opzioni:

- **Le conta quando le mostra (consigliata).** La prima volta che apri la Cronologia di una nota, Fub legge le versioni vecchie che deve mostrare e ne conta le parole. Se lo ricorda finché Fub resta aperto. Non scrive niente sul disco. Motivo: vedi il conto su tutte le versioni; costa solo una breve lettura la prima volta.
- **Le lascia senza conto.** Le versioni vecchie mostrano solo l'ora. Il conto compare dalle versioni nuove in poi. Motivo: niente lavoro in più, ma le righe vecchie dicono meno.
