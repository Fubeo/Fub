// @vitest-environment happy-dom
// Le miniature caricate alla prima richiesta (T23): niente motore per una
// scheda che non si vede, e un caricamento fallito riporta la scheda alla
// resa in continuo, riprovando la volta dopo.
import { describe, expect, it, vi } from "vitest";
import { openLifetime } from "../../ui/lifetime";
import type { DocThumbs } from "./thumb";
import { lazyDocThumbs } from "./thumb-host";

describe("lazyDocThumbs", () => {
  it("non carica il motore finché la scheda non si vede", async () => {
    const load = vi.fn(async (): Promise<DocThumbs> => ({ show: async () => undefined }));
    const thumbs = lazyDocThumbs(load);
    await thumbs.show("A.docx", document.createElement("div"), openLifetime(), Promise.resolve(false));
    expect(load).not.toHaveBeenCalled();
  });

  it("carica una volta, e passa la richiesta già vista", async () => {
    const show = vi.fn<DocThumbs["show"]>(async () => undefined);
    const load = vi.fn(async (): Promise<DocThumbs> => ({ show }));
    const thumbs = lazyDocThumbs(load);
    const el = document.createElement("div");
    const life = openLifetime();
    await thumbs.show("A.docx", el, life, Promise.resolve(true));
    await thumbs.show("B.docx", el, life, Promise.resolve(true));
    expect(load).toHaveBeenCalledTimes(1);
    expect(show.mock.calls.map(([path]) => path)).toEqual(["A.docx", "B.docx"]);
    await expect(show.mock.calls[0]![3]).resolves.toBe(true);
  });

  it("un caricamento fallito è «il motore non c'è», e si riprova", async () => {
    const load = vi
      .fn<() => Promise<DocThumbs>>()
      .mockRejectedValueOnce(new TypeError("Failed to fetch dynamically imported module"))
      .mockResolvedValueOnce({ show: async () => undefined });
    const thumbs = lazyDocThumbs(load);
    const el = document.createElement("div");
    await expect(thumbs.show("A.docx", el, openLifetime(), Promise.resolve(true))).rejects.toMatchObject({ name: "ThumbUnavailable" });
    await thumbs.show("A.docx", el, openLifetime(), Promise.resolve(true));
    expect(load).toHaveBeenCalledTimes(2);
  });
});
