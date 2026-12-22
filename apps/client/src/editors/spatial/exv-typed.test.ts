// @vitest-environment happy-dom
//
// La bozza del testo che si batte su un Excalidraw (`typedFile`): il file come
// sarebbe chiudendo adesso, senza toccare la scena aperta.
import { describe, expect, it } from "vitest";
import { exvParse, type ExvElement, type ExvFile } from "./exv-scene";
import { typedFile } from "./exv-typed";

const element = (over: Record<string, unknown>): ExvElement => ({
  id: "t1", type: "text", x: 100, y: 50, width: 200, height: 25, version: 1, versionNonce: 1, isDeleted: false,
  text: "Prima", rawText: "Prima", originalText: "Prima", fontSize: 20, fontFamily: 5, textAlign: "left",
  containerId: null, boundElements: [], groupIds: [], ...over,
}) as ExvElement;

function file(...elements: ExvElement[]): ExvFile & { ok: true } {
  const scene = JSON.stringify({ type: "excalidraw", version: 2, elements, appState: {}, files: {} });
  const parsed = exvParse(`---\nexcalidraw-plugin: parsed\n---\n\n# Excalidraw Data\n\n## Text Elements\nPrima ^t1\n\n%%\n## Drawing\n\`\`\`json\n${scene}\n\`\`\`\n%%\n`);
  if (!parsed.ok) throw new Error("la fixture non si legge");
  return parsed as ExvFile & { ok: true };
}

const drawn = (text: string, id: string): ExvElement | undefined => {
  const read = exvParse(text);
  if (!read.ok) throw new Error("la bozza non si legge");
  return read.scene.elements.find((each) => each.id === id && each.isDeleted !== true);
};

describe("typedFile", () => {
  it("un testo svuotato non c'è più nella bozza, e la scena aperta non cambia", () => {
    const f = file(element({}), element({ id: "t2", text: "Altro", rawText: "Altro", originalText: "Altro" }));
    const t = f.scene.elements[0]!;
    const before = structuredClone(f.scene);
    const draft = typedFile(f, { t, c: null, isNew: false, was: "Prima", w0: 200 }, "", 1000);
    expect(drawn(draft, "t1")).toBeUndefined();
    expect(drawn(draft, "t2")).toBeDefined();
    expect(f.scene).toEqual(before);
  });

  it("un testo centrato resta centrato dov'era, e la scena aperta non cambia", () => {
    const f = file(element({ textAlign: "center" }));
    const t = f.scene.elements[0]!;
    const before = structuredClone(f.scene);
    const q = drawn(typedFile(f, { t, c: null, isNew: false, was: "Prima", w0: 200 }, "Un testo molto più lungo", 1000), "t1")!;
    expect(q["text"]).toBe("Un testo molto più lungo");
    expect(Number(q["width"])).not.toBe(200);
    expect(Number(q["x"]) + Number(q["width"]) / 2).toBeCloseTo(200, 1);
    expect(f.scene).toEqual(before);
  });
});
