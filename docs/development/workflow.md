# Workflow di sviluppo

> **Per chi:** chi prepara una modifica al codice o alla documentazione.
> **Risultato:** una PR piccola, verificata e coerente con i confini.

La fonte autorevole dei comandi è [`CONTRIBUTING.md`](../../CONTRIBUTING.md).
Questa pagina spiega l'ordine del lavoro.

## 1. Definire il confine

Prima di scrivere codice, rispondi:

- qual è il comportamento osservabile?
- chi possiede la regola?
- esiste già una porta generica?
- cambia un contratto pubblico o persistente?
- qual è il test più basso che può dimostrarlo?

Se la risposta richiede più crate, consulta
[`../architecture/components-and-boundaries.md`](../architecture/components-and-boundaries.md).

## 2. Creare un branch

```bash
git switch main
git pull --ff-only
git switch -c tipo/descrizione-breve
```

Non mescolare refactor, feature e aggiornamenti non collegati.

## 3. Lavorare dal test più vicino

Ordine consigliato:

1. test unitario della regola;
2. implementazione minima;
3. test di integrazione del confine;
4. aggiornamento della pagina canonica;
5. controllo completo dell'area.

Un bug corretto soltanto da un test end-to-end resta difficile da localizzare.
Un contratto testato soltanto in un modulo può divergere al confine.

### Contesto

Tieni nel contesto solo ciò che può cambiare la conclusione: parti dai percorsi
e dai simboli probabili, non mappare tutta la repository senza un motivo
concreto. Non riversare log enormi, diff, file generati o alberi di dipendenze
quando una vista mirata basta; non troncare una diagnostica che può servire,
recuperala quando serve. Non rileggere file o comandi senza cambiamenti per
rassicurazione. Ferma l'esplorazione quando la prova basta per il passo
successivo.

### File corti

Un file sorgente scritto a mano resta entro 1500 righe: chi deve cambiarne una
funzione lo legge per intero, e un file di migliaia di righe costa a ogni
lettura. Quando un file si avvicina alla soglia si divide per tema: le prove in
un file accanto (`#[cfg(test)] mod tests;`, `x-casi.test.ts`), le porte, le
schede o i gruppi di funzioni in moduli loro, che il modulo di partenza
ri-esporta. Lo controlla `check-source-size.mjs`; i file che la soglia la
passavano già stanno in `.github/scripts/source-size-ceilings.txt`, col loro
tetto: possono restare, non crescere. Chi ne accorcia uno lancia
`node .github/scripts/check-source-size.mjs --aggiorna`, che abbassa i tetti.
Fuori dal conto: `vendor/`, i file generati, le WIT congelate, le fixture.

La regola si può aggirare, ma è molto meglio di no. Se un file davvero non si
divide senza danno (una tabella unica, un blocco che spezzato si legge peggio),
si scrive a mano la sua riga nell'elenco, o si alza il suo tetto, col motivo in
coda (`<righe> <percorso> # perché`), e lo si scrive nel corpo della PR.

Una classe troppo lunga (i due motori, `editors/canvas/engine.ts` e
`editors/grid/engine.ts`) si divide a pacchetti di metodi: un gruppo di metodi
sta in un oggetto in `engine-<tema>.ts`, coi corpi com'erano e `this: Motore`
in testa ai parametri, e due righe accanto alla classe lo montano sul
prototipo (`editors/core/mix-methods.ts`). Campi, costruttore e accessori
restano nella classe; i membri sono `_nome` invece di `#nome`, e una guardia
(`mix-methods.test.ts`) vieta di usarli fuori dai file del motore.

## 4. Verificare durante il lavoro

### Rust

