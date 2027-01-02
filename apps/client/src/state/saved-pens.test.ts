import { describe, expect, it, vi } from "vitest";

const written = vi.hoisted(() => [] as unknown[][]);
const disk = vi.hoisted(() => ({ fails: false, pens: {} as Record<string, unknown> }));
vi.mock("../ui/notify", () => ({ notify: () => {} }));
vi.mock("../host/ipc", () => ({ api: {
  viewState: async (_key: string, vault = "") => {
    if (disk.fails) throw new Error("illeggibile");
    return disk.pens[vault] ?? null;
  },
  setViewState: async (...args: unknown[]) => void written.push(args),
} }));

import { currentSavedPens, PENS_KEY, readSavedPens, saveSavedPens } from "./saved-pens";
import { settleStateWrites, state } from "./store";
import * as spatialPrefs from "../editors/spatial/preferences";

describe("state/saved-pens", () => {
  it("mantiene la chiave storica draw.pens ed è riesportato da editors/spatial/preferences", () => {
    expect(PENS_KEY).toBe("draw.pens");
    expect(spatialPrefs.PENS_KEY).toBe("draw.pens");
    expect(spatialPrefs.currentSavedPens).toBe(currentSavedPens);
    expect(spatialPrefs.saveSavedPens).toBe(saveSavedPens);
  });

  it("aggiorna immediatamente currentSavedPens in memoria", () => {
    const sample = [{ name: "Stilografica blu", pen: "fountain" as const, color: "#1f6fd0", size: 2, opacity: 1 }];
    saveSavedPens(sample);
    expect(currentSavedPens()).toEqual(sample);
    saveSavedPens([]);
    expect(currentSavedPens()).toEqual([]);
  });

  it("una penna in coda va nel vault in cui è stata salvata", async () => {
    await settleStateWrites(undefined);
    written.length = 0;
    state.vaultRoot = "/a";
    saveSavedPens([]);
    state.vaultRoot = "/b";
    await settleStateWrites("/a");
    state.vaultRoot = "";
    expect(written).toEqual([[PENS_KEY, { pens: [] }, "/a"]]);
  });
});

describe("le penne sono di un vault", () => {
  const pen = (name: string) => ({ name, pen: "fountain" as const, color: "#1f6fd0", size: 2, opacity: 1 });

  it("quelle di un vault non si vedono né si scrivono in un altro, nemmeno a lettura fallita", async () => {
    disk.pens = { "/a": { pens: [pen("di a")] }, "/b": { pens: [pen("di b")] } };
    try {
      state.vaultRoot = "/a";
      expect(await readSavedPens()).toEqual([pen("di a")]);
      state.vaultRoot = "/b";
      expect(currentSavedPens()).toEqual([]);
      written.length = 0;
      disk.fails = true;
      expect(await readSavedPens()).toEqual([]);
      saveSavedPens([...currentSavedPens(), pen("nuova")]);
      await settleStateWrites("/b");
      expect(written).toEqual([]);
      disk.fails = false;
      saveSavedPens([...currentSavedPens(), pen("altra")]);
      await settleStateWrites("/b");
      expect(written).toEqual([[PENS_KEY, { pens: [pen("di b"), pen("nuova"), pen("altra")] }, "/b"]]);
      expect(currentSavedPens()).toEqual([pen("di b"), pen("nuova"), pen("altra")]);
    } finally {
      state.vaultRoot = "";
    }
  });
});
