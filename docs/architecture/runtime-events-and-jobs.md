# Runtime, eventi e job

> **Domanda:** come attraversano Fub operazioni brevi, eventi e lavoro lungo
> senza rientranza o lock prolungati?
> **Fonti autorevoli:** `crates/fub-kernel/src/bus.rs`,
> `crates/fub-kernel/src/index/mod.rs`,
> `crates/fub-kernel/src/workspace/removal.rs`,
> `crates/fub-host/src/jobs.rs`, `crates/fub-host/src/session.rs`,
> `crates/fub-host/src/custody.rs`, `crates/fub-host/src/waits.rs`.

## Tre forme di lavoro

| Forma | Uso |
|---|---|
| chiamata breve | lettura, query o comando sincrono e limitato |
| evento | fatto già accaduto, consegnato in coda |
| job | lavoro lungo con progresso, cancellazione e stato |

Una funzione sincrona non diventa un job soltanto perché attraversa IPC. Un
lavoro potenzialmente lungo non deve bloccare il thread che custodisce il
workspace.

## Eventi

Gli eventi descrivono:

- origine e attore;
- soggetto;
- tipo di cambiamento;
- severità o avviso;
- lotto, quando più fatti appartengono alla stessa operazione.

La consegna è accodata. Un handler non viene chiamato mentre il kernel mantiene
un prestito esclusivo o sta ancora mutando lo stesso registro.

Un plugin di terze parti racconta soltanto i fatti suoi: un `custom` nel
proprio spazio di nomi, un `trouble` e un `view-invalidated`. Gli altri eventi
(documenti, voci, job, impostazioni, apertura e chiusura, lotti, sveglie) li
emette chi li ha fatti accadere. Se un plugin li emette, non arrivano a
nessuno, e il rifiuto diventa un `trouble` che nomina il plugin. Un
plugin `Core` parla con la voce del kernel. La regola vive in `KernelHost::emit`,
che vede ogni emissione, nativa o WASM.

```mermaid
sequenceDiagram
    participant OP as Operazione
    participant K as Kernel
    participant Q as Coda eventi
    participant H as Handler
    participant UI as Shell

    OP->>K: modifica
    K->>K: aggiorna stato
    K->>Q: accoda evento
    K-->>OP: esito
    Q->>H: consegna successiva
    H-->>Q: risultato
    Q->>UI: evento serializzato
```

### Di quale vault è un evento

