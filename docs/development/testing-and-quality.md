# Test e qualità

> **Domanda:** quale banco dimostra una proprietà e quali guard impediscono la
> deriva?
> **Fonti autorevoli:** test nei crate, test frontend e workflow CI.

## Piramide

```mermaid
flowchart TD
    UNIT["unit test<br/>regola locale"] --> INTEGRATION["integrazione<br/>confine reale"]
    INTEGRATION --> E2E["end-to-end<br/>flusso utente"]
    E2E --> VISUAL["visuale e accessibilità"]
    UNIT --> GUARD["guard statici<br/>architettura e contratti"]
```

Ogni livello risponde a una domanda diversa. Un guard non sostituisce il test
del comportamento; un test end-to-end non sostituisce la verifica di una
invariante strutturale.

## Rust

### Test unitari

Vivono vicino alla regola o nel crate proprietario. Sono adatti a:

- canonicalizzazione;
- parser e serializzazione;
- query;
- compatibilità;
- conversioni;
- errori;
- versioni di schema.

### `MemoryHost`

`fub-sdk::testing::MemoryHost` serve a esercitare provider senza montare
l'intera applicazione. È il primo banco per comandi, view e servizi che usano
`HostApi`.

Il doppio non parsa: modelli, outline, tag, backlink e archi si seminano, e
un formato diverso dal Markdown di serie si dichiara con `with_format`. Ciò
che sa di sé lo serve con le regole condivise del kernel: anagrafe e specie
delle voci, documenti, risoluzione dei riferimenti, vicini a partire dai semi,
filtri su id, cartella, link e proprietà dei modelli seminati. Una domanda che
vorrebbe un indice, come testo, tag o glob, risponde `unserved` invece di
ignorare il filtro. `crates/fub-features/tests/both_hosts_answer_alike.rs`
confronta le risposte dei due host, anche con un secondo formato registrato.

### `fub-testkit`

`fub-testkit` monta kernel e host con fixture reali. Usalo per:

- lifecycle dei bundle;
- storage;
- eventi;
- registri;
- conflitti;
- aperture e teardown.

Resta una dipendenza di sviluppo.

### Test del contratto

I guard del contratto verificano:

- Rust ↔ WIT;
- additività rispetto a `wit/frozen/`;
- radice pubblica di `fub-abi`;
- proiezioni TypeScript;
- enum e fixture generate;
- dipendenze vietate.

### Snapshot globale (#5)

Il protocollo globale e la sua orchestrazione host si verificano separatamente
dal drill storico di backup/restore per-file:

```bash
cargo +1.95.0 test -p fub-kernel snapshot
cargo +1.95.0 test -p fub-host --test global_snapshot
cargo +1.95.0 test -p fub-app --test schemas_on_disk
```

I primi due comandi esercitano manifest, preflight, transazione, recovery e
riapertura osservabile del vault per #5. `schemas_on_disk` presidia invece la
registrazione persistente dello schema; il comando legacy di #7 resta quello
indicato nella sezione seguente.

### Drill backup/restore

Il banco d'integrazione eseguibile è:

```bash
cargo +1.95.0 test -p fub-host --lib legacy_tests::backup_restore_drill -- --nocapture
```

Il fixture copre l'intero vault: documenti Markdown, allegati binari, file
sconosciuti, `.trash/` e stato autorevole sotto `.fub/`, inclusi storage di
plugin e versioning. La configurazione macchina resta esclusa. Il manifesto
indipendente verifica per ogni path classe, dimensione, impronta FNV-1a e
schema; la scansione rifiuta symlink e file speciali.

Il drill opera offline in un parent temporaneo privato ed esclusivo. Copia
l'albero in uno staging adiacente alla destinazione e pubblica con un solo
rename. Questo dimostra il flusso del banco, non una garanzia universale di
no-replace concorrente o di durabilità dopo un crash.

Un artefatto corrotto o mancante viene validato prima di creare lo staging e
prima di toccare la destinazione. Una destinazione occupata resta invariata e
lo staging completo resta disponibile. La verifica finale usa `Host` reale:
apertura, attesa dell'indicizzazione e lettura del documento, poi chiusura.

