# Il salvataggio dei documenti e il correttore

> **Domanda:** come l'host salva un documento di videoscrittura senza perdere
> ciò che Fub non sa scrivere, e come il correttore serve ogni superficie di
> prosa senza conoscerne il formato?
> **Fonti autorevoli:** `crates/fub-format-rich/src/`,
> `apps/client/src/editors/core/proof.ts`, `crates/fub-features/src/proof.rs`.

Questa pagina approfondisce [Superfici editor](editor-surfaces.md). L'editor
dei documenti ha le sue: [la superficie](documenti-superficie.md) e
[il motore nel client](documenti-nel-client.md). Il comportamento per chi
scrive sta in [Documenti di Word](../product/word-documents.md) e
[Correttore](../product/proofing.md).

## Il salvataggio dei documenti

L'editor lavora sul **pacchetto** `.docx` intero, nel motore WordCraft del
worker, e a ogni salvataggio lo manda all'host
([Il pacchetto dei documenti](../reference/document-package.md)). Il motore
riscrive le parti XML a modo suo: chi garantisce che il file dell'utente non
perda niente è l'host, con `save_package` di `fub-format-rich`. L'host non si
fida del pacchetto ricevuto: lo rilegge col codec, lo confronta col file e
scrive soltanto ciò che è cambiato.

### Che cosa si misura

Un lettore non vede ciò che lui stesso salta, quindi rileggere il modello non
basta. I controlli guardano i byte del pacchetto:

- **L'inventario** (`inventory.rs`, `preservation.rs`) conta elementi e
  attributi per nome espanso e classe di parte, con il **valore** in forma
  canonica (`canonical.rs`: booleani, colori, numeri, misure, percentuali), il
  testo di ogni paragrafo per impronta, le relazioni con la loro destinazione
  (un `r:id` vale la relazione che nomina) e le parti copiate per impronta
  sha256. Dentro un paragrafo la forma dei run conta una volta, perché il
  codec unisce i run uguali.
- **Il flusso** (`flow.rs`): l'inventario conta e non dice dove. Il flusso
  legge ogni blocco del corpo come sequenza di caratteri, oggetti e strutture,
  ciascuno con le proprietà che lo riguardano, senza i run: un segnalibro
  spostato di un carattere è una perdita.

### All'apertura

L'host scrive e rilegge il file a vuoto col codec e misura la differenza,
fuori dal corpo e blocco per blocco del corpo:

- un blocco che perderebbe qualcosa si **chiude** e resta i byte del file;
- una perdita fuori dal corpo, o un blocco chiuso, vieta la scrittura intera
  (`body_only` in `PackageMeta`): si salva soltanto per innesto;
- un corpo che non si legge come flusso coi blocchi del modello, o che non si
  misura per blocchi, apre in sola lettura.

La prova a vuoto accettata si ricorda per l'impronta dei byte del file (il
writer è deterministico, e il banco del corpus lo prova): il salvataggio dopo
l'apertura degli stessi byte non la rifà. Se ne ricordano al più otto, e quelle
prima dell'ultima entro un peso di circa 350 MB. Le misure indipendenti
corrono su due thread (`parallel.rs`). Un documento da centomila paragrafi
apre in meno di cinque secondi con un picco di circa 1,3 GB, quasi tutto del
modello del codec.

### Al salvataggio

- I blocchi uguali alla base (allineati per prefisso, suffisso e
  sottosequenza comune; i figli di un content control o di un contenitore
  trasparente contano uno per uno, e un segnalibro fra due blocchi va con
  quello che segue) e le parti non cambiate devono uscire uguali al file,
  senza parti copiate in più e senza riferimenti pendenti nuovi. Nei blocchi
  toccati ogni carattere, oggetto e paragrafo che resta tiene le voci che il
  modello non porta, come la lingua di un tratto.
- Un blocco chiuso si ritrova nel documento voluto, in ordine; toglierlo o
  cambiarlo è un errore `Locked`.
