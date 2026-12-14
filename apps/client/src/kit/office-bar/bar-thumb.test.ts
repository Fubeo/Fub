// @vitest-environment happy-dom
// Il segno delle sezioni quando la sezione contestuale scelta sparisce: deve
// scivolare sulla prima, non saltarci. Il glider è finto: happy-dom non ha
// misure, e qui conta solo come la barra lo chiama.
import { describe, expect, it, vi } from "vitest";

const calls: { tab: string | undefined; instant: boolean }[] = [];
vi.mock("../../moto", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../moto")>();
  return {
    ...real,
    motionLevel: () => "full",
    createGlider: () => ({
      to: (b: HTMLElement, o: { instant?: boolean } = {}) => {
        calls.push({ tab: b.dataset.sec, instant: !!o.instant });
      },
      destroy: () => {},
    }),
  };
});

const { createOfficeBar } = await import("./bar");
const { openLifetime } = await import("../../ui/lifetime");

describe("kit/office-bar: il segno della sezione contestuale", () => {
  it("quando la sezione contestuale scelta sparisce, il segno scivola sulla prima", () => {
    const life = openLifetime();
    let st = { inTable: true };
    const bar = createOfficeBar({
      label: "Barra",
      state: () => st,
      lifetime: life,
      sections: [
        { id: "home", name: "Testo", icon: "file-text", items: [{ id: "b", name: "Grassetto", glyph: "G", run: vi.fn() }] },
        { id: "table", name: "Tabella", icon: "table", ctx: true, when: (s) => s.inTable, items: [{ id: "t", name: "Totali", glyph: "T", run: vi.fn() }] },
      ],
    });
    document.body.append(bar.el);
    bar.setSection("table", false);
    calls.length = 0;
    st = { inTable: false };
    bar.sync();
    const tab = bar.el.querySelector<HTMLElement>('.of-tab[data-sec="table"]')!;
    expect(tab.hidden).toBe(true);
    const onHome = calls.filter((c) => c.tab === "home");
    expect(onHome.length).toBeGreaterThan(0);
    // Nessun salto sulla prima prima della corsa: il primo arrivo su Home è animato.
    expect(onHome[0]!.instant).toBe(false);
    bar.destroy();
    life.close();
  });
});
