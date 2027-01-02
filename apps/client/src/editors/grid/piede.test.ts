// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { openLifetime } from "../../ui/lifetime";
import { KEPT_HISTORY, pressFieldHistory } from "../../ui/field-history-test-support";
import { footerNumber, footerStats, footerTabColors, mountFooter, type FooterDeps, type FooterSelectionStats, type FooterTabColor } from "./piede";

const SHEETS = [
  { id: "s1", name: "Ricavi" },
  { id: "s2", name: "Spese" },
  { id: "s3", name: "Note" },
];

/// Un piede montato su un host nel documento, con le dipendenze date.
function mounted(deps: Partial<FooterDeps> = {}) {
  const life = openLifetime();
  const host = document.createElement("div");
  host.className = "grid-sheets";
  document.body.append(host);
  const onSelect = vi.fn();
  const ctrl = mountFooter(host, { lifetime: life, debounceMs: 200, onSelect, ...deps });
  ctrl.setSheets(SHEETS, "s1");
  const tab = (id: string) => host.querySelector<HTMLButtonElement>(`.xl-st[data-sheet-id="${id}"]`)!;
  const dot = (id: string) => tab(id).querySelector<HTMLElement>(".xl-dot")!;
  const stats = () => host.querySelector(".xl-stats")?.textContent ?? "";
  const close = () => {
    life.close();
    host.remove();
  };
  return { life, host, ctrl, onSelect, tab, dot, stats, close };
}

