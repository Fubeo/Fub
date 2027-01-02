# Disegni grandi

> **Per chi:** chi apre disegni di decine di migliaia di elementi: una
> mappa, lo schema di un impianto, una lavagna piena, un disegno venuto da
> un altro programma.
> **Risultato:** sapere fin dove un disegno resta modificabile, che cosa fa
> la vista quando il disegno è grande, quanto ci mettono l'apertura, la
> vista, la scelta e un tratto, e come lo si misura.

Un [disegno](drawing.md) si modifica fino a 50 000 elementi e 20 MiB; oltre
si apre in sola lettura ([formato della scena, limiti](../reference/scene-format.md#11-limiti)).
Fino a quel limite l'editor è lo stesso di un disegno piccolo: gli stessi
strumenti, la stessa scelta, gli stessi annulli. Cambia soltanto il modo in
cui la vista segue i gesti.

## La vista

Da 5 000 forme, mentre la vista si muove, con la rotella, lo zoom, le dita o
i tasti, il disegno la segue tutto insieme, come un'immagine: il browser lo
compone senza ridisporre né ridipingere niente, e uno zoom ingrandisce per
un momento i pixel di prima, che possono sembrare sfocati. 150 millisecondi
dopo che la vista si è fermata il disegno si ridipinge nitido nella vista
nuova. Sotto le 5 000 forme ogni passo della vista ridisegna subito.

L'immagine che segue la vista è ciò che si vede più un margine attorno, un
quarto del lato più lungo della vista: tanto può scoprire uno spostamento, o
uno zoom indietro, prima che il disegno si ridipinga. Un passo che andrebbe
oltre, e un salto, come il passaggio a un'altra tavola o uno zoom di più del
doppio, ridisegnano subito, come in un disegno piccolo: non si vede mai un
bordo vuoto, e un disegno largo, con centinaia di tavole viste da vicino,
non costa più di uno stretto.

Quel ridisegno è un fotogramma solo, ma in un disegno grande si sente: il
browser ridispone ogni testo alla scala nuova. Con 49 900 elementi, 1 280 dei
quali testi, dopo uno zoom costa circa 80 ms, la metà per i testi; dopo uno
spostamento, che non cambia la scala, meno di 20.

In ogni disegno il puntatore lo prende un velo trasparente sopra il foglio,
e l'editor trova da sé che cosa c'è sotto, con l'indice che usa per la
scelta: il browser non deve cercarlo fra decine di migliaia di elementi a
ogni movimento. Per chi disegna non cambia niente.

## Quanto ci mette

Il banco delle scene grandi apre tre lavagne, di 5 000, 20 000 e 49 900
elementi, con fondi, titoli, gruppi, forme e tratti a penna, e le percorre
come farebbe una persona. Su macchina-di-sviluppo, un mini PC con un Ryzen 7 7730U,
a riposo, nel peggiore di otto giri, dall'evento al fotogramma dipinto:

| | 5 000 elementi | 20 000 | 49 900 |
|---|---:|---:|---:|
| Apertura, fino all'ultimo oggetto dipinto | 1,2 s | 1,5 s | 3,1 s |
| Un passo della rotella o di Ctrl+rotella | 10 ms | 6 ms | 12 ms |
| Un movimento della penna | 3 ms | 5 ms | 10 ms |
| Un tasto dello zoom | 18 ms | 23 ms | 32 ms |
| Il clic che sceglie | 22 ms | 32 ms | 48 ms |
| Il tasto di uno strumento | 15 ms | 20 ms | 31 ms |
| Il rilascio del tratto | 50 ms | 179 ms | 432 ms |
| Annulla | 34 ms | 99 ms | 224 ms |
| Un passo che ridisegna subito | — | 30 ms | 72 ms |
| Il ridisegno quando la vista si ferma | — | 47 ms | 86 ms |

La lavagna di 5 000 elementi ha meno di 5 000 forme: la sua vista ridisegna
a ogni passo, e non si assesta.

Ciò che segue un gesto o risponde a un comando cresce poco con la misura
del disegno; ciò che scrive cresce con lei. Le voci della scena e le
coordinate del testo si ricavano solo dove il passo ha cambiato il testo:
gli elementi che stanno tutti prima della modifica tengono le voci di prima,
gli stessi oggetti, e un tratto in fondo a un livello non rilegge i
megabyte che lo precedono. I primi figli di un livello uguali a prima si
riprendono in blocco, e le coordinate tengono anche la coda del testo che
il passo lascia uguale, spostata della differenza di lunghezza: un tratto
in un livello basso non rilegge i livelli sopra di lui. L'operazione di testo che il passo manda si
prova solo sulle righe che cambiano, e il testo si ricompone riprendendo
quello dei gruppi e dei livelli che il passo non tocca. Le righe
dell'albero degli oggetti si riprendono per gli oggetti senza figli che
hanno la stessa voce, lo stesso oggetto da scegliere e gli stessi nomi.
Dopo un tratto l'albero degli oggetti e i pannelli accanto
si rifanno dopo il fotogramma che mostra il disegno nuovo, non prima; prima
di loro, in un compito ciascuno, si ricavano la scena, la struttura del
disegno da cui l'albero legge le voci e l'indice degli oggetti. Prima del fotogramma il rilascio non rifà né
l'indice degli oggetti né la scena intera: il livello corrente si ricava
dai soli livelli, la barra del riquadro non chiede la scena quando il
motore risponde che non si perde niente, e la frase che dice quanti oggetti
ha il disegno arriva dopo il fotogramma. Il testo nuovo si confronta col vecchio a blocchi
che raddoppiano finché sono uguali e poi si dimezzano intorno alla prima
differenza: pochi confronti anche su megabyte di testo.
L'indice con cui si scelgono gli oggetti riprende interi i livelli in cima
che il passo non ha toccato, se nessuno dei loro oggetti rimanda ad altri
elementi (ritagli, maschere, punte, istanze, copie, testi su un tracciato) e
non contengono blocchi estranei. Nel livello toccato, se la sua testa è
quella di prima e non ritaglia, ogni figlio rimasto allo stesso posto
riprende il suo oggetto senza rifare stile, matrice e percorso; negli altri
casi riprende la misura di ogni oggetto non cambiato. Il primo passo dopo molti ridisegni della vista paga
anche il garbage collector del browser.

Le forme di un gruppo con più di 512 figli stanno in blocchi da 256: gruppi
`g` senza attributi, che non cambiano la resa
([`blocks.ts`](../../apps/client/src/editors/spatial/painter/svg-dom/blocks.ts)).
Quando una forma cambia, il motore della pagina rifà il riquadro del suo
contenitore passando su tutti i figli: con 47 000 forme sotto un gruppo
solo erano 11–14 ms per ogni cambio, a blocchi meno di un millisecondo. I
blocchi restano gli stessi fra un passo e l'altro: una forma nuova entra
nel blocco della vicina, e solo un blocco troppo pieno si divide.

## Il banco

Il banco si lancia con `npm run bench:large` (da `apps/client/`; l'elenco
completo dei comandi è in
[testing-and-quality.md](../development/testing-and-quality.md#banchi)).
Il banco ([`large.mjs`](../../apps/client/bench/large.mjs)) apre il disegno
nell'app vera, nello spazio Completo, e fa otto corse: lo zoom coi tasti, la
rotella che porta un rettangolo al centro della vista, Ctrl+rotella su di
lui, la rotella e Ctrl+rotella col disegno sei volte più grande della
vista, un clic che sceglie il rettangolo, i tasti di due strumenti, un
tratto a penna e Annulla. Ogni passo si controlla: lo zoom tiene fermo il suo punto, la
rotella sposta del suo passo, la scelta dice «1 oggetto scelto.» e mostra la
misura del rettangolo, il tratto aggiunge un tracciato solo sulla strada del
puntatore, e Annulla lo toglie.

Le soglie, in CI a ogni push:

- un passo che **segue un gesto** dipinto entro 50 ms, tre fotogrammi;
- uno che **risponde a un comando** entro 100 ms;
- uno che **scrive** entro 250, 500 e 1 000 ms, per i tre disegni;
- l'**assestamento** della vista, e un passo che ridisegna subito, entro
  100, 150 e 300 ms;
- l'**apertura** entro 4, 6 e 10 secondi; per i due disegni grandi la soglia
  segue la macchina: 3 e 6 volte l'apertura del disegno di 5 000 elementi
  della stessa corsa, quando è più larga, con un tetto di 9 e 16 secondi
  (`openLimit` in `bench/large-rules.mjs`);
- nessun compito lungo, oltre 50 ms, fuori dai passi che rispondono,
  scrivono o ridisegnano e dagli assestamenti;
- nessuna pausa del browser, oltre 100 ms, fuori dai passi: un compito
  lungo che nessun fotogramma lungo (`long-animation-frame`) copre, perché
  non fa girare codice della pagina e non la disegna.

Un passo è un evento solo: un compito del runner che cade nel suo
fotogramma, come il garbage collector, lo porta da solo sopra la soglia, e
un compito del runner fra due passi fa da solo un compito lungo fuori dai
passi. Per questo ogni corsa si fa tre volte, ognuna dallo stesso stato, e
si giudicano sulla **mediana** dei tre giri, con le stesse soglie, ogni
passo, l'assestamento peggiore di ogni giro e il compito lungo peggiore
fuori dai passi (zero per un giro che non ne ha): un campione storto non la
sposta, una lentezza vera tocca tutti i giri. Il referto ha ogni campione e
il peggiore di ogni giro. L'apertura si misura una volta.

Per i compiti lunghi tre giri non bastano sempre: a 49 900 elementi, sui
runner, il primo giro della scelta passa i 50 ms in una corsa su tre (fa il
lavoro che si fa una volta), gli altri due in meno del 2 % dei giri, e allora
un solo giro caldo storto fa la mediana. Quando la mediana è rossa ma almeno
un giro sta sotto la soglia, il banco fa altri **quattro giri di conferma** e
giudica la mediana dei sette, con la stessa soglia (`judgeConfirmed` in
`bench/large-rules.mjs`). Un compito lungo che torna in quasi ogni giro resta
rosso; tre giri tutti sopra lo sono subito, e una corsa verde dura come
prima. Passi, assestamenti e pause si giudicano sempre sui primi tre giri.

La pausa del browser ha una soglia sua perché la mediana non la toglie: nelle
tracce di Chromium del rilascio del tratto a 49 900 elementi è la chiusura
della raccolta della memoria di V8 (`MajorGC`), un compito senza codice della
pagina di 45-57 ms sul cluster rallentato tre volte e di 53 sul runner, che
cade in quasi ogni giro. Ne fanno parte le tabelle deboli della pagina
(togliendole tutte la pausa scende di circa 6 ms) e i riferimenti deboli
degli elementi della pagina (circa 13 ms); il resto è marcare e compattare
il mucchio di un disegno così grande. La soglia di 100 ms guarda che il
mucchio non raddoppi; i 50 ms restano per ciò che fanno la pagina e il suo
disegno. Ogni compito lungo del referto dice la sua causa (`cause`:
`script`, `frame`, `none`).

Il banco prova anche sé stesso: un passo sbagliato e uno lento, piantati
apposta, devono fargli vedere il rosso. Il referto, con ogni passo, sta in
`apps/client/bench/.output/large.json`; le soglie, con le misure su cui
poggiano, anche nel [budget prestazionale](performance-budget.md#i-disegni-grandi).

## Chi monta l'editor

La soglia delle 5 000 forme è `LARGE_SCENE_SHAPES`, in
`apps/client/src/editors/spatial/painter/svg-dom.ts`, con la vista portata
dalla radice del painter. La lavagna del banco sta in
`apps/client/bench/large-fixture.ts`: lo stesso numero di elementi dà sempre
lo stesso disegno. Non c'è niente da montare: le scene grandi valgono in
tutti e due gli spazi.