`fub.backup` riguarda soltanto le note nello stesso vault; non è il backup
completo esercitato da questo drill. Il drill storico di #7 documenta il
comportamento legacy e resta distinto dalla verifica del protocollo globale #5.

### Corpus senza perdite della pre-alpha

```bash
cargo +1.95.0 test -p fub-host --test prealpha_corpus
```

Un file vero per ogni formato della pre-alpha, in
[`tests/fixtures/prealpha-corpus/`](../../tests/fixtures/prealpha-corpus/README.md):
Markdown con CRLF, con BOM, col frontmatter e con caratteri fuori dal piano
base; un `.docx` modificabile e uno protetto; un `.xlsx` con formule; un SVG
di Inkscape; un `.canvas` di Obsidian con CRLF e BOM; un PDF. Il `README.md`
della cartella dice da quale corpus viene ciascuno.

Il test copia il corpus in una cartella temporanea, apre il vault con `Host`
e prova per ogni file:

- aprire e chiudere come la shell non cambia un byte: la lettura sotto la
  chiave di apertura e `document_closed` dei motori, la griglia per un foglio,
  la risorsa per un PDF;
- una scrittura da una revisione vecchia dà `Conflict`, e il file resta;
- un file che sparisce fra la lettura e la scrittura dà un errore tipizzato e
  non rinasce;
- per Markdown e SVG una parola cambiata, per il `.canvas` una scheda spostata
  con `canvas.apply`: i byte cambiano solo nello spazio della modifica, e i
  fine riga e il BOM restano.

La sola lettura si prova coi motivi che l'host conosce, uguali sui tre
sistemi: il `.docx` protetto (`host.rich.readonly.protected`) e una cartella
di Excel che la shell coprirebbe con dei byte suoi (`host.xlsx.readonly`). Il
permesso del file non è uno di questi motivi: su Linux e macOS la scrittura
atomica sostituisce anche un file senza permesso di scrittura.

Le modifiche di un `.docx` e di un `.xlsx` hanno i loro corpus nei crate dei
formati (`fub-format-rich`, `fub-format-xlsx`, test `corpus`). Un formato che
entra nella pre-alpha aggiunge qui il suo file, con la provenienza.

### Albero delle dipendenze

Il [guard dei motori](../../.github/scripts/check-motori.mjs) legge l'albero
di `fub-app` con `cargo tree`, solo gli archi normali, con tutte le feature e
tutte le piattaforme, e pone due tetti a ciò che si installa.

- Nessuna interfaccia di un'app Craft: `egui`, `eframe`, `egui-wgpu`,
  `egui-winit`, `winit`, `rfd` e `accesskit_winit` fanno fallire il guard, con
  la catena di chi li tira dentro. Fa eccezione `rfd` portato da
  `tauri-plugin-dialog`, che apre i dialoghi di sistema della shell.
- Le librerie presenti in due o più versioni non superano `librerie_doppie`
  di [`budgets.json`](../reference/budgets.json). Il tetto si può soltanto
  abbassare: quando il conto scende, il guard avvisa di scriverci il numero
  nuovo.

Un Cargo che non riesce a dare l'albero fa uscire il guard con 2, mai con un
conto vuoto. `--self-test` prova il lettore su un albero finto; `--albero` e
`--budgets` leggono l'albero e i tetti da file.


## Frontend

Vitest 5 usa un fake host. Con `clearMocks: true`, prima di ogni test vengono
svuotate chiamate, istanze e risultati delle spy (`vi.clearAllMocks()`), senza
ripristinare l'implementazione né rimuovere i mock; i test che richiedono un
comportamento diverso devono configurarlo esplicitamente. I test devono
verificare la shell senza avviare Tauri.

Aree importanti:

- conversione byte UTF-8 ↔ offset JavaScript;
- sincronizzazione dell'editor;
- layout e focus;
- lifecycle di listener, observer e timer;
- rendering dichiarativo;
- tema;
- comandi e race cancellabili;
- comportamento end-to-end della shell.

