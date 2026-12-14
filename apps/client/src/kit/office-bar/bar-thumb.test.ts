// @vitest-environment happy-dom
// Il segno delle sezioni quando la sezione contestuale scelta sparisce: deve
// scivolare sulla prima, non saltarci. Il glider è finto: happy-dom non ha
// misure, e qui conta solo come la barra lo chiama.
import { describe, expect, it, vi } from "vitest";

// Come il glider vero: una meta nascosta spegne il segno, e la corsa dopo
// parte da spento (un salto).
const calls: { tab: string | undefined; instant: boolean; hidden: boolean }[] = [];
vi.mock("../../moto", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../moto")>();
  return {
    ...real,
    motionLevel: () => "full",
    createGlider: () => ({
      to: (b: HTMLElement, o: { instant?: boolean } = {}) => {
        calls.push({ tab: b.dataset.sec, instant: !!o.instant, hidden: b.hidden });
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
    // Il segno parte dalla linguetta che esce, ancora visibile, e corre su
    // Home una volta sola: nessuna meta nascosta, nessun salto dopo la corsa.
    expect(calls.some((c) => c.hidden)).toBe(false);
    const onHome = calls.filter((c) => c.tab === "home");
    expect(onHome).toHaveLength(1);
    expect(onHome[0]!.instant).toBe(false);
    bar.destroy();
    life.close();
  });
});
