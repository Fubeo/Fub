import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const notices: string[] = [];
vi.mock("../../ui/notify", () => ({
  notify: (message: string) => {
    notices.push(message);
  },
}));

// Lo stato di vista del banco: lo scrive e lo rilegge, senza un host vero.
vi.mock("../../host/ipc", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../host/ipc")>();
  const views = new Map<string, unknown>();
  return {
    ...original,
    api: {
      ...original.api,
      viewState: async (key: string) => views.get(key) ?? null,
      setViewState: async (key: string, value: unknown) => {
        views.set(key, value);
      },
    },
  };
});

const { MAX_SAVED_PENS } = await import("../../ink/pens");
const { currentSavedPens, saveSavedPens } = await import("../../state/saved-pens");
const { PDF_HAND, setHandTool } = await import("./hand");
const { saveHandPen, savedForHand, savedPenName, unsavePen, useSavedPen } = await import("./saved-pens");

beforeEach(() => {
  notices.length = 0;
  saveSavedPens([]);
  setHandTool("pen");
  PDF_HAND.penKind = "fountain";
  PDF_HAND.style.pen = { c: "#1f6fd0", s: 1.75 };
  PDF_HAND.style.hi = { c: "#ffe45c", s: 12 };
});

afterEach(() => {
  saveSavedPens([]);
  setHandTool("hi");
  PDF_HAND.penKind = "ballpoint";
  PDF_HAND.style.pen = { c: "#1c1f1e", s: 1.25 };
});

describe("editors/pdf/saved-pens", () => {
  it("salva la penna in mano col nome del prototipo, a coprire tutto, e la riconosce premuta", () => {
    saveHandPen();
    expect(currentSavedPens()).toEqual([{ name: savedPenName("fountain", "#1f6fd0", 1.75), pen: "fountain", size: 1.75, color: "#1f6fd0", opacity: 1 }]);
    expect(savedPenName("fountain", "#1f6fd0", 1.75)).toMatch(/1[.,]75 pt$/);
    const shown = savedForHand((c) => c)!;
    expect(shown.pens.map((p) => p.pressed)).toEqual([true]);
    PDF_HAND.style.pen.s = 2.75;
    expect(savedForHand((c) => c)!.pens[0]!.pressed).toBe(false);
  });

  it("una penna uguale già salvata non si salva due volte, e lo dice", () => {
    saveHandPen();
    saveHandPen();
    expect(currentSavedPens()).toHaveLength(1);
    expect(notices).toHaveLength(1);
  });

  it("con l'elenco pieno non salva e lo dice", () => {
    const full = Array.from({ length: MAX_SAVED_PENS }, (_, k) => ({ name: `p${k}`, pen: "ballpoint" as const, size: k + 1, color: "#000000", opacity: 1 }));
    saveSavedPens(full);
    expect(savedForHand((c) => c)!.full).toBe(true);
    saveHandPen();
    expect(currentSavedPens()).toHaveLength(MAX_SAVED_PENS);
    expect(notices).toHaveLength(1);
  });

  it("un nome già usato da un'altra penna della lavagna prende un numero", () => {
    const name = savedPenName("fountain", "#1f6fd0", 1.75);
    saveSavedPens([{ name, pen: "fountain", size: 1.75, color: "#1f6fd0", opacity: 0.5 }]);
    // Stessa penna, colore e spessore: per il PDF è la stessa penna.
    saveHandPen();
    expect(currentSavedPens()).toHaveLength(1);
    saveSavedPens([{ name, pen: "brush", size: 9, color: "#000000", opacity: 1 }]);
    saveHandPen();
    expect(currentSavedPens().map((p) => p.name)).toEqual([name, `${name} (2)`]);
  });

  it("prendere una penna salvata dà la penna o l'evidenziatore col suo colore e spessore", () => {
    saveSavedPens([
      { name: "a", pen: "marker", size: 3.5, color: "#d2332b", opacity: 1 },
      { name: "b", pen: "highlighter", size: 18, color: "#a8ee9a", opacity: 1 },
    ]);
    useSavedPen(1);
    expect(PDF_HAND.tool).toBe("hi");
    expect(PDF_HAND.style.hi).toEqual({ c: "#a8ee9a", s: 18 });
    useSavedPen(0);
    expect(PDF_HAND.tool).toBe("pen");
    expect(PDF_HAND.penKind).toBe("marker");
    expect(PDF_HAND.style.pen).toEqual({ c: "#d2332b", s: 3.5 });
    // L'evidenziatore salvato resta premuto solo con l'evidenziatore in mano.
    expect(savedForHand((c) => c)!.pens.map((p) => p.pressed)).toEqual([true, false]);
  });

  it("fuori dal PDF il gruppo in mano e l'attrezzo li dà chi apre l'astuccio: la mano del PDF non cambia", () => {
    setHandTool("note");
    saveHandPen("hi");
    expect(currentSavedPens()).toMatchObject([{ pen: "highlighter", size: 12, color: "#ffe45c" }]);
    expect(savedForHand((c) => c, "hi")!.pens.map((p) => p.pressed)).toEqual([true]);
    const take = vi.fn();
    useSavedPen(0, take);
    expect(take).toHaveBeenCalledWith("hi");
    expect(PDF_HAND.tool).toBe("note");
  });

  it("togliere una penna la toglie e lo dice col suo nome; fuori da penna ed evidenziatore non ce ne sono", () => {
    saveSavedPens([{ name: "Stilografica blu, 1,75 pt", pen: "fountain", size: 1.75, color: "#1f6fd0", opacity: 1 }]);
    unsavePen(0);
    expect(currentSavedPens()).toEqual([]);
    expect(notices[0]).toContain("Stilografica blu, 1,75 pt");
    setHandTool("note");
    expect(savedForHand((c) => c)).toBeUndefined();
  });

  it("di notte il campione della penna prende la tinta della carta, quello dell'evidenziatore no", () => {
    saveSavedPens([
      { name: "a", pen: "ballpoint", size: 1, color: "#1c1f1e", opacity: 1 },
      { name: "b", pen: "highlighter", size: 12, color: "#ffe45c", opacity: 1 },
    ]);
    const night = (c: string): string => (c === "#1c1f1e" ? "#e8eae9" : `notte-${c}`);
    expect(savedForHand(night)!.pens.map((p) => p.color)).toEqual(["#e8eae9", "#ffe45c"]);
  });
});
