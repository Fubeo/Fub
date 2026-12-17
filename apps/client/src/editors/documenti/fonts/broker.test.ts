import { afterEach, describe, expect, it, vi } from "vitest";
import type { DisplayGlyphs } from "../engine/display";
import type { DocFontNeed } from "../engine/protocol";
import { createFontBroker, FONT_SOURCE_TIMEOUT_MS, twinFonts, type FontSource } from "./broker";
import { createDocFontRegistry, type FontFaceLike } from "./faces";
import { clearTwinCacheForTests } from "./twins";

const need = (font: string): DocFontNeed => ({ font, shownAs: ["Source Sans 3"], metricCompatible: false });
const bytes = (n: number): Uint8Array => new Uint8Array([n]);

function fakeClient(needs: readonly DocFontNeed[] = []) {
  let gen = 1;
  const calls: string[] = [];
  const client = {
    generation: () => gen,
    fontsNeeded: vi.fn(async (_docId: number) => needs),
    addFont: vi.fn(async (font: Uint8Array) => {
      calls.push(`addFont ${font[0]}`);
      return 1;
    }),
    relayout: vi.fn(async (docId: number) => {
      calls.push(`relayout ${docId}`);
      return { pageCount: 2, dirtyPages: [0], revision: 3 };
    }),
    face: vi.fn(async (faceId: number, generation: number) => {
      if (generation !== gen) throw new Error("trap");
      return bytes(faceId);
    }),
  };
  return { client, calls, restart: () => (gen += 1) };
}

function registry() {
  const createFace = (name: string): FontFaceLike => {
    const face: FontFaceLike = { family: name, load: async () => face };
    return face;
  };
  return createDocFontRegistry({ createFace, fontSet: null, digest: async (b) => [...b].join(".") });
}

const glyphs = (fi: number): DisplayGlyphs => ({ k: "g", fi, f: "Carlito", w: 400, i: false, z: 11, c: "#000000", a: 1, cl: [] });

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  clearTwinCacheForTests();
});

