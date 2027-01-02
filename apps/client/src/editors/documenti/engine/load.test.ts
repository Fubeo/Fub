import { describe, expect, it, vi } from "vitest";
import { createDocWorkerPort, type DocWorkerLike } from "./load";
import type { DocWorkerInbound, DocWorkerOutbound, DocWorkerReply } from "./protocol";

/** Un worker finto: registra ciò che riceve e lascia mandare messaggi ed errori. */
function fakeWorker() {
  const listeners = new Map<string, Set<(event: never) => void>>();
  const sent: DocWorkerInbound[] = [];
  let terminated = false;
  const worker: DocWorkerLike = {
    postMessage(message: DocWorkerInbound) {
      sent.push(message);
    },
    addEventListener(type: string, listener: (event: never) => void) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(listener);
    },
    removeEventListener(type: string, listener: (event: never) => void) {
      listeners.get(type)?.delete(listener);
    },
    terminate() {
      terminated = true;
    },
  };
  const fire = (type: string, event: unknown): void => {
    for (const listener of [...(listeners.get(type) ?? [])]) listener(event as never);
  };
  return {
    worker,
    sent,
    count: () => [...listeners.values()].reduce((n, set) => n + set.size, 0),
    terminated: () => terminated,
    send: (data: DocWorkerOutbound) => fire("message", { data }),
    fail: (message?: string) => fire("error", { type: "error", message }),
  };
}

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("la porta verso il worker vero", () => {
  it("passa le chiamate e le risposte", () => {
    const fake = fakeWorker();
    const port = createDocWorkerPort({ makeWorker: () => fake.worker });
    const replies: DocWorkerReply[] = [];
    port.onMessage((reply) => replies.push(reply));
    port.post({ kind: "call", id: 1, request: { type: "caret", docId: 1, selection: null } });
    expect(fake.sent).toEqual([{ kind: "call", id: 1, request: { type: "caret", docId: 1, selection: null } }]);
    const reply: DocWorkerReply = { kind: "reply", id: 1, ok: false, error: { code: "handle", message: "no" } };
    fake.send(reply);
    expect(replies).toEqual([reply]);
    port.terminate();
  });

  it("compila il modulo nella finestra quando il worker non ci riesce", async () => {
    const fake = fakeWorker();
    const module = {} as WebAssembly.Module;
    const compile = vi.fn(async () => module);
    const port = createDocWorkerPort({ makeWorker: () => fake.worker, compile, store: { module: null } });
    const bytes = new ArrayBuffer(8);
    fake.send({ kind: "needModule", reason: "CompileError: refused by CSP", bytes });
    await settle();
    expect(compile).toHaveBeenCalledWith(bytes);
    expect(fake.sent).toEqual([{ kind: "module", module }]);

    compile.mockRejectedValueOnce(new Error("refused here too"));
    fake.send({ kind: "needModule", reason: "CompileError: refused by CSP", bytes });
    await settle();
    expect(fake.sent[1]).toEqual({
      kind: "moduleFailed",
      message: "CompileError: refused by CSP; in the window too: refused here too",
    });
    port.terminate();
  });

  it("il modulo che un worker ha compilato va ai worker di dopo, prima delle chiamate", () => {
    const store = { module: null };
    const first = fakeWorker();
    const second = fakeWorker();
    const module = {} as WebAssembly.Module;
    const one = createDocWorkerPort({ makeWorker: () => first.worker, store });
    expect(first.sent).toEqual([]);
    first.send({ kind: "compiled", module });
    one.terminate();
    const two = createDocWorkerPort({ makeWorker: () => second.worker, store });
    two.post({ kind: "call", id: 1, request: { type: "caret", docId: 1, selection: null } });
    expect(second.sent.map((message) => message.kind)).toEqual(["module", "call"]);
    expect(second.sent[0]).toEqual({ kind: "module", module });
    two.terminate();
  });

  it("se la finestra non può passare il modulo, il worker lo sa e non aspetta per sempre", async () => {
    const fake = fakeWorker();
    const post = fake.worker.postMessage;
    fake.worker.postMessage = (message, transfer) => {
      if (message.kind === "module") throw new Error("could not be cloned");
      post(message, transfer);
    };
    const store = { module: null };
    const compile = async () => ({}) as WebAssembly.Module;
    const port = createDocWorkerPort({ makeWorker: () => fake.worker, compile, store });
    fake.send({ kind: "needModule", reason: "refused by CSP", bytes: new ArrayBuffer(8) });
    await settle();
    expect(fake.sent).toEqual([{ kind: "moduleFailed", message: "refused by CSP; in the window too: could not be cloned" }]);
    port.terminate();
    // Il documento dopo si apre lo stesso: il suo worker il modulo se lo compila.
    expect(() => createDocWorkerPort({ makeWorker: () => fake.worker, compile, store }).terminate()).not.toThrow();
  });

  it("un errore del worker arriva a chi ascolta, col suo perché o con uno di ripiego", () => {
    const fake = fakeWorker();
    const port = createDocWorkerPort({ makeWorker: () => fake.worker });
    const errors: string[] = [];
    port.onError((error) => errors.push(error.message));
    fake.fail("out of memory");
    fake.fail();
    expect(errors).toEqual(["out of memory", "the worker failed (error)"]);
    port.terminate();
  });

  it("chiusa, toglie i suoi ascoltatori, ferma il worker e non manda più niente", async () => {
    const fake = fakeWorker();
    let finish: (module: WebAssembly.Module) => void = () => {};
    const port = createDocWorkerPort({
      makeWorker: () => fake.worker,
      compile: () => new Promise((resolve) => (finish = resolve)),
      store: { module: null },
    });
    const replies = vi.fn();
    port.onMessage(replies);
    fake.send({ kind: "needModule", reason: "x", bytes: new ArrayBuffer(1) });
    expect(fake.count()).toBe(3);
    port.terminate();
    expect(fake.count()).toBe(0);
    expect(fake.terminated()).toBe(true);
    // La compilazione che finisce dopo non scrive a un worker fermo.
    finish({} as WebAssembly.Module);
    await settle();
    port.post({ kind: "call", id: 2, request: { type: "caret", docId: 1, selection: null } });
    expect(fake.sent).toEqual([]);
    expect(replies).not.toHaveBeenCalled();
  });
});
