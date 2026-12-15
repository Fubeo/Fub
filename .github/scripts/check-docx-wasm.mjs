#!/usr/bin/env node
// Il ponte dei documenti (`crates/fub-docx-wasm`) si compila in un modulo
// WebAssembly che non importa niente (ADR 0255): il worker del client lo
// istanzia con un oggetto d'import vuoto, quindi il motore non ha né disco,
// né rete, né orologio, né numeri casuali, né JavaScript. Una dipendenza che
// porta un import (`getrandom` con `wasm_js`, `js-sys`, `wasm-bindgen`) rompe
// questa promessa senza che nessun test nativo se ne accorga: qui il modulo
// si compila davvero, come lo compilerà il client, e si leggono i suoi import
// e le sue funzioni.
//
// Uso:
//   node .github/scripts/check-docx-wasm.mjs
// Serve `cargo` con il bersaglio `wasm32-unknown-unknown`. Exit code 1 se il
// modulo non si fa, importa qualcosa o non esporta una funzione del ponte.

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";

const TARGET = "wasm32-unknown-unknown";
const targetDir = path.resolve(process.env.FUB_DOCX_WASM_TARGET_DIR ?? "target/docx-wasm");

/** Le funzioni dell'interfaccia C (`crates/fub-docx-wasm/src/abi.rs`). */
export const EXPORTS = [
  "fub_alloc", "fub_free", "fub_add_font", "fub_open", "fub_cmd", "fub_display", "fub_hit", "fub_caret",
  "fub_page_count", "fub_page_size", "fub_serialize", "fub_fonts_needed", "fub_close", "fub_out_ptr", "fub_out_len",
];

const build = spawnSync(
  "cargo",
  ["rustc", "-p", "fub-docx-wasm", "--lib", "--release", "--locked", "--target", TARGET, "--crate-type", "cdylib"],
  {
    stdio: "inherit",
    env: {
      ...process.env,
      CARGO_TARGET_DIR: targetDir,
      // Le opzioni del modulo del client, come per la lavagna
      // (`apps/client/build/canvas-wasm.mjs`).
      CARGO_PROFILE_RELEASE_OPT_LEVEL: "s",
      CARGO_PROFILE_RELEASE_LTO: "true",
      CARGO_PROFILE_RELEASE_PANIC: "abort",
      CARGO_PROFILE_RELEASE_STRIP: "true",
      CARGO_PROFILE_RELEASE_CODEGEN_UNITS: "1",
      // `zip` vuole `getrandom` (almeno 0.4.4: la 0.4.3 non si compila con un
      // altro backend) con `wasm_js` su ogni wasm32, che importa
      // `crypto.getRandomValues` da JavaScript. Il ponte non ne ha bisogno: il
      // motore usa numeri casuali solo per i salvataggi cifrati e per le
      // cartelle d'estrazione su disco, e nel client non ci sono. Con questo
      // backend una richiesta di numeri casuali è un errore, non un import.
      CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUSTFLAGS: '--cfg getrandom_backend="unsupported"',
    },
  },
);
if (build.status !== 0) {
  console.error(`fub-docx-wasm: cargo è uscito con ${String(build.status)}`);
  process.exit(1);
}

const bytes = readFileSync(path.join(targetDir, TARGET, "release", "fub_docx_wasm.wasm"));
const module = new WebAssembly.Module(bytes);
const imports = WebAssembly.Module.imports(module);
const exported = new Set(WebAssembly.Module.exports(module).map((e) => e.name));
const errors = [];
for (const one of imports) errors.push(`importa ${one.module}.${one.name} (${one.kind}): il ponte non deve importare niente`);
for (const name of EXPORTS) if (!exported.has(name)) errors.push(`non esporta ${name}`);
if (!exported.has("memory")) errors.push("non esporta la sua memoria");

const kib = (n) => `${(n / 1024).toFixed(1)} KiB`;
console.log(`fub-docx-wasm: ${kib(bytes.length)}, ${kib(gzipSync(bytes, { level: 9 }).length)} compressi, ${imports.length} import`);
if (errors.length > 0) {
  for (const error of errors) console.error(`  ✗ ${error}`);
  process.exit(1);
}
