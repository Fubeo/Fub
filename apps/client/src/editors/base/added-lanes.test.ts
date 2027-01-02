import { describe, expect, it } from "vitest";
import { createAddedLanes } from "./added-lanes";

const KEY = "base.kanban-lanes:Opere.base:Bacheca";

const store = (first: unknown) => {
  const kept = new Map<string, unknown>([[KEY, first]]);
  const failures: unknown[] = [];
  let hold: Promise<void> = Promise.resolve();
  const lanes = createAddedLanes({
    viewState: async (key) => (kept.get(key) ?? null) as never,
    setViewState: async (key, value) => { await hold; kept.set(key, value); },
  }, "Opere.base", (failure) => failures.push(failure));
  return { kept, failures, lanes, slow: () => { let go = () => {}; hold = new Promise((resolve) => { go = resolve; }); return () => go(); } };
};

describe("le corsie aggiunte a mano", () => {
  it("si rileggono dopo le scritture ancora in volo", async () => {
    const { lanes, slow } = store(["In attesa"]);
    await lanes.load("Bacheca", "stato", () => true);
    expect([...lanes.of("Bacheca")]).toEqual(["In attesa"]);
    const go = slow();
    lanes.set("Bacheca", new Set());
    const reading = lanes.load("Bacheca", "cliente", () => true);
    go();
    await reading;
    expect([...lanes.of("Bacheca")]).toEqual([]);
  });

  it("non compaiono sulla proprietà nuova riletta prima della risposta, e restano se il file la rifiuta", async () => {
    const { lanes, kept } = store(["In attesa"]);
    await lanes.load("Bacheca", "stato", () => true);
    expect(await lanes.follow("Bacheca", "cliente", async () => {
      await lanes.load("Bacheca", "cliente", () => true);
      expect([...lanes.of("Bacheca")]).toEqual([]);
      return true;
    })).toBe(true);
    await lanes.saved();
    expect(kept.get(KEY)).toEqual([]);
    expect(lanes.follows("Bacheca", "stato")).toBe(false);
    lanes.set("Bacheca", new Set(["Rossi"]));
    expect(await lanes.follow("Bacheca", "stato", async () => false)).toBe(false);
    await lanes.saved();
    expect(kept.get(KEY)).toEqual(["Rossi"]);
  });

  it("un elenco salvato malformato si rifiuta, e una lettura superata non tocca niente", async () => {
    const { lanes } = store("rotto");
    await lanes.load("Bacheca", "stato", () => false);
    expect(lanes.of("Bacheca").size).toBe(0);
    await expect(lanes.load("Bacheca", "stato", () => true)).rejects.toThrow("malformate");
  });
});
