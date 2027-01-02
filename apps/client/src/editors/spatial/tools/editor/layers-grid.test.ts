import { describe, expect, it } from "vitest";
import { layersAround } from "./layers-grid";

describe("i livelli attorno a un oggetto", () => {
  it("sono quelli che lo contengono, non quello corrente né i vicini", () => {
    const layers = [
      { id: "vicino", path: [0] },
      { id: "dentro", path: [1, 2] },
      { id: "fuori", path: [1] },
      { id: "altro", path: [1, 1] },
    ];
    expect(layersAround(layers, [1, 2, 0]).map((layer) => layer.id)).toEqual(["fuori", "dentro"]);
    expect(layersAround(layers, [2])).toEqual([]);
    // Il livello stesso non si contiene.
    expect(layersAround(layers, [1]).map((layer) => layer.id)).toEqual([]);
  });
});
