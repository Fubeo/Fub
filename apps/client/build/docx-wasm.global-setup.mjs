// Vitest, con `FUB_DOCX_WASM=1`: il motore dei documenti si compila una volta,
// prima che partano le prove col motore vero (`*.motore.test.ts`), e non
// dentro il tempo massimo della prima che lo importa (il perché è in
// `canvas-wasm.global-setup.mjs`). Qui una build fallita ferma la corsa: le
// sole prove che la chiedono sono quelle del motore.

import { describeSize } from "./rust-wasm.mjs";
import { buildDocxWasm } from "./docx-wasm.mjs";

export async function setup() {
  const started = performance.now();
  const { bytes } = await buildDocxWasm();
  const seconds = ((performance.now() - started) / 1000).toFixed(1);
  console.log(`fub-docx-wasm: ${describeSize(bytes)} in ${seconds} s, prima delle prove`);
}
