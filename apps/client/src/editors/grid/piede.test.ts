// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { openLifetime } from "../../ui/lifetime";
import { mountFooter, type FooterSelectionStats, type FooterTabColor } from "./piede";

describe("editors/grid/piede (Piano 7 T40)", () => {
  it("rende linguette colorate, tastiera, rinomina, «+», scarta colori vecchi e mostra somme dopo la quiete", async () => {
    vi.useFakeTimers();
    try {
      const life = openLifetime();
      const host = document.createElement("div");
      host.className = "grid-sheets";
      document.body.append(host);

      const onSelect = vi.fn();
      const onInsertSheet = vi.fn();
      const onRenameSheet = vi.fn(() => true);

      let resolveColors1!: (v: readonly FooterTabColor[]) => void;
      let resolveColors2!: (v: readonly FooterTabColor[]) => void;
      const colorCalls = [
        new Promise<readonly FooterTabColor[]>((r) => { resolveColors1 = r; }),
        new Promise<readonly FooterTabColor[]>((r) => { resolveColors2 = r; }),
      ];
      let colorCallIdx = 0;

      let resolveStats1!: (v: FooterSelectionStats | null) => void;
      let resolveStats2!: (v: FooterSelectionStats | null) => void;
      const statsCalls = [
        new Promise<FooterSelectionStats | null>((r) => { resolveStats1 = r; }),
        new Promise<FooterSelectionStats | null>((r) => { resolveStats2 = r; }),
      ];
      let statsCallIdx = 0;

      const ctrl = mountFooter(host, {
        lifetime: life,
        debounceMs: 200,
        onSelect,
        onInsertSheet,
        onRenameSheet,
        fetchTabColors: () => colorCalls[colorCallIdx++]!,
        fetchSelectionStats: () => statsCalls[statsCallIdx++]!,
      });

      ctrl.setSheets(
        [
          { id: "s1", name: "Ricavi" },
          { id: "s2", name: "Spese" },
          { id: "s3", name: "Note" },
        ],
        "s1",
      );

      expect(host.classList.contains("xl-foot")).toBe(true);
      expect(host.querySelectorAll(".xl-st")).toHaveLength(3);

      // Risposta vecchia dei colori scartata se arriva dopo una più nuova
      ctrl.refreshTabColors();
      ctrl.refreshTabColors();
      resolveColors2([{ id: "s1", color: "#00B050" }, { id: "s2", color: null }]);
      await Promise.resolve();
      resolveColors1([{ id: "s1", color: "#FF0000" }]);
      await Promise.resolve();
      const dot1 = host.querySelector<HTMLElement>('.xl-st[data-sheet-id="s1"] .xl-dot');
      expect(dot1?.style.getPropertyValue("--c")).toBe("#00B050");

      // Tastiera: ArrowRight sposta su s2
      const tablist = host.querySelector<HTMLElement>(".xl-sheets")!;
      tablist.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
      expect(onSelect).toHaveBeenCalledWith("s2");

      // Pulsante «+»
      host.querySelector<HTMLButtonElement>(".xl-add")!.click();
      expect(onInsertSheet).toHaveBeenCalledTimes(1);

      // Rinomina sul posto con doppio clic + Invio
      const s2Btn = host.querySelector<HTMLButtonElement>('.xl-st[data-sheet-id="s2"]')!;
      s2Btn.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
      const inp = host.querySelector<HTMLInputElement>(".xl-st.editing input");
      expect(inp).not.toBeNull();
      inp!.value = "Costi";
      inp!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      expect(onRenameSheet).toHaveBeenCalledWith("s2", "Costi");

      // Somme della selezione dopo 200 ms di quiete; risposta vecchia scartata
      ctrl.notifySelection(true);
      await vi.advanceTimersByTimeAsync(200);
      ctrl.notifySelection(true);
      await vi.advanceTimersByTimeAsync(200);
      resolveStats2({ count: 3, numericCount: 3, sum: 60, average: 20 });
      await Promise.resolve();
      resolveStats1({ count: 99, numericCount: 99, sum: 9999, average: 101 });
      await Promise.resolve();
      const statsText = host.querySelector(".xl-stats")?.textContent ?? "";
      expect(statsText).toContain("Media");
      expect(statsText).toContain("Conteggio");
      expect(statsText).toContain("Somma");
      expect(statsText).not.toContain("9999");

      // Sola lettura nasconde «+»
      ctrl.setReadOnly(true);
      expect(host.querySelector<HTMLButtonElement>(".xl-add")?.hidden).toBe(true);

      // Smontaggio pulito
      life.close();
      expect(host.children).toHaveLength(0);
      host.remove();
    } finally {
      vi.useRealTimers();
    }
  });
});