- Quando fuori dal corpo cambiano al più intestazioni, piè di pagina, note,
  commenti e stili, il salvataggio è un **innesto** (`graft/`,
  [ADR 0215](../decisions/0215-salvataggio-docx-per-innesto.md)): il file
  com'era, con le sole unità toccate del corpo prese dai byte del codec e i
  loro riferimenti riportati a quelli del file, e quelle parti, se cambiate,
  sostituite intere ([L'innesto](../reference/rich-projection.md#linnesto)).
  Si rilegge e si controlla come i byte del codec; ciò che l'innesto non sa
  trattare ripiega sulla scrittura intera, se questa non perde niente.
- Un salvataggio che non supera i controlli non scrive: il file resta com'era
  e la sessione tiene il lavoro nella bozza.

### Le normalizzazioni dichiarate

Alcune differenze non sono perdite. Le elenca `NORMALIZATIONS` in
`inventory/normalize.rs`, ciascuna con la sua ragione:

- non si contano gli `w:rsid*`, `w:proofErr`, `w:lastRenderedPageBreak`, i
  `w:cnfStyle` (le parti dello stile di tabella, che Word ricalcola dal posto e
  lo scrittore corregge: neanche il confronto fra due documenti li conta), gli
  `w14:paraId`/`w14:textId` e i loro rimandi nei commenti, le statistiche di
  `app.xml`, il numero (non la presenza) di `w:id` e degli `id` dei disegni,
  il numero dei nomi «Picture N», i contenitori di proprietà vuoti,
  il `w:noProof` dentro un campo;
- si contano come la forma che il codec scrive: i lati di ISO 29500
  (`w:start`, `w:end`, `jc="start"`) come `left` e `right`; il `w:val` vero di
  un interruttore come la sua assenza; lo sporgente nullo come la prima riga
  nulla; un `w:fldSimple` come il campo complesso; un campo `HYPERLINK` che
  sta in un paragrafo come il `w:hyperlink` che il codec ne fa
  (`inventory/links.rs`); un corpo che finisce con
  una tabella come se avesse dopo il paragrafo vuoto del modello;
- le forme che i programmi diversi da Word scrivono per esteso, prima di tutti
  Google Documenti, si tolgono prima del conteggio (`inventory/plain.rs`): lo
  sfondo «nessuno», il bordo `none`, la tabulazione senza riempimento, la riga
  che «non» si ripete, le colonne di prima di una revisione, le misure con la
  virgola. Uno sfondo o una riga che lo stile accende, e il documento spegne,
  contano ancora.

Una parte di WordprocessingML senza `+xml` nel tipo (le impostazioni della
stampante) si copia. L'esempio `misura` del crate stampa il resoconto per un
file.

### La proiezione

La [proiezione](../reference/rich-projection.md) (`fub-rich`) è la forma JSON
che un editor precedente scambiava con l'host. Quell'editor non c'è più, e
nel client non ne resta codice. La proiezione resta per le letture semplici di
`read_document` (l'anteprima, la ricerca, la CLI) e per convertire in
pacchetto le bozze scritte da quell'editor (`migrazione_bozze.rs`).

## Correttore condiviso

Il correttore ha un motore e un client per tutte le superfici di prosa, e un
adattatore per formato.

- Il motore è la feature `fub.proof`, una route `query_index` custom chiusa e
  versionata (`languages`, `check`). Riceve segmenti, lingua, opzioni, parole
  del dizionario personale e, facoltativo, `list_items` (le voci d'elenco: la
  prima parola non chiede la maiuscola); risponde con rilievi in byte UTF-8
  dentro ogni segmento. Il dizionario personale è `proof.words` del vault,
  scritto soltanto da `proof.word.add` e `proof.word.remove`; i dizionari
  Hunspell della macchina li legge soltanto `HostWiring::MachineDictionaries`.
- Il client, `apps/client/src/editors/core/proof.ts`, non conosce CodeMirror
  né formati. Legge le impostazioni, spezza le richieste entro i limiti della
  route, converte gli offset in code unit UTF-16 e scarta le risposte tardive;
  i segmenti controllati col dizionario presente stanno in una LRU dell'app
  (`ProofCache`) per le superfici rimontate. Senza feature risponde `null`.
- L'adattatore del formato estrae la prosa e tiene la mappa a pezzi verso il
  buffer. Quello Markdown
  (`apps/client/src/editors/text/profiles/markdown/proof.ts`) mette `U+FFFC`
  al posto di codice, link, tag e formule, segna voce d'elenco il blocco in un
  `ListItem` (paragrafo o compito), e offre una sostituzione soltanto per un
  rilievo in un pezzo copiato dal buffer. I segni sono diagnostiche di
  `@codemirror/lint`; una correzione è una transazione `input.proof`, quindi
  entra nella cronologia della superficie e nella coda della `DocumentSession`.

L'adattatore dei documenti (`apps/client/src/editors/documenti/proof/`) usa lo
stesso client: un segmento per paragrafo delle pagine in vista, chiesto quando
la scrittura si ferma. Le ondine stanno sopra la carta, e una correzione è un
comando del motore, quindi un passo di Annulla del documento
([La superficie dei documenti](documenti-superficie.md)).

Il testo dei disegni non ha più il correttore: con lo strumento Testo se n'è
andato lo scrivere sul posto (decisione 0231), e non c'è testo da correggere
mentre si scrive.

La superficie Markdown carica client e adattatore con un import dinamico e li monta con
`MarkdownProfile.setProof` e `TextEngine.reconfigure()`; la sua `Lifetime`
chiude il client. Le porte (`editors/core/proof-ports.ts`) le compone
`editors/core/bootstrap.ts` sul vault in cui la superficie nasce.

## Dove si trova

- `crates/fub-format-rich/src/`: codec, controlli, innesto e proiezione;
  `crates/fub-host/src/document_package.rs`: i comandi del pacchetto;
- `apps/client/src/editors/documenti/`: l'editor, il suo motore e il
  correttore dei documenti;
- `editors/core/proof.ts`, `proof-ports.ts`, `profiles/markdown/proof.ts`;
- `crates/fub-features/src/proof.rs`.

Il perché della garanzia sul pacchetto è nell'[ADR
0212](../decisions/0212-preservazione-misurata-sul-pacchetto.md), quello
dell'editor sul motore nella pagina nell'[ADR
0255](../decisions/0255-documenti-con-wordcraft-nel-worker.md), quello della copia
di WordCraft nell'[ADR 0213](../decisions/0213-provenienza-dei-motori-esterni.md).