/// Una promessa che la prova scioglie quando vuole.
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("editors/grid/piede (Piano 7 T40)", () => {
  it("rende una linguetta per foglio, con la scelta segnata e il «+»", () => {
    const onInsertSheet = vi.fn();
    const { host, tab, close } = mounted({ onInsertSheet });
    expect(host.classList.contains("xl-foot")).toBe(true);
    expect([...host.querySelectorAll(".xl-st")].map((b) => b.textContent)).toEqual(["Ricavi", "Spese", "Note"]);
    expect(host.querySelector(".xl-sheets")?.getAttribute("role")).toBe("tablist");
    expect(tab("s1").getAttribute("aria-selected")).toBe("true");
    expect(tab("s1").tabIndex).toBe(0);
    expect(tab("s2").tabIndex).toBe(-1);
    host.querySelector<HTMLButtonElement>(".xl-add")!.click();
    expect(onInsertSheet).toHaveBeenCalledTimes(1);
    close();
  });

  it("la linguetta scelta torna in vista quando la fila si stringe, non quando si scorre", () => {
    const seen: (() => void)[] = [];
    const observed = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class {
      constructor(private readonly run: ResizeObserverCallback) {}
      observe(el: Element) {
        if (el.classList.contains("xl-sheets")) seen.push(() => this.run([], this as unknown as ResizeObserver));
      }
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    try {
      const { host, ctrl, tab, close } = mounted();
      let width = 300;
      Object.defineProperty(host.querySelector(".xl-sheets")!, "clientWidth", { configurable: true, get: () => width });
      ctrl.select("s3");
      const shown = vi.fn();
      tab("s3").scrollIntoView = shown;
      const measure = () => seen.forEach((run) => run());
      measure();
      shown.mockClear();
      measure();
      expect(shown).not.toHaveBeenCalled();
      width = 120;
      measure();
      expect(shown).toHaveBeenCalledWith({ block: "nearest", inline: "nearest" });
      close();
    } finally {
      globalThis.ResizeObserver = observed;
    }
  });

  it("scegliere un foglio aggiorna i segni senza rifare le linguette", () => {
    const onDone = vi.fn();
    const { ctrl, onSelect, tab, close } = mounted({ onDone });
    const before = tab("s2");
    before.click();
    expect(onSelect).toHaveBeenCalledWith("s2");
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(tab("s2")).toBe(before);
    expect(before.getAttribute("aria-selected")).toBe("true");
    // Lo stesso foglio scelto dal motore non richiama `onSelect`.
    ctrl.select("s3");
    expect(tab("s3").getAttribute("aria-selected")).toBe("true");
    expect(onSelect).toHaveBeenCalledTimes(1);
    close();
  });

  it("le frecce si fermano al primo e all'ultimo foglio; Inizio e Fine ci saltano", () => {
    const { host, onSelect, close } = mounted();
    const tablist = host.querySelector<HTMLElement>(".xl-sheets")!;
    const key = (k: string) => tablist.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
    key("ArrowLeft");
    expect(onSelect).not.toHaveBeenCalled();
    key("End");
    expect(onSelect).toHaveBeenLastCalledWith("s3");
    key("ArrowRight");
    expect(onSelect).toHaveBeenCalledTimes(1);
    key("Home");
    expect(onSelect).toHaveBeenLastCalledWith("s1");
    key("ArrowRight");
    expect(onSelect).toHaveBeenLastCalledWith("s2");
    close();
  });

  it("legge i colori una volta per richiesta, scarta la risposta vecchia e toglie il colore che se ne va", async () => {
    const first = deferred<readonly FooterTabColor[] | null>();
    const second = deferred<readonly FooterTabColor[] | null>();
    const third = deferred<readonly FooterTabColor[] | null>();
    const answers = [first.promise, second.promise, third.promise];
    const fetchTabColors = vi.fn(() => answers.shift()!);
    const { ctrl, dot, close } = mounted({ fetchTabColors });
    expect(fetchTabColors).not.toHaveBeenCalled();
    ctrl.refreshTabColors();
    ctrl.refreshTabColors();
    expect(fetchTabColors).toHaveBeenCalledTimes(2);
    second.resolve([{ id: "s1", color: "#00B050" }, { id: "s2", color: null }]);
    await Promise.resolve();
    first.resolve([{ id: "s1", color: "#FF0000" }]);
    await Promise.resolve();
    expect(dot("s1").style.getPropertyValue("--c")).toBe("#00B050");
    expect(dot("s1").style.getPropertyValue("--cn")).not.toBe("");
    expect(dot("s2").hasAttribute("style")).toBe(false);
    // Il colore tolto dal foglio: l'attributo se ne va, non resta vuoto.
    ctrl.refreshTabColors();
    third.resolve([{ id: "s1", color: null }]);
    await Promise.resolve();
    expect(dot("s1").hasAttribute("style")).toBe(false);
    close();
  });

  it("rinomina sul posto: un nome rifiutato lascia il campo aperto, uno preso lo chiude e rende il fuoco", async () => {
    const answers = [false, false, true];
    const onRenameSheet = vi.fn(async () => answers.shift()!);
    const onDone = vi.fn();
    const { host, tab, close } = mounted({ onRenameSheet, onDone });
    tab("s2").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    const input = host.querySelector<HTMLInputElement>(".xl-st.editing input")!;
    expect(input).not.toBeNull();
    expect(input.spellcheck).toBe(false);
    // Il campo ferma i suoi tasti: annulla e ripeti li muove lui.
    expect(pressFieldHistory(input)).toEqual(KEPT_HISTORY);
    expect(input.getAttribute("aria-label")).not.toBe("");
    // Il nome tiene il posto sotto il campo: la linguetta è larga quanto lui.
    const place = host.querySelector<HTMLElement>(".xl-st.editing > .xl-st-name")!;
    expect(place.contains(input)).toBe(true);
    expect(place.textContent).toBe("Spese");
    expect(place.style.minWidth).toBe("");
    input.value = "";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(place.style.minWidth).toBe("36px");
    // Anche il nome vuoto va al foglio, che dice perché non lo prende.
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await Promise.resolve();
    await Promise.resolve();
    expect(onRenameSheet).toHaveBeenLastCalledWith("s2", "");
    expect(host.querySelector(".xl-st.editing input")).toBe(input);
    input.value = "Ricavi";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(place.textContent).toBe("Ricavi");
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await Promise.resolve();
    await Promise.resolve();
    expect(onRenameSheet).toHaveBeenLastCalledWith("s2", "Ricavi");
    expect(host.querySelector(".xl-st.editing input")).toBe(input);
    expect(onDone).not.toHaveBeenCalled();
    input.value = "Costi";
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await Promise.resolve();
    await Promise.resolve();
    expect(onRenameSheet).toHaveBeenLastCalledWith("s2", "Costi");
    expect(host.querySelector(".xl-st.editing")).toBeNull();
    expect(onDone).toHaveBeenCalledTimes(1);
    close();
  });

  it("l'Invio e l'Esc di una composizione (IME) sono della parola, non del nome", () => {
    const onRenameSheet = vi.fn(() => true);
    const { host, tab, close } = mounted({ onRenameSheet });
    tab("s1").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    const input = host.querySelector<HTMLInputElement>(".xl-st.editing input")!;
    input.value = "売上";
    for (const key of ["Enter", "Escape"]) {
      input.dispatchEvent(new KeyboardEvent("keydown", { key, isComposing: true, bubbles: true }));
    }
    expect(onRenameSheet).not.toHaveBeenCalled();
    expect(host.querySelector(".xl-st.editing input")).toBe(input);
    close();
  });

  it.each([["cambiato", "Costi"], ["com'era", "Spese"]])("chi lascia il nome %s per un altro campo ci resta: la griglia non si riprende il fuoco", async (_come, nome) => {
    const onDone = vi.fn();
    const { host, tab, close } = mounted({ onRenameSheet: () => Promise.resolve(true), onDone });
    const altro = document.body.appendChild(document.createElement("input"));
    tab("s2").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    const input = host.querySelector<HTMLInputElement>(".xl-st.editing input")!;
    input.value = nome;
    altro.focus();
    await new Promise((fatto) => setTimeout(fatto, 0));
    expect(host.querySelector(".xl-st.editing")).toBeNull();
    expect(onDone).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(altro);
    altro.remove();
    close();
  });

  it("Esc lascia il nome com'era senza chiedere niente; in sola lettura non si rinomina", () => {
    const onRenameSheet = vi.fn(() => true);
    const { host, ctrl, tab, close } = mounted({ onRenameSheet });
    tab("s1").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    const input = host.querySelector<HTMLInputElement>(".xl-st.editing input")!;
    input.value = "Altro";
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(onRenameSheet).not.toHaveBeenCalled();
    expect(tab("s1").textContent).toBe("Ricavi");
    ctrl.setReadOnly(true);
    expect(host.querySelector<HTMLButtonElement>(".xl-add")?.hidden).toBe(true);
    tab("s1").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(host.querySelector(".xl-st.editing")).toBeNull();
    close();
  });

  it.each([
    ["la cartella passa in sola lettura", (ctrl: ReturnType<typeof mounted>["ctrl"]) => ctrl.setReadOnly(true)],
    ["il suo foglio non c'è più", (ctrl: ReturnType<typeof mounted>["ctrl"]) => ctrl.setSheets(SHEETS.slice(1), "s2")],
  ])("il nome che si sta scrivendo si chiude senza darlo se %s", (_name, turn) => {
    const onRenameSheet = vi.fn(() => true);
    const { host, ctrl, tab, close } = mounted({ onRenameSheet });
    tab("s1").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    host.querySelector<HTMLInputElement>(".xl-st.editing input")!.value = "Altro";
    turn(ctrl);
    expect(host.querySelector(".xl-st input")).toBeNull();
    expect(onRenameSheet).not.toHaveBeenCalled();
    close();
  });

  it("in sola lettura il nome si chiude anche mentre il foglio risponde", async () => {
    const answer = deferred<boolean>();
    const { host, ctrl, tab, close } = mounted({ onRenameSheet: () => answer.promise });
    tab("s1").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    const input = host.querySelector<HTMLInputElement>(".xl-st.editing input")!;
    input.value = "Altro";
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    ctrl.setReadOnly(true);
    expect(host.querySelector(".xl-st input")).toBeNull();
    answer.resolve(false);
    await answer.promise;
    await Promise.resolve();
    expect(host.querySelector(".xl-st input")).toBeNull();
    close();
  });

  it("la risposta in ritardo di un foglio tolto non chiude il nome di un altro", async () => {
    const answer = deferred<boolean>();
    const { host, ctrl, tab, close } = mounted({ onRenameSheet: () => answer.promise });
    tab("s1").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    const input = host.querySelector<HTMLInputElement>(".xl-st.editing input")!;
    input.value = "Altro";
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    ctrl.setSheets(SHEETS.slice(1), "s2");
    tab("s2").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(host.querySelector(".xl-st.editing input")).not.toBeNull();
    answer.resolve(true);
    await answer.promise;
    await Promise.resolve();
    await Promise.resolve();
    expect(host.querySelector(".xl-st.editing input")).not.toBeNull();
    close();
  });

  it("chiuso il nome, la linguetta premuta è ancora la stessa: il clic arriva", () => {
    const { host, tab, close } = mounted({ onRenameSheet: () => true });
    tab("s1").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    const pressed = tab("s2");
    const input = host.querySelector<HTMLInputElement>(".xl-st.editing input")!;
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(tab("s2")).toBe(pressed);
    expect(tab("s1").classList.contains("editing")).toBe(false);
    expect(tab("s1").textContent).toBe("Ricavi");
    close();
  });

  it("le somme arrivano dopo la quiete, la risposta vecchia si scarta e una cella sola le toglie", async () => {
    vi.useFakeTimers();
    const first = deferred<FooterSelectionStats | null>();
    const second = deferred<FooterSelectionStats | null>();
    const answers = [first.promise, second.promise];
    const fetchSelectionStats = vi.fn(() => answers.shift()!);
    const { ctrl, stats, close } = mounted({ fetchSelectionStats });
    ctrl.notifySelection(true);
    await vi.advanceTimersByTimeAsync(199);
    expect(fetchSelectionStats).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    ctrl.notifySelection(true);
    await vi.advanceTimersByTimeAsync(200);
    second.resolve({ count: 3, numbers: 3, sum: "60", average: "20" });
    await Promise.resolve();
    first.resolve({ count: 99, numbers: 99, sum: "9.999", average: "101" });
    await Promise.resolve();
    expect(stats()).toContain("Media 20");
    expect(stats()).toContain("Conteggio 3");
    expect(stats()).toContain("Somma 60");
    expect(stats()).not.toContain("9.999");
    ctrl.notifySelection(false);
    expect(stats()).toBe("");
    close();
  });

  it("smontato non lascia niente: nessun figlio, nessun ascoltatore, nessuna lettura in volo", async () => {
    vi.useFakeTimers();
    const colors = deferred<readonly FooterTabColor[] | null>();
    const fetchSelectionStats = vi.fn(async () => ({ count: 2, numbers: 2, sum: "3", average: "1,5" }));
    const onSelect = vi.fn();
    const { host, ctrl, life } = mounted({ fetchTabColors: () => colors.promise, fetchSelectionStats, onSelect });
    const tablist = host.querySelector<HTMLElement>(".xl-sheets")!;
    const firstTab = host.querySelector<HTMLButtonElement>(".xl-st")!;
    ctrl.refreshTabColors();
    ctrl.notifySelection(true);
    life.close();
    expect(host.children).toHaveLength(0);
    expect(host.classList.contains("xl-foot")).toBe(false);
    await vi.advanceTimersByTimeAsync(500);
    expect(fetchSelectionStats).not.toHaveBeenCalled();
    colors.resolve([{ id: "s1", color: "#FF0000" }]);
    await Promise.resolve();
    // Gli elementi staccati non ascoltano più.
    host.append(tablist);
    firstTab.click();
    tablist.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
    expect(onSelect).not.toHaveBeenCalled();
    host.remove();
  });
});

describe("footerStats e footerTabColors", () => {
  it("scrive somma e media col formato del provider, se c'è", () => {
    expect(footerStats({ kind: "range", filled: 3, stats: { numbers: 3, sum: 1234.5, average: 411.5 } }, "it-IT")).toEqual({
      count: 3,
      numbers: 3,
      sum: footerNumber(1234.5, "it-IT"),
      average: footerNumber(411.5, "it-IT"),
    });
    expect(footerNumber(1234.5, "it-IT")).toBe("1.234,50");
    expect(footerNumber(12000, "en-US")).toBe("12,000");
    const formatted = footerStats(
      { kind: "range", filled: 2, stats: { numbers: 2, sum: 30, average: 15, formatted: { sum: "30,00 €", average: "15,00 €" } } },
      "it-IT",
    );
    expect(formatted).toMatchObject({ sum: "30,00 €", average: "15,00 €" });
  });

  it("niente somme per un intervallo contato a metà, una cella o celle vuote", () => {
    expect(footerStats({ kind: "range", partial: true, filled: 5, stats: { numbers: 5, sum: 1, average: 1 } }, "it-IT")).toBeNull();
    expect(footerStats({ kind: "cell", filled: 1 }, "it-IT")).toBeNull();
    expect(footerStats({ kind: "range", filled: 0 }, "it-IT")).toBeNull();
    expect(footerStats(null, "it-IT")).toBeNull();
    expect(footerStats({ kind: "range", filled: 4, stats: { numbers: 0 } }, "it-IT")).toEqual({ count: 4, numbers: 0, sum: "", average: "" });
  });

  it("legge i colori delle linguette e scarta le voci rotte", () => {
    expect(footerTabColors({ sheets: [{ id: "s1", color: "#2f8f46" }, { id: "s2", color: "" }, { id: 3 }, { id: "s4" }] })).toEqual([
      { id: "s1", color: "#2f8f46" },
      { id: "s2", color: null },
      { id: "s4", color: null },
    ]);
    expect(footerTabColors({})).toBeNull();
  });
});
