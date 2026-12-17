import { afterEach, describe, expect, it, vi } from "vitest";
import { createDocWorkerClient, DocWorkerCallError, type DocWorkerCrash } from "./client";
import { createFakeDocWorker, FAKE_IMAGE, type FakeDocWorker } from "./fake-worker";
import type { DocSelection } from "./protocol";

const enc = new TextEncoder();
const dec = new TextDecoder();
const at = (off: number): DocSelection => ({
  anchor: { story: "body", path: [0], off },
  focus: { story: "body", path: [0], off },
});

function harness(options: Parameters<typeof createDocWorkerClient>[1] = {}, delayMs = 0) {
  const workers: FakeDocWorker[] = [];
  const client = createDocWorkerClient(() => {
    const worker = createFakeDocWorker({ delayMs });
    workers.push(worker);
    return worker;
  }, options);
  return { client, workers };
}

async function code(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(DocWorkerCallError);
    return (error as DocWorkerCallError).code;
  }
  throw new Error("expected a failure");
}

afterEach(() => {
  vi.useRealTimers();
});

describe("il client del worker dei documenti", () => {
  it("tiene in ordine i comandi di un documento e due documenti insieme", async () => {
    const { client } = harness();
    const d1 = await client.open(enc.encode("Ciao"));
    const d2 = await client.open(enc.encode("Altro"));
    expect(d1.pageCount).toBe(2);
    expect(d2.docId).not.toBe(d1.docId);

    // Partono insieme, arrivano nell'ordine in cui sono partiti.
    const first = client.cmd(d1.docId, at(4), "text.insert", { text: " " });
    const second = client.cmd(d1.docId, at(5), "text.insert", { text: "Fub" });
    const other = client.cmd(d2.docId, null, "caret.docEnd");
    expect((await first).revision).toBe(1);
    expect((await second).revision).toBe(2);
    expect((await other).revision).toBe(0);

    expect(dec.decode((await client.serialize(d1.docId)).bytes)).toBe("Ciao Fub");
    expect(dec.decode((await client.serialize(d2.docId)).bytes)).toBe("Altro");
    const page = await client.display(d1.docId, 0);
    expect(page.revision).toBe(2);
    expect(page.list.d).toHaveLength(1);
    client.dispose();
  });

  it("dà i byte di un'immagine per chiave, e null per una che il documento non ha", async () => {
    const { client } = harness();
    const doc = await client.open(enc.encode("Ciao"));
    expect(await client.media(doc.docId, FAKE_IMAGE)).toEqual(new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
    expect(await client.media(doc.docId, "nessuna.png")).toBeNull();
    await client.close(doc.docId);
    // Un documento chiuso non è un'immagine mancante: è un errore.
    expect(await code(client.media(doc.docId, FAKE_IMAGE))).toBe("handle");
    client.dispose();
  });

  it("dà gli errori del ponte con la loro parola", async () => {
    const { client } = harness();
    const doc = await client.open(enc.encode("Ciao"));
    expect(await code(client.cmd(doc.docId, null, "non.esiste"))).toBe("command");
    expect(await code(client.display(doc.docId, 5))).toBe("page");
    await client.close(doc.docId);
    // Dopo la chiusura il documento non c'è più, e la chiamata non parte.
    expect(await code(client.cmd(doc.docId, null, "format.bold"))).toBe("handle");
    expect(await code(client.display(999, 0))).toBe("handle");
    client.dispose();
  });

  it("una trappola del modulo è una caduta: lo dice e alla chiamata dopo parte un worker nuovo", async () => {
    const crashes: DocWorkerCrash[] = [];
    const { client, workers } = harness({ onCrash: (crash) => crashes.push(crash) });
    const old = await client.open(enc.encode("Vecchio"));
    workers[0]!.simulateTrap("unreachable");
    expect(await code(client.cmd(old.docId, null, "format.bold"))).toBe("trap");
    expect(crashes).toEqual([{ reason: "trap", message: "the engine stopped: unreachable" }]);
    expect(workers[0]!.listenerCount()).toBe(0);

    const fresh = await client.open(enc.encode("Nuovo"));
    expect(client.generation()).toBe(2);
    expect(workers).toHaveLength(2);
    // Il ponte nuovo ricomincia dallo stesso handle; il documento vecchio
    // risponde `trap` e non arriva mai al documento nuovo.
    expect(workers[1]!.openDocIds()).toEqual([1]);
    expect(await code(client.cmd(old.docId, at(0), "text.insert", { text: "X" }))).toBe("trap");
    expect(dec.decode((await client.serialize(fresh.docId)).bytes)).toBe("Nuovo");
    client.dispose();
  });

  it("un worker che cade fa fallire le chiamate in volo", async () => {
    const crashes: DocWorkerCrash[] = [];
    const { client, workers } = harness({ onCrash: (crash) => crashes.push(crash) }, 20);
    const doc = await client.open(enc.encode("Ciao"));
    const inFlight = client.display(doc.docId, 0);
    workers[0]!.simulateCrash("out of memory");
    expect(await code(inFlight)).toBe("trap");
    expect(crashes).toEqual([{ reason: "worker", message: "out of memory" }]);
    expect(await code(client.display(doc.docId, 0))).toBe("trap");
    client.dispose();
  });

  it("il modulo che non si scarica dà load_failed, e la chiamata dopo riprova", async () => {
    const { client, workers } = harness();
    const first = client.open(enc.encode("Ciao"));
    workers[0]!.failLoad(1);
    expect(await code(first)).toBe("load_failed");
    expect((await client.open(enc.encode("Ciao"))).pageCount).toBe(2);
    expect(client.generation()).toBe(1);
    client.dispose();
  });

  it("dice «sto preparando» solo se il primo avvio tarda", async () => {
    vi.useFakeTimers();
    const preparing: boolean[] = [];
    const { client } = harness({ onPreparing: (on) => preparing.push(on) }, 300);
    const opening = client.open(enc.encode("Ciao"));
    await vi.advanceTimersByTimeAsync(149);
    expect(preparing).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(preparing).toEqual([true]);
    await vi.advanceTimersByTimeAsync(150);
    await opening;
    expect(preparing).toEqual([true, false]);
    // Col worker già su, niente avviso.
    const again = client.open(enc.encode("Altro"));
    await vi.advanceTimersByTimeAsync(300);
    await again;
    expect(preparing).toEqual([true, false]);
    client.dispose();
  });

  it("smontato, non tiene ascoltatori e ignora le risposte che arrivano dopo", async () => {
    vi.useFakeTimers();
    const preparing: boolean[] = [];
    const { client, workers } = harness({ onPreparing: (on) => preparing.push(on) }, 300);
    const opening = client.open(enc.encode("Ciao"));
    client.dispose();
    expect(await code(opening)).toBe("closed");
    await vi.advanceTimersByTimeAsync(1000);
    expect(preparing).toEqual([]);
    expect(workers[0]!.listenerCount()).toBe(0);
    expect(await code(client.open(enc.encode("Dopo")))).toBe("closed");
    expect(workers).toHaveLength(1);
  });
});