`npm run typecheck`, `npm test` e `npm run build` sono tre controlli distinti.

### Bundle e dipendenze

La [configurazione Vite](../../apps/client/vite.config.ts) separa i runtime
riusabili e mantiene grafo, Mermaid, linguaggi opzionali e l'editor dei
disegni su richiesta.
Ogni chunk (un blocco JavaScript emesso dalla build) ha un limite di 500.000
byte minificati, prima della compressione di trasporto; il solo parser
precompilato di Mermaid ne ha 700.000 e non può essere una dipendenza statica
degli ingressi applicativi. Il controllo misura il codice finale, dopo la
riscrittura degli import di Vite, e ferma la build se si supera.
Il limite non si alza per far passare un chunk: si toglie dal chunk ciò che
non serve al suo primo uso. Il ponte dei documenti (`document-bridge`) e il
chunk condiviso `search` si caricano all'avvio con solo ciò che serve per
aprire e scrivere una nota; le parti di un gesto arrivano con un `import()`
dal loro modulo d'ingresso, che dà il nome al chunk: formule (`math-editing`,
e `math-errors` dopo KaTeX), proprietà (`property-actions`), diagrammi
(`diagram-menu`, con `mermaid-styles`), `lightbox`, brano incluso
(`range-surface`), PDF (`pdf-view`), registratore (`recorder-part`), `slides`
e stampa (`print-view`). Le carica
[`ui/lazy-part.ts`](../../apps/client/src/ui/lazy-part.ts) (`lazyPart`):
`warm()` chiede il codice a thread libero (`requestIdleCallback`) appena la
superficie che lo userà monta, e il puntatore o il fuoco sopra l'elemento
prima del gesto; un gesto che arriva prima del codice va in coda e si fa
appena il codice arriva, se chi l'ha chiesto c'è ancora; un `import()` che non
riesce lo dice con una nota, e il gesto dopo riprova. Nessuna è un chunk
d'avvio (l'elenco di ogni pagina è in `dist/startup-chunks.json`). Le prove
col codice già lì aspettano `loadLazyParts()`; quelle del gesto in anticipo
stanno in `ui/lazy-part.test.ts` e `markdown/math-live-lazy.dom.test.ts`.
La pelle composta dello Scrittoio entra come testo (`?raw`, chunk
`theme-skin`), che Vite non minimizza:
[`build/skin-minify.mjs`](../../apps/client/build/skin-minify.mjs) le toglie
commenti, rientri e spazi inutili (stringhe, escape e `url(…)` intatti); il suo
test confronta sulla pelle vera l'albero di postcss prima e dopo, regola per
regola, e la fa passare dal cancello del tema. Sviluppo e banco usano la pelle
scritta.
Rollup non divide un modulo: [`build/skin-split.mjs`](../../apps/client/build/skin-split.mjs)
taglia la pelle ai confini fra i pezzi di `skin/order.ts` in gruppi di circa
300 000 byte (`theme-skin`, `theme-skin-2`, …), che il modulo della pelle
importa staticamente e rimette insieme: al tema arriva, byte per byte, la
pelle minimizzata intera (la build si ferma se no), all'avvio come prima.
Niente pelle a pezzi con la sua superficie: cascata, momento delle regole e
temi d'autore non cambiano, e non c'è lampo senza stile da prevenire.
Il chunk `search` lascia i commenti della Live a `markdown-comments`, i riquadri
(`state/layout.ts`) a `shell-layout` e le foglie delle Impostazioni a `shell-shared`;
il ponte dei documenti lascia `diagram-host` (Mermaid), `markdown-tables` e
`markdown-format` (solo chunk attesi, o la build si ferma) a chunk che importano
soltanto chunk condivisi; le stringhe hanno un chunk per lingua; la barra della
formula sta fuori dall'ospite delle schede. Un ciclo di import statici fra chunk fa
leggere un valore prima che esista e l'app non parte: la build si ferma a ogni ciclo fuori dai noti di [`build/chunk-cycles.mjs`](../../apps/client/build/chunk-cycles.mjs).

