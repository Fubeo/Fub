# Proiezione dei documenti di videoscrittura

> **Ambito:** il JSON che `read_document` e `write_document` scambiano per un
> documento di `fub-format-rich` (`"format": "fub-rich"`, versione 4): i
> campi di tratti, oggetti e paragrafi, commenti, pagina, inchiostri e
> disegni, blocchi chiusi, versioni e schema dei dati opachi. Le porte sono
> nel [contratto IPC](ipc-contract.md#documenti-di-videoscrittura). Nessun
> editor la scrive più: resta per le letture semplici e per le bozze da
> convertire ([perché](../architecture/rich-surface-and-proofing.md#la-proiezione)).
> **Fonti autorevoli:** `crates/fub-format-rich/src/projection.rs`, con le fixture
> `apps/client/src/__fixtures__/rich-projection.json` e `rich-closed.json`.

## Campi

Un tratto, un oggetto e un paragrafo (per il suo segno di fine) portano
`ins` e `del` quando sono una revisione tracciata: `{"by", "at", "mv", "utc"}`,
autore, data (ora locale, come `w:date`), nome dello spostamento e lo stesso
istante in UTC quando il file lo dà (`w16du:dateUtc`), ciascuno assente se
vuoto. Due
revisioni con gli stessi campi sono la stessa; togliere `ins` o `del` la
accetta o la rifiuta.

I commenti sono l'elenco `comments`, fra `styles` e `blocks`: `{"id", "k",
"by", "at", "parent", "done", "text"}`, con `parent` l'id del commento a cui
risponde e `done` risolto. Di un commento con `k` cambia soltanto `done`; uno
senza `k` è nuovo, e `text` ne è il testo semplice, un paragrafo per riga.
L'intervallo è segnato da due oggetti `marker` con `"comment": {"id", "end"}`:
uno nuovo non ha `k`. Un segno senza il suo commento si toglie; due commenti
con lo stesso id, o una risposta senza il suo, sono una proiezione malformata.
Il codec ODT rifiuta un elenco non vuoto.

`href` di un tratto è il suo link. Uno nuovo prende lo stile «Hyperlink»
del documento (o quello predefinito di WordCraft), come in Word. Toglierlo
toglie il link prima di confrontare l'enfasi: se ne vanno lo stile
«Hyperlink» e, nel `.docx`, il `w:hyperlink` con gli attributi che la
proiezione non porta (`w:history`, `w:tooltip`, `w:tgtFrame`); ciò che il
tratto mostra (`m`, `f`) resta, scritto diretto dove lo dava lo stile. La
relazione dell'indirizzo se ne va con l'ultimo link che la usa.

`"track": true`, fra `readonly` e `lang`, dice che il documento registra le
modifiche (assente quando non lo fa): la shell scrive ciò che cambia come
revisioni `ins` e `del`, e il codec salva l'impostazione con il documento. Il
codec ODT rifiuta `track`.

`roles`, fra `styles` e `page`, è l'aspetto del carattere che lo stile di
ogni ruolo darà a un paragrafo: `{"h", "quote", "list", "align"}`, con `h` un
aspetto per livello di titolo (senza i livelli vuoti in fondo) e ciascun
campo assente se vuoto. `align` è l'allineamento che lo stile di ogni ruolo
dà: `{"body", "h", "quote", "list"}`, con `h` un valore o `null` per livello,
e a sinistra ciò che manca. Anche una voce di `styles` può portare il suo
`align`. Sono suggerimenti di resa, come `f`: la shell li ricopia in un
paragrafo che cambia ruolo o stile (l'allineamento soltanto se seguiva lo
stile di prima), e il ritorno al documento li ignora.

`page` è la pagina di una sezione in punti, `{"w", "h", "top", "bottom",
"left", "right", "cols", "start"}`, con `w` e `h` già nel verso della pagina,
`cols` assente quando è una e `start`, dove comincia la sezione
(`continuous`, `even_page`, `odd_page`, `next_column`), assente quando
comincia a pagina nuova (`next_page`). La porta il paragrafo che chiude la sezione, dopo
`sect`, e la testa della proiezione per l'ultima, fra `styles` e `comments`.
Il codec la rilegge al ventesimo di punto e rifiuta lati fuori da 7,2–1584,
margini negativi o che lasciano meno di 36 punti al testo, `cols` fuori da
1–12 e una pagina su un paragrafo senza `sect`; cambiare `cols` rende uguali
le colonne. Il codec ODT rifiuta `page`.

Dividere quel paragrafo (un Invio) porta `sect`, `page`, `header` e `footer`
alla seconda metà. Il salvataggio confronta perciò le proprietà che la
proiezione non mostra sezione per sezione, in ordine (`flow/compare.rs`), e
non con il paragrafo che chiudeva la sezione prima.

`header` e `footer`, dopo `page`, sono l'intestazione e il piè di pagina
della stessa sezione (quelli delle pagine senza uno proprio): `{"lines":
[[…]], "locked"}`, una riga per paragrafo, ogni pezzo una stringa o
`{"field": "page" | "pages"}`. Assenti, la sezione mostra quelli della
sezione prima. Uno `locked` non si cambia; una riga che va a capo, un elenco
di righe vuoto o un `locked` cambiato sono una proiezione malformata. Il
codec ODT li rifiuta.

Un oggetto nuovo (`"t": "atom"` senza `k`) di specie `field` con `"toc": N`,
dopo `end`, è un sommario dei titoli fino al livello N (1–9): il codec Word
lo scrive come campo `TOC` da ricalcolare all'apertura, e rifiuta un `toc`
fuori da 1–9 o su un'altra specie; il codec ODT lo rifiuta.

Dalla versione 4 un oggetto può essere un inchiostro (`"kind": "ink"`) o un
disegno (`"kind": "drawing"`), e porta, dopo `comment`, tre campi
facoltativi:

- `ink`, i tratti: `{"strokes": [{"color", "width", "hl", "xy", "p",
  "pen"}]}`, con `color` in `#rrggbb`, `width` in punti, `hl` vero per
  l'evidenziatore, `xy` le coordinate in punti dall'angolo in alto a
  sinistra dell'oggetto, una dopo l'altra, `p` la pressione di ogni punto da
  0 a 1, assente senza penna, e `pen` la penna di Fub (`fountain`,
  `calligraphy`…), assente per quella di serie. Un inchiostro tenuto lo
  porta da vedere quando il file ha InkML che si legge; uno nuovo ne è il
  contenuto, con il PNG di ripiego in `data`, e il codec Word lo scrive come
  InkML in `w14:contentPart`. La penna diventa le proprietà del pennello che
  Word conosce (la Calligrafia una punta rettangolare, il Pennarello
  `ignorePressure`) più `fubPen`, che Word ignora e Fub rilegge;
- `svg`, il disegno di FubDraw: un disegno nuovo lo porta con il PNG di
  ripiego in `data`, e il codec Word lo scrive come `asvg:svgBlip` accanto
  all'immagine;
- `float`, dove sta un oggetto fuori dal testo: `{"wrap", "x", "y"}`, con
  `wrap` `square`, `front` o `behind` («Stretto», «Attraverso» e «Sopra e
  sotto» di Word arrivano come `square`) e `x`, `y` in punti dal margine
  sinistro della colonna e dall'inizio del paragrafo dell'ancora. Assente,
  l'oggetto è in linea. Lo portano un oggetto tenuto e uno nuovo di specie
  `image`, `ink` o `drawing`.

Per cambiare un inchiostro tenuto la shell lo rimanda nuovo, senza `k`. Un
`ink` su un'altra specie, un `svg` fuori da `drawing` o un `float` su un
oggetto nuovo che sta nel testo sono una proiezione malformata. Il codec ODT
scrive un disegno nuovo in linea come `draw:frame` con l'SVG e il PNG, e lo
rilegge come immagine; rifiuta un inchiostro, che la shell gli manda come
disegno, e un disegno nuovo con `float`.

Una nota tenuta (`"kind": "note"` con `k`) porta, da leggere, il testo della
sua parte in `note` (un paragrafo per riga) e `"end": true` se è di chiusura:
la superficie la numera e la mostra al passaggio. Il ritorno al documento li
ignora, perché vale la nota tenuta nel `k`; su un'altra specie tenuta sono una
proiezione malformata.

Una cella vuota del file si legge con `blocks` vuoto. Nell'`.odt`, al ritorno,
una cella con `k` che porta un solo paragrafo vuoto senza `k` (quello che
un editor vi mette) vale come la cella vuota e si riscrive com'era; una
cella nuova, senza `k`, si scrive coi suoi blocchi, il paragrafo vuoto
compreso, e si rilegge uguale.

Un blocco del corpo (paragrafo o tabella, non i blocchi dentro una cella)
che il codec non riscriverebbe senza perdite porta `"locked": true`, subito
dopo `role` nel paragrafo e dopo `t` nella tabella: il salvataggio lo lascia
i byte del file. Toglierlo, cambiarlo o togliergli il segno viene rifiutato
(`host.rich.locked.block`, con il numero del blocco da 1); spostarlo intero
si può. `"body_only": true`, fra `readonly` e `track`, dice che il codec non
riscriverebbe senza perdite qualcosa fuori dal corpo, o che un blocco è
chiuso: si salva soltanto per innesto, cioè i blocchi del corpo e le storie
che l'innesto sostituisce senza perdite ([L'innesto](#linnesto)), e un
salvataggio che tocca altro (la pagina, la numerazione, una storia che il
codec perderebbe) o che l'innesto non sa trattare viene rifiutato
(`host.rich.locked.outside`).
Entrambi i rifiuti sono `BadArgs`: il file si scrive, quella modifica no.
Con `body_only` una tabella nuova non aggiunge lo stile `TableGrid`: lo
prende se il file lo ha, altrimenti ne porta i bordi come formattazione
diretta. Entrambi i campi sono assenti quando sono falsi.

Un documento che il codec o la proiezione non riportano identico si apre con
`"readonly"` nella proiezione (`revisions`, `track_changes`, `protected`,
`projection`, `codec`, `import`) e ogni scrittura viene rifiutata con il suo
motivo. `import` è il motivo di ogni documento `rtf` e `doc`, e di un `odt`
che il codec OpenDocument non sa rappresentare: lo legge un importatore che non
riporta il file intero. Un file nuovo `rtf` o `doc` non si crea
(`host.rich.no_writer`); un `odt` sì. Un `.docx` protetto che ha anche
revisioni da non riscrivere dice `protected`, e le revisioni stanno in
`missing`.

`missing`, subito dopo `readonly`, dice dove sta ciò che manca quando il
motivo ha un posto, o quando un documento `protected` ha anche revisioni:
`[{"what", "block"}]`, con `block` l'indice del blocco del corpo, assente se
non sta in un blocco. Per le revisioni le voci sono
`format` (una revisione di formato, nel suo blocco) e una per specie di parte
con revisioni (`header`, `footer`, `note`, `comment`, `text_box`); per
`projection` i blocchi che non tornano identici (`changed`). `outside` è
qualcosa fuori dal corpo senza un posto da dire. L'elenco ha al più 50 voci,
è assente quando è vuoto e il ritorno lo ignora. Il codec ODT non lo scrive.
`opaque_schema`, subito dopo `version`, è lo schema dei dati opachi (`k` e
`sect`, JSON del modello del motore in base64), che si incrementa quando
cambia la loro forma serializzata (un campo che il motore tiene solo in
memoria, `#[serde(skip)]`, non la cambia): lo schema 2 aggiunge all'1 il campo
facoltativo `eastAsianLayout` delle proprietà del carattere, il 3 altri campi
facoltativi (`langEa` del carattere, `z` di un oggetto mobile, `outlineFill`
e `size` di forme e filigrane) e il riempimento trasparente o sfumato di una
forma come oggetto con `type`, accanto al colore `[r, g, b]`, il 4 i tipi di
WordCraft 0.19.1 (sulle librerie di craft-libs), che tengono ogni campo del 3
e ne aggiungono soltanto di facoltativi, il 5 quelli di WordCraft 0.21, che
allo stesso modo tengono ogni campo del 4 e ne aggiungono di facoltativi, il 6
le estensioni delle proprietà di una forma che il modello non legge
(`extensions`, facoltative), dove Fub tiene la penna e i campioni dei suoi
tratti. Il
codec legge gli schemi che elenca, ciascuno con la sua regola: dallo 0 al 6, perché
ciascuno ha la forma del successivo senza i suoi campi facoltativi. La
versione 3 ha le chiavi della 4, senza inchiostri e disegni; la 2 quelle
della 3 senza `locked` e `body_only`; la 1, quella
delle bozze di prima, quelle della 2 senza `opaque_schema`, e i dati dello
schema 0. La shell legge le quattro versioni, ciascuna con il suo elenco chiuso di
chiavi, e ricopia versione e schema come li ha ricevuti. Il codec legge
formato, versione e schema prima del resto, e rifiuta una versione futura
(`host.rich.version`) e uno schema che non legge, scritto da un Fub più nuovo
(`host.rich.opaque_schema`), anche quando portano campi che non conosce; un
dato opaco che, decodificato e riscritto, perderebbe un campo è una
proiezione malformata, anche quando il campo sconosciuto vale `null`, `[]` o
`{}`.

## L'innesto

Un `.docx` si salva per innesto quando si può (`crates/fub-format-rich/src/graft/`):
il file com'era, con le unità toccate del corpo prese dai byte del codec e,
sostituite intere coi byte del codec, le storie cambiate: intestazioni e piè
di pagina, note a piè di pagina e di chiusura, commenti con le parti che li
accompagnano (`commentsExtended`, `commentsIds`, `commentsExtensible`,
`people`), stili. Tutte le altre parti restano i byte del file.

- **Quali storie** (`preservation::graftable`): un'intestazione o un piè di
  pagina si sostituisce soltanto se il suo contenuto nel documento voluto è
  diverso da quello del file; le altre specie quando cambiano. Le
  impostazioni devono restare uguali. Una specie che la prova a vuoto del
  codec perderebbe non si sostituisce mai: non toccata resta i byte del file,
  toccata ripiega come ogni altra cosa che l'innesto non sa trattare.
- **Intestazioni per identità**: sezione per sezione, il riferimento di un
  tipo (`default`, `first`, `even`) nel file e nel documento voluto
  nominano la stessa storia; una condivisa da due sezioni resta una parte. Se
  le sezioni non si contano uguali o due coppie si contraddicono, quella
  specie non si innesta.
- **Riferimenti di una storia sostituita**: le sue relazioni si rifanno, e ogni
  destinazione interna è una parte del file con gli stessi byte o una parte
  nuova; i numeri di note e commenti seguono l'identità, i separatori delle
  note prendono quelli del file per `w:type` (le impostazioni li nominano), e
  un `w14:paraId` dei commenti che si ripete altrove fa ripiegare. Una specie
  che il documento voluto non ha più si toglie con la sua relazione, le sue
  relazioni e il suo tipo di contenuto; una nuova entra con un nome libero.
- **Gli id non si rinumerano**: dove la rilettura del codec numera le storie
  diversamente dal file, i controlli rifiutano l'innesto.
- **Il ripiego**: ciò che l'innesto non sa trattare (la numerazione, le
  impostazioni, una storia che il codec perderebbe) si scrive per intero se
  il codec lo scrive senza perdite (`check_save`), altrimenti il salvataggio è
  rifiutato (`Locked`).

`save_package(codec, file, package)` salva il pacchetto `.docx` che l'editor
dei documenti scrive nella pagina: lo rilegge col codec senza fidarsi del
suo zip (illeggibile è `Malformed`, oltre i limiti `TooLarge`), risponde
`Unchanged` se il documento è quello del file, e innesta come sopra con
tutte le unità del corpo segnate. Ciò che il codec mette di suo in ogni
pacchetto non conta come modifica (`forget_invented` in `fidelity.rs`, la
stessa regola della rilettura): la tabella dei caratteri e i separatori delle
note di un file che non ne ha, le impostazioni riscritte intorno a quelle che
conserva, il segno di predefinito che l'id di uno stile già dice, l'id
durevole e la data UTC dei commenti. Un'immagine SVG porta il suo PNG di
ripiego dal pacchetto, fatto da chi l'ha inserita; l'inchiostro di Word non
toccato resta il markup del file.

Su un `.odt` `save_package` porta **soltanto la differenza**
(`crates/fub-format-rich/src/odt/salvataggio.rs`). Chi usa Fub non ci arriva
ancora: un pacchetto `.odt` si apre in sola lettura (`import`) e l'host ne
rifiuta il salvataggio.

- **Da dove viene ogni blocco.** Il pacchetto di partenza si rifà dai byte del
  file con la stessa conversione dell'apertura, e
  `crates/fub-format-rich/src/odt/corrispondenza.rs` dice da quale elemento di
  `content.xml` viene ogni suo blocco, per tutto il documento o per niente. La
  mappa si prova una volta per file, numerando ogni paragrafo e guardando dove
  arriva.
- **Che cosa si porta.** Nel corpo e nelle celle: il testo e i formati di
  carattere che il codec scrive; i paragrafi e le voci d'elenco aggiunti, tolti,
  divisi, fusi e spostati; lo stile, l'allineamento, i rientri, gli spazi, la
  pagina nuova prima, l'elenco e il suo livello. Cambiano soltanto quegli
  elementi e gli stili nuovi (in `styles.xml` uno comune che il file non ha): il
  resto di `content.xml` e ogni altra parte dello zip restano gli stessi byte.
  In un paragrafo riscritto spariscono gli `text:span` vuoti, e il salto
  pagina calcolato (`text:soft-page-break`) dove il testo attorno è un altro; un
  controllo contenuto o un'ancora senza testo restano. Un elenco lasciato
  com'era può ricevere un `xml:id`, se uno nuovo lo continua.
- **Le celle con un valore.** Una cella di cui cambia il testo perde il valore
  tipizzato che teneva accanto (`office:value`, il tipo, la data) e diventa
  testo: quello nuovo si potrebbe soltanto indovinare. Con una formula è un
  rifiuto.
- **Da chi prende i suoi dati un paragrafo.**
  `crates/fub-format-rich/src/odt/salvataggio/struttura.rs` allinea i blocchi
  uguali, poi quelli con lo stesso testo, poi le parole. Un paragrafo diviso,
  fuso o nuovo prende il tag, lo stile e l'elenco dal paragrafo che gli dà il
  testo, o dal vicino con le stesse proprietà. Se non si sa quale di più
  paragrafi uguali manca, e nell'`.odt` sono diversi, è un rifiuto.
- **Che cosa non è una modifica.** I formati si confrontano risolti: lo stesso
  aspetto detto in un altro modo, e il segno di paragrafo dove non si vede, non
  cambiano il file. Si ignorano soltanto il formato delle lettere su un disegno,
  ogni formato sul segno di un segnalibro o di un commento, e le proprietà delle
  scritture complesse e asiatiche su lettere che non lo sono. Salvare due volte
  lo stesso pacchetto risponde `Unchanged`.
- **Che cosa si rifiuta.** Tutto il resto, con `RichError::Rifiuto`: un motivo
  tipizzato e il posto del blocco nel pacchetto. Per esempio un file firmato,
  le righe e le colonne di una tabella, una tabella aggiunta o tolta, una voce
  di un indice, un oggetto cambiato, un formato o una proprietà che il codec non
  scrive, qualcosa fuori dal corpo, una sezione collegata a un altro file (che
  si rifà da lì) o rimasta senza paragrafi, un controllo contenuto che
  diventerebbe due, e un oggetto che il pacchetto non mostra quando il suo
  paragrafo se ne va o non si sa più dove stia.
- **Il file di prima e quello di dopo.**
  `crates/fub-format-rich/src/odt/salvataggio/intatto.rs` confronta i due
  `.odt`, senza passare dal pacchetto: ogni voce mostra il numero di prima o
  quello che il pacchetto le ha dato, ogni paragrafo che c'era sta nelle stesse
  sezioni, i tag di elenchi e sezioni che nessuno ha toccato sono gli stessi, e
  nessun elenco ne continua uno che non c'è. Altrimenti è un rifiuto
  `struttura`, che dice quale dei quattro.
- **I numeri degli elenchi.** Li conta `crates/fub-format-rich/src/odt/numeri.rs`
  sull'`.odt`, con le regole di ODF: `text:continue-list`,
  `text:continue-numbering` soltanto con lo stesso stile, `text:start-value` al
  suo livello. L'importatore di WordCraft in quei casi ne mostra altri: Fub li
  corregge quando apre il file. Dove serve, la scrittura dice da che numero una
  voce riparte.
- **Sezioni e pagine.** Il testo aggiunto dopo l'ultimo paragrafo di una sezione
  ne resta fuori; la metà di un paragrafo diviso resta dentro. Chi divide un
  paragrafo il cui stile comincia una pagina non ne comincia un'altra: lo stile
  della metà nuova dice `style:master-page-name=""`. Un salto pagina dopo un
  paragrafo (`fo:break-after`) passa al paragrafo che il pacchetto mostra in cima
  alla pagina, quando i due non sono più vicini.
- **Gli attributi di testo che il codec non legge** (lingua, lampeggio,
  sillabazione) seguono il testo che li aveva, anche se i paragrafi si fondono o
  si dividono; il testo nuovo prende quelli del testo accanto con lo stesso
  formato. Si ignorano le varianti asiatiche e complesse degli attributi letti e i
  segni di revisione di LibreOffice.
- **Le voci senza stile.** Nel pacchetto una voce il cui paragrafo non ha uno
  stile, o ha «Standard», è `ListParagraph`: renderla «Normale» non cambia il
  file. L'aspetto di un numero sta nello stile automatico del suo paragrafo.
- **Il capolettera di un paragrafo fino a sedici byte** non arriva nel
  pacchetto, che lo unirebbe al paragrafo dopo; nel file resta.
- **La rilettura.** Il file scritto si riapre: deve corrispondere, avere ancora
  tutti gli oggetti e dare il pacchetto salvato. Altrimenti non c'è un file
  nuovo.
- **XML severo.** Il nostro lettore guarda i nomi coi prefissi come sono scritti, gli
  altri programmi no: `crates/fub-format-rich/src/odt/severo.rs` rifiuta, prima e
  dopo la scrittura, un prefisso senza dichiarazione, un carattere che l'XML non
  ha o una codifica diversa da UTF-8. I prefissi che la scrittura usa e la
  radice non dichiara si aggiungono. In CI il job `libreoffice` apre un file
  scritto per ogni gesto e file del corpus.

Gli errori del codec arrivano tipizzati con chiave di catalogo `host.rich.*`.
La forma della proiezione è di `crates/fub-format-rich/src/projection.rs`; la
fixture `apps/client/src/__fixtures__/rich-projection.json` la tiene ferma, e
`rich-closed.json` ne porta i blocchi chiusi
(`crates/fub-format-rich/tests/ts_projection.rs`). `rich-senza-perdite.json`
è la proiezione di `Senza perdite.docx` del corpus. Tre fixture sono congelate
com'erano uscite dall'editor di prima, e provano che le sue bozze si salvano
ancora: `rich-edited.json` (la prima fixture, modificata), `rich-annulla.json`
(una raffica di modifiche e l'annulla di tutto, che il codec salva in fila
tornando al contenuto di partenza) e `rich-surrogato.json`.

La proiezione porta solo testo Unicode valido: serde rifiuta un surrogato
UTF-16 senza la sua metà, e il salvataggio fallirebbe per intero. L'editor di
prima lo sostituiva con U+FFFD: `rich-surrogato.json` è una proiezione così,
che il codec salva sullo stesso file.
