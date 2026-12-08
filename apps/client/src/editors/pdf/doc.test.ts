// Prove per `editors/pdf/doc.ts` (T2): priorità, max 2 in volo, ritiro in coda/volo,
// risposta vecchia buttata (tag), sessione condivisa e chiusura all'ultimo release.
import { describe, expect, it, vi } from "vitest";
import type { PdfEngine } from "../media/pdf-engine";
import { openPdfDoc, PDF_PT, PdfTileError } from "./doc";

interface FakeBitmap {
  id: number;
  width: number;
  height: number;
  closed: boolean;
  close(): void;
}

function makeBitmap(id: number): ImageBitmap & FakeBitmap {
  const b: FakeBitmap = {
    id,
    width: 100,
    height: 100,
    closed: false,
    close() {
      this.closed = true;
    },
  };
  return b as ImageBitmap & FakeBitmap;
}

interface Flight {
  index: number;
  scale: number;
  cancelled: boolean;
  resolve(b: ImageBitmap): void;
  reject(err: Error): void;
}

function makeFakeEngine(pageCount = 3) {
  const flights: Flight[] = [];
  let maxConcurrent = 0;
  let current = 0;
  const destroy = vi.fn();
  const pageText = vi.fn(async (index: number) => [
    { s: `p${index}`, x: 10, y: 20, w: 30, h: 12, f: "sans", eol: true, a: 0 },
  ]);

  const engine: PdfEngine = {
    pageCount,
    async pageSize() {
      return [595, 842] as const;
    },
    async search() {
      return [];
    },
    async renderPage() {},
    async renderArea() {
      return true;
    },
    async renderText() {},
    pageText,
    renderTile(req) {
      let resolveFn!: (b: ImageBitmap) => void;
      let rejectFn!: (err: Error) => void;
      const flight: Flight = {
        index: req.index,
        scale: req.scale,
        cancelled: false,
        resolve(b) {
          current--;
          resolveFn(b);
        },
        reject(err) {
          current--;
          rejectFn(err);
        },
      };
      current++;
      if (current > maxConcurrent) maxConcurrent = current;
      flights.push(flight);
      const promise = new Promise<ImageBitmap>((resolve, reject) => {
        resolveFn = resolve;
        rejectFn = reject;
      });
      return {
        promise,
        cancel() {
          flight.cancelled = true;
        },
      };
    },
    destroy,
  };
  return { engine, flights, getMaxConcurrent: () => maxConcurrent, destroy, pageText };
}

async function waitReady(doc: ReturnType<typeof openPdfDoc>): Promise<void> {
  if (doc.state !== "loading") return;
  await new Promise<void>((resolve) => {
    const off = doc.subscribe((ev) => {
      if (ev === "state") {
        off();
        resolve();
      }
    });
  });
}

