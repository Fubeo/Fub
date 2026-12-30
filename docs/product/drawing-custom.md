# Disegni, spazio di lavoro e barra

> **Per chi:** chi vuole l'editor del disegno a misura di come disegna.
> **Risultato:** sapere che cosa offrono gli spazi Completo e Semplice, come
> si sceglie quali strumenti stanno nella colonna, e che cosa porta ogni parte.

L'editor dei [disegni](drawing.md) ha due spazi di lavoro. **Completo**, quello
di partenza, offre tutto: ogni strumento, ogni comando, ogni pannello; gli
strumenti rari stanno nelle tendine della colonna e tutto si trova con la
ricerca dei comandi (`Ctrl+/`). **Semplice** è per disegnare a mano o col dito:
nella colonna, con caselle grandi da 44 px, la Selezione, la Mano, lo Zoom, la
Penna, l'Evidenziatore, la Gomma, il Rettangolo, l'Ellisse, la Linea, la
Freccia e il Testo; poi i colori, i gesti delle dita, le immagini, il
pannello delle proprietà, dove sta anche il titolo, ed «Esporta». In fondo alla colonna il pulsante **Completo** riporta tutto con un
clic. Nelle annotazioni di un PDF il Semplice ha gli strumenti di partenza
delle annotazioni. Lo spazio filtra soltanto ciò che si offre: un disegno si
apre uguale nei due, e cambiare spazio non lo modifica.

## Sceglierlo

