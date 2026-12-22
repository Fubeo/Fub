import { afterEach, describe, expect, it, vi } from "vitest";
import { readyFace, type LoadableFace } from "./font-face";
import { BROKEN, webkitFaces } from "./font-face-test-support";

/// Tutti i `.ts` sotto `src/`, contenuto compreso.
const sources = import.meta.glob("../**/*.ts", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

/// Una faccia, o ciò che la fa, a cui si chiede la promessa.
const PROMISE = /(?:[fF]aces?(?:\([^;]*\))?|new FontFace\([^;]*\))\s*\.\s*(?:load\(|loaded\b)/;

afterEach(() => vi.unstubAllGlobals());

describe("la faccia fatta dai byte (#920)", () => {
  it("si usa, o si rifiuta, senza chiederne la promessa", async () => {
    const { kept } = webkitFaces();
    const face = new FontFace("A", new Uint8Array([1]).buffer);
    expect(await readyFace(face)).toBe(face);
    await expect(readyFace(new FontFace("B", new Uint8Array([BROKEN]).buffer))).rejects.toThrow();
    expect(kept.size).toBe(0);
  });

  it("una non ancora caricata si carica", async () => {
    interface Face extends LoadableFace<Face> {}
    const face: Face = { status: "unloaded", load: vi.fn(async () => face) };
    expect(await readyFace(face)).toBe(face);
    expect(face.load).toHaveBeenCalledTimes(1);
  });

  it("chi costruisce un `FontFace` non ne chiede la promessa da sé", () => {
    expect("await face.load()").toMatch(PROMISE);
    expect("faces.map((face) => face.load())").toMatch(PROMISE);
    expect("await createFace(name, bytes, { weight: String(weight) }).load()").toMatch(PROMISE);
    expect("new FontFace(name, bytes).loaded").toMatch(PROMISE);
    const makers = Object.entries(sources).filter(([file, text]) => !/\.test\.ts$/.test(file) && text.includes("new FontFace("));
    expect(makers.length).toBeGreaterThan(2);
    expect(makers.filter(([, text]) => PROMISE.test(text)).map(([file]) => file), "usa `readyFace` di ui/font-face.ts").toEqual([]);
  });
});
