# 0256 — Le prove d'integrazione di un crate si collegano in un eseguibile solo

- **Stato:** accolta
- **Data:** 2026-12-16
- **Ambito:** contratto
- **Sostituisce:** —
- **Sostituita da:** —

## Contesto

Cargo fa di ogni file di `tests/` un eseguibile a sé, collegato con tutte le
dipendenze del crate. Con centinaia di file, la maggior parte del tempo di
compilazione delle prove dopo una modifica a una libreria è il collegamento,
ripetuto per ogni file. L'isolamento per processo che quella divisione dava
non dipende più da lei: nextest, che la CI e `scripts/check.sh` usano, fa
girare ogni prova nel suo processo.

## Decisione

Un crate con molti file di prova dichiara `autotests = false` e un `[[test]]`
per `tests/tutti.rs`, che nomina ogni file come modulo (`mod <file>;`). I file
restano dove sono, uno per soggetto, e i moduli di sostegno (`common`, `casi`)
si dichiarano una volta in `tutti.rs`.

Restano eseguibili a sé, con il loro `[[test]]`:

- i file che toccano lo stato del processo: allocatore globale, variabili
  d'ambiente, cartella corrente, hook dei panic, un `main` proprio;
- i file che comandi, CI e pagine chiamano per nome (`--test <nome>`), perché
  quei comandi continuino a valere.

`check-test-binari.mjs` fallisce quando un file di `tests/` di un crate con
`autotests = false` non lo compila nessuno.

## Conseguenze

### Positive

- un eseguibile da collegare per crate invece di uno per file;
- il soggetto di ogni file resta leggibile dal suo nome, come prima.

### Negative

- un file nuovo va nominato in `tutti.rs`, e il presidio lo ricorda;
- per far girare un file solo si filtra per nome
  (`cargo nextest run -p <crate> -E 'binary(tutti) & test(/^<file>::/)'`)
  invece di `--test <file>`;
- con `cargo test` le prove di `tutti` condividono un processo: per questo i
  file che toccano lo stato del processo restano fuori.

## Alternative scartate

### Un eseguibile per file, collegato più in fretta

Un linker più veloce e l'informazione di debug fuori dagli eseguibili
(`split-debuginfo = "unpacked"`) riducono il costo di ogni collegamento, ma il
numero dei collegamenti resta quello dei file.

### Spostare le prove nei test unitari delle librerie

Le prove d'integrazione usano solo l'interfaccia pubblica del crate; dentro la
libreria vedrebbero anche quella privata, e ricompilerebbero la libreria a
ogni modifica di una prova.

## Verifica

`check-test-binari.mjs` con la sua autoprova; il numero delle prove elencate da
`cargo nextest list` resta lo stesso prima e dopo la riunione.
