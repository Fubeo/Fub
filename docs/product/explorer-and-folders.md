# Explorer e cartelle

> **Per chi:** chi organizza le note e i file di un vault dall'explorer.
> **Risultato:** sapere che cosa mostra l'albero e come si crea, si rinomina,
> si sposta e si cestina una cartella senza perdere link né organizzazione.

## Albero dei file

L'explorer chiede un livello per volta all'anagrafe del kernel, che contiene
ogni voce del disco e non solo i documenti. Passando col puntatore (o col
fuoco) su una cartella aperta, un **velo** tenue (`i.tree-veil`, in
`panels/explorer-veil.ts`) raccoglie la cartella e i suoi figli visibili,
allungandosi e stringendosi con la molla quando ci si sposta tra cartella
madre e figlia (col moto ridotto appare senza movimento). Accanto al nome dei
file aperti compare un **puntino** (`.row-open`): tenue per un file aperto ma
non in vista, d'accento per quello visibile in un riquadro. La riga scelta è
evidenziata dalla pastiglia `.sel-glide` che scorre dietro le righe. Dopo sottocartelle e note mostra
quindi anche allegati e file che nessun provider riconosce. Immagini, audio,
video e PDF si aprono nel visualizzatore in sola lettura. Un SVG si apre invece
come disegno, con la vista sorgente per il suo testo (vedi
[Disegno](drawing.md)). Per gli altri file la shell
avvisa che non c'è un visualizzatore e non tenta di leggerli come testo.

