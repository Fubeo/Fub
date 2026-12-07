// @vitest-environment happy-dom
// Prove per `panels/graph-show.ts` (T15).
import { afterEach, describe, expect, it, vi } from "vitest";

const launchMock = vi.fn();

vi.mock("../ui/commands", () => ({
  launchCommand: (...args: unknown[]) => launchMock(...args),
}));

import { closePane, defaultLayout, focusPane, layout, pane, panes, setLayout, split } from "../state/layout";
import { registerGraphPane } from "./graph-pane";
import { showGraph } from "./graph-show";

afterEach(() => {
  document.body.replaceChildren();
  setLayout(defaultLayout());
  launchMock.mockReset();
});

describe("panels/graph-show", () => {
  it("con un grafo già montato mette a fuoco il suo riquadro senza chiamare launchCommand", () => {
    const p1 = layout.focus;
    const p2 = split(p1, "row");
    focusPane(p1);

    const paneEl = document.createElement("div");
    paneEl.dataset.pane = p2 ?? "";
    const host = document.createElement("div");
    paneEl.append(host);
    document.body.append(paneEl);

    const entry = registerGraphPane(host, { setMode: () => {}, note: () => null });
    expect(showGraph()).toBe(true);
    expect(layout.focus).toBe(p2);
    expect(launchMock).not.toHaveBeenCalled();
    entry.dispose();
  });

  it("con due riquadri senza grafo mette a fuoco l'altro e chiama graph.open", () => {
    const p1 = layout.focus;
    const p2 = split(p1, "row");
    focusPane(p1);
    launchMock.mockReturnValue(true);

    expect(showGraph()).toBe(true);
    expect(layout.focus).toBe(p2);
    expect(launchMock).toHaveBeenCalledWith("graph.open");
  });

  it("con un riquadro solo divide, e se graph.open fallisce chiude lo split vuoto e torna al fuoco iniziale", () => {
    const p1 = layout.focus;
    launchMock.mockReturnValue(false);

    expect(showGraph()).toBe(false);
    expect(panes()).toEqual([p1]);
    expect(layout.focus).toBe(p1);
    expect(pane(p1)).toBeDefined();
    expect(closePane).toBeDefined();
  });
});
