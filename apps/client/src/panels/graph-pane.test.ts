// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { emit } from "../state/store";
import {
  focusedGraphPane,
  graphPaneOf,
  graphPanes,
  onGraphPaneChange,
  registerGraphPane,
  setGraphMode,
} from "./graph-pane";

function makePane(id: string): HTMLElement {
  const pane = document.createElement("div");
  pane.dataset.pane = id;
  const host = document.createElement("div");
  pane.append(host);
  document.body.append(pane);
  return host;
}

afterEach(() => {
  for (const e of [...graphPanes()]) e.dispose();
  document.body.innerHTML = "";
});

describe("panels/graph-pane", () => {
  it("sceglie il riquadro a fuoco, altrimenti l'ultimo toccato, altrimenti l'unico o null", () => {
    expect(focusedGraphPane("a")).toBeNull();

    const a = makePane("a");
    const b = makePane("b");
    const ea = registerGraphPane(a, { setMode: vi.fn(), note: () => "A.md" });
    expect(focusedGraphPane("altro")).toBe(ea);

    const eb = registerGraphPane(b, { setMode: vi.fn(), note: () => "B.md" });
    expect(focusedGraphPane("b")).toBe(eb);
    expect(focusedGraphPane("a")).toBe(ea);
    expect(focusedGraphPane("nessuno")).toBe(eb);
    expect(graphPaneOf("a")).toBe(ea);

    ea.touch();
    expect(focusedGraphPane("nessuno")).toBe(ea);
  });

  it("update con gli stessi valori non avvisa; con un count diverso avvisa una volta", () => {
    const host = makePane("a");
    const entry = registerGraphPane(host, { setMode: vi.fn(), note: () => null });
    const spy = vi.fn();
    const off = onGraphPaneChange(spy);

    entry.update({ mode: "esplora", count: null, say: "" });
    expect(spy).toHaveBeenCalledTimes(0);

    entry.update({ count: { notes: 10, links: 12 } });
    expect(spy).toHaveBeenCalledTimes(1);

    entry.update({ count: { notes: 10, links: 12 } });
    expect(spy).toHaveBeenCalledTimes(1);
    off();
  });

  it("setGraphMode chiama setMode senza cambiare lo stato da solo; note() torna null dopo dispose", () => {
    expect(setGraphMode("modifica")).toBe(false);

    const setMode = vi.fn();
    const host = makePane("a");
    const entry = registerGraphPane(host, { setMode, note: () => "Progetto.md" });
    expect(entry.note()).toBe("Progetto.md");
    expect(setGraphMode("esplora", entry)).toBe(false);
    expect(setGraphMode("modifica", entry)).toBe(true);
    expect(setMode).toHaveBeenCalledWith("modifica");
    expect(entry.state().mode).toBe("esplora");

    entry.dispose();
    expect(entry.note()).toBeNull();
  });

  it("gli avvisi non rientrano e un errore in un ascoltatore non ferma gli altri", () => {
    const host = makePane("a");
    const entry = registerGraphPane(host, { setMode: vi.fn(), note: () => null });
    const order: string[] = [];
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    let bCalls = 0;
    const off1 = onGraphPaneChange(() => {
      order.push("a");
      if (entry.state().say === "primo") entry.update({ say: "secondo" });
    });
    const off2 = onGraphPaneChange(() => {
      order.push("b");
      if (++bCalls === 1) throw new Error("boom");
    });
    const off3 = onGraphPaneChange(() => {
      order.push("c");
    });

    entry.update({ say: "primo" });
    expect(order).toEqual(["a", "b", "c", "a", "b", "c"]);
    expect(errSpy).toHaveBeenCalledTimes(1);

    off1();
    off2();
    off3();
    errSpy.mockRestore();
  });

  it("una seconda registrazione sullo stesso host lascia una voce sola e l'ultimo disposer sgancia layout", () => {
    const host = makePane("a");
    registerGraphPane(host, { setMode: vi.fn(), note: () => "1" });
    registerGraphPane(host, { setMode: vi.fn(), note: () => "2" });
    expect(graphPanes()).toHaveLength(1);
    expect(graphPanes()[0]!.note()).toBe("2");

    const spy = vi.fn();
    const off = onGraphPaneChange(spy);
    off();
    off();
    emit("layout");
    expect(spy).toHaveBeenCalledTimes(0);
  });
});
