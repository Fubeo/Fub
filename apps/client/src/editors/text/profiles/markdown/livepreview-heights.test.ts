import { afterEach, describe, expect, it } from "vitest";
import { estimateBlockHeight, forgetKnownHeights, rememberHeight } from "./livepreview-mapped";

afterEach(() => forgetKnownHeights());

describe("altezza stimata dei blocchi resi (analisi 4.5)", () => {
  it("un'immagine o un diagramma è alto come un riquadro, non come una riga", () => {
    expect(estimateBlockHeight({ kind: "paragraph", source: "![[foto.png]]" })).toBeGreaterThanOrEqual(200);
    expect(estimateBlockHeight({ kind: "html", source: "```mermaid\ngraph TD\nA-->B\n```" })).toBeGreaterThanOrEqual(200);
  });

  it("una tabella e un recinto crescono con le righe", () => {
    const table = "| a | b |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |";
    expect(estimateBlockHeight({ kind: "table", source: table })).toBeGreaterThan(4 * 28);
    const fence = "```ts\n" + "x\n".repeat(20) + "```";
    expect(estimateBlockHeight({ kind: "html", source: fence })).toBeGreaterThan(20 * 20);
  });

  it("un paragrafo resta stimato dal testo che porta", () => {
    expect(estimateBlockHeight({ kind: "paragraph", source: "breve" })).toBe(36);
  });

  it("un blocco già misurato torna con la sua altezza vera", () => {
    rememberHeight("![[foto.png]]", 512);
    expect(estimateBlockHeight({ kind: "paragraph", source: "![[foto.png]]" })).toBe(512);
    rememberHeight("![[foto.png]]", 0);
    expect(estimateBlockHeight({ kind: "paragraph", source: "![[foto.png]]" })).toBe(512);
  });
});