```bash
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

Mentre iteri usa il controllo più stretto che dà un segnale:

```bash
cargo test -p <crate>                 # un crate
cargo test -p <crate> --test <file>   # un file di test d'integrazione
cargo nextest run -p <crate> -E 'binary(tutti) & test(/^<file>::/)'  # lo stesso, nei crate con le prove riunite (ADR 0256)
cargo test -p <crate> --lib <modulo>::  # i test unitari di un modulo
```

Nei crate con molti file di prova (`autotests = false` nel manifest) le prove
d'integrazione sono moduli di un eseguibile solo, `tests/tutti.rs`
([ADR 0256](../decisions/0256-prove-riunite-per-crate.md)): un file nuovo di
`tests/` va nominato lì con `mod <file>;`, oppure ha un suo `[[test]]` se tocca
lo stato del processo (variabili d'ambiente, cartella corrente, hook dei
panic, allocatore). `check-test-binari.mjs` segnala il file che nessuno
compila.

### Frontend

```bash
cd apps/client
npm run typecheck
npm test
npm run build
npx vitest run <file>     # un file di test
npx vitest run -t "<nome>"  # i test che corrispondono a un nome
```

### Documentazione

```bash
node .github/scripts/check-doc-links.mjs
node .github/scripts/check-doc-orphans.mjs
node .github/scripts/check-doc-size.mjs
node .github/scripts/check-source-size.mjs
node .github/scripts/check-avvisi.mjs
node .github/scripts/check-mermaid.mjs
node .github/scripts/check-markdown-style.mjs
node .github/scripts/check-prose.mjs
node .github/scripts/check-tables.mjs
node .github/scripts/check-locale-loop.mjs
```

## 5. Cambi trasversali

### Contratto

Aggiorna insieme:

- tipo Rust;
- WIT, quando attraversa il component model;
- proiezione IPC, quando attraversa Tauri;
- fixture e test di conformità;
- snapshot congelato soltanto secondo le regole di compatibilità;
- riferimento tecnico;
- ADR se cambia una scelta costosa.

### Persistenza

Dichiara:

- autorità del file;
- versione dello schema;
- comportamento su versione futura;
- migrazione o ricostruzione;
- atomicità;
- test di dati corrotti e interruzione.

### Frontend

Mantieni Tauri nel seam, assegna un owner a listener e disposer, verifica
type-check, test, build, resa e accessibilità quando cambia l'interfaccia.

### Runtime WASM

Costruisci il componente dai sorgenti. Verifica successo, capability negata,
timeout, memoria, trap, teardown e compatibilità ABI.

### Riuso di codice da altri progetti

Vale per WordCraft e progetti simili.

- Riusa prima di riscrivere: cerca un crate, una porta, un registry o un helper
  esistente, qui o a monte.
- Le funzioni di scrittura (correzione, dizionario, comandi) restano
  indipendenti dai formati: un formato porta un adattatore, mai una copia
  divergente della funzione. Nessun plugin dipende dai dettagli privati di un
  altro: solo dai suoi comandi registrati, dalle route di `query_index`, dalle
  impostazioni e dalle view.
- Il Markdown resta nativo: non dipende da DOCX né da un altro provider.
- Usa i registry e i contratti esistenti (`inventory.rs`, `HostWiring`,
  `SurfaceEditorActions`, la barra del formato, gli id dei comandi) e tieni
  stabili gli id pubblici.
- Il codice di terzi sta in `vendor/<progetto>/` con un `UPSTREAM.md` (repo,
  SHA del commit, licenza, ogni patch locale); `cargo deny check` deve passare.
  Ogni cartella di `vendor/` è dichiarata: un motore in
  `tools/vendor-craft/motori.mjs`, o un dato a file singolo da un URL fisso in
  `tools/vendor-craft/dati.mjs`; altrimenti `motori-provenienza.yml` è rosso.
  Licenza e politica della supply chain non si cambiano senza chiedere.
- Prova il riuso davvero: funzione accesa e spenta (`--no-default-features`),
  un formato spento mentre la funzione condivisa continua a funzionare, e il
  teardown di ogni registrazione a mount e unmount.

## 6. Commit

Formato:

```text
tipo(scope): frase in italiano
```

Il messaggio dice che cosa cambia e perché è significativo. Non usa una lista di
file come titolo.

## 7. Pull request

La descrizione contiene:

- problema;
- soluzione;
- contratti e confini toccati;
- test eseguiti;
- issue;
- rischi e migrazioni;
- screenshot o artifact, se cambia la resa.

Non dichiarare “tutto verde” senza aver verificato il commit della PR.

## 8. Dopo il merge

- una PR entra in `main` come un commit solo, «titolo della PR (#n)»: il titolo
  segue la forma dei commit. I commit del ramo restano leggibili nella PR; come
  gli strumenti riconoscono un ramo già unito:
  [README degli strumenti](../../.claude/strumenti/README.md#one-commit-per-pr);
- le attività residue restano issue, non paragrafi “da fare” nella guida;
- la pagina di progetto viene aggiornata soltanto se cambia lo stato;
- una milestone conclusa viene rimossa dalla documentazione viva;
- il changelog riceve il risultato al momento del rilascio.
