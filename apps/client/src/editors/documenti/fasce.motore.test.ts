// @vitest-environment happy-dom
// Le fasce di una pagina lunga, col motore vero: in Scrittura la superficie chiede la lista di ciò
// che si vede, e ogni tassello deve ricevere gli stessi disegni che avrebbe dalla lista intera, dopo
// ogni modifica e ogni scorrimento. Gira solo con `FUB_DOCX_WASM=1`.
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createFakeCanvas, type FakeCanvas } from "./paint/fake-canvas";
import { desk, host, loadBench } from "./input/motore-test-support";
import { pageLines } from "./input/a11y";
import { RICH_WRITING_MODE } from "./modes";
import type { DocWorkerClient } from "./engine/client";
import type { DocEngine } from "./engine/shared";

const on = (import.meta as { env?: Record<string, unknown> }).env?.FUB_DOCX_WASM === "1" || (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.FUB_DOCX_WASM === "1";

describe.runIf(on)("le fasce col motore vero", () => {
  beforeAll(loadBench, 600_000);

  it("ogni tassello è quello della lista intera, scrivendo e scorrendo", { timeout: 240_000 }, async () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800);
    const painted = (): { readonly canvases: Map<HTMLCanvasElement, FakeCanvas>; readonly context: (canvas: HTMLCanvasElement) => CanvasRenderingContext2D } => {
      const canvases = new Map<HTMLCanvasElement, FakeCanvas>();
      return { canvases, context: (canvas) => {
        const fake = createFakeCanvas();
        canvases.set(canvas, fake);
        return fake.ctx;
      } };
    };
    const { sessions } = host();
    const one = painted();
    const a = await desk(sessions, "a.docx", "pane:1", one.context);
    const engine = a.ctx.doc.shared as DocEngine;
    // La lettera del banco, con le sue tabelle e le sue immagini, molte volte di seguito.
    await a.ctx.doc.cmd("select.all");
    const copied = (await a.ctx.doc.cmd("edit.copy")).result as Record<string, unknown>;
    for (let i = 0; i < 12; i += 1) {
      await a.ctx.doc.cmd("caret.docEnd");
      await a.ctx.doc.cmd("edit.paste", copied);
    }
    a.surface.setMode?.(RICH_WRITING_MODE);
    await a.settled();
    await vi.waitFor(() => expect(a.ctx.pane.view().heights).toHaveLength(1), { timeout: 20_000 });
    const height = a.ctx.pane.view().heights[0]!;
    expect(height).toBeGreaterThan(8000);

    const asked: (readonly [number, number] | null)[] = [];
    let full = false;
    const real: DocWorkerClient["display"] = engine.client.display.bind(engine.client);
    vi.spyOn(engine.client, "display").mockImplementation((id, page, options) => {
      if (!full && options?.watch !== false) asked.push(options?.band ?? null);
      return real(id, page, full ? { watch: false } : options);
    });

    /** I tasselli sulla carta di un riquadro: dove stanno, e che cosa ha dipinto l'ultima passata. */
    const tiles = (root: HTMLElement, canvases: Map<HTMLCanvasElement, FakeCanvas>): Map<string, string[]> => new Map([...root.querySelectorAll<HTMLCanvasElement>(".dx-paper canvas")].flatMap((tile) => {
      const calls = canvases.get(tile)?.calls;
      if (!calls) return [];
      return [[`${tile.style.left} ${tile.style.top} ${tile.width}x${tile.height}`, calls.slice(calls.lastIndexOf("setTransform(1,0,0,1,0,0)"))]];
    }));
    const scrollTo = async (d: typeof a, top: number): Promise<void> => {
      const scroll = d.root.querySelector<HTMLElement>(".dx-scroll")!;
      scroll.scrollTop = top;
      scroll.dispatchEvent(new Event("scroll"));
      await d.settled();
    };
    let compared = 0;
    /** Il riquadro com'è, contro uno appena aperto allo stesso punto con la lista intera. */
    const same = async (top: number): Promise<void> => {
      await scrollTo(a, top);
      const got = tiles(a.root, one.canvases);
      // L'altro si apre in Pagina, e il motore lascia per un momento la colonna: quelle liste non contano.
      full = true;
      const other = painted();
      const b = await desk(sessions, "a.docx", "pane:2", other.context);
      b.surface.setMode?.(RICH_WRITING_MODE);
      await b.settled();
      await scrollTo(b, top);
      const want = tiles(b.root, other.canvases);
      b.surface.destroy();
      await a.settled();
      full = false;
      // In vista: lì non manca niente, ed è tutto uguale. Una tela lontana può restare quella di prima,
      // e si rifà quando ci si torna (le passate dopo tornano dove si era già stati).
      const seen = [...want].filter(([where]) => {
        const y = Number.parseFloat(where.split(" ")[1]!);
        return y + 512 > top && y < top + 800;
      });
      expect(seen.length).toBeGreaterThan(0);
      for (const [where, calls] of seen) expect(got.get(where), `il tassello ${where} a ${top}`).toEqual(calls);
      compared += seen.length;
    };

    const u = a.ctx.pane.view().u;
    const middle = Math.round((height * u) / 2);
    await same(0);
    await same(middle);
    // Una lettera e un Invio in cima: tutto scende, e la fascia di mezzo non è più quella.
    await a.ctx.doc.cmd("caret.docStart");
    await a.ctx.doc.cmd("text.insert", { text: "a" });
    await a.ctx.doc.cmd("text.newParagraph");
    await same(middle);
    await same(middle + 500);
    // In fondo la pagina si allunga.
    await a.ctx.doc.cmd("caret.docEnd");
    await a.ctx.doc.cmd("text.newParagraph");
    await a.ctx.doc.cmd("text.insert", { text: "in fondo" });
    await same(Math.max(0, height * u - 700));
    // Una modifica lontana da ciò che si vede, senza cambiare le altezze, poi si torna lì.
    await scrollTo(a, 0);
    await a.ctx.doc.cmd("text.insert", { text: " ancora" });
    await same(Math.max(0, height * u - 700));
    await a.ctx.doc.cmd("edit.undo");
    await same(0);
    expect(compared).toBeGreaterThan(20);
    expect(asked.length).toBeGreaterThan(4);
    expect(asked.filter((band) => band === null)).toEqual([]);
    for (const [from, to] of asked.filter((band) => band !== null)) expect(to - from).toBeLessThan(height / 2);

    // La copia per i lettori di schermo, letta a fasce, dice le righe della pagina intera, anche dopo
    // una modifica che ne cambia poche.
    const spoken = (): string[] => [...a.root.querySelectorAll(".dx-flow p")].map((p) => p.textContent ?? "");
    const lines = async (): Promise<string[]> => pageLines((await real(engine.docId!, 0, { watch: false })).list);
    await vi.waitFor(async () => expect(spoken()).toEqual(await lines()), { timeout: 10_000, interval: 400 });
    const last = a.root.querySelector(".dx-flow section")!.lastElementChild;
    await a.ctx.doc.cmd("caret.docStart");
    await a.write("Nuova ");
    await scrollTo(a, 0);
    await vi.waitFor(async () => {
      expect(spoken()[0]).toContain("Nuova");
      expect(spoken()).toEqual(await lines());
    }, { timeout: 10_000, interval: 400 });
    expect(a.root.querySelector(".dx-flow section")!.lastElementChild).toBe(last);
    a.surface.destroy();
  });
});