Il visualizzatore delle immagini ingrandisce al cursore con la rotella o il
pizzico, si trascina, ruota di 90°, adatta l'immagine alla finestra o la mostra
alle dimensioni reali. Sotto la trasparenza alterna una scacchiera, un fondo
chiaro e uno scuro; la barra dice formato, misure in pixel e peso del file. Un
SVG, anche con prologo XML, commenti o `<!DOCTYPE>` prima di `<svg>`, si mostra
come immagine inerte. HEIC e TIFF, che la webview non decodifica, mostrano un
messaggio al posto dell'immagine e lasciano il file intatto.
Un nome che non ci sta finisce coi puntini, e il suggerimento della riga dice
il percorso intero. Fratelli lunghi che cominciano allo stesso modo (almeno
dodici caratteri, come le pagine di un export di Notion) si tagliano invece
**nell'inizio in comune**, a un confine di parola: resta in vista la parte che
li distingue, «Riunione del consiglio… 3 marzo» accanto a «Riunione del
consiglio… 17 aprile» (`panels/tree-names.ts`).
La finestra di duecento voci per livello vale per note e file insieme.
Aprire una cartella rifà soltanto le sue righe, e si muove solo ciò che si
vede: le voci visibili entrano una dopo l'altra e le righe sotto scivolano.
Alla chiusura i figli sbiadiscono e le righe sotto risalgono in 140 ms,
partendo piano (`ease-in-out`), dal bordo se prima non si vedevano. Un clic
chiude il suggerimento della riga, come quello di ogni controllo, e non torna
finché il puntatore resta fermo: non copre le voci appena aperte. Righe e
appuntate rispondono soltanto al tasto sinistro: il centrale non apre né chiude
una cartella e non apre una nota. Ctrl-clic (Cmd-clic sul Mac) aggiunge o
toglie una nota dalla scelta, Maiusc-clic sceglie le note fra l'ultima toccata
e questa, Ctrl-Spazio fa il Ctrl-clic da tastiera. Come in un gestore di file,
la nota aperta con un clic semplice (o con Invio sulla sua riga) è già la
scelta di una nota, finché resta la nota aperta: un Ctrl-clic su un'altra ne
sceglie due (un clic e cinque Ctrl-clic fanno «6 scelte»), un Maiusc-clic parte
da lei, e un Ctrl-clic su lei stessa la sceglie da sola. Tolta dalla scelta col
Ctrl-clic, non ci rientra, neanche se la scelta torna vuota: la riporta
soltanto un clic semplice, Esc, «deseleziona» o un gesto della barra. Una nota aperta da altrove (la nota d'avvio, la
ricerca, una scheda) o che l'albero non mostra (in una cartella chiusa) non
entra da sola nella scelta, perché un gesto sul gruppo non sposti una nota mai
toccata nell'albero. La barra della scelta sta
sotto l'albero, ferma in fondo alla colonna, così comparendo non sposta le
righe sotto il puntatore: dice quante note sono scelte e offre «Sposta in…»,
«In una cartella nuova», «Sposta nel cestino» e «Deseleziona»; Esc la azzera.
Il conto dice tutte le note col segno a sinistra, la aperta compresa. La barra
non compare per la sola nota aperta: aprire una nota è il gesto di ogni
momento, e i gesti su una nota sola stanno nel menu della sua riga («Sposta
in…», «Rinomina», «Sposta nel cestino»).
Un clic semplice su una riga azzera la scelta e apre la nota. Un gesto della
barra, o del menu del gruppo, prende le note scelte nel momento in cui parte.
Copiare ed esportare lasciano la scelta com'è; «Sposta in…», «Raggruppa» e il
cestino la svuotano subito, e resta vuota a gesto finito, così le note spostate
non restano scelte e ciò che si sceglie mentre uno spostamento lungo va è una
scelta nuova, che la fine del primo non tocca. Se il dialogo si annulla, o la
cartella nuova non nasce, la scelta torna com'era. Una nota spostata,
rinominata o cestinata, anche da un altro programma, esce subito dalla scelta:
la barra non offre mai un percorso che non c'è più. «In una cartella nuova»
crea la cartella dove stanno le note scelte se sono tutte nella stessa
cartella, altrimenti nella radice visibile (il vault o lo spazio attivo), e il
dialogo del nome lo dice prima («Nuova cartella in Progetti», «Nuova cartella
nella radice»).
Una nota trascinata in una cartella lo dice con l'avviso di una cartella
spostata, con «Annulla»: Annulla la riporta dov'era, anche aperta in una
linguetta con modifiche non ancora salvate, che la seguono.
Più note spostate insieme (dalla barra, dal trascinamento o in una cartella
nuova) sono un comando solo del kernel, `note.move`: un lotto, con i link
riscritti, l'albero ridisegnato una volta alla fine e un annullamento che le
riporta tutte indietro. Mentre va, un avviso lo dice («Sposto 60 note in
Clienti…»); le note aperte restano ferme finché il comando non torna, poi
seguono il path nuovo. Alla fine un avviso solo dice quante sono arrivate; chi
era già nella cartella non si conta. Una
nota che non si può spostare (la destinazione ha già una nota con quel nome,
per esempio) resta dov'era, intera, e non ferma le altre: lo stesso avviso la
nomina col motivo («59 note su 60 spostate in Clienti. Restano dove sono:
Cliente 07.md: esiste già qualcosa con lo stesso nome»). Una nota che non
c'è più quando il comando arriva (una scelta vecchia) è fra quelle che restano:
non si conta, e l'annullamento non tocca la nota che ha già quel nome nella
cartella di arrivo. Nel dubbio, se il disco non si lascia leggere, una nota
non si conta come spostata, e il comando va avanti con le altre. Se «Annulla»
non riesce, l'avviso dice il motivo e, quando si tratta di una nota o di una
cartella sola, il suo nome.
Dal menu contestuale un allegato si rinomina, conservando l'estensione, e si
cestina come una nota: il kernel lo toglie dall'anagrafe con `EntryRemoved` e
il ripristino lo rimette dov'era, byte per byte.

