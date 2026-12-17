// La finestra verso il worker vero del motore dei documenti (piano
// dell'editor Word, T17): crea il worker e lo adatta a `DocWorkerPort`, la
// porta che il client usa anche col worker finto delle prove.
//
// Se il worker non riesce a compilare il modulo (la CSP di WebKitGTK), manda
// i byte con `needModule`: la finestra lo compila e gli rimanda il
// `WebAssembly.Module`, oppure `moduleFailed` con il perché, e le chiamate
// rispondono `load_failed`. La finestra non importa mai il modulo virtuale:
// così l'asset del motore resta uno, quello del worker.

import { openLifetime } from "../../../ui/lifetime";
import type { DocWorkerInbound, DocWorkerOutbound, DocWorkerPort, DocWorkerReply } from "./protocol";

/** Il worker, stretto a ciò che serve (un `Worker` vero, o uno finto nelle prove). */
export interface DocWorkerLike {
  postMessage(message: DocWorkerInbound, transfer?: Transferable[]): void;
  addEventListener(type: "message", listener: (event: MessageEvent<DocWorkerOutbound>) => void): void;
  addEventListener(type: "error" | "messageerror", listener: (event: Event) => void): void;
  removeEventListener(type: "message", listener: (event: MessageEvent<DocWorkerOutbound>) => void): void;
  removeEventListener(type: "error" | "messageerror", listener: (event: Event) => void): void;
  terminate(): void;
}

export interface DocWorkerPortOptions {
  /** Il worker (predefinito: quello di `worker.ts`). */
  readonly makeWorker?: () => DocWorkerLike;
  /** Compila il modulo nella finestra (predefinito: `WebAssembly.compile`). */
  readonly compile?: (bytes: ArrayBuffer) => Promise<WebAssembly.Module>;
}

function defaultWorker(): DocWorkerLike {
  return new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }) as unknown as DocWorkerLike;
}

/** Il perché di un errore del worker, che il browser dà come `ErrorEvent` o niente. */
function describe(event: Event): string {
  const message = (event as ErrorEvent).message;
  return typeof message === "string" && message !== "" ? message : `the worker failed (${event.type})`;
}

export function createDocWorkerPort(options: DocWorkerPortOptions = {}): DocWorkerPort {
  const worker = (options.makeWorker ?? defaultWorker)();
  const compile = options.compile ?? ((bytes: ArrayBuffer) => WebAssembly.compile(bytes));
  const life = openLifetime();
  const replies = new Set<(reply: DocWorkerReply) => void>();
  const failures = new Set<(error: Error) => void>();
  let closed = false;

  const onMessage = (event: MessageEvent<DocWorkerOutbound>): void => {
    if (closed) return;
    const message = event.data;
    if (message.kind === "reply") {
      for (const handler of [...replies]) handler(message);
      return;
    }
    compile(message.bytes).then(
      (module) => {
        if (!closed) worker.postMessage({ kind: "module", module });
      },
      (error: unknown) => {
        if (closed) return;
        const why = error instanceof Error ? error.message : String(error);
        worker.postMessage({ kind: "moduleFailed", message: `${message.reason}; in the window too: ${why}` });
      },
    );
  };
  const onFailure = (event: Event): void => {
    if (closed) return;
    const error = new Error(describe(event));
    for (const handler of [...failures]) handler(error);
  };
  worker.addEventListener("message", onMessage);
  worker.addEventListener("error", onFailure);
  worker.addEventListener("messageerror", onFailure);
  life.add(() => {
    worker.removeEventListener("message", onMessage);
    worker.removeEventListener("error", onFailure);
    worker.removeEventListener("messageerror", onFailure);
  });

  return {
    post(envelope, transfer) {
      if (!closed) worker.postMessage(envelope, transfer ?? []);
    },
    onMessage(handler) {
      replies.add(handler);
      return () => replies.delete(handler);
    },
    onError(handler) {
      failures.add(handler);
      return () => failures.delete(handler);
    },
    terminate() {
      if (closed) return;
      closed = true;
      life.close();
      replies.clear();
      failures.clear();
      worker.terminate();
    },
  };
}
