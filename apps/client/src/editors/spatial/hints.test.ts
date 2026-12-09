import { describe, expect, it } from "vitest";
import { drawingHints, type DrawingHintState } from "./hints";
import { resolveHints } from "../../shells/scrittoio/frame/hints-row";
import type { CommandEntry } from "../../ui/commands";

const base: DrawingHintState = { mode: "draw", workspace: "simple", engineTool: null, busy: false, selected: false };
const say = (state: Partial<DrawingHintState>): string[] => drawingHints({ ...base, ...state }).items.map((item) => item.say);

describe("riga dei suggerimenti di un disegno", () => {
  it("dice i tasti di ogni modalità, come il simulatore", () => {
    expect(drawingHints({ ...base, mode: "read" }).id).toBe("disegno-vista");
    expect(drawingHints({ ...base, mode: "source" }).id).toBe("disegno-sorgente");
    expect(drawingHints(base).id).toBe("disegno-semplice");
    expect(drawingHints({ ...base, workspace: "full" }).id).toBe("disegno-completo");
    expect(say(base)).toEqual(["scegli", "rettangolo", "gomma", "griglia", "torna a guardare"]);
  });

  it("con un tracciato aperto dice come finirlo, solo con la penna occupata", () => {
    expect(drawingHints({ ...base, workspace: "full", engineTool: "pen", busy: true }).id).toBe("disegno-tracciato");
    expect(drawingHints({ ...base, workspace: "full", engineTool: "pen", busy: false }).id).toBe("disegno-completo");
    expect(drawingHints({ ...base, workspace: "full", engineTool: "select", busy: true }).id).toBe("disegno-completo");
  });

  it("ritoccando i punti di un oggetto scelto dice i tasti dei punti", () => {
    expect(say({ workspace: "full", engineTool: "directSelection", selected: true })).toContain("spezza la maniglia");
    expect(say({ engineTool: "directSelection", selected: true })).toContain("trascina un punto per spostarlo");
    expect(drawingHints({ ...base, engineTool: "directSelection" }).id).toBe("disegno-semplice");
  });

  it("le lettere degli strumenti sono quelle dell'editor", () => {
    const keys = drawingHints(base).items.flatMap((item) => ("keys" in item ? item.keys : []));
    expect(keys).toEqual(["v", "r", "e", "#"]);
  });

  it("«sorgente accanto» sparisce finché il comando non ha un tasto", () => {
    const entry = (id: string, binding: string | null): CommandEntry => ({ id, binding, declared: binding }) as unknown as CommandEntry;
    const entries = [entry("shell.mode.reading", "Mod-e"), entry("shell.doc.source.side", null)];
    const parts = resolveHints(drawingHints({ ...base, mode: "read" }).items, entries, "other");
    expect(parts.map((part) => part.say)).toEqual(["La rotella ingrandisce", "adatta", "modifica"]);
  });
});
