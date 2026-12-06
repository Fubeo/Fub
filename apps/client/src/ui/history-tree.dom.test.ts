// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { HistoryTreePayload, HistoryTreeRow } from "../host/contract-history";
import {
  computeHistoryLayout,
  renderHistoryTree,
  resetHistoryTreeStateForTests,
} from "./history-tree";

function row(ts: number, parent?: number, extra: Partial<HistoryTreeRow> = {}): HistoryTreeRow {
  return {
    ts,
    parent,
    open: { action: "history.open", payload: { ts } },
    restore: { action: "history.restore", payload: { ts } },
    ...extra,
  };
}

beforeEach(() => {
  resetHistoryTreeStateForTests();
  document.body.replaceChildren();
});

describe("ui/history-tree (Piano 4 T9)", () => {
  it("calcola corsie e binari di un albero con due rami, forma e apre la piega, gestisce Invio, Ripristina e i due avvisi", () => {
    const base = Date.UTC(2026, 11, 6, 12, 0);
    const M = 60_000;
    // Catena principale v1..v6 + 2 rami (b1 da v2, b2 da v4)
    const versions: HistoryTreeRow[] = [
      row(base - 60 * M), // v1
      row(base - 50 * M, base - 60 * M), // v2
      row(base - 45 * M, base - 50 * M, { note: "Ramo 1" }), // b1 (lane 1)
      row(base - 40 * M, base - 50 * M), // v3
      row(base - 30 * M, base - 40 * M), // v4
      row(base - 25 * M, base - 30 * M), // b2 (lane 1 riusata!)
      row(base - 20 * M, base - 30 * M), // v5
      row(base - 10 * M, base - 20 * M, { add: 15, del: 3 }), // v6 (head)
    ];

    const layout = computeHistoryLayout(versions, base - 10 * M);
    expect(layout.lanes).toBe(2); // lane 0 viva + lane 1 riusata dai due rami disgiunti!
    expect(layout.lane.get(base - 10 * M)).toBe(0);
    expect(layout.lane.get(base - 45 * M)).toBe(1);
    expect(layout.lane.get(base - 25 * M)).toBe(1);

    // Piega di 3+ versioni tranquille sulla linea viva
    const quietVersions: HistoryTreeRow[] = [
      row(base - 60 * M), // radice (no parent -> fuori piega)
      row(base - 50 * M, base - 60 * M), // quiet 1
      row(base - 40 * M, base - 50 * M), // quiet 2
      row(base - 30 * M, base - 40 * M), // quiet 3
      row(base - 20 * M, base - 30 * M), // subito sotto testa (i === headRow + 1 -> fuori piega)
      row(base - 10 * M, base - 20 * M), // testa
    ];

    const host = document.createElement("div");
    document.body.append(host);
    const onAction = vi.fn();
    const notifyFn = vi.fn();

    const payload: HistoryTreePayload = {
      doc: "diario.md",
      head: base - 10 * M,
      versions: quietVersions,
      undo: { ts: base - 20 * M, action: { action: "history.undo", payload: {} } },
    };

    const dispose = renderHistoryTree(host, payload, onAction, {
      now: () => base,
      notifyFn: notifyFn as unknown as typeof import("./notify").notify,
    });

    // Piega presente; clic la apre mostrando tutte e 6 le righe
    const fold = host.querySelector<HTMLElement>(".history-row.is-folded");
    expect(fold).not.toBeNull();
    expect(fold?.textContent).toContain("3 versioni");
    fold!.click();
    expect(host.querySelector(".history-row.is-folded")).toBeNull();
    expect(host.querySelectorAll(".history-row")).toHaveLength(6);

    // Avviso «Annulla» mostrato quando undo è nel payload
    expect(notifyFn).toHaveBeenCalledTimes(1);

    // Invio su una riga non-testa manda open
    const oldRow = host.querySelector<HTMLElement>(`[data-hv="${base - 20 * M}"]`)!;
    oldRow.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(onAction).toHaveBeenCalledWith({ action: "history.open", payload: { ts: base - 20 * M } }, []);

    // Pulsante Ripristina manda restore senza attivare open
    onAction.mockClear();
    const restoreBtn = oldRow.querySelector<HTMLButtonElement>("[data-hrestore]")!;
    restoreBtn.click();
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onAction).toHaveBeenCalledWith({ action: "history.restore", payload: { ts: base - 20 * M } }, []);

    // Avviso del primo ramo compare una sola volta nella sessione
    notifyFn.mockClear();
    const forkedPayload: HistoryTreePayload = {
      doc: "diario.md",
      head: base - 5 * M,
      versions: [
        ...quietVersions,
        row(base - 5 * M, base - 20 * M), // secondo figlio di base - 20 * M -> ramo!
      ],
    };
    const dispose2 = renderHistoryTree(host, forkedPayload, onAction, {
      now: () => base,
      notifyFn: notifyFn as unknown as typeof import("./notify").notify,
    });
    expect(notifyFn).toHaveBeenCalledTimes(1);

    // Un secondo ramo nella stessa sessione non ripete l'avviso
    notifyFn.mockClear();
    const dispose3 = renderHistoryTree(
      host,
      {
        ...forkedPayload,
        versions: [...forkedPayload.versions, row(base - 2 * M, base - 20 * M)],
      },
      onAction,
      {
        now: () => base,
        notifyFn: notifyFn as unknown as typeof import("./notify").notify,
      },
    );
    expect(notifyFn).not.toHaveBeenCalled();

    dispose();
    dispose2();
    dispose3();
    host.remove();
  });
});
