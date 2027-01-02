# Contribuire a Fub

Questo documento è la fonte autorevole per il ciclo locale, la forma dei
contributi e i controlli da eseguire. Le regole architetturali sono spiegate in
[`docs/architecture/`](docs/architecture/overview.md).

## Prerequisiti

- Rust 1.95;
- Node.js 22 (almeno 22.12.0);
- npm e il lockfile committato;
- Tauri CLI v2 per avviare l'app desktop;
- dipendenze di sistema richieste da Tauri;
- `cargo-deny` soltanto per il controllo della supply chain;
- target `wasm32-wasip2` per i test completi del runtime WASM.
- target `wasm32-unknown-unknown` per il client: `npm test`, `npm run build` e
  `npm run dev` compilano il nucleo della lavagna (`crates/fub-canvas-wasm`) in
  un modulo `.wasm` con cargo, e senza il target si fermano con il comando che
  lo installa (`rustup target add wasm32-unknown-unknown`).

Usa `npm ci`, non sostituire npm con un altro package manager.

## Ciclo locale

Lo stesso ciclo sta in un comando solo, `scripts/check.sh`: fa quello che la
CI fa su Linux, banchi esclusi, e stampa una riga per passo. Con `--rapido`
controlla soltanto ciò che il diff tocca e i crate che lo usano, più i test di
`fub-abi`, che leggono i sorgenti di ogni crate e i documenti; con `--banchi`
aggiunge i banchi del client. `check-locale-loop.mjs` verifica che contenga
ogni comando del blocco `ci-required` qui sotto.

Un file del client che un crate nomina nei suoi test (le porte di
`host/ipc.ts`, gli specchi TS dei tipi) fa girare con `--rapido` anche i test
di quel crate.

I comandi uno per uno, dalla radice:

```bash
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace --no-fail-fast
cargo deny check
node .github/scripts/sbom.mjs --out fub-sbom.spdx.json
```

L'ultimo scrive la SBOM Rust in SPDX 2.3 e fallisce se non corrisponde a
`Cargo.lock`. La CI fa girare gli stessi test con `cargo nextest run --profile ci`, che li distribuisce
anche fra un eseguibile e l'altro, più gli esempi della documentazione con
`cargo test --doc`. I fuzzer del Markdown girano a 2000 casi; per la prova a
fondo si passano `FUB_FUZZ_CASI=20000` e `FUB_FUZZ_TRASFERIMENTO=20000`, che la
CI usa nella corsa settimanale e quando la si lancia a mano con
`fuzz_completo`.

Dentro `apps/client/`:

```bash
npm ci
npm run typecheck
npm test
npm run build
npm run bench:a11y
npm run bench:verify
npm run bench:motion
npm run bench:conformita
npm run bench:animazioni
npm run bench:fidelity
npm run bench:grid
npm run bench:graph-scale -- --nodes 2000 --seed 6 --cycles 3
npm run bench:graph-scale -- --nodes 10000 --seed 6 --cycles 1 --soak-windows 8
npm run bench:graph-scale -- --nodes 10000 --seed 6 --cycles 1 --soak-windows 16
```

Per la documentazione (il render dei Mermaid usa Mermaid e Playwright di
`apps/client`, dopo il suo `npm ci`):

```bash
node .github/scripts/check-doc-links.mjs
node .github/scripts/check-doc-orphans.mjs
node .github/scripts/check-doc-size.mjs
node .github/scripts/check-source-size.mjs
node .github/scripts/check-avvisi.mjs
node --test packaging/licenze/licenze.test.mjs
node .github/scripts/check-mermaid.mjs --render
node .github/scripts/check-markdown-style.mjs
node .github/scripts/check-prose.mjs
node .github/scripts/check-tables.mjs
node .github/scripts/check-locale-loop.mjs
```

I comandi seguenti costituiscono il nucleo che deve rimanere presente in CI.

