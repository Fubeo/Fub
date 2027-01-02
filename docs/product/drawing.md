# Disegni

> **Per chi:** chi disegna in un vault, o ne apre i disegni.
> **Risultato:** sapere come si apre, si modifica e si legge un file `.svg`, e
> che cosa resta del file dopo una modifica.

## Un disegno è un file SVG

Con la feature `draw` dell'host, accesa nel build predefinito, un `.svg` ha il
formato `svg` e si apre come disegno: il profilo `vector` della famiglia
`canvas` (`apps/client/src/editors/spatial/surface.ts`). Senza la feature resta
testo con l'anteprima accanto ([Editor e anteprima](editor-and-preview.md)).
Un disegno nuovo nasce vuoto o da un modello: [Nuovo disegno](drawing-new.md).

Il codice dell'editor si scarica la prima volta che un disegno si apre, e non
pesa su chi non ne apre. Se non arriva, il riquadro lo dice, e «Apri come
sorgente» mostra comunque il testo (`apps/client/src/editors/spatial/lazy.ts`).

Le annotazioni di un PDF usano lo stesso editor, con le pagine del PDF sotto:
le descrive [Annotazioni dei PDF](pdf-annotations.md).

Il file resta un SVG che qualunque browser o editor apre; «Esporta…» ne fa un
PNG, un JPEG, un SVG pulito, un PDF o un file di Excalidraw o di draw.io
([Disegni, esportare](drawing-export.md)).
Un disegno che viene da Excalidraw o da draw.io entra con
[Disegni, importare](drawing-import.md); i dati che servono a Fub stanno in
pochi attributi del namespace `fub`: la
forma esatta è nel [formato della scena](../reference/scene-format.md), le
modifiche che il disegno ci scrive nelle [operazioni sulla scena](../reference/scene-operations.md),
il perché nell'[ADR 0203](../decisions/0203-superfici-spaziali.md). Quanto
regge un disegno di decine di migliaia di elementi lo dicono i
[disegni grandi](drawing-large.md).

## Modalità

Il disegno offre tre modalità, nell'ordine del menu:

- **Visualizzazione** (la civetta), la predefinita: il documento intero come
  immagine, con lo zoom del visore. Proietta su `reading`.
- **Modifica** (la matita): la barra degli strumenti e il foglio. Proietta sul
  ruolo `live_preview`, quindi il comando Live la raggiunge; `Mod-E` passa
  dall'una all'altra.
- **Sorgente** (il codice): il testo del file nello stesso riquadro; proietta
  su `source` ([Disegni, sorgente](drawing-source.md)).

Come nel simulatore, la modalità è **di quel disegno** in quel riquadro: passare
un disegno in Modifica non porta in Modifica il prossimo che si apre. La scelta
segue la rinomina, si perde chiudendo il riquadro e non si scrive su disco: alla
riapertura dell'app ogni disegno torna in Visualizzazione. Chi crea un disegno
(«Nuovo disegno», anche dalla palette) lo trova in Modifica.

In Visualizzazione il file non entra mai nel DOM della shell: è un `<img>` da un blob,
che non esegue script e non carica risorse; i caratteri dell'app e del vault
e le immagini del vault vi entrano coi loro byte ([immagini](drawing-images.md), [caratteri](drawing-fonts.md)). Se il disegno ha un
titolo, l'immagine si chiama col titolo; altrimenti col nome del file. Sotto
l'immagine ci sono la descrizione del disegno, che l'immagine annuncia come
sua, i collegamenti del disegno, uno per pulsante (vedi «Collegamenti»), e
«Oggetti del disegno», l'elenco degli oggetti in albero: chiuso finché non lo
si apre, e costruito soltanto allora.

## Disegnare

