// @vitest-environment happy-dom
// Prove per `panels/graph-commands.ts` (T15).
import { afterEach, describe, expect, it, vi } from "vitest";

const askPathMock = vi.fn();
const showGraphMock = vi.fn();
const registered = new Map<string, { id: string; available?: () => boolean; description: unknown; run: () => void }>();

vi.mock("../grafo/path", () => ({
  askPath: (...args: unknown[]) => askPathMock(...args),
}));

vi.mock("./graph-show", () => ({
  showGraph: () => showGraphMock(),
}));

vi.mock("../ui/commands", () => ({
  registerShellCommand: (cmd: { id: string; available?: () => boolean; description: unknown; run: () => void }) => {
    registered.set(cmd.id, cmd);
  },
  unregisterShellCommand: (cmd: { id: string }) => {
    if (registered.get(cmd.id) === cmd) registered.delete(cmd.id);
  },
}));

import { defaultLayout, layout, openIn, setLayout } from "../state/layout";
import { openLifetime } from "../ui/lifetime";
import { mountGraphCommands } from "./graph-commands";
import { registerGraphPane, type GraphMode } from "./graph-pane";

afterEach(() => {
  document.body.replaceChildren();
  setLayout(defaultLayout());
  registered.clear();
  askPathMock.mockReset();
  showGraphMock.mockReset();
});

describe("panels/graph-commands", () => {
  it("shell.graph.mode alterna Esplora/Modifica solo quando il grafo ha il fuoco e si smonta con lifetime", () => {
    const life = openLifetime();
    mountGraphCommands(life);

    const modeCmd = registered.get("shell.graph.mode")!;
    expect(modeCmd.available?.()).toBe(false);

    const paneEl = document.createElement("div");
    paneEl.dataset.pane = layout.focus;
    const host = document.createElement("div");
    paneEl.append(host);
    document.body.append(paneEl);

    let currentMode: GraphMode = "esplora";
    const entry = registerGraphPane(host, {
      setMode: (m) => {
        currentMode = m;
        entry.update({ mode: m });
      },
      note: () => "Benvenuto.md",
    });

    expect(modeCmd.available?.()).toBe(true);
    expect((modeCmd.description as () => string)()).toBe("grafo.cmd.edit.desc");
    modeCmd.run();
    expect(currentMode).toBe("modifica");
    expect((modeCmd.description as () => string)()).toBe("grafo.cmd.explore.desc");
    modeCmd.run();
    expect(currentMode).toBe("esplora");

    entry.dispose();
    life.close();
    expect(registered.size).toBe(0);
  });

  it("shell.graph.path parte dalla nota attiva e chiama showGraph solo quando askPath trova una strada", async () => {
    const life = openLifetime();
    mountGraphCommands(life);
    const pathCmd = registered.get("shell.graph.path")!;
    expect(pathCmd.available?.()).toBe(false);

    openIn(layout.focus, "Benvenuto.md");
    expect(pathCmd.available?.()).toBe(true);

    askPathMock.mockResolvedValueOnce(null);
    pathCmd.run();
    await Promise.resolve();
    expect(askPathMock).toHaveBeenCalledWith("Benvenuto.md");
    expect(showGraphMock).not.toHaveBeenCalled();

    askPathMock.mockResolvedValueOnce({ from: "Benvenuto.md", to: "Guida.md", ids: ["Benvenuto.md", "Guida.md"], dirs: ["→"], root: "" });
    pathCmd.run();
    await Promise.resolve();
    expect(showGraphMock).toHaveBeenCalledTimes(1);

    life.close();
  });
});
