// @vitest-environment happy-dom
// L'osservatore del livello della selezione vive quanto il suo plugin.
import { EditorState } from "@codemirror/state";
import { drawSelection, EditorView } from "@codemirror/view";
import { afterEach, expect, it, vi } from "vitest";
import { selectionColumnFit } from "./selection-fit";

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

/// Un documento nuovo rifà i plugin mentre la misura del vecchio è in fila: se
/// quella riattacca l'osservatore, nessuno lo stacca più. In questo banco teneva
/// vivo l'intero editore: 26 MB a foglio aperto, 2,4 GB alla fine di un file.
it("un documento nuovo prima della misura non lascia un osservatore orfano", async () => {
  const watching = new Set<MutationObserver>();
  const { observe, disconnect } = MutationObserver.prototype;
  vi.spyOn(MutationObserver.prototype, "observe").mockImplementation(function (this: MutationObserver, target, options) {
    if ((target as Element).classList.contains("cm-selectionLayer")) watching.add(this);
    observe.call(this, target, options);
  });
  vi.spyOn(MutationObserver.prototype, "disconnect").mockImplementation(function (this: MutationObserver) {
    watching.delete(this);
    disconnect.call(this);
  });
  const state = (doc: string) => EditorState.create({ doc, extensions: [drawSelection(), selectionColumnFit()] });
  const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

  const view = new EditorView({ state: state("prima"), parent: document.body });
  view.setState(state("dopo"));
  await frame();
  await frame();
  expect(watching.size, "uno per editore, quello del plugin di adesso").toBe(1);

  view.destroy();
  expect(watching.size).toBe(0);
});
