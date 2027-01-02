# Il clipper del browser

> **Ambito:** come il clipper del browser consegna una cattura all'app, che
> cosa vale per ogni canale, i permessi dell'estensione, la chiave
> dell'assistente e la conversione della pagina in Markdown.
> **Fonti autorevoli:** `apps/clipper/src/` (`channel.js`, `capture.js`,
> `keystore.js`, `interpreter.js`, `convert.js`, `emphasis.js`), `crates/fub-host/src/automation.rs`
> e `automation/pairing.rs`, `crates/fub-host/src/capture.rs`,
> `crates/fub-host/src/uri_inbox.rs`, `crates/fub-cli/src/native_host.rs` e le
> prove in `apps/clipper/tests/`, `crates/fub-host/tests/uri_inbox.rs` e
> `crates/fub-cli/tests/clipper_native.rs`.

Il modello di fiducia generale è in
[Permessi e sicurezza](permissions-and-security.md#clipper-del-browser).

## Host nativo del clipper

Il clipper del browser consegna prima a `fub-clipper-host` (nome
`local.fub.clipper`), per messaggistica nativa: è il solo canale autenticato,
perché l'host accetta soltanto un'estensione abbinata con
`fub-cli pair pair --extension-id ID`. `fub://capture` e il file
`.fubcapture.json` sono il ripiego, senza autenticazione e con
un'approvazione per ogni cattura. Se il browser non scrive il file (scaricamento
annullato o vietato), il popup dice che la cattura non è salvata e propone di
copiarne il JSON.

Il browser trova l'host da un manifest dell'utente, mai di sistema.
`fub-cli native-install --extension-id ID` dice dove lo scriverebbe; con
`--yes` lo scrive in ogni browser installato, o in quelli dati con
`--browser`. Su Windows scrive anche la chiave di `HKEY_CURRENT_USER` che punta
al manifest. L'id decide la famiglia: le 32 lettere di un'estensione Chromium
danno `allowed_origins`, l'id di Firefox `allowed_extensions`, e un id della
famiglia sbagliata per il browser nominato è un errore d'uso. Un file con quel
nome che non è un manifest dell'host resta com'è; `--uninstall` toglie
soltanto ciò che l'host ha scritto. Quando l'invio ripiega, il popup scrive i
due comandi con l'id vero dell'estensione.

### La cartella dell'abbinamento

`fub-cli pair pair` può limitare l'estensione a un vault (`--vault`) e a
una cartella (`--folder`), con tutto ciò che contiene. Senza cartella
l'estensione scrive in tutto il vault; una cartella di soli spazi o barre non è
«senza cartella», e non permette niente.

Senza `--vault` il vault lo sceglie la richiesta, ma soltanto fra quelli che
Fub conosce già su questo computer: l'elenco dell'app, dove entra ogni vault
aperto, anche dalla sola riga di comando, e il vault di `FUB_VAULT`. Ogni altra
cartella, compresa una sottocartella di un vault, riceve la risposta di un vault
fuori dall'abbinamento (`needs_pairing`) prima che ci nasca qualcosa. L'host
legge l'elenco quando parte: un vault aperto dopo vale dalla connessione
successiva.

Nel file degli abbinamenti (`clipper-pairing.json`) ogni voce si giudica da
sola. Una chiave sconosciuta (`"Folder"`) o un `null` al posto del vault o della
cartella rendono illeggibile la voce, che non permette niente; le altre restano
valide. `fub-cli pair pairs` la mostra con il motivo (`invalid`) e
`fub-cli pair unpair` la toglie. Più voci della stessa estensione si sommano:
se ce n'è già una più larga, `pair pair` lo dice nella risposta (`warning`) con
il comando per toglierla, e non la toglie da sé.

Il limite si controlla sul documento che si scriverà davvero, non sui campi
della richiesta (`PairScope::admits`). L'host nativo passa le cartelle permesse
a `capture.apply` (parametro `folders`), che risolve la destinazione una volta
sola, la giudica e scrive proprio quella, tutto nello stesso turno di
scrittura. Vale quindi allo stesso modo per una nota nominata, per la nota
giornaliera, per la cartella predefinita delle note nuove e per gli allegati,
che si controllano a ogni messaggio (inizio, pezzi, chiusura).

