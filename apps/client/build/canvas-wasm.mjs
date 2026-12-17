// Il nucleo della lavagna come modulo WebAssembly (D-2 (a) del piano N3): il
// modulo virtuale `virtual:fub-canvas-wasm` esporta `loadCanvasWasm()` (i byte
// del modulo) e `canvasWasmHash`. Il passo, comune col ponte dei documenti, è
// in `rust-wasm.mjs`; il comando è quello della pagina
// `docs/reference/canvas-operations.md` § «WebAssembly», con il suo
// `CARGO_TARGET_DIR` (`target/canvas-wasm` nella radice del repository).
// `vite build` lo compila sempre e lo emette fra gli asset anche prima che un
// modulo lo importi.

import { buildRustWasm, RustWasmBuildError, rustWasmPlugin } from "./rust-wasm.mjs";

export { describeSize, isMissingTarget, REPO_ROOT } from "./rust-wasm.mjs";

export const VIRTUAL_ID = "virtual:fub-canvas-wasm";

/** L'errore del passo: lo stesso di ogni modulo Rust del client. */
export const CanvasWasmBuildError = RustWasmBuildError;

/** @type {import("./rust-wasm.mjs").RustWasmSpec} */
const SPEC = {
  name: "canvas",
  crate: "fub-canvas-wasm",
  what: "il nucleo della lavagna",
  sources: ["crates/fub-canvas-core", "crates/fub-canvas-wasm"],
  eager: true,
};

/**
 * Compila il modulo e ne dà i byte.
 *
 * @param {import("./rust-wasm.mjs").RustWasmBuildOptions} [options]
 */
export function buildCanvasWasm(options = {}) {
  return buildRustWasm(SPEC, options);
}

/**
 * Il plugin di Vite.
 *
 * @param {import("./rust-wasm.mjs").RustWasmBuildOptions} [options] come `buildCanvasWasm`
 * @returns {import("vite").Plugin}
 */
export function canvasWasm(options = {}) {
  return rustWasmPlugin(SPEC, options);
}
