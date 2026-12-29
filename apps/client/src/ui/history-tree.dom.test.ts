// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { HistoryTreePayload, HistoryTreeRow } from "../host/contract-history";
import { createVersionPreview } from "../state/version-preview";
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
  it("dispone anche versioni che si dicono madri a vicenda", () => {
    // La testa in un giro, la testa con un giro fra le figlie, un giro fuori
    // dalla linea viva: ogni versione ha comunque la sua corsia.
    const loops: [HistoryTreeRow[], number][] = [
      [[row(1, 2), row(2, 1)], 2],
      [[row(1, 1), row(2, 1)], 1],
      [[row(1), row(2, 1), row(3, 4), row(4, 3)], 2],
    ];
    for (const [versions, head] of loops) {
      const layout = computeHistoryLayout(versions, head);
      for (const each of versions) expect(layout.lane.has(each.ts)).toBe(true);
    }
  });

  it("senza testa una copia tenuta da un conflitto non è quella di adesso: si apre e si ripristina", () => {
    const kept = row(1000, undefined, { note: "Conflitto" });
    const older = row(500, undefined, { note: "Conflitto" });
    const layout = computeHistoryLayout([kept, older]);
    expect(layout.headRow).toBe(-1);
    expect(layout.live.size).toBe(0);
    for (const each of [kept, older]) expect(layout.lane.has(each.ts)).toBe(true);

    const host = document.createElement("div");
    document.body.append(host);
    const onAction = vi.fn();
    const dispose = renderHistoryTree(host, { doc: "a.md", versions: [kept, older] }, onAction, {
      notifyFn: vi.fn(),
    });
    expect(host.querySelector("[data-head]")).toBeNull();
    expect(host.querySelector(".history-rails .live")).toBeNull();
    expect(host.querySelectorAll("[data-hrestore]")).toHaveLength(2);
    host.querySelector<HTMLElement>('[data-hv="1000"]')!.click();
    expect(onAction).toHaveBeenCalledWith(kept.open, []);
    dispose();
  });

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

    const box = document.createElement("section");
    box.className = "box";
    const header = document.createElement("header");
    header.className = "box-h";
    const badge = document.createElement("span");
    badge.className = "box-n";
    header.append(badge);
    const host = document.createElement("div");
    box.append(header, host);
    document.body.append(box);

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

    // Il contatore del riquadro del margine riporta il numero di versioni
    expect(badge.textContent).toBe("6");

    // Piega presente; clic la apre mostrando tutte e 6 le righe
    const fold = host.querySelector<HTMLElement>(".history-row.is-folded");
    expect(fold).not.toBeNull();
    expect(fold?.textContent).toContain("3 versioni");
    fold!.click();
    expect(host.querySelector(".history-row.is-folded")).toBeNull();
    expect(host.querySelectorAll(".history-row")).toHaveLength(6);

    // Avviso «Annulla» mostrato quando undo è nel payload
    expect(notifyFn).toHaveBeenCalledTimes(1);

    // Invio su una riga non-testa è un click, come su un pulsante vero, e manda open
    const oldRow = host.querySelector<HTMLElement>(`[data-hv="${base - 20 * M}"]`)!;
    const clicks = vi.fn();
    oldRow.addEventListener("click", clicks);
    oldRow.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(clicks).toHaveBeenCalledTimes(1);
    expect(onAction).toHaveBeenCalledWith({ action: "history.open", payload: { ts: base - 20 * M } }, []);

    // Invio sul pulsante Ripristina resta suo: non apre la versione
    onAction.mockClear();
    const restoreBtn = oldRow.querySelector<HTMLElement>("[data-hrestore]")!;
    // Niente controllo annidato: la riga è già un pulsante.
    expect(restoreBtn.tabIndex).toBe(-1);
    expect(restoreBtn.getAttribute("aria-hidden")).toBe("true");
    const enterOnRestore = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    restoreBtn.dispatchEvent(enterOnRestore);
    expect(enterOnRestore.defaultPrevented).toBe(false);
    expect(onAction).not.toHaveBeenCalled();

    // Pulsante Ripristina manda restore senza attivare open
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
    box.remove();
  });

  it("lo smontaggio di un turno precedente durante la riconciliazione non chiude l'anteprima appena aperta", () => {
    const base = Date.UTC(2026, 11, 6, 12, 0);
    const pane = document.createElement("div");
    const host1 = document.createElement("div");
    const host2 = document.createElement("div");
    document.body.append(pane, host1, host2);

    const port = createVersionPreview({ hostFor: () => pane });
    const onAction = vi.fn();
    const versions = [row(base - 60_000), row(base, base - 60_000)];

    // Turno 1: nessuna anteprima
    const dispose1 = renderHistoryTree(
      host1,
      { doc: "nota.md", head: base, versions },
      onAction,
      { previewPort: () => port, now: () => base },
    );

    // Turno 2 (come ui/node.ts: renderUiNode(next) prima di unmount(prev))
    const dispose2 = renderHistoryTree(
      host2,
      {
        doc: "nota.md",
        head: base,
        versions,
        preview: {
          ts: base - 60_000,
          kind: "text",
          text: "Testo vecchio",
          words: 2,
          compare: false,
          close: { action: "close_preview", payload: { doc: "nota.md" } },
          restore: { action: "restore_now", payload: { doc: "nota.md", ts: base - 60_000 } },
        },
      },
      onAction,
      { previewPort: () => port, now: () => base },
    );

    // Smonta turno 1 DOPO il turno 2: l'anteprima deve restare aperta!
    dispose1();
    expect(port.isOpen()).toBe(true);

    // Smonta davvero il turno 2: ora l'anteprima si chiude senza mandare close
    dispose2();
    expect(port.isOpen()).toBe(false);
    expect(onAction).not.toHaveBeenCalled();

    pane.remove();
    host1.remove();
    host2.remove();
  });

  describe("il fuoco quando l'elenco si ricostruisce (#600)", () => {
    const base = Date.UTC(2026, 11, 6, 12, 0);
    const at = (minutes: number): number => base - minutes * 60_000;
    /// Una linea sola di versioni, dalla più vecchia alla testa.
    const line = (...minutes: number[]): HistoryTreePayload => ({
      doc: "nota.md",
      head: at(minutes[minutes.length - 1]!),
      versions: minutes.map((m, i) => row(at(m), i === 0 ? undefined : at(minutes[i - 1]!))),
    });
    /// Il ridisegno come lo fa `ui/node.ts`: il nuovo nasce fuori dal DOM, il
    /// vecchio si smonta, poi il nuovo ne prende il posto.
    const mounted = () => {
      let host = document.createElement("div");
      document.body.append(host);
      let dispose = (): void => {};
      return {
        async draw(payload: HistoryTreePayload): Promise<void> {
          const next = document.createElement("div");
          const disposeNext = renderHistoryTree(next, payload, vi.fn(), { now: () => base });
          dispose();
          host.replaceWith(next);
          host = next;
          dispose = disposeNext;
          await Promise.resolve();
        },
        fold: () => host.querySelector<HTMLElement>(".history-row.is-folded"),
        version: (minutes: number) => host.querySelector<HTMLElement>(`[data-hv="${at(minutes)}"]`),
      };
    };

    it("resta sulla riga piegata, anche quando una versione nuova la allunga", async () => {
      const tree = mounted();
      await tree.draw(line(60, 50, 40, 30, 20, 10));
      const before = tree.fold()!;
      before.focus();
      expect(document.activeElement).toBe(before);

      await tree.draw(line(60, 50, 40, 30, 20, 10, 5));
      expect(tree.fold()).not.toBe(before);
      expect(tree.fold()!.textContent).toContain("4 versioni");
      expect(document.activeElement).toBe(tree.fold());
    });

    it("passa alla riga piegata se la versione che lo aveva ci finisce dentro", async () => {
      const tree = mounted();
      await tree.draw(line(60, 50, 40, 30, 20, 10));
      tree.version(20)!.focus();

      await tree.draw(line(60, 50, 40, 30, 20, 10, 5));
      expect(tree.version(20)).toBeNull();
      expect(document.activeElement).toBe(tree.fold());
    });

    it("va alla prima versione aperta quando la riga piegata si apre", async () => {
      const tree = mounted();
      await tree.draw(line(60, 50, 40, 30, 20, 10));
      const fold = tree.fold()!;
      fold.focus();
      fold.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
      expect(tree.fold()).toBeNull();
      expect(document.activeElement).toBe(tree.version(30));
    });

    it("non si prende il fuoco di chi è altrove", async () => {
      const tree = mounted();
      const elsewhere = document.createElement("button");
      document.body.append(elsewhere);
      await tree.draw(line(60, 50, 40, 30, 20, 10));
      elsewhere.focus();
      await tree.draw(line(60, 50, 40, 30, 20, 10, 5));
      expect(document.activeElement).toBe(elsewhere);
    });
  });
});
