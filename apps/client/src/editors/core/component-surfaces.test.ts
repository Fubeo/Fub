// Che cosa si apre dentro Fub: le estensioni di ogni editor che si può
// spegnere vengono dalla stessa tabella che decide «solo come file».
import { describe, expect, it } from "vitest";
import { editorFiles, excalidrawByHeader, uisForFile, UI_CANVAS, UI_CRAFT, UI_GRID, UI_MEDIA, UI_RICH, UI_SPATIAL, UI_TEXT } from "./component-surfaces";

describe("gli editor e i loro file", () => {
  it("le note per prime, poi un editor per riga con le sue estensioni", () => {
    expect(editorFiles()).toEqual([
      { ui: UI_TEXT, extensions: ["md"] },
      { ui: UI_CANVAS, extensions: ["canvas"] },
      { ui: UI_MEDIA, extensions: ["pdf"] },
      { ui: UI_RICH, extensions: ["docx", "odt", "rtf", "doc", "dot"] },
      { ui: UI_GRID, extensions: ["xlsx", "xlsm", "xltx", "xltm"] },
      { ui: UI_CRAFT, extensions: ["vectorcraft", "pcraft", "figcraft", "xmp"] },
    ]);
  });

  it("ogni estensione di una riga è un file che chiede proprio quell'editor", () => {
    for (const { ui, extensions } of editorFiles()) {
      if (ui === UI_TEXT) continue;
      for (const extension of extensions) expect(uisForFile(`a/file.${extension}`)).toEqual([ui]);
    }
    // Le annotazioni di un PDF chiedono due pezzi: non fanno riga.
    expect(editorFiles().some((row) => row.extensions.includes("fubann"))).toBe(false);
    expect(uisForFile("a/file.md")).toEqual([]);
  });

  it("un disegno di Excalidraw è una nota che chiede i disegni", () => {
    expect(uisForFile("a/Schizzo.excalidraw.md")).toEqual([UI_SPATIAL]);
    expect(uisForFile("a/Schizzo.Excalidraw.MD")).toEqual([UI_SPATIAL]);
    expect(uisForFile("a/.excalidraw.md")).toEqual([]);
    expect(uisForFile("a/excalidraw.md")).toEqual([]);
  });

  it("l'intestazione con `excalidraw-plugin` fa un disegno; il corpo no", () => {
    expect(excalidrawByHeader("---\nexcalidraw-plugin: parsed\ntags: []\n---\n# Excalidraw Data\n")).toBe(true);
    expect(excalidrawByHeader("---\ntitle: x\nexcalidraw-plugin: raw\n---\n")).toBe(true);
    expect(excalidrawByHeader("---\ntitle: x\n---\nexcalidraw-plugin: parsed\n")).toBe(false);
    expect(excalidrawByHeader("excalidraw-plugin: parsed\n")).toBe(false);
    expect(excalidrawByHeader("---\nexcalidraw-plugin: parsed\n")).toBe(false);
    expect(excalidrawByHeader("---\nmy-excalidraw-plugin: x\n---\n")).toBe(false);
  });
});
