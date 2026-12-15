// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { balanceGroupsInColumns, openAllForSheet, type AllForEntry } from "./tutto-per";

describe("spatial/chrome/tutto-per (Piano 8 T15)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("riempie a turno la colonna più corta, col peso di svzAllFor", () => {
    const rows = ["a", "a", "a", "b", "c", "c", "d"];
    const cols = balanceGroupsInColumns(rows, (r) => r);
    expect(cols.map((c) => c.groups.map((g) => g.title))).toEqual([["a"], ["b", "d"], ["c"]]);
    expect(cols[1]!.weight).toBeCloseTo(4.8);
  });

  it("apre accanto al pulsante, esegue la riga scelta e chiude; una riga spenta non fa niente", () => {
    const anchor = document.createElement("button");
    document.body.append(anchor);
    const runDup = vi.fn();
    const runOff = vi.fn();
    const entries: AllForEntry[] = [
      { id: "dup", group: "Disponi", label: "Duplica", shortcut: "Ctrl D", run: runDup },
      { id: "rot", group: "Disponi", label: "Ruota", opensDialog: true, run: vi.fn() },
      { id: "ren", group: "Nome", label: "Rinomina", disabled: true, disabledReason: "Scegli un oggetto solo", run: runOff },
    ];
    const sheet = openAllForSheet({ anchor, subjectLabel: "Rettangolo", entries });
    expect(sheet.el.classList.contains("draw-tutto-per")).toBe(true);
    expect(sheet.el.querySelector(".draw-tutto-per-h")!.textContent).toBe("Tutto per Rettangolo3");
    expect(sheet.el.querySelectorAll(".draw-tutto-per-col")).toHaveLength(3);
    expect([...sheet.el.querySelectorAll(".draw-tutto-per-sec")].map((s) => s.textContent)).toEqual(["Disponi2", "Nome1"]);
    const rows = [...sheet.el.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
    expect(rows.map((r) => r.querySelector("span")!.textContent)).toEqual(["Duplica", "Ruota…", "Rinomina"]);
    expect(rows[2]!.title).toBe("Scegli un oggetto solo");
    expect(document.activeElement).toBe(rows[0]);
    rows[2]!.click();
    expect(runOff).not.toHaveBeenCalled();
    rows[0]!.click();
    expect(runDup).toHaveBeenCalledTimes(1);
    expect(sheet.el.isConnected).toBe(false);
  });

  it("Esc chiude e rende il fuoco al pulsante", () => {
    const anchor = document.createElement("button");
    document.body.append(anchor);
    const sheet = openAllForSheet({ anchor, subjectLabel: "2 oggetti", entries: [{ id: "x", group: "G", label: "X", run: vi.fn() }] });
    sheet.el.querySelector("button")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(sheet.el.isConnected).toBe(false);
    expect(document.activeElement).toBe(anchor);
  });
});
