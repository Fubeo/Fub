// La mano salvata dell'astuccio (`hand.ts`): si rilegge tutta, un valore alla volta.
import { beforeEach, describe, expect, it, vi } from "vitest";

let answer: Promise<unknown> = Promise.resolve(null);
const written: string[] = [];
vi.mock("../../host/ipc", () => ({
  api: {
    viewState: () => answer,
    setViewState: async (_key: string, value: string) => {
      written.push(value);
    },
  },
}));

beforeEach(() => {
  vi.resetModules();
  written.length = 0;
});

const SAVED = {
  tool: "pen", nav: "zoom", shape: "arrow", side: "destra", penKind: "fountain",
  style: {
    pen: { c: "#1f6fd0", s: 2.75 }, hi: { c: "#a8ee9a", s: 20 }, shape: { c: "#1d8a4e", s: 4 },
    note: { c: "menta" }, cover: { c: "#1c1f1e" },
  },
};

describe("editors/pdf/hand", () => {
  it("ritrova penna, colori e spessori salvati", async () => {
    answer = Promise.resolve(JSON.stringify(SAVED));
    const { loadPdfHand, PDF_HAND } = await import("./hand");
    await loadPdfHand();
    expect(PDF_HAND).toEqual(SAVED);
  });

  it("un valore che non vale resta di serie, gli altri si prendono", async () => {
    answer = Promise.resolve(JSON.stringify({
      ...SAVED, tool: "martello", penKind: "highlighter",
      style: { pen: { c: "rosso", s: 2.75 }, hi: { c: "#a8ee9a", s: -1 }, shape: null, note: { c: "nero" }, cover: { c: 3 } },
    }));
    const { loadPdfHand, PDF_HAND } = await import("./hand");
    const start = structuredClone(PDF_HAND);
    await loadPdfHand();
    expect(PDF_HAND).toEqual({
      ...SAVED, tool: start.tool, penKind: start.penKind,
      style: { ...start.style, pen: { c: start.style.pen.c, s: 2.75 }, hi: { c: "#a8ee9a", s: start.style.hi.s } },
    });
  });

  it("una scelta fatta prima della risposta resta, e non cancella le altre salvate", async () => {
    let reply!: (value: unknown) => void;
    answer = new Promise((resolve) => (reply = resolve));
    const { chooseHand, loadPdfHand, PDF_HAND } = await import("./hand");
    const loading = loadPdfHand();
    chooseHand({ style: { pen: { c: "#e07a12" } } });
    reply(JSON.stringify(SAVED));
    await loading;
    const merged = { ...SAVED, style: { ...SAVED.style, pen: { c: "#e07a12", s: 2.75 } } };
    expect(PDF_HAND).toEqual(merged);
    expect(JSON.parse(written[written.length - 1]!)).toEqual(merged);
  });

  it("riscegliere il valore di serie prima della risposta conta come una scelta", async () => {
    let reply!: (value: unknown) => void;
    answer = new Promise((resolve) => (reply = resolve));
    const { chooseHand, loadPdfHand, PDF_HAND, setHandSide, setHandTool } = await import("./hand");
    const start = structuredClone(PDF_HAND);
    const loading = loadPdfHand();
    setHandTool(start.tool);
    setHandSide(start.side);
    chooseHand({ style: { hi: { c: start.style.hi.c } } });
    reply(JSON.stringify(SAVED));
    await loading;
    const merged = {
      ...SAVED, tool: start.tool, side: start.side,
      style: { ...SAVED.style, hi: { c: start.style.hi.c, s: 20 } },
    };
    expect(PDF_HAND).toEqual(merged);
    expect(JSON.parse(written[written.length - 1]!)).toEqual(merged);
  });
});
