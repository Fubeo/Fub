// Comandi della shell per il grafo: Esplora/Modifica e Strada verso… (T15).
import { askPath } from "../grafo/path";
import { activeDoc, layout } from "../state/layout";
import { registerShellCommand, unregisterShellCommand, type ShellCommand } from "../ui/commands";
import type { Lifetime } from "../ui/lifetime";
import { focusedGraphPane, graphPaneOf, setGraphMode } from "./graph-pane";
import { showGraph } from "./graph-show";

export function mountGraphCommands(lifetime: Lifetime): void {
  const modeCmd: ShellCommand = {
    id: "shell.graph.mode",
    title: "grafo.cmd.mode",
    description: () =>
      focusedGraphPane()?.state().mode === "modifica"
        ? "grafo.cmd.explore.desc"
        : "grafo.cmd.edit.desc",
    layer: "global",
    available: () => focusedGraphPane() !== null,
    run: () => {
      const entry = focusedGraphPane();
      if (!entry) return;
      setGraphMode(entry.state().mode === "esplora" ? "modifica" : "esplora", entry);
    },
  };

  const pathCmd: ShellCommand = {
    id: "shell.graph.path",
    title: "grafo.cmd.path",
    description: "grafo.cmd.path.desc",
    layer: "global",
    available: () => Boolean(graphPaneOf(layout.focus)?.note() ?? activeDoc()),
    run: () => {
      const from = graphPaneOf(layout.focus)?.note() ?? activeDoc();
      void askPath(from).then((path) => {
        if (path) showGraph();
      });
    },
  };

  registerShellCommand(modeCmd);
  registerShellCommand(pathCmd);
  lifetime.add(() => {
    unregisterShellCommand(modeCmd);
    unregisterShellCommand(pathCmd);
  });
}
