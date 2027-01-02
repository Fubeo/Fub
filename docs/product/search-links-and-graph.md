# Ricerca, link e grafo

> **Per chi:** chi cerca informazioni o segue relazioni nel vault.
> **Risultato:** distinguere indice, risoluzione dei link, backlink e resa.

## Ricerca

La ricerca full-text è una feature ufficiale. Mantiene un indice persistente e
incrementale, ma il vault resta la fonte autorevole.

Durante una ricostruzione, il canale dati espone lo stato
dell'indicizzazione. Un indice assente o incompatibile può essere rigenerato.

Le query attraversano la porta generica dell'indice; non nasce un comando IPC
per ogni filtro.
Il linguaggio è un albero di clausole in OR e letterali in AND con negazione per foglia. Le foglie testo,
regex e task vivono nell'indice full-text; proprietà, tag, cartella, path, estensione e link usano i metadati
e il grafo del kernel. Testo significa termini in AND o frase esatta, con tolleranza esatta o ai refusi
(sotto, «Accenti, errori di battitura e nomi»); `case_sensitive` e le regex rileggono solo le note che l'indice dà con le parole intere della
domanda, al più 2048 e 8 MiB di testo. Maiuscole esatte e regex reggono al più 256 byte, poi un rifiuto nella
lingua dell'interfaccia, come una regex che non si compila; il testo senza maiuscole esatte non diventa mai una
regex e mille caratteri si cercano come testo. L'ultima parola scritta è un prefisso di al più 10 000 parole.
La stessa espressione vale per ricerca globale, viste, query salvate e ricerca incorporata: il pianificatore
instrada ogni foglia al proprietario e ricompone l'AND/OR.

«Vai alla nota» cerca le note per nome e per alias, perché l'indice tiene gli
alias del frontmatter nello stesso campo del nome. Una nota trovata soltanto per
un alias mostra l'alias, con le parole scritte segnate, e «alias di» con la
nota. Sul computer la domanda la fa il [lanciatore](command-space.md), dove
`Maiusc+Invio` crea la nota col nome scritto quando non si trova niente; sul
telefono l'elenco «Vai alla nota», dove la crea anche se qualcosa combacia.

`Ctrl+F` cerca nella nota con una sola barra: in Sorgente e in Live è quella
dell'editor (sostituisci, maiuscole, parola intera, espressioni regolari),
anche col fuoco fuori dal testo. In Lettura o in un documento Word cerca con il
motore della ricerca. `Ctrl+Maiusc+F` cerca nel vault.
`Ctrl+Maiusc+G` apre il grafo; a barra aperta torna al risultato precedente, come `Maiusc+F3`.

Le query salvate stanno in `queries.json`, nello spazio dati di `fub.queries`.
Un file scritto da una versione più recente di Fub non si usa e non si
riscrive; i campi che questa versione non conosce tornano su disco come erano.

La riga della barra di ricerca ha una sintassi propria, compilata in quella
stessa espressione dalla regola `fub_abi::rules::search_syntax`. La sua gemella
TypeScript è legata da una fixture, così la barra della shell, `fub-cli search`
e i blocchi `query` incorporati leggono le stesse parole allo stesso modo:

- parole separate da spazi in AND, `"frase esatta"`, `-x` per negare, `OR` maiuscolo fra
  alternative e `( … )` per raggruppare; una parola è fatta di lettere, cifre, accenti combinanti e CJK, mentre emoji e simboli separano (da soli non trovano niente, senza errore);
- `/regex/`, e i filtri di proprietà `[chiave]`, `[chiave:valore]`, `[chiave:>v]`, `[chiave:<v]`,
  con valori numerici, booleani o date ISO confrontati per specie; dentro un testo `[titolo:3]` cerca il 3;
- gli operatori `tag:`, `path:`, `folder:`, `file:`, `content:`, `heading:`, `ext:`, `task:todo`,
  `task:done` e `match-case:` e `ignore-case:` (quest’ultimo vince sull’opzione «maiuscole» della
  barra), con valore anche fra virgolette;
- `line:`, `block:` e `section:`, che vogliono tutte le parole nella stessa riga scritta, nello stesso
  blocco (paragrafo, titolo, voce, codice, tabella) o sotto lo stesso titolo: `line:(rosa spina)`,
  `block:"frase"`. Diventano la foglia `scoped`, che l'indice full-text valuta sui suoi candidati.
