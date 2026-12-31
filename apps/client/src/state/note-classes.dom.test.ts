// @vitest-environment happy-dom
//
// Le classi di pagina di una nota (`cssclasses`) arrivano al riquadro come le
// manda l'indice, `{ kind, value }`: lette in un'altra forma, «Larghezza
// piena» scrive nella nota e il riquadro non cambia.
import { expect, it, vi } from "vitest";
import type { FakeHost } from "../host/fake";
import type { Pane } from "./document-controller-state";

const box = vi.hoisted(() => ({ host: null as FakeHost | null }));

vi.mock("../host/ipc", () => ({
  api: new Proxy({}, {
    get: (_t, name: string) => (...args: unknown[]) =>
      (box.host!.module.api as unknown as Record<string, (...a: unknown[]) => unknown>)[name]!(...args),
  }),
  onKernelEvent: () => Promise.resolve(() => {}),
  window: {},
}));

const page = (await import("../../index.html?raw")).default;
document.body.innerHTML = /<body[^>]*>([\s\S]*)<\/body>/.exec(page)![1]!.replace(/<script[\s\S]*?<\/script>/g, "");
const { createFakeHost } = await import("../host/fake");
const { refreshNoteClasses } = await import("./document-controller-surfaces");

it.each([
  ["un elenco", "cssclasses: [wide, serif, ignota]", ["fub-note--wide", "fub-note--serif"]],
  ["il nome al singolare", "cssclass: [small]", ["fub-note--small"]],
  ["un testo", "cssclasses: wide", ["fub-note--wide"]],
  ["vuote, col singolare scritto", "cssclass: [small]\ncssclasses:", ["fub-note--small"]],
  ["nessuna", "stato: aperto", []],
])("le classi di pagina arrivano al riquadro: %s", async (_name, line, classes) => {
  box.host = createFakeHost({ file: { "Nota.md": `---\n${line}\n---\nTesto\n` } });
  const root = document.createElement("div");
  root.className = "pane";
  refreshNoteClasses({ root, noteClassGeneration: 0, shown: { k: "doc", doc: "Nota.md" } } as unknown as Pane, "Nota.md");
  await vi.waitFor(() => expect([...root.classList]).toEqual(["pane", ...classes]));
});
