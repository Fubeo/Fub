import { describe, expect, it } from "vitest";
import { drawingHints, exvHints, type DrawingHintState } from "./hints";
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

describe("riga dei suggerimenti di un disegno di Excalidraw", () => {
  const entries = [{ id: "shell.mode.reading", binding: "Mod-e", declared: "Mod-e" }] as unknown as CommandEntry[];
  const line = (parts: ReturnType<typeof resolveHints>): string => parts.map((part) => [...part.keys, part.say].join(" ")).join(" · ");

  it("dice i tasti di ogni modalità, come `exHints` del simulatore", () => {
    expect(line(resolveHints(exvHints("read", true).items, entries, "other"))).toBe("Ctrl + rotella ingrandisce · Maiusc 1 adatta · un clic su un collegamento lo apre · Ctrl E modifica");
    expect(line(resolveHints(exvHints("draw", true).items, entries, "other"))).toBe("V scegli · R rettangolo · A freccia · T testo · Q tieni lo strumento · Ctrl E torna a guardare");
    expect(line(resolveHints(exvHints("source", true).items, entries, "other"))).toBe("Ciò che scrivi qui cambia il disegno · Ctrl E modifica");
  });

  it("senza l'astuccio Ctrl E porta alla Sorgente e da lì torna a guardare", () => {
    const last = (mode: "read" | "source") => {
      const items = exvHints(mode, false).items;
      return items[items.length - 1]!.say;
    };
    expect(last("read")).toBe("sorgente");
    expect(last("source")).toBe("torna a guardare");
  });

  it("le lettere della Modifica sono quelle che la superficie esegue", async () => {
    const { EXV_KEY_SHORTCUTS } = await import("./exv-host");
    const letters = exvHints("draw", true).items.flatMap((item) => ("keys" in item ? item.keys : []));
    for (const letter of letters) expect(EXV_KEY_SHORTCUTS[letter], letter).toBeDefined();
  });
});