L'host tiene una sessione per vault aperto, con il suo bus e il suo ponte verso
l'uscita (`bridge::spawn`); l'uscita verso la shell è una. Il ponte conosce la
radice della sua sessione e la passa a `EventSink::emit` con ogni notice;
l'app la manda alla shell nel campo `vault`
([contratto IPC](../reference/ipc-contract.md#eventi)).

La shell mostra un vault alla volta. Aperture, chiusure e demo sono in una fila
(`vault-queue.ts`): vale l'ultima scelta, che aspetta quella in corso 10 secondi
al massimo. Un'apertura fallita lascia il vault di prima. Cambiando vault:

1. scrive ciò che è in sospeso nel vault che lascia, prima e dopo
   `open_vault` del nuovo (ogni sessione scrive nel vault in cui è nata);
2. chiude le sessioni dei documenti del vault lasciato;
3. segna il vault come **lasciato** (`leaveVault` in `state/kernel.ts`):
   da qui il router scarta i suoi eventi;
4. chiude il vault lasciato nell'host (`close_vault`): watcher, job, indici e
   lock. La demo invece lascia aperto quello di prima, a cui `close_demo` torna;
5. rende corrente il vault nuovo.

Rientrare in un vault (tornare ad A, chiudere la demo) lo toglie dai lasciati
**prima** di chiedere `open_vault`: i primi fatti dell'apertura precedono la
risposta. `vault_opened` e `vault_closed` passano sempre, perché chi segue un
lavoro di un vault che se ne va (un import, un controllo) li aspetta: chi ascolta
confronta `root` con il suo vault. Un evento senza `vault` è della macchina e
passa sempre.

### Lotto e piano su più documenti

Il lotto (`Workspace::batch`, decisione 0011) raggruppa ciò che si dice a chi
ascolta: dentro, gli eventi portano l'id del lotto, `index-updated` non esce e
il dispatch aspetta la chiusura, che manda un solo `batch-ended`. Un comando
che scrive gira sempre dentro un lotto. Il lotto da solo non è una
transazione: se una scrittura fallisce, le altre restano fatte.

Il tutto-o-niente lo dà `WritePlan` (`fub_abi::command`), con la regola in
`fub_abi::rules::plan`. Un comando che scrive più documenti (modifiche, un file
nuovo, una rinomina) li consegna in un piano solo:

- prima di scrivere si controlla tutto: la revisione di ogni modifica e di ogni
  rinomina, ogni nome da occupare libero. Se uno non passa, non si scrive niente;
- se una scrittura fallisce a metà (un conflitto arrivato dopo il controllo, il
  disco pieno), quelle già fatte si disfano all'indietro prima di tornare
  l'errore del passo caduto: l'inverso della modifica, il cestino per il file
  nato dal piano (mai la cancellazione definitiva), la rinomina all'incontrario;
- se anche un ritorno fallisce, la copia di prima va nello spazio dati del
  plugin (`.fub/plugins/<id>/piani-non-rimessi/<istante>/<path>`) e l'errore
  diventa `io`, con i file e le copie nella frase. Vale anche per una modifica
  su un file che il piano stesso ha rinominato: la copia c'è, e il file si
  nomina col nome che ha dopo il ritorno (quello di prima, se la rinomina è
  tornata indietro).

Il piano è composto dalle capacità dell'`HostApi` che il comando già usa
(`read-document-bytes`, `apply-edit`, `create-document`, `rename-document`,
`trash-document-if`, `data-write`). Per questo passa da ogni guardia e da ogni
turno come loro, non tiene il workspace fra un passo e l'altro, e non aggiunge
niente alla WIT né all'IPC. Le scritture e i ritorni escono come fatti in coda,
una volta, alla chiusura del lotto del comando.

L'annullamento di un piano è una voce sola (`AppliedPlan::undo`): per ogni file
l'inverso della modifica, o una richiesta senza edit che fa da guardia per un
file creato o rinominato, poi i passi strutturali. Per ogni voce, non solo per
i piani, il kernel controlla prima le revisioni di tutte le `UndoStep::Edit` in
testa (una per documento, fino al primo comando): se un file è cambiato dopo,
non tocca niente, risponde `conflict` con i file cambiati e la voce resta in
pila. Se poi un passo fallisce e nessuno, guardie escluse, aveva disfatto
qualcosa, è un errore e la voce resta; altrimenti è a metà e la voce si consuma.

## Job

Un job ha un'identità, uno stato e un proprietario. Il suo nome sta nello
spazio di nomi del proprietario come ogni altro id (`<id>:<nome>`), e soltanto
il core nomina senza prefisso. `KernelHost::spawn_job` rifiuta un nome altrui
con `BadArgs` prima della coda: `JobDone` porta quel nome sul bus con la voce
del kernel, e chi lo ascolta, come la shell che offre di salvare l'esito di un
export, se ne fida.

Il lifecycle tipico è:

```mermaid
stateDiagram-v2
    [*] --> Queued
    Queued --> Running
    Running --> Completed
    Running --> Failed
    Running --> Cancelling
    Cancelling --> Cancelled
    Queued --> Cancelled
    Completed --> [*]
    Failed --> [*]
    Cancelled --> [*]
```

Il progresso è informativo e può essere compattato: il risultato finale non si ricostruisce da una sequenza di eventi che un budget può aver tagliato.
L'errore con cui un job finisce, in `JobDone` e a chi lo aspetta, è già una frase nella lingua dell'app: il runner risolve le chiavi del proprietario e le proprie (`host.job.*`).
Il motivo di un arresto lo dice l'host, non il testo del filo di rete.

## Apertura del vault

```mermaid
sequenceDiagram
    participant UI as Frontend
    participant HOST as Host
    participant K as Kernel
    participant JOB as Pool job
    participant BUS as Event bus

    UI->>HOST: open_vault
    HOST->>K: fase strutturale
    K-->>HOST: albero e file non letti
    HOST-->>UI: vault disponibile
    HOST->>JOB: indicizzazione
    JOB->>BUS: progresso
    BUS-->>UI: aggiornamenti
    JOB->>K: commit dei derivati
    K-->>HOST: stato completo
```

La shell può lavorare prima che l'indice sia completo. Una query risponde con
ciò che l'indice sa in quel momento, e lo stato dell'indicizzazione si chiede a
parte (`IndexQuery::VaultStatus`). Chi non può proseguire con una risposta
parziale aspetta la fine dell'apertura con `Host::wait_indexed`, o con
`Host::wait_indexed_for` per un'attesa che si può interrompere. `fub-cli` lo fa
a ogni apertura, perché un comando secco apre il vault, domanda ed esce.
Due `fsync` stanno fuori dall'apertura: i recenti ([`vaults.json`](../reference/on-disk-layout.md#configurazione-della-macchina)) si scrivono dopo, e un `journal.jsonl` assente non si pota (non crea `.fub/`). Fuori sta anche la pulizia delle cartelle lasciate dalle anteprime di `fub.craft`, che legge tutta la cartella temporanea (centinaia di migliaia di voci su una macchina usata a lungo): un thread suo, una volta per processo. Le fasi hanno span `tracing` di target `fub.apertura` (`mount`, `workspace_on`, `bundle`, `ricerca_apertura`, `watcher`, `scan_vault`, …), misurate da `cargo run -p fub-host --example open_30k` (`FUB_APERTURA_N` note).

## Custodia e lock

`fub-host` custodisce il workspace e misura i prestiti esclusivi lunghi. Le
regole sono:

- non chiamare provider con il lock del workspace;
- estrarre i dati necessari, rilasciare il lock, chiamare codice esterno;
- rientrare soltanto per applicare un esito verificato;
- accodare gli eventi;
- non eseguire subito il lavoro appena accodato da un callback.

Il turno di scrittura dell'host può attraversare le tre fasi senza conservare
il prestito esclusivo del workspace:

1. `prepare` valida lo stato e produce dati posseduti e un token;
2. `invoke` chiama il provider con il workspace libero;
3. `finalize` rientra, ripristina il frame e applica l'esito ancora valido.

Il turno tiene in ordine gli altri writer. I reader continuano a progredire
durante `invoke`. Dove l'esito dipende da uno snapshot, il finalizzatore
verifica generazione, revisione o identità del workspace. Un token legato a
un'altra istanza produce un `Conflict` e torna al chiamante: il finalizzatore
sbagliato non chiude il frame originale.

### Il disco fuori dal prestito esclusivo

Una scrittura durevole fa un `fsync`, e su un disco occupato un `fsync` dura
secondi. Dentro il prestito esclusivo ogni lettura del vault aspettava quei
secondi (IMP-1805: prestiti di 11–44 s nei log dei tester). La regola: **il
disco si scrive sotto il turno, fuori dal prestito; il prestito esclusivo
aggiorna solo la memoria.** La soglia del log resta 250 ms (`Custody`), e
`legacy_tests/exclusive_hold_budget.rs` la presidia con un disco finto che fa
durare 300 ms ogni scrittura.

- **Salvataggi e modifiche** (`write_document`, `apply_edit`, `write_bytes`,
  anche i link riscritti da una rinomina o da uno spostamento): il kernel
  prepara la scrittura sotto un prestito condiviso, la posa sul disco con la
  sua CAS (`PreparedDocumentWrite::place`) e poi aggiorna anagrafe, indice e
  registro in un prestito breve (`commit_placed_document_*`). La CAS e il turno
  insieme impediscono che un testo vecchio copra uno nuovo: un altro writer
  di Fub aspetta il turno, uno esterno fa fallire la CAS con `Stale`. Fra
  `place` e il commit il file ha già il testo nuovo e l'anagrafe no: il
  rilevatore che lo guarda in quel tratto fa i suoi piani, ma applica solo con
  `Custody::write`, che aspetta il turno di chi salva, e il kernel scarta un
  piano fatto su una voce d'anagrafe che nel frattempo è cambiata
  (`prepare_sync_path_prepared`). Così un salvataggio o uno spostamento non
  diventa una modifica da fuori (`legacy_tests/watcher_echo_window.rs`).
- **La riga del registro** di un epilogo (`jobs::finish_events`) si appende
  dopo aver lasciato il prestito, quando il turno è del thread che chiude:
  l'ordine delle righe lo tiene il turno. Un append fallito diventa un
  `Trouble` come prima.
- **Le rinomine fatte ad app chiusa** che la fine di un'indicizzazione
  riconosce (apertura e `vault.rebuild-index`): organizzazione, stato
  per-documento e bozze si spostano in un `PendingRejoin` eseguito fuori dal
  prestito, prima della raccolta degli spazi orfani, e i `DocumentRenamed`
  escono dopo, con `Workspace::finish_rejoin`.
- **Il registro dei vault** (`vaults.rs`, `mutate`): lock del file compagno,
  rilettura e scrittura atomica sotto il turno del disco; l'elenco fuso, più le
  aperture in coda, entra in un prestito breve solo a scrittura riuscita.

### Bozze e salvataggio

La bozza di recupero esiste per coprire il tempo in cui il disco non ha ancora
il testo, quindi non aspetta la scrittura del file che deve coprire (#485).

- **Shell.** La `DocumentSession` ha due code: una per le scritture del file e
  i comandi distruttivi, una per le bozze. Una bozza parte anche mentre una
  scrittura lenta è in volo, e porta la revisione di base che quella scrittura
  conosce ancora: un crash in quei secondi ritrova l'ultimo testo e sa da
  quale versione del file parte. Nella coda delle bozze c'è una sola scrittura
  o un solo scarto alla volta, nell'ordine in cui sono partiti, così una
  risposta vecchia non passa sopra a una bozza più nuova. La cadenza resta
  quella di sempre (`DRAFT_MS`): niente IPC per battuta.
- **Fine del salvataggio.** La bozza si toglie solo se il testo della sessione
  è quello appena scritto, e lo scarto si accoda dietro le bozze già partite.
  Se nel frattempo è arrivato testo nuovo la bozza resta, e la cadenza la
  riscrive sulla revisione nuova.
- **Bozza già sul disco.** Un'app chiusa con un salvataggio in volo lascia
  il file nuovo e una bozza di prima, che non deve sembrare un conflitto. La
  bozza scritta durante il salvataggio porta la revisione che produrrà
  (`saving`, SHA-256 come `Revision::of`), base se il file ce l'ha
  (`Drafts::base_on_disk`); una bozza con un altro testo si riscrive prima del
  file, col testo più nuovo della sessione (con più superfici, il buffer che le contiene). Al
  recupero `withoutSuperseded` scarta la bozza uguale al file byte per byte (non con una lettura fallita o una sessione aperta). Un documento di testo cambiato a sessione chiusa si riapre dalla bozza, sulla sua base: il primo salvataggio trova il conflitto (se non si scrive, la bozza resta da parte).
- **Bozza di un documento non aperto.** La sessione che nasce da una bozza
  sa che file salva prima del primo salvataggio: `rejoin` la descrive con la
  sorgente che `withoutSuperseded` ha già letto, e se manca la legge il
  salvataggio stesso, sotto la chiave della sessione. Così il giornale di una
  cartella si svuota dopo la scrittura (non resta nel buffer per essere
  riapplicato dalla griglia) e un file senza formato si scrive a byte. Un
  file che non c'è più si ricrea dalla porta dei documenti; una lettura che
  fallisce per altro fa fallire il salvataggio e la bozza resta.
- **Host.** `save_draft` e `discard_draft` girano fuori dal thread principale
  e non prendono il turno di scrittura, che il salvataggio tiene per tutta la
  sua durata: prendono la porta delle bozze (`Workspace::draft_port`) con un
  prestito condiviso breve e scrivono dopo averlo lasciato. Le bozze non
  toccano anagrafe, indici né eventi; un lucchetto interno a
  `fub-kernel/src/drafts.rs` le tiene in fila con le migrazioni della
  rinomina. Chiudendo (anche mentre scrive) o ricaricando: [Quando la pagina se ne va](page-leaving.md).

### Chi prende il turno per un comando

Un comando di un provider (`Host::invoke_user_command` per l'utente,
`JobHost::run_command` per un comando annidato o lanciato da un job) prende il
turno **solo se scrive**:

- un comando che si è dichiarato di sola lettura (`CommandScope::read_only()`,
  cioè `!spec.scope.writes`) passa da
  `Workspace::prepare_read_only_provider_command` e **non prende il turno**.
  Il provider gira sotto `Guard` con la politica `ReadOnly`, come prima: una
  sua scrittura è rifiutata. Mentre legge, chi salva salva e i suoi eventi
  arrivano subito; due letture girano insieme;
- un comando che scrive prende il turno per tutta la chiamata, anche quando
  gira in `DryRun`: è l'anteprima di una scrittura e resta sul frame condiviso;
- la manutenzione del kernel e i comandi dell'host trattati prima (le cartelle,
  il cestino del sistema, i montaggi, la cattura) restano come sono.

La lettura ha **un frame tutto suo** perché il frame condiviso vive nello stato
del workspace fino alla fine del comando: attore scambiato, batch aperto,
comando sulla pila, `in_provider_call` alzato. Senza il turno a isolarlo, gli
eventi di una scrittura parallela finirebbero nel batch del comando e
aspetterebbero la sua fine, e due letture si pesterebbero sulla pila. Il token
di sola lettura (`PreparedReadOnlyCommand`) non tocca niente di tutto questo:
porta con sé la catena dei comandi per rifiutare la ricorsione (`JobHost` la
passa alle invocazioni annidate), e la sua fine (`finish_read_only_provider_command`,
un prestito condiviso) non spinge undo, non chiude batch e non accoda eventi.
Se il vault si chiude mentre il comando legge, la fine risponde `Cancelled` e
l'esito non si applica. Un comando che si dichiara di sola lettura non lascia
mai una voce nella pila dell'annullamento, anche se il suo esito ne porta una.

### Chi aspetta chi allo smontaggio

Una lettura senza turno si iscrive fra le **letture in volo** del workspace
(`ReadsInFlight`) dal prepare finché il token vive: la guardia cade anche se il
provider va in panico o la fine non viene chiamata. L'iscrizione porta il
proprietario, la bandiera propria della lettura e quelle di chi la contiene
(il job, le letture più fuori): l'host della lettura è fermo se è alzata una
qualunque di queste.

- Nel kernel, `deactivate_plugin`, `prepare_plugin_teardown` e
  `prepare_plugin_deactivation` rispondono `Busy` se il proprietario ha
  letture in volo, come con `in_provider_call` per il frame condiviso.
- La chiusura del vault (`close_session_resources`), dopo `prepare_close` e la
  consegna di `VaultClosed`, alza la bandiera di tutte le letture in volo e le
  aspetta, prima di smontare qualunque provider. Le letture si fermano alla
  prossima chiamata all'host e finiscono con `Cancelled`. Una lettura che sta
  solo calcolando si aspetta fino alla sua uscita, come prima si aspettava il
  turno del comando.
- Lo smontaggio di un singolo plugin (`teardown::unmount` per la
  disattivazione e lo spegnimento di un bundle, `unmount_guarded` per
  `Host::unmount_bundle`) passa da `teardown::stop_reads`: sbarra le nuove
  letture di quel proprietario (una nuova lettura riceve `Cancelled`), ferma e
  aspetta quelle in volo, e tiene la sbarra fino al ritiro dei provider, così
  nessuna lettura gira accanto al `deactivate`. Alza solo la bandiera
  della lettura: il job che l'ha invocata riceve `Cancelled` da
  `invoke_command`, come da un comando che fallisce, e non è annullato. Alla
  chiusura invece si alzano anche le bandiere di chi la contiene.
- Si aspetta senza il lucchetto del workspace: una lettura, per finire, ne
  prende solo un prestito condiviso. Chi aspetta può tenere il turno, perché
  una lettura che chiede il turno (un comando annidato in simulazione) lo
  chiede cedendo e rinuncia appena vede la bandiera.
- Le letture preparate quando la chiusura era già cominciata (un handler di
  `VaultClosed` o un `deactivate` che invoca un comando) non si iscrivono:
  la chiusura che le ha lanciate non aspetta sé stessa.

## Turno di scrittura e istanza

I due lucchetti si prendono in ordine opposto da due parti. Un salvataggio tiene
il turno di scrittura del vault attraverso parser, hook, indici e handler di
evento, e per ciascuno chiede l'istanza. Un job (o un handler, o un comando)
tiene l'istanza per tutta la chiamata e, quando usa una capacità che cambia il
vault (`emit`, `spawn-job`, `report-progress`: l'host WASM non serve
`host-vault-write`), chiede il turno. Senza una regola, ciascuno aspetta ciò che
l'altro tiene, con attese native che né la cancellazione né i limiti di
esecuzione interrompono.

Un ordine unico non è imponibile: il turno è tenuto attraverso i provider per
conservare l'unità logica del salvataggio, ed è il guest a decidere quando
chiedere il turno, già dentro l'istanza; il mutex d'istanza non si rilascia
durante una chiamata all'host. La regola è quindi un'altra:

- ogni presa di un'istanza passa da `LockInstance::lock_instance`
  (`fub-wasm-host`, verificato da `tests/instance_door.rs`), che registra chi la
  tiene e chi l'aspetta nel grafo delle attese di `fub_host::waits`;
- chi sta dentro un componente prende il turno da `Custody::write_turn_yielding`
  (`JobHost::turn`, `JobHost::writing_until`; `Custody::write` lo usa da solo se
  il thread tiene un'istanza). Ogni 10 ms l'attesa guarda la cancellazione e se
  il turno è di chi aspetta, direttamente o attraverso altri thread, ciò che
  questo thread tiene;
- se l'attesa chiude un ciclo **cede sempre il lato che sta dentro il guest**,
  perché ha un esito e può ritentare: la capacità risponde `Conflict` con la
  chiave `host.turn.cycle`. Il salvataggio, che è ciò che l'utente sta
  guardando, non fallisce e riparte appena l'istanza torna libera.

`emit` e `report-progress` non hanno un esito: in un ciclo non partono e lo
scrivono nel log (`tracing::warn!` per `emit`). Chi deve esserci a ogni costo
usa `spawn-job`, che dice di no. Il job che riceve `host.turn.cycle` deve uscire
dalla chiamata, restituendo l'istanza, e ritentare.

Anche un ciclo di **sole istanze**, senza un turno di mezzo (A tiene X e aspetta
Y, B tiene Y e aspetta X), si scioglie: `lock_instance` controlla e registra
l'attesa sotto lo stesso lucchetto del grafo (`waits::try_wait_instance`), quindi
di due thread che si chiudono a vicenda l'ultimo a chiedere non si mette in fila
e riceve `Conflict` con la chiave `host.instance.cycle`. Il primo prosegue
appena l'altro restituisce la sua istanza. Un guest che ignora l'errore e
ritenta trova lo stesso ciclo e lo stesso errore finché l'altro lato non ha
restituito: non si ferma per sempre, ma deve uscire dalla chiamata per
sbloccarlo. Un ciclo che passa da un turno resta di chi aspetta il turno (sopra):
il salvataggio non è mai la vittima.

## Callback degli indici

Le query staccate, le fette di apertura, l'alimentazione delle scritture host e
le rimozioni consegnano agli indici una fotografia di handle. Ogni callback
attraversa la rete contro i panici senza una guardia del workspace. Anche
l'ultimo rilascio di un `Arc` può eseguire il distruttore di un provider: gli
handle vengono quindi rilasciati dentro `safety::external`, dopo la guardia del
provider e prima del rientro nel workspace.

Una stessa istanza di indice non è rientrante sullo stesso thread. Una query
verso quell'istanza e una mutazione di documenti che dovrebbe alimentarla
rispondono `Conflict`; la mutazione viene rifiutata prima di cambiare file,
memoria o eventi. Le query verso altri indici e le capacità che non alimentano
documenti restano disponibili.

Per una rimozione, il kernel aggiorna prima il proprio indice, invoca
`on_documents_removed` fuori dal lock e finalizza poi le perdite. Solo dopo il
ritorno di tutti gli indici accoda `DocumentRemoved` e `IndexUpdated`. Se nel
frattempo esiste di nuovo lo stesso `DocId`, conserva la nuova identità e
accoda un conflitto invece di annunciare una rimozione ormai stale. Gli handler
ricevono la coda dopo il rilascio della guardia del finalizzatore.

## Errori

Gli errori attraversano i confini come specie tipizzate: conflitto, permesso
negato, argomenti errati, non trovato, I/O, cancellazione e altre varianti.

La localizzazione della frase avviene prima della presentazione, ma il tipo non
viene perso. La shell non decide il comportamento cercando sottostringhe in un
messaggio.

Una scrittura che chi usa Fub ha chiesto va fino in fondo, oppure chi l'ha
chiesta sa che non è passata. Un evento del vault, una rilettura o una
superficie chiusa nel frattempo servono a non ridisegnare con dati vecchi, mai a
non mandare un comando già chiesto o a tacerne il rifiuto: il conflitto vero lo
dice la revisione attesa del comando. A superficie chiusa il rifiuto arriva come
avviso della shell, e un gesto di più passi rimasto a metà dice che cosa è
scritto e che cosa no (la Base, #484).

## Shutdown

Lo spegnimento avviene dal livello proprietario verso l'interno:

1. impedisce nuove registrazioni o richieste;
2. cancella o attende i job secondo la policy;
3. disattiva i bundle;
4. rimuove registrazioni, handler e timer;
5. chiude watcher e sessioni;
6. rilascia il workspace.

Un disposer appartiene all'owner che ha registrato la risorsa. Non si svuotano
mappe globali per tentativi.
