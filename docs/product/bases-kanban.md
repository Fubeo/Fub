# La bacheca della Base

La vista Bacheca di una [Base](bases.md) (`kanban`): una corsia per ogni
valore della proprietà del raggruppamento (`group`), con le note come schede.
Il codice è `apps/client/src/editors/base/surface.ts` (`drawKanban`); le
corsie e i loro nomi stanno in `apps/client/src/editors/base/kanban-lanes.ts`,
quelle aggiunte a mano, che ricorda lo stato della vista, in `added-lanes.ts`,
la scelta della proprietà in `apps/client/src/editors/base/view-keys.ts`. Le
corsie di una Selezione o di uno Stato: [Nella Bacheca di una
Base](../reference/property-types.md#nella-bacheca-di-una-base).

## Le corsie di una bacheca nuova

Una bacheca aggiunta con «+» ([Una vista nuova](bases.md#una-vista-nuova))
prende come corsie, nell'ordine:

1. il raggruppamento della vista aperta;
2. la prima proprietà delle note dichiarata Stato, poi Selezione, nel
   registro dei tipi;
3. fra le colonne della vista e poi le proprietà delle note (`defaultLaneKey`):
   1. una proprietà di testo che si chiama «stato» o «status» (maiuscole o
      no);
   2. la prima di testo (o lista) con pochi valori nelle note della vista: al
      più 12, e almeno una corsia con due note;
   3. se nessuna ne ha così pochi, quella di testo che ne ha meno;
   4. solo se non ce n'è nessuna di testo, la prima casella sì/no.

Mai una data o un numero: una proprietà con anche un solo valore di quelle
specie, o che mescola sì/no e testo, non fa corsie da sola. Una Base con
«approvato» (sì/no) e «stato» nasce quindi per stato.

## Le corsie e le schede

Le corsie sono i valori della proprietà come compaiono nelle note, con «∅»
per le note che non la dicono. Su una casella sì/no (dichiarata Casella nel
registro dei tipi, o con soli valori sì/no nelle note) le corsie si chiamano
«Sì», «No» e, se qualche nota non la dice, «Vuoto»; «Sì» e «No» ci sono
sempre, anche vuote. Posare una scheda in «Sì» o «No» scrive `true` o `false`
(non il testo), in «Vuoto» toglie la proprietà; «+ Scheda» crea la nota con
quel valore. Le corsie di una casella non si rinominano e la bacheca non ne
aggiunge.

Anche nelle altre bacheche una scheda posata prende il valore delle schede che
stanno già nella corsia, della loro specie (un numero, un elenco, un link), e
la corsia «∅» toglie la proprietà (`laneWrite`). Una data cambia giorno e tiene
l'ora e il fuso che aveva (`dateShownOn`). In una corsia vuota, fra soli
elenchi di testo, «a, c» sono due voci. Una corsia non si rinomina col
nome di un'altra, nemmeno se è vuota o la ricerca la nasconde. Il nome nuovo tiene la
specie dei valori: «a, b» di un elenco diventa «a, c» come due voci; dove il
nome non basta (un link, un oggetto, un numero che diventa parola) la corsia
non si rinomina, lo si dice e nessuna nota è scritta (`laneRename`). Le
modifiche si preparano tutte insieme: se il core le rifiuta non si scrive
niente. Poi una nota cambiata altrove resta com'è e non ferma le altre, ogni
altro errore ferma; il messaggio dice in quante note il nome è passato e
perché non in tutte (`writeLane`). La bacheca tiene al più
128 corsie aggiunte a mano (`MAX_ADDED_LANES`): oltre, lo dice e non ne
aggiunge.

Ogni scheda mostra il titolo della nota come la Tabella (`noteTitle`: il nome
del file senza cartella né `.md`); il percorso intero sta nel suggerimento.
Le Schede e l'Elenco seguono la stessa regola.

Da tastiera, col fuoco sul titolo di una scheda, `Alt+←` e `Alt+→` la spostano
nella corsia accanto; il fuoco la segue, e resta sulla stessa nota anche quando
la vista si ridisegna. Nella prima e nell'ultima corsia non fanno niente, e non
diventano «Indietro» e «Avanti» della finestra.

## Cambiare la proprietà

Sopra le corsie, «Corsie per» dice la proprietà del raggruppamento e la
cambia: il menu offre le colonne della vista e poi le proprietà delle note,
tranne le date. Sceglierne una scrive `group` (`{ key: … }`) con
`base.view.set`, come lo scriverebbe la mano. Le corsie vuote aggiunte dalla
bacheca erano della proprietà di prima: se ne vanno quando il file prende la
nuova, e restano se la rifiuta, anche se intanto la Base si chiude.

Trascinando una scheda, la corsia sotto il puntatore prende un bordo
d'accento in 120 ms (`laneDropTarget` in `editors/base/lane-drop.ts`), e lo
perde quando il puntatore esce o la scheda si posa.

Una bacheca il cui file non dice `group` lo scrive al posto delle corsie e
offre la stessa scelta. In sola lettura e in una Base dentro una nota il menu
mostra la proprietà ma è spento. La data del calendario si cambia allo stesso
modo dalla sua testa ([Il calendario della Base](bases-calendar.md)).
