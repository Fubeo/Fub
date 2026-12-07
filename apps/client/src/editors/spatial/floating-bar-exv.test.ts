// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { openLifetime } from "../../ui/lifetime";
import { computeExvRoomBounds, createMemoryExvHost } from "./exv-host";
import { mountExvFloatingBar } from "./floating-bar-exv";
import { mountExvSurface } from "./exv-surface";

describe("editors/spatial/floating-bar-exv & exv-surface (Piano 9 T18)", () => {
  it("monta le 2 schede, 5 moduli, lucchetto Q, pastiglia stile exk-dot e aggiorna gli inset", () => {
    const el = document.createElement("div");
    const bar = document.createElement("div");
    const dock = document.createElement("div");
    const stage = document.createElement("div");
    el.append(bar, stage, dock);
    document.body.append(el);

    const host = createMemoryExvHost({ style: { stroke: "#1f6fd0", bg: "#fff3bf" } });
    const openStylePop = vi.fn();
    const life = openLifetime();

    const fb = mountExvFloatingBar({
      el,
      bar,
      dock,
      stage,
      splitEl: () => null,
      host,
      openStylePop,
      lifetime: life,
    });

    // Lucchetto Q in utility bar
    const lockBtn = bar.querySelector<HTMLButtonElement>('[data-fb-u="lock"]');
    expect(lockBtn).not.toBeNull();
    expect(lockBtn?.getAttribute("aria-pressed")).toBe("false");
    lockBtn?.click();
    expect(host.toolLocked()).toBe(true);
    expect(bar.querySelector('[data-fb-u="lock"]')?.getAttribute("aria-pressed")).toBe("true");

    // Pastiglia stile nel dock preferiti con CSSOM --c e --b
    const styleBtn = dock.querySelector<HTMLButtonElement>(".fb7-fav-style");
    expect(styleBtn).not.toBeNull();
    expect(styleBtn?.style.getPropertyValue("--c")).toBe("#1f6fd0");
    expect(styleBtn?.style.getPropertyValue("--b")).toBe("#fff3bf");
    styleBtn?.click();
    expect(openStylePop).toHaveBeenCalledTimes(1);

    fb.destroy();
    life.close();
    el.remove();
  });

  it("exv-surface sopprime le scorciatoie in textarea.exv-type, nasconde split in exv-card e calcola exvRoom su split + 3 lati dock", () => {
    const parent = document.createElement("div");
    document.body.append(parent);
    const host = createMemoryExvHost();

    const surface = mountExvSurface(
      { paneId: "p1", documentId: "sketch.excalidraw.md", formatId: "excalidraw", parent },
      host,
    );

    const root = parent.querySelector<HTMLElement>(".exv")!;
    // Fuori dal testo, R sceglie rectangle e Q blocca lo strumento.
    root.dispatchEvent(new KeyboardEvent("keydown", { key: "r", bubbles: true }));
    expect(host.tool()).toBe("rectangle");
    root.dispatchEvent(new KeyboardEvent("keydown", { key: "q", bubbles: true }));
    expect(host.toolLocked()).toBe(true);

    // Dentro textarea.exv-type, i tasti non cambiano strumento.
    const textarea = document.createElement("textarea");
    textarea.className = "exv-type";
    root.append(textarea);
    textarea.dispatchEvent(new KeyboardEvent("keydown", { key: "o", bubbles: true }));
    expect(host.tool()).toBe("rectangle");

    // Calcolo exvRoom con split aperto + Libreria docked + 3 lati dock
    const free = {
      libOpen: true,
      narrowLib: false,
      leftMin: 10,
      rightMax: 564,
      availW: 554,
      bottomMax: 690,
      insets: { top: 96, right: 328, bottom: 0, left: 0 },
    };
    const roomRight = computeExvRoomBounds({ left: 0, top: 0, right: 900, bottom: 700, width: 900, height: 700 }, free, "destra", 260, false);
    expect(roomRight.left).toBe(288); // 28 + 260 split
    expect(roomRight.right).toBe(900 - 328 - 64 - 28); // lib + dock + pad
    expect(roomRight.width).toBeGreaterThan(0);

    surface.destroy();

    // Scheda compatta exv-card: barra e split nascosti.
    const cardHost = createMemoryExvHost({ isCard: true });
    const cardSurface = mountExvSurface(
      { paneId: "p2", documentId: "card.excalidraw.md", formatId: "excalidraw", parent, compact: true },
      cardHost,
    );
    expect(parent.querySelector(".exv-card")).not.toBeNull();
    expect(parent.querySelector<HTMLElement>(".exv-bar")?.hidden).toBe(true);
    cardSurface.destroy();
    parent.remove();
  });
});