L'audit npm della supply chain
([`npm-audit.mjs`](../../.github/scripts/npm-audit.mjs)) è rosso per ogni
avviso alto o critico, salvo un'eccezione in
[`npm-audit-eccezioni.json`](../../.github/npm-audit-eccezioni.json), come
`ignore` in `deny.toml`. Un'eccezione nomina l'avviso e il pacchetto, dice
perché e quando scade; vale solo se il pacchetto non entra nell'app
(`npm ls --omit=dev`), e diventa rossa quando scade o quando non serve più.

Il [guard delle copie npm](../../.github/scripts/check-npm-copies.mjs)
mantiene uniche le dipendenze che condividono identità applicativa.
Le eccezioni per i motori privati di Mermaid e gli strumenti Node sono
limitate alle versioni verificate: una versione diversa o una copia
aggiuntiva richiede una nuova valutazione, non un override fra major.

## Banchi

Tutti i comandi girano da `apps/client/`; gli script sorgente sono in
`apps/client/package.json` e in `bench/`:

| Comando | Che cosa misura |
|---|---|
| `npm run bench:verify` | le scene del banco visivo contro le baseline Linux (`-- --light=dark\|light`: una luce; `-- --aree=foglio,nota`: [alcune aree](visual-bench.md), come gli altri banchi del browser) |
| `npm run bench:update` | rigenera le baseline (solo dal runner Linux) |
| `npm run bench:a11y` | accessibilità della pagina resa (`-- --scene=a,b` per alcune scene, `-- --light=dark` per una luce, `-- --parte=1/2` per una scena ogni due, come la CI) |
| `npm run bench:motion` | le coreografie del moto dello Scrittoio |
| `npm run bench:lampo` | lo strato d'avvio prima di ogni modulo |
| `npm run bench:conformita` | gli stili calcolati dell'app contro quelli del prototipo del piano (`-- --light=dark` per una luce, vedi [la conformità al prototipo](visual-bench.md)); `npm run bench:animazioni` fa lo stesso per il moto, lo stesso gesto a tempo fermo ([le animazioni](visual-bench.md#le-animazioni)) |
| `npm run bench:interaction` | il budget d'interazione (menu, palette, nota) |
| `npm run bench:ink` | l'inchiostro in TypeScript e in WebAssembly, fianco a fianco |
| `npm run bench:fidelity` | la fedeltà pixel dei disegni (foglio, PNG, Lettura) |
| `npm run bench:grid` | i gesti della griglia con mouse e tastiera veri |
| `npm run bench:cursore` | in Scrittura, elemento per elemento a 1280 e 700 px, un clic vero su una lettera: il cursore è su quella lettera, il testo e la cornice non si sono mossi più di 2 px, ciò che si batte compare lì (`-- --only=riquadro`, `-- --larga=700`; i casi in `bench/cursore-fermo-casi.mjs`); `npm run bench:forma` fa lo stesso fuori dalle note, a 1280 e 700 px, il doppio clic su un testo che si scrive sul posto (nome nella testata, cella e linguetta di un foglio, gruppo e scheda della lavagna): il testo e i vicini non si muovono più di 2 px, il carattere resta lo stesso, con Esc torna tutto com'era; nella scheda della lavagna anche ogni parola di elenchi, compiti, citazioni e codice, e dei compiti di una scheda di nota (`-- --only=lavagna`, `-- --larga=700`; `bench/forma-ferma.mjs`) |
| `npm run bench:graph-scale` | il grafo a 2k/10k nodi: tempi, heap, soak |
| `npm run bench:large` | i disegni grandi (da 200 a 49 900 elementi) nell'app vera |
| `npm run bench:tree` | l'albero di un vault da 5.000 file: primo disegno, apertura, scorrimento, ricerca, a velocità normale e con la pagina quattro volte più lenta |
| `npm run bench:giro` | il giro della pre-alpha: i compiti di una persona, di fila, con una foto per compito ([Il giro](bench-giro.md)) |
| `npm run bench:webview` | le misure nella WebView vera (vedi [webview-measurements.md](webview-measurements.md)) |

Varianti usate dalle prove di accettazione della Graph View e dei disegni grandi:

