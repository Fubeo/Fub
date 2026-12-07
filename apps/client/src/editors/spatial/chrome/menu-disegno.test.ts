// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import type { MenuItem } from "../../../ui/menu";
import { countMenuLeaves, flattenGroupSections, openDrawMenuSheet } from "./menu-disegno";

describe("spatial/chrome/menu-disegno (Piano 8 T12)", () => {
  it("conta le foglie ricorsivamente, passa fra i due piani con mouse/tastiera, tiene scelte e voci spente e rende 300 voci al volo", () => {
    const runLeft = vi.fn();
    const runGrid = vi.fn();
    const runDisabled = vi.fn();

    const items: MenuItem[] = [
      {
        label: "Oggetto",
        items: [
          { label: "Duplica", hint: "Ctrl D", run: vi.fn() },
          {
            label: "Disponi",
            items: [
              { label: "In primo piano", run: vi.fn() },
              {
                label: "Allinea",
                items: [{ label: "A sinistra", run: runLeft }],
              },
            ],
          },
          { label: "Blocca", disabled: true, description: "Scegli prima un oggetto", run: runDisabled },
        ],
      },
      {
        label: "Vista",
        items: [
          { label: "Griglia", choice: "checkbox", checked: false, keep: true, run: runGrid },
        ],
      },
      { label: "Vuoto", items: [] },
    ];

    expect(countMenuLeaves(items[0]!)).toBe(4);
    const flat = flattenGroupSections(items[0]!);
    expect(flat.map((s) => s.title)).toEqual([null, "Disponi", null]);
    expect(flat[1]!.items.map((x) => x.displayLabel)).toEqual(["In primo piano", "Allinea › A sinistra"]);

    const host = document.createElement("div");
    const trigger = document.createElement("button");
    document.body.append(host, trigger);

    const sheet = openDrawMenuSheet({
      host,
      items,
      workspace: "full",
      returnFocus: trigger,
    });

    // Gruppo vuoto omesso; primo piano mostra Oggetto (4 ›) e Vista (1 ›)
    const rootGroups = sheet.el.querySelectorAll<HTMLButtonElement>("[data-svzg]");
    expect(rootGroups).toHaveLength(2);
    expect(rootGroups[0]!.querySelector(".svz-sub")?.textContent).toBe("4 ›");

    // Tastiera: ArrowRight entra in Oggetto, ArrowLeft torna col fuoco su Oggetto
    rootGroups[0]!.focus();
    sheet.el.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(sheet.el.classList.contains("draw-menu-gruppo")).toBe(true);
    expect(sheet.el.textContent).toContain("Allinea › A sinistra");

    // Voce spenta ha il motivo e non si esegue
    const lockedBtn = sheet.el.querySelector<HTMLButtonElement>('[aria-disabled="true"]')!;
    expect(lockedBtn.title).toBe("Scegli prima un oggetto");
    lockedBtn.click();
    expect(runDisabled).not.toHaveBeenCalled();

    // Torna indietro con ArrowLeft
    sheet.el.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    expect(sheet.el.classList.contains("draw-menu-foglio")).toBe(true);

    // Entra in Vista e attiva scelta checkbox keep:true (resta aperto)
    sheet.openGroup(1);
    const gridBtn = sheet.el.querySelector<HTMLButtonElement>('[role="menuitemcheckbox"]')!;
    gridBtn.click();
    expect(runGrid).toHaveBeenCalledTimes(1);
    expect(gridBtn.getAttribute("aria-checked")).toBe("true");
    expect(host.contains(sheet.el)).toBe(true);

    // Esc chiude e restituisce il fuoco al trigger
    sheet.el.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(host.contains(sheet.el)).toBe(false);
    expect(document.activeElement).toBe(trigger);

    // 300 voci nel Completo si montano in un lampo
    const bigGroup: MenuItem = {
      label: "Motore",
      items: Array.from({ length: 300 }, (_, i) => ({ label: `Comando ${i}`, run: vi.fn() })),
    };
    const t0 = performance.now();
    const bigSheet = openDrawMenuSheet({ host, items: [bigGroup], workspace: "full" });
    bigSheet.openGroup(0);
    expect(bigSheet.el.querySelectorAll('button[role="menuitem"]')).toHaveLength(301); // ‹ Menu + 300
    expect(performance.now() - t0).toBeLessThan(250);
    bigSheet.close(false);

    host.remove();
    trigger.remove();
  });
});
