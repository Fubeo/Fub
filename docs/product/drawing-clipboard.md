# Disegni, appunti

> **Per chi:** chi porta oggetti da un disegno all'altro, o fra un disegno e
> un altro programma.
> **Risultato:** sapere che cosa va negli appunti, come rientra un SVG e come
> si copia lo stile.

Gli appunti di un [disegno](drawing.md) parlano SVG: ciò che si copia è un
documento SVG completo, e un SVG incollato entra coi suoi elementi. Copiare,
tagliare e incollare ci sono in tutti e due gli spazi, anche senza nessuna delle
parti dell'editor; copiare e incollare lo stile vengono nello spazio Completo.

## Copiare e tagliare

`Ctrl+C` o `⌘C` copia gli oggetti scelti, `Ctrl+X` o `⌘X` li taglia; nello
spazio Completo i comandi sono anche nel menu della selezione. Negli appunti va un
documento SVG che si apre anche da solo: ha un `viewBox` attorno a ciò che si
vede della selezione, `width` e `height` nell'unità del disegno, e ogni
elemento col suo testo, com'è scritto nel file. Un oggetto dentro un gruppo
trasformato porta con sé la trasformazione e lo stile che ereditava; una
sfumatura, un motivo o la forma di un `use` a cui rimanda va in un `defs`,
anche quando l'oggetto la eredita.

Dove il sistema lo consente, accanto all'SVG va un PNG dello stesso disegno,
a due pixel per unità, coi caratteri dell'app e del vault e con le immagini
del vault dentro: un programma che non legge l'SVG, come una chat, riceve l'immagine. Il
PNG arriva poco dopo la copia; se nel frattempo si è copiato altro, o la
finestra ha perso il fuoco, non sostituisce niente.

Copiare si può anche in un documento in sola lettura, tagliare no; tagliare è
un passo di annulla. Nei campi, come il titolo, i tasti restano del campo, e
senza oggetti scelti la copia lo dice.

## Incollare

`Ctrl+V` o `⌘V` incolla nel livello che riceve, al cursore se è nella vista e
altrimenti al centro della vista; gli oggetti restano scelti, con lo strumento
selezione. Incollare di nuovo nello stesso punto scosta ogni copia di un
passo, come «Duplica», e con l'aggancio alla griglia l'angolo in alto a
sinistra va sull'incrocio più vicino. `Ctrl+Maiusc+V` o `⌘⇧V`, «Incolla nello
stesso punto», rimette gli oggetti alle coordinate da cui vengono. Un incolla
è un passo di annulla, anche di molti oggetti.