```bash
cd apps/client
npm run bench:graph-scale -- --nodes 2000 --seed 6 --cycles 3
npm run bench:graph-scale -- --nodes 10000 --seed 6 --cycles 1 --soak-windows 8
npm run bench:graph-scale -- --nodes 10000 --seed 6 --cycles 1 --soak-windows 16
npm run bench:large -- --elements 30000   # da 200 a 49 900 elementi, senza soglie
npm run bench:large -- --cpu 4            # la pagina quattro volte più lenta
npm run bench:tree -- --cpu 4             # l'albero da 5.000 file, solo a pagina quattro volte più lenta
```

## Visuale e accessibilità

Scene, baseline, soglie, palco e banco dell'accessibilità stanno in
[banco visivo e accessibilità](visual-bench.md).

## Runtime WASM

Un test reale costruisce i componenti in `esempi/`, una volta per variante in ogni corsa di nextest. Le classi minime sono:

| Classe | Proprietà |
|---|---|
| successo | mount, chiamata, esito e teardown |
| compatibilità | ABI incompatibile rifiutata prima dell'attivazione |
| capability | accesso negato come errore tipizzato |
| isolamento | trap o panic non abbatte l'host |
| disponibilità | loop infinito fermato dalla deadline |
| memoria | limite applicato prima dell'istanza |
| forma | arena e output malformati rifiutati |
| lifecycle | registrazioni e risorse rimosse |

## Documentazione

I guard documentali controllano:

- link e target;
- raggiungibilità delle pagine;
- dimensioni;
- struttura Markdown;
- blocchi Mermaid, resi in Chromium con la sandbox e il Mermaid dell'app
  (Playwright e Mermaid del lockfile di `apps/client`);
- tabelle;
- riferimenti legacy e cronaca vietata;
- allineamento del ciclo locale.

Il [guard dei commenti di Rust](../../.github/scripts/check-rust-comments.mjs)
controlla che ogni `///` stia sopra l'item che descrive: niente righe
ripetute, niente doc staccati da una riga vuota o da un commento, niente
attributi sopra il doc, niente intestazioni di sezione spezzate. Gli attributi
stanno fra il doc e l'item: uno sopra il doc passa all'item di un altro doc
appena qualcuno inserisce un item nel mezzo.

## La CI in breve

- PR **bozza**: CI corta (solo Linux, senza banchi); pronta: completa, tranne Windows e le foto;
  `main`: tutto tranne le foto. Un push nuovo su una PR annulla la corsa di prima.
- Su una PR `cosa cambia` salta ciò che il diff non può rompere (regole e motivi in `ci.yml`): un
  job saltato così è verde. Se cambiano solo client, documenti, `.claude/` e script (`nativo` falso)
  girano soltanto i test Rust che leggono quei file, e non girano varianti di feature e LibreOffice; i banchi del browser guardano solo le aree toccate ([quali](visual-bench.md)), e conformità al prototipo e movimento girano solo se la PR tocca il loro banco. Il resto lo prova `main`.
- **Le foto** (`banco visivo`) si rifanno una volta sola, a fine area, sulla PR di un ramo
  `foto/<area>`, con tutte le scene (riga «Foto di fine area» di `docs/TODO.md`). Fino ad allora possono essere indietro.
- Un cambio che può rompersi solo su Windows (percorsi, file bloccati, processi) si prova prima di unirlo con `ci.yml` a mano sul ramo.
- Su `main` gira una corsa alla volta, sull'ultima versione: un'unione che arriva intanto aspetta, e
  una più nuova la sostituisce (`cancelled`). Un rosso può venire da più unioni: il custode le elenca.
- Una bozza con l'etichetta `notte` (le integrazioni lunghe) riceve anche,
  ogni notte, la CI completa sulla sua testa: [`notte.yml`](../../.github/workflows/notte.yml) lancia `ci.yml` sul ramo,
  una volta per testa: un difetto di Windows si vede entro un giorno. Non è richiesta, e `baseline.yml` non la segue (motivi nel workflow).
