# Importare da Notion e da Airtable

> **Per chi:** chi porta in Fub le sue pagine e i suoi database di Notion, o le
> tabelle di Airtable.
> **Risultato:** sapere che cosa diventa ogni pagina, riga e proprietà,
> dall'export in ZIP o dal collegamento diretto, e che cosa resta testo.

Le tappe (anteprima, import, annullamento), i conflitti e i limiti di grandezza
sono quelli di ogni import: [Importare ed esportare](import-and-export.md).

## Un export di Notion

Lo ZIP che Notion scrive con «Export → Markdown & CSV» si importa come ogni
archivio, e l'importer lo riconosce dai nomi: pagine e database con l'id di
Notion (32 cifre esadecimali) in fondo. Diventa un vault ordinato, in
Markdown nativo:

- l'id si toglie dai nomi di file e cartelle, e la cartella `Export-…` che
  Notion mette sopra a tutto sparisce. Sparisce anche una cartella con un
  altro nome che contiene tutto, come quella che nasce quando l'export si
  estrae e si ricomprime; la cartella di una pagina, col suo id, resta col
  titolo della pagina. Due pagine nella stessa cartella con lo
  stesso titolo diventano `Titolo` e `Titolo 2`. I link fra le pagine, alle
  immagini e al database seguono il nome nuovo;
- un database arriva da Notion due volte, il `.csv` e la cartella con una
  pagina per riga. Il `.csv` entra così com'è, col nome pulito, e si apre
  dal link che lo chiama. Accanto al CSV con tutte le righe (`…_all.csv`)
  quello della vista resta un file, senza note sue. Ogni riga diventa **una** nota nella
  cartella del database: la pagina della riga, col suo testo, e le colonne
  del CSV come proprietà. Le righe `Chiave: valore` che la pagina ripeteva
  lasciano il corpo; una riga che dice altro resta. Una riga senza pagina
  diventa una nota con le sole proprietà e il titolo nell'H1;
- una colonna in cui ogni valore è un numero diventa numeri; una di soli
  `Yes` e `No` diventa vero o falso; una in cui ogni valore è una data come
  la scrive Notion diventa date ISO, che la Base, il calendario e la linea
  del tempo leggono:

  | Notion scrive | Diventa |
  |---|---|
  | `October 2, 2026` | `2026-10-02` |
  | `October 2, 2026 3:30 PM` | `2026-10-02T15:30` |
  | `October 2, 2026 3:30 PM (GMT+2)` | `2026-10-02T15:30+02:00` |
  | `October 2, 2026 → October 5, 2026` | `2026-10-02` e, nella proprietà `«colonna» fine`, `2026-10-05` |
  | `October 2, 2026 3:30 PM → 5:00 PM` | `2026-10-02T15:30` e `2026-10-02T17:00` |

  L'ora resta quella scritta e il fuso, se Notion lo scrive come `GMT±ore`,
  diventa l'offset: nessun fuso si inventa. Un fuso col nome (`CET`) non ha
  un offset certo, e il valore non si legge. Un intervallo dà due proprietà
  perché la linea del tempo legge l'inizio e la fine da due proprietà; se il
  CSV ha già una colonna `«colonna» fine`, la fine prende `«colonna» fine 2`.
  Si leggono solo le forme della tabella, coi mesi in inglese come li
  scrive l'export; una data in un'altra lingua o in un formato con le barre
  (`10/02/2026`, che può voler dire due giorni diversi) resta testo. Il
  testo di una pagina («14 novembre 2026» scritto a mano) non è una
  proprietà e resta com'è.

  Basta un valore che non si legge e la colonna resta testo, intera: nessun
  valore cambia di nascosto. Se la colonna aveva date di Notion, il rapporto
  lo avvisa col conto e col primo valore che non si legge. La prima colonna
  è il titolo, che sta nel nome del file e nell'H1;
- un callout (`<aside>`) diventa il richiamo `> [!note]`, con l'icona in
  testa al testo e le righe com'erano; uno scritto dentro un blocco di codice
  resta un esempio e non si tocca.

