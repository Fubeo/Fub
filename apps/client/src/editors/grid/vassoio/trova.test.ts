// @vitest-environment happy-dom
// La riga Trova del foglio (`trova.ts`): una ricerca per parola, il conto, il
// passo fra le celle senza comandi, la sostituzione.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openLifetime, type Lifetime } from "../../../ui/lifetime";
import type { GridRun } from "../engine-host";
import { createGridFind, FIND_QUIET_MS, type FindEngine, type GridFind } from "./trova";

const found = (...cells: string[]): GridRun => ({
  ok: true,
  result: JSON.stringify({ count: cells.length, results: cells.map((cell) => ({ sheet: "Foglio1", cell, value: "x" })) }),
});
const NOTHING: GridRun = { ok: false, error: "Nessuna cella contiene «zz»", refusal: "grid.find.nothing_found" };

describe("la riga Trova del foglio", () => {
  let life: Lifetime;
  let surface: HTMLElement;
  let find: GridFind;
  let state: { active: string; sheet: string; doc: string; writable: boolean };
  let asked: [string, Record<string, unknown>][];
  let chosen: string[];
  let answer: (id: string, params: Record<string, unknown>) => GridRun | Promise<GridRun>;
  const commands: string[] = [];
  const focus = vi.fn();

  const row = () => surface.querySelector<HTMLElement>(".of-find");
  const word = () => row()!.querySelector<HTMLInputElement>(".of-fr .of-fi")!;
  const replacement = () => row()!.querySelector<HTMLInputElement>(".of-fr2 .of-fi")!;
  const second = () => row()!.querySelector<HTMLElement>(".of-fr2")!;
  const count = () => row()!.querySelector(".of-fn")!.textContent;
  const button = (id: string) => row()!.querySelector<HTMLButtonElement>(`[data-f="${id}"]`)!;
  const type = (text: string) => {
    word().value = text;
    word().dispatchEvent(new Event("input", { bubbles: true }));
  };
  const key = (target: HTMLElement, name: string, extra: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...extra });
    target.dispatchEvent(event);
    return event;
  };
  const quiet = () => vi.advanceTimersByTimeAsync(FIND_QUIET_MS);
  const searches = () => asked.filter(([id]) => id === "edit.find").map(([, params]) => params.what);

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    surface = document.createElement("div");
    surface.className = "grid-surface";
    const host = document.createElement("div");
    const viewport = document.createElement("div");
    viewport.className = "grid-viewport";
    surface.append(host, viewport);
    document.body.append(surface);
    state = { active: "B3", sheet: "s1", doc: "", writable: true };
    asked = [];
    chosen = [];
    commands.length = 0;
    focus.mockClear();
    answer = () => found("A1", "C3", "D9");
    const engine: FindEngine = {
      trayHost: () => host,
      run: async (id, params) => {
        const given = JSON.parse(params) as Record<string, unknown>;
        asked.push([id, given]);
        return answer(id, given);
      },
      selectionRefs: () => ({ active: state.active }),
      selectCell: (cell) => {
        chosen.push(cell);
        state.active = cell;
      },
      activeSheetId: () => state.sheet,
      getDoc: () => state.doc,
      writable: () => state.writable,
      command: (id) => {
        commands.push(id);
        return true;
      },
      focus,
    };
    life = openLifetime();
    find = createGridFind(engine, life);
  });
  afterEach(() => {
    life.close();
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  it("sta fra la barra della formula e la griglia, e prende il fuoco", () => {
    find.open(false);
    expect(surface.querySelector(".grid-viewport")!.previousElementSibling!.contains(row())).toBe(true);
    expect(document.activeElement).toBe(word());
    expect(second().hidden).toBe(true);
  });

  it("cerca una volta sola dopo la quiete, e conta dalla cella attiva", async () => {
    find.open(false);
    for (const text of ["t", "to", "tot"]) {
      type(text);
      await vi.advanceTimersByTimeAsync(FIND_QUIET_MS - 1);
    }
    expect(asked).toEqual([]);
    // Prima della risposta non si dice che non c'è niente.
    expect(count()).toBe("");
    await quiet();
    expect(asked).toEqual([["edit.find", { what: "tot", all: true }]]);
    expect(count()).toBe("2 di 3");
    expect(chosen).toEqual(["C3"]);
  });

  it("avanti e indietro girano fra le celle senza comandi nuovi", async () => {
    find.open(false);
    type("tot");
    await quiet();
    key(word(), "Enter");
    expect(count()).toBe("3 di 3");
    button("next").click();
    expect(count()).toBe("1 di 3");
    key(word(), "Enter", { shiftKey: true });
    button("prev").click();
    expect(chosen).toEqual(["C3", "D9", "A1", "D9", "C3"]);
    expect(searches()).toEqual(["tot"]);
  });

  it("Invio subito dopo l'ultimo tasto cerca senza aspettare", async () => {
    find.open(false);
    type("tot");
    key(word(), "Enter");
    await vi.advanceTimersByTimeAsync(0);
    expect(searches()).toEqual(["tot"]);
    await quiet();
    expect(searches()).toEqual(["tot"]);
    expect(count()).toBe("2 di 3");
  });

  it("senza risultati lo dice, e i pulsanti si spengono", async () => {
    answer = () => NOTHING;
    find.open(true);
    type("zz");
    await quiet();
    expect(count()).toBe("Nessun risultato");
    expect(row()!.querySelector(".of-fn")!.hasAttribute("data-none")).toBe(true);
    for (const id of ["prev", "next", "one", "all"]) expect(button(id).disabled).toBe(true);
    expect(chosen).toEqual([]);
  });

  it("scarta la risposta di una parola vecchia", async () => {
    const waiting: ((run: GridRun) => void)[] = [];
    answer = () => new Promise((resolve) => waiting.push(resolve));
    find.open(false);
    type("a");
    await quiet();
    type("ab");
    await quiet();
    waiting[1]!(found("D9"));
    await vi.advanceTimersByTimeAsync(0);
    waiting[0]!(found("A1", "A2"));
    await vi.advanceTimersByTimeAsync(0);
    expect(count()).toBe("1 di 1");
    expect(chosen).toEqual(["D9"]);
  });

  it("sostituisce la cella del conto, anche con la selezione altrove, e va alla prossima", async () => {
    find.open(true);
    expect(second().hidden).toBe(false);
    type("tot");
    await quiet();
    state.active = "Z99";
    replacement().value = "som";
    answer = (id) => {
      if (id === "edit.find") return found("A1", "D9");
      state.doc = "cambiato";
      return { ok: true, result: '{"replaced":1}' };
    };
    button("one").click();
    await vi.advanceTimersByTimeAsync(0);
    expect(asked[1]).toEqual(["edit.replace", { what: "tot", with: "som", all: false }]);
    expect(chosen.slice(1)).toEqual(["C3", "D9"]);
    expect(count()).toBe("2 di 2");
    // La modifica è la sua: non si cerca un'altra volta.
    find.refresh();
    await quiet();
    expect(searches()).toHaveLength(2);
  });

  it.each([
    ["one", ["F6"], false],
    ["all", [], true],
  ])("sostituire (%s) subito dopo aver cambiato parola cerca prima quella nuova", async (id, at, all) => {
    find.open(true);
    type("tot");
    await quiet();
    asked = [];
    chosen = [];
    answer = (command, { what }) => command === "edit.find" ? (what === "iva" ? found("F6") : found("A1", "C3")) : { ok: true, result: '{"replaced":1}' };
    type("iva");
    replacement().value = "IVA";
    button(id).click();
    await vi.advanceTimersByTimeAsync(0);
    expect(asked.slice(0, 2)).toEqual([
      ["edit.find", { what: "iva", all: true }],
      ["edit.replace", { what: "iva", with: "IVA", all }],
    ]);
    expect(chosen).not.toContain("C3");
    expect(chosen).toEqual(expect.arrayContaining(at));
  });

  it("una parola senza risultati non sostituisce la cella della parola di prima", async () => {
    find.open(true);
    type("tot");
    await quiet();
    answer = () => NOTHING;
    asked = [];
    type("zz");
    button("one").click();
    await vi.advanceTimersByTimeAsync(0);
    expect(asked.map(([id]) => id)).toEqual(["edit.find"]);
  });

  it("se la parola resta nella cella sostituita, va avanti lo stesso", async () => {
    find.open(true);
    type("tot");
    await quiet();
    replacement().value = "totale";
    answer = (id) => (id === "edit.find" ? found("A1", "C3", "D9") : { ok: true, result: '{"replaced":1}' });
    button("one").click();
    await vi.advanceTimersByTimeAsync(0);
    expect(count()).toBe("3 di 3");
  });

  it("sostituisce tutte con un comando solo", async () => {
    find.open(true);
    type("tot");
    await quiet();
    replacement().value = "som";
    answer = (id) => (id === "edit.find" ? NOTHING : { ok: true, result: '{"replaced":3}' });
    button("all").click();
    await vi.advanceTimersByTimeAsync(0);
    expect(asked.filter(([id]) => id === "edit.replace")).toEqual([["edit.replace", { what: "tot", with: "som", all: true }]]);
    expect(count()).toBe("Nessun risultato");
  });

  it("Ctrl H con la parola scritta porta a ciò che la sostituisce, e Ctrl F torna alla parola", async () => {
    find.open(false);
    type("tot");
    await quiet();
    expect(key(word(), "h", { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(second().hidden).toBe(false);
    expect(document.activeElement).toBe(replacement());
    key(replacement(), "f", { ctrlKey: true });
    expect(document.activeElement).toBe(word());
    expect(second().hidden).toBe(false);
    expect(surface.querySelectorAll(".of-find")).toHaveLength(1);
  });

  it.each([
    ["foglio", () => { state.sheet = "s2"; }],
    ["contenuto", () => { state.doc = "altro"; }],
  ])("cambiato il %s, sostituire aspetta le celle nuove", async (_what, change) => {
    find.open(true);
    type("tot");
    await quiet();
    change();
    const free: ((run: GridRun) => void)[] = [];
    answer = (id) => id === "edit.find" ? new Promise((resolve) => { free.push(resolve); }) : { ok: true, result: '{"replaced":1}' };
    find.refresh();
    asked = [];
    chosen = [];
    button("one").click();
    await vi.advanceTimersByTimeAsync(0);
    expect(asked.map(([id]) => id)).toEqual(["edit.find"]);
    expect(chosen).toEqual([]);
    for (const each of free) each(found("Z9"));
    await vi.advanceTimersByTimeAsync(0);
    expect(asked[1]![0]).toBe("edit.replace");
    expect(chosen[chosen.length - 1]).toBe("Z9");
  });

  it("se il foglio cambia mentre le celle arrivano non si sostituisce, e si ricerca", async () => {
    find.open(true);
    type("tot");
    await quiet();
    type("iva");
    asked = [];
    answer = () => { state.sheet = "s2"; return found("F6"); };
    button("one").click();
    await vi.advanceTimersByTimeAsync(0);
    expect(asked.map(([id]) => id)).toEqual(["edit.find", "edit.find"]);
  });

  it("in sola lettura si cerca e non si sostituisce, anche se ci si passa a riga aperta", async () => {
    find.open(true);
    type("tot");
    await quiet();
    state.writable = false;
    find.refresh();
    await quiet();
    expect(word().value).toBe("tot");
    expect(count()).toBe("2 di 3");
    expect(second().hidden).toBe(true);
    expect(button("rep").hidden).toBe(true);
    find.open(true);
    expect(second().hidden).toBe(true);
    expect(surface.querySelectorAll(".of-find")).toHaveLength(1);
  });

  it("un altro foglio, o un foglio cambiato, si cerca di nuovo senza spostare la selezione", async () => {
    find.open(false);
    type("tot");
    await quiet();
    find.refresh();
    expect(searches()).toHaveLength(1);
    answer = () => found("B2");
    state.sheet = "s2";
    find.refresh();
    await vi.advanceTimersByTimeAsync(0);
    expect(count()).toBe("1 di 1");
    state.doc = "altro";
    find.refresh();
    await vi.advanceTimersByTimeAsync(0);
    expect(searches()).toHaveLength(3);
    expect(chosen).toEqual(["C3"]);
  });

  it("Esc chiude da ogni comando, rende il fuoco e non arriva oltre", async () => {
    const outside = vi.fn();
    surface.addEventListener("keydown", outside);
    for (const from of [() => word(), () => button("close")]) {
      find.open(false);
      type("tot");
      key(from(), "Escape");
      expect(row()).toBeNull();
    }
    expect(outside).not.toHaveBeenCalled();
    expect(focus).toHaveBeenCalledTimes(2);
    await quiet();
    expect(asked).toEqual([]);
  });

  it("Esc di una composizione la lascia, e la riga resta aperta", () => {
    find.open(false);
    word().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", isComposing: true, bubbles: true, cancelable: true }));
    expect(row()).not.toBeNull();
  });

  it("chiuso il foglio non resta niente", async () => {
    find.open(false);
    type("tot");
    life.close();
    await quiet();
    expect(row()).toBeNull();
    expect(asked).toEqual([]);
    find.open(false);
    expect(row()).toBeNull();
  });
});
