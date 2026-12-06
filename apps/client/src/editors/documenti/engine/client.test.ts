import { describe, expect, it, vi } from "vitest";
import { createDocWorkerClient, DocWorkerCallError } from "./client";
import { createFakeDocWorker, type FakeDocWorker } from "./fake-worker";

describe("editors/documenti/engine/client (Piano 7 T17)", () => {
  it("esegue comandi in ordine per documento, serializza, rifiuta comandi sconosciuti o dopo close e riavvia dopo crash", async () => {
    const workers: FakeDocWorker[] = [];
    const onCrash = vi.fn();
    const client = createDocWorkerClient(
      () => {
        const w = createFakeDocWorker();
        workers.push(w);
        return w;
      },
      { onCrash },
    );

    const enc = new TextEncoder();
    const dec = new TextDecoder();

    // Due documenti aperti insieme
    const d1 = await client.open(enc.encode("Ciao"));
    const d2 = await client.open(enc.encode("Altro"));
    expect(d1.pageCount).toBe(2);
    expect(d2.docId).not.toBe(d1.docId);

    // Comandi in coda ordinata sullo stesso documento
    const p1 = client.cmd(d1.docId, "p1", { anchor: 4, head: 4 }, "edit.insertText", " ");
    const p2 = client.cmd(d1.docId, "p1", { anchor: 5, head: 5 }, "edit.insertText", "Fub");
    await Promise.all([p1, p2]);

    const saved = await client.serialize(d1.docId);
    expect(dec.decode(saved.bytes)).toBe("Ciao Fub");

    const list = await client.display(d1.docId, 0);
    expect(list.ops[0]?.text).toBe("Ciao Fub");

    // Comando sconosciuto -> errore tipato
    await expect(
      client.cmd(d1.docId, "p1", { anchor: 0, head: 0 }, "non.esiste"),
    ).rejects.toMatchObject({ code: "unknown_command" });

    // Chiude d1 -> un cmd dopo close dà errore tipato "closed"
    expect(await client.close(d1.docId)).toBe(true);
    await expect(
      client.cmd(d1.docId, "p1", { anchor: 0, head: 0 }, "format.bold"),
    ).rejects.toBeInstanceOf(DocWorkerCallError);

    // Crash del worker -> emette onCrash e alla chiamata seguente riparte un worker nuovo
    expect(client.generation()).toBe(1);
    workers[0]!.simulateCrash("out of memory");
    expect(onCrash).toHaveBeenCalledTimes(1);

    const d3 = await client.open(enc.encode("Nuovo"));
    expect(client.generation()).toBe(2);
    expect(d3.pageCount).toBe(2);

    // Smontaggio pulito
    client.dispose();
    await expect(client.open(enc.encode("Dopo"))).rejects.toMatchObject({ code: "closed" });
  });
});
