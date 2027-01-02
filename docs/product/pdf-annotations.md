# Annotazioni dei PDF

> **Per chi:** chi legge e annota i PDF di un vault.
> **Risultato:** sapere come si annota un PDF, dove stanno le annotazioni e
> che cosa succede quando il PDF cambia o manca.

## Il visore dei PDF

Il visore (`apps/client/src/editors/pdf/`) mostra il documento come colonna
continua di pagine dentro la cornice nuova, con il vassoio in testa
(`.gbar.pdv-bar`):

- interruttore delle miniature virtuali a sinistra;
- campo numerico della pagina corrente e totale (`/ N`);
- ricerca progressiva nel documento con conteggio corrispondenze e navigazione
  avanti/indietro;
- ingrandimento (`-`, percentuale con finestrella per adattamento automatico /
  larghezza / pagina, cursore logaritmico e scelta della carta chiara, scura o
  di notte, `+`). Ogni PDF ricorda il suo ingrandimento nel vault in cui sta,
  anche quello scelto con lo strumento Zoom.

La barra usa un solo punto di Tab con navigazione a frecce tra i controlli;
nella vista la pagina si sfoglia anche con le frecce destra/sinistra, PagSu/PagGiù,
Spazio, Home e Fine, e il testo sopra le pagine è selezionabile. Il commutatore
della cornice passa da **Visualizzazione** a **Modifica**, aprendo l'astuccio
flottante delle annotazioni. La nota grigia in cima al menu ⋯ del riquadro dice la
pagina corrente e il conteggio delle annotazioni (`pagina 3 di 12 · 4 annotazioni`).
Il menu del tasto destro offre copia/cita sulla selezione, «Copia il link alla
pagina», «Mostra le annotazioni», «Annota» (che porta in Modifica), «Apri nella
lavagna» (quando esiste già un `.fubann`), «Copia per incorporare», «Apri con
un'altra app» e «Mostra nella cartella».

Un PDF che cambia sul disco si rilegge da sé, e la vista resta alla pagina in
cui era; se il file nuovo non si legge (tolto, o a metà di un salvataggio)
restano le pagine di prima, con le loro annotazioni. Un PDF rovinato o incompleto lo dice, con
«Riprova» e «Apri con un'altra app».

Nel margine destro compaiono i tre riquadri del PDF: **Indice** (sommario
cliccabile fino a 500 voci con evidenziazione della sezione corrente),
**Annotazioni** (segni, forme e foglietti raggruppati per pagina con salto
diretto al punto annotato) e **Proprietà del documento** (pagine, formato in
millimetri con riconoscimento A4, numero di annotazioni, file e cartella).