describe("editors/pdf/doc", () => {
  it("esporta PDF_PT = 96/72 e condivide una sola sessione fra due chiamanti fino all'ultimo release", async () => {
    expect(PDF_PT).toBeCloseTo(96 / 72, 6);
    const fake = makeFakeEngine(2);
    const open = vi.fn(async () => fake.engine);

    const a = openPdfDoc("doc-shared.pdf", open);
    const b = openPdfDoc("doc-shared.pdf", open);
    await waitReady(a);
    expect(open).toHaveBeenCalledTimes(1);
    expect(a.state).toBe("ready");
    expect(b.pageCount).toBe(2);

    a.release();
    expect(fake.destroy).not.toHaveBeenCalled();
    b.release();
    expect(fake.destroy).toHaveBeenCalledTimes(1);
  });

  it("rispetta la priorità (0 < 1 < 2) e serializza 1 richiesta in volo per il worker", async () => {
    const fake = makeFakeEngine(5);
    const doc = openPdfDoc("doc-prio.pdf", async () => fake.engine);
    await waitReady(doc);

    // La prima va subito in volo; le successive restano in coda per priorità.
    const r0 = doc.tile({ index: 0, scale: 1, x: 0, y: 0, w: 100, h: 100 }, 2);
    const r1 = doc.tile({ index: 1, scale: 1, x: 0, y: 0, w: 100, h: 100 }, 2);
    const rLow = doc.tile({ index: 2, scale: 1, x: 0, y: 0, w: 100, h: 100 }, 2);
    const rHigh = doc.tile({ index: 3, scale: 1, x: 0, y: 0, w: 100, h: 100 }, 0);
    const rMid = doc.tile({ index: 4, scale: 1, x: 0, y: 0, w: 100, h: 100 }, 1);

    expect(fake.flights.length).toBe(1);
    expect(fake.getMaxConcurrent()).toBe(1);

    // Chiudi la prima: deve partire rHigh (priorità 0, pagina 3).
    fake.flights[0]!.resolve(makeBitmap(0));
    await r0.promise;
    expect(fake.flights[1]!.index).toBe(3);

    // Chiudi rHigh: deve partire rMid (priorità 1, pagina 4).
    fake.flights[1]!.resolve(makeBitmap(3));
    await rHigh.promise;
    expect(fake.flights[2]!.index).toBe(4);

    // Chiudi rMid: parte r1 (priorità 2 FIFO, pagina 1).
    fake.flights[2]!.resolve(makeBitmap(4));
    await rMid.promise;
    expect(fake.flights[3]!.index).toBe(1);

    // Chiudi r1: parte rLow (priorità 2 FIFO, pagina 2).
    fake.flights[3]!.resolve(makeBitmap(1));
    await r1.promise;
    expect(fake.flights[4]!.index).toBe(2);

    fake.flights[4]!.resolve(makeBitmap(2));
    await rLow.promise;
    expect(fake.getMaxConcurrent()).toBe(1);
    doc.release();
  });

  it("ritira richieste in coda e in volo, chiudendo il bitmap arrivato dopo il ritiro", async () => {
    const fake = makeFakeEngine(3);
    const doc = openPdfDoc("doc-cancel.pdf", async () => fake.engine);
    await waitReady(doc);

    const f1 = doc.tile({ index: 0, scale: 1, x: 0, y: 0, w: 100, h: 100 }, 0);
    const f2 = doc.tile({ index: 1, scale: 1, x: 0, y: 0, w: 100, h: 100 }, 0);
    const queued = doc.tile({ index: 2, scale: 1, x: 0, y: 0, w: 100, h: 100 }, 1);

    // Ritiro in coda: risolve subito null e non parte mai.
    queued.cancel();
    expect(await queued.promise).toBeNull();

    // Ritiro in volo: chiama cancel() sul volo e chiude il bitmap se arriva comunque.
    f1.cancel();
    expect(fake.flights[0]!.cancelled).toBe(true);
    const lateBitmap = makeBitmap(99);
    fake.flights[0]!.resolve(lateBitmap);
    expect(await f1.promise).toBeNull();
    expect(lateBitmap.closed).toBe(true);

    fake.flights[1]!.resolve(makeBitmap(1));
    await f2.promise;
    expect(fake.flights.length).toBe(2);
    doc.release();
  });

  it("scarta e chiude una risposta vecchia con tag superato", async () => {
    const fake = makeFakeEngine(2);
    const doc = openPdfDoc("doc-tag.pdf", async () => fake.engine);
    await waitReady(doc);

    const oldReq = doc.tile({ index: 0, scale: 1, x: 0, y: 0, w: 100, h: 100, tag: 1 }, 0);
    const newReq = doc.tile({ index: 0, scale: 2, x: 0, y: 0, w: 100, h: 100, tag: 2 }, 0);

    const staleBmp = makeBitmap(10);
    fake.flights[0]!.resolve(staleBmp);
    expect(await oldReq.promise).toBeNull();
    expect(staleBmp.closed).toBe(true);

    const freshBmp = makeBitmap(20);
    fake.flights[1]!.resolve(freshBmp);
    expect(await newReq.promise).toBe(freshBmp);
    expect(freshBmp.closed).toBe(false);
    doc.release();
  });

  it("rifiuta tessere oltre 4096×4096 con PdfTileError e riconosce password/failed", async () => {
    const fake = makeFakeEngine(1);
    const doc = openPdfDoc("doc-limits.pdf", async () => fake.engine);
    await waitReady(doc);
    await expect(
      doc.tile({ index: 0, scale: 1, x: 0, y: 0, w: 5000, h: 100 }).promise,
    ).rejects.toBeInstanceOf(PdfTileError);
    doc.release();

    const pwDoc = openPdfDoc("doc-pw.pdf", async () => {
      const err = new Error("Password required");
      err.name = "PasswordException";
      throw err;
    });
    await waitReady(pwDoc);
    expect(pwDoc.state).toBe("password");
    pwDoc.release();

    const failDoc = openPdfDoc("doc-fail.pdf", async () => {
      throw new Error("corrupt pdf");
    });
    await waitReady(failDoc);
    expect(failDoc.state).toBe("failed");
    expect(failDoc.error).toContain("corrupt pdf");
    failDoc.release();
  });
  it("una sessione fallita non si riusa: riaprirla tenta di nuovo, e liberare la vecchia non tocca la nuova", async () => {
    const failed = openPdfDoc("rotto.pdf", () => Promise.reject(new Error("guasto")));
    await vi.waitFor(() => expect(failed.state).toBe("failed"));
    const { engine } = makeFakeEngine(2);
    const again = openPdfDoc("rotto.pdf", async () => engine);
    await waitReady(again);
    expect(again.state).toBe("ready");
    failed.release();
    const third = openPdfDoc("rotto.pdf", () => Promise.reject(new Error("mai chiamato")));
    expect(third.state).toBe("ready");
    third.release();
    again.release();
  });
});
