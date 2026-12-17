// Il ponte dei documenti (`crates/fub-docx-wasm`, ADR 0255) come modulo
// WebAssembly del worker del motore: il modulo virtuale
// `virtual:fub-docx-wasm` esporta `docxWasmUrl` (da dove il worker lo
// scarica), `loadDocxWasm()` (i byte) e `docxWasmHash`. Il passo è quello di
// `rust-wasm.mjs`, con il suo `CARGO_TARGET_DIR` (`target/docx-wasm`).
//
// Il motore intero, con LTO, si compila in minuti: `vite build` lo fa solo
// quando un modulo importa quello virtuale (il worker), e Vitest solo per le
// prove col motore vero (`*.motore.test.ts`, con `FUB_DOCX_WASM=1`).
// `.github/scripts/check-docx-wasm.mjs` compila con la stessa funzione, così
// la CI prova lo stesso modulo che il client carica; con `--salva` lo lascia
// anche, con la sua impronta, ai job dei banchi (`FUB_PRECOMPILED_WASM`, vedi
// `rust-wasm.mjs`), che non lo compilano un'altra volta.

import { buildRustWasm, rustWasmPlugin, savePrecompiled, sourcesDigest } from "./rust-wasm.mjs";

/** @type {import("./rust-wasm.mjs").RustWasmSpec} */
const SPEC = {
  name: "docx",
  crate: "fub-docx-wasm",
  what: "il motore dei documenti",
  sources: ["crates/fub-docx-wasm", "vendor/wordcraft", "vendor/craft-libs"],
  eager: false,
  env: {
    // `zip` vuole `getrandom` (almeno 0.4.4: la 0.4.3 non si compila con un
    // altro backend) con `wasm_js` su ogni wasm32, che importa
    // `crypto.getRandomValues` da JavaScript. Il ponte non ne ha bisogno: il
    // motore usa numeri casuali solo per i salvataggi cifrati e per le
    // cartelle d'estrazione su disco, e nel client non ci sono. Con questo
    // backend una richiesta di numeri casuali è un errore, non un import.
    CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUSTFLAGS: '--cfg getrandom_backend="unsupported"',
  },
};

/**
 * Compila il modulo e ne dà i byte.
 *
 * @param {import("./rust-wasm.mjs").RustWasmBuildOptions} [options]
 */
export function buildDocxWasm(options = {}) {
  return buildRustWasm(SPEC, options);
}

/**
 * Scrive in `dir` il modulo compilato e la sua impronta, per chi lo legge con
 * `FUB_PRECOMPILED_WASM`.
 *
 * @param {{ bytes: Buffer, hash: string }} built ciò che `buildDocxWasm` ha dato
 * @param {string} dir la cartella
 */
export function saveDocxWasm(built, dir) {
  return savePrecompiled(SPEC, built, dir);
}

/** L'impronta dei sorgenti del motore (`sourcesDigest`), senza compilare. */
export function docxSourcesDigest() {
  return sourcesDigest(SPEC);
}

/**
 * Il plugin di Vite.
 *
 * @param {import("./rust-wasm.mjs").RustWasmBuildOptions} [options] come `buildDocxWasm`
 * @returns {import("vite").Plugin}
 */
export function docxWasm(options = {}) {
  return rustWasmPlugin(SPEC, options);
}
