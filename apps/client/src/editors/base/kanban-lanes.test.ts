import { describe, expect, it, vi } from "vitest";
import { laneAdded, MAX_ADDED_LANES, writeLane } from "./kanban-lanes";

const conflict = { kind: "conflict", message: "cambiata" };

describe("le corsie aggiunte a mano", () => {
  it("oltre il limite non se ne aggiungono, ma una si rinomina", () => {
    const full = Array.from({ length: MAX_ADDED_LANES }, (_, index) => `c${index}`);
    expect(laneAdded(full, "nuova")).toBeNull();
    expect(laneAdded(full, "c3")?.size).toBe(MAX_ADDED_LANES);
    const renamed = laneAdded(full, "nuova", "c3")!;
    expect([renamed.size, renamed.has("nuova"), renamed.has("c3")]).toEqual([MAX_ADDED_LANES, true, false]);
  });
});

describe("il nome nuovo scritto nelle note di una corsia", () => {
  it("una preparazione rifiutata non scrive niente e lo dice", async () => {
    const write = vi.fn(async () => {});
    await expect(writeLane(async () => { throw new Error("troppe"); }, 3, write, "A", "B")).rejects.toThrow("La colonna «A» non è diventata «B», e nessuna nota è cambiata: troppe");
    expect(write).not.toHaveBeenCalled();
  });

  it("un conflitto non ferma le altre note, un altro errore sì", async () => {
    const writing = (failure: unknown) => vi.fn(async (edit: number) => { if (edit === 2) throw failure; });
    const past = writing(conflict);
    await expect(writeLane(async () => [1, 2, 3], 3, past, "A", "B")).rejects.toThrow("solo in 2 note su 3");
    expect(past).toHaveBeenCalledTimes(3);
    const stopped = writing(new Error("disco pieno"));
    await expect(writeLane(async () => [1, 2, 3], 3, stopped, "A", "B")).rejects.toThrow("solo in 1 note su 3: disco pieno");
    expect(stopped).toHaveBeenCalledTimes(2);
  });

  it("una corsia vuota cambia nome senza chiedere niente al core", async () => {
    const prepare = vi.fn(async () => []);
    await writeLane(prepare, 0, async () => {}, "A", "B");
    expect(prepare).not.toHaveBeenCalled();
  });
});