- macOS e iOS sono in pausa
  ([ADR 0245](../decisions/0245-macos-e-ios-in-pausa.md)): nessuna PR li
  aspetta. [`macos-in-pausa.yml`](../../.github/workflows/macos-in-pausa.yml)
  prova ogni domenica (e a mano) i test del workspace su macOS e la
  compilazione di `fub-app` per iOS; non è un controllo richiesto, e un job
  rosso si corregge con una PR normale.
- [`rossi-a-caso.yml`](../../.github/workflows/rossi-a-caso.yml) rifà i rossi a caso venti volte
  sul runner, dove nascono (lo lancia il custode; riassunto e registri nella corsa).
- I test del workspace girano con `cargo nextest run --workspace --profile ci` più `cargo test
  --workspace --doc`. Su Linux in due tempi, con [`prove-del-client.mjs`](../../.github/scripts/prove-del-client.mjs):
  quelli che leggono client, documenti o script, ricavati dai sorgenti, poi gli altri senza quei file
  (un lettore che il filtro non vede è rosso). I fuzzer del Markdown girano a 2000 casi (20000 la settimana
  e con `fuzz_completo`; gli altri formati in [`fub_testkit::fuzz`](../../crates/fub-testkit/src/fuzz.rs)).
  Su Windows si dividono in tre job, `build + test (windows-latest, 1/3)` e seguenti: ognuno compila tutto
  e fa girare un terzo dei test (`--partition hash:<parte>/3`), e i doctest girano nella prima parte. Il
  numero delle parti è `PARTI_WINDOWS` di [`baseline-dal-runner.mjs`](../../.github/scripts/baseline-dal-runner.mjs),
  che l'autoprova confronta con la matrice.
- I workspace di `vendor/` hanno un job per motore in parallelo, `motori in
  vendor (motore)` (in fila erano 34 minuti): su una PR solo se tocca
  `vendor/`, `.cargo/`, una `rust-toolchain` o `ci.yml`; su `main` sempre.
- Accanto a `client` (tipi, tema, build, confini) girano le varianti di feature e, in tre job di pari peso, i test
  del client: se la PR non lo tocca, solo [quelli che leggono i file cambiati](../../.github/scripts/test-del-client-toccati.mjs).
- La WebView vera gira in due job con la stessa app, compilata una volta da `l'app per la WebView vera`:
  R1 (la memoria, quindici giri) da sola, e gli altri scenari insieme. Non gira su una PR in bozza, né su
  una pronta che non tocca il codice nativo, le dipendenze o la build del client (`webview` di `cosa cambia`).
