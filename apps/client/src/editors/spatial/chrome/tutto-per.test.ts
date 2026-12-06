// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { balanceGroupsInColumns, openAllForSheet, type AllForEntry } from "./tutto-per";

describe("spatial/chrome/tutto-per (Piano 8 T15)", () => {
  it("bilancia le sezioni su 3 colonne, esegue il comando scelto e chiude con Esc rendendo il fuoco", () => {
    const runDup = vi.fn();
    const runDisabled = vi.fn();
    const entries: AllForEntry[] = [
      { id: "dup", group: "Modifica", label: "Duplica", shortcut: "Ctrl D", run: runDup },
      { id: "del", group: "Modifica", label: "Elimina", shortcut: "Canc", run: vi.fn() },
      { id: "rot", group: "Oggetto", label: "Ruota", opensDialog: true, run: vi.fn() },
      { id: "grp", group: "Oggetto", label: "Raggruppa", disabled: true, disabledReason: "Scegli più oggetti", run: runDisabled },
      { id: "al", group: "Allinea", label: "Centra", run: vi.fn() },
      { id: "ord", group: "Ordine", label: "In primo piano", run: vi.fn() },
    ];

    const cols = balanceGroupsInColumns(entries, (e) => e.group, 3);
    expect(cols).toHaveLength(3);
    expect(cols.flatMap((c) => c.groups).map((g) => g.title)).toHaveLength(4);

    const host = document.createElement("div");
    const trigger = document.createElement("button");
    document.body.append(host, trigger);

    const sheet = openAllForSheet({
      host,
      subjectLabel: "Rettangolo",
      entries,
      returnFocus: trigger,
    });
    expect(sheet.el.querySelector(".svz-flyh b")?.textContent).toBe("Tutto per Rettangolo");
    expect(sheet.el.querySelectorAll(".svz-col")).toHaveLength(3);

    // Voce disabilitata non si esegue
    const disabledBtn = sheet.el.querySelector<HTMLButtonElement>('[aria-disabled="true"]')!;
    disabledBtn.click();
    expect(runDisabled).not.toHaveBeenCalled();

    // Voce valida esegue e chiude
    sheet.el.querySelector<HTMLButtonElement>('[data-svzr="0"]')!.click();
    expect(runDup).toHaveBeenCalledTimes(1);
    expect(host.querySelector(".draw-tutto-per")).toBeNull();

    // Esc chiude e rende il fuoco al trigger
    const sheet2 = openAllForSheet({
      host,
      subjectLabel: "2 oggetti",
      entries,
      returnFocus: trigger,
    });
    sheet2.el.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(host.querySelector(".draw-tutto-per")).toBeNull();
    expect(document.activeElement).toBe(trigger);

    host.remove();
    trigger.remove();
  });
});