Il nome giudicato è quello che finirà sul disco: per una nota o un allegato
nuovo senza spazi ai bordi di ogni parte e in forma Unicode NFC
(`new_doc_id`), per una nota che c'è già il nome che ha. Contano le maiuscole,
e conta il posto vero: un collegamento dentro la cartella che porta altrove è
fuori, comunque se ne scriva il nome.

Fuori dalla cartella la richiesta è rifiutata (`denied`) prima di scrivere
qualunque cosa. Il messaggio nomina la cartella permessa e non la nota, e la
risposta è la stessa che la nota ci sia o no; `needs_pairing` manca, perché
ripetere lo stesso abbinamento non cambierebbe niente. In pratica
un'estensione limitata a `Clips` non aggiunge alla nota giornaliera se questa
sta altrove, e una cattura senza cartella passa soltanto se le note nuove
nascono in `Clips`. Anche il template di una cattura, se `capture.apply` ne
riceve uno, deve stare nella cartella, con lo stesso rifiuto che ci sia o no.

Il limite è il nome della cartella, non la cartella di quel giorno. Se la si
toglie dopo l'abbinamento, la prima cattura la crea di nuovo; se al suo posto si
mette un collegamento, le catture vanno dove porta.

### Due catture insieme

Una cattura tiene il turno di scrittura del vault dalla nascita della nota al
testo, e se la nota è cambiata sotto di lei la rilegge e riprova, al più tre
volte; poi si rifiuta con un conflitto. Una cattura fallita rimette nel cestino
soltanto una nota nata da lei e rimasta come l'ha lasciata: lo deve provare il
registro del vault, scrittura per scrittura, e nel dubbio la nota resta. A una
nota che c'era già ridà le proprietà di prima, con la stessa prova.

Con l'app chiusa ogni cattura apre il vault per conto suo. Se lo tiene
un'altra, l'host nativo riprova per circa 5 secondi (`VAULT_WAIT`) e poi
risponde `conflict`; l'estensione non riprova da sé. La nota del giorno si
cerca anche sul disco, non soltanto nell'elenco del vault: chi cattura mentre
l'indice si sta ancora costruendo aggiunge alla nota che c'è.

## `fub://capture` e il file

Un `fub://capture` lo può aprire qualunque pagina web, con i parametri che
vuole. L'`origin` e il `timestamp_ms` della busta del clipper si controllano
(l'`origin` dev'essere `clipper-extension`) ma sono soltanto etichette: non
decidono niente e non provano chi ha mandato il collegamento. Per questo:

- una cattura chiede sempre conferma nella finestra principale, con il titolo,
  la nota che nascerà, l'inizio del testo, la fonte dichiarata e la frase che
  la provenienza non è verificata; `uri.allowed` non la può saltare (un
  `capture` scritto lì da una versione vecchia non vale), mentre può saltarla
  per una nota nuova, la giornaliera e la nota unica;
- le conferme arrivano una alla volta, nell'ordine della coda dell'host
  (`crates/fub-host/src/uri_inbox.rs`), che tiene al più 32 collegamenti e,
  fra questi, al più 4 catture: oltre si rifiutano e la finestra dice quanti;
- il `nonce` lega i tentativi di una stessa cattura: un collegamento con il
  `nonce` di una cattura già in coda non si accoda di nuovo, e quello di una
  cattura già scritta non si scrive più, nemmeno confermato (`uri.apply`
  risponde con un conflitto). L'host ricorda gli ultimi 256 `nonce` scritti
  finché l'app resta aperta; una scrittura fallita non consuma il suo.
  L'estensione tiene lo stesso `nonce` finché la cattura non cambia, e ne fa
  uno nuovo quando cambiano titolo, testo o destinazione.

Il clipper scrive i parametri con `encodeURIComponent`, perché l'host legge
la query di `fub://` con la sola decodifica percentuale e un `+` resta `+`.
Un test del clipper e uno dell'host leggono lo stesso URI
(`apps/clipper/tests/fixtures/capture-uri.txt`), così i due lati non si
separano.

### L'indirizzo di ritorno

Un `fub://capture` può nominare un indirizzo a cui tornare
(`success_callback`, `error_callback`). L'app li rifiuta tutti; `fub-cli`
accetta soltanto gli schemi permessi con `fub-cli callback allow`, e mai un
indirizzo che porta un segreto (`validate_callback`). Si guardano i **nomi** dei parametri, separati da `&` o `;`, nella
query e nel frammento, e negli stessi due posti di un indirizzo dato come
valore di un parametro, a un livello solo. Non contano maiuscole, `-`, `_`,
quadre, spazi ai bordi né la codifica percentuale ripetuta. L'elenco
(`SECRET_NAMES` in `crates/fub-host/src/automation/callback.rs`) ha i nomi di
token, chiavi, password, firme e credenziali; `session` da solo passa.

