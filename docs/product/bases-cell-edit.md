# La cella in modifica della Base

Che cosa succede al testo che si sta scrivendo in una cella di una
[Base](bases.md), prima di Invio, quando le righe si ridisegnano o la nota
cambia da fuori. Il codice è `apps/client/src/editors/base/surface.ts`
(`cellDrafts`, `confirmCell`); i test sono in
`apps/client/src/editors/base/surface-cell-draft.test.ts`.

## Il testo resta nel campo

Un ridisegno della tabella (un'altra nota salvata, la stessa nota cambiata da
fuori, lo scorrimento, un indice aggiornato) rifà le celle. Il campo che si
stava scrivendo riprende il suo testo, il fuoco e il cursore dov'era (o ciò che
vi si era scelto), non il valore del disco.

Lo stesso vale per il titolo di un gruppo e per «Nuova nota»: chi apre e chiude
i gruppi con la tastiera resta sul titolo che ha premuto.

## La riga su cui si sta è sempre in vista

L'intestazione e il piede restano fermi mentre la tabella scorre, e in un
riquadro basso la tabella si stringe con lui. La riga raggiunta con le frecce,
con Tab o con un clic si ferma fra i due, mai sotto.

## I testi su più righe

Un testo su più righe (`note: |`) nella cella si legge su una riga e non si
cambia: il campo butterebbe gli a capo e la nota li perderebbe. Si cambia nella
nota, come gli elenchi e i collegamenti. Se diventa di più righe mentre lo si
sta scrivendo nella cella, il campo resta col testo scritto. Nella Bacheca,
aprire il nome di una colonna così e uscire senza cambiarlo non la rinomina.

## I numeri

Un numero si legge coi separatori della lingua («12.000», «3,14»). Quando la
cella prende il fuoco il campo torna al valore com'è («12000», «3.14159»): è
quello che si scrive, si copia e si annulla. Un clic mette il cursore sulla
cifra cliccata, in fondo al numero alla fine del valore; con Tab si sceglie
tutto. Uscendo senza cambiarlo tornano i separatori.

È un'eccezione alla regola per cui aprire un testo non lo sposta: i separatori
che spariscono muovono le cifre di qualche pixel. Tenerli fino alla prima
battuta le lascerebbe ferme, ma il campo conterrebbe un testo diverso dal
valore, e nell'app Linux la prima lettera si perderebbe.

## Le date

Una data si legge come giorno e mese («12 ago») e col fuoco il campo diventa la
data intera (`2026-08-12`), col cursore in fondo; il campo è già largo quanto
quella. Un testo che non è una data ISO non si scrive: cambierebbe la data in
testo. La cella lo dice e il testo resta nel campo; per togliere la data si
svuota la cella.

## La conferma

Alla conferma (Invio, Tab, un clic fuori) la cella si scrive contro il valore
che la proprietà aveva quando si è cominciato a scrivere, con il controllo
del comando sul valore letto. Un cambio di un'altra proprietà della stessa
nota non conta.

Se si continua a scrivere mentre la cella si sta salvando, il testo nuovo
resta nel campo. Confermarlo (o cambiare vista, o chiudere la pagina) lo
scrive subito dopo la prima scrittura, contro il valore appena salvato. Se
intanto la Base passa in sola lettura, o la nota esce dalla vista, compare
l'avviso per copiarlo.

Se intanto quella proprietà è cambiata, niente si scrive. La cella resta col
tuo testo, bordata di rosso, e sopra le righe la Base dice «“Nota” è
cambiata mentre scrivevi in “colonna”», con due scelte:

- «Mantieni il mio testo» scrive sopra il valore di adesso, ancora col
  controllo: se la nota cambia di nuovo, la scelta torna;
- «Usa la versione su disco» lascia il testo e rilegge la nota.

Se la nota cambiata non è più nella vista (un filtro la esclude), l'avviso
riporta il testo scritto, con «Copia il mio testo» al posto di «Mantieni».

## La scrittura non riuscita

Se la scrittura fallisce per un'altra ragione (disco pieno, Base passata in
sola lettura, colonna non scrivibile), il testo non sparisce. Resta nella
cella, bordata di rosso, e sopra le righe un avviso dice il motivo e il testo
scritto, con due scelte:

- «Riprova» ripete la scrittura;
- «Usa la versione su disco» lascia il testo e rilegge la nota.

Se la Base è in sola lettura, o la nota non è più nella vista, al posto di
«Riprova» c'è «Copia il mio testo». Tornando scrivibile il bottone torna
«Riprova». Anche ricominciare a scrivere nella cella toglie l'avviso.

Cambiare vista fa prima partire la scrittura delle celle ancora in modifica,
contro la vista di partenza.

## La specie del valore

Una data con l'ora si legge nella cella col solo giorno: scriverci un altro
giorno (`2026-08-12`) cambia quello e tiene ora e fuso. Un numero scritto in
una cella vuota è un numero se la proprietà non ha un tipo dichiarato e ogni
altro valore della colonna lo è; «007» resta testo (`typed-value.ts`).

Il testo scritto tiene la specie che la proprietà aveva: un numero resta un
numero, un sì/no un sì/no, un elenco un elenco (di quella sola voce); in una cella
vuota di una proprietà a elenco la prima voce apre l'elenco. Il tipo
dichiarato nel registro vince su quello del valore. Un testo che somiglia a un
numero resta testo, se la cella aveva un testo; e sopra un numero restano testo
`007` e ciò che un numero non è. Una proprietà che è un oggetto YAML, o
un elenco con dentro oggetti o altri elenchi, non si sostituisce con niente,
nemmeno se il registro la dichiara di un altro tipo: la scrittura è rifiutata.
Svuotarla resta possibile. La regola è del comando
`note.property.set`, che riceve il valore letto (`keeping_kind` in
`crates/fub-features/src/properties/commands.rs`).

Un testo o una data scritti senza virgolette nella nota restano senza, anche
quando li cambia un trascinamento. Le virgolette compaiono solo dove servono:
YAML leggerebbe altro (`a: b`, `[[Nota]]`), oppure il testo nuovo somiglia a un
numero, a un sì/no o a una data e quello di prima non era una data.

## Esc e la chiusura

Esc lascia perdere il testo e mostra il valore del disco. Chiudere la Base
scrive le celle ancora in modifica. Una cella in conflitto non si scrive
sopra la nota cambiata: l'avviso di chiusura dice la nota, la colonna e il
testo. Una cella la cui scrittura era fallita riprova un'ultima volta alla
chiusura (tranne in sola lettura), e se fallisce ancora l'avviso riporta il
testo. Se la Base si chiude mentre una cella si sta salvando e nel campo c'è
del testo più nuovo, l'avviso riporta quello.

## I fogli

Nei fogli di calcolo la cella aperta è testo in sospeso della sessione del
documento, e un cambio del file da fuori diventa il conflitto della nota
([la griglia](../architecture/grid-surface.md)). La Base non può usare la stessa via:
il file che cambia è una nota della vista, non il file `.base` della
sessione, e la regola sta nella superficie della Base.