Ogni oggetto incollato ha un id nuovo, e i riferimenti interni lo seguono: un
gradiente, un `use`, gli attributi ARIA, i selettori di un foglio di stile.
Le sfumature, i motivi, i campioni e le altre risorse che usa entrano fra
quelle del disegno, e quelle che il disegno ha già si riusano ([Disegni,
risorse](drawing-resources.md#copiare-e-incollare)); così gli stili che gli
oggetti seguono ([Disegni, stili](drawing-styles.md#appunti-e-duplica)) e i
simboli che le istanze mostrano, che nel disegno che li ha già non entrano due
volte ([Disegni, simboli](drawing-symbols.md#appunti-e-duplica)). Fra due disegni con le
stesse unità un giro di copia e incolla riporta gli stessi byte, id a parte
e con le risorse al loro posto, e un livello copiato torna come un gruppo
col nome del livello. Le immagini e i collegamenti del vault copiati da un disegno
aperto nell'app, e incollati in uno di un'altra cartella, portano dove
portavano: il percorso si riscrive dal disegno nuovo. Lo stesso SVG che arriva
da fuori resta com'è.

Dal menu della selezione «Incolla» e «Incolla nello stesso punto» leggono gli
appunti dove il sistema lo consente, che la prima volta può chiedere il
permesso; dove non si può lo dicono, e i tasti funzionano sempre.

## Nel Disegno completo

Nel [Disegno completo](drawing.md#completo-e-semplice) copiare, tagliare e
incollare passano dal motore del disegno: un oggetto che il motore conosce, con
i suoi campioni e i suoi stili, resta tale fra due disegni del Completo.
Nello stesso disegno anche un rettangolo, un cerchio o un'ellisse restano tali,
con le loro misure, l'opacità e il tratteggio; incollati in un altro disegno, o
copiati quando sono inclinati o hanno un effetto del motore, diventano un
tracciato.

**Un oggetto con un filtro, un'immagine o una linea con le punte**, da soli o
dentro un gruppo, nello stesso disegno si copiano e si duplicano come sono
scritti: resta la stessa forma, con lo stesso aspetto, e l'immagine resta la
stessa, senza ricodificarla. Una risorsa privata dell'originale si copia con
lui, così cambiare l'effetto di uno non cambia l'altro; una condivisa o di un
altro programma resta una sola.

- Anche `vector-effect` e `shape-rendering` restano, duplicando il livello o
  un gruppo che ha dentro l'oggetto. Un oggetto che li porta su di sé è di un
  altro programma: da solo non si copia e non si duplica. Lo stesso vale per
  le punte scritte in uno `style` e per `paint-order`.
- Una linea con le punte e con l'opacità o una fusione si duplica, ma non va
  negli appunti.
- La copia di una linea con le punte o di un oggetto con un filtro non si fa a
  misure diverse dall'originale tenendo gli spessori.
- Anche un [collegamento](drawing.md#collegamenti), da solo o dentro un gruppo,
  si copia così, e la copia porta alla stessa nota. La copia di un oggetto
  scelto dentro un collegamento resta lì dentro. Un collegamento non si incolla
  in un altro, e uno verso un sito, scelto da solo, non si copia.
- Un livello si rifiuta se la copia perderebbe qualcosa: un filtro,
  `vector-effect` o `shape-rendering` su un oggetto senza un `id`, o una linea
  con le punte che ne cambia l'ordine con `paint-order`.
- Un filtro che Fub non legge, come una turbolenza, non va negli appunti: Copia
  e Taglia si rifiutano. Resta invece nella copia quando si duplica il livello,
  o un gruppo che ha dentro l'oggetto.
- **Dopo un Taglia**, o se l'originale è cambiato dopo la copia, nello stesso
  disegno si incolla l'oggetto com'era quando è stato copiato: la stessa
  immagine, le stesse punte, lo stesso filtro, con le risorse che usava. Un
  rettangolo, un cerchio, una stella, una freccia o un testo con parti diverse
  restano tali e non diventano tracciati, e ogni oggetto tiene titolo e
  descrizione; una forma semplice con una sfumatura che usava solo lei si
  incolla come tracciato. Un connettore tagliato con i suoi oggetti resta
  agganciato a loro. Vale fino alla copia seguente, o finché il disegno resta
  aperto.
- In un altro disegno il filtro è quello che il motore ne ha letto: l'aspetto
  può cambiare un po', con i colori lineari, con una zona stretta o con
  un'ombra su un oggetto semitrasparente.
- La copia che non si sa fare si rifiuta, e il disegno resta com'è: per esempio
  fuori da un gruppo che dà i colori con uno `style`, o il carattere, o se la
  punta di un altro programma che la linea usava non è più nel disegno.

Un contorno stirato, più largo da una parte che dall'altra, resta così nella
copia dello stesso disegno. Un gruppo con un'opacità o una fusione che ne ha
dentro di stirati in modi diversi, o uno stirato da un elemento o da uno stile
che Fub non legge, non si duplica e non si incolla, e Fub lo dice: dopo un Taglia lo
riporta Annulla.

Un oggetto che porta su di sé un ritaglio o una maschera scritti da un altro
programma non si copia, non si taglia e non si duplica, e Fub lo dice: la copia
li perderebbe. Il livello che lo contiene si duplica intero.

- **Copia e taglia** mettono negli appunti di sistema un SVG, un PNG (dove il
  sistema lo consente) e il testo, quando gli oggetti ne hanno uno: il testo
  degli oggetti di testo, altrimenti l'SVG. Taglia toglie gli oggetti solo
  quando la copia è negli appunti: se il sistema la rifiuta, restano, e si dice.
- **Incolla** usa la copia del motore quando negli appunti di sistema c'è
  ancora l'SVG dell'ultima copia del Completo. Altrimenti porta al motore ciò
  che c'è negli appunti: un SVG, con i limiti di un disegno modificabile (20
  MiB, o si dice perché non si incolla); un'immagine PNG, JPEG, GIF, WebP,
  TIFF o BMP, fino a 5 MiB; un testo, fino a 20 MiB; un disegno di Excalidraw o
  di draw.io, come nel Semplice.
- **Campioni con lo stesso nome.** Se gli oggetti usano campioni che nel
  disegno hanno un altro colore, Fub lo chiede una volta: «Unisci» usa i colori
  del disegno, la scelta di base; «Aggiungi» porta i campioni copiati con un
  nome nuovo.
- **Un formato che Fub non legge** (PDF, EPS, metafile) si dice, e il disegno
  resta com'è. PDF ed EPS arrivano con i formati del disegno.
- **Sola lettura.** Il motore non modifica un disegno che non si può scrivere
  (una versione più nuova, un DOCTYPE, un file troppo grande): copiare e
  leggere gli appunti restano possibili, tagliare e incollare no.
- **Dove va l'incolla.** Nel Completo gli oggetti vanno nella posizione che dà
  il motore (scostati dalla copia, o nel primo tavolo per un'immagine o un
  testo), non al cursore.
- **Le varianti.** Nel menu ≡ › Modifica, «Incolla davanti» e «Incolla dietro»
  mettono gli oggetti appena sopra o sotto la selezione (senza selezione, sopra
  o sotto il livello). «Incolla nello stesso punto» (`Ctrl+Maiusc+V`) li rimette
  dove stavano nella copia. «Incolla su tutte le tavole» ne mette una copia su
  ogni tavola. «Incolla senza formattazione» (`Ctrl+Alt+V`) dà al testo incollato
  lo stile di carattere predefinito, senza quello della copia. Tutte leggono gli
  appunti e chiedono i campioni come «Incolla».

## Un SVG di un altro programma

Un SVG incollato, o un file `.svg` lasciato sul foglio, entra in un gruppo
nuovo, alla sua misura e col nome del file per titolo. Ciò che il formato dei
disegni ammette resta modificabile; il resto entra in blocchi estranei, che si
spostano e si eliminano interi. Più file lasciati insieme sono un passo solo,
e le immagini lasciate con loro entrano dopo, coi loro byte
([Disegni, immagini](drawing-images.md)).

Un foglio di stile dell'SVG vale soltanto dentro il suo gruppo e non si
riscrive, e nessuna risorsa esterna si carica. Script e gestori di eventi
restano testo del file: non eseguono niente, né sul foglio né in Visualizzazione, e
la diagnostica li segnala (S005). Le entità di un `DOCTYPE` si sostituiscono
col loro testo. Un SVG malformato, senza niente da incollare o più grande di un
disegno modificabile non entra, e lo si dice.

## Da Excalidraw e da draw.io

Gli oggetti copiati in Excalidraw, che vanno negli appunti come JSON
`excalidraw/clipboard`, e quelli copiati in draw.io, che vanno come XML anche
codificato come un URL, entrano come oggetti del disegno. Lo stesso vale per
un file `.excalidraw` o `.drawio` lasciato sul foglio. Passano dallo stesso
lettore di [«Importa disegno»](drawing-import.md): forme, testi, connettori e
immagini diventano quelli di Fub, e dopo l'incolla una frase dice che cosa
non è entrato o è entrato cambiato, come il rapporto dell'importazione. Un
disegno che non si legge, o che non sta in un disegno, resta fuori e lo si
dice. Un SVG di draw.io entra come gli altri SVG.

I comandi che spostano gli elementi non riscrivono i fogli di stile del
disegno, incollati o già nel file: riscrivono gli elementi. Se dopo un comando
un foglio sceglierebbe altri elementi, ciascuno che cambierebbe aspetto riceve
il valore che aveva, in un attributo di presentazione o, dove il foglio lo
vincerebbe, nel suo `style`, anche con `!important`; il comando lo dice, con
quanti elementi ha riscritto. Succede per esempio separando un diagramma di
Mermaid, il cui foglio dà lo stile alle forme passando dal gruppo che le
contiene. Vale per i gruppi, l'ordine, i collegamenti, i livelli e gli
spostamenti in «Oggetti», ed è lo stesso passo di annulla. Si confrontano il
colore, il contorno, il carattere, l'opacità e la trasformazione che si
vedono, con l'eredità, `currentColor`, le variabili, `@layer` e le misure in
`em`; chi entra in un altro livello o in un altro gruppo ne prende l'opacità e
la visibilità, come gli oggetti di Fub, e tiene il resto.

Il comando non si fa, e dice perché, quando non si può sapere o non si può
rifare l'aspetto di prima: un selettore che Fub non legge; una regola che
dipende da dove si guarda il disegno, come `@media (min-width: …)` o la stampa
(`:hover` invece non vale mai, perché il disegno è fermo); un gruppo che dà a
ciò che contiene un effetto d'insieme, come un filtro o una maschera, che
senza di lui andrebbe perso; un foglio che darebbe un effetto al gruppo nuovo;
una copia collegata (`<use>`) che cambierebbe aspetto; un `@import` che non
sia di un servizio di caratteri. Un foglio che sceglie per classe, come quelli
di Illustrator, di solito non chiede niente.

## Incolli grandi

Un incolla lavora a fette, e intanto l'app risponde. Oltre un MiB di testo, o
dopo un quinto di secondo, una barra in cima al foglio dice che cosa fa e
quanto manca; «Interrompi» o `Esc` lo fermano, e il disegno non cambia. Se il
disegno cambia mentre l'incolla lavora, l'incolla non entra e lo dice.

## Lo stile

Nello spazio [Completo](drawing.md#completo-e-semplice), **«Copia lo stile»**
(`Ctrl+Alt+C` o `⌘⌥C`) prende lo stile del primo oggetto scelto, e **«Incolla
lo stile»** (`Ctrl+Alt+V` o `⌘⌥V`) lo dà agli oggetti scelti, in un passo; i
comandi sono anche nel menu della selezione. Col motore si usano da lì, perché
`Ctrl+Alt+V` è «Incolla senza formattazione». Lo stile è il riempimento, il
contorno con spessore, tratteggio, estremi e angoli, l'opacità, gli effetti
e il modo di fusione, in tutti e due gli spazi, perché si copia ciò che si vede
([Disegni, effetti e fusione](drawing-effects.md#con-gli-altri-comandi)) e,
per un testo, il carattere del suo primo carattere che si vede: famiglia,
corpo, peso, corsivo, spaziatura e decorazioni, e l'interlinea di un testo di più
righe, che tutto il testo prende ([Disegni,
tipografia](drawing-typography.md)). Ogni parte prende ciò che ha: una
linea non riceve un riempimento. Un testo e un tratto a penna hanno un colore
solo, e prendono quello che si vede dell'oggetto copiato; una freccia ridisegna
la sua punta col contorno nuovo. Gli oggetti bloccati dentro un gruppo restano
come sono. Una sfumatura propria arriva come copia, una per oggetto, e se
segue il riquadro dell'oggetto si adatta a quello di chi la riceve.

Lo stile copiato vale per tutti i disegni aperti, finché se ne copia un altro,
anche dopo che l'oggetto da cui viene se n'è andato; senza, «Incolla lo
stile» dice come copiarlo. In un altro disegno un campione che lì non c'è
lascia il posto a quello con lo stesso nome e lo stesso colore, o al suo
colore ([Disegni, colori](drawing-colors.md#fra-disegni)). Lo stile copiato è
l'aspetto, non uno stile del documento: chi lo riceve continua a seguire lo
stile che seguiva ([Disegni, stili](drawing-styles.md)).

## Chi monta l'editor

Le regole stanno in `apps/client/src/editors/spatial/tools/clipboard.ts` e nei
suoi moduli in `clipboard/`, lo stile in `look.ts` e il PNG in `png.ts`. Chi
monta l'editor gli dice dove sta il disegno con `place`, che riscrive i
percorsi del vault fra un disegno e l'altro. Gli appunti di sistema passano
dalla porta della shell, `apps/client/src/platform/clipboard.ts`.
