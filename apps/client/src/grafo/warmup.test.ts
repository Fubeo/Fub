// @vitest-environment happy-dom
// Prove per `grafo/warmup.ts` (T10).
import { afterEach, describe, expect, it } from "vitest";
import { noteGraphOpened, resetGraphOpenedForTest, WARMUP_FRAMES, warmGraph, warmupData, warmupHost } from "./warmup";

afterEach(() => {
  document.body.replaceChildren();
  resetGraphOpenedForTest();
});

describe("grafo/warmup", () => {
  it("warmupData genera 16 nodi collegati", () => {
    const d = warmupData();
    expect(d.nodes.length).toBe(16);
    expect(d.edges.length).toBe(15);
  });

  it("warmupHost è .graph-warmup, inert e aria-hidden", () => {
    const host = warmupHost();
    expect(host.className).toBe("graph-warmup");
    expect(host.getAttribute("aria-hidden")).toBe("true");
    expect(host.inert).toBe(true);
  });

  it("warmGraph monta per WARMUP_FRAMES fotogrammi e rimuove l'host alla fine", async () => {
    let frames = 0;
    await warmGraph(async () => {}, {
      frame: (run) => {
        frames++;
        run();
      },
    });
    expect(frames).toBe(WARMUP_FRAMES);
    expect(document.querySelector(".graph-warmup")).toBeNull();
  });

  it("noteGraphOpened evita il montaggio del grafo d'esercizio", async () => {
    noteGraphOpened();
    let frames = 0;
    await warmGraph(async () => {}, {
      frame: (run) => {
        frames++;
        run();
      },
    });
    expect(frames).toBe(0);
    expect(document.querySelector(".graph-warmup")).toBeNull();
  });
});
