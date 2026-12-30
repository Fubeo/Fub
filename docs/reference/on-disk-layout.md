# Layout su disco

> **Ambito:** file scritti da Fub a livello macchina e dentro un vault.
> **Fonti autorevoli:** moduli proprietari, `SchemaVersion` e test degli schemi.

## Regola di lettura

Ogni voce è classificata come:

- **utente**: contenuto del vault;
- **autorevole**: stato non ricostruibile;
- **derivata**: cache ricostruibile;
- **diagnostica**: utile per supporto, non fonte del prodotto;
- **dipende dal plugin**: il proprietario dichiara autorità e migrazione.

Non classificare una directory intera per il solo nome.

## Configurazione della macchina

La cartella viene scelta in ordine:

1. `FUB_CONFIG_DIR`;
2. `fub-config/` accanto all'eseguibile se esiste `fub.portable`;
3. cartella dell'utente per il sistema (sul telefono, [quella privata dell'app](../architecture/phone-frame.md#il-lato-rust)).

| Percorso relativo | Classe | Schema | Contenuto |
|---|---|---:|---|
| `settings.json` | autorevole | 2 | impostazioni della macchina; se il file è un collegamento si sostituisce il file vero, il collegamento resta, e un disco pieno lascia il contenuto di prima |
| `vaults.json` | autorevole | 1 | vault recenti, preferiti, nome e icona; le scorciatoie di ogni vault già guardate, anche profilo per profilo |
| `view-state.json` | autorevole locale | 1 | stato delle view di questa macchina |
| `themes/<id>/manifest.json` | installato | manifest | identità e compatibilità del tema; `extends`, `fonts` e `icons` facoltativi |
| `themes/<id>/` | installato | per tema | fogli (`sheet-light.css`, `sheet-dark.css`), `skin.css` e asset; con `extends` i fogli sono facoltativi (vedi [Temi installati](permissions-and-security.md#temi-installati)) |
| `logs/fub.log` | diagnostica | n/a | log del processo, con i guasti della pagina non raccolti (target `fub.client`, impostazione `log.client-errors`) |
| `wasm-plugins/inventory.json` | autorevole | 1 | componenti installati e scelte della macchina |
| `wasm-plugins/components/<installation>-<sha256>.wasm` | installato | componente | eseguibile verificato |
| `installed-limited.json` | autorevole | n/a | avvio limitato dei componenti installati |
| `catalog-trust.json` | autorevole, dell'operatore | n/a | chiavi del catalogo firmato e generazione minima |
| `catalog-feed.json` | autorevole, dell'operatore | n/a | feed firmato del catalogo |
| `sync/vaults/<chiave>/` | autorevole locale | n/a | stato di sync di un vault |
| `services-token` | segreto | n/a | token dei servizi salvato da `fub-cli login` |
| `connectors/<connettore>.token` | segreto | n/a | token di Notion o Airtable salvato da `connector.token` |

Se la cartella di configurazione non è disponibile, l'host può lavorare in
memoria. Un file illeggibile non viene riscritto da uno stato vuoto.

Aprire un vault cambia i recenti di `vaults.json` subito in memoria; un thread
solo (`fub-registro-vault`) li scrive dopo sul disco, in ordine, perché il lock
del file compagno e i due `fsync` non tengano ferma l'apertura (UX-1800). Un
errore va nel log; `Host::close` aspetta le aperture ancora in coda.

Lo stato di sync è di un vault, non della macchina. La chiave viene dallo
SHA-256 della radice canonica del vault. La cartella tiene replica,
abbinamento, coda, cursore, conflitti e l'endpoint a cui la coppia è legata. Un
vault spostato riparte come replica nuova, e la cartella del percorso vecchio
non viene cancellata. I file di una versione precedente, scritti direttamente
in `sync/` e condivisi da tutti i vault, non vengono adottati né cancellati.

Un passaggio tiene il cursore (`cursor.json`) in memoria e lo scrive con una
rename atomica soltanto quando cambia: dopo gli ack del push, ogni 512 op
applicati e a fine pagina del pull, prima di uscire per un errore e alla fine.
Un passaggio senza cambiamenti non lo riscrive. Prima del primo op applicato
il pull scrive nel cursore `"pulling": true`, e lo toglie a pull finito; il
campo manca quando è falso. Dopo un crollo fra due scritture sul disco restano
file scaricati che il cursore non nomina: un passaggio che trova il segno fa
prima un pull da solo, che riceve di nuovo quegli op e li riconosce senza
riscriverli, e solo dopo il push, così non li rimanda al servizio come
modifiche locali. Un file cambiato davvero dopo il crollo diventa un conflitto,
con i byte scaricati nella copia accanto. Un passaggio di solo push non fa il
pull prima. Il servizio scarta un push ripetuto per `op_id`.

Un passaggio non apre i file fermi: un file si legge solo se l'impronta che
l'indice del workspace tiene per lui manca o non è quella sincronizzata.
L'indice la lega a misura, data, timbro di cambio e identità del file e la
ricontrolla alla scansione d'apertura, così un file cambiato ad app chiusa si
legge anche con la stessa misura e la data rimessa com'era. In un processo
aperto, un passaggio al giorno non si fida dell'indice e rilegge tutto, per un
evento del watcher perso.

Sync e pubblicazione leggono il token da `FUB_SERVICES_TOKEN_FILE`, poi da
`FUB_SERVICES_TOKEN`, poi da `services-token`. Il file vale soltanto se è
regolare, non è un collegamento e, su Unix, è leggibile dal solo proprietario,
come lo scrive `login`.

I connettori Notion e Airtable leggono il token, quando il job d'import parte,
da `options.token_env` se la richiesta nomina una variabile, altrimenti da
`connectors/<connettore>.token`. Il file segue le stesse regole di
`services-token`; `connector.token` lo scrive già del solo proprietario e con
una rename, e un token vuoto lo toglie. Il token non entra mai nella richiesta
d'import, nel payload del job o nel manifesto di staging.

La cornice della shell (rail con ordine e icone nascoste, pannelli laterali
affiancati, stato e strumenti del riquadro, cornice della finestra) sta in
`settings.json` come impostazioni `chrome.*`. Le chiavi `localStorage` di prima
(`fub.shell.rail.v1`, `fub.layout.sidebar`, `fub.layout.inspector`) si adottano
una volta, solo se l'impostazione è ancora al default, e si cancellano dopo
una scrittura riuscita.

## Componenti WASM installati

`fub_wasm_host::installed::InstalledPluginStore` riceve esplicitamente la
configurazione scelta dall'host nativo. Dopo `open`, usa la capability della
directory e non deduce percorsi dal manifest o dai dati del vault.

L'inventario schema 1 conserva `next_installation` e `plugins`. Ogni record
ha identità monotona, manifest, digest SHA-256, `enabled` e `consent`.
Contatore e identità attraversano JSON come stringhe decimali. Il consenso
può essere `undecided`, `denied` o `granted` e riguarda gli esatti byte
installati; non concede capability. La fiducia resta `Trust::Community`.

Il blob identificato dal contenuto viene pubblicato prima dell'inventario, che
usa una compare-and-swap (CAS) cooperativa. File `.part` e blob non referenziati
sono invisibili allo store. Un errore nella pubblicazione lascia intatto
l'inventario precedente; un file corrotto, illeggibile o con schema futuro non
viene reinterpretato come vuoto. Il load ricontrolla il digest senza eseguire
il guest; una validazione attiva esplicita ricontrolla anche il manifest sugli
esatti byte. Un id duplicato, anche con versione diversa, richiede una scelta
esplicita.

La rimozione ritira il record prima del cleanup del blob. Un cleanup fallito è
riportato nell'esito e può lasciare un orfano invisibile. La reinstallazione ha
nuova identità e nessun consenso ereditato. Il chiamante deve completare il
teardown prima di rimuovere: lo store non possiede le istanze e non monta in
automatico. `InstalledPluginStore` non salva né scopre componenti installati in
`.fub/plugins/<id>/` e non cancella quella directory.

Il bootstrap desktop usa la stessa configurazione di log e host. Prima di
leggere o istanziare un componente seleziona soltanto i record enabled con
consenso `granted`; al riavvio rilegge queste scelte. Le cinque porte IPC
desktop delegano a `InstalledPluginManager`, che persiste le decisioni e
riconcilia i vault aperti. La decisione persistente è nell'
[ADR 0200](../decisions/0200-inventario-componenti-installati.md).

`installed-limited.json` sceglie l'avvio limitato dei componenti installati:
`{"enabled": true, "reason": "…"}`, al massimo 4 KiB, campi sconosciuti
rifiutati. La scelta vale per l'apertura e non tocca `enabled` né il consenso
dell'inventario. Un file assente vale avvio normale; un file presente ma
illeggibile avvia in modo limitato e ne dice il motivo.

`catalog-trust.json` e `catalog-feed.json` li prepara chi amministra la
macchina. Fub li legge soltanto quando un comando del catalogo li chiede, mai
all'avvio né dalla rete, e nessun argomento IPC ne nomina un altro. Il primo,
al massimo 64 KiB e con i campi sconosciuti rifiutati, tiene `keys` (id della
chiave di firma → chiave pubblica) e `min_generation`, la generazione minima
del feed come stringa decimale; senza il file o senza chiavi il catalogo
risponde `Unserved`. Il secondo, al massimo 4 MiB, è il feed firmato. Un file
illeggibile è un errore, non un catalogo vuoto. L'artefatto scelto per
un'installazione dal catalogo si legge come la sorgente di un'installazione
diretta: file regolare, nessun collegamento simbolico, al massimo 64 MiB.

## Configurazione dell'app mobile

Sul mobile la cartella dati dell'app tiene `mobile-storage.json` (autorevole,
schema 1, al massimo 128 KiB, campi sconosciuti rifiutati): la scelta fra vault
privato e cartella condivisa e il permesso sulla cartella dato dal sistema
(URI dell'albero su Android, bookmark security-scoped su iOS). Ogni scrittura
porta la `revision` letta, e una revisione diversa è `Conflict`; il file si
sostituisce con una rinomina atomica. Uno schema diverso da 1 è rifiutato e il
file non viene riscritto. Un permesso non più persistito chiede un nuovo
consenso e non ripiega mai sul vault privato.

## Radice del vault

| Percorso | Classe | Contenuto |
|---|---|---|
| `**/*.md` e altri formati registrati | utente | documenti |
| `X/_index.<ext>` | utente | pagina della cartella `X` ([0229](../decisions/0229-pagina-della-cartella.md)) |
| allegati e file sconosciuti | utente | contenuto da preservare |
| `.trash/` | utente | file cestinati |
| `.fub/` | servizio | stato, cache e storage namespaced; come `.trash/` si riconosce con ogni maiuscola: su macOS e Windows `.FUB/` è la stessa cartella |

Un file sconosciuto esiste anche se nessun provider lo riconosce. Non viene
eliminato né escluso da un backup senza una scelta esplicita.

I file `.<nome>.lock` sono i compagni del protocollo di coordinamento dello
storage, anche quando si trovano nella radice o nel cestino. Non sono contenuto
utente né voci del cestino. Esistono solo mentre un'operazione li tiene: chi li
tiene li toglie al rilascio, e quelli rimasti dopo un'uscita forzata o da una
versione precedente di Fub, vuoti e non tenuti da nessuno, li tolgono
l'apertura del vault e lo svuotamento del cestino. L'apertura li cerca anche
in `.fub/`, senza trattarla come contenuto; nello spazio di un plugin
(`.fub/plugins/<id>/`) guarda solo `doc/` e `doc~trash/`, perché il resto può
essere la cartella di un motore nativo con lock propri: `.tantivy-writer.lock`
e `.tantivy-meta.lock` dell'indice di ricerca restano, stabili per
costruzione. La forma riservata riguarda i file: `Cargo.lock`, i contenuti di
directory con nomi simili e un `.<nome>.lock` non vuoto restano dati
dell'utente. Se il nome del lock passerebbe 255 byte, `<nome>` è `<inizio>~<impronta>`.

## Stato del vault

| Percorso | Classe | Schema | Proprietario |
|---|---|---:|---|
| `.fub/settings.json` | autorevole | 1 | kernel/host impostazioni |
| `.fub/workspace.json` | autorevole | 1 | organizzazione; un'icona (`icons`) è un'emoji o `fub:<nome>`, una figura della shell (in lettura anche il nome nudo), e una versione di prima ne mostra il testo |
| `.fub/journal.jsonl` | autorevole operativo | 1 | registro mutazioni |
| `.fub/mounts.json` | autorevole | 1 | kernel/host mount esterni espliciti |
| `.fub/drafts/` | autorevole | 1 | bozze non consolidate; un path che codificato passerebbe 255 byte ha per nome `<inizio>~<impronta>`, e il documento lo dice il record |
| `.fub/rename-recovery/*.json` | autorevole operativo | 1 | kernel/host rinomina |
| `.fub/data/entries.json` | derivata | 5 | anagrafe dei file |
| `.fub/data/trash/*.json` | sidecar | 1 | provenienza del cestino; un nome che passerebbe 255 byte è `<inizio>~<impronta>` |
| `.fub/plugins/<id>/` | per-plugin | proprio | storage persistente namespaced |
| `.fub/plugins/fub.commands/archive-recovery.json` | autorevole operativo | 1 | `fub.commands` |
| `.fub/plugins/fub.draw/profili/*.json`, `.fub/plugins/fub.draw/predefinito.json`, `.fub/plugins/fub.draw/doc/*/profilo-pdf.json`, `.fub/plugins/fub.draw/doc/*/esportazione-pdf.json` | autorevole | 1 | profili, predefiniti (del vault e per tipo) e memoria per nota dell'esportazione in PDF ([il formato](pdf-export-format.md)) |
| `.fub/data/plugins/fub.linkcard/cards/*.json`, `.fub/data/plugins/fub.craft/previews/*.json` | derivata | 1 | schede dei collegamenti (`fub.linkcard`), anteprime dei file Craft (`fub.craft`) |
| `.fub/data/plugins/fub.tasks/reminders.json` | derivata | 1 | promemoria per nota con la revisione del sorgente (`fub.tasks`, [sotto](#promemoria)) |

`properties.types` è un valore autorevole dentro `.fub/settings.json`. Il valore
ha uno schema JSON suo, [`{ "version": 1, "types": … }`](property-types.md): separa la
dichiarazione per nome dai valori, che restano nel frontmatter, e dagli indici,
che sono ricostruibili. Una versione futura o un valore illeggibile non viene
riscritto durante la lettura; finché non è compreso, il kernel usa
l'interpretazione convenzionale e l'editor rifiuta di sovrascriverlo.
Gli intent di rinomina hanno un nome deterministico derivato da sorgente,
destinazione e revisione della preimmagine. Lo schema 1 conserva stato
(`active` o `cancelled`), path, preimmagine e riscritture dei backlink con la
revisione risultante attesa. L'intent viene pubblicato prima di spostare
side-data o file. Alla riapertura, dopo l'indicizzazione completa, l'host guarda
sotto quale dei due nomi sta il file, anche se cambiato: alla sorgente riprende
in avanti, alla destinazione completa le riscritture, `cancelled` torna
indietro. Un backlink cambiato nel frattempo resta com'è, con una riga nel
registro; senza più nessuno dei due file l'intent si toglie, con tutti e due
resta un conflitto senza sovrascrittura. Un record corrotto o con schema futuro resta sul disco e viene
segnalato senza impedire il recupero degli altri record validi.

`archive-recovery.json` conserva l'intero batch di `vault.archive`: ogni voce
ha sorgente, destinazione, preimmagine e stato `pending`, `done` o `conflict`.
Il comando valida tutte le preimmagini e le destinazioni prima della prima
mutazione, quindi pubblica il record. Dopo ogni rinomina ne aggiorna lo stato;
alla riapertura riconcilia anche il caso in cui il file sia stato spostato ma
lo stato non sia ancora stato scritto. Quando una rinomina del batch riscrive i
link di una voce ancora `pending`, che fino a quel momento combaciava con la
sua preimmagine, il record prende la preimmagine nuova insieme allo stato; una
voce cambiata da altri resta un `conflict`. Un'interruzione fra la rinomina e
quella scrittura può lasciare un `conflict` di troppo, che non sposta né
sovrascrive niente. Il record terminale viene rimosso. I file compagni `*.lock`
dello storage non sono intent, e la scansione li ignora.

`mounts.json` è un oggetto JSON con `schema: 1` e `mounts`: ogni voce
contiene `mount` (`name`, `target` assoluto, `namespace`) e `identity`
(`volume`, `file`). `target` è il path reale, risolto una volta alla
registrazione: senza collegamenti negli antenati, nella forma di
`canonicalize` (su Windows quella estesa `\\?\`). Il namespace è l'identità
stabile di routing; non è un `DocId` del vault. L'assenza del file significa
nessun mount. Uno schema futuro, un file corrotto o duplicati strutturali
vengono rifiutati, non reinterpretati come registro vuoto né sovrascritti. Una
singola destinazione assente, sostituita o non più verificabile resta invece
configurata ma inattiva: il vault apre, pubblica una diagnostica e non espone
quella rotta; `mount.remove` continua a poterla eliminare. Unmount modifica solo
il registro, mai i byte nella cartella esterna. Gli aggiornamenti fondono una
singola aggiunta/rimozione sotto il lock atomico dello storage; l'aggiunta
rivalida identità e componenti senza symlink prima e dopo il commit e annulla la
voce se la seconda verifica fallisce. I contenuti esterni non sono nello
snapshot globale del vault: il backup conserva il riferimento.

## Storage dei plugin

Lo storage persistente usa una radice per id, e il nome esatto delle chiavi lì
sotto appartiene al plugin. Gli esempi mostrano perché si classifica per proprietario:

### Ricerca

L'indice Tantivy di `fub.search` è derivato. Una versione incompatibile può
essere eliminata e ricostruita dai documenti.

Aggiunte e cancellazioni aspettano in una coda e partono insieme verso Tantivy
al commit: al `flush`, alla chiusura o alla prima query con scritture in
sospeso, oppure prima se la coda passa 4 MB di testo (#522). Così un commit
scrive un segmento solo invece di uno per worker. Le cancellazioni passano
dalla stessa coda: gli opstamp seguono l'ordine di arrivo, e una cancellazione
arrivata dopo un'aggiunta la colpisce. Ciò che è in coda non è durevole: se
l'app muore prima del commit, alla riapertura quei documenti si rileggono.

Il manifest accanto all'indice tiene l'impronta di ogni documento. Se manca o è
di un altro indice, i documenti si rileggono e quelli cancellati ad app chiusa si
cercano nell'indice stesso; finché non è fatto, lo dichiara in `unaccounted`.

### Promemoria

`fub.tasks` scrive in `.fub/data/plugins/fub.tasks/reminders.json` i
promemoria che ha ricavato da ogni nota, con la revisione del sorgente da cui
li ha ricavati: è ciò che gli permette di dire «questa nota ce l'ho» alla
riapertura senza rileggerla ([la riapertura tiepida](../architecture/plugin-runtime.md#la-riapertura-tiepida)).
Il file è una cache (`HostApi::cache_write`): sta fuori dal backup e dallo
spazio dati del plugin, e perderlo costa solo una rilettura.

Porta la versione di schema (`schema`, 1) e la versione della **regola di
lettura** (`rule`, 1). La regola si alza a mano quando cambia ciò che il
modulo ricava da una nota (sintassi, ora, testo, titolo); un test lega la
versione a un'impronta di ciò che si ricava da un corpus fisso, quindi una
lettura cambiata senza alzare la regola fa fallire la CI. La versione di Fub
non c'entra: un rilascio che non tocca la lettura non costa una rilettura di
tutto il vault, e uno che la tocca la paga anche fra due build della stessa
versione. Nella chiave non c'è la configurazione: le opzioni del parser sono
fisse, e le regole di sintassi montate non si vedono in modo affidabile da un
indice (lo stesso limite dell'anagrafe e del manifesto della ricerca).

Un file illeggibile, di un altro schema o di un'altra regola si butta senza
errore, e l'indice rilegge ogni nota. Una nota presa a sessione aperta senza
una revisione dichiarata non si scrive, quindi si rilegge alla prossima
apertura. Si scrive al flush e alla chiusura, solo se qualcosa è cambiato, in
modo atomico (file temporaneo e rinomina). Un vault vuoto non ha il file. Se
la scrittura fallisce (un vault in sola lettura, un disco pieno) il flush non
dà errore: un avviso nel log, nessun altro tentativo nella sessione, e alla
prossima apertura si rilegge.

### Versioning

`fub.versioning` tiene sotto `.fub/plugins/fub.versioning/` un indice
ricostruibile (`versions.json`, schema 2) e, per ogni documento, una cartella
con il `meta.json` autorevole (proprietario, schema, testa corrente `head`, e
per ogni versione dimensione, impronta, genitore `parent`, bilancio parole
`delta` e nota facoltativa) e i blob delle versioni. Schema, potatura, testi
conservati (`version.keep`), rinomine, ripristino e recupero sono in
[versioning-store.md](versioning-store.md).

### Importer

`fub.importers` tiene, per ogni job di import che ha cominciato a scrivere:

```text
.fub/plugins/fub.importers/imports/
├── commit/<job>.json              journal con la preimmagine di ogni bersaglio
├── commit-receipts/<job>.json     lo stesso journal, a import committato
├── preimages/<job>/<n>            i byte di ogni bersaglio che esisteva
└── receipts/<job>/<impronta>.json ricevuta di un bersaglio scritto
```

Il journal è scritto prima dell'apply e nomina ogni bersaglio che il piano crea o
sostituisce (schema 1). Prima di ogni scrittura l'importer lascia una ricevuta
con l'impronta dei byte che sta per scrivere (`intends`), e a scrittura riuscita
la completa con la revisione di quei byte, non con una riletta dal disco; il
commit le raccoglie nel journal e le toglie quando chiude. Le ricevute rimaste da
un giro precedente dello stesso job si tolgono prima di salvare il journal nuovo,
e se non si riesce l'import non comincia. Un import committato si prova solo col
suo journal: una ricevuta sciolta trovata dopo non conta. Un importer che non
lascia ricevute (un componente di terzi) è ammesso: i suoi bersagli si provano
con ciò che il suo rapporto dichiara scritto e con l'impronta riletta subito
dopo l'apply. Se la ricevuta non si salva prima della scrittura, la nota non si
scrive, l'import si ferma e torna indietro.

Una nota scritta fuori dal piano entra nel journal dalla sua ricevuta (anche
dopo una chiusura improvvisa) o dal rapporto, e il rollback toglie anche quella.
Se c'è solo l'impronta di ciò che si stava per scrivere, la nota si toglie quando
ha ancora quei byte; se non c'è non resta niente da fare, e se ne ha altri il
rollback si ferma e la nomina. Fuori dal piano un importer crea soltanto: una
nota che il preflight non ha visto non ha preimmagine, quindi non si sostituisce.

Il journal sta in 16 MiB, sedici volte il piano (1 MiB): un piano accettato ci
sta sempre, col rapporto. Il controllo si fa anche prima della prima scrittura.
Del rapporto si registrano le righe dell'apply solo se non sono più di quelle
dell'anteprima. Una versione di Fub che ammetteva 1 MiB rifiuta un journal più
grande, e quell'import non si può annullare da lì.

Il rollback riporta indietro soltanto ciò che l'import può provare scritto da
sé: un bersaglio la cui revisione attuale è quella della ricevuta (o, senza
ricevuta, quella dell'impronta del dopo). La scrittura che lo ripristina e il
cestinamento di una nota creata sono condizionati a quella stessa revisione: se
un altro scrittore è intervenuto, l'host risponde con un conflitto e la sua
modifica resta. Un bersaglio che non è com'era e che nessuna prova attribuisce
all'import — per esempio uno creato da un altro scrittore dopo il preflight, o
uno scritto da un import interrotto senza ricevuta — ferma il rollback con un
conflitto **prima** di cambiare qualsiasi altro bersaglio, e journal e
preimmagini restano. Anche la sostituzione dell'apply è condizionata: un
bersaglio che l'importer sostituisce si scrive solo se ha ancora la revisione
vista dal preflight.

Un journal scritto da una versione precedente non ha ricevute e, se è
interrotto, non ha nemmeno l'impronta del dopo: i suoi bersagli diversi dalla
preimmagine sono ambigui e il rollback si ferma sul primo.

Il rollback è tutto o niente: li controlla **tutti** prima di cambiarne uno, perché
un rollback a metà lascerebbe un import riportato indietro in parte. Un
conflitto lascia journal e preimmagini, e ci sono due strade: sistemare a mano
il bersaglio ambiguo e rilanciare `import.rollback`, oppure tenere il vault
com'è con `import.abandon`, che toglie journal, ricevute e preimmagini del job
senza toccare nessun bersaglio (il job torna `staged`, e un commit nuovo
ricalcola il piano sul vault di adesso). Si abbandona anche un journal che non
si legge più (schema sconosciuto, JSON rotto), che il rollback non userebbe. Un
import già committato non si abbandona: il suo journal è ciò che rende
possibile il rollback.

Quindi `.fub/plugins/` non è né tutta cache né tutto dato autorevole.

## Cestino

Quando Fub cestina `Appunti/Nota.md`:

```text
.trash/Nota.md
.fub/data/trash/Nota.md.json
.fub/data/plugins/<plugin>/doc~trash/<voce codificata>/<nome>
```

Il sidecar conserva provenienza e timbro. Se manca o non corrisponde, il file
resta ripristinabile con il fallback sicuro previsto; il contenuto non viene
scartato. La provenienza di una voce senza sidecar è soltanto il nome: la
raccolta degli spazi per-documento conserva quelli di ogni documento che si
chiama così, in qualunque cartella. Per una voce che il nome da solo non riporta
al suo path, cioè una nota di una cartella, la cestinatura non avviene senza
sidecar.

Lo stato per-documento di una nota cestinata non resta sotto il suo path, che
torna libero: la cestinatura sposta `doc/<path>/` in `doc~trash/<voce>/`, dove
`<voce>` è l'id della voce del cestino, codificato come ogni documento. Il
ripristino lo riporta sotto il path d'arrivo. `doc~trash` sta accanto a `doc`,
non dentro: una copia di Fub che non lo conosce non lo raccoglie né lo migra, e
nessun plugin lo scrive. Il nome è riservato davvero: un plugin che lo nomina in
`data_read`, `data_write` o `data_remove` riceve `PermissionDenied`, e
`data_list` non lo elenca. La raccolta lo toglie per le voci che non sono più nel
cestino.

Una riga di `entries.json` senza `fingerprint` dice che la nota c'era e non che cosa
conteneva: la sua data non era ancora passata quando Fub l'ha guardata, e la
prossima apertura rilegge il file.

Una riga di `entries.json` può nominare un file che non c'è più: resta finché non
si sa se la nota è stata cancellata o rinominata. Il suo campo facoltativo
`rejoin` dice chi potrebbe essere: `names` (al più 32 nomi), `certain` (la
rinomina è riconosciuta e i dati sono ancora da spostare), `more` (i nomi erano
di più). Sulla riga di un file che c'è, `rejoin.appeared` (`size`, `mtime`) dice
che è comparso e che nessuna apertura finita l'ha ancora confrontato con le note
sparite. `rejoin.unread` (`size`, `mtime`, `identity` se si sa) è un altro file,
mai letto, trovato alla chiusura sotto il nome della nota: `identity` della riga
resta quella del file da cui viene l'impronta, e finché ci sono tutti e due la
nota non si accoppia con nessuno. `rejoin.occupied` dice che uno dei nomi
possibili era di un'altra nota: anche se resta il solo, non basta ad
accoppiarla. Lo schema non cambia: una tabella senza il campo si legge come prima, e
una copia di Fub più vecchia lo ignora e lo toglie alla scrittura successiva,
con le righe dei file che non ci sono più.

La tabella intera si scrive a fine apertura e alla chiusura, ma una rinomina
aggiunge subito in coda, a dati spostati, due righe: `upsert` del nome nuovo,
senza `metadata` né `change_stamp`, e `remove` del vecchio (o `upsert`, se lì è
rimasto qualcosa). Così un processo morto prima della scrittura intera non fa
spostare i dati due volte. Una coda troncata si ferma all'ultima riga intera. Se
l'aggiunta non riesce, le righe partono con la prossima. Sono le stesse
operazioni del salvataggio a differenze: una copia di Fub più vecchia le legge,
e per le rinomine fatte da lei torna a ricordare i nomi solo alla scrittura
intera. L'aggiunta non aspetta il disco: dopo un'interruzione di corrente la
riga può mancare, e i dati di una rinomina in fila possono finire in uno spazio
`~displaced`, mai cancellati.

Finché un'apertura non ha finito il confronto, un file cambiato ad app chiusa
tiene la riga di prima, se quel giorno è sparita qualche nota: dice di chi sono i
dati sotto quel nome.

Il sidecar ha un campo facoltativo `parked` con l'organizzazione della nota
(`icon`, `pinned_at`, `ordered_at`, tutti facoltativi). Non cambia la versione
dello schema: la sua presenza, anche vuota, dice che la voce è stata
cestinata con lo stato parcheggiato, e un sidecar senza `parked` è una voce di
una versione precedente, o una i cui dati non si sono lasciati spostare tutti: il
suo stato sta ancora sotto il path d'origine. Una
copia di Fub più vecchia ignora il campo: ripristinando una voce nuova lascia lo
stato parcheggiato (che la raccolta toglie poi, perché la voce non c'è più) e
non riporta l'organizzazione.

Il comando esplicito `trash.os` (`doc` obbligatorio) tenta invece il cestino
del sistema. Su Linux usa la directory Trash freedesktop sotto
`$XDG_DATA_HOME` oppure `$HOME/.local/share`; non crea una voce `.trash/`
nel vault quando il trasferimento OS riesce. L'esito del comando distingue
`os` da `internal_fallback` e, in quest'ultimo caso, specifica
`unsupported` o `unavailable`. Un backend non disponibile o un ambiente XDG
non valido lascia il file intatto per il percorso normale: `.trash/`, sidecar,
registro, indici ed eventi restano quelli della cancellazione interna. Su
Windows e macOS usano il fallback perché il backend OS segnala non supportato.
Il registro marca il trasferimento OS come non annullabile dai
comandi interni: il recupero avviene dal cestino del sistema.

Anche per il cestino del sistema il path torna libero, ma nessuna voce del
vault porta la nota indietro: ciò che il sistema ripristina è un file nuovo, che
non eredita niente. Lo spazio per-documento dei plugin passa quindi di lato
sotto `doc~trash/os-trash-<impronta della destinazione>/`, che nessuna voce del
cestino del vault tiene, e la prima raccolta lo toglie; l'organizzazione
(icona, appuntata, posto nell'ordine) si dimentica. Se una delle due mosse non
riesce lo stato resta sotto il path e se ne dà notizia.

## Versioni di schema

Una versione futura viene rifiutata quando interpretarla potrebbe perdere dati.

| Famiglia | Su incompatibilità |
|---|---|
| anagrafe e indice | elimina e ricostruisci |
| impostazioni, organizzazione, bozze | migra o rifiuta |
| versioni | migra o rifiuta gli snapshot; ricostruisci soltanto l'indice |
| sidecar del cestino | usa il fallback definito |
| diagnostica | rigenera |
| storage di terzi | applica la policy del plugin |

Una bozza di schema futuro o non interpretabile non si offre al recupero e non
si perde: lo scarto dopo un salvataggio la lascia dov'è, e una nuova bozza dello
stesso documento la sposta prima in `<stelo>~recovery.<estensione>` a byte intatti.
Il record di una bozza (schema 1: `v`, `doc`, `at`, `base`, `text`) può portare
anche `saving` (la revisione del salvataggio in volo quando è stata scritta):
è un'aggiunta allo schema 1, scritta solo quando c'è; un record senza si legge
come prima, e un Fub che non la conosce la ignora e usa `base`.
Una bozza di videoscrittura con dati opachi di schema non letto
([`opaque_schema`](ipc-contract.md#documenti-di-videoscrittura)) non si salva
(`host.rich.opaque_schema`) e resta dov'è.

## Scrittura

I file autorevoli seguono: scrittura temporanea, flush quando richiesto dal
formato, sostituzione atomica, lock di macchina quando più processi competono e
nessuna riscrittura se il file di partenza non è stato letto in modo affidabile.

## Scrittore del vault

Un vault ha un solo processo scrittore alla volta. Il lock è un file fratello
della radice, `<cartella madre>/.<nome del vault>.writer.lock`, preso con un
`flock` esclusivo non bloccante (`LockFileEx` su Windows). Lo prende
`Host::open` prima della recovery degli snapshot e del mount, e lo rilascia la
chiusura della sessione dopo il teardown. App, CLI e host nativo del clipper non
ne prendono uno proprio: passano tutti dall'host.

Il file sta fuori dal vault perché l'applicazione di uno snapshot sostituisce la
radice con una rename e l'azzeramento della demo la cancella: un lock interno
cambierebbe inode e un secondo processo otterrebbe un lock diverso. Il file non
si rimuove mai. Un secondo processo riceve `Conflict` con la chiave
`host.vault.writer_busy`; la CLI la riporta come `busy` (exit code 5). L'app
desktop riprova prima per 90 s: chi lo tiene è quasi sempre un'istanza che
finisce di chiudersi (una viva avrebbe preso il nuovo avvio). Dentro
lo stesso host il lease è condiviso: riaprire un vault già aperto, o aprirlo in
due chiamate concorrenti, non si esclude da solo. Snapshot e azzeramento della
demo tengono il lease dalla chiusura alla riapertura.

Se accanto alla radice non si può scrivere (cartella madre in sola lettura, o
vault nella radice di un disco) il vault si apre lo stesso: vale il lock fratello
che c'è già, preso in sola lettura, oppure `.fub/writer.lock` dentro il vault. Lì
la radice non si può rinominare, quindi l'inode non cambia. Chi tiene uno dei due
file controlla anche l'altro, e lo scrittore resta uno. Uno dei due che esiste
ma non si lascia aprire ferma l'apertura, anche quello interno quando si tiene il
fratello: non si saprebbe se un altro processo scrive. `.fub/writer.lock` è un file
vuoto senza versione: non è contenuto, e gli snapshot lo escludono. Uno snapshot
su questo vault non si può applicare, e un record di ripristino rimasto accanto
alla radice ferma l'apertura finché la cartella madre non torna scrivibile.

Con il vault aperto nell'app desktop, la CLI e l'host nativo del clipper non
trovano soltanto `busy`: chiedono all'app per il canale di controllo, e l'app
scrive con le sue sessioni. L'indirizzo e il token del canale stanno in
`control.endpoint`, nella cartella di configurazione, del solo proprietario;
l'app lo scrive all'avvio e lo toglie all'uscita. `--standalone` non passa
dall'app. Le regole sono in
[Permessi e sicurezza](permissions-and-security.md#canale-di-controllo).

## Snapshot globale offline

Il contenitore di uno snapshot dell'intero vault, il suo manifest, la recovery e i
comandi che lo creano e lo applicano sono in
[vault-snapshot.md](vault-snapshot.md).
