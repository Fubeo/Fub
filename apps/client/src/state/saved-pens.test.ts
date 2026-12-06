import { describe, expect, it } from "vitest";
import { currentSavedPens, PENS_KEY, saveSavedPens } from "./saved-pens";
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
});