Nella banda del disegno, in fondo al foglio (vedi [la banda](drawing-view.md#la-banda-del-disegno)),
il primo bottone è **Spazio** con il nome dello spazio in uso: si apre col
clic o con Invio, e il suo menu ha
Semplice e Completo, poi gli otto spazi del Disegno completo (vedi [Gli spazi
di lavoro](#gli-spazi-di-lavoro)), poi quelli che hai salvati. Dal menu ≡
«Disegno», Spazio di lavoro ha ancora Completo e Semplice. Lo spazio è
un'impostazione del vault, `draw.workspace`, un id di testo (`full`,
`simple`, un preset o uno salvato), che vale per chiunque apra il vault e che
un plugin o una macro non cambiano. Nelle Impostazioni, nel gruppo «Disegni»,
«Spazio di lavoro» è ora un campo di testo con l'id, non più una scelta a
elenco: si sceglie dalla banda. Cambia dal vivo, anche nei disegni aperti,
senza riaprirli e senza perdere la selezione o la cronologia; chi monta
l'editor lo sceglie con `space` e `setSpace`
(`apps/client/src/editors/spatial/tools/editor.ts`).

Con il componente «Disegno completo» spento la banda mostra lo stesso bottone:
gli otto spazi del Completo sono grigi, con il perché, e «Apri Componenti…»
porta alla riga per accenderlo. Il Completo è quello nativo, e il file si apre
e si salva come prima. Uno spazio che nessuno conosce vale Completo.

In una finestra larga al più 700 px, o in un riquadro largo al più 480, la
colonna va sotto il foglio, in una riga che scorre di lato; col dito, a ogni
larghezza, le caselle sono da 44 px.

## Gli spazi di lavoro

Gli otto spazi del Disegno completo vengono dai preset di Scrittoio (Automation,
Layout, Painting, …), con i nomi di Fub: Completo classico, Automazione,
Impaginazione, Pittura, Ricalco, Stampa e prova, Tipografia, Web. Ognuno è un
dato (`apps/client/src/editors/spatial/completo/spazi.ts`): la scheda che apre
(Design o Livelli), la sezione dell'ispettore, i righelli, la fila delle
opzioni e le famiglie da preparare. Scegliere uno spazio prepara quelle
famiglie in sottofondo, e non cambia il file né entra nella cronologia.

Che cosa fa ora, e che cosa resta:

- la scheda si apre; la sezione dell'ispettore si apre solo quando esiste, e
  fino ad allora lo spazio la salta;
- la colonna dei preset è quella di serie: le caselle di ogni spazio
  aspettano gli strumenti del motore nell'indice;
- i righelli e la fila delle opzioni sono dati dello spazio: non cambiano
  ancora la finestra, che ha il suo righello e la sua fila di sempre.

«Ripristina» riporta lo spazio in uso ai suoi dati. «Salva lo spazio di
lavoro…» salva con un nome la colonna, la scheda, la sezione e i righelli
dell'editor. Il nome di uno spazio di serie non si può usare; con quello di
uno spazio salvato Fub chiede prima di sostituirlo. In uno spazio salvato
«Personalizza la barra…» cambia la sua colonna, non quella degli altri.
«Gestisci gli spazi di lavoro…» sceglie uno spazio salvato, e lo rinomina o lo
elimina; eliminare lo spazio in uso torna al Completo.

Gli spazi salvati sono in `draw.workspaces`, un elenco di voci JSON, ognuna
con la sua versione (`"v": 1`). Una voce rotta non si usa e si lascia com'è;
una di una versione più nuova si mostra spenta, con il perché, e non si
riscrive. Un salvataggio non cancella mai ciò che non legge
(`apps/client/src/editors/spatial/tools/saved-workspaces.ts`).

## La barra fluttuante

Sulla scrivania gli strumenti stanno di serie nella **barra fluttuante**: in
testata le schede (nel Completo «Disegna», «Forme e taglio», «Trasforma»,
«Testo e vista»; nel Semplice «Disegna» e «Testo e aiuti»), la ricerca
(`Ctrl+/`) e il menu ≡; sotto, il ripiano coi riquadri della scheda (per
esempio «Selezione», «Disegno», «Forme base»), a caselle o a righe; di lato la
barra dei preferiti, che la sua maniglia mette a sinistra, a destra o in
basso, e che ricorda il posto per ciascuno spazio. Con ≡ › «Barra
fluttuante» spento torna la colonna degli strumenti: la scelta vale per i
disegni che si aprono dopo e anche per quello aperto. La colonna resta sempre
nel foglio di annotazioni di un PDF, nella scheda di una nota e nel disegno
dentro un documento, che stanno in un riquadro piccolo; quello che segue sulla
colonna vale lì e con la barra spenta.

## Personalizza la barra

Dal menu ≡, **Personalizza la barra…** apre l'elenco degli strumenti offerti,
uno per riga, prima quelli della colonna nel loro ordine e poi gli altri. La
casella mette o toglie uno strumento; le frecce ↑ e ↓, o il trascinamento,
cambiano il posto. La Selezione non si toglie. La colonna cambia mentre si
sceglie; **Salva** la tiene, **Annulla** la rimette com'era, **Ripristina**
torna a quella di serie. Uno strumento tolto dalla colonna resta col suo tasto
e nella ricerca dei comandi.

La colonna è un'altra impostazione del vault, `draw.toolbar`: l'elenco degli
strumenti nel loro ordine, vuoto per quella di serie, e «Azzera» la riporta lì.
Nelle Impostazioni ha una casella per strumento, accesa per quelli che la
colonna mostra: tutte, con quella di serie. Quella della Selezione è ferma.
Uno strumento rimesso va in fondo; l'ordine si sceglie nell'editor, e le
Impostazioni lo conservano.

## Dalle versioni precedenti

Prima degli spazi l'editor aveva quattro livelli d'interfaccia, Essenziale,
Standard, Esperto e Personalizzato, in `draw.level`, e le parti del
Personalizzato in `draw.custom`. I livelli se ne sono andati (decisione 0231),
e con loro le due impostazioni: un vault che le ha le tiene nel suo file, ma
nessuno le legge né le scrive più. Senza `draw.workspace` scelto l'editor
parte da Completo, qualunque livello ci fosse prima.

## Che cosa porta una parte

Una parte porta i suoi pulsanti e i suoi tasti. Completo le ha tutte; il
Semplice ha gli stessi strumenti, i colori personalizzati, la vista ruotata
coi gesti, la griglia, le immagini dal vault, il pannello delle proprietà e la finestra
«Esporta». Ciascuna fa ciò che dice la sua sezione in [Disegni](drawing.md).
Le parti dell'Esperto e quelle dello Standard che non sono rimaste se ne sono
andate (decisione 0231): Lazo, Tavola, Contagocce, Sfumatura, Poligono,
Connettore, i colori e gli stili del documento, le campiture, le guide
intelligenti, i righelli e le guide, la simmetria della penna, presentare, il
ritaglio e le raccolte di forme.

| Parte | Spazio | Che cosa porta |
| --- | --- | --- |
| Penna, Evidenziatore, Gomma, Rettangolo, Ellisse, Linea, Freccia | Semplice | lo strumento, col suo tasto (l'Evidenziatore con `Maiusc+P`) |
| Testo | Semplice | lo strumento Testo (`T`), dopo le forme: un clic scrive «Testo» lì, lo sceglie e mette il fuoco nel campo «Testo» del pannello delle proprietà, dove si scrive; c'è anche senza il motore del disegno |
| Colori personalizzati | Semplice | «Altro colore…» e l'anello del colore scelto |
| Vista ruotata, gesti e menu radiale | Semplice | girare la vista (`4`, `6`, `5`, `Ctrl+Maiusc` con la rotella, due dita) e il pulsante dell'angolo; i tocchi di due e tre dita; il [menu radiale](drawing-radial.md) (clic destro, pressione lunga, clic della rotella, tasto della penna, `Maiusc+F10`); «Penna e dita…» in «Pagina e griglia» |
| Immagini dal vault | Semplice | «Immagine dal vault…» (`Ctrl+I`) |
| Pannello delle proprietà | Semplice | «Proprietà», il pannello accanto al foglio |
| Finestra «Esporta» | Semplice | «Esporta…» apre la finestra con il disegno, la selezione o le tavole, i sei formati, la misura e l'anteprima ([Disegni, esportare](drawing-export.md)) |
| Punte delle linee | Completo | nel pannello delle proprietà «Punta d’inizio» e «Punta di fine», in «Aspetto» ([Disegni, punte delle linee](drawing-tips.md)) |
| Seleziona simili e isola i gruppi | Completo | il menu «Selezione avanzata», anche col tasto destro e `Maiusc+F10`; il clic con `Ctrl` dentro i gruppi e i gruppi nell'albero; isolare un gruppo |
| Blocca e nascondi | Semplice | bloccare e nascondere gli oggetti, e tornare indietro: «Blocca» della barretta, i comandi in cima a «Design», `Ctrl+Maiusc+L` e `Ctrl+Maiusc+H`, i segni dell'albero, «Sblocca tutto» e «Mostra tutto» ([Disegni, selezione avanzata](drawing-selection.md#bloccare-e-nascondere)) |
| Raggruppa, ordina, allinea e distribuisci | Completo | questi comandi della barra «Disponi», coi loro tasti, e il suo campo «Opacità»; Duplica (`Ctrl+D`) c'è nei due spazi, nel Semplice anche nella barretta ([Disegni, trasformare](drawing-transform.md)) |
| Livelli | Completo | il pulsante «Livelli» e «Sposta in un livello»; scegliere oggetti rende corrente il loro livello; nell'albero i nomi, il filtro, le miniature e le righe da trascinare |
| Pagina e griglia | Semplice | la griglia e il suo aggancio, `#` e `%`, nel pulsante «Pagina e griglia» |
| Forme dal tratto | Completo | il tratto a penna tenuto fermo che diventa una forma, la sua casella in «Pagina e griglia», e «Rendi forma» nella barra «Disponi» |
| Cronologia | Completo | il pulsante «Cronologia» e il suo pannello: i passi, i salti e i segni |
| Verifica dell'accessibilità | Completo | il pulsante «Accessibilità» e il suo pannello: i problemi con le correzioni e l'ordine di lettura; la descrizione chiesta a ogni immagine che entra |
| Collegamenti alle note | Completo | «Collega a una nota…» (`Ctrl+K`) e «Togli il collegamento» (`Ctrl+Maiusc+K`) |
| Copia e incolla lo stile | Completo | «Copia lo stile» (`Ctrl+Alt+C`) e «Incolla lo stile» (`Ctrl+Alt+V`) |

Senza «Livelli», nel Semplice, il disegno va nel livello più alto che si vede
e non è bloccato. La barra «Disponi» compare quando, per la selezione, ha
almeno un comando, e sta accanto alla selezione; la casella che la riporta in
cima al foglio è in «Pagina e griglia». Ci sono nei due spazi: la Selezione,
copia, taglia e incolla, le immagini incollate, l'albero degli oggetti, aprire
un collegamento con `Alt+Invio` o col suo segno, e «Apri come sorgente».

## Quando una parte se ne va

Passare al Semplice mentre si usa una parte che non ha la chiude: da un
gruppo isolato si esce, la cronologia e la verifica dell'accessibilità si
chiudono. Il disegno non cambia.

`?` elenca i tasti delle parti offerte, e nel Semplice **Mostra tutto**
aggiunge in fondo quelli di Completo, con una frase che dice dove si sceglie.

Uno strumento di `draw.toolbar` che l'editor non conosce, scritto da una
versione più nuova o tolto come il Testo, resta dov'è e non conta: la versione
che lo conosce lo ritrova.
