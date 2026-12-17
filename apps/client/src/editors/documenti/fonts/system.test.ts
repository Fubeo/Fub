import { describe, expect, it, vi } from "vitest";

import { hostSystemFonts, systemFonts } from "./system";

describe("caratteri del sistema", () => {
  it("senza host non ce n'è nessuno", async () => {
    expect(await systemFonts("Calibri")).toEqual([]);
  });

  it("chiede all'host i quattro stili e tiene i file diversi", async () => {
    const regular = new Uint8Array([1, 1]);
    const collection = new Uint8Array([7, 7, 7]);
    const readFont = vi.fn(async (_family: string, bold: boolean, italic: boolean) => {
      if (!bold && !italic) return regular;
      if (bold) return new Uint8Array(collection); // la stessa raccolta per neretto e neretto corsivo
      return null; // nessun corsivo
    });
    const files = await hostSystemFonts({ readFont })("Aptos");
    expect(files.map((file) => Array.from(file))).toEqual([
      [1, 1],
      [7, 7, 7],
    ]);
    expect(readFont.mock.calls).toEqual([
      ["Aptos", false, false],
      ["Aptos", true, false],
      ["Aptos", false, true],
      ["Aptos", true, true],
    ]);
  });

  it("uno stile rifiutato dall'host manca, gli altri restano", async () => {
    const readFont = vi.fn(async (_family: string, bold: boolean) => {
      if (bold) throw { kind: "bad_args", message: "nome" };
      return new Uint8Array([3]);
    });
    expect((await hostSystemFonts({ readFont })("Strana")).map((file) => Array.from(file))).toEqual([[3]]);
  });
});
