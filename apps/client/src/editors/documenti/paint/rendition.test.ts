import { describe, expect, it, vi } from "vitest";

import { hostRendition, renditionOf } from "./rendition";

describe("rendition", () => {
  it("senza host non c'è resa", async () => {
    expect(await renditionOf(new Uint8Array([1, 0, 0, 0]))).toBeNull();
  });

  it("le rese dell'host ricevono i byte dell'immagine e danno il suo PNG", async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const readRendition = vi.fn(async () => png);
    const image = new Uint8Array([0xd7, 0xcd, 0xc6, 0x9a]);
    expect(await hostRendition({ readRendition })(image)).toBe(png);
    expect(readRendition).toHaveBeenCalledWith(image);
  });
});