Sulla scrivania gli strumenti stanno di serie nella **barra fluttuante**, a
schede e riquadri ([Disegni, spazio di lavoro e barra](drawing-custom.md#la-barra-fluttuante));
con ≡ › «Barra fluttuante» spento, e sempre in un PDF, in una nota o in un
documento, stanno nella colonna, descritta qui.

La colonna ha gli strumenti a gruppi; i più rari nelle
tendine, che si aprono tenendo premuta la casella, col tasto destro o con la
freccia a destra. Nel Disegno completo la colonna ha sei gruppi (selezione,
disegno, forme, modifica, colore, vista) e in fondo **Tutti gli strumenti**
apre il [cassetto](drawing-view.md#il-cassetto-degli-strumenti). Col motore presente la colonna del Completo ha solo gli strumenti del motore con la riga della mappa «fatto», nessuno di Fub, e nemmeno il pulsante delle immagini del vault (come in VectorCraft l'immagine si mette dal menu; finché il motore non arriva restano quelli di Fub), e la riga delle opzioni in alto ha solo le opzioni dello strumento scelto, senza il colore, gli spessori, la modifica, i livelli e la vista di Fub (uno strumento senza opzioni la lascia vuota; il menu ≡, Annulla, Ripeti ed «Esporta» restano): le selezioni, la vista e i ventuno dei tracciati ([penne](drawing-pen.md#la-penna-di-bézier-disegno-completo)). Le caselle che non stanno nello spazio della colonna passano nel cassetto. Quando la colonna passa dagli strumenti di Fub a quelli del motore, o al contrario (il motore arriva dopo l'apertura, si spegne, o si entra nel Completo dal Semplice), lo strumento scelto passa a quello della stessa casella dall'altra parte, o alla Selezione se la casella non ne ha: la Selezione di Fub diventa quella del motore, con le sue maniglie, e la colonna ha sempre uno strumento acceso; un gesto in corso finisce prima. Ogni strumento ha un tasto: selezione (`V`), inchiostro (`P`),
evidenziatore (`Maiusc+P`), gomma per oggetto (`E`), rettangolo (`R`),
ellisse (`O`), linea (`L`) e freccia (`Maiusc+L`); la
**Mano** (`H`) e lo **Zoom** (`Z`) muovono la vista in tutti e due gli spazi
([Disegni, vista](drawing-view.md#muovere-e-ingrandire-la-vista)). Il colore
si sceglie col selettore, gli otto colori consigliati in cima, tondi e col
nome ([Disegni, colori](drawing-colors.md)); gli spessori sono tre. Le forme
chiuse nascono con un riempimento leggero del loro colore («Tinta») e si possono
passare a Vuoto o Pieno dalla
[fila delle opzioni dello strumento](drawing-options.md).

Tasto centrale, due dita, rotella e `Spazio` col mouse muovono la vista. Ogni
gesto si annuncia ai lettori di schermo; se è rifiutato, un avviso dice perché.

Con la selezione gli oggetti scelti stanno in una cornice, con le maniglie
che li ridimensionano e li ruotano: [Disegni, trasformare](drawing-transform.md).
Copia, taglia e incolla parlano SVG, fra i disegni e con gli altri programmi
([Disegni, appunti](drawing-clipboard.md)); un'immagine entra coi suoi byte, o
dal vault per riferimento ([Disegni, immagini](drawing-images.md)).

## Completo e Semplice

L'editor ha due spazi di lavoro: **Completo**, quello di partenza, offre
tutto; **Semplice** offre gli strumenti per disegnare a mano o col dito, con
caselle grandi, e il pulsante «Completo» in fondo alla colonna. Si sceglie dal
primo bottone della banda in fondo al foglio, «Spazio»
([la banda del disegno](drawing-view.md#la-banda-del-disegno)), dal menu ≡
«Disegno», con «Spazio di lavoro», o nelle Impostazioni, nel gruppo
«Disegni»: è un'impostazione del vault, `draw.workspace`. «Personalizza la
barra…», nello stesso menu, sceglie quali strumenti stanno nella colonna e in
che ordine ([Disegni, spazio di lavoro e barra](drawing-custom.md)). Lo spazio
filtra soltanto ciò che si offre: un disegno si apre uguale nei due, e
cambiare spazio non lo modifica.

Chi monta l'editor sceglie lo spazio con `workspace` e lo cambia dal vivo con
`setWorkspace` (`apps/client/src/editors/spatial/tools/editor.ts`).

Nel Semplice, sopra la scelta, c'è una **barretta** con le azioni di tutti i
giorni ([Disegni, proprietà](drawing-properties.md#la-barretta-del-semplice)).

Oltre agli strumenti per disegnare, il Completo ha:

- la **«Selezione avanzata»**: i simili, i gruppi isolati, gli oggetti bloccati e nascosti ([Disegni, selezione](drawing-selection.md));
- nelle «Proprietà» le **punte delle linee** ([Disegni, punte delle linee](drawing-tips.md)), e nella barra «Disponi» l'**«Opacità»** ([Disegni, effetti e fusione](drawing-effects.md#lopacità-nella-barra));
- l'**evidenziatore** (`Maiusc+P`), dopo la penna: un tratto largo, costante e a
  punte piatte, che lascia vedere ciò che copre senza ingrigirlo, scritto come
  un tratto a penna con `fub:tool="highlighter"`, `fill-opacity="0.5"` e la
  fusione Moltiplica ([penne](drawing-pen.md)). Parte giallo, con colore
  e spessori suoi, 8, 16 e 24 unità, e la penna ritrova i propri quando torna;
- le **forme dal tratto**: un tratto a penna tenuto fermo alla fine diventa
  una forma pulita ([Disegni, forme dal tratto](drawing-ink-shapes.md));
- **«Altro colore…»**, dopo la tavolozza: un codice come `#3a7bd5`, anche di
  tre cifre o senza `#`, o il selettore del sistema. Il colore resta come un
  anello in più col codice per nome, che dice se sul bianco sta sotto il 3:1;
- **«Immagine dal vault…»** (`Ctrl+I`), nel gruppo «Inserisci»: un'immagine
  che è già nel vault ([Disegni, immagini](drawing-images.md));
- **«Copia lo stile»** e **«Incolla lo stile»** (`Ctrl+Alt+C`, `Ctrl+Alt+V`),
  da un oggetto agli altri ([Disegni, appunti](drawing-clipboard.md));
- il pannello delle **«Proprietà»**, accanto al foglio, per scrivere coi
  numeri com'è fatta la selezione: [Disegni, proprietà](drawing-properties.md);
- l'albero degli oggetti come **pannello dei livelli**: i nomi, il filtro, le
  miniature e le righe da trascinare ([Disegni, pannello dei livelli](drawing-layers.md));
- la **vista ruotata**, i **gesti** delle dita, la curva della penna
  ([Disegni, vista e gesti](drawing-view.md)) e il **menu radiale**
  ([Disegni, menu radiale](drawing-radial.md));
- la **«Cronologia»**, accanto al foglio: i passi, per tornare a uno qualsiasi
  in un colpo, e i segni ([Disegni, cronologia](drawing-history.md));
- la verifica dell'**«Accessibilità»**, accanto al foglio: i problemi, ognuno
  con la sua correzione, e l'ordine di lettura ([Disegni, accessibilità](drawing-accessibility.md)).

Di queste il Semplice tiene l'evidenziatore, «Altro colore…», «Immagine dal
vault…», il pannello delle proprietà e la vista ruotata coi gesti; il resto
sparisce dalla colonna.

Col motore acceso il Completo ha i suoi strumenti, fra cui Lazo, Tavola,
Contagocce, Sfumatura, Poligono e Testo. Quelli che Fub aveva con gli stessi
nomi, e il Connettore, se ne sono andati con lo Standard di FubDraw (decisione 0231), con i
colori e gli stili del documento, le campiture, le guide, i righelli e le
misure, la simmetria della penna, il ritaglio delle immagini, le raccolte di
forme e la presentazione. Ciò che hanno scritto nei file resta e si vede:
[tavole](drawing-boards.md), [connettori](drawing-connectors.md), che seguono
ancora gli oggetti a cui sono agganciati, [sfumature](drawing-gradients.md),
[campiture e motivi](drawing-patterns.md), [stili](drawing-styles.md),
[ritagli](drawing-masks.md), [testi](drawing-typography.md) ed
[etichette](drawing-labels.md). Non si creano e non si cambiano più; un
oggetto che li porta si sceglie, si sposta, si trasforma e si elimina come
gli altri.

## Il menu ≡

Il menu ≡ (nella barra fluttuante, o nella testata con la colonna) ha due
piani, come nel simulatore. Il primo elenca i gruppi, ognuno col numero dei
suoi comandi («Oggetto 34 ›»), e le voci dirette come «Esporta…»; in fondo una
nota dice come trovare un comando al volo (nel Semplice con `Ctrl /`). Un
gruppo senza comandi non compare; uno che prepara le voci quando si apre
mostra solo «›».

Scegliere un gruppo (clic, Invio o `→`) sostituisce il foglio col secondo
piano: «‹ Menu» per tornare (anche `←` o Backspace, col fuoco sul gruppo di
prima), il nome del gruppo col suo numero, poi le voci. Le voci dirette stanno
in cima; ogni sottomenu diventa una sezione col suo nome, e i livelli più
profondi si leggono per esteso («Allinea › A sinistra»). Una voce spenta dice
il perché a destra; una spunta che resta aperta cambia subito, e torna com'era
se il comando non riesce. Il secondo piano è largo 300 px e al più alto quanto
il 70 % della finestra e la tavola meno 24 px; scorre dentro.

Esc o un clic fuori chiudono e rendono il fuoco al ≡; un secondo clic sul ≡
aperto lo chiude. Nel Completo le voci vengono dal motore, con quelle di Fub
che non hanno un doppione; spegnere il motore chiude il menu aperto.

## Finestre dei comandi

Un comando del Completo che chiede dei parametri, come «Sposta tracciato»,
apre una finestra con i suoi campi: i numeri con la loro unità e i loro
limiti, la scelta a segmenti, la casella, il testo e il colore, che si
sceglie col selettore di colore (per esempio quello di «Ombra esterna» o della
luce del 3D). Con **«Anteprima»**
accesa il foglio mostra l'esito prima di applicarlo, e la finestra sta di lato
senza coprirlo; l'anteprima parte appena la finestra è pronta, e poi al più
ogni 120 millisecondi, col valore dell'ultimo momento. **OK** applica il
comando una volta sola, come un passo della cronologia; **Annulla** ed **Esc**
chiudono senza fare niente, e **Invio** conferma come OK.

Un numero fuori dai suoi limiti non si prende: il campo dice quali sono, e OK
resta spento finché il valore non rientra. Se la funzione del comando non si
carica, per esempio perché la memoria dei motori è piena, la finestra lo dice
e offre «Riprova». Chiudere il disegno chiude la finestra senza eseguire
niente. I valori dell'ultima volta restano per la sessione, non vanno sul
disco.

## Disporre

Nello spazio Completo, finché c'è qualcosa di scelto, accanto alla selezione
galleggia la barra «Disponi», o in cima al foglio se lo si sceglie nelle
proprietà: `Alt+F10` ci porta il fuoco ed `Esc` lo riporta al foglio. Ogni
comando è un passo di annulla, e la selezione segue ciò che ha fatto. I tasti
scritti qui valgono finché il motore non arriva; poi valgono i
[suoi](drawing-keys.md), e barre, menu e «Tasti» mostrano quelli.

- **Duplica** (`Ctrl+D`) mette le copie sopra gli originali, 24 pixel più in
  basso a destra, con id nuovi; la selezione passa alle copie, e un secondo
  `Ctrl+D` prosegue la fila.
- **Raggruppa** (`Ctrl+G`) mette due o più oggetti in un gruppo nuovo, al
  posto del più alto; un oggetto di un livello trasformato vi entra con la
  trasformazione che lo lascia dov'era. **Separa** (`Ctrl+Maiusc+G`) porta i
  figli al posto del gruppo, ciascuno con la trasformazione del gruppo, con lo
  stile che ne ereditava e con l'opacità moltiplicata dalla sua; titolo e
  descrizione del gruppo se ne vanno con lui. Senza selezione i tasti lo dicono.
- **Ordine** porta in primo piano (`Ctrl+Maiusc+]`), avanti di un posto
  (`Ctrl+]`), indietro di un posto (`Ctrl+[`) o in secondo piano
  (`Ctrl+Maiusc+[`), nel livello di ciascun oggetto. Sul foglio fanno lo
  stesso `PagSu` e `PagGiù`, con `Maiusc` agli estremi. Le parentesi valgono
  per posizione: su una tastiera italiana sono `è` e `+`, e il menu le scrive
  così ([tasti del motore](drawing-keys.md)). Il menu spegne la
  voce che non cambierebbe niente.
- **Allinea e distribuisci** allinea i bordi o i centri della selezione al
  suo riquadro, o alla pagina se l'oggetto è uno solo; distribuire lascia
  fermi il primo e l'ultimo e mette spazi uguali fra tre o più oggetti.

Ordine, gruppi e separazione spostano gli elementi come sono scritti, e
riscrivono solo ciò che cambia davvero. Una parte che Fub non sa scrivere,
come un `<use>` estraneo, si sposta com'è e riceve ciò che il gruppo le dava;
se un foglio del disegno sceglierebbe altri elementi, a chi cambierebbe
aspetto si scrive lo stile di prima ([Disegni, appunti](drawing-clipboard.md)).

## Livelli

Un livello del disegno è un gruppo figlio della radice con `fub:layer`. Il
livello corrente, i comandi del pulsante «Livelli» e lo spostamento fra i
livelli stanno in [Disegni, pannello dei livelli](drawing-layers.md).

## Griglia e pagina

Nello spazio Completo la barra ha il pulsante «Pagina e griglia». La griglia è
un aiuto della vista e non entra nel file: un disegno si apre uguale con la
griglia e senza. Resta l'ultima scelta, su questa macchina: un disegno aperto
dopo, anche dopo un riavvio, ha la griglia com'era nell'ultimo. Non entra
nemmeno nelle impostazioni del vault, così su un vault condiviso ognuno ha la
sua. Il menu ha:

- **Mostra la griglia** (`#`): righe sottili sopra la carta e sotto il
  disegno, su tutto il foglio, con una riga più marcata ogni cinque. Le righe
  stanno sui multipli del passo contati dall'origine della scena, l'angolo
  della pagina di un documento nuovo, e restano lì quando la pagina cresce.
  Quando lo zoom le avvicina sotto gli 8 pixel se ne vede una ogni cinque, poi
  una ogni venticinque;
- **Aggancia alla griglia** (`%`), che vale anche con la griglia nascosta;
- il **passo**: 5, 10, 20, 50 o 100 pixel, che dividono tutti la pagina di un
  documento nuovo. La prima volta si parte da 20, con la griglia nascosta e
  l'aggancio spento. In un documento che misura in un'altra unità i passi
  sono di quell'unità, e ciascuna ricorda il suo;
- **Adatta la pagina al disegno**.

`#` e `%` valgono come si scrivono, anche con `AltGr`. Ogni cambiamento si
annuncia, per esempio «Griglia visibile.» o «Passo della griglia: 50.», e chi
monta l'editor lo legge e lo sceglie con `grid`, `setGrid` e `onGridChange`.

Con l'aggancio:

- le forme vanno da un incrocio all'altro;
- uno spostamento col puntatore porta sull'incrocio più vicino l'angolo della
  geometria più vicino al punto preso. Il contorno resta fuori, perché esce
  dalla griglia anche in una forma disegnata agganciata;
- tenendo premuto `Ctrl` o `⌘` mentre si trascina, si posa libero;
- con una selezione, le frecce portano l'angolo in alto a sinistra della
  geometria alla riga seguente, cinque righe più in là con `Maiusc`; con `Ctrl`
  o `⌘` portano il lato destro o quello in basso alla riga seguente, ferma
  l'angolo in alto a sinistra, ma non oltre la prima riga dopo il lato opposto;
- senza selezione le frecce portano il cursore all'incrocio seguente, cinque
  righe più in là con `Maiusc`; con `Ctrl` o `⌘` lo muovono libero di un pixel;
- **Duplica** scosta le copie di un numero intero di passi, e un'immagine
  incollata ha l'angolo in alto a sinistra sull'incrocio più vicino.

L'unità del documento si sceglie nella sezione «Documento» delle proprietà
([Disegni, proprietà](drawing-properties.md)); le guide tirate dai righelli
e le altre misure stanno in [Disegni, unità e guide](drawing-rulers.md).

**Adatta la pagina al disegno** porta la pagina attorno a tutto il disegno,
livelli nascosti e bloccati compresi, con 20 unità di margine, e la allarga
fino a numeri interi. Riscrive `viewBox`, `width` e `height` della radice e la
carta, gli oggetti restano dove sono, ed è un passo di annulla. La voce si
spegne, e dice perché, quando il disegno è vuoto o la pagina è già adattata.

Nel Semplice la griglia si vede e aggancia come nel Completo: si accende con
`#` e l'aggancio con `%` (col motore `Ctrl+'` e `Ctrl+Maiusc+'`).

## Testo

Un testo che il disegno porta, scritto da Fub o da un altro programma, si
vede col suo carattere, il suo corpo, il suo colore e la sua trasformazione, e
si sceglie, si sposta, si trasforma e si elimina come gli altri oggetti; i
campi della sezione «Testo» delle proprietà ne cambiano il carattere, il corpo
e l'allineamento. Nel Completo col motore un testo si scrive e si cambia sul
posto, con lo strumento Testo ([nel Disegno
completo](drawing-typography.md#nel-disegno-completo)); nel Semplice, e senza
il motore, le parole si cambiano con «Apri come sorgente». In Visualizzazione
e in una nota, dove il disegno è un'immagine, il testo ha i caratteri del
foglio: l'immagine li porta dentro, fino a 384 KB, e il file non cambia. Come
il file scrive un testo è in [Disegni, tipografia](drawing-typography.md).

## Collegamenti

Un collegamento del disegno è un `a` attorno ad alcuni oggetti, con un `href`
verso un documento del vault: una nota, un altro disegno, un PDF. Gli altri
programmi lo seguono come un link, e in Fub backlink e grafo contano i
collegamenti dei disegni come quelli delle note.

Nello spazio Completo, nella barra «Disponi» (i tasti valgono senza motore):

- **Collega a una nota…** (`Ctrl+K`) chiede il documento in un elenco dei
  file del vault, da filtrare per nome o percorso, e mette gli oggetti scelti
  in un collegamento nuovo, al posto del più alto. La selezione passa al
  collegamento. Un collegamento non ne contiene un altro: se fra gli oggetti
  scelti ce n'è già uno il pulsante è spento, e `Ctrl+K` dice perché.
- Con un collegamento scelto da solo lo stesso pulsante è **Cambia il
  collegamento…**: l'elenco parte dal documento a cui porta adesso, e la
  scelta riscrive soltanto l'`href`, insieme a un `xlink:href` accanto.
- **Togli il collegamento** (`Ctrl+Maiusc+K`) porta gli oggetti al posto del
  collegamento, dove si vedevano e con lo stile che ne ereditavano, e la
  selezione passa a loro. Come per Separa, le parti che Fub non sa
  scrivere si spostano come sono, con ciò che il collegamento dava loro.

Un comando che fonde o consuma gli oggetti scelti non parte se farebbe sparire
un indirizzo: [quali sono e come fare](drawing-shapes.md#fusioni-e-collegamenti).

Collegare, cambiare e togliere sono un passo di annulla ciascuno. L'`href` è
relativo alla cartella del disegno e si scrive come lo scrive Fub quando un documento cambia nome: le lettere accentate
restano, gli spazi e gli altri caratteri che un URL non ammette diventano codici
`%`, per esempio `../Note/Perché%20piove.md`, e un nome il cui primo segmento
sembra uno schema (`nota:1.md`) prende `./` davanti. Quando il documento cambia
nome o cartella, Fub riscrive il collegamento del disegno come quelli delle note
([formato della scena](../reference/scene-format.md), §9).

In tutti e due gli spazi, ogni collegamento che si vede ha un segno sopra l'angolo in alto
a destra, anche dentro un gruppo o in un livello bloccato. Con la Selezione, o
in un disegno che non si modifica, un tocco sul segno apre il documento; con gli
altri strumenti il segno si vede soltanto, e il foglio resta di chi disegna.
`Alt+Invio` apre il documento del collegamento scelto da solo, e nella barra
«Disponi» lo fa «Apri», col suo nome. L'albero degli oggetti dice dove porta un
collegamento: «Collegamento a «Ciclo dell'acqua», 2 oggetti».

In Visualizzazione l'immagine non si tocca: sotto la descrizione la riga «Collegamenti» ha
un pulsante per ogni documento a cui il disegno porta, col suo nome. Un indirizzo
del web non porta nel vault, e non ha segno né pulsante. Un documento che non si
apre, per esempio perché non c'è più, lo dice con un avviso.

Chi monta l'editor sceglie e apre i documenti con `links`; senza, il disegno
non ha segni né «Collega a una nota…», e un collegamento si toglie lo stesso.

## Campioni e gruppi di colori

Nel Completo i campioni del disegno si raccolgono in gruppi di colori: Nuovo
gruppo colori… (Ctrl+/) ne fa uno coi campioni scelti, e senza nome si chiama
«Gruppo colori». Un gruppo vuoto non si salva: Fub chiede di scegliere almeno
un campione. Il motore sa anche cambiare un gruppo, separarlo e aggiungere un
tema ai campioni come gruppo (`swatch.editGroup`, `swatch.ungroup`,
`colorTheme.addToSwatches`), ma non c'è ancora un'interfaccia per farlo.

Campioni predefiniti rimette i campioni di serie, coi nomi in italiano, i grigi
e i colori brillanti in due gruppi; un campione che il disegno ha già non torna
due volte. Le sfumature di serie non entrano, perché nel file un campione è un
colore pieno, e Fub lo dice insieme a «fatto». Togliendo i campioni del
disegno, un oggetto che ne usava uno tiene il suo colore.

Nel file un gruppo è un attributo dei suoi campioni: un Fub più vecchio, o un
altro programma, vede gli stessi colori senza gruppo
([il formato](../reference/scene-format-resources.md#2-le-risorse)).

## Ciò che il disegno porta

Un disegno può portare ciò che Fub disegna ma non crea più da quando il
livello Esperto se n'è andato (decisione 0231): le maschere, gli effetti e la
fusione, i simboli, le ripetizioni, i testi in area e su tracciato, le linee a
spessore variabile, i caratteri del vault. Si vedono, si scelgono, si
spostano e si esportano come gli altri oggetti: [maschere](drawing-masks.md),
[effetti e fusione](drawing-effects.md), [simboli](drawing-symbols.md),
[ripetizioni](drawing-repeats.md), [caratteri del vault](drawing-fonts.md),
[poligoni e stelle](drawing-shapes.md), e le
[risorse](drawing-resources.md) da cui attingono.

## Da tastiera

Ogni strumento funziona senza puntatore: il cursore sul foglio, la selezione,
l'albero degli oggetti e i tasti sono in
[Disegni, accessibilità](drawing-accessibility.md#da-tastiera).

## Documenti che non si modificano subito

La modalità del riquadro non cambia con il documento: è il disegno a dire
perché non si modifica, in un avviso in cima.

- **SVG estraneo.** Un file senza `fub:version` sulla radice, per esempio un
  logo esportato da un altro programma, si mostra come immagine del documento
  intero. «Modifica» lo adotta: aggiunge `xmlns:fub` e `fub:version` alla
  radice e lascia il resto com'è. L'adozione è un passo di annulla; annullarla
  riporta all'immagine, col fuoco su «Modifica». Chi arriva alla scheda con
  Ctrl+1…9, Ctrl+PagGiù o Ctrl+PagSu entra nell'immagine, non su «Modifica»:
  Invio lì cambierebbe il file. «Modifica» resta a un Maiusc+Tab. Lo stesso
  vale per il disegno sopra un PDF: il fuoco va al foglio o all'elenco, mai a
  un pulsante dell'avviso.
- **Sola lettura.** Una dichiarazione DOCTYPE, una codifica diversa da UTF-8,
  una versione non valida o più recente, due elementi con lo stesso id, un file
  oltre i limiti dell'editor (`MAX_EDIT_BYTES` e `MAX_ELEMENTS` in
  `apps/client/src/editors/spatial/scene/read.ts`): il disegno si guarda come
  immagine, e l'avviso dice il motivo.
- **Illeggibile.** Un file che non è XML ben formato, con il byte dell'errore,
  o la cui radice non è `svg`: l'avviso dice il motivo e non mostra altro.

In tutti e tre i casi «Apri come sorgente» mostra il testo, per correggerlo.

## Apri come sorgente

«Apri come sorgente» e «Apri come sorgente accanto» mostrano lo stesso
documento come testo SVG: vedi [Disegni, sorgente](drawing-source.md).

## Più riquadri sullo stesso disegno

Due riquadri possono mostrare lo stesso disegno, anche uno come disegno e uno
come testo. Ogni gesto arriva agli altri riquadri senza ricaricare, e una
modifica fatta nel testo si vede subito nel disegno. Ogni riquadro annulla
soltanto i suoi gesti; un testo arrivato da fuori, da un altro riquadro o dal
disco, ricostruisce il disegno senza svuotarne la cronologia. Anche un tablet
può scrivere sul disegno aperto: [Disegni, sessione live](drawing-live.md).

## Il file su disco

Un gesto è una modifica del testo, non una riscrittura del file. Il resto del
documento resta identico byte per byte: commenti, attributi di altri
programmi, blocchi che Fub non sa modificare e i terminatori delle righe non
toccate, anche quando il file mescola CRLF e LF.

## Selezione e rimandi

Gli oggetti scelti sono, per la shell, gli intervalli del file che li
contengono: le funzioni che lavorano sulla selezione ricevono il testo dei
loro elementi. Un rimando a un punto del file, come quello di una ricerca,
sceglie l'oggetto che lo contiene e lo porta in vista; un punto fuori dagli
oggetti, come il titolo, lo dice con un avviso. In Visualizzazione non c'è selezione.