<!-- ci-required:start -->
```text
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo nextest run --workspace --no-fail-fast --profile ci
cargo test --workspace --doc --no-fail-fast
npm run typecheck
npm test
npm run build
npm run bench:grid
npm run bench:lampo
node .github/scripts/check-host-workspace-boundary.mjs
node .github/scripts/check-error-literals.mjs
node .github/scripts/check-rust-comments.mjs
node .github/scripts/check-codemirror-boundary.mjs
node .github/scripts/check-tabella-boundary.mjs
node .github/scripts/check-inline-theme.mjs
node .github/scripts/check-doc-links.mjs
node .github/scripts/check-doc-orphans.mjs
node .github/scripts/check-doc-size.mjs
node .github/scripts/check-source-size.mjs
node .github/scripts/check-avvisi.mjs
node --test packaging/licenze/licenze.test.mjs
node .github/scripts/check-markdown-style.mjs
node .github/scripts/check-mermaid.mjs --render
node .github/scripts/check-prose.mjs
node .github/scripts/check-tables.mjs
node .github/scripts/check-locale-loop.mjs
node .github/scripts/check-disegno-mappa.mjs
node tools/disegno-disco/elenco.mjs --check
node .github/scripts/baseline-dal-runner.mjs --self-test
node .github/scripts/prove-del-client.mjs --self-test
node .github/scripts/test-del-client-toccati.mjs --self-test
node .github/scripts/sbom.mjs --self-test
```
<!-- ci-required:end -->

Alcuni job eseguono controlli aggiuntivi per target, feature, supply chain,
baseline visuali e invarianti del repository. La fonte eseguibile resta
[`.github/workflows/`](.github/workflows/).

## Scegliere il test corretto

| Modifica | Verifica minima aggiuntiva |
|---|---|
| Contratto Rust o WIT | conformità, additività, frozen WIT e mirror TypeScript |
| Kernel o storage | test del crate e integrazione con `fub-testkit` |
| Provider | test con `MemoryHost` e, se attraversa il core, integrazione reale |
| Frontend | Vitest vicino al modulo, type-check e build |
| Tema o resa | generazione, verifica, banco visuale e accessibilità |
| Runtime WASM | build dell'esempio, test di permessi, limiti e teardown |
| Documentazione | tutti i guard documentali |

Un test focalizzato aiuta durante lo sviluppo. Prima della PR, una modifica
trasversale deve eseguire il ciclo completo pertinente.

## Branch, commit e pull request

Lavora su un branch dedicato. Non inserire modifiche non collegate nella stessa
PR.

Formato del commit:

```text
tipo(scope): frase in italiano
```

Tipi consigliati: `feat`, `fix`, `docs`, `refactor`, `perf`, `test`, `style`,
`ci`. La frase descrive il cambiamento, non l'elenco dei file.

La PR deve indicare:

- problema e risultato;
- confini o contratti toccati;
- test eseguiti;
- issue chiuse o collegate;
- migrazioni e compatibilità, quando esistono.

## Modificare il contratto

Prima di cambiare un tipo condiviso:

1. verifica che appartenga davvero a `fub-abi`;
2. aggiorna Rust, WIT e proiezioni necessarie;
3. preserva l'additività rispetto a `wit/frozen/`;
4. aggiorna i test di conformità;
5. descrivi la motivazione in un ADR se la scelta è costosa da invertire.

Non introdurre IPC dedicato quando un registro generico esprime già il caso.

## Modificare la documentazione

Segui
[`docs/development/documentation-style.md`](docs/development/documentation-style.md).

Una pagina canonica descrive il presente. Un lavoro aperto diventa una GitHub
Issue. Una decisione architetturale usa il template ADR. Non creare cartelle
`archive`, alias Markdown o verbali di implementazione. Chi consegna una
capacità grande la aggiunge alle capacità consegnate di
[`docs/project/status.md`](docs/project/status.md), con la pagina che la
descrive e, se un cancello misurato è passato, i numeri in
[`docs/misure/`](docs/misure/); il lavoro che resta ha la sua riga in
[`docs/TODO.md`](docs/TODO.md).

## Baseline visuali

Le baseline canoniche sono Linux-specifiche. Non committare differenze
generate su un altro sistema operativo. Quando il cambiamento è intenzionale,
rigenera nell'ambiente del runner, esamina il foglio di contatto e spiega la
variazione nella PR.