- `comment:parola` cerca nei messaggi dei [commenti](../reference/note-conventions.md), autore compreso,
  che `content:` non vede: predicato `custom` `fub:comment` col suo `TextQuery`, campo `comments` (schema v9).
- `due:2026-10-19`, `due:<D`, `due:<=D`, `due:>D` e `due:>=D`: le note con una
  task aperta la cui scadenza (`📅 AAAA-MM-GG` nel suo testo, la scrittura del
  plugin Tasks) cade quel giorno o da quel lato della data. Diventano la foglia
  `task_due`; l'indice tiene le scadenze delle task aperte lette come la vista [Compiti](tasks-and-reminders.md) (schema v10).

### Accenti, errori di battitura e nomi

- **Accenti.** Non contano, comunque siano scritti: `perche` trova «perché», `però` trova «pero»
  (`fub_abi::rules::composition::unaccented`, per l'indice, le evidenziazioni e la shell). Con le
  maiuscole esatte la parola vale com'è scritta, accenti compresi.
- **Tag.** Una parola della domanda trova anche il tag che si chiama così, col `#` o senza e comunque
  maiuscolo, pure se sta solo nelle proprietà; un tag vale intero: `lavoro` non trova `area/lavoro`.
- **Sostituisci** cambia invece solo il testo scritto esattamente come nella casella: l'anteprima dice
  quante delle note trovate restano com'erano.
- **Errori di battitura**, con la tolleranza accesa. Una parola di 4-7 lettere ammette un errore, da 8
  in su due; le più corte, quelle con una cifra, i tag, le frasi e le parole escluse restano esatti.
  Le note con la parola giusta vengono prima. Si guardano al più 256 parole vicine per ognuna delle
  prime 12 della domanda. L'estratto evidenzia la parola trovata, ma aprendo la
  nota non ci si arriva da soli: il punto del testo si cerca con la parola scritta. `line:`, `block:` e
  `section:` non ammettono errori.
- **Nomi.** Una nota che si chiama proprio come la domanda, per nome o per alias, viene prima delle
  altre (campo `name_exact`, schema v11).

Un recinto ```` ```query ```` in una nota porta una ricerca con la stessa
sintassi: in Lettura mostra al suo posto le prime 50 note trovate, come link, e
conta le altre; mentre il vault indicizza lo dice, e si aggiorna da sé fino a
indice pronto. Il testo del documento resta il recinto.

«Più contesto» mette sotto ogni occorrenza la sua riga con quella prima e
quella dopo, lette dal sorgente della nota attorno alla posizione che l'indice
ha dato; l'estratto del kernel resta breve e non cambia.

Un risultato del pannello si trascina come una nota dell'albero: in una nota
diventa un collegamento, sulla striscia delle schede si apre, nei segnalibri
resta, e fuori dall'app arriva il file. Lo stesso vale per una nota del
lanciatore, che lascia passare il rilascio e si chiude a gesto finito.
Anche le righe dei collegamenti (in entrata, in uscita, menzioni non collegate)
portano l'icona della nota e si trascinano come lei, ma fuori dall'app non
portano il file. Così anche un wikilink in Lettura, quando la nota esiste; in
Live il collegamento è testo e trascinarlo sposta il testo.

`Invio` nella casella (e in `Ctrl+F` e «Vai alla nota») apre il primo risultato del
testo scritto: se la risposta non è ancora arrivata la aspetta; con una domanda a
metà, o senza risultati mentre aspettava, non apre e non crea niente.
«Mostra altri» fa la stessa domanda, con le stesse opzioni. Una ricerca salvata
con l'espressione regolare accesa si salva fra barre (`/modello/`); un tag
premuto o una ricerca salvata spengono l'opzione, perché sono già scritti nella
sintassi della barra. «Applica» di «Sostituisci» vale per il vault in cui si è
letta l'anteprima e per le note che mostrava: un'esclusione messa o tolta dopo
la chiude, e si rilegge.

Un nome seguito da `:` che non è un operatore resta testo, così un orario o un
URL non producono un errore. Un errore di sintassi porta la specie e la
colonna, e la barra lo dice sopra i risultati di prima, che restano finché la
domanda non è completa. Un gruppo negato non è
ammesso, e un'espressione che dopo la distribuzione supera 32 alternative viene
rifiutata, come una che annida più di 32 gruppi uno dentro l'altro.

I tag di una nota sono quelli nel testo e quelli dichiarati dalla chiave `tags`
del frontmatter, come elenco o come stringa separata da virgole o spazi. Il
kernel e l'indice full-text applicano la stessa regola.

## Link

Il provider estrae dalla sorgente l'intento del link:

- wikilink;
- URL;
- path;
- heading o ancora;
- embed.

Il kernel risolve l'intento rispetto al vault e agli indici correnti. La
sorgente conserva ciò che l'utente ha scritto; la risoluzione è un dato
derivato. Wikilink e path seguono regole diverse: il primo risolve per path con
slash (dalla radice, poi come coda: `[[B/C]]` trova `A/B/C.md`), nome, nome con
l'estensione (`[[board.canvas]]`), alias, poi l'allegato senza estensione; il
secondo solo per path relativo al documento. Fra omonimi vince il più vicino
alla radice, poi l'ordine dei path; fra formati diversi dello stesso path
(`Progetto.md`, `Progetto.canvas`) il nome nudo porta prima al formato che
dichiara un sorgente di prosa (`fub:prose-source`), e l'estensione scritta
sceglie l'altro. Un nome o un path che finisce con l'estensione di un allegato
noto (`[[Bando.pdf]]`, `[[atti/Bando.pdf]]`) nomina quel file, mai un documento
con un'estensione in più come `Bando.pdf.fubann` né la nota accanto con lo
stesso nome, `Bando.md`. In un percorso vale per ogni file che c'è, qualunque
estensione abbia (`[[atti/Bando.doc]]`), scritto intero o come coda
(`lavoro/atti/Bando.doc`). Heading e blocchi condividono slug e ancore; un
punto rinominato apre la nota senza inventare una destinazione. Completamento e
cambio rapido propongono nomi per pertinenza senza riordinare nella shell; la
rinomina riscrive solo i wikilink che la nominavano (anche in una proprietà),
con l'estensione se scritta e col percorso se scritto: `[[Progetti/Bando]]`
diventa `[[Progetti/Avviso]]`, non `[[Avviso]]`.

Un link Markdown per percorso (a `altra.md`, all'immagine `foto/mare.png`) segue
invece anche chi lo scrive: spostare una nota, un disegno o una cartella ricalcola i
suoi percorsi relativi, verso i documenti e verso ogni altro file. Non cambia un
link già rotto, un URL, o un percorso dalla radice (`/foto/mare.png`) il cui
file sta fermo. Un link per riferimento (`[testo][nome]`) si riscrive nella sua
definizione, una volta sola quanti che siano i riferimenti; una forma che il
formato non sa riscrivere resta com'era e l'esito la nomina, senza fermare
l'operazione. Il testo ricalcolato è canonico; quello di partenza (`./foto`,
gli escape, le maiuscole, un nome senza estensione) torna quando dal posto nuovo
nomina ancora lo stesso file: i link interni di una cartella spostata restano
com'erano scritti, e annullare ridà il testo di prima. Un link rotto che una
rinomina fa puntare per caso a un file torna rotto solo se la rinomina dopo è
proprio quella all'incontrario e il suo testo non nomina nessun file; altrimenti
segue il file. Il kernel ricorda questi testi in memoria
(`index/core/link_texts.rs`), finché la nota resta come Fub l'ha lasciata: se
qualcuno la scrive o la toglie, o dopo la chiusura del vault, annullare porta al
file giusto con il testo canonico.

Il pannello mostra incoming, outgoing con contesto, menzioni non collegate nei due
versi con filtro, e la conversione esplicita in wikilink. Una menzione è il nome o
un alias, parola intera in prosa: non in un link, in un indirizzo scritto nudo
(`https://…`, `www.…`, una mail), nel codice, in un tag, in una formula, in un
commento (`%%…%%`), nell'id di un blocco (`^riunione`), nel frontmatter o subito
dopo una `[`, una `\` o un `!`; disegni, fogli e documenti non ne offrono, e la
sezione delle uscenti lo dice. Una nota oltre 256 KiB, o con più di 32 nomi fra il
suo e gli alias, si salta da sola e le altre restano; della nota aperta si cercano i
primi 32, il suo compreso, e se è lei a passare i 256 KiB la sezione delle uscenti
dice che è troppo lunga. La converte `mention.link`: rilegge la nota alla revisione
e allo span dichiarati, rifiuta se il testo è cambiato o non è più una menzione, e
si annulla in un passo con «Annulla l'ultima operazione». Il riferimento scritto è
il più corto che la risoluzione manda davvero alla nota (nome, con estensione,
percorso senza o con estensione); un alias resta testo del link (`[[Rossi|Mario]]`,
e `[[Rossi\|Mario]]` in una cella di tabella, che resta una). Il pannello tag mostra
gerarchia piatta o ad albero, ordinamento per nome o conteggio (nell'albero prima i
tag senza rami; per conteggio un ramo vale il suo tag più usato) e selezione multipla
per esemplare; click e selezione lanciano tramite RunSearch la stessa ricerca che si
scriverebbe nella barra (`tag:nome`, sotto-tag compresi). Pannelli collegati e
backlink nel documento presentano gli stessi dati, non sono indici duplicati.

`tag.rename`, dalla palette, rinomina un tag e i tag sotto di lui in tutto il
vault: nel testo e nel valore di `tags` del frontmatter, riscrivendo soltanto
i nomi, mentre il codice e il resto del YAML restano com'erano. L'anteprima
mostra le note che cambiano; un annulla le riporta tutte indietro. Una nota
cambiata nel frattempo, o il cui frontmatter non si lascia riscrivere senza
cambiarne la forma, resta com'era e il risultato la elenca fra i fallimenti.

Dentro un wikilink, dopo `[[Nota#` il completamento propone i titoli di quella
nota, e dopo `[[#` quelli della nota stessa. `[[##parole` cerca i titoli di
tutto il vault: le note che la ricerca trova per quelle parole, di cui si
propongono i titoli che le contengono, e la scelta scrive `Nota#Titolo`, col
percorso quando due note hanno lo stesso nome. Dopo `[[Nota#^` e `[[#^` si
propongono gli id dei blocchi della nota, ciascuno con l'inizio del suo testo,
letti dalla sessione aperta se c'è, altrimenti dal file. `[[^^parole` cerca un
blocco in tutto il vault: [Blocchi di altre note](editor-links.md#blocchi-di-altre-note).

Il pannello Struttura mostra i titoli della nota aperta come un albero. Il campo
di ricerca in cima, con la lente e «Cerca nei titoli» come segnaposto, lo
filtra: restano i titoli che contengono il testo, con i titoli sopra di loro. «Comprimi tutto» chiude l'albero; un filtro lo riapre su quello che
trova. Sotto, «In entrata · N» elenca chi la cita, cinque righe e «e altri N».

`heading.rename`, dalla palette, rinomina un titolo della nota aperta e
aggiorna i `[[nota#titolo]]` che lo nominano, nella nota stessa
(`[[#titolo]]`) e nelle altre, anche in una proprietà. Si tocca un link solo se
porta a quel titolo e col nome nuovo smetterebbe di portarci: un link a un
omonimo in un'altra nota, o scritto con l'id esplicito del titolo, resta com'è. Il
comando rifiuta un titolo con formattazione nel testo, un nome che un altro
titolo porta già, anche solo come id esplicito, un nome che il formato
leggerebbe in un altro modo (`Fine <b>`) e una rinomina che sposterebbe
l'indirizzo di un omonimo (`titolo-1`). Un link Markdown con frammento (`Nota.md#titolo` fra parentesi,
o solo `#Titolo%20due`) cambia nel modo in cui era scritto: uno slug diventa lo
slug nuovo, un testo il testo nuovo con gli spazi in `%20`; una destinazione
con escape o un link per riferimento restano com'erano. Nelle lavagne si
aggiornano i link delle schede di testo e le schede che mostrano quella parte
della nota. Anteprima, CAS e
annulla funzionano come per `tag.rename`.

```mermaid
flowchart LR
    SOURCE["sorgente"] --> PARSE["link estratto"]
    PARSE --> INDEX["indice dei documenti"]
    INDEX --> RESOLVE["bersaglio risolto"]
    RESOLVE --> BACKLINK["backlink"]
    RESOLVE --> GRAPH["arco del grafo"]
```

Passando sopra un wikilink in Lettura, dopo un breve ritardo compare la nota
collegata in una scheda di sola lettura; in Live serve Ctrl/Cmd, per non
disturbare chi scrive. La scheda legge dal canale dati come gli embed, non apre
sessioni né buffer, e si chiude uscendo dal link e dalla scheda o con Esc.
Con Ctrl/Cmd compare subito, e `editor.preview-modifier` lo chiede dappertutto.
Un link che non si risolve, o che nomina un allegato, non apre niente; fa
eccezione un PDF di cui un'app ha già fatto l'anteprima piccola.

Nell'editor, Scrittura o Sorgente, `Alt+Invio` su un wikilink apre la nota, alla
sezione o al blocco che nomina, nella [sbirciata](editor-links.md#la-sbirciata)
(Ctrl/Cmd+click la apre come dice `editor.link-click`); su un indirizzo esterno
lo apre solo se la policy di Lettura lo permette. Dentro il codice il tasto non apre niente. In Scrittura `Maiusc+Alt+Invio`
su un wikilink apre la sua scheda col fuoco sulle azioni; Esc torna al testo.

«Copia il link a questo punto», dalla palette, mette negli appunti il link al
titolo o al paragrafo dove sta il cursore: `[[Nota#Titolo]]`, o `[[Nota#^id]]`
con un id nuovo in coda se non c'è, per un paragrafo e per un titolo che il testo
non ritrova (doppio, con HTML o formule). In Lettura si copia solo un id già scritto: se manca, un avviso lo dice.

Come nasce un link a una nota, trascinata nel testo o copiata, lo decidono due
impostazioni del vault in «File»: `files.link-style` (wikilink o link
Markdown) e `files.link-format` (il nome più corto che il vault risolve, il
percorso relativo alla nota, o quello dalla radice). Un link Markdown è sempre
un percorso, quindi «più corto» lo scrive relativo, e negli appunti, che non
sanno dove andrà, parte dalla radice (`/cartella/Nota.md#Titolo`). Un wikilink
non ha forma relativa: «relativo» lo scrive dalla radice. Una nota col
nome che un wikilink non regge (`Appunti C#`) prende sempre il link Markdown. Il
`[[` digitato resta un wikilink.

Un merge che cestina una sorgente citata da altre note porta i loro link sulla
destinazione, con alias e frammenti intatti. Il piano lo calcola il kernel come
per una rinomina (`VaultRead::link_retarget_edits`), il testo lo scrive il
formato di ciascuna nota e la simulazione mostra anche quelle note. Se un link
non passa, la sorgente resta al suo posto e l'esito lo dice; un host che non sa
fare il piano, come un componente WASM, rifiuta il merge.

## Backlink e vicini

Un backlink parte dal documento sorgente e conserva un contesto leggibile. Le
query per vicini e direzione usano gli stessi dati di identità del grafo.

Il grafo dei link tiene solo documenti. Un allegato nominato da una nota
(`![[foto.png]]`, o un link Markdown a un PDF) entra nei vicini uscenti come foglia,
un passo oltre la nota; la sua posizione dipende dalla cartella degli allegati,
quindi si risolve al momento della domanda. I backlink di un allegato elencano le
note che lo nominano. Il pannello Collegamenti elenca fra gli uscenti solo i
documenti.

Il pannello Collegamenti mostra una sezione per parte (in entrata, dalle
proprietà con le chiavi, in uscita, menzioni non collegate nei due versi) col
numero nel titolo; una parte vuota resta chiusa su una riga. Il contesto si
legge come testo: un wikilink compare col suo alias o col nome della nota, non
con la sua sintassi; quello di una menzione è la sua riga, con la parola da
collegare vicina all'inizio. Il filtro delle menzioni sta in fondo, in una sezione
chiusa finché non è attivo, e usa la sintassi della barra di ricerca (un filtro
salvato come JSON vale ancora); un filtro che non si legge lo dice accanto al
campo, col carattere a cui si ferma. Di un documento che non si apre le menzioni
si cercano sul nome. La banda dei collegamenti in entrata è `backlinks.status`;
senza una nota aperta è vuota.

Il pannello Cronologia elenca le versioni della nota con l'istante e la
variazione di dimensione rispetto alla precedente. Una versione si sceglie col
click: la sua anteprima parte dal confronto con la nota attuale e porta i
gesti — ripristino, testo intero, copia —; la versione attuale non offre il
ripristino. Ripristinare chiede conferma al posto del bottone, perché riscrive
la nota; il testo di prima resta nella cronologia.

I controlli di salute del vault (`vault_health` in `query_index`, `--health`
nella CLI) trovano link rotti, note orfane, path che collidono, date non
riconosciute, vicoli ciechi e allegati non usati; i link nelle proprietà contano
come quelli del corpo, anche fra i rotti. Un vicolo cieco è una nota senza link
verso il vault: un URL o un `[[#Sezione]]` non portano altrove, un link rotto
invece conta come uscita. Un allegato non usato è un file di specie allegato che
nessun link o embed raggiunge, risolto come per i link rotti: fra due omonimi è
usato quello che la nota mostra, cartella degli allegati compresa.

Un file non letto o non parsato non può produrre link affidabili; l'apertura lo
dichiara invece di inventare un grafo completo.

## Graph View

Il provider ufficiale prepara un payload dichiarativo con nodi e archi (`fub:graph`) e offre nella barra destra la vista `graph.local` (`fub:graph-local`, fino a 150 note con versi `fw`/`bw`, profondità e direzione salvate per istanza). La
shell possiede il renderer Canvas e l'interazione. Il kernel non conosce pixel,
camera o animazioni. Il payload dichiara vista locale fino a tre passi (di
partenza nei due versi, con tutti i link fra le note mostrate, ognuno col suo verso), gruppi per cartella, primo tag, ricerca o nessuno (`group_by: "none"`), filtri per orfani e
allegati (`assets` elenca gli allegati visibili) e timestamp di modifica; assenti valgono il grafo globale. Gli
allegati sono nascosti di default; il filtro li aggiunge come nodi con i loro
archi. Quale nodo è un documento lo dice il registro dei formati. Posizione e animazione restano stato della
shell, in memoria e mai nel vault.

Due altri filtri, spenti di default, aggiungono nodi che non sono file:

- **Tag** aggiunge un nodo `#nome` per ogni tag delle note mostrate, con un
  arco da ogni nota che lo porta; il click cerca il tag;
- **Note che non ci sono ancora** aggiunge un nodo per ogni destinazione di un link rotto,
  presa dal controllo di salute del vault, con l'arco dalla nota che la scrive.
  Il nodo è in trasparenza, e il click crea la nota come farebbe il suo
  wikilink. Un allegato mancante segue il filtro degli allegati.

Spento, il grafo mostra solo i file che esistono; non è orfana una nota legata a un tag o in una proprietà.
Tag e note che non ci sono ancora non hanno cartella né data; la legenda isola un gruppo alla volta e un allegato esistente ha cartella sua.

Il campo **Filtra i nodi** della barra accende al volo i nodi che corrispondono mentre si scrive; con Invio applica la sintassi della barra di ricerca:
restano le note che la ricerca trova, gli allegati collegati a loro e il seme
della vista locale. Un filtro che non si legge, o che l'indice non sa servire,
lascia il grafo intero e si segna non valido. Con **Colora i nodi per → Ricerca…** ogni
ricerca separata da `;` è un gruppo: una nota prende il colore della prima che la trova, e la legenda le nomina. Filtro e ricerche dei gruppi sono stato della vista, come gli altri filtri.

Il grafo non ha un posto riservato. Si apre con `graph.open` (`Mod-Shift-g`),
dalla palette, dal menu Vista o dalla rail, uno per finestra: se è aperto,
questi gesti, Indietro, Avanti e `Mod-Shift-t` lo mettono a fuoco nel suo
riquadro. Spento il componente, spariscono anche loro.

Il grafo dell'intero vault non si ridisegna da solo quando il vault cambia, perché
ripartire farebbe saltare i nodi sotto lo sguardo di chi li guarda: nella barra
compare il bottone «Il vault è cambiato: aggiorna il grafo», sia dopo una modifica
sola (`index_updated`) sia dopo un lotto (`batch_ended`), come tanti file creati
fuori da Fub. Fino ad allora una nota rinominata o spostata tiene nel disegno il nome di prima, ma si apre, e si segna aperta, con quello nuovo. Il grafo locale del pannello invece segue il vault da solo; quello della vista segue la sua nota se si rinomina, e resta vuoto se la nota non c'è più.

Questo confine deve restare stabile:

- il provider decide **quali dati** mostrare;
- la shell decide **come** disegnarli;
- il frontend non legge strutture interne del kernel;
- refresh e lifecycle seguono il registro delle view.

Il Canvas occupa una superficie separata dallo stato testuale e dall'elenco
delle note. L'elenco si apre con mouse o tastiera, mostra 50 note per pagina e
scorre nel proprio spazio, senza intercettare i gesti del grafo; il segno del
nodo corrente segue anche frecce e pagine. L'inquadratura iniziale attende che
la superficie abbia dimensioni valide, poi segue il grafo mentre si distende;
smette al primo gesto dell'utente sulla vista o quando la simulazione si spegne,
e un riscaldo successivo non la riprende. Finché nessun gesto l'ha spostata,
l'inquadratura si rifà anche quando la superficie cambia misura (la legenda che
compare, un pannello che si apre o chiude), così dipende solo dalla misura
finale; dopo un gesto, un cambio di larghezza la scala e uno di altezza no.

Tornando alla linguetta del grafo nello stesso vault, o rifacendo la vista dalla
barra, ogni nota riparte da dov'era e quelle fissate restano fissate; un nodo
nuovo nasce accanto a un vicino già piazzato, se ne ha uno. Riaprendo la
linguetta l'inquadratura si rifà su tutto il grafo. Chiudendo Fub il layout si
perde. Ridimensionare il riquadro tiene fermo il centro della vista.

La simulazione usa un motore fisico deterministico a passo fisso (1/60 s) con sei preset che accoppiano forze e aspetto (**Lettura pulita**, **Organico**, **Compatto**, **Esplorazione densa**, **Arioso**, **Elastico**) e tre stili di nodo (**Cerchi**, **Sfumato**, **Anelli**). Le note isolate sentono un richiamo morbido verso il centro e sotto la soglia di raffreddamento il grafo si assesta fino a fermarsi senza moto perpetuo.

La semina dispone ogni componente attorno ai suoi snodi; sopra i 400 nodi la repulsione passa all'albero di Barnes–Hut e, se il passo costa troppo, il motore riduce da solo le forze costose (livelli di risparmio) senza cambiare motore.

La plancia **Modifica** (apribile dal selettore di modo nella testata del riquadro o dalla palette con `Grafo: Esplora o Modifica`) sta accanto al disegno senza coprirlo: mostra i preset vivi, quattro comandi principali (**Distanza**, **Legami**, **Agitazione** con l'indicatore di fase solido/liquido/gas, **Etichette**), le sezioni avanzate a manopole con tacca del valore del preset, gli interruttori, i sette strumenti di campo (**Mano**, **Calamita**, **Soffio**, **Mestolo**, **Fiamma**, **Ghiaccio**, **Onda**), i controlli del tempo col polso del grafo e la prova di carico. Le azioni **Libera** e **Reimposta** offrono «Annulla», ritirato appena lo stato cambia. Il conto («N note · M collegamenti») è nella nota grigia in cima al menu ⋯ del riquadro; il selettore **Esplora** / **Modifica** sta nella testata. Mentre si trascina, con i suggerimenti spenti, la frase del momento compare subito, sospesa sopra il foglio.

Un nodo si afferra dopo tre pixel di spostamento; sotto la soglia il clic apre la nota (Ctrl/Cmd apre accanto, in Modifica seleziona e il trascinamento ferma il nodo sul posto). Al rilascio in Esplora il nodo prosegue con la velocità del lancio; la rotella ingrandisce al punto e F rimette tutto nel foglio. La **Gelatina** è solo resa visiva e col moto ridotto sparisce insieme a lanci, scie e animazioni continue.

I nodi scalano con lo zoom e le etichette hanno una memoria di lato e opacità per non lampeggiare mentre il grafo si muove: quella del nodo a fuoco e delle note aperte restano leggibili a ogni zoom, le altre entrano per grado senza sovrapporsi. Il quartiere del nodo sotto il puntatore o col fuoco si accende in dissolvenza; la griglia di puntini e le scie del movimento sono opzioni della plancia.

Il ritmo dei fotogrammi segue `appearance.frame-rate` tramite `createFramePacer`, tenendo fisso il passo della fisica. La configurazione del grafo sta nella preferenza locale v3 (`fub.graph.conf.v3`), migrata automaticamente dalla v2.

La **strada più corta** fra due note si calcola dall'indice (`neighbors` senza badare al verso, ricostruita su `via` nell'ordine del kernel) e si accende dalla palette (`Grafo: strada verso…`), dal grafo locale (linea di metro con «Mostra nel grafo») o con Maiusc+clic / Maiusc+Invio su un nodo del grafo grande: spegne gli altri nodi, anima gli archi da A a B, inquadra il percorso e mostra la pillola in alto con i passi e il tasto per toglierla (`Esc`). Se una sua nota cambia nome la strada la segue; se una sua nota viene eliminata, la strada si toglie.

## Proprietà nella nota

L'impostazione di macchina `editor.properties` sceglie come la nota mostra il
frontmatter, nella [testata](editor-header.md): **YAML** lo
lascia testo, **Visibili** (il default) ne fa righe chiave–valore, **Nascoste**
le mette dietro «Altre N proprietà». Le righe sono una lettura: lista `a, b`, un
testo su più righe una riga; il valore resta quello del file. Un clic su una
proprietà, o un cursore che entra nel frontmatter, riapre lo YAML su quella
riga; Sorgente mostra sempre lo YAML. Con il frontmatter chiuso, ciò che si
scrive all'inizio del documento finisce sotto la chiusura, non sopra `---`.

Mod+; apre una riga vuota per una proprietà nuova prima della chiusura, o crea
il frontmatter in cima se non c'è. Alt+↑ e Alt+↓ sulla riga di una chiave
spostano la proprietà intera, con le righe rientrate della sua lista; ai bordi
del frontmatter il tasto resta fermo, e fuori da una riga di chiave sposta le
righe come altrove, salvo la testata. I tre gesti sono anche comandi della palette
e voci del menu dei blocchi nella barra di formattazione. Il pannello Proprietà
dell'ispettore resta il modo strutturato di scrivere valori tipizzati.
Il menu ⋯ del riquadro dice quante proprietà ha la nota attiva (vista
`properties.status`); tace su una nota senza proprietà e su un documento che
non è Markdown.

## Comportamenti da non confondere

| Comportamento | Autorità |
|---|---|
| testo del link | file |
| tipo e span del link | modello prodotto dal formato |
| bersaglio risolto | kernel e indice |
| risultato della ricerca | provider di indice |
| payload della view | provider Graph View |
| posizione e animazione dei nodi | shell |
| preferenze grafiche | stato della shell |

- la Graph View non sostituisce la ricerca testuale;
- un arco non prova che il bersaglio sia ancora raggiungibile dopo una modifica
  non indicizzata;
- il layout visuale non è dato persistente del documento;
- il comando esplicito **Riscalda** riattiva il loop; il runner lo verifica con
  un campione di 120 frame, senza tenere il lavoro acceso indefinitamente;
- per cardinalità fino a 400 nodi la repulsione è esatta O(n²); da 401
  nodi in su usa Barnes–Hut con costo atteso O(n log n). Le collisioni valgono a
  ogni misura, se accese; oltre 2500 nodi si omette lo spazio personale;
- lo sleep del loop è preservato quando alpha, camera e trascinamento non
  richiedono lavoro;
- i valori osservati e i criteri provvisori sono raccolti nel
  [budget di performance](performance-budget.md#budget-proposti) e nei
  [criteri di acceptance](acceptance.md);
- il benchmark misura una fixture deterministica, non ogni grafo possibile:
  quadtree con nodi clustered o coincidenti può avvicinarsi al caso peggiore
  O(n²), quindi il risultato a 10k non è una garanzia universale;
- le issue [#6](https://github.com/Fubeo/Fub/issues/6) e
  [#12](https://github.com/Fubeo/Fub/issues/12) sono chiuse; il residuo heap
  trasferito a [#56](https://github.com/Fubeo/Fub/issues/56) è stato verificato
  e chiuso.
