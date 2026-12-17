// Il modulo virtuale del plugin `build/docx-wasm.mjs`: il ponte dei documenti
// compilato dai sorgenti di adesso. Lo importa soltanto il worker
// (`worker.ts`), e le prove col motore vero (`*.motore.test.ts`).
declare module "virtual:fub-docx-wasm" {
  /** I primi 16 caratteri esadecimali dello SHA-256 del modulo. */
  export const docxWasmHash: string;
  /** Da dove il browser scarica il modulo; `null` sotto Vitest, che lo legge dal disco. */
  export const docxWasmUrl: string | null;
  /** I byte del modulo `.wasm`. */
  export function loadDocxWasm(): Promise<BufferSource>;
}
