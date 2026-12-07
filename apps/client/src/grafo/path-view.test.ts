// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { Lifetime } from "../ui/lifetime";
import { createGrafoChart } from "./chart";
import { loadConf } from "./config";
import { clearPath, setPath } from "./path";
import { readGraphPayload } from "./payload";
import { createPathView } from "./path-view";

describe("grafo/path-view (Piano 5 T20)", () => {
  afterEach(() => {
    clearPath();
  });

  it("calcola ix/bounds, crea e aggiorna .gp-pill, passa a tutto se un nodo manca in locale e chiude col bottone", () => {
    const life = new Lifetime();
    const stage = document.createElement("div");
    stage.tabIndex = -1;
    document.body.append(stage);

    const chart = createGrafoChart({
      conf: loadConf({ getItem: () => null, setItem: () => {} }),
      events: {
        say: () => {},
        count: () => {},
        groups: () => {},
        phase: () => {},
        meter: () => {},
        select: () => {},
        pins: () => {},
        pick: () => {},
        focus: () => {},
      },
      schedule: () => 1,
      cancel: () => {},
    });
    chart.setData(
      readGraphPayload({
        nodes: ["a.md", "b.md", "c.md"],
        edges: [
          { from: "a.md", to: "b.md" },
          { from: "b.md", to: "c.md" },
        ],
      }),
    );

    let localScope = true;
    const switchToAllScope = vi.fn(() => {
      localScope = false;
    });

    const view = createPathView({
      stage,
      chart,
      isLocalScope: () => localScope,
      switchToAllScope,
      seedNote: () => "a.md",
      lifetime: life,
    });
    chart.setPath(view.layer);

    // Strada con un nodo assente nel mondo locale -> chiede switchToAllScope
    setPath({ from: "a.md", to: "z.md", ids: ["a.md", "z.md"], dirs: ["→"], root: "" });
    expect(switchToAllScope).toHaveBeenCalledTimes(1);
    expect(stage.querySelector(".gp-pill")).toBeNull();

    // Strada tutta presente -> mostra .gp-pill con A → b → c e 2 passi
    setPath({ from: "a.md", to: "c.md", ids: ["a.md", "b.md", "c.md"], dirs: ["→", "→"], root: "" });
    const pill = stage.querySelector<HTMLDivElement>(".gp-pill");
    expect(pill).not.toBeNull();
    expect(pill?.querySelector(".gp-t")?.textContent).toContain("a");
    expect(pill?.querySelector(".gp-t")?.textContent).toContain("c");
    expect(pill?.querySelector(".gp-n")?.textContent).toContain("2");
    expect(view.layer.frame).toBe(true);
    expect(view.layer.ix()?.edges.every((list) => list.length === 1)).toBe(true);

    // Clic sul pulsante × chiude la strada e rimuove .gp-pill
    pill?.querySelector<HTMLButtonElement>('[data-gp="x"]')?.click();
    expect(stage.querySelector(".gp-pill")).toBeNull();
    expect(view.clear()).toBe(false);

    life.close();
    stage.remove();
  });
});