Non si guardano il percorso, i valori e i nomi che non dicono di essere un
segreto: è un argine contro l'errore, non una garanzia.

## Permessi dell'estensione

L'estensione non ha permessi di host all'installazione. Quelli che può
chiedere dopo, uno per uno dalle opzioni, per l'assistente e per le immagini
da scaricare, sono i siti `https` e il loopback `http` (`127.0.0.1`,
`localhost`), uguali nel manifest di Chromium (MV3) e in quello di Firefox
(MV2); mai `<all_urls>`. Il permesso del browser non basta: una richiesta a un
sito remoto parte soltanto se l'utente ha concesso quell'origine anche nelle opzioni
(`apps/clipper/src/interpreter.js`).

## La chiave dell'assistente

La chiave dell'assistente remoto, se l'utente la scrive nelle opzioni, passa
da `apps/clipper/src/keystore.js`. Di serie sta in `storage.session` (voce
`fub-ai-key`): resta nella memoria del browser, non tocca il disco, non è
visibile agli script di contenuto e sparisce alla chiusura del browser
(Chromium dalla 102, Firefox dalla 115 anche in MV2, Safari dalla 16.4). Solo
se l'utente accende «Ricorda la chiave su questo dispositivo» (spenta di
serie, preferenza `fub-ai-key-remember`) va in `storage.local`, nel profilo
del browser; la frase sotto la casella dice il rischio. Senza
`storage.session` il salvataggio di una chiave da non ricordare fallisce con
un messaggio: mai `storage.local` di nascosto. Una chiave che una versione
vecchia aveva messo in `storage.local` resta lì e la casella appare accesa.
Spostando la chiave da un'area all'altra si scrive prima la copia nuova e poi
si toglie la vecchia. «Dimentica la chiave» la toglie da tutte e due le aree.

Il campo è di tipo password, con un pulsante che la mostra o la nasconde, e
non viene mai riempito con la chiave salvata. Il popup la legge al momento di
«Chiedi», per quella sola richiesta, e non la tiene in memoria; non entra mai
in una pagina, in un indirizzo `fub://` o in una cattura. Il rischio che
resta: con «Ricorda» acceso, chi legge il profilo del browser con i diritti
dell'utente legge anche la chiave; in ogni caso un difetto che esegua codice
nella pagina delle opzioni o nel popup la può leggere mentre il browser è
aperto.

## Quale pagina e quale parte

Il popup ritaglia la scheda attiva. Una voce del menu della pagina lascia detto
che cosa prendere e da quale scheda: se il popup in quel momento non si apre, la
richiesta vale solo finché si torna su quella scheda, e aprirlo su un'altra la
scarta. Con «selezione» o «evidenziazioni» e niente da prendere si ritaglia
l'articolo intero, e le note di acquisizione lo dicono.

## Dalla pagina al Markdown

La conversione della pagina in Markdown (`apps/clipper/src/convert.js`, gemella
di `crates/fub-importers/src/html.rs`, che la usano anche gli importatori e il
salvataggio del visore) legge un `href` come lo legge il browser: senza
caratteri di controllo ai bordi, senza tab e a capo in mezzo. Lo schema si
giudica sull'indirizzo che il Markdown risolverà, con escape ed entità sciolti.
Con `javascript:`, `vbscript:` o `data:`, anche mascherati da un'entità
(`javascript&colon;`, `&#106;avascript:`) o da un escape (`javascript\:`), il
link cade e la sua etichetta resta testo, senza parentesi quadre. Gli altri
schemi e i percorsi relativi (`a&amp;b.html`) restano destinazioni, perché un
importatore porta i suoi (`evernote://`): la resa li filtra di nuovo. Le note di
conversione segnalano solo i link che hanno perso l'indirizzo. Anche il `src`
di un'immagine si legge come lo legge il browser. Un'entità che la pagina mostra
come testo (`&lt;b&gt;`) prende una barra (`\&lt;`), così nella nota si vede
uguale. Le entità con un nome (`&copy;`, `&egrave;`) diventano il loro
carattere: un file importato le può avere tutte, una pagina ritagliata arriva
con quelle che il browser scrive ancora.