describe("il mediatore dei caratteri (T19)", () => {
  it("prima il gemello, poi il sistema; i byte al motore e una sola nuova impaginazione", async () => {
    const { client, calls } = fakeClient([need("Calibri"), need("Aptos"), need("Ignota")]);
    const twins = vi.fn<FontSource>(async (family) => (family === "Calibri" ? [bytes(1), bytes(2)] : []));
    const system = vi.fn<FontSource>(async (family) => (family === "Aptos" ? [bytes(3)] : []));
    const broker = createFontBroker({ client, twins, system, registry: registry() });
    expect(await broker.fill(7)).toEqual({ pageCount: 2, dirtyPages: [0], revision: 3 });
    expect(system).not.toHaveBeenCalledWith("Calibri");
    expect(system).toHaveBeenCalledWith("Aptos");
    expect(calls.slice(0, -1).sort()).toEqual(["addFont 1", "addFont 2", "addFont 3"]);
    expect(calls[calls.length - 1]).toBe("relayout 7");
    expect(client.relayout).toHaveBeenCalledTimes(1);
  });

  it("un carattere che l'impaginazione mostra già col suo gemello non rifà le pagine", async () => {
    const { client } = fakeClient([{ font: "Calibri", shownAs: ["Carlito"], metricCompatible: true }]);
    const twins = vi.fn<FontSource>(async () => [bytes(1)]);
    const broker = createFontBroker({ client, twins, registry: registry() });
    expect(await broker.fill(1)).toBeNull();
    expect(twins).not.toHaveBeenCalled();
    expect(client.relayout).not.toHaveBeenCalled();
  });

  it("niente trovato o niente che manca: nessuna nuova impaginazione", async () => {
    const empty = fakeClient([]);
    expect(await createFontBroker({ client: empty.client, registry: registry() }).fill(1)).toBeNull();
    const none = fakeClient([need("Ignota")]);
    const broker = createFontBroker({ client: none.client, twins: async () => [], system: async () => [], registry: registry() });
    expect(await broker.fill(1)).toBeNull();
    expect(none.client.relayout).not.toHaveBeenCalled();
  });

  it("una fonte che non risponde: dopo il tempo massimo si passa alla prossima", async () => {
    vi.useFakeTimers();
    const { client, calls } = fakeClient([need("Calibri")]);
    const broker = createFontBroker({ client, twins: () => new Promise(() => {}), system: async () => [bytes(9)], registry: registry() });
    const filled = broker.fill(1);
    await vi.advanceTimersByTimeAsync(FONT_SOURCE_TIMEOUT_MS);
    expect(await filled).not.toBeNull();
    expect(calls).toEqual(["addFont 9", "relayout 1"]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("due documenti con la stessa famiglia: un solo caricamento, ognuno la sua impaginazione", async () => {
    const { client } = fakeClient([need("Calibri")]);
    const twins = vi.fn<FontSource>(async () => [bytes(1)]);
    const broker = createFontBroker({ client, twins, registry: registry() });
    await Promise.all([broker.fill(1), broker.fill(2)]);
    expect(twins).toHaveBeenCalledTimes(1);
    expect(client.addFont).toHaveBeenCalledTimes(1);
    expect(client.relayout.mock.calls).toEqual([[1], [2]]);
  });

  it("una faccia nuova: subito il ripiego, i byte chiesti una volta, poi il nome e un solo avviso per il gruppo", async () => {
    const { client } = fakeClient();
    const onFaces = vi.fn();
    const broker = createFontBroker({ client, onFaces, registry: registry() });
    expect(broker.faceName(glyphs(3))).toBeNull();
    expect(broker.faceName(glyphs(3))).toBeNull();
    expect(broker.faceName(glyphs(4))).toBeNull();
    expect(client.face.mock.calls).toEqual([[3, 1], [4, 1]]);
    await vi.waitFor(() => expect(onFaces).toHaveBeenCalled());
    expect(onFaces).toHaveBeenCalledTimes(1);
    expect(broker.faceName(glyphs(3))).toMatch(/^fub-doc-3-400$/);
    expect(broker.faceName(glyphs(4))).toMatch(/^fub-doc-4-400$/);
  });

  it("un worker nuovo: le facce del vecchio si dimenticano e si chiedono al nuovo", async () => {
    const { client, restart } = fakeClient();
    const broker = createFontBroker({ client, registry: registry() });
    broker.faceName(glyphs(3));
    await vi.waitFor(() => expect(broker.faceName(glyphs(3))).not.toBeNull());
    restart();
    expect(broker.faceName(glyphs(3))).toBeNull();
    expect(client.face.mock.calls).toEqual([[3, 1], [3, 2]]);
  });

  it("una faccia che non arriva resta al ripiego e non si richiede", async () => {
    const { client } = fakeClient();
    client.face.mockRejectedValueOnce(new Error("request"));
    const onFaces = vi.fn();
    const broker = createFontBroker({ client, onFaces, registry: registry() });
    expect(broker.faceName(glyphs(5))).toBeNull();
    await Promise.resolve();
    await Promise.resolve();
    expect(broker.faceName(glyphs(5))).toBeNull();
    expect(client.face).toHaveBeenCalledTimes(1);
    expect(onFaces).not.toHaveBeenCalled();
  });

  it("smontato: niente più chiamate né timer, nessun avviso", async () => {
    vi.useFakeTimers();
    const { client } = fakeClient([need("Calibri")]);
    const onFaces = vi.fn();
    const broker = createFontBroker({ client, onFaces, twins: () => new Promise(() => {}), registry: registry() });
    const filled = broker.fill(1);
    await vi.advanceTimersByTimeAsync(0);
    broker.faceName(glyphs(1));
    broker.dispose();
    expect(vi.getTimerCount()).toBe(0);
    expect(broker.faceName(glyphs(2))).toBeNull();
    expect(await broker.fill(1)).toBeNull();
    await vi.advanceTimersByTimeAsync(FONT_SOURCE_TIMEOUT_MS);
    expect(client.addFont).not.toHaveBeenCalled();
    expect(onFaces).not.toHaveBeenCalled();
    void filled;
  });

  it("il gemello dà i suoi quattro stili, un file una volta", async () => {
    const fetched: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      fetched.push(url);
      return new Response(new Uint8Array([fetched.length]));
    });
    expect(await twinFonts("Calibri")).toHaveLength(4);
    expect(fetched.sort()).toEqual([
      "/fonts/documenti/Carlito-Bold.ttf",
      "/fonts/documenti/Carlito-BoldItalic.ttf",
      "/fonts/documenti/Carlito-Italic.ttf",
      "/fonts/documenti/Carlito-Regular.ttf",
    ]);
    expect(await twinFonts("Ignota")).toEqual([]);
  });
});