Il rapporto dice quanti nomi hanno perso l'id, quante righe di ogni database
si sono unite a una pagina e quante vengono dal solo CSV, e quali colonne
sono diventate numeri, date o vero/falso, e dove va la fine degli intervalli. Un
CSV che non si legge resta un file, e il rapporto dice perché le sue righe non
sono diventate note. Se un
database supera il tetto di 10 000 note di un import, il CSV entra lo stesso
intero e l'avviso dice quante righe restano solo nel CSV.

Un archivio diviso in parti si importa una parte alla volta: un database il
cui `.csv` e le cui pagine cadono in parti diverse non si unisce, e i link a
un file di un'altra parte perdono l'id con la stessa regola, senza sapere se
il nome ha preso un numero.

## Dal collegamento a Notion o ad Airtable

Nella finestra d'import la «Sorgente» può essere Notion o Airtable invece di un
file. Si scrive il link o l'id di una pagina o di un database Notion, oppure
di una base Airtable con, se serve, le tabelle separate da virgole (vuoto vuol
dire tutte). Le tappe restano le stesse: anteprima, import, annullamento.

Una pagina di Notion arriva con le forme che l'editor scrive da sé (vedi
[I blocchi dell'editor](editor-blocks.md)):

- il testo tiene grassetto, corsivo, barrato, codice, sottolineato, link e i
  nove colori, di testo e di fondo; i caratteri che in Markdown sarebbero
  sintassi restano testo;
- il codice tiene la sua lingua; ripiegabili, callout, colonne, indice,
  formule e tabelle tengono la loro forma; un segnalibro, un embed o
  un'anteprima di link diventano l'URL sulla sua riga; un blocco sincronizzato
  diventa il suo contenuto;
- le menzioni di una persona portano alla sua nota in `Persone/`, quelle di
  una data alla giornaliera di quel giorno, quelle di una pagina alla pagina;
- una sottopagina è una nota nella cartella della pagina, che diventa
  `Pagina/_index.md`, e al suo posto resta il link;
- immagini, file, PDF, video e audio caricati su Notion si scaricano nella
  cartella degli allegati del vault, con un link relativo. Il link di Notion
  scade dopo un'ora: un file che non si scarica tiene l'URL, il resto
  entra lo stesso e il rapporto dice perché. Gli URL esterni restano come sono;
- un database dentro la pagina non entra con lei: al suo posto c'è un avviso
  col link, e lo si importa a parte con il suo id. Ciò che non ha una forma
  in Fub compare nel rapporto.

Un database importato con il suo id dà una nota per riga, con le proprietà
nel front matter e sotto il contenuto della pagina, sottopagine e file
compresi; anche una riga importata da sola tiene le sue proprietà. Il
contenuto di una riga che non si legge non ferma le altre: la nota ha le sole
proprietà e il rapporto lo dice. Dopo cinque righe di fila senza risposta
l'import si ferma, prima di aver scritto qualcosa. Oltre 100 000 blocchi in
tutto, le righe che restano entrano con le sole proprietà e il rapporto le
conta. Le date diventano date ISO con la stessa regola dello ZIP:
le proprietà Date, le formule e i rollup che danno una data, la data di
creazione e quella dell'ultima modifica.

| L'API dà | Diventa |
|---|---|
| `2026-10-02` | `2026-10-02` |
| `2026-10-02T15:30:00.000+02:00` | `2026-10-02T15:30+02:00` |
| `2026-10-02T15:30:00.000` col fuso `Europe/Rome` | `2026-10-02T15:30+02:00` |
| inizio `2026-10-02`, fine `2026-10-05` | `2026-10-02` e, nella proprietà `«proprietà» fine`, `2026-10-05` |

L'offset che l'API scrive si tiene com'è. Se l'ora non ha offset e l'API
nomina il fuso, il fuso diventa l'offset di quel giorno, ora legale compresa.
Una data senza ora resta una data. La fine di un intervallo prende
`«proprietà» fine 2` se il database ha già una proprietà con quel nome. Una
data che non si legge, per esempio con un fuso sconosciuto o nell'ora che il
cambio all'ora legale salta, resta testo intera, col fuso tra parentesi. Il
rapporto dice dove va la fine degli intervalli e quante date di ogni
proprietà sono rimaste testo.

Le altre proprietà prendono la forma più vicina fra quelle che la Base legge
(vedi [I tipi delle proprietà](../reference/property-types.md)):

| L'API dà | Diventa |
|---|---|
| un numero, anche di una formula o di un rollup | il numero, `8` |
| una casella, o una formula vero/falso | `true` o `false` |
| uno Stato o una Selezione | il nome dell'opzione, `In corso` |
| un testo | il testo; con un `#` tra virgolette, così resta intero |
| Persone | la lista dei nomi; l'email solo se il nome manca |
| «Creato da», «Modificato da» | il nome, o l'email se il nome manca |
| una Selezione multipla | la lista delle opzioni |
| una Relazione | la lista dei link alle note importate insieme, `[[Ada]]`; di una pagina che non è nell'import, il suo indirizzo su Notion |
| File | la lista dei file: uno caricato su Notion entra negli allegati, `[[attachments/conto.pdf]]`; uno esterno è un link Markdown col suo nome |
| un rollup che mostra una lista | la lista dei suoi valori |
| un id unico | `TASK-42`, o il solo numero senza prefisso |

Numeri, caselle e testi seguono la stessa regola dello ZIP e di
[ogni CSV](import-and-export.md#le-colonne-di-un-csv). Una proprietà che si
chiama come una chiave scritta dall'import (`title`, `source_id`…) prende un
numero, `source_id 2`. Il link di un file caricato su Notion scade dopo
un'ora: in un database molto grande qualche file può scadere prima di essere
scaricato, e allora resta il suo URL con un avviso; lo stesso vale per i file
dentro un rollup, che non si scaricano. Nelle voci di un rollup una data è ISO come le
altre, ma un intervallo non ha una seconda proprietà dove andare e resta su
una riga, `2026-10-02/2026-10-05`; anche qui una data che non si legge
resta testo e il rapporto la conta. Le persone di più righe di un rollup
diventano una lista sola.

Una forma che Fub non sa leggere resta il JSON di Notion, come testo: un
pulsante, un rollup che Notion non ha finito di calcolare, una persona di cui
l'API dà solo l'id (l'integrazione non ha il permesso di leggere le persone).
Il rapporto dice per ogni proprietà quante volte è successo e la forma, mai
il valore: nomi ed email delle persone stanno nella nota e non nel rapporto.

Una base Airtable dà una nota per record, `Tabella-Titolo.md`, col titolo
preso dal campo principale della tabella. I campi diventano proprietà:

| Airtable dà | Diventa |
|---|---|
| un collegamento ad altri record | la lista dei link alle loro note, se sono nello stesso import; altrimenti resta l'id e il rapporto li conta |
| una selezione multipla o un altro elenco | una lista |
| un allegato | il file negli allegati del vault, col link |
| una persona | il nome, o l'email se il nome manca |
| una data | la data ISO |
| un codice a barre, un pulsante, un testo dell'AI | il testo, l'indirizzo, il testo |

Il campo principale e i tipi vengono dallo schema della base, che il token
legge col permesso `schema.bases:read`. Senza, le tabelle si scrivono per nome
e il titolo viene dal campo `Name` o `Title`; il rapporto lo dice.

Il connettore ha bisogno di un token. Lo si incolla una volta nel riquadro
«Token» e si salva su questa macchina, nella cartella di configurazione,
leggibile dal solo proprietario. La finestra dice soltanto se un token c'è e
permette di sostituirlo o di toglierlo; non lo mostra mai. Il token non
viaggia con la richiesta d'import: il connettore lo legge quando il job parte.
Dalla palette gli stessi passi sono `connector.token` e `connector.tokens`.
Dettagli del file in
[Layout su disco](../reference/on-disk-layout.md).