Le pagine e le tessere del visore si disegnano fuori dal thread principale
(#525): un worker (`pdf-render-worker.ts`, la regola in `pdf-render-serve.ts`)
apre lo stesso PDF con il suo pdf.js, disegna la pagina o la tessera chiesta in
un `OffscreenCanvas` (con ritiro su `cancel`) e la manda come `ImageBitmap`, che
il visore mette in un canvas `bitmaprenderer`; la pagina di prima resta finché
la nuova non c'è. Il worker nasce alla prima pagina o tessera chiesta, e quella
finché il worker apre il PDF si disegna nel thread principale. Una pagina o
tessera che il worker non disegna si disegna nel thread principale; una WebView
senza `OffscreenCanvas` o `bitmaprenderer`, un worker senza font, che non apre
il PDF entro 20 secondi, che tiene una pagina o tessera più di 10 secondi o che
cade lasciano tutto al thread principale, come prima. Una WebView che non sa
disegnare nel worker lo scopre una volta: fino al riavvio gli altri PDF non
aprono il worker. Chiuso il PDF, il worker si chiude subito, anche a metà
apertura, e una pagina o tessera arrivata tardi si butta.

Del cambio di pagina, nel thread principale resta la consegna dell'immagine
pronta al compositor di WebKit, qualche millisecondo per una pagina grande.
Le altre strade provate in WebKitGTK 2.54 non costano meno: il canvas dato
al worker con `transferControlToOffscreen` (che c'è), `drawImage` su un
canvas 2d, la pagina a strisce una per fotogramma o un'immagine più piccola
([misura](../misure/2026-11-29-linux-pdf-pagina-consegna.md)).

Il worker costa memoria: tiene una sua copia dei byte e un secondo pdf.js che
li analizza, da due a due volte e mezza il file in più (126 MB diventano 451
MB invece di 180). Per questo un PDF oltre 64 MiB non apre il worker e si
disegna nel thread principale: lì il prezzo sarebbe di centinaia di MB, mentre
fino a quella misura resta intorno ai 170 MB e compra la fluidità delle pagine,
che serve soprattutto alle scansioni. Le misure sono in
[La pagina del PDF disegnata in un worker](../misure/2026-11-20-linux-pdf-pagina-worker.md#la-memoria).
Miniature, schede vive, lavagna, stampa ed esportazione disegnano ancora nel
thread principale.

Anche lì un PDF chiuso libera i suoi caratteri. pdf.js aspetta ogni `FontFace`
chiedendone la promessa (`loaded`, `load()`), e in WebKit chi la chiede tiene
viva la faccia, coi suoi byte, finché vive la finestra (#920): il motore gli dà
un `ownerDocument` (`pdf-fonts.ts`) le cui facce rispondono da sé.

Quando la vista PDF scrive annotazioni sul file `.fubann` affiancato, passa
dalla stessa `DocumentSession` condivisa con la lavagna: un gesto modifica il
file tramite `SceneEngine` con gli stessi elementi della lavagna, le modifiche
di un altro foglio si sincronizzano senza entrare nell'annulla locale, e gli
elementi sconosciuti restano intatti nello sfondo sicuro (`<img>` da `blob:`).

Il primo segno su un PDF senza annotazioni crea il file, e intanto aspetta:
chiudere la scheda o il riquadro non lo perde, e chiudere Fub o cambiare vault lo
aspetta come un [campo aperto](../architecture/page-leaving.md#i-campi-aperti).
Annulla, dato intanto, toglie l'ultimo segno, e i pulsanti lo sanno. Se il file
non nasce, non si rilegge o non si può scrivere, un avviso dice che i segni non
sono stati salvati e perché: sulla pagina non restano, e non lasciano un passo
d'annulla. Le annotazioni nate così compaiono anche negli altri riquadri che
mostrano il PDF. Un PDF bloccato non crea il file.

Se a PDF aperto il file viene tolto, la pagina resta senza segni e l'annulla
riparte da capo; se torna, i segni ricompaiono. Da sé il file non rinasce: lo fa
il segno dopo, anche quando il file ha solo cambiato nome, e quello rinominato
resta com'è.

### L'astuccio flottante nella vista PDF

Passando alla modalità **Modifica** (o scegliendo **Annota** dal menu contestuale),
compare l'astuccio flottante condiviso (`apps/client/src/kit/pen-case/`), posizionabile
a sinistra, a destra o in basso. Gli strumenti disponibili sono Selezione (`V`),
Mano (`H`), Zoom (`Z`), Penna (`P` con le sei punte del motore d'inchiostro),
Evidenziatore (`Maiusc+P`, con linea dritta a punta ferma), Gomma (`E`), Lazo (`Maiusc+V`),
Rettangolo (`R`), Ellisse (`O`), Linea (`L`), Freccia (`Maiusc+L`), Foglietto nota (`N`) e Copertura (`C`), con annulla/ripeti
per singolo foglio. Sotto la punta della Penna e dell'Evidenziatore un piccolo
segno mostra il colore che hanno in quel momento, come starà sulla carta (di
notte il nero di serie schiarisce).

La Selezione prende un segno con un clic e lo sposta, senza farlo uscire dalla
pagina; il Lazo prende tutti quelli che il giro racchiude, tranne i foglietti, e apre accanto a loro
una barretta per ricolorarli, trasformare un tratto nella forma che somiglia,
rivedere come sono stati scritti e toglierli. `Esc` lascia i segni presi,
`Canc` li toglie; ogni gesto è un passo d'annulla. La Gomma toglie i segni
interi, e una passata è un passo solo anche su più pagine: di una forma vuota conta il bordo, non l'interno. `Maiusc` tiene la
penna dritta e le forme regolari (non la Copertura), e la penna tenuta ferma alla fine di un
tratto lo cambia nella forma che somiglia. Un dito sposta sempre la pagina.

In fondo alla finestrella della Penna e dell'Evidenziatore stanno le **penne
salvate**: un campione per ognuna (la sua figura, il colore e lo spessore) e
**«Salva questa penna»**, che salva ciò che si ha in mano col nome «Stilografica
blu, 1,75 pt». Prendere una penna salvata dà la penna, o l'evidenziatore, col suo
colore e spessore; `Canc` o il menu del tasto destro la tolgono. Sono le stesse
penne salvate dei disegni (`draw.pens`, di questa macchina, al più 24): lo
spessore è in punti della pagina, e una penna salvata con un'opacità nella
lavagna nel PDF copre tutto. Una penna uguale già salvata (stessa penna, colore
e spessore) o l'elenco pieno lo dice un avviso. Su un vault di sola lettura la modalità
**Modifica** resta accessibile ma gli strumenti di scrittura sono spenti con
spiegazione accessibile.

Se il PDF si blocca mentre un foglietto è aperto, il foglietto resta aperto con
il testo scritto, ma diventa di sola lettura: colori e cestino si spengono.
Quello che il file non ha preso (il PDF bloccato, o una scrittura rifiutata)
non si perde chiudendo il foglietto: riaprendolo si legge il testo scritto, e
dopo lo sblocco il foglietto riparte da lì e si salva alla chiusura. Se è
rimasto su un'altra pagina, la vista ci torna prima di riaprirlo. Il testo
resta finché la vista del PDF è aperta. Chiudendola si scrive, se adesso si può;
se non si può, o se intanto il foglietto è stato tolto (da un altro riquadro, o
col suo file), un avviso ridice il testo intero e la ragione, una volta sola: si
copia da lì o dallo storico degli avvisi.

Un foglietto aperto segue il file: se lo stesso foglietto cambia in un altro
riquadro o in un altro programma, il testo e il colore nuovi compaiono, finché
qui non si è scritto. Se si era già scritto, alla chiusura restano tutti e due i
testi, prima quello di là e sotto il proprio, e un avviso lo dice.
Un foglietto appena posato e chiuso vuoto se ne va; se intanto un altro riquadro
ci ha scritto, resta con quelle parole.

Se il file delle annotazioni c'è ma non si legge (permessi, disco), un avviso ne
dice la ragione: il PDF non passa per mai annotato.

### Le annotazioni nel visore

Con la feature `draw`, il visore cerca accanto al PDF le sue annotazioni,
`X.pdf.fubann`, e le disegna sopra le pagine. In **Visualizzazione** si
guardano; in **Modifica** si prendono, si spostano e si tolgono. Di notte
l'inchiostro nero di serie schiarisce e la copertura prende il colore della
carta; gli altri colori restano i loro.

Una forma fatta nella lavagna tiene nel visore riempimento, opacità e
tratteggio, anche quando qui la si sposta. Ciò che il visore non sa mostrare
uguale (un elemento ruotato, uno stile scritto a mano) resta nello sfondo: si
vede com'è e si modifica nella lavagna.

«Mostra le annotazioni», nel menu del tasto destro, le nasconde e le rimostra.
È acceso a ogni apertura e non si ricorda; spento, le pagine sono il PDF e
basta. Passare a Modifica le rimostra.

Le annotazioni si rileggono quando il file si salva, da un altro riquadro o da
fuori, e vale l'ultimo salvataggio. Ogni sfondo è un'immagine fatta col testo
del file: script, collegamenti e risorse esterne che il file contenesse non
partono. Ciò che sta oltre l'ultima pagina del PDF non si vede.

Un avviso dice, una volta sola, quando il PDF è cambiato dopo le annotazioni
(vedi [Quando il PDF cambia o manca](#quando-il-pdf-cambia-o-manca)), quando il
file non si legge o quando non è stato fatto con Fub; il suo pulsante «Apri
nella lavagna» porta dove si controlla. Con un PDF cambiato le annotazioni si
vedono lo stesso.

La stampa del PDF resta il PDF, senza le annotazioni.

## Annotare un PDF

Con la feature `draw` dell'host un PDF si annota in due posti: nel visore,
passando a **Modifica** o con «Annota» del menu del tasto destro, e nella
lavagna, col comando «Annota il PDF» (`pdf.annotate`) della palette o con «Apri
nella lavagna» dello stesso menu, che c'è quando le annotazioni esistono. Il
comando la prima volta crea `X.pdf.fubann` accanto a `X.pdf` e lo apre; dopo lo
apre soltanto. Il PDF non si scrive mai: le
annotazioni stanno nel loro file. Rinominare o spostare il PDF dall'app
riscrive il `fub:annotates` del file, che continua a nominarlo; il file non
cambia nome, e il visore del PDF col nome nuovo cerca `Nuovo.pdf.fubann`.
Cestinare il PDF lascia il file com'è. Nell'albero il file sta dietro il suo
PDF ([Explorer e cartelle](explorer-and-folders.md#albero-dei-file)). Senza
la feature «Annota» non c'è. Il comando è descritto in
[Vault e file](vault-and-files.md).

Il file `.fubann` si apre come le annotazioni del suo PDF: il profilo `pdf`
della famiglia `canvas` (`apps/client/src/editors/spatial/pdf/surface.ts`),
con le pagine del PDF sotto e gli strumenti del disegno sopra. Il codice si
scarica la prima volta che si aprono delle annotazioni o un disegno, come per
i [Disegni](drawing.md). Il formato del file è nel
[formato delle annotazioni](../reference/annotation-format.md).

## Modalità

- **Visualizzazione** (la civetta), quella in cui si aprono: la pagina senza
  strumenti, con la barra delle pagine e accanto l'elenco delle annotazioni.
  Proietta su `reading`.
- **Modifica** (la matita): la barra degli strumenti, la pagina e la barra
  delle pagine. Proietta sul ruolo `live_preview`, e `Mod-E` passa dall'una
  all'altra. Le annotazioni appena create con «Annota» si aprono qui; la scelta
  vale per quel documento in quel riquadro, finché l'app resta aperta.

Le due modalità hanno gli id di quelle del disegno, così il riquadro le
ricorda allo stesso modo.

## Le pagine

Si vede una pagina per volta, a tutta misura. La barra delle pagine ha
«Pagina precedente», «Pagina successiva» e il numero della pagina, che si
scrive e si conferma con Invio; `Pag↑` e `Pag↓` sfogliano anche dal foglio.
Ogni cambio di pagina si annuncia: «Pagina 3 di 12».

La pagina del PDF è il fondo, e non si sceglie né si modifica. Si disegna
intera a circa quattro milioni di pixel; quando lo zoom si ferma, la parte che
si vede si ridisegna alla risoluzione dello zoom, fino a sedici milioni di
pixel.

Si sfogliano tutte le pagine del PDF, annotate o no, più ogni pagina annotata
oltre l'ultima. Una pagina riceve il suo gruppo nel file solo col primo
oggetto: aprire non scrive niente.

## Gli strumenti

Le annotazioni si aprono nello spazio Completo, con l'evidenziatore in mano.
Ogni strumento ha un tasto, che vale col fuoco sul foglio:

- **Selezione** (`V`), **Penna** (`P`) e **Gomma** (`E`), come nel disegno;
- **Mano** (`H`) e, nella sua tendina, **Zoom** (`Z`), che muovono la vista
  come nel disegno;
- **Evidenziatore** (`Maiusc+P`): un tratto giallo largo e semitrasparente;
  con `Maiusc` tenuto durante il tratto, il tratto è dritto;
- **Nota** (`N`): toccare la pagina apre un dialogo con il corpo della nota e
  un'etichetta di una riga, che sulla pagina si legge; senza etichetta vale
  l'inizio del corpo. Una nota si cambia toccandola con lo strumento Nota,
  o con la Selezione col doppio clic oppure scegliendola e premendo Invio;
- **Rettangolo** (`R`), **Ellisse** (`O`), **Linea** (`L`) e **Freccia**
  (`Maiusc+L`), come nel disegno;
- **Copertura** (`C`): un rettangolo pieno e opaco che nasconde una zona
  della pagina.

La copertura non toglie niente dal PDF: il contenuto sotto resta nel file e si
copia, si cerca e si stampa. Non è una redazione, e non si chiama così: toglie
il contenuto soltanto il [PDF redatto](#esportare).

Si scrive solo sulla pagina. Un tratto, una forma o una nota che comincia nel
margine fuori dalla pagina non crea niente, e lì gli strumenti che scrivono
hanno il cursore normale invece della mira; un tratto o una forma che comincia
sulla pagina ed esce si ferma al bordo, e una forma tenuta diritta con
`Maiusc` si accorcia restando quadrata o sul suo angolo. Gomma e Selezione
lavorano anche fuori. Le annotazioni già scritte fuori dalla pagina, da
versioni precedenti o da un altro programma, si aprono e si vedono come
sono: niente le sposta o le toglie da sé. Il disegno libero non ha questo
limite: lì la pagina si allarga.

Con la tastiera, Invio sul foglio aggiunge un oggetto dello strumento al
centro della vista, dentro la pagina, e lo lascia scelto: le frecce lo
spostano. Evidenziatore e copertura ricordano ciascuno il proprio colore,
separato da quello di penna, note e forme; nota e copertura non hanno
spessore.

## La Visualizzazione

L'elenco accanto alla pagina ha un titolo per ogni pagina annotata, in ordine
di numero: il titolo porta a quella pagina. Sotto ci sono le note, con
l'etichetta e il corpo, e il conto degli altri segni. Le note che stanno fuori
dalle pagine hanno una sezione a parte. Senza annotazioni l'elenco dice
«Ancora nessuna annotazione.».

L'elenco occupa al più un terzo del foglio (fra 14 e 22 rem) e la pagina
prende il resto: quando l'elenco compare o se ne va, la pagina si reinquadra
nello spazio che le resta, così si vede tutta. In un foglio stretto, sotto i
40 rem (conta il foglio, non la finestra: due fogli affiancati sono stretti
anche in una finestra larga), accanto non c'è posto per tutti e due e la
pagina non si leggerebbe più: l'elenco va sotto la pagina, alto al più due
quinti, e la pagina tiene tutta la larghezza.

## Quando il PDF cambia o manca

Il file ricorda la versione del PDF che annota, con un'impronta dei byte e il
numero di pagine; la scrive il primo gesto, nel visore o nella lavagna, nello
stesso passo di annulla. All'apertura l'editor confronta e non scrive niente.

- **Il PDF è cambiato.** Un avviso lo dice, con il numero di pagine di prima
  e di adesso se è diverso. Le annotazioni restano dove sono: controllarle
  tocca a chi annota. «Conferma questa versione», nella lavagna, lega le annotazioni al PDF
  nuovo, in un passo di annulla suo.
- **Il PDF non c'è**, o non si legge: un avviso lo dice, le pagine sono
  bianche della misura scritta nel file, e le annotazioni si modificano lo
  stesso. Il legame non cambia.
- **Il file non nomina un PDF del vault**, per esempio un URL esterno: le
  pagine sono bianche, come sopra.

Si scrive solo su una pagina di cui si sa la misura vera: quella del PDF
letto, o quella che il file ha scritto per quella pagina. Una pagina che
nessuno dei due misura si vede, bianca, con la misura di un'altra pagina del
file o A4, ma non si scrive: gli strumenti sono spenti e l'avviso dice
perché. Anche mentre il PDF si sta leggendo non si scrive, senza avviso. Un
segno nato su una misura di ripiego cadrebbe fuori dalla pagina quando poi il
PDF si legge, più piccolo. Le annotazioni già scritte così da versioni
precedenti si aprono come sono: niente le riporta sulla pagina.

Ogni messaggio dell'avviso sta su una riga, accorciato coi puntini; il testo
intero è nel suggerimento e lo legge il lettore di schermo.

Un elemento fuori dalle pagine, scritto a mano o da un altro programma, non si
vede sul foglio: un avviso li conta, e la sorgente li mostra.

## Esportare

Con le annotazioni aperte nella lavagna (dal visore ci porta «Apri nella
lavagna»), «Esporta…», nella palette e nel menu del riquadro, fa uno di due file. Nessuno
dei due tocca il PDF del vault.

- **PDF annotato**: l'originale, identico byte per byte, con un aggiornamento
  in coda. Le annotazioni stanno in un livello che porta il titolo delle
  annotazioni, o il nome del file, e che i lettori di PDF sanno nascondere; le
  note diventano note del PDF, con l'etichetta e il corpo. Sotto una copertura
  il contenuto c'è ancora.
- **PDF redatto**: un file nuovo con le sole pagine. Una pagina con almeno una
  copertura diventa un'immagine a 200 punti per pollice, con le annotazioni e
  i commenti del PDF disegnati dentro: il contenuto sotto le coperture non c'è
  più, e il testo di quella pagina non si seleziona né si cerca. Le altre
  pagine si copiano con le annotazioni sopra e con le sole immagini, i
  caratteri e i disegni che usano: ciò che serviva soltanto a una pagina
  coperta non c'è. Restano però intere, anche con ciò che non si vede, come un
  testo sotto un'immagine o in un livello spento: va coperto ogni posto dove
  un dato compare. Una pagina che Fub non legge con certezza diventa
  un'immagine, e il registro lo dice. Se una pagina che deve diventare
  un'immagine è troppo complessa o troppo rovinata per disegnarla per intero,
  il file non si crea e l'errore dice quale pagina è: si può provare a
  salvare di nuovo il PDF con un altro programma e annotare quella copia. Una
  nota sotto una copertura non si esporta. Del documento restano le pagine e
  nient'altro: niente segnalibri, allegati, script, moduli, struttura per
  l'accessibilità o metadati.

Il file si chiama come il PDF, con una parola fra parentesi nella lingua
dell'interfaccia: «Bando (annotato).pdf», «Bando (redatto).pdf». Prima
dell'export le modifiche in coda si salvano. Il file compare nel centro
attività, che si apre da sé: «Salva…» chiede dove metterlo, e accanto
«Stampa…» lo passa al lettore di PDF del sistema.

Se il PDF è cambiato da quando è stato annotato, il PDF annotato esce lo
stesso, mentre il PDF redatto no: una copertura potrebbe non stare più su ciò
che nasconde. Prima si controllano le annotazioni e si conferma la versione.
Un PDF che manca, che non si legge o che chiede una password non si esporta, e
il messaggio dice perché: l'errore dell'exporter esce con la frase del suo
catalogo, nella lingua dell'interfaccia, e il centro attività la mostra.

Il formato dei due file è nel [formato delle
annotazioni](../reference/annotation-format.md#9-export).

## Apri come sorgente

«Apri come sorgente» mostra le annotazioni come testo SVG, con l'anteprima
accanto, come per un disegno. Valgono le regole del disegno per la sorgente,
per più riquadri sullo stesso file e per il file su disco: un gesto cambia
soltanto i byte che deve cambiare.
