// L'ingresso del worker del motore dei documenti (piano dell'editor Word,
// T17): solo l'aggancio a `self`, la regola è in `worker-core.ts`. Lo crea
// `load.ts` con `new Worker(new URL("./worker.ts", import.meta.url), { type:
// "module" })`, mai da un `blob:`.
//
// Il modulo già compilato arriva dalla finestra, se un worker di prima l'ha
// fatto. Altrimenti si scarica e si compila qui, con `compileStreaming`, e si
// dà alla finestra per i worker che verranno. Se non si
// compila (la CSP della WebView può vietarlo nel worker anche quando la
// finestra lo permette), il worker manda i byte alla finestra, che lo compila
// e gli rimanda il `WebAssembly.Module`.

import { docxWasmUrl, loadDocxWasm } from "virtual:fub-docx-wasm";
import type { DocWorkerInbound, DocWorkerOutbound } from "./protocol";
import { asDocxExports, createDocWorkerCore } from "./worker-core";
import { fetchLocal } from "../../core/local-fetch";

interface WorkerScope {
  postMessage(message: DocWorkerOutbound, transfer?: Transferable[]): void;
  addEventListener(type: "message", listener: (event: MessageEvent<DocWorkerInbound>) => void): void;
}

const scope = self as unknown as WorkerScope;

/** Il modulo che la finestra aveva già. */
let given: WebAssembly.Module | null = null;

/** Chi aspetta il modulo compilato dalla finestra. */
let waiting: { resolve(module: WebAssembly.Module): void; reject(error: Error): void } | null = null;

function compiledByWindow(bytes: ArrayBuffer, reason: string): Promise<WebAssembly.Module> {
  return new Promise((resolve, reject) => {
    waiting = { resolve, reject };
    scope.postMessage({ kind: "needModule", reason, bytes }, [bytes]);
  });
}

async function compiled(): Promise<WebAssembly.Module> {
  if (given) return given;
  const module = await compile();
  try {
    scope.postMessage({ kind: "compiled", module });
  } catch {
    // Una WebView che non passa i moduli: il prossimo worker lo ricompila.
  }
  return module;
}

async function compile(): Promise<WebAssembly.Module> {
  if (docxWasmUrl !== null && typeof WebAssembly.compileStreaming === "function") {
    try {
      return await WebAssembly.compileStreaming(fetchLocal(docxWasmUrl));
    } catch {
      // Un tipo MIME diverso da `application/wasm`, o la CSP: si riprova coi
      // byte, e se non si compila neanche così lo fa la finestra.
    }
  }
  const source = await loadDocxWasm();
  try {
    return await WebAssembly.compile(source);
  } catch (error) {
    return compiledByWindow(ownBytes(source), error instanceof Error ? error.message : String(error));
  }
}

/** I byte in un buffer tutto loro, da trasferire. */
function ownBytes(source: BufferSource): ArrayBuffer {
  if (source instanceof ArrayBuffer) return source;
  return new Uint8Array(source.buffer, source.byteOffset, source.byteLength).slice().buffer;
}

const core = createDocWorkerCore({
  instantiate: async () => asDocxExports((await WebAssembly.instantiate(await compiled(), {})).exports),
});

scope.addEventListener("message", (event) => {
  const message = event.data;
  if (message.kind === "call") {
    void core(message).then(({ reply, transfer }) => scope.postMessage(reply, transfer));
    return;
  }
  const pending = waiting;
  waiting = null;
  if (!pending) {
    if (message.kind === "module") given = message.module;
    return;
  }
  if (message.kind === "module") pending.resolve(message.module);
  else pending.reject(new Error(message.message));
});