- La cache Rust salva solo da `main` (budget di 10 GB); gli altri job leggono
  la test cache di Linux (`shared-key: test`) senza risalvarla. Il motore dei documenti si compila una volta, in `invarianti`, e ha una cache sua ([le scene dei documenti](../architecture/documenti-nel-client.md#le-scene-del-banco)).
- I pacchetti apt passano da [`pacchetti-di-sistema.sh`](../../.github/scripts/pacchetti-di-sistema.sh): scarico a tempo, poi si riprova
  da `archive.ubuntu.com` tenendo ciò che è arrivato. Un rosso «Specchio di Ubuntu lento o guasto» non è di Fub: rilancia il job.
- Il job supply chain scrive la SBOM Rust con `.github/scripts/sbom.mjs`, da `cargo metadata`, e fallisce se non corrisponde a `Cargo.lock`.
- `motori-provenienza.yml` riscarica ogni copia di `vendor/` ogni settimana e
  sulle PR che toccano `vendor/` o `tools/vendor-craft/`, con strumento e
  upstream della base (motori: `vendor.mjs verify-upstream`; dati: sha256
  dell'URL); una cartella non dichiarata è rossa, e l'elenco delle copie viene
  dallo strumento della base. Percorsi gestiti aggiunti a un motore si
  verificano con lo strumento della PR, con un avviso, solo se è quello della
  base salvo l'aggiunta; upstream e mirror restano quelli della base.
- Il gate di release (`.github/scripts/check-release-gate.mjs`) vuole verdi ogni
  job di un push su `main` e le foto, quindi una corsa a mano sul commit del tag: aggiungere o rinominare un job richiede di aggiornarlo.
- Un test noto come instabile ha un'issue aperta: rilancia una volta i job falliti; se un job resta rosso, indaga prima di dirlo instabile.
- Una corsa: `gh run view <corsa> --json jobs`; il log di un job: `gh api repos/Fubeo/Fub/actions/jobs/<job>/logs`;
  un artefatto: `gh api repos/Fubeo/Fub/actions/artifacts/<id>/zip` (`gh run download` ne rifiuta alcuni).

### Le baseline dal runner

Quando la CI di una PR `foto/<area>` cade **soltanto** sul banco visivo,
[`baseline.yml`](../../.github/workflows/baseline.yml) committa sul ramo, come
`github-actions[bot]`, le foto nuove, cambiate o diverse sotto la soglia (mai cancellazioni),
poi rilancia `npm-supply-chain.yml` e `ci.yml` con `riuso_di=<corsa>` (senza,
se il ramo è partito prima di questo input). Non agisce su un fork, sul ramo
predefinito, se il ramo è andato avanti o se la PR ha l'etichetta
`baseline-a-mano`; non esegue codice della PR e convalida gli artefatti (uno per
luce caduta, del suo ultimo tentativo) prima di scrivere un file. Le
regole e le prove: [`baseline-dal-runner.mjs`](../../.github/scripts/baseline-dal-runner.mjs).
Una scena nuova resta senza foto fino a quella PR, dove fa cadere solo il banco
visivo: `bench/scene.test.ts` vuole che ogni scena abbia le foto delle sue luci
o nessuna, e l'autoprova copre anche questo caso.

Nella corsa rilanciata il job `cosa cambia` decide il **riuso**: se il commit
ha per unico genitore la testa della corsa `riuso_di`, cambia solo
`apps/client/bench/baseline/*.png` e in quella corsa ogni job tranne il banco
visivo era verde o saltato (Windows sulle PR non gira), gli altri job si saltano
e contano come in quella corsa; gira soltanto il banco visivo. Il riepilogo
dice quali job riusa, o perché gira tutto; il cancello del rilascio no.

Il banco visivo della corsa rilanciata fotografa la testa del ramo, non il
merge di prova con `main`: se `main` nel frattempo ha cambiato la grafica può
cadere, e le baseline si sistemano a mano. Le foto del commit del bot si
guardano comunque, nel foglio di contatto dell'artefatto, prima di unire.

## Matrice per modifica

| Modifica | Test necessari |
|---|---|
| helper puro | unit test |
| provider | unit test e `MemoryHost` |
| kernel, mount o sessione | test del crate e integrazione `fub-testkit` |
| storage | integrazione, corruzione e interruzione |
| IPC | mirror, fixture e test shell |
| UI | Vitest, type-check, build, accessibilità |
| menu o voci di un menu | `src/ui/menu-budget.test.ts` (nove voci e quattro gruppi al primo livello, niente tasti per muoversi scritti nel menu) |
| azioni di un blocco, maniglia, barra di formato, pulsanti sul foglio | `src/editors/text/profiles/markdown/three-doors.test.ts` (le stesse azioni da ogni porta, nessun pulsante a riposo) |
| resa | banco visuale |
| grafica portata da un prototipo | i pezzi nella mappa di `bench/conformita/` e `npm run bench:conformita` verde |
| WIT | conformità, additività e componente reale |
| runtime WASM | componente reale, casi positivi e negativi di limiti e ciclo di vita |
| docs | tutti i guard documentali |
| trasversale | il ciclo Rust e frontend pertinente e i guard di `CONTRIBUTING.md` |

## Qualità della prova

Un test deve fallire per la proprietà che nomina. Evita:

- conteggi fragili senza significato architetturale;
- snapshot enormi non leggibili;
- test saltati quando manca l'artefatto che dovrebbero costruire;
- attese basate su sleep quando esiste un clock controllabile;
- fixture che copiano l'implementazione;
- verifiche che cercano una sottostringa in un errore tipizzato.