Le annotazioni di un PDF (`X.pdf.fubann`, [Annotazioni dei
PDF](pdf-annotations.md)) non sono una voce a sé: quando `X.pdf` sta nello
stesso livello l'albero non le disegna, e si aprono dal PDF. L'impostazione
di vault `files.tree-show-annotations` («Mostra le annotazioni dei PDF
nell'albero», spenta di serie) le mostra. Un `.fubann` senza il suo PDF
accanto (il PDF rinominato, spostato o cestinato) si vede sempre, così non si
perde; la ricerca e il selettore rapido le trovano comunque. Gli XMP si vedono
di serie: spegnendo `craft.tree-show-xmp`, che vale per tutto il computer,
l'albero li nasconde tutti ([File Craft](craft-files.md)). La regola è
`hiddenInTree` in `apps/client/src/panels/explorer-hiding.ts`.

Un documento che non è una nota dice il suo formato con l'icona: un Word, un
foglio, un disegno, una Base (`.base`, l'icona delle raccolte). Una nota del
giorno senza un'icona scelta ha il calendario, come nella Scrivania: è quella
che sta nella cartella delle giornaliere col nome che il loro formato scrive
(`daily.folder`, `daily.format`), sottocartelle del formato comprese; le altre
note hanno il foglietto. Fra le appuntate c'è la puntina al posto di ogni
icona. Quando il
nome senza estensione di un documento è anche quello di un'altra voce dello
stesso livello (`Indice letture.md` e `Indice letture.base`, una cartella o un
file accanto) o della cartella che lo contiene (`Progetti/Progetti.base` sotto
«Progetti»), il documento che non è una nota Markdown mostra anche
l'estensione, in grigio: «Indice letture.base», «Progetti.base». L'estensione
entra anche nel nome che legge il lettore di schermo. Una nota Markdown resta
col nome solo (`namesWithExtension`, nello stesso file).
«Mostra la cartella degli allegati», dalla palette, apre nell'albero la
cartella di `files.attachment-folder`, dove finiscono gli allegati incollati o
trascinati nelle note (i file portati sulla lavagna vanno dove dice
`canvas.drop_folder`). Nella nota un allegato che si incorpora (un'immagine,
un PDF) va al cursore in un blocco suo, con una riga vuota fra lui e il testo
prima e dopo; trascinato dall'albero va nello stesso modo dove lo si lascia,
anche a metà di una frase. In una voce, una citazione o una tabella resta dove
cade, e un allegato scritto come link resta nel testo (`insertReferencesAt`).
Se la cartella non c'è ancora lo dice e non la crea: la crea il
primo allegato. Una cartella che comincia con `./` segue la nota, come in
Obsidian: con `./` l'allegato va accanto alla nota, con `./allegati` in una sua
sottocartella, e un `![[foto.png]]` nudo si cerca prima lì. Il comando apre
allora quella della nota aperta. Lo stesso vale per `files.new-note-folder`:
con `./`, il valore di serie, una nota nuova nasce accanto a quella aperta, e
vince sullo spazio attivo; una cartella scelta da chi crea (il menu di una cartella) vince su
tutto, e senza una nota aperta si parte dalla radice. La regola è
`fub_abi::rules::folders::for_note`, con la gemella `folderForNote` nella shell.
In testa al cassetto, come nel simulatore, stanno gli spazi in un pozzetto
(quello acceso mostra figura e nome, gli altri solo la figura, col nome per chi
usa un lettore di schermo) e due bottoni a icona: «Filtra le note», che apre e
chiude il campo del filtro, e «Nuovo…», che apre il menu dei tipi da creare
nello spazio attivo; senza un vault aperto è spento. Uno spazio nuovo nasce dal
tasto destro sul pozzetto, che elenca le cartelle del vault, o su una cartella.
Sotto, le sezioni hanno un'etichetta piccola in maiuscolo col loro conto:
«Appuntate», «Tipi» e, subito sopra l'albero, «Note» (o il nome dello spazio
attivo), che porta il numero delle voci di ciò che si vede, il vault o lo
spazio attivo, a ogni profondità e di ogni specie, e a destra «Ordina», un
menu con gli stessi ordini a scelta singola del sottomenu «Ordina» del
contestuale della radice (a mano, per nome, per data); con
zero voci il numero non si scrive. Ogni cartella dice a destra quante voci
dirette contiene, file compresi e sottocartelle escluse, anche quando è chiusa;
una cartella vuota non ha numero, e il numero non entra nel nome della riga
letto da un lettore di schermo. I numeri vengono dall'anagrafe del kernel, non
da ciò che l'albero disegna o dal filtro.
«Icona…», dal menu di una nota, di una cartella o di uno spazio, apre un
selettore con due gruppi col loro titolo: «Figure», quindici figure monocrome
(cartella, nota, libro, calendario, casa, stella, bandiera, idea, in arrivo,
archivio, immagine, cuore, lavoro, persone, musica) che prendono il colore del
testo come le figure dell'albero, ed «Emoji». Sotto, un campo accetta un'emoji qualsiasi e «Senza
icona» la toglie; l'icona scelta ha il velo d'accento, Esc chiude e il fuoco
torna dov'era. Una figura si salva come `fub:<nome>` nella stessa stringa
dell'emoji (`.fub/workspace.json`, vedi [Disposizione su
disco](../reference/on-disk-layout.md)); un `fub:` con un nome che questa
versione non conosce non si disegna, e la riga torna alla figura di serie. Nei
menu e nei titoli il nome di una cartella porta davanti la sua emoji, mai la
figura. L'icona di una nota si vede uguale sulla
[Scrivania](tasks-and-reminders.md#la-scrivania) e nel foglio vuoto. La regola che legge il valore è `apps/client/src/ui/page-mark.ts`.
Il campo del filtro, con la lente, sta sopra le sezioni ed è chiuso finché non
lo apre il bottone «Filtra le note» o «Filtra l'esplora per percorso»
(`shell.explorer.filter`, dalla palette), che gli danno il fuoco. Con del
testo l'albero, con le appuntate, i tipi e «Note», cede il posto a un elenco piatto delle voci e cartelle dello spazio il cui percorso intero contiene ogni
parola, senza badare alle maiuscole. `-parola` toglie ogni voce con un pezzo di
percorso che la contiene, quindi una cartella sparisce con tutto il contenuto;
fra virgolette una frase vale una parola. Invio apre la prima voce, una
cartella scelta chiude il filtro e si apre nell'albero; Esc, o di nuovo il
bottone, chiude il campo col suo testo e il fuoco torna al bottone.
L'elenco disegna duecento voci alla volta e dice quante ne restano.
Il campo del pannello dei segnalibri segue la stessa regola, sul nome e sul
percorso del segnalibro.
Nella testata del foglio la cartella della nota si preme col puntatore:
l'albero la apre e la porta in vista. Il nome resta il titolo che
si rinomina col doppio clic o con F2; col fuoco sul nome, scrivere apre il
campo con la prima lettera già dentro. Il nome scritto, lì e con F2
nell'explorer, segue la stessa regola del titolo (`placedTitle`): un nome
semplice resta nella cartella, uno «/» in testa o un percorso che comincia con
la cartella stessa partono dalla radice. L'estensione del file non si scrive:
la rinomina la tiene, e il campo dell'albero la mostra fissa accanto,
attenuata («.docx»). Chi la scrive lo stesso, anche in maiuscole, non la
ritrova doppia: `Bilancio.docx` su un `.docx` dà `Bilancio.docx`, con le
lettere dell'estensione di prima. Conta l'ultima estensione (`dati.tar.gz`
tiene `.gz`, e il campo mostra `dati.tar`); un file senza estensione resta
senza, e un'altra estensione scritta (`Bilancio.txt` su un `.docx`) è parte
del nome. Dopo la rinomina il suggerimento della riga dice il percorso nuovo:
un suggerimento si chiude quando un ridisegno toglie la riga che lo mostrava
(`apps/client/src/ui/tooltip.ts`). Una nota rinominata o spostata, da Fub o
da un'altra app, resta appuntata col percorso nuovo e tiene la sua icona: la
scrivania e l'explorer mostrano la stessa appuntata.

## Cartelle nuove

Il comando `folder.create` (`path` obbligatorio) crea una cartella vuota,
insieme alle cartelle mancanti sopra di lei. L'explorer lo invoca dal menu
contestuale di una cartella o del titolo del pannello; la palette lo raggiunge
come ogni altro comando. Il nome segue le regole di un documento che nasce:
recinto del vault, `.fub/`, nomi nascosti e caratteri riservati sono
rifiutati, e una cartella esclusa dalle impostazioni non viene creata. Se il
path è già occupato da una cartella o da un file, l'esito è un conflitto e il
disco resta invariato: il campo resta aperto col nome scritto e la frase del
rifiuto sotto, da correggere. La prova a vuoto esegue lo stesso controllo senza
scrivere. La creazione non è annullabile dal registro dei comandi.

## La cartella scelta

Un clic su una cartella (o Invio, o Spazio, sulla sua voce) la sceglie: un file
nuovo che non dice dove nascere ci nasce. Il segno a sinistra resta di ciò che
è aperto, e una cartella senza pagina non lo prende. Vale per la nota e ogni
file del menu «Nuovo» del «+», Ctrl+N e il campo di «Nuova cartella» della
palette, che compare sotto la sua riga. Con una pagina
la cartella si apre anche, e resta scelta. La scelta cade quando si apre una
nota che non è la sua pagina (dall'albero, dal selettore rapido, da un link),
con un clic nel vuoto dell'albero, quando la cartella non si vede più (chiusa
dentro un'altra, rinominata, cestinata) e al cambio di vault: un file non nasce
in una cartella che non si vede. La regola è `newEntryPlace` e
`newNotePlace` in `apps/client/src/state/new-place.ts`; la scelta è
`apps/client/src/panels/explorer-chosen.ts`.

## La pagina della cartella

La pagina di una cartella `X` è la nota `X/_index.<ext>`
([0229](../decisions/0229-pagina-della-cartella.md)). Cliccare la cartella la
apre, e la lista dei figli non la mostra. Il suo nome è quello della cartella in
schede, percorso sopra la pagina, titolo della finestra, segnalibri, selettore
rapido, ricerca, grafo e wikilink, mai «_index»: il percorso finisce sulla
cartella, e due schede di cartelle omonime dicono la cartella che le contiene.
`[[Viaggio]]` porta a `Viaggio/_index.md`, e
quando la cartella cambia nome i link seguono. Alla radice del vault
`_index.md` è una nota normale. `X/X.md` e `X/index.md` sono note come le
altre, e Fub non rinomina niente da solo. L'opzione del vault
`files.legacy-folder-pages`, spenta, li riconosce ancora come pagina dopo
`_index`, per chi apre il vault anche con Obsidian. Il comando
`note.folder_page` («Usa come pagina della cartella», dalla palette; `doc`, in
mancanza la nota aperta) rinomina la nota in `_index` con `note.rename`, link e
annullamento compresi, e rifiuta se la cartella ha già una pagina o se la nota
sta nella radice. «Converti in cartella» porta `Nota.md` a `Nota/_index.md`.

`note.subpage` («Nuova sottopagina», dalla testata dei Blocchi; `doc` e
`name`) crea `Viaggio/Nome.md`. Se `Viaggio.md` non è ancora una pagina di
cartella, prima la porta in `Viaggio/_index.md` con `note.rename`, e
`[[Viaggio]]` continua a trovarla; se la cartella c'è già senza pagina, la nota
ci entra. Una cartella con la sua pagina o una nota col nome chiesto fermano
tutto prima del primo passo; se la creazione fallisce dopo lo spostamento, la
pagina torna dov'era. Si annulla in un gesto solo: la sottopagina va nel
cestino e la pagina torna al suo posto. Il link `[[Nome]]` lo scrive la
testata nel testo aperto. Dalla palette il piano dice che cosa diventa che
cosa: «Viaggio.md → Viaggio/_index.md», poi la nota che nasce, e sotto la
didascalia «Note coinvolte» i percorsi (due righe con lo stesso nome di pagina
si distinguono solo così).

## Rinominare, spostare e cestinare una cartella

`folder.rename` (`folder` e `to` obbligatori) porta una cartella intera a un
path nuovo: rinominarla e spostarla sono lo stesso comando. Ogni voce che
contiene, note e allegati, si sposta con la rinomina del kernel, che riscrive i
link entranti come per una nota sola. Icona, ordine manuale, voci fissate e
spazi scritti per la cartella o per ciò che contiene seguono il path nuovo.

- Una destinazione che ha già voci, o un file con quel nome, è un conflitto e
  il disco resta invariato. Una cartella non va dentro sé stessa.
- Un cambio soltanto di maiuscole passa da una cartella di transito, così regge
  anche su un disco che non distingue le maiuscole.
- L'operazione è tutto o niente: se una voce non si sposta, quelle già spostate
  tornano indietro insieme all'organizzazione. Un link entrante che non si
  riscrive dopo che il file si è spostato è un avviso, non un rollback.
- La prova a vuoto unisce i piani di rinomina di ogni voce senza scrivere.
- L'annullamento è la rinomina inversa, con un passo solo.

`folder.trash` (`folder` obbligatorio) mette nel cestino del vault ogni voce
della cartella e poi toglie le cartelle rimaste vuote. Se una voce non entra
nel cestino, le altre vengono ripristinate. L'annullamento ripristina ogni voce
al suo path; le sottocartelle vuote non tornano.

Il raggio dei due comandi è il vault, non le note: anche una cartella vuota si
rinomina, si sposta e si cestina. La sua prova a vuoto non ha note da elencare,
e nella palette «Applica» approva il sommario. Il cestino di una cartella senza
voci non offre «Annulla»: non c'è niente da ripristinare, e Ctrl+Alt+Z dopo di lui
disfa il gesto di prima.

Nell'explorer il menu contestuale di una cartella offre «Rinomina» (F2), «Sposta
in…» e «Sposta nel cestino» (Canc), che chiede conferma finché l'impostazione del
vault `files.confirm-trash` non è spenta; l'esito offre «Annulla». Una cartella
trascinata su un'altra, o sul titolo del pannello, ci entra con `folder.rename`, mai
dentro sé stessa. Prima del comando la shell salva i buffer aperti; le cartelle
espanse e lo spazio attivo seguono il path nuovo, e l'esito offre «Annulla».

Il menu di una voce dell'albero, cartella, nota o allegato, è lo stesso dalla
sua riga e dalla voce intera: tasto destro, tasto Menu o Maiusc+F10 sulla voce
a fuoco. Da tastiera il fuoco va sulla prima voce del menu: per una cartella è
«Nuova nota qui», e Invio crea lì la nota. Solo il titolo del pannello e lo spazio sotto l'ultima voce aprono
il menu della radice, che crea nello spazio attivo.

## Trascinare

Dentro l'albero una nota, un file o una cartella lasciati su una cartella ci
entrano: è lo stesso spostamento del menu «Sposta in…», con i link riscritti
e l'annullamento. Lasciati fra due fratelli dello stesso tipo cambiano l'ordine
manuale. Una cartella non entra in sé stessa né in una sua figlia. Le voci
della scelta multipla (Ctrl-clic, Maiusc-clic) si trascinano insieme. Una
cartella chiusa sotto il cursore si apre dopo una breve sosta.

Ctrl-C (Cmd-C sul Mac) su una nota o un file, o «Copia» nel suo menu, ne
ricorda la copia, con le altre voci scelte se è fra loro; Ctrl-V su una cartella
o su una sua voce, o «Incolla» nel menu della cartella, la scrive lì. Niente si
scrive prima di incollare. La copia porta gli stessi byte (`note.duplicate` con
`folder`): in un'altra cartella tiene il nome dell'originale se è libero, nella
stessa diventa «Nota copia», e un nome preso non si sovrascrive. Le cartelle non
si copiano. Incollando, come con «Duplica», il testo appena scritto si salva
prima, così la copia lo contiene; un file che non si riesce a salvare non si
copia, e un avviso lo dice.

Una nota lasciata in un documento diventa un collegamento, un file un rimando
relativo al documento; più voci entrano nell'ordine dell'albero. Un
collegamento web del sistema (`.webloc`, `.url`) lasciato in una nota diventa
un link alla pagina col nome del file come testo; uno che non si legge, o con
uno schema diverso da `http`, `https` e `mailto`, entra come allegato.

Da e verso gli altri programmi:

- file e cartelle del sistema lasciati su una cartella dell'albero, o sul
  titolo del pannello per la radice, entrano nel vault con la loro struttura.
  Su una nota o su un file entrano nella sua cartella. La scrittura è «solo
  creazione»: un nome preso, anche soltanto per maiuscole, diventa il primo
  libero (`foto 1.png`, `Viaggio 1/`) e niente si sovrascrive. Un file oltre
  64 MiB, un nome inservibile o una scrittura rifiutata restano fuori e
  l'esito li elenca uno per uno col perché. Un file senza percorso su disco
  (da un altro programma o dalla rete) entra coi byte del rilascio:
  WebKitGTK ne rifiuta la voce del file system («Path does not exist»), e
  `readDropped` (`ui/vault-transfer.ts`) ripiega sul `File`. Ciò che non si
  legge per nessuna strada resta fuori con una frase che dice di trascinarlo
  dalla cartella del computer o di usare Importa ▸ File…. Se intanto si apre un
  altro vault non entra niente, e un avviso lo dice;
- «Importa file…» e «Importa una cartella…», nel menu di una cartella e del
  titolo, fanno lo stesso con il selettore del sistema, senza trascinare;
- una voce trascinata fuori offre il file vero sul disco: `text/uri-list` con
  l'URL `file://`, il path in `text/plain` e, per una voce sola, `DownloadURL`.
  Un file manager o un altro programma lo riceve da lì; Fub non ne fa una
  copia.

Perché la webview riceva i file rilasciati, la finestra Tauri ha
`dragDropEnabled: false`: con il valore predefinito il rilascio lo
intercetterebbe Tauri, e su Windows la pagina non lo vedrebbe.

## All'avvio

La finestra riapre le schede e la disposizione della volta precedente.
L'impostazione di vault `files.startup` può aprirci sopra la nota del giorno
(`daily`, col comando `note.daily`, senza chiedere giorno, cartella e modello),
una nota nuova (`new`) o una nota precisa (`note`, il percorso in
`files.startup-note`, con `.md` se manca l'estensione).
Una nota precisa che non c'è più si dice con un avviso e non apre una scheda
vuota. Cambiare vault riprende soltanto le sue schede.

Un avvio che con l'ultimo vault supera gli otto secondi si dice con un avviso:
quanto è durato e quale tratto è stato il più lungo (il caricamento della
pagina, l'avvio della shell o l'apertura del vault). «Copia i tempi» mette negli
appunti la durata di ogni tratto.

## Apri accanto

Dal menu di una nota o di un file nell'albero («Apri accanto») e dal lanciatore (`Ctrl+Invio`), `openDocumentAside` apre il file senza perdere quello in lettura: con un solo riquadro divide a destra (finché il tetto dei riquadri lo permette); con due o più riquadri apre nel riquadro diverso da quello a fuoco che ha avuto il fuoco più di recente (`pane-recency.ts`), e se il file è già in vista là gli dà solo il fuoco. I riquadri aperti si scambiano o si spostano sui quattro lati trascinando la testata (`.pane-head`, `pane-drag.ts`); `Esc` annulla il trascinamento.

## Approfondimenti

- [Vault e file](vault-and-files.md)
- [Ricerca, link e grafo](search-links-and-graph.md)