Gli elementi `script`, `style`, `noscript`, `template`, `iframe`, `object` ed
`embed` vengono scartati con il loro contenuto e segnalati nelle note di
conversione. Un elemento senza chiusura o chiuso su sé stesso (come `embed`,
`<iframe .../>` o un blocco aperto che non si chiude più) non trascina via il
resto della pagina, e l'interno di `script` e `style` non viene mai letto come
tag fino alla chiusura corrispondente. Gli spazi fra le parole restano, e uno
spazio sul bordo di grassetto, corsivo, barrato o evidenziazione esce fuori dai
suoi segni. L'estensione del browser e l'importazione dell'app applicano le
stesse regole e condividono i casi di prova in
`apps/clipper/tests/fixtures/convert-parity.json`.

Una tabella diventa una tabella Markdown: la prima riga fa da testata, la
larghezza è quella della riga più lunga, un a capo dentro una cella diventa
`<br />` e una barra verticale si scrive `\|`. La didascalia va prima della
tabella. Una tabella che impagina (una cella sola, oppure titoli, blocchi di
codice, citazioni o altre tabelle dentro le celle) resta un seguito di
paragrafi. Il Markdown non unisce le celle: una che occupa più colonne o più
righe lascia vuoti gli altri suoi posti, così le vicine restano sotto la loro
testata. Il segno di citazione sta solo sulle righe citate, fino a sedici
livelli; due citazioni vicine restano due, e una che non si chiude comincia
comunque dove si apre. Una voce di elenco tiene il testo accanto al suo segno;
i paragrafi, le tabelle, il codice e le citazioni che contiene rientrano sotto
di lei. In un elenco di definizioni la definizione comincia con `: `. Le caselle
da spuntare, della pagina o di Evernote, diventano `- [ ]` e `- [x]`.

Un titolo sta su una riga, anche se la pagina lo divide in più blocchi. Un link
che contiene più blocchi si chiude e si riapre in ognuno, e uno aperto dentro
un altro chiude il primo, come nel browser. Spazi, virgolette e parentesi
angolari di un indirizzo diventano la loro codifica (`%20`). Grassetto, corsivo
e barrato valgono anche se li dice lo stile e non il tag, e un `<b>` che lo
stile riporta al peso normale non è grassetto. Il corsivo si scrive `_così_`, e
`*così*` quando tocca altre lettere della stessa parola. Un blocco di codice porta il
linguaggio della classe `language-…` o `lang-…`. Apici e pedici di un pezzo solo
diventano `^2^` e `~2~`. Una formula che tiene accanto il suo TeX (KaTeX,
Wikipedia, arXiv) diventa `$…$` o `$$…$$`, senza il doppione disegnato;
le altre restano testo. Un testo che a inizio riga aprirebbe un titolo, un
elenco, una citazione o una tabella, e quello che sembrerebbe un'evidenziazione,
un commento o una formula, prendono una barra: nella nota si leggono come nella
pagina.

Il corpo della cattura conserva il Markdown riga per riga (titoli, paragrafi,
elenchi e blocchi di codice), mentre l'estratto resta su una riga sola. Nei
blocchi di codice resta solo il testo, senza tag né segni di Markdown. Questa
regola vale nell'estensione; l'importatore gemello non la applica ancora. Se la
nota resa dal modello supera il limite di cattura di 1 MiB, il testo non viene
tagliato di nascosto: il popup avvisa e mostra l'acquisizione grezza, che
tronca oltre 1 MiB con un segnaposto visibile. Sulle pagine molto lunghe (oltre
4000 elementi o 2 MiB di HTML) viene catturata solo la prima parte, mantenendo
la formattazione, e il popup lo segnala nelle note di acquisizione. Lo stesso
vale per una selezione oltre 2 MiB di HTML o 200.000 caratteri, per più di 200
evidenziazioni o una oltre 20.000 caratteri, per un selettore che trova più di 50
elementi, e per un modello che ne elenca più di 50 o ne prende un testo oltre
20.000 caratteri.

Il modello scelto nel popup porta nei campi la sua destinazione (modo, cartella
e nota); un campo già scritto a mano resta com'è. Le immagini spuntate restano
spuntate quando si cambia il titolo, e cambiare la destinazione non ferma quelle
che si stanno scaricando.

Le evidenziazioni salvate si ritrovano nella pagina cercando il testo senza
badare a spazi e a capo; se lo stesso testo compare più di una volta non viene
segnato ma resta salvato.
